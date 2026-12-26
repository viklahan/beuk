import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, decodePDFRawStream, type PDFObject } from 'pdf-lib';
import { parseContentsHeader } from '../src/jobs/tools.ts';
// @ts-expect-error — a plain ES module of the renderer, no type declarations
import * as ct from '../deploy/renderer/contents.mjs';

/* BEUK:tocnumbers — the page numbers of the printed Contents page (deploy/renderer/contents.mjs): the plain functions, then
   the real server with a real Chromium. What is read there is the finished PDF: each number as it is drawn, against the page
   its section's own first words are drawn on. */

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const slot = (id: string) => `<span class="toc-no" data-for="${id}"></span>`;

test('the slots are filled with the page each section starts on, or none of them is', () => {
  const html = `<li>A${slot('ps-1')}</li><li>B${slot('ps-12')}</li>`;
  assert.deepEqual(ct.listed(html), ['ps-1', 'ps-12']);
  const open = ct.openSlots(html);
  assert.match(open, /data-for="ps-1">\u00a0<\/span>/, 'open, so it is measured with its room');
  assert.equal(ct.withNumbers(open, new Map([['ps-1', 0], ['ps-12', 311]])), html.replace('ps-1"></', 'ps-1">1</').replace('ps-12"></', 'ps-12">312</'));
  assert.equal(ct.withNumbers(open, null), html, 'no numbers: the document as it was given');
  assert.equal(ct.withNumbers(open, new Map([['ps-1', 0]])), html, 'one unknown: none is claimed');
  assert.equal(ct.withNumbers('<p>no Contents</p>', new Map()), '<p>no Contents</p>');
});

test('numbers hold only when every section starts where they say', () => {
  const said = new Map([['ps-1', 2], ['ps-2', 9]]);
  assert.equal(ct.holds(['ps-1', 'ps-2'], said, new Map([['ps-1', 2], ['ps-2', 9], ['ps-3', 1]])), true);
  assert.equal(ct.holds(['ps-1', 'ps-2'], said, new Map([['ps-1', 2], ['ps-2', 10]])), false);
  assert.equal(ct.holds(['ps-1', 'ps-2'], said, new Map([['ps-1', 2]])), false);
  assert.equal(ct.holds(['ps-9'], said, new Map()), false, 'known to neither is not agreement');
  assert.equal(ct.holds(['ps-1'], null, said), false);
});

test('the answer\'s header is read back as it was written, and nothing else is', () => {
  assert.deepEqual(parseContentsHeader(ct.contentsHeader({ entries: 28, numbered: 28, reason: 'none' })), { entries: 28, numbered: 28, reason: null });
  assert.deepEqual(parseContentsHeader(ct.contentsHeader({ entries: 28, numbered: 0, reason: 'time' })), { entries: 28, numbered: 0, reason: 'time' });
  for (const x of [null, undefined, '', 'yes', 'entries=2', 'entries=2; numbered=x', 'entries=2; numbered=2; <b>']) assert.equal(parseContentsHeader(x), null);
});

/* ------------------------------ the real server ------------------------------ */

const CHROMIUM = [process.env.RENDER_CHROMIUM_BIN, process.env.CHROMIUM, '/opt/pw-browsers/chromium', '/usr/bin/chromium'].find((p) => p && existsSync(p));
const skip = !CHROMIUM ? 'no Chromium here (set RENDER_CHROMIUM_BIN)'
  : !existsSync(path.join(REPO, 'deploy/renderer/node_modules/puppeteer-core')) ? 'the renderer\'s own packages are not installed (npm ci in deploy/renderer)' : false;

async function start(env: Record<string, string> = {}): Promise<{ url: string; proc: ChildProcess }> {
  const s = createServer();
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok));
  const { port } = s.address() as { port: number };
  await new Promise((ok) => s.close(ok));
  const proc = spawn(process.execPath, ['server.mjs'], { cwd: path.join(REPO, 'deploy/renderer'), env: { ...process.env, RENDER_PORT: String(port), RENDER_CHROMIUM_BIN: CHROMIUM!, ...env }, stdio: 'ignore' });
  const url = `http://127.0.0.1:${port}`;
  for (let k = 0; k < 100; k++) {
    if (await fetch(url + '/health').then((r) => r.ok, () => false)) return { url, proc };
    await new Promise((ok) => setTimeout(ok, 100));
  }
  proc.kill();
  throw new Error('the renderer did not start');
}

