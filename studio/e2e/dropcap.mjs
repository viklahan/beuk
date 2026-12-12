#!/usr/bin/env node
/* Beuk — the drop cap spans the lines its setting says (BEUK:dropcapheight; V 2026-12-01: "yes fix the drop cap
   height"), measured in Chromium AND WebKit, every theme in the Style tab's gallery x depths 2, 3 and 4.

     CHROMIUM=<chrome>  PLAYWRIGHT_CORE=<playwright-core dir>  [OUT=<dir>]  [BEUK_REPO=<checkout>]  node e2e/dropcap.mjs
     (BEUK_REPO: the checkout whose client/ is served, default this one: the "before" table is this script run on main)

   Per theme and depth, 1.0's own code (client/index.html, the sample book wearing the theme at that depth) writes the
   book stylesheet (buildBookCss, as the EPUB carries it) and chapter one (sectionHtml, as the EPUB's chapter file);
   each engine sets them in the theme's own faces (client/assets/fonts/fonts.css, the files DROPCAP_METRICS was read
   from) in a 30em column at the theme's size, and the paragraph's lines are read from the boxes drawn:
     beside   how many of the paragraph's lines are set beside the cap (each line's first word starts past it)
     spans    where the cap's baseline sits, in lines: 1 + (cap baseline - line 1's baseline) / line pitch
              (each baseline read from a zero-size inline-block placed on it)
     box      the float's margin box, in line pitches
   A depth passes when beside = N and |spans - N| <= 0.15. Also a right-to-left book (language ar) whose first
   paragraph opens on a Latin letter: the cap floats right and the lines beside it start before it.
   Exit 1 when any fails (each printed); writes dropcap.json and dropcap.md to OUT. */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ONE, startServer } from './serve.mjs';

const STUDIO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = path.resolve(process.env.BEUK_REPO || path.resolve(STUDIO, '..'));
const OUT = path.resolve(process.env.OUT || mkdtempSync(path.join(os.tmpdir(), 'beuk-dropcap-')));
mkdirSync(OUT, { recursive: true });
const DEPTHS = [2, 3, 4];
const TOL = 0.15;

/* in the page: the drop cap's paragraph, read from its boxes; probes placed and taken away again */
export const DROPCAP_MEASURE = function measure() {
  const p = document.querySelector('p.has-dropcap');
  const dc = p && p.querySelector('.dropcap');
  if (!dc) return { error: 'no drop cap' };
  const lh = parseFloat(getComputedStyle(p).lineHeight);
  const rtl = getComputedStyle(p).direction === 'rtl';
  const words = [];
  const tw = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
  for (let t; (t = tw.nextNode());) {
    if (dc.contains(t)) continue;
    const re = /\S+/g;
    for (let m; (m = re.exec(t.nodeValue));) {
      const rg = document.createRange();
      rg.setStart(t, m.index); rg.setEnd(t, m.index + m[0].length);
      // every piece of the word: a word hyphenated over two lines starts the second with its tail
      Array.from(rg.getClientRects()).filter((r) => r.width > 0).forEach((r, k) => words.push({ node: t, off: m.index, top: r.top, left: r.left, right: r.right, tail: k > 0 }));
    }
  }
  const lines = [];
  for (const w of words) {
    const last = lines[lines.length - 1];
    if (!last || Math.abs(w.top - last.top) > lh / 2) lines.push({ top: w.top, first: w.tail ? null : w, left: w.left, right: w.right });
    else { last.left = Math.min(last.left, w.left); last.right = Math.max(last.right, w.right); if (!last.first && !w.tail) last.first = w; }
  }
  const dr = dc.getBoundingClientRect();
  const mb = parseFloat(getComputedStyle(dc).marginBottom) || 0;
  const past = (l) => (rtl ? l.right <= dr.left + 1 : l.left >= dr.right - 1);
  let beside = 0;
  while (beside < lines.length && past(lines[beside])) beside++;
  // the baselines: a zero-size inline-block's box sits on its line's baseline
  const probe = () => { const s = document.createElement('span'); s.setAttribute('style', 'display:inline-block;width:0;height:0;margin:0;padding:0;border:0'); return s; };
  const placed = [];
  const capProbe = probe();
  dc.appendChild(capProbe);
  placed.push(capProbe);
  const want = lines.slice(0, 6);
  const base = new Array(want.length);
  for (let k = want.length - 1; k >= 0; k--) {
    const w = want[k].first;
    if (!w) continue; // a line that starts with a hyphenated tail and holds no other word: no probe
    const rest = w.off > 0 ? w.node.splitText(w.off) : w.node;
    const pr = probe();
    rest.parentNode.insertBefore(pr, rest);
    placed.push(pr);
    base[k] = pr;
  }
  const capBase = capProbe.getBoundingClientRect().top;
  const bases = base.map((pr) => (pr ? pr.getBoundingClientRect().top : null));
  for (const pr of placed) pr.remove();
  p.normalize();
  const cs = getComputedStyle(dc);
  return {
    lh, float: cs.float, fontSize: cs.fontSize, family: cs.fontFamily.split(',')[0], lines: lines.length, beside,
    box: Math.round(((dr.height + mb) / lh) * 100) / 100,
    spans: Math.round((1 + (capBase - bases[0]) / lh) * 100) / 100,
    pitch: bases[1] != null ? Math.round((bases[1] - bases[0]) * 100) / 100 : null,
  };
};

