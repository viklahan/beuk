import { fmtNum, isDict, Name, PressUnsupported, Stream, type Dict, type Obj, type PdfFile } from './pdf.js';
import type { Cmyk } from './icc.js';

/**
 * Gradients. A linear or radial shading (types 2 and 3, ISO 32000-1
 * §8.7.4.5) runs one parameter through a function to a colour; the press
 * file needs that colour in CMYK. Each stretch of the function is sampled,
 * every sample goes through the press profile, and the stretch is written
 * back as a sampled function (type 0). Where the original is stitched from
 * pieces (type 3) the pieces stay pieces, so a hard edge between two
 * stops stays exactly where it was and is never smeared over a sample.
 *
 * Function-based and mesh shadings, and calculator (type 4) functions,
 * are not converted: they go to Ghostscript.
 */

type Fn = (t: number) => number[];

const nums = (file: PdfFile, o: Obj | undefined): number[] | null => {
  const a = file.get(o);
  if (!Array.isArray(a)) return null;
  const out = a.map((x) => file.get(x));
  return out.every((x) => typeof x === 'number') ? (out as number[]) : null;
};

const clampTo = (v: number, range: number[] | null, i: number): number => (range ? Math.min(range[i * 2 + 1], Math.max(range[i * 2], v)) : v);

/** A one-input function (types 0 and 2), evaluated. */
function evaluator(file: PdfFile, o: Obj | undefined): Fn {
  const v = file.get(o);
  const d = file.dict(o);
  if (!d) throw new PressUnsupported('a gradient on it has no readable function');
  const type = file.get(d.get('FunctionType'));
  const range = nums(file, d.get('Range'));
  const domain = nums(file, d.get('Domain')) ?? [0, 1];
  if (domain.length !== 2) throw new PressUnsupported('a gradient on it runs over more than one input');
  const clip = (t: number): number => Math.min(domain[1], Math.max(domain[0], t));
  if (type === 2) {
    const c0 = nums(file, d.get('C0')) ?? [0];
    const c1 = nums(file, d.get('C1')) ?? [1];
    const n = file.get(d.get('N'));
    if (typeof n !== 'number') throw new PressUnsupported('a gradient on it has a damaged function');
    return (t) => {
      const p = n === 1 ? clip(t) : clip(t) ** n;
      return c0.map((c, i) => clampTo(c + p * (c1[i] - c), range, i));
    };
  }
  if (type === 0 && v instanceof Stream) {
    const size = nums(file, d.get('Size'));
    const bps = file.get(d.get('BitsPerSample'));
    if (!size || size.length !== 1 || !range || (bps !== 8 && bps !== 16)) throw new PressUnsupported('a gradient on it uses a kind of sampled function that is not converted');
    const n = size[0];
    const k = range.length / 2;
    const enc = nums(file, d.get('Encode')) ?? [0, n - 1];
    const dec = nums(file, d.get('Decode')) ?? range;
    const data = file.decode(v);
    const step = bps / 8;
    if (data.length < n * k * step) throw new PressUnsupported('a gradient on it has a damaged function');
    const at = (s: number, c: number): number => {
      const raw = step === 1 ? data[s * k + c] / 255 : data.readUInt16BE((s * k + c) * 2) / 65535;
      return dec[c * 2] + raw * (dec[c * 2 + 1] - dec[c * 2]);
    };
    return (t) => {
      const e = enc[0] + ((clip(t) - domain[0]) / (domain[1] - domain[0])) * (enc[1] - enc[0]);
      const p = Math.min(n - 1, Math.max(0, e));
      const i = Math.min(n - 1, Math.floor(p));
      const j = Math.min(n - 1, i + 1);
      return Array.from({ length: k }, (_, c) => clampTo(at(i, c) + (at(j, c) - at(i, c)) * (p - i), range, c));
    };
  }
  throw new PressUnsupported(type === 4 ? 'a gradient on it is drawn by a calculator function' : `a gradient on it uses a function of type ${String(type)}`);
}

const SAMPLES = 256;

