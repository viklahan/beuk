/* The blog desk's publish (tools/blogeditor.spec 5, slice 3), end to end. Git runs for real, on a small repo of
   the blog made for the test with a bare "origin" beside it: nothing here can reach GitHub or the prod box. The
   pull request (gh), the blog test's run and the Beuk editor are stand-ins whose calls are recorded; the real
   blog test and the real editor run in the last test, in a worktree of this checkout, with no branch made and
   nothing pushed. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { closingHeading, parseArticle } from '../tools/blog/desk/article.js';
import { addWorktree, beukEditor, blogTests, check, contentChecks, longDate, mergedState, open, prBody, removeDraft, removeWorktree, runCommand, sweepWorktrees, writeArticle, type Publication, type Run, type Setup, type Step } from '../tools/blog/desk/publish.js';
import { startDesk } from '../tools/blog/desk/desk.js';
import { draftFolder, importToDraft, loadPublished, POST_FILE } from '../tools/blog/desk/store.js';
import { newestFirst, nextDay } from '../tools/blog/desk/testfile.js';

const REPO = path.resolve(import.meta.dirname, '..');
const BLOG = path.join(REPO, 'content', 'blog', 'en');
const SLUG = 'the-desk-test-article';
/** main's newest article, and the date publishing gives a new one: the day after it (D1). Read, not pinned, so an
 *  article the desk publishes does not turn these tests red. */
const MAIN = loadPublished(BLOG);
const NEWEST = newestFirst(MAIN.posts)[0];
const NEXT = nextDay(NEWEST.date);
const NEW_FOLDER = `${NEXT}-${SLUG}`;
const EPUB_FOLDER = path.basename(MAIN.bySlug.get('epub-happy-hour')!.dir);
/** The words of an article's closing heading. */
const closerOf = (file: string) => closingHeading(parseArticle(readFileSync(file, 'utf8')))!.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&');
const WHO = { GIT_AUTHOR_NAME: 'Desk Test', GIT_AUTHOR_EMAIL: 'desk@test.invalid', GIT_COMMITTER_NAME: 'Desk Test', GIT_COMMITTER_EMAIL: 'desk@test.invalid' };
const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...WHO } }).trim();

const FINDINGS = {
  post: [
    { check: 'shape.lede', where: 'You open your manuscript', message: 'the article must open with a lede paragraph' },
    { check: 'voice.hedge', where: 'it may perhaps help', message: 'a hedge' },
    { check: 'voice.hedge', where: 'arguably the best', message: 'a hedge' },
    { check: 'skipped.facts', where: '', message: 'no --original given' },
  ],
};

interface Bench {
  root: string;
  origin: string;
  work: string;
  setup: Setup;
  calls: Array<{ cmd: string; args: string[] }>;
  /** what the blog test's run answers: null passes */
  testFails: string | null;
  body: string;
  /** what `gh pr view` says of the pull request; NONE: there is none */
  prState: string;
  /** `gh pr create` fails, after the push */
  ghFails: boolean;
}

/** The blog as a repo of its own: every post's post.html, a stand-in for each picture (its own bytes), the blog
 *  test and corrections.json, committed on main and pushed to a bare origin. */
function bench(): Bench {
  const root = mkdtempSync(path.join(tmpdir(), 'desk-publish-'));
  const origin = path.join(root, 'origin.git');
  const work = path.join(root, 'work');
  git(root, 'init', '-q', '--bare', '-b', 'main', origin);
  git(root, 'init', '-q', '-b', 'main', work);
  const en = path.join(work, 'content', 'blog', 'en');
  for (const folder of readdirSync(BLOG).filter((f) => /^\d{4}-\d{2}-\d{2}-/.test(f))) {
    mkdirSync(path.join(en, folder), { recursive: true });
    for (const f of readdirSync(path.join(BLOG, folder)).filter((x) => POST_FILE.test(x))) {
      writeFileSync(path.join(en, folder, f), f === 'post.html' ? readFileSync(path.join(BLOG, folder, f)) : `${folder}/${f}`);
    }
  }
  for (const f of ['tests/blog.test.ts', 'tools/blog/corrections.json', '.gitattributes']) {
    mkdirSync(path.dirname(path.join(work, f)), { recursive: true });
    cpSync(path.join(REPO, f), path.join(work, f));
  }
  writeFileSync(path.join(work, '.gitignore'), 'content/blog/en/_draft-*/\n');
  git(work, 'add', '-A');
  git(work, 'commit', '-q', '-m', 'the blog');
  git(work, 'remote', 'add', 'origin', origin);
  git(work, 'push', '-q', 'origin', 'main');
  const b: Bench = { root, origin, work, calls: [], testFails: null, body: '', prState: 'OPEN', ghFails: false, setup: null as unknown as Setup };
  const run: Run = async (cmd, args, o) => {
    if (cmd === 'gh' && args[1] === 'view') {
      b.calls.push({ cmd: 'gh view', args });
      if (b.prState === 'NONE') return { code: 1, out: '', err: `no pull requests found for branch "${args[2]}"\n` };
      return { code: 0, out: `${JSON.stringify({ state: b.prState, number: 999, url: 'https://github.com/viklahan/beuk/pull/999' })}\n`, err: '' };
    }
    if (cmd === 'gh') {
      b.calls.push({ cmd, args });
      b.body = readFileSync(args[args.indexOf('--body-file') + 1], 'utf8');
      if (b.ghFails) return { code: 1, out: '', err: 'pull request create failed: GraphQL: was submitted too quickly\n' };
      return { code: 0, out: 'https://github.com/viklahan/beuk/pull/999\n', err: '' };
    }
    if (cmd === process.execPath && args.includes('tests/blog.test.ts')) {
      b.calls.push({ cmd: 'blog test', args });
      return b.testFails === null ? { code: 0, out: 'ℹ tests 18\nℹ pass 18\nℹ fail 0\n', err: '' }
        : { code: 1, out: `✖ ${b.testFails} (5ms)\nℹ tests 18\nℹ pass 17\nℹ fail 1\n`, err: '' };
    }
    if (cmd === 'python-stand-in') {
      b.calls.push({ cmd: 'editor', args });
      writeFileSync(args[args.indexOf('--json') + 1], JSON.stringify(FINDINGS));
      return { code: 0, out: '', err: '' };
    }
    return runCommand(cmd, args, { ...o, env: { ...(o.env ?? process.env), ...WHO } });
  };
  b.setup = { repo: work, run, python: 'python-stand-in', packages: REPO, tmp: root, today: () => '2026-12-08', env: process.env };
  return b;
}
const done = (b: Bench) => rmSync(b.root, { recursive: true, force: true, maxRetries: 5 });

