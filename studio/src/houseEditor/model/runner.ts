/**
 * Part 3.2 & 3.4: Background scene reading runner, WebGPU -> fresh WebAssembly worker fallback,
 * stop/resume with zero lost finished scenes, filter-only runs on rule hits, and ModelPanelState builder.
 */

import {
  type FilterJudgement,
  type Passage,
  type PassageKind,
  type SceneEvent,
  type SceneReader,
  type SceneReading,
  type Change,
} from '../engine.ts';
import type { CovenantCharacter, SectionInput } from '../store.ts';
import type { SceneCache } from '../cache.ts';
import { readBookScenes, type BookSceneRef } from '../engine.ts';
import { parseBlocksAndScenes, splitSentences, whoIs } from '../text.ts';
import {
  type HouseEditorModelManifest,
  type ModelCard,
  formatBytesMb,
  isManifestActive,
  totalManifestBytes,
  validateModelCard,
} from './manifest.ts';
import {
  type ModelBinaryStore,
  ensureModelFiles,
  removeCachedModel,
} from './modelCache.ts';
import {
  type RawModelOutputs,
  type WorkerBackend,
  type WorkerRequest,
  type WorkerResponse,
  decodeBestSpan,
  sigmoid,
  softmax,
} from './worker.ts';
import type { ModelPanelState } from '../HouseEditorDialog.tsx';

export interface WorkerHandle {
  postMessage(msg: WorkerRequest): void;
  terminate(): void;
  onmessage: ((ev: { data: WorkerResponse }) => void) | null;
  onerror: ((ev: { message?: string }) => void) | null;
}

export type WorkerFactory = () => WorkerHandle;

/**
 * Default browser module worker factory using the exact `worker.ts` filename
 * so Vite keeps `worker-*.js` out of the offline precache.
 */
export function createDefaultWorker(): WorkerHandle {
  return new Worker(new URL('./worker.ts', import.meta.url), {
    type: 'module',
  }) as unknown as WorkerHandle;
}

/**
 * Marks a filter word in a sentence identically to the training kit (`<<word>>`).
 */
