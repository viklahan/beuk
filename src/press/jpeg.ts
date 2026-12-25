/**
 * Pictures as JPEG: a small baseline encoder for CMYK pixels. Reading them
 * is jpegread.ts.
 *
 * Why an encoder of our own: a book's photographs arrive as RGB JPEGs, and
 * PDF/X-1a wants them in CMYK. Kept lossless they would be some ten times
 * larger, and nothing already in this server writes CMYK JPEG. The settings
 * are the ones the Ghostscript path's /prepress uses for the same job:
 * no chroma subsampling, and the standard's luminance quantisation table
 * scaled by 0.15 (Adobe's "maximum quality" QFactor).
 *
 * ITU-T T.81: markers §B, zig-zag and tables §A.3.6 and Annex K.
 * The DCT is Arai, Agui and Nakajima's.
 */

export const ZIGZAG = new Uint8Array([
  0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28, 35, 42, 49, 56,
  57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63,
]);

/** Table K.1 (luminance), row by row. */
const K1 = [
  16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62, 18, 22,
  37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99,
];

/** Table K.3 / K.5: the standard's luminance Huffman codes. */
const DC_BITS = [0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0];
const DC_VALS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const AC_BITS = [0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 0x7d];
const AC_VALS = Buffer.from(
  '01020300041105122131410613516107227114328191a1082342b1c11552d1f02433627282090a161718191a25262728292a3435363738393a434445464748494a' +
    '535455565758595a636465666768696a737475767778797a838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4c5c6c7' +
    'c8c9cad2d3d4d5d6d7d8d9dae1e2e3e4e5e6e7e8e9eaf1f2f3f4f5f6f7f8f9fa',
  'hex',
);

function huffman(bits: number[], vals: ArrayLike<number>): { code: Uint16Array; len: Uint8Array } {
  const code = new Uint16Array(256);
  const len = new Uint8Array(256);
  let c = 0;
  let k = 0;
  for (let l = 1; l <= 16; l += 1) {
    for (let i = 0; i < bits[l - 1]; i += 1) {
      code[vals[k]] = c;
      len[vals[k]] = l;
      c += 1;
      k += 1;
    }
    c <<= 1;
  }
  return { code, len };
}

const DC = huffman(DC_BITS, DC_VALS);
const AC = huffman(AC_BITS, AC_VALS);

export const AAN = [1, 1.387039845, 1.306562965, 1.175875602, 1, 0.785694958, 0.5411961, 0.275899379];

function fdct(d: Float32Array, at: number, step: number): void {
  const s1 = at + step, s2 = s1 + step, s3 = s2 + step, s4 = s3 + step, s5 = s4 + step, s6 = s5 + step, s7 = s6 + step;
  const t0 = d[at] + d[s7], t7 = d[at] - d[s7];
  const t1 = d[s1] + d[s6], t6 = d[s1] - d[s6];
  const t2 = d[s2] + d[s5], t5 = d[s2] - d[s5];
  const t3 = d[s3] + d[s4], t4 = d[s3] - d[s4];
  const e0 = t0 + t3, e3 = t0 - t3, e1 = t1 + t2, e2 = t1 - t2;
  d[at] = e0 + e1;
  d[s4] = e0 - e1;
  const z1 = (e2 + e3) * 0.707106781;
  d[s2] = e3 + z1;
  d[s6] = e3 - z1;
  const o0 = t4 + t5, o1 = t5 + t6, o2 = t6 + t7;
  const z5 = (o0 - o2) * 0.382683433;
  const z2 = 0.5411961 * o0 + z5;
  const z4 = 1.306562965 * o2 + z5;
  const z3 = o1 * 0.707106781;
  const z11 = t7 + z3, z13 = t7 - z3;
  d[s5] = z13 + z2;
  d[s3] = z13 - z2;
  d[s1] = z11 + z4;
  d[s7] = z11 - z4;
}

/** One 8-point inverse pass, in place; its input is scaled by AAN. */
export function idct(d: Float32Array, at: number, step: number): void {
  const s1 = at + step, s2 = s1 + step, s3 = s2 + step, s4 = s3 + step, s5 = s4 + step, s6 = s5 + step, s7 = s6 + step;
  const a10 = d[at] + d[s4], a11 = d[at] - d[s4];
  const a13 = d[s2] + d[s6], a12 = (d[s2] - d[s6]) * 1.414213562 - a13;
  const t0 = a10 + a13, t3 = a10 - a13, t1 = a11 + a12, t2 = a11 - a12;
  const z13 = d[s5] + d[s3], z10 = d[s5] - d[s3], z11 = d[s1] + d[s7], z12 = d[s1] - d[s7];
  const t7 = z11 + z13;
  const b11 = (z11 - z13) * 1.414213562;
  const z5 = (z10 + z12) * 1.847759065;
  const b10 = z5 - z12 * 1.0823922;
  const b12 = z5 - z10 * 2.61312593;
  const t6 = b12 - t7, t5 = b11 - t6, t4 = b10 - t5;
  d[at] = t0 + t7;
  d[s7] = t0 - t7;
  d[s1] = t1 + t6;
  d[s6] = t1 - t6;
  d[s2] = t2 + t5;
  d[s5] = t2 - t5;
  d[s3] = t3 + t4;
  d[s4] = t3 - t4;
}

