#!/usr/bin/env node
/* Does setting the pages slow the typing? Keystroke to paint in the studio (2.0), the hardcover open beside the editor,
   its pages set by the print engine while the writer types on.

     node tools/typeset/typing.mjs [--repo <a checkout with client/next built>] [--keys 300] <book file> [<book file> …]

   Keys come 60 ms apart in bursts of 25, a second and a half between bursts: long enough for the desk's pause to end
   and the changed chapter to be set, so the next burst falls while pages are set and drawn. Give --repo another
   checkout to measure how it was before. Needs PLAYWRIGHT_CORE, and CHROMIUM, a whole Chrome: the headless shell runs
   the engine's frame in the studio's own process, a browser gives it one of its own. */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const opt = (name, d) => { const i = args.indexOf('--' + name); return i < 0 ? d : args.splice(i, 2)[1]; };
const REPO = path.resolve(opt('repo', HERE)), KEYS = Number(opt('keys', 300)), SHOT = opt('shot', '');
const { startServer } = await import(pathToFileURL(path.join(HERE, 'studio/e2e/serve.mjs')).href);
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const srv = await startServer({ repo: REPO });
const origin = srv.origin;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined, args: ['--no-sandbox'] });
const tmp = mkdtempSync(path.join(os.tmpdir(), 'beuk-typing-'));
for (const arg of args) {
  const file = [arg, path.join(HERE, 'tests/fixtures/books/real', arg + '.json')].find((f) => existsSync(f));
  const raw = JSON.parse(readFileSync(file, 'utf8')), book = raw.book || raw;
  const backup = path.join(tmp, 'book.json');
  writeFileSync(backup, JSON.stringify(raw));
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('  page error: ' + String(e).slice(0, 200)));
  await page.goto(origin + '/studio/');
  await page.waitForSelector('#btnOpenBackup', { timeout: 20000 });
  await page.setInputFiles('#btnOpenBackup + input', backup);
  await page.waitForSelector('#btnOpenBackup', { state: 'detached', timeout: 60000 });
  // the chapter nearest the middle of the book that has a page or more of text
  const list = book.sections.map((s, i) => ({ i, n: String(s.content ?? '').length, kind: s.kind })).filter((s) => s.kind === 'body' && s.n > 3000);
  const at = list[Math.floor(list.length / 2)].i;
  await page.locator(`#structureList .sec-item[data-index="${at}"]`).click();
  await page.waitForSelector(`#manuscript[data-section="${at}"] .ms-editor`, { state: 'attached', timeout: 30000 });
  await page.selectOption('#deviceSelect', 'hardcover').catch(() => page.locator('[data-device="hardcover"]').first().click());
  await page.waitForSelector('#hcToggle', { state: 'visible' });
  await page.click('#hcToChapter');
  await page.waitForTimeout(1500);
  // the pages set (a checkout before the engine has no such line)
  await page.waitForFunction(() => { const el = document.getElementById('hcTypeset'); return !el || !['busy', ''].includes(el.dataset.state || ''); }, null, { timeout: 90000 });
  await page.evaluate(() => {
    const ed = document.getElementById('manuscript').beukEditor, doc = ed.state.doc;
    let pos = 1, k = 0;
    const target = Math.floor(doc.childCount / 2);
    doc.forEach((b, off) => { if (k++ === target) pos = off + 1 + Math.floor(b.content.size / 2); });
    ed.commands.setTextSelection(pos);
    ed.commands.focus();
    window.__lat = [];
    document.addEventListener('keydown', (e) => {
      const t0 = e.timeStamp;
      requestAnimationFrame(() => { const ch = new MessageChannel(); ch.port1.onmessage = () => window.__lat.push(performance.now() - t0); ch.port2.postMessage(0); });
    }, true);
  });
  await page.waitForFunction(() => !!document.activeElement?.closest('.ms-editor'));
  const words = 'the quick brown fox jumps over the lazy dog and keeps on running ';
  await page.keyboard.type(words.slice(0, 20), { delay: 30 });
  await page.waitForTimeout(2500);
  await page.evaluate(() => { window.__lat = []; });
  let states = 0;
  for (let n = 0; n < KEYS; n += 25) {
    await page.keyboard.type((words + words).slice(n % words.length, (n % words.length) + 25), { delay: 60 });
    await page.waitForTimeout(1500);
    states += await page.evaluate(() => (document.getElementById('hcTypeset')?.dataset.state === 'busy' ? 1 : 0));
  }
  await page.waitForTimeout(500);
  const lat = (await page.evaluate(() => window.__lat)).sort((a, b) => a - b), q = (p) => lat[Math.min(lat.length - 1, Math.ceil(p * lat.length) - 1)];
  const said = await page.evaluate(() => document.getElementById('hcTypeset')?.textContent ?? '(no engine)');
  if (SHOT) await page.screenshot({ path: SHOT });
  console.log(`${path.basename(arg)}: ${lat.length} keys, keystroke to paint p50 ${q(0.5).toFixed(1)}, p95 ${q(0.95).toFixed(1)}, p99 ${q(0.99).toFixed(1)}, longest ${lat.at(-1).toFixed(1)} ms; setting when a pause ended: ${states} of ${Math.ceil(KEYS / 25)}; ${said}`);
  await ctx.close();
}
await browser.close();
await srv.stop();
rmSync(tmp, { recursive: true, force: true });
process.exit(0);
