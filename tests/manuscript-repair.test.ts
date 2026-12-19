/* The import repair module (src/import/manuscript-repair.mjs, v1 as handed over 2026-12-08) with its own tests: only the
   import paths changed, and the specimen defaults to tests/fixtures/import-repair/glass-harbor.docx (Valhalla, seed 42;
   made-up text). GLASS_HARBOR_DOCX points them at another copy. */
/* node --test manuscript-repair.test.mjs
   The specimen is Valhalla's "The Glass Harbor" (book-valhalla-en.docx). Its path comes from GLASS_HARBOR_DOCX; without
   it the specimen tests are skipped with the reason stated, and the small cases still run. */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { docxParagraphs } from './fixtures/import-repair/docx-paragraphs.mjs';
import { fixDashes, fixMojibake, fixQuotes, isSetApartText, numberOf, repairManuscript, repairText, titleCase } from '../src/import/manuscript-repair.mjs';

const SPECIMEN = process.env.GLASS_HARBOR_DOCX || fileURLToPath(new URL('./fixtures/import-repair/glass-harbor.docx', import.meta.url));
const have = SPECIMEN && existsSync(SPECIMEN);
const skip = have ? false : 'the specimen is not at ' + SPECIMEN;
const paras = have ? docxParagraphs(SPECIMEN) : [];
const r = have ? repairManuscript(paras) : null;
const chapters = () => r.pieces.filter((p) => p.type === 'chapter');
const bodyText = () => r.pieces.flatMap((p) => p.body);
const alnum = (s) => s.replace(/[^A-Za-z0-9]/g, '');
const applied = (k) => (r.report.applied[k] || { count: 0 }).count;
const flagged = (k) => (r.report.flagged[k] || { count: 0 }).count;

/* The contents page as typed in the specimen: the answer key for the structure. */
const CONTENTS = ['The Salt Ledger', 'Pier Nine at Dawn', 'A Missing Clearance Flag', "The Cartographer's Crowbar", 'Iron-Gall Ink', 'Voucher Four-Four-Nine', 'The South Light', 'Coal Smoke and Ballast', 'Three Crates of Optical Glass', "The Night Watchman's Alibi", 'Breakwater Fog', 'The Inner Boom', 'Tide Gauge Readings', 'The Customs Shed', 'A Razor-Cut Spine', "The Harbormaster's Annex", 'Red Over White', 'The Sunken Warehouse', 'Demurrage Fees', 'The Telegraph Clerk', 'Soundings in the Estuary', 'The Brass Astrolabe', 'Locked Inside the Dry Dock', 'Manifest Discrepancies', 'The North Slipway', 'A Cold Lantern', "The Syndicate's Lease", 'Storms That Never Arrived', 'The Last Launch', 'Open Water'];

test('specimen: thirty chapters, numbered 1 to 30 in order, each titled as the contents page titles it', { skip }, () => {
  assert.equal(chapters().length, 30);
  assert.deepEqual(chapters().map((c) => c.number), CONTENTS.map((_, i) => String(i + 1)));
  assert.deepEqual(chapters().map((c) => c.title.replace(/’/g, "'")), CONTENTS);
  assert.deepEqual(r.report.structure.sequenceGaps, []);
  assert.deepEqual(r.report.structure.contents, { entries: 30, missingFromBook: [], notOnContentsPage: [] });
});

test('specimen: all six heading shapes are read, five chapters each', { skip }, () => {
  const s = r.report.structure.headingStyles;
  assert.equal(s['chapter N + title on the line'], 10); // "chapter 1 - the salt ledger" and "CHAPTER 6: VOUCHER FOUR-FOUR-NINE"
  assert.equal(s['chapter N, title on the next line'], 10); // "CHAPTER II" / "Chapter 4" over the title
  assert.equal(s['N. title'], 5);
  assert.equal(s['bare number'], 5);
});

