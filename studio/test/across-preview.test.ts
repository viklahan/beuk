import 'fake-indexeddb/auto';
import { createHash } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import markup from '../src/generated/print-markup.json';
import { loadClosure, setClosureLang, setClosureT, type Closure } from '../src/closure/index';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { arriveForExport } from '../src/export/state';
import { exportSafe } from '../src/export/safe';
import { loadPrint, type PrintClosure } from '../src/print/print';
import { fixtures } from './fixtures';
import { drawnOf, installStandIns, picDraw, png, UNDECODABLE, type Rec } from './across-fixture';

/* Across both pages, Task 4 — the print preview (1.0's Print Interior View, pivPageEl / renderPrintView in
   client/index.html), reached through print's own module, on 1.0's applyBookDoc state of a book. The preview shows an
   across chapter with print's very halves (printAcrossHalves, the press cache): the verso half edge to edge on the plate
   leaf, the recto half over the opening leaf, each over its page and its bleed as the renderer draws them. Until the
   halves are baked (or when the bake fails) it shows what print would then print: the whole picture inside the margins
   and no layer. The stored backdrop is never drawn for an across opening.
   jsdom has no canvas and lays no columns out: the stand-ins are ./across-fixture.ts's (installed before print's module
   loads), and every section's measure flow reports two columns, so each section is two pages here — a plate leaf and
   its opening, as in a browser. */

type Api = PrintClosure['api'] & Rec;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);

let c: Closure;
let pc: PrintClosure;
let a: Api;
const WIDE = png(1600, 1200);
const OTHER = png(800, 1000);
beforeAll(async () => {
  installStandIns();
  c = await loadClosure();
  pc = await loadPrint();
  a = pc.api as Api;
  setClosureT(t);
  setClosureLang('en');
  // 1.0's print dialogs, the Print Interior View and its measurer, as the studio puts them on the page
  // (src/print/PrintModals.tsx); the export modal the view closes as it opens
  document.body.insertAdjacentHTML('beforeend', markup.print + markup.view + markup.measure + '<div id="modalExport"></div>');
  // jsdom lays out no text: a range has no boxes (the footnote layout of a fixture's notes measures them)
  const rp = Range.prototype as unknown as Rec;
  if (typeof rp.getClientRects !== 'function') rp.getClientRects = () => [];
  if (typeof rp.getBoundingClientRect !== 'function') rp.getBoundingClientRect = () => ({ x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 });
  // every measure flow (.piv-book) lays out as two columns: a plate leaf and its opening
  Object.defineProperty(HTMLElement.prototype, 'scrollWidth', {
    configurable: true,
    get(this: HTMLElement) {
      return this.classList.contains('piv-book') ? 2 * (parseFloat(this.style.width) + 96) : 0;
    },
  });
});
/** 1.0's state of `book` (applyBookDoc, as the export builds it), set into print's module. */
function on(book: Rec): Rec {
  const st = arriveForExport(c, structuredClone(book)) as unknown as Rec;
  exportSafe(c, st as never, book);
  pc.setState(st);
  return st;
}
const PARA = 'The tide came in over the mud flats and the gulls rose all at once, crying over the harbour while the ferry sounded its horn twice for the far shore and the lamps came on along the quay one by one in the blue dusk.';
const many = (n: number) => Array.from({ length: n }, () => PARA).join('\n\n');
/** A 6 x 9 book whose first chapter's plate is set across both pages; the chapter also stores a backdrop (which across
 *  takes over for the opening: stored, not drawn). The second chapter keeps a fill plate. */
