/* What the desk's editor does to blocks (tools/blogeditor.spec, slice 2): the palette's blocks in their six groups,
   inserting, moving and deleting a block, its kind, the sections (one per h2: moved, added, made the closing one),
   lists, quotes' cites, tables and example boxes. Each is a transaction over the editor's state, so the tests run
   them without a browser. A block keeps its node when it only moves, so the save still knows it as untouched. */
import { Fragment, Slice, type Node as PMNode, type NodeType, type ResolvedPos } from 'prosemirror-model';
import { NodeSelection, Plugin, Selection, TextSelection, type Command, type EditorState, type Transaction } from 'prosemirror-state';
import { flatten, keepCloser } from './convert.js';
import { schema } from './schema.js';

const N = schema.nodes;

export interface Placed {
  node: PMNode;
  /** Where the block starts in the document. */
  pos: number;
  /** Its place among the article's blocks, the closing section's opened out. */
  index: number;
}

/** The article's blocks in reading order, each with where it stands. */
export function placed(doc: PMNode): Placed[] {
  const out: Placed[] = [];
  doc.forEach((n, at) => {
    if (n.type === N.closer) n.forEach((c, o) => out.push({ node: c, pos: at + 1 + o, index: out.length }));
    else out.push({ node: n, pos: at, index: out.length });
  });
  return out;
}

/** The block the selection is in, or the block selected. */
export function current(state: EditorState): Placed | null {
  const sel = state.selection;
  for (const b of placed(state.doc)) {
    if (sel instanceof NodeSelection && sel.from === b.pos) return b;
    const at = sel instanceof NodeSelection ? sel.from : sel.head;
    if (b.pos < at && at < b.pos + b.node.nodeSize) return b;
  }
  return null;
}

export const isSources = (n: PMNode) => n.type === N.sources;
const isHeading = (n: PMNode) => (n.type === N.heading && n.attrs.level === 2) || (n.type === N.locked && /^<h2[\s>][^\n]*<\/h2>$/.test(n.attrs.raw as string));

/** A selection at the start of a block: in its words when it has words, else the block itself. */
export function selectionAt(doc: PMNode, pos: number): Selection {
  const n = doc.nodeAt(pos);
  if (n?.isTextblock) return TextSelection.create(doc, pos + 1);
  if (n?.isAtom) return NodeSelection.create(doc, pos);
  return Selection.near(doc.resolve(pos + 1));
}

/** The article as these blocks, with one of them selected. keepCloser sets the closing section apart again. */
export function withBlocks(state: EditorState, flat: PMNode[], select: number | null): Transaction {
  const tr = state.tr.replaceWith(0, state.doc.content.size, flat);
  if (select !== null && flat[select]) {
    let pos = 0;
    for (let i = 0; i < select; i++) pos += flat[i].nodeSize;
    tr.setSelection(selectionAt(tr.doc, pos));
  }
  return tr.scrollIntoView();
}

export function moveBlock(state: EditorState, by: -1 | 1): Transaction | null {
  const b = current(state);
  if (!b) return null;
  const flat = flatten(state.doc);
  const j = b.index + by;
  if (j < 0 || j >= flat.length || isSources(flat[b.index]) || isSources(flat[j])) return null;
  const was = notInCard(flat);
  [flat[b.index], flat[j]] = [flat[j], flat[b.index]];
  // a box or a table does not go into the closing card this way either (it would, past the card's heading)
  if (notInCard(flat) > was) return null;
  return withBlocks(state, flat, j);
}

export function deleteBlock(state: EditorState): Transaction | null {
  const b = current(state);
  if (!b || isSources(b.node)) return null;
  const flat = flatten(state.doc);
  flat.splice(b.index, 1);
  if (!flat.some((n) => !isSources(n))) flat.unshift(N.paragraph.create());
  let at = Math.min(b.index, flat.length - 1);
  if (isSources(flat[at]) && at > 0) at--;
  return withBlocks(state, flat, at);
}

export function insertBlock(state: EditorState, index: number, node: PMNode): Transaction {
  const flat = flatten(state.doc);
  const sources = flat.findIndex(isSources);
  const at = sources >= 0 ? Math.min(index, sources) : Math.min(index, flat.length);
  flat.splice(at, 0, node);
  return withBlocks(state, flat, at);
}

/** The blocks the closing card does not take, each with why: blog.css sets them unreadably on the card
 *  (V, 2026-12-07: kept out, by the menu and by the arrows). */
