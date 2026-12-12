# Localizing the 13 static pages — a proposal

Status: **proposal, not built.** Written 2026-12-03 on `feat/l10n-extract`, beside the extraction of the server pages' strings (`src/i18n/site/`, `src/i18n/server.ts`). Nothing here is implemented; the numbers are measured on this branch.

## What the 13 pages are, and how they are served today

| Page | Size | Served by | Indexed |
|---|---|---|---|
| `client/site/index.html` (landing, `/`) | 146 KB | Caddy, static (`@landing path /` → `rewrite * /site/index.html`) | yes (sitemap) |
| `client/site/features.html` (`/features`) | 27 KB | Caddy, static (`handle /features { rewrite … file_server }`) | yes |
| `client/site/ramp.html` (`/ramp`) | 55 KB | Caddy, static | yes |
| `client/site/compare/index.html` + 6 comparisons (`/compare`, `/compare/<slug>`) | 9–16 KB each | Caddy, static, one `handle` block each | yes |
| `client/reset/index.html` (`/reset?token=…`) | 6 KB | the app (`readClientPage`, Caddy proxies `/reset*`) | no (a token page) |
| `client/support/index.html` (`/support`) | 14 KB | the app, slots filled (`fillSlots`), only with `KOFI_URL` | in the sitemap when Ko-fi is on |
| `client/thanks/index.html` (`/thanks`) | 3 KB | the app, slots filled | no |
| `src/agora/landing.ts` (`/agora/invite/:token`) | ~6 KB | the app (`createAgoraPageRouter`, behind `AGORA_ENABLED`) | no (private single-use token invite; English-only in Part 1 until Agora opens beyond the allowlist) |

Facts that shape any plan:

- `tests/site-pages.test.ts` pins the Caddy blocks character for character, each page's canonical URL (`https://beuk.studio/features`), its link-preview tags, exact top-bar markup (`<a class="nl" href="/features">Features</a>`), V's price wording, the comparisons' sources and dates, and that every count on Beuk's side equals the studio's own (`15 themes`, `45 book languages`, …). `tests/site.test.ts`, `tests/branding.test.ts` and `tests/page-looks.test.ts` read the same files.
- Text also lives inside inline scripts: the landing page's tour, Ramp's ten books (each spread's caption and alt text in a JavaScript object), the reset page's messages.
- The server pages already have what these pages would need: strings in the studio's file shape, `t()` with the studio's rules, and `pickLang` (`?lang=`, the `beuk.uiLang.v1` cookie the studio now writes, `Accept-Language`, English).

## The constraint that decides the URL design: search

The marketing pages exist to be found. Google's documentation says, of pages that change their content by the visitor's language ("locale-adaptive"), that Google "might not crawl, index, or rank all your content for different locales", and that its crawler "sends HTTP requests without setting `Accept-Language`". It recommends "using separate locale URL configurations and annotating them with rel="alternate" hreflang annotations" ([locale-adaptive pages](https://developers.google.com/search/docs/specialty/international/locale-adaptive-pages); [localized versions](https://developers.google.com/search/docs/specialty/international/localized-versions), read 2026-12-03). The same page adds: "Each language version must list itself as well as all other language versions", by HTML link elements, HTTP headers or the sitemap, and `x-default` is the version "used when no other language/region matches".

So:

- **The 10 site pages get one URL per language**: English stays where it is (`/features`), other languages at `/<lang>/features`, `/<lang>/compare/vellum`, and `/<lang>/` for the landing page. Each version's canonical is itself. Every version lists all versions with `hreflang`, plus `x-default` → English.
- **The 3 app-served pages** (`/reset`, `/thanks`, `/support`) are not search pages: they can do what the server pages now do, one URL, the language chosen by `pickLang`.

## Three ways to produce the localized site pages

**A. Generated static copies.** A build step writes `client/site/<lang>/…html` from one template and the strings; Caddy serves them as files. Keeps Caddy as the only server of the site. Costs: 10 pages × 25 languages ≈ 250 generated files (the 10 English pages weigh 315 KB, so ≈ 8 MB for 25 languages) in git or built in the image; every string change regenerates many files; merge noise in generated HTML, the very pain step 1 of the engine plan removed from `client/index.html`.

**B. Move the pages to server rendering**, as the legal pages and the School already are. One code path for every page. Costs: the 146 KB landing page and its scenes rewritten as a TypeScript template; every test that reads `client/site/*.html` re-plumbed through the app; the biggest diff and the biggest look risk.

**C. One template, English generated, other languages rendered by the app.** Each page's source becomes a template (`src/site/templates/<page>.html`, `{{key}}` slots for text, `{{js:key}}` for a line inside a script, `{{attr:key}}` for an attribute) plus its strings in `src/i18n/site/marketing-<page>.json` (the same shape as now). A generator (`npm run site`, modelled on `npm run strings`) writes the **English** `client/site/*.html` from them, and must reproduce today's files byte for byte before anything else changes (a stale-check test, as `tests/strings-roundtrip.test.ts` does for the studio). Caddy keeps serving English exactly as today, and every existing test keeps reading the same files. The app answers `/<lang>/…` by rendering the same template with that language's strings (held in memory per page and language, rebuilt when a file changes).

## Recommendation: C

It keeps everything that works today working unchanged (English files, Caddy blocks, the pinned tests, the look), reuses the server's `t()` and string files, adds no generated files for the other languages, and gives search the separate URLs it needs. B is cleaner in the end but costs the most for the same result; A is fine for two languages and heavy at 25.

### Caddy, under C

- English: no change.
- One matcher before the static catch-all, sent to the app, e.g. `@langSite path_regexp ^/(es|fr|de|…)(/|/(features|ramp|compare(/[a-z-]+)?))?$` → `reverse_proxy app:3000`. The list of languages is the strings' own list; a test reads both (as `tests/site-pages.test.ts` reads the Caddy blocks today), so a language cannot be added to one and not the other.
- A trailing-slash rule like today's (`redir /fr/features/ /fr/features 308`), in the matcher's form.
- The security headers and the CSP already apply site-wide; the pages' inline scripts are allowed today (`'unsafe-inline'`), unchanged.
- 1.0's worker (`client/assets/sw.js`) lists the paths it leaves to the network (`/features`, `/compare`, …: `tests/site-pages.test.ts`); the `/<lang>/` paths join that list.

### hreflang and the sitemap

- The app-rendered pages carry their `<link rel="alternate" hreflang="…">` set in the HTML.
- The English static files would need the same set rewritten whenever a language is added. Simpler: put the alternates for every site page in `sitemap.xml` (`xhtml:link`), which the app already generates (`src/routes/site.ts`) — one of the three ways Google accepts — and keep the English files untouched.
- `x-default` → the English URL.

### The language switcher

A quiet link row in the footer (the site's look), on every version: plain links to the same page in each language, so it works without script. An app-rendered `/<lang>/…` page also sets the `beuk.uiLang.v1` cookie (as `?lang=` does on the server pages), so Help, the account page and the School then follow the reader's choice. No automatic redirect from `/` by language: a reader who opens the English page stays on it, and search sees one stable URL per language.

## The comparison pages: the claims must stay identical

Each comparison states sourced facts about another product, with a "checked <date>" line and a source list of the vendor's own pages; Beuk's side quotes the studio's real counts and V's price wording. A translation must not change a fact. Concretely:

- **Facts are data, not prose.** Numbers, prices, dates, product names, URLs and the source marks (`[1]`) are placeholders the translator cannot edit (`{count}`, `{price}`, `{checked}`), filled from one place for every language. Only the sentence around them is translated.
- **The checks run on every language.** The sources list, every fact mark pointing into it, the "checked" date, the vendor URLs and Beuk's counts (`tests/site-pages.test.ts`) are checked on each language's page, not only on English. The English-wording checks (the price sentence, "Where … is stronger", "What Beuk doesn't do", the false-claims list) read each language's translation of the same key instead of a hand-written regex per language.
- **One check date for all.** The sources are English pages; the "checked" date is the date the facts were checked, and re-checking a fact moves it for every language at once. A translation never re-dates a fact.
- **V signs the wording that carries a decision.** The price line is V's decided wording; its translations are unsigned drafts until V signs them, as the ARC strings were (`docs/strings-pending-signoff.md`).
- Not checked by this proposal: whether a comparative claim needs different wording, or may be made at all, in another country's market. That is a question for V before a comparison page ships in another language.

## The three app-served pages

`/reset`, `/thanks` and `/support` are files the app already reads and fills (`readClientPage`, `fillSlots`). Their words go to `src/i18n/site/static-<page>.json`, the app fills them with `t(lang, …)` in the language `pickLang` chooses (no new URLs), and the reset page's script takes its messages from data attributes, as the reading copy's does. The slots `fillSlots` fills (`kofiJarHtml`, the Caife link) already take a language.

## Effort (an estimate, not a promise)

| Step | Days |
|---|---|
| Templates + generator for the 10 site pages, English regenerated byte for byte (the landing page and Ramp's scripts are most of it) | 2–3 |
| The app's `/<lang>/…` route, its cache, the Caddy matcher, the worker's list, sitemap hreflang, the footer switcher | 1–1.5 |
| The site tests run per language; the comparisons' fact placeholders | 1 |
| `/reset`, `/thanks`, `/support` on the server pages' path | 1 |
| **Total, before any translation** | **5–6.5** |

A sensible first slice: `/features` alone, in one language, end to end (template, English byte-identical, `/<lang>/features`, hreflang in the sitemap), before the other nine pages follow.
