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

/* A Preface or a Foreword that reads like a dedication is flagged in the import report and kept exactly as the writer
   wrote it (V, 2026-12-08: "if the author has written Preface and then added dedication, we flag it in the import but
   show as it is"; "not all dedications would have the word dedication"). Three signals: the page opens by addressing
   someone ("My dear …,"), its first short line is "For my …" / "To my …", or a short paragraph says what a dedication
   says ("dedicated to", "in memory of", and the Hindi and Marathi words for them). A flag, never a move. */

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

describe('a Preface or a Foreword that reads like a dedication is flagged, and kept as written', () => {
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

  /* Every name and line here is made up. A Preface the writer wrote as a letter to a child (2026-12-08, a writer's
     manuscript on prod: "My dear …," and three short paragraphs, no word "dedication" in it). */
  const LETTER = 'These stories are for you, and for the questions you never stop asking on the way home from school.';
  const LETTER2 = 'Keep asking them. The answers are only half the fun.';
  const CHAPTERS: Para[] = [
    ['Heading', 'The Patch on the Wall', true], ['Default', P1],
    ['Heading', 'The Last Slice', true], ['Default', P2],
    ['Heading', 'Simple Riches', true], ['Default', P3],
  ];
  const withPage = (head: string, paras: string[]): Para[] => [['Heading', head, true], ...paras.map((s): Para => ['Default', s]), ...CHAPTERS];
  const flat = (c: string) => c.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  type Item = { kind: string; before?: string; where?: { secId: string | null; label: string }; data?: Record<string, unknown> };
  const flags = (rep: Rep) => (rep.items as Item[]).filter((it) => it.kind === 'dedicationLike');

  it("the writer's shape: a Preface written as a letter to someone is flagged, and kept exactly as written", async () => {
    const { secs, rep } = await importFile('Harbour.docx', await docx(STYLES, withPage('Preface', ['My dear Mira,', LETTER, LETTER2])));
    const pre = secs.filter((s) => s.type === 'preface');
    expect(pre.map((s) => flat(s.content))).toEqual(['My dear Mira, ' + LETTER + ' ' + LETTER2]);
    // nothing moved: the (empty) Dedication page every book starts with takes none of the letter
    expect(secs.filter((s) => s.type === 'dedication').map((s) => flat(s.content))).toEqual(secs.filter((s) => s.type === 'dedication').map(() => ''));
    const f = flags(rep);
    expect(f).toHaveLength(1);
    expect(f[0]!.data).toMatchObject({ type: 'preface', signal: 'address' });
    expect(f[0]!.data!.text).toBe('My dear Mira,');
    expect(f[0]!.where!.secId).toBe((pre[0] as Sec & { id: string }).id);
    expect(rep.tally.unaccounted).toBe(0);
  }, 60_000);

  const SAID: [string, string, string[]][] = [
    ['Preface', 'words', ['This book is dedicated to my grandmother, who told the first of these stories.', LETTER]],
    ['Preface', 'words', ['In loving memory of my father.', LETTER]],
    ['Foreword', 'words', [LETTER, 'I dedicate this book to the children of Ward Six.']],
    ['Preface', 'opening', ['For my daughter, who asked for one more story.', LETTER]],
    ['Preface', 'opening', ['To my parents', LETTER]],
    ['Preface', 'address', ['Dearest Kabir,', LETTER]],
    // Hindi and Marathi (UNSIGNED keyword drafts, docs/strings-pending-signoff.md)
    ['Preface', 'words', ['यह पुस्तक मेरे माता-पिता को समर्पित है।', LETTER]],
    ['Preface', 'words', ['मेरी दादी की स्मृति में', LETTER]],
    ['Preface', 'address', ['प्रिय मीरा,', LETTER]],
    ['Preface', 'words', ['माझ्या आईस अर्पण', LETTER]],
    ['Preface', 'words', ['आजीच्या स्मृतीस', LETTER]],
    ['Preface', 'address', ['माझ्या लाडक्या मीरा,', LETTER]],
  ];
  for (const [head, signal, paras] of SAID) {
    it(`"${paras[0]!.slice(0, 40)}" in a ${head} reads as a dedication (${signal})`, async () => {
      const { secs, rep } = await importFile('Harbour.docx', await docx(STYLES, withPage(head, paras)));
      const page = secs.find((s) => s.kind === 'front' && (s.type === 'preface' || s.type === 'foreword'));
      expect(page, 'the page is filed as a preface or a foreword').toBeTruthy();
      expect(flat(page!.content)).toBe(paras.join(' '));
      const f = flags(rep);
      expect(f).toHaveLength(1);
      expect(f[0]!.data).toMatchObject({ type: page!.type, signal });
    }, 60_000);
  }

  const NOT: [string, string[]][] = [
    ['Preface', ['Dear reader,', LETTER]],
    ['Preface', ['To understand where these stories come from, you have to know the street I grew up on.', LETTER]],
    ['Preface', ['I dedicated three years of evenings to these stories, and it shows on every page.', LETTER]],
    ['Preface', [LETTER, LETTER2]],
    ['Preface', ['प्रिय पाठक,', LETTER]],
  ];
  for (const [head, paras] of NOT) {
    it(`an ordinary ${head} ("${paras[0]!.slice(0, 40)}") is not flagged`, async () => {
      const { rep } = await importFile('Harbour.docx', await docx(STYLES, withPage(head, paras)));
      expect(flags(rep)).toEqual([]);
    }, 60_000);
  }

  it('only a Preface or a Foreword is read: a chapter that opens "In memory of" is not flagged', async () => {
    const paras: Para[] = [['Heading', 'Preface', true], ['Default', LETTER], ['Heading', 'The Patch on the Wall', true], ['Default', 'In memory of the old wall.'], ['Default', P1], ...CHAPTERS.slice(2)];
    const { rep } = await importFile('Harbour.docx', await docx(STYLES, paras));
    expect(flags(rep)).toEqual([]);
  }, 60_000);

  it('the card names the page and its words, and its button opens the page', async () => {
    const { secs } = await importFile('Harbour.docx', await docx(STYLES, withPage('Preface', ['My dear Mira,', LETTER])));
    lastModule!.api.irRenderReport();
    const box = document.querySelector('#irBody .ir-card .ir-ded');
    expect(box, 'the card carries the flag').toBeTruthy();
    const pre = secs.find((s) => s.type === 'preface') as Sec & { id: string };
    expect(box!.textContent).toContain(t('ir.card.dedHead', { page: 'Preface' }));
    expect(box!.textContent).toContain('My dear Mira,');
    expect(box!.querySelector('[data-irsec]')!.getAttribute('data-irsec')).toBe(pre.id);
    // and the full account has the row, with the page's type control
    const row = Array.from(document.querySelectorAll('#irBody .ir-list .ir-item')).find((r) => (r.textContent || '').includes(t('ir.k.dedicationLike', { type: t('import.type.preface'), text: 'My dear Mira,' })));
    expect(row, 'the full account lists it').toBeTruthy();
    expect(row!.querySelector('[data-irsec]')!.getAttribute('data-irsec')).toBe(pre.id);
  }, 60_000);
});
