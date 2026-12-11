import type { Node as PMNode } from '@tiptap/pm/model';
import { toDoc } from '@book/editor/index.js';
import { contextAround, placeSuggestion, type Placed } from './suggest';

/* BEUK:suggest — a chapter's suggestions through a split, a merge or a duplicate (design: "Splits, merges, old builds").
   The chapter's words are written anew by each (chop.ts writeFields: the body fragment rebuilt from the new text), so a
   record's Yjs positions name nothing there. Each record is placed in the chapter as it was by its own words and
   context (the rescue the editor uses), then placed again in the text it goes to, where its context is read afresh;
   its positions are cleared, and the editor places it by that context until a new keystroke records fresh ones. A
   record whose range spans a split's cut cannot be carried as one: it stays on the first chapter, detached, its words
   kept, never applied half. A record that cannot be placed again (its words or context rewritten by the operation:
   a heading lifted into the title) is detached where it went. A record in the old offset form is not carried here
   (the anchor path in model.ts keeps it; it is read only as detached). */

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);

/** A record in the new form (positions, slice, deleted text, context). */
export function isNewFormSuggestion(r: unknown): r is Rec {
  return isRec(r) && typeof r.deleted === 'string' && isRec(r.context) && Object.hasOwn(r, 'slice');
}

const ctxOf = (r: Rec) => {
  const c = r.context as Rec;
  return { before: String(c.before ?? ''), after: String(c.after ?? '') };
};

/** `r` placed in `doc` by its words and `context`, nearest `hint` when they stand there more than once. */
function where(doc: PMNode, r: Rec, context: { before: string; after: string }, hint: number | null): Placed | null {
  if (r.detached === true) return null;
  return placeSuggestion(doc, { deleted: String(r.deleted), context }, { from: hint, to: null });
}

/** `r` carried to `doc`, where it was placed at `at`: its context read there, its positions cleared. */
const carried = (r: Rec, doc: PMNode, at: Placed): Rec => ({ ...r, from: null, to: null, context: contextAround(doc, at.from, at.to) });
const detached = (r: Rec): Rec => ({ ...r, detached: true });

/** Carry `r`, placed at `p` in `from` (the part of it from `off` on, as `part`), into `to`. */
function into(r: Rec, part: PMNode, p: Placed, off: number, to: PMNode): Rec {
  const q = where(to, r, contextAround(part, p.from - off, p.to - off), p.from - off);
  return q ? carried(r, to, q) : detached(r);
}

/** A chapter's new-form suggestions when its text `oldText` is split at text offset `cut` (a block's start, chop.ts
 *  splitCut) into `text1` and `text2`. */
export function splitSuggestions(oldText: string, cut: number, text1: string, text2: string, list: Rec[]): { a: Rec[]; b: Rec[] } {
  const a: Rec[] = [];
  const b: Rec[] = [];
  if (!list.length) return { a, b };
  const old = toDoc(oldText) as unknown as PMNode;
  const d1 = toDoc(text1) as unknown as PMNode;
  const d2 = toDoc(text2) as unknown as PMNode;
  // the cut as a position: after the blocks the text before it holds
  const k = (toDoc(oldText.slice(0, cut)) as unknown as PMNode).childCount;
  let cutPos = 0;
  for (let i = 0; i < k && i < old.childCount; i++) cutPos += old.child(i).nodeSize;
  const first = old.cut(0, cutPos);
  const second = old.cut(cutPos);
  for (const r of list) {
    const p = where(old, r, ctxOf(r), null);
    if (!p) a.push(r); // not placed before the split either: as it was, on the first chapter
    else if (p.to <= cutPos) a.push(into(r, first, p, 0, d1));
    else if (p.from >= cutPos) b.push(into(r, second, p, cutPos, d2));
    else a.push(detached(r)); // spans the cut: never carried half
  }
  return { a, b };
}

/** Two chapters' new-form suggestions when their texts are joined as `joined`: the first's, then the second's. */
export function mergeSuggestions(textA: string, textB: string, joined: string, listA: Rec[], listB: Rec[]): { a: Rec[]; b: Rec[] } {
  if (!listA.length && !listB.length) return { a: [], b: [] };
  const dA = toDoc(textA) as unknown as PMNode;
  const dB = toDoc(textB) as unknown as PMNode;
  const J = toDoc(joined) as unknown as PMNode;
  // the second chapter's words stand near the end of the joined text (its note definitions may follow them)
  const offB = Math.max(0, J.content.size - dB.content.size);
  const move = (list: Rec[], d: PMNode, shift: number) =>
    list.map((r) => {
      const p = where(d, r, ctxOf(r), null);
      if (!p) return r;
      const q = where(J, r, contextAround(d, p.from, p.to), p.from + shift);
      return q ? carried(r, J, q) : detached(r);
    });
  return { a: move(listA, dA, 0), b: move(listB, dB, offB) };
}

/** A duplicated chapter's suggestions: the same words in the same text, in a new body, so the positions are cleared
 *  and each is placed by its context (as it is, the original's chapter is the copy's). */
export function copiedSuggestions(list: unknown): unknown {
  if (!Array.isArray(list)) return list;
  return list.map((r) => (isNewFormSuggestion(r) ? { ...r, from: null, to: null } : r));
}
