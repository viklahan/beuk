import assert from 'node:assert/strict';
import { test } from 'vitest';
import * as Y from 'yjs';
import { attachBody } from '../../src/book/editor/bodies.js';
import { exportBook, importBook } from '../../src/book/editor/model.js';
import { readBook } from '../../src/book/read.js';
import type { BookV1 } from '../../src/book/schema.js';
import type { BookTitleItem, ChapterNameItem, EpigraphItem, FrameItem, NameItem, PromptItem } from '../../src/generators/types.js';
import { generateDeterministic } from '../src/generators/deterministic';
import { formatFrameAsContainer } from '../src/generators/frames';
import {
  acceptGenerated,
  appendToSection,
  applyBookTitle,
  applyChapterTitle,
  readGenerated,
  removeGenerated,
  saveToNotebook,
  setSectionEpigraph,
} from '../src/generators/model';

/* The Workshop's writes into the book (studio/src/generators/model.ts): every one goes through the book's own doors on
   the shared Y.Doc, so two replicas merge, and what the writer accepted is in the exported book (book format v1) and
   comes back from it. This file runs in the studio suite, which holds one yjs (vite.config.ts, test/dedupe.test.ts). */

function baseBook(): BookV1 {
  const res = readBook({
    version: 1,
    meta: { title: 'The Salt Ledger', author: 'A. Writer', lang: 'en' },
    sections: [
      { id: 'sec-ch1', type: 'chapter', title: 'Harbour Morning', content: 'Elena crossed the quay before dawn.' },
      { id: 'sec-ch2', type: 'chapter', title: 'The Second Tide', content: 'Elena checked the barometer.' },
    ],
    bible: { entries: [{ id: 'char-elena', type: 'character', name: 'Elena', notes: 'Harbourmaster' }] },
  });
  if (res.status !== 'ok') throw new Error('fixture did not read');
  return res.book;
}
const one = <T>(req: Parameters<typeof generateDeterministic>[0]): T => generateDeterministic(req).items[0] as T;

test('accepted items from two replicas merge, by id', () => {
  const { ydoc: a, bodies } = importBook(baseBook());
  const b = new Y.Doc();
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
  for (const [k, body] of bodies) {
    const copy = new Y.Doc();
    Y.applyUpdate(copy, Y.encodeStateAsUpdate(body));
    attachBody(b, k, copy);
  }
  const na = one<NameItem>({ kind: 'names', count: 1, language: 'en', nameKind: 'person', seed: 'peer-a' });
  const nb = one<NameItem>({ kind: 'names', count: 1, language: 'en', nameKind: 'person', seed: 'peer-b' });
  const ch = one<ChapterNameItem>({ kind: 'chapters', count: 1, language: 'en', chapterStyle: 'classic', seed: 'ch-b' });
  acceptGenerated(a, 'names', na);
  acceptGenerated(b, 'names', nb);
  acceptGenerated(b, 'chapters', ch);
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
  const ga = readGenerated(a), gb = readGenerated(b);
  assert.deepEqual(ga.names?.map((n) => n.id).sort(), [na.id, nb.id].sort());
  assert.deepEqual(gb.names?.map((n) => n.id).sort(), [na.id, nb.id].sort());
  assert.deepEqual(ga.chapters?.map((c) => c.id), [ch.id]);
  // accepting the same item again replaces it, never doubles it
  acceptGenerated(a, 'names', na);
  assert.equal(readGenerated(a).names?.length, 2);
});