function acrossBook(o: { bleed?: boolean; lang?: string; pic?: string } = {}): { st: Rec; ch: Rec; ch2: Rec; src: string } {
  const st = on(c.api.buildEmptyBook() as Rec);
  st.images = [
    { id: 'wide', name: 'Harbour at dusk', mediaType: 'image/png', ext: 'png', data: o.pic || WIDE },
    { id: 'other', name: 'A gull', mediaType: 'image/png', ext: 'png', data: OTHER },
  ];
  const chs = (st.sections as Rec[]).filter((s) => s.kind === 'body');
  chs.forEach((s, i) => {
    s.title = 'Chapter ' + (i + 1);
    s.content = many(4);
  });
  const ch = chs[0]!;
  Object.assign(ch, { plateId: 'wide', plateAlt: 'A harbour at dusk, wide', plateFit: 'across', backdropId: 'other', backdropStrength: 'strong' });
  let ch2 = chs[1];
  if (!ch2) {
    ch2 = c.api.mkSection('body', 'chapter', 'Chapter 2', { number: '2', content: many(4) }) as Rec;
    (st.sections as Rec[]).splice((st.sections as Rec[]).indexOf(ch) + 1, 0, ch2);
  }
  Object.assign(ch2, { plateId: 'other', plateAlt: 'A gull', plateFit: 'fill' });
  st.printTrim = '6x9';
  st.printRecto = true;
  st.printBleed = !!o.bleed;
  st.meta.language = o.lang || 'en';
  return { st, ch, ch2, src: 'data:image/png;base64,' + (o.pic || WIDE) };
}
type Page = { n: number; blank: boolean; section: Rec | null; col: number };
type Piv = { model: { g: Rec & { mg: Rec }; pages: Page[]; spreads: number } | null; spread: number; guides: boolean; baking?: Promise<unknown> };
const piv = (): Piv => a.piv as unknown as Piv;
const spreadEl = () => document.getElementById('pivSpread')!;
/** The preview's spread holding `s`'s plate leaf, drawn: the plate leaf and the opening leaf. */
function spreadOf(s: Rec, rebuild = true): { plateEl: HTMLElement; openEl: HTMLElement; pages: HTMLElement[]; plate: Page } {
  const v = piv();
  v.guides = true;
  if (rebuild || !v.model) v.model = a.buildPrintViewModel();
  const plate = v.model!.pages.find((p) => p.section === s && p.col === 0)!;
  expect(plate, 'the plate leaf').toBeTruthy();
  v.spread = Math.floor(plate.n / 2);
  a.renderPrintView();
  const el = spreadEl();
  const plateEl = el.querySelector<HTMLElement>('.piv-page[data-page="' + plate.n + '"]')!;
  const openEl = el.querySelector<HTMLElement>('.piv-page[data-page="' + (plate.n + 1) + '"]')!;
  expect(plateEl, 'the plate leaf drawn').toBeTruthy();
  expect(openEl, 'the opening leaf drawn').toBeTruthy();
  return { plateEl, openEl, pages: Array.from(el.querySelectorAll<HTMLElement>(':scope > .piv-page')), plate };
}
/** What print prints for `ch` right now (after its press bake): the across halves, from the document itself. */
async function printHalves(st: Rec, ch: Rec): Promise<{ verso: string; recto: string }> {
  await a.preparePrintPress();
  const html = String(pc.vars.buildPrintHtml());
  const k = (st.sections as Rec[]).filter((s) => a.inBook(s) && s.type !== 'cover').indexOf(ch);
  const from = html.indexOf('id="ps-' + k + '"');
  const sec = html.slice(html.lastIndexOf('<section', from), html.indexOf('</section>', from));
  const v = /<figure class="plate-page plate-across"><img src="(data:image\/jpeg;base64,[^"]+)"/.exec(sec);
  const r = /<div class="bd-layer bd-spread bd-page bd-baked" style="background-image:url\((data:image\/jpeg;base64,[^)]+)\)"/.exec(sec);
  expect(v && r, 'print carries both halves').toBeTruthy();
  return { verso: v![1]!, recto: r![1]! };
}
const urlOf = (bg: string) => (/url\("?([^")]+)"?\)/.exec(bg) || [])[1] || '';
const px = (v: string) => parseFloat(v);

