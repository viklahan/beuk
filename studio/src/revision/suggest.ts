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
  if (steps.length && steps.every((s) => s instanceof ReplaceStep && !(s as unknown as { structure?: boolean }).structure)) {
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

/** Where a suggestion is in `doc` (BEUK:suggest, review fix pass C1: it fails closed; Accept only ever changes the words
 *  the suggestion was made on). `at` is its range as its relative positions give it, null when they name nothing that
 *  is still there (absOf).
 *  - Its positions name words still there: the words there must be its deleted words, exactly; else it is detached.
 *    It is never moved: words rewritten under it (by this writer in Write mode, by another tab) detach it.
 *  - They name nothing (the chapter's words were written anew: another tab's book-wide Replace, a chapter split,
 *    merge or duplicate): it is found only where its deleted words with its WHOLE stored context on both sides stand
 *    exactly once in the chapter, a context shorter than CONTEXT_CHARS reaching the chapter's start or end; two places,
 *    or none, and it is detached.
 *  Null: detached. `index` is built only when the search runs. The decorations and Accept both place it here. */
export function placeSuggestion(
  doc: PMNode,
  rec: { deleted: string; context: SuggestContext },
  at: { from: number; to: number } | null,
  index?: () => PlainIndex,
): Placed | null {
  if (at) {
    const { from, to } = at;
    if (from >= 0 && to >= from && to <= doc.content.size && plainBetween(doc, from, to) === rec.deleted) return { from, to, rescued: false };
    return null;
  }
  return findByContext(doc, rec, index ? index() : plainIndex(doc));
}

/** The only place in `doc` where `rec`'s deleted words stand with its whole context (null: none, or more than one). */
function findByContext(doc: PMNode, rec: { deleted: string; context: SuggestContext }, idx: PlainIndex): Placed | null {
  const { before, after } = rec.context;
  const key = before + rec.deleted + after;
  if (!key) return null;
  const hits = allIndexes(idx.text, key);
  if (hits.length !== 1) return null;
  const h = hits[0]!;
  // a context cut short by the chapter's start or end must be at the chapter's start or end still
  if (before.length < CONTEXT_CHARS && h !== 0) return null;
  if (after.length < CONTEXT_CHARS && h + key.length !== idx.text.length) return null;
  const fOff = h + before.length;
  const f = posOfOffset(idx, fOff, doc, 'start');
  const t = rec.deleted ? posOfOffset(idx, fOff + rec.deleted.length, doc, 'end') : f;
  if (t < f || plainBetween(doc, f, t) !== rec.deleted) return null;
  // the words either side read from the place found are the stored context, exactly
  const c = contextAround(doc, f, t);
  if (c.before !== before || c.after !== after) return null;
  return { from: f, to: t, rescued: true };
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

