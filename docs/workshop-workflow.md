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
   generate at once; you see them in your interface language, and the generator is given the English it was made for.
   **Options** holds the generator's language (45 of Beuk's 54 book
   languages; it starts on the book's language, or on English where it has no words of that language yet), genre, era and the seed.
4. **Accept or dismiss.** Candidates live in the panel only. **Accept** writes the item into the book; **Dismiss**
   drops it from the list. Names and titles shown once for a book, language, era and kind are not shown again on this
   device (the list is kept in the browser, never in the book); "Allow them again" clears it.
5. **Use what you accepted** (the "Saved in this book" list under the candidates):
   - a name can **rename a Covenant character in the manuscript**: Beuk lists every place the character's name or a
     name it is also called stands as a whole word (chapter titles, subtitles, text), with its context and the cases
     found; untick any place to keep it; Rename changes only the ticked places, once each, and can change the
     Covenant entry's name too. History keeps a snapshot first (as with every automatic snapshot, not on an empty desk or the untouched sample book), and the toast's Undo puts the places back; removing an accepted name takes a snapshot first too. The
     exports print the manuscript as it is: nothing is substituted when you export;
   - a book title can be **applied** as the book's title (and subtitle) or saved to the Notebook;
   - a chapter name can be **applied** to the chapter open on the desk;
   - an epigraph can be **attached** under the open chapter's title (and taken off again). Replacing a different
     epigraph asks first, showing the one there and the one coming; the same one again changes nothing. Every attach,
     replace and remove saves History's snapshot first (`wsepigraph`) and offers Undo, which puts the previous epigraph
     back only while the chapter still holds what was written (2026-12-11; `studio/src/workshop/EpigraphDialog.tsx`,
     `undoEpigraphChange` in `studio/src/generators/model.ts`);
   - a frame can be **inserted** at the end of the open chapter as a `::: insert` block;
   - a writing prompt can be saved to the Notebook;
   - an image prompt can be copied, saved to the Notebook, or inserted at the end of the open chapter as a
     `::: note` illustration brief with its alt text. A note is the writer's: the editor shows it as a note and no
     book output prints it (docs/book-format.md, `::: note`).

