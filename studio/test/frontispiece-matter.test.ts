import 'fake-indexeddb/auto';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { exportBook, importBook } from '../../src/book/editor/index';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { loadClosure, setClosureLang, setClosureT, type Closure } from '../src/closure/index';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { desk } from '../src/environment/page';
import { exportReset, exportRun, loadSerialize } from '../src/export/state';
import { insertMatter, retype } from '../src/structure/structure';
import { imageInsertText } from '../src/pictures/scene';
import { fixtures } from './fixtures';

/* BEUK:frontismatter (V, 2026-12-01: yes to "let writers add a frontispiece and choose it again"). Until now only an
   import made a frontispiece: the type was in neither the matter library (Add a page) nor the Section type menu, so a
   writer could not add one, and a section retyped away from it could not be retyped back.

   Held here, on 1.0's own structure functions as the studio runs them (structure.ts: insertMatter, retype):
   - the frontispiece is in Add a page and the Section type menu, right after the half title;
   - added, it lands at its canonical place, after the half title and before the title page (the traditional order:
     half title, frontispiece facing the title page, title page), titled "Frontispiece" as the import titles it;
   - it is one per book, as the title page is: a second Add jumps to the one that stands (toast.pageExists);
   - a book whose frontispiece stands after its contents (Beuk's own sample, The Lantern Coast) keeps the contents
     closing the front matter: a page added there lands before the contents, never after it;
   - a frontispiece the writer made and filled with Insert Image is the imported one on the page: its EPUB page is
     byte for byte the one a frontispiece in the import's shape gives (1.0's frontBackHtml: the plate);
   - retyped to a frontispiece and back, a section keeps its text, word for word. */

type Rec = Record<string, unknown>;
type Sec = Rec & { id: string; kind: string; type: string; title: string; content: string };
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
let c: Closure;
beforeAll(async () => {
  c = await loadClosure();
  await loadSerialize();
  setClosureT(t);
  setClosureLang('en');
});
afterEach(() => {
  desk.ydoc = null;
  exportReset();
});

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const PIC = { id: 'fpchart1', name: 'harbour-chart.png', mediaType: 'image/png', ext: 'png', data: PNG };
const secs = (y: Y.Doc) => exportBook(y).sections as Sec[];
const front = (y: Y.Doc) => secs(y).filter((s) => s.kind === 'front').map((s) => s.type);
/** An empty book (1.0's buildEmptyBook) with one picture in its library and a chapter of words. */
function emptyBook(): Rec & { sections: Sec[] } {
  const b = c.api.buildEmptyBook() as Rec & { sections: Sec[] };
  b.images = [PIC];
  b.sections.find((s) => s.type === 'chapter')!.content = 'The ferry left before the light.';
  return b;
}
const open = (book: Rec) => {
  const y = new Y.Doc();
  importBook(structuredClone(book), y);
  return y;
};
/** The EPUB page (generic preset) that carries the book's one plate-full picture, its body as written. */
function platePage(book: Rec): string {
  const y = open(book);
  desk.ydoc = y;
  exportReset();
  const files = exportRun((cc) => cc.api.epubFiles('generic'))!;
  const pages = files.filter((f) => /\.xhtml$/.test(f.path) && String(f.content).includes('class="plate-full'));
  expect(pages.map((f) => f.path), 'one page carries the plate').toHaveLength(1);
  const body = /<body[^>]*>([\s\S]*)<\/body>/.exec(String(pages[0]!.content));
  return body![1]!;
}

