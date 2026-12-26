# Beuk web fonts (self-hosted)

Every web font the studio, help, support, thanks and warmth pages use is
served from this directory, from Beuk's own origin. No page asks
fonts.googleapis.com or fonts.gstatic.com for anything, and the
Content-Security-Policy (Caddyfile) no longer allows either host.

- **What:** 39 families, 262 WOFF2 files, 7971852 bytes (7785.0 KiB) in total;
  `fonts.css` (147312 bytes) is linked by every page; `fonts-help.css`
  (4882 bytes) adds Literata 700 and italic 500, which only the help and
  warmth pages ever asked for — the studio keeps exactly its old Literata faces
  (400–600, italic 400), the same ones the print renderer installs, so the
  preview still matches the PDF. `fonts-scripts.css` (22553 bytes), linked by
  the studio only, adds the book's script faces (Amiri, Noto Nastaliq Urdu, Noto Sans Meetei Mayek, Noto Sans Ol Chiki, Noto Serif Bengali, Noto Serif Devanagari, Noto Serif Gujarati, Noto Serif Gurmukhi, Noto Serif Kannada, Noto Serif Malayalam, Noto Serif Oriya, Noto Serif Tamil, Noto Serif Telugu; see
  *Script faces* below), and `fonts-display.css` (3562 bytes), also
  studio only, adds the heading-only display faces (Abril Fatface, Patrick Hand, Pinyon Script;
  see *Display faces* below). A page downloads only the files whose family,
  weight, style and `unicode-range` it actually uses.
- **Source:** the WOFF2 files are the bytes the Google Fonts CSS2 API serves
  (fonts.gstatic.com) for exactly the families, axes, weights and styles the
  pages requested before; fetched once by a maintainer with
  `node tools/fonts/vendor-web-fonts.mjs .` (desktop Chrome user agent). The
  font files are not modified. The two stylesheets hold the same `@font-face`
  blocks that API returned, with `url()` pointing at the local file.
- **Subsets:** every subset the API returned — latin, latin-ext, cyrillic,
  cyrillic-ext, greek, greek-ext, vietnamese (only those each family offers),
  plus Lora's `math` and `symbols` (Lora has no `greek` subset; its basic
  Greek letters live in `math`). The studio page declares exactly the same
  @font-face set (family, style, weight, unicode-range) it got from Google
  before. Arabic-script, Devanagari, Bengali, Tamil, Telugu, Gujarati,
  Kannada, Odia, Malayalam and Gurmukhi text, and a Manipuri or Santali book's
  Meetei Mayek or Ol Chiki, is set in the script faces below;
  Hebrew, Japanese, Chinese and the other scripts no family here covers use
  system fonts, as before.
- **Licence:** every family is SIL Open Font License 1.1. Each family's
  `OFL.txt` sits beside its fonts; it is the file from the google/fonts
  repository at commit `e7db6ca603fd4862010383ff17ffd6cc4ffac1c0` (the same
  commit deploy/renderer/fonts.lock pins), and that family's `METADATA.pb`
  at the same commit says `license: "OFL"`.
- **Machine-readable:** `MANIFEST.tsv` (family, file, bytes, sha256, source URL).
  Regenerate this README with `node tools/fonts/write-fonts-readme.mjs .`.

## Script faces (Arabic, Urdu Nastaliq, Devanagari, Bengali, Tamil, Telugu, Gujarati, Kannada, Odia, Malayalam, Gurmukhi, Meetei Mayek, Ol Chiki)

