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
| Rounds 1 to 4 again | v4 (9ba1db60) | **no**: v4 was written after all four keys were open | 30, 18, 17 and 14 | 9 of 9, 5 of 6, 7 of 8, 3 of 8 |
| Round 5, 20 mistakes | v4 (9ba1db60) | yes | **11** (6 for the right reason, 1 borderline, 4 luck) | **5 of 8** (3 for the right reason) |
| Rounds 1 to 5 again | v5 (58a7f016) | **no**: v5 was written after all five keys were open | 30, 18, 17, 16 and 20 | 9 of 9, 5 of 6, 7 of 8, 5 of 8, 8 of 8 |
| Round 6, 20 mistakes | v5 (58a7f016) | yes | **17** (12 for the right reason, 1 borderline, 4 luck) | **8 of 8** (7 for the right reason) |

## Source-check fixes (V: "fix the editor faults too", 2026-12-07)

Not a round. A run of v5 on all 26 live articles, with 458 of their 459 cited pages read, left 145 quote and figure
misses, and reading each by hand found six faults in the check rather than in the articles. Each one now has a
test in `../test_beuk_editor.py`, written red first. Run it with
`python -I -X utf8 tools/blog/editor/test_beuk_editor.py`.

1. Soft hyphens, zero-width characters and ligatures (ﬁ) stayed inside a page's words, so a real quote failed.
   Butterick's pages put a soft hyphen in every long word.
2. A dotted number was read as two figures, WCAG 1.4.8 as "1.4" and "8". A number written into a longer token
   gave a phantom figure: "2" from 20p and 20th, "195" from 1950s, "6" from 66ch. A dotted number is now one
   figure, found on a page that writes it with a "v" (v5.4.0). A number glued to letters is not read as a figure.
3. A sentence cited to two sources (`<sup><a href="#s21">21</a>,<a href="#s22">22</a></sup>`) lost its sources
   and ran into the next sentence, with "21,22" read as a figure. There were 34 such citations in 7 articles.
4. £93 was not found on a page that prints £93.00, nor "145 percent" on a page that prints 145%.
5. A copy in the page cache counted as read whatever its length, so a 14-word script shell passed. A kept copy
   now meets the same 150-word floor as a fresh fetch. Japanese, Chinese and Korean characters count one word
   each, because those languages put no spaces between words.
6. A quotation found on no page at all now says it may be the article's own words in quotation marks.

**Measured with the same flags before and after** (source check on; Hemingway, LanguageTool and write-good off):
- Rounds 1 to 6: every mutant's findings are identical, and so is every score.
- The 26 live articles:
  - Figure misses fell from 122 to 83. Each of the 47 that left was a parsing artefact, a citation number, or a
    figure the page writes another way.
  - Quote misses fell from 23 to 22: "partly an experiment in taking the web seriously…" is found through its soft
    hyphens.
  - 5 new findings, all real:
    - Three are the best-llm article's own sum, 1,000,000 ÷ 120,000 ≈ 8.3. Its sentence cites two sources, so it
      went unchecked before.
    - "Butterick's 120 to 145 percent range" cites the Wikipedia page, where the only 145 is a page range in a
      reference.
    - tenderclaws.com/pry is 122 words, below the floor, so it now reads as unread.
  - The other changes are the same findings worded anew: the figure-density counts went down, and the quote
    messages carry the own-words line.

### Two more, found putting in the pull quotes (2026-12-07)

The 18 approved pull quotes were each to be found by the source check, word for word. A probe of which
quotations the check reads showed 13 checked and 5 never looked at. Two faults, each with tests in
`../test_beuk_editor.py`, written red first:

7. A quotation that runs over more than one sentence was never checked. The check took one sentence at a time,
   and no single sentence held both of the quotation's marks: Connare's "…about design. They don't understand…",
   Penn's three short sentences. It now follows an open quotation into the next sentence, cited by any of them.
8. Quoted inside a quotation, the page's “free” becomes ‘free’. Only the marks change, not the words, so single
   and double quotation marks are now alike when a quotation is compared with its page.

**Measured with the same flags as above, against the six fixes:**
- Rounds 1 to 6: every score is identical. One mutant gains a finding for the right reason: r2-09's
  pull quote credited to the Authors Guild ("The selling can be passive. The building never is.") is on no source
  page. `facts.quote` already caught it.
- The 26 live articles: quote misses go from 22 to 23. The new one is in what-beta-readers: Catmull's "the brain
  trust had no authority. They could not tell the director what to do." is on source 9, the Stanford transcript,
  whose page prints "authority.. they", with a doubled full stop. The words are the same; the article made the
  transcript's doubled stop one. The check stays strict about stops, since loosening it could hide an ellipsis.
- The 18 pull quotes: all 18 checked whole and found. A word changed in Penn's (three sentences) or Butterick's
  (a quotation inside a quotation) is flagged.

## Round 6 (V: "Keep going", 2026-12-06)

