/* Publishing (tools/blogeditor.spec 5): a draft goes into the repo as a pull request, and no further. It is written
   into a fresh worktree of origin/main in a temporary folder (the checkout the desk runs in is never switched) and
   checked there, in order, stopping at the first failure. "Open pull request" then makes blog/<slug>, commits the
   article's files and nothing else, pushes the branch to origin (never to any other remote) and opens the pull
   request with gh. It never merges and never deploys. Every command goes through Setup.run, so a test can stand
   in for GitHub. */
import { execFile } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkBlogContent, checkMovedPosts, parsePost, type BlogContent, type BlogPost } from '../../../src/blog/content.js';
import { closingHeading, parseArticle } from './article.js';
import { draftFolder, loadPublished, POST_FILE, PR_MARK, readPrMark, SLUG, type PrMark } from './store.js';
import { newestFirst, nextDay, writeTestEntries } from './testfile.js';

export interface Ran {
  code: number;
  out: string;
  err: string;
}
export type Run = (cmd: string, args: string[], o: { cwd: string; env?: NodeJS.ProcessEnv; timeoutMs?: number }) => Promise<Ran>;

/** A command run without a shell; a failure to start or a timeout comes back as a non-zero code, said in err. */
export const runCommand: Run = (cmd, args, o) =>
  new Promise((resolve) => {
    execFile(cmd, args, { cwd: o.cwd, env: o.env ?? process.env, timeout: o.timeoutMs ?? 120_000, maxBuffer: 64 * 1024 * 1024, windowsHide: true, encoding: 'utf8' },
      (e, out, err) => {
        if (!e) return resolve({ code: 0, out, err });
        const why = e.killed ? `stopped after ${Math.round((o.timeoutMs ?? 120_000) / 1000)} s` : typeof e.code === 'number' ? '' : e.message;
        resolve({ code: typeof e.code === 'number' && e.code !== 0 ? e.code : 1, out: out ?? '', err: [err, why].filter(Boolean).join('\n') });
      });
  });

export interface Setup {
  /** The desk's checkout: its content/blog/en holds the drafts, and worktrees are made from its repository. */
  repo: string;
  run: Run;
  /** The Python that runs the Beuk editor (DESK_PYTHON). */
  python: string;
  /** The folder whose node_modules a worktree's Node uses: the desk's checkout. */
  packages: string;
  /** Where worktrees, and the files the editor and gh are given, are made. */
  tmp: string;
  today: () => string;
  /** The environment the checks run in (LANGUAGETOOL_URL, WRITE_GOOD and PLAYWRIGHT_CORE as the editor reads them). */
  env: NodeJS.ProcessEnv;
}

export type StepState = 'waiting' | 'running' | 'passed' | 'failed' | 'skipped';
export interface Step {
  id: string;
  name: string;
  state: StepState;
  said: string;
}
export interface Finding {
  check: string;
  where: string;
  message: string;
}
export interface FileChange {
  path: string;
  change: 'added' | 'changed' | 'removed';
}
export interface Publication {
  slug: string;
  title: string;
  date: string;
  folder: string;
  edit: boolean;
  files: FileChange[];
  branch: string;
  prTitle: string;
  body: string;
  state: 'checking' | 'checked' | 'failed' | 'opening' | 'opened';
  steps: Step[];
  findings: Finding[];
  editorSkipped: string[];
  /** The commit of origin/main the checks ran on. */
  base: string | null;
  /** The draft's files' hash when the checks ran. */
  stamp: string;
  worktree: string | null;
  pr: { number: number; url: string } | null;
}

