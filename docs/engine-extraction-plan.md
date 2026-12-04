# Moving Beuk's engine out of `client/index.html`

Status: **plan, not started.** For after the invitee test window. Written 2026-12-02 at V's request ("why are we still working with 1.0?"). The numbers are measured on main `e699cb82`.

## Why

2.0 replaced 1.0's **interface**. It did not replace 1.0's **engine**. `client/index.html` still holds:

- the code that makes the book: `buildBookCss` (every book's stylesheet), the Word export (`buildDocx*`), and the code the EPUB and print builds run;
- every interface string in all 15 languages (`UI_STRINGS` and its feature blocks);
- the Typography Studio's controls (markup and handlers, shown inside 2.0 through the Style session).

The 2.0 studio loads that code as "the closure" (`studio/scripts/extract-closure.mjs`). The server's EPUB build extracts the same declarations (`src/book/epub/closure.ts`, `EPUB_ROOTS`). That sharing is why the studio, the server and every export agree byte for byte. Keeping it during the 2.0 migration was the right call: the exports are the product, and rewriting the engine together with the UI would have moved every export at once.

The cost shows up every day. On 2026-12-02 every PR conflicted in this file or in the sign-off doc that tracks its strings:

- the Workshop's strings collided with sections 30 and 31;
- a z-index in one rule changed the top bar's text rendering;
- the label, the ruler Undo and the Workshop each needed a CHANGELOG/strings merge.

## What's there (measured on main e699cb82)

| | |
|---|---|
| `client/index.html` | 100,423 lines |
| String entries (one per line) | ~23,500, plus 484 one-line pack rows, in 39 `*_STRINGS` blocks |
| `buildBookCss` | 451 lines (from line 32,722) |
| Word export | 5 `buildDocx*` functions |
| `BEUK:` feature markers | 2,596 |
| Tests that already hold the engine to its output | `book-epub-parity`, `book-epub-closure`, `book-wrap-parity`, `book-wrap-closure`, `book-insights-closure`, `book-langs-epub`, `epub-rtl-table-bidi`, the DOCX size pins, ~522 page self-checks (`tools/page-selfchecks`), the studio suite, CI e2e |

## The rules for every step

1. **Strangler, not rewrite.** Move one piece into a TypeScript module that the studio, the server and print all import. The old code calls the new module until nothing calls the old code, and only then is the old code deleted.
2. **Exports don't move.** Every step ends with every real test book's EPUB (kdp, generic, apple), print CSS and DOCX **byte-identical** to the golden set from step 0. A difference is either a bug or a deliberate change with its own PR and V's word.
3. **One step, one PR, one deploy.** Each step is small enough to review and to roll back on its own.
4. **No behaviour or look changes inside a move.** Improvements come after, as their own PRs.
5. **The existing gates stay green:** CI, the page self-checks as the ledger says, and the Legion p95 typing gates.

## Steps

### 0. A golden snapshot (half a day)
`tools/golden/`: for every book in `tests/fixtures/books/real/` plus the Testbooks set, build EPUB ×3 platforms, the print CSS, the DOCX and the standalone HTML, and record a sha256 per file (timestamps masked, as `epub-parity` does). One command compares a branch against the snapshot. This is the safety net for every later step. It extends `tools/book-corpus/epub-parity.mjs`; it doesn't replace it.

### 1. Strings out of the HTML (2–3 days): the biggest win
- Source of truth becomes `src/i18n/packs/<lang>.json`, one file per language, with keys grouped by feature.
- The `UI_STRINGS` blocks in `client/index.html` become a **generated** block, rewritten by a script from the JSON and never edited by hand. A CI check fails if it's stale. The closure and the 1.0 page still find `UI_STRINGS` where they expect it, so no engine code changes.
- `studio/scripts/extract-studio.mjs` reads the JSON instead of parsing HTML.
- The sign-off doc stops numbering by integers: one file per change, `docs/signoff/2026-12-02-ruler-undo.md`, with status in its front matter. No more section-30 collisions; the tests read the folder.
- **Done when:** the golden set is identical, all string tests are green, and two PRs that each add strings no longer conflict.

**Step 1's design, researched 2026-12-02 on main 32f3db7f:**
- **62 files read the strings straight out of `client/index.html`:** the 4 server closures (`src/book/{epub,insights,studio,wrap}/closure.ts`), `studio/scripts/extract-studio.mjs` and `extract-closure.mjs`, a few studio sources, and about 50 tests. So the move must not change where they read.
- **Sources:** `src/i18n/strings/<feature>.json`, one file per feature block (e.g. `rulerundo.json`), each holding all 15 languages plus the block's own header comment. A new feature adds a new file, so two PRs no longer edit the same source.
- **The 39 blocks in `index.html` become generated** (`npm run strings`) in exactly today's layout: one-line pack rows where they're one-line today, Hindi/Marathi inside `BEUK:ui-hi-mr` with their per-key comments. The 62 readers keep working, untouched.
- **Acceptance:** a round trip. Parse today's 39 blocks into the JSON files, regenerate, and `client/index.html` must come out **byte-identical**. Then the golden snapshot (step 0) shows no export moved.
- **Conflicts:** the JSON sources don't collide. A conflict inside the generated block is mechanical: keep either side, run `npm run strings`. A CI check fails if the block is stale.
- **Later, separately:** point `extract-studio.mjs` at the JSON instead of the HTML, and the tests at the JSON one family at a time.

### 2. `buildBookCss` to `src/book/css/` (2–3 days)
- A pure TypeScript function `bookCss(theme, scope, opts)`, moved verbatim first and tidied only after the golden set holds.
- The closure gets it as an import. The extraction learns to include a module (a small change to `extract-closure.mjs` / `closure.ts`), or the closure's `buildBookCss` becomes a one-line call into the module.
- **Done when:** the golden set is identical; `book-epub-parity` and `book-wrap-parity` are green; the print renderer's CSS hash is unchanged.

**Step 2 as built (2026-12-02, branch `refactor/bookcss-module` off main dca9b7a4):**
- **Source:** `src/book/css/bookCss.ts`, `composeBookCss(input)`: buildBookCss's body moved verbatim, a pure function. The only edits are the reads of the page's world, which became named inputs: the theme, the sections and box-set volumes, the two font stacks, the leading, the direction, the whole-plate and KDP-backdrop switches, three constants (`INSERT_CARD_LOOK`, `MARGIN_INKS`, `CHAPTER_TITLE_EM`), and the rule lists the page's helpers make (header design, Fine-tune, display faces, book colour, the margin column).
- **How every consumer gets it:** `npm run engine` (`tools/engine/engine.mjs`) writes the module back into `client/index.html` as the generated block `BEUK:generated:bookcss`: the function's own text with `export` and the type annotations cut out, nothing else touched. 1.0's `buildBookCss(scope)` stays the one entry point: a thin wrapper that reads `state` and the helpers and hands `composeBookCss` the results. The closures (server EPUB, the studio's main, preview and print) lift by name from the page as before; the only list change is `composeBookCss` in `EPUB_CLOSURE`. `tests/engine-generated.test.ts` is CI's stale-block check; `npm run engine -- --check` says the same.
- **Rejected:** (b) loading the module as its own `<script>`: every extraction reads the one inline script, so the server closures, `extract-closure.mjs` (main, preview, print, sample, oracle modules) and their tests would each have to learn a second source, and the 1.0 page, its service worker and its CSP would gain a file, all in the same PR as the move. (c) importing the module straight into the studio and the server sandboxes: the server's EPUB code runs in a `node:vm` context built from source text, so it would need a host function across the realm or a second code path; worth doing per consumer later, once nothing reads the page's copy. Compiling with TypeScript's emitter was tried first and dropped: it re-flows call arguments and leaves trailing spaces, so the page's copy would no longer read like the source.
- **Proof it didn't move:** golden set identical (11 books × 11 platforms, 6260 files; 11 books, 121 outputs); `studio/test/book-css-standard.test.ts` against 2640 combinations (10,560 stylesheets: 15 presets × 4 header styles × design on/off × ltr/rtl × 11 variants × 4 scopes) and the 22 package stylesheets recorded on dca9b7a4 before the move; main's own function, run with its helpers stubbed, against the module on 640 input combinations: all identical.
- **Left for later tidying (own PRs):** move the three constants and the pure helpers (`titleFineTuneRules`, `headerDesignRules`, `marginColumnRules`, `displayFaceRules`' rules) into `src/book/css/`; point the studio and the server at the module directly, one consumer at a time; then delete the page's copy. The drop cap's size was dropDepth × 0.92 as JavaScript multiplies it (3 lines wrote 2.7600000000000002em); V said yes on 2026-12-02 and it is rounded (Math.round(dropDepth × 920) / 1000: 1.84 / 2.76 / 3.68) in its own PR, every recording re-recorded after proving that this value was the only difference.

### 3. The Word export to `src/book/docx/` (2 days)
Same pattern. **Done when** every book's DOCX bytes are unchanged (the untouched sample stays 215,894 B; see "The sample's size" below).

**Step 3 as built (2026-12-02, branch `refactor/docx-module` off main ac9ad4b1):**
- **Source:** `src/book/docx/docx.ts`, nine functions of their input, moved verbatim: the document's three steps (`composeDocxDocumentStart` / `Section` / `End`, the bodies of `docxDocumentStart` / `docxDocumentSection` / `docxDocumentEnd`), the numbering (`composeDocxNumberingXml`), the styles (`composeDocxStylesXml`), the relationships (`composeDocxDocumentRelsXml`), the package's file set (`composeDocxFiles`), the paragraph look (`docxParaLookOf(theme)`) and the spacing (`docxBookSpacing`, moved whole under its own name: it read nothing of the page). The only edits are the reads of the page's world, which became named inputs: `state.meta` / `sections` / `theme`, the three collectors as each builder read them (`docxNums`, `docxLinks`, the columns flag `docxHadColumns`), `DOCX_PAGE_PROPS`, `esc`, `docxTitleRunProps`' result, and the page's own Word helpers the document calls (`docxPara`, `docxRun`, `docxInlineRuns`, `docxPageBreak`, `docxContentParas`, `collectDocxNotesFrom`, `notesAsShown`, `sectionLabel`, `halfTitleLine1/2`, `copyrightPageParas`, `tocHeadingOf`, `inBook`, `noteMarkShown`), handed in as functions so they run where and when they always ran.
- **How every consumer gets it:** as in step 2. `npm run engine` writes the module back as `BEUK:generated:docx` (no generator change: the module is in the subset it cuts). 1.0's `buildDocxFiles(look, made)`, `buildDocxDocumentXml` and its three steps, `buildDocxNumberingXml`, `buildDocxStylesXml(look)`, `docxDocumentRelsXml` and `docxParaLook` keep their names and signatures as thin wrappers (`docxDocumentInput()` gathers the document's input afresh at each step). The writes stay in the wrappers, in their old order: `docxDocumentStart` clears the columns flag, `docxDocumentRelsXml` closes the link collector, and `buildDocxFiles` resets the collectors before the document and hands an object literal, whose values are evaluated in the old array's order. No closure list changed: the server's `EPUB_CLOSURE` stays 371 names (the Word builders are not reachable from its roots); the studio's main closure lifts the new functions by reachability (2154 → 2163 declarations).
- **Stays in the page, and why:** the runs and paragraphs (`docxRun`, `docxInlineRuns`, `docxLinkWordRuns`, `docxPara`, `docxPageBreak`, `docxColumnBreak`, the redaction runs), `docxContentParas` and `collectDocxNotesFrom`: the container kinds, the manuscript, the ACX scripts and the server's EPUB closure share them, and they write the three collectors, page-level `let`s a generated block cannot hold. `DOCX_PAGE_PROPS` and `DOCX_PLAIN_LOOK` (constants, read by `docxColumnBreak` and the ACX scripts too); `docxTitleRunProps` (Fine-tune's helpers, shared with `buildBookCss`); the zip, the job and the download (`buildDocxBlob`, `docxDocumentXmlMade`, `downloadDocx`).
- **Proof it didn't move:** golden set identical (EPUB 11 books × 11 platforms, 6260 files; page 11 books, 121 outputs, 88 of them the Word parts); `studio/test/docx-standard.test.ts` against what main made on ac9ad4b1, recorded and committed before the move: every part of `buildDocxFiles` for 27 books (the 11 real fixtures, the 14 legacy ones, 1.0's sample, and a made book holding every kind of block, typed list marks, links, columns, notes, a Part, two poem chapters, a chapter subtitle and epigraph, own copyright text, a named contents page and a half title) as stored and under 29 variants (the 15 presets, 8 indent depths incl. the ones Word reads as none, block, two Fine-tune steps, display faces, title-page lines that need escaping and none), plus every other way in (styles with a look handed in, the document again on its own, the manuscript, the ACX scripts' Word files, and the zipped .docx at once and a section at a time): 11,119 parts and 54 zip sizes, all identical; the block, run in a bare `vm` context, against the TypeScript module (`tests/engine-generated.test.ts`); the module's own contract (`tests/docx.test.ts`).
- **The sample's size:** 1.0's sample zips to **215,894 B**, not the 215,912 B in this step's line. Measured in headless Chromium on the real page (`buildDocxBlob()` after `applyBookDoc(buildSampleBook())`) on main ac9ad4b1, on this branch, and on e699cb82 (the commit this plan was measured on): 215,894 B each time. The recording test measures the same in the studio's closure, built at once and a section at a time. No test or script in the repo holds 215,912. It came from the prod smoke (a script outside the repo), which logged `the-lantern-coast.docx 215912 bytes` on 2026-12-01 and 12-02 after it had **typed an 18-character marker into the sample** (`Smoke` + a 13-digit timestamp) to prove a reload keeps it. So 215,912 was the smoke-edited sample, and 215,894 is the untouched one. That is the likely explanation, not a proven one: the 18 bytes match, but the smoke's own export wasn't re-run against an untouched sample. `docx-standard.test.ts` pins 215,894.
- **Since BEUK:wordtitle (2026-12-03):** the Word title page is a page of its own, so every Word document has one more page break (43 B and its newline). The untouched sample is now **215,938 B**, and the prod smoke, with its 18-character marker typed, should read 215,956 B.
- **Left for later tidying (own PRs):** point the studio and the server at the module directly, one consumer at a time, and then delete the page's copy; the runs and paragraphs can follow once the collectors are an object handed in rather than page-level `let`s.

### 4. The Typography Studio panel as a 2.0 component (3–4 days)
- `studio/src/style/TypographyStudio.tsx` writes the theme directly through the Style session. Fine-tune's controls, and any later ones, live there.
- The 1.0 markup stays for `STUDIO_CLASSIC` until V decides (see below).
- **Done when:** a studio test covers every control; screenshots at 1280 and 390 px, Paper and Candlelight, match the current panel; the self-checks hold.

### 5. After that, piece by piece
The EPUB file builder (`epubFiles`), print, the import. Each step has the same shape: module, import, golden set, delete.

**Estimate for 0–4:** about 1.5–2 weeks of steady work. That's an estimate, not a promise. Step 1 alone removes most of today's merge pain.

## Risks and their guards

| Risk | Guard |
|---|---|
| An export changes by a byte nobody noticed | Golden snapshot on every PR (step 0) |
| The closure breaks after a move (missing declaration) | `book-*-closure` tests; `closure.ts` throws naming the missing declaration |
| The studio and the server drift apart | One module imported by both; parity tests |
| A string lost in the JSON move | The generated block diffed against today's: same keys, same text, all 15 packs |
| Interface looks shift | Page self-checks, e2e screenshots, the look guard |

## Decisions for V (before step 1)

1. **`STUDIO_CLASSIC`:** keep serving the old 1.0 page at all? If not, the 1.0 markup and its handlers can go once step 4 lands, which shrinks the file a lot.
2. **Strings home:** `src/i18n/packs/<lang>.json` (proposed) or somewhere else.
3. **The sign-off doc:** split it into one file per change (proposed), or keep one file and number sections at merge time.

## Not in this plan
- No change to how books look or export. That's the point.
- No new framework. The stack (TypeScript, React/Vite studio, Node/Express, Postgres) stays; only where the engine code lives changes.
