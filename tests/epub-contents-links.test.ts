import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadEpubClosure } from '../src/book/epub/closure.js';
import { epubState } from '../src/book/epub/state.js';
import { readBook } from '../src/book/read.js';

/* BEUK:toclinks — the EPUB's Contents page links its entries (2026-11-30).
   Kindle Publishing Guidelines 5.1: "The entries in the TOC must be HTML
   links so that users can click to go to a specific location." The
   Contents page (OEBPS/Text/toc.xhtml) wrote each entry as plain text, so
   every book with a Contents page failed that rule in every preset. Each
   entry is now an <a href> to the file of the section it names: the same
   file the EPUB navigation (nav.xhtml) points to, from the same export
   plan, and every target is a spine item. The writer's words are as they
   were: the same labels, in the same order, under the same heading. */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLIENT = path.join(ROOT, 'client');
const html = readFileSync(path.join(CLIENT, 'index.html'), 'utf8');
/* every preset in PLATFORM_PRESETS (client/index.html), read from the page so a new one is covered */
const PRESETS = [...(html.match(/const PLATFORM_PRESETS = \[([\s\S]*?)\n\s*\];/)?.[1] ?? '').matchAll(/^\s*\{ id: "([a-z]+)"/gm)].map((m) => m[1]!);

const sec = (id: string, kind: string, type: string, title: string, extra: Record<string, unknown> = {}) => ({ id, kind, type, title, content: '', ...extra });
const BOOK = {
  meta: { title: 'The Salt Ledger', author: 'A. Writer', language: 'en', bookId: 'urn:uuid:00000000-0000-4000-8000-000000000981' },
  sections: [
    sec('tp', 'front', 'titlepage', 'Title Page'),
    sec('cr', 'front', 'copyright', 'Copyright'),
    sec('toc', 'front', 'toc', 'Contents', { tocHeading: 'What Lies Within' }),
    sec('ded', 'front', 'dedication', 'Dedication', { content: 'For the keepers of the pans.' }),
    sec('ch0', 'body', 'chapter', 'Before the Tide', { number: '1', content: 'The quay was quiet.' }),
    sec('p1', 'body', 'part', 'Salt & Water', { number: 'One' }),
    sec('ch1', 'body', 'chapter', 'The Muster', { number: '2', content: 'They counted the pans.' }),
    sec('ch2', 'body', 'chapter', 'The "Ledger" <kept>', { number: '3', content: 'Nobody spoke of it.' }),
    sec('p2', 'body', 'part', 'The Low Sun', { number: 'Two' }),
    sec('ch3', 'body', 'chapter', 'Ebb', { number: '4', content: 'The tide kept its count.' }),
    sec('ack', 'back', 'acknowledgments', 'Acknowledgements', { content: 'Thanks to the quay.' }),
  ],
  images: [], cover: null,
};
type F = { path: string; content: string; binary?: boolean };
async function files(preset: string): Promise<F[]> {
  const read = readBook(BOOK);
  assert.equal(read.status, 'ok');
  return (await loadEpubClosure(html, CLIENT).files(epubState(read.book, preset), { lang: 'en' })).files as F[];
}
const text = (fs: F[], p: string) => String(fs.find((f) => f.path === p)?.content ?? '');
const resolve = (from: string, href: string) => path.posix.normalize(path.posix.join(path.posix.dirname(from), href));
/** the package's spine, as OEBPS paths */
function spinePaths(fs: F[]): Set<string> {
  const opf = text(fs, 'OEBPS/package.opf');
  const byId = new Map([...opf.matchAll(/<item\b[^>]*\bid="([^"]+)"[^>]*\bhref="([^"]+)"/g)].map((m) => [m[1]!, resolve('OEBPS/package.opf', m[2]!)]));
  return new Set([...opf.matchAll(/<itemref\b[^>]*\bidref="([^"]+)"/g)].map((m) => byId.get(m[1]!)!).filter(Boolean));
}
/** the nav document's toc entries: [target, label], in order (the landmarks nav is not read) */
function navEntries(fs: F[]): [string, string][] {
  const toc = (text(fs, 'OEBPS/nav.xhtml').match(/<nav epub:type="toc"[\s\S]*?<\/nav>/) ?? [''])[0];
  return [...toc.matchAll(/<a(?: class="toc-link")? href="([^"]+)">([^<]*)<\/a>/g)].map((m) => [resolve('OEBPS/nav.xhtml', m[1]!), m[2]!]);
}
/** the Contents page's list items, raw */
const contentsItems = (page: string) => [...((page.match(/<ol class="toc-list">([\s\S]*?)<\/ol>/) ?? ['', ''])[1]!).matchAll(/<li\b[^>]*>[\s\S]*?<\/li>/g)].map((m) => m[0]);
const ITEM = /^<li(?: class="(toc-part|toc-child)")?><a class="toc-link" href="([^"]+)"><span class="toc-label">([^<]*)<\/span><\/a><span class="toc-dots"><\/span><\/li>$/;

test('the presets are read from the page', () => {
  assert.ok(PRESETS.length >= 10 && PRESETS.includes('generic') && PRESETS.includes('kdp'), 'presets: ' + PRESETS.join(','));
});

for (const preset of PRESETS) {
  test(`${preset}: every Contents entry is a link to the file the EPUB navigation names for it, and every target is in the spine`, async () => {
    const fs = await files(preset);
    const page = text(fs, 'OEBPS/Text/toc.xhtml');
    assert.ok(page, 'the book has a Contents page');
    const items = contentsItems(page);
    const nav = navEntries(fs);
    assert.ok(nav.length >= 9, 'nav entries: ' + nav.length);
    assert.equal(items.length, nav.length, 'one Contents entry per navigation entry');
    const spine = spinePaths(fs);
    items.forEach((li, i) => {
      const m = li.match(ITEM);
      assert.ok(m, `entry ${i + 1} is not a linked entry: ${li}`);
      const target = resolve('OEBPS/Text/toc.xhtml', m![2]!);
      assert.equal(target, nav[i]![0], `entry ${i + 1} links where the navigation does`);
      assert.ok(spine.has(target), `entry ${i + 1} target ${target} is a spine item`);
      assert.ok(fs.some((f) => f.path === target), `entry ${i + 1} target ${target} is in the package`);
      assert.equal(m![3], nav[i]![1], `entry ${i + 1} shows the navigation's label`);
    });
    /* the writer's words: the heading, and each label as the studio names the section, in book order */
    assert.ok(page.includes('<h1 class="toc-title">What Lies Within</h1>'), 'the writer\'s Contents heading');
    assert.deepEqual(items.map((li) => li.match(ITEM)?.[3]), [
      'Title Page', 'Copyright', 'Dedication', 'Chapter 1 · Before the Tide', 'Part One · Salt &amp; Water', 'Chapter 2 · The Muster',
      'Chapter 3 · The &quot;Ledger&quot; &lt;kept&gt;', 'Part Two · The Low Sun', 'Chapter 4 · Ebb', 'Acknowledgements',
    ]);
    /* a Part and the chapters under it both link, the nesting as before */
    assert.deepEqual(items.map((li) => li.match(ITEM)?.[1] ?? ''), ['', '', '', '', 'toc-part', 'toc-child', 'toc-child', 'toc-part', 'toc-child', '']);
    /* the look: the link takes the text's colour and no underline */
    assert.match(text(fs, 'OEBPS/Styles/blitz.css'), /(^|\n)\.toc-link \{ color: inherit; text-decoration: none; \}/);
  });
}
