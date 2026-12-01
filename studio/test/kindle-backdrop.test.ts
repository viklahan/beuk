import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { importBook } from '../../src/book/editor/index';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { loadClosure, setClosureLang, setClosureT, type EpubFile } from '../src/closure/index';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { desk } from '../src/environment/page';
import { exportReset, exportRun } from '../src/export/state';
import { styleRelease } from '../src/style/session';
import { fixtures } from './fixtures';

/* BEUK:kindlebackdrop (client/index.html), V's rulings of 2026-12-01: "Warn + show the truth", then "note plus leave it out
   of the KDP file". Kindle Previewer 4.0.5 showed a chapter's backdrop gone (the words fine), so the KDP preset's package
   leaves the backdrop out entirely: no .bd-layer, no backdrop rules in blitz.css, no picture file that only the backdrop
   used. Every other preset is as it was (the EPUB parity captures prove byte for byte). The book keeps its backdrops. */

type Rec = Record<string, unknown>;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
beforeAll(async () => {
  await loadClosure();
  setClosureT(t);
  setClosureLang('en');
});
afterEach(() => {
  desk.ydoc = null;
  exportReset();
  styleRelease();
});

const LANTERN = 'real/lantern-coast-book-one';
const lantern = () => structuredClone(fixtures('real').find((x) => x.name === LANTERN)!.book) as Rec & { sections: Rec[]; images: Rec[] };
function files(doc: Rec, preset: string): EpubFile[] {
  const y = new Y.Doc();
  importBook(doc, y);
  desk.ydoc = y;
  exportReset();
  return exportRun((cc) => cc.api.epubFiles(preset) as EpubFile[])!;
}
const text = (fs: EpubFile[], p: string) => String(fs.find((f) => f.path === p)?.content ?? '');
const all = (fs: EpubFile[]) => fs.filter((f) => !f.binary).map((f) => String(f.content)).join('\n');
const BACKDROP_RULES = ['.ch-wrap {', '.ch-wrap > :not(.bd-layer)', '.chapter-opening.has-bd', '.bd-layer {', '.bd-whisper', '.bd-soft', '.bd-strong', '.bd-spread'];

