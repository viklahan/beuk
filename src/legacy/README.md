# Legacy Indian fonts to Unicode

Books typed in fonts such as Kruti Dev or Shree-Lipi store Latin letters or bare glyph numbers and only look like Hindi
or Marathi. This folder reads the drawn letters themselves, so it needs no table for the font. Devanagari only so far.

    node tools/legacy-rescue.mjs book.pdf --out book.txt --report book.json

| File | What it does |
|---|---|
| `pdf.ts`, `docx.ts`, `sfnt.ts` | which code of which font stands where, and its outline |
| `shape.ts` | an outline to a small picture, and a small network that names the piece |
| `compose.ts` | pieces in drawn order to Unicode in spoken order |
| `language.ts` | how likely a piece of text is in Hindi or Marathi |
| `tables.ts` | the tables others have published for common fonts: hints, and all there is when a file lacks its font |
| `solve.ts` | one meaning per code, weighing shapes and language over the whole book |
| `index.ts` | the whole way, with unsure words in ⟦ ⟧ |

## What it promises

- `rescue(doc, reader, models)` gives `{ text, solution, words, unsure }`. Each font in `solution.fonts` has a `kind`:
  `legacy` (read by its shapes), `table` (its drawings are not in the file; a published table fits the words), `plain`
  (an ordinary font: what the file says is kept) or `unread` (nothing fits: left as typed, every word marked).
- A letter, font or page that is damaged costs itself only. Its place in the text is `⟦\ufffd⟧` or a marked word, and
  `doc.notes` or the font's `note` says what happened.
- A mark means: a letter is damaged or was read against its drawing, or the word is unknown and one of its letters was not
  clear. An unusual word in clear letters is not marked. So no mark is not a proof that a word is right.
- A note in the margin comes as a paragraph of its own, before the paragraph it stands beside when it is on the left,
  after it when it is on the right.

Not done: Bengali, Gujarati and the other scripts; `.doc` and `.rtf`; letters that are pictures of dots; letters set
sideways; setting the page again from the result and comparing it with the original.

## Data (made by us, no text and no font inside)

- `data/shapes.net`: network weights, trained on letter pieces cut from open fonts (SIL OFL, Google Fonts):
  akshar, amiko, amita, anekdevanagari, arya, asar, baloo2, biryani, dekko, gajrajone, glegoo, gotu, halant,
  ibmplexsansdevanagari, inknutantiqua, jaini, jainipurva, jaldi, khand, khula, kurale, laila, matangi, modak,
  notosansdevanagari, notoserifdevanagari, palanquin, palanquindark, playpensansdeva, poppins, pragatinarrow, rajdhani,
  ranga, rhodiumlibre, sarala, sarpanch, sumana, sura, teko, tillana, vesperlibre, yantramanav, yatraone.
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
