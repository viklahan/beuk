/* The sound work, in plain arithmetic (it runs in a worker, and in the tests): trim a recorded line, level it, treat a
   thought, a letter or a phone gently, and hold the finished file under its peak. No noise is ever added. */
import type { LineAs } from './types';

/* What the shops ask of a file. ACX's published numbers, which Beuk's audio script already cites
   (https://help.acx.com/s/article/acx-audio-submission-requirements); other shops ask the same or less. */
export const ASK = { rate: 44100, kbps: 192, rmsMin: -23, rmsMax: -18, peakMax: -3, floorMax: -60, maxMinutes: 120, headMs: 750, tailMs: 2000 } as const;
/** What the mastering aims for, inside the limits. */
export const AIM = { rms: -20, ceiling: -3.6 } as const;

export const toDb = (x: number): number => (x > 0 ? 20 * Math.log10(x) : -Infinity);
export const fromDb = (d: number): number => 10 ** (d / 20);

const frames = (pcm: Float32Array, len: number): Float32Array => {
  const n = Math.ceil(pcm.length / len), out = new Float32Array(n);
  for (let f = 0; f < n; f++) {
    let s = 0;
    const end = Math.min(pcm.length, (f + 1) * len);
    for (let i = f * len; i < end; i++) s += pcm[i]! * pcm[i]!;
    out[f] = Math.sqrt(s / Math.max(1, end - f * len));
  }
  return out;
};

/** Loudness of the speech in it (RMS of the 10 ms pieces within 30 dB of the loudest): what pauses there are do not count. */
export function speechLevel(pcm: Float32Array, rate: number): number {
  const f = frames(pcm, Math.round(rate / 100));
  let top = 0;
  for (const x of f) top = Math.max(top, x);
  let s = 0, n = 0;
  for (const x of f) if (x > top * 0.0316) (s += x * x), n++;
  return n ? Math.sqrt(s / n) : 0;
}

/** Where the speech starts and ends, with a little air (a soft consonant starts well under the vowel after it). */
export function speechSpan(pcm: Float32Array, rate: number): [number, number] {
  const len = Math.round(rate / 200), f = frames(pcm, len);
  let top = 0;
  for (const x of f) top = Math.max(top, x);
  const gate = Math.max(top * 0.01, 0.0004);
  let a = 0, b = f.length - 1;
  while (a < b && f[a]! < gate) a++;
  while (b > a && f[b]! < gate) b--;
  return [Math.max(0, a * len - Math.round(rate * 0.03)), Math.min(pcm.length, (b + 1) * len + Math.round(rate * 0.08))];
}

/** The speech alone, its cut ends faded (5 ms in, 25 ms out) so that no join clicks. */
export function trim(pcm: Float32Array, rate: number): Float32Array {
  const [a, b] = speechSpan(pcm, rate), out = pcm.slice(a, b);
  const i = Math.min(out.length, Math.round(rate * 0.005)), o = Math.min(out.length, Math.round(rate * 0.025));
  for (let k = 0; k < i; k++) out[k]! *= k / i;
  for (let k = 0; k < o; k++) out[out.length - 1 - k]! *= k / o;
  return out;
}

/** One second-order filter over the line (the usual cookbook shapes). */
function filter(pcm: Float32Array, rate: number, type: 'low' | 'high', hz: number): void {
  const w = (2 * Math.PI * hz) / rate, c = Math.cos(w), al = Math.sin(w) / Math.SQRT2, a0 = 1 + al;
  const k = type === 'low' ? (1 - c) / 2 : (1 + c) / 2, b0 = k / a0, b1 = (type === 'low' ? 2 * k : -2 * k) / a0, a1 = (-2 * c) / a0, a2 = (1 - al) / a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < pcm.length; i++) {
    const x = pcm[i]!, y = b0 * x + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    pcm[i] = y;
  }
}
/** The line and one quiet early echo: a closer or a further room. The echo rings on past the end. */
function room(pcm: Float32Array, rate: number, ms: number, gain: number): Float32Array {
  const d = Math.round((rate * ms) / 1000), out = new Float32Array(pcm.length + d);
  out.set(pcm);
  for (let i = 0; i < pcm.length; i++) out[i + d]! += pcm[i]! * gain;
  return out;
}

const LOUDER: Record<LineAs, number> = { plain: 0, thought: -1.5, letter: 0, phone: -1, whisper: -4, shout: 1.5, impression: 0 };

