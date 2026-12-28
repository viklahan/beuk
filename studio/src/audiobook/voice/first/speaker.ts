/* The first voice engine, in a worker of its own: four ONNX models run one after the other by ONNX Runtime Web on the
   CPU, one thread (Beuk's pages are not cross-origin isolated, so no shared memory). Every byte comes from the Cache
   API bucket ../../files.ts filled and checked (SHA-256): this worker never asks the network for anything, and its
   WebAssembly is handed to the runtime as bytes, so a book can be made offline. */
import * as ort from 'onnxruntime-web/wasm';
import { syllables, voicedSeconds } from '../heard';
import { resample } from '../resample';
import { unpackModel } from './pack';
import { moreTime, seededNoise, textIds } from './text';

export type ToWorker =
  | { type: 'start'; cache: string; base: string; files: { wasm: string; config: string; index: string; duration: string; words: string; sound: string; wave: string } }
  | { type: 'speak'; id: number; text: string; seed: number; pace: number; shift: number; steps: number; mix: readonly (readonly [string, number])[] };
export type FromWorker = { type: 'ready' } | { type: 'sound'; id: number; pcm: Float32Array; rate: number; thin: boolean } | { type: 'error'; id: number | null; message: string };

/** The engine's own default speed (its Python package's DEFAULT_SPEED). */
const SPEED = 1.05;
const LANG = 'en';
/** Seconds of voice a syllable takes at the very least (measured over every voice, docs/ENGINEERING.md). */
const SYLLABLE = 0.08;

type Style = { ttl: Float32Array; ttlDims: number[]; dp: Float32Array; dpDims: number[] };
type Loaded = { read: (f: string) => Promise<ArrayBuffer>; duration: ort.InferenceSession; words: ort.InferenceSession; sound: ort.InferenceSession; wave: ort.InferenceSession; index: number[]; rate: number; block: number; depth: number };
let loaded: Loaded | null = null;
const styles = new Map<string, Promise<Style>>();

const f32 = (data: Float32Array, dims: readonly number[]): ort.Tensor => new ort.Tensor('float32', data, dims);
const first = (s: ort.InferenceSession, out: ort.InferenceSession.OnnxValueMapType): ort.Tensor => out[s.outputNames[0]!] as ort.Tensor;

