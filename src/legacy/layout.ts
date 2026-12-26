/**
 * From letters on a page to lines in reading order.
 *
 * The order comes from where things stand on the page, never from the order the file draws them in: a table may be
 * drawn from its last row to its first, and two columns line by line across both. Only inside one run of letters is
 * the order of drawing kept, because there it is the order of typing.
 */
import type { Glyph } from "./types.js";

export interface Placed { font: string; code: number; x: number; y: number; end: number; size: number; page: number; space: boolean;
  /** Where its ink stops: some fonts give a letter less room than it takes and fill up with an empty code. */
  ink: number;
  /** What it reads as, once the letters are known. */
  say?: string }

/** A ruled line of the page, level or upright: where it stands, and from where to where it goes. */
export interface Rule { level: boolean; at: number; from: number; to: number;
  /** The edge of a shaded bar, as behind a heading: it parts what is above from what is below, and frames nothing. */
  shade?: boolean;
  /** Not a line but a coloured panel behind text: `at` is its top, this its foot. */
  panel?: number }

/** A line of text. In a row of a table, `cells` holds its cells, each with its own lines. */
export interface Line { glyphs: Placed[]; left?: number; right?: number; cells?: Placed[][][];
  /** Wide gaps part it: a row of a table without rules, which does not run on into the next line. */
  apart?: boolean }

/** Letters standing close together on one line, or a ruled table or box as one thing. */
interface Piece { glyphs: Placed[]; x: number; end: number; y: number; size: number; top: number; foot: number; block?: Line[];
  /** Gaps too narrow to part it by themselves, wide enough to be the space between two columns set close. */
  gaps?: [number, number, boolean?][];
  /** Every space between its words, with the size of the letters on both sides. */
  spaces?: [number, number, number, number][];
  /** The line it was cut from at such a gap. */
  of?: Piece;
  /** No letters: a ruled line of the page, which no column runs across. */
  bar?: boolean }

/** Notes in the margin, and the line of the body each stands beside. */
export interface Aside { lines: Placed[][]; left: boolean; by: Placed;
  /** Longer than a note: a box or a narrow column with paragraphs of its own. */
  text?: Line[] }

const quantile = (v: number[], q: number) => [...v].sort((a, b) => a - b)[Math.min(v.length - 1, Math.floor(q * v.length))];
const sum = (v: number[]) => v.reduce((a, b) => a + b, 0);

/** Where the lines of the body begin and end. */
export interface Body { left: number; right: number }

/** `near` is the body of a page close by, for a page with too few lines to show its own; `body` is null for such a page. */
export function layOut(placed: Placed[], rules: Rule[], near: Body | null = null): { lines: Line[]; notes: Aside[]; body: Body | null } {
  const panels = rules.filter((r) => r.panel !== undefined);
  rules = offLetters(rules.filter((r) => r.panel === undefined), placed);
  const ruled = joinRules(rules.filter((r) => !r.shade)), shaded = rules.filter((r) => r.shade), grounds = panelsOf(panels, ruled, placed);
  const pieces = piecesOf(runsOf(placed), [...ruled.filter((r) => !r.level), ...grounds.flatMap((b): Rule[] => [b.x0, b.x1].map((at) => ({ level: false, at, from: b.y0, to: b.y1 })))]);
  const notes: Aside[] = [], margin: Margin = { notes, near, body: null };
  // a shade behind every line is a ground, not a bar
  const bars = [...ruled.filter((r) => r.level), ...(shaded.length <= 24 ? shaded : [])].map((r): Piece => ({ glyphs: [], x: r.from, end: r.to, y: r.at, size: 0, top: r.at, foot: r.at, bar: true }));
  return { lines: order([...boxesOf(pieces, ruled, grounds), ...bars], margin), notes, body: margin.body };
}

/** Some printers draw the outline of each letter over it to make it bold. Such strokes lie within the letters, and rule nothing. */
function offLetters(rules: Rule[], placed: Placed[]): Rule[] {
  if (!rules.length) return rules;
  const at = new Map<number, Placed[]>(), slot = (y: number) => Math.floor(y / 8);
  for (const g of placed) if (!g.space) { const k = slot(g.y), l = at.get(k); if (l) l.push(g); else at.set(k, [g]); }
  // a wall of a table may be drawn in short bits too: an outline has several strokes in one letter, level and upright ones
  const drawn = new Map<Placed, { level: number; upright: number }>();
  const homes = rules.map((r) => {
    const own: Placed[] = [];
    if (r.shade || r.to - r.from > 40) return own;
    const [x0, x1, y0, y1] = r.level ? [r.from, r.to, r.at, r.at] : [r.at, r.at, r.from, r.to];
    for (let k = slot(y0) - 6; k <= slot(y1) + 3; k++) for (const g of at.get(k) ?? []) {
      if (r.to - r.from > 1.3 * g.size || x0 < g.x - 0.1 * g.size || x1 > Math.max(g.end, g.x + 0.3 * g.size) + 0.1 * g.size || y0 < g.y - 0.45 * g.size || y1 > g.y + 1.05 * g.size) continue;
      own.push(g);
      const d = drawn.get(g) ?? { level: 0, upright: 0 };
      if (r.level) d.level++; else d.upright++;
      drawn.set(g, d);
    }
    return own;
  });
  return rules.filter((_, i) => !homes[i].some((g) => drawn.get(g)!.level > 1 && drawn.get(g)!.upright > 1));
}

/** The notes found so far, and where the body stands on this page or on one close by. */
interface Margin { notes: Aside[]; near: Body | null; body: Body | null }

/** What is drawn without a break or a step back, on one line. */
function runsOf(placed: Placed[]): Placed[][] {
  const runs: Placed[][] = [];
  let last: Placed | null = null, y = 0, size = 0;
  for (const g of placed) {
    // small lines set beside one large letter: going back and down is a new line all the same
    const back = last && g.x < last.x - 1.2 * g.size && Math.abs(g.y - last.y) > 0.35 * Math.max(g.size, last.size);
    if (!last || back || Math.abs(g.y - y) > 0.35 * Math.max(g.size, size)) { runs.push([]); y = g.y; size = g.size; }
    else if (g.x < last.x - 1.2 * g.size || g.x > last.end + 1.5 * g.size) runs.push([]);
    runs[runs.length - 1].push(g);
    size = Math.max(size, g.size);
    last = g;
  }
  return runs.filter((r) => r.length);
}

/** Runs on one line put together from left to right, and the line cut where a wide gap or an upright rule stands. */
function piecesOf(runs: Placed[][], upright: Rule[]): Piece[] {
  const rows: { y: number; size: number; runs: Placed[][] }[] = [];
  const at = new Map<number, typeof rows>(), slot = (y: number) => Math.round(y / 4);
  for (const run of runs) {
    // the small raised number of a footnote before a word does not give the line of the word
    const size = Math.max(...run.map((g) => g.size)), y = (run.slice(0, 4).find((g) => !g.space && g.size > 1.2 * run[0].size) ?? run[0]).y;
    let row: (typeof rows)[number] | undefined;
    for (let s = slot(y - 0.2 * size) - 1; s <= slot(y + 0.2 * size) + 1; s++) for (const r of at.get(s) ?? []) {
      if (Math.abs(r.y - y) < 0.2 * Math.min(size, 2 * r.size) && (!row || Math.abs(r.y - y) < Math.abs(row.y - y))) row = r;
    }
    if (!row) { rows.push((row = { y, size, runs: [] })); at.set(slot(y), [...(at.get(slot(y)) ?? []), row]); }
    row.runs.push(run);
    row.size = Math.max(row.size, size);
  }
  const out: Piece[] = [];
  for (const row of rows) {
    // letters printed twice at the same place (a false bold) count once
    const drawn = new Map<string, Placed[]>();
    row.runs.sort((a, b) => a[0].x - b[0].x);
    const between = upright.filter((r) => r.from < row.y + 0.3 * row.size && r.to > row.y + 0.3 * row.size);
    let p: Piece | undefined, size = 0;
    let ran: Placed | undefined; // the letter typed right after the one before: a word that runs over a wall is not cut there
    const next = new Map(row.runs.flatMap((r) => r.slice(1).map((g, i) => [r[i], g] as const)));
    for (const g of row.runs.flat()) {
      const key = g.font + "\n" + g.code, before = drawn.get(key) ?? [];
      if (before.some((o) => Math.abs(o.x - g.x) < 0.08 * g.size && Math.abs(o.y - g.y) < 0.08 * g.size)) continue;
      before.push(g); drawn.set(key, before);
      if (g.space) { p?.glyphs.push(g); ran = undefined; continue; }
      const cut = !p || g.x - p.end >= 1.1 * g.size || between.some((r) => r.at > p!.end - 0.25 * g.size && r.at < g.x + 0.25 * g.size && !(ran === g && g.x - p!.end < 0.06 * g.size));
      if (cut) { out.push((p = { glyphs: [], x: g.x, end: g.end, y: g.y, size: g.size, top: 0, foot: 0 })); }
      else if (g.x - p!.end > 0.6 * g.size) (p!.gaps ??= []).push([p!.end, g.x]);
      if (!cut && g.x - p!.end > 0.22 * Math.min(g.size, size)) (p!.spaces ??= []).push([p!.end, g.x, size, g.size]);
      if (g.size > 1.2 * p!.size && p!.glyphs.length <= 3) p!.y = g.y;
      size = g.size; ran = next.get(g);
      p!.glyphs.push(g); p!.end = Math.max(p!.end, g.end); p!.x = Math.min(p!.x, g.x); p!.size = Math.max(p!.size, g.size);
    }
  }
  for (const p of out) { p.top = p.y + 0.75 * p.size; p.foot = p.y - 0.25 * p.size; }
  channels(out);
  closeColumns(out);
  // a narrow gap parts a line too where other lines begin just there: one cell of a column fills its room, the rest do not
  const starts = out.map((p) => p.x).sort((a, b) => a - b);
  const shared = (x: number) => { let lo = 0, hi = starts.length; while (lo < hi) { const m = (lo + hi) >> 1; if (starts[m] < x - 1) lo = m + 1; else hi = m; } return (starts[lo + 2] ?? Infinity) <= x + 1; };
  const parted = out.flatMap((p) => {
    const cut: Piece[] = [];
    let rest = p;
    for (const g of p.gaps ?? []) if (g[2] || shared(g[1])) { const [a, b] = partAt(rest, g[1]); if (b) { cut.push({ ...a, of: undefined }); rest = { ...b, of: undefined }; } }
    return [...cut, rest];
  });
  return raise(parted);
}

/**
 * Notes set so close to the text that the space before them is no wider than the one between two words. What tells
 * them is that no line above or below crosses that place, and that the letters change size there, or that the notes' own
 * lines begin under each other. Where that is so at one space after another, it is the same line come again. Such a space is added to the gaps of its line as a sure one.
 */
