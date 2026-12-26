# Build Aris, Beuk's own editor

You are finishing one feature in Beuk, a book-writing and typesetting studio. The code is the public repository `github.com/viklahan/beuk`, branch `main`. You are the builder. The person you are building for is V.

Part of Aris is already on `main` and works. You extend it. You do not rebuild it.

Facts marked **checked** were read or run at commit `42a3f6d46bb3aaedd777af582280be7f5770549c` (24 December 2026). If the code you see differs, trust the code and say so in your report.

---

## 1. What Aris is

Aris is a trained editor who reads a novel and asks the writer about things that may be wrong: a character who knows a secret too early, a lost knife back in a hand, a phrase that keeps returning. In interface text she is "she".

**V's rulings. Nothing in this prompt or in the code overrides them.**

1. **No key and no outside AI, ever.** Aris asks for no API key and calls no AI service: not Gemini, OpenAI, Anthropic, OpenRouter, Hugging Face or any other. You, Gemini, are only the builder. No Gemini API call, SDK or key may appear in the product.
2. **The manuscript never leaves the writer's device** for Aris. Her rules and her model run in the browser.
3. **V trains her.** The labels are made by people. Do not label rows, invent labels, or generate "synthetic" training data with an AI.
4. **Aris is not BYOK.** BYOK ("bring your own key") is a separate feature that uses the writer's own AI key. Its code kept the old name: `src/aris`, `studio/src/aris`, `/api/aris`, `ARIS_ENABLED`. Never import from it, change it, or call Aris "BYOK".

**How she behaves.**

- Nothing appears until the writer opens her room.
- She shows ten flags at most, worst first.
- A continuity flag is a question. Flashbacks and lying characters make accusations wrong.
- When she cannot tell, she says nothing. A missed flag costs less than a wrong one.
- A dismissal is final until the writer brings it back.
- She does not write prose. She points, or offers a cut.
- Say "no key, no outside AI". Never say "no AI": a trained skill is machine learning.

## 2. What you can finish, and what waits for V

| Part | What it is | You can finish it? |
|---|---|---|
| 1 | More of what rules can do | Yes |
| 2 | The reading engine: scenes, events, ledger, checks | Yes, tested on events written by hand |
| 3 | Running a trained model in the browser | The code, yes. It stays off, because no trained model exists |
| 4 | Training code for two more skills, and the exam runner | The code, yes. The training run is V's |
| 5 | Three samples for Aris's public page | The samples, yes. V picks one |

**Only V can do these. Do not do them, simulate them, or report them as done:**

- Fill in the labelling sheet, and the second reader's sheet.
- Plant the 20 test errors in ten chapters.
- Run the training on V's own computer, called Legion (Windows, NVIDIA RTX 3080 Laptop, 16 GB).
- Decide where the trained weights are hosted.
- Switch a trained skill on.
- Sign off translations, merge, and deploy.

**As of today no skill has been trained and no accuracy has been measured.** So: do not ship a stand-in model that looks real, do not write a score you did not measure, and do not let the interface say or hint that Aris has learned anything.

## 3. What is already on `main` (checked)

| File | What it does |
|---|---|
| `studio/src/houseEditor/text.ts` | Reads a chapter. Markup is blanked **in place**, so every offset is an offset in the stored text. Finds speech, sentences, words. |
| `studio/src/houseEditor/rules.ts` | Pure rules. `read(input)` returns `{ flags, filters, voices, lost }`. `pick(flags, dismissed, sec?)` chooses at most ten. |
| `studio/src/houseEditor/store.ts` | Dismissals and secrets, kept in the book at `meta.houseEditor`. `bookFor()` builds the rules' input. |
| `studio/src/houseEditor/HouseEditorDialog.tsx` | Her room: flags, Secrets, Counts, Put away. |
| `studio/src/styles/house-editor.css` | Its styles. |
| `studio/src/shell/Shell.tsx` | The button `#btnHouseEditor` and the dialog's mount. |
| `src/i18n/strings/ariseditor.json` | Her 49 strings, `ared.*`, in 15 languages. |
| `src/book/schema.ts`, `Meta.houseEditor` | The stored shape. |
| `studio/src/history/history.ts`, `restoreDoc` | A History restore keeps today's dismissals and secrets. |
| `studio/test/house-editor.test.ts`, `house-editor-ui.test.tsx` | Her tests. |

