import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';
import * as Y from 'yjs';

/* Undo could save garbled words (live bug, 2026-12-11). In the studio, from "We road at." / "Smiled road was grey.":
   drag "led road was" before "miled", pause, Backspace at the start of paragraph 2 (the join), Ctrl+Z, select
   "d road " and type "m", Ctrl+Z twice: stock yjs 13.6.33 ends at "Smiled road wasd road wasmi grey." (and saves it).
   The cause is yjs's UndoManager (popStackItem follows an insertion's `redone` copy only from its first character);
   the fix is the unmerged upstream PR https://github.com/yjs/yjs/pull/810, which Beuk ships as vendor/yjs (13.6.33
   plus #810's five commits; see vendor/yjs/README.md). This file holds:
   - #810's five regression tests (yjs tests/undo-redo.tests.js), ported, against `yjs` as Beuk resolves it;
   - the studio's sequence in bare Yjs, on a Y.XmlFragment shaped like the editor's (paragraph elements holding
     XmlText), with the writes y-prosemirror makes for those edits;
   - a guard: the yjs Beuk resolves is the patched copy, and there is only one. */

const root = path.resolve(import.meta.dirname, '..');
const require = createRequire(import.meta.url);

test('the yjs Beuk resolves is vendor/yjs, carrying yjs#810 ("beukPatch"), and the only copy in node_modules', () => {
  const pkgPath = require.resolve('yjs/package.json');
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { version: string; beukPatch?: string };
  assert.ok(
    typeof pkg.beukPatch === 'string' && pkg.beukPatch.startsWith('yjs#810'),
    `node_modules/yjs (${pkgPath}, ${pkg.version}) is not Beuk's patched copy: it has no "beukPatch" naming yjs#810. ` +
      'Stock yjs 13.6.33 lets Undo save garbled words (this file\'s other tests). package.json must depend on ' +
      '"file:vendor/yjs" and override every yjs to it; an `npm update` or a version bump must not drop it. Drop the ' +
      'vendored copy only for a yjs release that has #810\'s fixes (vendor/yjs/README.md, "How to drop it").',
  );
  // one yjs: every node_modules/**/yjs is the top-level one (a second copy would give y-prosemirror its own, unpatched
  // UndoManager and Yjs's "Yjs was already imported" split)
  const copies: string[] = [];
  const walk = (dir: string, depth: number) => {
    if (depth > 6 || !existsSync(dir)) return;
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (!e.isDirectory() && !e.isSymbolicLink()) continue;
      const p = path.join(dir, e.name);
      if (e.name.startsWith('@')) { walk(p, depth); continue; }
      if (e.name === 'yjs' && existsSync(path.join(p, 'package.json'))) copies.push(path.relative(root, p));
      const nested = path.join(p, 'node_modules');
      if (existsSync(nested)) walk(nested, depth + 1);
    }
  };
  walk(path.join(root, 'node_modules'), 0);
  assert.deepEqual(copies.map((c) => c.split(path.sep).join('/')), ['node_modules/yjs']);
});

/* ---- the studio's sequence (LEAD 1), bare Yjs -------------------------------------------------------------------- */

const paragraph = (s: string) => {
  const p = new Y.XmlElement('paragraph');
  p.insert(0, [new Y.XmlText(s)]);
  return p;
};
const textOf = (frag: Y.XmlFragment, i: number) => (frag.get(i) as Y.XmlElement).get(0) as Y.XmlText;
const paragraphs = (frag: Y.XmlFragment) => frag.toArray().map((p) => ((p as Y.XmlElement).get(0) as Y.XmlText).toString());

test('LEAD 1 in bare Yjs: drag, join, undo, a change inside the restored text, two undos give the original back', () => {
  const doc = new Y.Doc();
  const frag = doc.getXmlFragment('body');
  frag.insert(0, [paragraph('We road at.'), paragraph('Smiled road was grey.')]);
  const um = new Y.UndoManager(frag, { captureTimeout: 0 });
  // 1. drag "led road was" before "miled": y-prosemirror writes paragraph 2's diff ("miled road was" → "led road wasmi")
  doc.transact(() => {
    const t = textOf(frag, 1);
    t.delete(1, 14);
    t.insert(1, 'led road wasmi');
  });
  assert.deepEqual(paragraphs(frag), ['We road at.', 'Sled road wasmi grey.']);
  um.stopCapturing();
  // 2. Backspace at the start of paragraph 2: the join appends its text to paragraph 1 and deletes paragraph 2
  doc.transact(() => {
    textOf(frag, 0).insert(11, 'Sled road wasmi grey.');
    frag.delete(1, 1);
  });
  assert.deepEqual(paragraphs(frag), ['We road at.Sled road wasmi grey.']);
  um.stopCapturing();
  // 3. Ctrl+Z: paragraph 2 comes back (redone copies of its items)
  um.undo();
  assert.deepEqual(paragraphs(frag), ['We road at.', 'Sled road wasmi grey.']);
  // 4. select "d road " in the restored paragraph and type "m"
  doc.transact(() => {
    const t = textOf(frag, 1);
    t.delete(3, 7);
    t.insert(3, 'm');
  });
  assert.deepEqual(paragraphs(frag), ['We road at.', 'Slemwasmi grey.']);
  um.stopCapturing();
  // 5. Ctrl+Z twice
  um.undo();
  assert.deepEqual(paragraphs(frag), ['We road at.', 'Sled road wasmi grey.']);
  um.undo();
  assert.deepEqual(paragraphs(frag), ['We road at.', 'Smiled road was grey.'], 'the second undo takes the drag back whole');
  // and what is saved says the same
  const reloaded = new Y.Doc();
  Y.applyUpdate(reloaded, Y.encodeStateAsUpdate(doc));
  assert.deepEqual(paragraphs(reloaded.getXmlFragment('body')), ['We road at.', 'Smiled road was grey.']);
});

