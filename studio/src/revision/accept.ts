import type { Editor } from '@tiptap/core';
import type { EditorState } from '@tiptap/pm/state';
import { ySyncPluginKey } from '@tiptap/y-tiptap';
import type * as Y from 'yjs';
import { isAgoraEditorReadOnly } from '../agora/state';
import { undoManager } from '../editor/insert';
import { readAnchor, writeAnchor, type AnchorEntry } from './anchors';
import { REVISION_PASS_META, readRawRevisions, restoreRevisions, takeRevisions, writeRawRevisions } from './model';
import { placedEdit, resolveRecords, restyled } from './record';
import { applyEdits, type Edit, type YPlace } from './suggest';

/* BEUK:suggest — Accept and its Undo (design: "Accept"; anchors ride with the text, "Draw and Accept"). Accept places
   each suggestion only through its anchors and its own words (anchors.ts placedRange: its entry here with the record's
   `rev`, resolving, the text between them exactly its deleted words; a record flagged for its first placing is first
   placed once, by the unique rule: record.ts resolveRecords), then dispatches ONE real ProseMirror transaction that replaces
   each range with its slice, in document order, each mapped through the ones before (applyEdits): exactly the change
   the writer would have made in Write mode. The transaction goes into the editor's undo as its own step
   (stopCapturing either side), and the records it took are hung on that step: undoing it puts the words back (Yjs)
   and the suggestions back (restoreRevisions), with their anchor entries as they were before the Accept (the writing
   tab's ride detached the replaced words' entries in the Accept's own update); redoing takes them again. A suggestion
   that cannot be placed is never applied, the others are. */

type Rec = Record<string, unknown>;
type Gone = { r: Rec; i: number; prev: string | null }[];

/** The body fragment's place for relative positions: the editor's Yjs binding. Null without one. */
export function yPlaceOf(state: EditorState): YPlace | null {
  const b = (ySyncPluginKey.getState(state) as { binding?: { doc: Y.Doc; type: Y.XmlFragment; mapping: YPlace['mapping'] } } | undefined)?.binding;
  return b ? { ydoc: b.doc, fragment: b.type, mapping: b.mapping } : null;
}

/* ---- the undo step's own record of what Accept took ---- */

const META = 'beukRevisionStep';
type StepMeta = { undo: () => void; redo: () => void };
type StackItem = { meta: Map<unknown, unknown> };
type UM = {
  /** `changedParentTypes`: the transaction's own map, one per transaction (Yjs 13.6.33): an added and a popped event
   *  of one pop carry the same one, in both orders (a bare pop: the pop's transaction; a wrapped one: the outer one). */
  on: (ev: string, fn: (e: { stackItem: StackItem; type: 'undo' | 'redo'; changedParentTypes: object }) => void) => void;
  undoStack: StackItem[];
  redoStack: StackItem[];
  undoing: boolean;
  redoing: boolean;
  stopCapturing: () => void;
};
const hooked = new WeakSet<object>();
let pending: StepMeta | null = null;

function hook(um: UM): void {
  if (hooked.has(um)) return;
  hooked.add(um);
  /** The reverse step an undo (redo) added, when Yjs added it before the pop (a bare undo). */
  let added: { stackItem: StackItem; type: 'undo' | 'redo'; tr: object } | null = null;
  /** A pop whose reverse step is not added yet (an undo run inside an outer transaction: wrapUndoInTransaction, or
   *  the anchor ride's undo of a step carrying suggestions' anchors, ride.ts): the record goes on it when it is. */
  let carry: { m: StepMeta; type: 'undo' | 'redo'; tr: object } | null = null;
  // Each is taken only by the other event of its own pop (`tr`, the same transaction): a wrapped pop's reverse step is
  // added after its popped event, and nothing clears `added` then; the next pop must not take that stale step.
  um.on('stack-item-added', (e) => {
    if (pending && e.type === 'undo') {
      e.stackItem.meta.set(META, pending);
      pending = null;
    }
    const popping = um.undoing || um.redoing;
    if (popping && carry && carry.type === e.type && carry.tr === e.changedParentTypes) e.stackItem.meta.set(META, carry.m);
    carry = null;
    added = popping ? { stackItem: e.stackItem, type: e.type, tr: e.changedParentTypes } : null;
  });
  um.on('stack-item-popped', (e) => {
    const a = added;
    added = null;
    const m = e.stackItem.meta.get(META) as StepMeta | undefined;
    if (!m) return;
    if (e.type === 'undo') m.undo();
    else m.redo();
    // the step on the other stack is this one's reverse: it carries the record on (added before this event on a bare
    // undo; after it, once the outer transaction ends, on a wrapped one)
    const type = e.type === 'undo' ? 'redo' : 'undo';
    if (a && a.type === type && a.tr === e.changedParentTypes) a.stackItem.meta.set(META, m);
    else carry = { m, type, tr: e.changedParentTypes };
  });
}

