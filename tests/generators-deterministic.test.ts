import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import * as Y from 'yjs';
import { attachBody } from '../src/book/editor/bodies.js';
import { exportBook, importBook } from '../src/book/editor/model.js';
import { readBook } from '../src/book/read.js';
import type { BookV1 } from '../src/book/schema.js';
import {
  BOOK_LANGUAGES,
  NON_LATIN_LANGUAGES,
  PROMPT_SUGGESTIONS,
  type BookTitleItem,
  type ChapterNameItem,
  type EpigraphItem,
  type FrameItem,
  type ImagePromptItem,
  type NameItem,
  type PromptItem,
} from '../src/generators/types.js';
import { validateGeneratedItems } from '../src/generators/validate.js';
import { extractNameParts, generateDeterministic } from '../studio/src/generators/deterministic.js';
import { ERA_RULESETS } from '../studio/src/generators/eras.js';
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
} from '../studio/src/generators/model.js';
import { LANGUAGE_POOLS } from '../studio/src/generators/pools/index.js';
import {
  EN_WORKSHOP_STRINGS,
  UNSIGNED_DRAFT_LANGUAGES,
  WORKSHOP_STRINGS,
  WORKSHOP_UI_LANGUAGES,
} from '../studio/src/workshop/strings.js';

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
  return res.book;
}

test('deterministic generator: same seed and params produce byte-identical output; different seed differs', () => {
  const reqNames = { kind: 'names' as const, count: 6, language: 'en' as const, nameKind: 'person' as const, gender: 'any' as const, seed: 'salt-1' };
  const a = generateDeterministic(reqNames);
  const b = generateDeterministic(reqNames);
  assert.equal(JSON.stringify(a), JSON.stringify(b));

  const c = generateDeterministic({ ...reqNames, seed: 'salt-2' });
  assert.notEqual(JSON.stringify(a.items), JSON.stringify(c.items));

  const reqPlaces = { kind: 'names' as const, count: 5, language: 'ja' as const, nameKind: 'place' as const, seed: 'kyoto-9' };
  assert.equal(JSON.stringify(generateDeterministic(reqPlaces)), JSON.stringify(generateDeterministic(reqPlaces)));

  const reqEp = { kind: 'epigraphs' as const, count: 3, language: 'fr' as const, seed: 'ep-7' };
  assert.equal(JSON.stringify(generateDeterministic(reqEp)), JSON.stringify(generateDeterministic(reqEp)));

  const reqFr = { kind: 'frames' as const, count: 4, language: 'de' as const, frameKind: 'telegram' as const, era: '1920s', seed: 'fr-3' };
  assert.equal(JSON.stringify(generateDeterministic(reqFr)), JSON.stringify(generateDeterministic(reqFr)));

  const reqPr = {
    kind: 'prompts' as const,
    count: 3,
    language: 'en' as const,
    promptKind: 'conflict' as const,
    genre: 'maritime mystery',
    era: '1920s',
    premise: 'a customs ledger with one missing page',
    seed: 'pr-1',
  };
  const prA = generateDeterministic(reqPr);
  const prB = generateDeterministic(reqPr);
  assert.equal(JSON.stringify(prA), JSON.stringify(prB));
  assert.notEqual(
    JSON.stringify(prA.items),
    JSON.stringify(generateDeterministic({ ...reqPr, seed: 'pr-2' }).items),
  );

  const reqCh = {
    kind: 'chapters' as const,
    count: 4,
    language: 'en' as const,
    chapterStyle: 'evocative' as const,
    genre: 'maritime mystery',
    era: '1920s',
    premise: 'a customs ledger with one missing page',
    seed: 'ch-1',
  };
  const chA = generateDeterministic(reqCh);
  const chB = generateDeterministic(reqCh);
  assert.equal(JSON.stringify(chA), JSON.stringify(chB));
  assert.notEqual(
    JSON.stringify(chA.items),
    JSON.stringify(generateDeterministic({ ...reqCh, seed: 'ch-2' }).items),
  );

  const reqImg = {
    kind: 'images' as const,
    count: 3,
    language: 'en' as const,
    imageUse: 'cover' as const,
    imageMedium: 'woodcut' as const,
    genre: 'maritime mystery',
    era: '1920s',
    premise: 'a customs ledger with one missing page',
    seed: 'img-1',
  };
  const imgA = generateDeterministic(reqImg);
  const imgB = generateDeterministic(reqImg);
  assert.equal(JSON.stringify(imgA), JSON.stringify(imgB));
  assert.notEqual(
    JSON.stringify(imgA.items),
    JSON.stringify(generateDeterministic({ ...reqImg, seed: 'img-2' }).items),
  );

  const reqTitles = {
    kind: 'titles' as const,
    count: 5,
    language: 'en' as const,
    titleStyle: 'mystery' as const,
    genre: 'Victorian gothic mystery',
    era: 'Victorian',
    premise: 'a gaslit townhouse with a sealed ledger',
    seed: 'bt-1',
  };
  const btA = generateDeterministic(reqTitles);
  const btB = generateDeterministic(reqTitles);
  assert.equal(JSON.stringify(btA), JSON.stringify(btB));
  assert.notEqual(
    JSON.stringify(btA.items),
    JSON.stringify(generateDeterministic({ ...reqTitles, seed: 'bt-2' }).items),
  );

  const reqNextBook = {
    kind: 'prompts' as const,
    count: 3,
    language: 'en' as const,
    promptKind: 'next-book' as const,
    genre: 'historical mystery',
    era: 'Victorian',
    premise: 'the surviving apprentice inherits the harbour ledger',
    seed: 'nb-1',
  };
  assert.equal(JSON.stringify(generateDeterministic(reqNextBook)), JSON.stringify(generateDeterministic(reqNextBook)));

  const reqNextStory = {
    kind: 'prompts' as const,
    count: 3,
    language: 'en' as const,
    promptKind: 'next-story' as const,
    genre: 'literary realism',
    era: 'contemporary',
    premise: 'a ferry captain retires on the final winter crossing',
    seed: 'ns-1',
  };
  assert.equal(JSON.stringify(generateDeterministic(reqNextStory)), JSON.stringify(generateDeterministic(reqNextStory)));
});

