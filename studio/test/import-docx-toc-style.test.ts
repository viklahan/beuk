// @vitest-environment node
import 'fake-indexeddb/auto';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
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

/* A file's own contents list, set in Word's contents styles ("TOC 1", "toc 1" …) under a title that is a plain
   paragraph, not a heading, came into the book as text of the section before it (2026-12-08, a writer's Pages-made
   manuscript: the whole list printed inside the Preface). Beuk left a contents list out only under a "Contents"
   HEADING. A paragraph in a contents style is a contents entry by what the file says it is: it is left out, and the
   "Contents" line right above the entries goes with it. */

type Para = [style: string | null, text: string, pageBreak?: boolean];
async function docx(styles: string, paras: Para[]): Promise<Uint8Array> {
  const JSZip = (globalThis as Rec).JSZip as new () => { file: (p: string, s: string) => void; generateAsync: (o: Rec) => Promise<Uint8Array> };
  const z = new JSZip();
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  z.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>');
  z.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  z.file('word/_rels/document.xml.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>');
  z.file('word/styles.xml', '<?xml version="1.0" encoding="UTF-8"?><w:styles ' + W + '>' + styles + '</w:styles>');
  const body = paras.map(([st, s, br]) => '<w:p>' + (st ? '<w:pPr><w:pStyle w:val="' + st + '"/></w:pPr>' : '') + '<w:r>' + (br ? '<w:br w:type="page"/>' : '') + '<w:t xml:space="preserve">' + esc(s) + '</w:t></w:r></w:p>').join('');
  z.file('word/document.xml', '<?xml version="1.0" encoding="UTF-8"?><w:document ' + W + '><w:body>' + body + '</w:body></w:document>');
  return z.generateAsync({ type: 'uint8array' });
}
const style = (id: string, name: string, outline: number | null) =>
  '<w:style w:type="paragraph" w:styleId="' + id + '"><w:name w:val="' + name + '"/>' + (outline == null ? '' : '<w:pPr><w:outlineLvl w:val="' + outline + '"/></w:pPr>') + '</w:style>';
const P1 = 'Kabir was eight when he first noticed the mark on the wall, a long grey shape above his bed that looked like a dragon.';
const P2 = 'By the time the lunch bell finished ringing, Zoya had already opened her tiffin and counted the sandwiches twice.';
const P3 = 'Vihaan and Sahil had been best friends since the first day of school, and every recess followed the same ritual.';
const PF = 'These stories are for you. They began as the small things we noticed together on the way home.';
/* the shape of the writer's file: a Preface and the chapters all in one style named "Heading", outline level 1 */
const BOOK: Para[] = [
  ['Heading', 'Preface', true], ['Default', PF],
  ['Heading', 'The Patch on the Wall', true], ['Default', P1],
  ['Heading', 'The Last Slice', true], ['Default', P2],
  ['Heading', 'Simple Riches', true], ['Default', P3],
];
const STYLES = style('Default', 'Default', 9) + style('Heading', 'Heading', 0);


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

describe("a file's own contents list in Word's contents styles is left out, wherever it stands", () => {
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
    const out = await buildTestModule(HTML, epub, { roots: ['applyBookDoc', 'buildEmptyBook', 'snapshotBookDoc', 'readImportFile', 'lockPdfBytes', 'pdfExtract', 'importPdfExtracted', 'irTallyPdf', 'irTallyWrite', 'irRenderReport', 'irTallyHtmlOf'], supplied: [...new Set([...stubs, 'importLockAsk', 'cloudHeartbeat', 'localMarkDirty', 'cloudAutosaveTick', 'renderShelfList', 'cloudLoadShelf'])], what: 'import-title-contact', fileReaders: ['bulkFileToData', 'samplePicB64'], prefix: 'IMPORT_TITLE_CONTACT', fn: 'createImportTitleContact', title: "1.0's import, the title page's contact block (tests only)" });
    const code = (out.code as string).replace(/^export (const|function) /gm, '$1 ') + '\nreturn createImportTitleContact(env);';
    make = (e: Rec) => new Function('env', code)(e) as { api: Api };
  }, 180_000);

  /* A writer's manuscript header, as on prod (2026-12-08) and in Valhalla's pages-observed book: the title, the
     by-line, then the writer's name, email, phone and town on plain lines, then the dedication, then the chapters.
     Every name, address and number here is made up. */
  const LETTER = 'These stories are for you, and for the questions you never stop asking on the way home from school.';
  const TOCSTYLES = (name: string) => STYLES + style('TOC1', name, null);
  const BOOK2 = (toc: string): Para[] => [
    ['Heading', 'Preface', true], ['Default', 'My dear Mira,'], ['Default', LETTER],
    ['Default', 'Table of Contents', true],
    [toc, 'Preface'], [toc, 'The Patch on the Wall 7'], [toc, 'The Last Slice 19'], [toc, 'Simple Riches 31'],
    ['Heading', 'The Patch on the Wall', true], ['Default', P1],
    ['Heading', 'The Last Slice', true], ['Default', P2],
    ['Heading', 'Simple Riches', true], ['Default', P3],
  ];
  const flat = (c: string) => c.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

  for (const name of ['TOC 1', 'toc 1']) {
    it(`a contents list in "${name}" after the Preface is not printed in the Preface; its "Table of Contents" line goes with it`, async () => {
      const { secs, rep } = await importFile('Harbour.docx', await docx(TOCSTYLES(name), BOOK2('TOC1')));
      const pre = secs.filter((s) => s.type === 'preface');
      expect(pre.map((s) => flat(s.content))).toEqual(['My dear Mira, ' + LETTER]);
      const all = secs.map((s) => flat(s.content)).join(' | ');
      expect(all).not.toContain('Table of Contents');
      expect(all).not.toContain('Wall 7');
      expect(secs.filter((s) => s.kind === 'body').map((s) => s.title)).toEqual(['The Patch on the Wall', 'The Last Slice', 'Simple Riches']);
      expect(rep.tally.aside.contents || 0).toBeGreaterThan(0);
      expect(rep.tally.unaccounted).toBe(0);
    }, 60_000);
  }

  /* the list's title as the writer typed it: the real file's "Table of Content" (singular), Marathi, and a colon */
  for (const title of ['Table of Content', 'अनुक्रमणिका', 'In this book:']) {
    it(`the short line "${title}" right above the contents entries is the list's title, and goes with it`, async () => {
      const paras = BOOK2('TOC1').map((p): Para => (p[1] === 'Table of Contents' ? ['Default', title, true] : p));
      const { secs, rep } = await importFile('Harbour.docx', await docx(TOCSTYLES('TOC 1'), paras));
      expect(secs.filter((s) => s.type === 'preface').map((s) => flat(s.content))).toEqual(['My dear Mira, ' + LETTER]);
      expect(secs.map((s) => flat(s.content)).join(' | ')).not.toContain(title);
      expect(rep.tally.unaccounted).toBe(0);
    }, 60_000);
  }

  it('a sentence right above the contents entries is the text of the book, and stays', async () => {
    const said = 'The stories can be read in any order you like.';
    const paras = BOOK2('TOC1').map((p): Para => (p[1] === 'Table of Contents' ? ['Default', said] : p));
    const { secs } = await importFile('Harbour.docx', await docx(TOCSTYLES('TOC 1'), paras));
    expect(secs.filter((s) => s.type === 'preface').map((s) => flat(s.content))).toEqual(['My dear Mira, ' + LETTER + ' ' + said]);
  }, 60_000);
});