function channels(lines: Piece[]): void {
  const sorted = (v: number[]) => v.sort((a, b) => a - b), firsts = sorted(lines.map((p) => p.x)), starts = sorted(lines.flatMap((p) => [p.x, ...(p.spaces ?? []).map((s) => s[1])]));
  const many = (v: number[], x: number, n: number) => { let lo = 0, hi = v.length; while (lo < hi) { const m = (lo + hi) >> 1; if (v[m] < x - 0.7) lo = m + 1; else hi = m; } return (v[lo + n - 1] ?? Infinity) <= x + 0.7; };
  const alike = (x: number) => many(firsts, x, 2) || many(starts, x, 5); // two or three words stand under each other by chance
  for (const p of lines) {
    const sure: [number, number, boolean][] = [];
    let alone = 0;
    for (const [end, x, before, after] of p.spaces ?? []) {
      if (p.gaps?.some((g) => g[1] === x && x - end > 0.9 * p.size)) continue;
      const same = Math.abs(before - after) < 0.08 * Math.max(before, after);
      if (same && !alike(x)) continue;
      const size = Math.max(before, after), near = lines.filter((q) => Math.abs(q.y - p.y) < 14 * size && q.end > x - 4 * size && q.x < end + 4 * size);
      const clear = [end + 0.3, (end + x) / 2, x - 0.3].some((c) => near.every((q) => q.x >= c || q.end <= c || q.spaces?.some((s) => s[0] <= c && s[1] >= c)));
      // in type of one size, spaces may stand under each other by chance: then the words after them do not begin at one place
      if (!clear || same && near.some((q) => q.x < end && q.end > x && q.spaces?.some((s) => s[0] < x && s[1] > end && Math.abs(s[1] - x) > 0.7))) continue;
      const rows = (l: Piece[]) => { const ys: number[] = []; for (const q of l) if (!ys.some((y) => Math.abs(y - q.y) < 0.3 * q.size)) ys.push(q.y); return ys.length; };
      if (rows(near) < 5 || rows(near.filter((q) => q.x < end)) < 3 || rows(near.filter((q) => q.end > x)) < 2) continue;
      sure.push([end, x, true]);
      if (same) alone++;
    }
    if (sure.length && alone < 3) p.gaps = [...(p.gaps ?? []).filter((g) => !sure.some((s) => s[1] === g[1])), ...sure].sort((a, b) => a[0] - b[0]);
  }
}

/**
 * Two columns in one type, set as close as two words. In eight lines and more, one after the other, nothing crosses one
 * place, and in most of them a word begins just there: that is no chance. Such a space is added to the gaps as a sure one.
 */
function closeColumns(lines: Piece[]): void {
  const rows = rowsBy(lines), xs = lines.flatMap((p) => [p.x, ...(p.spaces ?? []).map((s) => s[1])]).sort((a, b) => a - b);
  for (let i = 0, j = 0; i < xs.length; i = j) {
    while (j < xs.length && xs[j] - xs[i] < 0.7) j++;
    if (j - i < 4) continue;
    const x = xs[(i + j) >> 1];
    let run: Piece[][] = [];
    const close = () => {
      // where the right side of a line begins: at the edge, or all at one place a little further in, where the lines of an entry hang
      const from = (r: Piece[]) => { const c = x - 0.12 * r[0].size; for (const p of r) { if (p.x >= c) return p.x; const s = p.spaces?.find((s) => s[0] <= c && s[1] >= c); if (s) return s[1]; } return NaN; };
      const both = run.filter((r) => r[0].x < x - 1 && r[r.length - 1].end > x + 1), near = (to: number) => (r: Piece[]) => Math.abs(from(r) - to) < 0.7;
      const rest = both.filter((r) => !near(x)(r) && from(r) < x + 3 * r[0].size), hung = rest.length ? quantile(rest.map(from), 0.5) : NaN;
      const ends = both.filter((r) => near(x)(r) || near(hung)(r)), first = both.filter(near(x)).length;
      // lines that repeat the same words have all their words under each other
      const starts = (r: Piece[]) => r.flatMap((p) => [p.x, ...(p.spaces ?? []).map((s) => s[1])]), all = both.map(starts);
      const under = both.length >= 6 ? all[0].filter((a) => Math.abs(a - x) > 1 && all.filter((r) => r.some((b) => Math.abs(a - b) < 0.7)).length >= 0.7 * all.length).length : 0;
      if (both.length >= 6 && run.length >= 8 && under <= 3 && ends.length >= 0.7 * both.length && first >= 0.25 * both.length) for (const r of ends) for (const p of r) {
        const s = p.spaces?.find((s) => Math.abs(s[1] - from(r)) < 0.01);
        if (s && !p.gaps?.some((g) => g[1] === s[1] && g[2])) p.gaps = [...(p.gaps ?? []).filter((g) => g[1] !== s[1]), [s[0], s[1], true] as [number, number, boolean]].sort((a, b) => a[0] - b[0]);
      }
      run = [];
    };
    for (const r of rows) {
      const size = r[0].size, c = x - 0.12 * size, last = run[run.length - 1];
      if (last && last[0].y - r[0].y > 3 * size) close();
      if (r.some((p) => p.x < c && p.end > c && !p.spaces?.some((s) => s[0] <= c && s[1] >= c))) close(); else run.push(r);
    }
    close();
  }
}

/** A small raised or lowered letter stands in a line of its own: it goes back into the line it was set in. */
function raise(pieces: Piece[]): Piece[] {
  const small = pieces.filter((p) => p.end - p.x < 3 * p.size);
  const gone = new Set<Piece>();
  for (const p of small) {
    // the last short word of a note in small type is no raised letter: more lines of its size stand over or under it
    if (pieces.some((q) => q !== p && Math.abs(q.size - p.size) < 0.05 * p.size && Math.abs(q.y - p.y) > 0.7 * p.size && Math.abs(q.y - p.y) < 1.9 * p.size
      && (Math.abs(q.x - p.x) < 0.1 * p.size || Math.abs(q.end - p.end) < 0.1 * p.size || Math.abs(q.x + q.end - p.x - p.end) < 0.2 * p.size))) continue;
    const host = pieces.find((q) => q !== p && !gone.has(q) && q.size > 1.2 * p.size && p.y > q.foot && p.y < q.top - 0.2 * p.size
      && p.x < q.end + 0.6 * q.size && p.end > q.x - 0.3 * q.size && q.glyphs.length > p.glyphs.length);
    if (!host) continue;
    const at = host.glyphs.findIndex((g) => g.x > p.x + 0.1 * p.size);
    host.glyphs.splice(at < 0 ? host.glyphs.length : at, 0, ...p.glyphs);
    host.end = Math.max(host.end, p.end); host.x = Math.min(host.x, p.x);
    gone.add(p);
  }
  return gone.size ? pieces.filter((p) => !gone.has(p)) : pieces;
}

/** Dashed lines: eight strokes and more of one length on one line, all as far apart. `rules` go one way and are sorted by where they begin. */
function dashed(rules: Rule[]): Rule[] {
  const chains: { at: number; long: number; step: number; from: number; last: number; n: number }[] = [];
  for (const r of rules) {
    const long = r.to - r.from;
    if (long > 14) continue;
    const c = chains.find((c) => Math.abs(c.at - r.at) < 0.8 && Math.abs(c.long - long) < 0.25 * c.long + 0.3 && (c.step ? Math.abs(r.from - c.last - c.step) < 0.15 * c.step : r.from - c.last > long && r.from - c.last < 3.2 * long));
    if (c) { c.step ||= r.from - c.last; c.last = r.from; c.n++; } else chains.push({ at: r.at, long, step: 0, from: r.from, last: r.from, n: 1 });
  }
  return chains.filter((c) => c.n >= 8).map((c): Rule => ({ level: rules[0].level, at: c.at, from: c.from, to: c.last + c.long }));
}

/** The borders of cells are drawn one by one; end to end they make one rule. */
function joinRules(rules: Rule[]): Rule[] {
  const out: Rule[] = [];
  for (const level of [true, false]) {
    const open: Rule[] = [], own = rules.filter((r) => r.level === level).sort((a, b) => a.from - b.from);
    for (const r of [...own, ...dashed(own)].sort((a, b) => a.from - b.from)) {
      const o = open.find((o) => Math.abs(o.at - r.at) < 1.6 && r.from < o.to + 3);
      if (o) o.to = Math.max(o.to, r.to); else open.push({ ...r });
    }
    out.push(...open);
  }
  return out.filter((r) => r.to - r.from > 6);
}

interface Box { x0: number; x1: number; y0: number; y1: number }

/** Coloured panels that hold a part of the page's text, with other text beside them. Panels edge to edge, or with the rules of a table along them, are its cells. */
function panelsOf(panels: Rule[], ruled: Rule[], placed: Placed[]): Box[] {
  const all = panels.map((r): Box => ({ x0: r.from, x1: r.to, y0: r.panel!, y1: r.at }));
  if (!all.length || all.length > 60) return [];
  const ink = placed.filter((g) => !g.space), holds = all.map((b) => ink.filter((g) => g.x > b.x0 - 1 && g.end < b.x1 + 2 && g.y + 0.25 * g.size > b.y0 && g.y + 0.25 * g.size < b.y1).length);
  const met = (a: Box, b: Box) => (Math.abs(a.x1 - b.x0) < 4 || Math.abs(b.x1 - a.x0) < 4) && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > 0.7 * Math.min(a.y1 - a.y0, b.y1 - b.y0);
  const under = (a: Box, b: Box) => Math.abs(a.x0 - b.x0) < 3 && Math.abs(a.x1 - b.x1) < 3 && (Math.abs(a.y0 - b.y1) < 4 || Math.abs(b.y0 - a.y1) < 4);
  // a rule along its side that runs on past it: the coloured cell of a ruled table
  const cell = (b: Box) => ruled.some((r) => {
    const [x0, x1, y0, y1] = r.level ? [b.x0, b.x1, b.y0, b.y1] : [b.y0, b.y1, b.x0, b.x1];
    return (Math.abs(r.at - y0) < 3 || Math.abs(r.at - y1) < 3) && Math.min(r.to, x1) - Math.max(r.from, x0) > 0.7 * (x1 - x0) && (r.from < x0 - 10 || r.to > x1 + 10);
  });
  const room = Math.max(...ink.map((g) => g.end)) - Math.min(...ink.map((g) => g.x));
  // a small shaded note in the margin is a note
  const tiny = (b: Box) => b.x1 - b.x0 < 0.3 * room && new Set(ink.filter((g) => g.x > b.x0 - 1 && g.end < b.x1 + 2 && g.y > b.y0 && g.y < b.y1).map((g) => Math.round(g.y / 3))).size < 6;
  return all.filter((b, i) => holds[i] > 0 && !tiny(b) && holds[i] < 0.7 * ink.length && !cell(b) && !all.some((o) => o !== b && (met(o, b) || under(o, b)))
    // a border drawn as a panel under a panel: the inner one counts
    && !all.some((o, k) => o !== b && holds[k] === holds[i] && o.x0 >= b.x0 && o.x1 <= b.x1 && o.y0 >= b.y0 && o.y1 <= b.y1 && (k > i || o.x0 > b.x0 || o.x1 < b.x1 || o.y0 > b.y0 || o.y1 < b.y1)));
}
const inside = (p: Piece, b: Box) => (p.x + p.end) / 2 > b.x0 && (p.x + p.end) / 2 < b.x1 && p.y + 0.25 * p.size > b.y0 && p.y + 0.25 * p.size < b.y1;

