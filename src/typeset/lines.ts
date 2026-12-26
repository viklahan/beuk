/* The line breaker: every break of a paragraph chosen at once.
   After Knuth & Plass, "Breaking Paragraphs into Lines" (1981): the paragraph is a row of places it may break, each
   line between two of them has a cost, and the cheapest whole chain is found by dynamic programming. Three things are
   added: a line's letters may open or close a very little beside its word spaces; the punctuation at its edges may
   hang outside the measure; and the best setting is found for every number of lines, not only the cheapest one, so
   the page breaker (pages.ts) can take a paragraph a line longer or shorter to level a page.
   Pure and deterministic: plain numbers in, plain numbers out (tests/typeset-core.test.ts holds it to an exhaustive
   search). Lengths are in px. */
import type { TypesetOptions } from './config.js';

/** A place the paragraph may break. `end` measures up to the last ink before it (its hyphen included), `next` up to
 *  the first ink after it; the spaces and letters before each are counted the same way. */
export interface Break {
  end: number; next: number;
  spacesEnd: number; spacesNext: number;
  lettersEnd: number; lettersNext: number;
  penalty: number;
  /** Tried only when a line needs it: 1, one over 1.5 times its natural spaces; 2, one over twice them. */
  tier?: number;
  hyphen: boolean;
  /** The word's own hyphen ends the line (well-|known): nothing is added, but the eye counts it in a run all the same. */
  dash?: boolean;
  /** The line must end here (an explicit line break, and the paragraph's end). */
  forced: boolean;
  /** How far the character before the break may stand out to the right of the measure, and the one after it to the left. */
  hangEnd: number; hangStart: number;
  /** The hyphen drawn there, when one is added. */
  mark?: string;
}

export interface Paragraph {
  /** breaks[0] is the paragraph's start; the last one its end. */
  breaks: Break[];
  /** The room each line has, the first line first; lines past the end of the list take the last entry. */
  widths: number[];
  /** The width of the type's own word space, and its size. */
  space: number; em: number;
  /** Justified, or set flush at the start with a loose right edge. */
  justify: boolean;
  /** False when the width of its letters must not change (scripts that join, letter-spaced type, pictures in the line). */
  scalable?: boolean;
  /** Fewest lines it may be set in (a drop cap needs its lines). */
  minLines?: number;
}

export interface SetLine {
  from: number; to: number;
  /** px added to every word space and to every letter; both 0 on a line set to its natural width. */
  space: number; letter: number;
  /** The width of its letters over their natural width; 1 on a line set as it falls. */
  scale: number;
  /** The gap between two words over its natural width (as docs/typeset-grader.md measures it: a letter's own flex
   *  counted once), 1 on an unjustified line. */
  ratio: number;
  hyphen: boolean;
  /** Wider than its room however it is set: one unbreakable piece too long for the line. */
  over: boolean;
}

export interface Setting { cost: number; lines: SetLine[] }

export interface Composed {
  /** The number of lines of the cheapest setting. */
  best: number;
  /** The cheapest setting for each number of lines within reach of it. */
  settings: Map<number, Setting>;
}

/* The costs, on TeX's scale: a line costs (10 + badness)², badness 100 at the widest space called good. */
const LINE = 10;
const RUN2 = 6000;
const RUN_OVER = 2e12; // a third hyphen in a row: never, but to keep a line inside the measure
const HYPHEN_BEFORE_LAST = 5000;
const CONTRAST = 12000;
const RUNT = 40000;
const WIDE = 30000; // over one and a half times its natural space a line is seen to be loose: worth a hyphen elsewhere
const RAGGED = 8; // a rag is seen at once: a page is levelled with it only when little else will do
const WORST = 4e11; // past this (some ten times its natural space) a looser line costs little more: it is better than the two below
const NO_SPACE = 6e11; // one word alone on a line it does not fill: worse than any word space
const OVERFULL = 1e13; // a line that runs out of the measure

/** px a last line set at its natural width must have to spare: the browser's own sum of its widths may differ by less. */
const HAIR = 0.25;

/** The least gap between two words of a closed-up line, em: under about 0.155 PDF readers no longer see a space there,
 *  and copied text runs together (measured with poppler: 0.15 fails, 0.16 holds). */
const LEAST_GAP = 0.165;

