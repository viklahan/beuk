import assert from 'node:assert/strict';
import { test } from 'vitest';
import * as Y from 'yjs';
import { attachBody } from '../../src/book/editor/bodies.js';
import { exportBook, importBook } from '../../src/book/editor/model.js';
import { readBook } from '../../src/book/read.js';
import type { BookV1 } from '../../src/book/schema.js';
import type {
  BookTitleItem,
  ChapterNameItem,
  EpigraphItem,
  FrameItem,
  ImagePromptItem,
  NameItem,
  PromptItem,
} from '../../src/generators/types.js';
import { generateDeterministic } from '../src/generators/deterministic';
import {
  acceptBookTitle,
  acceptChapterName,
  acceptEpigraph,
  acceptFrame,
  acceptImagePrompt,
  acceptName,
  acceptPrompt,
  applyBookTitle,
  applyChapterTitle,
  bindCharacterName,
  insertFrameIntoSection,
  insertImagePromptIntoSection,
  removeAcceptedItem,
  saveBookTitleToNotebook,
  saveImagePromptToNotebook,
  savePromptToNotebook,
  setSectionEpigraph,
} from '../src/generators/model';

/* The Workshop's Yjs book writes (studio/src/generators/model.ts), moved here
   from tests/generators-deterministic.test.ts: model.ts imports yjs and
   y-prosemirror by bare name, so from the repo root it resolves the studio's
   copies while src/book/editor resolves the root's, and two Yjs copies break
   instanceof (the case failed on any machine with studio/node_modules
   installed). The studio suite holds one copy of each (vite.config.ts,
   test/dedupe.test.ts), as the studio itself does. */

function makeBaseBook(): BookV1 {
  const res = readBook({
    version: 1,
    meta: { title: 'The Salt Ledger', author: 'A. Writer', lang: 'en' },
    sections: [
      { id: 'sec-ch1', type: 'chapter', title: 'Harbour Morning', content: 'Elena crossed the quay before dawn.' },
      { id: 'sec-ch2', type: 'chapter', title: 'The Second Tide', content: 'Elena checked the barometer.' },
    ],
    bible: {
      entries: [
        { id: 'char-elena', kind: 'character', name: 'Elena', notes: 'Harbourmaster' },
      ],
    },
  });
  assert.equal(res.status, 'ok');
  if (res.status !== 'ok') throw new Error('fixture did not read');
  return res.book;
}

