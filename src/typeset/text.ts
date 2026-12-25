/* From a paragraph's text to the places it may break: words, dashes, soft hyphens, divided words, and the widths
   between them. Pure: the host (a browser, a test) says how wide a piece of text is. */
import type { TypesetOptions } from './config.js';
import type { Hyphenator } from './hyphenate.js';
import type { Break } from './lines.js';

/** A stretch of the paragraph in one style. */
export interface Run {
  kind: 'text' | 'box' | 'break' | 'chance';
  /** text: the characters as the document holds them (spaces not yet collapsed); others: ''. */
  text: string;
  /** The host's name for the style: what it is given back to measure text in it. */
  style: number;
  /** box: an inline picture or block that stands in the line as one unbreakable piece. */
  width?: number;
  /** Its letters may open and close with the line's (false for type with letter spacing of its own). */
  flexible: boolean;
  /** Divides words here, or null (no patterns, or the stylesheet says not to). */
  hyphenate: Hyphenator | null;
  /** The character the style ends a divided word with. */
  hyphenChar?: string;
}

export interface Prepared {
  breaks: Break[];
  /** For each break, the character (over all runs' texts joined, a box, break or chance counting one) that starts the next line. */
  at: number[];
}

export type Measure = (style: number, text: string) => number;

/* How much of each character stands outside the measure at the end and at the start of a line (hang: 1) — the small,
   light marks, whose edge the eye reads as a dent. */
const HANG_END: Record<string, number> = {
  '-': 0.5, '‐': 0.55, '‑': 0.5, ',': 0.55, '.': 0.55, ';': 0.3, ':': 0.3, '!': 0.1, '?': 0.08, '’': 0.4, '”': 0.35, "'": 0.4, '"': 0.35, '»': 0.2, '“': 0.35, '‘': 0.4, '›': 0.2, '–': 0.15, '،': 0.5, '؛': 0.3, '۔': 0.5, '।': 0.2, '—': 0.08, '…': 0.1,
};
const HANG_START: Record<string, number> = { '‘': 0.35, '“': 0.35, "'": 0.35, '"': 0.35, '«': 0.2, '„': 0.35, '‚': 0.35, '»': 0.2, '‹': 0.2, '—': 0.05 };

const CLOSING = /[।॥᱾᱿꯫۔؟،؛!?:;»”’)\]…]/;
const SPACE = /[ \t\n\r\f]/;
const LETTER = /\p{L}/u;
const SHY = '\u00ad';
const NBSP = '\u00a0';

/* What dividing costs, squared by the line breaker. `last` (a short name, a long part of a compound) and `stub` (two
 * letters over) cost what a line of nearly twice its natural spaces does, and are not even tried before one is over that
 * (TIER, composeSparing). */
export const PENALTY = { hyphen: 50, shortStub: 85, capital: 120, soft: 40, dash: 10, compound: 40, enDash: 30, slash: 60, ellipsis: 60, strandedMark: 2000, last: 650, stub: 500, akshara: 125 };
/** How badly a line must need it before a break is tried: any line, one over 1.5 times its natural spaces (names, and
 *  a single akshara of an Indic word on either side), one over twice them (what no publisher likes to see). */
export const TIER = (penalty: number): number => (penalty === PENALTY.last || penalty === PENALTY.stub ? 2 : penalty === PENALTY.capital || penalty === PENALTY.akshara ? 1 : 0);

const INDIC = /[\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Gurmukhi}\p{Script=Gujarati}\p{Script=Oriya}\p{Script=Tamil}\p{Script=Telugu}\p{Script=Kannada}\p{Script=Malayalam}\p{Script=Sinhala}]/u;
/** The written syllables of an Indic word: a consonant or vowel with all its signs, consonants joined by a virama as one
 *  (Tamil's pulli joins none). Counted in characters, a single one passes for three or four. */
function aksharas(w: string): number {
  let n = 0, joins = false;
  for (const c of w) {
    if (/[\p{M}\u200c\u200d]/u.test(c)) { joins = /[\u094d\u09cd\u0a4d\u0acd\u0b4d\u0c4d\u0ccd\u0d4d\u0dca]/.test(c) || (joins && c === '\u200d'); continue; }
    if (!joins) n += 1;
    joins = false;
  }
  return n;
}

