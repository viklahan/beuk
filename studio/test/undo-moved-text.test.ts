import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as Y from 'yjs';
import { Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { yUndoPluginKey } from '@tiptap/y-tiptap';
import { prosemirrorToYXmlFragment as ypPmToFrag } from 'y-prosemirror';
import { toDoc } from '@book/editor/index.js';
import { createChapterEditor } from '../src/editor/createEditor';

/* Undo could save garbled words (live bug, 2026-12-11; LEAD 1). Observed in a real browser on main a56cef59, and
   still so after a reload: from "We road at." / "Smiled road was grey.", drag "led road was" before "miled", pause,
   Backspace at the start of paragraph 2 (the join), Ctrl+Z, select "d road " and type "m", Ctrl+Z twice →
   "Smiled road wasd road wasmi grey.". The cause is yjs 13.6.33's UndoManager (yjs#810's bug F); Beuk ships yjs with
   #810 (vendor/yjs). Here the same steps run through the chapter editor (createChapterEditor, as the studio mounts
   it): the drop is ProseMirror's own drop transaction (prosemirror-view's drop handler: delete the dragged range,
   insert its slice at the mapped drop point, select it), the join is the editor's Backspace keymap, the typing
   replaces the selection. The stack sizes after each step are the browser's (its log: 1, 2, 1+1 redo, 2). */

beforeAll(() => {
  // jsdom has no layout: ProseMirror's scrollIntoView asks for rects
  const rect = { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) };
  Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => rect as DOMRect;
  Element.prototype.scrollIntoView = () => undefined;
  document.elementFromPoint = () => null;
});

const editors: Editor[] = [];
afterEach(() => {
  for (const e of editors.splice(0)) if (!e.isDestroyed) e.destroy();
  document.body.replaceChildren();
});

function mount(text: string): { ed: Editor; doc: Y.Doc } {
  const doc = new Y.Doc();
  const sec = new Y.Map<unknown>();
  doc.getArray<Y.Map<unknown>>('sections').push([sec]);
  const frag = new Y.XmlFragment();
  sec.set('body', frag);
  ypPmToFrag(toDoc(text), frag);
  const element = document.createElement('div');
  document.body.appendChild(element);
  const ed = createChapterEditor({ element, fragment: frag, dir: 'ltr', lang: 'en', label: 'Chapter', onRefuse: () => undefined });
  editors.push(ed);
  return { ed, doc };
}

const um = (ed: Editor) => (yUndoPluginKey.getState(ed.state) as { undoManager: Y.UndoManager }).undoManager;
const stack = (ed: Editor) => `${um(ed).undoStack.length}/${um(ed).redoStack.length}`;
const blocks = (ed: Editor) => {
  const out: string[] = [];
  ed.state.doc.forEach((n) => void out.push(n.textContent));
  return out;
};
/** The one textblock position range of "pre|mid|post" (or the caret of "pre|post"). */
function where(ed: Editor, ctx: string): [number, number] {
  const parts = ctx.split('|');
  const [pre, mid, post] = parts.length === 3 ? parts : [parts[0], '', parts[1]];
  const hits: [number, number][] = [];
  ed.state.doc.descendants((n, pos) => {
    if (!n.isTextblock) return true;
    const i = n.textContent.indexOf(pre + mid + post);
    if (i >= 0) hits.push([pos + 1 + i + pre.length, pos + 1 + i + pre.length + mid.length]);
    return false;
  });
  expect(hits, ctx).toHaveLength(1);
  return hits[0];
}
const select = (ed: Editor, from: number, to = from) => ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, from, to)));
/** prosemirror-view's drop of a moved selection: deleteSelection, replaceRange at the mapped drop point, select it. */
function dragTo(ed: Editor, [a, b]: [number, number], drop: number) {
  select(ed, a, b);
  const slice = ed.state.doc.slice(a, b);
  const tr = ed.state.tr;
  tr.deleteSelection();
  const pos = tr.mapping.map(drop);
  tr.replaceRange(pos, pos, slice);
  tr.setSelection(TextSelection.create(tr.doc, pos, pos + slice.size));
  ed.view.dispatch(tr.setMeta('uiEvent', 'drop'));
}

describe('undo after moved text (LEAD 1)', () => {
  it('the studio runs on the patched yjs (vendor/yjs, "beukPatch" naming yjs#810)', () => {
    const pkg = JSON.parse(readFileSync(createRequire(import.meta.url).resolve('yjs/package.json'), 'utf8')) as { beukPatch?: string };
    expect(pkg.beukPatch ?? 'stock yjs: no beukPatch', 'studio/package.json must depend on file:../vendor/yjs (vendor/yjs/README.md)').toMatch(/^yjs#810/);
  });

  it('drag, join, undo, typing over a selection in the restored paragraph, two undos: the original text, saved so', () => {
    const { ed, doc } = mount('We road at.\n\nSmiled road was grey.');
    const before = blocks(ed);
    expect(before).toEqual(['We road at.', 'Smiled road was grey.']);
    dragTo(ed, where(ed, 'Smi|led road was| grey.'), where(ed, 'S|miled')[0]);
    expect(blocks(ed)).toEqual(['We road at.', 'Sled road wasmi grey.']);
    expect(stack(ed)).toBe('1/0');
    um(ed).stopCapturing(); // the 1.5 s pause
    select(ed, where(ed, '|Sled road wasmi grey.')[0]);
    ed.commands.keyboardShortcut('Backspace');
    expect(blocks(ed)).toEqual(['We road at.Sled road wasmi grey.']);
    expect(stack(ed)).toBe('2/0');
    ed.commands.undo();
    expect(blocks(ed)).toEqual(['We road at.', 'Sled road wasmi grey.']);
    expect(stack(ed)).toBe('1/1');
    const [a, b] = where(ed, 'Sle|d road |wasmi');
    select(ed, a, b);
    ed.view.dispatch(ed.state.tr.insertText('m'));
    expect(blocks(ed)).toEqual(['We road at.', 'Slemwasmi grey.']);
    expect(stack(ed)).toBe('2/0');
    ed.commands.undo();
    expect(blocks(ed)).toEqual(['We road at.', 'Sled road wasmi grey.']);
    ed.commands.undo();
    expect(blocks(ed), 'the second undo takes the drag back whole').toEqual(before);
    expect(stack(ed)).toBe('0/2');
    // what is saved: the book's Y.Doc, reloaded
    const reloaded = new Y.Doc();
    Y.applyUpdate(reloaded, Y.encodeStateAsUpdate(doc));
    const frag = reloaded.getArray<Y.Map<unknown>>('sections').get(0).get('body') as Y.XmlFragment;
    expect(frag.toArray().map((p) => (p as Y.XmlElement).toArray().map((t) => (t as Y.XmlText).toString()).join(''))).toEqual(before);
  });
});
