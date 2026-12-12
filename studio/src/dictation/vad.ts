/* BEUK:dictlocal — Pure energy-based speech gate (VAD) over 16 kHz mono Float32 frames.
   Responsibilities:
   - Track an adaptive background noise floor so quiet rooms and mild fan noise both work.
   - Segment speech on ~700 ms silence hangover so natural pauses emit finalized phrases.
   - Cap continuous utterances at 25 s (comfortably under Whisper's 30 s window) without dropping speech.
   - Ignore tiny clicks (< 350 ms).
   - Emit an idle timeout after 10 s of silence with no speech, letting LocalSpeechRecognition fire onend
     so 1.0's dictOnEnd restart counter (>6 empty restarts -> dict.errNoSpeech) works unchanged. */

export const SAMPLE_RATE = 16000;

export interface SpeechGateOptions {
  /** Minimum RMS energy required to count as speech above noise floor (default 0.012). */
  minRms?: number;
  /** Multiplier above adaptive noise floor required to trigger speech (default 2.6). */
  noiseMultiplier?: number;
  /** Silence hangover duration in ms before finalizing an active utterance (default 700). */
  hangoverMs?: number;
  /** Minimum speech duration in ms required to emit an utterance on pause/flush (default 350). */
  minSpeechMs?: number;
  /** Maximum utterance duration in ms before force-flushing to keep under Whisper's 30 s limit (default 25000). */
  maxUtteranceMs?: number;
  /** Silent duration in ms with no speech before signalling idle (default 10000). */
  idleTimeoutMs?: number;
  /** Pre-roll audio retained before speech onset in ms so initial consonants are not clipped (default 200). */
  preRollMs?: number;
  /** Called with a complete 16 kHz mono Float32Array utterance ready for Whisper. */
  onUtterance: (audio: Float32Array) => void;
  /** Called when idleTimeoutMs of silence elapses without emitting speech. */
  onIdle?: () => void;
}

export function computeRms(frame: Float32Array): number {
  if (frame.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < frame.length; i++) {
    const v = frame[i]!;
    sum += v * v;
  }
  return Math.sqrt(sum / frame.length);
}

function concatChunks(chunks: Float32Array[]): Float32Array {
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Float32Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

export class SpeechGate {
  private readonly minRms: number;
  private readonly noiseMultiplier: number;
  private readonly hangoverSamples: number;
  private readonly minSpeechSamples: number;
  private readonly maxUtteranceSamples: number;
  private readonly idleTimeoutSamples: number;
  private readonly preRollSamples: number;
  private readonly onUtterance: (audio: Float32Array) => void;
  private readonly onIdle?: () => void;

  private noiseFloor = 0.004;
  private speaking = false;
  private preRoll: Float32Array[] = [];
  private preRollLen = 0;
  private buffer: Float32Array[] = [];
  private bufferLen = 0;
  private speechSamples = 0;
  private trailingSilenceSamples = 0;
  private idleSilenceSamples = 0;
  private idleFired = false;

  constructor(opts: SpeechGateOptions) {
    this.minRms = opts.minRms ?? 0.012;
    this.noiseMultiplier = opts.noiseMultiplier ?? 2.6;
    this.hangoverSamples = Math.round(((opts.hangoverMs ?? 700) / 1000) * SAMPLE_RATE);
    this.minSpeechSamples = Math.round(((opts.minSpeechMs ?? 350) / 1000) * SAMPLE_RATE);
    this.maxUtteranceSamples = Math.round(((opts.maxUtteranceMs ?? 25000) / 1000) * SAMPLE_RATE);
    this.idleTimeoutSamples = Math.round(((opts.idleTimeoutMs ?? 10000) / 1000) * SAMPLE_RATE);
    this.preRollSamples = Math.round(((opts.preRollMs ?? 200) / 1000) * SAMPLE_RATE);
    this.onUtterance = opts.onUtterance;
    this.onIdle = opts.onIdle;
  }

  /** Feed a 16 kHz mono Float32 chunk from the AudioWorklet. */
  push(frame: Float32Array): void {
    if (frame.length === 0) return;
    const rms = computeRms(frame);
    const threshold = Math.max(this.minRms, this.noiseFloor * this.noiseMultiplier);
    const active = rms >= threshold;

    if (!this.speaking) {
      if (active) {
        this.speaking = true;
        this.idleSilenceSamples = 0;
        this.idleFired = false;
        this.trailingSilenceSamples = 0;
        this.buffer = [...this.preRoll, frame];
        this.bufferLen = this.preRollLen + frame.length;
        this.speechSamples = frame.length;
        this.preRoll = [];
        this.preRollLen = 0;
      } else {
        // Update noise floor gently during quiet frames
        this.noiseFloor = this.noiseFloor * 0.94 + rms * 0.06;
        this.preRoll.push(frame);
        this.preRollLen += frame.length;
        while (this.preRollLen > this.preRollSamples && this.preRoll.length > 1) {
          const dropped = this.preRoll.shift()!;
          this.preRollLen -= dropped.length;
        }
        this.idleSilenceSamples += frame.length;
        if (!this.idleFired && this.idleSilenceSamples >= this.idleTimeoutSamples) {
          this.idleFired = true;
          this.onIdle?.();
        }
      }
      return;
    }

    // Currently inside a speech segment
    this.buffer.push(frame);
    this.bufferLen += frame.length;

    if (active) {
      this.speechSamples += frame.length;
      this.trailingSilenceSamples = 0;
    } else {
      this.trailingSilenceSamples += frame.length;
    }

    if (this.bufferLen >= this.maxUtteranceSamples) {
      this.emitBuffer();
    } else if (this.trailingSilenceSamples >= this.hangoverSamples) {
      this.emitBuffer();
    }
  }

  /** Flush any buffered speech (used by LocalSpeechRecognition.stop()). Returns true if an utterance was emitted. */
  flush(): boolean {
    if (!this.speaking || this.speechSamples < this.minSpeechSamples) {
      this.resetUtterance();
      return false;
    }
    const audio = concatChunks(this.buffer);
    this.resetUtterance();
    this.onUtterance(audio);
    return true;
  }

  /** Discard all buffered audio without emitting (used by abort()). */
  reset(): void {
    this.resetUtterance();
    this.preRoll = [];
    this.preRollLen = 0;
    this.idleSilenceSamples = 0;
    this.idleFired = false;
  }

  private emitBuffer(): void {
    const enoughSpeech = this.speechSamples >= this.minSpeechSamples;
    const audio = enoughSpeech ? concatChunks(this.buffer) : null;
    this.resetUtterance();
    if (audio) {
      this.onUtterance(audio);
    }
  }

  private resetUtterance(): void {
    this.speaking = false;
    this.buffer = [];
    this.bufferLen = 0;
    this.speechSamples = 0;
    this.trailingSilenceSamples = 0;
  }
}
