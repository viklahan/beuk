#!/usr/bin/env node
/* Beuk 2.0 studio — letter spacing on chosen words (BEUK:tracking, 2026-12-10), seen in the built studio: screenshots
   of the selection bar's Spacing menu and of the Kerning popover (1280 and 390 px, Paper and Candlelight, English and
   Arabic; German at 1280 for its long labels), and the facts that go with them, measured in Chromium's own cascade:
   - the menu and the popover lie inside the window (no overflow at 390 px; mirrored in Arabic), and no label in
     either is clipped;
   - a word set Wide is spaced 0.12em in the editor and in the preview (the book's CSS, .trk-wide), and the chapter's
     stored text holds it as {trk:wide|WORD};
   - a whole paragraph set Display still breaks into lines inside its page in the preview: every line box of the spaced
     words lies inside one of the paragraph's own boxes (nothing runs past the page's text);
   - no page errors.
   Against the production build (client/next/, `npm run build` first), served as e2e/book.mjs serves it.

     CHROMIUM=<chrome>  PLAYWRIGHT_CORE=<playwright-core dir>  SHOTS=<dir>  node e2e/tracking-shots.mjs

   Exit 1 when a fact fails (each printed). */
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { startServer } from './serve.mjs';

const STUDIO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = path.resolve(STUDIO, '..');
const OUT = path.resolve(process.env.SHOTS || mkdtempSync(path.join(os.tmpdir(), 'beuk-tracking-')));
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
// the Kerning control on the writer's toolbar (Project Settings' switch, as a writer would have it)
(lantern.book.meta ||= {}).kerningToolbar = true;
const files = mkdtempSync(path.join(os.tmpdir(), 'beuk-tracking-books-'));
const lanternFile = path.join(files, 'lantern.beuk-backup.json');
writeFileSync(lanternFile, JSON.stringify(lantern));

const srv = await startServer({ repo: REPO });
const origin = srv.origin;
const browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}) });

async function studio({ width, height, theme, lang }) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, serviceWorkers: 'block' });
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
  await page.setInputFiles('#btnOpenBackup + input', lanternFile);
  await page.waitForSelector('#btnOpenBackup', { state: 'detached', timeout: 60_000 });
  await page.waitForFunction(() => document.getElementById('btnExport')?.getAttribute('aria-disabled') === null, null, { timeout: 60_000 });
  return { ctx, page };
}

