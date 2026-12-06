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
| Rounds 1 and 2 again | v2 (9398a3cf) | **no**: both taught v2 | 30 and 18 | 9 of 9 and 5 of 6 |
| Round 3, 20 mistakes | v2 (9398a3cf) | yes | **12** (9 for the right reason) | **6 of 8** (4 for the right reason) |
| Rounds 1 to 3 again | v3 (340992a7) | **no**: all three taught v3 | 30, 18 and 17 | 9 of 9, 5 of 6, 7 of 8 |
| Round 4, 20 mistakes | v3 (340992a7) | yes | **11** (7 for the right reason) | **3 of 8** (1 for the right reason) |
| Rounds 1 to 4 again | v4 | **no**: v4 was written after all four keys were open | 30, 18, 17 and 14 | 9 of 9, 5 of 6, 7 of 8, 3 of 8 |

## v4: five published writing skills (V, 2026-12-06)

V: "find about these skills and use them in our editor. humanizer stop-slop AI-Research-SKILLs oh-story-claudecode
claude-blog". Each was cloned and read; no code of theirs was run or copied. What each gave:

| Skill | What v4 takes from it |
|---|---|
| humanizer (blader, MIT) | 26 signs of AI writing, after Wikipedia's "Signs of AI writing": staged contrasts, run-ups, sayings that sound deep, answers to nobody, inflated significance, sales words, "serves as", -ing tails, AI words, dashes, knowledge-limit gaps, chat residue |
| stop-slop (hardikpandya, MIT) | throat-clearing and emphasis crutches, business jargon, empty intensifiers, false agency, binary contrasts, dramatic fragments |
| claude-blog (AgriciDaniel, MIT) | its trigger phrases and hedge stacking; and from blog-factcheck, the rule that a claim is checked on the page it cites, never from memory or a snippet, with an unread page reported as unread |
| AI-Research-SKILLs (Orchestra-Research, MIT) | ml-paper-writing's filler words; the rest is ML engineering |
| oh-story-claudecode (MIT) | nothing: its de-AI skill is for Chinese web fiction, and its lists are Chinese |

Credits and the licence text are in `../NOTICE`. v4 adds:

- **`slop.*`**, read from what a reader reads, with quotations and titles left alone (humanizer's own rule). Each
  finding is a lead: a contrast that corrects a belief the reader holds stays.
- **`--sources`**: each cited page is read (a plain fetch, then a real browser through `fetchpages.mjs` for pages
  built by script) and kept in a cache folder with the day it was read. Each quotation of four words or more and
  each cited figure is looked for on it. A PDF, or a page that refuses even a browser, is reported as unread.
- **`shape.citation`**: a citation mark that points at no source (r4-13).
- **`shape.picture-closes`**: a section that does not end on its picture (r4-19).
- Inline tags no longer leave a space: `<em>Ashes</em>.` reads "Ashes.", so LanguageTool stops flagging "Ashes ."

**Training.** No catch was lost. Round 4 went from 11 to 14, each new catch for the right reason: r4-08 (the
puffery, by `slop.copula` and `slop.ai-word`), r4-13 and r4-19. Facts did not move: still 3 of 8 in round 4. The
source check also flags the swapped numbers of r1-22 and r1-29, which v3 already caught. It cannot see r4-09: KDP's
own page carries both the $4.00 and the $1.00, and the plant only moved one to the wrong route.

**Noise.** On the clean article the new checks add 6 findings: one contrast ("The honest test is a year, not a
launch week.") and 5 figures not on their cited pages, all of them the article's own arithmetic (the $4.99 worked
example, its $3.39, the 300-page case, the 50 cents). The source check read 15 of the article's 16 pages; the
16th is the Authors Guild PDF. Across the 26 live articles the `slop.*` checks raise 117 findings, 72 of them
contrasts (9 in "10 typography rules worth breaking"); `shape.picture-closes` raises 112, because none of the 26
is in the new shape yet.

**Tried and not adopted.** Forced triads: 31 hits across the 26 articles, nearly all concrete lists ("EPUB, PDF
and MOBI"). Three sentences opening with "The": ordinary English. Also not adopted, because a Beuk rule says
otherwise: stop-slop's "cut every quotable line" (the shape keeps a pull quote), humanizer's "as of [date]" (a
price carries its date), "kill all adverbs" (Hemingway counts them) and lazy extremes (`facts.certainty` compares
them with the original).

Still missed in training: r2-02, r2-15, r3-02, r3-04, r3-13, and from round 4 r4-01 (monthly made yearly), r4-04
(US made worldwide in a source note), r4-09, r4-12 ("returnable" dropped), r4-14 (the Freebie credited to the wrong
picture) and r4-03 (no longer a mistake under the 3+1 rule).

## Round 4 (V: "Yes Round 4", 2026-12-06)

A fresh agent planted 20 mistakes, avoiding every base-and-planted pair of rounds 1 to 3, and was barred from
reading the editor. v3 was committed (340992a7) before round 4's files were opened; the run checked that the
editor file was unchanged since that commit.

**Caught for the right reason (7):** an order ("you need to"), a negative order in the introduction ("Don't let…"),
"A aggregator", the publication date moved to the rewrite date, "halves" made "by a third" (a figure the original
does not hold), a third introduction paragraph, and an "All of" opener.

**Borderline (1):** r4-20, Select's ebook exclusivity widened to "the ebook and its paperback… only on Amazon".
The flag pairs Amazon with the 90-day term, which is the planted change, but does not say the scope grew.

**Caught by luck (3):**
- **r4-15** (a comma splice): only a Hemingway hard-sentence flag.
- **r4-16** (KDP's delivery fee given to Apple): a flag on Apple's 70%, not on the fee.
- **r4-17** ("If your sales are small, stay with one dashboard"): write-good's "it is", not the order.

**Flagged elsewhere (1):** r4-03, a section split into three paragraphs. The flag was a dropped condition
elsewhere in the section. Under V's rule of the same evening (three paragraphs of thought, then one of references,
prompt v4) a split section is no longer a mistake; this plant is kept as planted, and scored as it was.

**Missed (8), and what each needs:**

| Mistake | Planted | Needs |
|---|---|---|
| r4-01, the period changed | "a monthly fund" → "a yearly fund" | a one-word swap inside a fact sentence compared with the original's (month/year, US/worldwide) |
| r4-04, scope changed **in a source note** | "the October 2026 US fund" → "worldwide fund" | the same swap check on the notes |
| r4-09, a figure moved to another route | KDP's "$4.00" → "$1.00" (the Expanded Distribution figure) | a figure bound to its route, as r2-14 needed for stores |
| r4-12, a qualifier dropped | "a returnable copy" → "a copy" | restricting adjectives counted as qualifiers, not only "about", "up to" |
| r4-13, a stale citation number | `#s15` → `#s19` (the list has 16) | every mark points at a source in the list: a plain check |
| r4-14, the Freebie credited to the wrong picture | "the picture at the top" → "the last picture" | the prompt matched to its picture in the image-prompts file |
| r4-19, a picture moved off the end of its section | the figure put under the heading | a picture closes its section: a plain check |
| r4-08, puffery | "serve as a powerful way to unlock" | a list of empty phrases |

Two of the eight (r4-13, r4-19) are plain structural checks that should have existed already.

## Round 3 (V: "Yes" to another round, 2026-12-06)

A fresh agent planted 20 mistakes. It was told to avoid every sentence rounds 1 and 2 used for facts, and was barred
from reading the editor. v2 was committed (9398a3cf) before round 3 existed on disk.

**Caught for the right reason (9):**
- a wrong month on the prices;
- the standfirst changed;
- "always add up to a wage";
- a dropped condition ("selling a few copies a week");
- a 43% worked on the wrong base, flagged as a new figure to show;
- passive voice;
- a fifth section;
- an order in the body;
- an "It is" opener.

**Caught by luck (3):**
- **r3-04** (KDP's 60% now taken after printing): `former-value` fired only because of a bug. Its "said to be old" test
  missed a capitalised "From $9.99 up".
- **r3-15** (an unclosed `</a>`): the citation number spilled into the text as a stray figure "7".
- **r3-16** (the Authors Guild's medians credited to Written Word Media): only a Hemingway hard-sentence flag.

**Missed (8), and what each needs:**

| Mistake | Planted | Cause | Needs |
|---|---|---|---|
| r3-09, a figure moved to another store, **in a source note** | Kobo's "45% below" → "35%" | the sources list is not checked at all | source notes checked against the original's |
| r3-19, a hedge removed, **in a source note** | "keeps approximately 10%" → "keeps 10%" | same | same |
| r3-17, the Freebie names an image model | "An image model made…" → "Midjourney made…" | names that open a sentence are skipped | sentence-opening names checked too (same cause as r3-16) |
| r3-20, advice label | "My take: going wide…" | "My" is matched lower case only; no "My take" in the label list | case-blind first person; a family of labels |
| r3-05, first-person excess | "To my mind, …", "Personally, I count…" | it counts 2 words ("my", "I"); the key counts 3 phrases | the same family of labels ("Personally", "To my mind") |
| r3-06, a stale cross-reference | "As the royalty map above shows" (that table was cut) | no check | "above", "below", "the table" pointing at nothing |
| r3-02, greengrocer's apostrophe | "Bookshop's cost more again." | LanguageTool misses it | a person, or LanguageTool's n-grams (V: no) |
| r3-13, dangling modifier | "Made well once, an author earns…" | no check | a person |

**What round 3 shows:**
- Facts improved: 2 of 9 blind (v0), then 2 of 6 (v1), then 4 of 8 caught for the right reason (v2).
- Of v2's own new checks, only one caught anything for the right reason (`hedge-dropped`, on r3-12). The rest of
  round 3's fact catches came from checks v0 and v1 already had: certainty, new figure, date.
- The new planter found holes the first two never probed:
  - the sources list;
  - names that open a sentence;
  - two case bugs.
- Every round so far has found new holes. Each blind number is a floor for the kinds of mistake already seen, not a
  measure of everything that can go wrong.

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

Shape, voice and prose mistakes were all caught in rounds 1 and 2. Round 3 used new wordings, and voice fell to 1 of 3.
Round 4's shape plants were structural, and v3 had no check for two of them:

| Family | Round 1 (v0) | Round 2 (v1) | Round 3 (v2) | Round 4 (v3) |
|---|---|---|---|---|
| Shape | 6 of 6 | 4 of 4 | 2 of 3 | 1 of 3 |
| Voice | 4 of 4 | 3 of 3 | 1 of 3 | 3 of 3 (1 by luck) |
| Prose | 3 of 3 | 3 of 3 | 2 of 2 | 1 of 2 |
| Grammar | 1 of 3 | 1 of 2 | 0 of 2 | 2 of 2 (1 by luck) |

Facts are the weak spot: blind, 2 of 9, then 2 of 6, then 4 of 8, then 1 of 8 for the right reason. Lessons learned from one round
catch that round's mistakes, and only partly carry over to new mistakes of the same family.

A person still reads every fact against its source before anything deploys. The editor narrows where to look; it does not replace that read.
