import { median, mode } from './rows.js';
import type { BookRows, Box, Fault, Fit, FontFact, Measured, Measures, PageRef, PageRows, Refusal, Row, Share, Word } from './types.js';

/**
 * Measures how a book is set from its rows of words. Pure and exact: the same file always gives the same answer.
 *
 * It works out from the book itself what is normal there (the body size, the leading, the margins of left and right
 * pages, the paragraph indent, the depth of a full page), then counts the lines and pages that depart from it. Where a
 * page does not allow a fair reading (a picture on it, a chapter opening or ending), the page is left out of that count
 * rather than guessed at. How each count is defined, and how the numbers were checked: docs/typeset-grader.md.
 */

/** A row of the body or of anything else, seen as a line on its page. */
interface Line {
  y: number;
  x0: number;
  x1: number;
  size: number;
  font: number;
  words: Word[];
  text: string;
  body: boolean;
  note: boolean;
  /** Starts at the left margin / at the paragraph indent / beside a drop cap. */
  flush: boolean;
  first: boolean;
  dropped: boolean;
  /** Ends at the right margin. */
  full: boolean;
  /** Part of a block set in from the margins with a straight right edge of its own. */
  inset: boolean;
  /** Follows the line above at the body's leading. */
  joined: boolean;
}
interface Leaf {
  ref: PageRef;
  /** Leaves with the same margins share a key. */
  key: string;
  /** null: not known to be the left or the right page of a pair. */
  recto: boolean;
  width: number;
  height: number;
  lines: Line[];
  furniture: Line[];
  pictures: Box[];
}

