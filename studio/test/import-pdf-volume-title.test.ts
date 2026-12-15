// @vitest-environment node
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { importFile, pdf, pdfPara, setupImport, type Got, type PdfLine } from './import-given';

/* A volume's own title page, in a PDF whose chapters carry no numbers (BEUK:volumetitle).

   Found on a writer's box-set volume (V, 2026-12-15): page 2 of the PDF is the volume's title page, "Volume One:" and
   the series title in large type, "by" small, the author's name at 30 pt; page 3 is the copyright page, page 4 the
   dedication; the story opens on page 7, "PART ONE: SEPTEMBER" and a diary date as the first chapter's heading. The
   PDF reader takes every large line for a heading, so the import made the volume line a part and the author's name
   a chapter, numbered 1, that held the copyright page and the dedication; the story began at Chapter 2, and the
   book's Copyright and Dedication pages stayed empty. The parser already lifts a heading that is the book's title or
   its author when it stands before the first chapter, but only in a book that numbers its chapters ("Chapter 1"),
   and a volume label before the title kept the line a part. The book below is made up, laid out as that file is. */

const PROSE = (n: number) =>
  `The harbour lights came on one by one while Wren counted the boats still out, and the ${n}th of them was the one she was waiting for. ` +
  'Nobody on the quay believed her about the bell, but she had heard it twice now, and the second time it had rung her name.';

/* the page as the writer's file sets it (measured from it, 2026-12-15): a 6 × 9 in page, the title page's label at 20 pt,
   the title at 44, "by" at 14, the name at 30; the copyright page at 10.5, the dedication at 13.5, the story at 12.5
   with its parts at 20 (its dates stand at 14.5 there, beside marks this made-up page does not copy; at 16 here, so
   the story comes in as it does from that file: the front pages are what this test reads); the file names its title and author (pdf() gives no metadata: set below) */
const body12 = (text: string): PdfLine[] => pdfPara(text, 52).map((l) => ({ ...l, size: 12.5, gap: 16 }));
const BOOK: PdfLine[] = [
  { text: 'The Glass', size: 34, y: 343 }, { text: 'Harbor', size: 34, y: 307 },
  { page: true },
  { text: 'Volume One:', size: 20, y: 374 },
  { text: 'The Glass', size: 44, y: 326 }, { text: 'Harbor', size: 44, y: 280 },
  { text: 'by', size: 14, y: 199 },
  { text: 'Ada Quill', size: 30, y: 161 },
  { page: true },
  /* each line its own spaced line, as the file sets its copyright page: a sentence runs across two of them, and the
     page's last lines are a joke with no rights words in it */
  { text: '© 2026 Ada Quill', size: 10.5, y: 378, gap: 23 },
  { text: 'First edition', size: 10.5, gap: 23 },
  { text: 'This is a work of fiction. Any likeness to real harbours,', size: 10.5, gap: 23 },
  { text: 'lit or unlit, is entirely a coincidence.', size: 10.5, gap: 23 },
  { text: 'No ferries were missed in the making of this book.', size: 10.5, gap: 23 },
  { page: true },
  { text: 'For everyone who ever missed the last ferry', size: 13.5, y: 336, gap: 18 },
  { text: 'and walked home.', size: 13.5, gap: 18 },
  { page: true },
  { text: 'PART ONE: SPRING', size: 20, y: 363, gap: 50 },
  { text: '———', size: 14, gap: 30 }, /* the file's rule under a part's name */
  { text: 'Monday, March 2, 2026', size: 16, gap: 22 },
  ...body12(PROSE(1)), ...body12(PROSE(2)),
  { text: 'Thursday, March 5, 2026', size: 16, gap: 22 },
  ...body12(PROSE(3)), ...body12(PROSE(4)),
  { page: true },
  { text: 'PART TWO: SUMMER', size: 20, y: 363, gap: 50 },
  { text: '———', size: 14, gap: 30 }, /* the file's rule under a part's name */
  { text: 'Friday, June 5, 2026', size: 16, gap: 22 },
  ...body12(PROSE(5)), ...body12(PROSE(6)),
  { text: 'Sunday, June 7, 2026', size: 16, gap: 22 },
  ...body12(PROSE(7)), ...body12(PROSE(8)),
];
/* the file's own title and author, as the writer's PDF names them in its metadata */
async function named(bytes: Uint8Array): Promise<Uint8Array> {
  const lib = (await import(/* @vite-ignore */ pathToFileURL(path.join(import.meta.dirname, '..', '..', 'node_modules', 'pdf-lib', 'cjs', 'index.js')).href)) as { PDFDocument: { load: (b: Uint8Array) => Promise<{ setTitle: (t: string) => void; setAuthor: (a: string) => void; save: () => Promise<Uint8Array> }> } };
  const doc = await lib.PDFDocument.load(bytes);
  doc.setTitle('The Glass Harbor'); doc.setAuthor('Ada Quill');
  return doc.save();
}

