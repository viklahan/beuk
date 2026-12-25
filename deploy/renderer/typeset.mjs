// Beuk's typesetting engine, as the renderer runs it: every line and
// every page of the print interior chosen by our own code, then drawn by
// Chromium as always.
//
// The engine itself is src/typeset/ (docs/typesetting-engine.md); this
// folder is all the image is built from, so it stands here as one
// generated script, typeset.page.js (`npm run typeset`; a test fails
// while it is stale). A document asks for it with
//   <meta name="beuk-typeset" content="{…settings…}">
// and without that meta nothing here runs and nothing changes.
//
// Where it runs: the document is opened once more behind the same fences
// as every other pass (server.mjs) — page scripts disabled, the same CSP,
// every request refused — and the script is evaluated over CDP in an
// isolated world of that page. Measured on Chromium 159: evaluation in an
// isolated world works with scripts disabled and under script-src 'none',
// while the document's own <script>s and on… handlers stay dead; the two
// worlds share the DOM but no JavaScript objects, so nothing the document
// brings can reach our code (what its names can shadow: see adapter.ts).
//
// What comes back is markup: the sections it set, line by line and page
// by page, to put in the place of the originals. The rest of the renderer
// then works on that document as on any other.
//
// Nothing here may cost a book: a section the engine has no rule for is
// left as it was, and any failure — an error, a time limit, a page count
// that does not come out in print — gives back today's output, with the
// reason in the x-beuk-typeset header.

import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { sectionSlices } from './footnotes.mjs';

const META_RE = /<meta name="beuk-typeset" content="([^"]*)"\s*\/?>/;
const LONG_DATA = /data:[^"'()\s<>]{2000,}/g; // as adapter.ts LONG_DATA
const PT = 96 / 72;
let script = null;

/** The settings the document asks the engine for, or null when it does
 *  not ask. Settings that do not read as JSON ask for the defaults. */
export function typesetConfig(html) {
  const head = html.slice(0, Math.max(0, html.search(/<body[\s>]/i)));
  const m = META_RE.exec(head);
  if (!m) return null;
  const text = m[1].replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  try {
    const c = JSON.parse(text);
    return c && typeof c === 'object' && !Array.isArray(c) ? c : {};
  } catch {
    return {};
  }
}

const race = (p, ms, what) => {
  let t;
  return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error(what)), ms); })]).finally(() => clearTimeout(t));
};

/** Call one of the engine's functions on the page, in a world of its own. */
async function inWorld(page, request, ms) {
  script ??= readFileSync(new URL('./typeset.page.js', import.meta.url), 'utf8');
  const cdp = await page.createCDPSession();
  const run = async (method, params) => {
    const r = await race(cdp.send(method, params), ms, 'time');
    if (r.exceptionDetails) {
      const e = r.exceptionDetails;
      throw new Error(String((e.exception && e.exception.description) || e.text).slice(0, 400));
    }
    return r.result ? r.result.value : r;
  };
  const { frameTree } = await cdp.send('Page.getFrameTree');
  const { executionContextId } = await cdp.send('Page.createIsolatedWorld', { frameId: frameTree.frame.id, worldName: 'beuk-typeset' });
  await run('Runtime.evaluate', { expression: script + '\n;globalThis.beukTypeset = beukTypeset; true', contextId: executionContextId, returnByValue: true });
  // the document's own faces (data: URLs) must be in before anything is measured
  await run('Runtime.evaluate', { expression: 'document.fonts.ready.then(() => true)', contextId: executionContextId, returnByValue: true, awaitPromise: true });
  const text = await run('Runtime.callFunctionOn', {
    executionContextId, returnByValue: true, arguments: [{ value: JSON.stringify(request) }],
    functionDeclaration: 'function (r) { return JSON.stringify(globalThis.beukTypeset.typeset(JSON.parse(r))); }',
  });
  return JSON.parse(text);
}

let index = null;
const loaded = new Map();
/** The hyphenation patterns (hyphenation/*.json) of every language the
 *  document names, by tag: 'en-CA' takes 'en''s; one there are none for is
 *  left out, and its words are not divided. */
