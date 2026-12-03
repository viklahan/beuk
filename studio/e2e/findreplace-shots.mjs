#!/usr/bin/env node
/* Beuk 2.0 studio — Find and Replace and Auto-Format's report (BEUK:findreplace, BEUK:autoformatreport, 2026-12-02),
   driven in the built studio on a real book (tests/fixtures/books/real/lantern-coast-book-one.json), with the facts
   measured there and screenshots of the find bar, the preview and Auto-Format's toast (1280 and 390 px, Paper and
   Candlelight). Against the production build (client/next/, `npm run build` first), served as e2e/serve.mjs serves it.

     CHROMIUM=<chrome>  PLAYWRIGHT_CORE=<playwright-core dir>  SHOTS=<dir>  node e2e/findreplace-shots.mjs

   Facts (1280 px, Paper): Find counts and selects; Replace in all chapters writes exactly what an independent
   whole-word replace of the text gives, in every chapter, and its Undo gives every chapter back byte for byte; the
   em-dash preset (comma) writes the ticked places only and its Undo gives every chapter back; Auto-Format's toast
   names counts and its Undo gives the chapter back. At every size: nothing wider than the window. Exit 1 when a fact
   fails (each printed). */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { startServer } from './serve.mjs';

const STUDIO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = path.resolve(STUDIO, '..');
const OUT = path.resolve(process.env.SHOTS || mkdtempSync(path.join(os.tmpdir(), 'beuk-findreplace-')));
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
const files = mkdtempSync(path.join(os.tmpdir(), 'beuk-findreplace-books-'));
const lanternFile = path.join(files, 'lantern.beuk-backup.json');
writeFileSync(lanternFile, JSON.stringify(lantern));

const srv = await startServer({ repo: REPO });
const browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}) });

async function studio({ width = 1280, height = 900, theme = 'paper', file = lanternFile } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, serviceWorkers: 'block' });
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
  await page.waitForSelector('#btnOpenBackup', { state: 'attached', timeout: 30_000 });
  await page.setInputFiles('#btnOpenBackup + input', file);
  await page.waitForSelector('#btnOpenBackup', { state: 'detached', timeout: 60_000 });
  await page.waitForSelector('#manuscript .ms-editor', { state: 'attached', timeout: 60_000 });
  if (width < 600) await page.click('#mobileTabs [data-mpane="center"]:not([data-mstyle])');
  await page.waitForFunction(() => !!window.beukFind, null, { timeout: 30_000 });
  return { ctx, page };
}
const texts = (page) => page.evaluate(() => window.beukFind.texts());
const noOverflow = (page) =>
  page.evaluate(() => {
    const wide = [...document.querySelectorAll('#findBar, #findBar *, #modalReplace .modal, #modalReplace .modal *, #toasts .toast')].filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && (r.right > window.innerWidth + 1 || r.left < -1);
    }).map((el) => el.id || el.className || el.tagName).slice(0, 5);
    return { page: document.scrollingElement.scrollWidth <= window.innerWidth, wide };
  });
const shotOf = async (page, sel, name) => {
  const el = page.locator(sel).first();
  await el.scrollIntoViewIfNeeded().catch(() => undefined);
  await el.screenshot({ path: path.join(OUT, name) });
};
const toastText = (page) => page.evaluate(() => [...document.querySelectorAll('#toasts .toast')].map((x) => x.textContent || '').pop() || '');
const clickToastAction = (page) => page.locator('#toasts .toast .toast-action').last().click();

const WORD = /(?<![\p{L}\p{M}\p{N}_\u200C\u200D])tide(?![\p{L}\p{M}\p{N}_\u200C\u200D])/giu;