test('all 45 Beuk book languages have deterministic pools and pass validation across every kind', () => {
  assert.equal(BOOK_LANGUAGES.length, 45);
  const missing = BOOK_LANGUAGES.filter((lang) => !LANGUAGE_POOLS[lang]);
  assert.deepEqual(missing, [], `missing deterministic language pools: ${missing.join(', ')}`);

  for (const language of BOOK_LANGUAGES) {
    const isNonLatin = NON_LATIN_LANGUAGES.has(language);

    const persons = generateDeterministic({ kind: 'names', count: 4, language, nameKind: 'person', gender: 'any', seed: `p-${language}` });
    assert.equal(persons.items.length, 4);
    for (const item of persons.items as NameItem[]) {
      assert.match(item.id, /^person-[0-9a-f]{10}$/);
      assert.equal(item.language, language);
      assert.ok(item.display.length > 0);
      assert.ok(item.meaning.split(/\s+/).length <= 20);
      if (isNonLatin) {
        assert.ok(item.transliteration && item.transliteration.length > 0, `expected transliteration for ${language}`);
      } else {
        assert.equal(item.transliteration, null, `expected null transliteration for Latin ${language}`);
      }
    }

    const places = generateDeterministic({ kind: 'names', count: 3, language, nameKind: 'place', seed: `pl-${language}` });
    assert.equal(places.items.length, 3);
    for (const item of places.items as NameItem[]) {
      assert.match(item.id, /^place-[0-9a-f]{10}$/);
      assert.equal(item.gender, null);
    }

    const epigraphs = generateDeterministic({ kind: 'epigraphs', count: 2, language, seed: `e-${language}` });
    assert.equal(epigraphs.items.length, 2);
    for (const item of epigraphs.items as EpigraphItem[]) {
      assert.match(item.id, /^epigraph-[0-9a-f]{10}$/);
      assert.ok(item.text.trim().length > 0);
      assert.ok(item.attributedTo.trim().length > 0);
    }

    for (const frameKind of ['letterhead', 'telegram', 'waybill', 'stamp'] as const) {
      const frames = generateDeterministic({ kind: 'frames', count: 1, language, frameKind, seed: `f-${language}` });
      const f = frames.items[0] as FrameItem;
      assert.match(f.id, new RegExp(`^${frameKind}-[0-9a-f]{10}$`));
      assert.ok(f.fields.length >= 1 && f.fields.length <= 8);
    }

    const prompts = generateDeterministic({
      kind: 'prompts',
      count: 2,
      language,
      promptKind: 'scene',
      genre: 'literary realism',
      era: '1920s',
      seed: `pr-${language}`,
    });
    assert.equal(prompts.items.length, 2);
    for (const p of prompts.items as PromptItem[]) {
      assert.match(p.id, /^scene-[0-9a-f]{10}$/);
      assert.equal(p.language, language);
      assert.ok(p.title.trim().length > 0);
      assert.ok(p.prompt.trim().length > 0);
      assert.ok(p.hook.trim().length > 0);
    }

    const chapters = generateDeterministic({
      kind: 'chapters',
      count: 2,
      language,
      chapterStyle: 'place',
      genre: 'historical fiction',
      era: '1890s',
      seed: `ch-${language}`,
    });
    assert.equal(chapters.items.length, 2);
    for (const c of chapters.items as ChapterNameItem[]) {
      assert.match(c.id, /^chapter-[0-9a-f]{10}$/);
      assert.equal(c.language, language);
      assert.equal(c.style, 'place');
      assert.ok(c.title.trim().length > 0);
      assert.ok(c.note.trim().length > 0);
    }

    const images = generateDeterministic({
      kind: 'images',
      count: 2,
      language,
      imageUse: 'chapter-plate',
      imageMedium: 'ink-etching',
      genre: 'historical fiction',
      era: '1890s',
      seed: `im-${language}`,
    });
    assert.equal(images.items.length, 2);
    for (const im of images.items as ImagePromptItem[]) {
      assert.match(im.id, /^image-[0-9a-f]{10}$/);
      assert.equal(im.language, language);
      assert.equal(im.use, 'chapter-plate');
      assert.equal(im.medium, 'ink-etching');
      assert.equal(im.aspectRatio, '3:4');
      assert.ok(im.title.trim().length > 0);
      assert.ok(im.prompt.trim().length > 0);
      assert.ok(im.altText.trim().length > 0);
    }

    const titles = generateDeterministic({
      kind: 'titles',
      count: 2,
      language,
      titleStyle: 'literary',
      genre: 'historical fiction',
      era: '1890s',
      seed: `bt-${language}`,
    });
    assert.equal(titles.items.length, 2);
    for (const bt of titles.items as BookTitleItem[]) {
      assert.match(bt.id, /^title-[0-9a-f]{10}$/);
      assert.equal(bt.language, language);
      assert.equal(bt.style, 'literary');
      assert.ok(bt.title.trim().length > 0);
      assert.ok(bt.tagline.trim().length > 0);
    }
  }

  // Every curated starter prompt suggestion produces valid deterministic prompts, book titles, chapters, and image briefs.
  assert.ok(PROMPT_SUGGESTIONS.length >= 8);
  for (const s of PROMPT_SUGGESTIONS) {
    const out = generateDeterministic({
      kind: 'prompts',
      count: 2,
      language: 'en',
      promptKind: s.promptKind,
      genre: s.genre,
      era: s.era,
      premise: s.premise,
      seed: `sugg-${s.id}`,
    });
    assert.equal(out.items.length, 2);
    assert.ok((out.items[0] as PromptItem).prompt.includes(s.premise));

    const btOut = generateDeterministic({
      kind: 'titles',
      count: 2,
      language: 'en',
      titleStyle: s.titleStyle,
      genre: s.genre,
      era: s.era,
      premise: s.premise,
      seed: `sugg-bt-${s.id}`,
    });
    assert.equal(btOut.items.length, 2);
    assert.equal((btOut.items[0] as BookTitleItem).style, s.titleStyle);

    const chOut = generateDeterministic({
      kind: 'chapters',
      count: 2,
      language: 'en',
      chapterStyle: s.chapterStyle,
      genre: s.genre,
      era: s.era,
      premise: s.premise,
      seed: `sugg-ch-${s.id}`,
    });
    assert.equal(chOut.items.length, 2);
    assert.equal((chOut.items[0] as ChapterNameItem).style, s.chapterStyle);

    const imgOut = generateDeterministic({
      kind: 'images',
      count: 2,
      language: 'en',
      imageUse: s.imageUse,
      imageMedium: s.imageMedium,
      genre: s.genre,
      era: s.era,
      premise: s.premise,
      seed: `sugg-img-${s.id}`,
    });
    assert.equal(imgOut.items.length, 2);
    assert.equal((imgOut.items[0] as ImagePromptItem).use, s.imageUse);
    assert.equal((imgOut.items[0] as ImagePromptItem).medium, s.imageMedium);
    assert.ok((imgOut.items[0] as ImagePromptItem).prompt.includes(s.premise));
  }
});