Vendored by `node tools/fonts/vendor-script-fonts.mjs .` the same way, from the
same sources: Amiri and Noto Serif Devanagari on 2026-10-26; the eight Indic
Noto Serif faces (Bengali, Tamil, Telugu, Gujarati, Kannada, Oriya, Malayalam,
Gurmukhi; V approved exactly these, 2026-11-28) on 2026-11-28 with
`node tools/fonts/vendor-script-fonts.mjs . --only "Noto Serif Bengali,Noto Serif Tamil,Noto Serif Telugu,Noto Serif Gujarati,Noto Serif Kannada,Noto Serif Oriya,Noto Serif Malayalam,Noto Serif Gurmukhi"`
(`--only` leaves the faces already shipped exactly as they were); Noto Nastaliq
Urdu (V approved this one family, 2026-11-28) the same day with
`node tools/fonts/vendor-script-fonts.mjs . --only "Noto Nastaliq Urdu"`; Noto Sans Meetei
Mayek and Noto Sans Ol Chiki on 2026-12-25, with the book languages Manipuri and
Santali, by `node tools/fonts/vendor-script-fonts.mjs . --only "Noto Sans Meetei Mayek,Noto Sans Ol Chiki"`
(Google Fonts has no serif for either script). 13 families:
Amiri, Noto Nastaliq Urdu, Noto Sans Meetei Mayek, Noto Sans Ol Chiki, Noto Serif Bengali, Noto Serif Devanagari, Noto Serif Gujarati, Noto Serif Gurmukhi, Noto Serif Kannada, Noto Serif Malayalam, Noto Serif Oriya, Noto Serif Tamil, Noto Serif Telugu. A book's Latin text stays in the Latin face the
writer chose; the font stacks name these faces right after it (the book's own
script's face first; see *Shared marks* below), so the
characters of their scripts — a whole Hindi, Arabic, Bengali or Tamil book, or
one passage in a Latin book — are set in them, with no choice to make.

- **Web (live preview):** only each family's own script subset (Amiri:
  `arabic`; Noto Serif Devanagari: `devanagari`; each Indic face: its own
  script's, e.g. `bengali`, `tamil`), declared in `fonts-scripts.css` with the
  `unicode-range` Google returned (an Indic face's trimmed to its script;
  see *Ranges*), so a book with no such text never
  downloads them.
- **EPUB:** 26 static TrueType files (4847828 bytes, 4734.2 KiB) —
  each family's regular and bold — kept here so the studio can embed them in
  an EPUB whose book needs them (TrueType, `font/ttf`: an EPUB 3 core media
  type, and the format Beuk's uploaded fonts already ship in). They are the
  same bytes, same sha256, as the print renderer installs
  (deploy/renderer/fonts.lock), which also installs the other weights and
  styles (Amiri italic 400/700; Noto Serif Devanagari and each Indic face
  500/600).
- **Emphasis:** Amiri has a true slanted style (italic 400 and 700). Devanagari
  and the other Indic scripts have no italic tradition, and none of these faces
  is vendored with one (Google Fonts offers a slanted Noto Serif Tamil; it was
  not requested): italic text in them is slanted by the browser or reader;
  bold is a real bold.
- **Ranges:** each Indic face's `unicode-range` is the one Google returned
  for its subset, less any part below U+0900 (Latin, Greek, Cyrillic and
  general combining marks): Google's `malayalam` subset listed U+0307 and
  U+0323, and a Latin book's decomposed accents made the preview fetch the
  Malayalam file. The font files themselves are not changed.
- **Shared marks and the stack order:** the Indic subsets also cover a few
  shared characters (the danda U+0964–0965, ZWJ/ZWNJ, U+25CC, the rupee
  sign). Where several faces cover one, the first in the stack that has it
  draws it, so the stack follows the book: the face of the book's own script
  comes first (Noto Serif Bengali for Bengali and Assamese, Noto Serif Tamil
  for Tamil, and so on; Amiri for Arabic, Persian, Kashmiri and Sindhi; Noto
  Nastaliq Urdu for Urdu; Noto Sans Meetei Mayek for Manipuri; Noto Sans Ol
  Chiki for Santali), the others after it in the default order — Noto Serif Devanagari,
  Amiri, then the Indic faces in the order above. A Hindi or Latin book uses
  the default order, which does not name Noto Nastaliq Urdu, Noto Sans Meetei
  Mayek or Noto Sans Ol Chiki: those three are named only in their own
  language's books.
- **Kashmiri and Sindhi** are set in Amiri, not Noto Nastaliq Urdu: Nastaliq has
  no glyph for ۅ (U+06C5) and U+06ED, which the Kashmiri test manuscript uses, nor for
  Sindhi's ڪ ۽ ۾ (U+06AA, U+06FD, U+06FE); Amiri has every one (cmap read
  2026-12-25; tests/nine-languages.test.ts holds the letters).
- **Urdu:** Arabic, Persian and Urdu share one script, so Urdu's face is the
  language's choice, not the letters': an Urdu book is set in Noto Nastaliq
  Urdu (the hand Urdu readers expect; Amiri is Naskh) and its EPUB embeds it
  instead of Amiri. An Arabic-script passage in a book of another language
  still brings Amiri. Noto Nastaliq Urdu covers the Urdu letters, the Urdu
  digits U+06F0–06F9 and ۔ ، ؟ ؛, but has no glyphs for the Quranic annotation
  marks (U+06D6–06ED, U+0616–061A) or for letters only other languages use
  (cmap read 2026-11-28); the preview and print fall back to the next face for
  them.
- **Sources, stated fully:** the font bytes come from fonts.gstatic.com; the
  tool also asks fonts.googleapis.com for the CSS that names them, and reads
  each OFL.txt and METADATA.pb from raw.githubusercontent.com/google/fonts at
  the pinned commit — as for every family in this directory.
- **Licence:** SIL OFL 1.1, no Reserved Font Name (OFL.txt beside the files;
  METADATA.pb at the pinned commit says `license: "OFL"`). An EPUB carries
  each embedded family's OFL.txt as a comment in its stylesheet.

## Display faces (headings only)

Vendored by `node tools/fonts/vendor-display-fonts.mjs .` the same way, from the
same sources, on 2026-10-26: Abril Fatface, Patrick Hand, Pinyon Script. The studio offers them as
heading fonts only — chapter titles and numbers, part and title pages, drop
caps — never as body text: a script or poster face is not built for running
text, so no body-font picker lists them and a book document that names one as
its body face is read back with the default body face.

- **Weights:** each family has one weight (400) and no italic; the studio
  sets every heading in them at 400, so no browser or reader fakes a bold.
- **Web (live preview):** 8 WOFF2 files (162396 bytes, 158.6 KiB) in
  `fonts-display.css`, the subsets each family offers (latin, latin-ext, and
  vietnamese where it has one), by `unicode-range`.
- **Print and EPUB:** 3 static TrueType files (353528 bytes, 345.2 KiB),
  one per family, the same bytes and sha256 the print renderer installs
  (deploy/renderer/fonts.lock). An EPUB whose headings are set in a display
  face embeds that face's file and carries its OFL.txt as a comment in the
  stylesheet; no reading system has these faces of its own.
- **Licence:** SIL OFL 1.1 (OFL.txt beside the files; METADATA.pb at the
  pinned commit says `license: "OFL"`). Abril Fatface carries the Reserved
  Font Names "Abril" and "Abril Fatface": Beuk ships and embeds the files
  unmodified and unsubset, which the licence allows under those names.

## Families

| Family | Directory | Google Fonts version | Files | Bytes | Licence | Reserved Font Name (from OFL.txt) | Licence source |
|---|---|---|---|---|---|---|---|
| Abril Fatface | `abrilfatface/` | v25 | 2 | 20872 | OFL 1.1 | Reserved Font Names "Abril" and "Abril Fatface" | [OFL.txt](https://raw.githubusercontent.com/google/fonts/e7db6ca603fd4862010383ff17ffd6cc4ffac1c0/ofl/abrilfatface/OFL.txt) (sha256 `aba8997e16b1e3888c6e855ba883c70d96bd4375bff8cb9c7ce0f097200f74b8`) |
| Alegreya | `alegreya/` | v41 | 14 | 256416 | OFL 1.1 | none | [OFL.txt](https://raw.githubusercontent.com/google/fonts/e7db6ca603fd4862010383ff17ffd6cc4ffac1c0/ofl/alegreya/OFL.txt) (sha256 `f6f60d5d4cf4f4b1fc4e41353c897a2f5a16e6396c0cd8fa8bdfd2f4586a9a68`) |
| Amiri | `amiri/` | v30 | 4 | 422736 | OFL 1.1 | none | [OFL.txt](https://raw.githubusercontent.com/google/fonts/e7db6ca603fd4862010383ff17ffd6cc4ffac1c0/ofl/amiri/OFL.txt) (sha256 `72de68e5954f4fdd24702292ef5a32f003ca960ec9330dc86e5eefb5dffb9b22`) |
| Cinzel | `cinzel/` | v26 | 2 | 40444 | OFL 1.1 | none | [OFL.txt](https://raw.githubusercontent.com/google/fonts/e7db6ca603fd4862010383ff17ffd6cc4ffac1c0/ofl/cinzel/OFL.txt) (sha256 `f2b3029aba64c378bf0963b62945eee15e564fe4330b934c8f2eb058282b5e83`) |
| Cormorant Garamond | `cormorantgaramond/` | v21 | 10 | 205920 | OFL 1.1 | none | [OFL.txt](https://raw.githubusercontent.com/google/fonts/e7db6ca603fd4862010383ff17ffd6cc4ffac1c0/ofl/cormorantgaramond/OFL.txt) (sha256 `60700d351cac4650c51f3f9db318d2a420f8b45052dba2715eb5fec41f0f6956`) |
| Crimson Pro | `crimsonpro/` | v28 | 6 | 140516 | OFL 1.1 | none | [OFL.txt](https://raw.githubusercontent.com/google/fonts/e7db6ca603fd4862010383ff17ffd6cc4ffac1c0/ofl/crimsonpro/OFL.txt) (sha256 `1820869bd5baa1c2d88fa87c89eea532cf9442d841008acab720654b7f82823d`) |
| EB Garamond | `ebgaramond/` | v33 | 14 | 501560 | OFL 1.1 | none | [OFL.txt](https://raw.githubusercontent.com/google/fonts/e7db6ca603fd4862010383ff17ffd6cc4ffac1c0/ofl/ebgaramond/OFL.txt) (sha256 `0985066662eb755ed3683ae5482a81a9195b49ce3f7e165cc2388b3dbece7dd7`) |
| Gentium Book Plus | `gentiumbookplus/` | v1 | 21 | 484600 | OFL 1.1 | Reserved Font Names "Gentium" and "SIL". | [OFL.txt](https://raw.githubusercontent.com/google/fonts/e7db6ca603fd4862010383ff17ffd6cc4ffac1c0/ofl/gentiumbookplus/OFL.txt) (sha256 `c309a440be606e283ccacc746662d714b9c5b5a7a0a10dd2514b90206b55ddfe`) |
| IBM Plex Mono | `ibmplexmono/` | v20 | 10 | 98984 | OFL 1.1 | Reserved Font Name "Plex" | [OFL.txt](https://raw.githubusercontent.com/google/fonts/e7db6ca603fd4862010383ff17ffd6cc4ffac1c0/ofl/ibmplexmono/OFL.txt) (sha256 `7e6b2818edbd8f6a01ae80641cc8f16a51080d08fb4e532be3a0b6f74adb07da`) |
| Inter | `inter/` | v20 | 7 | 218512 | OFL 1.1 | none | [OFL.txt](https://raw.githubusercontent.com/google/fonts/e7db6ca603fd4862010383ff17ffd6cc4ffac1c0/ofl/inter/OFL.txt) (sha256 `5b9321a4298cfeb6b34354164a1c3afc3db114569984c502b9b35d988fd58c57`) |
| Karla | `karla/` | v33 | 4 | 57028 | OFL 1.1 | none | [OFL.txt](https://raw.githubusercontent.com/google/fonts/e7db6ca603fd4862010383ff17ffd6cc4ffac1c0/ofl/karla/OFL.txt) (sha256 `edf2c840acb9570fe02f40721126aa0da4e4011a0030cc6dce30780569f609b6`) |
| Libre Baskerville | `librebaskerville/` | v24 | 4 | 113940 | OFL 1.1 | Reserved Font Name Libre Baskerville. | [OFL.txt](https://raw.githubusercontent.com/google/fonts/e7db6ca603fd4862010383ff17ffd6cc4ffac1c0/ofl/librebaskerville/OFL.txt) (sha256 `3624eddd4c8f8a908130a417ae7cd089c9da69899c4e0ca1a5217d0a6fae16fd`) |
| Libre Caslon Text | `librecaslontext/` | v5 | 6 | 122056 | OFL 1.1 | none | [OFL.txt](https://raw.githubusercontent.com/google/fonts/e7db6ca603fd4862010383ff17ffd6cc4ffac1c0/ofl/librecaslontext/OFL.txt) (sha256 `a294245c822c5aa9fd9a9f3189418e99415428be5fecadf797793d5d8f6a3ad3`) |
| Literata | `literata/` | v40 | 14 | 585336 | OFL 1.1 | none | [OFL.txt](https://raw.githubusercontent.com/google/fonts/e7db6ca603fd4862010383ff17ffd6cc4ffac1c0/ofl/literata/OFL.txt) (sha256 `8742963604cd89dc81437811a850018fc03b2bfad686d7422c8235967c87614e`) |
| Lora | `lora/` | v37 | 14 | 254048 | OFL 1.1 | Reserved Font Name "Lora". | [OFL.txt](https://raw.githubusercontent.com/google/fonts/e7db6ca603fd4862010383ff17ffd6cc4ffac1c0/ofl/lora/OFL.txt) (sha256 `1d9a970809ac804b582a6ce7f0ebc4e7fefcbfd7ff6299cad35ee656a21be716`) |
| Merriweather | `merriweather/` | v33 | 10 | 421740 | OFL 1.1 | Reserved Font Name "Merriweather". | [OFL.txt](https://raw.githubusercontent.com/google/fonts/e7db6ca603fd4862010383ff17ffd6cc4ffac1c0/ofl/merriweather/OFL.txt) (sha256 `715bd349bfa6116f99e351e1548321dcfa25b91df65502d22ca8d624557697d2`) |
| Montserrat | `montserrat/` | v31 | 5 | 171768 | OFL 1.1 | none | [OFL.txt](https://raw.githubusercontent.com/google/fonts/e7db6ca603fd4862010383ff17ffd6cc4ffac1c0/ofl/montserrat/OFL.txt) (sha256 `8b7141c03fa4f8d44e6345d5d4931709290f0f67875e452e95ac1fd3a027802e`) |
| Newsreader | `newsreader/` | v26 | 6 | 516172 | OFL 1.1 | none | [OFL.txt](https://raw.githubusercontent.com/google/fonts/e7db6ca603fd4862010383ff17ffd6cc4ffac1c0/ofl/newsreader/OFL.txt) (sha256 `fdfad38143ec470553cae82a1e45320bdd1b9ec70415d37bd0171051d8a4ded8`) |
| Noto Nastaliq Urdu | `notonastaliqurdu/` | v23 | 1 | 239060 | OFL 1.1 | none | [OFL.txt](https://raw.githubusercontent.com/google/fonts/e7db6ca603fd4862010383ff17ffd6cc4ffac1c0/ofl/notonastaliqurdu/OFL.txt) (sha256 `e90279e3fb2003c4d54f8685e25274bd7838b1b21c891520d71dbdb1d4a98907`) |
| Noto Sans Meetei Mayek | `notosansmeeteimayek/` | v20 | 1 | 21636 | OFL 1.1 | none | [OFL.txt](https://raw.githubusercontent.com/google/fonts/e7db6ca603fd4862010383ff17ffd6cc4ffac1c0/ofl/notosansmeeteimayek/OFL.txt) (sha256 `5dbbaac416c9c5021f3409d1157419c0bfe5089ef39a373c49a632eefdc639d8`) |
| Noto Sans Ol Chiki | `notosansolchiki/` | v31 | 1 | 15240 | OFL 1.1 | none | [OFL.txt](https://raw.githubusercontent.com/google/fonts/e7db6ca603fd4862010383ff17ffd6cc4ffac1c0/ofl/notosansolchiki/OFL.txt) (sha256 `b30754bbe6bea30b666a60d513ae80435a197979c9500e8380f83acd99dc763b`) |
| Noto Serif Bengali | `notoserifbengali/` | v31 | 1 | 191284 | OFL 1.1 | none | [OFL.txt](https://raw.githubusercontent.com/google/fonts/e7db6ca603fd4862010383ff17ffd6cc4ffac1c0/ofl/notoserifbengali/OFL.txt) (sha256 `754f0e221aa7d5a915489f3bf1f20fe53ddc35ab2834a4d91656d78f9622de70`) |
| Noto Serif Devanagari | `notoserifdevanagari/` | v34 | 1 | 126864 | OFL 1.1 | none | [OFL.txt](https://raw.githubusercontent.com/google/fonts/e7db6ca603fd4862010383ff17ffd6cc4ffac1c0/ofl/notoserifdevanagari/OFL.txt) (sha256 `a216f6f8d85c7228093e0ee5e258d9d377e6671f68acb4db1930b29583d0f331`) |
| Noto Serif Gujarati | `notoserifgujarati/` | v29 | 1 | 117916 | OFL 1.1 | none | [OFL.txt](https://raw.githubusercontent.com/google/fonts/e7db6ca603fd4862010383ff17ffd6cc4ffac1c0/ofl/notoserifgujarati/OFL.txt) (sha256 `c0b88977aa18b5e4fd05d646d560da89fde61b6581fa4507cb00dd90bd1bf7d4`) |
| Noto Serif Gurmukhi | `notoserifgurmukhi/` | v22 | 1 | 28320 | OFL 1.1 | none | [OFL.txt](https://raw.githubusercontent.com/google/fonts/e7db6ca603fd4862010383ff17ffd6cc4ffac1c0/ofl/notoserifgurmukhi/OFL.txt) (sha256 `3f7451b7e2c8381be0c5712f7b0dd5c2d75fe787ae16a99f18b7fa45627a0fde`) |
| Noto Serif Kannada | `notoserifkannada/` | v30 | 1 | 121744 | OFL 1.1 | none | [OFL.txt](https://raw.githubusercontent.com/google/fonts/e7db6ca603fd4862010383ff17ffd6cc4ffac1c0/ofl/notoserifkannada/OFL.txt) (sha256 `9d49a4e56df9b36403b139f48bf07fd87cc5e716cb3203c54b04b674adb16238`) |
| Noto Serif Malayalam | `notoserifmalayalam/` | v32 | 1 | 57548 | OFL 1.1 | none | [OFL.txt](https://raw.githubusercontent.com/google/fonts/e7db6ca603fd4862010383ff17ffd6cc4ffac1c0/ofl/notoserifmalayalam/OFL.txt) (sha256 `1df18163a0bf60f02131401ba1609df90051f40c4047684dda1c8a2e9586f7f2`) |
| Noto Serif Oriya | `notoseriforiya/` | v6 | 1 | 66576 | OFL 1.1 | none | [OFL.txt](https://raw.githubusercontent.com/google/fonts/e7db6ca603fd4862010383ff17ffd6cc4ffac1c0/ofl/notoseriforiya/OFL.txt) (sha256 `c90ff15ade263a49148e35af34e9c177c6d56881e81260b29f10123e9e227eca`) |
| Noto Serif Tamil | `notoseriftamil/` | v31 | 1 | 52720 | OFL 1.1 | none | [OFL.txt](https://raw.githubusercontent.com/google/fonts/e7db6ca603fd4862010383ff17ffd6cc4ffac1c0/ofl/notoseriftamil/OFL.txt) (sha256 `f8ff8ce7d0a81bf8d5e121c635ef027250c531f2fd37d5988b8dd6e45f19d7f1`) |
| Noto Serif Telugu | `notoseriftelugu/` | v29 | 1 | 99212 | OFL 1.1 | none | [OFL.txt](https://raw.githubusercontent.com/google/fonts/e7db6ca603fd4862010383ff17ffd6cc4ffac1c0/ofl/notoseriftelugu/OFL.txt) (sha256 `481c72a8f1b4f645a7e6b10326be41b2da2c15cb470ff48a07fab773eed00102`) |
| Old Standard TT | `oldstandardtt/` | v22 | 15 | 283204 | OFL 1.1 | none | [OFL.txt](https://raw.githubusercontent.com/google/fonts/e7db6ca603fd4862010383ff17ffd6cc4ffac1c0/ofl/oldstandardtt/OFL.txt) (sha256 `4faa2d9e2ce0a4b5b37e62ee6fafe474a539b31578f7214ed97cc3503aeb8ebd`) |
| Oswald | `oswald/` | v57 | 5 | 72492 | OFL 1.1 | none | [OFL.txt](https://raw.githubusercontent.com/google/fonts/e7db6ca603fd4862010383ff17ffd6cc4ffac1c0/ofl/oswald/OFL.txt) (sha256 `0fd731a904b729a4e02eaf5e8ebd06783edd9abe400e8882760160230675b652`) |
| PT Serif | `ptserif/` | v19 | 12 | 322644 | OFL 1.1 | Reserved Font Names "PT Sans", "PT Serif" and "ParaType". | [OFL.txt](https://raw.githubusercontent.com/google/fonts/e7db6ca603fd4862010383ff17ffd6cc4ffac1c0/ofl/ptserif/OFL.txt) (sha256 `ddf311c28ddf5a5ad9747649837346b67bed9d356789c3072bb27dbce49e514d`) |
| Patrick Hand | `patrickhand/` | v25 | 3 | 55628 | OFL 1.1 | none | [OFL.txt](https://raw.githubusercontent.com/google/fonts/e7db6ca603fd4862010383ff17ffd6cc4ffac1c0/ofl/patrickhand/OFL.txt) (sha256 `377f4f9c19e935228552478eb68cc2ed82910988a60ba60e2ac73b09f32d02d1`) |
| Pinyon Script | `pinyonscript/` | v24 | 3 | 85896 | OFL 1.1 | none | [OFL.txt](https://raw.githubusercontent.com/google/fonts/e7db6ca603fd4862010383ff17ffd6cc4ffac1c0/ofl/pinyonscript/OFL.txt) (sha256 `61d07cb0eaa943943648df2b11d0c2210e772053c192871e13f680b53fe0b77e`) |
| Playfair Display | `playfairdisplay/` | v40 | 8 | 146168 | OFL 1.1 | Reserved Font Name "Playfair Display" | [OFL.txt](https://raw.githubusercontent.com/google/fonts/e7db6ca603fd4862010383ff17ffd6cc4ffac1c0/ofl/playfairdisplay/OFL.txt) (sha256 `566be814f8e96e93dfa16101331557eb6b5467e9e03f627c0910fe93ca12300e`) |
| Source Sans 3 | `sourcesans3/` | v20 | 14 | 236616 | OFL 1.1 | Reserved Font Name 'Source'. All Rights Reserved. Source is a trademark of Adobe in the United States and/or other countries. | [OFL.txt](https://raw.githubusercontent.com/google/fonts/e7db6ca603fd4862010383ff17ffd6cc4ffac1c0/ofl/sourcesans3/OFL.txt) (sha256 `09746787287a289323b0ec3cff4d1a4a801331b82b7207c1e186f5d26619a392`) |
| Source Serif 4 | `sourceserif4/` | v15 | 12 | 623480 | OFL 1.1 | none | [OFL.txt](https://raw.githubusercontent.com/google/fonts/e7db6ca603fd4862010383ff17ffd6cc4ffac1c0/ofl/sourceserif4/OFL.txt) (sha256 `5f94c3fd3a23131a417ab5a0c8452de57e70c3cfb9f604d88241f7065ebf9fd9`) |
| Spectral | `spectral/` | v15 | 25 | 374956 | OFL 1.1 | none | [OFL.txt](https://raw.githubusercontent.com/google/fonts/e7db6ca603fd4862010383ff17ffd6cc4ffac1c0/ofl/spectral/OFL.txt) (sha256 `501d6ceca8e552630fe3aa9442b9a818565680a1a2f79f3fb8c13d6f309a9e98`) |

## Files (sha256)

| File | Bytes | sha256 | Source |
|---|---|---|---|
| `alegreya/alegreya-cyrillic-ext-italic-400.woff2` | 11532 | `7e282523782b2f446235a419412aca5c8e06da831ea72705cf3697a182ac5089` | https://fonts.gstatic.com/s/alegreya/v41/4UaSrEBBsBhlBjvfkSLk3abBFkvpkARTPlbgv5qsmSW1rw.woff2 |
| `alegreya/alegreya-cyrillic-italic-400.woff2` | 13352 | `40a52a3e53c02a2d45845cf4ae2253745c9d182e2ca347d70ab8f4f8f72bdb0c` | https://fonts.gstatic.com/s/alegreya/v41/4UaSrEBBsBhlBjvfkSLk3abBFkvpkARTPlbgv5qlmSW1rw.woff2 |
| `alegreya/alegreya-greek-ext-italic-400.woff2` | 7508 | `b0e06617e626b60551f3b5c3339fb4e54a0f5381a5078ca317aec190b44f91cc` | https://fonts.gstatic.com/s/alegreya/v41/4UaSrEBBsBhlBjvfkSLk3abBFkvpkARTPlbgv5qtmSW1rw.woff2 |
| `alegreya/alegreya-greek-italic-400.woff2` | 8560 | `46ba1d9670c9f124e01b931068e62e22ea1d6d7727996f6683335fdec5f34bb3` | https://fonts.gstatic.com/s/alegreya/v41/4UaSrEBBsBhlBjvfkSLk3abBFkvpkARTPlbgv5qimSW1rw.woff2 |
| `alegreya/alegreya-vietnamese-italic-400.woff2` | 7000 | `4079de18aef65f325b8385da7cbd0190b5d0df41e2281344c0e0e87c04470c96` | https://fonts.gstatic.com/s/alegreya/v41/4UaSrEBBsBhlBjvfkSLk3abBFkvpkARTPlbgv5qumSW1rw.woff2 |
| `alegreya/alegreya-latin-ext-italic-400.woff2` | 20524 | `27550192eeb67db7db1ff877e24b8b5e6acefe351d3b4f1941bc19c31c7029f2` | https://fonts.gstatic.com/s/alegreya/v41/4UaSrEBBsBhlBjvfkSLk3abBFkvpkARTPlbgv5qvmSW1rw.woff2 |
| `alegreya/alegreya-latin-italic-400.woff2` | 23156 | `9be8976a11463895bb4d590973a684c1c96616b7e40a03333151efa8c7210241` | https://fonts.gstatic.com/s/alegreya/v41/4UaSrEBBsBhlBjvfkSLk3abBFkvpkARTPlbgv5qhmSU.woff2 |
| `alegreya/alegreya-cyrillic-ext-normal-400_500_700.woff2` | 20924 | `9468d87825a21f26f30f58f542659c2b282963a6022f1e3fd6c0f4c36200f9cc` | https://fonts.gstatic.com/s/alegreya/v41/4UaBrEBBsBhlBjvfkSLsx6jx4w.woff2 |
| `alegreya/alegreya-cyrillic-normal-400_500_700.woff2` | 23180 | `40774c5b9e27d70acfdcd4f332012537415b1a04ff6496f1541806a0c0d3eaf0` | https://fonts.gstatic.com/s/alegreya/v41/4UaBrEBBsBhlBjvfkSLlx6jx4w.woff2 |
| `alegreya/alegreya-greek-ext-normal-400_500_700.woff2` | 12556 | `b33230d66ac3f29a420094a78173e5cdb170dea34b034150b2cd1c5595fb305f` | https://fonts.gstatic.com/s/alegreya/v41/4UaBrEBBsBhlBjvfkSLtx6jx4w.woff2 |
| `alegreya/alegreya-greek-normal-400_500_700.woff2` | 14760 | `701419f174341b2372b122bd0fb8198c4bca1a1fed551fd33c47e53140ce75df` | https://fonts.gstatic.com/s/alegreya/v41/4UaBrEBBsBhlBjvfkSLix6jx4w.woff2 |
| `alegreya/alegreya-vietnamese-normal-400_500_700.woff2` | 12032 | `c0f8924060a4dfdf19f5d23afa897bdb1ea13f2a68f4e039b6498e17a49d8479` | https://fonts.gstatic.com/s/alegreya/v41/4UaBrEBBsBhlBjvfkSLux6jx4w.woff2 |
| `alegreya/alegreya-latin-ext-normal-400_500_700.woff2` | 37856 | `16b24f84da5ac12dc79ea1060e3fd4e299f19146f607021f81bcf0b8123fe5bd` | https://fonts.gstatic.com/s/alegreya/v41/4UaBrEBBsBhlBjvfkSLvx6jx4w.woff2 |
| `alegreya/alegreya-latin-normal-400_500_700.woff2` | 43476 | `2431eca3ed8ed66e713cf7093d170d77a083a793a5f19a615506d63770abd973` | https://fonts.gstatic.com/s/alegreya/v41/4UaBrEBBsBhlBjvfkSLhx6g.woff2 |
| `cinzel/cinzel-latin-ext-normal-500_600_700.woff2` | 14540 | `8fc2606f8ae6c569f444e138dba052d9a6e3f0657f9031796503bbb94eced600` | https://fonts.gstatic.com/s/cinzel/v26/8vIJ7ww63mVu7gt7-GT7LEc.woff2 |
| `cinzel/cinzel-latin-normal-500_600_700.woff2` | 25904 | `09941fb1c169c38fd414536b37690057fc01b3117a5c63dd6571186540c8f370` | https://fonts.gstatic.com/s/cinzel/v26/8vIJ7ww63mVu7gt79mT7.woff2 |
| `cormorantgaramond/cormorantgaramond-cyrillic-ext-italic-500.woff2` | 14828 | `7df5efb2547966c74f26a3b0b9ae5cc8d03ea2849f064258191b08c1b2e2e838` | https://fonts.gstatic.com/s/cormorantgaramond/v21/co3smX5slCNuHLi8bLeY9MK7whWMhyjYrGFEsdtdc62E6zd5wDD-hdM8Efs.woff2 |
| `cormorantgaramond/cormorantgaramond-cyrillic-italic-500.woff2` | 12704 | `05c0ceae1b682821281884a877ea9135bdeeb6e0d0eeebc79cf0a1211e494538` | https://fonts.gstatic.com/s/cormorantgaramond/v21/co3smX5slCNuHLi8bLeY9MK7whWMhyjYrGFEsdtdc62E6zd5wDD-jNM8Efs.woff2 |
| `cormorantgaramond/cormorantgaramond-vietnamese-italic-500.woff2` | 6896 | `ad2e5588e0fddf08cdf133cc1ee72afb84a9b75a246ef1665797497a5f1b14c7` | https://fonts.gstatic.com/s/cormorantgaramond/v21/co3smX5slCNuHLi8bLeY9MK7whWMhyjYrGFEsdtdc62E6zd5wDD-h9M8Efs.woff2 |
| `cormorantgaramond/cormorantgaramond-latin-ext-italic-500.woff2` | 20388 | `e4078de1cff9d0f515515d83cc4ecb8a1ddbaaa86b580bfbcee403d17980b1ed` | https://fonts.gstatic.com/s/cormorantgaramond/v21/co3smX5slCNuHLi8bLeY9MK7whWMhyjYrGFEsdtdc62E6zd5wDD-htM8Efs.woff2 |
| `cormorantgaramond/cormorantgaramond-latin-italic-500.woff2` | 23924 | `4fb55a7a6d564d428061fe12c82c896264bcc8b7f0b52840bf88e0db5b91256f` | https://fonts.gstatic.com/s/cormorantgaramond/v21/co3smX5slCNuHLi8bLeY9MK7whWMhyjYrGFEsdtdc62E6zd5wDD-iNM8.woff2 |
| `cormorantgaramond/cormorantgaramond-cyrillic-ext-normal-500_600_700.woff2` | 23416 | `a4d7cf345b8091e1d2c8c5c8fa3bd0f9bb9d00bc8988185471db398ddb5ae4c4` | https://fonts.gstatic.com/s/cormorantgaramond/v21/co3bmX5slCNuHLi8bLeY9MK7whWMhyjYpHtKgS4.woff2 |
| `cormorantgaramond/cormorantgaramond-cyrillic-normal-500_600_700.woff2` | 21168 | `017fab69b4be8ffc08ca312823327989ade6dc3d948f0afa125e12ec2e5e7ca1` | https://fonts.gstatic.com/s/cormorantgaramond/v21/co3bmX5slCNuHLi8bLeY9MK7whWMhyjYrXtKgS4.woff2 |
| `cormorantgaramond/cormorantgaramond-vietnamese-normal-500_600_700.woff2` | 11220 | `6252e819a7665ae512c2d046308a9016ada63c06d0d8f96984c4b29f6c9e1bd2` | https://fonts.gstatic.com/s/cormorantgaramond/v21/co3bmX5slCNuHLi8bLeY9MK7whWMhyjYpntKgS4.woff2 |
| `cormorantgaramond/cormorantgaramond-latin-ext-normal-500_600_700.woff2` | 33736 | `cfa9a397d86f66c5c51775a2500a712d5f632a04f0c5eca6930dfaf612d4566d` | https://fonts.gstatic.com/s/cormorantgaramond/v21/co3bmX5slCNuHLi8bLeY9MK7whWMhyjYp3tKgS4.woff2 |
| `cormorantgaramond/cormorantgaramond-latin-normal-500_600_700.woff2` | 37640 | `d80df8ff5aecd299a61549f9e29ab1ed0b9b05f4ea71d50fe978e07d5240b235` | https://fonts.gstatic.com/s/cormorantgaramond/v21/co3bmX5slCNuHLi8bLeY9MK7whWMhyjYqXtK.woff2 |
| `crimsonpro/crimsonpro-vietnamese-italic-400.woff2` | 5960 | `8f475a43b09c3f0c94819abdd07055fb92cb4b0db7aedffe710f885fa2940ca7` | https://fonts.gstatic.com/s/crimsonpro/v28/q5uSsoa5M_tv7IihmnkabAReu49Y_Bo-HVKMBi6Ue6szfNGIyQ.woff2 |
| `crimsonpro/crimsonpro-latin-ext-italic-400.woff2` | 15540 | `d567f93b8ef2fdc5e38ef0a5d673e9e7a1500fbf3fa11761a04aae2cbb763295` | https://fonts.gstatic.com/s/crimsonpro/v28/q5uSsoa5M_tv7IihmnkabAReu49Y_Bo-HVKMBi6Ue6syfNGIyQ.woff2 |
| `crimsonpro/crimsonpro-latin-italic-400.woff2` | 19104 | `1fac78d865686e4e1236e5e599f02c8afe05dd59d04344553cc45a160d53ac63` | https://fonts.gstatic.com/s/crimsonpro/v28/q5uSsoa5M_tv7IihmnkabAReu49Y_Bo-HVKMBi6Ue6s8fNE.woff2 |
| `crimsonpro/crimsonpro-vietnamese-normal-400_500_600.woff2` | 13724 | `57ca409097ca9171060947bd1ff2e87f045a7e2ff2c3e8beec9239024b6f3cca` | https://fonts.gstatic.com/s/crimsonpro/v28/q5uDsoa5M_tv7IihmnkabARUoYFoCQ.woff2 |
| `crimsonpro/crimsonpro-latin-ext-normal-400_500_600.woff2` | 37988 | `ac89a08a6e022ad4f3af961eb95474b7d8531c67ff88b40194bb3569d2d64e1d` | https://fonts.gstatic.com/s/crimsonpro/v28/q5uDsoa5M_tv7IihmnkabARVoYFoCQ.woff2 |
| `crimsonpro/crimsonpro-latin-normal-400_500_600.woff2` | 48200 | `20ce4189b9e41b3439a2a36dd63deff44b6d91182532202cb96b65521b4a3c23` | https://fonts.gstatic.com/s/crimsonpro/v28/q5uDsoa5M_tv7IihmnkabARboYE.woff2 |
| `ebgaramond/ebgaramond-cyrillic-ext-italic-400_500.woff2` | 35424 | `5a7499fae103446ed709a2aaab7dbabb13ad1841a5258c0dd5b56750067ac2f1` | https://fonts.gstatic.com/s/ebgaramond/v33/SlGWmQSNjdsmc35JDF1K5GRweDY1ZzPJ.woff2 |
| `ebgaramond/ebgaramond-cyrillic-italic-400_500.woff2` | 26520 | `640020b01622b1c76c8f4137a3f39608fa22d718e17cb3e1d972e69c755ff6e0` | https://fonts.gstatic.com/s/ebgaramond/v33/SlGWmQSNjdsmc35JDF1K5GRweD81ZzPJ.woff2 |
| `ebgaramond/ebgaramond-greek-ext-italic-400_500.woff2` | 11956 | `4caf65dfd9a97861e20565bcec00273c1e157af7eb4f6af7bd61f3462feb7e09` | https://fonts.gstatic.com/s/ebgaramond/v33/SlGWmQSNjdsmc35JDF1K5GRweDc1ZzPJ.woff2 |
| `ebgaramond/ebgaramond-greek-italic-400_500.woff2` | 19588 | `288deb73f6a27a306138997d310e4efbfba9bb623eca0829be0e4475ff164b71` | https://fonts.gstatic.com/s/ebgaramond/v33/SlGWmQSNjdsmc35JDF1K5GRweDg1ZzPJ.woff2 |
| `ebgaramond/ebgaramond-vietnamese-italic-400_500.woff2` | 11016 | `b086ea6d8bc9bc670c11015f13df0776c430b6c26a78a73b4dce9ddb423623c1` | https://fonts.gstatic.com/s/ebgaramond/v33/SlGWmQSNjdsmc35JDF1K5GRweDQ1ZzPJ.woff2 |
| `ebgaramond/ebgaramond-latin-ext-italic-400_500.woff2` | 88576 | `fa866520f8b7fb646ebc730fd0d3cbf8945db74d92f25fdd6fee486808652fdf` | https://fonts.gstatic.com/s/ebgaramond/v33/SlGWmQSNjdsmc35JDF1K5GRweDU1ZzPJ.woff2 |
| `ebgaramond/ebgaramond-latin-italic-400_500.woff2` | 47940 | `c664773f7e1d42d36326aa457becf7674236168c74cf7d74e87e5778ef7640f9` | https://fonts.gstatic.com/s/ebgaramond/v33/SlGWmQSNjdsmc35JDF1K5GRweDs1Zw.woff2 |
| `ebgaramond/ebgaramond-cyrillic-ext-normal-400_500_600.woff2` | 33948 | `7738b6004721f3d23e4e284b1055120f0ac1fd96fd01e5786b58b3042998876c` | https://fonts.gstatic.com/s/ebgaramond/v33/SlGUmQSNjdsmc35JDF1K5GR4SDktYw.woff2 |
| `ebgaramond/ebgaramond-cyrillic-normal-400_500_600.woff2` | 26024 | `197ed98b8524dd8664aefb5d5ef4ca515d2df1ef90d3f771e19cb0893b95cc2b` | https://fonts.gstatic.com/s/ebgaramond/v33/SlGUmQSNjdsmc35JDF1K5GRxSDktYw.woff2 |
| `ebgaramond/ebgaramond-greek-ext-normal-400_500_600.woff2` | 11484 | `3cd432d0dc2b756e69eea4325fd40f3515a31753445238f7fb5d349588192511` | https://fonts.gstatic.com/s/ebgaramond/v33/SlGUmQSNjdsmc35JDF1K5GR5SDktYw.woff2 |
| `ebgaramond/ebgaramond-greek-normal-400_500_600.woff2` | 19868 | `f6475b2f7530f248b5d3a0237d97dc2e1987665153dcb888fbeea3b0f9019b56` | https://fonts.gstatic.com/s/ebgaramond/v33/SlGUmQSNjdsmc35JDF1K5GR2SDktYw.woff2 |
| `ebgaramond/ebgaramond-vietnamese-normal-400_500_600.woff2` | 10952 | `af68d0b256558e0fecffabca6696d47c78902249db6bc7e1ac9964980a610a77` | https://fonts.gstatic.com/s/ebgaramond/v33/SlGUmQSNjdsmc35JDF1K5GR6SDktYw.woff2 |
| `ebgaramond/ebgaramond-latin-ext-normal-400_500_600.woff2` | 113928 | `f8d3fa06e20989a938972165406a1b731cdc7fe33ff2b0b6798c75aa63709901` | https://fonts.gstatic.com/s/ebgaramond/v33/SlGUmQSNjdsmc35JDF1K5GR7SDktYw.woff2 |
| `ebgaramond/ebgaramond-latin-normal-400_500_600.woff2` | 44336 | `88603384163d301aebd5bd769832a8bfe3c9004ec24178417b9817f0ad32c63b` | https://fonts.gstatic.com/s/ebgaramond/v33/SlGUmQSNjdsmc35JDF1K5GR1SDk.woff2 |
| `gentiumbookplus/gentiumbookplus-cyrillic-ext-italic-400.woff2` | 27836 | `afd286ffe727d5352cbfce6cb1b58630dbe7706bb9146387e3b837db6bc16228` | https://fonts.gstatic.com/s/gentiumbookplus/v1/vEFN2-RHBgUK5fbjKxRpbBtJPyRpocKdT7zmqfPV.woff2 |
| `gentiumbookplus/gentiumbookplus-cyrillic-italic-400.woff2` | 17916 | `fda4aaf556dd0b6ba2611100cf27b3f67480c7a93747baf022c24ef5e888b47d` | https://fonts.gstatic.com/s/gentiumbookplus/v1/vEFN2-RHBgUK5fbjKxRpbBtJPyRpocKdT7XmqfPV.woff2 |
| `gentiumbookplus/gentiumbookplus-greek-ext-italic-400.woff2` | 9416 | `fd831d285c3d0da6891a7ec460d4a9b05791cda2cf91beae0d1362b9029a6c32` | https://fonts.gstatic.com/s/gentiumbookplus/v1/vEFN2-RHBgUK5fbjKxRpbBtJPyRpocKdT73mqfPV.woff2 |
| `gentiumbookplus/gentiumbookplus-greek-italic-400.woff2` | 18168 | `da8564415fbeac7e39ae174810f3fe5139373b9624b6f7008c0315737afe9614` | https://fonts.gstatic.com/s/gentiumbookplus/v1/vEFN2-RHBgUK5fbjKxRpbBtJPyRpocKdT7LmqfPV.woff2 |
| `gentiumbookplus/gentiumbookplus-vietnamese-italic-400.woff2` | 8616 | `26d7c0bcb4a1b415d10982455bfcab2af34e3110cf508db53b0ee355385f86ec` | https://fonts.gstatic.com/s/gentiumbookplus/v1/vEFN2-RHBgUK5fbjKxRpbBtJPyRpocKdT77mqfPV.woff2 |
| `gentiumbookplus/gentiumbookplus-latin-ext-italic-400.woff2` | 65080 | `eddfadc54270eb9bee9ca8a1c879e9352748a38c1ecf46513b03bf16b377f532` | https://fonts.gstatic.com/s/gentiumbookplus/v1/vEFN2-RHBgUK5fbjKxRpbBtJPyRpocKdT7_mqfPV.woff2 |
| `gentiumbookplus/gentiumbookplus-latin-italic-400.woff2` | 24588 | `daa214002d1aa0ce6fbe72c495542a2d321b51172565e2e9508a3b5e064fcf6c` | https://fonts.gstatic.com/s/gentiumbookplus/v1/vEFN2-RHBgUK5fbjKxRpbBtJPyRpocKdT7HmqQ.woff2 |
| `gentiumbookplus/gentiumbookplus-cyrillic-ext-normal-400.woff2` | 25400 | `41a65c3e2cba31e03ecade3d142d6ee1f70ce56d41cf873f49f397c9552d3cbf` | https://fonts.gstatic.com/s/gentiumbookplus/v1/vEFL2-RHBgUK5fbjKxRpbBtJPyRpocKVf7P-rQ.woff2 |
| `gentiumbookplus/gentiumbookplus-cyrillic-normal-400.woff2` | 16416 | `0d471b9f0cead2529382e5a9e030cc66f3ee317070517e54fcf89544d6b74d1c` | https://fonts.gstatic.com/s/gentiumbookplus/v1/vEFL2-RHBgUK5fbjKxRpbBtJPyRpocKcf7P-rQ.woff2 |
| `gentiumbookplus/gentiumbookplus-greek-ext-normal-400.woff2` | 9356 | `f4cbbee8404f7275cdece60d170d787d693df853452ef43a7b504d73eca2d658` | https://fonts.gstatic.com/s/gentiumbookplus/v1/vEFL2-RHBgUK5fbjKxRpbBtJPyRpocKUf7P-rQ.woff2 |
| `gentiumbookplus/gentiumbookplus-greek-normal-400.woff2` | 18168 | `cba273ba7a0fbe810e3531f5cc62fd4e963da7c5d32b4981c3f30fe562aea343` | https://fonts.gstatic.com/s/gentiumbookplus/v1/vEFL2-RHBgUK5fbjKxRpbBtJPyRpocKbf7P-rQ.woff2 |
| `gentiumbookplus/gentiumbookplus-vietnamese-normal-400.woff2` | 8176 | `96e7b0ca7fe577e75f8d35a59121d77cf0270ceffeafeb5971e32fc8eaa73a0c` | https://fonts.gstatic.com/s/gentiumbookplus/v1/vEFL2-RHBgUK5fbjKxRpbBtJPyRpocKXf7P-rQ.woff2 |
| `gentiumbookplus/gentiumbookplus-latin-ext-normal-400.woff2` | 57824 | `46b8923c77eceb874e1b6a28ce08d56293641382ea0382f7043139bfff8f2383` | https://fonts.gstatic.com/s/gentiumbookplus/v1/vEFL2-RHBgUK5fbjKxRpbBtJPyRpocKWf7P-rQ.woff2 |
| `gentiumbookplus/gentiumbookplus-latin-normal-400.woff2` | 21564 | `dd5d2902dac9c11d3acc42b0e54a74b4f2db9bd4a7d6872c23338f70df29ca7e` | https://fonts.gstatic.com/s/gentiumbookplus/v1/vEFL2-RHBgUK5fbjKxRpbBtJPyRpocKYf7M.woff2 |
| `gentiumbookplus/gentiumbookplus-cyrillic-ext-normal-700.woff2` | 24916 | `e4c1d3f7d8841ccf51caa8ca89a003b03fe00b6fd691c517967a3f17c3d805f1` | https://fonts.gstatic.com/s/gentiumbookplus/v1/vEFO2-RHBgUK5fbjKxRpbBtJPyRpocojWqbMjM7sfA.woff2 |
| `gentiumbookplus/gentiumbookplus-cyrillic-normal-700.woff2` | 16388 | `f41e5530c35167124dc55ab155d8b99a60facf80f83954dd2d35aadd80c27d87` | https://fonts.gstatic.com/s/gentiumbookplus/v1/vEFO2-RHBgUK5fbjKxRpbBtJPyRpocojWqbFjM7sfA.woff2 |
| `gentiumbookplus/gentiumbookplus-greek-ext-normal-700.woff2` | 9376 | `d104ae417e075f91963b872de09eb31123ca0b96900f6b66e7e71344d9336d4b` | https://fonts.gstatic.com/s/gentiumbookplus/v1/vEFO2-RHBgUK5fbjKxRpbBtJPyRpocojWqbNjM7sfA.woff2 |
| `gentiumbookplus/gentiumbookplus-greek-normal-700.woff2` | 18520 | `724dc67b98be2894401d21df2b8bf578d78187ca3f90f60ec95861e7059d441a` | https://fonts.gstatic.com/s/gentiumbookplus/v1/vEFO2-RHBgUK5fbjKxRpbBtJPyRpocojWqbCjM7sfA.woff2 |
| `gentiumbookplus/gentiumbookplus-vietnamese-normal-700.woff2` | 8076 | `347bdf224c7e33c0f3502f76a509960f72feb88f15750ab860db0e07a59faf93` | https://fonts.gstatic.com/s/gentiumbookplus/v1/vEFO2-RHBgUK5fbjKxRpbBtJPyRpocojWqbOjM7sfA.woff2 |
| `gentiumbookplus/gentiumbookplus-latin-ext-normal-700.woff2` | 57264 | `001e63c267c9884f95d7783bf1674eae74799d269240e13139a6b4cdf9f2924d` | https://fonts.gstatic.com/s/gentiumbookplus/v1/vEFO2-RHBgUK5fbjKxRpbBtJPyRpocojWqbPjM7sfA.woff2 |
| `gentiumbookplus/gentiumbookplus-latin-normal-700.woff2` | 21536 | `b151cf211e3c03b3eac0ef3a4e94c44aa67096f9e7148cabfb9e9f8a0017eb33` | https://fonts.gstatic.com/s/gentiumbookplus/v1/vEFO2-RHBgUK5fbjKxRpbBtJPyRpocojWqbBjM4.woff2 |
| `ibmplexmono/ibmplexmono-cyrillic-ext-normal-400.woff2` | 6912 | `f8c22ec1804bd6966b70f43ac7c327025645b4c09597117fca2a5a6c750106fe` | https://fonts.gstatic.com/s/ibmplexmono/v20/-F63fjptAgt5VM-kVkqdyU8n1iIq129k.woff2 |
| `ibmplexmono/ibmplexmono-cyrillic-normal-400.woff2` | 8356 | `7635422bd10ddbbcb0e0caa1154b928298f5c8319b8c00b30978d4395f4783ce` | https://fonts.gstatic.com/s/ibmplexmono/v20/-F63fjptAgt5VM-kVkqdyU8n1isq129k.woff2 |
| `ibmplexmono/ibmplexmono-vietnamese-normal-400.woff2` | 5868 | `62632b6375305e70ddcafdd895218e6ae41a184fcd280a69c739460604ca00a9` | https://fonts.gstatic.com/s/ibmplexmono/v20/-F63fjptAgt5VM-kVkqdyU8n1iAq129k.woff2 |
| `ibmplexmono/ibmplexmono-latin-ext-normal-400.woff2` | 13348 | `6bc0f226a5b7884a8170e3f62c63d7675609d4631bdc5931b5cdab81821f00eb` | https://fonts.gstatic.com/s/ibmplexmono/v20/-F63fjptAgt5VM-kVkqdyU8n1iEq129k.woff2 |
| `ibmplexmono/ibmplexmono-latin-normal-400.woff2` | 14708 | `08949f728dc52d528e69b1667d15c89a5686a4ee9a296ff90983985f99c380f7` | https://fonts.gstatic.com/s/ibmplexmono/v20/-F63fjptAgt5VM-kVkqdyU8n1i8q1w.woff2 |
| `ibmplexmono/ibmplexmono-cyrillic-ext-normal-500.woff2` | 6972 | `3febe5c7f22e4b07b4552738673c3dbe8bced2dc5f48b866edf7ccd9552d109a` | https://fonts.gstatic.com/s/ibmplexmono/v20/-F6qfjptAgt5VM-kVkqdyU8n3twJwl1FgtIU.woff2 |
| `ibmplexmono/ibmplexmono-cyrillic-normal-500.woff2` | 8460 | `1d89462e86cb8e87e7e9d6f6635605bd7c3081baca6caaecee84916bf7b60edc` | https://fonts.gstatic.com/s/ibmplexmono/v20/-F6qfjptAgt5VM-kVkqdyU8n3twJwlRFgtIU.woff2 |
| `ibmplexmono/ibmplexmono-vietnamese-normal-500.woff2` | 6040 | `781633d95de88040fb77141d1e65d928c87c0144691fbc74da5a64d137a7e910` | https://fonts.gstatic.com/s/ibmplexmono/v20/-F6qfjptAgt5VM-kVkqdyU8n3twJwl9FgtIU.woff2 |
| `ibmplexmono/ibmplexmono-latin-ext-normal-500.woff2` | 13432 | `6bb06407c97584b0867a959e05e8874693bfeb8c317de190811c51598f2d99ea` | https://fonts.gstatic.com/s/ibmplexmono/v20/-F6qfjptAgt5VM-kVkqdyU8n3twJwl5FgtIU.woff2 |
| `ibmplexmono/ibmplexmono-latin-normal-500.woff2` | 14888 | `01d285447409c8a588692162439a038b8cbd7871309ee20267b0d2d91c6e8e22` | https://fonts.gstatic.com/s/ibmplexmono/v20/-F6qfjptAgt5VM-kVkqdyU8n3twJwlBFgg.woff2 |
| `inter/inter-cyrillic-ext-normal-400_500_600_700.woff2` | 25960 | `ca157063339ac4ad418f214f3abfed119b0798ab4d377386ce5c9e5a7a435ebd` | https://fonts.gstatic.com/s/inter/v20/UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa2JL7SUc.woff2 |
| `inter/inter-cyrillic-normal-400_500_600_700.woff2` | 18748 | `71d5ee93cc1e9f1d520a3a8b66456de18c7879d8df09d57fcd2eaff75fef0075` | https://fonts.gstatic.com/s/inter/v20/UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa0ZL7SUc.woff2 |
| `inter/inter-greek-ext-normal-400_500_600_700.woff2` | 11232 | `6e9e020a25f9b56d418f2c085b1d3c09725a4da23fe693a5b463064606732190` | https://fonts.gstatic.com/s/inter/v20/UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa2ZL7SUc.woff2 |
| `inter/inter-greek-normal-400_500_600_700.woff2` | 18996 | `1be3448e292fbf05ffe176fe1e43f135013d50b1e7d324ad1a558f623d3bb6f6` | https://fonts.gstatic.com/s/inter/v20/UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa1pL7SUc.woff2 |
| `inter/inter-vietnamese-normal-400_500_600_700.woff2` | 10252 | `5c66f9e07e90c6d4ac4922cc68d60de26c17b1858e677fb5e603fce3952b3ff2` | https://fonts.gstatic.com/s/inter/v20/UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa2pL7SUc.woff2 |
| `inter/inter-latin-ext-normal-400_500_600_700.woff2` | 85068 | `34b9c504cab7a73e37b746343a449132e56cf7b5481af2cb81dc74dcff25c956` | https://fonts.gstatic.com/s/inter/v20/UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa25L7SUc.woff2 |
| `inter/inter-latin-normal-400_500_600_700.woff2` | 48256 | `3100e775e8616cd2611beecfa23a4263d7037586789b43f035236a2e6fbd4c62` | https://fonts.gstatic.com/s/inter/v20/UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa1ZL7.woff2 |
| `karla/karla-latin-ext-italic-400.woff2` | 7268 | `71650e0826228327d31f35c3e590fa95ad2298d896daf6a84c95014b2cfff8e0` | https://fonts.gstatic.com/s/karla/v33/qkBKXvYC6trAT7RQNNK2EG7SIwPWMNlCV3lGb7PnGw.woff2 |
| `karla/karla-latin-italic-400.woff2` | 13484 | `3de0e923c67c125d772e2788f708b483e46d3d653da27c2a18aac857464bde44` | https://fonts.gstatic.com/s/karla/v33/qkBKXvYC6trAT7RQNNK2EG7SIwPWMNlCV3lIb7M.woff2 |
| `karla/karla-latin-ext-normal-400_500_600_700.woff2` | 11956 | `86844b3e23c7d2a62485d23d6ea6e5cedf49d913884dfa64a7028ad2e1064dfe` | https://fonts.gstatic.com/s/karla/v33/qkB9XvYC6trAT55ZBi1ueQVIjQTD-JrIH2G7nytkHRyQ8p4wUjm6bnEr.woff2 |
| `karla/karla-latin-normal-400_500_600_700.woff2` | 24320 | `3b1eb09a53fd7b26c107b099b3da5fb2ac90b77297cb3ad713a7b40438ae718b` | https://fonts.gstatic.com/s/karla/v33/qkB9XvYC6trAT55ZBi1ueQVIjQTD-JrIH2G7nytkHRyQ8p4wUje6bg.woff2 |
| `librebaskerville/librebaskerville-latin-ext-italic-400.woff2` | 23036 | `3874c62309273fb7aea1b2cd50345557940b621b93af608538a3e6a7c6dcc31b` | https://fonts.gstatic.com/s/librebaskerville/v24/kmKWZrc3Hgbbcjq75U4uslyuy4kn0qNccR04_RUJeby2OU36SjNDlufifQ.woff2 |
| `librebaskerville/librebaskerville-latin-italic-400.woff2` | 21564 | `efb7e5f4376a557314f5bb9f5197ef837d86c0ab38e1a50a0ff5c60c3400c629` | https://fonts.gstatic.com/s/librebaskerville/v24/kmKWZrc3Hgbbcjq75U4uslyuy4kn0qNccR04_RUJeby2OU36SjNNluc.woff2 |
| `librebaskerville/librebaskerville-latin-ext-normal-400_700.woff2` | 35468 | `8f7537ce3a6c1c0d0e93a9530432df13953312d378713a059e9a6cf0d0cde8b9` | https://fonts.gstatic.com/s/librebaskerville/v24/kmKnZrc3Hgbbcjq75U4uslyuy4kn0qNXaxMICA.woff2 |
| `librebaskerville/librebaskerville-latin-normal-400_700.woff2` | 33872 | `22219fb90e3b9bd28debd1825fe8d9a0154a0e31f8b3fa601ac1a0a5aa5e6d1b` | https://fonts.gstatic.com/s/librebaskerville/v24/kmKnZrc3Hgbbcjq75U4uslyuy4kn0qNZaxM.woff2 |
| `librecaslontext/librecaslontext-latin-ext-italic-400.woff2` | 15208 | `baf1456926e5efffc209979e4744c39ced7a5979e7187f5b1f9e4bb23a5fbe1b` | https://fonts.gstatic.com/s/librecaslontext/v5/DdT678IGsGw1aF1JU10PUbTvNNaDMfq95-5DGiO1.woff2 |
| `librecaslontext/librecaslontext-latin-italic-400.woff2` | 28020 | `20eac03c053229ce982a337fce41f12e42e18d33c4e29d8e89188ef4fa970425` | https://fonts.gstatic.com/s/librecaslontext/v5/DdT678IGsGw1aF1JU10PUbTvNNaDMfq95-BDGg.woff2 |
| `librecaslontext/librecaslontext-latin-ext-normal-400.woff2` | 14308 | `1b7053f56e3ae7f7527b08be8bf69ebd0a2a9663b98d88f572e07981a37a7aad` | https://fonts.gstatic.com/s/librecaslontext/v5/DdT878IGsGw1aF1JU10PUbTvNNaDMfq21-JbHg.woff2 |
| `librecaslontext/librecaslontext-latin-normal-400.woff2` | 24972 | `29310efc1007f608549e29ff78fa5ce8dffe0c1aa82c21b082d1de9dfc7334f0` | https://fonts.gstatic.com/s/librecaslontext/v5/DdT878IGsGw1aF1JU10PUbTvNNaDMfq41-I.woff2 |
| `librecaslontext/librecaslontext-latin-ext-normal-700.woff2` | 14288 | `507327bd415523f851809be56821c3797fdb3a5e8300d96c4cc7a444c6efb9fa` | https://fonts.gstatic.com/s/librecaslontext/v5/DdT578IGsGw1aF1JU10PUbTvNNaDMfID8vdqPx6Msg.woff2 |
| `librecaslontext/librecaslontext-latin-normal-700.woff2` | 25260 | `2819c345e64c715cc4235a5e9c3576351d28b4c0bbbeb934fcbd50ceab0406a0` | https://fonts.gstatic.com/s/librecaslontext/v5/DdT578IGsGw1aF1JU10PUbTvNNaDMfID8vdkPx4.woff2 |
| `literata/literata-cyrillic-ext-italic-400_500.woff2` | 16232 | `e82b185e364c280300a247fe7949691b299f4f9baf61b37c7b778cc85dfaa2f5` | https://fonts.gstatic.com/s/literata/v40/or3NQ6P12-iJxAIgLYT1PLs1a-t7PU0AbeE9KPxYzNiCp1OUedn8VrLmQ0iSh8g.woff2 |
| `literata/literata-cyrillic-italic-400_500.woff2` | 48828 | `55a5eae3905de419effe79dc973f4afa59da2bc76216d7067b78ddb22ca7eff8` | https://fonts.gstatic.com/s/literata/v40/or3NQ6P12-iJxAIgLYT1PLs1a-t7PU0AbeE9KPxYzNiCp1OUedn8VrLmSkiSh8g.woff2 |
| `literata/literata-greek-ext-italic-400_500.woff2` | 20364 | `55033eba2c90554f80a4d64251083e855b3a2e5f60de8b5d76262cd0f991a8dc` | https://fonts.gstatic.com/s/literata/v40/or3NQ6P12-iJxAIgLYT1PLs1a-t7PU0AbeE9KPxYzNiCp1OUedn8VrLmQkiSh8g.woff2 |
| `literata/literata-greek-italic-400_500.woff2` | 32852 | `2369f695838b8b03237e19e559bdc09f1f61748671d6a39736ae1547aefd09a8` | https://fonts.gstatic.com/s/literata/v40/or3NQ6P12-iJxAIgLYT1PLs1a-t7PU0AbeE9KPxYzNiCp1OUedn8VrLmTUiSh8g.woff2 |
| `literata/literata-vietnamese-italic-400_500.woff2` | 17444 | `0b5c779e32fa7f77b54ddec6ad4ced56a9aba3912ac8ffbe3fb15b9151996fc9` | https://fonts.gstatic.com/s/literata/v40/or3NQ6P12-iJxAIgLYT1PLs1a-t7PU0AbeE9KPxYzNiCp1OUedn8VrLmQUiSh8g.woff2 |
| `literata/literata-latin-ext-italic-400_500.woff2` | 71460 | `265ad511d5de5b7d3641283bd4a3153e41ea45d714237d1af5bf86faa138af31` | https://fonts.gstatic.com/s/literata/v40/or3NQ6P12-iJxAIgLYT1PLs1a-t7PU0AbeE9KPxYzNiCp1OUedn8VrLmQEiSh8g.woff2 |
| `literata/literata-latin-italic-400_500.woff2` | 88756 | `88716d1d508846fb4152ee7f7e05b034b334c84206322efd828402e9a18d9265` | https://fonts.gstatic.com/s/literata/v40/or3NQ6P12-iJxAIgLYT1PLs1a-t7PU0AbeE9KPxYzNiCp1OUedn8VrLmTkiS.woff2 |
| `literata/literata-cyrillic-ext-normal-400_500_600_700.woff2` | 16548 | `e7dd3038c6f29995387cc89858e3b073eb55fd060c05c277f390334d0bdbe8ac` | https://fonts.gstatic.com/s/literata/v40/or3PQ6P12-iJxAIgLa78DkTtAoDhk0oVpaK3YLanFLHpPf2TbLi4J_zWTFCW.woff2 |
| `literata/literata-cyrillic-normal-400_500_600_700.woff2` | 48068 | `9e1faecc45e112755363617c4963371d53b66b409f2ca626e57e7d9cd4b9bd06` | https://fonts.gstatic.com/s/literata/v40/or3PQ6P12-iJxAIgLa78DkTtAoDhk0oVpaK3YLanFLHpPf2TbLi4J_XWTFCW.woff2 |
| `literata/literata-greek-ext-normal-400_500_600_700.woff2` | 18512 | `1e19fc86642ab4a19277961e9bc47a844e802613ca47190f36ed856bdcbd48f6` | https://fonts.gstatic.com/s/literata/v40/or3PQ6P12-iJxAIgLa78DkTtAoDhk0oVpaK3YLanFLHpPf2TbLi4J_3WTFCW.woff2 |
| `literata/literata-greek-normal-400_500_600_700.woff2` | 32004 | `440c36e0fc081d064a111fac7eefbc5b8e0f9bc5ee1e108609b327b6936482d5` | https://fonts.gstatic.com/s/literata/v40/or3PQ6P12-iJxAIgLa78DkTtAoDhk0oVpaK3YLanFLHpPf2TbLi4J_LWTFCW.woff2 |
| `literata/literata-vietnamese-normal-400_500_600_700.woff2` | 17792 | `401a15e7e8161680a42a07e93b8a8169cd7a312b1511af89352ef135ef5eb30f` | https://fonts.gstatic.com/s/literata/v40/or3PQ6P12-iJxAIgLa78DkTtAoDhk0oVpaK3YLanFLHpPf2TbLi4J_7WTFCW.woff2 |
| `literata/literata-latin-ext-normal-400_500_600_700.woff2` | 70804 | `334990a82ce173e5169f5f0946c679f7d8c1ee8608eb29b56f85284802c712c9` | https://fonts.gstatic.com/s/literata/v40/or3PQ6P12-iJxAIgLa78DkTtAoDhk0oVpaK3YLanFLHpPf2TbLi4J__WTFCW.woff2 |
| `literata/literata-latin-normal-400_500_600_700.woff2` | 85672 | `7478e1920209e51dcc235d151d2056a0a6e3c54b4436f7030d256f231fe09b58` | https://fonts.gstatic.com/s/literata/v40/or3PQ6P12-iJxAIgLa78DkTtAoDhk0oVpaK3YLanFLHpPf2TbLi4J_HWTA.woff2 |
| `lora/lora-cyrillic-ext-italic-400.woff2` | 14432 | `ffe99c49959dea073fcf7c4d1703d944fcf0ac07282ddd382b212ef22a9b0649` | https://fonts.gstatic.com/s/lora/v37/0QI8MX1D_JOuMw_hLdO6T2wV9KnW-MoFoqJ2nOeZ.woff2 |
| `lora/lora-cyrillic-italic-400.woff2` | 12512 | `aaeb039ba0ecdbc75108a6f66ee9f6745315412de78a4061cc90365b513fc4a3` | https://fonts.gstatic.com/s/lora/v37/0QI8MX1D_JOuMw_hLdO6T2wV9KnW-MoFoqt2nOeZ.woff2 |
| `lora/lora-math-italic-400.woff2` | 17608 | `d6a5c00176ed3a371a691afa4e3fd398ba5a61182bf2cc39bef35f05fcf9b18c` | https://fonts.gstatic.com/s/lora/v37/0QI8MX1D_JOuMw_hLdO6T2wV9KnW-MoFotN2nOeZ.woff2 |
| `lora/lora-symbols-italic-400.woff2` | 10520 | `2877d988532ba8d11f1529ab2b1e8bf871268c57c65ddeaedc060a7299c3f12e` | https://fonts.gstatic.com/s/lora/v37/0QI8MX1D_JOuMw_hLdO6T2wV9KnW-MoFosF2nOeZ.woff2 |
| `lora/lora-vietnamese-italic-400.woff2` | 5536 | `a506cef75e0506008fa1d8d34bc1a6eac5e7a2823ae8560c8344f1592a8f01d9` | https://fonts.gstatic.com/s/lora/v37/0QI8MX1D_JOuMw_hLdO6T2wV9KnW-MoFoqB2nOeZ.woff2 |
| `lora/lora-latin-ext-italic-400.woff2` | 12460 | `3bb65e234cd07a69127592cafd08ce4242a1a4ace24dcc4c466881693fc74867` | https://fonts.gstatic.com/s/lora/v37/0QI8MX1D_JOuMw_hLdO6T2wV9KnW-MoFoqF2nOeZ.woff2 |
| `lora/lora-latin-italic-400.woff2` | 22756 | `723cc14fe86bc9fadb2f5f34efb421d246edb240a18d2a7828d2edc041d79996` | https://fonts.gstatic.com/s/lora/v37/0QI8MX1D_JOuMw_hLdO6T2wV9KnW-MoFoq92nA.woff2 |
| `lora/lora-cyrillic-ext-normal-400_500_600.woff2` | 23636 | `0e523e4bc3c6308f002a3208ea2990cb4f64282d4fbb67c12f5726d13b66eef6` | https://fonts.gstatic.com/s/lora/v37/0QIvMX1D_JOuMwf7I-NP.woff2 |
| `lora/lora-cyrillic-normal-400_500_600.woff2` | 21232 | `c57d9ca3bd42e6bc093badc7744dd2059a78f66a3a4dc6ca40574480c870f553` | https://fonts.gstatic.com/s/lora/v37/0QIvMX1D_JOuMw77I-NP.woff2 |
| `lora/lora-math-normal-400_500_600.woff2` | 29240 | `a8c4cb778ab6202d22bdea2ccc8d7e7caf802cfe0a7ce37df7b212f82341468f` | https://fonts.gstatic.com/s/lora/v37/0QIvMX1D_JOuM3b7I-NP.woff2 |
| `lora/lora-symbols-normal-400_500_600.woff2` | 17248 | `2df52199eac56e2ec7a735e609bb151bdab79422c3e73948f4b6580c66bb5a50` | https://fonts.gstatic.com/s/lora/v37/0QIvMX1D_JOuM2T7I-NP.woff2 |
| `lora/lora-vietnamese-normal-400_500_600.woff2` | 8992 | `98c22de85f6e83bcd6ae1a443e12e256fbc8de7142bec4f76b059f8ff9c2797e` | https://fonts.gstatic.com/s/lora/v37/0QIvMX1D_JOuMwX7I-NP.woff2 |
| `lora/lora-latin-ext-normal-400_500_600.woff2` | 20088 | `2a2d9c22c9863086a23f5013fede1428585321812b25f2662542c39d02967c5e` | https://fonts.gstatic.com/s/lora/v37/0QIvMX1D_JOuMwT7I-NP.woff2 |
| `lora/lora-latin-normal-400_500_600.woff2` | 37788 | `ddb8c66035104e233fc024669183aad3738b6daa16deee2ebb1241bd0f98ace1` | https://fonts.gstatic.com/s/lora/v37/0QIvMX1D_JOuMwr7Iw.woff2 |
| `merriweather/merriweather-cyrillic-ext-italic-400.woff2` | 21212 | `fb949bd9d31fcd70eb1808d14a41bda8f7045c58be5bee3b9d984600bb6ffabc` | https://fonts.gstatic.com/s/merriweather/v33/u-4B0qyriQwlOrhSvowK_l5-eTxCVx0ZbwLvKH2Gk9hLmp0v5yA-xXPqCzLvPee1XYk_XSf-FmTCUG36AvHqYQ.woff2 |
| `merriweather/merriweather-cyrillic-italic-400.woff2` | 27592 | `eebc9ffab88fde9ed42d37d671758db5eb7a79d13bc151ea82d8f94cc21723e2` | https://fonts.gstatic.com/s/merriweather/v33/u-4B0qyriQwlOrhSvowK_l5-eTxCVx0ZbwLvKH2Gk9hLmp0v5yA-xXPqCzLvPee1XYk_XSf-FmTCUG3zAvHqYQ.woff2 |
| `merriweather/merriweather-vietnamese-italic-400.woff2` | 7308 | `86836c92783e67552a95910694ca7da5ba5d0c305fef84b6ef16c4b803906989` | https://fonts.gstatic.com/s/merriweather/v33/u-4B0qyriQwlOrhSvowK_l5-eTxCVx0ZbwLvKH2Gk9hLmp0v5yA-xXPqCzLvPee1XYk_XSf-FmTCUG34AvHqYQ.woff2 |
| `merriweather/merriweather-latin-ext-italic-400.woff2` | 44924 | `ac83208e33a7c529dcb22b5f72951bab1e129db035176a584c8f5d68597e6098` | https://fonts.gstatic.com/s/merriweather/v33/u-4B0qyriQwlOrhSvowK_l5-eTxCVx0ZbwLvKH2Gk9hLmp0v5yA-xXPqCzLvPee1XYk_XSf-FmTCUG35AvHqYQ.woff2 |
| `merriweather/merriweather-latin-italic-400.woff2` | 51836 | `051559ee0644cd647c8f654cffea1d1a5ce601e573af21d0984528563fb476f6` | https://fonts.gstatic.com/s/merriweather/v33/u-4B0qyriQwlOrhSvowK_l5-eTxCVx0ZbwLvKH2Gk9hLmp0v5yA-xXPqCzLvPee1XYk_XSf-FmTCUG33AvE.woff2 |
| `merriweather/merriweather-cyrillic-ext-normal-400_700_900.woff2` | 33596 | `d1dfcd6602180d56b9ffcf303019734aa6bd04ce1398bb3ac94c9213709ddfc0` | https://fonts.gstatic.com/s/merriweather/v33/u-4e0qyriQwlOrhSvowK_l5UcA6zuSYEqOzpPe3HOZJ5eX1WtLaQwmYiSeqnJ-mFqA.woff2 |
| `merriweather/merriweather-cyrillic-normal-400_700_900.woff2` | 51808 | `03b67ec731db4d4dac223a5cb1c534559ebdb4497e7a76928df7f7de2dc8b4b1` | https://fonts.gstatic.com/s/merriweather/v33/u-4e0qyriQwlOrhSvowK_l5UcA6zuSYEqOzpPe3HOZJ5eX1WtLaQwmYiSequJ-mFqA.woff2 |
| `merriweather/merriweather-vietnamese-normal-400_700_900.woff2` | 10956 | `f314b5c12e53c5daca50a723a4d33826182f29bf7e3ebb6166b0b2864b01863f` | https://fonts.gstatic.com/s/merriweather/v33/u-4e0qyriQwlOrhSvowK_l5UcA6zuSYEqOzpPe3HOZJ5eX1WtLaQwmYiSeqlJ-mFqA.woff2 |
| `merriweather/merriweather-latin-ext-normal-400_700_900.woff2` | 74960 | `8ca0880997847953a13964d6769b6712c57aa2dc2f881f4e6e805719791daed8` | https://fonts.gstatic.com/s/merriweather/v33/u-4e0qyriQwlOrhSvowK_l5UcA6zuSYEqOzpPe3HOZJ5eX1WtLaQwmYiSeqkJ-mFqA.woff2 |
| `merriweather/merriweather-latin-normal-400_700_900.woff2` | 97548 | `4fbe8dd9c23b1fd62a988bb8a69b8e692d810f773d9ef6ebca2ba2760c7b11ee` | https://fonts.gstatic.com/s/merriweather/v33/u-4e0qyriQwlOrhSvowK_l5UcA6zuSYEqOzpPe3HOZJ5eX1WtLaQwmYiSeqqJ-k.woff2 |
| `montserrat/montserrat-cyrillic-ext-normal-500_600_700.woff2` | 26368 | `0f7f5f2fbb4eae126790fe6f01659ab3ee0806e8038a941908e893020569f51a` | https://fonts.gstatic.com/s/montserrat/v31/JTUSjIg1_i6t8kCHKm459WRhyzbi.woff2 |
| `montserrat/montserrat-cyrillic-normal-500_600_700.woff2` | 23828 | `a187b077090fe8ae3fd2d7496aabbeae604819c718a282e0afc92df72b450766` | https://fonts.gstatic.com/s/montserrat/v31/JTUSjIg1_i6t8kCHKm459W1hyzbi.woff2 |
| `montserrat/montserrat-vietnamese-normal-500_600_700.woff2` | 12928 | `26b2403f995ed65fb49037a6498c074d3ec3c36031a69fc368c4c2180e2c01fa` | https://fonts.gstatic.com/s/montserrat/v31/JTUSjIg1_i6t8kCHKm459WZhyzbi.woff2 |
| `montserrat/montserrat-latin-ext-normal-500_600_700.woff2` | 70688 | `54d9a78b7ff60b689ad9f3017ffac8547b5d871afec733f6c1c3ae36577ee504` | https://fonts.gstatic.com/s/montserrat/v31/JTUSjIg1_i6t8kCHKm459Wdhyzbi.woff2 |
| `montserrat/montserrat-latin-normal-500_600_700.woff2` | 37956 | `06b16db7a969135d48d38c49183be7fb88d4452e2a3011957c7851941f4e4879` | https://fonts.gstatic.com/s/montserrat/v31/JTUSjIg1_i6t8kCHKm459Wlhyw.woff2 |
| `newsreader/newsreader-vietnamese-italic-400_500.woff2` | 27904 | `0c22099dbcb30110e74c393b51e00018b9b5d7d224a1a5324d9701b3a8266bb3` | https://fonts.gstatic.com/s/newsreader/v26/cY9CfjOCX1hbuyalUrK439vCgYhCFpY.woff2 |
| `newsreader/newsreader-latin-ext-italic-400_500.woff2` | 95540 | `bb24f6648f75d909eb74535916015c97ef72a1344e532ec7bbaf3f80eb6f389f` | https://fonts.gstatic.com/s/newsreader/v26/cY9CfjOCX1hbuyalUrK439vCgIhCFpY.woff2 |
| `newsreader/newsreader-latin-italic-400_500.woff2` | 146872 | `5dfcd10d24af8c82927ba57f7983dd997f7b200594c09c35a1b1ed9fc4597506` | https://fonts.gstatic.com/s/newsreader/v26/cY9CfjOCX1hbuyalUrK439vCjohC.woff2 |
| `newsreader/newsreader-vietnamese-normal-400_500_600.woff2` | 27248 | `6d0543f06b9d5393afe5baaeb040817e85af372bf5609d5d55746b1eb56b4010` | https://fonts.gstatic.com/s/newsreader/v26/cY9AfjOCX1hbuyalUrK439HyjJBG.woff2 |
| `newsreader/newsreader-latin-ext-normal-400_500_600.woff2` | 86608 | `45683de03de37187604102316c0b42c0cb2d8dc9c4140a20ad471c3148cc1278` | https://fonts.gstatic.com/s/newsreader/v26/cY9AfjOCX1hbuyalUrK439DyjJBG.woff2 |
| `newsreader/newsreader-latin-normal-400_500_600.woff2` | 132000 | `6e4f2958c3a7c4a80acde4e5a679abe7e01bc1e30b92be3c7a8b696ef401d101` | https://fonts.gstatic.com/s/newsreader/v26/cY9AfjOCX1hbuyalUrK4397yjA.woff2 |
| `oswald/oswald-cyrillic-ext-normal-500_600.woff2` | 13964 | `fd48ff70d399cc905ec878993b1a72b6c0a4863c46118ec413e01e1fdc3127c3` | https://fonts.gstatic.com/s/oswald/v57/TK3IWkUHHAIjg75cFRf3bXL8LICs1_Fv40pKlN4NNSeSASz7FmlbHYjedg.woff2 |
| `oswald/oswald-cyrillic-normal-500_600.woff2` | 11748 | `95c3d8d1db01b5ecd85b0d90aa81d39d24231f74de28c7418cfd8c08261fe929` | https://fonts.gstatic.com/s/oswald/v57/TK3IWkUHHAIjg75cFRf3bXL8LICs1_Fv40pKlN4NNSeSASz7FmlSHYjedg.woff2 |
| `oswald/oswald-vietnamese-normal-500_600.woff2` | 6204 | `0e6ae07493c5ebae5e815123be8fe99b34f7b13dac4a0907e072e244dd7edcdd` | https://fonts.gstatic.com/s/oswald/v57/TK3IWkUHHAIjg75cFRf3bXL8LICs1_Fv40pKlN4NNSeSASz7FmlZHYjedg.woff2 |
| `oswald/oswald-latin-ext-normal-500_600.woff2` | 19104 | `99016932b273efa7d55b3a0ae9fe4babc6dbdcd7539f58a742697054f89b1142` | https://fonts.gstatic.com/s/oswald/v57/TK3IWkUHHAIjg75cFRf3bXL8LICs1_Fv40pKlN4NNSeSASz7FmlYHYjedg.woff2 |
| `oswald/oswald-latin-normal-500_600.woff2` | 21472 | `571f3457dab507b6f2ce5394d593ca015251b69fea81ab7a546bd2368e9fc3ed` | https://fonts.gstatic.com/s/oswald/v57/TK3IWkUHHAIjg75cFRf3bXL8LICs1_Fv40pKlN4NNSeSASz7FmlWHYg.woff2 |
| `ptserif/ptserif-cyrillic-ext-italic-400.woff2` | 34736 | `a444868f597250ae183007b06e11ef40001e7cbedbc5c2a01068589e436315f1` | https://fonts.gstatic.com/s/ptserif/v19/EJRTQgYoZZY2vCFuvAFT_rC1chb-.woff2 |
| `ptserif/ptserif-cyrillic-italic-400.woff2` | 25428 | `9d1c80c9a947548f5da15b917f693b2b1df148e807c212cce877793d326149c4` | https://fonts.gstatic.com/s/ptserif/v19/EJRTQgYoZZY2vCFuvAFT_rm1chb-.woff2 |
| `ptserif/ptserif-latin-ext-italic-400.woff2` | 23224 | `e03d9090077c76165d69af4d266eccb7bad28091d03244a31def2a711d597062` | https://fonts.gstatic.com/s/ptserif/v19/EJRTQgYoZZY2vCFuvAFT_rO1chb-.woff2 |
| `ptserif/ptserif-latin-italic-400.woff2` | 34896 | `cb373bde18855c82a0ebf2946ea661ebd0be58a7fbabdf20f7744ecd9c0a9cfd` | https://fonts.gstatic.com/s/ptserif/v19/EJRTQgYoZZY2vCFuvAFT_r21cg.woff2 |
| `ptserif/ptserif-cyrillic-ext-normal-400.woff2` | 30888 | `61b7a27696c0eedae50935a733460588e59e220a8154e681d59b80fed8a42420` | https://fonts.gstatic.com/s/ptserif/v19/EJRVQgYoZZY2vCFuvAFbzr-tdg.woff2 |
| `ptserif/ptserif-cyrillic-normal-400.woff2` | 22128 | `050aee25e3462f72c4d357ee964b8df1801e701bae8af275b697581a87c04a48` | https://fonts.gstatic.com/s/ptserif/v19/EJRVQgYoZZY2vCFuvAFSzr-tdg.woff2 |
| `ptserif/ptserif-latin-ext-normal-400.woff2` | 21548 | `2d7cdb9a975f016db59cb42a61df1b21889842b3ed4e2226f270f4b1349cf704` | https://fonts.gstatic.com/s/ptserif/v19/EJRVQgYoZZY2vCFuvAFYzr-tdg.woff2 |
| `ptserif/ptserif-latin-normal-400.woff2` | 33116 | `4271064a37f3ffc0aac5f3806db8a72acc23e19447d1804e4e80d8796cbf6330` | https://fonts.gstatic.com/s/ptserif/v19/EJRVQgYoZZY2vCFuvAFWzr8.woff2 |
| `ptserif/ptserif-cyrillic-ext-normal-700.woff2` | 26684 | `7efb01f9207ed4e39f36438e601867e81e1bf863312bf04a31ed4687a3c73012` | https://fonts.gstatic.com/s/ptserif/v19/EJRSQgYoZZY2vCFuvAnt66qfVyvHpA.woff2 |
| `ptserif/ptserif-cyrillic-normal-700.woff2` | 20916 | `bec4e724c49bde6d6b3f15038c8015f5dc7c810bdaadd3aee537ab72afc50e4a` | https://fonts.gstatic.com/s/ptserif/v19/EJRSQgYoZZY2vCFuvAnt66qWVyvHpA.woff2 |
| `ptserif/ptserif-latin-ext-normal-700.woff2` | 19492 | `94cdabe31b8195f0691d18eda86ea1fed049be7cd21eea22c858ad6dd6cc306b` | https://fonts.gstatic.com/s/ptserif/v19/EJRSQgYoZZY2vCFuvAnt66qcVyvHpA.woff2 |
| `ptserif/ptserif-latin-normal-700.woff2` | 29588 | `bf23a7a4eebedbb87d4084a69496b29815914a18e339a00f5dc73a03c9c9328f` | https://fonts.gstatic.com/s/ptserif/v19/EJRSQgYoZZY2vCFuvAnt66qSVys.woff2 |
| `playfairdisplay/playfairdisplay-cyrillic-italic-500.woff2` | 13308 | `279ea0009907db2bb7c690a94b67fc3a1e535ea78c54b6869f3128113956e11f` | https://fonts.gstatic.com/s/playfairdisplay/v40/nuFRD-vYSZviVYUb_rj3ij__anPXDTnCjmHKM4nYO7KN_pqTXtXA-W2r.woff2 |
| `playfairdisplay/playfairdisplay-vietnamese-italic-500.woff2` | 5948 | `6194a692d041c481a33b57fa633eaa519b7bdb15f25d3b4fbcfe7fe17b81891f` | https://fonts.gstatic.com/s/playfairdisplay/v40/nuFRD-vYSZviVYUb_rj3ij__anPXDTnCjmHKM4nYO7KN_pqTXt7A-W2r.woff2 |
| `playfairdisplay/playfairdisplay-latin-ext-italic-500.woff2` | 14028 | `224ec72e732a9ccf564a90d056fc637fc29ac0be8209b0fa1a16730430d6cf02` | https://fonts.gstatic.com/s/playfairdisplay/v40/nuFRD-vYSZviVYUb_rj3ij__anPXDTnCjmHKM4nYO7KN_pqTXt_A-W2r.woff2 |
| `playfairdisplay/playfairdisplay-latin-italic-500.woff2` | 23076 | `8f074624e50ab805878b26ab5f3e0fa360043d546c35b043947e96a5c7071970` | https://fonts.gstatic.com/s/playfairdisplay/v40/nuFRD-vYSZviVYUb_rj3ij__anPXDTnCjmHKM4nYO7KN_pqTXtHA-Q.woff2 |
| `playfairdisplay/playfairdisplay-cyrillic-normal-500_600_700.woff2` | 21152 | `c108681cba6a9820bff52f4a1a4a1d9edf356b347bd79b7c61e916028e8a8b54` | https://fonts.gstatic.com/s/playfairdisplay/v40/nuFiD-vYSZviVYUb_rj3ij__anPXDTjYgFE_.woff2 |
| `playfairdisplay/playfairdisplay-vietnamese-normal-500_600_700.woff2` | 9112 | `ef6446229b59773e671021650ef3882cf35806dae723ce047de87c0a6633039a` | https://fonts.gstatic.com/s/playfairdisplay/v40/nuFiD-vYSZviVYUb_rj3ij__anPXDTPYgFE_.woff2 |
| `playfairdisplay/playfairdisplay-latin-ext-normal-500_600_700.woff2` | 21140 | `42898ad49a6b23f32b109243e1df596edf831015ed685f429e4dafbb181d599d` | https://fonts.gstatic.com/s/playfairdisplay/v40/nuFiD-vYSZviVYUb_rj3ij__anPXDTLYgFE_.woff2 |
| `playfairdisplay/playfairdisplay-latin-normal-500_600_700.woff2` | 38404 | `e0c764a8e9e1cce92163c55bac4b2ad6cd4cf8c696ce2289ab5c41565e65b7e2` | https://fonts.gstatic.com/s/playfairdisplay/v40/nuFiD-vYSZviVYUb_rj3ij__anPXDTzYgA.woff2 |
| `sourcesans3/sourcesans3-cyrillic-ext-italic-400.woff2` | 5684 | `814f16e0584327b193e155bef010be69030cfcb1c9106a2f70c62078ff6154ec` | https://fonts.gstatic.com/s/sourcesans3/v20/nwpDtKy2OAdR1K-IwhWudF-R3woAa8opPOrG97lwqLlOxCQSmrfB.woff2 |
| `sourcesans3/sourcesans3-cyrillic-italic-400.woff2` | 9740 | `10a64cfaceefde32e4a7f650ab1631b2c5c6f7000ee9d80eca1e48f84c7ae23d` | https://fonts.gstatic.com/s/sourcesans3/v20/nwpDtKy2OAdR1K-IwhWudF-R3woAa8opPOrG97lwqLlOxC0SmrfB.woff2 |
| `sourcesans3/sourcesans3-greek-ext-italic-400.woff2` | 5876 | `370e43ac2d49324397c86df8a0c4597f6b8a18c87660befd9c19c349ac555451` | https://fonts.gstatic.com/s/sourcesans3/v20/nwpDtKy2OAdR1K-IwhWudF-R3woAa8opPOrG97lwqLlOxCUSmrfB.woff2 |
| `sourcesans3/sourcesans3-greek-italic-400.woff2` | 8100 | `911eaee1bbf7cb030309a09928952b876f7127598d6d6faca63c80ac9729cfe4` | https://fonts.gstatic.com/s/sourcesans3/v20/nwpDtKy2OAdR1K-IwhWudF-R3woAa8opPOrG97lwqLlOxCoSmrfB.woff2 |
| `sourcesans3/sourcesans3-vietnamese-italic-400.woff2` | 6376 | `db664d97d45a6a62504598d6bc97a1e4e67a1f4e44caf59ba808760eaa1baba2` | https://fonts.gstatic.com/s/sourcesans3/v20/nwpDtKy2OAdR1K-IwhWudF-R3woAa8opPOrG97lwqLlOxCYSmrfB.woff2 |
| `sourcesans3/sourcesans3-latin-ext-italic-400.woff2` | 32208 | `97f4d6bf2b17b55107975f652bfe47e4443c261cae6a022482611a6c5c8cf7af` | https://fonts.gstatic.com/s/sourcesans3/v20/nwpDtKy2OAdR1K-IwhWudF-R3woAa8opPOrG97lwqLlOxCcSmrfB.woff2 |
| `sourcesans3/sourcesans3-latin-italic-400.woff2` | 15808 | `3c230c03425a2866e4b57954f3173fc149dba2634e9ee32c681b41d96c7f06fe` | https://fonts.gstatic.com/s/sourcesans3/v20/nwpDtKy2OAdR1K-IwhWudF-R3woAa8opPOrG97lwqLlOxCkSmg.woff2 |
| `sourcesans3/sourcesans3-cyrillic-ext-normal-400_600_700.woff2` | 10732 | `c6e007862d29f6b59955f979a18508b75ec081f9d28248ccc9967522e1dd7506` | https://fonts.gstatic.com/s/sourcesans3/v20/nwpStKy2OAdR1K-IwhWudF-R3wIaZfrc.woff2 |
| `sourcesans3/sourcesans3-cyrillic-normal-400_600_700.woff2` | 18496 | `b6b721e08d0324b9e743858e8260463085d4c5e1e684f036f9d4a8ca6c62996f` | https://fonts.gstatic.com/s/sourcesans3/v20/nwpStKy2OAdR1K-IwhWudF-R3wsaZfrc.woff2 |
| `sourcesans3/sourcesans3-greek-ext-normal-400_600_700.woff2` | 9748 | `67fbab24bd97c2161850ce1b5308fe8bb4ad1dd9ddf3c38e875b185e5bacf52d` | https://fonts.gstatic.com/s/sourcesans3/v20/nwpStKy2OAdR1K-IwhWudF-R3wMaZfrc.woff2 |
| `sourcesans3/sourcesans3-greek-normal-400_600_700.woff2` | 14528 | `dd6ec3878cf37dc8b864562acf1a37bd8c9e0ca638d7f75a7cd6b6f7ae16cf3d` | https://fonts.gstatic.com/s/sourcesans3/v20/nwpStKy2OAdR1K-IwhWudF-R3wwaZfrc.woff2 |
| `sourcesans3/sourcesans3-vietnamese-normal-400_600_700.woff2` | 10360 | `a91edbcdcb4e0f97ca0558994918fd3e489356c0f63aa0bc54972b5e513b4a59` | https://fonts.gstatic.com/s/sourcesans3/v20/nwpStKy2OAdR1K-IwhWudF-R3wAaZfrc.woff2 |
| `sourcesans3/sourcesans3-latin-ext-normal-400_600_700.woff2` | 60088 | `a85a7459bdb3cdc1136751e151a506bae653fc29ada3ca86237477df6f1b59e6` | https://fonts.gstatic.com/s/sourcesans3/v20/nwpStKy2OAdR1K-IwhWudF-R3wEaZfrc.woff2 |
| `sourcesans3/sourcesans3-latin-normal-400_600_700.woff2` | 28872 | `19143dca075972bc84e3fd9eab7416dd40cc565dccb2435a044bdfabe060c7d5` | https://fonts.gstatic.com/s/sourcesans3/v20/nwpStKy2OAdR1K-IwhWudF-R3w8aZQ.woff2 |
| `sourceserif4/sourceserif4-cyrillic-ext-italic-400.woff2` | 18232 | `d754bce04620a59ab6e2bea951c3eba5526051f388d4e1c95509d8523260d3d0` | https://fonts.gstatic.com/s/sourceserif4/v15/vEFH2_tTDB4M7-auWDN0ahZJW1ge6NmXq2ZbF8zBfb98SUr3aX2AzA.woff2 |
| `sourceserif4/sourceserif4-cyrillic-italic-400.woff2` | 35252 | `17ad0535df2c3475c53c474d2cce18af499ba8c83d5529e1a97138532d0bb132` | https://fonts.gstatic.com/s/sourceserif4/v15/vEFH2_tTDB4M7-auWDN0ahZJW1ge6NmXq2ZbF8zBfb98SUr-aX2AzA.woff2 |
| `sourceserif4/sourceserif4-greek-italic-400.woff2` | 20864 | `00b02f0360732258582aa6f29b260437e47a4b1ec8641af80563fc768add205c` | https://fonts.gstatic.com/s/sourceserif4/v15/vEFH2_tTDB4M7-auWDN0ahZJW1ge6NmXq2ZbF8zBfb98SUr5aX2AzA.woff2 |
| `sourceserif4/sourceserif4-vietnamese-italic-400.woff2` | 13880 | `a25be1262dc0b0990773d42e79430f246c3de9308485a6e2c576be2be1a2bb31` | https://fonts.gstatic.com/s/sourceserif4/v15/vEFH2_tTDB4M7-auWDN0ahZJW1ge6NmXq2ZbF8zBfb98SUr1aX2AzA.woff2 |
| `sourceserif4/sourceserif4-latin-ext-italic-400.woff2` | 43980 | `c753bdc17331492d80053b375764955f5983fe1818eeaaa108ed57142bdabb43` | https://fonts.gstatic.com/s/sourceserif4/v15/vEFH2_tTDB4M7-auWDN0ahZJW1ge6NmXq2ZbF8zBfb98SUr0aX2AzA.woff2 |
| `sourceserif4/sourceserif4-latin-italic-400.woff2` | 50544 | `e940d556347366d68322f128c89b05a1840da4622c9872b5c2352e3a3410fe25` | https://fonts.gstatic.com/s/sourceserif4/v15/vEFH2_tTDB4M7-auWDN0ahZJW1ge6NmXq2ZbF8zBfb98SUr6aX0.woff2 |
| `sourceserif4/sourceserif4-cyrillic-ext-normal-400_600.woff2` | 45220 | `c4fbd9994039466f864b5f025fdb214f0f58a8c2f888d99c1885efcd516baf2d` | https://fonts.gstatic.com/s/sourceserif4/v15/vEFI2_tTDB4M7-auWDN0ahZJW1gW8tenXg.woff2 |
| `sourceserif4/sourceserif4-cyrillic-normal-400_600.woff2` | 93440 | `e553fa829fd9ae0900931584f73c6b894539558b598d5ee7c4907140a1f29f05` | https://fonts.gstatic.com/s/sourceserif4/v15/vEFI2_tTDB4M7-auWDN0ahZJW1gf8tenXg.woff2 |
| `sourceserif4/sourceserif4-greek-normal-400_600.woff2` | 49336 | `d69b8909cbccf5948675c7de331858d40f48b1ef3e4a9fc5ddfaa8c097fb434b` | https://fonts.gstatic.com/s/sourceserif4/v15/vEFI2_tTDB4M7-auWDN0ahZJW1gY8tenXg.woff2 |
| `sourceserif4/sourceserif4-vietnamese-normal-400_600.woff2` | 29500 | `eb9684d1e58cfe4985d3365dde645b0092e31450f79c94bb037cbf4484442168` | https://fonts.gstatic.com/s/sourceserif4/v15/vEFI2_tTDB4M7-auWDN0ahZJW1gU8tenXg.woff2 |
| `sourceserif4/sourceserif4-latin-ext-normal-400_600.woff2` | 100872 | `155f6e701097cc269cf8d5d7ac86795f263f1afbeb47c14d1d747108c9335389` | https://fonts.gstatic.com/s/sourceserif4/v15/vEFI2_tTDB4M7-auWDN0ahZJW1gV8tenXg.woff2 |
| `sourceserif4/sourceserif4-latin-normal-400_600.woff2` | 122360 | `f2ea9c12d2fe9bd3a9589b02ad2c0909da88f30938c91adc838c4f4098f9f9e0` | https://fonts.gstatic.com/s/sourceserif4/v15/vEFI2_tTDB4M7-auWDN0ahZJW1gb8tc.woff2 |
| `spectral/spectral-cyrillic-ext-italic-400.woff2` | 7292 | `2ffe627c5122156c7d49c79d69065ea98a90685fed57271648a44ea34452a7c7` | https://fonts.gstatic.com/s/spectral/v15/rnCt-xNNww_2s0amA9M8onfmTMuk.woff2 |
| `spectral/spectral-cyrillic-italic-400.woff2` | 16284 | `800e7c4478044bd0861ddd67b822ac1bb18220e0ccb90c029fe88052262c99d4` | https://fonts.gstatic.com/s/spectral/v15/rnCt-xNNww_2s0amA9M8on7mTMuk.woff2 |
| `spectral/spectral-vietnamese-italic-400.woff2` | 7820 | `4248dc09c3ff0a927c12158f48d35b982c3686c12c0218abee02f56373775b73` | https://fonts.gstatic.com/s/spectral/v15/rnCt-xNNww_2s0amA9M8onXmTMuk.woff2 |
| `spectral/spectral-latin-ext-italic-400.woff2` | 20644 | `f554218b51a0eadc0709d6027e684ad9b5b21ddc4f3dfd4ba171ba2b41b0c99f` | https://fonts.gstatic.com/s/spectral/v15/rnCt-xNNww_2s0amA9M8onTmTMuk.woff2 |
| `spectral/spectral-latin-italic-400.woff2` | 22712 | `db397149a9f73fd6a41dd2fdf3314cf8a9daf0485134465cc268cac578766b71` | https://fonts.gstatic.com/s/spectral/v15/rnCt-xNNww_2s0amA9M8onrmTA.woff2 |
| `spectral/spectral-cyrillic-ext-italic-500.woff2` | 7504 | `da242d270d20290586d99905882cd995f9f6c05e3e50356ecdd33cae2899d823` | https://fonts.gstatic.com/s/spectral/v15/rnCu-xNNww_2s0amA9M8qonFWfmFXUIJ.woff2 |
| `spectral/spectral-cyrillic-italic-500.woff2` | 17560 | `e1d5cf3fceb9cc67bd0c68a579987e580ae4e78a8d5b55d3962a8578766672af` | https://fonts.gstatic.com/s/spectral/v15/rnCu-xNNww_2s0amA9M8qonFWfCFXUIJ.woff2 |
| `spectral/spectral-vietnamese-italic-500.woff2` | 7964 | `e8c8a3ba5e8439be66ad71f9b7de81cd9093046c4e7308149ed26c022138e5e9` | https://fonts.gstatic.com/s/spectral/v15/rnCu-xNNww_2s0amA9M8qonFWfuFXUIJ.woff2 |
| `spectral/spectral-latin-ext-italic-500.woff2` | 21584 | `8dc6df3cc7d8da3083c846424fa57c8c0039bc0a68d3654025539541c73c5621` | https://fonts.gstatic.com/s/spectral/v15/rnCu-xNNww_2s0amA9M8qonFWfqFXUIJ.woff2 |
| `spectral/spectral-latin-italic-500.woff2` | 24208 | `54be969918765d12c05e1eb4bc69a4503644728beb556c6a9bac1fcfbe60bb3d` | https://fonts.gstatic.com/s/spectral/v15/rnCu-xNNww_2s0amA9M8qonFWfSFXQ.woff2 |
| `spectral/spectral-cyrillic-ext-normal-400.woff2` | 6520 | `2063ca386de935a6ee88de6503ccbaa66bfd4588ca8e6516748f67f8b642122b` | https://fonts.gstatic.com/s/spectral/v15/rnCr-xNNww_2s0amA9M0knj-SA.woff2 |
| `spectral/spectral-cyrillic-normal-400.woff2` | 15372 | `26ed02d522d35ca1630be575f96df8fb290882061571a87ef3ab7fc323d28f87` | https://fonts.gstatic.com/s/spectral/v15/rnCr-xNNww_2s0amA9M9knj-SA.woff2 |
| `spectral/spectral-vietnamese-normal-400.woff2` | 7676 | `e8c68397acd8950ca955de46c130c6a393ea087d50e677bace1def6460f44883` | https://fonts.gstatic.com/s/spectral/v15/rnCr-xNNww_2s0amA9M2knj-SA.woff2 |
| `spectral/spectral-latin-ext-normal-400.woff2` | 20240 | `fc4b2566ccd9714a72c2137f822311cb0131296c83c8ee93848ae6f887969e85` | https://fonts.gstatic.com/s/spectral/v15/rnCr-xNNww_2s0amA9M3knj-SA.woff2 |
| `spectral/spectral-latin-normal-400.woff2` | 21696 | `cf8daee3b83c1e662196c6e34e444bc41344d54bfeb4fb5351e197de6ce94539` | https://fonts.gstatic.com/s/spectral/v15/rnCr-xNNww_2s0amA9M5kng.woff2 |
| `spectral/spectral-cyrillic-ext-normal-500.woff2` | 6724 | `aeb9fb4f370161bf5ee60f3492a9592ea06cdb3d3f51b1c79ab11c8e0f81dc80` | https://fonts.gstatic.com/s/spectral/v15/rnCs-xNNww_2s0amA9vKsW3MafadWQ.woff2 |
| `spectral/spectral-cyrillic-normal-500.woff2` | 16616 | `48a05ffb93237d6d238ef45e0e906218fc6816f573fc0202c6f160813510369b` | https://fonts.gstatic.com/s/spectral/v15/rnCs-xNNww_2s0amA9vKsW3FafadWQ.woff2 |
| `spectral/spectral-vietnamese-normal-500.woff2` | 7728 | `682ecba3ca9a91afe404b4f8148d3f057a41fd002ad3d7c94cae52dcf7350ae8` | https://fonts.gstatic.com/s/spectral/v15/rnCs-xNNww_2s0amA9vKsW3OafadWQ.woff2 |
| `spectral/spectral-latin-ext-normal-500.woff2` | 20644 | `747fb031bc07d1d88891efbab9d64ec5106407499fe8eb227c9bc47b3e5f77cd` | https://fonts.gstatic.com/s/spectral/v15/rnCs-xNNww_2s0amA9vKsW3PafadWQ.woff2 |
| `spectral/spectral-latin-normal-500.woff2` | 22836 | `2b70215ed40f2c73bbc7bb53cff9c8975a244c8462569e60989c77b8c5a87a00` | https://fonts.gstatic.com/s/spectral/v15/rnCs-xNNww_2s0amA9vKsW3BafY.woff2 |
| `spectral/spectral-cyrillic-ext-normal-600.woff2` | 6792 | `91038132400ffcf3db691aab8961e83e0c49e896e14f4509b064be49ca7822f6` | https://fonts.gstatic.com/s/spectral/v15/rnCs-xNNww_2s0amA9vmtm3MafadWQ.woff2 |
| `spectral/spectral-cyrillic-normal-600.woff2` | 16908 | `a8297883e0f04031243b893bee1b629eb43dd90b3957e89d61b67109d655b04f` | https://fonts.gstatic.com/s/spectral/v15/rnCs-xNNww_2s0amA9vmtm3FafadWQ.woff2 |
| `spectral/spectral-vietnamese-normal-600.woff2` | 7872 | `84e2cc86832a0b2036ba03f00b79ef455083b3d459bafb4c8afab05f728b9335` | https://fonts.gstatic.com/s/spectral/v15/rnCs-xNNww_2s0amA9vmtm3OafadWQ.woff2 |
| `spectral/spectral-latin-ext-normal-600.woff2` | 20824 | `dea6bd9ca650814af1f750b7474d7205b7fe0e4c79a6b58c6f7157d90dc8815c` | https://fonts.gstatic.com/s/spectral/v15/rnCs-xNNww_2s0amA9vmtm3PafadWQ.woff2 |
| `spectral/spectral-latin-normal-600.woff2` | 22936 | `33faca8b5795a0de1af77cbc43a050a3655c4b1e03e04847fdef4d19d2e361d2` | https://fonts.gstatic.com/s/spectral/v15/rnCs-xNNww_2s0amA9vmtm3BafY.woff2 |
| `amiri/amiri-arabic-italic-400.woff2` | 111720 | `fa136cff7ec9ae56373abd2780a4fe24d96b958bd737e15898ee26b3cb1e7042` | https://fonts.gstatic.com/s/amiri/v30/J7afnpd8CGxBHpUrhLQY66NL.woff2 |
| `amiri/amiri-arabic-italic-700.woff2` | 102488 | `8f0a132295c9b1c7a5a1a54ffff92dbbb2a9860334e345c7e93c5b8ae95debec` | https://fonts.gstatic.com/s/amiri/v30/J7aanpd8CGxBHpUrjAo9_plqHwAa.woff2 |
| `amiri/amiri-arabic-normal-400.woff2` | 108560 | `9abf8a10b4a2f27b698740522c9beec9ded7728aeef0738ac0d6e175bf6249d7` | https://fonts.gstatic.com/s/amiri/v30/J7aRnpd8CGxBHpUrtLMA7w.woff2 |
| `amiri/amiri-arabic-normal-700.woff2` | 99968 | `c775d9f8c3a7cf0d0c2bb5246dd699e8c09bf6f8758e1be0b98939331b18bcce` | https://fonts.gstatic.com/s/amiri/v30/J7acnpd8CGxBHp2VkaY6zp5yGw.woff2 |
| `notoserifdevanagari/notoserifdevanagari-devanagari-normal-400_500_600_700.woff2` | 126864 | `bab9ee27c0141b4ccfcbea74684d4707ac97d4eaf0640ec1663c6e161b9eeb1f` | https://fonts.gstatic.com/s/notoserifdevanagari/v34/x3dNcl3IZKmUqiMk48ZHXJ5jwU-DZGRSaQ4Hh2dGyFzPLcQPVbnRH-xEMqTN.woff2 |
| `pinyonscript/pinyonscript-vietnamese-normal-400.woff2` | 10700 | `7b21477143c6cfd96aedc8864390d5b1c92f2684012d3e6da9eaa0aa0f11135a` | https://fonts.gstatic.com/s/pinyonscript/v24/6xKpdSJbL9-e9LuoeQiDRQR8WOraOrbh.woff2 |
| `pinyonscript/pinyonscript-latin-ext-normal-400.woff2` | 36152 | `c208ba67b4eff57e673bb188faeca3a51a6d928f8d94aca268b0a41a5deb6932` | https://fonts.gstatic.com/s/pinyonscript/v24/6xKpdSJbL9-e9LuoeQiDRQR8WOvaOrbh.woff2 |
| `pinyonscript/pinyonscript-latin-normal-400.woff2` | 39044 | `3e1f69a201572cad4aabea7ccf720f093a7dbc005380b2a1b89e0b94476d3e42` | https://fonts.gstatic.com/s/pinyonscript/v24/6xKpdSJbL9-e9LuoeQiDRQR8WOXaOg.woff2 |
| `patrickhand/patrickhand-vietnamese-normal-400.woff2` | 11572 | `7813e19e2d80efee8ace1de69517c99a0eb3059917336c4c8fccddbd8c838a9e` | https://fonts.gstatic.com/s/patrickhand/v25/LDI1apSQOAYtSuYWp8ZhfYe8UcLLq7s.woff2 |
| `patrickhand/patrickhand-latin-ext-normal-400.woff2` | 20112 | `c16846bad9501534b8402172c18f87e927146c4e63af2942f1fa8ad8ba7e6e70` | https://fonts.gstatic.com/s/patrickhand/v25/LDI1apSQOAYtSuYWp8ZhfYe8UMLLq7s.woff2 |
| `patrickhand/patrickhand-latin-normal-400.woff2` | 23944 | `ac5bc9033b2572bf84d39f7150c1634e37ed16e8dbee632d6d0bceac0bbf0199` | https://fonts.gstatic.com/s/patrickhand/v25/LDI1apSQOAYtSuYWp8ZhfYe8XsLL.woff2 |
| `abrilfatface/abrilfatface-latin-ext-normal-400.woff2` | 7716 | `c7cc6ab22643e87e9693f54ad411dde5012b5d4f96f53408f52c541144be9b6a` | https://fonts.gstatic.com/s/abrilfatface/v25/zOL64pLDlL1D99S8g8PtiKchq-lmjdLh.woff2 |
| `abrilfatface/abrilfatface-latin-normal-400.woff2` | 13156 | `edf7a1f3bc22e815ea426b102fa0493d20af482b242066e689a1263ebb2eeb68` | https://fonts.gstatic.com/s/abrilfatface/v25/zOL64pLDlL1D99S8g8PtiKchq-dmjQ.woff2 |
| `oldstandardtt/oldstandardtt-cyrillic-ext-italic-400.woff2` | 20192 | `ea38c94b9388e96945ef2eb01444870e1bf30d80c0f8a96fcc9ebd859bfe15ad` | https://fonts.gstatic.com/s/oldstandardtt/v22/MwQsbh3o1vLImiwAVvYawgcf2eVer2q3bHNiZg.woff2 |
| `oldstandardtt/oldstandardtt-cyrillic-italic-400.woff2` | 16348 | `035b7c25a72ff663c5feaab8602dfe18689803bbe73103f2fbc09c77e2f6840f` | https://fonts.gstatic.com/s/oldstandardtt/v22/MwQsbh3o1vLImiwAVvYawgcf2eVer2q-bHNiZg.woff2 |
| `oldstandardtt/oldstandardtt-vietnamese-italic-400.woff2` | 8572 | `54d2af95c704a80937994c3b0694cb596d181fa6e1ee7bfa28335ffb7759d39c` | https://fonts.gstatic.com/s/oldstandardtt/v22/MwQsbh3o1vLImiwAVvYawgcf2eVer2q1bHNiZg.woff2 |
| `oldstandardtt/oldstandardtt-latin-ext-italic-400.woff2` | 28428 | `0ba729e1e6c176b6cba73951442f98dbf68fadcaec2fc389b3030e87b213ffc8` | https://fonts.gstatic.com/s/oldstandardtt/v22/MwQsbh3o1vLImiwAVvYawgcf2eVer2q0bHNiZg.woff2 |
| `oldstandardtt/oldstandardtt-latin-italic-400.woff2` | 25560 | `189ea179284724aff1d453cb7c85eb0058627200f67ef7c44dd4e2abc644c9d2` | https://fonts.gstatic.com/s/oldstandardtt/v22/MwQsbh3o1vLImiwAVvYawgcf2eVer2q6bHM.woff2 |
| `oldstandardtt/oldstandardtt-cyrillic-ext-normal-400.woff2` | 18388 | `254ff8df80de73bc1f0c55ea15203a8366b0a65791acca3f720a62d8b0d1a37d` | https://fonts.gstatic.com/s/oldstandardtt/v22/MwQubh3o1vLImiwAVvYawgcf2eVep1q4dHc.woff2 |
| `oldstandardtt/oldstandardtt-cyrillic-normal-400.woff2` | 14532 | `49d5afd6386bf3f22660a6a7633c70505c5011dc8a1ab7ff5da1515604028a36` | https://fonts.gstatic.com/s/oldstandardtt/v22/MwQubh3o1vLImiwAVvYawgcf2eVerlq4dHc.woff2 |
| `oldstandardtt/oldstandardtt-vietnamese-normal-400.woff2` | 8288 | `9689c7c20757ec39bfa7d6cf006519cca0efbcc62e1304a3ec1346c170a14947` | https://fonts.gstatic.com/s/oldstandardtt/v22/MwQubh3o1vLImiwAVvYawgcf2eVepVq4dHc.woff2 |
| `oldstandardtt/oldstandardtt-latin-ext-normal-400.woff2` | 26708 | `baf819590710f3bc2d0e8549156fbff063e487c28fc7d573ba2ebedbe21b629e` | https://fonts.gstatic.com/s/oldstandardtt/v22/MwQubh3o1vLImiwAVvYawgcf2eVepFq4dHc.woff2 |
| `oldstandardtt/oldstandardtt-latin-normal-400.woff2` | 23676 | `52d24e5960257c67b198c2e9098fc9663dbced0e0e2fc3f305987cdfa350caaf` | https://fonts.gstatic.com/s/oldstandardtt/v22/MwQubh3o1vLImiwAVvYawgcf2eVeqlq4.woff2 |
| `oldstandardtt/oldstandardtt-cyrillic-ext-normal-700.woff2` | 18192 | `817278dc63f62df73a4d8f7b289f099f9fd40bc0145307c675f4eaf7ad4f6fa6` | https://fonts.gstatic.com/s/oldstandardtt/v22/MwQrbh3o1vLImiwAVvYawgcf2eVWEX-tRlZfX80.woff2 |
| `oldstandardtt/oldstandardtt-cyrillic-normal-700.woff2` | 14404 | `46b2eddd9d4344e4c3221fe26f766595c02734362a4915a2c1bf3fbd9f4a5e22` | https://fonts.gstatic.com/s/oldstandardtt/v22/MwQrbh3o1vLImiwAVvYawgcf2eVWEX-tT1ZfX80.woff2 |
| `oldstandardtt/oldstandardtt-vietnamese-normal-700.woff2` | 8260 | `8bb280d21aaa0a88f890383b5f0fdd2ab16e3814d547375cad682f974f9c63ea` | https://fonts.gstatic.com/s/oldstandardtt/v22/MwQrbh3o1vLImiwAVvYawgcf2eVWEX-tRFZfX80.woff2 |
| `oldstandardtt/oldstandardtt-latin-ext-normal-700.woff2` | 27640 | `2e656fbdfdcc80419f08d4563a445f1e5fdb7504a5d061930c7538c6a800bc7a` | https://fonts.gstatic.com/s/oldstandardtt/v22/MwQrbh3o1vLImiwAVvYawgcf2eVWEX-tRVZfX80.woff2 |
| `oldstandardtt/oldstandardtt-latin-normal-700.woff2` | 24016 | `c2f2e80290b457a7e8039303255528d17e0ef58760f986070cd832b55b00b946` | https://fonts.gstatic.com/s/oldstandardtt/v22/MwQrbh3o1vLImiwAVvYawgcf2eVWEX-tS1Zf.woff2 |
| `notoserifbengali/notoserifbengali-bengali-normal-400_500_600_700.woff2` | 191284 | `8ae8a8ce3e7a0c1511b418919f49afc7f28532286acb57cd4158d245754d0170` | https://fonts.gstatic.com/s/notoserifbengali/v31/hYkhPvggTvnzO14VSXltirUdnnkt1pwmWrprmO7RjE0a5BtdKyg8JCJZ.woff2 |
| `notoseriftamil/notoseriftamil-tamil-normal-400_500_600_700.woff2` | 52720 | `33e0fcfb7c9d8d011c39cee2021ba015d348b02e9f32b3098ba91c015efd6bd2` | https://fonts.gstatic.com/s/notoseriftamil/v31/LYjUdHr-klIgTfc40komjQ5OObazYp-6H94dBF-RX6nNRL340JYReA.woff2 |
| `notoseriftelugu/notoseriftelugu-telugu-normal-400_500_600_700.woff2` | 99212 | `a4458b0eee416d09da01c858ec47f67cc558e3eed35de702a32ddd12f620e51e` | https://fonts.gstatic.com/s/notoseriftelugu/v29/tDbW2pCbnkEKmXNVmt2M1q6f4HWbbhScbUfs5Q.woff2 |
| `notoserifgujarati/notoserifgujarati-gujarati-normal-400_500_600_700.woff2` | 117916 | `653377315f5ea90b07b76630b0679e89115820d8f2c736bb4b870bb732ab4abe` | https://fonts.gstatic.com/s/notoserifgujarati/v29/hESt6WBlOixO-3OJ1FTmTsmqlBRUJBVkWBRjVDOw.woff2 |
| `notoserifkannada/notoserifkannada-kannada-normal-400_500_600_700.woff2` | 121744 | `55a87da56194c71fb41681f325d37d2f319afea8873dfc7e56c3c6f5792faef3` | https://fonts.gstatic.com/s/notoserifkannada/v30/v6-JGZHLJFKIhClqUYqXDiWqpxQxWSPCTY4CEsI.woff2 |
| `notoseriforiya/notoseriforiya-oriya-normal-400_500_600_700.woff2` | 66576 | `5ce59b82aba5ee0e9ca9436dd4beec6e9357138a57739b1da2b58113ec5c3374` | https://fonts.gstatic.com/s/notoseriforiya/v6/MjQdmj56u-r69izk_LDqWN7w0cYB4P5HB08K.woff2 |
| `notoserifmalayalam/notoserifmalayalam-malayalam-normal-400_500_600_700.woff2` | 57548 | `4bade43046fb1db739a55b1e08ef9b67f202b9f3033b4d6b2b7aef6a60cfd151` | https://fonts.gstatic.com/s/notoserifmalayalam/v32/JIAsUU5sdmdP_HMcVcZFcH7DeVBeGVgSMGMiWpSrNw.woff2 |
| `notoserifgurmukhi/notoserifgurmukhi-gurmukhi-normal-400_500_600_700.woff2` | 28320 | `548610ec54f8a494bcbb74b4375e8326362cc4e25ec67d15f0ddf7b3998ffedf` | https://fonts.gstatic.com/s/notoserifgurmukhi/v22/92zJtA9LNqsg7tCYlXdCV1VPnAEeDU0vBKkknsHL.woff2 |
| `notonastaliqurdu/notonastaliqurdu-arabic-normal-400_500_600_700.woff2` | 239060 | `609856a4affa17480bec6ae2e77d0d3743acb94c7cbdc020aeb317b7eb7365f6` | https://fonts.gstatic.com/s/notonastaliqurdu/v23/LhW4MUPbN-oZdNFcBy1-DJYsEoTq5pu3SvoMC9Y.woff2 |
| `notosansmeeteimayek/notosansmeeteimayek-meetei-mayek-normal-400_500_600_700.woff2` | 21636 | `57accb6589bb3d3dfff8dba763ea4834f089d1f25cb40b9f319836a76e1f632f` | https://fonts.gstatic.com/s/notosansmeeteimayek/v20/HTx9L3QyKieByqY9eZPFweO0be7M21uSphSdrOojb4JN.woff2 |
| `notosansolchiki/notosansolchiki-ol-chiki-normal-400_500_600_700.woff2` | 15240 | `d6b90f651f917373d58e698ca69904fb0c180f5db06f237813e1a12469542916` | https://fonts.gstatic.com/s/notosansolchiki/v31/N0bI2TJNOPt-eHmFZCdQbrL32r-4CvhZQByBf48.woff2 |
| `amiri/Amiri-normal-400.ttf` | 385840 | `7f19c4a5dc77b0ef435b430d750759170def15d6e3801006e0704dadc7f220e3` | https://fonts.gstatic.com/s/amiri/v30/J7aRnpd8CGxBHqUp.ttf |
| `amiri/Amiri-normal-700.ttf` | 368616 | `65e3e6fe6af66bb6d24959bd537a89ea35de14083f5a2e2290c246136c2b047b` | https://fonts.gstatic.com/s/amiri/v30/J7acnpd8CGxBHp2VkZY4.ttf |
| `notoserifdevanagari/Noto_Serif_Devanagari-normal-400.ttf` | 232404 | `39ff220273661f9b01893e61d16756a612f6f3e358c1d2546b5fc24b6b7fecbb` | https://fonts.gstatic.com/s/notoserifdevanagari/v34/x3dYcl3IZKmUqiMk48ZHXJ5jwU-DZGRSaQ4Hh2dGyFzPLcQPVbnRNeFsw0xRWb6uxTA-ow-H.ttf |
| `notoserifdevanagari/Noto_Serif_Devanagari-normal-700.ttf` | 232872 | `de5246a1e11ad12d16e5bff2b08a0f2dd4d8922f36d01a73020d40dff76cacaf` | https://fonts.gstatic.com/s/notoserifdevanagari/v34/x3dYcl3IZKmUqiMk48ZHXJ5jwU-DZGRSaQ4Hh2dGyFzPLcQPVbnRNeFsw0xRWb6uxTDZpA-H.ttf |
| `pinyonscript/Pinyon_Script-normal-400.ttf` | 144584 | `3683830e3bb3f1a2138b6098f8663ca5ceb66b1f397a4f30639aae139e344bb8` | https://fonts.gstatic.com/s/pinyonscript/v24/6xKpdSJbL9-e9LuoeQiDRQR8aOI.ttf |
| `patrickhand/Patrick_Hand-normal-400.ttf` | 152636 | `8a384204c8ab3e9ed82954d46d8110a66fb5d7acf8f6b64c6f3980c1d0c01993` | https://fonts.gstatic.com/s/patrickhand/v25/LDI1apSQOAYtSuYWp8ZhfYeMWQ.ttf |
| `abrilfatface/Abril_Fatface-normal-400.ttf` | 56308 | `c426e1328c73a1d1c1c36809ead3353b487ae71d3b387ac8daca2d4b6d9124c0` | https://fonts.gstatic.com/s/abrilfatface/v25/zOL64pLDlL1D99S8g8PtiKchm-A.ttf |
| `notoserifbengali/Noto_Serif_Bengali-normal-400.ttf` | 244600 | `b8db45a820e370a720766e424c2077cd9ec5a7def78a38d01f111b2e5a0a272b` | https://fonts.gstatic.com/s/notoserifbengali/v31/hYkuPvggTvnzO14VSXltirUdnnkt1pwmWrprmO7RjE0a5BtdATYU1crFaM_5JfcAHnqn.ttf |
| `notoserifbengali/Noto_Serif_Bengali-normal-700.ttf` | 246804 | `bc639f8c9e6d58fbdfb193f609c1ed27560a092d4c1285e50d3c8cd15baa830b` | https://fonts.gstatic.com/s/notoserifbengali/v31/hYkuPvggTvnzO14VSXltirUdnnkt1pwmWrprmO7RjE0a5BtdATYU1crFaM_5JffnGXqn.ttf |
| `notoseriftamil/Noto_Serif_Tamil-normal-400.ttf` | 88572 | `3550e9f8bcd8696aa6a873f30014ebf39e39facdec20059372b893a2162465e1` | https://fonts.gstatic.com/s/notoseriftamil/v31/LYjndHr-klIgTfc40komjQ5OObazYp-6H94dBF-RX6nNRJfi-Gf55IgAecattN-R8A.ttf |
| `notoseriftamil/Noto_Serif_Tamil-normal-700.ttf` | 88548 | `3d100a6702ed1f3085374871f0260e9c294e90c0cbe024225535aab57baacb53` | https://fonts.gstatic.com/s/notoseriftamil/v31/LYjndHr-klIgTfc40komjQ5OObazYp-6H94dBF-RX6nNRJfi-Gf55IgAecatU9iR8A.ttf |
| `notoseriftelugu/Noto_Serif_Telugu-normal-400.ttf` | 241900 | `ec852add3468c269e359a88471042644d077da0f4197daff383e68c7dcc54bfc` | https://fonts.gstatic.com/s/notoseriftelugu/v29/tDbl2pCbnkEKmXNVmt2M1q6f4HWbbj6MRbYEeav7Fe9D9TCwuQ.ttf |
| `notoseriftelugu/Noto_Serif_Telugu-normal-700.ttf` | 242160 | `c3b6f60670e972978b1c34eb8e56fa83b410c2ab2825656f439d6daa248744f9` | https://fonts.gstatic.com/s/notoseriftelugu/v29/tDbl2pCbnkEKmXNVmt2M1q6f4HWbbj6MRbYEeav7Fe9DEjewuQ.ttf |
| `notoserifgujarati/Noto_Serif_Gujarati-normal-400.ttf` | 140520 | `878ec7410951db00e2a826cb97e5fd46da9b92aab8a04aa856e0ad3aad1ed30d` | https://fonts.gstatic.com/s/notoserifgujarati/v29/hESa6WBlOixO-3OJ1FTmTsmqlBRUJBVkcgNLpdsspzP2HuYycIzu.ttf |
| `notoserifgujarati/Noto_Serif_Gujarati-normal-700.ttf` | 140444 | `51d45928af23ff5fd8cbd7cf45f53b54d7030394a28bf490e632dd5f7154955b` | https://fonts.gstatic.com/s/notoserifgujarati/v29/hESa6WBlOixO-3OJ1FTmTsmqlBRUJBVkcgNLpdsspzP2HubVd4zu.ttf |
| `notoserifkannada/Noto_Serif_Kannada-normal-400.ttf` | 171220 | `2e21065ce0b9d64c8c0f605e0aa217cdd9c3075fd801eb435ef492f858264d5c` | https://fonts.gstatic.com/s/notoserifkannada/v30/v6-8GZHLJFKIhClqUYqXDiWqpxQxWSPoW6bz-l4hGHiNgcYDceQ.ttf |
| `notoserifkannada/Noto_Serif_Kannada-normal-700.ttf` | 171308 | `09cd0293266cf3933cd32bda119a90fecf54238e1f21d9152e567cf715cd51fc` | https://fonts.gstatic.com/s/notoserifkannada/v30/v6-8GZHLJFKIhClqUYqXDiWqpxQxWSPoW6bz-l4hGHiNgSEEceQ.ttf |
| `notoseriforiya/Noto_Serif_Oriya-normal-400.ttf` | 146672 | `be52a40d18c4109d8867e22e204c9c6084c63f83ea369ea6bd8bd8891104bdc0` | https://fonts.gstatic.com/s/notoseriforiya/v6/MjQQmj56u-r69izk_LDqWN7w0cYByutv9qeWYrvLaxrc_Hy-.ttf |
| `notoseriforiya/Noto_Serif_Oriya-normal-700.ttf` | 146436 | `45506eef18af90a6f60f748286160bc937a0391cfb322687ef327f054eb3b6e5` | https://fonts.gstatic.com/s/notoseriforiya/v6/MjQQmj56u-r69izk_LDqWN7w0cYByutv9qeWYrvLaxo7-3y-.ttf |
| `notoserifmalayalam/Noto_Serif_Malayalam-normal-400.ttf` | 104324 | `f3bd7d9f65bad43ae0913d7d685a167804b0b9992f70dc7d784a005eae586026` | https://fonts.gstatic.com/s/notoserifmalayalam/v32/JIAZUU5sdmdP_HMcVcZFcH7DeVBeGVgSMEk2cmVDq1ihUXL1t-xfnQ.ttf |
| `notoserifmalayalam/Noto_Serif_Malayalam-normal-700.ttf` | 104332 | `c317c0c785a88a312d99daaee5d101250cb5d29a1160c569fa3b53c117e04eda` | https://fonts.gstatic.com/s/notoserifmalayalam/v32/JIAZUU5sdmdP_HMcVcZFcH7DeVBeGVgSMEk2cmVDq1ihUXL1UOtfnQ.ttf |
| `notoserifgurmukhi/Noto_Serif_Gurmukhi-normal-400.ttf` | 66024 | `7ec896c4dbaa6bba99c67931e6ffe26209747cef46f49b7f4dc34377872a5c35` | https://fonts.gstatic.com/s/notoserifgurmukhi/v22/92z-tA9LNqsg7tCYlXdCV1VPnAEeDU0vLoYMbylXk0xTCr6-eRTN.ttf |
| `notoserifgurmukhi/Noto_Serif_Gurmukhi-normal-700.ttf` | 66000 | `8896469ba21fae666266e81fa46f237f367d12a7918a2db75cb400aa66dc8bc3` | https://fonts.gstatic.com/s/notoserifgurmukhi/v22/92z-tA9LNqsg7tCYlXdCV1VPnAEeDU0vLoYMbylXk0xTCr5ZfhTN.ttf |
| `notonastaliqurdu/Noto_Nastaliq_Urdu-normal-400.ttf` | 527620 | `b6f46e3874b4b72b46aaf6a7cbf57b38664755caafd0824f1172743df3b232cb` | https://fonts.gstatic.com/s/notonastaliqurdu/v23/LhWNMUPbN-oZdNFcBy1-DJYsEoTq5pudQ9L940pGPkB3Qt_-DK0.ttf |
| `notonastaliqurdu/Noto_Nastaliq_Urdu-normal-700.ttf` | 528488 | `436c780c80bebadeda9076051dfe5827a73c564a91326454916bd25d53fd95a1` | https://fonts.gstatic.com/s/notonastaliqurdu/v23/LhWNMUPbN-oZdNFcBy1-DJYsEoTq5pudQ9L940pGPkB3Qjj5DK0.ttf |
| `notosansmeeteimayek/Noto_Sans_Meetei_Mayek-normal-400.ttf` | 45276 | `53c963b84b4eeec05837dcb697d22a9c806bf5b740e4e72bb91fb74cb7269e63` | https://fonts.gstatic.com/s/notosansmeeteimayek/v20/HTxAL3QyKieByqY9eZPFweO0be7M21uSphSdhqILnmrRfJ8t_1TJ_vTW.ttf |
| `notosansmeeteimayek/Noto_Sans_Meetei_Mayek-normal-700.ttf` | 45248 | `3d001177f43a023ee8440dd3417b746ee5535d5f9383cfd5141d5a246231edba` | https://fonts.gstatic.com/s/notosansmeeteimayek/v20/HTxAL3QyKieByqY9eZPFweO0be7M21uSphSdhqILnmrRfJ8t_1Qu-fTW.ttf |
| `notosansolchiki/Noto_Sans_Ol_Chiki-normal-400.ttf` | 35812 | `0ccbdac61de5d2a2f17a2f841ddff3cef41af21028d3379bc016ae644da0e0a8` | https://fonts.gstatic.com/s/notosansolchiki/v31/N0b92TJNOPt-eHmFZCdQbrL32r-4CvhzDzRwlxOQYuVALWk267I.ttf |
| `notosansolchiki/Noto_Sans_Ol_Chiki-normal-700.ttf` | 35788 | `0906de1281bdb209777e614e3069d2ad43143bedcb0562abe21c7e6fa1ed4b6f` | https://fonts.gstatic.com/s/notosansolchiki/v31/N0b92TJNOPt-eHmFZCdQbrL32r-4CvhzDzRwlxOQYuVALY4x67I.ttf |
