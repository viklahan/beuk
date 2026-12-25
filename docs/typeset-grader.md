# The typesetting grader

Grades how a book PDF is typeset. Three pieces share one core:

- `src/grader/`: the core. `pdfjs.ts` reads letters out of pdf.js, `rows.ts` makes them into lines of words,
  `measure.ts` measures the book, `grade.ts` turns the measures into a grade. No DOM, no dependencies.
- `node tools/typeset-grade.mjs book.pdf [--json]`: the command line. Exit code 0 graded, 2 cannot be graded, 1 failed.
- `/grade`: the public page (`src/routes/grade-page.ts`, `client/grade/`). It runs the same core in the visitor's
  browser. The file is never sent anywhere.

The same file always gives the same bytes back: nothing depends on time, chance or the order letters are drawn in.

## What is measured

Everything is judged against the book itself. The body size, leading, margins of left and right pages, paragraph
indent and the depth of a full page are all found first, from what is most common in the file.

| Measure | How it is defined |
| --- | --- |
| Word space | The median gap between the words of a justified line, less any letterspacing, over the font's natural space. The natural space is the font's own space letter; where the file has none (TeX writes none), the median gap of the last lines of paragraphs, which are not stretched. Counted over 1.33, 1.5 and 2 times, the worst, and under 0.8. |
| Justified line | A body line that starts at the margin, the indent or beside a drop cap and ends at the right margin, or a line of a set-in block with a straight right edge. Left out: contents and index pages, tables, tabbed lines, dot leaders, lines that are under half letters. |
| Hyphens | Body lines that run on and end in a hyphen. A ladder is three or more in a row on one page. |
| Widow | The last line of a paragraph alone at the top of a page. Two lines are counted and shown apart, never graded. |
| Orphan | The first line of a paragraph alone at the foot of a page. Two lines as above. |
| Runt | A paragraph whose last line holds five letters or fewer. |
| Uneven pair | A left and a right page, facing, whose text both runs on to the next page, that end more than 0.6 of a line apart. Pages that open or end a chapter, or hold a picture, are not compared. Printed page numbers say which page is a right-hand one; without any, page 1 is. |
| Short page | A page whose text runs on, ending above the depth that at least a tenth of such pages reach. Reported, not graded: many books shorten both pages of a pair on purpose. |
| Baseline grid | Body lines more than 0.12 of a line off the grid that the page's first line starts. Reported, not graded. |

A ragged-right book is told from a justified one by how many of its running lines reach the margin; its word spacing is
not judged. Pages set in columns are judged on spacing, hyphens and runts only. Two book pages on one sheet are read as
two pages.

### Not measured: rivers

Rivers were built (gaps lined up over four or more lines) and taken out. On the pages it marked, the alignments looked
like chance: four-line chains turned up in every book, five-line chains in hardly any. A mark that a reader cannot see
is worse than none.

### When it does not grade

It says "cannot grade" and why: pages that are pictures (scans, with or without a hidden text layer), picture-only
files, text turned to outlines, letters with no readable character behind them, text on sideways lines (imposed sheets), scripts
written without word spaces, verse, too little running text, or a ragged book with too few page turns to judge.

## The grade

Four parts, each 0 to 100, weighted: word spacing 45, stranded lines 20, facing pages 20, hyphens and short last lines
15. A part a book does not allow (word spacing of ragged text; fewer than 8 paragraphs over a page turn; fewer than 6
comparable pairs) is left out and the others carry its weight. The curves are in `src/grader/grade.ts`.

- **Word spacing** falls with the share of lines over 1.5 times natural, and faster with lines over twice.
- **Stranded lines**: widows and half the orphans, as a share of the paragraphs that run over a page turn.
- **Facing pages**: the share of comparable pairs that are uneven.
- **Hyphens and last lines**: free up to 12% hyphenated line ends and 2% runts, then falling; each ladder costs.

A is 90 and up, B 80, C 70, D 60, F below; + and - split each band.

### How the scale was set

From books and papers posted openly on GitHub, plus Beuk's own. The scale was set so that the most carefully made of
them come out at A, sound ones with flaws at B and C, and justified text left to a word processor or a browser at D or F.
The weights and curves are a judgement made with these numbers in view, not a law; no trade standard gives one.

