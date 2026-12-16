import type * as Y from 'yjs';
import type { Node as PMNode } from '@tiptap/pm/model';
import { initProseMirrorDoc } from '@tiptap/y-tiptap';
import { bookSchema, toDoc } from '@book/editor/index.js';
import { resolveOne } from './record';
import { bodyAtOf, bodyCaughtUp, withoutBodyAt, type BodyAt } from './anchors';
import { contextAround, occFrom, occOf, placeSuggestion, plainBetween, plainIndex, sliceFromJSON, type Placed, type YPlace } from './suggest';

/* BEUK:suggest — a chapter's suggestions through a split, a merge or a duplicate (design: "Splits, merges, old builds";
   review fix pass C1, 2026-12-11: carried by mapping, never placed by searching).
   Each writes the chapter's words anew (chop.ts writeFields rebuilds the body), so a record's Yjs positions name
   nothing there afterwards. So each record is first placed in the chapter as it was, exactly as the editor places it
   (its positions against the chapter's body; when they name nothing, its words with its whole context, exactly once:
   suggest.ts placeSuggestion). Then its place is MAPPED into the text it goes to, block by block: a top-level block
   maps only to the one block of the new text with the same content, and only when that content stands exactly once in
   the old chapter and once in the new text (a repeated paragraph maps nowhere). Its context is read there, its
   positions cleared, its `occ` counted there (how many places hold its words and whole context: it must be one), and
   it must be found there by the editor's own rule (unique when carried, unique now), so what is carried is what the
   page will draw. Anything else is detached, its words kept, never applied:
   - a record the chapter as it was could not place (it was detached already);
   - a record across a split's cut (it stays on the first chapter);
   - a record in a block the operation rewrote (a heading lifted into the title, a note label renumbered);
   - a record in a repeated block (a paragraph that stands twice maps nowhere), or whose words and whole context stand
     more than once where it goes.
   A record in the old offset form is not carried here (the anchor path in model.ts keeps it; it reads as detached).
   Task 6 (design "Carry, History restore, copies"): a carried record is flagged `place: 'search'`, and its anchor
   entry is deleted (chop.ts writeFields, in the body-doc transaction that writes the chapter's new text): the first
   placing places it once, by the unique rule, when the chapter is next opened. */

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);

/** A record in the new form (positions, slice, deleted text, context). */
export function isNewFormSuggestion(r: unknown): r is Rec {
  return isRec(r) && typeof r.deleted === 'string' && isRec(r.context) && Object.hasOwn(r, 'slice');
}

/** A chapter's body in the shared doc (its words as Yjs holds them, which the records' positions name), when known. */
export type ChapterBody = { ydoc: Y.Doc; fragment: Y.XmlFragment } | null;

/** The chapter as the editor has it: its document and, from its body, the place its records' positions resolve in. */
type Chapter = { doc: PMNode; place: YPlace | null; body: Y.Doc | null };
function chapterOf(text: string, body: ChapterBody): Chapter {
  if (body) {
    try {
      const init = initProseMirrorDoc(body.fragment as never, bookSchema as never);
      const doc = init.doc as unknown as PMNode;
      // the body is what the text was read from; a body that is not this text names nothing in it
      if (sameBlocks(doc, toDoc(text) as unknown as PMNode)) return { doc, place: { ydoc: body.ydoc, fragment: body.fragment, mapping: init.mapping as never }, body: body.ydoc };
    } catch {
      /* no body to read: placed by context alone */
    }
  }
  return { doc: toDoc(text) as unknown as PMNode, place: null, body: body?.ydoc ?? null };
}

/** `r` placed in the chapter as it was, as the editor places it (null: detached). */
function placedIn(ch: Chapter, r: Rec): Placed | null {
  // a record still waiting for the text it was flagged against (anchors.ts bodyAt) is never searched in a body that
  // does not hold that text: it would be found nowhere, or on other words. Detached, as the editor (record.ts) never
  // places it and a copy leaves it (seal.ts). With no body known, nothing can say it arrived: detached too.
  if (bodyAtOf(r) && (!ch.body || !bodyCaughtUp(ch.body, r))) return null;
  if (ch.place) {
    // by its anchors (or, an older build's record, its spine positions); one that lost positions this chapter held is
    // not carried (sealed, re-check 5: never a search); only positions it never held are searched for, once (re-check 3)
    const sealed = resolveOne(ch.doc, ch.doc.type.schema, ch.place, r, undefined, true, { seal: true });
    if (sealed) return 'at' in sealed ? sealed.at : null;
    const res = resolveOne(ch.doc, ch.doc.type.schema, ch.place, r);
    return res && 'at' in res ? res.at : null;
  }
  if (r.detached === true || typeof r.deleted !== 'string' || !isRec(r.context)) return null;
  if (!sliceFromJSON(ch.doc.type.schema, (r.slice ?? null) as never)) return null;
  const c = r.context;
  return placeSuggestion(ch.doc, { deleted: r.deleted, context: { before: String(c.before ?? ''), after: String(c.after ?? '') }, occ: occFrom(r.occ) }, null);
}