const STEPS: Array<[string, string]> = [
  ['fetch', 'Fetch main from GitHub'],
  ['worktree', 'Make a clean copy of main'],
  ['write', 'Write the article and its test entries into it'],
  ['content', 'The blog’s content checks'],
  ['tests', 'The blog’s tests'],
  ['editor', 'The Beuk editor'],
  ['branch', 'Check the branch is free on GitHub'],
  ['commit', 'Commit the article’s files'],
  ['push', 'Push the branch to GitHub'],
  ['pr', 'Open the pull request'],
];
const freshSteps = (): Step[] => STEPS.map(([id, name]) => ({ id, name, state: 'waiting', said: '' }));
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const longDate = (d: string) => `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
/** The last lines a command said, for a step that failed. */
const tail = (r: Ran) => (r.err || r.out).trim().split('\n').slice(-3).join(' ').slice(0, 400) || `it stopped with code ${r.code}`;
/** Text for the public pull request: no path on this machine (a failure's words can carry one), no one mentioned and
 *  no issue referred to (an article's words can hold "@name" or "owner/repo#12"; a zero-width space breaks each). */
export const forGitHub = (t: string) => t
  .replace(/(?<![\w/.])(?:file:\/\/\/?)?[A-Za-z]:[\\/](?![\\/])[^\s"'<>)\],]*/g, '(a local path)')
  .replace(/(?<![\w.:/])(?:file:\/\/)?\/(?:home|Users|tmp|var|private|mnt|c)\/[^\s"'<>)\],]*/g, '(a local path)')
  .replace(/@(?=[A-Za-z0-9])/g, '@​')
  .replace(/#(?=\d)/g, '#​');
/** Whether a process is running: a desk's worktrees are named for its process. */
const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
};
/** Text from a heading's HTML. */
const text = (h: string) => h.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&amp;/g, '&');

/** A YYYY-MM-DD that is a day on the calendar (not 30 February). */
export const isDay = (d: string) => {
  const t = /^\d{4}-\d{2}-\d{2}$/.test(d) ? Date.parse(`${d}T00:00:00Z`) : NaN;
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === d;
};
/** The date publishing gives the article: an edit keeps its own; a new one, the published date its draft carries,
 *  set in the editor (D1(b), V 2026-12-07). */
export function publishDate(blog: BlogContent, slug: string, draftDate: string): string {
  return blog.bySlug.get(slug)?.date ?? draftDate;
}
/** The published date the New article form suggests: today, or the day after the newest article when that is later,
 *  so articles dated ahead of today keep one a day. */
export function suggestedDate(blog: BlogContent, today: string): string {
  const newest = newestFirst(blog.posts)[0];
  const next = newest ? nextDay(newest.date) : today;
  return next > today ? next : today;
}
const draftDirOf = (s: Setup, slug: string) => path.join(s.repo, 'content', 'blog', 'en', draftFolder(slug));

/** The draft's files, as one hash: a picture replaced alone changes it too. */
export function draftStamp(dir: string): string {
  const h = createHash('sha256');
  for (const f of readdirSync(dir).filter((x) => POST_FILE.test(x)).sort()) h.update(`${f}\0`).update(readFileSync(path.join(dir, f)));
  return h.digest('hex').slice(0, 16);
}

// ---------------------------------------------------------------- the steps, each usable alone

/** A worktree of ref in the temp folder, named for this desk's process, so another desk never takes it for a leftover. */
export async function addWorktree(s: Setup, ref: string): Promise<string> {
  const wt = path.join(s.tmp, `blog-desk-${process.pid}-${randomBytes(5).toString('hex')}`);
  const r = await s.run('git', ['worktree', 'add', '--detach', wt, ref], { cwd: s.repo, env: s.env });
  if (r.code !== 0) throw new Error(`git could not make the copy: ${tail(r)}`);
  return wt;
}

/** The worktree and the files made beside it go. The desk made it, nothing is linked into it, and what it held is
 *  either committed or discarded, so it is removed even with changes in it. Only this one: no prune, which would
 *  also drop the record of any other worktree of the checkout whose folder is away just then. */
export async function removeWorktree(s: Setup, wt: string): Promise<void> {
  await s.run('git', ['worktree', 'remove', '--force', wt], { cwd: s.repo, env: s.env });
  rmSync(`${wt}-files`, { recursive: true, force: true, maxRetries: 5 });
}

export interface Placed {
  slug: string;
  title: string;
  date: string;
  folder: string;
  edit: boolean;
  post: BlogPost;
  was: BlogPost | null;
  /** The live post.html (an edit), for the editor's --original. */
  original: string | null;
  /** The closing heading of the article published just before this one, for the editor's --previous-closer. */
  previousCloser: string | null;
  files: FileChange[];
}

/** The draft written into the worktree as the published article, and its entries into the blog's test (spec 5.2).
 *  A new article goes out on the published date its draft carries (D1(b)); an edit keeps its date and its address. */
export function writeArticle(wt: string, draftDir: string, slug: string, today: string): Placed | { refused: string[] } {
  if (!SLUG.test(slug)) return { refused: [`"${slug}" is not an address`] };
  const en = path.join(wt, 'content', 'blog', 'en');
  const blog = loadPublished(en); // main, before anything is written
  const was = blog.bySlug.get(slug) ?? null;
  const source = readFileSync(path.join(draftDir, 'post.html'), 'utf8');
  const fm = /^---\n[\s\S]*?\n---\n/.exec(source);
  const dateLine = fm ? /^date: *(.*?) *$/m.exec(fm[0]) : null;
  if (!fm || !dateLine) return { refused: ['post.html has no "date:" line in its front matter'] };
  const own = dateLine[1].replace(/^(['"])(.*)\1$/, '$2');
  if (!was && !isDay(own)) return { refused: [`the published date ${own} is not a day on the calendar: set the published date in the editor`] };
  const date = publishDate(blog, slug, own);
  const folder = was ? path.basename(was.dir) : `${date}-${slug}`;
  // the date line, and nothing else: spliced, so the writer's words never pass through a replacement pattern ("$&")
  const dated = fm[0].replace(/^date: .*$/m, () => `date: ${date}`) + source.slice(fm[0].length);
  const target = was ? was.dir : path.join(en, folder);
  if (!was && existsSync(target)) return { refused: [`content/blog/en/${folder} is there already on main`] };
  const original = was ? readFileSync(was.file, 'utf8') : null;
  const rel = (f: string) => `content/blog/en/${folder}/${f}`;
  const files: FileChange[] = [];
  const mine = readdirSync(draftDir).filter((f) => POST_FILE.test(f));
  mkdirSync(target, { recursive: true });
  for (const f of readdirSync(target).filter((x) => POST_FILE.test(x) && !mine.includes(x))) {
    unlinkSync(path.join(target, f));
    files.push({ path: rel(f), change: 'removed' });
  }
  for (const f of mine) {
    const bytes = f === 'post.html' ? Buffer.from(dated) : readFileSync(path.join(draftDir, f));
    const at = path.join(target, f);
    const had = existsSync(at);
    if (had && readFileSync(at).equals(bytes)) continue;
    writeFileSync(at, bytes);
    files.push({ path: rel(f), change: had ? 'changed' : 'added' });
  }
  const post = parsePost(dated, path.join(target, 'post.html'), folder, target);
  const order = newestFirst([...blog.posts.filter((p) => p.slug !== slug), post]);
  const before = order[order.indexOf(post) + 1];
  const closer = before ? closingHeading(parseArticle(readFileSync(before.file, 'utf8'))) : null;

  const testFile = path.join(wt, 'tests', 'blog.test.ts');
  const corrFile = path.join(wt, 'tools', 'blog', 'corrections.json');
  const test = readFileSync(testFile, 'utf8');
  const corrections = readFileSync(corrFile, 'utf8');
  const w = writeTestEntries(test, corrections, { post, was, blog, today });
  if ('refused' in w) return w;
  if (w.test !== test) {
    writeFileSync(testFile, w.test);
    files.push({ path: 'tests/blog.test.ts', change: 'changed' });
  }
  if (w.corrections !== null && w.corrections !== corrections) {
    writeFileSync(corrFile, w.corrections);
    files.push({ path: 'tools/blog/corrections.json', change: 'changed' });
  }
  return { slug, title: post.title, date, folder, edit: !!was, post, was, original, previousCloser: closer && text(closer), files };
}

/** checkBlogContent and checkMovedPosts on the worktree's blog (spec 5.4, 1); the blog's test asks the same of
 *  main's own code next. */
export function contentChecks(wt: string): string[] {
  const en = path.join(wt, 'content', 'blog', 'en');
  const c = loadPublished(en);
  return [...checkBlogContent(c), ...checkMovedPosts(c)].map((m) => m.split(en).join('content/blog/en').replace(/\\/g, '/'));
}

/** tests/blog.test.ts in the worktree (spec 5.4, 2), with the checkout's packages (worktree/node.mjs). */
export async function blogTests(s: Setup, wt: string): Promise<{ passed: boolean; said: string }> {
  const hook = pathToFileURL(path.join(import.meta.dirname, 'worktree', 'node.mjs')).href;
  // a Node test runner marks its children (NODE_TEST_CONTEXT), and a marked `node --test` runs no files
  const { NODE_TEST_CONTEXT: _, ...env } = s.env;
  // the spec reporter by name: Node 20 and 22 write TAP when the output is not a terminal, and it is read below
  const r = await s.run(process.execPath, ['--import', hook, '--test', '--test-reporter=spec', 'tests/blog.test.ts'], { cwd: wt, env: { ...env, DESK_PACKAGES: s.packages }, timeoutMs: 600_000 });
  const count = (k: string) => Number(new RegExp(`^ℹ ${k} (\\d+)$`, 'm').exec(r.out)?.[1] ?? NaN);
  const [tests, pass, fail] = [count('tests'), count('pass'), count('fail')];
  if (!Number.isFinite(tests)) return { passed: false, said: `the blog test did not run: ${tail(r)}` };
  if (r.code === 0 && fail === 0) return { passed: true, said: `${pass} of ${tests} passed` };
  const names = [...new Set([...r.out.matchAll(/^✖ (.+?) \(\d[\d.]*m?s\)$/gm)].map((m) => m[1]))];
  return { passed: false, said: `${fail} of ${tests} failed: ${names.join('; ') || tail(r)}` };
}

/** The Beuk editor on the published article (spec 5.4, 3). Its findings are for a person to read and never stop
 *  the publish; an editor that could not run is said so, and does not stop it either. */
export async function beukEditor(s: Setup, wt: string, p: Placed): Promise<{ ran: boolean; findings: Finding[]; skipped: string[]; said: string }> {
  const files = `${wt}-files`;
  mkdirSync(files, { recursive: true });
  const json = path.join(files, 'editor.json');
  const args = ['-I', '-X', 'utf8', path.join(wt, 'tools', 'blog', 'editor', 'beuk_editor.py'), p.post.file, '--json', json];
  if (p.previousCloser) args.push('--previous-closer', p.previousCloser);
  if (p.original !== null) {
    const original = path.join(files, 'original-post.html');
    writeFileSync(original, p.original);
    args.push('--original', original);
  }
  args.push('--sources');
  const r = await s.run(s.python, args, { cwd: wt, env: s.env, timeoutMs: 900_000 });
  if (r.code !== 0 || !existsSync(json)) return { ran: false, findings: [], skipped: [], said: `it could not run: ${tail(r)}` };
  const all = (Object.values(JSON.parse(readFileSync(json, 'utf8')))[0] ?? []) as Finding[];
  const findings = all.filter((f) => !f.check.startsWith('skipped.'));
  const skipped = all.filter((f) => f.check.startsWith('skipped.')).map((f) => `${f.check.slice('skipped.'.length)}: ${f.message}`);
  return { ran: true, findings, skipped, said: `${findings.length} finding${findings.length === 1 ? '' : 's'}, for a person to read; they do not stop the publish` };
}

// ---------------------------------------------------------------- the publication

/** The pull request's description (spec 5.5): the files, each check's result, the editor's findings by check. It
 *  names no local path: the repository is public. */
export function prBody(p: Publication): string {
  const said = (id: string) => p.steps.find((x) => x.id === id)!;
  const inFolder = p.files.filter((f) => f.path.startsWith(`content/blog/en/${p.folder}/`));
  const others = p.files.filter((f) => !inFolder.includes(f));
  const why: Record<string, string> = {
    'tests/blog.test.ts': 'the article entered where the blog’s test keeps its posts',
    'tools/blog/corrections.json': 'the article on the importer’s rewritten list, so a re-import leaves it alone',
  };
  const lines = [
    `Written in the blog desk: ${p.edit ? 'an edit of a published article; its address does not change' : 'a new article'}. “${p.title}”, at /blog/${p.slug}, dated ${longDate(p.date)}.`,
    '',
    '**What goes into the repo**',
    '',
    `- \`content/blog/en/${p.folder}/\`: ${inFolder.map((f) => `${f.path.split('/').pop()} (${f.change})`).join(', ') || 'unchanged'}`,
    ...others.map((f) => `- \`${f.path}\` (${f.change}): ${why[f.path] ?? ''}`),
    '',
    '**Checks**',
    '',
    ...['content', 'tests', 'editor'].map((id) => `- ${said(id).name}: ${said(id).state === 'passed' && id !== 'editor' ? 'passed' : said(id).state}${said(id).said ? `, ${said(id).said}` : ''}`),
  ];
  const groups = new Map<string, Finding[]>();
  for (const f of p.findings) groups.set(f.check, [...(groups.get(f.check) ?? []), f]);
  if (groups.size || p.editorSkipped.length) lines.push('', '**The Beuk editor’s findings**, by check', '');
  const clean = (t: string) => t.replace(/\s+/g, ' ').replace(/</g, '&lt;').slice(0, 160);
  let shown = 0;
  for (const [check, fs] of groups) {
    lines.push(`#### ${check} (${fs.length})`, '');
    for (const f of fs) {
      if (lines.join('\n').length > 55_000) break;
      lines.push(`- ${clean(f.message)}${f.where ? `: “${clean(f.where)}”` : ''}`);
      shown++;
    }
    lines.push('');
  }
  if (shown < p.findings.length) lines.push(`(${p.findings.length - shown} more not shown here: the description has a length limit. The desk shows them all.)`, '');
  for (const sk of p.editorSkipped) lines.push(`- Skipped: ${sk}`);
  return forGitHub(lines.join('\n').trimEnd()) + '\n';
}