test('shared post-validator rejects HTML/script tags, blocklist entries, and real public figures', () => {
  const htmlRes = validateGeneratedItems('names', [
    {
      id: 'person-0123456789',
      kind: 'person',
      language: 'en',
      display: '<b>Clara</b>',
      transliteration: null,
      gender: 'f',
      meaning: 'bright',
      seedRef: 'x',
    },
  ]);
  assert.equal(htmlRes.ok, false);
  assert.ok(htmlRes.errors.some((e) => e.includes('HTML or script tags')));

  const realFigureRes = validateGeneratedItems('epigraphs', [
    {
      id: 'epigraph-0123456789',
      language: 'en',
      text: 'The sea keeps what the land forgets.',
      attributedTo: 'William Shakespeare',
    },
  ]);
  assert.equal(realFigureRes.ok, false);
  assert.ok(realFigureRes.errors.some((e) => e.includes('real public figure')));

  const customBlockRes = validateGeneratedItems(
    'names',
    [
      {
        id: 'person-0123456789',
        kind: 'person',
        language: 'en',
        display: 'Mordecai Vance',
        transliteration: null,
        gender: 'm',
        meaning: 'warrior',
        seedRef: 'x',
      },
    ],
    { blocked: ['Mordecai Vance'], realPublicFigures: [] },
  );
  assert.equal(customBlockRes.ok, false);
  assert.ok(customBlockRes.errors.some((e) => e.includes('blocklist')));

  const htmlPromptRes = validateGeneratedItems('prompts', [
    {
      id: 'scene-0123456789',
      kind: 'scene',
      language: 'en',
      title: 'Midnight Crossing',
      prompt: 'Open on <script>alert(1)</script> in the ledger.',
      hook: 'Show the tide.',
      seedRef: 'x',
    },
  ]);
  assert.equal(htmlPromptRes.ok, false);
  assert.ok(htmlPromptRes.errors.some((e) => e.includes('HTML or script tags')));

  const htmlChapterRes = validateGeneratedItems('chapters', [
    {
      id: 'chapter-0123456789',
      style: 'evocative',
      language: 'en',
      title: '<b>The Broken Quay</b>',
      subtitle: null,
      note: 'Sets a foreboding tone.',
      seedRef: 'x',
    },
  ]);
  assert.equal(htmlChapterRes.ok, false);
  assert.ok(htmlChapterRes.errors.some((e) => e.includes('HTML or script tags')));

  const htmlImageRes = validateGeneratedItems('images', [
    {
      id: 'image-0123456789',
      use: 'cover',
      medium: 'woodcut',
      aspectRatio: '2:3',
      language: 'en',
      title: 'Harbour Cover',
      prompt: 'Monochrome woodcut of a lantern tower.',
      altText: '<img src=x onerror=alert(1)>',
      seedRef: 'x',
    },
  ]);
  assert.equal(htmlImageRes.ok, false);
  assert.ok(htmlImageRes.errors.some((e) => e.includes('HTML or script tags')));

  const htmlTitleRes = validateGeneratedItems('titles', [
    {
      id: 'title-0123456789',
      style: 'literary',
      language: 'en',
      title: 'The Salt Ledger',
      subtitle: null,
      tagline: '<b>Forbidden</b> tag in jacket tagline.',
      seedRef: 'x',
    },
  ]);
  assert.equal(htmlTitleRes.ok, false);
  assert.ok(htmlTitleRes.errors.some((e) => e.includes('HTML or script tags')));
});