const LIGHT = 'Not in the closing card: the blog sets its words cream on a light ground there. It goes in a section before.';
const CARD_REFUSES = new Map([
  ['example', LIGHT], ['table', LIGHT],
  ['featured', 'Not in the closing card: the blog sets its words dark teal on the dark card there. It goes in a section before.'],
  ['code_block', 'Not in the closing card: a code block stands in a section, on the page’s own ground. It goes in a section before.'],
]);
/** How many of those stand in the closing card. */
function notInCard(flat: PMNode[]): number {
  const at = closingIndex(flat);
  if (at < 0) return 0;
  const end = flat.findIndex(isSources);
  return flat.slice(at + 1, end < 0 ? flat.length : end).filter((n) => CARD_REFUSES.has(n.type.name)).length;
}

/** Where the closing section starts among the blocks (its h2), or -1. */
export function closingIndex(flat: PMNode[]): number {
  const end = flat.findIndex(isSources);
  let at = -1;
  for (let i = 0; i < (end < 0 ? flat.length : end); i++) if (isHeading(flat[i])) at = i;
  return at;
}

// ---------------------------------------------------------------- kinds

export type TextKind = 'paragraph' | 'lede' | 'heading' | 'subheading' | 'label';
export const TEXT_KINDS: [TextKind, string][] = [['paragraph', 'Paragraph'], ['lede', 'Lede'], ['heading', 'Heading'], ['subheading', 'Sub-heading'], ['label', 'Label']];

/** The words block the cursor is in (a paragraph or a heading, at the top or inside a box), with its kind. */
export function textBlock(state: EditorState): { node: PMNode; pos: number; kind: TextKind; inBox: boolean } | null {
  const $h = state.selection.$head;
  const n = $h.parent;
  if (n.type !== N.paragraph && n.type !== N.heading) return null;
  const kind: TextKind = n.type === N.heading ? (n.attrs.level === 2 ? 'heading' : 'subheading') : ((n.attrs.cls as TextKind) || 'paragraph');
  return { node: n, pos: $h.before(), kind, inBox: $h.depth > 1 && $h.node($h.depth - 1).type === N.example };
}

/** The kinds a words block may become where it stands: a lede opens the article; a box holds paragraphs and labels. */
export function kindsHere(state: EditorState): TextKind[] {
  const t = textBlock(state);
  if (!t) return [];
  if (t.inBox) return ['paragraph', 'label'];
  const first = placed(state.doc)[0];
  return TEXT_KINDS.map(([k]) => k).filter((k) => k !== 'lede' || first?.pos === t.pos);
}

export function setTextKind(state: EditorState, kind: TextKind): Transaction | null {
  const t = textBlock(state);
  if (!t || !kindsHere(state).includes(kind)) return null;
  const [type, attrs]: [NodeType, Record<string, unknown>] = kind === 'heading' ? [N.heading, { level: 2 }] : kind === 'subheading' ? [N.heading, { level: 3 }]
    : [N.paragraph, { cls: kind === 'paragraph' ? '' : kind }];
  return state.tr.setNodeMarkup(t.pos, type, attrs);
}

/** The node of a type the cursor is inside, nearest first. */
export function around(state: EditorState, type: NodeType): { node: PMNode; pos: number } | null {
  const sel = state.selection;
  if (sel instanceof NodeSelection && sel.node.type === type) return { node: sel.node, pos: sel.from };
  const $h = sel.$head;
  for (let d = $h.depth; d > 0; d--) if ($h.node(d).type === type) return { node: $h.node(d), pos: $h.before(d) };
  return null;
}

export type ListKind = 'bullets' | 'numbered' | 'checks' | 'numbered-checks';
export const LIST_KINDS: [ListKind, string][] = [['bullets', 'Bullet list'], ['numbered', 'Numbered list'], ['checks', 'Check list'], ['numbered-checks', 'Numbered checks']];
export const listKind = (n: PMNode): ListKind => (n.attrs.ordered ? (n.attrs.check ? 'numbered-checks' : 'numbered') : n.attrs.check ? 'checks' : 'bullets');

export function setList(state: EditorState, kind: ListKind, start: number | null): Transaction | null {
  const l = around(state, N.list);
  if (!l) return null;
  const ordered = kind === 'numbered' || kind === 'numbered-checks';
  const s = ordered && start !== null && Number.isInteger(start) && start >= 1 && start <= 9999 ? start : null;
  return state.tr.setNodeMarkup(l.pos, null, { ordered, check: kind === 'checks' || kind === 'numbered-checks', start: s });
}

