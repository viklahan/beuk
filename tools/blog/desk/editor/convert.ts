/* Between the desk's article model (../article.ts) and the editor's document (./schema.ts).

   Read: each stored block becomes one node. A block that would not come back byte for byte through the editor is
   kept as a locked node holding its bytes (spec 2, "kept byte for byte, shown locked, never rewritten").
   Save: every node is written the way the importer writes it, and then held to two checks (spec 7):
   - a block the writer did not touch (the very node that was read) must write back exactly as it was read;
   - the whole file must read back as the same blocks, so the line layout the tests rely on holds (rule e).
   A save that fails either check writes nothing and says why.

   No Node imports: this runs in the browser, and in the tests under Node. */
import { Fragment, type Mark, type Node as PMNode } from 'prosemirror-model';
import { EditorState, NodeSelection, Selection, TextSelection, type Transaction } from 'prosemirror-state';
import { type Article, type Block, type El, type FrontLine, type Node, parseArticle, serialize } from '../article.js';
import { schema } from './schema.js';

export const els = (el: El) => el.children.filter((c): c is El => typeof c !== 'string');
export const attr = (el: El, k: string) => el.attrs.find(([n]) => n === k)?.[1];
export const make = (tag: string, attrs: [string, string][] = [], children: Node[] = []): El => ({ tag, attrs, children });

// ---------------------------------------------------------------- note marks

const NUMBER = /^\[?\d+\]?$/;
/** A link to a source holding only its number, bare or in a sup: <a href="#s4">4</a>, <a href="#s4"><sup>[4]</sup></a>. */
function noteAnchor(el: El): number | null {
  const m = el.tag === 'a' && el.attrs.length === 1 ? /^#s(\d+)$/.exec(attr(el, 'href') ?? '') : null;
  if (!m || el.children.length !== 1) return null;
  const only = el.children[0];
  const ok = typeof only === 'string'
    ? NUMBER.test(only)
    : only.tag === 'sup' && only.attrs.length === 0 && only.children.length === 1 && typeof only.children[0] === 'string' && NUMBER.test(only.children[0]);
  return ok ? Number(m[1]) : null;
}
/** The sources a note mark points at, or null when el is no note mark (spec 2, INLINE: three stored forms). */
export function noteIds(el: El): number[] | null {
  const one = noteAnchor(el);
  if (one !== null) return [one];
  if (el.tag !== 'sup' || el.attrs.length) return null;
  const ids: number[] = [];
  for (const c of el.children) {
    if (typeof c === 'string') {
      if (!/^[\s,;–-]*$/.test(c)) return null;
    } else {
      const n = noteAnchor(c);
      if (n === null) return null;
      ids.push(n);
    }
  }
  return ids.length ? ids : null;
}
/** A note mark as "Cite a source" writes it: the first stored form (spec 2). */
export function noteFor(n: number): El {
  return make('sup', [], [make('a', [['href', `#s${n}`]], [String(n)])]);
}

// ---------------------------------------------------------------- stored block -> node

function inline(nodes: Node[], marks: readonly Mark[] = []): PMNode[] {
  const out: PMNode[] = [];
  for (const n of nodes) {
    if (typeof n === 'string') {
      if (n) out.push(schema.text(n, marks));
      continue;
    }
    const ids = noteIds(n);
    if (ids) {
      out.push(schema.nodes.note.create({ el: n, ids }, null, marks));
      continue;
    }
    if (n.tag === 'br') {
      out.push(schema.nodes.hard_break.create(null, null, marks));
      continue;
    }
    const type = n.tag === 'a' ? schema.marks.link : schema.marks[n.tag];
    if (!type) throw new Error(`<${n.tag}> inside the words`);
    out.push(...inline(n.children, type.create(n.tag === 'a' ? { href: attr(n, 'href') } : null).addToSet(marks)));
  }
  return out;
}
const text = (type: string, el: El, attrs: Record<string, unknown> | null = null) => schema.nodes[type].create(attrs, inline(el.children));

/** A one-line quote's words, then its cite if it has one (an empty quote has neither yet). */
function quoteLine(el: El): PMNode[] {
  const last = el.children[el.children.length - 1];
  const cite = last !== undefined && typeof last !== 'string' && last.tag === 'cite' ? last : null;
  const words = schema.nodes.quote_words.create(null, inline(cite ? el.children.slice(0, -1) : el.children));
  return [words, ...(cite ? [text('quote_cite', cite)] : [])];
}