test('books without generated data export byte-identically through importBook -> exportBook', () => {
  const base = makeBaseBook();
  assert.equal('generated' in base, false);

  const { ydoc } = importBook(base);
  const exported = exportBook(ydoc);
  assert.equal('generated' in exported, false);
  assert.equal(JSON.stringify(exported), JSON.stringify(base));
});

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

test('Workshop UI strings cover all 15 Beuk UI languages + 3 bonus languages (18 total) with complete guide & tooltip keys', () => {
  assert.equal(WORKSHOP_UI_LANGUAGES.length, 18);
  assert.equal(UNSIGNED_DRAFT_LANGUAGES.length, 17);
  const enKeys = Object.keys(EN_WORKSHOP_STRINGS).sort();
  assert.ok(enKeys.includes('ws.sub.titles'));
  assert.ok(enKeys.includes('ws.sub.chapters'));
  assert.ok(enKeys.includes('ws.sub.prompts'));
  assert.ok(enKeys.includes('ws.sub.images'));
  assert.ok(enKeys.includes('ws.applyBookTitle'));
  assert.ok(enKeys.includes('ws.applyChapterTitle'));
  assert.ok(enKeys.includes('ws.promptKind.next-book'));
  assert.ok(enKeys.includes('ws.promptKind.next-story'));
  assert.ok(enKeys.includes('ws.copyPrompt'));
  assert.ok(enKeys.includes('ws.guide.title'));
  assert.ok(enKeys.includes('ws.guide.step5.body'));
  assert.ok(enKeys.includes('ws.guide.techFlow'));
  assert.ok(enKeys.includes('ws.tip.seed'));
  assert.ok(enKeys.includes('ws.tip.suggestions'));
  for (const lang of WORKSHOP_UI_LANGUAGES) {
    const bundle = WORKSHOP_STRINGS[lang];
    assert.deepEqual(Object.keys(bundle).sort(), enKeys, `key mismatch for UI language ${lang}`);
    for (const k of enKeys) {
      assert.ok(bundle[k as keyof typeof EN_WORKSHOP_STRINGS].trim().length > 0, `empty string ${lang}.${k}`);
    }
  }
});