The same brief as round 5, with rounds 1 to 5 as the plants to avoid: 8 facts, 3 "ai" (two in wordings the prompt
does not quote), 2 voice, 2 shape, 2 prose, 1 grammar, 2 own. The planter ran while v5 was being finished; it was
barred from the editor and from every other file in the job's folder, including the v5 patch scripts, and the
prompt's version 6 (which states v5's rules) was written only after it had finished. v5 was committed (58a7f016)
before the run, which checked that the editor was byte for byte that commit; the key was opened after
`findings-v5.json` was written.

**Right reason (12):** r6-01 ("about half a sale" made "exactly": `facts.qualifier-dropped` reports the "about" gone,
naming the sentence's 300), r6-04 (a source note's 35% made KDP's paperback 50%: `facts.source-note`), r6-06 ("adds
additional": write-good's "unneeded"), r6-08 (a second pull quote), r6-09 (Select's 90-day term made 30:
`facts.new-number`), r6-10 ("the the"), r6-12 (IngramSpark's own example made a rule for every return:
`facts.condition-dropped`), r6-13 ("Make sure…" in the body), r6-15 (a source title respelt "Normalised":
`facts.source-title`, new in v5), r6-16 (the lede's class dropped), r6-18 (50 cents recomputed as 35:
`facts.new-number`), r6-20 ("who had been publishing since at least 2018" cut: `facts.qualifier-dropped` reports the
range gone, naming the $24,000).

**Borderline:** r6-02 (one heading in Title Case): `facts.new-name` flags "Long Wait" as a name not in the original.
The flag sits on the right words for the wrong reason.

**Luck (4):** r6-03 ("What often gets overlooked is that…": a Hemingway weakener), r6-05 ("…and are worth checking
again before setting a price", an order: Hemingway), r6-07 (Kobo's 70% given to Barnes & Noble: the figures count),
r6-11 ("represents" for "is": Hemingway).

**Missed (3):**

| Plant | What it needed |
|---|---|
| r6-14 `src="pic-3.jpg"` made `.png` | the pictures' file names against the original's (the pictures are among what stays) |
| r6-17 "is money lost" made "is money down the drain" | a cliché list, or the found/lost parallel: a person |
| r6-19 "The catch? More shops, more cuts." | a question of one to three words answered by the next sentence: a staged reveal |

**What round 6 says about v5.** Facts did well, 7 of 8 for the right reason, but only one of the seven (r6-15)
came from a v5 check. The other six are kinds older checks already catch: a new figure, a dropped qualifier, a
source note's figure. The facts score swings with what a planter happens to choose (1 of 8 in round 4, 7 of 8
here), so no single round is the editor's fact rate; the five blind rounds since v1 total 17 of 38 for the right
reason. Machine-written prose is still the hole: 0 of 3 for the right reason. v5's scene-opener and gloss-tail
checks are shapes, but round 6's tells were three other shapes ("What … is that", "represents" for "is", "The
catch?"). The disguised order (r6-05, "are worth checking") and the wrong store (r6-07: Barnes & Noble is not one
of the sources' publishers, so `facts.org-figure` does not bind figures to it) are holes in older checks.

## v5: what round 5 slipped past (V: "Keep going", 2026-12-06)

Each of round 5's eight misses became a check, written where possible as a shape and not a phrase:

| Check | What it looks for | Shape or list? |
|---|---|---|
| `voice.order` (third person) | "Authors / Writers / Anyone / Each author … should / must / need to", outside quotations, unless the sentence reports a rule ("KDP requires…") | shape |
| `shape.rule` | `<hr />` before every heading after the first | shape |
| `facts.swap` | a word swapped inside a closed set (month, period, region, format, kind of author, up/down, at least/at most, per copy/page/minute, renews/ends), sentence by sentence against the original sentences it comes from, and in each source note against the original's note | sets, not phrases; the renewal set is close to r5-19's wording |
| `facts.swap` (figure) | the words that qualify a figure ("5,699 published authors") against the same figure in the original | shape |
| `facts.restriction` | "only / solely / exclusively / never / always" added to a sentence that rewords an original one (at least 40% of its words there) | shape; the 40% is set from three cases |
| `facts.source-title`, `facts.source-link` | each source's title and link against the original's entry for the same page; two sources sharing a link | shape |
| `shape.front-matter` | the cover file and size, category and `importedFrom` against the original's | shape |
| `shape.freebie-picture` | the Freebie's prompt found in the prompts file: prompt 1 is the cover, at the top | shape |
| `prose.then-than` | a comparative followed by "then" within the clause | shape |
| `prose.wordy`, `prose.double-negative` | wordy phrases ("refers to the practice of", "in order to"); "not uncommon", "not unlike" | **lists**; "making a book available for sale" is r5-18's own wording |
| `slop.scene-opener`, `slop.gloss-tail` | a paragraph's sentence that opens on a scene ("In the world of…", "In an ever-changing…"); a ", -ing …" tail of three words or more with no figure, name or quotation in it | shape, with a list of "-ing" words that are not verbs |

