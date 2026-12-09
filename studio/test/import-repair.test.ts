// @vitest-environment node
import 'fake-indexeddb/auto';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
// @ts-expect-error — a plain .mjs build script, no types
import { buildTestModule } from '../scripts/extract-closure.mjs';
import { repairManuscript } from '../../src/import/manuscript-repair.mjs';
import { ORACLE_STUBS } from './import-oracle';
import { loadMammoth } from './vendor';
import markup from '../src/generated/import-markup.json';

/* The import repair (work order 2026-12-08, BEUK:importrepair): a manuscript that arrives with no styles at all —
   Valhalla's "The Glass Harbor", every paragraph "Normal", 30 chapters typed six ways, 3 parts, running headers, a typed
   contents page, hard-wrapped lines — imported into 20 chapters, no parts and a junk first chapter. The repair is opt-in
   (V, 2026-12-09): asked for, the import reads the package's own paragraphs and takes the repair's pieces into the book;
   not asked for, the import is exactly what it was. The specimen's text is made up (tests/fixtures/import-repair). */

type Rec = Record<string, unknown>;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
createRequire(import.meta.url)('../../client/assets/vendor/jszip.min.js');
const HTML = readFileSync(path.join(import.meta.dirname, '..', '..', 'client', 'index.html'), 'utf8');
const SPECIMEN = new Uint8Array(readFileSync(path.join(import.meta.dirname, '..', '..', 'tests', 'fixtures', 'import-repair', 'glass-harbor.docx')));
type Api = Record<string, (...a: unknown[]) => unknown>;
let make: (env: Rec) => { api: Api };
const noop = () => undefined;
function env(withRepair: boolean): Rec {
  const e: Rec = { state: {}, toast: noop, samplePicsRequire: async () => undefined, JSZip: (globalThis as Rec).JSZip, t, UI_STRINGS: {}, getUiLang: () => 'en',
    uiLangState: { lang: 'en' }, fmtDateIntl: (d: Date) => d.toISOString(), icons: noop, cloudConfirm: async () => true, cloud: { user: null, available: false, shelf: [] },
    net: { online: false }, apiFetch: async () => null, cloudDirty: false, $: (id: string) => document.getElementById(id), document: globalThis.document, window: globalThis,
    mammoth: (globalThis as Rec).mammoth, importLockAsk: async () => null };
  if (withRepair) e.repairManuscript = repairManuscript;
  for (const n of [...ORACLE_STUBS, 'cloudHeartbeat', 'localMarkDirty', 'cloudAutosaveTick', 'renderShelfList', 'cloudLoadShelf']) if (!(n in e)) e[n] = noop;
  return e;
}
type Sec = { id?: string; type: string; kind?: string; title: string; content: string; number?: string };
type Rep = { tally: Rec; items: { kind: string; data?: Rec }[] };
/* a small Word file, its headings in Word's own Heading 1 */
const PROSE = 'This is an ordinary paragraph of prose, long enough that nobody would take it for a heading';
async function docx(paras: [string | null, string][]): Promise<Uint8Array> {
  const JSZip = (globalThis as Rec).JSZip as new () => { file: (p: string, s: string) => void; generateAsync: (o: Rec) => Promise<Uint8Array> };
  const z = new JSZip();
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  z.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>');
  z.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  z.file('word/_rels/document.xml.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>');
  z.file('word/styles.xml', '<?xml version="1.0" encoding="UTF-8"?><w:styles ' + W + '><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:pPr><w:outlineLvl w:val="0"/></w:pPr></w:style></w:styles>');
  const body = paras.map(([st, s]) => '<w:p>' + (st ? '<w:pPr><w:pStyle w:val="' + st + '"/></w:pPr>' : '') + '<w:r><w:t xml:space="preserve">' + s.replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</w:t></w:r></w:p>').join('');
  z.file('word/document.xml', '<?xml version="1.0" encoding="UTF-8"?><w:document ' + W + '><w:body>' + body + '</w:body></w:document>');
  return z.generateAsync({ type: 'uint8array' });
}
let lastApi: Api | null = null;
async function importDocx(bytes: Uint8Array, o: { supplied: boolean; repair: boolean }): Promise<{ rep: Rep; secs: Sec[]; doc: Rec }> {
  document.body.innerHTML = markup.summary + markup.reopen + markup.report + markup.fileInput;
  const m = make(env(o.supplied));
  lastApi = m.api;
  m.api.applyBookDoc(m.api.buildEmptyBook());
  const buf = () => { const ab = new ArrayBuffer(bytes.length); new Uint8Array(ab).set(bytes); return ab; };
  const file = { name: 'book-valhalla-en.docx', arrayBuffer: async () => buf(), text: async () => '' };
  const rep = ((await m.api.readImportFile(file, o.repair ? { repair: true } : undefined)) as () => Rep)();
  const doc = m.api.snapshotBookDoc() as Rec & { sections: Sec[] };
  return { rep, secs: doc.sections, doc };
}
/* what the book holds, without the ids and times every import makes afresh */
const shape = (secs: Sec[]) => secs.map((s) => [s.kind, s.type, s.title, s.number || '', s.content]);

/* The contents page as typed in the specimen: the answer key for the structure. */
const CONTENTS = ['The Salt Ledger', 'Pier Nine at Dawn', 'A Missing Clearance Flag', "The Cartographer's Crowbar", 'Iron-Gall Ink', 'Voucher Four-Four-Nine', 'The South Light', 'Coal Smoke and Ballast', 'Three Crates of Optical Glass', "The Night Watchman's Alibi", 'Breakwater Fog', 'The Inner Boom', 'Tide Gauge Readings', 'The Customs Shed', 'A Razor-Cut Spine', "The Harbormaster's Annex", 'Red Over White', 'The Sunken Warehouse', 'Demurrage Fees', 'The Telegraph Clerk', 'Soundings in the Estuary', 'The Brass Astrolabe', 'Locked Inside the Dry Dock', 'Manifest Discrepancies', 'The North Slipway', 'A Cold Lantern', "The Syndicate's Lease", 'Storms That Never Arrived', 'The Last Launch', 'Open Water'];

describe('the import repair, opt-in: a manuscript with no styles at all', () => {
  beforeAll(async () => {
    loadMammoth();
    const g = globalThis as Rec;
    const jsdomModule = 'jsdom'; /* a computed specifier: jsdom ships no types, and the test needs none */
    const { JSDOM } = (await import(/* @vite-ignore */ jsdomModule)) as unknown as { JSDOM: new (h: string, o?: Rec) => { window: Rec & { document: Document } } };
    const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', { pretendToBeVisual: true });
    for (const k of Object.getOwnPropertyNames(dom.window)) if (!(k in g)) { try { g[k] = dom.window[k]; } catch (e) { /* read-only */ } }
    g.document = dom.window.document;
    const epub = readFileSync(path.join(import.meta.dirname, '..', '..', 'src', 'book', 'epub', 'closure.ts'), 'utf8');
    const stubs = ORACLE_STUBS.filter((n) => !['applySampleBookSync', 'irOpenReport', 'bibleBookArrived', 'markWritingActivity', 'noteBookEdited'].includes(n));
    const out = await buildTestModule(HTML, epub, { roots: ['applyBookDoc', 'buildEmptyBook', 'snapshotBookDoc', 'readImportFile', 'irRenderReport'], supplied: [...new Set([...stubs, 'importLockAsk', 'repairManuscript', 'cloudHeartbeat', 'localMarkDirty', 'cloudAutosaveTick', 'renderShelfList', 'cloudLoadShelf'])], what: 'import-repair', fileReaders: ['bulkFileToData', 'samplePicB64'], prefix: 'IMPORT_REPAIR', fn: 'createImportRepair', title: "1.0's import with the repair supplied (tests only)" });
    const code = (out.code as string).replace(/^export (const|function) /gm, '$1 ') + '\nreturn createImportRepair(env);';
    make = (e: Rec) => new Function('env', code)(e) as { api: Api };
  }, 180_000);

  it('not asked for, the import is exactly what it was: the module supplied changes nothing', async () => {
    const without = await importDocx(SPECIMEN, { supplied: false, repair: false });
    const supplied = await importDocx(SPECIMEN, { supplied: true, repair: false });
    expect(shape(supplied.secs)).toEqual(shape(without.secs));
    /* the report is the same too, but for the one thing the module adds: the card's offer to repair */
    expect(supplied.rep.items.map((i) => i.kind).filter((k) => k !== 'repairOffer')).toEqual(without.rep.items.map((i) => i.kind));
    expect(without.rep.items.some((i) => i.kind === 'repairOffer')).toBe(false);
    /* and what that is today (work order §1): fewer chapters than the file's thirty, no parts */
    const chapters = without.secs.filter((s) => s.type === 'chapter');
    expect(chapters.length).toBeLessThan(30);
    expect(without.secs.filter((s) => s.type === 'part')).toHaveLength(0);
  }, 120_000);

  it('the plain import offers the repair on its card: the file names no heading, and its layout reads as thirty chapters in three parts', async () => {
    const { rep } = await importDocx(SPECIMEN, { supplied: true, repair: false });
    const offer = rep.items.find((i) => i.kind === 'repairOffer');
    expect(offer && offer.data).toMatchObject({ found: 30, foundParts: 3, headers: 50, contents: true, wrapped: 50 });
    expect((offer!.data as Rec).chapters).toBeLessThan(30);
    lastApi!.irRenderReport();
    const box = document.querySelector('#irBody .ir-repair');
    expect(box && box.textContent).toContain('Read by its layout, this file has 30 chapters');
    expect(box!.querySelector('[data-irrepair]')!.textContent).toBe('Repair the structure');
  }, 120_000);

  it('a repaired import makes no offer of its own, and a file whose headings Word names is never offered the repair', async () => {
    const { rep } = await importDocx(SPECIMEN, { supplied: true, repair: true });
    expect(rep.items.some((i) => i.kind === 'repairOffer')).toBe(false);
    const styled = await docx([['Heading1', 'Chapter 1'], [null, PROSE + ' One.'], ['Heading1', 'Chapter 2'], [null, PROSE + ' Two.'], ['Heading1', 'Chapter 3'], [null, PROSE + ' Three.']]);
    const clean = await importDocx(styled, { supplied: true, repair: false });
    expect(clean.secs.filter((s) => s.type === 'chapter')).toHaveLength(3);
    expect(clean.rep.items.some((i) => i.kind === 'repairOffer')).toBe(false);
  }, 120_000);

  it('asked for: thirty chapters numbered 1 to 30, titled as the contents page titles them, three parts before 1, 11 and 21', async () => {
    const { secs } = await importDocx(SPECIMEN, { supplied: true, repair: true });
    const body = secs.filter((s) => s.kind === 'body');
    const chapters = body.filter((s) => s.type === 'chapter');
    expect(chapters.map((c) => c.number)).toEqual(CONTENTS.map((_, i) => String(i + 1)));
    expect(chapters.map((c) => c.title.replace(/’/g, "'"))).toEqual(CONTENTS);
    const order = body.map((s) => (s.type === 'part' ? 'P:' + s.title : s.number));
    expect(order.filter((x) => String(x).startsWith('P:'))).toEqual(['P:The Breakwater', 'P:The Customs Ledger', 'P:Open Water']);
    expect(order.indexOf('P:The Breakwater')).toBe(order.indexOf('1') - 1);
    expect(order.indexOf('P:The Customs Ledger')).toBe(order.indexOf('11') - 1);
    expect(order.indexOf('P:Open Water')).toBe(order.indexOf('21') - 1);
  }, 120_000);

  it('asked for: no running header, no contents line, no scene break in another shape is left in any section', async () => {
    const { secs } = await importDocx(SPECIMEN, { supplied: true, repair: true });
    const all = secs.map((s) => s.title + '\n' + s.content).join('\n');
    expect(all).not.toMatch(/THE GLASS HARBOR\s+\d/);
    expect(all).not.toMatch(/\.{3,}\s*\d+\s*$/m);
    expect(all).not.toMatch(/^\s*(?:~ ~ ~|\* \* \*|# {1,2}# {1,2}#)\s*$/m);
  }, 120_000);

  it('asked for: the title page, the copyright page and the back page are filed', async () => {
    const { secs, doc } = await importDocx(SPECIMEN, { supplied: true, repair: true });
    const m = doc.meta as Rec;
    /* the file's own properties declare the title (docProps/core.xml: "THE GLASS HARBOR"), and the import's rule stands:
       what the file declares comes before the title page's line, so the repair's Title Case of that line is not used */
    expect([m.title, m.subtitle, m.author]).toEqual(['THE GLASS HARBOR', 'A Novel of the Estuary', 'A. N. Testwriter']);
    const cr = secs.find((s) => s.type === 'copyright');
    expect(cr && cr.content).toContain('ISBN: 978-0-00000-000-0');
    expect(secs.filter((s) => s.kind === 'back' && s.type === 'aboutauthor' && /\S/.test(s.content))).toHaveLength(1);
  }, 120_000);

  it('asked for: each of the repair\'s paragraphs is a paragraph of the book (a blank line between them)', async () => {
    const r = repairManuscript((await import('../../tests/fixtures/import-repair/docx-paragraphs.mjs')).docxParagraphs(path.join(import.meta.dirname, '..', '..', 'tests', 'fixtures', 'import-repair', 'glass-harbor.docx')));
    const { secs } = await importDocx(SPECIMEN, { supplied: true, repair: true });
    const one = secs.find((s) => s.type === 'chapter' && s.number === '1')!;
    const want = r.pieces.find((p) => p.type === 'chapter' && p.number === '1')!.body;
    expect(one.content.split(/\n{2,}/).filter((s) => s.trim()).length).toBe(want.length);
  }, 120_000);
});
