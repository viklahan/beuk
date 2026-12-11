import type { Node as PMNode } from '@tiptap/pm/model';

/* BEUK:suggest, re-check 6 (2026-12-11) — a suggestion's words followed through an edit that replaced their paragraph
   whole. applyTextEdit (the Find bar's Replace, the toolbar, snippets, the starter bar...) replaces every changed
   paragraph with one step, so the editor's mapping sends every position inside it to its edge, and the binding may
   write it to Yjs as a new paragraph. The tab that made the edit holds the paragraph as it was and as it is: the
   characters the two share at their start and at their end are the same characters, unchanged (an exact difference
   of two texts, not a search: nothing is looked for, and a copy elsewhere, in this paragraph or another, is never
   read). A suggestion wholly inside the unchanged start or end stands where the offsets say; one touching what
   changed between them is not followed (and is detached).

   A difference by common start and end can be ambiguous: "smiled" becoming "smiled smiled" is an insertion after the
   word or before it. Both readings are computed (the longest common start first, and the longest common end first),
   for the blocks and for the characters inside the paired block; the suggestion is followed only when every reading
   puts it in the same place. */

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
function bounds<T>(a: readonly T[], b: readonly T[], eq: (x: T, y: T) => boolean, startFirst: boolean): [number, number] {
  const n = Math.min(a.length, b.length);
  const pre = (lim: number) => {
    let k = 0;
    while (k < lim && eq(a[k]!, b[k]!)) k++;
    return k;
  };
  const suf = (lim: number) => {
    let k = 0;
    while (k < lim && eq(a[a.length - 1 - k]!, b[b.length - 1 - k]!)) k++;
    return k;
  };
  if (startFirst) {
    const p = pre(n);
    return [p, suf(n - p)];
  }
  const s = suf(n);
  return [pre(n - s), s];
}

/** The block of `doc` that block `i` of `old` became, by one reading; null when it is one of the changed blocks and
 *  the changed blocks do not pair one to one. */
function blockAfter(old: PMNode, doc: PMNode, i: number, startFirst: boolean): number | null {
  const a = old.content.content;
  const b = doc.content.content;
  const [p, s] = bounds(a, b, (x, y) => x.eq(y), startFirst);
  if (i < p) return i;
  if (i >= a.length - s) return i + (b.length - a.length);
  return a.length - p - s === b.length - p - s ? i : null;
}

/** The unit range [ua, ub) of the old block, in the new block's units, by one reading; null when it touches what
 *  changed. An empty range (an insertion's point) must stand strictly inside the unchanged part. */
function rangeAfter(ou: readonly Unit[], nu: readonly Unit[], ua: number, ub: number, startFirst: boolean): [number, number] | null {
  if (ou.length === nu.length && ou.every((u, k) => u.key === nu[k]!.key)) return [ua, ub];
  const [p, s] = bounds(ou, nu, (x, y) => x.key === y.key, startFirst);
  const d = nu.length - ou.length;
  if (ua < ub ? ub <= p : ua < p) return [ua, ub];
  if (ua < ub ? ua >= ou.length - s : ua > ou.length - s) return [ua + d, ub + d];
  return null;
}

/** Where the words at [from, to] of `old` stand in `doc` after an edit made in this editor, by the exact difference
 *  of the paragraph that holds them (see above); null when they touch what changed, are not inside one textblock at
 *  the top level, or the readings disagree. */
export function followByText(old: PMNode, doc: PMNode, from: number, to: number): { from: number; to: number } | null {
  if (from < 0 || to < from || to > old.content.size) return null;
  const $f = old.resolve(from);
  const $t = old.resolve(to);
  if ($f.depth < 1 || $t.depth < 1) return null;
  const i = $f.index(0);
  if ($t.index(0) !== i) return null;
  const ob = old.child(i);
  if (!ob.isTextblock) return null;
  const oStart = $f.before(1);
  const ou = unitsOf(ob, oStart);
  const ua = ou.filter((u) => u.pos < from).length;
  const ub = ou.filter((u) => u.pos < to).length;
  let out: { from: number; to: number } | null = null;
  for (const blocksFirst of [true, false]) {
    const j = blockAfter(old, doc, i, blocksFirst);
    if (j === null || j < 0 || j >= doc.childCount) return null;
    const nb = doc.child(j);
    if (!nb.isTextblock) return null;
    let nStart = 0;
    for (let k = 0; k < j; k++) nStart += doc.child(k).nodeSize;
    const nu = unitsOf(nb, nStart);
    for (const charsFirst of [true, false]) {
      const r = rangeAfter(ou, nu, ua, ub, charsFirst);
      if (!r) return null;
      const end = nStart + nb.nodeSize - 1;
      const f = r[0] < nu.length ? nu[r[0]]!.pos : end;
      const t = r[1] === r[0] ? f : nu[r[1] - 1]!.pos + 1;
      if (out && (out.from !== f || out.to !== t)) return null;
      out = { from: f, to: t };
    }
  }
  return out;
}
