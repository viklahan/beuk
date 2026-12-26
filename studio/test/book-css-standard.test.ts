import 'fake-indexeddb/auto';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { loadClosure, setClosureLang, setClosureT, type Closure } from '../src/closure/index';
import { arriveForExport } from '../src/export/state';
import { exportSafe } from '../src/export/safe';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { installStandIns } from './across-fixture';
import { fixtures } from './fixtures';
import { stripWholeTitles } from './whole-titles-strip';

/* Engine extraction, step 2 (docs/engine-extraction-plan.md): buildBookCss moves out of client/index.html into
   src/book/css/, and the book's stylesheet must not move by a byte.

   fixtures/book-css/main.json holds, recorded on main dca9b7a4 BEFORE the move (BEUK_BOOKCSS_RECORD=1), the sha256 of
   buildBookCss for every preset theme × the four chapter header styles × with and without a header design (the theme
   creator's) × a left-to-right and a right-to-left book × each variant below, over the four scopes the studio uses:
   the EPUB / print / standalone file (""), the preview (".fc-page", with its dark phone frame), the print view
   (".piv-book") and Zen (".zen-book", with Candlelight's dark surfaces). One hash per combination covers its four
   scopes (the four stylesheets, JSON-encoded together). The variants reach every input of the stylesheet: the book
   colour (accent, tint, drop cap: the dark-surface shades included), Fine-tune's steps, the display faces (a script
   heading face, a display body face), a ragged block-paragraph theme, and three book contents that switch rules on
   (a chapter epigraph, a heading below h3, a plate shown whole). Plus the client-side EPUB package's stylesheet
   (generic and the KDP preset, which leaves the backdrop rules out) for every real fixture book.
   Each variant must change at least one stylesheet against the base, so a variant that reaches nothing fails here
   instead of passing for nothing. */

type Rec = Record<string, unknown>;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
const DIR = path.join(import.meta.dirname, 'fixtures', 'book-css');
const MAIN = path.join(DIR, 'main.json');
const RECORD = process.env.BEUK_BOOKCSS_RECORD === '1';
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

let c: Closure;
beforeAll(async () => {
  installStandIns();
  c = await loadClosure();
  setClosureT(t);
  setClosureLang('en');
}, 180_000);

const fixture = (name: string): Rec => structuredClone(fixtures('all').find((f) => f.name === name)!.book);
/** 1.0's state of `book` as the export builds it (arriveForExport, then the export's corrections), set into the closure. */
function on(book: Rec): void {
  const st = arriveForExport(c, structuredClone(book)) as unknown as Rec;
  exportSafe(c, st as never, book);
  c.setState(st as never);
}
const STYLES = ['classic_centered', 'modern_stacked', 'editorial_left', 'ornate_framed'];
const SCOPES = ['', '.fc-page', '.piv-book', '.zen-book'];
const BASE = 'real/bookbinders-letter';

/** The first chapter of `book`, changed by `fn`. */
const firstChapter = (fn: (s: Rec) => void) => (book: Rec): void => {
  const s = (book.sections as Rec[]).find((x) => x.type === 'chapter')!;
  fn(s);
};
type Variant = { theme?: Rec; colour?: Rec; book?: (b: Rec) => void };
const VARIANTS: Record<string, Variant> = {
  base: {},
  colour: { colour: { accent: '#b4441c', tint: '#fbf5e6', dropCap: '#7a1f2b' } },
  'colour-dark': { colour: { accent: '#1f3a64', tint: '', dropCap: '#1f62a8' } },
  'fine-larger-wide': { theme: { titleScale: 'larger', titleTracking: 'wide' } },
  'fine-smaller-open': { theme: { titleScale: 'smaller', titleTracking: 'open' } },
  'display-script': { theme: { headFont: 'Pinyon Script' } },
  'display-faces': { theme: { headFont: 'Abril Fatface', bodyFont: 'Patrick Hand' } },
  'block-ragged': { theme: { paraMode: 'block', justify: false, hyphens: false, dropDepth: 2, indentDepth: '2em', fontSize: 19, lineHeight: 1.7 } },
  epigraph: { book: firstChapter((s) => { s.epigraph = { text: 'Salt keeps.', attributedTo: 'the ledger' }; }) },
  'deep-heading': { book: firstChapter((s) => { s.content = String(s.content) + '\n\n### A heading below h3\n\nAnd its text.'; }) },
  'whole-plate': { book: firstChapter((s) => { s.plateFit = 'whole'; }) },
};

