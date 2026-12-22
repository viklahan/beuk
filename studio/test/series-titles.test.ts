import 'fake-indexeddb/auto';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { importBook } from '../../src/book/editor/index';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { loadClosure, loadSample, setClosureLang, setClosureT } from '../src/closure/index';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { desk } from '../src/environment/page';
import { exportReset, exportRun } from '../src/export/state';
import { styleRelease } from '../src/style/session';
import { fixtures } from './fixtures';

/* V's ruling, 2026-12-01 ("same for Four Kitchens and Salt Road", after The Lantern Coast, lantern-title.test.ts): the
   title of tests/fixtures/books/real/four-kitchens-book-one.json is "Four Kitchens" and of salt-road-book-one.json is
   "Salt Road". The gallery backups said "<name> — Book One" in meta.title. "Book One" is series information: the
   books' series fields hold it (meta.series, which both already had, and meta.seriesNumber 1). Neither book has a
   cover recipe, so there is no cover title to compare with. Their "Also by" pages link to "<name> — Book Two" and
   "— Book Three": other books' titles in the writer's own words, left as they are. */

type Rec = Record<string, unknown>;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
beforeAll(async () => {
  await loadClosure();
  await loadSample();
  setClosureT(t);
  setClosureLang('en');
});
afterEach(() => {
  desk.ydoc = null;
  exportReset();
  styleRelease();
});

const BOOKS = [
  { file: 'real/four-kitchens-book-one', title: 'Four Kitchens' },
  { file: 'real/salt-road-book-one', title: 'Salt Road' },
];
const BOOK = (name: string) =>
  structuredClone(fixtures('real').find((f) => f.name === name)!.book) as Rec & { meta: Rec; sections: Rec[] };

describe.each(BOOKS)('$title: its title is "$title", Book One of its series', ({ file, title }) => {
  it('the book details: the title, and "Book One" as the series number', () => {
    const b = BOOK(file);
    expect(b.meta.title).toBe(title);
    expect(b.meta.series).toBe(title);
    expect(b.meta.seriesNumber).toBe(1);
    expect(String(b.meta.title)).not.toMatch(/Book One/);
  });

  it('the other books\' titles in its "Also by" page are the writer\'s words, untouched', () => {
    const also = BOOK(file).sections.find((s) => s.title === 'Also by the Author');
    expect(String(also?.content)).toContain(`${title} — Book Two`);
    expect(String(also?.content)).toContain(`${title} — Book Three`);
  });

  it('the series number reaches the book 1.0 opens (bookSeriesNumber keeps 1 to 999)', () => {
    const y = new Y.Doc();
    importBook(BOOK(file), y);
    desk.ydoc = y;
    exportReset();
    expect(exportRun((cc) => (cc.getState().meta as Rec).title)).toBe(title);
    expect(exportRun((cc) => (cc.getState().meta as Rec).seriesNumber)).toBe(1);
  });
});
