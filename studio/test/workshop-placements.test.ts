import 'fake-indexeddb/auto';
import { beforeAll, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { prosemirrorToYXmlFragment } from 'y-prosemirror';
import { bodyDoc, bodyFragment } from '../../src/book/editor/bodies.js';
import { toDoc } from '../../src/book/editor/convert.js';
import { exportBook, importBook, unwrapBackup } from '../../src/book/editor/model.js';
import { fragmentText, keyOfId, sectionByKey } from '../../src/book/editor/sections.js';
import { readBook } from '../../src/book/read.js';
import { BookV1 } from '../../src/book/schema.js';
import {
  GeneratedBookDataSchema,
  type BookTitleItem,
  type ChapterNameItem,
  type FrameItem,
  type ImagePromptItem,
  type InsertPlacement,
} from '../../src/generators/types.js';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { loadClosure, setClosureLang, setClosureT, type Closure } from '../src/closure/index';
import { arriveForExport, loadSerialize } from '../src/export/state';
import { generateDeterministic } from '../src/generators/deterministic';
import { formatFrameAsContainer } from '../src/generators/frames';
import { acceptGenerated, readGenerated } from '../src/generators/model';
import {
  applyBookTitleRecorded,
  applyChapterTitleRecorded,
  insertRecorded,
  insertStatuses,
  removeInsert,
  restoreTitle,
  TakeBackError,
  titleStatuses,
  undoTakeBack,
  wholeBlockAt,
  withoutBlock,
} from '../src/generators/placements';
import { autoSnapshot, live } from '../src/history/history';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';

/* The way back from the Workshop's writes (V, 2026-12-02: "Whatever we insert in the chapter from Workshop should also
   be deleted from the chapter from Workshop"): studio/src/generators/placements.ts. Each insert and each applied title
   is recorded on its saved item, in the book; the record survives the book's own round trips; the take-back removes
   exactly what was inserted (never the writer's words) and Undo puts text and record back. */

type Rec = Record<string, unknown>;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
let c: Closure;
beforeAll(async () => {
  c = await loadClosure();
  setClosureT(t);
  setClosureLang('en');
});

function book(): Y.Doc {
  const res = readBook({
    version: 1,
    meta: { title: 'The Salt Ledger', subtitle: 'A Harbour Tale', author: 'A. Writer', lang: 'en' },
    sections: [
      { id: 'sec-ch1', type: 'chapter', title: 'Harbour Morning', content: 'Elena crossed the quay before dawn.\n\nThe gulls were loud.' },
      { id: 'sec-ch2', type: 'chapter', title: 'The Second Tide', subtitle: 'Low water', content: 'Elena checked the barometer.' },
    ],
  });
  if (res.status !== 'ok') throw new Error('fixture did not read');
  return importBook(res.book).ydoc;
}
const text = (ydoc: Y.Doc, id: string) => fragmentText(bodyFragment(ydoc, keyOfId(ydoc, id)!)!);
const sec = (ydoc: Y.Doc, id: string) => sectionByKey(ydoc, keyOfId(ydoc, id)!) as Y.Map<unknown>;
const field = (ydoc: Y.Doc, id: string, f: string) => sec(ydoc, id).get(f);
const one = <T>(req: Parameters<typeof generateDeterministic>[0]): T => generateDeterministic(req).items[0] as T;
const frame = () => one<FrameItem>({ kind: 'frames', count: 1, language: 'en', frameKind: 'telegram', seed: 'pl-fr' });
const image = () => one<ImagePromptItem>({ kind: 'images', count: 1, language: 'en', imageUse: 'cover', imageMedium: 'woodcut', seed: 'pl-img' });
const chapterName = () => one<ChapterNameItem>({ kind: 'chapters', count: 1, language: 'en', chapterStyle: 'classic', seed: 'pl-ch' });
const bookTitle = (seed = 'pl-bt') => one<BookTitleItem>({ kind: 'titles', count: 1, language: 'en', titleStyle: 'literary', seed });
const itemOf = <T>(ydoc: Y.Doc, list: 'frames' | 'imagePrompts' | 'chapters' | 'titles', id: string) =>
  ((readGenerated(ydoc)[list] ?? []) as unknown as (T & { id: string })[]).find((x) => x.id === id)!;
const brief = (img: ImagePromptItem) => `::: note Illustration brief: ${img.title}\nCover · Woodcut · Aspect ratio: ${img.aspectRatio}\n${img.prompt}\nAlt text: ${img.altText}\n:::`;

describe('the record', () => {
  it('an insert records the chapter and the exact block it gained; an item without records stays without', () => {
    const ydoc = book();
    const fr = frame(), img = image();
    acceptGenerated(ydoc, 'frames', fr);
    acceptGenerated(ydoc, 'imagePrompts', img);
    const block = formatFrameAsContainer(fr, 'Telegram');
    const rec = insertRecorded(ydoc, 'frames', fr.id, 'sec-ch1', block)!;
    expect(rec).toEqual({ kind: 'insert', sectionId: 'sec-ch1', text: block });
    expect(text(ydoc, 'sec-ch1').endsWith('\n\n' + block)).toBe(true);
    expect(itemOf<FrameItem>(ydoc, 'frames', fr.id).placements).toEqual([rec]);
    expect('placements' in itemOf<ImagePromptItem>(ydoc, 'imagePrompts', img.id)).toBe(false);
    // into a second chapter: a second record
    insertRecorded(ydoc, 'imagePrompts', img.id, 'sec-ch2', brief(img));
    insertRecorded(ydoc, 'imagePrompts', img.id, 'sec-ch1', brief(img));
    expect(itemOf<ImagePromptItem>(ydoc, 'imagePrompts', img.id).placements!.map((p) => (p as InsertPlacement).sectionId)).toEqual(['sec-ch2', 'sec-ch1']);
    // accepting the same item again keeps its records
    acceptGenerated(ydoc, 'frames', fr);
    expect(itemOf<FrameItem>(ydoc, 'frames', fr.id).placements).toEqual([rec]);
  });

  it('an applied title records before and after; an apply that changes nothing records nothing', () => {
    const ydoc = book();
    const ch = { ...chapterName(), subtitle: 'At the quay' };
    const bt = { ...bookTitle(), subtitle: null };
    acceptGenerated(ydoc, 'chapters', ch);
    acceptGenerated(ydoc, 'titles', bt);
    const pc = applyChapterTitleRecorded(ydoc, 'sec-ch2', ch)!;
    expect(pc).toEqual({ kind: 'chapterTitle', sectionId: 'sec-ch2', titleBefore: 'The Second Tide', titleAfter: ch.title, subtitleBefore: 'Low water', subtitleAfter: 'At the quay' });
    const pb = applyBookTitleRecorded(ydoc, bt)!;
    expect(pb).toEqual({ kind: 'bookTitle', titleBefore: 'The Salt Ledger', titleAfter: bt.title });
    expect(applyBookTitleRecorded(ydoc, bt)).toBeNull();
    expect(itemOf<BookTitleItem>(ydoc, 'titles', bt.id).placements).toEqual([pb]);
    expect(itemOf<ChapterNameItem>(ydoc, 'chapters', ch.id).placements).toEqual([pc]);
  });

  it('survives the book’s round trips: export and import, serializeBook and the backup file, the schemas', async () => {
    const ydoc = book();
    const fr = frame(), ch = chapterName(), bt = bookTitle();
    for (const [l, it] of [['frames', fr], ['chapters', ch], ['titles', bt]] as const) acceptGenerated(ydoc, l, it as never);
    insertRecorded(ydoc, 'frames', fr.id, 'sec-ch1', formatFrameAsContainer(fr, 'Telegram'));
    applyChapterTitleRecorded(ydoc, 'sec-ch1', ch);
    applyBookTitleRecorded(ydoc, bt);
    const g = readGenerated(ydoc);
    expect(g.frames![0]!.placements!.length).toBe(1);
    expect(g.chapters![0]!.placements!.length).toBe(1);
    expect(g.titles![0]!.placements!.length).toBe(1);
    // the generators' own schema keeps the field (zod's default strips what it does not know)
    expect(GeneratedBookDataSchema.parse(g)).toEqual(g);
    // the Yjs model: exported, imported again
    const out = exportBook(ydoc) as Rec;
    expect(out.generated).toEqual(g);
    expect(readGenerated(importBook(out as never).ydoc)).toEqual(g);
    // 1.0's serializeBook (the shelf copy, the backup, the wrap's book), then the backup file read back
    c.setState(arriveForExport(c, structuredClone(out)));
    const saved = (await loadSerialize())(c);
    expect(saved.generated).toEqual(g);
    const backup = JSON.parse(JSON.stringify({ format: 'beuk-backup', version: 1, exportedAt: '2026-12-02T00:00:00.000Z', book: saved }));
    const read = readBook(unwrapBackup(backup));
    expect(read.status).toBe('ok');
    if (read.status !== 'ok') return;
    expect(BookV1.parse(read.book).generated).toEqual(g);
    expect(readGenerated(importBook(read.book).ydoc)).toEqual(g);
  });
});

describe("the History snapshot's kind", () => {
  /* Found 2026-12-02: 1.0's normalizeHistory (and the reader, src/book/read.ts, and the schema) knew no Workshop kind, so
     "wsrename" and "wsremove" became null on the next read of History: shown without their name, and kept as if the
     writer had named them. The Workshop's three kinds now survive both reads. */
  for (const kind of ['wsrename', 'wsremove', 'wstakeback', 'wsepigraph']) {
    it(`"${kind}" survives History's next read and the book's reader`, () => {
      const ydoc = book();
      expect(autoSnapshot(c, ydoc, kind, false)?.auto).toBe(kind);
      expect(live(c, ydoc).state.history.map((h) => h.auto)).toEqual([kind]);
      const read = readBook(JSON.parse(JSON.stringify(exportBook(ydoc))));
      expect(read.status).toBe('ok');
      if (read.status === 'ok') expect((read.book.history as { auto?: unknown }[]).map((h) => h.auto)).toEqual([kind]);
    });
  }
});

describe('finding the exact block', () => {
  const B = '::: insert Telegram\nTo: X\n:::';
  it('found once, edited, deleted, there twice, and only as a whole block', () => {
    expect(wholeBlockAt(`One.\n\n${B}`, B)).toEqual([6]);
    expect(wholeBlockAt(`One.\n\n${B}\n\nTwo.`, B)).toEqual([6]);
    expect(wholeBlockAt(B, B)).toEqual([0]);
    expect(wholeBlockAt(`One.\n\n${B.replace('X', 'Y')}`, B)).toEqual([]);
    expect(wholeBlockAt('One.', B)).toEqual([]);
    expect(wholeBlockAt(`${B}\n\nOne.\n\n${B}`, B).length).toBe(2);
    expect(wholeBlockAt(`One.${B}`, B)).toEqual([]);
    expect(wholeBlockAt(`${B} more`, B)).toEqual([]);
  });
  it('takes the block and one blank line, nothing else', () => {
    expect(withoutBlock(`One.\n\n${B}`, 6, B)).toBe('One.');
    expect(withoutBlock(`One.\n\n${B}\n\nTwo.`, 6, B)).toBe('One.\n\nTwo.');
    expect(withoutBlock(`${B}\n\nTwo.`, 0, B)).toBe('Two.');
    expect(withoutBlock(B, 0, B)).toBe('');
  });
  it('the statuses: present, changed (edited or deleted), many, gone', () => {
    const ydoc = book();
    const fr = frame();
    acceptGenerated(ydoc, 'frames', fr);
    const block = formatFrameAsContainer(fr, 'Telegram');
    insertRecorded(ydoc, 'frames', fr.id, 'sec-ch1', block);
    const st = () => insertStatuses(ydoc, itemOf<FrameItem>(ydoc, 'frames', fr.id)).map((s) => s.state);
    expect(st()).toEqual(['present']);
    const key = keyOfId(ydoc, 'sec-ch1')!;
    const orig = text(ydoc, 'sec-ch1');
    // edited by the writer: one word of the block changed
    replaceText(ydoc, key, orig.replace(fr.fields[0]!.value, fr.fields[0]!.value + ' (edited)'));
    expect(st()).toEqual(['changed']);
    // deleted by the writer
    replaceText(ydoc, key, 'Elena crossed the quay before dawn.\n\nThe gulls were loud.');
    expect(st()).toEqual(['changed']);
    // there twice
    replaceText(ydoc, key, orig + '\n\n' + block);
    expect(st()).toEqual(['many']);
    expect(() => removeInsert(ydoc, 'frames', fr.id, 'sec-ch1', block)).toThrow(TakeBackError);
    expect(text(ydoc, 'sec-ch1')).toBe(orig + '\n\n' + block);
  });
});

/** The writer's own edit of a chapter's text, written as the chapter operations write it. */
function replaceText(ydoc: Y.Doc, key: string, s: string): void {
  bodyDoc(ydoc, key)!.transact(() => prosemirrorToYXmlFragment(toDoc(s), bodyFragment(ydoc, key)!));
}

describe('taking it back', () => {
  it('removing an inserted document gives the chapter back byte for byte; Undo puts block and record back', () => {
    const ydoc = book();
    const fr = frame();
    acceptGenerated(ydoc, 'frames', fr);
    const pre = text(ydoc, 'sec-ch1');
    const block = formatFrameAsContainer(fr, 'Telegram');
    insertRecorded(ydoc, 'frames', fr.id, 'sec-ch1', block);
    const inserted = text(ydoc, 'sec-ch1');
    const recs = itemOf<FrameItem>(ydoc, 'frames', fr.id).placements;
    const tb = removeInsert(ydoc, 'frames', fr.id, 'sec-ch1', block);
    expect(text(ydoc, 'sec-ch1')).toBe(pre);
    expect('placements' in itemOf<FrameItem>(ydoc, 'frames', fr.id)).toBe(false);
    expect(undoTakeBack(tb)).toBe(true);
    expect(text(ydoc, 'sec-ch1')).toBe(inserted);
    expect(itemOf<FrameItem>(ydoc, 'frames', fr.id).placements).toEqual(recs);
  });

  it('an image brief in a chapter with words after it: only the block goes, the words after stay', () => {
    const ydoc = book();
    const img = image();
    acceptGenerated(ydoc, 'imagePrompts', img);
    insertRecorded(ydoc, 'imagePrompts', img.id, 'sec-ch2', brief(img));
    const key = keyOfId(ydoc, 'sec-ch2')!;
    replaceText(ydoc, key, text(ydoc, 'sec-ch2') + '\n\nThe writer went on.');
    removeInsert(ydoc, 'imagePrompts', img.id, 'sec-ch2', brief(img));
    expect(text(ydoc, 'sec-ch2')).toBe('Elena checked the barometer.\n\nThe writer went on.');
  });

  it('Undo refuses when the chapter changed after the removal, and writes nothing', () => {
    const ydoc = book();
    const fr = frame();
    acceptGenerated(ydoc, 'frames', fr);
    const block = formatFrameAsContainer(fr, 'Telegram');
    insertRecorded(ydoc, 'frames', fr.id, 'sec-ch1', block);
    const tb = removeInsert(ydoc, 'frames', fr.id, 'sec-ch1', block);
    replaceText(ydoc, keyOfId(ydoc, 'sec-ch1')!, text(ydoc, 'sec-ch1') + '\n\nNew words.');
    const now = text(ydoc, 'sec-ch1');
    expect(undoTakeBack(tb)).toBe(false);
    expect(text(ydoc, 'sec-ch1')).toBe(now);
    expect('placements' in itemOf<FrameItem>(ydoc, 'frames', fr.id)).toBe(false);
  });

  it('restoring a chapter title puts back title and subtitle; Undo applies them again', () => {
    const ydoc = book();
    const ch = { ...chapterName(), subtitle: 'At the quay' };
    acceptGenerated(ydoc, 'chapters', ch);
    const p = applyChapterTitleRecorded(ydoc, 'sec-ch2', ch)!;
    expect(titleStatuses(ydoc, itemOf<ChapterNameItem>(ydoc, 'chapters', ch.id)).map((s) => s.state)).toEqual(['applies']);
    const tb = restoreTitle(ydoc, 'chapters', ch.id, p);
    expect([field(ydoc, 'sec-ch2', 'title'), field(ydoc, 'sec-ch2', 'subtitle')]).toEqual(['The Second Tide', 'Low water']);
    expect('placements' in itemOf<ChapterNameItem>(ydoc, 'chapters', ch.id)).toBe(false);
    expect(undoTakeBack(tb)).toBe(true);
    expect([field(ydoc, 'sec-ch2', 'title'), field(ydoc, 'sec-ch2', 'subtitle')]).toEqual([ch.title, 'At the quay']);
    expect(itemOf<ChapterNameItem>(ydoc, 'chapters', ch.id).placements).toEqual([p]);
  });

  it('a subtitle the writer changed since stays; a chapter that had no subtitle loses the applied one', () => {
    const ydoc = book();
    const ch = { ...chapterName(), subtitle: 'At the quay' };
    acceptGenerated(ydoc, 'chapters', ch);
    const p1 = applyChapterTitleRecorded(ydoc, 'sec-ch2', ch)!;
    sec(ydoc, 'sec-ch2').set('subtitle', 'My own');
    restoreTitle(ydoc, 'chapters', ch.id, p1);
    expect([field(ydoc, 'sec-ch2', 'title'), field(ydoc, 'sec-ch2', 'subtitle')]).toEqual(['The Second Tide', 'My own']);
    const p2 = applyChapterTitleRecorded(ydoc, 'sec-ch1', ch)!;
    expect(p2.subtitleBefore).toBeNull();
    restoreTitle(ydoc, 'chapters', ch.id, p2);
    expect(field(ydoc, 'sec-ch1', 'title')).toBe('Harbour Morning');
    expect(sec(ydoc, 'sec-ch1').has('subtitle')).toBe(false);
  });

  it('a title renamed since is not restored: the status says changed and a restore is refused', () => {
    const ydoc = book();
    const ch = chapterName();
    acceptGenerated(ydoc, 'chapters', ch);
    const p = applyChapterTitleRecorded(ydoc, 'sec-ch1', ch)!;
    sec(ydoc, 'sec-ch1').set('title', 'Writer’s own');
    expect(titleStatuses(ydoc, itemOf<ChapterNameItem>(ydoc, 'chapters', ch.id)).map((s) => s.state)).toEqual(['changed']);
    expect(() => restoreTitle(ydoc, 'chapters', ch.id, p)).toThrow(TakeBackError);
    expect(field(ydoc, 'sec-ch1', 'title')).toBe('Writer’s own');
  });

  it('restoring the book title, and Undo', () => {
    const ydoc = book();
    const bt = { ...bookTitle('pl-bt2'), subtitle: 'New sub' };
    acceptGenerated(ydoc, 'titles', bt);
    const p = applyBookTitleRecorded(ydoc, bt)!;
    const metaOf = () => {
      const m = exportBook(ydoc).meta as Rec;
      return [m.title, m.subtitle];
    };
    expect(metaOf()).toEqual([bt.title, 'New sub']);
    const tb = restoreTitle(ydoc, 'titles', bt.id, p);
    expect(metaOf()).toEqual(['The Salt Ledger', 'A Harbour Tale']);
    expect(undoTakeBack(tb)).toBe(true);
    expect(metaOf()).toEqual([bt.title, 'New sub']);
    expect(itemOf<BookTitleItem>(ydoc, 'titles', bt.id).placements).toEqual([p]);
  });
});
