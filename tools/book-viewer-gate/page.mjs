/*
 * The book viewer's 60 fps gate, in the page (run.mjs injects this module into 1.0's own client/index.html with the
 * sample book on the desk). It builds the print model with 1.0's buildPrintViewModel(), mounts two live pivPageEl()
 * pages as a spread (guides off), fits them with one scale() on a wrapper, and turns them with the viewer's own leaf
 * (studio/src/viewer/leaf.ts) and fold geometry (fold.ts), served type-stripped by run.mjs.
 *
 * run.mjs drives it through window.__gate, one motion at a time:
 *   prepare(kind, dir[, corner])  the destination's pages are built and laid out ("ready"), begin() inserts the layers,
 *                                 and two frames are committed: the motion window opens after this returns;
 *   run()                         the motion itself, every frame drawn in requestAnimationFrame; it resolves one frame
 *                                 after the last draw (so the last draw's frame is counted); the window closes then;
 *   finish()                      end() and the settle (the new spread mounted in the slots), timed apart.
 * The window therefore holds only draw() frames: begin()'s insertion and end()'s swap are outside it (preflight ruling
 * P1). Frame intervals are requestAnimationFrame timestamps' differences.
 *
 * Paths are the prototype's (book-viewer-proto/index.html 545–761): a key turn runs the corner from G to its mirror
 * over 420 ms on ease-in-out cubic, lifted by pageH × (0.06 + 0.2 × CURL) × sin(πe); a drag follows a scripted pointer
 * sampled at 60 Hz across 75% of the spread, then releases on ease-out over clamp(420 × (0.3 + 0.7 × dist / 2pw), 140,
 * 462) ms; a corner peek lifts by k = pageW × (0.05 + 0.07 × CURL) over 260 ms and lays back over 220 ms.
 */
import { constrainToSpine, cornerOf, foldFrame, mirrorPt } from '/__viewer/fold.js';
import { createLeafStage } from '/__viewer/leaf.js';

const CURL = 0.5, SHADOW = 0.6, TURN_MS = 420, PEEK_MS = 260, PEEK_LEAVE_MS = 220;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOut = (t) => 1 - Math.pow(1 - t, 3);
const raf = () => new Promise((r) => requestAnimationFrame(r));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* the variants the plan allows if a run fails (T1 Step 9); none by default */
const VARIANT = new URL(import.meta.url).searchParams.get('variant') || '';

/* 1.0's page globals (classic-script declarations, reachable by bare name from a module) */
/* global buildPrintViewModel, pivPageEl, pivSpreadPages, piv */

piv.guides = false;
const model = buildPrintViewModel();
const pw = model.g.pageW + (model.g.bleedPx || 0), ph = model.g.pageH + 2 * (model.g.bleedPx || 0);
const lhsBox = { x: 0, y: 0, w: pw, h: ph }, rhsBox = { x: pw, y: 0, w: pw, h: ph };
const spine = { x: pw, top: 0, bottom: ph };

/* the stage: over 1.0's page, the book's background, a spread fitted with one scale() */
const link = document.createElement('link');
link.rel = 'stylesheet';
link.href = '/__viewer/viewer.css';
const cssReady = new Promise((r) => { link.onload = r; link.onerror = r; });
document.head.appendChild(link);
const style = document.createElement('style');
style.textContent = [
  '.bvg-overlay { position: fixed; inset: 0; z-index: 2147483000; background: var(--bg); overflow: hidden; }',
  '.bvg-wrap { position: absolute; top: 0; left: 0; transform-origin: 0 0; }',
  '.bvg-root { position: relative; direction: ltr; }',
  '.bvg-slot { position: absolute; top: 0; left: 0; overflow: hidden; }',
  '.bvg-slot > .piv-page, .bvg-warm > .piv-page { box-shadow: none; }',
  '.bvg-warm { position: absolute; top: 0; left: 0; visibility: hidden; pointer-events: none; }',
  VARIANT === 'contain-strict' ? '.bvg-overlay .piv-page { contain: strict; }' : '',
].join('\n');
document.head.appendChild(style);
const overlay = document.createElement('div');
overlay.className = 'bvg-overlay bv-modal';
const wrap = document.createElement('div');
wrap.className = 'bvg-wrap';
const root = document.createElement('div');
root.className = 'bvg-root';
root.style.width = 2 * pw + 'px';
root.style.height = ph + 'px';
const slot = (box) => {
  const el = document.createElement('div');
  el.className = 'bvg-slot';
  el.style.width = box.w + 'px';
  el.style.height = box.h + 'px';
  el.style.transform = 'translate(' + box.x + 'px, ' + box.y + 'px)';
  return el;
};
const lhs = slot(lhsBox), rhs = slot(rhsBox);
root.append(lhs, rhs);
wrap.appendChild(root);
const warm = document.createElement('div');
warm.className = 'bvg-warm';
overlay.append(wrap, warm);
document.body.appendChild(overlay);
const vw = window.innerWidth, vh = window.innerHeight;
const TOP = 64, BOTTOM = 114; /* the prototype's chrome reserve */
const scale = Math.min((vw - 40) / (2 * pw), (vh - TOP - BOTTOM) / ph);
const ox = (vw - 2 * pw * scale) / 2, oy = TOP + (vh - TOP - BOTTOM - ph * scale) / 2;
wrap.style.transform = 'translate(' + ox + 'px, ' + oy + 'px) scale(' + scale + ')';
const slotCss = new Map([[lhs, lhs.style.cssText], [rhs, rhs.style.cssText]]);

