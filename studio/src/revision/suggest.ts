import type { Node as PMNode, Schema } from '@tiptap/pm/model';
import { Fragment, Slice } from '@tiptap/pm/model';
import { ReplaceStep, Transform } from '@tiptap/pm/transform';
import type { Transaction } from '@tiptap/pm/state';
import { absolutePositionToRelativePosition, relativePositionToAbsolutePosition } from '@tiptap/y-tiptap';
import * as Y from 'yjs';
import { bookSchema } from '@book/editor/index.js';

/* BEUK:suggest — a suggestion records the editor's own change (design: docs/superpowers/specs/2026-12-11-suggest-mode-
   rework-design.md, approach B). Accept replays it as a real ProseMirror replace, so Accept gives exactly what making
   that edit in Write mode gives: marks, spacing, line breaks, paragraph splits and joins, pictures.

   The record (book format, one entry of the section's `revisions`, notes.ts):
   - id, author, createdAt, updatedAt (and an optional note);
   - from / to: Yjs relative positions on the chapter's body fragment (Y.relativePositionToJSON), made the way the
     caret keeper makes them (absolutePositionToRelativePosition). Null once they cannot hold (a suggestion carried to
     another chapter: its positions name another body's characters);
   - slice: the ProseMirror slice to put in their place (Slice.toJSON, with its open depths); null for a deletion;
   - deleted: the plain text of the range it replaces (textBetween, "\n" between blocks, U+FFFC for a picture), for
     display and as the check Accept makes before it writes;
   - context: up to 24 characters of the same plain text on each side, for the rescue;
   - occ: { n }: how many times its deleted words with that whole context stood in the chapter when it was recorded,
     widened or carried (occOf). A search places it only when that was 1 and is 1 now;
   - detached: true when it cannot be placed again (its range was cut by a chapter split): kept, shown, never applied.
   No offset into the chapter's markup text is kept. A record without from/to/slice (Gemini's form: kind, anchor,
   original, proposed) is read only as detached (normalizeRevisions in model.ts): shown, never accepted blind. */

export const CONTEXT_CHARS = 24;
/** Plain text of a picture or any other leaf, in the rescue's text. */
export const OBJ = '￼';

export type RelPosJSON = Record<string, unknown>;
export type SliceJSON = { content?: unknown[]; openStart?: number; openEnd?: number };
export type SuggestContext = { before: string; after: string };

/** One change in a document: the range [from, to] given `slice`. */
export type Edit = { from: number; to: number; slice: Slice };

/** The plain text of [from, to] as the rescue reads it. */
export function plainBetween(doc: PMNode, from: number, to: number): string {
  return doc.textBetween(Math.max(0, from), Math.min(doc.content.size, to), '\n', OBJ);
}

/** Up to CONTEXT_CHARS characters of plain text on each side of [from, to]. */
export function contextAround(doc: PMNode, from: number, to: number): SuggestContext {
  const size = doc.content.size;
  // positions are not characters (a block boundary is two), so read a little more and keep the last / first 24
  const span = CONTEXT_CHARS * 4 + 8;
  return {
    before: plainBetween(doc, Math.max(0, from - span), from).slice(-CONTEXT_CHARS),
    after: plainBetween(doc, to, Math.min(size, to + span)).slice(0, CONTEXT_CHARS),
  };
}

/** The whole document's plain text (as plainBetween reads it) and the way back from a character to a position. */
export type PlainIndex = { text: string; posAt: (offset: number) => number };

