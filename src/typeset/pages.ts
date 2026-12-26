/* The page breaker: every page break of a section chosen at once, together with how long each paragraph is set.
   A section is a column of items — paragraphs (which may stand in one of several settings, a line longer or
   shorter) and blocks that never divide (a heading, a figure, an ornament) — with spaces between them, some of which
   may give a little. Every page start reached so far is carried on to every page end it allows, and the cheapest
   chain of pages wins (dynamic programming; after Plass, "Optimal Pagination Techniques", 1981, and Mittelbach,
   "A General Framework for Globally Optimized Pagination", 2016). What it weighs: facing pages of one section end
   level; a page is full, or its pair is short together by a line; no paragraph leaves fewer than three lines behind
   or ahead (two at a high price); no page turned on a hyphen; a last page with something on it; and what each
   paragraph's setting itself costs (lines.ts). Pure and deterministic. Lengths are in px. */
import type { TypesetOptions } from './config.js';
import { pageNotes, type NoteRoom, type PageNotes } from './notes.js';

export interface Variant {
  lines: number;
  /** The setting's own cost (lines.ts); only differences between an item's variants matter. */
  cost: number;
  /** For each line, whether it ends in a hyphen; left out for a block. */
  hyphens?: boolean[];
  /** For each line, how many note references stand in it; left out when it has none. */
  notes?: number[];
}

export interface Item {
  /** The space above it, when it does not start a page. */
  before: number;
  /** How much of that space may be added or taken to level a page. */
  stretch: number; shrink: number;
  /** The space stays when the item starts a page (the section's first page, or after a break the book asks for). */
  sink?: boolean;
  breakBefore: 'auto' | 'avoid' | 'page';
  /** Depth added when a page starts with it (the padding of a box that opens here), and depth added under the item
   *  above it when a page ends there. */
  head: number; foot: number;
  /** The same for a page break inside it. */
  splitHead: number; splitFoot: number;
  lineHeight: number;
  /** Never divided (a block): its one variant has one line, as high as the block. */
  whole: boolean;
  orphans: number; widows: number;
  /** The fewest lines that may ever stand above a page break inside it, whatever the cost (those beside a drop cap). */
  least?: number;
  /** One line that reads as the title of what follows, though the book does not mark it as a heading: best not left at
   *  a page's foot without two lines of that. */
  leads?: boolean;
  /** What stands beside it (a note in the margin, the box of a drop cap) reaches this far below its top; it must end on
   *  the same page. */
  beside?: number;
  variants: Variant[];
}

export interface PageSetup {
  /** The height of the page area, and the line pitch of the body text. */
  height: number; pitch: number;
  /** True when the section starts on a left-hand page (an even page number). */
  verso: boolean;
  /** Depth under the last item: the padding of the boxes that close there. */
  tail?: number;
  notes?: NoteRoom;
}

export interface Page {
  /** The first thing on it: an item, or a line inside one. */
  item: number; line: number;
  /** The space added to (or taken from) each item's `before` on this page. */
  give: Array<{ item: number; by: number }>;
  /** How far its content reaches, and how many lines short of a full page that is. */
  depth: number; short: number;
  /** True for the section's last page and a page ended by a break the book asks for. */
  open: boolean;
  notes: PageNotes | null;
}

export interface Paged {
  cost: number;
  /** The variant chosen for each item. */
  chosen: number[];
  pages: Page[];
}

