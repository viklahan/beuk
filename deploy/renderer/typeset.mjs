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
import { deflateSync, inflateSync } from 'node:zlib';
import { PDFArray, PDFName, PDFRawStream } from 'pdf-lib';
import { calledNotes, sectionSlices } from './footnotes.mjs';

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

/** How long the engine may try before the book is printed without it, in
 *  ms from the job's start: a book that prints as it is must print with
 *  the engine too, so whatever the engine does, the plain print still gets
 *  a job's whole time (`timeout`). The job may take that and a `grace`
 *  more, a share of it; whoever waits for it must wait as long (the app's
 *  JOB_TIMEOUT_MS). A grace of twice the job's time lets a slow or busy
 *  server finish what it has set; a book on a quick one takes no longer for
 *  it. The engine has more than the grace alone only where the
 *  plain print is sure to be short: `load` is what the document took to
 *  load, and whole plain prints took 9 to 28 times that (measured on nine
 *  books); 45 times and five seconds is allowed for. With notes at the
 *  foot of the page, settled in as many passes as they need, there is no
 *  telling (152 times on a novel with 131 of them). */
export function typesetUntil(load, notes, timeout, grace) {
  const plain = load == null || notes ? timeout : Math.min(timeout, 45 * load + 5000);
  return timeout * (1 + grace) - plain;
}

/**
 * Set the book. `page`: { page, load(html) }, a fenced page of the
 * renderer; `plan`: spreads.planSections; `notes`: footnotes.measureNotes
 * or null; `skip`: section id → reason, for sections not to set; `counts`:
 * section id → pages, for sections whose length has been measured in print;
 * `ms()`: the time left; `loaded(ms)`: told how long the document took to load.
 * Returns { report, sections (id → result) }.
 */