test('Yjs studio model accepts items, merges concurrent edits, records History on bind, sets epigraph, inserts frame', () => {
  const base = makeBaseBook();
  const { ydoc: docA, bodies: bodiesA } = importBook(base);
  const docB = new Y.Doc();
  Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA));
  for (const [k, body] of bodiesA) {
    const cloneBody = new Y.Doc();
    Y.applyUpdate(cloneBody, Y.encodeStateAsUpdate(body));
    attachBody(docB, k, cloneBody);
  }

  const [nameA] = generateDeterministic({ kind: 'names', count: 1, language: 'en', nameKind: 'person', seed: 'peer-a' }).items as NameItem[];
  const [nameB] = generateDeterministic({ kind: 'names', count: 1, language: 'en', nameKind: 'person', seed: 'peer-b' }).items as NameItem[];
  const [ep] = generateDeterministic({ kind: 'epigraphs', count: 1, language: 'en', seed: 'ep-a' }).items as EpigraphItem[];
  const [frame] = generateDeterministic({ kind: 'frames', count: 1, language: 'en', frameKind: 'telegram', seed: 'fr-a' }).items as FrameItem[];

  // Concurrent accepts on two separate replicas merge cleanly via Y.Doc updates.
  acceptName(docA, nameA);
  acceptName(docB, nameB);
  const uA = Y.encodeStateAsUpdate(docA);
  const uB = Y.encodeStateAsUpdate(docB);
  Y.applyUpdate(docA, uB);
  Y.applyUpdate(docB, uA);

  const mergedA = exportBook(docA) as BookV1;
  const mergedB = exportBook(docB) as BookV1;
  assert.equal(mergedA.generated?.names?.length, 2);
  assert.deepEqual(
    mergedA.generated?.names?.map((n) => n.id).sort(),
    mergedB.generated?.names?.map((n) => n.id).sort(),
  );

  // Binding a Covenant character records a History snapshot.
  const historyBefore = mergedA.history.length;
  const afterBind = bindCharacterName(docA, 'char-elena', nameA.id);
  assert.equal(afterBind.generated?.bindings?.['char-elena'], nameA.id);
  assert.equal(afterBind.history.length, historyBefore + 1);
  assert.equal(afterBind.history[0]!.name, 'Bound character name');

  // Removing a bound name also cleans its binding.
  const afterRemove = removeAcceptedItem(docA, 'names', nameA.id);
  assert.equal(afterRemove.generated?.bindings?.['char-elena'], undefined);

  // Epigraph acceptance + attachment to section.
  acceptEpigraph(docA, ep);
  const afterEp = setSectionEpigraph(docA, 'sec-ch1', { text: ep.text, attributedTo: ep.attributedTo });
  assert.deepEqual(afterEp.sections[0]!.epigraph, { text: ep.text, attributedTo: ep.attributedTo });

  // Frame acceptance + insertion as `::: insert` container.
  acceptFrame(docA, frame);
  const afterFrame = insertFrameIntoSection(docA, 'sec-ch1', frame);
  assert.ok(afterFrame.sections[0]!.content.includes('::: insert Telegram'));
  assert.ok(afterFrame.sections[0]!.content.includes(':::'));

  // Prompt acceptance + saving into Notebook + removal.
  const [prompt] = generateDeterministic({
    kind: 'prompts',
    count: 1,
    language: 'en',
    promptKind: 'opening',
    premise: 'a watch stopped twelve minutes early',
    seed: 'pr-a',
  }).items as PromptItem[];
  const afterPrompt = acceptPrompt(docA, prompt);
  assert.equal(afterPrompt.generated?.prompts?.length, 1);
  const afterNb = savePromptToNotebook(docA, prompt);
  const nbNotes = (afterNb.notebook as { notes?: Array<{ id: string; title: string; body: string }> })?.notes ?? [];
  assert.ok(nbNotes.some((n) => n.id === `nb-${prompt.id}` && n.title === prompt.title));
  const afterRemovePrompt = removeAcceptedItem(docA, 'prompts', prompt.id);
  assert.equal(afterRemovePrompt.generated?.prompts, undefined);

  // Chapter name acceptance + applying to current chapter + removal.
  const [chapter] = generateDeterministic({
    kind: 'chapters',
    count: 1,
    language: 'en',
    chapterStyle: 'classic',
    premise: 'a customs ledger with one missing page',
    seed: 'ch-a',
  }).items as ChapterNameItem[];
  const afterChapter = acceptChapterName(docA, chapter);
  assert.equal(afterChapter.generated?.chapters?.length, 1);
  const afterApplyChapter = applyChapterTitle(docA, 'sec-ch1', chapter);
  assert.equal(afterApplyChapter.sections[0]!.title, chapter.title);
  assert.equal(afterApplyChapter.sections[0]!.subtitle, chapter.subtitle ?? '');
  const afterRemoveChapter = removeAcceptedItem(docA, 'chapters', chapter.id);
  assert.equal(afterRemoveChapter.generated?.chapters, undefined);

  // Image prompt acceptance + Notebook save + chapter brief insert + removal.
  const [imgPrompt] = generateDeterministic({
    kind: 'images',
    count: 1,
    language: 'en',
    imageUse: 'cover',
    imageMedium: 'woodcut',
    premise: 'a customs ledger with one missing page',
    seed: 'img-a',
  }).items as ImagePromptItem[];
  const afterImg = acceptImagePrompt(docA, imgPrompt);
  assert.equal(afterImg.generated?.imagePrompts?.length, 1);
  const afterImgNb = saveImagePromptToNotebook(docA, imgPrompt);
  const imgNbNotes = (afterImgNb.notebook as { notes?: Array<{ id: string; title: string; body: string }> })?.notes ?? [];
  assert.ok(imgNbNotes.some((n) => n.id === `nb-${imgPrompt.id}` && n.body.includes(imgPrompt.altText)));
  const afterImgBrief = insertImagePromptIntoSection(docA, 'sec-ch1', imgPrompt);
  assert.ok(afterImgBrief.sections[0]!.content.includes('::: note'));
  assert.ok(afterImgBrief.sections[0]!.content.includes(imgPrompt.altText));
  const afterRemoveImg = removeAcceptedItem(docA, 'imagePrompts', imgPrompt.id);
  assert.equal(afterRemoveImg.generated?.imagePrompts, undefined);

  // Book title acceptance + applying as book title/subtitle + Notebook save + removal.
  const [bookTitle] = generateDeterministic({
    kind: 'titles',
    count: 1,
    language: 'en',
    titleStyle: 'historical',
    era: 'Victorian',
    premise: 'a missing admiralty ledger in fogbound London',
    seed: 'bt-a',
  }).items as BookTitleItem[];
  const afterTitle = acceptBookTitle(docA, bookTitle);
  assert.equal(afterTitle.generated?.titles?.length, 1);
  const afterApplyTitle = applyBookTitle(docA, bookTitle);
  assert.equal(afterApplyTitle.meta.title, bookTitle.title);
  if (bookTitle.subtitle) {
    assert.equal(afterApplyTitle.meta.subtitle, bookTitle.subtitle);
  }
  const afterTitleNb = saveBookTitleToNotebook(docA, bookTitle);
  const titleNbNotes = (afterTitleNb.notebook as { notes?: Array<{ id: string; title: string; body: string }> })?.notes ?? [];
  assert.ok(titleNbNotes.some((n) => n.id === `nb-${bookTitle.id}` && n.body.includes(bookTitle.tagline)));
  const afterRemoveTitle = removeAcceptedItem(docA, 'titles', bookTitle.id);
  assert.equal(afterRemoveTitle.generated?.titles, undefined);
});
