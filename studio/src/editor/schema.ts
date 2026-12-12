import { Mark, Node, type AnyExtension, type Attributes } from '@tiptap/core';
import type { MarkSpec, NodeSpec, DOMOutputSpec, Node as PMNode, Mark as PMMark } from '@tiptap/pm/model';
import type { NodeView } from '@tiptap/pm/view';
import { TRACKING_EM, TRACKING_STEPS, bookSchema, headingLevel, listMark, type TrackingStep } from '@book/editor/index.js';

/* The TipTap editor's schema, GENERATED from Part B's bookSchema
   (src/book/editor/schema.ts) so the two cannot drift: the same node and
   mark names, attribute names and defaults (null where null), content
   expressions, groups, `whitespace: 'pre'`, `code`, `atom`, `inclusive`.
   test/editor-schema.test.ts compares the resulting ProseMirror schema with
   bookSchema field by field.

   - Marks are `em` and `strong` (no StarterKit: its `italic`/`bold`/
     `hardBreak`/`blockquote` differ), no TrailingNode, and nothing that
     normalises a document when it opens.
   - Every block's `pre` and `post` are `keepOnSplit: false` (an editor
     split must not copy a separator), and no attribute is written to the DOM
     as is (`rendered: false`): toDOM below draws what the writer sees.
   - The DOM is for display only. The book's text lives in the Y fragment;
     y-tiptap never parses the DOM, and paste falls back to the defaults. */

const SEPARATORS = new Set(['pre', 'post']);

function attributesOf(spec: NodeSpec | MarkSpec): Attributes {
  const out: Attributes = {};
  for (const [name, a] of Object.entries(spec.attrs ?? {})) {
    out[name] = { default: (a as { default?: unknown }).default, rendered: false, keepOnSplit: !SEPARATORS.has(name) };
  }
  return out;
}

const str = (v: unknown): string => (v == null ? '' : String(v));
/** A numbered item's mark as the book stores it: the number, then "." or ")". */
const LIST_NUMBER_MARK = /^(\d{1,3})[.)]$/;
/** The bullets every list of them is drawn with the book's own disc for: "-", "*", "•". */
const LIST_OWN_BULLET = /^[-*•]$/;

const SAFE_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);

/** The href the PAGE gets for a link (display only: the stored attr, and so the book's text, is never touched).
 *  http, https, mailto and relative or fragment hrefs (resolved against the page) pass as written; anything else
 *  (javascript:, data:, vbscript:, file:, blob:, unparsable) becomes "#". ASCII control characters and whitespace
 *  are dropped before the check, because browsers ignore them inside a scheme ("java\tscript:"). */
export function safeHref(v: unknown): string {
  const raw = str(v);
  const probe = raw.replace(/[\u0000-\u0020\u007f]/g, '');
  let url: URL;
  try {
    url = new URL(probe, globalThis.location?.href ?? 'https://beuk.invalid/');
  } catch {
    return '#';
  }
  return SAFE_PROTOCOLS.has(url.protocol) ? raw : '#';
}

/** The book's pictures, as the editor draws a picture marker (display only: nothing here is written to the book). */
export type EditorPictures = {
  /** The picture's address for an <img>, or null when the book's library has no such picture. */
  src: (id: string) => string | null;
  /** What a marker says when its picture is not in the library, in the writer's language. */
  missing: () => string;
  /** Call `fn` whenever the library changes; returns the way to stop. */
  subscribe?: (fn: () => void) => () => void;
};

/** The words under a picture marker: its caption, else its alt text, as the marker holds them (never the picture's id). */
const markerWords = (n: PMNode): string => str(n.attrs.caption ?? n.attrs.alt);

