import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { INLINE_PICTURE, loadBlogContent } from '../src/blog/content.js';
import { renderBlogPost } from '../src/blog/render.js';
import type { Config } from '../src/config.js';
import { BLOCK_KINDS, closingHeading, parseArticle, PICTURE_FORM, serializeArticle } from '../tools/blog/desk/article.js';
import { startDesk } from '../tools/blog/desk/desk.js';
import { loadPublished } from '../tools/blog/desk/store.js';
import { testConfig } from './helpers.js';

/* The blog desk (V, 2026-12-07): a founders-only local tool to write, preview and publish the blog's
   articles. tools/blogeditor.spec is its spec; this is slice 1, the read-only desk and the round trip. */

const ROOT = path.resolve(import.meta.dirname, '..');
const BLOG = path.join(ROOT, 'content', 'blog', 'en');
const published = () => readdirSync(BLOG).filter((f) => /^\d{4}-\d{2}-\d{2}-/.test(f)).sort();

test('blog desk: every published post comes back byte for byte through the desk\'s blocks (spec 7)', () => {
  const folders = published();
  assert.equal(folders.length, 26);
  for (const folder of folders) {
    const text = readFileSync(path.join(BLOG, folder, 'post.html'), 'utf8');
    const article = parseArticle(text);
    // every block is one the desk can show: none kept locked
    const locked = article.blocks.filter((b) => b.kind === 'locked').map((b) => `${b.why}: ${b.raw.slice(0, 80)}`);
    assert.deepEqual(locked, [], `${folder}: locked blocks`);
    assert.equal(serializeArticle(article), text, `${folder}: written back byte for byte`);
  }
});

test('blog desk: the posts hold every block the desk offers, in each of their stored forms (spec 2)', () => {
  assert.deepEqual(BLOCK_KINDS, ['paragraph', 'lede', 'heading', 'subheading', 'label', 'pull', 'quote', 'excerpt',
    'bullets', 'numbered', 'checks', 'numbered-checks', 'example', 'table', 'picture', 'break', 'sources']);
  const seen = new Set<string>();
  for (const folder of published()) {
    for (const b of parseArticle(readFileSync(path.join(BLOG, folder, 'post.html'), 'utf8')).blocks) {
      seen.add(b.kind);
      if (b.kind === 'table') seen.add(b.el!.tag === 'div' ? 'table, wrapped' : 'table, bare');
      if (b.kind === 'quote') seen.add(b.el!.children.some((c) => typeof c !== 'string' && c.tag === 'p') ? 'quote, paragraphs' : 'quote, one line');
      if (b.kind === 'pull') seen.add(b.el!.children.some((c) => typeof c !== 'string' && c.tag === 'cite') ? 'pull, cited' : 'pull, uncited');
    }
  }
  for (const k of [...BLOCK_KINDS, 'table, wrapped', 'table, bare', 'quote, paragraphs', 'quote, one line', 'pull, cited', 'pull, uncited'])
    assert.ok(seen.has(k), `no post holds a ${k}`);
});

test('blog desk: a block the desk does not know is kept byte for byte, and shown locked (spec 2)', () => {
  const text = [
    '---', 'title: T', 'category: Design', '---',
    '<p>Words.</p>',
    '<p style="color:red">a style the blog does not serve</p>',
    '<div class="mystery">', '<p>a box the desk does not know</p>', '</div>',
    '<p>a named character &copy; the desk does not read</p>',
    '<p>it&#x27;s written back as an apostrophe, not as it was stored</p>',
    '<blockquote>',
    '<section class="sources">', '<h2>Sources</h2>', '<ol>', '<li id="s1"><span class="src-title">A source.</span></li>', '</ol>', '</section>',
    '',
  ].join('\n');
  const article = parseArticle(text);
  // the blockquote never closes: that line alone is locked, and the Sources after it are still read
  assert.deepEqual(article.blocks.map((b) => b.kind), ['paragraph', 'locked', 'locked', 'locked', 'locked', 'locked', 'sources']);
  assert.equal(serializeArticle(article), text, 'every byte kept');
  assert.ok(article.blocks.every((b) => b.kind !== 'locked' || b.why), 'each locked block says why');
});

