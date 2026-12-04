#!/usr/bin/env node
/* Beuk 2.0 studio — Fine-tune (BEUK:finetune, 2026-12-02), seen in the built studio: screenshots of the Typography
   Studio with the fold closed and open (1280 and 390 px, Paper and Candlelight) and of the preview's chapter title at
   Standard and at Larger + Wide, and the facts that go with them, measured in Chromium's own cascade: the title's
   computed font-size and letter-spacing in the preview at each step, the fold closed on arrival, nothing wider than the
   window at 390 px. Against the production build (client/next/, `npm run build` first), served as e2e/book.mjs serves
   it (e2e/serve.mjs: the Caddyfile's real headers).

     CHROMIUM=<chrome>  PLAYWRIGHT_CORE=<playwright-core dir>  SHOTS=<dir>  node e2e/fine-tune-shots.mjs

   Exit 1 when a fact fails (each printed). */
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { startServer } from './serve.mjs';

const STUDIO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = path.resolve(STUDIO, '..');
const OUT = path.resolve(process.env.SHOTS || mkdtempSync(path.join(os.tmpdir(), 'beuk-fine-tune-')));
mkdirSync(OUT, { recursive: true });
const pw = await import(process.env.PLAYWRIGHT_CORE ? pathToFileURL(path.join(process.env.PLAYWRIGHT_CORE, 'index.mjs')).href : 'playwright-core');
const chromium = pw.chromium || pw.default.chromium;

const facts = [];
const check = (ok, what) => {
  facts.push({ ok: !!ok, what });
  console.log((ok ? 'ok   ' : 'FAIL ') + what);
};
const errors = [];

const lantern = JSON.parse(readFileSync(path.join(REPO, 'tests', 'fixtures', 'books', 'real', 'lantern-coast-book-one.json'), 'utf8'));
const files = mkdtempSync(path.join(os.tmpdir(), 'beuk-fine-tune-books-'));
const lanternFile = path.join(files, 'lantern.beuk-backup.json');
writeFileSync(lanternFile, JSON.stringify(lantern));

const srv = await startServer({ repo: REPO });
const origin = srv.origin;
const browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}) });

async function studio({ width = 1280, height = 900, theme = 'paper' } = {}) {
  // twice the pixels: the preview draws its page at about a quarter of its size, and the title must be readable
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, serviceWorkers: 'block' });
  await ctx.addInitScript((t) => {
    try {
      localStorage.setItem('beuk.tour.v1', 'done');
      localStorage.setItem('beuk.theme.v1', t);
    } catch {
      /* no storage */
    }
  }, theme);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(origin + '/studio/');
  await page.waitForSelector('#topbar');
  await page.waitForSelector('#btnOpenBackup', { state: 'attached', timeout: 30_000 });
  await page.setInputFiles('#btnOpenBackup + input', lanternFile);
  await page.waitForSelector('#btnOpenBackup', { state: 'detached', timeout: 60_000 });
  await page.waitForFunction(() => document.getElementById('btnExport')?.getAttribute('aria-disabled') === null, null, { timeout: 60_000 });
  return { ctx, page };
}
async function openStyle(page, phone) {
  if (phone) await page.click('#mobileTabs [data-mstyle]');
  else await page.click('#tabBtnType');
  await page.waitForFunction(() => document.querySelectorAll('#presetGrid [data-preset]').length === 15, null, { timeout: 30_000 });
  await page.locator('#selHeaderStyle').scrollIntoViewIfNeeded();
}
const noOverflow = (page) => page.evaluate(() => {
  const se = document.scrollingElement;
  const wide = [...document.querySelectorAll('#panelType, #panelType *')].filter((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && (r.right > window.innerWidth + 1 || r.left < -1) && getComputedStyle(el).position !== 'fixed';
  }).map((el) => el.id || el.className || el.tagName).slice(0, 5);
  return { page: se.scrollWidth <= window.innerWidth, wide };
});
/** The fold and the control above it, as one picture. */
async function shotFold(page, name) {
  const box = await page.evaluate(() => {
    const a = document.getElementById('selHeaderStyle').closest('div').getBoundingClientRect();
    const b = document.getElementById('fineTune').getBoundingClientRect();
    return { x: Math.max(0, Math.min(a.left, b.left) - 12), y: Math.max(0, a.top - 12), width: Math.max(a.right, b.right) - Math.min(a.left, b.left) + 24, height: b.bottom - a.top + 24 };
  });
  await page.screenshot({ path: path.join(OUT, name), clip: box });
}
/** The preview's chapter title, as Chromium computes it. */
const titleStyle = (page) => page.evaluate(() => {
  const el = document.querySelector('#pageFlow .chapter-title');
  if (!el) return null;
  const cs = getComputedStyle(el);
  return { fontSize: cs.fontSize, letterSpacing: cs.letterSpacing, page: parseFloat(getComputedStyle(el.closest('.fc-page') || document.body).fontSize), text: el.textContent };
});
async function chapter(page, phone) {
  if (phone) return;
  await page.click('#structureList .sec-item[data-index="9"]');
  await page.waitForFunction(() => /Ferry/.test(document.querySelector('#pageFlow .chapter-title')?.textContent || ''), null, { timeout: 30_000 });
  await showTitle(page);
}
/** Turn the preview's pages until the chapter's title is on the one shown (the chapter's opening plate comes first). */
async function showTitle(page) {
  for (let i = 0; i < 6; i++) {
    const inside = await page.evaluate(() => {
      const t = document.querySelector('#pageFlow .chapter-title')?.getBoundingClientRect();
      const f = document.getElementById('deviceFrame').getBoundingClientRect();
      return !!t && t.left >= f.left && t.right <= f.right;
    });
    if (inside) return;
    await page.click('#btnNextPage');
    await page.waitForTimeout(500);
  }
}
const frameClip = (page) => page.evaluate(() => { const r = document.getElementById('deviceFrame').getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height }; });

