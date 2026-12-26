/**
 * What a drawn letter looks like: outlines to a small picture, and the small network that names it.
 *
 * The network was trained on pieces of letters cut from open Unicode fonts (README.md lists them); it returns a
 * likelihood for each visual label, never a decision. Everything here is plain arithmetic: no DOM, no canvas.
 */
import type { GlyphShape } from "./types.js";

export const SIDE = 128;
/** On the picture the headline's top edge sits on row 36 and the foot of the letters on row 84. */
export const TOP = 36;
export const BODY = 48;

/** Signed-area accumulation: exact anti-aliased coverage, nonzero filling for overlapping parts. */
export function rasterise(contours: ArrayLike<number>[], side = SIDE): Float32Array {
  const acc = new Float64Array(side * side + side + 4);
  for (const c of contours) {
    const n = c.length;
    for (let i = 0; i < n; i += 2) edge(acc, side, c[i], c[i + 1], c[(i + 2) % n], c[(i + 3) % n]);
  }
  const out = new Float32Array(side * side);
  for (let y = 0; y < side; y++) {
    let a = 0;
    for (let x = 0; x < side; x++) {
      a += acc[y * side + x];
      out[y * side + x] = Math.min(1, Math.abs(a));
    }
  }
  return out;
}

function edge(acc: Float64Array, side: number, x0: number, y0: number, x1: number, y1: number): void {
  if (y0 === y1) return;
  let dir = 1;
  if (y0 > y1) { dir = -1; [x0, y0, x1, y1] = [x1, y1, x0, y0]; }
  if (y1 <= 0 || y0 >= side) return;
  const slope = (x1 - x0) / (y1 - y0);
  let x = x0;
  if (y0 < 0) { x -= y0 * slope; y0 = 0; }
  const last = Math.min(side, Math.ceil(y1));
  for (let y = Math.floor(y0); y < last; y++) {
    const row = y * side;
    const dy = Math.min(y + 1, y1) - Math.max(y, y0);
    const xn = x + slope * dy;
    const d = dy * dir;
    let a = Math.min(x, xn), b = Math.max(x, xn);
    a = Math.min(Math.max(a, 0), side - 1.001);
    b = Math.min(Math.max(b, 0), side - 1.001);
    const a0 = Math.floor(a), b1 = Math.ceil(b);
    if (b1 <= a0 + 1) {
      const m = 0.5 * (a + b) - a0;
      acc[row + a0] += d - d * m;
      if (a0 + 1 < side) acc[row + a0 + 1] += d * m;
    } else {
      const s = 1 / (b - a);
      const f0 = a - a0;
      const first = 0.5 * s * (1 - f0) * (1 - f0);
      const f1 = b - b1 + 1;
      const end = 0.5 * s * f1 * f1;
      acc[row + a0] += d * first;
      if (b1 === a0 + 2) acc[row + a0 + 1] += d * (1 - first - end);
      else {
        const second = s * (1.5 - f0);
        acc[row + a0 + 1] += d * (second - first);
        for (let i = a0 + 2; i < b1 - 1; i++) acc[row + i] += d * s;
        const before = second + (b1 - a0 - 3) * s;
        acc[row + b1 - 1] += d * (1 - before - end);
      }
      if (b1 < side) acc[row + b1] += d * end;
    }
    x = xn;
  }
}

export interface Box { x0: number; y0: number; x1: number; y1: number }
/**
 * A drawing without what cannot be drawn: contours of one or two points or with no width or height leave no ink and go;
 * points that are no numbers, or lie absurdly far off, mean that the font is damaged there, and that is said.
 */
export function tidy(s: GlyphShape): { shape: GlyphShape; hurt: boolean } {
  let hurt = !Number.isFinite(s.advance);
  const contours = s.contours.filter((c) => {
    for (let i = 0; i < c.length; i++) if (!(Math.abs(c[i]) < 50)) { hurt = true; return false; }
    return c.length >= 6 && c.length % 2 === 0 && boxOf([c]) !== null;
  });
  if (!hurt && contours.length === s.contours.length) return { shape: s, hurt };
  return { shape: { contours, advance: Number.isFinite(s.advance) ? s.advance : 0 }, hurt };
}

export function boxOf(contours: ArrayLike<number>[]): Box | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const c of contours) for (let i = 0; i < c.length; i += 2) {
    if (c[i] < x0) x0 = c[i]; if (c[i] > x1) x1 = c[i];
    if (c[i + 1] < y0) y0 = c[i + 1]; if (c[i + 1] > y1) y1 = c[i + 1];
  }
  return x1 > x0 && y1 > y0 ? { x0, y0, x1, y1 } : null;
}

/** Where a font's letters stand: the top edge of the headline and the foot, in em. */
export interface Frame { top: number; foot: number }

