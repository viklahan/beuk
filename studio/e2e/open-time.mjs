#!/usr/bin/env node
/* Beuk 2.0 studio — opening time: how long a reload takes until the book's chapter editor is ready to type in, in a
   real Chromium against a production build (Agora Part 0B, Task 11).

     REPO=<repo root>  CHROMIUM=<chrome executable>  PLAYWRIGHT_CORE=<playwright-core package dir>
     node studio/e2e/open-time.mjs

   It serves REPO's client/next (its `npm run build`) with REPO's Caddyfile headers (serve.mjs startServer), opens the
   Dumas fixture (REPO's tests/fixtures/books/real/dartagnan-01-three-musketeers.json) from its backup file, so the
   device holds it, then reloads the page: one warm-up reload, then 5 measured. A sample is the milliseconds from the
   reload's start to the chapter editor in #manuscript standing visible and editable (contenteditable="true"): the
   book reopened from the device. Service workers are blocked, so both trees are measured the same way (no cached
   shell). It prints one line: the median of the 5, and the 5 samples.

   book.mjs (E2E_ONLY=model3) runs the same measure through openTime() on its own browser and server. */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { startServer } from './serve.mjs';

const EDITOR_READY = '#manuscript .ms-editor[contenteditable="true"]';
export const OPEN_TIME_SAMPLES = 5;

/** The Dumas fixture of a repo, and the sha-256 of its bytes (so two trees are seen to open the same book). */
export function dumasOf(repo) {
  const file = path.join(repo, 'tests', 'fixtures', 'books', 'real', 'dartagnan-01-three-musketeers.json');
  return { file, sha: createHash('sha256').update(readFileSync(file)).digest('hex') };
}

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

/** Open `file` in /studio/ at `origin`, then reload: one warm-up, then OPEN_TIME_SAMPLES measured reloads. */
export async function openTime(browser, origin, file) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
  try {
    await ctx.addInitScript(() => {
      try {
        localStorage.setItem('beuk.tour.v1', 'done');
      } catch {
        /* no storage */
      }
    });
    const page = await ctx.newPage();
    await page.goto(origin + '/studio/');
    await page.waitForSelector('#btnOpenBackup', { timeout: 30_000 });
    await page.setInputFiles('#btnOpenBackup + input', file);
    await page.waitForSelector('#btnOpenBackup', { state: 'detached', timeout: 60_000 });
    await page.waitForSelector(EDITOR_READY, { timeout: 60_000 });
    await page.waitForTimeout(1500); // the import's writes settle before the first reload
    const samples = [];
    for (let i = 0; i <= OPEN_TIME_SAMPLES; i++) {
      const t0 = Date.now();
      await page.reload();
      await page.waitForSelector(EDITOR_READY, { timeout: 60_000 });
      const ms = Date.now() - t0;
      if (i > 0) samples.push(ms); // i = 0: the warm-up
      await page.waitForTimeout(500);
    }
    return { samples, median: median(samples) };
  } finally {
    await ctx.close();
  }
}

/** The line printed for a measure. */
export const openTimeLine = (label, r, sha) => `open-time ${label}: median ${r.median} ms over ${r.samples.length} reloads to an editable chapter (samples ${r.samples.join(', ')} ms; Dumas sha-256 ${sha.slice(0, 12)})`;

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  if (!process.env.REPO) {
    console.error('REPO=<repo root> is required');
    process.exit(2);
  }
  const repo = path.resolve(process.env.REPO);
  if (!existsSync(path.join(repo, 'client', 'next', 'index.html'))) {
    console.error(`${repo}: client/next/ has no build: run \`npm run build\` in its studio/ first`);
    process.exit(2);
  }
  const studio = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const pwDir = process.env.PLAYWRIGHT_CORE;
  const pw = await import(pwDir ? pathToFileURL(path.join(pwDir, 'index.mjs')).href : pathToFileURL(path.join(studio, 'node_modules', 'playwright-core', 'index.mjs')).href);
  const browser = await pw.chromium.launch({ headless: true, ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}) });
  const srv = await startServer({ repo });
  let code = 0;
  try {
    const d = dumasOf(repo);
    const r = await openTime(browser, srv.origin, d.file);
    console.log(openTimeLine(repo, r, d.sha));
  } catch (e) {
    console.error(`open-time ${repo}: FAILED: ${e && e.stack ? e.stack : e}`);
    code = 1;
  } finally {
    await browser.close();
    await srv.stop().catch(() => undefined);
  }
  process.exit(code);
}
