import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { checkDrop, renderReport } from '../tools/gemini-drop/check.mjs';

/* tools/gemini-drop/check.mjs — the first pass over a drop from Gemini (AI Studio): it finds the main commit
   the drop started from and sorts what changed, so the integration starts from facts. This builds a tiny repo
   whose history has an older commit, the drop's base and a main that moved on, and a drop seeded with every
   fault the two real drops (2026-12-09, 2026-12-10) carried. */

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } }).trim();

function put(root: string, files: Record<string, string>): void {
  for (const [rel, body] of Object.entries(files)) {
    const p = path.join(root, rel);
    mkdirSync(path.dirname(p), { recursive: true });
    writeFileSync(p, body);
  }
}

const temps: string[] = [];
const tempDir = (prefix: string): string => { const d = mkdtempSync(path.join(tmpdir(), prefix)); temps.push(d); return d; };
after(() => { for (const d of temps) rmSync(d, { recursive: true, force: true }); });

const strings = (en: Record<string, string>, fr: Record<string, string>): string =>
  JSON.stringify({ feature: 'f', strings: { en, fr } }, null, 2) + '\n';

/* The studio page: the server finds its code as the inline script that declares epubFiles. */
const page = (...fns: string[]): string => `<script>\nfunction epubFiles() { return 1; }\n${fns.join('\n')}\n</script>\n`;

const BASE: Record<string, string> = {
  'src/auth.ts': 'export const cookie = "SameSite=Lax";\n',
  'src/book/read.ts': 'export const read = 1;\n',
  'studio/src/a.ts': 'export const a = 1;\n',
  'studio/test/a.test.ts': 'import { expect, it } from "vitest";\nit("a", () => { expect(1).toBe(1); });\n',
  'src/i18n/strings/f.json': strings({ 'f.k1': 'One' }, { 'f.k1': 'Un' }),
  'package.json': JSON.stringify({ name: 'x', dependencies: { express: '^4' } }, null, 2) + '\n',
  'client/index.html': page('function normalizeSection(s) { return s; }', 'function retired(x) { return x; }'),
  // as on main: the list's name appears first in a comment, and another list (the roots) comes before it
  'src/book/epub/closure.ts': "/* EPUB_CLOSURE names every declaration the build reaches. */\nexport const EPUB_ROOTS: readonly string[] = ['epubFiles'];\nexport const EPUB_CLOSURE: readonly string[] = [\n  'epubFiles', 'normalizeSection', 'retired',\n];\n",
  'src/book/wrap/closure.ts': "export const WRAP_CLOSURE: readonly string[] = [\n  'normalizeSection',\n];\n",
  '.gitignore': 'node_modules\n',
};

