import type { Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state';
import { Mapping, type MapResult } from '@tiptap/pm/transform';
import type { EditorView } from '@tiptap/pm/view';
import { ySyncPluginKey } from '@tiptap/y-tiptap';
import type * as Y from 'yjs';
import { anchorMap, encodeAnchors, resolveAnchors, writeAnchor, type AnchorEntry } from './anchors';
import { followByText, wholeBlocks } from './follow';
import type { YPlace } from './suggest';

/* BEUK:suggest — the writing tab rides the anchors with the text (design: docs/superpowers/specs/2026-12-11-suggest-
   anchors-ride-with-text-design.md, "The writing tab"). The y-tiptap binding writes a changed paragraph to Yjs by its
   own start/end text difference, so the Yjs items under a suggestion's anchors can end up under other, identical
   words (a sentence dragged past one that ends alike) or be deleted (a split, a tool's whole-paragraph replace). Only
   this editor's own step mapping knows where the words went. So the binding instance's _prosemirrorChanged is wrapped
   (on the instance, at runtime; y-tiptap 3.0.10 stays as it is): after the original has written the text, still inside
   its transaction (the plugin view's doc.transact(…, ySyncPluginKey)), every placed record's range is mapped through
   this tab's own steps since the last write, and its anchors are written again only where they now resolve elsewhere.
   The correction reaches every other tab in the same update as the text (test/revision-suggest-anchors.test.ts).

   - Placed, for now: the record's anchor entry in the body exists and is not detached (Task 4 gates on the spine's
     `place` and `rev`). `rev` is kept from the entry.
   - Each end is mapped with the same side as it is encoded, so typing beside a suggestion agrees with its anchors and
     writes nothing: `from` right-biased, `to` left-biased; a point right-biased, except one at a paragraph's or the
     chapter's end, anchored on the character before it (assoc < 0), which is left-biased (letters typed there land
     after it, as its anchor says). A RANGE starting at such an end maps its `from` right-biased all the same: letters
     typed exactly there are not its words, so the range is re-pointed in that same update (the accepted exception of
     the encoding, anchors.ts).
   - Words a transaction's steps deleted are detached, unless that transaction's steps were all whole-block replaces
     (applyTextEdit: a tool, the Find bar; the normalising of a block, appended to a keystroke elsewhere) and follow.ts
     `followByText` is certain where they stand after it. So the range is carried transaction by transaction.
   - Never during an IME composition: the mapping keeps accumulating, and the ranges are held as they stood before its
     first write; the first write after the composition settles them all.
   - Changes from Yjs (another tab, an undo, Find & Replace) reset the mapping and never write: the other tabs only read.
   Nothing here waits on a timer. */

/** One transaction's part of the mapping: its steps are `mapping.maps[from, to)`. */
type Seg = { before: PMNode; after: PMNode; from: number; to: number; whole: boolean };

type RideState = {
  /** This tab's own steps since Yjs last held the page (`start`). */
  mapping: Mapping;
  /** The page as Yjs holds it, where `mapping` starts. */
  start: PMNode;
  /** The transactions the steps came from, in order (`whole`: follow.ts wholeBlocks of that transaction). */
  segs: readonly Seg[];
};

type Binding = {
  doc: Y.Doc;
  type: Y.XmlFragment;
  mapping: YPlace['mapping'];
  prosemirrorView: EditorView | null;
  syncedDoc: PMNode | null;
  _prosemirrorChanged: (doc: PMNode, plan?: unknown) => void;
};

const rideKey = new PluginKey<RideState>('beukAnchorRide');
/** Bindings a ride is installed on: other editors keep no mapping. */
const ridden = new WeakSet<object>();
/** Ride states whose steps are written (the ride's own reset): the next local step starts a new mapping. */
const consumed = new WeakSet<RideState>();

const bindingOf = (state: EditorState): Binding | null => (ySyncPluginKey.getState(state) as { binding?: Binding } | undefined)?.binding ?? null;
const fresh = (start: PMNode): RideState => ({ mapping: new Mapping(), start, segs: [] });

/** The editor's own steps since Yjs last held its page. Reset by any transaction from Yjs (isChangeOrigin: another
 *  tab, an undo, a direct write, the first render) and by the ride once it has written them. */
export function anchorRidePlugin(): Plugin<RideState> {
  return new Plugin<RideState>({
    key: rideKey,
    state: {
      init: (_config, state) => fresh(state.doc),
      apply(tr, prev, old, state) {
        const change = tr.getMeta(ySyncPluginKey) as { isChangeOrigin?: boolean } | undefined;
        if (change?.isChangeOrigin) return fresh(state.doc);
        if (!tr.docChanged) return prev;
        // (the binding is one object for the editor's life; in the state being built its plugin's field is not set yet)
        const b = bindingOf(old);
        if (!b || !ridden.has(b)) return prev;
        const base = consumed.has(prev) ? fresh(old.doc) : prev;
        const from = base.mapping.maps.length;
        const mapping = new Mapping([...base.mapping.maps, ...tr.mapping.maps]);
        return { mapping, start: base.start, segs: [...base.segs, { before: tr.before, after: tr.doc, from, to: mapping.maps.length, whole: wholeBlocks(tr) }] };
      },
    },
  });
}

/** A placed record's range where the mapping starts, with its entry. */
type Held = { from: number; to: number; e: Extract<AnchorEntry, { from: unknown }> };

const placeOf = (b: Binding): YPlace => ({ ydoc: b.doc, fragment: b.type, mapping: b.mapping });
const assocOf = (rel: Record<string, unknown>): number => (typeof rel.assoc === 'number' ? rel.assoc : 0);

/** Wrap `editor`'s binding's _prosemirrorChanged so that each write of this editor's change re-points the anchors it
 *  moved, in the same transaction. The anchors are written into the binding's own doc (the chapter's body doc): the
 *  doc its write goes to, so both travel in one update. Returns the unwrap. */
export function installAnchorRide(editor: Editor): () => void {
  const binding = bindingOf(editor.state);
  if (!binding) return () => undefined;
  const body: Y.Doc = binding.doc;
  const original = binding._prosemirrorChanged;
  /** The ranges as they stood where the current mapping starts (kept across an IME composition's writes). */
  let held: { start: PMNode; ranges: Map<string, Held> } | null = null;

  const heldAt = (start: PMNode): Map<string, Held> => {
    // Yjs still holds `start` here: the binding has not written since the mapping started (or this is held)
    const place = placeOf(binding);
    const out = new Map<string, Held>();
    for (const [id, e] of anchorMap(body)) {
      if (!e || 'detached' in e) continue;
      const r = resolveAnchors(place, start, e);
      if (r) out.set(id, { ...r, e });
    }
    return out;
  };

  /** Where `h`'s words stand after the steps, carried transaction by transaction; null when a transaction deleted
   *  them and could not be followed. */
  const carry = (st: RideState, h: Held): { from: number; to: number } | null => {
    const point = h.from === h.to;
    const side = point && assocOf(h.e.from) < 0 ? -1 : 1;
    let r: { from: number; to: number } | null = { from: h.from, to: h.to };
    for (const s of st.segs) {
      const m = st.mapping.slice(s.from, s.to);
      const f: MapResult = m.mapResult(r.from, side);
      const t: MapResult = point ? f : m.mapResult(r.to, -1);
      const gone: boolean = point ? f.deletedAcross : f.deleted || t.deleted || f.pos > t.pos;
      r = !gone ? { from: f.pos, to: t.pos } : s.whole ? followByText(s.before, s.after, r.from, r.to) : null;
      if (!r) return null;
    }
    return r;
  };

  const reanchor = (st: RideState, ranges: Map<string, Held>, doc: PMNode) => {
    const place = placeOf(binding);
    for (const [id, h] of ranges) {
      const to = carry(st, h);
      if (!to) {
        writeAnchor(body, id, { detached: true, rev: h.e.rev });
        continue;
      }
      const now = resolveAnchors(place, doc, h.e);
      if (now && now.from === to.from && now.to === to.to) continue; // typing beside it: agreed, nothing written
      const enc = encodeAnchors(place, doc, to.from, to.to);
      writeAnchor(body, id, enc ? { ...enc, rev: h.e.rev } : { detached: true, rev: h.e.rev });
    }
  };

  const ride = function (this: unknown, doc: PMNode, plan?: unknown) {
    const view = binding.prosemirrorView;
    const st = view ? rideKey.getState(view.state) : undefined;
    if (!view || !st || consumed.has(st) || !st.mapping.maps.length) {
      held = null;
      original.call(binding, doc, plan);
      return;
    }
    // one transaction with the binding's own write: inside the plugin view's (it joins it), or its own otherwise
    body.transact(() => {
      if (!held || held.start !== st.start) held = { start: st.start, ranges: heldAt(st.start) };
      original.call(binding, doc, plan);
      // the binding wrote nothing (a snapshot shown, a projection error): Yjs still holds `start`
      if (binding.syncedDoc !== doc) return;
      if (view.composing) return;
      const ranges = held.ranges;
      held = null;
      consumed.add(st);
      if (ranges.size) reanchor(st, ranges, doc);
    }, ySyncPluginKey);
  };

  binding._prosemirrorChanged = ride;
  ridden.add(binding);
  // what this editor did before the ride was on is written already: its steps start here
  const st = rideKey.getState(editor.state);
  if (st) consumed.add(st);
  return () => {
    ridden.delete(binding);
    if (binding._prosemirrorChanged === ride) binding._prosemirrorChanged = original;
    held = null;
  };
}