/* ---- yjs#810's five regression tests (tests/undo-redo.tests.js at ea4383f846), ported ------------------------------ */

type Block = Y.Map<Y.Text>;
const newBlock = (s: string): Block => {
  const block = new Y.Map<Y.Text>();
  const text = new Y.Text();
  text.insert(0, s);
  block.set('content', text);
  return block;
};

test('#810 testUndoInsertionAfterRedoneCopyMerged: undoing an insertion deletes exactly its redone copy', () => {
  const doc = new Y.Doc({ gc: false });
  const text = doc.getText('text');
  const undoManager = new Y.UndoManager(text, { captureTimeout: 0 });
  text.insert(0, 'ef');
  text.delete(0, 2);
  undoManager.undo();
  text.format(1, 1, { bold: true });
  undoManager.undo();
  undoManager.undo();
  assert.equal(text.toString(), '');
});

test('#810 testRedoSplitsItemScheduledForRedo: splitting an item about to be redone keeps the split-off part', () => {
  const doc = new Y.Doc();
  const root = doc.getMap<Block>('blocks');
  const undoManager = new Y.UndoManager(root, { captureTimeout: 0 });
  const content = () => root.get('k0')!.get('content')!;
  doc.transact(() => root.set('k0', newBlock('ee ')));
  doc.transact(() => content().delete(1, 1));
  doc.transact(() => content().insert(1, 'e'));
  doc.transact(() => content().delete(2, 1));
  undoManager.undo();
  doc.transact(() => content().format(0, 3, { bold: true }));
  doc.transact(() => root.set('k0', newBlock('e')));
  undoManager.undo();
  assert.deepEqual(content().toDelta(), [{ insert: 'ee ', attributes: { bold: true } }]);
});

test("#810 testRedoOriginIsCopyOfLastCharacterOfLeft: a redone item's origin is the copy of its left's last character", () => {
  const doc = new Y.Doc({ gc: false });
  const root = doc.getMap<Block>('blocks');
  const list = doc.getArray<Block>('list');
  const undoManager = new Y.UndoManager([root, list], { captureTimeout: 0 });
  const content = () => root.get('k0')!.get('content')!;
  doc.transact(() => root.set('k0', newBlock('ee ')));
  doc.transact(() => content().delete(2, 1));
  doc.transact(() => {
    root.delete('k0');
    list.insert(0, [newBlock('ee')]);
  });
  undoManager.undo();
  doc.transact(() => content().format(1, 1, { bold: true }));
  undoManager.undo();
  undoManager.undo();
  assert.equal(content().toString(), 'ee ');
  const remoteDoc = new Y.Doc();
  Y.applyUpdate(remoteDoc, Y.encodeStateAsUpdate(doc));
  assert.equal(remoteDoc.getMap<Block>('blocks').get('k0')!.get('content')!.toString(), 'ee ');
});

test('#810 testRedoSplitBlocksSurvivesReload: redo does not trace into the list it walks; a reload gives the same text', () => {
  const doc = new Y.Doc();
  doc.clientID = 78;
  const root = doc.getMap<Block>('blocks');
  const undoManager = new Y.UndoManager(root, { captureTimeout: 0 });
  const setBlock = (key: string, s: string) => root.set(key, newBlock(s));
  const content = (key: string) => root.get(key)!.get('content')!;
  const split = (key: string, at: number, newKey: string) =>
    doc.transact(() => {
      const text = content(key);
      const tail = text.toString().slice(at);
      text.delete(at, text.length - at);
      setBlock(newKey, tail);
    });
  doc.transact(() => setBlock('k0', 'ee '));
  doc.transact(() => content('k0').insert(3, 'e'));
  split('k0', 1, 'k1');
  split('k1', 2, 'k2');
  for (let i = 0; i < 4; i++) undoManager.undo();
  for (let i = 0; i < 2; i++) undoManager.redo();
  const reloaded = new Y.Doc();
  Y.applyUpdate(reloaded, Y.encodeStateAsUpdate(doc));
  const str = (d: Y.Doc) => d.getMap<Block>('blocks').get('k0')!.get('content')!.toString();
  assert.equal(str(doc), 'ee e');
  assert.equal(str(reloaded), 'ee e');
});

test('#810 testRedoAnchorsAtLiveCopyInRecreatedParent: items redone later anchor at the live copy, not a deleted one', () => {
  const doc = new Y.Doc();
  const root = doc.getMap<Block>('blocks');
  const list = doc.getArray<Block>('list');
  const um = new Y.UndoManager([root, list], { captureTimeout: 0 });
  const text = () => root.get('k0')!.get('content')!;
  root.set('k0', newBlock('ee '));
  doc.transact(() => {
    text().delete(1, 1);
  }); // "e "
  // move the block (delete + recreate): undo restores a new text in a new parent
  doc.transact(() => {
    root.delete('k0');
    list.insert(0, [newBlock('e ')]);
  });
  um.undo();
  assert.equal(text().toString(), 'e ');
  // delete the restored text, then undo: the text is recreated as a copy placed before the deleted original
  doc.transact(() => {
    const tail = text().toString();
    text().delete(0, text().length);
    root.set('k1', newBlock(tail));
  });
  um.undo();
  assert.equal(text().toString(), 'e ');
  // undoing the first deletion must restore the "e" between the live "e" and " ", not after them
  um.undo();
  assert.equal(text().toString(), 'ee ');
  const remote = new Y.Doc();
  Y.applyUpdate(remote, Y.encodeStateAsUpdate(doc));
  assert.equal(remote.getMap<Block>('blocks').get('k0')!.get('content')!.toString(), 'ee ');
});
