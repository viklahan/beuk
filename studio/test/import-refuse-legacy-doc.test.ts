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
import { ORACLE_STUBS } from './import-oracle';
import { loadMammoth } from './vendor';
import { docSection, expectHeaderNotApproved } from './signoff-doc';
import markup from '../src/generated/import-markup.json';

/* A binary Word 97-2003 file (.doc) chosen through the import dialog's "All files" filter was read as if it were
   Markdown, and the writer got garbage (V, 2026-12-12: "Refuse it, say why"). It is refused, by CONTENT: any file
   that opens with the compound-file signature (D0 CF 11 E0 A1 B1 1A E1) and is not named .docx (a locked .docx is a
   compound file too, and goes down its own path) is an older Office file, whatever it is called. A .doc that is
   really RTF or HTML (Word writes both under that name) is read as what its content is. No real customer file here:
   the .doc is the signature plus filler. */

type Rec = Record<string, unknown>;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
createRequire(import.meta.url)('../../client/assets/vendor/jszip.min.js');
const HTML = readFileSync(path.join(import.meta.dirname, '..', '..', 'client', 'index.html'), 'utf8');
type Api = Record<string, (...a: unknown[]) => unknown>;
let make: (env: Rec) => { api: Api };
const noop = () => undefined;
function env(): Rec {
  const e: Rec = { state: {}, toast: noop, samplePicsRequire: async () => undefined, JSZip: (globalThis as Rec).JSZip, t, UI_STRINGS: {}, getUiLang: () => 'en',
    uiLangState: { lang: 'en' }, fmtDateIntl: (d: Date) => d.toISOString(), icons: noop, cloudConfirm: async () => true, cloud: { user: null, available: false, shelf: [] },
    net: { online: false }, apiFetch: async () => null, cloudDirty: false, $: (id: string) => document.getElementById(id), document: globalThis.document, window: globalThis,
    mammoth: (globalThis as Rec).mammoth, importLockAsk: async () => '' };
  for (const n of [...ORACLE_STUBS, 'cloudHeartbeat', 'localMarkDirty', 'cloudAutosaveTick', 'renderShelfList', 'cloudLoadShelf']) if (!(n in e)) e[n] = noop;
  return e;
}

const OLE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
/** The signature and filler: not a real compound file, and it need not be (the refusal reads the first 8 bytes). */
const ole = (): Uint8Array => { const b = new Uint8Array(4096).fill(0x41); b.set(OLE); return b; };
const MD = '# The Lantern\n\nKabir was eight when he first noticed the mark on the wall, a long grey shape above his bed that looked like a dragon.\n';
const RTF = '{\\rtf1\\ansi\\deff0 {\\fonttbl{\\f0 Times New Roman;}}\\pard Kabir was eight when he first noticed the mark on the wall, a long grey shape above his bed.\\par}';
const WORDHTML = '<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>The Lantern</title></head><body><h1>The Lantern</h1><p>Kabir was eight when he first noticed the mark on the wall, a long grey shape above his bed.</p></body></html>';

type Sec = { type: string; kind?: string; title: string; content: string };
async function docx(): Promise<Uint8Array> {
  const JSZip = (globalThis as Rec).JSZip as new () => { file: (p: string, s: string) => void; generateAsync: (o: Rec) => Promise<Uint8Array> };
  const z = new JSZip();
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  z.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  z.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  z.file('word/document.xml', '<?xml version="1.0" encoding="UTF-8"?><w:document ' + W + '><w:body><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>The Lantern</w:t></w:r></w:p><w:p><w:r><w:t>Kabir was eight when he first noticed the mark on the wall, a long grey shape above his bed.</w:t></w:r></w:p></w:body></w:document>');
  return z.generateAsync({ type: 'uint8array' });
}

let m: { api: Api };
function fresh(): void {
  document.body.innerHTML = markup.summary + markup.reopen + markup.report + markup.fileInput;
  m = make(env());
  m.api.applyBookDoc(m.api.buildEmptyBook());
}
const sections = () => (m.api.snapshotBookDoc() as { sections: Sec[] }).sections;
const fileOf = (name: string, bytes: Uint8Array | null, text = '') => {
  const b = bytes ?? new TextEncoder().encode(text);
  const copy = () => { const ab = new ArrayBuffer(b.length); new Uint8Array(ab).set(b); return ab; };
  return { name, arrayBuffer: async () => copy(), text: async () => (bytes ? new TextDecoder('utf-8').decode(b) : text) };
};
/** What readImportFile does with the file: the refusal's message, or null when it read the file (and ran the import). */
async function importIt(name: string, bytes: Uint8Array | null, text = ''): Promise<{ refused: string | null; secs: Sec[] }> {
  fresh();
  const before = JSON.stringify(sections());
  try {
    const run = (await m.api.readImportFile(fileOf(name, bytes, text))) as () => unknown;
    run();
  } catch (e) {
    expect(JSON.stringify(sections()), 'a refusal imports nothing').toBe(before);
    return { refused: String((e as { userMessage?: string }).userMessage ?? (e as Error).message), secs: sections() };
  }
  return { refused: null, secs: sections() };
}