async function step<T>(p: Publication, id: string, act: (st: Step) => Promise<T>): Promise<T> {
  const st = p.steps.find((x) => x.id === id)!;
  st.state = 'running';
  try {
    const out = await act(st);
    if (st.state === 'running') st.state = 'passed';
    return out;
  } catch (e) {
    st.state = 'failed';
    st.said = (e as Error).message;
    throw e;
  }
}

async function git(s: Setup, cwd: string, ...args: string[]): Promise<string> {
  const r = await s.run('git', args, { cwd, env: s.env });
  if (r.code !== 0) throw new Error(tail(r));
  return r.out.trim();
}

/** Fetch main and run every check on a fresh copy of it, in order, to the first failure. */
async function runChecks(s: Setup, p: Publication): Promise<void> {
  const draftDir = draftDirOf(s, p.slug);
  p.state = 'checking';
  p.steps = freshSteps();
  p.findings = [];
  p.editorSkipped = [];
  p.files = [];
  try {
    p.stamp = draftStamp(draftDir);
    p.base = await step(p, 'fetch', async () => {
      await git(s, s.repo, 'fetch', 'origin', 'main');
      return git(s, s.repo, 'rev-parse', 'refs/remotes/origin/main');
    });
    p.worktree = await step(p, 'worktree', () => addWorktree(s, p.base!));
    const placed = await step(p, 'write', async (st) => {
      const w = writeArticle(p.worktree!, draftDir, p.slug, s.today());
      if ('refused' in w) throw new Error(w.refused.join('; '));
      st.said = w.edit ? `an edit of content/blog/en/${w.folder}` : `content/blog/en/${w.folder}, dated ${longDate(w.date)}, its published date`;
      return w;
    });
    Object.assign(p, { title: placed.title, date: placed.date, folder: placed.folder, edit: placed.edit, files: placed.files, prTitle: `Blog: ${placed.title}` });
    await step(p, 'content', async () => {
      const found = contentChecks(p.worktree!);
      if (found.length) throw new Error(found.join('; '));
    });
    await step(p, 'tests', async (st) => {
      const t = await blogTests(s, p.worktree!);
      if (!t.passed) throw new Error(t.said);
      st.said = t.said;
    });
    await step(p, 'editor', async (st) => {
      const e = await beukEditor(s, p.worktree!, placed);
      Object.assign(p, { findings: e.findings, editorSkipped: e.skipped });
      st.said = e.said;
      if (!e.ran) st.state = 'skipped';
    });
    p.body = prBody(p);
    p.state = 'checked';
  } catch {
    p.state = 'failed';
    if (p.worktree) await removeWorktree(s, p.worktree);
  }
}

