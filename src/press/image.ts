import { deflateSync } from 'node:zlib';
import { filtersOf, Name, PressUnsupported, Stream, undoFilter, type Dict, type Obj, type PdfFile } from './pdf.js';
import type { Ink, XObjectUse } from './content.js';
import type { RgbToPress } from './icc.js';
import { encodeCmykJpeg } from './jpeg.js';
import { decodeJpeg, jpegHeader } from './jpegread.js';

/**
 * Pictures. Grey and one-bit pictures are carried over exactly as stored;
 * RGB ones are unpacked, taken through the press profile pixel by pixel and
 * stored again: a JPEG as a high quality CMYK JPEG, anything lossless
 * losslessly. A picture is never resampled.
 *
 * A picture's own soft mask is transparency, which PDF/X-1a forbids. Two
 * kinds need none of it and are kept: a mask that hides nothing is
 * dropped, and one that is only ever fully on or fully off becomes a
 * one-bit mask, which PDF 1.3 has. Any other sends the page to Ghostscript.
 */

/** The picture's colours, as far as the writer cares. */
export type ImageSpace =
  | { kind: 'gray' }
  | { kind: 'cmyk' }
  | { kind: 'rgb'; press: RgbToPress }
  /** Its palette is RGB and has been converted, or was grey or CMYK. */
  | { kind: 'indexed'; space: Obj; ink: number };

export interface ImageHelpers {
  file: PdfFile;
  space(o: Obj | undefined): ImageSpace;
  store(o: Obj): Obj;
}

export interface ConvertedImage {
  stream: Stream;
  use: XObjectUse;
}

/** Keys that are read below, and those that mean nothing on paper. */
const KNOWN = new Set(
  ('Type Subtype Width Height ColorSpace BitsPerComponent Decode DecodeParms Filter ImageMask Mask SMask Interpolate Intent Length ' +
    // Skia puts /ColorTransform in the picture's dictionary; it only means
    // something in DecodeParms, so every reader passes over it here.
    'ColorTransform Name Metadata StructParent ID OPI Alternates PieceInfo LastModified').split(' '),
);

/** Filters a PDF 1.3 file may carry, so the stored bytes can stand. */
const PASS = new Set(['FlateDecode', 'DCTDecode', 'CCITTFaxDecode', 'ASCIIHexDecode', 'ASCII85Decode', 'RunLengthDecode']);

const IMAGE = Name.of('Image');
const XOBJECT = Name.of('XObject');

/** `n` bytes a pixel, `width` pixels a row, as Flate with PNG predictors:
 *  the row filter with the smallest differences, as PNG encoders choose. */
function packLossless(px: Uint8Array, width: number, height: number, n: number): { raw: Buffer; parms: Dict } {
  const row = width * n;
  const out = Buffer.alloc((row + 1) * height);
  const zero = new Uint8Array(row);
  for (let y = 0; y < height; y += 1) {
    const cur = px.subarray(y * row, (y + 1) * row);
    const up = y ? px.subarray((y - 1) * row, y * row) : zero;
    let none = 0, sub = 0, vert = 0;
    for (let i = 0; i < row; i += 1) {
      const v = cur[i];
      const a = i >= n ? cur[i - n] : 0;
      none += v < 128 ? v : 256 - v;
      let d = (v - a) & 0xff;
      sub += d < 128 ? d : 256 - d;
      d = (v - up[i]) & 0xff;
      vert += d < 128 ? d : 256 - d;
    }
    const at = y * (row + 1);
    if (none <= sub && none <= vert) out.set(cur, at + 1);
    else if (sub <= vert) {
      out[at] = 1;
      for (let i = 0; i < row; i += 1) out[at + 1 + i] = cur[i] - (i >= n ? cur[i - n] : 0);
    } else {
      out[at] = 2;
      for (let i = 0; i < row; i += 1) out[at + 1 + i] = cur[i] - up[i];
    }
  }
  const parms: Dict = new Map<string, Obj>([
    ['Predictor', 15],
    ['Colors', n],
    ['BitsPerComponent', 8],
    ['Columns', width],
  ]);
  return { raw: deflateSync(out), parms };
}

function maxInkOf(cmyk: Uint8Array): number {
  let max = 0;
  for (let i = 0; i < cmyk.length; i += 4) {
    const s = cmyk[i] + cmyk[i + 1] + cmyk[i + 2] + cmyk[i + 3];
    if (s > max) max = s;
  }
  return (max / 255) * 100;
}