/** Open the chapter at structure index 9 (desktop), then select `pick` of its stored text: [start, end]. */
async function selectIn(page, phone, pick) {
  if (!phone) {
    await page.click('#structureList .sec-item[data-index="9"]');
    await page.waitForFunction(() => /Ferry/.test(document.querySelector('#pageFlow .chapter-title')?.textContent || ''), null, { timeout: 30_000 });
  } else if (!(await page.evaluate(() => !!document.getElementById('manuscript')?.beukText))) {
    // the phone: the Structure tab, the chapter, then the Write tab
    await page.click('#mobileTabs [data-mpane="structure"]');
    await page.click('#structureList .sec-item[data-index="9"]');
    await page.click('#mobileTabs [data-mpane="center"]:not([data-mstyle])');
  }
  await page.waitForFunction(() => !!document.getElementById('manuscript')?.beukText, null, { timeout: 30_000 });
  const got = await page.evaluate((how) => {
    const host = document.getElementById('manuscript');
    const text = host.beukText.read().text;
    let s, e;
    if (how === 'word') {
      const m = /[A-Za-z]{5,}/.exec(text);
      s = m.index;
      e = s + m[0].length;
    } else {
      // the first paragraph of 300 characters or more, all of it
      let at = 0;
      for (const para of text.split('\n\n')) {
        if (para.length >= 300 && !/[{}\n#>*[|<\\]/.test(para)) { s = at; e = at + para.length; break; }
        at += para.length + 2;
      }
    }
    host.beukText.select(s, e);
    // the writer's selection: in the focused editor, scrolled into view (the bar hides for one out of view)
    host.beukEditor.view.focus();
    host.beukEditor.commands.scrollIntoView();
    return { s, e, word: text.slice(s, e) };
  }, pick);
  await page.waitForTimeout(300);
  return got;
}

const inWindow = (page, sel) => page.evaluate((q) => {
  const el = document.querySelector(q);
  if (!el) return { found: false };
  const r = el.getBoundingClientRect();
  return { found: true, inside: r.left >= -0.5 && r.right <= window.innerWidth + 0.5 && r.top >= -0.5 && r.bottom <= window.innerHeight + 0.5, page: document.scrollingElement.scrollWidth <= window.innerWidth, rect: [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)] };
}, sel);
async function shotUnion(page, sels, name) {
  const box = await page.evaluate((qs) => {
    const rs = qs.map((q) => document.querySelector(q)?.getBoundingClientRect()).filter(Boolean);
    const l = Math.max(0, Math.min(...rs.map((r) => r.left)) - 12), t = Math.max(0, Math.min(...rs.map((r) => r.top)) - 12);
    const r = Math.min(window.innerWidth, Math.max(...rs.map((x) => x.right)) + 12), b = Math.min(window.innerHeight, Math.max(...rs.map((x) => x.bottom)) + 12);
    return { x: l, y: t, width: r - l, height: b - t };
  }, sels);
  await page.screenshot({ path: path.join(OUT, name), clip: box });
}
/** letter-spacing of the first `sel`, as a share of its font size. */
const spacing = (page, sel) => page.evaluate((q) => {
  const el = document.querySelector(q);
  if (!el) return null;
  const cs = getComputedStyle(el);
  return parseFloat(cs.letterSpacing) / parseFloat(cs.fontSize);
}, sel);

for (const lang of ['', 'ar', 'de'])
  for (const theme of ['paper', 'candlelight'])
    for (const [width, height, phone] of [[1280, 900, false], [390, 844, true]]) {
      if (lang && theme === 'candlelight') continue; // Arabic: the mirrored layout, once per width
      if (lang === 'de' && phone) continue; // German: the long labels, in the popover (on the toolbar at 1280)
      const tag = `${lang || 'en'}-${theme}-${width}`;
      const { ctx, page } = await studio({ width, height, theme, lang });
      const sel = await selectIn(page, phone, 'word');
      if (!(await page.waitForSelector('#selBtnSpacing', { timeout: 15_000 }).catch(() => null))) {
        const why = await page.evaluate(() => { const ed = document.getElementById('manuscript')?.beukEditor; const s = ed && ed.state.selection; return { sel: s ? [s.from, s.to] : null, focused: !!ed && ed.view.hasFocus(), bar: !!document.getElementById('selectionToolbar'), modal: !!document.querySelector('.modal-back.open') }; });
        check(false, `${tag}: the selection bar shows its Spacing button (${JSON.stringify(why)})`);
        await page.screenshot({ path: path.join(OUT, `no-bar-${tag}.png`) });
        await ctx.close();
        continue;
      }
      await page.click('#selBtnSpacing');
      await page.waitForSelector('#selTrkMenu');
      const m = await inWindow(page, '#selTrkMenu');
      check(m.found && m.inside && m.page, `${tag}: the Spacing menu lies inside the window ${JSON.stringify(m.rect)}`);
      await shotUnion(page, ['#selectionToolbar', '#selTrkMenu'], `spacing-menu-${tag}.png`);
      const cut = await page.evaluate(() => [...document.querySelectorAll('#selTrkMenu button')].filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent.trim()));
      check(!cut.length, `${tag}: no item of the Spacing menu is clipped (${cut.join(' | ') || 'none'})`);
      await page.click('#selTrkMenu [data-trk-step="wide"]');
      await page.waitForFunction(() => !!document.querySelector('#manuscript span.trk.trk-wide'), null, { timeout: 15_000 });
      const stored = await page.evaluate(() => document.getElementById('manuscript').beukText.read().text);
      check(stored.includes('{trk:wide|' + sel.word + '}'), `${tag}: the chapter holds {trk:wide|${sel.word}}`);
      const ed = await spacing(page, '#manuscript span.trk.trk-wide');
      check(ed !== null && Math.abs(ed - 0.12) < 0.005, `${tag}: the editor spaces it 0.12em (${ed && ed.toFixed(4)})`);
      if (!phone) {
        await page.waitForFunction(() => !!document.querySelector('#pageFlow span.trk.trk-wide'), null, { timeout: 30_000 });
        const pv = await spacing(page, '#pageFlow span.trk.trk-wide');
        check(pv !== null && Math.abs(pv - 0.12) < 0.005, `${tag}: the preview spaces it 0.12em, from the book's CSS (${pv && pv.toFixed(4)})`);
      }
      // the Kerning popover
      if (phone) await page.click('#insertToolbar .tb-more, #btnToolbarMore').catch(() => undefined);
      const kb = await page.$('#btnKerning');
      if (kb && (await kb.isVisible())) {
        await kb.click();
        await page.waitForSelector('#knPop');
        const k = await inWindow(page, '#knPop');
        check(k.found && k.inside && k.page, `${tag}: the Kerning popover lies inside the window ${JSON.stringify(k.rect)}`);
        await shotUnion(page, ['#knPop'], `kerning-popover-${tag}.png`);
        const clipped = await page.evaluate(() => [...document.querySelectorAll('#knPop button, #knPop .kn-readout')].filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent.trim()));
        check(!clipped.length, `${tag}: no label in the popover is clipped (${clipped.join(' | ') || 'none'})`);
        await page.keyboard.press('Escape');
      } else {
        console.log(`note ${tag}: the Kerning button is not on screen at this width (collapsed into the toolbar's overflow); the popover is not shot here`);
      }
      if (!phone && !lang && theme === 'paper') {
        // pagination: a whole long paragraph set Display, in the preview
        const para = await selectIn(page, phone, 'para');
        check(!!para.s || para.s === 0, `a paragraph of ${para.word.length} characters to space`);
        await page.click('#selBtnSpacing');
        await page.click('#selTrkMenu [data-trk-step="display"]');
        await page.waitForFunction(() => !!document.querySelector('#pageFlow span.trk.trk-display'), null, { timeout: 30_000 });
        const lines = await page.evaluate(() => {
          const span = document.querySelector('#pageFlow span.trk.trk-display');
          const p = span.closest('p') || span.parentElement;
          const boxes = [...p.getClientRects()];
          const rects = [...span.getClientRects()].filter((r) => r.width > 0);
          const out = rects.filter((r) => !boxes.some((b) => r.left >= b.left - 1 && r.right <= b.right + 1 && r.top >= b.top - 1 && r.bottom <= b.bottom + 1));
          return { lines: rects.length, outside: out.length, ls: getComputedStyle(span).letterSpacing, fs: getComputedStyle(span).fontSize };
        });
        check(lines.lines > 1 && lines.outside === 0, `Display paragraph: ${lines.lines} line boxes, ${lines.outside} outside the paragraph's own boxes (letter-spacing ${lines.ls} at ${lines.fs})`);
        // turn the preview's pages until the spaced paragraph is on the one shown
        for (let i = 0; i < 12; i++) {
          const inside = await page.evaluate(() => { const r = document.querySelector('#pageFlow span.trk.trk-display')?.getBoundingClientRect(); const f = document.getElementById('deviceFrame').getBoundingClientRect(); return !!r && r.left >= f.left && r.right <= f.right; });
          if (inside) break;
          await page.click('#btnNextPage');
          await page.waitForTimeout(500);
        }
        await page.screenshot({ path: path.join(OUT, 'preview-display-paragraph-1280.png'), clip: await page.evaluate(() => { const r = document.getElementById('deviceFrame').getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height }; }) });
      }
      await ctx.close();
    }

check(!errors.length, `no page errors (${errors.join(' | ') || 'none'})`);
await browser.close();
await srv.stop().catch(() => undefined);
console.log('shots: ' + OUT);
process.exit(facts.every((f) => f.ok) ? 0 : 1);
