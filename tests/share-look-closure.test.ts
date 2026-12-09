import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { epubState } from '../src/book/epub/state.js';
import { LOOK_ROOTS, LookBuildError, extractLookSource, reachableDeclarations, studioLook, type RawLook } from '../src/book/look/closure.js';
import { readBook } from '../src/book/read.js';
import { checkLookCss } from '../src/shares/lookCss.js';

/* BEUK:booklook — the book's look for a beta-reader share, built on the
   server by the studio's OWN sectionHtml / buildBookCss, lifted out of
   client/index.html and run in a fenced worker (src/book/look/closure.ts).
   The books: the bundled sample, and one for each case the look must
   carry. Each is entered as the EPUB build enters it (readBook, then
   epubState). */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLIENT = path.join(ROOT, 'client');
const html = readFileSync(path.join(CLIENT, 'index.html'), 'utf8');
const FIX = path.join(ROOT, 'tests', 'fixtures');

/** Which fixture covers which case. */
const BOOKS: { rel: string; covers: string }[] = [
  { rel: 'books/real/lantern-coast-book-one.json', covers: 'the sample book (notes, pictures, plates)' },
  { rel: 'books/real/reads-you.json', covers: 'containers, notes, redactions' },
  { rel: 'books/real/salt-road-standalone.json', covers: 'pictures, plates, containers, notes' },
  { rel: 'share-look/poem.json', covers: 'poem chapters, centred and left' },
  { rel: 'epub-parity/books/uploaded-font.json', covers: 'an uploaded font, a display face' },
  { rel: 'epub-parity/books/rtl-arabic.json', covers: 'a right-to-left book' },
];

const stateOf = (rel: string): Record<string, unknown> => {
  const read = readBook((JSON.parse(readFileSync(path.join(FIX, rel), 'utf8')) as { book: unknown }).book);
  assert.equal(read.status, 'ok', `${rel}: readBook status`);
  return epubState(read.book, 'generic');
};
const langOf = (state: Record<string, unknown>) => String((state.meta as { language?: unknown }).language || 'en');

const built = new Map<string, Promise<RawLook>>();
const lookOf = (rel: string): Promise<RawLook> => {
  let p = built.get(rel);
  if (!p) {
    const state = stateOf(rel);
    p = studioLook(CLIENT).build(state, { lang: langOf(state), withStandalone: true });
    built.set(rel, p);
  }
  return p;
};

test('the look: the closure lifts every root, and a studio rename fails loudly', () => {
  const names = reachableDeclarations(html);
  for (const r of LOOK_ROOTS) assert.ok(names.includes(r), `reached ${r}`);
  const src = extractLookSource(html);
  for (const r of LOOK_ROOTS) assert.ok(src.names.includes(r), `lifted ${r}`);
  const renamed = html.replace('function inBook(', 'function inBookRenamed(');
  assert.notEqual(renamed, html, 'the fixture rename applied');
  assert.throws(() => extractLookSource(renamed, names), /no longer declares: inBook\b/);
});

test('the look is the standalone page, section by section', async () => {
  for (const { rel } of BOOKS) {
    const raw = await lookOf(rel);
    assert.ok(raw.sections.length > 0, `${rel}: some sections`);
    assert.equal(typeof raw.standalone, 'string', `${rel}: the standalone page came back`);
    /* BEUK:toclinks (2026-12-09): the standalone page links its Contents entries to its sections (id="sec-…" on a
       section, <a class="toc-link" href="#sec-…"> around an entry's label); a share's look sets them as text, as before
       (shares were not among the outputs V asked for). Compared with exactly those taken out, as
       studio/test/toc-links-strip.ts does. */
    const unlinked = raw.standalone!
      .replace(/(<section class="book-section") id="sec-[A-Za-z0-9_-]+"/g, '$1')
      .replace(/<a class="toc-link" href="#sec-[A-Za-z0-9_-]+">(<span class="toc-label">[^<]*<\/span>)<\/a>/g, '$1');
    const m = /<body>\n([\s\S]*)\n<\/body>\n<\/html>$/.exec(unlinked);
    assert.ok(m, `${rel}: the standalone page has a body`);
    const body = raw.sections.map((s) => '<section class="book-section">\n' + s.html + '\n</section>').join('\n');
    assert.equal(m[1], body, `${rel}: body equals the look's sections`);
    for (const s of raw.sections) {
      for (const k of ['id', 'type', 'kind', 'title', 'html'] as const) assert.equal(typeof s[k], 'string', `${rel}: section ${k}`);
    }
  }
});

test("the book's stylesheet passes the check", async () => {
  const refused: string[] = [];
  for (const { rel } of BOOKS) {
    const raw = await lookOf(rel);
    assert.ok(raw.css.includes('.rd-booklook '), `${rel}: the stylesheet is scoped`);
    const r = checkLookCss(raw.css, '.rd-booklook');
    if (!r.ok) refused.push(`${rel}: ${r.why}`);
  }
  assert.deepEqual(refused, []);
});

test('an uploaded font is described, never embedded', async () => {
  const raw = await lookOf('epub-parity/books/uploaded-font.json');
  // id, family, ext and weight only: the bytes stay out of the worker's answer (the job takes them from the doc it read)
  assert.deepEqual(raw.uploadedFonts, [{ id: 'f-upload-1', family: 'Writer Hand', ext: 'ttf', weight: 'normal' }]);
  assert.ok(!/data:font/i.test(raw.css), 'no data:font in the stylesheet');
  assert.ok(!/@font-face/i.test(raw.css), 'no @font-face in the stylesheet');
  const plain = await lookOf('books/real/reads-you.json');
  assert.deepEqual(plain.uploadedFonts, []);
});

test("the look carries the book's direction, from the engine", async () => {
  assert.equal((await lookOf('epub-parity/books/rtl-arabic.json')).dir, 'rtl');
  assert.equal((await lookOf('books/real/lantern-coast-book-one.json')).dir, 'ltr');
  for (const { rel } of BOOKS) {
    const raw = await lookOf(rel);
    // the same answer the standalone page's <html dir> gives
    assert.equal(raw.dir, /^<html [^>]* dir="rtl">$/m.test(raw.standalone!) ? 'rtl' : 'ltr', rel);
  }
});

test('a build that runs too long stops', async () => {
  const state = stateOf('books/real/reads-you.json');
  await assert.rejects(
    studioLook(CLIENT).build(state, { lang: 'en', timeoutMs: 1 }),
    (e: unknown) => e instanceof LookBuildError && e.reason === 'timeout',
  );
});