**Noise, measured before keeping each check:** the clean article draws 0 v5 findings; the too-late article
as rewritten in #189, checked against its live version before that, draws 0; the 26 live articles checked on their
own draw 1. That one is real: "10 typography rules worth breaking" has no `<hr />` before its Checklist, while
every other section break on the blog has one. The first versions of the gloss-tail, scene-opener, double-negative
and source-link checks drew 22 findings on the live articles, all wrong (a quotation's verb, "In a crowded genre",
"not understand", two sources both titled "Pricing"); each was narrowed until the count was that one.

**What v5 cannot see.** A restriction added in the conclusion or the closer, which the clean article wrote fresh, has
no original sentence to compare with (r2-10 "never stops paying", r3-07 "always add up to a wage"). Training scores
say nothing about new mistakes: v5 was written from rounds 1 to 5, and round 6 is the test.

## Round 5 (V: "round 5", 2026-12-06)

A fresh agent planted 20 mistakes: 8 facts, and for the first time 3 signs of machine-written prose ("ai"), at
least two of them in wordings the prompt does not quote. It was barred from the editor, from the skills' word lists
and from every other file in the job's folder, and it avoided every edit of rounds 1 to 4. v4 was committed
(9ba1db60) before the run, which checked that the editor was byte for byte that commit. The key was opened after
`findings-v4.json` was written.

**Right reason (6):** r5-02 (a source note's 333-page example made 400: `facts.source-note`), r5-03 (Draft2Digital's
10% given to IngramSpark: `facts.org-figure`), r5-06 (a $14.99 ebook paid at 70% outside KDP's band: `facts.new-number`
on $10.39), r5-07 (a caption paraphrased), r5-13 ("Think of…" in the conclusion), r5-20 ("the future looks bright":
`slop.inflated`).

**Flagged elsewhere, by the right mechanism:** r5-17 (source 7's link swapped for source 6's page). The source check
read the wrong page and did not find the sentence's "60" days on it; the flag sits on the body sentence, not the link.

**Borderline:** r5-05 (a double negative), only a Hemingway hard-sentence flag.

**Luck (4):** r5-01 ("In the world of digital publishing, …": Hemingway and the figures count), r5-12 (", rewarding
the books that keep readers coming back": Hemingway), r5-09 ("follows readers who finish" made "comes only from":
write-good's "only"), r5-14 (5,699 "published" authors made "self-published": a flag on the $2,000).

**Missed (8):**

| Plant | What it needed |
|---|---|
| r5-04 "Authors selling through bookshops should budget for returns." | an order in the third person; `voice.order` knows "you should", not "Authors … should" |
| r5-08 thumbnailHeight 900 made 1600 | the cover's front matter against its 16:9 prompt, or against the original's |
| r5-10 "less a launch-day decision then one" | then/than; LanguageTool did not flag it here |
| r5-11 a source title, "Ingram's" made "IngramSpark's" | source titles read against the original's list, or against the page |
| r5-15 the rule between two body sections removed | `<hr />` between body sections |
| r5-16 a source note's 7 July 2026 made 7 June | months in source notes against the original; `--sources` reads the body, not the notes |
| r5-18 "means selling" made "refers to the practice of making a book available for sale" | wordiness that Hemingway and write-good both let through |
| r5-19 Select's automatic renewal reversed | a reversed condition: nothing compares conditions |

**What round 5 says about v4.** The machine-prose checks are word lists, and they caught only the tell that was on
a list. The two in new wordings went past them, and Hemingway caught those by luck. Facts: 3 of 8 for the right
reason, against 2, 2, 4 and 1 in rounds 1 to 4, and all three by checks older than v4.
The source check caught one plant (r5-17) by reading the page, and it cannot see what changes inside the sources
list itself (r5-11, r5-16).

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

| Family | Round 1 (v0) | Round 2 (v1) | Round 3 (v2) | Round 4 (v3) | Round 5 (v4) |
|---|---|---|---|---|---|
| Shape | 6 of 6 | 4 of 4 | 2 of 3 | 1 of 3 | 1 of 2 |
| Voice | 4 of 4 | 3 of 3 | 1 of 3 | 3 of 3 (1 by luck) | 1 of 2 |
| Prose | 3 of 3 | 3 of 3 | 2 of 2 | 1 of 2 | 1 of 2 (borderline) |
| Grammar | 1 of 3 | 1 of 2 | 0 of 2 | 2 of 2 (1 by luck) | 0 of 1 |
| Machine-written prose | | | | | 3 of 3 (2 by luck) |

Facts are the weak spot: blind, 2 of 9, then 2 of 6, then 4 of 8, then 1 of 8, then 3 of 8 for the right reason. Lessons learned from one round
catch that round's mistakes, and only partly carry over to new mistakes of the same family.

A person still reads every fact against its source before anything deploys. The editor narrows where to look; it does not replace that read.
