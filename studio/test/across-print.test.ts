import 'fake-indexeddb/auto';
import { createHash } from 'node:crypto';
import { stripTocNumbers } from './toc-numbers-strip';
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
       byte-identical to main's.
       All 32 re-recorded again (ACROSS_RECORD) on fix/epub-toc-links (af0e490e), which adds one book-CSS line,
       ".toc-link { color: inherit; text-decoration: none; }" (BEUK:toclinks; print sets its contents as text, no link).
       Proved to be that line only: a copy of this test that hashed each print HTML after removing that one line (with
       its newline) matched every value recorded before, 32/32; the line was found exactly once in each document, and no
       "toc-link" was left after removing it.
       All 32 re-recorded again on feat/viewer-matches-kindle (PR #121), which removes one book-CSS line, the drop cap's
       "@supports (initial-letter: D) { .dropcap { float: none; padding: 0; initial-letter: D; -webkit-initial-letter: D; } }"
       (BEUK:dropcapfloat). Proved to be that line only: a copy of this test that hashed each print HTML after putting that
       line back (right after each ".dropcap { float: left; … }" line, D read off that line's font-size) matched every value
       recorded before, 32/32. The new values are the ones CI printed for this branch.
       All 32 re-recorded again on fix/dropcap-round (V 2026-12-02), where a 3-line drop cap's size is rounded:
       "font-size: 2.76em", not "2.7600000000000002em". Proved to be that value only: a copy of this test that put
       2.7600000000000002em back in each print HTML before hashing matched every value recorded before, 32/32. */
    /* All 32 re-recorded (ACROSS_RECORD) on feat/sup-sub-strike-show (BEUK:supsubs, V 2026-12-09), which adds two
       book-CSS lines, "sup.wmark, sub.wmark { font-size: 0.72em; line-height: 0; }" and "s { text-decoration:
       line-through; }". Proved to be those lines only: with them taken out of src/book/css/bookCss.ts on the branch's
       final code, this test passed against the previous 32 values. */
    /* 16 of the 32 re-recorded (the books that carry an accent) on fix/accent-contrast (2026-12-12), which adds the derived
       shade of the three small accent lines (.chapter-number, .part-kicker, .vol-kicker): one book-CSS line each and the
       print tint colour of those lines. Proved to be that rule only: with it taken out (the added lines removed and the
       three small lines' print tint colour neutralised) this branch hashed to the same 32 values main's code gave, 32/32. */
    /* All 32 re-recorded (ACROSS_RECORD) on fix/dropcap-height (BEUK:dropcapheight, V 2026-12-01: "yes fix the drop cap
       height"), which sizes the drop cap to span its setting's lines: the one ".dropcap { float: … }" line changes (and
       floats right in a right-to-left book), and a Large Print document gains one ".dropcap { font-size: …; … }" line.
       Proved to be that rule only: with it neutralised (the rule written as main writes it, the Large Print line off)
       this branch hashed to the same 32 values main's code gave, 32/32, as did every other stylesheet recording. */
    /* All 32 re-recorded (ACROSS_RECORD) on fine typesetting (BEUK:typeset, V 2026-12-24: on for every book), which adds
       one line to the head, '<meta name="beuk-typeset" content="{}"/>': the renderer sets the pages when it reads it.
       Proved to be that line only: a copy of this test that hashed each print HTML after removing that one line (found
       exactly once in each document) matched every value recorded before, 32/32. */
    /* All 32 re-recorded on 2026-12-26 with titles and heads no longer hyphenated (BEUK:wholetitles), which adds one
       book-CSS line, the last: ".chapter-title, … .inhead { hyphens: manual; … }". Proved to be that line only: a copy of
       this test that hashed each print HTML after removing that one line (found exactly once in each document) matched
       every value recorded before, 32/32. */
    const SNAP: Record<string, string> = {
      'real/bookbinders-letter fill en': '0d8a1d8ed2f3bfe60b470689f232bc99bef6b9918f9d6922483a3b0579e9293d',
      'real/bookbinders-letter fill ar': '787413b12e2373c3dfced5f5849935ce79f91e7e42dbad30c54bca058999ae49',
      'real/bookbinders-letter fill bleed en': '9cbe72921bfdc8aefb4e847291c13a81ab651c4b135db6164f5ef2c83f3e63ed',
      'real/bookbinders-letter fill bleed ar': '331659e621e703ac3aa0acdce24e58e9569b2c2a42be028b9c65fe2c9c0c25fc',
      'real/bookbinders-letter whole en': '5e76dc080a31ffef31a2cda76dfe802c0fa0979a53715bbd143f044654d78efb',
      'real/bookbinders-letter whole ar': 'f6785b22e1d34c6e3a57777c79dfabcb1654a3612873724215e43ed53471384e',
      'real/bookbinders-letter whole bleed en': 'd036a35e32e452e8b91a809ae9d2da1d78fc6cd2d2135b8683dea12efe30306e',
      'real/bookbinders-letter whole bleed ar': 'eeef5699daa10d43bca9613a50d5454784251b40041768c0c970120ed0ddb184',
      'real/lantern-coast-print fill en': '9b4eab5e0c5313286ff4f8299ecffb2f63bd2d2cc1126ef28bca181f61bd30f0',
      'real/lantern-coast-print fill ar': '5f2aa9a144b08794f0d2169fd4777f6320e12adf3cf20d78eeae4ef7616ce65f',
      'real/lantern-coast-print fill bleed en': '116f5516e1d0a3822f4d256bf76e12e4efd28c75b89990c9e11b399f45580c10',
      'real/lantern-coast-print fill bleed ar': 'c992cd482181084f70a9f3c6c78ff572f6616eb1586e921474fc78c5f4c2e24b',
      'real/lantern-coast-print whole en': 'eb68e0a84427738506ee517e062a843fc39fbe91c8926d4bbe161112e1e3522b',
      'real/lantern-coast-print whole ar': 'f90e51e10d0a7d2d19af859399277ceffc9263c678b3ad3e8544a56aa922f4de',
      'real/lantern-coast-print whole bleed en': '73fb990e454466605a044d7ae3a0eb6b0f093395507a5ce1b2774d63cce4106c',
      'real/lantern-coast-print whole bleed ar': '98e4d3e6799e5b3988891c954bb59bd62ff18463b23ae0d623bdf3a8d759fbc1',
      'real/lunas-beach-standalone fill en': '631e1e0d5b67ae772d68cf7bff701706f00d04b29eb1209a522fba730dc9e79b',
      'real/lunas-beach-standalone fill ar': 'a985e1cb5fe51385ac3c5653a6fced45a4c18e7dc3a51d0a43dc703a24999e6c',
      'real/lunas-beach-standalone fill bleed en': 'c26b787f306a8ff7ea14d5f191a905ba52de7936e105f7073a0e4bca5a1cbe80',
      'real/lunas-beach-standalone fill bleed ar': 'e28fe4bb8ef839aeb543750f1bd1de0e7e326a7be76ce7870e6c49caa1d15f82',
      'real/lunas-beach-standalone whole en': '62e2bb16740b9d3d5a555d6a5cda5b4534177dae6d48a9941ab6a808c99bf91a',
      'real/lunas-beach-standalone whole ar': 'ab4c8c1a414dc8fac9d280fbc5bc49e026b31a84c9e2564a88bc5755d29740fb',
      'real/lunas-beach-standalone whole bleed en': '9907296cae006cf6dd8f8a4e1a06e8e59ad18a0db76af4e56d4035aea4b53749',
      'real/lunas-beach-standalone whole bleed ar': '384195e80b16065d1fce6d8c6ba5405e00bd4bd65276f32b5e919f11ccb1ef10',
      'real/salt-road-book-one fill en': '93ef404498062280b7b853732de3e6c69f27e19b1481549e95dcc04facf15221',
      'real/salt-road-book-one fill ar': 'df4379b0a1978377deb4c37dacb3755477481452494412c1787c568d58ecebb4',
      'real/salt-road-book-one fill bleed en': '1ccecebef2fd2cdd84c6863ccd9b63c548b34763ccf4225307b155f49c2e9f2f',
      'real/salt-road-book-one fill bleed ar': '27ec9ace8aa7fe3ad6ee7f5fa0600d071c938dad8e6a07bf749994086c7f7cc0',
      'real/salt-road-book-one whole en': 'de2513a924d57b7ccd047a675d0de6aae1837b5d5aeca3eaae94d0a10eea1497',
      'real/salt-road-book-one whole ar': '7700d9c5e436b4fe0f7a8b76dbe403539cf96da96f81327a38854fc91a7e3ae9',
      'real/salt-road-book-one whole bleed en': '9de1a2ad7ea0b24bb35be2461fc3c6cecb1f1d17ff8673eabd02a88cff04f285',
      'real/salt-road-book-one whole bleed ar': '60a235d6f3f239134ec57885a863dd18fad560831142700d57d4b5d8e0d5e231',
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
            got[`${f.name} ${fit}${bleed ? ' bleed' : ''} ${lang}`] = createHash('sha256').update(stripTocNumbers(html)).digest('hex');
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