/** The height most letters share is the headline; the depth most share is the foot. `weight` is how often each is used. */
export function frameOf(boxes: Box[], weight: number[]): Frame | null {
  if (!boxes.length) return null;
  const tall = boxes.map((b, i) => ({ b, w: Math.min(weight[i], 40) + 4 }));
  // how tall letters are here: the usual, so that one freak (a rule, a stray point far off) does not set the scale
  const heights = tall.map((t) => ({ h: t.b.y1 - t.b.y0, w: t.w })).sort((a, b) => a.h - b.h);
  let half = heights.reduce((a, t) => a + t.w, 0) * 0.7, size = heights[heights.length - 1].h;
  for (const t of heights) if ((half -= t.w) <= 0) { size = Math.min(size, 1.7 * t.h); break; }
  const mode = (get: (b: Box) => number, ok: (b: Box) => boolean) => {
    const v = tall.filter((t) => ok(t.b));
    let best = 0, at = 0;
    for (const t of v) {
      let s = 0;
      for (const u of v) if (Math.abs(get(u.b) - get(t.b)) < 0.012 * size * 1.6) s += u.w;
      if (s > best) { best = s; at = get(t.b); }
    }
    const near = v.filter((u) => Math.abs(get(u.b) - at) < 0.012 * size * 1.6).map((u) => get(u.b)).sort((a, b) => a - b);
    return near.length ? near[near.length >> 1] : NaN;
  };
  // letters reach well below and above the middle; marks do not
  const top = mode((b) => b.y1, (b) => b.y1 - b.y0 > 0.3 * size);
  const foot = mode((b) => b.y0, (b) => b.y1 - b.y0 > 0.3 * size && b.y0 < top - 0.25 * size);
  if (!(top > foot)) return null;
  return { top, foot };
}

/** The letter on its line: 128 by 128, centred sideways on its ink. */
export function picture(shape: GlyphShape, frame: Frame): Float32Array | null {
  const box = boxOf(shape.contours);
  if (!box) return null;
  const k = BODY / (frame.top - frame.foot);
  const left = (box.x0 + box.x1) / 2 - SIDE / 2 / k;
  return rasterise(shape.contours.map((c) => {
    const p = new Float64Array(c.length);
    for (let i = 0; i < c.length; i += 2) { p[i] = (c[i] - left) * k; p[i + 1] = TOP + (frame.top - c[i + 1]) * k; }
    return p;
  }));
}

/** The part of a letter left or right of an upright cut. */
function side(shape: GlyphShape, at: number, right: boolean): GlyphShape {
  const inside = (x: number) => (right ? x >= at : x <= at);
  const contours: Float64Array[] = [];
  for (const c of shape.contours) {
    const out: number[] = [];
    for (let i = 0; i < c.length; i += 2) {
      const j = (i + 2) % c.length, x0 = c[i], y0 = c[i + 1], x1 = c[j], y1 = c[j + 1];
      if (inside(x0)) out.push(x0, y0);
      if (inside(x0) !== inside(x1)) out.push(at, y0 + ((at - x0) / (x1 - x0)) * (y1 - y0));
    }
    if (out.length > 4) contours.push(Float64Array.from(out));
  }
  return { contours, advance: shape.advance };
}

/**
 * A joined letter drawn as one piece and never taught (nya, cya, lpa) is a half letter and a whole one side by side:
 * the two halves of the drawing are read on their own, at several cuts.
 */
export function joined(shape: GlyphShape, frame: Frame, reader: ShapeReader): { label: string; shape: number }[] {
  const box = boxOf(shape.contours), h = frame.top - frame.foot;
  if (!box || box.x1 - box.x0 < 0.75 * h) return [];
  const best = new Map<string, number>();
  for (let k = 0; k < 8; k++) {
    const at = box.x0 + (box.x1 - box.x0) * (0.26 + 0.07 * k);
    const a = picture(side(shape, at, false), frame), b = picture(side(shape, at, true), frame);
    if (!a || !b) continue;
    const l = reader.read(a), r = reader.read(b);
    const top = (v: Float32Array, is: RegExp) => reader.labels.map((label, i) => ({ label, v: v[i] })).filter((o) => is.test(o.label)).sort((p, q) => q.v - p.v).slice(0, 3);
    for (const x of top(l, /^[\u0915-\u0939](\u094d[\u0915-\u0939])?\u094d$/)) for (const y of top(r, /^[\u0915-\u0939]$/)) {
      best.set(x.label + y.label, Math.max(best.get(x.label + y.label) ?? -Infinity, x.v + y.v));
    }
  }
  return [...best].map(([label, v]) => ({ label, shape: v })).sort((p, q) => q.shape - p.shape).slice(0, 6);
}