test('blog desk: the closing section is the one the renderer sets apart as the closer card (spec 2, block 17)', () => {
  const blog = loadBlogContent('en');
  for (const p of blog.posts) {
    const html = renderBlogPost(testConfig(), blog, p);
    const card = html.match(/<section class="closer">\n(<h2>.*?<\/h2>)/)![1];
    assert.equal(closingHeading(parseArticle(readFileSync(path.resolve(ROOT, p.file), 'utf8'))), card, p.slug);
  }
});

test('blog desk: its picture form is the content check\'s, and its loader orders the posts as the blog does', () => {
  assert.equal(PICTURE_FORM.source, INLINE_PICTURE.source);
  assert.deepEqual(loadPublished(BLOG).posts.map((p) => p.slug), loadBlogContent('en').posts.map((p) => p.slug));
});

test('blog desk: drafts never reach git by accident (spec 4, D4)', () => {
  assert.ok(readFileSync(path.join(ROOT, '.gitignore'), 'utf8').split(/\r?\n/).includes('content/blog/en/_draft-*/'));
});

/** A content root with three real posts, so the desk can write drafts without touching the repo's. */
function sampleRoot(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'blog-desk-'));
  for (const f of ['2026-12-04-what-ai-means-for-independent-authors', '2026-12-05-10-typography-rules-worth-breaking', '2026-12-06-the-most-overused-book-fonts'])
    cpSync(path.join(BLOG, f), path.join(root, f), { recursive: true });
  return root;
}
const snapshot = (dir: string) => Object.fromEntries(readdirSync(dir).sort().map((f) => [f, readFileSync(path.join(dir, f)).toString('base64')]));
const form = (o: Record<string, string>) => ({ method: 'POST', redirect: 'manual' as const, headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(o).toString() });
const tokenOf = (html: string) => html.match(/name="token" value="([0-9a-f]+)"/)![1];

function getWithHost(base: string, p: string, host: string): Promise<number> {
  const u = new URL(p, base);
  return new Promise((resolve, reject) => {
    http.get({ hostname: u.hostname, port: u.port, path: u.pathname, headers: { host } }, (r) => { r.resume(); resolve(r.statusCode!); }).on('error', reject);
  });
}
/** A form sent as a browser on http://<host> sends it: with that Host and that Origin. */
function postAs(base: string, p: string, host: string, body: Record<string, string>): Promise<number> {
  const u = new URL(p, base);
  const data = new URLSearchParams(body).toString();
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: u.hostname, port: u.port, path: u.pathname, method: 'POST', headers: {
      host, origin: `http://${host}`, 'content-type': 'application/x-www-form-urlencoded', 'content-length': Buffer.byteLength(data),
    } }, (r) => { r.resume(); resolve(r.statusCode!); });
    req.on('error', reject);
    req.end(data);
  });
}