export async function typesetBook({ html, config, page, plan, notes, skip = new Map(), counts = new Map(), ms, loaded = () => {} }) {
  await page.page.emulateMediaType('print');
  await page.page.setViewport({ width: 800, height: 1000 });
  const t = Date.now();
  await page.load(html);
  loaded(Date.now() - t);
  const noteOf = new Map((notes ? notes.secs : []).map((s) => [s.sec.id, s]));
  const slices = new Map(sectionSlices(html).map((s) => [s.id, s]));
  const request = {
    options: config, patterns: patternsFor(html),
    sections: plan.map((s) => {
      const n = noteOf.get(s.id);
      const called = n ? calledNotes(slices.get(s.id).html, n.notes) : [];
      return {
        id: s.id, start: s.start, skip: skip.get(s.id) || (s.display ? 'display' : null), pages: counts.get(s.id),
        notes: called.length ? {
          refs: called.map((i) => n.notes[i].ref), notes: called.map((i) => n.notes[i].id),
          heights: called.map((i) => (isFinite(n.heights[i].h) ? n.heights[i].h * PT : null)),
          line: notes.cfg.noteLine * PT, sep: notes.cfg.sep * PT, cap: notes.cfg.cap * notes.cfg.contentH * PT,
        } : null,
      };
    }),
  };
  const report = await inWorld(page.page, request, ms());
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
    const called = calledNotes(s.sec.html, s.notes); // (the engine's own numbers for them: their places here)
    const hide = called.map((i) => s.notes[i].id);
    return {
      sec: slices.get(s.sec.id), notes: s.notes, heights: s.heights, hide, refIds: called.map((i) => s.notes[i].ref),
      refPage: new Map(called.map((i, k) => [i, { page: r.refPages[k], depth: null }])),
      placement: r.notes.map((p) => (p
        ? { frags: p.frags.map((f) => ({ ...f, note: called[f.note], h: f.h / PT })), area: p.area / PT, displaced: p.displaced, continued: p.continued }
        : { frags: [], area: 0, displaced: false, continued: false })),
      // (a note nothing calls stays in the list)
      css: hide.length === s.notes.length ? '#' + s.sec.id + ' .endnotes.fn-page { display: none !important; }' : hide.map((id) => '[id="' + id + '"] { display: none !important; }').join('\n'),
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

/** The document with only the given sections in it. */
export function onlySections(html, ids) {
  let out = '';
  let pos = 0;
  for (const s of sectionSlices(html)) {
    if (ids.includes(s.id)) continue;
    out += html.slice(pos, s.at);
    pos = s.at + s.html.lastIndexOf('</section>') + '</section>'.length;
  }
  return out + html.slice(pos);
}

/** The set section that makes Chromium shrink the whole book, or null when
 *  no single one does. The PDF only says that the book was shrunk, so the
 *  sections are printed by halves: each trial holds half of what is left,
 *  all of them together less than the book once more. `shrinks(html)`
 *  prints a document and says whether it was; `ms()`: the time left. */
export async function shrinkingSection(html, ids, shrinks, ms) {
  let left = ids.slice();
  let sure = false;
  while (left.length > 1) {
    if (ms() < 500) return null;
    const half = left.slice(0, left.length >> 1);
    sure = await shrinks(onlySections(html, half));
    left = sure ? half : left.slice(half.length);
  }
  return left.length && (sure || await shrinks(onlySections(html, left))) ? left[0] : null;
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
  for (let k = 0, seen = 0; k < 2000 && seen < 12; k++) {
    at = buf.indexOf('stream', at);
    if (at < 0) break;
    const from = at + (buf[at + 6] === 13 ? 8 : 7);
    const isEnd = buf.subarray(at - 3, at).toString('latin1') === 'end';
    at += 6;
    if (isEnd) continue;
    let ops;
    try {
      ops = inflateSync(buf.subarray(from, Math.max(from, buf.indexOf('endstream', from)))).subarray(0, 40000).toString('latin1');
    } catch {
      continue;
    }
    const page = /^\s*(?:q\s+)?(\.\d+|\d+(?:\.\d+)?) 0 0 -[\d.]+ 0 [\d.]+ cm\s/.exec(ops);
    if (!page) continue;
    // the scale the text stands in: the last one before the first tagged content. What stands before that (a page
    // number's own box, a backdrop's) is never shrunk, and reading it hid a book that was; a page without any says nothing
    const text = /\/MCID \d/.exec(ops);
    if (!text) continue;
    const scales = [...ops.slice(page[0].length, text.index).matchAll(/(?:^|\s)(\.\d+|\d+(?:\.\d+)?) 0 0 (?:\.\d+|\d+(?:\.\d+)?) -?[\d.]+ -?[\d.]+ cm(?=\s)/g)];
    if (!scales.length) continue;
    seen += 1;
    best = Math.max(best ?? 0, (Number(page[1]) * Number(scales[scales.length - 1][1])) / 0.75);
  }
  return best;
}

const NUM = '(-?(?:\\d+\\.?\\d*|\\.\\d+))';
const CM = new RegExp('^' + Array(6).fill(NUM).join(' ') + ' cm$');
const TM = new RegExp('^1 0 0 -1 ' + NUM + ' ' + NUM + ' Tm$');
const TD = new RegExp('^' + NUM + ' 0 Td (<[0-9A-F]+> Tj)$');
const num = (v) => String(Math.round(v * 1e6) / 1e6);

/** One page's drawing with the given lines' letters at their true width.
 *  In the page each such line stands with a hair of letter spacing worth
 *  the same width; here that is taken out of every step from letter to
 *  letter, and the line's text is scaled across by what then fills it:
 *  PDF's own way (the text matrix), so it stays the same text, tags and
 *  all. `lines`: { x, top, bottom, room, by } in px from the page's top
 *  left corner. Chromium writes one operator to a line (measured on
 *  Chromium 156), each run of text as BT, its font, `1 0 0 -1 x y Tm`,
 *  then `<glyph> Tj` and `step 0 Td <glyph> Tj`, a ligature between
 *  `/Span<</ActualText (fi) >> BDC` and `EMC`; what does not read so is
 *  left as it is. */
export function scaleText(ops, lines) {
  const out = ops.split('\n');
  let m = [1, 0, 0, 1, 0, 0];
  let height = null;
  const stack = [];
  const runs = new Map(); // line → its runs of text
  for (let i = 0; i < out.length; i++) {
    const op = out[i];
    if (op === 'q') { stack.push(m); continue; }
    if (op === 'Q') { m = stack.pop() ?? m; continue; }
    if (op.endsWith(' cm')) {
      const c = CM.exec(op);
      if (!c) return { ops, done: 0 };
      const [a, b, cc, d, e, f] = c.slice(1).map(Number);
      if (height == null && d < 0) height = f; // the page's own turn, from the top down
      m = [a * m[0] + b * m[2], a * m[1] + b * m[3], cc * m[0] + d * m[2], cc * m[1] + d * m[3], e * m[0] + f * m[2] + m[4], e * m[1] + f * m[3] + m[5]];
      continue;
    }
    if (!op.endsWith(' Tm') || height == null) continue;
    const t = TM.exec(op);
    if (!t || Math.abs(m[0] - 0.75) > 1e-3 || Math.abs(m[3] + 0.75) > 1e-3 || m[1] || m[2]) continue;
    const x = (Number(t[1]) * m[0] + m[4]) / 0.75, y = (height - (Number(t[2]) * m[3] + m[5])) / 0.75;
    const line = lines.find((l) => y > l.top && y < l.bottom && x > l.x - 0.6 && x < l.x + l.room + 0.6);
    if (!line) continue;
    const steps = [];
    let j = i + 1;
    let glyphs = 0;
    for (; j < out.length && out[j] !== 'ET'; j++) {
      const d = TD.exec(out[j]);
      if (d) { steps.push([j, Number(d[1]), d[2]]); glyphs += 1; } else if (/^<[0-9A-F]+> Tj$/.test(out[j])) glyphs += 1; else if (!/^(?:\/Span<<\/ActualText .*>> BDC|EMC)$/.test(out[j])) { glyphs = -1; break; }
    }
    if (!runs.has(line)) runs.set(line, []);
    runs.get(line).push({ i, x, y: t[2], own: Number(t[1]), steps, glyphs });
  }
  let done = 0;
  for (const [line, list] of runs) {
    const all = list.reduce((n, r) => n + r.glyphs, 0);
    const scale = line.room / (line.room - all * line.by);
    if (list.some((r) => r.glyphs < 1) || Math.abs(list[0].x - line.x) > 0.6 || !(Math.abs(scale - 1) <= 0.0205)) continue;
    let before = 0;
    for (const r of list) {
      const x = line.x + scale * (r.x - line.x - before * line.by);
      out[r.i] = num(scale) + ' 0 0 -1 ' + num(r.own + x - r.x) + ' ' + r.y + ' Tm';
      for (const [j, by, rest] of r.steps) out[j] = num(by - line.by) + ' 0 Td ' + rest;
      before += r.glyphs;
    }
    done += 1;
  }
  return { ops: out.join('\n'), done };
}

/** scaleText for the book: every set section's lines, on the page where
 *  its section starts in `doc` (`starts`: section id → 0-based page). */
export function scaleLines(doc, set, starts) {
  const [left, right, top] = set.report.margins;
  const pages = new Map();
  let count = 0;
  for (const [id, s] of set.sections) {
    if (!starts.has(id)) continue;
    for (const [page, x, y0, y1, room, by] of s.scaled) {
      const at = starts.get(id) + page, edge = at % 2 ? left : right;
      if (!pages.has(at)) pages.set(at, []);
      pages.get(at).push({ x: edge + x, top: top + y0, bottom: top + y1, room, by });
      count += 1;
    }
  }
  let done = 0;
  const all = doc.getPages();
  for (const [at, lines] of pages) {
    const node = all[at] && all[at].node;
    if (!node) continue;
    const key = PDFName.of('Contents'), held = node.get(key);
    const list = node.lookup(key) instanceof PDFArray ? node.lookup(key) : null;
    for (let i = 0; i < (list ? list.size() : 1); i++) {
      const ref = list ? list.get(i) : held;
      const stream = doc.context.lookup(ref);
      if (!(stream instanceof PDFRawStream)) continue;
      let ops;
      try { ops = inflateSync(stream.contents).toString('latin1'); } catch { continue; }
      let r;
      try { r = scaleText(ops, lines); } catch { continue; } // the page as printed
      if (!r.done) continue;
      doc.context.assign(ref, PDFRawStream.of(stream.dict, new Uint8Array(deflateSync(Buffer.from(r.ops, 'latin1'), { level: 3 }))));
      done += r.done;
      break;
    }
  }
  return { lines: count, done };
}

/** The engine's account of the book, for the x-beuk-typeset header
 *  (ASCII): "set=N; left=ps-3:columns; paragraphs=N; reset=N; …" or
 *  "off; reason=script:Arabic"; undivided=cs says there are no hyphenation
 *  patterns for the book's language, so no word was divided. */
export function typesetHeader(report, setCount, widths = null) {
  const safe = (s) => String(s).replace(/[^\w:-]/g, '').slice(0, 60);
  if (report.off) return 'off; reason=' + safe(report.off);
  const st = report.stats || {};
  const n = (k) => k + '=' + Math.round(Number(st[k]) || 0);
  // (a display page is never set: it is no news)
  const left = (report.left || []).filter((l) => l.reason !== 'display').slice(0, 60).map((l) => safe(l.id) + ':' + safe(l.reason));
  return ['set=' + setCount, ...(left.length ? ['left=' + left.join(',')] : []), ...(report.undivided ? ['undivided=' + safe(report.undivided)] : []),
    // (lines whose letters kept their stand-in spacing: none, or this renderer's Chromium writes its pages another way)
    ...(widths && widths.done < widths.lines ? ['unscaled=' + (widths.lines - widths.done)] : []), n('paragraphs'), n('kept'), n('reset'), n('lines'), n('justified'), n('over15'), n('over2'), n('hyphens'), n('short'), n('uneven')].join('; ');
}
