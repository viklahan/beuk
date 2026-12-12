import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { studioEpub } from '../src/book/epub/build.js';
import { epubState } from '../src/book/epub/state.js';
import { studioLook } from '../src/book/look/closure.js';
import { readBook } from '../src/book/read.js';
import { readZip } from '../src/housekeeping/packages.js';
import { renderSnapshot } from '../src/shares/render.js';

/* V's ruling (2026-12-11): a "::: note" block (the Workshop's illustration brief) is the writer's. The book file keeps
   it; no book output carries it. The server's three: the store-ready EPUB (the studio's own code, lifted), a beta
   reader's share in the book's look (sectionHtml, lifted) and the share's reading copy (src/shares/render.ts, its own
   port). Each is held to the same book without the note. The brief is the exact shape WorkshopPanel.tsx writes; every
   word of it is made up here. */

const CLIENT = path.join(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), 'client');
const BRIEF = '::: note Illustration brief: Lantern on the Quay\nChapter opener · Watercolour · Aspect: 3:2\nA brass lantern hangs from a mooring post, fog over the harbour\nAlt text: A lantern glowing on a foggy quay\n:::';
const WORDS = ['Lantern on the Quay', 'Illustration brief', 'Watercolour', 'brass lantern', 'A lantern glowing', 'Alt text:'];
const OPEN = 'Elena studied the tide chart before dawn.';
const LETTER = '::: letter\nDear Elena,\n\nThe ferry sails at six.\n:::';
const AFTER = 'She folded the letter twice.';
const PLAIN = `${OPEN}\n\n${LETTER}\n\n${AFTER}`;
const WITH_NOTE = `${OPEN}\n\n${BRIEF}\n\n${LETTER}\n\n${AFTER}`;

const book = (content: string) => ({
  meta: { title: 'The Salt Ledger', author: 'A. Writer', language: 'en', bookId: 'urn:uuid:00000000-0000-4000-8000-00000000b1ef' },
  sections: [{ id: 'sec-ch1', type: 'chapter', kind: 'body', title: 'Elena at the Quay', content }],
  images: [],
  cover: null,
});
const stateOf = (content: string) => {
  const read = readBook(book(content));
  assert.equal(read.status, 'ok');
  return epubState(read.book, read.book.exportPlatform);
};
const noWord = (where: string, text: string) => {
  for (const w of WORDS) assert.equal(text.includes(w), false, `${where} carries "${w}"`);
  assert.ok(text.includes('The ferry sails at six.'), `${where} keeps the letter`);
  assert.ok(text.includes(AFTER), `${where} keeps the paragraph after the note`);
};

test('the store-ready EPUB built on the server carries no word of a note, and its chapter is the chapter without it', async () => {
  const epub = async (content: string) => {
    const out = await studioEpub().build(stateOf(content), { lang: 'en' });
    return readZip(out.bytes).filter((e) => /\.xhtml$/.test(e.name)).map((e) => e.name + '\n' + e.data.toString('utf8')).join('\n');
  };
  const noted = await epub(WITH_NOTE);
  noWord('the server EPUB', noted);
  assert.equal(noted, await epub(PLAIN));
});

test('a share in the book\'s look carries no word of a note, and its section is the section without it', async () => {
  const look = async (content: string) => {
    const raw = await studioLook(CLIENT).build(stateOf(content), { lang: 'en', withStandalone: true });
    return JSON.stringify(raw.sections);
  };
  const noted = await look(WITH_NOTE);
  noWord('the share look', noted);
  assert.equal(noted, await look(PLAIN));
});

test('the share\'s reading copy carries no word of a note; the blocks after it keep their place (data-p) in the stored text', () => {
  const html = (content: string) => renderSnapshot(book(content), 'x').snapshot.sections.map((s) => s.html).join('\n');
  const noted = html(WITH_NOTE);
  noWord('the reading copy', noted);
  // a reader's comment is anchored by the block's index in the stored text: the closing line is block 3 with the note
  // (the opening line, the note, the letter's two blocks: 0, 1, 2 and 3... counted by blank lines), so it keeps its own
  const blocksBefore = WITH_NOTE.split(/\n\s*\n/).findIndex((b) => b.trim() === AFTER);
  assert.match(noted, new RegExp(`<p[^>]*data-p="${blocksBefore}"[^>]*>${AFTER}`));
  assert.match(html(PLAIN), new RegExp(`<p[^>]*data-p="${PLAIN.split(/\n\s*\n/).findIndex((b) => b.trim() === AFTER)}"[^>]*>${AFTER}`));
});

test('a note first in the chapter, glued to its neighbours, or never closed: still no word of it in any of the three', async () => {
  const cases = [`${BRIEF}\n\n${OPEN}\n\n${LETTER}\n\n${AFTER}`, `${OPEN}\n${BRIEF}\n${LETTER}\n\n${AFTER}`, `${OPEN}\n\n${LETTER}\n\n${AFTER}\n\n${BRIEF.slice(0, -4)}`];
  for (const content of cases) {
    const out = await studioEpub().build(stateOf(content), { lang: 'en' });
    noWord('the server EPUB ' + JSON.stringify(content), readZip(out.bytes).map((e) => e.data.toString('utf8')).join('\n'));
    const raw = await studioLook(CLIENT).build(stateOf(content), { lang: 'en', withStandalone: true });
    noWord('the share look ' + JSON.stringify(content), JSON.stringify(raw.sections));
    noWord('the reading copy ' + JSON.stringify(content), renderSnapshot(book(content), 'x').snapshot.sections.map((s) => s.html).join('\n'));
  }
});
