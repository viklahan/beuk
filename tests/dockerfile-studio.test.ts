import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

/* Final review C1: the image's studio stage (Dockerfile, "FROM node:24-slim AS studio") runs `npm run build` in
   studio/, and that build reads files outside studio/. Every one of them must be COPYed into the stage, or the
   image doesn't build (a clean docker build failed on vite.config.ts's beuk-zen-media, ENOENT; and tsc on
   test/cloud-server.ts, which imports server code the stage doesn't have). No Docker here: the Dockerfile is read. */

const root = path.resolve(import.meta.dirname, '..');
const read = (f: string) => readFileSync(path.join(root, f), 'utf8');

/** Every path outside studio/ that `cd studio && npm run build` reads (repo-relative, '/'-separated):
 *  - scripts/extract-studio.mjs: client/index.html, client/assets/vendor/lucide.min.js, src/book/studio/closure.ts;
 *  - scripts/extract-closure.mjs: client/index.html, src/book/epub/closure.ts, src/book/studio/closure.ts;
 *  - vite.config.ts: the @book alias (src/book), beuk-zen-media (client/assets/zen/*.webp, client/assets/sound/*.mp3);
 *  - studio/src: imports outside studio/ through @book (src/book), and the Workshop by relative paths into
 *    src/generators (which itself reads src/book). The last test finds every such import, so a new one can't slip
 *    by (2026-12-02: #131's deploy failed in the image's tsc, "Cannot find module '../../../src/generators/types.js'",
 *    while CI and the Legion, which build from the whole repo, were green). */
const STUDIO_BUILD_READS = [
  'studio',
  'client/index.html',
  'client/assets/vendor/lucide.min.js',
  'client/assets/zen',
  'client/assets/sound',
  'src/book',
  'src/generators',
  'src/import',
  'src/typeset',
];

