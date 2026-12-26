/**
 * Part 3.1 & 3.2: Module Web Worker for on-device ONNX inference.
 * File name `worker.ts` is intentional so Vite's build keeps `worker-*.js` out of precache.
 *
 * Supports WebGPU with clean fallback to single-threaded WebAssembly (instantiated in a fresh
 * worker by `runner.ts`), strictly same-origin, int64 tensors padded to multiple of 8 (max 512).
 */

import { type ModelCard, validateModelCard } from './manifest.ts';
import { type CharOffset, reconstructTokenOffsets } from './offsets.ts';

export const MAX_MODEL_TOKENS = 512;
export const PAD_MULTIPLE = 8;
export const MAX_SPAN_TOKENS = 12;

export interface EncodedInput {
  inputIds: BigInt64Array;
  attentionMask: BigInt64Array;
  focus: BigInt64Array;
  seqLen: number;
  offsets: CharOffset[];
}

export interface RawModelOutputs {
  change: Float32Array;
  kind: Float32Array;
  weather: Float32Array;
  verdict: Float32Array;
  when: Float32Array;
  spans: Float32Array; // [seqLen * 6]
  link?: Float32Array; // optional [seqLen * 2] (Part 4.1)
}

export type WorkerBackend = 'webgpu' | 'wasm';

export type WorkerRequest =
  | {
      id: number;
      type: 'init';
      backend: WorkerBackend;
      modelBytes: ArrayBuffer;
      cardJson: string;
      tokenizerJson: string;
      tokenizerConfigJson?: string;
    }
  | {
      id: number;
      type: 'infer';
      left: string | null;
      text: string;
    }
  | {
      id: number;
      type: 'dispose';
    };

export type WorkerResponse =
  | { id: number; ok: true; type: 'ready'; backend: WorkerBackend; card: ModelCard }
  | { id: number; ok: true; type: 'result'; outputs: RawModelOutputs; seqLen: number; offsets: CharOffset[] }
  | { id: number; ok: true; type: 'disposed' }
  | { id: number; ok: false; error: string };

/**
 * Pads sequence length to the next multiple of 8, capped at MAX_MODEL_TOKENS (512).
 */
export function paddedLength(rawLen: number, maxTokens = MAX_MODEL_TOKENS, multiple = PAD_MULTIPLE): number {
  const clamped = Math.min(maxTokens, Math.max(1, rawLen));
  const rem = clamped % multiple;
  const padded = rem === 0 ? clamped : clamped + (multiple - rem);
  return Math.min(maxTokens, padded);
}

/**
 * Builds int64 tensors (`input_ids`, `attention_mask`, `focus`) padded to a multiple of 8.
 */
export function buildPaddedTensors(
  ids: number[],
  focusFlags: number[],
  offsets: CharOffset[],
  padTokenId: number,
): EncodedInput {
  const truncatedLen = Math.min(MAX_MODEL_TOKENS, ids.length);
  const seqLen = paddedLength(truncatedLen);

  const inputIds = new BigInt64Array(seqLen);
  const attentionMask = new BigInt64Array(seqLen);
  const focus = new BigInt64Array(seqLen);
  const outOffsets: CharOffset[] = new Array(seqLen);

  for (let i = 0; i < seqLen; i++) {
    if (i < truncatedLen) {
      inputIds[i] = BigInt(ids[i]);
      attentionMask[i] = 1n;
      focus[i] = BigInt(focusFlags[i] ? 1 : 0);
      outOffsets[i] = offsets[i] ?? [0, 0];
    } else {
      inputIds[i] = BigInt(padTokenId);
      attentionMask[i] = 0n;
      focus[i] = 0n;
      outOffsets[i] = [0, 0];
    }
  }

  return { inputIds, attentionMask, focus, seqLen, offsets: outOffsets };
}

export function sigmoid(x: number): number {
  return 1 / (1 + Math.exp(-x));
}

export function softmax(values: ArrayLike<number>): number[] {
  let max = -Infinity;
  for (let i = 0; i < values.length; i++) {
    if (values[i] > max) max = values[i];
  }
  const exps: number[] = new Array(values.length);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    const e = Math.exp(values[i] - max);
    exps[i] = e;
    sum += e;
  }
  return exps.map((e) => (sum > 0 ? e / sum : 0));
}

/**
 * Part 3.1: Decodes best span (start..end inside focus, end >= start, at most 12 tokens long).
 */
