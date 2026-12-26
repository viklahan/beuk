import 'fake-indexeddb/auto';
import { beforeAll, describe, expect, it } from 'vitest';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { loadClosure, setClosureLang, setClosureT, type Closure } from '../src/closure/index';
import { arriveForExport } from '../src/export/state';
import { loadPrint, type PrintClosure } from '../src/print/print';
import { exportSafe } from '../src/export/safe';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { installStandIns } from './across-fixture';
import { fixtures } from './fixtures';

/* BEUK:tocnumbers (V, 2026-12-26) — every printed Contents page gives each entry its page. The studio leaves the room for
   the number and names the section; the renderer writes it in (tests/print-contents.test.ts). A book whose page numbers are
   off, a book with no Contents page, the Index of First Lines and every other output are as they were. */

type Rec = Record<string, unknown>;
type Sec = { id: string; type: string; kind: string; title: string; included?: boolean };
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
let c: Closure;
let pc: PrintClosure;

beforeAll(async () => {
  installStandIns();
  c = await loadClosure();
  setClosureT(t);
  setClosureLang('en');
  pc = await loadPrint();
}, 180_000);

function on(over: Rec = {}, change?: (secs: Sec[]) => void): Rec {
  const book = structuredClone(fixtures('all').find((f) => f.name === 'real/lantern-coast-book-one')!.book) as Rec;
  change?.(book.sections as Sec[]);
  const st = arriveForExport(c, structuredClone(book)) as unknown as Rec;
  exportSafe(c, st as never, book);
  Object.assign(st, over);
  c.setState(st as never);
  pc.setState(st);
  return st;
}
const withPart = (secs: Sec[]) => { secs.splice(secs.findIndex((s) => s.kind === 'body'), 0, { id: 'part-one-x', type: 'part', kind: 'body', title: 'The Harbour', included: true }); };
const press = () => String((pc.api.buildPrintHtmlForPress as () => string)());
const print = () => String(pc.vars.buildPrintHtml());
const slots = (html: string) => [...html.matchAll(/<li([^>]*)>(?:<a [^>]*>)?<span class="toc-label">([^<]*)<\/span>(?:<\/a>)?<span class="toc-dots"><\/span><span class="toc-no" data-for="(ps-\d+)"><\/span><\/li>/g)];

describe('the printed Contents page has room for each entry\'s page number', () => {
  it('every entry, a part and its chapters among them, names the section it lists', () => {
    on({}, withPart);
    const html = press(), got = slots(html);
    expect(got.length).toBeGreaterThan(5);
    expect(got.length).toBe((html.match(/class="toc-dots"/g) ?? []).length); // none is left out
    expect(got.some((m) => m[1]!.includes('toc-child'))).toBe(true);
    // the k-th print section is the k-th section in print; the entry's words are its title's
    const at = new Map([...html.matchAll(/<section class="print-sec[^"]*" id="(ps-\d+)"[^>]*>([\s\S]*?)<\/section>/g)].map((m) => [m[1]!, m[2]!.replace(/<[^>]+>/g, '')]));
    expect(new Set(got.map((m) => m[3])).size).toBe(got.length);
    for (const m of got) expect(at.has(m[3]!), m[2]).toBe(true);
    for (const m of got.filter((x) => x[2]!.includes(' · '))) expect(at.get(m[3]!), m[2]).toContain(m[2]!.split(' · ')[1]!);
    expect(html).toContain('.toc-no { display: none; }'); // unfilled, it takes no room
  });

  it('the print with links has the same room, and its links', () => {
    on({ printTocLinks: true });
    const got = slots(print());
    expect(got.length).toBeGreaterThan(5);
    for (const m of got) expect(m[0]).toContain(`href="#${m[3]}"`);
  });

  it('with page numbers off, or no Contents page in the book, print knows nothing of it', () => {
    on({ printFolio: 'none' });
    expect(press()).not.toContain('toc-no');
    on({}, (secs) => { for (const s of secs) if (s.type === 'toc') s.included = false; });
    expect(press()).not.toContain('toc-no');
  });

  it('the rest of the print file is what it was: without the room and its rules it is the file with no numbers', () => {
    on();
    const html = press();
    const bare = html.replace(/<span class="toc-no"[^>]*><\/span>/g, '').split('\n').filter((l) => !/^\.toc-(no|list li:has\(> \.toc-no)/.test(l)).join('\n');
    expect(bare).not.toContain('toc-no');
    on({ printFolio: 'none' });
    // (the folio's own rules aside, the two files are one)
    const body = (h: string) => h.slice(h.indexOf('<body'));
    expect(body(bare)).toBe(body(press()));
  });

  it('the EPUB, the HTML, the Word file and the Index of First Lines have none of it', () => {
    const sec = (id: string, kind: string, type: string, title: string, more: Rec = {}): Rec => ({ id, kind, type, title, subtitle: '', number: '', content: '', ...more });
    const book = { meta: { title: 'Small Hours', author: 'A. Writer', language: 'en', bookId: 'urn:uuid:0f0e0d0c-0b0a-4908-8706-050403020101' }, sections: [
      sec('stoc', 'front', 'toc', 'Contents'),
      sec('stide', 'body', 'chapter', 'Tide', { number: '1', mode: 'verse', content: 'The tide comes in on quiet feet,\nit counts the stones.' }),
      sec('sindex', 'back', 'firstlines', 'Index of First Lines'),
    ] };
    const st = arriveForExport(c, structuredClone(book)) as unknown as Rec;
    exportSafe(c, st as never, book as never);
    c.setState(st as never);
    pc.setState(st);
    const api = c.api as unknown as Record<string, (...a: unknown[]) => unknown>;
    for (const out of [api.epubFiles!('generic'), api.buildStandaloneHtml!(), api.buildDocxFiles!()]) expect(JSON.stringify(out)).not.toContain('toc-no');
    const html = press();
    expect(slots(html).map((m) => m[3])).toEqual(['ps-1', 'ps-2']);
    const index = /<div class="toc first-lines">[\s\S]*?<\/ol><\/div>/.exec(html)![0];
    expect(index).toContain('<span class="toc-dots"></span> <em class="fl-title">Tide</em></li>');
    expect(index).not.toContain('toc-no');
  });

  it('a title that begins with a number stays whole beside the English "Chapter" of a right-to-left book', () => {
    const title = '\u06F3 \u062F\u0646 \u06A9\u06CC \u0645\u06C1\u0644\u062A';
    const name = (language: string, words: string) => {
      const st = on() as { meta: Rec; sections: Sec[] };
      st.meta.language = language;
      const ch = st.sections.find((x) => x.type === 'chapter')!;
      ch.title = words;
      return (c.api as unknown as { contentsLabel: (x: Sec) => string }).contentsLabel(ch);
    };
    expect(name('ur', title)).toMatch(new RegExp('^Chapter .+ \u00B7 \u200F' + title + '$'));
    // no mark where nothing would move: a title that begins with a letter, or a book that runs left to right
    expect(name('ur', title.slice(2))).not.toContain('\u200F');
    expect(name('en', '3 Days')).not.toContain('\u200F');
  });
});
