<p align="center">
  <img src="client/site/og.png" alt="Beuk — your EPUB & print studio" width="720">
</p>

<h1 align="center">Beuk</h1>
<p align="center"><strong>Your EPUB &amp; print studio, in the browser.</strong><br>
Write, typeset, and ship store-ready books — EPUB for the stores, PDF/X-1a for the printers — from one quiet studio at <a href="https://beuk.studio">beuk.studio</a>.</p>

---

Beuk
Your EPUB & print studio, in the browser.

Write, typeset, and ship store-ready books — EPUB for the stores, PDF/X-1a for the printers — from one quiet studio. This is the complete, updated help file: how every part works, with real screenshots from the live studio and a full architecture map for engineers.

Help file — updated 3 December 2026 · Checked against beuk.studio live & the GitHub README

Open →
beuk.studio
Studio →
beuk.studio/studio
Live help →
beuk.studio/help
School →
free courses & Bowmarket
Source →
github.com/viklahan/beuk
Typography Studio with themes, book typefaces, drop caps and ornamentsPrint Interior View: the paginated book at its real trim size with spreads and running headsCover maker with layered front-cover design
Accuracy note — read first. This file was rebuilt on 3 Dec 2026 from the live site and the current GitHub README, not copied from the old help copy. Two things differ from older descriptions: (1) Pricing — the site now publishes 21 days free, then $20/month (see Account & pricing for what pauses after the trial, and a live billing-status caveat). (2) Imports — the live studio accepts more than the old “Word, Markdown, text and PDF” line: Word, OpenDocument, web page, Markdown, plain text, RTF, PDF and EPUB. Where a README claim could not be verified live, it is flagged with a Verify badge instead of being stated as fact.
Filter this help file — try “EPUBCheck”, “spine”, “beta”, “trim”…
Contents
Start here
What Beuk is
Quick start — the six ports
The studio, in pictures
Using Beuk
Write & typeset
Import a manuscript
Covers, wrap & 3D
Check it — validation & EPUBCheck
Export — 11 stores & print
Beta readers
Insights, Covenant, Goals & History
Languages
Account, trial & pricing
Errors & where to get help
Reference
Architecture map
Beuk from Claude
Books printed by Beuk
Sources & verification
What Beuk is
Beuk is a browser-based book studio. You write on a plain page; Beuk typesets the real book beside you — live, on real e-reader profiles and real print trim sizes — and exports files the stores actually accept:

EPUB 3 with real validation — server-side EPUBCheck runs against your actual file (with an account), and every finding maps to a plain-language fix in Beuk's error dictionary.
Print interiors as PDF/X-1a:2001 — converted on the server through a real press profile, with facing pages, running heads, footnotes set at the page foot, and bleed done the way KDP and IngramSpark ask for it.
Store-ready? reports for Amazon KDP and IngramSpark — trim, page count, margins, spine, ink coverage, font embedding — every row pass/fail with the store's own rule cited and a one-click fix where Beuk can make it.
Word, Markdown, standalone HTML, ACX audio scripts, and Shunn-format submission manuscripts, all built from the same book.
Your words are local-first: every book saves on your device as you type, signed in or not, online or not. An account adds a synced shelf, an export archive, and beta-reader links. The studio installs as an app and keeps working without a network.

11
Store export presets — KDP, Apple Books, Kobo, Nook, Draft2Digital, Smashwords, OverDrive, Tolino, Scribd, Google Play Books, plus a generic EPUB.

24
Print trim sizes for print-on-demand, paperback or hardback — plus any custom size from 2–24 in per side.

45 / 15
45 book languages (auto-recognised) in a studio that itself speaks 15 languages, right-to-left books included.

Quick start — the six ports
The live site charts Beuk as one voyage in six ports. It is also the fastest way to learn the studio:

Embarkation — Bring your manuscript. Import a Word, Markdown, plain-text, RTF, PDF or EPUB file, or start from an empty desk. Language (one of 45) is recognised automatically.
The writing sea — Write & typeset. Studio fonts and themes, chapter tools, footnotes and images, previews on Kindle, phone and print, zen mode, and a gentle streak.
The shipyard — Design the cover. Cover maker for the front, a full print wrap with the spine calculated from page count and paper stock, and a 3D book you can turn before launch.
Customs — Check it. Structural validation and the package inspector read the exact package; with an account, the official EPUBCheck runs on Beuk's server.
Eleven ports of call — Send it everywhere. Eleven export presets, plus Markdown, HTML and DOCX, print-ready interiors, and ACX narrator scripts.
Home port — Your shelf. An account keeps the log synced to a cloud shelf, with an export archive, beta-reader links and the official EPUBCheck. The first 21 days are free.
The studio, in pictures
Real captures from the live studio (the same shots published on beuk.studio). Tap any picture to enlarge it.