export function decodeBestSpan(
  spansFlat: ArrayLike<number>,
  seqLen: number,
  startCol: number,
  focus: ArrayLike<number | bigint>,
  offsets: CharOffset[],
  text: string,
  stride = 6,
): { text: string; s: number; e: number; score: number } | null {
  const live: number[] = [];
  for (let i = 0; i < seqLen; i++) {
    if (Number(focus[i]) === 1) live.push(i);
  }
  if (live.length === 0) return null;

  const lastLive = live[live.length - 1];
  let bestScore = -Infinity;
  let bestI = live[0];
  let bestJ = live[0];

  for (const i of live) {
    const hi = Math.min(i + MAX_SPAN_TOKENS - 1, lastLive);
    const sScore = spansFlat[i * stride + startCol];
    for (let j = i; j <= hi; j++) {
      const score = sScore + spansFlat[j * stride + startCol + 1];
      if (score > bestScore) {
        bestScore = score;
        bestI = i;
        bestJ = j;
      }
    }
  }

  const startChar = offsets[bestI]?.[0] ?? 0;
  const endChar = offsets[bestJ]?.[1] ?? startChar;
  const sliced = text.slice(startChar, endChar).trim();
  if (!sliced) return null;
  return { text: sliced, s: startChar, e: endChar, score: bestScore };
}

/**
 * Decodes Part 4.1 `link` output ([seqLen * 2]): token 0 means "unclear".
 */
export function decodeLinkSpan(
  linkFlat: ArrayLike<number>,
  seqLen: number,
  attentionMask: ArrayLike<number | bigint>,
  offsets: CharOffset[],
  text: string,
): { text: string; s: number; e: number; unclear: boolean; score: number } {
  const unclearScore = linkFlat[0] + linkFlat[1];
  let bestScore = unclearScore;
  let bestI = 0;
  let bestJ = 0;

  let lastValid = 0;
  for (let i = 1; i < seqLen; i++) {
    if (Number(attentionMask[i]) === 1) lastValid = i;
  }

  for (let i = 1; i <= lastValid; i++) {
    const hi = Math.min(i + MAX_SPAN_TOKENS - 1, lastValid);
    for (let j = i; j <= hi; j++) {
      const score = linkFlat[i * 2] + linkFlat[j * 2 + 1];
      if (score > bestScore) {
        bestScore = score;
        bestI = i;
        bestJ = j;
      }
    }
  }

  if (bestI === 0 && bestJ === 0) {
    return { text: '', s: 0, e: 0, unclear: true, score: unclearScore };
  }
  const s = offsets[bestI]?.[0] ?? 0;
  const e = offsets[bestJ]?.[1] ?? s;
  return {
    text: text.slice(s, e).trim(),
    s,
    e,
    unclear: false,
    score: bestScore,
  };
}

// ------------------------------------------------------------------ Runtime Web Worker handler

interface RuntimeTokenizer {
  encode(text: string, textPair?: string | null): {
    ids: number[];
    tokens: string[];
    type_ids?: number[];
    special_tokens_mask?: number[];
  };
  padTokenId: number;
}

interface RuntimeSession {
  run(feeds: Record<string, unknown>): Promise<Record<string, { data: Float32Array }>>;
  release?: () => Promise<void> | void;
}

let activeCard: ModelCard | null = null;
let activeTokenizer: RuntimeTokenizer | null = null;
let activeSession: RuntimeSession | null = null;
let ortModule: {
  Tensor: new (type: string, data: BigInt64Array, dims: number[]) => unknown;
  InferenceSession: {
    create(buffer: Uint8Array, options: Record<string, unknown>): Promise<RuntimeSession>;
  };
  env: {
    wasm: { numThreads: number; proxy: boolean };
  };
} | null = null;

async function handleInit(req: Extract<WorkerRequest, { type: 'init' }>): Promise<WorkerResponse> {
  const cardParsed = validateModelCard(JSON.parse(req.cardJson));
  if (!cardParsed.ok) {
    return { id: req.id, ok: false, error: cardParsed.error };
  }
  activeCard = cardParsed.card;

  // Dynamic imports keep onnxruntime-web and @huggingface/tokenizers lazy until a model is actually downloaded
  const ortName = 'onnxruntime-web';
  const tokName = '@huggingface/tokenizers';
  const ort = (await import(/* @vite-ignore */ ortName)) as NonNullable<typeof ortModule>;
  const tokPkg = (await import(/* @vite-ignore */ tokName)) as {
    Tokenizer: new (json: unknown, config?: unknown) => {
      encode(a: string, b?: string | null): {
        ids: number[];
        tokens: string[];
        type_ids?: number[];
        special_tokens_mask?: number[];
      };
      token_to_id?: (tok: string) => number | undefined;
    };
  };

  ortModule = ort;
  // Single-threaded WASM matches Beuk's studio COOP/COEP settings
  if (ort.env?.wasm) {
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.proxy = false;
  }

  const tokJson = JSON.parse(req.tokenizerJson);
  const tokCfg = req.tokenizerConfigJson ? JSON.parse(req.tokenizerConfigJson) : {};
  const instance = new tokPkg.Tokenizer(tokJson, tokCfg);
  const padId =
    (typeof instance.token_to_id === 'function' ? instance.token_to_id('[PAD]') : undefined) ??
    tokCfg.pad_token_id ??
    50283;

  activeTokenizer = {
    encode: (a, b) => instance.encode(a, b ?? undefined),
    padTokenId: padId,
  };

  const executionProviders = req.backend === 'webgpu' ? ['webgpu'] : ['wasm'];
  activeSession = await ort.InferenceSession.create(new Uint8Array(req.modelBytes), {
    executionProviders,
    graphOptimizationLevel: 'all',
  });

  return { id: req.id, ok: true, type: 'ready', backend: req.backend, card: activeCard };
}