/** The studio's rules for the page in short (printContentsCss, and the book's own). The page prints its number in roman
 *  figures here, so what reads as a plain number is an entry's. */
const SET = '<meta name="beuk-typeset" content="{}"/>';
const CSS = `@page { size: 5in 8in; margin: 0.6in; @bottom-center { content: counter(page, upper-roman); } }
body { margin: 0; font-family: 'Liberation Serif', 'DejaVu Serif', serif; font-size: 11pt; line-height: 16pt; } p { margin: 0; }
.print-sec { break-before: page; } .print-sec:first-of-type { break-before: auto; } .print-blank { break-before: page; break-after: page; height: 1px; }
.toc-list { list-style: none; margin: 0; padding: 0; } .toc-list li { display: flex; align-items: baseline; gap: 0.5em; margin: 0 0 0.7em 0; }
.toc-dots { flex: 1; border-bottom: 1px dotted currentColor; }
.toc-no { display: none; } .toc-list li:has(> .toc-no:not(:empty)) { align-items: last baseline; }
.toc-list li:has(> .toc-no:not(:empty)) > :first-child { min-width: 0; max-width: calc(100% - 4ch - 2em); overflow-wrap: anywhere; }
.toc-list li:has(> .toc-no:not(:empty)) > .toc-dots { min-width: 0.9em; }
.toc-list li:has(> .toc-no:not(:empty)) > .toc-no { display: block; flex: none; white-space: nowrap; }`;
const LONG = 'and all that followed from it in the winter of the long frost, as the harbour told it afterwards';
/** A title, Contents of `n` entries, and `n` chapters of different lengths, each opening "opening<k>x". */
function book(n: number, { head = '', css = '', attrs = 'lang="en"', side = '', link = false, extra = '' } = {}): string {
  const ids = Array.from({ length: n }, (_, k) => `ps-${k + 2}`);
  const li = ids.map((id, k) => { const l = `<span class="toc-label">Chapter ${'abcdefghij'[k % 10]}${k % 4 === 3 ? ' ' + LONG : ''}</span>`; return `<li${k % 3 ? ' class="toc-child"' : ''}>${link ? `<a class="toc-link" href="#${id}">${l}</a>` : l}<span class="toc-dots"></span>${slot(id)}</li>`; }).join('');
  const chapters = ids.map((id, k) => `<section class="print-sec chapter-sec" id="${id}"${side ? ` data-start="${side}"` : ''}><p>opening${k}x</p>${'<p>The ferry left the harbour at first light and nobody answered.</p>'.repeat(10 + ((k * 37) % 90))}</section>`).join('\n');
  return `<!DOCTYPE html><html ${attrs}><head><meta charset="utf-8"/>${head}<title>T</title><style>${CSS}\n${css}</style></head><body>
<section class="print-sec" id="ps-0"><p>The Meridian</p></section>
<section class="print-sec" id="ps-1"><div class="toc"><h1>Contents</h1><ol class="toc-list">${li}${extra}</ol></div></section>
${chapters}</body></html>`;
}

