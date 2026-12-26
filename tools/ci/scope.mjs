/* What CI runs for a pull request or a merge (V, 2026-12-26: "Such a small change should not trigger the whole run").

   The studio suite, its typecheck, the page self-checks and the browser e2e jobs are most of a run, and none of them
   opens Beuk's public pages. So a change that touches only files known to be out of their reach skips them:

     page     the public pages, their words, their content, docs, and the server suite's own tests: no studio job
     account  the account page and the chrome it is drawn in: the one e2e group that opens /account
     full     everything else, and every file nobody has classified: every job

   The widest file decides. The server tests, golden exports, the typesetting engine and the blog jobs always run, and
   so does everything in a run by hand. A push to main is judged by its own files, as a pull request is. tests/ci-scope.test.ts holds the lists to what the studio's
   own code and tests read.

     node tools/ci/scope.mjs            in CI: reads the checked-out merge commit, writes the job outputs
     node tools/ci/scope.mjs <file>...  says what these files would run */

import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** Every group studio/e2e/book.mjs runs (its `run('<group>')` list at the end of the file), one CI job each, so a group
 *  that throws cannot hide the groups after it. EXCLUDED: none today; a group red on main is said here and left out until
 *  it is fixed (CLAUDE.md's honesty rule). wave6 holds one plain timing bar that BEUK_E2E_P95 does not cover ("a report
 *  event on Dumas costs under ~50 ms"; V kept it, 2026-12-01): docs/ENGINEERING.md, CI, e2e. */
export const E2E_GROUPS = [
  'bundle', 'noEditGate', 'editAndPersist', 'oneSafety', 'model3', 'historyChecks', 'tooltipScan',
  'wave1b', 'wave2a', 'wave2b', 'wave2c', 'wave3a', 'wave3b', 'wave4a', 'wave4b', 'wave4c', 'userThemes',
  'wave5a', 'wave5b', 'wave5c', 'wave5d', 'everyChapter', 'across', 'wave6', 'wave7a', 'wave7b',
  'lockcopy', 'namedlinks', 'authorship', 'twostep', 'importlock', 'insights', 'notebook', 'caret', 'coverpan',
  'latency', 'screenshots', 'themes',
];
/** The groups that open /account. */
export const ACCOUNT_GROUPS = ['twostep'];

const ACCOUNT = [
  /^client\/account\/(account\.(css|js)|ai-key\.js)$/,
  /^client\/help\/warmth\.css$/,
  /^src\/account\/page\.ts$/,
  /^src\/warmth\//,
  /^src\/i18n\/site\/(account|site)\.json$/,
];
const PAGE = [
  /^client\/account\/invite\.js$/,
  /^client\/(aris|byok|grade|help|old-fonts|reset|site|support|thanks)\//,
  /^content\/(?!bowmarket\/)/, // the studio suite reads those books
  /^src\/(blog|bowmarket|drops|help|legal|school|weekly)\//,
  /^src\/email\/invite\.ts$/,
  /^src\/i18n\/site\//,
  /^src\/routes\/(aris-page|blog|bowmarket|byok-page|drops|grade-page|help|invite|old-fonts-page|reset-page|school|site|status-page|warmth|weekly)\.ts$/,
  /^docs\/(?!strings-pending-signoff\.md$)/, // the studio suite reads that one
  /^[^/]+\.md$/,
  /^tests\/(agora\/)?[^/]+\.test\.ts$/,
  /^tests\/fixtures\/(l10n-english-only|page-looks|site-pages-identity)\.json$/,
  /^tools\/blog(\/|editor\.spec$)/,
  /^deploy\/[^/]+\.sh$/,
];

/** @param {string} file @returns {'page' | 'account' | 'full'} */
export function classOf(file) {
  if (ACCOUNT.some((r) => r.test(file))) return 'account';
  return PAGE.some((r) => r.test(file)) ? 'page' : 'full';
}

/** @param {readonly string[]} files */
export function scopeOf(files) {
  const full = files.filter((f) => classOf(f) === 'full');
  // No files at all is not "nothing to test": something was not read right.
  if (!files.length) return { studio: true, groups: E2E_GROUPS, why: 'full run: no changed files were found' };
  if (full.length) return { studio: true, groups: E2E_GROUPS, why: `full run, because of ${full.slice(0, 5).join(', ')}${full.length > 5 ? ` and ${full.length - 5} more` : ''}` };
  if (files.some((f) => classOf(f) === 'account')) return { studio: false, groups: ACCOUNT_GROUPS, why: `the account page changed: e2e ${ACCOUNT_GROUPS.join(', ')} only; the studio suite, its typecheck, the page self-checks and the other e2e groups are skipped` };
  return { studio: false, groups: [], why: 'only public pages, content, docs or server tests changed: the studio suite, its typecheck, the page self-checks and e2e are skipped' };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const named = process.argv.slice(2);
  let scope;
  if (named.length) scope = scopeOf(named);
  else {
    // A pull request's checkout is it merged into its base (fetch-depth 2), so its first parent is the base. A push says
    // what the branch was before it (SCOPE_BEFORE). A rename counts as both its names. If git fails, so does this job,
    // and with it the run: never a quiet skip.
    const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });
    const before = process.env.SCOPE_BEFORE ?? '';
    let base = null;
    if (process.env.GITHUB_EVENT_NAME === 'pull_request') base = 'HEAD^1';
    else if (process.env.GITHUB_EVENT_NAME === 'push' && /^[0-9a-f]{40}$/.test(before) && !/^0+$/.test(before)) {
      git('fetch', '--quiet', '--depth=1', 'origin', before);
      base = before;
    }
    scope = base
      ? scopeOf(git('diff', '--name-only', '--no-renames', '-z', base, 'HEAD').split('\0').filter(Boolean))
      : { studio: true, groups: E2E_GROUPS, why: 'full run: started by hand' };
  }
  console.log(scope.why);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `studio=${scope.studio}\ngroups=${JSON.stringify(scope.groups)}\n`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${scope.why}\n`);
}
