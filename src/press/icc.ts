import { PressUnsupported } from './pdf.js';

/**
 * RGB → press CMYK through ICC profiles, in our own code.
 *
 * What is computed is what the Ghostscript path asks LittleCMS for:
 * relative colorimetric with black point compensation, from an RGB
 * matrix/tone-curve profile (sRGB) to the press profile's B2A1 table.
 * Measured 2026-12-25 on Ghostscript 10.02.1 with a probe page of 72
 * colours: its numbers match LittleCMS's own calculator (transicc) with
 * exactly that intent and compensation, and no other combination.
 *
 * Sources: ICC.1:2001-04 / ICC.1:2022 (profile layout, lut8/lut16,
 * curves), and for the black point the method LittleCMS uses
 * (cmsDetectDestinationBlackPoint, after Adobe's published black point
 * compensation algorithm), so that the darkest tones agree too.
 */

type Vec3 = [number, number, number];
export type Cmyk = [number, number, number, number];

/** The D50 white of the profile connection space (ICC.1 §7.2.16). */
const D50: Vec3 = [0.9642, 1, 0.8249];

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

function xyzToLab(x: number, y: number, z: number): Vec3 {
  const f = (t: number): number => (t <= 216 / 24389 ? (841 / 108) * t + 16 / 116 : Math.cbrt(t));
  const fx = f(x / D50[0]);
  const fy = f(y / D50[1]);
  const fz = f(z / D50[2]);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

function labToXyz(l: number, a: number, b: number): Vec3 {
  const g = (t: number): number => (t <= 24 / 116 ? (108 / 841) * (t - 16 / 116) : t * t * t);
  const y = (l + 16) / 116;
  return [g(y + 0.002 * a) * D50[0], g(y) * D50[1], g(y - 0.005 * b) * D50[2]];
}

/* ------------------------------ profile file ------------------------------ */

class ProfileFile {
  readonly tags = new Map<string, Buffer>();
  readonly deviceClass: string;
  readonly space: string;
  readonly pcs: string;

  constructor(readonly b: Buffer) {
    if (b.length < 132 || b.toString('latin1', 36, 40) !== 'acsp') throw new PressUnsupported('a colour profile in it is not an ICC profile');
    this.deviceClass = b.toString('latin1', 12, 16);
    this.space = b.toString('latin1', 16, 20).trim();
    this.pcs = b.toString('latin1', 20, 24).trim();
    const n = b.readUInt32BE(128);
    if (132 + n * 12 > b.length) throw new PressUnsupported('a colour profile in it is damaged');
    for (let i = 0; i < n; i += 1) {
      const e = 132 + i * 12;
      const at = b.readUInt32BE(e + 4);
      const len = b.readUInt32BE(e + 8);
      if (at + len > b.length) throw new PressUnsupported('a colour profile in it is damaged');
      this.tags.set(b.toString('latin1', e, e + 4), b.subarray(at, at + len));
    }
  }
}

/** A tone curve tag (curv or para) as a function on 0…1. */
function toneCurve(t: Buffer | undefined): (v: number) => number {
  const type = t?.toString('latin1', 0, 4);
  if (t && type === 'curv') {
    const n = t.readUInt32BE(8);
    if (n === 0) return (v) => v;
    if (n === 1) {
      const gamma = t.readUInt16BE(12) / 256;
      return (v) => clamp01(v) ** gamma;
    }
    const table = Array.from({ length: n }, (_, i) => t.readUInt16BE(12 + i * 2) / 65535);
    return (v) => {
      const p = clamp01(v) * (n - 1);
      const i = Math.min(n - 2, Math.floor(p));
      return table[i] + (table[i + 1] - table[i]) * (p - i);
    };
  }
  if (t && type === 'para') {
    const fn = t.readUInt16BE(8);
    const count = [1, 3, 4, 5, 7][fn];
    if (count === undefined) throw new PressUnsupported('a colour profile in it uses an unknown tone curve');
    const p = Array.from({ length: count }, (_, i) => t.readInt32BE(12 + i * 4) / 65536);
    const [g, a = 1, b = 0, c = 0, d = 0, e = 0, f = 0] = p;
    if (fn === 0) return (v) => clamp01(v) ** g;
    if (fn === 1) return (v) => (v >= -b / a ? (a * v + b) ** g : 0);
    if (fn === 2) return (v) => (v >= -b / a ? (a * v + b) ** g + c : c);
    if (fn === 3) return (v) => (v >= d ? (a * v + b) ** g : c * v);
    return (v) => (v >= d ? (a * v + b) ** g + e : c * v + f);
  }
  throw new PressUnsupported('a colour profile in it has no readable tone curve');
}

/* ------------------------------ RGB side ------------------------------ */

/** An RGB space given by a matrix and tone curves: device RGB → XYZ (D50). */
export interface RgbSource {
  curves: [(v: number) => number, (v: number) => number, (v: number) => number];
  /** Rows X, Y, Z. */
  matrix: [Vec3, Vec3, Vec3];
}

/** sRGB (IEC 61966-2-1) with its primaries adapted to D50 — the space
 *  DeviceRGB is read as, by browsers and by Ghostscript's default_rgb.icc
 *  (whose own colorants these are). */
export const SRGB: RgbSource = (() => {
  const c = (v: number): number => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return {
    curves: [c, c, c],
    matrix: [
      [0.436065673828125, 0.3851470947265625, 0.14306640625],
      [0.2224884033203125, 0.7168731689453125, 0.06060791015625],
      [0.013916015625, 0.097076416015625, 0.7140960693359375],
    ],
  };
})();

/** An embedded RGB profile, when it is the matrix/curve kind; a table
 *  based RGB profile is not read here. */
export function rgbSourceFromProfile(bytes: Buffer): RgbSource {
  const p = new ProfileFile(bytes);
  if (p.space !== 'RGB' || p.pcs !== 'XYZ') throw new PressUnsupported(`an embedded colour profile is ${p.space}/${p.pcs}, not a plain RGB one`);
  if (p.tags.has('A2B0') || p.tags.has('A2B1')) throw new PressUnsupported('an embedded RGB profile is table based');
  const col = (k: string): Vec3 => {
    const t = p.tags.get(k);
    if (!t || t.length < 20) throw new PressUnsupported('an embedded RGB profile has no colorants');
    return [t.readInt32BE(8) / 65536, t.readInt32BE(12) / 65536, t.readInt32BE(16) / 65536];
  };
  const r = col('rXYZ');
  const g = col('gXYZ');
  const b = col('bXYZ');
  return {
    curves: [toneCurve(p.tags.get('rTRC')), toneCurve(p.tags.get('gTRC')), toneCurve(p.tags.get('bTRC'))],
    matrix: [
      [r[0], g[0], b[0]],
      [r[1], g[1], b[1]],
      [r[2], g[2], b[2]],
    ],
  };
}

/* ------------------------------ lookup tables ------------------------------ */

/** A lut8 / lut16 tag (ICC.1 §10.10, §10.11): curves, grid, curves. */
class LutTable {
  readonly inputs: number;
  readonly outputs: number;
  private readonly grid: number;
  private readonly inTables: Float64Array[];
  private readonly outTables: Float64Array[];
  private readonly clut: Float64Array;
  /** lut16 writes Lab the old way, 100 % = 0xFF00 (§10.10 note). */
  readonly lab16: boolean;

  constructor(t: Buffer) {
    const type = t.toString('latin1', 0, 4);
    if (type !== 'mft1' && type !== 'mft2') throw new PressUnsupported(`the press profile's tables are of the kind "${type}", which Beuk's writer does not read`);
    this.lab16 = type === 'mft2';
    this.inputs = t[8];
    this.outputs = t[9];
    this.grid = t[10];
    const wide = this.lab16;
    const nIn = wide ? t.readUInt16BE(48) : 256;
    const nOut = wide ? t.readUInt16BE(50) : 256;
    let at = wide ? 52 : 48;
    const nClut = this.grid ** this.inputs * this.outputs;
    if (at + (nIn * this.inputs + nClut + nOut * this.outputs) * (wide ? 2 : 1) > t.length) throw new PressUnsupported("the press profile's tables are cut short");
    const read = (n: number): Float64Array => {
      const out = new Float64Array(n);
      for (let i = 0; i < n; i += 1) {
        out[i] = wide ? t.readUInt16BE(at) / 65535 : t[at] / 255;
        at += wide ? 2 : 1;
      }
      return out;
    };
    this.inTables = Array.from({ length: this.inputs }, () => read(nIn));
    this.clut = read(nClut);
    this.outTables = Array.from({ length: this.outputs }, () => read(nOut));
  }

  private static curve(t: Float64Array, v: number): number {
    const p = clamp01(v) * (t.length - 1);
    const i = Math.min(t.length - 2, Math.floor(p));
    return t[i] + (t[i + 1] - t[i]) * (p - i);
  }

  /** Tetrahedral interpolation over the last three inputs; a fourth, the
   *  first, is interpolated linearly between two such results. */
  private tetra(base: number, x: number, y: number, z: number, out: number[]): void {
    const n = this.grid;
    const no = this.outputs;
    const fx = x * (n - 1);
    const fy = y * (n - 1);
    const fz = z * (n - 1);
    const x0 = Math.min(n - 2, Math.floor(fx));
    const y0 = Math.min(n - 2, Math.floor(fy));
    const z0 = Math.min(n - 2, Math.floor(fz));
    const rx = fx - x0;
    const ry = fy - y0;
    const rz = fz - z0;
    const sx = n * n * no;
    const sy = n * no;
    const p000 = base + x0 * sx + y0 * sy + z0 * no;
    const p111 = p000 + sx + sy + no;
    // Walk the cube's corners in the order of the largest fraction first.
    let s1: number, s2: number, r1: number, r2: number, r3: number;
    if (rx >= ry) {
      if (ry >= rz) [s1, s2, r1, r2, r3] = [sx, sy, rx, ry, rz];
      else if (rx >= rz) [s1, s2, r1, r2, r3] = [sx, no, rx, rz, ry];
      else [s1, s2, r1, r2, r3] = [no, sx, rz, rx, ry];
    } else if (rx >= rz) [s1, s2, r1, r2, r3] = [sy, sx, ry, rx, rz];
    else if (ry >= rz) [s1, s2, r1, r2, r3] = [sy, no, ry, rz, rx];
    else [s1, s2, r1, r2, r3] = [no, sy, rz, ry, rx];
    const c = this.clut;
    for (let o = 0; o < no; o += 1) {
      out[o] = c[p000 + o] * (1 - r1) + c[p000 + s1 + o] * (r1 - r2) + c[p000 + s1 + s2 + o] * (r2 - r3) + c[p111 + o] * r3;
    }
  }

  /** Trilinear interpolation. LittleCMS reads a table indexed by Lab this
   *  way (_cmsReadOutputLUT says why): in Lab the greys do not run along
   *  the cube's diagonal, which is what tetrahedra are good at. */
  private trilinear(v: readonly number[], out: number[]): void {
    const n = this.grid;
    const no = this.outputs;
    const steps = [n * n * no, n * no, no];
    let base = 0;
    const f = [0, 0, 0];
    for (let i = 0; i < 3; i += 1) {
      const p = v[i] * (n - 1);
      const lo = Math.min(n - 2, Math.floor(p));
      f[i] = p - lo;
      base += lo * steps[i];
    }
    for (let o = 0; o < no; o += 1) out[o] = 0;
    for (let corner = 0; corner < 8; corner += 1) {
      let w = 1;
      let at = base;
      for (let i = 0; i < 3; i += 1) {
        if (corner & (1 << i)) {
          w *= f[i];
          at += steps[i];
        } else w *= 1 - f[i];
      }
      if (w === 0) continue;
      for (let o = 0; o < no; o += 1) out[o] += this.clut[at + o] * w;
    }
  }

  eval(input: readonly number[]): number[] {
    const v = this.inTables.map((t, i) => clamp01(LutTable.curve(t, input[i])));
    const out: number[] = [];
    if (this.inputs === 3) this.trilinear(v, out);
    else if (this.inputs === 4) {
      const n = this.grid;
      const step = n * n * n * this.outputs;
      const f = v[0] * (n - 1);
      const i = Math.min(n - 2, Math.floor(f));
      const hi: number[] = [];
      this.tetra(i * step, v[1], v[2], v[3], out);
      this.tetra((i + 1) * step, v[1], v[2], v[3], hi);
      for (let o = 0; o < this.outputs; o += 1) out[o] += (hi[o] - out[o]) * (f - i);
    } else throw new PressUnsupported('the press profile has neither three nor four inputs');
    return out.map((x, o) => LutTable.curve(this.outTables[o], x));
  }

  /** L*a*b* as this table's 0…1 inputs, and back from its outputs. */
  labIn(l: number, a: number, b: number): Vec3 {
    return this.lab16 ? [(l * 652.8) / 65535, ((a + 128) * 256) / 65535, ((b + 128) * 256) / 65535] : [l / 100, (a + 128) / 255, (b + 128) / 255];
  }

  labOut(v: readonly number[]): Vec3 {
    return this.lab16 ? [(v[0] * 65535) / 652.8, (v[1] * 65535) / 256 - 128, (v[2] * 65535) / 256 - 128] : [v[0] * 100, v[1] * 255 - 128, v[2] * 255 - 128];
  }
}

/* ------------------------------ press profile ------------------------------ */

/** The press profile (a CMYK output profile, Lab connection space). */
export class PressProfile {
  private readonly b2a1: LutTable;
  readonly blackPoint: Vec3;

  constructor(readonly bytes: Buffer) {
    const p = new ProfileFile(bytes);
    if (p.deviceClass !== 'prtr' || p.space !== 'CMYK' || p.pcs !== 'Lab') {
      throw new PressUnsupported(`the press profile is ${p.deviceClass} ${p.space}/${p.pcs}, not a CMYK output profile on Lab`);
    }
    // ICC.1 §9.1: a missing B2A1/A2B1 falls back to the "0" tables.
    const lut = (k: string, alt: string): LutTable => {
      const t = p.tags.get(k) ?? p.tags.get(alt);
      if (!t) throw new PressUnsupported(`the press profile has no ${k} table`);
      return new LutTable(t);
    };
    this.b2a1 = lut('B2A1', 'B2A0');
    this.blackPoint = this.detectBlack(this.b2a1, lut('B2A0', 'B2A1'), lut('A2B1', 'A2B0'));
  }

  cmykFromLab(l: number, a: number, b: number): Cmyk {
    return this.b2a1.eval(this.b2a1.labIn(l, a, b)) as Cmyk;
  }

  /** The darkest tone the press condition reaches with this intent, as
   *  XYZ. The round trip Lab → ink → Lab shows where its tone curve goes
   *  flat; a quadratic fitted to the start of the straight part is
   *  followed down to its foot. */
  private detectBlack(b2a1: LutTable, b2a0: LutTable, a2b1: LutTable): Vec3 {
    const trip = (t: LutTable, l: number, a: number, b: number): Vec3 => a2b1.labOut(a2b1.eval(t.eval(t.labIn(l, a, b))));
    const perceptual = labToXyz(Math.min(50, Math.max(0, trip(b2a0, 0, 0, 0)[0])), 0, 0);
    const inL = Array.from({ length: 256 }, (_, i) => (i * 100) / 255);
    const outL = inL.map((l) => trip(b2a1, l, 0, 0)[0]);
    for (let i = 254; i > 0; i -= 1) outL[i] = Math.min(outL[i], outL[i + 1]);
    const lo = outL[0];
    const hi = outL[255];
    if (!(lo < hi)) return [0, 0, 0];
    const straight = inL.every((l, i) => l <= lo + 0.2 * (hi - lo) || Math.abs(l - outL[i]) < 4);
    if (straight) return perceptual;
    const xs: number[] = [];
    const ys: number[] = [];
    for (let i = 0; i < 256; i += 1) {
      const y = (outL[i] - lo) / (hi - lo);
      if (y >= 0.1 && y < 0.5) {
        xs.push(inL[i]);
        ys.push(y);
      }
    }
    if (xs.length < 3) return [0, 0, 0];
    return labToXyz(Math.max(0, quadraticRoot(xs, ys)), 0, 0);
  }
}

/** Where the least-squares parabola through the points meets zero
 *  (0…50), as LittleCMS reads it (RootOfLeastSquaresFitQuadraticCurve). */
function quadraticRoot(xs: number[], ys: number[]): number {
  const n = xs.length;
  if (n < 4) return 0;
  let sx = 0, sx2 = 0, sx3 = 0, sx4 = 0, sy = 0, sxy = 0, sx2y = 0;
  for (let i = 0; i < n; i += 1) {
    const x = xs[i];
    const y = ys[i];
    sx += x;
    sx2 += x * x;
    sx3 += x * x * x;
    sx4 += x * x * x * x;
    sy += y;
    sxy += x * y;
    sx2y += x * x * y;
  }
  const det = (m: number[]): number => m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6]);
  const d = det([n, sx, sx2, sx, sx2, sx3, sx2, sx3, sx4]);
  if (Math.abs(d) < 1e-12) return 0;
  const c = det([sy, sx, sx2, sxy, sx2, sx3, sx2y, sx3, sx4]) / d;
  const b = det([n, sy, sx2, sx, sxy, sx3, sx2, sx2y, sx4]) / d;
  const a = det([n, sx, sy, sx, sx2, sxy, sx2, sx3, sx2y]) / d;
  if (Math.abs(a) < 1e-10) return Math.min(50, Math.max(0, -c / b));
  const disc = b * b - 4 * a * c;
  if (disc <= 0) return 0;
  return Math.max(0, Math.min(50, (-b + Math.sqrt(disc)) / (2 * a)));
}