export function markFilterWord(sentence: string, word: string): string {
  const esc = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(?<!\\w)${esc}(?!\\w)`, 'i');
  const m = re.exec(sentence);
  if (!m) return sentence;
  return `${sentence.slice(0, m.index)}<<${m[0]}>>${sentence.slice(m.index + m[0].length)}`;
}

/**
 * Client wrapping a module Web Worker with WebGPU -> fresh WebAssembly worker fallback.
 */
export class LocalModelClient implements SceneReader {
  readonly revision: string;
  readonly card: ModelCard;
  readonly backend: WorkerBackend;
  private worker: WorkerHandle;
  private nextId = 1;
  private pending = new Map<number, { resolve: (r: WorkerResponse) => void; reject: (e: Error) => void }>();

  private constructor(
    revision: string,
    card: ModelCard,
    backend: WorkerBackend,
    worker: WorkerHandle,
  ) {
    this.revision = revision;
    this.card = card;
    this.backend = backend;
    this.worker = worker;
    this.attachListeners();
  }

  private attachListeners() {
    this.worker.onmessage = (ev) => {
      const resp = ev.data;
      const waiter = this.pending.get(resp.id);
      if (!waiter) return;
      this.pending.delete(resp.id);
      if (resp.ok) waiter.resolve(resp);
      else waiter.reject(new Error(resp.error));
    };
    this.worker.onerror = (ev) => {
      const err = new Error(ev.message || 'Model worker failed.');
      for (const w of this.pending.values()) w.reject(err);
      this.pending.clear();
    };
  }

  private call(req: Omit<WorkerRequest, 'id'>): Promise<WorkerResponse> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage({ ...req, id } as WorkerRequest);
    });
  }

  /**
   * Starts a worker: tries WebGPU first, then tears down and spawns a fresh worker on WebAssembly.
   */
  static async create(params: {
    manifest: HouseEditorModelManifest;
    files: Map<string, ArrayBuffer>;
    workerFactory?: WorkerFactory;
  }): Promise<LocalModelClient> {
    const makeWorker = params.workerFactory ?? createDefaultWorker;
    const modelEntry = params.manifest.files.find((f) => f.role === 'model' || f.path.endsWith('.onnx'));
    const cardEntry = params.manifest.files.find((f) => f.role === 'card');
    const tokEntry = params.manifest.files.find((f) => f.role === 'tokenizer' || f.path === 'tokenizer.json');
    const tokCfgEntry = params.manifest.files.find((f) => f.role === 'tokenizerConfig' || f.path === 'tokenizer_config.json');

    if (!modelEntry || !cardEntry || !tokEntry) {
      throw new Error('Manifest is missing required model, card, or tokenizer entries.');
    }

    const decoder = new TextDecoder();
    const cardJson = decoder.decode(params.files.get(cardEntry.path)!);
    const validated = validateModelCard(JSON.parse(cardJson));
    if (!validated.ok) {
      throw new Error(validated.error);
    }

    const modelBytes = params.files.get(modelEntry.path)!;
    const tokenizerJson = decoder.decode(params.files.get(tokEntry.path)!);
    const tokenizerConfigJson = tokCfgEntry && params.files.get(tokCfgEntry.path)
      ? decoder.decode(params.files.get(tokCfgEntry.path)!)
      : undefined;

    const tryBackend = async (backend: WorkerBackend): Promise<LocalModelClient> => {
      const worker = makeWorker();
      const client = new LocalModelClient(params.manifest.revision, validated.card, backend, worker);
      try {
        await client.call({
          type: 'init',
          backend,
          modelBytes: modelBytes.slice(0),
          cardJson,
          tokenizerJson,
          tokenizerConfigJson,
        });
        return client;
      } catch (err) {
        worker.terminate();
        throw err;
      }
    };

    try {
      return await tryBackend('webgpu');
    } catch {
      // Always start a fresh worker for the WebAssembly fallback (Part 3.2)
      return await tryBackend('wasm');
    }
  }

  async infer(left: string | null, text: string): Promise<{
    outputs: RawModelOutputs;
    seqLen: number;
    offsets: [number, number][];
  }> {
    const resp = await this.call({ type: 'infer', left, text });
    if (resp.type !== 'result') {
      throw new Error('Unexpected worker response type.');
    }
    return { outputs: resp.outputs, seqLen: resp.seqLen, offsets: resp.offsets };
  }

  async readScene(sceneText: string, characters: CovenantCharacter[]): Promise<SceneReading> {
    const { blocks } = parseBlocksAndScenes(sceneText);
    const sentences = splitSentences(blocks, sceneText);
    const events: SceneEvent[] = [];
    const passages: Passage[] = [];

    const changeLabels = this.card.labels.change as Change[];
    const whenLabels = this.card.labels.when as Array<'now' | 'earlier' | 'only said'>;
    const kindLabels = this.card.labels.kind as PassageKind[];
    const weatherLabels = this.card.labels.weather;
    const parts = this.card.labels.parts;

    // 1. Passages (paragraph-level)
    for (const block of blocks) {
      if (block.isHeading || block.isSceneBreak || block.isContainerMeta || !block.clean.trim()) {
        continue;
      }
      const res = await this.infer(null, block.clean);
      const kindProbs = softmax(res.outputs.kind);
      const weatherProbs = softmax(res.outputs.weather);
      let bestK = 0;
      for (let i = 1; i < kindProbs.length; i++) {
        if (kindProbs[i] > kindProbs[bestK]) bestK = i;
      }
      const yesIdx = weatherLabels.indexOf('yes');
      passages.push({
        s: block.s,
        e: block.e,
        kind: kindLabels[bestK] ?? 'other',
        weather: yesIdx >= 0 ? weatherProbs[yesIdx] >= 0.5 : false,
        p: kindProbs[bestK] ?? 0,
      });
    }

    // 2. Changes (sentence-level) + details ONLY where a change was found (Part 3.2)
    for (let i = 0; i < sentences.length; i++) {
      const sent = sentences[i];
      const before = i > 0 ? sentences[i - 1].clean : null;
      const res = await this.infer(before, sent.clean);

      const triggered: Array<{ change: Change; p: number }> = [];
      for (let c = 0; c < changeLabels.length; c++) {
        const prob = sigmoid(res.outputs.change[c]);
        if (prob >= 0.5) {
          triggered.push({ change: changeLabels[c], p: prob });
        }
      }

      for (const hit of triggered) {
        const det = await this.infer(hit.change, sent.clean);
        const whenProbs = softmax(det.outputs.when);
        let bestW = 0;
        for (let w = 1; w < whenProbs.length; w++) {
          if (whenProbs[w] > whenProbs[bestW]) bestW = w;
        }

        const focusAll = det.offsets.map(([a, b]) => (b > a ? 1 : 0));
        const whoIdx = parts.indexOf('who');
        const whatIdx = parts.indexOf('what');
        const toIdx = parts.indexOf('to');

        const toMention = (colIdx: number) => {
          if (colIdx < 0) return null;
          const span = decodeBestSpan(
            det.outputs.spans,
            det.seqLen,
            colIdx * 2,
            focusAll,
            det.offsets,
            sent.clean,
          );
          if (!span) return null;
          const cov = whoIs(span.text, characters);
          return {
            text: span.text,
            s: sent.s + span.s,
            e: sent.s + span.e,
            person: cov ? cov.id : null,
          };
        };

        events.push({
          s: sent.s,
          e: sent.e,
          change: hit.change,
          when: whenLabels[bestW] ?? 'now',
          who: toMention(whoIdx),
          what: toMention(whatIdx),
          to: toMention(toIdx),
          p: hit.p,
        });
      }
    }

    return { events, passages, speakers: [] };
  }

  /**
   * Part 3.2: Filter skill run ONLY on words the Part 1 rules already found.
   */
  async judgeFilter(
    beforeSentence: string | null,
    sentence: string,
    word: string,
  ): Promise<FilterJudgement> {
    const marked = markFilterWord(sentence, word);
    const res = await this.infer(beforeSentence, marked);
    const probs = softmax(res.outputs.verdict);
    const labels = this.card.labels.verdict as Array<'cut' | 'keep' | 'not one'>;
    let best = 0;
    for (let i = 1; i < probs.length; i++) {
      if (probs[i] > probs[best]) best = i;
    }
    const cutIdx = labels.indexOf('cut');
    return {
      verdict: labels[best] ?? 'not one',
      cutProb: cutIdx >= 0 ? probs[cutIdx] : 0,
    };
  }

  async dispose(): Promise<void> {
    try {
      await this.call({ type: 'dispose' });
    } catch {
      // Ignore worker teardown errors
    }
    this.worker.terminate();
  }
}

/**
 * Resumable background runner that persists each finished scene immediately to cache
 * so Stop + Resume never re-reads already-finished scenes.
 */
export class BackgroundSceneRunner {
  private abortController: AbortController | null = null;
  private _running = false;
  private _paused = false;
  private _done = 0;
  private _total = 0;

  get running(): boolean {
    return this._running;
  }
  get paused(): boolean {
    return this._paused;
  }
  get progress(): { done: number; total: number } {
    return { done: this._done, total: this._total };
  }

  async run(params: {
    bookId: string;
    sections: SectionInput[];
    characters: CovenantCharacter[];
    reader: SceneReader;
    cache: SceneCache<SceneReading>;
    onProgress?: (done: number, total: number) => void;
  }): Promise<{ scenes: BookSceneRef[]; completed: boolean }> {
    this.abortController = new AbortController();
    this._running = true;
    this._paused = false;

    try {
      const res = await readBookScenes({
        bookId: params.bookId,
        sections: params.sections,
        characters: params.characters,
        reader: params.reader,
        cache: params.cache,
        signal: this.abortController.signal,
        onProgress: (done, total) => {
          this._done = done;
          this._total = total;
          params.onProgress?.(done, total);
        },
      });
      if (res.completed) {
        this._running = false;
        this._paused = false;
      } else {
        this._paused = true;
      }
      return res;
    } finally {
      this.abortController = null;
    }
  }

  stop(): void {
    this.abortController?.abort();
    this._paused = true;
  }
}

/**
 * Builds the optional UI panel state.
 * When the manifest is empty, returns `{ available: false, ... }` so the dialog renders NOTHING.
 */
export function buildModelPanelState(params: {
  manifest: HouseEditorModelManifest;
  downloaded: boolean;
  downloading: boolean;
  running: boolean;
  paused: boolean;
  progressDone: number;
  progressTotal: number;
  error?: string;
  onDownload?: () => void;
  onRemove?: () => void;
  onStart?: () => void;
  onPause?: () => void;
  onResume?: () => void;
}): ModelPanelState {
  if (!isManifestActive(params.manifest)) {
    return {
      available: false,
      downloaded: false,
      downloading: false,
      running: false,
      paused: false,
      sizeLabel: '',
      credit: '',
      progressDone: 0,
      progressTotal: 0,
    };
  }

  return {
    available: true,
    downloaded: params.downloaded,
    downloading: params.downloading,
    running: params.running,
    paused: params.paused,
    sizeLabel: formatBytesMb(totalManifestBytes(params.manifest)),
    credit: params.manifest.credit,
    progressDone: params.progressDone,
    progressTotal: params.progressTotal,
    error: params.error,
    onDownload: params.onDownload,
    onRemove: params.onRemove,
    onStart: params.onStart,
    onPause: params.onPause,
    onResume: params.onResume,
  };
}

export { ensureModelFiles, removeCachedModel, type ModelBinaryStore };
