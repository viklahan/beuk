import 'fake-indexeddb/auto';
import { createRequire } from 'node:module';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { importBook } from '../../src/book/editor/index';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { loadClosure, setClosureLang, setClosureT, type Closure } from '../src/closure/index';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { desk } from '../src/environment/page';
import { exportReset, exportRun, loadSerialize } from '../src/export/state';
import { styleRelease } from '../src/style/session';
import { DUMAS, fixtures } from './fixtures';

/* BEUK:taskbusy (V, 2026-12-01, on a long book's export: "I thought the app froze"). A task's EPUB build writes its
   section pages ahead, a slice at a time, giving the page back between slices (client/index.html epubFilesMade,
   taskBusySlicer); the package must be epubFiles' own, byte for byte. Here, for every fixture and preset, with the page
   given back for real (a seam whose yield waits a task) and with every slice forced short: the same files, in the same
   order, with the same bytes — the one per-build field, package.opf's dcterms:modified (the build's time), masked. */

type Rec = Record<string, unknown>;
createRequire(import.meta.url)('../../client/assets/vendor/jszip.min.js'); // its UMD sets the global JSZip (the closure's)
const JSZip = (globalThis as unknown as { JSZip: { loadAsync: (b: ArrayBuffer) => Promise<{ files: Record<string, { dir: boolean; async: (t: 'string') => Promise<string> }> }> } }).JSZip;
async function entries(blob: Blob): Promise<string[]> {
  const z = await JSZip.loadAsync(await blob.arrayBuffer());
  const out: string[] = [];
  for (const n of Object.keys(z.files)) if (!z.files[n]!.dir) out.push(n + '' + (await z.files[n]!.async('string')));
  return out;
}
type EpubFile = { path: string; content: unknown; binary?: boolean };
type Api = {
  epubFiles: (id?: string) => EpubFile[];
  epubFilesMade: (id: string | undefined, job: unknown) => Promise<EpubFile[]>;
  boxSetFiles: (id?: string) => EpubFile[];
  boxSetFilesMade: (id: string | undefined, job: unknown) => Promise<EpubFile[]>;
  bookDocToVolume: (book: Rec, name: string) => Rec;
  buildDocxBlob: (job?: unknown) => Promise<Blob>;
  acxBuildPlan: () => Rec;
  acxZipEntries: (plan: Rec) => unknown[];
  acxZipEntriesMade: (plan: Rec, job: unknown) => Promise<unknown[]>;
  PLATFORM_PRESETS: { id: string }[];
};
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
let c: Closure;
beforeAll(async () => {
  c = await loadClosure();
  await loadSerialize();
  setClosureT(t);
  setClosureLang('en');
});
afterEach(() => {
  desk.ydoc = null;
  exportReset();
  styleRelease();
  delete (window as unknown as Rec).beukTaskBusy;
});
const MASK = (f: EpubFile) => (f.path.endsWith('.opf') ? String(f.content).replace(/<meta property="dcterms:modified">[^<]*<\/meta>/, '(modified)') : String(f.content));
const flat = (files: EpubFile[]) => files.map((f) => f.path + '\u0001' + (f.binary ? 'b' : 't') + '\u0001' + MASK(f));

