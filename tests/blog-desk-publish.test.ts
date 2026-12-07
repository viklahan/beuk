/* The blog desk's publish (tools/blogeditor.spec 5, slice 3): what it writes into tests/blog.test.ts and
   tools/blog/corrections.json, on the files as they are. Each place a post has to be entered is found by its own
   words; a place that is not there stops the publish with its name. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { parsePost, type BlogContent, type BlogPost } from '../src/blog/content.js';
import { loadPublished } from '../tools/blog/desk/store.js';
import { lit, numberWords, strings, writeTestEntries, type Publishing } from '../tools/blog/desk/testfile.js';

const REPO = path.resolve(import.meta.dirname, '..');
const BLOG = path.join(REPO, 'content', 'blog', 'en');
const TEST = readFileSync(path.join(REPO, 'tests', 'blog.test.ts'), 'utf8');
const CORRECTIONS = readFileSync(path.join(REPO, 'tools', 'blog', 'corrections.json'), 'utf8');

/** A published post's text, changed by `change`, read as the post at <date>-<slug> (its pictures from its own folder). */
function as(blog: BlogContent, from: string, slug: string, date: string, change: (t: string) => string = (t) => t): BlogPost {
  const p = blog.bySlug.get(from)!;
  const text = change(readFileSync(p.file, 'utf8').replace(/^date: .*$/m, `date: ${date}`));
  return parsePost(text, p.file, `${date}-${slug}`, p.dir);
}

/** The lines `after` lost and the lines it gained, as multisets (a moved line counts as neither). */
function diff(before: string, after: string): { removed: string[]; added: string[] } {
  const count = (t: string) => t.split('\n').reduce((m, l) => m.set(l, (m.get(l) ?? 0) + 1), new Map<string, number>());
  const a = count(before);
  const b = count(after);
  const less = (x: Map<string, number>, y: Map<string, number>) => [...x].flatMap(([l, n]) => Array(Math.max(0, n - (y.get(l) ?? 0))).fill(l));
  return { removed: less(a, b).sort(), added: less(b, a).sort() };
}
/** The lines, as diff gives them: in no particular order. */
const same = (got: string[], want: string[], why?: string) => assert.deepEqual(got, [...want].sort(), why);
/** The blog as main has it once `post` is merged. */
function merged(blog: BlogContent, post: BlogPost): BlogContent {
  const posts = blog.posts.map((p) => (p.slug === post.slug ? post : p));
  return { ...blog, posts, bySlug: new Map(posts.map((p) => [p.slug, p])) };
}
const marks = (p: BlogPost) => [...p.body.slice(0, p.body.indexOf('<section class="sources">')).matchAll(/<a href="#(s\d+)">([\s\S]*?)<\/a>/g)].length;

test('blog desk publish: the numbers in words, as the test names its articles', () => {
  assert.deepEqual([1, 9, 13, 20, 26, 27, 40, 99, 100, 101, 342].map(numberWords),
    ['one', 'nine', 'thirteen', 'twenty', 'twenty-six', 'twenty-seven', 'forty', 'ninety-nine', 'one hundred', 'one hundred and one', 'three hundred and forty-two']);
});

test('blog desk publish: a new article is entered in every place the blog test keeps its posts, and nowhere else', () => {
  const blog = loadPublished(BLOG);
  const base = blog.bySlug.get('best-llm-skills-writing')!;
  const post = as(blog, 'best-llm-skills-writing', 'the-desk-test-article', '2026-12-07');
  const w = writeTestEntries(TEST, CORRECTIONS, { post, was: null, blog, today: '2026-12-08' });
  assert.ok('test' in w, JSON.stringify(w));
  assert.equal(w.corrections, null, 'corrections.json is for edits only');
  const placed = TEST.slice(TEST.indexOf("    'best-llm-skills-writing': [\n"));
  const entry = placed.slice(0, placed.indexOf('\n    ],\n') + 7).split('\n').slice(1);
  const total = blog.posts.reduce((n, p) => n + marks(p), 0);
  assert.equal(total, 728, 'the count on main, as the test has it');
  const { removed, added } = diff(TEST, w.test);
  same(removed, [
    "test('blog content: the twenty-six articles, newest first, whole', () => {",
    "  // One a day, 6 December back to 11 November, on their folders' dates (V, 2026-12-06).",
    '  const day = (k: number) => new Date(Date.UTC(2026, 11, 6 - k)).toISOString().slice(0, 10);',
    "  assert.equal(day(25), '2026-11-11');",
    "  assert.deepEqual(noted, ['best-llm-skills-writing', 'arc-team', 'free-vs-paid-tools', 'pre-launch-checklist', 'too-late-after-45',",
    '    assert.match(index.html, /<li class="tile newest">\\s*<a href="\\/blog\\/the-most-overused-book-fonts">/);',
    "  assert.equal(notes, 728, 'the marks the stored articles keep and the page leaves out (2026-12-06)');",
  ]);
  same(added, [
    "  'the-desk-test-article',",
    "test('blog content: the twenty-seven articles, newest first, whole', () => {",
    "  // One a day, 7 December back to 11 November, on their folders' dates (V, 2026-12-06).",
    '  const day = (k: number) => new Date(Date.UTC(2026, 11, 7 - k)).toISOString().slice(0, 10);',
    "  assert.equal(day(26), '2026-11-11');",
    "    'the-desk-test-article': 'Bound and checked at Beuk Studio Press.',",
    "  assert.deepEqual(noted, ['the-desk-test-article', 'best-llm-skills-writing', 'arc-team', 'free-vs-paid-tools', 'pre-launch-checklist', 'too-late-after-45',",
    "    'the-desk-test-article': [",
    ...entry, // its pictures' lines, as best-llm's, and its closing "],"
    '    assert.match(index.html, /<li class="tile newest">\\s*<a href="\\/blog\\/the-desk-test-article">/);',
    `  // ${728 + marks(post)} since the-desk-test-article was published from the blog desk (2026-12-08: ${marks(post)} marks).`,
    `  assert.equal(notes, ${728 + marks(post)}, 'the marks the stored articles keep and the page leaves out (2026-12-08)');`,
  ], 'each place once');
  assert.equal(w.test.split("    'the-desk-test-article': [\n").length, 2);
  assert.ok(w.test.includes("const SLUGS_NEWEST_FIRST = [\n  'the-desk-test-article',\n  'the-most-overused-book-fonts',"));
  assert.equal(base.pictures.length, 5);
});