| File, maker | Lines over 1.5x / 2x | Stranded: widows, orphans, of turns | Uneven pairs | Grade |
| --- | --- | --- | --- | --- |
| Doyle, A Study in Scarlet, for hand binders (LaTeX) | 0.1% / 0% | 0, 0 of 56 | 1 of 35 | A+ 99 |
| Sayers, The Unpleasantness at the Bellona Club, for hand binders (LaTeX) | 0.3% / 0% | 0, 0 of 49 | 0 of 66 | A+ 99 |
| Short novel sample (LaTeX, 14 pages) | 0% / 0% | too few | too few | A 95 |
| Two-column book (LaTeX) | 3.7% / 0.2% | columns | columns | B+ 88 |
| Santa Furia, stories (LaTeX) | 4.7% / 0% | 0, 0 of 9 | too few | B 86 |
| Popular science (LaTeX, 147 pages) | 0.8% / 0% | 24, 13 of 85 | 0 of 48 | B 85 |
| Manuscript, ragged (LibreOffice) | not judged | 12, 8 of 88 | 1 of 36 | B 83 |
| Spanish history (CorelDRAW) | 3.3% / 0% | 2, 0 of 22 | 2 of 7 | B- 80 |
| Fan novel, two volumes (LaTeX) | 4.6%, 4.5% / 0.3% | 0, 45 of 136; 6, 39 of 112 | 54 of 123; 43 of 104 | C 74, C- 72 |
| The same in French (LaTeX, 1929 pages) | 8.2% / 0% | 255, 196 of 1103 | 6 of 765 | C 73 |
| SICP (LaTeX, 883 pages) | 2.6% / 0% | 19, 4 of 214 | 31 of 72 | C- 72 |
| Hebrew story (Google Docs) | 11.0% / 0% | too few | 4 of 6 | D 65 |
| Handbook (LibreOffice, 229 pages) | 37.0% / 9.3% | 0, 1 of 90 | 10 of 25 | F 44 |
| Novel (Chrome) | 40.6% / 12.1% | 10, 0 of 48 | 19 of 34 | F 35 |
| Short stories (a word processor) | 41.3% / 14.3% | 3, 1 of 11 | too few | F 30 |
| Beuk: The Lantern Coast, sample | 18.8% / 2.3% | 0, 0 of 34 | 7 of 13 | D 63 |
| Beuk: Glinda of Oz | 27.7% / 4.0% | 4, 0 of 29 | 22 of 31 | F 46 |
| Beuk: Chicot the Jester | 30.7% / 5.9% | 7, 0 of 61 | 59 of 133 | F 43 |

The Beuk rows are the output of December 2026, before the engine work the grader was built to judge.

The Doyle and Sayers files are sheets imposed for binding. As posted the grader refuses them (the text lies sideways);
they were cut back into pages to be measured.

**Not checked, because no open file was found:** a justified prose book from InDesign, anything from Vellum, and a PDF
exported by Word itself. One InDesign file was read (a ragged handbook, two pages to a sheet); it is read correctly and
then declined for having too little to judge.

## How the numbers were checked

- **By eye.** For each kind of fault, marked places were looked at on page images from several makers: loose lines,
  widows, orphans, runts, ladders and uneven pairs. What was wrong was fixed (number tables, contents pages, code
  listings and bold headings at the body's size had been taken for prose) and looked at again.
- **Against a second measurer**, written separately in Python, on three Beuk books, line by line. On the 9,568 lines both
  measure, the ratio differs by more than 0.05 on one (by 0.051). The differences in what is counted:
  - This one also reads lines beside drop caps and pictures and in set-in blocks (222, 60 and 188 lines in the three books).
  - The other takes a few last lines that end just short of the margin for justified ones (17, 5 and 4).
  - The other rounds the leading (17.05 pt to 17), so it finds hundreds of lines off the grid that are on it.
  - The other compares pages of contents and pages with pictures for depth; this one does not.
  - The other counts a ladder on over a page turn; this one stops it at the foot of the page.
- **By making the same book twice**: the same pages passed through Ghostscript, and printed two to a sheet, give the same
  numbers as the original.
- **By tests** (`tests/grader.test.ts`) on pages built letter by letter, where every answer is known beforehand.

The outside PDFs are not in this repository.