/** A new article's draft: best-llm's text under a new title, with its own pictures, dated `date` (by default the day
 *  after the newest, one a day). */
function newDraft(b: Bench, date = NEXT): string {
  const from = loadPublished(path.join(b.work, 'content', 'blog', 'en')).bySlug.get('best-llm-skills-writing')!;
  const dir = path.join(b.work, 'content', 'blog', 'en', draftFolder(SLUG));
  mkdirSync(dir);
  for (const f of readdirSync(from.dir)) {
    writeFileSync(path.join(dir, f), f === 'post.html'
      ? readFileSync(from.file, 'utf8').replace(/^date: .*$/m, `date: ${date}`).replace(/^title: .*$/m, 'title: The desk test article')
      : `${SLUG}/${f}`);
  }
  return dir;
}
const onOrigin = (b: Bench, branch: string) => git(b.origin, 'diff', '--name-status', 'main', branch).split('\n').sort();

test('blog desk publish: a new article goes to its own branch on origin and a pull request, and nowhere else', async () => {
  const b = bench();
  try {
    newDraft(b);
    const started = check(b.setup, SLUG);
    await started.done;
    const pub = started.pub;
    assert.equal(pub.state, 'checked', JSON.stringify(pub.steps));
    assert.deepEqual(pub.steps.map((s) => [s.id, s.state]), [['fetch', 'passed'], ['worktree', 'passed'], ['write', 'passed'],
      ['content', 'passed'], ['tests', 'passed'], ['editor', 'passed'], ['branch', 'waiting'], ['commit', 'waiting'], ['push', 'waiting'], ['pr', 'waiting']]);
    assert.equal(pub.date, NEXT, 'the draft\'s own date');
    assert.equal(pub.folder, NEW_FOLDER);
    assert.equal(pub.edit, false);
    assert.deepEqual(pub.findings.map((f) => f.check), ['shape.lede', 'voice.hedge', 'voice.hedge']);
    assert.deepEqual(pub.editorSkipped, ['facts: no --original given']);
    const editor = b.calls.find((c) => c.cmd === 'editor')!.args;
    assert.ok(editor.includes('--sources') && !editor.includes('--hemingway') && !editor.includes('--original'));
    assert.equal(editor[editor.indexOf('--previous-closer') + 1], closerOf(NEWEST.file), 'the newest post\'s closing heading');
    assert.ok(existsSync(pub.worktree!), 'the checked worktree waits for "Open pull request"');

    await open(b.setup, pub);
    assert.equal(pub.state, 'opened', JSON.stringify(pub.steps));
    assert.deepEqual(pub.pr, { number: 999, url: 'https://github.com/viklahan/beuk/pull/999' });
    // on origin: the article's folder and the blog test, nothing else
    const folder = `content/blog/en/${NEW_FOLDER}`;
    assert.deepEqual(onOrigin(b, 'blog/the-desk-test-article'), ['M\ttests/blog.test.ts',
      ...readdirSync(path.join(b.work, 'content', 'blog', 'en', draftFolder(SLUG))).filter((f) => POST_FILE.test(f)).map((f) => `A\t${folder}/${f}`)].sort());
    const published = git(b.origin, 'show', `blog/the-desk-test-article:${folder}/post.html`);
    assert.match(published, new RegExp(`^date: ${NEXT}$`, 'm'));
    assert.equal(git(b.origin, 'log', '-1', '--format=%s', 'blog/the-desk-test-article'), 'Blog: The desk test article');
    // the pull request
    const gh = b.calls.find((c) => c.cmd === 'gh')!.args;
    assert.deepEqual(gh.slice(0, 9), ['pr', 'create', '--base', 'main', '--head', 'blog/the-desk-test-article', '--title', 'Blog: The desk test article', '--body-file']);
    assert.match(b.body, /tests\/blog\.test\.ts/);
    assert.ok(b.body.includes(`content/blog/en/${NEW_FOLDER}/`));
    assert.match(b.body, /voice\.hedge \(2\)/);
    assert.match(b.body, /skipped: facts: no --original given/i);
    assert.doesNotMatch(b.body, /[A-Z]:\\|\/tmp\/|Users|desk-publish-/, 'no local path in a public pull request');
    // the checkout is where it was, the worktree is gone, the draft says where it went
    assert.equal(git(b.work, 'rev-parse', '--abbrev-ref', 'HEAD'), 'main');
    assert.equal(git(b.work, 'status', '--porcelain'), '');
    assert.ok(!existsSync(pub.worktree!), 'the worktree is removed');
    assert.equal(git(b.work, 'worktree', 'list').split('\n').length, 1);
    const mark = JSON.parse(readFileSync(path.join(b.work, 'content', 'blog', 'en', draftFolder(SLUG), '.desk-pr.json'), 'utf8'));
    assert.equal(mark.number, 999);
    // publishing it again while its branch is there is refused, in words, before anything is made
    const again = check(b.setup, SLUG);
    await again.done;
    assert.equal(again.pub.state, 'checked');
    await open(b.setup, again.pub);
    assert.equal(again.pub.state, 'failed');
    assert.match(again.pub.steps.find((s) => s.id === 'branch')!.said, /blog\/the-desk-test-article is there already/);
    assert.equal(b.calls.filter((c) => c.cmd === 'gh').length, 1);
    assert.ok(!existsSync(again.pub.worktree!));
    // no branch is made in the checkout: once GitHub's is gone (merged and deleted, or closed and deleted), the
    // article can be published again
    assert.equal(git(b.work, 'branch', '--list', 'blog/*'), '', 'no branch left in the checkout');
    git(b.origin, 'branch', '-D', 'blog/the-desk-test-article');
    const third = check(b.setup, SLUG);
    await third.done;
    await open(b.setup, third.pub);
    assert.equal(third.pub.state, 'opened', JSON.stringify(third.pub.steps));
    assert.equal(git(b.work, 'branch', '--list', 'blog/*'), '');
  } finally {
    done(b);
  }
});

