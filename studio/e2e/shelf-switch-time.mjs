#!/usr/bin/env node
/* Beuk 2.0 studio — switching books from the shelf: what one switch costs, and what five rapid clicks on five books do,
   in a real Chromium against a production build and the REAL app on PGlite (serve.mjs { api: true }).

     REPO=<repo root>  CHROMIUM=<chrome executable>  PLAYWRIGHT_CORE=<playwright-core package dir>
     [CORPUS=<a folder of .beuk-backup.json files>]  node studio/e2e/shelf-switch-time.mjs

   A new account's shelf is given seven books (POST /api/manuscripts, each a backup's book as it is). The studio opens on
   the empty desk, signed in; the first book is opened from the shelf list (a warm-up, not measured). Then:
   - ONE SWITCH: the shelf opened, one other book clicked; measured from the click to the desk naming that book with its
     chapter editor ready, the arrival settled (window.beukCloud.arriving() null) and nothing changing for 3 s.
   - FIVE RAPID CLICKS: the shelf opened, the five other books' Open buttons clicked with the mouse at their places,
     150 ms apart, as a writer clicking down the list while the first one loads. Measured to the same settled state.
   For each episode: the settled time; every book the desk showed on the way (its title, in order, with the time); the
   GETs of /api/manuscripts/<id>; the v3 spine databases first opened (a new generation written, or one opened); the
   total of the long tasks (PerformanceObserver 'longtask') and the longest gap between two animation frames (the
   page frozen); whether the busy overlay (#deskBusy) showed, and what Cancel offered. Prints one JSON line per episode.
   The measured episodes run on a throttled network (Chromium's own emulation; SWITCH_NET=down,up,latency, default
   20 Mbit/s down, 5 up, 60 ms): on localhost a shelf book arrives before a second click can land, which is not a
   writer's shelf behind the tunnel.
   CORPUS defaults to C:/Users/vikra/Documents/beuk-corpus/beuk-data-2026-11-28/manuscripts when it exists, else the
   repo's tests/fixtures/books/real/*.json. Service workers are blocked. */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { startServer } from './serve.mjs';

const EDITOR_READY = '#manuscript .ms-editor[contenteditable="true"]';
const DEFAULT_CORPUS = 'C:/Users/vikra/Documents/beuk-corpus/beuk-data-2026-11-28/manuscripts';
/** The corpus books used, by file-name prefix (first: the warm-up; second: the one switch; then the five). */
const CORPUS_PICK = ['THE HOUSE OF MIRRORS', 'Kleos', 'CRASH!', 'INTO THE MAW', 'THE HOWL CHASE', 'THE MOSCOW DEAD DROP', 'ZERO HOUR'];
const CLICK_GAP_MS = 150;
/** The network the measured episodes run on (Chromium's throttling): megabits down, up, and latency in ms. */
const NET = (() => {
  const [down, up, latency] = (process.env.SWITCH_NET || '20,5,60').split(',').map(Number);
  return { down: down || 0, up: up || 0, latency: latency || 0 };
})();

function books(repo) {
  const dir = process.env.CORPUS || (existsSync(DEFAULT_CORPUS) ? DEFAULT_CORPUS : '');
  const read = (f) => {
    const j = JSON.parse(readFileSync(f, 'utf8'));
    const b = j && j.format === 'beuk-backup' && j.book ? j.book : j;
    return { file: path.basename(f), title: String(b?.meta?.title || path.basename(f)), doc: b, bytes: readFileSync(f).length };
  };
  if (dir) {
    const files = readdirSync(dir).filter((f) => f.endsWith('.beuk-backup.json'));
    const out = [];
    for (const p of CORPUS_PICK) {
      const f = files.find((x) => x.startsWith(p));
      if (f) out.push(read(path.join(dir, f)));
    }
    if (out.length === CORPUS_PICK.length) return { from: dir, list: out };
  }
  const real = path.join(repo, 'tests', 'fixtures', 'books', 'real');
  const files = readdirSync(real).filter((f) => f.endsWith('.json')).sort();
  return { from: real, list: files.slice(0, 7).map((f) => read(path.join(real, f))) };
}

