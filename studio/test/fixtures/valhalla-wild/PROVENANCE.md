# Valhalla's books for the structure check

Used by `studio/test/import-valhalla-structure.test.ts`.

## What these are

- `<lang>-<producer>/book.docx`: one Beuk Valhalla book (made-up text, the Meridian Archives canon; no real person's words or details), saved the way one app saves it.
  - `reference` is Word's own dialect ("heading 1").
  - `pages-observed` is the shape of a real writer's file from 2026-12-08: styles Default, Body, Heading (outline level 0) and TOC 1 only.
- `<lang>-<producer>/expected.json`: copied word for word from that book's `manifest.json`. The fields copied are `generatorVersion`, `bcp47`, `title`, `producer`, `expectedSections`, `expectedChapterCount`, `structureSignals` and `expectedBehaviour`. Two hashes are added:
  - `manifestSha256`, the full manifest's SHA-256, so the copy can be traced;
  - `docxSha256`, which the test checks against `book.docx`.
- `known-differences.json`: where Beuk's import differs from `expectedSections` today. Each entry has its reason and whose side it is on. It is a ledger of reds, not a pass list.

## How they were made

From beuk-valhalla commit `b0b7c4d` (PR viklahan/beuk-valhalla#2, generator 1.2.0), on 2026-12-08:

    npx tsx src/cli/index.ts generate --lang en,mr --size small --seed 42 \
      --producer pages-observed,reference --formats docx --out <dir>

Each `book-<lang>.docx` was copied as `book.docx`, and the fields above were copied from its `manifest.json`.

## When Valhalla changes

Regenerate with the same command from the new commit. Replace both files of each book, and update this note's commit. If Beuk's sections then differ, the test says so: fix Beuk, or record the difference in `known-differences.json` with its reason. Never edit `expected.json` by hand.