function list(el: El): PMNode {
  const start = attr(el, 'start');
  return schema.nodes.list.create(
    { ordered: el.tag === 'ol', check: attr(el, 'class') === 'check', start: start === undefined ? null : Number(start) },
    els(el).map((li) => text('list_item', li)),
  );
}
function table(el: El, wrapped: boolean): PMNode {
  const row = (tr: El) => {
    // a row stored across lines keeps the space between its cells (ebook-mistakes-writers-make has such rows)
    const gaps = [''];
    for (const c of tr.children) {
      if (typeof c === 'string') gaps[gaps.length - 1] += c;
      else gaps.push('');
    }
    return schema.nodes.table_row.create({ grp: attr(tr, 'class') === 'grp', gaps: gaps.some(Boolean) ? gaps : null },
      els(tr).map((c) => schema.nodes.table_cell.create({ header: c.tag === 'th', attrs: c.attrs }, inline(c.children))));
  };
  return schema.nodes.table.create({ wrapped }, els(el).map((part) => {
    if (part.tag === 'caption') return text('table_caption', part);
    if (part.tag === 'tr') return row(part);
    return schema.nodes[part.tag === 'thead' ? 'table_head' : 'table_body'].create(null, els(part).map(row));
  }));
}

function toNode(b: Block): PMNode {
  const el = b.el!;
  const kids = els(el);
  switch (b.kind) {
    case 'paragraph': return text('paragraph', el);
    case 'lede': return text('paragraph', el, { cls: 'lede' });
    case 'label': return text('paragraph', el, { cls: 'label' });
    case 'heading': return text('heading', el, { level: 2 });
    case 'subheading': return text('heading', el, { level: 3 });
    case 'break': return schema.nodes.hr.create();
    case 'pull': return schema.nodes.pull.create(null, [text('plain_p', kids[0]), ...(kids[1] ? [text('quote_cite', kids[1])] : [])]);
    case 'quote':
      if (kids.some((k) => k.tag === 'p')) return schema.nodes.quote_paras.create(null, kids.map((p) => text('plain_p', p)));
      return schema.nodes.quote.create(null, quoteLine(el));
    case 'featured': return schema.nodes.featured.create(null, quoteLine(el));
    case 'excerpt': return schema.nodes.excerpt.create(null, kids.map((p) => text('plain_p', p)));
    case 'bullets': case 'numbered': case 'checks': case 'numbered-checks': return list(el);
    case 'example': return schema.nodes.example.create(null, kids.map((k) => (k.tag === 'p' ? text('paragraph', k, { cls: attr(k, 'class') ?? '' }) : list(k))));
    case 'table': return el.tag === 'div' ? table(kids[0], true) : table(el, false);
    case 'picture': {
      const img = kids[0];
      const cap = kids[1];
      return schema.nodes.picture.create({
        src: attr(img, 'src'), width: attr(img, 'width'), height: attr(img, 'height'), alt: attr(img, 'alt') ?? '',
        caption: cap ? cap.children : null,
      });
    }
    case 'pair': {
      const [one, two, cap] = kids;
      const pic = (img: El) => ({ src: attr(img, 'src'), width: attr(img, 'width'), height: attr(img, 'height'), alt: attr(img, 'alt') ?? '' });
      return schema.nodes.picture_pair.create({ first: pic(one), second: pic(two), caption: cap ? cap.children : null });
    }
    case 'code': {
      const lines = (kids[0].children as Node[]).map((c) => (typeof c === 'string' ? c : '\n')).join('');
      return schema.nodes.code_block.create(null, lines ? schema.text(lines) : null);
    }
    case 'sources': return schema.nodes.sources.create({ el });
    default: throw new Error(`a ${b.kind} block`);
  }
}

const locked = (raw: string, why: string) => schema.nodes.locked.create({ raw, why });

/** One stored block as the editor's node; locked when the editor could not give its bytes back unchanged. */
export function blockToNode(b: Block): PMNode {
  if (b.kind === 'locked' || !b.el) return locked(b.raw, b.why ?? 'not a block the desk reads');
  let n: PMNode;
  try {
    n = toNode(b);
    n.check();
  } catch (e) {
    return locked(b.raw, `the editor cannot hold it: ${(e as Error).message}`);
  }
  const el = nodeToEl(n);
  return el && serialize(el) === b.raw ? n : locked(b.raw, 'the editor would write it back differently');
}

// ---------------------------------------------------------------- node -> stored block

