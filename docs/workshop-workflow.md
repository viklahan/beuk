# The Workshop — how it works

The Workshop is the studio's fourth centre tab (after Chapter Content, Typography Studio and Outline). It makes names,
book titles, chapter names, epigraphs, fictional documents ("frames"), writing prompts and image prompts for the open
book. It works offline: there is no provider to choose, no account or key, and no network call (V's ruling of
2026-12-01, "Offline only, drop Gemini"). Gemini's first build had an optional Gemini provider with the writer's own
key; it was taken out before this shipped.

## For the writer

1. **Open a book, then the Workshop tab.** With no book open the tab is disabled, as Outline is. In Zen it is hidden.
2. **Pick what to make.** Three groups: *Names & Titles* (names, book titles, chapter names), *Manuscript* (epigraphs,
   frames) and *Prompts* (writing prompts, image prompts). Each has its own controls in one row (kind, gender, style,
   era, premise…) and one **Generate** button, which makes five candidates.
3. **Story presets** (for titles, chapter names and prompts) fill Genre, Era and Premise from a sample setup and
   generate at once; the setups are in English. **Options** holds the generator's language (any of Beuk's 45 book
   languages; it starts on the book's language), genre, era and the seed.
4. **Accept or dismiss.** Candidates live in the panel only. **Accept** writes the item into the book; **Dismiss**
   drops it from the list. Names and titles shown once for a book, language, era and kind are not shown again on this
   device (the list is kept in the browser, never in the book); "Allow them again" clears it.
5. **Use what you accepted** (the "Saved in this book" list under the candidates):
   - a name can be **bound to a Covenant character**: the exports then print the name in the character's place. The
     book's text keeps the character's own name. History keeps a snapshot of the book before each binding change;
   - a book title can be **applied** as the book's title (and subtitle) or saved to the Notebook;
   - a chapter name can be **applied** to the chapter open on the desk;
   - an epigraph can be **attached** under the open chapter's title (and taken off again);
   - a frame can be **inserted** at the end of the open chapter as a `::: insert` block;
   - a writing prompt can be saved to the Notebook;
   - an image prompt can be copied, saved to the Notebook, or inserted at the end of the open chapter as a
     `::: note` illustration brief with its alt text.

The headings these write into the book (a Notebook note's title, a brief's heading, a frame's heading) are in the
interface language; the generated names, quotes and fields are in the generator's language.

## For the engineer

| Piece | Where |
|---|---|
| The tab and the panel | `studio/src/shell/Shell.tsx` (`#tabBtnWorkshop`, `#panelWorkshop`), `studio/src/workshop/WorkshopPanel.tsx`, `studio/src/styles/workshop.css` |
| The offline generator | `studio/src/generators/deterministic.ts` (+ `eras.ts`, `world-names.ts`, `prng.ts`, `pools/*.json`) |
| Item types and schemas | `src/generators/types.ts`; post-validator `src/generators/validate.ts` with `src/generators/blocklist.json` |
| Writes into the book | `studio/src/generators/model.ts`; frame formatting `studio/src/generators/frames.ts` |
| Exports | `client/index.html` (`resolveBoundText` / `resolveBoundSection`, the `chapter-epigraph` markup, Markdown and Word epigraph lines); the 2.0 export state carries `generated` (`studio/src/export/state.ts`) |
| Strings | `client/index.html` `GENERATORS_STRINGS` and `BEUK:ui-hi-mr`; drafts listed in `docs/strings-pending-signoff.md` section 29 |

- **Deterministic.** A batch is `mulberry32` seeded from the seed and the request's parameters
  (`canonicalJson`); the same seed and settings give the same list on any device. The panel moves to the next seed
  (`chapter-1` → `chapter-2`) when a seed was already used for the same settings, so Generate never deals the same batch
  twice. Item ids are made by code (`makeGeneratedId`). Every batch passes the post-validator (schema, no HTML or
  script, the blocklist, no real public figure as an epigraph's attribution).
- **One write path.** The panel holds no copy of the book. It reads the BookProvider's Y.Doc and writes through the
  book's own doors: `generated`, `notebook` and `meta` through `setMetaValue` (the editor's one write door); a
  chapter's title, subtitle and `epigraph` on its section map; a chapter's text in its body doc, diffed in as the
  chapter operations write it, and refused while that chapter's text has not arrived in the tab. The binding snapshot
  is the studio's own `autoSnapshot` (kind `wsbind`).
- **Storage.** Accepted items are the optional top-level `book.generated`
  (`names`, `titles`, `chapters`, `epigraphs`, `frames`, `prompts`, `imagePrompts`, `bindings`); see
  `docs/book-format.md`. A book that keeps nothing from the Workshop has no `generated`, so it serializes as before.
  All seven lists merge per item by id across devices (`KEYED_PATHS`).
- **Exports never generate.** They read what the book stores. Tested: the epigraph and a bound name in the EPUB (the
  server's and the studio's), Word, Markdown and the standalone HTML (`tests/generators-builder.test.ts`,
  `studio/test/workshop-exports.test.ts`). Not checked separately: the print PDF.
- **Tests.** `tests/generators-deterministic.test.ts` and `tests/generators-builder.test.ts` (engine, pools,
  validator, EPUB); `studio/test/generators-model.test.ts` (every write, merging, reload),
  `studio/test/workshop-ui.test.tsx` (Generate gives the generator's batch, Accept survives a reload, no provider or key
  field), `studio/test/workshop-exports.test.ts`, `studio/test/workshop-strings.test.ts`.