The writing desk: manuscript on the left, typeset book page-turning on a Kindle Paperwhite profile on the right
The writing desk. Write in plain text with light marks on the left; the preview page-turns the typeset result on Kindle, Kobo, iPad and phone profiles — line and page breaks as the device would set them, with a measured page count per device.
Typography Studio with themes, book typefaces, drop caps and ornaments
Typography Studio — 23 studio typefaces (20 text faces + 3 display faces), 15 named book themes, drop caps, ornaments, and a one-colour book accent with contrast checked before it's accepted. Your own TTF/OTF fonts can join them and travel inside the EPUB.
Print Interior View: the paginated book at its real trim size with spreads and running heads
Print Interior View — the real paginated book at trim size: facing pages, painted spreads, footnotes at the page foot, bleed.
Cover maker with layered front-cover design
Cover maker — seven layouts (Classic Centred, Modern Stacked, Editorial, Banded, Ornate Framed, Minimal, Free), stock photo search, or your own art.
Full print wrap: front, spine and back computed from trim and page count
Print wrap — front, spine and back as one sheet at trim + 0.125 in bleed. Spine = page count × paper thickness (KDP factors: white 0.002252″, cream 0.0025″ per page). Below 0.5 in the spine carries no text. Hardcover case-laminate and dust-jacket wraps use IngramSpark's published formula.
Story Insights: chapter rhythm, cadence, dialogue share, crutch words and names on stage
Story Insights — rhythm, cadence, dialogue share, crutch words, echoes, and a heatmap of the names your book keeps returning to. Computed on your device, never guessed.
Export dialog: read the whole book first, Store-ready report, formats in groups
Export — the offer to read the whole book first, then the Store-ready? report and every format, grouped.
Goals: daily target, project target, deadline and the road so far
Goals — a daily target computed from your deadline and writing days; the road-so-far chart draws only the days the studio actually saw the book.
History: snapshots with word-by-word compare and restore
History — named snapshots, automatic snapshots before every big change, word-by-word compare, and restore of the whole book or one section.
Write & typeset
The typesetting engine
Twenty text faces (17 serve as both body and headings) — Libre Baskerville, EB Garamond, Playfair Display, Newsreader, Spectral, Cormorant Garamond, Merriweather, Lora, Crimson Pro, Alegreya, Libre Caslon Text, PT Serif, Inter, Source Sans 3, Source Serif 4, Gentium Book Plus, Literata and more — plus three display faces for headings only (Pinyon Script, Patrick Hand, Abril Fatface) and Cinzel, Montserrat and Oswald for headings. Fifteen themes set faces, size, leading, chapter opening, drop cap and scene-break ornament in one click; everything stays editable afterwards. The studio itself works in Paper (light) or Candlelight (dark).

Chapters & structure
Delete, duplicate, split and merge chapters from a chapter's menu — each with Undo and an automatic History snapshot.
Footnotes and endnotes that link both ways; in print, footnotes are set at the foot of the page they belong to.
Containers for verse, letters, text messages, transcripts, logs, redacted passages, margin notes, tables, and back matter — plus a dedicated Poem Mode.
Outline view with cards, status, tags and saved filters; box sets built from whole books with dividers and one combined contents.
Zen mode & the streak
Zen mode fills the screen with the manuscript; settings fold away and the word count waits for a hover. The streak simply notices you showed up: signed-in days are stamped by the server's own date, a new account starts with one freeze, a pause covers up to 30 days, your longest streak is kept — and there is no leaderboard and no streak emails.

Import a manuscript
Bring a book in from Word (.docx), OpenDocument, a web page, Markdown, plain text, RTF, PDF or EPUB — and see what Beuk tidies on the way in. Every import is followed by a “Here's what we changed” report with per-item undo, and Beuk takes a History snapshot before it starts.

