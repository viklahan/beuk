#!/usr/bin/env node
/* Beuk 2.0 studio — "Remove from every chapter…" (2026-12-01; src/chapters/EveryChapter.tsx, everych.ts), seen in the
   built studio: screenshots, and the facts that go with them. Against the production build (client/next/, `npm run build`
   first), served as e2e/book.mjs serves it (e2e/serve.mjs: the Caddyfile's real headers).

     CHROMIUM=<chrome>  PLAYWRIGHT_CORE=<playwright-core dir>  SHOTS=<dir>  node e2e/everych-remove-shots.mjs

   On The Lantern Coast (five chapters, each with its own backdrop): the button beside "Use on every chapter…" and the
   dialog with the backdrop chosen, at 1280 and 390 px, in Paper and Candlelight; then the removal used and read back
   (every chapter without a backdrop, every text unchanged) and its Undo; and a book where no chapter has any of the
   three, with the button disabled and its reason shown on keyboard focus. Exit 1 when a fact fails (each printed). */
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { startServer } from './serve.mjs';

const STUDIO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = path.resolve(STUDIO, '..');
const OUT = path.resolve(process.env.SHOTS || mkdtempSync(path.join(os.tmpdir(), 'beuk-everych-remove-')));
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
const files = mkdtempSync(path.join(os.tmpdir(), 'beuk-everych-remove-books-'));
const lanternFile = path.join(files, 'lantern.beuk-backup.json');
writeFileSync(lanternFile, JSON.stringify(lantern));
const isChapter = (s) => (s.kind || 'body') === 'body' && (s.type || 'chapter') !== 'part';
const bare = structuredClone(lantern);
for (const s of bare.book.sections) if (isChapter(s)) Object.assign(s, { backdropId: null, dropCap: false, smallCaps: false });
const bareFile = path.join(files, 'lantern-bare.beuk-backup.json');
writeFileSync(bareFile, JSON.stringify(bare));
const chapterIdx = lantern.book.sections.findIndex(isChapter);
const words = (book) => createHash('sha256').update(JSON.stringify(book.sections.map((s) => [s.id, s.title, s.subtitle ?? null, s.content]))).digest('hex');

const srv = await startServer({ repo: REPO });
const origin = srv.origin;
const browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}) });

async function studio({ theme = 'paper', file = lanternFile } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block', acceptDownloads: true });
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
  await page.setInputFiles('#btnOpenBackup + input', file);
  await page.waitForSelector('#btnOpenBackup', { state: 'detached', timeout: 60_000 });
  // the first chapter's settings, chosen at desktop width (the sidebar's list is in view there)
  await page.locator(`#structureList .sec-item[data-index="${chapterIdx}"]`).click();
  await page.waitForSelector('#btnEveryChRemove', { timeout: 60_000 });
  return { ctx, page };
}
const shot = async (page, name, el) => {
  const file = path.join(OUT, name);
  if (el) await page.locator(el).screenshot({ path: file });
  else await page.screenshot({ path: file });
  console.log('shot ' + file);
};
const noOverflow = (page) => page.evaluate(() => {
  const se = document.scrollingElement;
  const box = document.querySelector('#modalEveryChRemove .modal');
  const r = box ? box.getBoundingClientRect() : null;
  return { page: se.scrollWidth <= window.innerWidth, modal: r ? r.left >= -1 && r.right <= window.innerWidth + 1 : null, width: window.innerWidth };
});
async function exportBook(page) {
  const dl = page.waitForEvent('download', { timeout: 60_000 });
  await page.click('#localPillBtn');
  await page.click('#btnLocalBackup');
  const d = await dl;
  const json = JSON.parse(readFileSync(await d.path(), 'utf8'));
  await page.keyboard.press('Escape');
  return json.book;
}

