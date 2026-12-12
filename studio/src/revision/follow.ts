import type { Node as PMNode } from '@tiptap/pm/model';
import type { Transaction } from '@tiptap/pm/state';
import { ReplaceStep } from '@tiptap/pm/transform';

/* BEUK:suggest, re-checks 6 and 7 (2026-12-11) — a suggestion's words followed through an edit that replaced their
   paragraph whole. applyTextEdit (the Find bar's Replace, the toolbar, snippets, the starter bar...) replaces every
   changed paragraph with one step, so the editor's mapping sends every position inside it to its edge, and the binding
   may write it to Yjs as a new paragraph. The tab that made the edit holds the chapter as it was and as it is.

   It follows only when it is certain (re-check 7): the change is confined to exactly one top-level paragraph. Both
   chapters have the same number of top-level blocks, and every block but one is identical (the same node: type,
   attributes, marks, content) at the same index; the one that changed is a plain paragraph in both. Then a block
   at the same index is the same block, and inside the changed paragraph the characters the two share at their
   start and at their end are the same characters, unchanged (an exact difference of two texts, not a search:
   nothing is looked for, and a copy elsewhere is never read). A suggestion wholly inside the unchanged start or end
   stands where the offsets say; one touching what changed is not followed (and is detached).

   Anything else is never followed: blocks added or removed, two or more blocks changed (a paragraph moved or two
   swapped changes two: re-check 7 found a moved dialogue line, paired by order with the line it passed, sending its
   suggestion onto that line's shared "she said"), a heading, a list, a quote. Nor is any transaction whose own
   steps are not whole top-level blocks (a drop, a typed edit, a cut): its mapping already says what became of the
   words (`wholeBlocks`).

   A difference by common start and end can be ambiguous: "smiled" becoming "smiled smiled" is an insertion after the
   word or before it. Both readings are computed (the longest common start first, and the longest common end first);
   the suggestion is followed only when both put it in the same place. */

/** One character of a textblock (or one inline leaf: a break, a picture, a note), with its position. */
type Unit = { key: string; pos: number };

function unitsOf(block: PMNode, start: number): Unit[] {
  const out: Unit[] = [];
  block.descendants((n, p) => {
    if (n.isText) {
      const s = n.text ?? '';
      for (let i = 0; i < s.length; i++) out.push({ key: s[i]!, pos: start + 1 + p + i });
      return false;
    }
    if (n.isLeaf) out.push({ key: `￼${n.type.name}${JSON.stringify(n.attrs)}`, pos: start + 1 + p });
    return true;
  });
  return out;
}

/** The common start and end of `a` and `b` (never overlapping), the start taken first or the end taken first. */
function bounds(a: readonly Unit[], b: readonly Unit[], startFirst: boolean): [number, number] {
  const n = Math.min(a.length, b.length);
  const pre = (lim: number) => {
    let k = 0;
    while (k < lim && a[k]!.key === b[k]!.key) k++;
    return k;
  };
  const suf = (lim: number) => {
    let k = 0;
    while (k < lim && a[a.length - 1 - k]!.key === b[b.length - 1 - k]!.key) k++;
    return k;
  };
  if (startFirst) {
    const p = pre(n);
    return [p, suf(n - p)];
  }
  const s = suf(n);
  return [pre(n - s), s];
}

/** Whether the words (for an insertion's point, the 24 characters either side of it) occur in the new paragraph
 *  overlapping what the edit wrote, [p, nu.length - s): then the edit may have moved them there, and the same
 *  characters left in the unchanged part are another copy (re-check 7: two sentences of one paragraph swapped by a
 *  tool share their end, `," she said.`). */
