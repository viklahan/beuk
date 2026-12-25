/**
 * How alike two drawings are, when they come from two different fonts.
 *
 * A drawing is turned into columns; each column says in which direction the edges run at each height. Two drawings are
 * laid over each other with their columns allowed to stretch and shrink (a letter is wider in one font than in
 * another), and what still differs is the distance. Nothing here knows what a letter means.
 */
import { rasterise, boxOf, type Frame } from "../legacy/shape.js";

/** Rows of the picture that lie between the headline's top edge and the foot of the letters. */
export const BODY = 32;
export const ABOVE = 26;
export const BELOW = 26;
export const HEIGHT = ABOVE + BODY + BELOW;
const STEP = 2;
const RISE = 3;
const ROWS = Math.ceil(HEIGHT / RISE);
const WAYS = 4;
const DIM = ROWS * WAYS;

export interface Picture { w: number; ink: Float32Array }
export interface Drawing { n: number; v: Float32Array; norm: Float32Array; /** Width of the ink in body heights. */ width: number }

/** Outlines (em, y up) on their line: the headline's top edge on row ABOVE, the foot BODY rows lower. */
export function pictureOf(contours: ArrayLike<number>[], frame: Frame): Picture | null {
  const box = boxOf(contours);
  if (!box) return null;
  const k = BODY / (frame.top - frame.foot), w = Math.min(400, Math.ceil((box.x1 - box.x0) * k) + 8);
  const side = Math.max(w, HEIGHT);
  const sq = rasterise(contours.map((c) => {
    const p = new Float64Array(c.length);
    for (let i = 0; i < c.length; i += 2) { p[i] = (c[i] - box.x0) * k + 4; p[i + 1] = ABOVE + (frame.top - c[i + 1]) * k; }
    return p;
  }), side);
  const ink = new Float32Array(w * HEIGHT);
  for (let y = 0; y < HEIGHT; y++) for (let x = 0; x < w; x++) ink[y * w + x] = sq[y * side + x];
  return { w, ink };
}

/**
 * How far a font leans: sideways per unit of height, 0 for an upright one. Its stems say so: of all edges that rise
 * more than they run, the lean where most of their length lies.
 */
export function leanOf(shapes: Iterable<{ contours: ArrayLike<number>[] }>): number {
  const bins = new Float64Array(81); // -0.6 … 0.6
  for (const { contours } of shapes) for (const c of contours) {
    for (let i = 0; i + 1 < c.length; i += 2) {
      const j = i + 2 < c.length ? i + 2 : 0, dx = c[j] - c[i], dy = c[j + 1] - c[i + 1];
      if (Math.abs(dy) < 0.02 || Math.abs(dx) > 0.6 * Math.abs(dy)) continue;
      const at = (dx / dy + 0.6) / 0.015, k = Math.min(79, Math.floor(at)), len = dy * dy; // a long stem over many short steps of a curve
      bins[k] += len * (1 - at + k); bins[k + 1] += len * (at - k);
    }
  }
  let best = 40;
  for (let k = 1; k < 80; k++) if (bins[k - 1] + bins[k] + bins[k + 1] > bins[best - 1] + bins[best] + bins[best + 1]) best = k;
  const s = bins[best - 1] + bins[best] + bins[best + 1];
  if (!s) return 0;
  const lean = (best + (bins[best + 1] - bins[best - 1]) / s) * 0.015 - 0.6;
  return Math.abs(lean) < 0.03 ? 0 : lean;
}

/** A light blur, so that the rough edge of a small picture has one direction and not many. */
function soft(a: Float32Array, w: number, h: number): Float32Array {
  const m = new Float32Array(w * h), o = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; m[i] = 0.25 * (x ? a[i - 1] : 0) + 0.5 * a[i] + 0.25 * (x + 1 < w ? a[i + 1] : 0); }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; o[i] = 0.25 * (y ? m[i - w] : 0) + 0.5 * m[i] + 0.25 * (y + 1 < h ? m[i + w] : 0); }
  return o;
}

/** [1 2 1] along one side of a grid. */
function smooth(v: Float32Array, count: number, step: number, lines: number, jump: number): void {
  for (let l = 0; l < lines; l++) for (let c = 0; c < WAYS; c++) {
    let at = l * jump + c, before = 0, here = v[at];
    for (let i = 0; i < count; i++, at += step) { const next = i + 1 < count ? v[at + step] : 0; v[at] = 0.25 * before + 0.5 * here + 0.25 * next; before = here; here = next; }
  }
}