export function patternsFor(html) {
  const read = (name) => JSON.parse(readFileSync(new URL('./hyphenation/' + name + '.json', import.meta.url), 'utf8'));
  index ??= read('index');
  const out = {};
  for (const m of html.matchAll(/\slang="([a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{1,8})*)"/g)) {
    const tag = m[1].toLowerCase();
    const file = Object.hasOwn(index, tag) ? index[tag] : Object.hasOwn(index, tag.split('-')[0]) ? index[tag.split('-')[0]] : null;
    if (!file || out[tag]) continue;
    if (!loaded.has(file)) {
      const { left, right, patterns, exceptions, capitals, serbian } = read(file);
      loaded.set(file, { left, right, patterns, exceptions, capitals, serbian });
    }
    out[tag] = loaded.get(file);
  }
  return out;
}

/**
 * Set the book. `page`: { page, load(html) }, a fenced page of the
 * renderer; `plan`: spreads.planSections; `notes`: footnotes.measureNotes
 * or null; `skip`: section id → reason, for sections not to set; `counts`:
 * section id → pages, for sections whose length has been measured in print.
 * Returns { report, sections (id → result) }.
 */
export async function typesetBook({ html, config, page, plan, notes, skip = new Map(), counts = new Map(), ms }) {
  await page.page.emulateMediaType('print');
  await page.page.setViewport({ width: 800, height: 1000 });
  await page.load(html);
  const noteOf = new Map((notes ? notes.secs : []).map((s) => [s.sec.id, s]));
  const request = {
    options: config, patterns: patternsFor(html),
    sections: plan.map((s) => {
      const n = noteOf.get(s.id);
      return {
        id: s.id, start: s.start, skip: skip.get(s.id) || (s.display ? 'display' : null), pages: counts.get(s.id),
        notes: n ? {
          refs: n.notes.map((x) => x.ref), notes: n.notes.map((x) => x.id),
          heights: n.heights.map((h) => (isFinite(h.h) ? h.h * PT : null)),
          line: notes.cfg.noteLine * PT, sep: notes.cfg.sep * PT, cap: notes.cfg.cap * notes.cfg.contentH * PT,
        } : null,
      };
    }),
  };
  const report = await inWorld(page.page, request, ms);
  const slices = new Map(sectionSlices(html).map((s) => [s.id, s]));
  const sections = new Map();
  for (const s of report.sections) {
    // the pictures go back where they were
    const was = slices.get(s.id)?.html ?? '';
    const data = was.match(LONG_DATA) || [];
    if (was.includes('\ue000') || data.length !== s.packed || !s.html.startsWith('<section class="print-sec')) { report.left.push({ id: s.id, reason: 'data' }); continue; }
    s.html = s.html.replace(/\ue000(\d+)\ue000/g, (_, k) => data[Number(k)]);
    sections.set(s.id, s);
  }
  delete report.sections;
  return { report, sections };
}

/** The document with every set section in its place, and the rules it needs. */
export function typesetHtml(html, set) {
  if (!set.sections.size) return html;
  let out = '';
  let pos = 0;
  for (const s of sectionSlices(html)) {
    const r = set.sections.get(s.id);
    if (!r) continue;
    const close = s.html.lastIndexOf('</section>');
    out += html.slice(pos, s.at) + r.html;
    pos = s.at + close + '</section>'.length;
  }
  out += html.slice(pos);
  return out.replace(/<\/head>/i, () => '<style>\n' + set.report.css + '\n</style></head>');
}

/** The set sections' notes, in the shape footnotes.mjs draws them from. */
export function typesetNotes(html, set, notes) {
  if (!notes) return [];
  const slices = new Map(sectionSlices(html).map((s) => [s.id, s]));
  return notes.secs.filter((s) => set.sections.has(s.sec.id)).map((s) => {
    const r = set.sections.get(s.sec.id);
    const hide = s.notes.map((n) => n.id);
    return {
      sec: slices.get(s.sec.id), notes: s.notes, heights: s.heights, hide, refIds: s.notes.map((n) => n.ref),
      refPage: new Map(s.notes.map((_, i) => [i, { page: r.refPages[i], depth: null }])),
      placement: r.notes.map((p) => (p
        ? { frags: p.frags.map((f) => ({ ...f, h: f.h / PT })), area: p.area / PT, displaced: p.displaced, continued: p.continued }
        : { frags: [], area: 0, displaced: false, continued: false })),
      css: '#' + s.sec.id + ' .endnotes.fn-page { display: none !important; }',
    };
  });
}

