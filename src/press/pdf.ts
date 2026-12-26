import { createHash } from 'node:crypto';
import { inflateSync } from 'node:zlib';

/**
 * The press writer's own PDF object model: enough of ISO 32000-1 §7 to
 * read the files the renderer makes (Skia/PDF, then pdf-lib stamping) and
 * Ghostscript's PDF/X output, and to write a plain PDF 1.3 file back.
 *
 * It reads through the cross-reference data, never by searching for
 * "N G obj": what a file's xref does not list is not part of the file.
 * Anything it is not sure of throws PressUnsupported, which the caller
 * turns into "this goes to Ghostscript, because …"; it never guesses.
 */

/** Something in the PDF the press writer does not convert. The message
 *  completes "…, because <message>" in the job's report. */
export class PressUnsupported extends Error {}

export class Name {
  private static readonly known = new Map<string, Name>();
  private constructor(readonly v: string) {}
  static of(v: string): Name {
    let n = Name.known.get(v);
    if (!n) {
      n = new Name(v);
      // A hostile file could name millions of things; the table is only a cache.
      if (Name.known.size < 50_000) Name.known.set(v, n);
    }
    return n;
  }
}

export class Ref {
  constructor(
    readonly num: number,
    readonly gen: number,
  ) {}
}

/** A string object, as its decoded bytes. */
export class PdfString {
  constructor(readonly bytes: Buffer) {}
}

export type Dict = Map<string, Obj>;
export type Obj = null | boolean | number | Name | Ref | PdfString | Obj[] | Dict | Stream;

/** A stream: its dictionary and its bytes as stored (still filtered). */
export class Stream {
  constructor(
    readonly dict: Dict,
    readonly raw: Buffer,
  ) {}
}

/* ------------------------------ lexer ------------------------------ */

/** Character classes (§7.2.2): 1 white-space, 2 delimiter, 0 regular. */
export const CLASS = new Uint8Array(256);
for (const c of [0x00, 0x09, 0x0a, 0x0c, 0x0d, 0x20]) CLASS[c] = 1;
for (const c of '()<>[]{}/%') CLASS[c.charCodeAt(0)] = 2;

export const hexVal = (c: number): number =>
  c >= 0x30 && c <= 0x39 ? c - 0x30 : c >= 0x41 && c <= 0x46 ? c - 0x37 : c >= 0x61 && c <= 0x66 ? c - 0x57 : -1;

/** The number a token spells, or NaN when it is not a PDF number. */
export function pdfNumber(text: string): number {
  return /^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(text) ? Number(text) : NaN;
}

/** The end (exclusive) of the literal string whose "(" is at `at`. */
export function literalEnd(b: Buffer, at: number): number {
  let depth = 0;
  for (let i = at; i < b.length; i += 1) {
    const c = b[i];
    if (c === 0x5c) i += 1;
    else if (c === 0x28) depth += 1;
    else if (c === 0x29) {
      depth -= 1;
      if (depth === 0) return i + 1;
    }
  }
  throw new PressUnsupported('a text string in it never ends');
}

function decodeLiteral(b: Buffer, from: number, to: number): Buffer {
  const out = Buffer.allocUnsafe(to - from);
  let n = 0;
  for (let i = from; i < to; i += 1) {
    let c = b[i];
    if (c === 0x0d) {
      // An end-of-line inside a string reads as one \n however it is written.
      if (b[i + 1] === 0x0a) i += 1;
      c = 0x0a;
    } else if (c === 0x5c) {
      i += 1;
      c = b[i];
      if (c === 0x0d) {
        if (b[i + 1] === 0x0a) i += 1;
        continue;
      }
      if (c === 0x0a) continue;
      if (c >= 0x30 && c <= 0x37) {
        let v = c - 0x30;
        for (let k = 0; k < 2 && b[i + 1] >= 0x30 && b[i + 1] <= 0x37 && i + 1 < to; k += 1) {
          i += 1;
          v = v * 8 + (b[i] - 0x30);
        }
        c = v & 0xff;
      } else if (c === 0x6e) c = 0x0a;
      else if (c === 0x72) c = 0x0d;
      else if (c === 0x74) c = 0x09;
      else if (c === 0x62) c = 0x08;
      else if (c === 0x66) c = 0x0c;
    }
    out[n] = c;
    n += 1;
  }
  return Buffer.from(out.subarray(0, n));
}

