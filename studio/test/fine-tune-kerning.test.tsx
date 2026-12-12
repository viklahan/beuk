import 'fake-indexeddb/auto';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import * as Y from 'yjs';
import { exportBook, getMetaValue, importBook } from '../../src/book/editor/index';
import { readBook } from '../../src/book/read';
import { KNOWN } from '../../src/book/schema';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { loadClosure, setClosureLang, setClosureT, type Closure } from '../src/closure/index';
import { arriveForExport } from '../src/export/state';
import { exportSafe } from '../src/export/safe';
import { loadPrint, type PrintClosure } from '../src/print/print';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { desk } from '../src/environment/page';
import { FINE_TUNE, styleReset, styleRoot, styleRun, themeSafe } from '../src/style/session';
import { StyleFrame } from '../src/style/StyleTab';
import { installStandIns } from './across-fixture';
import { fixtures } from './fixtures';

/* BEUK:finetune, 2026-12-08 (V's rulings over Gemini's "AV" kerning popover: book-wide only, no inline tracking):
   - Title spacing gains Tight, −0.02em, in every output (V: "everywhere, say so"; the hint already says some e-readers
     ignore title spacing, and one that rejects a negative value shows the title at Standard);
   - Kerning, On (the default: writes nothing, the reading system kerns as it always did) or Off: one rule on the
     book's root, `font-kerning: none; font-feature-settings: "kern" 0;`, in the EPUB, print and the preview. Ligatures
     are not touched (V). Word writes no kerning at all today (no w:kern), so Off changes nothing there.
   Absent, On, and anything that is not Off write byte for byte what main wrote (fine-tune-standard.test.ts). */

type Rec = Record<string, unknown>;
type Api = Record<string, (...a: unknown[]) => unknown>;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
let c: Closure;
let pc: PrintClosure;
const api = () => c.api as unknown as Api;
const OFF_RULE = (root: string) => root + ' { font-kerning: none; font-feature-settings: "kern" 0; }';

beforeAll(async () => {
  installStandIns();
  c = await loadClosure();
  setClosureT(t);
  setClosureLang('en');
  pc = await loadPrint();
}, 180_000);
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
  if (pc) pc.setState(st); // print's own module takes the same state (fine-tune-standard.test.ts)
  return st;
}
const cssOf = (theme: Rec, scope = ''): string => {
  on(Object.assign(fixture('real/bookbinders-letter'), { theme }));
  return c.api.buildBookCss(scope);
};
const added = (theme: Rec, scope = '') => {
  const std = cssOf(preset0(), scope).split('\n');
  return cssOf(theme, scope).split('\n').filter((l) => !std.includes(l));
};

describe('Fine-tune, Tight: the chapter title set closer, everywhere', () => {
  it('the stylesheet takes −0.02em on the title, the only rule it adds', () => {
    expect(added({ ...preset0(), titleTracking: 'tight' })).toEqual(['.chapter-title { letter-spacing: -0.02em; }']);
    expect(added({ ...preset0(), titleScale: 'larger', titleTracking: 'tight' })[0]).toBe('.chapter-title { font-size: 2.128em; letter-spacing: -0.02em; }');
  });

  it('Word condenses Heading 1 by the same em, in twentieths of a point (w:spacing is a signed measure)', () => {
    const rPr = (theme: Rec) => {
      on(Object.assign(fixture('real/lantern-coast-book-one'), { theme }));
      const h1 = /<w:style w:type="paragraph" w:styleId="Heading1">[\s\S]*?<\/w:style>/.exec(String(api().buildDocxStylesXml!()))![0];
      return /<w:rPr>[\s\S]*?(<w:spacing[^>]*\/>)?<w:sz w:val="(\d+)"\/>/.exec(h1)!.slice(1).join(' ');
    };
    expect(rPr({ ...preset0(), titleTracking: 'tight' })).toBe('<w:spacing w:val="-6"/> 32'); // −0.02 × 16 pt × 20 = −6.4
    expect(rPr({ ...preset0(), titleScale: 'larger', titleTracking: 'tight' })).toBe('<w:spacing w:val="-7"/> 37'); // × 18.5 pt = −7.4
    expect(rPr({ ...preset0(), titleScale: 'smaller', titleTracking: 'tight' })).toBe('<w:spacing w:val="-5"/> 27'); // × 13.5 pt = −5.4
  });
});

describe('Fine-tune, Kerning: On is today, Off is one rule on the book\'s root', () => {
  it('Off adds the one rule, on body for the EPUB and print, on the preview\'s scope in the studio', () => {
    expect(added({ ...preset0(), kerning: 'off' })).toEqual([OFF_RULE('body')]);
    expect(added({ ...preset0(), kerning: 'off' }, '.fc-page')).toEqual([OFF_RULE('.fc-page')]);
    // with a title step too: both, neither in the other's rule
    expect(added({ ...preset0(), kerning: 'off', titleTracking: 'wide' }).sort()).toEqual([OFF_RULE('body'), '.chapter-title { letter-spacing: 0.07em; }'].sort());
  });

  it('On, absent, or anything that is not Off writes the stylesheet main wrote', () => {
    const std = cssOf(preset0());
    for (const k of ['on', 'OFF', 'Off', false, 0, null, ['off'], 'none']) expect(cssOf({ ...preset0(), kerning: k }), JSON.stringify(k)).toBe(std);
  });

  it('Off reaches the EPUB package\'s stylesheet and the CSS the print renderer receives; Word is untouched', async () => {
    const b = fixture('real/lantern-coast-book-one');
    const docx = () => (api().buildDocxFiles!() as { path: string; content: unknown }[]).map((f) => f.path + ' ' + String(f.content));
    on(Object.assign({}, b, { theme: Object.assign({}, b.theme as Rec) }));
    const wordOn = docx();
    on(Object.assign({}, b, { theme: Object.assign({}, b.theme as Rec, { kerning: 'off' }) }));
    for (const preset of ['generic', 'kdp']) expect(String(c.api.epubFiles(preset).find((f) => f.path === 'OEBPS/Styles/blitz.css')!.content).split('\n'), preset).toContain(OFF_RULE('body'));
    expect(docx()).toEqual(wordOn);
    await (pc.api.preparePrintPress as () => Promise<unknown>)();
    const html = String(pc.vars.buildPrintHtml());
    const css = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');
    expect(css).toContain('font-kerning: none; font-feature-settings: "kern" 0;');
  }, 300_000);
});