const stage = createLeafStage(root, { curl: CURL, shadow: SHADOW });

/* pages: built on demand, cached by page number, released beyond two spreads of the current one */
const cache = new Map(); /* n -> { el, css } */
const spreadOf = (s) => pivSpreadPages(model, s);
function pageEl(p, side) {
  if (!p) return null;
  let c = cache.get(p.n);
  if (!c) {
    const el = pivPageEl(p, side, model);
    c = { el, css: el.style.cssText };
    cache.set(p.n, c);
  }
  return c.el;
}
function release(cur) {
  const keep = new Set();
  for (let d = -2; d <= 2; d++) {
    const sp = spreadOf(cur + d);
    if (sp.left) keep.add(sp.left.n);
    if (sp.right) keep.add(sp.right.n);
  }
  for (const [n, c] of cache) if (!keep.has(n)) { c.el.remove(); cache.delete(n); }
}
/* the destination's pages built and laid out off to the side, before a motion ("ready") */
function ready(s) {
  const t0 = performance.now();
  const sp = spreadOf(s);
  const els = [pageEl(sp.left, 'left'), pageEl(sp.right, 'right')].filter(Boolean);
  for (const el of els) if (!el.isConnected) warm.appendChild(el);
  for (const el of els) void el.offsetHeight;
  return performance.now() - t0;
}
function mount(s) {
  const sp = spreadOf(s);
  const a = pageEl(sp.left, 'left'), b = pageEl(sp.right, 'right');
  lhs.replaceChildren(...(a ? [a] : []));
  rhs.replaceChildren(...(b ? [b] : []));
}

/* the mid-book spread with text on both sides that the turns start from: room for 1 + 10 forward turns after it */
const textPage = (p) => !!(p && !p.blank && p.section);
let cur = -1;
for (let s = Math.floor(model.spreads / 2) - 6; s >= 1; s--) {
  const sp = spreadOf(s);
  if (textPage(sp.left) && textPage(sp.right) && s + 11 <= model.spreads - 1) { cur = s; break; }
}
if (cur < 0) throw new Error('gate: no mid-book spread with text on both sides and 11 spreads after it');
const startSpread = cur;
ready(cur);
mount(cur);

/* ---- one motion at a time ---- */
let M = null; /* the motion prepared: { kind, dir, to, box, G, G2, path, ... } */
let variantWill = false;

function residual() {
  const bad = [];
  for (const [s, css] of slotCss) if (s.style.cssText !== css) bad.push('slot ' + (s === lhs ? 'lhs' : 'rhs') + ': "' + s.style.cssText + '" (was "' + css + '")');
  for (const s of [lhs, rhs]) for (const el of s.children) {
    const c = cache.get(Number(el.getAttribute('data-page')));
    if (c && el.style.cssText !== c.css) bad.push('page ' + el.getAttribute('data-page') + ': "' + el.style.cssText + '" (was "' + c.css + '")');
  }
  if (root.querySelector('.bv-turning')) bad.push('a turning layer is left in the stage');
  return bad;
}