test('blog desk publish: an edited article goes on the importer\'s rewritten list, with its corrections kept on record', () => {
  const blog = loadPublished(BLOG);
  const was = blog.bySlug.get('epub-happy-hour')!;
  // one note mark out of the text
  const post = as(blog, 'epub-happy-hour', 'epub-happy-hour', was.date, (t) => {
    const mark = /<sup><a href="#s\d+">\d+<\/a><\/sup>|<a href="#s\d+"><sup>\[\d+\]<\/sup><\/a>|<sup><a href="#s\d+">\[\d+\]<\/a><\/sup>/.exec(t)![0];
    return t.replace(mark, '');
  });
  assert.equal(marks(post), marks(was) - 1);
  const w = writeTestEntries(TEST, CORRECTIONS, { post, was, blog, today: '2026-12-08' });
  assert.ok('test' in w && w.corrections, JSON.stringify(w));
  const before = JSON.parse(CORRECTIONS);
  const after = JSON.parse(w.corrections);
  assert.ok(Array.isArray(before['epub-happy-hour']) && before['epub-happy-hour'].length > 0);
  assert.equal(after._rewritten['epub-happy-hour'], 'edited in the blog desk, 2026-12-08');
  assert.deepEqual(after._absorbed['epub-happy-hour'], before['epub-happy-hour'], 'its corrections, on record under _absorbed');
  assert.ok(!('epub-happy-hour' in after), 'no live corrections for it: the importer leaves it alone');
  assert.equal(w.corrections, `${JSON.stringify(after, null, 2)}\n`, 'written as the file is written');
  const { removed, added } = diff(TEST, w.test);
  same(removed, [
    '  assert.equal(slugs.length, 23);',
    "  assert.deepEqual(rewritten, ['passive-income-digital-publishing', 'too-late-after-45']);",
    "  assert.equal(notes, 728, 'the marks the stored articles keep and the page leaves out (2026-12-06)');",
  ]);
  same(added, [
    '  // 22 since epub-happy-hour was edited in the blog desk (2026-12-08): its corrections are on record under "_absorbed".',
    '  assert.equal(slugs.length, 22);',
    "  assert.deepEqual(rewritten, ['passive-income-digital-publishing', 'too-late-after-45', 'epub-happy-hour']);",
    `  // 727 since epub-happy-hour was edited in the blog desk (2026-12-08: ${marks(post)} marks, ${marks(was)} before).`,
    "  assert.equal(notes, 727, 'the marks the stored articles keep and the page leaves out (2026-12-08)');",
  ]);
  // edited again once that is merged: it is on the list already, and nothing about the list changes
  const again = writeTestEntries(w.test, w.corrections, { post, was: post, blog: merged(blog, post), today: '2026-12-09' });
  assert.ok('test' in again, JSON.stringify(again));
  assert.equal(again.corrections, w.corrections);
  assert.equal(again.test, w.test);
});