/** Rules that touch make a table or a box; it is read by itself, and stands in the page as one thing. */
function boxesOf(pieces: Piece[], rules: Rule[], grounds: Box[] = []): Piece[] {
  if (rules.length > 3000) return pieces;
  const group = rules.map((_, i) => i), top = (i: number): number => (group[i] === i ? i : (group[i] = top(group[i])));
  const near = 3;
  for (let i = 0; i < rules.length; i++) for (let j = i + 1; j < rules.length; j++) {
    const a = rules[i], b = rules[j];
    if (a.level === b.level) continue;
    if (a.at > b.from - near && a.at < b.to + near && b.at > a.from - near && b.at < a.to + near) group[top(i)] = top(j);
  }
  const sets = new Map<number, Rule[]>();
  rules.forEach((r, i) => sets.set(top(i), [...(sets.get(top(i)) ?? []), r]));
  const boxes: { b: Box; set: Rule[]; ground?: boolean }[] = [...sets.values()].flatMap((set) => {
    const level = set.filter((r) => r.level), upright = set.filter((r) => !r.level);
    if (new Set(level.map((r) => Math.round(r.at / 3))).size < 2 || !upright.length) return [];
    // a table open at its sides still has its level rules to say how wide it is
    const b: Box = { x0: Math.min(...set.map((r) => (r.level ? r.from : r.at))), x1: Math.max(...set.map((r) => (r.level ? r.to : r.at))),
      y0: Math.min(...set.map((r) => (r.level ? r.at : r.from))), y1: Math.max(...set.map((r) => (r.level ? r.at : r.to))) };
    return [{ b, set }];
  }).concat(grounds.map((b) => ({ b, set: [], ground: true }))).sort((p, q) => (p.b.x1 - p.b.x0) * (p.b.y1 - p.b.y0) - (q.b.x1 - q.b.x0) * (q.b.y1 - q.b.y0)); // a box in a box first
  let left = pieces;
  for (const { b, set, ground } of boxes) {
    const mine = left.filter((p) => inside(p, b));
    // the frame of a panel, or the panel of a frame, that has been read already
    if (!mine.length || (mine.length === 1 && mine[0].block && ground)) continue;
    // a plain frame holds its text together, unless it is the frame of the whole page
    const block = cellsOf(mine, set, b) ?? (mine.length < 0.7 * left.length && (ground || set.length >= 4) ? flow(mine, b) : null);
    if (!block) continue;
    // the label of a box sits on its upper edge
    const label = left.filter((p) => !mine.includes(p) && p.top > b.y1 && p.foot < b.y1 && p.x > b.x0 - 2 && p.end < b.x1 + 2 && p.end - p.x < 0.8 * (b.x1 - b.x0) && p.top - p.foot < 0.5 * (b.y1 - b.y0));
    if (label.length) { block.unshift(...label.flatMap((p) => p.block ?? [{ glyphs: p.glyphs, left: b.x0, right: b.x1, apart: true }])); mine.push(...label); }
    const rest = left.filter((p) => !mine.includes(p));
    rest.push({ glyphs: [], block, x: b.x0, end: b.x1, y: b.y1, size: quantile(mine.map((p) => p.size), 0.5), top: b.y1, foot: b.y0 });
    left = rest;
  }
  return left;
}

/** Inside a ruled box: bands between level rules from the top down, cells between upright rules from the left. */
function cellsOf(pieces: Piece[], rules: Rule[], b: Box, banded = false): Line[] | null {
  const cutsOf = (level: boolean) => cutsIn(b, level);
  const cutsIn: Cuts = (b, level) => {
    const [lo, hi, from, to] = level ? [b.y0, b.y1, b.x0, b.x1] : [b.x0, b.x1, b.y0, b.y1];
    const at: number[] = [];
    for (const r of rules) if (r.level === level && r.at > lo + 3 && r.at < hi - 3 && r.from < from + 0.02 * (to - from) + 4 && r.to > to - 0.02 * (to - from) - 4) at.push(r.at);
    return at.sort((p, q) => p - q).filter((v, i) => !i || v - at[i - 1] > 3);
  };
  const bands = cutsOf(true);
  if (bands.length) {
    const edge = [b.y0, ...bands, b.y1], out: Line[] = [];
    for (let i = edge.length - 1; i > 0; i--) {
      const part = { ...b, y0: edge[i - 1], y1: edge[i] }, mine = pieces.filter((p) => inside(p, part) );
      if (mine.length) out.push(...(cellsOf(mine, rules, part, bands.length > 1) ?? order(mine, null)));
    }
    return out;
  }
  const walls = cutsOf(false);
  if (!walls.length) return null;
  const edge = [b.x0, ...walls, b.x1];
  const cells = edge.slice(1).map((x1, i) => ({ ...b, x0: edge[i], x1 })).map((part) => ({ part, mine: pieces.filter((p) => inside(p, part)) }));
  // a cell that is cut again by rules of its own (cells joined over several rows): each is read by itself
  const inner = cells.map((c) => (c.mine.length ? cellsOf(c.mine, rules, c.part) : null));
  const grid = inner.some((c) => c) ? gridOf(pieces, cells.map((c) => c.part), cutsIn) : null;
  if (grid) return grid;
  if (inner.some((c) => c)) return cells.flatMap((c, i) => inner[i] ?? (c.mine.length ? flow(c.mine, c.part) : []));
  if (cells.some((c) => c.mine.some((p) => p.block))) return cells.flatMap((c) => (c.mine.length ? flow(c.mine, c.part) : []));
  return rowsOf(cells.map((c) => c.mine), cells.map((c) => c.part.x1), banded);
}

type Cuts = (b: Box, level: boolean) => number[];

/**
 * A table with cells joined over several rows. The column cut most often says where the rows are; a tall cell comes
 * with the first of its rows. Null where the columns are cut at places of their own: those are tables side by side.
 */
function gridOf(pieces: Piece[], columns: Box[], cutsIn: Cuts): Line[] | null {
  const cuts = columns.map((c) => cutsIn(c, true)), finest = cuts.reduce((a, c) => (c.length > a.length ? c : a), []);
  if (cuts.some((c) => c.some((y) => !finest.some((f) => Math.abs(f - y) < 4)))) return null;
  const cellsIn = (b: Box, depth = 0): Box[] => {
    for (const level of [true, false]) {
      const at = depth < 8 ? cutsIn(b, level) : [];
      if (!at.length) continue;
      const edge = level ? [b.y0, ...at, b.y1] : [b.x0, ...at, b.x1];
      return edge.slice(1).flatMap((to, i) => cellsIn(level ? { ...b, y0: edge[i], y1: to } : { ...b, x0: edge[i], x1: to }, depth + 1));
    }
    return [b];
  };
  const rows: { top: number; cells: { x: number; mine: Piece[] }[] }[] = [];
  for (const b of columns.flatMap((c) => cellsIn(c)).sort((p, q) => q.y1 - p.y1)) {
    const mine = pieces.filter((p) => inside(p, b));
    if (mine.some((p) => p.block)) return null;
    let row = rows[rows.length - 1];
    if (!row || row.top - b.y1 > 4) rows.push((row = { top: b.y1, cells: [] }));
    if (mine.length) row.cells.push({ x: b.x0, mine });
  }
  return rows.filter((r) => r.cells.length).map((r) => {
    const cells = r.cells.sort((a, b) => a.x - b.x).map((c) => rowsBy(c.mine).map(glyphsOf));
    return { glyphs: cells.flat(2), cells };
  });
}

/** The text of one cell or one column: its lines run on at its own edges. */
function flow(pieces: Piece[], b?: { x0: number; x1: number }): Line[] {
  const lines = order(pieces, null), [left, right] = measure(pieces);
  return lines.map((l) => (l.cells || l.left !== undefined ? l : { ...l, left, right: b ? Math.max(right, b.x1 - 1.5 * (pieces[0]?.size ?? 0)) : right }));
}

/** The lines of a column, from the top. */
function rowsBy(pieces: Piece[]): Piece[][] {
  const rows: Piece[][] = [];
  for (const p of [...pieces].sort((a, b) => b.y - a.y || a.x - b.x)) {
    const row = rows[rows.length - 1];
    if (row && Math.abs(row[0].y - p.y) < 0.25 * Math.min(row[0].size, p.size)) row.push(p); else rows.push([p]);
  }
  for (const r of rows) r.sort((a, b) => a.x - b.x);
  return rows;
}
const glyphsOf = (row: Piece[]) => row.flatMap((p) => p.glyphs);

/**
 * Columns of a table without rules between its rows. In each column, a line that had to wrap runs on into the next
 * one: the line above had no room for its first word. What stands level in the columns then makes one row.
 */
function rowsOf(columns: Piece[][], edges: number[], banded: boolean): Line[] {
  const at = columns.map(rowsBy);
  if (at.some((c) => c.length > 80)) return columns.flatMap((c, i) => (c.length ? flow(c, { x0: 0, x1: edges[i] }) : []));
  const steps = at.flatMap((c) => c.slice(1).map((r, i) => (c[i][0].y - r[0].y) / r[0].size)).filter((v) => v > 0.8);
  const step = Math.min(1.9, 1.45 * Math.min(...steps, 1.9));
  interface Part { column: number; lines: Piece[][]; top: number; foot: number; close: boolean }
  // where one column plainly begins anew, a narrow column level with it (a number, a unit) that has no room to show it does so too
  const said: { y: number; size: number; anew: number; runsOn: number }[] = [];
  const room = (c: Piece[][], i: number, column: number) => { const last = c[i - 1][c[i - 1].length - 1]; return edges[column] - last.end - firstWord(c[i]) - 0.9 * last.size; };
  at.forEach((c, column) => c.forEach((r, i) => {
    let l = said.find((l) => Math.abs(l.y - r[0].y) < 0.25 * Math.min(l.size, r[0].size));
    if (!l) said.push((l = { y: r[0].y, size: r[0].size, anew: 0, runsOn: 0 }));
    if (i && room(c, i, column) >= 0) l.anew++; else if (i && c[i - 1][c[i - 1].length - 1].end - c[i - 1][0].x > 5 * r[0].size) l.runsOn++;
  }));
  // between level rules of its own a stretch is one row, unless line after line begins anew in it
  const one = banded && said.filter((l) => l.anew > 1).length < 2;
  const parts = at.flatMap((c, column) => {
    const out: Part[] = [];
    c.forEach((r, i) => {
      const above = c[i - 1], l = said.find((l) => Math.abs(l.y - r[0].y) < 0.25 * Math.min(l.size, r[0].size))!, close = !!above && above[0].y - r[0].y < step * r[0].size;
      const top = r[0].y + 0.65 * r[0].size, foot = r[0].y - 0.15 * r[0].size;
      if (close && room(c, i, column) < 0 && !(l.anew && l.anew >= l.runsOn)) { const o = out[out.length - 1]; o.lines.push(r); o.foot = foot; }
      else out.push({ column, lines: [r], top, foot, close });
    });
    return out;
  }).sort((a, b) => b.top - a.top);
  const rows: { foot: number; cells: Piece[][][] }[] = [];
  for (const p of parts) {
    const row = rows[rows.length - 1];
    // level with the row, or one more line of one of its cells with nothing beside it
    const alone = p.close && p.column > 0 && !parts.some((o) => o !== p && o.column !== p.column && o.top > p.foot && o.foot < p.top);
    if (row && (one || p.top > row.foot || alone)) { row.cells[p.column].push(...p.lines); row.foot = Math.min(row.foot, p.foot); }
    else { rows.push({ foot: p.foot, cells: columns.map(() => []) }); rows[rows.length - 1].cells[p.column].push(...p.lines); }
  }
  return rows.flatMap(({ cells: r }) => {
    const cells = r.filter((c) => c.length).map((c) => c.map(glyphsOf));
    // two long texts side by side in a frame are texts, not cells
    if (cells.some((c) => c.length > 8)) return r.flatMap((c, k) => (c.length ? flow(c.flat(), { x0: 0, x1: edges[k] }) : []));
    return [{ glyphs: cells.flat(2), cells }];
  });
}
/** Where the lines of a column begin and end, but for the few that hang out of it. */
const measure = (s: Piece[]): [number, number] => { const rows = rowsBy(s); return [quantile(rows.map((r) => r[0].x), 0.1), quantile(rows.map((r) => r[r.length - 1].end), 0.9)]; };
const width = (s: Piece[]) => Math.max(...s.map((p) => p.end)) - Math.min(...s.map((p) => p.x));
const firstWord = (row: Piece[]) => {
  const g = row[0].glyphs.filter((g, i, l) => !g.space || i > 0 && !l[i - 1].space);
  let end = row[0].x;
  for (const q of g) { if (q.space || q.x - end > 0.17 * q.size) break; end = Math.max(end, q.end); }
  return end - row[0].x;
};

