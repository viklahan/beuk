import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
// @ts-expect-error — a plain ES module, no type declarations
import { LANGS, PAGE_PATH, STUDIO_SCRIPTS, generate, patternData } from '../tools/typeset/typeset.mjs';

/* The renderer's image is built from deploy/renderer alone, so the typesetting engine (src/typeset) stands there as one
   generated script. These hold the two together, as tests/engine-generated.test.ts does for the studio's page. */

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p: string) => readFileSync(path.join(REPO, p), 'utf8');

test('the generated files are what src/typeset, studio/src/typesetting and vendor/hyphenation make now (run `npm run typeset` if this fails)', async () => {
  const files = (await generate(false)) as Array<{ file: string; stale: boolean }>;
  assert.equal(files.length, 2 * (LANGS.length + 1) + 1 + STUDIO_SCRIPTS.length);
  for (const dir of ['deploy/renderer/hyphenation', 'client/assets/typeset/hyphenation']) {
    const there = readdirSync(path.join(REPO, dir)).sort();
    assert.deepEqual(there, files.filter((f) => path.dirname(f.file) === dir).map((f) => path.basename(f.file)).sort(), 'nothing left over from a language taken out');
  }
  assert.deepEqual(files.filter((f) => f.stale).map((f) => f.file), []);
});

test('the renderer\'s image holds every module the renderer reads', () => {
  const copied = [...read('deploy/renderer/Dockerfile').matchAll(/^COPY (.*) \.\/$/gm)].flatMap((m) => m[1].split(/\s+/));
  const need = new Set<string>();
  const visit = (f: string): void => {
    if (need.has(f)) return;
    need.add(f);
    if (f === 'typeset.page.js') return;
    for (const m of read('deploy/renderer/' + f).matchAll(/(?:from |new URL\()'\.\/([\w.-]+)'/g)) visit(m[1]);
  };
  visit('server.mjs');
  assert.ok(need.has('typeset.mjs') && need.has('typeset.page.js'));
  assert.match(read('deploy/renderer/Dockerfile'), /^COPY hyphenation \.\/hyphenation\/$/m);
  for (const f of need) assert.ok(copied.includes(f), `${f} is not copied into the image`);
});

test('the engine\'s DOM side type-checks (it has the browser\'s types, so a project of its own)', () => {
  execFileSync(process.execPath, [path.join(REPO, 'node_modules/typescript/bin/tsc'), '-p', path.join(REPO, 'src/typeset/dom')], { stdio: 'pipe' });
});

test('the script is self-contained: it asks for nothing but the page, and every pattern file its licence', () => {
  const js = readFileSync(PAGE_PATH as string, 'utf8');
  assert.ok(!/\b(?:require\(|import\s*\(|import\s+[\w{*]|fetch\(|XMLHttpRequest|WebSocket|eval\()/.test(js.replace(/\/\*[\s\S]*?\*\//g, '')), 'no loading and no network');
  assert.ok(!js.includes(REPO), 'no path of the machine that made it');
  for (const l of LANGS as Array<{ tex: string }>) {
    const d = JSON.parse(read(`deploy/renderer/hyphenation/${l.tex}.json`)) as Record<string, string>;
    assert.match(d.copyright, /\d{4}/, l.tex);
    assert.match(d.licence, /LPPL|MIT|MPL|Permission is|Copying and distribution|may be (?:freely distributed|used)|BSD/, l.tex);
  }
  assert.match(read('deploy/renderer/hyphenation/en-us.json'), /Gerard D\.C\. Kuiken/);
  const ctx = vm.createContext({}); // it runs once in a world of its own, and leaves one name
  vm.runInContext(js, ctx);
  assert.equal(vm.runInContext('Object.keys(beukTypeset).includes("typeset")', ctx), true);
});

test('a pattern file without a licence or with no patterns is refused', () => {
  const tex = read('vendor/hyphenation/hyph-en-gb.tex');
  const take = (t: string) => patternData({ tex: 'en-gb', tags: [] }, t);
  assert.ok(take(tex).patterns.length > 1000);
  assert.throws(() => take(tex.replace(/^% licence:.*$/m, '%')), /states no licence/);
  assert.throws(() => take(tex.replace(/^% licence:\n(?:%  .*\n)+/m, '% licence:\n%     - text: [None]\n')), /not licensed for this use/);
  assert.throws(() => take(tex.replace(/^% licence:\n(?:%  .*\n)+/m, '% licence:\n%     name: GPL\n%     version: 2\n')), /not licensed for this use/);
  assert.throws(() => take(tex.replace(/\\patterns\{[^}]*\}/, '\\patterns{}')), /holds no patterns/);
});
