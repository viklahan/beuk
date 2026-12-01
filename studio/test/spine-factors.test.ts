import { readFileSync } from 'node:fs';
import path from 'node:path';
import 'fake-indexeddb/auto';
import { beforeAll, describe, expect, it } from 'vitest';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { loadClosure, type Closure } from '../src/closure/index';

/* The cover wrap's spine factors are KDP's own (fix/wrap-spine-factors, 2026-11-30).

   KDP, "Create a Paperback Cover", https://kdp.amazon.com/en_US/help/topic/G201953020 (fetched 2026-11-30):
     "White paper: page count x 0.002252" (0.0572 mm)"
     "Cream paper: page count x 0.0025" (0.0635 mm)"
     "Premium Color paper: page count x 0.002347" (0.0596 mm)"
     "Standard Color paper: page count x 0.002252" (0.0572 mm)"
   Before this fix the wrap used white 0.0025 and cream 0.0027 (client/index.html WRAP_PAPERS) while Store-ready
   (STORE_RULES.kdp.inks) already cited the figures above. wrapDims applies no rounding to the spine
   (spine = pages × factor), so the expected values are that product, exactly.

   KDP's "Create a Hardcover Cover" (https://kdp.amazon.com/en_US/help/topic/GDTKFJPNQCBTMRV6, fetched 2026-11-30)
   states no per-page spine factor and no spine formula, and IngramSpark's File Creation Guide (rev. 8.24.26) sends the
   casebound spine to its template generator. So a hardcover with no template spine stays an ESTIMATE: the page block
   (pages × the paper's factor, now KDP's) plus the writer's allowance. */

type Rec = Record<string, unknown>;
let c: Closure;
beforeAll(async () => {
  c = await loadClosure();
});
const wrap = (extra: Rec) => ({ trim: '6x9', pages: 300, paper: 'white', customFactor: 0.0025, blurb: '', quote: '', imprint: '', ...extra });
const dims = (extra: Rec) => c.api.wrapDims({ wrap: wrap(extra) }) as ReturnType<Closure['api']['wrapDims']> & { factor: number; spineSource: string };
const kdp = (id: string) => (c.api.STORE_RULES.kdp!.inks.find((i) => i.id === id) as { spine: number | null } | undefined)?.spine;

describe("the wrap's spine is KDP's published formula", () => {
  it('a 300-page white paperback: 300 × 0.002252 in', () => {
    const d = dims({ paper: 'white' });
    expect(d.factor).toBe(0.002252);
    expect(d.spine).toBe(300 * 0.002252);
    expect(d.totalW).toBe(6 + 6 + 300 * 0.002252 + 0.125 * 2);
  });

  it('a 300-page cream paperback: 300 × 0.0025 in', () => {
    const d = dims({ paper: 'cream' });
    expect(d.factor).toBe(0.0025);
    expect(d.spine).toBe(300 * 0.0025);
  });

  it('a 300-page standard colour paperback: 300 × 0.002252 in; premium colour: 300 × 0.002347 in', () => {
    const s = dims({ paper: 'stdColor' }), p = dims({ paper: 'premiumColor' });
    expect([s.factor, s.spine]).toEqual([0.002252, 300 * 0.002252]);
    expect([p.factor, p.spine]).toEqual([0.002347, 300 * 0.002347]);
  });

  it('a hardcover with no template spine: the estimate is 300 × the KDP factor + the allowance', () => {
    for (const binding of ['case', 'jacket']) {
      const w = dims({ binding, paper: 'white' }), cr = dims({ binding, paper: 'cream', hcSpineAllow: 0.1 });
      expect([w.spineSource, w.spine], binding).toEqual(['estimate', 300 * 0.002252]);
      expect([cr.spineSource, cr.spine], binding).toEqual(['estimate', 300 * 0.0025 + 0.1]);
      // a template spine the writer typed is used as typed
      expect(dims({ binding, paper: 'white', hcSpine: 0.912 }).spine, binding).toBe(0.912);
    }
  });

  it("a custom factor the writer typed is untouched: it is kept and used as typed", () => {
    const n = c.api.normalizeWrap(wrap({ paper: 'custom', customFactor: 0.0031 })) as Rec;
    expect([n.paper, n.customFactor]).toEqual(['custom', 0.0031]);
    const d = dims({ paper: 'custom', customFactor: 0.0031 });
    expect([d.factor, d.spine]).toEqual([0.0031, 300 * 0.0031]);
  });

  it("one source: every wrap paper's factor IS Store-ready's KDP figure for that paper", () => {
    const P = c.api.WRAP_PAPERS;
    expect(Object.keys(P).sort()).toEqual(['cream', 'premiumColor', 'stdColor', 'white']);
    for (const p of Object.keys(P)) expect((c.api.normalizeWrap(wrap({ paper: p })) as Rec).paper, p).toBe(p);
    expect([P.white, P.cream, P.stdColor, P.premiumColor]).toEqual([kdp('bw_white'), kdp('bw_cream'), kdp('std_color'), kdp('premium_color')]);
    expect([kdp('bw_white'), kdp('bw_cream'), kdp('std_color'), kdp('premium_color'), kdp('bw_groundwood')]).toEqual([0.002252, 0.0025, 0.002252, 0.002347, null]);
  });

  it("the paper menu's labels state KDP's figures, in every interface language", () => {
    const keys: [string, RegExp][] = [['covermk.wrap.paperWhite', /0[.,]002252/], ['covermk.wrap.paperCream', /0[.,]0025(?!\d)/],
      ['covermk.wrap.paperStdColor', /0[.,]002252/], ['covermk.wrap.paperPremiumColor', /0[.,]002347/]];
    expect(meta.order.length).toBe(15);
    for (const code of meta.order) {
      const p = JSON.parse(readFileSync(path.join(import.meta.dirname, '..', 'src', 'generated', 'packs', code + '.json'), 'utf8')) as Record<string, string>;
      for (const [k, re] of keys) expect(p[k], `${code} ${k}`).toMatch(re);
      expect(p['covermk.wrap.paperCream'], `${code} cream`).not.toMatch(/0[.,]0027/);
      if (code !== 'en') for (const [k] of keys) expect(p[k], `${code} ${k} is its own text`).not.toBe((en as Record<string, string>)[k]);
    }
  });

  it('docs/strings-pending-signoff.md lists the two new papers as drafts, and approves none', () => {
    const doc = readFileSync(path.join(import.meta.dirname, '..', '..', 'docs', 'strings-pending-signoff.md'), 'utf8');
    const sec = doc.slice(doc.indexOf("## 19. The print wrap's paper menu"));
    expect(sec.length).toBeGreaterThan(100);
    expect(sec).toContain('not approved');
    for (const k of ['covermk.wrap.paperStdColor', 'covermk.wrap.paperPremiumColor']) expect(sec, k).toContain('### `' + k + '`');
    expect(sec.toLowerCase()).not.toMatch(/\bapproved by\b|\bsigned off by v\b/);
  });
});
