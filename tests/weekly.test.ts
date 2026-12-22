import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { getSchoolContent } from '../src/school/content.js';
import { checkWeeklyContent, inkSvg, loadWeeklyContent, parseStory, type Issue, type WeeklyContent } from '../src/weekly/content.js';
import { editionLabel, renderIssue, renderStand, TILE_INSIDE, weekLabel } from '../src/weekly/render.js';
import { escapeHtml } from '../src/warmth/markdown.js';
import { createTestDb, startTestServer } from './helpers.js';

/* Beuk Weekly (V, 2026-10-28): the School's newspaper, black on white. */

const root = path.resolve(import.meta.dirname, '..');

async function getPage(base: string, p: string, redirect: RequestRedirect = 'follow') {
  const res = await fetch(`${base}${p}`, { redirect });
  return { status: res.status, html: await res.text(), headers: res.headers };
}

const between = (html: string, start: string, end: string) => {
  const i = html.indexOf(start);
  assert.ok(i >= 0, `${start} is on the page`);
  return html.slice(i, html.indexOf(end, i) + end.length);
};

/* The shelf (V, 2026-11-20): the issues in date order. The School issue,
   first published as No. 1, then No. 3, is Edition 7; the news issues stand round it.
   Editions (V, 2026-11-24): "month, week, and edition number", counted from the
   September back issues, so the four September issues are Editions 1–4 and the
   issues first published as No. 1–6 were Editions 5–10. The eight summer back
   issues (6 July – 24 August, added 2026-11-30) are Editions 1–8, so the
   September issues are Editions 9–12, the School issue Edition 15, and the
   issues first published as No. 1–6 are Editions 13–18. The eight May–June back
   issues (11 May – 29 June, added 2026-12-02) are Editions 1–8, so everything above
   moves eight on: the summer issues are Editions 9–16, the September issues 17–20,
   the School issue Edition 23, and the issues first published as No. 1–6 are
   Editions 21–26. Edition 17 (7 Sept) was the first to carry a leader; the summer
   issues carry one too, except Edition 11, and so do Editions 1, 2 and 7.
   tips: the takeaway's instructions, five unless said.
   These are pins on published editions, so a renumbering or a lost story shows. A new edition needs no line here:
   wantOf() reads what it carries from its own files, and every check below still runs on it. */