/** Enter in an empty last item leaves the list for a new paragraph. */
export const leaveList: Command = (state, dispatch) => {
  const $h = state.selection.$head;
  if ($h.parent.type !== N.list_item || $h.parent.content.size || $h.depth < 2) return false;
  const list = $h.node($h.depth - 1);
  if ($h.index($h.depth - 1) !== list.childCount - 1 || $h.node($h.depth - 2).type === N.example) return false;
  if (dispatch) {
    const listPos = $h.before($h.depth - 1);
    const tr = state.tr;
    const itemPos = $h.before();
    if (list.childCount === 1) tr.replaceWith(listPos, listPos + list.nodeSize, N.paragraph.create());
    else tr.delete(itemPos, itemPos + $h.parent.nodeSize).insert(listPos + list.nodeSize - $h.parent.nodeSize, N.paragraph.create());
    const at = list.childCount === 1 ? listPos : listPos + list.nodeSize - $h.parent.nodeSize;
    dispatch(tr.setSelection(TextSelection.create(tr.doc, at + 1)).scrollIntoView());
  }
  return true;
};

/** A quote's, a featured quote's or the pull quote's cite, added (empty, the cursor in it) or taken away. */
export function toggleCite(state: EditorState): Transaction | null {
  const q = around(state, N.pull) ?? around(state, N.quote) ?? around(state, N.featured);
  if (!q) return null;
  const last = q.node.lastChild!;
  if (last.type === N.quote_cite) {
    const at = q.pos + q.node.nodeSize - 1 - last.nodeSize;
    return state.tr.delete(at, at + last.nodeSize);
  }
  const at = q.pos + q.node.nodeSize - 1;
  const tr = state.tr.insert(at, N.quote_cite.create());
  return tr.setSelection(TextSelection.create(tr.doc, at + 1));
}

// ---------------------------------------------------------------- the palette (spec 2, the 20 blocks in six groups)

export interface Entry {
  group: string;
  name: string;
  /** The block it makes, empty: none for the three that open something else. */
  make?: () => PMNode;
  special?: 'picture' | 'closing' | 'sources';
}
const empty = (type: NodeType, attrs: Record<string, unknown> | null = null) => () => type.create(attrs);
export const PALETTE: Entry[] = [
  { group: 'Text', name: 'Paragraph', make: empty(N.paragraph) },
  { group: 'Text', name: 'Lede', make: empty(N.paragraph, { cls: 'lede' }) },
  { group: 'Text', name: 'Heading', make: empty(N.heading, { level: 2 }) },
  { group: 'Text', name: 'Sub-heading', make: empty(N.heading, { level: 3 }) },
  { group: 'Text', name: 'Label', make: empty(N.paragraph, { cls: 'label' }) },
  { group: 'Quotes', name: 'Pull quote', make: () => N.pull.create(null, N.plain_p.create()) },
  { group: 'Quotes', name: 'Quote', make: () => N.quote.create(null, N.quote_words.create()) },
  { group: 'Quotes', name: 'Excerpt', make: () => N.excerpt.create(null, N.plain_p.create()) },
  { group: 'Quotes', name: 'Featured quote', make: () => N.featured.create(null, N.quote_words.create()) },
  { group: 'Lists', name: 'Bullet list', make: () => N.list.create(null, N.list_item.create()) },
  { group: 'Lists', name: 'Numbered list', make: () => N.list.create({ ordered: true }, N.list_item.create()) },
  { group: 'Lists', name: 'Check list', make: () => N.list.create({ check: true }, N.list_item.create()) },
  { group: 'Lists', name: 'Numbered checks', make: () => N.list.create({ ordered: true, check: true }, N.list_item.create()) },
  { group: 'Boxes and data', name: 'Example box', make: () => N.example.create(null, [N.paragraph.create({ cls: 'label' }), N.paragraph.create()]) },
  {
    group: 'Boxes and data', name: 'Table', make: () => {
      const row = (header: boolean) => N.table_row.create(null, [N.table_cell.create({ header }), N.table_cell.create({ header })]);
      return N.table.create({ wrapped: true }, [N.table_head.create(null, row(true)), N.table_body.create(null, row(false))]);
    },
  },
  { group: 'Boxes and data', name: 'Code block', make: empty(N.code_block) },
  { group: 'Pictures and breaks', name: 'Picture', special: 'picture' },
  { group: 'Pictures and breaks', name: 'Section break', make: empty(N.hr) },
  { group: 'Ending', name: 'Closing card', special: 'closing' },
  { group: 'Ending', name: 'Sources', special: 'sources' },
];