/* ---- the sample (BEUK:findreplace, 2026-12-03) ----
   The studio's sample, The Lantern Coast, as 1.0's buildSampleBook makes it (its page, served here as production
   never serves it: e2e/serve.mjs ONE), its pictures from client/assets/sample. Its chapter "Nell" holds a verse block:
   a replace over the book must reach the words inside it. Whole book, "tide" (any case, not whole word) → "sea": what
   is left of "tide" afterwards must stand only where Find never reaches by design (a fence line: a block's kind, a
   margin note's name, an insert's title; a texts or transcript speaker; a table's bar; a redaction), each listed. */
{
  const SAMPLE = path.join(REPO, 'client', 'assets', 'sample');
  const ctx0 = await browser.newContext({ serviceWorkers: 'block' });
  const one = await ctx0.newPage();
  await one.goto(srv.origin + '/index.html');
  await one.waitForFunction(() => typeof buildSampleBook === 'function', null, { timeout: 60_000 });
  const book = await one.evaluate(() => JSON.parse(JSON.stringify(buildSampleBook())));
  await ctx0.close();
  const chart = readFileSync(path.join(SAMPLE, 'sample-img-chart.jpg')).toString('base64');
  for (const im of book.images || []) {
    const f = path.join(SAMPLE, im.id + '.jpg');
    Object.assign(im, { data: existsSync(f) ? readFileSync(f).toString('base64') : chart, mediaType: 'image/jpeg', ext: 'jpg' });
  }
  const sampleFile = path.join(files, 'sample.beuk-backup.json');
  writeFileSync(sampleFile, JSON.stringify({ format: 'beuk-backup', version: 1, exportedAt: '2026-12-03T00:00:00.000Z', book }));
  const nell = (book.sections || []).find((s) => s.title === 'Nell');
  check(!!nell && /^:::[ \t]+verse/m.test(nell.content) && /tide/i.test(nell.content.split(/^:::[ \t]+verse/m)[1] || ''), 'the sample\'s "Nell" holds a verse block with "tide" in it');
  const { ctx, page } = await studio({ file: sampleFile });
  const before = await texts(page);
  const allBefore = before.reduce((a, t) => a + (t ? (t.match(/tide/gi) || []).length : 0), 0);
  await page.keyboard.press('Control+h');
  await page.waitForSelector('#frTo');
  await page.fill('#frFind', 'tide');
  await page.fill('#frTo', 'sea');
  await page.click('#frReplaceBook');
  await page.waitForSelector('#modalReplace .fr-chapter');
  const pv = await page.evaluate(() => ({
    places: document.querySelectorAll('#modalReplace .fr-occ li').length,
    ticked: document.querySelectorAll('#modalReplace .fr-occ input:checked').length,
    unsafe: document.querySelectorAll('#modalReplace .fr-occ li.is-off').length,
  }));
  console.log('     sample: "tide" in the stored texts', allBefore, '; preview places', pv.places, 'ticked', pv.ticked, 'refused (formatting)', pv.unsafe);
  await page.click('#btnDoReplace');
  await page.waitForSelector('#modalReplace', { state: 'detached' });
  const after = await texts(page);
  const left = [];
  after.forEach((t, i) => {
    if (!t) return;
    for (const m of t.matchAll(/tide/gi)) {
      const ls = t.lastIndexOf('\n', m.index) + 1;
      const le = t.indexOf('\n', m.index);
      const line = t.slice(ls, le < 0 ? undefined : le);
      left.push({ section: i, line, fence: /^[ \t]*:::/.test(line) });
    }
  });
  for (const l of left) console.log('     left: section', l.section, l.fence ? '(a fence line)' : '(NOT A FENCE)', JSON.stringify(l.line.slice(0, 100)));
  check(left.every((l) => l.fence), 'the sample: no "tide" left anywhere Find reads (' + left.length + ' left, each on a fence line)');
  check(!after.some((t) => t && /and the tide comes back/i.test(t)), 'the verse line in "Nell" was replaced');
  await clickToastAction(page);
  await page.waitForTimeout(400);
  const back = await texts(page);
  check(back.every((t, i) => t === before[i]), 'the sample: Undo gave every section back byte for byte');
  await ctx.close();
}