/** Recursive-descent reader of PDF objects from a buffer. */
export class Lexer {
  constructor(
    readonly b: Buffer,
    public pos = 0,
  ) {}

  skip(): void {
    const b = this.b;
    for (;;) {
      const c = b[this.pos];
      if (c === undefined) return;
      if (CLASS[c] === 1) this.pos += 1;
      else if (c === 0x25) {
        while (this.pos < b.length && b[this.pos] !== 0x0a && b[this.pos] !== 0x0d) this.pos += 1;
      } else return;
    }
  }

  /** The next run of regular characters. */
  word(): string {
    this.skip();
    const from = this.pos;
    while (this.pos < this.b.length && CLASS[this.b[this.pos]] === 0) this.pos += 1;
    return this.b.toString('latin1', from, this.pos);
  }

  object(depth = 0): Obj {
    if (depth > 100) throw new PressUnsupported('its objects nest more than 100 deep');
    this.skip();
    const b = this.b;
    const c = b[this.pos];
    if (c === undefined) throw new PressUnsupported('an object in it is cut short');
    if (c === 0x2f) {
      this.pos += 1;
      return Name.of(this.nameText());
    }
    if (c === 0x28) {
      const from = this.pos;
      this.pos = literalEnd(b, from);
      return new PdfString(decodeLiteral(b, from + 1, this.pos - 1));
    }
    if (c === 0x5b) {
      this.pos += 1;
      const out: Obj[] = [];
      for (;;) {
        this.skip();
        if (b[this.pos] === 0x5d) {
          this.pos += 1;
          return out;
        }
        out.push(this.object(depth + 1));
      }
    }
    if (c === 0x3c) {
      if (b[this.pos + 1] === 0x3c) {
        this.pos += 2;
        const out: Dict = new Map();
        for (;;) {
          this.skip();
          if (b[this.pos] === 0x3e && b[this.pos + 1] === 0x3e) {
            this.pos += 2;
            return out;
          }
          if (b[this.pos] !== 0x2f) throw new PressUnsupported('a dictionary in it is malformed');
          this.pos += 1;
          const key = this.nameText();
          out.set(key, this.object(depth + 1));
        }
      }
      const end = b.indexOf(0x3e, this.pos);
      if (end === -1) throw new PressUnsupported('a hex string in it never ends');
      const bytes: number[] = [];
      let hi = -1;
      for (let i = this.pos + 1; i < end; i += 1) {
        const v = hexVal(b[i]);
        if (v < 0) continue;
        if (hi < 0) hi = v;
        else {
          bytes.push(hi * 16 + v);
          hi = -1;
        }
      }
      if (hi >= 0) bytes.push(hi * 16);
      this.pos = end + 1;
      return new PdfString(Buffer.from(bytes));
    }
    const word = this.word();
    if (word === 'true') return true;
    if (word === 'false') return false;
    if (word === 'null') return null;
    const n = pdfNumber(word);
    if (Number.isNaN(n)) throw new PressUnsupported(`an object in it could not be read ("${word.slice(0, 20)}")`);
    if (/^\d+$/.test(word)) {
      // "N G R" is a reference; anything else puts the reader back.
      const back = this.pos;
      const gen = this.word();
      if (/^\d+$/.test(gen) && this.word() === 'R') return new Ref(n, Number(gen));
      this.pos = back;
    }
    return n;
  }

