import { charAt, charBefore, runText, textAt, type Edit, type Reading, type Run } from './match';

/* BEUK:findreplace — "Replace em dashes…" (V, 2026-12-02: "1 button to remove em-dash"). Never a blind change: this
   lists every em dash (U+2014) in the prose of a chapter (match.ts: the writer's words, never the markup) with what it
   would become, and the preview dialog shows each one before anything is written.

   A PLACE is one run of em dashes ("—", or "——" and longer) with the horizontal spaces right around it (space, tab,
   no-break space, the thin and other fixed-width spaces, U+2000 to U+200A, U+202F, U+205F, U+3000), inside one run of
   text (one text node: the same marks throughout). It is read against its block's words (the markup left out):
   - L, the character before the spaces (or none: the start of the block, or of a line in it), and R, the one after;
   - it OPENS A LINE when nothing comes before it on its line; it ENDS A LINE when nothing comes after it.
   The spaces before a dash that opens a line are its indent and stay; every other space around the dash is part of the
   place, and goes with it.

   WHAT IT BECOMES, by the writer's choice:
   - comma:      "," then one space        word—word, word — word  -> word, word
   - en:         space, "–", space         word—word               -> word – word
   - em:         space, "—", space         word—word               -> word — word (the spacing only; a place already
                                                                        " — " with plain spaces is no change, not listed)
   - custom:     exactly the text typed, in place of the dash AND its spaces (type " – " to have spaces).
   The space before is left out where the dash opens a line, follows an opening quote or bracket, or follows a space
   that is not its own (a space in the run before: "*word *—"); the space after is left out where it ends a line, comes
   before a closing quote or bracket, or comes before such a space. So "I was—" + closing quote stays tight: "I was –".

   TICKED OR NOT. A place is ticked unless one of these says it may be meant as it is (the first that applies is its
   note, shown beside it; the writer may still tick it):
   - lineStart  it opens a line: a dialogue dash or a quote's attribution. A comma cannot open a line, so for the comma
                such a place is not offered at all (counted in `leftOut`);
   - lineEnd    it ends a line: a sentence left unfinished;
   - quote      a closing quote or bracket follows it: an interruption ("I was—");
   - open       it follows an opening quote or bracket;
   - double     two or more dashes together: a missing word or name ("Mr. D——");
   - format     it touches a space in the next or previous run of text: formatting (italic, bold, a link) begins or ends
                right there, and the spacing is not the dash's own;
   - punct      punctuation (. , ; : ! ? …) stands right before or after it;
   - digits     for the comma only: a digit on both sides (a range, "1914—1918").
   A quote character (" ' “ ” ‘ ’ « » ‹ › „ ‚ 「 」 『 』) is CLOSING when what follows it is the end, a space or
   punctuation, and OPENING when what comes before it is the start, a space or an opening bracket; ) ] } are always
   closing and ( [ { always opening. */

export type DashChoice = 'comma' | 'en' | 'em' | 'custom';
export type DashNote = 'lineStart' | 'lineEnd' | 'quote' | 'open' | 'double' | 'format' | 'punct' | 'digits';
export type DashPlace = Edit & { run: Run; found: string; note: DashNote | null; on: boolean };

const HWS = '[ \\t\\u00A0\\u2000-\\u200A\\u202F\\u205F\\u3000]';
const PLACE = new RegExp(`(${HWS}*)(—+)(${HWS}*)`, 'gu');
const isHws = (ch: string): boolean => ch !== '' && new RegExp(HWS, 'u').test(ch);
const QUOTES = new Set(['"', "'", '“', '”', '‘', '’', '«', '»', '‹', '›', '„', '‚', '「', '」', '『', '』']);
const CLOSE_BR = new Set([')', ']', '}']);
const OPEN_BR = new Set(['(', '[', '{']);
const PUNCT = new Set(['.', ',', ';', ':', '!', '?', '…']);
const isDigit = (ch: string): boolean => ch !== '' && /\p{Nd}/u.test(ch);
/** End of a line (or block), a space of any kind, or punctuation. */
const endish = (ch: string): boolean => ch === '' || ch === '\n' || /\s/u.test(ch) || PUNCT.has(ch);

/** The places of one chapter for `choice` (`custom`: the typed text, for `choice` "custom"). `leftOut`: places not
 *  offered (a comma cannot open a line). */
export function dashPlaces(r: Reading, choice: DashChoice, custom = ''): { places: DashPlace[]; leftOut: number } {
  const places: DashPlace[] = [];
  let leftOut = 0;
  for (const run of r.runs) {
    if (!run.prose || run.verbatim) continue; // (a log's line is as typed: left alone, as Auto-Format leaves it)
    const s = runText(r, run); // its own characters (BEUK:supsubs: an escape's backslash left out)
    if (s.indexOf('—') === -1) continue;
    const words = r.blocks[run.block]!;
    for (const m of s.matchAll(PLACE)) {
      const i = m.index!;
      const pre = m[1]!, dashes = m[2]!;
      const wStart = run.at + i; // in the block's words: the place's first character
      const wEnd = wStart + m[0].length;
      const L = charBefore(words, wStart);
      const R = charAt(words, wEnd);
      const lineStart = L === '' || L === '\n';
      const lineEnd = R === '' || R === '\n';
      const L2 = charBefore(words, wStart - L.length);
      const R2 = charAt(words, wEnd + R.length);
      const quote = !lineEnd && (CLOSE_BR.has(R) || (QUOTES.has(R) && endish(R2)));
      const open = !lineStart && (OPEN_BR.has(L) || (QUOTES.has(L) && (L2 === '' || L2 === '\n' || /\s/u.test(L2) || OPEN_BR.has(L2))));
      // a space just outside the place: not the dash's own (the place takes every space of its run next to it, so such
      // a space is in the run before or after, across formatting; or the previous place's)
      const wsBefore = !lineStart && isHws(L);
      const wsAfter = !lineEnd && isHws(R);
      const formatBefore = wsBefore && wStart - L.length < run.at;
      const formatAfter = wsAfter && wEnd >= run.at + s.length;
      const punct = PUNCT.has(L) || PUNCT.has(R);
      const digits = isDigit(L) && isDigit(R);
      const note: DashNote | null =
        lineStart ? 'lineStart'
        : lineEnd ? 'lineEnd'
        : quote ? 'quote'
        : open ? 'open'
        : dashes.length > 1 ? 'double'
        : formatBefore || formatAfter ? 'format'
        : punct ? 'punct'
        : digits && choice === 'comma' ? 'digits'
        : null;
      if (lineStart && choice === 'comma') {
        leftOut++;
        continue;
      }
      // the place: the indent before a dash that opens a line stays
      const start = textAt(run, i + (lineStart ? pre.length : 0));
      const end = textAt(run, i + m[0].length);
      const spBefore = lineStart || open || wsBefore ? '' : ' ';
      const spAfter = lineEnd || quote || wsAfter ? '' : ' ';
      const to = choice === 'comma' ? ',' + spAfter : choice === 'en' ? spBefore + '–' + spAfter : choice === 'em' ? spBefore + '—' + spAfter : custom;
      const found = r.text.slice(start, end);
      if (to === found) continue; // already as chosen: no change, not listed
      places.push({ start, end, to, run, found, note, on: note === null });
    }
  }
  return { places, leftOut };
}
