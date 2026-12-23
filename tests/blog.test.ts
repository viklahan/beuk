import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { checkBlogContent, checkMovedPosts, INLINE_PICTURE, loadBlogContent, MOVED_POSTS, pictureVersion, picturesIn, withoutPictures, type BlogContent, type BlogPost } from '../src/blog/content.js';
import { blogCssHref, longDate, quotesPrices, renderBlogIndex, renderBlogPost, withCloser } from '../src/blog/render.js';
import { sourcingProblems } from '../src/blog/sourcing.js';
import { createTestDb, startTestServer, testConfig } from './helpers.js';

/* The Beuk Blog (V, 2026-12-03: "start a new /blog link and add some blog
   posts"): content/blog/en, brought in word for word by
   tools/blog/import_post.py, served at /blog in the site's own look. */

async function getPage(base: string, p: string, redirect: RequestRedirect = 'follow') {
  const res = await fetch(`${base}${p}`, { redirect });
  return { status: res.status, html: await res.text(), headers: res.headers };
}

// Served on the dates in their folders' names (V, 2026-12-04: "just follow the folder names"). On 2026-12-06 V
// dated the folders one a day, 11 November to 6 December, and renamed two, whose old addresses now redirect
// (MOVED_POSTS): ebook-mistakes is ebook-mistakes-writers-make, designed-digital-books is
// 20-beautifully-designed-digital-books. Two articles on one day would go in the order of their addresses.
const SLUGS_NEWEST_FIRST = [
  'the-most-overused-book-fonts', '10-typography-rules-worth-breaking', 'what-ai-means-for-independent-authors',
  'what-books-can-learn-from-game-design', 'best-llm-skills-writing', 'epub-happy-hour', 'arc-team', 'word-copy-paste',
  'epub-pdf-mobi', 'free-vs-paid-tools', 'pre-launch-checklist', 'what-beta-readers-look-for',
  'too-late-after-45', 'traditional-vs-indie', 'cost-to-self-publish', 'open-source-publishing-tools',
  '20-beautifully-designed-digital-books', 'manga-comics-digital-layout', 'selling-direct-vs-amazon', 'free-fonts-ebooks',
  'reader-friendly-margins-line-lengths', 'publishing-short-form-digital-books', 'passive-income-digital-publishing',
  'microtypography-small-details-transform-reading', 'ebook-mistakes-writers-make', 'inside-a-beautiful-poetry-epub',
];

test('blog content: the twenty-six articles, newest first, whole', () => {
  const blog = loadBlogContent('en');
  assert.deepEqual(blog.posts.map((p) => p.slug), SLUGS_NEWEST_FIRST);
  assert.deepEqual(checkBlogContent(blog), []);
  assert.deepEqual(checkMovedPosts(blog), []);
  // One a day, 6 December back to 11 November, on their folders' dates (V, 2026-12-06).
  const day = (k: number) => new Date(Date.UTC(2026, 11, 6 - k)).toISOString().slice(0, 10);
  assert.deepEqual(blog.posts.map((p) => p.date), SLUGS_NEWEST_FIRST.map((_, k) => day(k)));
  assert.equal(day(25), '2026-11-11');
  const first = blog.bySlug.get('pre-launch-checklist')!;
  assert.equal(first.title, 'Before you press Publish: the pre-launch book checklist');
  assert.equal(first.category, 'Publishing');
  assert.equal(first.date, '2026-11-26');
  assert.equal(first.readMinutes, 7);
  assert.match(first.made, /^How this was made: /);
  // The two links to other articles' claude.ai pages lead to the articles here (from each article's fact-check record).
  assert.match(first.body, /<a href="\/blog\/epub-happy-hour">EPUB piece<\/a>/);
  assert.match(first.body, /<a href="\/blog\/arc-team">building an ARC team<\/a>/);
  for (const p of blog.posts) {
    assert.ok(!p.body.includes('claude.ai'), `${p.slug}: no claude.ai link`);
    // The written page's own fonts, logos, stamps and styles stay behind; a picture placed through
    // pictures.txt is the only <img> an article may hold, in the one form the importer writes.
    assert.ok(!/fonts\.googleapis|<img|<style|<script/.test(withoutPictures(p.body)), `${p.slug}: the article's own fonts, pictures and styles stayed behind`);
    const sources = (p.body.match(/<li id="s\d+">/g) ?? []).length;
    assert.ok(sources >= 10, `${p.slug}: ${sources} sources`);
  }
  // No lead picture is portrait since 2026-12-04, when V gave free-vs-paid-tools a landscape one (the page
  // still shows a portrait one whole, not cropped to a band: the pages test renders one).
  const tall = blog.posts.filter((p) => p.thumbnailHeight > p.thumbnailWidth).map((p) => p.slug);
  assert.deepEqual(tall, []);
  assert.equal(longDate('2026-11-24'), '24 November 2026');
  // The four written as a "sheet" (V, 2026-12-03): the pull quote is the blog's own, the ornaments are
  // section breaks, the stamp and its caption stayed behind. (Served on their pages' dates until
  // 2026-12-04, when V dated every post by its folder.)
  const sheet = blog.bySlug.get('cost-to-self-publish')!;
  assert.equal(sheet.date, '2026-11-22');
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
    'open-source-publishing-tools': 'Bound and checked at Beuk Studio Press.', '20-beautifully-designed-digital-books': 'Bound and checked at Beuk Studio Press.',
    'manga-comics-digital-layout': 'Bound and checked at Beuk Studio Press.', 'selling-direct-vs-amazon': 'Bound and checked at Beuk Studio Press.',
    'free-fonts-ebooks': 'Bound and checked at Beuk Studio Press.', 'ebook-mistakes-writers-make': null,
    // 5 December's evening: the passive-income page's seal reads "Set in Beuk"; the other two seal without words
    'reader-friendly-margins-line-lengths': null, 'microtypography-small-details-transform-reading': null,
    'passive-income-digital-publishing': 'Set in Beuk',
    // the six of 6 December: each seals (or stamps) without words
    '10-typography-rules-worth-breaking': null, 'inside-a-beautiful-poetry-epub': null,
    'publishing-short-form-digital-books': null, 'the-most-overused-book-fonts': null,
    'what-ai-means-for-independent-authors': null, 'what-books-can-learn-from-game-design': null,
  });
  // The posts of 17-21 November (2026-12-04): a table's group rows, numbered lists that carry their
  // count across headings, and sources written as a linked title, a publisher line and a note.
  const fonts = blog.bySlug.get('free-fonts-ebooks')!;
  assert.ok(fonts.body.includes('<tr class="grp"><td colspan="4">Sans serifs</td></tr>'), 'a group row');
  assert.deepEqual([...blog.bySlug.get('20-beautifully-designed-digital-books')!.body.matchAll(/<ol start="(\d+)">/g)].map((m) => m[1]), ['5', '9', '16']);
  assert.ok(fonts.body.includes('<li id="s2"><span class="src-title"><a href="https://openfontlicense.org/ofl-faq/">“OFL-FAQ”, version 1.1-update8 (November 2026)</a></span><br /><span class="src-pub">SIL International · openfontlicense.org</span>'),
    'the linked title, then the publisher on a line of its own');
  for (const p of blog.posts) {
    assert.ok(!p.body.includes('↩') && !/cite-s|#cite-|#source-/.test(p.body), `${p.slug}: the page's back-links to its notes stayed behind`);
  }
  // The 5 December markup (2026-12-05): the opening paragraph, ornaments as breaks, numbered headings with
  // their numbers in the words, the table's wrapper, pull quote and check list the blog's own; the page's
  // own pictures (figure.art) stayed behind, and its notes point at s1, s2, ...
  const mistakes = blog.bySlug.get('ebook-mistakes-writers-make')!;
  assert.match(mistakes.body, /^<p class="lede">You open the finished book on a phone/);
  assert.ok(mistakes.body.includes('<h3>11. A print PDF sent in place of a proper ebook</h3>'), 'the number stays in the heading');
  assert.equal((mistakes.body.match(/^<hr \/>$/gm) ?? []).length, 6, 'six ornaments, six breaks');
  assert.match(mistakes.body, /<div class="tablewrap">\n<table>\n<caption>Cover sizes, as of December 2026<\/caption>/);
  assert.match(mistakes.body, /<aside class="pull">\n<p>Typos are among the most common quality issues customers report\.<\/p>\n<cite>Amazon KDP, Guide to Kindle Content Quality<sup><a href="#s9">\[9\]<\/a><\/sup><\/cite>\n<\/aside>/);
  assert.match(mistakes.body, /<ul class="check">\n<li>Check the title is readable/);
  assert.ok(!/class="(?:num|opening|divider|cite|back|table-wrap|checklist|art[ "])/.test(mistakes.body), "the page's own classes stayed behind");
});

test('blog: an article that quotes a price says prices are as of the time of writing', () => {
  for (const yes of ['<p>one for $125 or ten for $295</p>', '<p>£93 for one</p>', '<p>€ 5 a month</p>', '<p>2.0–2.7¢ a word</p>', '<p>a one-off $20.</p>'])
    assert.ok(quotesPrices(yes), yes);
  // A sum in millions is not a price: a scheme's losses, a law's turnover threshold.
  for (const no of ['<p>almost $44 million in losses</p>', '<p>no more than €2 million.</p>', '<p>a $1.5 million settlement</p>', '<p>5,000 copies</p>', '<p>Price it in USD</p>'])
    assert.ok(!quotesPrices(no), no);
  const blog = loadBlogContent('en');
  const noted = blog.posts.filter((p) => quotesPrices(p.body.slice(0, p.body.indexOf('<section class="sources">')))).map((p) => p.slug);
  assert.deepEqual(noted, ['best-llm-skills-writing', 'arc-team', 'free-vs-paid-tools', 'pre-launch-checklist', 'too-late-after-45',
    'traditional-vs-indie', 'cost-to-self-publish', '20-beautifully-designed-digital-books', 'selling-direct-vs-amazon',
    'publishing-short-form-digital-books', 'passive-income-digital-publishing']);
});

