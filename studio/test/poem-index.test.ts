import 'fake-indexeddb/auto';
import { beforeAll, describe, expect, it } from 'vitest';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { loadClosure, setClosureLang, setClosureT, type Closure } from '../src/closure/index';
import { arriveForExport } from '../src/export/state';
import { exportSafe } from '../src/export/safe';
import { loadPrint, type PrintClosure } from '../src/print/print';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { installStandIns } from './across-fixture';
import { fixtures } from './fixtures';

/* BEUK:firstlines — a poetry collection's contents and its Index of First Lines (Poem Mode v1.1, item 1).
   A poem is named on the Contents page, in the EPUB's navigation, in Word and in Markdown by its title, not by a chapter
   number; an untitled poem by its first line. The Index is a generated back-matter page: every poem by its first line, in
   the book language's alphabetical order, linked where the Contents page is linked. The poems were made up for the test. */

type Rec = Record<string, unknown>;
type Api = Record<string, (...a: unknown[]) => unknown>;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
let c: Closure;
let pc: PrintClosure;
const api = () => c.api as unknown as Api;

beforeAll(async () => {
  installStandIns();
  c = await loadClosure();
  setClosureT(t);
  setClosureLang('en');
  pc = (await loadPrint())!;
}, 180_000);

const sec = (id: string, kind: string, type: string, title: string, more: Rec = {}): Rec => ({ id, kind, type, title, subtitle: '', number: '', content: '', ...more });
const poem = (id: string, n: number, title: string, content: string, more: Rec = {}) => sec(id, 'body', 'chapter', title, { number: String(n), content, mode: 'verse', ...more });
const book = (sections: Rec[], language = 'en'): Rec => ({ meta: { title: 'Small Hours', author: 'A. Writer', language, bookId: 'urn:uuid:0f0e0d0c-0b0a-4908-8706-050403020101' }, sections });
function on(b: Rec) {
  const st = arriveForExport(c, structuredClone(b)) as unknown as Rec;
  exportSafe(c, st as never, b);
  c.setState(st as never);
  pc.setState(st);
  return st;
}
const COLLECTION = () => book([
  sec('stoc', 'front', 'toc', 'Contents'),
  sec('sprose', 'body', 'chapter', 'A Note', { number: '1', content: 'The book was written at night.' }),
  poem('stide', 2, 'Tide', '“The *tide* comes in[^1] on quiet feet,\nit counts the stones.\n\n[^1]: Twice a day.'),
  poem('suntitled', 3, '', 'and nobody was there\nto see it go'),
  poem('sbell', 4, 'Bell & Rope', '\n\n    Ring once, ||for Anna||, then <s>wait</s> listen.\nRing again.'),
  poem('sempty', 5, 'Not Written Yet', ''),
  poem('sout', 6, 'Left Out', 'A line nobody will find', { included: false }),
  sec('sindex', 'back', 'firstlines', 'Index of First Lines'),
]);
const files = (preset = 'generic') => Object.fromEntries((api().epubFiles!(preset) as { path: string; content: string }[]).map((f) => [f.path, String(f.content)]));