describe('Fine-tune\'s new steps are kept with the book', () => {
  it('the schema and the Style session know Tight and the two kerning steps', () => {
    expect(KNOWN.titleTrackings).toEqual(['tight', 'standard', 'open', 'wide']);
    expect(KNOWN.kernings).toEqual(['on', 'off']);
    expect(FINE_TUNE).toContainEqual(['kerning', [...KNOWN.kernings]]);
  });

  it('the reader and the 2.0 model keep Off and Tight; the safe path reads a bad kerning value as On', () => {
    const book = Object.assign(fixture('real/lantern-coast-book-one'), { theme: { ...preset0(), titleTracking: 'tight', kerning: 'off' } });
    const r = readBook(book);
    expect(r.book.theme).toMatchObject({ titleTracking: 'tight', kerning: 'off' });
    expect(r.warnings.filter((w) => /theme\.(kerning|title)/.test(w.path))).toEqual([]);
    const y = new Y.Doc();
    importBook(book, y);
    expect(exportBook(y).theme).toMatchObject({ titleTracking: 'tight', kerning: 'off' });
    const fix = (th: Rec) => {
      const x = structuredClone(th);
      themeSafe(c, x, new Set());
      return x;
    };
    expect(fix({ ...preset0(), kerning: 'off' })).toMatchObject({ kerning: 'off' });
    for (const bad of ['OFF', false, 1, null, ['off'], 'constructor']) expect(fix({ ...preset0(), kerning: bad }), JSON.stringify(bad)).toMatchObject({ kerning: 'on' });
    expect('kerning' in fix(preset0())).toBe(false);
  });
});

describe('the controls in the Style tab', () => {
  const tab = (doc: Rec) => {
    const y = new Y.Doc();
    importBook(doc, y);
    desk.ydoc = y;
    desk.active = null;
    styleReset();
    const { container } = render(<StyleFrame t={t as never} />);
    styleRoot.el = container;
    styleRun((cc) => {
      cc.vars.fontPickerSig = null;
      cc.api.initStudio();
      cc.api.syncStudioControls();
    });
    return { y, root: container };
  };
  const click = (el: Element) => styleRun(() => fireEvent.click(el));
  const pressed = (root: HTMLElement, id: string) => Array.from(root.querySelectorAll('#' + id + ' button')).filter((b) => b.classList.contains('active')).map((b) => [b.textContent, b.getAttribute('aria-pressed')]);

  it('Tight leads the title\'s spacing row; Kerning is On or Off, On pressed; Off is the theme\'s, On takes it away', () => {
    const { y, root } = tab(Object.assign(fixture('real/lantern-coast-book-one'), { theme: preset0(), activePreset: 'classic' }));
    expect(Array.from(root.querySelectorAll('#segTitleTracking button')).map((b) => b.textContent)).toEqual(
      [t('type.titleSpacingTight'), t('type.titleSpacingStandard'), t('type.titleSpacingOpen'), t('type.titleSpacingWide')]);
    expect(Array.from(root.querySelectorAll('#segKerning button')).map((b) => b.textContent)).toEqual([t('type.kerningOn'), t('type.kerningOff')]);
    expect(root.querySelector('#segKerning')!.getAttribute('aria-labelledby')).toBe('kerningLab');
    expect(root.querySelector('#kerningLab')!.textContent).toBe(t('type.kerning'));
    expect(root.querySelector('#fineTune')!.textContent).toContain(t('type.kerningHint'));
    expect(root.querySelector('#fineTune')!.textContent).not.toMatch(/\d/);
    expect(pressed(root, 'segKerning')).toEqual([[t('type.kerningOn'), 'true']]);
    const before = JSON.stringify(exportBook(y).theme);

    click(root.querySelector('#segKerning [data-kerning="on"]')!);
    expect(JSON.stringify(exportBook(y).theme)).toBe(before); // the step shown changes nothing

    click(root.querySelector('#segKerning [data-kerning="off"]')!);
    click(root.querySelector('#segTitleTracking [data-tracking="tight"]')!);
    expect(getMetaValue(y, 'theme')).toMatchObject({ kerning: 'off', titleTracking: 'tight' });
    expect(exportBook(y).activePreset ?? null).toBeNull();
    expect(pressed(root, 'segKerning')).toEqual([[t('type.kerningOff'), 'true']]);
    expect(pressed(root, 'segTitleTracking')).toEqual([[t('type.titleSpacingTight'), 'true']]);

    click(root.querySelector('#segKerning [data-kerning="on"]')!);
    click(root.querySelector('#segTitleTracking [data-tracking="standard"]')!);
    expect(JSON.stringify(exportBook(y).theme)).toBe(before);
  });
});
