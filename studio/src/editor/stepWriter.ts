import * as Y from 'yjs';
import type { Mark, Node as PMNode } from '@tiptap/pm/model';
import { ReplaceStep, type Step } from '@tiptap/pm/transform';
import { ySyncPluginKey, type ProsemirrorMapping } from '@tiptap/y-tiptap';

/* The step writer (plan 2026-12-11 fork-binding-text-steps; spec 2026-12-11-fork-binding-text-steps-design.md).

   Why: y-tiptap 3.0.10 writes a text-only transaction to Yjs as a start/end diff of the paragraph (updateYText's
   simpleDiff), so unchanged Yjs items can end up under other, identical words: typing "said. " before "said." leaves
   the old items under the typed copy. A suggestion's anchors then resolve on words that are not its own. This writer
   writes such a transaction from its own steps instead: characters the steps keep keep their items, inserted and moved
   text gets new items, and what cannot be translated gets all-new items (a loss, never a misplacement, never a diff).

   The seam it is built for: the binding instance's `_prosemirrorChanged`, wrapped at runtime (as revision/ride.ts
   does), calling `writeTextSteps` inside the binding's own `ySyncPluginKey` transaction and then the original, whose
   updateYFragment should then find nothing to write. Nothing in y-tiptap is edited. Not installed yet: until the wrap
   exists, only the tests call this.

   Only text-only batches are written here (every step a closed text replace inside one textblock, exactly y-tiptap's
   own isTextReplacement). Structural batches (block replaces, open slices, ReplaceAroundSteps, mark steps) stay on
   y-tiptap's own path, which already keeps identity per paragraph (syncPositionText): this writer refuses them and
   writes nothing. */

/** The steps since Yjs last held the page: `docs[i]` is the doc step `i` applies to (`start === docs[0]` when there
 *  are steps), `end` the doc after the last one. `broken`: the steps no longer chain from `start` to `end`. */
export type StepBatch = { start: PMNode; steps: readonly Step[]; docs: readonly PMNode[]; end: PMNode; broken: boolean };

/** `translated`: written from the steps. `fresh`: Yjs did not hold the batch's start in a touched textblock, so that
 *  textblock got all-new items. `structural`: a step is not a text step; nothing written (y-tiptap's path). `unexpected`:
 *  the batch cannot be read against Yjs (broken, empty, a mark y-tiptap keys by hash, a block Yjs does not hold);
 *  nothing written (y-tiptap's own pass writes it, counted by the caller). */
export type WriteOutcome = 'translated' | 'fresh' | 'structural' | 'unexpected';

/** A closed text replace inside one textblock: exactly y-tiptap 3.0.10's isTextReplacement
 *  (mapPositionMigration.ts:9-22). It must never call structural a step y-tiptap calls text: that step would land on
 *  the diff. `doc`: the doc the step applies to. */
export function isTextStep(step: Step, doc: PMNode): boolean {
  if (!(step instanceof ReplaceStep)) return false;
  const { slice } = step;
  if (slice.openStart !== 0 || slice.openEnd !== 0) return false;
  for (let i = 0; i < slice.content.childCount; i++) if (!slice.content.child(i).isText) return false;
  const $from = doc.resolve(step.from);
  return $from.parent.isTextblock && $from.sameParent(doc.resolve(step.to));
}

/** A text node's marks as Yjs attributes (y-tiptap's marksToAttributes for marks that exclude themselves; `ychange`
 *  skipped). Always an object: with one, Yjs negates the formats the text lacks instead of inheriting its
 *  neighbour's (yjs insertText fills nulls; Text.insert inherits only when attributes is undefined). */
function attrsOf(marks: readonly Mark[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const mark of marks) if (mark.type.name !== 'ychange') out[mark.type.name] = mark.attrs;
  return out;
}

/** One touched textblock: its index path from the doc down, and its Y element. */
type Touched = { path: readonly number[]; el: Y.XmlElement };

/** The Y element at `path`, every level an XmlElement named as the PM node there (`$from.node(d + 1)`), or null. */
function yElementAt(frag: Y.XmlFragment, path: readonly number[], nameAt: (depth: number) => string): Y.XmlElement | null {
  let y: Y.XmlFragment | Y.XmlElement = frag;
  for (let d = 0; d < path.length; d++) {
    const c: unknown = y.get(path[d]!);
    if (!(c instanceof Y.XmlElement) || c.nodeName !== nameAt(d)) return null;
    y = c;
  }
  return y instanceof Y.XmlElement ? y : null;
}

