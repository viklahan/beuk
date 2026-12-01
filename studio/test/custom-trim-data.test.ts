import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import * as Y from 'yjs';
import { beforeAll, describe, expect, it } from 'vitest';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { loadClosure, setClosureLang, setClosureT, type Closure, type StoreAudit } from '../src/closure/index';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { arriveForExport } from '../src/export/state';
import { exportSafe } from '../src/export/safe';
import { loadPrint, type PrintClosure } from '../src/print/print';
import { backupJson, parseBackup } from '../src/book/backup';
import { exportBook, importBook } from '../../src/book/editor/index';
import { readBook } from '../../src/book/read';
import { installCanvas } from './print-fixture';

/* BEUK:customtrim (2026-11-30): the writer's own trim size, through the studio's lifted 1.0 code and the book format —
   the print file's page size (print's module), the wrap calculator and the store check (the main closure), and a
   backup round trip through the 2.0 book (Y.Doc → backup file → Y.Doc), as 1.0 reads it back. And the words: English
   and the UNSIGNED drafts in the 14 other interface languages, listed in docs/strings-pending-signoff.md. */

type Rec = Record<string, unknown>;
type Api = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
let c: Closure;
let pc: PrintClosure;
beforeAll(async () => {
  c = await loadClosure();
  pc = await loadPrint();
  setClosureT(t);
  setClosureLang('en');
  installCanvas();
});
const PARA = 'The tide came in over the mud flats and the gulls rose all at once, crying over the harbour while the ferry sounded its horn twice for the far shore.';
/** 1.0's empty book with a chapter of words, at `trim`. */
function book(trim: string): Rec {
  const b = structuredClone((c.api as Api).buildEmptyBook()) as Rec;
  const ch = (b.sections as Rec[]).find((s) => s.type === 'chapter')!;
  ch.title = 'One';
  ch.content = Array.from({ length: 30 }, () => PARA).join('\n\n');
  b.printTrim = trim;
  return b;
}
/** 1.0's state of `b` (applyBookDoc, as the export builds it), set into `into`. */
function stateOf(b: Rec, into: { setState: (s: never) => void }): Rec {
  const st = arriveForExport(c, structuredClone(b)) as unknown as Rec;
  exportSafe(c, st as never, b);
  into.setState(st as never);
  return st;
}

describe('your own trim size, in the studio’s lifted code and the book format', () => {
  it("a custom trim reaches the print file's page size (print's module: buildPrintCss, buildPrintHtml, the file name)", async () => {
    stateOf(book('custom-148x210mm'), pc);
    const a = pc.api as Api;
    const tr = a.trimSize() as { id: string; w: number; h: number; label: string };
    expect(tr.id).toBe('custom-148x210mm');
    expect(tr.w * 25.4).toBeCloseTo(148, 9);
    expect(tr.h * 25.4).toBeCloseTo(210, 9);
    expect(tr.label).toBe('148 × 210 mm (5.827 × 8.268 in)');
    const size = 'size: ' + tr.w + 'in ' + tr.h + 'in;';
    expect(a.buildPrintCss('custom-148x210mm', false)).toContain(size);
    expect(pc.vars.buildPrintHtml()).toContain(size);
    expect(a.printFilename()).toMatch(/-print-custom-148x210mm\.html$/);
    // a size that cannot be a page, stored by hand: 6 × 9, as an unknown trim always was
    stateOf(book('custom-1x9in'), pc);
    expect((pc.api as Api).trimSize().id).toBe('6x9');
    expect(pc.vars.buildPrintHtml()).toContain('size: 6in 9in;');
  });

  it('the wrap calculator works at the book’s own size (spine and wrap), and a wrap’s own standard trim stands', () => {
    stateOf(book('custom-5.3x7.9in'), c);
    const a = c.api as Api;
    const d = a.wrapDims({ wrap: { trim: '', pages: 200, paper: 'white', customFactor: 0.0025, blurb: '', quote: '', imprint: '' } });
    expect(d.trim.id).toBe('custom-5.3x7.9in');
    expect(d.totalW).toBeCloseTo(5.3 * 2 + 200 * 0.002252 + d.bleed * 2, 9);
    expect(d.totalH).toBeCloseTo(7.9 + d.bleed * 2, 9);
    expect(a.wrapDims({ wrap: { trim: '6x9', pages: 200, paper: 'white' } }).trim.id).toBe('6x9');
  });

  it('the store check: a standard size passes, one inside a store’s custom-trim range passes there, one outside fails', () => {
    const a = c.api as Api;
    const verdict = (trim: string, store: string) => {
      const st = stateOf(book(trim), c);
      st.printTrim = trim;
      a.storeUi.server = null;
      const r = (a.storeAudit({ store, binding: 'paperback', ink: 'bw_white', attestSpine: false }) as StoreAudit).groups.interior.find((x) => x.id === 'trim')!;
      return [r.status, r.evidence] as const;
    };
    expect(verdict('6x9', 'kdp')[0]).toBe('pass');
    const [inStatus, inWords] = verdict('custom-5.3x7.9in', 'ingramspark');
    expect(inStatus).toBe('pass');
    expect(inWords).toBe(t('store.c.trim.okCustom', { trim: '5.3 × 7.9 in', store: 'IngramSpark', range: '4–8.5 × 6–11 in' }));
    // KDP paperback's own custom trim size, 4–8.5 × 6–11.69 in (KDP help G201834180); KDP hardcover has none
    // (BEUK:kdpcustom: KDP's one range is the same for every paper, so its verdict says so, not "for this paper")
    expect(verdict('custom-5.3x7.9in', 'kdp')).toEqual(['pass', t('store.c.trim.okCustomAny', { trim: '5.3 × 7.9 in', store: 'Amazon KDP', range: '4–8.5 × 6–11.69 in' })]);
    expect(verdict('custom-148x210mm', 'kdp')[0]).toBe('pass');
    expect(verdict('custom-9x12in', 'ingramspark')[0]).toBe('fail');
    expect(verdict('custom-9x12in', 'kdp')[0]).toBe('fail');
  });

  it('a backup round trip keeps it: 2.0’s book (Y.Doc) → its backup file → read back (readBook, no warning for it) → 1.0’s applyBookDoc', () => {
    const b = book('custom-14.8x21cm');
    const first = readBook(b);
    expect(first.status).toBe('ok');
    expect(first.warnings.filter((w) => w.path === 'printTrim')).toEqual([]);
    const ydoc = new Y.Doc();
    importBook(first.book, ydoc);
    const text = backupJson(exportBook(ydoc));
    const parsed = parseBackup(text);
    expect(parsed).not.toBeNull();
    const again = readBook(parsed);
    expect(again.status).toBe('ok');
    expect((again.book as unknown as Rec).printTrim).toBe('custom-14.8x21cm');
    const y2 = new Y.Doc();
    importBook(again.book, y2);
    expect(exportBook(y2).printTrim).toBe('custom-14.8x21cm');
    const st = stateOf(exportBook(y2), c);
    expect(st.printTrim).toBe('custom-14.8x21cm');
    expect((c.api as Api).trimSize().label).toBe('14.8 × 21 cm (5.827 × 8.268 in)');
  });
});

