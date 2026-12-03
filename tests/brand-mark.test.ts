import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { MARK } from '../src/school/render.js';

/* BEUK:mark — one Beuk mark everywhere (V, 2026-12-03: "use the logo
   everywhere"). The mark is traced from V's logo master
   (client/assets/brand/beuk-logo-master.webp) into
   client/assets/brand/beuk-mark.svg; the pages draw it inline at 24-36 px
   from beuk-mark-small.svg (the same body, the gold kept to the spine
   bands and the page edge, drawn heavier), so it follows each page's
   theme through currentColor. These checks hold every inline copy to that
   file, and keep the old 44 x 52 drawing from coming back. */

const root = path.resolve(import.meta.dirname, '..');
const read = (...p: string[]) => readFileSync(path.join(root, ...p), 'utf8');
const VB = 'viewBox="0 0 703 916"';
const small = read('client', 'assets', 'brand', 'beuk-mark-small.svg');
const PATHS = [...small.matchAll(/<path [^>]*d="([^"]+)"/g)].map((m) => m[1]);

function walk(dir: string, keep: (f: string) => boolean): string[] {
  const out: string[] = [];
  for (const e of readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const rel = path.posix.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(rel, keep));
    else if (keep(rel)) out.push(rel);
  }
  return out;
}
const SOURCES = [
  'client/index.html',
  ...walk('client/site', (f) => f.endsWith('.html')),
  ...walk('src', (f) => f.endsWith('.ts')),
  // studio/src/generated/ is the studio build's output (absent on a fresh checkout): only the sources count
  ...walk('studio/src', (f) => /\.(tsx?|css)$/.test(f) && !f.startsWith('studio/src/generated/')),
];

test('mark: the brand files are there, and the small mark is the full mark\'s body with its own gold', () => {
  const full = read('client', 'assets', 'brand', 'beuk-mark.svg');
  const fullPaths = [...full.matchAll(/<path [^>]*d="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(PATHS.length, 2, 'beuk-mark-small.svg: a body path and a gold path');
  assert.equal(fullPaths.length, 2, 'beuk-mark.svg: a body path and a gold path');
  assert.equal(PATHS[0], fullPaths[0], 'one body');
  for (const svg of [full, small]) {
    assert.ok(svg.includes(VB), 'cropped to the mark');
    assert.match(svg, /<path fill="currentColor" d=/, 'the body follows the text colour');
    assert.match(svg, /<path fill="#c99b3f" d=/, 'the gold is the brand gold');
  }
  assert.ok(readFileSync(path.join(root, 'client', 'assets', 'brand', 'beuk-logo-master.webp')).subarray(8, 12).toString() === 'WEBP', 'the master is a WebP');
});

test('mark: no page or source draws the old 44 x 52 mark any more', () => {
  const old = SOURCES.filter((f) => read(f).includes('viewBox="0 0 44 52"'));
  assert.deepEqual(old, []);
});

test('mark: every inline Beuk mark is beuk-mark-small.svg, sized from its own aspect ratio', () => {
  let n = 0;
  for (const f of SOURCES) {
    const src = read(f);
    for (const m of src.matchAll(/<svg ([^>]*viewBox="0 0 703 916"[^>]*)>([\s\S]*?)<\/svg>/g)) {
      n++;
      const where = `${f}: <svg ${m[1].slice(0, 60)}…>`;
      const h = Number(/height="(\d+)"/.exec(m[1])![1]);
      const w = Number(/width="(\d+)"/.exec(m[1])![1]);
      assert.equal(w, Math.round((h * 703) / 916), `${where}: width ${w} for height ${h}`);
      assert.match(m[1], /aria-hidden="true"/, where);
      const ds = [...m[2].matchAll(/ d=(?:"([^"]+)"|\{(\w+)\})/g)].map((x) => x[1] ?? x[2]);
      // the studio (Shell.tsx) names its two paths as constants
      const named = ds.map((d) => (/^MARK_(BODY|GOLD)$/.test(d) ? new RegExp(`const ${d} = '([^']+)'`).exec(src)![1] : d));
      assert.deepEqual(named, PATHS, `${where}: the body and the gold of beuk-mark-small.svg`);
    }
  }
  // client/index.html 1, Shell.tsx 1, the School's MARK 1, client/site 21 (top bars, footers, the landing page's studio mock-up)
  assert.equal(n, 24, `inline marks found: ${n}`);
  assert.ok(MARK.includes(VB) && MARK.includes(PATHS[0]) && MARK.includes(PATHS[1]), 'MARK (src/school/render.ts)');
});

test('mark: every resized MARK in src/ names the size MARK really has (a .replace that misses changes nothing)', () => {
  const size = /width="\d+" height="\d+"/.exec(MARK)![0];
  let n = 0;
  for (const f of SOURCES.filter((x) => x.startsWith('src/'))) {
    for (const m of read(f).matchAll(/MARK\.replace\('([^']+)', '([^']+)'\)/g)) {
      n++;
      assert.equal(m[1], size, `${f}: MARK.replace('${m[1]}', …)`);
      const [, w, h] = /width="(\d+)" height="(\d+)"/.exec(m[2])!.map(Number);
      assert.equal(w, Math.round((h * 703) / 916), `${f}: ${m[2]} keeps the mark's aspect ratio`);
    }
  }
  assert.ok(n >= 3, `resized marks found: ${n}`);
});

test('mark: Help\'s header draws the inline mark (it follows Help\'s theme), not the raster logo.webp', () => {
  const help = read('src', 'help', 'render.ts');
  assert.ok(!help.includes('logo.webp'), 'no <img src="/assets/logo.webp">');
  assert.match(help, /<a class="brand" href="\/help\/" aria-label="Beuk Help — home">\s*\$\{MARK\.replace\('width="24" height="31"', 'width="28" height="36"'\)\}/);
  assert.ok(!read('client', 'help', 'help.css').includes('.brand img'), 'no rule left for the old picture');
});