describe('Across both pages in the print preview (Task 4)', () => {
  it("the preview's verso and recto use the same two data URLs as the print HTML (preview = print)", async () => {
    const { st, ch } = acrossBook();
    const h = await printHalves(st, ch);
    expect(await a.printAcrossHalves(ch)).toEqual(h);
    const { plateEl, openEl } = spreadOf(ch);
    // the plate leaf: the verso half, bare (no head, no folio), nothing else of the picture
    const im = plateEl.querySelector<HTMLImageElement>('img.piv-plate-across')!;
    expect(im, 'the verso half on the plate leaf').toBeTruthy();
    expect(im.getAttribute('src')).toBe(h.verso);
    expect(im.alt).toBe('A harbour at dusk, wide');
    expect(plateEl.querySelector('.piv-plate-full, .piv-plate-whole')).toBeNull();
    expect(plateEl.querySelector('.piv-runhead, .piv-folio')).toBeNull();
    // the opening leaf: one layer, the recto half, drawn as print draws a baked layer (whole, unmasked: the Spread
    // fade is the one baked into it); the in-flow copy of that layer stands down
    const lays = openEl.querySelectorAll<HTMLElement>('.piv-bleed');
    expect(lays.length).toBe(1);
    const lay = lays[0]!;
    expect(lay.classList.contains('piv-across')).toBe(true);
    expect(urlOf(lay.style.backgroundImage)).toBe(h.recto);
    expect(lay.style.opacity).toBe('1');
    expect(openEl.classList.contains('piv-paired')).toBe(true);
    const inFlow = openEl.querySelector<HTMLElement>('.piv-clip .bd-layer');
    expect(inFlow, 'the in-flow layer is print\'s baked recto').toBeTruthy();
    expect(inFlow!.className).toBe('bd-layer bd-spread bd-page bd-baked');
    expect(inFlow!.style.display).toBe('none');
    // the chapter's stored backdrop is drawn nowhere in the spread, and stays stored
    const html = spreadEl().innerHTML;
    expect(html).not.toContain(OTHER.slice(0, 200));
    expect(html).not.toContain('bd-strong');
    expect([ch.backdropId, ch.backdropStrength]).toEqual(['other', 'strong']);
    // both halves are print's bakes of the plate's picture (the stand-in canvas's record)
    for (const u of [im.getAttribute('src')!, urlOf(lay.style.backgroundImage)]) expect(picDraw(drawnOf(u))!.tag).toMatch(/^img:1600x1200#/);
  });

  it('bleed on: the halves sit at the gutter edge as the renderer draws them (Review Focus 1)', async () => {
    for (const bleed of [false, true]) {
      for (const lang of ['en', 'ar']) {
        const rtl = lang === 'ar', what = `${bleed ? 'bleed' : 'no bleed'} ${lang}`;
        const { st, ch } = acrossBook({ bleed, lang });
        const h = await printHalves(st, ch);
        const { plateEl, openEl } = spreadOf(ch);
        const g = piv().model!.g;
        const b = bleed ? 0.125 * 96 : 0, W = 576, H = 864;
        expect(g.bleedPx || 0, what).toBe(b);
        // each leaf is its page with its bleed (trim + bleed on the outer edge, top and bottom)
        for (const el of [plateEl, openEl]) expect([px(el.style.width), px(el.style.height)], what).toEqual([W + b, H + 2 * b]);
        // the verso half covers its whole leaf, bleed included, exactly (placed as given: no cover, no crop)
        const im = plateEl.querySelector<HTMLImageElement>('img.piv-plate-across')!;
        expect(im.getAttribute('src'), what).toBe(h.verso);
        expect(im.parentElement, what).toBe(plateEl);
        expect([px(im.style.left), px(im.style.top), px(im.style.width), px(im.style.height)], what).toEqual([0, 0, W + b, H + 2 * b]);
        expect(im.style.objectFit, what).toBe('fill');
        // the recto half covers its whole leaf too, its picture set to the leaf (100% 100%) from its corner
        const lay = openEl.querySelector<HTMLElement>('.piv-bleed.piv-across')!;
        expect(urlOf(lay.style.backgroundImage), what).toBe(h.recto);
        expect([px(lay.style.left), px(lay.style.top), px(lay.style.width), px(lay.style.height)], what).toEqual([0, 0, W + b, H + 2 * b]);
        expect(lay.style.backgroundSize, what).toBe('100% 100%');
        expect(lay.style.backgroundPosition, what).toMatch(/^0(px)? 0(px)?$/);
        // each half is baked to exactly its leaf's shape, so nothing is stretched or cut on screen
        for (const u of [h.verso, h.recto]) {
          const d = drawnOf(u);
          expect(Math.abs(d.w / d.h - (W + b) / (H + 2 * b)) * d.h, what).toBeLessThanOrEqual(1);
        }
        // the gutter: the trim box sits against the spine on both leaves, the bleed on the outer edges, so each half's
        // gutter edge (where acrossCrop's two halves meet) is the trim's gutter edge, as the renderer stamps it
        const box = (el: HTMLElement) => el.querySelector<HTMLElement>(':scope > .piv-trimbox');
        if (bleed) {
          const pb = box(plateEl)!, ob = box(openEl)!;
          // LTR: plate on the left (bleed on its left, trim ends at its right edge = the spine); RTL mirrored
          expect(px(pb.style.left) + px(pb.style.width), what).toBe(rtl ? W : W + b);
          expect(px(pb.style.left), what).toBe(rtl ? 0 : b);
          expect(px(ob.style.left), what).toBe(rtl ? b : 0);
        } else {
          expect(box(plateEl), what).toBeNull();
          expect(box(openEl), what).toBeNull();
        }
        const want = c.api.acrossCrop(1600, 1200, { w: 6, h: 9 }, bleed ? 0.125 : 0, rtl);
        expect(picDraw(drawnOf(h.verso))!.src, what).toEqual(want.verso);
        expect(picDraw(drawnOf(h.recto))!.src, what).toEqual(want.recto);
        // the spine joins the two leaves: plate | spine | opening (LTR), opening | spine | plate (RTL); each leaf is
        // drawn for the side it stands on
        const kids = Array.from(spreadEl().children) as HTMLElement[];
        expect(kids.length, what).toBe(3);
        expect(kids[1]!.className, what).toBe('piv-spine');
        expect(kids[rtl ? 2 : 0], what).toBe(plateEl);
        expect(kids[rtl ? 0 : 2], what).toBe(openEl);
        expect(plateEl.classList.contains(rtl ? 'piv-right' : 'piv-left'), what).toBe(true);
        expect(openEl.classList.contains(rtl ? 'piv-left' : 'piv-right'), what).toBe(true);
      }
    }
  });

  it('RTL: the plate leaf is on the right (Review Focus 2)', async () => {
    const { st, ch, ch2 } = acrossBook({ lang: 'ar' });
    const h = await printHalves(st, ch);
    const { plateEl, openEl, pages, plate } = spreadOf(ch);
    // the spread reads right to left as it prints: the plate (the verso) on the right, the opening on the left
    expect(pages.map((p) => p.getAttribute('data-page'))).toEqual([String(plate.n + 1), String(plate.n)]);
    expect(plateEl.classList.contains('piv-right')).toBe(true);
    expect(openEl.classList.contains('piv-left')).toBe(true);
    expect(plateEl.querySelector<HTMLImageElement>('img.piv-plate-across')!.getAttribute('src')).toBe(h.verso);
    expect(urlOf(openEl.querySelector<HTMLElement>('.piv-bleed.piv-across')!.style.backgroundImage)).toBe(h.recto);
    // the verso half is the picture's right half, the recto its left: they meet at the spine
    const want = c.api.acrossCrop(1600, 1200, { w: 6, h: 9 }, 0, true);
    expect(picDraw(drawnOf(h.verso))!.src).toEqual(want.verso);
    expect(want.recto.x + want.recto.w).toBe(want.verso.x);
    // the opening's text box takes its gutter on the right (the spine side), the outer margin on the left
    const g = piv().model!.g, mg = g.mg;
    const clip = openEl.querySelector<HTMLElement>('.piv-clip')!;
    expect(px(clip.style.left)).toBe(mg.outside * 96);
    const gut = openEl.querySelector<HTMLElement>('.piv-guide-gutter')!;
    expect(gut.style.right).toBe('0px');
    // every spread of a right-to-left book is mirrored as it prints (BEUK:customtrim, pivMirrored; V's ruling of
    // 2026-11-30, which replaced the across-only mirror): the fill plate's spread too, its verso plate on the right
    const f = spreadOf(ch2);
    expect(f.plateEl.classList.contains('piv-right')).toBe(true);
    expect(f.plateEl.querySelector('img.piv-plate-full')).toBeTruthy();
    // a left-to-right book keeps the across plate on the left
    const l = acrossBook({ lang: 'en' });
    await printHalves(l.st, l.ch);
    const ltr = spreadOf(l.ch);
    expect(ltr.pages.map((p) => p.getAttribute('data-page'))).toEqual([String(ltr.plate.n), String(ltr.plate.n + 1)]);
    expect(ltr.plateEl.classList.contains('piv-left')).toBe(true);
    expect(ltr.openEl.classList.contains('piv-right')).toBe(true);
  });

  /* Fix round 1, finding 1: the hardcover device's spread (hcFillSide) draws each leaf with pivPageEl on a fixed side,
     the verso always on the left, never mirrored. A leaf drawn away from its print side must never carry a half (in
     a right-to-left book that would be the painting reversed at the gutter): it gets the fallback. */
  it('a leaf drawn away from its print side (the hardcover, RTL, halves cached) shows the whole-picture fallback, never a half', async () => {
    for (const lang of ['ar', 'en']) {
      const rtl = lang === 'ar';
      const { st, ch, src } = acrossBook({ lang });
      const h = await printHalves(st, ch);
      expect(await a.printAcrossHalves(ch)).toEqual(h); // the halves are cached
      const model = a.buildPrintViewModel() as { pages: Page[] };
      const plate = model.pages.find((p) => p.section === ch && p.col === 0)!;
      const opening = model.pages.find((p) => p.section === ch && p.col === 1)!;
      const draw = (p: Page, side: string) => a.pivPageEl(p, side, model) as HTMLElement;
      const printPlateSide = rtl ? 'right' : 'left', otherSide = rtl ? 'left' : 'right';
      // on the wrong sides (as the hardcover draws an RTL book: verso left, recto right)
      const wp = draw(plate, otherSide), wo = draw(opening, printPlateSide);
      const whole = wp.querySelector<HTMLImageElement>('img.piv-plate-whole');
      expect(whole, lang + ': the whole picture on a plate leaf off its print side').toBeTruthy();
      expect(whole!.getAttribute('src')).toBe(src);
      expect(wp.querySelector('.piv-plate-across, .piv-plate-full'), lang).toBeNull();
      expect(wo.querySelector('.piv-bleed'), lang + ': no layer on an opening off its print side').toBeNull();
      const inFlow = wo.querySelector<HTMLElement>('.piv-clip .bd-layer');
      if (inFlow) expect(inFlow.style.display, lang + ': the in-flow layer stands down too').toBe('none');
      // nothing of either half is drawn on these leaves: the plate leaf carries no flow at all; the opening's flow
      // (the section's columns, the clip showing its column 1) holds print's markup — the plate figure in its column 0,
      // out of the clip, and the opening's layer, standing down — and nothing else carries a half
      expect(wp.innerHTML, lang).not.toContain(h.verso);
      expect(wp.innerHTML, lang).not.toContain(h.recto);
      const outsideFlow = (el: HTMLElement) => {
        const copy = el.cloneNode(true) as HTMLElement;
        copy.querySelectorAll('.piv-clip').forEach((x) => x.remove());
        return copy.innerHTML;
      };
      expect(outsideFlow(wo), lang).not.toContain(h.verso);
      expect(outsideFlow(wo), lang).not.toContain(h.recto);
      // on their print sides, the halves
      const rp = draw(plate, printPlateSide), ro = draw(opening, otherSide);
      expect(rp.querySelector<HTMLImageElement>('img.piv-plate-across')!.getAttribute('src'), lang).toBe(h.verso);
      expect(urlOf(ro.querySelector<HTMLElement>('.piv-bleed.piv-across')!.style.backgroundImage), lang).toBe(h.recto);
    }
  });

  it('before the halves are baked the preview shows what print would (the whole picture inside the margins, no layer), and re-lays with the halves when they land', async () => {
    const fresh = png(1700, 1100); // a picture no earlier test baked
    const { st, ch, src } = acrossBook({ pic: fresh });
    expect(a.printAcrossKey(src)).toBeTruthy();
    a.openPrintInteriorView();
    const v = piv();
    const baking = v.baking;
    expect(baking, 'the view starts the bake of its across halves').toBeInstanceOf(Promise);
    // drawn now, before the bake has settled: the fallback print would print
    const before = spreadOf(ch, false);
    const whole = before.plateEl.querySelector<HTMLImageElement>('img.piv-plate-whole')!;
    expect(whole, 'the whole picture on the plate leaf').toBeTruthy();
    expect(whole.getAttribute('src')).toBe(src);
    expect(whole.alt).toBe('A harbour at dusk, wide');
    const g = v.model!.g, mg = g.mg;
    expect([px(whole.style.left), px(whole.style.top), px(whole.style.width), px(whole.style.height)]).toEqual([mg.outside * 96, mg.top * 96, g.contentW, g.contentH]);
    expect(before.plateEl.querySelector('.piv-plate-across, .piv-plate-full')).toBeNull();
    expect(before.openEl.querySelector('.piv-bleed')).toBeNull();
    expect(before.openEl.querySelector('.bd-layer')).toBeNull();
    expect(spreadEl().innerHTML).not.toContain(OTHER.slice(0, 200));
    // the bake lands: the view re-lays itself, on the same spread, with print's halves
    await baking;
    const h = await a.printAcrossHalves(ch);
    const after = spreadOf(ch, false);
    expect(after.plateEl.querySelector<HTMLImageElement>('img.piv-plate-across')!.getAttribute('src')).toBe(h.verso);
    expect(urlOf(after.openEl.querySelector<HTMLElement>('.piv-bleed.piv-across')!.style.backgroundImage)).toBe(h.recto);
    expect(await printHalves(st, ch)).toEqual(h);
    document.getElementById('modalPrintView')!.classList.remove('open');
  });

  it('a bake that fails: the preview keeps the fallback print prints (whole, no layer), and does not retry in a loop', async () => {
    const broken = png(1500, 1000);
    UNDECODABLE.add('data:image/png;base64,' + broken);
    try {
      const { st, ch, src } = acrossBook({ pic: broken });
      a.openPrintInteriorView();
      const v = piv();
      const baking = v.baking!;
      await baking;
      await new Promise((r) => setTimeout(r, 30));
      expect(v.baking, 'no second bake started by itself').toBe(baking);
      const { plateEl, openEl } = spreadOf(ch, false);
      expect(plateEl.querySelector<HTMLImageElement>('img.piv-plate-whole')!.getAttribute('src')).toBe(src);
      expect(plateEl.querySelector('.piv-plate-across, .piv-plate-full')).toBeNull();
      expect(openEl.querySelector('.piv-bleed, .bd-layer')).toBeNull();
      // print prints the same fallback, and says why
      await a.preparePrintPress();
      const html = String(pc.vars.buildPrintHtml());
      expect(html).toContain('<figure class="plate-page plate-whole"><img src="' + src + '"');
      expect((a.printPressReport() as Rec).errors).toContain('the picture did not decode');
      void st;
    } finally {
      UNDECODABLE.clear();
      document.getElementById('modalPrintView')!.classList.remove('open');
    }
  });

  it("the preview of fill and whole plates is unchanged (fixture books: every spread's DOM, snapshot before the change)", () => {
    // (the " ar" entries re-recorded 2026-11-30, BEUK:customtrim: every right-to-left spread is now drawn mirrored, as
    // it prints — V's ruling of that day. The " en" entries are the original snapshot, unchanged.)
    /* Recorded on 22e841c (the preview code before this task's edits) with these stand-ins and two columns a section:
       sha256 of every spread's markup, in order, for each fixture with plates as stored (fill) and every plate set to
       whole, bleed off and on, left to right and right to left. If an intended preview change elsewhere moves these,
       re-record them only on the code before that change, never to get a green.
       All 32 values re-recorded on 4754d609 after feat/indic-script-fonts' font-stack change (the stack names the eight Indic Noto Serif faces, the book's own script's face first). The difference was proved to be the stack text only: a copy of this test that hashed each output after rewriting every run of the ten script-face names (any order, any quoting) back to main's 'Noto Serif Devanagari', 'Amiri' matched every value recorded before, 32/32 (912 runs rewritten; the ar cases also lead with Amiri now, which the rewrite folds back into main's order), with no script-face name left outside a rewritten run. */
    const SNAP: Record<string, string> = {
      'real/bookbinders-letter fill ar': '5f0f13c0aba85d020427cfd0808441eebd470d018d19d73b663632aea42261c8',
      'real/bookbinders-letter fill bleed ar': '0ac0be01c715573ece7a3ec4c8694826d8f746725a1e96a38cd704bc26323a12',
      'real/bookbinders-letter fill bleed en': 'cbd02bd240dfdf6727789a206c9d8cb939cb59ee4619885492ac84faf1976ee6',
      'real/bookbinders-letter fill en': '760daa7effae9d72883b24a409247c7b9d678e320b35465c0c8b06c05c428df1',
      'real/bookbinders-letter whole ar': 'cdb99f8f138ead612304b393bb24ec60f2a1b847ab7a1ce4d9f956be4c873b4c',
      'real/bookbinders-letter whole bleed ar': 'ed58a43b8edfd8f1d87d320dd4ff6f50ccdb66cf81b8bababc57f46300d8da5f',
      'real/bookbinders-letter whole bleed en': 'ae3fcda36fbfb840fde84e48019ab5b1c7493d0f24bf7e51d57d34ae291ecead',
      'real/bookbinders-letter whole en': 'e30d4358848b9644bbc45a655e2ccdadf95986d04bbb4f9a762836966f064d08',
      'real/lantern-coast-print fill ar': '6dec1afd291e7af0703dbf246f9f0f9f278c8be0f229d66d160873c6529e97d8',
      'real/lantern-coast-print fill bleed ar': '1b1534f9383f57371b3effb133b47a0d53770606c3f07f5e0982246e7c8dcd02',
      'real/lantern-coast-print fill bleed en': 'cf198a9f69c08957c634a4457e01d7932c66dac15d93c0390d90d4ce612a6c45',
      'real/lantern-coast-print fill en': '07f55359ea2437110f50b8099e0ad5cff61669c00c31491f15a6b5d19bd68578',
      'real/lantern-coast-print whole ar': 'c6513d48dd895405cead3eaeed636c302b1c41e3f2fe540794afa5cd87b1a365',
      'real/lantern-coast-print whole bleed ar': '6a38cdd0555279b2739374aee1333a1ecd3a7ad43ee34baec15aba88cfbd0b5c',
      'real/lantern-coast-print whole bleed en': '688ea1416d147abc2995f0cb1f8011972bec15380ca18c327c9660f612ebd56b',
      'real/lantern-coast-print whole en': 'bd0edcc73f55714edf315bf8e0498a42943d79efb2631d5fc4d41a1b287020e7',
      'real/lunas-beach-standalone fill ar': 'cd0787e36136215ccd84ab18636fa0ac6f92b214d6b44761f9cf9095f9d44e3c',
      'real/lunas-beach-standalone fill bleed ar': 'f6ead5c537430a6e19720bdc07ed4b4338d961525ffad05509698604018cd289',
      'real/lunas-beach-standalone fill bleed en': 'ba69d3d700cb6d9253847eaa9636d95e7dec7650f3268418a9eb5a381d7aef96',
      'real/lunas-beach-standalone fill en': '7a1b1e9ff2264323c69410948dde05e6facd9d2adc503eca6f4c516b40694fd6',
      'real/lunas-beach-standalone whole ar': 'a38211bfc873ab1e0469e37af0cba77cc455aff7021632f7be83b78d07eef0de',
      'real/lunas-beach-standalone whole bleed ar': '323d4ccdcc67e98a0c8e12b8af62583c0a223483f24a95b020f673e8a1f72455',
      'real/lunas-beach-standalone whole bleed en': 'ea3aeeaaf91ced163d50b92dfc99545f528696275d0f516febc529c6ccec2846',
      'real/lunas-beach-standalone whole en': '861759205a7facfd4ac69ce767de047c8165a77a08722607bb9eeb898c0849db',
      'real/salt-road-book-one fill ar': 'f9fa0af042874584fbf8ebb81942d5d01dc3bf9ed3eddf89c9319109a60d996e',
      'real/salt-road-book-one fill bleed ar': '992a13d6011eddd9aab6d59ca9a04b2f32711d7a233de6c9ca9682c4dbc499d0',
      'real/salt-road-book-one fill bleed en': '3c701565726241d283a128cd3e54fc03edc7ddc028d3a7c75187cd0d0bec36fb',
      'real/salt-road-book-one fill en': 'fd1e13b77e0829b9b92a487313201674bfd0c42d268f3ae0813b18a3ba14ff10',
      'real/salt-road-book-one whole ar': '62b38de0e87e92d471b14b96339e339d5830ff3caea1df84094a232a67379ba8',
      'real/salt-road-book-one whole bleed ar': 'fc73edc41b112ea070977d8a4970a14e32a2f0a20219661214f1e4859b46243a',
      'real/salt-road-book-one whole bleed en': '7f4ec9f1c972501eb3d5b42091e873fc9cd7db2fb0cfb5b93714bfce2a7f0896',
      'real/salt-road-book-one whole en': 'fe6ecf974ffe03a5e91bc66461a170eb9dbaa5195f2f065e739d5275a2d920d2',
    };
    const got: Record<string, string> = {};
    const names = ['real/lantern-coast-print', 'real/lunas-beach-standalone', 'real/salt-road-book-one', 'real/bookbinders-letter'];
    for (const f of fixtures('real').filter((x) => names.includes(x.name))) {
      for (const fit of ['fill', 'whole'] as const) {
        for (const bleed of [false, true]) {
          for (const lang of ['en', 'ar']) {
            const st = on(f.book);
            if (fit === 'whole') for (const s of st.sections as Rec[]) if (s.plateId) s.plateFit = 'whole';
            st.printBleed = bleed;
            if (lang !== 'en') st.meta.language = lang;
            const v = piv();
            v.guides = true;
            v.model = a.buildPrintViewModel();
            const hash = createHash('sha256');
            let plates = 0;
            for (let s = 0; s < v.model!.spreads; s++) {
              v.spread = s;
              a.renderPrintView();
              const html = spreadEl().innerHTML;
              plates += (html.match(fit === 'whole' ? /piv-plate-whole/g : /piv-plate-full/g) || []).length;
              hash.update(html);
            }
            // (what is pinned: spreads carrying the fixture's plate leaves, as fill or whole, and no across markup)
            expect(plates, `${f.name} ${fit}`).toBeGreaterThan(0);
            got[`${f.name} ${fit}${bleed ? ' bleed' : ''} ${lang}`] = hash.digest('hex');
          }
        }
      }
    }
    if (process.env.ACROSS_RECORD) console.log('ACROSS_PREVIEW_SNAPSHOT ' + JSON.stringify(got));
    expect(Object.keys(got).length).toBe(names.length * 8);
    expect(got).toEqual(SNAP);
  }, 600_000);
});
