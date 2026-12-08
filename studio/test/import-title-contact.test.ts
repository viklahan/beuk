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

/* A title page that ends in the writer's contact lines (their name, email, phone and town, as a manuscript header
   has them) had those lines set as the book's Dedication, with the real dedication after them: the importer's
   title-page rule stopped at the first line it had no name for, and the "60 words or fewer before the first heading"
   rule made the rest a Dedication (2026-12-08, a writer's manuscript on prod; Valhalla's pages-observed book does the
   same). A writer exporting that book would print their phone number as a dedication. */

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


describe('a contact block on the title page goes to the manuscript details, not into the book', () => {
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
  const TITLE_PAGE: Para[] = [
    ['Default', 'The Harbour Ledger'], ['Default', 'By Ada Quill'],
    ['Default', 'Ada Quill'], ['Default', 'ada.quill@example.invalid'], ['Default', '+44 20 7946 0958'], ['Default', 'Portsalt, Kernow'],
    ['Default', 'For the ferrymen,', true], ['Default', 'who never once asked where we were going.'],
  ];
  const CHAPTERS: Para[] = [
    ['Heading', 'The Patch on the Wall', true], ['Default', P1],
    ['Heading', 'The Last Slice', true], ['Default', P2],
    ['Heading', 'Simple Riches', true], ['Default', P3],
  ];
  const NAME = 'The Harbour Ledger.docx';

  it('the email and the phone line are not set as a page of the book; the dedication is only the dedication', async () => {
    const { secs, rep } = await importFile(NAME, await docx(STYLES, [...TITLE_PAGE, ...CHAPTERS]));
    const inBook = secs.map((s) => s.content).join('\n');
    expect(inBook).not.toContain('ada.quill@example.invalid');
    expect(inBook).not.toContain('7946 0958');
    expect(inBook).not.toContain('Portsalt');
    const ded = secs.filter((s) => s.type === 'dedication' && s.content.trim());
    expect(ded.map((s) => s.content.replace(/\s+/g, ' ').trim())).toEqual(['For the ferrymen, who never once asked where we were going.']);
    expect(secs.filter((s) => s.kind === 'body').map((s) => s.title)).toEqual(['The Patch on the Wall', 'The Last Slice', 'Simple Riches']);
    expect(rep.tally.unaccounted).toBe(0);
    /* the lines taken are the writer's own and stay in sight: the import report lists them with the title page */
    const lifted = rep.items.filter((i) => i.kind === 'lifted').map((i) => String((i.data as Rec | undefined)?.text || '')).join(' | ');
    for (const l of ['Ada Quill', 'ada.quill@example.invalid', '+44 20 7946 0958', 'Portsalt, Kernow']) expect(lifted).toContain(l);
  }, 60_000);

  it('a two-word "For …" line that opens the dedication stays in the dedication (a real file, 2026-12-08: it went out with the title page)', async () => {
    /* the shape of a writer's file: the contact block, empty lines, then on its own page "For Mira" (no comma) and two
       more short lines, then a page headed Preface; every word here is made up */
    const tp: Para[] = [
      ...TITLE_PAGE.slice(0, 6), ['Default', ''], ['Default', ''], ['Default', ''],
      ['Default', 'For Mira', true], ['Default', 'You are the lighthouse I steer my evenings by'], ['Default', 'With all my love, always'],
      ['Heading', 'Preface', true], ['Default', 'My dear Mira,'], ['Default', P1],
    ];
    const { secs, rep } = await importFile(NAME, await docx(STYLES, [...tp, ...CHAPTERS]));
    const ded = secs.filter((s) => s.type === 'dedication' && s.content.trim()).map((s) => s.content.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
    expect(ded).toEqual(['For Mira You are the lighthouse I steer my evenings by With all my love, always']);
    const lifted = rep.items.filter((i) => i.kind === 'lifted').map((i) => String((i.data as Rec | undefined)?.text || '')).join(' | ');
    expect(lifted).not.toContain('For Mira');
    expect(rep.tally.unaccounted).toBe(0);
  }, 60_000);

  it('the email and the phone go to the manuscript details, as the file wrote them', async () => {
    const { manuscript } = await importFile(NAME, await docx(STYLES, [...TITLE_PAGE, ...CHAPTERS]));
    expect(manuscript.email).toBe('ada.quill@example.invalid');
    expect(manuscript.phone).toBe('+44 20 7946 0958');
  }, 60_000);

  it('labelled lines ("Email:", "Tel.") are read the same way', async () => {
    const tp: Para[] = TITLE_PAGE.map(([s, x, b]) => [s, x === 'ada.quill@example.invalid' ? 'Email: ada.quill@example.invalid' : x === '+44 20 7946 0958' ? 'Tel. +44 20 7946 0958' : x, b] as Para);
    const { secs, manuscript } = await importFile(NAME, await docx(STYLES, [...tp, ...CHAPTERS]));
    expect(secs.map((s) => s.content).join('\n')).not.toContain('example.invalid');
    expect(manuscript.email).toBe('ada.quill@example.invalid');
    expect(manuscript.phone).toBe('+44 20 7946 0958');
  }, 60_000);

  it('an email or a number inside the story stays in the story, word for word', async () => {
    const story: Para[] = [['Heading', 'The Patch on the Wall', true], ['Default', P1], ['Default', 'ada.quill@example.invalid'], ['Default', '+44 20 7946 0958'], ...CHAPTERS.slice(2)];
    const { secs, manuscript } = await importFile(NAME, await docx(STYLES, [...TITLE_PAGE.slice(0, 2), ...story]));
    const ch = secs.find((s) => s.title === 'The Patch on the Wall')!;
    expect(ch.content).toContain('ada.quill@example.invalid');
    expect(ch.content).toContain('+44 20 7946 0958');
    expect(manuscript.email).toBe('');
    expect(manuscript.phone).toBe('');
  }, 60_000);

  it('a dedication that names a town or a person stays the dedication', async () => {
    const tp: Para[] = [['Default', 'The Harbour Ledger'], ['Default', 'By Ada Quill'], ['Default', 'For Megha and Myra', true], ['Default', 'and for Portsalt.']];
    const { secs } = await importFile(NAME, await docx(STYLES, [...tp, ...CHAPTERS]));
    const ded = secs.filter((s) => s.type === 'dedication' && s.content.trim());
    expect(ded.map((s) => s.content.replace(/\s+/g, ' ').trim())).toEqual(['For Megha and Myra and for Portsalt.']);
  }, 60_000);
});
