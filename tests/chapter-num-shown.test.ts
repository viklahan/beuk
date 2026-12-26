import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chapterNumShown, headNumLine, indicHeadWords } from '../src/book/docx/docx.js';

/* BEUK:barechapter, BEUK:indicheads — a chapter whose title is its label and its number again says them once. The label's
   words are the import's own (INDIC_CHAPTER and INDIC_PART in client/index.html); indicHeadWords carries a copy, being one function
   that is written into the page by `npm run engine`. This keeps the lists one. */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(path.join(ROOT, 'client', 'index.html'), 'utf8');
const m = /const INDIC_CHAPTER = indicSet\("([^"]+)"\)/.exec(html);
assert.ok(m, 'client/index.html declares INDIC_CHAPTER');
const WORDS = m[1]!.split(' ');
const mp = /const INDIC_PART = indicSet\("([^"]+)"\)/.exec(html);
assert.ok(mp, 'client/index.html declares INDIC_PART');
const PARTS = mp[1]!.split(' ');

test("the words a number may carry are the import's own two lists, word for word", () => {
  const nfc = (l: string[]) => l.map((w) => w.normalize('NFC')).sort();
  assert.deepEqual(nfc(indicHeadWords().chapter), nfc(WORDS));
  assert.deepEqual(nfc(indicHeadWords().part), nfc(PARTS));
});

test('a number written before its word is printed as it is; any other is set after the book\'s word (BEUK:indicheads)', () => {
  for (const w of [...WORDS, ...PARTS]) assert.equal(headNumLine('Chapter', `మొదటి ${w}`), `మొదటి ${w}`, w);
  assert.equal(headNumLine('Chapter', '2'), 'Chapter 2');
  assert.equal(headNumLine('Chapter', 'Twenty One'), 'Chapter Twenty One');
  assert.equal(headNumLine('अध्याय', '२'), 'अध्याय २');
  assert.equal(headNumLine('Part', 'మొదటి'), 'Part మొదటి');
  assert.equal(chapterNumShown({ number: 'पहिले प्रकरण', title: 'पहिले प्रकरण' }), '');
  assert.equal(chapterNumShown({ number: 'पहिले प्रकरण', title: 'धुके' }), 'पहिले प्रकरण');
});

test('the number is not set before a title that is the label and the number again, in English and in every label the import reads', () => {
  assert.ok(WORDS.length >= 20);
  assert.equal(chapterNumShown({ number: 'One', title: 'Chapter One' }), '');
  for (const w of WORDS) {
    assert.equal(chapterNumShown({ number: '२', title: `${w} २` }), '', w);
    assert.equal(chapterNumShown({ number: '२', title: `${w}-२` }), '', w);
    assert.equal(chapterNumShown({ number: '२', title: `${w} ३` }), '२', `${w}: another number is shown`);
    assert.equal(chapterNumShown({ number: '२', title: `${w} २: नदी` }), '२', `${w}: a title of its own keeps the number`);
  }
  assert.equal(chapterNumShown({ number: 'पहिले', title: 'पहिले प्रकरण' }), '');
});

test('any other title keeps its number, and no number is none', () => {
  assert.equal(chapterNumShown({ number: '2', title: 'The Muster' }), '2');
  assert.equal(chapterNumShown({ number: '2', title: 'Kapitel 2' }), '2');
  assert.equal(chapterNumShown({ number: '२', title: 'दिवस २' }), '२');
  assert.equal(chapterNumShown({ number: '', title: 'प्रकरण २' }), '');
  assert.equal(chapterNumShown({ number: '2', title: '' }), '2');
});
