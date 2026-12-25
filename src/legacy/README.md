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
| `solve.ts` | one meaning per code, weighing shapes and language over the whole book |
| `index.ts` | the whole way, with unsure words in ⟦ ⟧ |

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