/** A letter with a dot of its own over the headline, as a whole piece: the letter without it, or null. */
export function undotted(shape: GlyphShape, frame: Frame): GlyphShape | null {
  if (shape.contours.length < 2) return null;
  const h = frame.top - frame.foot;
  const dot = shape.contours.filter((c) => {
    const b = boxOf([c]);
    if (!b) return false;
    const w = b.x1 - b.x0, t = b.y1 - b.y0;
    return b.y0 > frame.top - 0.05 * h && w < 0.35 * h && t < 0.35 * h && w > 0.6 * t && w < 1.7 * t;
  });
  if (dot.length !== 1) return null;
  return { contours: shape.contours.filter((c) => c !== dot[0]), advance: shape.advance };
}

function halved(im: Float32Array): Float32Array {
  const n = SIDE / 2, out = new Float32Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = 2 * y * SIDE + 2 * x;
    out[y * n + x] = (im[i] + im[i + 1] + im[i + SIDE] + im[i + SIDE + 1]) / 4;
  }
  return out;
}

/** The ink alone, blown up to 48 by 48, so that a dot, a hook and a stroke can be told apart. */
function closeUp(im: Float32Array): Float32Array {
  let y0 = SIDE, y1 = 0, x0 = SIDE, x1 = 0;
  for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) if (im[y * SIDE + x] > 0.35) {
    if (y < y0) y0 = y; if (y + 1 > y1) y1 = y + 1; if (x < x0) x0 = x; if (x + 1 > x1) x1 = x + 1;
  }
  const out = new Float32Array(48 * 48);
  if (y1 <= y0) return out;
  const s = Math.max(Math.max(y1 - y0, x1 - x0) / 44, 0.12);
  const cy = (y0 + y1) / 2, cx = (x0 + x1) / 2;
  const at = (y: number, x: number) => (y >= 0 && y < SIDE && x >= 0 && x < SIDE ? im[y * SIDE + x] : 0);
  for (let j = 0; j < 144; j++) {
    const y = cy + ((j + 0.5) / 3 - 24) * s - 0.5, yf = Math.floor(y), fy = y - yf;
    if (yf < -1 || yf >= SIDE) continue;
    for (let i = 0; i < 144; i++) {
      const x = cx + ((i + 0.5) / 3 - 24) * s - 0.5, xf = Math.floor(x), fx = x - xf;
      if (xf < -1 || xf >= SIDE) continue;
      const v = (at(yf, xf) * (1 - fx) + at(yf, xf + 1) * fx) * (1 - fy) + (at(yf + 1, xf) * (1 - fx) + at(yf + 1, xf + 1) * fx) * fy;
      out[((j / 3) | 0) * 48 + ((i / 3) | 0)] += v / 9;
    }
  }
  return out;
}

interface Conv { size: number; stride: number; from: number; to: number; w: Float32Array; b: Float32Array }

/** Names shapes. The weights file is one JSON line (labels, sizes, scales) and then signed bytes. */
export class ShapeReader {
  readonly labels: string[];
  private towers: Conv[][] = [[], []];
  private w1: Float32Array; private b1: Float32Array; private w2: Float32Array; private b2: Float32Array;
  private hidden: number;

  constructor(data: Uint8Array) {
    const end = data.indexOf(10);
    const head = JSON.parse(new TextDecoder().decode(data.subarray(0, end))) as {
      labels: string[]; channels: number[]; hidden: number; parts: { n: string; shape: number[] }[];
    };
    this.labels = head.labels;
    this.hidden = head.hidden;
    let o = end + 1;
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const read = (outs: number, len: number): { w: Float32Array; b: Float32Array } => {
      // one scale and one bias per output, then the weights as bytes (the output varies fastest)
      const scale = new Float32Array(outs), b = new Float32Array(outs);
      for (let i = 0; i < outs; i++, o += 4) scale[i] = view.getFloat32(o, true);
      for (let i = 0; i < outs; i++, o += 4) b[i] = view.getFloat32(o, true);
      const w = new Float32Array(len);
      for (let i = 0; i < len; i++) w[i] = view.getInt8(o++) * scale[i % outs];
      return { w, b };
    };
    for (let t = 0; t < 2; t++) {
      let from = 1;
      head.channels.forEach((to, i) => {
        const size = i ? 3 : 5;
        this.towers[t].push({ size, stride: i ? 1 : 2, from, to, ...read(to, size * size * from * to) });
        from = to;
      });
    }
    const flat = (16 + 9) * head.channels[head.channels.length - 1];
    ({ w: this.w1, b: this.b1 } = read(this.hidden, flat * this.hidden));
    ({ w: this.w2, b: this.b2 } = read(this.labels.length, this.hidden * this.labels.length));
  }