/** Why an entry cannot go in at this place among the blocks, in words; null when it can. */
export function whyNot(e: Entry, state: EditorState, index: number): string | null {
  const flat = flatten(state.doc);
  const closing = closingIndex(flat);
  if (e.name === 'Lede' && index !== 0) return 'A lede opens the article: it goes first.';
  if (e.special === 'picture' && closing >= 0 && index > closing) return 'No picture in the closing section: it stands before it.';
  const card = e.make ? CARD_REFUSES.get(e.make().type.name) : undefined;
  if (card && closing >= 0 && index > closing) return card;
  // the blog's test finds each picture's section by the heading above it: the opening has none
  if (e.special === 'picture' && !flat.slice(0, index).some(isHeading)) {
    return 'No picture in the opening, above the first heading: it goes in a section.';
  }
  if (e.special === 'closing') return 'The last section is the closing card. To make another the closing card, use “Make this the closing section” in the sections list.';
  if (e.special === 'sources') return flat.some(isSources) ? 'The article has its Sources: edit them in the Sources panel.' : null;
  return null;
}

// ---------------------------------------------------------------- picture pairs (V, 2026-12-20)

/** The picture the cursor is on and the picture right after it, made one pair: side by side, under the first one's
 *  caption. A string says why not. The second's caption is never dropped: a pair has one caption, so a second picture
 *  that has one is refused until the writer takes it off. */
export function pairPictures(state: EditorState): Transaction | string {
  const b = current(state);
  if (!b || b.node.type !== N.picture) return 'Select a picture first.';
  const flat = flatten(state.doc);
  const next = flat[b.index + 1];
  if (!next || next.type !== N.picture) return 'A pair is two pictures one after the other: put the second right after this one.';
  if (next.attrs.caption) return 'A pair has one caption, under both: take the second picture’s caption off first.';
  const pic = (n: PMNode) => ({ src: n.attrs.src, width: n.attrs.width, height: n.attrs.height, alt: n.attrs.alt });
  flat.splice(b.index, 2, N.picture_pair.create({ first: pic(b.node), second: pic(next), caption: b.node.attrs.caption }));
  return withBlocks(state, flat, b.index);
}

/** A pair made two pictures again, one after the other; the caption goes with the first. */
export function splitPair(state: EditorState): Transaction | null {
  const b = current(state);
  if (!b || b.node.type !== N.picture_pair) return null;
  const flat = flatten(state.doc);
  const { first, second, caption } = b.node.attrs as { first: Record<string, string>; second: Record<string, string>; caption: unknown };
  flat.splice(b.index, 1, N.picture.create({ ...first, caption }), N.picture.create({ ...second, caption: null }));
  return withBlocks(state, flat, b.index);
}

// ---------------------------------------------------------------- sections (one per h2)

export interface Section {
  /** The heading's place among the blocks; -1 for the opening, before the first heading. */
  start: number;
  /** One past its last block. */
  end: number;
  title: string;
  closing: boolean;
}
export function sections(doc: PMNode): Section[] {
  const flat = flatten(doc);
  const stop = flat.findIndex(isSources) < 0 ? flat.length : flat.findIndex(isSources);
  const starts = flat.map((n, i) => (i < stop && isHeading(n) ? i : -1)).filter((i) => i >= 0);
  const out: Section[] = [];
  if (!starts.length || starts[0] > 0) out.push({ start: -1, end: starts[0] ?? stop, title: 'Opening', closing: false });
  starts.forEach((s, k) => out.push({
    start: s, end: starts[k + 1] ?? stop, closing: k === starts.length - 1,
    title: flat[s].type === N.heading ? flat[s].textContent : (flat[s].attrs.raw as string).replace(/<[^>]+>/g, ''),
  }));
  return out;
}