describe('the KDP file leaves chapter backdrops out', () => {
  it('Lantern Coast: the generic file carries its five backdrops; the KDP file has no layer, no backdrop rule and no backdrop-only picture', () => {
    const b = lantern();
    const bdIds = b.sections.filter((s) => s.backdropId).map((s) => String(s.backdropId));
    expect(bdIds.length).toBe(5);
    const gen = files(b, 'generic'), kdp = files(lantern(), 'kdp');
    // generic: as before
    expect(all(gen).match(/class="bd-layer /g)?.length).toBe(5);
    for (const r of BACKDROP_RULES) expect(text(gen, 'OEBPS/Styles/blitz.css'), r).toContain(r);
    const picOf = (fs: EpubFile[], id: string) => fs.some((f) => f.path.startsWith('OEBPS/Images/') && f.path.includes('-' + id + '.'));
    for (const id of bdIds) expect(picOf(gen, id), id).toBe(true);
    // kdp: nothing of the backdrop
    expect(all(kdp)).not.toMatch(/bd-layer|has-backdrop|has-bd|ch-wrap/);
    for (const r of BACKDROP_RULES) expect(text(kdp, 'OEBPS/Styles/blitz.css'), r).not.toContain(r);
    // the backdrops are used by nothing else in this book (the plates are the left halves): their files and manifest items go
    for (const id of bdIds) {
      expect(picOf(kdp, id), id).toBe(false);
      expect(text(kdp, 'OEBPS/package.opf'), id).not.toContain('img-' + id + '"');
    }
    // the rest of the chapter is as the generic file's: the plate pages, the opening's words
    const withBd = gen.filter((f) => !f.binary && String(f.content).includes('class="bd-layer ')).map((f) => f.path);
    expect(withBd.length).toBe(5);
    const ch = (fs: EpubFile[]) => text(fs, withBd[0]!);
    expect(ch(kdp)).toContain('<header class="chapter-opening ch-');
    expect(ch(kdp)).toBe(ch(gen).replace(/<div class="ch-wrap has-backdrop">/, '').replace(/ has-bd"/, '"').replace(/<div class="bd-layer [^>]*><\/div>/, '').replace(/<\/div>(\n<\/body>)/, '$1'));
    expect(kdp.filter((f) => /plate_\d+\.xhtml$/.test(f.path)).map((f) => f.path)).toEqual(gen.filter((f) => /plate_\d+\.xhtml$/.test(f.path)).map((f) => f.path));
  });

  it('a picture the backdrop shares with another use still ships in the KDP file', () => {
    const b = lantern();
    const s = b.sections.find((x) => x.backdropId)!;
    s.backdropId = s.plateId; /* the plate's own picture as the backdrop too */
    const kdp = files(b, 'kdp');
    expect(kdp.some((f) => f.path.startsWith('OEBPS/Images/') && f.path.includes('-' + String(s.plateId) + '.'))).toBe(true);
    expect(all(kdp)).not.toContain('bd-layer');
  });

  it('the book itself keeps its backdrops, and the preview’s stylesheet keeps the backdrop rules', () => {
    const b = lantern();
    files(b, 'kdp');
    const after = exportRun((cc) => ({ ids: ((cc.getState() as unknown as Rec).sections as Rec[]).filter((s) => s.backdropId).length, css: String(cc.api.buildBookCss('.fc-page')), epubCss: String(cc.api.buildBookCss('')) }))!;
    expect(after.ids).toBe(5);
    expect(after.css).toContain('.fc-page .bd-layer {');
    // the switch is put back after the KDP build: a book stylesheet built afterwards is the full one
    expect(after.epubCss).toContain('.bd-layer {');
  });
});

describe('the words of BEUK:kindlebackdrop', () => {
  const ROOT = path.join(import.meta.dirname, '..', '..');
  const SRC = path.join(import.meta.dirname, '..', 'src');
  const pack = (code: string) => JSON.parse(readFileSync(path.join(SRC, 'generated', 'packs', code + '.json'), 'utf8')) as Record<string, string>;
  const holes = (s: string) => (s.match(/\{\w+\}/g) || []).sort();
  const NEW = ['store.ebk.f.backdrops', 'store.ebk.note.backdropsOut', 'preview.backdropKindle'];
  const KEYS = [...NEW, 'store.ebk.note.position'];
  it('every interface language has every key, as text of its own, with the English placeholders', () => {
    const en0 = pack('en');
    for (const code of meta.order) {
      const p = pack(code);
      for (const k of KEYS) {
        expect(typeof p[k] === 'string' && p[k] !== '', `${code} ${k}`).toBe(true);
        expect(holes(p[k]!), `${code} ${k}`).toEqual(holes(en0[k]!));
      }
      if (code !== 'en') expect(KEYS.filter((k) => p[k] === en0[k]), code + ' has its own text').toEqual([]);
    }
    // what the English says: the evidence and its source, never a ruling by KDP
    expect(en0['store.ebk.note.position']).toContain('Kindle Previewer 4.0.5');
    expect(en0['store.ebk.note.position']).toContain('not a ruling from KDP');
    expect(en0['preview.backdropKindle']).toBe('Backdrop not shown on Kindle');
  });
  it('docs/strings-pending-signoff.md section 28 lists every key as an UNSIGNED draft, and approves none', () => {
    const doc = readFileSync(path.join(ROOT, 'docs', 'strings-pending-signoff.md'), 'utf8');
    const at = doc.indexOf('## 28. Chapter backdrops on Kindle');
    expect(at).toBeGreaterThan(0);
    const sec = doc.slice(at);
    expect(sec).toContain('UNSIGNED');
    expect(sec).toContain('not approved');
    for (const k of KEYS) expect(sec, k).toContain('### `' + k + '`');
    expect(sec.toLowerCase()).not.toMatch(/\bapproved by\b|\bsigned off by v\b/);
  });
});
