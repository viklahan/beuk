/* A finished MP3, read back: its frames walked (length, bit rate, one channel, constant), then decoded by the browser a
   minute at a time and measured. What the maker says of a file comes from here, never from what it meant to make. */
import { ASK, Meter, type Measured } from './sound';

const RATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
export type Mp3Facts = { rate: number; channels: number; kbps: number; constant: boolean; frames: number; seconds: number };
export type Checked = Measured & Mp3Facts & { ok: boolean };

/** Where each frame starts, and the facts its headers state (MPEG-1 layer III). */
export function readFrames(b: Uint8Array): { at: number[]; facts: Mp3Facts } {
  let p = 0;
  if (b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) p = 10 + ((b[6]! << 21) | (b[7]! << 14) | (b[8]! << 7) | b[9]!);
  const at: number[] = [];
  let kbps = 0, constant = true, rate = 0, channels = 0;
  while (p + 4 <= b.length && b[p] === 0xff && (b[p + 1]! & 0xfe) === 0xfa) {
    const k = RATES[b[p + 2]! >> 4]!, r = [44100, 48000, 32000][(b[p + 2]! >> 2) & 3]!;
    if (!k || !r) break;
    if (kbps && k !== kbps) constant = false;
    kbps ||= k;
    rate = r;
    channels = b[p + 3]! >> 6 === 3 ? 1 : 2;
    at.push(p);
    p += Math.floor((144000 * k) / r) + ((b[p + 2]! >> 1) & 1);
  }
  return { at, facts: { rate, channels, kbps, constant, frames: at.length, seconds: rate ? (at.length * 1152) / rate : 0 } };
}

export async function check(mp3: Uint8Array, decode: (b: ArrayBuffer) => Promise<Float32Array>): Promise<Checked> {
  const { at, facts } = readFrames(mp3), m = new Meter(ASK.rate), MINUTE = 2300, EARLY = 6;
  for (let f = 0; f < at.length; f += MINUTE) {
    // a few frames early: a frame can lean on the ones before it, so its first ones are decoded and not counted
    const a = Math.max(0, f - EARLY), z = Math.min(at.length, f + MINUTE);
    const pcm = await decode(mp3.slice(at[a]!, at[z] ?? mp3.length).buffer as ArrayBuffer);
    m.add(f ? pcm.subarray(Math.max(0, pcm.length - (z - f) * 1152)) : pcm);
  }
  const r = m.read();
  return { ...facts, rms: r.rms, peak: r.peak, floor: r.floor, ok: facts.rate === ASK.rate && facts.channels === 1 && facts.kbps === ASK.kbps && facts.constant };
}

let audio: OfflineAudioContext | null = null;
/** The browser's own MP3 decoder. */
export async function browserDecode(b: ArrayBuffer): Promise<Float32Array> {
  audio ??= new OfflineAudioContext(1, 1, ASK.rate);
  return (await audio.decodeAudioData(b)).getChannelData(0);
}