test('epigraph, frame, notebook and titles are in the exported book and survive a reload', () => {
  const { ydoc } = importBook(baseBook());
  const name = one<NameItem>({ kind: 'names', count: 1, language: 'en', nameKind: 'person', seed: 'bind-a' });
  const ep = one<EpigraphItem>({ kind: 'epigraphs', count: 1, language: 'en', seed: 'ep-a' });
  const fr = one<FrameItem>({ kind: 'frames', count: 1, language: 'en', frameKind: 'telegram', seed: 'fr-a' });
  const pr = one<PromptItem>({ kind: 'prompts', count: 1, language: 'en', promptKind: 'opening', seed: 'pr-a' });
  const ch = one<ChapterNameItem>({ kind: 'chapters', count: 1, language: 'en', chapterStyle: 'classic', seed: 'ch-a' });
  const bt = one<BookTitleItem>({ kind: 'titles', count: 1, language: 'en', titleStyle: 'literary', seed: 'bt-a' });

  acceptGenerated(ydoc, 'names', name);
  setSectionEpigraph(ydoc, 'sec-ch1', { text: ep.text, attributedTo: ep.attributedTo });
  appendToSection(ydoc, 'sec-ch1', formatFrameAsContainer(fr, 'Telegram'));
  saveToNotebook(ydoc, { id: 'nb-' + pr.id, title: pr.title, body: pr.prompt }, () => new Date('2026-12-01T10:00:00Z'));
  applyChapterTitle(ydoc, 'sec-ch2', ch);
  applyBookTitle(ydoc, bt);

  const out = exportBook(ydoc) as BookV1;
  assert.deepEqual(out.generated?.names?.map((n) => n.id), [name.id]);
  assert.deepEqual(out.sections[0]!.epigraph, { text: ep.text, attributedTo: ep.attributedTo });
  assert.ok(out.sections[0]!.content.startsWith('Elena crossed the quay before dawn.\n\n::: insert Telegram\n'));
  assert.ok(out.sections[0]!.content.trimEnd().endsWith(':::'));
  const notes = (out.notebook as { notes: { id: string; title: string; body: string; at: string }[] }).notes;
  assert.deepEqual(notes[0], { id: 'nb-' + pr.id, title: pr.title, body: pr.prompt, at: '2026-12-01T10:00:00.000Z' });
  assert.equal(out.sections[1]!.title, ch.title.trim());
  assert.equal(out.meta.title, bt.title.trim());

  // reload: the book format the device and the shelf store, read back as the studio opens it
  const read = readBook(JSON.parse(JSON.stringify(out)));
  assert.equal(read.status, 'ok');
  if (read.status !== 'ok') return;
  const again = exportBook(importBook(read.book).ydoc) as BookV1;
  assert.deepEqual(again.generated, out.generated);
  assert.deepEqual(again.sections[0], out.sections[0]);

  // taking things away: the epigraph, and the name
  setSectionEpigraph(ydoc, 'sec-ch1', null);
  removeGenerated(ydoc, 'names', name.id);
  const after = exportBook(ydoc) as BookV1;
  assert.equal(after.sections[0]!.epigraph, undefined);
  // the emptied list stays, empty (review defect 5: a deleted container would drop another device's concurrent accept)
  assert.deepEqual(after.generated?.names, []);
});

test('a list emptied on one device while another accepts into it: the accept survives the merge', () => {
  const name = one<NameItem>({ kind: 'names', count: 1, language: 'en', nameKind: 'person', seed: 'race-a' });
  const other = one<NameItem>({ kind: 'names', count: 1, language: 'en', nameKind: 'place', seed: 'race-b' });
  const title = one<BookTitleItem>({ kind: 'titles', count: 1, language: 'en', titleStyle: 'literary', seed: 'race-t' });
  // both devices start from the same book, holding one accepted name
  const { ydoc: a } = importBook(baseBook());
  acceptGenerated(a, 'names', name);
  const b = new Y.Doc();
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
  // offline at the same time: A removes the only name (the list empties); B accepts another name and a title
  removeGenerated(a, 'names', name.id);
  acceptGenerated(b, 'names', other);
  acceptGenerated(b, 'titles', title);
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
  for (const d of [a, b]) {
    const g = readGenerated(d);
    assert.deepEqual(g.names?.map((n) => n.id), [other.id]);
    assert.deepEqual(g.titles?.map((t) => t.id), [title.id]);
  }
  // and the other way round: A empties names while B accepts into titles, a list A never touched
  const { ydoc: c } = importBook(baseBook());
  acceptGenerated(c, 'names', name);
  const d = new Y.Doc();
  Y.applyUpdate(d, Y.encodeStateAsUpdate(c));
  removeGenerated(c, 'names', name.id);
  acceptGenerated(d, 'titles', title);
  Y.applyUpdate(c, Y.encodeStateAsUpdate(d));
  Y.applyUpdate(d, Y.encodeStateAsUpdate(c));
  for (const x of [c, d]) assert.deepEqual(readGenerated(x).titles?.map((t) => t.id), [title.id]);
});