test('blog desk: the articles screen, the preview, and a post copied into a draft (spec 4, 6)', async () => {
  const root = sampleRoot();
  const desk = await startDesk({ root, port: 0 });
  try {
    assert.match(desk.base, /^http:\/\/127\.0\.0\.1:\d+$/, 'it answers on this machine only');
    const config = { appBaseUrl: desk.base } as Config;

    // the articles screen: published posts newest first, with title, category, date and read time
    const home = await (await fetch(`${desk.base}/`)).text();
    assert.match(home, /<title>Blog desk<\/title>/);
    assert.deepEqual([...home.matchAll(/<li class="post" data-slug="([a-z0-9-]+)">/g)].map((m) => m[1]),
      ['the-most-overused-book-fonts', '10-typography-rules-worth-breaking', 'what-ai-means-for-independent-authors']);
    const blog = loadPublished(root);
    for (const p of blog.posts) {
      for (const words of [p.title, p.category, `${p.readMinutes} min read`]) assert.ok(home.includes(words.replace(/&/g, '&amp;')), `${p.slug}: ${words}`);
    }
    assert.ok(home.includes('6 December 2026'));
    assert.match(home, /No drafts yet\./);
    assert.match(home, /<button[^>]* disabled[^>]*>New article<\/button>/, 'New article waits for the editor (slice 2)');
    assert.match(home, /<a class="btn" href="\/import">Import existing<\/a>/);

    // a published post's page is the renderer's, unchanged
    const fonts = blog.bySlug.get('the-most-overused-book-fonts')!;
    const page = await fetch(`${desk.base}/blog/the-most-overused-book-fonts`);
    assert.equal(page.status, 200);
    const pageHtml = await page.text();
    assert.equal(pageHtml, renderBlogPost(config, blog, fonts), 'the page is renderBlogPost\'s');
    for (const u of [...pageHtml.matchAll(/(?:src|href)="(\/(?:site|assets|blog)\/[^"?]+)/g)].map((m) => m[1]).filter((u) => !/\/blog\/[^/]+$/.test(u) && u !== '/blog')) {
      assert.equal((await fetch(`${desk.base}${u}`)).status, 200, `the page's ${u}`);
    }
    // the preview screen: a desktop or phone frame around it; a published post is not marked unpublished
    const prev = await (await fetch(`${desk.base}/preview/post/the-most-overused-book-fonts`)).text();
    assert.match(prev, /<iframe [^>]*src="\/blog\/the-most-overused-book-fonts"[^>]*width="1280"/);
    assert.ok(!prev.includes('Not published yet'));
    assert.match(await (await fetch(`${desk.base}/preview/post/the-most-overused-book-fonts?view=phone`)).text(), /<iframe [^>]*width="390"/);

    // what the desk does not serve
    for (const bad of ['/site/../package.json', '/site/%2e%2e/%2e%2e/package.json', '/blog/the-most-overused-book-fonts/post.html', '/blog/no-such-post', '/draft/the-most-overused-book-fonts'])
      assert.equal((await fetch(`${desk.base}${bad}`)).status, 404, bad);
    assert.equal(await getWithHost(desk.base, '/', 'evil.example'), 403, 'another site\'s name for this address');

    // copy a post into a draft: only with the desk's own token
    const live = path.join(root, '2026-12-06-the-most-overused-book-fonts');
    utimesSync(path.join(live, 'post.html'), new Date('2026-01-02T03:04:05Z'), new Date('2026-01-02T03:04:05Z'));
    const before = snapshot(live);
    const copiedAt = Date.now() - 1000;
    const importPage = await (await fetch(`${desk.base}/import`)).text();
    assert.match(importPage, /data-slug="the-most-overused-book-fonts"/);
    assert.equal((await fetch(`${desk.base}/import`, form({ slug: 'the-most-overused-book-fonts', token: 'f00' }))).status, 403);
    const made = await fetch(`${desk.base}/import`, form({ slug: 'the-most-overused-book-fonts', token: tokenOf(importPage) }));
    assert.equal(made.status, 303);
    const draftDir = path.join(root, '_draft-the-most-overused-book-fonts');
    assert.deepEqual(snapshot(draftDir), before, 'the draft is the post, file for file');
    assert.deepEqual(snapshot(live), before, 'the live folder is untouched');

    // the draft: a card, and a preview marked as not published, its pictures from the draft's folder
    const home2 = await (await fetch(`${desk.base}/`)).text();
    const card = home2.match(/<li class="draft" data-slug="the-most-overused-book-fonts">[\s\S]*?<\/li>/)![0];
    assert.match(card, /A copy of the published article/);
    assert.ok(!card.includes('planned for'), 'a copy keeps its published date, which is not a plan');
    assert.ok(statSync(path.join(draftDir, 'post.html')).mtimeMs >= copiedAt, 'saved when it was copied, not when the published file was');
    const dprev = await (await fetch(`${desk.base}/preview/draft/the-most-overused-book-fonts`)).text();
    assert.match(dprev, /Not published yet/);
    assert.match(dprev, /<iframe [^>]*src="\/draft\/the-most-overused-book-fonts"/);
    const dpage = await (await fetch(`${desk.base}/draft/the-most-overused-book-fonts`)).text();
    assert.ok(!dpage.includes('/blog/the-most-overused-book-fonts/'), 'no picture from the live folder');
    assert.equal(dpage.replaceAll('/draft/the-most-overused-book-fonts/', '/blog/the-most-overused-book-fonts/'), pageHtml,
      'an unchanged draft is the published page, but for where its pictures come from');
    const thumb = await fetch(`${desk.base}/draft/the-most-overused-book-fonts/thumb.jpg`);
    assert.equal(thumb.status, 200);
    assert.equal(thumb.headers.get('content-type'), 'image/jpeg');

    // copying again asks first, and replaces only when told to
    const file = path.join(draftDir, 'post.html');
    writeFileSync(file, readFileSync(file, 'utf8').replace(/\n<p>/, '\n<p>EDITED '));
    assert.ok(readFileSync(file, 'utf8').includes('EDITED'), 'the draft was changed');
    const asked = await fetch(`${desk.base}/import`, form({ slug: 'the-most-overused-book-fonts', token: tokenOf(importPage) }));
    assert.equal(asked.status, 200);
    assert.match(await asked.text(), /already has a draft/);
    assert.ok(readFileSync(file, 'utf8').includes('EDITED'), 'the draft is kept until you say');
    const replaced = await fetch(`${desk.base}/import`, form({ slug: 'the-most-overused-book-fonts', token: tokenOf(importPage), replace: 'yes' }));
    assert.equal(replaced.status, 303);
    assert.deepEqual(snapshot(draftDir), before, 'replaced by the published post');

    // the desk opened as localhost takes its own forms too; a page on another origin cannot send them
    const port = new URL(desk.base).port;
    const token = tokenOf(importPage);
    assert.equal(await postAs(desk.base, '/import', `localhost:${port}`, { slug: 'what-ai-means-for-independent-authors', token }), 303);
    assert.equal(await postAs(desk.base, '/import', `evil.example:${port}`, { slug: 'what-ai-means-for-independent-authors', token }), 403);

    // nothing is left behind but the drafts
    assert.deepEqual(readdirSync(root).sort(), ['2026-12-04-what-ai-means-for-independent-authors', '2026-12-05-10-typography-rules-worth-breaking',
      '2026-12-06-the-most-overused-book-fonts', '_draft-the-most-overused-book-fonts', '_draft-what-ai-means-for-independent-authors']);
  } finally {
    await desk.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('blog desk: a draft that cannot be read says why, on its card and in its preview', async () => {
  const root = sampleRoot();
  const desk = await startDesk({ root, port: 0 });
  try {
    const dir = path.join(root, '_draft-broken-one');
    cpSync(path.join(root, '2026-12-06-the-most-overused-book-fonts'), dir, { recursive: true });
    writeFileSync(path.join(dir, 'post.html'), readFileSync(path.join(dir, 'post.html'), 'utf8').replace(/^standfirst: .*\n/m, ''));
    const fresh = path.join(root, '_draft-a-new-one');
    cpSync(path.join(root, '2026-12-06-the-most-overused-book-fonts'), fresh, { recursive: true });
    const home = await (await fetch(`${desk.base}/`)).text();
    assert.match(home, /<li class="draft" data-slug="broken-one">[\s\S]*?front matter needs &quot;standfirst&quot;/);
    assert.match(home, /<li class="draft" data-slug="a-new-one">[^]*?planned for 6 December 2026/, 'a new article\'s date is its plan');
    const page = await fetch(`${desk.base}/draft/broken-one`);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /This draft cannot be shown yet[\s\S]*front matter needs &quot;standfirst&quot;/);
  } finally {
    await desk.close();
    rmSync(root, { recursive: true, force: true });
  }
});