/** The picture as columns of edge directions. */
export function drawingOf(p: Picture): Drawing | null {
  const { w } = p, h = HEIGHT, ink = soft(p.ink, w, h);
  let x0 = w, x1 = -1;
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) if (ink[i] > 0.3) { if (x < x0) x0 = x; if (x > x1) x1 = x; }
  if (x1 < x0) return null;
  const n = Math.max(1, Math.ceil((x1 - x0 + 1) / STEP));
  const v = new Float32Array(n * DIM), norm = new Float32Array(n);
  for (let y = 1; y < h - 1; y++) for (let x = Math.max(1, x0 - 1); x <= Math.min(w - 2, x1 + 1); x++) {
    const i = y * w + x;
    // the slope of the ink, over a square of three
    const l = ink[i - w - 1] + 2 * ink[i - 1] + ink[i + w - 1], r = ink[i - w + 1] + 2 * ink[i + 1] + ink[i + w + 1];
    const u = ink[i - w - 1] + 2 * ink[i - w] + ink[i - w + 1], d = ink[i + w - 1] + 2 * ink[i + w] + ink[i + w + 1];
    const gx = r - l, gy = d - u;
    if (gx === 0 && gy === 0) continue;
    const m = Math.sqrt(gx * gx + gy * gy);
    if (m < 0.08) continue;
    let a = (Math.atan2(gy, gx) / Math.PI) * WAYS; // the way of the edge, not its side
    if (a < 0) a += WAYS;
    const k = Math.floor(a), f = a - k, k0 = k % WAYS, k1 = (k + 1) % WAYS;
    // shared among the four cells around it
    const cx = (x - x0) / STEP - 0.25, cy = (y - 1) / RISE, ix = Math.floor(cx), iy = Math.floor(cy), fx = cx - ix, fy = cy - iy;
    for (let q = 0; q < 2; q++) {
      const col = ix + q;
      if (col < 0 || col >= n) continue;
      for (let s = 0; s < 2; s++) {
        const row = iy + s;
        if (row >= ROWS) continue;
        const e = m * (q ? fx : 1 - fx) * (s ? fy : 1 - fy), at = (col * ROWS + row) * WAYS;
        v[at + k0] += e * (1 - f); v[at + k1] += e * f;
      }
    }
  }
  smooth(v, n, DIM, ROWS, WAYS);
  smooth(v, ROWS, WAYS, n, DIM);
  for (let k = 0; k < n; k++) { let s = 0; for (let i = k * DIM; i < (k + 1) * DIM; i++) { s += v[i]; v[i] = Math.sqrt(v[i]); } norm[k] = s; }
  return { n, v, norm, width: (x1 - x0 + 1) / BODY };
}

/** 0 for the same drawing; two unlike letters come out near 1. */
export function distance(a: Drawing, b: Drawing): number {
  const n = a.n, m = b.n;
  const D = new Float32Array((n + 1) * (m + 1)).fill(Infinity);
  D[0] = 0;
  const wa = 1 / n, wb = 1 / m; // each drawing counts the same, however wide
  let ea = 0, eb = 0;
  for (let i = 0; i < n; i++) ea += a.norm[i];
  for (let j = 0; j < m; j++) eb += b.norm[j];
  const mean = (ea / n + eb / m) / 2 || 1;
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) {
    if (Math.abs((i - 0.5) * wa - (j - 0.5) * wb) > 0.28) continue;
    let dot = 0;
    const p = (i - 1) * DIM, q = (j - 1) * DIM;
    for (let k = 0; k < DIM; k++) dot += a.v[p + k] * b.v[q + k];
    const c = Math.max(0, a.norm[i - 1] + b.norm[j - 1] - 2 * dot) / mean;
    const at = i * (m + 1) + j;
    const s = Math.min(D[at - m - 2] + c * (wa + wb), D[at - m - 1] + 1.25 * c * wa * 1.0 + 0.02 * wa, D[at - 1] + 1.25 * c * wb + 0.02 * wb);
    if (s < D[at]) D[at] = s;
  }
  const d = D[(n + 1) * (m + 1) - 1] / 2;
  const wide = Math.abs(Math.log(a.width / b.width));
  return d + 0.15 * Math.max(0, wide - 0.25);
}
