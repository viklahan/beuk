import 'fake-indexeddb/auto';
import { createHash } from 'node:crypto';
import { stripTocNumbers } from './toc-numbers-strip';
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
    /* All 32 re-recorded (ACROSS_RECORD) on fine typesetting (BEUK:typeset, 2026-12-25): the running head and the folio
       stand over the text, where the PDF's margin boxes put them, and no longer over the page ("left: …px; right: …px;"
       on the two). Proved to be that only: a copy of this test that took those two out of each spread's markup before
       hashing matched every value recorded before, 32/32. (The engine sets nothing in jsdom: these are the browser's
       pages, as before.) */
    const SNAP: Record<string, string> = {
      'real/bookbinders-letter fill ar': 'bc486982e7bc3606a1b0209b0420d99f87ad0a227b909a036cfcaab3fc8ab9d7',
      'real/bookbinders-letter fill bleed ar': '4c6be7574ac4fd9b952f64dfd099f2937051dcc97873982430c0df1b02901120',
      'real/bookbinders-letter fill bleed en': '35aaafc84f8cb95b8de466eb5fce40e28d2abebc50336a9f4d2b8aaf489a6cbe',
      'real/bookbinders-letter fill en': 'e37d2bbb3c06413f21d6ef855d368851e00095abe595ef2e98ec3071bd290481',
      'real/bookbinders-letter whole ar': 'ac7fcf6e3d993e015b702239b67406ffa2077b2d02d03efefa7dfb7f76708fba',
      'real/bookbinders-letter whole bleed ar': '4bf51873857608d1522671b4f3f948343b13a0b13e03ab9edfbf2847dba156ad',
      'real/bookbinders-letter whole bleed en': '7a4ba4421615b02580aab216218ce400f369ab2b65472335470d6390c7ac221a',
      'real/bookbinders-letter whole en': 'b935467fd543e17f25550853f0d53415a17888d5e1b07f318ce53449a2521709',
      'real/lantern-coast-print fill ar': '2b973eaa5638fb18203502272b0ac36c88b5c6ac3988e0fa8b40a4647e4d6817',
      'real/lantern-coast-print fill bleed ar': '011af221d248a91c1b948773bcc14b90ed4ecbf8bc2411783c62cfd76599ca3e',
      'real/lantern-coast-print fill bleed en': '4e98fe2cdf546d47f236986acde9ad76ba34312f3d776f7ff00181bc360cb8ff',
      'real/lantern-coast-print fill en': 'd959bb8b1193873021922ec8cc9a97d602dfebdc9ed3e4c76abd69f106583a38',
      'real/lantern-coast-print whole ar': 'b648ed4f7405ced847a0ed0f56aac33baa3d2c15d853a53522889699e703400a',
      'real/lantern-coast-print whole bleed ar': '74e1851e0e5e8a6b1f77b100c369348137db094b0656f366fcb12917bb2c5155',
      'real/lantern-coast-print whole bleed en': '668d157d8d7afbb440d6340d5aefbcc8b6a6b3ead4215f1bf7d7f158d5af6f17',
      'real/lantern-coast-print whole en': '399ede1af128f91a382d49dd7ee101f4fafebfe2584fe827eb97ab31dc47ee2e',
      'real/lunas-beach-standalone fill ar': 'd7637af94ebcaf3e29dc323df14556541a8e831400dbeabad7c7216147249fa6',
      'real/lunas-beach-standalone fill bleed ar': '2d9f5bd7fc72d59b6f31614cc237f4830ca1209b454d17ecc1609bb0261c93f3',
      'real/lunas-beach-standalone fill bleed en': 'f78596a76684cf9e99792087f9ca2e51f0eb05d72d07d52a8e83b74ec4c40426',
      'real/lunas-beach-standalone fill en': '59a8b174e59ac35dea35bafbb38cdeb3263e39227a5f262a36a35715b501a1ea',
      'real/lunas-beach-standalone whole ar': '489356fa41c9045a4d534292df5af88c1ee8fedeffe5d7472f11164074e04af2',
      'real/lunas-beach-standalone whole bleed ar': '7ca68ddc210a67550179007a3cc1b3b7f6abc8b169b3e75a055e137c76c88042',
      'real/lunas-beach-standalone whole bleed en': 'd3858388460f26ff202eba9077a2021a3c20eb0decc8c6cc6849465b83b3eb65',
      'real/lunas-beach-standalone whole en': '03b9bfb31a6d11f64dd46418ad0f9dc53e307af52c56ab72c98af86d3eff45ec',
      'real/salt-road-book-one fill ar': '63e1836601d3cc7777a71f98bcb5c3e35720782a79aececdd33c3332129b9299',
      'real/salt-road-book-one fill bleed ar': '85ff9ca5d90fd5c004eeca9f82807b19c73cb4386dca88cf60874c913210016a',
      'real/salt-road-book-one fill bleed en': 'ccf971b8cda7ece5ada421f93bc164c539771b688df5a778b7b8d857a6758b65',
      'real/salt-road-book-one fill en': 'e3da0b37a3332cf3140d1afc9bc6d94802747cff8e9efeb0b88bdcec4655e357',
      'real/salt-road-book-one whole ar': 'ea14f9795343e1b520a929e83c555c1f8b4b35f8212a027445c88f363f6ccb45',
      'real/salt-road-book-one whole bleed ar': '260c32da0d34945ea85eafb1b6b3e8acb357d10a261803d85f7990570d2015d1',
      'real/salt-road-book-one whole bleed en': 'b59999d5603ad2c4a44d4268cab33d03e55e3214d8a953a6788f4237f01b7b83',
      'real/salt-road-book-one whole en': 'd40b226bf1544919b8afd5de99e2c3d8e53452d741ffd4e1a5a090729327a19f',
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
              // (the running head has said its direction, the book's, since 2026-12-25: taken out here, exactly that, so
              // every value recorded before it still holds)
              const html = spreadEl().innerHTML.replaceAll('<div class="piv-runhead" dir="' + (lang === 'ar' ? 'rtl' : 'ltr') + '"', '<div class="piv-runhead"');
              plates += (html.match(fit === 'whole' ? /piv-plate-whole/g : /piv-plate-full/g) || []).length;
              hash.update(stripTocNumbers(html));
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
