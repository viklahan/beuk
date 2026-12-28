# The typesetting engine

Chromium breaks a paragraph one line at a time and a book one page at a time. The engine looks at the whole paragraph
and the whole chapter first, as a typesetter does: even word spaces, few hyphens, facing pages that end level, no line
of a paragraph alone on a page. It sets a print document only when that document asks:

    <meta name="beuk-typeset" content="{}">

Without the tag nothing of it runs and the output is what it was. The JSON may carry any setting of
`src/typeset/config.ts` (`TypesetOptions`); one that is left out, or out of its range, keeps the default.

## Where it is

| Part | What it does |
| --- | --- |
| `src/typeset/text.ts` | A paragraph's text to its possible line breaks, with widths, penalties and hanging punctuation |
| `src/typeset/hyphenate.ts` | Pattern hyphenation |
| `src/typeset/bidi.ts` | The order of a line that holds both directions (UAX #9); its table comes from `tools/typeset/bidi.py` |
| `src/typeset/lines.ts` | The best breaks for a whole paragraph, for each number of lines within reach |
| `src/typeset/pages.ts`, `notes.ts` | The best page breaks for a whole chapter, by facing pair, with page-bottom notes |
| `src/typeset/dom/adapter.ts` | Reads all that from a page in a browser, writes the result back into it, checks it |
| `deploy/renderer/typeset.mjs` | Runs the engine in the renderer, checks the print, gives letters their width |
| `deploy/renderer/typeset.page.js`, `hyphenation/` | **Generated** from the above and `vendor/hyphenation/` |

All but the adapter is pure TypeScript: no DOM, no dependencies, the same answer every time. The renderer's image is
built from `deploy/renderer` alone, so what it needs is generated there. After any change to `src/typeset` or
`vendor/hyphenation` run `npm run typeset` and commit the result; `tests/typeset-generated.test.ts` fails on a stale one.

## In the renderer

The book's own scripts stay off and its content policy stays on. The engine runs in an isolated world over the
debugging protocol: the document cannot see it, call it or replace what it uses. Then:

1. Each section is laid out as one tall column of the page's text width, read, composed and written back: every line
   becomes a block of its own, every new page a forced break. The text is unchanged, character for character.
2. Each page is measured against what was planned. A section that does not hold is left as it was.
3. The book is printed. A section that came out on other pages than planned is left out and the book set again.
4. Lines whose letters are to be a hair wider or narrower get that width in the finished file. A page cannot do this
   itself (CSS has no such property for most fonts, and a transform on each line is ten times slower), so the line is
   laid out with letter spacing worth the same width, and `scaleText` replaces it with a horizontal scale in the PDF's
   text matrix. It stays the same text, tagged, selectable and copied as before.

Letters that reach out of their line (Nastaliq, Kashmiri, some vowel signs) are given the room their ink needs. The
notes' lines are set as far apart as the browser says their ink is high (`readNoteInk`), and `edges.mjs` gives the ink
that Chromium cuts off at a page's edge, and shows on the page beside it, back to its own page: by opening the page's cut
for its own text, so that no letter is in the file twice and copied text stays right. It opens nothing where the running
head stands. A letter that starts or ends a line and reaches out at the side (the bar of a gaf) gets the same, by the
outlines in the file's own fonts. That runs with the engine off too, and only for books in such scripts. Known limits,
still cut: a paragraph with an opacity of its own at a page's edge, and marks that stand wholly above the first line of
the book's first page (no page before it has them).

Whatever fails costs one chapter where it can and never the book: the rest is today's output.

No letter may be lost. Every line is measured again as it is drawn, and a chapter where one runs out of its paragraph is
left alone (`width`). Words are measured in the language they stand in (`lang`): where the book's font lacks a letter,
the browser takes another font for Urdu than for Arabic. What is wider than its page makes Chromium shrink the whole
book, and past two thirds cut it, so:

- a heading's type is made as much smaller as its longest word needs, down to half and never below the text's;
- a longer word goes on in the next line where its language divides it, with a hyphen and never fewer than three letters
  on either side; an address at its own signs, without one (`longWordBreaks`);
- a picture is made as wide as its column;
- anything else (a run that may not break, a wide table) costs its own chapter: that one is made smaller as a whole, as
  Chromium would have made the book (`wide`).

Only a bare backdrop is ever cut at the page's edge, and only when nothing else stands out beside it.
If a print is shrunk all the same, the section at fault is found by printing the book by halves and left out alone; the
engine is off (`shrunk`) only when no single section is to blame. A named `@page` is set when its size and margins are the
ordinary page's; the sections on any other are left out (`page-size`).

Nor may the engine cost a book its print. The plain print always has the job's whole time (`typesetUntil`): when the
engine has not finished in its own, its browser is stopped and the book printed without it, `off; reason=time`. Once a print
of the set book has come out as set, nothing is kept back any more: what is left to do is less than a plain print.

The answer comes back in the `x-beuk-typeset` header: `off; reason=…` when nothing was set, else `set=` the number of
sections, `left=id:reason,…` for those left alone, and the figures of the setting. `undivided=xx` says no word was
divided in that language; `unscaled=n` that n lines kept their stand-in letter spacing, which should never be seen (the
renderer's Chromium then writes its pages another way than the one this was measured on).

## The limits

- Letters are tracked by at most 0.005em and made wider or narrower by at most 2%, together, and two neighbouring lines
  never differ by more than 1.2 of the 2 those limits allow from end to end. Past that a reader sees it.
- Word spaces close to no less than 0.7 of the font's own, and never so far that a PDF reader loses the space.
- A name is divided only where a line would else stand over 1.5 times its natural spaces; a short name, a part of a
  compound or an ending of two letters only where one would stand over twice them (`composeSparing`).
- An Indic word keeps two written syllables (aksharas: a consonant or vowel with its signs, conjuncts as one) on each side
  of a hyphen, unless its line would else stand over 1.5 times its natural spaces. Not never: in Marathi and Hindi that
  doubled the lines that loose.
- A code ("VIE-04-TLX-191") breaks after its hyphen, only where a line would else stand over twice its spaces. `isCode`
  says what one is and everything else stays whole: three Latin capitals and two or three Latin digits by turns, letters
  first, three parts or more, no letters twice, none of them a month, a weekday, UTC, GMT or a Roman number. "VIE-04"
  stays whole too, as nothing tells it from "USD-05". A wrong break in a date, a range, an offset or an address is worse
  than a loose line.
- Where long words leave every line loose (Tamil, Malayalam in a narrow column), the loosest line still counts most, up
  to ten times the natural space and past it; only a third hyphen in a row is worse.
- At most two hyphens in a row. Three lines of a paragraph at the head and foot of a page, two at a high cost.
- What stands beside a paragraph (a drop cap's box, a note in the margin) ends on the paragraph's page, and a framed box
  (a letter) never opens at a page's foot with one line in it.
- A chapter opening taller than its page is divided after its subtitle, moving up the page if it must; where title and
  subtitle would fit a page but the opening cannot be set so, the chapter is left alone (`opening`).
- A line that reads as a title though the book does not mark it as one ("NOTE 3", a line in capitals or small capitals, a
  single centred line) goes with two lines of what follows it. A wish, not a rule: never for a hole, an uneven pair or a
  stray line. Speech, and a name under a letter that closes on a comma, stay where they fall.
- A page that cannot be filled (an ornament or a table that takes the lines above it along) is left as little short as may
  be: a line of depth costs more than two lines of a paragraph alone, up to nine lines, and a quarter of that past them.
- Facing pages end on the same line. Space is given at scene breaks, headings, figures; else both pages run a line short.

Ragged text (Large Print, picture books, ragged themes) keeps its rag and is not hyphenated; it gets better breaks and
level pages. Headings, verse, tables, figures and display pages are left as they are, and the pages around them are
level. A long table is divided between rows with its head printed again.

## Languages

`vendor/hyphenation` holds the TeX patterns whose licences allow it, each with its notice. For the others (Czech and
Serbian patterns are GPL, Romanian ones state no licence) the engine asks the browser where it would divide each word
and uses that, so nothing is lost against the browser's own setting. The words of the whole book are asked about in one
go, and once more for the places the browser hides on so narrow a line: it never divides after the first letter of what
is left of a word. Indic (Ol Chiki and Meetei Mayek among them), Arabic
and Hebrew books are set; where letters join, only the word spaces give. Scripts written without spaces between words
(Chinese, Japanese, Thai and others) are not set: `off; reason=script:…`.

A set line is a block of its own, so the browser would order its words without the rest of the paragraph: "(Vernier
14-B)" divided after "14-" came out wrong, and "48.20 kg" at the start of an Urdu line as "kg 48.20". The rule is that
each line shows its characters in the order the undivided paragraph gives them when it is broken there. The levels are
worked out over the whole paragraph; where a line alone would show another order, the stretches in question are wrapped
in a `<span>` with their direction. No control character is added, and copied text is the same. The hyphen of a divided
word goes with the word. Then every paragraph with right-to-left letters is laid out once more undivided and compared,
line by line; if a single character stands elsewhere, the section is left as the browser sets it (`left=…:order`). A
line that can only come out one way (letters of the paragraph's own direction, plain signs, no digit, no bracket:
`oneWay`) is not asked about. Paragraphs that set directions by hand (`<bdi>`, `dir` inside them, control marks) are
left to the browser from the start, and a paragraph the browser sets is not divided between two pages where that would
change its order.

## Tests

`tests/typeset-core.test.ts` holds line and page breaking against an exhaustive search. `tests/typeset-renderer.test.ts`
prints through the real renderer. `tests/typeset-bidi.test.ts` compares where every character of a line of both directions
stands with the browser's own order. The last two are skipped, with the reason, where there is no Chromium.
