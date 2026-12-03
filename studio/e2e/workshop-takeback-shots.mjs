#!/usr/bin/env node
/* Beuk 2.0 studio — the Workshop's way back (2026-12-02; src/workshop/WorkshopPanel.tsx, TakeBackDialog.tsx,
   src/generators/placements.ts), seen in the built studio: screenshots, and the facts that go with them. Against the
   production build (client/next/, `npm run build` first), served as e2e/book.mjs serves it (e2e/serve.mjs).

     CHROMIUM=<chrome>  PLAYWRIGHT_CORE=<playwright-core dir>  SHOTS=<dir>  node e2e/workshop-takeback-shots.mjs

   On The Lantern Coast (it opens on its Prologue): a document frame accepted and inserted into the Prologue, its
   saved card with "Remove from “Prologue”", and the question, at 1280 and 390 px, in Paper and Candlelight. In the
   Paper 1280 run it is also used: the Prologue's text after Remove equals its text before the insert, byte for byte,
   and Undo puts the block back; then a chapter name is applied and restored (the card's button, the question, the
   title back to "Prologue"). Exit 1 when a fact fails (each printed). */
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { startServer } from './serve.mjs';

const STUDIO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = path.resolve(STUDIO, '..');
const OUT = path.resolve(process.env.SHOTS || mkdtempSync(path.join(os.tmpdir(), 'beuk-ws-takeback-')));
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
const files = mkdtempSync(path.join(os.tmpdir(), 'beuk-ws-takeback-books-'));
const lanternFile = path.join(files, 'lantern.beuk-backup.json');
writeFileSync(lanternFile, JSON.stringify(lantern));
const CH = 'sample-sec-8'; // the Prologue: the book's activeId
const content = (book, id) => book.sections.find((s) => s.id === id)?.content ?? '';
const titleOf = (book, id) => book.sections.find((s) => s.id === id)?.title ?? '';

const srv = await startServer({ repo: REPO });
const browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}) });

async function studio(theme) {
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
  await page.goto(srv.origin + '/studio/');
  await page.waitForSelector('#topbar');
  await page.waitForSelector('#btnOpenBackup', { state: 'attached', timeout: 30_000 });
  await page.setInputFiles('#btnOpenBackup + input', lanternFile);
  await page.waitForSelector('#btnOpenBackup', { state: 'detached', timeout: 60_000 });
  await page.waitForSelector('#manuscript .ms-editor', { timeout: 60_000 });
  return { ctx, page };
}
const shot = async (page, name, el) => {
  const file = path.join(OUT, name);
  if (el) await page.locator(el).first().screenshot({ path: file });
  else await page.screenshot({ path: file });
  console.log('shot ' + file);
};
async function exportBook(page) {
  const dl = page.waitForEvent('download', { timeout: 60_000 });
  await page.click('#localPillBtn');
  await page.click('#btnLocalBackup');
  const d = await dl;
  const json = JSON.parse(readFileSync(await d.path(), 'utf8'));
  await page.keyboard.press('Escape');
  return json.book;
}
const wsButton = (page, name) => page.locator('#panelWorkshop').getByRole('button', { name, exact: true });
const card = (page) => page.locator('#panelWorkshop section[aria-labelledby="wsSavedH"] .ws-card:not(.ws-current)').first();
async function openWorkshop(page) {
  await page.click('#tabBtnWorkshop');
  await page.waitForSelector('#panelWorkshop .ws-root', { timeout: 30_000 });
}
async function pick(page, group, sub) {
  await wsButton(page, group).click();
  await page.locator('#panelWorkshop .ol-chip', { hasText: sub }).first().click();
}
async function generateAccept(page) {
  await wsButton(page, 'Generate').click();
  await wsButton(page, 'Accept').first().click();
}
const noOverflow = (page) =>
  page.evaluate(() => {
    const se = document.scrollingElement;
    const box = document.querySelector('#modalWsTakeBack .modal') || document.querySelector('#modalWsTakeBack');
    const r = box ? box.getBoundingClientRect() : null;
    return { page: se.scrollWidth <= window.innerWidth, modal: r ? r.left >= -1 && r.right <= window.innerWidth + 1 : null, width: window.innerWidth };
  });
