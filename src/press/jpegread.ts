import { AAN, idct, ZIGZAG } from './jpeg.js';
import { PressUnsupported } from './pdf.js';

/**
 * A JPEG reader for the pictures in a book: baseline and progressive
 * Huffman JPEGs, 8 bits a sample, 1 to 4 components (ITU-T T.81).
 * Arithmetic coding, 12-bit, lossless and hierarchical files are refused.
 *
 * Chroma stored at half size is brought back with the triangle filter
 * libjpeg calls "fancy upsampling", which is what browsers and Ghostscript
 * show, so a picture's colours do not shift on the way to the press.
 *
 * A picture that ends early is refused, not patched up with grey.
 */

export interface JpegHeader {
  width: number;
  height: number;
  components: number;
  precision: number;
}

/** The frame header (SOFn) of a JPEG, or null when there is none. */
export function jpegHeader(b: Buffer): JpegHeader | null {
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return null;
    const m = b[i + 1];
    if (m === 0xff) {
      i += 1;
      continue;
    }
    // SOF0…SOF15 without DHT (C4), JPG (C8) and DAC (CC).
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      return { precision: b[i + 4], height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7), components: b[i + 9] };
    }
    if (m === 0xda || m === 0xd9) return null;
    i += 2 + b.readUInt16BE(i + 2);
  }
  return null;
}

interface Component {
  id: number;
  h: number;
  v: number;
  tq: number;
  /** Size in 8×8 blocks: what the picture needs, and what is stored. */
  bw: number;
  bh: number;
  stride: number;
  rows: number;
  coef: Int16Array;
  pred: number;
  dc: Huff | null;
  ac: Huff | null;
}

interface Huff {
  /** Codes of up to 9 bits at once: (length << 8) | value, 0 = longer. */
  fast: Uint16Array;
  maxCode: Int32Array;
  valPtr: Int32Array;
  vals: Uint8Array;
}

function buildHuff(bits: Uint8Array, vals: Uint8Array): Huff {
  const fast = new Uint16Array(512);
  const maxCode = new Int32Array(18).fill(-1);
  const valPtr = new Int32Array(17);
  let code = 0;
  let k = 0;
  for (let l = 1; l <= 16; l += 1) {
    valPtr[l] = k - code;
    for (let i = 0; i < bits[l - 1]; i += 1) {
      if (l <= 9) fast.fill((l << 8) | vals[k], code << (9 - l), (code + 1) << (9 - l));
      code += 1;
      k += 1;
    }
    maxCode[l] = bits[l - 1] ? code - 1 : -1;
    code <<= 1;
  }
  return { fast, maxCode, valPtr, vals };
}

const damaged = (why: string): PressUnsupported => new PressUnsupported(`a JPEG picture on it ${why}`);

/** Entropy-coded bits, with the stuffed zero bytes taken out. */
class Bits {
  private acc = 0;
  private n = 0;
  /** Bits supplied after the data ran out. */
  private over = 0;

  constructor(
    private readonly b: Buffer,
    public pos: number,
  ) {}

  private fill(): void {
    while (this.n <= 16) {
      let c = 0;
      const b = this.b;
      if (this.pos < b.length && !(b[this.pos] === 0xff && b[this.pos + 1] !== 0)) {
        c = b[this.pos];
        this.pos += c === 0xff ? 2 : 1;
      } else {
        // A marker or the end: the decoder may look ahead past the last
        // code, but it may not keep going on bits that are not there.
        this.over += 8;
        if (this.over > 64) throw damaged('ends before its picture does');
      }
      this.acc = ((this.acc << 8) | c) & 0xffffff;
      this.n += 8;
    }
  }

  get(len: number): number {
    if (len === 0) return 0;
    if (this.n < len) this.fill();
    this.n -= len;
    return (this.acc >> this.n) & ((1 << len) - 1);
  }

