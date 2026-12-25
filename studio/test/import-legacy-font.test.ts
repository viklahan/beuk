// @vitest-environment node
import 'fake-indexeddb/auto';
import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { beforeAll, describe, expect, it } from 'vitest';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
// @ts-expect-error — a plain .mjs build script, no types
import { buildTestModule } from '../scripts/extract-closure.mjs';
import { ORACLE_STUBS } from './import-oracle';
import { loadMammoth } from './vendor';
import markup from '../src/generated/import-markup.json';
import { CHAPTERS, FONT, headOf, legacyDocx, legacyPdf, lines, NOTE } from '../../tests/legacy-fixture';

/* BEUK:legacyfont — a Word file or PDF typed in an old Indian font, through the one reader every import goes through, in
   the studio's closure of the page. The worker is the one the site serves (client/assets/legacyrescue.js), run as it
   is with the data it fetches from beside itself; the drawing half of its final check needs a browser and is reported as not
   run (tests/legacy-import.test.ts runs it in Node). The book is made for the tests: tests/legacy-fixture.ts. */

type Rec = Record<string, unknown>;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
createRequire(import.meta.url)('../../client/assets/vendor/jszip.min.js');
const CLIENT = path.join(import.meta.dirname, '..', '..', 'client');
const HTML = readFileSync(path.join(CLIENT, 'index.html'), 'utf8');
type Api = Record<string, (...a: unknown[]) => unknown>;
type Item = { kind: string; data: Rec; where: { secId: string | null; label: string } };
type Doc = { meta: { language: string; title: string }; sections: { kind: string; type: string; title: string; content: string }[]; importReport: { items: Item[] } };
let make: (env: Rec) => { api: Api };
let m: { api: Api };
const noop = () => undefined;
const started: string[] = [], stopped: string[] = [];

class RealWorker {
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  private ctx: Rec;
  private url: string;
  private dead = false;
  constructor(url: string) {
    this.url = url;
    started.push(url);
    const at = 'https://beuk.invalid/' + url, G = globalThis as Rec;
    const ctx: Rec = { location: { href: at }, console, setTimeout, clearTimeout };
    for (const k of ['URL', 'TextDecoder', 'TextEncoder', 'Blob', 'Response', 'DecompressionStream', 'Uint8Array', 'Uint16Array', 'Float32Array', 'Float64Array', 'ArrayBuffer', 'DataView']) ctx[k] = G[k];
    ctx.fetch = async (u: string) => { const f = path.join(CLIENT, new URL(u).pathname); return existsSync(f) ? new Response(new Uint8Array(readFileSync(f))) : new Response(null, { status: 404 }); };
    ctx.postMessage = (data: unknown) => { if (!this.dead) this.onmessage?.({ data }); };
    ctx.pdfjsLib = G.pdfjsLib;
    this.ctx = vm.createContext(ctx) as Rec;
    vm.runInContext(readFileSync(path.join(CLIENT, url), 'utf8'), this.ctx as vm.Context, { filename: url, importModuleDynamically: vm.constants.USE_MAIN_CONTEXT_DEFAULT_LOADER });
  }
  postMessage(data: unknown): void { void (this.ctx.onmessage as (e: { data: unknown }) => unknown)({ data }); }
  terminate(): void { this.dead = true; stopped.push(this.url); }
}

function fresh(): void {
  document.body.innerHTML = markup.summary + markup.reopen + markup.report + markup.fileInput;
  const e: Rec = { state: {}, toast: noop, samplePicsRequire: async () => undefined, JSZip: (globalThis as Rec).JSZip, t, UI_STRINGS: {}, getUiLang: () => 'en', uiLangState: { lang: 'en' }, fmtDateIntl: (d: Date) => d.toISOString(), icons: noop,
    cloudConfirm: async () => true, cloud: { user: null, available: false, shelf: [] }, net: { online: false }, apiFetch: async () => null, cloudDirty: false, $: (id: string) => document.getElementById(id), document: globalThis.document, window: globalThis,
    mammoth: (globalThis as Rec).mammoth, importLockAsk: async () => '', Worker: RealWorker };
  for (const n of [...ORACLE_STUBS, 'cloudHeartbeat', 'localMarkDirty', 'cloudAutosaveTick', 'renderShelfList', 'cloudLoadShelf']) if (!(n in e)) e[n] = noop;
  m = make(e);
  m.api.applyBookDoc(m.api.buildEmptyBook());
  started.length = 0; stopped.length = 0;
}
const fileOf = (name: string, b: Uint8Array) => ({ name, arrayBuffer: async () => b.slice().buffer, slice: (a: number, z: number) => ({ arrayBuffer: async () => b.slice(a, z).buffer }), text: async () => new TextDecoder().decode(b) });
async function bring(name: string, b: Uint8Array, opts?: Rec): Promise<Doc> {
  const run = (await m.api.readImportFile(fileOf(name, b), opts)) as () => unknown;
  run();
  return JSON.parse(JSON.stringify(m.api.serializeBook())) as Doc;
}
const body = (d: Doc) => d.sections.filter((s) => s.kind === 'body');
/** The words alone: the import sets quotes, breaks and marks of its own. */
const words = (s: string) => (s.match(/[\u0900-\u097f]+/g) ?? []).join(' ');