/* ---- the words ---- */
const SRC = path.join(import.meta.dirname, '..', 'src');
const pack = (code: string) => JSON.parse(readFileSync(path.join(SRC, 'generated', 'packs', code + '.json'), 'utf8')) as Record<string, string>;
const holes = (s: string) => (s.match(/\{\w+\}/g) || []).sort();
const enPack = pack('en');
const KEYS = Object.keys(enPack).filter((k) => k.startsWith('trim.') || k.startsWith('ruler.') || k === 'exp.rectoDescRtl').sort();
const PAGE = readFileSync(path.join(import.meta.dirname, '..', '..', 'client', 'index.html'), 'utf8');

describe('your own trim size and the page rulers: the words', () => {
  it('there are 19, and the page uses every one', () => {
    expect(KEYS.length).toBe(19);
    for (const k of KEYS) expect(PAGE.includes('"' + k + '"') && (PAGE.includes('t("' + k + '"') || PAGE.includes('"' + k + '" : "') || PAGE.includes('data-i18n="' + k + '"') || PAGE.includes('t("ruler." + ')), k).toBe(true);
  });
  it('every interface language has every key, as text of its own, with the English placeholders', () => {
    for (const code of meta.order) {
      const p = pack(code);
      for (const k of KEYS) {
        expect(typeof p[k] === 'string' && p[k] !== '', `${code} ${k}`).toBe(true);
        expect(holes(p[k]!), `${code} ${k}`).toEqual(holes(enPack[k]!));
      }
      if (code !== 'en') expect(KEYS.filter((k) => p[k] !== enPack[k]).length, code + ' has its own text for most keys').toBeGreaterThan(KEYS.length - 3);
    }
  });
  it('docs/strings-pending-signoff.md lists every key as a draft, and approves none', () => {
    const doc = readFileSync(path.join(import.meta.dirname, '..', '..', 'docs', 'strings-pending-signoff.md'), 'utf8');
    const at = doc.indexOf('Your own trim size and the page rulers (');
    expect(at).toBeGreaterThan(0);
    const sec = doc.slice(at);
    expect(sec).toContain('not approved');
    for (const k of KEYS) expect(sec, k).toContain('### `' + k + '`');
    expect(sec.toLowerCase()).not.toMatch(/\bapproved by\b|\bsigned off by v\b/);
  });
});