/** Whether the editor's next undo (or redo) is a revision step (an Accept): Suggest mode lets that one through. */
export function revisionStepNext(editor: { state: EditorState } | null, which: 'undo' | 'redo'): boolean {
  if (!editor) return false;
  const um = undoManager(editor as Editor) as unknown as UM | undefined;
  if (!um) return false;
  const st = which === 'undo' ? um.undoStack : um.redoStack;
  return !!st[st.length - 1]?.meta.has(META);
}

/* ---- Accept ---- */

/** `detached`: marked detached (its anchor entry, or an older spine record). `unplaced` (present only when some are):
 *  placed nowhere now and not marked detached (its anchors or the record not all here, its words not the ones its
 *  anchors hold). Neither is ever applied; the writer is told both as detached (RevisionBar acceptedToast). */
export type AcceptResult = { accepted: number; detached: number; unplaced?: number };

/** Accept the suggestions `ids` (null: every one the section holds), in one transaction and one undo step. */
export function acceptSuggestions(editor: Editor, ydoc: Y.Doc, sectionMap: Y.Map<unknown>, ids: readonly string[] | null): AcceptResult {
  if (editor.isDestroyed) return { accepted: 0, detached: 0 };
  if (isAgoraEditorReadOnly()) return { accepted: 0, detached: 0 }; // a circle's reader: the server refuses the write, this copy would part from the book
  const state = editor.state;
  const place = yPlaceOf(state);
  if (!place) return { accepted: 0, detached: 0 };
  const want = ids ? new Set(ids) : null;
  // a record flagged for its first placing (and not placed yet: the editor places it on its next turn) is placed now,
  // the same way and once (record.ts resolveRecords): Accept never searches on its own
  resolveRecords(state.doc, state.schema, place, { author: '', read: () => readRawRevisions(sectionMap), write: (fn) => writeRawRevisions(ydoc, sectionMap, fn) }, want);
  const recs = readRawRevisions(sectionMap).filter((r) => typeof r.id === 'string' && (!want || want.has(r.id)));
  const edits: (Edit & { id: string })[] = [];
  let detached = 0;
  let unplaced = 0;
  for (const r of recs) {
    const p = placedEdit(state.doc, state.schema, place, r);
    if (!p) {
      const e = readAnchor(place.ydoc, String(r.id));
      if (r.detached === true || (e && 'detached' in e)) detached++;
      else unplaced++;
      continue;
    }
    // the words as typing them there now would give them (re-check 7, M1: marks the replaced words gained or lost)
    edits.push({ from: p.from, to: p.to, slice: restyled(state.doc, p.from, p.to, p.slice, r), id: String(r.id) });
  }
  const waits = unplaced ? { unplaced } : {};
  if (!edits.length) return { accepted: 0, detached, ...waits };
  const tr = state.tr;
  const done = applyEdits(tr, edits);
  if (!done.length) return { accepted: 0, detached: detached + edits.length, ...waits };
  const taken = new Set(done.map((i) => edits[i]!.id));
  tr.setMeta(REVISION_PASS_META, true).scrollIntoView();
  const um = undoManager(editor) as unknown as UM | undefined;
  let gone: Gone = [];
  // the taken records' anchor entries as they stand before the Accept (the ride detaches replaced words' entries in the
  // Accept's own update; Undo puts them back with the records: this tab resolves them through Yjs's `redone`)
  const body = place.ydoc;
  const entries = new Map<string, AnchorEntry>();
  for (const id of taken) {
    const e = readAnchor(body, id);
    if (e) entries.set(id, e);
  }
  const step: StepMeta = {
    undo: () => {
      body.transact(() => {
        for (const [id, e] of entries) writeAnchor(body, id, e);
      });
      restoreRevisions(ydoc, sectionMap, gone);
    },
    redo: () => {
      gone = takeRevisions(ydoc, sectionMap, taken);
    },
  };
  if (um) {
    hook(um);
    um.stopCapturing();
    pending = step;
  }
  editor.view.dispatch(tr);
  pending = null;
  um?.stopCapturing();
  if (editor.state.doc === state.doc) return { accepted: 0, detached: detached + edits.length, ...waits }; // refused (never expected)
  gone = takeRevisions(ydoc, sectionMap, taken);
  return { accepted: taken.size, detached: detached + (edits.length - taken.size), ...waits };
}

/** Where a suggestion is in the open chapter now (null: not placed), as Accept places it. */
export function placeInEditor(editor: Editor | null, r: Rec): { from: number; to: number } | null {
  if (!editor || editor.isDestroyed) return null;
  const place = yPlaceOf(editor.state);
  if (!place) return null;
  const p = placedEdit(editor.state.doc, editor.state.schema, place, r);
  return p ? { from: p.from, to: p.to } : null;
}
