#!/usr/bin/env node
/* Beuk 2.0 studio — your own trim size and the page rulers (BEUK:customtrim, 2026-11-30), seen in the built studio:
   screenshots, and the look facts that go with them (no horizontal overflow at 390 px, the rulers' handles where the
   margins are). Against the production build (client/next/, `npm run build` first), served as e2e/book.mjs serves it
   (e2e/serve.mjs: the Caddyfile's real headers).

     CHROMIUM=<chrome>  PLAYWRIGHT_CORE=<playwright-core dir>  SHOTS=<dir>  node e2e/custom-trim-shots.mjs

   Shots: the custom trim entry and the store check's verdict on it (IngramSpark, KDP); the Print Interior View's
   rulers before and after a drag; a right-to-left book's rulers; Candlelight; the Arabic interface; phone width.
   Exit 1 when a fact fails (each printed). */
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { startServer } from './serve.mjs';

const STUDIO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = path.resolve(STUDIO, '..');
const OUT = path.resolve(process.env.SHOTS || mkdtempSync(path.join(os.tmpdir(), 'beuk-custom-trim-')));
mkdirSync(OUT, { recursive: true });
const pw = await import(process.env.PLAYWRIGHT_CORE ? pathToFileURL(path.join(process.env.PLAYWRIGHT_CORE, 'index.mjs')).href : 'playwright-core');
const chromium = pw.chromium || pw.default.chromium;

const facts = [];
const check = (ok, what) => {
  facts.push({ ok: !!ok, what });
  console.log((ok ? 'ok   ' : 'FAIL ') + what);
};
const errors = [];

/* the books: The Lantern Coast, and the same book set right to left (Arabic words, language "ar") */
const lantern = JSON.parse(readFileSync(path.join(REPO, 'tests', 'fixtures', 'books', 'real', 'lantern-coast-book-one.json'), 'utf8'));
const files = mkdtempSync(path.join(os.tmpdir(), 'beuk-custom-trim-books-'));
const lanternFile = path.join(files, 'lantern.beuk-backup.json');
writeFileSync(lanternFile, JSON.stringify(lantern));
const ar = structuredClone(lantern);
ar.book.meta.language = 'ar';
ar.book.meta.title = 'ساحل الفوانيس';
ar.book.meta.author = 'أبريل كاروك';
const AR_PARA = 'جاء المدّ فوق السهول الطينية وارتفعت النوارس دفعةً واحدة، تصيح فوق المرفأ بينما أطلقت العبّارة صفّارتها مرتين نحو الشاطئ البعيد، وأُضيئت المصابيح على الرصيف واحدًا تلو الآخر في الغسق الأزرق.';
for (const s of ar.book.sections) if (s.kind === 'body' && typeof s.content === 'string' && s.content.trim()) s.content = Array.from({ length: 14 }, () => AR_PARA).join('\n\n');
const arFile = path.join(files, 'lantern-ar.beuk-backup.json');
writeFileSync(arFile, JSON.stringify(ar));

const srv = await startServer({ repo: REPO });
const origin = srv.origin;
const browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}) });