async function start(m: Extract<ToWorker, { type: 'start' }>): Promise<void> {
  const cache = await caches.open(m.cache);
  const read = async (f: string): Promise<ArrayBuffer> => {
    const hit = await cache.match(new URL(m.base + f, self.location.origin).href);
    if (!hit) throw new Error('missing on this device: ' + f);
    return hit.arrayBuffer();
  };
  const json = async (f: string): Promise<unknown> => JSON.parse(new TextDecoder().decode(await read(f)));
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;
  ort.env.wasm.wasmBinary = await read(m.files.wasm);
  const open = async (f: string): Promise<ort.InferenceSession> =>
    ort.InferenceSession.create(unpackModel(await read(f)), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
  // the biggest first: the memory its file took is used again by the others
  const sound = await open(m.files.sound);
  const wave = await open(m.files.wave);
  const words = await open(m.files.words);
  const duration = await open(m.files.duration);
  const cfg = (await json(m.files.config)) as { ae: { sample_rate: number; base_chunk_size: number }; ttl: { latent_dim: number; chunk_compress_factor: number } };
  loaded = { read, duration, words, sound, wave, index: (await json(m.files.index)) as number[], rate: cfg.ae.sample_rate, block: cfg.ae.base_chunk_size * cfg.ttl.chunk_compress_factor, depth: cfg.ttl.latent_dim * cfg.ttl.chunk_compress_factor };
}

function oneStyle(name: string): Promise<Style> {
  let p = styles.get(name);
  if (!p) {
    p = loaded!.read(`voice_styles/${name}.json`).then((b) => {
      const j = JSON.parse(new TextDecoder().decode(b)) as Record<'style_ttl' | 'style_dp', { data: unknown[]; dims: number[] }>;
      const flat = (k: 'style_ttl' | 'style_dp') => Float32Array.from(j[k].data.flat(Infinity) as number[]);
      return { ttl: flat('style_ttl'), ttlDims: j.style_ttl.dims, dp: flat('style_dp'), dpDims: j.style_dp.dims };
    });
    styles.set(name, p);
    p.catch(() => styles.delete(name));
  }
  return p;
}
/** A voice is a list of numbers: a mix of two is another person. */
async function styleOf(mix: readonly (readonly [string, number])[]): Promise<Style> {
  const parts = await Promise.all(mix.map(async ([n, w]) => ({ s: await oneStyle(n), w })));
  if (parts.length === 1) return parts[0]!.s;
  const add = (k: 'ttl' | 'dp') => parts[0]!.s[k].map((_, i) => parts.reduce((sum, p) => sum + p.s[k][i]! * p.w, 0));
  return { ...parts[0]!.s, ttl: add('ttl'), dp: add('dp') };
}

async function speak(m: Extract<ToWorker, { type: 'speak' }>, more: number): Promise<Float32Array> {
  const e = loaded!;
  const st = await styleOf(m.mix);
  const ids = textIds(m.text, e.index, LANG), n = ids.length;
  const text = new ort.Tensor('int64', BigInt64Array.from(ids.map(BigInt)), [1, n]);
  const textMask = f32(new Float32Array(n).fill(1), [1, 1, n]);
  const ttl = f32(st.ttl, st.ttlDims);
  const raw = first(e.duration, await e.duration.run({ text_ids: text, style_dp: f32(st.dp, st.dpDims), text_mask: textMask })).data[0] as number;
  // raised in pitch afterwards, the sound gets shorter by `shift`: spoken that much slower here, it comes out at its pace
  const secs = (raw / (SPEED * m.pace)) * m.shift * more;
  const emb = first(e.words, await e.words.run({ text_ids: text, style_ttl: ttl, text_mask: textMask }));
  const len = Math.max(1, Math.floor((secs * e.rate + e.block - 1) / e.block));
  let x = f32(seededNoise(m.seed, e.depth * len), [1, e.depth, len]);
  const mask = f32(new Float32Array(len).fill(1), [1, 1, len]);
  const total = f32(Float32Array.of(m.steps), [1]);
  for (let k = 0; k < m.steps; k++) {
    x = first(e.sound, await e.sound.run({ noisy_latent: x, text_emb: emb, style_ttl: ttl, text_mask: textMask, latent_mask: mask, current_step: f32(Float32Array.of(k), [1]), total_step: total }));
  }
  const wav = first(e.wave, await e.wave.run({ latent: x })).data as Float32Array;
  return resample(wav.slice(0, Math.min(wav.length, Math.floor(secs * e.rate))), m.shift);
}

const ctx = self as unknown as { onmessage: ((e: MessageEvent<ToWorker>) => void) | null; postMessage: (m: FromWorker, t?: Transferable[]) => void };
let queue: Promise<void> = Promise.resolve();
ctx.onmessage = (ev) => {
  const m = ev.data;
  queue = queue.then(async () => {
    try {
      if (m.type === 'start') {
        await start(m);
        ctx.postMessage({ type: 'ready' });
      } else {
        // a piece with less voice in it than its words need has lost some: the next seeds are tried with more time each
        // (always the same ones, so the same line still gives the same sound); if none is long enough, the fullest is
        // handed over with that said, and the writer is asked to listen: never a silent gap in the book
        const need = syllables(m.text) * SYLLABLE, more = moreTime(m.text), rate = loaded!.rate;
        let pcm = await speak(m, more), voice = voicedSeconds(pcm, rate);
        for (let k = 1; k < 4 && voice < need; k++) {
          const next = await speak({ ...m, seed: (m.seed + k * 104729) >>> 0 }, more * (1 + 0.15 * k)), v = voicedSeconds(next, rate);
          if (v > voice) (pcm = next), (voice = v);
        }
        ctx.postMessage({ type: 'sound', id: m.id, pcm, rate, thin: voice < need }, [pcm.buffer]);
      }
    } catch (e) {
      ctx.postMessage({ type: 'error', id: m.type === 'speak' ? m.id : null, message: e instanceof Error ? e.message : String(e) });
    }
  });
};