function inlineEls(content: Fragment): Node[] {
  const top: Node[] = [];
  const open: { mark: Mark; el: El }[] = [];
  const here = () => (open.length ? open[open.length - 1].el.children : top);
  content.forEach((child) => {
    let keep = 0;
    while (keep < open.length && keep < child.marks.length && child.marks[keep].eq(open[keep].mark)) keep++;
    open.length = keep;
    for (const m of child.marks.slice(keep)) {
      const el = m.type === schema.marks.link ? make('a', [['href', m.attrs.href as string]]) : make(m.type.name);
      here().push(el);
      open.push({ mark: m, el });
    }
    if (child.isText) here().push(child.text!);
    else if (child.type === schema.nodes.hard_break) here().push(make('br'));
    else if (child.type === schema.nodes.note) here().push(child.attrs.el as El);
  });
  return top;
}
const words = (tag: string, n: PMNode, attrs: [string, string][] = []) => make(tag, attrs, inlineEls(n.content));
const children = (n: PMNode, f: (c: PMNode) => El) => {
  const out: El[] = [];
  n.forEach((c) => out.push(f(c)));
  return out;
};

/** A node as the stored block the importer would write; null for a locked block, which is written as read. */
export function nodeToEl(n: PMNode): El | null {
  switch (n.type.name) {
    case 'paragraph': return words('p', n, n.attrs.cls ? [['class', n.attrs.cls as string]] : []);
    case 'plain_p': return words('p', n);
    case 'heading': return words(`h${n.attrs.level}`, n);
    case 'hr': return make('hr');
    case 'pull': return make('aside', [['class', 'pull']], children(n, (c) => words(c.type === schema.nodes.quote_cite ? 'cite' : 'p', c)));
    case 'quote': return make('blockquote', [], [...inlineEls(n.child(0).content), ...(n.childCount > 1 ? [words('cite', n.child(1))] : [])]);
    case 'featured': return make('blockquote', [['class', 'featured']], [...inlineEls(n.child(0).content), ...(n.childCount > 1 ? [words('cite', n.child(1))] : [])]);
    case 'quote_paras': return make('blockquote', [], children(n, (c) => words('p', c)));
    case 'excerpt': return make('blockquote', [['class', 'excerpt']], children(n, (c) => words('p', c)));
    case 'list': {
      const attrs: [string, string][] = [];
      if (n.attrs.check) attrs.push(['class', 'check']);
      if (n.attrs.start !== null) attrs.push(['start', String(n.attrs.start)]);
      return make(n.attrs.ordered ? 'ol' : 'ul', attrs, children(n, (li) => words('li', li)));
    }
    case 'example': return make('div', [['class', 'example']], children(n, (c) => nodeToEl(c)!));
    case 'table': {
      const row = (tr: PMNode) => {
        const cells: Node[] = children(tr, (c) => words(c.attrs.header ? 'th' : 'td', c, c.attrs.attrs as [string, string][]));
        const gaps = tr.attrs.gaps as string[] | null;
        // the space between cells comes back only while the row has the cells it was read with
        const kept = gaps && gaps.length === cells.length + 1 ? cells.flatMap((c, i) => [gaps[i], c]).concat(gaps[cells.length]).filter((x) => x !== '') : cells;
        return make('tr', tr.attrs.grp ? [['class', 'grp']] : [], kept);
      };
      const t = make('table', [], children(n, (part) => {
        if (part.type === schema.nodes.table_caption) return words('caption', part);
        if (part.type === schema.nodes.table_row) return row(part);
        return make(part.type === schema.nodes.table_head ? 'thead' : 'tbody', [], children(part, row));
      }));
      return n.attrs.wrapped ? make('div', [['class', 'tablewrap']], [t]) : t;
    }
    case 'picture': {
      const a = n.attrs;
      const img = make('img', [['src', a.src as string], ['width', String(a.width)], ['height', String(a.height)], ['alt', a.alt as string]]);
      return make('figure', [['class', 'pic']], [img, ...(a.caption ? [make('figcaption', [], a.caption as Node[])] : [])]);
    }
    case 'picture_pair': {
      const img = (p: Record<string, string>) => make('img', [['src', p.src], ['width', String(p.width)], ['height', String(p.height)], ['alt', p.alt]]);
      const cap = n.attrs.caption as Node[] | null;
      return make('figure', [['class', 'pic pair']], [img(n.attrs.first), img(n.attrs.second), ...(cap ? [make('figcaption', [], cap)] : [])]);
    }
    case 'code_block': {
      // each line its words, a <br /> between: one stored line, as every block (no empty words between two breaks)
      const parts: Node[] = [];
      n.textContent.split('\n').forEach((line, i) => {
        if (i) parts.push(make('br'));
        if (line) parts.push(line);
      });
      return make('pre', [], [make('code', [], parts)]);
    }
    case 'sources': return n.attrs.el as El;
    case 'locked': return null;
    default: throw new Error(`a ${n.type.name} is not a block of its own`);
  }
}

