#!/usr/bin/env node
/* The golden snapshot's browser half (docs/engine-extraction-plan.md, step 0): the exports only the page's engine
   builds (Word, print HTML, standalone HTML, Markdown), for every real test book, held file by file in
   tools/golden/page-golden.json. tools/golden/epub-golden.mts holds the EPUBs (the server builds those).

     node tools/golden/page-golden.mjs            check against the snapshot; exit 1 naming every output that differs
     node tools/golden/page-golden.mjs --write    (re)record it: only on purpose, in its own commit
     ... --only <substring>                       just the matching books

   Needs playwright-core: PLAYWRIGHT_CORE=<path to the package> (else imported by name), and optionally
   CHROMIUM=<path to a chrome executable>. One static server for client/ on 127.0.0.1, one browser.

   Per book, in the page: applyBookDoc (the way every arrival opens a book), ensureScriptFonts, then the engine's own
   builders: buildDocxFiles(undefined, null) (each part of the .docx, before zipping), buildPrintHtml(),
   buildStandaloneHtml(), buildMarkdown(). Masked before hashing, and only these: ISO timestamps in the DOCX's
   docProps/core.xml (created/modified), and a book id the page had to mint because the book had none. Anything else
   that differs between two builds is nondeterminism and is reported, never masked. */
import { createReadStream, existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CLIENT = path.join(ROOT, 'client');
const BOOKS = path.join(ROOT, 'tests', 'fixtures', 'books', 'real');
const SNAP = path.join(ROOT, 'tools', 'golden', 'page-golden.json');
const args = process.argv.slice(2);
const write = args.includes('--write');
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] ?? '' : '';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.mp3': 'audio/mpeg' };
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  let p = path.normalize(path.join(CLIENT, decodeURIComponent(u.pathname)));
  if (!p.startsWith(CLIENT)) { res.writeHead(403).end(); return; }
  if (existsSync(p) && statSync(p).isDirectory()) p = path.join(p, 'index.html');
  if (!existsSync(p)) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' });
  createReadStream(p).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;

const pw = await import(process.env.PLAYWRIGHT_CORE ? pathToFileURL(path.join(process.env.PLAYWRIGHT_CORE, 'index.mjs')).href : 'playwright-core');
const chromium = pw.chromium ?? pw.default.chromium;
const browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}) });
const now = {};
const errors = [];
try {
  const context = await browser.newContext({ locale: 'en-US', timezoneId: 'UTC', serviceWorkers: 'block' });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(String(e).split('\n')[0]));
  const boot = async () => {
    await page.goto(base + 'index.html');
    await page.waitForFunction(() => ['applyBookDoc', 'ensureScriptFonts', 'buildDocxFiles', 'buildPrintHtml', 'buildStandaloneHtml', 'buildMarkdown'].every((n) => typeof globalThis[n] === 'function'), null, { timeout: 60_000 });
  };
  const books = readdirSync(BOOKS).filter((f) => f.endsWith('.json') && (!only || f.includes(only))).sort();
  let n = 0;
  for (const f of books) {
    if (n++ % 4 === 0) await boot(); // a fresh page every few books, so pictures don't pile up
    const raw = JSON.parse(readFileSync(path.join(BOOKS, f), 'utf8'));
    const doc = raw.book && typeof raw.book === 'object' ? raw.book : raw;
    const name = f.replace(/\.json$/, '');
    now[name] = await page.evaluate(async (doc) => {
      /* the page's own globals: applyBookDoc, ensureScriptFonts, state, the builders */
      const inId = doc && doc.meta ? doc.meta.bookId : undefined;
      applyBookDoc(JSON.parse(JSON.stringify(doc)));
      await ensureScriptFonts(state.sections, state.meta.language, state.meta);
      const id = state.meta.bookId;
      const minted = id && id !== inId;
      const mask = (s) => (minted ? s.split(id).join('MINTED-BOOK-ID') : s);
      const sha = async (s) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))).map((x) => x.toString(16).padStart(2, '0')).join('');
      const out = {};
      for (const part of buildDocxFiles(undefined, null)) {
        let c = String(part.content);
        if (part.path === 'docProps/core.xml') c = c.replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z/g, 'MASKED-TIME');
        out['docx/' + part.path] = await sha(mask(c));
      }
      out['print.html'] = await sha(mask(String(buildPrintHtml())));
      out['standalone.html'] = await sha(mask(String(buildStandaloneHtml())));
      out['book.md'] = await sha(mask(String(buildMarkdown())));
      return out;
    }, doc);
    process.stdout.write(`built ${name} (${Object.keys(now[name]).length} outputs)\n`);
  }
} finally {
  await browser.close();
  server.close();
}
if (errors.length) console.log(`page errors (${errors.length}):\n  ` + errors.slice(0, 10).join('\n  '));

if (write) {
  const prev = existsSync(SNAP) && only ? JSON.parse(readFileSync(SNAP, 'utf8')) : {};
  writeFileSync(SNAP, JSON.stringify({ ...prev, ...now }, null, 1) + '\n');
  console.log(`recorded ${Object.keys(now).length} books -> ${path.relative(ROOT, SNAP)}`);
  process.exit(errors.length ? 1 : 0);
}
if (!existsSync(SNAP)) { console.error('no snapshot yet: run with --write first'); process.exit(2); }
const want = JSON.parse(readFileSync(SNAP, 'utf8'));
const diffs = [];
for (const [b, got] of Object.entries(now)) {
  const exp = want[b];
  if (!exp) { diffs.push(`${b}: not in the snapshot`); continue; }
  for (const k of new Set([...Object.keys(exp), ...Object.keys(got)])) if (exp[k] !== got[k]) diffs.push(`${b} ${k}: ${exp[k] ? (got[k] ? 'changed' : 'gone') : 'new'}`);
}
if (diffs.length) { console.log(`DIFFERS: ${diffs.length} output(s)\n` + diffs.join('\n')); process.exit(1); }
const total = Object.values(now).reduce((s, x) => s + Object.keys(x).length, 0);
console.log(`identical: ${Object.keys(now).length} books, ${total} outputs${errors.length ? ' (but page errors above)' : ''}`);
process.exit(errors.length ? 1 : 0);