export function plainIndex(doc: PMNode): PlainIndex {
  let text = '';
  // runs: [textStart, posStart]: within a run one character is one position
  const runs: number[] = [];
  let first = true;
  doc.nodesBetween(0, doc.content.size, (node, pos) => {
    const nodeText = node.isText ? node.text! : node.isLeaf ? OBJ : '';
    if (node.isBlock && ((node.isLeaf && nodeText) || node.isTextblock)) {
      if (first) first = false;
      else text += '\n';
      if (node.isTextblock) runs.push(text.length, pos + 1);
    }
    if (nodeText) {
      runs.push(text.length, pos);
      text += nodeText;
    }
    return true;
  });
  const posAt = (offset: number): number => {
    // the last run starting at or before offset
    let lo = 0;
    let hi = runs.length / 2 - 1;
    let at = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (runs[mid * 2]! <= offset) {
        at = mid;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    if (at < 0) return 0;
    return Math.min(doc.content.size, runs[at * 2 + 1]! + (offset - runs[at * 2]!));
  };
  return { text, posAt };
}

/* ---- Relative positions on the body fragment ---- */

/** The mapping from Yjs types to ProseMirror nodes the binding keeps (y-tiptap's ProsemirrorMapping). */
export type YMapping = Map<Y.AbstractType<unknown>, PMNode | PMNode[]>;
export type YPlace = { ydoc: Y.Doc; fragment: Y.XmlFragment; mapping: YMapping };

export function relOf(place: YPlace, pos: number): RelPosJSON | null {
  try {
    return Y.relativePositionToJSON(absolutePositionToRelativePosition(pos, place.fragment, place.mapping as never)) as RelPosJSON;
  } catch {
    return null;
  }
}

/** The block holding `pos` (the textblock it is in), as a relative position naming that block itself: kept in a
 *  record beside its ends (`blocks`), so that when the block is replaced whole (another tab's tool rewriting the
 *  paragraph) its words' own positions, collected with it, can still be traced to the block that took its place. */
export function blockRelOf(place: YPlace, doc: PMNode, pos: number): RelPosJSON | null {
  if (pos < 0 || pos > doc.content.size) return null;
  const $p = doc.resolve(pos);
  if (!$p.parent.isTextblock || $p.depth === 0) return null;
  return relOf(place, $p.before());
}

/** Where `rel` is in the document, or null when it names nothing that is still there: an id this document never held,
 *  or words since deleted (Yjs would still give a place for them, the gap where they were: a guess, never used). A
 *  deletion undone (Yjs re-creates the words, `redone`) is followed to the words that came back. */
export function absOf(place: YPlace, rel: RelPosJSON | null): number | null {
  if (!rel) return null;
  try {
    const r = Y.createRelativePositionFromJSON(rel);
    // an id this document never held is no place (Yjs would throw finding it)
    const id = r.item ?? r.type;
    if (id) {
      const sv = Y.getState(place.ydoc.store, id.client);
      if (id.clock >= sv) return null;
      let it = Y.getItem(place.ydoc.store, id) as Y.Item | Y.GC;
      while (it instanceof Y.Item && it.deleted && it.redone) it = Y.getItem(place.ydoc.store, it.redone) as Y.Item | Y.GC;
      if (!(it instanceof Y.Item) || it.deleted) return null;
    }
    return relativePositionToAbsolutePosition(place.ydoc, place.fragment, r, place.mapping as never);
  } catch {
    return null;
  }
}

/* ---- Applying edits (Accept, and the check made when one is recorded) ---- */

const byPlace = <T extends { from: number; to: number }>(a: T, b: T): number => a.from - b.from || a.to - b.to;

/** Apply `edits` (positions in tr's document as it stands now) in document order, each through the mapping of the ones
 *  before it. An edit that overlaps one before it is skipped. Returns the indexes applied, in `edits`' order. */
export function applyEdits(tr: Transform, edits: readonly Edit[]): number[] {
  const order = edits.map((e, i) => ({ ...e, i })).sort(byPlace);
  const base = tr.steps.length;
  const done: number[] = [];
  let lastTo = -1;
  for (const e of order) {
    if (e.from < lastTo) continue; // overlaps one applied before it
    const m = tr.mapping.slice(base);
    const from = m.map(e.from, 1);
    const to = Math.max(from, m.map(e.to, 1));
    if (!tr.maybeStep(new ReplaceStep(from, to, e.slice)).failed) {
      done.push(e.i);
      lastTo = e.to;
      continue;
    }
    try {
      const before = tr.steps.length;
      tr.replace(from, to, e.slice);
      if (tr.steps.length > before || e.slice.size === 0) {
        done.push(e.i);
        lastTo = e.to;
      }
    } catch {
      // does not fit here: left as it is
    }
  }
  return done.sort((a, b) => a - b);
}

/** Whether `edits` applied to `doc` give exactly `want`. */
export function editsGive(doc: PMNode, edits: readonly Edit[], want: PMNode): boolean {
  try {
    const t = new Transform(doc);
    return applyEdits(t, edits).length === edits.length && t.doc.eq(want);
  } catch {
    return false;
  }
}

/* ---- What a change is, to Suggest mode ---- */

/** The words of [from, to] and its shape as words: text, each leaf (with its attributes: a picture is its source),
 *  each textblock's start. Marks, a block's type and its wrapping are not in it: changing only those is a change of
 *  form. */
function wordsOf(doc: PMNode, from: number, to: number): string {
  let out = '';
  doc.nodesBetween(from, to, (node, pos) => {
    if (node.isText) out += node.text!.slice(Math.max(from, pos) - pos, Math.max(0, to - pos));
    else if (node.isLeaf) out += OBJ + node.type.name + JSON.stringify(node.attrs) + OBJ;
    else if (node.isTextblock) out += ' ';
    return true;
  });
  return out;
}

/** The smallest range [start, endA] of `a` that, replaced by [start, endB] of `b`, makes `b`; null when a and b are
 *  the same. */
function diffRange(a: PMNode, b: PMNode): { start: number; endA: number; endB: number } | null {
  const start = a.content.findDiffStart(b.content);
  if (start == null) return null;
  const end = a.content.findDiffEnd(b.content);
  if (!end) return null;
  let endA = end.a;
  let endB = end.b;
  const overlap = start - Math.min(endA, endB);
  if (overlap > 0) {
    endA += overlap;
    endB += overlap;
  }
  return { start, endA: Math.max(start, endA), endB: Math.max(start, endB) };
}

/** Whether `a` → `b` changes words (wordsOf over the changed range), not only their form. */
export function changesWords(a: PMNode, b: PMNode): boolean {
  const r = diffRange(a, b);
  if (!r) return false;
  return wordsOf(a, r.start, r.endA) !== wordsOf(b, r.start, r.endB);
}

/** One edit turning `a` into `b`, checked: the net change (the smallest range and the slice that fills it), else the
 *  top-level blocks that differ, whole. Null when neither gives `b` exactly. */
export function diffEdit(a: PMNode, b: PMNode): Edit | null {
  const r = diffRange(a, b);
  if (!r) return null;
  try {
    const slice = b.slice(r.start, r.endB);
    if (a.replace(r.start, r.endA, slice).eq(b)) return { from: r.start, to: r.endA, slice };
  } catch {
    // the net slice does not fit there: whole blocks below
  }
  const na = a.childCount;
  const nb = b.childCount;
  let pre = 0;
  while (pre < na && pre < nb && a.child(pre).eq(b.child(pre))) pre++;
  let suf = 0;
  while (suf < na - pre && suf < nb - pre && a.child(na - 1 - suf).eq(b.child(nb - 1 - suf))) suf++;
  let from = 0;
  for (let i = 0; i < pre; i++) from += a.child(i).nodeSize;
  let to = from;
  for (let i = pre; i < na - suf; i++) to += a.child(i).nodeSize;
  const kids: PMNode[] = [];
  for (let i = pre; i < nb - suf; i++) kids.push(b.child(i));
  const slice = new Slice(Fragment.from(kids), 0, 0);
  try {
    if (a.replace(from, to, slice).eq(b)) return { from, to, slice };
  } catch {
    // never expected
  }
  return null;
}


/** A slice whose content is whole top-level blocks (applyTextEdit's kind of step). */
const wholeBlocks = (s: Slice): boolean => s.openStart === 0 && s.openEnd === 0 && s.content.childCount > 0 && s.content.firstChild!.isBlock;

/** What `tr` does to `a` as edits of `a` (positions in `a`), each checked to give tr.doc exactly when applied by
 *  applyEdits. Each replace step is its own edit when they can be told apart (a drag-move: a deletion and an
 *  insertion); otherwise the transaction's net change is one. Null when no checked form exists. */
export function editsOf(a: PMNode, tr: Transaction): Edit[] | null {
  const b = tr.doc;
  const steps = tr.steps;
  // A join's step (ReplaceStep with `structure`, e.g. Delete at a heading's end) is taken as itself: the block
  // boundary alone. The net change of a join re-makes the whole joined block from its stored words, so a suggestion
  // pending inside that block fell inside the join's range and Accept skipped it as an overlap (property seed
  // 1813578142, case 168; 2026-12-16).
  if (steps.length && steps.every((s) => s instanceof ReplaceStep)) {
    const edits: Edit[] = [];
    let ok = true;
    steps.forEach((s, i) => {
      if (!ok) return;
      const st = s as ReplaceStep;
      // back through the steps before it, one map at a time (Mapping.slice(0, i).invert() inverts every map of the
      // transaction in this prosemirror-transform: seen 2026-12-11, a deletion read five characters late)
      const back = (pos: number, assoc: number) => {
        let p = pos;
        let deleted = false;
        for (let j = i - 1; j >= 0; j--) {
          const r = tr.mapping.maps[j]!.invert().mapResult(p, assoc);
          p = r.pos;
          deleted ||= r.deleted;
        }
        return { pos: p, deleted };
      };
      const f = back(st.from, 1);
      const t = back(st.to, -1);
      if (f.deleted || t.deleted || t.pos < f.pos) {
        ok = false;
        return;
      }
      edits.push({ from: f.pos, to: t.pos, slice: st.slice });
    });
    if (ok && edits.length === 1) {
      const e = edits[0]!;
      // applyTextEdit replaces whole blocks: the net change is the suggestion the writer would make
      if (wholeBlocks(e.slice)) {
        const net = diffEdit(a, b);
        if (net) return [net];
      }
      return edits;
    }
    if (ok && edits.length > 1 && editsGive(a, edits, b)) return edits;
  }
  const net = diffEdit(a, b);
  return net ? [net] : null;
}

/* ---- Placing a stored suggestion in the document ---- */

export type Placed = { from: number; to: number; rescued: boolean };

/** All places of `needle` in `hay`. */
function allIndexes(hay: string, needle: string): number[] {
  const out: number[] = [];
  if (!needle) return out;
  for (let i = hay.indexOf(needle); i !== -1; i = hay.indexOf(needle, i + 1)) out.push(i);
  return out;
}

/** One end of a suggestion, as its relative position gives it in `doc` (BEUK:suggest, re-review R1, 2026-12-11):
 *  - `live`: it names words still there, at `pos`;
 *  - `gap`: it names words whose whole block was replaced (a tool rewriting the paragraph: the same words written
 *    again as new items); `region` is the one block that took its place. Never searched, not even there (re-check
 *    6: a copy pasted into that paragraph was found): the tab whose edit it was follows the words by the exact
 *    difference of the paragraph (follow.ts), and otherwise it is detached;
 *  - `foreign`: it names nothing this document ever held (a record carried from another copy of the chapter, or its
 *    positions cleared by a split, merge or duplicate): only then is the whole chapter searched;
 *  - `gone`: it names words deleted inside a block that is still there (rewritten, typed over, by the editor or by a
 *    writer straight into Yjs): never searched for, see below; any tab may detach it at once (record.ts);
 *  - null: a block replaced by more or fewer than one block: detached. */
export type End = { at: 'live'; pos: number } | { at: 'gap'; region: [number, number] } | { at: 'foreign' } | { at: 'gone' } | null;

const sameId = (a: Y.ID | null, b: Y.ID): boolean => !!a && a.client === b.client && a.clock === b.clock;

function absAt(place: YPlace, r: Y.RelativePosition): number | null {
  try {
    return relativePositionToAbsolutePosition(place.ydoc, place.fragment, r, place.mapping as never);
  } catch {
    return null;
  }
}

/** The block range around `pos`: the textblock it is in, else the node that starts there. */
function blockAround(doc: PMNode, pos: number): [number, number] | null {
  if (pos < 0 || pos > doc.content.size) return null;
  const $p = doc.resolve(pos);
  if ($p.parent.isTextblock) return [$p.start(), $p.end()];
  const n = doc.nodeAt(pos);
  return n ? [pos, pos + n.nodeSize] : null;
}

export function endOf(place: YPlace, doc: PMNode, rel: RelPosJSON | null, block: RelPosJSON | null = null): End {
  if (!rel) return { at: 'foreign' };
  let r: Y.RelativePosition;
  try {
    r = Y.createRelativePositionFromJSON(rel);
  } catch {
    return null;
  }
  const store = place.ydoc.store;
  const id = r.item ?? r.type;
  if (!id) {
    const p = absAt(place, r);
    return p === null ? null : { at: 'live', pos: p };
  }
  if (id.clock >= Y.getState(store, id.client)) return { at: 'foreign' };
  let it = Y.getItem(store, id) as Y.Item | Y.GC;
  while (it instanceof Y.Item && it.deleted && it.redone) it = Y.getItem(store, it.redone) as Y.Item | Y.GC;
  if (!(it instanceof Y.Item)) return blockEnd(place, doc, block); // collected with its block: go by the block
  if (!it.deleted) {
    const p = absAt(place, r);
    return p === null ? null : { at: 'live', pos: p };
  }
  const parentLive = (x: Y.Item) => {
    const pi = (x.parent as Y.AbstractType<unknown>)._item;
    return pi === null || !pi.deleted;
  };
  // words deleted inside a block still there: the words it was made on were deleted or rewritten (here, or typed
  // over in another tab). Nothing could tell them from a copy (re-check 3, S1: a copy pasted beside them, then
  // they were rewritten: the one place left was the copy), so it is never searched for: detached.
  if (r.item && parentLive(it)) return { at: 'gone' };
  return blockEnd(place, doc, block); // its block was deleted: go by the block
}

/** The block for an end whose own words cannot be traced: its block (`blocks` in the record), when still
 *  there; when the block was replaced whole, the one live block whose right origin is the deleted block (inserted
 *  where it stood): the block that took its place. Anything else (no block kept, two such blocks, none): null. */
function blockEnd(place: YPlace, doc: PMNode, block: RelPosJSON | null): End {
  if (!block) return null;
  let r: Y.RelativePosition;
  try {
    r = Y.createRelativePositionFromJSON(block);
  } catch {
    return null;
  }
  const store = place.ydoc.store;
  const id = r.item;
  if (!id || id.clock >= Y.getState(store, id.client)) return null;
  const it = Y.getItem(store, id) as Y.Item | Y.GC;
  if (!(it instanceof Y.Item)) return null;
  let target: Y.Item = it;
  if (it.deleted) {
    const parent = it.parent as Y.AbstractType<unknown>;
    if (parent._item && parent._item.deleted) return null;
    const took: Y.Item[] = [];
    // a block inserted where the deleted one stood goes after the live block on its left, so its right origin is the
    // deleted block (Yjs); the block typed after it long before has it as its left origin, and is no candidate
    for (let n = parent._start; n !== null; n = n.right) if (!n.deleted && n.countable && sameId(n.rightOrigin, it.id)) took.push(n);
    if (took.length !== 1) return null;
    target = took[0]!;
  }
  const p = absAt(place, Y.createRelativePositionFromJSON({ type: null, tname: null, item: target.id, assoc: 0 }));
  const region = p === null ? null : blockAround(doc, p);
  return region ? { at: 'gap', region } : null;
}

/** Where a suggestion is in `doc` (BEUK:suggest; review fix pass C1 and re-review R1: it fails closed; Accept only ever
 *  changes the words the suggestion was made on). `ends` are its two ends as endOf gives them (null: both foreign).
 *  - Both name words still there: the words between must be its deleted words, exactly; else it is detached. It is
 *    never moved.
 *  - Either names words since deleted (rewritten here or in another tab, or their block replaced whole): it is looked
 *    for by its deleted words with its WHOLE stored context on both sides, and placed only inside the block(s) they
 *    were in. An end that cannot be located: detached.
 *  - Both name nothing this document held (a record from another copy of the chapter: a backup opened; positions
 *    cleared by a split, merge or duplicate): the whole chapter is searched the same way.
 *  Every search follows one rule (re-review C1, re-check 2): the record was unique when recorded, widened or carried
 *  (`occ.n === 1`) AND its words with that whole context stand exactly once in the chapter now. A search cannot tell
 *  the suggested copy, rewritten, from another copy, so a record on repeated text, or without `occ`, is placed only by
 *  its own positions; a search for it is detached.
 *  A context shorter than CONTEXT_CHARS must reach the chapter's start or end. Null: not placed. `index` is built only
 *  when a search runs. A place found by a search is `rescued`. `search` false: by its positions only, never a search
 *  (re-check 3: a search runs only when a record loses its positions, once, and its outcome is written: record.ts
 *  resolveRecords; the decorations, Accept and the merge rules place by positions alone). */
export function placeSuggestion(
  doc: PMNode,
  rec: { deleted: string; context: SuggestContext; occ?: Occ | null },
  ends: { from: End; to: End } | null,
  index?: () => PlainIndex,
  search = true,
): Placed | null {
  const idx = () => (index ? index() : plainIndex(doc));
  if (!ends) return search ? searchOnce(doc, rec, idx()) : null;
  const { from, to } = ends;
  if (!from || !to) return null;
  if (from.at === 'live' && to.at === 'live') {
    const f = from.pos;
    const t = to.pos;
    if (f >= 0 && t >= f && t <= doc.content.size && plainBetween(doc, f, t) === rec.deleted) return { from: f, to: t, rescued: false };
    return null;
  }
  if (!search) return null;
  if (from.at === 'gone' || to.at === 'gone') return null; // its own words deleted where they stood: never searched for
  if (from.at === 'foreign' && to.at === 'foreign') return searchOnce(doc, rec, idx());
  // half known: nothing to trust. And positions this copy holds that no longer hold its words (their paragraph
  // replaced, or one end deleted) are never searched for, not even in the paragraph that replaced theirs: a copy of
  // the words pasted there would be found (re-check 6, R2a). The tab whose edit replaced the paragraph follows them by
  // the exact difference of the paragraph before and after (follow.ts), or they are detached.
  return null;
}

/** Every place in `doc` where `rec`'s deleted words stand with its whole context, in document order. */
function candidates(doc: PMNode, rec: { deleted: string; context: SuggestContext }, idx: PlainIndex): Placed[] {
  const { before, after } = rec.context;
  const key = before + rec.deleted + after;
  const found: Placed[] = [];
  if (!key) return found;
  for (const h of allIndexes(idx.text, key)) {
    // a context cut short by the chapter's start or end must be at the chapter's start or end still
    if (before.length < CONTEXT_CHARS && h !== 0) continue;
    if (after.length < CONTEXT_CHARS && h + key.length !== idx.text.length) continue;
    const fOff = h + before.length;
    const f = posOfOffset(idx, fOff, doc, 'start');
    const t = rec.deleted ? posOfOffset(idx, fOff + rec.deleted.length, doc, 'end') : f;
    if (t < f || plainBetween(doc, f, t) !== rec.deleted) continue;
    // the words either side read from the place found are the stored context, exactly
    const c = contextAround(doc, f, t);
    if (c.before !== before || c.after !== after) continue;
    found.push({ from: f, to: t, rescued: true });
  }
  return found;
}

/** How many times a suggestion's deleted words with its whole context stood in the chapter when it was recorded,
 *  widened or carried (BEUK:suggest, re-review C1, re-check 2, 2026-12-11). A search may place a record only when this
 *  was 1: a search cannot tell the suggested copy, rewritten, from another copy, so a record made on repeated text is
 *  placed only by its own positions. (Stored by an earlier build of this rework as { n, k }; k is not read.) */
export type Occ = { n: number };

/** A stored `occ`, read (null: none, or not one). */
export function occFrom(v: unknown): Occ | null {
  if (typeof v !== 'object' || v === null) return null;
  const { n } = v as Record<string, unknown>;
  return Number.isInteger(n) && (n as number) >= 1 ? { n: n as number } : null;
}

/** The `occ` of a suggestion standing at `at` in `doc` with `rec`'s words and context (null: the search does not find
 *  it there, so nothing can be said of its copies). */
export function occOf(doc: PMNode, rec: { deleted: string; context: SuggestContext }, at: { from: number; to: number }, idx: PlainIndex = plainIndex(doc)): Occ | null {
  const all = candidates(doc, rec, idx);
  return all.some((p) => p.from === at.from && p.to === at.to) ? { n: all.length } : null;
}

/** The one search, of the whole chapter, only for positions this copy never held (a backup, a restore, a carry): the
 *  record was unique when recorded (`occ.n === 1`) and its words with their whole context stand exactly once in the
 *  chapter now. Else null. (Re-check 6: no other search is left; nothing inside a session searches.) */
function searchOnce(doc: PMNode, rec: { deleted: string; context: SuggestContext; occ?: Occ | null }, idx: PlainIndex): Placed | null {
  if (!rec.occ || rec.occ.n !== 1) return null;
  const all = candidates(doc, rec, idx);
  return all.length === 1 ? all[0]! : null;
}

/** A plain-text offset as a position: at a block boundary the start of the next block ('start') or the end of the one
 *  before ('end'). */
function posOfOffset(idx: PlainIndex, off: number, doc: PMNode, side: 'start' | 'end'): number {
  // words ending in a block break (a join's "\n": in this text only a break between blocks reads as "\n") end where the
  // next block's text starts, not one past the end of the block before it (the gap between the two)
  if (side === 'end' && off > 0 && idx.text[off - 1] !== '\n') return Math.min(doc.content.size, idx.posAt(off - 1) + 1);
  return idx.posAt(off);
}

/* ---- The record ---- */

/** A device's own author id (the merge rule: typing extends a suggestion by the same author). Not a name: Beuk has no
 *  account on the desk; it only tells this device's suggestions from another's. */
const AUTHOR_KEY = 'beuk.rev.author.v1';
let authorMem: string | null = null;
export function suggestionAuthor(): string {
  if (authorMem) return authorMem;
  try {
    const got = localStorage.getItem(AUTHOR_KEY);
    if (got) return (authorMem = got);
  } catch {
    // private storage: this page's own id below
  }
  const r = new Uint32Array(2);
  globalThis.crypto.getRandomValues(r);
  authorMem = 'dev_' + r[0]!.toString(36) + r[1]!.toString(36);
  try {
    localStorage.setItem(AUTHOR_KEY, authorMem);
  } catch {
    // kept for this page
  }
  return authorMem;
}

/** A slice as stored: null for an empty one (a deletion). */
export function sliceToJSON(s: Slice): SliceJSON | null {
  return s.size === 0 ? null : (s.toJSON() as SliceJSON);
}

export function sliceFromJSON(schema: Schema, j: SliceJSON | null): Slice | null {
  if (!j) return Slice.empty;
  try {
    return Slice.fromJSON(schema, j as never);
  } catch {
    return null;
  }
}

/** The plain text a stored slice puts in (for display): its text, "\n" between blocks, OBJ for a picture. Read in the
 *  book's schema (the editor's, field for field: editor/bridge.ts). */
export function sliceText(j: SliceJSON | null): string {
  if (!j) return '';
  const s = sliceFromJSON(bookSchema, j);
  return s ? s.content.textBetween(0, s.content.size, '\n', OBJ) : '';
}

