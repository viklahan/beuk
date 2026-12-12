import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import * as Y from 'yjs';
import { exportBook, getMetaValue, importBook } from '../../src/book/editor/index';
import { readBook } from '../../src/book/read';
import { KNOWN } from '../../src/book/schema';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { loadClosure, setClosureLang, setClosureT, type Closure, type EpubFile } from '../src/closure/index';
import { arriveForExport } from '../src/export/state';
import { exportSafe } from '../src/export/safe';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { desk } from '../src/environment/page';
import { FINE_TUNE, styleReset, styleRoot, styleRun, themeSafe } from '../src/style/session';
import { StyleFrame } from '../src/style/StyleTab';
import { fixtures } from './fixtures';
import { createImportOracle } from './import-oracle';

/* BEUK:finetune — the Typography Studio's Fine-tune: what each step writes, where, and that the book keeps it.
   - the stylesheet (1.0's buildBookCss, the one generator behind the EPUB, print and the preview): each size step for
     each of the title's sizes (the header style's 1.85em, a small title's 1.45em, Editorial Left's 2.05em, a header
     design's own size), each spacing step, written after the rules they refine, as em values with three decimals, no
     calc(), no negative spacing; nothing at all for Standard (studio/test/fine-tune-standard.test.ts holds Standard to
     main's bytes);
   - Word: Heading 1's w:sz and w:spacing for each step; the ACX narrator scripts keep their own look;
   - the book: 1.0's serializeBook and applyBookDoc, the reader (readBook), the 2.0 model (importBook / exportBook) and
     a custom theme keep a step; the Style session's safe path keeps a step and reads anything else as standard;
   - the controls (1.0's initStudio and syncStudioControls on the 2.0 frame): the disclosure is closed, a step clicked
     is the theme's and makes it the writer's own, Standard takes the field away, a preset puts both back to Standard.
   The cascade in a real browser (the title's computed size and spacing) is checked in Chromium, not here: jsdom does
   not lay out. */

type Rec = Record<string, unknown>;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
let c: Closure;
type Api = Record<string, (...a: unknown[]) => unknown>;
const api = () => c.api as unknown as Api;

beforeAll(async () => {
  c = await loadClosure();
  setClosureT(t);
  setClosureLang('en');
}, 120_000);
beforeEach(() => styleReset());
afterEach(() => {
  cleanup();
  styleRoot.el = null;
  desk.ydoc = null;
  desk.active = null;
});

const fixture = (name: string): Rec => structuredClone(fixtures('all').find((f) => f.name === name)!.book);
const preset0 = () => structuredClone(c.api.PRESETS[0]!.theme as Rec);
function on(book: Rec): Rec {
  const st = arriveForExport(c, structuredClone(book)) as unknown as Rec;
  exportSafe(c, st as never, book);
  c.setState(st as never);
  return st;
}
const cssOf = (theme: Rec, scope = ''): string => {
  on(Object.assign(fixture('real/bookbinders-letter'), { theme }));
  return c.api.buildBookCss(scope);
};
const lines = (css: string) => css.split('\n');
const STYLES = ['classic_centered', 'modern_stacked', 'editorial_left', 'ornate_framed'];

