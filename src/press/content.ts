import { CLASS, fmtNum, hexVal, isDict, Lexer, literalEnd, Name, PdfString, pdfNumber, PressUnsupported, Stream, unescapeName, type Dict, type Obj } from './pdf.js';
import type { Cmyk } from './icc.js';

/**
 * One content stream (a page, a form, a tiling pattern, a Type 3 glyph)
 * read operator by operator, with every colour in it rewritten for the
 * press and everything else left byte for byte as it was, so text, its
 * order and its positions cannot change.
 *
 * It works from a list of what it knows. An operator, a graphics state
 * key or a resource that is not on the list stops the page
 * (PressUnsupported), and the page goes to Ghostscript instead.
 */

/** A colour space as the writer sees it. */
export type Space =
  | { kind: 'gray' }
  | { kind: 'cmyk' }
  | { kind: 'rgb'; convert: (r: number, g: number, b: number) => Cmyk }
  | { kind: 'pattern' };

/** What a named resource brings to a page: its highest ink in percent,
 *  null when that is not known. */
export type Ink = number | null;

export interface XObjectUse {
  /** 'mask' paints with the current fill colour. */
  kind: 'image' | 'mask' | 'form';
  ink: Ink;
  /** A form that paints before it sets a colour uses its caller's. */
  usesFill?: boolean;
  usesStroke?: boolean;
}

/** The resources of the stream being read. Each call converts the named
 *  resource, records it for the output, and says what the page needs to
 *  know about it; it throws PressUnsupported when it cannot. */
export interface Resources {
  space(name: string): Space;
  /** True when anything is left of the graphics state dictionary. */
  extGState(name: string): boolean;
  xobject(name: string): XObjectUse;
  font(name: string): { ink: Ink };
  pattern(name: string): { ink: Ink };
  shading(name: string): { ink: Ink };
  /** An inline picture, stored as a picture object; its new name. */
  inlineImage(image: Stream): { name: string; use: XObjectUse };
}

export interface ContentResult {
  content: Buffer;
  ink: Ink;
  usesFill: boolean;
  usesStroke: boolean;
}

const worst = (a: Ink, b: Ink): Ink => (a === null || b === null ? null : Math.max(a, b));

interface Paint {
  /** null: set by whoever draws this form; its space is not known here. */
  space: Space | null;
  ink: Ink;
}

interface State {
  fill: Paint;
  stroke: Paint;
  /** Text rendering mode. */
  tr: number;
}

/** Operators that carry no colour and pass through untouched. */
const PLAIN = new Set(
  'w J j M d i cm m l c v y h re n W W* BT ET Tc Tw Tz TL Ts Td TD Tm T*'.split(' '),
);
const FILLS = new Set(['f', 'F', 'f*']);
const STROKES = new Set(['S', 's']);
const BOTH = new Set(['B', 'B*', 'b', 'b*']);
const SHOWS = new Set(['Tj', 'TJ', "'", '"']);

const GRAY: Space = { kind: 'gray' };
const CMYK: Space = { kind: 'cmyk' };

/** C M Y K as written into the file; a trace under 0.05 % is no ink. */
const cmykText = (c: Cmyk): string => c.map((v) => (v < 0.0005 ? '0' : fmtNum(v, 4))).join(' ');

const sameNumber = (a: string, b: string): boolean => a === b || Number(a) === Number(b);

export interface ContentOptions {
  /** A page starts with black in DeviceGray; a form with its caller's. */
  inherits: boolean;
  /** A Type 3 glyph may use d0 / d1. */
  glyph?: boolean;
}