  /** ln-likelihood for every label. */
  read(im: Float32Array): Float32Array {
    const parts = [this.tower(0, halved(im), 64), this.tower(1, closeUp(im), 48)];
    const h = new Float32Array(this.hidden);
    h.set(this.b1);
    let row = 0;
    for (const p of parts) for (let i = 0; i < p.length; i++, row++) {
      const v = p[i];
      if (v === 0) continue;
      const at = row * this.hidden;
      for (let j = 0; j < this.hidden; j++) h[j] += v * this.w1[at + j];
    }
    const n = this.labels.length;
    const out = new Float32Array(n);
    out.set(this.b2);
    for (let i = 0; i < this.hidden; i++) {
      const v = h[i];
      if (v <= 0) continue;
      const at = i * n;
      for (let j = 0; j < n; j++) out[j] += v * this.w2[at + j];
    }
    let max = -Infinity;
    for (const v of out) if (v > max) max = v;
    let sum = 0;
    for (const v of out) sum += Math.exp(v - max);
    const z = max + Math.log(sum);
    for (let j = 0; j < n; j++) out[j] -= z;
    return out;
  }

  private tower(t: number, input: Float32Array, side: number): Float32Array {
    let x = input;
    this.towers[t].forEach((c, layer) => {
      const n = c.stride === 2 ? side / 2 : side;
      const y = new Float32Array(n * n * c.to);
      const pad = c.size >> 1;
      for (let r = 0; r < n; r++) for (let q = 0; q < n; q++) {
        const o = (r * n + q) * c.to;
        for (let k = 0; k < c.to; k++) y[o + k] = c.b[k];
        for (let a = 0; a < c.size; a++) {
          const yy = r * c.stride + a - pad;
          if (yy < 0 || yy >= side) continue;
          for (let b = 0; b < c.size; b++) {
            const xx = q * c.stride + b - pad;
            if (xx < 0 || xx >= side) continue;
            const from = (yy * side + xx) * c.from;
            let w = (a * c.size + b) * c.from * c.to;
            for (let i = 0; i < c.from; i++, w += c.to) {
              const v = x[from + i];
              if (v === 0) continue;
              for (let k = 0; k < c.to; k++) y[o + k] += v * c.w[w + k];
            }
          }
        }
        for (let k = 0; k < c.to; k++) if (y[o + k] < 0) y[o + k] = 0;
      }
      if (layer === 0) { x = y; side = n; return; }
      const m = n / 2;
      const p = new Float32Array(m * m * c.to);
      for (let r = 0; r < n; r++) for (let q = 0; q < n; q++) {
        const from = (r * n + q) * c.to, to = ((r >> 1) * m + (q >> 1)) * c.to;
        for (let k = 0; k < c.to; k++) if (y[from + k] > p[to + k]) p[to + k] = y[from + k];
      }
      x = p; side = m;
    });
    return x;
  }
}

/** Ink smaller than any dot of a letter: some fonts pad their letters with such specks. */
export function isSpeck(s: GlyphShape): boolean {
  const b = boxOf(s.contours);
  return !b || (b.x1 - b.x0 < 0.03 && b.y1 - b.y0 < 0.03);
}

/** A piece of the headline alone, which some fonts set beside a letter whose own headline is open. */
export function isHeadline(s: GlyphShape, frame: Frame): boolean {
  const b = boxOf(s.contours), h = frame.top - frame.foot;
  return !!b && s.contours.length === 1 && s.advance < 0.02 && Math.abs(b.y1 - frame.top) < 0.04 * h && b.y1 - b.y0 < 0.2 * h && b.y0 > frame.top - 0.2 * h;
}

/** The hollow upright box that stands for "no such letter". */
export function isBox(s: GlyphShape): boolean {
  if (s.contours.length !== 2) return false;
  // one line within the other: two strokes side by side are a double danda
  const [p, q] = s.contours.map((c) => boxOf([c]));
  if (!p || !q || Math.min(p.x1, q.x1) - Math.max(p.x0, q.x0) < 0.5 * Math.max(p.x1 - p.x0, q.x1 - q.x0)) return false;
  return s.contours.every((c) => {
    if (c.length < 8 || c.length > 14) return false;
    const b = boxOf([c]);
    if (!b) return false;
    for (let i = 0; i < c.length; i += 2) {
      const onX = Math.min(Math.abs(c[i] - b.x0), Math.abs(c[i] - b.x1)), onY = Math.min(Math.abs(c[i + 1] - b.y0), Math.abs(c[i + 1] - b.y1));
      if (onX > 0.01 || onY > 0.01) return false;
    }
    return b.y1 - b.y0 > 0.25;
  });
}