/* The costs, beside lines.ts's: a line set at one and a half times its natural space costs about 1.2e4, at twice 6.6e5. */
export const COST = {
  uneven: 6e6, // facing pages that end a line apart
  short: 4e4, // a page one line short (its pair with it)
  few: 1e6, // two lines of a paragraph alone at a page's foot or head
  title: 2e5, // a line that reads as a title left at a page's foot: under what a stray or a gaping line costs, or a hole
  turn: 6e4, // a hyphen at the foot of a right-hand page
  hyphenFoot: 5e3, // … of a left-hand one
  lastPage: 3e4, // each line a last page is under the fewest wanted, squared
  give: 3e4, // a space moved by all it may
  noteGap: 2e4, // a line's worth of white above the notes, squared
  displaced: 3e7, // a note that cannot begin on its reference's page
  loose: 4e7, // a page that cannot be filled at all (what follows does not divide and does not fit)
  hole: 2e5, // … and each line it is short: little, so no paragraph is set badly to fill a hole by a line
  deep: 2e6, // … and each line past the first, up to `deepest`: two lines alone (`few`) cost less than a hole a line deeper
};
const deepest = 8; // past that a line costs a quarter: three of them two lines alone, but no paragraph is set badly to make twenty lines nineteen
const EPS = 0.35;
const unfilled = (lines: number): number => COST.loose * Math.min(1, Math.max(0.2, lines) ** 2) + COST.hole * lines + COST.deep * (Math.min(deepest, Math.max(0, lines - 1)) + Math.max(0, lines - 1 - deepest) / 4);

interface Pick { item: number; v: number; prev: Pick | null }
interface Combo { extra: number; cost: number; picks: Pick | null; reach: number } // reach: how far down what stands beside the items goes
interface State {
  cost: number; item: number; v: number; line: number;
  verso: boolean; short: number; // of the facing left-hand page; -1: nothing to match
  carry: Array<{ note: number; from: number }>;
  prev: State | null; picks: Pick | null; end: End | null;
}
interface End { depth: number; need: number; short: number; open: boolean; notes: PageNotes | null }

