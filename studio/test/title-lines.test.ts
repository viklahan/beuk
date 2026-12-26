import 'fake-indexeddb/auto';
import { beforeAll, describe, expect, it } from 'vitest';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { loadClosure, setClosureLang, setClosureT, type Closure } from '../src/closure/index';
import { arriveForExport } from '../src/export/state';
import { exportSafe } from '../src/export/safe';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { installStandIns } from './across-fixture';
import { fixtures } from './fixtures';
import { WHOLE_HEADS } from './whole-titles-strip';

/* BEUK:scriptfonts — Nastaliq needs two lines' room (SCRIPT_FONTS minLeading). The book's text had it; its titles, its
   tables and the blocks that set their own leading did not, so a title of two lines printed over itself. */
type Rec = Record<string, unknown>;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
let c: Closure;
beforeAll(async () => {
  installStandIns();
  c = await loadClosure();
  setClosureT(t);
  setClosureLang('en');
}, 180_000);
const SCOPES = ['', '.fc-page', '.piv-book', '.zen-book'];
function css(lang: string, scope = '', theme: Rec = {}): string {
  const book = structuredClone(fixtures('all').find((f) => f.name === 'real/bookbinders-letter')!.book) as Rec;
  book.meta = Object.assign({}, book.meta as Rec, { language: lang });
  book.theme = Object.assign({}, book.theme as Rec, theme);
  const st = arriveForExport(c, book) as unknown as Rec;
  exportSafe(c, st as never, book);
  c.setState(st as never);
  return String(c.api.buildBookCss(scope));
}
/** Every line-height a stylesheet gives as a number, with its rule's selector; not a drop cap's, a raised figure's (0) or a drawn signature's. */
const leads = (sheet: string) => [...sheet.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]*)\{([^{}]*)\}/g)]
  .flatMap(([, sel, body]) => [...body!.matchAll(/line-height: ([\d.]+)(?=;| |$)/g)].map((m) => [sel!.trim(), Number(m[1])] as const))
  .filter(([sel, v]) => v > 0 && !/\.dropcap|\.sig-glyph|\.tp-sig/.test(sel));

describe("a script that needs room between its lines has it in every title and table", () => {
  it('Urdu: no title, table or block under 2, on every surface', () => {
    for (const scope of SCOPES) {
      const all = leads(css('ur', scope));
      for (const name of ['.chapter-title', '.part-title', '.vol-title', '.tp-title', '.tbl table', '.tbl caption']) expect(all.map(([sel]) => sel).some((s) => s.endsWith(name)), name).toBe(true);
      expect(all.filter(([, v]) => v < 2), scope).toEqual([]);
    }
  });
  it('Arabic, Hindi and English titles keep their own leading', () => {
    for (const lang of ['ar', 'hi', 'en']) {
      const all = Object.fromEntries(leads(css(lang)));
      expect([all['.chapter-title'], all['.part-title'], all['.vol-title'], all['.tp-title'], all['.tbl table']], lang).toEqual([1.2, 1.18, 1.18, 1.15, 1.35]);
    }
  });
});

/* A title or a head is never divided: the text's hyphens stop at it (a soft hyphen the writer typed still counts), and a
   single word wider than the line is broken at the line's edge, without a hyphen, rather than run off the page. */
describe('titles and heads are not hyphenated', () => {
  it('on every surface, with the book hyphenating its text', () => {
    for (const scope of SCOPES) {
      const sheet = css('en', scope, { hyphens: true });
      const S = scope ? scope + ' ' : '';
      const rule = [...sheet.matchAll(/([^{}]*)\{([^{}]*)\}/g)].filter((m) => /hyphens: manual/.test(m[2]!) && m[1]!.includes('.chapter-title'));
      expect(rule.length, scope).toBe(1);
      const sels = rule[0]![1]!.trim().split(',').map((x) => x.trim());
      expect(sels).toEqual(WHOLE_HEADS.map((h) => S + h));
      expect(rule[0]![2]).toContain('-webkit-hyphens: manual');
      expect(rule[0]![2]).toContain('overflow-wrap: break-word');
      expect(sheet).toMatch(/hyphens: auto/); /* the text still hyphenates */
    }
  });
});