test('blog desk publish: an edited caption is changed where the test has it, and only there', () => {
  const blog = loadPublished(BLOG);
  const was = blog.bySlug.get('the-most-overused-book-fonts')!;
  const old = 'Times New Roman was commissioned for a newspaper, and it still behaves like one.';
  const post = as(blog, 'the-most-overused-book-fonts', 'the-most-overused-book-fonts', was.date,
    (t) => t.replace(`<figcaption>${old}</figcaption>`, '<figcaption>The Times kept it for 40 years.</figcaption>'));
  assert.notEqual(post.pictures[1].caption, was.pictures[1].caption);
  const w = writeTestEntries(TEST, CORRECTIONS, { post, was, blog, today: '2026-12-08' });
  assert.ok('test' in w, JSON.stringify(w));
  const { removed, added } = diff(TEST, w.test);
  assert.ok(removed.includes(`        '${old}',`), removed.join('\n'));
  assert.ok(added.includes("        'The Times kept it for 40 years.',"), added.join('\n'));
  // the rest is the edit's own: the rewritten list and the count of corrected posts
  same(removed.filter((l) => !l.includes(old)), ['  assert.equal(slugs.length, 23);',
    "  assert.deepEqual(rewritten, ['passive-income-digital-publishing', 'too-late-after-45']);"]);
  assert.equal(added.length, 4);
});

test('blog desk publish: a place the test file does not have, or a picture it cannot name, stops the publish in words', () => {
  const blog = loadPublished(BLOG);
  const post = as(blog, 'best-llm-skills-writing', 'the-desk-test-article', '2026-12-07');
  const go = (test: string, p: BlogPost = post, o: Partial<Publishing> = {}) => writeTestEntries(test, CORRECTIONS, { post: p, was: null, blog, today: '2026-12-08', ...o });
  const refused = (w: ReturnType<typeof go>) => ('refused' in w ? w.refused.join(' | ') : 'written');
  assert.match(refused(go(TEST.replace('const SLUGS_NEWEST_FIRST = [', 'const SLUGS = ['))),
    /^tests\/blog\.test\.ts has no list SLUGS_NEWEST_FIRST where publishing enters a post/);
  assert.match(refused(go(TEST.replace("assert.equal(notes, 728,", 'assert.equal(notes, 7280,'))), /counts 7280 note marks; main's articles keep 728/);
  // one a day: a new article is dated the day after the newest
  assert.match(refused(go(TEST, as(blog, 'best-llm-skills-writing', 'the-desk-test-article', '2026-12-09'))),
    /one a day: the-desk-test-article is dated 2026-12-09; the newest article is dated 2026-12-06, so it must be dated 2026-12-07/);
  // a picture right after a heading: no table of the test can name its place
  const atHeading = as(blog, 'best-llm-skills-writing', 'the-desk-test-article', '2026-12-07', (t) => {
    const pic = /^<figure class="pic">.*$/m.exec(t)![0];
    return t.replace(`${pic}\n`, '').replace(/(\n<h2>[^\n]*<\/h2>\n)/, `$1${pic}\n`);
  });
  assert.match(refused(go(TEST, atHeading)), /pic-1\.jpg stands right after a heading: the blog's test can name a picture's place only after a paragraph or a list/);
  // an edit keeps its date and its address
  const was = blog.bySlug.get('epub-happy-hour')!;
  assert.match(refused(go(TEST, as(blog, 'epub-happy-hour', 'epub-happy-hour', '2026-12-07'), { was })), /keeps its date/);
});

test('blog desk publish: an edit that changes nothing changes nothing in the blog test, for every published post', () => {
  const blog = loadPublished(BLOG);
  const listed = ["  assert.deepEqual(rewritten, ['passive-income-digital-publishing', 'too-late-after-45']);", '  assert.equal(slugs.length, 23);'];
  for (const p of blog.posts) {
    const w = writeTestEntries(TEST, CORRECTIONS, { post: p, was: p, blog, today: '2026-12-08' });
    assert.ok('test' in w, `${p.slug}: ${JSON.stringify(w)}`);
    const { removed } = diff(TEST, w.test);
    // only the importer's list of rewritten articles (and the count of corrected ones) may change
    assert.deepEqual(removed.filter((l) => !listed.includes(l)), [], p.slug);
  }
});

test('blog desk publish: strings are written as the test file writes them, an apostrophe in double quotes', () => {
  assert.deepEqual(['plain', "you can't", 'a "quote"', `both ' and "`, 'back\\slash'].map(lit),
    ["'plain'", '"you can\'t"', '\'a "quote"\'', `'both \\' and "'`, "'back\\\\slash'"]);
  assert.deepEqual(strings(`  'one', "can't", // it's a comment\n  'it\\'s', 'https://a.b/c'`).map((s) => s.value), ['one', "can't", "it's", 'https://a.b/c']);
  // a new article whose picture's heading holds an apostrophe
  const blog = loadPublished(BLOG);
  const post = as(blog, 'best-llm-skills-writing', 'the-desk-test-article', '2026-12-07',
    (t) => t.replace('<h2>Why “best” keeps moving</h2>', "<h2>Why “best” won't sit still</h2>"));
  const w = writeTestEntries(TEST, CORRECTIONS, { post, was: null, blog, today: '2026-12-08' });
  assert.ok('test' in w, JSON.stringify(w));
  assert.ok(w.test.includes(`      ['pic-1.jpg', 1600, 873, "Why “best” won't sit still"],`));
});
