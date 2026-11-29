#!/usr/bin/env node
/**
 * The book viewer's early gate (plan 2026-11-28-book-viewer, Task 1): approach A — live print pages folded with
 * clip-path and transform, plus the shading bands — must turn at 60 fps on the real sample book before anything else
 * is built. The thresholds are thresholds.json, fixed by the plan and never loosened.
 *
 *   node tools/book-viewer-gate/run.mjs [--headed] [--variant will-change|contain-strict] [--out result.json]
 *        [--lock <suite lock dir>] [--lock-owner bv-gate]
 *   node tools/book-viewer-gate/run.mjs --trial [--reps 1] [--configs 0,2]   (a harness check: never a result)
 *
 * It serves client/ statically (as tools/page-selfchecks/run.mjs does) plus the viewer's own modules: /__viewer/<name>
 * [.js] is studio/src/viewer/<name>.ts type-stripped (node:module stripTypeScriptTypes), /__viewer/viewer.css is
 * studio/src/styles/viewer.css, /__gate/page.mjs is page.mjs. Per config it opens 1.0's index.html, loads the sample
 * book (#btnSampleStory), waits 6 s, checks 1.0's buildPrintViewModel and pivPageEl are there (else exit 3), injects
 * page.mjs and drives window.__gate.
 *
 * THE METHOD (preflight ruling P1; printed in the JSON as `method`):
 *  - The motion window opens after begin() has inserted the layers and two frames have been committed, and closes one
 *    frame after the last draw() (that frame shows the last draw); end() and the settle come after it. LayoutCount
 *    (CDP Performance.getMetrics, Performance.enable first) is read at both edges. ready() (the destination's pages
 *    built and laid out), begin() and end() are timed and reported apart.
 *  - Before each block (key, drag, peek) a 1000 ms control window with frames running and nothing moving is read the
 *    same way: it must show 0 layouts, or the config is VOID (the page itself is laying out, so a motion's count would
 *    not be the motion's).
 *  - Key turns: 3 warm-up turns (forward, back, forward), excluded; then 10 forward and 10 back. Drags: 4 (forward,
 *    back, forward, back). Peeks: 4 (forward bottom and top, back bottom and top). Cold spread builds: 6.
 *  - Statistics per motion kind per config, over all that kind's requestAnimationFrame intervals, each motion's first
 *    interval excluded (reported as firstFrameMs). p95 is nearest-rank (the ⌈0.95·n⌉-th smallest); over 6 builds it is
 *    the largest. A long frame is one over longFrameMs.
 *  - The idle frame interval is measured and reported (the refresh the run actually had). Flags against background
 *    and occlusion throttling are passed. The browser's executable, headless mode, version and GPU renderer are
 *    recorded. A headed config whose window does not fit on a screen is reported as such and not run.
 *  - Every config runs twice (--reps 2); a config passes only when both runs pass, and the table shows both.
 *
 * THE QUIET MACHINE (ruling P2). A measurement under load is not a result, so the gate says VOID — never PASS or FAIL
 * — unless: the shared suite lock directory (--lock, or env BEUK_SUITE_LOCK) exists and its owner.txt names this run
 * (--lock-owner, default "bv-gate"); ≥ 3.5 GB is free before each config's browser starts; no other vitest,
 * node --test, vite build, e2e/self-checks run, or harness-launched Chromium/headless shell is running (by command
 * line, this run's own process tree aside), checked before and after each config; the machine's CPU is under 15% over
 * 10 s before the first config; and during each config the CPU used by processes outside this run's own tree stays
 * under 15% (Win32_Process times, sampled at the config's start and end). VOID exits 4.
 *
 * Exit: 0 every config passed both runs; 1 a config failed (on a quiet machine); 3 1.0's globals are missing;
 * 4 VOID (the machine was not quiet, or --trial); 5 a headed config could not run (does not fit a screen); 2 an error.
 *
 * Needs playwright-core: PLAYWRIGHT_CORE=<path to the playwright-core package> (else imported by name), and
 * optionally CHROMIUM=<path to a Chromium executable> (else Playwright's own for the mode).
 */