Word import keeps italic, bold and links; a heading stays a heading at its own depth; the book's title, subtitle and author are picked up from the file.
A PDF's chapters are detected as its chapters — nothing else is promoted to a chapter by mistake.
Names never arrive with their words run together (the importer's glue-fix pass).
Back-matter starters are offered for the pages only you can fill; empty starter pages are left out of the book.
Correction to the old help copy: older Beuk Press Studio notes said imports were limited and that PDF “fails”. That described a different, older importer. The live Beuk studio imports PDF and EPUB as listed above — use this list.
Covers, wrap & 3D
Cover maker — seven layouts, stock photo search, your own art. Print wrap — back, spine and front as one sheet; the spine is arithmetic (page count × the paper's thickness per page, or your printer's published factor), and Store-ready? checks it against the store's own formula. With an account, Beuk's server renders the wrap as a PDF or JPG. The 3D book — cover, spine and page block, turned by drag or arrow keys, so you can inspect the book before it exists. Try all three live on the home page's “helm” demos and in the Bowmarket.

Check it — validation & EPUBCheck
Structural validation — thirteen plain-language checks, in the browser
Run from Export for the store preset you picked. Each check reads pass, warning or error, and every non-pass links to its code in the error dictionary:

Mimetype leads the archive, stored uncompressed · container.xml points at a package document that is there · every XML/XHTML file well-formed
Manifest and package files agree, both ways · spine reading order resolves · navigation document with contents and landmarks · NCX for older readers, targets resolving
Every internal link and anchor resolves · manifest properties match the content · every linked document is in the reading order
Every image carries alt text · required metadata present · description present (warning) · ISBN as identifier (warning when the book's UUID stands in) · cover declared as the cover · no starter-page blanks left in the text
Accessibility check
A second pass reads the same package for pictures without descriptions, skipped heading levels, unreachable sections, incomplete landmarks, textless links, undeclared language, missing title/author, and contents that disagree with the reading order. It follows EPUB Accessibility 1.1 and WCAG 2.1 AA as far as a browser check can — it is not DAISY Ace and never calls a book “certified”.

Package inspector & the official EPUBCheck
The inspector shows the file tree, each file's size and highlighted text — the package exactly as a store receives it. With an account, W3C's EPUBCheck runs on Beuk's server (from Store-ready? or from your export archive). Server jobs are time-boxed: EPUBCheck and the print renderer get 2 minutes by default; PDF/X conversion gets 30 minutes total, converted 40 pages at a time on long books. You may have 2 jobs waiting or running at once.

Store-ready? report
Before a print file goes to the printer, Store-ready? checks the book against KDP's or IngramSpark's own published rules: trim, page count, margins, picture resolution, bleed, fonts, PDF/X, and the wrap's spine, barcode area and artwork. Nothing shows as passed unless it was actually checked.

Export — 11 stores & print
Eleven EPUB presets
#	Preset	Note
01	Amazon KDP	Preset aboard
02	Apple Books	Preset aboard
03	Kobo	Preset aboard
04	Barnes & Noble Nook	Preset aboard
05	Draft2Digital	Preset aboard
06	Smashwords	Preset aboard
07	OverDrive	Libraries included
08	Tolino	Preset aboard
09	Scribd	Preset aboard
10	Google Play Books	Preset aboard
11	Everywhere else	The generic EPUB
Print interiors — 24 trim sizes
Pocket & mass-market: 4.25×7, 5×7, 5×8, 5.06×7.81 in. Trade paperback: 5.25×8, 5.5×8.5, 5.83×8.27 (A5), 6×9, 6.14×9.21 (Royal), 6.69×9.61 in. Large & illustrated: 7×10, 7.44×9.69, 7.5×9.25, 7×9, 6.63×10.25, 8×10, 8.27×11.69 (A4), 8.5×11 in. Square & landscape: 8×8, 8.25×8.25, 8.5×8.5, 8.25×6, 10×8, 11×8.5 in. Or type your own size in in/mm/cm. With an account, the server builds the print-ready PDF and converts the interior to PDF/X-1a.

Also in the hold
Markdown (.md) — manuscript as plain text with front matter (title, subtitle, author, publisher, ISBN, language, year, rights, description); download or copy.
Standalone HTML — the whole typeset book as one page, styles and uploaded fonts inside it.
Word (.docx) — Word's own Title/Subtitle/Heading styles in the book's fonts, with styles for quotes, verse, letters, messages and transcripts; endnotes gathered at the end.
Submission manuscript — Shunn standard format: 12 pt Times New Roman, double-spaced, one-inch margins, title page with contact details and word count, each chapter on a new page.
ACX narrator scripts — one zip (Word, text, or both): 00 Opening Credits, one numbered file per chapter, Closing Credits; pictures become their descriptions, scene breaks become pauses, footnotes become narrator notes; a pronunciation guide Beuk drafts from names, accented and italic words; lengths estimated at ACX's 9,300 words/hour with a warning over 120 minutes per file.
The Word file, submission manuscript and print PDF can each be downloaded locked with a password.
Beta readers, built in
The beta reader's page: clean reading view with a comment being written on a selected passage
The reader's page — a clean reading view; select a passage and comment on exactly that passage (up to 2,000 characters), or comment on the chapter. No account needed, and readers never see your email address.
The studio's Reader comments window: comments grouped by chapter, each jumping to its quoted passage
Reader comments, back at your desk — grouped by section, each with a jump straight to the passage it quotes.
Share a frozen, read-only copy by link — your later edits stay with you until you republish.
Choose when a link expires and whether comments are on. Named links: up to 50 readers per copy, each with their own link, closable one by one; a named reader sees only their own comments.
Revoke a link and readers see that the copy is closed. Links you already made keep working for readers even if your plan pauses (see pricing).
Insights, Covenant, Goals & History
Story Insights On your device
Words, chapters, reading time at 238 wpm, pages on your reading device, average sentence length and dialogue share; chapter rhythm, cadence and dialogue/narration chapter by chapter; an approximate Flesch reading-ease score for English books; “words to look at” (filter and hedge words, and where they gather); and Names on stage — each name the book keeps returning to, section by section. Offered as things to look at, never as grades.

Covenant
The people, places and things of your book — and your series — kept with the book and found in the text on your device. AI-free.

Goals & History
Goals: a daily target, a project target, a deadline and your writing days; with a target and a deadline the daily target can be worked out for you. History: a named snapshot whenever you like, plus automatic ones before an import, a restore, opening a backup, loading the sample story, removing a picture, and deleting, duplicating, splitting or merging a chapter — and whenever the shelf and this device disagree. Restore the whole book or one section; a whole-book restore snapshots first. Deleting a chapter or picture always comes with Undo.

Saving & conflicts
About a second after you pause, the whole book — text, settings, cover, pictures, uploaded fonts and History — is saved in this browser. The save mark in the header says whether the browser promised to keep it. Signed in, the book also saves to your shelf; when both changed, nothing is overwritten until you choose: Keep mine · Use the shelf copy · Keep both. A backup file can be exported, and locked with a password.

Notebook & research
A notebook kept with the book, research files, and web pages or Word documents gathered as research — all stored with the project, not scattered across your downloads.

Languages
Your manuscript's language is recognised automatically at import — 44 of the 45 from the text itself (a .docx can also declare its language; English (UK) is chosen by hand, and a hand-picked language is never overridden). One table per language drives the EPUB's language tags, right-to-left pages, hyphenation in the preview, the smart quotes Auto-Format sets, and how the book is counted (Thai, Japanese and Chinese are counted in characters).

Families: Latin (19) · Greek (1) · Cyrillic (4) · Hebrew (1, RTL) · Arabic script — Arabic, Persian, Urdu (RTL; Amiri, Noto Nastaliq Urdu) · Devanagari — Hindi, Marathi, Nepali (Noto Serif Devanagari) · Bengali–Assamese (Noto Serif Bengali) · Gurmukhi, Gujarati, Odia, Tamil, Telugu, Kannada, Malayalam (each with its Noto Serif face embedded in the EPUB) · Thai · Japanese · Chinese Simplified & Traditional · Korean.

The studio itself speaks 15 languages: English, Spanish, French, German, Italian, Portuguese, Dutch, Polish, Russian, Turkish, Arabic (RTL), Hindi, Marathi, Japanese and Chinese (Simplified). Hindi and Marathi are complete drafts still being read by native speakers; in other languages some recently added words are also still in review — the site says so openly.

Account, trial & pricing
An account is needed from the start. It gives you 21 days of everything — the shelf, beta-reader links, the official EPUBCheck and the store-ready files. After that it is $20 a month, one price for everything, paid through Stripe. Choose the plan during the trial with at least 49 hours left and the first charge waits until the trial ends. The 21 days start when the account is made; Beuk's server keeps the clock; one reminder email comes before they end.

After day 21 without a plan, these pause
Adding new books to your shelf
New beta-reader links
Server EPUBCheck checks
Saving new files to your export archive
Store-ready EPUB files
Print-ready PDFs
Cover wraps
New authorship stamps
Turning on two-step sign-in
These never pause
Writing, typesetting and preview
The backup file, Word (.docx) and Markdown
Books already on your shelf, which keep saving
Downloads from your export archive
Beta-reader links you already made
Download all my data, and your authorship record
Signing in — and two-step sign-in once it's on
Live billing status, checked 3 Dec 2026: beuk.studio's own billing endpoint currently reports live: false · configured: false · checkout: false · priceLabel: null (trial 21 days, grace 7 days). In plain terms: the $20/month price is published on the site, but checkout is not switched on yet — you cannot be charged today. This help file will be updated when that status flips to live.
Accounts, in brief
Sign-in uses an http-only session cookie; passwords are hashed with argon2id. Password reset and account email are built in, two-step sign-in is available, and “Download all my data” is always available. The server health reading on the live Help page showed app and database up, with the job queue idle, at the time this file was checked.

Errors & where to get help
Every failure Beuk knows about has a BEUK- code, mapped to the EPUBCheck code, studio or server message, HTTP status or store rule you might actually see. Paste the exact message a store or the studio gave you into the search on beuk.studio/help — every code in it is looked up for you. The live Help page also carries task guides (Write · Ship · Keep), the full error dictionary, and a live “Lighthouse” server reading.

Code family	Means	First fix
BEUK-P1xx	Package problems — e.g. P101 the mimetype entry is wrong (PKG-006/007), P102 the package file can't be found, P103 manifest properties don't match	Re-export from Beuk; never re-zip an EPUB with an ordinary zip tool
BEUK-X201	A chapter isn't well-formed XML (RSC-005/016)	Fix the first error first — later lines are usually echoes of the same tag; re-import hand-edited chapters so the sanitizer can clean them
BEUK-R3xx	References — R301 a referenced file isn't in the package, R302 manifest and files disagree, R303 the reading order (spine) is broken, R304 an internal link goes nowhere, R305 a linked document is outside the reading order	Open the Package Inspector and compare what chapters reference with what the package holds; insert images through the image library
BEUK-A601 / M5xx	Accessibility & metadata — image with no alt text, missing required metadata, no ISBN (warning), no description (warning), cover missing or not declared, a template blank left in the book	Fill in Project Settings; declare the cover; find the [[blank]] the message names
BEUK-S5xx	Store rules, not EPUB errors — e.g. S501 KDP cover too small (ideal 2,560×1,600 px, minimum 500 px longest side), S502 Apple Books large image (5.6M-pixel interior limit)	Follow the store rule cited in the entry
BEUK-J7xx	Server jobs — J701 a check ran out of time, J702 too many jobs waiting (limit: 2 per user; HTTP 429/503)	Wait for a running job to finish, then retry
Guides on the live Help page: Import a manuscript · Typeset a chapter · Add a cover · Footnotes, endnotes & images · Delete, split & merge chapters · Story Insights & Goals · Export for a store (presets) · Build a box set · Print interiors & trim sizes · Check your book (the validator) · The EPUB error decoder · Exports & your archive · Your writing streak · Saving, devices & conflicts · Beta-reader share links.

Architecture map
How Beuk is actually built, from the repository's own engineering reference (docs/ENGINEERING.md on GitHub) and the live deployment. The guiding split: everything that can happen on your device, does — the server exists for accounts, sync, and the heavy certified jobs.

The Studio — in your browser
Local-first. Books save in the browser ~1s after you pause. Writing, typesetting, device previews, structural validation (thirteen plain-language checks), accessibility check, package inspector, Story Insights, Covenant, Goals, History, ACX scripts, submission manuscripts, Markdown / HTML / DOCX export — all client-side, offline-complete, installable as an app. Book model v3: one spine + one document per chapter, merge-safe for two writers (Yjs / ProseMirror carets).
The Reader — beta links
Frozen, read-only copies served by link. Readers comment on a selected passage with no account; comments return to the studio anchored to the quoted passage.
↓
HTTPS · http-only session cookie (beuk_session, token stored server-side as SHA-256 hash) · JSON API
Caddy
Reverse proxy + automatic HTTPS (Let's Encrypt in production, internal CA in dev). Serves the static web client, sets the security headers, handles the www redirect.
↓
App server
Node 24 + TypeScript · Express · pg · argon2id password hashing · Zod. Milestones M1–M5: accounts + cloud manuscripts + server-verified streak (M1) · export archive + billing hooks (M2) · Housekeeping admin (M3) · Warmth surfaces (M4) · EPUBCheck + PDF/X jobs (M5). Plain-SQL migrations in migrations/, applied on boot.
PostgreSQL 16
Accounts, sessions, cloud shelf (manuscripts), export archive metadata, streak ledger, beta-reader links & comments, billing state. Scheduled + off-site backups run from Housekeeping.
↓
Queued server jobs — max 2 waiting/running per user · EPUBCheck & renderer 2 min default · PDF/X 30 min total
EPUBCheck job
W3C EPUBCheck runs server-side against the exact exported file; findings map to BEUK- codes and plain-language fixes.
Print pipeline
Sandboxed print-HTML → PDF renderer (facing pages, painted spreads, running heads, footnotes at page foot, bleed), then Ghostscript converts to PDF/X-1a:2001 — 40 pages at a time on long books, transparency flattened.
Wrap painter
Server paints the full print wrap (front / spine / back, store-formula spine) as PDF or JPG.
↓
Stripe
One plan: 21-day trial → $20/month. Access states: open · trial · subscribed · grace (7 days) · paused.
Currently: checkout not yet configured live
(see pricing note).
Deployment
Docker Compose stack (app + db + caddy) shaped for self-hosting on Hetzner Cloud. start-local.ps1 brings the whole stack up locally on port 8090 — never start part of it, or the studio opens while the API answers 502.
Key API surface (all JSON)
Endpoint	What it does
POST /api/auth/register · /login · /logout	Account + session. Register: password ≥ 8 chars, 409 on existing email. Login: same message and same argon2 work for wrong password or unknown email. Both rate-limited per IP (429 + Retry-After).
GET /api/auth/me	{user, access} — access is {state, daysLeft, locked}: the trial/subscription state and exactly which features are paused.
GET /api/health	{"ok":true,"db":"up"} — answers 200 only when its database query succeeds. Verified live for this file.
GET /api/billing/status	Public billing state — the endpoint quoted in the pricing note above.
Shelf, archive & jobs APIs	Cloud manuscript sync with conflict choice (keep mine / shelf copy / both), the per-user export archive, and the M5 job queue for EPUBCheck, store-ready EPUB, wrap painting and PDF/X.
What deliberately stays client-only
ACX scripts, submission manuscripts, dictation language, the Zen day cycle and ambient sound, Goals/History presentation, Story Insights and Covenant are all computed in the studio on your device — the engineering reference marks each “client-only”, which is why Insights can honestly say computed on your device, never guessed. A simulation harness (tools/sim) exercises many writers, series and readers against the model to find gaps before users do, and the test suite runs in CI on GitHub.

Full reference: docs/ENGINEERING.md in the repo — stack, API, jobs pipeline, renderer sandbox, billing plumbing, backup/restore evidence, and the simulation harness.

Beuk from Claude Not shipped
No Claude plugin was found on the live site or in docs/ENGINEERING.md when this file was checked. The only record of one is a draft spec dated 5 November 2026, and no build was commissioned from it. Install commands must not be published until the plugin actually ships.

Books printed by Beuk, open on the table
Real page pairs from books typeset in the studio and printed by Beuk's own renderer — no mockups. The spreads themselves are shown on Beuk's own Ramp page rather than reproduced here: turn through whole books in the full-screen reader at beuk.studio/ramp, and walk around the 3D editions in the Bowmarket.

The complete sample novella on the live site, The Lantern Coast by April Carooke (25,933 words, typeset in Beuk), is offered there in the forms it actually ships in — EPUB on readers, the wrapped paperback, and the turning 3D book.

Sources & verification
Live site — beuk.studio home page (the six ports, manifest, trim tables, language tables, typeface and theme lists, ACX and streak details) and beuk.studio/help (guides list, error dictionary, Lighthouse server reading), both read 3–4 Dec 2026.
Live endpoints — /api/health returned {"ok":true,"db":"up"}; /api/billing/status returned the not-yet-live billing state quoted above.
GitHub — github.com/viklahan/beuk README (current commit beab60a, 1,878 commits) and docs/ENGINEERING.md (stack, API table, jobs pipeline, renderer sandbox, billing, backups, simulation harness). The studio screenshots in this file are the site's own published images, copied from beuk.studio.
Not verified: the Claude plugin (no trace on the live site or in docs/ENGINEERING.md; only a draft spec from 5 Nov 2026 exists — see its section); exact store-side wording for KDP/Apple rejections (the error dictionary itself notes where no source wording could be taken).
More from Beuk: School — free courses, the weekly broadsheet and the Bowmarket bookshop · Ramp — whole books in a full-screen reader.
Beuk is a product of its maker, not an open-source project; the source is published for transparency, not for reuse. © Beuk. All rights reserved. · This help file is a snapshot checked on 3 December 2026 — the live Help page at beuk.studio/help is always the freshest copy.
