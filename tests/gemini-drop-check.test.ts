import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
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
  'client/index.html': page('function normalizeSection(s) { return s; }'),
  // as on main: the list's name appears first in a comment, and another list (the roots) comes before it
  'src/book/epub/closure.ts': "/* EPUB_CLOSURE names every declaration the build reaches. */\nexport const EPUB_ROOTS: readonly string[] = ['epubFiles'];\nexport const EPUB_CLOSURE: readonly string[] = [\n  'epubFiles', 'normalizeSection',\n];\n",
  'src/book/wrap/closure.ts': "export const WRAP_CLOSURE: readonly string[] = [\n  'normalizeSection',\n];\n",
  '.gitignore': 'node_modules\n',
};

function fixture(): { repo: string; drop: string; base: string; main: string } {
  const repo = mkdtempSync(path.join(tmpdir(), 'drop-repo-'));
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
    'client/index.html': page('function normalizeSection(s) { return normalizeFixed(s); }', 'function landedHelper(x) { return x; }', 'function normalizeFixed(x) { return x; }'),
    'src/book/epub/closure.ts': "/* EPUB_CLOSURE names every declaration the build reaches. */\nexport const EPUB_ROOTS: readonly string[] = ['epubFiles'];\nexport const EPUB_CLOSURE: readonly string[] = [\n  'epubFiles', 'normalizeSection', 'normalizeFixed',\n];\n",
    'src/book/wrap/closure.ts': "export const WRAP_CLOSURE: readonly string[] = [\n  'normalizeSection', 'normalizeFixed',\n];\n",
  });
  git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'main moves on');
  const main = git(repo, 'rev-parse', 'HEAD');

  const drop = mkdtempSync(path.join(tmpdir(), 'drop-dir-'));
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
  assert.deepEqual(r.deps, [{ file: 'package.json', name: 'left-pad', from: null, to: '1.3.0' }]);
});

test('gemini drop check: the server closures, walked as the server walks them: what they reach and do not name', async () => {
  const f = fixture();
  const r = await checkDrop({ repo: f.repo, drop: f.drop, main: 'main' });
  assert.equal(r.closure.ran, true, r.closure.reason);
  assert.deepEqual(r.closure.epub, { missing: ['normalizeTracks'], namedOnMain: ['normalizeFixed'] }, 'reached from normalizeSection; the studio list naming it does not count');
  assert.deepEqual(r.closure.wrap, { missing: ['normalizeTracks'], namedOnMain: ['normalizeFixed'] });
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
  assert.match(md, /normalizeTracks/);
});
