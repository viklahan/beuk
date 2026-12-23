import { getSchema } from '@tiptap/core';
import { DOMSerializer, type Node as PMNode, type Schema } from '@tiptap/pm/model';
import { initProseMirrorDoc } from '@tiptap/y-tiptap';
import type * as Y from 'yjs';
import { bookExtensions } from '../editor/schema';
import { LINE_BREAK } from '../editor/behaviour';
import { isWriterNote } from '../editor/writerNote';

/* BEUK:scrivenings — a chapter drawn as the editor draws it, without an editor: the same schema's own markup
   (editor/schema.ts), so the page's stylesheet sets it word for word where the editor would. Reads the chapter's Yjs
   text; writes nothing. What the editor's VIEW adds to that markup is added here too: the picture in place of its
   marker, a note's look, the backslash of a made line break at no width (behaviour.ts, .ms-brmark), and the break that
   keeps an empty paragraph one line tall. */

let made: { schema: Schema; out: DOMSerializer } | null = null;
function serializer() {
  if (!made) {
    const schema = getSchema(bookExtensions());
    made = { schema, out: DOMSerializer.fromSchema(schema) };
  }
  return made;
}

export type PageWords = { note: string; missing: string; picture: (id: string) => string | null };

export function pageDom(fragment: Y.XmlFragment, words: PageWords): DocumentFragment {
  const { schema, out } = serializer();
  const { doc } = initProseMirrorDoc(fragment, schema);
  const root = out.serializeFragment(doc.content, { document }) as DocumentFragment;
  // node by node beside its element: the serializer gives each block exactly one element, in order
  const walk = (parent: PMNode, el: ParentNode) => {
    parent.forEach((node, _pos, i) => {
      const at = el.children[i] as HTMLElement | undefined;
      if (!at) return;
      if (node.isTextblock) {
        if (isWriterNote(node)) {
          at.classList.add('ms-note');
          at.setAttribute('data-note', words.note);
        }
        const text = node.textContent;
        if (node.type.name === 'paragraph') for (let k = text.lastIndexOf(LINE_BREAK); k !== -1; k = k ? text.lastIndexOf(LINE_BREAK, k - 1) : -1) hideAt(at, k);
        if (node.type.name === 'quoteLine' && i < parent.childCount - 1 && text.endsWith('\\')) hideAt(at, text.length - 1);
        if (node.content.size === 0 || text.endsWith('\n')) at.appendChild(document.createElement('br'));
      } else if (node.type.name === 'image') drawPicture(node, at, words);
      else if (!node.isAtom) walk(node, at);
    });
  };
  walk(doc, root);
  return root;
}

/** The character at `offset` of the element's text, drawn at no width. */
function hideAt(el: HTMLElement, offset: number): void {
  const texts = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = texts.nextNode() as Text | null; n; n = texts.nextNode() as Text | null) {
    if (offset >= n.length) {
      offset -= n.length;
      continue;
    }
    const mark = n.splitText(offset);
    mark.splitText(1);
    const span = document.createElement('span');
    span.className = 'ms-brmark';
    mark.replaceWith(span);
    span.append(mark);
    return;
  }
}

/** As the editor's imageView draws it: the picture over the marker's own words, or the words for one not there. */
function drawPicture(node: PMNode, el: HTMLElement, words: PageWords): void {
  const src = words.picture(String(node.attrs.id ?? ''));
  const own = String(node.attrs.caption ?? node.attrs.alt ?? '');
  const said = src ? own : [own, words.missing].filter(Boolean).join(' · ');
  const kids: HTMLElement[] = [];
  if (src) {
    const img = document.createElement('img');
    img.src = src;
    img.alt = '';
    kids.push(img);
  }
  if (said) {
    const cap = document.createElement('figcaption');
    cap.textContent = said;
    kids.push(cap);
  }
  el.replaceChildren(...kids);
}
