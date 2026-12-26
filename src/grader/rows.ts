import type { Box, Glyph, PageGlyphs, PageRows, Row, Word } from './types.js';

/** The most common value, by weight; the smaller one on a tie, so the same page always answers the same. */
export function mode<T extends string | number>(items: Iterable<readonly [T, number]>): T | undefined {
  const sum = new Map<T, number>();
  for (const [k, w] of items) sum.set(k, (sum.get(k) ?? 0) + w);
  let best: T | undefined, n = -1;
  for (const [k, w] of sum) if (w > n || (w === n && best !== undefined && k < best)) { best = k; n = w; }
  return best;
}
export function median(v: readonly number[]): number {
  if (!v.length) return 0;
  const s = [...v].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}
export const isSpace = (c: string) => /^[\s\u00a0\u2000-\u200b\u202f\u205f\u3000]*$/.test(c);

const LETTER = /[\p{L}\p{N}]/u;

/**
 * A page's letters as rows of words. Rows are made per page and the letters thrown away, so a long book stays small in
 * a phone's memory; everything that needs the whole book (which size is the body, where the margins are) works on rows.
 */
export function pageRows(page: PageGlyphs): PageRows {
  const flat = page.glyphs.filter((g) => !g.turned);
  // stable order: down the page, then across; equal places keep the order they were drawn in
  const order = flat.map((g, i) => [g, i] as const).sort((a, b) => a[0].y - b[0].y || a[0].x - b[0].x || a[1] - b[1]);

  // letters on one baseline
  const bands: Glyph[][] = [];
  let y0 = -1e9;
  for (const [g] of order) {
    if (g.y - y0 > Math.max(0.35, 0.06 * g.size)) { bands.push([]); y0 = g.y; }
    bands[bands.length - 1]!.push(g);
  }

  let rows = bands.map(bandRow).filter((r): r is Raw => r !== null);
  rows = joinMarks(rows);
  const spaced = usesSpaces(rows);
  let letters = 0;
  for (const g of page.glyphs) if (LETTER.test(g.c)) letters++;
  return {
    width: page.width,
    height: page.height,
    rows: rows.map((r) => words(r, spaced)).filter((r) => r.words.length > 0),
    pictures: gather(page.pictures),
    letters,
    hidden: page.hidden,
    turned: page.glyphs.length - flat.length,
  };
}

/** A drawing of a thousand strokes is one picture. */
function gather(boxes: Box[]): Box[] {
  if (boxes.length <= 60) return boxes;
  return [{
    x0: Math.min(...boxes.map((b) => b.x0)), y0: Math.min(...boxes.map((b) => b.y0)),
    x1: Math.max(...boxes.map((b) => b.x1)), y1: Math.max(...boxes.map((b) => b.y1)),
  }];
}

interface Raw { y: number; size: number; font: number; glyphs: Glyph[]; big: Box | null }

function bandRow(band: Glyph[]): Raw | null {
  const seen = band.filter((g) => !isSpace(g.c));
  if (!seen.length) return null;
  const size = mode(seen.map((g) => [Math.round(g.size * 20) / 20, 1] as const))!;
  const font = mode(seen.filter((g) => Math.abs(g.size - size) < 0.1).map((g) => [g.font, 1] as const)) ?? seen[0]!.font;
  // a drop cap that happens to stand on this baseline is not one of the line's letters
  const bigs = seen.length > 6 ? seen.filter((g) => g.size > 1.6 * size) : [];
  const glyphs = band.filter((g) => !bigs.includes(g)).sort((a, b) => a.x - b.x);
  const big = bigs.length
    ? { x0: Math.min(...bigs.map((g) => g.x)), x1: Math.max(...bigs.map((g) => g.x + g.w)), y0: seen[0]!.y - Math.max(...bigs.map((g) => g.size)), y1: seen[0]!.y }
    : null;
  return { y: median(seen.filter((g) => Math.abs(g.size - size) < 0.1).map((g) => g.y)) || seen[0]!.y, size, font, glyphs, big };
}
const left = (r: Raw) => r.glyphs[0]!.x;
const right = (r: Raw) => r.glyphs.reduce((m, g) => Math.max(m, isSpace(g.c) ? -1e9 : g.x + g.w), -1e9);

/** Raised note numbers and other small marks go into the line they were raised from, or the space they stand in would
 *  read as a wide word space. */
function joinMarks(rows: Raw[]): Raw[] {
  const out: Raw[] = [];
  const taken = new Set<Raw>();
  for (const r of rows) {
    const near = rows.filter((o) => o !== r && !taken.has(o) && o.size > r.size * 1.15 && o.glyphs.length > 2 && o.y - r.y < 0.7 * o.size && o.y - r.y > -0.35 * o.size &&
      left(r) >= left(o) - 1 && left(r) <= right(o) + 0.3 * o.size);
    const host = near.sort((a, b) => Math.abs(a.y - r.y) - Math.abs(b.y - r.y))[0];
    // a whole smaller line that only sits close is not a mark: marks are short
    if (host && r.glyphs.length <= Math.max(6, host.glyphs.length / 3)) {
      host.glyphs = [...host.glyphs, ...r.glyphs].sort((a, b) => a.x - b.x);
      taken.add(r);
    }
  }
  for (const r of rows) if (!taken.has(r)) out.push(r);
  return out;
}

/** Whether this page's file marks its word spaces with real space characters. Many do; TeX, and some others, only move
 *  the next word along, and there the width of the gap has to say it. */
function usesSpaces(rows: Raw[]): boolean {
  let wide = 0, marked = 0;
  for (const r of rows) {
    let prev: Glyph | null = null, sp = false;
    for (const g of r.glyphs) {
      if (isSpace(g.c)) { sp = true; continue; }
      if (prev && g.x - prev.x - prev.w > 0.18 * r.size) { wide++; if (sp) marked++; }
      prev = g; sp = false;
    }
  }
  return wide >= 5 && marked >= 0.85 * wide;
}

function words(r: Raw, spaced: boolean): Row {
  const out: Word[] = [];
  let cur: { gs: Glyph[]; lead: number | null } | null = null;
  let end = -1e9, sp = false;
  const close = () => {
    if (!cur) return;
    const gs = cur.gs;
    const last = gs[gs.length - 1]!;
    const extra: number[] = [];
    for (let i = 1; i < gs.length; i++) extra.push(gs[i]!.x - gs[i - 1]!.x - gs[i - 1]!.w);
    out.push({
      x0: gs[0]!.x,
      x1: Math.max(...gs.map((g) => g.x + g.w)),
      text: gs.map((g) => g.c).join(''),
      size: mode(gs.map((g) => [Math.round(g.size * 20) / 20, 1] as const))!,
      font: mode(gs.map((g) => [g.font, 1] as const)) ?? last.font,
      lead: cur.lead,
      track: median(extra),
      sx: median(gs.map((g) => g.sx ?? 1)),
    });
  };
  for (const g of r.glyphs) {
    if (isSpace(g.c)) { sp = true; continue; }
    const gap = g.x - end;
    const breaks = spaced ? (sp && gap > 0.03 * r.size) || gap > 0.6 * r.size : gap > 0.12 * r.size;
    if (cur && !breaks) cur.gs.push(g);
    else {
      close();
      cur = { gs: [g], lead: cur ? gap : null };
    }
    end = Math.max(cur.gs.length > 1 ? end : -1e9, g.x + g.w);
    sp = false;
  }
  close();
  return { y: r.y, size: r.size, font: r.font, words: out, big: r.big };
}