test('specimen: three parts, each standing before the chapter it opens', { skip }, () => {
  const order = r.pieces.filter((p) => p.kind === 'body').map((p) => (p.type === 'part' ? 'P:' + p.number + ':' + p.title : p.number));
  assert.equal(order.indexOf('P:One:The Breakwater'), order.indexOf('1') - 1);
  assert.equal(order.indexOf('P:Two:The Customs Ledger'), order.indexOf('11') - 1);
  assert.equal(order.indexOf('P:Three:Open Water'), order.indexOf('21') - 1);
  assert.equal(r.pieces.filter((p) => p.type === 'part').length, 3);
});

test('specimen: the title page, the copyright page and the back page are filed, and the contents page is not a chapter', { skip }, () => {
  assert.deepEqual({ title: r.meta.title, subtitle: r.meta.subtitle, author: r.meta.author }, { title: 'The Glass Harbor', subtitle: 'A Novel of the Estuary', author: 'A. N. Testwriter' });
  const c = r.pieces.find((p) => p.type === 'copyright');
  assert.deepEqual(c.body, ['Copyright (c) 2026 by A. N. Testwriter', 'All rights reserved. No part of this book may be reproduced—except for parser stress testing.', 'ISBN: 978-0-00000-000-0', 'First Edition']);
  assert.equal(r.pieces.at(-1).type, 'aboutauthor');
  assert.equal(r.pieces.at(-1).title, 'About the Author');
  assert.ok(!r.pieces.some((p) => /\.{3,}\s*\d+$/.test(p.title)), 'no contents line became a title');
  assert.equal(applied('contentsPageRemoved'), 30);
});

test('specimen: the counts the census measured on the file', { skip }, () => {
  assert.equal(applied('runningHeader'), 50);
  assert.deepEqual(r.report.structure.runningHeaders, [{ label: 'the glass harbor', count: 50, firstPage: 2, lastPage: 51 }]);
  assert.equal(applied('hardWrappedBlock'), 50);
  assert.equal(applied('mojibake'), 35);
  assert.equal(applied('softHyphen'), 80);
  assert.equal(applied('zeroWidthSpace'), 82);
  assert.equal(applied('sceneBreak'), 180);
  assert.equal(applied('sceneBreakNormalised'), 134); // 49 "#  #  #" + 47 "* * *" + 38 "~ ~ ~"; the 46 "***" were already so
  assert.equal(flagged('editorNoteInText') + flagged('editorNoteStandingAlone'), 57);
  assert.equal(flagged('letterBlock'), 15);
  assert.equal(flagged('brokenLink'), 1);
});

