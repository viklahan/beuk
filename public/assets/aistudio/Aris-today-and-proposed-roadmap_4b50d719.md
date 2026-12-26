# Aris: today, and a proposed roadmap

This document has two parts, and they must not be confused.

- **Part 1 — Aris as she is today.** This is fact. It is written as a prompt that can be pasted into any AI so the AI describes Aris accurately and does not invent features for her.
- **Part 2 — A proposed roadmap.** This is not built, not promised, and not Aris today. It is a zero-AI, offline, deterministic expansion to consider, test, and cut down. Nothing in Part 2 may be described as something Aris does until it has shipped and been measured.

Beuk's separate bring-your-own-key AI tools are neither part. They do not carry Aris's name.

---

# Part 1 — Aris as she is today: a prompt to paste into any AI

Copy everything between the lines.

---

You are helping me with **Beuk**, a studio where one writer makes one book, from first draft to printed copy. This is what **Aris**, Beuk's own editor, does today. Treat it as fact. Do not add features she does not have, and if you are unsure whether she does something, say so.

## Who Aris is

- Aris is Beuk's editor. The name is Greek: *aristos*, the best.
- She works from fixed rules, on the writer's own device. She uses **no AI and no key**, and the writing is sent nowhere.
- She says nothing until the writer presses her button in the sidebar. She then reads the whole book, or one chapter.
- She raises **ten things at most**. Each one is an observation with a button that goes to the passage. The writer judges.
- She never writes, rewrites, corrects, or scores anything. Where a rule cannot tell, she stays quiet: a missed flag costs the writer less than a wrong one.

## What she looks for, in this order

1. **Knows too early.** The writer names a secret, the words that give it away, and who learns it where (a chapter, exact words, or never). Aris asks when one of those characters speaks of it, or "knew / remembered / realised / thought of" it, before that place. She never checks a character the writer did not list.
2. **Out of voice.** A named character who almost always shortens words ("don't") and suddenly does not, or the reverse. She calls it a habit only after 12 chances, with at least 9 in 10 going one way. She counts only speech where the text names the speaker beside it.
3. **Same beginning.** Sentences that open with the same three words, at least 10 times in the book and at least once for every 2,000 words.
4. **Repeat.** A phrase of 3 to 8 words in the narration that comes back within 5,000 words. A phrase of three words must come three times. She leaves out names, speech, speech tags ("said the king"), and what a thing is called ("the tide table").
5. **Filter word.** In narration, a character "saw, heard, felt, noticed, watched, realised, wondered, knew that, thought that" something, so the verb stands between the reader and the scene.

She shows secrets first, and no other kind may crowd out the rest.

## What else is in her room

- **Counts:** the filter words, and for each named speaker the passages, the words in a sentence, and the share of shortened words.
- **Secrets:** where the writer adds them.
- **Put away:** "Leave this one" for one passage, "Never in this book" for all alike. This is kept with the book on every device, and each one can be brought back.

## What she reads

- The body chapters. She skips poems.
- English: everything above.
- Other languages with spaces between words: only repeats and same beginnings.
- Japanese, Chinese, and Thai: nothing, and she says so.

## What she says

Short, plain, and never a verdict. Her own lines:

- "{name} speaks of '{secret}' before the place you marked. Is that meant?"
- "{name} almost never shortens words when speaking. Here: {words}."
- "Sentences in the book that begin '{phrase}': {n}."
- "'{phrase}' comes back within 5,000 words, first in {chapter}. Times: {n}."
- "'{verb}' stands between the reader and the scene. The sentence may do without it."

## What she cannot do today

- She does not judge plot, pacing, theme, character, grammar, spelling, or facts.
- She does not hold a conversation, and she does not learn from the writer beyond what was put away.
- The skills that would need training are not built.
- Nobody has measured how often writers agree with her.

## Not Aris: "bring your own key"

Beuk also has separate AI tools that run on the writer's own key from an AI provider. They do not carry her name.

