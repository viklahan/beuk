// @vitest-environment node
import 'fake-indexeddb/auto';
import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
// @ts-expect-error — a plain .mjs build script, no types
import { buildTestModule } from '../scripts/extract-closure.mjs';
import { fixMojibake, numberOf, repairManuscript } from '../../src/import/manuscript-repair.mjs';
import { repairForImport } from '../../src/import/repair-for-import.mjs';
import { ORACLE_STUBS } from './import-oracle';
import { loadMammoth } from './vendor';
import markup from '../src/generated/import-markup.json';

/* The import repair (work order 2026-12-08, BEUK:importrepair): a manuscript that arrives with no styles at all —
   Valhalla's "The Glass Harbor", every paragraph "Normal", 30 chapters typed six ways, 3 parts, running headers, a typed
   contents page, hard-wrapped lines — imported into 20 chapters, no parts and a junk first chapter. The repair was opt-in
   (V, 2026-12-09) until V, 2026-12-22: "such blatant FAIL we fix it right away. We do not leave the writer with such a
   mess". Now the import does it by itself where the plain reading would be a mess, and "import it as the file has it"
   (asIs) gives exactly the import there was before. The specimen's text is made up (tests/fixtures/import-repair). */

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
  if (withRepair) e.repairForImport = repairForImport;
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
  /* a text that starts with a form feed starts on a new page (a page break before it, as Word writes one) */
  const body = paras.map(([st, s]) => '<w:p>' + (st ? '<w:pPr><w:pStyle w:val="' + st + '"/></w:pPr>' : '') + (s.startsWith('\f') ? '<w:r><w:br w:type="page"/></w:r>' : '') + '<w:r><w:t xml:space="preserve">' + s.replace(/^\f/, '').replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</w:t></w:r></w:p>').join('');
  z.file('word/document.xml', '<?xml version="1.0" encoding="UTF-8"?><w:document ' + W + '><w:body>' + body + '</w:body></w:document>');
  return z.generateAsync({ type: 'uint8array' });
}
let lastApi: Api | null = null;
async function importDocx(bytes: Uint8Array, o: { supplied: boolean; repair: boolean; pages?: boolean; contents?: boolean; asIs?: boolean; name?: string }): Promise<{ rep: Rep; secs: Sec[]; doc: Rec }> {
  document.body.innerHTML = markup.summary + markup.reopen + markup.report + markup.fileInput;
  const m = make(env(o.supplied));
  lastApi = m.api;
  m.api.applyBookDoc(m.api.buildEmptyBook());
  const buf = () => { const ab = new ArrayBuffer(bytes.length); new Uint8Array(ab).set(bytes); return ab; };
  const file = { name: o.name || 'book-valhalla-en.docx', arrayBuffer: async () => buf(), text: async () => new TextDecoder('utf-8').decode(bytes) };
  const rep = ((await m.api.readImportFile(file, o.repair ? (o.pages ? { repair: true, pages: true } : o.contents ? { repair: true, contents: true } : { repair: true }) : o.asIs ? { asIs: true } : undefined)) as () => Rep)();
  const doc = m.api.snapshotBookDoc() as Rec & { sections: Sec[] };
  return { rep, secs: doc.sections, doc };
}
/* the import's repair is the structure only (V, 2026-12-09, option A): numbers, capitals, dashes and quotes as given */
const AS_GIVEN = { chapterNumbers: 'asGiven', partNumbers: 'asGiven', headingCase: 'asGiven', titlesFromContents: false, dashes: false, quotes: false } as const;
const loose = (x: string) => x.toLowerCase().replace(/[’']/g, "'").replace(/[^a-z0-9']+/g, ' ').trim();
/* what the book holds, without the ids and times every import makes afresh */
const shape = (secs: Sec[]) => secs.map((s) => [s.kind, s.type, s.title, s.number || '', s.content]);

/* The contents page as typed in the specimen: the answer key for the structure. */
const CONTENTS = ['The Salt Ledger', 'Pier Nine at Dawn', 'A Missing Clearance Flag', "The Cartographer's Crowbar", 'Iron-Gall Ink', 'Voucher Four-Four-Nine', 'The South Light', 'Coal Smoke and Ballast', 'Three Crates of Optical Glass', "The Night Watchman's Alibi", 'Breakwater Fog', 'The Inner Boom', 'Tide Gauge Readings', 'The Customs Shed', 'A Razor-Cut Spine', "The Harbormaster's Annex", 'Red Over White', 'The Sunken Warehouse', 'Demurrage Fees', 'The Telegraph Clerk', 'Soundings in the Estuary', 'The Brass Astrolabe', 'Locked Inside the Dry Dock', 'Manifest Discrepancies', 'The North Slipway', 'A Cold Lantern', "The Syndicate's Lease", 'Storms That Never Arrived', 'The Last Launch', 'Open Water'];

/* The harness: a DOM (jsdom) and the closure built once; every describe that imports calls it (a filtered or single run
   of one describe has no other describe's hooks to lean on). */
let ready: Promise<void> | null = null;
const setup = () => (ready ??= (async () => {
  loadMammoth();
  const g = globalThis as Rec;
  const jsdomModule = 'jsdom'; /* a computed specifier: jsdom ships no types, and the test needs none */
  const { JSDOM } = (await import(/* @vite-ignore */ jsdomModule)) as unknown as { JSDOM: new (h: string, o?: Rec) => { window: Rec & { document: Document } } };
  const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', { pretendToBeVisual: true });
  for (const k of Object.getOwnPropertyNames(dom.window)) if (!(k in g)) { try { g[k] = dom.window[k]; } catch (e) { /* read-only */ } }
  g.document = dom.window.document;
  const epub = readFileSync(path.join(import.meta.dirname, '..', '..', 'src', 'book', 'epub', 'closure.ts'), 'utf8');
  const stubs = ORACLE_STUBS.filter((n) => !['applySampleBookSync', 'irOpenReport', 'bibleBookArrived', 'markWritingActivity', 'noteBookEdited'].includes(n));
  const out = await buildTestModule(HTML, epub, { roots: ['applyBookDoc', 'buildEmptyBook', 'snapshotBookDoc', 'readImportFile', 'irRenderReport'], supplied: [...new Set([...stubs, 'importLockAsk', 'repairForImport', 'cloudHeartbeat', 'localMarkDirty', 'cloudAutosaveTick', 'renderShelfList', 'cloudLoadShelf'])], what: 'import-repair', fileReaders: ['bulkFileToData', 'samplePicB64'], prefix: 'IMPORT_REPAIR', fn: 'createImportRepair', title: "1.0's import with the repair supplied (tests only)" });
  const code = (out.code as string).replace(/^export (const|function) /gm, '$1 ') + '\nreturn createImportRepair(env);';
  make = (e: Rec) => new Function('env', code)(e) as { api: Api };
})());
describe('the import repair: a manuscript with no styles at all', () => {
  beforeAll(setup, 180_000);

  it('imported as the file has it, the import is exactly what it was: the module supplied changes nothing', async () => {
    const without = await importDocx(SPECIMEN, { supplied: false, repair: false });
    const supplied = await importDocx(SPECIMEN, { supplied: true, repair: false, asIs: true });
    expect(shape(supplied.secs)).toEqual(shape(without.secs));
    /* the report is the same too, but for the one thing the module adds: the card's offer to repair */
    expect(supplied.rep.items.map((i) => i.kind).filter((k) => k !== 'repairOffer')).toEqual(without.rep.items.map((i) => i.kind));
    expect(without.rep.items.some((i) => i.kind === 'repairOffer')).toBe(false);
    /* and what that is today (work order §1): fewer chapters than the file's thirty. Its three Parts are read since 2026-12-26, when
       "PART ONE: …" on a plain line became a Part (import-careless-headings.test.ts); until then they were lines of text, and this pin said 0. */
    const chapters = without.secs.filter((s) => s.type === 'chapter');
    expect(chapters.length).toBeLessThan(30);
    expect(without.secs.filter((s) => s.type === 'part').map((s) => [s.number, s.title])).toEqual([['ONE', 'THE BREAKWATER'], ['II', 'THE CUSTOMS LEDGER'], ['three', 'open water']]);
  }, 120_000);

  it('nobody asked: the plain import repairs it by itself, says so, and gives the way back (V, 2026-12-22: "we fix it right away")', async () => {
    const { rep, secs } = await importDocx(SPECIMEN, { supplied: true, repair: false });
    const asked = await importDocx(SPECIMEN, { supplied: true, repair: true });
    /* the same book the button used to give: thirty chapters, three parts */
    expect(shape(secs)).toEqual(shape(asked.secs));
    expect(secs.filter((s) => s.type === 'chapter')).toHaveLength(30);
    expect(secs.filter((s) => s.type === 'part')).toHaveLength(3);
    expect(rep.items.some((i) => i.kind === 'repairOffer')).toBe(false);
    expect(rep.items.find((i) => i.kind === 'madeTitles')!.data).toMatchObject({ by: 'layout' });
  }, 120_000);

  it('the card says the chapters were found, and its button imports the file as it is; that import offers the repair again', async () => {
    await importDocx(SPECIMEN, { supplied: true, repair: false });
    lastApi!.irRenderReport();
    const made = document.querySelector('#irBody .ir-made');
    expect(made && made.textContent).toContain('sections your file does not mark as such');
    expect(made!.querySelector('[data-irrepair="asis"]')!.textContent).toBe('Import it as the file has it');
    const { rep } = await importDocx(SPECIMEN, { supplied: true, repair: false, asIs: true });
    expect(rep.items.some((i) => i.kind === 'madeTitles')).toBe(false);
    expect(rep.items.find((i) => i.kind === 'repairOffer')!.data).toMatchObject({ found: 30, foundParts: 3 });
    lastApi!.irRenderReport();
    expect(document.querySelector('#irBody .ir-repair [data-irrepair]')!.textContent).toBe('Repair the structure');
  }, 120_000);

  it('a repaired import makes no offer of its own, and a file whose headings Word names is never offered the repair', async () => {
    const { rep } = await importDocx(SPECIMEN, { supplied: true, repair: true });
    expect(rep.items.some((i) => i.kind === 'repairOffer')).toBe(false);
    const styled = await docx([['Heading1', 'Chapter 1'], [null, PROSE + ' One.'], ['Heading1', 'Chapter 2'], [null, PROSE + ' Two.'], ['Heading1', 'Chapter 3'], [null, PROSE + ' Three.']]);
    const clean = await importDocx(styled, { supplied: true, repair: false });
    expect(clean.secs.filter((s) => s.type === 'chapter')).toHaveLength(3);
    expect(clean.rep.items.some((i) => i.kind === 'repairOffer')).toBe(false);
  }, 120_000);

  it('asked for: thirty chapters, 1 to 30 in order, titled with the contents page words, three parts before 1, 11 and 21; numbers and capitals as given', async () => {
    const { secs } = await importDocx(SPECIMEN, { supplied: true, repair: true });
    const body = secs.filter((s) => s.kind === 'body');
    const chapters = body.filter((s) => s.type === 'chapter');
    expect(chapters.map((c) => numberOf(c.number || ''))).toEqual(CONTENTS.map((_, i) => i + 1));
    expect(chapters.map((c) => loose(c.title))).toEqual(CONTENTS.map(loose));
    /* as the file gives them: "CHAPTER II" keeps its II, "CHAPTER 6: VOUCHER FOUR-FOUR-NINE" its capitals */
    expect(chapters[1].number).toBe('II');
    expect(chapters[5].title).toBe('VOUCHER FOUR-FOUR-NINE');
    const parts = body.filter((s) => s.type === 'part');
    expect(parts.map((p) => loose(p.title))).toEqual(['the breakwater', 'the customs ledger', 'open water']);
    const at = (n: number) => body.findIndex((s) => s.type === 'chapter' && numberOf(s.number || '') === n);
    for (const [k, n] of [[0, 1], [1, 11], [2, 21]] as const) expect(body.indexOf(parts[k])).toBe(at(n) - 1);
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

  it('asked for: the report counts each change the repair made and each thing it noticed; no line is undone on its own (History holds the import before)', async () => {
    const { rep } = await importDocx(SPECIMEN, { supplied: true, repair: true });
    const fix = Object.fromEntries(rep.items.filter((i) => i.kind === 'repairFix').map((i) => [(i.data as Rec).code, i.data as Rec]));
    const flag = Object.fromEntries(rep.items.filter((i) => i.kind === 'repairFlag').map((i) => [(i.data as Rec).code, (i.data as Rec).n]));
    /* no sceneBreakNormalised: the specimen's 38 "~ ~ ~" lines are scene breaks in the normal import since the files-from-
       the-wild fix (D4, 2026-12-09), so the repair is handed "***" and has none left to normalise */
    expect(Object.fromEntries(Object.entries(fix).map(([k, d]) => [k, (d as Rec).n]))).toEqual({ mojibake: 35, softHyphen: 80, zeroWidthSpace: 82, runningHeader: 50, hardWrappedBlock: 50, chapterTitleFromContents: 5 });
    expect(fix.hardWrappedBlock.joined).toBe(400);
    expect(flag).toEqual({ editorNoteInText: 52, sentenceRepeatedInARow: 132, paragraphRepeatedElsewhere: 838, letterBlock: 15, editorNoteStandingAlone: 5, brokenLink: 1 });
    for (const i of rep.items.filter((x) => /^repair(Fix|Flag)$/.test(x.kind))) expect((i as Rec).reversible, i.kind + ' ' + (i.data as Rec).code).toBe(false);
    lastApi!.irRenderReport();
    const lines = (sel: string) => Array.from(document.querySelectorAll(sel + ' .ir-line')).map((e) => e.textContent);
    expect(lines('#ir-g-repair')).toContain('Page headers in the text (the book’s title beside a page number), taken out: 50');
    expect(lines('#ir-g-repair')).toHaveLength(6); /* 7 before D4: the scene-break line went with sceneBreakNormalised */
    expect(lines('#ir-g-look')).toContain('Web addresses that look broken, kept as typed: 1');
    expect(lines('#ir-g-repair').concat(lines('#ir-g-look')).some((l) => /Another|Something else/.test(String(l)))).toBe(false);
  }, 120_000);

  it('asked for: the tally names what the repair took out; what it changed stays in the comparison, as the tally does for any change', async () => {
    const { rep } = await importDocx(SPECIMEN, { supplied: true, repair: true });
    const t = rep.tally as Rec & { aside: Rec; rows: { key: string; why: Rec[] }[]; chars: { fileOnly: [string, number][]; bookOnly: [string, number][] } };
    expect(t.aside).toMatchObject({ headers: 792, sceneBreaks: 114, invisible: 162 });
    expect(t.rows.find((r) => r.key === 'paragraphs')!.why).toContainEqual({ k: 'repairJoined', n: 400, side: 1 });
    expect(t.rows.find((r) => r.key === 'breaks')).toMatchObject({ file: 180, book: 180 });
    /* the file side: only what the repair read in the wrong encoding and put right (35 × "â€”") */
    expect(t.chars.fileOnly.map((c) => [c[0], c[1]])).toEqual([['â', 35], ['”', 35], ['€', 35]]);
    /* the book side: those 35 dashes, and the numbers of the five chapters typed "3. A Missing Clearance Flag": the
       file's count reads a number so typed at a paragraph's head as a list's marker (BEUK:importtally), so the heading
       is not measured against the file and its number stands in the book alone. Known; listed, never folded away. */
    const book = Object.fromEntries(t.chars.bookOnly.map((c) => [c[0], c[1]]));
    expect(book).toEqual({ '—': 35, '1': 2, '2': 2, '3': 1, '5': 1, '7': 1, '9': 1 });
  }, 120_000);

  it('asked for: each of the repair\'s paragraphs is a paragraph of the book (a blank line between them)', async () => {
    // @ts-expect-error — a plain .mjs module, no types
    const r = repairManuscript((await import('../../tests/fixtures/import-repair/docx-paragraphs.mjs')).docxParagraphs(path.join(import.meta.dirname, '..', '..', 'tests', 'fixtures', 'import-repair', 'glass-harbor.docx')), AS_GIVEN);
    const { secs } = await importDocx(SPECIMEN, { supplied: true, repair: true });
    const one = secs.find((s) => s.type === 'chapter' && numberOf(s.number || '') === 1)!;
    const want = r.pieces.find((p) => p.type === 'chapter' && numberOf(p.number) === 1)!.body;
    expect(one.content.split(/\n{2,}/).filter((s) => s.trim()).length).toBe(want.length);
  }, 120_000);
});

/* The same manuscript in seven formats (Valhalla 1.2.0, volume 1, seed 42; made-up text), work order §F: with the repair,
   each format gives 30 chapters titled as the answer key titles them, in order, 3 parts, no page header, and each
   chapter's letters and digits as the key's own text for it; without, each gives the book it gives today (the module
   supplied but not asked for changes nothing). The set is the owner's untracked folder: GLASS_HARBOR_SET names it, else
   tools/Testbooks/valhalla-vol1-en-reference-full-seed42 is tried; a format whose file is not there is skipped, and
   says so. */
const SET = process.env.GLASS_HARBOR_SET || path.join(import.meta.dirname, '..', '..', 'tools', 'Testbooks', 'valhalla-vol1-en-reference-full-seed42');
const KEY_PATH = path.join(SET, 'manifest.json');
type KeySection = { id: string; kind: string; heading: string; canonicalPlainText: string };
const KEY = existsSync(KEY_PATH) ? (JSON.parse(readFileSync(KEY_PATH, 'utf8')) as { sections: KeySection[] }) : null;
/* letters and digits only: what the writer wrote, whatever the format did with spaces, marks and line ends */
const ld = (x: string) => (x.normalize('NFC').match(/[\p{L}\p{N}]/gu) || []).join('');
const HEADER_LINE = /^\s*THE GLASS HARBOR\s+\d+\s*$/;
const PART_LINE = /^\s*part\s+(one|two|three|i{1,3}|[0-9]+)\b/i;
describe('the seed-42 set, format by format', () => {
  beforeAll(setup, 180_000);
  for (const f of ['docx', 'odt', 'rtf', 'html', 'epub', 'md', 'txt']) {
    const file = path.join(SET, 'book-en.' + f), present = !!KEY && existsSync(file);
    const why = present ? '' : ' — SKIPPED: ' + (KEY ? 'book-en.' + f : 'manifest.json') + ' is not in ' + SET + ' (the owner’s untracked folder; GLASS_HARBOR_SET names another)';
    it.skipIf(!present)(f + ': repaired, 30 chapters in the key’s order, 3 parts, no page header, each chapter’s letters and digits as the key has them' + why, async () => {
      const bytes = new Uint8Array(readFileSync(file));
      const { secs } = await importDocx(bytes, { supplied: true, repair: true, name: 'book-en.' + f });
      const body = secs.filter((x) => x.kind === 'body');
      const chapters = body.filter((x) => x.type === 'chapter');
      const keyed = KEY!.sections.filter((x) => x.kind === 'chapter');
      expect(chapters.map((c) => loose(c.title))).toEqual(keyed.map((k) => loose(k.heading.replace(/^chapter\s+\d+:\s*/i, ''))));
      expect(body.filter((x) => x.type === 'part')).toHaveLength(3);
      for (const x of secs) expect(String(x.content || '')).not.toMatch(/THE GLASS HARBOR\s+\d/);
      chapters.forEach((c, k) => {
        // the key's heading line, and its title line where the key types the heading on two ("CHAPTER II" / "Pier Nine
        // at Dawn"): both are the chapter's heading, which the titles above already compare
        const lines = keyed[k].canonicalPlainText.split('\n');
        const title = loose(keyed[k].heading.replace(/^chapter\s+\d+:\s*/i, ''));
        const skip = lines.length > 1 && loose(lines[1]!) === title ? 2 : 1;
        const want = lines.slice(skip).filter((l) => !HEADER_LINE.test(l) && !PART_LINE.test(l)).join('\n');
        // the key keeps the file's mojibake as typed; the repair mends it (V's ruling: mojibake is still fixed)
        expect(ld(String(c.content || '')), keyed[k].id + ' (' + f + ')').toBe(ld(fixMojibake(want)));
      });
    }, 180_000);
    it.skipIf(!present)(f + ': not asked for, the book is the one this format gives today' + why, async () => {
      const bytes = new Uint8Array(readFileSync(file));
      const a = await importDocx(bytes, { supplied: true, repair: false, name: 'book-en.' + f });
      const b = await importDocx(bytes, { supplied: false, repair: false, name: 'book-en.' + f });
      expect(shape(a.secs)).toEqual(shape(b.secs));
    }, 180_000);
  }
});

/* Work order §F: what the repair must leave alone. Every line here is made up. */
describe('the repair leaves alone what needs no repair', () => {
  beforeAll(setup, 180_000);

  it('a clean Word file with real heading styles: asked for, the book is the one it gives without the repair', async () => {
    const paras: [string | null, string][] = [
      ['Heading1', 'The Salt Road'], [null, PROSE + ', and the road ran on.'], [null, PROSE + ', and the lamps were lit.'], [null, '* * *'], [null, PROSE + ', and morning came.'],
      ['Heading1', 'A Lantern at the Quay'], [null, PROSE + ', said the harbourmaster.'], [null, PROSE + ', and nobody answered.'],
      ['Heading1', 'The Ledger Closed'], [null, PROSE + ', in the end.'],
    ];
    const bytes = await docx(paras);
    const off = await importDocx(bytes, { supplied: true, repair: false, name: 'clean.docx' });
    const on = await importDocx(bytes, { supplied: true, repair: true, name: 'clean.docx' });
    expect(off.secs.filter((s) => s.type === 'chapter').map((s) => s.title)).toEqual(['The Salt Road', 'A Lantern at the Quay', 'The Ledger Closed']);
    expect(shape(on.secs)).toEqual(shape(off.secs));
  }, 120_000);

  /* the joiner's window is 45 to 80 characters with no closing stop: verse lines that long, and dialogue */
  const VERSE = [
    'The tide came in across the salt and stone',
    'and left the harbour lamps to burn alone along the quay',
    'I counted every boat that did not come',
    'and named them, one by one, the way my mother did before the winter',
    'The gulls went quiet over Pier Nine',
    'and nobody remembered how the ferry used to sing',
  ];
  const TALK = ['“Where were you?”', '“Out.”', '“Out where, at two in the morning, with the lamp still burning in the shed?”', '“On the pier. Counting.”', '“Counting what?”', '“Boats.”'];
  it('a verse chapter and a short-line dialogue passage: asked for, no line is joined to another', async () => {
    // the control: a paragraph of prose the file broke at the page's width, which the repair does join (so the lines
    // above are left alone by the repair's own judgement, not because it never ran)
    const WRAPPED = [
      'The harbourmaster kept the ledger on a shelf above the stove,',
      'where the damp could not reach it and the cat could not sit on',
      'it, and every evening he wrote the names of the boats that had',
      'come in, and then, a little apart, the names of those that had',
      'not, which was the part of the work he liked least of all.',
    ];
    const bytes = await docx([[null, 'Chapter One'], ...VERSE.map((l): [null, string] => [null, l]), [null, 'Chapter Two'], ...TALK.map((l): [null, string] => [null, l]),
      [null, 'Chapter Three'], ...WRAPPED.map((l): [null, string] => [null, l])]);
    const { secs, rep } = await importDocx(bytes, { supplied: true, repair: true, name: 'verse.docx' });
    const paragraphs = secs.flatMap((s) => String(s.content || '').split(/\n{2,}/).map((p) => p.trim()));
    for (const line of [...VERSE, ...TALK]) expect(paragraphs, line).toContain(line);
    expect(paragraphs).toContain(WRAPPED.join(' '));
    const joined = rep.items.filter((i) => i.kind === 'repairFix' && (i.data as Rec).code === 'hardWrappedBlock');
    expect(joined.map((i) => (i.data as Rec).n)).toEqual([1]);
  }, 120_000);
});

/* BEUK:fewchapters — a file whose own layout shows chapters the import could not read (V, 2026-12-15; the follow-up
   owed since a writer's manuscript came in as one Preface on 2026-12-08): the words all arrive, so no count is off,
   and nothing on the card said so. Six stories, each starting on a new page, titled in a style Beuk does not read
   as a heading, come in as one chapter. The card now says how many new pages the file starts and, where those pages
   open with lines in one style, names it. It is a warning, not an offer: a file with styles is never offered the
   repair (V, 2026-12-09). */
describe('a file that came in without its chapters says so on the card', () => {
  beforeAll(setup, 180_000);
  const STORIES = ['The Salt Ledger', 'Pier Nine at Dawn', 'A Missing Clearance Flag', 'Iron-Gall Ink', 'The South Light', 'Coal Smoke and Ballast'];
  /* each story on a new page (a page break before its title), its title in the style given, two paragraphs of prose */
  const stories = (style: string | null): [string | null, string][] =>
    STORIES.flatMap((t, i) => [[style, '\f' + t], [null, PROSE + ' ' + i + '.'], [null, PROSE + ' again ' + i + '.']] as [string | null, string][]);
  const few = (rep: Rep) => rep.items.find((i) => i.kind === 'fewChapters');

  it('six stories on six new pages, titled in a style Beuk does not read as a heading: one chapter, and the card names the style', async () => {
    const { rep, secs } = await importDocx(await docx([['Heading1', 'The Glass Harbor'], ...stories('StoryTitle')]), { supplied: true, repair: false });
    expect(secs.filter((s) => s.type === 'chapter')).toHaveLength(1);
    expect(few(rep) && few(rep)!.data).toMatchObject({ chapters: 1, pages: 6, style: 'StoryTitle' });
    expect(rep.items.some((i) => i.kind === 'repairOffer')).toBe(false);
    lastApi!.irRenderReport();
    const box = document.querySelector('#irBody .ir-few');
    expect(box && box.textContent).toContain('the file starts 6 new pages');
    expect(box!.textContent).toContain('“StoryTitle”');
    /* V, 2026-12-15: "offer the repair there too": its own repair, which opens a chapter at each new page */
    expect(box!.querySelector('[data-irrepair="pages"]')!.textContent).toBe('Repair the structure');
    expect(box!.textContent).toContain('opens a chapter at each line that starts a new page');
  }, 120_000);

  it('asked for from the warning: six chapters, titled with the lines that open the six new pages, every word kept', async () => {
    const file = await docx([['Heading1', 'The Glass Harbor'], ...stories('StoryTitle')]);
    const plain = await importDocx(file, { supplied: true, repair: false });
    const { rep, secs } = await importDocx(file, { supplied: true, repair: true, pages: true });
    const chapters = secs.filter((s) => s.kind === 'body' && s.type === 'chapter');
    /* the file's own Heading 1 keeps its place, now a chapter with no words of its own: the repair removes no heading
       the writer set (structure only, V, 2026-12-09) */
    expect(chapters.map((c) => c.title)).toEqual(['The Glass Harbor', ...STORIES]);
    expect(loose(chapters[0].content)).toBe('');
    expect(few(rep)).toBeUndefined();
    /* each chapter holds its own story's words, as the file gives them; the book's title line is no chapter */
    expect(plain.secs.filter((s) => s.kind === 'body' && s.type === 'chapter')).toHaveLength(1);
    for (const [i, c] of chapters.slice(1).entries()) expect(loose(c.content)).toBe(loose(PROSE + ' ' + i + '. ' + PROSE + ' again ' + i + '.'));
  }, 120_000);

  it('the plain repair, asked for from its own offer, does not take the new pages as chapters: only the warning\'s does', async () => {
    const { secs } = await importDocx(await docx([['Heading1', 'The Glass Harbor'], ...stories('StoryTitle')]), { supplied: true, repair: true });
    expect(secs.filter((s) => s.kind === 'body' && s.type === 'chapter')).toHaveLength(1);
  }, 120_000);

  it('new pages that open with plain paragraphs: the card says so without naming a style', async () => {
    const { rep } = await importDocx(await docx([['Heading1', 'The Glass Harbor'], ...stories(null)]), { supplied: true, repair: false });
    expect(few(rep) && few(rep)!.data).toMatchObject({ chapters: 1, pages: 6, style: null });
    lastApi!.irRenderReport();
    const box = document.querySelector('#irBody .ir-few');
    expect(box && box.textContent).toContain('the file starts 6 new pages');
    expect(box!.textContent).not.toContain('“');
  }, 120_000);

  it('a file with no styles at all whose layout the repair cannot read: the same warning', async () => {
    const { rep } = await importDocx(await docx(stories('StoryTitle')), { supplied: true, repair: false });
    expect(rep.items.some((i) => i.kind === 'repairOffer')).toBe(false);
    expect(few(rep) && few(rep)!.data).toMatchObject({ pages: 6, style: 'StoryTitle' });
  }, 120_000);

  it('no warning where the chapters came in, and none where the card already offers the repair', async () => {
    const fine = await importDocx(await docx(STORIES.flatMap((t, i) => [['Heading1', '\f' + t], [null, PROSE + ' ' + i + '.']] as [string | null, string][])), { supplied: true, repair: false });
    expect(fine.secs.filter((s) => s.type === 'chapter')).toHaveLength(6);
    expect(few(fine.rep)).toBeUndefined();
    const offered = await importDocx(SPECIMEN, { supplied: true, repair: false, asIs: true });
    expect(offered.rep.items.some((i) => i.kind === 'repairOffer')).toBe(true);
    expect(few(offered.rep)).toBeUndefined();
  }, 120_000);

  it('a short book whose new pages all came in as sections of their own: a copyright page and one story give no warning', async () => {
    const story = await importDocx(await docx([[null, 'The Glass Harbor'], [null, '\fCopyright © 2026 by A. Writer. All rights reserved.'], ['Heading1', '\fThe Salt Ledger'], [null, PROSE + ' One.'], [null, PROSE + ' Two.']]), { supplied: true, repair: false });
    expect(story.secs.filter((s) => s.type === 'chapter')).toHaveLength(1);
    expect(few(story.rep)).toBeUndefined();
  }, 120_000);
});


describe('the same warning, and its repair, for an OpenDocument or RTF file', () => {
  beforeAll(setup, 180_000);
  const STORIES = ['The Salt Ledger', 'Pier Nine at Dawn', 'A Missing Clearance Flag', 'Iron-Gall Ink', 'The South Light', 'Coal Smoke and Ballast'];
  const few = (rep: Rep) => rep.items.find((i) => i.kind === 'fewChapters');
  const x = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  /* Writer's own way: an automatic paragraph style ("P1") over the writer's style, with a page break before it */
  async function odt(titleStyle: string | null): Promise<Uint8Array> {
    const JSZip = (globalThis as Rec).JSZip as new () => { file: (p: string, s: string, o?: Rec) => void; generateAsync: (o: Rec) => Promise<Uint8Array> };
    const z = new JSZip();
    const NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" office:version="1.3"';
    z.file('mimetype', 'application/vnd.oasis.opendocument.text', { compression: 'STORE' });
    z.file('META-INF/manifest.xml', '<?xml version="1.0" encoding="UTF-8"?><manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0"><manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.text"/><manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/><manifest:file-entry manifest:full-path="styles.xml" manifest:media-type="text/xml"/></manifest:manifest>');
    z.file('styles.xml', '<?xml version="1.0" encoding="UTF-8"?><office:document-styles ' + NS + '><office:styles><style:style style:name="Story_20_Title" style:display-name="Story Title" style:family="paragraph"/></office:styles></office:document-styles>');
    const auto = '<style:style style:name="P1" style:family="paragraph"' + (titleStyle ? ' style:parent-style-name="' + titleStyle + '"' : '') + '><style:paragraph-properties fo:break-before="page"/></style:style>';
    const body = '<text:h text:outline-level="1">The Glass Harbor</text:h>' + STORIES.map((t, i) => '<text:p text:style-name="P1">' + x(t) + '</text:p><text:p>' + x(PROSE + ' ' + i + '.') + '</text:p><text:p>' + x(PROSE + ' again ' + i + '.') + '</text:p>').join('');
    z.file('content.xml', '<?xml version="1.0" encoding="UTF-8"?><office:document-content ' + NS + '><office:automatic-styles>' + auto + '</office:automatic-styles><office:body><office:text>' + body + '</office:text></office:body></office:document-content>');
    return z.generateAsync({ type: 'uint8array' });
  }
  /* RTF two ways: \page between the stories, or the title's style asking for a page break before it (\pagebb) */
  const B = String.fromCharCode(92);
  const rtfE = (s: string) => s.replace(/[\\{}]/g, (c) => B + c);
  function rtf(how: 'page' | 'pagebb'): Uint8Array {
    const head = '{' + B + 'rtf1' + B + 'ansi' + B + 'deff0{' + B + 'fonttbl{' + B + 'f0 Times;}}{' + B + 'stylesheet{' + B + 's0 Normal;}{' + B + 's1' + B + 'outlinelevel0 heading 1;}{' + B + 's2' + (how === 'pagebb' ? B + 'pagebb' : '') + ' Story Title;}}\n';
    const p = (s: string, st = 's0') => B + 'pard' + B + st + ' ' + rtfE(s) + B + 'par\n';
    const body = p('The Glass Harbor', 's1') + STORIES.map((t, i) => (how === 'page' ? B + 'page\n' : '') + p(t, 's2') + p(PROSE + ' ' + i + '.') + p(PROSE + ' again ' + i + '.')).join('');
    return new TextEncoder().encode(head + body + '}');
  }
  const cases: [string, string, () => Promise<Uint8Array>, string | null][] = [
    ['an OpenDocument file, its titles in a style of the writer\'s', 'stories.odt', () => odt('Story_20_Title'), 'Story Title'],
    ['an OpenDocument file, its titles plain paragraphs', 'stories.odt', () => odt(null), null],
    ['an RTF file with a page break between the stories', 'stories.rtf', async () => rtf('page'), 'Story Title'],
    ['an RTF file whose title style starts a new page', 'stories.rtf', async () => rtf('pagebb'), 'Story Title'],
  ];
  for (const [what, name, make, style] of cases) {
    it(what + ': one chapter, the card says so, and its repair gives the six stories as chapters', async () => {
      const bytes = await make();
      const { rep, secs } = await importDocx(bytes, { supplied: true, repair: false, name });
      expect(secs.filter((s) => s.type === 'chapter')).toHaveLength(1);
      expect(few(rep) && few(rep)!.data).toMatchObject({ chapters: 1, pages: 6, style });
      lastApi!.irRenderReport();
      expect(document.querySelector('#irBody .ir-few [data-irrepair="pages"]')).not.toBeNull();
      const fixed = await importDocx(bytes, { supplied: true, repair: true, pages: true, name });
      expect(fixed.secs.filter((s) => s.kind === 'body' && s.type === 'chapter').map((c) => c.title)).toEqual(['The Glass Harbor', ...STORIES]);
    }, 120_000);
  }
});

/* BEUK:contentstitles — a file whose typed contents page names sections that came in as plain lines. The shape is
   Quiet Shelf's EPUB as a writer brought it on 2026-12-18 (the writer's file stays local; this book is made up): a
   title-page file, then ONE chapter file holding the whole book, its only heading an invented "Chapter One", every
   title a plain paragraph, and a contents page typed as "title, tab, page" with a roman page for the preface. The
   book came in as one 51,221-word Preface, with no warning and no offer: the repair's offer wants a file with no
   heading at all, and its chapters are numbered ones; the few-chapters warning reads Word, ODT and RTF page breaks. */
describe('a file whose contents page names sections that came in as plain lines', () => {
  beforeAll(setup, 180_000);
  /* a stray backslash the writer typed stays (the words as they stand); a title may start with a digit */
  const STORIES = ['The Red Kite', 'Seven Steps', 'A Wrong Turn\\', '27 Minutes'];
  const BACK = ['Acknowledgements', 'Glossary'];
  const x = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const story = (i: number) => [PROSE + ' ' + i + '.', PROSE + ' again ' + i + '.'];
  /* the paragraphs of the one chapter file; o.headed: the titles as real headings (a file made well) */
  function body(o: { contents?: boolean; headed?: boolean } = {}): string {
    const p = (s: string) => '<p>' + x(s) + '</p>';
    const h = (s: string) => (o.headed ? '<h2>' + x(s) + '</h2>' : p(s));
    const toc = o.contents === false ? [] : ['Table Of Content', 'Preface\tIII', ...STORIES.map((t, i) => t + '\t' + (1 + i * 7)), ...BACK.map((t, i) => t + '\t' + (40 + i))];
    return ['<h1>Chapter One</h1>', p('A Made-Up Book'), p('Small Tales for Testing'), p('By A. Writer'), p('A. Writer'), p('a.writer@example.invalid'), p('+1 555 0100'), p('Springfield'), p('For Someone,'), h('Preface'), p('Dear reader, ' + PROSE + '.'),
      ...toc.map(p), ...STORIES.flatMap((t, i) => [h(t), ...story(i).map(p)]), h('Acknowledgements'), p('Thank you, ' + PROSE + '.'), h('Glossary'), p('Kite — ' + PROSE + '.')].join('\n');
  }
  async function epub(o: { contents?: boolean; headed?: boolean } = {}): Promise<Uint8Array> {
    const JSZip = (globalThis as Rec).JSZip as new () => { file: (p: string, s: string, o?: Rec) => void; generateAsync: (o: Rec) => Promise<Uint8Array> };
    const z = new JSZip();
    const page = (title: string, inner: string) => '<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE html><html xmlns="http://www.w3.org/1999/xhtml" xml:lang="en"><head><meta charset="utf-8"/><title>' + title + '</title></head><body>' + inner + '</body></html>';
    z.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
    z.file('META-INF/container.xml', '<?xml version="1.0" encoding="UTF-8"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
    z.file('OEBPS/content.opf', '<?xml version="1.0" encoding="UTF-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="en"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="bookid">urn:uuid:made-up-1</dc:identifier><dc:title>A Made-Up Book Manuscript Word</dc:title><dc:creator>A. WRITER</dc:creator><dc:language>en</dc:language><meta property="dcterms:modified">2026-12-18T00:00:00Z</meta></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="titlepage" href="titlepage.xhtml" media-type="application/xhtml+xml"/><item id="ch01" href="ch01.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="titlepage"/><itemref idref="ch01"/></spine></package>');
    z.file('OEBPS/nav.xhtml', '<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE html><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Contents</title></head><body><nav epub:type="toc" id="toc"><h1>Contents</h1><ol><li><a href="titlepage.xhtml">A Made-Up Book Manuscript Word</a></li><li><a href="ch01.xhtml">Chapter One</a></li></ol></nav></body></html>');
    z.file('OEBPS/titlepage.xhtml', page('A Made-Up Book Manuscript Word', '<div><h1>A Made-Up Book Manuscript Word</h1><p>A. WRITER</p></div>'));
    z.file('OEBPS/ch01.xhtml', page('Chapter One', '<section class="chapter">' + body(o) + '</section>'));
    return z.generateAsync({ type: 'uint8array' });
  }
  const offer = (rep: Rep) => rep.items.find((i) => i.kind === 'contentsTitles');
  const titles = (secs: Sec[]) => secs.filter((s) => loose(s.content) !== '' || s.kind === 'body').map((s) => s.title);
  const named = (secs: Sec[], title: string) => secs.find((s) => s.title === title);

  it('imported as it is, the stories run into the preface; the card says how many sections the contents page names, and offers its repair', async () => {
    const { rep, secs } = await importDocx(await epub(), { supplied: true, repair: false, asIs: true, name: 'made-up.epub' });
    /* the file as it is, which the writer asked for: the words, as one preface */
    expect(loose(named(secs, 'Preface')!.content)).toContain(loose(story(3)[1]));
    expect(secs.some((s) => s.title === 'The Red Kite')).toBe(false);
    expect((rep.tally as Rec).unaccounted).toBe(0);
    /* the four stories and the glossary: five lines the contents page names that came in as plain lines (Preface and
       Acknowledgements already open pages of their own, the import reads those names) */
    expect(offer(rep) && offer(rep)!.data).toMatchObject({ found: 5 });
    expect(rep.items.some((i) => i.kind === 'repairOffer' || i.kind === 'fewChapters')).toBe(false);
    lastApi!.irRenderReport();
    const box = document.querySelector('#irBody .ir-toc');
    expect(box && box.textContent).toContain('the file’s contents page names 5 sections that came in as plain lines');
    expect(box!.querySelector('[data-irrepair="contents"]')!.textContent).toBe('Repair the structure');
    expect(box!.textContent).toContain('opens a section at each line the contents page names');
  }, 120_000);

  it('nobody asked: the plain import opens the sections the contents page names, and the card says so', async () => {
    const { rep, secs } = await importDocx(await epub(), { supplied: true, repair: false, name: 'made-up.epub' });
    const asked = await importDocx(await epub(), { supplied: true, repair: true, contents: true, name: 'made-up.epub' });
    expect(secs.map((s) => [s.type, s.title, s.content])).toEqual(asked.secs.map((s) => [s.type, s.title, s.content]));
    expect(secs.map((s) => s.title).filter((x) => STORIES.includes(x))).toEqual(STORIES);
    expect(loose(named(secs, 'Preface')!.content)).toBe(loose('Dear reader, ' + PROSE + '.'));
    expect((rep.tally as Rec).unaccounted).toBe(0);
    expect(offer(rep)).toBeUndefined();
    expect(rep.items.find((i) => i.kind === 'madeTitles')!.data).toMatchObject({ by: 'contents' });
  }, 120_000);

  it('asked for from the card: a section at each line the contents page names, titled as typed, each holding its own words', async () => {
    const { rep, secs } = await importDocx(await epub(), { supplied: true, repair: true, contents: true, name: 'made-up.epub' });
    const chapters = secs.filter((s) => s.kind === 'body' && s.type === 'chapter');
    /* the stories, in order, their titles as the writer typed them (the backslash, the leading digits) */
    expect(chapters.map((c) => c.title).filter((t) => STORIES.includes(t))).toEqual(STORIES);
    for (const [i, t] of STORIES.entries()) expect(loose(named(secs, t)!.content)).toBe(loose(story(i).join(' ')));
    /* the preface holds the preface; the back pages are pages of their own */
    expect(loose(named(secs, 'Preface')!.content)).toBe(loose('Dear reader, ' + PROSE + '.'));
    expect(loose(named(secs, 'Acknowledgements')!.content)).toBe(loose('Thank you, ' + PROSE + '.'));
    expect(loose(named(secs, 'Glossary')!.content)).toBe(loose('Kite — ' + PROSE + '.'));
    /* every word accounted for, and no second offer */
    expect((rep.tally as Rec).unaccounted).toBe(0);
    expect(offer(rep)).toBeUndefined();
    expect(titles(secs)).toEqual(expect.arrayContaining([...STORIES, 'Preface', 'Acknowledgements', 'Glossary']));
  }, 120_000);

  it('no offer where the titles are headings already, or where the file has no contents page', async () => {
    const well = await importDocx(await epub({ headed: true }), { supplied: true, repair: false, name: 'made-up.epub' });
    expect(well.secs.filter((s) => STORIES.includes(s.title))).toHaveLength(4);
    expect(offer(well.rep)).toBeUndefined();
    const none = await importDocx(await epub({ contents: false }), { supplied: true, repair: false, name: 'made-up.epub' });
    expect(offer(none.rep)).toBeUndefined();
  }, 120_000);

  /* BEUK:titlepagefile — the title-page file says nothing about itself (no epub:type) and holds only the book's title
     and its author, as the package names them: it is the title page, not a two-word chapter */
  it('a page holding only the book\u2019s title and author is the title page, not a chapter', async () => {
    const { rep, secs } = await importDocx(await epub(), { supplied: true, repair: false, name: 'made-up.epub' });
    expect(secs.some((s) => s.title === 'A Made-Up Book Manuscript Word')).toBe(false);
    expect((rep.tally as Rec).unaccounted).toBe(0);
  }, 120_000);

  /* BEUK:inventedchapter (V, 2026-12-20) — the file's only heading, a bare "Chapter One" its maker set over the title
     page, is no chapter of the book: it stands before the contents page and the contents page does not name it. Asked
     for from the card, its lines are the book's front, read by the rules every format shares: the title page (its
     subtitle to the book's details, its contact lines to the manuscript's), and the dedication. */
  it('asked for: the invented "Chapter One" over the title page is no chapter; its lines are the book\u2019s front', async () => {
    const { rep, secs, doc } = await importDocx(await epub(), { supplied: true, repair: true, contents: true, name: 'made-up.epub' });
    expect(secs.some((s) => s.title === 'Chapter One')).toBe(false);
    const chapters = secs.filter((s) => s.kind === 'body' && s.type === 'chapter');
    expect(chapters[0] && chapters[0].title).toBe('The Red Kite');
    const ded = secs.find((s) => s.type === 'dedication');
    expect(loose(ded!.content)).toBe(loose('For Someone,'));
    expect((doc.meta as Rec).subtitle).toBe('Small Tales for Testing');
    expect((doc.manuscript as Rec).email).toBe('a.writer@example.invalid');
    /* no line of the title page is in any section */
    for (const sec of secs) expect(sec.content).not.toMatch(/example\.invalid|555 0100|Small Tales for Testing/);
    expect((rep.tally as Rec).unaccounted).toBe(0);
  }, 120_000);

  it('a contents page whose lines the book does not repeat on lines of their own gives no offer', async () => {
    /* the same contents page, but each title is only inside a sentence: fewer than three whole lines match */
    const file = await epub();
    const JSZip = (globalThis as Rec).JSZip as { loadAsync: (b: Uint8Array) => Promise<{ file: (p: string, s?: string) => { async: (t: string) => Promise<string> } | void; generateAsync: (o: Rec) => Promise<Uint8Array> }> };
    const z = await JSZip.loadAsync(file);
    const ch = await (z.file('OEBPS/ch01.xhtml') as { async: (t: string) => Promise<string> }).async('string');
    let seen = 0;
    z.file('OEBPS/ch01.xhtml', ch.replace(/<p>(Preface|The Red Kite|Seven Steps|A Wrong Turn\\|27 Minutes|Glossary)<\/p>/g, (_m, t: string) => '<p>So began ' + t + ', ' + PROSE + ' ' + (seen++) + '.</p>'));
    const { rep } = await importDocx(await z.generateAsync({ type: 'uint8array' }), { supplied: true, repair: false, name: 'made-up.epub' });
    expect(offer(rep)).toBeUndefined();
  }, 120_000);
});
