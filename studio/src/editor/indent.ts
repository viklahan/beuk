import { closureIfLoaded, loadClosure } from '../closure/index';
import { styleRoot, styleRun } from '../style/session';

/* BEUK:indentruler — the book's first-line indent, on the writing page and on the ruler above it (V's ruling,
   2026-11-30): the indent is the BOOK's (theme.paraMode and theme.indentDepth, which buildBookCss writes into the
   preview, the EPUB and print); the ruler sets indentDepth to any value, every paragraph follows, and no paragraph
   ever carries an indent of its own. NOT Word: the Word export (client/index.html buildDocxStylesXml) has never read
   indentDepth or paraMode, so a .docx keeps its own paragraph style whatever the ruler says (a known limit, stated in
   the PR for V; the export is not changed here).

   - Reading: bookIndent() takes the theme as the book stores it and answers what 1.0's code makes of it — the book
     reader gives a missing or mistyped field 1.0's starting value (paraMode "indent", indentDepth "1.5em"), the Style
     session's themeSafe turns an indent that is not a plain CSS length into "1.5em", and buildBookCss indents only
     when paraMode is exactly "indent". test/indent-ruler-css.test.ts pins this against the closure itself.
   - Writing: setBookIndent() runs 1.0's own Indent Depth handler (setIndentDepth: the theme's indentDepth, then
     customTheme and renderPreview) inside the Style session, the path the Style tab's list takes, so the book is
     written exactly as if the writer had picked from that list.
   - Drawing: styles/ruler.css draws the indent on the page with buildBookCss's exceptions, mapped to the editor's
     markup by BOOK_TO_EDITOR below; the same test pins the map to buildBookCss's output in both directions. */

type Rec = Record<string, unknown>;
const isRec = (x: unknown): x is Rec => typeof x === 'object' && x !== null && !Array.isArray(x);

export type ParaMode = 'indent' | 'block';
/** 1.0's starting theme's indent (PRESETS[0]), and themeSafe's answer to a value that is not a plain length. */
export const DEFAULT_DEPTH = '1.5em';
/** The Style session's plain CSS length (src/style/session.ts PLAIN_LEN, pinned by test against themeSafe). */
const PLAIN_LEN = /^\d*\.?\d+(em|rem|px|pt|%)?$/;

/** The ruler's range and step, in em of the book's type: quarter-em steps from 0 to 4 em. */
export const RULER_MAX_EM = 4;
export const RULER_STEP_EM = 0.25;

/** The paragraph mode and the indent depth 1.0's code reads from the theme the book stores. */
export function bookIndent(theme: unknown): { mode: ParaMode; depth: string } {
  // the book reader (src/book/read.ts) gives a missing or mistyped theme field its default; any other string stands
  const th: Rec = isRec(theme) ? theme : {};
  const mode = typeof th.paraMode === 'string' ? th.paraMode : 'indent';
  const d = th.indentDepth;
  return {
    mode: mode === 'indent' ? 'indent' : 'block',
    depth: typeof d === 'string' && PLAIN_LEN.test(d) ? d : DEFAULT_DEPTH,
  };
}

/** A depth as the ruler writes it: em, at most two decimals ("1.75em", "2em", "0em"). */
export const emDepth = (n: number): string => `${Math.round(n * 100) / 100}em`;
/** A depth as the interface shows it: number and unit apart, as the Style list writes its four ("1.75 em"). */
export const depthLabel = (d: string): string => d.replace(/^(\d*\.?\d+)([a-z%]+)$/i, '$1 $2');
/** n on the ruler's grid, inside its range. */
export const snapEm = (n: number): number => Math.min(RULER_MAX_EM, Math.max(0, Math.round(n / RULER_STEP_EM) * RULER_STEP_EM));

/** Sizes in px the ruler measures on the page: the editor's type, the root's, and the text column's width. */
export type Measure = { font: number; root: number; column: number };
/** A depth in em of the editor's type, where the page draws it. A unitless number is not a valid text-indent: none is
 *  drawn (0). */