async function prepare(kind, dir, corner) {
  if (M) throw new Error('gate: a motion is already prepared');
  const fwd = dir > 0, to = cur + dir;
  if (to < 0 || to > model.spreads - 1) throw new Error('gate: no spread ' + to);
  const readyMs = ready(to);
  const sp = spreadOf(to);
  const box = fwd ? rhsBox : lhsBox, front = fwd ? rhs : lhs;
  const under = fwd ? pageEl(sp.right, 'right') : pageEl(sp.left, 'left');
  const back = fwd ? pageEl(sp.left, 'left') : pageEl(sp.right, 'right');
  const which = corner || 'bottom';
  const G = kind === 'drag'
    ? { x: fwd ? rhsBox.x + rhsBox.w * 0.9 : lhsBox.x + lhsBox.w * 0.1, y: ph * 0.65 } /* a grab in the edge zone */
    : cornerOf(box, fwd ? 'rhs' : 'lhs', which);
  const t0 = performance.now();
  if (VARIANT === 'will-change') { for (const s of [lhs, rhs]) s.style.setProperty('will-change', 'transform'); variantWill = true; }
  stage.begin({ box, front, under, back });
  stage.draw(null);
  const beginMs = performance.now() - t0;
  M = { kind, dir, fwd, to, box, G, G2: mirrorPt(G, spine.x), corner: which };
  await raf();
  await raf();
  return { readyMs, beginMs };
}