test('blog desk publish: a new article goes out on the published date set in its draft, off the one-a-day count too', async () => {
  const b = bench();
  const d = await deskOn(b);
  try {
    // a day of the writer's choosing, a fortnight after the day one a day would give (and after the bench's today)
    const day = new Date(Date.parse(`${NEXT}T00:00:00Z`) + 14 * 86_400_000).toISOString().slice(0, 10);
    assert.ok(day > b.setup.today());
    newDraft(b, day);
    // the plan says the date, and that the blog shows the article once it is live, whatever its date
    const plan = (await d.page(`/publish/${SLUG}`)).html;
    assert.ok(plan.includes(`becomes <code>content/blog/en/${day}-${SLUG}/</code>, dated ${longDate(day)}, its published date (set in the editor).`), plan);
    assert.ok(plan.includes('The blog does not wait for that day: the article shows as soon as its pull request is merged and the site deployed.'));
    const started = check(b.setup, SLUG);
    await started.done;
    const pub = started.pub;
    assert.equal(pub.state, 'checked', JSON.stringify(pub.steps));
    assert.equal(pub.date, day);
    assert.equal(pub.folder, `${day}-${SLUG}`);
    assert.match(pub.steps.find((s) => s.id === 'write')!.said, new RegExp(`dated ${longDate(day)}, its published date`));
    await open(b.setup, pub);
    assert.equal(pub.state, 'opened', JSON.stringify(pub.steps));
    const published = git(b.origin, 'show', `blog/${SLUG}:content/blog/en/${day}-${SLUG}/post.html`);
    assert.match(published, new RegExp(`^date: ${day}$`, 'm'));
    // the blog test's one-a-day count is now the list of every article's date
    const test = git(b.origin, 'show', `blog/${SLUG}:tests/blog.test.ts`);
    assert.ok(test.includes(`    '${SLUG}': '${day}',`), 'its date, in the list of dates');
    assert.ok(!test.includes('const day = (k: number)'));
  } finally {
    await d.desk.close();
    done(b);
  }
});

test('blog desk publish: a draft whose date is not a day on the calendar is refused at the write, in words', async () => {
  const b = bench();
  try {
    newDraft(b, '2026-02-30');
    const started = check(b.setup, SLUG);
    await started.done;
    assert.equal(started.pub.state, 'failed');
    assert.match(started.pub.steps.find((s) => s.id === 'write')!.said, /2026-02-30 is not a day on the calendar: set the published date in the editor/);
    assert.equal(b.calls.filter((c) => c.cmd === 'gh').length, 0);
  } finally {
    done(b);
  }
});

test('blog desk publish: a failing check stops the publish there; nothing is branched, pushed or opened', async () => {
  const b = bench();
  try {
    newDraft(b);
    b.testFails = 'blog content: the twenty-seven articles, newest first, whole';
    const { pub, done: finished } = check(b.setup, SLUG);
    await finished;
    assert.equal(pub.state, 'failed');
    assert.deepEqual(pub.steps.map((s) => s.state).slice(3, 7), ['passed', 'failed', 'waiting', 'waiting'], 'the editor never ran');
    assert.match(pub.steps[4].said, /1 of 18 failed: blog content: the twenty-seven articles, newest first, whole/);
    assert.ok(!b.calls.some((c) => c.cmd === 'editor'));
    assert.ok(!existsSync(pub.worktree!), 'the worktree is removed');
    await open(b.setup, pub);
    assert.equal(pub.state, 'failed');
    assert.equal(git(b.origin, 'branch', '--list', 'blog/*'), '');
    assert.ok(!b.calls.some((c) => c.cmd === 'gh'));
  } finally {
    done(b);
  }
});