She already does this:

- **Repeats:** a phrase of 3 to 8 words that returns in narration within 5,000 words.
- **Openers:** sentences that keep starting with the same three words.
- **Filter words:** saw, heard, felt, noticed, watched, realised, wondered, knew that, thought that.
- **Voice:** a named speaker who breaks their own habit of contracting words, or of never doing it. It needs 12 chances and nine in ten one way.
- **Secrets:** the writer names a secret, the words that give it away, and where each person learns it. She asks about any earlier mention.
- **Dismissals** for one passage or for the whole book, and "Bring back".

She reads English in full. In other languages with spaces between words she looks only for repeats. Japanese, Chinese and Thai she does not read. Keep that: `reads(lang)` decides, and everything you add is English only.

Before writing code, read `CLAUDE.md`, `docs/strings.md`, and the section "Studio: Aris, Beuk's own editor" in `docs/ENGINEERING.md`.

### Four traps (checked)

1. **The word "aris" is forbidden in `studio/src`** outside BYOK's folder and its mount lines, in any letter case, comments included. `studio/test/aris-isolation.test.ts` enforces it. Inside the studio she is `houseEditor` / "the house editor". Her name reaches the screen only through `ared.*` strings. Never edit that test.
2. **String keys must be written out in full.** `t('ared.' + kind)` fails `keys.test.ts`. Use a table of literal keys, as `KIND` does in the dialog.
3. **Scenes have no ids.** They are known only by position, so a scene number shifts whenever a break is added. Never store one as an id.
4. **`client/index.html` is the old 1.0 studio.** Add no screens or features there. Only `npm run strings` may change it.

---

## Part 1. What rules can still do

Extend the files above. Add new pure files beside them where one would grow too large.

**1.1 Dismissal reasons.** After "Leave this one" or "Never in this book", offer three optional one-tap reasons: "I meant it", "It is the character's voice", "Fixed elsewhere". Dismissing must still take one tap. Store it as an optional `reason` (`meant`, `voice`, `fixed`) on the dismissal.

**1.2 She learns the writer's taste.** When the writer has left three separate passages with the same `kind` and `key`, and none of the three has the reason `fixed`, the next such flag offers "Never in this book" first. She only offers. She never silences something on her own.

**1.3 "In all my books."** A third scope, for `repeat`, `opener`, `filter` and the new `beat` only. The other kinds are tied to one book's characters. Keep these on this device in `localStorage` under `beuk.houseEditor.always.v1`, read defensively, and word the button "In all my books, on this device". "Put away" lists them and can bring them back.

**1.4 Why this flag.** Every flag carries `basis`: the rule's name and version (such as `voice/1`), the Covenant entry it relied on (its id and a short fingerprint of its content), and the model revision if a trained skill took part. The Covenant is Beuk's story bible, `state.bible`. Show the basis under a closed "Why this?" line on the card, in plain words. Save a copy with each dismissal, and in the `note` of each suggestion from 1.5, with the date. This is V's audit trail: six months later the writer can see which rule and which Covenant entry caused it.

**1.5 Offer the cut.** For a filter flag of exactly the shape *Name or pronoun + saw / noticed / realised + "that" + a full clause*, add "Suggest the cut". "Mara saw that her hand was not steady." becomes "Her hand was not steady."

