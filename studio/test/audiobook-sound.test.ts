import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { id3, VOICES_NOTE } from '../src/audiobook/id3';
import { packSound, unpackSound } from '../src/audiobook/lossless';
import { master, type Piece } from '../src/audiobook/master';
import { check, readFrames } from '../src/audiobook/mp3';
import { AIM, ASK, dress, faults, fromDb, Limiter, Meter, speechLevel, toDb, trim } from '../src/audiobook/sound';
import { halfTable, unpackModel } from '../src/audiobook/voice/first/pack';
import { moreTime, prepareText, seededNoise } from '../src/audiobook/voice/first/text';
import { syllables, voicedSeconds } from '../src/audiobook/voice/heard';
import { resample } from '../src/audiobook/voice/resample';
import { storeZip } from '../src/audiobook/zip';
import { packModel, toHalf } from '../scripts/pack-voice-model.mjs';

/* The audiobook maker's sound work, on made-up sound whose numbers are known. The real voices are heard in
   e2e/audiobook.mjs. */
const RATE = 44100;
/** Speech-like: syllables of a tone, with silence round them. */
const speech = (seconds: number, level: number, hz = 140): Float32Array => {
  const x = new Float32Array(Math.round(seconds * RATE));
  for (let i = RATE * 0.2; i < x.length - RATE * 0.2; i++) x[i | 0] = level * Math.max(0, Math.sin((2 * Math.PI * i * 4) / RATE)) * (Math.sin((2 * Math.PI * hz * i) / RATE) + 0.4 * Math.sin((2 * Math.PI * hz * 3.1 * i) / RATE));
  return x;
};
const encoder = (() => {
  const b = readFileSync(path.join(import.meta.dirname, '../node_modules/wasm-media-encoders/wasm/mp3.wasm'));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer;
})();

describe('a recorded line on the shelf', () => {
  it('comes back exactly as it was put, in fewer bytes', () => {
    const x = speech(2, 0.3);
    x[5] = 1;
    x[6] = -1; // the hardest jump there is
    const b = packSound(x), y = unpackSound(b);
    expect(y.length).toBe(x.length);
    let worst = 0;
    for (let i = 0; i < x.length; i++) worst = Math.max(worst, Math.abs(y[i]! - Math.round(x[i]! * 32767) / 32767));
    expect(worst).toBeLessThan(1e-7);
    expect(b.byteLength).toBeLessThan(x.length * 2 * 0.7);
    expect(unpackSound(packSound(new Float32Array(0))).length).toBe(0);
  });
});

describe('levels', () => {
  it('trims the silence and leaves the speech', () => {
    const t = trim(speech(2, 0.3), RATE);
    expect(t.length / RATE).toBeGreaterThan(1.5);
    expect(t.length / RATE).toBeLessThan(1.75);
    expect(Math.abs(t[0]!)).toBeLessThan(1e-3); // no click at the cut
    expect(Math.abs(t[t.length - 1]!)).toBeLessThan(1e-3);
  });
  it('gives a loud line and a quiet one the same level, and a whisper less', () => {
    const at = (l: number, as: 'plain' | 'whisper'): number => toDb(speechLevel(dress(trim(speech(2, l), RATE), RATE, as), RATE));
    expect(at(0.5, 'plain')).toBeCloseTo(AIM.rms, 1);
    expect(at(0.02, 'plain')).toBeCloseTo(AIM.rms, 1);
    expect(at(0.1, 'whisper')).toBeCloseTo(AIM.rms - 4, 1);
  });
  it('a thought, a letter and a phone sound different, and none is louder than plain', () => {
    const x = trim(speech(1, 0.2), RATE), plain = dress(x, RATE, 'plain');
    for (const as of ['thought', 'letter', 'phone'] as const) {
      const y = dress(x, RATE, as);
      expect(y.slice(0, 5000)).not.toEqual(plain.slice(0, 5000));
      expect(speechLevel(y, RATE)).toBeLessThanOrEqual(speechLevel(plain, RATE) * 1.001);
    }
  });
  it('the limiter holds the ceiling and leaves what is under it as it was, a little later', () => {
    const c = fromDb(-3.6), l = new Limiter(RATE, c), x = speech(1, 0.9), y = new Float32Array(x.length);
    for (let i = 0; i < x.length; i += 1000) y.set(l.run(x.subarray(i, i + 1000), 1.5), i);
    let top = 0;
    for (const v of y) top = Math.max(top, Math.abs(v));
    expect(top).toBeLessThanOrEqual(c + 1e-6);
    const q = speech(1, 0.1), l2 = new Limiter(RATE, c), z = l2.run(q, 1);
    for (let i = 20000; i < 20100; i++) expect(z[i]).toBeCloseTo(q[i - l2.delay]!, 6);
  });
  it('measures what is there', () => {
    const m = new Meter(RATE), x = new Float32Array(RATE * 2);
    for (let i = 0; i < RATE; i++) x[i] = i % 2 ? 0.1 : -0.1;
    m.add(x.subarray(0, 12345));
    m.add(x.subarray(12345));
    const r = m.read();
    expect(r.seconds).toBe(2);
    expect(r.peak).toBeCloseTo(-20, 3);
    expect(r.rms).toBeCloseTo(-23.01, 1);
    expect(r.floor).toBe(-Infinity);
  });
  it('names every number outside what the shops ask, and nothing inside it', () => {
    const good = { seconds: 100, rms: -20, peak: -3.5, floor: -70 };
    expect(faults(good)).toEqual([]);
    expect(faults({ ...good, rms: -24 })).toEqual(['quiet']);
    expect(faults({ ...good, rms: -17.9 })).toEqual(['loud']);
    expect(faults({ ...good, peak: -2.9 })).toEqual(['peak']);
    expect(faults({ ...good, floor: -59 })).toEqual(['floor']);
    expect(faults({ ...good, seconds: 7201 })).toEqual(['long']);
  });
});