export function convertContent(src: Buffer, res: Resources, rgb: Space, opts: ContentOptions): ContentResult {
  const start: Paint = opts.inherits ? { space: null, ink: 0 } : { space: GRAY, ink: 100 };
  let st: State = { fill: start, stroke: start, tr: 0 };
  const stack: State[] = [];
  let ink: Ink = 0;
  let usesFill = false;
  let usesStroke = false;

  const out: Buffer[] = [];
  let copied = 0;
  const replace = (from: number, to: number, text: string): void => {
    if (from > copied) out.push(src.subarray(copied, from));
    if (text) out.push(Buffer.from(text, 'latin1'));
    copied = to;
  };

  const paintFill = (): void => {
    if (st.fill.space === null) usesFill = true;
    ink = worst(ink, st.fill.ink);
  };
  const paintStroke = (): void => {
    if (st.stroke.space === null) usesStroke = true;
    ink = worst(ink, st.stroke.ink);
  };

  /** Marked content open here: whether its operators were kept. */
  const marks: boolean[] = [];

  // Operands of the operator being read, as positions in src.
  let n = 0;
  const from: number[] = [];
  const to: number[] = [];
  const text = (i: number): string => src.toString('latin1', from[i], to[i]);
  const nameAt = (i: number, op: string): string => {
    const t = i >= 0 ? text(i) : '';
    if (t[0] !== '/') throw new PressUnsupported(`"${op}" on it has no name to go with it`);
    return unescapeName(t.slice(1));
  };
  const objectAt = (i: number): Obj => new Lexer(src.subarray(from[i], to[i])).object();

  /** `count` operands ending at the operator, as numbers and their text. */
  const operands = (count: number, op: string): string[] => {
    if (n < count) throw new PressUnsupported(`"${op}" on it has too few numbers`);
    const t: string[] = [];
    for (let i = n - count; i < n; i += 1) {
      const s = text(i);
      if (Number.isNaN(pdfNumber(s))) throw new PressUnsupported(`"${op}" on it is given something that is not a number`);
      t.push(s);
    }
    return t;
  };

  /** Colours repeat from line to line; most conversions are asked again. */
  const seen = new Map<string, { text: string; ink: number }>();

  /** Set a colour in `space` from its component texts. */
  const colour = (space: Space, t: string[], stroke: boolean, at: number, end: number, rewrite: boolean): void => {
    let paint: Paint;
    if (space.kind === 'gray') {
      if (rewrite) replace(at, end, `${t[0]} ${stroke ? 'G' : 'g'}`);
      paint = { space, ink: (1 - Math.min(1, Math.max(0, Number(t[0])))) * 100 };
    } else if (space.kind === 'cmyk') {
      if (rewrite) replace(at, end, `${t.join(' ')} ${stroke ? 'K' : 'k'}`);
      paint = { space, ink: t.reduce((s, v) => s + Math.min(1, Math.max(0, Number(v))), 0) * 100 };
    } else if (space.kind === 'rgb') {
      if (sameNumber(t[0], t[1]) && sameNumber(t[1], t[2])) {
        // Black and grey stay on the black plate alone, as
        // neutralRgbToGray does for Ghostscript (src/jobs/pdfpress.ts).
        replace(at, end, `${t[0]} ${stroke ? 'G' : 'g'}`);
        paint = { space, ink: (1 - Math.min(1, Math.max(0, Number(t[0])))) * 100 };
      } else {
        const key = `${space === rgb ? '' : '*'}${t.join(' ')}`;
        let hit = space === rgb ? seen.get(key) : undefined;
        if (!hit) {
          const c = space.convert(Number(t[0]), Number(t[1]), Number(t[2]));
          hit = { text: cmykText(c), ink: (c[0] + c[1] + c[2] + c[3]) * 100 };
          if (space === rgb) seen.set(key, hit);
        }
        replace(at, end, `${hit.text} ${stroke ? 'K' : 'k'}`);
        paint = { space, ink: hit.ink };
      }
    } else throw new PressUnsupported('a pattern colour on it is given as numbers');
    if (stroke) st = { ...st, stroke: paint };
    else st = { ...st, fill: paint };
  };

  const b = src;
  const len = b.length;
  let i = 0;
  while (i < len) {
    const c = b[i];
    const cls = CLASS[c];
    if (cls === 1) {
      i += 1;
      continue;
    }
    if (c === 0x25) {
      while (i < len && b[i] !== 0x0a && b[i] !== 0x0d) i += 1;
      continue;
    }
    const at = i;
    if (cls === 2) {
      i = operandEnd(b, at);
      from[n] = at;
      to[n] = i;
      n += 1;
      continue;
    }
    while (i < len && CLASS[b[i]] === 0) i += 1;
    // Numbers start with a digit, a sign or a point; operators never do.
    if ((c >= 0x30 && c <= 0x39) || c === 0x2d || c === 0x2e || c === 0x2b) {
      from[n] = at;
      to[n] = i;
      n += 1;
      continue;
    }
    const op = b.toString('latin1', at, i);
    if (op === 'true' || op === 'false' || op === 'null') {
      from[n] = at;
      to[n] = i;
      n += 1;
      continue;
    }
    const first = n ? from[0] : at;
    const argsFrom = (count: number): number => from[n - count];

    if (SHOWS.has(op)) {
      const mode = st.tr & 3;
      if (mode === 0 || mode === 2) paintFill();
      if (mode === 1 || mode === 2) paintStroke();
    } else if (PLAIN.has(op)) {
      // nothing to do: the bytes stand
    } else if (op === 'q') stack.push(st);
    else if (op === 'Q') st = stack.pop() ?? st;
    else if (FILLS.has(op)) paintFill();
    else if (STROKES.has(op)) paintStroke();
    else if (BOTH.has(op)) {
      paintFill();
      paintStroke();
    } else {
      switch (op) {
        case 'rg':
        case 'RG':
          colour(rgb, operands(3, op), op === 'RG', argsFrom(3), i, true);
          break;
        case 'g':
        case 'G':
          colour(GRAY, operands(1, op), op === 'G', argsFrom(1), i, false);
          break;
        case 'k':
        case 'K':
          colour(CMYK, operands(4, op), op === 'K', argsFrom(4), i, false);
          break;
        case 'cs':
        case 'CS': {
          // The space is folded into the colour operators that follow; on
          // its own it selects the space's first colour (§8.6.3), black.
          const space = res.space(nameAt(n - 1, op));
          const stroke = op === 'CS';
          if (space.kind === 'pattern') {
            const paint: Paint = { space, ink: 0 };
            st = stroke ? { ...st, stroke: paint } : { ...st, fill: paint };
          } else colour(space, space.kind === 'cmyk' ? ['0', '0', '0', '1'] : space.kind === 'rgb' ? ['0', '0', '0'] : ['0'], stroke, argsFrom(1), i, true);
          break;
        }
        case 'sc':
        case 'scn':
        case 'SC':
        case 'SCN': {
          const stroke = op[0] === 'S';
          const space = (stroke ? st.stroke : st.fill).space;
          if (!space) throw new PressUnsupported('a drawing on it sets a colour in a space it does not name');
          if (space.kind === 'pattern') {
            if (n !== 1) throw new PressUnsupported('an uncoloured pattern on it takes its colour from the page');
            const paint: Paint = { space, ink: res.pattern(nameAt(0, op)).ink };
            st = stroke ? { ...st, stroke: paint } : { ...st, fill: paint };
          } else {
            const count = space.kind === 'gray' ? 1 : space.kind === 'rgb' ? 3 : 4;
            colour(space, operands(count, op), stroke, argsFrom(count), i, true);
          }
          break;
        }
        case 'gs':
          if (!res.extGState(nameAt(n - 1, op))) replace(first, i, '');
          break;
        case 'Tr':
          st = { ...st, tr: Number(operands(1, op)[0]) };
          break;
        case 'Tf':
          if (n < 2) throw new PressUnsupported('"Tf" on it names no font');
          ink = worst(ink, res.font(nameAt(n - 2, op)).ink);
          break;
        case 'Do': {
          const use = res.xobject(nameAt(n - 1, op));
          ink = worst(ink, use.ink);
          if (use.kind === 'mask' || use.usesFill) paintFill();
          if (use.usesStroke) paintStroke();
          break;
        }
        case 'sh':
          ink = worst(ink, res.shading(nameAt(n - 1, op)).ink);
          break;
        case 'BI': {
          const image = readInlineImage(b, i);
          i = image.end;
          const { name, use } = res.inlineImage(image.stream);
          ink = worst(ink, use.ink);
          if (use.kind === 'mask') paintFill();
          replace(first, i, `/${name} Do`);
          break;
        }
        case 'BMC':
        case 'BDC': {
          // The structure tree is not carried into the press file, so the
          // marks that point into it go too. /ActualText stays: it is what
          // a reader copies out for a glyph the font cannot spell.
          let keep = '';
          if (op === 'BDC') {
            if (n < 2) throw new PressUnsupported('marked content on it is damaged');
            if (nameAt(n - 2, op) === 'OC') throw new PressUnsupported('it has layers that can be switched on and off');
            if (b[from[n - 1]] === 0x3c) {
              const d = objectAt(n - 1);
              const actual = isDict(d) ? d.get('ActualText') : undefined;
              if (actual instanceof PdfString) keep = `/Span<</ActualText<${actual.bytes.toString('hex')}>>>BDC`;
            }
          }
          marks.push(keep !== '');
          replace(first, i, keep);
          break;
        }
        case 'EMC':
          if (!marks.pop()) replace(first, i, '');
          break;
        case 'MP':
        case 'DP':
          replace(first, i, '');
          break;
        case 'ri':
          if (nameAt(n - 1, op) !== 'RelativeColorimetric') throw new PressUnsupported('it asks for another rendering intent');
          break;
        case 'd0':
        case 'd1':
          if (!opts.glyph) throw new PressUnsupported(`it uses "${op}" outside a glyph`);
          break;
        default:
          throw new PressUnsupported(`it uses the operator "${op.slice(0, 12)}", which Beuk's writer does not know`);
      }
    }
    n = 0;
  }
  if (n) throw new PressUnsupported('its drawing instructions end in the middle of one');
  if (marks.some((kept) => kept)) throw new PressUnsupported('marked content on it is never closed');
  if (copied === 0) return { content: src, ink, usesFill, usesStroke };
  replace(len, len, '');
  return { content: Buffer.concat(out), ink, usesFill, usesStroke };
}

