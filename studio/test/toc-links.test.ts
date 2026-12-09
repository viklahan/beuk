import 'fake-indexeddb/auto';
import { beforeAll, describe, expect, it } from 'vitest';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { loadClosure, setClosureLang, setClosureT, type Closure } from '../src/closure/index';
import { arriveForExport, arrivePrint, printSerialized, PRINT_KEYS } from '../src/export/state';
import { loadPrint, type PrintClosure } from '../src/print/print';
import { exportSafe } from '../src/export/safe';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { installStandIns } from './across-fixture';
import { fixtures } from './fixtures';

/* BEUK:toclinks (V, 2026-12-08: "can the table of contents have links to relevant pages?" — in the studio preview,
   the print PDF, the Word file and the HTML export; the EPUB has linked its entries since #101).
   Only the wrapping changes: the label, its order and the dots leader are as they were, and a book without a Contents
   page in it is written byte for byte as before (its sections get no ids). */

type Rec = Record<string, unknown>;
type Api = Record<string, (...a: unknown[]) => unknown>;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
let c: Closure;
let pc: PrintClosure | null = null;
const api = () => c.api as unknown as Api;

beforeAll(async () => {
  installStandIns();
  c = await loadClosure();
  setClosureT(t);
  setClosureLang('en');
  pc = await loadPrint();
}, 180_000);

const fixture = (name: string): Rec => structuredClone(fixtures('all').find((f) => f.name === name)!.book);
function on(book: Rec): Rec {
  const st = arriveForExport(c, structuredClone(book)) as unknown as Rec;
  exportSafe(c, st as never, book);
  c.setState(st as never);
  if (pc) pc.setState(st); // print's own module takes the same state
  return st;
}
type Sec = { id: string; type: string; kind: string; title: string; included?: boolean };
/** The lantern-coast book with a Part before its first chapter: a Contents page with a part and its children. */
function withPart(): Rec {
  const b = fixture('real/lantern-coast-book-one');
  const secs = b.sections as Sec[];
  const first = secs.findIndex((s) => s.kind === 'body');
  secs.splice(first, 0, { id: 'part-one-x', type: 'part', kind: 'body', title: 'The Harbour', included: true } as Sec);
  return b;
}
/** The lantern-coast book with its title page untitled: the Contents page lists it with no words (as 1.0 lists it). */
function untitledTitlePage(): Rec {
  const b = fixture('real/lantern-coast-book-one');
  for (const s of b.sections as Sec[]) if (s.type === 'titlepage') s.title = '';
  return b;
}
const tocBlock = (html: string) => /<div class="toc">[\s\S]*?<\/ol><\/div>/.exec(html)![0];
const hrefs = (html: string) => [...tocBlock(html).matchAll(/<a class="toc-link" href="#([^"]+)">/g)].map((m) => m[1]!);
const labels = (html: string) => [...tocBlock(html).matchAll(/<span class="toc-label">([^<]*)<\/span>/g)].map((m) => m[1]!);

