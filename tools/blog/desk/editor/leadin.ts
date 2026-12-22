/* The editor's copy of src/blog/leadin.ts leadInEnd (V, 2026-12-16: the small caps end where the first sentence
   does). The editor runs in the browser and loads none of the server's code, so the function is kept here byte for
   byte the same; tests/blog.test.ts compares the two. The sheet's decoration (views.ts leadIns) wraps the words after
   it in span.rest, as the blog's renderer does, and blog.css sets them back to plain letters. */

import type { Node as PMNode } from 'prosemirror-model';
import { Decoration } from 'prosemirror-view';

// BEGIN leadInEnd (kept byte for byte the same in tools/blog/desk/editor/leadin.ts)
/** Words that end in a full stop without ending a sentence. */
const NOT_AN_END = new Set(['mr', 'mrs', 'ms', 'dr', 'st', 'mt', 'vs', 'etc', 'e.g', 'i.e', 'no', 'vol', 'p', 'pp', 'ch', 'cf', 'jr', 'sr', 'prof', 'fig', 'ed', 'eds', 'approx', 'ca']);
/**
 * Where the first sentence of a paragraph's text ends: the index just after its closing mark (. ! ? or …) and any
 * closing quotes or brackets, when other words follow it. Null when the paragraph is one sentence. A full stop after
 * a short form (Mr., e.g., etc.) or a single letter (J. K. Rowling) ends nothing, and a sentence ends only before a
 * word that does not start in lower case.
 */
export function leadInEnd(text: string): number | null {
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c !== '.' && c !== '!' && c !== '?' && c !== '…') continue;
    let j = i + 1;
    while (j < text.length && /[.!?…]/.test(text[j])) j++;
    while (j < text.length && /[’”"')\]»]/.test(text[j])) j++;
    if (j >= text.length || !/\s/.test(text[j])) continue;
    let k = j;
    while (k < text.length && /\s/.test(text[k])) k++;
    if (k >= text.length) return null;
    if (/\p{Ll}/u.test(text[k])) continue;
    if (c === '.') {
      const word = /([\p{L}.]+)$/u.exec(text.slice(0, i))?.[1].toLowerCase() ?? '';
      if (NOT_AN_END.has(word) || /^\p{L}$/u.test(word)) continue;
    }
    return j;
  }
  return null;
}
// END leadInEnd

/** A section's opening paragraph (a plain one straight after a heading of the article's own level, the one blog.css
 *  sets in small caps): the words after its first sentence, wrapped in span.rest as the blog's renderer wraps them, so
 *  the small caps end with the sentence here too (V, 2026-12-16). A decoration: nothing is written to the file. */
export function restOf(n: PMNode, pos: number, parent: PMNode | null, index: number): Decoration | null {
  if (n.type.name !== 'paragraph' || n.attrs.cls || !parent || index === 0) return null;
  const before = parent.child(index - 1);
  if (before.type.name !== 'heading' || before.attrs.level !== 2) return null;
  // the paragraph's text, a stand-in character for each inline node that is not text, so an index is a position
  let text = '';
  n.forEach((c) => { text += c.isText ? c.text! : '\ufffc'.repeat(c.nodeSize); });
  const end = leadInEnd(text);
  return end === null ? null : Decoration.inline(pos + 1 + end, pos + n.nodeSize - 1, { class: 'rest' });
}