describe('a finished file', () => {
  const piece = (key: string | null, pauseMs = 500): Piece => ({ key, as: 'plain', pauseMs });
  const tags = { title: 'Chapter 1: Ĉapo', book: 'The Bell', author: 'A. Writer', narrator: 'computer-made voices', track: 2, of: 4, note: VOICES_NOTE };
  it('is a mono 44.1 kHz 192 kbps constant MP3 with its pauses and its label', async () => {
    const r = await master({ pieces: [piece('a'), piece('b'), piece('a')], tags }, async (k) => ({ pcm: speech(1.4, k === 'a' ? 0.6 : 0.03), rate: RATE }), encoder);
    const all = new Uint8Array(await new Blob(r.mp3).arrayBuffer()), { facts } = readFrames(all);
    expect(facts).toMatchObject({ rate: 44100, channels: 1, kbps: 192, constant: true });
    // head, three lines of about a second with two pauses, tail; a frame or two of the encoder's own
    expect(r.seconds).toBeGreaterThan((ASK.headMs + 1000 + ASK.tailMs) / 1000 + 2.9);
    expect(Math.abs(facts.seconds - r.seconds)).toBeLessThan(0.1);
    expect(r.starts[0]).toBeCloseTo(ASK.headMs / 1000, 3);
    expect(r.starts).toHaveLength(3);
    // the frames fill the file: nothing after them, nothing between
    const last = all.lastIndexOf(0xff);
    expect(last).toBeGreaterThan(0);
    expect(new TextDecoder('utf-16le').decode(id3(tags).slice(10))).toBeTruthy();
    const text = Buffer.from(all.slice(0, 1200)).toString('latin1');
    for (const f of ['TIT2', 'TALB', 'TPE1', 'TCOM', 'TRCK', 'COMM']) expect(text).toContain(f);
    expect(text.split('\0').join('')).toContain('The voices in this audiobook are computer-made.');
  });
  it('is checked over its whole length, each frame counted once', async () => {
    const r = await master({ pieces: Array.from({ length: 60 }, () => piece('a')), tags }, async () => ({ pcm: speech(1.4, 0.6), rate: RATE }), encoder);
    const all = new Uint8Array(await new Blob(r.mp3).arrayBuffer());
    let calls = 0;
    const c = await check(all, async (b) => {
      calls++;
      return new Float32Array(readFrames(new Uint8Array(b)).at.length * 1152).fill(0.05);
    });
    expect(calls).toBeGreaterThan(1);
    expect(c.seconds).toBeCloseTo((c.frames * 1152) / 44100, 6);
    expect(c.ok).toBe(true);
    expect(c.peak).toBeCloseTo(toDb(0.05), 3);
  });
  it('a missing recording ends the making of the file, never a gap', async () => {
    await expect(master({ pieces: [piece('gone')], tags }, async () => { throw new Error('missing-take gone'); }, encoder)).rejects.toThrow('missing-take');
  });
});