/** A section moved past its neighbour (by -1 or 1), or to the end, before the sources, as the closing section. */
export function moveSection(state: EditorState, start: number, to: -1 | 1 | 'closing'): Transaction | null {
  const all = sections(state.doc).filter((s) => s.start >= 0);
  const k = all.findIndex((s) => s.start === start);
  if (k < 0) return null;
  const flat = flatten(state.doc);
  const take = (s: Section) => flat.slice(s.start, s.end);
  const order = all.slice();
  if (to === 'closing') order.push(...order.splice(k, 1));
  else {
    const j = k + to;
    if (j < 0 || j >= order.length) return null;
    [order[k], order[j]] = [order[j], order[k]];
  }
  const head = flat.slice(0, all[0].start);
  const tail = flat.slice(all[all.length - 1].end);
  const body = order.flatMap(take);
  const moved = head.length + order.slice(0, order.indexOf(all[k])).reduce((n, s) => n + (s.end - s.start), 0);
  return withBlocks(state, [...head, ...body, ...tail], moved);
}

/** A new section, a heading and a paragraph, before the closing section (the closing card stays last). */
export function addSection(state: EditorState): Transaction {
  const flat = flatten(state.doc);
  const closing = closingIndex(flat);
  const at = closing >= 0 ? closing : flat.findIndex(isSources) < 0 ? flat.length : flat.findIndex(isSources);
  flat.splice(at, 0, N.heading.create({ level: 2 }), N.paragraph.create());
  return withBlocks(state, flat, at);
}

// ---------------------------------------------------------------- tables

interface Grid {
  caption: PMNode | null;
  parts: { type: NodeType | null; rows: PMNode[] }[];
}
const gridOf = (t: PMNode): Grid => {
  const g: Grid = { caption: null, parts: [] };
  t.forEach((c) => {
    if (c.type === N.table_caption) g.caption = c;
    else if (c.type === N.table_row) {
      const last = g.parts[g.parts.length - 1];
      if (last?.type === null) last.rows.push(c);
      else g.parts.push({ type: null, rows: [c] });
    } else {
      const rows: PMNode[] = [];
      c.forEach((r) => rows.push(r));
      g.parts.push({ type: c.type, rows });
    }
  });
  return g;
};
const tableOf = (t: PMNode, g: Grid) => N.table.create(t.attrs, [
  ...(g.caption ? [g.caption] : []),
  ...g.parts.filter((p) => p.rows.length).flatMap((p) => (p.type ? [p.type.create(null, p.rows)] : p.rows)),
]);
const cells = (r: PMNode) => {
  const out: PMNode[] = [];
  r.forEach((c) => out.push(c));
  return out;
};
const span = (c: PMNode) => Number((c.attrs.attrs as [string, string][]).find(([k]) => k === 'colspan')?.[1] ?? 1);
const columns = (g: Grid) => Math.max(1, ...g.parts.flatMap((p) => p.rows.map((r) => cells(r).reduce((n, c) => n + span(c), 0))));
const withSpan = (c: PMNode, n: number) => c.type.create({ ...c.attrs, attrs: [...(c.attrs.attrs as [string, string][]).filter(([k]) => k !== 'colspan'), ...(n > 1 ? [['colspan', String(n)]] : [])] }, c.content);

export type TableAct = 'row' | 'remove-row' | 'column' | 'remove-column' | 'caption' | 'group';
/** A change to the table the cursor is in: a row below, a column after, a group row above, the caption on or off. */
export function tableAct(state: EditorState, act: TableAct): Transaction | string | null {
  const t = around(state, N.table);
  const cell = around(state, N.table_cell);
  if (!t) return null;
  const g = gridOf(t.node);
  if (act === 'caption') g.caption = g.caption ? null : N.table_caption.create();
  else {
    if (!cell) return 'Put the cursor in a cell first.';
    const $c = state.doc.resolve(cell.pos);
    const row = $c.parent;
    const part = g.parts.find((p) => p.rows.includes(row))!;
    const r = part.rows.indexOf(row);
    const c = $c.index();
    const width = columns(g);
    const plainRow = (header: boolean) => N.table_row.create(null, Array.from({ length: width }, () => N.table_cell.create({ header })));
    if (act === 'row') {
      part.rows.splice(r + 1, 0, row.attrs.grp ? plainRow(false) : N.table_row.create(null, cells(row).map((x) => N.table_cell.create({
        header: x.attrs.header, attrs: (x.attrs.attrs as [string, string][]).filter(([k]) => k === 'scope'),
      }))));
    } else if (act === 'group') {
      if (part.type === N.table_head) return 'A group row goes in the body of the table.';
      part.rows.splice(r, 0, N.table_row.create({ grp: true }, N.table_cell.create({ attrs: width > 1 ? [['colspan', String(width)]] : [] })));
    } else if (act === 'remove-row') {
      if (g.parts.reduce((n, p) => n + p.rows.length, 0) === 1) return 'A table keeps at least one row.';
      part.rows.splice(r, 1);
    } else {
      if (act === 'remove-column' && width === 1) return 'A table keeps at least one column.';
      for (const p of g.parts) {
        p.rows = p.rows.map((x) => {
          const cs = cells(x);
          if (x.attrs.grp) return x.type.create(x.attrs, withSpan(cs[0], width + (act === 'column' ? 1 : -1)));
          if (act === 'column') cs.splice(Math.min(c + 1, cs.length), 0, N.table_cell.create({ header: p.type === N.table_head }));
          else cs.splice(Math.min(c, cs.length - 1), 1);
          return x.type.create({ ...x.attrs, gaps: null }, cs);
        });
      }
    }
  }
  const tr = state.tr.replaceWith(t.pos, t.pos + t.node.nodeSize, tableOf(t.node, g));
  return tr.setSelection(Selection.near(tr.doc.resolve(Math.min(state.selection.head, tr.doc.content.size - 1))));
}