export function convertImage(s: Stream, h: ImageHelpers): ConvertedImage {
  const { file } = h;
  const d = s.dict;
  const get = (k: string): Obj => file.get(d.get(k));
  for (const k of d.keys()) if (!KNOWN.has(k)) throw new PressUnsupported(`a picture on it carries /${k}, which is not converted`);
  if (d.has('OPI') || d.has('Alternates')) throw new PressUnsupported('a picture on it stands in for another file');
  const width = get('Width');
  const height = get('Height');
  if (typeof width !== 'number' || typeof height !== 'number' || !(width > 0) || !(height > 0)) throw new PressUnsupported('a picture on it has no size');
  const intent = get('Intent');
  if (intent instanceof Name && intent.v !== 'RelativeColorimetric') throw new PressUnsupported('a picture on it asks for another rendering intent');

  const steps = filtersOf(d, (o) => file.get(o));
  if (steps.some((f) => !PASS.has(f.name))) throw new PressUnsupported(`a picture on it is stored with ${steps.map((f) => f.name).join(' + ')}, which is not converted`);
  const last = steps[steps.length - 1]?.name;
  const isMask = get('ImageMask') === true;
  const bpc = isMask ? 1 : get('BitsPerComponent');
  const decode = get('Decode');
  const decodeNums = Array.isArray(decode) ? decode.map((x) => file.get(x)) : null;

  const out: Dict = new Map<string, Obj>([
    ['Type', XOBJECT],
    ['Subtype', IMAGE],
    ['Width', width],
    ['Height', height],
  ]);
  if (get('Interpolate') === true) out.set('Interpolate', true);

  /** The picture's data as it stands, filters and all. */
  const asStored = (): Stream => {
    if (steps.length) {
      out.set('Filter', steps.length === 1 ? Name.of(steps[0].name) : steps.map((f) => Name.of(f.name)));
      const plain = steps.map((f) => (f.parms ? new Map([...f.parms].map(([k, v]) => [k, file.get(v)] as [string, Obj])) : null));
      if (plain.some((p) => p)) out.set('DecodeParms', plain.length === 1 ? plain[0] : plain);
    }
    if (decodeNums) out.set('Decode', decodeNums);
    return new Stream(out, s.raw);
  };

  if (isMask) {
    if (last === 'DCTDecode') throw new PressUnsupported('a one-bit picture on it is stored as a JPEG');
    out.set('ImageMask', true);
    out.set('BitsPerComponent', 1);
    return { stream: asStored(), use: { kind: 'mask', ink: 0 } };
  }
  if (bpc !== 8 && bpc !== 4 && bpc !== 2 && bpc !== 1) throw new PressUnsupported(`a picture on it has ${String(bpc)} bits a sample`);
  const space = h.space(d.get('ColorSpace'));

  const soft = softMask(get('SMask'), h);
  const mask = get('Mask');
  if (soft) {
    // §11.6.5.3: a soft mask overrides /Mask.
    out.set('Mask', h.store(soft.stencil));
  } else if (d.has('SMask') && get('SMask') !== null && get('SMask') instanceof Stream) {
    // It hid nothing: the picture is simply opaque, whatever /Mask says.
  } else if (mask instanceof Stream) {
    const m = convertImage(mask, h);
    if (m.use.kind !== 'mask') throw new PressUnsupported('a picture on it has a damaged mask');
    out.set('Mask', h.store(m.stream));
  } else if (Array.isArray(mask)) {
    if (space.kind === 'rgb') throw new PressUnsupported('a picture on it hides a range of RGB colours');
    out.set('Mask', mask.map((x) => file.get(x)));
  }

  // The bytes with every filter undone but a JPEG's.
  const unpack = (): Buffer => {
    let data: Buffer = s.raw;
    for (const f of steps) {
      if (f.name === 'DCTDecode') return data;
      const next = undoFilter(f, data, (o) => file.get(o));
      if (!next) throw new PressUnsupported(`a picture on it is stored with ${f.name}, which is not converted`);
      data = next;
    }
    return data;
  };
  const colours = space.kind === 'cmyk' ? 4 : space.kind === 'rgb' ? 3 : 1;
  if (last === 'DCTDecode') {
    const head = jpegHeader(unpack());
    if (!head || head.components !== colours || head.precision !== 8 || head.width !== width || head.height !== height) {
      throw new PressUnsupported('a JPEG picture on it is not what the file says it is');
    }
    if (steps[steps.length - 1].parms?.has('ColorTransform')) throw new PressUnsupported('a JPEG picture on it overrides how its colours are stored');
  }

  if (space.kind === 'gray') {
    out.set('ColorSpace', Name.of('DeviceGray'));
    out.set('BitsPerComponent', bpc);
    return { stream: asStored(), use: { kind: 'image', ink: 100 } };
  }
  if (space.kind === 'indexed') {
    if (last === 'DCTDecode') throw new PressUnsupported('a picture with a palette on it is stored as a JPEG');
    out.set('ColorSpace', space.space);
    out.set('BitsPerComponent', bpc);
    return { stream: asStored(), use: { kind: 'image', ink: space.ink } };
  }
  if (space.kind === 'cmyk') {
    out.set('ColorSpace', Name.of('DeviceCMYK'));
    out.set('BitsPerComponent', bpc);
    let ink: Ink = null;
    if (bpc === 8 && !decodeNums) ink = maxInkOf(last === 'DCTDecode' ? decodeJpeg(unpack()).data : unpack());
    return { stream: asStored(), use: { kind: 'image', ink } };
  }

  if (bpc !== 8) throw new PressUnsupported(`an RGB picture on it has ${bpc} bits a sample`);
  if (decodeNums && !decodeNums.every((v, i) => v === i % 2)) throw new PressUnsupported('an RGB picture on it has its colours stretched or inverted');
  const pixels = width * height;
  const rgb = last === 'DCTDecode' ? decodeJpeg(unpack()).data : unpack();
  if (rgb.length < pixels * 3) throw new PressUnsupported('a picture on it is cut short');
  const cmyk = new Uint8Array(pixels * 4);
  space.press.convertPixels(rgb, 3, pixels, cmyk);
  out.set('ColorSpace', Name.of('DeviceCMYK'));
  out.set('BitsPerComponent', 8);
  if (last === 'DCTDecode') {
    const { jpeg, maxInk } = encodeCmykJpeg(cmyk, width, height);
    out.set('Filter', Name.of('DCTDecode'));
    return { stream: new Stream(out, jpeg), use: { kind: 'image', ink: maxInk } };
  }
  // Pixels a mask hides put no ink down, whatever colour is under it.
  if (soft && soft.width === width && soft.height === height) for (let i = 0; i < pixels; i += 1) if (soft.alpha[i] === 0) cmyk.fill(0, i * 4, i * 4 + 4);
  const { raw, parms } = packLossless(cmyk, width, height, 4);
  out.set('Filter', Name.of('FlateDecode'));
  out.set('DecodeParms', parms);
  return { stream: new Stream(out, raw), use: { kind: 'image', ink: maxInkOf(cmyk) } };
}

