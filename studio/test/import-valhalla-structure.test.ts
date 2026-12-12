// @vitest-environment node
import 'fake-indexeddb/auto';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
// @ts-expect-error — a plain .mjs build script, no types
import { buildTestModule } from '../scripts/extract-closure.mjs';
import { ORACLE_STUBS } from './import-oracle';
import { loadMammoth } from './vendor';
import markup from '../src/generated/import-markup.json';

/* Valhalla's answer key for STRUCTURE, as a gate. The word tally checks that every word of a file arrives; it said 0
   unaccounted on 2026-12-08 while a writer's whole book came in as one Preface. These books are Beuk Valhalla's (made-up
   text, generator 1.2.0): the same story saved the way different apps save it, each with the sections it should come
   in as. Beuk's import must give exactly those sections, but for the differences listed in
   fixtures/valhalla-wild/known-differences.json, each with its reason. A new difference fails; so does a listed one
   that has gone (then the ledger is updated, never the expected list). */

type Rec = Record<string, unknown>;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
createRequire(import.meta.url)('../../client/assets/vendor/jszip.min.js');
const HTML = readFileSync(path.join(import.meta.dirname, '..', '..', 'client', 'index.html'), 'utf8');
const VENDOR = path.join(import.meta.dirname, '..', '..', 'client', 'assets', 'vendor', 'pdfjs-6.4.299');
type Api = Record<string, (...a: unknown[]) => unknown>;
let make: (env: Rec) => { api: Api };
const noop = () => undefined;
function env(): Rec {
  const e: Rec = { state: {}, toast: noop, samplePicsRequire: async () => undefined, JSZip: (globalThis as Rec).JSZip, t, UI_STRINGS: {}, getUiLang: () => 'en',
    uiLangState: { lang: 'en' }, fmtDateIntl: (d: Date) => d.toISOString(), icons: noop, cloudConfirm: async () => true, cloud: { user: null, available: false, shelf: [] },
    net: { online: false }, apiFetch: async () => null, cloudDirty: false, $: (id: string) => document.getElementById(id), document: globalThis.document, window: globalThis,
    mammoth: (globalThis as Rec).mammoth,
    /* the page loads pdf.js with script tags; here it is the vendored build already loaded in Node */
    pdfLoadLib: async () => (globalThis as Rec).pdfjsLib,
    /* a locked PDF: the writer types its password (here, the one the test locked it with) */
    importLockAsk: async (_name: string, tryOpen: (pw: string) => Promise<unknown>) => tryOpen('lantern') };
  for (const n of [...ORACLE_STUBS, 'cloudHeartbeat', 'localMarkDirty', 'cloudAutosaveTick', 'renderShelfList', 'cloudLoadShelf']) if (!(n in e)) e[n] = noop;
  return e;
}
type PdfLib = { PDFDocument: { create: () => Promise<{ addPage: (s: [number, number]) => { drawText: (s: string, o: Rec) => void }; embedFont: (f: string) => Promise<unknown>; save: () => Promise<Uint8Array> }> }; StandardFonts: Record<string, string> };
let pdfLib: PdfLib;

type Sec = { type: string; kind?: string; title: string; content: string; number?: string };
type Tally = { counted: boolean; file: number; book: number; aside: Record<string, number>; unaccounted: number; chars: { same: boolean; fileOnly: unknown[]; bookOnly: unknown[] } };
type Ms = { email: string; phone: string; address: string; legalName: string };
type Rep = { tally: Tally; items: { kind: string; before?: string; data?: Record<string, unknown> }[] };
let lastModule: { api: Api } | null = null;
async function importFile(name: string, bytes: Uint8Array | null, text = ''): Promise<{ rep: Rep; secs: Sec[]; manuscript: Ms }> {
  document.body.innerHTML = markup.summary + markup.reopen + markup.report + markup.fileInput;
  const m = make(env());
  lastModule = m;
  m.api.applyBookDoc(m.api.buildEmptyBook());
  const buf = () => { const b = bytes || new TextEncoder().encode(text); const ab = new ArrayBuffer(b.length); new Uint8Array(ab).set(b); return ab; };
  const rep = ((await m.api.readImportFile({ name, arrayBuffer: async () => buf(), text: async () => text })) as () => Rep)();
  const doc = m.api.snapshotBookDoc() as { sections: Sec[]; manuscript: Ms };
  return { rep, secs: doc.sections, manuscript: doc.manuscript };
}


