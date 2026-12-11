import assert from 'node:assert/strict';
import { test } from 'node:test';
import { studioEpub } from '../src/book/epub/build.js';
import { epubState } from '../src/book/epub/state.js';
import { readBook } from '../src/book/read.js';
import { readZip } from '../src/housekeeping/packages.js';

/* BEUK:tracking, review fix pass (2026-12-11) — the server's EPUB (the studio's closure, src/book/epub/closure.ts) sets
   letter spacing on chosen words as the page does. C1: the spans the editor writes either side of a line break, and an
   older span holding one, are set, their rules in the stylesheet, the syntax nowhere. I1: a run of backslashes before
   a span: each two are one the writer typed, an odd one over is the escape. M2: a span in a log is literal and
   switches no rule on. Every text here is made up. */

const BS = '\\';
const book = (content: string) => ({
  meta: { title: 'The Salt Road', author: 'A. Writer', language: 'en', bookId: 'urn:uuid:00000000-0000-4000-8000-000000007a01' },
  sections: [{ id: 's1', type: 'chapter', kind: 'body', title: 'One', content }],
  images: [],
  cover: null,
});
async function epub(content: string): Promise<{ xhtml: string; css: string }> {
  const read = readBook(book(content));
  assert.equal(read.status, 'ok');
  const out = await studioEpub().build(epubState(read.book, read.book.exportPlatform), { lang: 'en' });
  const entries = readZip(out.bytes);
  const of = (re: RegExp) => entries.filter((e) => re.test(e.name)).map((e) => e.data.toString('utf8')).join('\n');
  return { xhtml: of(/\.xhtml$/), css: of(/\.css$/) };
}

test('C1: a span per line, and an older span holding a line break: set, with the rules, never the syntax', async () => {
  for (const t of ['A {trk:wide|one}' + BS + '\n{trk:wide| two} b.', 'A {trk:wide|one}\n{trk:wide| two} b.', 'A {trk:wide|one' + BS + '\ntwo} b.', 'A {trk:wide|one\ntwo} b.']) {
    const { xhtml, css } = await epub(t);
    assert.match(xhtml, /<span class="trk trk-wide">one/, t);
    assert.equal(xhtml.includes('{trk'), false, t);
    assert.match(css, /\.trk-wide \{ letter-spacing: 0\.12em; \}/, t);
  }
});

test('I1: two backslashes are one typed and the span; three are one typed and the characters, and no rule', async () => {
  let r = await epub('a ' + BS + BS + '{trk:wide|b} c');
  assert.ok(r.xhtml.includes(' ' + BS + '<span class="trk trk-wide">b</span> c')); // (the drop cap takes the "a")
  assert.match(r.css, /\.trk-wide/);
  r = await epub('a ' + BS + BS + BS + '{trk:wide|b} c');
  assert.ok(r.xhtml.includes(' ' + BS + '{trk:wide|b} c'));
  assert.equal(r.xhtml.includes('class="trk'), false);
  assert.equal(r.css.includes('.trk-'), false);
});

test('M2: a span in a log is the characters typed, and the book\'s stylesheet holds no spacing rule', async () => {
  const { xhtml, css } = await epub('Plain words.\n\n::: log\n{trk:wide|kept}\n:::');
  assert.ok(xhtml.includes('{trk:wide|kept}'));
  assert.equal(css.includes('.trk-'), false);
});