  huff(h: Huff): number {
    if (this.n < 16) this.fill();
    const hit = h.fast[(this.acc >> (this.n - 9)) & 511];
    if (hit) {
      this.n -= hit >> 8;
      return hit & 0xff;
    }
    for (let l = 10; l <= 16; l += 1) {
      const code = (this.acc >> (this.n - l)) & ((1 << l) - 1);
      if (h.maxCode[l] >= 0 && code <= h.maxCode[l]) {
        this.n -= l;
        return h.vals[code + h.valPtr[l]];
      }
    }
    throw damaged('is damaged');
  }

  /** A value of `s` bits with its sign as §F.2.2.1 extends it. */
  signed(s: number): number {
    if (s === 0) return 0;
    const v = this.get(s);
    return v < 1 << (s - 1) ? v - (1 << s) + 1 : v;
  }

  /** Skip to the restart marker and start afresh. */
  restart(): void {
    this.n = 0;
    this.acc = 0;
    this.over = 0;
    const b = this.b;
    while (this.pos + 1 < b.length && !(b[this.pos] === 0xff && b[this.pos + 1] >= 0xd0 && b[this.pos + 1] <= 0xd7)) {
      if (b[this.pos] === 0xff && b[this.pos + 1] !== 0 && b[this.pos + 1] !== 0xff) throw damaged('is damaged');
      this.pos += 1;
    }
    this.pos += 2;
  }
}

export interface DecodedJpeg {
  width: number;
  height: number;
  components: number;
  /** Interleaved samples: grey, RGB, or CMYK exactly as stored. */
  data: Uint8Array;
}

/** A picture's size is checked against `maxPixels` before memory is taken. */
export function decodeJpeg(b: Buffer, maxPixels = 200e6): DecodedJpeg {
  if (b[0] !== 0xff || b[1] !== 0xd8) throw damaged('is not a JPEG');
  const quant: (Float32Array | undefined)[] = [];
  const dcTables: (Huff | undefined)[] = [];
  const acTables: (Huff | undefined)[] = [];
  let comps: Component[] = [];
  let width = 0;
  let height = 0;
  let progressive = false;
  let hMax = 1;
  let vMax = 1;
  let restart = 0;
  let adobe = -1;
  let scans = 0;
  let i = 2;
  for (;;) {
    while (i < b.length && b[i] !== 0xff) i += 1;
    while (b[i] === 0xff && b[i + 1] === 0xff) i += 1;
    if (i + 1 >= b.length) throw damaged('ends before its picture does');
    const m = b[i + 1];
    i += 2;
    if (m === 0xd9) break;
    if (m === 0 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) continue;
    if (i + 2 > b.length) throw damaged('ends before its picture does');
    const end = i + b.readUInt16BE(i);
    if (end > b.length) throw damaged('ends before its picture does');
    let p = i + 2;
    if (m === 0xdb) {
      while (p < end) {
        const wide = b[p] >> 4;
        const id = b[p] & 15;
        p += 1;
        const t = new Float32Array(64);
        for (let k = 0; k < 64; k += 1) {
          const q = wide ? b.readUInt16BE(p) : b[p];
          p += wide ? 2 : 1;
          const z = ZIGZAG[k];
          t[z] = (q * AAN[z >> 3] * AAN[z & 7]) / 8;
        }
        quant[id] = t;
      }
    } else if (m === 0xc4) {
      while (p < end) {
        const cls = b[p] >> 4;
        const id = b[p] & 15;
        const bits = b.subarray(p + 1, p + 17);
        const count = bits.reduce((s, x) => s + x, 0);
        if (p + 17 + count > end) throw damaged('is damaged');
        (cls ? acTables : dcTables)[id] = buildHuff(bits, b.subarray(p + 17, p + 17 + count));
        p += 17 + count;
      }
    } else if (m === 0xc0 || m === 0xc1 || m === 0xc2) {
      if (comps.length) throw damaged('holds more than one picture');
      progressive = m === 0xc2;
      height = b.readUInt16BE(p + 1);
      width = b.readUInt16BE(p + 3);
      const count = b[p + 5];
      if (b[p] !== 8) throw damaged(`has ${b[p]} bits a sample`);
      if (!width || !height || !count || count > 4 || width * height > maxPixels) throw damaged(`is ${width} by ${height} with ${count} components`);
      p += 6;
      for (let k = 0; k < count; k += 1, p += 3) {
        const h = b[p + 1] >> 4;
        const v = b[p + 1] & 15;
        if (!h || !v || h > 4 || v > 4) throw damaged('is damaged');
        hMax = Math.max(hMax, h);
        vMax = Math.max(vMax, v);
        comps.push({ id: b[p], h, v, tq: b[p + 2], bw: 0, bh: 0, stride: 0, rows: 0, coef: new Int16Array(0), pred: 0, dc: null, ac: null });
      }
      const mcuW = Math.ceil(width / (8 * hMax));
      const mcuH = Math.ceil(height / (8 * vMax));
      comps = comps.map((c) => {
        const stride = mcuW * c.h;
        const rows = mcuH * c.v;
        return { ...c, stride, rows, bw: Math.ceil((width * c.h) / hMax / 8), bh: Math.ceil((height * c.v) / vMax / 8), coef: new Int16Array(stride * rows * 64) };
      });
    } else if (m > 0xc2 && m <= 0xcf && m !== 0xc8 && m !== 0xcc) throw damaged('is of a kind that is not read (arithmetic, lossless or hierarchical)');
    else if (m === 0xdd) restart = b.readUInt16BE(p);
    else if (m === 0xee && end - p >= 12 && b.toString('latin1', p, p + 5) === 'Adobe') adobe = b[p + 11];
    else if (m === 0xda) {
      const count = b[p];
      p += 1;
      const scan: Component[] = [];
      for (let k = 0; k < count; k += 1, p += 2) {
        const c = comps.find((x) => x.id === b[p]);
        if (!c) throw damaged('is damaged');
        c.dc = dcTables[b[p + 1] >> 4] ?? null;
        c.ac = acTables[b[p + 1] & 15] ?? null;
        scan.push(c);
      }
      scans += 1;
      // A crafted file can repeat scans without end (libjpeg-turbo's fuzzers know).
      if (scans > 200) throw damaged('has too many scans');
      i = decodeScan(b, end, scan, { ss: b[p], se: b[p + 1], ah: b[p + 2] >> 4, al: b[p + 2] & 15 }, { progressive, restart, hMax, vMax, width, height });
      continue;
    }
    i = end;
  }
  if (!comps.length || !scans) throw damaged('holds no picture');
  return assemble(comps, quant, width, height, hMax, vMax, adobe);
}

