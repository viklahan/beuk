import 'fake-indexeddb/auto';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { importBook } from '../../src/book/editor/index';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { loadClosure, loadSample, setClosureLang, setClosureT, type Closure, type EbookAudit, type EpubFile } from '../src/closure/index';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { desk } from '../src/environment/page';
import { exportReset, exportRun } from '../src/export/state';
import { buildSample } from '../src/sample/sample';
import { styleRelease } from '../src/style/session';
import { fixtures } from './fixtures';

/* V's ruling, 2026-12-01: The Lantern Coast's title is "The Lantern Coast". The KDP eBook card found its cover title
   ("The Lantern Coast", the cover recipe's) did not match its book details ("The Lantern Coast — Book One"). The book
   is tests/fixtures/books/real/lantern-coast-book-one.json, a slimmed gallery backup (sim05, b035); 1.0's bundled sample
   (buildSampleBook), which 2.0's sample is, already says "The Lantern Coast". "Book One" is series information: the
   book's series fields hold it (meta.series "The Lantern Coast", meta.seriesNumber 1), not its title. */

type Rec = Record<string, unknown>;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
let c: Closure;
beforeAll(async () => {
  c = await loadClosure();
  await loadSample();
  setClosureT(t);
  setClosureLang('en');
});
afterEach(() => {
  desk.ydoc = null;
  exportReset();
  styleRelease();
});
const LANTERN = () => structuredClone(fixtures('real').find((f) => f.name === 'real/lantern-coast-book-one')!.book) as Rec & { meta: Rec; coverRecipe: Rec };

describe('The Lantern Coast: its title is "The Lantern Coast", Book One of its series', () => {
  it('the book details: the title, and "Book One" as the series number', () => {
    const b = LANTERN();
    expect(b.meta.title).toBe('The Lantern Coast');
    expect(b.meta.series).toBe('The Lantern Coast');
    expect(b.meta.seriesNumber).toBe(1);
    expect(String(b.meta.title)).not.toMatch(/Book One/);
    // the same title as its own cover and as 1.0's bundled sample
    expect(b.coverRecipe.title).toBe(b.meta.title);
    expect(buildSample(c, null).meta.title).toBe(b.meta.title);
  });

  it('the KDP card: its cover words match its book details, and its file matches them', () => {
    const y = new Y.Doc();
    importBook(LANTERN(), y);
    desk.ydoc = y;
    exportReset();
    const a = exportRun((cc) => cc.api.ebookAuditFiles('kdp', cc.api.epubFiles('kdp') as EpubFile[], cc.api.ebookContext('kdp') as Rec) as EbookAudit)!;
    const row = (id: string) => a.rows.find((r) => r.id === id)!;
    expect(row('coverText').status, row('coverText').evidence).toBe('pass');
    expect(row('fileMatch').status, row('fileMatch').evidence).toBe('pass');
    // the series number reaches the book 1.0 opens (bookSeriesNumber keeps 1 to 999)
    expect(exportRun((cc) => (cc.getState().meta as Rec).seriesNumber)).toBe(1);
  });
});