const SHELF: Record<number, { week: string; lead: string; shorts: string[]; leader?: string; tips?: number }> = {
  1: { week: '2026-05-11', lead: 'the-publishers-sue-meta-and-name-zuckerberg', shorts: ['comics-sell-creators-struggle', 'spanish-ebooks-flatten-audio-climbs', 'epub-sets-a-course-for-iso'], leader: 'a-badge-is-not-a-contract', tips: 3 },
  2: { week: '2026-05-18', lead: 'the-anthropic-deal-gets-its-hearing', shorts: ['koreas-publishers-want-ai-to-pay', 'a-new-keeper-for-the-subject-codes', 'should-an-epub-say-whether-ai-helped'], leader: 'ignore-the-mood-not-the-paperwork', tips: 3 },
  3: { week: '2026-05-25', lead: 'nobody-can-prove-who-wrote-it', shorts: ['spotify-offers-to-narrate-your-book', 'barnes-nobles-two-answers', 'kobo-readers-cost-more', 'annotations-still-unsettled'], tips: 3 },
  4: { week: '2026-06-01', lead: 'the-contract-book-gets-an-ai-chapter', shorts: ['kobo-plus-adds-six-countries', 'kindles-update-promise-shrinks', 'kyivs-book-festival-opens-under-fire', 'standards-makers-ask-where-the-publishers-are'], tips: 3 },
  5: { week: '2026-06-08', lead: 'paying-listeners-to-stay', shorts: ['kindles-new-windows-app-arrives', 'a-ceo-doubts-the-detectors', 'audio-up-9-ai-barely-registers', 'epubs-draft-charter-meets-read-aloud'], tips: 3 },
  6: { week: '2026-06-15', lead: 'kobo-puts-a-number-on-the-door', shorts: ['kindle-now-recaps-your-book-mid-read', 'a-court-calls-the-summary-googles-own-words', 'children-like-reading-a-little-more', 'going-wide-on-audio-chapter-by-chapter'], tips: 3 },
  7: { week: '2026-06-22', lead: 'mailerlite-shrinks-its-free-plan-again', shorts: ['grow-dont-just-shrink', 'a-free-carbon-calculator-for-books', 'a-watermark-sentence-and-a-vote-put-off'], leader: 'the-cheapest-justice-comes-before-the-wire', tips: 3 },
  8: { week: '2026-06-29', lead: 'cleared-by-their-drafts', shorts: ['licensing-title-by-title', 'homer-in-caines-cloned-voice', 'audio-out-earns-ebooks-in-april', 'epub-34-heads-for-candidate-recommendation'], tips: 3 },
  9: { week: '2026-07-06', lead: 'the-flood-measured', shorts: ['kindle-translate-adds-five-languages', 'read-the-address-first', 'europes-3-euro-parcel-charge', 'image-descriptions-revised'], leader: 'whoever-carries-the-burden', tips: 3 },
  10: { week: '2026-07-13', lead: 'the-999-ceiling-moves', shorts: ['bought-scanned-discarded', 'pocket-books-comes-for-indies', 'read-aloud-back-on-the-bench'], leader: 'price-for-the-reader-who-says-yes', tips: 3 },
  11: { week: '2026-07-20', lead: 'fakes-in-the-slush-pile', shorts: ['kdps-new-ceiling-wont-apply-itself', 'the-opt-out-pitch-read-closely', 'bookshop-org-turns-up-the-audio', 'e-book-buyers-edge-toward-a-class'], tips: 3 },
  12: { week: '2026-07-27', lead: 'the-anthropic-money-is-approved', shorts: ['perplexity-opens-a-bookshop', 'epub-34-reaches-candidate-stage'], leader: 'two-jobs-not-one', tips: 3 },
  13: { week: '2026-08-03', lead: 'agents-open-the-side-door', shorts: ['a-debut-deal-pulled-over-ai-doubts', 'booktok-priced-by-tiktok'], leader: 'ask-the-agent-what-they-sold', tips: 3 },
  14: { week: '2026-08-10', lead: 'more-books-thinner-slices', shorts: ['libro-fm-adds-ebooks', 'the-fight-over-the-copyright-chief', 'prizes-start-asking-about-ai'], leader: 'a-verdict-in-six-hours', tips: 3 },
  15: { week: '2026-08-17', lead: 'the-watermark-arrives', shorts: ['the-agent-who-wasnt', 'amazon-closes-two-doors', 'audio-keeps-climbing'], leader: 'say-what-the-machine-did', tips: 3 },
  16: { week: '2026-08-24', lead: 'amazons-cutting-room', shorts: ['textbook-authors-sue-openai', 'a-service-folds-royalties-stall', 'reflow-isnt-access'], leader: 'the-footprint-is-rented', tips: 3 },
  17: { week: '2026-09-07', lead: 'who-is-claiming-your-3000', shorts: ['library-ebooks-and-print-sales', 'swedens-audio-shelf-shrinks', 'epub-34-waits-on-the-apps'], leader: 'a-fair-use-needs-a-fair-copy', tips: 4 },
  18: { week: '2026-09-14', lead: 'spotify-reads-your-ebook-aloud', shorts: ['ai-saves-less-than-promised', 'disclosing-ai-use', 'epub-accessibility-12'], leader: 'stop-hunting-dashes-start-keeping-notes', tips: 4 },
  19: { week: '2026-09-21', lead: 'the-bookshops-abroad-are-running-short', shorts: ['openais-book-data-on-the-record', 'open-audiobook-format-review', 'a-publishing-scam-loses-in-court'], leader: 'exclusive-is-a-decision-not-a-default', tips: 4 },
  20: { week: '2026-09-28', lead: 'what-an-indie-audio-catalogue-fetches', shorts: ['two-a-week-per-format', 'warsaw-writes-a-floor-under-authors', 'the-flattery-is-machine-made', 'germanys-keyword-assistant'], tips: 4 },
  21: { week: '2026-10-19', lead: 'kindle-plus', shorts: ['acx-deadline', 'etsy-sweetens-the-season', 'epubcheck-540', 'youtube-clears-its-throat'] },
  22: { week: '2026-10-26', lead: 'wide-side-widening', shorts: ['amazon-dust', 'audiobook-house-in-the-andes', 'eighty-bookstores', 'tools-get-cheaper'] },
  24: { week: '2026-11-09', lead: 'what-harpercollins-told-indies', shorts: ['year-of-the-niche', 'norways-price-fence', 'audiobooks-at-35000-feet'] },
  25: { week: '2026-11-16', lead: 'royalty-math', shorts: ['sixty-four-million', 'three-more-flags', 'two-paris-houses', 'epub-34-at-the-door'] },
  26: { week: '2026-11-23', lead: 'vellum-blinks-twice', shorts: ['settlement-checks-in-the-mail', 'ten-percent-of-the-random-house', 'a-receipt-not-a-license'], leader: 'the-scandals-will-end' },
  27: { week: '2026-11-30', lead: 'thirty-one-days-to-sign', shorts: ['epub-34-still-in-pencil', 'ears-ahead-of-screens', 'a-number-for-every-author', 'warsaw-argues-over-the-number-on-the-cover'], tips: 4 },
  28: { week: '2026-12-07', lead: 'the-middleman-weighs-a-sale', shorts: ['kindle-india-moves-to-amazon-com', 'not-the-whole-team', 'medals-without-judges', 'new-jersey-votes-on-the-library-licence'], tips: 4 },
  29: { week: '2026-12-14', lead: 'all-you-can-hear', shorts: ['an-epub-built-to-last', 'booktube-gets-a-shelf', 'the-next-round', 'thirty-times-the-cover-price'], tips: 4 },
  30: { week: '2026-12-21', lead: 'no-way-in-at-bn-press', shorts: ['wattpad-stops-taking-coins', 'october-sets-the-record', 'a-new-paymaster-at-spotify', 'the-copyright-office-moves-out'], tips: 4 },
};
const TIP_WORDS = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six'];
const SCHOOL_ISSUE = 23;
/** Every edition but the School one is a news issue. */
const newsIssues = (w: WeeklyContent) => w.issues.filter((i) => i.number !== SCHOOL_ISSUE);
const wantOf = (i: Issue): (typeof SHELF)[number] =>
  SHELF[i.number] ?? { week: i.week, lead: i.lead.slug, shorts: i.shorts.map((x) => x.slug), leader: i.leaders[0]?.slug, tips: i.takeaways[0]?.blocks.length };

/** 1–99 in words, "Thirty-one": written here, not imported, so the page's own wording is checked against something else. */
const inWords = (n: number) => {
  const ones = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
  const tens = '- - twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
  const said = n < 20 ? ones[n] : tens[Math.floor(n / 10)] + (n % 10 ? `-${ones[n % 10]}` : '');
  return said[0].toUpperCase() + said.slice(1);
};

