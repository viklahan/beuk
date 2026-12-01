# Beuk Workshop — Technical Draft & User Workflow

This document explains how the **Workshop** tab works end to end—for writers using it on their desk and for engineers maintaining the offline generator, optional connected provider, storage model, and export pipeline.

---

## 1. End-to-End Writer Workflow

```
┌────────────────────────────────────────────────────────────────────────────┐
│  1. PICK PROVIDER                                                          │
│     • Offline (default): instant, local, zero account/key, 45 languages    │
│     • Gemini (optional): writer's own encrypted key, enabled after test    │
└───────────────────────────────────┬────────────────────────────────────────┘
                                    ▼
┌────────────────────────────────────────────────────────────────────────────┐
│  2. PICK CATEGORY & STARTER SUGGESTION                                     │
│     • Names           (person or place; auto-transliteration for non-Latin)│
│     • Chapter names   (evocative, numbered, action, place, minimal, classic│
│     • Epigraphs       (fictional quotes; always invented attributions)     │
│     • Frames          (letterhead, telegram, waybill, stamp)               │
│     • Writing prompts (scene, conflict, opening, dialogue, twist, world)   │
│     • Image prompts   (cover, plate, scene, map, portrait, vignette × 6    │
│                        art media with aspect ratio & accessibility alt)    │
│     • Starter Suggestions: 1-click presets filling Genre, Era & Premise    │
└───────────────────────────────────┬────────────────────────────────────────┘
                                    ▼
┌────────────────────────────────────────────────────────────────────────────┐
│  3. TUNE CONTROLS & SEED                                                   │
│     • Book language (all 45 Beuk book languages)                           │
│     • Count (1–20), Genre, Era, Premise/Focus                              │
│     • Seed (same seed + params = identical offline output on every device) │
│     • Re-roll increments the seed (chapter-1 -> chapter-2 -> ...)          │
└───────────────────────────────────┬────────────────────────────────────────┘
                                    ▼
┌────────────────────────────────────────────────────────────────────────────┐
│  4. REVIEW CANDIDATES                                                      │
│     • Candidates are ephemeral until accepted                              │
│     • Accept -> persists in book.generated                                 │
│     • Dismiss -> removes from current candidate batch                      │
└───────────────────────────────────┬────────────────────────────────────────┘
                                    ▼
┌────────────────────────────────────────────────────────────────────────────┐
│  5. INTEGRATE INTO MANUSCRIPT & EXPORT                                     │
│     • Names           -> Bind to Covenant character (records History snap; │
│                          resolved consistently in EPUB/PDF/Word/HTML/MD/TXT│
│     • Chapter names   -> Apply directly to active chapter title & subtitle │
│     • Epigraphs       -> Attach to active chapter (section.epigraph)       │
│     • Frames          -> Insert as `::: insert <Kind>` in active chapter   │
│     • Writing prompts -> Save to Notebook or insert as `::: note` cue      │
│     • Image prompts   -> Copy art brief, save to Notebook, or insert as    │
│                          `::: note` brief with alt text in active chapter  │
│     • Build Guarantee: NOTHING is ever regenerated at export/build time    │
└────────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Two Providers, One Contract

| Dimension | Offline Deterministic (Default) | Gemini (Optional, Writer's Own Key) |
|---|---|---|
| Network / Account required | No — works offline, no sign-in | Signed-in account + writer's own API key |
| Execution location | Browser (`client/workshop/workshop.js` & `studio/src/generators/deterministic.ts`) | Server route `POST /api/generate` (`src/generators/gemini.ts`) |
| Reproducibility | Exact (`mulberry32` PRNG seeded from `seed + canonicalJson(params)`) | Per-user/manuscript 24h DB cache keyed on request parameters |
| ID generation | Code-made: `${kind}-${sha256(seed + index + params).slice(0, 10)}` | Same code-made deterministic ID scheme (never trusted from model) |
| Output validation | Zod schema + HTML/script tag check + blocklist + real-public-figure filter | Structured JSON (`responseMimeType: 'application/json'`, `responseSchema`) + same validator + retry once with error appended |
| Failure behaviour | Reports validation error explicitly | Reports provider/validation `errorClass`; **never silently falls back** to offline |

---

## 3. Storage & Book Format Integration

Accepted Workshop items live inside the optional top-level `book.generated` field (`src/generators/types.ts`, `src/book/schema.ts`, `src/book/editor/model.ts`):

```json
{
  "generated": {
    "names": [{ "id": "person-...", "kind": "person", "language": "en", "display": "...", "transliteration": null, "gender": "f", "meaning": "...", "seedRef": "det:chapter-1:0" }],
    "chapters": [{ "id": "chapter-...", "style": "evocative", "language": "en", "title": "...", "subtitle": "...", "note": "...", "seedRef": "det:chapter-1:0" }],
    "epigraphs": [{ "id": "epigraph-...", "language": "en", "text": "...", "attributedTo": "..." }],
    "frames": [{ "id": "telegram-...", "kind": "telegram", "language": "en", "fields": [{ "label": "Office", "value": "..." }] }],
    "prompts": [{ "id": "scene-...", "kind": "scene", "language": "en", "title": "...", "prompt": "...", "hook": "...", "seedRef": "det:chapter-1:0" }],
    "imagePrompts": [{ "id": "image-...", "use": "cover", "medium": "woodcut", "aspectRatio": "2:3", "language": "en", "title": "...", "prompt": "...", "altText": "...", "seedRef": "det:chapter-1:0" }],
    "bindings": { "char-elena": "person-..." }
  }
}
```

- **Zero impact on books that do not use Workshop:** When no items are accepted and no bindings exist, `generated` is omitted completely so existing books serialize byte-for-byte identically.
- **CRDT & sync ready:** In Studio 2.0 (`studio/src/generators/model.ts`), `generated.*` arrays are keyed by `id` in `KEYED_PATHS` so concurrent accepts across devices merge cleanly through Yjs.
- **Export resolution (`src/book/generators/resolve.ts`):**
  - Bound character names resolve consistently in chapter titles and prose across EPUB, Print PDF, Standalone HTML, Word, Markdown, and plain text.
  - `section.epigraph` renders directly beneath the chapter heading in every export format.
  - Inserted document frames use Beuk's existing `::: insert` container in rich formats and clean labelled lines in Markdown/TXT.
  - Scene-break ornaments (`ornament`, `CONTAINER_BREAK_RE`, `ORNAMENT_RE`, `sceneBreak`) are untouched by Workshop.

---

## 4. Security, Privacy & Content Safety

1. **Writer-Owned Keys Only:** Beuk never supplies a shared Gemini key or quota. Keys are stored per user in `user_generator_keys`, encrypted at rest with AES-256-GCM via `src/aris/vault.ts` (PBKDF2 key derivation + unique salt + IV + auth tag).
2. **Never Logged, Returned, or Backed Up:** After `PUT /api/generate/key`, the plaintext key is never returned by any endpoint (only `last4` and test status). `user_generator_keys` and `generator_cache` are listed in `EXCLUDED_TABLES` (never included in backups) and `ACCOUNT_DELETED_TABLES` (wiped on account deletion).
3. **Test Before Use:** `POST /api/generate/key/test` makes one minimal probe call and returns `{ ok: true }` or `{ ok: false, errorClass }` without leaking provider response bodies. The Gemini toggle remains disabled until a saved key passes this test.
4. **Shared Post-Validation (`src/generators/validate.ts`):** Both providers pass through the same post-validator rejecting HTML/script markup (`<...>`, `javascript:`), writer-defined terms in `src/generators/blocklist.json`, and epigraph attributions matching real public figures.

---

## 5. Language Coverage

- **45 Book Generation Languages (Offline & Gemini):** Every Beuk book language (`BOOK_LANGUAGES`) ships with a curated offline JSON pool under `studio/src/generators/pools/` containing gendered/neutral given names, surnames, places, fictional epigraphs, and 4 document frame templates. Non-Latin scripts (`ar`, `bg`, `bn`, `el`, `fa`, `gu`, `he`, `hi`, `ja`, `kn`, `ko`, `ml`, `mr`, `or`, `pa`, `ru`, `sr`, `ta`, `te`, `uk`, `ur`, `zh-Hans`, `zh-Hant`) automatically include transliterations.
- **18 Workshop UI Languages (15 Core Beuk UI Languages + 3 Bonus):**
  - **Source of truth:** English (`en`)
  - **14 Core Beuk UI languages (unsigned drafts):** `es`, `fr`, `de`, `it`, `pt`, `nl`, `pl`, `ru`, `tr`, `ar`, `hi`, `mr`, `ja`, `zh-Hans`
  - **3 Bonus UI languages (unsigned drafts):** Korean (`ko`), Swedish (`sv`), Bengali (`bn`)
  - Every UI label, workflow step, and contextual tooltip is verified by automated tests for 100% key parity across all 18 languages.