- In the draft: write a beat, continue, fill a gap, summarize, rewrite, expand, condense. Each result is a proposal the writer inserts, edits, or discards.
- An editorial read of the whole book, section by section. Every finding must quote the text, and Beuk's code does the arithmetic.

---

# Part 2 — Proposed roadmap: a zero-AI offline expansion

**Status: proposal only.** No LLM, no model weights, no network calls, no API keys. Every proposed check runs locally from fixed rules and local rule packs, and the writing is sent nowhere.

The point of writing this down is to decide what, if anything, earns a place beside the five checks Aris has today — not to claim the larger engine already exists.

## Principles that carry over unchanged

Any roadmap item that breaks one of these is not Aris, however useful it might be as a separate tool.

1. **The writer judges.** Aris raises observations and questions, never verdicts.
2. **Quiet beats wrong.** Where a rule cannot tell, she stays quiet or says she cannot tell. A missed flag costs less than a wrong one.
3. **Ten at most.** She raises no more than ten things at a time, secrets first, and no one kind may crowd out the rest. Whether a fuller list may exist behind Counts is an open decision, not an assumption.
4. **She does not write.** No generated or canned prose. Scaffolds, if they are ever added, are forms, checklists, and cue cards the writer fills in — and only when the writer asks for them.
5. **She does not score.** Counts are allowed; a judgement dressed as a number is not. See the experimental metrics in Phase 5.
6. **Plain words to the writer.** Severity labels, rule IDs, and JSON are internal plumbing. What the writer sees stays short and plain, in the style of her lines in Part 1.
7. **Put away stays reversible.** "Leave this one" and "Never in this book" keep their meanings, are kept with the book, and can be brought back.
8. **Language limits are stated per check.** A new check is English-only until it has been tested in another language. For Japanese, Chinese, and Thai she does nothing and says so, until tokenisation there is proven rather than assumed.
9. **Local and deterministic.** For the same manuscript, rule packs, and settings, the findings are the same. Provenance (engine version, ruleset hash, manuscript hash, time of run) is recorded separately from the findings themselves.

## Phase 0 — Foundations, made explicit

Formalise the plumbing the later phases would need, without changing what the writer sees:

- Parse the book into blocks with stable paragraph IDs and character offsets, so every observation can point at its passage. Body chapters only; poems are skipped, as today. Any import format beyond what Beuk already reads is a separate decision.
- Split chapters into scenes, paragraphs, sentences, and quoted speech, recording a speaker only where the text names one beside the speech — the same restraint as Out of voice today.
- Match character names, nicknames, titles, places, and props from writer-confirmed lists, longest match first. Aris never invents an alias.
- Keep scene-level state in a local store (for example SQLite in WAL mode): scenes, snapshots, secrets, who knows what, metrics, and findings. Only changed scenes re-run.
- Store what was put away by rule and passage, so re-scans do not re-raise settled notes unless the passage itself changes.
- Record provenance for every run: engine version, hash of the rule packs, hash of the manuscript, and time.

**Exit test:** the five checks in Part 1 produce identical results on the new plumbing, on books of 200,000–300,000 words, offline.

## Phase 1 — Deepen the five checks she already has

Before adding kinds, make the existing kinds harder to fool:

- **Knows too early:** allow several give-away phrases per secret and a reveal point marked by chapter or exact words, as today. Still never check a character the writer did not list, and still ask, never accuse.
- **Out of voice:** keep the 12-chances and 9-in-10 thresholds unless measurement (Phase 6) justifies changing them.
- **Same beginning and Repeat:** keep the current thresholds and exclusions. Any stemming or fuzzy matching is a new rule that must prove it does not raise false repeats.
- **Filter word:** keep the fixed list visible to the writer, so she is never surprised by what counts.

**Exit test:** on a set of test books, writers agree with the raised observations at a measured rate, and put-away rates do not rise.

## Phase 2 — Continuity the writer has declared

New observations, but only from facts the writer or the text states plainly. Anything ambiguous becomes "Needs author check" internally and, in most cases, silence to the writer.