/** The label of a clause, a word or a number in brackets: (चौदह), with the mark of a footnote and a quote before it or not. */
const isLabel = (row: Piece[]) => /^[\d*†‡]*["'‘’“”]*[([][\u0900-\u097FA-Za-z\d]{1,16}[)\]][.:]?$/.test(spoken(row));
/** Hanging labels at the left, each on the line of the first words of its clause. */
function labelled(L: Piece[], R: Piece[]): boolean {
  const mine = rowsBy(L.filter((p) => !p.block)), theirs = rowsBy(R.filter((p) => !p.block)), own = mine.filter(isLabel);
  return own.length >= 2 && own.length >= 0.7 * mine.length && own.filter((r) => theirs.some((t) => Math.abs(t[0].y - r[0].y) < 0.12 * r[0].size)).length >= 0.7 * own.length;
}

/** A narrow left side that goes on beside the text above or below the cut as well: notes in the margin, not a column. */
function besideAll({ above, parts, below }: { above: Piece[]; parts: Piece[][]; below: Piece[] }): boolean {
  if (parts.length !== 2 || parts.flat().some((p) => p.block)) return false;
  const [notes, text] = parts, [x0, x1] = measure(text), rest = [...above, ...below].filter((p) => !p.bar && !p.block), wide = 0.8 * (x1 - x0);
  if (width(notes) > 0.4 * (x1 - x0) || x1 - x0 < 18 * text[0].size) return false;
  const full = (s: Piece[]) => rowsBy(s.filter((p) => p.x > x0 - 0.3 * p.size)).filter((r) => Math.abs(r[0].x - x0) < 0.3 * r[0].size && r[r.length - 1].end - r[0].x > wide).length;
  // the lines of notes begin or end under each other, those of a caption under a picture are centred
  const all = [...notes, ...rest.filter((p) => p.end < x0)];
  if (!all.some((p) => [(q: Piece) => q.x, (q: Piece) => q.end].some((edge) => all.filter((q) => Math.abs(edge(q) - edge(p)) < 0.15 * p.size).length > 0.5 * all.length))) return false;
  return full(text) >= 3 && full(rest) >= 3 && rest.filter((p) => p.end < x0).length >= 2;
}

/**
 * A stretch of the page in reading order. Two blocks of running text side by side, or running text beside a table, are
 * read one after the other; anything else line by line from the top, each line from left to right.
 */
function order(pieces: Piece[], notes: Margin | null, depth = 0): Line[] {
  if (!pieces.some((p) => !p.bar)) return [];
  const cut = depth < 12 ? gutterOf(pieces) : null;
  if (cut && !(notes && besideAll(cut))) {
    const { above, parts, below } = cut;
    const side = (s: Piece[]) => { const [x0, x1] = measure(s); return order(s, null, depth + 1).map((l) => (l.cells || l.left !== undefined ? l : { ...l, left: x0, right: x1 })); };
    const [body, box] = parts.length === 2 && notes ? parts : [[], []], a = prose(body), last = rowsBy(body.filter((p) => !p.block)).pop();
    // a box or a narrow column at the right of running text: the paragraph beside it may go on below, so the box waits for its end
    if (last && a.lines >= 3 && a.full >= 0.6 && a.wide > 9 && below.some((p) => !p.bar) && (box.every((p) => p.block) || width(box) < 0.6 * width(body))) {
      notes!.notes.push({ lines: [], left: false, by: last[0].glyphs.find((g) => !g.space)!, text: side(box) });
      return [...order(above, notes, depth + 1), ...side(body), ...order(below, notes, depth + 1)];
    }
    return [...order(above, notes, depth + 1), ...parts.flatMap(side), ...order(below, notes, depth + 1)];
  }
  pieces = pieces.filter((p) => !p.bar);
  const rows = rowsBy(pieces.filter((p) => !p.block)).concat(pieces.filter((p) => p.block).map((p) => [p])).sort((a, b) => b[0].y - a[0].y);
  // boxes side by side go from the left, though one may begin a hair higher
  for (let i = 1; i < rows.length; i++) {
    const [a, b] = [rows[i - 1][0], rows[i][0]];
    if (a.block && b.block && b.end < a.x + 1 && Math.min(a.top, b.top) - Math.max(a.foot, b.foot) > 0.5 * Math.min(a.top - a.foot, b.top - b.foot)) { [rows[i - 1], rows[i]] = [rows[i], rows[i - 1]]; i = Math.max(0, i - 2); }
  }
  // a box never stands between the lines beside it: it waits for the last of them
  for (const row of rows.filter((r) => r[0].block)) {
    const b = row[0], i = rows.indexOf(row), clear = (r: Piece[]) => r.every((p) => p.end < b.x + 0.5 * p.size || p.x > b.end - 2);
    const level = (r: Piece[]) => !r[0].block && r[0].top < b.top + 0.3 * r[0].size && r[0].foot > b.foot - 0.3 * r[0].size;
    if (rows.filter((r) => level(r) && clear(r)).length < 2 || !rows.slice(i + 1).some((r) => level(r) && clear(r))) continue;
    let to = i;
    while (to + 1 < rows.length && !rows[to + 1][0].block && clear(rows[to + 1])) to++;
    rows.splice(to, 0, ...rows.splice(i, 1));
  }
  const body = notes ? asideOf(rows, notes) : rows;
  const out: Line[] = [];
  for (let i = 0; i < body.length; i++) {
    if (body[i][0].block) { out.push(...body[i][0].block!); continue; }
    const cells = wrappedRow(body, i);
    if (cells) { out.push({ glyphs: cells.cells.flat(2), cells: cells.cells }); i = cells.to; continue; }
    const row = body[i], gaps = row.slice(1).map((p, k) => p.x - row[k].end), far = gaps.filter((g, k) => g > row[k + 1].size);
    // a line stretched to its measure may be cut at every space of it, but they are all alike; in a table they are not
    const even = far.length > 2 && far.length === gaps.length && Math.max(...gaps) - Math.min(...gaps) < 0.15 * row[0].size;
    const wide = !even && (far.length > 1 || (far.length === 1 && row[gaps.indexOf(far[0])].end - row[0].x > 3 * row[0].size));
    out.push({ glyphs: glyphsOf(row), ...(wide ? { apart: true } : {}) });
  }
  return out;
}

/**
 * A row of a table without rules, one of whose cells runs over several lines: the lines that follow stand under some of
 * its cells and leave others empty, the first among them, and the line above each had no room for its first word.
 */
function wrappedRow(rows: Piece[][], i: number): { cells: Placed[][][]; to: number } | null {
  const head = rows[i];
  if (head.length < 2) return null;
  // a clause under its number word in brackets: the first words of its lines may stand under each other by chance
  if (isLabel([head[0]]) && /[\u0904-\u0939][^)\]]*[\u0904-\u0939]/.test(spoken([head[0]])) && head[2] && head[2].x - head[1].end < 0.8 * head[1].size) return null;
  const like = (r: Piece[]) => r.length === head.length && r.every((p, k) => Math.abs(p.x - head[k].x) < 1.2 * p.size || Math.abs(p.end - head[k].end) < 1.2 * p.size);
  // the same columns must come again: one line with a gap in it is no table
  const near = rows.slice(Math.max(0, i - 40), i + 41).filter((r) => !r[0].block);
  if (near.filter(like).length < 3) return null;
  const edge = head.map((p, k) => Math.max(...near.filter((r) => r.length === head.length && like(r)).map((r) => r[k].end)));
  const cells: Piece[][][] = head.map((p) => [[p]]);
  let to = i;
  for (let j = i + 1; j < rows.length; j++) {
    const r = rows[j], size = head[0].size;
    if (r[0].block || r.length >= head.length || rows[j - 1][0].y - r[0].y > 1.9 * size) break;
    const where = r.map((p) => head.findIndex((h, k) => Math.abs(p.x - h.x) < 1.2 * size && p.end < (head[k + 1]?.x ?? Infinity)));
    if (where.some((k) => k < 1) || new Set(where).size < where.length) break;
    const runsOn = where.every((k, n) => { const c = cells[k], last = c[c.length - 1][0]; edge[k] = Math.max(edge[k], r[n].end); return last && edge[k] - last.end < firstWord([r[n]]) + 1.2 * size; });
    if (!runsOn) break;
    where.forEach((k, n) => cells[k].push([r[n]]));
    to = j;
  }
  return to > i ? { cells: cells.map((c) => c.map(glyphsOf)), to } : null;
}

/** Lines that fill their column: the sign of running text. */
function prose(pieces: Piece[]): { lines: number; full: number; wide: number; x0: number; x1: number } {
  const rows = rowsBy(pieces.filter((p) => !p.block)).map((r) => ({ x: r[0].x, end: Math.max(...r.map((p) => p.end)), size: r[0].size, ink: sum(r.map((p) => p.end - p.x)) }));
  if (!rows.length) return { lines: 0, full: 0, wide: 0, x0: 0, x1: 0 };
  const x0 = quantile(rows.map((r) => r.x), 0.1), x1 = quantile(rows.map((r) => r.end), 0.85);
  const full = rows.filter((r) => r.ink > 0.8 * (x1 - x0)).length / rows.length;
  return { lines: rows.length, full, wide: sum(rows.map((r) => r.ink / r.size)) / rows.length, x0, x1 };
}

/** The best place to part a stretch of the page into a left and a right side that are read one after the other. */
function gutterOf(pieces: Piece[]): { above: Piece[]; parts: Piece[][]; below: Piece[] } | null {
  const text = pieces.filter((p) => !p.bar);
  if (text.length < 8 && !text.some((p) => p.block)) return null;
  const sorted = [...pieces].sort((a, b) => b.top - a.top);
  const xs = text.flatMap((p) => [p.x, ...(p.gaps ?? []).map((g) => g[1])]).sort((a, b) => a - b), spots: number[] = [];
  for (let i = 0; i < xs.length; ) { // left edges that several things share
    let j = i;
    while (j < xs.length && xs[j] - xs[i] < 6) j++;
    if (j - i >= 3 || pieces.some((p) => p.block && Math.abs(p.x - xs[i]) < 6)) spots.push(xs[i]);
    i = j;
  }
  let best: { from: number; to: number; x: number; worth: number; down: Piece[]; turns: Piece[][] | null } | null = null;
  for (const x of spots.slice(1)) {
    const down = sorted.filter((p) => !p.bar || (p.x < x - 1 && p.end > x + 1)).flatMap((p) => partAt(p, x));
    for (let from = 0; from < down.length; ) {
      if (down[from].x < x - 1 && down[from].end > x + 1) { from++; continue; }
      let to = from;
      while (to < down.length && !(down[to].x < x - 1 && down[to].end > x + 1)) to++;
      const [a, b] = trim(down, from, to, x), turns = numbered(down.slice(a, b), x) ?? zigzag(down.slice(a, b), x), worth = turns ? b - a : sides(down.slice(a, b), x);
      if (worth > (best?.worth ?? 0)) best = { from: a, to: b, x, worth, down, turns };
      from = to + 1;
    }
  }
  if (!best) return null;
  const { down, x } = best, block = down.slice(best.from, best.to), whole = (part: Piece[]) => [...new Set(part.map((p) => p.of ?? p))];
  // what stands level with the block but was cut off goes by its own height
  return { above: whole(down.slice(0, best.from)), parts: best.turns ?? halves(block, x), below: whole(down.slice(best.to)) };
}

/** What stands left of the gutter and right of it. A number hanging before a line of the right column goes with that column. */
function halves(block: Piece[], x: number): [Piece[], Piece[]] {
  const before = block.filter((p) => p.x < x - 1), wide = before.filter((p) => p.end - p.x > 3 * p.size || p.block);
  const edge = wide.length ? quantile(wide.map((p) => p.end), 0.8) : Infinity;
  const short = (from: number, p: Piece) => from > edge && p.end - from < 3 * p.size && x - p.end < 1.5 * p.size;
  const left: Piece[] = [], hangs: Piece[] = [];
  for (const p of before) {
    // the space before the number may be no wider than one between words, and the line of the left column end in it
    const s = p.block ? undefined : p.spaces?.find((s) => s[0] > p.x && s[0] < edge + 0.3 * p.size && short(s[1], p)), at = s ? p.glyphs.findIndex((g) => !g.space && g.x >= s[1] - 0.01) : -1;
    if (at > 0) { left.push({ ...p, glyphs: p.glyphs.slice(0, at), end: s![0] }); hangs.push({ ...p, glyphs: p.glyphs.slice(at), x: s![1] }); }
    else (p.block || !short(p.x, p) ? left : hangs).push(p);
  }
  // the page numbers of a list of contents are more than a few, and stay
  if (hangs.length > 0.25 * rowsBy(before.filter((p) => !p.block)).length) return [before, block.filter((p) => p.x >= x - 1)];
  return [left, [...hangs, ...block.filter((p) => p.x >= x - 1)]];
}

