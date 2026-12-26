// @vitest-environment node
/* BEUK:notelabels (2026-12-26) — a manuscript written in Markdown and saved as .txt. Its notes came in whole, and the tally still
   counted each "[^1]" and "[^1]:" of the file as characters the book does not have: 107 of them in a book of 25 notes. */
import { beforeAll, expect, it } from 'vitest';
import { CLEAR, figures, importFile, setupImport } from './import-given';

beforeAll(async () => { await setupImport('import-txt-note-marks'); }, 180_000);

const PROSE = 'This is an ordinary paragraph of prose, long enough that nobody would take it for a heading.';
const book = (note: string) => ['# Chapter One', PROSE + '[^1] And more of it.[^12]', '[^1]: ' + note, '[^12]: The twelfth.', '# Chapter Two', PROSE].join('\n\n') + '\n';

it('a note’s mark in a .txt is a mark, as it is in the same file saved as .md', async () => {
  const s = book('A note about the ferry.');
  for (const name of ['b.txt', 'b.md']) {
    const g = await importFile(name, null, s);
    expect(figures(g), name).toEqual(CLEAR);
    expect(g.secs.map((x) => x.content).join('\n'), name).toContain('[^1]: A note about the ferry.');
  }
});

it('only the mark is let go: a character of the note itself that the book lacked would still be missed', async () => {
  const g = await importFile('b.txt', null, book('Note 7: the ferry.'));
  expect(figures(g)).toEqual(CLEAR);
  const h = await importFile('b.txt', null, book('Note: the ferry.'));
  expect(g.tally.file - h.tally.file).toBe(1);
});