// ---------------------------------------------------------------- the closing section (the renderer's withCloser)

const isClosingHeading = (n: PMNode) => (n.type === schema.nodes.heading && n.attrs.level === 2)
  || (n.type === schema.nodes.locked && /^<h2[\s>][^\n]*<\/h2>$/.test(n.attrs.raw as string));

/** The article's blocks in reading order, the closing section's opened out. */
export function flatten(doc: PMNode): PMNode[] {
  const out: PMNode[] = [];
  doc.forEach((n) => (n.type === schema.nodes.closer ? n.forEach((c) => out.push(c)) : out.push(n)));
  return out;
}
/** The blocks with the closing section set apart: from the last h2 before the sources to the sources. */
function withCloser(flat: PMNode[]): PMNode[] {
  let end = flat.findIndex((n) => n.type === schema.nodes.sources);
  if (end < 0) end = flat.length;
  let at = -1;
  for (let i = 0; i < end; i++) if (isClosingHeading(flat[i])) at = i;
  if (at < 0) return flat;
  return [...flat.slice(0, at), schema.nodes.closer.create(null, flat.slice(at, end)), ...flat.slice(end)];
}
/** After an edit: the transaction that sets the closing section apart again, or null when it already is.
 *  The blocks keep their identity, so a block the writer did not touch is still known as untouched. */
export function keepCloser(state: EditorState): Transaction | null {
  const flat = flatten(state.doc);
  const want = withCloser(flat);
  const have: PMNode[] = [];
  state.doc.forEach((n) => have.push(n));
  const same = want.length === have.length && want.every((n, i) => n === have[i]
    || (n.type === schema.nodes.closer && have[i].type === schema.nodes.closer && n.childCount === have[i].childCount
      && n.content.content.every((c, j) => c === have[i].child(j))));
  if (same) return null;
  const tr = state.tr.replaceWith(0, state.doc.content.size, want);
  // the selection stays on the same text: positions are counted as if no closing section were there, then back
  const flatPos = (pos: number) => {
    let out = pos;
    state.doc.forEach((n, at) => {
      if (n.type !== schema.nodes.closer) return;
      if (pos > at) out--;
      if (pos >= at + n.nodeSize) out--;
    });
    return out;
  };
  const wrappedPos = (fp: number) => {
    let out = fp;
    let closers = 0;
    tr.doc.forEach((n, at) => {
      if (n.type !== schema.nodes.closer) return;
      const start = at - 2 * closers++;
      if (fp > start) out++;
      if (fp > start + n.content.size) out++;
    });
    return out;
  };
  const sel = state.selection;
  try {
    tr.setSelection(sel instanceof NodeSelection
      ? NodeSelection.create(tr.doc, wrappedPos(flatPos(sel.from)))
      : TextSelection.create(tr.doc, wrappedPos(flatPos(sel.anchor)), wrappedPos(flatPos(sel.head))));
  } catch {
    tr.setSelection(Selection.near(tr.doc.resolve(Math.min(wrappedPos(flatPos(sel.head)), tr.doc.content.size))));
  }
  return tr.setMeta('desk', 'closer');
}

// ---------------------------------------------------------------- the article as a document, and back

export interface Loaded {
  doc: PMNode;
  /** Each block node as read, and its stored bytes: the blocks the writer has not touched. */
  raw: Map<PMNode, string>;
  /** A plain editor state over the document (the tests; the editor builds its own). */
  state(): EditorState;
}

export function articleToDoc(a: Article): Loaded {
  const raw = new Map<PMNode, string>();
  const flat = a.blocks.map((b) => {
    const n = blockToNode(b);
    raw.set(n, b.raw);
    return n;
  });
  const doc = schema.nodes.doc.create(null, withCloser(flat));
  return { doc, raw, state: () => EditorState.create({ doc, schema }) };
}

const NAMES: Record<string, string> = {
  paragraph: 'paragraph', plain_p: 'paragraph', heading: 'heading', hr: 'section break', pull: 'pull quote', quote: 'quote',
  quote_paras: 'quote', excerpt: 'excerpt', featured: 'featured quote', list: 'list', example: 'example box', table: 'table', picture: 'picture', sources: 'Sources section',
  code_block: 'code block', picture_pair: 'picture pair',
};
const short = (s: string) => (s.length > 70 ? `${s.slice(0, 70)}…` : s).replace(/\n/g, ' ');