test('specimen: nothing of any repaired kind is left in the book', { skip }, () => {
  const all = bodyText().concat(r.pieces.map((p) => p.title));
  const left = (re) => all.filter((s) => re.test(s)).length;
  assert.equal(left(/â€|Ã./), 0, 'mojibake');
  assert.equal(left(/[­​⁠﻿ ]/), 0, 'invisible characters and non-breaking spaces');
  assert.equal(left(/^THE GLASS HARBOR\s+\d+$/), 0, 'running headers');
  assert.equal(left(/THE GLASS HARBOR \d/), 0, 'a running header joined into a paragraph');
  assert.equal(left(/^\s|\s$| {2,}|\t/), 0, 'indents, trailing space, double spaces, tabs');
  assert.equal(left(/--|\s-\s/), 0, 'hyphens standing for a dash');
  assert.equal(left(/["']/), 0, 'straight quotes');
  assert.equal(left(/(^|\s)”\p{L}/u), 0, 'a closing quote used to open');
  assert.equal(left(/^(?:\* \* \*|# {1,2}# {1,2}#|~ ~ ~)$/), 0, 'scene breaks in another shape');
  assert.equal(all.filter((s) => s === '***').length, 180);
  // a wrapped line would be a short paragraph of a chapter ending mid-sentence
  const short = chapters().flatMap((c) => c.body).filter((s) => s !== '***' && s.length < 80 && !/[.!?:”’\]]$/.test(s) && !/^— /.test(s));
  assert.deepEqual(short, [], 'no paragraph is a stranded line');
});

test('specimen: the writer\'s words are untouched — the letters and digits kept are the same, in the same order', { skip }, () => {
  const kept = paras.filter((_, i) => ['kept', 'joined'].includes(r.ledger[i].fate)).map((s) => alnum(fixMojibake(s))).join('');
  const out = alnum(bodyText().join(''));
  assert.equal(out.length, kept.length);
  assert.ok(out === kept, 'same stream');
  // and every paragraph of the file is accounted for
  const fates = {};
  r.ledger.forEach((l) => { const k = l.fate + (l.reason ? ':' + l.reason : ''); fates[k] = (fates[k] || 0) + 1; });
  assert.equal(Object.values(fates).reduce((a, b) => a + b, 0), paras.length);
  assert.equal(fates['removed:runningHeader'], 50);
  assert.equal(fates['removed:contentsLine'], 30);
  assert.equal(fates['heading'], 33 + 10 + 1); // 30 chapters + 3 parts, 10 titles set on the line under, 1 back page
});

test('specimen: what is only flagged is still in the book as written', { skip }, () => {
  const text = bodyText().join('\n');
  assert.equal((text.match(/\[cut this line later\]/g) || []).length, 57);
  assert.ok(text.includes('www.example-broken-link..com'));
  assert.ok(flagged('sentenceRepeatedInARow') > 100 && flagged('paragraphRepeatedElsewhere') > 100);
  assert.ok(/Two watchmen passed[^.]*\. Two watchmen passed/.test(text), 'a repeated sentence is not removed');
});

/* ---- small cases: the rules, away from the specimen ---- */

const run = (lines, o) => repairManuscript(lines, o);
const prose = (n) => 'This is an ordinary paragraph of prose, long enough that nobody would take it for a heading, number ' + n + '.';

test('a bare number is a chapter only where the count calls for it', () => {
  const r2 = run(['Chapter 1', '', prose(1), '', '2', '', prose(2), '', '47', '', prose(3), '', '3', '', prose(4)]);
  assert.deepEqual(r2.pieces.filter((p) => p.type === 'chapter').map((p) => p.number), ['1', '2', '3']);
  assert.ok(r2.pieces[1].body.includes('47'), 'a stray page number stays as text');
  assert.equal(r2.report.flagged.headingLikeLineLeftAsText.count, 1);
});

test('"3. A title" opens a chapter in sequence, and a numbered list item in the prose does not', () => {
  const r2 = run(['1. The First', '', prose(1), '', '7. Buy more rope', '', prose(2), '', '2. The Second', '', prose(3)]);
  assert.deepEqual(r2.pieces.filter((p) => p.type === 'chapter').map((p) => p.title), ['The First', 'The Second']);
});

test('prose that begins with the word chapter or part is not a heading', () => {
  const r2 = run(['Chapter 1', '', 'Chapter in which nothing happens is how she thought of that year.', '', 'Part of the roof had fallen in.', '', 'I', '', prose(1)]);
  assert.equal(r2.pieces.filter((p) => p.type === 'chapter').length, 1);
  assert.equal(r2.pieces.filter((p) => p.type === 'part').length, 0);
  assert.equal(r2.pieces[0].body.length, 4);
});

test('short lines of dialogue are not joined as a wrapped paragraph', () => {
  const talk = ['“No.”', '“You said you would.”', '“I said a great many things that winter, most of them to you.”', '“Then say one more.”', '“No.”'];
  const r2 = run(['Chapter 1', '', ...talk]);
  assert.deepEqual(r2.pieces[0].body, talk);
  assert.equal(r2.report.applied.hardWrappedBlock, undefined);
});

test('a wrapped paragraph is joined, with a page header lifted out of its middle', () => {
  const lines = ['Chapter 1', '', 'The lamp inside the lighthouse burned low and threw its long', 'shadows across the keeper and his coat. A stiff easterly wind', 'MY BOOK 2', 'rattled the halyards along the mooring posts, and nobody at', 'all came up the stair that night.', '', 'MY BOOK 3', '', prose(1), 'MY BOOK 4'];
  const r2 = run(lines);
  assert.equal(r2.pieces[0].body[0], 'The lamp inside the lighthouse burned low and threw its long shadows across the keeper and his coat. A stiff easterly wind rattled the halyards along the mooring posts, and nobody at all came up the stair that night.');
  assert.equal(r2.report.applied.runningHeader.count, 3);
});

test('numbers, title case, dashes, quotes, encoding', () => {
  assert.deepEqual(['12', 'XIV', 'iv', 'twenty-one', 'Seventeen', 'ill', 'mix', 'IIII'].map(numberOf), [12, 14, 4, 21, 17, 0, 0, 0]);
  assert.equal(titleCase('VOUCHER FOUR-FOUR-NINE'), 'Voucher Four-Four-Nine');
  assert.equal(titleCase('the last of the light'), 'The Last of the Light');
  assert.equal(titleCase('A Tale of McAdam'), 'A Tale of McAdam', 'mixed case is the writer\'s own');
  assert.equal(fixDashes('red - white, bay---someone, slip--before, well-known, pages 4-9'), 'red—white, bay—someone, slip—before, well-known, pages 4-9');
  assert.equal(fixDashes('-- Julian'), '— Julian');
  assert.equal(fixQuotes('"Don\'t," she said. ”Not now.“ \'Tis late.'), '“Don’t,” she said. “Not now.” ’Tis late.');
  assert.equal(fixMojibake('bayâ€”someone donâ€™t cafÃ© naïve Ã  la carte'), 'bay—someone don’t café naïve Ã  la carte');
});

test('options: numbers and case as given', () => {
  const r2 = run(['CHAPTER II', 'THE MUSTER', '', prose(1)], { chapterNumbers: 'asGiven', headingCase: 'asGiven' });
  assert.deepEqual([r2.pieces[0].number, r2.pieces[0].title], ['II', 'THE MUSTER']);
});

/* ---- the parser's seam: the text Beuk's readers hand parseManuscript ---- */

/* Measured on beuk-saas d2d0f43 with the seven seed-42 files: the Word, OpenDocument, RTF, web-page and EPUB readers
   hand the parser one paragraph to a line with an empty line after each, leading spaces gone and runs of spaces
   single; the text and Markdown readers hand it the file's own lines, runs of empty lines made one. Both shapes are
   made here from the Word file's paragraphs. */
const squeeze = (s) => s.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
const seamSetApart = () => paras.map(squeeze).filter(Boolean).join('\n\n');
const seamLines = () => paras.map((s) => s.replace(/^[ \u00a0]+/, ' ').replace(/\s+$/, '')).join('\n').replace(/\n(?:[ \u00a0]*\n){2,}/g, '\n\n');
const headingsOf = (text) => text.split('\n').filter((l) => l.startsWith('# '));

for (const [name, make, layout] of [['one paragraph to a line, an empty line after each (Word, RTF, OpenDocument, web page, EPUB)', seamSetApart, 'setApart'], ['the file\'s own lines (text, Markdown)', seamLines, 'asGiven']]) {
  test('seam text, ' + name + ': thirty chapters and three parts, written as the parser reads a heading', { skip }, () => {
    const out = repairText(make());
    assert.equal(out.report.structure.layout, layout);
    const heads = headingsOf(out.text);
    assert.deepEqual(heads.filter((h) => h.startsWith('# Chapter ')).map((h) => h.replace(/’/g, "'")), CONTENTS.map((t, i) => '# Chapter ' + (i + 1) + ': ' + t));
    assert.deepEqual(heads.filter((h) => h.startsWith('# Part ')), ['# Part One: The Breakwater', '# Part Two: The Customs Ledger', '# Part Three: Open Water']);
    assert.equal(heads.at(-1), '# About the Author');
    assert.equal(heads.length, 34);
    const body = out.text.split('\n');
    assert.equal(body.filter((l) => /^THE GLASS HARBOR \d+$/.test(l)).length, 0, 'no page header');
    assert.equal(body.filter((l) => l === '***').length, 180);
    assert.equal(body.filter((l) => /â€|[\u00ad\u200b]/.test(l)).length, 0);
    assert.equal(body.filter((l) => /\.{3,} \d+$/.test(l)).length, 30, 'the contents page is left for the parser to set aside and report');
    assert.deepEqual(body.slice(0, 5), ['THE GLASS HARBOR', '', 'A Novel of the Estuary', '', 'by A. N. Testwriter'], 'the title page is handed on as it came');
    // every paragraph of a chapter stands alone: none is a stranded line, none is two glued together
    const paraLines = out.text.split('\n\n');
    assert.equal(paraLines.filter((x) => x.includes('\n')).length, 0);
    assert.equal(alnum(out.text.replace(/^# .*$/gm, '')).length > 590000, true);
  });
}

test('seam text: both shapes give the same book', { skip }, () => {
  assert.equal(repairText(seamSetApart()).text, repairText(seamLines()).text);
});

test('seam text: the import\'s own placeholder lines are handed on untouched', () => {
  const SB = '\ue000SB7\ue000', IMG = '\ue000IMG3\ue000';
  const text = ['Chapter 1', 'The Muster', prose(1), SB, prose(2), IMG, prose(3)].join('\n\n');
  assert.equal(isSetApartText(text.split('\n')), false, 'too short to judge: read as given');
  const out = repairText(text, { layout: 'setApart' });
  assert.deepEqual(out.text.split('\n\n'), ['# Chapter 1: The Muster', prose(1), SB, prose(2), IMG, prose(3)]);
});

test('seam text, set apart, no contents page: a title under a label is taken only when it reads as one', () => {
  const a = repairText(['Chapter 1', 'The Muster', prose(1), prose(2)].join('\n\n'), { layout: 'setApart' });
  assert.equal(a.text.split('\n\n')[0], '# Chapter 1: The Muster');
  const b = repairText(['Chapter 1', 'He said nothing', 'Then he left', prose(2)].join('\n\n'), { layout: 'setApart' });
  assert.equal(b.text.split('\n\n')[0], '# Chapter 1', 'a short line over another short line is the chapter\'s first words, not its title');
});

test('wrapped text (short lines throughout) keeps the file\'s own line layout where the repair joins nothing', () => {
  const out = repairText(['Chapter 1', '', 'Roses are red', 'Violets are blue', '', 'Sugar is sweet', 'And so are you'].join('\n'));
  assert.equal(out.text, '# Chapter 1\n\nRoses are red\nViolets are blue\n\nSugar is sweet\nAnd so are you');
});

/* A named page whose line is a heading already ("# Preface"): the import's own repairs mark lines before this repair
   runs (the page starts, BEUK:fewchapters; the contents page's titles, BEUK:contentstitles). The repair read the line
   as the named page it is, then wrote "# " before it again: the book got a chapter titled "# Preface". */
test('a named page that is a heading already is written once, never "# # Preface"', () => {
  const PROSE = 'This is an ordinary paragraph of prose, long enough that nobody would take it for a heading.';
  const out = repairText(['# Preface', '', PROSE, '', '# The Red Kite', '', PROSE, '', '# Acknowledgements', '', PROSE].join('\n')).text;
  assert.doesNotMatch(out, /^#{1,6}[ \t]+#/m);
  assert.match(out, /^# Preface$/m);
  assert.match(out, /^# Acknowledgements$/m);
});