/** The node at `path` from `doc` down. */
function nodeAt(doc: PMNode, path: readonly number[]): PMNode {
  let n = doc;
  for (const i of path) n = n.child(i);
  return n;
}

/** An element's text as Yjs holds it: '' for no child, its one XmlText's plain string (the delta's inserts joined;
 *  never toString(), which renders format tags), or null for any other shape. */
function plainOf(el: Y.XmlElement): string | null {
  if (el.length === 0) return '';
  const t = el.length === 1 ? el.get(0) : null;
  if (!(t instanceof Y.XmlText)) return null;
  let s = '';
  for (const d of t.toDelta() as { insert: unknown }[]) {
    if (typeof d.insert !== 'string') return null;
    s += d.insert;
  }
  return s;
}

/** Writes a text-only batch to Yjs from its own steps, inside `ydoc.transact(…, ySyncPluginKey)` (so it joins the
 *  binding's open transaction). Classifies first and writes nothing on a refusal. Each touched textblock must hold, in
 *  Yjs, exactly the batch start's text (no child, or one XmlText); if every one does, the steps are written in order
 *  (`translated`); if any does not, every touched textblock is rewritten with all-new items from `end` (`fresh`).
 *  PM and Yjs both count UTF-16 units. `mapping`: the binding's; not touched here (the refresh of the elements below the
 *  top-level block is the plan's next step). */
export function writeTextSteps(ydoc: Y.Doc, frag: Y.XmlFragment, mapping: ProsemirrorMapping, batch: StepBatch): WriteOutcome {
  const { steps, docs, start, end } = batch;
  if (batch.broken || steps.length === 0 || docs.length !== steps.length) return 'unexpected';
  for (let i = 0; i < steps.length; i++) if (!isTextStep(steps[i]!, docs[i]!)) return 'structural';
  const texts = steps as readonly ReplaceStep[];
  for (const step of texts)
    for (let i = 0; i < step.slice.content.childCount; i++)
      for (const mark of step.slice.content.child(i).marks) if (!mark.type.excludes(mark.type)) return 'unexpected';

  // Text steps never change block structure, so a path names the same block in start, every docs[i] and end.
  const touched = new Map<string, Touched>();
  const writes: { t: Touched; off: number; del: number; ins: PMNode[] }[] = [];
  for (let i = 0; i < texts.length; i++) {
    const step = texts[i]!;
    const $from = docs[i]!.resolve(step.from);
    const path: number[] = [];
    for (let d = 0; d < $from.depth; d++) path.push($from.index(d));
    const key = path.join('/');
    let t = touched.get(key);
    if (!t) {
      const el = yElementAt(frag, path, (d) => $from.node(d + 1).type.name);
      if (!el) return 'unexpected';
      t = { path, el };
      touched.set(key, t);
    }
    const ins: PMNode[] = [];
    step.slice.content.forEach((n) => void ins.push(n));
    writes.push({ t, off: $from.parentOffset, del: step.to - step.from, ins });
  }

  let held = true;
  for (const t of touched.values()) if (plainOf(t.el) !== nodeAt(start, t.path).textContent) held = false;

  ydoc.transact(() => {
    if (held) {
      for (const w of writes) {
        let yt = w.t.el.length ? (w.t.el.get(0) as Y.XmlText) : null;
        if (!yt) {
          yt = new Y.XmlText();
          w.t.el.insert(0, [yt]);
        }
        let off = w.off;
        if (w.del) yt.delete(off, w.del);
        for (const n of w.ins) {
          yt.insert(off, n.text!, attrsOf(n.marks));
          off += n.text!.length;
        }
      }
      return;
    }
    for (const t of touched.values()) {
      if (t.el.length) t.el.delete(0, t.el.length);
      const block = nodeAt(end, t.path);
      if (block.content.size === 0) continue;
      const yt = new Y.XmlText();
      t.el.insert(0, [yt]);
      let off = 0;
      block.forEach((n) => {
        yt.insert(off, n.text!, attrsOf(n.marks));
        off += n.text!.length;
      });
    }
  }, ySyncPluginKey);
  return held ? 'translated' : 'fresh';
}