for (const theme of ['paper', 'candlelight'])
  for (const [width, height, phone] of [[1280, 900, false], [390, 844, true]]) {
    const { ctx, page } = await studio({ width, height, theme });
    const tag = `${theme}-${width}`;
    await chapter(page, phone);
    await openStyle(page, phone);
    check(!(await page.evaluate(() => document.getElementById('fineTune').open)), `${tag}: the fold is closed on arrival`);
    await shotFold(page, `fold-closed-${tag}.png`);
    await page.click('#fineTune > summary');
    check(await page.evaluate(() => document.getElementById('fineTune').open), `${tag}: the summary opens it`);
    await page.locator('#fineTune').scrollIntoViewIfNeeded();
    await shotFold(page, `fold-open-${tag}.png`);
    const o = await noOverflow(page);
    check(o.page && !o.wide.length, `${tag}: nothing wider than the window (${o.wide.join(', ') || 'none'})`);
    if (theme === 'paper' && !phone) {
      // the steps, measured in the preview: Standard, then Larger + Wide, then Standard again
      const std = await titleStyle(page);
      await showTitle(page);
      await page.screenshot({ path: path.join(OUT, 'preview-standard-1280.png'), clip: await frameClip(page) });
      await page.click('#segTitleScale [data-scale="larger"]');
      await page.click('#segTitleTracking [data-tracking="wide"]');
      await page.waitForFunction((was) => { const el = document.querySelector('#pageFlow .chapter-title'); return el && getComputedStyle(el).fontSize !== was; }, std && std.fontSize, { timeout: 15_000 });
      const big = await titleStyle(page);
      await shotFold(page, `fold-larger-wide-${tag}.png`);
      await showTitle(page);
      await page.screenshot({ path: path.join(OUT, 'preview-larger-wide-1280.png'), clip: await frameClip(page) });
      console.log('title at Standard:', JSON.stringify(std), ' at Larger + Wide:', JSON.stringify(big));
      const px = (s) => parseFloat(s);
      check(std && Math.abs(px(std.fontSize) - 1.85 * std.page) < 0.6, `Standard: the title is 1.85em of the page (${std && std.fontSize} at ${std && std.page}px)`);
      check(std && (std.letterSpacing === 'normal' || px(std.letterSpacing) === 0), `Standard: no letter-spacing (${std && std.letterSpacing})`);
      check(big && Math.abs(px(big.fontSize) - 2.128 * big.page) < 0.6, `Larger: the title is 2.128em of the page (${big && big.fontSize})`);
      check(big && Math.abs(px(big.letterSpacing) - 0.07 * px(big.fontSize)) < 0.2, `Wide: letter-spacing 0.07em of the title (${big && big.letterSpacing})`);
      await page.click('#segTitleScale [data-scale="standard"]');
      await page.click('#segTitleTracking [data-tracking="standard"]');
      await page.waitForFunction((was) => { const el = document.querySelector('#pageFlow .chapter-title'); return el && getComputedStyle(el).fontSize === was; }, std && std.fontSize, { timeout: 15_000 });
      const back = await titleStyle(page);
      check(JSON.stringify(back) === JSON.stringify(std), `Standard again: the title is as it was (${JSON.stringify(back)})`);
    }
    await ctx.close();
  }

check(!errors.length, `no page errors (${errors.join(' | ') || 'none'})`);
await browser.close();
await srv.stop().catch(() => undefined);
console.log('shots: ' + OUT);
process.exit(facts.every((f) => f.ok) ? 0 : 1);