/** In the page, before anything runs: every IndexedDB name opened (and when), the long tasks, and a frame clock. */
const PROBE = () => {
  const w = window;
  w.__sw = { opened: [], longtasks: [], frames: null, desk: [] };
  const open = IDBFactory.prototype.open;
  IDBFactory.prototype.open = function (name, ...rest) {
    w.__sw.opened.push({ name: String(name), at: performance.now() });
    return open.call(this, name, ...rest);
  };
  try {
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) w.__sw.longtasks.push({ at: e.startTime, ms: e.duration });
    }).observe({ type: 'longtask', buffered: true });
  } catch {
    /* no long-task timing: reported as such */
  }
  w.__swStart = () => {
    const f = { t0: performance.now(), last: performance.now(), maxGap: 0, over50: 0, on: true };
    w.__sw.frames = f;
    w.__sw.desk = [];
    let seen = null;
    const tick = () => {
      if (!f.on) return;
      const now = performance.now();
      const gap = now - f.last;
      if (gap > f.maxGap) f.maxGap = gap;
      if (gap > 50) f.over50 += gap;
      f.last = now;
      const title = document.getElementById('projectTitleDisplay')?.textContent ?? '';
      const linked = w.beukCloud?.cloud?.linkedId ?? null;
      const busy = document.getElementById('deskBusy');
      const overlay = !!busy && !busy.hidden;
      const stage = overlay ? document.getElementById('deskBusyStage')?.textContent ?? '' : '';
      const cancel = overlay ? (document.getElementById('btnDeskBusyCancel')?.disabled ? 'off' : 'on') : '';
      const key = title + '|' + linked + '|' + overlay + '|' + stage + '|' + cancel;
      if (key !== seen) {
        seen = key;
        w.__sw.desk.push({ at: Math.round(now - f.t0), title, linked, overlay, stage, cancel });
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    return f.t0;
  };
  w.__swStop = () => {
    if (w.__sw.frames) w.__sw.frames.on = false;
  };
};

/** The shelf's answers still on their way (a manuscript, a picture): the desk is not settled while one is. */
const inflight = { n: 0 };
async function settle(page, wantTitle, timeout = 240_000) {
  const t0 = Date.now();
  let lastKey = '', since = Date.now();
  for (;;) {
    const s = await page.evaluate(() => {
      const d = window.__sw.desk;
      return {
        n: d.length,
        title: document.getElementById('projectTitleDisplay')?.textContent ?? '',
        arriving: !!window.beukCloud?.arriving?.(),
        ready: !!document.querySelector('#manuscript .ms-editor[contenteditable="true"]'),
        overlay: !!document.getElementById('deskBusy') && !document.getElementById('deskBusy').hidden,
      };
    });
    const key = s.n + '|' + s.title + '|' + s.arriving + '|' + s.ready + '|' + s.overlay + '|' + inflight.n;
    if (key !== lastKey) {
      lastKey = key;
      since = Date.now();
    }
    if (!inflight.n && !s.arriving && s.ready && !s.overlay && (!wantTitle || s.title === wantTitle) && Date.now() - since >= 3000) return s;
    if (Date.now() - t0 > timeout) throw new Error('did not settle: ' + JSON.stringify(s));
    await page.waitForTimeout(200);
  }
}

async function episode(page, label, clickIds, titles, gets) {
  await page.click('#btnAccount');
  await page.waitForSelector('#modalShelf.open');
  for (const id of clickIds) await page.waitForSelector(`#shelfList [data-open-book="${id}"]`, { timeout: 30_000 });
  // the shelf list is drawn again when the shelf answers (cloudLoadShelf): a button read mid-redraw has no box, so the
  // boxes are read once the list has been still for 500 ms
  let boxes = [];
  for (let tries = 0; tries < 20; tries++) {
    await page.waitForTimeout(500);
    boxes = [];
    for (const id of clickIds) boxes.push(await page.locator(`#shelfList [data-open-book="${id}"]`).boundingBox());
    if (boxes.every(Boolean)) break;
  }
  if (!boxes.every(Boolean)) throw new Error('the shelf list never held still long enough to read its buttons');
  const dbBefore = await page.evaluate(() => window.__sw.opened.length);
  const ltBefore = await page.evaluate(() => window.__sw.longtasks.length);
  gets.length = 0;
  const t0 = await page.evaluate(() => window.__swStart());
  const wall0 = Date.now();
  for (let i = 0; i < boxes.length; i++) {
    if (i) await page.waitForTimeout(CLICK_GAP_MS);
    const b = boxes[i];
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  }
  const want = titles[clickIds[clickIds.length - 1]];
  let settled = null, error = null;
  try {
    settled = await settle(page, null);
  } catch (e) {
    error = String(e.message || e);
  }
  const wall = Date.now() - wall0;
  const r = await page.evaluate(({ dbBefore, ltBefore, t0 }) => {
    window.__swStop();
    const sw = window.__sw;
    const spines = sw.opened.slice(dbBefore).filter((o) => /\+3$/.test(o.name)).map((o) => o.name);
    const lts = sw.longtasks.slice(ltBefore).filter((x) => x.at >= t0);
    return {
      desk: sw.desk,
      spinesOpened: [...new Set(spines)].length,
      longTaskTotalMs: Math.round(lts.reduce((a, x) => a + x.ms, 0)),
      longTaskMaxMs: Math.round(lts.reduce((a, x) => Math.max(a, x.ms), 0)),
      longestFrameGapMs: Math.round(sw.frames.maxGap),
    };
  }, { dbBefore, ltBefore, t0 });
  // the settled time: the last change the desk made (the frame clock's own record), else the wall time
  const lastChange = r.desk.length ? r.desk[r.desk.length - 1].at : null;
  const titlesShown = [];
  for (const d of r.desk) if (d.title && (titlesShown.length ? titlesShown[titlesShown.length - 1].split(' @')[0] : '') !== d.title) titlesShown.push(`${d.title} @${d.at}ms`);
  const overlay = r.desk.filter((d) => d.overlay).map((d) => `${d.at}ms ${d.stage} [cancel ${d.cancel}]`);
  return {
    episode: label,
    clicks: clickIds.length,
    clickGapMs: clickIds.length > 1 ? CLICK_GAP_MS : null,
    settledMs: lastChange,
    wallUntilQuietMs: wall,
    finalTitle: settled?.title ?? null,
    lastClicked: want,
    titlesShownInOrder: titlesShown,
    shelfGets: gets.length,
    spineDatabasesOpened: r.spinesOpened,
    longTaskTotalMs: r.longTaskTotalMs,
    longTaskMaxMs: r.longTaskMaxMs,
    longestFrameGapMs: r.longestFrameGapMs,
    overlay,
    error,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const repo = path.resolve(process.env.REPO || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..'));
  if (!existsSync(path.join(repo, 'client', 'next', 'index.html'))) {
    console.error(`${repo}: client/next/ has no build: run \`npm run build\` in its studio/ first`);
    process.exit(2);
  }
  const studio = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const pwDir = process.env.PLAYWRIGHT_CORE;
  const pw = await import(pwDir ? pathToFileURL(path.join(pwDir, 'index.mjs')).href : pathToFileURL(path.join(studio, 'node_modules', 'playwright-core', 'index.mjs')).href);
  const browser = await pw.chromium.launch({ headless: true, ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}) });
  const srv = await startServer({ repo, api: true });
  let code = 0;
  try {
    const { from, list } = books(repo);
    console.log(`shelf-switch ${repo} (HEAD as built); books from ${from}: ${list.map((b) => `${b.title} (${(b.bytes / 1e6).toFixed(1)} MB, ${(b.doc.sections || []).length} sections)`).join('; ')}`);
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
    await ctx.addInitScript(() => {
      try {
        localStorage.setItem('beuk.tour.v1', 'done');
      } catch {
        /* no storage */
      }
    });
    await ctx.addInitScript(PROBE);
    const reg = await ctx.request.post(srv.origin + '/api/auth/register', { data: { email: `switch-${Date.now()}@example.test`, password: 'correct horse battery' } });
    if (reg.status() !== 201) throw new Error('sign-up: ' + reg.status());
    const ids = [];
    const titles = {};
    for (const b of list) {
      const r = await ctx.request.post(srv.origin + '/api/manuscripts', { data: { title: b.title, doc: b.doc } });
      if (r.status() !== 201) throw new Error(`POST ${b.title}: ${r.status()} ${(await r.text()).slice(0, 200)}`);
      const id = (await r.json()).manuscript.id;
      ids.push(id);
      titles[id] = b.title;
    }
    const page = await ctx.newPage();
    const gets = [];
    page.on('request', (q) => {
      const u = new URL(q.url());
      if (q.method() === 'GET' && /^\/api\/manuscripts\/[^/]+$/.test(u.pathname)) gets.push(u.pathname);
      if (q.method() === 'GET' && /^\/api\/(manuscripts|pictures)\/[^/]+$/.test(u.pathname)) {
        inflight.n++;
        q.__counted = true;
      }
    });
    const done = (q) => {
      if (q.__counted) {
        q.__counted = false;
        inflight.n--;
      }
    };
    page.on('requestfinished', done);
    page.on('requestfailed', done);
    page.on('pageerror', (e) => console.log('  [pageerror]', String(e).slice(0, 300)));
    await page.goto(srv.origin + '/studio/');
    await page.waitForFunction(() => window.beukCloud?.cloud?.user && window.beukCloud.cloud.available, null, { timeout: 60_000 });
    // the warm-up: the first book from the shelf onto the empty desk
    const warm = await episode(page, 'warm-up (not measured)', [ids[0]], titles, gets);
    console.log(JSON.stringify(warm));
    // the network a writer has (the shelf is behind a tunnel, not on localhost): Chromium's own throttling, from here on
    if (NET.down > 0) {
      const cdp = await ctx.newCDPSession(page);
      await cdp.send('Network.enable');
      await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: NET.latency, downloadThroughput: (NET.down * 1e6) / 8, uploadThroughput: (NET.up * 1e6) / 8 });
      console.log(`  network from here: ${NET.down} Mbit/s down, ${NET.up} Mbit/s up, ${NET.latency} ms latency (SWITCH_NET=down,up,latency; 0 turns it off)`);
    }
    await page.waitForTimeout(2000);
    const dirty = await page.evaluate(() => window.beukCloud.dirty);
    if (dirty) console.log('  note: the desk is dirty after the warm-up (the shelf guard may ask)');
    console.log(JSON.stringify(await episode(page, 'one switch', [ids[1]], titles, gets)));
    await page.waitForTimeout(2000);
    console.log(JSON.stringify(await episode(page, 'five rapid clicks', ids.slice(2, 7), titles, gets)));
    await ctx.close();
  } catch (e) {
    console.error(`shelf-switch ${repo}: FAILED: ${e && e.stack ? e.stack : e}`);
    code = 1;
  } finally {
    await browser.close();
    await srv.stop().catch(() => undefined);
  }
  process.exit(code);
}