import { execFileSync } from 'node:child_process';
import { createReadStream, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { stripTypeScriptTypes } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(here, '..', '..');
const CLIENT = path.join(REPO, 'client');
const VIEWER = path.join(REPO, 'studio', 'src', 'viewer');
const VIEWER_CSS = path.join(REPO, 'studio', 'src', 'styles', 'viewer.css');
const argv = process.argv.slice(2);
const flag = (name) => argv.includes('--' + name);
const arg = (name, fallback) => { const i = argv.indexOf('--' + name); return i !== -1 && argv[i + 1] ? argv[i + 1] : fallback; };
const headed = flag('headed');
const trial = flag('trial');
const variant = arg('variant', '');
const outPath = arg('out', '');
const lockDir = arg('lock', process.env.BEUK_SUITE_LOCK || '');
const lockOwner = arg('lock-owner', 'bv-gate');
/* ruling P1: every config twice. --reps 1 is one measurement (V's scope change of 2026-11-29); the table says so. */
const reps = Math.max(1, Number(arg('reps', 2)) || 2);
const TH = JSON.parse(readFileSync(path.join(here, 'thresholds.json'), 'utf8'));
const configIdx = trial && arg('configs', '') ? arg('configs', '').split(',').map(Number) : TH.configs.map((_, i) => i);
if (variant && !['will-change', 'contain-strict'].includes(variant)) { console.error('unknown --variant ' + variant); process.exit(2); }

const QUIET = { freeGBMin: 3.5, cpuPctMax: 15, cpuWindowMs: 10000 };
const FLAGS = ['--disable-features=CalculateNativeWinOcclusion', '--disable-renderer-backgrounding', '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows'];
const METHOD = {
  window: 'opens after begin() and two committed frames; closes one frame after the last draw(); ready/begin/end timed apart',
  control: '1000 ms idle window before each block; must show 0 layouts, else VOID',
  warmup: '3 key turns (fwd, back, fwd), excluded',
  motions: { key: '10 fwd + 10 back, 420 ms ease-in-out, lift pageH*0.16*sin(pi e)', drag: '4 (fwd, back, fwd, back), pointer sampled at 60 Hz across 75% of the spread over 600 ms, released (ease-out)', peek: '4 (fwd bottom/top, back bottom/top), 260 ms in + 220 ms out', build: '6 cold spreads (pivPageEl both pages, mounted hidden, laid out)' },
  stats: 'per kind per config over all rAF intervals, each motion\'s first interval excluded (firstFrameMs); p95 nearest-rank; long = interval > longFrameMs',
  reps: 'every config twice; PASS needs both',
  flags: FLAGS,
  quiet: { ...QUIET, lockOwner, cpuDuringRun: 'CPU of processes outside this run\'s own tree, Win32_Process times at config start and end' },
};

/* ---------- the machine ---------- */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freeGB = () => Math.round((os.freemem() / 2 ** 30) * 100) / 100;
const cpuTimes = () => os.cpus().reduce((a, c) => { const t = c.times; a.busy += t.user + t.nice + t.sys + t.irq; a.all += t.user + t.nice + t.sys + t.irq + t.idle; return a; }, { busy: 0, all: 0 });
async function cpuPct(ms) {
  const a = cpuTimes();
  await sleep(ms);
  const b = cpuTimes();
  return Math.round(((b.busy - a.busy) / Math.max(1, b.all - a.all)) * 1000) / 10;
}
function processes() {
  const ps = 'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,CommandLine,KernelModeTime,UserModeTime | ConvertTo-Json -Compress';
  const out = execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, windowsHide: true });
  return JSON.parse(out).map((p) => ({ pid: p.ProcessId, ppid: p.ParentProcessId, name: String(p.Name || ''), cmd: String(p.CommandLine || ''), t: Number(p.KernelModeTime || 0) + Number(p.UserModeTime || 0) }));
}
function ownTree(list) {
  const kids = new Map();
  for (const p of list) { if (!kids.has(p.ppid)) kids.set(p.ppid, []); kids.get(p.ppid).push(p.pid); }
  const own = new Set([process.pid]);
  const stack = [process.pid];
  while (stack.length) for (const k of kids.get(stack.pop()) || []) if (!own.has(k)) { own.add(k); stack.push(k); }
  const byPid = new Map(list.map((p) => [p.pid, p]));
  const up = new Set();
  for (let p = byPid.get(process.pid); p && !up.has(p.ppid) && p.ppid !== p.pid; p = byPid.get(p.ppid)) up.add(p.ppid);
  return { own, up };
}
const HEAVY_NODE = /vitest|(?:^|\s)--test(?:\s|=|$)|vite(?:\.js)?["']?\s+build|e2e[\\/](?:book|shell)\.mjs|page-selfchecks[\\/]run\.mjs|book-viewer-gate[\\/]run\.mjs/;
const HEADLESS = /ms-playwright|chrome-headless-shell|--headless|--remote-debugging-pipe/;
function foreignHeavy(list) {
  const { own, up } = ownTree(list);
  return list.filter((p) => !own.has(p.pid) && !up.has(p.pid) && (
    (/^node(?:\.exe)?$/i.test(p.name) && HEAVY_NODE.test(p.cmd)) || (/chrome|headless/i.test(p.name) && HEADLESS.test(p.cmd))
  )).map((p) => p.pid + ' ' + p.name + ' ' + p.cmd.slice(0, 200));
}
function foreignCpuPct(before, after, wallMs) {
  const { own } = ownTree(after);
  const t0 = new Map(before.map((p) => [p.pid, p.t]));
  let sum = 0;
  for (const p of after) {
    if (p.pid === 0 || own.has(p.pid)) continue;
    sum += Math.max(0, p.t - (t0.get(p.pid) ?? 0));
  }
  return Math.round((sum / 1e4 / Math.max(1, wallMs * os.cpus().length)) * 1000) / 10; /* 100 ns units → ms */
}
function lockState() {
  if (!lockDir) return { ok: false, why: 'no lock named (--lock or BEUK_SUITE_LOCK)' };
  const f = path.join(lockDir, 'owner.txt');
  if (!existsSync(lockDir) || !existsSync(f)) return { ok: false, why: 'the suite lock is not held (' + lockDir + ')' };
  const owner = readFileSync(f, 'utf8').trim();
  return owner.includes(lockOwner) ? { ok: true, owner } : { ok: false, why: 'the suite lock is held by someone else: ' + owner };
}
function screens() {
  try {
    const ps = 'Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.Screen]::AllScreens | ForEach-Object { [pscustomobject]@{ name = $_.DeviceName; primary = $_.Primary; x = $_.WorkingArea.X; y = $_.WorkingArea.Y; w = $_.WorkingArea.Width; h = $_.WorkingArea.Height } } | ConvertTo-Json -Compress';
    const v = JSON.parse(execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', windowsHide: true }));
    return Array.isArray(v) ? v : [v];
  } catch (e) { return []; }
}
function display() {
  try {
    const ps = 'Get-CimInstance Win32_VideoController | Select-Object Name,CurrentHorizontalResolution,CurrentVerticalResolution,CurrentRefreshRate | ConvertTo-Json -Compress';
    const v = JSON.parse(execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', windowsHide: true }));
    return (Array.isArray(v) ? v : [v]).map((d) => ({ name: d.Name, w: d.CurrentHorizontalResolution, h: d.CurrentVerticalResolution, hz: d.CurrentRefreshRate }));
  } catch (e) { return []; }
}

/* ---------- the server ---------- */
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.wasm': 'application/wasm', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg' };
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const send = (type, body) => { res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' }); res.end(body); };
  if (u.pathname === '/__viewer/viewer.css') { send('text/css', readFileSync(VIEWER_CSS)); return; }
  const vm = /^\/__viewer\/([a-zA-Z]+)(?:\.js)?$/.exec(u.pathname);
  if (vm) {
    const f = path.join(VIEWER, vm[1] + '.ts');
    if (!existsSync(f)) { res.writeHead(404).end(); return; }
    send('text/javascript', stripTypeScriptTypes(readFileSync(f, 'utf8'), { mode: 'strip', sourceUrl: f }));
    return;
  }
  if (u.pathname === '/__gate/page.mjs') { send('text/javascript', readFileSync(path.join(here, 'page.mjs'))); return; }
  let p = path.normalize(path.join(CLIENT, decodeURIComponent(u.pathname)));
  if (!p.startsWith(CLIENT)) { res.writeHead(403).end(); return; }
  if (existsSync(p) && statSync(p).isDirectory()) p = path.join(p, 'index.html');
  if (!existsSync(p)) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' });
  createReadStream(p).pipe(res);
});

/* ---------- statistics ---------- */
const r2 = (v) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : v);
function nearestRank(xs, q) { if (!xs.length) return NaN; const s = [...xs].sort((a, b) => a - b); return s[Math.max(0, Math.ceil(q * s.length) - 1)]; }
function kindStats(motions) {
  const iv = motions.flatMap((m) => m.intervals.slice(1));
  const n = iv.length;
  return {
    motions: motions.length, frames: n,
    meanMs: r2(n ? iv.reduce((a, b) => a + b, 0) / n : NaN),
    p95Ms: r2(nearestRank(iv, 0.95)),
    longShare: n ? Math.round((iv.filter((x) => x > TH.longFrameMs).length / n) * 10000) / 10000 : NaN,
    worstMs: r2(n ? Math.max(...iv) : NaN),
    layouts: motions.reduce((a, m) => a + m.layouts, 0),
    firstFrameMsMax: r2(Math.max(...motions.map((m) => m.intervals[0] ?? 0))),
    readyMsMax: r2(Math.max(...motions.map((m) => m.readyMs))), beginMsMax: r2(Math.max(...motions.map((m) => m.beginMs))), endMsMax: r2(Math.max(...motions.map((m) => m.endMs))),
  };
}
function kindFails(s) {
  const f = [];
  if (!(s.frames > 0)) f.push('no frames');
  if (!(s.meanMs <= TH.meanFrameMsMax)) f.push('mean ' + s.meanMs + ' > ' + TH.meanFrameMsMax);
  if (!(s.p95Ms <= TH.p95FrameMsMax)) f.push('p95 ' + s.p95Ms + ' > ' + TH.p95FrameMsMax);
  if (!(s.longShare <= TH.longFrameShareMax)) f.push('long ' + s.longShare + ' > ' + TH.longFrameShareMax);
  if (!(s.worstMs <= TH.worstFrameMsMax)) f.push('worst ' + s.worstMs + ' > ' + TH.worstFrameMsMax);
  if (!(s.layouts <= TH.layoutsDuringMotionMax)) f.push('layouts ' + s.layouts + ' > ' + TH.layoutsDuringMotionMax);
  return f;
}

