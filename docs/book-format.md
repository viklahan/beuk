# Book format v1

Reference for the JSON a Beuk book is stored as. It is written for engineers who read or write books: the 2.0 studio, the server, import and export tools.

"CI:n" is a line of `client/index.html` at `main` @ `03c1928`. Code lives in `src/book/`: `schema.ts` (the shape), `upgrade.ts` (the legacy steps), `read.ts` (`readBook`). The field inventory this doc is built from is `docs/superpowers/specs/2026-10-30-beuk-book-format-inventory.md`.

## Purpose

Beuk 1.0 never had a spec. The studio's `serializeBook` (CI:50139) writes the book, `applyBookDoc` (CI:50199) reads it, and the server stores the result as an opaque object. This format is that behaviour written down, with a reader that opens every book 1.0 ever wrote.

Three rules:

- **The reader never rejects a book.** `readBook` never throws. A book that is not an object becomes the empty scaffold, with a warning.
- **The reader never loses a writer's data.** See [The lossless rule](#the-lossless-rule).
- **The server observes; it does not enforce.** A format problem is recorded, never turned into a failed save.

## Versioning rules

The book carries `formatVersion`. 1.0 did not write it, so older books lack it.

| `formatVersion` | What `readBook` does |
|---|---|
| missing | A v1 book written before versioning. Every upgrade step runs where its detection matches. |
| `1` | v1. Upgrade steps still run where their detection matches. |
| an integer above 1 | `status: "newer"`. The book is passed through untouched: no upgrades, no defaults. Warning `format-newer`. |
| anything else | Warning `format-invalid`, the raw value goes to `preserved`, and the book is read as if it had none. |

`readBook` returns `{ status, book, upgrades, warnings, preserved }`. `status` is `"ok"`, `"newer"` or `"failed"`.

- **Check `status` before using `book`.** With `"newer"`, `book` is the input passed through, not a validated BookV1. With `"failed"` (reading itself threw), `book` is the empty scaffold and the input is in `preserved` at path `""`, with a `read-failed` warning.
- A studio MUST NOT save a book read with status `"newer"` or `"failed"`.

- `upgrades` names the steps that fired, in order, plus one `defaults:<key>` entry for each top-level key it had to fill.
- `warnings` are `{ code, path, detail }`.
- `preserved` is `{ path, raw, used }`: a value the reader replaced, and what it used instead.