async function studio({ width = 1440, height = 960, theme = 'paper', lang = null, file = lanternFile } = {}) {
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
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(origin + '/studio/');
  await page.waitForSelector('#topbar');
  await page.waitForSelector('#btnOpenBackup', { state: 'attached', timeout: 30_000 });
  await page.setInputFiles('#btnOpenBackup + input', file);
  await page.waitForSelector('#btnOpenBackup', { state: 'detached', timeout: 60_000 });
  await page.waitForFunction(() => document.getElementById('btnExport')?.getAttribute('aria-disabled') === null, null, { timeout: 60_000 });
  return { ctx, page };
}
async function openPrint(page) {
  await page.click('#btnExport');
  await page.waitForFunction(() => document.getElementById('modalExport')?.classList.contains('open') && document.querySelectorAll('#trimGrid [data-trim]').length >= 24, null, { timeout: 30_000 });
  const head = page.locator('#modalExport [data-exg="print"] .exg-head');
  if ((await head.count()) && (await head.getAttribute('aria-expanded')) === 'false') await head.click();
  await page.locator('#trimCustom').scrollIntoViewIfNeeded();
}
async function useSize(page, w, h, unit) {
  await page.fill('#trimCustomW', w);
  await page.fill('#trimCustomH', h);
  await page.selectOption('#trimCustomUnit', unit);
  await page.click('#btnTrimCustom');
}
const noOverflow = (page) => page.evaluate(() => {
  const se = document.scrollingElement;
  const wide = [...document.querySelectorAll('.modal-back.open .modal, .modal-back.open .modal *')].filter((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && (r.right > window.innerWidth + 1 || r.left < -1) && getComputedStyle(el).position !== 'fixed' && !el.closest('.piv-stage');
  }).map((el) => el.id || el.className).slice(0, 5);
  return { page: se.scrollWidth <= window.innerWidth, wide };
});
async function openSpreads(page) {
  await page.click('#btnOpenSpreads');
  await page.waitForFunction(() => document.getElementById('modalPrintView')?.classList.contains('open') && document.querySelectorAll('#pivBox .piv-rhandle').length === 4, null, { timeout: 60_000 });
  await page.click('#btnPivNext');
  await page.click('#btnPivNext');
  await page.waitForTimeout(300);
}
const shot = async (page, name, el) => {
  const file = path.join(OUT, name);
  if (el) await page.locator(el).screenshot({ path: file });
  else await page.screenshot({ path: file });
  console.log('shot ' + file);
};
/** The inside handle: its value and its name. */
const insideAt = (page) => page.evaluate(() => {
  const h = document.querySelector('#pivBox .piv-rhandle[data-margin="inside"]');
  return { label: h.getAttribute('aria-label'), now: Number(h.getAttribute('aria-valuenow')) };
});