/* ---- Blocks ---- */

/** Two top-level blocks with the same content (their own attributes, which the text does not hold, aside). */
const sameBlock = (a: PMNode, b: PMNode): boolean => a.type === b.type && a.content.eq(b.content);
function sameBlocks(a: PMNode, b: PMNode): boolean {
  if (a.childCount !== b.childCount) return false;
  for (let i = 0; i < a.childCount; i++) if (!sameBlock(a.child(i), b.child(i))) return false;
  return true;
}
const starts = (doc: PMNode): number[] => {
  const out: number[] = [];
  let p = 0;
  doc.forEach((n) => {
    out.push(p);
    p += n.nodeSize;
  });
  return out;
};
/** The top-level block a position is in (or right before), and the position's offset from that block's start. */
function blockOf(doc: PMNode, st: number[], pos: number): { i: number; off: number } {
  let i = doc.resolve(pos).index(0);
  if (i >= doc.childCount) i = doc.childCount - 1;
  return { i, off: pos - st[i]! };
}
/** How many of `blocks` hold `b`'s content. */
const count = (blocks: PMNode[], b: PMNode): number => blocks.filter((x) => sameBlock(x, b)).length;

/** A mapping from blocks [i0, i1) of `from` to blocks of `to`: the one block of `to` with the same content, when that
 *  content stands once in both (−1: maps nowhere). */
function blockMap(from: PMNode, i0: number, i1: number, to: PMNode): Map<number, number> {
  const src: PMNode[] = [];
  for (let i = i0; i < i1; i++) src.push(from.child(i));
  const dst: PMNode[] = [];
  to.forEach((n) => void dst.push(n));
  const out = new Map<number, number>();
  for (let i = i0; i < i1; i++) {
    const b = from.child(i);
    if (count(src, b) !== 1 || count(dst, b) !== 1) continue;
    out.set(i, dst.findIndex((x) => sameBlock(x, b)));
  }
  return out;
}

/** `p` (a place in `from`) where `map` puts it in `to`, or null: both ends' blocks mapped, every block between them
 *  mapped one after another, and the words there its deleted words. */
function mapped(from: PMNode, to: PMNode, map: Map<number, number>, p: Placed, deleted: string): Placed | null {
  const fs = starts(from);
  const ts = starts(to);
  const a = blockOf(from, fs, p.from);
  const b = blockOf(from, fs, p.to);
  const ka = map.get(a.i);
  if (ka === undefined) return null;
  for (let i = a.i; i <= b.i; i++) if (map.get(i) !== ka + (i - a.i)) return null;
  const kb = ka + (b.i - a.i);
  const f = ts[ka]! + a.off;
  const t = ts[kb]! + b.off;
  if (t < f || t > to.content.size || plainBetween(to, f, t) !== deleted) return null;
  return { from: f, to: t, rescued: false };
}

/** `r` carried to `doc` at `at`: its context read there, its `occ` counted there (how many places hold those words
 *  with that whole context), its positions cleared; detached unless that is one and the editor's own rule (unique
 *  when carried, unique now) finds it exactly there. Its positions are gone, so a search is all that will ever place
 *  it: words that stand twice are detached here, never carried to be guessed at. */
function carried(r: Rec, doc: PMNode, at: Placed): Rec {
  const deleted = String(r.deleted);
  const context = contextAround(doc, at.from, at.to);
  const idx = plainIndex(doc);
  const occ = occOf(doc, { deleted, context }, at, idx);
  if (!occ || occ.n !== 1) return detached(r);
  const found = placeSuggestion(doc, { deleted, context, occ }, null, () => idx);
  if (!found || found.from !== at.from || found.to !== at.to) return detached(r);
  return { ...withoutBodyAt(r), from: null, to: null, blocks: null, place: 'search', context, occ };
}
// fix round 2: a record leaving its text leaves that text's stamp behind (anchors.ts bodyAt): the stamp names a point of
// the body it leaves, which a new body never reaches; a text written anew in the same body stamps it again (writeFields)
const detached = (r: Rec): Rec => ({ ...withoutBodyAt(r), detached: true });

/* ---- The three operations ---- */

/** A chapter's new-form suggestions when its text `oldText` (its body `body`) is split at text offset `cut` (a block's
 *  start, chop.ts splitCut) into `text1` and `text2`. */