export function paginate(items: Item[], setup: PageSetup, o: TypesetOptions): Paged | null {
  const { height, pitch } = setup;
  const full = Math.floor((height + EPS) / pitch) * pitch;
  const base = items.map((it) => it.variants.reduce((b, v, k) => (v.cost < it.variants[b].cost ? k : b), 0));
  // the note references before each item (the same whatever the settings: a paragraph's lines move, its notes do not)
  const refsBefore: number[] = [0];
  items.forEach((it, i) => refsBefore.push(refsBefore[i] + (it.variants[0].notes ?? []).reduce((a, b) => a + b, 0)));
  const allNotes = setup.notes ? setup.notes.heights.map((_, i) => i) : [];
  const buckets: Array<Map<number, Map<string, State>>> = items.map(() => new Map());
  const finals: State[] = [];
  const keyOf = (s: State) => s.v + '|' + (s.verso ? 1 : 0) + '|' + s.short + '|' + s.carry.map((c) => c.note + '.' + c.from).join(',');
  const push = (s: State) => {
    if (s.item >= items.length) { finals.push(s); return; }
    const b = buckets[s.item];
    let m = b.get(s.line);
    if (!m) { m = new Map(); b.set(s.line, m); }
    const k = keyOf(s), had = m.get(k);
    if (!had || s.cost < had.cost) m.set(k, s);
  };
  push({ cost: 0, item: 0, v: -1, line: 0, verso: setup.verso, short: -1, carry: [], prev: null, picks: null, end: null });

  const expand = (st: State) => {
    let combos: Combo[] = [{ extra: 0, cost: 0, picks: null, reach: 0 }];
    let h = 0, stretch = 0, shrink = 0;
    let closed = false;
    let spare: State | null = null; // the cheapest end when no proper one exists
    const keep = (s: State) => { if (!spare || s.cost < spare.cost) spare = s; };
    const startRefs = refsBefore[st.item] + (st.line ? (items[st.item].variants[st.v].notes ?? []).slice(0, st.line).reduce((a, b) => a + b, 0) : 0);
    const memo = new Map<number, PageNotes | null>();
    const notesTo = (refs: number): PageNotes | null => {
      if (!setup.notes || (refs === startRefs && !st.carry.length)) return null;
      let n = memo.get(refs);
      if (n === undefined) { n = pageNotes(st.carry, allNotes.slice(startRefs, refs), setup.notes); memo.set(refs, n); }
      return n;
    };
    /** Ends the page at (item, v, line); `depth` without the combos' own lines, `beside` how far down what stands beside
     *  the item it ends in goes, without them either. */
    const close = (item: number, v: number, line: number, depth: number, extraCost: number, refs: number, kind: 'auto' | 'avoid' | 'page' | 'end', beside = 0) => {
      const notes = notesTo(refs);
      const room = notes && notes.area ? height - notes.area : height;
      const open = kind === 'page' || kind === 'end';
      const displaced = notes && notes.displaced ? COST.displaced : 0;
      for (const c of combos) {
        const d = depth + c.extra;
        const reach = beside ? Math.max(c.reach, beside + c.extra) : c.reach;
        if (d - shrink > room + EPS || reach > room + EPS) continue;
        // (what the page's spaces give moves the item, and what stands beside it; what they take may all be below it)
        const out = (need: number) => reach > 0 && reach + Math.max(0, need) > room + EPS;
        const to = (cost: number, need: number, short: number, matched: number): State => ({
          cost: st.cost + c.cost + extraCost + displaced + cost, item, v, line, verso: !st.verso, short: st.verso ? matched : -1,
          carry: notes ? notes.carry : [], prev: st, picks: c.picks, end: { depth: d + need, need, short, open, notes },
        });
        const give = (need: number) => (Math.abs(need) <= EPS ? 0 : COST.give * (need / (need > 0 ? stretch : shrink)) ** 2);
        if (open) {
          const need = Math.min(0, room - d);
          const lines = d / pitch, want = o.pages.minLastPage;
          let cost = give(need);
          if (kind === 'end') {
            if (lines < want && st.prev) cost += COST.lastPage * Math.ceil(want - lines) ** 2;
            if (notes && notes.carry.length) cost += COST.loose; // nowhere left for the rest of a note
          }
          push(to(cost, need, 0, -1));
          closed = true;
          continue;
        }
        if (kind === 'avoid') {
          const lines = Math.max(0, (full - d) / pitch);
          if (!out(Math.min(0, room - d))) keep(to(COST.loose * 20 + COST.hole * lines, Math.min(0, room - d), lines, -1));
          continue;
        }
        if (notes && notes.area) {
          // the notes stand on the foot of the page: it is level whatever the text above them does
          const need = Math.min(0, room - d), gap = Math.max(0, room - d) / pitch;
          if (out(need)) continue;
          if (gap <= 3) {
            push(to(give(need) + COST.noteGap * gap * gap + (st.verso ? 0 : st.short > 0 ? COST.uneven * st.short : 0), need, 0, 0));
            closed = true;
          } else keep(to(unfilled(gap), 0, 0, 0));
          continue;
        }
        let any = false;
        for (let s = 0; s <= o.pages.maxShort; s++) {
          let need = full - s * pitch - d;
          if (Math.abs(need) <= EPS) need = 0;
          else if (need > stretch + EPS || need < -shrink - EPS) continue;
          if (out(need)) continue;
          let cost = give(need) + (s ? COST.short * s ** 2.7 : 0);
          if (!st.verso && st.short >= 0 && Math.abs(st.short - s) > 0.05) cost += COST.uneven * Math.abs(st.short - s);
          push(to(cost, need, s, s));
          any = true;
        }
        if (any) { closed = true; continue; }
        // as near a full page as its spaces allow, and never deeper than the page
        const need = Math.max(-shrink, Math.min(stretch, full - d));
        if (d + need > room + EPS || out(need)) continue;
        const short = Math.max(0, Math.round(((full - d - need) / pitch) * 10) / 10);
        const facing = !st.verso && st.short >= 0 ? COST.uneven * Math.abs(st.short - short) : 0;
        keep(to(unfilled(short) + facing, need, short, short));
      }
    };
    let j = st.item;
    let since = 2; // lines since the last title-like one
    for (; j < items.length; j++) {
      const it = items[j];
      const first = j === st.item;
      if (!first) {
        close(j, -1, 0, h + it.foot, since < 2 && it.breakBefore === 'auto' ? COST.title : 0, refsBefore[j], it.breakBefore);
        if (it.breakBefore === 'page') break;
      }
      const from = first ? st.line : 0;
      if (from) h += it.splitHead;
      else if (first) { h += it.head + (it.sink ? it.before : 0); if (it.sink) { stretch += it.stretch; shrink += it.shrink; } }
      else { h += it.before; stretch += it.stretch; shrink += it.shrink; }
      const beside = it.beside && !from ? h + it.beside : 0;
      const vs = from ? [st.v] : it.variants.map((_, k) => k);
      const baseCost = it.variants[base[j]].cost;
      if (!it.whole) {
        for (const v of vs) {
          const va = it.variants[v];
          let refs = refsBefore[j] + (va.notes ?? []).slice(0, from).reduce((a, b) => a + b, 0);
          for (let l = from + 1; l < va.lines; l++) {
            refs += va.notes ? va.notes[l - 1] : 0;
            const depth = h + (l - from) * it.lineHeight + it.splitFoot;
            if (depth - shrink + combos[0].extra > height + EPS) break;
            // a paragraph shorter than the two rules together is kept by the stricter reading of both
            const above = l, below = va.lines - l;
            if (above < (it.least ?? 0) || above < Math.min(it.orphans, o.pages.last) || below < Math.min(it.widows, o.pages.last)) continue;
            let cost = from ? 0 : va.cost - baseCost;
            if (above < it.orphans) cost += COST.few;
            if (below < it.widows) cost += COST.few;
            if (va.hyphens && va.hyphens[l - 1]) cost += st.verso ? COST.hyphenFoot : COST.turn;
            close(j, v, l, depth, cost, refs, 'auto', beside);
          }
        }
      }
      if (it.leads && !from) since = 0;
      else since += it.whole && it.lineHeight > 1.5 * pitch ? 2 : it.variants[base[j]].lines;
      if (beside) for (const c of combos) c.reach = Math.max(c.reach, beside + c.extra);
      const baseLines = it.variants[from ? st.v : base[j]].lines - from;
      h += baseLines * it.lineHeight;
      if (vs.length > 1) {
        const next = new Map<number, Combo>();
        for (const c of combos) for (const v of vs) {
          const extra = Math.round((c.extra + (it.variants[v].lines - baseLines) * it.lineHeight) * 100) / 100;
          const cost = c.cost + it.variants[v].cost - baseCost;
          const had = next.get(extra);
          if (!had || cost < had.cost) next.set(extra, { extra, cost, picks: { item: j, v, prev: c.picks }, reach: c.reach });
        }
        combos = [...next.values()].sort((p, q) => p.extra - q.extra);
        // more than a few lines either way is never worth its cost, and the list must stay short
        if (combos.length > 15) combos = combos.filter((c) => Math.abs(c.extra) <= 5.01 * pitch);
      } else combos = combos.map((c) => ({ extra: c.extra, cost: c.cost, picks: { item: j, v: vs[0], prev: c.picks }, reach: c.reach }));
      if (h + combos[0].extra - shrink > height + EPS) break;
    }
    if (j >= items.length) close(items.length, -1, 0, h + (setup.tail ?? 0), 0, refsBefore[items.length], 'end');
    if (!closed && spare) push(spare);
  };

  for (let i = 0; i < items.length; i++) {
    const b = buckets[i];
    const done = new Set<number>();
    for (;;) {
      let line = Infinity;
      for (const l of b.keys()) if (!done.has(l) && l < line) line = l;
      if (line === Infinity) break;
      done.add(line);
      for (const s of b.get(line)!.values()) expand(s);
    }
  }
  if (!finals.length) return null;
  let last = finals[0];
  for (const s of finals) if (s.cost < last.cost) last = s;
  const chain: State[] = [];
  for (let s: State | null = last; s; s = s.prev) chain.push(s);
  chain.reverse();
  const chosen = base.slice();
  const pages: Page[] = [];
  for (let k = 1; k < chain.length; k++) {
    const s = chain[k], from = chain[k - 1], end = s.end!;
    for (let p = s.picks; p; p = p.prev) if (!(p.item === from.item && from.line)) chosen[p.item] = p.v;
    if (s.line) chosen[s.item] = s.v;
    pages.push({ item: from.item, line: from.line, give: [], depth: end.depth, short: end.short, open: end.open, notes: end.notes });
  }
  for (let k = 0; k < pages.length; k++) {
    const to = chain[k + 1];
    const end = to.end!, room = end.notes && end.notes.area ? height - end.notes.area : height;
    // what stands beside an item stays on the page too when the spaces are shared out
    let y = 0, reach = end.depth;
    for (let i = pages[k].item; i < items.length && (i < to.item || (i === to.item && to.line)); i++) {
      const it = items[i], first = i === pages[k].item, from = first ? pages[k].line : 0;
      y += from ? it.splitHead : first ? it.head + (it.sink ? it.before : 0) : it.before;
      if (it.beside && !from) reach = Math.max(reach, y + it.beside);
      y += ((i === to.item && to.line ? to.line : it.variants[chosen[i]].lines) - from) * it.lineHeight;
    }
    pages[k].give = spreadGive(items, chosen, pages[k], to.item, to.line, end.need, pitch, end.open || (end.notes && end.notes.area) ? Math.max(0, room - reach) : null);
    pages[k].depth += pages[k].give.reduce((a, g) => a + g.by, 0) - end.need;
  }
  return { cost: last.cost, chosen, pages };
}