/** The article as post.html, or null and the reasons when the save must not be written. */
export function docToText(doc: PMNode, front: FrontLine[], loaded: Pick<Loaded, 'raw'>): { text: string | null; problems: string[] } {
  const problems: string[] = [];
  const flat = flatten(doc);
  const blocks = flat.map((n) => {
    if (n.type === schema.nodes.locked) return n.attrs.raw as string;
    const written = serialize(nodeToEl(n)!);
    const was = loaded.raw.get(n);
    if (was !== undefined && written !== was) {
      problems.push(`A ${NAMES[n.type.name] ?? n.type.name} you did not touch would be written differently, so nothing was saved: ${short(was)}`);
    }
    return written;
  });
  const text = `---\n${front.map((f) => f.raw ?? `${f.key}: ${f.value}`).join('\n')}\n---\n${blocks.join('\n')}\n`;
  // the line layout: the file must read back as these very blocks, none of them newly locked
  let back: Block[] = [];
  try {
    back = parseArticle(text).blocks;
  } catch (e) {
    problems.push(`The file would not read back: ${(e as Error).message}`);
  }
  if (!problems.length) {
    if (back.length !== blocks.length || back.some((b, i) => b.raw !== blocks[i])) {
      problems.push('The blocks would not read back as written (their line layout), so nothing was saved.');
    } else {
      back.forEach((b, i) => {
        if (b.kind === 'locked' && flat[i].type !== schema.nodes.locked) problems.push(`A ${NAMES[flat[i].type.name]} would be kept locked when read again (${b.why}): ${short(b.raw)}`);
      });
    }
  }
  return problems.length ? { text: null, problems } : { text, problems };
}

// ---------------------------------------------------------------- sources

/** The sources in a new order: order[i] is the number of the source that becomes number i + 1. Every note mark that
 *  points at a source follows it, in the article and in the pull quote's cite (spec 2, block 18). */
export function renumberSources(state: EditorState, order: number[]): Transaction {
  const to = new Map(order.map((old, i) => [old, i + 1]));
  const mapEl = (n: Node, inNote: number | null): Node => {
    if (typeof n === 'string') return inNote !== null && NUMBER.test(n) ? n.replace(/\d+/, String(inNote)) : n;
    const m = n.tag === 'a' ? /^#s(\d+)$/.exec(attr(n, 'href') ?? '') : null;
    if (m && to.has(Number(m[1]))) {
      const next = to.get(Number(m[1]))!;
      return make('a', [['href', `#s${next}`]], n.children.map((c) => mapEl(c, next)));
    }
    return make(n.tag, n.attrs, n.children.map((c) => mapEl(c, inNote)));
  };
  const tr = state.tr;
  state.doc.descendants((n, pos) => {
    if (n.type === schema.nodes.note) {
      const el = mapEl(n.attrs.el as El, null) as El;
      tr.setNodeMarkup(pos, null, { el, ids: noteIds(el) });
    } else if (n.type === schema.nodes.sources) {
      const section = n.attrs.el as El;
      const ol = els(section)[1];
      const items = els(ol);
      const next = order.map((old, i) => make('li', [['id', `s${i + 1}`]], items[old - 1].children));
      tr.setNodeMarkup(pos, null, { el: make('section', section.attrs, [els(section)[0], make('ol', ol.attrs, next)]) });
    }
    return true;
  });
  return tr;
}

// ---------------------------------------------------------------- a new article

/** A new article (spec 4): the blog's shape in empty blocks, lede, pull quote, three sections, a closing section
 *  with a list, and an empty Sources section. It writes no words. */
export function newArticleText(date: string): string {
  const n = schema.nodes;
  const flat = [
    n.paragraph.create({ cls: 'lede' }),
    n.pull.create(null, [n.plain_p.create()]),
    ...[1, 2, 3].flatMap(() => [n.heading.create({ level: 2 }), n.paragraph.create()]),
    n.heading.create({ level: 2 }),
    n.list.create(null, [n.list_item.create()]),
    n.sources.create({ el: make('section', [['class', 'sources']], [make('h2', [], ['Sources']), make('ol')]) }),
  ];
  const front: FrontLine[] = [['title', ''], ['category', ''], ['date', date], ['standfirst', ''], ['readMinutes', ''], ['made', ''],
    ['thumbnail', 'thumb.jpg'], ['thumbnailWidth', ''], ['thumbnailHeight', '']].map(([key, value]) => ({ key, value }));
  const out = docToText(n.doc.create(null, withCloser(flat)), front, { raw: new Map() });
  if (!out.text) throw new Error(out.problems.join(' '));
  return out.text;
}