try {
  /* 1. the entry, Paper, desktop */
  {
    const { ctx, page } = await studio();
    await openPrint(page);
    await useSize(page, '150', '220', 'mm');
    await page.waitForFunction(() => document.querySelector('#trimGrid .trim-btn.active')?.getAttribute('data-trim') === 'custom-150x220mm');
    check((await page.textContent('#trimCustomMsg')).includes('150 × 220 mm (5.906 × 8.661 in)'), 'the entry says the book\'s trim is now 150 × 220 mm (5.906 × 8.661 in)');
    await page.locator('#trimGrid').scrollIntoViewIfNeeded();
    await shot(page, '01-custom-trim-entry.png', '#trimCustom >> xpath=ancestor::div[contains(@class,"fmt-sec")]');
    // a size that cannot be a page
    await useSize(page, '1000', '220', 'mm');
    check((await page.textContent('#trimCustomMsg')).includes('50.8 mm') && (await page.$eval('#trimCustomMsg', (m) => m.classList.contains('bad'))), 'a 1000 mm side is refused with the bounds in mm');
    await shot(page, '02-custom-trim-refused.png', '#trimCustom');
    await useSize(page, '150', '220', 'mm');
    // the store check: inside IngramSpark's custom range for white paper, and KDP paperback's own (G201834180): both pass
    // the store check's verdict on it
    await page.click('#btnStoreReady');
    await page.waitForFunction(() => document.getElementById('modalStore')?.classList.contains('open') && document.querySelectorAll('#storeReport .st-row').length > 3, null, { timeout: 30_000 });
    for (const [store, name] of [['ingramspark', '03-store-verdict-ingramspark.png'], ['kdp', '04-store-verdict-kdp.png']]) {
      await page.selectOption('#storeSel', store);
      await page.waitForTimeout(400);
      const row = page.locator('#storeReport [data-st-id="trim"]').first();
      const txt = (await row.count()) ? await row.textContent() : '';
      const status = (await row.count()) ? await row.getAttribute('data-st-status') : null;
      check(status === 'pass' && txt.includes('150 × 220 mm'), `the store check (${store}) passes 150 × 220 mm in its trim row (${status}): ${txt.replace(/\s+/g, ' ').slice(0, 160)}`);
      await shot(page, name, '#modalStore .modal');
    }
    await ctx.close();
  }
  /* 2. the rulers, before and after a drag (Paper, desktop) */
  {
    const { ctx, page } = await studio();
    await openPrint(page);
    await page.selectOption('#selMarginMode', 'custom');
    await openSpreads(page);
    const before = await insideAt(page);
    await shot(page, '05-rulers-before.png', '#pivModalBox');
    const h = page.locator('#pivBox .piv-rhandle[data-margin="inside"]');
    const b = await h.boundingBox();
    const pageBox = await page.evaluate(() => {
      const ref = [...document.querySelectorAll('#pivSpread .piv-page')].find((p) => Number(p.getAttribute('data-page')) % 2 === 1);
      const r = ref.getBoundingClientRect();
      return { left: r.left, width: r.width };
    });
    const ppi = pageBox.width / 6;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(pageBox.left + 1.0 * ppi, b.y + b.height / 2, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(500);
    const after = await insideAt(page);
    check(before.now !== after.now && Math.abs(after.now - 1) < 0.0251, `a mouse drag set the inside margin ${before.now} → ${after.now} in (aimed at 1 in)`);
    check(after.label === 'Inside margin (gutter), ' + String(after.now) + ' in', 'the handle is named for its margin and value: ' + after.label);
    await shot(page, '06-rulers-after-drag.png', '#pivModalBox');
    // and the book holds it: the export modal's field shows it
    const field = await page.$eval('#pmIn', (el) => el.value).catch(() => null);
    check(field === null || Math.abs(Number(field) - after.now) < 1e-9, `#pmIn shows ${field}`);
    await ctx.close();
  }
  /* 3. a right-to-left book's rulers */
  {
    const { ctx, page } = await studio({ file: arFile });
    await openPrint(page);
    await page.selectOption('#selMarginMode', 'custom');
    await openSpreads(page);
    const f = await page.evaluate(() => {
      const h = document.querySelector('#pivBox .piv-rhandle[data-margin="inside"]').getBoundingClientRect();
      const pages = [...document.querySelectorAll('#pivSpread .piv-page')].map((p) => ({ n: Number(p.getAttribute('data-page')), r: p.getBoundingClientRect() }));
      const recto = pages.find((p) => p.n % 2 === 1), verso = pages.find((p) => p.n % 2 === 0);
      return { x: h.left + h.width / 2, recto: recto && { n: recto.n, left: recto.r.left, right: recto.r.right }, verso: verso && { n: verso.n, left: verso.r.left } };
    });
    check(f.recto && f.verso && f.recto.right <= f.verso.left + 1, `right to left: the recto (page ${f.recto?.n}) is drawn on the left of the verso (page ${f.verso?.n})`);
    check(f.recto && f.x > (f.recto.left + f.recto.right) / 2, 'right to left: the inside (gutter) handle is on the recto\'s right edge, at the spine');
    await shot(page, '07-rulers-rtl-book.png', '#pivModalBox');
    await ctx.close();
  }
  /* 4. Candlelight */
  {
    const { ctx, page } = await studio({ theme: 'candlelight' });
    await openPrint(page);
    await useSize(page, '5.5', '8.25', 'in');
    await shot(page, '08-custom-trim-candlelight.png', '#trimCustom >> xpath=ancestor::div[contains(@class,"fmt-sec")]');
    await openSpreads(page);
    await shot(page, '09-rulers-candlelight.png', '#pivModalBox');
    await ctx.close();
  }
  /* 5. the Arabic interface (the chrome right to left) */
  {
    const { ctx, page } = await studio({ lang: 'ar' });
    await openPrint(page);
    await useSize(page, '14', '21', 'cm');
    await shot(page, '10-custom-trim-ui-ar.png', '#trimCustom >> xpath=ancestor::div[contains(@class,"fmt-sec")]');
    await openSpreads(page);
    await shot(page, '11-rulers-ui-ar.png', '#pivModalBox');
    await ctx.close();
  }
  /* 6. phone width */
  {
    const { ctx, page } = await studio({ width: 390, height: 844 });
    await openPrint(page);
    await useSize(page, '150', '220', 'mm');
    let o = await noOverflow(page);
    check(o.page && o.wide.length === 0, `390 px, the entry: no horizontal overflow (${o.wide.join(', ') || 'none wider'})`);
    await page.locator('#trimCustom').scrollIntoViewIfNeeded();
    await shot(page, '12-custom-trim-390.png');
    await openSpreads(page);
    o = await noOverflow(page);
    const stage = await page.$eval('#pivStage', (s) => ({ sw: s.scrollWidth, cw: s.clientWidth }));
    check(o.page && stage.sw <= stage.cw + 1, `390 px, the rulers: no horizontal overflow (page ${o.page}, stage ${stage.sw}/${stage.cw})`);
    await shot(page, '13-rulers-390.png');
    await ctx.close();
  }
} finally {
  await browser.close();
  await srv.stop().catch(() => undefined);
}
check(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
console.log(`shots in ${OUT}; ${facts.filter((f) => f.ok).length} of ${facts.length} facts hold`);
process.exit(facts.every((f) => f.ok) ? 0 : 1);