const roman = (n: number) => { let out = ''; for (const [v, t] of [[100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']] as const) while (n >= v) { out += t; n -= v; } return out; };
type Run = { text: string; x: number };
/** Each page's runs of text as drawn, through the fonts' ToUnicode maps, with where each starts across the page. */
async function read(pdf: Uint8Array): Promise<{ pages: Run[][]; links: string[]; names: string[] }> {
  const d = await PDFDocument.load(pdf, { updateMetadata: false });
  const N = PDFName.of, look = (o: PDFObject | undefined) => (o ? d.context.lookup(o) : undefined);
  const bytes = (s: PDFObject | undefined) => (s instanceof PDFRawStream ? Buffer.from(decodePDFRawStream(s).decode()).toString('latin1') : '');
  const mapOf = (font: PDFDict) => {
    const m = new Map<string, string>(), t = bytes(look(font.get(N('ToUnicode'))));
    const uni = (h: string) => Buffer.from(h, 'hex').swap16().toString('utf16le');
    for (const b of t.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) for (const x of b[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) m.set(x[1].toUpperCase(), uni(x[2]));
    for (const b of t.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) for (const x of b[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) {
      const lo = parseInt(x[1], 16), to = parseInt(x[3], 16);
      for (let g = lo; g <= parseInt(x[2], 16); g++) m.set(g.toString(16).toUpperCase().padStart(4, '0'), String.fromCharCode(to + g - lo));
    }
    return m;
  };
  const links: string[] = [];
  const pages = d.getPages().map((p) => {
    for (const a of p.node.Annots()?.asArray() ?? []) {
      const v = look(a) as PDFDict, to = look(v.get(N('Dest'))) as { decodeText?: () => string } | undefined;
      if (to?.decodeText) links.push(to.decodeText());
    }
    const c = p.node.Contents(), fonts = p.node.Resources()!.lookup(N('Font'), PDFDict);
    const ops = (c instanceof PDFArray ? c.asArray() : [c]).map((s) => bytes(look(s as PDFObject))).join('\n');
    const runs: Run[] = [];
    let font = new Map<string, string>(), run: Run | null = null;
    for (const m of ops.matchAll(/\/(\S+) [-\d.]+ Tf|(\S+) \S+ Tm\b|<([0-9A-Fa-f]+)>|\b(BT)\b/g)) {
      if (m[1]) font = mapOf(look(fonts.get(N(m[1]))) as PDFDict);
      else if (m[4]) { run = { text: '', x: 0 }; runs.push(run); } else if (m[2]) { if (run && !run.text) run.x = Number(m[2]); } else if (m[3] && run) for (let i = 0; i + 4 <= m[3].length; i += 4) run.text += font.get(m[3].slice(i, i + 4).toUpperCase()) ?? '';
    }
    return runs;
  });
  const dests = d.catalog.lookupMaybe(N('Dests'), PDFDict);
  return { pages, links, names: dests ? [...dests.keys()].map((k) => k.decodeText()) : [] };
}

describe('the Contents page of a book printed by the real renderer', { skip }, () => {
  let r: Awaited<ReturnType<typeof start>>;
  before(async () => { r = await start(); });
  after(() => { r?.proc.kill(); });
  const print = async (html: string, url = r.url) => {
    const res = await fetch(url + '/render', { method: 'POST', headers: { 'content-type': 'text/html' }, body: html });
    const pdf = new Uint8Array(await res.arrayBuffer());
    assert.equal(res.status, 200, Buffer.from(pdf).toString('utf8').slice(0, 300));
    const got = await read(pdf);
    const text = got.pages.map((p) => p.map((x) => x.text).join(''));
    const from = text.findIndex((t) => t.includes('Contents')), to = text.findIndex((t) => t.includes('opening0x'));
    assert.ok(from >= 0 && to > from);
    // the numbers: what is drawn on the Contents pages that is a number and nothing else
    const numbers = got.pages.slice(from, to).flatMap((p) => p.map((x) => x.text.trim()).filter((x) => /^\d+$/.test(x)).map(Number));
    const opens = (n: number) => Array.from({ length: n }, (_, k) => text.findIndex((t) => t.includes(`opening${k}x`)) + 1);
    return { ...got, text, numbers, opens, contents: parseContentsHeader(res.headers.get('x-beuk-contents')), typeset: res.headers.get('x-beuk-typeset') };
  };

  for (const [name, head] of [['set by the engine', SET], ['laid out by the browser', '']] as const) {
    test(`${name}: every entry has the page its section starts on, over two pages of Contents, with titles that wrap`, async () => {
      const p = await print(book(48, { head }));
      assert.deepEqual(p.contents, { entries: 48, numbered: 48, reason: null });
      assert.deepEqual(p.numbers, p.opens(48));
      assert.ok(p.opens(48)[47] > 99, 'three figures are among them');
      for (const n of p.numbers) assert.ok(p.pages[n - 1].some((x) => x.text.trim() === roman(n)), 'and the page prints that number itself');
      assert.deepEqual(p.names.filter((x) => x.startsWith('ps-')), [], 'the names it was measured by are taken out');
      if (head) assert.match(p.typeset!, /^set=/);
    });

    test(`${name}: right-hand starts, whose blank pages count`, async () => {
      const p = await print(book(12, { head, side: 'recto' }));
      assert.deepEqual(p.contents, { entries: 12, numbered: 12, reason: null });
      assert.deepEqual(p.numbers, p.opens(12));
      assert.ok(p.numbers.every((n) => n % 2 === 1));
    });

    test(`${name}: right to left the number stands at the left end, its figures in order`, async () => {
      const p = await print(book(20, { head, attrs: 'lang="ar" dir="rtl"' }));
      assert.deepEqual(p.numbers, p.opens(20));
      const at = p.pages.find((q) => q.some((x) => x.text.includes('Contents')))!;
      const xs = at.filter((x) => /^\d+$/.test(x.text.trim())).map((x) => x.x);
      const ltr = (await print(book(20, { head }))).pages.find((q) => q.some((x) => x.text.includes('Contents')))!.filter((x) => /^\d+$/.test(x.text.trim())).map((x) => x.x);
      assert.ok(Math.max(...xs) < Math.min(...ltr), `${xs} beside ${ltr}`);
    });

    test(`${name}: the entries' links still lead to their sections`, async () => {
      for (const side of ['', 'recto']) {
        const p = await print(book(12, { head, link: true, side }));
        assert.deepEqual(p.numbers, p.opens(12));
        for (let k = 0; k < 12; k++) {
          assert.ok(p.links.includes(`ps-${k + 2}`), `a link to chapter ${k}`);
          assert.ok(p.names.includes(`ps-${k + 2}`), `and the place it leads to`);
        }
      }
    });

  }

  test('a chapter the engine leaves to the browser: its pages are counted as they print', async () => {
    const wide = '<p style="columns: 2">' + 'The ferry left the harbour at first light and nobody answered. '.repeat(300) + '</p>';
    const p = await print(book(12, { head: SET }).replace('<p>opening3x</p>', '<p>opening3x</p>' + wide));
    assert.match(p.typeset!, /left=[^;]*ps-5:/);
    assert.deepEqual(p.contents, { entries: 12, numbered: 12, reason: null });
    assert.deepEqual(p.numbers, p.opens(12));
  });

  test('numbers that keep moving the pages they name are not printed, and it is said', async () => {
    // a rule no book of ours has: a second figure makes its entry a page taller
    const css = '.toc-list li:has(> .toc-no:not(:empty)) > .toc-no { width: 1ch; white-space: normal; word-break: break-all; line-height: 300pt; }';
    for (const side of ['', 'recto']) {
      const html = book(12, { css, side }), p = await print(html), was = await print(html.replaceAll(/<span class="toc-no"[^>]*><\/span>/g, ''));
      assert.deepEqual(p.contents, { entries: 12, numbered: 0, reason: 'moved' });
      assert.equal(was.contents, null, 'a book without room for numbers is told nothing about them');
      assert.deepEqual(p.pages, was.pages, 'letter for letter, and place for place');
    }
  });

  test('an entry whose section is not in the book leaves the whole page without numbers: it prints as it did', async () => {
    const html = book(8, { extra: `<li><span class="toc-label">Lost</span><span class="toc-dots"></span>${slot('ps-99')}</li>` });
    const p = await print(html), was = await print(html.replaceAll(/<span class="toc-no"[^>]*><\/span>/g, ''));
    assert.deepEqual(p.contents, { entries: 9, numbered: 0, reason: 'unknown' });
    assert.deepEqual(p.pages, was.pages, 'letter for letter, and place for place');
  });

  test('no time for a second print: the first one, with its dots, is the book', async () => {
    const html = book(60);
    let ms = 0;
    for (let k = 0; k < 2; k++) { const t = Date.now(); await print(html); ms = Math.max(ms, Date.now() - t); }
    const tight = await start({ RENDER_TIMEOUT_MS: String(ms) });
    try {
      const p = await print(html, tight.url);
      assert.deepEqual(p.contents, { entries: 60, numbered: 0, reason: 'time' });
      assert.deepEqual(p.pages, (await print(html.replaceAll(/<span class="toc-no"[^>]*><\/span>/g, ''))).pages);
    } finally { tight.proc.kill(); }
  });
});