/** The end of the operand that starts with a delimiter at `at`. */
function operandEnd(b: Buffer, at: number): number {
  const c = b[at];
  if (c === 0x2f) {
    let i = at + 1;
    while (i < b.length && CLASS[b[i]] === 0) i += 1;
    return i;
  }
  if (c === 0x28) return literalEnd(b, at);
  if (c === 0x3c && b[at + 1] !== 0x3c) {
    const end = b.indexOf(0x3e, at);
    if (end === -1) throw new PressUnsupported('a text string on it never ends');
    // Only hex digits and white-space may stand in there (§7.3.4.3).
    for (let i = at + 1; i < end; i += 1) if (hexVal(b[i]) < 0 && CLASS[b[i]] !== 1) throw new PressUnsupported('a text string on it is damaged');
    return end + 1;
  }
  if (c === 0x3c || c === 0x5b) {
    const open = c;
    let i = at + (open === 0x3c ? 2 : 1);
    while (i < b.length) {
      const x = b[i];
      if (CLASS[x] === 0 || CLASS[x] === 1) {
        i += 1;
        continue;
      }
      if (open === 0x5b && x === 0x5d) return i + 1;
      if (open === 0x3c && x === 0x3e && b[i + 1] === 0x3e) return i + 2;
      if (x === 0x25) {
        while (i < b.length && b[i] !== 0x0a && b[i] !== 0x0d) i += 1;
        continue;
      }
      i = operandEnd(b, i);
    }
    throw new PressUnsupported('its drawing instructions are cut short');
  }
  throw new PressUnsupported('its drawing instructions are damaged');
}