test('blog desk publish: an edit replaces the folder\'s files, a picture taken out leaves the repo, and corrections.json follows', async () => {
  const b = bench();
  try {
    const en = path.join(b.work, 'content', 'blog', 'en');
    assert.equal(importToDraft(en, 'epub-happy-hour'), 'made');
    const dir = path.join(en, draftFolder('epub-happy-hour'));
    const text = readFileSync(path.join(dir, 'post.html'), 'utf8');
    const pic6 = /^<figure class="pic"><img src="pic-6\.jpg"[^\n]*\n/m.exec(text)![0];
    writeFileSync(path.join(dir, 'post.html'), text.replace(pic6, ''));
    rmSync(path.join(dir, 'pic-6.jpg'));
    rmSync(path.join(dir, 'pic-6-640.jpg'));
    const { pub, done: finished } = check(b.setup, 'epub-happy-hour');
    await finished;
    assert.equal(pub.state, 'checked', JSON.stringify(pub.steps));
    assert.equal(pub.edit, true);
    assert.equal(pub.folder, EPUB_FOLDER);
    const editor = b.calls.find((c) => c.cmd === 'editor')!.args;
    assert.ok(editor.includes('--original'), 'the live post is the original');
    assert.equal(readFileSync(editor[editor.indexOf('--original') + 1], 'utf8'), readFileSync(path.join(en, EPUB_FOLDER, 'post.html'), 'utf8'));
    await open(b.setup, pub);
    assert.equal(pub.state, 'opened', JSON.stringify(pub.steps));
    const folder = `content/blog/en/${EPUB_FOLDER}`;
    // corrections.json changes on its first edit only: once rewritten, the importer leaves it alone already
    const first = !(JSON.parse(readFileSync(path.join(REPO, 'tools', 'blog', 'corrections.json'), 'utf8'))._rewritten ?? {})['epub-happy-hour'];
    assert.deepEqual(onOrigin(b, 'blog/epub-happy-hour'), [`D\t${folder}/pic-6-640.jpg`, `D\t${folder}/pic-6.jpg`, `M\t${folder}/post.html`,
      'M\ttests/blog.test.ts', ...(first ? ['M\ttools/blog/corrections.json'] : [])]);
    assert.deepEqual(pub.files.map((f) => `${f.change} ${f.path}`).sort(), [`changed ${folder}/post.html`, `removed ${folder}/pic-6-640.jpg`,
      `removed ${folder}/pic-6.jpg`, 'changed tests/blog.test.ts', ...(first ? ['changed tools/blog/corrections.json'] : [])].sort());
  } finally {
    done(b);
  }
});

test('blog desk publish: if main moves after the checks, "Open pull request" checks again on the new main first', async () => {
  const b = bench();
  try {
    newDraft(b);
    const { pub, done: finished } = check(b.setup, SLUG);
    await finished;
    const first = pub.base;
    // someone else's change lands on main
    const other = path.join(b.root, 'other');
    git(b.root, 'clone', '-q', b.origin, other);
    writeFileSync(path.join(other, 'NOTES.md'), 'a change on main\n');
    git(other, 'add', '-A');
    git(other, 'commit', '-q', '-m', 'meanwhile');
    git(other, 'push', '-q', 'origin', 'main');
    const moved = git(other, 'rev-parse', 'HEAD');
    await open(b.setup, pub);
    assert.equal(pub.state, 'opened', JSON.stringify(pub.steps));
    assert.notEqual(pub.base, first);
    assert.equal(pub.base, moved);
    assert.equal(git(b.origin, 'rev-parse', 'blog/the-desk-test-article^'), moved, 'the article sits on the main it was checked on');
    assert.equal(b.calls.filter((c) => c.cmd === 'blog test').length, 2, 'the blog test ran again');
  } finally {
    done(b);
  }
});