/** Before a card's shot: the messages already up (the opening "Backup opened") gone, so none covers the card. */
async function quiet(page) {
  await page.waitForFunction(() => !document.querySelector('#toasts .toast'), null, { timeout: 15_000 }).catch(() => undefined);
}
/** After the question opens: its fade-in done, so the shot shows it settled. */
const settled = (page) => page.waitForTimeout(700);
async function newestUndo(page) {
  const undo = page.locator('#toasts .toast .toast-action', { hasText: /^Undo$/ });
  const n = await undo.count();
  if (n) await undo.nth(n - 1).click();
  return n;
}

try {
  for (const theme of ['paper', 'candlelight']) {
    for (const width of [1280, 390]) {
      const tag = `${theme}-${width}`;
      const use = theme === 'paper' && width === 1280;
      const { ctx, page } = await studio(theme);
      if (width !== 1280) {
        await page.setViewportSize({ width, height: 844 });
        await page.waitForTimeout(300);
        // at a phone's width the panes are tabs (#mobileTabs): the centre tabs are under Write
        await page.click('#mobileTabs button[data-mpane="center"]:not([data-mstyle])');
        await page.waitForTimeout(300);
      }
      await openWorkshop(page);
      await pick(page, 'Manuscript', 'Frames');
      await generateAccept(page);
      const accepted = use ? await exportBook(page) : null;
      check((await card(page).locator('.ws-takeback').count()) === 0, `${tag}: before the insert the saved card offers no way back`);
      await wsButton(page, 'Insert into current chapter').click();
      await page.waitForTimeout(300);
      const removeBtn = card(page).locator('.ws-takeback');
      const label = (await removeBtn.count()) ? await removeBtn.first().textContent() : null;
      check(label === 'Remove from “Prologue”', `${tag}: after the insert the card offers "${label}"`);
      await card(page).scrollIntoViewIfNeeded();
      await quiet(page);
      await shot(page, `${tag}-1-card-remove.png`, '#panelWorkshop section[aria-labelledby="wsSavedH"] .ws-card:not(.ws-current)');
      const inserted = use ? await exportBook(page) : null;
      await removeBtn.first().click();
      await page.waitForSelector('#modalWsTakeBack');
      await settled(page);
      const q =await page.evaluate(() => ({
        h: document.getElementById('wsTakeBackH')?.textContent,
        block: document.querySelector('#modalWsTakeBack .ws-take-block')?.textContent,
        buttons: [...document.querySelectorAll('#modalWsTakeBack .modal-actions button')].map((b) => b.textContent),
      }));
      check(q.h === 'Remove from “Prologue”?' && q.block && q.block.startsWith('::: insert ') && q.block.endsWith(':::') && JSON.stringify(q.buttons) === '["Cancel","Remove"]', `${tag}: the question "${q.h}", the block shown (${q.block ? q.block.split('\n').length : 0} lines), buttons ${JSON.stringify(q.buttons)}`);
      const fit = await noOverflow(page);
      check(fit.page && fit.modal !== false, `${tag}: no horizontal overflow, the question inside the window (${JSON.stringify(fit)})`);
      await shot(page, `${tag}-2-question.png`);
      await shot(page, `${tag}-2b-question-box.png`, '#modalWsTakeBack .modal');
      if (!use) {
        await ctx.close();
        continue;
      }
      check(content(inserted, CH).endsWith('\n\n' + q.block), `${tag}: the block shown is exactly what the Prologue gained`);
      await page.click('#btnWsTakeBack');
      await page.waitForSelector('#modalWsTakeBack', { state: 'detached' });
      const toast = await page.evaluate(() => [...document.querySelectorAll('#toasts .toast span')].map((x) => x.textContent));
      await shot(page, `${tag}-3-removed.png`);
      const removed = await exportBook(page);
      check(content(removed, CH) === content(accepted, CH), `${tag}: after Remove the Prologue's text equals its text before the insert, byte for byte (${content(removed, CH).length} = ${content(accepted, CH).length} chars); the message: ${JSON.stringify(toast)}`);
      const othersSame = removed.sections.every((s) => JSON.stringify(s) === JSON.stringify(accepted.sections.find((b) => b.id === s.id)));
      check(othersSame, `${tag}: every section is as it was before the insert`);
      check((await card(page).locator('.ws-takeback').count()) === 0, `${tag}: the card no longer offers Remove`);
      const n = await newestUndo(page);
      await page.waitForTimeout(400);
      const undone = await exportBook(page);
      check(n > 0 && content(undone, CH) === content(inserted, CH), `${tag}: Undo puts the block back (the Prologue equals its text after the insert)`);
      const back = card(page).locator('.ws-takeback');
      check((await back.count()) === 1 && (await back.first().textContent()) === 'Remove from “Prologue”', `${tag}: after Undo the card offers Remove again`);

      // a chapter name applied to the Prologue, then restored
      await pick(page, 'Names & Titles', 'Chapter names');
      await generateAccept(page);
      await wsButton(page, 'Apply to current chapter').click();
      await page.waitForTimeout(300);
      const applied = await exportBook(page);
      const restoreBtn = card(page).locator('.ws-takeback');
      const rl = (await restoreBtn.count()) ? await restoreBtn.first().textContent() : null;
      check(titleOf(applied, CH) !== 'Prologue' && rl === 'Restore previous title', `${tag}: the Prologue is now titled "${titleOf(applied, CH)}", and the card offers "${rl}"`);
      await card(page).scrollIntoViewIfNeeded();
      await quiet(page);
      await shot(page, `${tag}-4-card-restore.png`, '#panelWorkshop section[aria-labelledby="wsSavedH"] .ws-card:not(.ws-current)');
      await restoreBtn.first().click();
      await page.waitForSelector('#modalWsTakeBack');
      await settled(page);
      const rq =await page.evaluate(() => ({
        h: document.getElementById('wsTakeBackH')?.textContent,
        now: [...document.querySelectorAll('#modalWsTakeBack .ws-take-now')].map((x) => x.textContent),
        back: [...document.querySelectorAll('#modalWsTakeBack .ws-take-back')].map((x) => x.textContent),
      }));
      check(rq.h === "Restore the chapter's previous title?" && rq.back[0] === 'Back to: Prologue', `${tag}: the question "${rq.h}", rows now ${JSON.stringify(rq.now)} back ${JSON.stringify(rq.back)}`);
      await shot(page, `${tag}-5-restore-question.png`);
      await shot(page, `${tag}-5b-restore-box.png`, '#modalWsTakeBack .modal');
      await page.click('#btnWsTakeBack');
      await page.waitForSelector('#modalWsTakeBack', { state: 'detached' });
      const restored = await exportBook(page);
      check(titleOf(restored, CH) === 'Prologue' && (restored.sections.find((s) => s.id === CH)?.subtitle ?? '') === (accepted.sections.find((s) => s.id === CH)?.subtitle ?? ''), `${tag}: after Restore the Prologue is titled "${titleOf(restored, CH)}" again, its subtitle as before`);
      await newestUndo(page);
      await page.waitForTimeout(400);
      const reapplied = await exportBook(page);
      check(titleOf(reapplied, CH) === titleOf(applied, CH), `${tag}: Undo applies "${titleOf(applied, CH)}" again`);
      await ctx.close();
    }
  }
} finally {
  await browser.close();
  await srv.stop();
}
check(errors.length === 0, `no page errors (${errors.length}${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''})`);
const failed = facts.filter((f) => !f.ok);
console.log(`\n${facts.length - failed.length}/${facts.length} facts hold; screenshots in ${OUT}`);
process.exit(failed.length ? 1 : 0);
