/* Part 3.2 — Dedicated Module Worker running the on-device house-editor ONNX model.
   Named `worker.ts` so Vite's precache filter (`/(^|\/)worker-[^/]+\.js$/` in studio/vite.config.ts) keeps it
   out of the offline precache. Mirrors studio/src/dictation/worker.ts without modifying dictation:
   - Same origin only: every fetch is checked with assertSameOriginUrl (never contacts Hugging Face or external hosts).
   - ORT WebAssembly runs on 1 thread with proxy=false (no SharedArrayBuffer / COOP+COEP, no nested workers) and
     loads .wasm/.mjs strictly from same-origin `manifest.basePath + 'ort/'`.
   - Tries WebGPU first when an adapter is available and `!wasmOnly`; if WebGPU fails, reports `webgpuFailed: true`
     so the main-thread client spawns a fresh worker told `wasmOnly: true` for WebAssembly. */

import { Tokenizer } from '@huggingface/tokenizers';
import * as ort from 'onnxruntime-web/webgpu';
import type { ModelSkill, SceneReadInput, SceneReading } from '../events';
import { parseModelCard } from './card';
import { assertSameOriginUrl, isSafariLegacyWithoutWebGpu, type HouseEditorManifest } from './manifest';
import { createModelSceneReader, type ModelRunInputs, type ModelRunOutputs, type OnnxSessionLike } from './runner';

export type HouseEditorWorkerRequest =
  | { type: 'config'; wasmOnly: boolean }
  | { type: 'init'; id: number; manifest: HouseEditorManifest }
  | { type: 'readScene'; id: number; input: SceneReadInput }
  | { type: 'abort'; id: number }
  | { type: 'dispose'; id: number };

export type HouseEditorWorkerResponse =
  | { type: 'ready'; id: number; device: 'webgpu' | 'wasm'; skills?: ModelSkill[] }
  | { type: 'scene'; id: number; reading: SceneReading }
  | { type: 'error'; id: number; message: string; webgpuFailed?: boolean; aborted?: boolean };

let wasmOnly = false;
let webgpuFailed = false;
let activeDevice: 'webgpu' | 'wasm' = 'wasm';
let currentReader: ReturnType<typeof createModelSceneReader> | null = null;
let currentSession: ort.InferenceSession | null = null;
let activeAbort: AbortController | null = null;

async function webGpuAdapterAvailable(): Promise<boolean> {
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter?: () => Promise<unknown> } }).gpu;
  if (!gpu || typeof gpu.requestAdapter !== 'function') return false;
  try {
    return !!(await gpu.requestAdapter());
  } catch {
    return false;
  }
}

async function fetchFromCacheOrSameOrigin(manifest: HouseEditorManifest, relPath: string): Promise<ArrayBuffer> {
  const origin = self.location.origin;
  const relUrl = `${manifest.basePath}${relPath}`;
  const absUrl = assertSameOriginUrl(relUrl, origin);

  if (typeof caches !== 'undefined' && manifest.cacheKey) {
    try {
      const cache = await caches.open(manifest.cacheKey);
      const hit = (await cache.match(absUrl)) || (await cache.match(relUrl));
      if (hit) return await hit.arrayBuffer();
    } catch {
      /* fall through to same-origin fetch */
    }
  }

  const res = await fetch(absUrl, { credentials: 'same-origin' });
  if (!res.ok) throw new Error(`Model asset unavailable (${res.status}): ${relUrl}`);
  return await res.arrayBuffer();
}

function configureOrt(manifest: HouseEditorManifest): void {
  const origin = self.location.origin;
  const suffix = isSafariLegacyWithoutWebGpu() ? '' : '.asyncify';
  const mjsUrl = assertSameOriginUrl(`${manifest.basePath}ort/ort-wasm-simd-threaded${suffix}.mjs`, origin);
  const wasmUrl = assertSameOriginUrl(`${manifest.basePath}ort/ort-wasm-simd-threaded${suffix}.wasm`, origin);
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;
  ort.env.wasm.wasmPaths = { mjs: mjsUrl, wasm: wasmUrl };
}