/** Check a draft for publishing. The publication is returned at once and filled in as each step runs. */
export function check(s: Setup, slug: string): { pub: Publication; done: Promise<void> } {
  const pub: Publication = {
    slug, title: '', date: '', folder: '', edit: false, files: [], branch: `blog/${slug}`, prTitle: '', body: '', state: 'checking',
    steps: freshSteps(), findings: [], editorSkipped: [], base: null, stamp: '', worktree: null, pr: null,
  };
  return { pub, done: runChecks(s, pub) };
}

/** The state as it is now: runChecks changes it under the narrowing TypeScript does after an assignment. */
const stateOf = (p: Publication): Publication['state'] => p.state;

/** "Open pull request" (spec 5.5, 5.6): on a checked publication, from its worktree. If main or the draft moved
 *  since the checks, they run again first. The commit is made on the worktree's own detached HEAD and pushed to
 *  origin as blog/<slug>: no branch is made in the checkout, so none is left there. The branch must not be on origin
 *  yet. Once it is, the draft is marked with it, before gh is asked: a pull request gh could not open is still
 *  found later, by its branch. */
export async function open(s: Setup, p: Publication): Promise<void> {
  if (p.state !== 'checked') return;
  p.state = 'opening';
  const draftDir = draftDirOf(s, p.slug);
  const markWith = (pr: { number: number; url: string } | null, blob: string) => {
    const mark: PrMark = { number: pr?.number ?? null, url: pr?.url ?? null, branch: p.branch, folder: p.folder, base: p.base, stamp: p.stamp, blob, at: s.today() };
    writeFileSync(path.join(draftDir, PR_MARK), `${JSON.stringify(mark, null, 2)}\n`);
  };
  try {
    await git(s, s.repo, 'fetch', 'origin', 'main');
    const base = await git(s, s.repo, 'rev-parse', 'refs/remotes/origin/main');
    if (base !== p.base || draftStamp(draftDir) !== p.stamp) {
      if (p.worktree) await removeWorktree(s, p.worktree);
      await runChecks(s, p);
      if (stateOf(p) !== 'checked') return;
      p.state = 'opening';
    }
    const wt = p.worktree!;
    await step(p, 'branch', async (st) => {
      const there = await s.run('git', ['ls-remote', '--exit-code', '--heads', 'origin', `refs/heads/${p.branch}`], { cwd: s.repo, env: s.env });
      if (there.code !== 0 && there.code !== 2) throw new Error(`GitHub could not be asked about ${p.branch}: ${tail(there)}`);
      if (there.code === 0) {
        throw new Error(`${p.branch} is there already on GitHub: a pull request of this article may be open. Change the article in that pull request, or close it and delete the branch first.`);
      }
      st.said = `${p.branch} is free`;
    });
    let blob = '';
    await step(p, 'commit', async (st) => {
      const paths = [`content/blog/en/${p.folder}`, 'tests/blog.test.ts', 'tools/blog/corrections.json'];
      await git(s, wt, 'add', '-A', '--', ...paths);
      const stray = [await git(s, wt, 'diff', '--name-only'), await git(s, wt, 'ls-files', '--others', '--exclude-standard')].filter(Boolean).join('\n');
      if (stray) throw new Error(`something else changed in the copy of main, and is not committed: ${stray.split('\n').join(', ')}`);
      await git(s, wt, 'commit', '-q', '-m', p.prTitle, '-m', `Written in the blog desk: ${p.edit ? 'an edit' : 'a new article'}, dated ${longDate(p.date)}. The checks and the Beuk editor's findings are in the pull request.`);
      st.said = (await git(s, wt, 'rev-parse', '--short', 'HEAD'));
      // the article's page as the pull request leaves it: main has the article once it has this
      blob = await git(s, wt, 'rev-parse', `HEAD:content/blog/en/${p.folder}/post.html`);
    });
    await step(p, 'push', () => git(s, wt, 'push', '-q', 'origin', `HEAD:refs/heads/${p.branch}`));
    markWith(null, blob);
    await step(p, 'pr', async (st) => {
      const body = path.join(`${wt}-files`, 'pull-request.md');
      mkdirSync(path.dirname(body), { recursive: true });
      writeFileSync(body, p.body);
      const r = await s.run('gh', ['pr', 'create', '--base', 'main', '--head', p.branch, '--title', p.prTitle, '--body-file', body], { cwd: wt, env: s.env, timeoutMs: 180_000 });
      const url = /https:\/\/\S+\/pull\/(\d+)/.exec(r.out);
      if (r.code !== 0 || !url) throw new Error(`the branch is on GitHub, but the pull request could not be opened: ${tail(r)}. Open it on GitHub from ${p.branch}.`);
      p.pr = { number: Number(url[1]), url: url[0] };
      st.said = `#${p.pr.number}`;
    });
    markWith(p.pr, blob);
    p.state = 'opened';
  } catch {
    p.state = 'failed';
  } finally {
    if (p.worktree && stateOf(p) !== 'checked') await removeWorktree(s, p.worktree);
  }
}

