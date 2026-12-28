import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { inflateSync } from 'node:zlib';
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, decodePDFRawStream, type PDFObject } from 'pdf-lib';
// @ts-expect-error — a plain ES module of the renderer, no type declarations
import * as fn from '../deploy/renderer/footnotes.mjs';
// @ts-expect-error — a plain ES module of the renderer, no type declarations
import { mayReachOut, mendEdges } from '../deploy/renderer/edges.mjs';
// @ts-expect-error — a plain ES module of the renderer, no type declarations
import { pageCountOf } from '../deploy/renderer/heads.mjs';
// @ts-expect-error — a plain ES module of the renderer, no type declarations
import * as ts from '../deploy/renderer/typeset.mjs';

/* The typesetting engine as the renderer runs it (deploy/renderer/typeset.mjs): first its plain functions, then the
   real server with a real Chromium, for what no fake can show — that our code runs where the document's own may not,
   that the text comes back whole, and that whatever goes wrong gives today's output. */

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const META = (c: object = {}) => '<meta name="beuk-typeset" content="' + JSON.stringify(c).replace(/"/g, '&quot;') + '"/>\n';

test('the engine runs only for a document that asks, in its head', () => {
  const doc = (head: string, body = '') => `<!DOCTYPE html><html><head>${head}</head><body>${body}</body></html>`;
  assert.equal(ts.typesetConfig(doc('<title>x</title>')), null);
  assert.equal(ts.typesetConfig(doc('', META())), null, 'a manuscript that quotes the tag asks for nothing');
  assert.deepEqual(ts.typesetConfig(doc(META({ hang: 0 }))), { hang: 0 });
  assert.deepEqual(ts.typesetConfig(doc('<meta name="beuk-typeset" content="nonsense"/>')), {}, 'settings that do not read are the defaults');
});

test('the header says what was set, what was left and why, in plain ASCII', () => {
  const stats = { paragraphs: 9, lines: 40 };
  const h = ts.typesetHeader({ off: null, left: [{ id: 'ps-3', reason: 'columns' }, { id: 'ps-0', reason: 'display' }, { id: 'ps-9\r\nx: y', reason: 'é' }], stats }, 4);
  assert.match(h, /^set=4; left=ps-3:columns,/);
  assert.ok(!h.includes('ps-0'), 'a display page is never set: it is no news');
  assert.match(h, /^[\x20-\x7e]*$/);
  assert.equal(ts.typesetHeader({ off: 'language:fr' }, 0), 'off; reason=language:fr');
  assert.match(ts.typesetHeader({ off: null, left: [], stats }, 4, { lines: 9, done: 7 }), /; unscaled=2;/);
  assert.doesNotMatch(ts.typesetHeader({ off: null, left: [], stats }, 4, { lines: 9, done: 9 }), /unscaled/);
});

test('a section that printed otherwise than it was set is found', () => {
  const set = { sections: new Map([['ps-1', { pages: 3, start: 2 }], ['ps-2', { pages: 2, start: 6 }]]) };
  const plan = [{ id: 'ps-0' }, { id: 'ps-1' }, { id: 'ps-2' }];
  const at = (a: number, b: number, c: number) => new Map([['ps-0', a], ['ps-1', b], ['ps-2', c]]);
  assert.deepEqual(ts.typesetMisfits(set, plan, at(0, 1, 4), at(0, 2, 6), 6).bad, []);
  assert.deepEqual(ts.typesetMisfits(set, plan, at(0, 1, 5), at(0, 2, 6), 7).bad, [{ id: 'ps-1', reason: 'print-pages' }]);
  assert.deepEqual(ts.typesetMisfits(set, plan, at(0, 1, 4), at(0, 2, 7), 6).bad, [{ id: 'ps-2', reason: 'side' }]);
});

test('the one section that makes the book shrink is found by halves, in the time there is', async () => {
  const ids = Array.from({ length: 23 }, (_, k) => 'ps-' + k);
  const html = '<html><body>' + ids.map((id) => `<section class="print-sec" id="${id}"><p>${id}.</p></section>`).join('\n') + '</body></html>';
  for (const bad of ['ps-0', 'ps-7', 'ps-22', null]) {
    let prints = 0;
    const found = await ts.shrinkingSection(html, ids, async (h: string) => { prints += 1; assert.match(h, /^<html><body>[^]*<\/body><\/html>$/); return !!bad && h.includes(`>${bad}.<`); }, () => 60000);
    assert.equal(found, bad);
    assert.ok(prints <= 6, `${prints} prints`);
  }
  assert.equal(await ts.shrinkingSection(html, ids, async () => true, () => 0), null, 'out of time: no answer, and the engine is off');
});

/* ------------------------------ the real server ------------------------------ */

const CHROMIUM = [process.env.RENDER_CHROMIUM_BIN, process.env.CHROMIUM, '/opt/pw-browsers/chromium', '/usr/bin/chromium'].find((p) => p && existsSync(p));
const skip = !CHROMIUM ? 'no Chromium here (set RENDER_CHROMIUM_BIN)'
  : !existsSync(path.join(REPO, 'deploy/renderer/node_modules/puppeteer-core')) ? 'the renderer\'s own packages are not installed (npm ci in deploy/renderer)' : false;

async function freePort(): Promise<number> {
  const s = createServer();
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok));
  const port = (s.address() as { port: number }).port;
  await new Promise((ok) => s.close(ok));
  return port;
}
async function start(env: Record<string, string> = {}): Promise<{ url: string; proc: ChildProcess }> {
  const port = await freePort();
  const proc = spawn(process.execPath, ['server.mjs'], { cwd: path.join(REPO, 'deploy/renderer'), env: { ...process.env, RENDER_PORT: String(port), RENDER_CHROMIUM_BIN: CHROMIUM!, ...env }, stdio: 'ignore' });
  const url = `http://127.0.0.1:${port}`;
  for (let k = 0; k < 100; k++) {
    if (await fetch(url + '/health').then((r) => r.ok, () => false)) return { url, proc };
    await new Promise((ok) => setTimeout(ok, 100));
  }
  proc.kill();
  throw new Error('the renderer did not start');
}

const JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAGAAQDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDIooor5E/SD//Z';
const SENTENCES = [
  'The harbour office occupied the ground floor of a building which had once been considerably more important, and everyone in the town remembered it.',
  '“You will go,” her mother had said, not unkindly, in the kitchen doorway, with the rain coming down the valley and the telegram still damp on the dresser.',
  'It had come to her by the terms of a will she had not read until the solicitor’s letter reached her in March, together with a brass key she did not recognise.',
  'Nobody answered.', 'She counted the soundings twice, wrote them down in the narrow column, and corrected the third.',
  'Navigation is a conversation between what is known and what is merely believed; the chart records the first and the pilot carries the second.',
];
/** Paragraphs that differ, the same on every run. */
const paras = (n: number, from = 0) => Array.from({ length: n }, (_, k) => '<p>' + Array.from({ length: 1 + ((k * 7 + from) % 4) }, (_, j) => SENTENCES[(k * 5 + j * 3 + from) % SENTENCES.length]).join(' ') + '</p>').join('\n');
const CSS = `@page { size: 5.5in 8.5in; margin: 0.6in 0.5in 0.75in 0.625in; @bottom-center { content: counter(page); } }
@page :left { margin-left: 0.5in; margin-right: 0.625in; } @page :right { margin-left: 0.625in; margin-right: 0.5in; }
body { margin: 0; font-family: Georgia, 'Liberation Serif', 'DejaVu Serif', serif; font-size: 11pt; line-height: 17pt; text-align: justify; hyphens: auto; orphans: 3; widows: 3; }
p { margin: 0; text-indent: 1.5em; } .print-sec { break-before: page; } .print-sec:first-of-type { break-before: auto; }
.print-blank { break-before: page; break-after: page; height: 1px; }
h1 { text-align: center; font-size: 1.6em; line-height: 1.2; margin: 1.5em 0 1em; break-after: avoid; } .first { text-indent: 0; }
.dropcap { float: left; font-size: 34pt; line-height: 34pt; padding-right: 3pt; } .sc { font-variant-caps: small-caps; }
blockquote { margin: 1em 2em; } .scene { text-align: center; text-indent: 0; margin: 1em 0; break-after: avoid; }
table { width: 100%; margin: 1em 0; break-inside: avoid; }
.endnotes { margin-top: 2em; font-size: 0.85em; } .endnote { text-indent: 0; } .noteref sup { font-size: 0.72em; line-height: 0; }`;
const NOTES = '<meta name="beuk-footnotes" content="' + JSON.stringify({ trimW: 396, trimH: 612, top: 43.2, bottom: 54, inside: 45, outside: 36, pitch: 17, noteLine: 14.45, rtl: false, justify: true, cap: 0.5, orphans: 3, widows: 3 }).replace(/"/g, '&quot;') + '"/>\n';
const ref = '<a class="noteref" epub:type="noteref" id="s2-fnref1" href="#s2-fn1"><sup class="endnote-ref">1</sup></a>';
const CHAPTERS = `<section class="print-sec" id="ps-0"><h1>The Meridian</h1></section>
<section class="print-sec chapter-sec" id="ps-1" data-start="recto">
<h1>One</h1>
<p class="first"><span class="dropcap">T</span><span class="sc">he ferry left</span> the harbour at first light, when the water was pewter and the gulls had not yet begun their arguing. Mara stood at the rail with the chart case against her ribs, <em>watching the town fold itself slowly away <strong>behind the headland</strong></em>, and thought of nothing.</p>
${paras(24)}
<p class="scene">* * *</p>
<p>An extra\u00adordi\u00adnarily long sentence, with <a href="https://example.com/a">a link that is long enough to run over the end of a line and on to the next one</a>, a hard line<br/>break, and a word: Llanfair\u00adpwll\u00adgwyn\u00adgyll.</p>
<blockquote><p>${SENTENCES[5]} ${SENTENCES[2]}</p></blockquote>
<table><tr><td>High water</td><td>21.40</td></tr><tr><td>Low water</td><td>03.55</td></tr></table>
<ul><li>${SENTENCES[0]}</li><li>${SENTENCES[3]}</li></ul>
${paras(30, 3)}
</section>
<section class="print-sec chapter-sec" id="ps-2" data-start="recto">
<h1>Two</h1>
${paras(12, 1)}
<p>The chart appeared in no ledger.${ref} ${SENTENCES[4]}</p>
${paras(16, 2)}
<div class="endnotes fn-page" epub:type="endnotes"><p class="endnotes-h">Notes</p><p class="endnote" id="s2-fn1" epub:type="endnote"><a class="note-back" href="#s2-fnref1" title="Back to the reference"><sup>1</sup></a> Surveyors sounded it twice, a century apart, and both times left it off the fair sheet.</p></div>
</section>`;
const doc = (body: string, { head = '', attrs = ' lang="en"' } = {}) => `<!DOCTYPE html>\n<html${attrs}>\n<head>\n<meta charset="utf-8"/>\n${head}<title>T</title>\n<style>\n${CSS}\n</style>\n</head>\n<body>\n${body}\n</body>\n</html>`;

/** Each page's text as it is drawn: the glyphs through the fonts' own ToUnicode maps, forms (stamped notes) included. */
async function read(pdf: Uint8Array): Promise<{ pages: string[]; tags: (s: string) => number; links: number }> {
  const d = await PDFDocument.load(pdf, { updateMetadata: false });
  assert.equal(await pageCountOf(pdf), d.getPageCount(), 'the page count read off the file is the one a parser finds');
  const N = PDFName.of, look = (o: PDFObject | undefined) => (o ? d.context.lookup(o) : undefined);
  const bytes = (s: PDFObject | undefined) => (s instanceof PDFRawStream ? Buffer.from(decodePDFRawStream(s).decode()).toString('latin1') : '');
  const maps = new Map<PDFObject, Map<string, string>>();
  const mapOf = (font: PDFDict): Map<string, string> => {
    const had = maps.get(font);
    if (had) return had;
    const m = new Map<string, string>(), text = bytes(look(font.get(N('ToUnicode'))));
    const uni = (h: string) => Buffer.from(h, 'hex').swap16().toString('utf16le');
    for (const b of text.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) for (const x of b[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) m.set(x[1].toUpperCase(), uni(x[2]));
    for (const b of text.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) for (const x of b[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) {
      const lo = parseInt(x[1], 16), hi = parseInt(x[2], 16), to = parseInt(x[3], 16);
      for (let g = lo; g <= hi; g++) m.set(g.toString(16).toUpperCase().padStart(4, '0'), String.fromCharCode(to + g - lo));
    }
    maps.set(font, m);
    return m;
  };
  const drawn = (ops: string, res: PDFDict | undefined): string => {
    let out = '', font: Map<string, string> | undefined;
    const sub = (kind: string, name: string) => { const g = look(res?.get(N(kind))); return g instanceof PDFDict ? look(g.get(N(name))) : undefined; };
    for (const m of ops.matchAll(/\/([^\s/<>[\]()]+)\s+[-\d.]+\s+Tf|<([0-9A-Fa-f]+)>|\/([^\s/<>[\]()]+)\s+Do\b/g)) {
      if (m[1]) { const f = sub('Font', m[1]); font = f instanceof PDFDict ? mapOf(f) : undefined; } else if (m[2]) {
        if (font) for (let i = 0; i + 4 <= m[2].length; i += 4) out += font.get(m[2].slice(i, i + 4).toUpperCase()) ?? '';
      } else {
        const x = sub('XObject', m[3]);
        if (x instanceof PDFRawStream && x.dict.get(N('Subtype')) === N('Form')) out += drawn(bytes(x), look(x.dict.get(N('Resources'))) as PDFDict | undefined);
      }
    }
    return out;
  };
  let links = 0;
  const pages = d.getPages().map((p) => {
    const c = p.node.Contents(), a = p.node.Annots();
    for (const x of a ? a.asArray() : []) { const v = look(x); if (v instanceof PDFDict && v.get(N('Subtype')) === N('Link')) links += 1; }
    return drawn((c instanceof PDFArray ? c.asArray() : [c]).map((s) => bytes(look(s as PDFObject))).join('\n'), p.node.Resources());
  });
  const count = new Map<string, number>();
  for (const [, o] of d.context.enumerateIndirectObjects()) if (o instanceof PDFDict && o.get(N('S')) instanceof PDFName && o.has(N('K')) && o.has(N('P'))) { const s = String(o.get(N('S'))); count.set(s, (count.get(s) ?? 0) + 1); }
  return { pages, tags: (s) => count.get('/' + s) ?? 0, links };
}
/** How near a page's outer edge its last letter starts, in points: clipped or not, a letter past the text's room is lost. */
async function edge(pdf: Uint8Array): Promise<number> {
  const d = await PDFDocument.load(pdf, { updateMetadata: false });
  let near = Infinity;
  for (const p of d.getPages()) {
    const c = p.node.Contents(), all = (c instanceof PDFArray ? c.asArray() : [c]).map((x) => d.context.lookup(x as PDFObject)).filter((x) => x instanceof PDFRawStream);
    let m = [1, 0, 0, 1, 0, 0], tx = 0, wide = 1;
    const kept: number[][] = [];
    for (const op of all.map((x) => Buffer.from(decodePDFRawStream(x as PDFRawStream).decode()).toString('latin1')).join('\n').split('\n')) {
      if (op === 'q') kept.push(m);
      else if (op === 'Q') m = kept.pop() ?? m;
      else if (op.endsWith(' cm')) {
        const [a, b, cc, dd, e, g] = op.split(' ').map(Number);
        m = [a * m[0] + b * m[2], a * m[1] + b * m[3], cc * m[0] + dd * m[2], cc * m[1] + dd * m[3], e * m[0] + g * m[2] + m[4], e * m[1] + g * m[3] + m[5]];
      } else if (op.endsWith(' Tm')) { const t = op.split(' ').map(Number); wide = t[0]; tx = t[4]; } else {
        const step = /^(-?[\d.]+) \S+ Td/.exec(op);
        if (step) tx += wide * Number(step[1]);
      }
      if (/<[0-9A-F]+> Tj$/.test(op)) near = Math.min(near, p.getWidth() - (tx * m[0] + m[4]));
    }
  }
  return near;
}
/** The words alone: folios off, and what the setting adds at a line's end (a space, a hyphen) with them. */
const words = (pages: string[]) => pages.map((p, k) => p.replace(/[\s\u200b\u00ad\u2010-]/g, '').replace(new RegExp('^' + (k + 1)), '')).join('');

describe('the typesetting engine in the real renderer', { skip }, () => {
  let r: Awaited<ReturnType<typeof start>>;
  before(async () => { r = await start(); });
  after(() => { r?.proc.kill(); });
  const print = async (html: string, url = r.url) => {
    const res = await fetch(url + '/render', { method: 'POST', headers: { 'content-type': 'text/html' }, body: html });
    const body = new Uint8Array(await res.arrayBuffer());
    assert.equal(res.status, 200, Buffer.from(body).toString('utf8').slice(0, 300));
    return { ...(await read(body)), pdf: body, typeset: res.headers.get('x-beuk-typeset'), notes: res.headers.get('x-beuk-footnotes') };
  };

  test('a book comes back set: the same words, tags and links, and level pages', async () => {
    const plain = await print(doc(CHAPTERS));
    assert.equal(plain.typeset, null, 'nothing runs, and nothing is said, unasked');
    assert.ok(words(plain.pages).includes('theharbouratfirstlight,whenthewater'), 'the reader reads');
    const set = await print(doc(CHAPTERS, { head: META() }));
    assert.match(set.typeset!, /^set=[23]; paragraphs=\d+/, set.typeset!);
    assert.match(set.typeset!, /uneven=0/);
    assert.equal(words(set.pages), words(plain.pages));
    assert.ok(Math.abs(set.pages.length - plain.pages.length) <= 2);
    assert.ok(plain.tags('P') > 50);
    assert.ok(set.tags('P') >= plain.tags('P') - 4, `paragraph tags: ${set.tags('P')} against ${plain.tags('P')}`); // Chromium tags the parts of one divided between pages apart
    assert.ok(set.links >= 1 && plain.links >= 1);
  });

  test('text in one endless paragraph, a box too tall to stay whole and a long table are set too, not left out', async () => {
    const line = 'The boat came round the point and the men on the quay stood up to watch her, for nobody had looked for her before the spring. ';
    const odd: Array<[string, string]> = [
      ['one paragraph', '<p>' + Array.from({ length: 150 }, () => line + line).join('<br><br>') + '</p>'],
      ['kept whole', '<div style="break-inside: avoid">' + ('<p>' + line + line + '</p>').repeat(40) + '</div>'],
      ['a table', '<table><thead><tr><th>Ledgerhead</th><th>B</th></tr></thead><tbody>' + ('<tr style="break-inside: avoid"><td>Item</td><td>' + line + '</td></tr>').repeat(50) + '</tbody></table>'],
      // (as Word books have them: three rows of long cells, more than half a page high)
      ['a table of few tall rows', paras(3, 1) + '<table style="break-inside: auto"><thead><tr><th>Ledgerhead</th><th>B</th></tr></thead><tbody>' + ('<tr style="break-inside: avoid"><td style="width: 1.6in">Item</td><td>' + line.repeat(3) + '</td></tr>').repeat(3) + '</tbody></table>' + paras(4, 2)],
      ['a table of one tall row', paras(3, 1) + '<table style="break-inside: auto"><tr><td style="width: 1.6in">Item</td><td>' + line.repeat(9) + '</td></tr></table>' + paras(4, 2)],
    ];
    for (const [name, html] of odd) {
      const body = CHAPTERS.replace('</section>', html + '</section>');
      const set = await print(doc(body, { head: META() })), plain = await print(doc(body));
      assert.match(set.typeset!, /^set=3; paragraphs/, name);
      const once = (p: string[]) => words(p).replaceAll('LedgerheadB', ''); // (a table's head is printed on each of its pages)
      assert.equal(once(set.pages), once(plain.pages), name);
      if (name === 'a table') assert.ok(set.pages.filter((p) => p.includes('Ledgerhead')).length > 1, 'its head again on every page');
    }
  });

  test('a note number given twice, a note nothing calls and notes out of their order cost no chapter its setting', async () => {
    const call = (n: string, id = true) => `<a class="noteref" epub:type="noteref"${id ? ` id="s2-fnref${n}"` : ''} href="#s2-fn${n}"><sup class="endnote-ref">${n}</sup></a>`;
    const note = (n: string, text: string) => `<p class="endnote" id="s2-fn${n}" epub:type="endnote"><a class="note-back" href="#s2-fnref${n}" title="Back to the reference"><sup>${n}</sup></a> ${text}</p>`;
    const chapter = (first: string, second: string, notes: string) => CHAPTERS.slice(0, CHAPTERS.indexOf('<section class="print-sec chapter-sec" id="ps-2"')) + `<section class="print-sec chapter-sec" id="ps-2" data-start="recto">
<h1>Two</h1>
${paras(4, 1)}
<p>Firstcalled here.${first} ${SENTENCES[4]}</p>
${paras(20, 2)}
<p>Secondcalled there.${second} ${SENTENCES[4]}</p>
${paras(3, 5)}
<div class="endnotes fn-page" epub:type="endnotes"><p class="endnotes-h">Endlist</p>${notes}</div>
</section>`;
    const on = (pages: string[], word: string) => pages.flatMap((p, k) => (p.includes(word) ? [k] : []));
    const cases: Array<[string, string, string, string, boolean]> = [
      // (as the page is made from a manuscript with "[^7]:" twice in a chapter: the second reference has no name)
      ['two notes of one number, each called', call('7'), call('7', false), note('7', 'Quillnote one.') + note('7', 'Zephyrnote two.'), true],
      ['the same number again, called once', call('7'), call('8'), note('7', 'Quillnote one.') + note('8', 'Zephyrnote two.') + note('7', 'Thirdnote more.'), true],
      ['the notes in another order than their calls', call('2'), call('1'), note('1', 'Zephyrnote two.') + note('2', 'Quillnote one.'), true],
      ['a note nothing calls', call('1'), call('2'), note('1', 'Quillnote one.') + note('5', 'Lonenote apart.') + note('2', 'Zephyrnote two.'), false],
    ];
    assert.equal(fn.ownNoteNames(CHAPTERS), CHAPTERS, 'a book whose notes have names of their own is left as it is');
    for (const [name, first, second, notes, all] of cases) for (const head of [META(), '']) {
      const { pages, typeset, notes: said } = await print(doc(chapter(first, second, notes), { head: head + NOTES }));
      const what = `${name}, ${head ? 'set' : 'as the browser breaks it'}`;
      if (head) { assert.match(typeset!, /^set=[23]; paragraphs/, `${what}: ${typeset}`); assert.ok(!typeset!.includes('left='), `${what}: ${typeset}`); }
      const a = on(pages, 'Firstcalled'), b = on(pages, 'Secondcalled');
      assert.ok(a.length === 1 && b.length === 1 && a[0] < b[0], what);
      assert.deepEqual([on(pages, 'Quillnote'), on(pages, 'Zephyrnote')], [a, b], `${what}: each note once, on the page that calls it`);
      if (notes.includes('Thirdnote')) assert.deepEqual(on(pages, 'Thirdnote'), a, `${what}: with the other of its number`);
      if (all) { assert.equal(on(pages, 'Endlist').length, 0, `${what}: no list at the end`); assert.match(said!, /kept=0/); } else {
        assert.deepEqual([on(pages, 'Lonenote'), on(pages, 'Endlist')], [[pages.length - 1], [pages.length - 1]], `${what}: it stays in the list at the end`);
        assert.match(said!, /placed=2; kept=1;.*note/);
      }
    }
  });

  test('a title is not divided, but for a word that no line holds', async () => {
    const heads = ['Extraordinary circumstances surrounding unparliamentary representation', 'The administration of incomprehensible responsibilities', 'Characteristically uncompromising correspondence notwithstanding'];
    const h2 = (t: string) => `<h2 style="font-size: 2em; text-align: center">${t}</h2>` + paras(2, t.length);
    const body = CHAPTERS.replace('</section>', heads.map(h2).join('') + '</section>');
    const whole = (pages: string[]) => heads.join(' ').split(' ').filter((w) => pages.join(' ').includes(w)).length, all = heads.join(' ').split(' ').length;
    assert.ok(whole((await print(doc(body))).pages) < all, 'the browser divides one of these');
    const set = await print(doc(body, { head: META() }));
    assert.match(set.typeset!, /^set=3; paragraphs/);
    assert.equal(whole(set.pages), all);
    const long = await print(doc(CHAPTERS.replace('</section>', h2('Donaudampfschifffahrtselektrizitätenhauptbetriebswerkbauunterbeamtengesellschaft') + '</section>'), { head: META() }));
    assert.match(long.typeset!, /^set=3; paragraphs/);
    assert.ok(words(long.pages).includes('Donaudampfschifffahrtselektrizitätenhauptbetriebswerkbauunterbeamtengesellschaft'));
  });

  test('a paragraph marked to stay with the next does, whatever it looks like', async () => {
    const things = (mark: string) => Array.from({ length: 160 }, (_, k) => paras(1 + ((k * 3) % 4), k * k) + `<p${mark}>Marked${k} in plain type, under which</p><p>Follower${k} stands.</p>`).join('');
    const parted = async (mark: string) => {
      const { pages, typeset } = await print(doc(CHAPTERS.replace(/<\/section>\s*$/, things(mark) + '</section>'), { head: META() }));
      assert.match(typeset!, /^set=3; paragraphs/);
      const on = (w: string) => pages.findIndex((p) => new RegExp(w + '(?!\\d)').test(p));
      return Array.from({ length: 160 }, (_, k) => k).filter((k) => on(`Marked${k}`) < 0 || on(`Marked${k}`) !== on(`Follower${k}`));
    };
    assert.ok((await parted('')).length > 0, 'unmarked, some are parted');
    assert.deepEqual(await parted(' class="keep-next"'), []);
    assert.deepEqual(await parted(' style="break-after: avoid; page-break-after: avoid"'), []);
  });

  test('a bold heading over a table, a list or a formula stays with it', async () => {
    const cells = (k: number, n: number) => `<div class="tbl"><table><tbody>${Array.from({ length: n }, (_, r) => `<tr><td>Cell${k}r${r}</td><td>value</td></tr>`).join('')}</tbody></table></div>`;
    const things = Array.from({ length: 90 }, (_, k) => paras(1 + (k % 3), k + 2) + `<p><strong>Heading${k} \u2014 of what is under it</strong></p>` +
      (k % 3 === 0 ? cells(k, 3 + (k % 9)) : k % 3 === 1 ? `<div style="text-align: center"><p style="text-align: center">Cell${k}r0 = a + b (1.1)</p></div>` : `<ul><li>Cell${k}r0 of a list</li><li>and more</li></ul>`)).join('');
    const { pages, typeset } = await print(doc(CHAPTERS.replace(/<\/section>\s*$/, things + '</section>'), { head: META() }));
    assert.match(typeset!, /^set=3; paragraphs/);
    const on = (w: string) => pages.findIndex((p) => new RegExp(w + '(?!\\d)').test(p));
    const parted = Array.from({ length: 90 }, (_, k) => k).filter((k) => on(`Heading${k}`) < 0 || on(`Heading${k}`) !== on(`Cell${k}r0`));
    assert.deepEqual(parted, []);
  });

  test('a note stands at the foot of its reference\'s page', async () => {
    const whole = await print(doc(CHAPTERS, { head: META() + NOTES }));
    assert.match(whole.typeset!, /^set=[23]; paragraphs/, 'and every line has its letters\' true width (no "unscaled")');
    assert.match(whole.notes!, /^placed=1; kept=0/);
    // without the rule that makes a blank page, the renderer's first map of the book is not what it expects: it maps
    // again. (Later chapters then stand a page from where their blanks would put them, so their lines keep the spacing
    // that stands in for width, and the header says so. No book of Beuk's is without the rule.)
    const set = await print(doc(CHAPTERS, { head: META() + NOTES }).replace(/\.print-blank \{.*\}\n/, ''));
    assert.match(set.typeset!, /^set=[23]; (unscaled=\d+; )?paragraphs/);
    assert.match(set.notes!, /^placed=1; kept=0/);
    const at = (t: string) => set.pages.findIndex((p) => p.replace(/[\s\u2010-]/g, '').includes(t));
    assert.ok(at('Surveyorssounded') > 0);
    assert.equal(at('Surveyorssounded'), at('appearedinnoledger'));
  });

  test('the document\'s own scripts stay dead, and names that shadow the page\'s own cannot break ours', async () => {
    const evil = '<script>document.title="OWNED";document.body.append("OWNED")</script><img src="x" onerror="document.body.append(\'OWNED\')"/><img name="documentElement"/><img name="styleSheets"/><img name="createElement"/><img id="beukTypeset"/><form name="body"><input name="children"/></form>';
    const set = await print(doc(CHAPTERS.replace('<h1>Two</h1>', '<h1>Two</h1>' + evil), { head: META() }));
    assert.ok(!words(set.pages).includes('OWNED'));
    assert.ok(set.typeset, 'an answer, whatever it is');
    assert.equal(words(set.pages), words((await print(doc(CHAPTERS))).pages), 'and the whole book');
  });

  test('beside a backdrop wider than the text, what hangs outside the measure is still printed', async () => {
    const backdrop = '<div style="position: relative"><div aria-hidden="true" style="position: absolute; left: -60px; top: 0; width: 640px; height: 40px"></div></div>';
    const commas = ('<p style="font-family: Liberation Sans, Arial, sans-serif">' + // (a comma whose ink all hangs outside)
       'It came, it saw, it went, and it, too, was lost, so they, all of them, sat, ate, slept, rose, and left, one, two, six, ten, of an age, as it is, '.repeat(6) + '.</p>').repeat(12);
    const body = CHAPTERS.replace('<h1>Two</h1>', '<h1>Two</h1>' + backdrop + commas);
    const set = await print(doc(body, { head: META({ hang: 1.5 }) })), plain = await print(doc(body));
    assert.match(set.typeset!, /^set=[23]; paragraphs/);
    assert.equal(words(set.pages), words(plain.pages));
  });

  test('an opening painted across the spread keeps its art: both halves are drawn where they are today', async () => {
    const art = `<figure class="plate-page" style="margin: 0; height: 3in; break-after: page"><img src="${JPEG}" alt="A plate" style="width: 100%; height: 100%"/></figure>` +
      `<header class="chapter-opening has-bd" style="position: relative"><div class="bd-layer bd-spread bd-page bd-baked" style="background-image:url(${JPEG})" aria-hidden="true"></div><h1>Two</h1></header>`;
    const body = CHAPTERS.replace(/<section class="print-sec[^"]*" id="ps-2"[^>]*>/, '<section class="print-sec chapter-sec spread-sec" id="ps-2" data-start="verso">').replace('<h1>Two</h1>', art);
    const css = '<style>.bd-layer { position: absolute; left: -.6in; top: -.6in; width: 9in; height: 9in; background-size: cover; }</style>';
    const pictures = async (pdf: Uint8Array) => (await PDFDocument.load(pdf, { updateMetadata: false })).getPages()
      .flatMap((p) => (p.node.Resources()?.lookupMaybe(PDFName.of('XObject'), PDFDict)?.keys() ?? []).map(String)).filter((k) => /Beuk(Plate|Spread)/.test(k)).map((k) => k.replace(/-.*/, ''));
    const set = await print(doc(body, { head: META() + css })), plain = await print(doc(body, { head: css }));
    assert.match(set.typeset!, /^set=[23]; paragraphs/);
    assert.equal((await pictures(plain.pdf)).length, 2, 'the plate and the opening');
    assert.deepEqual(await pictures(set.pdf), await pictures(plain.pdf));
  });

  test('a short line that reads as a title goes with its text, not alone at the foot of a page; speech and signatures stay', async () => {
    // the same chapters with another kind of line between their paragraphs: how many pages end on one
    const strays = async (line: string, before = '') => {
      const chapters = Array.from({ length: 24 }, (_, c) => `<section class="print-sec chapter-sec" id="ps-${c}"><h1>One</h1>` +
        Array.from({ length: 9 }, (_, k) => paras(2, c * 5 + k * 3) + `<p>${SENTENCES[(c + k) % 3]}${before}</p>\n<p>${line}</p>`).join('\n') + paras(3, c) + '</section>').join('\n');
      const set = await print(doc(chapters, { head: META() }));
      assert.match(set.typeset!, /^set=24; paragraphs/);
      const own = line.replace(/\W/g, '');
      return set.pages.filter((p) => p.replace(/\W/g, '').replace(/\d+$/, (n) => (own.endsWith(n) ? n : '')).endsWith(own)).length;
    };
    // (one is left where the page would have to pay with a stray or a gaping line: a wish, not a rule)
    const speech = await strays('“NOTE XII”');
    assert.ok(speech > 10, `speech, however loud, stays where it falls: ${speech}`);
    assert.equal(await strays('NOTE XII', ' Your obedient servant,'), speech, 'so does the name under a letter');
    for (const title of ['NOTE XII', '<span class="sc">Note the Twelfth</span>']) {
      const n = await strays(title);
      assert.ok(n <= speech / 3, `${title}: ${n} of ${speech}`);
    }
  });

  test('a margin a box keeps to itself, and lines a hair off their height, leave no chapter out', async () => {
    const kept = CHAPTERS.replace('<h1>Two</h1>', '<h1>Two</h1><div style="display: flow-root"><h2 style="margin: 36px 0 12px">Within</h2>').replace(/<\/section>\s*$/, '</div></section>');
    const long = CHAPTERS.replace('<h1>Two</h1>', '<h1>Two</h1><p>' + 'He said that it would not do, and that no one had asked him to come so far for so little. '.repeat(120) + '</p>');
    for (const body of [kept, long]) {
      const html = doc(body, { head: META() + '<style>p { line-height: 20.4px !important; text-align: left !important; }</style>' });
      const set = await print(html), plain = await print(html.replace(META(), ''));
      assert.match(set.typeset!, /^set=[23]; paragraphs/);
      assert.equal(words(set.pages), words(plain.pages));
    }
  });

  test('no letter is lost: words longer than the line, text drawn wider than its type says, a cap deeper than its paragraph', async () => {
    const big = CHAPTERS;
    const cases: Array<[string, string, string]> = [
      ['a long title', big.replace('<h1>Two</h1>', '<h1 style="hyphens: manual">The Donaudampfschifffahrtsgesellschaftskapitäninnen ENDZ</h1>'), ''],
      ['a scream', big.replace('<h1>Two</h1>', '<h1>Two</h1><p>She put back her head and screamed “N' + 'o'.repeat(90) + 'ENDZ!” and the gulls went up from the roofs all at once.</p>'), ''],
      ['a long word in large type', big.replace('<h1>Two</h1>', '<h1>Two</h1><p style="font-size: 20pt; line-height: 26pt; hyphens: manual">He signed as Donaudampfschifffahrtsgesellschaftskapitänswitwe-ENDZ and left.</p>'), ''],
      ['capitals by the word', big, '#ps-2 p { text-transform: capitalize; }'],
      ['a first line of its own', big, '#ps-2 p::first-line { font-variant-caps: small-caps; letter-spacing: .08em; }'],
      ['a first letter of its own', big, '#ps-2 p::first-letter { font-size: 3em; }'],
      ['one line beside a deep cap', big.replace('<h1>Two</h1>', '<h1>Two</h1><p style="text-align: left" class="first"><span class="dropcap" style="font-size: 60pt; line-height: 50pt">T</span>hree hours passed.</p><p style="text-align: left">' + SENTENCES[5] + ' ' + SENTENCES[0] + '</p>'), ''],
    ];
    for (const [name, body, css] of cases) {
      const html = doc(body, { head: META() + '<style>' + css + '</style>' });
      const set = await print(html);
      assert.match(set.typeset!, /^set=[23]; /, name);
      // (the narrower margin is 36 pt, and 3 of them are kept for what hangs)
      assert.ok((await edge(set.pdf)) >= 33, `${name}: a letter starts ${(await edge(set.pdf)).toFixed(1)} pt from the page's edge`);
      const source = body.replace(/<[^>]+>/g, '');
      const letters = (t: string) => [...t.toLowerCase().normalize('NFKC').replace(/[^\p{L}]/gu, '')].sort().join('');
      const all = letters(set.pages.join('')), want = letters(source);
      // (a divided first letter is read twice out of today's print too)
      assert.ok(all === want || all === letters((await print(html.replace(META(), ''))).pages.join('')), `${name}: ${all.length} letters printed of ${want.length}`);
    }
  });

  test('a word too long for any line is divided as its language divides it, with a hyphen, or its type made smaller', async () => {
    const title = async (words: string, attrs = '') => {
      const set = await print(doc(CHAPTERS.replace('<h1>Two</h1>', `<h1 style="font-size: 26pt; line-height: 30pt; hyphens: manual"${attrs}>${words}</h1><p>ENDZ.</p>`), { head: META() }));
      assert.match(set.typeset!, /^set=3; /, words);
      return set.pages.find((p) => p.includes('ENDZ'))!;
    };
    const long = await title('Rindfleischetikettierungsüberwachungsaufgabenübertragungsgesetz', ' lang="de"');
    assert.match(long.replace(/\u2010/g, '-'), /Rindfleischetikettierungs\s*-\s*überwachungsaufgaben\s*-\s*übertragungsgesetz/);
    assert.ok((await title('Donaudampfschifffahrtsgesellschaftskapitänswitwe')).normalize('NFKC').includes('Donaudampfschifffahrtsgesellschaftskapitänswitwe'), 'made smaller while it can be');
  });

  test('a picture or a run too wide for the page costs its own chapter at the most', async () => {
    // (a page's number is read before its text or after it)
    const letters = (pages: string[]) => pages.join('').normalize('NFKC').replace(/[^\p{L}]/gu, '');
    const wide = (x: string) => CHAPTERS.replace('<h1>Two</h1>', '<h1>Two</h1><p>STARTZ ' + x + ' ENDZ</p>');
    const svg = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="900" height="200"><rect width="900" height="200"/></svg>');
    const picture = await print(doc(wide(`<img src="${svg}" alt="a view"/>`), { head: META() }));
    assert.match(picture.typeset!, /^set=3; /, 'the picture is made as wide as the text');
    for (const [name, body, left] of [
      ['a run that may not break', wide('<span style="white-space: nowrap">' + 'this run may never be broken '.repeat(3) + '</span>'), 'ps-2'],
      ['a wide table', CHAPTERS.replace('<table>', '<table style="width: 9in">'), 'ps-1'],
    ]) {
      const set = await print(doc(body, { head: META() })), plain = await print(doc(body));
      assert.match(set.typeset!, new RegExp(`^set=2; left=${left}:wide; `), name);
      assert.equal(letters(set.pages), letters(plain.pages), name);
      assert.ok((await edge(set.pdf)) >= 33, name);
      // the others are true to size, where today the whole book is shrunk
      assert.ok(Math.abs(ts.printScale(set.pdf) - 1) < 0.001 && ts.printScale(plain.pdf) < 0.95, `${name}: ${ts.printScale(set.pdf)} against ${ts.printScale(plain.pdf)}`);
    }
  });

  test('a drop cap whose box does not fit on the page goes to the next with its paragraph, and the book is not shrunk', async () => {
    const chapters = Array.from({ length: 42 }, (_, k) => `<section class="print-sec chapter-sec" id="ps-${k}"><div style="height: ${560 + k * 3}px; break-inside: avoid"></div>` +
      `<p class="first"><span class="dropcap deep">T</span>he office. ${SENTENCES[k % 3]} ${SENTENCES[5]} ${SENTENCES[2]}</p>\n${paras(4, k)}</section>`).join('\n');
    const css = '<style>body { text-align: left !important; hyphens: manual !important; } .first .deep { font-size: 62pt; line-height: 80pt; margin-bottom: -30pt; padding-right: 60pt; }</style>';
    const set = await print(doc(chapters, { head: META() + css })), plain = await print(doc(chapters, { head: css }));
    assert.match(set.typeset!, /^set=42; paragraphs/);
    assert.ok(Math.abs(ts.printScale(set.pdf) - 1) < 0.001, `scale ${ts.printScale(set.pdf)}, today ${ts.printScale(plain.pdf)}`);
    // (today some of these caps are printed on the page after their paragraph, so the order of the letters differs)
    assert.equal([...words(set.pages)].sort().join(''), [...words(plain.pages)].sort().join(''));
    assert.equal(words(set.pages).match(/Theoffice/g)?.length, 42);
  });

  test('a named page like the ordinary one is set; one of another shape costs only the chapters on it', async () => {
    const named = (more: string) => '<style>@page opening { margin: 0.6in 0.5in 0.75in 0.625in; @top-center { content: none; } } @page opening:left { margin-left: 0.5in; margin-right: 0.625in; }' +
      ` @page opening:right { margin-left: 0.625in; margin-right: 0.5in; } @page opening:first { @top-center { content: none; } } ${more}</style>`;
    const same = named('.print-sec { page: opening; }');
    const set = await print(doc(CHAPTERS, { head: META() + same })), plain = await print(doc(CHAPTERS, { head: same }));
    assert.match(set.typeset!, /^set=[23]; paragraphs/);
    assert.equal(words(set.pages), words(plain.pages));
    assert.ok(Math.abs(await edge(set.pdf) - await edge((await print(doc(CHAPTERS, { head: META() }))).pdf)) < 0.6, 'the text stands where it stands without the name');
    const odd = named('@page tall { margin-top: 1.5in; } #ps-2 { page: tall; }');
    const other = await print(doc(CHAPTERS, { head: META() + odd })), today = await print(doc(CHAPTERS, { head: odd }));
    assert.match(other.typeset!, /^set=[12]; left=ps-2:page-size; paragraphs/);
    assert.equal(words(other.pages), words(today.pages));
  });

  test('a letter\'s frame does not open at the foot of a page with only its greeting in it', async () => {
    const letter = '<div class="letter"><p>Dear Ada,</p><p>' + SENTENCES[0] + ' ' + SENTENCES[2] + '</p><p>' + SENTENCES[5] + '</p><p>Ben</p></div>';
    const chapters = Array.from({ length: 24 }, (_, c) => `<section class="print-sec chapter-sec" id="ps-${c}"><h1>One</h1>${paras(9 + (c % 8), c)}${letter}${paras(5, c)}${letter}${paras(6, c + 2)}</section>`).join('\n');
    const css = '<style>.letter { margin: 1.2em .8em; padding: .85em 1.1em; border: .75px solid; } .letter p { margin: 0 0 .7em; text-indent: 0; }</style>';
    const set = await print(doc(chapters, { head: META() + css }));
    assert.match(set.typeset!, /^set=24; paragraphs/);
    assert.equal(set.pages.filter((p) => /DearAda,\d*$/.test(p.replace(/\s/g, ''))).length, 0);
  });

  test('an opening taller than its page is divided after its subtitle, never between it and the title', async () => {
    const chapter = (id: number, title: string) => `<section class="print-sec chapter-sec" id="ps-${id}"><header class="open"><p class="no">Chapter ${id}</p><h1>${title}</h1><p class="sub">A second line under the title</p>` +
      `<svg width="80" height="48"><path d="M0 0h80v48z"/></svg></header>${paras(8, id)}</section>`;
    const css = (no: number) => `<style>.open { border: 1px solid; margin: 43px 0 26px; padding: 43px 20px; text-align: center; break-inside: avoid; break-after: avoid; } .open p { text-indent: 0; } .open svg { display: block; margin: 30px auto 0; }
      .open h1 { font-size: 40px; line-height: 53px; margin: 17px 0 14px; } .open .no { height: ${no}px; }</style>`;
    // the number's height makes the opening just too tall; then so tall that it must move up its page to hold the subtitle;
    // then too tall for that
    for (const [no, says] of [[420, /^set=2; paragraphs/], [510, /^set=2; paragraphs/], [560, /^set=1; left=ps-1:opening; paragraphs/]] as const) {
      const body = chapter(1, 'The Harbour') + '\n<section class="print-sec chapter-sec" id="ps-2"><h1>Two</h1>' + paras(9) + '</section>';
      const set = await print(doc(body, { head: META() + css(no) })), plain = await print(doc(body, { head: css(no) }));
      assert.match(set.typeset!, says, `${no}px`);
      assert.equal(words(set.pages), words(plain.pages));
      const page = (t: string) => set.pages.findIndex((p) => p.replace(/\s/g, '').includes(t));
      if (no < 550) assert.deepEqual([page('TheHarbour'), page('Asecondline')], [0, 0], `${no}px`);
    }
  });

  test('a language without patterns of its own is divided as the browser divides it, or not at all, and said', async () => {
    const czech = ['Loď obeplula mys krátce po úsvitu a muži na nábřeží vstali, aby se na ni podívali.', 'Téhož odpoledne dorazily první neobyčejně zmatené zprávy z protějšího břehu zálivu.', 'Moje sestra pečlivě uchovávala dopisy v plechové krabici.'];
    let k = 0;
    const body = CHAPTERS.replace(/<p>[^<]*<\/p>/g, () => '<p>' + [0, 1, 2, 3, 4].map(() => czech[k++ % 3]).join(' ') + '</p>');
    const set = await print(doc(body, { head: META(), attrs: ' lang="cs"' })), plain = await print(doc(body, { attrs: ' lang="cs"' }));
    assert.match(set.typeset!, /^set=[23]; (undivided=cs; )?paragraphs/);
    const hyphens = Number(/hyphens=(\d+)/.exec(set.typeset!)![1]);
    assert.equal(hyphens === 0, set.typeset!.includes('undivided=cs'), set.typeset!);
    assert.equal(words(set.pages), words(plain.pages));
  });

  test('the browser\'s own division is known in full: a syllable of one letter does not hide the place after it', async (t) => {
    // ഭൂ-പ-ട-ങ്ങൾ: on its narrowest lines the browser shows no place after the പ
    const lines = Array.from({ length: 24 }, (_, k) => `<p style="text-indent: 0; margin-right: ${k * 3}px">${'ഭൂപടങ്ങൾ '.repeat(40)}</p>`).join('\n');
    const set = await print(doc(`<section class="print-sec" id="ps-0"><h1>One</h1>${lines}</section>`, { head: META(), attrs: ' lang="ml"' }));
    if (set.typeset!.includes('undivided=ml')) return t.skip('this browser has no dictionary for Malayalam');
    assert.match(set.typeset!, /^set=1; paragraphs=24/);
    assert.match(set.pages.join(''), /ഭൂപ[-‐]ടങ്ങൾ/, 'divided after the letter alone');
  });

  test('what the engine cannot set is today\'s output, and the header says why', async () => {
    const cases: Array<[string, { head: string; attrs: string }, RegExp]> = [
      [CHAPTERS.replace(/<p>[^<]*<\/p>/g, '<p>これは長い物語です。</p>'), { head: META(), attrs: ' lang="en"' }, /^off; reason=script:(Han|Hiragana)$/],
    ];
    for (const [body, o, want] of cases) {
      const set = await print(doc(body, o)), plain = await print(doc(body, { ...o, head: '' }));
      assert.match(set.typeset!, want);
      assert.deepEqual(set.pages, plain.pages);
    }
  });

  test('a book that just prints in the time there is still prints when the engine is asked', async () => {
    const body = CHAPTERS.replace(paras(30, 3), paras(2500, 3)), html = doc(body);
    let ms = 0;
    for (let k = 0; k < 2; k++) { const t = Date.now(); await print(html); ms = Math.max(ms, Date.now() - t); }
    // too little for the engine's work beside the print's, enough for the print alone
    const tight = await start({ RENDER_TIMEOUT_MS: String(Math.round(ms * 1.4)) });
    try {
      const plain = await print(html), set = await print(doc(body, { head: META() }), tight.url);
      assert.equal(words(set.pages), words(plain.pages));
    } finally { tight.proc.kill(); }
  });

  test('how long the engine may try leaves the plain print a job\'s whole time', () => {
    assert.equal(ts.typesetUntil(null, false, 90_000, 0.25), 22_500);
    assert.equal(ts.typesetUntil(4000, false, 90_000, 0.25), 22_500, 'a long book: the grace alone');
    assert.equal(ts.typesetUntil(100, true, 90_000, 0.25), 22_500, 'notes: no telling');
    assert.equal(ts.typesetUntil(100, false, 90_000, 0.25), 112_500 - 9500, 'a short one: all but what its print may take');
    assert.equal(ts.typesetUntil(null, true, 90_000, 2), 180_000, 'as shipped');
  });

  test('a slow server gives the same book, only later', async () => {
    const slow = await start({ RENDER_CPU_SLOWDOWN: '6' });
    try {
      const noted = CHAPTERS.replace(paras(30, 3), paras(400, 3)), html = doc(noted, { head: META() });
      const quick = await print(html), late = await print(html, slow.url);
      assert.match(late.typeset!, /^set=[23];/);
      assert.equal(late.typeset, quick.typeset);
      assert.equal(late.notes, quick.notes);
      assert.deepEqual(late.pages, quick.pages);
    } finally { slow.proc.kill(); }
  });

  test('an engine out of time costs the book nothing but its setting', async () => {
    const slow = await start({ RENDER_TYPESET_SHARE: '0.00001' });
    try {
      const set = await print(doc(CHAPTERS, { head: META() }), slow.url), plain = await print(doc(CHAPTERS));
      assert.match(set.typeset!, /^off; reason=time$/);
      assert.deepEqual(set.pages, plain.pages);
    } finally { slow.proc.kill(); }
  });
});

/* ------------------------------ the ink of the notes at the foot of a page ------------------------------ */

/** Notes in scripts whose letters reach out of their line, each with the face its books are set in. */
const FACES = { ur: ['Noto Nastaliq Urdu', 'notonastaliqurdu/Noto_Nastaliq_Urdu-normal-400.ttf'], ks: ['Amiri', 'amiri/Amiri-normal-400.ttf'] } as const;
const NOTE_TEXTS = {
  ur: ['مرکز کی گواہی: گمشدہ تختی کا عکس کھاتے کے ساتھ رکھا گیا۔', 'چار سطحی دائیں سے بائیں فہرست کی جانچ مکمل ہوئی، اور کتاب کے آخر میں کثیر قالب آزمائشی نوٹ شامل کیے گئے؛ لکیر کے نیچے کسی حرف کی کشش کٹنی نہیں چاہیے۔ یہ حاشیہ جان بوجھ کر لمبا رکھا گیا ہے تاکہ دو صفحوں پر تقسیم ہو۔ گنگا کے کنارے ایک گاؤں میں کاتب نے لکھا۔',
    'ٹیلی ٹائپ مرکز، گھنٹے کی گونج۔'],
  ks: ['کٲشُر طباعت نوٹ: گۄڈنیُک حاشیہٕ، روٲنی تہٕ علامتہٕ جانچنہٕ آمٕژ۔', 'مرکزٕچ دستاویز تہٕ حوالہٕ نمبر: یہِ حاشیہٕ چھُ زیوٗٹھ تھاونہٕ آمُت تاکہِ دۄن صفحن پؠٹھ تقسیم گژھِ۔ کتابہِ ہٕنٛدِس آخرس منٛز چھِ آزمایشی نوٹ شامل کرنہٕ آمٕتؠ، تہٕ کُنہِ حرفُک کانٛہہ حصہٕ گژھِ نہٕ ژٹنہٕ یُن۔ ' + 'مرکزٕچ دستاویز تہٕ حوالہٕ نمبر، ہٕنٛدِس آخرس منٛز کٲشُر علامتہٕ گۄڈنیُک صفحہٕ۔ '.repeat(6),
    'منظر تصدیٖق: ورق ۱۰۔'],
};
const INK = { trimW: 396, trimH: 300, top: 40, bottom: 54, inside: 45, outside: 45, pitch: 20, noteLine: 11.7, rtl: true, justify: true, cap: 0.5, orphans: 3, widows: 3 };
/** A book of one section with these notes, as the studio writes it. */
const inkBook = (lang: string, face: readonly [string, string] | null, texts: string[]) => `<!DOCTYPE html><html lang="${lang}"${face ? ' dir="rtl"' : ''}><head><meta charset="utf-8"/>
<meta name="beuk-footnotes" content="${JSON.stringify({ ...INK, rtl: !!face }).replace(/"/g, '&quot;')}"/><style>
${face ? `@font-face { font-family: '${face[0]}'; src: url(data:font/ttf;base64,${readFileSync(path.join(REPO, 'client/assets/fonts', face[1])).toString('base64')}); }` : ''}
body { font-family: ${face ? `'${face[0]}', ` : ''}'Liberation Serif', 'DejaVu Serif', serif; }
.beuk-fn-doc .fn-note { font-size: 9pt; line-height: 11.7pt; text-indent: 0; margin: 0; padding: 0; text-align: justify; } .beuk-fn-doc .fn-note sup { line-height: 0; } .fn-num { margin-inline-end: 0.3em; }
</style></head><body><section class="print-sec" id="ps-0"><p>x</p><div class="endnotes fn-page">${texts.map((t, i) => `<p class="endnote" id="n${i}"><a class="note-back" href="#r${i}"><sup>${i + 1}</sup></a> ${t}</p>`).join('')}</div></section></body></html>`;

describe('the ink of the notes', { skip }, () => {
  interface Tab { setContent(h: string, o: object): Promise<void>; pdf(o: object): Promise<Uint8Array>; goto(u: string): Promise<unknown>; setViewport(v: object): Promise<void>; screenshot(): Promise<Uint8Array>; evaluate<T>(f: string): Promise<T>; close(): Promise<void> }
  let browser: { newPage(): Promise<Tab>; close(): Promise<void> }, dir = '';
  before(async () => {
    dir = mkdtempSync(path.join(tmpdir(), 'beuk-ink-'));
    const puppeteer = createRequire(path.join(REPO, 'deploy/renderer/server.mjs'))('puppeteer-core');
    browser = await (puppeteer.default ?? puppeteer).launch({ executablePath: CHROMIUM, headless: true, pipe: true, args: ['--no-sandbox', '--font-render-hinting=none'] });
  });
  after(async () => { await browser?.close(); if (dir) rmSync(dir, { recursive: true, force: true }); });
  const paper = async (html: string): Promise<Uint8Array> => { const p = await browser.newPage(); try { await p.setContent(html, { waitUntil: 'load' }); return await p.pdf({ preferCSSPageSize: true, printBackground: true }); } finally { await p.close(); } };
  /** The first page of a file, as the browser's own reader draws it. */
  let files = 0;
  const picture = async (pdf: Uint8Array): Promise<string> => {
    const f = path.join(dir, `${files++}.pdf`), p = await browser.newPage();
    writeFileSync(f, pdf);
    try {
      await p.setViewport({ width: 1200, height: 780 });
      await p.goto(pathToFileURL(f).href + '#toolbar=0&navpanes=0&zoom=200');
      let last = '', now = '';
      for (let k = 0; k < 80; k++) {
        await new Promise((ok) => setTimeout(ok, 250));
        now = Buffer.from(await p.screenshot()).toString('base64');
        if (now === last && now.length > 12000) break; // (drawn: still, and more than a blank window)
        last = now;
      }
      return now;
    } finally { await p.close(); }
  };
  /** (`side`: the left and right of the window that is not the page.) How many dots of ink `a` has where `b` has none within `reach` dots, and the other way round, and `a` has in all. */
  const apart = async (a: string, b: string, reach = 2, side = 110): Promise<[number, number, number]> => {
    const p = await browser.newPage();
    try {
      return await p.evaluate(`(async () => {
        const ink = async (b64) => { const i = new Image(); i.src = 'data:image/png;base64,' + b64; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const x = c.getContext('2d'); x.drawImage(i, 0, 0);
          const d = x.getImageData(0, 0, c.width, c.height).data, at = (n) => (d[n * 4] + d[n * 4 + 1] + d[n * 4 + 2]) / 3; return { w: c.width, h: c.height, at }; };
        const [a, b] = [await ink('${a}'), await ink('${b}')];
        const lone = (p, q) => { let n = 0, all = 0; for (let y = 12; y < p.h - 2; y++) for (let x = ${side}; x < p.w - ${side}; x++) { if (p.at(y * p.w + x) > 90) continue; all++; let near = false; for (let dy = -${reach}; dy <= ${reach} && !near; dy++) for (let dx = -${reach}; dx <= ${reach}; dx++) if (q.at((y + dy) * p.w + x + dx) < 170) { near = true; break; } if (!near) n++; } return [n, all]; };
        const [x, all] = lone(a, b), [y] = lone(b, a); return [x, y, all]; })()`);
    } finally { await p.close(); }
  };
  /** The notes measured as the renderer measures them, shared out over the pages, stamped on blank ones. */
  const stamped = async (html: string, own: Map<number, number[]>, pages: number) => {
    const tab = await browser.newPage();
    try {
      const made = await fn.measureNotes({ html, render: async (h: string) => { await tab.setContent(h, { waitUntil: 'load' }); return Buffer.from(await tab.pdf({ preferCSSPageSize: true, printBackground: true })); }, ink: () => fn.readNoteInk(tab) });
      const heights = made.secs[0].heights, placement = fn.assignNotes(own, heights, made.cfg, pages);
      const book = await PDFDocument.create();
      for (let k = 0; k < placement.length; k++) book.addPage([INK.trimW, INK.trimH]);
      const { pdf } = await fn.stampFootnotes(await book.save(), made.notesPdf, [{ start: 0, placement, notes: heights, ids: [] }], made.cfg);
      return { pdf: pdf as Uint8Array, placement, cfg: made.cfg, heights };
    } finally { await tab.close(); }
  };
  const onePage = async (pdf: Uint8Array, k: number) => { const d = await PDFDocument.load(pdf), o = await PDFDocument.create(); o.addPage((await o.copyPages(d, [k]))[0]); return o.save(); };

  for (const lang of ['ur', 'ks'] as const) test(`no ink of a note in ${lang === 'ur' ? 'Nastaliq' : 'Kashmiri'} is cut, whole or divided over pages, and none touches other ink`, async () => {
    const html = inkBook(lang, FACES[lang], NOTE_TEXTS[lang]);
    const { pdf, placement, cfg, heights } = await stamped(html, new Map([[0, [0, 1, 2]]]), 1);
    assert.ok(cfg.noteLine > INK.noteLine, `lines ${cfg.noteLine} pt apart`);
    const divided = placement.flatMap((p: { frags: Array<{ whole: boolean; to: number; from: number }> }) => p.frags).filter((f: { whole: boolean; to: number; note: number }) => !f.whole || f.to * cfg.noteLine < heights[f.note].h - 1);
    assert.equal(divided.length, 2, 'the long note stands on two pages');
    for (let k = 0; k < placement.length; k++) {
      const { frags, area, continued } = placement[k], bottom = INK.bottom + area - cfg.sep;
      // the same notes on the same spot, printed on one page with nothing to cut them; of a divided one, the other page's lines unseen
      const x = 45, rule = continued ? 306 : Math.max(36, 306 * 0.3);
      let y = INK.trimH - bottom;
      const notes = fn.sectionNotes(html), parts = frags.map((f: { note: number; from: number; to: number; h: number }) => { const top = y - f.from * cfg.noteLine; y += f.h; return `<div class="fn-note" data-from="${f.from}" data-to="${f.to}" style="position: absolute; left: ${x}pt; width: 306pt; top: ${top}pt; line-height: ${cfg.noteLine}pt">${notes[f.note].body}</div>`; });
      const ideal = html.replace('</head>', `<style>@page { size: ${INK.trimW}pt ${INK.trimH}pt; margin: 0; } html, body { margin: 0; } .off { color: transparent; }</style></head>`)
        .replace(/<body>[\s\S]*<\/body>/, `<body class="beuk-fn-doc"><div style="position: relative; height: ${INK.trimH - 2}pt">${parts.join('')}<div class="rule" style="position: absolute; height: .5pt; background: #000; width: ${rule}pt; left: ${x + 306 - rule}pt; top: ${INK.trimH - bottom - cfg.sep * 0.45 - 0.25}pt"></div></div></body>`);
      /** Printed with only the lines that `see` lets be seen (g: the line's place on the page). */
      const only = async (see: string, rule = true) => {
        const tab = await browser.newPage();
        try {
          await tab.setContent(rule ? ideal : ideal.replace('</style></head>', ' .rule { display: none; }</style></head>'), { waitUntil: 'load' });
          await tab.evaluate(`let before = 0; document.querySelectorAll('.fn-note').forEach((n) => { const top = n.getBoundingClientRect().top, line = parseFloat(getComputedStyle(n).lineHeight), from = +n.dataset.from, to = +n.dataset.to;
            for (const t of [...n.childNodes].filter((c) => c.nodeType === 3)) t.replaceWith(...t.data.split(/( )/).map((w) => { if (w === ' ' || !w) return document.createTextNode(w); const s = document.createElement('span'); s.textContent = w; return s; }));
            for (const s of n.querySelectorAll('span')) { const r = s.getBoundingClientRect(), l = Math.floor(((r.top + r.bottom) / 2 - top) / line), g = before + l - from; if (!(l >= from && l < to && (${see}))) s.classList.add('off'); } before += to - from; })`);
          return picture(await onePage(await tab.pdf({ preferCSSPageSize: true, printBackground: true }), 0));
        } finally { await tab.close(); }
      };
      const got = await picture(await onePage(pdf, k));
      const [lost, extra, ink] = await apart(await only('true'), got);
      assert.ok(ink > 2000, `page ${k}: ${ink} dots of ink to compare`);
      assert.ok(lost <= ink * 0.001 && extra <= ink * 0.001, `page ${k}: of ${ink} dots of ink ${lost} cut, ${extra} that belong to nothing here`);
      // every other line on its own: neither has ink where the other has some
      const [free, , all] = await apart(await only('g % 2 === 0', false), await only('g % 2 === 1', false), 0);
      assert.ok(all > 500 && all === free, `page ${k}: lines ${cfg.noteLine} pt apart share ${all - free} dots`);
    }
  });

  test('notes whose letters keep to their lines are set as they always were, with the whole of their raised number', async () => {
    // (five lines: they end on whole px, where the browser would set them too)
    const texts = ['The harbour book, kept in “Quay Street”, Âge Édition, folio (12), long enough to run over the end of its line and on to the next: ' + 'pages, quires, gatherings and signatures, all of them (jugged); '.repeat(4) + 'and so on.'];
    const html = inkBook('en', null, texts).replace('<sup>1</sup>', '<sup>68</sup>').replace("body { font-family:", `@font-face { font-family: Ink; src: url(data:font/woff2;base64,${readFileSync(path.join(REPO, 'client/assets/fonts/ebgaramond/ebgaramond-latin-normal-400_500_600.woff2')).toString('base64')}); }\nbody { font-family: Ink,`);
    const { pdf, cfg, heights, placement } = await stamped(html, new Map([[0, [0]]]), 1);
    assert.equal(cfg.noteLine, INK.noteLine);
    assert.equal(cfg.sep, fn.footnoteConfig(html).sep);
    assert.ok(heights.every((h: { lines?: number | null }) => h.lines == null), 'none set line by line');
    // the note on its page, printed there with nothing to cut it
    assert.deepEqual(placement.map((p: { frags: Array<{ to: number }> }) => p.frags.map((f) => f.to)), [[5]]);
    const top = INK.trimH - (INK.bottom + placement[0].area - cfg.sep), notes = fn.sectionNotes(html);
    const ideal = await paper(html.replace('</head>', `<style>@page { size: ${INK.trimW}pt ${INK.trimH}pt; margin: 0; } html, body { margin: 0; }</style></head>`)
      .replace(/<body>[\s\S]*<\/body>/, `<body class="beuk-fn-doc"><div style="position: relative; height: ${INK.trimH - 2}pt"><div style="position: absolute; left: 45pt; width: 306pt; top: ${top}pt">${notes.map((n: { body: string }) => `<div class="fn-note">${n.body}</div>`).join('')}</div>
      <div style="position: absolute; left: 45pt; width: ${306 * 0.3}pt; height: .5pt; background: #000; top: ${top - cfg.sep * 0.45 - 0.25}pt"></div></div></body>`));
    const [lost, extra, ink] = await apart(await picture(ideal), await picture(await onePage(pdf, 0)), 1);
    assert.ok(ink > 2000 && lost === 0 && extra === 0, `of ${ink} dots of ink ${lost} cut, ${extra} that belong to nothing here`);
  });
  /** Two pages of 270 pt, the first full to its foot with one `line` as its last, the second opening with another; a box
   *  with a cut of its own between. `open`: printed with nothing in the margins to cut them. */
  const twoPages = (lang: string, line: string, open = false) => `<!DOCTYPE html><html lang="${lang}"><head><meta charset="utf-8"><style>${lang === 'ur' ? `@font-face { font-family: Ink; src: url(data:font/ttf;base64,${readFileSync(path.join(REPO, 'client/assets/fonts', FACES.ur[1])).toString('base64')}); }` : ''}
    @page { size: 306pt 270pt; margin: ${open ? '0 30pt' : '40pt 30pt'}; } html, body { margin: 0; } body { font: 15pt/22pt ${lang === 'ur' ? 'Ink' : 'Georgia, serif'}; } p { margin: 0; white-space: nowrap; }
    ${open ? '.page { padding: 40pt 0; height: 190pt; break-after: page; }' : '.page { height: 190pt; }'} .cut { overflow: hidden; height: 60pt; border: 1pt solid #000; box-sizing: border-box; }</style></head>
    <body dir="${lang === 'ur' ? 'rtl' : 'ltr'}"><div class="page"><p>${line}</p><div class="cut"><p>${line}</p></div><div style="height: 86pt"></div><p>${line}</p></div>
    <div class="page"><p style="font-style: italic">${line}</p><div class="cut"></div><p>${line}</p></div></body></html>`;

  /** A printed book opened as the renderer opens it: with its own copy of pdf-lib. */
  const opened = (pdf: Uint8Array): Promise<PDFDocument> => createRequire(path.join(REPO, 'deploy/renderer/server.mjs'))('pdf-lib').PDFDocument.load(pdf, { updateMetadata: false });
  test('a line at the head or foot of its page keeps all its ink there, and leaves none on the page beside it', async () => {
    const line = 'مرکز کی گواہی میں خطا بحال';
    const doc = await opened(await paper(twoPages('ur', line)));
    const raw = await doc.save();
    assert.ok(mendEdges(doc) > 0);
    const got = await doc.save(), ideal = await paper(twoPages('ur', line, true));
    let cut = 0;
    for (const k of [0, 1]) {
      const whole = await picture(await onePage(ideal, k));
      const [lost, extra, ink] = await apart(whole, await picture(await onePage(got, k)), 2, 210);
      assert.ok(ink > 2000 && lost <= ink * 0.001 && extra <= ink * 0.001, `page ${k + 1}: of ${ink} dots of ink ${lost} cut, ${extra} of the other page`);
      const [before, foreign] = await apart(whole, await picture(await onePage(raw, k)), 2, 210);
      cut += before + foreign;
    }
    assert.ok(cut > 40, `as Chromium prints it ${cut} dots are out of place: else this shows nothing`);
  });

  test('text at a page\'s edge is in the file once, and is read as it was printed', async () => {
    const line = 'مرکز کی گواہی میں خطا بحال';
    const printed = await paper(twoPages('ur', line)), doc = await opened(printed);
    assert.ok(mendEdges(doc) > 0);
    // the glyphs of each page's drawing, forms drawn on it included, and the words their marks say
    const drawn = async (pdf: Uint8Array) => {
      const d = await opened(pdf), out: Array<{ glyphs: string[]; forms: number; empty: number }> = [];
      for (const p of d.getPages()) {
        const list = p.node.Contents(), refs = list && 'asArray' in list ? (list as { asArray(): unknown[] }).asArray() : [p.node.get(p.node.context.obj('Contents') as never)];
        const ops = refs.map((r) => inflateSync((d.context.lookup(r as never) as unknown as { contents: Uint8Array }).contents).toString('latin1')).join('\n');
        out.push({ glyphs: [...ops.matchAll(/<([0-9A-F]+)> Tj/g)].flatMap((m) => m[1].match(/.{4}/g)!), forms: (ops.match(/ Do$/gm) ?? []).length, empty: (ops.match(/ActualText <FEFF>/g) ?? []).length });
      }
      return out;
    };
    const got = await drawn(await doc.save()), whole = await drawn(await paper(twoPages('ur', line, true)));
    for (const k of [0, 1]) {
      assert.deepEqual({ forms: got[k].forms, empty: got[k].empty }, { forms: 0, empty: 0 }, `page ${k + 1}: nothing drawn over the page`);
      // (a page printed with nothing to cut it has each of its glyphs once)
      assert.deepEqual(got[k].glyphs.slice().sort(), whole[k].glyphs.slice().sort(), `page ${k + 1}: its own glyphs, each once`);
    }
  });

  test('ink let into the margin keeps clear of a running head, and only there', async () => {
    const raw = await (await opened(await paper(twoPages('ur', 'کی کی کی کی کی کی کی')))).save();
    const page2 = async (heads?: (k: number) => { foot: number; left: number; right: number }) => {
      const d = await opened(raw);
      assert.ok(mendEdges(d, heads) > 0);
      return picture(await onePage(await d.save(), 1));
    };
    const free = await page2();
    const [gone, , ink] = await apart(free, await page2(() => ({ foot: 1, left: 0, right: 1e4 })), 0, 210);
    assert.ok(ink > 500 && gone === 0, `a head well above the text takes nothing: ${gone} of ${ink} dots`);
    // (in the drawing's own measure, where nothing is as wide as 1e4)
    const [, all] = await apart(await page2(() => ({ foot: 1e4, left: 0, right: 1e4 })), free, 0, 210);
    const [, half] = await apart(await page2(() => ({ foot: 1e4, left: 1000, right: 1e4 })), free, 0, 210);
    assert.ok(all > 20 && half > 0 && half < all, `${all} dots stay cut under a head as wide as the page, ${half} under one over its right end`);
  });

  test('the first line of a book, with no page before it, gets its ink back too', async () => {
    const line = 'مرکز کی گواہی میں خطا بحال', first = async (pdf: Uint8Array) => picture(await onePage(pdf, 0));
    const one = (open: boolean) => paper(twoPages('ur', line, open).replace(/<div class="page"><p style[\s\S]*?<\/div><p>[\s\S]*?<\/div>/, ''));
    const doc = await opened(await one(false)), whole = await first(await one(true));
    const [before] = await apart(whole, await first(await doc.save()), 2, 210);
    assert.ok(mendEdges(doc) > 0);
    const [after] = await apart(whole, await first(await doc.save()), 2, 210);
    assert.ok(before > 20 && after * 4 < before, `${before} dots cut before, ${after} after`);
  });

  test('a letter that reaches out at the side of the text keeps its ink, on a page with nothing else to mend', async () => {
    // (the lines stand well inside the page's head and foot; the same page with its side margins as padding cuts nothing)
    const page = (open: boolean) => paper(twoPages('ur', 'گراز گراز', false)
      .replace(/<body([^>]*)>[\s\S]*<\/body>/, '<body$1><p style="padding-top: 60pt">گراز، آسٹریا</p><p style="font-style: italic">گراز، آسٹریا</p></body>')
      .replace('margin: 40pt 30pt', open ? 'margin: 40pt 0' : 'margin: 40pt 30pt').replace('</style>', open ? 'body { padding: 0 30pt; }</style>' : '</style>'));
    const doc = await opened(await page(false)), whole = await picture(await page(true));
    const [before] = await apart(whole, await picture(await doc.save()), 1, 210);
    assert.equal(mendEdges(doc), 1, 'one side of one page');
    const [after, extra] = await apart(whole, await picture(await doc.save()), 1, 210);
    assert.ok(before > 10 && after === 0 && extra === 0, `${before} dots cut before, ${after} after, ${extra} too many`);
  });

  test('a book whose letters keep to their lines has nothing to mend', async () => {
    const doc = await opened(await paper(twoPages('en', 'Quay Street, Âge Édition (jugged)')));
    assert.equal(mendEdges(doc), 0);
    assert.equal(mayReachOut('<p>Quay Street, Âge Édition — Чехов, Σωκράτης</p>'), false);
    assert.ok(mayReachOut('<p>مرکز</p>') && mayReachOut('<p>ꯃꯤ</p>'));
  });
});