interface Band {
  ss: number;
  se: number;
  ah: number;
  al: number;
}

function decodeScan(
  b: Buffer,
  at: number,
  scan: Component[],
  band: Band,
  frame: { progressive: boolean; restart: number; hMax: number; vMax: number; width: number; height: number },
): number {
  const bits = new Bits(b, at);
  const { ss, se, ah, al } = band;
  if (!scan.length || (frame.progressive && (se > 63 || ss > se || (ss > 0 && scan.length > 1)))) throw damaged('is damaged');
  let eobrun = 0;

  const need = (h: Huff | null): Huff => {
    if (!h) throw damaged('is damaged');
    return h;
  };

  const baseline = (c: Component, o: number): void => {
    const dc = need(c.dc);
    const ac = need(c.ac);
    c.pred += bits.signed(bits.huff(dc) & 15);
    c.coef[o] = c.pred;
    for (let k = 1; k < 64; ) {
      const rs = bits.huff(ac);
      const s = rs & 15;
      const r = rs >> 4;
      if (s === 0) {
        if (r < 15) break;
        k += 16;
        continue;
      }
      k += r;
      if (k > 63) throw damaged('is damaged');
      c.coef[o + ZIGZAG[k]] = bits.signed(s);
      k += 1;
    }
  };

  const dcPart = (c: Component, o: number): void => {
    if (ah === 0) {
      c.pred += bits.signed(bits.huff(need(c.dc)) & 15);
      c.coef[o] = c.pred * (1 << al);
    } else if (bits.get(1)) c.coef[o] |= 1 << al;
  };

  const acFirst = (c: Component, o: number): void => {
    if (eobrun > 0) {
      eobrun -= 1;
      return;
    }
    const ac = need(c.ac);
    for (let k = ss; k <= se; ) {
      const rs = bits.huff(ac);
      const s = rs & 15;
      const r = rs >> 4;
      if (s === 0) {
        if (r < 15) {
          eobrun = (1 << r) - 1 + bits.get(r);
          break;
        }
        k += 16;
        continue;
      }
      k += r;
      if (k > 63) throw damaged('is damaged');
      c.coef[o + ZIGZAG[k]] = bits.signed(s) * (1 << al);
      k += 1;
    }
  };

  const acRefine = (c: Component, o: number): void => {
    const p1 = 1 << al;
    const m1 = -1 << al;
    const ac = need(c.ac);
    let k = ss;
    const refine = (z: number): void => {
      const v = c.coef[z];
      if (bits.get(1) && (v & p1) === 0) c.coef[z] = v >= 0 ? v + p1 : v + m1;
    };
    if (eobrun === 0) {
      while (k <= se) {
        const rs = bits.huff(ac);
        let r = rs >> 4;
        const s = rs & 15;
        let value = 0;
        if (s === 0) {
          if (r < 15) {
            eobrun = (1 << r) + bits.get(r);
            break;
          }
        } else value = bits.get(1) ? p1 : m1;
        while (k <= se) {
          const z = o + ZIGZAG[k];
          if (c.coef[z] !== 0) refine(z);
          else {
            if (r === 0) {
              if (value) c.coef[z] = value;
              k += 1;
              break;
            }
            r -= 1;
          }
          k += 1;
        }
      }
    }
    if (eobrun > 0) {
      for (; k <= se; k += 1) {
        const z = o + ZIGZAG[k];
        if (c.coef[z] !== 0) refine(z);
      }
      eobrun -= 1;
    }
  };

  const block = !frame.progressive ? baseline : ss === 0 ? dcPart : ah === 0 ? acFirst : acRefine;

  const single = scan.length === 1 ? scan[0] : null;
  const cols = single ? single.bw : Math.ceil(frame.width / (8 * frame.hMax));
  const total = cols * (single ? single.bh : Math.ceil(frame.height / (8 * frame.vMax)));
  for (const c of scan) c.pred = 0;
  for (let mcu = 0; mcu < total; mcu += 1) {
    if (frame.restart && mcu && mcu % frame.restart === 0) {
      bits.restart();
      eobrun = 0;
      for (const c of scan) c.pred = 0;
    }
    const x = mcu % cols;
    const y = (mcu / cols) | 0;
    if (single) block(single, (y * single.stride + x) * 64);
    else {
      for (const c of scan) for (let v = 0; v < c.v; v += 1) for (let h = 0; h < c.h; h += 1) block(c, ((y * c.v + v) * c.stride + x * c.h + h) * 64);
    }
  }
  return bits.pos;
}