test('blog desk publish: the real blog test and the real Beuk editor, in a worktree of this checkout (no branch, nothing pushed)', async () => {
  const tmp = mkdtempSync(path.join(tmpdir(), 'desk-real-'));
  // the editor reads every cited page with --sources; a test reads none
  const offline: Run = (cmd, args, o) => runCommand(cmd, args.filter((a) => a !== '--sources'), o);
  const setup: Setup = { repo: REPO, run: offline, python: process.env.DESK_PYTHON || (process.platform === 'win32' ? 'python' : 'python3'),
    packages: REPO, tmp, today: () => '2026-12-08', env: process.env };
  const wt = await addWorktree(setup, 'HEAD');
  try {
    // a new article: best-llm's words under a new title, with its own pictures
    const blog = loadPublished(BLOG);
    const from = blog.bySlug.get('best-llm-skills-writing')!;
    const draft = path.join(tmp, draftFolder(SLUG));
    mkdirSync(draft);
    for (const f of readdirSync(from.dir).filter((x) => POST_FILE.test(x))) cpSync(path.join(from.dir, f), path.join(draft, f));
    writeFileSync(path.join(draft, 'post.html'), readFileSync(from.file, 'utf8').replace(/^title: .*$/m, 'title: The desk test article'));
    for (const f of ['thumb.jpg', 'thumb-640.jpg']) writeFileSync(path.join(draft, f), Buffer.concat([readFileSync(path.join(draft, f)), Buffer.from([0])]));
    const w = writeArticle(wt, draft, SLUG, '2026-12-08');
    assert.ok(!('refused' in w), JSON.stringify(w));
    // on best-llm's own day, which the draft kept: two on one day, so the blog test's one-a-day count becomes the
    // list of every article's date, and the real test has to take that list
    assert.equal(w.date, from.date);
    assert.match(readFileSync(path.join(wt, 'tests', 'blog.test.ts'), 'utf8'), new RegExp(`\\n {4}'${SLUG}': '${from.date}',\\n`));
    assert.deepEqual(contentChecks(wt), []);
    const t = await blogTests(setup, wt);
    assert.ok(t.passed, t.said);
    assert.match(t.said, /^(\d+) of \1 passed$/);
    const e = await beukEditor(setup, wt, w);
    assert.ok(e.ran, e.said);
    assert.ok(e.findings.length > 0 && e.findings.every((f) => f.check && !f.check.startsWith('skipped.') && typeof f.message === 'string'));
    assert.ok(e.skipped.some((s) => s.startsWith('sources:')), e.skipped.join(' | '));
  } finally {
    await removeWorktree(setup, wt);
    rmSync(tmp, { recursive: true, force: true, maxRetries: 5 });
  }
  assert.ok(!existsSync(wt));
  assert.ok(existsSync(path.join(REPO, 'node_modules', 'tsx')), 'the checkout\'s packages are where they were');
});

/** The desk on the bench: its drafts are the bench's, and its publishing uses the bench's stand-ins. */
async function deskOn(b: Bench) {
  const desk = await startDesk({ root: path.join(b.work, 'content', 'blog', 'en'), port: 0, publish: { run: b.setup.run, python: b.setup.python, today: b.setup.today, tmp: b.root } });
  const page = async (p: string) => {
    const r = await fetch(`${desk.base}${p}`);
    return { status: r.status, html: await r.text() };
  };
  const token = async () => /name="token" value="([0-9a-f]+)"/.exec((await page('/')).html)![1];
  const post = async (p: string, fields: Record<string, string>) => {
    const r = await fetch(`${desk.base}${p}`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: desk.base }, body: new URLSearchParams(fields).toString() });
    return { status: r.status, location: r.headers.get('location'), html: await r.text() };
  };
  /** the publish screen, once no step is running (it refreshes itself while one is) */
  const settled = async (slug: string) => {
    for (let i = 0; i < 240; i++) {
      const s = await page(`/publish/${slug}`);
      if (!s.html.includes('http-equiv="refresh"')) return s.html;
      await new Promise((r) => setTimeout(r, 250));
    }
    throw new Error('the publish screen kept running');
  };
  return { desk, page, post, token, settled };
}

