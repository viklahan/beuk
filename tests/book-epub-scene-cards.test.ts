import assert from 'node:assert/strict';
import { test } from 'node:test';
import { studioEpub } from '../src/book/epub/build.js';
import { epubState } from '../src/book/epub/state.js';
import { readBook } from '../src/book/read.js';
import { readZip } from '../src/housekeeping/packages.js';

/* Scene cards are planning notes: never printed, never exported (scenecards.json). A book that holds them still builds
   on the server, and no card's words reach the EPUB. The server's EPUB closure lists the page functions by hand
   (src/book/epub/closure.ts); a card-reading function left off it fails every EPUB of a book with cards. */

const book = () => ({
  meta: { title: 'The Salt Road', author: 'A. Writer', language: 'en', bookId: 'urn:uuid:00000000-0000-4000-8000-000000005c01' },
  sections: [
    {
      id: 's1', type: 'chapter', kind: 'body', title: 'One',
      content: 'It began with the tide.\n\n* * *\n\nThe ferry was late.',
      sceneCards: [
        { at: 0, title: 'PLANNING-ONLY tide', synopsis: 'PLANNING-ONLY the ledger goes missing', status: 'draft', tags: ['harbour'] },
        { at: 1, title: 'PLANNING-ONLY ferry' },
      ],
    },
  ],
  images: [],
  cover: null,
});

test('a book with scene cards builds on the server, and no card reaches the EPUB', async () => {
  const read = readBook(book());
  assert.equal(read.status, 'ok');
  const out = await studioEpub().build(epubState(read.book, read.book.exportPlatform), { lang: 'en' });
  const entries = readZip(out.bytes);
  const text = entries.map((e) => e.data.toString('utf8')).join('\n');
  assert.ok(text.includes('The ferry was late.'));
  assert.equal(text.includes('PLANNING-ONLY'), false);
});