/* ---------- one config ---------- */
async function runConfig(chromium, cfg, rep, base) {
  const res = { rep, config: cfg, mode: headed ? 'headed' : 'headless', variant: variant || 'none', status: '', void: [], fails: [], machine: {} };
  /* free memory first: the process snapshot below runs a PowerShell, whose own memory would be counted against the
     machine for a moment after it exits (measured: 3.64 GB before it, 3.43 GB just after) */
  res.machine.freeGBAtStart = freeGB();
  const before = processes();
  const heavy0 = foreignHeavy(before);
  if (!trial && res.machine.freeGBAtStart < QUIET.freeGBMin) res.void.push('free memory ' + res.machine.freeGBAtStart + ' GB < ' + QUIET.freeGBMin);
  if (heavy0.length) res.void.push('other heavy runs at the start: ' + heavy0.join(' | '));
  const lk = lockState();
  if (!trial && !lk.ok) res.void.push(lk.why);
  if (res.void.length && !trial) { res.status = 'VOID'; return res; }
  const t0 = Date.now(), cpu0 = cpuTimes();
  const launch = { headless: !headed, args: FLAGS, ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}) };
  const browser = await chromium.launch(launch);
  let minFree = res.machine.freeGBAtStart;
  try {
    /* what actually runs: the browser process and its GPU process, by command line (this run's own tree) */
    const mine = processes(), { own } = ownTree(mine);
    const ours = mine.filter((p) => own.has(p.pid) && /chrome|headless/i.test(p.name));
    const main = ours.find((p) => !/--type=/.test(p.cmd)), gpuProc = ours.find((p) => /--type=gpu-process/.test(p.cmd));
    res.browser = {
      version: browser.version(), headless: headed ? 'headed' : 'headless',
      executable: main ? (/^"([^"]+)"/.exec(main.cmd) || [, main.cmd.split(' ')[0]])[1] : 'not found',
      gpuProcessFlags: gpuProc ? (gpuProc.cmd.match(/--(?:use-gl|use-angle|disable-gpu[\w-]*|enable-unsafe-swiftshader|use-gpu-in-tests|headless)[=\w-]*/g) || []).join(' ') : 'no gpu process found',
    };
    const context = await browser.newContext({ viewport: { width: cfg.w, height: cfg.h }, deviceScaleFactor: cfg.dpr });
    const page = await context.newPage();
    page.on('dialog', (d) => d.dismiss().catch(() => {}));
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e && e.message ? e.message : e).slice(0, 300)));
    await page.goto(base + 'index.html', { waitUntil: 'load', timeout: 180000 });
    await page.waitForSelector('#btnSampleStory', { state: 'attached', timeout: 120000 });
    await page.evaluate(async () => { document.getElementById('btnSampleStory').click(); await new Promise((r) => setTimeout(r, 6000)); });
    const globals = await page.evaluate(() => ({ model: typeof buildPrintViewModel, pageEl: typeof pivPageEl }));
    if (globals.model !== 'function' || globals.pageEl !== 'function') {
      res.status = 'NO-GLOBALS'; res.fails.push('1.0 page globals missing: buildPrintViewModel ' + globals.model + ', pivPageEl ' + globals.pageEl);
      return res;
    }
    await page.addScriptTag({ type: 'module', url: base + '__gate/page.mjs' + (variant ? '?variant=' + variant : '') });
    await page.waitForFunction(() => window.__gate, null, { timeout: 120000 });
    res.info = await page.evaluate(() => window.__gate.info());
    if (!res.info.leafCssLoaded) res.fails.push('viewer.css did not load');
    if (headed) {
      const w = res.info.window, sc = screens();
      const on = sc.find((s) => w.screenX >= s.x && w.screenY >= s.y && w.screenX + w.outerW <= s.x + s.w && w.screenY + w.outerH <= s.y + s.h);
      res.machine.screens = sc;
      res.machine.windowOn = on ? on.name : null;
      if (!on) { res.status = 'DOES-NOT-FIT'; res.fails.push('the headed window (' + w.outerW + 'x' + w.outerH + ' at ' + w.screenX + ',' + w.screenY + ') does not fit on a screen; not run off-screen'); return res; }
    }
    const cdp = await context.newCDPSession(page);
    await cdp.send('Performance.enable');
    const layouts = async () => { const m = await cdp.send('Performance.getMetrics'); const g = (n) => (m.metrics.find((x) => x.name === n) || {}).value || 0; return { layout: g('LayoutCount'), style: g('RecalcStyleCount') }; };
    const control = async (label) => {
      const a = await layouts();
      const r = await page.evaluate(() => window.__gate.idle(1000));
      const b = await layouts();
      return { label, layouts: b.layout - a.layout, styles: b.style - a.style, intervals: r.intervals };
    };
    const motion = async (kind, dir, corner) => {
      const prep = await page.evaluate(([k, d, c]) => window.__gate.prepare(k, d, c), [kind, dir, corner]);
      const a = await layouts();
      const r = await page.evaluate(() => window.__gate.run());
      const b = await layouts();
      const fin = await page.evaluate(() => window.__gate.finish());
      return { kind, dir, corner: corner || '', intervals: r.intervals, layouts: b.layout - a.layout, styles: b.style - a.style, readyMs: prep.readyMs, beginMs: prep.beginMs, endMs: fin.endMs, residual: fin.residual, spread: fin.spread, samples: r.samples, progress: r.progress, releaseMs: r.releaseMs };
    };
    const controls = [], all = { key: [], drag: [], peek: [] }, warm = [];
    controls.push(await control('before key'));
    for (const d of [1, -1, 1]) warm.push(await motion('key', d));
    for (let i = 0; i < 10; i++) all.key.push(await motion('key', 1));
    for (let i = 0; i < 10; i++) all.key.push(await motion('key', -1));
    controls.push(await control('before drag'));
    for (const d of [1, -1, 1, -1]) all.drag.push(await motion('drag', d));
    controls.push(await control('before peek'));
    for (const [d, c] of [[1, 'bottom'], [1, 'top'], [-1, 'bottom'], [-1, 'top']]) all.peek.push(await motion('peek', d, c));
    minFree = Math.min(minFree, freeGB());
    const cold = await page.evaluate(() => window.__gate.cold());
    const builds = [];
    for (const s of cold.slice(0, 6)) builds.push({ spread: s, ...(await page.evaluate((x) => window.__gate.build(x), s)) });
    const idleIv = controls.flatMap((c) => c.intervals.slice(1));
    res.idle = { meanMs: r2(idleIv.reduce((a, b) => a + b, 0) / Math.max(1, idleIv.length)), hz: r2(1000 / (idleIv.reduce((a, b) => a + b, 0) / Math.max(1, idleIv.length))), p95Ms: r2(nearestRank(idleIv, 0.95)) };
    res.controls = controls.map((c) => ({ label: c.label, layouts: c.layouts, styles: c.styles, frames: c.intervals.length }));
    res.kinds = { key: kindStats(all.key), drag: kindStats(all.drag), peek: kindStats(all.peek) };
    res.warmup = warm.map((m) => ({ dir: m.dir, frames: m.intervals.length, worstMs: r2(Math.max(...m.intervals)), layouts: m.layouts }));
    res.drags = all.drag.map((m) => ({ dir: m.dir, samples: m.samples, progress: r2(m.progress), releaseMs: r2(m.releaseMs), spread: m.spread }));
    res.builds = { ms: builds.map((b) => r2(b.ms)), p95Ms: r2(nearestRank(builds.map((b) => b.ms), 0.95)), spreads: builds.map((b) => b.spread) };
    const residual = [...all.key, ...all.drag, ...all.peek].flatMap((m) => m.residual);
    res.residual = residual.length ? residual.slice(0, 10) : 'none';
    res.pageErrors = errors.slice(0, 10);
    for (const c of controls) if (c.layouts > 0) res.void.push('control window "' + c.label + '" showed ' + c.layouts + ' layouts with nothing moving');
    for (const [k, s] of Object.entries(res.kinds)) for (const f of kindFails(s)) res.fails.push(k + ': ' + f);
    if (!(res.builds.p95Ms <= TH.spreadBuildP95MsMax)) res.fails.push('spread build p95 ' + res.builds.p95Ms + ' > ' + TH.spreadBuildP95MsMax);
    if (builds.length < 6) res.fails.push('only ' + builds.length + ' cold builds');
    if (res.residual !== TH.residualStyleOnSettledPages) res.fails.push('residual style on settled pages');
    await context.close();
  } finally {
    await browser.close();
  }
  const wall = Date.now() - t0, cpu1 = cpuTimes();
  const after = processes();
  res.machine.foreignCpuPct = foreignCpuPct(before, after, wall);
  res.machine.totalCpuPct = Math.round(((cpu1.busy - cpu0.busy) / Math.max(1, cpu1.all - cpu0.all)) * 1000) / 10;
  res.machine.minFreeGB = Math.min(minFree, freeGB());
  res.machine.wallMs = wall;
  const heavy1 = foreignHeavy(after);
  if (heavy1.length) res.void.push('other heavy runs at the end: ' + heavy1.join(' | '));
  if (res.machine.foreignCpuPct >= QUIET.cpuPctMax) res.void.push('CPU outside this run ' + res.machine.foreignCpuPct + '% ≥ ' + QUIET.cpuPctMax + '% during the config');
  if (trial) res.void.push('trial run: not a result');
  res.status = res.status || (res.void.length ? 'VOID' : res.fails.length ? 'FAIL' : 'PASS');
  return res;
}

