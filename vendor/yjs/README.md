# yjs 13.6.33 + yjs#810 (vendored for Beuk)

This is the published `yjs@13.6.33` package with the five commits of the
upstream pull request https://github.com/yjs/yjs/pull/810 (not merged when
this was built) applied and rebuilt. The version stays `13.6.33`; the
`beukPatch` field in `package.json` names the patch, and
`tests/yjs-undo-810.test.ts` fails if the `yjs` Beuk resolves lacks it.
The upstream README is at https://github.com/yjs/yjs/blob/v13.6.33/README.md.

## Why

A live Beuk bug: Undo could save garbled words. In the studio, from
"We road at." / "Smiled road was grey.": drag "led road was" before "miled",
pause, Backspace at the start of the second paragraph, Ctrl+Z, select
"d road " and type "m", Ctrl+Z twice. Stock 13.6.33 ends at
"Smiled road wasd road wasmi grey." and that text is saved. The cause is in
yjs's `UndoManager` (`popStackItem` follows an insertion's `redone` copy only
from its first character); #810's first commit fixes exactly that, and the
other four fix related redo cases. With this copy the same steps end at
"Smiled road was grey.".

## How it was built (reproducible)

    git clone https://github.com/yjs/yjs && cd yjs
    git config core.autocrlf false            # Windows: keep LF, or the bundles differ
    git checkout v13.6.33
    npm ci --ignore-scripts
    git cherry-pick 7c99a7666a 104478d51b bcad548fb5 bf0a2c66fd ea4383f846
    PRODUCTION=1 npm run dist                 # rollup -c && tsc
    npx tsc --newLine lf                      # Windows: tsc writes CRLF declarations otherwise
    npm pack --ignore-scripts

then the tarball's `package/` was copied here, `beukPatch` added to
`package.json`, and this README replaced the upstream one. The same steps
without the cherry-pick rebuild the published 13.6.33 `dist/` byte for byte
(checked 2026-12-11). With it, the package differs from the published one in
eight files only: `src/structs/Item.js`, `src/utils/UndoManager.js`,
`dist/yjs.{cjs,mjs}` and their maps, and `dist/src/{structs/Item,utils/UndoManager}.d.ts.map`.

## How it is wired

`package.json` (`"yjs": "file:vendor/yjs"`) and `studio/package.json`
(`"yjs": "file:../vendor/yjs"`) depend on this folder, and both `overrides`
force every package that wants yjs (y-prosemirror, @tiptap/y-tiptap,
y-indexeddb, y-protocols, ...) onto it, so there is one yjs in each tree.
`install-links=true` in `.npmrc` and `studio/.npmrc` makes npm copy the
folder into `node_modules` like a registry package instead of linking it.
The Dockerfile copies `vendor/yjs` (and the `.npmrc` files) before each
`npm ci`.

## How to drop it

When a yjs release contains #810's fixes (or an equivalent fix of the same
bug): set `"yjs"` to that version in both `package.json` files and both
`overrides`, run `npm install` in the root and in `studio/`, delete
`vendor/yjs` and its Dockerfile `COPY` lines, and change
`tests/yjs-undo-810.test.ts`'s `beukPatch` guard to a version check. Its
regression tests must stay green on the release.