const HYPHEN = /[-\u00ad\u2010\u2011]$/;
const ENDS_SENTENCE = /[.!?:\u2026][\u2019\u201d"')\]\u00bb]*$/;
const OPENS_WITH_MARK = /^[\u2018\u201c\u201e\u201a\u00ab"'(\u2014\u2013-]/;
const FOLIO = /^[\s\d\u2013\u2014\-|.\u00b7\u2022[\]()~*]*$|^[\s\-\u2013\u2014|.]*[ivxlc]+[\s\-\u2013\u2014|.]*$/i;
const LEADERS = /(\.\s?){4,}|\u2026{2,}|_{4,}/;
const NO_SPACE_SCRIPT = /[\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/gu;
const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/gu;

export const share = (count: number, of: number): Share => ({ count, of, share: of ? count / of : 0 });
export function percentile(v: readonly number[], p: number): number {
  if (!v.length) return 0;
  const s = [...v].sort((a, b) => a - b);
  return s[Math.floor(p * (s.length - 1))]!;
}
const cent = (x: number) => Math.round(x * 100) / 100;
const fine = (x: number) => Math.round(x * 1e4) / 1e4 || 0;
const milli = (x: number) => Math.round(x * 1e3) / 1e3 || 0; // finer than a PDF's own letter widths are not
const lettersIn = (r: { words: Word[] }) => r.words.reduce((n, w) => n + w.text.length, 0);
const lineBox = (l: Line): Box => ({ x0: l.x0, x1: l.x1, y0: l.y - 0.78 * l.size, y1: l.y + 0.26 * l.size });
const union = (ls: Line[]): Box => ls.map(lineBox).reduce((a, b) => ({ x0: Math.min(a.x0, b.x0), x1: Math.max(a.x1, b.x1), y0: Math.min(a.y0, b.y0), y1: Math.max(a.y1, b.y1) }));
const spoken = (l: Line) => l.words.map((w) => w.text).join(' ');

/* ------------------------------------------------ is it gradable at all */

function refuse(book: BookRows): { reason: Refusal; detail: string } | null {
  const n = book.pages.length;
  if (!n) return { reason: 'empty', detail: 'the file has no pages' };
  let letters = 0, hidden = 0, turned = 0, covered = 0, pictured = 0, lettered = 0, signs = 0, broken = 0, spaceless = 0;
  for (const p of book.pages) {
    letters += p.letters;
    hidden += p.hidden;
    turned += p.turned;
    if (p.pictures.length) pictured++;
    if (p.pictures.some((b) => (b.x1 - b.x0) * (b.y1 - b.y0) > 0.7 * p.width * p.height)) covered++;
    const before = signs;
    for (const r of p.rows) for (const w of r.words) {
      signs += w.text.length;
      broken += w.text.replace(/[^\ufffd\ue000-\uf8ff\u0000-\u001f]/g, '').length;
      spaceless += (w.text.match(NO_SPACE_SCRIPT) ?? []).length;
    }
    if (signs - before > 40) lettered++;
  }
  if (turned > signs) return { reason: 'vertical', detail: `${turned} of the letters stand on lines that are not level` };
  if (hidden > letters && hidden > 200) return { reason: 'scan', detail: `${hidden} letters are hidden behind page pictures (an OCR layer), ${letters} are printed` };
  if (lettered < Math.max(1, 0.1 * n)) {
    if (covered > 0.5 * n) return { reason: 'scan', detail: `${covered} of ${n} pages are one picture each, with no text` };
    if (pictured > 0.3 * n) return { reason: 'pictures', detail: `${pictured} of ${n} pages hold pictures and only ${lettered} hold text` };
    return { reason: signs ? 'too-little-text' : 'outlines', detail: `${signs} letters on ${n} pages` };
  }
  if (broken > 0.3 * signs) return { reason: 'unreadable', detail: `${broken} of ${signs} characters have no readable letter behind them` };
  if (spaceless > 0.3 * signs) return { reason: 'no-word-spaces', detail: `${spaceless} of ${signs} characters are in scripts written without word spaces` };
  return null;
}

/** Scripts that read from the right are measured in a mirror: the start of a line is then on the left, as in the rest. */
function mirrored(book: BookRows): BookRows {
  let rtl = 0, all = 0;
  for (const p of book.pages) for (const r of p.rows) for (const w of r.words) { all += w.text.length; rtl += (w.text.match(RTL) ?? []).length; }
  if (rtl <= 0.5 * all) return book;
  return {
    fonts: book.fonts,
    pages: book.pages.map((p) => ({
      ...p,
      pictures: p.pictures.map((b) => ({ ...b, x0: p.width - b.x1, x1: p.width - b.x0 })),
      rows: p.rows.map((r) => {
        const ws = [...r.words].reverse();
        return { ...r, big: r.big && { ...r.big, x0: p.width - r.big.x1, x1: p.width - r.big.x0 },
          words: ws.map((w, i) => ({ ...w, x0: p.width - w.x1, x1: p.width - w.x0, lead: i ? ws[i - 1]!.lead : null })) };
      }),
    })),
  };
}

/* ------------------------------------------------ pages, halves, columns */

interface Half extends PageRows { ref: PageRef; col: number }

/** Where a page has nothing for a hand's breadth around its middle, on most pages: two pages on a sheet, or columns. */
function split(pages: PageRows[]): { halves: Half[]; twoUp: boolean; columns: boolean } {
  const whole = () => ({ halves: pages.map((p, i) => ({ ...p, ref: { pdfPage: i + 1, side: null }, col: 0 })), twoUp: false, columns: false });
  const texty = pages.filter((p) => p.rows.length >= 8);
  if (!texty.length) return whole();
  // the emptiest upright strip near the middle. Margins differ between left and right pages, so each page finds its own.
  const gutter = (p: PageRows) => {
    let least = Infinity, best: number[] = [];
    for (let k = 38; k <= 62; k += 0.5) {
      const x = (k / 100) * p.width;
      const hit = p.rows.filter((r) => r.words.some((w) => w.x0 < x + 2 && w.x1 > x - 2)).length;
      if (hit < least) { least = hit; best = [x]; } else if (hit === least) best.push(x);
    }
    return best[best.length >> 1] ?? p.width / 2;
  };
  let open = 0, both = 0;
  for (const p of texty) {
    const mid = gutter(p), half = 2;
    const crossing = p.rows.filter((r) => r.words.some((w) => w.x0 < mid + half && w.x1 > mid - half)).length;
    // the words on both sides must stand well apart there, or a line of short words would look like a gutter
    const facing = p.rows.filter((r) => {
      const l = r.words.filter((w) => w.x1 <= mid), t = r.words.filter((w) => w.x0 >= mid);
      return l.length && t.length && t[0]!.x0 - l[l.length - 1]!.x1 > 1.1 * r.size;
    }).length;
    const lone = p.rows.filter((r) => r.words[r.words.length - 1]!.x1 <= mid || r.words[0]!.x0 >= mid).length;
    if (crossing <= 0.15 * p.rows.length) {
      open++;
      if (facing + lone >= 0.7 * p.rows.length && p.rows.some((r) => r.words[0]!.x0 >= mid) || facing >= 0.5 * p.rows.length) both++;
    }
  }
  if (open < 0.6 * texty.length || both < 0.5 * texty.length) return whole();
  const wide = median(texty.map((p) => p.width / p.height)) > 1.1;
  const halves: Half[] = [];
  pages.forEach((p, i) => {
    const mid = gutter(p);
    for (const side of [0, 1] as const) {
      const rows: Row[] = [];
      for (const r of p.rows) {
        const ws = r.words.filter((w) => (side ? (w.x0 + w.x1) / 2 >= mid : (w.x0 + w.x1) / 2 < mid));
        if (ws.length) rows.push({ ...r, big: r.big && (r.big.x0 >= mid) === !!side ? r.big : null, words: ws.map((w, k) => (k ? w : { ...w, lead: null })) });
      }
      halves.push({ ...p, rows, col: side, pictures: p.pictures.filter((b) => (side ? b.x1 > mid : b.x0 < mid)), ref: { pdfPage: i + 1, side: wide ? (side ? 'right' : 'left') : null } });
    }
  });
  return { halves, twoUp: wide, columns: !wide };
}

/* ------------------------------------------------ the measuring */

/** `onLine` hears every justified line that was measured, with its ratio and letter fit (for audits against another measurer). */
export function measureBook(input: BookRows, onLine?: (at: PageRef, y: number, ratio: number, text: string, fit: Fit) => void): Measured {
  const pages = input.pages.length;
  const no = refuse(input);
  if (no) return { ok: false, ...no, pages };
  const book = mirrored(input);
  const flip = book !== input;
  const { halves, twoUp, columns } = split(book.pages);

  // the body: the size most letters are set in, and the font most of those are in
  const size = mode(halves.flatMap((h) => h.rows.map((r) => [Math.round(r.size * 10) / 10, lettersIn(r)] as const)))!;
  if (size < 4 || size > 40) return { ok: false, reason: 'bitmap-fonts', detail: `the text claims to be ${size} pt`, pages };
  const isBody = (s: number) => Math.abs(s - size) <= Math.max(0.12, 0.045 * size);
  const nameOf = (f: number) => book.fonts[f]?.name ?? '';
  const bodyRows = halves.flatMap((h) => h.rows.filter((r) => isBody(r.size)));
  const isBold = (name: string) => /bold|black|heavy|semib|demi/i.test(name);
  const bodyFont = mode(bodyRows.map((r) => [nameOf(r.font), lettersIn(r)] as const)) ?? '';

  const steps: number[] = [];
  for (const h of halves) {
    const b = h.rows.filter((r) => isBody(r.size));
    for (let i = 1; i < b.length; i++) { const d = b[i]!.y - b[i - 1]!.y; if (d > 0.8 * size && d < 3.5 * size) steps.push(d); }
  }
  // the smallest step that is common: with a space between paragraphs and much dialogue, the wider step can be commoner
  const tally = new Map<number, number>();
  for (const d of steps) { const k = Math.round(d * 5) / 5; tally.set(k, (tally.get(k) ?? 0) + 1); }
  const nearStep = (k: number) => [...tally].reduce((n, [q, c]) => (Math.abs(q - k) <= 0.3 ? n + c : n), 0);
  const most = Math.max(0, ...[...tally.keys()].map(nearStep));
  const rough0 = [...tally.keys()].filter((k) => nearStep(k) >= 0.35 * most).sort((a, b) => a - b)[0];
  const rough = rough0 === undefined ? 1.3 * size : mode(steps.filter((d) => Math.abs(d - rough0) <= 0.7).map((d) => [Math.round(d * 5) / 5, 1] as const))!;
  // the exact leading comes from long unbroken stretches: browsers print each line on a whole pixel, so single steps vary
  const stretches: number[] = [];
  for (const h of halves) {
    const b = h.rows.filter((r) => isBody(r.size));
    for (let i = 0, j = 0; i < b.length; i = j) {
      for (j = i + 1; j < b.length && Math.abs(b[j]!.y - b[j - 1]!.y - rough) < 0.07 * rough; ) j++;
      if (j - i >= 6) stretches.push((b[j - 1]!.y - b[i]!.y) / (j - 1 - i));
    }
  }
  const leading = median(stretches) || rough;
  const next = (a: { y: number }, b: { y: number }) => b.y - a.y > 0.75 * leading && b.y - a.y < 1.12 * leading;

  const leaves: Leaf[] = halves.map((h, i) => ({
    ref: h.ref,
    key: twoUp || columns ? `${h.col}/${columns ? (h.ref.pdfPage % 2) : 0}` : String(i % 2),
    recto: twoUp ? h.col === 1 : i % 2 === 0,
    width: h.width, height: h.height, pictures: h.pictures, furniture: [],
    lines: h.rows.map((r): Line => ({
      y: r.y, x0: r.words[0]!.x0, x1: Math.max(...r.words.map((w) => w.x1)), size: r.size, font: r.font, words: r.words,
      text: r.words.map((w) => w.text).join(''),
      // a whole line in bold, in a book that is not, is a heading even at the body's size
      body: isBody(r.size) && (isBold(bodyFont) || !r.words.every((w) => isBold(nameOf(w.font)))), note: r.size < size && !isBody(r.size),
      flush: false, first: false, dropped: !!r.big, full: false, inset: false, joined: false,
    })),
  }));

  // the text block: the highest and lowest places where running text often starts and ends
  const chains = leaves.map((f) => {
    const b = f.lines.filter((l) => l.body);
    const tops = b.filter((l, i) => b[i + 1] && next(l, b[i + 1]!)), ends = b.filter((l, i) => i > 0 && next(b[i - 1]!, l));
    return { top: tops[0]?.y ?? null, end: ends[ends.length - 1]?.y ?? null };
  });
  const often = (v: (number | null)[], least: number) => {
    const at = new Map<number, number>();
    let n = 0;
    for (const y of v) if (y !== null) { n++; at.set(Math.round(y), (at.get(Math.round(y)) ?? 0) + 1); }
    const near = (y: number) => (at.get(y) ?? 0) + (at.get(y - 1) ?? 0) + (at.get(y + 1) ?? 0);
    return [...at.keys()].filter((y) => near(y) >= Math.max(Math.min(2, n), least * n)).sort((a, b) => a - b);
  };
  const topAt = often(chains.map((c) => c.top), 0.08), endAt = often(chains.map((c) => c.end), 0.04);
  if (!topAt.length || !endAt.length) return { ok: false, reason: 'too-little-text', detail: `no running text found on ${pages} pages`, pages };
  const top = topAt[0]!, foot = endAt[endAt.length - 1]!;

  for (const f of leaves) {
    const keep: Line[] = [];
    f.lines.forEach((l, i) => {
      const above = l.y < top - 0.6 * leading, below = l.y > foot + 0.6 * leading;
      const run = l.body && l.words.length > 3 && ((above && !!f.lines[i + 1]?.body && next(l, f.lines[i + 1]!)) || (below && !!f.lines[i - 1]?.body && next(f.lines[i - 1]!, l)));
      const folio = (i === 0 || i === f.lines.length - 1) && FOLIO.test(l.text) && (i === 0 ? !f.lines[1] || !next(l, f.lines[1]!) : !next(f.lines[i - 1]!, l));
      if (((above || below) && !run) || folio) f.furniture.push(l); else keep.push(l);
    });
    f.lines = keep;
    if (isList(keep)) for (const l of keep) l.body = false;
    keep.forEach((l, i) => { l.joined = i > 0 && l.body && keep[i - 1]!.body && next(keep[i - 1]!, l); });
  }
  if (!twoUp && !columns) orient(leaves);

  // the margins of left and right pages, and the paragraph indent
  const em = size;
  const edges = new Map<string, { l: number; r: number }>();
  const all = leaves.flatMap((f) => f.lines.filter((l) => l.body).map((l) => ({ f, l })));
  if (all.length < 120) return { ok: false, reason: 'too-little-text', detail: `${all.length} lines of running text; at least 120 are needed`, pages };
  keyByMargin(leaves, em);
  for (const key of new Set(leaves.map((f) => f.key))) {
    const mine = all.filter((a) => a.f.key === key).map((a) => a.l);
    if (!mine.length) continue;
    edges.set(key, { l: leftEdge(mine), r: rightEdge(mine) });
  }
  const offs = all.map(({ f, l }) => l.x0 - edges.get(f.key)!.l + (OPENS_WITH_MARK.test(l.text) ? 0.0001 : 0)).filter((d) => d > 0.6 * em && d < 5 * em);
  const indentAt = mode(offs.map((d) => [Math.round(d * 2) / 2, 1] as const));
  const indent = indentAt !== undefined && offs.filter((d) => Math.abs(d - indentAt) <= 1).length >= 0.03 * all.length ? indentAt : null;

  // where each line starts and ends
  for (const f of leaves) {
    const e = edges.get(f.key);
    if (!e) continue;
    // a page whose block stands elsewhere (a cover, a section printed with other margins) is read on its own edges
    const own = ownEdges(f, e, em);
    const caps = f.lines.filter((l) => l.size > 1.6 * size && l.text.length <= 3);
    f.lines.forEach((l) => {
      if (!l.body) return;
      const hang = OPENS_WITH_MARK.test(l.text) ? 0.75 * em : 0.25 * em;
      const at = (x: number) => l.x0 - x > -hang && l.x0 - x < 0.25 * em;
      l.dropped ||= caps.some((c) => l.x0 > c.x0 && l.x0 - c.x1 < 1.5 * em && l.y <= c.y + 0.3 * em && l.y > c.y - c.size);
      l.first = !l.dropped && indent !== null && at(own.l + indent);
      l.flush = l.dropped || (!l.first && at(own.l));
      l.full = l.x1 - own.r > -0.2 * em && l.x1 - own.r < 0.75 * em;
    });
    insets(f.lines, em);
  }

  // justified or ragged: of the lines whose paragraph runs on below them, how many reach the right margin
  let on = 0, reach = 0;
  for (const f of leaves) f.lines.forEach((l, i) => {
    const n = f.lines[i + 1];
    if (l.body && (l.flush || l.first) && n?.joined && n.flush && !n.dropped) { on++; if (l.full) reach++; }
  });
  const known = indent !== null;
  const justified = reach >= (known ? 0.6 : 0.45) * on;
  if (on < 60) return { ok: false, reason: 'not-prose', detail: `${on} lines run on into the next; at least 60 are needed (verse, lists and tables do not run on)`, pages };
  if (!justified) {
    // Ragged prose fills its measure most of the way; verse and lists stop where they like.
    const w = median([...edges.values()].map((e) => e.r - e.l));
    const filled = leaves.flatMap((f) => f.lines.filter((l, i) => l.body && l.flush && f.lines[i + 1]?.joined && f.lines[i + 1]!.flush).map((l) => (l.x1 - l.x0) / w));
    // and verse, wherever its lines end, mostly opens each one with a capital
    let caps = 0, small = 0;
    for (const f of leaves) for (const l of f.lines) if (l.joined && l.flush) { const c = /\p{L}/u.exec(l.text)?.[0]; if (c && c !== c.toLowerCase()) caps++; else if (c && c !== c.toUpperCase()) small++; }
    if (percentile(filled, 0.5) < 0.72 || caps > 2 * small) return { ok: false, reason: 'not-prose', detail: 'the lines end where they like, as verse does', pages };
  }

  const starts = (f: Leaf, i: number) => {
    const l = f.lines[i]!, p = f.lines[i - 1];
    return l.first || (i > 0 && !l.joined) || (i > 0 && justified && !p!.full);
  };
  const ends = (f: Leaf, i: number) => {
    const n = f.lines[i + 1];
    return !n || !n.joined || starts(f, i + 1);
  };

  /* ---- word spaces ---- */
  const lastLines: number[] = [], lastFit: Fit[] = [];
  for (const f of leaves) f.lines.forEach((l, i) => {
    if (!l.body || !(l.flush || l.first) || l.full || nameOf(l.font) !== bodyFont) return;
    if (!justified || ends(f, i)) { const g = spaces(l); if (g.length >= 3) { lastLines.push(median(g) / l.size); lastFit.push(fitOf(l)); } }
  });
  const drawn = mode(book.fonts.filter((x) => x.name === bodyFont && x.space !== null && x.space > 0.1 && x.space < 0.6).map((x) => [Math.round(x.space! * 1000) / 1000, 1] as const));
  if (drawn === undefined && lastLines.length < 5) return { ok: false, reason: 'too-little-text', detail: 'the font holds no word space, and too few last lines show it', pages };
  const natural = drawn ?? Math.round(median(lastLines) * 1000) / 1000;
  const naturalOf = (l: Line) => {
    const own: FontFact | undefined = book.fonts[l.font];
    // an italic line is held to the italic's own space, when the file has it
    return own && own.name !== bodyFont && own.space !== null && own.space > 0.1 && own.space < 0.6 ? own.space : natural;
  };

  // A book set a little open or close throughout is a designer's choice, not a line's: last lines show it. Beyond a hair it
  // is counted all the same, or a setter could squeeze every line and call that usual.
  const usual: Fit = lastFit.length < 5 ? { track: 0, scale: 0 } : {
    track: fine(within(median(lastFit.map((x) => x.track)), 2 * FREE.track)),
    scale: fine(within(median(lastFit.map((x) => x.scale)), FREE.scale)),
  };

  const faults: Fault[] = [];
  const seenBox = (b: Box, f: Leaf): Box => (flip ? { ...b, x0: f.width - b.x1, x1: f.width - b.x0 } : b);
  const tidy = (b: Box): Box => ({ x0: cent(b.x0), y0: cent(b.y0), x1: cent(b.x1), y1: cent(b.y1) });
  const put = (f: Leaf, x: Omit<Fault, 'pdfPage' | 'side'>) => faults.push({ ...f.ref, ...x, box: tidy(seenBox(x.box, f)) });

  const marginOf = (f: Leaf): [number, number] => {
    const e = edges.get(f.key)!;
    return flip ? [cent(f.width - e.r), cent(f.width - e.l)] : [cent(e.l), cent(e.r)];
  };
  const gapsOf = (f: Leaf, l: Line): [number, number][] => {
    const g = l.words.slice(1).map((w, i): [number, number] => [l.words[i]!.x1, w.x0]);
    return (flip ? g.map(([a, b]): [number, number] => [f.width - b, f.width - a]).reverse() : g).map(([a, b]) => [cent(a), cent(b)]);
  };

  const ratios: number[] = [];
  const tested: { f: Leaf; l: Line; r: number; fit: Fit; above: Fit | null }[] = [];
  let tables = 0;
  if (justified) for (const f of leaves) f.lines.forEach((l, i) => {
    if (!l.body || !((l.full && (l.flush || l.first)) || l.inset)) return;
    const g = spaces(l);
    if (!g.length || LEADERS.test(l.text) || l.words.filter((w) => w.text === '.').length > 1 || tabbed(l, g, em)) return;
    if (g.length < 2 && ends(f, i)) return;
    if ((l.text.match(/\p{L}/gu) ?? []).length < 0.5 * l.text.length || sameStops(l, f.lines[i - 1]) || sameStops(l, f.lines[i + 1])) return;
    if (setApart(l, g, naturalOf(l) * l.size, f.lines[i + 1])) { tables++; return; }
    const r = fine(median(g) / (naturalOf(l) * l.size)); // so no threshold is decided by the last bit
    ratios.push(r);
    const own = fitOf(l), fit = { track: milli(own.track - usual.track), scale: milli(own.scale - usual.scale) };
    const prev = tested[tested.length - 1];
    tested.push({ f, l, r, fit, above: l.joined && prev?.l === f.lines[i - 1] ? prev!.fit : null });
    onLine?.(f.ref, l.y, r, l.text, fit);
  });
  if (justified && ratios.length < 60) return { ok: false, reason: 'too-little-text', detail: `${ratios.length} justified lines; at least 60 are needed`, pages };
  for (const t of tested) {
    if (t.r > 1.5) put(t.f, { kind: 'loose', value: t.r, box: lineBox(t.l), text: spoken(t.l), gaps: gapsOf(t.f, t.l), margin: marginOf(t.f) });
    else if (t.r < 0.7) put(t.f, { kind: 'tight', value: t.r, box: lineBox(t.l), text: spoken(t.l), gaps: gapsOf(t.f, t.l), margin: marginOf(t.f) });
  }

  /* ---- letter fit ---- */
  let asLoose = 0, asGaping = 0, marked = 0, beside = 0, jumps = 0;
  for (const t of tested) {
    const { fit, above } = t;
    const step = above && { track: milli(Math.abs(fit.track - above.track)), scale: milli(Math.abs(fit.scale - above.scale)) };
    if (step) { beside++; if (step.track > 2 * FREE.track || step.scale > 2 * FREE.scale) jumps++; }
    const alone = (x: Fit) => Math.max(past(x.track, FREE.track, FULL.track), past(x.scale, FREE.scale, FULL.scale));
    const own = alone(fit);
    // Each of two neighbours may use what is free, so twice that is free between them. The step back from a line that is
    // itself the worse fault is not a second one: what is left is one line opened and the next squeezed.
    const between = step ? Math.max(past(step.track, 2 * FREE.track, FREE.track + FULL.track), past(step.scale, 2 * FREE.scale, FREE.scale + FULL.scale)) : 0;
    const swing = above !== null && between > own && between > alone(above);
    const cost = swing ? between : own;
    if (t.r <= 1.5) asLoose += Math.min(1, cost);
    if (t.r <= 2 && cost >= 3) asGaping++;
    if (fine(cost) <= 0.5) continue;
    marked++;
    put(t.f, { kind: 'letters', value: cent(2 * cost), box: lineBox(t.l), text: spoken(t.l), margin: marginOf(t.f), fit: swing ? { ...fit, above } : fit });
  }

  /* ---- hyphens ---- */
  let hyphens = 0, running = 0, ladders = 0, longest = 0;
  for (const f of leaves) {
    let from = -1;
    const close = (to: number) => {
      if (from >= 0) {
        const n = to - from;
        longest = Math.max(longest, n);
        if (n >= 3) { ladders++; const run = f.lines.slice(from, to); put(f, { kind: 'ladder', value: n, box: union(run), text: run.map((l) => l.words[l.words.length - 1]!.text).join(' / ') }); }
      }
      from = -1;
    };
    f.lines.forEach((l, i) => {
      const text = l.body && (l.flush || l.first || l.inset);
      if (text && (l.full || !justified) && !(f.lines[i + 1] && ends(f, i))) running++;
      const h = text && HYPHEN.test(l.text) && l.words.length > 1 && (!f.lines[i + 1] || !ends(f, i));
      if (h) hyphens++;
      if (!h || !l.joined) close(i);
      if (h && from < 0) from = i;
    });
    close(f.lines.length);
  }

  /* ---- runts: a paragraph that ends on a scrap ---- */
  let closing = 0, runts = 0;
  for (const f of leaves) f.lines.forEach((l, i) => {
    if (!l.body || !l.flush || l.dropped || !l.joined || starts(f, i) || !ends(f, i)) return;
    closing++;
    if (l.text.length <= 5 && !HYPHEN.test(l.text)) { runts++; put(f, { kind: 'runt', value: l.text.length, box: lineBox(l), text: spoken(l) }); }
  });

  /* ---- page turns ---- */
  const inBlock = (b: Box) => b.y1 > top - leading && b.y0 < foot + 0.3 * leading && b.x1 - b.x0 > 2 * em && b.y1 - b.y0 > em;
  const drawing = leaves.map((f) => f.pictures.some(inBlock));
  const count = leaves.map((f) => f.lines.filter((l) => l.body).length);
  /** Running text from the top of the page: neither a chapter opening nor a heading. A section break may leave a line or
   *  two of space there. */
  const fromTop = leaves.map((f) => { const l = f.lines[0]; return !!l && l.body && (l.flush || l.first || l.inset) && !l.dropped && l.y - top > -1.5 * leading && l.y - top < 2.3 * leading; });
  const runsOn = leaves.map((_, i) => i + 1 < leaves.length && !columns && count[i]! >= 8 && count[i + 1]! > 0 && fromTop[i + 1]!);
  const lowest = leaves.map((f) => f.lines.reduce((m, l) => Math.max(m, l.y), 0));
  const depths = leaves.flatMap((_, i) => (runsOn[i] && !drawing[i] ? [Math.round(lowest[i]!)] : []));
  // a full page: the deepest that one page in ten reaches
  const fullAt = often(depths, 0.1);
  const full = fullAt.length ? median(depths.filter((d) => Math.abs(d - fullAt[fullAt.length - 1]!) <= 1)) : foot;

  let turns = 0, w1 = 0, w2 = 0, o1 = 0, o2 = 0;
  for (let i = 0; i + 1 < leaves.length; i++) {
    if (!runsOn[i]) continue;
    const f = leaves[i]!, g = leaves[i + 1]!;
    let last = f.lines.length - 1;
    while (last >= 0 && f.lines[last]!.note) last--; // footnotes stand below the text they belong to
    const a = f.lines[last], b = g.lines[0]!;
    if (!a?.body || !(a.flush || a.first)) continue;
    const cut = HYPHEN.test(a.text);
    const runs = b.first ? false
      : cut ? true
      : justified ? a.full && (known || !ENDS_SENTENCE.test(a.text))
      : known ? !(ENDS_SENTENCE.test(a.text) && !a.full) : !ENDS_SENTENCE.test(a.text);
    if (!runs || !b.flush) continue;
    turns++;
    let w = 1;
    while (w < 4 && !ends(g, w - 1)) w++;
    // a line that leads into a list, an equation or an example is not the end of its paragraph
    const leadsOn = !g.lines[w]?.joined && !/[.!?\u2026][\u2019\u201d"')\]\u00bb]*\d*$/.test(g.lines[w - 1]!.text);
    if (w <= 2 && !leadsOn) {
      if (w === 1) { w1++; put(g, { kind: 'widow', value: 1, box: lineBox(b), text: spoken(b) }); } else w2++;
    }
    let o = 1;
    while (o < 4 && last - o >= 0 && !starts(f, last - o + 1)) o++;
    if (o === 1) { o1++; put(f, { kind: 'orphan', value: 1, box: lineBox(a), text: spoken(a) }); } else if (o === 2) o2++;
  }

  /* ---- depth ---- */
  let shorts = 0, able = 0, pairs = 0, uneven = 0;
  const end = (i: number) => leaves[i]!.lines.reduce((m, l) => (l.y > m.y ? l : m));
  const gapBox = (i: number, to: number): Box => { const e = edges.get(leaves[i]!.key)!; return { x0: e.l, x1: e.r, y0: lowest[i]! + 0.3 * em, y1: Math.max(to + 0.26 * em, lowest[i]! + 0.6 * em) }; };
  for (let i = 0; i < leaves.length; i++) {
    if (!runsOn[i] || drawing[i] || drawing[i + 1]) continue;
    able++;
    const d = (full - lowest[i]!) / leading;
    if (d > 0.6) { shorts++; put(leaves[i]!, { kind: 'short', value: Math.max(1, Math.round(d)), box: gapBox(i, full), text: spoken(end(i)) }); }
  }
  for (let i = 0; i + 1 < leaves.length; i++) {
    if (columns || leaves[i]!.recto || !leaves[i + 1]!.recto) continue;
    if (!runsOn[i] || !runsOn[i + 1] || !fromTop[i] || drawing[i] || drawing[i + 1]) continue;
    pairs++;
    const d = Math.abs(lowest[i]! - lowest[i + 1]!) / leading;
    if (d <= 0.6) continue;
    uneven++;
    const [s, t] = lowest[i]! < lowest[i + 1]! ? [i, i + 1] : [i + 1, i];
    put(leaves[s]!, { kind: 'uneven', value: Math.max(1, Math.round(d)), box: gapBox(s, lowest[t]!), text: spoken(end(s)), mate: { ...leaves[t]!.ref, box: tidy(seenBox(lineBox(end(t)), leaves[t]!)) } });
  }

  /* ---- the baseline grid ---- */
  let off = 0, gridded = 0;
  leaves.forEach((f, i) => {
    if (!runsOn[i] || !fromTop[i]) return;
    for (const l of f.lines) if (l.body) { gridded++; const d = Math.abs((l.y - f.lines[0]!.y) / leading); if (Math.abs(d - Math.round(d)) > 0.12) off++; }
  });

  const skipped: Measures['skipped'] = [];
  if (!justified) skipped.push({ what: 'word spacing', why: 'The text is set ragged right, so its word spaces do not stretch.' });
  if (columns) skipped.push({ what: 'page depth and stranded lines', why: 'The pages are set in columns.' });
  else if (!pairs) skipped.push({ what: 'facing pages', why: 'No two facing pages hold only running text.' });

  if (tables) skipped.push({ what: `${tables} line${tables === 1 ? '' : 's'} set apart with spaces`, why: 'Their words stand further apart than filling the line would need, as in a table.' });

  const lines = ratios.length;
  const fits = (test: (x: Fit) => boolean) => share(tested.filter((t) => test(t.fit)).length, lines);
  const furthest = (k: keyof Fit, sign: 1 | -1) => sign * tested.reduce((m, t) => Math.max(m, sign * t.fit[k]), 0) || 0;
  const over = (t: number) => share(ratios.filter((r) => r > t).length, lines);
  return {
    ok: true,
    faults,
    measures: {
      pages, twoUp, columns,
      setting: justified ? 'justified' : 'ragged',
      body: { font: bodyFont, size, leading: Math.round(leading * 100) / 100, lines: all.length },
      space: { em: natural, from: drawn !== undefined ? 'font' : 'last lines' },
      words: {
        lines, over133: over(1.33), over150: over(1.5), over200: over(2),
        median: percentile(ratios, 0.5), p95: percentile(ratios, 0.95), worst: ratios.reduce((a, b) => Math.max(a, b), 0),
        under80: share(ratios.filter((r) => r < 0.8).length, lines), tightest: ratios.length ? ratios.reduce((a, b) => Math.min(a, b)) : 0,
      },
      letters: {
        usual,
        tracked: fits((x) => Math.abs(x.track) > FREE.track), tracked10: fits((x) => Math.abs(x.track) > 2 * FREE.track), opened: furthest('track', 1), squeezed: furthest('track', -1),
        scaled: fits((x) => Math.abs(x.scale) > FREE.scale), scaled3: fits((x) => Math.abs(x.scale) > 0.03), widest: furthest('scale', 1), narrowest: furthest('scale', -1),
        marked: share(marked, lines), jumps: share(jumps, beside), asLoose: cent(asLoose), asGaping,
      },
      hyphens: { ends: share(hyphens, running), ladders, longest },
      turns, widows: { one: w1, two: w2 }, orphans: { one: o1, two: o2 },
      runts: share(runts, closing), short: share(shorts, able), uneven: share(uneven, pairs),
      grid: gridded ? share(off, gridded) : null,
      skipped,
    },
  };
}

/* ------------------------------------------------ small readings */

/** The word spaces of a line, with any letterspacing taken out of them. A line of prose may hold a piece of code or
 *  another fixed setting whose spaces do not stretch: where enough spaces stand between words of the line's own font,
 *  only those are read. */
function spaces(l: Line): number[] {
  const track = median(l.words.filter((w) => w.text.length > 1).map((w) => w.track));
  const all: number[] = [], own: number[] = [];
  l.words.forEach((w, i) => {
    if (w.lead === null) return;
    all.push(w.lead - track);
    if (w.font === l.font && l.words[i - 1]?.font === l.font) own.push(w.lead - track);
  });
  return own.length >= 2 ? own : all;
}

/** What nobody sees: 0.005 em more or less between letters, and letters 2% wider or narrower (what microtype allows
 *  itself). From there a line's cost rises, until at FULL it is as bad as a line with loose word spaces. */
const FREE = { track: 0.005, scale: 0.02 }, FULL = { track: 0.015, scale: 0.04 };
const past = (x: number, free: number, full: number) => Math.max(0, (Math.abs(x) - free) / (full - free));
const within = (x: number, by: number) => Math.max(-by, Math.min(by, x));

/** How a line's letters are fitted, against the font as drawn. The middle one of all its pairs of letters, so that kerning,
 *  which moves a few pairs, does not read as tracking. */
function fitOf(l: Line): Fit {
  // Capitals and small capitals are opened up by custom, so they do not speak for the line, and a line of nothing else is not
  // read. (Old fonts keep small capitals at U+F761 and on.)
  const ws = l.words.filter((w) => w.text.length > 1 && w.font === l.font && Math.abs(w.size - l.size) < 0.05 * l.size && !/^[^\p{Ll}\p{Lo}]*[\p{Lu}\uf700-\uf7ff][^\p{Ll}\p{Lo}]*$/u.test(w.text));
  const middle = (of: (w: Word) => number) => {
    const v = ws.map((w) => [of(w), w.text.length - 1] as const).sort((a, b) => a[0] - b[0]);
    const half = v.reduce((n, [, k]) => n + k, 0) / 2;
    let n = 0;
    for (const [x, k] of v) if ((n += k) >= half) return x;
    return 0;
  };
  return ws.length ? { track: fine(middle((w) => w.track / w.size)), scale: fine(middle((w) => w.sx - 1)) } : { track: 0, scale: 0 };
}

/** Words set apart on purpose, as in a table made with spaces. A line that was stretched to fill the measure has less
 *  room to spare than the word that did not fit any more, the first of the next line. One with over twice that was not
 *  stretched (twice, because a setter that weighs whole paragraphs may leave out a word that would just have fitted). */
function setApart(l: Line, g: number[], natural: number, below: Line | undefined): boolean {
  if (median(g) < 3 * natural) return false;
  const spare = l.words.reduce((n, w) => n + (w.lead === null ? 0 : w.lead - natural), 0);
  const next = below?.joined ? below.words[0]! : null;
  return next ? spare > 2 * (Math.max(next.x1 - next.x0, 2 * l.size) + natural) : median(g) > 4 * l.size;
}

/** A line laid out with a tab (a contents entry, a table row): one space unlike the others, or a page number at the end. */
function tabbed(l: Line, g: number[], em: number): boolean {
  const big = Math.max(...g), rest = median(g);
  if (big > 1.5 * em && big > 3 * rest) return true;
  return g.length <= 2 && big > 1.2 * em && /^[\divxlc.]+$/i.test(l.words[l.words.length - 1]!.text);
}

/** Words that start exactly under the words of the next line are a table's columns, not a paragraph. */
function sameStops(l: Line, o: Line | undefined): boolean {
  if (!o || l.words.length < 3) return false;
  const under = l.words.slice(1).filter((w) => o.words.some((v) => v !== o.words[0] && Math.abs(v.x0 - w.x0) < 0.3)).length;
  return under >= 2 && under >= 0.6 * (l.words.length - 1);
}

/** A page of contents or an index: entry after entry opens with the same word ("Chapter"), or ends in a page number. */
function isList(ls: Line[]): boolean {
  const opener = (l: Line) => l.words[0]!.text.toLowerCase().replace(/^\d+[.:)]?$/, '#');
  const many = ls.filter((l) => l.words.length > 1);
  const opens = mode(many.map(opener).filter((w) => /[\p{L}#]/u.test(w)).map((w) => [w, 1] as const));
  const same = many.filter((l) => opener(l) === opens).length;
  const numbered = many.filter((l) => /^(\d{1,4}|[ivxlc]+)$/.test(l.words[l.words.length - 1]!.text)).length;
  return (same >= 4 && same >= 0.3 * ls.length) || (numbered >= 4 && numbered >= 0.4 * ls.length);
}

function leftEdge(ls: Line[]): number {
  const at = new Map<number, number>();
  for (const l of ls) { const k = Math.round(l.x0 * 2) / 2; at.set(k, (at.get(k) ?? 0) + 1); }
  const near = (k: number) => (at.get(k) ?? 0) + (at.get(k - 0.5) ?? 0) + (at.get(k + 0.5) ?? 0);
  // the leftmost place where many lines start: hanging quotes start further out, but few do
  const ks = [...at.keys()].sort((a, b) => a - b);
  const most = Math.max(...ks.map(near));
  const from = ks.find((k) => near(k) >= 0.3 * most)!;
  const best = ks.filter((k) => k >= from && k <= from + 1).sort((a, b) => at.get(b)! - at.get(a)! || a - b)[0]!;
  return median(ls.map((l) => l.x0).filter((x) => Math.abs(x - best) <= 0.5));
}
function rightEdge(ls: Line[]): number {
  const best = mode(ls.map((l) => [Math.round(l.x1 * 2) / 2, 1] as const))!;
  const n = ls.filter((l) => Math.abs(l.x1 - best) <= 0.5).length;
  if (n >= 0.2 * ls.length) return median(ls.map((l) => l.x1).filter((x) => Math.abs(x - best) <= 0.5));
  return percentile(ls.map((l) => l.x1), 0.98);
}
/**
 * Left and right pages usually take turns, but not in every file: a blank page left out swaps them from there on. Where
 * most pages have a straight right edge, pages are matched by where that edge stands instead of by their number.
 */
function keyByMargin(leaves: Leaf[], em: number): void {
  const at = (x: number, f: Leaf) => f.lines.filter((l) => l.body && l.x1 - x > -0.2 * em && l.x1 - x < 0.75 * em).length;
  const edge = leaves.map((f) => {
    const b = f.lines.filter((l) => l.body);
    if (b.length < 8) return null;
    const r = mode(b.map((l) => [Math.round(l.x1 * 2) / 2, 1] as const))!;
    return b.filter((l) => Math.abs(l.x1 - r) <= 0.5).length >= 0.25 * b.length ? r : null;
  });
  const sharp = edge.filter((r): r is number => r !== null);
  if (sharp.length < 0.6 * leaves.filter((f) => f.lines.filter((l) => l.body).length >= 8).length) return;
  const near = (x: number) => sharp.filter((r) => Math.abs(r - x) <= 1).length;
  const peaks: number[] = [];
  for (const r of [...new Set(sharp)].sort((a, b) => near(b) - near(a) || a - b)) {
    if (near(r) >= Math.max(2, 0.08 * sharp.length) && peaks.every((p) => Math.abs(p - r) > 2)) peaks.push(r);
  }
  if (!peaks.length) return;
  const lost: number[] = [];
  leaves.forEach((f, i) => {
    const r = edge[i];
    const own = r == null ? undefined : peaks.find((p) => Math.abs(p - r) <= 2);
    // a page with few full lines goes where most of them fit, and otherwise stays with the pages of its own side
    const best = own ?? [...peaks].sort((a, b) => at(b, f) - at(a, f))[0]!;
    if (own !== undefined || at(best, f) > 0) f.key = `${best}`;
    else lost.push(i);
  });
  const placed = leaves.map((f, i) => (lost.includes(i) ? null : f.key));
  for (const i of lost) leaves[i]!.key = mode(placed.flatMap((k, j) => (k !== null && j % 2 === i % 2 ? [[k, 1] as const] : []))) ?? leaves[i]!.key;
}

function ownEdges(f: Leaf, e: { l: number; r: number }, em: number): { l: number; r: number } {
  const b = f.lines.filter((l) => l.body);
  if (b.length < 6 || b.some((l) => Math.abs(l.x1 - e.r) < 0.75 * em)) return e;
  const r = mode(b.map((l) => [Math.round(l.x1), 1] as const))!;
  const there = b.filter((l) => Math.abs(l.x1 - r) <= 1);
  if (there.length < 4 || there.length < 0.4 * b.length) return e;
  return { l: leftEdge(there), r: median(there.map((l) => l.x1)) };
}

/** Blocks set in from the margins (letters, extracts): three or more lines running with one straight right edge. */
function insets(ls: Line[], em: number): void {
  for (let i = 0; i < ls.length; ) {
    let j = i + 1;
    while (j < ls.length && ls[j]!.joined && Math.abs(ls[j]!.x1 - ls[i]!.x1) <= 0.4 && Math.abs(ls[j]!.x0 - ls[i + 1]!.x0) <= 0.6 * em) j++;
    const run = ls.slice(i, j);
    if (run.length >= 3 && run[0]!.body && !run.every((l) => l.full && (l.flush || l.first))) for (const l of run) if (!(l.full && (l.flush || l.first))) l.inset = true;
    i = Math.max(j, i + 1);
  }
}

/** Which pages are right-hand pages. A printed page number settles it (odd on the right); without any, page 1 is. */
function orient(leaves: Leaf[]): void {
  let same = 0, other = 0;
  for (const f of leaves) for (const l of f.furniture) {
    const m = /^(\d{1,4})(?!\d)|(?<!\d)(\d{1,4})$/.exec(spoken(l).trim());
    if (!m) continue;
    const odd = Number(m[1] ?? m[2]) % 2 === 1;
    if (odd === f.recto) same++; else other++;
  }
  if (other >= 5 && other > 4 * same) for (const f of leaves) f.recto = !f.recto;
}