/** The word space, over its natural width, past which the letters give all they may. */
const OPEN_FROM = 1.3;
const CLOSE_FROM = 0.85;
/** How much a word space gives of its width in an ordinary line, beside what the letters give. */
const STIFF = 0.4;
/** How much a word space may close, as a share of itself, before it costs as much as one opened to `good`. */
const CLOSE = 0.2;

/** A line's four looks — tight, even, loose, very loose — two apart, side by side, show as a stripe. Told by how far
 *  its letters are narrowed or widened, or by its word spaces where the letters stay as they are. */
const look = (ratio: number, u: number, flexes: boolean): number => (flexes
  ? (u < -0.3 ? 0 : u <= 0.3 ? 1 : u <= 0.8 ? 2 : 3)
  : ratio < 0.9 ? 0 : ratio <= 1.25 ? 1 : ratio <= 1.6 ? 2 : 3);

interface Fit { cost: number; space: number; letter: number; scale: number; u: number; ratio: number; look: number; over: boolean }

/** A line that fills `room` with its letters giving `u` (-1 to 1) of what they may, and its spaces the rest. */
function atFlex(p: Paragraph, o: TypesetOptions, a: Break, b: Break, room: number, u: number) {
  const scale = p.scalable === false ? 1 : 1 + o.glyphScale * u, letter = o.letterFlex * p.em * u;
  const space = (room / scale - (b.end - a.next) - letter * (b.lettersEnd - a.lettersNext)) / (b.spacesEnd - a.spacesNext);
  return { u, scale, letter, space, ratio: (scale * (p.space + space + letter)) / p.space };
}

/** How one line is set, and what it costs alone; null when it cannot be set so tight. */
export function fitLine(p: Paragraph, o: TypesetOptions, a: Break, b: Break, width: number, first: boolean): Fit | null {
  const natural = b.end - a.next;
  const n = b.spacesEnd - a.spacesNext;
  const last = b.forced;
  if (!p.justify) {
    const slack = width - natural;
    if (slack < -0.05) return null;
    const cost = RAGGED * (last ? (natural < 2.5 * p.em && !first ? RUNT / 4 : 0) : (LINE + 100 * (slack / (4 * p.em)) ** 2) ** 2);
    return { cost, space: 0, letter: 0, scale: 1, u: 0, ratio: 1, look: 1, over: false };
  }
  const room = width + b.hangEnd + (first ? 0 : a.hangStart);
  const d = room - natural;
  if (last && d >= HAIR) {
    return { cost: natural < 2.2 * p.em && !first ? RUNT : 0, space: 0, letter: 0, scale: 1, u: 0, ratio: 1, look: 1, over: false };
  }
  const c = b.lettersEnd - a.lettersNext;
  const flex = o.letterFlex * p.em;
  if (n <= 0) {
    const u = c && flex ? Math.max(-1, Math.min(1, d / (c * flex))) : 0, letter = u * flex;
    const left = d - letter * c;
    if (left < -0.05) return null;
    return { cost: left > 0.5 ? NO_SPACE + left * 1e6 : LINE * LINE, space: 0, letter, scale: 1, u, ratio: 1, look: left > 0.5 ? 3 : 1, over: false };
  }
  // two springs side by side: the word spaces, and the letters (their tracking and their width together, `u` from -1 to
  // 1 of what they may give); each takes of the difference by what it may give in all, squared (the least-squares share)
  const most = c * flex + (p.scalable === false ? 0 : o.glyphScale) * room;
  const spaces = (n * STIFF * p.space) ** 2;
  const set = (u: number) => atFlex(p, o, a, b, room, u);
  let at = set(most ? Math.max(-1, Math.min(1, (d * most) / (spaces + most * most))) : 0);
  if (most && ((at.ratio > OPEN_FROM && at.u < 1) || (at.ratio < CLOSE_FROM && at.u > -1))) {
    // the spaces are still too wide, or too narrow: the letters give more, by no more than it takes
    const goal = at.ratio > OPEN_FROM ? OPEN_FROM : CLOSE_FROM, all = set(goal === OPEN_FROM ? 1 : -1);
    // (with hardly a letter on the line that may give, the gaps gain more from its spacing than the others lose)
    if (goal === OPEN_FROM ? all.ratio < at.ratio - 1e-9 : all.ratio > at.ratio + 1e-9) {
      const part = (at.ratio - goal) / (at.ratio - all.ratio);
      at = part >= 1 ? all : set(at.u + part * (all.u - at.u));
    }
  }
  const { u, scale, letter, space, ratio } = at;
  if (ratio < o.wordSpace.min - 1e-6) return null;
  if (d < -0.05 && scale * (p.space + space + 2 * letter) < Math.min(p.space, LEAST_GAP * p.em) - 1e-6) return null;
  const r = ratio > 1 ? (ratio - 1) / (o.wordSpace.good - 1) : (1 - ratio) / CLOSE;
  const cost = (LINE + 100 * r * r * r) ** 2 + (ratio > 1.47 ? WIDE : 0);
  return { cost: cost < WORST ? cost : WORST + Math.min(ratio, 1e2) * 1e9, space, letter, scale, u, ratio, look: look(ratio, u, most > 0), over: false };
}