describe('a poem is listed by its title, an untitled one by its first line', () => {
  it('on the Contents page, in the EPUB navigation and NCX, in Markdown and in Word', () => {
    on(COLLECTION());
    const f = files();
    const labels = [...f['OEBPS/Text/toc.xhtml']!.matchAll(/<span class="toc-label">([^<]*)<\/span>/g)].map((m) => m[1]);
    expect(labels).toEqual(['Chapter 1 · A Note', 'Tide', 'and nobody was there', 'Bell &amp; Rope', 'Not Written Yet', 'Index of First Lines']);
    const nav = [...f['OEBPS/nav.xhtml']!.matchAll(/<a class="toc-link" href="[^"]+">([^<]*)<\/a>/g)].map((m) => m[1]);
    expect(nav).toEqual(labels);
    expect([...f['OEBPS/toc.ncx']!.matchAll(/<navLabel><text>([^<]*)<\/text>/g)].map((m) => m[1])).toEqual(labels);
    const md = String(api().buildMarkdown!());
    expect(md).toContain('- Chapter 1 · A Note\n- Tide\n- and nobody was there\n- Bell & Rope\n');
    const doc = String((api().buildDocxFiles!() as { path: string; content: string }[]).find((x) => x.path === 'word/document.xml')!.content);
    expect(doc).toMatch(/<w:hyperlink w:anchor="_BeukSec2"><w:r><w:t xml:space="preserve">Tide<\/w:t>/);
    expect(doc).not.toMatch(/_BeukSec\d+"><w:r><w:t xml:space="preserve">Chapter 2/);
  });

  it('a poem with neither a title nor a line keeps the name it had, and a prose chapter is named as ever', () => {
    on(book([poem('sx', 3, '', ''), sec('sy', 'body', 'chapter', 'Prose', { number: '4', content: 'Words.' })]));
    const [x, y] = (c.getState() as unknown as { sections: Rec[] }).sections;
    expect(c.api.contentsLabel(x)).toBe(c.api.sectionLabel(x));
    expect(c.api.contentsLabel(y)).toBe('Chapter 4 · Prose');
  });

  it('the sidebar and every other label keep the chapter number', () => {
    on(COLLECTION());
    const s = (c.getState() as unknown as { sections: Rec[] }).sections.find((x) => x.id === 'stide');
    expect(c.api.sectionLabel(s)).toBe('Chapter 2 · Tide');
  });
});

describe('the Index of First Lines', () => {
  it('lists every poem in the book by its first line, in alphabetical order past an opening quote, with its title', () => {
    on(COLLECTION());
    expect(c.api.firstLineEntries().map((e) => [e.line, e.title])).toEqual([
      ['and nobody was there', ''],
      ['Ring once, ███ ████, then wait listen.', 'Bell & Rope'],
      ['“The tide comes in on quiet feet,', 'Tide'],
    ]);
  });

  it('in the EPUB it is a linked page, each entry to the file of its poem, and the redacted words are nowhere in it', () => {
    on(COLLECTION());
    const f = files();
    const page = f['OEBPS/Text/firstlines.xhtml']!;
    const links = [...page.matchAll(/<li><a class="toc-link" href="([^"]+)"><span class="toc-label">([^<]*)<\/span><\/a>/g)].map((m) => [m[1], m[2]]);
    expect(links.map((l) => l[0])).toEqual(['chapter_03.xhtml', 'chapter_04.xhtml', 'chapter_02.xhtml']);
    for (const [href, line] of links) expect(f['OEBPS/Text/' + href], line).toBeTruthy();
    expect(page).toContain('<em class="fl-title">Bell &amp; Rope</em>');
    expect(page).toContain('<h1 class="toc-title">Index of First Lines</h1>');
    expect(page).not.toContain('Anna');
    expect(f['OEBPS/package.opf']).toContain('href="Text/firstlines.xhtml"');
  });

  it('is linked in the HTML export and in Word, set in print, and written in Markdown, also in a book without a Contents page', () => {
    const b = COLLECTION();
    (b.sections as Rec[]).shift();
    on(b);
    const html = String(api().buildStandaloneHtml!());
    expect(html).toContain('<a class="toc-link" href="#sec-stide"><span class="toc-label">“The tide comes in on quiet feet,</span></a>');
    expect(html).toContain('id="sec-stide"');
    const doc = String((api().buildDocxFiles!() as { path: string; content: string }[]).find((x) => x.path === 'word/document.xml')!.content);
    const n = /<w:hyperlink w:anchor="_BeukSec(\d+)"><w:r><w:t xml:space="preserve">“The tide/.exec(doc)![1];
    expect(doc).toContain('w:name="_BeukSec' + n + '"');
    const print = String((pc.api as unknown as Api).buildPrintHtml!());
    expect(print).toContain('<div class="toc first-lines">');
    expect(String(api().buildMarkdown!())).toContain('## Index of First Lines\n\n- and nobody was there\n');
  });

  it('is not in a book with no poem to list, and never in a new book', () => {
    on(book([sec('sp', 'body', 'chapter', 'Prose', { number: '1', content: 'Words.' }), poem('se', 2, 'Empty', ''), sec('sindex', 'back', 'firstlines', 'Index of First Lines')]));
    expect(files()['OEBPS/Text/firstlines.xhtml']).toBeUndefined();
    expect(((api().buildEmptyBook!() as Rec).sections as Rec[]).some((s) => s.type === 'firstlines')).toBe(false);
  });

  it('sorts by the language of the book: Swedish puts Å after Z, English beside A', () => {
    const poems = [poem('s1', 1, '', 'Ån rinner'), poem('s2', 2, '', 'Zebran sover'), poem('s3', 3, '', 'Boken')];
    on(book(poems, 'en'));
    expect(c.api.firstLineEntries().map((e) => e.line)).toEqual(['Ån rinner', 'Boken', 'Zebran sover']);
    on(book(poems, 'sv'));
    expect(c.api.firstLineEntries().map((e) => e.line)).toEqual(['Boken', 'Zebran sover', 'Ån rinner']);
  });

  it('is one per book, after the appendix and before the acknowledgments, and can be named', () => {
    const lib = c.api.MATTER_LIBRARY.find((g) => g.kind === 'back')!.types;
    expect(lib.slice(0, 3)).toEqual(['appendix', 'firstlines', 'acknowledgments']);
    expect((c.api as unknown as { SINGLETON_TYPES: string[] }).SINGLETON_TYPES).toContain('firstlines');
    const b = COLLECTION();
    (b.sections as Rec[]).at(-1)!.tocHeading = 'First Lines';
    on(b);
    expect(files()['OEBPS/Text/firstlines.xhtml']).toContain('<h1 class="toc-title">First Lines</h1>');
  });

  it('goes by its heading in the navigation and its own <title>, and is never nameless (EPUBCheck refuses both empty)', () => {
    for (const [heading, says] of [['', 'Index of First Lines'], ['Every First Line', 'Every First Line']] as const) {
      const b = COLLECTION();
      Object.assign((b.sections as Rec[]).at(-1)!, { title: '', tocHeading: heading });
      on(b);
      const f = files();
      expect(f['OEBPS/Text/firstlines.xhtml']).toContain('<title>' + says + '</title>');
      expect(f['OEBPS/nav.xhtml']).toContain('href="Text/firstlines.xhtml">' + says + '</a>');
    }
  });

  it('a book with no poem is written byte for byte as before: no index, no class of one, no rule', () => {
    const b = structuredClone(fixtures('all').find((f) => f.name === 'real/lantern-coast-book-one')!.book);
    on(b);
    const all = JSON.stringify(files());
    expect(all).not.toMatch(/first-lines|fl-title|firstlines/);
  });
});
