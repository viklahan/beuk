// Beuk renderer — the ONLY place user-supplied print-html meets a browser.
//
// The app (src/jobs/tools.ts renderPrintPdf) POSTs the print interior's
// HTML bytes to /render and receives the PDF bytes back. This process
// runs in its own container (deploy/docker-compose.tools.yml, service
// "renderer"): no volumes, read-only root fs, tmpfs /tmp, cap_drop ALL,
// no-new-privileges, mem/cpu/pids limits, no secrets in its env, and an
// internal-only network shared with the app alone (no egress, no db).
//
// Inside the container the document is fenced a second time, in layers:
//   1. Every request the page makes is intercepted (CDP Fetch via
//      Puppeteer request interception) and ABORTED, except the single
//      main-frame navigation to DOC_URL, which is answered with the
//      submitted HTML. data: URLs (the print interior's images and
//      uploaded fonts are data: URIs) never touch the network.
//   2. That answer carries a strict Content-Security-Policy header:
//      no scripts, no frames, no objects, no connections; images,
//      fonts and styles only inline or from data:.
//   3. JavaScript is disabled for the page (buildPrintHtml in the studio
//      emits CSS + markup only — no <script> — so nothing needs it).
//      Our own typesetting engine (typeset.mjs), when the document asks
//      for it, is evaluated over CDP in an isolated world of a page
//      fenced exactly so: the document's scripts stay dead.
//   4. Chromium's own resolver maps every host to NOTFOUND and all
//      traffic (loopback included) is sent to a dead proxy, so even a
//      request that slipped past (1) has nowhere to go.
//   5. A fresh browser with a fresh profile dir in tmpfs per job, a
//      hard wall-clock timeout that SIGKILLs it, an input size cap, and
//      one render at a time (a second concurrent request gets 503).
//
// Why --no-sandbox: Chromium's own sandbox needs user namespaces or a
// setuid helper; Docker's default seccomp profile plus cap_drop ALL
// forbid both. The container (no secrets, no volumes, no network but
// the app, non-root, read-only) IS the sandbox boundary here.
//
// Sources:
//   Puppeteer request interception: https://pptr.dev/guides/network-interception
//   Page.pdf options (preferCSSPageSize, printBackground):
//     https://pptr.dev/api/puppeteer.pdfoptions
//   Chromium --host-resolver-rules / --proxy-server / --proxy-bypass-list:
//     https://www.chromium.org/developers/design-documents/network-settings/
//     https://chromium.googlesource.com/chromium/src/+/HEAD/net/docs/proxy.md
//   CSP directives: https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Content-Security-Policy

import http from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { planSections, needsFinishing, withPageMap, startPages, blanksFor, stampable, finalHtml, stampCss, stampSpreads } from './spreads.mjs';
import { bleedConfig, applyBleed } from './bleed.mjs';
import { mayReachOut, mendBook, mendEdges } from './edges.mjs';
import { listed, openSlots, withNumbers, holds, linkedTo, contentsHeader } from './contents.mjs';
import { headsConfig, withHeadsCss, pageHeads, headTexts, headsDocument, stampHeads, pageCountOf } from './heads.mjs';
import { footnoteConfig, ownNoteNames, measureNotes, readNoteInk, settleFootnotes, placedHtml, misplaced, withRefMap, readDests, placementsIn, stampFootnotes, footnoteHeader, FALLBACK } from './footnotes.mjs';

import { typesetConfig, typesetBook, typesetHtml, typesetNotes, typesetMisfits, typesetHeader, printScale, shrinkingSection, scaleLines, typesetUntil } from './typeset.mjs';