// ---------------------------------------------------------------- afterwards (spec 5.6)

export type Merged = { mark: PrMark; state: string; onMain: boolean } | { said: string };

/** How the desk names the draft's pull request: by its number, or, if gh could not open it, by its branch. */
export const prName = (m: PrMark) => (m.number === null ? `the pull request from ${m.branch}` : `pull request #${m.number}`);

/** Whether the draft's pull request is merged, and the article on main as it left it: asked of GitHub, never
 *  assumed. A mark without a number (gh could not open the pull request) is asked by its branch, and takes the
 *  number GitHub gives. */
export async function mergedState(s: Setup, slug: string): Promise<Merged> {
  const dir = draftDirOf(s, slug);
  let mark = readPrMark(dir);
  if (!mark) return { said: 'This draft has not gone into a pull request.' };
  const r = await s.run('gh', ['pr', 'view', mark.number === null ? mark.branch : String(mark.number), '--json', 'state,number,url'], { cwd: s.repo, env: s.env, timeoutMs: 60_000 });
  let got: { state?: unknown; number?: unknown; url?: unknown } = {};
  try {
    got = r.code === 0 ? JSON.parse(r.out) : {};
  } catch {
    // said below
  }
  const state = typeof got.state === 'string' ? got.state : '';
  if (!state) {
    return { said: mark.number === null
      ? `No pull request from ${mark.branch} could be found on GitHub (${tail(r)}). If there is none, open one there from that branch, then ask again.`
      : `GitHub could not be asked about pull request #${mark.number}: ${tail(r)}` };
  }
  if (mark.number === null && typeof got.number === 'number' && typeof got.url === 'string') {
    mark = { ...mark, number: got.number, url: got.url };
    writeFileSync(path.join(dir, PR_MARK), `${JSON.stringify(mark, null, 2)}\n`);
  }
  if (state !== 'MERGED') return { mark, state, onMain: false };
  const f = await s.run('git', ['fetch', 'origin', 'main'], { cwd: s.repo, env: s.env });
  if (f.code !== 0) return { said: `main could not be fetched from GitHub: ${tail(f)}` };
  // the page as the pull request left it: an edit's folder was on main all along, so its being there says nothing
  const there = await s.run('git', ['rev-parse', '--verify', '--quiet', `refs/remotes/origin/main:content/blog/en/${mark.folder}/post.html`], { cwd: s.repo, env: s.env });
  return { mark, state, onMain: there.code === 0 && there.out.trim() === mark.blob };
}

