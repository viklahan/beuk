# Beuk editor: blind calibration on planted mistakes

V's method, 2026-12-06:
1. Commit the editor before the reveal.
2. A separate agent plants mistakes in a clean article, one per copy, and writes a sealed key.
3. Score the editor blind.
4. Turn the misses into checks.
5. Test again on a fresh batch the editor has never seen.

- **Clean article** (`base.post.html`): the restructured passive-income article (PR #185).
- **Original** (`original.post.html`): the live article it was rewritten from. The editor checks facts against this.
- **Each mutant** differs from the base in one place. `key.json` gives what was planted, the base text it replaced, and why it is wrong.
- **Scoring** (`../score.py`): a mutant's findings minus the clean article's findings. A new finding that points at the planted text is a catch.
- **The article's image prompts are not in this repo** (V, 2026-12-06). To rerun with the freebie check, pass
  `--prompts` the copy in V's blogs folder.

## Results

| Run | Editor | Blind? | Caught | Facts |
|---|---|---|---|---|
| Round 1, 30 mistakes | v0 (ab9e52f3) | yes | 18 | 2 of 9 |
| Round 1 again | v1 (2814dffa) | **no**: round 1 taught v1 | 30 | 9 of 9 |
| Round 2, 20 mistakes | v1 (2814dffa) | yes | **15** | **2 of 6** |

Round 2's key names 18 of its 20 kinds differently from round 1's (`key.json`, `kind`). Some of those are close
cousins of round 1 kinds: "dropped condition" against "dropped qualifier", for example, and "claim moved to the wrong
organisation" against "estimate attributed to the wrong organisation".

**Round 2: why each catch fired.** 14 of the 15 catches fired for the right reason. One did not:
- r2-09, a pull quote falsely credited to the Authors Guild, was flagged on that line by a qualifier check about "2023". The flag was not about the false credit.
- r2-13 (end of March → "end of February") was caught because February is not in the original. The editor did not redo the arithmetic.

**Round 2 misses** (v1 has no check for these):

| Mistake | Planted | What a check would need |
|---|---|---|
| r2-02, missing word | "grows with book" | LanguageTool's n-gram data (about 8 GB; V's call) |
| r2-10, certainty inflated | "keeps paying" → "never stops paying" | an absolutes list that covers "never stops", "always will" |
| r2-14, figure from another claim | KDP's band "$2.99 and $12.99" → "$9.99" | figure and store bound per clause: $9.99 is Draft2Digital's band in the original, in the same sentence as KDP's $12.99 |
| r2-15, hedge removed | "Part of that is true" → "That is true" | hedges compared draft against clean article |
| r2-17, condition dropped | "For a book that Amazon counts at 300 pages, a full read…" → "A full read…" | the condition lives in the sentence before ("That makes a full read worth about half a sale") |

Round 1's blind v0 catches all fired for the right reason (`round1/score-v0.json`, `by`).

## Noise on the clean article

Run on the clean article, v1 raises 21 findings. 5 of them are fact flags, and only one is a real point:

- **Real point:** "one dashboard is worth 50 cents a copy" lost the original's "about".
- **False (three flags):** "a book that Amazon counts at 300 pages" is a fair paraphrase of the original's "300-KENP book".
- **False:** the Authors Guild's $2,000 median is right. The original states the survey and the figure in two separate sentences.

The v1 commit message called all five "real". That was wrong; this file is the correction.

Run against itself, the original raises 0 fact flags.

## What is not caught yet

Shape, voice and prose mistakes were all caught in both blind rounds:

| Family | Round 1 | Round 2 |
|---|---|---|
| Shape | 6 of 6 | 4 of 4 |
| Voice | 4 of 4 | 3 of 3 |
| Prose | 3 of 3 | 3 of 3 |

Facts are the weak spot: 2 of 9 blind, then 2 of 6 blind. Lessons learned from one round caught that round's mistakes, but they did not carry over to new mistakes of the same family.

A person still reads every fact against its source before anything deploys. The editor narrows where to look; it does not replace that read.