async function main() {
  const pw = await import(process.env.PLAYWRIGHT_CORE ? pathToFileURL(path.join(process.env.PLAYWRIGHT_CORE, 'index.mjs')).href : 'playwright-core');
  const lib = pw.chromium ? pw : pw.default;
  const srv = await startServer({ repo: REPO });
  const chromium = await lib.chromium.launch({ headless: true, ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}) });
  const webkit = await lib.webkit.launch({ headless: true });
  const results = [];
  const failures = [];
  try {
    // 1.0's page, for the stylesheet and the chapter (chromium; the text is the same for every engine)
    const one = await (await chromium.newContext({ serviceWorkers: 'block' })).newPage();
    await one.goto(srv.origin + ONE);
    await one.waitForFunction(() => typeof applyBookDoc === 'function' && typeof buildSampleBook === 'function' && typeof PRESETS !== 'undefined', null, { timeout: 60_000 });
    const presets = await one.evaluate(() => PRESETS.map((p) => ({ id: p.id, theme: p.theme })));
    const cases = [];
    for (const pr of presets) for (const d of DEPTHS) cases.push({ id: pr.id, depth: d, theme: { ...pr.theme, dropDepth: d }, lang: 'en' });
    // right to left: an Arabic book whose chapter opens on a Latin letter, the default theme at depth 3
    cases.push({ id: 'rtl-' + presets[0].id, depth: 3, theme: { ...presets[0].theme, dropDepth: 3 }, lang: 'ar' });
    for (const c of cases) {
      const made = await one.evaluate(({ theme, lang }) => {
        const doc = buildSampleBook();
        doc.theme = JSON.parse(JSON.stringify(theme));
        doc.meta.language = lang;
        applyBookDoc(doc);
        const ch = state.sections.find((s) => s.type === 'chapter');
        return { css: buildBookCss(''), html: sectionHtml(ch, true, true, { skipPlate: true }), size: theme.fontSize, rtl: lang === 'ar' };
      }, c);
      for (const [name, browser] of [['chromium', chromium], ['webkit', webkit]]) {
        const ctx = await browser.newContext({ viewport: { width: 900, height: 1200 }, deviceScaleFactor: 1 });
        const page = await ctx.newPage();
        await page.goto(srv.origin + '/dropcap-measure-blank'); // any same-origin document (a 404 is one): the fonts load from this origin
        await page.setContent('<!DOCTYPE html><html lang="' + (made.rtl ? 'ar' : 'en') + '"' + (made.rtl ? ' dir="rtl"' : '') + '><head><meta charset="utf-8"/><link rel="stylesheet" href="/assets/fonts/fonts.css"/><link rel="stylesheet" href="/assets/fonts/fonts-display.css"/><style>' + made.css +
          '\nhtml { font-size: ' + made.size + 'px; } body { margin: 24px; width: 30em; background: #fff; color: #000; }</style></head><body>' + made.html + '</body></html>', { waitUntil: 'load' });
        await page.evaluate(async () => { await document.fonts.ready; for (const f of document.fonts) if (f.status === 'unloaded') await f.load().catch(() => undefined); await document.fonts.ready; });
        // the faces the theme names must be the ones drawn (else the metrics are not the drawn faces')
        const loaded = await page.evaluate((th) => [th.bodyFont, th.headFont].map((f) => ({ f, ok: document.fonts.check('16px "' + f + '"') })), c.theme);
        const m = await page.evaluate(`(${DROPCAP_MEASURE.toString()})()`);
        const shot = path.join(OUT, `${c.id}-d${c.depth}-${name}.png`);
        const box = await page.locator('p.has-dropcap').boundingBox();
        if (box) await page.screenshot({ path: shot, clip: { x: Math.max(0, box.x - 12), y: Math.max(0, box.y - 12), width: Math.min(880, box.width + 24), height: Math.min(420, box.height + 24) } });
        await ctx.close();
        const sideOk = c.lang === 'ar' ? m.float === 'right' : m.float === 'left';
        const ok = !m.error && sideOk && m.beside === c.depth && Math.abs(m.spans - c.depth) <= TOL && loaded.every((x) => x.ok);
        results.push({ theme: c.id, depth: c.depth, engine: name, ok, ...m, faces: loaded, shot });
        const line = `${ok ? 'ok  ' : 'FAIL'} ${c.id} depth ${c.depth} ${name}: ${m.error || `${m.beside} line(s) beside the cap, its baseline on line ${m.spans} (box ${m.box} lines), float ${m.float}, ${m.fontSize} ${m.family}`}; faces ${loaded.map((x) => x.f + (x.ok ? '' : ' NOT LOADED')).join(', ')}`;
        console.log(line);
        if (!ok) failures.push(line);
      }
    }
  } finally {
    await chromium.close();
    await webkit.close();
    await srv.stop().catch(() => undefined);
  }
  writeFileSync(path.join(OUT, 'dropcap.json'), JSON.stringify(results, null, 1) + '\n');
  const ids = [...new Set(results.map((r) => r.theme))];
  const md = ['| theme | ' + DEPTHS.flatMap((d) => ['chromium', 'webkit'].map((e) => `${d} ${e}`)).join(' | ') + ' |', '|---|' + DEPTHS.flatMap(() => ['---', '---']).join('|') + '|'];
  for (const id of ids) md.push(`| ${id} | ` + DEPTHS.flatMap((d) => ['chromium', 'webkit'].map((e) => { const r = results.find((x) => x.theme === id && x.depth === d && x.engine === e); return r ? `${r.spans} / ${r.beside}${r.ok ? '' : ' ✗'}` : '–'; })).join(' | ') + ' |');
  writeFileSync(path.join(OUT, 'dropcap.md'), md.join('\n') + '\n');
  console.log('\n' + md.join('\n'));
  console.log(`\n${failures.length ? 'FAILED' : 'PASSED'}: ${failures.length} of ${results.length} failing; output in ${OUT}`);
  process.exit(failures.length ? 1 : 0);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