test('Victorian and multi-era naming rules produce 5 unique, period-authentic names with zero repeated given names or surnames', () => {
  const modernClichés = new Set(['Avery', 'Quinn', 'Morgan', 'Linden', 'Ellis']);
  for (const seed of ['vic-1', 'vic-2', 'vic-3', 'vic-4', 'vic-5']) {
    const res = generateDeterministic({
      kind: 'names',
      count: 5,
      language: 'en',
      nameKind: 'person',
      gender: 'any',
      genre: 'historical fiction',
      era: 'Victorian',
      seed,
    });
    assert.equal(res.items.length, 5);
    const displays = (res.items as NameItem[]).map((x) => x.display);
    assert.equal(new Set(displays).size, 5, `duplicate display in ${seed}: ${displays.join(', ')}`);

    const givenNames = new Set<string>();
    const surnames = new Set<string>();
    let hasVictorianConvention = false;

    for (const d of displays) {
      const stripped = d.replace(/^(Mr\.|Mrs\.|Miss|Lady|Lord|Dr\.|Inspector|Rev\.|Capt\.|Mx\.)\s+/, '');
      const parts = stripped.split(/\s+/);
      const first = parts[0]!;
      const last = parts[parts.length - 1]!;
      assert.equal(modernClichés.has(first), false, `modern non-Victorian name "${first}" appeared in Victorian batch`);
      assert.equal(givenNames.has(first), false, `repeated first name "${first}" in ${seed}: ${displays.join(', ')}`);
      assert.equal(surnames.has(last), false, `repeated surname "${last}" in ${seed}: ${displays.join(', ')}`);
      givenNames.add(first);
      surnames.add(last);

      if (
        /^(Mr\.|Mrs\.|Miss|Lady|Lord|Dr\.|Inspector|Rev\.|Capt\.|Mx\.)\s+/.test(d) ||
        /\s[A-Z]\.\s/.test(d) ||
        last.includes('-')
      ) {
        hasVictorianConvention = true;
      }
    }
    assert.equal(hasVictorianConvention, true, `expected authentic Victorian convention (initial, double-barrelled surname, or honorific) in ${seed}: ${displays.join(', ')}`);
  }

  // Test every era profile across multiple seeds: zero duplicates, zero blocklist failures.
  const eraCases = [
    { era: 'Victorian', genre: 'gothic mystery' },
    { era: 'Regency', genre: 'historical romance' },
    { era: 'Medieval', genre: 'historical chronicle' },
    { era: '1920s', genre: 'noir detective' },
    { era: '1960s', genre: 'Cold War espionage' },
    { era: 'near future', genre: 'speculative sci-fi' },
    { era: '1890s', genre: 'folk gothic' },
    { era: 'contemporary', genre: 'literary realism' },
  ];
  for (const ec of eraCases) {
    const people = generateDeterministic({
      kind: 'names',
      count: 5,
      language: 'en',
      nameKind: 'person',
      gender: 'any',
      era: ec.era,
      genre: ec.genre,
      seed: `era-${ec.era}`,
    });
    assert.equal(people.items.length, 5);
    assert.equal(new Set((people.items as NameItem[]).map((x) => x.display)).size, 5);

    const places = generateDeterministic({
      kind: 'names',
      count: 5,
      language: 'en',
      nameKind: 'place',
      era: ec.era,
      genre: ec.genre,
      seed: `place-${ec.era}`,
    });
    assert.equal(places.items.length, 5);
    assert.equal(new Set((places.items as NameItem[]).map((x) => x.display)).size, 5);
  }
});

