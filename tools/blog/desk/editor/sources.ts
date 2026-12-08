/* The Sources editor's work (tools/blogeditor.spec, slice 2: "add, reorder, title, link, publisher, note"). A source
   line is read as its four parts when it has the plain form 510 of the 537 published lines take: a linked title, the
   publisher, the note. The other 27 hold markup (a work's title in <cite> or <i>, a second link) and are kept as
   written: shown in words, moved with their number, never rewritten. Every note mark follows its source. */
import type { Node as PMNode } from 'prosemirror-model';
import { isHistoryTransaction } from 'prosemirror-history';
import { Plugin, type EditorState, type Transaction } from 'prosemirror-state';
import type { El, Node } from '../article.js';
import { attr, els, make, noteFor, renumberSources } from './convert.js';
import { schema } from './schema.js';

export interface SourceLine {
  n: number;
  title: string;
  href: string;
  pub: string;
  note: string;
  /** Markup the editor does not write: the line is kept as written. */
  kept: boolean;
}
export type SourceFields = Pick<SourceLine, 'title' | 'href' | 'pub' | 'note'>;

const words = (n: Node): string => (typeof n === 'string' ? n : n.children.map(words).join(''));
const onlyWords = (el: El) => (el.children.every((c) => typeof c === 'string') ? el.children.join('') : null);
const isEl = (x: Node | undefined, tag: string, cls?: string): x is El =>
  typeof x === 'object' && x.tag === tag && (cls === undefined ? x.attrs.length === 0 : x.attrs.length === 1 && attr(x, 'class') === cls);

/** The article's Sources section, where it stands. */
export function sourcesAt(doc: PMNode): { node: PMNode; pos: number } | null {
  let out: { node: PMNode; pos: number } | null = null;
  doc.forEach((n, pos) => {
    if (n.type === schema.nodes.sources) out = { node: n, pos };
  });
  return out;
}

/** The section's heading and list, when it has the form the editor writes: an h2, then an ol of lines. */
function partsOf(node: PMNode): { section: El; h2: El; ol: El; items: El[] } | null {
  const section = node.attrs.el as El;
  const [h2, ol, ...rest] = els(section);
  if (rest.length || h2?.tag !== 'h2' || ol?.tag !== 'ol' || els(ol).some((li) => li.tag !== 'li')) return null;
  return { section, h2, ol, items: els(ol) };
}

function plainLine(li: El): SourceFields | null {
  const [t, br1, p, br2, no, ...rest] = li.children;
  if (rest.length || !isEl(t, 'span', 'src-title') || !isEl(br1, 'br') || !isEl(p, 'span', 'src-pub') || !isEl(br2, 'br') || !isEl(no, 'span', 'src-note')) return null;
  const a = t.children.length === 1 && typeof t.children[0] === 'object' && t.children[0].tag === 'a' && t.children[0].attrs.length === 1
    ? t.children[0] : null;
  const title = a ? onlyWords(a) : onlyWords(t);
  const href = a ? attr(a, 'href') : '';
  const pub = onlyWords(p);
  const note = onlyWords(no);
  return title === null || href === undefined || pub === null || note === null ? null : { title, href, pub, note };
}

export function readSources(doc: PMNode): SourceLine[] {
  const at = sourcesAt(doc);
  const parts = at && partsOf(at.node);
  if (!parts) return [];
  return parts.items.map((li, i) => {
    const plain = plainLine(li);
    if (plain) return { n: i + 1, ...plain, kept: false };
    const spans = els(li).filter((e) => e.tag === 'span');
    const part = (cls: string) => words(spans.find((s) => attr(s, 'class') === cls) ?? '');
    const link = (n: Node): string | undefined => (typeof n === 'string' ? undefined : n.tag === 'a' ? attr(n, 'href') : n.children.map(link).find(Boolean));
    return { n: i + 1, title: part('src-title'), href: link(li) ?? '', pub: part('src-pub'), note: part('src-note'), kept: true };
  });
}

/** How many note marks cite each source, by its number. */
export function citations(doc: PMNode): Map<number, number> {
  const out = new Map<number, number>();
  doc.descendants((n) => {
    if (n.type === schema.nodes.note) for (const id of (n.attrs.ids as number[] | null) ?? []) out.set(id, (out.get(id) ?? 0) + 1);
    return true;
  });
  return out;
}

function line(n: number, f: SourceFields): El {
  const some = (s: string) => (s ? [s] : []);
  const title = f.href ? [make('a', [['href', f.href]], some(f.title))] : some(f.title);
  return make('li', [['id', `s${n}`]], [make('span', [['class', 'src-title']], title), make('br'),
    make('span', [['class', 'src-pub']], some(f.pub)), make('br'), make('span', [['class', 'src-note']], some(f.note))]);
}

