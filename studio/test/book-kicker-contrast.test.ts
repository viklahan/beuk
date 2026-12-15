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

/* The three small accent lines (.chapter-number, .part-kicker, .vol-kicker) are set at 0.78-0.8em and faded to .75,
   so they are small text and the accent's own 3:1 floor is not enough for them: AS RENDERED (the fade blended onto the
   page) they must reach 4.5:1. They wear a derived shade; the writer's accent stays exactly as chosen for the titles,
   the drop cap, the rules and the ornaments. This test reads the stylesheet the studio generates (every scope), runs a
   small cascade over it (specificity, then order) for the kicker selectors on each surface, blends the fade onto the
   page, and measures it with its own copy of the WCAG maths. */

type Rec = Record<string, unknown>;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
let c: Closure;
beforeAll(async () => {
  installStandIns();
  c = await loadClosure();
  setClosureT(t);
  setClosureLang('en');
}, 180_000);

const lum = (hex: string): number => {
  const h = hex.replace('#', '');
  const v = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
};
const ratio = (a: string, b: string): number => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
const rgb = (h: string): number[] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
/** The faded line on its ground, measured exactly (no rounding to 8 bits: a pass by rounding luck is not a pass). */
const fadedRatio = (fg: string, bg: string, a: number): number => {
  const mix = rgb(fg).map((v, i) => v * a + rgb(bg)[i] * (1 - a));
  const l = mix.map((v) => v / 255).map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  const lm = 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2];
  return (Math.max(lm, lum(bg)) + 0.05) / (Math.min(lm, lum(bg)) + 0.05);
};

const SWATCHES: Record<string, string> = {
  ember: '#b4441c', tomato: '#c23b2b', oxblood: '#7a1f2b', amber: '#8a5a12', brass: '#8a6417', paddy: '#3c7a2c',
  seaglass: '#2a7a6a', azure: '#1f62a8', ink: '#1f3a64', fig: '#6b2d5c', slate: '#4a5560',
};
const CUSTOM_GREY = '#949494'; // the faintest grey the 3:1 guard accepts on white (3.03:1)
const TINTS: Record<string, string> = { white: '#ffffff', cream: '#fbf5e6', sky: '#f0f5fa', blush: '#fbefec', sage: '#eff4ea' };
const KICKERS = ['.chapter-number', '.part-kicker', '.vol-kicker'];
const PHONE_BG = ['#000000'];
const CANDLE_BG = ['#0a1317', '#0f1b20', '#152429', '#1a2b31', '#173039'];

/** A surface: the scope the studio generates it under, the ancestors it sits in, the grounds the type is set on. */
type Surface = { name: string; scope: string; ctx: string[]; grounds: (tint: string) => string[] };
const SURFACES: Surface[] = [
  { name: 'EPUB / HTML / print base ("")', scope: '', ctx: [], grounds: (tint) => [tint] },
  { name: 'preview, Paper', scope: '.fc-page', ctx: [], grounds: (tint) => [tint] },
  { name: 'preview, phone (OLED)', scope: '.fc-page', ctx: ['.frame-phone'], grounds: () => PHONE_BG },
  { name: 'zen, Candlelight', scope: '.zen-book', ctx: [':root[data-theme="candlelight"]'], grounds: () => CANDLE_BG },
];

function setColour(colour: Rec): void {
  const base = structuredClone(fixtures('all').find((f) => f.name === 'real/bookbinders-letter')!.book) as Rec;
  base.colour = colour;
  const st = arriveForExport(c, structuredClone(base)) as unknown as Rec;
  exportSafe(c, st as never, base);
  c.setState(st as never);
}

type Decl = { weight: number; order: number; value: string };
/** The cascade for `target` on a surface: the colour (or opacity) the last, most specific applicable rule gives. */
function cascade(css: string, s: Surface, target: string, prop: 'color' | 'opacity'): string | null {
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m: RegExpExecArray | null;
  let best: Decl | null = null;
  let order = 0;
  while ((m = re.exec(css))) {
    order++;
    const dm = new RegExp(`(?:^|;)\\s*${prop}:\\s*([^;]+?)\\s*(?:;|$)`).exec(m[2]);
    if (!dm) continue;
    for (const sel of m[1].split(',').map((x) => x.trim())) {
      const tokens = sel.split(/\s+/);
      if (tokens[tokens.length - 1] !== target) continue;
      const rest = tokens.slice(0, -1);
      const inCtx = rest.filter((x) => s.ctx.includes(x));
      const others = rest.filter((x) => !s.ctx.includes(x));
      if (others.length !== (s.scope ? 1 : 0) || (s.scope && others[0] !== s.scope)) continue;
      const weight = 1 + inCtx.reduce((n, x) => n + (x.startsWith(':root') ? 2 : 1), 0);
      if (!best || weight > best.weight || (weight === best.weight && order >= best.order)) best = { weight, order, value: dm[1] };
    }
  }
  return best ? best.value : null;
}