/** Coefficients → samples of one component, `stride*8` wide. */
function plane(c: Component, q: Float32Array): Uint8ClampedArray {
  const w = c.stride * 8;
  const out = new Uint8ClampedArray(w * c.rows * 8);
  const d = new Float32Array(64);
  for (let by = 0; by < c.rows; by += 1) {
    for (let bx = 0; bx < c.stride; bx += 1) {
      const o = (by * c.stride + bx) * 64;
      let flat = true;
      for (let k = 0; k < 64; k += 1) {
        const v = c.coef[o + k];
        d[k] = v * q[k];
        if (v !== 0 && k) flat = false;
      }
      const base = by * 8 * w + bx * 8;
      if (flat) {
        for (let y = 0; y < 8; y += 1) out.fill(d[0] + 128, base + y * w, base + y * w + 8);
        continue;
      }
      for (let k = 0; k < 8; k += 1) idct(d, k, 8);
      for (let k = 0; k < 64; k += 8) idct(d, k, 1);
      for (let y = 0; y < 8; y += 1) for (let x = 0; x < 8; x += 1) out[base + y * w + x] = d[y * 8 + x] + 128;
    }
  }
  return out;
}

/** One component at full picture size. */
function upsample(src: Uint8ClampedArray, c: Component, width: number, height: number, hMax: number, vMax: number): Uint8ClampedArray {
  const sw = c.stride * 8;
  const fx = hMax / c.h;
  const fy = vMax / c.v;
  const out = new Uint8ClampedArray(width * height);
  if (fx === 1 && fy === 1) {
    for (let y = 0; y < height; y += 1) out.set(src.subarray(y * sw, y * sw + width), y * width);
    return out;
  }
  const w = Math.ceil((width * c.h) / hMax);
  const h = Math.ceil((height * c.v) / vMax);
  if (fx === 2 && (fy === 1 || fy === 2) && w > 2) {
    // The nearer sample counts three, the farther one, in each direction.
    const row = new Int32Array(w);
    const unit = fy === 2 ? 4 : 1;
    const bias = fy === 2 ? [8, 7] : [1, 2];
    const shift = fy === 2 ? 4 : 2;
    for (let y = 0; y < height; y += 1) {
      const y0 = fy === 2 ? y >> 1 : y;
      const y1 = fy === 2 ? Math.min(h - 1, Math.max(0, y0 + (y & 1 ? 1 : -1))) : y0;
      for (let x = 0; x < w; x += 1) row[x] = fy === 2 ? src[y0 * sw + x] * 3 + src[y1 * sw + x] : src[y0 * sw + x];
      const o = y * width;
      for (let x = 0; x < width; x += 1) {
        const s = x >> 1;
        const t = x & 1 ? s + 1 : s - 1;
        out[o + x] = t < 0 || t >= w ? (row[s] * 4 + (unit === 4 ? (x & 1 ? 7 : 8) : 0)) >> shift : (row[s] * 3 + row[t] + bias[x & 1]) >> shift;
      }
    }
    return out;
  }
  for (let y = 0; y < height; y += 1) {
    const sy = Math.min(h - 1, Math.floor(y / fy)) * sw;
    for (let x = 0; x < width; x += 1) out[y * width + x] = src[sy + Math.min(w - 1, Math.floor(x / fx))];
  }
  return out;
}