test('Modern vs Victorian pools are 100% disjoint, exclusions guarantee zero repeats across rolls, and European Victorian honorifics work', () => {
  const mod = ERA_RULESETS.contemporary;
  const vic = ERA_RULESETS.victorian;

  const modGiven = new Set([
    ...mod.given.f.map((x) => x.display.toLowerCase()),
    ...mod.given.m.map((x) => x.display.toLowerCase()),
    ...mod.given.n.map((x) => x.display.toLowerCase()),
  ]);
  const vicGiven = new Set([
    ...vic.given.f.map((x) => x.display.toLowerCase()),
    ...vic.given.m.map((x) => x.display.toLowerCase()),
    ...vic.given.n.map((x) => x.display.toLowerCase()),
  ]);
  for (const g of modGiven) {
    assert.equal(vicGiven.has(g), false, `shared given name between Modern and Victorian: ${g}`);
  }

  const modSurnames = new Set(mod.surnames.map((x) => x.display.toLowerCase()));
  const vicSurnames = new Set(vic.surnames.map((x) => x.display.toLowerCase()));
  for (const s of modSurnames) {
    assert.equal(vicSurnames.has(s), false, `shared surname between Modern and Victorian: ${s}`);
  }

  const modPlaces = new Set(mod.places.map((x) => x.display.toLowerCase()));
  const vicPlaces = new Set(vic.places.map((x) => x.display.toLowerCase()));
  for (const p of modPlaces) {
    assert.equal(vicPlaces.has(p), false, `shared place between Modern and Victorian: ${p}`);
  }

  // Zero overlap between generated Modern and Victorian batches with the exact same seed.
  const modBatch = generateDeterministic({ kind: 'names', count: 5, language: 'en', nameKind: 'person', gender: 'any', era: 'Modern', seed: 'same-seed' });
  const vicBatch = generateDeterministic({ kind: 'names', count: 5, language: 'en', nameKind: 'person', gender: 'any', era: 'Victorian', seed: 'same-seed' });
  const modGivens = new Set((modBatch.items as NameItem[]).map((x) => extractNameParts(x.display).given).filter(Boolean));
  const modBatchSurnames = new Set((modBatch.items as NameItem[]).map((x) => extractNameParts(x.display).surname).filter(Boolean));
  for (const item of vicBatch.items as NameItem[]) {
    const parts = extractNameParts(item.display);
    assert.ok(parts.given && parts.surname, `expected parsed given/surname for ${item.display}`);
    assert.equal(modGivens.has(parts.given), false, `overlap in generated Modern vs Victorian given name: ${item.display}`);
    assert.equal(modBatchSurnames.has(parts.surname), false, `overlap in generated Modern vs Victorian surname: ${item.display}`);
  }

  // No-repeat guarantee across 10 consecutive 5-name rolls (50/50 unique) for both Victorian and Modern.
  for (const era of ['Victorian', 'Modern']) {
    const seen: string[] = [];
    const seenDisplays = new Set<string>();
    const seenGiven = new Set<string>();
    const seenSurnames = new Set<string>();
    for (let roll = 0; roll < 10; roll++) {
      const res = generateDeterministic(
        { kind: 'names', count: 5, language: 'en', nameKind: 'person', gender: 'any', era, seed: `roll-${roll}` },
        undefined,
        { displays: seenDisplays, given: seenGiven, surnames: seenSurnames },
      );
      assert.equal(res.items.length, 5);
      for (const item of res.items as NameItem[]) {
        assert.equal(seenDisplays.has(item.display.toLowerCase()), false, `repeated name "${item.display}" in ${era} roll ${roll}`);
        seen.push(item.display);
        const parts = extractNameParts(item.display);
        if (parts.display) seenDisplays.add(parts.display);
        if (parts.given) seenGiven.add(parts.given);
        if (parts.surname) seenSurnames.add(parts.surname);
      }
    }
    assert.equal(new Set(seen).size, 50);
  }

  // No-repeat guarantee across 5 consecutive 5-title rolls (25/25 unique) across all 6 title styles.
  const titleStyles = ['literary', 'mystery', 'historical', 'series', 'minimal', 'gothic'] as const;
  for (const style of titleStyles) {
    const seenTitles: string[] = [];
    const seenTitleSet = new Set<string>();
    for (let roll = 0; roll < 5; roll++) {
      const res = generateDeterministic(
        { kind: 'titles', count: 5, language: 'en', titleStyle: style, era: 'Victorian', genre: 'gothic mystery', seed: `troll-${style}-${roll}` },
        undefined,
        { displays: seenTitleSet },
      );
      assert.equal(res.items.length, 5);
      for (const item of res.items as BookTitleItem[]) {
        assert.equal(seenTitleSet.has(item.title.toLowerCase()), false, `repeated title "${item.title}" in style ${style} roll ${roll}`);
        seenTitles.push(item.title);
        seenTitleSet.add(item.title.toLowerCase());
      }
    }
    assert.equal(new Set(seenTitles).size, 25);
  }

  // European Victorian honorifics appear for non-English Victorian requests (fr and de).
  const frVic = generateDeterministic({ kind: 'names', count: 5, language: 'fr', nameKind: 'person', gender: 'any', era: 'Victorian', seed: 'fr-vic-1' });
  assert.ok(
    (frVic.items as NameItem[]).some((x) => /^(M\.|Mme|Mlle|Dr|Inspecteur|Comte|Comtesse|Abbé)\s+/.test(x.display)),
    `expected French Victorian honorific in: ${(frVic.items as NameItem[]).map((x) => x.display).join(', ')}`,
  );
  const deVic = generateDeterministic({ kind: 'names', count: 5, language: 'de', nameKind: 'person', gender: 'any', era: 'Victorian', seed: 'de-vic-1' });
  assert.ok(
    (deVic.items as NameItem[]).some((x) => /^(Herr|Frau|Fräulein|Gräfin|Dr\.|Kommissar|Graf|Prof\.)\s+/.test(x.display)),
    `expected German Victorian honorific in: ${(deVic.items as NameItem[]).map((x) => x.display).join(', ')}`,
  );
});

