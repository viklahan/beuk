import { ModelStartupError, type SceneReadInput, type SceneReader, type SceneReading } from '../events';
import { activeModelManifest, isManifestFilled, type HouseEditorManifest } from './manifest';
import type { HouseEditorWorkerRequest, HouseEditorWorkerResponse } from './worker';

/* Part 3.2 — Main-thread client managing the dedicated house-editor model worker.
   - Never spawns a worker when the manifest is empty or before the writer asks to read.
   - Tries WebGPU first; if the worker reports `webgpuFailed: true`, terminates that worker and starts a
     fresh worker told `wasmOnly: true`, matching dictation's recovery strategy. */

export interface ModelWorkerPort {
  postMessage(msg: HouseEditorWorkerRequest): void;
  onmessage: ((ev: MessageEvent<HouseEditorWorkerResponse>) => void) | null;
  onerror: ((ev: ErrorEvent) => void) | null;
  terminate(): void;
}

export type WorkerClientHooks = {
  createWorker?: () => ModelWorkerPort;
  /** Tests only: bypass worker and supply a direct SceneReader (still gated behind a filled manifest). */
  createReader?: (manifest: HouseEditorManifest) => SceneReader;
};

let clientHooks: WorkerClientHooks = {};

export function configureModelClientHooks(hooks: WorkerClientHooks): void {
  clientHooks = { ...clientHooks, ...hooks };
}

export function resetModelClientHooks(): void {
  clientHooks = {};
}

export type ManagedSceneReader = SceneReader & {
  dispose: () => void;
};

/** Create a main-thread SceneReader backed by the dedicated module worker (or a test hook).
 *  Returns null immediately if the manifest is empty (guaranteeing zero worker creation on empty manifest). */
export function createWorkerSceneReader(
  manifest: HouseEditorManifest = activeModelManifest(),
): ManagedSceneReader | null {
  if (!isManifestFilled(manifest)) return null;

  if (clientHooks.createReader) {
    const inner = clientHooks.createReader(manifest);
    return {
      revision: inner.revision,
      checks: inner.checks ?? manifest.checks,
      ...(inner.skills ? { skills: inner.skills } : manifest.skills ? { skills: manifest.skills } : {}),
      readScene: (input, signal) => inner.readScene(input, signal),
      dispose: () => undefined,
    };
  }

  let worker: ModelWorkerPort | null = null;
  let wasmOnly = false;
  let initialized = false;
  let disposed = false;
  let nextId = 1;
  const pending = new Map<
    number,
    {
      resolve: (msg: HouseEditorWorkerResponse) => void;
      reject: (err: Error) => void;
    }
  >();

  const spawn = (): ModelWorkerPort => {
    const w = clientHooks.createWorker
      ? clientHooks.createWorker()
      : (new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }) as unknown as ModelWorkerPort);
    w.onmessage = (ev: MessageEvent<HouseEditorWorkerResponse>) => {
      const msg = ev.data;
      if (!msg) return;
      const waiter = pending.get(msg.id);
      if (!waiter) return;
      pending.delete(msg.id);
      waiter.resolve(msg);
    };
    w.onerror = (ev: ErrorEvent) => {
      if (worker !== w) return; // a late error of one already replaced
      try {
        w.terminate(); // it still holds the model
      } catch {
        /* ignore */
      }
      const err = new Error(ev.message || 'House-editor model worker crashed.');
      for (const [, waiter] of pending) waiter.reject(err);
      pending.clear();
      worker = null;
      initialized = false;
    };
    w.postMessage({ type: 'config', wasmOnly });
    return w;
  };

  const terminateWorker = () => {
    if (worker) {
      try {
        worker.terminate();
      } catch {
        /* ignore */
      }
      worker = null;
    }
    initialized = false;
    for (const [, waiter] of pending) {
      waiter.reject(new DOMException('Worker terminated', 'AbortError'));
    }
    pending.clear();
  };

  const call = (req: HouseEditorWorkerRequest, id: number): Promise<HouseEditorWorkerResponse> => {
    if (!worker) worker = spawn();
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      worker!.postMessage(req);
    });
  };

  const ensureInit = async (signal?: AbortSignal): Promise<void> => {
    if (disposed) throw new DOMException('Reader disposed', 'AbortError');
    if (signal?.aborted) throw new DOMException('Reading aborted', 'AbortError');
    if (initialized && worker) return;

    const id1 = nextId++;
    let r1: HouseEditorWorkerResponse;
    try {
      r1 = await call({ type: 'init', id: id1, manifest }, id1);
    } catch (err) {
      throw new ModelStartupError(err instanceof Error ? err.message : 'Model worker failed to start.');
    }
    if (r1.type === 'ready') {
      initialized = true;
      return;
    }
    if (r1.type === 'error' && r1.webgpuFailed && !wasmOnly) {
      // Fresh worker in WASM-only mode, mirroring dictation's recovery after WebGPU init failure
      terminateWorker();
      wasmOnly = true;
      if (signal?.aborted || disposed) throw new DOMException('Reading aborted', 'AbortError');
      const id2 = nextId++;
      let r2: HouseEditorWorkerResponse;
      try {
        r2 = await call({ type: 'init', id: id2, manifest }, id2);
      } catch (err) {
        throw new ModelStartupError(err instanceof Error ? err.message : 'WASM fallback worker failed to start.');
      }
      if (r2.type === 'ready') {
        initialized = true;
        return;
      }
      throw new ModelStartupError(r2.type === 'error' ? r2.message : 'WASM fallback initialization failed.');
    }
    throw new ModelStartupError(r1.type === 'error' ? r1.message : 'Model initialization failed.');
  };

  return {
    revision: manifest.revision,
    checks: manifest.checks,
    ...(manifest.skills ? { skills: manifest.skills } : {}),
    async readScene(input: SceneReadInput, signal?: AbortSignal): Promise<SceneReading> {
      await ensureInit(signal);
      if (signal?.aborted || disposed) throw new DOMException('Reading aborted', 'AbortError');
      const id = nextId++;
      const onAbort = () => {
        try {
          worker?.postMessage({ type: 'abort', id });
        } catch {
          /* ignore */
        }
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      try {
        const res = await call({ type: 'readScene', id, input }, id);
        if (res.type === 'scene') return res.reading;
        if (res.type === 'error' && res.aborted) throw new DOMException('Reading aborted', 'AbortError');
        throw new Error(res.type === 'error' ? res.message : 'Unexpected worker response.');
      } finally {
        signal?.removeEventListener('abort', onAbort);
      }
    },
    dispose() {
      disposed = true;
      terminateWorker();
    },
  };
}