/* Months, days, eras, time zones: a number after one is a date or an offset, and "UTC-" at a line's end loses its minus. */
const DATED = new Set(('JAN FEB MAR APR MAY JUN JUL AUG SEP SEPT OCT NOV DEC JANUARY FEBRUARY MARCH APRIL JUNE JULY AUGUST SEPTEMBER OCTOBER NOVEMBER DECEMBER'
  + ' JANUAR FEBRUAR MRZ MAI JUNI JULI OKT OKTOBER DEZ DEZEMBER JANV JANVIER FEV FEVR FEVRIER MARS AVR AVRIL JUIN JUIL JUILLET AOUT SEPTEMBRE OCTOBRE NOVEMBRE DECEMBRE'
  + ' ENE ENERO FEBRERO MARZO ABR ABRIL MAYO JUNIO JULIO AGO AGOSTO SEPTIEMBRE OCTUBRE NOVIEMBRE DIC DICIEMBRE JANEIRO FEVEREIRO MARCO MAIO JUNHO JULHO SET SETEMBRO OUT OUTUBRO NOVEMBRO DEZEMBRO'
  + ' GEN GENNAIO FEBBRAIO APRILE MAG MAGGIO GIU GIUGNO LUG LUGLIO SETTEMBRE OTT OTTOBRE DICEMBRE JANUARI FEBRUARI MRT MAART MEI AUGUSTUS DES DESEMBER MAJ'
  + ' MON TUE TUES WED THU THUR THURS FRI SAT SUN AD BC CE BCE AM PM'
  + ' UTC GMT UT TZ EST EDT ET CST CDT CT MST MDT MT PST PDT PT AKST AKDT HST AST ADT NST NDT BRT ART CLT WET WEST BST IST CET CEST EET EEST MSK TRT PKT NPT BDT ICT WIB SGT HKT JST KST AWST ACST ACDT AEST AEDT NZST NZDT SAST EAT WAT CAT').split(' '));
/** Whether a word, the signs around it apart, is a code such as "VIE-04" or "VIE-04-TLX-191", which may go on in the next
 *  line after its hyphen. Said by what a code is, so that whatever else holds a hyphen and digits stays whole (dates,
 *  ranges, sizes, offsets, addresses, numbers in any script): Latin capitals and digits alone; every part all letters or
 *  all digits, two at least; letters first, never two numbers in a row; no part a month, a time zone or a year. In two
 *  parts the number starts with a nought, or "USD-50" and "TEMP-196" would lose a minus. */