const NOT_WRITTEN = 'The Sources section is not in the form the editor writes (a heading, then the list), so it is kept as written.';
const NO_SECTION = 'The article has no Sources section yet: add it from “Add a block”.';

function withItems(state: EditorState, at: { node: PMNode; pos: number }, items: El[]): Transaction {
  const { section, h2, ol } = partsOf(at.node)!;
  return state.tr.setNodeMarkup(at.pos, null, { el: make('section', section.attrs, [h2, make('ol', ol.attrs, items)]) });
}

/** One line rewritten from its four parts. Refused, in words, for what the stored form cannot hold. */
export function setSource(state: EditorState, n: number, f: SourceFields): Transaction | string {
  const at = sourcesAt(state.doc);
  if (!at) return NO_SECTION;
  const parts = partsOf(at.node);
  if (!parts) return NOT_WRITTEN;
  const li = parts.items[n - 1];
  if (!li) return `There is no source ${n}.`;
  if (!plainLine(li)) return 'This source holds markup the sources editor does not write (a title in italics, a second link), so it is kept as written.';
  if (Object.values(f).some((v) => /[\r\n]/.test(v))) return 'A source is written on one line: no line breaks.';
  if (f.href && !/^https?:\/\/\S+$/.test(f.href)) return 'A source’s link starts with https:// (or http://) and has no spaces.';
  return withItems(state, at, parts.items.map((x, i) => (i === n - 1 ? line(n, f) : x)));
}

/** An empty line at the end, numbered next: the rules ask for its title, link, publisher and note. */
export function addSource(state: EditorState): Transaction | string {
  const at = sourcesAt(state.doc);
  if (!at) return NO_SECTION;
  const parts = partsOf(at.node);
  if (!parts) return NOT_WRITTEN;
  return withItems(state, at, [...parts.items, line(parts.items.length + 1, { title: '', href: '', pub: '', note: '' })]);
}

/** A source moved up or down one place; every mark citing either of the two follows it. */
export function moveSource(state: EditorState, n: number, by: -1 | 1): Transaction | null {
  const at = sourcesAt(state.doc);
  const parts = at && partsOf(at.node);
  if (!parts || n + by < 1 || n + by > parts.items.length || n < 1 || n > parts.items.length) return null;
  const order = parts.items.map((_, i) => i + 1);
  [order[n - 1], order[n - 1 + by]] = [order[n - 1 + by], order[n - 1]];
  return renumberSources(state, order);
}

/** A source no mark cites taken out; the ones after it move up a number, and their marks with them. */
export function removeSource(state: EditorState, n: number): Transaction | string {
  const at = sourcesAt(state.doc);
  if (!at) return NO_SECTION;
  const parts = partsOf(at.node);
  if (!parts) return NOT_WRITTEN;
  if (!parts.items[n - 1]) return `There is no source ${n}.`;
  const cited = citations(state.doc).get(n) ?? 0;
  if (cited) return `Source ${n} is cited ${cited === 1 ? 'once' : `${cited} times`} in the article. Take those marks out first, then remove it.`;
  return renumberSources(state, parts.items.map((_, i) => i + 1).filter((k) => k !== n));
}

/** "Cite a source": a note mark at the cursor, <sup><a href="#sN">N</a></sup>, the first of the three stored forms
 *  (tools/blogeditor.spec, INLINE). The importer keeps each page's own form, so an article may already hold another;
 *  the blog strips all three (withoutNoteMarks), so readers see the same either way. */
export function citeSource(state: EditorState, n: number): Transaction | string {
  const count = readSources(state.doc).length;
  if (n < 1 || n > count) return count ? `There is no source ${n}: the article has ${count}.` : NO_SECTION;
  const { $from, to } = state.selection;
  const note = schema.nodes.note.create({ el: noteFor(n), ids: [n] });
  if (!$from.parent.inlineContent || !$from.parent.canReplaceWith($from.index(), $from.index(), schema.nodes.note)) {
    return 'Put the cursor in the words where the mark goes.';
  }
  return state.tr.insert(to, note);
}

/** The palette's "Sources": the section, empty, at the end of the article. */
export function addSourcesSection(state: EditorState): Transaction {
  const el = make('section', [['class', 'sources']], [make('h2', [], ['Sources']), make('ol')]);
  return state.tr.insert(state.doc.content.size, schema.nodes.sources.create({ el })).scrollIntoView();
}

/** The Sources section is changed only through the sources editor: no key, cut or paste takes it away (ArrowDown onto
 *  it selects it whole, and one letter would replace every source). Undo may: it takes back an "Add the Sources
 *  section". A refused change is said in words by `refused`. */
export function keepSources(refused: () => void): Plugin {
  return new Plugin({
    filterTransaction(tr, state) {
      if (!tr.docChanged || isHistoryTransaction(tr) || !sourcesAt(state.doc) || sourcesAt(tr.doc)) return true;
      refused();
      return false;
    },
  });
}
