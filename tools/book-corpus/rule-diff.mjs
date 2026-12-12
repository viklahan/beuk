#!/usr/bin/env node
/* Two checkouts' outputs, line by line: every committed book (and the EPUB parity books) built by each checkout's own
   studio code (client/index.html), and every line that differs held to a pattern. The proof behind a re-recorded
   capture: "the outputs differ ONLY in these rules".

     PLAYWRIGHT_CORE=<dir> CHROMIUM=<chrome> node tools/book-corpus/rule-diff.mjs <before checkout> <after checkout> <regex> [out.json]

   Per book: every EPUB file (the presets epub-parity.mjs captures: generic for every book, kdp / apple / d2d on Salt
   Road, kdp on the Lantern Coast), the print document (buildPrintHtml after preparePrintPress) and the standalone page
   (buildStandaloneHtml). Text files are compared line by line (aligned by a longest common subsequence, so an added
   or removed line is seen as one); a binary file must be byte-identical. Exit 1 when any differing line does not match
   <regex> (each printed), or when a file is in one output and not the other. */
import { createReadStream, existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [beforeDir, afterDir, pattern, outFile] = process.argv.slice(2);
if (!beforeDir || !afterDir || !pattern) { console.error('usage: rule-diff.mjs <before> <after> <regex> [out.json]'); process.exit(2); }
const RE = new RegExp(pattern);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf', '.txt': 'text/plain; charset=utf-8', '.wasm': 'application/wasm' };
function serve(root) {
  const client = path.join(path.resolve(root), 'client');
  const s = http.createServer((req, res) => {
    let p = path.normalize(path.join(client, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
    if (!p.startsWith(client)) { res.writeHead(403).end(); return; }
    if (existsSync(p) && statSync(p).isDirectory()) p = path.join(p, 'index.html');
    if (!existsSync(p)) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' });
    createReadStream(p).pipe(res);
  });
  return new Promise((r) => s.listen(0, '127.0.0.1', () => r({ s, base: `http://127.0.0.1:${s.address().port}/` })));
}
const ROOT = path.resolve(afterDir);
const fx = (sub) => readdirSync(path.join(ROOT, 'tests', 'fixtures', sub)).filter((f) => f.endsWith('.json')).sort().map((f) => ({ file: path.join(ROOT, 'tests', 'fixtures', sub, f), rel: `${sub}/${f}`, platform: 'generic' }));
const jobs = [...fx('books/real'), ...fx('books/legacy'), ...fx('epub-parity/books')];
for (const platform of ['kdp', 'apple', 'd2d']) jobs.push({ file: path.join(ROOT, 'tests/fixtures/books/real/salt-road-standalone.json'), rel: 'books/real/salt-road-standalone.json', platform });
jobs.push({ file: path.join(ROOT, 'tests/fixtures/books/real/lantern-coast-book-one.json'), rel: 'books/real/lantern-coast-book-one.json', platform: 'kdp' });

const pw = await import(process.env.PLAYWRIGHT_CORE ? pathToFileURL(path.join(process.env.PLAYWRIGHT_CORE, 'index.mjs')).href : 'playwright-core');
const chromium = pw.chromium ?? pw.default.chromium;
const browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}) });
const sides = {};
for (const [k, dir] of [['before', beforeDir], ['after', afterDir]]) {
  const { s, base } = await serve(dir);
  const page = await (await browser.newContext({ locale: 'en-US', serviceWorkers: 'block' })).newPage();
  await page.goto(base + 'index.html');
  await page.waitForFunction(() => typeof applyBookDoc === 'function' && typeof epubFiles === 'function', null, { timeout: 60000 });
  sides[k] = { s, page };
}
/** a book's outputs on one side: path -> text (or "binary:<base64>") */
async function outputs(page, doc, platform) {
  return page.evaluate(async ({ doc, platform }) => {
    applyBookDoc(JSON.parse(JSON.stringify(doc)));
    await ensureScriptFonts(state.sections, state.meta.language, state.meta);
    const out = {};
    for (const f of epubFiles(platform)) {
      let c = String(f.content).replace(/<meta property="dcterms:modified">[^<]*<\/meta>/, '<meta property="dcterms:modified">MASKED</meta>');
      out['epub:' + f.path] = f.binary ? 'binary:' + c : c;
    }
    if (platform === 'generic') {
      try { await preparePrintPress(); } catch (e) { /* unbaked prints as before */ }
      out.print = buildPrintHtml();
      out.standalone = buildStandaloneHtml();
    }
    return { out, id: state.meta.bookId };
  }, { doc, platform });
}
/* the lines of a and b not in their longest common subsequence */
function changed(a, b) {
  const A = a.split('\n'), B = b.split('\n');
  let s = 0;
  while (s < A.length && s < B.length && A[s] === B[s]) s++;
  let ea = A.length, eb = B.length;
  while (ea > s && eb > s && A[ea - 1] === B[eb - 1]) { ea--; eb--; }
  const a2 = A.slice(s, ea), b2 = B.slice(s, eb);
  if (a2.length * b2.length > 4e6) return { removed: a2, added: b2 };
  const dp = Array.from({ length: a2.length + 1 }, () => new Uint32Array(b2.length + 1));
  for (let i = a2.length - 1; i >= 0; i--) for (let j = b2.length - 1; j >= 0; j--) dp[i][j] = a2[i] === b2[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const removed = [], added = [];
  let i = 0, j = 0;
  while (i < a2.length && j < b2.length) {
    if (a2[i] === b2[j]) { i++; j++; } else if (dp[i + 1][j] >= dp[i][j + 1]) removed.push(a2[i++]); else added.push(b2[j++]);
  }
  while (i < a2.length) removed.push(a2[i++]);
  while (j < b2.length) added.push(b2[j++]);
  return { removed, added };
}
const report = [];
let bad = 0;
try {
  for (const j of jobs) {
    const doc = JSON.parse(readFileSync(j.file, 'utf8')).book;
    const before = await outputs(sides.before.page, doc, j.platform);
    const after = await outputs(sides.after.page, doc, j.platform);
    const mask = (o, id) => Object.fromEntries(Object.entries(o.out).map(([k, v]) => [k, id ? v.split(id).join('BOOK-ID') : v]));
    const B = mask(before, before.id), A = mask(after, after.id);
    const row = { book: j.rel, platform: j.platform, files: Object.keys(A).length, moved: [], off: [] };
    for (const k of new Set([...Object.keys(B), ...Object.keys(A)])) {
      if (!(k in B) || !(k in A)) { row.off.push(k + (k in A ? ' only after' : ' only before')); continue; }
      if (B[k] === A[k]) continue;
      if (B[k].startsWith('binary:') || A[k].startsWith('binary:')) { row.off.push(k + ': binary differs'); continue; }
      const d = changed(B[k], A[k]);
      const stray = [...d.removed.map((l) => '- ' + l), ...d.added.map((l) => '+ ' + l)].filter((l) => !RE.test(l.slice(2)));
      row.moved.push({ file: k, removed: d.removed.length, added: d.added.length, sample: [...d.removed.slice(0, 1).map((l) => '- ' + l.slice(0, 220)), ...d.added.slice(0, 1).map((l) => '+ ' + l.slice(0, 220))] });
      for (const l of stray) row.off.push(k + ': ' + l.slice(0, 200));
    }
    bad += row.off.length;
    report.push(row);
    console.log(`${row.off.length ? 'FAIL' : 'ok  '} ${j.rel} ${j.platform}: ${row.moved.length} of ${row.files} output(s) moved, each only in /${pattern}/ lines${row.moved.length ? ' (' + row.moved.map((m) => `${m.file} -${m.removed}/+${m.added}`).join(', ') + ')' : ''}${row.off.length ? '\n     ' + row.off.slice(0, 6).join('\n     ') : ''}`);
  }
} finally {
  await browser.close();
  for (const k of Object.keys(sides)) sides[k].s.close();
}
if (outFile) writeFileSync(outFile, JSON.stringify(report, null, 1) + '\n');
console.log(`\n${bad ? 'FAILED' : 'PASSED'}: ${report.length} book/preset runs, ${report.reduce((n, r) => n + r.moved.length, 0)} outputs moved, ${bad} line(s) outside /${pattern}/`);
process.exit(bad ? 1 : 0);