test('weekly content: the School issue is Edition 23, parses clean, its lead is named, every front and fold story has a summary, every picture is on disk', () => {
  const w = loadWeeklyContent('en');
  assert.deepEqual(checkWeeklyContent(w), []);
  const pinned = Math.max(...Object.keys(SHELF).map(Number));
  assert.ok(w.issues.length >= pinned, `no published edition is missing: ${w.issues.length} on disk, ${pinned} pinned`);
  assert.deepEqual(w.issues.map((i) => i.number), w.issues.map((_i, k) => k + 1), 'numbered from 1 with no gap');
  assert.deepEqual(w.issues.map((i) => i.week), [...w.issues.map((i) => i.week)].sort(), 'the numbers follow the dates');
  assert.equal(w.latest!.number, w.issues.length, 'the latest is the last');
  // Inline Markdown italicises a pair of underscores, inside an address too: write %5F there.
  for (const i of w.issues) for (const x of i.sources) assert.doesNotMatch(x.html, /href="[^"]*</, `Edition ${i.number}: a source address has markup in it: ${x.text}`);
  const one = w.issueByNumber.get(23)!;
  assert.deepEqual(one.formerly, [15, 7, 1, 3], 'it says which numbers it was published under before');
  assert.deepEqual(w.issueByNumber.get(21)!.formerly, [13, 5, 1], 'a renumbered news issue names its old numbers, newest first');
  assert.deepEqual(w.issueByNumber.get(17)!.formerly, [9, 1], 'a September issue was Edition 1, then Edition 9, before the May–June back issues came in');
  assert.deepEqual(w.issueByNumber.get(9)!.formerly, [1], 'a summer issue was Edition 1 before the May–June back issues came in');
  assert.deepEqual(w.issueByNumber.get(1)!.formerly, [], 'a May–June issue was never published under another number');
  assert.equal(editionLabel(one), 'November 2026 · Week 1 · Edition 23');
  assert.equal(editionLabel(w.issueByNumber.get(1)!), 'May 2026 · Week 2 · Edition 1');
  assert.equal(editionLabel(w.issueByNumber.get(9)!), 'July 2026 · Week 1 · Edition 9');
  assert.equal(editionLabel(w.issueByNumber.get(17)!), 'September 2026 · Week 1 · Edition 17');
  assert.equal(editionLabel(w.issueByNumber.get(26)!), 'November 2026 · Week 4 · Edition 26');
  assert.equal(editionLabel(w.issueByNumber.get(27)!), 'November 2026 · Week 5 · Edition 27');
  assert.equal(editionLabel(w.issueByNumber.get(29)!), 'December 2026 · Week 2 · Edition 29');
  assert.equal(editionLabel(w.issueByNumber.get(30)!), 'December 2026 · Week 3 · Edition 30');
  assert.equal(one.weather, null, 'no weather reading was taken for it, so none is shown');
  assert.equal(one.lead.slug, 'school-opens');
  assert.equal(one.front.length, 3);
  assert.equal(one.briefs.length, 3);
  assert.equal(one.fold.length, 3);
  assert.equal(one.notices.length, 0, 'no notice is printed until there is a real offer');
  assert.equal(one.week, '2026-11-02');
  // No course may take the Weekly's address.
  assert.ok(!getSchoolContent().courseBySlug.has('weekly'));
});

