/* The blog desk's publish (tools/blogeditor.spec 5, slice 3): what it writes into tests/blog.test.ts and
   tools/blog/corrections.json, on the files as they are. Each place a post has to be entered is found by its own
   words; a place that is not there stops the publish with its name. The expectations are read from main as it
   stands (its newest article, its counts, its lists), so an article the desk publishes does not turn them red. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { parsePost, type BlogContent, type BlogPost } from '../src/blog/content.js';
import { longDate } from '../tools/blog/desk/publish.js';
import { loadPublished } from '../tools/blog/desk/store.js';
import { lit, newestFirst, nextDay, numberWords, strings, writeTestEntries, type Publishing } from '../tools/blog/desk/testfile.js';

const REPO = path.resolve(import.meta.dirname, '..');
const BLOG = path.join(REPO, 'content', 'blog', 'en');
const TEST = readFileSync(path.join(REPO, 'tests', 'blog.test.ts'), 'utf8');
const CORRECTIONS = readFileSync(path.join(REPO, 'tools', 'blog', 'corrections.json'), 'utf8');
const NEWEST = newestFirst(loadPublished(BLOG).posts)[0];
/** The day publishing gives a new article (the day after main's newest), and the day after it: these tests' today. */
const NEXT = nextDay(NEWEST.date);
const TODAY = nextDay(NEXT);
/** The note marks main's articles keep, as the blog test counts them. */
const ON_MAIN = Number(/assert\.equal\(notes, (\d+),/.exec(TEST)![1]);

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
/** The one line of the blog test that `re` matches. */
function line(re: RegExp): string {
  const all = TEST.split('\n').filter((l) => re.test(l));
  assert.equal(all.length, 1, `one line of tests/blog.test.ts matches ${re}`);
  return all[0];
}
/** What an edit of `slug` changes in the test's record of corrected and rewritten articles, as corrections.json
 *  stands: an article already rewritten changes nothing there. */
function bookkeeping(slug: string, today: string): { removed: string[]; added: string[] } {
  const c = JSON.parse(CORRECTIONS) as Record<string, unknown> & { _rewritten?: Record<string, string> };
  if (c._rewritten && slug in c._rewritten) return { removed: [], added: [] };
  const live = Object.keys(c).filter((k) => !k.startsWith('_'));
  const out = {
    removed: [line(/^ {2}assert\.deepEqual\(rewritten, \[/)],
    added: [`  assert.deepEqual(rewritten, [${[...Object.keys(c._rewritten ?? {}), slug].map(lit).join(', ')}]);`],
  };
  if (Array.isArray(c[slug])) {
    out.removed.push(`  assert.equal(slugs.length, ${live.length});`);
    out.added.push(`  // ${live.length - 1} since ${slug} was edited in the blog desk (${today}): its corrections are on record under "_absorbed".`,
      `  assert.equal(slugs.length, ${live.length - 1});`);
  }
  return out;
}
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
  const post = as(blog, 'best-llm-skills-writing', 'the-desk-test-article', NEXT);
  const w = writeTestEntries(TEST, CORRECTIONS, { post, was: null, blog, today: TODAY });
  assert.ok('test' in w, JSON.stringify(w));
  assert.equal(w.corrections, null, 'corrections.json is for edits only');
  const placed = TEST.slice(TEST.indexOf("    'best-llm-skills-writing': [\n"));
  const entry = placed.slice(0, placed.indexOf('\n    ],\n') + 7).split('\n').slice(1);
  const total = blog.posts.reduce((n, p) => n + marks(p), 0);
  assert.equal(total, ON_MAIN, 'the count on main, as the test has it');
  const n = blog.posts.length;
  const anchor = line(/^ {2}\/\/ One a day, /);
  const oldest = line(/^ {2}assert\.equal\(day\(\d+\), /);
  const noted = line(/^ {2}assert\.deepEqual\(noted, \[/);
  const tile = line(/<li class="tile newest">/);
  // best-llm's stamp caption, from the line of the table that holds it (several posts share a line)
  const stamp = /'best-llm-skills-writing': ('(?:[^'\\]|\\.)*'|"[^"]*"|null),/.exec(line(/^ {4}'best-llm-skills-writing': (?:'|"|null)/))![1];
  const [y, m, d] = NEXT.split('-').map(Number);
  const { removed, added } = diff(TEST, w.test);
  same(removed, [
    `test('blog content: the ${numberWords(n)} articles, newest first, whole', () => {`,
    anchor,
    line(/^ {2}const day = \(k: number\) =>/),
    oldest,
    noted,
    tile,
    line(/^ {2}assert\.equal\(notes, \d+,/),
  ]);
  same(added, [
    "  'the-desk-test-article',",
    `test('blog content: the ${numberWords(n + 1)} articles, newest first, whole', () => {`,
    anchor.replace(/(One a day, )\d{1,2} [A-Z][a-z]+/, `$1${longDate(NEXT).replace(/ \d{4}$/, '')}`),
    `  const day = (k: number) => new Date(Date.UTC(${y}, ${m - 1}, ${d} - k)).toISOString().slice(0, 10);`,
    oldest.replace(/day\(\d+\)/, `day(${n})`),
    `    'the-desk-test-article': ${stamp},`,
    noted.replace('[', "['the-desk-test-article', "),
    "    'the-desk-test-article': [",
    ...entry, // its pictures' lines, as best-llm's, and its closing "],"
    tile.replace(NEWEST.slug, 'the-desk-test-article'),
    `  // ${ON_MAIN + marks(post)} since the-desk-test-article was published from the blog desk (${TODAY}: ${marks(post)} marks).`,
    `  assert.equal(notes, ${ON_MAIN + marks(post)}, 'the marks the stored articles keep and the page leaves out (${TODAY})');`,
  ], 'each place once');
  assert.equal(w.test.split("    'the-desk-test-article': [\n").length, 2);
  assert.ok(w.test.includes(`const SLUGS_NEWEST_FIRST = [\n  'the-desk-test-article',\n  '${NEWEST.slug}',`));
  assert.ok(base.pictures.length > 0);
});

test('blog desk publish: an edited article goes on the importer\'s rewritten list, with its corrections kept on record', () => {
  const blog = loadPublished(BLOG);
  const before = JSON.parse(CORRECTIONS);
  // a post the importer still corrects, with a note mark to take out
  const was = newestFirst(blog.posts).find((p) => Array.isArray(before[p.slug]) && before[p.slug].length > 0 && marks(p) > 0)!;
  assert.ok(was, 'main has a post with live corrections and a note mark');
  const post = as(blog, was.slug, was.slug, was.date, (t) => {
    const mark = /<sup><a href="#s\d+">\d+<\/a><\/sup>|<a href="#s\d+"><sup>\[\d+\]<\/sup><\/a>|<sup><a href="#s\d+">\[\d+\]<\/a><\/sup>/.exec(t)![0];
    return t.replace(mark, () => '');
  });
  assert.equal(marks(post), marks(was) - 1);
  const w = writeTestEntries(TEST, CORRECTIONS, { post, was, blog, today: TODAY });
  assert.ok('test' in w && w.corrections, JSON.stringify(w));
  const after = JSON.parse(w.corrections);
  assert.equal(after._rewritten[was.slug], `edited in the blog desk, ${TODAY}`);
  assert.deepEqual(after._absorbed[was.slug], before[was.slug], 'its corrections, on record under _absorbed');
  assert.ok(!(was.slug in after), 'no live corrections for it: the importer leaves it alone');
  // written as the file is written: the file is JSON.stringify's, two spaces and a closing newline
  assert.equal(CORRECTIONS, `${JSON.stringify(before, null, 2)}\n`, 'corrections.json as it stands');
  assert.equal(w.corrections, `${JSON.stringify(after, null, 2)}\n`);
  const book = bookkeeping(was.slug, TODAY);
  const { removed, added } = diff(TEST, w.test);
  same(removed, [...book.removed, line(/^ {2}assert\.equal\(notes, \d+,/)]);
  same(added, [
    ...book.added,
    `  // ${ON_MAIN - 1} since ${was.slug} was edited in the blog desk (${TODAY}: ${marks(post)} marks, ${marks(was)} before).`,
    `  assert.equal(notes, ${ON_MAIN - 1}, 'the marks the stored articles keep and the page leaves out (${TODAY})');`,
  ]);
  // edited again once that is merged: it is on the list already, and nothing about the list changes
  const again = writeTestEntries(w.test, w.corrections, { post, was: post, blog: merged(blog, post), today: nextDay(TODAY) });
  assert.ok('test' in again, JSON.stringify(again));
  assert.equal(again.corrections, w.corrections);
  assert.equal(again.test, w.test);
});

test('blog desk publish: an edited caption is changed where the test has it, and only there', () => {
  const blog = loadPublished(BLOG);
  // a caption the test quotes on a line of its own, as the post's page writes it
  const [was, old] = newestFirst(blog.posts).flatMap((p) => p.pictures.map((x) => [p, x.caption] as const))
    .find(([p, c]) => c && TEST.includes(`        ${lit(c)},\n`) && readFileSync(p.file, 'utf8').includes(`<figcaption>${c}</figcaption>`))!;
  assert.ok(was && old, 'main has a caption the test quotes');
  const post = as(blog, was.slug, was.slug, was.date,
    (t) => t.replace(`<figcaption>${old}</figcaption>`, () => '<figcaption>The Times kept it for 40 years.</figcaption>'));
  const w = writeTestEntries(TEST, CORRECTIONS, { post, was, blog, today: TODAY });
  assert.ok('test' in w, JSON.stringify(w));
  const book = bookkeeping(was.slug, TODAY);
  const { removed, added } = diff(TEST, w.test);
  // the caption's line, and the rest is the edit's own: the rewritten list and the count of corrected posts
  same(removed, [`        ${lit(old!)},`, ...book.removed]);
  same(added, ["        'The Times kept it for 40 years.',", ...book.added]);
});

test('blog desk publish: a place the test file does not have, or a picture it cannot name, stops the publish in words', () => {
  const blog = loadPublished(BLOG);
  const post = as(blog, 'best-llm-skills-writing', 'the-desk-test-article', NEXT);
  const go = (test: string, p: BlogPost = post, o: Partial<Publishing> = {}) => writeTestEntries(test, CORRECTIONS, { post: p, was: null, blog, today: TODAY, ...o });
  const refused = (w: ReturnType<typeof go>) => ('refused' in w ? w.refused.join(' | ') : 'written');
  assert.match(refused(go(TEST.replace('const SLUGS_NEWEST_FIRST = [', 'const SLUGS = ['))),
    /^tests\/blog\.test\.ts has no list SLUGS_NEWEST_FIRST where publishing enters a post/);
  assert.match(refused(go(TEST.replace(`assert.equal(notes, ${ON_MAIN},`, `assert.equal(notes, ${ON_MAIN * 10},`))),
    new RegExp(`counts ${ON_MAIN * 10} note marks; main's articles keep ${ON_MAIN}`));
  // the article that is published already goes in as an edit
  assert.match(refused(go(TEST, as(blog, 'best-llm-skills-writing', 'best-llm-skills-writing', NEXT))), /best-llm-skills-writing is published already: it goes in as an edit/);
  // a picture right after a heading: no table of the test can name its place
  const atHeading = as(blog, 'best-llm-skills-writing', 'the-desk-test-article', NEXT, (t) => {
    const pic = /^<figure class="pic">.*$/m.exec(t)![0];
    return t.replace(`${pic}\n`, '').replace(/(\n<h2>[^\n]*<\/h2>\n)/, (h) => `${h}${pic}\n`);
  });
  assert.match(refused(go(TEST, atHeading)), /pic-1\.jpg stands right after a heading: the blog's test can name a picture's place only after a paragraph or a list/);
  // an edit keeps its date and its address
  const was = blog.bySlug.get('epub-happy-hour')!;
  assert.match(refused(go(TEST, as(blog, 'epub-happy-hour', 'epub-happy-hour', NEXT), { was })), /keeps its date/);
});

/** The values of the list or table that starts at `open` in the test text, in order (a table's keys and values). */
function listed(t: string, open: string, close: string): string[] {
  const from = t.indexOf(open);
  assert.ok(from >= 0, `the test text has ${open.trim()}`);
  return strings(t.slice(from + open.length, t.indexOf(close, from + open.length))).map((s) => s.value);
}
const DATES_OPEN = '  const DATES: Record<string, string> = {\n';
/** The blog as main has it once `post`, a new article, is merged. */
function added(blog: BlogContent, post: BlogPost): BlogContent {
  const posts = [...blog.posts, post];
  return { ...blog, posts, bySlug: new Map(posts.map((p) => [p.slug, p])) };
}

test('blog desk publish: a new article on a day of its own: the one-a-day count becomes the list of every article\'s date', () => {
  const blog = loadPublished(BLOG);
  // two days after the newest, where one a day gives one
  const post = as(blog, 'best-llm-skills-writing', 'the-desk-test-article', TODAY);
  const w = writeTestEntries(TEST, CORRECTIONS, { post, was: null, blog, today: TODAY });
  assert.ok('test' in w, JSON.stringify(w));
  const order = newestFirst([...blog.posts, post]);
  // the formula and its count go; in their place each article's date, newest first, one line each, held to the list
  assert.ok(!w.test.includes('const day = (k: number)'), 'no formula');
  assert.doesNotMatch(w.test, /assert\.equal\(day\(\d+\), /);
  assert.ok(w.test.includes([DATES_OPEN.trimEnd(), ...order.map((p) => `    ${lit(p.slug)}: '${p.date}',`), '  };',
    '  assert.deepEqual(Object.keys(DATES), SLUGS_NEWEST_FIRST);',
    '  assert.deepEqual(blog.posts.map((p) => p.date), SLUGS_NEWEST_FIRST.map((s) => DATES[s]));'].join('\n')), 'the dates, in the formula\'s place');
  assert.ok(!w.test.includes('// One a day, '), 'its comment goes with it');
  // the rest as for any new article: the newest, so its tile is the newest
  assert.deepEqual(listed(w.test, 'const SLUGS_NEWEST_FIRST = [\n', '];'), order.map((p) => p.slug));
  assert.ok(w.test.includes(line(/<li class="tile newest">/).replace(NEWEST.slug, 'the-desk-test-article')));
  assert.ok(w.test.includes(`test('blog content: the ${numberWords(blog.posts.length + 1)} articles, newest first, whole'`));
});

test('blog desk publish: two articles on one day go by address, and the list of dates takes each new one in its place', () => {
  const blog = loadPublished(BLOG);
  // on the day of an article in the middle of the list, and after it by address
  const mid = newestFirst(blog.posts)[5];
  const post = as(blog, 'best-llm-skills-writing', 'zz-desk-test-article', mid.date);
  const w = writeTestEntries(TEST, CORRECTIONS, { post, was: null, blog, today: TODAY });
  assert.ok('test' in w, JSON.stringify(w));
  const order = newestFirst([...blog.posts, post]);
  assert.equal(order[order.findIndex((p) => p.slug === mid.slug) + 1].slug, 'zz-desk-test-article');
  assert.deepEqual(listed(w.test, 'const SLUGS_NEWEST_FIRST = [\n', '];'), order.map((p) => p.slug));
  assert.deepEqual(listed(w.test, DATES_OPEN, '\n  };'), order.flatMap((p) => [p.slug, p.date]));
  assert.ok(w.test.includes(line(/<li class="tile newest">/)), 'not the newest: the newest tile stays');
  // a second new article, on the list main has once the first is merged: one more line in it, and none changed
  const second = as(blog, 'best-llm-skills-writing', 'a-second-desk-article', NEXT);
  const again = writeTestEntries(w.test, CORRECTIONS, { post: second, was: null, blog: added(blog, post), today: TODAY });
  assert.ok('test' in again, JSON.stringify(again));
  const { removed, added: gained } = diff(w.test, again.test);
  const dated = /^ {4}'[a-z0-9-]+': '\d{4}-\d{2}-\d{2}',$/;
  assert.deepEqual(removed.filter((l) => dated.test(l)), []);
  assert.deepEqual(gained.filter((l) => dated.test(l)), [`    'a-second-desk-article': '${NEXT}',`]);
  assert.deepEqual(listed(again.test, DATES_OPEN, '\n  };'), newestFirst([...blog.posts, post, second]).flatMap((p) => [p.slug, p.date]));
});

test('blog desk publish: an edit that changes nothing changes nothing in the blog test, for every published post', () => {
  const blog = loadPublished(BLOG);
  for (const p of blog.posts) {
    const w = writeTestEntries(TEST, CORRECTIONS, { post: p, was: p, blog, today: TODAY });
    assert.ok('test' in w, `${p.slug}: ${JSON.stringify(w)}`);
    // only the importer's record of rewritten articles may change; every other line stays, in its place
    const book = bookkeeping(p.slug, TODAY);
    const rest = (t: string, drop: string[]) => t.split('\n').filter((l) => !drop.includes(l));
    assert.deepEqual(rest(w.test, book.added), rest(TEST, book.removed), p.slug);
  }
});

test('blog desk publish: strings are written as the test file writes them, an apostrophe in double quotes', () => {
  assert.deepEqual(['plain', "you can't", 'a "quote"', `both ' and "`, 'back\\slash'].map(lit),
    ["'plain'", '"you can\'t"', '\'a "quote"\'', `'both \\' and "'`, "'back\\\\slash'"]);
  assert.deepEqual(strings(`  'one', "can't", // it's a comment\n  'it\\'s', 'https://a.b/c'`).map((s) => s.value), ['one', "can't", "it's", 'https://a.b/c']);
  // a new article whose picture's heading holds an apostrophe
  const blog = loadPublished(BLOG);
  const post = as(blog, 'best-llm-skills-writing', 'the-desk-test-article', NEXT,
    (t) => t.replace('<h2>Why “best” keeps moving</h2>', "<h2>Why “best” won't sit still</h2>"));
  const w = writeTestEntries(TEST, CORRECTIONS, { post, was: null, blog, today: TODAY });
  assert.ok('test' in w, JSON.stringify(w));
  assert.ok(w.test.includes(`      ['pic-1.jpg', 1600, 873, "Why “best” won't sit still"],`));
});
