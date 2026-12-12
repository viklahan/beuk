/* BEUK:dictlocal — SpeechRecognition-compatible on-device engine wrapping AudioWorklet -> SpeechGate -> Whisper Worker.
   Matches the exact seam read by client/index.html dictStartSession / dictOnResult / dictOnError / dictOnEnd:
   - Properties: lang, continuous, interimResults, onresult, onerror, onend
   - Methods: start(), stop(), abort()
   - Cumulative session results array: ev.results[i].isFinal & ev.results[i][0].transcript
   - Warm worker across dictOnEnd's 300 ms restart + 1.5 s mic grace window so silence restarts do not re-prompt
   - stop() flushes buffered speech through the worker before emitting onend
   - abort() bumps sessionGen immediately so in-flight worker replies from a previous language/section are ignored */

import { toWhisperLanguage } from './languages';
import { SpeechGate, type SpeechGateOptions } from './vad';
import type { WorkerRequest, WorkerResponse } from './worker';

export interface SpeechResultAlt {
  transcript: string;
  confidence: number;
}
export interface SpeechResultItem {
  0: SpeechResultAlt;
  length: number;
  isFinal: boolean;
}
export interface SpeechResultEvent {
  resultIndex: number;
  results: SpeechResultItem[];
}
export interface SpeechErrorEvent {
  error: 'not-allowed' | 'service-not-allowed' | 'audio-capture' | 'network' | 'language-not-supported';
  message?: string;
  /** Always true: 1.0's dictOnError names the on-device engine (dictlocal.errEngine), not the browser's speech service. */
  beukLocal: true;
}

export interface WorkerPortLike {
  postMessage(msg: WorkerRequest, transfer?: Transferable[]): void;
  onmessage: ((ev: MessageEvent<WorkerResponse>) => void) | null;
  onerror: ((ev: ErrorEvent) => void) | null;
  terminate(): void;
}

export interface AudioInputHandle {
  start(onFrame: (frame: Float32Array) => void): Promise<void>;
  stop(keepWarmMs?: number): void;
  releaseNow(): void;
}

export interface LocalEngineHooks {
  createWorker?: () => WorkerPortLike;
  createAudioInput?: () => AudioInputHandle;
  onSlowTranscription?: (elapsedMs: number) => void;
  slowThresholdMs?: number;
  vadOptions?: Partial<Omit<SpeechGateOptions, 'onUtterance' | 'onIdle'>>;
  micGraceMs?: number;
  workerIdleUnloadMs?: number;
}

const DEFAULT_SLOW_MS = 8000;
const DEFAULT_MIC_GRACE_MS = 1500;
const DEFAULT_WORKER_IDLE_MS = 5 * 60 * 1000;

/* ---------- Shared warm worker + mic stream pool across 300 ms dictOnEnd restarts ---------- */

let sharedWorker: WorkerPortLike | null = null;
let workerIdleTimer: ReturnType<typeof setTimeout> | null = null;
let sharedMicStream: MediaStream | null = null;
let sharedAudioCtx: AudioContext | null = null;
let micGraceTimer: ReturnType<typeof setTimeout> | null = null;
let nextReqId = 1;
let globalGen = 0;
/* Set once a worker reports that WebGPU failed to load (worker.ts): every later worker on this page runs wasm only. */
let wasmOnlyWorker = false;

let activeHooks: LocalEngineHooks = {};

export function configureLocalEngineHooks(hooks: LocalEngineHooks): void {
  activeHooks = { ...activeHooks, ...hooks };
}

export function resetLocalEngineHooks(): void {
  activeHooks = {};
  wasmOnlyWorker = false;
}

export function disposeLocalEngineResources(): void {
  if (workerIdleTimer) {
    clearTimeout(workerIdleTimer);
    workerIdleTimer = null;
  }
  if (sharedWorker) {
    try {
      sharedWorker.terminate();
    } catch {
      /* ignore */
    }
    sharedWorker = null;
  }
  releaseSharedMicNow();
}

function releaseSharedMicNow(): void {
  if (micGraceTimer) {
    clearTimeout(micGraceTimer);
    micGraceTimer = null;
  }
  if (sharedMicStream) {
    for (const track of sharedMicStream.getTracks()) {
      try {
        track.stop();
      } catch {
        /* ignore */
      }
    }
    sharedMicStream = null;
  }
  if (sharedAudioCtx) {
    try {
      void sharedAudioCtx.close();
    } catch {
      /* ignore */
    }
    sharedAudioCtx = null;
  }
}