try {
  for (const theme of ['paper', 'candlelight']) {
    for (const width of [1280, 390]) {
      const { ctx, page } = await studio({ theme });
      if (width !== 1280) {
        await page.setViewportSize({ width, height: 844 });
        await page.waitForTimeout(300);
        // at a phone's width the panes are tabs (#mobileTabs): the chapter's settings are under Write
        await page.click('#mobileTabs button[data-mpane="center"]:not([data-mstyle])');
        await page.waitForTimeout(300);
      }
      const tag = `${theme}-${width}`;
      const use = theme === 'paper' && width === 1280; // the one run that also uses it
      const before = use ? await exportBook(page) : null;
      const btn = page.locator('#btnEveryChRemove');
      await btn.scrollIntoViewIfNeeded();
      const seen = await page.evaluate(() => {
        const b = document.getElementById('btnEveryChRemove'), u = document.getElementById('btnEveryChapter');
        const rb = b.getBoundingClientRect();
        return { text: b.textContent, off: b.getAttribute('aria-disabled'), sameRow: b.parentElement === u.parentElement, visible: rb.width > 0 && rb.height > 0, inside: rb.left >= 0 && rb.right <= window.innerWidth };
      });
      check(seen.text === 'Remove from every chapter…' && seen.off === null && seen.sameRow && seen.visible && seen.inside, `${tag}: the button "${seen.text}" stands beside "Use on every chapter…", enabled, inside the window (${JSON.stringify(seen)})`);
      await shot(page, `${tag}-1-button.png`, '.everych-open');
      await shot(page, `${tag}-2-settings.png`, '#bodyArtRows');
      await btn.click();
      await page.waitForSelector('#modalEveryChRemove [role="dialog"]');
      await page.click('#everyChRm-backdrop');
      const ask = await page.textContent('#everyChRmAsk');
      check(/^Remove the backdrop from every chapter\? Chapters with a backdrop now: \d+ of \d+\. Each loses its own backdrop, whatever picture it is; the pictures stay in the book\.$/.test(ask), `${tag}: the question reads "${ask}"`);
      const fit = await noOverflow(page);
      check(fit.page && fit.modal, `${tag}: no horizontal overflow, the dialog inside the window (${JSON.stringify(fit)})`);
      await shot(page, `${tag}-3-dialog.png`, '#modalEveryChRemove .modal');
      if (use) {
        // used: every chapter loses its backdrop, every text is unchanged; then Undo puts them back
        await page.click('#btnEveryChRmApply');
        await page.waitForSelector('#modalEveryChRemove', { state: 'detached' });
        const toast = await page.evaluate(() => [...document.querySelectorAll('#toasts .toast span')].map((x) => x.textContent));
        await shot(page, `${tag}-4-removed.png`);
        const after = await exportBook(page);
        const chaptersAfter = after.sections.filter(isChapter);
        check(chaptersAfter.length === 5 && chaptersAfter.every((s) => !s.backdropId), `${tag}: after Remove no chapter has a backdrop (${chaptersAfter.map((s) => s.backdropId ?? 'none').join(', ')}); the message: ${JSON.stringify(toast)}`);
        check(before && words(after) === words(before), `${tag}: every section's words are unchanged by Remove (sha256 ${before ? words(before).slice(0, 12) : '?'} → ${words(after).slice(0, 12)})`);
        check(after.sections.filter((s) => !isChapter(s)).every((s) => JSON.stringify(s) === JSON.stringify(before.sections.find((b) => b.id === s.id))), `${tag}: the Part, front and back matter are untouched`);
        const undo = page.locator('#toasts .toast .toast-action');
        const hasUndo = (await undo.count()) > 0;
        check(hasUndo, `${tag}: the message still carries Undo after the export (${await undo.count()})`);
        if (hasUndo) await undo.first().click();
        await page.waitForTimeout(300);
        const undone = await exportBook(page);
        check(JSON.stringify(undone.sections.map((s) => [s.id, s.backdropId ?? null])) === JSON.stringify(before.sections.map((s) => [s.id, s.backdropId ?? null])) && words(undone) === words(before), `${tag}: one Undo puts every chapter's backdrop back, words unchanged`);
      }
      await ctx.close();
    }
  }
  /* a book where no chapter has any of the three: disabled, its reason on keyboard focus */
  for (const theme of ['paper', 'candlelight']) {
    const { ctx, page } = await studio({ theme, file: bareFile });
    const b = await page.evaluate(() => {
      const el = document.getElementById('btnEveryChRemove');
      return { off: el.getAttribute('aria-disabled'), title: el.title, tab: el.tabIndex };
    });
    check(b.off === 'true' && b.title === 'No chapter has a backdrop, a drop cap or a small-caps lead-in to remove.' && b.tab === 0, `${theme} bare book: the button is disabled with its reason (${JSON.stringify(b)})`);
    await page.locator('#btnEveryChRemove').scrollIntoViewIfNeeded();
    await page.focus('#btnEveryChRemove');
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab'); // keyboard focus: the tooltip shows at once
    await page.waitForTimeout(400);
    const tip = await page.evaluate(() => [...document.querySelectorAll('[role="tooltip"]')].filter((x) => x.getClientRects().length).map((x) => x.textContent));
    check(tip.some((x) => x.includes('No chapter has a backdrop')), `${theme} bare book: on keyboard focus the tooltip says ${JSON.stringify(tip)}`);
    await shot(page, `${theme}-1280-5-disabled.png`, '#bodyArtRows');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(300);
    check(!(await page.$('#modalEveryChRemove')), `${theme} bare book: pressing the disabled button opens nothing`);
    await ctx.close();
  }
} finally {
  await browser.close();
  await srv.stop();
}
check(errors.length === 0, `no page errors (${errors.length}${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''})`);
const failed = facts.filter((f) => !f.ok);
console.log(`\n${facts.length - failed.length}/${facts.length} facts hold; screenshots in ${OUT}`);
process.exit(failed.length ? 1 : 0);
