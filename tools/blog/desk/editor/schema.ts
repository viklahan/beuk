/* The blog desk's editing schema (tools/blogeditor.spec, section 2): one ProseMirror node for each stored block,
   laid out in the DOM the way the renderer lays out the article, so the sheet is styled by blog.css itself.
   No Node imports: this runs in the browser, and in the tests under Node. */
import { Schema, type DOMOutputSpec, type Node as PMNode } from 'prosemirror-model';

const inlineText = { content: 'inline*' };
/** The little of a DOM element the paste rules read: the schema also runs under Node, which has no DOM. */
type Pasted = { getAttribute(name: string): string | null; classList: { contains(name: string): boolean } };

export const schema = new Schema({
  nodes: {
    doc: { content: '(block | closer | sources)*' },
    text: { group: 'inline' },
    hard_break: { group: 'inline', inline: true, selectable: false, toDOM: () => ['br'] as DOMOutputSpec, parseDOM: [{ tag: 'br' }] },
    /** A note mark, kept as stored (three forms: spec 2, INLINE): its markup lives in `el`. */
    note: {
      group: 'inline', inline: true, atom: true, selectable: true,
      attrs: { el: {}, ids: { default: [] } },
      toDOM: (n: PMNode) => ['sup', { class: 'desk-note', title: `Source ${(n.attrs.ids as number[]).join(', ')}` }, (n.attrs.ids as number[]).join(',')] as DOMOutputSpec,
    },

    // TEXT
    paragraph: {
      group: 'block', ...inlineText, attrs: { cls: { default: '' } },
      toDOM: (n: PMNode) => (n.attrs.cls ? ['p', { class: n.attrs.cls }, 0] : ['p', 0]) as DOMOutputSpec,
      parseDOM: [{ tag: 'p.lede', attrs: { cls: 'lede' } }, { tag: 'p.label', attrs: { cls: 'label' } }, { tag: 'p' }],
    },
    heading: {
      group: 'block', ...inlineText, attrs: { level: { default: 2 } }, defining: true,
      toDOM: (n: PMNode) => [`h${n.attrs.level}`, 0] as DOMOutputSpec,
      parseDOM: [{ tag: 'h2', attrs: { level: 2 } }, { tag: 'h3', attrs: { level: 3 } }, { tag: 'h1', attrs: { level: 2 } }, { tag: 'h4', attrs: { level: 3 } }],
    },

    // QUOTES
    pull: { group: 'block', content: 'plain_p quote_cite?', defining: true, toDOM: () => ['aside', { class: 'pull' }, 0] as DOMOutputSpec },
    /** A quote in its one-line form: words, then at most one cite. */
    quote: { group: 'block', content: 'quote_words quote_cite?', defining: true, toDOM: () => ['blockquote', 0] as DOMOutputSpec },
    /** A quote of paragraphs. */
    quote_paras: { group: 'block', content: 'plain_p+', defining: true, toDOM: () => ['blockquote', 0] as DOMOutputSpec },
    excerpt: { group: 'block', content: 'plain_p+', defining: true, toDOM: () => ['blockquote', { class: 'excerpt' }, 0] as DOMOutputSpec },
    /** A featured quote (V, 2026-12-07): a one-line quote that blog.css sets in the pull quote's look. */
    featured: { group: 'block', content: 'quote_words quote_cite?', defining: true, toDOM: () => ['blockquote', { class: 'featured' }, 0] as DOMOutputSpec },
    quote_words: { ...inlineText, toDOM: () => ['span', { class: 'desk-quote-words' }, 0] as DOMOutputSpec },
    quote_cite: { ...inlineText, toDOM: () => ['cite', 0] as DOMOutputSpec },
    // a pasted <p> inside a quote is the quote's paragraph; anywhere else it is an article paragraph (above)
    plain_p: { ...inlineText, toDOM: () => ['p', 0] as DOMOutputSpec, parseDOM: [{ tag: 'p', priority: 60, context: 'pull/|quote_paras/|excerpt/' }] },

    // LISTS: bullets, numbers, checks, numbered checks (one li a line, no nesting)
    list: {
      group: 'block', content: 'list_item+', attrs: { ordered: { default: false }, check: { default: false }, start: { default: null } },
      toDOM: (n: PMNode) => {
        const a: Record<string, string> = {};
        if (n.attrs.check) a.class = 'check';
        if (n.attrs.start !== null) a.start = String(n.attrs.start);
        return [n.attrs.ordered ? 'ol' : 'ul', a, 0] as DOMOutputSpec;
      },
      parseDOM: [
        { tag: 'ul', getAttrs: (d: Pasted) => ({ ordered: false, check: d.classList.contains('check') }) },
        { tag: 'ol', getAttrs: (d: Pasted) => ({ ordered: true, check: d.classList.contains('check') }) },
      ],
    },
    list_item: {
      ...inlineText, defining: true, toDOM: () => ['li', 0] as DOMOutputSpec,
      // Google Docs puts each pasted list line in a <p>: passed over, its words kept in the line
      parseDOM: [{ tag: 'li' }, { tag: 'p', context: 'list_item/', skip: true, priority: 70 }],
    },

    // BOXES AND DATA
    example: { group: 'block', content: '(paragraph | list)+', defining: true, toDOM: () => ['div', { class: 'example' }, 0] as DOMOutputSpec },
    table: {
      group: 'block', content: 'table_caption? (table_head | table_body | table_row)+', attrs: { wrapped: { default: true } }, isolating: true,
      toDOM: (n: PMNode) => (n.attrs.wrapped ? ['div', { class: 'tablewrap' }, ['table', 0]] : ['table', 0]) as DOMOutputSpec,
    },
    table_caption: { ...inlineText, toDOM: () => ['caption', 0] as DOMOutputSpec },
    table_head: { content: 'table_row+', toDOM: () => ['thead', 0] as DOMOutputSpec },
    table_body: { content: 'table_row+', toDOM: () => ['tbody', 0] as DOMOutputSpec },
    table_row: {
      content: 'table_cell+', attrs: { grp: { default: false }, gaps: { default: null } },
      toDOM: (n: PMNode) => (n.attrs.grp ? ['tr', { class: 'grp' }, 0] : ['tr', 0]) as DOMOutputSpec,
    },
    /** A cell, th or td, with its attributes in the order they were stored. */
    table_cell: {
      ...inlineText, isolating: true, attrs: { header: { default: false }, attrs: { default: [] } },
      toDOM: (n: PMNode) => [n.attrs.header ? 'th' : 'td', Object.fromEntries(n.attrs.attrs as [string, string][]), 0] as DOMOutputSpec,
    },

    /** A code block (V, 2026-12-20): its lines as plain text, no marks; Enter starts a new line in it. Stored as
     *  <pre><code> with a <br /> between lines (../article.ts). */
    code_block: {
      group: 'block', content: 'text*', marks: '', code: true, defining: true,
      toDOM: () => ['pre', ['code', 0]] as DOMOutputSpec,
      parseDOM: [{ tag: 'pre', preserveWhitespace: 'full' as const }],
    },

    // PICTURES AND BREAKS
    /** figure.pic, in the one form the blog serves: its caption kept as stored markup. */
    picture: {
      group: 'block', atom: true, selectable: true, draggable: true,
      attrs: { src: {}, width: {}, height: {}, alt: { default: '' }, caption: { default: null } },
      toDOM: (n: PMNode) => ['figure', { class: 'pic' }, ['img', { src: n.attrs.src, width: n.attrs.width, height: n.attrs.height, alt: n.attrs.alt }]] as DOMOutputSpec,
    },
    /** figure.pic.pair: two pictures side by side under one caption (V, 2026-12-20). Each picture's file, size and
     *  alt in `first` and `second`; the caption kept as stored markup. */
    picture_pair: {
      group: 'block', atom: true, selectable: true, draggable: true,
      attrs: { first: {}, second: {}, caption: { default: null } },
      toDOM: (n: PMNode) => ['figure', { class: 'pic pair' }, ...[n.attrs.first, n.attrs.second].map((p: Record<string, string>) =>
        ['img', { src: p.src, width: p.width, height: p.height, alt: p.alt }])] as DOMOutputSpec,
    },
    hr: { group: 'block', atom: true, selectable: true, toDOM: () => ['div', { class: 'brk', 'aria-hidden': 'true' }, ['span'], ['span']] as DOMOutputSpec },

    // ENDING
    /** The closing section: the renderer's withCloser, as a real section, so blog.css draws the card. */
    closer: { content: 'block+', defining: true, toDOM: () => ['section', { class: 'closer' }, 0] as DOMOutputSpec },
    /** The sources, kept as their element: edited in the sources editor, shown as the reader gets them. */
    sources: { atom: true, selectable: true, attrs: { el: {} }, toDOM: () => ['section', { class: 'sources' }] as DOMOutputSpec },

    /** A block the desk does not offer in this form: shown, never rewritten (spec 2). */
    locked: {
      group: 'block', atom: true, selectable: true, attrs: { raw: {}, why: { default: '' } },
      toDOM: (n: PMNode) => ['div', { class: 'desk-locked', title: n.attrs.why }, ['pre', n.attrs.raw]] as DOMOutputSpec,
    },
  },
  marks: {
    // the order is the nesting order, outermost first
    link: {
      attrs: { href: {} }, inclusive: false,
      toDOM: (m) => ['a', { href: m.attrs.href }, 0],
      // pasted links: the kinds the posts hold (https://, http://, the site's own /paths); any other keeps its words only
      parseDOM: [{ tag: 'a[href]', getAttrs: (d: Pasted) => (/^(?:https?:\/\/|\/(?!\/))/.test(d.getAttribute('href') ?? '') ? { href: d.getAttribute('href') } : false) }],
    },
    // A pasted document's bold and italic set by a style (Google Docs) come in as the toolbar writes them. Only an
    // element's own style attribute is read (never the computed look), and the stored posts carry none.
    strong: {
      toDOM: () => ['strong', 0],
      parseDOM: [{ tag: 'strong' }, { style: 'font-weight', getAttrs: (v: string) => (/^(?:bold(?:er)?|[5-9]\d\d)$/.test(v.trim()) ? null : false) }],
    },
    // Google Docs wraps all it copies in <b style="font-weight:normal">: that b is no bold
    // A <b> that states its weight is read by the weight alone (strong's style rule): Docs wraps a copy in
    // <b style="font-weight:normal">, and a <b style="font-weight:700"> would come in as both b and strong
    b: { toDOM: () => ['b', 0], parseDOM: [{ tag: 'b', getAttrs: (d: Pasted) => (/font-weight\s*:/.test(d.getAttribute('style') ?? '') ? false : null) }] },
    em: { toDOM: () => ['em', 0], parseDOM: [{ tag: 'em' }, { style: 'font-style=italic' }] },
    i: { toDOM: () => ['i', 0], parseDOM: [{ tag: 'i' }] },
    code: { toDOM: () => ['code', 0], parseDOM: [{ tag: 'code' }] },
    small: { toDOM: () => ['small', 0], parseDOM: [{ tag: 'small' }] },
    sub: { excludes: 'sup', toDOM: () => ['sub', 0], parseDOM: [{ tag: 'sub' }] },
    sup: { excludes: 'sub', toDOM: () => ['sup', 0], parseDOM: [{ tag: 'sup' }] },
  },
});