function fixture(): { repo: string; drop: string; base: string; main: string } {
  const repo = tempDir('drop-repo-');
  git(repo, 'init', '-q', '-b', 'main');
  put(repo, { ...BASE, 'studio/src/a.ts': 'export const a = 0; // older\n' });
  git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'older');
  put(repo, BASE);
  git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'base');
  const base = git(repo, 'rev-parse', 'HEAD');
  // main moves on: a.ts improves, a feature lands that the drop also carries (an older copy of it)
  put(repo, {
    'studio/src/a.ts': 'export const a = 2; // main fixed this\n',
    'studio/src/landed.ts': 'export const landed = "fixed on main";\n',
    'src/i18n/strings/f.json': strings({ 'f.k1': 'One', 'f.k3': 'Three' }, { 'f.k1': 'Un', 'f.k3': 'Trois' }),
    // main's later work: normalizeSection now calls normalizeFixed, and main's lists name it
    'client/index.html': page('function normalizeSection(s) { return normalizeFixed(s); }', 'function landedHelper(x) { return x; }', 'function normalizeFixed(x) { return x; }', 'function retired(x) { return x; }'),
    'src/book/epub/closure.ts': "/* EPUB_CLOSURE names every declaration the build reaches. */\nexport const EPUB_ROOTS: readonly string[] = ['epubFiles'];\nexport const EPUB_CLOSURE: readonly string[] = [\n  'epubFiles', 'normalizeSection', 'normalizeFixed', 'retired',\n];\n",
    // main's wrap list in double quotes: a list is read whichever quotes it uses
    'src/book/wrap/closure.ts': 'export const WRAP_CLOSURE: readonly string[] = [\n  "normalizeSection", "normalizeFixed",\n];\n',
  });
  git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'main moves on');
  const main = git(repo, 'rev-parse', 'HEAD');

  const drop = tempDir('drop-dir-');
  put(drop, {
    ...BASE,
    'src/auth.ts': 'export const cookie = "SameSite=None; Partitioned";\nexport const secure = { secure: false };\n',
    'studio/src/landed.ts': 'export const landed = "the drop\'s older copy";\n',
    'studio/src/feature.ts': 'export const TRK = /\\{trk:(open|wide)\\|([^{}]+)\\}/g;\n',
    'studio/test/feature.test.tsx': '',
    'src/i18n/strings/f.json': strings({ 'f.k1': 'One', 'f.k2': 'Two', 'f.k3': 'Three' }, { 'f.k1': 'Une', 'f.k2': 'Deux', 'f.k3': 'Trois' }),
    'package.json': JSON.stringify({ name: 'x', dependencies: { express: '^4', 'left-pad': '1.3.0' } }, null, 2) + '\n',
    // the drop's normalizeSection now calls its new normalizeTracks: the server's EPUB and cover builds reach it,
    // and the drop's lists do not name it (drop 1's normalizeSceneCards). landedHelper is reached by nothing.
    // normalizeFixed is main's later work the drop carries; the drop's stale lists miss it, main's name it.
    'client/index.html': page('function normalizeSection(s) { return normalizeTracks(normalizeFixed(s)); }', 'function landedHelper(x) { return x; }', 'function normalizeFixed(x) { return x; }', 'function normalizeTracks(t) { return t; }'),
    // the drop deleted `retired` from the page while its EPUB list still names it: the server throws at load.
    // That list mentions normalizeTracks in a comment only: a comment names nothing.
    'src/book/epub/closure.ts': "/* EPUB_CLOSURE names every declaration the build reaches. */\nexport const EPUB_ROOTS: readonly string[] = ['epubFiles'];\nexport const EPUB_CLOSURE: readonly string[] = [\n  'epubFiles', 'normalizeSection', 'retired',\n  // 'normalizeTracks' comes in a later drop\n];\n",
    // the studio's own list names it, which is not enough: the server's lists are what the server lifts
    'studio/scripts/extract-closure.mjs': "export const NAMES = ['normalizeSection', 'normalizeTracks'];\n",
    'metadata.json': '{"name":"ai studio"}\n',
    '.aistudio/state.json': '{}\n',
    'node_modules/junk/index.js': 'never read\n',
  });
  return { repo, drop, base, main };
}

test('gemini drop check: finds the base the drop started from, not main and not an older commit', async () => {
  const f = fixture();
  const r = await checkDrop({ repo: f.repo, drop: f.drop, main: 'main' });
  assert.equal(r.base, f.base);
  assert.equal(r.main, f.main);
});

test('gemini drop check: sorts every change: off-limits, AI Studio files, stale copies, already on main, clean new work', async () => {
  const f = fixture();
  const r = await checkDrop({ repo: f.repo, drop: f.drop, main: 'main' });
  const cls = Object.fromEntries(r.files.map((x: { path: string; cls: string }) => [x.path, x.cls]));
  assert.equal(cls['src/auth.ts'], 'off-limits');
  assert.equal(cls['metadata.json'], 'ai-studio');
  assert.equal(cls['.aistudio/state.json'], 'ai-studio');
  assert.equal(cls['studio/src/landed.ts'], 'main-newer', 'main has its own version of a file the drop also carries');
  assert.equal(cls['studio/src/feature.ts'], 'new');
  assert.equal(cls['studio/src/a.ts'], undefined, 'the drop kept the base version: not a change the drop made');
  assert.ok(!r.files.some((x: { path: string }) => x.path.startsWith('node_modules/')), 'node_modules is never read');
});