/** The studio stage's COPY sources (build-context paths), from its FROM line to the next FROM. */
function studioStageCopies(dockerfile: string): string[] {
  const lines = dockerfile.split('\n');
  const start = lines.findIndex((l) => /^FROM \S+ AS studio\s*$/.test(l));
  assert.ok(start !== -1, 'the Dockerfile has a studio stage');
  const out: string[] = [];
  for (const l of lines.slice(start + 1)) {
    if (/^FROM /.test(l)) break;
    const m = /^COPY (?!--from)(.+)$/.exec(l.trim());
    if (!m) continue;
    const parts = m[1].trim().split(/\s+/);
    out.push(...parts.slice(0, -1).map((p) => p.replace(/^\.\//, '').replace(/\/$/, '')));
  }
  return out;
}

const covered = (copies: string[], p: string) => copies.some((c) => p === c || p.startsWith(c + '/'));

test("the Dockerfile's studio stage copies every path the studio build reads", () => {
  const copies = studioStageCopies(read('Dockerfile'));
  const missing = STUDIO_BUILD_READS.filter((p) => !covered(copies, p));
  assert.deepEqual(missing, [], `missing from the studio stage's COPY lines: ${missing.join(', ')}`);
  // and nothing it needs is dropped by .dockerignore (tests/ is, which is why the build doesn't typecheck test/)
  const ignore = read('.dockerignore').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#') && !l.startsWith('!'));
  for (const p of STUDIO_BUILD_READS) {
    for (const i of ignore) assert.ok(!(p === i || p.startsWith(i + '/')), `${p} is excluded by .dockerignore (${i})`);
  }
});

test('the list is whole: every literal repo path the build scripts and vite.config.ts read is on it', () => {
  const found = new Set<string>();
  // path.join(REPO, 'a', 'b', …) in the extract scripts
  for (const f of ['studio/scripts/extract-studio.mjs', 'studio/scripts/extract-closure.mjs']) {
    for (const m of read(f).matchAll(/path\.join\(REPO,\s*((?:'[^']+'\s*,?\s*)+)\)/g)) {
      found.add([...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]).join('/'));
    }
  }
  // here('../…') in vite.config.ts, and the Zen media it copies from ../client/assets/
  const vite = read('studio/vite.config.ts');
  // (client/next is the build's output, outDir, written not read)
  for (const m of vite.matchAll(/here\('\.\.\/([^']+)'\)/g)) if (m[1] !== 'client/next') found.add(m[1]);
  assert.match(vite, /outDir: here\('\.\.\/client\/next'\)/);
  assert.ok(vite.includes("copyFileSync(here('../client/assets/' + f), to)"), 'beuk-zen-media copies from client/assets/');
  const zen = /export const ZEN_MEDIA = \[([^\]]+)\]/.exec(vite);
  assert.ok(zen, 'ZEN_MEDIA');
  for (const m of zen[1].matchAll(/'([^']+)'/g)) found.add('client/assets/' + m[1]);
  // studio/src leaves studio/ only through @book
  assert.match(vite, /\{ find: '@book', replacement: here\('\.\.\/src\/book'\) \}/);
  assert.ok(found.size > 5, [...found].join(', '));
  const notListed = [...found].filter((p) => !covered(STUDIO_BUILD_READS, p));
  assert.deepEqual(notListed, [], `read by the build but not on STUDIO_BUILD_READS: ${notListed.join(', ')}`);
});

test('every relative import that leaves studio/ (from studio/src, and on from what it reaches) is on the list', () => {
  const walk = (dir: string): string[] =>
    readdirSync(path.join(root, dir)).flatMap((n) => {
      const rel = dir + '/' + n;
      return statSync(path.join(root, rel)).isDirectory() ? walk(rel) : /\.(ts|tsx|mts|js|mjs)$/.test(n) ? [rel] : [];
    });
  const IMPORT = /(?:from\s+|import\s*\(\s*)'(\.{1,2}\/[^']+)'/g;
  // the file an import names, as tsc resolves it ('./x.js' → x.ts / x.tsx / x.js; JSON as is)
  const resolve = (p: string): string | undefined => {
    const stem = p.replace(/\.(js|mjs)$/, '');
    for (const c of [p, stem + '.ts', stem + '.tsx', stem + '.mts', stem + '/index.ts']) {
      try { if (statSync(path.join(root, c)).isFile()) return c; } catch { /* next */ }
    }
    return undefined;
  };
  // the import graph, file by file from studio/src (as tsc follows it), recording each outside file's folder
  const reached = new Set<string>();
  const seen = new Set<string>();
  const queue = walk('studio/src');
  while (queue.length) {
    const f = queue.shift()!;
    if (seen.has(f)) continue;
    seen.add(f);
    if (!/\.(ts|tsx|mts|js|mjs)$/.test(f)) continue;
    for (const m of read(f).matchAll(IMPORT)) {
      const named = path.posix.normalize(path.posix.join(path.posix.dirname(f), m[1]));
      const target = resolve(named);
      if (named.startsWith('studio/')) {
        // inside studio/: followed when it exists; studio/src/generated/ is written by the build itself
        // (extract-studio), so on a fresh checkout (CI's server job) it isn't there yet, and the stage has studio/ whole
        if (target) queue.push(target);
        continue;
      }
      assert.ok(target, `${f} imports ${m[1]} (outside studio/), which resolves to no file`);
      reached.add(target.split('/').slice(0, 2).join('/'));
      queue.push(target);
    }
  }
  assert.ok(reached.has('src/generators'), [...reached].join(', '));
  const notListed = [...reached].filter((p) => !covered(STUDIO_BUILD_READS, p));
  assert.deepEqual(notListed, [], `imported by the studio build but not on STUDIO_BUILD_READS (nor COPYed): ${notListed.join(', ')}`);
});

test('the studio is built knowing its commit: install.sh -> compose build args -> the studio stage -> VITE_BEUK_BUILD', () => {
  const install = read('deploy/install.sh');
  assert.match(install, /set_env GIT_SHA "\$\{SHA\}"/);
  assert.match(install, /set_env GIT_DATE "\$\(git -C "\$\{REPO_ROOT\}" log -1 --format=%cs\)"/);
  // both set before the image is built
  assert.ok(install.indexOf('set_env GIT_DATE') < install.indexOf('build app'), 'GIT_DATE is set before `compose build app`');
  const compose = read('docker-compose.yml');
  assert.match(compose, /  app:\n    build:\n      context: \.\n[^]*?      args:\n        GIT_SHA: \$\{GIT_SHA:-\}\n        GIT_DATE: \$\{GIT_DATE:-\}\n/);
  const docker = read('Dockerfile');
  const stage = docker.slice(docker.indexOf('AS studio'), docker.indexOf('FROM', docker.indexOf('AS studio')));
  assert.match(stage, /\nARG GIT_SHA=\nARG GIT_DATE=\nRUN cd studio && VITE_BEUK_BUILD="\$GIT_SHA" VITE_BEUK_BUILD_DATE="\$GIT_DATE" npm run build\n/);
  assert.match(read('studio/src/book/buildLabel.ts'), /import\.meta\.env\.VITE_BEUK_BUILD\b[^]*import\.meta\.env\.VITE_BEUK_BUILD_DATE\b/);
});

test("the image's build typechecks the app only (tsconfig.build.json); npm run typecheck still covers the tests", () => {
  const pkg = JSON.parse(read('studio/package.json')) as { scripts: Record<string, string> };
  assert.equal(pkg.scripts.build, 'node scripts/extract-studio.mjs && tsc --noEmit -p tsconfig.build.json && vite build');
  assert.equal(pkg.scripts.typecheck, 'node scripts/extract-studio.mjs && tsc --noEmit -p tsconfig.json');
  const build = JSON.parse(read('studio/tsconfig.build.json')) as { extends: string; include: string[] };
  assert.equal(build.extends, './tsconfig.json');
  assert.deepEqual(build.include, ['src', 'vite.config.ts']);
  const full = JSON.parse(read('studio/tsconfig.json')) as { include: string[] };
  assert.ok(full.include.includes('test'));
});
