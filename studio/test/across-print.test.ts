import 'fake-indexeddb/auto';
import { createHash } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { loadClosure, setClosureLang, setClosureT, type Closure } from '../src/closure/index';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { arriveForExport } from '../src/export/state';
import { exportSafe } from '../src/export/safe';
import { loadPrint, type PrintClosure } from '../src/print/print';
import { fixtures } from './fixtures';
import { drawnOf, gradOf, installStandIns, picDraw, png, shortHash, UNDECODABLE, type Rec } from './across-fixture';

/* Across both pages, Task 3 — print. 1.0's buildPrintHtml and its press bake (client/index.html), reached through
   print's own module (src/generated/closure-print.js), on 1.0's applyBookDoc state of a book.
   jsdom draws no canvas and decodes no picture, so this file puts in two honest stand-ins, installed BEFORE print's
   module loads (it takes the page's Image when it is made):
   - an Image that "decodes" to the picture's real pixel size, read from its PNG / JPEG header;
   - a canvas that draws nothing but writes down what it was asked to draw. Its toDataURL is a JPEG data URL whose
     payload is that list (JSON): which picture, which source rectangle, onto how many pixels, which fade. So these
     tests read the bake's instructions from the very data URLs the print file carries — what was cut, where, at what
     size — not its pixels; the pixels are judged in the real-renderer prints (the task report's contact sheets).
   (The stand-ins live in ./across-fixture.ts, shared with the print preview's test.) */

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
/** A 6 x 9 book whose first chapter's plate is a 1600 x 1200 picture set across both pages; the chapter also stores a
 *  backdrop (which across takes over for the opening). */
