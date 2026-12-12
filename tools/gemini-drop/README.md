# Gemini drop check

The first pass over a drop built by Gemini in Google AI Studio. A drop arrives as
a whole copy of the repository, built on whatever main was when it was copied,
with AI Studio's own preview scaffolding mixed in. This tool reads the drop and
writes a one-page report, so an integration starts from facts.

    node --import tsx tools/gemini-drop/check.mjs <drop-folder> [--main origin/main] [--out report.md]

Run it from a checkout of this repository, after `git fetch` (it does not fetch,
and compares against `origin/main` as your checkout knows it). `--since-days`
(default 30) bounds how far back on main it looks for the drop's base. It never
changes branches, the index, the working tree or the config.

**How it reads the drop.** It walks the folder itself:
- It reads regular files only. It never follows links or junctions, and skips
  `.git` and `node_modules`.
- It folds CRLF to LF in text files, as the repository stores them.
- It hashes each file raw (`--no-filters`), so the drop's own `.gitattributes`
  and `.gitignore` change nothing, and git-lfs never runs.
- It takes each file's mode from main, because a folder copied on Windows has
  no executable bit.

**The base.** A later main commit can tie the true base. That happens whenever
every file the later commit touched was also changed by the drop. On a tie, the
oldest of the tied commits is taken, and the report says so, with the next-best
commit.

## What it reports

**OBSERVED** (facts read from git and the files):

- **The base:** the main commit the drop differs from least.
- **Every changed file, sorted:**
  - *off-limits*: the server, its auth and data, deploy, the package manifests.
    Never taken.
  - *ai-studio*: AI Studio's own files.
  - *main-newer*: main changed the file after the drop's base. Main's version
    wins; port only the drop's own hunks.
  - *on-main*: already on main, identical.
  - *new*, *changed*, *deleted*: the drop's own work, to port and review.
- **Test files with no test in them.**
- **Strings:** how many are new to main, and every existing translation the
  drop changed or removed.
- **Dependency changes.**
- **The server's EPUB and cover builds.** The drop's page is walked from the
  server's roots with the server's own walker (`reachableFrom` in
  `src/book/studio/closure.ts`), as `tests/book-epub-closure.test.ts` does. The
  report names what is reached that no list names; each such name fails every
  export that reaches it. It also names what a list names that the drop's page
  no longer declares; the server throws at load on those. If the drop's own
  list is only stale, it says so. The walker and the roots come from this
  checkout.
- **Anything it could not read:** a strings file or `package.json` that is not
  valid JSON is reported as NOT READ, never as "no change".
  Only these two keep their lists by hand. The share-look and insights builds
  (`src/book/look/closure.ts`, `src/book/insights/closure.ts`) take theirs from
  the same walk, so they cannot miss a name, and the tool does not check them.

**LEAD** (pattern matches; a person checks each):

- New `{token:` syntax (lowercase tokens only), which may be new syntax stored
  in chapter text.
- Lines that weaken a browser or cookie safeguard (`SameSite=None`,
  `secure: false`, `eval`, `dangerouslySetInnerHTML`, open CORS).

## Known answers

`tests/gemini-drop-check.test.ts` holds a small fixture with every fault seen so
far. The tool was also run against both real drops:

- **2026-12-09:** base `cdd5b83f`. It found the four test files that arrived
  empty, and the three names the server's EPUB and cover builds reached but no
  list named (`normalizeSceneCards`, `normalizeSceneCard`, `SC_TITLE_MAX`). By
  hand, finding those three took two fix commits, `5b5e9582` and `eda9eedd`.
- **2026-12-10:** base `cdd5b83f`. 1,365 strings new to main (91 keys × 15
  languages), no translation changed, the `{trk:` syntax, the session-cookie
  change in `src/auth.ts`, and a stale copy of the closure lists.
- **Both drops** moved `@electric-sql/pglite` (AI Studio's in-process
  database) from devDependencies into production dependencies.

The report is where an integration starts, not a verdict. The suites, the page
self-checks and a review still decide.