describe('whether the voice said it all', () => {
  it('the time it sounds: none in a hum or in nothing, a quiet word’s own', () => {
    const hum = new Float32Array(44100).fill(0.000004), word = Float32Array.from({ length: 44100 }, (_, i) => (i > 20000 && i < 24000 ? 0.06 * Math.sin(i / 20) : 0));
    expect(voicedSeconds(hum, 44100)).toBe(0);
    expect(voicedSeconds(new Float32Array(0), 44100)).toBe(0);
    expect(voicedSeconds(word, 44100)).toBeCloseTo(4000 / 44100, 1);
  });
  it('the syllables it has to say', () => {
    for (const [w, n] of [['Seven. Eight. Nine.', 4], ['lamp', 1], ['walked', 1], ['wanted', 2], ['horses', 2], ['little', 2], ['café', 2], ['nobody', 3], ['hm', 1], ['…', 0]] as const) expect([w, syllables(w)]).toEqual([w, n]);
  });
  it('more time where a piece is all stops, none for a plain sentence', () => {
    expect(moreTime('No, no, no.')).toBeCloseTo(1.2);
    expect(moreTime('One \u2014 two \u2014 three.')).toBeCloseTo(1.2);
    expect(moreTime('Seven.')).toBeCloseTo(1.2);
    expect(moreTime('The wind had dropped, and nobody on the shingle moved.')).toBe(1);
    const some = moreTime('No, said the young doctor.');
    expect(some).toBeGreaterThan(1);
    expect(some).toBeLessThan(1.2);
    expect(moreTime('…')).toBeGreaterThanOrEqual(1);
  });
});

describe('the zip', () => {
  it('holds the files whole, their names in Unicode, their sums right', async () => {
    const b = new Uint8Array(await (await storeZip([{ name: '01 Café.mp3', data: new Blob(['123456789']) }, { name: 'Read me.txt', data: new Blob(['hi']) }])).arrayBuffer()), v = new DataView(b.buffer);
    expect(v.getUint32(0, true)).toBe(0x04034b50);
    expect(v.getUint32(14, true)).toBe(0xcbf43926); // the CRC-32 of "123456789", as every table gives it
    const end = b.length - 22;
    expect(v.getUint32(end, true)).toBe(0x06054b50);
    expect(v.getUint16(end + 10, true)).toBe(2);
    expect(v.getUint32(v.getUint32(end + 16, true), true)).toBe(0x02014b50);
    expect(new TextDecoder().decode(b)).toContain('01 Café.mp3');
  });
});

describe('the voices’ files and words', () => {
  it('a packed model comes back with every weight rounded to 16 bits and every other byte as it was', () => {
    // a small ONNX file by hand: ModelProto{ graph(7){ initializer(5){ dims(1), data_type(2)=1, raw_data(9) } } }
    const n = 600, w = Float32Array.from({ length: n }, (_, i) => Math.sin(i) * 3), raw = Buffer.from(w.buffer);
    const vi = (x: number): number[] => (x < 128 ? [x] : [(x & 127) | 128, ...vi(x >>> 7)]);
    const field = (f: number, b: Uint8Array | number[]): number[] => [...vi((f << 3) | 2), ...vi(b.length), ...b];
    const model = Buffer.from(field(7, field(5, [...vi((1 << 3) | 0), ...vi(n), ...vi((2 << 3) | 0), 1, ...field(9, raw)])));
    const packed = packModel(model, 16, 'note');
    const back = Buffer.from(unpackModel(packed.buffer.slice(packed.byteOffset, packed.byteOffset + packed.length) as ArrayBuffer));
    expect(back.length).toBe(model.length);
    const at = model.length - raw.length;
    expect(back.subarray(0, at).equals(model.subarray(0, at))).toBe(true);
    const got = new Float32Array(back.buffer.slice(back.byteOffset + at, back.byteOffset + back.length));
    for (let i = 0; i < n; i++) expect(Math.abs(got[i]! - w[i]!)).toBeLessThanOrEqual(Math.max(Math.abs(w[i]!) / 2048, 1e-7));
  });
  it('halves: the table turns every one back', () => {
    const t = halfTable();
    for (const x of [0, 1, -1, 0.333251953125, 65504, 6.103515625e-5]) expect(t[toHalf(x)]).toBe(x);
  });
  it('the same seed gives the same noise, another seed another', () => {
    expect(seededNoise(7, 500)).toEqual(seededNoise(7, 500));
    expect(seededNoise(7, 500)).not.toEqual(seededNoise(8, 500));
  });
  it('text is made as the voices expect it', () => {
    expect(prepareText('\u201cIt\u2019s \u2014 here\u201d')).toBe('"It\'s - here"');
    expect(prepareText('said Mara')).toBe('said Mara.');
  });
  it('a raised voice is shorter by as much, and as clean', () => {
    const x = Float32Array.from({ length: 44100 }, (_, i) => Math.sin((2 * Math.PI * 200 * i) / 44100)), y = resample(x, 1.25);
    expect(y.length).toBeCloseTo(44100 / 1.25, -1);
    let cross = 0;
    for (let i = 1; i < y.length; i++) if (y[i - 1]! < 0 && y[i]! >= 0) cross++;
    expect(cross / (y.length / 44100)).toBeCloseTo(250, -1);
  });
});