/** A list, a label or a paragraph added at the end of the example box the cursor is in. */
export function addToBox(state: EditorState, what: 'paragraph' | 'label' | 'list'): Transaction | null {
  const b = around(state, N.example);
  if (!b) return null;
  const at = b.pos + b.node.nodeSize - 1;
  const node = what === 'list' ? N.list.create(null, N.list_item.create()) : N.paragraph.create({ cls: what === 'label' ? 'label' : '' });
  const tr = state.tr.insert(at, node);
  return tr.setSelection(Selection.near(tr.doc.resolve(at + 1)));
}

/** The closing section set apart again after every change (the renderer's withCloser, in the editor). */
export const closerPlugin = () => new Plugin({
  appendTransaction: (trs, _old, state) => (trs.some((t) => t.docChanged) ? keepCloser(state) : null),
});

/** What a paste becomes inside a table's cell or caption: one line, as a cell holds. Blocks pasted there would split
 *  the table (ProseMirror closes the cell, and the table, to fit them in); their words go in instead, in order, a
 *  space between one block and the next, with the marks the cell takes. Anywhere else the paste is left as it is. */
export function oneLinePaste(slice: Slice, $at: ResolvedPos): Slice {
  const holder = $at.parent.type;
  if (holder !== N.table_cell && holder !== N.table_caption) return slice;
  const words: PMNode[] = [];
  const take = (n: PMNode) => {
    if (!holder.contentMatch.matchType(n.type)) return;
    words.push(n.mark(n.marks.filter((m) => holder.allowsMarkType(m.type))));
  };
  slice.content.descendants((n) => {
    if (n.isInline) {
      take(n);
      return false;
    }
    if (!n.isTextblock) return true;
    if (!n.content.size) return false;
    if (words.length) words.push(schema.text(' '));
    n.content.forEach(take);
    return false;
  });
  const line = Fragment.from(words);
  if (holder.validContent(line)) return new Slice(line, 0, 0);
  const plain = slice.content.textBetween(0, slice.content.size, ' ');
  return plain ? new Slice(Fragment.from(schema.text(plain)), 0, 0) : Slice.empty;
}

/** Where the words a finding quotes stand (slice 3, "Open in editor"): in the first block that holds them, spaces and
 *  line breaks aside, across marks. Null when no one block does: a finding about the whole article, or words since
 *  changed. */
export function findWords(doc: PMNode, words: string): { from: number; to: number } | null {
  const want = words.replace(/\s+/g, ' ').trim();
  if (!want) return null;
  let found: { from: number; to: number } | null = null;
  doc.descendants((node, pos) => {
    if (found) return false;
    if (!node.isTextblock) return true;
    // the block's text, its spaces run together, with where each of its characters stands in the document
    let text = '';
    const at: number[] = [];
    node.forEach((child, offset) => {
      const s = child.isText ? child.text! : ' ';
      for (let i = 0; i < s.length; i++) {
        const c = /\s/.test(s[i]) ? ' ' : s[i];
        if (c === ' ' && (text === '' || text.endsWith(' '))) continue;
        text += c;
        at.push(pos + 1 + offset + (child.isText ? i : 0));
      }
    });
    const i = text.indexOf(want);
    if (i >= 0) found = { from: at[i], to: at[i + want.length - 1] + 1 };
    return false;
  });
  return found;
}