/* ---------- main ---------- */
const startedAt = new Date().toISOString();
const pre = { freeGB: freeGB(), lock: lockState(), display: display() };
const preHeavy = foreignHeavy(processes());
const preVoid = [];
if (!trial) {
  if (!pre.lock.ok) preVoid.push(pre.lock.why);
  if (pre.freeGB < QUIET.freeGBMin) preVoid.push('free memory ' + pre.freeGB + ' GB < ' + QUIET.freeGBMin);
  if (preHeavy.length) preVoid.push('other heavy runs: ' + preHeavy.join(' | '));
  if (!preVoid.length) {
    pre.cpuPct10s = await cpuPct(QUIET.cpuWindowMs);
    if (pre.cpuPct10s >= QUIET.cpuPctMax) preVoid.push('CPU ' + pre.cpuPct10s + '% ≥ ' + QUIET.cpuPctMax + '% over 10 s');
  }
}
console.log('book viewer gate: ' + (headed ? 'headed' : 'headless') + (variant ? ', variant ' + variant : '') + (trial ? ', TRIAL (not a result)' : '') + ' — ' + startedAt);
console.log('machine before: ' + JSON.stringify({ ...pre, heavy: preHeavy }));
if (preVoid.length) {
  console.log('VOID — the machine is not quiet: ' + preVoid.join('; '));
  if (outPath) writeFileSync(outPath, JSON.stringify({ startedAt, status: 'VOID', pre, preVoid, method: METHOD, thresholds: TH }, null, 1));
  process.exit(4);
}

