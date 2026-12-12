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

/* A chapter heading the writer's word processor names its own way. Word calls its heading styles "heading 1" to
   "heading 9"; Pages and other writers' tools export a style called just "Heading" (or "Chapter Title", …) and say
   it is a heading the way Word itself does underneath: the style's outline level (w:outlineLvl 0 = level 1). The
   Word reader read only the names, so such a book came in with no chapters at all, and the whole story went into one
   "Preface" (2026-12-08, a writer's manuscript on prod). The ODT and RTF readers already read the outline level. */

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
type Rep = { tally: Tally; items: { kind: string; before?: string; data?: Record<string, unknown> }[] };
let lastModule: { api: Api } | null = null;
async function importFile(name: string, bytes: Uint8Array | null, text = ''): Promise<{ rep: Rep; secs: Sec[] }> {
  document.body.innerHTML = markup.summary + markup.reopen + markup.report + markup.fileInput;
  const m = make(env());
  lastModule = m;
  m.api.applyBookDoc(m.api.buildEmptyBook());
  const buf = () => { const b = bytes || new TextEncoder().encode(text); const ab = new ArrayBuffer(b.length); new Uint8Array(ab).set(b); return ab; };
  const rep = ((await m.api.readImportFile({ name, arrayBuffer: async () => buf(), text: async () => text })) as () => Rep)();
  const doc = m.api.snapshotBookDoc() as { sections: Sec[] };
  return { rep, secs: doc.sections };
}


describe('a Word heading style known by its outline level, not its name, opens chapters', () => {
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
    const out = await buildTestModule(HTML, epub, { roots: ['applyBookDoc', 'buildEmptyBook', 'snapshotBookDoc', 'readImportFile', 'lockPdfBytes', 'pdfExtract', 'importPdfExtracted', 'irTallyPdf', 'irTallyWrite', 'irRenderReport', 'irTallyHtmlOf'], supplied: [...new Set([...stubs, 'importLockAsk', 'cloudHeartbeat', 'localMarkDirty', 'cloudAutosaveTick', 'renderShelfList', 'cloudLoadShelf'])], what: 'import-docx-outline-heading', fileReaders: ['bulkFileToData', 'samplePicB64'], prefix: 'IMPORT_DOCX_OUTLINE', fn: 'createImportDocxOutline', title: "1.0's Word import, headings by outline level (tests only)" });
    const code = (out.code as string).replace(/^export (const|function) /gm, '$1 ') + '\nreturn createImportDocxOutline(env);';
    make = (e: Rec) => new Function('env', code)(e) as { api: Api };
  }, 180_000);

  it('a style named "Heading" at outline level 1 opens a chapter for each heading; the Preface stays a preface', async () => {
    const { secs } = await importFile('book.docx', await docx(STYLES, BOOK));
    const shape = secs.map((s) => s.kind + ':' + s.type + ':' + s.title);
    expect(shape).toContain('front:preface:Preface');
    expect(shape).toContain('body:chapter:The Patch on the Wall');
    expect(shape).toContain('body:chapter:The Last Slice');
    expect(shape).toContain('body:chapter:Simple Riches');
    const at = (t: string) => secs.find((s) => s.title === t)!;
    expect(at('The Patch on the Wall').content).toContain('Kabir was eight');
    expect(at('The Last Slice').content).toContain('Zoya');
    expect(at('Preface').content).toContain('These stories are for you');
    expect(at('Preface').content).not.toContain('Kabir');
  }, 60_000);

  it('outline level 2 is a level-2 heading, not a chapter', async () => {
    const st = STYLES + style('Sub', 'Scene heading', 1);
    const { secs } = await importFile('book.docx', await docx(st, [...BOOK.slice(0, 4), ['Sub', 'Later that day'], ['Default', 'He did not say anything to his parents.'], ...BOOK.slice(4)]));
    expect(secs.filter((s) => s.kind === 'body').map((s) => s.title)).toEqual(['The Patch on the Wall', 'The Last Slice', 'Simple Riches']);
  }, 60_000);

  it('a style\'s outline level is inherited through basedOn, as Word resolves it', async () => {
    const st = style('Default', 'Default', null) + style('Heading', 'Heading', 0) + '<w:style w:type="paragraph" w:styleId="ChapterTitle"><w:name w:val="Chapter Title"/><w:basedOn w:val="Heading"/></w:style>';
    const { secs } = await importFile('book.docx', await docx(st, BOOK.map(([s, t, b]) => [s === 'Heading' ? 'ChapterTitle' : s, t, b] as Para)));
    expect(secs.filter((s) => s.kind === 'body').map((s) => s.title)).toEqual(['The Patch on the Wall', 'The Last Slice', 'Simple Riches']);
  }, 60_000);

  it('outline level 9 ("body text") is never a heading', async () => {
    const st = style('Default', 'Default', 9) + style('Heading', 'Heading', 9);
    const { secs } = await importFile('book.docx', await docx(st, BOOK));
    expect(secs.some((s) => s.kind === 'body' && s.title === 'The Last Slice')).toBe(false);
  }, 60_000);

  it('the style name can be in any language: German, Japanese, a French name with an apostrophe, a backslash, Marathi chapter titles', async () => {
    const names: [string, string][] = [['berschrift', 'Überschrift'], ['Midashi', '見出し'], ['TitreOuvrage', "Titre d'ouvrage"], ['KapitelTitel', 'Kapitel\Titel']];
    const titles = ['पहिली गोष्ट', 'दुसरी गोष्ट', 'तिसरी गोष्ट'];
    for (const [id, name] of names) {
      const st = style('Default', 'Default', 9) + style(id, name, 0);
      const paras: Para[] = [[id, titles[0], true], ['Default', P1], [id, titles[1], true], ['Default', P2], [id, titles[2], true], ['Default', P3]];
      const { secs } = await importFile('book.docx', await docx(st, paras));
      expect(secs.filter((s) => s.kind === 'body').map((s) => s.title), name).toEqual(titles);
    }
  }, 120_000);
});
