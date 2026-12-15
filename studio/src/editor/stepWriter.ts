import * as Y from 'yjs';
import type { Editor } from '@tiptap/core';
import type { Mark, Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state';
import { ReplaceStep, type Step } from '@tiptap/pm/transform';
import type { EditorView } from '@tiptap/pm/view';
import { ySyncPluginKey, type ProsemirrorMapping } from '@tiptap/y-tiptap';

/* The step writer (plan 2026-12-11 fork-binding-text-steps; spec 2026-12-11-fork-binding-text-steps-design.md).

   Why: y-tiptap 3.0.10 writes a text-only transaction to Yjs as a start/end diff of the paragraph (updateYText's
   simpleDiff), so unchanged Yjs items can end up under other, identical words: typing "said. " before "said." leaves
   the old items under the typed copy. A suggestion's anchors then resolve on words that are not its own. This writer
   writes such a transaction from its own steps instead: characters the steps keep keep their items, inserted and moved
   text gets new items, and what cannot be translated gets all-new items (a loss, never a misplacement, never a diff).

   The seam it is built for: the binding instance's `_prosemirrorChanged`, wrapped at runtime (as revision/ride.ts
   does), calling `writeTextSteps` inside the binding's own `ySyncPluginKey` transaction and then the original, whose
   updateYFragment should then find nothing to write. Nothing in y-tiptap is edited. Installed on every chapter editor
   (createChapterEditor, under the anchor ride), behind STEP_WRITER (on by default since the gate, Task 7).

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
 *  nothing written (y-tiptap's own pass writes it, counted by the caller). `unverified`: written, but a touched
 *  textblock in Yjs is not `end`'s (text or marks) afterwards; the mapping is left as it was, so y-tiptap's own pass
 *  compares the block and writes `end` there, as without the writer (a fault: counted by the caller, 0 in every test). */
export type WriteOutcome = 'translated' | 'fresh' | 'structural' | 'unexpected' | 'unverified';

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

/** One touched textblock: its index path from the doc down, the Y elements on that path (`els[d]` at `path[d]`), and
 *  its own Y element (the last of them). */
type Touched = { path: readonly number[]; els: readonly Y.XmlElement[]; el: Y.XmlElement };

/** The Y elements on `path`, top level first, or null. Index and name alone are not enough: if Yjs moved on
 *  structurally since `start` (a block inserted or removed above), the same index names another block, and a block
 *  with the same text would take the steps (a misplacement). So at every level the element must be an XmlElement named
 *  as `start`'s node there AND the binding's mapping must hold exactly that node for it. O(depth), no walk. */
function yElementsAt(frag: Y.XmlFragment, mapping: ProsemirrorMapping, start: PMNode, path: readonly number[]): Y.XmlElement[] | null {
  const els: Y.XmlElement[] = [];
  let y: Y.XmlFragment | Y.XmlElement = frag;
  let n = start;
  for (const i of path) {
    if (i >= n.childCount) return null;
    n = n.child(i);
    const c: unknown = y.get(i);
    if (!(c instanceof Y.XmlElement) || c.nodeName !== n.type.name || mapping.get(c) !== n) return null;
    els.push(c);
    y = c;
  }
  return els.length ? els : null;
}

/** Equal JSON-like values (a mark's attrs as Yjs holds them against attrsOf's). */
function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null || Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => Object.hasOwn(b, k) && sameValue((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/** Yjs holds exactly `block`'s text and marks in `el`: no child (an empty block), or one XmlText whose delta, adjacent
 *  runs with equal attributes joined, is the block's text nodes with their marks as attrsOf writes them. */
function holdsBlock(el: Y.XmlElement, block: PMNode): boolean {
  if (el.length === 0) return block.childCount === 0;
  const t = el.length === 1 ? el.get(0) : null;
  if (!(t instanceof Y.XmlText)) return false;
  const runs: { text: string; attrs: Record<string, unknown> }[] = [];
  for (const d of t.toDelta() as { insert: unknown; attributes?: Record<string, unknown> }[]) {
    if (typeof d.insert !== 'string') return false;
    const attrs = d.attributes ?? {};
    const last = runs[runs.length - 1];
    if (last && sameValue(last.attrs, attrs)) last.text += d.insert;
    else runs.push({ text: d.insert, attrs });
  }
  if (runs.length !== block.childCount) return false;
  for (let i = 0; i < runs.length; i++) {
    const n = block.child(i);
    if (runs[i]!.text !== n.text || !sameValue(runs[i]!.attrs, attrsOf(n.marks))) return false;
  }
  return true;
}

/** The binding's mapping brought to `end` for one touched path, after a write verified against `end` (holdsBlock).
 *  y-tiptap's updateYFragment, run by the binding after the writer, maps a changed top-level block itself after
 *  comparing it deep (updateYFragment.ts 79-107), but does not go below a block it found equal: without this, a nested
 *  block (a list item, a quote line, a paragraph in a container) keeps the node the projection left, so position
 *  conversion measures it at its old size (absolutePositionToRelativePosition.ts:39-41) and the next batch on it is
 *  refused. So: each element below the top level maps to `end`'s node, and the textblock's XmlText to `end`'s text
 *  nodes (no entry when the textblock is empty, as updateYFragment.ts:171-174). What then holds: y-tiptap's pass skips
 *  the refreshed entries by identity (mappedIdentity), so it no longer checks the touched textblock itself; that check
 *  is holdsBlock's, made before any refresh (a block it fails is left unrefreshed for y-tiptap to compare and repair).
 *  The top-level element is still left alone: y-tiptap compares it deep and maps it itself. O(depth). */
function refreshBelowTop(mapping: ProsemirrorMapping, t: Touched, end: PMNode): void {
  let n = end;
  for (let d = 0; d < t.path.length; d++) {
    // valid in `end`: writeTextSteps refused the batch unless nodeAt(end, path) is a textblock (textOnly)
    n = n.child(t.path[d]!);
    if (d > 0) mapping.set(t.els[d]!, n);
  }
  const yt = t.el.length ? t.el.get(0) : null;
  if (!(yt instanceof Y.XmlText)) return;
  if (n.childCount === 0) {
    mapping.delete(yt);
    return;
  }
  const texts: PMNode[] = [];
  n.forEach((c) => void texts.push(c));
  mapping.set(yt, texts);
}

/** Every child of `block` is a text node. Beuk's textblocks are all `text*` (src/book/editor/schema.ts), so this
 *  always holds there; a schema with inline nodes would put them in their own Y children, which the offsets below
 *  do not count. Checked, not assumed: such a block is refused. */
function textOnly(block: PMNode | null): boolean {
  if (!block) return false;
  for (let i = 0; i < block.childCount; i++) if (!block.child(i).isText) return false;
  return true;
}

/** The node at `path` from `doc` down, or null when `doc` has no such path. */
function nodeAt(doc: PMNode, path: readonly number[]): PMNode | null {
  let n = doc;
  for (const i of path) {
    if (i >= n.childCount) return null;
    n = n.child(i);
  }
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

/** A touched textblock's runs that the steps left split at a format boundary with the same attributes on both sides
 *  (equivalence property, seed 1 case 37: `**light** **dog**`, "t d" replaced by "v", left `<strong>ligh</strong>
 *  <strong>vog</strong>` where y-tiptap writes `<strong>lighvog</strong>`), merged the way y-tiptap's updateYText ends
 *  (updateYText.ts:10-18): every attribute key the text holds negated, then each of `block`'s text nodes formatted
 *  with its own marks. Yjs's formatText then deletes the redundant format items. Only format items change: no
 *  character is inserted or deleted, so identity is untouched. Only when a split exists (formatting a block that has
 *  none is left alone). */
function mergeSplitRuns(el: Y.XmlElement, block: PMNode): void {
  const yt = el.length === 1 ? el.get(0) : null;
  if (!(yt instanceof Y.XmlText)) return;
  const delta = yt.toDelta() as { insert: unknown; attributes?: Record<string, unknown> }[];
  let split = false;
  for (let i = 1; i < delta.length && !split; i++) split = sameValue(delta[i - 1]!.attributes ?? {}, delta[i]!.attributes ?? {});
  if (!split) return;
  const nulls: Record<string, null> = {};
  for (const d of delta) for (const k of Object.keys(d.attributes ?? {})) nulls[k] = null;
  const ops: { retain: number; attributes: Record<string, unknown> }[] = [];
  block.forEach((n) => void ops.push({ retain: n.text!.length, attributes: { ...nulls, ...attrsOf(n.marks) } }));
  yt.applyDelta(ops);
}

/** Writes a text-only batch to Yjs from its own steps, inside `ydoc.transact(…, ySyncPluginKey)` (so it joins the
 *  binding's open transaction). Classifies first and writes nothing on a refusal. Each touched textblock must hold, in
 *  Yjs, exactly the batch start's text (no child, or one XmlText); if every one does, the steps are written in order
 *  (`translated`; any run they left split at a redundant format boundary is then merged: mergeSplitRuns); if any does not, every touched textblock is rewritten with all-new items from `end` (`fresh`).
 *  PM and Yjs both count UTF-16 units. `mapping`: the binding's; read (every level of a touched path must map to
 *  `start`'s node there), and after a write brought to `end` below the top-level block (refreshBelowTop). Refused as
 *  `unexpected`, nothing written and the mapping untouched: a touched block Yjs does not hold as `start`'s, or one
 *  holding a non-text child in `start` or `end`. */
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
      const els = yElementsAt(frag, mapping, start, path);
      if (!els || !textOnly(nodeAt(start, path)) || !textOnly(nodeAt(end, path))) return 'unexpected';
      t = { path, els, el: els[els.length - 1]! };
      touched.set(key, t);
    }
    const ins: PMNode[] = [];
    step.slice.content.forEach((n) => void ins.push(n));
    writes.push({ t, off: $from.parentOffset, del: step.to - step.from, ins });
  }

  let held = true;
  for (const t of touched.values()) if (plainOf(t.el) !== nodeAt(start, t.path)!.textContent) held = false;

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
      for (const t of touched.values()) mergeSplitRuns(t.el, nodeAt(end, t.path)!);
      return;
    }
    for (const t of touched.values()) {
      if (t.el.length) {
        for (const c of t.el.toArray()) mapping.delete(c); // removed below: no entry left for them (as deleteMapping)
        t.el.delete(0, t.el.length);
      }
      const block = nodeAt(end, t.path)!; // its path checked above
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
  // Verified before any refresh: a refreshed entry makes y-tiptap's pass skip the block, so it must already be `end`'s.
  for (const t of touched.values()) if (!holdsBlock(t.el, nodeAt(end, t.path)!)) return 'unverified';
  for (const t of touched.values()) refreshBelowTop(mapping, t, end);
  return held ? 'translated' : 'fresh';
}

/* The install (plan Task 4). The flag, the batch of this editor's own steps since Yjs last held its page, and the wrap
   of the binding instance's _prosemirrorChanged. The anchor ride (revision/ride.ts) is installed after it, so it wraps
   the writer: the ride reads the anchors, calls the writer, which writes the steps and calls y-tiptap's own write, all
   in the plugin view's one doc.transact(…, ySyncPluginKey) (ySyncPlugin.ts:168-171), so the text, the ride's anchors
   and the undo capture travel as one transaction, one update, one stack item. */

/** The default: on since the gate (Task 7, 2026-12-14: every studio test file green with it on, but one red both ways). */
export const STEP_WRITER = true;
let override: boolean | null = null;

/** Whether the writer writes: the tests' override if set, else STEP_WRITER. Read per call. */
export function stepWriterOn(): boolean {
  return override ?? STEP_WRITER;
}

/** The tests' override (null: none). Returns the previous one, for the test to put back. */
export function setStepWriterForTests(on: boolean | null): boolean | null {
  const was = override;
  override = on;
  return was;
}

/** Each outcome of the wrap, counted; `repairs`: y-tiptap's own pass wrote something after a `translated` or `fresh`
 *  write (it should find nothing to write). An `unverified` followed by that pass's write is expected, not a repair. */
export type StepWriterStats = { translated: number; fresh: number; structural: number; unexpected: number; unverified: number; repairs: number };
export const stepWriterStats: StepWriterStats = { translated: 0, fresh: 0, structural: 0, unexpected: 0, unverified: 0, repairs: 0 };
export function resetStepWriterStats(): void {
  for (const k of Object.keys(stepWriterStats) as (keyof StepWriterStats)[]) stepWriterStats[k] = 0;
}

type Binding = {
  doc: Y.Doc;
  type: Y.XmlFragment;
  mapping: ProsemirrorMapping;
  prosemirrorView: EditorView | null;
  syncedDoc: PMNode | null;
  readonly projectionError: Error | null;
  _prosemirrorChanged: (doc: PMNode, plan?: unknown) => void;
};
type SyncState = { binding?: Binding; snapshot?: unknown; prevSnapshot?: unknown };

const batchKey = new PluginKey<StepBatch>('beukStepWriter');
/** Bindings the writer is installed on: other editors keep no batch. */
const installed = new WeakSet<object>();
/** Batches written (Yjs holds their end): the next local step starts a new batch. */
const consumed = new WeakSet<StepBatch>();

const syncOf = (state: EditorState): SyncState | undefined => ySyncPluginKey.getState(state) as SyncState | undefined;
const emptyBatch = (doc: PMNode): StepBatch => ({ start: doc, steps: [], docs: [], end: doc, broken: false });

/** This editor's own steps since Yjs last held its page (the same shape as the ride's anchorRidePlugin). Reset by any
 *  transaction from Yjs (isChangeOrigin: another tab, an undo, the first render), by the wrap once it has written them,
 *  and while the flag is off (nothing accumulates). A transaction that does not start where the batch ends breaks it:
 *  the wrap then writes nothing from it. */
export function stepWriterPlugin(): Plugin<StepBatch> {
  return new Plugin<StepBatch>({
    key: batchKey,
    state: {
      init: (_config, state) => emptyBatch(state.doc),
      apply(tr, prev, old, state) {
        const change = tr.getMeta(ySyncPluginKey) as { isChangeOrigin?: boolean } | undefined;
        if (change?.isChangeOrigin) return emptyBatch(state.doc);
        if (!stepWriterOn()) return prev.start === state.doc && !prev.steps.length ? prev : emptyBatch(state.doc);
        if (!tr.docChanged) return prev;
        // (the binding is one object for the editor's life; in the state being built its plugin's field is not set yet)
        const b = syncOf(old)?.binding;
        if (!b || !installed.has(b)) return prev;
        const base = consumed.has(prev) ? emptyBatch(old.doc) : prev;
        if (base.end !== tr.before) return base.broken ? base : { ...base, broken: true };
        return { start: base.start, steps: [...base.steps, ...tr.steps], docs: [...base.docs, ...tr.docs], end: tr.doc, broken: base.broken };
      },
    },
  });
}

/** What the open transaction has written so far: this client's next clock (an insert, a format, a new type each
 *  advance it) and the lengths its delete set covers (a deletion adds to it as it happens; merged only at the end). */
function writtenSoFar(ydoc: Y.Doc, ytr: Y.Transaction): string {
  let deleted = 0;
  ytr.deleteSet.clients.forEach((items) => {
    for (const it of items) deleted += it.len;
  });
  return `${Y.getState(ydoc.store, ydoc.clientID)}/${deleted}`;
}

/** Wrap `editor`'s binding's _prosemirrorChanged so that a text-only batch is written from its own steps before
 *  y-tiptap's own write runs (which should then find nothing to write). Returns the off: it restores y-tiptap's method
 *  if the writer is still the outermost wrapper, otherwise makes the wrapper a pass-through. */
export function installStepWriter(editor: Editor): () => void {
  const binding = syncOf(editor.state)?.binding;
  if (!binding) return () => undefined;
  const original = binding._prosemirrorChanged;
  let live = true;

  const write = function (this: unknown, doc: PMNode, plan: unknown = null) {
    const view = binding.prosemirrorView;
    const batch = view ? batchKey.getState(view.state) : undefined;
    const ytr = binding.doc._transaction;
    // Only the plugin view's write: inside its doc.transact(…, ySyncPluginKey) with the addToHistory meta set
    // (ySyncPlugin.ts:168-171). y-tiptap's re-render call after a snapshot restore (ySyncPlugin.ts:122) comes with no
    // transaction open, or inside the one the ride opens for it: no meta either way, and the writer stands aside.
    if (!live || !stepWriterOn() || !view || !batch || consumed.has(batch) || !batch.steps.length || !ytr || ytr.origin !== ySyncPluginKey || !ytr.meta.has('addToHistory')) {
      original.call(binding, doc, plan);
      return;
    }
    // joins the open transaction (Y.transact runs inside an open one): one origin, one meta, one update
    binding.doc.transact((t) => {
      const sync = syncOf(view.state);
      if (binding.projectionError !== null || sync?.snapshot != null || sync?.prevSnapshot != null) {
        original.call(binding, doc, plan); // it returns early itself (ProsemirrorBinding.ts:396-402)
        return;
      }
      const outcome: WriteOutcome = plan != null ? 'structural' : batch.end !== doc ? 'unexpected' : writeTextSteps(binding.doc, binding.type, binding.mapping, batch);
      stepWriterStats[outcome]++;
      const before = writtenSoFar(binding.doc, t);
      original.call(binding, doc, plan);
      if ((outcome === 'translated' || outcome === 'fresh') && writtenSoFar(binding.doc, t) !== before) stepWriterStats.repairs++;
      if (binding.syncedDoc === doc) consumed.add(batch);
    }, ySyncPluginKey);
  };

  binding._prosemirrorChanged = write;
  installed.add(binding);
  // what this editor did before the writer was on is written already: its steps start here
  const st = batchKey.getState(editor.state);
  if (st) consumed.add(st);
  return () => {
    live = false;
    installed.delete(binding);
    if (binding._prosemirrorChanged === write) binding._prosemirrorChanged = original;
  };
}