for (const theme of ['paper', 'candlelight']) {
  for (const width of [1280, 390]) {
    const tag = `${width}-${theme}`;
    const full = width === 1280 && theme === 'paper';
    const { ctx, page } = await studio({ width, height: width < 600 ? 844 : 900, theme });
    const before = await texts(page);

    // the find bar
    await page.click('#btnFind');
    await page.fill('#frFind', 'tide');
    await page.press('#frFind', 'Enter');
    const count = await page.textContent('#frCount');
    if (full) {
      const sel = await page.evaluate(() => {
        const ed = document.getElementById('manuscript').beukEditor;
        const { from, to } = ed.state.selection;
        return ed.state.doc.textBetween(from, to);
      });
      check(/^1 of \d+$/.test(count || ''), `Find "tide" counts and selects the first: "${count}", selected "${sel}"`);
      check(sel.toLowerCase() === 'tide', 'the selection is the match');
      check((await page.locator('#manuscript .fr-cur').count()) === 1, 'the current match is marked on the page');
    }
    await page.keyboard.press(width < 600 ? 'Control+h' : 'Control+h');
    await page.waitForSelector('#frTo');
    await page.check('#frWord');
    await page.fill('#frTo', 'sea');
    await page.waitForTimeout(150);
    await shotOf(page, '#findBar', `findbar-${tag}.png`);
    let o = await noOverflow(page);
    check(o.page && !o.wide.length, `${tag}: the find bar fits the window ${JSON.stringify(o)}`);
    // no control alone on a line: every line of the bar holds two or more of its controls; every control has a name
    const lines = await page.evaluate(() => {
      const ctl = [...document.querySelectorAll('#findBar button, #findBar input, #findBar select')].filter((el) => el.getBoundingClientRect().width > 0);
      const rows = {};
      for (const el of ctl) {
        const r = el.getBoundingClientRect();
        const key = Math.round(r.top + r.height / 2);
        const near = Object.keys(rows).find((k) => Math.abs(+k - key) < 8) ?? key;
        (rows[near] ||= []).push(el.id || el.closest('label')?.textContent || el.tagName);
      }
      const unnamed = ctl.filter((el) => !(el.getAttribute('aria-label') || el.closest('label')?.textContent?.trim() || el.textContent?.trim())).map((el) => el.id || el.tagName);
      // a button that draws nothing (its icon missing, its label hidden at this width) cannot be found by eye
      const blank = ctl.filter((el) => el.tagName === 'BUTTON' && ![...el.children].some((ch) => ch.getBoundingClientRect().width > 0)).map((el) => el.id || el.tagName);
      return { rows: Object.values(rows), unnamed, blank };
    });
    check(lines.rows.every((r) => r.length > 1) && !lines.unnamed.length && !lines.blank.length, `${tag}: the find bar's lines ${JSON.stringify(lines.rows)}; unnamed ${JSON.stringify(lines.unnamed)}; drawing nothing ${JSON.stringify(lines.blank)}`);

    // Replace in all chapters → the preview
    await page.click('#frReplaceBook');
    await page.waitForSelector('#modalReplace .fr-chapter');
    const pv = await page.evaluate(() => ({
      rows: [...document.querySelectorAll('#modalReplace .fr-chapter')].map((s) => [s.querySelector('.fr-ch-name').textContent, +s.querySelector('.fr-ch-n').textContent]),
      ticked: document.querySelectorAll('#modalReplace .fr-occ input:checked').length,
      places: document.querySelectorAll('#modalReplace .fr-occ li').length,
    }));
    await page.waitForTimeout(150);
    await page.locator('#modalReplace .modal').screenshot({ path: path.join(OUT, `preview-${tag}.png`) });
    o = await noOverflow(page);
    check(o.page && !o.wide.length, `${tag}: the preview fits the window ${JSON.stringify(o)}`);
    if (full) {
      const expected = before.map((t) => (t === null ? null : t.replace(WORD, 'sea')));
      const independent = before.reduce((a, t) => a + (t ? (t.match(WORD) || []).length : 0), 0);
      console.log('     preview rows', JSON.stringify(pv.rows), 'places', pv.places, 'ticked', pv.ticked, '; whole-word "tide" in the stored texts (all sections):', independent);
      await page.click('#btnDoReplace');
      await page.waitForSelector('#modalReplace', { state: 'detached' });
      const after = await texts(page);
      const same = after.map((t, i) => t === expected[i]);
      check(same.every(Boolean), `Replace in all chapters wrote exactly the independent whole-word replace in every section (${same.filter(Boolean).length}/${same.length} sections equal)`);
      const changed = after.filter((t, i) => t !== before[i]).length;
      const said = await toastText(page);
      check(said.startsWith(`Replaced: ${pv.ticked} (chapters: ${changed})`), `the toast: "${said}"`);
      await clickToastAction(page);
      await page.waitForTimeout(300);
      const back = await texts(page);
      check(back.every((t, i) => t === before[i]), 'Undo gave every section back byte for byte');
    } else {
      await page.click('#modalReplace .modal-actions .tb-btn:not(.primary)');
    }

    // the em-dash preset (comma), over the whole book
    await page.selectOption('#frScope', 'book');
    await page.click('#frMore');
    await page.click('#frEmDash');
    await page.waitForSelector('#modalEmDash');
    await page.click('#btnDashShow');
    await page.waitForSelector('#modalReplace .fr-chapter');
    const dash = await page.evaluate(() => ({
      places: document.querySelectorAll('#modalReplace .fr-occ li').length,
      ticked: document.querySelectorAll('#modalReplace .fr-occ input:checked').length,
      notes: [...document.querySelectorAll('#modalReplace .fr-note')].map((n) => n.textContent),
    }));
    await page.waitForTimeout(150);
    await page.locator('#modalReplace .modal').screenshot({ path: path.join(OUT, `emdash-preview-${tag}.png`) });
    o = await noOverflow(page);
    check(o.page && !o.wide.length, `${tag}: the em-dash preview fits the window ${JSON.stringify(o)}`);
    if (full) {
      const notes = {};
      for (const n of dash.notes) notes[n] = (notes[n] || 0) + 1;
      console.log('     em-dash places', dash.places, 'ticked', dash.ticked, 'unticked notes', JSON.stringify(notes));
      const before2 = await texts(page);
      const dashesBefore = before2.reduce((a, t) => a + (t ? (t.match(/—+/g) || []).length : 0), 0);
      await page.click('#btnDoReplace');
      await page.waitForSelector('#modalReplace', { state: 'detached' });
      const after2 = await texts(page);
      const dashesAfter = after2.reduce((a, t) => a + (t ? (t.match(/—+/g) || []).length : 0), 0);
      check(dashesBefore - dashesAfter === dash.ticked, `the ticked places only: em-dash runs ${dashesBefore} → ${dashesAfter} (ticked ${dash.ticked})`);
      await clickToastAction(page);
      await page.waitForTimeout(300);
      const back2 = await texts(page);
      check(back2.every((t, i) => t === before2[i]), 'em-dash Undo gave every section back byte for byte');
    } else {
      await page.click('#modalReplace .modal-actions .tb-btn:not(.primary)');
    }
    await page.press('#frFind', 'Escape');

    // Auto-Format: its toast
    const open0 = await page.evaluate(() => document.getElementById('manuscript').beukText.read().text);
    await page.click('#btnBeautify');
    await page.waitForFunction(() => [...document.querySelectorAll('#toasts .toast')].some((x) => /^Auto-Format/.test(x.textContent || '') || /Nothing to change/.test(x.textContent || '')), null, { timeout: 15_000 });
    const af = await toastText(page);
    await page.locator('#toasts .toast').last().screenshot({ path: path.join(OUT, `autoformat-toast-${tag}.png`) });
    if (full) {
      check(/^Auto-Format: \d/.test(af), `Auto-Format's toast: "${af}"`);
      await clickToastAction(page);
      await page.waitForTimeout(300);
      const open1 = await page.evaluate(() => document.getElementById('manuscript').beukText.read().text);
      check(open1 === open0, 'Auto-Format Undo gave the chapter back exactly');
    }
    await ctx.close();
  }
}

await browser.close();
await srv.stop().catch(() => undefined);
check(errors.length === 0, `no page errors ${JSON.stringify(errors.slice(0, 3))}`);
console.log('shots in', OUT);
process.exit(facts.every((f) => f.ok) ? 0 : 1);
