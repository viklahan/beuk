import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { checkBlogContent, loadBlogContent, pictureVersion, type BlogContent, type BlogPost } from '../src/blog/content.js';
import { longDate, quotesPrices } from '../src/blog/render.js';
import { createTestDb, startTestServer } from './helpers.js';

/* The Beuk Blog (V, 2026-12-03: "start a new /blog link and add some blog
   posts"): content/blog/en, brought in word for word by
   tools/blog/import_post.py, served at /blog in the site's own look. */

async function getPage(base: string, p: string, redirect: RequestRedirect = 'follow') {
  const res = await fetch(`${base}${p}`, { redirect });
  return { status: res.status, html: await res.text(), headers: res.headers };
}

// Two articles on one day go in the order of their addresses.
const SLUGS_NEWEST_FIRST = [
  'best-llm-skills-writing', 'epub-happy-hour', 'arc-team', 'word-copy-paste',
  'epub-pdf-mobi', 'too-late-after-45', 'free-vs-paid-tools', 'what-beta-readers-look-for',
  'cost-to-self-publish', 'pre-launch-checklist', 'traditional-vs-indie',
];

test('blog content: the eleven articles, newest first, whole', () => {
  const blog = loadBlogContent('en');
  assert.deepEqual(blog.posts.map((p) => p.slug), SLUGS_NEWEST_FIRST);
  assert.deepEqual(checkBlogContent(blog), []);
  const first = blog.bySlug.get('pre-launch-checklist')!;
  assert.equal(first.title, 'Before you press Publish: the pre-launch book checklist');
  assert.equal(first.category, 'Publishing');
  assert.equal(first.date, '2026-11-24');
  assert.equal(first.readMinutes, 7);
  assert.match(first.made, /^How this was made: /);
  // The two links to other articles' claude.ai pages lead to the articles here (from each article's fact-check record).
  assert.match(first.body, /<a href="\/blog\/epub-happy-hour">EPUB piece<\/a>/);
  assert.match(first.body, /<a href="\/blog\/arc-team">building an ARC team<\/a>/);
  for (const p of blog.posts) {
    assert.ok(!p.body.includes('claude.ai'), `${p.slug}: no claude.ai link`);
    assert.ok(!/fonts\.googleapis|<img|<style|<script/.test(p.body), `${p.slug}: the article's own fonts, pictures and styles stayed behind`);
    const sources = (p.body.match(/<li id="s\d+">/g) ?? []).length;
    assert.ok(sources >= 10, `${p.slug}: ${sources} sources`);
  }
  // The one portrait picture keeps its shape (the page shows it whole, not cropped to a band).
  const tall = blog.posts.filter((p) => p.thumbnailHeight > p.thumbnailWidth).map((p) => p.slug);
  assert.deepEqual(tall, ['free-vs-paid-tools']);
  assert.equal(longDate('2026-11-24'), '24 November 2026');
  // The four written as a "sheet" (V, 2026-12-03): served on their pages' dates, not their folders';
  // the pull quote is the blog's own, the ornaments are section breaks, the stamp and its caption stayed behind.
  const sheet = blog.bySlug.get('cost-to-self-publish')!;
  assert.equal(sheet.date, '2026-11-24');
  assert.equal(blog.bySlug.get('traditional-vs-indie')!.date, '2026-11-23');
  assert.match(sheet.body, /<aside class="pull">\n<p>Editing and the cover are paid once/);
  assert.match(sheet.body, /^<p class="lede">Ask how much it costs/);
  for (const slug of ['traditional-vs-indie', 'cost-to-self-publish', 'what-beta-readers-look-for', 'too-late-after-45']) {
    const p = blog.bySlug.get(slug)!;
    assert.ok(!p.body.includes('Beukbinders Guild'), `${slug}: the stamp's caption stayed behind`);
    assert.ok(!/data-label|class="(?:orn|tbl|plain|lead|first)"/.test(p.body), `${slug}: the sheet's own classes stayed behind`);
  }
  // The stamp's caption, where the article wrote one, is kept (V, 2026-12-03: shown under the stamp).
  const captions = Object.fromEntries(blog.posts.map((p) => [p.slug, p.stampCaption]));
  assert.deepEqual(captions, {
    'best-llm-skills-writing': 'Bound and checked at Beuk Studio Press.', 'epub-happy-hour': null, 'arc-team': null,
    'word-copy-paste': 'Bound and checked at Beuk Studio Press.', 'epub-pdf-mobi': 'Bound and checked at Beuk Studio Press.',
    'too-late-after-45': 'Beukbinders Guild, first class.', 'free-vs-paid-tools': 'Bound and checked at Beuk Studio Press.',
    'what-beta-readers-look-for': 'Beukbinders Guild, first class.', 'cost-to-self-publish': 'Beukbinders Guild, first class.',
    'pre-launch-checklist': 'Bound and checked at Beuk Studio Press.', 'traditional-vs-indie': 'Beukbinders Guild, first class.',
  });
});

