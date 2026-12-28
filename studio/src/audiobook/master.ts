/* One finished file from its recorded lines: each line dressed and set in its place with its pause, the whole levelled
   and held under its peak, encoded, tagged. A chapter is worked line by line (never whole in memory), twice or three
   times over: first to find the level, then to make it. */
import { createEncoder } from 'wasm-media-encoders/esnext';
import { id3, type Tags } from './id3';
import { AIM, ASK, dress, fromDb, Limiter, Meter, trim } from './sound';
import type { LineAs } from './types';

export type Take = { pcm: Float32Array; rate: number };
/** A piece of the file: a recorded piece of a line (null: only the pause) and the silence after it. */
export type Piece = { key: string | null; as: LineAs; pauseMs: number };
export type MasterJob = { pieces: Piece[]; tags: Tags; /** dB under full scale the peaks are held to */ ceiling?: number };
export type Mastered = { mp3: Uint8Array<ArrayBuffer>[]; seconds: number; /** where each piece starts, in seconds */ starts: number[] };

const silence = (ms: number): Float32Array => new Float32Array(Math.round((ASK.rate * Math.max(0, ms)) / 1000));

/** The file's sound, piece by piece, before its level is set. */
async function* pieces(job: MasterJob, take: (key: string) => Promise<Take>, starts?: number[]): AsyncGenerator<Float32Array> {
  let at = 0;
  const out = (x: Float32Array): Float32Array => ((at += x.length), x);
  yield out(silence(ASK.headMs));
  for (let i = 0; i < job.pieces.length; i++) {
    const p = job.pieces[i]!;
    starts?.push(at / ASK.rate);
    if (p.key) {
      const t = await take(p.key);
      if (t.rate !== ASK.rate) throw new Error('a line at another rate: ' + t.rate);
      yield out(dress(trim(t.pcm, t.rate), t.rate, p.as));
    }
    yield out(silence(i === job.pieces.length - 1 ? ASK.tailMs : p.pauseMs));
  }
}

export async function master(job: MasterJob, take: (key: string) => Promise<Take>, encoder: ArrayBuffer): Promise<Mastered> {
  const ceiling = fromDb(job.ceiling ?? AIM.ceiling);
  let gain = 1;
  for (let pass = 0; pass < 3; pass++) {
    const m = new Meter(ASK.rate), l = new Limiter(ASK.rate, ceiling);
    for await (const x of pieces(job, take)) m.add(l.run(x, gain));
    const off = AIM.rms - m.read().rms;
    if (!Number.isFinite(off)) break; // nothing but silence
    gain *= fromDb(off);
    if (Math.abs(off) < 0.25) break;
  }
  const enc = await createEncoder('audio/mpeg', encoder.slice(0));
  enc.configure({ sampleRate: ASK.rate, channels: 1, bitrate: ASK.kbps });
  const mp3: Uint8Array<ArrayBuffer>[] = [id3(job.tags)];
  const starts: number[] = [], l = new Limiter(ASK.rate, ceiling);
  let n = 0;
  const encode = (x: Float32Array): void => {
    const y = l.run(x, gain);
    n += y.length;
    for (let i = 0; i < y.length; i += 65536) mp3.push(new Uint8Array(enc.encode([y.subarray(i, i + 65536)])));
  };
  for await (const x of pieces(job, take, starts)) encode(x);
  mp3.push(new Uint8Array(enc.finalize()));
  return { mp3: mp3.filter((b) => b.length), seconds: n / ASK.rate, starts };
}

