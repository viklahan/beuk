/* The blog desk's PDF (tools/blogeditor.spec 6, slice 3): Chromium, through PLAYWRIGHT_CORE (CHROMIUM for the
   executable), prints the preview page on A4 or US Letter, with the desk's own print stylesheet: pictures on or off,
   the sources as the full list or one line, the "How this was made" line on or off, page numbers through Chromium's
   footer. What the options make is tested without a browser; the printing itself needs playwright-core, as
   tools/page-selfchecks/run.mjs does, and is skipped, saying why, without it. */
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { startDesk } from '../tools/blog/desk/desk.js';
import { pdfArgs, pdfOptions, playwright, prepare, printCss, type PdfOptions } from '../tools/blog/desk/pdf.js';
import { importToDraft } from '../tools/blog/desk/store.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const FONTS = '2026-12-06-the-most-overused-book-fonts';
const SLUG = 'the-most-overused-book-fonts';
const pw = await playwright();
const skip = pw ? false : 'needs playwright-core: set PLAYWRIGHT_CORE to its package folder (as for tools/page-selfchecks/run.mjs)';
const ALL: PdfOptions = { paper: 'a4', pictures: true, sources: 'full', made: true, numbers: true };
const NONE: PdfOptions = { paper: 'letter', pictures: false, sources: 'line', made: false, numbers: false };

test('blog desk PDF: the options as the form sends them; a box left unticked is off', () => {
  const f = (pairs: [string, string][]) => pdfOptions(new URLSearchParams(pairs));
  assert.deepEqual(f([['paper', 'a4'], ['pictures', 'on'], ['sources', 'full'], ['made', 'on'], ['numbers', 'on']]), ALL);
  assert.deepEqual(f([['paper', 'letter'], ['sources', 'line']]), NONE);
  assert.deepEqual(f([['paper', 'A5'], ['sources', 'some']]), { ...NONE, paper: 'a4', sources: 'full' }, 'what the form does not offer is its first choice');
});

test('blog desk PDF: the desk\'s print stylesheet: the article without the site around it, and each option', () => {
  const all = printCss(ALL);
  assert.match(all, /\.topbar,\.crumbs,\.post-more,footer\{display:none !important\}/);
  assert.ok(!all.includes('.post-pic'), 'pictures stay');
  assert.ok(!all.includes('.post-made'), 'the made line stays');
  const none = printCss(NONE);
  assert.match(none, /\.post-pic,figure\.pic\{display:none !important\}/);
  assert.match(none, /\.post-made\{display:none !important\}/);
});

test('blog desk PDF: the paper, and page numbers in Chromium\'s footer only when asked', () => {
  const a = pdfArgs(ALL);
  assert.equal(a.format, 'A4');
  assert.equal(a.printBackground, true);
  assert.equal(a.displayHeaderFooter, true);
  assert.match(a.footerTemplate!, /<span class="pageNumber"><\/span>/);
  assert.match(a.footerTemplate!, /<span class="totalPages"><\/span>/);
  const b = pdfArgs(NONE);
  assert.equal(b.format, 'Letter');
  assert.equal(b.displayHeaderFooter, false);
});

/** A desk on a copy of the fonts article, with a draft of it. */
async function bench() {
  const root = mkdtempSync(path.join(tmpdir(), 'blog-desk-pdf-'));
  cpSync(path.join(ROOT, 'content', 'blog', 'en', FONTS), path.join(root, FONTS), { recursive: true });
  importToDraft(root, SLUG);
  const desk = await startDesk({ root, port: 0 });
  return {
    desk,
    done: async () => {
      await desk.close();
      rmSync(root, { recursive: true, force: true });
    },
  };
}

test('blog desk PDF: the page made ready to print: every picture loaded (they load lazily on screen), the sources open or shut, what is off hidden', { skip }, async () => {
  const b = await bench();
  const browser = await pw.chromium.launch({ headless: true, ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}) });
  try {
    const seen = async (o: PdfOptions) => {
      const ctx = await browser.newContext({ bypassCSP: true });
      const page = await ctx.newPage();
      await page.goto(`${b.desk.base}/draft/${SLUG}`);
      await prepare(page, o);
      // no named function inside: tsx would wrap it in a helper the page does not have (__name)
      const s = await page.evaluate(() => {
        const [picturesShown, made, bars] = ['figure.pic, .post-pic', '.post-made', '.topbar, .crumbs, .post-more, footer']
          .map((sel) => Array.from(document.querySelectorAll(sel)).filter((e) => getComputedStyle(e).display !== 'none').length);
        return {
          pictures: document.querySelectorAll('figure.pic, .post-pic').length,
          picturesShown,
          loaded: Array.from(document.images).filter((i) => i.complete && i.naturalWidth > 0).length,
          images: document.images.length,
          open: (document.querySelector('details.src-all') as HTMLDetailsElement).open,
          made,
          bars,
        };
      });
      await ctx.close();
      return s;
    };
    const all = await seen(ALL);
    assert.ok(all.pictures >= 2, 'the article has its lead picture and inline ones');
    assert.equal(all.picturesShown, all.pictures);
    assert.equal(all.loaded, all.images, 'every picture loaded before printing');
    assert.equal(all.open, true, 'the full list of sources');
    assert.equal(all.made, 1);
    assert.equal(all.bars, 0, 'the article, not the site around it');
    const none = await seen(NONE);
    assert.equal(none.picturesShown, 0);
    assert.equal(none.open, false, 'the sources as one line');
    assert.equal(none.made, 0);
  } finally {
    await browser.close();
    await b.done();
  }
});