function wrapOrtSession(session: ort.InferenceSession): OnnxSessionLike {
  return {
    async run(inputs: ModelRunInputs): Promise<ModelRunOutputs> {
      const feeds: Record<string, ort.Tensor> = {
        input_ids: new ort.Tensor('int64', inputs.input_ids, [1, inputs.length]),
        attention_mask: new ort.Tensor('int64', inputs.attention_mask, [1, inputs.length]),
        focus: new ort.Tensor('int64', inputs.focus, [1, inputs.length]),
      };
      const out = await session.run(feeds);
      const pick = (name: string) => {
        const t = out[name];
        if (!t) throw new Error(`ONNX model missing output "${name}".`);
        return { data: t.data as Float32Array, dims: t.dims };
      };
      return {
        change: pick('change'),
        kind: pick('kind'),
        weather: pick('weather'),
        verdict: pick('verdict'),
        when: pick('when'),
        spans: pick('spans'),
      };
    },
    async dispose() {
      await session.release();
    },
  };
}

async function initModel(manifest: HouseEditorManifest): Promise<{ device: 'webgpu' | 'wasm'; skills: ModelSkill[] }> {
  configureOrt(manifest);

  const dec = new TextDecoder();
  const cardBuf = await fetchFromCacheOrSameOrigin(manifest, manifest.cardFile);
  const card = parseModelCard(JSON.parse(dec.decode(cardBuf)));

  const tokJsonBuf = await fetchFromCacheOrSameOrigin(manifest, 'tokenizer.json');
  const tokCfgBuf = await fetchFromCacheOrSameOrigin(manifest, 'tokenizer_config.json');
  const tokenizer = new Tokenizer(JSON.parse(dec.decode(tokJsonBuf)), JSON.parse(dec.decode(tokCfgBuf)));

  const modelBuf = await fetchFromCacheOrSameOrigin(manifest, manifest.modelFile);
  const modelBytes = new Uint8Array(modelBuf);

  let session: ort.InferenceSession;
  if (!wasmOnly && !webgpuFailed && (await webGpuAdapterAvailable())) {
    try {
      session = await ort.InferenceSession.create(modelBytes, { executionProviders: ['webgpu'] });
      activeDevice = 'webgpu';
    } catch (err) {
      webgpuFailed = true;
      throw err;
    }
  } else {
    session = await ort.InferenceSession.create(modelBytes, { executionProviders: ['wasm'] });
    activeDevice = 'wasm';
  }

  currentSession = session;
  currentReader = createModelSceneReader({
    revision: manifest.revision,
    card,
    session: wrapOrtSession(session),
    tokenizer,
    checks: manifest.checks,
  });
  return { device: activeDevice, skills: card.skills };
}

const ctx = self as unknown as {
  onmessage: ((ev: MessageEvent<HouseEditorWorkerRequest>) => void) | null;
  postMessage: (msg: HouseEditorWorkerResponse) => void;
};

ctx.onmessage = async (ev: MessageEvent<HouseEditorWorkerRequest>) => {
  const msg = ev.data;
  if (!msg) return;

  if (msg.type === 'config') {
    wasmOnly = msg.wasmOnly;
    return;
  }

  if (msg.type === 'abort') {
    activeAbort?.abort();
    return;
  }

  if (msg.type === 'dispose') {
    activeAbort?.abort();
    activeAbort = null;
    currentReader = null;
    if (currentSession) {
      await currentSession.release().catch(() => undefined);
      currentSession = null;
    }
    ctx.postMessage({ type: 'ready', id: msg.id, device: activeDevice });
    return;
  }

  if (msg.type === 'init') {
    try {
      const { device, skills } = await initModel(msg.manifest);
      ctx.postMessage({ type: 'ready', id: msg.id, device, skills });
    } catch (err) {
      ctx.postMessage({
        type: 'error',
        id: msg.id,
        message: err instanceof Error ? err.message : String(err),
        webgpuFailed,
      });
    }
    return;
  }

  if (msg.type === 'readScene') {
    if (!currentReader) {
      ctx.postMessage({ type: 'error', id: msg.id, message: 'House-editor model worker is not initialized.' });
      return;
    }
    const ctrl = new AbortController();
    activeAbort = ctrl;
    try {
      const reading = await currentReader.readScene(msg.input, ctrl.signal);
      ctx.postMessage({ type: 'scene', id: msg.id, reading });
    } catch (err) {
      const aborted = ctrl.signal.aborted || (err instanceof DOMException && err.name === 'AbortError');
      ctx.postMessage({
        type: 'error',
        id: msg.id,
        message: err instanceof Error ? err.message : String(err),
        aborted,
      });
    } finally {
      if (activeAbort === ctrl) activeAbort = null;
    }
  }
};
