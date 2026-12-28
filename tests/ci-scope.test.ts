import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
// @ts-expect-error a plain script with no types of its own
import * as scope from '../tools/ci/scope.mjs';

/* tools/ci/scope.mjs decides which CI jobs a pull request skips. A file wrongly called a page would let a broken studio
   through unseen, so its lists are held here to what the skipped jobs really read. */

const { ACCOUNT_GROUPS, E2E_GROUPS, classOf, scopeOf } = scope as {
  ACCOUNT_GROUPS: string[];
  E2E_GROUPS: string[];
  classOf: (f: string) => 'page' | 'account' | 'full';
  scopeOf: (f: string[]) => { studio: boolean; groups: string[]; why: string };
};
const root = path.resolve(import.meta.dirname, '..');
const read = (p: string) => readFileSync(path.join(root, p), 'utf8');

test('ci scope: pages skip the studio jobs, the account page runs its own e2e group, anything else runs everything', () => {
  assert.deepEqual([scopeOf(['client/site/index.html', 'src/routes/invite.ts', 'CHANGELOG.md'])].map((s) => [s.studio, s.groups]), [[false, []]]);
  assert.deepEqual([scopeOf(['client/site/index.html', 'src/account/page.ts'])].map((s) => [s.studio, s.groups]), [[false, ACCOUNT_GROUPS]]);
  for (const f of ['studio/src/App.tsx', 'client/index.html', 'src/app.ts', 'src/book/read.ts', 'src/i18n/strings/sync.json', 'package.json', '.github/workflows/ci.yml', 'tools/ci/scope.mjs', 'tests/helpers.ts', 'docs/strings-pending-signoff.md', 'a/new/file.ts']) {
    const s = scopeOf(['client/site/index.html', f]);
    assert.deepEqual([s.studio, s.groups], [true, E2E_GROUPS], f);
    assert.ok(s.why.includes(f), `the reason names ${f}`);
  }
  assert.equal(scopeOf([]).studio, true, 'no files found is a full run, never a skip');
});

function files(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(path.join(root, dir))) {
    if (['node_modules', 'generated', '.venv', 'dist'].includes(n)) continue;
    const rel = `${dir}/${n}`;
    if (statSync(path.join(root, rel)).isDirectory()) files(rel, out);
    else if (/\.(ts|tsx|mjs|js)$/.test(n)) out.push(rel);
  }
  return out;
}

test('ci scope: nothing the skipped jobs import or read by path is called a page', () => {
  const wrong: string[] = [];
  let seen = 0;
  for (const f of [...files('studio'), ...files('tools/page-selfchecks')]) {
    const src = read(f);
    const paths = [
      // '../../src/x.js', as an import or a path
      ...[...src.matchAll(/['"`]((?:\.\.\/)+[\w./-]+)['"`]/g)].map((m) => path.posix.normalize(path.posix.join(path.posix.dirname(f), m[1]!))),
      // path.join(ROOT, 'client', 'x') and path.join(dir, '..', '..', 'client', 'x'): the named part
      ...[...src.matchAll(/path\.(?:join|resolve)\(([^()]*)\)/g)].map((m) => [...m[1]!.matchAll(/'([^']+)'/g)].map((x) => x[1]!).filter((x) => x !== '..').join('/')),
    ];
    for (const p of paths) {
      if (!/^(src|client|content|docs|tests|tools)\//.test(p)) continue;
      seen++;
      if (classOf(p.replace(/\.js$/, '.ts')) !== 'full' || classOf(p) !== 'full') wrong.push(`${f} reads ${p}`);
    }
  }
  assert.ok(seen > 100, `${seen} paths found`);
  assert.deepEqual(wrong, [], 'take these out of the page lists in tools/ci/scope.mjs');
});

test('ci scope: the e2e list is every group book.mjs runs, and only the account groups open an app page', () => {
  const book = read('studio/e2e/book.mjs');
  const main = book.slice(book.lastIndexOf("if (run('bundle'))"));
  assert.deepEqual([...new Set([...main.matchAll(/if \(run\('(\w+)'\)\)/g)].map((m) => m[1]!))].sort(), [...E2E_GROUPS].sort());
  for (const g of ACCOUNT_GROUPS) assert.ok(E2E_GROUPS.includes(g));
  // Every page of the app a group opens on the server's own origin.
  const opened = new Set([...book.matchAll(/\.goto\([^)]*origin \+ '(\/[a-z-]+)/g)].map((m) => m[1]!));
  assert.ok(opened.has('/account'));
  const pages = [...opened].filter((p) => /^\/(help|school|blog|byok|aris|grade|old-fonts|reset|privacy|terms|changelog|roadmap|status|bodega|homeport)$/.test(p));
  assert.deepEqual(pages, [], 'e2e now opens a public page: give it a group in tools/ci/scope.mjs');
});
