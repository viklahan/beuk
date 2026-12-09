import 'fake-indexeddb/auto';
import { beforeAll, describe, expect, it } from 'vitest';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { loadClosure, setClosureLang, setClosureT, type Closure } from '../src/closure/index';
import { arriveForExport } from '../src/export/state';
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
const api = () => c.api as unknown as Api;

beforeAll(async () => {
  installStandIns();
  c = await loadClosure();
  setClosureT(t);
  setClosureLang('en');
}, 180_000);

const fixture = (name: string): Rec => structuredClone(fixtures('all').find((f) => f.name === name)!.book);
function on(book: Rec): Rec {
  const st = arriveForExport(c, structuredClone(book)) as unknown as Rec;
  exportSafe(c, st as never, book);
  c.setState(st as never);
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

  it('a book with no Contents page in it writes no bookmark and no link', () => {
    on(fixture('real/bookbinders-letter'));
    expect(documentXml()).not.toMatch(/bookmarkStart|w:anchor=/);
    const b = fixture('real/lantern-coast-book-one');
    for (const s of b.sections as Sec[]) if (s.type === 'toc') s.included = false;
    on(b);
    expect(documentXml()).not.toMatch(/bookmarkStart|w:anchor=/);
  });
});
