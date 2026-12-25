/* Beuk's typesetting engine — what a book may ask of it.
   A print document asks to be set by the engine with
     <meta name="beuk-typeset" content="{…}">
   whose JSON may carry any of these settings; everything left out keeps the default below. Page sizes and margins are
   never in it: the engine reads them from the document's own @page rules, the ones Chromium prints by, so the two
   cannot disagree. Pure: no DOM, no dependencies. */

export interface TypesetOptions {
  /** How far a word space of a justified line may go, as a share of the font's own space. */
  wordSpace: { min: number; good: number };
  /** The most a line's letters may be opened or closed to help its word spaces, in em per letter (0: never).
   *  0.012em is an eighth of a point in 11pt type: evens a line, not seen. */
  letterFlex: number;
  /** The most they may be opened on a line whose word spaces would still come out over a third wider than their width: a fifth
   *  of a point in 11pt type, much less seen than the hole it closes (0: never more than letterFlex). */
  letterOpen: number;
  /** How much of the usual share of a hyphen, stop, comma or quote hangs outside the measure (0: none, 1: usual). */
  hang: number;
  hyphens: {
    /** Hyphenate where the book's stylesheet asks for automatic hyphens. */
    on: boolean;
    /** The shortest word divided, and the shortest one starting with a capital (a name is divided only at a high cost). */
    minWord: number; minCapital: number;
    /** The most line ends in a row that may carry a hyphen. */
    maxRun: number;
  };
  pages: {
    /** Choose the page breaks (off: only the lines are set). */
    on: boolean;
    /** Lines kept together at the foot and head of a page; `last` is the fewest ever allowed, at a high cost. */
    orphans: number; widows: number; last: number;
    /** The most lines a pair of facing pages may both end short. */
    maxShort: number;
    /** The fewest lines wanted on a chapter's last page. */
    minLastPage: number;
  };
}

export const DEFAULTS: TypesetOptions = {
  wordSpace: { min: 0.75, good: 1.5 },
  letterFlex: 0.012,
  letterOpen: 0.02,
  hang: 1,
  hyphens: { on: true, minWord: 5, minCapital: 8, maxRun: 2 },
  pages: { on: true, orphans: 3, widows: 3, last: 2, maxShort: 2, minLastPage: 5 },
};

const num = (v: unknown, lo: number, hi: number, def: number): number => (typeof v === 'number' && v >= lo && v <= hi ? v : def);
const int = (v: unknown, lo: number, hi: number, def: number): number => (Number.isInteger(v) ? num(v, lo, hi, def) : def);
const flag = (v: unknown, def: boolean): boolean => (typeof v === 'boolean' ? v : def);
const part = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});

/** The settings a document asked for, each within the range that still gives a readable page; anything else is the
 *  default (a wrong setting must not cost the book its typesetting). */
export function typesetOptions(asked: unknown): TypesetOptions {
  const a = part(asked), ws = part(a.wordSpace), hy = part(a.hyphens), pg = part(a.pages), d = DEFAULTS;
  return {
    wordSpace: { min: num(ws.min, 0.6, 1, d.wordSpace.min), good: num(ws.good, 1.1, 3, d.wordSpace.good) },
    letterFlex: num(a.letterFlex, 0, 0.02, d.letterFlex),
    letterOpen: num(a.letterOpen, 0, 0.03, d.letterOpen),
    hang: num(a.hang, 0, 1.5, d.hang),
    hyphens: {
      on: flag(hy.on, d.hyphens.on),
      minWord: int(hy.minWord, 4, 20, d.hyphens.minWord),
      minCapital: int(hy.minCapital, 4, 99, d.hyphens.minCapital),
      maxRun: int(hy.maxRun, 1, 9, d.hyphens.maxRun),
    },
    pages: {
      on: flag(pg.on, d.pages.on),
      orphans: int(pg.orphans, 1, 6, d.pages.orphans),
      widows: int(pg.widows, 1, 6, d.pages.widows),
      last: int(pg.last, 1, 6, d.pages.last),
      maxShort: int(pg.maxShort, 0, 4, d.pages.maxShort),
      minLastPage: int(pg.minLastPage, 1, 12, d.pages.minLastPage),
    },
  };
}