/* ------------------------------ the transform ------------------------------ */

/** RGB (0…1) → press CMYK (0…1), exact and as a table for pictures. */
export class RgbToPress {
  private readonly scale: Vec3;
  private readonly offset: Vec3;
  private table: Uint16Array | null = null;

  constructor(
    private readonly profile: PressProfile,
    private readonly source: RgbSource = SRGB,
  ) {
    const from = this.xyz(0, 0, 0);
    // Black point compensation: a straight line in XYZ that keeps white
    // and lands the source's black on the press's (both neutral, a = b = 0).
    const black = labToXyz(Math.min(50, Math.max(0, xyzToLab(...from)[0])), 0, 0);
    const to = profile.blackPoint;
    this.scale = [0, 0, 0];
    this.offset = [0, 0, 0];
    for (let i = 0; i < 3; i += 1) {
      const t = black[i] - D50[i];
      this.scale[i] = (to[i] - D50[i]) / t;
      this.offset[i] = (-D50[i] * (to[i] - black[i])) / t;
    }
  }

  private xyz(r: number, g: number, b: number): Vec3 {
    const { curves, matrix: m } = this.source;
    const lr = curves[0](r);
    const lg = curves[1](g);
    const lb = curves[2](b);
    return [m[0][0] * lr + m[0][1] * lg + m[0][2] * lb, m[1][0] * lr + m[1][1] * lg + m[1][2] * lb, m[2][0] * lr + m[2][1] * lg + m[2][2] * lb];
  }