test('blog desk PDF: the preview offers it; the desk prints the draft on A4 or US Letter, fewer pages without pictures, and keeps nothing', { skip }, async () => {
  const b = await bench();
  try {
    const preview = await (await fetch(`${b.desk.base}/preview/draft/${SLUG}`)).text();
    assert.match(preview, /<form method="post" action="\/pdf\/draft\/the-most-overused-book-fonts" target="_blank">/);
    const token = /name="token" value="([0-9a-f]+)"/.exec(preview)![1];
    for (const [name, words] of [['paper', 'A4'], ['paper', 'US Letter'], ['sources', 'The full list'], ['sources', 'One line']]) {
      assert.match(preview, new RegExp(`<select name="${name}">[^]*?>${words}</option>`), words);
    }
    for (const box of ['pictures', 'made', 'numbers']) assert.match(preview, new RegExp(`<input type="checkbox" name="${box}" checked />`), box);
    assert.match(await (await fetch(`${b.desk.base}/preview/post/${SLUG}`)).text(), /action="\/pdf\/blog\/the-most-overused-book-fonts"/);

    const print = async (fields: [string, string][], at = `/pdf/draft/${SLUG}`) => {
      const r = await fetch(`${b.desk.base}${at}`, {
        method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: b.desk.base }, body: new URLSearchParams(fields).toString(),
      });
      return { status: r.status, type: r.headers.get('content-type'), name: r.headers.get('content-disposition'), bytes: Buffer.from(await r.arrayBuffer()) };
    };
    const pages = (pdf: Buffer) => pdf.toString('latin1').match(/\/Type\s*\/Page(?!s)/g)?.length ?? 0;
    const size = (pdf: Buffer) => /\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)\s*\]/.exec(pdf.toString('latin1'))!.slice(1).map(Number);
    /** the paper, in points, within Chromium's rounding (its A4 comes out 595.92 x 842.88 against ISO's 595.28 x 841.89) */
    const paper = (pdf: Buffer, w: number, h: number, what: string) => {
      const [pw2, ph] = size(pdf);
      assert.ok(Math.abs(pw2 - w) <= 2 && Math.abs(ph - h) <= 2, `${what}: ${pw2} x ${ph} points`);
    };

    assert.equal((await print([['paper', 'a4'], ['token', 'f00']])).status, 403);
    assert.equal((await print([['paper', 'a4'], ['token', token]], '/pdf/draft/no-such-article')).status, 404);

    const a4 = await print([['paper', 'a4'], ['pictures', 'on'], ['sources', 'full'], ['made', 'on'], ['numbers', 'on'], ['token', token]]);
    assert.equal(a4.status, 200);
    assert.equal(a4.type, 'application/pdf');
    assert.equal(a4.name, 'inline; filename="the-most-overused-book-fonts-a4.pdf"');
    assert.equal(a4.bytes.subarray(0, 5).toString('latin1'), '%PDF-');
    paper(a4.bytes, 595.28, 841.89, 'A4');
    const letter = await print([['paper', 'letter'], ['pictures', 'on'], ['sources', 'full'], ['made', 'on'], ['numbers', 'on'], ['token', token]]);
    paper(letter.bytes, 612, 792, 'US Letter');
    const bare = await print([['paper', 'a4'], ['sources', 'line'], ['token', token]]);
    assert.ok(pages(bare.bytes) < pages(a4.bytes), `without pictures and the full sources: ${pages(bare.bytes)} pages, with them ${pages(a4.bytes)}`);
    // the published article prints too
    assert.equal((await print([['paper', 'a4'], ['token', token]], `/pdf/blog/${SLUG}`)).status, 200);
  } finally {
    await b.done();
  }
});