await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = 'http://127.0.0.1:' + server.address().port + '/';
const pw = await import(process.env.PLAYWRIGHT_CORE ? pathToFileURL(path.join(process.env.PLAYWRIGHT_CORE, 'index.mjs')).href : 'playwright-core');
const chromium = pw.chromium || pw.default.chromium;
const results = [];
let code = 0;
try {
  for (let rep = 1; rep <= reps; rep++) {
    for (const i of configIdx) {
      const cfg = TH.configs[i];
      let r;
      try { r = await runConfig(chromium, cfg, rep, base); }
      catch (e) { r = { rep, config: cfg, mode: headed ? 'headed' : 'headless', status: 'ERROR', fails: [String(e && e.stack ? e.stack : e).slice(0, 800)], void: [] }; }
      results.push(r);
      console.log('GATE ' + JSON.stringify(r));
      if (r.status === 'NO-GLOBALS') { console.log('STOP: ' + r.fails.join('; ')); code = 3; break; }
    }
    if (code === 3) break;
  }
} finally {
  server.close();
}

/* ---------- the table ---------- */
const cfgName = (c) => c.w + 'x' + c.h + '@' + c.dpr;
const pad = (s, n) => String(s).padEnd(n);
const lines = [];
lines.push('book viewer gate — ' + (headed ? 'headed' : 'headless') + (variant ? ' — variant ' + variant : '') + ' — thresholds: mean ≤ ' + TH.meanFrameMsMax + ' ms, p95 ≤ ' + TH.p95FrameMsMax + ' ms, long (> ' + TH.longFrameMs + ' ms) ≤ ' + TH.longFrameShareMax * 100 + '%, worst ≤ ' + TH.worstFrameMsMax + ' ms, layouts ≤ ' + TH.layoutsDuringMotionMax + ', build p95 ≤ ' + TH.spreadBuildP95MsMax + ' ms, residual ' + TH.residualStyleOnSettledPages);
lines.push(pad('run', 4) + pad('config', 16) + pad('kind', 6) + pad('frames', 7) + pad('mean', 7) + pad('p95', 7) + pad('long%', 7) + pad('worst', 7) + pad('lay', 4) + pad('idle Hz', 8) + pad('build p95', 10) + pad('cpu*', 6) + 'result');
for (const r of results) {
  if (!r.kinds) { lines.push(pad(r.rep, 4) + pad(cfgName(r.config), 16) + pad('-', 6) + r.status + ': ' + [...(r.void || []), ...(r.fails || [])].join('; ').slice(0, 300)); continue; }
  for (const [k, s] of Object.entries(r.kinds)) {
    const ok = kindFails(s).length ? 'FAIL' : 'pass';
    lines.push(pad(r.rep, 4) + pad(cfgName(r.config), 16) + pad(k, 6) + pad(s.frames, 7) + pad(s.meanMs, 7) + pad(s.p95Ms, 7) + pad(r2(s.longShare * 100), 7) + pad(s.worstMs, 7) + pad(s.layouts, 4) + pad(r.idle.hz, 8) + pad(k === 'key' ? r.builds.p95Ms : '', 10) + pad(k === 'key' ? r.machine.foreignCpuPct : '', 6) + ok);
  }
  lines.push(pad('', 4) + pad(cfgName(r.config), 16) + '→ ' + r.status + (r.void.length ? ' (VOID: ' + r.void.join('; ') + ')' : '') + (r.fails.length ? ' (' + r.fails.join('; ') + ')' : '') + ' · residual ' + (r.residual === 'none' ? 'none' : 'FOUND'));
}
lines.push('* cpu = % of the machine used outside this run during the config');
const byCfg = new Map();
for (const r of results) { const k = cfgName(r.config); if (!byCfg.has(k)) byCfg.set(k, []); byCfg.get(k).push(r.status); }
const verdicts = [...byCfg].map(([k, st]) => [k, st.length === reps && st.every((s) => s === 'PASS') ? 'PASS' : st.includes('FAIL') && st.every((s) => s === 'FAIL' || s === 'PASS') ? 'FAIL' : st.includes('ERROR') ? 'ERROR' : st.includes('DOES-NOT-FIT') ? 'DOES-NOT-FIT' : st.includes('FAIL') ? 'FAIL (other run ' + st.filter((s) => s !== 'FAIL').join('/') + ')' : 'VOID']);
for (const [k, v] of verdicts) lines.push('config ' + k + ': ' + v + ' (runs: ' + byCfg.get(k).join(', ') + ')');
const all = verdicts.map(([, v]) => v);
const overall = code === 3 ? 'STOP (1.0 globals missing)' : all.length && all.every((v) => v === 'PASS') && configIdx.length === TH.configs.length && !trial ? 'PASS' : all.some((v) => v === 'FAIL') ? 'FAIL' : all.some((v) => v.startsWith('FAIL')) ? 'FAIL (not repeated)' : all.includes('ERROR') ? 'ERROR' : all.includes('DOES-NOT-FIT') && all.every((v) => v === 'PASS' || v === 'DOES-NOT-FIT') ? 'NOT ALL RUN (a headed config does not fit a screen)' : 'VOID';
lines.push('overall: ' + overall + ' (' + reps + (reps === 1 ? ' run per config: ruling P1 asks for 2' : ' runs per config') + ')');
console.log(lines.join('\n'));
if (outPath) writeFileSync(outPath, JSON.stringify({ startedAt, endedAt: new Date().toISOString(), mode: headed ? 'headed' : 'headless', variant: variant || 'none', trial, overall, verdicts, pre, method: METHOD, thresholds: TH, results, table: lines }, null, 1));
if (!code) code = overall === 'PASS' ? 0 : overall === 'FAIL' || overall === 'FAIL (not repeated)' ? 1 : overall.startsWith('NOT ALL RUN') ? 5 : overall === 'ERROR' ? 2 : 4;
process.exit(code);