test('blog desk publish screen: what goes in, the checks with their results, the findings, the pull request, the tile; then Open pull request', async () => {
  const b = bench();
  const d = await deskOn(b);
  try {
    // the new-article form asks for the published date; it suggests today, or the day after the newest article when
    // that is later (articles dated ahead of today keep one a day)
    const form = (await d.page('/new')).html;
    const suggested = b.setup.today() > NEXT ? b.setup.today() : NEXT;
    assert.ok(form.includes(`<label>Published date <span class="hint">the date the blog shows; it can be changed in the editor</span>\n<input name="date" type="date" required value="${suggested}" /></label>`), form);
    newDraft(b);
    const home = (await d.page('/')).html;
    assert.match(home, /<a class="btn small" href="\/publish\/the-desk-test-article">Publish…<\/a>/);
    // before the checks: the plan, and one thing to do
    const plan = (await d.page(`/publish/${SLUG}`)).html;
    assert.match(plan, /<h1>Publish “The desk test article”<\/h1>/);
    assert.ok(plan.includes(`becomes <code>content/blog/en/${NEW_FOLDER}/</code>`));
    assert.ok(plan.includes(`dated ${longDate(NEXT)}, its published date (set in the editor).`), plan);
    assert.equal(plan.includes('does not wait for'), NEXT > b.setup.today(), 'a word on the day it shows only for a date after today');
    assert.match(plan, /<code>blog\/the-desk-test-article<\/code>/);
    assert.match(plan, /Blog: The desk test article/);
    assert.match(plan, /<button class="btn" type="submit">Run the checks<\/button>/);
    assert.ok(!plan.includes('Open pull request'), 'nothing to open before the checks');
    assert.match(plan, /<iframe [^>]*src="\/tile\/the-desk-test-article"/);
    // the article's tile, as the blog index will show it: the newest, from the draft's own pictures
    const tile = (await d.page(`/tile/${SLUG}`)).html;
    assert.equal([...tile.matchAll(/<li class="tile/g)].length, 1);
    assert.ok(!tile.includes('<header') && !tile.includes('<footer'), "the tile alone: not the site's bar, the index's heading or the site's foot");
    assert.match(tile, /<li class="tile newest">\s*<a href="\/blog\/the-desk-test-article">/);
    const pic = /<img class="t-pic" src="([^"]+)"/.exec(tile)![1];
    assert.match(pic, /^\/draft\/the-desk-test-article\/thumb-640\.jpg/);
    assert.equal((await fetch(`${d.desk.base}${pic}`)).status, 200);
    assert.ok(tile.includes(longDate(NEXT)));
    // a form that is not the desk's is refused
    assert.equal((await d.post(`/publish/${SLUG}/check`, { token: 'nope' })).status, 403);
    // the checks
    const started = await d.post(`/publish/${SLUG}/check`, { token: await d.token() });
    assert.equal(started.status, 303);
    assert.equal(started.location, `/publish/${SLUG}`);
    const checked = await d.settled(SLUG);
    for (const name of ['Fetch main from GitHub', 'Make a clean copy of main', 'The blog’s content checks', 'The blog’s tests', 'The Beuk editor']) {
      assert.match(checked, new RegExp(`<li class="step passed"><span class="name">${name}</span>`), name);
    }
    assert.match(checked, /18 of 18 passed/);
    assert.ok(checked.includes(`<li class="change added"><code>content/blog/en/${NEW_FOLDER}/post.html</code>`));
    assert.match(checked, /<li class="change changed"><code>tests\/blog\.test\.ts<\/code>/);
    assert.match(checked, /<h3>voice\.hedge <span class="count">2<\/span><\/h3>/);
    assert.match(checked, /<a href="\/edit\/the-desk-test-article\?find=arguably%20the%20best" target="_blank">Open in editor<\/a>/);
    assert.match(checked, /Skipped: facts: no --original given/);
    assert.match(checked, /<pre class="pr-body">[^<]*Written in the blog desk: a new article/);
    assert.match(checked, /<button class="btn" type="submit">Open pull request<\/button>/);
    // open it
    assert.equal((await d.post(`/publish/${SLUG}/open`, { token: await d.token() })).status, 303);
    const opened = await d.settled(SLUG);
    assert.match(opened, /Pull request <a href="https:\/\/github\.com\/viklahan\/beuk\/pull\/999">#999<\/a> is open/);
    assert.ok(!opened.includes('Open pull request</button>'));
    assert.equal(git(b.origin, 'branch', '--list', 'blog/*').trim(), 'blog/the-desk-test-article');
    // the draft stays, marked
    assert.match((await d.page('/')).html, /In pull request #999/);
  } finally {
    await d.desk.close();
    done(b);
  }
});

test('blog desk publish screen: once the pull request is merged and on main, the desk offers to remove the draft, and only then removes it', async () => {
  const b = bench();
  const d = await deskOn(b);
  try {
    newDraft(b);
    const { pub, done: finished } = check(b.setup, SLUG);
    await finished;
    await open(b.setup, pub);
    assert.equal(pub.state, 'opened');
    const draft = path.join(b.work, 'content', 'blog', 'en', draftFolder(SLUG));
    // a desk started afresh reads the mark: in pull request #999, and not merged yet
    const marked = (await d.page(`/publish/${SLUG}`)).html;
    assert.match(marked, /In pull request <a href="https:\/\/github\.com\/viklahan\/beuk\/pull\/999">#999<\/a>/);
    assert.match(marked, /<button class="btn quiet" type="submit">See whether it is merged<\/button>/);
    const notYet = await d.post(`/publish/${SLUG}/merged`, { token: await d.token() });
    assert.match(notYet.html, /not merged yet/);
    assert.ok(!notYet.html.includes('Remove the draft'));
    assert.equal((await d.post(`/publish/${SLUG}/remove`, { token: await d.token() })).status, 409);
    assert.ok(existsSync(draft), 'the draft stays while its pull request is open');
    // merged on GitHub, but main does not have it yet: still not removed
    b.prState = 'MERGED';
    assert.equal((await d.post(`/publish/${SLUG}/remove`, { token: await d.token() })).status, 409);
    assert.ok(existsSync(draft));
    // merged, and on main
    git(b.origin, 'update-ref', 'refs/heads/main', 'refs/heads/blog/the-desk-test-article');
    const merged = await d.post(`/publish/${SLUG}/merged`, { token: await d.token() });
    assert.match(merged.html, /merged, and the article is on main/);
    assert.match(merged.html, /<button class="btn" type="submit">Remove the draft<\/button>/);
    const removed = await d.post(`/publish/${SLUG}/remove`, { token: await d.token() });
    assert.equal(removed.status, 303);
    assert.equal(removed.location, '/#drafts');
    assert.ok(!existsSync(draft), 'removed once a person clicked');
    assert.match((await d.page('/')).html, /No drafts yet\./);
  } finally {
    await d.desk.close();
    done(b);
  }
});

test('blog desk publish screen: a pull request closed without merging can be put aside, and the draft published again', async () => {
  const b = bench();
  const d = await deskOn(b);
  try {
    newDraft(b);
    const { pub, done: finished } = check(b.setup, SLUG);
    await finished;
    await open(b.setup, pub);
    const mark = path.join(b.work, 'content', 'blog', 'en', draftFolder(SLUG), '.desk-pr.json');
    // while it is open it stays
    assert.ok(!(await d.page(`/publish/${SLUG}`)).html.includes('Publish again'));
    assert.equal((await d.post(`/publish/${SLUG}/forget`, { token: await d.token() })).status, 409);
    assert.ok(existsSync(mark));
    // closed on GitHub without merging
    b.prState = 'CLOSED';
    const closed = await d.post(`/publish/${SLUG}/merged`, { token: await d.token() });
    assert.match(closed.html, /closed without being merged/);
    assert.match(closed.html, /<button class="btn" type="submit">Publish again<\/button>/);
    assert.equal((await d.post(`/publish/${SLUG}/forget`, { token: 'nope' })).status, 403);
    const forgot = await d.post(`/publish/${SLUG}/forget`, { token: await d.token() });
    assert.equal(forgot.status, 303);
    assert.equal(forgot.location, `/publish/${SLUG}`);
    assert.ok(!existsSync(mark), 'the mark goes');
    assert.ok(existsSync(path.join(b.work, 'content', 'blog', 'en', draftFolder(SLUG), 'post.html')), 'the draft stays');
    assert.match((await d.page(`/publish/${SLUG}`)).html, /<button class="btn" type="submit">Run the checks<\/button>/);
    assert.ok(!(await d.page('/')).html.includes('In pull request #999'));
  } finally {
    await d.desk.close();
    done(b);
  }
});

test('blog desk publish: a pull request gh could not open leaves a mark of the pushed branch, and GitHub is asked by the branch', async () => {
  const b = bench();
  const d = await deskOn(b);
  try {
    newDraft(b);
    b.ghFails = true;
    const { pub, done: finished } = check(b.setup, SLUG);
    await finished;
    await open(b.setup, pub);
    assert.equal(pub.state, 'failed');
    assert.match(pub.steps.find((s) => s.id === 'pr')!.said, /the branch is on GitHub, but the pull request could not be opened/);
    assert.equal(git(b.origin, 'branch', '--list', 'blog/*').trim(), 'blog/the-desk-test-article');
    const dir = path.join(b.work, 'content', 'blog', 'en', draftFolder(SLUG));
    const mark = JSON.parse(readFileSync(path.join(dir, '.desk-pr.json'), 'utf8'));
    assert.equal(mark.number, null);
    assert.equal(mark.branch, 'blog/the-desk-test-article');
    assert.match((await d.page('/')).html, /On GitHub as blog\/the-desk-test-article/);
    assert.match((await d.page(`/publish/${SLUG}`)).html, /<button class="btn quiet" type="submit">See whether it is merged<\/button>/);
    // no pull request on GitHub yet: said so
    b.prState = 'NONE';
    const none = await mergedState(b.setup, SLUG);
    assert.ok('said' in none && /blog\/the-desk-test-article/.test(none.said), JSON.stringify(none));
    // opened by hand on GitHub, then merged: asked by its branch, and the mark takes its number
    b.prState = 'MERGED';
    git(b.origin, 'update-ref', 'refs/heads/main', 'refs/heads/blog/the-desk-test-article');
    const m = await mergedState(b.setup, SLUG);
    assert.ok(!('said' in m) && m.state === 'MERGED' && m.onMain, JSON.stringify(m));
    assert.equal(b.calls.filter((c) => c.cmd === 'gh view').pop()!.args[2], 'blog/the-desk-test-article');
    assert.equal(JSON.parse(readFileSync(path.join(dir, '.desk-pr.json'), 'utf8')).number, 999);
    assert.deepEqual(await removeDraft(b.setup, SLUG), { removed: true });
  } finally {
    await d.desk.close();
    done(b);
  }
});

test('blog desk publish: an edit\'s draft is removed only once main has the article as its pull request left it', async () => {
  const b = bench();
  try {
    const en = path.join(b.work, 'content', 'blog', 'en');
    assert.equal(importToDraft(en, 'epub-happy-hour'), 'made');
    const dir = path.join(en, draftFolder('epub-happy-hour'));
    writeFileSync(path.join(dir, 'post.html'), readFileSync(path.join(dir, 'post.html'), 'utf8').replace('</p>', () => ' One more sentence.</p>'));
    const { pub, done: finished } = check(b.setup, 'epub-happy-hour');
    await finished;
    await open(b.setup, pub);
    assert.equal(pub.state, 'opened', JSON.stringify(pub.steps));
    // GitHub says merged, but main still has the article as it was: an edit's folder is always on main
    b.prState = 'MERGED';
    const kept = await removeDraft(b.setup, 'epub-happy-hour');
    assert.ok('said' in kept && /does not have/.test(kept.said), JSON.stringify(kept));
    assert.ok(existsSync(dir));
    git(b.origin, 'update-ref', 'refs/heads/main', 'refs/heads/blog/epub-happy-hour');
    assert.deepEqual(await removeDraft(b.setup, 'epub-happy-hour'), { removed: true });
  } finally {
    done(b);
  }
});

test('blog desk publish screen: two quick clicks on "Run the checks again" run them once', async () => {
  const b = bench();
  const d = await deskOn(b);
  try {
    newDraft(b);
    await d.post(`/publish/${SLUG}/check`, { token: await d.token() });
    await d.settled(SLUG);
    const token = await d.token();
    await Promise.all([d.post(`/publish/${SLUG}/check`, { token }), d.post(`/publish/${SLUG}/check`, { token })]);
    await d.settled(SLUG);
    assert.equal(git(b.work, 'worktree', 'list').split('\n').length, 2, 'the checkout and one copy of main');
    assert.equal(b.calls.filter((c) => c.cmd === 'blog test').length, 2, 'the checks, then the checks again once');
  } finally {
    await d.desk.close();
    done(b);
  }
});

test('blog desk publish: a "$" in the front matter is published, and shown on the tile, as written', async () => {
  const b = bench();
  const d = await deskOn(b);
  try {
    const dir = newDraft(b);
    const file = path.join(dir, 'post.html');
    const odd = "Covers that cost $$, $& and $` and $' too";
    writeFileSync(file, readFileSync(file, 'utf8').replace(/^title: .*$/m, () => `title: ${odd}`));
    const wt = await addWorktree(b.setup, 'main');
    try {
      const w = writeArticle(wt, dir, SLUG, b.setup.today());
      assert.ok(!('refused' in w), JSON.stringify(w));
      assert.equal(w.title, odd);
      const published = readFileSync(path.join(wt, 'content', 'blog', 'en', NEW_FOLDER, 'post.html'), 'utf8');
      assert.equal(published, readFileSync(file, 'utf8').replace(/^date: .*$/m, () => `date: ${NEXT}`), 'only the date changes');
    } finally {
      await removeWorktree(b.setup, wt);
    }
    const tile = (await d.page(`/tile/${SLUG}`)).html;
    assert.equal([...tile.matchAll(/<li class="tile/g)].length, 1);
    assert.ok(tile.includes('Covers that cost $$, $&amp; and $` and $&#39; too') || tile.includes("Covers that cost $$, $&amp; and $` and $' too"), 'the title as written');
  } finally {
    await d.desk.close();
    done(b);
  }
});

test('blog desk publish: the pull request names no local path and mentions no one', () => {
  const step = (id: string, state: Step['state'], said: string): Step => ({ id, name: id, state, said });
  const p: Publication = {
    slug: SLUG, title: 'Ask @writer', date: NEXT, folder: NEW_FOLDER, edit: false, files: [{ path: `content/blog/en/${NEW_FOLDER}/post.html`, change: 'added' }],
    branch: `blog/${SLUG}`, prTitle: 'Blog: Ask @writer', body: '', state: 'checked', base: null, stamp: '', worktree: null, pr: null,
    steps: [step('content', 'passed', ''), step('tests', 'passed', '18 of 18 passed'),
      step('editor', 'skipped', 'it could not run: Traceback File "C:\\Users\\someone\\AppData\\Local\\Temp\\blog-desk-1-ab\\tools\\blog\\editor\\beuk_editor.py", line 3 spawn C:/Users/someone/python.exe ENOENT')],
    findings: [{ check: 'voice.hedge', where: 'as @octocat said in octo/repo#12 and #7, see /home/someone/notes.txt', message: 'a hedge' }],
    editorSkipped: ['facts: could not read /Users/someone/Library/x.json', 'sources: file:///C:/Users/someone/x.html, https://example.com/a'],
  };
  const body = prBody(p);
  assert.doesNotMatch(body, /[A-Za-z]:[\\/](?![\\/])|\/(?:home|Users)\/|someone/, body);
  assert.match(body, /\(a local path\)/);
  assert.ok(body.includes('https://example.com/a'), 'a web address stays');
  assert.doesNotMatch(body, /@[A-Za-z0-9]/, 'no one is mentioned');
  assert.doesNotMatch(body, /#\d/, 'no issue is referred to');
  assert.ok(body.includes('as @\u200boctocat said'), 'the words stay, with the mention broken');
});

test('blog desk publish: a desk sweeps the copies of main a stopped desk left, never a running desk\'s', async () => {
  const b = bench();
  try {
    const live = await addWorktree(b.setup, 'main');
    const gone = execFileSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))'], { encoding: 'utf8' });
    const left = path.join(b.root, `blog-desk-${gone}-0123456789`);
    git(b.work, 'worktree', 'add', '-q', '--detach', left, 'main');
    const swept = await sweepWorktrees(b.setup);
    assert.deepEqual(swept.map((w) => path.resolve(w).toLowerCase()), [path.resolve(left).toLowerCase()]);
    assert.ok(existsSync(live), 'this desk\'s copy stays');
    assert.ok(!existsSync(left), 'the stopped desk\'s copy goes');
    await removeWorktree(b.setup, live);
  } finally {
    done(b);
  }
});

test('blog desk publish: removing its copy of main leaves the checkout\'s other worktrees alone', async () => {
  const b = bench();
  try {
    const other = path.join(b.root, 'elsewhere');
    git(b.work, 'worktree', 'add', '-q', '--detach', other, 'main');
    // its folder is away (an unplugged drive): git keeps its record until a person prunes it
    rmSync(other, { recursive: true, force: true, maxRetries: 5 });
    const wt = await addWorktree(b.setup, 'main');
    await removeWorktree(b.setup, wt);
    assert.match(git(b.work, 'worktree', 'list', '--porcelain'), /elsewhere/);
  } finally {
    done(b);
  }
});

test('blog desk publish: the blog test is asked for the spec reporter, which every Node the repo allows writes the same', async () => {
  let args: string[] = [];
  const run: Run = async (_cmd, a) => {
    args = a;
    return { code: 0, out: 'ℹ tests 3\nℹ pass 3\nℹ fail 0\n', err: '' };
  };
  const t = await blogTests({ repo: REPO, run, python: '', packages: REPO, tmp: tmpdir(), today: () => NEXT, env: process.env }, REPO);
  assert.ok(t.passed, t.said);
  assert.ok(args.includes('--test-reporter=spec'), args.join(' '));
});
