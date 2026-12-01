#!/usr/bin/env node
/* Beuk 2.0 studio — Store-ready? for eBooks, Amazon KDP (store publishing checks, slice 1, BEUK:ebookcheck), seen in the
   built studio: the KDP eBook verdict in its three writer-facing states, at desktop and phone width, in Paper (light)
   and Candlelight (dark), and the look facts that go with them. Against the production build (client/next/, `npm run
   build` first), served as e2e/book.mjs serves it (e2e/serve.mjs).

     CHROMIUM=<chrome>  PLAYWRIGHT_CORE=<playwright-core dir>  SHOTS=<dir>  node e2e/ebook-check-shots.mjs

   The books are the committed gallery books (tests/fixtures/books/real) with their 1 × 1 placeholder pictures swapped
   for Beuk's own sample pictures (client/assets/sample: 1050 × 1324 and a 1000 × 1600 cover), so picture sizes are real:
   - Salt Road (no Contents section): "Check in Kindle Previewer"; after the writer's tick, "Ready".
   - The Lantern Coast (a Contents section): "Check before upload" — Beuk's Contents page lists its entries as text, not
     links, and KPG 5.1 says they must be links.
   Also: the Arabic interface (right to left). Exit 1 when a fact fails (each printed). */
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { startServer } from './serve.mjs';

const STUDIO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = path.resolve(STUDIO, '..');
const OUT = path.resolve(process.env.SHOTS || mkdtempSync(path.join(os.tmpdir(), 'beuk-ebook-check-')));
mkdirSync(OUT, { recursive: true });
const pw = await import(process.env.PLAYWRIGHT_CORE ? pathToFileURL(path.join(process.env.PLAYWRIGHT_CORE, 'index.mjs')).href : 'playwright-core');
const chromium = pw.chromium || pw.default.chromium;

const facts = [];
const check = (ok, what) => {
  facts.push({ ok: !!ok, what });
  console.log((ok ? 'ok   ' : 'FAIL ') + what);
};
const errors = [];
const missing = new Set();

const SAMPLE = path.join(REPO, 'client', 'assets', 'sample');
const pic = readFileSync(path.join(SAMPLE, 'sample-img-chart.jpg')).toString('base64');
const cover = readFileSync(path.join(SAMPLE, 'sample-cover.jpg')).toString('base64');
const files = mkdtempSync(path.join(os.tmpdir(), 'beuk-ebook-check-books-'));
function bookFile(name) {
  const b = JSON.parse(readFileSync(path.join(REPO, 'tests', 'fixtures', 'books', 'real', name + '.json'), 'utf8'));
  for (const im of b.book.images || []) Object.assign(im, { data: pic, mediaType: 'image/jpeg', ext: 'jpg' });
  b.book.cover = { data: cover, mediaType: 'image/jpeg', ext: 'jpg', name: 'cover.jpg' };
  const f = path.join(files, name + '.beuk-backup.json');
  writeFileSync(f, JSON.stringify(b));
  return f;
}
const SALT = bookFile('salt-road-standalone');
const LANTERN = bookFile('lantern-coast-book-one');

const srv = await startServer({ repo: REPO });
const browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}) });

async function studio({ width = 1440, height = 960, theme = 'paper', lang = null, file }) {
  const ctx = await browser.newContext({ viewport: { width, height }, serviceWorkers: 'block' });
  await ctx.addInitScript(([t, l]) => {
    try {
      localStorage.setItem('beuk.tour.v1', 'done');
      localStorage.setItem('beuk.theme.v1', t);
      if (l) localStorage.setItem('beuk.uiLang.v1', l);
    } catch {
      /* no storage */
    }
  }, [theme, lang]);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e && e.stack ? e.stack : e)));
  // a resource the static server has not (a 404) is noted, by its address, but is not a page error
  page.on('response', (r) => {
    if (r.status() >= 400) missing.add(r.status() + ' ' + r.url().replace(srv.origin, ''));
  });
  await page.goto(srv.origin + '/studio/');
  await page.waitForSelector('#topbar');
  await page.waitForSelector('#btnOpenBackup', { state: 'attached', timeout: 30_000 });
  await page.setInputFiles('#btnOpenBackup + input', file);
  await page.waitForSelector('#btnOpenBackup', { state: 'detached', timeout: 60_000 });
  await page.waitForFunction(() => document.getElementById('btnExport')?.getAttribute('aria-disabled') === null, null, { timeout: 60_000 });
  return { ctx, page };
}
/** Export → Store-ready? → eBook: the KDP card drawn. */
async function openEbook(page) {
  await page.click('#btnExport');
  await page.waitForFunction(() => document.getElementById('modalExport')?.classList.contains('open'), null, { timeout: 30_000 });
  await page.click('#btnStoreReady');
  await page.waitForFunction(() => document.getElementById('modalStore')?.classList.contains('open'), null, { timeout: 30_000 });
  await page.click('#storeModeEbook');
  try {
    await page.waitForSelector('#storeReport [data-ebook-store="kdp"] #storeVerdictEbook-kdp', { state: 'attached', timeout: 60_000 });
  } catch (e) {
    // what the dialog shows instead, and why: the page's errors, the mode, the report's first words
    const seen = await page.evaluate(() => ({
      pressed: document.getElementById('storeModeEbook')?.getAttribute('aria-pressed'),
      ebookClass: document.getElementById('modalStore')?.classList.contains('st-ebook'),
      report: (document.getElementById('storeReport')?.innerHTML || '').slice(0, 600),
    }));
    console.log('FAIL the eBook card did not appear: ' + JSON.stringify(seen) + ' errors: ' + errors.join(' | '));
    await page.screenshot({ path: path.join(OUT, 'debug-ebook-card-missing.png') });
    throw e;
  }
}
const verdict = (page) => page.$eval('#storeVerdictEbook-kdp', (v) => ({ v: v.getAttribute('data-verdict'), text: v.querySelector('b').textContent }));
/** The card's look facts: each line drawn has its severity word and a source link; nothing wider than the window. */
const look = (page) => page.evaluate(() => {
  const rows = [...document.querySelectorAll('#storeReport .st-row[data-st-id]')];
  const se = document.scrollingElement;
  const wide = [...document.querySelectorAll('.modal-back.open .modal, .modal-back.open .modal *')].filter((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && (r.right > window.innerWidth + 1 || r.left < -1) && getComputedStyle(el).position !== 'fixed';
  }).map((el) => el.id || el.className).slice(0, 5);
  return {
    rows: rows.length,
    unmarked: rows.filter((r) => !r.querySelector('.st-sev') || !r.querySelector('a.st-src[href^="https://"]')).map((r) => r.getAttribute('data-st-id')),
    controlsHidden: getComputedStyle(document.getElementById('storeControls')).display === 'none',
    page: se.scrollWidth <= window.innerWidth,
    wide,
    dir: getComputedStyle(document.getElementById('storeReport')).direction,
  };
});
const shot = async (page, name) => {
  const file = path.join(OUT, name);
  // the verdict in view (the dialog scrolled to its top) and the toasts gone
  await page.evaluate(() => {
    const m = document.querySelector('#modalStore .modal');
    if (m) m.scrollTop = 0;
    document.querySelector('#modalStore')?.scrollTo?.(0, 0);
  });
  await page.waitForTimeout(3800);
  await page.locator('#modalStore .modal').screenshot({ path: file });
  console.log('shot ' + file);
};

