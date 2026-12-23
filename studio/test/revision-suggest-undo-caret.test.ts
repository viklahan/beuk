import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { yUndoPluginKey } from '@tiptap/y-tiptap';
import { placedSuggestions } from '../src/revision/plugin';
import { stubLayout } from './caret-pair';
import { cleanupChapters, mountChapter, posOf, tick, type } from './suggest-harness';

/* BEUK:suggest — undo and redo leave the caret in the same place whether or not the chapter holds a suggestion. The
   suggestions are drawn again after each undo, in a transaction of their own, and that used to make y-tiptap forget
   the caret it had kept for the redo. The chapter without a suggestion is the reference: its text is the same, since a
   suggestion is not in the text. */

beforeAll(() => stubLayout());
afterEach(cleanupChapters);

const TEXT = 'Opening words of the chapter.\n\nAlpha dog, she said. Bravo cat, she said. Charlie, she said.\n\nClosing words.';
const sel = (ed: Editor, from: number, to = from) => ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, from, to)));

const EDITS: Record<string, (ed: Editor) => Promise<void> | void> = {
  'a sentence dragged past the suggested one': (ed) => {
    const a = posOf(ed, 'Bravo');
    const b = posOf(ed, 'Charlie');
    const slice = ed.state.doc.slice(a, b);
    sel(ed, a, b);
    const tr = ed.state.tr.deleteSelection();
    const d = tr.mapping.map(posOf(ed, 'Alpha'));
    tr.replaceRange(d, d, slice);
    ed.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, d, d + (b - a))));
  },
  'words typed': (ed) => type(ed, 'abc'),
  'a paragraph split': (ed) => void ed.commands.splitBlock(),
};

async function carets(edit: (ed: Editor) => Promise<void> | void, suggested: boolean): Promise<string[]> {
  const ch = mountChapter(TEXT);
  const { ed } = ch;
  await tick();
  if (suggested) {
    ch.setMode('suggest');
    const said = posOf(ed, 'Alpha') + 'Alpha dog, she '.length;
    sel(ed, said, said + 4);
    await type(ed, 'XX');
    ch.setMode('write');
    await tick();
    expect(placedSuggestions(ed.state).size).toBe(1);
  }
  sel(ed, posOf(ed, 'Closing') + 3);
  (yUndoPluginKey.getState(ed.state) as { undoManager: { stopCapturing: () => void } }).undoManager.stopCapturing();
  await edit(ed);
  await tick();
  sel(ed, posOf(ed, 'Opening') + 2); // the writer has moved on before undoing
  const out: string[] = [];
  for (const step of ['undo', 'redo', 'undo', 'redo'] as const) {
    ed.commands[step]();
    await tick();
    out.push(`${step} ${ed.state.selection.from}-${ed.state.selection.to}`);
  }
  if (suggested) expect(placedSuggestions(ed.state).size, 'still drawn after the redo').toBe(1);
  return out;
}

describe('the caret after undo and redo in a chapter that holds a suggestion', () => {
  for (const [name, edit] of Object.entries(EDITS))
    it(`${name}: where it lands without one`, async () => {
      const plain = await carets(edit, false);
      expect(await carets(edit, true)).toEqual(plain);
    });

  it('the caret moved by the writer between the undo and the redo: also as without one', async () => {
    const at = async (suggested: boolean) => {
      const ch = mountChapter(TEXT);
      if (suggested) {
        ch.setMode('suggest');
        const said = posOf(ch.ed, 'Alpha') + 'Alpha dog, she '.length;
        sel(ch.ed, said, said + 4);
        await type(ch.ed, 'XX');
        ch.setMode('write');
        await tick();
      }
      sel(ch.ed, posOf(ch.ed, 'Closing') + 3);
      (yUndoPluginKey.getState(ch.ed.state) as { undoManager: { stopCapturing: () => void } }).undoManager.stopCapturing();
      await type(ch.ed, 'abc');
      ch.ed.commands.undo();
      await tick();
      sel(ch.ed, posOf(ch.ed, 'Bravo') + 2);
      await tick();
      ch.ed.commands.redo();
      await tick();
      return ch.ed.state.selection.from;
    };
    expect(await at(true)).toBe(await at(false));
  });
});