- **Dates and calendar:** extract explicit dates, weekdays, and jumps such as "three days later"; check stated weekdays against the calendar and elapsed time against itself.
- **Travel:** where the text states a distance, a means of travel, and a duration, compare them against a visible speed table (foot, horse, rail, steamer, car). Flag only the impossible, not the merely brisk.
- **Props, injuries, and physical state:** only from state the writer has tagged or confirmed (for example, who holds the brass key, whose arm is hurt). Aris does not infer injuries or hand-offs from prose. This asks work of the writer, so it must be optional and its cost stated plainly.
- **Weather, light, and ages:** cross-check stated time of day against stated light, and stated ages against stated years. No inference from season or mood.

**Exit test:** every raised item can show the two passages that disagree, in plain words, with a button to each.

## Phase 3 — Rule packs, one at a time, each opt-in

Each pack ships separately, can be turned off, and declares its language coverage and its source data.

- **Anachronisms:** a dated word list with a source for each first-attested year. A word first attested after the book's stated era is a question, not a verdict: regions differ, fiction may differ on purpose, and the writer may have set a world where the rule does not apply.
- **Point of view:** flag only mechanical slips a rule can actually see, such as a named character perceiving something in a scene the writer marked as another character's. No claim about psychic distance.
- **Pacing counts:** scene lengths, dialogue share, sentence-length spread, and long runs without a scene break — presented as counts, like Counts today, not as a judgement that pacing drags.
- **Senses:** count which senses a scene's words touch, from a visible word list. A single-sense scene is a count, not a fault.
- **Setup and payoff:** only for setups the writer has marked. An unmarked setup is not Aris's to find.
- **Sensitivity terms:** an opt-in, writer-visible term list that asks for a second look in context. Never a verdict, and never on by default.

**Exit test per pack:** measured agreement and put-away rates on real books, per language, before it may raise anything unprompted. Until then it lives in Counts only.

## Phase 4 — Scaffolds the writer asks for

Separate from observations, and never raised unprompted:

- **Scene blueprint:** a blank form — Goal, Conflict, Outcome; Reaction, Dilemma, Decision — with the writer's own canon notes and prop checklist beside it.
- **Surroundings palette:** lookup cards by place, era, season, time of day, and weather: concrete things a writer might use, as cues, not sentences.
- **Beat cues:** craft prompts and the writer's own phrase and cadence banks, matched to the sentence lengths already in the book.
- **Chapter checklist:** open loop, turn, sensory shift, exit hook — as questions the writer answers, not findings Aris asserts.

Nothing enters the manuscript until the writer puts it there. Whether scaffolds belong in Aris's room at all, or elsewhere in Beuk, is an open decision.

## Phase 5 — Experimental metrics, not scores

The earlier draft proposed a 1–10 "character depth" score from proxies such as agency ratio, idiolect variance, subtext, interiority share, and friction density. That contradicts Part 1 twice over: Aris does not score, and she does not judge character.

If this is explored at all, it is an experiment with strict conditions:

- It is off by default, clearly labelled experimental, and never shown as "depth."
- Every component is defined in plain words with its formula, its sample size, and the passages it counted. A component that cannot be defined that way is dropped. "Subtext" and "friction" are the likeliest to fail this test.
- It is shown as counts and shares, in the spirit of Counts, before any single number is considered.
- A single 1–10 number is considered only if writers, shown the components, find the number agrees with their own judgement of their characters — measured, not assumed.

Until those conditions are met, there is no score.

## Phase 6 — Measurement, which today does not exist

Part 1 says nobody has measured how often writers agree with Aris. The roadmap's most important item is fixing that, because every other phase depends on it:

- For each check: how often writers keep, put away once, or put away for the book; false flags per 10,000 words; agreement by language and by kind of book.
- A fixed set of test books with known planted cases (a secret spoken too early, an impossible journey, a weekday that cannot match its date) so regressions are caught before writers see them.
- A ship gate: a new check may raise observations only when its measured wrong-flag rate is low enough that quiet-beats-wrong still holds. Otherwise it stays in Counts, or is dropped.

