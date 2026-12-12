# Interface strings

The studio's interface strings (all 15 languages) have their source in
**`src/i18n/strings/<feature>.json`**, one file per feature. The string
blocks in `client/index.html` (`UI_STRINGS`, the `*_STRINGS` feature blocks,
the `Object.assign(UI_STRINGS.xx, …)` sets, `UI_PLURAL_FORMS`, the footnote
and bleed tables, and `BEUK:ui-hi-mr`) are **generated** from those files by
`npm run strings`. Everything that reads the strings out of `index.html` (the
server closures, `studio/scripts/extract-studio.mjs`, the tests) keeps
reading the same place; only who writes it changed.

**Never hand-edit a string block in `index.html`.** `tests/strings-roundtrip.test.ts`
regenerates the page from the sources and fails if the committed page
differs (that is CI's stale-block check). Code outside the blocks is edited
as before.

## What a source file holds

```json
{
  "feature": "rulerundo",
  "strings": { "en": { "rulerUndo.changed": "…" }, "es": { … }, …, "hi": { … }, "mr": { … } },
  "html": { … }
}
```

- `strings`: every language of the feature, by key. Hindi and Marathi live
  here too, in the file that defines the key's English, although the page
  writes them into the `BEUK:ui-hi-mr` block. Every English key needs a
  Hindi and a Marathi text; `npm run strings` refuses otherwise and names
  the file.
- `plurals` (plural-extra files) and `rows` (the three positional tables:
  `footnotes`, `footnotes-2`, `bleed`) hold those shapes' strings.
- `html`: where and how the strings sit in the page: the block's header
  comment and merge line (`frame`), key order and line breaks (`lines`),
  and the few spots that differ from the house style. You rarely touch it.
  A key not listed there goes on a new line at the end of its block; its
  Hindi and Marathi go right after the nearest key before it (in English
  page order) that `ui-hi-mr` lists, so beside the feature's own hi/mr
  keys. To put a key elsewhere, add it to `lines`. A key you delete from
  `strings` disappears from the page.

Files: the 39 feature blocks (`rulerundo.json`, …), the core packs split by
their BEUK sections (`main-core`, `main-goalspace`, `main-layout`,
`main-twostep`, `main-tips`), the older per-pack sets (`sync`, `store`,
`lockcopy`, …; their `html.regions[].seq` is their place among the page's
unnamed blocks), the plural extras (`plurals-*`), the tables, and
`ui-hi-mr.json` (only the Hindi/Marathi block's order and comments).

## Add or change a string

1. Edit the feature's JSON (or add `src/i18n/strings/<feature>.json` for a
   new feature: `{"feature": "<feature>", "strings": {…all 15 languages…}}`).
2. `npm run strings`: rewrites the blocks in `client/index.html`. A new file
   becomes a whole new block, `const <FEATURE>_STRINGS = {…}` with its merge
   line and `BEUK:<feature>` markers. Where it goes depends on its name
   alone: right after the framed feature block whose name is the greatest
   not after it (plain code-unit order), or in front of the block with the
   smallest name. Once written it stays where it is.
3. Commit both the JSON and `index.html`.

`npm run strings -- --check` only reports whether the page is stale.

## Merge conflicts

New strings are placed so that two PRs touching different features change
different lines of `index.html`. Measured with real two-branch merges
(`tests/strings-placement.test.ts` runs the same merges with
`git merge-file`):

| Two branches that… | Result |
|---|---|
| add keys to two different feature blocks, even neighbours (`indentruler`, `rulerundo`) or far apart | no conflict |
| add keys to two different older sets (`lockcopy`, `sync`) or core sections (`main-tips`, `main-core`) | no conflict |
| add a key to one feature, and a new feature | no conflict |
| add two new features whose names sort into different gaps (`alphafeat`, `zetafeat`; `alphafeat`, `betafeat`) | no conflict |
| add two new features whose names sort into the same gap (`betafeat`, `betafoo`: both after `arccopystrings`) | conflict in `index.html` |
| add keys to the same feature | conflict in its JSON and in `index.html` |

Resolving what still conflicts:

- In a JSON source: resolve it like any file (keep both sides' keys).
- Inside a generated block of `index.html`: take either side for those
  hunks (resolve the rest of the file normally), then run `npm run strings`
  and commit. The generator rewrites every block from the merged sources,
  so the side you took does not matter.

## The server pages' strings (`src/i18n/site/`)

The pages and emails the server renders (the account portal, Help, the
School, the legal pages' frame, the OAuth pages, the reading copy, the
invite page and email, the account emails' footer, the 404 page) take their
words from **`src/i18n/site/<feature>.json`**, in the same shape:
`{"feature", "strings": {"en": {…}, …}, "plurals"?, "notes"?}`. `notes` is
for translators (what a placeholder holds, what to keep); it is never
rendered. These files are never written into `client/index.html`: the
server imports them (`src/i18n/server.ts`, which lists every file).

- Keys are namespaced per page (`account.*`, `help.*`, `school.*`,
  `email.invite.*`, the shared chrome `site.*`), dotted camelCase, and never
  equal to a studio key. A key ending in `Html` holds markup and is written
  as it is (its `{values}` escaped by the page); every other key is plain
  text, escaped where it is written.
- `t(lang, key, params)` is the studio's `t()`, ported line for line
  (`{named}` placeholders, the `…Plural` twin, `count` for the CLDR forms
  with `plurals` extras, English fallback, a missing key comes back as the
  key). `english(key)` is for constants that stay English on purpose.
- The language: `pickLang(req, res, features)` — `?lang=` (made sticky in
  the `beuk.uiLang.v1` cookie), then that cookie (the studio writes it when
  the writer picks a language), then `Accept-Language`, then English. A
  page counts a language only when every feature it reads has all of that
  language's keys; until then it stays English, with no `Vary` added.
- Emails: users have no stored interface language yet, so every email is
  English.
- Guards: `tests/site-strings.test.ts` (the files are whole, every key the
  code names exists and every key is used, a translation keeps the keys,
  placeholders and tags; the mechanism with a fake second language) and
  `tests/site-pages-identity.test.ts` (114 pages and emails held byte for
  byte to their English before the extraction). Content (`content/help`,
  `content/school`, `content/legal`, `content/weekly`) is not strings.
- The static pages under `client/` are not part of this yet:
  `docs/l10n-static-pages.md` is the proposal.

## The tools

`tools/strings/`: `lex.mjs` (the literal lexer and parser), `layout.mjs`
(key order and spacing), `regions.mjs` (finds the blocks in the page),
`model.mjs` (`extract` and `generate`), `strings.mjs` (the CLI). The sources
were written once by `node tools/strings/strings.mjs --extract` from main
`9f419dce`; the page regenerated from them byte for byte.
