import type { Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state';
import { Mapping, type MapResult } from '@tiptap/pm/transform';
import type { EditorView } from '@tiptap/pm/view';
import { initProseMirrorDoc, ySyncPluginKey, yUndoPluginKey } from '@tiptap/y-tiptap';
import * as Y from 'yjs';
import { anchorMap, encodeAnchors, readAnchor, resolveAnchors, writeAnchor, type AnchorEntry } from './anchors';
import { undoRunsWrapped } from '../editor/positionMigrations';
import { followByText, wholeBlocks } from './follow';
import { editorialPluginKey } from './plugin';
import { plainBetween, type YPlace } from './suggest';

/* BEUK:suggest — the writing tab rides the anchors with the text (design: docs/superpowers/specs/2026-12-11-suggest-
   anchors-ride-with-text-design.md, "The writing tab"). The y-tiptap binding writes a changed paragraph to Yjs by its
   own start/end text difference, so the Yjs items under a suggestion's anchors can end up under other, identical
   words (a sentence dragged past one that ends alike) or be deleted (a split, a tool's whole-paragraph replace). Only
   this editor's own step mapping knows where the words went. So the binding instance's _prosemirrorChanged is wrapped
   (on the instance, at runtime; y-tiptap 3.0.10 stays as it is): after the original has written the text, still inside
   its transaction (the plugin view's doc.transact(…, ySyncPluginKey)), every placed record's range is mapped through
   this tab's own steps since the last write, and its anchors are written again only where they now resolve elsewhere.
   The correction reaches every other tab in the same update as the text (test/revision-suggest-anchors.test.ts).

   - Placed, for now: every anchor entry in the body that exists and is not detached, its record in this tab's spine
     or not (Task 4 gates on the spine's `place` and `rev`). `rev` is kept from the entry.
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
   - Undo and redo (design "Undo and redo [call]"; Task 5). An undo deletes the items a change wrote, the ones the ride
     re-pointed the anchors onto, and brings back the old words as NEW items (Yjs `redone`: set in this tab only, never
     encoded, P4). So each undo stack item of this editor carries, under the meta key UNDO_META, the anchor entries as
     they were before its change (the first value seen per id: a merged item keeps the earliest). When it is popped,
     this tab resolves those entries (absOf follows `redone`), and only where they hold exactly the suggestion's own
     words (its spine record's `deleted`, the same `rev`) writes them again on the items now there (encodeAnchors),
     INSIDE the undo's own transaction, so every other tab gets them in the undo's own update (watchUndo). Not in the
     update after it, as the design's P5 allowed: in that window the anchors can name items that survived the undo
     under other, identical words (a drag's redo: the binding had kept the paragraph's common end, "she said.", for the
     line dragged over it), and another tab drew the suggestion there for one message
     (test/revision-suggest-anchors.test.ts, Task 5's two-tab undo.drag, observed before the write moved inside). The
     opposite step (the redo item an undo adds, the undo item a redo adds) is given the entries as they stood before
     the pop, so redo, and undo again, come back the same way. A stored detached entry is written back detached, its
     record here or not; a stored placed entry whose record is not here (Rejected: the entry outlives it) is written
     again only where both its anchors' characters are ones the pop brought back (`redone`), otherwise detached.
   Nothing here waits on a timer. */

/** The undo stack item's meta key: Map<record id, the anchor entry before the item's change (null: none)>. */
export const UNDO_META = 'beukSuggestAnchors';
type Before = Map<string, AnchorEntry | null>;
type StackItem = { meta: Map<unknown, unknown> };
type StackEvent = { stackItem: StackItem; type: 'undo' | 'redo' };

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
  /** The caret the binding restores when it renders a change from Yjs (y-tiptap: set on beforeAllTransactions, null
   *  after all; an undo's 'stack-item-popped' sets it to the item's saved caret). */
  beforeTransactionSelection: unknown;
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

let rideWarned = false;
/** The ride could not read or re-point the anchors: said once per page (the binding writes the text regardless). */
function rideFailed(err: unknown): void {
  if (rideWarned) return;
  rideWarned = true;
  console.warn('suggest anchors: the ride skipped re-pointing after an error; the text was written as without it', err);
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
    // Yjs still holds `start` here: the binding has not written since the mapping started (or this is held). Every
    // entry of the anchor map is ridden, its record in this tab's spine or not: an entry can outlive its record (Reject,
    // then the toast's Undo puts the record back) or precede it (the body's message before the spine's), and one left
    // behind would read other words when its record comes (Task 7 fix round 1). The walk is on model-door's G2 list
    const place = placeOf(binding);
    const out = new Map<string, Held>();
    const map = anchorMap(body);
    map.forEach((e, id) => {
      if (!e || 'detached' in e) return;
      const r = resolveAnchors(place, start, e);
      if (r) out.set(id, { ...r, e });
    });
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
      // fail safe: nothing the ride reads (an entry of the anchor map it cannot read) may stop the binding's write
      if (!held || held.start !== st.start) {
        let ranges: Map<string, Held>;
        try {
          ranges = heldAt(st.start);
        } catch (err) {
          rideFailed(err);
          ranges = new Map();
        }
        held = { start: st.start, ranges };
      }
      original.call(binding, doc, plan);
      // the binding wrote nothing (a snapshot shown, a projection error): Yjs still holds `start`
      if (binding.syncedDoc !== doc) return;
      if (view.composing) return;
      const ranges = held.ranges;
      held = null;
      consumed.add(st);
      if (ranges.size) {
        try {
          reanchor(st, ranges, doc);
        } catch (err) {
          rideFailed(err); // the text is written; an anchor left where it was is shown as detached, never moved
        }
      }
    }, ySyncPluginKey);
  };

  binding._prosemirrorChanged = ride;
  ridden.add(binding);
  // what this editor did before the ride was on is written already: its steps start here
  const st = rideKey.getState(editor.state);
  if (st) consumed.add(st);
  const offUndo = watchUndo(editor, binding);
  return () => {
    ridden.delete(binding);
    if (binding._prosemirrorChanged === ride) binding._prosemirrorChanged = original;
    held = null;
    offUndo();
  };
}