/** The draft removed, once a person asks and only if its pull request is merged, main has the article as the pull
 *  request left it, and the draft has not changed since the pull request was opened. */
export async function removeDraft(s: Setup, slug: string): Promise<{ removed: true } | { said: string }> {
  const m = await mergedState(s, slug);
  if ('said' in m) return m;
  const name = prName(m.mark);
  const Name = name[0].toUpperCase() + name.slice(1);
  if (m.state !== 'MERGED') return { said: `${Name} is not merged yet (GitHub says ${m.state.toLowerCase()}): the draft stays.` };
  if (!m.onMain) return { said: `${Name} is merged, but main does not have content/blog/en/${m.mark.folder}/post.html as the pull request left it (not yet, or changed since): the draft stays.` };
  const dir = draftDirOf(s, slug);
  if (draftStamp(dir) !== m.mark.stamp) return { said: `The draft changed after ${name} was opened, and those changes are only in the draft: publish them, or copy what you need, first.` };
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  return { removed: true };
}

/** "Publish again": the draft's mark put aside, once a person asks and only if GitHub says its pull request was
 *  closed without being merged. The draft stays. Its branch, if GitHub still has it, is for a person to delete. */
export async function forgetPr(s: Setup, slug: string): Promise<{ forgotten: true } | { said: string }> {
  const m = await mergedState(s, slug);
  if ('said' in m) return m;
  if (m.state !== 'CLOSED') return { said: `GitHub says ${prName(m.mark)} is ${m.state.toLowerCase()}: only one closed without being merged is put aside.` };
  unlinkSync(path.join(draftDirOf(s, slug), PR_MARK));
  return { forgotten: true };
}

/** Worktrees a desk made and could not remove (it was stopped mid-check): by name, in the temp folder, and only a
 *  desk's that is no longer running. Another desk's, running beside this one, is never taken. */
export async function sweepWorktrees(s: Setup): Promise<string[]> {
  const r = await s.run('git', ['worktree', 'list', '--porcelain'], { cwd: s.repo, env: s.env });
  if (r.code !== 0) return [];
  const left = r.out.split('\n').filter((l) => l.startsWith('worktree ')).map((l) => l.slice('worktree '.length)).filter((w) => {
    const by = /^blog-desk-(\d+)-[0-9a-f]+$/.exec(path.basename(w));
    return by && path.resolve(path.dirname(w)) === path.resolve(s.tmp) && !alive(Number(by[1]));
  });
  for (const w of left) await removeWorktree(s, w);
  return left;
}