export interface ConvertedFunction {
  /** The function object; streams inside it have been stored by `store`. */
  fn: Obj;
  maxInk: number;
}

/** `o` (one function, or one per component) as a function to CMYK. */
export function functionToCmyk(
  file: PdfFile,
  o: Obj | undefined,
  toCmyk: (c: number[]) => Cmyk,
  store: (s: Stream) => Obj,
): ConvertedFunction {
  const v = file.get(o);
  const d = file.dict(o);
  if (d && file.get(d.get('FunctionType')) === 3) {
    const parts = file.get(d.get('Functions'));
    const bounds = nums(file, d.get('Bounds'));
    const encode = nums(file, d.get('Encode'));
    const domain = nums(file, d.get('Domain'));
    if (!Array.isArray(parts) || !bounds || !encode || !domain || bounds.length !== parts.length - 1 || encode.length !== parts.length * 2) {
      throw new PressUnsupported('a gradient on it has a damaged function');
    }
    const done = parts.map((p) => functionToCmyk(file, p, toCmyk, store));
    const fn: Dict = new Map<string, Obj>([
      ['FunctionType', 3],
      ['Domain', domain],
      ['Bounds', bounds],
      ['Encode', encode],
      ['Functions', done.map((p) => p.fn)],
    ]);
    return { fn, maxInk: Math.max(...done.map((p) => p.maxInk)) };
  }
  const each = Array.isArray(v) ? v.map((p) => evaluator(file, p)) : [evaluator(file, o)];
  const first = Array.isArray(v) ? file.dict(v[0]) : d;
  const domain = nums(file, first?.get('Domain')) ?? [0, 1];
  const raw = Buffer.alloc(SAMPLES * 8);
  let maxInk = 0;
  for (let i = 0; i < SAMPLES; i += 1) {
    const t = domain[0] + ((domain[1] - domain[0]) * i) / (SAMPLES - 1);
    const c = toCmyk(each.flatMap((f) => f(t)));
    maxInk = Math.max(maxInk, (c[0] + c[1] + c[2] + c[3]) * 100);
    for (let k = 0; k < 4; k += 1) raw.writeUInt16BE(Math.round(Math.min(1, Math.max(0, c[k])) * 65535), (i * 4 + k) * 2);
  }
  const dict: Dict = new Map<string, Obj>([
    ['FunctionType', 0],
    ['Domain', domain.map((x) => Number(fmtNum(x)))],
    ['Range', [0, 1, 0, 1, 0, 1, 0, 1]],
    ['Size', [SAMPLES]],
    ['BitsPerSample', 16],
  ]);
  return { fn: store(new Stream(dict, raw)), maxInk };
}

/** The keys of a type 2 or 3 shading that carry over as they are. */
export function shadingGeometry(file: PdfFile, sh: Dict): Dict {
  const type = file.get(sh.get('ShadingType'));
  if (type !== 2 && type !== 3) {
    throw new PressUnsupported(type === 1 ? 'a gradient on it is drawn by a function over the page (a repeating or conic gradient)' : `a gradient on it is of type ${String(type)}, a colour mesh`);
  }
  const out: Dict = new Map<string, Obj>([
    ['ShadingType', type],
    ['ColorSpace', Name.of('DeviceCMYK')],
  ]);
  for (const [k, v] of sh) {
    if (k === 'ShadingType' || k === 'ColorSpace' || k === 'Function') continue;
    if (k === 'Coords' || k === 'Domain' || k === 'BBox' || k === 'Matrix') {
      const a = nums(file, v);
      if (!a) throw new PressUnsupported('a gradient on it is damaged');
      out.set(k, a);
    } else if (k === 'Extend') {
      const a = file.get(v);
      if (!Array.isArray(a)) throw new PressUnsupported('a gradient on it is damaged');
      out.set(k, a.map((x) => file.get(x)));
    } else if (k === 'AntiAlias') out.set(k, file.get(v));
    else throw new PressUnsupported(`a gradient on it carries /${k}, which is not converted`);
  }
  return out;
}