export function emOf(depth: string, m: Measure): number {
  const r = /^(\d*\.?\d+)(em|rem|px|pt|%)?$/.exec(depth);
  if (!r) return 0;
  const n = Number(r[1]);
  switch (r[2]) {
    case 'em': return n;
    case 'rem': return (n * m.root) / m.font;
    case 'px': return n / m.font;
    case 'pt': return (n * 96) / 72 / m.font;
    case '%': return ((n / 100) * m.column) / m.font;
    default: return 0;
  }
}

/** One keyboard step from `cur` (em): onto the grid, by `delta`, inside the range. Above the range (a depth set
 *  elsewhere), a step down lands on the range's end and a step up does nothing. */
export function stepEm(cur: number, delta: number): number {
  if (cur > RULER_MAX_EM) return delta < 0 ? RULER_MAX_EM : cur;
  return snapEm(Math.round(cur / RULER_STEP_EM) * RULER_STEP_EM + delta);
}

/** buildBookCss's paragraphs set with no first-line indent (`text-indent: 0`), each as the book's markup names it, and
 *  the editor's markup for the same place — or null where the editor has no paragraph there, with the reason. The
 *  editor draws each non-null one in styles/ruler.css. */
export const BOOK_TO_EDITOR: Record<string, string | null> = {
  // the paragraph rule's own exceptions
  'p.first': '.ms-editor > p:nth-child(1 of p:not(.ms-fndef))', // a chapter's first paragraph (a body section only: data-first)
  'blockquote + p': '.ms-editor blockquote + p',
  '.scene-break + p': '.ms-editor .ms-scene + p',
  'h2 + p': '.ms-editor h2 + p',
  'h3 + p': '.ms-editor h3 + p',
  // a quote's lines
  'blockquote p': '.ms-editor blockquote p',
  // the centre and right containers: the editor's only ":::" containers that hold ordinary blocks
  '.align-center p': '.ms-editor .ms-container p',
  '.align-right p': '.ms-editor .ms-container p',
  '.align-center + p': '.ms-editor .ms-container + p',
  '.align-right + p': '.ms-editor .ms-container + p',
  // every other ":::" kind is a raw block in the editor (its source, verbatim): the paragraph after one
  '.verse + p': '.ms-editor .ms-raw + p',
  '.letter + p': '.ms-editor .ms-raw + p',
  '.texts + p': '.ms-editor .ms-raw + p',
  '.transcript + p': '.ms-editor .ms-raw + p',
  '.log + p': '.ms-editor .ms-raw + p',
  '.insert + p': '.ms-editor .ms-raw + p',
  '.sideways + p': '.ms-editor .ms-raw + p',
  '.upside-down + p': '.ms-editor .ms-raw + p',
  '.hanging + p': '.ms-editor .ms-raw + p',
  '.columns + p': '.ms-editor .ms-raw + p',
  '.tbl + p': '.ms-editor .ms-raw + p',
  // two pages set every paragraph flush: the section's type, on the page (data-type)
  '.dedication p': '[data-type="dedication"] .ms-editor p',
  '.copyright p': '[data-type="copyright"] .ms-editor p',
  // paragraphs INSIDE those raw kinds: the editor shows their source, not paragraphs
  '.verse p.stanza': null,
  '.letter p': null,
  '.texts p': null,
  '.insert p': null,
  '.mnote p': null,
  '.sideways p:first-child': null,
  '.upside-down p:first-child': null,
  '.columns p': null,
  // a margin note's own class on the paragraph after it: the export sets it, the editor has no margin note element
  'p.mn-ni': null,
};

/** Set the book's first-line indent: 1.0's own Indent Depth handler, run in the Style session (the Style tab's path),
 *  then the Style tab's controls drawn again when it is open (its list shows the new depth). `paused`: written after the
 *  session's pause, as a dragged range is (a run of key presses becomes one write). False when nothing was run (no
 *  closure, no book, or a depth that is not a plain length). */
export async function setBookIndent(depth: string, paused = false): Promise<boolean> {
  if (!PLAIN_LEN.test(depth)) return false;
  const c = closureIfLoaded() ?? (await loadClosure().catch(() => null));
  if (!c) return false;
  const ran = styleRun((cc) => {
    cc.api.setIndentDepth(depth);
    if (styleRoot.el) cc.api.syncStudioControls();
    return true;
  }, paused);
  return ran === true;
}