/** What each block looks like on the page. Leaf atoms show their source-ish text; nothing here is read back. */
const NODE_DOM: Record<string, (node: PMNode) => DOMOutputSpec> = {
  doc: () => ['div', 0],
  paragraph: () => ['p', 0],
  footnoteDef: (n) => ['p', { class: 'ms-fndef', 'data-n': str(n.attrs.n), 'data-caret': n.attrs.caret ? '^' : '' }, 0],
  // the page itself draws a picture marker with imageView (the picture); this is the markup a copy of it carries
  image: (n) => ['figure', { class: 'ms-image', 'data-id': str(n.attrs.id), contenteditable: 'false' }, ['figcaption', {}, markerWords(n)]],
  sceneBreak: (n) => ['div', { class: 'ms-scene', contenteditable: 'false' }, str(n.attrs.raw)],
  container: (n) => ['div', { class: 'ms-container', 'data-open': str(n.attrs.open) }, 0],
  // wave 2a (B6): 1.0's emitText draws "# " as h2.inhead and "## " as h3.inhead, a quote as a blockquote, a list as
  // ul/ol.book-list (an ordered list starts at its first number)
  // BEUK:headdepths: and "### " to "##### " as h4 to h6 (a heading at each depth a section holds)
  heading: (n) => ['h' + (headingLevel(n.attrs.level) + 1), { class: 'inhead ms-heading' }, 0],
  quote: () => ['blockquote', { class: 'ms-quote' }, 0],
  quoteLine: () => ['p', { class: 'ms-qline' }, 0],
  list: (n) => {
    const first = listMark(n.firstChild?.attrs.marker);
    const m = LIST_NUMBER_MARK.exec(first);
    if (m) return ['ol', { class: 'book-list ms-list', ...(m[1] !== '1' && { start: String(parseInt(m[1]!, 10)) }) }, 0];
    return [LIST_OWN_BULLET.test(first) || !/[A-Za-z0-9]/.test(first) ? 'ul' : 'ol', { class: 'book-list ms-list' }, 0];
  },
  // BEUK:listmarksgiven — each numbered item is drawn under the number the book stores for it (<li value>, as the
  // typeset page sets it): the editor counted on from the first number, so a list stored 3. 7. 9. was drawn 3, 4, 5.
  // BEUK:listmarkstyped — and an item whose mark the list's own number or disc does not draw ("2)", "b.", "iv.",
  // "(c)", "+", "◆", "●") is drawn under that mark as typed (data-mark, set by shell.css in the marker's place)
  listItem: (n) => {
    const mark = listMark(n.attrs.marker);
    const m = LIST_NUMBER_MARK.exec(mark);
    const own = m ? mark.endsWith('.') : LIST_OWN_BULLET.test(mark) || mark === '';
    const attrs = { ...(m && { value: String(parseInt(m[1]!, 10)) }), ...(!own && { class: 'ms-li-typed', 'data-mark': mark }) };
    return ['li', attrs, 0];
  },
  rawBlock: () => ['pre', { class: 'ms-raw' }, 0],
};

const MARK_DOM: Record<string, (mark: PMMark) => DOMOutputSpec> = {
  link: (m) => ['a', { href: safeHref(m.attrs.href), rel: 'noopener noreferrer nofollow', target: '_blank' }, 0],
  em: () => ['em', 0],
  strong: () => ['strong', 0],
  // BEUK:supsubs — the elements the preview sets (inlineMd), each classed "wmark" here (the book CSS sizes sup.wmark and
  // sub.wmark; the paste rules below know the editor's own by it)
  s: () => ['s', { class: 'wmark' }, 0],
  sup: () => ['sup', { class: 'wmark' }, 0],
  sub: () => ['sub', { class: 'wmark' }, 0],
  // BEUK:tracking — the span the preview sets (inlineMd: span.trk.trk-STEP), spaced here by its own em (the editor does
  // not load the book's stylesheet); the class is what the paste rule below knows the editor's own by
  tracking: (m) => {
    const step = (TRACKING_STEPS as readonly string[]).includes(String(m.attrs.step)) ? (String(m.attrs.step) as TrackingStep) : 'wide';
    return ['span', { class: 'trk trk-' + step, style: 'letter-spacing: ' + TRACKING_EM[step] + 'em' }, 0];
  },
  footnoteRef: () => ['span', { class: 'ms-fnref' }, 0],
  rawInline: () => ['span', { class: 'ms-rawinline' }, 0],
};

/** Paste: only the plain, unambiguous tags (everything else arrives as text and is normalised). */
const NODE_PARSE: Record<string, { tag: string; preserveWhitespace?: 'full' }[]> = {
  paragraph: [{ tag: 'p' }],
  rawBlock: [{ tag: 'pre', preserveWhitespace: 'full' }],
};
const MARK_PARSE: Record<string, { tag: string; getAttrs?: (el: HTMLElement) => Record<string, string> | false }[]> = {
  em: [{ tag: 'em' }, { tag: 'i' }],
  strong: [{ tag: 'strong' }, { tag: 'b' }],
  // BEUK:supsubs — the editor's own elements only (classed "wmark"): a cut or copy inside the editor pastes them back;
  // a plain <s>, <sup> or <sub> from elsewhere stays plain text (R5)
  s: [{ tag: 's.wmark' }],
  sup: [{ tag: 'sup.wmark' }],
  sub: [{ tag: 'sub.wmark' }],
  // BEUK:tracking — a cut or copy of spaced words pastes them back spaced, with their step; any other span is plain text
  tracking: [{ tag: 'span.trk', getAttrs: (el) => { const k = /\btrk-(tight|snug|open|wide|display)\b/.exec(el.className)?.[1]; return k ? { step: k } : false; } }],
};