/** The kicker as rendered: its cascaded colour blended with its cascaded opacity onto each ground. */
function renderedKicker(css: string, s: Surface, target: string, tint: string): { shown: string; ratios: number[] } {
  const col = cascade(css, s, target, 'color');
  const op = cascade(css, s, target, 'opacity');
  expect(col, `${s.name} ${target} colour`).toMatch(/^#[0-9a-f]{6}$/);
  expect(op, `${s.name} ${target} opacity`).not.toBeNull();
  const grounds = s.grounds(tint);
  return { shown: col!, ratios: grounds.map((g) => fadedRatio(col!, g, parseFloat(op!))) };
}

describe('the small accent lines reach 4.5:1 as rendered; the accent itself is untouched', () => {
  const cases: { id: string; hex: string; tints: string[] }[] = [
    ...Object.entries(SWATCHES).map(([id, hex]) => ({ id, hex, tints: Object.keys(TINTS) })),
    { id: 'custom-949494', hex: CUSTOM_GREY, tints: ['white'] }, // refused on any tint (3:1 guard), so white only
  ];

  for (const cs of cases) {
    it(`${cs.id} ${cs.hex}: every kicker, every surface, every tint`, () => {
      const bad: string[] = [];
      for (const tn of cs.tints) {
        setColour({ accent: cs.hex, tint: tn === 'white' ? '' : TINTS[tn] });
        expect((c.api.bookColour() as Rec).accent, 'the guard keeps the accent').toBe(cs.hex);
        for (const s of SURFACES) {
          const css = String(c.api.buildBookCss(s.scope));
          for (const k of KICKERS) {
            const r = renderedKicker(css, s, k, TINTS[tn]);
            const worst = Math.min(...r.ratios);
            if (worst < 4.5) bad.push(`${tn} | ${s.name} | ${k}: ${r.shown} -> ${worst.toFixed(2)}:1`);
          }
        }
      }
      expect(bad, 'kickers under 4.5:1 as rendered').toEqual([]);
    });
  }

  it('titles, rules, ornaments and the drop cap keep the writer\'s exact colour on the page; the drop cap keeps its own', () => {
    const bad: string[] = [];
    for (const [id, hex] of Object.entries({ ...SWATCHES, custom: CUSTOM_GREY })) {
      setColour({ accent: hex, tint: '' });
      for (const sc of ['', '.fc-page', '.piv-book']) {
        const s: Surface = { name: sc || 'epub', scope: sc, ctx: [], grounds: () => ['#ffffff'] };
        const css = String(c.api.buildBookCss(sc));
        for (const k of ['.chapter-title', '.chapter-rule', '.scene-break', '.dropcap', '.part-title', '.part-rule', '.vol-title', '.vol-rule', '.tp-title', '.tp-top', '.ht-title']) {
          const got = cascade(css, s, k, 'color');
          if (got !== hex) bad.push(`${id} ${sc || 'epub'} ${k}: ${got} (wanted ${hex})`);
        }
      }
    }
    setColour({ accent: SWATCHES.ember, tint: '', dropCap: SWATCHES.oxblood });
    const css = String(c.api.buildBookCss(''));
    const s: Surface = { name: 'epub', scope: '', ctx: [], grounds: () => ['#ffffff'] };
    if (cascade(css, s, '.dropcap', 'color') !== SWATCHES.oxblood) bad.push('the drop cap lost its own colour');
    if (cascade(css, s, '.chapter-title', 'color') !== SWATCHES.ember) bad.push('the title lost the accent beside a drop cap colour');
    expect(bad).toEqual([]);
  });

  it('a book with no accent gets no kicker rule at all (unset = the CSS it always was)', () => {
    setColour({ accent: '', tint: '' });
    const css = String(c.api.buildBookCss(''));
    expect(css).not.toMatch(/\.chapter-number, [^{]*\{ color:/);
    expect(css).not.toMatch(/\.vol-kicker[^{]*\{ color:/);
  });

  it('an accent that already passes keeps its colour on the kickers', () => {
    // #1f3a64 (ink) on white, faded .75, is far over 4.5:1: it must not be darkened
    setColour({ accent: SWATCHES.ink, tint: '' });
    const s = SURFACES[1];
    const r = renderedKicker(String(c.api.buildBookCss(s.scope)), s, '.chapter-number', '#ffffff');
    expect(r.shown).toBe(SWATCHES.ink);
  });
});
