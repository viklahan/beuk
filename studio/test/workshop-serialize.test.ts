import 'fake-indexeddb/auto';
import { beforeAll, describe, expect, it } from 'vitest';
import { exportBook, importBook } from '../../src/book/editor/index';
import { readBook } from '../../src/book/read.js';
import type { BookTitleItem } from '../../src/generators/types.js';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { loadClosure, setClosureLang, setClosureT, type Closure } from '../src/closure/index';
import { arriveForExport, loadSerialize } from '../src/export/state';
import { generateDeterministic } from '../src/generators/deterministic';
import { acceptGenerated } from '../src/generators/model';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';

/* Review defect 2 (2026-12-01): 1.0's serializeBook (the shelf copy, the backup, the wrap's book) wrote `generated`
   only when names, epigraphs, frames or bindings were there, so a book that had accepted only a title, a chapter name,
   a prompt or an image prompt lost it. It now writes `generated` when any of the seven lists holds an item. */

type Rec = Record<string, unknown>;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
let c: Closure;
beforeAll(async () => {
  c = await loadClosure();
  setClosureT(t);
  setClosureLang('en');
});

describe("serializeBook keeps the Workshop's accepted items", () => {
  for (const [list, kind] of [['titles', 'titles'], ['chapters', 'chapters'], ['prompts', 'prompts'], ['imagePrompts', 'images']] as const) {
    it(`a book that accepted only ${list}: serialize, reload, and it is there`, async () => {
      const { ydoc } = importBook({ version: 1, meta: { title: 'Only One', language: 'en' }, sections: [{ id: 'sec-1', kind: 'body', type: 'chapter', title: 'One', content: 'Text.' }] });
      const item = generateDeterministic({ kind, count: 1, language: 'en', seed: 'ser-' + list }).items[0] as BookTitleItem;
      acceptGenerated(ydoc, list, item as never);
      const book = exportBook(ydoc) as Rec;
      const st = arriveForExport(c, structuredClone(book));
      c.setState(st);
      const serialize = await loadSerialize();
      const saved = serialize(c);
      expect((saved.generated as Rec | undefined)?.[list], 'serializeBook wrote it').toEqual([item]);
      const read = readBook(JSON.parse(JSON.stringify(saved)));
      expect(read.status).toBe('ok');
      if (read.status !== 'ok') return;
      const again = exportBook(importBook(read.book).ydoc) as Rec;
      expect((again.generated as Rec)[list]).toEqual([item]);
    });
  }
  it('a book without the Workshop serializes with no generated key', async () => {
    const { ydoc } = importBook({ version: 1, meta: { title: 'Plain', language: 'en' }, sections: [{ id: 'sec-1', kind: 'body', type: 'chapter', title: 'One', content: 'Text.' }] });
    const st = arriveForExport(c, structuredClone(exportBook(ydoc) as Rec));
    c.setState(st);
    const saved = (await loadSerialize())(c);
    expect('generated' in saved).toBe(false);
  });
});