/** Every combination's four stylesheets, hashed together, by its name. */
function cssMatrix(): Record<string, string> {
  const out: Record<string, string> = {};
  const base = fixture(BASE);
  for (const [vname, v] of Object.entries(VARIANTS)) {
    for (const p of c.api.PRESETS) {
      for (const style of STYLES) {
        for (const hd of [false, true]) {
          for (const lang of ['en', 'ar']) {
            const theme: Rec = Object.assign({}, p.theme as Rec, { headerStyle: style }, v.theme || {});
            if (hd) theme.header = { title: { size: 2.3 }, number: { size: 0.9 } };
            const book: Rec = Object.assign(structuredClone(base), { theme, activePreset: null, meta: Object.assign({}, base.meta as Rec, { language: lang }) });
            if (v.colour) book.colour = v.colour;
            if (v.book) v.book(book);
            on(book);
            const css = SCOPES.map((sc) => stripWholeTitles(String(c.api.buildBookCss(sc)), sc));
            out[[vname, p.id, style, hd ? 'hd' : '-', lang].join(' ')] = sha(JSON.stringify(css));
          }
        }
      }
    }
  }
  return out;
}
/** The client-side EPUB package's stylesheet for every real book, generic and KDP. */
function packageCss(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of fixtures('real')) {
    on(structuredClone(f.book));
    for (const preset of ['generic', 'kdp']) {
      const css = c.api.epubFiles(preset).find((x) => x.path === 'OEBPS/Styles/blitz.css');
      out[f.name + ' ' + preset] = css ? sha(stripWholeTitles(String(css.content))) : '(none)';
    }
  }
  return out;
}

describe('the book stylesheet is byte for byte what main made before the move to src/book/css', () => {
  it.runIf(RECORD)('records main\'s stylesheets (BEUK_BOOKCSS_RECORD=1, on main before the move only)', () => {
    mkdirSync(DIR, { recursive: true });
    const out = { css: cssMatrix(), packageCss: packageCss() };
    writeFileSync(MAIN, JSON.stringify(out, null, 2) + '\n');
    expect(Object.keys(out.css).length).toBe(Object.keys(VARIANTS).length * c.api.PRESETS.length * STYLES.length * 2 * 2);
  }, 900_000);

  it.skipIf(RECORD)('every preset × header style × design × direction × variant, in all four scopes', () => {
    expect(existsSync(MAIN), 'the baseline recorded on main').toBe(true);
    const main = JSON.parse(readFileSync(MAIN, 'utf8')) as { css: Record<string, string> };
    const now = cssMatrix();
    expect(Object.keys(now).length).toBe(Object.keys(main.css).length);
    const off = Object.keys(main.css).filter((k) => now[k] !== main.css[k]);
    expect(off, 'combinations whose stylesheet moved').toEqual([]);
    // every variant reaches the stylesheet somewhere (else it proves nothing)
    for (const vname of Object.keys(VARIANTS).filter((n) => n !== 'base')) {
      const moved = Object.keys(now).filter((k) => k.startsWith(vname + ' ') && now[k] !== now['base ' + k.slice(vname.length + 1)]);
      expect(moved.length, vname + ' changes no stylesheet').toBeGreaterThan(0);
    }
  }, 900_000);

  it.skipIf(RECORD)('the EPUB package\'s stylesheet (generic, KDP) for every real book', () => {
    const main = JSON.parse(readFileSync(MAIN, 'utf8')) as { packageCss: Record<string, string> };
    expect(packageCss()).toEqual(main.packageCss);
  }, 600_000);
});