test('gemini drop check: flags empty tests, changed translations, new dependencies', async () => {
  const f = fixture();
  const r = await checkDrop({ repo: f.repo, drop: f.drop, main: 'main' });
  assert.deepEqual(r.emptyTests, ['studio/test/feature.test.tsx']);
  assert.deepEqual(r.strings.changed, [{ file: 'src/i18n/strings/f.json', lang: 'fr', key: 'f.k1', from: 'Un', to: 'Une' }]);
  assert.equal(r.strings.added, 4, 'f.k2 and f.k3 in en and fr, against the base');
  assert.equal(r.strings.newToMain, 2, 'only f.k2 is missing from main (f.k3 landed there already)');
  assert.deepEqual(r.deps, [{ file: 'package.json', section: 'dependencies', name: 'left-pad', from: null, to: '1.3.0' }]);
});

test('gemini drop check: the server closures, walked as the server walks them: what they reach and do not name', async () => {
  const f = fixture();
  const r = await checkDrop({ repo: f.repo, drop: f.drop, main: 'main' });
  assert.equal(r.closure.ran, true, r.closure.reason);
  assert.deepEqual(r.closure.epub, { missing: ['normalizeTracks'], namedOnMain: ['normalizeFixed'], absent: ['retired'] }, 'reached from normalizeSection; the studio list and a comment naming it do not count');
  assert.deepEqual(r.closure.wrap, { missing: ['normalizeTracks'], namedOnMain: ['normalizeFixed'], absent: [] });
});

test('gemini drop check: leads: new stored-text syntax, weakened cookies', async () => {
  const f = fixture();
  const r = await checkDrop({ repo: f.repo, drop: f.drop, main: 'main' });
  assert.deepEqual(r.leads.syntax.map((x: { token: string }) => x.token), ['trk']);
  assert.ok(r.leads.security.some((x: { path: string; text: string }) => x.path === 'src/auth.ts' && /SameSite=None/.test(x.text)));
  assert.ok(r.leads.security.some((x: { path: string; text: string }) => x.path === 'src/auth.ts' && /secure: false/.test(x.text)));
});