beforeAll(async () => {
  loadMammoth();
  const g = globalThis as Rec, jsdomModule = 'jsdom';
  const { JSDOM } = (await import(/* @vite-ignore */ jsdomModule)) as unknown as { JSDOM: new (h: string, o?: Rec) => { window: Rec & { document: Document } } };
  const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', { pretendToBeVisual: true });
  for (const k of Object.getOwnPropertyNames(dom.window)) if (!(k in g)) { try { g[k] = dom.window[k]; } catch (e) { /* read-only */ } }
  g.document = dom.window.document;
  const epub = readFileSync(path.join(import.meta.dirname, '..', '..', 'src', 'book', 'epub', 'closure.ts'), 'utf8');
  const stubs = ORACLE_STUBS.filter((n) => !['applySampleBookSync', 'irOpenReport', 'bibleBookArrived', 'markWritingActivity', 'noteBookEdited', 'Worker'].includes(n));
  const out = await buildTestModule(HTML, epub, { roots: ['applyBookDoc', 'buildEmptyBook', 'snapshotBookDoc', 'serializeBook', 'readImportFile', 'irTallyWrite', 'irRenderReport', 'irTallyHtmlOf'], supplied: [...new Set([...stubs, 'Worker', 'importLockAsk', 'cloudHeartbeat', 'localMarkDirty', 'cloudAutosaveTick', 'renderShelfList', 'cloudLoadShelf'])], what: 'import-legacy-font', fileReaders: ['bulkFileToData', 'samplePicB64'], prefix: 'IMPORT_LEGACY_FONT', fn: 'createImportLegacyFont', title: "1.0's import, a book in an old Indian font (tests only)" });
  const code = (out.code as string).replace(/^export (const|function) /gm, '$1 ') + '\nreturn createImportLegacyFont(env);';
  make = (e: Rec) => new Function('env', code)(e) as { api: Api };
}, 120_000);

describe('a book typed in an old Indian font', () => {
  it('a Word file: Unicode chapters in the right language, the note and the English line kept, and the report says so', async () => {
    fresh();
    const stages = new Set<string>();
    const d = await bring('old-book.docx', legacyDocx(), { progress: (s: string) => stages.add(s) });
    expect(started).toEqual(['assets/legacyrescue.js']);
    expect(stopped).toEqual(started);
    expect(stages.has('rescue')).toBe(true);
    expect(d.meta.language).toBe('hi');
    expect(body(d).map((s) => s.title)).toEqual(CHAPTERS.map(headOf));
    expect(words(body(d)[0].content)).toBe(words(lines.slice(0, 5).join(' ') + ' ' + NOTE));
    expect(body(d)[0].content).toContain('Printed at the old press, 1987.');
    expect(words(body(d)[1].content)).toBe(words(lines.slice(5).join(' ')));
    const found = d.importReport.items.find((i) => i.kind === 'legacyFound')!;
    expect(found.data).toMatchObject({ fonts: [FONT], language: 'hi', gaps: 0, checked: 'nofonts' });
    const ask = d.importReport.items.filter((i) => i.kind === 'legacyWord');
    expect(ask.length).toBe(found.data.kinds);
    for (const w of ask) expect(w.where.secId, String(w.data.word)).toBeTruthy();
    const card = document.querySelector('.ir-legacy')!;
    expect(card.textContent).toContain(t('legacy.head'));
    expect(card.textContent).toContain(t('legacy.noCheck'));
    expect(card.querySelectorAll('svg.ir-ink path').length).toBe(Math.min(5, ask.length));
    expect(JSON.stringify(d.importReport)).not.toMatch(/M-?\d+ -?\d+L/); // the drawings are never stored with the book
  }, 120_000);

  it('without its font it is refused, and the desk is left as it was', async () => {
    fresh();
    const before = JSON.stringify(m.api.snapshotBookDoc());
    await expect(m.api.readImportFile(fileOf('old-book.docx', legacyDocx(false)))).rejects.toMatchObject({ userMessage: t('legacy.refuse.nofont', { fonts: FONT }) });
    expect(JSON.stringify(m.api.snapshotBookDoc())).toBe(before);
    expect(stopped.length).toBe(1);
  }, 60_000);

  it('Cancel stops the worker', async () => {
    fresh();
    const gone = new Error('cancelled');
    await expect(m.api.readImportFile(fileOf('old-book.docx', legacyDocx()), { progress: (s: string) => { if (s === 'rescue') throw gone; } })).rejects.toBe(gone);
    expect(stopped).toEqual(started);
  }, 60_000);
});