export function isCode(word: string): boolean {
  const m = /^[(["'“‘«„‚¿¡]*([A-Z]{2,}(?:[-‐](?:[A-Z]{2,}|\d{2,}))+)[)\]"'”’».,;:!?।]*$/.exec(word);
  if (!m) return false;
  const parts = m[1].split(/[-‐]/), number = (p: string) => /^\d/.test(p);
  if (!parts.some(number) || parts.some((p, k) => (number(p) ? (k > 0 && number(parts[k - 1])) || /^(?:1\d|20)\d\d$/.test(p) : DATED.has(p)))) return false;
  return parts.length > 2 || parts[1].startsWith('0');
}

/** Break places inside one word: [characters before it, adds a hyphen, penalty]. */
export function wordBreaks(word: string, o: TypesetOptions, hyphenatorAt: (i: number) => Hyphenator | null): Array<[number, boolean, number]> {
  const found = new Map<number, [number, boolean, number]>();
  const put = (at: number, hyphen: boolean, penalty: number) => {
    if (at <= 0 || at >= word.length) return;
    const had = found.get(at);
    if (!had || penalty < had[2]) found.set(at, [at, hyphen, penalty]);
  };
  const next = (i: number) => word[i] ?? '';
  const opens = (c: string) => LETTER.test(c) || /[\p{N}“‘«"'(\[¿¡]/u.test(c);
  let softened = false;
  const code = isCode(word);
  for (let i = 0; i < word.length; i++) {
    const c = word[i];
    if (c === SHY) { put(i + 1, true, PENALTY.soft); softened = true; continue; }
    if (c === '—' || c === '―') { if (next(i + 1) !== c && opens(next(i + 1)) && i > 0) put(i + 1, false, PENALTY.dash); continue; }
    if (c === '–') { if (LETTER.test(next(i + 1)) && i > 0) put(i + 1, false, PENALTY.enDash); continue; }
    if (c === '-' || c === '‐') {
      // (a letter with the signs written on it is one: माता-पिता)
      const before = word.slice(0, i), after = word.slice(i + 1);
      if (/\p{L}[\p{M}\u200c\u200d]*$/u.test(before) && /^\p{L}[\p{M}\u200c\u200d]*\p{L}/u.test(after)) put(i + 1, false, PENALTY.compound);
      else if (code) put(i + 1, false, PENALTY.last);
      else if (word[i - 1] === '-' && next(i + 1) !== '-' && opens(next(i + 1))) put(i + 1, false, PENALTY.dash); // "word--word"
      continue;
    }
    if (c === '/') { if (i > 0 && LETTER.test(next(i + 1))) put(i + 1, false, PENALTY.slash); continue; }
    if (c === '…') { if (i > 0 && LETTER.test(next(i + 1))) put(i + 1, false, PENALTY.ellipsis); continue; }
  }
  // a word with soft hyphens is divided only there: the writer chose. One with a hyphen is divided at it; and, like a
  // short name or an ending of two letters, elsewhere only to save a line nothing else can
  if (o.hyphens.on && !softened && !/[_@/\\]|\d/.test(word)) {
    const joined = /[-‐‑]/.test(word);
    for (const m of word.matchAll(/\p{L}[\p{L}\p{M}\u200c\u200d]*/gu)) {
      const w = m[0];
      const h = hyphenatorAt(m.index);
      if (!h || w.length < o.hyphens.minWord || (joined && (!o.hyphens.strained || w.length < 7))) continue;
      const capital = w[0] !== w[0].toLowerCase();
      if (w.slice(1) !== w.slice(1).toLowerCase()) continue; // all capitals, McDonald
      const name = capital && !h.capitals, brief = name && w.length < o.hyphens.minCapital;
      if (brief && (!o.hyphens.strained || w.length < Math.min(6, o.hyphens.minCapital))) continue;
      const stub = INDIC.test(w) ? (q: number) => aksharas(w.slice(0, q)) < 2 || aksharas(w.slice(q)) < 2 : () => false;
      for (const q of h(w)) put(m.index + q, true, joined || brief ? PENALTY.last : stub(q) ? PENALTY.akshara : name ? PENALTY.capital : q < 3 || w.length - q < 3 ? PENALTY.shortStub : PENALTY.hyphen);
      if (o.hyphens.strained && !joined && !name && w.length > 5) for (const q of h.stubs?.(w) ?? []) put(m.index + q, true, PENALTY.stub);
    }
  }
  return [...found.values()].sort((x, y) => x[0] - y[0]);
}

/** The paragraph's breaks. Spaces collapse as CSS collapses them (white-space: normal). */
export function prepare(runs: Run[], o: TypesetOptions, measure: Measure): Prepared {
  // every character, with the run it is in
  const chars: string[] = [];
  const runOf: number[] = [];
  const startOf: number[] = [];
  runs.forEach((r, k) => {
    startOf.push(chars.length);
    if (r.kind === 'text') for (let i = 0; i < r.text.length; i++) { chars.push(r.text[i]); runOf.push(k); }
    else { chars.push(''); runOf.push(k); }
  });
  const total = chars.length;
  const zero = { spacesEnd: 0, spacesNext: 0, lettersEnd: 0, lettersNext: 0, hangEnd: 0, hangStart: 0 };
  const breaks: Break[] = [{ end: 0, next: 0, ...zero, penalty: 0, hyphen: false, forced: false }];
  const at: number[] = [0];
  let x = 0, spaces = 0, letters = 0;
  const isSpace = (i: number) => runs[runOf[i]].kind === 'text' && SPACE.test(chars[i]);
  const skip = (i: number) => { while (i < total && isSpace(i)) i += 1; return i; };
  /** Width, spaces and flexible letters of characters [a, b), which hold no collapsible space. */
  const span = (a: number, b: number): [number, number, number] => {
    let w = 0, s = 0, l = 0;
    for (let i = a; i < b;) {
      const k = runOf[i], r = runs[k];
      if (r.kind !== 'text') { w += r.kind === 'box' ? r.width ?? 0 : 0; i += 1; continue; }
      const e = Math.min(b, startOf[k] + r.text.length);
      const t = r.text.slice(i - startOf[k], e - startOf[k]);
      w += measure(r.style, t);
      for (const c of t) { if (c === NBSP) s += 1; if (r.flexible && c !== SHY) l += 1; }
      i = e;
    }
    return [w, s, l];
  };
  const hangOf = (i: number, table: Record<string, number>) => {
    const c = chars[i], share = c && Object.hasOwn(table, c) ? table[c] : 0;
    return share ? share * o.hang * measure(runs[runOf[i]].style, c) : 0;
  };
  let i = skip(0);
  at[0] = 0;
  while (i < total) {
    // one word: up to a space or an explicit line break
    let e = i;
    while (e < total && !isSpace(e) && runs[runOf[e]].kind !== 'break') e += 1;
    if (e > i) {
      const cuts: Array<[number, boolean, number]> = [];
      let text = '';
      for (let k = i; k < e; k++) text += chars[k] || '\ufffc';
      const inner = wordBreaks(text, o, (q) => runs[runOf[i + q]].hyphenate);
      const chances = new Set<number>();
      for (let k = i; k < e; k++) if (runs[runOf[k]].kind === 'chance' && k > i && k + 1 < e) chances.add(k + 1 - i);
      for (const c of inner) if (!chances.has(c[0])) cuts.push(c);
      for (const q of chances) cuts.push([q, false, 0]);
      cuts.sort((p, q) => p[0] - q[0]);
      const [ww, ws, wl] = span(i, e);
      for (const [q, hyphen, penalty] of cuts) {
        const [aw, as, al] = span(i, i + q);
        const [bw, bs, bl] = span(i + q, e);
        const r = runs[runOf[i + q - 1]];
        const hy = r.hyphenChar ?? '‐';
        const hw = hyphen ? measure(r.style, hy) : 0;
        breaks.push({
          end: x + aw + hw, next: x + ww - bw,
          spacesEnd: spaces + as, spacesNext: spaces + ws - bs,
          lettersEnd: letters + al + (hyphen && r.flexible ? 1 : 0), lettersNext: letters + wl - bl,
          penalty, tier: TIER(penalty), hyphen, forced: false,
          hangEnd: hyphen ? (HANG_END[hy] ?? 0) * o.hang * hw : hangOf(i + q - 1, HANG_END), hangStart: hangOf(i + q, HANG_START),
          ...(hyphen ? { mark: hy } : /[-‐]/.test(chars[i + q - 1]) ? { dash: true } : {}),
        });
        at.push(i + q);
      }
      x += ww; spaces += ws; letters += wl;
    }
    const lastChar = e - 1;
    let n = skip(e);
    const forced = n < total && runs[runOf[n]].kind === 'break';
    const b: Break = {
      end: x, next: x, spacesEnd: spaces, spacesNext: spaces, lettersEnd: letters, lettersNext: letters,
      penalty: 0, hyphen: false, forced: forced || n >= total, hangEnd: e > i ? hangOf(lastChar, HANG_END) : 0, hangStart: 0,
    };
    if (forced) n = skip(n + 1);
    else if (n > e && n < total) {
      const r = runs[runOf[e]];
      x += measure(r.style, ' '); spaces += 1; if (r.flexible) letters += 1;
      b.next = x; b.spacesNext = spaces; b.lettersNext = letters;
    }
    if (n < total) b.hangStart = hangOf(n, HANG_START);
    // a danda, or a French point or mark set off by a plain space, never starts a line
    if (!b.forced && n < total && CLOSING.test(chars[n])) {
      let k = n;
      while (k < total && !isSpace(k) && CLOSING.test(chars[k])) k += 1;
      if (k >= total || isSpace(k)) b.penalty = PENALTY.strandedMark;
    }
    // a <br> as the very last thing adds no empty line
    if (n >= total) b.forced = true;
    breaks.push(b);
    at.push(n);
    i = n;
  }
  return { breaks, at };
}

/** Scripts whose letters join or stack: lines break at their spaces, and only the spaces give (letter spacing would tear
 *  a word apart). Hebrew's letters stand free, but not with their points written in. */
const JOINED = /[\u0591-\u05c7\p{Script=Arabic}\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Gurmukhi}\p{Script=Gujarati}\p{Script=Oriya}\p{Script=Tamil}\p{Script=Telugu}\p{Script=Kannada}\p{Script=Malayalam}\p{Script=Sinhala}\p{Script=Meetei_Mayek}]/u;
export const joinedScript = (text: string): boolean => JOINED.test(text);

/** The script of a text's letters, when it is one this engine does not set yet (null: it can set it): those that are
 *  written without spaces between words need rules of their own. */
export function foreignScript(text: string): string | null {
  const m = /[\p{L}\p{M}]/u.test(text) ? /(?![\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Gurmukhi}\p{Script=Gujarati}\p{Script=Oriya}\p{Script=Tamil}\p{Script=Telugu}\p{Script=Kannada}\p{Script=Malayalam}\p{Script=Sinhala}\p{Script=Ol_Chiki}\p{Script=Meetei_Mayek}\p{Script=Common}\p{Script=Inherited}])\p{L}/u.exec(text) : null;
  if (!m) return null;
  const names = ['Thai', 'Han', 'Hiragana', 'Katakana', 'Hangul', 'Armenian', 'Georgian', 'Ethiopic', 'Khmer', 'Lao', 'Myanmar', 'Tibetan'];
  for (const n of names) if (new RegExp('\\p{Script=' + n + '}', 'u').test(m[0])) return n;
  return 'other';
}

/** Where a word too long for any line may go on in the next: [characters before it, a hyphen is shown]. Never fewer than
 *  three letters on either side. An address is divided at its own signs, without a hyphen, which would read as part of
 *  it; a word where its language divides it. `wide(a, b)`: whether that piece still has no line to stand on, and then it
 *  is divided between any two letters. */
export function longWordBreaks(word: string, h: Hyphenator | null, o: TypesetOptions, wide: (a: number, b: number) => boolean): Array<[number, boolean]> {
  const inside = (q: number) => q >= 3 && word.length - q >= 3;
  const address = /:\/\/|[/@_\\]|\p{N}/u.test(word);
  const out = new Map<number, boolean>();
  if (address) {
    for (const m of word.matchAll(/[/\\:&=@]+(?=[^/\\:&=@])/g)) if (inside(m.index + m[0].length)) out.set(m.index + m[0].length, false);
    for (const m of word.matchAll(/[^/\\:&=@.?#_~%+,-](?=[.?#_~%+,-])/g)) if (inside(m.index + 1)) out.set(m.index + 1, false);
  } else {
    const how = { ...o, hyphens: { ...o.hyphens, on: true, minCapital: 5, strained: false } };
    for (const [q, hyphen] of wordBreaks(word, how, () => h)) if (inside(q)) out.set(q, hyphen);
  }
  const joined = joinedScript(word), stops = [0, ...[...out.keys()].sort((a, b) => a - b), word.length];
  let letters: number[] | null = null;
  for (let k = 0; k + 1 < stops.length; k++) {
    const a = stops[k], b = stops[k + 1];
    if (!wide(a, b)) continue;
    // (Ol Chiki's signs are letters to Unicode, not marks: each stays with the letter before it. BEUK:nineindic)
    letters ??= [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(word)].map((x) => x.index).filter((q) => !/[\u1c78-\u1c7d]/.test(word[q]));
    let from = a;
    letters.forEach((q, n) => {
      if (q <= a || q >= b || !inside(q)) return;
      // joined letters are cut only where a line is full: each cut could change how they join
      if (joined) { if (!wide(from, letters![n + 1] ?? b)) return; from = q; }
      out.set(q, !address && !joined && /[\p{L}\p{M}]/u.test(word[q - 1]) && LETTER.test(word[q]));
    });
  }
  return [...out].sort((a, b) => a[0] - b[0]);
}