/** Inline picture dictionaries use short keys and names (§8.9.7). */
const SHORT_KEYS: Record<string, string> = {
  BPC: 'BitsPerComponent', CS: 'ColorSpace', D: 'Decode', DP: 'DecodeParms', F: 'Filter', H: 'Height', IM: 'ImageMask', I: 'Interpolate', W: 'Width',
};
const SHORT_NAMES: Record<string, string> = {
  G: 'DeviceGray', RGB: 'DeviceRGB', CMYK: 'DeviceCMYK', I: 'Indexed', AHx: 'ASCIIHexDecode', A85: 'ASCII85Decode', LZW: 'LZWDecode', Fl: 'FlateDecode', RL: 'RunLengthDecode', CCF: 'CCITTFaxDecode', DCT: 'DCTDecode',
};

/** `BI … ID … EI`, from just after BI, as an ordinary picture object. */
function readInlineImage(b: Buffer, at: number): { stream: Stream; end: number } {
  const lx = new Lexer(b, at);
  const dict: Dict = new Map([['Subtype', Name.of('Image')]] as [string, Obj][]);
  const long = (o: Obj): Obj => (o instanceof Name && SHORT_NAMES[o.v] ? Name.of(SHORT_NAMES[o.v]) : Array.isArray(o) ? o.map(long) : o);
  for (;;) {
    lx.skip();
    if (b[lx.pos] === 0x49 && b[lx.pos + 1] === 0x44 && CLASS[b[lx.pos + 2]] === 1) break;
    const key = lx.object();
    if (!(key instanceof Name)) throw new PressUnsupported('a picture on it is damaged');
    const k = SHORT_KEYS[key.v] ?? key.v;
    const v = lx.object();
    dict.set(k, k === 'ColorSpace' || k === 'Filter' ? long(v) : v);
  }
  const data = lx.pos + 3;
  let end = data;
  const num = (k: string): number => {
    const v = dict.get(k);
    return typeof v === 'number' ? v : 0;
  };
  if (!dict.has('Filter')) {
    // Unfiltered data has a known length, so nothing has to be searched for.
    const cs = dict.get('ColorSpace');
    const comps = dict.get('ImageMask') === true || Array.isArray(cs) ? 1 : cs instanceof Name ? ({ DeviceGray: 1, DeviceRGB: 3, DeviceCMYK: 4 }[cs.v] ?? 0) : 0;
    if (!comps) throw new PressUnsupported('a picture on it is in a colour space it names elsewhere');
    const bits = dict.get('ImageMask') === true ? 1 : num('BitsPerComponent');
    end = data + Math.ceil((num('Width') * comps * bits) / 8) * num('Height');
  } else {
    for (;;) {
      end = b.indexOf('EI', end, 'latin1');
      if (end === -1) throw new PressUnsupported('a picture on it never ends');
      if (CLASS[b[end - 1]] === 1 && (end + 2 >= b.length || CLASS[b[end + 2]] === 1)) break;
      end += 1;
    }
  }
  const ei = new Lexer(b, end);
  ei.skip();
  if (b.toString('latin1', ei.pos, ei.pos + 2) !== 'EI') throw new PressUnsupported('a picture on it does not end where it should');
  return { stream: new Stream(dict, b.subarray(data, end)), end: ei.pos + 2 };
}