try {
  for (const theme of ['paper', 'candlelight'])
    for (const [w, h, tag] of [[1440, 960, 'desktop'], [390, 844, '390']]) {
      const where = `${theme}, ${tag}`;
      /* Salt Road: Check in Kindle Previewer, then Ready */
      {
        const { ctx, page } = await studio({ width: w, height: h, theme, file: SALT });
        await openEbook(page);
        let v = await verdict(page);
        const f = await look(page);
        check(v.v === 'checkKp' && /Check in Kindle Previewer/.test(v.text), `${where}: Salt Road reads "Check in Kindle Previewer" before the tick (${v.v}: ${v.text})`);
        check(f.rows > 0 && f.unmarked.length === 0, `${where}: each of ${f.rows} lines drawn carries its severity word and an https source link (${f.unmarked.join(', ') || 'all'})`);
        check(f.controlsHidden, `${where}: the print controls are hidden in eBook mode`);
        check(f.page && f.wide.length === 0, `${where}: no horizontal overflow (${f.wide.join(', ') || 'none wider'})`);
        await shot(page, `${theme}-${tag}-1-check-in-kindle-previewer.png`);
        await page.click('#storeReport [data-st-id="previewer"] [data-st-act]');
        await page.waitForFunction(() => document.getElementById('storeVerdictEbook-kdp')?.getAttribute('data-verdict') === 'ready', null, { timeout: 30_000 });
        v = await verdict(page);
        check(v.v === 'ready' && /Ready for Amazon KDP/.test(v.text), `${where}: after the Kindle Previewer tick, Salt Road reads Ready (${v.text})`);
        await shot(page, `${theme}-${tag}-2-ready.png`);
        await ctx.close();
      }
      /* The Lantern Coast: Check before upload (its Contents page's entries are not links) */
      {
        const { ctx, page } = await studio({ width: w, height: h, theme, file: LANTERN });
        await openEbook(page);
        const v = await verdict(page);
        const toc = await page.$eval('#storeReport [data-st-id="tocEntries"]', (r) => r.getAttribute('data-st-status') + '/' + r.getAttribute('data-st-sev'));
        check(v.v === 'checkBefore' && /Check before upload/.test(v.text) && toc === 'fail/ns', `${where}: The Lantern Coast reads "Check before upload", its Contents entries line failed and "not stated by the store" (${v.v}; ${toc})`);
        const f = await look(page);
        check(f.page && f.wide.length === 0, `${where}: no horizontal overflow (${f.wide.join(', ') || 'none wider'})`);
        await shot(page, `${theme}-${tag}-3-check-before-upload.png`);
        await ctx.close();
      }
    }
  /* the Arabic interface: right to left */
  {
    const { ctx, page } = await studio({ lang: 'ar', file: LANTERN });
    await openEbook(page);
    const f = await look(page);
    check(f.dir === 'rtl', `Arabic interface: the report runs right to left (${f.dir})`);
    check(f.page && f.wide.length === 0, `Arabic interface: no horizontal overflow (${f.wide.join(', ') || 'none wider'})`);
    await shot(page, 'paper-desktop-4-arabic-rtl.png');
    await ctx.close();
  }
} finally {
  await browser.close();
  await srv.stop().catch(() => undefined);
}
check(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
if (missing.size) console.log('note: responses of 400 and over (not page errors): ' + Array.from(missing).slice(0, 10).join(', '));
console.log(`shots in ${OUT}; ${facts.filter((f) => f.ok).length} of ${facts.length} facts hold`);
process.exit(facts.every((f) => f.ok) ? 0 : 1);