test('blog: every source in every article is set out one way, and no address is printed (V, 2026-12-05)', () => {
  const blog = loadBlogContent('en');
  const HOST = /^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/;
  const host = (href: string) => new URL(href).hostname.replace(/^www\./, '');
  const plain = (h: string) => h.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&');
  let n = 0;
  for (const p of blog.posts) {
    const sources = p.body.slice(p.body.indexOf('<section class="sources">'));
    for (const [, id, li] of sources.matchAll(/<li id="(s\d+)">(.*?)<\/li>/gs)) {
      n++;
      const where = `${p.slug} ${id}`;
      // its title; a line with its publisher and the site; a line with the writer's note
      const m = li.match(/^<span class="src-title">(.*?)<\/span>(?:<br \/><span class="src-pub">(.*?)<\/span>)?(?:<br \/><span class="src-note">(.*)<\/span>)?$/s);
      assert.ok(m, `${where}: title, publisher, note: ${li.slice(0, 120)}`);
      // no address printed as a link's words: a link that names its own site names the site, nothing more
      for (const [, href, words] of li.matchAll(/<a href="(https?:\/\/[^"]+)">(.*?)<\/a>/gs)) {
        const w = plain(words);
        assert.ok(!/^https?:\/\//.test(w), `${where}: an address printed: ${w}`);
        if (w.toLowerCase().replace(/^www\./, '').startsWith(host(href))) assert.equal(w.replace(/^www\./, ''), host(href), `${where}: an address printed: ${w}`);
      }
      // a linked title says where the link goes: the publisher line ends in a site's name
      const titleLink = m![1].match(/<a href="(https?:\/\/[^"]+)">/);
      if (titleLink) {
        assert.ok(m![2], `${where}: a linked title with no publisher line`);
        const pub = plain(m![2]);
        const site = pub.split(/ · | \/ /).pop()!; // after the blog's "·", or the writer's own "SIL / openfontlicense.org"
        assert.match(site, HOST, `${where}: the publisher line does not end in the site's name`);
        // once: "SIL International, openfontlicense.org · openfontlicense.org" was served until 2026-12-05
        assert.ok(!pub.endsWith(`${site} · ${site}`), `${where}: the publisher line names its site twice: ${pub}`);
      }
    }
  }
  assert.ok(n > 300, `${n} sources`);
  // The importer's corrections (tools/blog/corrections.json) hold through every re-import.
  const hh = blog.bySlug.get('epub-happy-hour')!.body;
  assert.ok(hh.includes('version 5.4.0 dated 15 September 2026') && hh.includes('EPUBCheck (5.4.0 as of December 2026)') && !hh.includes('5.3.0'));
  assert.match(hh, /<a href="https:\/\/github\.com\/w3c\/epubcheck\/releases\/tag\/v5\.4\.0">EPUBCheck v5\.4\.0<\/a>/);
  // beta-readers (V, 2026-12-07: "fix the Catmull quote"): source 9's transcript prints "authority.. They", so the
  // quotation is two, each word for word on the page, and no longer joins the sentences with one stop.
  const br = blog.bySlug.get('what-beta-readers-look-for')!.body;
  assert.ok(br.includes('at Stanford: “the brain trust had no authority”, and “they could not tell the director what to do.”'));
  assert.ok(!br.includes('authority. They could not'));
  const cost = blog.bySlug.get('cost-to-self-publish')!.body;
  assert.ok(cost.includes('a $4.99 ebook earns about $3.45.') && !cost.includes('$3.40'));
  // ebook-mistakes (2026-12-05): no unsourced claim about what a PDF does on Kindle, and no source that
  // could not be read (V: "Don't mention the sources if unable to validate"); source 18 is KDP's formats page.
  const mk = blog.bySlug.get('ebook-mistakes-writers-make')!.body;
  assert.ok(mk.includes('KDP lists PDF among its additional accepted formats, not among the formats it suggests.<sup><a href="#s18">[18]</a></sup>'));
  assert.ok(!/freezes every page|frozen page|lists\.w3\.org|recommended version to check all EPUB 3/.test(mk));
  assert.ok(mk.includes('was made by the DAISY Consortium for W3C and published on 15 September 2026, and its release notes call it the latest production-ready release.'));
  assert.match(mk, /<li id="s7"><span class="src-title"><a href="https:\/\/www\.w3\.org\/publishing\/epubcheck\/about\/">About EPUBCheck<\/a>/);
  assert.match(mk, /<li id="s18"><span class="src-title"><a href="https:\/\/kdp\.amazon\.com\/en_US\/help\/topic\/G200634390">/);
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

test('blog: pictures inside an article stand after the first paragraph of the sections pictures.txt names (V, 2026-12-03)', () => {
  const blog = loadBlogContent('en');
  // The section each picture follows, as each article's pictures.txt names it (2026-12-05: every article;
  // V placed the AI article's, the rest are spread through each article at about even intervals).
  const PLACED: Record<string, Array<[string, number, number, string]>> = {
    'best-llm-skills-writing': [
      ['pic-1.jpg', 1600, 873, 'Why “best” keeps moving'],
      ['pic-2.jpg', 1600, 1067, 'Skills: write your house rules down once'],
      ['pic-3.jpg', 1600, 1067, 'Check what happens to your manuscript'],
      ['pic-4.jpg', 1600, 873, 'What the stores and the law say'],
      ['pic-5.jpg', 1600, 873, 'The mistakes people actually make'],
    ],
    'free-vs-paid-tools': [
      ['pic-1.jpg', 1600, 900, 'What the files have to pass'],
      ['pic-2.jpg', 1600, 1600, 'What free tools genuinely do well'],
      ['pic-3.jpg', 1600, 900, 'Where the free route runs out'],
      ['pic-4.jpg', 1600, 900, 'What the paid apps charge for'],
      ['pic-5.jpg', 1600, 900, 'The mistakes people actually make'],
    ],
    'cost-to-self-publish': [
      ['pic-1.jpg', 1600, 900, 'Where the big numbers come from'],
      ['pic-2.jpg', 1600, 1067, 'Editing: the biggest line, and why'],
      ['pic-3.jpg', 1600, 1067, 'The cover: what you are actually buying'],
      ['pic-4.jpg', 1600, 1067, 'Formatting: often free, sometimes worth paying for'],
      ['pic-5.jpg', 1600, 1067, 'Marketing: a tap, not a lump sum'],
      ['pic-6.jpg', 1600, 900, 'Three hypothetical budgets'],
    ],
    'traditional-vs-indie': [
      ['pic-1.jpg', 1600, 900, 'Who pays whom'],
      ['pic-2.jpg', 1600, 900, 'Royalties: the share per copy'],
      ['pic-3.jpg', 1600, 900, 'Advances, statements and what authors actually earn'],
      ['pic-4.jpg', 1600, 900, 'Creative control, and getting your rights back'],
      ['pic-5.jpg', 1600, 900, 'Timelines'],
      ['pic-6.jpg', 1600, 900, 'Choosing, and the mistakes to avoid'],
    ],
    'too-late-after-45': [
      // V, 2026-12-06: rewritten as a blog, each section three paragraphs of thought, then one of references.
      ['pic-1.jpg', 1600, 900, 'The years were the research'],
      ['pic-2.jpg', 1600, 900, 'Late starter, not late bloomer'],
      ['pic-3.jpg', 1600, 1067, 'A door with no gatekeeper'],
      ['pic-4.jpg', 1600, 900, 'The danger aimed at you'],
      ['pic-5.jpg', 1600, 900, 'So, is it too late?'],
    ],
    'what-beta-readers-look-for': [
      ['pic-1.jpg', 1600, 900, 'Why “I liked it” is the default'],
      ['pic-2.jpg', 1600, 900, 'Ask about the reading, not the book'],
      ['pic-3.jpg', 1600, 900, 'Borrow a method from the theatre'],
      ['pic-4.jpg', 1600, 900, 'Who to ask, how many, and how long'],
      ['pic-5.jpg', 1600, 900, 'Reading the replies'],
      ['pic-6.jpg', 1600, 900, 'Beta readers are not your review team'],
    ],
    'pre-launch-checklist': [
      ['pic-1.jpg', 1600, 900, 'The copyright page, and what it really does'],
      ['pic-2.jpg', 1600, 900, "ISBNs: one per format, and some you can't take with you"],
      ['pic-3.jpg', 1600, 900, 'Links, contents and the file itself'],
      ['pic-4.jpg', 1600, 900, 'Hold the printed proof'],
      ['pic-5.jpg', 1600, 900, 'Pre-orders and the 72-hour cliff'],
    ],
    'epub-pdf-mobi': [
      ['pic-1.jpg', 1600, 900, 'What happened to MOBI'],
      ['pic-2.jpg', 1600, 1067, 'What each store takes'],
      ['pic-3.jpg', 1600, 900, 'Where PDF earns its place'],
      ['pic-4.jpg', 1600, 900, 'Fixed layout, and who it leaves out'],
      ['pic-5.jpg', 1600, 1067, 'Selling direct: which file to send readers'],
    ],
    'word-copy-paste': [
      ['pic-1.jpg', 1600, 1067, "What Word remembers that you can't see"],
      ['pic-2.jpg', 1600, 900, 'A test: one messy novel, one clean one'],
      ['pic-3.jpg', 1600, 900, 'What the stores actually ask for'],
      ['pic-4.jpg', 1600, 900, 'The mistakes that cause it'],
      ['pic-5.jpg', 1600, 900, 'How to start with a clean file'],
    ],
    'epub-happy-hour': [
      ['pic-1.jpg', 1600, 1067, 'The cheapest hour in publishing'],
      ['pic-2.jpg', 1600, 1067, 'What the stores check before they say yes'],
      ['pic-3.jpg', 1600, 1067, 'Pre-orders have a printed closing time'],
      ['pic-4.jpg', 1600, 1067, 'What a fix costs after launch'],
      ['pic-5.jpg', 1600, 1067, 'Tolstoy and the find-and-replace'],
      ['pic-6.jpg', 1600, 1067, 'A reason that has nothing to do with shops'],
    ],
    'selling-direct-vs-amazon': [
      ['pic-1.jpg', 1600, 1067, 'What Amazon pays on an e-book'],
      ['pic-2.jpg', 1600, 1067, 'What a direct sale costs'],
      ['pic-3.jpg', 1600, 1067, 'Exclusivity: the KDP Select question'],
      ['pic-4.jpg', 1600, 900, 'What you own when you sell direct'],
      ['pic-5.jpg', 1600, 1067, 'The mistakes that cost money'],
    ],
    'arc-team': [
      ['pic-1.jpg', 1600, 1600, 'Why the first handful of reviews matters'],
      ['pic-2.jpg', 1600, 1600, 'Where the readers come from'],
      ['pic-3.jpg', 1600, 873, 'Getting the file onto the device'],
      ['pic-4.jpg', 1600, 893, 'Running the team through launch'],
    ],
    'manga-comics-digital-layout': [
      ['pic-1.jpg', 1600, 873, 'The page that refuses to reflow'],
      ['pic-2.jpg', 1600, 873, 'Which way the pages turn'],
      ['pic-3.jpg', 1600, 873, 'Spreads, and the single page that breaks them'],
      ['pic-4.jpg', 679, 1600, 'Panel by panel: how stores zoom a page'],
      ['pic-5.jpg', 1600, 873, 'Sizing the art: the arithmetic'],
      ['pic-6.jpg', 1600, 873, 'Dropping the page: the vertical scroll'],
    ],
    'free-fonts-ebooks': [
      ['pic-1.jpg', 1024, 1024, 'What “free” has to mean for a book you sell'],
      ['pic-2.jpg', 1600, 873, 'How the 25 were chosen and checked'],
      ['pic-3.jpg', 1600, 873, 'The list'],
      ['pic-4.jpg', 1408, 768, 'Where some of them came from'],
      ['pic-5.jpg', 1600, 873, 'The EPUB wrinkle most guides skip'],
      ['pic-6.jpg', 1600, 873, 'The mistakes people make'],
    ],
    // V, 2026-12-06: four more, each in the section its picture fits (his choice, "by what each shows")
    '20-beautifully-designed-digital-books': [
      ['pic-1.jpg', 1600, 873, 'How to read a book you mean to learn from'],
      ['pic-2.jpg', 1600, 873, 'Reflowable books that get the small things right'],
      ['pic-3.jpg', 1600, 1067, 'Books built for the browser'],
      ['pic-4.jpg', 1067, 1600, 'Picture and reference books that use the screen'],
      ['pic-5.jpg', 1600, 1067, 'What the missing books teach'],
    ],
    'ebook-mistakes-writers-make': [
      ['pic-1.jpg', 1600, 900, 'The cover and the listing'],
      ['pic-2.jpg', 1600, 1600, 'The words on the page'],
      ['pic-3.jpg', 1600, 1600, 'Pictures and the readers who cannot see them'],
      ['pic-4.jpg', 1600, 1600, 'The file and its navigation'],
      ['pic-5.jpg', 1600, 1600, 'Front matter, back matter and the rules'],
      ['pic-6.jpg', 1600, 1600, 'Front matter, back matter and the rules'],
    ],
    'open-source-publishing-tools': [
      ['pic-1.jpg', 1600, 873, 'What the licence actually promises you'],
      ['pic-2.jpg', 1600, 1600, 'Building and repairing the ebook: Sigil and calibre'],
      ['pic-3.jpg', 1600, 873, 'Print interiors and covers'],
      ['pic-4.jpg', 1565, 1600, 'The fine print on "open source"'],
    ],
    // The pages of 5 December's evening place their own pictures (V: "keep captions + alt"); V replaced two
    // of the margins article's (pic-1, the wolves; pic-4, the waterhole), both landscape. The waterhole is cut
    // above its painter's signature (V, 2026-12-05: "crop the signature out"): 2816 × 1440, so 1600 × 818.
    'reader-friendly-margins-line-lengths': [
      ['pic-1.jpg', 1600, 1067, 'How long should a line be'],
      ['pic-2.jpg', 1600, 1600, 'Why the eye loses the line'],
      ['pic-3.jpg', 1600, 1600, 'Print margins: what the printers require'],
      ['pic-4.jpg', 1600, 818, 'Ebooks: you do not set the margins'],
      ['pic-5.jpg', 1600, 1600, 'Putting it together on a real page'],
    ],
    'microtypography-small-details-transform-reading': [
      ['pic-1.jpg', 1600, 1067, '1. The measure: how long a line should be'],
      ['pic-2.jpg', 1600, 1067, '2. Leading: the air between lines'],
      ['pic-3.jpg', 1600, 1600, '3. Hyphens and justification: keeping the edge even'],
      ['pic-4.jpg', 1600, 1067, '4. Inside the letters: kerning, ligatures and figures'],
      ['pic-5.jpg', 1200, 1600, '5. Breaks and edges: widows, orphans and drop caps'],
    ],
    'passive-income-digital-publishing': [
      // V, 2026-12-06: restructured as introduction, pull quote, four body sections, conclusion and a closer.
      ['pic-1.jpg', 1600, 1600, 'What you set once'],
      ['pic-2.jpg', 1600, 1600, 'A second stream: borrowed books'],
      ['pic-3.jpg', 1600, 1600, 'Print, and the long wait'],
      ['pic-4.jpg', 1600, 1600, 'Going wide'],
      ['pic-5.jpg', 1600, 1600, 'So, is it passive?'],
    ],
    // The six of 6 December place their own pictures too.
    '10-typography-rules-worth-breaking': [
      ['pic-1.jpg', 1600, 1600, 'The line: how long, how loose'],
      ['pic-2.jpg', 1600, 1600, 'The edges: justify and centre'],
      ['pic-3.jpg', 1600, 1600, 'The faces: serif, sans, and how many'],
      ['pic-4.jpg', 1600, 1600, 'Shouting, quietly'],
      ['pic-5.jpg', 1600, 1600, 'Black ink and lonely lines'],
    ],
    'inside-a-beautiful-poetry-epub': [
      ['pic-1.jpg', 1280, 1280, 'The line is the unit'],
      ['pic-2.jpg', 1600, 1600, 'What one real poetry EPUB does'],
      ['pic-3.jpg', 1600, 1600, 'Reflowable first, fixed layout only with cause'],
      ['pic-4.jpg', 1600, 1600, 'When a line will not fit'],
      ['pic-5.jpg', 1600, 1600, 'Type, space and quiet pages'],
    ],
    'publishing-short-form-digital-books': [
      ['pic-1.jpg', 1600, 1600, 'What counts as short'],
      ['pic-2.jpg', 1600, 1600, 'Why short books behave differently'],
      ['pic-3.jpg', 1600, 1600, 'The price trap'],
      ['pic-4.jpg', 1600, 1600, 'Exclusive or wide'],
      ['pic-5.jpg', 1600, 1600, 'What a short book still needs'],
    ],
    'the-most-overused-book-fonts': [
      ['pic-1.jpg', 1600, 1600, '1. How a font becomes overused'],
      ['pic-2.jpg', 1600, 1600, '2. Times New Roman: the newspaper serif'],
      ['pic-3.jpg', 1600, 1600, '3. Helvetica and Arial: the lookalike twins'],
      ['pic-4.jpg', 1600, 1600, '4. Calibri and Georgia: the screen defaults'],
      ['pic-5.jpg', 1600, 1600, '5. Comic Sans and Papyrus: the costume faces'],
    ],
    'what-ai-means-for-independent-authors': [
      ['pic-1.jpg', 1600, 1600, 'Two words that decide everything'],
      ['pic-2.jpg', 1600, 1600, 'What each store asks of you'],
      ['pic-3.jpg', 1600, 1600, 'Who owns an AI-assisted book'],
      ['pic-4.jpg', 1600, 1600, 'What readers think, and what to tell them'],
      ['pic-5.jpg', 1600, 1600, 'Where AI genuinely helps, and where it quietly hurts'],
    ],
    'what-books-can-learn-from-game-design': [
      ['pic-1.jpg', 1600, 1600, '1. Teach the reader to read your book'],
      ['pic-2.jpg', 1600, 1600, '2. Let the reader set the difficulty'],
      ['pic-3.jpg', 1600, 1600, '3. Show the reader their progress'],
      ['pic-4.jpg', 1600, 1600, '4. Let the reader fail cheaply'],
      ['pic-5.jpg', 1600, 1600, '5. Hide the world in the margins'],
    ],
  };
  // A page that places its own pictures puts each at the end of its section, right above the break - unless the
  // page puts it inside its section, where PAGE_BEFORE names the paragraph it stands above (short-form's five).
  // (Typography's last stood above its checklist with no break until 2026-12-06, when the page's missing break
  // was restored by a correction: every heading after the first follows a rule.)
  const PAGE_PLACED = new Set(['reader-friendly-margins-line-lengths', 'microtypography-small-details-transform-reading',
    'passive-income-digital-publishing', '10-typography-rules-worth-breaking', 'inside-a-beautiful-poetry-epub',
    'publishing-short-form-digital-books', 'the-most-overused-book-fonts', 'what-ai-means-for-independent-authors',
    'what-books-can-learn-from-game-design', 'too-late-after-45']);
  const PAGE_BEFORE: Record<string, string> = {
    'publishing-short-form-digital-books pic-1.jpg': '<p>Judge the length',
    'publishing-short-form-digital-books pic-2.jpg': '<p>Treat completion',
    'publishing-short-form-digital-books pic-3.jpg': '<p>The other stores do',
    'publishing-short-form-digital-books pic-4.jpg': '<p>Enrol in',
    'publishing-short-form-digital-books pic-5.jpg': '<p>Keep the',
  };
  // The sections that are a list, with no paragraph: the picture follows the list (2026-12-04). (A label over
  // a list, p.label, is not a paragraph: a picture never stands between a label and its list. No pictured
  // section has one since the checklist's picture left the closing list, 2026-12-05.)
  const AFTER_LIST = new Set(['The mistakes people make', 'Reflowable books that get the small things right',
    'The mistakes that cost money', 'Books built for the browser', 'Picture and reference books that use the screen']);
  // A picture pictures.txt puts after a named line ("| after: words"): right after the block that holds it,
  // a list as a whole, or a paragraph (V, 2026-12-05: "put the last image after this line"). The last three
  // close the section before the closing list, the pictures that left it (V, 2026-12-05).
  const AFTER_LINE: Record<string, string> = {
    'free-vs-paid-tools pic-5.jpg': 'Paying a monthly subscription for a book a year, or buying a Mac-only app for a Windows household.',
    'open-source-publishing-tools pic-4.jpg': 'study how clean markup is made',
    'pre-launch-checklist pic-5.jpg': 'our guide to building an ARC team covers delivery',
    'ebook-mistakes-writers-make pic-6.jpg': 'inform us of the use of such tools or processes',
  };
  for (const [slug, want] of Object.entries(PLACED)) {
    const p = blog.bySlug.get(slug)!;
    assert.ok(p.pictures.every((x) => /^[0-9a-f]{10}$/.test(x.version)), `${slug}: each has its own version`);
    assert.equal(new Set(p.pictures.map((x) => x.version)).size, want.length, `${slug}: different pictures`);
    // Each figure follows the first paragraph after its heading (in a list section, the list), and the
    // heading is the one pictures.txt names.
    const blocks = p.body.split('\n');
    const got = p.pictures.map((x) => {
      const i = blocks.findIndex((b) => b.includes(`src="${x.file}"`));
      const h = blocks.slice(0, i).map((b, k) => [b, k] as const).filter(([b]) => b.startsWith('<h2>')).pop()!;
      const heading = h[0].replace(/^<h2>|<\/h2>$/g, '');
      const label = (b: string) => b.startsWith('<p class="label">');
      const line = AFTER_LINE[`${slug} ${x.file}`];
      const before = PAGE_BEFORE[`${slug} ${x.file}`];
      if (PAGE_PLACED.has(slug) && before) {
        assert.ok(blocks[i + 1].startsWith(before), `${slug} ${x.file}: where the page puts it, above ${before}`);
      } else if (PAGE_PLACED.has(slug)) {
        assert.equal(blocks[i + 1], '<hr />', `${slug} ${x.file}: where the page puts it, closing its section`);
      } else if (line && /^<p[ >]/.test(blocks[i - 1])) {
        assert.ok(i - 1 > h[1], `${slug} ${x.file}: right after a paragraph of its section`);
        assert.ok(blocks[i - 1].replace(/<[^>]+>/g, '').includes(line), `${slug} ${x.file}: the paragraph holds the line`);
      } else if (line) {
        const open = blocks.slice(0, i).map((b, k) => [b, k] as const).filter(([b]) => /^<[uo]l[ >]/.test(b)).pop()!;
        assert.ok(open[1] > h[1] && /^<\/[uo]l>$/.test(blocks[i - 1]), `${slug} ${x.file}: right after a list of its section`);
        assert.ok(blocks.slice(open[1], i).includes(`<li>${line}</li>`), `${slug} ${x.file}: the list holds the line`);
      } else if (AFTER_LIST.has(heading)) {
        const first = blocks.slice(h[1] + 1).findIndex((b) => !label(b)) + h[1] + 1;
        assert.match(blocks[first], /^<[uo]l[ >]/, `${slug} ${x.file}: the section opens with its list (under its label, if any)`);
        assert.ok(/^<\/[uo]l>$/.test(blocks[i - 1]) && blocks.slice(first, i).filter((b) => /^<[uo]l[ >]/.test(b)).length === 1, `${slug} ${x.file}: right after that first list`);
        assert.ok(!blocks.slice(h[1] + 1, i).some((b) => /^<p[ >]/.test(b) && !label(b)), `${slug} ${x.file}: the section has no paragraph before it`);
      } else {
        // The first paragraph may follow a table (traditional-vs-indie's "Timelines"); a label is not one.
        const firstP = blocks.slice(h[1] + 1).findIndex((b) => /^<p[ >]/.test(b) && !label(b)) + h[1] + 1;
        assert.ok(i === firstP + 1, `${slug} ${x.file}: right after the section's first paragraph`);
      }
      return [x.file, x.width, x.height, heading];
    });
    assert.deepEqual(got, want, slug);
  }
  // Every other article has none.
  assert.deepEqual(blog.posts.filter((q) => q.pictures.length).map((q) => q.slug).sort(), Object.keys(PLACED).sort());
});

test('blog: a page\'s own pictures keep their alt text and captions; every other picture is an illustration (V, 2026-12-05)', () => {
  // V, 2026-12-05: "keep captions + alt". The three pages of that evening place their own pictures, with alt
  // text on each and, in two of them, a caption of the writer's words under it, the cover's included.
  const blog = loadBlogContent('en');
  // V, 2026-12-06: a caption carries a line of its section, never a description of the picture (the alt
  // text describes it). The new captions are the articles' own words, set by tools/blog/corrections.json;
  // passive income's already were.
  const CAPTIONED: Record<string, { lead: string | null; captions: string[] }> = {
    'reader-friendly-margins-line-lengths': { lead: null, captions: [] },
    'microtypography-small-details-transform-reading': {
      lead: 'When the pages feel hard to read, the cause is usually not the writing. It is a handful of small type decisions.',
      captions: ['In a reflowable ebook you do not set the line length at all.',
        'Too little, and descenders tangle with the ascenders below them. Too much, and the lines stop belonging to each other.',
        'Justification needs words that can break.',
        'Never fake small capitals by shrinking full capitals.',
        'The line left at the bottom is an orphan. The line carried to the top is a widow.'],
    },
    'passive-income-digital-publishing': {
      lead: 'A book already written can keep selling.',
      // The first caption was an order until 2026-12-06 ("Work the royalty map out before setting a price.");
      // it is now a line of its section, as every caption is.
      captions: ['You choose the price and the route once, and they count on every copy.', 'Subscription reading pays by the page or by the minute.',
        'The printing bill comes out of every copy.', 'More shops, more cuts.', 'The backlist is where income steadies.'],
    },
    '10-typography-rules-worth-breaking': {
      lead: null,
      captions: ['In CSS, 66ch does not give you 66 characters.',
        'Without hyphenation, the only way to fill a line is to widen its spaces.',
        'Choose the face by its quality at your size, not by its category.',
        'Capitals flatten the shapes of words.',
        'The requirement is a ratio, not a colour.'],
    },
    'inside-a-beautiful-poetry-epub': {
      lead: 'A reader who meets the wrong ending meets a different poem.',
      captions: ['The file has to know which breaks the poet chose and which breaks the screen forced.',
        'A stanza is not a paragraph with gaps.',
        'A shaped poem may need fixed layout. A sonnet does not.',
        'The question is never whether they wrap. It is whether the reader can tell a wrap from a line ending.',
        'The reader owns the type size. Your job is the spacing between stanzas, not the size of the letters.'],
    },
    'publishing-short-form-digital-books': { lead: null, captions: [] },
    'the-most-overused-book-fonts': {
      lead: 'Overused is not the same as bad. Every font in this article does its original job well.',
      captions: ['A typeface rarely becomes overused because readers love it. It becomes overused because it was there.',
        'Times New Roman was commissioned for a newspaper, and it still behaves like one.',
        'Helvetica is one of the most widely used sans-serifs in the world, and Arial is its shadow.',
        'Calibri is the clearest case of a default becoming a habit.',
        'Some fonts are not defaults. They are costumes, and the costume is the whole point.'],
    },
    'what-ai-means-for-independent-authors': {
      lead: 'Everything the stores ask starts with two words: AI-generated and AI-assisted.',
      captions: ['The amount of editing does not move a passage between the two boxes; who created it first does.',
        'As of December 2026, the four big routes to market handle AI differently.',
        'Copyright in the United States protects human authorship, and only human authorship.',
        'Readers do not need a lecture on your workflow, only one honest sentence.',
        'Every factual claim a tool hands you needs checking against a source you opened yourself.'],
    },
    'what-books-can-learn-from-game-design': {
      lead: 'Many readers who buy your book will not finish it.',
      captions: ['Your first chapter is World 1-1. It has one job: to teach the reader how your book works, without saying so.',
        'A reader who is struggling does not need a lecture on perseverance. They need a way through.',
        'Chapters are the checkpoints of a book, and their length is a design decision.',
        'A reader who can retell the plot has understood it. A reader who cannot has found where your book fails.',
        'The world feels bigger when it arrives in pieces, through an object or a remark in passing.'],
    },
  };
  for (const p of blog.posts) {
    const own = CAPTIONED[p.slug];
    if (!own) {
      assert.ok(p.pictures.every((x) => x.alt === '' && x.caption === null), `${p.slug}: its pictures are illustrations, alt="" and uncaptioned`);
      assert.equal(p.thumbnailAlt, '', `${p.slug}: its lead picture is an illustration`);
      assert.equal(p.thumbnailCaption, null, `${p.slug}: its lead picture has no caption`);
      continue;
    }
    assert.ok(p.thumbnailAlt.length > 20 && p.pictures.every((x) => x.alt.length > 20), `${p.slug}: every picture keeps its page's alt text`);
    assert.equal(p.thumbnailCaption, own.lead, `${p.slug}: the cover's caption`);
    assert.deepEqual(p.pictures.filter((x) => x.caption !== null).map((x) => x.caption), own.captions, `${p.slug}: the captions, word for word`);
    // A caption never repeats its picture's alt text: it says what the section says (V, 2026-12-06).
    for (const x of p.pictures) assert.notEqual(x.caption, x.alt, `${p.slug}: ${x.file}'s caption repeats its alt text`);
    assert.notEqual(p.thumbnailCaption, p.thumbnailAlt, `${p.slug}: the cover's caption repeats its alt text`);
  }
  // V approved the alt text of the picture he put in (2026-12-05: "alt text is fine").
  assert.equal(blog.bySlug.get('reader-friendly-margins-line-lengths')!.pictures[0].alt,
    'Aerial photograph of five grey wolves walking in single file along a straight track through snow, between scattered spruce trees.');
  // As served: the caption under its picture, the alt on it; the lead's in the post's own picture frame.
  const micro = blog.bySlug.get('microtypography-small-details-transform-reading')!;
  const html = renderBlogPost(testConfig(), blog, micro);
  assert.match(html, /<figure class="pic"><img [^>]*alt="Mosaic of two swallows[^"]*" loading="lazy" decoding="async" \/><figcaption>Never fake small capitals by shrinking full capitals\.<\/figcaption><\/figure>/);
  assert.match(html, /<figure class="post-pic"><img [^>]*alt="A bookbinder's workbench seen from above: [^"]*" \/><figcaption>When the pages feel hard to read, the cause is usually not the writing\. It is a handful of small type decisions\.<\/figcaption><\/figure>/);
  assert.match(html, /<figure class="pic tall"><img [^>]*alt="Paper collage[^"]*"[^>]*\/><figcaption>The line left at the bottom is an orphan\. The line carried to the top is a widow\.<\/figcaption><\/figure>/);
  // A caption standing anywhere but under its picture is not something the blog serves.
  const stray: BlogContent = { ...blog, posts: [{ ...micro, body: micro.body.replace('<section class="sources">', '<figcaption>loose</figcaption>\n<section class="sources">') }] };
  assert.match(checkBlogContent(stray).join(' | '), /a picture in the article that is not/);
});

test('blog: no picture in an article\'s last section, the closing list (V, 2026-12-05)', () => {
  // "We do not need to put any images after we provide the end list to the reader": bottom up, the page reads
  // sources, stamp, the closing list, the Beuk-mark break, then the last picture. tools/blog/import_post.py
  // refuses such a picture too; this holds the committed posts to it.
  const blog = loadBlogContent('en');
  for (const p of blog.posts) {
    const blocks = p.body.split('\n');
    const end = blocks.findIndex((b) => b.startsWith('<section class="sources">'));
    const article = blocks.slice(0, end);
    const closing = article.map((b, k) => [b, k] as const).filter(([b]) => b.startsWith('<h2>')).pop()!;
    const late = article.slice(closing[1]).filter((b) => b.startsWith('<figure class="pic'));
    assert.deepEqual(late, [], `${p.slug}: a picture in its closing section, ${closing[0]}`);
  }
  // the five that broke it on 2026-12-05 now end the section before the closing list with their last picture
  for (const slug of ['free-fonts-ebooks', 'selling-direct-vs-amazon', 'open-source-publishing-tools', 'pre-launch-checklist', 'ebook-mistakes-writers-make']) {
    const blocks = blog.bySlug.get(slug)!.body.split('\n');
    const last = blocks.map((b, k) => [b, k] as const).filter(([b]) => b.includes('<figure class="pic">')).pop()!;
    assert.equal(blocks[last[1] + 1], '<hr />', `${slug}: the last picture stands right above the Beuk-mark break`);
  }
});
test('blog: every article ends on its closer, in one card (V, 2026-12-06)', () => {
  // "The last section ... needs to be a list or something catchy which the user would remember": the renderer
  // sets each article's last section apart as a card, so the last thing a reader sees is the thing to take away.
  const blog = loadBlogContent('en');
  for (const p of blog.posts) {
    const html = renderBlogPost(testConfig(), blog, p);
    const body = html.slice(html.indexOf('<div class="post-body">'), html.indexOf('<div class="post-made">'));
    assert.equal(body.split('<section class="closer">').length - 1, 1, `${p.slug}: one closer card`);
    assert.match(body, /<\/section>\s*<\/div>\s*$/, `${p.slug}: the card ends the article`);
    const lastHeading = p.body.split('<section class="sources">')[0].match(/<h2>.*?<\/h2>/g)!.pop()!;
    assert.ok(body.includes(`<section class="closer">\n${lastHeading}`), `${p.slug}: the card opens on the last heading`);
  }
  // an article with no heading has no closer to set apart
  assert.equal(withCloser('<p>a</p>'), '<p>a</p>');
});

test('blog: every closer is a list (V, 2026-12-06)', () => {
  const blog = loadBlogContent('en');
  const closer = (p: BlogPost) => { const a = p.body.split('<section class="sources">')[0]; return a.slice(a.lastIndexOf('<h2>')); };
  for (const p of blog.posts) assert.match(closer(p), /<(ul|ol)\b/, `${p.slug}: its closer holds a list`);
  const plain = (h: string) => h.replace(/<h2>.*?<\/h2>/, '').replace(/<\/(li|p)>/g, ' ').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  // Try this tonight in three steps. Splitting the first sentence leaves out one "and" and makes one comma a full
  // stop, which V chose over keeping every character (2026-12-06: "talk one page"): the hooks are his words.
  assert.equal(plain(closer(blog.bySlug.get('too-late-after-45')!)),
    'Open the manuscript, or a blank page. Talk one page into it instead of typing. On a Mac, dictation lets you speak “anywhere you can type”. In under an hour, “too late” becomes a page that exists.');
  // the Freebie keeps its two sentences and its prompt, word for word, then three steps
  const free = closer(blog.bySlug.get('passive-income-digital-publishing')!);
  assert.match(plain(free), /^An image model made the picture at the top of this article from the prompt below\. The prompt is free to copy, change and reuse\. Wide 16:9 oil painting of a small book market stall at dusk: .* no lettering of any kind\. /);
  // the prompt itself, word for word as it was published (a prompt changed is not the prompt that made the picture)
  assert.equal(free.match(/<blockquote class="excerpt">\n<p>([\s\S]*?)<\/p>\n<\/blockquote>/)?.[1],
    'Wide 16:9 oil painting of a small book market stall at dusk: tall stacks of cloth-bound books, a lit brass lamp, a folded patterned shawl draped over a wooden crate, more crates of books at the edges, a deep teal evening sky warming to amber at the horizon. Rich impasto brushwork, warm lamplight against cool dusk blues. No people, no faces, no readable text, no brand marks, no lettering of any kind.');
  assert.equal((free.match(/<li>/g) ?? []).length, 3);
  for (const c of [closer(blog.bySlug.get('too-late-after-45')!), free]) {
    for (const li of c.match(/<li>.*?<\/li>/g) ?? []) assert.match(li, /^<li><strong>[^<]+<\/strong>/, `each step opens on its bold hook: ${li}`);
  }
});

test('blog content: the check names what an article must not hold', () => {
  const real = loadBlogContent('en');
  const p = real.posts[0];
  const bad = (body: string): string[] => {
    // the pictures as parsePost reads them from this body (the real post's own are in its body, not this one)
    const post: BlogPost = { ...p, body, pictures: [...body.matchAll(INLINE_PICTURE)].map((m) => ({ file: m[1], width: 1600, height: 873, version: '', alt: m[4], caption: m[5] ?? null })) };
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
  // A picture in the article: only one of its own, only in the importer's form.
  const own = bad;
  const fig = (src: string) => `<figure class="pic"><img src="${src}" width="1600" height="873" alt="" /></figure>\n`;
  assert.deepEqual(own(ok.replace('<section', fig('pic-1.jpg') + '<section')), [], 'the post\'s own pic-1.jpg (it exists)');
  assert.match(own(ok.replace('<section', fig('pic-9.jpg') + '<section')).join(' | '), /its picture pic-9\.jpg is missing/);
  assert.match(own(ok.replace('<section', fig('https://example.com/x.jpg') + '<section')).join(' | '), /a picture in the article that is not/);
  assert.match(own(ok.replace('<section', '<img src="pic-1.jpg" width="1600" height="873" alt="" />\n<section')).join(' | '), /a picture in the article that is not/);
  assert.match(own(ok.replace('<section', fig('pic-1.jpg').replace('alt=""', 'alt="x" onerror="y"') + '<section')).join(' | '), /a picture in the article that is not|onerror/);
  assert.match(own(ok.replace('<section', fig('pic-1.jpg') + fig('pic-1.jpg') + '<section')).join(' | '), /one picture placed twice/);
});

test('blog content: a code block and a picture pair, as the desk writes them, pass the check and are served (V, 2026-12-20)', () => {
  const real = loadBlogContent('en');
  const p = real.posts.find((x) => x.slug === 'the-most-overused-book-fonts')!;
  const as = (body: string): BlogPost => ({ ...p, body, pictures: picturesIn(body, (f) => pictureVersion(p.dir, f)) });
  const check = (body: string) => {
    const post = as(body);
    return checkBlogContent({ posts: [post], bySlug: new Map([[post.slug, post]]), stamp: '' });
  };
  const ok = '<p>Words.<sup><a href="#s1">1</a></sup></p>\n<section class="sources">\n<h2>Sources</h2>\n<ol>\n<li id="s1">A source.</li>\n</ol>\n</section>';
  const code = '<pre><code>body {<br />  font-family: "Literata", Georgia, serif;<br />  margin: 0 &lt;auto&gt; &amp; more;<br />}</code></pre>';
  const pair = '<figure class="pic pair"><img src="pic-3.jpg" width="1600" height="1600" alt="" /><img src="pic-5.jpg" width="1600" height="1600" alt="" /><figcaption>Both, side by side.</figcaption></figure>';
  const body = ok.replace('<section', `${code}\n${pair}\n<section`);
  assert.deepEqual(check(body), [], 'a code block and a pair are what the blog serves');
  // a pair's two pictures are two of the article's pictures, the caption going with the first
  assert.deepEqual(as(body).pictures.map((x) => [x.file, x.caption]), [['pic-3.jpg', 'Both, side by side.'], ['pic-5.jpg', null]]);
  assert.match(check(body.replace('pic-5.jpg', 'pic-9.jpg')).join(' | '), /its picture pic-9\.jpg is missing/);
  assert.match(check(body.replace('class="pic pair"', 'class="pic trio"')).join(' | '), /<figure class="trio"> is not something the blog serves|a picture in the article that is not/);
  assert.match(check(body.replace('<pre>', '<pre class="x">')).join(' | '), /<pre class="x"> is not something the blog serves/);
  assert.equal(withoutPictures(body).includes('<img'), false);
  // served: the code as written; each picture of the pair its half-column copy, lazily, with its own version
  const html = renderBlogPost(testConfig(), real, as(body));
  assert.ok(html.includes(code), 'the code block, its lines and characters as stored');
  const [v3, v5] = ['pic-3.jpg', 'pic-5.jpg'].map((f) => pictureVersion(p.dir, f));
  assert.ok(/^[0-9a-f]{10}$/.test(v3) && /^[0-9a-f]{10}$/.test(v5));
  const img = (f: string, v: string) => `<img src="/blog/${p.slug}/${f.replace('.jpg', '-640.jpg')}?v=${v}" srcset="/blog/${p.slug}/${f.replace('.jpg', '-640.jpg')}?v=${v} 640w, /blog/${p.slug}/${f}?v=${v} 1600w" sizes="(max-width: 560px) calc(100vw - 78px), (max-width: 780px) calc(50vw - 45px), 324px" width="1600" height="1600" alt="" loading="lazy" decoding="async" />`;
  assert.ok(html.includes(`<figure class="pic pair">${img('pic-3.jpg', v3)}${img('pic-5.jpg', v5)}<figcaption>Both, side by side.</figcaption></figure>`), 'the pair, served');
  // blog.css draws both: the code block on its own ground, scrolling sideways; the pair in two columns, one on a phone
  const css = readFileSync(path.join(import.meta.dirname, '..', 'client', 'site', 'blog.css'), 'utf8');
  assert.match(css, /\.post-body pre\{[^}]*overflow-x:auto[^}]*white-space:pre/);
  assert.match(css, /\.post-body figure\.pic\.pair\{display:grid;grid-template-columns:1fr 1fr/);
  assert.match(css, /@media\(max-width:560px\)\{\.post-body figure\.pic\.pair\{grid-template-columns:1fr\}/);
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
    assert.match(index.html, /href="\/site\/blog\.css\?v=[0-9a-f]{10}"/);
    assert.match(index.html, /href="\/assets\/fonts\/fonts-site\.css"/);
    assert.ok(!/<script|\sstyle="/.test(index.html), 'no script and no inline style (the Caddyfile policy)');
    const order = [...index.html.matchAll(/<li class="tile(?: newest)?">\s*<a href="\/blog\/([a-z0-9-]+)">/g)].map((m) => m[1]);
    assert.deepEqual(order, SLUGS_NEWEST_FIRST);
    assert.match(index.html, /<li class="tile newest">\s*<a href="\/blog\/the-most-overused-book-fonts">/);
    assert.equal((index.html.match(/class="t-pic"/g) ?? []).length, SLUGS_NEWEST_FIRST.length);

    const p = blog.bySlug.get('arc-team')!;
    const page = await getPage(s.base, '/blog/arc-team');
    assert.equal(page.status, 200);
    assert.match(page.html, /<h1>Your first ARC team: finding readers, delivering files<\/h1>/);
    // The meta line, as the article wrote it.
    assert.match(page.html, /<p class="post-meta">The Beuk Blog · Launch &amp; marketing · <time datetime="2026-11-30">30 November 2026<\/time> · 7 min read<\/p>/);
    assert.match(page.html, /<meta property="og:type" content="article" \/>/);
    const arcV = blog.bySlug.get('arc-team')!.pictureVersion;
    assert.match(arcV, /^[0-9a-f]{10}$/);
    assert.match(page.html, new RegExp(`<meta property="og:image" content="[^"]*/blog/arc-team/thumb\\.jpg\\?v=${arcV}" />`));
    assert.ok(page.html.includes(`<figure class="post-pic"><img src="/blog/arc-team/thumb.jpg?v=${arcV}" `), 'the article picture carries its version');
    assert.ok(index.html.includes(`src="/blog/arc-team/thumb-640.jpg?v=${arcV}"`), 'and so does its tile');
    assert.equal((await fetch(`${s.base}/blog/arc-team/thumb.jpg?v=${arcV}`)).status, 200, 'the route reads past the query');
    assert.ok(page.html.includes(`<p>${p.made}</p>`), 'the "How this was made" line');
    assert.match(page.html, /<img src="\/site\/blog-stamp\.webp" width="150" height="180" alt="Beukbinders postage stamp seal" \/>/);
    assert.match(page.html, /<section class="sources">\s*<details class="src-all">\n<summary><h2>Sources \(\d+\)<\/h2><\/summary>/);
    assert.ok(page.html.indexOf('class="post-made"') < page.html.indexOf('<section class="sources">'), 'the stamp and its line come before the sources, as in the article');
    assert.match(page.html, /<div class="brk" aria-hidden="true"><span><\/span><svg class="mark" width="14" height="18"/);
    assert.ok(!page.html.includes('<hr />'), 'every section break is the ornament');
    assert.match(page.html, /<a class="older" href="\/blog\/word-copy-paste"><span>Older<\/span>/);
    assert.match(page.html, /<a class="newer" href="\/blog\/epub-happy-hour"><span>Newer<\/span>/);
    assert.ok(!/<script|\sstyle="/.test(page.html), 'no script and no inline style');
    assert.match((await getPage(s.base, '/blog/free-vs-paid-tools')).html, /<figure class="post-pic"><img src="[^"]+" width="1600" height="900"/);
    // A portrait lead picture keeps its shape: the same article with its picture's sides swapped.
    const fvp = blog.bySlug.get('free-vs-paid-tools')!;
    assert.match(renderBlogPost(testConfig(), blog, { ...fvp, thumbnailWidth: 900, thumbnailHeight: 1600 }), /<figure class="post-pic tall"><img src="[^"]+" width="900" height="1600"/);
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
    // Pictures inside an article: served small first, the large one for a wide column, each with its own
    // version, lazy; the route serves an article's own placed pictures and nothing else.
    const llm = blog.bySlug.get('best-llm-skills-writing')!;
    const llmHtml = (await getPage(s.base, '/blog/best-llm-skills-writing')).html;
    for (const x of llm.pictures) {
      const small = `/blog/best-llm-skills-writing/${x.file.replace('.jpg', '-640.jpg')}?v=${x.version}`;
      const big = `/blog/best-llm-skills-writing/${x.file}?v=${x.version}`;
      assert.ok(llmHtml.includes(`<figure class="pic"><img src="${small}" srcset="${small} 640w, ${big} 1600w" sizes="(max-width: 780px) calc(100vw - 78px), 660px" width="1600" height="${x.height}" alt="" loading="lazy" decoding="async" /></figure>`), x.file);
      for (const u of [small, big]) {
        const r = await fetch(`${s.base}${u}`);
        assert.equal(r.status, 200, u);
        assert.equal(r.headers.get('content-type'), 'image/jpeg', u);
      }
    }
    assert.ok(!/<img src="pic-/.test(llmHtml), 'no picture is left with its bare file name');
    // A picture taller than wide (the manga article's strip, 679 x 1600) stands at most 560 px tall: its
    // width there is 560 x 679 / 1600 = 238 px, which is what the browser is told to fetch for.
    const strip = blog.bySlug.get('manga-comics-digital-layout')!.pictures.find((x) => x.file === 'pic-4.jpg')!;
    const mangaHtml = (await getPage(s.base, '/blog/manga-comics-digital-layout')).html;
    const stripSmall = `/blog/manga-comics-digital-layout/pic-4-640.jpg?v=${strip.version}`;
    assert.ok(mangaHtml.includes(`<figure class="pic tall"><img src="${stripSmall}" srcset="${stripSmall} 640w, /blog/manga-comics-digital-layout/pic-4.jpg?v=${strip.version} 679w" sizes="238px" width="679" height="1600" alt=""`), 'the tall strip');
    assert.equal((mangaHtml.match(/<figure class="pic tall">/g) ?? []).length, 1, 'only the strip is tall');
    assert.ok(llmHtml.indexOf('class="pic"') > llmHtml.indexOf('<div class="post-body">'), 'inside the article');
    assert.ok(llmHtml.lastIndexOf('class="pic"') < llmHtml.indexOf('<section class="sources">'), 'before its sources');
    for (const bad of ['/blog/best-llm-skills-writing/pic-6.jpg', '/blog/best-llm-skills-writing/pic-1.webp', '/blog/best-llm-skills-writing/pictures.txt']) {
      assert.equal((await fetch(`${s.base}${bad}`)).status, 404, bad);
    }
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
    for (const old of MOVED_POSTS.keys()) assert.ok(!xml.includes(`/blog/${old}<`), `the sitemap lists /blog/${old} no more`);
  } finally {
    await s.close();
  }
});

test('blog: every correction in tools/blog/corrections.json is for a post that is here', async () => {
  // The importer finds a post's corrections by its slug. A post renamed without re-keying them would be
  // imported without them, and nothing would say so (2026-12-06: ebook-mistakes became ebook-mistakes-writers-make).
  const { readFileSync } = await import('node:fs');
  const corrections = JSON.parse(readFileSync(path.resolve(import.meta.dirname, '..', 'tools', 'blog', 'corrections.json'), 'utf8'));
  const slugs = Object.keys(corrections).filter((k) => !k.startsWith('_'));
  const blog = loadBlogContent('en');
  assert.deepEqual(slugs.filter((s) => !blog.bySlug.has(s)), []);
  // 12 until 2026-12-06; 20 since the "My advice" labels came out of every article that had them; 19 since
  // passive-income was rewritten in the repo; 23 since the pull quotes (V, 2026-12-07) gave four articles their
  // first corrections (20-beautifully-designed, free-vs-paid, pre-launch, what-beta-readers); 24 since
  // traditional-vs-indie's dead SFWA source went to its archived copy (2026-12-15).
  assert.equal(slugs.length, 24);
  // An article rewritten in the repo (V, 2026-12-06) is one the importer leaves alone: it is a post here, it has
  // no live corrections, and its old ones stay on record under "_absorbed".
  const rewritten = Object.keys(corrections._rewritten ?? {});
  assert.deepEqual(rewritten, ['passive-income-digital-publishing', 'too-late-after-45']);
  for (const s of rewritten) {
    assert.ok(blog.bySlug.has(s), `${s}: rewritten, and a post here`);
    assert.ok(!(s in corrections), `${s}: rewritten, so no corrections apply to it`);
    assert.ok(Array.isArray(corrections._absorbed?.[s]), `${s}: its old corrections kept under _absorbed`);
  }
});

test('blog: the approved pull quotes stand, and a quoted one\'s page is in its sources (V, 2026-12-07; any number per article, V, 2026-12-12)', () => {
  // The 18 approved pull quotes go in through tools/blog/corrections.json: each was found word for word on a page
  // read in full, and that page is among the article's sources. A re-import that lost one would fail here.
  const PULLS: [string, string, string][] = [
    ['inside-a-beautiful-poetry-epub', 'Poetry is the sound of language', 'https://academic.macmillan.com/academictrade/9781555974886/theartofthepoeticline'],
    ['microtypography-small-details-transform-reading', 'Give full typographical attention', 'https://webtypography.net/intro'],
    ['reader-friendly-margins-line-lengths', 'A book with proper margins says', 'https://craigmod.com/essays/lets_talk_about_margins/'],
    ['free-fonts-ebooks', 'System fonts are only ‘free’', 'https://practicaltypography.com/free-fonts.html'],
    ['the-most-overused-book-fonts', 'I think people who don’t like Comic Sans', 'https://www.dezeen.com/2014/11/27/vincent-connare-typography-interview-comic-sans-ms/'],
    ['manga-comics-digital-layout', 'Each page-turn or page-swipe', 'https://www.publishersweekly.com/pw/by-topic/booknews/comics/article/52508-mark-waid-is-thrillbent-on-going-digital.html'],
    ['20-beautifully-designed-digital-books', 'Typography matters because', 'https://practicaltypography.com/why-does-typography-matter.html'],
    ['open-source-publishing-tools', 'When you lose interest in a program', 'http://www.catb.org/~esr/writings/cathedral-bazaar/cathedral-bazaar/ar01s02.html'],
    ['free-vs-paid-tools', 'You do not have to use D2D', 'https://draft2digital.com/blog/draft2digital-introduces-improved-automated-layout-for-print/'],
    ['epub-pdf-mobi', 'Use PDF only for documents', 'https://www.nngroup.com/articles/avoid-pdf-for-on-screen-reading/'],
    ['what-beta-readers-look-for', 'You can never read your own book', 'https://www.theguardian.com/books/2010/feb/20/ten-rules-for-writing-fiction-part-one'],
    ['pre-launch-checklist', 'The first law of proofreading', 'https://www.newyorker.com/magazine/2024/05/20/tabula-rasa-volume-four'],
    ['word-copy-paste', 'Styles are the DNA of document layout', 'https://practicaltypography.com/paragraph-and-character-styles.html'],
    ['epub-happy-hour', 'Never send incomplete or placeholder files', 'https://itunespartner.apple.com/books/support/31-set-up-book-pre-order'],
    ['selling-direct-vs-amazon', 'It’s about more profit per sale', 'https://www.thecreativepenn.com/2023/10/20/tips-for-selling-and-marketing-your-books-direct-to-readers/'],
    ['best-llm-skills-writing', 'Can a machine really do the job of a writer', 'https://www.penguin.co.uk/books/58712/the-great-automatic-grammatizator-and-other-stories-by-roald-dahl-introduction-by-wendy-cooling/9780141365565'],
    ['what-books-can-learn-from-game-design', 'We needed somehow to make sure', 'https://iwataasks.nintendo.com/interviews/wii/nsmb/0/3/'],
    ['what-ai-means-for-independent-authors', 'Machines lack minds', 'https://media.cadc.uscourts.gov/opinions/docs/2025/03/23-5233.pdf'],
  ];
  const blog = loadBlogContent('en');
  for (const [slug, start, href] of PULLS) {
    const body = blog.bySlug.get(slug)!.body;
    const [text, sources] = body.split('<section class="sources">');
    assert.ok(text.includes(`<aside class="pull">\n<p>“${start}`), `${slug}: its pull quote, “${start}…”`);
    assert.ok(sources.includes(`href="${href}"`), `${slug}: the pull quote's page is in its sources`);
  }
});

test('blog: an article that changed its address sends its old one, and its pictures\', to the new (V, 2026-12-06)', async () => {
  // V, 2026-12-06: the folders dated one a day, two renamed; both were live, so their old links redirect.
  assert.deepEqual([...MOVED_POSTS], [
    ['ebook-mistakes', 'ebook-mistakes-writers-make'],
    ['designed-digital-books', '20-beautifully-designed-digital-books'],
  ]);
  const db = await createTestDb();
  const s = await startTestServer(db);
  try {
    const get = async (p: string) => {
      const r = await fetch(`${s.base}${p}`, { redirect: 'manual' });
      return [r.status, r.headers.get('location')] as const;
    };
    assert.deepEqual(await get('/blog/ebook-mistakes'), [301, '/blog/ebook-mistakes-writers-make']);
    assert.deepEqual(await get('/blog/ebook-mistakes/'), [301, '/blog/ebook-mistakes-writers-make']);
    assert.deepEqual(await get('/blog/designed-digital-books'), [301, '/blog/20-beautifully-designed-digital-books']);
    assert.deepEqual(await get('/blog/ebook-mistakes/thumb.jpg'), [301, '/blog/ebook-mistakes-writers-make/thumb.jpg']);
    assert.deepEqual(await get('/blog/designed-digital-books/pic-1-640.jpg'), [301, '/blog/20-beautifully-designed-digital-books/pic-1-640.jpg']);
    // only what the article has: no other file, and no other address, is sent anywhere
    assert.deepEqual(await get('/blog/ebook-mistakes/post.html'), [404, null]);
    assert.deepEqual(await get('/blog/ebook-mistakes/pic-9.jpg'), [404, null]);
    for (const p of ['/blog/constructor', '/blog/__proto__', '/blog/toString/thumb.jpg', '/blog/ebook-mistakes-x'])
      assert.equal((await get(p))[0], 404, p);
    // the new address is the article
    const page = await getPage(s.base, '/blog/ebook-mistakes');
    assert.equal(page.status, 200);
    assert.match(page.html, /<link rel="canonical" href="[^"]*\/blog\/ebook-mistakes-writers-make"/);
  } finally {
    await s.close();
  }
  // The list holds to the posts: an old address that is a post again, or a new one that is gone, is reported.
  const blog = loadBlogContent('en');
  const back = new Map(blog.bySlug);
  back.set('ebook-mistakes', blog.bySlug.get('ebook-mistakes-writers-make')!);
  back.delete('20-beautifully-designed-digital-books');
  assert.deepEqual(checkMovedPosts({ ...blog, bySlug: back }), [
    '/blog/ebook-mistakes is a post again and is listed as moved (MOVED_POSTS)',
    '/blog/designed-digital-books moves to /blog/20-beautifully-designed-digital-books, which is no post (MOVED_POSTS)',
  ]);
});

test('blog: Caddy sends /blog and its articles to the app, and nothing else that starts with "blog"', async () => {
  const { readFileSync } = await import('node:fs');
  const caddy = readFileSync(path.resolve(import.meta.dirname, '..', 'Caddyfile'), 'utf8');
  assert.match(caddy, /@blog path \/blog \/blog\/\*\n\thandle @blog \{\n\t\treverse_proxy app:3000\n\t\}/);
  assert.ok(!/handle \/blog\*/.test(caddy), 'not a prefix match: /blogroll is not the blog');
});

test('blog: an article\'s text is hyphenated everywhere and justified above 700 px, as a book sets it (V, 2026-12-06)', async () => {
  // V: "the right side of all the articles need to be spaced correctly". The browser hyphenates by the page's
  // language, so the article must say it is English; the pull quote stays centred, the labels unbroken.
  // Justified only above 700 px (V, 2026-12-06): on a phone, 51% of justified lines gaped.
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(path.resolve(import.meta.dirname, '..', 'client', 'site', 'blog.css'), 'utf8');
  assert.match(css, /\n\.post-body p,\.post-body li,\.post-body blockquote\{-webkit-hyphens:auto;hyphens:auto;hyphenate-limit-chars:6 3 3\}\n/);
  assert.match(css, /\n@media\(min-width:701px\)\{\.post-body p,\.post-body li,\.post-body blockquote\{text-align:justify\}\}\n/);
  assert.equal((css.match(/text-align:justify/g) ?? []).length, 1, 'justified in that one wide-screen rule only');
  assert.match(css, /@media\(max-width:700px\)\{\.post\{/, 'the phone breakpoint it pairs with');
  assert.match(css, /\n\.post-body aside\.pull p\{text-align:center;-webkit-hyphens:manual;hyphens:manual\}\n/);
  assert.match(css, /\n\.post-body p\.label\{-webkit-hyphens:manual;hyphens:manual\}\n/);
  const blog = loadBlogContent('en');
  assert.match(renderBlogPost(testConfig(), blog, blog.posts[0]), /^<!doctype html>\n<html lang="en">/);
});

test('blog: a featured quote is a quote in the pull quote\'s look, as many as an article likes (V, 2026-12-07)', async () => {
  // V, 2026-12-07: "Can we also add pull quote formatting? I know we pull the quote once, but we just need the
  // format". The pull quote stays the article's one, checked against its page; a featured quote is a quote
  // (<blockquote>, its <cite> under it) set between the same gold lines, centred, in the same Literata italic.
  const real = loadBlogContent('en');
  const p = real.posts[0];
  const check = (body: string) => {
    const post: BlogPost = { ...p, body, pictures: [] };
    return checkBlogContent({ posts: [post], bySlug: new Map([[post.slug, post]]), stamp: '' });
  };
  const sources = '\n<section class="sources">\n<h2>Sources</h2>\n<ol>\n<li id="s1">A source.</li>\n</ol>\n</section>';
  const featured = '<blockquote class="featured">“Words worth a second look.”<cite>Someone, <i>A Book</i></cite></blockquote>';
  assert.deepEqual(check(`<p>Words.<sup><a href="#s1">1</a></sup></p>\n${featured}\n${featured}${sources}`), [], 'the blog serves it, twice in one article too');
  assert.match(check(`<p>Words.<sup><a href="#s1">1</a></sup></p>\n${featured.replace('featured', 'shout')}${sources}`).join(' | '), /<blockquote class="shout"> is not something/);
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(path.resolve(import.meta.dirname, '..', 'client', 'site', 'blog.css'), 'utf8');
  // the pull quote's own lines, centring, size and colour; unhyphenated; and above the wide-screen justification,
  // which .post-body blockquote would otherwise give it
  assert.match(css, /\n\.post-body blockquote\.featured\{margin:28px 0;padding:18px 0;border:0;border-top:2px solid var\(--amber\);border-bottom:2px solid var\(--amber\);text-align:center;font-size:clamp\(20px,2\.6vw,24px\);line-height:1\.4;color:var\(--accent2\);-webkit-hyphens:manual;hyphens:manual\}\n/);
  assert.match(css, /\n\.post-body blockquote\.featured p\{margin:0 0 8px\}\n/);
  // the pull quote's words are a <p>, whose 8px margin sets the cite off; a one-line quote's words are bare
  assert.match(css, /\n\.post-body blockquote\.featured cite\{margin-top:8px\}\n/);
  assert.match(css, /\n\.post-body aside\.pull\{margin:28px 0;padding:18px 0;border-top:2px solid var\(--amber\);border-bottom:2px solid var\(--amber\);text-align:center\}\n/, 'the pull quote it matches, unchanged');
  assert.match(css, /\n\.post-body aside\.pull p\{font-size:clamp\(20px,2\.6vw,24px\);font-style:italic;line-height:1\.4;margin:0 0 8px;color:var\(--accent2\)\}\n/);
  assert.match(css, /\n\.post-body blockquote\{[^}]*font-style:italic;/, 'italic, as every quote is');
});

test('blog: a section opens with its first line in small caps; the lede keeps its drop cap (V, 2026-12-07)', async () => {
  // V, 2026-12-07: "We want to start the blog with Lede but then paragraphs can be small caps to lead in and then
  // continue normally." Shown two ways (the first line, the first three words), V chose the first line: one rule,
  // no article file touched. It reaches a plain paragraph right after a section heading, the closing card's too;
  // a section that opens with a list, sub-heading, table or label has none. Literata as served has no small caps
  // of its own (measured), so the browser draws them from the capitals.
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(path.resolve(import.meta.dirname, '..', 'client', 'site', 'blog.css'), 'utf8');
  assert.match(css, /\n\.post-body h2\+p:not\(\[class\]\)::first-line\{font-variant-caps:small-caps;letter-spacing:\.04em\}\n/);
  assert.equal((css.match(/small-caps/g) ?? []).length, 1, 'that one rule is the only small caps in the sheet');
  assert.match(css, /\n\.post-body p\.lede::first-letter\{float:left;/, 'the lede keeps its drop cap');
  // the rule reaches its paragraphs only if the page sets them straight after their heading, with no class
  const blog = loadBlogContent('en');
  let reached = 0;
  for (const p of blog.posts) {
    const html = renderBlogPost(testConfig(), blog, p);
    reached += (html.match(/<\/h2>\n<p>/g) ?? []).length;
    assert.ok(!/<\/h2>\n<p class="lede"/.test(html), `${p.slug}: the lede opens the article, under no heading`);
    assert.match(html, /<summary><h2>Sources \(\d+\)<\/h2><\/summary>/, `${p.slug}: the sources' heading stands alone in its line, so no lead-in there`);
  }
  assert.ok(reached > 0, 'the articles have sections that open with a paragraph');
});

test('blog: no note marks in the text; the sources behind one line at the end (V, 2026-12-06)', () => {
  // V, 2026-12-06: "almost every line in article had references - that's not a blog, that's a credits page".
  // After measuring 11 well-known blog articles (no numbered notes in any; 10 end with no list, one with six
  // "Further Resources"), he
  // chose: no marks in the text, and the article ends with one line, "Sources (24)", that opens the list.
  // src/blog/render.ts: withoutNoteMarks, collapsedSources. The stored articles keep their notes.
  const blog = loadBlogContent('en');
  const text = (s: string) => s.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  // words are letters only: a mark set against a word ("practice<a href="#s2">2</a>") must not glue its
  // number onto it in the comparison, and a tag is a space, so two table cells never read as one word
  const words = (s: string) => s.replace(/<[^>]+>/g, ' ').match(/\p{L}[\p{L}'’-]*/gu) ?? [];
  const numbers = (s: string) => (s.replace(/<[^>]+>/g, ' ').match(/\d+/g) ?? []).length;
  let notes = 0;
  for (const p of blog.posts) {
    const html = renderBlogPost(testConfig(), blog, p);
    const at = p.body.indexOf('<section class="sources">');
    const stored = [...p.body.slice(0, at).matchAll(/<a href="#(s\d+)">([\s\S]*?)<\/a>/g)];
    // the article: no mark left, and nothing else gone. A mark holds only its number, so the words run as
    // written, and the numbers the reader sees are the stored ones less one per mark.
    const article = html.slice(html.indexOf('<div class="post-body">'), html.indexOf('<div class="post-made">'));
    const written = p.body.slice(0, at);
    for (const m of stored) assert.match(m[2], /^(?:<sup>)?\[?\d+\]?(?:<\/sup>)?$/, `${p.slug}: ${m[1]}'s mark holds only its number`);
    assert.ok(!/href="#s\d+"/.test(article), `${p.slug}: no mark in the text`);
    assert.ok(!/<sup>[\s,;[\]–-]*<\/sup>/.test(article), `${p.slug}: no empty superscript left behind`);
    assert.deepEqual(words(article), words(written), `${p.slug}: the words, as written`);
    assert.equal(numbers(article), numbers(written) - stored.length, `${p.slug}: every number but the marks`);
    assert.ok((text(article).match(/ [.,;:]/g) ?? []).length <= (text(written).match(/ [.,;:]/g) ?? []).length, `${p.slug}: no space left before a stop`);
    notes += stored.length;
    // the end: one closed line, "Sources (N)", and inside it the list exactly as stored
    const list = p.body.slice(at).match(/<h2>Sources<\/h2>\n<ol>([\s\S]*)<\/ol>/)!;
    const n = (list[1].match(/<li id="s\d+">/g) ?? []).length;
    assert.ok(n > 0, `${p.slug}: it lists its sources`);
    assert.ok(html.includes(`<details class="src-all">\n<summary><h2>Sources (${n})</h2></summary>\n<ol>${list[1]}</ol>\n</details>`), `${p.slug}: "Sources (${n})", closed, with the list as written`);
    assert.ok(!/<details class="src-all" open/.test(html), `${p.slug}: the list starts closed`);
    assert.ok(!/popover|src-card|src-open|cite-open|cite-jump/.test(html), `${p.slug}: no cards, no note buttons`);
    assert.ok(!/<script/i.test(html), `${p.slug}: no script`);
  }
  // 754 until the passive-income article was rewritten as a blog (2026-12-06): 757. 728 since it was restructured
  // the same day (46 marks out, 17 in: the article now cites 16 of its 20 sources).
  assert.equal(notes, 728, 'the marks the stored articles keep and the page leaves out (2026-12-06)');
});

test('blog: the pages link their stylesheet by the hash of its bytes, so a new page never meets an old sheet (2026-12-06)', async () => {
  // The edge keeps /site/blog.css in the browser for 4 hours. A page that needs new rules (the note buttons)
  // set with the old sheet shows each note twice. ?v= is the sheet's own hash, so the address changes with it.
  const { createHash } = await import('node:crypto');
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(path.resolve(import.meta.dirname, '..', 'client', 'site', 'blog.css'));
  const href = `/site/blog.css?v=${createHash('sha256').update(css).digest('hex').slice(0, 10)}`;
  assert.equal(blogCssHref(), href);
  const blog = loadBlogContent('en');
  for (const html of [renderBlogIndex(testConfig(), blog), renderBlogPost(testConfig(), blog, blog.posts[0])]) {
    assert.ok(html.includes(`<link rel="stylesheet" href="${href}" />`), 'the page links the sheet by its hash');
    assert.ok(!html.includes('href="/site/blog.css"'), 'no page links the sheet without its hash');
  }
});

test('blog content: every post keeps the v7 sourcing rules: no link in the text, one Beuk line at most, no pull quote twice, no shared source link (V, 2026-12-07)', () => {
  const posts = loadBlogContent('en').posts;
  assert.ok(posts.length >= 26);
  const broken = posts.flatMap((p) => Object.entries(sourcingProblems(p.body)).flatMap(([rule, said]) => said.map((x) => `${p.file}: ${rule}. ${x}`)));
  assert.deepEqual(broken, []);
  // and each rule is seen to break
  const body = '<p class="lede">A <a href="https://example.org/a">link</a> and <a href="/blog/arc-team">a post</a><sup><a href="#s1">1</a></sup>.</p>\n'
    + '<aside class="pull">\n<p>Ours.</p>\n</aside>\n<aside class="pull">\n<p>Ours.</p>\n</aside>\n'
    + '<section class="sources">\n<ol>\n<li id="s1"><a href="https://example.org/a">A</a></li>\n<li id="s2"><a href="https://example.org/a/">A again</a></li>\n</ol>\n</section>';
  const got = sourcingProblems(body);
  assert.equal(got.q.length, 1, got.q.join(' | '));
  assert.match(got.q[0], /“link” links to example\.org/);
  assert.match(got.r[0], /^2 Beuk lines/);
  assert.match(got.s[0], /“Ours\.” stands twice/);
  assert.match(got.t[0], /^sources s1 and s2 share one link \(example\.org\)/);
});