/* A picture marker on the page (V on prod, 2026-12-01: the Frontispiece showed "s71fcgx3", its stored text being
   "![](img:s71fcgx3)"): the picture itself, from the book's library, and under it the marker's caption or alt text.
   A marker with neither drew its id, the library's internal key. Now the id is never drawn: a picture the library
   does not have says so in the writer's words. Redrawn when the marker changes and when the library does. */
function imageView(pictures: EditorPictures | undefined) {
  return ({ node }: { node: PMNode }): NodeView => {
    let cur = node;
    const dom = document.createElement('figure');
    dom.className = 'ms-image';
    dom.contentEditable = 'false';
    const draw = () => {
      const id = str(cur.attrs.id);
      dom.setAttribute('data-id', id);
      const src = pictures && id ? pictures.src(id) : null;
      const words = markerWords(cur);
      const said = src || !pictures ? words : [words, pictures.missing()].filter(Boolean).join(' · ');
      const kids: HTMLElement[] = [];
      if (src) {
        const img = document.createElement('img');
        img.src = src;
        img.alt = ''; // the marker's own words stand under it
        kids.push(img);
      }
      if (said) {
        const cap = document.createElement('figcaption');
        cap.textContent = said;
        kids.push(cap);
      }
      dom.replaceChildren(...kids);
    };
    draw();
    const off = pictures?.subscribe?.(draw);
    return {
      dom,
      update: (n) => {
        if (n.type !== cur.type) return false;
        cur = n;
        draw();
        return true;
      },
      destroy: () => off?.(),
      ignoreMutation: () => true,
    };
  };
}

function nodeExtension(name: string, spec: NodeSpec, pictures?: EditorPictures): AnyExtension {
  const dom = NODE_DOM[name];
  return Node.create({
    name,
    topNode: name === 'doc',
    ...(spec.group !== undefined && { group: spec.group }),
    ...(spec.content !== undefined && { content: spec.content }),
    ...(spec.marks !== undefined && { marks: spec.marks }),
    ...(spec.inline !== undefined && { inline: spec.inline }),
    ...(spec.atom !== undefined && { atom: spec.atom }),
    ...(spec.code !== undefined && { code: spec.code }),
    ...(spec.whitespace !== undefined && { whitespace: spec.whitespace }),
    addAttributes: () => attributesOf(spec),
    parseHTML: () => NODE_PARSE[name] ?? [],
    ...(dom && { renderHTML: ({ node }: { node: PMNode }) => dom(node) }),
    ...(name === 'image' && { addNodeView: () => imageView(pictures) }),
  });
}

function markExtension(name: string, spec: MarkSpec): AnyExtension {
  const dom = MARK_DOM[name];
  if (!dom) throw new Error(`the editor has no DOM for the book mark "${name}"`);
  return Mark.create({
    name,
    ...(spec.inclusive !== undefined && { inclusive: spec.inclusive }),
    ...(spec.excludes !== undefined && { excludes: spec.excludes }),
    addAttributes: () => attributesOf(spec),
    parseHTML: () => MARK_PARSE[name] ?? [],
    renderHTML: ({ mark }: { mark: PMMark }) => dom(mark),
  });
}

/** One TipTap extension per node and mark of bookSchema, in its order (`pictures`: the book's, for picture markers). */
export function bookExtensions(pictures?: EditorPictures): AnyExtension[] {
  const out: AnyExtension[] = [];
  bookSchema.spec.nodes.forEach((name, spec) => {
    if (name !== 'text' && !NODE_DOM[name]) throw new Error(`the editor has no DOM for the book node "${name}"`);
    out.push(nodeExtension(name, spec, pictures));
  });
  bookSchema.spec.marks.forEach((name, spec) => out.push(markExtension(name, spec)));
  return out;
}