test('gemini drop check: the report says what each finding is, observed or a lead', async () => {
  const f = fixture();
  const md = renderReport(await checkDrop({ repo: f.repo, drop: f.drop, main: 'main' }));
  assert.match(md, /^# Gemini drop check/m);
  assert.match(md, /OBSERVED/);
  assert.match(md, /LEAD/);
  assert.match(md, /src\/auth\.ts/);
  assert.match(md, /studio\/test\/feature\.test\.tsx/);
  assert.match(md, /left-pad/);
  assert.match(md, /OBSERVED: the server's EPUB build reaches 1 function/);
  assert.match(md, /OBSERVED: the server's EPUB build list names 1 function\(s\) the drop's page no longer declares[^\n]*\n- retired/);
  assert.match(md, /normalizeTracks/);
});

/* Fixture B: the faults the 2026-12-10 review of this tool found. Main's later commit (c1) touches only files
   the drop also changed, so the drop differs from c0 and from c1 by the same number of files: the true base
   (c0) must win the tie. The drop also carries a translation fix from main, a non-ASCII path, a file deleted
   on both sides, an executable kept as is, its own .gitattributes (git-lfs) and .gitignore, a junction
   pointing outside it, unreadable JSON and a dependency moved into production. */
function fixtureB(): { repo: string; drop: string; c0: string; c1: string } {
  const repo = tempDir('drop-repo-b-');
  git(repo, 'init', '-q', '-b', 'main');
  const pkg = (deps: Record<string, string>, dev: Record<string, string>): string => JSON.stringify({ name: 'x', dependencies: deps, devDependencies: dev }, null, 2) + '\n';
  put(repo, {
    'z.ts': 'z0\n',
    'src/i18n/strings/f.json': strings({ 'f.k1': 'One' }, { 'f.k1': 'Un' }),
    'src/i18n/strings/g.json': strings({ 'g.k': 'G' }, { 'g.k': 'Gé' }),
    'docs/café.md': 'a\n',
    'old.ts': 'o\n',
    'keep.ts': 'k\n',
    'run.sh': 'echo hi\n',
    'package.json': pkg({ express: '4' }, { pglite: '1', lodash: '4' }),
    'studio/package.json': pkg({ react: '19' }, {}),
  });
  // executable in the index and on disk alike: where git tracks modes (Linux), a later `add -A` would otherwise
  // record main changing run.sh back to 644, a real change after c0 that would rightly cost c0 the base
  chmodSync(path.join(repo, 'run.sh'), 0o755);
  git(repo, 'add', '-A');
  git(repo, 'update-index', '--chmod=+x', 'run.sh');
  git(repo, 'commit', '-q', '-m', 'c0');
  const c0 = git(repo, 'rev-parse', 'HEAD');
  put(repo, {
    'z.ts': 'z1\n',
    'src/i18n/strings/f.json': strings({ 'f.k1': 'One', 'f.k9': 'Nine' }, { 'f.k1': 'Une', 'f.k9': 'Neuf' }),
    'docs/café.md': 'b\n',
  });
  git(repo, 'rm', '-q', 'old.ts');
  git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'c1');
  const c1 = git(repo, 'rev-parse', 'HEAD');

  const outside = tempDir('drop-outside-');
  put(outside, { 'secret.txt': 'not the drop\'s\n' });
  const drop = tempDir('drop-dir-b-');
  put(drop, {
    'z.ts': 'z0\n',
    // f.k1's fix came from main (Un → Une on c1): not the drop's change. f.k2 is the drop's own.
    'src/i18n/strings/f.json': strings({ 'f.k1': 'One', 'f.k2': 'Two' }, { 'f.k1': 'Une', 'f.k2': 'Deux' }),
    'src/i18n/strings/g.json': '{ "strings": { "en": ',
    'docs/café.md': 'c\n',
    'keep.ts': 'k\n',
    'run.sh': 'echo hi\n',
    'package.json': pkg({ express: '4', pglite: '1' }, {}),
    'studio/package.json': '{ oops',
    '.gitattributes': '* filter=lfs diff=lfs merge=lfs -text\n',
    '.gitignore': 'keep.ts\n',
    'studio/test/stub.test.tsx': "import { describe, it, expect } from 'vitest';\n",
    'tests/helpers.ts': 'export const helper = 1;\n',
  });
  symlinkSync(outside, path.join(drop, 'linked'), 'junction');
  return { repo, drop, c0, c1 };
}

test('gemini drop check (B): a tie goes to the oldest commit, the true base, and the report says it was a tie', async () => {
  const f = fixtureB();
  const r = await checkDrop({ repo: f.repo, drop: f.drop, main: 'main' });
  assert.equal(r.base, f.c0);
  assert.equal(r.baseFit.tied, 1, 'c1 scored the same');
  const md = renderReport(r);
  assert.match(md, /tied with 1 other commit/);
});

test('gemini drop check (B): classification survives non-ASCII paths, deletions on both sides, modes, ignores, junctions', async () => {
  const f = fixtureB();
  const r = await checkDrop({ repo: f.repo, drop: f.drop, main: 'main' });
  const cls = Object.fromEntries(r.files.map((x: { path: string; cls: string }) => [x.path, x.cls]));
  assert.equal(cls['docs/café.md'], 'main-newer', 'main changed it after the base; the path is read unquoted');
  assert.equal(cls['old.ts'], 'on-main', 'deleted in the drop and on main alike');
  assert.equal(cls['run.sh'], undefined, 'same content; the executable bit is not a change the drop made');
  assert.equal(cls['keep.ts'], undefined, "the drop's own .gitignore does not hide its files");
  assert.ok(!r.files.some((x: { path: string }) => x.path.startsWith('linked/')), 'a junction inside the drop is not followed');
  assert.equal(cls['z.ts'], undefined, 'the drop kept the base version; main changed it later, which is not the drop\'s change');
});

test("gemini drop check (B): the drop's .gitattributes runs no filter and writes nothing to the repository's config", async () => {
  const f = fixtureB();
  const before = readFileSync(path.join(f.repo, '.git', 'config'), 'utf8');
  const r = await checkDrop({ repo: f.repo, drop: f.drop, main: 'main' });
  assert.equal(readFileSync(path.join(f.repo, '.git', 'config'), 'utf8'), before);
  const cls = Object.fromEntries(r.files.map((x: { path: string; cls: string }) => [x.path, x.cls]));
  assert.equal(cls['run.sh'], undefined, 'hashed as it is, not as an LFS pointer');
});

test('gemini drop check (B): strings and dependencies: what main already has is not the drop\'s; what cannot be read is said', async () => {
  const f = fixtureB();
  const r = await checkDrop({ repo: f.repo, drop: f.drop, main: 'main' });
  assert.deepEqual(r.strings.changed, [], "f.k1's Une is main's fix, carried");
  assert.deepEqual(r.strings.removed, [], 'f.k9 came after the base');
  assert.equal(r.strings.newToMain, 2);
  assert.deepEqual(r.unreadable.map((u: { file: string }) => u.file).sort(), ['src/i18n/strings/g.json', 'studio/package.json']);
  assert.deepEqual(r.deps, [
    { file: 'package.json', section: 'dependencies', name: 'pglite', from: null, to: '1' },
    { file: 'package.json', section: 'devDependencies', name: 'lodash', from: '4', to: null },
    { file: 'package.json', section: 'devDependencies', name: 'pglite', from: '1', to: null },
  ]);
  const md = renderReport(r);
  assert.match(md, /NOT READ: studio\/package\.json/);
  assert.match(md, /pglite \(new\) → 1/);
  assert.match(md, /lodash 4 → \(removed\)/);
});

test('gemini drop check (B): a test file is one named *.test.* or *.spec.*, and an import line is not a test', async () => {
  const f = fixtureB();
  const r = await checkDrop({ repo: f.repo, drop: f.drop, main: 'main' });
  assert.deepEqual(r.emptyTests, ['studio/test/stub.test.tsx']);
});

/* 2026-12-11: a drop that carried a whole second copy of the repository in a subfolder brought package.json files
   the base never had. depSections answered {} for a missing manifest, with no sections in it, and the check
   stopped on Object.keys(undefined) before writing any report. */
test('gemini drop check: a package.json new in the drop is read as new dependencies, not a crash', async () => {
  const repo = tempDir('drop-repo-c-');
  git(repo, 'init', '-q', '-b', 'main');
  put(repo, { 'a.ts': 'a\n', 'package.json': JSON.stringify({ name: 'x', dependencies: { express: '4' } }, null, 2) + '\n' });
  git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'c0');
  const drop = tempDir('drop-dir-c-');
  put(drop, {
    'a.ts': 'a\n',
    'package.json': JSON.stringify({ name: 'x', dependencies: { express: '4' } }, null, 2) + '\n',
    'nested/package.json': JSON.stringify({ name: 'y', dependencies: { react: '19' }, devDependencies: { vitest: '3' } }, null, 2) + '\n',
  });
  const r = await checkDrop({ repo, drop, main: 'main' });
  assert.deepEqual(r.deps, [
    { file: 'nested/package.json', section: 'dependencies', name: 'react', from: null, to: '19' },
    { file: 'nested/package.json', section: 'devDependencies', name: 'vitest', from: null, to: '3' },
  ]);
  assert.deepEqual(r.unreadable, []);
});