// How long the typesetting engine may take to set the sections, as a share
// of the job's time; past it the book prints as it does without the engine.
const TYPESET_SHARE = Number(process.env.RENDER_TYPESET_SHARE ?? 1.2);
// What a book the engine sets may take on top of the job's time, as a share
// of it: that much is the engine's to set the book, print it and see that it
// came out as set (see typesetUntil). From then on nothing is held back for
// a plain print, which could only take longer than what is left to do. With
// the defaults 108 s for the setting, 180 to the first print, 270 in all; on
// a browser slowed six times a book of 17 MB, 263 pages and 193 notes was set
// in 54 s and finished in 88.
const TYPESET_GRACE = Number(process.env.RENDER_TYPESET_GRACE ?? 2);
// The share of the job's time the page-bottom notes may take to settle;
// a section not settled by then keeps its notes at its end.
const FOOTNOTE_SHARE = Number(process.env.RENDER_FOOTNOTE_SHARE ?? 0.55);
// Pages settling sections at once.
const FOOTNOTE_PAGES = Math.max(1, Math.min(4, Number(process.env.RENDER_FOOTNOTE_PAGES ?? 2)));

const PORT = Number(process.env.RENDER_PORT ?? 3100);
const CHROMIUM = process.env.RENDER_CHROMIUM_BIN ?? '/usr/bin/chromium';
const MAX_BYTES = Number(process.env.RENDER_MAX_BYTES ?? 52_428_800);
const TIMEOUT_MS = Number(process.env.RENDER_TIMEOUT_MS ?? 90_000);

// Chromium made this many times slower, to test what a slow server does.
const CPU_SLOWDOWN = Number(process.env.RENDER_CPU_SLOWDOWN ?? 1);

// A name under the reserved .invalid TLD (RFC 2606) — it can never
// resolve, and it is only ever answered by our own interception.
const DOC_URL = 'http://beuk-render.invalid/document.html';