async function handleInfer(req: Extract<WorkerRequest, { type: 'infer' }>): Promise<WorkerResponse> {
  if (!activeSession || !activeTokenizer || !activeCard || !ortModule) {
    return { id: req.id, ok: false, error: 'Model worker is not initialised.' };
  }

  const enc = req.left
    ? activeTokenizer.encode(req.left, req.text)
    : activeTokenizer.encode(req.text);

  const ids = enc.ids;
  const tokens = enc.tokens;
  const specialMask = (enc.special_tokens_mask ?? tokens.map((t) => /^\[.*\]$/.test(t) ? 1 : 0)).map(
    (v) => v === 1,
  );

  // Determine focus: if pair, tokens belonging to second text (after first [SEP])
  const focusFlags: number[] = new Array(ids.length).fill(0);
  const focusTokens: string[] = [];
  const focusTokenIndices: number[] = [];

  if (req.left) {
    let seenFirstSep = false;
    for (let i = 0; i < ids.length; i++) {
      if (specialMask[i]) {
        if (i > 0 && !seenFirstSep) seenFirstSep = true;
        continue;
      }
      if (seenFirstSep) {
        focusFlags[i] = 1;
        focusTokens.push(tokens[i]);
        focusTokenIndices.push(i);
      }
    }
  } else {
    for (let i = 0; i < ids.length; i++) {
      if (!specialMask[i]) {
        focusFlags[i] = 1;
        focusTokens.push(tokens[i]);
        focusTokenIndices.push(i);
      }
    }
  }

  const focusOffsets = reconstructTokenOffsets(req.text, focusTokens);
  const fullOffsets: CharOffset[] = ids.map(() => [0, 0]);
  focusTokenIndices.forEach((tokIdx, k) => {
    fullOffsets[tokIdx] = focusOffsets[k] ?? [0, 0];
  });

  const padded = buildPaddedTensors(ids, focusFlags, fullOffsets, activeTokenizer.padTokenId);
  const dims = [1, padded.seqLen];
  const feeds = {
    input_ids: new ortModule.Tensor('int64', padded.inputIds, dims),
    attention_mask: new ortModule.Tensor('int64', padded.attentionMask, dims),
    focus: new ortModule.Tensor('int64', padded.focus, dims),
  };

  const out = await activeSession.run(feeds);
  const outputs: RawModelOutputs = {
    change: new Float32Array(out.change.data),
    kind: new Float32Array(out.kind.data),
    weather: new Float32Array(out.weather.data),
    verdict: new Float32Array(out.verdict.data),
    when: new Float32Array(out.when.data),
    spans: new Float32Array(out.spans.data),
    link: out.link ? new Float32Array(out.link.data) : undefined,
  };

  return {
    id: req.id,
    ok: true,
    type: 'result',
    outputs,
    seqLen: padded.seqLen,
    offsets: padded.offsets,
  };
}

// Attach message listener only inside an actual Web Worker global scope
const workerGlobal = typeof self !== 'undefined' && typeof (self as unknown as { postMessage?: unknown }).postMessage === 'function'
  ? (self as unknown as {
      onmessage: ((ev: MessageEvent<WorkerRequest>) => void) | null;
      postMessage: (msg: WorkerResponse) => void;
    })
  : null;

if (workerGlobal) {
  workerGlobal.onmessage = async (ev: MessageEvent<WorkerRequest>) => {
    const req = ev.data;
    try {
      if (req.type === 'init') {
        workerGlobal.postMessage(await handleInit(req));
      } else if (req.type === 'infer') {
        workerGlobal.postMessage(await handleInfer(req));
      } else if (req.type === 'dispose') {
        await activeSession?.release?.();
        activeSession = null;
        activeTokenizer = null;
        activeCard = null;
        workerGlobal.postMessage({ id: req.id, ok: true, type: 'disposed' });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      workerGlobal.postMessage({ id: req.id, ok: false, error: msg });
    }
  };
}