/* the frame loop: draws the motion's P at each frame's time; returns the rAF intervals */
function frames(pointAt, durationOf) {
  return new Promise((resolve) => {
    const iv = [];
    let last = 0, t0 = 0, done = false, lastP = null;
    const step = (now) => {
      if (last) iv.push(now - last);
      last = now;
      if (done) { resolve({ intervals: iv, lastP }); return; }
      if (!t0) t0 = now;
      const el = now - t0;
      const P = pointAt(el);
      lastP = P;
      stage.draw(P ? foldFrame(M.box, M.G, constrainToSpine(P, M.G, spine), CURL) : null);
      if (el >= durationOf()) done = true;
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}

async function run() {
  if (!M) throw new Error('gate: nothing prepared');
  const { G, G2 } = M;
  if (M.kind === 'key') {
    const lift = ph * (0.06 + 0.2 * CURL) * (M.corner === 'top' ? -1 : 1);
    const r = await frames((el) => {
      const e = easeInOut(clamp(el / TURN_MS, 0, 1));
      return { x: lerp(G.x, G2.x, e), y: lerp(G.y, G2.y, e) - lift * Math.sin(Math.PI * e) };
    }, () => TURN_MS);
    M.complete = true;
    return { intervals: r.intervals };
  }
  if (M.kind === 'peek') {
    const k = pw * (0.05 + 0.07 * CURL);
    const tgt = { x: G.x - M.dir * k, y: G.y + (M.corner === 'bottom' ? -1 : 1) * k * 0.7 };
    const r = await frames((el) => {
      if (el <= PEEK_MS) { const e = easeOut(el / PEEK_MS); return { x: lerp(G.x, tgt.x, e), y: lerp(G.y, tgt.y, e) }; }
      const e = easeOut(clamp((el - PEEK_MS) / PEEK_LEAVE_MS, 0, 1));
      return { x: lerp(tgt.x, G.x, e), y: lerp(tgt.y, G.y, e) };
    }, () => PEEK_MS + PEEK_LEAVE_MS);
    M.complete = false;
    return { intervals: r.intervals };
  }
  /* a drag: the pointer is sampled at 60 Hz along a path across 75% of the spread, then released */
  const DRAG_MS = 600, travel = 0.75 * 2 * pw * (M.fwd ? -1 : 1);
  const pointer = { x: G.x, y: G.y };
  let samples = 0, released = null;
  const tStart = performance.now();
  const sampler = new Promise((resolve) => {
    const tick = () => {
      samples++;
      const t = clamp((performance.now() - tStart) / DRAG_MS, 0, 1), e = easeInOut(t);
      pointer.x = G.x + travel * e;
      pointer.y = G.y - ph * 0.06 * Math.sin(Math.PI * t);
      if (t >= 1) { resolve(); return; }
      setTimeout(tick, Math.max(0, tStart + samples * (1000 / 60) - performance.now()));
    };
    tick();
  });
  sampler.then(() => {
    const P0 = constrainToSpine({ x: pointer.x, y: pointer.y }, G, spine);
    const progress = Math.abs(P0.x - G.x) / Math.max(1, Math.abs(G2.x - G.x));
    const complete = progress > 0.5;
    const tgt = complete ? G2 : G;
    const dist = Math.hypot(tgt.x - P0.x, tgt.y - P0.y);
    const dur = clamp(TURN_MS * (0.3 + (0.7 * dist) / (2 * pw)), 140, TURN_MS * 1.1);
    released = { t: performance.now(), P0, tgt, dur, complete, progress };
  });
  const r = await frames(() => {
    if (!released) return { x: pointer.x, y: pointer.y };
    const e = easeOut(clamp((performance.now() - released.t) / released.dur, 0, 1));
    return { x: lerp(released.P0.x, released.tgt.x, e), y: lerp(released.P0.y, released.tgt.y, e) };
  }, () => (released && performance.now() - released.t >= released.dur ? 0 : Infinity));
  M.complete = released.complete;
  return { intervals: r.intervals, samples, progress: released.progress, releaseMs: released.dur };
}

async function finish() {
  if (!M) throw new Error('gate: nothing prepared');
  const t0 = performance.now();
  stage.end();
  if (M.complete) cur = M.to;
  if (variantWill) { for (const s of [lhs, rhs]) s.style.removeProperty('will-change'); variantWill = false; }
  mount(cur);
  void root.offsetHeight;
  const endMs = performance.now() - t0;
  M = null;
  /* (an abandoned motion's destination pages, a peek's, left with the layers; ready() lays them out again next time) */
  release(cur);
  await raf();
  return { endMs, spread: cur, residual: residual() };
}

/* a control window: frames run, nothing moves */
async function idle(ms) {
  const iv = [];
  let last = 0;
  const t0 = performance.now();
  while (performance.now() - t0 < ms) {
    const now = await raf();
    if (last) iv.push(now - last);
    last = now;
  }
  return { intervals: iv };
}

/* a cold spread build: pivPageEl for a spread not built yet, mounted out of sight and laid out; timed, then dropped */
async function build(s) {
  const sp = spreadOf(s);
  if ((sp.left && cache.has(sp.left.n)) || (sp.right && cache.has(sp.right.n))) throw new Error('gate: spread ' + s + ' is not cold');
  const t0 = performance.now();
  const els = [sp.left && pivPageEl(sp.left, 'left', model), sp.right && pivPageEl(sp.right, 'right', model)].filter(Boolean);
  const box = document.createElement('div');
  box.className = 'bvg-warm';
  box.append(...els);
  overlay.appendChild(box);
  for (const el of els) void el.offsetHeight;
  const ms = performance.now() - t0;
  box.remove();
  await raf();
  return { ms, pages: els.length };
}

function gpu() {
  try {
    const gl = document.createElement('canvas').getContext('webgl');
    const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
    return gl ? String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) : 'no webgl';
  } catch (e) { return 'unknown: ' + e; }
}

await cssReady;
await raf();
await raf();
window.__gate = {
  info: () => ({
    pages: model.pages.length, spreads: model.spreads, pageW: pw, pageH: ph, bleedPx: model.g.bleedPx || 0, scale: Math.round(scale * 10000) / 10000,
    startSpread, startPages: [spreadOf(startSpread).left.n, spreadOf(startSpread).right.n], variant: VARIANT || 'none',
    viewport: { w: vw, h: vh, dpr: window.devicePixelRatio }, gpu: gpu(),
    window: { outerW: window.outerWidth, outerH: window.outerHeight, screenX: window.screenX, screenY: window.screenY },
    leafCssLoaded: getComputedStyle(document.documentElement).getPropertyValue('--bg') !== '' && [...document.styleSheets].some((s) => s.href && s.href.endsWith('/__viewer/viewer.css')),
  }),
  spread: () => cur,
  cold: () => {
    /* spreads not built, away from the turns (which run from startSpread − 1 to startSpread + 13) */
    const out = [];
    for (let s = 1; s < model.spreads && out.length < 12; s++) if (s < startSpread - 4 || s > startSpread + 16) out.push(s);
    return out;
  },
  prepare, run, finish, idle, build,
};