/** A trimmed line as the book hears it: treated, and every line's speech at one level (a whisper under it). */
export function dress(pcm: Float32Array, rate: number, as: LineAs): Float32Array {
  let x: Float32Array = pcm.slice();
  if (as === 'thought') {
    filter(x, rate, 'low', 6500);
    x = room(x, rate, 22, 0.13);
  } else if (as === 'letter') {
    filter(x, rate, 'high', 90);
    x = room(x, rate, 30, 0.1);
  } else if (as === 'phone') {
    for (const hz of [350, 350]) filter(x, rate, 'high', hz);
    for (const hz of [3300, 3300]) filter(x, rate, 'low', hz);
  }
  const g = fromDb(AIM.rms + LOUDER[as]) / Math.max(1e-6, speechLevel(x, rate));
  for (let i = 0; i < x.length; i++) x[i]! *= g;
  return x;
}

/** Holds a stream under `ceiling`: the gain is down before the peak arrives (5 ms ahead) and goes back slowly (120 ms).
 *  What comes out is `delay` samples behind what goes in. */
export class Limiter {
  readonly delay: number;
  private readonly look: number;
  private readonly back: number;
  /** The last `look` samples, their wanted gains' rising minimum (a queue of positions), and the last `look` gains. */
  private readonly x: Float32Array;
  private readonly want: Float32Array;
  private readonly low: number[] = [];
  private readonly g: Float32Array;
  private sum: number;
  private last = 1;
  private t = 0;
  constructor(rate: number, private readonly ceiling: number) {
    this.look = Math.round(rate * 0.005);
    this.delay = this.look - 1;
    this.back = Math.exp(-1 / (rate * 0.12));
    this.x = new Float32Array(this.look);
    this.want = new Float32Array(this.look).fill(1);
    this.g = new Float32Array(this.look).fill(1);
    this.sum = this.look;
  }
  run(input: Float32Array, gain: number): Float32Array {
    const out = new Float32Array(input.length), { look, x, want, low, g, ceiling, back } = this;
    for (let i = 0; i < input.length; i++) {
      const v = input[i]! * gain, a = Math.abs(v), t = this.t++, p = t % look;
      x[p] = v;
      want[p] = a > ceiling ? ceiling / a : 1;
      while (low.length && want[low[low.length - 1]! % look]! >= want[p]!) low.pop();
      low.push(t);
      if (low[0]! <= t - look) low.shift();
      // the lowest gain any sample from here to `look` ahead wants, let go slowly, then averaged into a ramp
      this.last = Math.min(want[low[0]! % look]!, 1 - (1 - this.last) * back);
      this.sum += this.last - g[p]!;
      g[p] = this.last;
      const at = (t + 1) % look; // the oldest sample held: the one whose gains are all known now
      out[i] = Math.max(-ceiling, Math.min(ceiling, x[at]! * Math.min(1, this.sum / look)));
    }
    return out;
  }
}

/** The numbers of a file, taken as its sound goes by. */
export type Measured = { seconds: number; rms: number; peak: number; floor: number };
export class Meter {
  private s = 0;
  private n = 0;
  private top = 0;
  private ws = 0;
  private wn = 0;
  private quiet = Infinity;
  private readonly win: number;
  constructor(private readonly rate: number) {
    this.win = Math.round(rate / 2);
  }
  add(pcm: Float32Array): void {
    for (let i = 0; i < pcm.length; i++) {
      const v = pcm[i]!, q = v * v;
      this.s += q;
      this.ws += q;
      if (v > this.top) this.top = v;
      else if (-v > this.top) this.top = -v;
      if (++this.wn === this.win) {
        this.quiet = Math.min(this.quiet, this.ws / this.win);
        this.ws = this.wn = 0;
      }
    }
    this.n += pcm.length;
  }
  /** RMS of the whole file, its highest sample, and its quietest half second (the noise floor), in dB. */
  read(): Measured {
    return { seconds: this.n / this.rate, rms: toDb(Math.sqrt(this.s / Math.max(1, this.n))), peak: toDb(this.top), floor: this.quiet === Infinity ? -Infinity : toDb(Math.sqrt(this.quiet)) };
  }
}

export type Fault = 'quiet' | 'loud' | 'peak' | 'floor' | 'long';
/** What a finished file's own numbers say against what the shops ask. */
export function faults(m: Measured): Fault[] {
  const out: Fault[] = [];
  if (m.rms < ASK.rmsMin) out.push('quiet');
  if (m.rms > ASK.rmsMax) out.push('loud');
  if (m.peak > ASK.peakMax) out.push('peak');
  if (m.floor > ASK.floorMax) out.push('floor');
  if (m.seconds > ASK.maxMinutes * 60) out.push('long');
  return out;
}