export function splitSuggestions(oldText: string, cut: number, text1: string, text2: string, list: Rec[], body: ChapterBody = null): { a: Rec[]; b: Rec[] } {
  const a: Rec[] = [];
  const b: Rec[] = [];
  if (!list.length) return { a, b };
  const ch = chapterOf(oldText, body);
  const old = ch.doc;
  const d1 = toDoc(text1) as unknown as PMNode;
  const d2 = toDoc(text2) as unknown as PMNode;
  // the cut as a block index: the blocks the text before it holds
  const k = Math.min(old.childCount, (toDoc(oldText.slice(0, cut)) as unknown as PMNode).childCount);
  const m1 = blockMap(old, 0, k, d1);
  const m2 = blockMap(old, k, old.childCount, d2);
  const fs = starts(old);
  for (const r of list) {
    const p = placedIn(ch, r);
    if (!p) {
      a.push(r.detached === true ? r : detached(r)); // not placed before the split either: on the first chapter
      continue;
    }
    const first = blockOf(old, fs, p.from).i;
    const last = blockOf(old, fs, p.to).i;
    if (last < k) {
      const q = mapped(old, d1, m1, p, String(r.deleted));
      a.push(q ? carried(r, d1, q) : detached(r));
    } else if (first >= k) {
      const q = mapped(old, d2, m2, p, String(r.deleted));
      b.push(q ? carried(r, d2, q) : detached(r));
    } else a.push(detached(r)); // spans the cut: never carried half
  }
  return { a, b };
}

/** Two chapters' new-form suggestions when their texts are joined as `joined`: the first's, then the second's. */
export function mergeSuggestions(
  textA: string,
  textB: string,
  joined: string,
  listA: Rec[],
  listB: Rec[],
  bodyA: ChapterBody = null,
  bodyB: ChapterBody = null,
): { a: Rec[]; b: Rec[] } {
  if (!listA.length && !listB.length) return { a: [], b: [] };
  const J = toDoc(joined) as unknown as PMNode;
  const move = (list: Rec[], text: string, body: ChapterBody) => {
    if (!list.length) return [];
    const ch = chapterOf(text, body);
    const map = blockMap(ch.doc, 0, ch.doc.childCount, J);
    return list.map((r) => {
      const p = placedIn(ch, r);
      if (!p) return r.detached === true ? r : detached(r);
      const q = mapped(ch.doc, J, map, p, String(r.deleted));
      return q ? carried(r, J, q) : detached(r);
    });
  };
  return { a: move(listA, textA, bodyA), b: move(listB, textB, bodyB) };
}

/** A duplicated chapter's suggestions: the same words in a new body. Each is placed in the original (`text`, its
 *  `body`) as the editor places it and carried to the copy's same place; new ids are given by the caller. */
export function copiedSuggestions(list: unknown, text = '', body: ChapterBody = null): unknown {
  if (!Array.isArray(list) || !list.some(isNewFormSuggestion)) return list;
  const ch = chapterOf(text, body);
  const copy = toDoc(text) as unknown as PMNode;
  const map = blockMap(ch.doc, 0, ch.doc.childCount, copy);
  return list.map((r) => {
    if (!isNewFormSuggestion(r)) return r;
    const p = placedIn(ch, r);
    if (!p) return r.detached === true ? r : detached(r);
    const q = mapped(ch.doc, copy, map, p, String(r.deleted));
    return q ? carried(r, copy, q) : detached(r);
  });
}

/* ---- Records whose body is written anew ---- */

/** `list` (a section's records) as they come back with a body written anew (History's one-chapter restore,
 *  history.ts restoreSection): each new-form record not detached is flagged for its first placing
 *  (`place: 'search'`); its anchors named the body it leaves. Detached ones stay detached. (Split/merge Undo needs
 *  no call: its copies are sealed when taken, chop.ts sealUndoCopies.) */
export function searchAgain(list: unknown): unknown {
  if (!Array.isArray(list)) return list;
  return list.map((r) => (isNewFormSuggestion(r) && r.detached !== true && r.place !== 'search' ? { ...r, place: 'search' } : r));
}

/** `list` (a section's records, written with its text) with each record flagged for its first placing (`place:
 *  'search'`, new form, not detached) stamped `bodyAt: at`, the point that text's write reached in the chapter's body
 *  (anchors.ts bodyAt): another tab places it only once its body holds that write. */
export function waitForBody(list: unknown, at: BodyAt): unknown {
  if (!Array.isArray(list)) return list;
  return list.map((r) => (isNewFormSuggestion(r) && r.detached !== true && r.place === 'search' ? { ...r, bodyAt: { ...at } } : r));
}

/** The ids whose anchor entries a chapter's body drops when its text is written anew with the records `after` in place
 *  of `before`: the ones flagged for search or detached (carried, restored), and the ones that left it (moved to
 *  another chapter by a split). */
export function anchorsToDrop(before: unknown, after: unknown): string[] {
  const ids = (l: unknown) => (Array.isArray(l) ? l.filter(isRec).filter((r) => typeof r.id === 'string') : []);
  const now = ids(after);
  const kept = new Set(now.map((r) => String(r.id)));
  const out = now.filter((r) => r.place === 'search' || r.detached === true).map((r) => String(r.id));
  for (const r of ids(before)) if (!kept.has(String(r.id))) out.push(String(r.id));
  return out;
}