const metaOf = (item: StackItem): Before => {
  let m = item.meta.get(UNDO_META) as Before | undefined;
  if (!m) item.meta.set(UNDO_META, (m = new Map()));
  return m;
};
/** Add `entries` to `item`'s, an id already there keeping its earlier value. */
const keepFirst = (item: StackItem, entries: Before) => {
  const m = metaOf(item);
  for (const [id, e] of entries) if (!m.has(id)) m.set(id, e);
};

/** Undo and redo put the anchors back on the words they bring back (the header, "Undo and redo"), in the undo's own
 *  transaction. The manager's undo and redo are wrapped on the instance (over wrapUndoInTransaction's, as y-tiptap's
 *  restorePositionHistory wraps them): when a stack item carries entries, the undo runs inside one transaction of the
 *  body (origin the manager, its undoing / redoing flag held to the end, so the item it adds is the opposite one), and
 *  once it has run the entries are resolved and written in that same transaction, so they reach every other tab in the
 *  undo's own update. The page does not show the undo yet there (the binding renders in the transaction's observers),
 *  so the chapter is read from Yjs as it stands (y-tiptap initProseMirrorDoc, with its own map from Yjs to positions).
 *  Without entries, the call is left as it was. What each item carries is read from the anchor map's own observer and
 *  the manager's events (the doc itself is not watched by hand): yjs 13.6.33 calls a transaction's observers, then its
 *  afterTransaction, where the manager adds (or, merged, updates) the item. Returns the off. */