interface Stencil {
  stencil: Stream;
  width: number;
  height: number;
  alpha: Buffer;
}

/** A picture's soft mask as a one-bit stencil, or null when there is none
 *  or it hides nothing. */
function softMask(o: Obj, h: ImageHelpers): Stencil | null {
  if (o === null) return null;
  const { file } = h;
  const see = 'a picture on it has soft, see-through parts (live transparency)';
  if (!(o instanceof Stream)) throw new PressUnsupported(see);
  const d = o.dict;
  const width = file.get(d.get('Width'));
  const height = file.get(d.get('Height'));
  const cs = file.get(d.get('ColorSpace'));
  if (typeof width !== 'number' || typeof height !== 'number' || file.get(d.get('BitsPerComponent')) !== 8) throw new PressUnsupported(see);
  if (!(cs instanceof Name) || cs.v !== 'DeviceGray' || d.has('Decode') || d.has('Matte')) throw new PressUnsupported(see);
  if (filtersOf(d, (x) => file.get(x)).some((f) => f.name === 'DCTDecode')) throw new PressUnsupported(see);
  const alpha = file.decode(o);
  if (alpha.length < width * height) throw new PressUnsupported('a picture on it has a damaged mask');
  let hidden = 0;
  for (let i = 0; i < width * height; i += 1) {
    const a = alpha[i];
    if (a === 0) hidden += 1;
    else if (a !== 255) throw new PressUnsupported(see);
  }
  if (!hidden) return null;
  const row = Math.ceil(width / 8);
  const bits = Buffer.alloc(row * height);
  // §8.9.6.3: a 1 in an explicit mask hides the picture there.
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) if (alpha[y * width + x] === 0) bits[y * row + (x >> 3)] |= 0x80 >> (x & 7);
  const dict: Dict = new Map<string, Obj>([
    ['Type', XOBJECT],
    ['Subtype', IMAGE],
    ['Width', width],
    ['Height', height],
    ['ImageMask', true],
    ['BitsPerComponent', 1],
    ['Filter', Name.of('FlateDecode')],
  ]);
  return { stencil: new Stream(dict, deflateSync(bits)), width, height, alpha };
}