describe('a writer can add a frontispiece and choose it again', () => {
  it('Add a page and the Section type menu offer it, right after the half title', () => {
    const lib = c.api.MATTER_LIBRARY.find((g) => g.kind === 'front')!.types;
    expect(lib.slice(lib.indexOf('halftitle'), lib.indexOf('halftitle') + 3)).toEqual(['halftitle', 'frontispiece', 'titlepage']);
    const menu = c.api.RETYPE_GROUPS.find((g) => g.kind === 'front')!.types;
    expect(menu.slice(menu.indexOf('halftitle'), menu.indexOf('halftitle') + 3)).toEqual(['halftitle', 'frontispiece', 'titlepage']);
    for (const g of c.api.RETYPE_GROUPS) if (g.kind !== 'front') expect(g.types).not.toContain('frontispiece');
    expect(c.api.SINGLETON_TYPES).toContain('frontispiece');
    expect(c.api.TYPE_TITLES.frontispiece).toBe('Frontispiece');
  });

  it('added, it stands after the half title and before the title page; a second Add goes to it, never doubles it', () => {
    const y = open(emptyBook());
    expect(front(y)).toEqual(['cover', 'halftitle', 'titlepage', 'copyright', 'epigraph', 'dedication', 'toc']);
    const toasts: string[] = [];
    const r = insertMatter(c, y, 'frontispiece', (m) => toasts.push(m));
    expect(r.wrote).toBe(true);
    expect(front(y)).toEqual(['cover', 'halftitle', 'frontispiece', 'titlepage', 'copyright', 'epigraph', 'dedication', 'toc']);
    const fp = secs(y).find((s) => s.type === 'frontispiece')!;
    expect(fp).toMatchObject({ kind: 'front', type: 'frontispiece', title: 'Frontispiece', content: '' });
    expect(r.selected).toBe(fp.id);
    expect(toasts).toEqual([t('toast.pageAdded', { name: t('import.type.frontispiece') })]);
    const before = JSON.stringify(exportBook(y));
    const again: string[] = [];
    const r2 = insertMatter(c, y, 'frontispiece', (m) => again.push(m));
    expect(r2.wrote).toBe(false);
    expect(r2.selected).toBe(fp.id);
    expect(again).toEqual([t('toast.pageExists', { name: t('import.type.frontispiece') })]);
    expect(JSON.stringify(exportBook(y))).toBe(before);
  });

  it('The Lantern Coast (its frontispiece after the contents): a page added lands before the contents; the frontispiece is one, and stays where it stands', () => {
    const lantern = fixtures('real').find((f) => f.name === 'real/lantern-coast-book-one')!;
    const y = open(lantern.book);
    expect(front(y)).toEqual(['cover', 'halftitle', 'titlepage', 'copyright', 'epigraph', 'dedication', 'toc', 'frontispiece']);
    for (const type of ['foreword', 'preface']) expect(insertMatter(c, y, type, () => undefined).wrote, type).toBe(true);
    expect(front(y)).toEqual(['cover', 'halftitle', 'titlepage', 'copyright', 'epigraph', 'dedication', 'foreword', 'preface', 'toc', 'frontispiece']);
    const fp = secs(y).find((s) => s.type === 'frontispiece')!;
    const r = insertMatter(c, y, 'frontispiece', () => undefined);
    expect(r.wrote).toBe(false);
    expect(r.selected).toBe(fp.id);
  });

  it('made by the writer and filled with Insert Image, its EPUB page is the imported frontispiece\'s, byte for byte: the plate', () => {
    // the writer's way: Add a page, then Insert Image (1.0's text for a placed picture, with the alt typed)
    const y = open(emptyBook());
    insertMatter(c, y, 'frontispiece', () => undefined);
    const mine = exportBook(y) as Rec & { sections: Sec[] };
    mine.sections.find((s) => s.type === 'frontispiece')!.content = imageInsertText(c.api, PIC, { alt: 'The harbour', caption: '', full: false });
    // the import's way: the section as the Word and EPUB imports make it, at the same place
    const theirs = structuredClone(mine);
    const fp = theirs.sections.find((s) => s.type === 'frontispiece')!;
    Object.assign(fp, { kind: 'front', type: 'frontispiece', title: 'Frontispiece', content: '![The harbour](img:' + PIC.id + ')' });
    const page = platePage(mine);
    expect(page).toContain('<div class="plate-full"><img src="../Images/');
    expect(page).toContain('alt="The harbour"');
    expect(page).toBe(platePage(theirs));
  });

  it('a chapter retyped to a frontispiece and back keeps its text and its place in the body', () => {
    const y = open(emptyBook());
    const ch = secs(y).find((s) => s.type === 'chapter')!;
    const r = retype(c, y, ch.id, 'front:frontispiece');
    expect(r.value).toBe(true);
    const asFp = secs(y).find((s) => s.id === ch.id)!;
    expect(asFp).toMatchObject({ kind: 'front', type: 'frontispiece', content: 'The ferry left before the light.' });
    // 1.0's retype into the front matter: just before the contents
    expect(front(y)).toEqual(['cover', 'halftitle', 'titlepage', 'copyright', 'epigraph', 'dedication', 'frontispiece', 'toc']);
    const back = retype(c, y, ch.id, 'body:chapter');
    expect(back.value).toBe(true);
    const again = secs(y).find((s) => s.id === ch.id)!;
    expect(again).toMatchObject({ kind: 'body', type: 'chapter', content: 'The ferry left before the light.' });
    expect(front(y)).toEqual(['cover', 'halftitle', 'titlepage', 'copyright', 'epigraph', 'dedication', 'toc']);
  });
});