/** What a line costs because of the line before it. */
export function pairCost(prevRun: number, prevLook: number, prevHyphen: boolean, b: Break, fitLook: number, maxRun: number): number {
  let c = 0;
  if ((b.hyphen || b.dash) && prevHyphen) c += prevRun + 1 > maxRun ? RUN_OVER : RUN2;
  if (b.forced && prevHyphen) c += HYPHEN_BEFORE_LAST;
  if (Math.abs(fitLook - prevLook) > 1) c += CONTRAST;
  return c;
}

interface State { cost: number; lines: number; run: number; look: number; at: number; prev: State | null; fit: Fit | null }

/** `reach`: how much dearer than the cheapest a setting with another number of lines may be and still be kept. */
export function compose(p: Paragraph, o: TypesetOptions, reach = 4e7, tier = 2): Composed {
  const bs = p.breaks;
  const N = bs.length;
  const maxRun = o.hyphens.maxRun;
  const nodes: State[][] = new Array(N);
  nodes[0] = [{ cost: 0, lines: 0, run: 0, look: 1, at: 0, prev: null, fit: null }];
  const widthOf = (line: number) => p.widths[Math.min(line, p.widths.length - 1)];
  const widest = Math.max(...p.widths);
  let start = 0;
  for (let j = 1; j < N; j++) {
    const b = bs[j];
    if ((b.tier ?? 0) > tier) { nodes[j] = []; continue; }
    const out: State[] = [];
    const add = (s: State) => {
      for (let k = 0; k < out.length; k++) {
        const t = out[k];
        if (t.lines === s.lines && t.run === s.run && t.look === s.look) { if (s.cost < t.cost) out[k] = s; return; }
      }
      out.push(s);
    };
    let tried = false;
    for (let i = j - 1; i >= start; i--) {
      const from = nodes[i];
      if (from.length) {
        const a = bs[i];
        // the few different widths the states of one place can meet (a drop cap's lines, then the full measure)
        let w = NaN, fit: Fit | null = null;
        let any = false;
        for (const s of from) {
          const width = widthOf(s.lines);
          if (width !== w) { w = width; fit = fitLine(p, o, a, b, width, s.lines === 0); }
          let f = fit;
          // a piece too long for any line still has to stand somewhere: only straight after the break before it
          if (!f && !tried) f = { cost: OVERFULL + (b.end - a.next) * 1e4, space: 0, letter: 0, scale: 1, u: 0, ratio: 1, look: 1, over: true };
          if (!f) continue;
          any = true;
          const run = b.hyphen || b.dash ? Math.min(s.run + 1, maxRun + 1) : 0;
          add({
            cost: s.cost + f.cost + b.penalty * b.penalty + pairCost(s.run, s.look, s.run > 0, b, f.look, maxRun),
            lines: s.lines + 1, run, look: f.look, at: j, prev: s, fit: f,
          });
        }
        tried = true;
        if (!any && b.end - a.next > widest * 1.15 + 2 * p.em) { start = i + 1; break; }
      }
      // nothing may run across a forced break
      if (bs[i].forced) { start = i; break; }
    }
    // a state nothing after it could make the cheapest again is dropped: what the next line can cost more or less
    // because of this one is at most the pair costs
    let low = Infinity;
    for (const s of out) low = Math.min(low, s.cost);
    nodes[j] = out.filter((s) => {
      if (s.cost > low + reach) return false;
      for (const t of out) {
        if (t === s || t.lines !== s.lines) continue;
        const worse = (t.look === s.look ? 0 : CONTRAST) + (t.run <= s.run ? 0 : RUN_OVER + RUN2 + HYPHEN_BEFORE_LAST);
        if (t.cost + worse < s.cost) return false;
      }
      return true;
    });
  }
  const min = p.minLines ?? 1;
  const ends = nodes[N - 1];
  const settings = new Map<number, Setting>();
  let best = -1, bestCost = Infinity;
  const byLines = new Map<number, State>();
  for (const s of ends) {
    const cost = s.cost + (s.lines < min ? OVERFULL : 0);
    const t = byLines.get(s.lines);
    if (!t || cost < t.cost) byLines.set(s.lines, { ...s, cost });
  }
  for (const s of byLines.values()) if (s.cost < bestCost || (s.cost === bestCost && s.lines < best)) { bestCost = s.cost; best = s.lines; }
  for (const lines of [...byLines.keys()].sort((x, y) => x - y)) {
    const s = byLines.get(lines)!;
    if (s.cost > bestCost + reach) continue;
    const list: SetLine[] = [], us: number[] = [];
    for (let t: State | null = s; t && t.prev; t = t.prev) {
      list.push({ from: t.prev.at, to: t.at, space: t.fit!.space, letter: t.fit!.letter, scale: t.fit!.scale, ratio: t.fit!.ratio, hyphen: bs[t.at].hyphen, over: t.fit!.over });
      us.push(t.fit!.u);
    }
    list.reverse();
    evenOut(p, o, list, us.reverse());
    settings.set(lines, { cost: s.cost, lines: list });
  }
  return { best, settings };
}