/** The set sections that did not come out in print as they were set:
 *  another number of pages, or starting on the other side of the spread.
 *  `starts`: section id → 0-based page, before any blank page is added;
 *  `finalStart`: with them. */
export function typesetMisfits(set, plan, starts, finalStart, pageCount) {
  const order = plan.filter((s) => starts.has(s.id));
  const pages = new Map(order.map((s, i) => [s.id, (i + 1 < order.length ? starts.get(order[i + 1].id) : pageCount) - starts.get(s.id)]));
  const bad = [];
  for (const [id, r] of set.sections) {
    if (!pages.has(id) || pages.get(id) !== r.pages) bad.push({ id, reason: 'print-pages' });
    else if (finalStart.get(id) % 2 !== r.start % 2) bad.push({ id, reason: 'side' });
  }
  return { bad, pages };
}

/** How large Chromium printed the document, 1 being true to size: it
 *  shrinks the whole of one that is wider than its page (every page
 *  opens with the device scale, then this one). A drawing's own stream
 *  can look the same, but never larger: the largest of the first dozen
 *  is the pages'. Null when the file does not say. */
export function printScale(pdf) {
  const buf = Buffer.isBuffer(pdf) ? pdf : Buffer.from(pdf);
  let at = 0;
  let best = null;
  for (let k = 0, seen = 0; k < 400 && seen < 12; k++) {
    at = buf.indexOf('stream', at);
    if (at < 0) break;
    const from = at + (buf[at + 6] === 13 ? 8 : 7);
    const isEnd = buf.subarray(at - 3, at).toString('latin1') === 'end';
    at += 6;
    if (isEnd) continue;
    let ops;
    try {
      ops = inflateSync(buf.subarray(from, Math.max(from, buf.indexOf('endstream', from)))).subarray(0, 4000).toString('latin1');
    } catch {
      continue;
    }
    const m = /^\s*(\.\d+|\d+(?:\.\d+)?) 0 0 -[\d.]+ 0 [\d.]+ cm\s[\s\S]*?(?:^|\s)(\.\d+|\d+(?:\.\d+)?) 0 0 (?:\.\d+|\d+(?:\.\d+)?) -?[\d.]+ -?[\d.]+ cm/.exec(ops);
    if (!m) continue;
    seen += 1;
    best = Math.max(best ?? 0, (Number(m[1]) * Number(m[2])) / 0.75);
  }
  return best;
}

/** The engine's account of the book, for the x-beuk-typeset header
 *  (ASCII): "set=N; left=ps-3:columns; paragraphs=N; reset=N; …" or
 *  "off; reason=script:Arabic"; undivided=cs says there are no hyphenation
 *  patterns for the book's language, so no word was divided. */
export function typesetHeader(report, setCount) {
  const safe = (s) => String(s).replace(/[^\w:-]/g, '').slice(0, 60);
  if (report.off) return 'off; reason=' + safe(report.off);
  const st = report.stats || {};
  const n = (k) => k + '=' + Math.round(Number(st[k]) || 0);
  // (a display page is never set: it is no news)
  const left = (report.left || []).filter((l) => l.reason !== 'display').slice(0, 60).map((l) => safe(l.id) + ':' + safe(l.reason));
  return ['set=' + setCount, ...(left.length ? ['left=' + left.join(',')] : []), ...(report.undivided ? ['undivided=' + safe(report.undivided)] : []), n('paragraphs'), n('kept'), n('reset'), n('lines'), n('justified'), n('over15'), n('over2'), n('hyphens'), n('short'), n('uneven')].join('; ');
}