- It is recorded as an ordinary suggestion through Suggest mode (`recordEdits` in `studio/src/revision/record.ts`), never written into the chapter directly. The writer then accepts or rejects it in the bar that exists. Study how `studio/src/revision/plugin.ts` calls it, and pass `last` as null.
- One sentence is one suggestion. That is how the writer accepts one and rejects another.
- Offer nothing for any other shape, inside speech, where the sentence holds markup, or in a book the writer may not edit. An Agora viewer or reviewer may not; see `readOnly` in the dialog. (Agora is Beuk's shared writing.)

**1.6 The writer's voice notes.** For a character, the writer may set "always shortens words", "never shortens words", or neither, and list words that person would never say. She asks about speech that breaks a note, only where the text names the speaker. A note needs no 12 chances. Kind `voice`. The writer's note wins over the measured habit.

**1.7 The writer's marks for injuries and objects.** Built like Secrets, using the same way of marking a place:

- An **injury**: who, what (from a list: hand, wrist, arm, shoulder, foot, ankle, leg, knee), from which place, until which place or never healed.
- An **object**: its words (and, if the writer likes, words it must never be called, which she asks about anywhere), who lost it or gave it away, from which place, until it returns or never.

She asks when, between those places, a sentence of narration names that character and also:

- for an arm, hand, wrist or shoulder: says "both hands", "two-handed" or "both arms";
- for a foot, ankle, leg or knee: says that person ran, sprinted, jumped, leapt, climbed or kicked;
- for an object: says that person held, carried, drew, raised, gripped, wore or pocketed it, with the object's own words in the same clause.

Leave out sentences with *not, never, could not, if, would, had* before the verb. New kinds: `injury`, `object`.

**1.8 Body beats.** Count small physical beats (nodded, shrugged, sighed, smiled, frowned, swallowed, blinked, let out a breath, and the like) with a person as subject, in narration. Flag one that comes more than five times in 5,000 words, on its latest place, with the count. Kind `beat`.

**1.9 Scene openings.** When three or more scenes in a row open on weather, sky or light, raise one flag on the third. Judge only the first sentence, by a short word list, and only where the weather word is the subject or follows "it was". Kind `opening`.

**1.10 Pacing counts.** In Counts, list each scene's words and its share of dialogue. Use `insDialogueText` (already in the closure). Show the writer's own scene-card tags beside it (`section.sceneCards[].tags`, matched by `at`). It is a table, never a flag.

**1.11 Leftovers.** A bracketed note still in the text: `[TK]`, `[TODO …]`, `[TBD]`, `[INSERT …]`, `[author note: …]`, `[note: …]`. Also a paragraph of narration that opens with a planning label: `Timeline:`, `Continuity:`, `Backstory:`, `Canon:`, or a cast-sheet line shaped *Name, 35 — role*. Flag it where it stands. Never delete it. Kind `leftover`.

**1.12 The same passage twice.** Two paragraphs within eight of each other, each longer than 85 characters and each with more than 12 different words of five letters or more, that share more than 48% of those words. This catches a paste or an old draft left in. Leave out verse, letters and refrains the markup shows as such. Kind `doubled`.

**1.13 Someone who is gone.** Built like the marks in 1.7. The writer marks where a character dies or leaves the story, and where that person returns, or never. She asks when that person, by name, later does something or speaks in narration. She stays silent when the sentence or the scene's first paragraph holds *remembered, dreamed, ghost, memory, years earlier* and the like, when the verb is "had" plus a past form ("Tomas had said"), and when the name is only mentioned. Do **not** try to detect a death from the text: see the trial below. Kind `gone`.

**1.14 Meeting twice.** Two Covenant characters stand in the same sentence as "had never met", "introduced himself to" (herself, themselves), or "shook hands for the first time", and both of them already acted or spoke in one earlier scene. All of it must hold. Kind `met`.

**1.15 The clock.** Two narrow checks, kind `clock`:

- A chapter that opens on a date line (day, month and year, alone in its first block) earlier than the date line of the chapter before it.
- Inside one scene, night has fallen, and later it is noon or the sun is high, with no words between them that start a new day or look back.

**1.16 The same description again.** The same trait (eye colour, hair, height, a scar, an age in years) set directly beside the same character's name in three or more chapters. One flag, on the latest. Kind `described`.

**1.17 Who is where.** In Counts, a table of Covenant characters against chapters, with how often each is named. It shows at a glance who vanishes for ten chapters. It is a table, never a flag.

**Where 1.11 to 1.17 come from.** V has an earlier app, Beuk Press Studio, that checks generated books. You do not need it. These are its ideas, narrowed for Aris. Its rules were tried as written on the fixture books, about 440,000 words of finished prose, letting the rules pick the names:

| Its rule | Flags | What that means |
|---|---|---|
| A dead or departed character acts | 4 | All four wrong: "Athos would have died", "Aramis remained behind" |
| Greeted as a stranger again | 35 | The phrase only had to stand somewhere in the same chapter as the name. Unusable |
| "I" or "we" slips into third person | 49 chapters | The 17 looked at were storytellers who say "we", forewords, letters and speech. Unusable |
| Leftover notes and labels, doubled paragraphs, night then noon | 0 | No false flags. Whether they catch real errors is not known |

So do not copy its code, and do not bring over: its score out of ten, its PASS or FAIL, its "all verified" messages, its list of clichés, its automatic repairs, or any call to Gemini. Aris never grades a book.

**Fit it together.** Add the new kinds to `Kind`, `KINDS`, `ORDER`, `SHARE` and the schema comment. `pick()` keeps its limit of ten, and no kind may crowd out the rest. Order: `leftover`, `secret`, `object`, `injury`, `gone`, `position` (Part 2), `met`, `clock`, `doubled`, `voice`, `opening`, `beat`, `described`, `opener`, `repeat`, `pacing` (Part 2), `filter`. Books saved today must load, and save back, unchanged. New fields are optional and absent until used. `restoreDoc` must carry them too.

**Measure it.** Run the finished rules over the eleven books in `tests/fixtures/books/real`. Read every flag that 1.8, 1.9, 1.11, 1.12 and 1.14 to 1.16 raise, and give the counts and the wrong ones in your report. (1.13 needs a writer's mark, and 1.14 to 1.16 need Covenant names: put the main characters in by hand for this run.) If most flags of a kind are wrong, tighten the rule or leave it out and say so.

---

## Part 2. The reading engine

A trained model will turn sentences into **events**. Code checks the events. No model decides that something is a plot hole.

Build it without a model. The model sits behind one interface, and your tests supply a hand-written fake.

### 2.1 Reading a scene

- Cut each section into scenes at blocks that match `SCENE_BREAK_BLOCK_RE` (already in the closure).
- **Fingerprint** each scene: SHA-256 of its text, the Covenant character names and aliases found in it, and the reader's version (the model revision plus the event format's version).
- Keep each scene's events in IndexedDB, database `beuk-house-editor`, under the book's id and the fingerprint. Offsets inside are relative to the scene. An edited scene gets a new fingerprint and is read again. A moved scene is not.
- It is only a cache. It can be deleted at any time and rebuilt. Drop fingerprints the book no longer holds, and handle storage that refuses.
- Remove a book's cache when that book is removed from the device.

### 2.2 The event

```ts
type Change = 'has' | 'puts down' | 'gives' | 'hurt' | 'healed' | 'sits' | 'stands'
  | 'lies down' | 'arrives' | 'leaves' | 'learns' | 'tells';
type Mention = { text: string; s: number; e: number; person: string | null }; // Covenant id, or null: unclear
type SceneEvent = {
  s: number; e: number;              // the sentence, within the scene
  change: Change;
  when: 'now' | 'earlier' | 'only said';
  who: Mention | null; what: Mention | null; to: Mention | null;
  p: number;                         // the skill's confidence, 0 to 1
};
type Passage = { s: number; e: number; weather: boolean; p: number;
  kind: 'dialogue' | 'action' | 'thought' | 'backstory' | 'summary' | 'description' | 'other' };
type SceneReading = { events: SceneEvent[]; passages: Passage[];
  speakers: { s: number; e: number; person: string | null; p: number }[] };
```

What the labels mean, as V's readers mark them:

- `has` covers picking something up and already holding or wearing it.
- `earlier` means the narrator says it already happened.
- `only said` means a character claims it. Characters lie, so it is never a fact.
- Orders, plans, wishes, "if" and figures of speech are no event at all.

### 2.3 The ledger

After any change, replay **all** scenes' events in book order from the start. Do not build logic for "which later scenes are affected". That is where stale results come from, and a full replay is cheap: in an earlier trial 18,000 events took 1.4 milliseconds.

- Only `now` changes state. `earlier` also does, for `hurt` and `has` alone. `only said` never does.
- An event whose person is null is skipped.
- Names match as whole words with matching capitals, so Will and Grace are not will and grace. Reuse `whoIs()`.
- Skip a scene that is mostly `backstory`.

### 2.4 The checks

| Kind | She asks when | She stays silent when |
|---|---|---|
| `object` | A person gave X to someone, or lost, burned, broke or threw it away, and later `has` X | anything in between could have brought it back; X was only set down; two things share the name |
| `injury` | A hurt arm, hand, leg or foot is used as in 1.7 before a `healed` | a passage in between skips weeks or longer; the body part is not named |
| `position` | Someone sits twice, or stands twice, in one scene with no other position in between; or hands something over after leaving the scene | the scene changes; the person is unclear |
| `secret`, `voice` | As today, also on lines whose speaker the model named | the speaker is unclear |
| `pacing` | In a scene the writer tagged "chase", 400 or more words in a row are backstory, thought or description | the scene has no such tag |
| `opening` | As 1.9, using `weather` instead of the word list | fewer than three in a row |
| `filter` | The rule finds the word and the model says "cut" above the model's own cut line | the model says "keep" or "not one" |

**Second opinion.** When a rule and a trained skill find the same thing, the flag ranks first within its kind. When only one of them does, it ranks below. There is never a second outside model.

**Each check has its own switch,** read from the model's manifest (Part 3). All are off until V passes them. With a check off, Aris behaves exactly as Part 1 leaves her.

**Out of scope:** judging whether a confrontation "ends without an emotional shift", and writing replacement prose.

---

## Part 3. Running the trained model in the browser

Copy the approach of on-device dictation, which already downloads a model once and runs it locally. Read `studio/src/dictation/worker.ts`, `modelCache.ts`, `DictationDownloadDialog.tsx`, `studio/scripts/fetch-dictation-model.mjs` and `dictation-model.manifest.json` first. Copy the pattern into `studio/src/houseEditor/model/`. Do not change dictation.

### 3.1 What the training kit produces

V's kit writes a folder `model/` holding `aris.onnx`, the tokenizer's files, and a card, `aris.json`. The browser file measured about 165 MB with the real base model, ModernBERT-base (Apache 2.0).

**Inputs**, all int64, shape `[batch, tokens]`, at most 512 tokens, padded to a multiple of 8:

- `input_ids`
- `attention_mask`
- `focus`: 1 on the tokens of the text being judged, 0 on everything else, special tokens included.

**Outputs**, raw scores, in this order:

| Name | Size | Meaning |
|---|---|---|
| `change` | 12 | has, puts down, gives, hurt, healed, sits, stands, lies down, arrives, leaves, learns, tells. Sigmoid each; 0.5 or more counts. None may count. |
| `kind` | 7 | dialogue, action, thought, backstory, summary, description, other. Softmax. |
| `weather` | 2 | no, yes. Softmax. |
| `verdict` | 3 | cut, keep, not one. Softmax. |
| `when` | 3 | now, earlier, only said. Softmax. |
| `spans` | tokens × 6 | start and end columns for who, what, to: columns 0–1, 2–3, 4–5. |

Read the label order from `aris.json`, not from this table, and refuse a model whose labels you do not know.

**How each question is put.** "Pair" means tokenizer text and second text, with `focus` on the second. "Single" means one text, all of it in focus.

| Task | Form | First text | Judged text |
|---|---|---|---|
| What changed | pair; single if nothing stands before | the sentence just before | the sentence |
| Its details (`when`, `spans`) | pair, one run for each change found | the change's name, such as `gives` | the sentence |
| Passage | single | none | the paragraph |
| Filter word | pair; single if nothing stands before | the sentence just before | the sentence with the word marked: `Mara <<saw>> that …` |

For a span, take the best-scoring start and end inside the focus, end not before start, at most 12 tokens long.

**Tokenizing (checked).** The JavaScript tokenizer in the studio (`@huggingface/tokenizers` 0.2.0) returns no character offsets, which spans need. They can be rebuilt. ModernBERT's tokens are byte-level, so map each token's characters back to bytes with the GPT-2 byte alphabet and add up the lengths. On 3,002 paragraphs, mostly from the repository's book fixtures, this gave the same token ids as Python every time. It gave the same offsets on all but one, where an emoji is split across tokens. Snap to whole characters there.

### 3.2 The runner

- A module worker named `worker.ts`. The build keeps `worker-*.js` out of the offline precache by that name (`studio/vite.config.ts`).
- Same origin only: no request to Hugging Face or any other host at run time. Keep dictation's same-origin guard and its settings. The site's security policy allows no other host.
- Try WebGPU, then WebAssembly, with a fresh worker for the second try, as dictation does.
- **Speed.** On four processor cores, 400 tokens took about 1.9 seconds, so one pass over 300,000 words is about half an hour. The studio's WebAssembly runs on **one** thread, so expect slower. That has not been measured, nor has WebGPU. So: read in the background, only after the writer asks. Show progress, allow stop and resume, save each finished scene at once, and never slow down typing.
- Run the filter skill only on words the rules found, and the details run only where a change was found.

### 3.3 Fetching it

- `studio/scripts/house-editor-model.manifest.json`: revision, licence and credit, base path, cache key, each file's path, size and SHA-256, and a `checks` object with one true/false for each check in 2.4.
- **Commit it empty:** no revision, no files, every check false. An empty manifest means no download button, no worker, and no mention of a model anywhere in the interface.
- `studio/scripts/fetch-house-editor-model.mjs`: with an empty manifest it prints one line and exits 0. Otherwise it takes the files from `HOUSE_EDITOR_MODEL_DIR` or from the manifest's address, checks every size and hash, and exits non-zero on any mismatch.
- `studio/scripts/make-house-editor-manifest.mjs <model folder> --revision <name>`: fills the manifest from the kit's output. It refuses a rehearsal model (`"rehearsal": true` in `aris.json`). It leaves every check false.
- Serve from `/studio/house-editor-model/<revision>/`. Git-ignore `studio/public/house-editor-model/`. **Model weights are never committed.**
- With a filled manifest, the room offers the download, says its real size, and can remove it. The rules work without it.

### 3.4 Credit

Where the download is offered, show the kit's `credit` line from `aris.json`. LitBank's licence (CC BY 4.0) requires it.

---

## Part 4. Training code for the last two skills, and the exam

**None of this goes in the Beuk repository.** The repository is public and the kit was kept out on purpose. Deliver this part as a separate folder, `aris-training-2/`. Do not commit it, quote it or mention it in the repository. The one exception is the exam runner in 4.3.

V attaches `Aris training kit.zip` to this prompt. If it is missing, skip 4.1 and 4.2 and say so at the top of your report. Do not rebuild the kit from memory. V's labelling sheet is not attached, because it holds V's own book. Do not ask for it. Write your own few invented rows to test with.

### 4.1 Who is who, and who is speaking

The kit trains three skills with one shared model: what changed, passage, filter word. Add two, learned from LitBank (`github.com/dbamman/litbank`: 100 older works, 210,532 tokens, CC BY 4.0). Read its README and the README in each data folder for the file formats.

All five skills stay in **one** model file, so the writer downloads once. Start with this design. It is untested, so say if you find it wrong:

- One new output, `link`, tokens × 2: the start and end of an answer inside a window of up to 512 tokens. The first token means "unclear".
- **Who is who:** the window ends just after the mention, which is marked `<<she>>`. The answer is the nearest earlier *name* of the same person.
- **Who is speaking:** the quotation is marked, with text on both sides. The answer is the mention of its speaker.
- Code then ties the name to a Covenant character, with `whoIs()`.

Rules for it:

- Import `aris_train.py`. Leave its scoring, its base-model pin and its fold logic as they are. Keep the old outputs in their order and add `link` last.
- Hold back whole books, as the kit does. Never score on a book the model read.
- Compare each skill with a simple baseline: the nearest earlier name for skill 1; the speaker named beside the speech, else unclear, for skill 2. Report the score, the 95% range and the baseline.
- Report how often it answers and how often it is right when it answers. Aris needs the second number high, and may pay for it with the first.
- Shrink with the kit's own `export()`: weights-only 8-bit. Ordinary dynamic int8 changed 23 of 100 answers in a trial.
- Do not use BookNLP's trained weights. Their training data raises a licence question.
- The sheet "Who speaks" (100 rows from one of V's books, answered by V) is a test. Never train on it.

You may run it on a processor with a tiny model and a few rows, to prove the code runs. Label that output **SMOKE TEST, SCORES MEAN NOTHING**, as the kit's rehearsal does.

### 4.2 The parity file

Add a command that writes `parity.json`: 50 invented sentences covering every task, with the token ids and raw outputs Python gets from `aris.onnx`. The browser runner's test reads the file if it exists and compares within a small tolerance. With no file, the test is skipped and says why.

### 4.3 The exam runner (this goes in the repository)

`tools/house-editor/exam.ts`. It takes two Beuk backup files, one clean and one with V's planted errors, runs the same code the studio runs, and writes `flags.jsonl`, one flag to a line:

```json
{"copy":"planted","chapter":"Chapter 5","kind":"injury","quote":"She lifted the trunk with both hands."}
```

- `copy` is `clean` or `planted`.
- `kind` is one of `knows too early` (our `secret`), `object`, `injury`, `position`, `voice`. Leave out every other kind.
- Write the flags a writer would see, chapter by chapter, through `pick()`.
- `quote` is the whole sentence as the book holds it. `chapter` is the title as the book holds it.
- Print the clean copy's word count.

The kit's `score_planted.py` marks the file. **The bar for each check:** half the planted errors caught, 7 in 10 shown flags right, and at most one false flag in 10,000 clean words. V runs the exam and decides. You do not.

---

## Part 5. Samples for Aris's public page

`/aris` redirects to `/byok` today, because her page was never made. Do not change the route.

Deliver three different single-file HTML samples in a folder outside the repository, `aris-page-samples/`, for V to choose from. Use Beuk's own look: read `docs/ENGINEERING.md`, the `/byok` page and `content/aris/persona.md` (only the "Page" section is about her). Use no outside fonts, scripts or images.

- Say what she does **today**: the list in section 3 plus what you finished in Part 1. Nothing about trained skills, except at most one line saying V is teaching her to read more.
- Include: no key, no outside AI, your book stays on your device, ten things at most, you decide.
- No invented quotes, users, numbers or accuracy claims.

---

## Tests

Every test must fail without your code, pass with it, and check real values. Write the test text yourself. Never copy a passage from a book.

- **Part 1:** each rule's hit, and each case where it must stay silent, including the wrong flags quoted in the trial table; three dismissals lead to an offer and never to silence; "in all my books" survives a reload and can be taken back; the cut is recorded as a suggestion and leaves the chapter's text unchanged; a read-only member sees none of the writing controls; an old book round-trips unchanged.
- **Part 2:** the fingerprint changes with an edit and not with a move; an edit in chapter 1 corrects a flag in chapter 9; a flashback, a lie, a healed arm and an unclear "she" raise nothing; each check off means nothing from it.
- **Part 3:** an empty manifest shows and downloads nothing; a wrong hash is refused; a rehearsal model is refused; a request to another origin is blocked; stop and resume lose no finished scene; offsets are right on curly quotes, accents and emoji.
- **Part 4.3:** a small invented pair of books gives exactly the expected lines.

Run what applies:

```
npm run strings -- --check
npm run build
cd studio && npm run typecheck
cd studio && npx vitest run
node tools/page-selfchecks/run.mjs
```

The page self-checks are needed because new strings change `client/index.html`. For the server suite use `npm run test:bench` on Windows and `npm test` on Linux.

Never skip, weaken, delete or rewrite an existing test to get a pass. The completeness guards in `CLAUDE.md` fail on purpose until you classify what you added. Classify it.

## Strings and documents

- New strings go in `src/i18n/strings/ariseditor.json`, then run `npm run strings` and commit both files. Never hand-edit a string block in `client/index.html`.
- Write English only. The tool needs every language, so put the English text in the other 14 and list the keys in your report as **not translated**. Never change an existing translation.
- Plain, short sentences in Aris's manner: "Tomas has the knife again. He gave it to Agnes in Chapter 3. Is that meant?"
- Update her section in `docs/ENGINEERING.md`, `docs/book-format.md` and `docs/privacy-inventory.md`, and add a `CHANGELOG.md` entry for Part 1 only. Parts 2 and 3 are invisible to writers, so they get no changelog entry.

## Rules for handing it over

These win over everything else here except V's rulings in section 1.

1. **Start from today's `main`.** Put the commit you started from on the first line of your report.
2. **Work in the real repository**, on a new branch, `feat/house-editor-2`, one commit or more for each part, in order. Each part must stand and pass on its own. Do not start a new project, copy the studio, or reformat files.
3. **Do not push, merge, open a pull request or deploy.** V does that. If you cannot use git, send only the files you changed or added, each whole, at its real path.
4. **Never edit these:** `src/app.ts`, `src/auth.ts`, `src/config.ts`, `src/db.ts`, `src/index.ts`, `src/migrate.ts`, `src/routes/`, `src/aris/`, `studio/src/aris/`, `migrations/`, `deploy/`, any `Dockerfile`, `docker-compose.yml`, `Caddyfile`, any `package.json` or `package-lock.json`, `.github/`. Where the work needs a change there, write the exact diff and one line of reason in `studio/src/houseEditor/WIRING.md`. You will need it for the model's copy step in the `Dockerfile`, its cache header in `src/routes/studio.ts`, and `onnxruntime-web` 1.31.1 and `@huggingface/tokenizers` 0.2.0 as direct dependencies of the studio at the versions already installed.
5. **Add no other dependency.**
6. If you run in AI Studio and its preview needs scaffolding, keep all of it in one new file, `aistudio-preview.ts`, at the repository root. V deletes it.
7. **No empty test files.** If you could not write a test, say so.
8. **If you cannot finish everything,** finish the parts in order and stop cleanly. Two finished parts are worth more than five half-built ones. Leave no placeholder and no TODO in shipped code.

## Your report

1. The commit you started from.
2. For each part: finished, partly finished or not started, and what is missing.
3. Every file added or changed, and what `WIRING.md` asks for.
4. Tests: written, run, passed, failed, and **not run**, with real counts. If you could not run something, write "not run".
5. What the new rules raised on the eleven fixture books, and how many looked wrong to you.
6. Where you departed from this prompt, and why.
7. The untranslated keys.
8. What is waiting for V, copied from section 2. State plainly that no skill has been trained and no accuracy has been measured.
