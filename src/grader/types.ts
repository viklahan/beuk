/**
 * The typesetting grader's shapes (src/grader/). Everything is in points (1/72 inch), measured from the page's top left
 * corner; y is a baseline and grows downwards.
 */

/** One drawn letter. `w` is its advance in the font, without any letter or word spacing the setter added. `sx` is how much
 *  wider than the font drew it the letter is made (1, or left out: as drawn). */
export interface Glyph {
  c: string;
  x: number;
  y: number;
  w: number;
  size: number;
  font: number;
  sx?: number;
  /** Turned, slanted off the line, or set in a vertical script: not part of a horizontal line of text. */
  turned?: boolean;
}

/** What the grader needs to know of a font: its name and, when the document draws one, its own word space (in ems). */
export interface FontFact {
  name: string;
  space: number | null;
}

/** A picture or a drawing on the page. */
export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** A page as an adapter reads it. */
export interface PageGlyphs {
  width: number;
  height: number;
  glyphs: Glyph[];
  pictures: Box[];
  /** Letters that are in the file but not to be seen: an OCR layer under a scan, or text a picture covers. */
  hidden: number;
}

/** A run of letters with no word space in it. `lead` is the space before it on its line (null for the line's first). */
export interface Word {
  x0: number;
  x1: number;
  text: string;
  size: number;
  font: number;
  lead: number | null;
  /** The word's extra space between letters, in points: the median of its pairs, so that a kern or two does not count (0
   *  for a word of one letter). */
  track: number;
  /** How much wider than the font drew them its letters are made; 1 is as drawn. */
  sx: number;
}

/** Letters that share a baseline, left to right. */
export interface Row {
  y: number;
  size: number;
  font: number;
  words: Word[];
  /** A drop cap standing on this row's baseline. */
  big: Box | null;
}

/** A page reduced to rows: all the measuring core keeps. */
export interface PageRows {
  width: number;
  height: number;
  rows: Row[];
  pictures: Box[];
  letters: number;
  hidden: number;
  turned: number;
}

export interface BookRows {
  pages: PageRows[];
  fonts: FontFact[];
}

/** Which printed page a finding is on. `side` is set only when the PDF shows two book pages on one sheet. */
export interface PageRef {
  pdfPage: number;
  side: 'left' | 'right' | null;
}

export type FaultKind = 'loose' | 'tight' | 'ladder' | 'widow' | 'orphan' | 'runt' | 'uneven' | 'short' | 'letters';

/** One place on one page, with the box to mark there. */
export interface Fault extends PageRef {
  kind: FaultKind;
  /** loose and tight: times the natural word space. ladder: lines. uneven and short: lines of depth. widow, orphan: lines left alone. runt: letters.
   *  letters: times the amount from which a line's letter fit is marked. */
  value: number;
  box: Box;
  text: string;
  /** loose and tight: where the word spaces stand, left to right. */
  gaps?: [number, number][];
  /** loose and tight: the page's left and right margin, so a picture of the line can show the whole measure. */
  margin?: [number, number];
  /** letters: how the line's letters are fitted, and the line above's when the step between the two is what shows. */
  fit?: Fit & { above?: Fit };
  /** uneven: the other page of the pair, with where its text ends. */
  mate?: PageRef & { box: Box };
}

/** How a line's letters are fitted, against the book's usual fit. */
export interface Fit {
  /** Space added between letters (taken away, below 0), in ems. */
  track: number;
  /** How much wider (narrower, below 0) the letters themselves are made, as a share of their width. */
  scale: number;
}

export type Refusal =
  | 'empty'
  | 'scan'
  | 'pictures'
  | 'outlines'
  | 'unreadable'
  | 'bitmap-fonts'
  | 'vertical'
  | 'no-word-spaces'
  | 'too-little-text'
  | 'not-prose'
  | 'little-to-judge';

export interface Share {
  count: number;
  of: number;
  /** count / of, 0 when `of` is 0. */
  share: number;
}

export interface Measures {
  pages: number;
  /** Two book pages on each sheet of the PDF, measured apart. */
  twoUp: boolean;
  /** More than one column on a page: page depth and stranded lines are not measured. */
  columns: boolean;
  setting: 'justified' | 'ragged';
  body: { font: string; size: number; leading: number; lines: number };
  /** The natural word space in ems and where it was read. */
  space: { em: number; from: 'font' | 'last lines' };
  words: {
    lines: number;
    over133: Share;
    over150: Share;
    over200: Share;
    median: number;
    p95: number;
    worst: number;
    under80: Share;
    tightest: number;
  };
  /** The fit of the letters on the same lines: opening, squeezing or stretching them is the other way to fill a line. */
  letters: {
    /** What the book sets everywhere, read from last lines, which nothing stretches. The rest is measured from it. */
    usual: Fit;
    /** Lines with letters opened or squeezed by more than 0.005 em, and by more than 0.010 em. */
    tracked: Share;
    tracked10: Share;
    opened: number;
    squeezed: number;
    /** Lines with letters made more than 2% wider or narrower than the font has them, and more than 3%. */
    scaled: Share;
    scaled3: Share;
    widest: number;
    narrowest: number;
    /** Lines where it shows, and is marked: any of tracking over 0.010 em, letters over 3% wider or narrower, or a step from
     *  the line above over 0.015 em or 5%. */
    marked: Share;
    /** Neighbouring lines whose letters differ by more than 0.010 em or 4%. */
    jumps: Share;
    /** What the grade takes from it: how many loose lines all this is worth, and how many gaping ones. Lines that are loose
     *  or gaping by their word spaces already are not counted again. */
    asLoose: number;
    asGaping: number;
  };
  hyphens: { ends: Share; ladders: number; longest: number };
  /** Page turns where a paragraph runs over: the places a line could have been stranded. */
  turns: number;
  widows: { one: number; two: number };
  orphans: { one: number; two: number };
  runts: Share;
  /** Pages the chapter runs on from, and how many of them end at least a line short. */
  short: Share;
  /** Facing pages where the chapter runs through both, and how many end at different depths. */
  uneven: Share;
  grid: Share | null;
  /** What was not measured, and why. */
  skipped: { what: string; why: string }[];
}

/** One part of the grade. `score` is null when this book does not allow a fair judgement of it; `why` then says so. */
export interface GradePart {
  key: 'spacing' | 'stranded' | 'depth' | 'details';
  weight: number;
  score: number | null;
  why: string;
}
export interface Grade {
  letter: string;
  /** 0 to 100. */
  score: number;
  parts: GradePart[];
}

export type Measured =
  | { ok: true; measures: Measures; faults: Fault[] }
  | { ok: false; reason: Refusal; detail: string; pages: number };

export type Graded = (Measured & { ok: true } & { grade: Grade }) | (Measured & { ok: false });