test('next-book and next-story prompts reflect era rulesets and inline Gemini key UI is removed from Workshop', () => {
  const nbVic = generateDeterministic({
    kind: 'prompts',
    count: 3,
    language: 'en',
    promptKind: 'next-book',
    era: 'Victorian',
    genre: 'historical mystery',
    premise: 'the forged codicil resurfaces in Whitechapel',
    seed: 'nb-era',
  });
  const nbMod = generateDeterministic({
    kind: 'prompts',
    count: 3,
    language: 'en',
    promptKind: 'next-book',
    era: 'Modern',
    genre: 'contemporary thriller',
    premise: 'the forged codicil resurfaces in Whitechapel',
    seed: 'nb-era',
  });
  assert.equal(nbVic.items.length, 3);
  assert.equal(nbMod.items.length, 3);
  assert.notEqual(JSON.stringify(nbVic.items), JSON.stringify(nbMod.items));
  assert.ok((nbVic.items as PromptItem[]).every((p) => p.kind === 'next-book' && p.id.startsWith('next-book-')));

  const nsMod = generateDeterministic({
    kind: 'prompts',
    count: 3,
    language: 'en',
    promptKind: 'next-story',
    era: 'Modern',
    genre: 'literary fiction',
    premise: 'two estranged siblings empty a coastal observatory',
    seed: 'ns-era',
  });
  assert.equal(nsMod.items.length, 3);
  assert.ok((nsMod.items as PromptItem[]).every((p) => p.kind === 'next-story' && p.id.startsWith('next-story-')));

  // Inline BYOK Gemini key entry UI, count inputs, and separate Reroll button must not exist in Studio 1.0 or Studio 2.0 Workshop components.
  const studio1Js = fs.readFileSync(path.resolve('client/workshop/workshop.js'), 'utf8');
  const studio2Tsx = fs.readFileSync(path.resolve('studio/src/workshop/WorkshopPanel.tsx'), 'utf8');
  for (const forbidden of ['toggle-key', 'save-key', 'test-key', 'wsKeyInput', 'wsCount', 'data-ws-act="reroll"', 'handleReroll', "t('ws.reroll')", "t('ws.count')"]) {
    assert.equal(studio1Js.includes(forbidden), false, `client/workshop/workshop.js must not contain "${forbidden}"`);
    assert.equal(studio2Tsx.includes(forbidden), false, `studio/src/workshop/WorkshopPanel.tsx must not contain "${forbidden}"`);
  }
  assert.ok(studio1Js.includes('TOOL_GROUPS') && studio1Js.includes('ws-pillars') && studio1Js.includes('data-ws-group'), 'Studio 1.0 should expose the visible 3-pillar navigation');
  assert.ok(studio2Tsx.includes('TOOL_GROUPS') && studio2Tsx.includes('lastTabByGroup') && studio2Tsx.includes("label: 'Prompts'"), 'Studio 2.0 should expose the visible 3-pillar navigation');
  for (const worldKind of ["'ship'", "'tavern'", "'castle'", "'organization'"]) {
    assert.ok(studio2Tsx.includes(worldKind), `Studio 2.0 should include ${worldKind} in NAME_KINDS`);
  }
  for (const worldKind of ['"ship"', '"tavern"', '"castle"', '"organization"']) {
    assert.ok(studio1Js.includes(worldKind), `Studio 1.0 should include ${worldKind} in NAME_KINDS`);
  }
});

test('world-building name categories (ship, tavern, castle, organization) are era-distinct, non-repeating, and valid in BookV1', () => {
  const worldKinds = ['ship', 'tavern', 'castle', 'organization'] as const;

  for (const nameKind of worldKinds) {
    const vic = generateDeterministic({
      kind: 'names',
      count: 5,
      language: 'en',
      nameKind,
      era: 'Victorian',
      seed: `world-vic-${nameKind}`,
    });
    const mod = generateDeterministic({
      kind: 'names',
      count: 5,
      language: 'en',
      nameKind,
      era: 'Modern',
      seed: `world-mod-${nameKind}`,
    });
    const vicVal = validateGeneratedItems('names', vic.items);
    const modVal = validateGeneratedItems('names', mod.items);
    assert.equal(vicVal.ok, true);
    assert.equal(modVal.ok, true);
    if (!vicVal.ok || !modVal.ok) continue;
    const vicItems = vicVal.items as NameItem[];
    const modItems = modVal.items as NameItem[];
    assert.equal(vicItems.length, 5);
    assert.equal(modItems.length, 5);
    assert.ok(vicItems.every((i) => i.kind === nameKind && i.gender === null));
    assert.ok(modItems.every((i) => i.kind === nameKind && i.gender === null));

    const vicSet = new Set(vicItems.map((i) => i.display.toLowerCase()));
    const modSet = new Set(modItems.map((i) => i.display.toLowerCase()));
    assert.equal(vicSet.size, 5);
    assert.equal(modSet.size, 5);
    for (const d of vicSet) {
      assert.equal(modSet.has(d), false, `expected Victorian and Modern ${nameKind} names to be disjoint, collision on "${d}"`);
    }

    // 5 consecutive 5-item rolls = 25/25 unique (exercises both curated base pool and Tier-2 prefix variants).
    const seen = new Set<string>();
    const all: string[] = [];
    for (let roll = 0; roll < 5; roll++) {
      const res = generateDeterministic(
        {
          kind: 'names',
          count: 5,
          language: 'en',
          nameKind,
          era: 'Medieval',
          seed: `world-med-${nameKind}-${roll}`,
        },
        undefined,
        { displays: seen },
      );
      const val = validateGeneratedItems('names', res.items);
      assert.equal(val.ok, true);
      if (!val.ok) continue;
      const items = val.items as NameItem[];
      assert.equal(items.length, 5);
      for (const item of items) {
        const key = item.display.toLowerCase();
        assert.equal(seen.has(key), false, `repeated ${nameKind} "${item.display}" on roll ${roll}`);
        seen.add(key);
        all.push(item.display);
      }
    }
    assert.equal(new Set(all).size, 25);
  }

  // Round-trip BookV1 validation with all 4 new world-building kinds accepted.
  const { ydoc } = importBook(makeBaseBook());
  for (const nameKind of worldKinds) {
    const res = generateDeterministic({
      kind: 'names',
      count: 1,
      language: 'en',
      nameKind,
      era: 'Fantasy',
      seed: `accept-${nameKind}`,
    });
    acceptName(ydoc, (res.items as NameItem[])[0]);
  }
  const exported = exportBook(ydoc);
  const parsed = readBook(exported);
  assert.equal(parsed.status, 'ok');
  if (parsed.status === 'ok') {
    assert.equal(parsed.book.generated?.names?.length, 4);
    assert.deepEqual(
      parsed.book.generated?.names?.map((n) => n.kind),
      ['ship', 'tavern', 'castle', 'organization'],
    );
  }
});

