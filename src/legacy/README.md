# Legacy Indian fonts to Unicode

Books typed in fonts such as Kruti Dev or Shree-Lipi store Latin letters or bare glyph numbers and only look like Hindi
or Marathi. This folder reads the drawn letters themselves, so it needs no table for the font. Devanagari only so far.

    node tools/legacy-rescue.mjs book.pdf --out book.txt --report book.json

| File | What it does |
|---|---|
| `pdf.ts`, `docx.ts`, `sfnt.ts` | which code of which font stands where, and its outline |
| `layout.ts` | lines, tables, columns and boxes in reading order, by where they stand on the page |
| `shape.ts` | an outline to a small picture, and a small network that names the piece |
| `compose.ts` | pieces in drawn order to Unicode in spoken order |
| `language.ts` | how likely a piece of text is in Hindi or Marathi |
| `tables.ts` | the tables others have published for common fonts: hints, and all there is when a file lacks its font |
| `solve.ts` | one meaning per code, weighing shapes and language over the whole book |
| `index.ts` | the whole way, with unsure words in ⟦ ⟧ |

## What it promises

- `rescue(doc, reader, models)` gives `{ text, solution, words, unsure, made }`; `made` says for each word which letters of
  `doc.paragraphs` it came from. Each font in `solution.fonts` has a `kind`:
  `legacy` (read by its shapes), `table` (its drawings are not in the file; a published table fits the words), `plain`
  (an ordinary font: what the file says is kept) or `unread` (nothing fits: left as typed, every word marked).
- A letter, font or page that is damaged costs itself only. Its place in the text is `⟦\ufffd⟧` or a marked word, and
  `doc.notes` or the font's `note` says what happened.
- A mark means: a letter is damaged or was read against its drawing, or the word is unknown and one of its letters was not
  clear. An unusual word in clear letters is not marked. So no mark is not a proof that a word is right.
- A note in the margin comes as a paragraph of its own, before the paragraph it stands beside when it is on the left,
  after it when it is on the right.

- A page is read by where things stand on it, never by the order the file draws them in:
  - text beside text, verse in columns, and text beside a table are read one after the other, the left one first; stanzas
    set left and right in turn are read from the top; a rule or a shaded bar over the page ends the columns above it;
  - a ruled table goes row by row, each cell whole. The rows are those of the column cut most often, and a cell joined over
    several rows comes with the first of them;
  - a ruled box, or a narrow column at the right, is read by itself, after the paragraph it stands beside has ended;
  - a frame with round corners, a frame of dashes or leaves, or a coloured panel is a box too, unless the rules of a table
    run on past it. It comes whole, before or after the text beside it and never between its lines; a label on its top edge
    comes first. A box without any frame or colour, whose lines share the baselines of the text beside it, is not known;
  - a page with too few lines to show its margins goes by the pages next to it;
  - a page set on its side or on its head is read upright, and words turned from the rest of the page follow it.
- Once the letters are known the pages are laid out a second time (`LegacyDocument.arrange`): double dandas show that verse
  stands in two columns though its lines share their baselines, and the numbers of stanzas and of list items say in which
  order they are read. A verse of one column stretched to full width stays whole.
- Two lists side by side without numbers (the addresses at the foot of an order) are known by their edges: long entries,
  every line in one piece from the same place, for eight lines and more. Numbers that run on down the columns and jump
  along the lines say the same. Stanzas set further in, each below the one before, are one column.
- Lines of verse stay lines: short of the measure, with ragged ends, or four and more that each end in a danda.
- The page numbers of a list of contents, and the last column of a table without rules, stay in their lines. A cell of such
  a table that stands lower or higher than its row (centred) is still read by its own height: that is not solved.
- In an act, the number of a sub-section in the text does not end the note beside it.
- Lines of a note begin under each other: such a line is never the last word of the sentence beside it, however close it
  stands and even in the type and on the line of the text.
- In a list of contents a number with a letter (`19क.`) stays with its title.
- A number word in brackets that hangs before a clause, `(चौदह)`, belongs to the line on its own baseline, with the mark of a
  footnote before it or not. This goes by the letters, so a bracket that is not read leaves it to the rules above.
- The name of a speaker before a speech, with its dash or colon, and the bullet or number of an item stay with their line; the
  first word of a line that stands where the numbers of a list hang does too.
- Lines at the side that are centred under each other are the caption of a picture, not notes on the text.
- A few words in the margin of a page of few lines do not move the edges of its text: those are taken from its long lines.
- A bullet, or the number that follows that of the item before, begins a paragraph however full the line before it is.
- A space too narrow to be sure of parts a word only where the whole is no known word, the first part is one, and
  what follows is a small word (का, से) or a known word of three syllables and more.
- A sign from a font of signs that stands before the items of a list is a bullet. No control character and no private code
  leaves the converter: what cannot be named is `\ufffd`, and its word is marked.
- A thin space before a danda is spacing and is dropped. A rule drawn with dashes is no text.

  Two short lists side by side without rules cannot be told from a table, and are read as one. Stacked fractions come as
  separate lines.

Not done: Bengali, Gujarati and the other scripts; `.doc` and `.rtf`; letters that are pictures of dots; letters set
at a slant (watermarks); setting the page again from the result and comparing it with the original.

## Data (made by us, no text and no font inside)

- `data/shapes.net`: network weights, trained on letter pieces cut from open fonts. From Google Fonts, SIL OFL:
  akshar, amiko, amita, anekdevanagari, arya, asar, baloo2, biryani, dekko, gajrajone, glegoo, gotu, halant,
  ibmplexsansdevanagari, inknutantiqua, jaini, jainipurva, jaldi, khand, khula, kurale, laila, matangi, modak,
  notosansdevanagari, notoserifdevanagari, palanquin, palanquindark, playpensansdeva, poppins, pragatinarrow, rajdhani,
  ranga, rhodiumlibre, sarala, sarpanch, sumana, sura, teko, tillana, vesperlibre, yantramanav, yatraone.
  For the older shapes of अ झ ण and the figures: the alternate letters inside those same fonts, shobhika (SIL OFL 1.1) and
  lohit (SIL OFL 1.1). No font under the GPL was used. No font or outline of theirs is in this folder, only weights learnt
  from pictures of their letters.
  A test made from one of these fonts is **not** a test on an unseen shape.
  Kept out of training, for measuring: annapurnasil, cambay, eczar, hind, kadwa, kalam, karma, martel, martelsans, mukta,
  rozhaone, sahitya, tirodevanagari (all three).
- `data/hi.lm`, `data/mr.lm`: hashed counts of letter sequences and words from Hindi and Marathi Wikipedia
  (20231101 dump, CC BY-SA 4.0, Wikipedia contributors). A word is kept only when at least four articles use it.
  The word lists are those of an encyclopaedia: poetry, old spelling and Sanskrit are known to them only in part.

The published tables in `tables.ts` have their own licences: see `LICENSE-tables.txt`.

## Tests

`tests/legacy-fonts.test.ts`. The font in `tests/fixtures/legacy-font-book.json` is made: outlines cut from Tiro Devanagari
Hindi (SIL OFL 1.1) in scrambled slots, with a text written for the test. It checks the machinery; it is no measurement on
real books.

`tests/fixtures/legacy-font-verse.json` is made the same way from Kadwa (SIL OFL 1.1, © 2014-2015 Sol Matas): old Sanskrit
verse, long out of copyright, with a Hindi gloss written for the test. No fixture font was used in training.
