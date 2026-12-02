import type * as Y from 'yjs';
import { bodyFragment, fragmentText, sectionByKey, sectionKeys } from '@book/editor/index.js';
import { bookMeta, textArrived } from '../book/store';
import type { Closure } from '../closure/index';

/* BEUK:frontishidden (controller review of #127, 2026-12-01). A frontispiece draws only its picture: 1.0's
   frontBackHtml takes the first picture marker in its text and sets the plate (with that marker's caption), in the
   preview, the EPUB and print alike. Any other words in its text stay in the book, untouched, and are not drawn.
   Retyping a section that has words into a frontispiece used to make them vanish from the EPUB and print without a
   word to the writer. Now the retype asks first (Cancel by default), and a frontispiece whose text holds words it does
   not draw says so above its editor. Nothing here writes: the words are the writer's, and they stay. */

/** The words of a section's text that a frontispiece does not draw, counted as the studio counts (1.0's countWords: a
 *  picture marker reads as its caption): the text's words less the caption of the picture it draws (its first). */
export function frontisHiddenWords(c: Closure, text: string, lang?: string): number {
  const all = c.api.countWords(text, lang);
  const tok = c.api.imageTokensIn(text)[0];
  const drawn = tok && tok.caption ? c.api.countWords(tok.caption, lang) : 0;
  return Math.max(0, all - drawn);
}

/** The book's language, as its words are counted in (meta.language; "en" when it has none). */
export function bookLang(ydoc: Y.Doc): string {
  const l = bookMeta(ydoc).language;
  return typeof l === 'string' && l ? l : 'en';
}

/** A section's text as it stands in this tab, or null while it has not arrived (a structure change is refused then). */
export function sectionTextOf(ydoc: Y.Doc, section: Y.Map<unknown>): string | null {
  const key = sectionKeys(ydoc).find((k) => sectionByKey(ydoc, k) === section);
  if (key === undefined) return '';
  if (!textArrived(ydoc, key)) return null;
  const frag = bodyFragment(ydoc, key);
  return frag ? fragmentText(frag) : '';
}