export interface CmykJpeg {
  jpeg: Buffer;
  /** Highest C+M+Y+K of any pixel as a reader will decode it, in percent:
   *  measured after quantisation, because a JPEG's ringing can add ink
   *  the picture did not ask for. */
  maxInk: number;
}

/** 8-bit CMYK pixels (0 = no ink) → baseline JPEG, four full-size channels. */
export function encodeCmykJpeg(px: Uint8Array, width: number, height: number): CmykJpeg {
  const quant = K1.map((q) => Math.max(1, Math.round(q * 0.15)));
  const fq = new Float32Array(64);
  const iq = new Float32Array(64);
  for (let r = 0; r < 8; r += 1) for (let c = 0; c < 8; c += 1) {
    const i = r * 8 + c;
    fq[i] = 1 / (quant[i] * AAN[r] * AAN[c] * 8);
    iq[i] = (quant[i] * AAN[r] * AAN[c]) / 8;
  }

  let out = Buffer.allocUnsafe(Math.max(1 << 16, (width * height) >> 1));
  let n = 0;
  const seg = (marker: number, body: number[]): void => {
    const head = [0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 0xff, ...body];
    for (const b of head) out[n++] = b;
  };
  out[n++] = 0xff;
  out[n++] = 0xd8;
  seg(0xdb, [0, ...Array.from(ZIGZAG, (z) => quant[z])]);
  seg(0xc0, [8, height >> 8, height & 0xff, width >> 8, width & 0xff, 4, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0, 4, 0x11, 0]);
  seg(0xc4, [0x00, ...DC_BITS, ...DC_VALS]);
  seg(0xc4, [0x10, ...AC_BITS, ...AC_VALS]);
  seg(0xda, [4, 1, 0, 2, 0, 3, 0, 4, 0, 0, 63, 0]);

  let acc = 0;
  let nbits = 0;
  const put = (code: number, len: number): void => {
    // At most 7 bits wait in acc and len ≤ 16, so 23 bits: safe in an int.
    acc = (acc << len) | code;
    nbits += len;
    while (nbits >= 8) {
      nbits -= 8;
      const b = (acc >> nbits) & 0xff;
      out[n++] = b;
      if (b === 0xff) out[n++] = 0;
    }
    acc &= (1 << nbits) - 1;
  };

  const block = new Float32Array(64);
  const coef = new Int32Array(64);
  const sum = new Float32Array(64);
  const pred = [0, 0, 0, 0];
  let max = 0;
  for (let by = 0; by < height; by += 8) {
    // One row of blocks at its longest: 4 channels × 64 × (16+11 bits), stuffed.
    const need = n + ((width + 7) >> 3) * 4 * 64 * 7 + 64;
    if (need > out.length) {
      const bigger = Buffer.allocUnsafe(Math.max(need, out.length * 2));
      out.copy(bigger, 0, 0, n);
      out = bigger;
    }
    for (let bx = 0; bx < width; bx += 8) {
      sum.fill(0);
      for (let ch = 0; ch < 4; ch += 1) {
        for (let y = 0, i = 0; y < 8; y += 1) {
          const row = Math.min(height - 1, by + y) * width;
          for (let x = 0; x < 8; x += 1, i += 1) block[i] = px[(row + Math.min(width - 1, bx + x)) * 4 + ch] - 128;
        }
        for (let i = 0; i < 64; i += 8) fdct(block, i, 1);
        for (let i = 0; i < 8; i += 1) fdct(block, i, 8);
        for (let i = 0; i < 64; i += 1) coef[i] = Math.round(block[i] * fq[i]);

        // DC, then AC in zig-zag order as (run of zeros, size) + value bits.
        const diff = coef[0] - pred[ch];
        pred[ch] = coef[0];
        let mag = diff < 0 ? -diff : diff;
        let size = 32 - Math.clz32(mag);
        put(DC.code[size], DC.len[size]);
        if (size) put(diff < 0 ? diff + (1 << size) - 1 : diff, size);
        let run = 0;
        for (let k = 1; k < 64; k += 1) {
          const v = coef[ZIGZAG[k]];
          if (v === 0) {
            run += 1;
            continue;
          }
          while (run > 15) {
            put(AC.code[0xf0], AC.len[0xf0]);
            run -= 16;
          }
          mag = v < 0 ? -v : v;
          size = 32 - Math.clz32(mag);
          const sym = (run << 4) | size;
          put(AC.code[sym], AC.len[sym]);
          put(v < 0 ? v + (1 << size) - 1 : v, size);
          run = 0;
        }
        if (run) put(AC.code[0], AC.len[0]);

        // The same block as a reader gets it back, for the ink.
        for (let i = 0; i < 64; i += 1) block[i] = coef[i] * iq[i];
        for (let i = 0; i < 8; i += 1) idct(block, i, 8);
        for (let i = 0; i < 64; i += 8) idct(block, i, 1);
        for (let i = 0; i < 64; i += 1) {
          const v = Math.round(block[i] + 128);
          sum[i] += v < 0 ? 0 : v > 255 ? 255 : v;
        }
      }
      const h = Math.min(8, height - by);
      const w = Math.min(8, width - bx);
      for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) if (sum[y * 8 + x] > max) max = sum[y * 8 + x];
    }
  }
  if (nbits) put((1 << (8 - nbits)) - 1, 8 - nbits);
  out[n++] = 0xff;
  out[n++] = 0xd9;
  return { jpeg: Buffer.from(out.subarray(0, n)), maxInk: (max / 255) * 100 };
}