const CSP = [
  "default-src 'none'",
  "script-src 'none'",
  "style-src 'unsafe-inline' data:",
  'img-src data:',
  'font-src data:',
  'media-src data:',
  "frame-src 'none'",
  "child-src 'none'",
  "worker-src 'none'",
  "object-src 'none'",
  "connect-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

const CHROMIUM_ARGS = [
  '--no-sandbox',
  '--disable-gpu',
  '--disable-dev-shm-usage',
  '--hide-scrollbars',
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-extensions',
  '--disable-sync',
  '--disable-background-networking',
  '--disable-component-update',
  '--disable-default-apps',
  '--disable-domain-reliability',
  '--metrics-recording-only',
  '--mute-audio',
  '--host-resolver-rules=MAP * ~NOTFOUND',
  '--proxy-server=http://127.0.0.1:9',
  '--proxy-bypass-list=<-loopback>',
];

let busy = false;

function send(res, status, body, type = 'application/json') {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
  res.writeHead(status, { 'content-type': type, 'content-length': buf.length });
  res.end(buf);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers['content-length'] ?? NaN);
    if (Number.isFinite(declared) && declared > MAX_BYTES) {
      reject(Object.assign(new Error('too large'), { status: 413 }));
      return;
    }
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BYTES) {
        reject(Object.assign(new Error('too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function render(body, account = {}) {
  const given = ownNoteNames(Buffer.isBuffer(body) ? body.toString('utf8') : String(body));
  const asked = typesetConfig(given);
  let last = Date.now() + TIMEOUT_MS * (1 + (asked ? TYPESET_GRACE : 0));
  if (asked) {
    try {
      return await printBook(given, asked, account, last);
    } catch (err) {
      // out of time, or a fault: a fresh browser, and the book as it prints without the engine
      const why = err && err.message === 'timeout' ? 'time' : 'error';
      console.error('typeset: off, ' + why + (why === 'error' ? ': ' + (err && err.message) : ''));
      for (const k of Object.keys(account)) delete account[k];
      account.typeset = { off: why };
      if (err && err.at) last += Date.now() - err.at; // what stopping it took is not the book's to pay
    }
  }
  return printBook(given, null, account, last);
}

async function printBook(asGiven, asked, account, last) {
  // The Contents page's numbers (contents.mjs): the book is laid out with
  // room for them, and they are written into what is printed. `numbering`
  // is off once they did not hold: the book then prints without them.
  const entries = listed(asGiven);
  const given = entries.length ? openSlots(asGiven) : asGiven;
  let numbering = entries.length > 0;
  const contents = entries.length ? (account.contents = { entries: entries.length, numbered: 0, reason: 'none' }) : null;
  const numbersOff = (reason) => { numbering = false; Object.assign(contents, { numbered: 0, reason }); console.log('contents: printed without page numbers, ' + reason); };
  const numbersIn = () => Object.assign(contents, { numbered: entries.length });
  const fill = (html, starts) => (entries.length ? withNumbers(html, numbering ? starts : null) : html);
  // The document the page is answered with: page-bottom notes' own
  // measuring passes (see footnotes.mjs), the page map, then the final
  // one (see spreads.mjs). A book with no side to keep, no spread and
  // no page-bottom notes is rendered in one plain pass, as before.
  // What is printed: the document as given, or with the sections our own
  // typesetting engine has set in place of the originals (typeset.mjs).
  let html = given;
  const started = Date.now();
  // When the work must be done: the plain print has the job's whole time
  // from when the engine gave way (see typesetUntil), and what the engine
  // did not use.
  let from = started;
  let until = 0;
  let expire = () => {};
  const allow = (at) => { until = Math.min(at, last); clearTimeout(timer); timer = setTimeout(() => expire(), Math.max(0, until - Date.now())); };
  const footnotes = { placed: 0, kept: 0, passes: 0, fallbacks: [] };
  // Bleed (bleed.mjs): asked for by the document, added to the finished
  // PDF last, once every page's side is final.
  const bleed = bleedConfig(html);
  // Running heads (heads.mjs): asked for by the document, stamped onto
  // the finished pages before bleed is added.
  const heads = headsConfig(html);
  const profile = await mkdtemp(path.join(os.tmpdir(), 'beuk-render-'));
  let browser = null;
  let timer = null;
  const blocked = [];
  try {
    const work = (async () => {
      browser = await puppeteer.launch({
        executablePath: CHROMIUM,
        headless: true,
        pipe: true, // CDP over a pipe: no debugging TCP port is opened
        userDataDir: profile,
        args: CHROMIUM_ARGS,
        env: { HOME: profile, XDG_CONFIG_HOME: profile, XDG_CACHE_HOME: profile, PATH: process.env.PATH ?? '' },
      });
      // A fenced page that prints whatever document it is handed; each
      // page answers its own navigation with its own document.
      const openPage = async () => {
        const page = await browser.newPage();
        if (CPU_SLOWDOWN > 1) await page.emulateCPUThrottling(CPU_SLOWDOWN);
        let doc = '';
        await page.setJavaScriptEnabled(false);
        await page.setRequestInterception(true);
        page.on('request', (request) => {
          if (request.isInterceptResolutionHandled()) return;
          const url = request.url();
          if (url.startsWith('data:')) {
            request.continue();
            return;
          }
          if (url === DOC_URL && request.isNavigationRequest() && request.frame() === page.mainFrame()) {
            request.respond({
              status: 200,
              contentType: 'text/html; charset=utf-8',
              headers: { 'content-security-policy': CSP, 'cache-control': 'no-store' },
              body: doc,
            });
            return;
          }
          if (blocked.length < 200) blocked.push(url.slice(0, 200));
          request.abort('blockedbyclient');
        });
        // Same print parameters the previous in-app `chromium --headless
        // --print-to-pdf --no-pdf-header-footer` call used: Chromium's
        // headless command harness hard-codes printBackground and
        // preferCSSPageSize to true and tags the PDF unless told not to
        // (https://chromium.googlesource.com/chromium/src/+/HEAD/components/headless/command_handler/headless_command.js),
        // and --no-pdf-header-footer turned displayHeaderFooter off.
        const load = async (h) => {
          doc = h;
          await page.goto(DOC_URL, { waitUntil: 'load', timeout: TIMEOUT_MS });
        };
        const print = async (h) => {
          await load(h);
          return Buffer.from(await page.pdf({
            preferCSSPageSize: true,
            printBackground: true,
            displayHeaderFooter: false,
            tagged: true,
            timeout: TIMEOUT_MS,
          }));
        };
        return Object.assign(print, { page, load });
      };
      const printDoc = await openPage();
      // Page-bottom notes first: each section with notes is settled on
      // its own, and comes back with its pages cut where its notes need.
      let fn = null;
      let notes = null;
      let passes = 0;
      // The typesetting engine, when the document asks for it. `set` is
      // what it set, null when it set nothing; whatever goes wrong here,
      // the book prints as it does without it.
      let set = null;
      const givenPlan = planSections(given);
      // What the rounds of setting the book remember: each left-out
      // section's settled notes, and the sections whose notes the book
      // sent back to their end (settled again there, their pages would
      // change under the sections after them every round).
      const settled = new Map();
      const returned = new Set();
      const lapse = (why) => { returned.clear(); account.typeset = { off: why }; set = null; html = given; from = Date.now(); allow(last); console.log('typeset: off, ' + why); };
      const typesetting = async (skip, counts) => {
        try {
          const left = () => Math.min(started + TIMEOUT_MS * TYPESET_SHARE, until) - Date.now();
          if (left() < 500) return lapse('time');
          if (!notes && footnoteConfig(given)) {
            notes = await measureNotes({ html: given, render: (h) => { passes += 1; return printDoc(h); }, ink: () => readNoteInk(printDoc.page) });
          }
          const page = await openPage();
          try {
            const t = Date.now();
            set = await typesetBook({ html: given, config: asked, page, plan: givenPlan, notes, skip, counts, ms: left, loaded: (load) => allow(started + typesetUntil(load, !!notes, TIMEOUT_MS, TYPESET_GRACE)) });
            account.typeset = set.report;
            account.set = set.sections.size;
            if (set.report.off) return lapse(set.report.off);
            html = typesetHtml(given, set);
            console.log('typeset: ' + set.sections.size + ' section(s) in ' + (Date.now() - t) + ' ms; ' + typesetHeader(set.report, set.sections.size));
            if (!set.sections.size) { set = null; html = given; }
          } finally {
            await Promise.race([page.page.close().catch(() => {}), new Promise((r) => setTimeout(r, 1000))]);
          }
        } catch (err) {
          console.error('typeset: ' + (err && err.message ? err.message : err));
          lapse(err && err.message === 'time' ? 'time' : 'error');
        }
      };
      if (asked) await typesetting(new Map(), new Map());
      const settle = async () => {
        fn = null;
        if (!footnoteConfig(html)) return;
        // Sections settle independently: a second page lets two settle
        // at once (the container has a CPU and a half).
        const pool = [printDoc];
        for (let i = 1; i < FOOTNOTE_PAGES; i++) pool.push(await openPage());
        fn = await settleFootnotes({
          html,
          // a section is measured as it will print: a stamped spread's
          // in-page pictures already stood down (see spreads.stampCss)
          extraCss: stampCss(await stampable(planSections(html))),
          render: (h) => { passes += 1; return printDoc(h); },
          pool: pool.map((r) => (h) => { passes += 1; return r(h); }),
          // (with the engine at work the sections it left have a share of its time: what they lack is theirs alone to pay)
          deadline: from + (set ? until - from : TIMEOUT_MS) * FOOTNOTE_SHARE,
          log: (m) => console.log(m),
          notes,
          ink: () => readNoteInk(printDoc.page),
          skip: set ? new Set([...set.sections.keys(), ...returned]) : null,
          memory: settled,
        });
        footnotes.passes = passes;
        if (fn && set) {
          // the notes of the sections the engine set: it chose their pages with the notes in mind
          const more = typesetNotes(html, set, notes);
          fn.results = fn.results.concat(more);
          fn.refIds = fn.refIds.concat(more.flatMap((r) => r.refIds));
          fn.placed += more.reduce((n, r) => n + r.hide.length, 0);
          for (const r of more) {
            const left = r.notes.length - r.hide.length;
            fn.kept += left;
            if (left) fn.fallbacks.push({ id: r.sec.id, reason: FALLBACK.note, notes: left });
          }
          for (const s of notes ? notes.secs : []) {
            if (!returned.has(s.sec.id) || set.sections.has(s.sec.id)) continue;
            fn.kept += s.notes.length;
            fn.fallbacks.push({ id: s.sec.id, reason: FALLBACK.book, notes: s.notes.length });
          }
        }
        if (fn) Object.assign(footnotes, { placed: fn.placed, kept: fn.kept, fallbacks: fn.fallbacks.slice() });
        if (fn && !fn.results.length) fn = null;
      };
      await settle();
      // sections whose settled notes go back to their end, and why
      // (FALLBACK.book / FALLBACK.final) — reported with the PDF
      const dropNotes = (lost, reason) => {
        const n = lost.reduce((k, r) => k + r.hide.length, 0);
        footnotes.kept += n;
        footnotes.placed -= n;
        for (const r of lost) if (r.hide.length) footnotes.fallbacks.push({ id: r.sec.id, reason, notes: r.hide.length });
      };
      // The page map, the final pass and the stamping, for a document
      // with or without page-bottom notes. Returns null when the final
      // pass put a settled section's references on other pages than
      // its own pass did (then the book is finished again with every
      // note at its section's end — a note is never drawn astray).
      // The running heads, drawn over the finished pages: each page's
      // head from where the sections start, typeset by Chromium in the
      // book's own type (see heads.mjs). `strip`: measuring names to take
      // out of the file on the way.
      const drawHeads = async (out, plan, starts, before, strip = [], touch = null) => {
        const pageCount = await pageCountOf(out);
        const { texts, index } = headTexts(pageHeads({ plan, starts, before, pageCount, cfg: heads }));
        if (!texts.length && !strip.length && !touch) return out;
        const headsPdf = texts.length ? await printDoc(headsDocument(html, texts, heads)) : null;
        const r = await stampHeads(out, headsPdf, index, strip, touch);
        console.log('heads: ' + r.drawn + ' drawn (' + texts.length + ' distinct)');
        return r.pdf;
      };
      // Ink that crosses a page's edge goes to its own page (edges.mjs).
      const mend = mayReachOut(given) ? (doc, rooms) => { const n = mendEdges(doc, rooms); if (n) console.log('edges: ink given back over ' + n + ' page edge(s)'); return n; } : null;
      // (first of all: a line looks the same on both pages it is drawn on only until its letters get their width)
      const touched = (starts) => { const w = widen(starts); return w && mend ? (doc, rooms) => { mend(doc, rooms); w(doc); } : w ?? mend; };
      // The lines the engine set with their letters a hair wider or
      // narrower get that width in the finished file.
      const widen = (starts) => (set && [...set.sections.values()].some((s) => s.scaled.length)
        ? (doc) => { account.widths = scaleLines(doc, set, starts); console.log('typeset: letters\' width set on ' + account.widths.done + ' of ' + account.widths.lines + ' line(s)'); }
        : null);
      // Every section the engine set must come out in print on the pages
      // it was given; `starts` are the pages measured.
      const shrunk = (pdf) => (printScale(pdf) ?? 1) < 0.999;
      const misfits = async (plan, starts, pdf, blanks = 0) => {
        if (shrunk(pdf)) return { bad: [{ id: 'book', reason: 'shrunk' }], pages: new Map() };
        const r = typesetMisfits(set, plan, starts, blanksFor(plan, starts).finalStart, (await pageCountOf(pdf)) - blanks);
        if (r.bad.length) console.log('typeset: ' + r.bad.map((b) => b.id + ' (' + b.reason + ')').join(', ') + ' did not print as set');
        return r;
      };
      const engineStarts = () => (set.report.starts ? new Map(Object.entries(set.report.starts)) : null);
      const finish = async (fnNow) => {
        let source = fnNow ? placedHtml(html, fnNow.results) : html;
        let plan = planSections(source);
        if (!needsFinishing(plan) && !fnNow) {
          if (!numbering) source = fill(source, null);
          if (mend && !heads && !set && !numbering) return mendBook(await printDoc(source), mend);
          if (!heads && !set && !numbering) return printDoc(source);
          // one plain pass that also maps where every section starts
          const linked = linkedTo(source);
          const ours = plan.filter((s) => !linked.has(s.id));
          const map = withPageMap(heads ? withHeadsCss(source, heads) : source, ours);
          const began = Date.now();
          const print = async (doc) => {
            const pdf = await printDoc(doc), starts = await startPages(pdf);
            return { pdf, starts, misfits: set ? await misfits(plan, starts, pdf) : null };
          };
          // the engine knows where its sections start: its numbers go in at once, and are checked. Without it the first
          // print is the book as it is without numbers, good to keep should they not hold or should there be no time;
          // it tells where the sections start, and the next may tell better, if the numbers made the Contents longer
          let said = numbering && set ? engineStarts() : null;
          let done = await print(fill(map, said));
          const first = said ? null : done, took = Date.now() - began;
          for (let again = 0; !done.misfits?.bad.length && numbering && !holds(entries, said, done.starts); again++) {
            if (set) allow(last);
            if (!entries.every((id) => done.starts.has(id))) numbersOff('unknown');
            else if (again > 1) numbersOff('moved');
            else if (first && until - Date.now() < 1.5 * took + 2000) numbersOff('time');
            said = numbering ? done.starts : null;
            done = numbering ? await print(fill(map, said)) : first ?? await print(fill(map, null));
          }
          if (done.misfits?.bad.length) return { misfits: done.misfits };
          if (numbering) numbersIn();
          const { pdf: out, starts: at } = done;
          const names = ours.map((s) => s.id);
          return heads ? drawHeads(out, plan, at, new Set(), names, touched(at)) : (await stampHeads(out, null, [], names, touched(at))).pdf;
        }
        // With notes placed, a check that every section set in the book
        // breaks where it broke on its own; one that does not keeps its
        // notes at its end instead.
        // The page map is measured wearing the final pass's own rules, so
        // the pages it counts are the pages that print.
        let stamped = await stampable(plan);
        let starts = null;
        // The engine knows how long its sections are, so the page map is
        // printed with the blank pages it expects already in: when those
        // are the right ones, the map is the finished document too, and
        // the book is printed once instead of twice. (Not where a link
        // leads to a section: the map's names are taken out again.)
        let expected = set && set.report.blanks && !source.includes('href="#ps-') ? new Set(set.report.blanks) : null;
        const dressed = (blanks) => (heads ? withHeadsCss(finalHtml(source, blanks, stamped), heads) : finalHtml(source, blanks, stamped));
        let printed = null;
        let said = null; // where the numbers printed say the sections start
        for (let attempt = 0; attempt < 3; attempt++) {
          const inMap = expected ?? new Set();
          said = numbering && expected ? engineStarts() : null;
          const map = withRefMap(withPageMap(expected ? dressed(inMap) : finalHtml(source, inMap, stamped), plan), fnNow ? fnNow.refIds : []);
          const mapPdf = await printDoc(said || !numbering ? fill(map, said) : map);
          starts = await startPages(mapPdf);
          printed = expected ? mapPdf : null;
          if (inMap.size) {
            // every name's page as if there were none: that is how the blanks are worked out
            const at = plan.filter((x) => inMap.has(x.id) && starts.has(x.id)).map((x) => starts.get(x.id));
            starts = new Map([...starts].map(([id, p]) => [id, p - at.filter((q) => q <= p).length]));
          }
          if (set) {
            const r = await misfits(plan, starts, mapPdf, inMap.size);
            if (r.bad.length && inMap.size && r.bad[0].reason !== 'shrunk') { expected = null; attempt -= 1; continue; } // the blanks were not what was thought: map without them
            if (r.bad.length) return { misfits: r };
          }
          const bad = fnNow ? misplaced(fnNow.results, starts) : [];
          if (!bad.length) {
            if (set) allow(last); // it holds: only the last print and the stamping are left (see TYPESET_GRACE)
            break;
          }
          const ours = bad.filter((r) => !r.model);
          if (set && ours.length) return { misfits: { bad: ours.map((r) => ({ id: r.sec.id, reason: 'print-notes' })), pages: new Map() } };
          console.log('footnotes: ' + bad.map((r) => r.sec.id).join(', ') + ' broke differently in the book; notes kept at the section end');
          dropNotes(bad, FALLBACK.book);
          if (set) for (const r of bad) returned.add(r.sec.id);
          fnNow.results = attempt < 1 ? fnNow.results.filter((r) => !bad.includes(r)) : [];
          if (!fnNow.results.length) return finish(null);
          fnNow.refIds = fnNow.results.flatMap((r) => r.refIds);
          source = placedHtml(html, fnNow.results);
          plan = planSections(source);
          stamped = await stampable(plan);
        }
        const { before, finalStart } = blanksFor(plan, starts);
        const names = plan.map((s) => s.id);
        if (printed && !(before.size === expected.size && [...before].every((id) => expected.has(id)))) printed = null;
        if (printed && numbering && !holds(entries, said, finalStart)) printed = null;
        if (numbering && !entries.every((id) => finalStart.has(id))) { numbersOff('unknown'); return finish(fnNow); }
        // (named in the final pass too, to be read back; what the book links to is named already)
        const linked = numbering && !printed ? linkedTo(source) : null;
        const checked = linked ? [...new Set(entries)].filter((id) => !linked.has(id)) : [];
        // The final pass names its references too: the notes are drawn
        // by where the shipped pages put them, not by where they were
        // expected.
        let out = printed ?? await printDoc(fill(withRefMap(dressed(before), [...(fnNow ? fnNow.refIds : []), ...checked]), finalStart));
        if (set && !printed && shrunk(out)) return { misfits: { bad: [{ id: 'book', reason: 'shrunk' }], pages: new Map() } };
        if (numbering && !printed && !holds(entries, finalStart, await startPages(out))) { numbersOff('moved'); return finish(fnNow); }
        if (numbering) numbersIn();
        const strip = printed ? names : checked;
        let sections = null;
        if (fnNow) {
          sections = placementsIn(fnNow.results, (await readDests(out)).dests);
          if (!sections) return null;
        }
        if (stamped.size) out = await stampSpreads(out, plan, finalStart, stamped, bleed);
        if (fnNow) out = (await stampFootnotes(out, fnNow.notesPdf, sections, fnNow.cfg, fnNow.refIds)).pdf;
        if (heads) out = await drawHeads(out, plan, finalStart, before, strip, touched(finalStart));
        else if (strip.length || widen(finalStart)) out = (await stampHeads(out, null, [], strip, touched(finalStart))).pdf;
        else if (mend) out = await mendBook(out, mend);
        return out;
      };
      let out = await finish(fn);
      const skip = new Map();
      const counts = new Map();
      const sided = new Set();
      for (let again = 0; out ? out.misfits : set; again++) {
        // set once more, knowing how the pages fell and without what did
        // not come out; if that does not hold either, today's output
        let small = out && out.misfits.bad.some((b) => b.reason === 'shrunk');
        if (small && again < 3) {
          // one section may cost the book itself, not the engine
          const id = await shrinkingSection(html, [...set.sections.keys()], async (h) => shrunk(await printDoc(h)), () => Math.min(started + TIMEOUT_MS * TYPESET_SHARE, until) - Date.now());
          if (id) { out.misfits.bad = [{ id, reason: 'shrunk' }]; small = false; console.log('typeset: ' + id + ' made Chromium shrink the book; left out'); }
        }
        if (small) lapse('shrunk');
        // (each round leaves out what did not hold, so it ends; but not at the cost of the job)
        else if (!out || again > 3 || (again > 1 && Date.now() - started > TIMEOUT_MS * TYPESET_SHARE)) lapse(out ? 'print' : 'print-notes');
        else {
          // (on the wrong side once: the pages of the sections before it are known now. Twice: it is left out, but
          // only the first such, since those after it are out by the same page)
          let left = false;
          for (const b of out.misfits.bad) {
            if (b.reason === 'side') {
              if (left || !sided.has(b.id)) { sided.add(b.id); continue; }
              left = true;
            }
            skip.set(b.id, b.reason);
            counts.delete(b.id);
          }
          for (const [id, n] of out.misfits.pages) if (!set.sections.has(id)) counts.set(id, n);
          await typesetting(skip, counts);
        }
        await settle();
        out = await finish(fn);
      }
      if (!out) {
        console.log('footnotes: the final pass moved a reference; every note kept at its section end');
        dropNotes(fn.results, FALLBACK.final);
        out = await finish(null);
      }
      return bleed ? applyBleed(out, bleed) : out;
    })();
    // If the timeout wins, the browser is killed below and `work`
    // rejects later; that late rejection must not crash the process.
    work.catch(() => {});
    const timeout = new Promise((_, reject) => { expire = () => reject(Object.assign(new Error('timeout'), { status: 504, at: Date.now() })); });
    allow(started + (asked ? typesetUntil(null, false, TIMEOUT_MS, TYPESET_GRACE) : TIMEOUT_MS));
    const pdf = await Promise.race([work, timeout]);
    return { pdf, blocked, footnotes };
  } finally {
    clearTimeout(timer);
    if (browser) {
      const proc = browser.process();
      await Promise.race([browser.close().catch(() => {}), new Promise((r) => setTimeout(r, 3000))]);
      try {
        if (proc && proc.exitCode === null) proc.kill('SIGKILL');
      } catch {
        /* already gone */
      }
    }
    await rm(profile, { recursive: true, force: true }).catch(() => {});
  }
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'GET' && req.url === '/health') {
    return send(res, 200, { ok: true, busy, maxBytes: MAX_BYTES, timeoutMs: TIMEOUT_MS });
  }
  if (req.method !== 'POST' || req.url !== '/render') return send(res, 404, { error: 'not found' });
  if (busy) return send(res, 503, { error: 'the renderer is busy with another job' });
  busy = true;
  try {
    let html;
    try {
      html = await readBody(req);
    } catch (err) {
      return send(res, err.status ?? 400, {
        error: err.status === 413 ? `the print interior is larger than the renderer accepts (${MAX_BYTES} bytes)` : 'could not read the request body',
      });
    }
    if (!html.length) return send(res, 400, { error: 'empty document' });
    const started = Date.now();
    const account = {};
    const { pdf, blocked, footnotes } = await render(html, account);
    console.log(
      `render ok: ${html.length} B html -> ${pdf.length} B pdf in ${Date.now() - started} ms; ${blocked.length} request(s) blocked` +
        (footnotes.passes ? `; footnotes: ${footnotes.placed} at the page foot, ${footnotes.kept} at the section end, ${footnotes.passes} measuring pass(es)` : ''),
    );
    res.setHeader('x-beuk-blocked-requests', String(blocked.length));
    if (footnotes.passes) res.setHeader('x-beuk-footnotes', footnoteHeader(footnotes));
    if (account.contents) res.setHeader('x-beuk-contents', contentsHeader(account.contents));
    if (account.typeset) res.setHeader('x-beuk-typeset', typesetHeader(account.typeset, account.set ?? 0, account.widths));
    return send(res, 200, pdf, 'application/pdf');
  } catch (err) {
    const status = err && err.status === 504 ? 504 : 500;
    console.error(`render failed (${status}):`, err && err.message ? err.message : err);
    return send(res, status, {
      error:
        status === 504
          ? `the renderer did not finish within ${TIMEOUT_MS} ms and was stopped`
          : `the renderer failed: ${String(err && err.message ? err.message : err).slice(0, 300)}`,
    });
  } finally {
    busy = false;
  }
});

server.requestTimeout = TIMEOUT_MS + 30_000;
server.listen(PORT, '0.0.0.0', () => {
  console.log(`beuk renderer listening on :${PORT} (max ${MAX_BYTES} B, timeout ${TIMEOUT_MS} ms)`);
});