function assemble(comps: Component[], quant: (Float32Array | undefined)[], width: number, height: number, hMax: number, vMax: number, adobe: number): DecodedJpeg {
  const planes = comps.map((c) => {
    const q = quant[c.tq];
    if (!q) throw damaged('is damaged');
    const p = upsample(plane(c, q), c, width, height, hMax, vMax);
    c.coef = new Int16Array(0); // let the memory go before the next one
    return p;
  });
  const n = planes.length;
  if (n === 2) throw damaged('has two components');
  const px = width * height;
  const data = new Uint8ClampedArray(px * n);
  // §7.4.8 of the PDF standard and libjpeg agree: three components are YCbCr
  // unless Adobe's marker (or the letters R G B) says otherwise, four are
  // CMYK unless it says YCCK.
  const lettersRgb = n === 3 && comps[0].id === 0x52 && comps[1].id === 0x47 && comps[2].id === 0x42;
  const ycc = n === 3 ? (adobe >= 0 ? adobe !== 0 : !lettersRgb) : n === 4 && adobe === 2;
  if (n === 1) data.set(planes[0]);
  else if (ycc) {
    const [yy, cb, cr] = planes;
    for (let i = 0, o = 0; i < px; i += 1, o += n) {
      const l = yy[i];
      const u = cb[i] - 128;
      const v = cr[i] - 128;
      const r = l + 1.402 * v;
      const g = l - 0.344136286 * u - 0.714136286 * v;
      const bl = l + 1.772 * u;
      if (n === 3) {
        data[o] = r;
        data[o + 1] = g;
        data[o + 2] = bl;
      } else {
        data[o] = 255 - r;
        data[o + 1] = 255 - g;
        data[o + 2] = 255 - bl;
        data[o + 3] = planes[3][i];
      }
    }
  } else for (let i = 0, o = 0; i < px; i += 1) for (let k = 0; k < n; k += 1, o += 1) data[o] = planes[k][i];
  return { width, height, components: n, data: new Uint8Array(data.buffer) };
}