describe('Fine-tune in the book stylesheet', () => {
  it('each size step scales every size the title has, to three decimals, after the rules it refines', () => {
    const want: Record<string, [string, string, string]> = {
      smaller: ['1.573', '1.233', '1.743'], // 1.85 × 0.85 = 1.5725, 1.45 × 0.85 = 1.2325, 2.05 × 0.85 = 1.7425 (half up)
      larger: ['2.128', '1.668', '2.358'], // 1.85 × 1.15 = 2.1275, 1.45 × 1.15 = 1.6675, 2.05 × 1.15 = 2.3575
    };
    for (const style of STYLES)
      for (const scope of ['', '.fc-page']) {
        const S = scope ? scope + ' ' : '';
        const std = lines(cssOf({ ...preset0(), headerStyle: style }, scope));
        for (const [step, [base, small, editorial]] of Object.entries(want)) {
          const got = lines(cssOf({ ...preset0(), headerStyle: style, titleScale: step }, scope));
          const added = [S + '.chapter-title { font-size: ' + base + 'em; }', S + '.chapter-title.small { font-size: ' + small + 'em; }', S + '.ch-editorial_left .chapter-title { font-size: ' + editorial + 'em; }'];
          // exactly these three lines are added, and nothing else changes
          expect(got.filter((l) => !std.includes(l)), style + ' ' + step + ' ' + scope).toEqual(added);
          expect(got.length).toBe(std.length + 3);
          // each comes after the rule it refines (same selector, so the later wins)
          const at = (l: string) => got.indexOf(l);
          expect(at(added[0]!)).toBeGreaterThan(got.findIndex((l) => l.startsWith(S + '.chapter-title { font-family:')));
          expect(at(added[1]!)).toBeGreaterThan(got.indexOf(S + '.chapter-title.small { font-size: 1.45em; }'));
          expect(at(added[2]!)).toBeGreaterThan(got.indexOf(S + '.ch-editorial_left .chapter-title { text-align: left; font-size: 2.05em; }'));
          // a small title in Editorial Left stays Editorial Left's size, as before: its rule still comes after .small's
          expect(at(added[2]!)).toBeGreaterThan(at(added[1]!));
        }
      }
  });

  it('a header design (the theme creator\'s) is scaled from its own title size, after its rule', () => {
    const theme = { ...preset0(), header: { title: { size: 2.3 } } };
    const std = lines(cssOf(theme));
    const design = std.find((l) => l.startsWith('.chapter-opening .chapter-title { font-family:'))!;
    expect(design).toContain('font-size: 2.3em;');
    expect(design).not.toContain('letter-spacing');
    for (const [step, size] of [['smaller', '1.955'], ['larger', '2.645']]) {
      const got = lines(cssOf({ ...theme, titleScale: step }));
      const rule = '.chapter-opening .chapter-title { font-size: ' + size + 'em; }';
      expect(got).toContain(rule);
      expect(got.indexOf(rule)).toBeGreaterThan(got.indexOf(design));
      expect(got.filter((l) => !std.includes(l))).toHaveLength(4);
    }
  });

  it('each spacing step adds its letter-spacing to the title, which no header style or design spaces at all', () => {
    // the step is the whole value only while nothing else spaces the title: pinned here for every style, a design,
    // and a right-to-left book (if a style ever spaces its title, this goes red and the step must be added to it)
    for (const theme of [preset0(), { ...preset0(), header: { title: { size: 2.3, casing: 'upper' } } }])
      for (const lang of ['en', 'ar']) {
        on(Object.assign(fixture('real/bookbinders-letter'), { theme, meta: { ...(fixture('real/bookbinders-letter').meta as Rec), language: lang } }));
        for (const l of lines(c.api.buildBookCss(''))) if (/\.chapter-title\b/.test(l.split('{')[0]!)) expect(l, l).not.toContain('letter-spacing');
      }
    for (const [step, em] of [['open', '0.03'], ['wide', '0.07']]) {
      const std = lines(cssOf(preset0()));
      const got = lines(cssOf({ ...preset0(), titleTracking: step }));
      expect(got.filter((l) => !std.includes(l))).toEqual(['.chapter-title { letter-spacing: ' + em + 'em; }']);
    }
    // both at once: one rule for the title
    const both = lines(cssOf({ ...preset0(), titleScale: 'larger', titleTracking: 'wide' }));
    expect(both.filter((l) => !lines(cssOf(preset0())).includes(l))).toEqual([
      '.chapter-title { font-size: 2.128em; letter-spacing: 0.07em; }',
      '.chapter-title.small { font-size: 1.668em; }',
      '.ch-editorial_left .chapter-title { font-size: 2.358em; }',
    ]);
  });

  it('no calc(), nothing but em values (what Kindle\'s supported list holds); the one negative spacing is Tight\'s −0.02em', () => {
    // V, 2026-12-08: Tight ships everywhere, though negative letter-spacing is undocumented on e-readers (12-02 had kept
    // the steps positive for that reason); a reader that rejects it sets the title at Standard
    for (const s of ['smaller', 'standard', 'larger'])
      for (const tr of ['tight', 'standard', 'open', 'wide']) {
        const css = cssOf({ ...preset0(), header: { title: { size: 1.237 } }, titleScale: s, titleTracking: tr });
        expect(css).not.toMatch(/calc\(/);
        for (const l of lines(css).filter((x) => /\.chapter-title\b/.test(x.split('{')[0]!))) {
          for (const m of l.matchAll(/letter-spacing:\s*([^;]+);/g)) expect(m[1]).toMatch(tr === 'tight' ? /^-0\.02em$/ : /^0\.0[37]em$/);
          for (const m of l.matchAll(/font-size: ([^;]+);/g)) expect(m[1]).toMatch(/^\d+(\.\d{1,3})?em$/);
        }
      }
  });

  it('the server\'s schema and the Style session know the same steps as 1.0', () => {
    expect(FINE_TUNE).toEqual([['titleScale', [...KNOWN.titleScales]], ['titleTracking', [...KNOWN.titleTrackings]], ['kerning', [...KNOWN.kernings]]]);
    // 1.0's own tables, read from its source (the closure keeps them inside)
    const html = readFileSync(path.join(import.meta.dirname, '..', '..', 'client', 'index.html'), 'utf8');
    const keysOf = (name: string) => [...(new RegExp('const ' + name + ' = \\{([^}]*)\\}').exec(html)?.[1] ?? '').matchAll(/(\w+):/g)].map((m) => m[1]);
    expect(keysOf('TITLE_SCALES')).toEqual([...KNOWN.titleScales]);
    expect(keysOf('TITLE_TRACKINGS')).toEqual([...KNOWN.titleTrackings]);
  });
});

describe('Fine-tune in Word', () => {
  const heading1 = (styles: string) => /<w:style w:type="paragraph" w:styleId="Heading1">[\s\S]*?<\/w:style>/.exec(styles)![0];
  const stylesOf = (theme: Rec) => {
    on(Object.assign(fixture('real/lantern-coast-book-one'), { theme }));
    return String(api().buildDocxStylesXml!());
  };
  it('Heading 1 takes the size step in half-points and the spacing step in twentieths of a point', () => {
    const rPr = (theme: Rec) => /<w:rPr>([\s\S]*?)<\/w:rPr>/.exec(heading1(stylesOf(theme)))![1]!;
    const fonts = '<w:rFonts w:ascii="Libre Baskerville" w:hAnsi="Libre Baskerville" w:cs="Libre Baskerville"/>';
    expect(rPr(preset0())).toBe(fonts + '<w:b/><w:sz w:val="32"/>');
    const want: [string, string, string][] = [
      ['smaller', 'standard', '<w:sz w:val="27"/>'], // 32 × 0.85 = 27.2 half-points
      ['larger', 'standard', '<w:sz w:val="37"/>'], // 32 × 1.15 = 36.8
      ['standard', 'open', '<w:spacing w:val="10"/><w:sz w:val="32"/>'], // 0.03 × 16 pt × 20 = 9.6
      ['standard', 'wide', '<w:spacing w:val="22"/><w:sz w:val="32"/>'], // 0.07 × 16 pt × 20 = 22.4
      ['larger', 'open', '<w:spacing w:val="11"/><w:sz w:val="37"/>'], // 0.03 × 18.5 pt × 20 = 11.1
      ['larger', 'wide', '<w:spacing w:val="26"/><w:sz w:val="37"/>'], // 0.07 × 18.5 pt × 20 = 25.9
      ['smaller', 'open', '<w:spacing w:val="8"/><w:sz w:val="27"/>'], // 0.03 × 13.5 pt × 20 = 8.1
      ['smaller', 'wide', '<w:spacing w:val="19"/><w:sz w:val="27"/>'], // 0.07 × 13.5 pt × 20 = 18.9
    ];
    for (const [s, tr, xml] of want) expect(rPr({ ...preset0(), titleScale: s, titleTracking: tr }), s + ' ' + tr).toBe(fonts + '<w:b/>' + xml);
    // only Heading 1 changes
    const std = stylesOf(preset0()), big = stylesOf({ ...preset0(), titleScale: 'larger', titleTracking: 'wide' });
    expect(big.replace(heading1(big), '')).toBe(std.replace(heading1(std), ''));
  });
  it('the ACX narrator scripts keep their own look whatever the book\'s steps', () => {
    const acx = (theme: Rec) => {
      on(Object.assign(fixture('real/lantern-coast-book-one'), { theme }));
      const st = c.getState() as unknown as Rec;
      st.audio = Object.assign({}, st.audio as Rec, { format: 'docx' });
      const entries = api().acxZipEntries!(api().acxBuildPlan!()) as { path: string; docx?: EpubFile[] }[];
      return entries.filter((e) => e.docx).map((e) => String(e.docx!.find((f) => f.path === 'word/styles.xml')!.content));
    };
    const std = acx(preset0());
    expect(std.length).toBeGreaterThan(0);
    expect(acx({ ...preset0(), titleScale: 'larger', titleTracking: 'wide' })).toEqual(std);
  });
});

describe('Fine-tune is kept with the book', () => {
  const THEME = () => ({ ...preset0(), titleScale: 'larger', titleTracking: 'wide' });
  const BOOK = () => Object.assign(fixture('real/lantern-coast-book-one'), { theme: THEME(), activePreset: null });

  it('1.0 keeps it: applyBookDoc then serializeBook, and a custom theme carries it', async () => {
    const o = await createImportOracle(t);
    o.api.applyBookDoc(BOOK() as never);
    const out = JSON.parse(JSON.stringify(o.api.serializeBook())) as Rec;
    expect(out.theme).toMatchObject({ titleScale: 'larger', titleTracking: 'wide' });
    // a book without the fields serializes without them (not "standard")
    o.api.applyBookDoc(fixture('real/lantern-coast-book-one') as never);
    const plain = JSON.parse(JSON.stringify(o.api.serializeBook())) as Rec;
    expect('titleScale' in (plain.theme as Rec) || 'titleTracking' in (plain.theme as Rec)).toBe(false);
    const ct = c.api.normalizeCustomTheme({ id: 'ct1', name: 'Mine', theme: THEME() }) as Rec;
    expect(ct.theme).toMatchObject({ titleScale: 'larger', titleTracking: 'wide' });
   }, 60_000); // it boots 1.0's whole page (createImportOracle): 5.4 s on the Legion on main's page too, past the 5 s default

  it('the reader keeps it (and keeps, with a warning only, a value that is not a step)', () => {
    const r = readBook(BOOK());
    expect(r.status).toBe('ok');
    expect(r.book.theme).toMatchObject({ titleScale: 'larger', titleTracking: 'wide' });
    expect(r.warnings.filter((w) => /theme\.title/.test(w.path))).toEqual([]);
    const odd = readBook(Object.assign(BOOK(), { theme: { ...THEME(), titleScale: 1.15 } }));
    expect((odd.book.theme as Rec).titleScale).toBe(1.15); // nothing is dropped
    expect(odd.warnings.some((w) => w.path === 'theme.titleScale')).toBe(true);
  });

  it('the 2.0 model keeps it: importBook, exportBook, and a change of step is one field\'s write', () => {
    const y = new Y.Doc();
    importBook(BOOK(), y);
    expect(exportBook(y).theme).toMatchObject({ titleScale: 'larger', titleTracking: 'wide' });
    expect(getMetaValue(y, 'theme')).toMatchObject({ titleScale: 'larger', titleTracking: 'wide' });
  });

  it('the Style session\'s safe path keeps a step, reads anything else as standard, and leaves an absent field absent', () => {
    const fix = (th: Rec) => {
      const x = structuredClone(th);
      themeSafe(c, x, new Set());
      return x;
    };
    expect(fix(THEME())).toMatchObject({ titleScale: 'larger', titleTracking: 'wide' });
    for (const bad of ['huge', 1.15, null, ['larger'], { a: 1 }, 'constructor', 'Larger'])
      expect(fix({ ...preset0(), titleScale: bad, titleTracking: bad }), JSON.stringify(bad)).toMatchObject({ titleScale: 'standard', titleTracking: 'standard' });
    const none = fix(preset0());
    expect('titleScale' in none || 'titleTracking' in none).toBe(false);
  });
});

describe('the Fine-tune controls in the Style tab (1.0\'s handlers on the 2.0 frame)', () => {
  const onDesk = (doc: Rec) => {
    const y = new Y.Doc();
    importBook(doc, y);
    desk.ydoc = y;
    desk.active = null;
    styleReset();
    return y;
  };
  const tab = () => {
    const { container } = render(<StyleFrame t={t as never} />);
    styleRoot.el = container;
    styleRun((cc) => {
      cc.vars.fontPickerSig = null;
      cc.api.initStudio();
      cc.api.syncStudioControls();
    });
    return container;
  };
  /** A click as the tab's guard runs it: inside the Style session, written when it returns. */
  const click = (el: Element) => styleRun(() => fireEvent.click(el));
  const pressed = (root: HTMLElement, id: string) => Array.from(root.querySelectorAll('#' + id + ' button')).filter((b) => b.classList.contains('active')).map((b) => [b.textContent, b.getAttribute('aria-pressed')]);

  it('closed by default; its steps are named, Standard pressed; a step is the theme\'s; Standard takes it away; a preset keeps all three', () => {
    const book = Object.assign(fixture('real/lantern-coast-book-one'), { theme: preset0(), activePreset: 'classic' });
    const y = onDesk(book);
    const root = tab();
    const det = root.querySelector('details#fineTune') as HTMLDetailsElement;
    expect(det.open).toBe(false);
    expect(det.querySelector('summary')!.textContent).toBe(t('type.fineTune'));
    expect(Array.from(root.querySelectorAll('#segTitleScale button')).map((b) => b.textContent)).toEqual([t('type.titleSizeSmaller'), t('type.titleSizeStandard'), t('type.titleSizeLarger')]);
    expect(Array.from(root.querySelectorAll('#segTitleTracking button')).map((b) => b.textContent)).toEqual([t('type.titleSpacingTight'), t('type.titleSpacingStandard'), t('type.titleSpacingOpen'), t('type.titleSpacingWide')]);
    expect(det.textContent).toContain(t('type.titleSpacingHint'));
    expect(det.textContent).not.toMatch(/\d/); // no numbers on screen
    expect(pressed(root, 'segTitleScale')).toEqual([[t('type.titleSizeStandard'), 'true']]);
    expect(pressed(root, 'segTitleTracking')).toEqual([[t('type.titleSpacingStandard'), 'true']]);
    const before = JSON.stringify(exportBook(y));

    // the step already shown changes nothing (the preset stays the theme's)
    click(root.querySelector('#segTitleScale [data-scale="standard"]')!);
    expect(JSON.stringify(exportBook(y))).toBe(before);

    click(root.querySelector('#segTitleScale [data-scale="larger"]')!);
    click(root.querySelector('#segTitleTracking [data-tracking="wide"]')!);
    const th = getMetaValue(y, 'theme') as Rec;
    expect(th).toMatchObject({ titleScale: 'larger', titleTracking: 'wide' });
    expect(exportBook(y).activePreset ?? null).toBeNull(); // the writer's own theme now
    expect(pressed(root, 'segTitleScale')).toEqual([[t('type.titleSizeLarger'), 'true']]);
    expect(pressed(root, 'segTitleTracking')).toEqual([[t('type.titleSpacingWide'), 'true']]);
    expect(root.querySelectorAll('#fineTune button[aria-pressed="true"]').length).toBe(3); // the two steps, and Kerning On

    // Standard takes each field away: the theme is the one the book had
    click(root.querySelector('#segTitleScale [data-scale="standard"]')!);
    click(root.querySelector('#segTitleTracking [data-tracking="standard"]')!);
    const back = exportBook(y);
    expect(JSON.stringify(back.theme)).toBe(JSON.stringify(JSON.parse(before).theme));

    // (V's report, 2026-12-11, fixed in Gemini's drop of that day) a typography preset keeps the writer's Fine-tune
    // choices (title size, title spacing, kerning): before, it put all three back to Standard without a word
    click(root.querySelector('#segTitleScale [data-scale="smaller"]')!);
    click(root.querySelector('#segTitleTracking [data-tracking="open"]')!);
    click(root.querySelector('#segKerning [data-kerning="off"]')!);
    expect(getMetaValue(y, 'theme')).toMatchObject({ titleScale: 'smaller', titleTracking: 'open', kerning: 'off' });
    act(() => click(root.querySelector('#presetGrid [data-preset="' + c.api.PRESETS[1]!.id + '"]')!));
    const after = exportBook(y);
    expect(after.theme).toMatchObject({ ...c.api.PRESETS[1]!.theme, titleScale: 'smaller', titleTracking: 'open', kerning: 'off' });
    expect(after.activePreset).toBe(c.api.PRESETS[1]!.id);
    expect(pressed(root, 'segTitleScale')).toEqual([[t('type.titleSizeSmaller'), 'true']]);
    expect(pressed(root, 'segTitleTracking')).toEqual([[t('type.titleSpacingOpen'), 'true']]);
    expect(pressed(root, 'segKerning')).toEqual([[t('type.kerningOff'), 'true']]);

    // at Standard, a preset is exactly the preset's theme: no Fine-tune field is written for a step left at Standard
    click(root.querySelector('#segTitleScale [data-scale="standard"]')!);
    click(root.querySelector('#segTitleTracking [data-tracking="standard"]')!);
    click(root.querySelector('#segKerning [data-kerning="on"]')!);
    act(() => click(root.querySelector('#presetGrid [data-preset="' + c.api.PRESETS[0]!.id + '"]')!));
    expect(JSON.stringify(exportBook(y).theme)).toBe(JSON.stringify(c.api.PRESETS[0]!.theme));
  });

  it('a book holding a value that is not a step shows Standard pressed and writes nothing on opening', () => {
    const y = onDesk(Object.assign(fixture('real/lantern-coast-book-one'), { theme: { ...preset0(), titleScale: 'huge', titleTracking: 7 } }));
    const sv = Y.encodeStateVector(y);
    const root = tab();
    expect(pressed(root, 'segTitleScale')).toEqual([[t('type.titleSizeStandard'), 'true']]);
    expect(pressed(root, 'segTitleTracking')).toEqual([[t('type.titleSpacingStandard'), 'true']]);
    expect(Buffer.from(Y.encodeStateVector(y)).equals(Buffer.from(sv))).toBe(true);
  });
});
