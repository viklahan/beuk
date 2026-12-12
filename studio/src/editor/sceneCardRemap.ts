import type { Editor, EditorEvents } from '@tiptap/core';
import { ySyncPluginKey, yUndoPluginKey } from '@tiptap/y-tiptap';
import * as Y from 'yjs';
import { escKey, toText } from '@book/editor/index.js';
import { toBook } from './bridge';
import { closureIfLoaded, type SceneCard } from '../closure/index';

/* BEUK:scenecards — keep section.sceneCards aligned when scene breaks are
   typed or deleted inside the chapter editor, and restore exact pre-edit cards
   on editor Undo/Redo across the two Y.Docs (chapter body Y.Doc vs. spine
   section Y.Map). A card edited after the step keeps its edit: Undo/Redo then moves the cards with the text instead
   of putting back the step's snapshot. */

export type RemapFn = (oldText: string, newText: string, oldCards: unknown) => SceneCard[];

type CardPair = {
  before: SceneCard[] | undefined;
  after: SceneCard[] | undefined;
};

const SC_KEY = escKey('sceneCards');

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

function readCards(sectionMap: Y.Map<unknown>): SceneCard[] | undefined {
  if (!sectionMap.has(SC_KEY)) return undefined;
  const raw = sectionMap.get(SC_KEY);
  const plain = raw instanceof Y.AbstractType ? raw.toJSON() : raw;
  return Array.isArray(plain) && plain.length ? clone(plain as SceneCard[]) : undefined;
}

function writeCards(sectionMap: Y.Map<unknown>, next: SceneCard[] | undefined): void {
  const apply = () => {
    if (next && next.length) sectionMap.set(SC_KEY, clone(next));
    else if (sectionMap.has(SC_KEY)) sectionMap.delete(SC_KEY);
  };
  if (sectionMap.doc) sectionMap.doc.transact(apply);
  else apply();
}

function currentText(editor: Editor): string {
  return toText(toBook(editor.state.doc));
}

/** Attach live break-remap and paired Undo/Redo restoration to an open chapter editor.
 *  Returns a cleanup function for unmount. */
export function attachSceneCardRemap(
  editor: Editor,
  sectionMap: Y.Map<unknown> | null,
  remapOverride?: RemapFn,
): () => void {
  if (!sectionMap) return () => undefined;
  let lastText = currentText(editor);
  const pairMap = new WeakMap<object, CardPair>();
  const um = (yUndoPluginKey.getState(editor.state) as { undoManager?: Y.UndoManager } | undefined)?.undoManager ?? null;
  let lastAdded: { type: 'undo' | 'redo'; stackItem: object } | null = null;
  let pendingTransfer: { targetType: 'undo' | 'redo'; rec: CardPair } | null = null;
  /* the chapter's text just before an Undo/Redo changed it (its y-sync transaction runs before the stack item pops) */
  let poppedFrom: string | null = null;

  const onTransaction = ({ transaction }: EditorEvents['transaction']) => {
    if (!transaction.docChanged) return;
    const prevText = lastText;
    const nextText = currentText(editor);
    lastText = nextText;
    if (transaction.getMeta(ySyncPluginKey) !== undefined) {
      if (um && (um.undoing || um.redoing) && poppedFrom === null) poppedFrom = prevText;
      return;
    }
    if (um && (um.undoing || um.redoing)) return;

    lastAdded = null;
    pendingTransfer = null;

    const before = readCards(sectionMap);
    if (!before || !before.length) return;

    const remap = remapOverride ?? closureIfLoaded()?.api.remapSceneCards;
    if (!remap) return;

    const remapped = remap(prevText, nextText, before);
    const after = remapped.length ? remapped : undefined;
    if (same(before, after)) return;

    writeCards(sectionMap, after);

    if (um) {
      const top = um.undoStack[um.undoStack.length - 1];
      if (top) {
        const prevPair = pairMap.get(top);
        pairMap.set(top, { before: prevPair ? prevPair.before : before, after });
        um.stopCapturing();
      }
    }
  };

  const onAdded = (e: { stackItem: object; type: 'undo' | 'redo' }) => {
    if (pendingTransfer && pendingTransfer.targetType === e.type) {
      pairMap.set(e.stackItem, pendingTransfer.rec);
      pendingTransfer = null;
      lastAdded = null;
      return;
    }
    lastAdded = { type: e.type, stackItem: e.stackItem };
  };

  const onPopped = (e: { stackItem: object; type: 'undo' | 'redo' }) => {
    const rec = pairMap.get(e.stackItem);
    if (!rec) {
      lastAdded = null;
      return;
    }
    const oppType: 'undo' | 'redo' = e.type === 'undo' ? 'redo' : 'undo';
    const from = poppedFrom;
    poppedFrom = null;
    const now = readCards(sectionMap);
    const remap = remapOverride ?? closureIfLoaded()?.api.remapSceneCards;
    if (same(now, e.type === 'undo' ? rec.after : rec.before) || !remap || from === null) {
      // the cards are as this step left them: put back exactly what they were (a merge un-merges)
      writeCards(sectionMap, e.type === 'undo' ? rec.before : rec.after);
    } else if (now && now.length) {
      // a card was edited since: keep the edit, and move the cards with the text this Undo/Redo changed
      const moved = remap(from, currentText(editor), now);
      writeCards(sectionMap, moved.length ? moved : undefined);
    }
    if (lastAdded && lastAdded.type === oppType) {
      pairMap.set(lastAdded.stackItem, rec);
      lastAdded = null;
    } else {
      pendingTransfer = { targetType: oppType, rec };
    }
  };

  editor.on('transaction', onTransaction);
  if (um) {
    um.on('stack-item-added', onAdded as never);
    um.on('stack-item-popped', onPopped as never);
  }

  return () => {
    editor.off('transaction', onTransaction);
    if (um) {
      um.off('stack-item-added', onAdded as never);
      um.off('stack-item-popped', onPopped as never);
    }
  };
}