  private nameText(): string {
    const from = this.pos;
    const b = this.b;
    while (this.pos < b.length && CLASS[b[this.pos]] === 0) this.pos += 1;
    return unescapeName(b.toString('latin1', from, this.pos));
  }
}

export const unescapeName = (raw: string): string =>
  raw.includes('#') ? raw.replace(/#([0-9A-Fa-f]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16))) : raw;

/* ------------------------------ file ------------------------------ */

type XrefEntry = { at: number; gen: number } | { inside: number; index: number };

export const isDict = (o: unknown): o is Dict => o instanceof Map;

export class PdfFile {
  readonly trailer: Dict = new Map();
  private readonly xref = new Map<number, XrefEntry | null>();
  private readonly cache = new Map<number, Obj>();
  private readonly loading = new Set<number>();
  private readonly packed = new Map<number, { nums: number[]; offs: number[]; first: number; body: Buffer }>();

  constructor(readonly b: Buffer) {
    const tail = b.subarray(Math.max(0, b.length - 2048)).toString('latin1');
    const at = tail.lastIndexOf('startxref');
    const m = at === -1 ? null : /^startxref\s+(\d+)/.exec(tail.slice(at));
    if (!m) throw new PressUnsupported('the PDF has no startxref');
    const seen = new Set<number>();
    const todo = [Number(m[1])];
    while (todo.length) {
      const pos = todo.shift()!;
      if (seen.has(pos)) continue;
      seen.add(pos);
      const t = this.readXref(pos);
      // The newest section comes first, so what is already set wins.
      for (const [k, v] of t) if (!this.trailer.has(k)) this.trailer.set(k, v);
      const hybrid = t.get('XRefStm');
      if (typeof hybrid === 'number') todo.push(hybrid);
      const prev = t.get('Prev');
      if (typeof prev === 'number') todo.push(prev);
    }
    if (this.trailer.has('Encrypt')) throw new PressUnsupported('the PDF is encrypted');
  }

  private readXref(pos: number): Dict {
    const lx = new Lexer(this.b, pos);
    const word = lx.word();
    if (word !== 'xref') {
      lx.pos = pos;
      return this.readXrefStream(lx);
    }
    for (;;) {
      const first = lx.word();
      if (first === 'trailer') break;
      const start = Number(first);
      const count = Number(lx.word());
      if (!/^\d+$/.test(first) || !Number.isInteger(count)) throw new PressUnsupported('its cross-reference table is damaged');
      for (let i = 0; i < count; i += 1) {
        const at = Number(lx.word());
        const gen = Number(lx.word());
        const kind = lx.word();
        if (kind !== 'n' && kind !== 'f') throw new PressUnsupported('its cross-reference table is damaged');
        const num = start + i;
        if (!this.xref.has(num)) this.xref.set(num, kind === 'n' ? { at, gen } : null);
      }
    }
    const t = lx.object();
    if (!isDict(t)) throw new PressUnsupported('it has no trailer dictionary');
    return t;
  }

  private readXrefStream(lx: Lexer): Dict {
    const o = this.readIndirect(lx, null);
    if (!(o instanceof Stream)) throw new PressUnsupported('its cross-reference data could not be read');
    const w = o.dict.get('W');
    const size = o.dict.get('Size');
    if (!Array.isArray(w) || w.length !== 3 || w.some((x) => typeof x !== 'number') || typeof size !== 'number') {
      throw new PressUnsupported('its cross-reference stream is damaged');
    }
    const [w0, w1, w2] = w as number[];
    const idx = (o.dict.get('Index') as number[] | undefined) ?? [0, size];
    const data = decodeStream(o, (x) => x ?? null);
    let p = 0;
    const num = (len: number): number => {
      let v = 0;
      for (let i = 0; i < len; i += 1) v = v * 256 + (data[p + i] ?? 0);
      p += len;
      return v;
    };
    for (let s = 0; s + 1 < idx.length; s += 2) {
      for (let i = 0; i < idx[s + 1]; i += 1) {
        if (p + w0 + w1 + w2 > data.length) throw new PressUnsupported('its cross-reference stream is cut short');
        const type = w0 === 0 ? 1 : num(w0);
        const f1 = num(w1);
        const f2 = num(w2);
        const n = idx[s] + i;
        if (this.xref.has(n)) continue;
        this.xref.set(n, type === 1 ? { at: f1, gen: f2 } : type === 2 ? { inside: f1, index: f2 } : null);
      }
    }
    return o.dict;
  }

  /** `N G obj …` at the reader's position, checked against `want`. */
  private readIndirect(lx: Lexer, want: number | null): Obj {
    const num = Number(lx.word());
    lx.word();
    if (lx.word() !== 'obj' || (want !== null && num !== want)) {
      throw new PressUnsupported(`object ${want ?? '?'} is not where the file says it is`);
    }
    const o = lx.object();
    if (!isDict(o)) return o;
    lx.skip();
    const b = this.b;
    if (b.toString('latin1', lx.pos, lx.pos + 6) !== 'stream') return o;
    let from = lx.pos + 6;
    if (b[from] === 0x0d) from += 1;
    if (b[from] === 0x0a) from += 1;
    const len = this.get(o.get('Length') ?? null);
    if (typeof len === 'number' && len >= 0) {
      const after = new Lexer(b, from + len);
      after.skip();
      if (b.toString('latin1', after.pos, after.pos + 9) === 'endstream') return new Stream(o, b.subarray(from, from + len));
    }
    throw new PressUnsupported(`the length of stream object ${num} is wrong`);
  }

  /** The object `o` stands for: references are followed, others returned. */
  get(o: Obj | undefined): Obj {
    let cur: Obj = o ?? null;
    for (let hops = 0; cur instanceof Ref; hops += 1) {
      if (hops > 20) throw new PressUnsupported('its references go in a circle');
      cur = this.load(cur.num);
    }
    return cur;
  }

  private load(num: number): Obj {
    const hit = this.cache.get(num);
    if (hit !== undefined) return hit;
    const e = this.xref.get(num);
    if (!e) return null; // §7.3.10: a reference to an undefined object is null
    if (this.loading.has(num)) throw new PressUnsupported('its references go in a circle');
    this.loading.add(num);
    let o: Obj;
    if ('at' in e) o = this.readIndirect(new Lexer(this.b, e.at), num);
    else {
      let pack = this.packed.get(e.inside);
      if (!pack) {
        const s = this.load(e.inside);
        if (!(s instanceof Stream)) throw new PressUnsupported('an object stream in it could not be read');
        const body = decodeStream(s, (x) => this.get(x));
        const n = Number(this.get(s.dict.get('N')));
        const first = Number(this.get(s.dict.get('First')));
        const lx = new Lexer(body);
        const nums: number[] = [];
        const offs: number[] = [];
        for (let i = 0; i < n; i += 1) {
          nums.push(Number(lx.word()));
          offs.push(Number(lx.word()));
        }
        pack = { nums, offs, first, body };
        this.packed.set(e.inside, pack);
      }
      const i = pack.nums[e.index] === num ? e.index : pack.nums.indexOf(num);
      if (i < 0) throw new PressUnsupported(`object ${num} is not where the file says it is`);
      o = new Lexer(pack.body, pack.first + pack.offs[i]).object();
    }
    this.loading.delete(num);
    this.cache.set(num, o);
    return o;
  }

  dict(o: Obj | undefined): Dict | null {
    const v = this.get(o);
    return isDict(v) ? v : v instanceof Stream ? v.dict : null;
  }

  decode(s: Stream): Buffer {
    return decodeStream(s, (x) => this.get(x));
  }

  /** The pages in order, each with what it inherits from the tree (§7.7.3.4). */
  pages(): Dict[] {
    const root = this.dict(this.trailer.get('Root'));
    const top = root ? this.dict(root.get('Pages')) : null;
    if (!top) throw new PressUnsupported('the PDF has no page tree');
    const out: Dict[] = [];
    const seen = new Set<Dict>();
    const walk = (node: Dict, inherited: Dict, depth: number): void => {
      if (seen.has(node) || depth > 60) throw new PressUnsupported('its page tree goes in a circle');
      seen.add(node);
      const own = new Map(inherited);
      for (const k of ['Resources', 'MediaBox', 'CropBox', 'Rotate']) if (node.has(k)) own.set(k, node.get(k)!);
      const kids = this.get(node.get('Kids'));
      if (Array.isArray(kids)) {
        for (const kid of kids) {
          const d = this.dict(kid);
          if (!d) throw new PressUnsupported('a page in its page tree is missing');
          walk(d, own, depth + 1);
        }
        return;
      }
      for (const [k, v] of node) own.set(k, v);
      out.push(own);
    };
    walk(top, new Map(), 0);
    return out;
  }
}

/* ------------------------------ filters ------------------------------ */

/** Decoded streams above this are refused rather than let one hostile
 *  stream take the memory (a 6×9 page at 1200 ppi in RGB is 233 MB). */
const DECODE_CAP = 512 * 1024 * 1024;

export interface FilterStep {
  name: string;
  parms: Dict | null;
}

const SHORT_FILTERS: Record<string, string> = {
  Fl: 'FlateDecode', AHx: 'ASCIIHexDecode', A85: 'ASCII85Decode', LZW: 'LZWDecode', RL: 'RunLengthDecode', CCF: 'CCITTFaxDecode', DCT: 'DCTDecode',
};

/** A stream dictionary's filters, in the order they are undone. The short
 *  spellings are inline images' (§8.9.7). */
export function filtersOf(dict: Dict, get: (o: Obj | undefined) => Obj): FilterStep[] {
  const f = get(dict.get('Filter') ?? dict.get('F'));
  const p = get(dict.get('DecodeParms') ?? dict.get('DP'));
  if (f === null) return [];
  const names = Array.isArray(f) ? f.map(get) : [f];
  const parms = Array.isArray(p) ? p.map(get) : [p];
  return names.map((n, i) => {
    if (!(n instanceof Name)) throw new PressUnsupported('a stream in it names no readable filter');
    const d = parms[i] ?? null;
    return { name: SHORT_FILTERS[n.v] ?? n.v, parms: isDict(d) ? d : null };
  });
}

function unpredict(data: Buffer, parms: Dict | null, get: (o: Obj | undefined) => Obj): Buffer {
  const num = (k: string, d: number): number => {
    const v = parms ? get(parms.get(k)) : null;
    return typeof v === 'number' ? v : d;
  };
  const predictor = num('Predictor', 1);
  if (predictor === 1) return data;
  const colors = num('Colors', 1);
  const bpc = num('BitsPerComponent', 8);
  const columns = num('Columns', 1);
  const bpp = Math.max(1, (colors * bpc) >> 3);
  const row = Math.ceil((colors * bpc * columns) / 8);
  if (!(row > 0)) throw new PressUnsupported('a stream in it has a predictor with no width');
  if (predictor === 2) {
    if (bpc !== 8) throw new PressUnsupported('a stream in it uses a TIFF predictor that is not 8-bit');
    const out = Buffer.from(data);
    for (let r = 0; r + row <= out.length; r += row) for (let i = bpp; i < row; i += 1) out[r + i] = (out[r + i] + out[r + i - bpp]) & 0xff;
    return out;
  }
  const rows = Math.ceil(data.length / (row + 1));
  const out = Buffer.alloc(rows * row);
  for (let y = 0; y < rows; y += 1) {
    const src = y * (row + 1);
    const type = data[src];
    const at = y * row;
    for (let i = 0; i < row; i += 1) {
      const x = data[src + 1 + i] ?? 0;
      const a = i >= bpp ? out[at + i - bpp] : 0;
      const up = y > 0 ? out[at + i - row] : 0;
      const c = y > 0 && i >= bpp ? out[at + i - row - bpp] : 0;
      let v = x;
      if (type === 1) v += a;
      else if (type === 2) v += up;
      else if (type === 3) v += (a + up) >> 1;
      else if (type === 4) {
        const pa = Math.abs(up - c);
        const pb = Math.abs(a - c);
        const pc = Math.abs(a + up - 2 * c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? up : c;
      } else if (type !== 0) throw new PressUnsupported('a stream in it uses an unknown PNG predictor');
      out[at + i] = v & 0xff;
    }
  }
  return out;
}

function ascii85(data: Buffer): Buffer {
  const out: number[] = [];
  let group: number[] = [];
  const flush = (count: number): void => {
    while (group.length < 5) group.push(84);
    let v = 0;
    for (const g of group) v = v * 85 + g;
    for (let i = 0; i < count; i += 1) out.push(Math.floor(v / 2 ** (24 - 8 * i)) & 0xff);
    group = [];
  };
  for (const c of data) {
    if (c === 0x7e) break;
    if (CLASS[c] === 1) continue;
    if (c === 0x7a && !group.length) out.push(0, 0, 0, 0);
    else if (c >= 0x21 && c <= 0x75) {
      group.push(c - 0x21);
      if (group.length === 5) flush(4);
    } else throw new PressUnsupported('an ASCII85 stream in it is damaged');
  }
  if (group.length) flush(group.length - 1);
  return Buffer.from(out);
}

/** Undo one filter, or null when it is a picture codec left to the caller. */
export function undoFilter(step: FilterStep, data: Buffer, get: (o: Obj | undefined) => Obj): Buffer | null {
  switch (step.name) {
    case 'FlateDecode':
      try {
        return unpredict(inflateSync(data, { maxOutputLength: DECODE_CAP }), step.parms, get);
      } catch (err) {
        if (err instanceof PressUnsupported) throw err;
        throw new PressUnsupported(`a compressed stream in it could not be unpacked (${err instanceof Error ? err.message : String(err)})`);
      }
    case 'ASCIIHexDecode': {
      const s = data.toString('latin1').split('>')[0].replace(/[^0-9A-Fa-f]/g, '');
      return Buffer.from(s.length % 2 ? `${s}0` : s, 'hex');
    }
    case 'ASCII85Decode':
      return ascii85(data);
    default:
      return null;
  }
}

/** A stream's bytes with every filter undone. */
export function decodeStream(s: Stream, get: (o: Obj | undefined) => Obj): Buffer {
  let data = s.raw;
  for (const step of filtersOf(s.dict, get)) {
    const next = undoFilter(step, data, get);
    if (!next) throw new PressUnsupported(`a stream in it is stored with ${step.name}, which Beuk's writer does not read`);
    data = next;
  }
  return data;
}

/* ------------------------------ writer ------------------------------ */

/** A real number as PDF writes it: no exponent, no needless zeros. */
export function fmtNum(v: number, places = 6): string {
  if (Number.isInteger(v)) return String(v);
  const s = v.toFixed(places);
  let end = s.length;
  while (s.charCodeAt(end - 1) === 0x30) end -= 1;
  if (s.charCodeAt(end - 1) === 0x2e) end -= 1;
  const t = s.slice(0, end);
  return t === '-0' ? '0' : t;
}

const nameOut = (v: string): string =>
  `/${v.replace(/[^!-~]|[#()<>[\]{}/%]/g, (c) => `#${c.charCodeAt(0).toString(16).padStart(2, '0')}`)}`;

/** Printable ASCII as a literal string, anything else in hex. */
function stringOut(b: Buffer): string {
  const s = b.toString('latin1');
  return /^[ -~]*$/.test(s) ? `(${s.replace(/[\\()]/g, '\\$&')})` : `<${b.toString('hex')}>`;
}

/** An object as PDF text; `num` gives a reference's number in the new file. */
function serialize(o: Obj, num: (r: Ref) => number): string {
  if (o === null) return 'null';
  if (typeof o === 'number') return fmtNum(o, 8);
  if (typeof o === 'boolean') return String(o);
  if (o instanceof Name) return nameOut(o.v);
  if (o instanceof Ref) return `${num(o)} 0 R`;
  if (o instanceof PdfString) return stringOut(o.bytes);
  if (Array.isArray(o)) return `[${o.map((x) => serialize(x, num)).join(' ')}]`;
  if (o instanceof Stream) throw new Error('press: a stream must be written as its own object');
  let s = '<<';
  for (const [k, v] of o) {
    // No space before a delimiter: file-type signatures for PDF/X look for
    // "/GTS_PDFXConformance(PDF/X-1a:2001)" (PRONOM fmt/157).
    const t = serialize(v, num);
    s += `${nameOut(k)}${/^[/(<[]/.test(t) ? '' : ' '}${t}`;
  }
  return `${s}>>`;
}

/** Collects objects and writes the ones the trailer reaches as a PDF 1.3
 *  file: classic cross-reference table, no object streams (both later
 *  inventions). What nothing refers to (the parts of a page that turned
 *  out not to be convertible) is simply not written. */
export class PdfWriter {
  private readonly objects: (Obj | undefined)[] = [];

  /** An object number to refer to before its object is known. */
  reserve(): Ref {
    this.objects.push(undefined);
    return new Ref(this.objects.length - 1, 0);
  }

  put(ref: Ref, o: Obj): void {
    this.objects[ref.num] = o;
  }

  add(o: Obj): Ref {
    this.objects.push(o);
    return new Ref(this.objects.length - 1, 0);
  }

  finish(trailer: Dict): Buffer {
    const numbers = new Map<number, number>();
    const order: number[] = [];
    const num = (r: Ref): number => {
      let n = numbers.get(r.num);
      if (n === undefined) {
        order.push(r.num);
        n = order.length;
        numbers.set(r.num, n);
      }
      return n;
    };
    const chunks: Buffer[] = [];
    let size = 0;
    const hash = createHash('md5');
    const push = (b: Buffer): void => {
      chunks.push(b);
      hash.update(b);
      size += b.length;
    };
    // The comment of high bytes marks the file as binary (§7.5.2).
    push(Buffer.from('%PDF-1.3\n%\xe2\xe3\xcf\xd3\n', 'latin1'));
    const head = new Map(trailer);
    serialize(head, num);
    const offsets: number[] = [];
    // Writing an object discovers the ones it refers to, so this walks the
    // whole reachable file and nothing else.
    for (let i = 0; i < order.length; i += 1) {
      const o = this.objects[order[i]];
      if (o === undefined) throw new Error('press: an object was promised and never written');
      offsets.push(size);
      if (o instanceof Stream) {
        const d = new Map(o.dict);
        d.set('Length', o.raw.length);
        push(Buffer.from(`${i + 1} 0 obj\n${serialize(d, num)}\nstream\n`, 'latin1'));
        push(o.raw);
        push(Buffer.from('\nendstream\nendobj\n', 'latin1'));
      } else push(Buffer.from(`${i + 1} 0 obj\n${serialize(o, num)}\nendobj\n`, 'latin1'));
    }
    const at = size;
    let x = `xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n`;
    for (const o of offsets) x += `${String(o).padStart(10, '0')} 00000 n \n`;
    head.set('Size', offsets.length + 1);
    // §14.4: the identifier is a digest of the file's own contents.
    const id = new PdfString(hash.digest());
    head.set('ID', [id, id]);
    chunks.push(Buffer.from(`${x}trailer\n${serialize(head, num)}\nstartxref\n${at}\n%%EOF\n`, 'latin1'));
    return Buffer.concat(chunks);
  }
}