function scheduleWorkerIdleUnload(): void {
  if (workerIdleTimer) clearTimeout(workerIdleTimer);
  const ms = activeHooks.workerIdleUnloadMs ?? DEFAULT_WORKER_IDLE_MS;
  if (ms <= 0) return;
  workerIdleTimer = setTimeout(() => {
    workerIdleTimer = null;
    if (sharedWorker) {
      try {
        sharedWorker.terminate();
      } catch {
        /* ignore */
      }
      sharedWorker = null;
    }
  }, ms);
}

function getOrCreateWorker(): WorkerPortLike {
  if (workerIdleTimer) {
    clearTimeout(workerIdleTimer);
    workerIdleTimer = null;
  }
  if (sharedWorker) return sharedWorker;
  if (activeHooks.createWorker) {
    sharedWorker = activeHooks.createWorker();
  } else {
    sharedWorker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerPortLike;
  }
  if (wasmOnlyWorker) sharedWorker.postMessage({ type: 'config', wasmOnly: true });
  return sharedWorker;
}

/** Browser AudioWorklet-backed microphone input at 16 kHz mono Float32. */
function createBrowserAudioInput(): AudioInputHandle {
  let sourceNode: MediaStreamAudioSourceNode | null = null;
  let workletNode: AudioWorkletNode | null = null;

  const detachNodes = () => {
    if (workletNode) {
      workletNode.port.onmessage = null;
      try {
        workletNode.disconnect();
      } catch {
        /* ignore */
      }
      workletNode = null;
    }
    if (sourceNode) {
      try {
        sourceNode.disconnect();
      } catch {
        /* ignore */
      }
      sourceNode = null;
    }
  };

  return {
    async start(onFrame) {
      if (micGraceTimer) {
        clearTimeout(micGraceTimer);
        micGraceTimer = null;
      }
      if (!sharedMicStream || sharedMicStream.getTracks().every((t) => t.readyState === 'ended')) {
        if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
          const err = new Error('getUserMedia unavailable');
          err.name = 'NotFoundError';
          throw err;
        }
        sharedMicStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: 1,
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
          video: false,
        });
      }

      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
        sharedAudioCtx = new AC();
        await sharedAudioCtx.audioWorklet.addModule('/studio/dictation-worklet.js');
      }
      if (sharedAudioCtx.state === 'suspended') {
        await sharedAudioCtx.resume();
      }

      sourceNode = sharedAudioCtx.createMediaStreamSource(sharedMicStream);
      workletNode = new AudioWorkletNode(sharedAudioCtx, 'beuk-dictation-resampler');
      workletNode.port.onmessage = (ev: MessageEvent<Float32Array>) => {
        if (ev.data && ev.data.length) onFrame(ev.data);
      };
      sourceNode.connect(workletNode);
    },
    stop(keepWarmMs = 0) {
      detachNodes();
      if (keepWarmMs > 0) {
        if (micGraceTimer) clearTimeout(micGraceTimer);
        micGraceTimer = setTimeout(() => {
          micGraceTimer = null;
          releaseSharedMicNow();
        }, keepWarmMs);
      } else {
        releaseSharedMicNow();
      }
    },
    releaseNow() {
      detachNodes();
      releaseSharedMicNow();
    },
  };
}

function makeResultItem(transcript: string, isFinal: boolean): SpeechResultItem {
  return {
    0: { transcript, confidence: 1 },
    length: 1,
    isFinal,
  };
}

function mapMediaError(err: unknown): SpeechErrorEvent['error'] {
  const name = err instanceof Error ? err.name : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    return 'not-allowed';
  }
  if (name === 'NotFoundError' || name === 'NotReadableError' || name === 'OverconstrainedError' || name === 'AbortError') {
    return 'audio-capture';
  }
  return 'audio-capture';
}

export class LocalSpeechRecognition {
  lang = 'en-US';
  continuous = true;
  interimResults = true;

  onresult: ((ev: SpeechResultEvent) => void) | null = null;
  onerror: ((ev: SpeechErrorEvent) => void) | null = null;
  onend: (() => void) | null = null;

  private gen = 0;
  private running = false;
  private stopping = false;
  private aborted = false;
  private ended = false;
  private inFlight = 0;
  private committed: string[] = [];
  private audioInput: AudioInputHandle | null = null;
  private gate: SpeechGate | null = null;
  private worker: WorkerPortLike | null = null;
  private whisperLang = 'en';