Reading a book that was already read changes nothing and fires no step except the record-only ones (see [Upgrade steps](#upgrade-steps)).

## Top-level keys

41 keys. "Optional" means `serializeBook` leaves the key out when empty. "Backfilled" means 1.0 always writes the key today, but older books lack it and `applyBookDoc` fills it on read; the schema accepts its absence.

| Key | Type | Optional | Default when missing | 1.0 |
|---|---|---|---|---|
| `formatVersion` | integer | yes | none (a book without it is v1) | new in 2.0 |
| `meta` | object | no | `bookMetaDefaults`; `bookId` is minted | CI:20519, CI:50215 |
| `theme` | object | no | `PRESETS[0].theme` | CI:50234 |
| `activePreset` | string or null | no | `"classic"` if the theme was missing, else null | CI:50244 |
| `colour` | `{accent, tint, dropCap?, printBlack?}` | yes | absent | CI:19425, CI:50246 |
| `outline` | `{tags, filters, threads?, fields?}` | yes | absent | CI:32974, CI:50259 |
| `sections` | array of section | no | the empty scaffold | CI:50099, CI:50255 |
| `activeId` | section id | no | first chapter, else first section | CI:50250 |
| `cover` | `{data, mediaType, ext, name}` or null | no | null | CI:42195, CI:50257 |
| `coverRecipe` | object or null | no | null | CI:42314, CI:50258 |
| `images` | array | no | `[]` | CI:35061, CI:50260 |
| `fonts` | array | no | `[]` | CI:19660, CI:50262 |
| `customThemes` | array | no | `[]` | CI:19650, CI:50263 |
| `exportPlatform` | string | no | `"generic"` | CI:20535, CI:50271 |
| `printTrim` | string: a trim id (`"6x9"`), or the writer's own size `"custom-<w>x<h><unit>"` (see [printTrim](#printtrim-the-writers-own-size)) | no | `"6x9"` | CI:20535, CI:50272 |
| `printRecto` | boolean | no | true | CI:20535 |
| `printLargePrint` | boolean | no | false | CI:20535 |
| `printPictureBook` | boolean | backfilled | false | CI:50275 |
| `printBleed` | boolean | backfilled | false | CI:50278 |
| `printMarginMode` | `"auto"` or `"custom"` | no | `"auto"` | CI:20536, CI:50285 |
| `printCustomMargins` | `{inside, outside, top, bottom}`, each 0 to 3 | no | `{0.625, 0.5, 0.6, 0.75}` | CI:20536, CI:50288 |
| `printHeadContent` | `titleauthor`, `title`, `author`, `chapter`, `none` | no | `"titleauthor"` | CI:50291 |
| `printHeadPlace` | `"top"` or `"bottom"` | no | `"top"` | CI:50292 |
| `printOmitChapterHead` | boolean | no | false | CI:50293 |
| `printOmitBlankHead` | boolean | no | true | CI:50294 |
| `printFolio` | `"centre"`, `"outer"`, `"none"` | no | `"centre"` | CI:20537, CI:50295 |
| `printNotes` | `"page"` or `"end"` | backfilled | `"end"` on read; a new book gets `"page"` | CI:50300, CI:20561 |
| `printTocLinks` | `true` | yes (written only when on) | off: the print interior's Contents entries are plain text. On, they link to their sections, for a PDF read on screen; the print-ready PDF never carries them | new in 2.0 (2026-12-09) |
| `printPoemStart` | `"page"` or `"follow"` | yes (written only when set) | absent: a poem starts as chapters do. `page`: on the next page, left or right; `follow`: below the poem before it | new in 2.0 (2026-12-22) |
| `printTypeset` | `false` | yes (written only when off) | on: Beuk's typesetting engine (`src/typeset`) sets the print interior's lines and pages. Off, the book is set as it was before the engine | new in 2.0 (2026-12-25) |
| `storeCheck` | object | no | `storeDefaults` | CI:49076, CI:49079 |
| `goals` | object | no | `{daily: 0, project: 0, deadline: ""}` | CI:31136 |
| `history` | array of entry | no | `[]` | CI:32183 |
| `historyPool` | `{images, fonts, covers, research?}` | no | empty pool | CI:32117 |
| `importReport` | object or null | no | null | CI:40252, CI:40266 |
| `bible` | `{entries, fields?, counts?}` | yes | absent | CI:24270, CI:50180 |
| `notebook` | `{notes}` | yes | absent | CI:26496, CI:50181 |
| `research` | `{files}` | yes | absent | CI:26557, CI:50182 |
| `removed` | array of entries | yes | absent | new in 2.0 (2026-12-08) |
| `audio` | object | no | normalized empty | CI:47267 |
| `manuscript` | object | backfilled | normalized empty | CI:46710, CI:50319 |
| `dictation` | `{lang, recent}` | no | `{lang: "", recent: []}` | CI:68706 |
| `generated` | `{names?, titles?, chapters?, epigraphs?, frames?, prompts?, imagePrompts?}` | yes | absent | new in 2.0: the Workshop (see "Generators" below) |

`serializeBook` writes 38 of these (all but `formatVersion`; `generated` only when the book has something in it) until 1.0 starts writing the version.

Unknown top-level keys are kept as written, with warning `unknown-key`.

## Nested structures

Every object is open: a key the schema does not know survives a read. Strings in the schema are structural only; the numeric caps live in the [limits](#limits) table.

| Structure | Fields | 1.0 |
|---|---|---|
| `meta` | `title`, `subtitle`, `author`, `publisher`, `isbn`, `language`, `langSource`, `langGuess`, `year`, `rights`, `description`, `a11ySummary`, `bookId`. Optional: `series`, `seriesNumber`, `legacyBookIds`, `titleSource`, `subtitleSource`, `authorSource`, `castHidden`, `rightsMode`, `ccLicence`, `firstPublished`, `editionHolder`, `arcRecipient` (see below), `houseEditor` (new in 2.0, 2026-12-23, extended 2026-12-24: what the writer told Aris, Beuk's own editor: `dismissed`, the findings put away, each `{id, kind, key, sec?, quote?, reason?, basis?, at?}`, with no `sec` for the whole book, optional `reason` (`meant`/`voice`/`fixed`), audit `basis` (`{rule, covenant?, model?}`) and date `at`; `secrets`, each `{id, name, words, knowers: [{id, who, name, learns}]}`, where a place (`learns`/`from`/`until`) is `{sec, quote?, at?}` or `null` for never; optional `voiceNotes` (`[{id, who, name, shorten, avoid}]`), `injuries` (`[{id, who, name, part, from, until}]`), `objects` (`[{id, name, words, neverCall?, who, whoName, from, until}]`), and `gone` (`[{id, who, name, from, until}]`). Every field is optional and absent until used. A History restore keeps the current `houseEditor`. Never printed or exported). | CI:20519, CI:20976 |
| `theme` | `bodyFont`, `headFont`, `fontSize`, `lineHeight`, `paraMode`, `indentDepth`, `headerStyle`, `dropDepth`, `smallCapsWords`, `ornament`, `justify`, `hyphens`. Optional: `headingFlourish`, `headingFlourishPos`, `titleScale` and `titleTracking` (the Typography Studio's Fine-tune: `smaller`/`standard`/`larger` and `tight`/`standard`/`open`/`wide`, written only when not `standard`; any other value reads as `standard`), `kerning` (Fine-tune, 2026-12-08: `on`/`off`, written only when `off`, which sets `font-kerning: none` and `"kern" 0` on the book's root; any other value reads as `on`), `header` (`number`, `title`, `subtitle`, each `{font, size, align, casing, above, below}`). | CI:19226, CI:19620 |
| `colour` | `accent`, `tint`, optional `dropCap` (the drop cap's own colour, written only when chosen), optional `printBlack` | CI:19425 |
| section | `id`, `kind`, `type`, `title`, `subtitle`, `number`, `content`, `dropCap`, `smallCaps`, `included`, `plateId`, `plateAlt`, `backdropId`, `backdropStrength`, `htLine1`, `htLine2`, `tocHeading`, `scenes`. Optional, present only when set: `plateFit` (`fill`, `whole` or `across`: the opening plate covers its page, cropped to its shape, is shown whole inside the margins, or is one picture across the plate's page and the opening's page; an older reader drops `across` and the plate fills its page; absent reads as `fill`, so a book saved before the field looks as it did); `mode` (`verse`: the chapter is a poem, Poem Mode; absent reads as prose) and `verseAlign` (`left` or `right`: the poem's lines are set left, or ranged to the end edge, the left in a right-to-left book; absent reads as centred); the poem's look, read only while `mode` is `verse`: `stanzaGap` (`tight` or `airy`: the space between stanzas; absent reads as the verse block's own), `stanzaKeep` (`false`: a stanza may break across a page; absent reads as kept whole where it fits), `poemBg` (`parchment`, `moonlight`, `blossom`, `sage`, `dusk` or `linen`: a light paper behind the poem in every surface and file; absent reads as the book's page). These fields say how the chapter's `content` is read and set, a new line as a line and a blank line as a stanza break, and never change it; switching Poem Mode off removes `mode` and leaves the others, so the choices are remembered. A Markdown export writes a poem chapter's running text inside a `::: verse` fence whose argument carries `left`/`right`, `gap=…`, `keep=auto` and `bg=…` where set; an import that finds a chapter made of one such fence opens it in Poem Mode with those fields, the lines inside unchanged (the import report's undo puts the fence back). Outline fields, each present only when set: `synopsis`, `status`, `tags`, `pov`, `threads`, `custom`. | CI:50099, CI:32939 |
| scene | `at`, `imageId`, `name`, `caption`, `alt` | CI:50122 |
| image | `id`, `name`, `mediaType`, `data`. Optional: `ext`, `credit {name, url}`. | CI:34535, CI:35061 |
| `cover` | `data`, `mediaType`, `ext`, `name` | CI:42195, CI:43563 |
| `coverRecipe` | `layout`, `bgType`, `bgColor`, `bgColor2`, `texture`, `bgImageId`, `title`, `subtitle`, `author`, `tagline`, `series`, `wrap`, `elements`, optional `bookText`. `wrap` has `trim`, `pages`, `paper`, `customFactor`, `blurb`, `quote`, `imprint`, `binding`, `hcSpine`, `hcSpineAllow`, `flapFront`, `flapBack`, `flapPhotoId`. `wrap.paper` is `white`, `cream`, `stdColor`, `premiumColor` or `custom`: the first four name KDP's published spine factors (the studio's `KDP_SPINE_IN`, which Store-ready reads too), `custom` uses `customFactor` as written. The two colour papers are new on 2026-11-30; an older studio's `normalizeWrap` reads them as `white`. Optional: `spine` and `back`, the spine's and back cover's own look (see below). Optional, present only once the writer moves or zooms the cover picture: `bgFocus {x, y}` (which part of the picture shows, each 0–1: 0 its left or top edge, 1 its right or bottom edge, 0.5 centred) and `bgZoom` (1 just fills the cover, up to 3). Absent reads as centred at 1×, so a book saved before the fields looks as it did; an older Beuk ignores them and draws the picture centred at 1×, and because its `normalizeCoverRecipe` writes only the keys it knows, the placement is dropped from the recipe when that older Beuk saves the book (or makes a cover with it). Out of range (focus outside 0–1, zoom outside 1–3) the reader keeps the value with an `over-limit` warning; the studio holds it to the nearest end. | CI:42286, CI:43006 |
| font | `id`, `name`, `family`, `ext` (`ttf` or `otf`), `mediaType`, `data` | CI:19660 |
| custom theme | `id`, `name`, `theme` | CI:19650 |
| `outline` | `tags [{name, colour}]`, `filters [{id, name, status, tags}]`, optional `threads [{id, name, colour, summary?, entries?}]` (BEUK:threaddetail: `summary` and `entries` omitted when empty), `fields` | CI:32974 |
| `bible` | `entries`, optional `fields`, `counts`. An entry has `id`, `type`, `name`, `aliases`, `description`, `notes`, `imageId`, `tags`, `exactCase`, `exclude`, and optionally `facts`, `links`, `changes`, `ai`, `scope`. | CI:24095, CI:24110 |
| `notebook` | `notes [{id, title, body}]`, each with optional `folder`, `secs`, `files`, `url`, `snippet` (`true`, stored only when true; BEUK:snippets), `at` | CI:26496 |
| `research` | `files [{id, name, mediaType, data, bytes}]`, `at` optional | CI:26557 |
| `removed` | `[{id, section, removedAt, anchor: {idx, prevId, nextId}}]`: a section the writer deleted, waiting in Recently removed until restored or emptied (never on a timer); `id` is the section's own id (the studio keeps the list keyed by it, so two tabs' deletes merge); `section` has a book section's shape; `anchor` is where it stood (its index and its neighbours' ids). Written only when it holds something. A section is in `sections` or in `removed`, never both: a delete and its entry are one write, Restore and History's section restore take the entry out, and the studio never shows an entry whose id is back in `sections`. Nothing that builds the book reads it. | new in 2.0 |
| `storeCheck` | `store`, `binding`, `ink`, `attestSpine` | CI:49074 |
| `goals` | `daily`, `project`, `deadline`; optional `days`, `dlDay`, `auto`, `start` | CI:31136 |
| `audio` | `narrator`, `format`, `rightsInClosing`, `include`, `pron`, `dismissed` | CI:47267 |
| `manuscript` | `legalName`, `address`, `phone`, `email`, `byline`, `surname`, `paper`, `font`, `italics` | CI:46710 |
| `dictation` | `lang`, `recent` | CI:68706 |
| `importReport` | `v`, `items` | CI:40252 |
| history entry | `id`, `name`, `at`, `words`, optional `auto`, `chop`, and either `doc` (older form) or `chopDoc` (packed form). In a packed doc, an image, font, research file or cover is a full object, `{ref}`, or `{ref, pool}`. | CI:32117 to CI:32202 |

`meta.arcRecipient` (optional, a string; 2026-11-28): the book is an advance review copy that was imported into Beuk, and this is the reader id Beuk's ARC stamp wrote into that EPUB's package as `<meta property="beuk:arc-recipient">` (`src/arc/stamp.ts`). The import sets it; nothing else does. Every EPUB export of the book itself (the studio's and the server's build; a box set that holds the book is a package of its own and does not) writes it back, with the `beuk:` prefix declared on `<package>`, and the book's copyright page holds the stamp line as the page's own text (`content`), so every export prints it. Absent on every other book, and an export of such a book is as it was. An older Beuk ignores the key and keeps it: 1.0 and the 2.0 studio keep meta keys they do not know when they save, and its reader keeps unknown keys; only its EPUB export does not write the id back. A value that is not a string is not usable: the reader removes it and puts it in `preserved[]`. Only an id of the stamp's own shape (`^[A-Za-z0-9_-]{8,64}$`, `ARC_PUBLIC_ID_RE` in `src/arc/stamp.ts`) counts: the import keeps no other, and a string of another shape is kept in the book as written but never written into an EPUB and never makes the book an ARC copy.

`coverRecipe.wrap.spine` and `coverRecipe.wrap.back` (spine and back cover customization; both optional, and a cover with neither follows the front):

| Key | Fields |
|---|---|
| `wrap.spine` | `bg`, `font` (`""` follows the front title font), `color` (`""` follows), `show` (`both`, `title`, `author` or `custom`), `text` (used when `show` is `custom`), `caps` (author in capitals, default true), `dir` (`auto`, `ttb` or `btt`), `iconTop`, `iconBottom` |
| `wrap.back` | `bg`, `font`, `color` (both `""` follow the front) |
| `bg` | `mode` (`front`, `solid`, `gradient` or `pattern`), `color`, `color2`, `dir` (`down`, `across`, `diag-down` or `diag-up`), `pattern` (`linen`, `speckle`, `vignette`, `dots`, `stripes`, `grid` or `diamonds`). Colours are `#rrggbb`. |
| icon | `kind` (`none`, `lucide` or `upload`), `name` (a Lucide icon key, PascalCase, for `lucide`), `picId` (a stored picture id, for `upload`) |

The studio replaces any value outside these lists with the follow-the-front default (no icon, default colour).

Binary fields (`images[].data`, `cover.data`, `fonts[].data`, `research.files[].data`, and the same inside history and `historyPool`) hold canonical base64 or a stored-picture ref, `beuk-pic:` plus a SHA-256 in hex. Base64 that is not canonical stays inline in 1.0 and is accepted. A dehydrated book from the server is therefore valid.

### Generators (`generated` and `section.epigraph`)

Optional top-level `generated`, written by the studio's Workshop tab (absent in a book that never used it; `serializeBook` leaves it out when all its lists are empty, so books without accepted items serialize unchanged), holds `{ names?, titles?, chapters?, epigraphs?, frames?, prompts?, imagePrompts? }`. Each list merges per item by `id`:

- `names[]`: accepted character and place names (`NameItem`: `id`, `kind`, `language`, `display`, `transliteration`, `gender`, `meaning`, `seedRef`).
- `chapters[]`: accepted chapter name suggestions (`ChapterNameItem`: `id`, `style`, `language`, `title`, `subtitle`, `note`, `seedRef`); can be applied directly to the active chapter's `title` and `subtitle`.
- `epigraphs[]`: accepted fictional epigraphs (`EpigraphItem`: `id`, `language`, `text`, `attributedTo`).
- `frames[]`: accepted fictional document frames (`FrameItem`: `id`, `kind`, `language`, `fields: { label, value }[]`).
- `titles[]`: accepted book titles (`BookTitleItem`: `id`, `style`, `language`, `title`, `subtitle`, `tagline`, `seedRef`); can be applied to `meta.title` and `meta.subtitle` or saved into `notebook.notes`.
- `prompts[]`: accepted writing prompts (`PromptItem`: `id`, `kind`, `language`, `title`, `prompt`, `hook`, `seedRef`); can be saved into `notebook.notes`.
- `imagePrompts[]`: accepted art-direction image prompts (`ImagePromptItem`: `id`, `use`, `medium`, `aspectRatio`, `language`, `title`, `prompt`, `altText`, `seedRef`); can be copied, saved into `notebook.notes`, or inserted into a chapter's `content` as a `::: note` block (the illustration brief, below).

Optional `placements[]` on a frame, an image prompt, a chapter name or a book title (2026-12-02) records what the Workshop wrote into the book from it, so it can be taken back: `{ kind: "insert", sectionId, text }` (the chapter and the exact block it gained), `{ kind: "chapterTitle", sectionId, titleBefore, titleAfter, subtitleBefore?, subtitleAfter? }` and `{ kind: "bookTitle", titleBefore, titleAfter, subtitleBefore?, subtitleAfter? }` (`null` before: there was none; the subtitle fields only when the apply set one). Absent on items saved before; a book without it reads as before. `history[].auto` also takes the Workshop's `wsrename`, `wsremove`, `wstakeback` and (2026-12-11) `wsepigraph`.

Optional `section.epigraph` (`{ text, attributedTo }`) attaches an epigraph directly under a chapter's opening title in the preview and in the EPUB, Word, Markdown and standalone HTML exports (the print PDF is not checked separately).

Optional `section.sceneCards` (`BEUK:scenecards`) holds per-scene planning cards for the Outline board and editor scene bar: an array of `{ at, title?, synopsis?, status?, pov?, tags? }` sorted by 0-based scene index `at` (`0` = opening scene before the first break, `1` = scene after the first break, and so on), one card per `at`. Present only when at least one card has content; empty cards are dropped on normalization. Out-of-range cards (`at >= scene count`) are kept rather than dropped so the writer can move or delete them. `sceneCards` is planning data only: it is kept separate from `section.scenes` (scene pictures, indexed by break) and never appears in EPUB, print PDF, PDF/X, Word, submission manuscript, ACX script, reader preview, or Read Aloud output. Books saved before `sceneCards` load identically, and books without `sceneCards` export byte-identically.

A `::: note` block in a section's `content` (`BEUK:writernote`, 2026-12-11) is the writer's own note in the text: an opener line `::: note`, optionally followed by words (the Workshop writes `::: note Illustration brief: <title>`), then its lines, then a closing `:::` line; like every `:::` block it runs to its close, to the next opener or to the end of the section, and the kind is read in any case. It is part of `content`, so the book file, a backup, the shelf and the history keep it character for character, and the studio's editor shows it as a note (a labelled block, never set as the book's text). It never prints: the preview, the print interior, the EPUB (the studio's and the server's), Word, the standalone HTML, the Markdown export, and a beta reader's share (its look and its reading copy) all leave it out with its fences, and the text either side is set exactly as it is without the note (`dropWriterNotes` in `client/index.html`, `markWriterNotes` in `src/shares/render.ts`; `studio/test/writer-note.test.tsx`, `tests/writer-note.test.ts`). Word counts, Insights, the narration script and Read Aloud were not changed by this step and were not checked for it. A Beuk before 2026-12-11 had no `note` kind and printed the block's lines as paragraphs.

A `::: signature` block in a section's `content` (`BEUK:signatures`, 2026-12-12) sets the writer's signature: an opener line `::: signature <family> | <left|center|right> | <sm|md|lg>` (the three parts optional; no family means the book's first signature font), then the caption's lines (a printed name, a place and date, each its own line), then a closing `:::` line. The signature itself is a font in the book's `fonts`: a single-glyph TrueType the studio makes from the writer's drawing or photo, its glyph at U+E090, with `kind: "signature"`, the `signatureKey` of the account's My signatures entry it came from, its `aspectRatio`, and its outline (`svgPath`, an SVG path of M, L, H, V, Q, C and Z commands, Y down, in a `svgWidth` x `svgHeight` box). `theme.titlePageSignature` (`{ family, placement?, size? }`, placement `below-author` (default), `above-author` or `replace-author`) puts one on the title page; removing the font removes the setting. The block's opener (the family, the alignment, the size) is markup and is never printed. What each output does: the preview, the print interior, the EPUB, the standalone HTML and a beta reader's styled share set the glyph in its own face (a class bound to the font, `sig-f-<hash>`; the share serves the font file) with the caption under it; Word and the submission manuscript set a PNG picture drawn from the outline (`signaturePng`), the caption's lines under it in one paragraph; a block whose font the book does not hold, or (in Word) whose font has no outline, is its caption alone; with no caption either it sets nothing. `replace-author` replaces only the printed name line, and only where a signature is set: the book's `meta.author`, the EPUB's and Word's metadata, the glyph's accessible name and the picture's alt text keep the name. The Markdown export keeps the block as written; the plain reading copy of a share shows its lines as text (as it does every block but `note`); the narration script and Read Aloud say the caption, never the opener; word counts skip the opener and closer lines. A Beuk before 2026-12-12 had no `signature` kind: it set the lines inside the block as running text, without its fences (read in the code, not run).

Optional `section.comments` and `section.revisions` (the Editorial Revision Studio, `studio/src/revision/model.ts`) are the writer's own notes on a chapter, kept beside its text, never in it. `comments` is an array of `{ id, category, anchor, body, replies [{ id, body, createdAt }], resolved, resolvedAt?, createdAt, updatedAt }`, `category` one of `general`, `prose`, `plot`, `continuity`, `fact`. A comment's `anchor` is `{ start, end, quote, prefix, suffix }`: text offsets into the chapter's `content`, the quoted words and up to 24 characters either side, by which the studio finds the passage again after edits (a passage it cannot find is shown as detached, never moved). `revisions` is an array of suggested edits `{ id, author, createdAt, updatedAt, rev, place, slice, deleted, context, occ?, marks?, note?, detached?, bodyAt? }` (`studio/src/revision/record.ts`, `anchors.ts`): `slice` the ProseMirror slice the suggestion would put there as JSON (its marks, and paragraphs with `openStart` / `openEnd` for a split; null for a deletion), `deleted` the plain text it would replace (`"
"` for a break between blocks), `context` `{ before, after }` up to 24 characters of plain text either side, `occ` `{ n }` how many times `deleted` with that whole `context` stood in the chapter when the suggestion was recorded, widened or carried (an earlier test build also wrote `k`, which is not read), `marks` the marks (ProseMirror mark JSON) typing over `deleted` gave when the suggestion was recorded or widened, by which Accept gives the suggested words the marks the replaced words gained or lost since, as typing over them would (absent in records made before 2026-12-11's re-check 7: applied as made), `author` the device's own id, and `detached: true` one that can never be placed (a record the studio could not place, or that a copy's seal detached). `rev` is a counter: 1 when the suggestion is made, one more each time it grows (typing at its end, a Backspace that widens it); its anchor entry carries the same number. `place` is `'anchors'` (its place is its anchor entry) or `'search'` (its place is looked for once, below); a record without `place` reads as `'search'`. `bodyAt` `{ client, clock }`, only on a `place: 'search'` record that a chapter operation (a split, a merge, the Undo of one) flagged against the text it wrote into the chapter's body, is the point that body write reached: the first placing waits until this device's body has reached it. It is never in a copy (backup, History snapshot, shelf or cloud save, Undo data). Records written before 2026-12-11's anchors may also hold `from`, `to` (Yjs relative positions), `blocks` and `was`; drawing and Accept never read them (only a split, merge or duplicate's placing reads an older record's `from`/`to`, in their context). Where a suggestion stands is not in its record. It is the entry under the record's `id` in the chapter's body doc, in a Y.Map named `suggest-anchors`: `{ from, to, rev }` (two Yjs relative positions as JSON, on the suggestion's own first and last characters) or `{ detached: true, rev }`. That map lives in the shared Yjs doc only: no book-format export, backup, History snapshot or cloud body carries it (a body is exported as its text, `src/book/editor/sections.ts`). The editor in the tab that changes the chapter writes the entries inside the same Yjs update as the text change (a drag, a split, a join, an undo or redo included), and typing next to a suggestion writes nothing; other tabs only read them. The studio draws a suggestion and accepts it only when its entry exists, is not detached, has the record's `rev`, resolves (neither anchor's character is deleted, and the ends are in order), and the words between the anchors are exactly `deleted`; otherwise it is shown as detached, with its words, to copy or reject, and cannot be accepted. It is never moved onto other words. `place: 'search'` marks a record whose place is looked for once, when its chapter is first opened and its body holds `bodyAt`: a record made before anchors (no `place`), a carried or restored one, and every record in a copy. The search places it only when `occ.n` is 1 and `deleted` with that whole `context` stands exactly once in the chapter now (a context shorter than 24 characters must reach the chapter's start or end); found, its entry is written with the record's `rev` (1 when it had none) and the record becomes `place: 'anchors'`; not found, `{ detached: true, rev }` is written, which nothing undoes (only rejecting it removes the record). A record without `occ` is detached on any search. So a suggestion on words that stand more than once (with their context) is placed again only if they stand once where it goes, and is otherwise detached. A copy of the book is written by the studio as follows, the live book untouched: a record drawn in the live book leaves as `place: 'search'` with its context and `occ` read from the live chapter now; a record that has anchors and is not drawn leaves `detached: true`; a record still waiting for its first placing leaves as it is without `bodyAt` (or detached, if its body has not received the text it waits for); a detached record leaves as it is. A record in the older offset form `{ id, kind, anchor, original, proposed, note?, createdAt }` (Gemini's first build) is read only as detached, its words kept. Each array is present only while it holds something. A suggestion changes the chapter's words only when the writer accepts it; with Suggest mode's switch off (`SUGGEST_MODE_AVAILABLE` in `studio/src/revision/state.ts`; on since 2026-12-23) the studio makes none, shows none and accepts none, and a book's stored `revisions` are kept as they are. These arrays are the book's form everywhere a book is read or written (backup, history, `exportBook`, `readBook`, the server's stored book); in the shared Yjs doc each note is its own entry of its section (`src/book/editor/notes.ts`), so concurrent changes to different notes, or to different fields and replies of one note, made in two tabs on one device merge, and the conversion happens at that boundary (`sections.ts`). Across devices there is no merge: the shelf saves the whole book, and two devices' concurrent saves are a conflict the writer settles by choosing a copy. An array stored whole still reads. A book saved by a build before per-note storage carries each note as a field `c:<id>` or `r:<id>` holding its stored form instead of `comments` / `revisions`; reading it folds those fields back into the arrays (the newer copy of a note by `updatedAt`, else `createdAt`, winning) and drops them, so they are never written out again. When a chapter is split, each note goes with the words it is on and is re-anchored there; a suggestion is placed where it was and mapped, block by block, to the same place in the text it goes to (a block maps only to the one block with the same content, when that content stands once on both sides), its context and `occ` read there, its anchor entry deleted in the same body-doc transaction that writes the new text, and the record flagged `place: 'search'` with `bodyAt` (one whose words and context stand more than once there is detached); one whose words span the cut stays on the first chapter, detached, and one that cannot be mapped is detached. When two chapters are merged, the second chapter's notes follow the first's, re-anchored in the joined text. A duplicated chapter's notes get new ids; its suggestions are mapped as above and get no anchor entries (`place: 'search'`). Undo restores both chapters' notes as they were (`studio/test/revision-chop.test.ts`, `studio/test/revision-suggest-chop.test.ts`). Neither is read by anything that builds the book or shows it to someone else: EPUB, print, Word, Markdown, standalone HTML, the preview, a beta reader's share and its look, and an ARC copy build byte for byte the same with or without them (`studio/test/revision-outputs.test.ts`, `tests/revision-privacy.test.ts`). The writer's own copies keep them: a backup (tested both ways), the shelf, and a Project Archive's book file (the same backup writer; not tested on its own). The schema does not list them; they survive a read as unknown keys do.

Ids: a section id is `s` plus 7 base36 characters; a `bookId` is `urn:uuid:<uuid>`. Legacy ids are upgraded (`bookId`) or warned about, never dropped.

### Enums

Where 1.0 enforces a value on load, the schema is strict and the reader replaces a bad value (see [The lossless rule](#the-lossless-rule)). Where 1.0 accepts any string, the schema takes a string and the reader only warns when it is not in the known list.

- Enforced: `section.backdropStrength`, `section.plateFit`, `section.mode`, `section.verseAlign`, `section.stanzaGap`, `section.stanzaKeep`, `section.poemBg`, `section.status`, `section.sceneCards[].status`, `printMarginMode`, `printHeadContent`, `printHeadPlace`, `printFolio`, `printNotes`, `storeCheck.*`, `manuscript.paper`, `manuscript.font`, `manuscript.italics`, `history[].auto`, `bible` entry `type`, `coverRecipe` layout, background and texture, `wrap.paper`, `wrap.binding`.
- Warn only: `exportPlatform`, `printTrim`, `section.kind`, `section.type`, `theme.headerStyle`, `theme.paraMode`, `theme.headingFlourishPos`, `theme.titleScale`, `theme.titleTracking`, `theme.kerning`, `meta.rightsMode`, `meta.ccLicence`, `meta.langSource`.

The known lists are `KNOWN` in `src/book/schema.ts`.

### printTrim: the writer's own size

Added 2026-11-30 (`BEUK:customtrim`); a widening of what `printTrim` may hold, not a new field. Besides the 24 trim ids
(`KNOWN.printTrims`), `printTrim` may be the writer's own size: `custom-<w>x<h><unit>`, for example `custom-148x210mm`,
`custom-5.3x7.9in`, `custom-14.8x21cm`. `<w>` and `<h>` are decimal numbers as typed, to three decimals; `<unit>` is `in`,
`mm` or `cm`. The studio reads it in inches (25.4 mm, 2.54 cm to the inch) through `trimSize()`. Each side must be 2 to
24 in (50.8 to 609.6 mm); a `custom-` value outside that, or not in that shape, is read as 6 × 9 in, as any unknown
trim id always was. A size typed that equals one of the 24 is stored as that trim's id. The reader takes the string as it
stands (it is a string field), the Y.Doc and the backup file keep it, and a build of the studio from before 2026-11-30
shows such a book at 6 × 9 in (its `trimSize()` falls back) while keeping the string when it saves the book, until the
writer picks another trim there.

### Limits

1.0 truncates or caps these. The reader keeps the value and warns. The caps are `LIMITS` in `src/book/schema.ts`.

| Value | Limit | 1.0 |
|---|---|---|
| `meta.series` | 120 characters | CI:27582 |
| `meta.seriesNumber` | 1 to 999 | CI:20523 |
| `meta.legacyBookIds` | 16 ids of 300 characters | CI:4435 |
| `meta.castHidden` | 200 items of 80 characters | CI:22295 |
| `section.synopsis` | 4000 characters | CI:32939 |
| `section.tags` | 30 | CI:32939 |
| `section.pov` | 80 characters | CI:32939 |
| `section.sceneCards[].title` | 120 characters | BEUK:scenecards |
| `section.sceneCards[].synopsis`, `.pov`, `.tags` | 4000 chars, 80 chars, 30 tags (40 chars each) | BEUK:scenecards |
| `outline` filters, threads, fields | 40, 30, 20 | CI:32974 |
| `outline.threads[].summary`, `.entries` | 400 characters, 30 Covenant entry ids | BEUK:threaddetail |
| `bible` entries | 2000 | CI:24095 |
| `bible` changes per entry | 500 | CI:24177 |
| `bible` entry name, notes | 120, 20000 characters | CI:24110 |
| `bible` change quote | 160 characters | CI:24131 |
| `notebook` notes | 500 | CI:26496 |
| `notebook` title, body | 120, 50000 characters | CI:26496 |
| `research` file, total, count | 25 MB, 100 MB, 200 files | CI:26533 |
| `audio.narrator` | 200 characters | CI:47267 |
| `dictation.recent` | 4 | CI:68702 |
| `printCustomMargins` | 0 to 3 each | CI:50288 |

## Upgrade steps

Sixteen steps run in this order, on a copy of the book, before defaults are filled. A step fires when it changed the book. Each names the code it mirrors: fifteen mirror 1.0 or the server export, and `title-toplevel` mirrors the server's own reading of a stored book's name. `readBook` lists the ones that fired in `upgrades`.

Three steps are record-only: `rights-mode`, `history-doc`, `optional-empties`. They change nothing. They fire on every read of a book that has their shape, so a book they fired on fires them again the next time.

### `title-toplevel`

Detects a book with no title in `meta` (no `meta`, or a blank `meta.title`) and a non-blank string `title` at the top level: the older `{title, sections}` shape, as the shelf's `POST /api/manuscripts` names a stored book (`src/routes/manuscripts.ts:135`). Moves that title into `meta.title`, creating `meta` when the book has none, and removes the top-level key. Nothing is invented: a blank or non-string top-level `title` fires nothing, and a book whose `meta.title` is set keeps it and leaves a top-level `title` as an unknown key. Only `title` is read this way: no older book seen carries a top-level `author` or `subtitle`. 1.0's `applyBookDoc` does not read it (it takes `meta` alone), so the studio shows such a book untitled.

### `sections-split`

Detects `sections` as an object `{frontMatter, body, backMatter}`. Flattens it to one array and sets each section's `kind` (`front`, `body`, `back`) unless it has one. Entries that are not objects, and any other key of that object, go to `preserved`. Mirrors the server export, `src/account/data.ts:262-286`.

### `sections-missing`

Detects `sections` missing or empty. Replaces it with the empty scaffold and sets `activeId` to its chapter. A replaced `activeId` and any non-empty unusable `sections` value go to `preserved`. Mirrors CI:50253-50256.

### `bookid-missing`

Detects no `meta.bookId`. Mints `urn:uuid:` plus a random UUID. This is the one step that is not a pure function of the book. Mirrors CI:50215.

### `bookid-legacy`

Detects a `bookId` that is not a `urn:uuid:` UUID. Sets the id to `urn:uuid:` plus the UUIDv5 of the old id under the Beuk namespace, and adds the old id to `meta.legacyBookIds` (all of them: the reader is lossless, so it keeps ids past 1.0's limit of 16 and warns `over-limit`). Mirrors CI:4428-4482 and CI:50328.

### `bookid-sample`

Detects the id `urn:uuid:beuk-sample-lantern-coast`. Sets `SAMPLE_BOOK_ID` and records the old id in `legacyBookIds`. Only lantern-coast maps to the sample id. `urn:uuid:beuk-sample-salt-meridian` takes the `bookid-legacy` UUIDv5 path, exactly as 1.0's `bookIdMigrated` does (CI:4430-4433), though 1.0's UI still recognises it as a sample (CI:4357). Mirrors CI:4356-4377.

### `lang-unknown`

Detects a `meta.language` that is not a key of the language packs. Reads it as `"en"`, puts the raw value in `preserved`, and warns `unknown-language`. Mirrors CI:50230.

### `lang-source`

Detects a missing or unknown `meta.langSource`, or a `meta.langGuess` that is not a string. Sets `langSource` to `"manual"` if the language is not English, else `"auto"`, and `langGuess` to `""`. Mirrors CI:50231-50233.

### `theme-missing`

Detects no `theme`. Sets the classic preset's theme, and `activePreset` to `"classic"` when it was empty. Mirrors CI:50234 and CI:50244.

### `theme-display-body`

Detects a display face as `theme.bodyFont`. Replaces it with the default body face, puts the raw face in `preserved`, and warns `display-body-font`. Mirrors CI:50242 and CI:19288.

### `print-defaults`

Detects missing print keys (`exportPlatform`, `printTrim`, `printRecto`, `printLargePrint`, `printPictureBook`, `printBleed`, the margin, header and folio keys). Fills each from 1.0's print defaults. `printNotes` has its own step. Mirrors CI:50269-50295.

### `notes-end`

Detects no `printNotes`. Sets `"end"`: an older book keeps end-notes, while a new book gets `"page"`. Mirrors CI:50300 and CI:20561.

### `rights-mode`

Record-only. Fires when `meta.rightsMode` is missing. Writes nothing: 1.0 reads the rights line at display time (`rightsModeOf`, CI:20985), and an old book is saved byte for byte as it was. Mirrors CI:20985-21000.

### `history-doc`

Record-only. Fires when a history entry has a full `doc`. Nothing is rewritten: `doc` is valid beside `chopDoc`. Mirrors CI:32187-32188.

### `optional-empties`

Record-only. Fires when any of `colour`, `outline`, `bible`, `notebook`, `research` is missing. They stay absent, which is the canonical form. Mirrors CI:50180-50182 and CI:50246-50261.

### `activeid-fallback`

Detects an `activeId` that names no section. Uses the first chapter, else the first section, and puts the raw id in `preserved`. Duplicate section ids are warned about (`duplicate-id`) and both sections are kept. Mirrors CI:50250-50252.

## The lossless rule

`readBook` does not strip, truncate or silently replace anything a writer typed. Where 1.0 would, the reader takes one of two paths.

**Representable but beyond 1.0's limits.** The value stays in the book as written. A warning names the path and the limit. Examples: a `series` over 120 characters, more than 2000 bible entries, notes over 20000 characters, extra keys on a font, an `importReport` without `v: 1`.

**Not usable as it is.** The book gets the value 1.0 would have used. The original goes to `preserved[]` as `{ path, raw, used }`, never into the book, and a warning is recorded. Examples: an unknown language, a display face as body font, a wrong type, a value outside an enum that 1.0 enforces on load.

Unknown keys, at any depth, stay.

## Where readBook differs from 1.0

`applyBookDoc` stays the 1.0 reader. `readBook` is its documented twin, and these are the places they differ. Each was decided and is tested.

1. **`sections-split` opens.** `readBook` opens `sections: {frontMatter, body, backMatter}`, as the server export does (`src/account/data.ts:262-286`). 1.0's studio loads an empty scaffold for it.
2. **Over-limit values stay.** A value past a limit in the [limits](#limits) table stays in the book with a warning. 1.0 truncates or caps it.
3. **Unusable values are preserved.** A wrong type, a strict-enum violation, an unknown language or a display face as body font gets 1.0's replacement, and the raw value goes to `preserved[]`. 1.0 discards the raw value.
4. **A missing `meta.year` reads as `""`.** 1.0 uses the current year. The reader is pure and has no clock.
5. **`lang-unknown` replaces inherited-key codes.** A code such as `"constructor"` becomes `"en"`. 1.0's `!LANG_PACKS[x]` finds it on the object's prototype and keeps it.
6. **The reader is pure.** It has none of 1.0's desk behaviour: the history snapshot `bookid` migration takes (`bookIdMigrateDesk`, CI:4470), clearing history when another book opens (CI:50325), and reading research files already on the desk (CI:50336). The studio keeps those around its call to `readBook`. The one exception is `bookid-missing`, which mints a random id, as 1.0 does.
7. **`sections-missing` records the replaced `activeId`.** When it replaces the sections with the scaffold, the old `activeId` goes to `preserved`. 1.0 drops it.
8. **Record-only steps fire on every read.** `rights-mode`, `history-doc` and `optional-empties` fire on every read where their condition holds, because they change nothing. A 2.0 UI that tells writers "this book was upgraded" must filter out the steps marked `recordOnly` in `STEPS`.

One more note, on a step that matches 1.0 and is easy to get wrong: `bookid-sample` maps only lantern-coast to `SAMPLE_BOOK_ID`.

## Keeping this honest

`tests/book-format-guard.test.ts` parses `serializeBook` out of `client/index.html` and fails when its keys differ from `TOP_LEVEL_KEYS`, when this doc lacks a row for a key or a section for a step, or when the "Where readBook differs from 1.0" list loses an item. A new key in 1.0 fails the build until `src/book/schema.ts` and this doc learn it.