test('blog: an article that quotes a price says prices are as of the time of writing', () => {
  for (const yes of ['<p>one for $125 or ten for $295</p>', '<p>£93 for one</p>', '<p>€ 5 a month</p>', '<p>2.0–2.7¢ a word</p>', '<p>a one-off $20.</p>'])
    assert.ok(quotesPrices(yes), yes);
  // A sum in millions is not a price: a scheme's losses, a law's turnover threshold.
  for (const no of ['<p>almost $44 million in losses</p>', '<p>no more than €2 million.</p>', '<p>a $1.5 million settlement</p>', '<p>5,000 copies</p>', '<p>Price it in USD</p>'])
    assert.ok(!quotesPrices(no), no);
  const blog = loadBlogContent('en');
  const noted = blog.posts.filter((p) => quotesPrices(p.body.slice(0, p.body.indexOf('<section class="sources">')))).map((p) => p.slug);
  assert.deepEqual(noted, ['best-llm-skills-writing', 'arc-team', 'too-late-after-45', 'free-vs-paid-tools', 'cost-to-self-publish', 'pre-launch-checklist', 'traditional-vs-indie']);
});

test('blog: a picture replaced under its old name gets a new address (?v= is its bytes\' hash)', () => {
  // V, 2026-12-03: the beta-readers picture was replaced, but prod sends pictures with a day's
  // public cache and Cloudflare had the old bytes under /blog/<slug>/thumb.jpg.
  const dir = mkdtempSync(path.join(tmpdir(), 'blog-pic-'));
  try {
    assert.equal(pictureVersion(dir, 'thumb.jpg'), '', 'no pictures, no version');
    writeFileSync(path.join(dir, 'thumb.jpg'), 'first picture');
    assert.equal(pictureVersion(dir, 'thumb.jpg'), '', 'the 640 px copy missing, no version');
    writeFileSync(path.join(dir, 'thumb-640.jpg'), 'first picture, small');
    const first = pictureVersion(dir, 'thumb.jpg');
    assert.match(first, /^[0-9a-f]{10}$/);
    assert.equal(pictureVersion(dir, 'thumb.jpg'), first, 'the same bytes, the same address');
    writeFileSync(path.join(dir, 'thumb.jpg'), 'second picture');
    const second = pictureVersion(dir, 'thumb.jpg');
    assert.notEqual(second, first, 'the big picture replaced');
    writeFileSync(path.join(dir, 'thumb-640.jpg'), 'second picture, small');
    assert.notEqual(pictureVersion(dir, 'thumb.jpg'), second, 'the 640 px copy replaced on its own');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  // Every post has both pictures, so every one carries a version; no two posts share one.
  const versions = loadBlogContent('en').posts.map((p) => p.pictureVersion);
  assert.ok(versions.every((v) => /^[0-9a-f]{10}$/.test(v)), versions.join(' '));
  assert.equal(new Set(versions).size, versions.length);
});

test('blog content: the check names what an article must not hold', () => {
  const real = loadBlogContent('en');
  const p = real.posts[0];
  const bad = (body: string): string[] => {
    const post: BlogPost = { ...p, body };
    const c: BlogContent = { posts: [post], bySlug: new Map([[post.slug, post]]), stamp: '' };
    return checkBlogContent(c);
  };
  const ok = '<p>Words.<sup><a href="#s1">1</a></sup></p>\n<section class="sources">\n<h2>Sources</h2>\n<ol>\n<li id="s1">A source.</li>\n</ol>\n</section>';
  assert.deepEqual(bad(ok), []);
  assert.match(bad(ok.replace('<p>', '<script>x</script><p>')).join(' | '), /<script> is not something the blog serves/);
  assert.match(bad(ok.replace('<p>', '<p class="shout">')).join(' | '), /<p class="shout"> is not something/);
  assert.match(bad(ok.replace('<p>', '<p style="color:red">')).join(' | '), /<p style=…> is not something/);
  assert.match(bad(ok.replace('#s1', '#s2')).join(' | '), /a note points at #s2, which is not a source/);
  assert.match(bad(ok.replace('Words.', '<a href="https://claude.ai/artifact/X">x</a>')).join(' | '), /links to claude\.ai/);
  assert.match(bad(ok.replace('Words.', '<a href="/blog/no-such-post">x</a>')).join(' | '), /links to \/blog\/no-such-post, which is no post/);
  assert.match(bad(ok.replace('</p>', '')).join(' | '), /left open/);
  assert.match(bad('<p>Words.</p>').join(' | '), /has no Sources/);
});

test('blog pages: the index, an article, its picture; the site shell; unknown addresses are "page not found"', async () => {
  const blog = loadBlogContent('en');
  const db = await createTestDb();
  const s = await startTestServer(db);
  try {
    const index = await getPage(s.base, '/blog');
    assert.equal(index.status, 200);
    assert.match(index.html, /<h1>The Beuk Blog<\/h1>/);
    assert.match(index.html, /<header class="topbar">/);
    assert.match(index.html, /href="\/site\/site\.css"/);
    assert.match(index.html, /href="\/site\/blog\.css"/);
    assert.match(index.html, /href="\/assets\/fonts\/fonts-site\.css"/);
    assert.ok(!/<script|\sstyle="/.test(index.html), 'no script and no inline style (the Caddyfile policy)');
    const order = [...index.html.matchAll(/<li class="tile(?: newest)?">\s*<a href="\/blog\/([a-z0-9-]+)">/g)].map((m) => m[1]);
    assert.deepEqual(order, SLUGS_NEWEST_FIRST);
    assert.match(index.html, /<li class="tile newest">\s*<a href="\/blog\/best-llm-skills-writing">/);
    assert.equal((index.html.match(/class="t-pic"/g) ?? []).length, SLUGS_NEWEST_FIRST.length);

    const p = blog.bySlug.get('arc-team')!;
    const page = await getPage(s.base, '/blog/arc-team');
    assert.equal(page.status, 200);
    assert.match(page.html, /<h1>Your first ARC team: finding readers, delivering files<\/h1>/);
    // The meta line, as the article wrote it.
    assert.match(page.html, /<p class="post-meta">The Beuk Blog · Launch &amp; marketing · <time datetime="2026-11-28">28 November 2026<\/time> · 7 min read<\/p>/);
    assert.match(page.html, /<meta property="og:type" content="article" \/>/);
    const arcV = blog.bySlug.get('arc-team')!.pictureVersion;
    assert.match(arcV, /^[0-9a-f]{10}$/);
    assert.match(page.html, new RegExp(`<meta property="og:image" content="[^"]*/blog/arc-team/thumb\\.jpg\\?v=${arcV}" />`));
    assert.ok(page.html.includes(`<figure class="post-pic"><img src="/blog/arc-team/thumb.jpg?v=${arcV}" `), 'the article picture carries its version');
    assert.ok(index.html.includes(`src="/blog/arc-team/thumb-640.jpg?v=${arcV}"`), 'and so does its tile');
    assert.equal((await fetch(`${s.base}/blog/arc-team/thumb.jpg?v=${arcV}`)).status, 200, 'the route reads past the query');
    assert.ok(page.html.includes(`<p>${p.made}</p>`), 'the "How this was made" line');
    assert.match(page.html, /<img src="\/site\/blog-stamp\.webp" width="150" height="180" alt="Beukbinders postage stamp seal" \/>/);
    assert.match(page.html, /<section class="sources">\s*<h2>Sources<\/h2>/);
    assert.ok(page.html.indexOf('class="post-made"') < page.html.indexOf('<section class="sources">'), 'the stamp and its line come before the sources, as in the article');
    assert.match(page.html, /<div class="brk" aria-hidden="true"><span><\/span><svg class="mark" width="14" height="18"/);
    assert.ok(!page.html.includes('<hr />'), 'every section break is the ornament');
    assert.match(page.html, /<a class="older" href="\/blog\/word-copy-paste"><span>Older<\/span>/);
    assert.match(page.html, /<a class="newer" href="\/blog\/epub-happy-hour"><span>Newer<\/span>/);
    assert.ok(!/<script|\sstyle="/.test(page.html), 'no script and no inline style');
    assert.match((await getPage(s.base, '/blog/free-vs-paid-tools')).html, /<figure class="post-pic tall">/);
    // arc-team quotes prices and has no stamp caption; cost-to-self-publish has both; beta-readers has a caption, no prices.
    const NOTE = '<p class="post-note">Prices are approximate as of the time of writing and are subject to change.</p>';
    assert.match(page.html, /min read<\/p>\s*<p class="post-note">Prices are approximate as of the time of writing and are subject to change\.<\/p>\s*<\/header>/);
    assert.ok(!page.html.includes('<figure class="post-stamp">'), 'no caption, no figure: the stamp alone');
    const cost = (await getPage(s.base, '/blog/cost-to-self-publish')).html;
    assert.ok(cost.includes(NOTE));
    assert.match(cost, /<figure class="post-stamp"><img src="\/site\/blog-stamp\.webp" width="150" height="180" alt="Beukbinders postage stamp seal" \/><figcaption>Beukbinders Guild, first class\.<\/figcaption><\/figure>/);
    const beta = (await getPage(s.base, '/blog/what-beta-readers-look-for')).html;
    assert.ok(!beta.includes('post-note'), 'no prices, no note');
    assert.match(beta, /<figcaption>Beukbinders Guild, first class\.<\/figcaption>/);

    const pic = await fetch(`${s.base}/blog/arc-team/thumb.jpg`);
    assert.equal(pic.status, 200);
    assert.equal(pic.headers.get('content-type'), 'image/jpeg');
    assert.equal((await fetch(`${s.base}/blog/arc-team/thumb-640.jpg`)).status, 200);
    for (const bad of ['/blog/arc-team/post.html', '/blog/arc-team/..%2F..%2Fpackage.json', '/blog/arc-team/other.jpg', '/blog/no-such-post/thumb.jpg']) {
      assert.equal((await fetch(`${s.base}${bad}`)).status, 404, bad);
    }
    const missing = await getPage(s.base, '/blog/no-such-post');
    assert.equal(missing.status, 404);
    assert.match(missing.html, /That page isn(’|')t on the shelf/);
    const slash = await fetch(`${s.base}/blog/`, { redirect: 'manual' });
    assert.equal(slash.status, 301);
    assert.equal(slash.headers.get('location'), '/blog');

    const xml = await (await fetch(`${s.base}/sitemap.xml`)).text();
    assert.match(xml, /<loc>[^<]*\/blog<\/loc>/);
    for (const slug of SLUGS_NEWEST_FIRST) assert.match(xml, new RegExp(`<loc>[^<]*/blog/${slug}</loc>`));
  } finally {
    await s.close();
  }
});

test('blog: Caddy sends /blog and its articles to the app, and nothing else that starts with "blog"', async () => {
  const { readFileSync } = await import('node:fs');
  const caddy = readFileSync(path.resolve(import.meta.dirname, '..', 'Caddyfile'), 'utf8');
  assert.match(caddy, /@blog path \/blog \/blog\/\*\n\thandle @blog \{\n\t\treverse_proxy app:3000\n\t\}/);
  assert.ok(!/handle \/blog\*/.test(caddy), 'not a prefix match: /blogroll is not the blog');
});