describe('a task’s EPUB build, given back to the page between its pages, is epubFiles’ package byte for byte', () => {
  it('on every fixture and preset (Dumas, Valois and Oz on three), with the page given back between slices', async () => {
    // the studio's seam, as 1.0's taskBusyYield meets it: one task given back each time (a timer), and Date.now moved
    // on 50 ms per call so every page is a slice of its own (the most givings-back a build can have)
    let yields = 0;
    (window as unknown as Rec).beukTaskBusy = { yield: () => new Promise<void>((r) => setTimeout(() => { yields++; r(); }, 0)) };
    const realNow = Date.now;
    let skew = 0;
    Date.now = () => realNow() + (skew += 50);
    let compared = 0;
    try {
      for (const f of fixtures('all')) {
        if (!Array.isArray(f.book.sections)) continue;
        const y = new Y.Doc();
        importBook(structuredClone(f.book), y);
        desk.ydoc = y;
        exportReset();
        const presets = f.name === DUMAS || /valois|oz-14/.test(f.name) ? ['generic', 'kdp', 'apple'] : (c.api as unknown as Api).PLATFORM_PRESETS.map((p) => p.id);
        for (const id of presets) {
          let made: Promise<EpubFile[]> | undefined;
          let direct: EpubFile[] = [];
          exportRun((cc) => {
            const api = cc.api as unknown as Api;
            direct = api.epubFiles(id);
            made = api.epubFilesMade(id, {});
          });
          const got = await made!;
          expect(flat(got), `${f.name} ${id}`).toEqual(flat(direct));
          compared++;
        }
        y.destroy();
      }
    } finally {
      Date.now = realNow;
    }
    expect(compared).toBeGreaterThan(20);
    expect(yields, 'the page was given back').toBeGreaterThan(100);
  }, 600_000);

  it('a box set (Dumas with Chicot and Oz as volumes two and three), on three presets, with the page given back between slices', async () => {
    let yields = 0;
    (window as unknown as Rec).beukTaskBusy = { yield: () => new Promise<void>((r) => setTimeout(() => { yields++; r(); }, 0)) };
    const realNow = Date.now;
    let skew = 0;
    Date.now = () => realNow() + (skew += 50);
    const all = fixtures('all');
    const doc = (name: string) => structuredClone(all.find((x) => x.name === name)!.book) as Rec;
    try {
      const y = new Y.Doc();
      importBook(doc(DUMAS), y);
      desk.ydoc = y;
      exportReset();
      for (const id of ['generic', 'kdp', 'apple']) {
        let made: Promise<EpubFile[]> | undefined;
        let direct: EpubFile[] = [];
        exportRun((cc) => {
          const api = cc.api as unknown as Api;
          const st = cc.getState() as Rec;
          if (!(st.boxSetVolumes as unknown[]).length) {
            (st.boxSetVolumes as unknown[]).push(api.bookDocToVolume(doc('real/valois-02-chicot'), 'chicot.json'), api.bookDocToVolume(doc('real/oz-14-glinda'), 'glinda.json'));
          }
          direct = api.boxSetFiles(id);
          made = api.boxSetFilesMade(id, {});
        });
        const got = await made!;
        expect(direct.length, id).toBeGreaterThan(100);
        expect(flat(got), id).toEqual(flat(direct));
      }
      y.destroy();
    } finally {
      Date.now = realNow;
    }
    expect(yields, 'the page was given back').toBeGreaterThan(100);
  }, 600_000);

  it('Word: the document written a slice at a time is the one written at once, entry for entry, on every fixture', async () => {
    let yields = 0;
    (window as unknown as Rec).beukTaskBusy = { yield: () => new Promise<void>((r) => setTimeout(() => { yields++; r(); }, 0)) };
    const realNow = Date.now;
    let skew = 0;
    Date.now = () => realNow() + (skew += 50);
    let compared = 0;
    try {
      for (const f of fixtures('all')) {
        if (!Array.isArray(f.book.sections)) continue;
        const y = new Y.Doc();
        importBook(structuredClone(f.book), y);
        desk.ydoc = y;
        exportReset();
        // one after the other: the two builds share 1.0's numbering and links (docxNums, docxLinks)
        let p: Promise<Blob> | undefined;
        exportRun((cc) => void (p = (cc.api as unknown as Api).buildDocxBlob()));
        const direct = await entries(await p!);
        exportRun((cc) => void (p = (cc.api as unknown as Api).buildDocxBlob({})));
        const made = await entries(await p!);
        expect(made, f.name).toEqual(direct);
        compared++;
        y.destroy();
      }
    } finally {
      Date.now = realNow;
    }
    expect(compared).toBeGreaterThan(10);
    expect(yields, 'the page was given back').toBeGreaterThan(50);
  }, 600_000);

  it('the audio script: its entries made a script at a time are the ones made at once, on every fixture', async () => {
    let yields = 0;
    (window as unknown as Rec).beukTaskBusy = { yield: () => new Promise<void>((r) => setTimeout(() => { yields++; r(); }, 0)) };
    const realNow = Date.now;
    let skew = 0;
    Date.now = () => realNow() + (skew += 50);
    let compared = 0;
    try {
      for (const f of fixtures('all')) {
        if (!Array.isArray(f.book.sections)) continue;
        const y = new Y.Doc();
        importBook(structuredClone(f.book), y);
        desk.ydoc = y;
        exportReset();
        let direct = '';
        let p: Promise<unknown[]> | undefined;
        exportRun((cc) => {
          const api = cc.api as unknown as Api;
          direct = JSON.stringify(api.acxZipEntries(api.acxBuildPlan()));
        });
        exportRun((cc) => {
          const api = cc.api as unknown as Api;
          p = api.acxZipEntriesMade(api.acxBuildPlan(), {});
        });
        const made = JSON.stringify(await p!);
        expect(made.length, f.name).toBeGreaterThan(100);
        expect(made === direct, f.name).toBe(true);
        compared++;
        y.destroy();
      }
    } finally {
      Date.now = realNow;
    }
    expect(compared).toBeGreaterThan(10);
    expect(yields, 'the page was given back').toBeGreaterThan(50);
  }, 600_000);
});