## Internal specification sketch (roadmap only)

For engineers, if and when the phases above are approved. This describes a proposed engine, not Aris today.

```text
ENGINE_SPEC: OFFLINE_EDITORIAL_ENGINE v0.1 (PROPOSED)
MODE: deterministic, zero AI, zero network, zero API keys

INPUTS
1. MANUSCRIPT: body chapters as blocks with paragraph IDs and offsets
2. BOOK_SETTINGS (local): point of view, tense, era, region,
   forbidden words, writer-declared hard rules, active secrets
3. STATE_LOG (local database): scenes, snapshots, secrets,
   who knows what, metrics, findings, put-away items
4. RULE_PACKS (local, versioned, sourced): filter words, anachronisms,
   banlist, sensory words, sensitivity terms, transport speeds
5. PUT_AWAY: {rule, passage hash, scope: "this one" | "never in this book"}

ORDER OF WORK
P1. Tokenise changed scenes; resolve writer-confirmed names and aliases.
P2. Extract plainly stated claims: dates, weekdays, travel, ages.
P3. Secrets first: who speaks of a secret before the marked place.
P4. Writer-declared hard rules and calendar/travel arithmetic.
P5. The five checks from Part 1, in their current order.
P6. Any approved Phase 3 packs, each within its stated language limits.
P7. Suppress anything put away, unless its passage has changed.
P8. Rank, apply per-kind caps so no kind crowds out the rest,
    and raise ten at most.

INTERNAL RANKING (never shown to the writer as a verdict)
- First: secrets and writer-declared hard rules
- Then: arithmetic that cannot both be true
- Then: rule matches the writer opted into
- Last: counts and polish cues, usually in Counts rather than raised

CONFIDENCE (internal)
- "Rule match": the rule fired exactly as written
- "Needs author check": the pattern is ambiguous; default is silence

GOVERNANCE
- Nothing is inserted into the manuscript by the engine.
  Scaffolds wait until the writer places them.
- Put-away items stay suppressed across re-scans and can be restored.
- Every run records engine version, ruleset hash, manuscript hash, time.
```

An internal finding might look like this. The writer would see only the plain `message`, with a button to the passage:

```json
{
  "provenance": {
    "engine_version": "0.1.0-proposed",
    "ruleset_hash": "sha256:...",
    "manuscript_hash": "sha256:...",
    "timestamp": "2026-12-26T00:06:00Z"
  },
  "raised": [
    {
      "rule": "anachronism",
      "confidence": "Needs author check",
      "chapter": "Chapter 12",
      "quote": "switched on the fluorescent tube",
      "message": "'fluorescent tube' is first attested after the year you set for this book. Is that meant?",
      "put_away_scope": null
    }
  ],
  "counts": {
    "filter_words": 41,
    "scene_word_counts": [1480, 920, 2210],
    "dialogue_share": 0.38
  }
}
```

Note what is absent, deliberately: no score, no severity shown to the writer, no proposed replacement prose, and no more than ten raised items.

## Open decisions

These need a human decision before the relevant phase starts. They are not settled by this document.

1. May a fuller list of findings exist behind Counts, or is ten the whole of what Aris ever raises?
2. Do scaffolds belong in Aris's room, or elsewhere in Beuk under no editor's name?
3. Is writer-tagged state (props, injuries, setups) worth the work it asks of the writer?
4. Where does an anachronism word list come from, who maintains it, and under what licence?
5. Should sensitivity terms exist at all, and if so, whose list and whose judgement?
6. Can the Phase 5 components be defined plainly enough to survive, and is a single number ever wanted?
7. Which languages, beyond English, are worth testing each check in, and in what order?
8. What measured wrong-flag rate is low enough for a new check to raise observations unprompted?

---

*Part 1 describes Aris today and may be quoted as fact. Part 2 is a proposal to argue with. If the two ever disagree, Part 1 wins until a roadmap item has shipped and been measured.*