function movedInto(ou: readonly Unit[], nu: readonly Unit[], ua: number, ub: number, p: number, s: number): boolean {
  const lo = ua < ub ? ua : Math.max(0, ua - 24);
  const hi = ua < ub ? ub : Math.min(ou.length, ua + 24);
  const w = ou.slice(lo, hi).map((u) => u.key);
  const mEnd = nu.length - s;
  if (!w.length || mEnd <= p) return false;
  for (let x = Math.max(0, p - w.length + 1); x < mEnd && x + w.length <= nu.length; x++) {
    let k = 0;
    while (k < w.length && nu[x + k]!.key === w[k]) k++;
    if (k === w.length) return true;
  }
  return false;
}

/** The unit range [ua, ub) of the old paragraph, in the new one's units, by one reading; null when it touches what
 *  changed, or its words occur in what the edit wrote (`movedInto`). An empty range (an insertion's point) must
 *  stand strictly inside the unchanged part. */
function rangeAfter(ou: readonly Unit[], nu: readonly Unit[], ua: number, ub: number, startFirst: boolean): [number, number] | null {
  const [p, s] = bounds(ou, nu, startFirst);
  if (movedInto(ou, nu, ua, ub, p, s)) return null;
  const d = nu.length - ou.length;
  if (ua < ub ? ub <= p : ua < p) return [ua, ub];
  if (ua < ub ? ua >= ou.length - s : ua > ou.length - s) return [ua + d, ub + d];
  return null;
}

/** Whether every step of `tr` replaces whole top-level blocks (as applyTextEdit's do): only then can its mapping
 *  have collapsed a paragraph whose words still stand. Any other step (a drop, typing, a cut, a join) is mapped. */
export function wholeBlocks(tr: Transaction): boolean {
  if (!tr.steps.length) return false;
  return tr.steps.every((st, i) => {
    if (!(st instanceof ReplaceStep)) return false;
    const d = tr.docs[i]!;
    const { from, to, slice } = st as unknown as { from: number; to: number; slice: { openStart: number; openEnd: number } };
    if (slice.openStart !== 0 || slice.openEnd !== 0) return false;
    return d.resolve(from).depth === 0 && d.resolve(to).depth === 0;
  });
}

/** Where the words at [from, to] of `old` stand in `doc` after an edit made in this editor (see above); null when
 *  the change is not confined to one plain paragraph, or touches the words, or the two readings disagree. */
export function followByText(old: PMNode, doc: PMNode, from: number, to: number): { from: number; to: number } | null {
  if (from < 0 || to < from || to > old.content.size) return null;
  if (old.childCount !== doc.childCount) return null;
  let changed = -1;
  for (let k = 0; k < old.childCount; k++) {
    if (old.child(k).eq(doc.child(k))) continue;
    if (changed >= 0) return null; // two blocks changed: a move, a swap, two edits
    changed = k;
  }
  const $f = old.resolve(from);
  const $t = old.resolve(to);
  if ($f.depth < 1 || $t.depth < 1) return null;
  const i = $f.index(0);
  if ($t.index(0) !== i) return null;
  const ob = old.child(i);
  const nb = doc.child(i);
  if (!ob.isTextblock) return null;
  if (i === changed && (ob.type.name !== 'paragraph' || nb.type.name !== 'paragraph')) return null;
  const oStart = $f.before(1);
  let nStart = 0;
  for (let k = 0; k < i; k++) nStart += doc.child(k).nodeSize;
  const ou = unitsOf(ob, oStart);
  const nu = unitsOf(nb, nStart);
  const ua = ou.filter((u) => u.pos < from).length;
  const ub = ou.filter((u) => u.pos < to).length;
  const at = (r: [number, number]) => {
    const f = r[0] < nu.length ? nu[r[0]]!.pos : nStart + nb.nodeSize - 1;
    return { from: f, to: r[1] === r[0] ? f : nu[r[1] - 1]!.pos + 1 };
  };
  if (i !== changed) return at([ua, ub]); // its block is the same block, unchanged
  const a = rangeAfter(ou, nu, ua, ub, true);
  const b = rangeAfter(ou, nu, ua, ub, false);
  if (!a || !b || a[0] !== b[0] || a[1] !== b[1]) return null;
  return at(a);
}