/** A line of two columns set so close that it was taken for one: cut in two at the gutter, if it has a gap there. */
function partAt(p: Piece, x: number): Piece[] {
  if (p.x >= x - 1 || p.end <= x + 1) return [p];
  // the number of an item hangs out of its column
  if (!p.block && x - p.x < 3 * p.size && p.glyphs.some((g) => !g.space && Math.abs(g.x - x) < 0.3 * p.size)) {
    const n = p.glyphs.filter((g) => !g.space && g.x < x - 0.3 * g.size);
    if (/^\(?\d{1,3}[.)]$/.test(spoken([{ ...p, glyphs: n }]))) return [{ ...p, x, of: p }];
  }
  if (!p.gaps) return [p];
  const gap = p.gaps.find(([a, b]) => a < x - 1 && b > x - 1);
  const at = gap ? p.glyphs.findIndex((g) => !g.space && g.x >= gap[1] - 0.01) : -1;
  if (at < 1) return [p];
  const half = (glyphs: Placed[], x: number, end: number): Piece => {
    const size = Math.max(...glyphs.map((g) => g.size)); // a note cut off a line is set smaller than the line
    return { ...p, glyphs, x, end, size, top: p.y + 0.75 * size, foot: p.y - 0.25 * size, of: p, gaps: p.gaps!.filter((g) => g[0] >= x && g[1] <= end), spaces: p.spaces?.filter((s) => s[0] >= x && s[1] <= end) };
  };
  return [half(p.glyphs.slice(0, at), p.x, gap![0]), half(p.glyphs.slice(at), gap![1], p.end)];
}

/** A short line of the text above or below may miss the gutter: it does not belong to the columns. */
function trim(down: Piece[], from: number, to: number, x: number): [number, number] {
  const side = (p: Piece) => (p.x < x - 1 ? 0 : 1);
  // a running head or foot: one line with a word at each end, set apart from the columns
  const wide = Math.max(...down.slice(from, to).map((p) => p.end)) - Math.min(...down.slice(from, to).map((p) => p.x));
  for (const end of [0, 1]) {
    const part = rowsBy(down.slice(from, to).filter((p) => !p.block)), row = part[end ? part.length - 1 : 0], next = part[end ? part.length - 2 : 1], more = part[end ? part.length - 3 : 2];
    if (!more || row.length < 2 || new Set(row.map(side)).size < 2 || sum(row.map((p) => p.end - p.x)) > 0.4 * wide) continue;
    if (Math.abs(row[0].y - next[0].y) < 1.15 * Math.abs(next[0].y - more[0].y)) continue;
    const ends = end ? down.slice(to - row.length, to) : down.slice(from, from + row.length);
    if (ends.every((p) => row.includes(p))) { if (end) to -= row.length; else from += row.length; }
  }
  // a line of its own over or under the columns, which only happens to have a space at the gutter: it runs on past the edge of the left column
  for (const end of [0, 1]) for (;;) {
    const part = rowsBy(down.slice(from, to).filter((p) => !p.block)), row = part[end ? part.length - 1 : 0], rest = (end ? part.slice(0, -1) : part.slice(1)).flat().filter((p) => !side(p));
    if (part.length < 4) break;
    const n = row.length, [a, b] = row.slice(-2);
    if (n < 2 || side(a) === side(b) || !rest.length || b.x - a.end > 1.1 * a.size || a.end < Math.max(...rest.map((p) => p.end)) + 0.5 * a.size) break;
    // the lines of a real column begin under each other; the words of a line set to full width do not
    if (!edged((end ? part.slice(0, -1) : part.slice(1)).map((r) => r.filter(side)).filter((r) => r.length))) break;
    const ends = end ? down.slice(to - n, to) : down.slice(from, from + n);
    if (!ends.every((p) => row.includes(p))) break;
    if (end) to -= n; else from += n;
  }
  // over the columns there may be more than one such thing: the short end of a paragraph, and then a signature
  for (const end of [0, 0, 0, 1]) for (let n = 1; n <= (end ? 4 : 6) && to - from > 6; n++) {
    // the last n lines on one side only, with a gap before them
    const part = end ? down.slice(to - n, to) : down.slice(from, from + n), rest = end ? down.slice(from, to - n) : down.slice(from + n, to);
    const rows = rowsBy(part.filter((p) => !p.block));
    if (new Set(part.map(side)).size > 1 || rows.length > 4 || (end && rows.length > 2)) continue;
    // three lines and more may be the first entries of the column, unless each begins further in
    if (rows.length > 2) { const at = quantile(rest.filter((p) => side(p) === side(part[0])).map((p) => p.x), 0.5); if (!rows.every((r) => r[0].x > at + 0.8 * r[0].size)) continue; }
    const other = rest.filter((p) => side(p) !== side(part[0])), own = rest.filter((p) => side(p) === side(part[0]));
    if (!other.length || !own.length) continue;
    const size = part[0].size;
    // the last stanza of a poem that runs on below the box beside it
    const box = end && other.every((p) => p.block) && !part.some((p) => p.block) && Math.abs(part[0].x - quantile(own.map((p) => p.x), 0.5)) < 1.5 * size;
    const gap = end ? Math.min(...own.map((p) => p.foot)) - Math.max(...part.map((p) => p.top)) : Math.min(...part.map((p) => p.foot)) - Math.max(...own.map((p) => p.top));
    const clear = end ? Math.min(...other.map((p) => p.foot)) >= Math.max(...part.map((p) => p.top)) - 0.3 * size : Math.max(...other.map((p) => p.top)) <= Math.min(...part.map((p) => p.foot)) + 0.3 * size;
    if (clear && (gap > (box ? 2 : 0.75) * size || !end && size > 1.15 * rest[0].size && gap > 0.2 * size)) { if (end) to -= n; else from += n; break; }
  }
  return [from, to];
}

/** Lines put together where no more than the usual space parts them: stanzas, or the paragraphs of a column. */
function groupsOf(pieces: Piece[]): Piece[][][] {
  const rows = rowsBy(pieces), steps = rows.slice(1).map((r, i) => rows[i][0].y - r[0].y);
  if (!steps.length) return rows.length ? [rows] : [];
  const step = quantile(steps, 0.3), out: Piece[][][] = [[rows[0]]];
  rows.slice(1).forEach((r, i) => { if (steps[i] > 1.35 * step) out.push([r]); else out[out.length - 1].push(r); });
  return out;
}

/** Two sides of verse: stanzas mostly of one length, and lines begun anew though the one above had room for more. */
function verses(L: Piece[], R: Piece[]): boolean {
  const a = stanzasOf(L), b = a && stanzasOf(R);
  // text that wraps never leaves that room, so a few such lines are proof
  return !!a && !!b && a.anew + b.anew >= Math.max(2, 0.12 * (a.of + b.of));
}
function stanzasOf(pieces: Piece[]): { anew: number; of: number } | null {
  const groups = groupsOf(pieces.filter((p) => !p.block)), rows = groups.flat();
  if (groups.length < 2 || rows.length < 4) return null;
  const lengths = groups.map((g) => g.length), usual = quantile(lengths, 0.5);
  if (usual < 2 || usual > 12 || lengths.filter((n) => n === usual).length < 0.6 * lengths.length) return null;
  const end = (r: Piece[]) => r[r.length - 1].end, edge = Math.max(...rows.map(end));
  let anew = 0, of = 0;
  for (const g of groups) for (let i = 1; i < g.length; i++) { of++; if (edge - end(g[i - 1]) > firstWord(g[i]) + 0.9 * g[i][0].size) anew++; }
  // words, not numbers set out in rows
  return sum(rows.map((r) => sum(r.map((p) => p.end - p.x)) / r[0].size)) / rows.length > 4.5 ? { anew, of } : null;
}

/**
 * The gaps between the rows of a table go across it. Where the gaps between one side's stanzas or items stand level
 * with lines the other side begins anew (not the rest of a cell that had to wrap), each side goes its own way.
 */
function unlike(L: Piece[], R: Piece[]): boolean {
  const own = [L, R].map((s) => { const groups = groupsOf(s.filter((p) => !p.block)); return { groups, rows: groups.flat() }; });
  const end = (r: Piece[]) => r[r.length - 1].end;
  if (own.some(({ rows }) => rows.length < 4 || sum(rows.map((r) => (end(r) - r[0].x) / r[0].size)) < 5 * rows.length)) return false;
  // lines of several pieces each, sums or answers set out in a grid, go across
  if (own.some(({ rows }) => rows.flat().length > 1.5 * rows.length)) return false;
  const anew = own.map(({ rows }) => { const edge = Math.max(...rows.map(end)); return rows.filter((r, i) => i > 0 && edge - end(rows[i - 1]) > firstWord(r) + 0.9 * r[0].size).map((r) => r[0].y); });
  let crossed = 0, all = 0;
  own.forEach(({ groups }, side) => {
    if (quantile(groups.map((g) => g.length), 0.5) < 2) return;
    const other = own[1 - side].rows, high = other[0][0].y, low = other[other.length - 1][0].y;
    for (let i = 1; i < groups.length; i++) {
      const above = groups[i - 1][groups[i - 1].length - 1][0], below = groups[i][0][0];
      if (above.y > high + 0.3 * above.size || below.y < low - 0.3 * below.size) continue; // nothing stands beside it
      all++;
      if (anew[1 - side].some((y) => y < above.y - 0.35 * above.size && y > below.y + 0.35 * below.size)) crossed++;
    }
  });
  return crossed >= 2 && crossed > 0.6 * all;
}

const DIGITS = "०१२३४५६७८९";
/** What a line says, as drawn, without its spaces; empty while the letters are not known. */
const spoken = (row: Piece[]) => glyphsOf(row).map((g) => g.say ?? "").join("").replace(/\s+/g, "").replace(/[०-९]/g, (d) => String(DIGITS.indexOf(d))).replace(/।।/g, "॥");
/** The number a stanza ends with, between dandas or after them. */
const stanzaNumber = (t: string) => { const m = /[।॥][([]?(\d{1,3})[)\]]?[।॥]?$/.exec(t); return m ? +m[1] : null; };
/** The number an item of a list begins with. */
const itemNumber = (t: string) => { const m = /^\(?(\d{1,3})[.)]/.exec(t); return m ? +m[1] : null; };

/**
 * Numbered stanzas, or the numbered items of a list, in two columns: the numbers say in which order they are read,
 * down each column, across, or by turns. Each stanza and each item stays whole.
 */