  start(): void {
    if (this.running) return;
    const mapped = toWhisperLanguage(this.lang);
    if (!mapped) {
      this.aborted = true;
      queueMicrotask(() => {
        this.onerror?.({ error: 'language-not-supported', beukLocal: true });
        this.finishEnd();
      });
      return;
    }

    this.whisperLang = mapped;
    this.gen = ++globalGen;
    this.running = true;
    this.stopping = false;
    this.aborted = false;
    this.ended = false;
    this.inFlight = 0;
    this.committed = [];

    const myGen = this.gen;

    try {
      this.worker = getOrCreateWorker();
    } catch {
      this.running = false;
      queueMicrotask(() => {
        this.onerror?.({ error: 'network', beukLocal: true });
        this.finishEnd();
      });
      return;
    }

    this.worker.onmessage = (ev: MessageEvent<WorkerResponse>) => {
      const msg = ev.data;
      if (!msg) return;
      if (this.aborted || myGen !== this.gen) return;

      if (msg.type === 'result') {
        if (msg.gen !== myGen) return;
        this.inFlight = Math.max(0, this.inFlight - 1);
        const slowLimit = activeHooks.slowThresholdMs ?? DEFAULT_SLOW_MS;
        if (msg.elapsedMs > slowLimit) {
          activeHooks.onSlowTranscription?.(msg.elapsedMs);
        }
        const text = msg.text.trim();
        if (text) {
          const prevIdx = this.committed.length;
          this.committed.push(text);
          const results = this.committed.map((s) => makeResultItem(s, true));
          this.onresult?.({ resultIndex: prevIdx, results });
        }
        if (this.stopping && this.inFlight === 0) {
          this.finishEnd();
        }
      } else if (msg.type === 'error') {
        if (msg.gen !== undefined && msg.gen !== myGen) return;
        this.inFlight = Math.max(0, this.inFlight - 1);
        const code = msg.code === 'language-not-supported' ? 'language-not-supported' : 'network';
        if (msg.webgpuFailed) {
          // that worker can load nothing more (worker.ts): drop it, so the writer's next try gets a wasm-only one
          wasmOnlyWorker = true;
          const spent = sharedWorker;
          if (spent && spent === this.worker) {
            if (workerIdleTimer) {
              clearTimeout(workerIdleTimer);
              workerIdleTimer = null;
            }
            try {
              spent.terminate();
            } catch {
              /* ignore */
            }
            sharedWorker = null;
          }
        }
        this.onerror?.({ error: code, message: msg.message, beukLocal: true });
        this.audioInput?.releaseNow();
        this.running = false;
        this.finishEnd();
      }
    };

    this.worker.onerror = () => {
      if (this.aborted || myGen !== this.gen) return;
      this.onerror?.({ error: 'network', beukLocal: true });
      this.audioInput?.releaseNow();
      this.running = false;
      this.finishEnd();
    };

    this.gate = new SpeechGate({
      ...activeHooks.vadOptions,
      onUtterance: (audio) => {
        if (this.aborted || myGen !== this.gen || !this.worker) return;
        this.inFlight++;
        this.worker.postMessage(
          { type: 'transcribe', id: nextReqId++, gen: myGen, audio, language: this.whisperLang },
          [audio.buffer],
        );
      },
      onIdle: () => {
        if (this.aborted || this.stopping || myGen !== this.gen) return;
        // Keep mic alive briefly across 1.0's 300 ms dictOnEnd restart so we do not re-prompt
        this.running = false;
        this.audioInput?.stop(activeHooks.micGraceMs ?? DEFAULT_MIC_GRACE_MS);
        if (this.inFlight === 0) {
          this.finishEnd();
        } else {
          this.stopping = true;
        }
      },
    });

    this.audioInput = activeHooks.createAudioInput ? activeHooks.createAudioInput() : createBrowserAudioInput();
    void this.audioInput
      .start((frame) => {
        if (this.aborted || this.stopping || !this.running || myGen !== this.gen) return;
        this.gate?.push(frame);
      })
      .catch((err) => {
        if (this.aborted || myGen !== this.gen) return;
        this.running = false;
        this.onerror?.({ error: mapMediaError(err), beukLocal: true });
        this.finishEnd();
      });
  }

  stop(): void {
    if (this.ended || this.aborted) return;
    this.stopping = true;
    this.running = false;
    this.audioInput?.releaseNow();
    // Flush any speech currently buffered in the gate before firing onend
    this.gate?.flush();
    if (this.inFlight === 0) {
      this.finishEnd();
    }
  }

  abort(): void {
    if (this.ended) return;
    this.aborted = true;
    this.stopping = false;
    this.running = false;
    this.gen = ++globalGen; // invalidates all in-flight worker replies immediately
    this.inFlight = 0;
    this.gate?.reset();
    this.audioInput?.releaseNow();
    this.finishEnd();
  }

  private finishEnd(): void {
    if (this.ended) return;
    this.ended = true;
    this.running = false;
    scheduleWorkerIdleUnload();
    this.onend?.();
  }
}
