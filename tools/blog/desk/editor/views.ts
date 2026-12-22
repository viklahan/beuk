/* How the sheet shows the blocks the schema cannot draw alone: a picture or a pair (640 px copies, from the draft's folder), a
   section break (the blog's own mark), the sources (one "Sources (n)" line, as readers get them) and a locked block
   (kept as written, with why). Each draws itself again when its node changes; none of them is edited in place. */
import type { Node as PMNode } from 'prosemirror-model';
import { Plugin } from 'prosemirror-state';
import { Decoration, DecorationSet, type NodeView } from 'prosemirror-view';
import type { El, Node } from '../article.js';
import { restOf } from './leadin.js';
import { h, type Ctx } from './ui.js';

/** The tags a picture's caption or a source line holds (the parser's INLINE, the sources' cite and spans). */
const SHOWN = new Set(['a', 'b', 'strong', 'i', 'em', 'code', 'small', 'sup', 'sub', 'br', 'cite', 'span', 'h2', 'ol', 'li', 'section']);

/** Stored markup as DOM, to look at only: known tags, and no attribute but href, class and id. */
export function shown(n: Node): globalThis.Node {
  if (typeof n === 'string') return document.createTextNode(n);
  if (!SHOWN.has(n.tag)) return document.createTextNode(n.children.map((c) => (typeof c === 'string' ? c : '')).join(''));
  const el = document.createElement(n.tag);
  for (const [k, v] of n.attrs) if (k === 'href' || k === 'class' || k === 'id') el.setAttribute(k, v);
  for (const c of n.children) el.append(shown(c));
  return el;
}

abstract class Shown implements NodeView {
  dom: HTMLElement;
  constructor(protected node: PMNode, tag: keyof HTMLElementTagNameMap) {
    this.dom = h(tag);
  }
  abstract draw(): void;
  update(node: PMNode): boolean {
    if (node.type !== this.node.type) return false;
    if (node.attrs !== this.node.attrs) {
      this.node = node;
      this.draw();
    }
    return true;
  }
  ignoreMutation(): boolean {
    return true;
  }
}

export class PictureView extends Shown {
  constructor(node: PMNode, private ctx: Ctx) {
    super(node, 'figure');
    this.draw();
  }
  draw(): void {
    const a = this.node.attrs;
    this.dom.className = `pic${Number(a.height) > Number(a.width) ? ' tall' : ''}`;
    const cap = a.caption as Node[] | null;
    this.dom.replaceChildren(
      h('img', { src: this.ctx.url(String(a.src).replace(/\.jpg$/, '-640.jpg')), width: a.width, height: a.height, alt: a.alt, draggable: 'false' }),
      ...(cap ? [h('figcaption', {}, ...cap.map(shown))] : []),
    );
  }
}

/** A picture pair (V, 2026-12-20): its two 640 px copies side by side, its caption under both, as blog.css sets it. */
export class PairView extends Shown {
  constructor(node: PMNode, private ctx: Ctx) {
    super(node, 'figure');
    this.draw();
  }
  draw(): void {
    const a = this.node.attrs;
    this.dom.className = 'pic pair';
    const cap = a.caption as Node[] | null;
    const img = (p: Record<string, string>) => h('img', { src: this.ctx.url(String(p.src).replace(/\.jpg$/, '-640.jpg')), width: p.width, height: p.height, alt: p.alt, draggable: 'false' });
    this.dom.replaceChildren(img(a.first), img(a.second), ...(cap ? [h('figcaption', {}, ...cap.map(shown))] : []));
  }
}

export class BreakView extends Shown {
  constructor(node: PMNode) {
    super(node, 'div');
    this.draw();
  }
  draw(): void {
    const mark = document.getElementById('ed-break') as HTMLTemplateElement | null;
    const brk = mark ? (mark.content.firstElementChild!.cloneNode(true) as HTMLElement) : h('div', { class: 'brk' }, h('span'), h('span'));
    this.dom.replaceChildren(...brk.childNodes);
    this.dom.className = 'brk';
    this.dom.setAttribute('aria-hidden', 'true');
  }
}

export class SourcesView extends Shown {
  constructor(node: PMNode) {
    super(node, 'section');
    this.dom.className = 'sources';
    // a source's link is for readers: in the editor, clicking it selects the section
    this.dom.addEventListener('click', (e) => {
      if ((e.target as Element).closest('a')) e.preventDefault();
    });
    this.draw();
  }
  draw(): void {
    const section = this.node.attrs.el as El;
    const parts = section.children.filter((c): c is El => typeof c !== 'string');
    const ol = parts.find((p) => p.tag === 'ol');
    const items = ol ? ol.children.filter((c): c is El => typeof c !== 'string') : [];
    // as the renderer: with no source yet, the section as written; else one line that opens the list
    if (!items.length) {
      this.dom.replaceChildren(...parts.map(shown));
      return;
    }
    const wasOpen = (this.dom.querySelector('details') as HTMLDetailsElement | null)?.open ?? false;
    this.dom.replaceChildren(h('details', { class: 'src-all', open: wasOpen },
      h('summary', {}, h('h2', {}, `Sources (${items.length})`)),
      h('ol', {}, ...items.map(shown))));
  }
  stopEvent(e: Event): boolean {
    return !!(e.target as Element).closest?.('summary');
  }
}

export class LockedView extends Shown {
  constructor(node: PMNode) {
    super(node, 'div');
    this.dom.className = 'desk-locked';
    this.draw();
  }
  draw(): void {
    this.dom.replaceChildren(
      h('p', { class: 'desk-locked-why' }, `Kept as written: ${this.node.attrs.why as string}`),
      h('pre', {}, this.node.attrs.raw as string),
    );
  }
}

/** What an empty block is for, said in it until the writer types (a decoration: nothing is written to the file). */
const EMPTY: Record<string, (n: PMNode) => string> = {
  paragraph: (n) => (n.attrs.cls === 'lede' ? 'The opening paragraph' : n.attrs.cls === 'label' ? 'A label' : 'Write here'),
  heading: (n) => (n.attrs.level === 2 ? 'A heading' : 'A sub-heading'),
  plain_p: () => 'The quote',
  quote_words: () => 'The quote',
  quote_cite: () => 'Who said it',
  list_item: () => 'An item',
  table_caption: () => 'The table’s caption',
};
export const placeholders = () => new Plugin({
  props: {
    decorations(state) {
      const marks: Decoration[] = [];
      state.doc.descendants((n, pos, parent, index) => {
        const say = EMPTY[n.type.name];
        if (say && n.content.size === 0) marks.push(Decoration.node(pos, pos + n.nodeSize, { class: 'ed-empty', 'data-empty': say(n) }));
        const rest = restOf(n, pos, parent, index);
        if (rest) marks.push(rest);
        return !n.isTextblock;
      });
      return DecorationSet.create(state.doc, marks);
    },
  },
});