function numbered(block: Piece[], x: number): Piece[][] | null {
  if (block.some((p) => p.block)) return null;
  const sides = halves(block, x).map((s) => rowsBy(s));
  if (sides.some((s) => !s.length)) return null;
  for (const [of, ends] of [[stanzaNumber, true], [itemNumber, false]] as const) {
    const parts = sides.map((rows) => {
      const out: { n: number; own: Piece[] }[] = [], loose: Piece[] = [];
      for (const r of rows) {
        const n = of(spoken(r));
        if (ends) { loose.push(...r); if (n !== null) out.push({ n, own: loose.splice(0) }); }
        else if (n !== null) out.push({ n, own: [...loose.splice(0), ...r] });
        else (out[out.length - 1]?.own ?? loose).push(...r);
      }
      if (loose.length) { if (out.length) out[out.length - 1].own.push(...loose); else return []; }
      return out;
    });
    const all = parts.flat().sort((a, b) => a.n - b.n);
    if (parts.some((p) => !p.length) || all.length < (ends ? 3 : 4) || !all.every((p, i) => !i || p.n === all[i - 1].n + 1)) continue;
    // the numbers of each side must run down it, or they are something else
    if (parts.some((p) => p.some((q, i) => i > 0 && q.n < p[i - 1].n))) continue;
    // one list has one way to write its numbers, and more than one item on each side
    if (!ends && (parts.some((p) => p.length < 2) || new Set(all.map((p) => rowsBy(p.own).map(spoken).find((t) => itemNumber(t) === p.n)?.replace(/^(\(?)\d+(.).*$/, "$1$2"))).size > 1)) continue;
    // a list of names or sums set out in rows goes by its numbers all the same; so may short verse
    return all.map((p) => p.own);
  }
  return null;
}

/** Do most of these lines begin under each other, or at one of two indents? */
function edged(rows: Piece[][]): boolean {
  if (rows.length < 3) return false;
  const near = (from: Piece[][]) => from.map((r) => from.filter((q) => Math.abs(q[0].x - r[0].x) < 0.15 * r[0].size)).reduce((a, b) => (b.length > a.length ? b : a), []);
  const one = near(rows), two = near(rows.filter((r) => !one.includes(r)));
  return one.length + (two.length > 1 ? two.length : 0) >= 0.7 * rows.length;
}

/** Verse on both sides: each has lines that end with the double danda, and others that do not. */
function stopped(L: Piece[], R: Piece[]): boolean {
  const own = [L, R].map((s) => rowsBy(s.filter((p) => !p.block)));
  return edged(own[1]) && own.every((rows) => {
    if (rows.length < 3 || sum(rows.map((r) => sum(r.map((p) => p.end - p.x)) / r[0].size)) < 5 * rows.length) return false;
    const twice = rows.filter((r) => /॥/.test(spoken(r).slice(-12))).length;
    return twice >= 1 && twice <= 0.75 * rows.length;
  });
}

/**
 * Text that wraps on both sides: all lines begin at one edge, or hang from it, and most lines of the left side fill
 * their measure up to the gutter, which runs down the whole block. The names in a table end where they end.
 */
function wraps(L: Piece[], R: Piece[]): boolean {
  if ([...L, ...R].some((p) => p.block)) return false;
  return [L, R].every((s) => {
    const rows = rowsBy(s);
    if (rows.length < 5 || !edged(rows)) return false;
    // lines set to a measure end at one place to a hair; cells do not
    const size = rows[0][0].size, ends = rows.map((r) => r[r.length - 1].end), left = Math.min(...rows.map((r) => r[0].x));
    const [full, edge] = ends.map((e) => [ends.filter((o) => Math.abs(o - e) < 0.08 * size).length, e]).reduce((a, b) => (b[0] > a[0] ? b : a));
    if (edge - left < 7 * size || ends.some((e) => e > edge + 0.5 * size) || full < Math.max(3, 0.3 * rows.length)) return false;
    return rows.filter((r) => sum(r.map((p) => p.end - p.x)) < 0.75 * (r[r.length - 1].end - r[0].x)).length <= 0.2 * rows.length;
  });
}

/**
 * Two lists of names and addresses side by side, neither set to a measure: eight lines and more on each side, every one
 * in one piece from the same edge, and long. What stands in the cells of a table is shorter, on one side at least.
 */
function lists(L: Piece[], R: Piece[]): boolean {
  return [L, R].every((s) => {
    if (s.some((p) => p.block)) return false;
    const rows = rowsBy(s), size = rows[0]?.[0].size ?? 1, x = quantile(rows.map((r) => r[0].x), 0.5);
    return rows.length >= 8 && rows.filter((r) => r.length === 1).length >= 0.9 * rows.length && rows.filter((r) => Math.abs(r[0].x - x) < 0.15 * size).length >= 0.8 * rows.length
      && sum(rows.map((r) => (r[r.length - 1].end - r[0].x) / size)) / rows.length > 7;
  });
}

/**
 * Numbers here and there in a list set in columns: read down the columns they run on without a break, read along the
 * lines they do not.
 */
function runsDown(L: Piece[], R: Piece[]): boolean {
  if ([L, R].some((s) => s.some((p) => p.block) || rowsBy(s).length < 5)) return false;
  const of = (s: Piece[]) => s.flatMap((p) => { const n = itemNumber(spoken([p])); return n === null ? [] : [{ n, p }]; });
  const [l, r] = [of(L), of(R)], all = [...l, ...r].map((o) => o.n).sort((a, b) => a - b);
  if (!l.length || !r.length || all.length < 3 || all.some((n, i) => i > 0 && n !== all[i - 1] + 1) || Math.max(...l.map((o) => o.n)) > Math.min(...r.map((o) => o.n))) return false;
  const along = rowsBy([...l, ...r].map((o) => o.p)).flat().map((p) => itemNumber(spoken([p]))!);
  return along.some((n, i) => i > 0 && n < along[i - 1]);
}

/** Stanzas set now left, now right, each beginning about where the one before it ends: they are read from the top. */
function zigzag(block: Piece[], x: number): Piece[][] | null {
  if (block.some((p) => p.block)) return null;
  const all = [block.filter((p) => p.x < x - 1), block.filter((p) => p.x >= x - 1)].flatMap((s, side) => groupsOf(s).map((g) => {
    const own = g.flat();
    return { side, own, rows: g.length, top: Math.max(...own.map((p) => p.top)), foot: Math.min(...own.map((p) => p.foot)) };
  })).sort((a, b) => b.top - a.top);
  if (all.length < 3 || all.filter((g) => g.rows > 1).length < 3) return null;
  for (let i = 1; i < all.length; i++) {
    const [a, b] = [all[i - 1], all[i]];
    if (a.side === b.side || b.top - a.foot > 0.5 * Math.min(a.top - a.foot, b.top - b.foot)) return null;
  }
  return all.map((g) => g.own);
}

/** How surely two sides are read one after the other: 0 where they are the cells of a table, or one side is slight. */
function sides(block: Piece[], x: number): number {
  const [L, R] = halves(block, x);
  if (!L.length || !R.length || labelled(L, R)) return 0;
  // stanzas set further in, each below the one before, never stand beside anything: one column
  const beside = (p: Piece) => L.some((q) => q.top > p.foot + 0.1 * p.size && q.foot < p.top - 0.1 * p.size);
  if (R.filter(beside).length < 0.15 * R.length) return 0;
  const hi = Math.min(Math.max(...L.map((p) => p.top)), Math.max(...R.map((p) => p.top))), lo = Math.max(Math.min(...L.map((p) => p.foot)), Math.min(...R.map((p) => p.foot)));
  // gaps between words may happen to stand under each other; the edge of a column is sharp
  if (block.filter((p) => p.of && p.of.glyphs !== p.glyphs).length > 0.6 * 2 * Math.min(L.length, R.length)) {
    const at = quantile(R.map((p) => p.x), 0.5);
    if (R.length < 5 || R.filter((p) => Math.abs(p.x - at) < 0.15 * p.size).length < 0.6 * R.length) return 0;
  }
  const size = quantile(block.map((p) => p.size), 0.5);
  if (hi - lo < 3 * size) return 0; // hardly side by side
  const a = prose(L), b = prose(R), boxed = [L, R].map((s) => s.some((p) => p.block && p.top - p.foot > 3 * size));
  // notes in the margin: a narrow side that is mostly empty stays with the text it stands beside
  for (const [s, p, o] of [[L, a, b], [R, b, a]] as const) {
    if (p.x1 - p.x0 < 0.4 * (o.x1 - o.x0) && !s.some((q) => q.block) && p.lines < 0.6 * o.lines && sum(rowsBy(s).map((r) => 1.3 * r[0].size)) < 0.6 * (hi - lo)) return 0;
  }
  const runs = (p: typeof a) => p.lines >= 4 && p.wide > 9 && p.full >= 0.6;
  // lines of the shorter side that stand level with a line of the other
  const [few, many] = a.lines <= b.lines ? [L, R] : [R, L];
  const mine = rowsBy(few.filter((p) => !p.block && p.foot > lo - size && p.top < hi + size)), theirs = rowsBy(many.filter((p) => !p.block));
  const level = mine.length ? mine.filter((r) => theirs.some((t) => Math.abs(t[0].y - r[0].y) < 0.12 * size)).length / mine.length : 0;
  const worth = L.length + R.length;
  if (boxed[0] && boxed[1]) return worth;
  if (verses(L, R) || unlike(L, R) || stopped(L, R) || wraps(L, R) || lists(L, R) || runsDown(L, R)) return worth;
  if (boxed[0] || boxed[1]) return runs(boxed[0] ? b : a) || (boxed[0] ? b : a).lines >= 3 && level < 0.6 ? worth : 0;
  if (runs(a) && runs(b)) return worth;
  if (Math.min(a.lines, b.lines) < 4) return 0;
  if ((runs(a) || runs(b)) && level < 0.6 && Math.min(a.x1 - a.x0, b.x1 - b.x0) > 5 * size) return worth;
  // neither fills its lines, but both go their own way: lists, verses, addresses in another size
  if (level < 0.45 && Math.min(a.wide, b.wide) > 5 && Math.min(a.lines, b.lines) >= 8) return worth;
  return level < 0.25 && Math.min(a.wide, b.wide) > 4 ? worth : 0;
}

/**
 * Notes set in the margin stand level with lines of the body, and would be read into the middle of its paragraphs.
 * They are taken out here, and come back whole before the paragraph (a note on the left) or after it (on the right).
 * A number or a star that hangs before its line is no note: it is short, and stays.
 */
function asideOf(rows: Piece[][], margin: Margin): Piece[][] {
  const all = rows.flat().filter((p) => !p.block);
  if (!all.length) return rows;
  const span = Math.max(...all.map((p) => p.end)) - Math.min(...all.map((p) => p.x));
  const wide = all.filter((p) => p.end - p.x > 0.45 * span && p.end - p.x > 12 * p.size);
  const own = wide.length < 4 ? null : { left: quantile(wide.map((p) => p.x), 0.1), right: quantile(wide.map((p) => p.end), 0.9) };
  // where most full lines are cut before their last word, the measure ends where those words do
  if (own) {
    const last = all.filter((p) => p.end > own.right + 0.5 * p.size && p.x < own.right + 1.5 * p.size && p.end < own.right + 5 * p.size && wide.some((q) => q.end < p.x && p.x - q.end < 1.5 * p.size && Math.abs(q.y - p.y) < 0.12 * p.size && Math.abs(q.size - p.size) < 0.08 * p.size));
    const ends = last.filter((p) => last.filter((q) => Math.abs(q.end - p.end) < 0.08 * p.size).length >= 2 && wide.some((q) => Math.abs(q.end - p.end) < 0.08 * p.size));
    if (ends.length) own.right = Math.max(...ends.map((p) => p.end));
  }
  if (own && (!margin.body || own.right - own.left > margin.body.right - margin.body.left)) margin.body = own;
  const like = (b: Body | null) => (b && all.some((p) => Math.abs(p.x - b.left) < 0.3 * p.size) && all.every((p) => p.x > b.right || p.end < b.left || p.end < b.right + 0.5 * p.size) ? b : null);
  const body = own ?? like(margin.near) ?? null;
  if (!body) return rows;
  const { left, right } = body, room = right - left;
  // the first or last word of a stretched line, which a wide space sets apart from it, is no note
  const tied = new Set<Piece>();
  // but the lines of a note begin under each other, or end so when they stand at the left, and not each has text close beside it
  // at a space like those of the line
  const free = (p: Piece) => {
    const out = p.end < left, row = all.filter((q) => q !== p && Math.abs(q.y - p.y) < 0.12 * p.size && (out ? q.x >= p.end - 0.1 * p.size : q.end <= p.x + 0.1 * p.size)).sort((a, b) => a.x - b.x);
    const next = out ? row[0] : row[row.length - 1], gap = next && (out ? next.x - p.end : p.x - next.end);
    if (!next || gap! >= p.size) return true;
    const ink = row.flatMap((q) => q.glyphs).filter((g) => !g.space), own = ink.slice(1).map((g, i) => g.x - ink[i].end).filter((d) => d > 0.15 * p.size);
    return own.length > 0 && gap! > 1.3 * Math.max(...own) + 0.05 * p.size;
  };
  const under = (p: Piece) => {
    const out = p.end < left;
    if (room < 18 * p.size || out && wide.some((q) => Math.abs(q.x - p.x) < 0.3 * p.size)) return false;
    // where the numbers and bullets of a list hang, the lines of the text begin
    if (out && all.filter((q) => Math.abs(q.x - p.x) < 0.1 * p.size && q.end - q.x < 1.2 * q.size).length >= 2) return false;
    const same = all.filter((q) => q.end - q.x < 0.4 * room && (out ? q.end < left && (Math.abs(q.x - p.x) < 0.1 * p.size || Math.abs(q.end - p.end) < 0.1 * p.size) : q.x > right && Math.abs(q.x - p.x) < 0.1 * p.size));
    return same.length > 1 && same.some(free);
  };
  for (const row of rows) if (!row[0].block) {
    const near = (a: Piece, b: Piece) => !under(a.end < left ? a : b) && b.x - a.end < a.size && Math.abs(a.y - b.y) < 0.12 * a.size && Math.abs(a.size - b.size) < 0.08 * a.size;
    for (let i = row.length - 2; i >= 0; i--) if (row[i].end < left && near(row[i], row[i + 1]) && (row[i + 1].end > left || tied.has(row[i + 1]))) tied.add(row[i]);
    for (let i = 1; i < row.length; i++) if (row[i].x > right && near(row[i - 1], row[i]) && (row[i - 1].x < right || tied.has(row[i - 1]))) tied.add(row[i]);
  }
  const sideOf = (p: Piece) => (p.block || tied.has(p) || p.end - p.x > 0.4 * room ? 0 : p.end < left - 0.2 * p.size ? -1 : p.x > right + 0.2 * p.size ? 1 : 0);
  const blocks: { side: number; pieces: Piece[] }[] = [];
  // the page numbers of a list of contents: short, one under another at the right, each level with a line. They stay in their lines
  const listed = new Set<Piece>(), short = all.filter((p) => sideOf(p) === 1 && p.end - p.x < 3 * p.size && p.glyphs.filter((g) => !g.space).length <= 5);
  const levels = short.filter((p) => all.some((q) => q !== p && !sideOf(q) && Math.abs(q.y - p.y) < 0.25 * p.size));
  for (const at of [(p: Piece) => p.end, (p: Piece) => p.x]) {
    const own = levels.filter((p) => levels.filter((q) => Math.abs(at(q) - at(p)) < 0.3 * p.size).length >= Math.max(4, 0.5 * short.length));
    if (own.length >= 0.7 * all.filter((p) => sideOf(p) === 1).length) for (const p of levels) listed.add(p);
  }
  // the last column of a table without rules: level with its rows, in their type, and the cells beside it end where they end, not at one measure
  const texts = rowsBy(all.filter((p) => !sideOf(p))), stops = texts.map((r) => r[r.length - 1].end);
  const set = Math.max(0, ...stops.map((e) => stops.filter((o) => Math.abs(o - e) < 0.08 * all[0].size).length)) >= Math.max(3, 0.2 * stops.length);
  const cells = all.filter((p) => sideOf(p) === 1), inRow = cells.filter((p) => all.some((q) => !sideOf(q) && Math.abs(q.y - p.y) < 0.12 * p.size && Math.abs(q.size - p.size) < 0.08 * p.size));
  if (!set && inRow.length >= 4 && inRow.length >= 0.45 * cells.length && inRow.length >= 0.45 * texts.length && cells.filter((p) => Math.abs(p.x - inRow[0].x) < 0.3 * p.size).length >= 0.7 * cells.length) for (const p of cells) listed.add(p);
  for (const side of [-1, 1]) {
    const mine = all.filter((p) => sideOf(p) === side && !listed.has(p)).sort((a, b) => b.y - a.y || a.x - b.x);
    let last: Piece | undefined;
    for (const p of mine) {
      if (last && last.y - p.y < 1.9 * Math.max(p.size, last.size)) blocks[blocks.length - 1].pieces.push(p); else blocks.push({ side, pieces: [p] });
      last = p;
    }
  }
  const taken = new Set<Piece>(), text = rowsBy(all.filter((p) => !sideOf(p)));
  // the label of a clause belongs to the line on its own baseline
  for (let i = blocks.length - 1; i >= 0; i--) if (blocks[i].side < 0) {
    const rest = rowsBy(blocks[i].pieces).filter((r) => !isLabel(r) || !text.some((t) => Math.abs(t[0].y - r[r.length - 1].y) < 0.12 * t[0].size)).flat();
    if (!rest.length) blocks.splice(i, 1); else blocks[i].pieces = rest;
  }
  // the number of a clause or the bullet of an item may hang in the same margin, under a note: it stays with its line
  for (const b of blocks) if (b.side < 0 && b.pieces.length > 1) {
    const rest = b.pieces.filter((p) => !/^(?:[[(]*\d{1,3}[\u0904-\u0939A-Z]{0,2}[.)\]]+|[•●▪■◆❖❑➢✓])$/.test(spoken([p])) || !text.some((r) => Math.abs(r[0].y - p.y) < 0.5 * p.size));
    if (rest.length) b.pieces = rest;
  }
  // one note close under another: the second stands level with the first line of the next clause
  for (let i = 0; i < blocks.length; i++) {
    const { side, pieces: own } = blocks[i], steps = own.slice(1).map((p, k) => own[k].y - p.y).filter((d) => d > 0.5 * own[0].size);
    if (steps.length < 1) continue;
    const at = own.findIndex((p, k) => {
      const down = k ? own[k - 1].y - p.y : 0;
      if (down < 0.5 * p.size) return false;
      const j = text.findIndex((r) => Math.abs(r[0].y - p.y) < 0.5 * p.size);
      if (j < 1) return false;
      const row = text[j], last = text[j - 1][text[j - 1].length - 1], clause = /^\(?\d{1,3}[-–—.)(]/.test(spoken(row));
      const anew = clause || (row[0].x > left + 1.2 * row[0].size && right - last.end > firstWord(row) + 0.9 * row[0].size);
      // the lines of a note are not set evenly to the point
      const usual = quantile(steps.filter((d) => d !== down), 0.5) ?? steps[0];
      // the number of a sub-section stands in the text of its section, whose note goes on beside it
      return anew && ((clause && !/^\(/.test(spoken(row))) || down > 1.2 * usual);
    });
    if (at > 0) blocks.splice(i, 1, { side, pieces: own.slice(0, at) }, { side, pieces: own.slice(at) });
  }
  /** Names of speakers, terms of a list: each in the type of the text and level with a line of it, mostly one that begins anew. */
  const labels = (block: Piece[]) => {
    if (block.length < 2) return false;
    let anew = 0, numbered = 0, was = -2;
    for (const p of block) {
      const i = text.findIndex((r) => Math.abs(r[0].y - p.y) < 0.12 * p.size && Math.abs(r[0].size - p.size) < 0.08 * p.size);
      if (i < 0) return false;
      const last = text[i - 1]?.[text[i - 1].length - 1];
      // the name of a speaker, with its dash or colon, stands before what is said, in one line or many
      const starts = !last || /[\u0900-\u097F\ue000-\ue0ff][:ः]?[-–—:]$/.test(spoken([p])) || right - last.end > firstWord(text[i]) + 0.9 * p.size;
      // a second line right under the first, beside a line that goes on, is the note going on
      if (p !== block[0] && !starts && i === was + 1 && room > 18 * p.size) return false;
      if (p !== block[0] && last && starts) anew++;
      if (/^[[(]*\d{1,3}[\u0904-\u0939]?[-–—.)(]/.test(spoken(text[i]))) numbered++;
      was = i;
    }
    if (numbered >= 0.5 * block.length) return false;
    return anew >= 0.5 * (block.length - 1);
  };
  // a note in a frame of its own
  for (const p of rows.flat()) if (p.block && p.end - p.x < 0.4 * room && (p.end < left + 0.1 * p.size || p.x > right - 0.1 * p.size) && p.block.every((l) => !l.cells)) {
    const top = p.block[0].glyphs[0].y;
    const beside = all.filter((q) => !sideOf(q) && q.end - q.x > 3 * q.size).sort((a, b) => Math.abs(a.y - top) - Math.abs(b.y - top))[0];
    if (!beside || Math.abs(beside.y - top) > 1.5 * beside.size || p.top - p.foot > 0.5 * (all[0].y - all[all.length - 1].y)) continue;
    taken.add(p);
    margin.notes.push({ lines: p.block.map((l) => l.glyphs), left: p.end < left + 0.1 * p.size, by: beside.glyphs[0] });
  }
  for (const b of blocks) {
    if (b.side < 0 && labels(b.pieces)) continue;
    // a stop and a closing quote that hang out of the line are its own
    const said = spoken(b.pieces);
    if (said && /^[।॥|,.;:!?'"‘’“”)\]-]+$/.test(said)) continue;
    // a number well out in the right margin belongs to the page, not to the line
    const worded = (said.match(/[\u0904-\u0939]/g)?.length ?? 0) >= 4 && !/\d[.)]?$/.test(said);
    if (!worded && !(b.side > 0 && b.pieces.every((p) => p.x > right + p.size)) && !rowsBy(b.pieces).some((r) => r[r.length - 1].end - r[0].x > 2.6 * r[0].size && r.flatMap((p) => p.glyphs).filter((g) => !g.space).length > 3)) continue;
    // the line of the body level with its first line, or the next below
    const top = b.pieces[0].y;
    const beside = all.filter((p) => !sideOf(p) && p.end - p.x > 3 * p.size).sort((p, q) => Math.abs(p.y - top) - Math.abs(q.y - top))[0];
    if (!beside || Math.abs(beside.y - top) > 3 * beside.size) continue;
    for (const p of b.pieces) taken.add(p);
    const lines: Placed[][] = [];
    let y = NaN;
    for (const p of b.pieces) { if (Math.abs(p.y - y) < 0.3 * p.size) lines[lines.length - 1].push(...p.glyphs); else lines.push([...p.glyphs]); y = p.y; }
    margin.notes.push({ lines, left: b.side < 0, by: beside.glyphs[0] });
  }
  return taken.size ? rows.map((r) => r.filter((p) => !taken.has(p))).filter((r) => r.length) : rows;
}

interface Laid { x: number; end: number; y: number; size: number; page: number; first: number; line: Line }
/**
 * The lines of verse that begin a line of their own though the one before might have run on into them. Lines of verse
 * stand under each other, end where they end (text set to a measure ends at one place, again and again), and stay well
 * short of the measure of the page, or stand in stanzas of one length, or close with the double danda.
 */
function verseLines<T extends Laid>(done: T[], measure: (l: T) => [number, number]): Set<T> {
  const runs: T[][] = [];
  for (const l of done) {
    const run = runs[runs.length - 1], last = run?.[run.length - 1];
    const step = last ? last.y - l.y : 0, usual = run && run.length > 1 ? run[0].y - run[1].y : 1.9 * l.size;
    if (last && !l.line.cells && !last.line.cells && !l.line.apart && !last.line.apart && last.page === l.page && Math.abs(last.size - l.size) < 0.08 * l.size
      && Math.abs(last.x - l.x) < 0.2 * l.size && step > 0.5 * l.size && step < 1.25 * usual) run.push(l); else runs.push([l]);
  }
  const set = runs.filter((r) => r.length > 1), found = new Set<T[]>();
  // where the lines of a page's text end, set to its measure; a refrain that comes again counts once
  const ends = new Map<number, number[]>(), once = new Set<string>();
  for (const l of done) if (!l.line.cells) {
    const key = [l.page, l.x.toFixed(0), ...l.line.glyphs.map((g) => g.code)].join(" ");
    if (once.has(key)) continue;
    once.add(key); const e = ends.get(l.page); if (e) e.push(l.end); else ends.set(l.page, [l.end]);
  }
  const full = (l: T) => (ends.get(l.page) ?? []).filter((e) => Math.abs(e - l.end) < 0.08 * l.size).length >= Math.max(3, 0.1 * (ends.get(l.page)?.length ?? 0));
  const ragged = (r: T[]) => {
    if (r.some(full)) return false;
    const equal = Math.max(...r.map((l) => r.filter((o) => Math.abs(o.end - l.end) < 0.08 * l.size).length));
    return equal < Math.max(2, 0.35 * r.length);
  };
  const pages = new Map<number, T[][]>();
  for (const r of set) { const p = pages.get(r[0].page); if (p) p.push(r); else pages.set(r[0].page, [r]); }
  for (const own of pages.values()) {
    const alike = new Map<number, number>();
    for (const r of own) if (r.length <= 8) alike.set(r.length, (alike.get(r.length) ?? 0) + 1);
    for (const r of own) {
      if (!ragged(r)) continue;
      const [left, right] = measure(r[0]), edge = Math.max(...r.map((l) => l.end)), size = r[0].size;
      const room = r.slice(1).filter((l, i) => edge - r[i].end > l.first + 0.3 * size).length;
      const wide = r.reduce((s, l) => s + l.end - l.x, 0) / r.length;
      if (wide < 5 * size) continue;
      const says = r[r.length - 1].line.glyphs.map((g) => g.say ?? "").join("").replace(/\s+/g, "").slice(-8);
      const stanzas = r.length <= 8 && (alike.get(r.length) ?? 0) >= 3 && alike.get(r.length)! >= 0.5 * own.length;
      if (edge < left + 0.75 * (right - left) || (stanzas && (room >= 0.25 * (r.length - 1) || r.length < 4)) || (r.length <= 8 && /॥|।।/.test(says))) found.add(r);
    }
    // where most of a page is verse, the rest of what stands so is verse too
    const lines = (l: T[][]) => l.reduce((s, r) => s + r.length, 0), sure = own.filter((r) => found.has(r));
    if (lines(sure) >= 0.5 * lines(own)) for (const r of own) if (r.length <= 8 && ragged(r)) found.add(r);
  }
  // four lines and more that each end in a danda are verses or examples, however full they are
  const stops: T[] = [];
  for (let i = 0, j = 0; i <= done.length; i++) {
    const l = done[i], ends = l && !l.line.cells && /[।॥]$/.test(l.line.glyphs.map((g) => g.say ?? "").join("").trimEnd());
    if (ends && (i === j || (l.page === done[i - 1].page && done[i - 1].y - l.y > 0 && done[i - 1].y - l.y < 2.2 * l.size))) continue;
    if (i - j >= 4) stops.push(...done.slice(j, i), ...(l ? [l] : []));
    j = ends ? i : i + 1;
  }
  // verse begins a line of its own, and so does what follows it
  return new Set([...stops, ...runs.flatMap((r, i) => (found.has(r) ? r : i > 0 && found.has(runs[i - 1]) ? [r[0]] : []))]);
}

/** Gaps to spaces, then lines that run on to paragraphs. */
export function toParagraphs(lines: Line[], beside: Aside[]): Glyph[][] {
  // a space partly under the ink before it, and wide enough to be seen: a real one, unless that letter always has it, or the ink is of a letter further back (ka, whose signs stand under its arm)
  const seen = (l: Placed[], i: number) => { const g = l[i], next = l[i + 1]; return g.space && !!next && !next.space && next.x > g.x + 0.2 * g.size && l[i - 1].end - l[i - 1].x > 0.1 * g.size && next.x > l[i - 1].ink + 0.07 * g.size; };
  const times = new Map<string, [number, number]>();
  for (const l of lines) for (const c of l.cells ? l.cells.flat() : [l.glyphs]) for (let i = 1; i < c.length; i++) if (!c[i - 1].space) { const k = c[i - 1].font + "\n" + c[i - 1].code, t = times.get(k) ?? [0, 0]; t[1]++; if (c[i].space) t[0]++; times.set(k, t); }
  const filled = new Set([...times].filter(([, [s, all]]) => all < 5 || s > 0.6 * all).map(([k]) => k));
  // the gap that a letter always leaves after it (some fonts give ka less room than it takes) is no space
  const steps = new Map<string, number[]>();
  for (const l of lines) for (const c of l.cells ? l.cells.flat() : [l.glyphs]) for (let i = 1; i < c.length; i++) if (!c[i].space && !c[i - 1].space) { const k = c[i - 1].font + "\n" + c[i - 1].code, d = (c[i].x - c[i - 1].end) / c[i].size, v = steps.get(k); if (v) v.push(d); else steps.set(k, [d]); }
  const usual = new Map([...steps].filter(([, v]) => v.length >= 5).map(([k, v]) => [k, quantile(v, 0.8)]));
  const spaced = (l: Placed[]): Glyph[] => {
    const out: Glyph[] = [];
    let end = NaN, ink = NaN, thin = false;
    for (let i = 0; i < l.length; i++) {
      const g = l[i], gap = g.x - Math.max(end, ink), next = l[i + 1];
      // an empty code that takes next to no room (a joiner, a filler: real spaces take 0.13 em and more), or stands under the ink of the letter before it, is no space
      if (g.space && next && !next.space && next.x < g.x + 0.11 * g.size) continue;
      if (g.space && g.end <= ink + 0.12 * g.size && !(i > 0 && ink <= l[i - 1].ink + 0.001 && seen(l, i) && !filled.has(l[i - 1].font + "\n" + l[i - 1].code))) { thin ||= g.end > g.x + 0.15 * g.size && !filled.has(l[i - 1]?.font + "\n" + l[i - 1]?.code); end = Math.max(end, g.end); continue; }
      const already = out.length > 0 && out[out.length - 1].code === -1;
      if (g.space) { if (!already && out.length && (g.end - g.x > 0.08 * g.size || gap > 0.08 * g.size)) out.push({ font: g.font, code: -1, x: g.x, y: g.y, size: g.size, page: g.page }); }
      else {
        if (!already && out.length && gap > 0.17 * g.size) out.push({ font: g.font, code: -1, gap: true, x: end, y: g.y, size: g.size, page: g.page });
        const own = i > 0 && !l[i - 1].space ? usual.get(l[i - 1].font + "\n" + l[i - 1].code) : undefined;
        thin ||= own !== undefined && (g.x - l[i - 1].end) / g.size > own + 0.1;
        out.push({ font: g.font, code: g.code, x: g.x, y: g.y, size: g.size, page: g.page, ...(thin && out.length && out[out.length - 1].code !== -1 ? { thin } : {}) });
      }
      if (!g.space) thin = false;
      end = Number.isNaN(end) || g.space ? g.end : Math.max(end, g.end);
      if (!g.space) ink = Number.isNaN(ink) ? g.ink : Math.max(ink, g.ink);
    }
    while (out.length && out[out.length - 1].code === -1) out.pop();
    return out;
  };
  const joinTo = (p: Glyph[], l: Glyph[], turn = true) => { if (l.length) p.push(...(p.length ? [turn ? { font: l[0].font, code: -1, turn } : { font: l[0].font, code: -1 }] : []), ...l); };
  const own = (l: Line) => {
    let out: Glyph[] = [];
    if (l.cells) for (const c of l.cells) { const cell: Glyph[] = []; for (const line of c) joinTo(cell, spaced(line)); joinTo(out, cell, false); }
    else out = spaced(l.glyphs);
    const seen = l.glyphs.filter((g) => !g.space);
    return { out, first: seen.length ? firstWord([{ glyphs: l.glyphs, x: seen[0].x } as Piece]) : 0, x: seen[0]?.x ?? 0, end: Math.max(...seen.map((g) => g.end)), y: seen[0]?.y ?? 0, size: Math.max(...seen.map((g) => g.size)), page: seen[0]?.page, line: l };
  };
  const done = lines.map(own).filter((l) => l.out.length);
  const main = done.filter((l) => l.line.left === undefined && !l.line.cells), of = main.length ? main : done;
  // each page has its own edges; one with short lines only is as wide as the others are
  const pages = new Map<number, typeof done>();
  for (const l of of) { const p = pages.get(l.page); if (p) p.push(l); else pages.set(l.page, [l]); }
  // (a few words in the margin beside a few lines are no edge: then the edges are those of the long lines)
  const edgesOf = (l: typeof done): [number, number] => {
    const a = quantile(l.map((o) => o.x), 0.1), b = quantile(l.map((o) => o.end), 0.9), long = l.filter((o) => o.end - o.x > 0.6 * (b - a));
    const at = (v: (o: (typeof done)[number]) => number, edge: number, own: typeof done) => own.filter((o) => Math.abs(v(o) - edge) < 0.3 * o.size).length;
    const x = quantile(long.map((o) => o.x), 0.1), end = quantile(long.map((o) => o.end), 0.9);
    const stray = (v: (o: (typeof done)[number]) => number, edge: number, mine: number) => long.length >= 4 && at(v, edge, l) < 2 && at(v, mine, long) >= 4;
    return [stray((o) => o.x, a, x) ? Math.max(a, x) : a, stray((o) => o.end, b, end) ? Math.min(b, end) : b];
  };
  const edges = new Map([...pages].map(([page, l]) => [page, edgesOf(l)] as const));
  const width = quantile([...pages].flatMap(([page, l]) => { const [a, b] = edges.get(page)!; return l.map(() => b - a); }), 0.5);
  const paras: Glyph[][] = [];
  const noteOf = (n: Aside) => { if (n.text) return toParagraphs(n.text, []); const p: Glyph[] = []; for (const l of n.lines) joinTo(p, spaced(l)); return [p]; };
  const atLine = new Map<Placed, Aside[]>();
  for (const n of beside) atLine.set(n.by, [...(atLine.get(n.by) ?? []), n]);
  const verse = verseLines(done, (l) => { const [a, b] = edges.get(l.page) ?? [l.x, l.end]; return [a, Math.max(b, a + width)]; });
  const said = (l: Line) => l.cells ? "" : l.glyphs.slice(0, 12).map((g) => g.say ?? "").join("").replace(/\s+/g, "").replace(/[०-९]/g, (d) => String(DIGITS.indexOf(d)));
  let prev: (typeof done)[number] | null = null, start = 0, after: Glyph[][] = [], number = NaN;
  for (const l of done) {
    const edge = (o: typeof l) => { const [a, b] = edges.get(o.page) ?? [o.x, o.end]; return [o.line.left ?? a, o.line.right ?? Math.max(b, a + width)]; };
    const [left, right] = edge(l), [pl, pr] = prev ? edge(prev) : [0, 0];
    // a bullet begins an item however full the line before is, and so does the number that follows that of the paragraph
    const starts = said(l.line), n = itemNumber(starts), item = /^[•●▪■◆❖❑➢✓]/.test(starts) || (n !== null && n === number + 1);
    const goes = prev && !item && !verse.has(l) && !l.line.cells && !prev.line.cells && !l.line.apart && !prev.line.apart && (prev.page !== l.page || (l.line.left === undefined) === (prev.line.left === undefined) || prev.line.left !== undefined && l.line.left === undefined && Math.abs(pl - left) < 0.5 * l.size)
      && pr - prev.end < Math.min(l.first + 0.6 * l.size, 0.3 * (pr - pl)) && Math.abs(prev.size - l.size) < 0.08 * l.size
      && l.x < left + 0.03 * (right - left) + 0.5 * l.size && (prev.page !== l.page || prev.y - l.y < 2.6 * l.size);
    if (goes) joinTo(paras[paras.length - 1], l.out);
    else { paras.push(...after); after = []; start = paras.length; paras.push(l.out); number = n ?? NaN; }
    if (beside.length) for (const g of l.line.glyphs) for (const n of atLine.get(g) ?? []) {
      const own = noteOf(n);
      if (n.left) { paras.splice(start, 0, ...own); start += own.length; } else after.push(...own);
    }
    prev = l;
  }
  paras.push(...after);
  return paras;
}