test('weekly content: each news issue has its lead, its short stories in order, one takeaway of five, a weather reading and the source for it', () => {
  const w = loadWeeklyContent('en');
  for (const issue of newsIssues(w)) {
    const want = wantOf(issue);
    assert.ok(issue.shorts.length > 0, `Edition ${issue.number} has short stories`);
    assert.equal(issue.week, want.week);
    assert.equal(issue.lead.slug, want.lead);
    assert.equal(issue.lead.byline, 'The Beuk Desk');
    assert.deepEqual(issue.shorts.map((s) => s.slug), want.shorts);
    for (const s of [issue.lead, ...issue.shorts]) {
      assert.ok(s.hasPage, `${s.slug} has a page`);
      assert.equal(s.blocks.filter((b) => b.kind === 'why').length, 1, `${s.slug} says why it matters, once`);
      assert.ok(s.blocks.some((b) => b.kind === 'p' && /<a href="https:\/\//.test(b.html)), `${s.slug} links its source`);
    }
    assert.deepEqual(issue.leaders.map((s) => s.slug), want.leader ? [want.leader] : [], 'its leader, when it carries one');
    assert.equal(issue.takeaways.length, 1);
    assert.equal(issue.takeaways[0].title, "If You're Shipping a Book This Month");
    assert.equal(issue.takeaways[0].blocks.length, want.tips ?? 5);
    assert.equal(issue.takeaways[0].deck, `${TIP_WORDS[want.tips ?? 5]} instructions from the composing room`, 'the deck counts what follows');
    assert.ok(!issue.takeaways[0].hasPage);
    assert.ok(issue.weather && issue.weather.icon?.startsWith('<svg '), 'the weather ear and its icon');
    assert.match(issue.weather!.reading, /\d+\u00a0°C$/);
    assert.match(issue.sourcesHead ?? '', /^Sources/);
    assert.ok(issue.sources.length >= 3);
    assert.ok(issue.sources.every((x) => /^<a href="https:\/\/[^"]+">[^<]+<\/a>$/.test(x.html)), 'every source is a link');
    assert.ok(issue.sources.some((x) => /weather/i.test(x.text)), 'the weather reading is cited');
    // Every outside page a story links is in the issue's sources; a link into the paper itself must lead to a story that is there.
    const listed = new Set(issue.sources.map((x) => /href="([^"]+)"/.exec(x.html)![1]));
    for (const s of issue.storyBySlug.values()) {
      for (const b of s.blocks) {
        if (b.kind === 'sub') continue;
        for (const m of b.html.matchAll(/href="([^"]+)"/g)) {
          const own = /^\/school\/weekly\/(\d+)\/([a-z0-9-]+)$/.exec(m[1]);
          if (own) assert.ok(w.issueByNumber.get(Number(own[1]))?.storyBySlug.get(own[2])?.hasPage, `${s.slug}: ${m[1]} is a story with a page`);
          else assert.ok(listed.has(m[1]), `${s.slug}: ${m[1]} is in the sources`);
        }
      }
    }
  }
  // Edition 25's Kobo story points back at Edition 24's Book Report story, the "deep dive" it names.
  const flags = w.issueByNumber.get(25)!.storyBySlug.get('three-more-flags')!;
  assert.ok(flags.blocks.some((b) => b.kind === 'p' && b.html.includes('<a href="/school/weekly/24/year-of-the-niche">last week\'s deep dive</a>')));
});

/* The leader (first printed in what is now Edition 26, 2026-11-23): the paper's own opinion, kept apart from the news. It says it is
   opinion in its kicker, links what it answers, stands once in an issue, and is not news: no "Why it matters". */
test('weekly content: a leader is opinion, labelled so, linked to what it answers, one to an issue', () => {
  const w = loadWeeklyContent('en');
  const six = w.issueByNumber.get(26)!;
  const leader = six.leaders[0];
  assert.equal(leader.place, 'leader');
  assert.match(leader.section, /opinion/i, 'the kicker says it is opinion');
  assert.ok(leader.hasPage, 'a leader has a page of its own');
  assert.equal(leader.blocks.filter((b) => b.kind === 'why').length, 0, 'opinion carries no "Why it matters"');
  assert.ok(!six.shorts.includes(leader), 'it is not counted among the news');
  assert.ok(leader.blocks.some((b) => b.kind === 'p' && b.html.includes('<em>We think she is right about the quiet')), 'the sentence set apart in the column stays set apart');

  const src = (front: string, body: string) => `---\ntitle: T\n${front}\nplace: leader\n---\n${body}\n`;
  const withLeaders = (...stories: ReturnType<typeof parseStory>[]): WeeklyContent => ({ ...w, issues: w.issues.map((i) => (i === six ? { ...six, leaders: stories } : i)) });
  const good = parseStory(src('section: The Leader · Opinion', 'We answer [a piece](https://example.org/a).'), '/x/good.md', 26);
  assert.deepEqual(checkWeeklyContent(withLeaders(good)), []);
  const unlabelled = parseStory(src('section: The Leader', 'We answer [a piece](https://example.org/a).'), '/x/unlabelled.md', 10);
  assert.deepEqual(checkWeeklyContent(withLeaders(unlabelled)), ['/x/unlabelled.md: a leader is opinion and its section must say so']);
  const unlinked = parseStory(src('section: The Leader · Opinion', 'We answer nobody in particular.'), '/x/unlinked.md', 10);
  assert.deepEqual(checkWeeklyContent(withLeaders(unlinked)), ['/x/unlinked.md: a leader links what it answers']);
  const dressed = parseStory(src('section: The Leader · Opinion', 'We answer [a piece](https://example.org/a).\n\n:: It matters.'), '/x/dressed.md', 10);
  assert.deepEqual(checkWeeklyContent(withLeaders(dressed)), ['/x/dressed.md: a leader is not news and carries no "Why it matters"']);
  assert.deepEqual(checkWeeklyContent(withLeaders(good, good)), ['issue 26: one leader to an issue']);
});

test('weekly content: a weather reading without a source is a problem; an icon is plain shapes or it is refused', () => {
  const w = loadWeeklyContent('en');
  const five = w.issueByNumber.get(25)!;
  const bare = { ...w, issues: w.issues.map((i) => (i === five ? { ...five, sources: [] } : i)) };
  assert.deepEqual(checkWeeklyContent(bare), ["issue 25: a weather reading needs its source in the issue's sources"]);
  assert.equal(inkSvg('<svg viewBox="0 0 4 4">\n  <g fill="none"><circle cx="2" cy="2" r="1"/></g>\n</svg>\n', 'i.svg'), '<svg viewBox="0 0 4 4"><g fill="none"><circle cx="2" cy="2" r="1"/></g></svg>');
  assert.throws(() => inkSvg('<svg><script>alert(1)</script></svg>', 'i.svg'), /cannot hold|no text/);
  assert.throws(() => inkSvg('<svg onload="x()"></svg>', 'i.svg'), /cannot carry/);
  assert.throws(() => inkSvg('<svg><circle fill="url(javascript:1)"/></svg>', 'i.svg'), /cannot carry/);
  assert.throws(() => inkSvg('<svg><a href="/x"><circle/></a></svg>', 'i.svg'), /cannot hold/);
  assert.throws(() => inkSvg('<svg></svg><p>x</p>', 'i.svg'), /one <svg>|cannot hold/);
  assert.throws(() => inkSvg('<svg>words</svg>', 'i.svg'), /no text/);
});

test('weekly content: a story without a title, with an unknown place or an unsafe picture name is refused', () => {
  const ok = '---\ntitle: T\nsection: S\nplace: front\nsummary: x\n---\nA paragraph.\n';
  assert.equal(parseStory(ok, '/x/a-story.md', 1).place, 'front');
  assert.throws(() => parseStory(ok.replace('title: T\n', ''), '/x/a.md', 1), /needs "title"/);
  assert.throws(() => parseStory(ok.replace('place: front', 'place: sidebar'), '/x/a.md', 1), /unknown place/);
  assert.throws(() => parseStory(ok.replace('summary: x', 'image: ../../etc/passwd'), '/x/a.md', 1), /plain .jpg/);
  const blocks = parseStory('---\ntitle: T\nsection: S\n---\nOne.\n\n## Sub\n\n> A pull quote.\n\nTwo.\n', '/x/b.md', 1).blocks.map((b) => b.kind);
  assert.deepEqual(blocks, ['p', 'sub', 'pull', 'p']);
  const why = parseStory('---\ntitle: T\nsection: S\nplace: short\n---\nOne, [sourced](https://example.org/a).\n\n:: It matters.\n', '/x/c.md', 1);
  assert.deepEqual(why.blocks.map((b) => b.kind), ['p', 'why']);
  assert.ok(why.hasPage, 'a short story has a page of its own');
  assert.ok(!parseStory('---\ntitle: T\nsection: S\nplace: takeaway\n---\nOne.\n', '/x/d.md', 1).hasPage);
});

test('weekly pages: front page, a story, a picture; briefs have no page; unknown issues and stories 404; no printed PDF link without the file', async () => {
  const w = loadWeeklyContent('en');
  const db = await createTestDb();
  const s = await startTestServer(db);
  try {
    // /school/weekly is the stand (V, 2026-11-21); every issue, Edition 26 among them, is at its own number.
    const front = await getPage(s.base, '/school/weekly/26');
    assert.equal(front.status, 200);
    assert.match(front.html, /<h1>Beuk Weekly<\/h1>/);
    assert.match(front.html, /class="banner" href="\/school\/weekly\/26\/vellum-blinks-twice">Vellum Blinks Twice<\/a>/);
    assert.match(front.html, /<span>November 2026 · Week 4 · Edition 26<\/span>/);
    assert.ok(!/Vol\. I · No\./.test(front.html), 'the dateline names the edition, not the volume and number');
    assert.match(front.html, /Week of 23 November 2026/);
    assert.match(front.html, /<section class="issues" id="issues" aria-labelledby="issues-h">\s*<h2 id="issues-h">All issues<\/h2>/);
    for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25]) assert.ok(front.html.includes(`<li><a href="/school/weekly/${n}"><span class="is-no">Edition ${n}</span>`), `the latest issue lists Edition ${n}`);
    // The leader stands whole after the news, in the same grid, marked as the leader; its own page opens.
    const shortsHtml = between(front.html, '<section class="shorts"', '</section>');
    assert.deepEqual([...shortsHtml.matchAll(/<article class="story short( leader)?">/g)].map((m) => Boolean(m[1])), [false, false, false, true], 'three news stories, then the leader');
    assert.match(shortsHtml, /<article class="story short leader">\s*<p class="kick">The Leader · Opinion<\/p>\s*<h3><a href="\/school\/weekly\/26\/the-scandals-will-end">The Scandals Will End\. The Scoring Won't\.<\/a><\/h3>/);
    const leaderPage = await getPage(s.base, '/school/weekly/26/the-scandals-will-end');
    assert.equal(leaderPage.status, 200);
    assert.match(leaderPage.html, /<p class="kick">The Leader · Opinion<\/p>/);
    assert.ok(!leaderPage.html.includes('Why it matters'), 'opinion is not dressed as news on its own page either');
    const three = await getPage(s.base, '/school/weekly/23');
    assert.equal(three.status, 200);
    assert.match(three.html, /class="banner" href="\/school\/weekly\/23\/school-opens">Beuk School Opens Its Doors<\/a>/);
    assert.match(three.html, /<span>November 2026 · Week 1 · Edition 23<\/span>/);
    assert.match(three.html, /Week of 2 November 2026/);
    assert.match(three.html, /<b>Shipping forecast<\/b>Fair\. Eleven shores open/, 'its own ears, as printed');
    assert.match(three.html, /<p class="mast-tag">And Complete Self-Publishing News<\/p>/);
    assert.match(three.html, /<h2 id="issues-h">All issues<\/h2>/, 'an older issue has the same shelf, later issues too');
    assert.match(front.html, /href="\/assets\/fonts\/fonts-weekly\.css"/);
    assert.match(front.html, /<a href="\/school\/weekly" aria-current="page">Beuk Weekly<\/a>/);
    assert.match(front.html, /<a class="nl" href="\/school" aria-current="page">School<\/a>/);
    assert.ok(!front.html.includes('printed PDF'), 'no PDF on disk → no link to one');
    assert.ok(!/fonts\.googleapis|fonts\.gstatic/.test(front.html));
    assert.equal((await getPage(s.base, '/school/weekly/1')).status, 200);
    assert.equal((await getPage(s.base, '/school/weekly/', 'manual')).status, 301);

    const story = await getPage(s.base, '/school/weekly/23/twenty-four-trims');
    assert.equal(story.status, 200);
    assert.match(story.html, /<h2>Twenty-Four Trims, Measured to the Hundredth<\/h2>/);
    assert.match(story.html, /src="\/school\/weekly\/23\/img\/trims\.jpg"/);
    assert.match(story.html, /class="pull"/);
    assert.match(story.html, /<span>November 2026 · Week 1 · Edition 23<\/span>/);

    const img = await fetch(`${s.base}/school/weekly/23/img/trims.jpg`);
    assert.equal(img.status, 200);
    assert.equal(img.headers.get('content-type'), 'image/jpeg');
    assert.equal((await fetch(`${s.base}/school/weekly/23/img/..%2Fissue.md`)).status, 404);
    assert.equal((await fetch(`${s.base}/school/weekly/23/img/issue.md`)).status, 404);
    assert.equal((await fetch(`${s.base}/school/weekly/25/img/weather.svg`)).status, 404, 'the icon is set into the page, not served as a file');

    assert.equal((await getPage(s.base, '/school/weekly/23/brief-your-words')).status, 404, 'a brief has no page of its own');
    assert.equal((await getPage(s.base, '/school/weekly/25/takeaway')).status, 404, 'a takeaway has no page of its own');
    assert.equal((await getPage(s.base, `/school/weekly/${w.latest!.number + 1}`)).status, 404, 'no issue after the latest');
    assert.equal((await getPage(s.base, '/school/weekly/1/nope')).status, 404);

    // The School issue was No. 1, then No. 3, then Edition 7, then Edition 15: its stories' old addresses lead to the new ones.
    for (const was of [1, 3, 7, 15]) {
      const old = await getPage(s.base, `/school/weekly/${was}/twenty-four-trims`, 'manual');
      assert.equal(old.status, 301);
      assert.equal(old.headers.get('location'), '/school/weekly/23/twenty-four-trims');
    }
    // So do the news issues' stories, now twenty editions on from their first numbers (four for the September issues,
    // eight for the summer, eight for May and June), and from every number in between.
    for (const [was, story, now] of [[1, 'kindle-plus', 21], [13, 'kindle-plus', 21], [4, 'year-of-the-niche', 24], [16, 'year-of-the-niche', 24], [6, 'vellum-blinks-twice', 26], [18, 'vellum-blinks-twice', 26], [1, 'who-is-claiming-your-3000', 17], [9, 'who-is-claiming-your-3000', 17], [1, 'the-flood-measured', 9]] as const) {
      const old = await getPage(s.base, `/school/weekly/${was}/${story}`, 'manual');
      assert.equal(old.status, 301, `/school/weekly/${was}/${story}`);
      assert.equal(old.headers.get('location'), `/school/weekly/${now}/${story}`);
    }
    assert.equal((await getPage(s.base, '/school/weekly/17/who-is-claiming-your-3000', 'manual')).status, 200, 'the edition now at a number keeps its own stories there');
    assert.equal((await getPage(s.base, '/school/weekly/1/the-publishers-sue-meta-and-name-zuckerberg', 'manual')).status, 200, 'and so does a May–June issue at a number another issue left');
    assert.equal((await getPage(s.base, '/school/weekly/1/brief-your-words', 'manual')).status, 404, 'nothing leads to a page that never was');
    assert.equal((await getPage(s.base, '/school/weekly/2/twenty-four-trims', 'manual')).status, 404);

    // A news issue: the Beuk lockup and the weather in the ears, every story whole, the takeaway, the sources, the imprint.
    for (const issue of newsIssues(w)) {
      const n = issue.number;
      const want = wantOf(issue);
      const page = await getPage(s.base, `/school/weekly/${n}`);
      assert.equal(page.status, 200);
      assert.ok(page.html.includes(`<span>${editionLabel(issue)}</span>`), `Edition ${n}'s dateline`);
      assert.match(page.html, /<div class="ear logo-ear"><svg class="mark"[^>]*>.*?<\/svg><span class="word">beuk<\/span><span class="sub">beuk\.studio<\/span><\/div>/);
      assert.match(page.html, /<div class="ear wx"><b>The Weather Elsewhere<\/b><svg viewBox="-?\d+ -?\d+ 64 38"/);
      assert.match(page.html, /<p class="mast-tag">The indie publisher's broadsheet<\/p>/);
      assert.ok(page.html.includes(`class="banner" href="/school/weekly/${n}/${want.lead}"`));
      for (const slug of want.shorts) assert.ok(page.html.includes(`<h3><a href="/school/weekly/${n}/${slug}">`), `Edition ${n} prints ${slug}`);
      assert.equal(page.html.split('<div class="why"><b>Why it matters</b>').length - 1, want.shorts.length, 'each short story says why it matters on the front page');
      assert.match(page.html, /<section class="takeaway"[^>]*>\s*<h3>If You're Shipping a Book This Month<\/h3>\s*<p class="sub">\w+ instructions from the composing room<\/p>\s*<ol>(<li><span>.*?<\/span><\/li>)+<\/ol>/);
      assert.equal(between(page.html, '<section class="takeaway"', '</section>').split('<li>').length - 1, want.tips ?? 5);
      assert.match(page.html, /<section class="sources" aria-label="Sources"><h4>Sources — fetched in full/);
      // Nothing on the paper is marked a draft. The news may report on a draft (a W3C Candidate Recommendation Draft,
      // a draft law): the stories, the takeaway and the titles of the sources cited are set aside, and the paper's own
      // furniture is checked.
      const furniture = page.html
        .slice(page.html.indexOf('<div class="paper">'))
        .replace(/<article[\s\S]*?<\/article>/g, '')
        .replace(/<section class="(takeaway|sources)"[\s\S]*?<\/section>/g, '');
      assert.ok(!/\bdraft\b/i.test(furniture), 'nothing on the paper is marked a draft');
      for (const slug of [want.lead, ...want.shorts]) {
        const art = await getPage(s.base, `/school/weekly/${n}/${slug}`);
        assert.equal(art.status, 200, `/school/weekly/${n}/${slug}`);
        assert.match(art.html, /<div class="why"><b>Why it matters<\/b>/);
        assert.match(art.html, /<a href="https:\/\//);
      }
    }
    // Every issue, the School one too, closes on the same imprint.
    for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) {
      const html = (await getPage(s.base, `/school/weekly/${n}`)).html;
      assert.match(html, /<footer class="imprint">\s*<span>Printed and published by Beuk<\/span>\s*<span>Free every week<\/span>\s*<span>Printed on recycled electrons<\/span>\s*<\/footer>/);
    }

    // Courses shows courses only (V, 2026-11-21): the Weekly is its own tab, and nothing of it stands on the School home.
    const school = await getPage(s.base, '/school');
    assert.match(school.html, /<a href="\/school" aria-current="page">Courses<\/a>/);
    assert.match(school.html, /<a href="\/school\/weekly">Beuk Weekly<\/a>/, 'the tab is the way to the paper');
    const schoolMain = school.html.slice(school.html.indexOf('<main'), school.html.indexOf('</main>'));
    assert.ok(!schoolMain.includes('/school/weekly'), 'no Weekly band, stand or link among the courses');
    assert.ok(!/weekly-band|weekly-stand|fonts-weekly/.test(school.html), 'and none of its styles or faces are loaded there');

    // A printed edition on the server turns the link on.
    const dir = path.join(s.config.schoolMediaDir, 'weekly', 'en');
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'issue-005.pdf'), '%PDF-1.7');
    assert.match((await getPage(s.base, '/school/weekly/5')).html, /href="\/school\/media\/weekly\/en\/issue-005\.pdf">This issue as a printed PDF/);
    assert.ok(!(await getPage(s.base, '/school/weekly/7')).html.includes('printed PDF'), 'one issue\'s PDF is not another\'s');

    const xml = await (await fetch(`${s.base}/sitemap.xml`)).text();
    assert.match(xml, /\/school\/weekly<\/loc>/);
    assert.match(xml, /\/school\/weekly\/23\/inside-the-ramp<\/loc>/);
    assert.match(xml, /\/school\/weekly\/25\/epub-34-at-the-door<\/loc>/);
    assert.match(xml, /\/school\/weekly\/17\/who-is-claiming-your-3000<\/loc>/);
    assert.match(xml, /\/school\/weekly\/9\/the-flood-measured<\/loc>/);
    assert.match(xml, /\/school\/weekly\/1\/the-publishers-sue-meta-and-name-zuckerberg<\/loc>/);
    assert.match(xml, /\/school\/weekly\/26\/the-scandals-will-end<\/loc>/, 'a leader has a page, so it is in the sitemap');
    assert.ok(!xml.includes('/takeaway<'), 'a takeaway has no page, so no sitemap entry');
    assert.ok(!xml.includes('brief-'), 'briefs have no page, so no sitemap entry');
  } finally {
    await s.close();
  }
});

/* Findability (V, 2026-11-21: "I don't see all the weeklies"): every issue is one click from every other. */

test('weekly navigation: every issue page has the issue bar under the dateline and the whole shelf, its own issue marked, prev/next exactly when they exist', async () => {
  const w = loadWeeklyContent('en');
  const total = w.issues.length;
  const newest = w.latest!.number;
  const db = await createTestDb();
  const s = await startTestServer(db);
  try {
    for (const path of w.issues.map((i) => `/school/weekly/${i.number}`)) {
      const html = (await getPage(s.base, path)).html;
      const n = Number(path.split('/').pop());
      // The bar sits right after the dateline, before the banner.
      assert.match(html, /<\/div>\s*<nav class="issue-bar" aria-label="Beuk Weekly issues">/, `${path}: the bar follows the dateline`);
      assert.ok(html.indexOf('class="issue-bar"') < html.indexOf('class="banner"'), `${path}: the bar is above the banner`);
      const bar = between(html, '<nav class="issue-bar"', '</nav>');
      assert.ok(bar.includes(`<span class="ib-pos"><a href="/school/weekly/${n}" aria-current="page">Edition ${n}</a> of ${total}</span>`), `${path}: Edition ${n} of ${total}, current`);
      assert.ok(bar.includes('<a class="ib-all" href="/school/weekly">All issues</a>'), `${path}: "All issues" is the stand`);
      assert.equal(bar.includes('rel="prev"'), n > 1, `${path}: a previous link exactly when there is an earlier issue`);
      if (n > 1) assert.ok(bar.includes(`<a class="ib-prev" href="/school/weekly/${n - 1}" rel="prev">‹ Edition ${n - 1}</a>`));
      assert.equal(bar.includes('rel="next"'), n < newest, `${path}: a next link exactly when there is a later issue`);
      if (n < newest - 1) assert.ok(bar.includes(`<a class="ib-next" href="/school/weekly/${n + 1}" rel="next">Edition ${n + 1} ›</a>`));
      // A back issue names the newest; on the one just before it, that link is also "next", said once.
      assert.equal(bar.includes('Newest issue'), n !== newest, `${path}: "Newest issue" on a back issue only`);
      if (n !== newest) assert.ok(bar.includes(`<a class="ib-new" href="/school/weekly/${newest}"${n === newest - 1 ? ' rel="next"' : ''}>Newest issue: Edition ${newest} ›</a>`));
      assert.equal(bar.split('href=').length - 1, [n > 1, true, true, n < newest - 1, n !== newest].filter(Boolean).length, `${path}: nothing else in the bar`);

      // The shelf: every issue, the current one too, newest first, with week and headline from the files.
      const shelf = between(html, '<section class="issues" id="issues"', '</section>');
      const listed = [...shelf.matchAll(/<li(?: class="current")?><a href="\/school\/weekly\/(\d+)"( aria-current="page")?><span class="is-no">Edition (\d+)<\/span><span class="is-week">([^<]+)<\/span><span class="is-head">([^<]+)<\/span><\/a><\/li>/g)];
      assert.deepEqual(listed.map((m) => Number(m[1])), w.issues.map((i) => i.number).reverse(), `${path}: every issue, newest first`);
      for (const m of listed) {
        const i = w.issueByNumber.get(Number(m[1]))!;
        assert.equal(Number(m[3]), i.number);
        assert.equal(m[4], weekLabel(i.week));
        assert.equal(m[5], escapeHtml(i.banner), `Edition ${i.number}'s headline is its banner`);
        assert.equal(Boolean(m[2]), i.number === n, `${path}: only Edition ${n} is current`);
      }
      assert.equal(shelf.split('aria-current="page"').length - 1, 1);
      assert.equal(shelf.split('class="current"').length - 1, 1);
    }
  } finally {
    await s.close();
  }
});

test('weekly navigation degrades: one issue has no bar and no shelf and stands alone on the stand; seven issues fill the shelf and the stand', async () => {
  const { testConfig } = await import('./helpers.js');
  const config = testConfig();
  const w = loadWeeklyContent('en');
  const shelfOf = (issues: Issue[]): WeeklyContent => ({ issues, issueByNumber: new Map(issues.map((i) => [i.number, i])), latest: issues[issues.length - 1], stamp: '' });

  const solo = shelfOf([w.issueByNumber.get(1)!]);
  const page = renderIssue(config, solo, solo.latest!);
  assert.match(page, /<span>May 2026 · Week 2 · Edition 1<\/span>/, 'the dateline still gives the edition');
  assert.ok(!page.includes('issue-bar'), 'a single issue has nowhere to go: no bar');
  assert.ok(!page.includes('id="issues"'), 'and no shelf of one');
  const soloStand = renderStand(config, solo);
  assert.equal(soloStand.split('<li class="tile').length - 1, 1, 'one issue, one tile');
  assert.match(soloStand, /<li class="tile latest">\s*<a href="\/school\/weekly\/1">/, 'and it is the large one');
  assert.match(soloStand, /<span>One issue on the stand<\/span>/);

  // Seven issues: the first six real ones and one more, a renumbered copy.
  assert.ok(w.issues.length >= 6, 'this test takes six issues from the shelf');
  const seven = shelfOf([...w.issues.slice(0, 6), { ...w.issueByNumber.get(5)!, number: 7 }]);
  const four = renderIssue(config, seven, seven.issueByNumber.get(4)!);
  const bar = between(four, '<nav class="issue-bar"', '</nav>');
  assert.ok(bar.includes('href="/school/weekly/3" rel="prev">‹ Edition 3<'));
  assert.ok(bar.includes('Edition 4</a> of 7'));
  assert.ok(bar.includes('href="/school/weekly/5" rel="next">Edition 5 ›<'));
  assert.ok(bar.includes('<a class="ib-new" href="/school/weekly/7">Newest issue: Edition 7 ›</a>'));
  assert.equal(between(four, '<section class="issues"', '</section>').split('<li').length - 1, 7, 'the shelf at the foot lists all seven');
  const stand = between(renderStand(config, seven), '<ol class="stand"', '</ol>');
  assert.deepEqual([...stand.matchAll(/<li class="tile(?: latest)?">\s*<a href="\/school\/weekly\/(\d+)">/g)].map((m) => Number(m[1])), [7, 6, 5, 4, 3, 2, 1], 'every issue has a tile, newest first: none is left for another page');
  assert.match(renderStand(config, seven), /<span>Seven issues on the stand<\/span>/);
});

/* The stand (V, 2026-11-21): "Have all the weeklies on weekly page … displayed in a tile. The latest edition should be
   in a bigger tile in the center, rest of the editions in small, when each clicks open into full article." */
test('the stand: /school/weekly shows every issue as a tile, the newest first and large, each tile one link to its issue, all of it from the issue files', async () => {
  const w = loadWeeklyContent('en');
  const newest = w.latest!;
  const db = await createTestDb();
  const s = await startTestServer(db);
  try {
    const page = await getPage(s.base, '/school/weekly');
    assert.equal(page.status, 200);
    assert.equal(page.html.split('<h1>').length - 1, 1);
    assert.match(page.html, /<h1>Beuk Weekly<\/h1>/);
    assert.match(page.html, /<a href="\/school\/weekly" aria-current="page">Beuk Weekly<\/a>/, 'the Beuk Weekly tab is current');
    assert.ok(page.html.includes(`<span>${inWords(w.issues.length)} issues on the stand</span>`), 'the stand counts its issues, in words');
    assert.ok(!page.html.includes('class="banner"') && !page.html.includes('issue-bar'), 'it is the stand, not an issue');

    const stand = between(page.html, '<ol class="stand"', '</ol>');
    // A Beuk Monthly tile (class "mtile") stands among them after its month's last weekly; it is not an issue's tile.
    const tiles = stand.split('<li class="tile').slice(1).map((t) => t.split('<li class="mtile')[0]);
    assert.equal(tiles.length, w.issues.length, 'a tile for every issue');
    const order = tiles.map((t) => Number(/<a href="\/school\/weekly\/(\d+)">/.exec(t)![1]));
    assert.deepEqual(order, w.issues.map((i) => i.number).reverse(), 'newest first');
    assert.deepEqual(tiles.map((t) => t.startsWith(' latest">')), order.map((n) => n === newest.number), 'only the newest is the large tile, and it comes first');
    for (const t of tiles) {
      const n = Number(/<a href="\/school\/weekly\/(\d+)">/.exec(t)![1]);
      const i = w.issueByNumber.get(n)!;
      assert.equal(t.split('<a ').length - 1, 1, `Edition ${n}: the tile is one link`);
      assert.equal(t.split('</a>').length - 1, 1);
      assert.ok(t.includes(`<span>Edition ${n}${n === newest.number ? ' · Latest issue' : ''}</span><span>${weekLabel(i.week)}</span>`), `Edition ${n}: its number and week`);
      assert.ok(t.includes(`<h2 class="t-banner">${escapeHtml(i.banner)}</h2>`), `Edition ${n}: its banner headline`);
      assert.ok(t.includes(`<p class="t-deck">${escapeHtml(i.bannerDeck)}</p>`), `Edition ${n}: its deck`);
      const opening = i.lead.blocks.find((b) => b.kind === 'p');
      if (opening && opening.kind === 'p') assert.ok(t.includes(`<p class="t-lead">${escapeHtml(opening.text)}</p>`), `Edition ${n}: the lead's opening`);
      assert.equal(t.includes('class="t-inside"'), n === newest.number, `Edition ${n}: the other headlines only on the large tile`);
      assert.equal(t.includes(`<span class="t-open">Read Edition ${n}</span>`), n === newest.number);
    }
    const inside = [...newest.front, ...newest.shorts, ...newest.fold, ...newest.leaders].slice(0, TILE_INSIDE);
    assert.ok(inside.length > 0, 'the newest issue has other stories to name');
    assert.ok(tiles[0].includes(`<ul>${inside.map((x) => `<li>${escapeHtml(x.title)}</li>`).join('')}</ul>`), 'their titles, in the issue\'s own order');
    // every tile's issue opens
    for (const n of order) assert.equal((await getPage(s.base, `/school/weekly/${n}`)).status, 200);
  } finally {
    await s.close();
  }
});

test('weekly.css only uses the weights fonts-weekly.css ships (no faked bold)', () => {
  const css = readFileSync(path.join(root, 'client', 'site', 'weekly.css'), 'utf8');
  // Oswald ships 500–600, Playfair Display italic 500; nothing asks Oswald for 700 or Playfair italic for 700.
  for (const m of css.matchAll(/font:\s*(italic\s+)?(\d{3})\s+[^;]*var\(--(gothic|deckf)\)/g)) {
    const w = Number(m[2]);
    if (m[3] === 'gothic') assert.ok(w >= 500 && w <= 600, `Oswald at ${w}`);
    if (m[3] === 'deckf' && m[1]) assert.equal(w, 500, `Playfair italic at ${w}`);
  }
});

test('Housekeeping self-check: Beuk Weekly content parses clean', async () => {
  const { SELF_CHECK_CASES, buildCheckContext } = await import('../src/housekeeping/registry.js');
  const { testConfig } = await import('./helpers.js');
  const ctx = buildCheckContext(await createTestDb(), testConfig());
  const detail = await SELF_CHECK_CASES.find((c) => c.id === 'weekly.content.parses-clean')!.run!(ctx);
  const w = loadWeeklyContent('en');
  const newest = w.issues[w.issues.length - 1];
  assert.ok(detail.includes(`${w.issues.length} issue(s); latest Edition ${newest.number}, ${newest.week}: ${newest.banner}`), detail);
});