function watchUndo(editor: Editor, binding: Binding): () => void {
  const um = (yUndoPluginKey.getState(editor.state) as { undoManager?: Y.UndoManager } | undefined)?.undoManager;
  const body: Y.Doc = binding.doc;
  if (!um || um.doc !== body) return () => undefined;
  const map = anchorMap(body);
  /** Per transaction (its changedParentTypes: one object per transaction, handed on in the stack item's event), the
   *  anchor entries it changed, as they were before it. */
  const beforeOf = new WeakMap<object, Before>();
  const onMap = (ev: Y.YMapEvent<AnchorEntry>) => {
    const key = ev.transaction.changedParentTypes;
    const b: Before = beforeOf.get(key) ?? new Map();
    for (const [id, ch] of ev.changes.keys) if (!b.has(id)) b.set(id, (ch.oldValue as AnchorEntry | undefined) ?? null);
    beforeOf.set(key, b);
  };
  /** During a wrapped undo (redo): the popped item's entries as they stood before it, for the opposite item. */
  let popped: Before | null = null;
  const onAdded = (e: StackEvent & { changedParentTypes: object }) => {
    const b = beforeOf.get(e.changedParentTypes);
    if (b) keepFirst(e.stackItem, b);
    if (popped && (um.undoing || um.redoing)) keepFirst(e.stackItem, popped);
    popped = null;
  };

  /** Write again, inside the open transaction, the entries `item` carries that hold their suggestion's own words.
   *  `prior`: the entries as they stood before the pop (before any other listener of the pop wrote: Accept's Undo puts
   *  back its own), what the opposite step brings back. */
  const repoint = (item: StackItem, prior: ReadonlyMap<string, AnchorEntry>) => {
    const before = item.meta.get(UNDO_META) as Before | undefined;
    if (!before?.size) return;
    popped = new Map([...before.keys()].map((id) => [id, prior.get(id) ?? null]));
    const view = binding.prosemirrorView;
    const store = view ? editorialPluginKey.getState(view.state)?.store : null;
    if (!view || !store) return;
    let doc: PMNode;
    let place: YPlace;
    try {
      const init = initProseMirrorDoc(binding.type, view.state.schema);
      doc = init.doc;
      place = { ydoc: body, fragment: binding.type, mapping: init.mapping as YPlace['mapping'] };
    } catch {
      return; // the chapter cannot be read here: the anchors stay as they are (unplaced where they name deleted words)
    }
    const recs = new Map(store.read().map((r) => [r.id, r]));
    /** The anchor's character is one this pop brought back: deleted, its `redone` set (this tab only). */
    const restored = (rel: Record<string, unknown>): boolean => {
      try {
        const rp = Y.createRelativePositionFromJSON(rel);
        const yid = rp.item ?? rp.type;
        if (!yid || yid.clock >= Y.getState(body.store, yid.client)) return false;
        const it = Y.getItem(body.store, yid);
        return it instanceof Y.Item && it.deleted && it.redone !== null;
      } catch {
        return false;
      }
    };
    for (const [id, was] of before) {
      if (!was) continue;
      const r = recs.get(id);
      if (r && r.rev !== was.rev) continue; // its record at another version: not this step's entry
      const now = readAnchor(body, id);
      const detach = () => {
        if (now && !('detached' in now)) writeAnchor(body, id, { detached: true, rev: was.rev });
      };
      if ('detached' in was) {
        // detached before the step this pop brings back (a redo of a drag of the suggestion's own line: its words moved,
        // the binding's kept items now read another line's identical words): detached again, never left placed there.
        // With or without its record: an entry outlives its record (Reject), and the record coming back (the toast's
        // Undo, the same rev) would pass the words check on those identical words (final review I1)
        detach();
        continue;
      }
      const at = resolveAnchors(place, doc, was);
      if (r) {
        if (r.detached === true || typeof r.deleted !== 'string') continue;
        // only on its own words, exactly: never a guess (absOf follows `redone` to the words the undo brought back)
        if (!at || plainBetween(doc, at.from, at.to) !== r.deleted) continue;
        const enc = encodeAnchors(place, doc, at.from, at.to);
        if (enc) writeAnchor(body, id, { ...enc, rev: was.rev }); // only what differs; joins the undo's transaction
        continue;
      }
      // no record here (Rejected, or its spine message not arrived): no words to check against. Re-encoded only where
      // both anchors' characters are ones this pop brought back (`redone`: the suggestion's own characters, put back
      // where they stood); on characters the binding kept (they may now read another line's identical words), or
      // unresolved, it is written detached. Never a guess: a loss, never a misplacement
      const enc = at && restored(was.from) && restored(was.to) ? encodeAnchors(place, doc, at.from, at.to) : null;
      if (enc) writeAnchor(body, id, { ...enc, rev: was.rev });
      else detach();
    }
  };

  const unwrap: (() => void)[] = [];
  for (const [action, flag, stack] of [
    ['undo', 'undoing', () => um.undoStack],
    ['redo', 'redoing', () => um.redoStack],
  ] as const) {
    const inner = um[action];
    const wrapped = (): ReturnType<typeof inner> => {
      // the item popped is the top one that still changes something (yjs popStackItem): any of them may be it. The
      // ids the items carry (their own meta, plain values), each entry read as it stands before the pop (one get per
      // id: never a walk of the anchor map)
      const ids = new Set<string>();
      for (const it of stack()) for (const id of (it.meta.get(UNDO_META) as Before | undefined)?.keys() ?? []) ids.add(id);
      if (!ids.size) return inner.call(um);
      let result: ReturnType<typeof inner> = null;
      const prior = new Map<string, AnchorEntry>();
      for (const id of ids) {
        const e = readAnchor(body, id);
        if (e) prior.set(id, e);
      }
      // the caret as the call would place it without this wrapper: a bare undo (wrapUndoInTransaction not wrapping)
      // renders with the caret the binding took when the transaction began, and its pop's saved caret is handed to
      // the binding only afterwards (y-tiptap's popped listener runs after the render there), where it stays for the
      // next change from Yjs. Inside this transaction the pop comes before the render: both are put back as they would be
      const bare = !undoRunsWrapped(um);
      let saved: unknown = null;
      try {
        body.transact(() => {
          const atStart = binding.beforeTransactionSelection;
          result = inner.call(um);
          um[flag] = true; // (an inner wrapper's finally has cleared it: the item this transaction adds is the opposite)
          if (bare) {
            saved = binding.beforeTransactionSelection;
            binding.beforeTransactionSelection = atStart;
          }
          if (result) repoint(result as unknown as StackItem, prior);
        }, um);
      } finally {
        um[flag] = false;
        popped = null;
      }
      if (bare && result) binding.beforeTransactionSelection = saved;
      return result;
    };
    um[action] = wrapped;
    unwrap.push(() => {
      if (um[action] === wrapped) um[action] = inner;
    });
  }
  map.observe(onMap);
  um.on('stack-item-added', onAdded);
  um.on('stack-item-updated', onAdded);
  return () => {
    map.unobserve(onMap);
    um.off('stack-item-added', onAdded);
    um.off('stack-item-updated', onAdded);
    for (const f of unwrap.splice(0)) f();
  };
}