describe('the HTML export: each Contents entry is a link to its section', () => {
  it('every entry links to the id of the section it names, in the Contents order; labels and dots as before', () => {
    on(withPart());
    const html = String(api().buildStandaloneHtml!());
    const to = hrefs(html);
    expect(to.length).toBeGreaterThan(5);
    expect(to.length).toBe(labels(html).length); // every entry is a link
    expect(new Set(to).size).toBe(to.length);
    for (const id of to) {
      const sec = new RegExp('<section class="book-section" id="' + id + '">\\n([\\s\\S]*?)\\n</section>').exec(html);
      expect(sec, id).not.toBeNull();
    }
    // the link names the section it reaches: the entry's label is that section's heading
    const st = c.getState() as unknown as { sections: Sec[] };
    // in the book's own order (the Contents page's), the part and every chapter among them
    const bookIds = st.sections.filter((s) => s.included !== false).map((s) => 'sec-' + s.id);
    expect(to).toEqual(bookIds.filter((id) => to.includes(id)));
    for (const s of st.sections.filter((x) => x.kind === 'body' && x.included !== false)) expect(to, s.title).toContain('sec-' + s.id);
    expect(to).toContain('sec-part-one-x');
    expect(tocBlock(html)).toContain('<span class="toc-dots"></span>');
  });

  it('an entry with no words (an untitled title page) is set as text: never a link with nothing to read (V, 2026-12-09)', () => {
    on(untitledTitlePage());
    const block = tocBlock(String(api().buildStandaloneHtml!()));
    expect(labels(block)).toContain(''); // still listed, as before
    expect(block).not.toMatch(/<a class="toc-link" href="#[^"]+"><span class="toc-label"><\/span><\/a>/);
    expect(block).toMatch(/<li><span class="toc-label"><\/span><span class="toc-dots"><\/span><\/li>/);
    expect(hrefs(block).length).toBe(labels(block).filter((l) => l !== '').length); // every entry with words still links
  });

  it('a book with no Contents page, or one left out of the book, gets no ids and no links', () => {
    on(fixture('real/bookbinders-letter'));
    const plain = String(api().buildStandaloneHtml!());
    expect(plain).not.toMatch(/<section class="book-section" id=/);
    const b = fixture('real/lantern-coast-book-one');
    for (const s of b.sections as Sec[]) if (s.type === 'toc') s.included = false;
    on(b);
    const off = String(api().buildStandaloneHtml!());
    expect(off).not.toMatch(/<section class="book-section" id=/);
    expect(off).not.toContain('class="toc-link"'); // (the book stylesheet always carries its .toc-link rule)
  });
});

describe('the Word file: each Contents entry is a link to a bookmark on its section', () => {
  const documentXml = () => String((api().buildDocxFiles!() as { path: string; content: unknown }[]).find((f) => f.path === 'word/document.xml')!.content);
  const paras = (xml: string) => xml.split('\n').filter((l) => l.startsWith('<w:p>'));
  it('every entry is a hyperlink to a bookmark that opens its section\'s first paragraph; the entry\'s text as before', () => {
    on(withPart());
    const xml = documentXml();
    const ps = paras(xml);
    const entries = ps.filter((p) => p.includes('<w:hyperlink w:anchor='));
    expect(entries.length).toBeGreaterThan(5);
    for (const p of entries) {
      const name = /<w:hyperlink w:anchor="([^"]+)">/.exec(p)![1]!;
      expect(name).toMatch(/^_BeukSec\d+$/);
      const text = [...p.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((m) => m[1]).join('');
      const marked = ps.filter((q) => q.includes('<w:bookmarkStart w:id="') && q.includes('w:name="' + name + '"'));
      expect(marked, name).toHaveLength(1);
      // the bookmark is the start and end of a point, inside the paragraph, after its properties
      const bm = /<\/w:pPr><w:bookmarkStart w:id="(\d+)" w:name="([^"]+)"\/><w:bookmarkEnd w:id="(\d+)"\/>/.exec(marked[0]!);
      expect(bm, name).not.toBeNull();
      expect([bm![2], bm![3]]).toEqual([name, bm![1]]);
      // a chapter's entry reaches its Heading 1, whose words are the entry's
      if (/^Chapter /.test(text)) {
        expect(marked[0]!).toContain('<w:pStyle w:val="Heading1"/>');
        // (Word's heading writes "Chapter One: Title" where the Contents label says "Chapter One · Title", as before)
        expect([...marked[0]!.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((m) => m[1]).join('')).toBe(text.replace(' · ', ': '));
      }
    }
    // removing the links and bookmarks gives the document Beuk wrote before them
    const bare = xml.replace(/<w:hyperlink w:anchor="[^"]+">([\s\S]*?)<\/w:hyperlink>/g, '$1').replace(/<w:bookmarkStart w:id="\d+" w:name="[^"]+"\/><w:bookmarkEnd w:id="\d+"\/>/g, '');
    expect(bare).not.toContain('<w:bookmark'); // (the book's own prose may say "bookmark")
    expect(bare).not.toContain('w:anchor');
  });

  it('an entry with no words (an untitled title page) is no link: never a hyperlink with nothing to read (V, 2026-12-09)', () => {
    on(untitledTitlePage());
    const ps = paras(documentXml());
    const head = ps.findIndex((p) => p.includes('<w:pStyle w:val="Heading1"/>') && p.includes('>Contents<'));
    expect(head).toBeGreaterThanOrEqual(0);
    const entries = ps.slice(head + 1).filter((p) => !p.includes('w:pStyle')).slice(0, 12);
    const text = (p: string) => [...p.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((m) => m[1]).join('');
    const links = ps.filter((p) => p.includes('<w:hyperlink w:anchor='));
    expect(links.length).toBeGreaterThan(5);
    for (const p of links) expect(text(p), p.slice(0, 120)).not.toBe('');
    expect(entries.some((p) => text(p) === '' && !p.includes('w:hyperlink'))).toBe(true); // still listed, as before
  });

  it('a book with no Contents page in it writes no bookmark and no link', () => {
    on(fixture('real/bookbinders-letter'));
    expect(documentXml()).not.toMatch(/bookmarkStart|w:anchor=/);
    const b = fixture('real/lantern-coast-book-one');
    for (const s of b.sections as Sec[]) if (s.type === 'toc') s.included = false;
    on(b);
    expect(documentXml()).not.toMatch(/bookmarkStart|w:anchor=/);
  });
});