  convert(r: number, g: number, b: number): Cmyk {
    const p = this.xyz(clamp01(r), clamp01(g), clamp01(b));
    const s = this.scale;
    const o = this.offset;
    const lab = xyzToLab(p[0] * s[0] + o[0], p[1] * s[1] + o[1], p[2] * s[2] + o[2]);
    return this.profile.cmykFromLab(lab[0], lab[1], lab[2]);
  }

  /** 8-bit RGB pixels → 8-bit CMYK, through a 52³ grid of exact values
   *  (every fifth 8-bit level is a grid line) read tetrahedrally. */
  convertPixels(rgb: Uint8Array | Uint8ClampedArray, stride: number, pixels: number, out: Uint8Array): void {
    if (!this.table) {
      const t = new Uint16Array(52 * 52 * 52 * 4);
      let at = 0;
      for (let r = 0; r < 52; r += 1) for (let g = 0; g < 52; g += 1) for (let b = 0; b < 52; b += 1) {
        const c = this.convert(r / 51, g / 51, b / 51);
        for (let k = 0; k < 4; k += 1) t[at + k] = Math.round(c[k] * 65280);
        at += 4;
      }
      this.table = t;
    }
    const t = this.table;
    const SX = 52 * 52 * 4;
    const SY = 52 * 4;
    let last = -1;
    for (let p = 0, i = 0, o = 0; p < pixels; p += 1, i += stride, o += 4) {
      const r = rgb[i];
      const g = rgb[i + 1];
      const b = rgb[i + 2];
      const key = (r << 16) | (g << 8) | b;
      if (key === last) {
        // Flat areas (margins, line art) repeat the pixel before.
        out[o] = out[o - 4];
        out[o + 1] = out[o - 3];
        out[o + 2] = out[o - 2];
        out[o + 3] = out[o - 1];
        continue;
      }
      last = key;
      // 255 sits on the last grid line: step back one cell, fraction 5/5.
      const r0 = r === 255 ? 50 : (r / 5) | 0;
      const g0 = g === 255 ? 50 : (g / 5) | 0;
      const b0 = b === 255 ? 50 : (b / 5) | 0;
      const rx = r - r0 * 5;
      const ry = g - g0 * 5;
      const rz = b - b0 * 5;
      const p0 = r0 * SX + g0 * SY + b0 * 4;
      const p3 = p0 + SX + SY + 4;
      let p1: number, p2: number, f1: number, f2: number, f3: number;
      if (rx >= ry) {
        if (ry >= rz) { p1 = p0 + SX; p2 = p1 + SY; f1 = rx; f2 = ry; f3 = rz; }
        else if (rx >= rz) { p1 = p0 + SX; p2 = p1 + 4; f1 = rx; f2 = rz; f3 = ry; }
        else { p1 = p0 + 4; p2 = p1 + SX; f1 = rz; f2 = rx; f3 = ry; }
      } else if (rx >= rz) { p1 = p0 + SY; p2 = p1 + SX; f1 = ry; f2 = rx; f3 = rz; }
      else if (ry >= rz) { p1 = p0 + SY; p2 = p1 + 4; f1 = ry; f2 = rz; f3 = rx; }
      else { p1 = p0 + 4; p2 = p1 + SY; f1 = rz; f2 = ry; f3 = rx; }
      const w0 = 5 - f1;
      const w1 = f1 - f2;
      const w2 = f2 - f3;
      for (let k = 0; k < 4; k += 1) {
        // Grid values are 8.8 fixed point; 1280 = 5 fifths of 256.
        out[o + k] = ((t[p0 + k] * w0 + t[p1 + k] * w1 + t[p2 + k] * w2 + t[p3 + k] * f3 + 640) / 1280) | 0;
      }
    }
  }
}