The headings these write into the book (a Notebook note's title, a brief's heading, a frame's heading) are in the
interface language; the generated names, quotes and fields are in the generator's language.

6. **Take it back from the Workshop** (V, 2026-12-02: "Whatever we insert in the chapter from Workshop should also be
   deleted from the chapter from Workshop"). The saved card offers the way back while it still applies:
   - an inserted frame or image brief: **Remove from “chapter”**, one button per chapter it went into, shown only while
     that chapter's text holds the exact block it gained, once, as a block of its own. If the writer changed it,
     moved it into other words or deleted it, the card says it changed since and offers nothing; if it is there more
     than once, the card says Beuk can't tell which one it inserted and offers nothing; if the chapter's text has not
     arrived in this tab, it says that;
   - an applied chapter name or book title: **Restore previous title** / **Restore previous book title**, shown only
     while the title still reads as applied. The subtitle goes back too, but only while it still reads as the apply
     left it;
   - each asks first and shows exactly what comes out (the block) or goes back (the title and subtitle, now and
     after); then History keeps a snapshot ("Before taking back a Workshop change"), the change is made, and the
     message has Undo, which puts it back exactly. Nothing else in the chapter is touched: never the writer's words.
   An item saved before 2026-12-02 has no record of where it went, so nothing is offered for it (it says nothing).

## For the engineer

| Piece | Where |
|---|---|
| The tab and the panel | `studio/src/shell/Shell.tsx` (`#tabBtnWorkshop`, `#panelWorkshop`), `studio/src/workshop/WorkshopPanel.tsx`, `studio/src/styles/workshop.css` |
| The offline generator | `studio/src/generators/deterministic.ts` (+ `eras.ts`, `world-names.ts`, `prng.ts`, `pools/*.json`) |
| Item types and schemas | `src/generators/types.ts`; post-validator `src/generators/validate.ts` with `src/generators/blocklist.json`; offensive-word screen `src/generators/offensive.ts` with `src/generators/offensive-words.json` |
| Writes into the book | `studio/src/generators/model.ts`; frame formatting `studio/src/generators/frames.ts` |
| Rename | `studio/src/generators/rename.ts` (search, apply, undo), `studio/src/workshop/RenameDialog.tsx` |
| Take back (remove an insert, restore a title) | `studio/src/generators/placements.ts` (the records, the statuses, remove/restore, undo), `studio/src/workshop/TakeBackDialog.tsx`; strings `src/i18n/strings/wsremove.json` (section 35 of `docs/strings-pending-signoff.md`) |
| Exports | `client/index.html` (the `chapter-epigraph` markup, Markdown and Word epigraph lines); the 2.0 export state carries `generated` (`studio/src/export/state.ts`) |
| Strings | `client/index.html` `GENERATORS_STRINGS` and `BEUK:ui-hi-mr`; drafts listed in `docs/strings-pending-signoff.md` section 32 |

- **Deterministic, with one exception.** The generator itself (`generateDeterministic`) is `mulberry32` seeded from
  the seed and the request's parameters (`canonicalJson`): the same request gives the same items, ids included, on any
  device. But for names and titles the panel also passes what it must leave out: the names and titles already shown
  for this book on this device (kept in the browser), the names already accepted, and the Covenant's names. Those differ
  from device to device and grow as you generate, so the same seed and settings in the panel do not always give the
  same list. The panel moves to the next seed (`chapter-1` → `chapter-2`) when a seed was already used for the same
  settings, so Generate never deals the same batch twice. Item ids are made by code from the seed, the item's place
  in the batch, the settings and the item's own text (`makeGeneratedId`), so two different texts never share an id.
- **Screened.** Every item, every text field, is checked against a published offensive-word list (LDNOOBW, CC BY 4.0,
  pinned in `src/generators/offensive-words.json`, which cites it and says which languages it has no list for) and
  the writer's own blocked list; an item that holds a listed word is not offered. Every batch then passes the
  post-validator (schema, no HTML or script, no real public figure as an epigraph's attribution).
- **One write path.** The panel holds no copy of the book. It reads the BookProvider's Y.Doc and writes through the
  book's own doors: `generated`, `notebook` and `meta` through `setMetaValue` (the editor's one write door); a
  chapter's title, subtitle and `epigraph` on its section map; a chapter's text in its body doc, diffed in as the
  chapter operations write it, and refused while that chapter's text has not arrived in the tab. The snapshots before
  a rename, before removing a name and before taking a write back are the studio's own `autoSnapshot` (kinds
  `wsrename`, `wsremove`, `wstakeback`, and since 2026-12-11 `wsepigraph`). Until 2026-12-02 1.0's `normalizeHistory`, the reader and the schema knew
  none of these kinds and turned them into `null` on History's next read (shown without a name, never pruned); all
  three now keep their kind.
- **Placements: what a saved item wrote into the book.** Each insert and each applied title made from a saved item is
  recorded on that item (`placements`, `src/generators/types.ts`): an insert's chapter id and the exact text the
  chapter gained, read back from the chapter after the write; an applied title's title and subtitle before and
  after. An apply that changed nothing records nothing. The record is in the book, so it travels with it (other
  devices, the backup, the shelf); accepting the item again keeps it. The take-back reads the book again when the
  writer confirms: an insert comes out only when the chapter holds the recorded block exactly once as a block of its
  own (it starts the text or follows a blank line, and ends the text or is followed by one), and only that block and
  one blank line go; a title goes back only while it reads as applied. The records it clears come back with Undo.
  Undo itself writes only while the book still holds what the take-back wrote, and otherwise says so.
- **Storage.** Accepted items are the optional top-level `book.generated`
  (`names`, `titles`, `chapters`, `epigraphs`, `frames`, `prompts`, `imagePrompts`); see
  `docs/book-format.md`. A book that never used the Workshop has no `generated` and serializes as before. Once the Workshop has written a list, the list stays when its last item is removed (an empty list), so an item another device accepts into it at the same moment is kept when the two merge; `serializeBook` leaves out a `generated` whose lists are all empty.
  All seven lists merge per item by id across devices (`KEYED_PATHS`).
- **Exports never generate, and never substitute.** They read what the book stores and print the manuscript as
  it is (V's ruling, 2026-12-01). Tested: the epigraph in the EPUB (the server's and the studio's), Word, Markdown and
  the standalone HTML, and that an accepted name appears in none of them unless the writer renamed the text
  (`tests/generators-builder.test.ts`, `studio/test/workshop-exports.test.ts`). Not checked separately: the print PDF.
- **Tests.** `tests/generators-deterministic.test.ts`, `tests/generators-builder.test.ts`, `tests/generators-ids.test.ts`
  and `tests/generators-offensive.test.ts` (engine, pools, validator, ids, the screen, EPUB);
  `studio/test/generators-model.test.ts` (every write, merging, an emptied list beside a concurrent accept, reload),
  `studio/test/workshop-rename.test.ts` (aliases, unticked places, one Undo, no chaining),
  `studio/test/workshop-ui.test.tsx` (Generate gives the generator's batch, Accept survives a reload, Rename only when
  confirmed, no provider or key field), `studio/test/workshop-exports.test.ts`, `studio/test/workshop-noteids.test.ts`,
  `studio/test/workshop-serialize.test.ts`, `studio/test/workshop-strings.test.ts`;
  `studio/test/workshop-placements.test.ts` (records written and read back through every round trip, the exact-block
  search, remove/restore and Undo, the snapshot kinds), `studio/test/workshop-takeback-ui.test.tsx` (insert, remove,
  Undo, byte for byte; apply, restore, Undo; a changed and a doubled block offer nothing),
  `studio/test/workshop-takeback-strings.test.ts`.