/** Two neighbouring lines whose letters differ by more than NEAR of what they may give would show it side by side: the
 *  wider set of the two gives way, and its spaces take what it gives up. (That such pairs are rare is the search's
 *  work: it pays CONTRAST for each.) */
const NEAR = 1.2;
function evenOut(p: Paragraph, o: TypesetOptions, lines: SetLine[], us: number[]): void {
  if (!p.justify) return;
  const ease = (k: number, beside: number) => {
    const l = lines[k], u = us[beside] + NEAR;
    if (us[k] <= u + 1e-9 || !l.space) return;
    const a = p.breaks[l.from], b = p.breaks[l.to];
    if (b.spacesEnd === a.spacesNext) return;
    const room = p.widths[Math.min(k, p.widths.length - 1)] + b.hangEnd + (k ? a.hangStart : 0);
    const at = atFlex(p, o, a, b, room, u);
    us[k] = u; l.space = at.space; l.letter = at.letter; l.scale = at.scale; l.ratio = at.ratio;
  };
  for (let k = 1; k < lines.length; k++) ease(k, k - 1);
  for (let k = lines.length - 2; k >= 0; k--) ease(k, k + 1);
}

/** The paragraph composed with as little harm to its words as its lines allow: names are divided only where a line would
 *  else stand over one and a half times its natural spaces, short names, compounds' parts and endings of two letters only
 *  where one would stand over twice them. */
export function composeSparing(p: Paragraph, o: TypesetOptions, reach = 4e7): Composed {
  // how many lines ask for it, the very loose ones for more: from six times its spaces to three is a gain, though both ask
  const asks = (l: SetLine, limit: number) => (l.over ? 100 : l.ratio > limit ? 1 + (l.ratio > 3 ? 1 : 0) + (l.ratio > 5 ? 2 : 0) + (l.ratio > 8 ? 4 : 0) : 0);
  let done = compose(p, o, reach, 0);
  for (const [tier, limit] of [[1, 1.5], [2, 2]]) {
    if (!p.breaks.some((b) => b.tier === tier)) continue;
    const bad = (s: Setting) => s.lines.reduce((n, l) => n + asks(l, limit), 0);
    if (!bad(done.settings.get(done.best)!)) continue;
    const more = compose(p, o, reach, tier);
    const settings = new Map(done.settings);
    for (const [k, s] of more.settings) {
      const had = settings.get(k);
      if (had ? bad(s) < bad(had) : k === more.best) settings.set(k, s);
    }
    let best = done.best;
    for (const [k, s] of settings) if (s.cost < settings.get(best)!.cost) best = k;
    done = { best, settings };
  }
  return done;
}