describe('the print interior: clickable contents, for a PDF read on screen only (V: opt-in)', () => {
  const printHtml = () => String(pc!.vars.buildPrintHtml());
  const tocHrefs = (html: string) => [...html.matchAll(/<a class="toc-link" href="(#[^"]+)">/g)].map((m) => m[1]!);
  it('off by default: the print interior carries no Contents link, as before', () => {
    expect(pc, 'print loaded').not.toBeNull();
    const st = on(withPart());
    expect(st.printTocLinks).toBe(false);
    expect(printHtml()).not.toContain('class="toc-link"');
  });
  it('on: every entry links to the print section it names, in the Contents order', () => {
    const st = on(withPart());
    st.printTocLinks = true;
    const html = printHtml();
    const hrefs = tocHrefs(html);
    expect(hrefs.length).toBeGreaterThan(5);
    const secs = st.sections as (Sec & { included?: boolean })[];
    const printed = secs.filter((s) => s.included !== false && s.type !== 'cover');
    for (const h of hrefs) {
      expect(h).toMatch(/^#ps-\d+$/);
      const k = Number(h.slice(4));
      expect(html, h).toContain(' id="ps-' + k + '"');
      expect(printed[k]!.type, h).not.toBe('toc');
    }
    // the part and every chapter are reached, in the book's order
    const targets = hrefs.map((h) => printed[Number(h.slice(4))]!.id);
    expect(targets).toContain('part-one-x');
    expect(targets).toEqual(printed.map((s) => s.id).filter((id) => targets.includes(id)));
  });
  it("the press file (the print-ready PDF's HTML) never carries them, the switch on or off", () => {
    const st = on(withPart());
    st.printTocLinks = true;
    const press = String((pc!.api.buildPrintHtmlForPress as () => string)());
    expect(press).not.toContain('class="toc-link"');
    expect(printHtml(), 'and the switch is still on after it').toContain('class="toc-link"');
  });
  it("the setting is the book's: written with the print settings and read back, a non-boolean read as off", () => {
    expect(PRINT_KEYS).toContain('printTocLinks');
    const s = arrivePrint(c, { printTocLinks: true }, {});
    expect(s.printTocLinks).toBe(true);
    expect(printSerialized(s).printTocLinks).toBe(true);
    expect(arrivePrint(c, { printTocLinks: 'yes' }, {}).printTocLinks).toBe(false);
    expect(arrivePrint(c, {}, {}).printTocLinks).toBe(false);
  });
});