/** Shares what a page must give or take among its spaces: first so that the text after each heading, figure or
 *  ornament stands on the page's line grid again, as the lines of the page facing it do; then, when that does not
 *  come out even, in proportion to what each may give. `free`: the page may end where it likes (a last page, a page
 *  over notes), with this much room left under it; null on a page that must end level. */
export function spreadGive(items: Item[], chosen: number[], page: Page, toItem: number, toLine: number, need: number, pitch: number, free: number | null = null): Array<{ item: number; by: number }> {
  const gaps: Array<{ item: number; stretch: number; shrink: number }> = [];
  const groups: Array<{ gaps: number[]; y: number; text: boolean }> = [];
  let y = 0, open: number[] = [];
  const end = toLine ? toItem : toItem - 1;
  for (let i = page.item; i <= end && i < items.length; i++) {
    const it = items[i];
    const first = i === page.item, from = first ? page.line : 0;
    if (from) y += it.splitHead;
    else {
      y += (first ? it.head : 0) + (first && !it.sink ? 0 : it.before);
      if ((!first || it.sink) && (it.stretch || it.shrink)) { open.push(gaps.length); gaps.push({ item: i, stretch: it.stretch, shrink: it.shrink }); }
    }
    const text = !it.whole && Math.abs(it.lineHeight - pitch) < 0.05;
    if (open.length && text) { groups.push({ gaps: open, y, text }); open = []; }
    y += ((i === toItem && toLine ? toLine : it.variants[chosen[i]].lines) - from) * it.lineHeight;
  }
  if (open.length) groups.push({ gaps: open, y, text: false });
  if (!gaps.length) return [];
  const by = new Array<number>(gaps.length).fill(0);
  const share = (g: number[], amount: number) => {
    const cap = g.reduce((a, k) => a + (amount > 0 ? gaps[k].stretch : gaps[k].shrink), 0);
    if (cap > 0) for (const k of g) by[k] += (amount * (amount > 0 ? gaps[k].stretch : gaps[k].shrink)) / cap;
  };
  const within = (g: number[], amount: number) => amount <= g.reduce((a, k) => a + gaps[k].stretch, 0) + EPS && -amount <= g.reduce((a, k) => a + gaps[k].shrink, 0) + EPS;
  if (free != null && Math.abs(need) > EPS) free = null; // it had to be squeezed to fit: no room to choose
  let left = need, moved = 0, even = true;
  const amounts: number[] = [];
  groups.forEach((g, k) => {
    let a: number;
    if (k === groups.length - 1 && free == null) a = left;
    else if (!g.text) a = 0;
    else {
      const at = g.y + moved;
      const up = Math.ceil((at - EPS) / pitch) * pitch - at, down = up - pitch;
      a = Math.abs(down) < up && within(g.gaps, down) ? down : up;
    }
    if (!within(g.gaps, a)) even = false;
    amounts.push(a); left -= a; moved += a;
  });
  if (free != null && moved > free) even = false;
  if (even) groups.forEach((g, k) => share(g.gaps, amounts[k]));
  else if (Math.abs(need) > EPS) share(gaps.map((_, k) => k), need);
  return gaps.map((g, k) => ({ item: g.item, by: by[k] })).filter((g) => Math.abs(g.by) > 0.01);
}