describe('an older Word file (.doc) is refused, never read as Markdown', () => {
  beforeAll(async () => {
    loadMammoth();
    const g = globalThis as Rec;
    const jsdomModule = 'jsdom';
    const { JSDOM } = (await import(/* @vite-ignore */ jsdomModule)) as unknown as { JSDOM: new (h: string, o?: Rec) => { window: Rec & { document: Document } } };
    const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', { pretendToBeVisual: true });
    for (const k of Object.getOwnPropertyNames(dom.window)) if (!(k in g)) { try { g[k] = dom.window[k]; } catch (e) { /* read-only */ } }
    g.document = dom.window.document;
    const epub = readFileSync(path.join(import.meta.dirname, '..', '..', 'src', 'book', 'epub', 'closure.ts'), 'utf8');
    const stubs = ORACLE_STUBS.filter((n) => !['applySampleBookSync', 'irOpenReport', 'bibleBookArrived', 'markWritingActivity', 'noteBookEdited'].includes(n));
    const out = await buildTestModule(HTML, epub, { roots: ['applyBookDoc', 'buildEmptyBook', 'snapshotBookDoc', 'readImportFile', 'irTallyWrite', 'irRenderReport', 'irTallyHtmlOf'], supplied: [...new Set([...stubs, 'importLockAsk', 'cloudHeartbeat', 'localMarkDirty', 'cloudAutosaveTick', 'renderShelfList', 'cloudLoadShelf'])], what: 'import-refuse-legacy-doc', fileReaders: ['bulkFileToData', 'samplePicB64'], prefix: 'IMPORT_REFUSE_DOC', fn: 'createImportRefuseDoc', title: "1.0's import, the older Word file's refusal (tests only)" });
    const code = (out.code as string).replace(/^export (const|function) /gm, '$1 ') + '\nreturn createImportRefuseDoc(env);';
    make = (e: Rec) => new Function('env', code)(e) as { api: Api };
  }, 180_000);

  it('the message says what it is and how to get a .docx, in Beuk\'s voice', () => {
    expect(t('import.legacyOffice')).toBe('This is an older Word file (.doc). In Word, choose Save As, then Word Document (.docx), and import that.');
  });

  it('a .doc (compound-file signature) is refused with that message and nothing is imported', async () => {
    const r = await importIt('story.doc', ole());
    expect(r.refused).toBe(t('import.legacyOffice'));
  }, 60_000);

  it('by content: the same bytes named .txt, .md or with no extension are refused too', async () => {
    for (const name of ['story.txt', 'story.md', 'story']) expect((await importIt(name, ole())).refused, name).toBe(t('import.legacyOffice'));
  }, 60_000);

  it('other compound files (.xls, .ppt, .msg) get the same refusal', async () => {
    for (const name of ['sheet.xls', 'slides.ppt', 'mail.msg']) expect((await importIt(name, ole())).refused, name).toBe(t('import.legacyOffice'));
  }, 60_000);

  it('a real .docx (a ZIP, PK\\x03\\x04) still imports', async () => {
    const bytes = await docx();
    expect([...bytes.slice(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04]);
    const r = await importIt('book.docx', bytes);
    expect(r.refused).toBeNull();
    expect(r.secs.map((s) => s.content).join(' ')).toContain('Kabir was eight');
  }, 60_000);

  it('a Markdown file still imports', async () => {
    const r = await importIt('story.md', null, MD);
    expect(r.refused).toBeNull();
    expect(r.secs.map((s) => s.content + s.title).join(' ')).toContain('Kabir was eight');
  }, 60_000);

  it('a .doc that is really RTF (Word writes this) is read as RTF, not as Markdown', async () => {
    const r = await importIt('story.doc', new TextEncoder().encode(RTF));
    expect(r.refused).toBeNull();
    const all = r.secs.map((s) => s.content).join(' ');
    expect(all).toContain('Kabir was eight');
    expect(all).not.toContain('rtf1');
  }, 60_000);

  it('a .doc that is really HTML (Word writes this too) is read as a web page, not as Markdown', async () => {
    const r = await importIt('story.doc', new TextEncoder().encode(WORDHTML));
    expect(r.refused).toBeNull();
    const all = r.secs.map((s) => s.content).join(' ');
    expect(all).toContain('Kabir was eight');
    expect(all).not.toContain('<p>');
    expect(all).not.toContain('xmlns');
  }, 60_000);
});

describe('the refusal is a string with 14 UNSIGNED drafts, listed for V', () => {
  const ROOT = path.join(import.meta.dirname, '..', '..');
  it('every interface language has it, and docs/strings-pending-signoff.md section 59 lists it, not approved', () => {
    const codes = ['es', 'fr', 'de', 'it', 'pt', 'nl', 'pl', 'ru', 'tr', 'ar', 'hi', 'mr', 'ja', 'zh-Hans'];
    const pack = (c: string) => JSON.parse(readFileSync(path.join(import.meta.dirname, '..', 'src', 'generated', 'packs', c + '.json'), 'utf8')) as Record<string, string>;
    for (const c of codes) expect(pack(c)['import.legacyOffice'], c).toBeTruthy();
    const doc = readFileSync(path.join(ROOT, 'docs', 'strings-pending-signoff.md'), 'utf8');
    const sec = docSection(doc, '## 59. An older Word file');
    expect(sec).toContain('unapproved');
    expect(sec).toContain('### `import.legacyOffice`');
    for (const c of codes) expect(sec, c).toContain('- **' + c + '** ');
    expectHeaderNotApproved(doc, 59);
  });
});
