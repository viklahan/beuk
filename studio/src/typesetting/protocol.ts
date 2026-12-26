/* What the page that shows a book and the frame that sets it say to each other (host.ts, frame.ts). */
import type { Patterns } from '../../../src/typeset/hyphenate.js';

/** A web face of the studio, as the frame loads it: the file's bytes and its @font-face descriptors. */
export type Face = { family: string; style: string; weight: string; range: string; data: ArrayBuffer };

export type ToFrame =
  /** The document every section stands in: the print document's own stylesheet, language and direction, and the
   *  hyphenation patterns of the languages it names. */
  | { kind: 'book'; css: string; lang: string; dir: string; faces: Face[]; patterns: Patterns; config: unknown; footnotes: string }
  /** Set one section. */
  | { kind: 'set'; n: number; id: string; html: string; first: boolean; verso: boolean; pitch: number | null };

export type SectionPages = {
  /** The section's markup, set: every line a `.bk-l`, every page's first line or element a `.bk-p`; null when left as it was. */
  html: string | null;
  /** Why the engine left it (the engine's own word), null when it was set. */
  unset: string | null;
  /** Why the engine would set nothing of a book with this section in it, null when it would. */
  off: string | null;
  pages: number;
  /** The page's notes, and each note's own markup and height (px). */
  notes: { pages: ({ frags: { note: number; from: number; to: number; h: number }[]; area: number; continued: boolean } | null)[]; made: { html: string; h: number }[]; line: number } | null;
  /** How many lines the section sets on each line height, "px:lines" (the book's most used is its pitch). */
  pitches: [number, number][];
  /** The rules the set markup needs (dom/adapter.ts typesetCss). */
  css: string;
  ms: number;
};
export type FromFrame = { kind: 'ready' } | { kind: 'booked' } | { kind: 'set'; n: number; result: SectionPages } | { kind: 'failed'; n: number; error: string };