function acrossBook(o: { bleed?: boolean; lang?: string; trim?: string; pic?: string } = {}): { st: Rec; ch: Rec; src: string; bdSrc: string } {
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
  st.printTrim = o.trim || '6x9';
  st.printBleed = !!o.bleed;
  st.meta.language = o.lang || 'en';
  return { st, ch, src: 'data:image/png;base64,' + (o.pic || WIDE), bdSrc: 'data:image/png;base64,' + OTHER };
}
const printHtml = async () => {
  await a.preparePrintPress();
  return String(pc.vars.buildPrintHtml());
};
/** The print section of `ch` in the document. */
function sectionOf(html: string, st: Rec, ch: Rec): string {
  const inDoc = (st.sections as Rec[]).filter((s) => a.inBook(s) && s.type !== 'cover');
  const k = inDoc.indexOf(ch);
  expect(k).toBeGreaterThanOrEqual(0);
  const from = html.indexOf('id="ps-' + k + '"');
  expect(from).toBeGreaterThan(0);
  const start = html.lastIndexOf('<section', from);
  return html.slice(start, html.indexOf('</section>', from) + '</section>'.length);
}
const VERSO_RE = /<figure class="plate-page plate-across"><img src="(data:image\/jpeg;base64,[^"]+)" alt="([^"]*)"\/><\/figure>/;
const RECTO_RE = /<div class="bd-layer bd-spread bd-page bd-baked" style="background-image:url\((data:image\/jpeg;base64,[^)]+)\)"/;
const halvesIn = (sec: string) => {
  const v = VERSO_RE.exec(sec), r = RECTO_RE.exec(sec);
  expect(v, 'the across figure').toBeTruthy();
  expect(r, 'the Spread page layer').toBeTruthy();
  return { verso: v![1]!, recto: r![1]!, alt: v![2]! };
};
const imgTag = (data: string, w: number, h: number) => 'img:' + w + 'x' + h + '#' + shortHash('data:image/png;base64,' + data);

describe('Across both pages in print (Task 3)', () => {
  it("print HTML: an across chapter has <figure class=\"plate-page plate-across\"> and its opening has the bd-spread page layer; the section's own backdrop is not drawn", async () => {
    const { st, ch } = acrossBook();
    const html = await printHtml();
    const sec = sectionOf(html, st, ch);
    expect(sec.startsWith('<section class="print-sec chapter-sec spread-sec" id="ps-')).toBe(true);
    expect(sec).toMatch(/^<section [^>]* data-start="verso">/);
    const h = halvesIn(sec);
    expect(h.alt).toBe('A harbour at dusk, wide');
    // the figure leads the section, then the opening, whose one layer is the Spread page layer
    expect(sec.indexOf('plate-across')).toBeLessThan(sec.indexOf('chapter-opening'));
    expect((sec.match(/class="bd-layer/g) || []).length).toBe(1);
    expect(sec).toContain('aria-hidden="true" role="presentation"');
    // both halves are of the plate's picture; nothing of the stored backdrop (its own src or a bake of it) is drawn
    for (const url of [h.verso, h.recto]) expect(picDraw(drawnOf(url))!.tag).toBe(imgTag(WIDE, 1600, 1200));
    expect(sec).not.toContain(OTHER.slice(0, 200));
    expect(sec).not.toContain('bd-strong');
    expect(JSON.stringify(drawnOf(h.recto))).not.toContain(imgTag(OTHER, 800, 1000));
    // the backdrop stays stored (nothing deleted)
    expect([ch.backdropId, ch.backdropStrength]).toEqual(['other', 'strong']);
    // printAcrossHalves hands out the very data URLs the print file carries (Task 4 reads them)
    expect(await a.printAcrossHalves(ch)).toEqual({ verso: h.verso, recto: h.recto });
    // and the press report counts the recto as a baked layer, nothing left pending
    const rep = a.printPressReport() as Rec;
    expect(rep.seeThroughLeft).toBe(0);
    expect(rep.errors).toEqual([]);
    // the chapter needs bleed: counted among the sections whose art reaches the page edge (both its pages)
    expect((a.printEdgeSections() as Rec[]).includes(ch)).toBe(true);
  });

  it('print HTML for fill and whole plates is byte-identical to main (fixture books: snapshot before the change)', async () => {
    /* Recorded on f29a4d0 (the unchanged print code, before this task's edits), then re-recorded on 050c415 (main with
       the right-to-left EPUB fix, #76, and still without Across): that fix changed the right-to-left style sheet, so the
       16 ar values moved; the 16 en values did not. With these stand-ins: sha256 of
       buildPrintHtml after preparePrintPress. A fixture's plates as stored (fill: no fixture stores a fit), every plate
       set to whole, and each with bleed on, and right to left. If an intended print change elsewhere moves these, the
       failure prints the new values; re-record them only on the code before such a change, never to get a green.
       All 32 values re-recorded on 4754d609 after feat/indic-script-fonts' font-stack change (the stack names the eight Indic Noto Serif faces, the book's own script's face first). The difference was proved to be the stack text only: a copy of this test that hashed each output after rewriting every run of the ten script-face names (any order, any quoting) back to main's 'Noto Serif Devanagari', 'Amiri' matched every value recorded before, 32/32 (680 runs rewritten; the ar cases also lead with Amiri now, folded back the same way), with no script-face name left outside a rewritten run.
       That proof, not the green, is what licenses these values: with the stack text put back, the print HTML is
       byte-identical to main's. */
    const SNAP: Record<string, string> = {
      'real/bookbinders-letter fill en': '91276e8ee2c31983b4772d827693a744a87f826d8334f470f500aefe75886eec',
      'real/bookbinders-letter fill ar': 'c41ecadc58395f3e218a4058bcc68da099016d8a2260fe5fbb118281535c9a1a',
      'real/bookbinders-letter fill bleed en': 'd339ad12f2ce1a529e850a9c709110853e7450f1d8baa444e0df61a9a66cac3f',
      'real/bookbinders-letter fill bleed ar': '5d0fbe35bf29781f873aa813bd685474afa56e3e001ba15665dcdf2dcd2cd57a',
      'real/bookbinders-letter whole en': 'd221be3c6515b29c047d5c37f7f1c92be2da74ea762a72e8c762e56f88dd5050',
      'real/bookbinders-letter whole ar': 'ae3c15c43911a281e64a4985da1a3c2bf524e2c44034e5fdedcbe5ec6e345a15',
      'real/bookbinders-letter whole bleed en': 'e95317863be04aab68c7c85da165fc163d3ca983de50b69a2aa39f225f2de2b8',
      'real/bookbinders-letter whole bleed ar': 'aff914c0227cda445d67f807ae074857f912ecd12040cf8199f5c74a412816b6',
      'real/lantern-coast-print fill en': 'b8deac5cd55ac7371ffa7579db896663fe180762b57931bd93443eab87eb3d56',
      'real/lantern-coast-print fill ar': '11f0a4986311c397a477033bfbd967fa98df86c1902ee4e5b5fe07d4bbf4474a',
      'real/lantern-coast-print fill bleed en': 'f72d6a41c75d5866d601884ebe3737feadcf6bef5d5ed5e46636d20795213a1a',
      'real/lantern-coast-print fill bleed ar': 'e306429908345e9e018280b5991fe874c60fc0d5a0e4d443a6dbdcc4d3ddfd2c',
      'real/lantern-coast-print whole en': '84ec51c644e7720676d1a15bee5e64da3bceb5ac3592a15f1af2c2b4bc022d0a',
      'real/lantern-coast-print whole ar': 'ebab8d4a668277272108957756b6c70cc36a087e084a10e43ebaf48b9c9891dd',
      'real/lantern-coast-print whole bleed en': '38cff5131f9a28fb0a53f2e943e88a4cb2f36170efefff0ccfdde40b334db878',
      'real/lantern-coast-print whole bleed ar': '04ac1a29576f294f26ba150364a249fdf95c4fba95982247e4b763419b71dd10',
      'real/lunas-beach-standalone fill en': 'db88592d43d5060987b1dff85be5e665478305cd021757d2d6a01cd2c16e87c0',
      'real/lunas-beach-standalone fill ar': '94010a37748e74221d52a79b4c8b6728ba4b501b6f24915b6df9b32b0c9e9cd1',
      'real/lunas-beach-standalone fill bleed en': 'ea1d75e807d7f679dd6f87aa0f5dfc92bf83886b97bd9e117d285913d44f279d',
      'real/lunas-beach-standalone fill bleed ar': '8697f70ff619f03611e9e51eff58e0ac227d494f97877f044e8890a8cbff38c1',
      'real/lunas-beach-standalone whole en': 'c51f1b3dc01333d08627cf77ad41d747d6505615b9fde3bb42294a75cf88be18',
      'real/lunas-beach-standalone whole ar': '198700f7b50f84b6df4e8d72c03d4194e7a6af01466cfc12b970d821ef4b448e',
      'real/lunas-beach-standalone whole bleed en': '0359ad202524dc1a4508ac64c0c0fedde1ebf62f5306cf5bb396020eb5710c0c',
      'real/lunas-beach-standalone whole bleed ar': 'b2d91a1c376daaf40caf9b0fee300fc8cab283efe32b6aa558a57ec917c5b246',
      'real/salt-road-book-one fill en': 'a52e5d0e4c0e18c98c3ac7fc5af6ba36174ba69815cf8e476399b679963c3bc1',
      'real/salt-road-book-one fill ar': 'fb04063e14424a895301791dc222788f527d8176359ae9ee7719e0c7ad040c1d',
      'real/salt-road-book-one fill bleed en': '4c3711710381c3c808e81cbdc13659315646bee4191ad5b31e1dd25b2d1e325e',
      'real/salt-road-book-one fill bleed ar': 'e046c7288bb5598c30c5051f14f2ff7ca7271d670d6bfc735f7cb9e8e705be92',
      'real/salt-road-book-one whole en': 'ac9f6f167973234a7de4e51d482b6505ac1009c247151c0571355fda41e39960',
      'real/salt-road-book-one whole ar': '6e80d71505d46da0d92bbab1fc547f431cf8858b40a7e00b155f25c0d96ed33b',
      'real/salt-road-book-one whole bleed en': 'c5e3b72afbc6441e7a92979c2d17b23237027199c87fe7dcbf7c1b1e626f3065',
      'real/salt-road-book-one whole bleed ar': '6d90f82906829ae966ec33cdbc473b42ef4ed03d3de86bac8ee8e1c139f621fe',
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
            const html = await printHtml();
            // (what is pinned: a document carrying the fixture's plates, as fill or whole, and no across markup)
            expect(html).toContain(fit === 'whole' ? '<figure class="plate-page plate-whole"><img' : '<figure class="plate-page"><img');
            expect(html).not.toContain('plate-across');
            got[`${f.name} ${fit}${bleed ? ' bleed' : ''} ${lang}`] = createHash('sha256').update(html).digest('hex');
          }
        }
      }
    }
    if (process.env.ACROSS_RECORD) console.log('ACROSS_SNAPSHOT ' + JSON.stringify(got));
    expect(Object.keys(got).length).toBe(names.length * 8);
    expect(got).toEqual(SNAP);
  }, 600_000);

  it('halves are re-baked for a new trim: the cache key changes when state.printTrim changes (Review Focus 4)', async () => {
    const { st, ch, src } = acrossBook();
    const html6 = await printHtml();
    const k6 = String(a.printAcrossKey(src));
    const h6 = halvesIn(sectionOf(html6, st, ch));
    st.printTrim = '5x8';
    const k5 = String(a.printAcrossKey(src));
    expect(k5).not.toBe(k6);
    expect(k5).toContain('5x8');
    const h5 = halvesIn(sectionOf(await printHtml(), st, ch));
    expect(h5.verso).not.toBe(h6.verso);
    expect(h5.recto).not.toBe(h6.recto);
    // the new halves are cut for 5 x 8: the source rectangle is acrossCrop's for the new trim, on a 5 : 8 page
    const want = c.api.acrossCrop(1600, 1200, { w: 5, h: 8 }, 0, false);
    const v = drawnOf(h5.verso), pd = picDraw(v)!;
    expect(pd.src).toEqual(want.verso);
    expect(Math.abs(v.w / v.h - 5 / 8) * v.h).toBeLessThanOrEqual(1);
    expect(picDraw(drawnOf(h5.recto))!.src).toEqual(want.recto);
    // bleed and direction are in the key too
    st.printBleed = true;
    expect(String(a.printAcrossKey(src))).not.toBe(k5);
    st.printBleed = false;
    st.meta.language = 'ar';
    expect(String(a.printAcrossKey(src))).not.toBe(k5);
  });

  it("RTL book: the verso half is the picture's right half; the fade runs to the left (Review Focus 2)", async () => {
    for (const lang of ['en', 'ar']) {
      const rtl = lang === 'ar';
      const { st, ch } = acrossBook({ lang });
      const html = await printHtml();
      expect(html).toContain(rtl ? 'dir="rtl"' : '<html lang="en"');
      const h = halvesIn(sectionOf(html, st, ch));
      const want = c.api.acrossCrop(1600, 1200, { w: 6, h: 9 }, 0, rtl);
      const vs = picDraw(drawnOf(h.verso))!.src, rs = picDraw(drawnOf(h.recto))!.src;
      expect(vs, lang).toEqual(want.verso);
      expect(rs, lang).toEqual(want.recto);
      // RTL: the verso is the crop's right half and the recto its left; they meet at the crop's centre line
      if (rtl) {
        expect(vs.x).toBe(want.crop.x + Math.floor(want.crop.w / 2));
        expect(rs.x + rs.w).toBe(vs.x);
      } else expect(vs.x + vs.w).toBe(rs.x);
      // the verso is drawn edge to edge, unfaded; the recto fades from the gutter edge toward the words
      expect(gradOf(drawnOf(h.verso))).toBeNull();
      const d = drawnOf(h.recto), g = gradOf(d)!;
      expect(g).toBeTruthy();
      const [x0, , x1] = g.grad as [number, number, number, number];
      if (rtl) expect([x0, x1]).toEqual([d.w, 0]); // from the right (the gutter) to the left
      else expect([x0, x1]).toEqual([0, d.w]);
      // the stops are the Spread fade's, measured on this page (trim width, the gutter margin)
      const stops = a.spreadFadeStops(6, (a.printMargins('6x9') as Rec).inside) as [number, number][];
      expect(stops.length).toBe(5);
      expect(g.stops.slice(0, stops.length)).toEqual(stops.map((p) => [p[0], 'rgba(0,0,0,' + p[1] + ')']));
      expect(g.stops[g.stops.length - 1]).toEqual([1, 'rgba(0,0,0,0)']);
    }
  });

  it('bleed on and off: the verso image covers trim + bleed on the outer edges and meets the gutter exactly (Review Focus 1)', async () => {
    for (const bleed of [false, true]) {
      for (const lang of ['en', 'ar']) {
        const rtl = lang === 'ar';
        const b = bleed ? 0.125 : 0;
        const { st, ch } = acrossBook({ bleed, lang });
        const html = await printHtml();
        expect(html.includes('<meta name="beuk-bleed"'), `${bleed} ${lang}`).toBe(bleed);
        const h = halvesIn(sectionOf(html, st, ch));
        const want = c.api.acrossCrop(1600, 1200, { w: 6, h: 9 }, b, rtl);
        for (const [half, rect] of [[h.verso, want.verso], [h.recto, want.recto]] as const) {
          const d = drawnOf(half), pd = picDraw(d)!;
          // the half is the page with its bleed (trim + bleed on the outer edge, top and bottom), drawn whole onto it
          expect(Math.abs(d.w / d.h - (6 + b) / (9 + 2 * b)) * d.h, `${bleed} ${lang}`).toBeLessThanOrEqual(1);
          expect(d.w).toBe(Math.round((6 + b) * Math.max(150, Math.min(300, want.ppi))));
          expect(pd.src).toEqual(rect);
          expect(pd.dst).toEqual({ x: 0, y: 0, w: d.w, h: d.h });
        }
        // the two halves meet at the crop's centre line: no source pixel lost or doubled at the gutter
        const [l, r] = rtl ? [want.recto, want.verso] : [want.verso, want.recto];
        expect(l.x + l.w).toBe(r.x);
        expect(l.w + r.w).toBe(want.crop.w);
        // in the print document itself (the browser's own print, the downloaded file), the recto layer shows its trim
        // part: with bleed, the bigger picture is set so its gutter edge stays on the gutter
        const css = /<style>([\s\S]*?)<\/style>/.exec(html)![1]!;
        const k = /id="ps-(\d+)"/.exec(sectionOf(html, st, ch))![1];
        const rule = '#ps-' + k + ' .bd-layer.bd-page.bd-baked { background-size: 6.125in 9.25in; background-position: ' + (rtl ? '-0.125in' : '0') + ' -0.125in; }';
        expect(css.includes(rule), `${bleed} ${lang}`).toBe(bleed);
      }
    }
  });

  it("the first chapter and a box set's chapters still pair verso + recto (isPairedSpread; break-before: verso)", async () => {
    const { st, ch } = acrossBook();
    const first = (st.sections as Rec[]).filter((s) => a.inBook(s) && s.kind === 'body')[0];
    expect(first).toBe(ch); // the across chapter is the book's first chapter
    expect(a.isPairedSpread(ch)).toBe(true);
    const modes: [string, (s: Rec) => void][] = [
      ['chapters on any page', (s) => (s.printRecto = false)],
      ['chapters on a recto', (s) => (s.printRecto = true)],
      ['large print', (s) => ((s.printLargePrint = true), (s.printPictureBook = false))],
      ['picture book', (s) => ((s.printLargePrint = false), (s.printPictureBook = true))],
      ['bleed', (s) => ((s.printPictureBook = false), (s.printBleed = true))],
    ];
    for (const [name, set] of modes) {
      set(st);
      const html = await printHtml();
      const sec = sectionOf(html, st, ch);
      expect(sec, name).toMatch(/^<section class="print-sec chapter-sec spread-sec" id="ps-\d+" data-start="verso">/);
      expect(html, name).toContain('.print-sec.chapter-sec.spread-sec { page-break-before: left; break-before: verso; }');
      halvesIn(sec);
    }
    // a box set has no print interior of its own: print is the open book (state.sections) — its added volumes,
    // across chapters and all, do not enter the print document
    st.printBleed = false;
    const alone = await printHtml();
    st.boxSetVolumes = [{ id: 'v2', meta: { title: 'Book Two', language: 'en' }, sections: [structuredClone(ch)], images: structuredClone(st.images) }];
    expect(await printHtml()).toBe(alone);
  });

  /* Fix round 1, finding 1: printPlacements (the preflight's images.resolution, the Store-ready check's dpi rows)
     measures an across plate where it prints — across the open spread, (2 x 6 + 2b) x (9 + 2b) in — at its one crop's
     pixels per inch, acrossCrop(...).ppi = crop.w / (2W + 2b):
       3000 x 3000 on 6 x 9: narrower than the spread, so crop.w = 3000: 3000 / 12 = 250 DPI; with bleed 3000 / 12.25 =
       244.897… DPI (the plate as fill would have read min(3000 / 6, 3000 / 9) = 333.3 and passed);
       1408 x 768: crop.w = 1024, 1024 / 12 = 85.33 DPI.
     The chapter's stored backdrop is not printed under across, so it is not measured. */
  it('printPlacements: an across plate is measured across the spread at its crop ppi, and fails the 300 DPI rows; its stored backdrop is not measured', () => {
    const head = (w: number, h: number) =>
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, w >>> 24, (w >>> 16) & 255, (w >>> 8) & 255, w & 255, h >>> 24, (h >>> 16) & 255, (h >>> 8) & 255, h & 255, 8, 2, 0, 0, 0, 0, 0, 0, 0]).toString('base64');
    const { st, ch } = acrossBook();
    (st.images as Rec[]).push(
      { id: 'sq', name: 'Square', mediaType: 'image/png', ext: 'png', data: head(3000, 3000) },
      { id: 'w2', name: 'Myra wide', mediaType: 'image/png', ext: 'png', data: head(1408, 768) },
      { id: 'low', name: 'Small backdrop', mediaType: 'image/png', ext: 'png', data: head(100, 100) },
    );
    Object.assign(ch, { plateId: 'sq', backdropId: 'low', backdropStrength: 'whisper' });
    const mine = () => (a.printPlacements() as Rec[]).filter((p) => p.section === ch);
    // no bleed: 250 DPI over 12 x 9 in, one row only (the 100 x 100 backdrop is stored, not printed, not measured)
    let pl = mine();
    expect(pl.map((p) => p.img.id)).toEqual(['sq']);
    expect(pl[0]!.dpi).toBe(250);
    expect([pl[0]!.placedW, pl[0]!.placedH]).toEqual([12, 9]);
    // the preflight flags it, once, at 250
    const found = (a.auditPrintInterior() as { findings: Rec[] }).findings.filter((f) => f.id === 'images.resolution' && f.jump && f.jump.sectionId === ch.id);
    expect(found.length).toBe(1);
    expect(String(found[0]!.detail)).toContain('250');
    // the Store-ready check (the main closure, on the same state) fails it, once, at 250 DPI, and is not ready
    c.setState(st as never);
    (c.api as Rec).storeUi.server = null;
    const x = (c.api as Rec).storeAudit({ store: 'kdp', binding: 'paperback', ink: 'bw_white' }) as { groups: { interior: Rec[] }; verdict: string };
    const rows = x.groups.interior.filter((r) => String(r.id).indexOf('dpi.') === 0 && r.action && r.action.sectionId === ch.id);
    expect(rows.length).toBe(1);
    expect(rows[0]!.status).toBe('fail');
    expect(String(rows[0]!.evidence)).toContain('250 DPI');
    expect(x.verdict).toBe('notReady');
    // with bleed: 3000 / 12.25 over 12.25 x 9.25 in
    st.printBleed = true;
    pl = mine();
    expect(pl.length).toBe(1);
    expect(pl[0]!.dpi).toBe(3000 / 12.25);
    expect(Math.round(pl[0]!.dpi * 10) / 10).toBe(244.9);
    expect([pl[0]!.placedW, pl[0]!.placedH]).toEqual([12.25, 9.25]);
    st.printBleed = false;
    // 1408 x 768: 85 DPI (1024 / 12)
    ch.plateId = 'w2';
    pl = mine();
    expect(pl.length).toBe(1);
    expect(pl[0]!.dpi).toBe(1024 / 12);
    expect(Math.round(pl[0]!.dpi)).toBe(85);
    // back to fill: measured as before — the plate over one trim, and the stored backdrop again
    ch.plateFit = 'fill';
    pl = mine();
    expect(pl.map((p) => [p.img.id, p.placedW, p.placedH])).toEqual([['w2', 6, 9], ['low', 6, 9]]);
    expect(pl[0]!.dpi).toBe(Math.min(1408 / 6, 768 / 9));
  });

  /* Fix round 1, finding 2: when the halves cannot be baked (here the picture will not decode), the across plate is
     printed whole inside the margins, as "Show the whole picture" prints — never the renderer's cover crop of a fill
     plate — with no layer, the stored backdrop still not drawn, and the failure in the press report. */
  it('a bake that fails prints the plate whole (plate-page plate-whole), never a cover crop; no layer; the stored backdrop still not drawn', async () => {
    const broken = png(1500, 1000);
    UNDECODABLE.add('data:image/png;base64,' + broken);
    try {
      const { st, ch } = acrossBook({ pic: broken });
      const html = await printHtml();
      const sec = sectionOf(html, st, ch);
      expect(sec).toContain('<figure class="plate-page plate-whole"><img src="data:image/png;base64,' + broken.slice(0, 40));
      expect(sec).toContain('alt="A harbour at dusk, wide"');
      expect(sec).not.toContain('plate-across');
      expect(sec).not.toMatch(/<figure class="plate-page"><img/);
      expect(sec).not.toContain('class="bd-layer');
      expect(sec).not.toContain(OTHER.slice(0, 200));
      // the whole plate is fitted, not cropped, even though this book has no whole plate of its own
      const k = /id="ps-(\d+)"/.exec(sec)![1];
      expect(html).toContain('#ps-' + k + ' .plate-page.plate-whole img { object-fit: contain; object-position: center center; }');
      // it still opens on a verso facing its opening
      expect(sec).toMatch(/^<section class="print-sec chapter-sec spread-sec" id="ps-\d+" data-start="verso">/);
      // the failure is reported, not hidden
      const rep = a.printPressReport() as { errors: string[]; seeThroughLeft: number };
      expect(rep.errors).toContain('the picture did not decode');
      expect(rep.seeThroughLeft).toBeGreaterThanOrEqual(1);
      await expect(a.printAcrossHalves(ch)).rejects.toThrow('the picture did not decode');
    } finally {
      UNDECODABLE.clear();
    }
  });
});