const loose = (s: string) => String(s || '').replace(/\s+/g, ' ').trim();
const body = (g: Got) => g.secs.filter((s) => s.kind === 'body');

beforeAll(async () => { await setupImport('import-pdf-volume-title'); }, 180_000);

describe("a volume's title page in a PDF whose chapters carry no numbers", () => {
  let g: Got;
  beforeAll(async () => { g = await importFile('The Glass Harbor - Set Box Vol 1.pdf', await named(await pdf(BOOK, 432)), ''); }, 120_000);

  it('the story opens the book: Part One, then its first chapter, numbered 1', () => {
    expect(body(g).map((s) => [s.type, s.title])).toEqual([
      ['part', 'SPRING'], ['chapter', 'Monday, March 2, 2026'], ['chapter', 'Thursday, March 5, 2026'],
      ['part', 'SUMMER'], ['chapter', 'Friday, June 5, 2026'], ['chapter', 'Sunday, June 7, 2026'],
    ]);
    expect(body(g).filter((s) => s.type === 'chapter').map((s) => s.number)).toEqual(['1', '2', '3', '4']);
  });

  it("the author's name is no chapter, and the copyright page and the dedication are the book's own pages", () => {
    expect(g.secs.some((s) => /Ada Quill/.test(s.title))).toBe(false);
    const front = (type: string) => loose(g.secs.find((s) => s.kind === 'front' && s.type === type)?.content || '');
    expect(front('copyright')).toContain('© 2026 Ada Quill');
    expect(front('copyright')).toContain('This is a work of fiction.');
    /* the whole copyright page, to its last line: the PDF's page says where it ends */
    expect(front('copyright')).toContain('lit or unlit, is entirely a coincidence.');
    expect(front('copyright')).toContain('No ferries were missed in the making of this book.');
    expect(front('dedication')).toBe('For everyone who ever missed the last ferry and walked home.');
  });

  it("each chapter holds its own words, and nothing of the front pages", () => {
    const ch = body(g).filter((s) => s.type === 'chapter');
    ch.forEach((c, i) => expect(loose(c.content)).toBe(loose(PROSE(i * 2 + 1) + ' ' + PROSE(i * 2 + 2))));
  });

  it("nothing of the file is lost: the title page's lines are the book's title page", () => {
    const tp = loose(g.secs.find((s) => s.kind === 'front' && s.type === 'titlepage')?.content || '') + ' ' + JSON.stringify(g.rep.items);
    expect(body(g).some((s) => /Volume One|Ada Quill|For everyone/.test(s.title + ' ' + s.content))).toBe(false);
    expect(tp).toMatch(/Volume One/);
  });
});

describe('a volume label over its own chapters is a part of the book, and stays one', () => {
  it('"Volume One" with its chapters under it, then "Volume Two" with its own: two parts, every chapter in its place', async () => {
    const g = await importFile('The Glass Harbor - Set Box.pdf', await named(await pdf([
      { text: 'Volume One', size: 20, y: 363, gap: 50 }, { text: '———', size: 14, gap: 30 },
      { text: 'Monday, March 2, 2026', size: 16, gap: 22 }, ...body12(PROSE(1)),
      { text: 'Thursday, March 5, 2026', size: 16, gap: 22 }, ...body12(PROSE(2)),
      { page: true },
      { text: 'Volume Two', size: 20, y: 363, gap: 50 }, { text: '———', size: 14, gap: 30 },
      { text: 'Friday, June 5, 2026', size: 16, gap: 22 }, ...body12(PROSE(3)),
      { text: 'Sunday, June 7, 2026', size: 16, gap: 22 }, ...body12(PROSE(4)),
    ], 432)), '');
    expect(body(g).map((s) => [s.type, s.title])).toEqual([
      ['part', 'Volume One'], ['chapter', 'Monday, March 2, 2026'], ['chapter', 'Thursday, March 5, 2026'],
      ['part', 'Volume Two'], ['chapter', 'Friday, June 5, 2026'], ['chapter', 'Sunday, June 7, 2026'],
    ]);
  }, 120_000);
});