describe('Valhalla structure: every file comes in with the sections Valhalla expects', () => {
  beforeAll(async () => {
    loadMammoth();
    pdfLib = (await import(/* @vite-ignore */ pathToFileURL(path.join(import.meta.dirname, '..', '..', 'node_modules', 'pdf-lib', 'cjs', 'index.js')).href)) as unknown as PdfLib;
    const g = globalThis as Rec;
    /* pdf.js loads in a Node environment (as lockcopy-pdf.test.ts loads it); the import's page is a jsdom window set up here */
    const jsdomModule = 'jsdom'; /* a computed specifier, as pdf-lib is loaded above: jsdom ships no types, and the test needs none */
    const { JSDOM } = (await import(/* @vite-ignore */ jsdomModule)) as unknown as { JSDOM: new (h: string, o?: Rec) => { window: Rec & { document: Document } } };
    const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', { pretendToBeVisual: true });
    for (const k of Object.getOwnPropertyNames(dom.window)) if (!(k in g)) { try { g[k] = dom.window[k]; } catch (e) { /* read-only */ } }
    g.document = dom.window.document;
    g.pdfjsWorker = await import(/* @vite-ignore */ pathToFileURL(path.join(VENDOR, 'pdf.worker.min.mjs')).href);
    g.pdfjsLib = await import(/* @vite-ignore */ pathToFileURL(path.join(VENDOR, 'pdf.min.mjs')).href);
    const epub = readFileSync(path.join(import.meta.dirname, '..', '..', 'src', 'book', 'epub', 'closure.ts'), 'utf8');
    const stubs = ORACLE_STUBS.filter((n) => !['applySampleBookSync', 'irOpenReport', 'bibleBookArrived', 'markWritingActivity', 'noteBookEdited'].includes(n));
    const out = await buildTestModule(HTML, epub, { roots: ['applyBookDoc', 'buildEmptyBook', 'snapshotBookDoc', 'readImportFile', 'lockPdfBytes', 'pdfExtract', 'importPdfExtracted', 'irTallyPdf', 'irTallyWrite', 'irRenderReport', 'irTallyHtmlOf'], supplied: [...new Set([...stubs, 'importLockAsk', 'cloudHeartbeat', 'localMarkDirty', 'cloudAutosaveTick', 'renderShelfList', 'cloudLoadShelf'])], what: 'import-valhalla-structure', fileReaders: ['bulkFileToData', 'samplePicB64'], prefix: 'IMPORT_VALHALLA_STRUCTURE', fn: 'createImportValhallaStructure', title: "1.0's import against Valhalla's structure (tests only)" });
    const code = (out.code as string).replace(/^export (const|function) /gm, '$1 ') + '\nreturn createImportValhallaStructure(env);';
    make = (e: Rec) => new Function('env', code)(e) as { api: Api };
  }, 180_000);

  /* Valhalla's books: the same story saved the way different apps save it, each with the structure it should come in
     with (expected.json, copied from Valhalla's manifest; PROVENANCE.md says how). */
  const ROOT = path.join(import.meta.dirname, 'fixtures', 'valhalla-wild');
  type Want = { kind: string; type: string; title: string };
  type Known = { book: string; expected: string | null; beuk: string | null; reason: string };
  const KNOWN = JSON.parse(readFileSync(path.join(ROOT, 'known-differences.json'), 'utf8')) as { differences: Known[] };
  const BOOKS = readdirSync(ROOT).filter((d) => existsSync(path.join(ROOT, d, 'expected.json'))).sort();
  const ORDER: Record<string, number> = { front: 0, body: 1, back: 2 };
  const key = (s: Want) => s.kind + ':' + s.type + ':' + s.title.replace(/\s+/g, ' ').trim();
  /* Beuk sets the title page and the contents itself, from the book's details and headings: they carry no text of the
     file, so they are not in the comparison. A file's own contents list left in the book would show as a section with
     text, which no expected entry matches. */
  const BEUK_BUILT = new Set(['titlepage', 'toc']);

  it('there is a book for every expected list, and every book is the one Valhalla wrote', () => {
    expect(BOOKS.length).toBeGreaterThanOrEqual(4);
    for (const b of BOOKS) {
      const want = JSON.parse(readFileSync(path.join(ROOT, b, 'expected.json'), 'utf8')) as { docxSha256: string; expectedSections: Want[] };
      expect(createHash('sha256').update(readFileSync(path.join(ROOT, b, 'book.docx'))).digest('hex'), b).toBe(want.docxSha256);
      expect(want.expectedSections.length, b).toBeGreaterThan(0);
    }
  });

  it('every known difference names a book that exists and gives its reason', () => {
    for (const k of KNOWN.differences) {
      expect(BOOKS, k.book).toContain(k.book);
      expect(k.expected || k.beuk, JSON.stringify(k)).toBeTruthy();
      expect(k.reason.length, JSON.stringify(k)).toBeGreaterThan(20);
    }
  });

  for (const book of BOOKS) {
    it(`${book}: Beuk's sections are Valhalla's, but for the known differences`, async () => {
      const want = JSON.parse(readFileSync(path.join(ROOT, book, 'expected.json'), 'utf8')) as { expectedSections: Want[] };
      const { secs, rep } = await importFile('book.docx', new Uint8Array(readFileSync(path.join(ROOT, book, 'book.docx'))));
      const words = (c: string) => c.split(/\s+/).filter(Boolean).length;
      const got = secs.filter((s) => words(s.content) > 0).map((s) => key({ kind: s.kind || 'body', type: s.type, title: s.title }));
      /* what Valhalla expects, with each known difference applied, in Beuk's order (front, then body, then back) */
      const mine = KNOWN.differences.filter((k) => k.book === book);
      let exp = want.expectedSections.filter((s) => !BEUK_BUILT.has(s.type)).map(key);
      for (const k of mine) {
        if (k.expected) { const i = exp.indexOf(k.expected); expect(i, 'known difference not in the expected list: ' + k.expected).toBeGreaterThanOrEqual(0); exp.splice(i, 1, ...(k.beuk ? [k.beuk] : [])); }
        else if (k.beuk) exp.push(k.beuk);
      }
      exp = exp.map((s, i) => ({ s, i })).sort((a, b) => ORDER[a.s.split(':')[0]] - ORDER[b.s.split(':')[0]] || a.i - b.i).map((x) => x.s);
      expect(got).toEqual(exp);
      expect(rep.tally.unaccounted).toBe(0);
    }, 120_000);
  }
});
