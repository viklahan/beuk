import type { Editor } from '@tiptap/core';
import type { EditorState } from '@tiptap/pm/state';
import { ySyncPluginKey } from '@tiptap/y-tiptap';
import type * as Y from 'yjs';
import { undoManager } from '../editor/insert';
import { REVISION_PASS_META, readRawRevisions, restoreRevisions, takeRevisions, writeRawRevisions } from './model';
import { placedEdit, resolveRecords, restyled } from './record';
// (plugin.ts imports this module too: these two are read only when Accept runs, never while the modules load)
import { cutSuggestions, followedSuggestions, lostSuggestions } from './plugin';
import { applyEdits, plainIndex, type Edit, type PlainIndex, type YPlace } from './suggest';

/* BEUK:suggest — Accept and its Undo (design: "Accept"). Accept places each suggestion by its relative positions,
   checked holding exactly its deleted words (one that lost them is first decided once, re-anchored or detached:
   record.ts resolveRecords; re-check 8: and standing in their whole stored context, any context this tab owes written
   first), then dispatches ONE real ProseMirror transaction that replaces
   each range with its slice, in document order, each mapped through the ones before (applyEdits): exactly the change
   the writer would have made in Write mode. The transaction goes into the editor's undo as its own step
   (stopCapturing either side), and the records it took are hung on that step: undoing it puts the words back (Yjs)
   and the suggestions back (restoreRevisions); redoing takes them again. A suggestion that cannot be placed is
   detached: it is never applied, the others are. */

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
  on: (ev: string, fn: (e: { stackItem: StackItem; type: 'undo' | 'redo' }) => void) => void;
  undoStack: StackItem[];
  redoStack: StackItem[];
  stopCapturing: () => void;
};
const hooked = new WeakSet<object>();
let pending: StepMeta | null = null;

function hook(um: UM): void {
  if (hooked.has(um)) return;
  hooked.add(um);
  um.on('stack-item-added', (e) => {
    if (pending && e.type === 'undo') {
      e.stackItem.meta.set(META, pending);
      pending = null;
    }
  });
  um.on('stack-item-popped', (e) => {
    const m = e.stackItem.meta.get(META) as StepMeta | undefined;
    if (!m) return;
    if (e.type === 'undo') m.undo();
    else m.redo();
    // the step now on the other stack is this one's reverse (Yjs added it before this event): it carries the record on
    const other = e.type === 'undo' ? um.redoStack : um.undoStack;
    other[other.length - 1]?.meta.set(META, m);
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

/** `pending` (re-check 8; present only when some are): placed nowhere now and not detached, waiting for their words
 *  (their context not arrived from the tab that changed the text around them). Never applied. */
export type AcceptResult = { accepted: number; detached: number; pending?: number };

/** Accept the suggestions `ids` (null: every one the section holds), in one transaction and one undo step. */
export function acceptSuggestions(editor: Editor, ydoc: Y.Doc, sectionMap: Y.Map<unknown>, ids: readonly string[] | null): AcceptResult {
  if (editor.isDestroyed) return { accepted: 0, detached: 0 };
  const state = editor.state;
  const place = yPlaceOf(state);
  if (!place) return { accepted: 0, detached: 0 };
  const want = ids ? new Set(ids) : null;
  // a record that lost its positions and has not been decided yet (the editor decides on its next turn) is decided
  // now, the same way and once (record.ts resolveRecords): Accept never searches on its own
  // (a loss another tab made is left to that tab: decide only the ones an edit here touched; positions never held
  // here are always decided; words no edit here touched follow this editor's mapping)
  const lost = lostSuggestions(state);
  resolveRecords(state.doc, state.schema, place, { author: '', read: () => readRawRevisions(sectionMap), write: (fn) => writeRawRevisions(ydoc, sectionMap, fn) }, want, {
    hints: followedSuggestions(state),
    decide: (id) => lost.has(id),
    cut: cutSuggestions(state),
  });
  const recs = readRawRevisions(sectionMap).filter((r) => typeof r.id === 'string' && (!want || want.has(r.id)));
  let index: PlainIndex | null = null;
  const idx = () => (index ??= plainIndex(state.doc));
  const edits: (Edit & { id: string })[] = [];
  let detached = 0;
  let waiting = 0;
  for (const r of recs) {
    const p = placedEdit(state.doc, state.schema, place, r, idx);
    if (!p) {
      if (r.detached === true) detached++;
      else waiting++;
      continue;
    }
    // the words as typing them there now would give them (re-check 7, M1: marks the replaced words gained or lost)
    edits.push({ from: p.from, to: p.to, slice: restyled(state.doc, p.from, p.to, p.slice, r), id: String(r.id) });
  }
  const waits = waiting ? { pending: waiting } : {};
  if (!edits.length) return { accepted: 0, detached, ...waits };
  const tr = state.tr;
  const done = applyEdits(tr, edits);
  if (!done.length) return { accepted: 0, detached: detached + edits.length, ...waits };
  const taken = new Set(done.map((i) => edits[i]!.id));
  tr.setMeta(REVISION_PASS_META, true).scrollIntoView();
  const um = undoManager(editor) as unknown as UM | undefined;
  let gone: Gone = [];
  const step: StepMeta = {
    undo: () => {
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

/** Where a suggestion is in the open chapter now (null: detached), for the interface (order, jump). */
export function placeInEditor(editor: Editor | null, r: Rec, index?: () => PlainIndex): { from: number; to: number } | null {
  if (!editor || editor.isDestroyed) return null;
  const place = yPlaceOf(editor.state);
  if (!place) return null;
  const p = placedEdit(editor.state.doc, editor.state.schema, place, r, index);
  return p ? { from: p.from, to: p.to } : null;
}
