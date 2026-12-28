/* The first voice engine: Supertonic 3 (BigScience Open RAIL-M; studio/scripts/audiobook-voices.NOTICE.txt). This
   folder is the only place in the studio's code that names it. */
import manifest from '../../../../scripts/audiobook-voices.manifest.json';
import type { EngineFile, Sound, SpeakJob, Speaker, VoiceEngine } from '../engine';
import type { FromWorker, ToWorker } from './speaker';
import { FIRST_RULES } from './rules';
import { VOICE_DEFS } from './voices';

const url = (p: string): string => manifest.basePath + p;
const files: EngineFile[] = [...manifest.files, ...manifest.packages.filter((f) => f.path.startsWith('ort'))].map((f) => ({ url: url(f.path), size: f.size, sha256: f.sha256 }));

/** How many times the model refines a line (speaker.ts). 5 against 8, measured on 340 words: 25 heard wrong by a speech
 *  checker against 22, and made in about two thirds of the time. 5 is the default (heard and chosen 2026-12-28); 8 is
 *  the writer's "finer sound". The count is part of version(), so of every recorded line's key. */
const STEPS = 5;
const FINE_STEPS = 8;

function open(): Promise<Speaker> {
  const w = new Worker(new URL('./speaker.ts', import.meta.url), { type: 'module' });
  const send = (m: ToWorker): void => w.postMessage(m);
  const waiting = new Map<number, { ok: (s: Sound) => void; no: (e: Error) => void }>();
  let seq = 0, dead: Error | null = null;
  const fail = (e: Error): void => {
    dead = e;
    for (const p of waiting.values()) p.no(e);
    waiting.clear();
  };
  const speaker: Speaker = {
    speak: (job: SpeakJob) =>
      new Promise<Sound>((ok, no) => {
        if (dead) return no(dead);
        const v = VOICE_DEFS.find((d) => d.id === job.voice) ?? VOICE_DEFS[0]!;
        const id = ++seq;
        waiting.set(id, { ok, no });
        send({ type: 'speak', id, text: job.text, seed: job.seed, pace: v.pace, shift: v.shift, mix: v.mix, steps: job.fine ? FINE_STEPS : STEPS });
      }),
    close: () => {
      w.terminate();
      fail(new Error('closed'));
    },
  };
  return new Promise<Speaker>((ready, no) => {
    w.onmessage = (ev: MessageEvent<FromWorker>) => {
      const m = ev.data;
      if (m.type === 'ready') return ready(speaker);
      if (m.type === 'sound') {
        waiting.get(m.id)?.ok({ pcm: m.pcm, rate: m.rate, thin: m.thin });
        waiting.delete(m.id);
        return;
      }
      const e = new Error(m.message);
      if (m.id === null) {
        w.terminate();
        return no(e);
      }
      waiting.get(m.id)?.no(e);
      waiting.delete(m.id);
    };
    w.onerror = (ev) => {
      const e = new Error(ev.message || 'the voice worker stopped');
      no(e);
      fail(e);
    };
    send({
      type: 'start', cache: manifest.cacheKey, base: manifest.basePath,
      files: { wasm: 'ort-wasm-simd-threaded.wasm', config: 'onnx/tts.json', index: 'onnx/unicode_indexer.json', duration: 'onnx/duration_predictor.bkv', words: 'onnx/text_encoder.bkv', sound: 'onnx/vector_estimator.bkv', wave: 'onnx/vocoder.bkv' },
    });
  });
}

export const firstEngine: VoiceEngine = {
  version: (fine) => `s3.${manifest.revision.slice(0, 7)}.2.${fine ? FINE_STEPS : STEPS}`,
  fineCost: 1.6,
  languages: ['en'],
  voices: VOICE_DEFS.map(({ mix: _m, pace: _p, shift: _s, ...v }) => v),
  files,
  cacheName: manifest.cacheKey,
  memoryPerSpeaker: 1_000_000_000,
  notice: { credit: 'Supertonic 3, © 2026 Supertone Inc.', licenceUrl: url('LICENSE'), noticeUrl: url('NOTICE.txt'), rules: FIRST_RULES },
  secondsPerLetter: 0.08,
  maxChars: 300,
  start: open,
};