test('curated English and Hindi names are woven naturally into fitting rolls without repeats', () => {
  // Contemporary English rolls surface Masie Andrews, Sloane Reyes, Kate Ashworth, Carrie Vance.
  const enModSeen = new Set<string>();
  const enModGiven = new Set<string>();
  const enModSurnames = new Set<string>();
  for (let roll = 0; roll < 15; roll++) {
    const res = generateDeterministic(
      { kind: 'names', count: 5, language: 'en', nameKind: 'person', gender: 'any', era: 'Modern', seed: `curated-en-mod-${roll}` },
      undefined,
      { displays: enModSeen, given: enModGiven, surnames: enModSurnames },
    );
    const val = validateGeneratedItems('names', res.items);
    assert.equal(val.ok, true);
    for (const item of res.items as NameItem[]) {
      assert.equal(enModSeen.has(item.display.toLowerCase()), false);
      const parts = extractNameParts(item.display);
      if (parts.display) enModSeen.add(parts.display);
      if (parts.given) enModGiven.add(parts.given);
      if (parts.surname) enModSurnames.add(parts.surname);
    }
  }
  for (const expected of ['masie andrews', 'sloane reyes', 'kate ashworth', 'carrie vance']) {
    assert.equal(enModSeen.has(expected), true, `expected "${expected}" to appear in Modern English rolls`);
  }

  // Victorian English rolls surface Arthur Calder cleanly without breaking Modern/Victorian disjointness.
  const enVicSeen = new Set<string>();
  for (let roll = 0; roll < 10; roll++) {
    const res = generateDeterministic(
      { kind: 'names', count: 5, language: 'en', nameKind: 'person', gender: 'any', era: 'Victorian', seed: `curated-en-vic-${roll}` },
      undefined,
      { displays: enVicSeen },
    );
    const val = validateGeneratedItems('names', res.items);
    assert.equal(val.ok, true);
    for (const item of res.items as NameItem[]) {
      enVicSeen.add(item.display.toLowerCase());
    }
  }
  assert.equal(enVicSeen.has('arthur calder'), true, 'expected "Arthur Calder" to appear in Victorian English rolls');

  // Hindi rolls surface all 7 requested Hindi names with Devanagari display and exact Latin transliteration.
  const hiSeenDisplay = new Set<string>();
  const hiSeenTranslit = new Set<string>();
  for (let roll = 0; roll < 20; roll++) {
    const res = generateDeterministic(
      { kind: 'names', count: 5, language: 'hi', nameKind: 'person', gender: 'any', seed: `curated-hi-${roll}` },
      undefined,
      { displays: hiSeenDisplay },
    );
    const val = validateGeneratedItems('names', res.items);
    assert.equal(val.ok, true);
    for (const item of res.items as NameItem[]) {
      assert.equal(hiSeenDisplay.has(item.display.toLowerCase()), false);
      hiSeenDisplay.add(item.display.toLowerCase());
      if (item.transliteration) hiSeenTranslit.add(item.transliteration);
    }
  }
  for (const expected of [
    'Preet Deshmukh',
    'Asha Sharma',
    'Zora Gupta',
    'Arjun Shah',
    'Vivek Kulkarni',
    'Kapil Desai',
    'Sneha Bajee',
  ]) {
    assert.equal(hiSeenTranslit.has(expected), true, `expected "${expected}" to appear in Hindi rolls`);
  }
});





