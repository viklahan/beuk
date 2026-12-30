# Beuk 
The server side of Beuk (the browser-based EPUB typesetting studio),
built milestone by milestone per `../goals/beuk-saas-launch/files/phase-two-saas-plan.md`.

**Milestones M1–M5 (this code): accounts + cloud manuscripts +
server-verified streak (M1); per-user export archive + billing hooks (M2);
the Housekeeping admin surface (M3); the Warmth Phase 0 surfaces (M4);
server EPUBCheck + PDF/X jobs (M5)**,
on a Docker Compose stack shaped for self-hosting on Hetzner Cloud.

## Stack

- **app** — Node 24 + TypeScript, Express, `pg`, argon2id password hashing.
- **db** — Postgres 16.
- **caddy** — reverse proxy; automatic HTTPS (Let's Encrypt for `beuk.studio`,
  internal CA for `localhost` in dev). Also serves the static web client.
- Migrations are plain SQL files in `migrations/`, applied automatically on
  app boot (tracked in `schema_migrations`, safe to re-run).

## Run it locally

**Windows one-liner:** `.\start-local.ps1` stops stray Beuk dev servers
from any copy of the project, frees port 8090, builds and starts the
stack (with the tools overlay when `tools-bin/epubcheck.jar` exists),
and waits for `/api/health` → http://localhost:8090. It listens on
every address the machine has, whatever the network (plain http; it
prints each `http://<ip>:<port>`), so a tablet or another PC can open the
studio. If 8090 is already taken by something else it leaves that
running and takes the next free port (8091, 8092, …). `-LocalOnly` keeps
it to this machine, `-Port` picks where the search starts, `-Down` stops
it, `-NoBuild` restarts without rebuilding.

**Start the whole stack, never part of it.** The app runs its
migrations at boot and exits when its database is not up; Docker then
restarts it in a loop while Caddy keeps serving the studio, so the
studio opens but `/help`, `/school`, `/roadmap`, `/changelog` and the
API answer 502 (seen 2026-10-31, after only `app` and `caddy` were
started). Use `start-local.ps1` or `docker compose up -d` (all
services). With `COMPOSE_FILE` naming the tools overlay, `app` is built
`FROM beuk-app:latest`: rebuild that first (`docker build -t
beuk-app:latest .`, then `docker compose build app`) or the overlay
keeps the old server. The self-check **`infra.app.answers`** (async,
client-only) runs in the studio, which still opens when the app is
down, and fetches `/api/health` and the nine pages the app renders: a
502/504 is named as the app not answering, a 503 from `/api/health` as
its database down. Proven against a real outage
(`beuk-spikes/research-cap/mutate-app.py`: database stopped, then the
app restarted without it): 5 of 6 mutants caught; the sixth, ignoring
the health reply's `db` field, cannot change the verdict because the
route answers 200 only when its database query succeeds.

**https on the network, for phones and tablets (BEUK:lanhttps).** Plain
http on an IP loads the studio, but the browser withholds the service
worker (offline mode, app install) and `crypto.subtle`: both need https
or localhost. So start-local also serves every IPv4 address on
**https, port 8443 up** (`-HttpsPort` moves the search), with
certificates from Caddy's own local CA. Once per device:

1. Open `http://<laptop-ip>:8090/beuk-local-ca.crt` and download it
   (start-local prints the exact link). It is the CA's public root
   only; the key stays in the `caddy_data` volume.
2. Install it as a CA certificate. On Android: Settings → Security →
   Encryption & credentials → Install a certificate → CA certificate
   (names vary by maker).
3. Use `https://<laptop-ip>:8443/studio`.

How it is wired: the extra sites travel in `LAN_SITES` (not `DOMAIN`,
which the www redirect uses as one word), `DEFAULT_SNI` names the
laptop's default-route address because a browser opening an IP sends no
SNI, and `/beuk-local-ca.crt` exists only when start-local sets
`BEUK_LOCAL_CA=1` (production falls through to the studio). Checked
live 2026-10-31: in Chromium trusting only that CA,
`https://192.168.50.198:8443/studio` is a secure context, the service
worker registers and controls the page after a reload, and without the
CA it is `ERR_CERT_AUTHORITY_INVALID`; `tests/lan-https.test.ts` holds
the wiring (8 mutants, all caught). If the laptop's address changes,
run start-local again (the CA, and so the phone's trust, stays unless
the `caddy_data` volume is deleted). A phone that times out on Wi-Fi
while a cabled device connects is the router's AP / client isolation,
not Beuk: turn it off or cable the laptop.

Or by hand:

```bash
cp .env.example .env        # placeholder values are fine for local dev
docker compose up -d --build
```

Then:

- Site (placeholder client): https://localhost — your browser will warn about
  Caddy's internal CA in dev; that's expected for `DOMAIN=localhost`.
- API health: https://localhost/api/health → `{"ok":true,"db":"up"}`

No Docker handy? The API alone can run against any Postgres:

```bash
npm install
DATABASE_URL=postgres://beuk:secret@localhost:5432/beuk npm run dev   # tsx watch
npm run migrate   # optional: apply migrations without booting the server
```

## API (M1–M5)

All JSON. Auth is an http-only session cookie (`beuk_session`); the token is
stored server-side as a SHA-256 hash.

| Endpoint | What |
|---|---|
| `POST /api/auth/register` | `{email, password}` (password ≥ 8 chars) → creates the account, starts a session; 409 for an existing email (also when two sign-ups race); 429 + `Retry-After` past the per-IP rate limit |
| `POST /api/auth/login` | → new session cookie; 401 for wrong password or unknown email (same message, same argon2 work); 429 + `Retry-After` past the per-IP rate limit |
| `POST /api/auth/logout` | destroys the session, clears the cookie |
| `GET /api/auth/me` | `{user, access}` or 401. `access` is `{state, daysLeft, locked}`: `state` is `open` (billing off), `trial`, `subscribed`, `grace` or `paused`; `daysLeft` is the free-trial days left while `trial`, else 0; `locked` lists every pausable feature while `paused`, else `[]`. If the lookup fails the answer is still `{user}` with no `access` key (logged) |
| `POST /api/auth/forgot` | `{email}` → **always the same 200** `{ok, message, emailDelivery}` for any well-formed address, account or not (no enumeration); per-IP 429, silent per-address limit (see Account basics) |
| `POST /api/auth/reset` | `{token, password}` → consumes a single-use, 60-minute token; new argon2id hash; **every session of that user is revoked**; 400 for an invalid/used/expired token |
| `POST /api/auth/password` | signed in; `{currentPassword, newPassword}` → 403 for a wrong current password; on success the user's **other** sessions are revoked (this one stays) |
| `POST /api/auth/sessions/revoke-all` | signed in; "sign out everywhere" — revokes every session including this one → `{ok, revoked}` |
| `GET /reset?token=…` | the "choose a new password" page the reset email links to (served by the app; `no-store`, `no-referrer`) |
| `GET /api/manuscripts` | caller's manuscripts (metadata only, incl. `revision`) |
| `POST /api/manuscripts` | `{doc, title?}` — `doc` is the whole book JSON (metadata + settings + front/body/back-matter sections); title lifts from `doc.title` if not given |
| `GET /api/manuscripts/:id` | full manuscript incl. `doc` and `revision`; `ETag: "<revision>"` |
| `PUT /api/manuscripts/:id` | `{doc?, title?}` + the base revision as `If-Match: "<revision>"` (or `body.revision`). Stale base → **409** `{error, manuscript}` (the current shelf copy, `doc` included); no base → **428** with the same copy; malformed → 400. Success bumps `revision` (see Optimistic concurrency) |
| `DELETE /api/manuscripts/:id` | |
| `GET /api/streak` | current streak state — incl. `freezesAvailable`, `pauseDays` (planned days off, today onward) and `pausedToday` |
| `POST /api/streak/heartbeat` | the client pings on activity; **the server stamps its own date** (in `APP_TIMEZONE`) and computes the streak |
| `POST /api/streak/pause` | `{start: "YYYY-MM-DD", days: 1..30}` — pre-covers planned days off |
| `GET /api/exports` | caller's export archive (metadata only, newest first) |
| `POST /api/exports?manuscriptId=…&format=…&filename=…&preset=…` | raw body = the export bytes (`application/octet-stream`); `format` ∈ `epub, markdown, html, print-html, docx`; `preset` optional. 413 over the upload cap (50 MiB default) |
| `GET /api/exports/:id/download` | streams the bytes back with the format's content type and the stored filename |
| `DELETE /api/exports/:id` | removes metadata + stored bytes |
| `POST /api/jobs/epubcheck` | `{exportId}` — queue an EPUBCheck job over one of the caller's own `epub` exports → `201 {job}` (see Jobs) |
| `POST /api/jobs/pdfx` | `{exportId}` — queue a PDF/X conversion job over one of the caller's own `print-html` exports → `201 {job}` |
| `GET /api/jobs` · `GET /api/jobs/:id` | the caller's jobs with status + parsed results; another user's job is a 404 |
| `POST /api/billing/checkout` | `{priceId?}` (allow-listed prices only) — starts a subscription checkout → `{url}`; **501 `billing not configured`** until Stripe keys + price are set; **409** while the caller already has a subscription that has not ended |
| `GET /api/billing/status` | public: `{live, configured, mode, checkout, graceDays}`; signed in, also `account: {status, granted, entitlements, label, renewsAt, cancelAtPeriodEnd, graceEndsAt}` (see Billing) |
| `GET /api/stock/search?q=…&per_page=…` | signed-in only; Pexels stock-photo search for cover-maker backgrounds → `{photos}` (id, dimensions, photographer + page links, `src` sizes); **501 `stock photos not configured`** until `PEXELS_API_KEY` is set (see Stock photos) |
| `POST /api/billing/webhook` | Stripe webhook; signature-verified, deduplicated by event id, mode-checked; the ONLY way billing state changes (see Billing) |
| `/api/housekeeping/*` | the admin surface — **404 to everyone who is not a signed-in admin** (see Housekeeping) |
| `GET /api/health` | `{ok, db}` liveness |
| `GET /api/status` | public, scrubbed health summary: app, version, build stamp, db up/down, latest Self-checks outcome (see Warmth) |
| `GET /api/config/public` | public config for pages/clients: support contact (`email`, `name`, `replyPromise` — each `null` until set in `.env`) + Ko-fi jar URL (or `null`) + `aris: true` only while `ARIS_ENABLED` is on (absent otherwise; the landing page shows its BYOK links from it) + `blog: false` only while the blog is private (absent otherwise; the landing page's and /features' footers drop their blog link from it) |
| `GET /api/door` | Caddy's question before it serves a static page (the Caddyfile's `(door)` snippet): `204` with `X-Beuk-Door: open`, or the invitation page. See [The invite-only door](#the-invite-only-door) |
| `POST /api/access/switches` · `/add` · `/remove` | the owner's page at `/account/access` (admin only; anyone else gets 404) |
| `GET /help/` · `/help/<slug>` · `/help/errors` · `/help/errors/<code>` | public, server-rendered Help pages from `content/help/` (see Help & Support); `/help/<old>.html` and `/help/index.html` answer **301** to the new URLs |
| `GET /help/search?q=` · `POST /help/search` | public, the no-JavaScript search results page (the form posts, so a long pasted message fits) |
| `GET /api/help/search?q=` · `POST /api/help/search {q}` | public help search → `{q, codes, errors, guides, sections, total, trigram, logId}`; exact codes first, then full text, then trigram; **429** + `Retry-After` past the per-IP limit (30 burst, one more every 2 s); 400 without `q` |
| `POST /api/help/search/click` | `{logId, ref}` → 204: records which result a search led to (no user id, no IP) |
| `POST /api/founders/apply` | public Founders' Shelf application `{name, email, about}`; validated, per-IP throttled (429 + `Retry-After`) |
| `/api/shares/*` | signed-in: beta-reader share links — create from a shelf manuscript (token returned **once**), list, republish, revoke, expiry, comments, resolve (see Beta-reader share links) |
| `GET /read/:token` · `/read/:token/comments` | public (no account): the read-only reader page and its comment API; **410** once revoked or expired |

**BEUK- codes in error bodies (H1, additive):** the 409 of `PUT
/api/manuscripts/:id` carries `code: "BEUK-C801"`, the 410s of
`/read/:token/comments` carry `code: "BEUK-H410"` (the 410 reader page
links `/help/errors/BEUK-H410`), and the 429/503 of `POST /api/jobs/*`
carry `code: "BEUK-J702"`. Every existing field is unchanged.

Any `:id` (and `manuscriptId` / `exportId` in a query or body) that is
not a UUID answers **404** — it can never name a row — instead of
reaching Postgres and coming back as a 500.

**Owner isolation:** every manuscript query is scoped by the session's
`user_id`; another user's manuscript returns 404, never 403, so existence
isn't leaked. The export archive follows the identical rule: list,
download and delete are owner-scoped, and an export can only be attached
to a manuscript the caller owns (someone else's manuscript id → 404).

**Optimistic concurrency (migration 009):** every manuscript carries a
`revision` (starts at 1, +1 on every successful PUT), returned as a
field and as a strong `ETag`. A PUT must name the revision it was based
on; the check and the write are a single `UPDATE … WHERE revision = $n`,
so two devices racing can never both land. A stale base gets 409 with the
current shelf copy, which the studio routes into its conflict notice
(Keep mine / Use the shelf copy / Keep both) — never a silent overwrite.
`If-Match: *` (RFC 9110) skips the check; the studio never sends it.
The studio sends one shelf save at a time per tab: a save that comes due
while an upload is still in flight waits and runs once afterwards, on the
revision that upload returned — so a slow uplink never trips a 409 against
the device's own previous save. (Two tabs of the same book on one device
are not coordinated and can still meet as a conflict.)
Round 7 (`BEUK:savesync`) closed the ways a false "changed in two places"
could still open after overlapping saves, found by running the in-studio
self-checks while signed in: (1) a save's answer is applied only to the
book and account it was sent for — an answer that arrives after the desk
moved to another shelf book (or, inside a self-check, to a stand-in) no
longer moves this desk's revision or timestamps; (2) the reconnect check
trusts the shelf's **revision** over the remembered `updatedAt`, and a
shelf copy that is the device's own book (same document, keys sorted) is
agreed on quietly; (3) a 409 is settled quietly when its copy equals what
the save sent **or** the device's book as it stands now; (4) no way out
of a save leaves "Saving to your shelf…" standing — nothing new, a
waiting conflict notice, a network error, a refusal, a 409, a dropped
answer and sign-out all settle the line. A real change on another device
still raises the notice. The server's If-Match contract did not change
(checked; a racing-PUT test now pins it). Self-checks
`shelf.save.single-flight` and `shelf.save.identical-409-silent` (async,
client-only; they run against a stand-in shelf that keeps this server's
If-Match contract, so they need no network, never touch the writer's real
shelf book, and run the same signed in or out).
Tests: `tests/manuscripts.test.ts`, `tests/savesync.test.ts`.

## Local-first saving (studio)

The studio saves the open book **on the device first**, signed in or
not, online or not:

- **IndexedDB** (`beuk-local` → store `kv`): the whole `serializeBook()`
  document — text, settings, cover, images and uploaded fonts (base64
  inside the document), History snapshots — plus the sample-story
  bookkeeping and the shelf link. Written ~800 ms after the writer
  pauses and again on `visibilitychange → hidden` / `pagehide`, in one
  `durability: "strict"` transaction that moves the previous record to
  `book-prev` first; a record that fails to parse falls back to it.
- **Boot restore** happens before the desk is shown. Signed in, the
  device copy is reconciled with the shelf: only the shelf moved → the
  shelf copy opens; only the device moved → it is pushed; both moved →
  the conflict notice. Removing the sample story clears the saved desk
  too, so it never comes back on reload.
- **The shelf link is written the moment a shelf save lands** (not on
  the 120 ms debounce other link changes use), together with the book
  record when the device copy still has a save pending; a link change
  still waiting on its debounce is written on `visibilitychange → hidden`
  / `pagehide`. A reload right after a shelf save therefore restores
  the shelf's new revision. (Before round 6, a reload inside that
  window restored the old revision marked "not yet on the shelf" and
  raised a false "changed in two places" notice.) As a second guard,
  when the device's note is behind but the shelf copy is **the same
  book** — the two documents serialize identically with keys sorted (the
  shelf stores jsonb, which does not keep key order) — the studio agrees
  on the shelf's revision instead of asking, on reload and on a 409. Any
  difference at all still raises the conflict notice. Self-check
  `shelf.reload.no-false-conflict` (async, client-only).
- **Header indicator:** a compact pill — a dot and a short label per
  state: `Checking…`, `Saving…`, `Saved ✓`, `Saved · back up` (gold dot
  and `!`: saved, but the browser has not granted lasting storage) and
  `Not saved` (red, with an inline **Export a backup**). The full
  sentence (`Saved on this device ✓`, `Not saved — this browser is
  blocking storage`, `… storage is full`, other errors by name) and its
  explanation are the pill's tooltip and accessible name, a visually
  hidden live-region copy, and one click away in its popover (which also
  offers Export a backup and Open a backup… — a `.beuk-backup.json`
  file). The pill is capped at 200 px (260 px while it offers the
  backup); below 560 px wide the dot and the `!` carry the state. The
  studio calls `navigator.storage.persist()`; when the browser declines,
  the pill reads `Saved · back up` and the popover says the copy may be
  cleared under storage pressure.
- A `beforeunload` prompt is attached **only** while a device save is
  pending or failing.
- **Limits, stated plainly:** writing typed in the last ~0.8 s before a
  hard crash (no `pagehide`) may be lost; a private window's storage
  ends with the window; the browser can still evict the copy if it did
  not grant lasting storage — export a backup now and then.

### Pictures stored once on the device (BEUK:localpics)

The device save used to write the whole book as one JSON string with
every picture and research file inside it as base64, and keep the save
before it beside it. Every pause in typing paid for all of it. Measured
in the served studio (`beuk-spikes/research-cap/measure.mjs`, median of
three saves, incompressible files):

| Research on the book | Typing held up per save, before | at 4× slower CPU, before |
|---|---|---|
| 10 MB | 0 ms | 132 ms |
| 25 MB (the old cap) | 113 ms | 401 ms |
| 50 MB | 178 ms | 745 ms |
| 100 MB | 444 ms | — |

Now:

- **Each picture-shaped object** (`picObjects` from BEUK:pics: images,
  the cover, uploaded fonts, History's copies, research files) of 1 KB
  or more is stored once in the same `kv` store as `pic:<sha256>`, and
  the record carries `beuk-pic:<sha256>` where its data was, the same
  name the shelf uses. A picture used twice is stored once.
- **One transaction** writes the record, moves the old one to
  `book-prev`, adds the pictures the device lacks and deletes every
  stored picture that neither the record nor `book-prev` names. A record
  can never name a picture that was not written with it, and nothing
  is left behind once both copies let go of it (so Remove still leaves
  no picture of the sample on the device).
- **The hash runs in a Web Worker** (`client/assets/pichash.js`,
  precached; shell cache v20). On the main thread, 25 MB cost 863 ms of
  digest and 343 ms of decoding at 4× slower CPU (`prof.mjs`). With no
  worker, or no `crypto.subtle` (plain http on a LAN address), the page
  hashes as before. Base64 that would not read back identical (a line
  break, garbage) is not named: it rides inline.
- **Restore** fills the names back in. A record missing any of its
  pictures is passed over when `book-prev` is whole; when neither is,
  the one that reads opens with the missing pictures' names kept, and
  the studio says how many could not be read (`local.picsMissing`, all
  13 packs). Records saved before this, with bytes inline, open as they
  are and take the new form on the next save.
- **Unchanged:** the desk, backups, exports and the shelf's wire format
  still hold the bytes; this is the device store's format only. No
  IndexedDB version bump, so an older studio still open in another tab
  keeps working.

After (same probe):

| Research on the book | Save, steady | Typing held up | at 4× slower CPU |
|---|---|---|---|
| 10 MB | 3 ms | 0 ms | 14–19 ms save, 0 ms held |
| 25 MB | 3 ms | 0 ms | 15–17 ms save, 0 ms held |
| 100 MB | 3–5 ms | 0 ms | 16 ms save, 0 ms held |

The one save that pays is the first after files arrive (hashed and
written once): 25 MB at once held the page for 195 ms at 4× slower CPU
(1.7 s before the worker). The device keeps one copy instead of two:
33 MB of storage for 25 MB of research, against 67 MB before. Opening
the studio with 100 MB of research on the device takes about 1.3 s
longer (4.3 s at 4× slower CPU), with about 170 MB of memory in use
(`boot.mjs`); every file came back whole.

**The research cap moved** to 25 MB a file (the shelf takes 32 MiB a
picture), 200 files and 100 MB a book, in `rsLimits`, the server's
`LIMITS` and `docs/book-format.md`.

**Self-check `local.pics`** (async, client-only), on a scratch IndexedDB
database: a picture used as the cover and as an image is stored once; a
100 KB research file goes through the worker; the record shrinks from
153,720 to 12,603 characters; a second save writes no picture; a file
removed from its note stays while `book-prev` names it and goes on the
save after; the desk comes back byte for byte. Messy input, each handled
without a throw: base64 with a line break and `*#!%` garbage ride
inline; the book's own text holding `"data":"beuk-pic:aaa…"` and a bare
look-alike name is untouched; a stored picture deleted, holding
`{ data: 123 }` or `null` is counted missing; a record naming an unknown
picture or reading `{torn` falls back to a whole `book-prev`; an old
inline record opens as it is; an empty device opens nothing; worker and
page agree on the hash, garbage through the worker is refused, and with
the worker gone the page's hash is the same. Mutation test
(`beuk-spikes/research-cap/mutate.py`): 10 of 10 mutants caught (no
naming, no deletion, `book-prev` ignored, every save rewriting, missing
ignored, malformed counted present, the canonical test dropped, Remove
keeping the old copy's pictures, a missing picture filled with "", the
worker hashing the wrong bytes).

The same change moved `notebook.research.csp` into the awaited list: its
`run()` awaits a fetch, and in the synchronous list its Promise read as
a failure.

**Book IDs from older builds.** Books saved before real UUIDs carry an
id like `urn:uuid:sk3j9x2a-s8f7d6e5`, which EPUBCheck reports as
OPF-085 ("marked as a UUID, but is an invalid UUID"). Whenever such a
book arrives on the desk (device restore, shelf open, backup file,
conflict choice, restored snapshot — every path runs `applyBookDoc`),
the studio migrates it once:

- **New id = UUIDv5** (RFC 9562 §5.5) of the old id string under Beuk's
  fixed namespace `8bf1c6b6-5f75-4773-a701-cdd420357f52`, so the same
  old book gets the **same** new id on every device. The pre-UUID sample
  id `urn:uuid:beuk-sample-lantern-coast` becomes the sample's own fixed
  UUID instead, so the sample stays the sample.
- The old id is kept in `meta.legacyBookIds`. Every "is this the same
  book?" test (first sign-in shelf matching, opening a backup file)
  accepts a match on the current id, a legacy id, or the id a
  not-yet-migrated copy will migrate to. A migrated device and an
  un-migrated shelf copy are one book, never a duplicate.
- History takes a **"Before book ID update"** snapshot first (not for
  an empty desk, the sample, or a state History already holds).
  Running it again changes nothing.
- The server is untouched: manuscripts and share links are keyed by
  manuscript id, and the book id rides inside the stored document as-is.
- **Limit:** a browser still running a build from before this change
  compares ids exactly, so it would not recognise a shelf copy that
  another device has already migrated; it does after its next page load
  (the studio page is fetched network-first).

**The sample before its rename.** The bundled novella was renamed The
Lantern Coast in commit `c47dc98`; a browser (or shelf) that saved the
sample before then still held it under its old title. Whenever a book
reaches the desk from outside (device restore, shelf open, the shelf's
newer copy at sign-in, the conflict choice "use the shelf copy", Open a
backup…) the studio checks for that copy **by identity**: the old
pre-UUID sample id, its UUIDv5, either in `meta.legacyBookIds`, or the
fixed sample UUID — and the copy must still read as the sample (its old
title, or its old author E. Marlowe under an old id; a retitled and
re-authored book is never touched). Such a copy is snapshotted into
History (**"Before sample update"**) and replaced by the current sample,
marked as loaded; a non-blocking notice with a History button says so.
The swap runs after that path has agreed its shelf revision, so a linked
book saves it as a normal edit (`If-Match`), never a false conflict or
an unlink. Restoring the snapshot returns the old text exactly, as the
writer's own book (a fresh id), so it is not swapped again.
`normalizeHistory` now keeps the `backup` and `sampleupdate` kinds
(`backup` used to be dropped on reload). The rename had also left the
old title **painted into the packaged cover JPEG** (`SAMPLE_COVER`; only
its file name changed), which is what the Hardcover device and every
sample EPUB showed. That title band is re-lettered in the shipped style,
and a desk carrying the stale JPEG (exact SHA-1 match) gets the new one
(an edited sample takes a History snapshot first).

The sample's author is **April Carooke** (`SAMPLE_AUTHOR`); it was E. Marlowe
until 26 October 2026, and that name was painted into the packaged cover
too. The cover's author band was re-lettered in the shipped face
(Liberation Serif, same size, tracking and colour). A desk holding the
sample with either earlier cover (exact SHA-1 match, `SAMPLE_COVER_STALE`)
or still credited to E. Marlowe gets the current cover and author on the
cover recipe, the About the Author page and the portrait's name; an
edited sample keeps every word and is snapshotted into History first.

On 3 December 2026 the packaged cover became the 2.0 Cover Maker's own
render of the sample's recipe: the Ornate Framed layout over the Chapter
One ferry plate (`SAMPLE_COVER_FRONT`: `framed`, `sample-img-ferry-left`),
exactly the JPEG "Use as My Cover" wrote (1600 × 2560, quality 0.92).
Before, the packaged JPEG was a hand-lettered lighthouse painting while the
recipe drew the Classic layout over the flat cover art, so the maker, the
print wrap and the 3D book showed a different front from the e-book cover.
The lighthouse cover is the third `SAMPLE_COVER_STALE` entry. When the sweep
swaps a stale cover, `sampleCoverFrontUpdate` also moves a recipe still on a
front the sample packaged before (`SAMPLE_COVER_FRONT_OLD`) to the current
one, layout and painting only; the wrap's blurb, spine and back stay the
writer's, and a front of the writer's own is never touched. The
untouched-sample fingerprint (`samplePicsStrip`, 1.0 and 2.0) strips a stale
packaged cover like the current one, so an untouched sample stays untouched
across cover versions and is swept with no snapshot. The landing page's 3D
book (`client/site/lantern-coast.webp`) wears the same painting, unlettered,
because the page sets the visitor's title over it; the painting darkens softly
toward the top and the bottom there, so the page's light title and author keep
their contrast (measured 2026-12-03: author median about 6.7:1 with its shadow).

**A book that exists only on this device is never replaced silently.**
`deskHoldsUnshelvedWork()` is true when the desk's book exists nowhere
else: not an empty desk, not the untouched sample, and either not linked
to a shelf manuscript (never shelved, or declined at sign-in) or linked
with writing the shelf has not seen (`cloudDirty`, a pending queue, an
open conflict). Signed out, the link this device last stored answers.
Every path that puts another book on the desk:

| Path | What protects the desk's book |
|---|---|
| Open a book from the shelf | **Asks** whenever the predicate holds — no longer only after edits made this session (a book restored from this device and never shelved used to be replaced with no question). Three choices, stacked full width with the safe one on top: **Keep my book** (the focused, primary default; Escape also keeps), **Put it on my shelf, then open** (a normal shelf save first — POST, or PUT with `If-Match` — and nothing is replaced unless the shelf confirms it), **Open and replace it**. A snapshot is not used here: the arriving shelf book brings its own History, so a snapshot of the desk's book could only survive inside a different book. |
| The shelf's newer copy at sign-in | Runs only when this device has nothing the shelf has not seen (the stored link says so), so the desk's book is the shelf's own earlier copy; with unsynced writing the conflict notice asks instead. The server keeps no older revisions, so that earlier copy is superseded by the newer one. |
| Conflict → Use the shelf copy | History snapshot of this device's copy first ("This device's copy, kept from a sync conflict"), re-seated in the arriving book's History and saved with it on the agreed revision. |
| Open a backup… | Asks (unless the desk is empty or the untouched sample), then a "Before opening a backup" snapshot, re-seated in the arriving book's History. A backup of a different book unlinks the desk and becomes its own shelf book (POST), never a PUT over the replaced one. |
| Restore the whole book (History) | Its confirmation says a snapshot is taken first — and one always is, the untouched sample included — except over a **truly empty desk** (exactly the blank starting book: no words, title, credit, cover, pictures, fonts or saved themes, starting sections and typography). There nothing is kept, no snapshot is taken (so none of the ten kept automatic snapshots is pruned for it), and the confirmation says so instead. Self-check `history.restore.empty-desk-no-prune`. |
| Load the sample story | Asks, then a "Before the sample story" snapshot. |
| Remove the sample (back to an empty desk) | An edited sample asks first and says nothing is restored; the untouched sample goes without asking. There is no other "new book" action. |

The third button exists only in that dialog: every other confirmation
draws exactly two (`#btnConfirmAlt[hidden]` is `display: none`, since
`.tb-btn`'s `inline-flex` would otherwise beat the `hidden` attribute),
and a stray "alt" on a two-choice confirmation resolves `false`, never
yes. The device-only wording says the shelf has no copy of the book *as
it stands here* — true for a book never shelved, one declined at
sign-in, one whose shelf copy is gone, and a backup opened unlinked.

Self-checks: `shelf.open.guards-device-only` and
`confirm.alt.hidden-when-unused` (async; the first against a stubbed
shelf, the second on the rendered dialog) and
`history.restore.snapshot-always`, all client-only in Housekeeping. Tests: `tests/shelfguard.test.ts`.

**Sidebar.** Import Document and Project Settings live only at the top
of the sidebar (on phones, in the Structure tab); the header no longer
repeats them. Story Insights, Goals, History and Reader comments are one
always-visible row of small labelled icon buttons (full names as tooltip
and accessible name). The statistics (counts, streak, goals, Front /
Body / Back progress) are a disclosure whose header carries a one-line
live summary (`24,825 words · ~100 pages · 1h 50m`), closed by default;
the shelf line stays outside it so a sync warning is never folded away.
The outline's Front Matter / Body / Back Matter headings are toggles
with a section count; arriving at a section (click, next/prev, search,
import, a new page) opens its group, and a folded group still shows its
active row. Both choices are remembered per device (`localStorage`
`beuk.sidebar.v1`, a convenience — without it everything renders open
and the statistics closed). With the sample at 1440×900 the outline
shows 13 rows (it showed 4).

**Offline completeness:** JSZip 3.10.1, mammoth 1.6.0, lucide 0.469.0
and jsPDF 2.5.2 are vendored in `client/assets/vendor/` (byte-identical
to the CDN releases, pinned with SRI; the Housekeeping case
`infra.deploy.vendored-libraries` re-hashes them) and precached by the
service worker (cache `beuk-shell-v18`; both `client/sw.js` and
`client/assets/sw.js`). The zen ambient recordings are not precached:
each is kept in its own cache (`beuk-sound-v2`, which a shell version
bump leaves alone; it is bumped when a recording is replaced under the
same name, and activate retires the older ones) the first time it plays. The web fonts are
self-hosted under `client/assets/fonts/` (see **Web fonts** below) and are
not precached either (~6 MB across 22 families and their script subsets;
a visit uses a handful): the cache-first static rule keeps every font file
a controlled page loads, and on the very first visit the page hands the
worker the `assets/fonts/` URLs it loaded, so faces the studio has
displayed open offline; any other face falls back to the system fonts in
its stack.

### Web fonts (self-hosted)

No page asks Google for a font: every web font — the 20 book families in
the Typography Studio pickers plus Karla and IBM Plex Mono for the UI — is
served from Beuk's own origin under `/assets/fonts/` (dynamic Google Fonts
embedding sends the visitor's IP to Google; LG München I, 20.01.2022,
3 O 17493/20). The files are the WOFF2 bytes the Google Fonts CSS2 API
served for exactly the families, weights, styles and subsets the pages
requested before (all SIL OFL 1.1; each family's `OFL.txt` sits beside its
files; version, source URL and sha256 per file in
`client/assets/fonts/README.md`). `fonts.css` is linked by every page;
`fonts-help.css` adds the two Literata faces (700, italic 500) only help
and the warmth pages asked for, so the studio declares exactly the
@font-face set it had before (same family/style/weight/unicode-range, 397
faces — compared in the browser against the old Google stylesheet).
Regenerate with `node tools/fonts/vendor-web-fonts.mjs .` then
`node tools/fonts/write-fonts-readme.mjs .`; `tests/fonts-selfhosted.test.ts`
fails if any file in `client/`, `src/` or the Caddyfile names a Google font
host, if a stylesheet points at a missing file, if a family lacks its
licence or if a file no longer matches its recorded sha256. Exports are
unchanged: EPUB and print/standalone HTML carry only the writer's
*uploaded* fonts (library faces are named, never packaged — as before),
and the print renderer sets the library faces from its own installed
TrueType files (`deploy/renderer/fonts.lock`).

### The studio's book model: merge-safe, one spine and a document per chapter (Agora Part 0B, model v3)

This is what the studio keeps on the device for an open book. The book **format** (`docs/book-format.md`) did not
change: `exportBook` gives the same `JSON.stringify`, key order included, as before. What changed is how the studio
holds the book so that two tabs of one book keep each other's changes.

**The layout.**

- **The spine** is one Y.Doc: the book's values (`meta`), the sections' fields and order, the layout keys, and the
  picture bytes held once by hash (`blobs`, with `blobMarks` for the sweep below).
- **A body** is one Y.Doc per chapter: the chapter's text as the root fragment `body`, and a creation marker (a root
  map `bodyMade`, key `made`) written in the same transaction as the chapter's first text. A body is *known* (arrived)
  only when it holds that marker, never because of what else it holds. An export refuses while a section's body is not
  known, naming the section; the cloud save waits and retries. An empty chapter is never written in its place, with
  one stated exception (R62): when a book opens and a chapter's body has not arrived, its device database holds no
  update that carries anything, and no other tab answers the presence ping, the studio writes that body's marker
  itself, so the chapter opens empty, and a toast names it (`next.neverStored`; `OpenBook.settleNeverStored`). Text
  another tab still holds merges in when it arrives; the marker is outside the text.
- **Names on the device.** The spine database is `beuk-next-book-<id>-<epoch>+3`, a body is
  `beuk-next-book-<id>-<epoch>+3~<sectionKey>`, and the registry is `beuk.next.books.v3`. An older build parses
  neither the names nor the registry, so it never opens a v3 book.
- **The relay.** One BroadcastChannel per generation, named after the spine database. A message is `{d, u}` (an
  update) or `{d, sv}` (a hello, answered with what the sender lacks); `d` is `''` for the spine and a section key
  for a body. A bare `{sv}` is a presence ping. Every update received goes through the keystroke rescue's one apply
  function, `applyRemoteUpdate`, **once per message, on the one doc `d` names, with that message's own bytes and the
  channel as origin** (see the keystroke rescue section below). All of a book's bodies load when it opens; lazy
  loading is Part 1's to decide.

**The write door.** A book's top-level values are stored as nested Yjs types (an object as a Y.Map, a list of objects
with distinct non-empty ids as a keyed Y.Map, anything else as one JSON value) and written only through
`writeChanges(before, after)` (`src/book/editor/values.ts`, `model.ts`): it writes only what differs between the two,
so what another tab changed since `before` stays. The rules:

- A list merges per element when every element is an object with a distinct non-empty string `id`, or when it sits at
  a known keyed path while empty (`images`, `fonts`, `customThemes`, `history`, `outline.filters|threads|fields`,
  `bible.entries`, `bible.entries[].changes`, `bible.fields.<type>`, `notebook.notes`, `research.files`). Any other
  array, and any list with a missing or repeated id, is one value, and the last writer wins it (`section.scenes`,
  `outline.tags`, `audio.pron`, the string arrays). Records merge per key.
- A section's fields stay one JSON value per field.
- An object's key order is stored with it (`~keys`). A key that two writers added at once and that is missing from
  the order goes after the ordered keys, sorted, so every tab exports the same order.
- The optional containers (`colour`, `outline`, `bible`, `notebook`, `research`) and each known keyed list the book
  lacks are made at import as empty containers marked `~absent`; export leaves them out; the first real write clears
  the mark. So two writers adding the first note, the first Covenant entry or the first picture at once both stay,
  while that container is the one the import made. Once a value is emptied so that 1.0 leaves its key out (the last
  note deleted), its container is deleted with it, and the next first writes are not merged: see the limits below.
- **A long 1.0 session writes only what it changed (R53).** The Covenant room, Style, the export, the notebook and the
  sample sweep each load a copy of some values, let 1.0's code change it, and write later. `ValueSession` and
  `patchValue` (`studio/src/book/valueSession.ts`) keep the base the session loaded and write the difference between
  the session's own serialized form when it loaded and now, laid over what is stored. A session never writes its whole
  stale value, so another tab's change made in between stays, and a default 1.0's normalizer filled in on read is not
  written as the writer's choice.
- **A cover or `coverRecipe` that a call replaced with a new object is written whole (R54):** adopting a cover
  ("Use as My Cover"), uploading one and Remove each replace the object, and that is one whole choice. Edits made in
  place to the same object are patched as above. A theme preset is applied as field changes, so it is patched.
- **A session writes an object's keys in its own serialized order (R57).** The session's keys come first, in its
  order, then the keys that someone else stored and this session never had, in stored order. Values never change, only
  where a stored foreign key sits. Without this a note that gained `files` after it was first stored exported
  `at` before `files`, which is not what 1.0 writes.

**History** is stored one snapshot per id, each with its own small pool of pictures, fonts and covers, and exported
recombined in 1.0's first-seen order (`src/book/editor/historyStore.ts`; the pool's own key order is stored inside the
list's value, because the shelf's jsonb returns it reordered). Two modes:

- **Split**: the above. Two tabs that each take a snapshot at once both keep theirs.
- **Whole**: a pair that does not recombine exactly, or that holds an entry with no id, is kept as two whole values,
  as before. `splitHistory` checks its own work and returns entries only when `combineHistory` rebuilds the input
  exactly, so a shape it does not understand falls to whole and is never altered.
- Counts (Task 2, `tests/book-editor-history.test.ts` and `studio/test/history-store.test.ts`): the 25 fixtures
  (11 real, 14 legacy) split 25, whole 0 — but all 25 have an empty History, so that count shows only the empty pair.
  The proof for entries is the oracle: for each of the 25 fixtures a History was built and
  `combineHistory(splitHistory(histPack(list)))` equals 1.0's own `histPack(list)` byte for byte (220 pooled objects),
  75 drop-one checks against 1.0's load path, and 6,519 `chopSameObj`/`stableJson` pair checks.

**Pictures** are held once by hash in `blobs`. A blob entry deleted while a live value, a snapshot or a whole pair
still names it is set again (`keepReferencedBlobs`), and a sweep is two-phase: it marks an unnamed blob and deletes it
only if it is still unnamed and was marked at least `BLOB_GRACE_MS` (a day) earlier. An export or a cloud save refuses
while a picture whose bytes this device held and then lost is named (the window of that race); a picture this device
never had its bytes for is exported by name as 1.0 does, with 1.0's "pictures could not be read" message.

**Migration** (`studio/src/book/migrate.ts`). A book a build stored as v1 or v2 opens as v3 the first time it is
opened: its v2 database is read as it is (never written to), exported, imported into a new generation (new epoch, new
client ids) under a staging marker, then **reopened from the device into fresh documents** and exported again; only
when the two exports are the same, word for word and key for key, is the new generation registered and unmarked. The
reopen matters to the keystroke rescue: the migrating session owns none of the book's text under its client id.

- It runs under the Web Lock `beuk-next-migrate-<id>`, and only when no tab answers on the old generation's channel
  within 400 ms.
- **Busy**: a tab running the older build answered. The book does not open; a notice says "This book is open in
  another tab", with Try again; nothing was written. The older-build tab keeps writing to the old copy; once that
  tab is reloaded or closed, Try again moves the book with those writes.
- **Failed**: the exports differ, or the old book cannot be exported at all. The staging generation is dropped, the old
  one is untouched, and the notice offers a download (a backup of the old export, or, when no export exists, the
  stored generation as it is, a raw copy for recovery rather than a backup file), Try again, and Close this book. A
  blocked book never hides the device's other books.
- After a move, a waiting newer service worker is told to take over (and one that is installing, once, when it is
  installed), so the old build's cached shell is not served offline.
- Only the book the writer last had open is moved when the app starts; other unmoved books move when the writer opens
  them. Only a book whose move was refused or could not run (busy), and so is remembered, is tried again in the
  background after the current book opens; a book the background moves is listed ("moved to the new format", Open
  it) until opened or dismissed.
  The registry's "last" book changes only when the writer opens a book, or on a device's very first run.

**What it costs (Task 11, `studio/e2e/open-time.mjs`).** Time from reload to an editable chapter on the Dumas fixture,
median of 5 reloads after one warm-up, service workers blocked, the same fixture in both trees (sha-256 9279cd00bdc6):
**main 868 ms, this branch 935 ms, 1.08× (bound 2×)**. The cost of opening a second tab (one hello per chapter, each
tab answers) was **not measured**.

**Limits, stated plainly.**

- **Migration leaves the old copy and writes one new generation (R1).** The v2 copy is kept byte for byte and the v3
  generation is new; nothing is merged across generations. An older build that runs after the move (an offline cached
  shell, a rollback) still sees only the old copy and edits it; those edits never reach the v3 book. This build checks
  at each open whether the old copy changed after the move; if it did, it tells the writer, and offers the old copy as
  a download. It never merges it and never deletes it: a later replace of the book (History's whole restore, opening a
  backup, Import, the shelf's newer copy arriving, the sample) keeps it and its move record too (R61); only deleting
  the book (`forgetBook`) removes it. This is the rollback caveat: going back to the older build shows the book as it
  was at the move.
- **The Covenant room does not redraw live.** When another tab changes the covenant while the room is open, the entry is
  kept but the open room's list does not show it until the room is next drawn (closed and reopened). Main behaves the
  same as read from main's `CovenantDialog.tsx` (it only reschedules its marks); that was read, not run. Whether it
  should redraw is V's call.
- **Covenant Undo after another tab's change does nothing.** When another tab's change has rebuilt the Covenant room's
  list, the room's Undo works on the list it held before, which is no longer the book's, so it changes nothing and
  says nothing. Found by reading the code in review (Task 9, M9-3); not run in a test.
- **A value emptied and then written again by two tabs keeps one tab's write (Task 1 M1).** Deleting a value so that
  1.0 leaves its key out (the last note) deletes its container, so what comes next is not merged. Seen with the
  model's own functions on two docs (`setMetaValue`, `writeChanges`, `importBook`; not in a browser): a book that had
  one note, its last note deleted, then two tabs each adding a first note at once: both tabs end with one note, the
  other lost. One tab deleting its last note while another adds a note at once: both tabs end with no notes, the added
  one lost. A book that never had a note (the import's `~absent` container) keeps both first notes.
- **A stale edit brings back an element another tab deleted (Task 1 M2).** Seen the same way: tab B deletes note n1;
  tab A, after B's delete reached it, writes an edit to n1 from a value it read before the delete (`writeChanges` with
  that older base): n1 is back on both tabs, with A's edit. When the edit and the delete are concurrent (neither has
  seen the other), the delete wins on both and the edit is lost. Which studio paths write from such an older base was
  not traced; none was run in a browser for this.
- **A chapter's text can miss the device (R62).** A chapter added while the book is open has its spine change stored
  as it happens and its body's database opened then; a tab that dies between the two (a split's moved text the same)
  leaves a spine naming a chapter whose text the device never stored. The next open marks it arrived as an empty
  chapter and says so (above). Making the spine wait for the body's commit is a follow-up: it touches every chapter
  operation's synchronous 1.0 path.
- **One writer wins when two change the same thing.** The same field, or the same new key created below the top level
  at once (two facts for one new Covenant entity; the first `bgFocus` of a cover), keeps one of the two.
- **Concurrent adds of two different section fields can export in different key orders on two tabs** (the content is
  equal; 1.0's own serialization does the same today). Fixing it needs a stored per-section field order, a section-map
  shape change, a later model step.
- **The `~keys` order is one value**: two writers that reorder an object's keys at once keep one order.
- **History, whole mode.** A write that goes whole beats a concurrent split add, so a snapshot added at that moment is
  lost. A writer whose base was whole brings back a snapshot another writer deleted (nothing is lost by this).
- **A snapshot names a picture by id**, and 1.0 resolves it by id alone: if another tab replaces that picture at the
  same moment a snapshot is taken, restoring the snapshot gives the new picture.
- **Picture sweep.** The grace uses each collecting device's own clock (a clock a day fast deletes a day early); a
  reference not seen for more than a day on a device whose copy is lost before it syncs loses the bytes; undoing a
  picture's removal after its sweep brings the name back without bytes, and the export refuses until it is removed
  (the undo-safety step).
- **The orphan-body sweep runs only at open.** Mid-session, undoing a removed chapter must bring its text back.
- **Opening loads every body**, as before; lazy loading is Part 1's.
- **Not measured**: the cost of a second tab. The no-edit gate and the 1.0-database identity check did not run in a
  browser when model v3 landed (the e2e groups `noEditGate` and `oneSafety` threw first in `choose()`). Since the
  2026-12-01 fix of `choose()` both run on model v3 and pass on the Legion: the no-edit gate over all 25 fixtures (the
  two without a sections array refused as 1.0 refuses them), and 1.0's database identical after the import.


### Bringing a book to the desk: one at a time, greyed, with its stage (BEUK:deskbusy)

V, 2026-11-30: "when switching between books on shelf, it takes time and user clicked multiple books to be brought on
the desk and we followed each almost freezing the app for a lonnnnnnnnnnnng time. When we are doing heavy tasks we
should show the user whats happening and navigate the user to not abuse the page." Ruling: "show progress bar and gray
out, just keep cancel".

**What it was** (`studio/e2e/shelf-switch-time.mjs`, real Chromium, the real app on PGlite, seven corpus books of
4.8–9.8 MB on the shelf, 20 Mbit/s down and 60 ms of latency): 1.0's `cloudOpenBook` had no guard. Each click on a
shelf book started its own GET of the whole book; five clicks 150 ms apart sent five GETs that shared the link, and as
each one landed it wrote a whole new generation (`importToDevice`) and redrew the desk. The desk then flipped through
four or five books between 9.4 s and 15.3 s after the clicks, ending on whichever download landed last (not always
the last book clicked), with 1.8–2.3 s of main-thread long tasks. One switch alone took 4.8–5.1 s, almost all of it
the download, with 0.6–0.9 s of long tasks and the longest frame gap 0.36–0.50 s; nothing on the page said a book was
on its way.

**Now** (`src/book/deskJob.ts`, `DeskBusy.tsx`): every way a book reaches the desk is a *desk job*, one at a time —
a shelf book (1.0's `cloudOpenBook` begins it through the supplied `shelfBusyBegin`/`Step`/`End`; `applyBookDoc` and
the provider's `replace` hold it on to the drawn desk), a backup opened, a History restore, the sample, a new book,
and the device opens (start-up, the notice's Try again, "Open it"). While one is in hand:
- the page is greyed under the overlay (the import's look, `.ir-busy`, with the Beuk progress bar), naming the book
  and the stage: fetching it from the shelf; its pictures (counted); opening the copy on this device; moving it to
  the new way of keeping books (the one-time v3 move); loading its chapters (counted); reading the book; saving its
  chapters on this device (counted); drawing the page. **A shelf open puts the overlay up on the first click**
  (V, 2026-12-01: "1st click and we show busy until the process is done and only provide cancel option until"), so
  no further click reaches another book (a heavy task's overlay is up at its click too: "Every heavy task on the overlay"
  below). Every other path puts it up 0.3 s into the job, where a quick finish is
  normal and a flash would be noise: the device opens (start-up, Try again, "Open it"), a backup opened, a History
  restore, the sample, a new book; a book that arrives in a blink there never flashes it (and never moves the focus).
  On every path the job itself refuses a second book from the first moment. While it shows it sits on `<body>` and the rest of `<body>` is `inert`; keys are caught at the window
  before any dialog below hears them (Escape is its Cancel and never closes the shelf under it, Tab stays on it), and
  a focus that lands elsewhere is brought back. A screen reader hears each stage once, as it begins (`#deskBusySaid`),
  never every count. When it goes, a book that reached the desk gets the focus in its chapter editor; a cancelled
  switch gives it back to the shelf's button;
- a second book is not begun: further clicks land on the overlay, and a path that is not a click (an "Open it" toast,
  a backup chosen, a `?book=` link, the shelf's save-first path) is refused with `deskbusy.wait`. An arrival the
  writer did not ask for (`by: 'auto'`) and the import's own write (a *quiet* job: its overlay is `#importBusy`) wait
  for the job in hand instead, and then ask again whether the book they read is still the desk's: if the writer's
  switch has put another book there, they write nothing (review of #97);
- **Cancel only while nothing is written**: the shelf's GET and its pictures (`CANCELLABLE`). A cancelled open is let
  go at once (the overlay goes, `deskbusy.cancelled` is said); 1.0's open stops at its next step (`shelfBusyStep`
  throws), so the desk keeps its book, the same generation, and no database or registry entry is touched. From
  `applyBookDoc` on, and in every device open, Cancel is off and the overlay says why (the move has its own note).
- **A new generation waits for the book's move.** `importToDevice` writes under the book's move lock
  (`migrate.ts withMigrateLock`, `beuk-next-migrate-<id>`). Before, a new generation of a book whose one-time move
  was under way was written beside it, and its older-generation sweep deleted the move's staging generation mid-build:
  the move was cut off and refused ("the new copy could not be read back from this device", OBSERVED on main by the
  test below). Now the move ends whole, and the arrival is written after it and is the book the device keeps.

**Measured after** (the same probe, two runs each, on the final code): five clicks 150 ms apart send one GET and
write one generation; the desk goes once, to the first book clicked, at 2.73–2.76 s (the other four clicks land on the
overlay), with 0.37–0.39 s of long tasks. One switch is still 4.86–4.87 s, almost all of it the download (the overlay
names it: "Fetching the book from your shelf…" with Cancel, then reading, "Saving the chapters on this device: n of N",
drawing), with 0.64–0.66 s of long tasks and the longest frame gap 0.36–0.38 s: the time is the network's and the work
is the same; what changed is that the writer sees it and cannot pile more on.

Tests: `studio/test/desk-busy.test.tsx` (five clicks, one GET and one generation; the overlay during and gone after;
Cancel writes nothing; a new generation during a move), `desk-busy-strings.test.ts`.

## Studio: the Beuk progress bar (BEUK:progressbar)

V, 2026-11-30: "reuse the simple animation for the progress bar we created on the landing page, the boat moves
forward", then "Excellent, make that our default progress bar for beuk". The landing page's tour boat on a line is the
one progress bar of the studio, 1.0's page and the 2.0 shell alike. **Use it for every task the writer waits on.**

- **One source.** The look is `client/index.html` `BEUK:progressbar` (head CSS: `.bk-progress`, `.bk-progress-fill`,
  `.bk-progress-boat`, `.bk-progress-hull`, `@keyframes bkProgressBob`); the markup is the string `BK_PROGRESS_BOAT`;
  the setter is `bkProgressSet(bar, done, total, text)`, and `bkProgressHtml(id, label)` builds a whole bar. The studio
  takes the CSS and the boat through its extract (`src/generated/progress.css`, `progress.json`) and draws them with
  `src/shell/progress.ts` (`progressSet`, `progressElement`) and `src/shell/BeukProgress.tsx` (`<BeukProgress>`).
  `studio/test/progress-bar.test.ts` holds the two setters equal case by case, the two builders equal byte for byte,
  the studio's boat equal to 1.0's, and fails when 1.0's page draws any other `role="progressbar"`.
- **Measured** (a real count: pages read of a PDF, pictures fetched, chapters saved or loaded, files of a bulk
  import): `total > 0`. The boat stands at `done / total` (`--bk-at`, a percentage to one decimal), the fill runs
  behind it, and the track carries `aria-valuemin/max/now` and, when given, `aria-valuetext` (the words beside the
  bar). A new count (a new stage) starts a new bar (`<BeukProgress key={stage}>`), so the boat never sails backwards.
- **Indeterminate** (no count exists): `total` 0. No fill, no value on the track, the boat bobbing at the start. The
  words beside the bar carry the meaning. Never move the boat as if it were progress, and never make up a number.
- **Reduced motion** (`prefers-reduced-motion: reduce`): no bob, and the boat and fill jump instead of sailing.
- **Right to left**: logical properties throughout; the boat sails from inline-start to inline-end and its hull is
  turned (`[dir="rtl"] .bk-progress-hull { transform: scaleX(-1) }`) to face the way it goes.
- **Tokens only**: track `--line-2`, fill and hull `--accent`, sail `--panel-2` with an `--ink` mast and outline,
  jib `--gold`, pennant `--bad` (the landing page's `#c8443a`; its `--card`, `--amber` and `--accent2` are the
  studio's `--panel-2`, `--gold` and `--accent`). Paper and Candlelight both define every one.
- **Accessibility**: the boat is `aria-hidden`; the track is the `role="progressbar"`, named by its `aria-label`.
- **Where it is**: the import's overlay (`#importBusyBar`, BEUK:importbusy), the desk's overlay while a book is brought
  to the desk (`#deskBusyBar`, BEUK:deskbusy) — the same overlay for every heavy task (BEUK:taskbusy, below) — the bulk
  import chip (`#bulkChipBar`, in place of its spinner), the book viewer's "Setting the pages…" and its "Preparing the
  book" (`#bvPreparingBar`), both indeterminate.

### Every heavy task on the overlay (BEUK:taskbusy)

V, 2026-12-01: "yes, put them all on the boat." A heavy task the writer waits on is a job of the desk overlay's own
kind (`studio/src/book/deskJob.ts`, `DeskBusy.tsx`), so the whole studio has one busy look and one lock: one heavy task
at a time, never beside a book on its way to the desk (a second one is refused with `taskbusy.busy`). 1.0's code names
its steps through `taskBusyBegin` / `taskBusyStep` / `taskBusyEnd` (client/index.html BEUK:taskbusy), which reach the
studio's job through `window.beukTaskBusy` (1.0's own page keeps a lock only). The steps only name where a task is:
nothing it makes changes (the EPUB parity, the DOCX baselines and the print tests hold).

| Task | Its stages | Cancel |
|---|---|---|
| The store-ready EPUB (made on Beuk's server) | server, save | while the server makes it: the answer is dropped, nothing downloaded |
| Word, the submission manuscript, the audio script | build, (lock), save | until the file is saved |
| The box set | fonts, build, pack (counted: JSZip's own percent), save | until the file is saved |
| A box set's Add a Book | read (counted: books read of the whole), save | while they are read: they are added together only after, so a Cancel adds none |
| The cover wrap (made on Beuk's server) | server, save | while the server makes it |
| A locked print-ready PDF | fetchFile, lock, save | until the file is saved |
| The print-ready PDF, the store check, EPUBCheck (jobs on Beuk's server) | upload, wait | none: the job is on the server. The wait offers **Keep working**: the page is let go, the job goes on, and its panel keeps the answer |
| The archive's Save this EPUB / Save DOCX | build | until the file is put together; the send to the shelf follows once the overlay has gone (it may bring the book to the shelf first, which can ask the writer) |

**Up at the click, painted before the work.** V, 2026-12-01, on a Kindle export of a long book: "I thought the app
froze". A task's overlay is up from its click (`deskBusyBegin(..., { now: true })`, as a shelf open's is), and a step
whose work holds the page waits for it to be painted: `taskBusyStage(job, stage)` names the stage, then awaits the
seam's `paint` (two animation frames, resumed in the export session through `exportEnv.resume`). 1.0's own page goes on
at once.

**Long builds give the page back.** A CSS animation cannot be relied on while the main thread is held, and the stage
words cannot change, so a build made of many short steps yields between them: `taskBusySlicer(job)` lets about 40 ms
run, then `taskBusyYield` gives the page one task (the seam's `yield`, resumed in the session; a Cancel meanwhile stops
the task there). The builds that do this write the same bytes by construction, from the same functions:
- the EPUB in the page (`epubFilesMade`: each section page by `epubPlanPage`, the function `epubFiles` calls; then
  `epubFiles` with the pages written ahead). `buildEpubBlob(make)` takes the task's way to its files; the server's build
  calls it with none, and lifts only `epubPlanPage` and `epubTocHrefOf` (`src/book/epub/closure.ts`);
- the box set (`boxSetFilesMade`, each page by `renderBoxSetEntry`);
- Word (`docxDocumentXmlMade`: `buildDocxDocumentXml` is three steps, start, one section, end, run at once; the task
  runs the same steps a slice at a time).
- the audio script (its plan is made once the boat is painted; `acxZipEntriesMade` makes one script per step, and the
  pronunciation guide's detection, `acxDetectCandidatesMade`, reads one section per step; its list stands for the one
  the guide asks for during that one synchronous call, `acxDetectAhead`).
`studio/test/task-busy-epub-parity.test.ts` holds each to the at-once build on every fixture, with every page its own slice.

**Measured on The Three Musketeers (Dumas), the studio as built, Legion** (scratchpad scripts `measure-kdp.mjs`,
`measure-exports.mjs`: long tasks by PerformanceObserver, frame gaps by requestAnimationFrame, a CPU profile by CDP).
The longest main-thread task from the click to the download, main then this branch:

| Task | main | here | overlay on screen |
|---|---|---|---|
| Kindle EPUB (made on the server; 2.1 to 2.8 s of it is the server) | none | none | none on main; 35 to 43 ms after the click here |
| Word | 121 ms | 60 ms | about 40 ms |
| Submission manuscript | 140 ms | 108 ms | about 40 ms |
| Audio script | 635 ms | 184 ms | about 40 ms |
| Box set | 232 ms | 149 ms | about 40 ms |
| Add a Book (Chicot) | 61 ms | 67 ms | 13 ms |

So the Kindle export never held the page: for 2 to 3 s it showed only the button's words. The three checks in the export
screen are short and stay off the overlay (a follow-up splits them if a longer book needs it): Validate 225 to 267 ms
(one task), Accessibility 138 to 160 ms, Print preflight 38 to 52 ms; Markdown and HTML at most 84 ms. The print
preview's first build and the print interior view's pagination are not measured here. The print bake (`pivBakeAcross`)
runs behind an open print view, which stays usable and redraws when it lands.
- **Not converted, on purpose**: the sidebar's section completion meters (`#progressBlock`), the Goals room's meters and
  calendar, History's change bars and the book viewer's page scrubber are readouts of the book's own numbers or a
  control, not a task the writer waits on; a bobbing boat beside the writing would be motion that never ends (WCAG
  2.2.2 asks for a way to stop it). The toasts' small `loader` icon stays: "Reading <file>…" for a PDF (the import's
  overlay and its bar are up for the same work) and "JSZip is still loading — try again in a moment" (a refusal that
  nothing started, not a task under way).

## Studio: carets when two writers edit one chapter (the caret keeper)

When another writer's change rebuilds the paragraph a writer's caret is in (a paragraph made a heading, Enter before
the caret, a join with the block above, an undo of one of those), y-tiptap deletes the characters the caret hangs on
and writes the same text back as new Yjs items; its own answer for the caret is then a guess, and the caret jumps
away: to the end of the paragraph (heading, its undo, join, a server-shaped heading) or into the line before (split,
Beuk's Enter), as main's two-tab run shows. `studio/src/editor/caretKeeper.ts` (the `CaretKeeper` extension, wired
into every chapter editor right after Collaboration in `createEditor.ts`) keeps it:

- **What it does.** Just before each remote Yjs transaction it notes the caret (and a range's two ends) as a Yjs
  relative position plus up to 24 letters either side; the note walks the chapter's blocks up to the caret's.
  Just after, if the transaction touched its own chapter: if the character the caret hung on survived, Yjs's own
  answer is used (`alive`); if it died, the keeper looks only in the text that transaction wrote for the same words
  and puts the caret between them (`found`). Its own edits, undo and redo, the
  position-migration clears and changes to other chapters are ignored. The result of each change it handles is in
  `editor.storage.caretKeeper.last` (`{ outcome, moved, ms, searched }`).
- **What it does not do.** It stores nothing and sends nothing: the book's bytes are the same with and without it.
  It never invents a position: when the words are gone (a real deletion) the outcome is `lost` and y-tiptap's
  answer stands. Its matching rule: the words before and after the caret both found in full, or one side found
  in full and not empty while the other matches only up to the start or end of the written text (a split or a
  join at the caret); one letter at an edge of the written text is never enough. During an IME composition it
  does nothing (`composing`). It never throws into Yjs's transaction events (a throw there would stop the book
  syncing and saving), and a throw in another listener of those events cannot leave it stuck (it drops what it
  holds on `afterAllTransactions`).
- **A side effect: each keeper move is an undo boundary.** The keeper's selection-only dispatch comes right after
  y-tiptap rendered the remote change (marked not for history), and y-tiptap's view update then calls the
  UndoManager's `stopCapturing`: the letters the writer typed before the move and after it are separate undo
  steps. OBSERVED in `caret-keeper.test.ts` (one call in B during A's heading with the keeper, none without).
- **What it reads of y-tiptap:** `absolutePositionToRelativePosition`, `relativePositionToAbsolutePosition`
  and the sync binding (`ySyncPluginKey` state: `binding.mapping`).
- **y-tiptap stays 3.0.10, with the position-migration hold** (`positionMigrations.ts`, whose header holds the
  evidence; bisect of 2026-11-26). Every y-tiptap from 3.1.0 through 3.3.1 lets one undo of a toolbar edit move a
  writer's character (`test/insert.test.ts`, 4 reds), because of Yjs 13.6.33's UndoManager
  ([yjs#823](https://github.com/yjs/yjs/issues/823); #811 and #806 inferred to be the same family; the fix PR
  [yjs#810](https://github.com/yjs/yjs/pull/810) is unmerged). y-tiptap up to 3.0.12 masked it by rewriting
  the edited paragraph with fresh items. 3.0.11 and 3.0.12 give undo-caret reds with the hold. Of the versions
  tested (3.0.10–3.3.1) only 3.0.10 is green on insert, undo-storm, undo-caret and dedupe. 3.0.10 writes
  migration records; the hold keeps them out of the book.
- **The rule: y-tiptap stays pinned exactly.** A candidate y-tiptap is taken only when `test/insert.test.ts`,
  `test/undo-storm.test.ts`, `test/undo-caret.test.ts`, the `caret-keeper*.test.ts` suites, the keystroke
  rescue's `test/rescue-core.test.ts`, `test/keystroke-rescue.test.ts`, `test/keystroke-rescue-controls.test.ts`,
  `test/keystroke-rescue-hard.test.ts` and `test/keystroke-rescue-ui.test.tsx`, the step writer's
  `test/step-writer.test.ts`, `test/step-writer-probes.test.ts` and `test/step-writer-equivalence.test.ts` (the
  writer wraps `_prosemirrorChanged` and relies on 3.0.10's `syncedDoc`, mapping semantics, one XmlText per text
  run and `updateYFragment`'s equality pass), and `E2E_ONLY=caret node e2e/book.mjs` are green on it, before
  merge. Watch yjs#810.
- **Measured.** jsdom (`caret-keeper-hard.test.ts`): one server rewrite of a 63,130-character, 400-paragraph
  chapter, keeper 1.15–3.63 ms of a 10.54–27.54 ms `applyUpdate` (the test asserts under half); 200 keystrokes
  300 paragraphs away, 200 results, all `alive`, nothing searched, 2.22–11.73 ms in all; the same with B's caret in
  the last of 401 paragraphs (the note walks every block before it), 11.54 and 12.45 ms in all in two runs whose
  caret-at-the-top case took 3.81 and 2.22 ms; 100 heading + undo cycles, B's doc 1,957 bytes with and without
  the keeper, every migration map empty. Chromium, two tabs (`E2E_ONLY=caret`, five runs): the same rewrite of
  63,123 characters, keeper 2.4–2.9 ms, against 37.9–52.9 ms from A's write to B's editor showing it (5–7%) and
  against 15.5–18.8 ms for B's own apply of it (15–18%); the last run, 2.50 ms of 37.90 ms and of 15.80 ms. Of
  the two-tab cases, the build without the keeper (and main, 79026c7) moved the caret in nine:
  split before the caret, heading, join, heading then undo, split then join, Beuk's Enter (a blank line), a
  server-shaped heading, and typing through a heading or a split then join; with the keeper all but one stay
  (0A's runs; the one, "typing through a split then join", is green with the keystroke rescue below).
- **The keystroke rescue (Agora Part 0, item 9, 2026-11-27): a letter typed at the moment of a rebuild.** This
  was 0A's known red (V's ruling, 2026-11-26).
  - *The problem.* y-tiptap 3.0.10 writes a join, or a paragraph turned into a heading, as *delete the old block,
    insert a new one*; a letter typed into the old block at that moment goes into its Yjs text, and Yjs drops an
    insert into a parent another writer deleted concurrently. OBSERVED (Chromium, two real tabs, 4 of 4 runs in
    0A): B's "n" keydown and A's join fell in the same millisecond, both tabs then read "broabcdefghijklmwn …
    dog.opqrstuvwx" (the "n" gone from both, the keeper `lost`, the next letters at the block's end). A split is a
    different shape: y-tiptap trims the first half in place and writes the second half as a new block, so the
    letter stays alive at the end of the first half, away from its words, and the next letters follow it there
    (OBSERVED, jsdom: "The nxyz⏎broabcwn"). Main had the same exposure without the keeper (DERIVED: same editor,
    same Yjs).
  - *What it does.* `studio/src/editor/rescueCore.ts` (`planRescue`, pure Yjs) and `rescueEditor.ts`
    (`rescueAfter`, `flushRescue`), run by the caret keeper's extension right after the keeper, on every
    transaction that touched the chapter and is not this editor's own (its binding's write or its UndoManager's
    undo / redo): the other tab's changes, and also local transactions of other origins (y-indexeddb applying
    stored updates, `BLOB_ORIGIN`, programmatic writes), which carry no incoming bytes and so give a harmless
    `unknown` report when they delete own letters. One that deleted nothing is skipped first. It looks only at this
    editor's own letters (`ContentString` items whose client id is `doc.clientID`):
    - *dead*: deleted in this transaction because a block above them was deleted in it;
    - *stranded*: alive after it while the letters on both sides of them were deleted in it (the split).
    - *The knowledge gate (dead letters).* A dead letter is put back only when the incoming update's delete set
      does not name it: a letter the sending document never had cannot be in it. The bytes come through the one
      apply function, `applyRemoteUpdate` (`rescueCore.ts`, used by `store.ts` for every message on the tab
      relay, the BroadcastChannel); the delete set is sorted and merged before the lookup. Named: `vetoed` (the
      other writer had them). No bytes: nothing is done (`unknown`). Not every other tab's update comes that way:
      y-indexeddb's `storeState` / `fetchUpdates` (run when its update store reaches 500 entries, and by
      `store.ts`'s own compaction, `collect()`) applies the updates other tabs stored with a plain `Y.applyUpdate`,
      no bytes kept: a deletion that reaches this tab only that way is `unknown`, nothing is put back and nobody
      is told. The gate stays safe (no bytes, no write). A stranded letter needs no gate (DERIVED: a deletion of a
      stretch deletes every item of it the deleter has). That holds for y-tiptap writers, whose `updateYText`
      writes one contiguous diff per text (`@tiptap/y-tiptap` dist/index.js, about lines 880-890); it is not
      shown for a writer that edits the Yjs document directly (Part 1).
    - *The placement rule.* The words around the letters as the other writer could have seen them (this writer's
      affected letters left out, 24 letters each side) must be found in the text the transaction wrote, by the
      keeper's own rule (`findInText`); several matches: the nearest to where the caret was (`nearestOf`). The
      change already holds the letters: nothing done (`carried`). Not found: a stranded letter stays where Yjs
      left it (`stayed`), a dead one is not written (`unplaced`), except:
    - *The C3 paragraph (V's ruling).* Letters typed into a chapter block the other tab deleted whole, never having
      seen them, whose words are found nowhere, come back as a paragraph of their own where the deleted block
      stood, in document order when several were deleted at once (`restored`).
    - *One write, in the writer's undo.* Dead letters inserted at the place (with the marks of the place), stranded
      ones moved there, C3 paragraphs inserted, all as ONE ProseMirror transaction in this writer's own editor,
      with no history meta: it is the writer's own edit, reaches the other tab as an ordinary change, and joins
      the writer's current undo step (OBSERVED, `keystroke-rescue.test.ts`: one undo takes the rescued "n" with
      the "xyz" typed after it; "abc", typed before the remote change, stays).
    - *The caret.* If the caret stood right after the letters (the keeper's note hangs on the run's last letter),
      it is put right after them again, so the next keystroke follows them.
    - *The IME wait.* During a composition nothing is written: the plan is made at once (the dead letters' text
      must be read inside `afterTransaction`, before Yjs collects it), kept on the view with every place as a
      `Y.RelativePosition` and every moved letter by its Yjs id, and written on the next turn after the
      composition ends (`setTimeout(0)`, from `compositionend` or the plugin view's update; never a dispatch from
      inside ProseMirror's update). A text place (an insert or a move) whose character (the relative position's
      `item`) is no longer alive, or that no longer resolves to a live text, is not written (`unplaced` /
      `stayed`): Yjs would resolve a deleted character to where it stood among the live letters, a position the
      words no longer give. Not covered: a waiting C3 paragraph hangs on the live block before it and is resolved
      outside that check, so if that block is deleted during the composition the paragraph is written at the
      slid index (not tested; a stated limit). Faked in
      jsdom (`view.composing`); no real IME tried.
    - *The report.* `editor.storage.caretKeeper.rescue` (the last one) and the extension's `onRescue` option, one
      per remote change that killed or stranded own letters: `{ rescued, moved, restored, carried, vetoed,
      unplaced, unknown, uncounted, stayed, caret, ms }` (counts in code points; `ms` is planning plus the write,
      not the IME wait).
  - *What it never does.* It only ever writes characters read from this editor's **own** deleted or stranded
    `ContentString` items, never another writer's, never a character that was not typed (no separator, no space),
    never at a position the words do not give, except the C3 ruling's paragraph. It stores nothing and sends
    nothing but its one ordinary edit; it never throws into Yjs's transaction events (its own try, after the
    keeper's; a throw in one waiting plan costs no other plan its write or report); it writes nothing during an
    IME composition.
  - *The notice.* The letters the writer is told about are `vetoed + unplaced` (`lettersLost`): once per report, a
    quiet Info toast with the exact count (`rescueNotice.ts`, `ChapterEditor.tsx`; strings `rescue.lost` /
    `rescue.lostPlural`, the 12 other languages unsigned drafts in `docs/strings-pending-signoff.md` §6). A vetoed
    run is told only when its words stand in the change without it (C2) or all its words went too (C1).
    Everything else is `uncounted` and nothing is told:
    - some of the run's words stand in what the change wrote and the letters do not stand where those words are
      (part kept, part not): no exact count;
    - ruling R6b: a block made only of the writer's own letters (items whose client id is this session's
      `doc.clientID`) that the other tab deletes outright or rebuilds. R6b's behaviour stands; its stated premise
      ("own" includes content created by opening the book) was wrong, and ruling R6c corrects it (DERIVED by the
      final review from `store.ts`): a book REOPENED from the device keeps its items' original client ids
      (`openGeneration` loads the y-indexeddb updates into a new `Y.Doc`), so there "own" letters are letters
      this session wrote. Only the import paths write a whole book under this session's id (`importBook` in
      `importToDevice`, and `importLegacyOnce`). So, for V's word: (a) R6b also silences letters really typed into
      a reopened book; (b) in a session that IMPORTED the book, C1 / C2 can tell "N letters you typed…" about
      imported letters. A possible later fix, not built: an import watermark (this session's clock after the
      import), so that only own items written after it count as typed.
      Under model v3 (Agora Part 0B) this list of import paths does NOT gain the migration. Ruling R1 (the plan's
      revision item 4, option a): `migrateGeneration` imports into a staging generation, persists it, then opens that
      generation again from the device into fresh docs and exports those for the word-for-word check. The migrating
      session therefore never holds the book's text under its own client id, and no migrated book has a session in
      which C1 / C2 could tell "N letters you typed…" about letters the writer did not type. The paths that do write a
      whole book under this session's id are still `importBook` in `importToDevice` and `importLegacyOnce`.
    So the notice is exact but not complete.
  - *Stated limits.*
    - **A relay that held the letter.** The gate is sound, not complete: bytes from a document that held the letter
      when the deletion reached it (a relay, or a full diff made after it absorbed the letter) name it, and it is
      not put back (`keystroke-rescue-controls.test.ts`: the relay case, B told 1). Not exact on the tab relay
      either, though there a tab's message is usually its own edit as it happened: the relay posts every
      update a tab's doc emits that did not come from the channel, which includes what it applied from
      y-indexeddb (DERIVED: `store.ts` `relay`, origin `!== this.channel`), and it answers a new tab's hello with
      a full diff (`Y.encodeStateAsUpdate(ydoc, sv)`); either can name a letter the sender absorbed. Not exact on
      Part 1's Hocuspocus, which broadcasts its own re-encoding (Part 1 needs the server-side complement, not
      built). Under model v3 the tab relay carries one doc per message: `store.ts` calls `applyRemoteUpdate` once per
      received message, on the one doc the message's `d` names (the spine or one chapter's body), with that
      message's own bytes and the channel as origin. The rescue reads the bytes for the doc its editor is bound to,
      which is a body doc, so bytes that were re-encoded, merged across docs or applied to another doc would leave it
      `unknown` (nothing rescued, nobody told) with no test going red. Two guards keep it so: `rescue-core.test.ts`
      (`store.ts` has no `Y.applyUpdate(` and exactly one `applyRemoteUpdate(`) and the check in `cloud.ts` that a
      relay origin is a `BroadcastChannel`. A removed chapter no longer touches a body doc, and a body is a root
      fragment, so the keeper's and the rescue's `frag._item?.deleted` tests are always false there (harmless).
    - **Updates applied without bytes.** Another tab's deletion that reaches this tab only through y-indexeddb's
      `fetchUpdates` (above) is `unknown`: nothing is put back and the writer is not told. Local transactions of
      other origins (y-indexeddb, `BLOB_ORIGIN`, programmatic writes) that delete own letters give `unknown`
      reports too, which write and tell nothing.
    - **An IME plan that never flushes.** A waiting plan is dropped if the view is destroyed (`dropRescue`), and
      is never written if neither an editor update nor a `compositionend` follows: those letters are lost and the
      writer is not told. At the flush, a text place whose character (the relative position's `item`) is no
      longer alive gives no position: its letters are `unplaced` and told (`keystroke-rescue-hard.test.ts`). A
      waiting C3 paragraph is not covered by that check (see the IME bullet above).
    - **Full diffs both ways.** Two documents that catch up by full diffs each way: the second diff names the
      first writer's letter, so it is lost, and not told (`uncounted`; the controls' "BOTH as full diffs").
    - **Long runs checked at their two ends.** Whether a run is `carried` is judged from its ends with the words
      beside them (24 letters each), not letter by letter: a vetoed run's first and last 24 letters, a dead run's
      last 24 before the words after it. A change that holds those ends but not the middle of a run longer than
      that counts it carried (DERIVED from `rescueCore.ts`; no test drives it).
    - **An undo of a rebuild (landing step 3).** A makes the paragraph a heading, B types "XYZ" in it (A receives
      it), A undoes the heading: the undo deletes A's heading and B's "XYZ" with it. A had the letters, so the
      gate says vetoed: lost, B told 3 (the controls' "LIMIT until landing step 3"). Only the undoer knows its
      transaction was an undo; the undoer-side rule is designed, not built.
    - **Two rebuilds of one paragraph.** Both tabs turn the same paragraph into a heading at once: each deletes it
      and inserts its own heading, and the book holds the paragraph twice. Not the rescue's (no typing involved;
      main has it with two tabs, DERIVED); a Part 1 risk of its own, not designed. Also untested: a place rebuilt
      again while an IME plan waits (it goes `unplaced` / `stayed` by the rule above).
    - Not touched: the Yjs UndoManager bug (yjs#823) above.
  - *Measured.*
    - jsdom (`keystroke-rescue-hard.test.ts`, printed, not asserted; Task 5's runs on the Legion): 200 remote
      keystrokes 400 paragraphs away, 0 rescue reports; one whole-chapter rewrite of a 65,131-character chapter
      with "n" in flight, B's rescue (its own write included) 3.65–6.28 ms in four runs against 13.36–19.62 ms for
      B's apply of the rewrite; A's side of it (carried 64,723, vetoed 0) 21.58–31.94 ms.
    - Chromium, two real tabs (`E2E_ONLY=caret`, three runs on 2026-11-27, every check passing in each): "typing
      through a split then join" passes in all three, B's "n" keydown in the same millisecond as A's join each
      time, B's rescue report `rescued 1, moved 0, vetoed 0, unplaced 0, caret true` (carried 6; 1.10, 0.70 and
      0.70 ms). "Typing through a heading" passes too, but no own letter of B's was lost there in any run (report
      `rescued 0, carried 7`: A's heading already held the 7 letters, B's nearest keystroke 14–17 ms away), so that
      case did not exercise the rescue in the browser. The e2e prints each case's reports (`book.mjs`
      `rescueSays`).

## Export archive storage (M2)

Bytes are files, metadata is Postgres (`exports` table: format, optional
platform preset label, filename, byte size, **SHA-256**, timestamps).
On disk:

```
EXPORT_DIR/            (Compose: the `exportdata` volume at /data/exports)
  <user_id>/
    <export_id>        (the raw bytes, no extension — served per metadata)
```

Deleting an export removes both the row and the file. Deleting a
manuscript keeps its exports (the link is set null) — the archive is the
user's permanent copy, the manuscript is the working document.

## Store-ready EPUB on the server (Step 3 part 3)

`POST /api/epub` builds the store-ready EPUB with the studio's own EPUB
code, lifted from `client/index.html` (`src/book/epub/closure.ts`, list
`EPUB_CLOSURE`) and run in a `node:vm` context inside a worker thread
that sees no environment variables but the temp-directory ones (no secrets). Body: `{ manuscriptId }` or
`{ book }`, plus optional `platform` and `lang`. Signed in only; paused
after the trial (`export.epub`, 402). The book is held to
`MANUSCRIPT_MAX_BYTES` counted with its pictures back in, before they
are filled in (413). Settings:

- `EPUB_MAX_CONCURRENT` (default 1): builds at once.
- `EPUB_MAX_QUEUED` (default 4): builds waiting; beyond that 503 with
  `Retry-After`. One writer has one build running or waiting at most (429).
- `EPUB_WORKER_HEAP_MB` (default 512): heap cap of each build's worker
  (over it: 413).
- `JOB_TIMEOUT_MS` (default 2 minutes) also stops a build (503).
- `EPUB_WARM_AT_START` (default on, `0` = off): lift the studio's code in
  the background at start-up so the first export does not wait for it.

The runtime image carries `typescript` for that lift (a build-time
extraction is a noted follow-up).

## Cover wrap on the server (Step 3 part 4)

`POST /api/wrap` paints the cover wrap (paperback wrap, case laminate or
dust jacket) with the studio's own wrap painter, lifted from
`client/index.html` (`src/book/wrap/closure.ts`, list `WRAP_CLOSURE`) and
run in a `node:vm` context inside a worker thread against an
`@napi-rs/canvas` canvas. Body: `{ manuscriptId, kind }` or
`{ book, kind }`, `kind` being `pdf` or `jpg`, plus optional `lang`. It
answers the 300-DPI JPEG, or that JPEG on a PDF page of exactly the
wrap's size, named the way the studio names its download. Signed in
only; paused after the trial (`export.wrap`, 402). The book is held to
`MANUSCRIPT_MAX_BYTES` with its pictures counted back in (413). A wrap
that cannot be painted as the book stands (no made cover, over 40 MP,
a picture it uses that is missing, too large, not a JPEG/PNG/WebP/GIF
or plain SVG, or badly named) is a 422 naming the problem and the pictures. Settings:

- `WRAP_MAX_CONCURRENT` (default 1): renders at once.
- `WRAP_MAX_QUEUED` (default 4): renders waiting; beyond that 503 with
  `Retry-After`. One writer has one wrap rendering or waiting at most (429).
- `WRAP_WORKER_HEAP_MB` (default 512): heap cap of each render's worker
  (over it: 413). The canvas itself lives in native memory, outside this
  cap, which is why renders go one at a time.
- `JOB_TIMEOUT_MS` (default 2 minutes) also stops a render (503).

## Jobs (M5) — server EPUBCheck + PDF/X

The two capabilities the browser build honestly defers — real
EPUBCheck validation and true PDF/X conversion — run here as
background **jobs** over exports already in the user's archive
(`jobs` table: owner, kind, source export, status
`queued → running → done|failed`, parsed result JSON, optional
artifact export, timestamps). Creating a job validates ownership and
format (someone else's export → 404; an `epubcheck` job needs an
`epub` export, a `pdfx` job a `print-html` one → 400) and returns
immediately; a simple in-process worker drains the queue **one job
at a time** (one Hetzner box; the tools are heavy) with a per-step
timeout — an overrun is killed, process group and all, and fails
with the timeout stated: `JOB_TIMEOUT_MS` (default 2 minutes) for
EPUBCheck and for the pdfx job's renderer request, and
`PDFX_TIMEOUT_MS` (default 30 minutes) for the pdfx job's Ghostscript
step, all its runs together. Measured on the bundled sample (2026-10-25, compose project
`beuk-print`): before the press fixes below, Ghostscript flattened 70
of the 81 pages to 300 ppi page pictures (PDF/X-1a forbids
transparency), which took 408 s on its own on that (busy) host; with
the print interior free of transparency the whole job — render,
convert, read back, measure ink — took 65 s for 73 pages. 30 minutes
is an operational allowance for longer, picture-heavier books, not a
measured limit. On boot,
jobs a dead process left `running` are failed honestly and `queued`
ones are picked up again.

### PDF/X on long books (page runs)

The simulation's load test found that a 250,000-word book never got a
PDF/X file: the job failed with "Ghostscript exited with code null".
Reproduced on a disposable stack with *Twenty Years After* (241,642
words, 873 pages at 6 × 9): GPL Ghostscript 10.00.0 grew to 6.0 GB
resident and the kernel's out-of-memory killer stopped it (`dmesg`:
`Out of memory: Killed process … (gs) … anon-rss:6039076kB`). Node
reports a process killed by a signal as exit code `null`, and the job
said nothing more.

Why it needs that much: when pdfwrite converts a PDF's colour to CMYK,
Ghostscript 10.00.0 keeps memory for every page it reads, and how much
follows the size of the CMYK profile — about 1.5 MB a page with its own
187 KB `default_cmyk.icc`, about 21 MB a page with the 2.7 MB SWOP press
profile the tools image uses (measured on the same file: 50 pages
1.1 GB, 100 pages 2.2 GB, 200 pages 3.2 GB peak; the same 200 pages
from a PostScript file that sets its page size once stay under 50 MB;
the same PostScript calling `setpagedevice` on every page, as a PDF
interpreter does, grew about 5 MB a page). The memory is only returned
when the process exits. `-dNOOUTERSAVE`, `-dFIXEDMEDIA`,
`-dNOTRANSPARENCY`, `-dOverrideICC`, `-dNOCACHE` and
`-dICCProfileCacheSize=0` did not change it (50 pages: 1.1 GB each);
the deprecated legacy PDF interpreter still grew (859 MB for 50 pages).

So a book longer than `PDFX_CHUNK_PAGES` (default 40) is converted in
runs of that many pages (`-dFirstPage`/`-dLastPage`, the same PDF/X
arguments as before), each its own process, and the parts are joined
in one last pass with `-sColorConversionStrategy=LeaveColorUnchanged`
(their colour is already CMYK; that pass measured 45 MB for 200 pages).
The ink measurement rasters the same page runs, so the scratch space
holds one run's rasters instead of the whole book's. Shorter books still
take one run. The job result's `conversion` says how it went (`parts`,
`chunkPages`, `partMs`, `joinMs`, `totalMs`).

Measured on the sim stack (2026-10-27, a host shared with a dozen other
test containers): the 873-page volume converted in 22 runs + the join,
Ghostscript 648 s (runs 370 s, join 278 s), whole job 942 s including
the renderer and the ink raster; Ghostscript's peak resident memory
707 MB (was 6.0 GB and killed). The file reads as PDF/X-1a:2001 with
its OutputIntent (CGATS TR 003), 873 pages, every font embedded, no RGB
left, all 41,976 text shows in black ink only, highest total ink 100 %.
Rastered at 72 dpi against a one-run conversion of the same 200 input
pages, 3 of 13 sampled pages were byte-identical and 10 differed in 23
to 101 of their 1.1 million raster bytes.

When Ghostscript is killed by a signal the job now says so, with the
pages it was on: "Ghostscript was killed by SIGKILL while converting
pages 41–80 of 873 … on Linux that is how the kernel stops a process
when the server runs out of memory … a smaller value [of
PDFX_CHUNK_PAGES] needs less memory."

### Beuk's own press writer (`PDFX_ENGINE=beuk`)

`src/press/` turns the renderer's PDF into PDF/X-1a:2001 without
Ghostscript. `PDFX_ENGINE` chooses: `ghostscript` (the default, the path
described above, unchanged) or `beuk`. It has no native part and adds no
dependency.

It rebuilds each page from what the page uses and nothing else. Exact
greys and black become DeviceGray (black ink only); every other colour,
in page content, drawings, patterns, gradients, palettes, pictures and
inline pictures, goes sRGB → press profile, relative colorimetric with
black point compensation, which is what the Ghostscript recipe does
(measured on 72 probe colours). Fonts are copied as embedded, `ToUnicode`
and `/ActualText` included. Links, structure, metadata and transparency
groups whose parts are all opaque are left out. The output intent and its
keys are the ones `tools/PDFX_def.ps` states.

**What it does not know, it refuses.** Operators, dictionary keys, colour
spaces, filters and font kinds are allowlisted: anything else stops the
page with a plain reason. Refused so far: live transparency (constant
alpha, blend modes, soft masks, pictures with soft edges), repeating and
conic gradients, Lab and spot colours, JPEG 2000, fonts that are not
embedded. Only the refused pages go through Ghostscript
(`runPdfxPages`, the same PDF/X arguments plus `-sPageList`) and are taken
into the same file. The job result says which:
`conversion.ghostscriptPages: [{page, reason}]`. A file it cannot read at
all takes the old path whole, with `press.pressWriterRefused` as the
reason. With no `GS_BIN`, a book with a refused page fails and names it.

For those pages Ghostscript's own warnings count: on 10.02.1 a page with a
conic, a repeating or a fading gradient came out with the gradient
*missing*, exit code 0, and only "this file had errors that were repaired
or ignored" on its output. Such a run fails the job instead of delivering
the page. The old path (`PDFX_ENGINE=ghostscript`) does not check this.

**Ink.** The writer adds up C+M+Y+K for each colour and picture sample as
it converts: an upper bound for the page, `press.ink.method: "colours"`,
`dpi: null`. It is not a raster. Pages Ghostscript made are rastered as
before (`dpi` set). Ink is measured, never capped, on either path.

**Process.** `run.ts` forks `child.ts`: no server secrets in its
environment, a 1 GB JavaScript heap cap, killed at `PDFX_TIMEOUT_MS`.

Measured 2026-12-25 on one 4-core cloud host shared with other work,
Ghostscript 10.02.1, both paths from the same rendered PDF, conversion
only (the ink raster is an extra 9.9 s for the novel on the old path and
already inside the figure on the new one):

| book | Ghostscript | press writer | file size |
|---|---|---|---|
| novel, 785 pages, text only | 34.3 s | 2.1 s, 135 MB peak | 6.5 → 5.7 MB |
| novel, 572 pages, text only | 25.6 s | 2.3 s, 113 MB | 4.9 → 4.4 MB |
| 122 pages, two photographs used throughout, bleed | 29.0 s | 9.2 s, 4.6 s of it Ghostscript on 4 pages | 10.9 → 12.1 MB |
| sample book without its paintings, 114 pages | 52.3 s | 43.4 s, 41.3 s of it Ghostscript on 22 pages | 7.3 → 6.5 MB |

(The 648 s above is another host and Ghostscript 10.00.0; it was not
repeated. 20 of the sample's 22 pages went to Ghostscript for the
browser's broken-picture icon, which stood where this copy lacked its
paintings.) So the gain is the text-only and picture book without
transparency; each page with live transparency still costs what it did.

Rastered to CMYK, the sampled pages of the text-only novels are identical
to the rendered PDF (its neutral greys as grey), pixel for pixel, on the
new path; the old path moves single edge pixels (0.2–0.4 % of a page's pixels). Photographs differ from
Ghostscript's by 0.1–0.4 % of full scale on average, and are stored about
1.5 times as large (plain CMYK, where Ghostscript stores YCCK). A page with a turned line in an opaque group, which Ghostscript
flattens to a picture without text, keeps its text. Colours agree with
LittleCMS (`transicc`) within 0.05 % on four profiles.

Checked with `qpdf --check`, `mutool`, `pdffonts`, `src/jobs/pdfinspect.ts`
and the PDF/X-1a rules of the open Ruby gem `preflight` 0.3.0 (no message
on any output; it lists RGB, transparency and missing keys on the inputs).
Those rules are a narrow subset. **No full PDF/X preflight, such as
Acrobat's or callas pdfToolbox, has been run on this writer's files, and
no printer has taken one.** The host could not reach the pinned
`SWOP2006_Coated3v2.icc`, so these figures used Debian's `icc-profiles`
build of the same profile, whose bytes differ. Run a preflight on a real
book, with the pinned profile, before making `beuk` the default.

Admission is capped so one account can't flood that single worker:
a user may hold at most `JOB_MAX_ACTIVE_PER_USER` jobs (default 2)
queued or running at once — the next create answers **429** with the
reason — and the whole server at most `JOB_MAX_QUEUED` (default 20) —
the next answers **503**. Refused requests create no job. The counts
are taken under a Postgres advisory lock, so simultaneous requests
can't both slip past a cap. These caps apply to every job kind (they
share the one worker), EPUBCheck and PDF/X alike.

- **EPUBCheck** runs as `java -Xmx$JAVA_MAX_HEAP -jar $EPUBCHECK_JAR <file> --json <report>`
  (`JAVA_MAX_HEAP` defaults to `512m`; only `<digits>[k|m|g]` is
  accepted, anything else falls back to the default, so the setting
  can't smuggle in other JVM flags). A book that needs more heap fails
  with the JVM's OutOfMemoryError in its result instead of starving
  the box. 512m is an operational default, not a measured EPUBCheck
  requirement — raise it if large books hit it.
  and the JSON report is parsed into counts (fatal / error / warning /
  info / usage) plus the message list (code, severity, message,
  location) stored on the job. A book WITH findings is a `done` job
  whose result says `passed: false` — the job succeeded, the book
  didn't, and the result never blurs the two.
- **PDF/X** first renders the print-html interior to PDF in the
  isolated **renderer** service (below), then runs Ghostscript with
  the PDF/X-1a recipe in `src/jobs/tools.ts` (`-dSAFER`, `-dPDFX`,
  prepress settings, everything converted to DeviceCMYK) fed the
  definition file
  `tools/PDFX_def.ps`, which declares the `GTS_PDFX` OutputIntent and
  embeds the CMYK ICC profile it points at. On success the converted
  PDF is stored back into the user's archive as a new export
  (format `pdfx`, filename `…-pdfx.pdf`, linked to the source's
  manuscript) and the job's `artifactExportId` points at it.
  Ghostscript 9.50+ runs with `-dSAFER` on by default, which refuses
  the definition file's read of its ICC profile (`/invalidfileaccess`,
  observed on Ghostscript 10.00.0), so the job passes
  `--permit-file-read=<that one profile>` — read from the
  `/BeukICCPath` line — and keeps SAFER on for everything else. The
  definition file declares both `GTS_PDFXVersion (PDF/X-1:2001)` and
  `GTS_PDFXConformance (PDF/X-1a:2001)`; without the second key a file
  only claims PDF/X-1:2001.
  Chromium writes the book's links as Link annotations, which PDF/X
  forbids; Ghostscript 10.00.0 then prints "…not permitted in PDF/X,
  reverting to normal PDF output" and exits 0 while the definition file
  has already stamped the PDF/X keys — a file that *claims* PDF/X-1a
  and is not (seen on the sample: its pages lost their TrimBox). The
  job therefore passes `-dShowAnnots=false -dPreserveAnnots=false`
  (links mean nothing on paper), and any such revert notice fails the
  job with Ghostscript's own words instead of archiving the file.
- **PDF/X inspection (Store-ready tie-in).** After conversion the job
  reads the converted file itself (`src/jobs/pdfinspect.ts`, no
  dependencies) and stores the facts on the result as `inspection`:
  page count, the first page's MediaBox/TrimBox/BleedBox in inches,
  the declared `GTS_PDFXVersion` / `GTS_PDFXConformance` and whether a
  `GTS_PDFX` OutputIntent is present, every font with an `embedded`
  flag (a FontDescriptor carrying `/FontFile`, `/FontFile2` or
  `/FontFile3`; Type 3 fonts count as embedded), and how many RGB
  colour references remain. It reports what the file *declares and
  contains* — it is not a PDF/X validator, and anything it cannot read
  stays `null`, never a pass.

**Tool gating is honest, in the M2-billing tradition.** Availability
is checked when the job runs: if EPUBCheck's jar is unset/missing,
or Ghostscript isn't configured/runnable, or the PDF/X definition
file is absent, the job still completes — as **failed**, with
"not configured on this server" and the specifics in its result.
No pass is ever fabricated, no result is ever invented; a tool that
runs is believed exactly as far as its own output (Ghostscript must
exit 0 AND leave a non-empty file).

### The renderer sandbox (print-html → PDF)

A print interior is **user-supplied HTML**, so the browser that
prints it never runs in the app container (which holds
`DATABASE_URL`, the Stripe keys, and the export/backup volumes, and
can reach the database). It runs in its own service, `renderer`
(`deploy/renderer/`: `node:24-slim` + Debian's `chromium` +
`puppeteer-core`, nothing else), wired in by the tools overlay. The
app POSTs the HTML to `RENDERER_URL` (`http://renderer:3100/render`)
and gets the PDF back. Container fences (`deploy/docker-compose.tools.yml`):

- its only network is `render`, declared `internal: true` and shared
  with the app alone — no route off the host, and the database is not
  on it;
- no volumes; read-only root filesystem with a 512 MB tmpfs `/tmp`;
- `cap_drop: [ALL]`, `no-new-privileges`, runs as `node`;
- `mem_limit` 1536m, `cpus` 1.5, `pids_limit` 256;
- no secrets in its environment.

A print document that carries `<meta name="beuk-typeset">` is set by Beuk's own
typesetting engine before it is printed: see `docs/typesetting-engine.md`.

In-browser fences (`deploy/renderer/server.mjs`): every request the
page makes is intercepted and aborted except the one navigation that
delivers the document itself (`data:` URIs — the interior's images
and uploaded fonts — never touch the network); the document is served
with a CSP that forbids scripts, frames, objects and connections;
JavaScript is disabled (the studio's `buildPrintHtml` emits CSS and
markup only); Chromium's resolver maps every host to NOTFOUND and all
traffic goes to a dead proxy; each job gets a fresh browser and
profile in tmpfs, a hard timeout (`RENDER_TIMEOUT_MS`, default 90 s,
then SIGKILL; a document that asks for the typesetting engine may take
twice that more, `RENDER_TYPESET_GRACE`: 180 s for the engine to set the
book, print it and see that it came out as set, 108 of them at most for
the setting (`RENDER_TYPESET_SHARE`). If it gives way, the plain print
still has the whole 90 s and what the engine did not use; if the print
holds, the set book has all that is left to be finished in. 270 s in all. The app waits `JOB_TIMEOUT_MS`,
default 120 s, and 2.4 times that, 288 s, for such a document: keep that
above the renderer's and below 300 s, where Node's fetch stops waiting), an input cap (`RENDER_MAX_BYTES`, defaults to
`EXPORT_MAX_BYTES`), and one render at a time. Chromium runs with
`--no-sandbox` because its own sandbox needs user namespaces or a
setuid helper, which Docker's default seccomp profile plus
`cap_drop: ALL` forbid — the container is the sandbox boundary. The
print parameters match the old in-app `--print-to-pdf` call
(`printBackground` and `preferCSSPageSize` on, tagged PDF, no
header/footer).

One residual, stated plainly: the renderer **container** can open a
TCP connection to `app:3000` on the shared internal network (the same
public API Caddy already serves). The browser inside it cannot — the
interception, resolver and proxy fences stop it, and the proof below
checks exactly that.

`HTML_PDF_BIN` (Chromium inside the app container) is **retired**: if
it is still set and `RENDERER_URL` is not, pdfx jobs fail as "not
configured" and the message says `HTML_PDF_BIN` is ignored and why.

**Prove it:** `./deploy/renderer-attack.sh` builds an isolated copy of
the tools stack (own compose project and image names, no Caddy, no
host ports), plants canary secrets in the app's environment and
canary files on its volumes, submits `deploy/renderer-attack/attack-print.html`
(iframes/objects/images/CSS imports/scripts aimed at
`file:///proc/1/environ`, `/data/exports`, `/data/backups`,
`http://db:5432`, `http://app:3000/api/health`, the renderer's own
port, cloud metadata and `https://example.com`) plus a legitimate
interior through the real API, extracts the PDFs' text with
`pdftotext`, and fails on any leak. It also checks the renderer
container's env, mounts, capabilities and network reach, and renders
the same hostile page the old way as a control, to show the fixture
does catch a leak when one is possible. `STUDIO_HTML=<file>` also
renders a real studio interior; `KEEP=1` leaves the stack up.

**Production setup (on the Hetzner box, once):**

1. Use the tools overlay (`deploy/install.sh` does): it extends the
   app image with a JRE, Ghostscript and ICC profiles, and builds and
   starts the isolated `renderer` service. The stock Compose image
   deliberately does not carry them.
2. Download the EPUBCheck release zip from
   <https://github.com/w3c/epubcheck/releases>, unpack it somewhere
   the app can read, and set `EPUBCHECK_JAR` to its `epubcheck.jar`
   (mount the directory into the app container if it lives on the
   host; `JAVA_BIN` only if `java` isn't on the PATH).
3. Set `GS_BIN=/usr/bin/gs` in `.env`.
4. `RENDERER_URL` points the pdfx job at the renderer service (the
   tools overlay sets `http://renderer:3100/render` for you). Do not
   install Chromium into the app image instead — see the renderer
   sandbox above.
5. **ICC profile (installed by the tools overlay):**
   `deploy/Dockerfile.tools` downloads IDEAlliance's
   `SWOP2006_Coated3v2.icc` from the ICC Profile Registry
   (<https://registry.color.org/profile-registry/SWOP2006_Coated3v2>) to
   `/usr/share/color/icc/beuk/` and refuses any bytes but sha256
   `27dc90db…15e3b` (its ICC profile ID equals the registry's,
   `f7b89b04…a98`). `tools/PDFX_def.ps` embeds it as the OutputIntent's
   DestOutputProfile with `OutputConditionIdentifier (CGATS TR 003)` and
   `RegistryName (http://www.color.org)` — the registry's reference name
   for "SWOP proofing and printing on U.S. Grade 3 coated publication
   paper" (<https://registry.color.org/cmyk-registry/cgats_tr_003>).
   **Why this one:** IngramSpark's File Creation Guide requires
   PDF/X-1a:2001 or PDF/X-3:2002 and total ink ≤ 240% but names no press
   condition; KDP asks for CMYK and names none either; the only named
   profile found is second-hand (a forum quote of IngramSpark's FAQ:
   "U.S. Web Coated (SWOP) v2"), and Adobe's licence forbids bundling that
   one with software. The IDEAlliance profile is the redistributable US
   SWOP profile ("may be used, embedded, exchanged, and shared without
   restriction"; not altered or sold) — attribution in
   `tools/icc/LICENSE-SWOP2006_Coated3v2.txt`, copied into the image.
   Housekeeping's `jobs.pdfx.icc-profile-matches-def` check verifies the
   definition file, the installed file's hash and its profile ID agree
   (the file itself only when `GS_BIN` is set or the file is present —
   otherwise its detail says it was not checked). Outside the tools
   image, put that exact file at that path. Debian's `icc-profiles-free`
   has no CMYK press profile, and non-free `icc-profiles` 2.1-2 ships an
   older `SWOP2006_Coated3v2.icc` build whose profile ID does not match
   the registry's, so neither is used.
6. Restart the app. Until steps 1–5 are done, jobs answer with the
   not-configured failure above; the moment they are, the same jobs
   run for real with no code change.

Residual limits, stated plainly. First, the unit tests run the
pipeline around the tools — gating, queueing, admission caps, the
HTTP rendition call, timeouts, report parsing, archive storage, the
PDF/X-revert failure — with stubs wired through the same
`JAVA_BIN`/`GS_BIN`/`RENDERER_URL` settings. The real binaries run in
`deploy/renderer-attack.sh` (EPUBCheck 5.2.1 under `-Xmx`, the
renderer's Chromium, Ghostscript 10.00.0). **Real run through the
renderer service (2026-10-24, compose project `beuk-icc`, tools image
built from `deploy/Dockerfile.tools`):** the bundled sample's 6 × 9 in
print interior (7 571 328 bytes of HTML) went through `POST
/api/jobs/pdfx` and finished `done` in 99 s — 81 pages, MediaBox =
TrimBox = BleedBox = 6 × 9 in, declared `PDF/X-1:2001` +
`PDF/X-1a:2001`, one GTS_PDFX OutputIntent `CGATS TR 003` whose
embedded DestOutputProfile is byte-identical to the pinned profile
(same sha256), both fonts embedded (pdffonts: emb yes), no
annotations, no transparency, no RGB colour spaces, `qpdf --check`
clean, PDF 1.3. An old open-source checker (the `preflight` 0.3.0 Ruby
gem's PDF/X-1a profile) reported 0 issues on it, against 2 418 on the
Chromium PDF and 81 (no TrimBox) on the output of the previous flags,
which had silently reverted to plain PDF. That gem is far narrower than
a commercial preflight (Acrobat, PitStop, callas): **the file is not
independently validated as PDF/X-1a.** That file had four gaps, fixed
on 2026-10-25 (unit `print`) and measured on the same sample through
the real stack (compose project `beuk-print`), before → after:

| | before | after |
|---|---|---|
| pages flattened to pictures (their text no longer text, by pdftotext) | 70 of 81 | **0 of 73** |
| file size | 111 784 531 B | **14 862 220 B** |
| body text colour operator | `0.678 0.659 0.694 0.8 k` (rich black) | **`0 g`** (DeviceGray, K only) |
| text runs on the black plate alone (pdfpress.ts) | — | **3 176 of 3 176** (3 008 at 100 % K, 168 grey tints of 67–88 % K) |
| CMYK conversion through | Ghostscript's built-in `default_cmyk.icc` | **the declared SWOP2006_Coated3v2 profile** |
| fonts (pdffonts) | DejaVu Serif ×2 | **EB Garamond Regular / Italic / SemiBold, Libre Baskerville Regular / Bold**, CID TrueType, embedded |
| highest total ink, 100 dpi CMYK raster | 300.4 % (all 81 pages over 240 %) | **321.2 %** (16 of 73 pages over 240 %: the full-page paintings) |
| PDF/X declarations | X-1:2001 + X-1a:2001, GTS_PDFX `CGATS TR 003` | unchanged |

(The page count fell from 81 to 73 because the interior is now set in
EB Garamond, which sets tighter than DejaVu Serif.) What changed:

- **No transparency in the print interior** (studio, `BEUK:print` in
  `client/index.html`). CSS opacity on kickers, subtitles, captions and
  the contents dots prints as the solid tint it looks like (ink · a +
  page · (1 − a), so 75 % black is `#404040`); inline SVG ornament parts
  with `opacity="…"` get that solid fill; a chapter backdrop (whisper
  strength, fading down the page) is baked — same cover crop, fade and
  strength — onto the page colour as one opaque JPEG; PNG / WebP / GIF
  pictures with see-through pixels are laid onto the page colour; SVG
  pictures that paint with any see-through colour are drawn onto it.
  Body text is pure `#000` (the book's text has no colour setting of
  its own). The Chromium PDF of the sample now carries no `/ca` below 1,
  no soft masks, no blend modes, no transparency groups (counted on
  every job as `press.renderedTransparency`). The EPUB / e-reader look
  is untouched; the print view, the downloaded print HTML and the
  server job all prepare the bakes first (`preparePrintPress()`).
- **Text on the black plate alone.** Chromium writes every colour as
  DeviceRGB, which pdfwrite converts through an ICC transform (rich
  black). Ghostscript leaves DeviceGray as DeviceGray and maps it to
  pure K on CMYK output ("By default, Ghostscript will map DeviceGray
  color spaces to pure K when the output device is CMYK based",
  [Color Management](https://ghostscript.readthedocs.io/en/latest/GhostscriptColorManagement.html)).
  So the job rewrites every *neutral* RGB value (r = g = b) in the
  renderer's content streams as the same DeviceGray value before
  Ghostscript runs (`src/jobs/pdfpress.ts`, an incremental update over
  the untouched original); coloured values are never touched.
  `-dBlackText` was measured and rejected: it forces *all* text to
  black, coloured text included.
- **Conversion through the declared profile.** pdfwrite converts into
  the `default_cmyk.icc` it finds in its ICC directory and ignores
  `-sOutputICCProfile` (measured: with or without `-dOverrideICC`, and
  `-sDefaultCMYKProfile`, `0 0 0 rg` stayed `0.722 0.675 0.671 0.882 k`
  — what LittleCMS gives for sRGB → Ghostscript's own default_cmyk.icc).
  The tools image therefore builds `/usr/share/color/icc/beuk/gs/` —
  Ghostscript's profiles with `default_cmyk.icc` replaced by a
  byte-identical copy of the pinned SWOP file — and the job passes it as
  `-sICCProfilesDir` (`PDFX_ICC_DIR`); the same probe then gave
  `0.71 0.659 0.651 0.996 k`, the SWOP transform. The self-check
  `jobs.pdfx.converts-through-press-profile` fails when Ghostscript is
  configured without that directory.
- **The book's real typefaces.** The renderer image installs the static
  TrueType faces Google Fonts serves for exactly the families, weights
  and styles the studio loads (twenty families, SIL OFL 1.1 with their
  OFL.txt, every file pinned by sha256 in `deploy/renderer/fonts.lock`).
  Static, not the google/fonts repository's variable files: Chromium
  embedded those as Type 3 fonts (measured).
  Noto Serif SC (one weight, 14.8 MB in the image) is there for the Chinese
  and Japanese characters a book quotes; `deploy/renderer/chinese-japanese.conf`
  tells fontconfig that it lacks every sign another installed face has, so
  no other text changes its face. A PDF carries only the letters used.
  Japanese gets the letter forms of mainland China, and bold is made by
  Chromium from the one weight (which the PDF holds as a Type 3 font).
  Noto Sans Symbols, Noto Music and Noto Sans Math (one weight each, 1.1 MB
  together) are there for signs no other installed face has: alchemical,
  astronomical, musical and mathematical ones. `deploy/renderer/signs.conf`
  holds them back in the same way. Both rules keep every face in a paragraph
  that has none of the new signs. In a paragraph that has one, other signs
  may be drawn in its face: Chromium takes a face for the first sign that
  still lacks one, and draws with it all it can (measured on Chromium 159;
  before, a sign without a face left those after it as boxes too).
- **Measured, not assumed** (`press` on every pdfx result): the colour
  in force at every text-showing operator of the converted file
  (`press.text`), the pages that still carry text against the renderer's
  PDF (`press.textPages.flattened`), and total ink — Ghostscript renders
  the converted file to an 8-bit CMYK raster (`pamcmyk32`, at
  `PDFX_INK_DPI`, default 100, anti-aliasing off) and the highest
  per-pixel C+M+Y+K is read (`press.ink`). The Store-ready report shows
  these as two IngramSpark rows (below).

**Total ink is NOT within 240 %.** We found no total-ink limit for
Ghostscript 10.00.0's pdfwrite, and an ink-limited device link
(LittleCMS `linkicc -k 240`, sRGB → SWOP) handed to `-sSourceObjectICC`
was accepted and changed nothing (302.4 % with and without it, on a
raster device as well as on pdfwrite). The SWOP2006_Coated3v2
profile's own limit is 300 %; the measured 321.2 % comes from the
full-page paintings, about 19 points of it from Ghostscript
re-encoding them as JPEG (with lossless Flate image encoding the same
pages measured 302.4 %). The Store-ready total-ink row says so, with
the number. Second, **Ghostscript converts PDF
input**: a pdfx job first renders the archived print-html interior to
PDF in the renderer, then converts that PDF to PDF/X-1a. If the
renderer is not configured, the job fails honestly as "not configured"
before Ghostscript ever runs — raw HTML is never fed to Ghostscript.
Third, **the ICC profile**: Ghostscript (≥ 9.50) runs SAFER by
default, so `PDFX_def.ps` may read its ICC profile only when that file
is explicitly permitted — the job passes `--permit-file-read=` for
exactly the `BeukICCPath` file (without it every pdfx job failed with
`/invalidfileaccess`). If the profile is missing (no tools image),
pdfx jobs fail as "not configured", never a fake pass.

### Facing pages and painted spreads (renderer)

Measured on the renderer's own engine (Chromium 131): `break-before:
left | right | recto | verso` inserts **no blank page** (each is a plain
page break), and nothing a page paints reaches its margins (content is
clipped to the page area; an `@page` background starts at its corner).
So until 2026-10-26 "Chapters open on a recto page" never reached the
print PDF (the print file did not even ask for it — `buildPrintCss()`
was called without the setting), and a plate printed inside the margins.

The renderer now finishes the PDF itself (`deploy/renderer/spreads.mjs`,
pdf-lib 1.17.1, tested in `tests/print-spreads.test.ts` without a browser):

1. The studio marks every print section `id="ps-N"` with the side it must
   start on: `data-start="recto"` for a chapter when chapters open on a
   recto, `data-start="verso"` for a **paired spread** (a chapter with both
   a plate and a backdrop: `spread-sec`).
2. A measuring pass adds hidden links to every section, so Chromium writes
   a named destination for each; its page is read from the PDF.
3. A blank page (`.print-blank`, bare when blanks print bare) goes before
   every section that missed its side. Each section already starts on a
   fresh page, so this moves what follows by exactly one page and reflows
   nothing; the final pass renders with them.
4. Each paired spread's pictures are drawn **beneath** the page content:
   the plate edge to edge on its verso (its in-page copy hidden), and its
   backdrop — baked by the studio at the page's own size (`bd-page`),
   centred like the plate so the halves meet at the gutter — over the
   whole facing recto.

**Plate fit** (BEUK:platefit, `section.plateFit`, present only when set).
A plate either fills its page, cropped to the page's shape (`fill`: the
behaviour above, and what a section without the field keeps, so no book
saved before the field changes its look), or is shown whole (`whole`:
fitted inside the page's margins, centred, never cropped). The studio
chooses for the writer only when a picture is chosen as a plate
(`plateFitFor`): whole when filling the page would cut more than a tenth
of the picture, by its pixel size against the book's trim, and whole when
its size cannot be read. The Fit row beside the plate picker changes it.
A whole plate's figure is `plate-page plate-whole`: the book stylesheet
fits it (`object-fit: contain`) in the same page-area box; the renderer
reads only an exact `<figure class="plate-page"` and so draws nothing
edge to edge for it; and because the renderer's stand-down rule would
hide it when the section's backdrop is stamped, the print file carries
`#ps-N .plate-page.plate-whole img { visibility: visible !important }`
for each such section. The Print Interior View sets it in the margin box
(`piv-plate-whole`); the EPUB's plate page is `plate-full plate-whole`,
the picture held inside the screen both ways; Zen always showed a plate
whole and is unchanged. A whole plate is not art to the page edge, so it
no longer prompts the bleed suggestion.

The **Spread** backdrop strength (`spread`, beside Whisper/Soft/Strong)
is a true double-page spread: full strength across the gutter, thinning
to a trace by the inner margin and gone 1.2 in past it
(`spreadFadeStops`), so the words are never set on the painting. On a
screen (preview, EPUB, Zen) it leans in from the binding edge and is gone
a third of the way across. A chapter backdrop without a plate prints over
the opening's text area only (before, its 1.15 in overhang above the
page area was painted onto the foot of the previous page).

**Across both pages** (BEUK:across, `plateFit: "across"`, 2026-11-26). The
third Fit: one picture opens the chapter across the whole spread, with
nothing split by hand. Its left half fills the plate's page (the verso)
edge to edge; its right half lies under the chapter's opening page (the
recto) as the Spread layer does, with the Spread's fade toward the words.
The book stores the one picture, whole (`plateId`, `plateAlt`). Every crop
happens when the book is drawn, so a new trim crops it again by itself.

- **The value.** `across` is in `PLATE_FITS` in the page (`normalizeSection`,
  `plateFitOf`) and in the server's reader (`src/book/schema.ts`,
  `src/book/read.ts`), and `docs/book-format.md` describes it. A reader that
  predates it drops the value with a `bad-enum` warning, so the plate fills
  its page. That reader also draws any backdrop the chapter had stored. This
  is the accepted degradation: the plate is cropped, and nothing is lost.
- **The one crop.** `acrossCrop(pxW, pxH, trim, bleedIn, rtl)` returns
  `{ crop, verso, recto, ppi }`. It is a centred cover-crop to the open
  spread's shape, (2W + 2b) : (H + 2b). b is the bleed in effect: 0.125 in
  with bleed on, else 0. The sizes are computed multiply-first (`pxW * spreadH > pxH *
  spreadW`, then `floor(pxH * spreadW / spreadH)`), so float rounding never
  drops a pixel, and the crop is clamped to the picture. The verso is half
  the crop's width rounded down and the recto has the rest, so the halves
  never overlap or leave a gap. In a right-to-left book the verso is the
  right half. `ppi` is the crop's width over 2W + 2b. Example: 1,408 × 768
  on 6 × 9 gives a crop of 1,024 × 768 at x = 192, the halves at 192 and
  704, and 85.3 ppi. It is lifted into the studio's closure (`acrossCrop`),
  and print, the preview, printPlacements and the settings' note all use
  it. Nothing else cuts.
- **Print: baked halves through the press cache.** `printAcrossHalves(section)`
  bakes the two halves once and keeps them in the press cache, under
  `printAcrossKey`: `across|WxH|bleed B|ltr or rtl|inside I|src`. That is
  the source, the trim, the bleed, the direction, and the gutter margin the
  fade is measured from. One bake is in flight per key. A failure is
  recorded and tried again next time. `preparePrintPress` bakes every
  across chapter.
  - Each half goes on a canvas the size of its page plus that page's bleed,
    at the picture's own ppi clamped to 150–300, onto white. The halves are
    JPEG 0.92.
  - The verso half is not faded. The recto half carries
    `spreadFadeStops(W + b, inside)` from the gutter, at the Spread's
    strength.
  - The print file gets `<figure class="plate-page plate-across"><img
    src=VERSO alt=…>`, and the opening gets
    `<div class="bd-layer bd-spread bd-page bd-baked">` with the recto as
    its background. That layer replaces the chapter's own backdrop, which
    stays stored and is not drawn.
  - With bleed on, each across section gets a
    `#ps-N .bd-layer.bd-page.bd-baked` size and position rule, for a
    document that draws the layer itself.
  - `deploy/renderer/spreads.mjs` reads `plate-page plate-across`. It
    draws the plate and the layer exactly as given (`givenRect`: the trim
    plus that page's bleed sides), never through `coverRect`, so the
    renderer has no crop arithmetic of its own.
  - "Fill the page" and "Show the whole picture" are unchanged. A snapshot
    pins 32 print documents (4 fixtures, fill and whole, bleed off and on,
    en and ar).
- **A failed or unbaked bake prints the picture whole.** The plate goes
  through `plateHtml` as `plate-page plate-whole`, with a per-section
  `object-fit: contain` rule. There is no layer, and nothing is cut that
  the writer did not see. The failure stays visible in `printPressReport()`
  (`errors`, `seeThroughLeft`).
- **The print preview is print.** The Print Interior View shows the same
  halves the PDF gets.
  - `printAcrossCached` reads the press cache. `pivSectionFlow` builds an
    across chapter the way print builds it.
  - `pivPageEl` lays the verso half over the whole plate leaf
    (`piv-plate-across`) and the recto half over the whole opening leaf
    (`piv-bleed piv-across`). The fade is the one baked in, with no CSS
    mask on top.
  - The halves are drawn only on a leaf standing on its print side.
    Anything else, such as the hardcover's spread, which never mirrors,
    gets print's fallback: the whole picture inside the margins and no
    layer.
  - `pivBakeAcross`, from `openPrintInteriorView` and `pivRebuild`, shows
    the fallback until the halves land, then lays the view out again on
    the same page. A failed bake leaves the fallback standing.
  - In a right-to-left book `pivAcrossMirrored` draws the across spread
    mirrored, with the plate on the right. Only that spread is mirrored
    (see the follow-ups below).
- **One-page views show it whole.** In `plateHtml`, an across plate is
  `whole` everywhere except print's baked branch, which comes first. So the
  EPUB's plate page is `plate-full plate-whole`. The standalone page and
  the studio's preview get `plate-page plate-whole`. Zen shows it whole, as
  it shows every plate. All of them keep the alt text, and
  `bookHasWholePlate` counts across.
- **The backdrop is set aside on every surface, by one rule.**
  `acrossSetsBackdropAside(s)` is true for a body chapter that has a plate
  (`plateImage`) and `plateFit: "across"`, and `printIsAcross` is that
  test. `backdropInEffect(s)` returns `backdropImage(s)` unless that test
  holds, and then null. Every reader goes through it:
  - `backdropLayerHtml`, which covers the EPUB's chapter file, the
    standalone page, the studio's preview (`sectionHtml`) and Zen's
    stage (`zenStageHtml`);
  - Zen's `has-backdrop` class;
  - the Print Interior View's pairing (`pivPageEl`);
  - `printPlacements`.
  The EPUB does not ship a set-aside backdrop's picture
  (`packagedImagesImpl`, and `packagedImagesFor` for a box set's volumes,
  judged against that volume's own pictures). `zenStageSignature` includes
  `plateFit`, so Zen redraws when the fit changes. The stored `backdropId`
  and `backdropStrength` are never written. The names are in the server's
  `EPUB_CLOSURE` list (`src/book/epub/closure.ts`).
- **printPlacements** (the preflight's `images.resolution` and the
  Store-ready DPI row) measures an across plate by its real two-page crop:
  placed at 2W + 2b by H + 2b, at `acrossCrop`'s ppi. It does not measure
  the set-aside backdrop. Examples: 3,000 × 3,000 on 6 × 9 measures 250
  DPI (244.9 with bleed) and fails the 300 DPI rows; 1,408 × 768 measures
  85. `printEdgeSections` counts across as art to the page edge, as it
  counts fill.
- **The suggestion** (`plateFitFor`, when a picture is chosen as a plate)
  keeps today's rule. It picks `fill` when one page cuts no more than a
  tenth (`PLATE_FIT_FAR`). Otherwise it picks `across` when the open
  spread's shape (two trims side by side, bleed left out) cuts no more than
  a tenth, and `whole` if not. It never picks `across` for a chapter with a
  `backdropId` stored (its third argument, the section, read only): there
  a picture that would get `across` gets `whole`, as before across, and the
  backdrop keys are not written. Every chooser passes the section: 2.0's `ArtRows` (choose and
  upload) and 1.0's own `chPlate` handlers. A size it cannot read gives `whole`. On 6 ×
  9: 1,600 × 1,200 gives across (the two-page cut is 0); 1,408 × 768 gives
  whole (27 %); 640 × 400 gives whole (16.7 %); 900 × 900 gives whole
  (25 %). "Use on every chapter" copies across like the other fits.
- **The chapter settings** (2.0, `studio/src/pictures/ArtRows.tsx`). The Fit
  select (`#chPlateFit`) offers "Across both pages".
  - While the output sets the backdrop aside, the Chapter backdrop and
    Backdrop strength selects are disabled, and their keys are never
    written, so switching Fit away brings the backdrop back as it was. One
    line, `#plateAcrossNote`, says why. The settings ask the closure's own
    `acrossSetsBackdropAside` (through `backdropSetAside` in
    `studio/src/pictures/pictures.ts`, against the book's library), so a
    plate that is not drawn (empty alt text, or its picture gone from the
    library) leaves the rows enabled and shows neither line, as the output
    draws the backdrop then.
  - Under 200 ppi, `#plateAcrossSoft` gives the number. It is computed by
    `acrossCrop` over the book's `printTrim` (else the default trim), with
    the bleed only when `printBleed` is on, in the book language's
    direction. Nothing blocks. Example: 2,400 × 2,400 on 6 × 9 gets no note
    without bleed (200) and "196" with it.
  - 1.0's own `#chPlateFit` was left without the option, because 1.0's
    studio is not served.
  - The three strings (`editor.plateFitAcross`, `editor.plateAcrossNote`,
    `editor.plateAcrossSoft`) are English in the source. The 42 drafts in
    the 14 other languages (36 in the first 12; hi and mr's 6 added when
    main's Hindi and Marathi packs were merged in) are UNSIGNED,
    `docs/strings-pending-signoff.md` §8.
- **Tests.**
  - Studio: `across-crop`, `across-print`, `across-preview`,
    `across-onepage` (stand-ins in `across-fixture.ts`), `pictures-ui`,
    `every-chapter`.
  - Server: `tests/print-spreads.test.ts`, `tests/book-read.test.ts`.
  - Page self-checks: `plate.across.print`, `plate.across.placements`,
    `plate.across.preview`, and the one-page comparisons beside the EPUB
    whole checks.
  - The print and preview snapshots are tripwires. Re-record them only on
    the code from before an intended change.
  - Real browser: `studio/e2e/book.mjs` `acrossChecks` (E2E_ONLY=across).
    The Fit row is driven through the UI. In the Print Interior View, on
    6 × 9, bleed off and on, left to right and right to left, the stripe
    in a 1,600 × 1,200 test picture shows on each side of the spine as
    wide as `acrossCrop` puts it (±2 screen px). The columns either side of
    the spine differ by no more than the picture's own difference over the
    same distance (+1 per channel; worst seen −0.22, the same in 3 runs).
    The verso is edge to edge. The EPUB's plate page holds the whole
    picture with its alt text, and the chapter's XHTML has no backdrop
    layer and ships no backdrop picture. A control switches Fit back to
    fill and finds the stored backdrop drawn again, in the print view and
    in the EPUB.
  - `studio/test/across-onepage.test.ts` and the page self-check
    `plate.fit.surfaces` check that the across chapter with its backdrop
    still stored is byte for byte the whole plate with no backdrop. The
    self-check covers the EPUB chapter file, the standalone page, the
    preview and Zen. Their control, the whole or fill plate with its
    backdrop, does draw the layer.
- **Follow-ups (queued, not done).**
  - The preview lays out every right-to-left book with the verso on the
    left, the opposite of print. This was already so on main. The fix
    that mirrors every RTL spread must remove `pivAcrossMirrored`, or the
    across spread will be mirrored twice.
  - `printBackdropKey` leaves out the direction and the gutter margin, so
    a Spread backdrop baked left to right is reused after the book's
    language changes to a right-to-left one in the same session. This was
    already on main, and is separate from `printAcrossKey`, which includes
    both.

### Print bleed (renderer)

**Bleed** (Export → Print Interior; `state.printBleed`, carried by the book
file as `printBleed`, off by default and for any book saved before it)
makes Beuk's print PDF the way KDP asks for a book whose art runs to the
edge (https://kdp.amazon.com/en_US/help/topic/GVBQ3CMEQW3W2VL6): pages
of trim + 0.125 in on the **top, bottom and outer edge** — a 6 × 9 trim
prints at 6.125 × 9.25 in — with the inner (gutter) edge never bled. The
setting is never turned on for the writer: the print settings note and
the store check's Bleed row suggest it when an included chapter carries
a plate or a backdrop.

Nothing in the layout changes. The print document is still set at the
trim (identical, byte for byte, but for a `<meta name="beuk-bleed">`
asking for it), and the renderer adds the bleed as the very last step of
its finishing pass (`deploy/renderer/bleed.mjs`, tested in
`tests/print-bleed.test.ts`), when every page's final side is known —
after the blank pages that settle parity are in:

- every page's MediaBox grows by 9 pt on its top, bottom and outer edge
  (a right-hand page bleeds right, a left-hand page left; mirrored for a
  right-to-left book); BleedBox = MediaBox; TrimBox = the trim;
- the page's content is moved by the bleed on its left and bottom edges,
  so the text block, running heads, folios and page-foot notes stay
  exactly where they were relative to the trim; links and named
  destinations move with it;
- each paired spread's plate and backdrop are drawn to cover the trim
  **and** the bleed — scaled, never stretched, about the middle of the
  gutter edge, so the two halves of a painting still meet at the spine.

Measured on the sample (The Lantern Coast, 6 × 9, 2026-10-27): 113 pages
either way; with bleed every page is 441 × 666 pt, rectos TrimBox
`[0 9 432 657]`, versos `[9 9 441 657]`; all 25,687 words sit exactly
(0, 9) pt (rectos) or (9, 9) pt (versos) from where they sit without
bleed — the same place on the trim; each plate and backdrop is drawn over
the whole 441 × 666 page. Without bleed the PDF is the one the renderer
made before (same pages, sizes and boxes; only the creation date
differs). Ghostscript 10.00.0's PDF/X-1a conversion keeps the TrimBox and
BleedBox. With bleed on, the store check holds KDP's top, bottom and
outside margins to 0.375 in (the same KDP page: "0.375 inches (9.6mm)
for books with bleed"); Beuk's Auto margins are 0.5 in or more.

The browser's own Print cannot bleed (Chromium clips a page's content to
the page area), so a PDF printed from the browser stays at the trim. The
Print Interior View draws each page at trim + bleed when Bleed is on:
the bleed shaded beyond a dashed red trim line, the plates and spread
backdrops running out to the bleed edge. The cover is not affected.

### Running heads (renderer, BEUK:runheads)

**What Chromium misses.** Measured on Chromium, the engine `page.pdf` runs
in the renderer:

- `string-set` / `string(chapterTitle)` are not supported. A **chapter
  title** head printed empty on every page: 0 of 820 body pages of a
  917-page novel, and 0 of 70 in the 97-page sample.
- `:first` on a named page group is not supported either. The head
  printed on **every opening page**, whatever the writer chose.

**What the studio sends.** The print stylesheet keeps its own head for any
other engine. The print file also carries a `<meta name="beuk-heads">`
with:

- the head's margin box;
- its type (the same declarations as the stylesheet's `@page` rule);
- whether opening and blank pages print bare;
- the words each section's pages carry.

Those words are read by `printPageHeadText()`, the same function the
Print Interior View draws with, so the two cannot part.
`deploy/renderer/heads.mjs` then:

1. clears the stylesheet's head in the final pass, with one
   `@page { @top-center { content: none !important } }`. Measured: it
   beats every page rule the studio writes.
2. works out each page's head from where each section starts. This is the
   page map spreads.mjs measures, with its blank pages; a book needing no
   other finishing gets the map from its one pass.
3. has Chromium set each distinct head once on each side of a spread, in
   a document made of the book's own `<head>` with named pages. So the
   head is Chromium's own margin-box text, in the book's font, size and
   position.
4. draws it over each page with pdf-lib, after the spreads and the
   page-foot notes and before bleed.

**Pages with no head:**
- the first page;
- display pages;
- a spread's plate;
- blank pages when blanks print bare;
- pages whose section has no words to carry.

**Opening pages.** When "No head on opening pages" is on, **every section's
opening page prints bare**: chapters, and front and back matter such as a
foreword or the acknowledgments (V, 2026-10-31). The page after its plate
counts as a spread chapter's opening.

**Whose words** (BEUK:headfit, V, 2026-10-31). With a chapter-title head:
- a chapter's pages carry its title;
- a back matter piece's later pages carry **its own** title. Five pages
  of Acknowledgments read ACKNOWLEDGMENTS, not the last chapter's;
- front matter keeps whatever came before it, which is nothing before the
  first chapter;
- a blank verso still belongs to the section before it.

`printHeadOwner()` is the one rule the view and the meta share.

**One line, always.** A chapter's editor has a **Short running head**
field. When it's set, the head carries it in place of the title. It is
stored only when set, as `runHead` on the section. Whatever still runs
wider than the head's box is cut at a word and ends in an ellipsis
(`printFitHead()`):
- **The box** is the text area's width. Measured: Chromium wraps a margin
  box there and ignores `text-overflow` in it. With `nowrap` the head ran
  off the page.
- **The measurement** is made in the studio with a canvas: the head's own
  face and size, its 0.14em tracking and capitals, and 5% held back for a
  fallback face.
- **The renderer** draws the words it is handed. The fit applies to every
  head content: title, author and title · author too.

**Embedding.** All heads are embedded in one `embedPages` call, so the
font is copied once: measured +25 KB for 180 heads, against +2.1 MB with
one call per head.

**Embedding.** All heads are embedded in one `embedPages` call, so the
font is copied once: measured +25 KB for 180 heads, against +2.1 MB with
one call per head.

**Checks.** Tests: `tests/print-heads.test.ts`, 12 tests, 11 of 11
renderer mutants caught. Self-checks:
- `print.runheads.meta`, which matches the meta against the view page by
  page;
- `print.headfit`, which checks the short head, the cut at a word, and one
  laid-out line in the head's type; 9 of 9 studio mutants caught.

Live check of the fit, through the fenced renderer:
- **Twenty Years After:** 729 heads, none on two lines (6 pages wrapped
  before), none past the text area, every head the meta's. 16 long titles
  are cut, one short head printed on its 8 pages, page count unchanged.
- **The Lantern Coast,** with five pages of Acknowledgments: four of them
  carry its own title.

**Spike numbers** (beuk-spikes/runheads, 2026-10-31):
- right chapter head on 808 of 820 body pages in the novel; the other 12
  are a blind spot in the scoring script, checked by hand.
- 51 of 51 in the sample, with no wrong heads.
- every opening bare.
- no layout change.
- about +0.6 to 2 s per book.

Paged.js was spiked too and set aside: about 4× slower on the novel, it
changed pagination, and it justified last lines (its own bug).

### Notes at the foot of the page (renderer)

**Notes in print** (Export → Print Interior, and the Print Interior View
toolbar): *At the foot of the page* or *At the end of the chapter*. Every
new book — the empty desk, the sample — starts at the foot of the page; a
book saved before the choice existed has no `printNotes` and loads as *end
of the chapter*, the look it was set with, until the writer changes it
(`applyBookDoc`). The EPUB is untouched either way: EPUB 3 noterefs and
linked endnotes are right for a reflowable book.

Chromium 156 (the renderer's engine) has no CSS GCPM footnotes
(`float: footnote`) and no `@page :nth()` (measured), and the renderer runs
no script in the page, so the studio cannot place a note at a page's foot.
It writes the print interior as before — each chapter's notes at its end,
now in `<div class="endnotes fn-page">`, refs as bare superior figures —
plus `<meta name="beuk-footnotes">` with the page geometry (trim, margins,
body line pitch, the notes' fixed line, RTL, justification). A print that
never reaches the renderer (the browser's own Print) reads the notes where
they are. The renderer (`deploy/renderer/footnotes.mjs`, tested without a
browser in `tests/print-footnotes.test.ts`) then sets them at the foot:

1. **Measure the notes**: each note alone at the top of a 100 in page as
   wide as the text column, in the book's own stylesheet
   (`body.beuk-fn-doc .fn-note`, 82% of the body size on a fixed line);
   named destinations before and after give its height.
2. **Measure a section**: every section with notes is printed alone (each
   section starts on a fresh page, so it breaks the same as in the book).
   Named destinations — whose `y` is the page height less the target's
   depth below the page area's top, whatever the top margin (measured) —
   mark every block's top and foot and every reference. The first page
   whose notes (with any carried over) do not fit below its text is decided
   next.
3. **Decide that page**: a second pass wraps the words of that page's
   lower blocks in spans (a span around a word always gets a destination;
   an empty marker at a line end loses it; each destination costs about a
   millisecond, so only the page being decided is wrapped). The page keeps
   as many lines as fit above the notes those lines call for — no orphan or
   widow under three lines, a heading never left at the foot — and the rest
   is forced onto the next page: a paragraph is split at the space before
   the first word that moves (the head justified to its end, the tail
   unindented, open `<em>`s closed and reopened), or a whole block moves. A
   word hyphenated across the cut moves whole.
4. Repeat until every page fits (the pass that checks a cut also wraps the
   next page's words, so a run of notes costs about one pass a page). Then
   the page map and the final pass, which name the references too: the
   notes are drawn by where the shipped pages put them. Each page's notes
   are drawn into the room left at its foot from the notes' PDF (pdf-lib,
   a clipped form XObject) under a short 0.5 pt rule; the measuring names
   and their hidden links are stripped from the finished file. Each note is
   named (its own id, a named destination) where it is drawn, so its
   reference's link jumps to it at the page foot; any link left naming a
   destination the file does not hold is removed (no dead links).

**A note longer than the note area** (half the page area) **continues** at
the foot of the next page, split between its lines, under a full-width
rule; a page's own notes still begin on their page (the continued note
yields room, keeping two lines). When the note runs on past the section's
last page — a long note referenced near a chapter's end — the renderer
**adds a page at the section's end** (an empty forced-break block,
`.fn-tail`, up to 3 such pages) and the note continues there; the next
chapter starts after it.

**Fallbacks** — those notes print at their section's end exactly as the
studio set them; a note is never lost and never drawn over text:

| reason | when |
|---|---|
| `time` | the section did not settle within the job's time share (`RENDER_FOOTNOTE_SHARE`, 55% of `RENDER_TIMEOUT_MS`; `RENDER_FOOTNOTE_PAGES` sections settle at once, default 2) or its pass limit |
| `full` | a page could keep no line above the notes it calls for (e.g. a note not on the line grid — holding a picture — and taller than the note area) |
| `long` | a note runs on past even the 3 pages added at the section's end |
| `book` | the section broke differently in the whole book than measured alone |
| `final` | the final pass put a reference on another page (every section falls back) |
| `note` | that note alone: it could not be measured, or its reference is not in the text |

The response header says what happened: `x-beuk-footnotes: placed=N;
kept=M; passes=P` and, when any note stayed at its section's end,
`; fallback=ps-3:long:2,…` (print section, reason, notes). The server reads
it into the PDF/X job's result (`footnotes: { placed, kept, passes,
fallbacks }`, `parseFootnoteHeader` in `src/jobs/tools.ts`), and the store
check shows a **Notes at the foot of the page** row: a pass when every note
is at its page foot, a warning naming each chapter that kept its notes at
its end and why.

**The Print Interior View** sets the notes the same way with the browser's
own layout (`pivFootnoteLayout`: the same rules, measured on the view's
multicol flow, cut with `break-before: column`), and draws each page's notes
at its foot — adding the same pages at a section's end for a note that runs
on past it, and keeping the notes at the end when the renderer would. On the sample all four notes land on the same pages as in the
PDF (pp. 17, 45, 63, 92); the view is a browser layout, so a line can fall
differently from the PDF on other books — the PDF is the proof.

Two fixes the measurements needed, both in other features' code:
the page map is now measured wearing the final pass's own stamped-spread
rules (`spreads.stampCss`) — the trim-wide backdrop layer overflowed the
page and Chromium shrank the whole measuring pass (sample: body at 9.97pt
instead of 11pt, 92 pages instead of 99), so each spread's backdrop was
drawn on a bare page after its plate; and lists use logical padding
(`padding-inline-start`), because in a right-to-left book the markers hung
past the page and Chromium shifted and shrank every page (13.5pt into the
gutter, body at 10.6pt).

## Store-ready? report (studio + jobs)

The studio's Export dialog opens with a **Store-ready?** button: one
pass/fail report for **Amazon KDP** or **IngramSpark**, paperback or
hardcover, for the chosen ink and paper. The rules are data
(`STORE_RULES` in `client/index.html`), each table citing the store's
own guide: KDP's trim/page-range/margin table, cover-calculator spine
factors, file-format and barcode help pages, and IngramSpark's File
Creation Guide (rev. 8.24.26) plus its Paper Specifications sheet.
Every row is **pass / fail / warn / not checked**, with what was
measured and, for failures, a concrete fix (one click where the
studio can make it: switch trim, follow the book's trim or page
count, use the store's spine factor; otherwise a jump to the
chapter, the print settings or the cover maker).

- Checked in the browser: trim against the store's list for the
  chosen paper (IngramSpark's Trim Size Matrix marks each trim per
  paper: a trim listed but blank for that paper is "not checked" when
  it fits the custom-trim range — the matrix only says such sizes *may*
  be available — and a fail when it doesn't; colour papers have no
  published custom range, so off-matrix colour trims are "not
  checked"), page count against the range for that trim + ink + paper
  (IngramSpark: the matrix's per-paper range, e.g. crème 18–1,050,
  50# white 18–1,200, 11 × 8.5 capped at 400), margins/gutter (KDP minimums; IngramSpark's
  0.5 in recommendation is advisory), every placed picture's DPI at its
  printed size, bleed (full-page plates and chapter backdrops reach the
  trim edge, and Beuk's interior has no bleed — so they fail), and the
  wrap: same trim and page count as the interior, spine = pages × the
  store's published factor, spine-text rules, barcode area (drawn and
  measured, text overlap tested), cover artwork DPI, bleed, RGB colour
  (advisory), and IngramSpark's PDF/X requirement for cover files.
- Checked by the server ("Run full server check", signed in): the
  studio archives the print interior and the EPUB, runs the existing
  `pdfx` and `epubcheck` jobs, and folds in the pdfx job's
  `inspection` — fonts embedded, declared PDF/X + OutputIntent + no
  RGB, the real page count and page size — and EPUBCheck's result.
  Signed out, local-only, tools unconfigured, still running or stale
  (the book changed since), those rows say **not checked** and why.
- **The verdict is "Ready for <store>" only when every required row
  passed.** Any required failure → "Not ready — N blocking issues";
  otherwise any required row that couldn't run → "Can't confirm —
  M checks couldn't run". Advisory rows never decide it. Unverifiable
  numbers are not invented: KDP publishes no groundwood spine factor
  (spine "not checked"), IngramSpark's exact spine exists only in its
  per-book cover template (the paper-bulk estimate is shown; the writer
  can confirm against their template).
- **Press rows (IngramSpark, advisory, measured on the server's PDF).**
  "Text in black ink only" passes only when every text run in the
  converted file is 100 % K, warns with the tint values when some are
  grey tints of K, and warns with the colours when any run uses other
  inks ("BODY TEXT: For best results for text that is 24 pt. or below,
  please use 100% black only", File Creation Guide). "Total ink
  coverage" passes at or under 240 % and otherwise warns with the
  measured maximum, the raster resolution and the number of pages over.
  Not measured (no server, the job failed, still running) is "not
  checked".
- **Download report** saves a self-contained HTML file: book title,
  store, binding, ink/paper, trim, page count (estimated or counted),
  ISO timestamp, the verdict, every row with its evidence and fix, and
  the source URLs.
- Hardcover covers (case laminate / dust jacket) are "not checked":
  Beuk's wrap is a paperback wrap.
- **Every line that isn't a pass says what to do.** Fail, warning and
  "not checked" alike carry a fix, a one-click action, or both;
  the self-check `store.fix.every-problem-has-a-way-out` walks both
  stores, both bindings, every paper, five trims, with and without a
  wrap, and every server state, on the report data and on screen. New
  one-click actions: run the server check (or sign in first, when the
  session has expired), check again, print the accent in black ink
  (which also marks the old server measurement out of date: the
  accent's print ink is part of the book's server signature), validate
  the EPUB. Remedies with nothing Beuk can click are honest about whose
  move it is: grey text tints have no switch yet, so the advice is a
  printed proof; an RGB cover gets the proof plus Acrobat's Convert
  Colors; an odd page count needs nothing (the store adds the blank).
- **A failed server job names its cause, and the report has a remedy
  for each.** `failureCause` in `src/jobs/runner.ts` tags every failed
  job's result with one cause, classified from the server's own
  messages: `setup` (a tool isn't installed or reachable: "a gap in the
  Beuk server, not your book", pointing to KDP's Print Previewer and
  IngramSpark's e-proof meanwhile, and no pointless re-run button),
  `timeout` (run again; pictures no bigger than they print),
  `interrupted` (server restarted: run again), `missing` (run again; a
  fresh copy is archived first), `renderer` / `tool` / `unknown` (run
  again; twice the same way → send the report to whoever runs the
  server). The studio adds `client` for a job it could not even start
  (connection). Checked by `jobs.failure.cause-classified` (server) and
  `store.server.cause-remedies` (studio); jobs from before this change
  carry no cause and fall back to the run-again remedy (or the setup
  remedy, when their result says the tool wasn't configured).
- A remedy shared by several lines (one failed job leaves five lines
  unchecked) is written out once on screen; later lines keep their
  button, or say "Same fix as above." when they have none. The
  downloaded report keeps every remedy in full.

## Billing

Pricing is **parked**; this is plumbing that works for any pricing V
picks. Nothing is live until the keys, a price and an entitlements file
are set, and **the account features listed under "Trial and one price" pause after the trial**.

**Principle: store what Stripe says, derive access from data.**

- **Webhook** (`POST /api/billing/webhook`) verifies `Stripe-Signature`
  (HMAC-SHA256 over the raw body, `v1` only, 5-minute replay window), then:
  1. **Mode check.** The server's mode comes from the API key prefix
     (`sk_test_`/`rk_test_` = test, `sk_live_`/`rk_live_` = live; an
     optional `STRIPE_MODE` must agree or billing refuses to run). An
     event whose `livemode` differs is recorded as `ignored-wrong-mode`
     and changes nothing, so a test `whsec_` left on a live server cannot
     flip real accounts.
  2. **Dedupe.** Every event id goes into `billing_events`; a redelivery
     of a processed event answers `{duplicate:true}` and does nothing. A
     delivery whose handling failed answers 500, stays unprocessed, and
     Stripe's retry is processed normally.
  3. **Retrieve, don't trust the body.** The event only says which object
     changed; the server retrieves the current Subscription from the
     Stripe API (under a per-subscription lock) and stores that in
     `billing_subscriptions`. Delivery order therefore does not matter: a
     late "updated(active)" after "deleted" cannot re-grant anyone.
- **Handled events** (register these on the endpoint):
  `checkout.session.completed`, `checkout.session.async_payment_succeeded`,
  `checkout.session.async_payment_failed`, `customer.subscription.created`,
  `.updated`, `.deleted`, `.paused`, `.resumed`, `invoice.paid`,
  `invoice.payment_failed`, `charge.refunded`, `charge.dispute.created`.
  Anything else is acknowledged as `ignored-type`.
- **Async payments.** A completed checkout with `payment_status: unpaid`
  (bank debits) grants nothing (`awaiting-payment`); access comes with
  `async_payment_succeeded` or a subscription Stripe reports as active.
- **Attribution, no guessing.** Our user id (checkout
  `client_reference_id` / metadata, copied onto the subscription's
  metadata), then the stored Stripe customer id. **Never the email.** A
  subscription that cannot be attributed is stored with no account and
  the Housekeeping self-check `billing.subscriptions.attributed` fails,
  listing it.
- **Status policy** (`src/entitlements.ts`; `entitlementsFor` is the only
  place access is decided): `active`/`trialing` grant; `past_due` grants
  for `BILLING_GRACE_DAYS` (default **7**), counted from when this server
  first saw `past_due`; `canceled`, `unpaid`, `incomplete`,
  `incomplete_expired` and `paused` grant nothing. Refunds and disputes
  re-sync the customer's subscriptions and **follow the status Stripe
  reports**: cancel the subscription in the Dashboard to end access.
  Only subscriptions in the server's own mode count.
- **Entitlements are data** (`ENTITLEMENTS_FILE`):

  ```json
  { "prices": { "price_REPLACE_ME": { "label": "REPLACE_ME", "entitlements": ["replace.me"] } } }
  ```

  A price not in the file grants nothing. `users.plan` is now only a
  cached display label (the file's `label`, else `pro` while granted,
  `free` otherwise). It can lag after a grace period ends;
  `/api/billing/status` is computed live.
- **A lapsed writer loses nothing they wrote.** Books, saving, exports and
  beta-reader links never check billing (tested). `requireEntitlement()`
  exists but is applied to **no route** until V's pricing names a gated
  feature, and it must never wrap reading, listing, exporting or sharing
  a writer's own work.
- **Checkout** reuses the writer's stored Stripe customer, accepts only
  allow-listed prices (the entitlements file plus `STRIPE_PRICE_ID`),
  refuses a second subscription (409), and its `success_url` carries
  `{CHECKOUT_SESSION_ID}`. A landing page must wait for
  `/api/billing/status`, never claim access from the redirect.
- **`GET /api/billing/status`**: `live` is true only when billing is fully
  configured (keys + price, consistent mode, valid entitlements file)
  **and** in live mode. Test-mode keys give `configured: true, live:
  false` (show a TEST MODE badge; the Ko-fi jar stays).
- **Housekeeping self-checks**: `billing.mode.matches-key`,
  `billing.entitlements.file-valid`, `billing.events.none-stuck` (nothing
  unprocessed for over an hour), `billing.subscriptions.attributed`.
- **Customer Portal and studio plan line**: see "Trial and one price"
  (`POST /api/billing/portal`, the account page's Plan section, the
  shelf dialog's plan line).

**Enabling billing (V's step; prices and keys are his):**

1. In Stripe: create the product(s) and recurring price(s); register the
   webhook endpoint `https://beuk.studio/api/billing/webhook` for the
   event types above (test and live endpoints have different secrets).
2. Write the entitlements file and mount it read-only into the app
   container (for example a compose-override `volumes:` line
   `./entitlements.json:/app/config/entitlements.json:ro`); set
   `ENTITLEMENTS_FILE` to the in-container path.
3. In the server's `.env` only: `STRIPE_PRICE_ID` (`price_…`),
   `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` (`whsec_…`) and
   `APP_BASE_URL`; optionally `STRIPE_MODE` and `BILLING_GRACE_DAYS`.
4. Restart, run Self-checks, then prove it in a sandbox with
   `stripe listen --forward-to …` plus `stripe trigger <event>` for each
   handled type before switching to live keys. Until all of that is set,
   checkout and the webhook answer a clean **501 `billing not configured`**.

## Stock photos (cover maker)

`GET /api/stock/search?q=…&per_page=…` is a thin, signed-in-only proxy
over the Pexels search API, so the client's cover maker can offer
stock backgrounds without the Pexels API key ever reaching a browser.
The key lives only in the server's `.env` (`PEXELS_API_KEY`), is sent
to Pexels as the `Authorization` header, and appears in no response,
log line or error — upstream bodies are never forwarded, only fixed
plain messages. Responses are normalized to
`{photos: [{id, width, height, photographer, photographerUrl, pageUrl, src: {large, medium, original}}]}`;
`per_page` defaults to 24 and clamps at 40. A light in-memory
per-user throttle (30 searches/minute) protects the shared quota.

**Enabling it later (the operator's step, the key is theirs):** create a free
Pexels API key, set `PEXELS_API_KEY` in the server's `.env` only, and
restart the app. Until then the endpoint answers a clean **501 `stock
photos not configured`** and the cover maker simply offers no stock
search. (`PEXELS_API_BASE` overrides the API base URL; tests point it
at a stub.)

## Account basics: password reset + email

There is now a way back into an account: **forgot password → emailed
link → new password**, plus **change password** and **sign out
everywhere** for a signed-in writer (studio: the sign-in dialog's
"Forgot password?" and the shelf dialog's "Account & security").
Email verification on signup is **not** implemented.

**Mail (`src/mailer.ts`).** Outgoing mail goes through nodemailer over
`SMTP_URL` (a nodemailer connection URL: `smtp://user:pass@host:587`
upgrades with STARTTLS when the server offers it; `smtps://…:465` is
implicit TLS) from `MAIL_FROM`. A message counts as sent only when the
SMTP server accepted it. **Until both are set, no email is sent and
none is ever reported as sent:** Housekeeping says "email not
configured", the forgot-password response carries
`emailDelivery: "not-configured"` (the same for every address — it is
a server-wide fact), and the studio tells the writer no message will
arrive. With `MAIL_LOG_LINKS=true` (default whenever `NODE_ENV` is not
`production`; the Docker image runs `production`, so set it explicitly
for a local stack) the would-be message, reset link included, is
written to the app log instead — for local use only, since the link
is a live credential.

**Reset tokens** are 32 random bytes in the link only; the database
(`password_resets`, migration 010) keeps their SHA-256 hash, an
`expires_at` of now + 60 minutes and a `used_at` stamp. Consuming one
is a single atomic `update … where used_at is null and expires_at >
now()`; success sets the new argon2id hash, deletes every session of
the user, and spends any other outstanding links. A too-short new
password is refused before the token is touched. Changing the
password while signed in also spends outstanding links.

**No account enumeration.** `/forgot` answers before it looks anything
up (the token + email work runs after the response), so known and
unknown addresses get the same status, body and timing. Limits, per
app instance (in memory): 10 forgot requests per IP per 15 minutes
(then **429** with `Retry-After`), 3 per address per hour (beyond that
the same 200 is returned but nothing is sent — no mail-bombing an
inbox), 20 reset attempts per IP per 15 minutes, 10 change-password
attempts per user per 15 minutes. Per-IP limits need the real client
IP behind Caddy: the app sets Express `trust proxy` from
`TRUST_PROXY_HOPS` (default 1 = Caddy; see Hardening).
This also makes the Founders' Shelf per-IP throttle per real client.

**Enabling email (the operator's step, the credentials are theirs):** set
`SMTP_URL` and `MAIL_FROM` in `.env` (any SMTP provider; the From
domain should be one the provider is allowed to send for), restart,
then in Housekeeping run `POST /api/housekeeping/mail/test` (sends one
message to your own address and reports what the SMTP server said) and
a Self-checks run (`auth.mail.delivery-state-honest` connects and
authenticates). `SMTP_URL` is treated as a secret: scrubbed from every
Housekeeping output and excluded from backups by name.

## Beta-reader share links

A signed-in writer shares a **frozen, read-only copy** of a shelf
manuscript with beta readers, who read it in the browser and comment
without an account. Migration `011_shares.sql` adds `shares`,
`share_comments` and `share_readers`.

**Owner API** (signed in; every query owner-scoped — another writer's
share or comment is a 404, never a 403):

| Endpoint | What |
|---|---|
| `POST /api/shares` | `{manuscriptId, sectionId?, title?, expiresAt?\|expiresInDays?, allowComments?, readerNameRequired?}` → `201 {share, token, path}`. The token (32 url-safe chars, 192 random bits) is returned **this once**; only its SHA-256 is stored, like session tokens |
| `GET /api/shares[?manuscriptId=]` | the caller's links: `status` (`active` / `revoked` / `expired`), `readerCount`, `commentCount`, `openCommentCount`, `sectionCount`, dates — never the token |
| `PUT /api/shares/:id` | `{expiresAt: ISO\|null, expiresInDays?, allowComments?, readerNameRequired?, title?}` — a past expiry is a 400; `null` clears it |
| `POST /api/shares/:id/republish` | re-renders the copy from the shelf manuscript's current text (409 if revoked, or if the manuscript was deleted) |
| `POST /api/shares/:id/revoke` · `DELETE /api/shares/:id` | close the link (410 from then on) · remove it and its comments |
| `GET /api/shares/:id/comments` · `GET /api/shares/comments?manuscriptId=` | comments on one link · on every link of one manuscript (the studio's panel) |
| `POST /api/shares/:id/comments/:cid/resolve` · `…/unresolve` · `DELETE …/:cid` | |

**One page only.** With `sectionId` the copy holds that section and nothing else
of the book: no title page, copyright, Contents or pager, and only the pictures that
section uses. The page names the book and its author. An id the book does not have is
a 400; a section with nothing to read (or left out of the book) is a 409. A republish keeps the
scope, and answers 409 when the section is gone, leaving readers the copy they have. The
scope is stored in the snapshot, so there is no migration.

**The frozen copy.** At share time (and on every republish) the server
renders the studio's book JSON into one HTML body per readable section
(`src/shares/render.ts` — a port of the studio's own text format:
paragraphs, `#`/`##` headings, `>` quotes, scene breaks, `img:` pictures,
`[^n]` notes, `*em*`/`**strong**`). Every piece of book text is
HTML-escaped before markup is added, and the result then passes an
allowlist sanitizer (`src/shares/sanitize.ts`) — at share time **and
again at serve time**: no `<script>`, no `on*` handlers, no `style`, links
only to in-page `#` anchors, images only from the share itself
(`/read/<token>/img/<id>`, raster types only — SVG never ships) or
`data:image/(png|jpeg|gif|webp)`. Cover, contents and title pages are
replaced by the reader's own header; excluded sections are left out.
Each block carries `data-p` = its block index in the section's text
(the studio's blank-line split), which is how a comment anchors back to
its paragraph.

**The reader** (`GET /read/:token[?c=n]`, `src/shares/reader.ts`): the
Paper look of the help pages (`/help/warmth.css`), chapter navigation
that works without JavaScript, mobile-first. Security headers: a CSP of
`default-src 'none'` with a per-response nonce for the one small comment
script and its stylesheet (no inline handlers anywhere),
`Referrer-Policy: no-referrer` (the token is in the URL),
`X-Frame-Options: DENY`, `nosniff`, `noindex`, `no-store`. The owner's
email and account id are never rendered. A revoked or expired link gets
a calm **410** page; an unknown token a calm 404. Caddy proxies `/read*`
to the app, and both studio service workers leave `/read/` uncached.

**Comments** (`GET|POST /read/:token/comments`): select a passage → a
"Comment on this" button anchors the comment to section + paragraph +
quoted text; or comment on the chapter as a whole. Caps: body 2000
chars, name 60, quote 500. A hidden honeypot field (`website`) gets an
ordinary-looking 202 and nothing is stored. Rate limits (in-memory, per
app instance): **10 comments per IP per share per 10 minutes** and **200
per share per hour** → 429. The client IP is the last
`X-Forwarded-For` entry — Caddy, with no `trusted_proxies`, ignores
client-sent values and sets it itself
(<https://caddyserver.com/docs/caddyfile/directives/reverse_proxy#defaults>);
direct connections use the socket address. Stored per comment: an
`ip_hash` (SHA-256 of share id + IP) for abuse review — an IPv4 hash is
brute-forceable, so this is abuse control, not anonymity. The public
comment list carries reader name, text, quote and time only (no IP hash,
no resolved state), and is visible to everyone holding the link.

**Reader count** = distinct browsers that opened the link: an opaque
`beuk_reader` cookie (path `/read`, http-only), stored only hashed with
the share id.

**Studio.** Export → *Share with beta readers*: create a link (expiry,
comments on/off, ask for names) with a copy button; this book's links
with status, reader and comment counts; republish; revoke. Signed out,
or with no server, the section says why and makes no calls. Because the
server keeps only a hash, the studio remembers the tokens it created in
this browser (`localStorage`, a convenience) — on another device a link
can't be copied again; create a new one. The sidebar's *Reader
comments* lists comments grouped by section in book order, jumps to the
quoted passage in the editor (falling back to the paragraph, and saying
so when the passage has changed), and resolves/reopens. Reader-page
wording is English only for now; the studio surfaces carry all 13 UI
locales.

## Housekeeping (M3)

The admin surface for the app itself — never customer-facing, and it
does not reveal itself: every route under `/api/housekeeping/*` answers
**404** to anonymous callers and ordinary users alike. Fixed named
actions only — no shell, no arbitrary commands, no free-form paths.
Mutating actions take **one global lock** (a concurrent attempt gets
**409**), every action writes an **audit row**, and every output —
responses, audit summaries, generated manifests — passes through a
**secret scrubber** that redacts the configured secret values
(database URL/password, Stripe keys, SMTP URL/password).

**Granting admin:** out-of-band only. Register the account in the app,
then on the server run
`docker compose exec app node dist/admin-cli.js grant you@example.com`
(also `revoke <email>` and `list`; each change writes an audit row).
The gate reads `users.is_admin` live on every request, so a revoke is
immediate. Registration, login and email addresses confer nothing:
there is no admin UI and no way to become admin via the API.
(`ADMIN_EMAILS` is no longer read; the app warns at boot if it is set.)

**The named actions** (`GET /api/housekeeping/actions` returns the
catalogue to an admin):

| Pillar | Actions |
|---|---|
| Self-checks | `POST /self-checks/run` — execute the registry, store the run stamped with the build (`BUILD_STAMP`/`GIT_SHA`); `GET /self-checks/runs[/:id]` |
| Evidence | `POST /backups` + `GET /backups[/:name]` — named backups; `POST /restore/preview` → `POST /restore` with `confirmed: true` |
| Rehearse | `POST /rehearse` — migrations + boot/health check against a scratch database; production data untouched |
| Reference | `GET /reference/architecture`, `GET /reference/roadmap` — rendered from `docs/architecture.md` / `docs/roadmap.md` in the repo |
| Promotion | `POST /promote/sign-off`, then `POST /promote` (the gate, below) |
| Evidence | `GET /offsite` — scheduled, off-site (restic → B2) and drill status, "not configured" until set; `POST /offsite/run` — back up now and copy off-site; `POST /offsite/drill` — restore drill of the latest off-site snapshot (both 409 when not configured) |
| Evidence | `GET /audit` — recent audit rows |
| Founders' Shelf | `GET /founders` — the M4 seed-list applications (read-only, audited) |
| Mail | `GET /mail` — whether email can be sent ("email not configured" until `SMTP_URL` + `MAIL_FROM`; credentials never shown); `POST /mail/test` — one test message to the admin's own address, 409 when not configured, 502 when the SMTP server refuses |

**Self-checks registry:** cases ported from the coverage registry,
plus later additions (`GET /api/housekeeping/actions` reports the live
totals: `cases`, `server`, `clientOnly`). The server-side cases cover
infra (DB reachable, migrations current,
export volume writable), data invariants (no orphaned export
files/rows, archive SHA-256 re-verification, streak ledger
consistency), and package assertions over fixture EPUBs (cover /
preset / landmark / alt-text style checks, box-set and DOCX structure,
and the validator cases run against deliberately damaged packages),
plus account basics (mail delivery state, the `/reset` page in the
deploy tree, reset-token schema). The rest are registered as
**`client-only`** with a one-line reason each
(theme application, print CSS, word counts, the ACX audio script — inherently client-UI
state): reported in every run, never silently dropped, never faked
as passing. A case whose feature is switched off on this server
(scheduled backups, the off-site copy and its drill) reports
**`not-configured`** with the missing setting names: never a pass, and
it does not fail the run (`counts.notConfigured`). Runs are stored in
`housekeeping_check_runs`.

**Backups** live under `BACKUP_DIR` (Compose: the `backupdata` volume),
one directory per named backup: `manifest.json` (contents + hashes),
`db.json` (logical dump of the data tables), `settings.json`
(non-secret config — **secrets are excluded by name**, listed in the
manifest), and `files/` (a copy of the export volume). Every table is
classified in `src/housekeeping/backup.ts`: `BACKUP_TABLES` (users,
manuscripts, streaks, exports, jobs, sessions, Founders' Shelf
applications, share links, reader comments and reader records, billing
subscriptions and the billing webhook event ledger) or
`EXCLUDED_TABLES`, each with its reason, also written into every
manifest: the audit, check-run and sign-off tables (evidence is
append-only and a restore must not rewrite it), `schema_migrations`
(owned by the migration runner) and `password_resets` (live reset
tokens: a restore **deletes** them all, so no link issued before the
restore keeps working). The self-check `data.backup.tables-classified`
and a server test fail the day a migration adds a table that is in
neither list. The dump is read inside one `REPEATABLE READ READ ONLY`
transaction, so it is one consistent snapshot across tables; the
manifest's `consistency` field records the mode Postgres reported.
All file writes are atomic (temp + rename).

**Restore is on** (`RESTORE_ENABLED`, default `true`). Set
`RESTORE_ENABLED=false` to turn it off: `POST /restore` then answers 503
with the reason and touches nothing. Restore puts back every table in
`BACKUP_TABLES`, share links, comments, readers and jobs included
(proven by `tests/restore-coverage.test.ts`: a share with two comments,
a reader and a job survive backup → change → restore, and the
`pre-restore-…` snapshot carries them too). `jsonb` values are
re-inserted as JSON text with an explicit cast; before that fix a job
result or share snapshot whose top-level value was an array made the
whole restore fail on real Postgres ("invalid input syntax for type
json"; the transaction rolled back). A backup taken before shares and
jobs were backed up is **refused by name** (409): restoring it would
delete every row of those tables. Still not done (plan Phase 3): no
schema-version gate, no dry-run, the export-volume swap is not atomic,
and the app keeps serving during a restore.

**Restore is two-step:** `POST /restore/preview` returns a per-table
diff summary and a short-lived preview id; `POST /restore` requires
that preview id **and** `confirmed: true`. It snapshots the current
state first (a `pre-restore-…` backup), restores, then verifies by
re-running Self-checks and reports the result. The export directory
is emptied and refilled, never removed (in Compose it is a volume mount
point; removing it failed with EBUSY after the database had already
been restored).

### Scheduled and off-site backups

**Scheduled local backups.** The app makes one named backup
(`scheduled-<timestamp>`) every `BACKUP_INTERVAL_HOURS` (default 24;
`0` turns the schedule off). A cheap due-check runs 30 s after boot and
then every 15 minutes; the backup itself runs under the Housekeeping
lock (it waits for a running restore or rehearsal) and every step is an
audit row with actor `scheduler` (`backups.scheduled`, `offsite.backup`,
`offsite.drill`). A failed backup is audited as `error`, retried hourly,
and turns the self-check `backup.schedule.running` red. **Local backups
are never deleted automatically**: how many to keep on the box is not
decided yet, so watch the `backupdata` volume's disk use (each backup
copies the whole export volume).

**Off-site copies (restic → Backblaze B2).** After each scheduled
backup, and on `POST /api/housekeeping/offsite/run`, the app copies that
backup directory into a restic repository in a private B2 bucket, then
applies retention with `restic forget --group-by host,tags --keep-daily 7
--keep-weekly 4 --keep-monthly 12 --prune` (`RESTIC_KEEP_*`). Why these
choices:

- **S3-compatible API, not restic's `b2:` backend.** restic's own docs:
  "Due to issues with error handling in the current B2 library that
  restic uses, the recommended way to utilize Backblaze B2 is by using
  its S3-compatible API"
  (https://restic.readthedocs.io/en/stable/030_preparing_a_new_repo.html).
  Backblaze's restic guide uses the same S3 form
  (https://www.backblaze.com/docs/cloud-storage-integrate-restic-with-backblaze-b2).
  The app builds `RESTIC_REPOSITORY=s3:<endpoint>/<bucket>/<prefix>`.
- **Encrypted before upload.** restic encrypts every pack, index and
  snapshot with the repository password; the bucket never sees
  plaintext (proven below).
- **`--group-by host,tags`.** restic groups snapshots by host and paths
  by default (https://restic.readthedocs.io/en/stable/060_forget.html);
  every backup here has its own directory name, so with the default
  nothing would ever be forgotten.
- **restic 0.19.1, pinned.** The `Dockerfile` downloads the release
  from GitHub and checks the sha256 published in its `SHA256SUMS`
  (amd64 and arm64); any other bytes fail the build. It also copies a
  CA bundle into the image (`node:24-slim` has none; restic needs it
  for B2's TLS).
- **Credentials only via env.** The five settings below go in `.env`.
  Each restic call gets a minimal environment (repository, password,
  the two S3 keys, a cache dir): the database URL, Stripe and SMTP
  secrets never reach it, nothing secret is on its command line, and
  the restic password and both B2 key values are added to the secret
  scrubber, so no Housekeeping response, audit row or status file can
  carry them.
- **A wrong key fails fast and by name.** restic 0.19.1 does not exit
  on a bad key or a missing bucket; it keeps retrying with backoff
  (seen against MinIO: `Stat: The request signature we calculated does
  not match…`, retried for minutes). The first call of each run (`restic
  cat config`) is therefore cut off after `OFFSITE_PROBE_TIMEOUT_MS`
  (default 2 min) and the error restic kept retrying on is recorded.
  Exit code 10 ("repository does not exist", restic ≥ 0.17.0,
  https://restic.readthedocs.io/en/stable/075_scripting.html) makes
  the app run `restic init` once.

**Not configured is never green.** Until all five of
`OFFSITE_B2_KEY_ID`, `OFFSITE_B2_APPLICATION_KEY`, `OFFSITE_B2_BUCKET`,
`OFFSITE_B2_ENDPOINT` and `RESTIC_PASSWORD` are set, the self-checks
`backup.offsite.fresh` and `backup.offsite.drill` report
**`not-configured`** (a status of its own: never counted as a pass, and
it does not fail the run), `GET /api/housekeeping/offsite` lists the
missing names, and `POST /offsite/run` / `/offsite/drill` answer 409.

**Freshness.** `backup.offsite.fresh` fails when the last run failed
(with restic's error), when no off-site backup has run yet, or when the
last success is older than `OFFSITE_MAX_AGE_HOURS` (default 36).

**Restore drill.** Weekly (`OFFSITE_DRILL_INTERVAL_HOURS`, default
168; also on `POST /offsite/drill`) the app restores the latest restic
snapshot into a fresh temporary directory and checks it against its own
manifest: the sha256 of `db.json` and `settings.json`, the row count of
every table in `db.json`, the export file count and bytes, and that the
manifest is byte-identical to the local copy when that still exists.
The temp directory is then removed. Production data is never touched.
`backup.offsite.drill` fails when the last drill failed, when none has
run, or when the last one is older than `OFFSITE_DRILL_MAX_AGE_HOURS`
(default 192). The drill checks the restored files; it does not load
them into a database (that is the plan's Phase 3 throwaway-stack drill).

**Setup (V, once):**

1. In the Backblaze console, **B2 Cloud Storage → Buckets → Create a
   Bucket**: a new name, privacy **Private**. Note the **Endpoint**
   shown on the bucket's details (for example
   `s3.us-west-004.backblazeb2.com`).
2. **Application Keys → Add a New Application Key**: allow access to
   **that bucket only**, type **Read and Write**. Copy the `keyID` and
   the `applicationKey` immediately: B2 shows the application key once.
3. Make a long random restic password (a password manager's generator
   is fine). **Store it in your password manager AND on paper** kept
   somewhere safe off the server. restic: "Losing your password means
   that your data is irrecoverably lost"
   (https://restic.readthedocs.io/en/stable/030_preparing_a_new_repo.html).
   The server cannot help you here: the password is the only key.
4. On the server, in `.env`:
   `OFFSITE_B2_KEY_ID=<keyID>`, `OFFSITE_B2_APPLICATION_KEY=<applicationKey>`,
   `OFFSITE_B2_BUCKET=<bucket name>`,
   `OFFSITE_B2_ENDPOINT=https://<endpoint from step 1>`,
   `RESTIC_PASSWORD=<password from step 3>`. Then
   `docker compose up -d --build app`.
5. As admin: `POST /api/housekeeping/offsite/run` (creates the restic
   repository on first use and uploads the first backup), then
   `POST /api/housekeeping/offsite/drill`, then
   `POST /api/housekeeping/self-checks/run`: `backup.offsite.fresh` and
   `backup.offsite.drill` should both pass. From then on the schedule
   does it by itself.

Not verified against real B2: this was proven against MinIO's S3 API
(below), not a Backblaze account; whether a bucket-restricted key is
enough for restic's first `init` against B2 is confirmed only by step 5
on the real bucket. External alerting (email or a dead-man's switch
when a check goes red) is not built: the red self-check is the alarm,
so someone has to look.

**How it was proven** (2026-10-25, throwaway compose project
`beuk-backup`, no published host ports: app built from this tree, the
`postgres:16-alpine` db, and MinIO
`cgr.dev/chainguard/minio@sha256:268d68a2…` standing in for B2's S3
API):

- The **scheduler** fired by itself 30 s after boot:
  `backups.scheduled created` → `offsite.backup pushed` ("initialised
  repository") → `offsite.drill pass`, with a share, two comments, a
  reader and a job in the backup.
- **Encrypted at rest:** the bucket held only restic's layout
  (`config`, `keys/…`, `index/…`, `snapshots/…`, `data/xx/…`). A byte
  grep of the whole MinIO volume for the manuscript title, a comment
  and the admin email found **0** hits; the same grep finds them in the
  local backups' `db.json` (positive control).
- **Retention ran:** after four backups on one day, `forget --prune`
  removed two snapshots and their packs; `restic snapshots` listed the
  two that restic 0.19.1's policy keeps (the newest daily, and the
  oldest as "oldest daily/weekly/monthly snapshot").
- **Drill passed:** file hashes matched, every table's row count
  matched the manifest (`shares=1 share_comments=2 share_readers=1
  jobs=1` …), manifest identical to the local copy.
- **Restore on real Postgres:** after deleting a comment and the job
  and revoking the share, restore through `POST /restore` brought all
  of it back (job result `[1, 2]` and the share's array snapshot
  intact) and its verification run passed. This run also caught that
  restore removed the export directory itself, which in Compose is a
  volume mount point: `EBUSY: resource busy or locked, rmdir
  '/data/exports'` after the database had committed. Restore now
  empties the directory instead.
- **Broken credential:** with a deliberately wrong application key,
  `POST /offsite/run` answered 502 and `backup.offsite.fresh` went red
  with restic's own error ("…The request signature we calculated does
  not match the signature you provided. Check your key and signing
  method."); the wrong key appears nowhere in the status file.

**Promotion flow:** the deploy marks the working tree clean
(`TREE_CLEAN=true` or a `.tree-clean` marker file — see `.env.example`).
An admin then: (1) runs Self-checks on the current build stamp,
(2) records a human sign-off (`POST /promote/sign-off`), (3) calls
`POST /promote`. The gate refuses with named reasons unless all three
preconditions hold for the **current** build stamp; on success it
writes `PROMOTION_MANIFEST.json` (scrubbed, atomic) and an audit row.

**The streak is forgiving, by design.** Days are server-stamped
(`streak_days`). A ledger (`streak_freezes`) records days covered without
activity: `pause` (planned ahead, free) and `repair` (auto-applied by the
heartbeat after a missed day, consuming the user's freeze balance —
new accounts start with 1). Current/longest streaks are computed server-side
from activity + freeze days.

## Shares: the book's Contents page, tappable (BEUK:sharecontents)

V, 2026-12-09: "we want it tappable and easier. Lets not cut corners, these beta readers could be potential future
Beuk subscribers". V chose "Both": the book's own Contents page comes into the share, each entry a link, and a new
reader starts there; a Contents link in the reader bar leads back from every page; the folded chapter menu stays.

- **The engine** (`src/book/look/closure.ts`): the look's Contents section is built with the HTML export's targets
  (`tocHrefOf(tocAnchors())`, `#sec-…`), and every raw section names its own target (`anchor`, "" when unlisted).
- **The stored look** (`src/shares/look.ts` `prepareLook`): front pages are the title page, the copyright page and
  now the Contents page, the last at its place in the book (before the first reading-copy section after it). It is
  stored with `contents: true` and takes no comments. `pointContents` turns each `#sec-X` into `#c-<i>` (i = the
  index in the stored look of the section whose anchor is X); an entry whose section the share does not carry (a
  Part with only a title) or which has no words (an untitled title page) is set as text, never a link that leads
  nowhere or says nothing.
- **The reader page** (`src/shares/reader.ts`): the share shows one page per request, and the sanitizer keeps an
  href only as an in-page fragment, so `#c-<i>` becomes `/read/<token>?c=<i>` after the second sanitize, on the
  Contents page only. No `?c=` (the route passes `chapter: null`): the Contents page, else the first page. The
  header has `<a class="rd-contents">` (aria-current on the Contents page); a share without a Contents page (the
  plain copy, or a look stored before this) has `<button id="rdContents" hidden>`, which the page's script reveals
  and which opens the chapter menu (`#rdNav`) and focuses its current entry.
- **Tap and keyboard**: each entry is a real link (Tab, Enter); `.rd-booklook a.toc-link` gets padding .65rem with
  the same negative margin, so the tap target is 47px high and no line of the book's layout moves (measured in
  Chromium at 1280 and 390 wide); a focus ring; an underline under a mouse only.
- **Page turns (2a)**: every jump is a plain `?c=` link, so a paged view can take the same links.
- **Old shares**: a look stored before this has no Contents page and keeps opening on its first page; it gets the
  Contents button for the chapter menu. Not rebuilt.
- Tests: `tests/share-look-prepare.test.ts` (place, flags, every entry's target, a share that carries one chapter),
  `tests/share-look-routes.test.ts` (opens on Contents, entry links, the way back, the no-Contents button),
  `tests/share-look-closure.test.ts` (the look's sections equal the standalone page's with the section ids taken
  out). The reader pages' pins (`tests/fixtures/reader-open-page.html`, `site-pages-identity.json`, 8 reader pages)
  were re-recorded after a proof that each new page is the old one plus exactly these additions.

## Print: page numbers in the Contents (BEUK:tocnumbers)

V, 2026-12-26: every entry of a printed book's Contents page has a page number, in every book that prints page numbers.
There is no switch. With Page numbers set to none, the print file is byte for byte what it was. The EPUB, the HTML and
the Word file have no numbers, and the Index of First Lines has none either.

- **Which number.** `counter(page)` of the page the section starts on: the first page of the file is 1 and blank pages
  count, whether or not that page prints its number (a chapter opening, a title page). Print uses the same figures in
  every language, so the Contents does too. A chapter that opens on a full-page picture starts on the picture's page,
  where its Contents link leads.
- **The studio leaves the room.** `printTocNoOf` hands `sectionHtml` an `opts.tocNo`, and each entry ends with
  `<span class="toc-no" data-for="ps-k"></span>`. `printContentsCss` keeps an empty slot out of the layout, so a print
  file nobody fills in (the browser's own Print) looks as it always did. A filled one leaves its title the same room for
  any number up to four figures, so numbers can go in without moving a line. A long title wraps, and its number stands on
  its last line.
- **The renderer writes the numbers** (`deploy/renderer/contents.mjs`, `printBook` in server.mjs). Chromium cannot:
  `target-counter` prints nothing there. A book the engine sets, or one with blank pages, knows its starts before its last
  print, so this costs no print when the engine's count is right. A book the browser lays out in a single pass is printed
  twice.
- **A number is checked in the file it is printed in.** The finished PDF's own named places must give every section
  listed the page its number says. If they do not, the book is printed again from what they said, and after that it is
  printed with dots alone, as before. The same happens when a listed section is not in the file, or there is no time to
  print a second time.
- **What is said.** The answer's `x-beuk-contents` header (`entries=28; numbered=28`, or `numbered=0; reason=` `time`,
  `moved` or `unknown`) goes into the job's result as `contents`, and a PDF without its numbers says so in the same
  report as the engine's (`ft.contents`).
- **The Print Interior View** writes its own pages' numbers into its Contents page (`pivContentsNumbers`).
- Tests: `tests/print-contents.test.ts` (the finished PDF, read back), `studio/test/toc-numbers.test.ts`.

## Studio: Contents links in every output (BEUK:toclinks)

V, 2026-12-08: the Contents page links to the sections it lists in the studio preview, the print PDF, the Word file
and the HTML export. The EPUB has linked its entries since #101 (`epubFiles` hands `sectionHtml` an `opts.tocHref`
that names each section's file). The other outputs now hand in their own targets the same way. The label, its
order and the dots leader are unchanged; only an `<a class="toc-link">` wraps the label.

- **Targets.** `tocAnchors()` (after `tocTree()` in client/index.html) maps each section the Contents page lists, a
  part and its children included, to `sec-<its id>`. It returns `null` when no Contents page is in the book, so such a
  book gets no id, link or bookmark and is written byte for byte as before.
- **HTML export** (`buildStandaloneHtml`): each listed `<section class="book-section">` gets `id="sec-…"` and each entry
  `href="#sec-…"`.
- **Preview** (`renderPreview`, `initPreview`): the Contents page is drawn with `href="#sec-…"`. A click on
  `a.toc-link` in `#pageFlow` is taken and opens the section through `deskGoToSection`, as the desk rail does. The
  studio's `syncEditor` hook then selects it in the editor.
- **Word** (src/book/docx/docx.ts, generated into the page by `npm run engine`): `docxTocMarks` numbers the sections
  Word's Contents page lists (`docxTocListed`). `composeDocxDocumentSection` writes the section
  (`composeDocxSectionBody`), then `docxMarkSection` puts `<w:bookmarkStart w:id="N" w:name="_BeukSecN"/><w:bookmarkEnd
  w:id="N"/>` at the start of its first paragraph, after its properties. Each Contents entry's runs, unchanged, sit
  inside `<w:hyperlink w:anchor="_BeukSecN">`. A name starting with `_` hides the bookmark from Word's list.
- **Print** (`buildPrintHtml`): only with `state.printTocLinks === true`, the book's "Clickable contents (for a PDF
  read on screen)" switch. The entries then link to the print sections' own `id="ps-<k>"`. Chromium's PDF keeps them
  as link annotations with named destinations (measured on Chromium 149 with Playwright's `page.pdf()`, 2026-12-09;
  the browser's Save as PDF uses the same backend, not measured separately). The press file never carries them:
  `storeMakePrintJob` builds through `buildPrintHtmlForPress()` (`printForPressNow`), the switch on or off. PDF/X-1a
  allows no annotation inside the page, and printer acceptance of links was not verified (V's ruling: opt-in).
  `serializeBook` writes `printTocLinks: true` only when on (`OPTIONAL_TOP_LEVEL`), so every book saved before reads
  and writes as it did.
- **Baselines.** The outputs recorded on main before this (`docx-standard`, `fine-tune-standard`, `across-onepage`,
  the copyright baseline) are compared with exactly the links taken out (studio/test/toc-links-strip.ts); a `.docx`
  size is main's plus the links' bytes. The print interior needs no strip: with the switch off it carries no link.
- **Tests:** studio/test/toc-links.test.ts (HTML, Word, print), studio/test/toc-links-preview.test.tsx (the preview),
  studio/test/print-ui.test.tsx and print-data.test.ts (the switch, the saved key).

## Studio: ACX audio script export (client-only)

Export → **Audio Script for ACX (Audible)** opens a summary screen and
downloads `<title>-audio-script.zip`, built entirely in the browser
(JSZip; no server call, no audio recorded):

- `DOCX/` and/or `TXT/` narrator scripts, one per file in ACX order —
  `00 Opening Credits`, one file per narrated section (each opening with
  its spoken section header), `NN Closing Credits`. Credits are filled
  from the book's title, subtitle and author plus a narrator name field.
- Footnotes become `[NARRATOR DECISION — footnote n: …]` notes, pictures
  `[IMAGE: alt text]`, scene breaks `[PAUSE — scene break]`. The table of
  contents, title-page family, copyright, frontispiece and colophon are
  left out by default (each can be switched back on); part dividers are
  read at the top of the next file.
- `Pronunciation Guide` — candidates are auto-detected (capitalised
  names used mid-sentence that never appear in lower case, accented and
  italicised words; Beuk has no dictionary, so they are labelled
  guesses). The author's "sounds like" / IPA entries are saved with the
  book (`serializeBook().audio`) and noted inline at first occurrence.
  "Listen" previews an entry with the browser's own speech voice.
- `Retail Sample - suggestion.txt` and `Audio Script Summary.txt` (per-file
  words and estimated minutes, the words ÷ 9,300 math, warnings, sources).

Rules come from ACX's help pages, cited in the code next to each
constant: [submission requirements](https://help.acx.com/s/article/acx-audio-submission-requirements)
(one file per section, separate credit files, ≤120 min per file, retail
sample ≤5 min from the first five minutes, credit wording),
[9,300 words per hour](https://help.acx.com/s/article/how-long-will-my-narrated-audiobook-be)
(an average — every length shown is an estimate), and
[no table of contents](https://help.acx.com/s/article/producing-and-recording-your-audiobook).
ACX's pages give no rule for footnotes, pictures or the copyright page,
so the scripts leave those calls to the author/narrator. Audio specs
(bit rate, levels, room tone) apply to recordings and are reported as
not checked.

## Studio: submission manuscript (client-only)

Export → **Submission Manuscript (.docx)** opens a dialog and downloads
`<title>-manuscript.docx` in standard manuscript format (the Shunn
convention agents and publishers ask for), built in the browser with
JSZip — no server call.

- **Title page**: the writer's contact block top left (legal name,
  postal address, phone, email — single-spaced; empty fields are left
  out, never filled in), the approximate word count top right
  ("about 85,000 words"), the title in capitals halfway down, the
  subtitle if the book has one, and "by" + byline. The capitals are a
  look: the file holds the title as the book stores it, in a run whose
  own property is all capitals (`<w:caps/>`); its letters are never
  rewritten. The header's title is set the same way, and the dialog's
  preview shows the stored title through `.ms-caps`
  (`text-transform: uppercase`). The byline is a pen
  name typed in the dialog, else the book's author. The contact block,
  pen name, header surname and page choices ride in the book file
  (`serializeBook().manuscript`); a book without them starts empty.
- **Word count rounding**: to the nearest 1,000 at 10,000 words and
  above, to the nearest 100 below that (never below 100). It counts the
  body sections (chapters, prologue, epilogue, parts) with the studio's
  own `sectionWords`; character-counted languages say "characters".
- **The text**: 12 pt Times New Roman (Courier New option), double
  spacing (`w:line="480"`), one-inch margins, 0.5 in first-line
  indents, no space between paragraphs, left-aligned (ragged right),
  hyphenation suppressed; US Letter by default, A4 option. Each body
  section starts on a new page with its heading ("Chapter 1: Arrival")
  centred a third of the way down; scene breaks are a centred `#`;
  `END` is centred after the last section. A "Surname / TITLE / page"
  header sits top right on every page of the text; the title page is
  its own section with no header, and the first page of the text is
  page 1. Italics stay italic, or become underlines (option, for
  older markets).
- **Reuse, not a second Word writer**: the body is
  `docxContentParas` — the Word export's own reading of emphasis,
  notes, lists, quotes, containers and redactions — re-dressed: a
  manuscript style sheet under Beuk's own style ids (verse keeps its
  line breaks, a transcript its speakers, a log its monospace; blocks
  set apart are indented a full inch), picture placeholders and their
  captions dropped, column breaks dropped, inks dropped, `* * *` made
  `#`, links set as their words. Redactions stay `█` blocks.
- **Left out, and listed in the dialog**: the book's typesetting
  (theme, fonts, drop caps, ornaments, running heads, page design),
  every front and back matter section by name (cover, half title,
  title page, copyright, epigraph, dedication, contents, about the
  author, also by, colophon …), and every picture (in-text pictures
  with their captions, plates, backdrops, scene pictures) with a count.
- **Notes**: Beuk's Word export writes no Word footnotes, so notes go
  on a "Notes" page after END, grouped by section — as text.
- **PDF**: not made by Beuk. The dialog says so: open the .docx in
  Word, Google Docs or LibreOffice and save as PDF.
- The manuscript's fixed words ("about … words", "by", "Chapter",
  "END", "Notes") are the format's English; the dialog says so for a
  book in another language.
- The Word import now also reads a lone `#` line as a scene break
  (`beautifyText` and its structural twin), so a standard manuscript —
  Beuk's or anyone's — comes back with its breaks.

Self-checks: `export.manuscript` (document.xml: title page, contact
block, word count, header, 480 line spacing, 12 pt, 1 in margins,
chapter page breaks, `#`, END, italics/underline, nothing typeset
leaks), `export.manuscript.contact-persists`,
`export.manuscript.wordcount`, and the async
`export.manuscript.roundtrip` (the .docx read back through Beuk's own
Word import).

## Studio: dictation language (client-only)

**The browser cannot detect which language is being spoken.** The Web
Speech API's `SpeechRecognition.lang` takes a single BCP 47 tag and, when
unset, falls back to the page's `<html lang>`; the spec defines no
spoken-language detection and no multi-language session
([W3C Web Speech API](https://webaudio.github.io/web-speech-api/#dom-speechrecognition-lang),
[MDN](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition/lang)).
Spanish speech heard as English comes out as English-shaped words. So the
studio never claims to auto-detect speech; instead:

- **Picker.** Right-click (or long-press) either mic — or tap *Change
  language* on the bar shown while listening — to choose the dictation
  language: the book's language (default), recent picks first, then every
  language Beuk has a recognition code for. The pick is saved with the
  book (`serializeBook().dictation = { lang, recent }`; `lang: ""` means
  "follow the book's language"). Switching mid-session aborts the old
  recogniser and starts a fresh one in the new language; words already
  final stay in the text, the unfinalised tail (heard in the old
  language) is dropped.
- **Suggestions from the text, never automatic.** For a writer who
  dictates (the mic exists in this browser and has been used), the bar
  under the toolbar reads the last ~1,500 characters of the open section
  with the same detector the importer uses (`detectLanguageInText`,
  confident results only). If it reads as another language than the
  dictation language: *"This section looks Spanish — dictate in Spanish?"*
  If the whole manuscript reads as another language than the book's, it
  offers to fix the book language (which also drives hyphenation, quotes
  and Read Aloud) and records that as a hand choice. Nothing changes
  until the writer taps; *Not now* dismisses it for that section/book.
- **Read Aloud** offers the matching voice when the open section reads as
  another language than the book; the switch applies to that section only
  and lasts for the session (voices are the device's — if none is
  installed for that language the popover says so).

Self-checks: `dictation.language-picker`, `dictation.language-suggest`,
`readaloud.section-language` (stubbed recogniser; client-only in the
server registry). The 12 non-English translations of these strings were
written by an agent and have not yet been reviewed by native speakers.

## Studio: Zen day cycle (client-only)

Zen's harbour sketch (horizon, distant harbour, still-water lines and
reeds — the small reader figure is gone) follows **the time spent in Zen
during this visit**, not the wall clock, and shows no numbers, clock or
progress of any kind.

- **Paper:** a cool, pale dawn with a low sun on the left; morning; a
  bright midday (the sun has climbed out of view and its light crosses
  the top of the frame); a golden afternoon with the sun high on the
  right; a soft dusk at about 90 minutes, the sun low between the boats
  and the lighthouse. Then it **holds** at that dusk — it never goes dark.
- **Candlelight:** dusk at entry, deepening night, the moon rising slowly
  in the left margin and nine stars appearing one by one; it holds at a
  calm moonlit night.
- **How.** A continuous phase 0 → 1 over 5,400 s. While Zen is open and
  the tab is visible one 30 s timer sets the wash colours, top-light
  position, water band and vignette edge (custom properties on `#zenArt`,
  registered with `@property` so they ease over 8 s) and the sun / moon
  and its water glint (CSS transforms on SVG groups, also eased). No
  animation-frame loop; the timer stops when Zen closes, when the tab is
  hidden (`visibilitychange`) and once the hold is reached. The time is
  kept in memory only: leaving and re-entering Zen continues the day; a
  reload starts a fresh dawn.
- **Reduced motion** (`prefers-reduced-motion` or the studio override):
  nothing glides — the sun or moon fades out, moves unseen and fades back
  in; the top light sits on two glow layers, its new position is set on
  the hidden one and the two crossfade (the position itself never
  transitions); and the light changes only every ~3.6 minutes (phase
  step 0.04).
- **Unchanged:** the title moment, the wash and vignette layers, the
  breathing dot, the sound cluster, and the sketch's opacity (`--zao`).
  The editor keeps its own opaque surface, so text contrast is untouched.
- **Hooks (tests only, never in the UI):** `window.beukZen.dayPhase()`,
  `setDayPhase(p)`, `dayTick()`, `dayClock(fn)`, `dayHidden(bool)`,
  `dayLight(theme, p)`, `dayBody(night, p)`, `dayTimerActive()`,
  `dayRunning()`.
- **Checks.** In-studio `zen.day.no-reader`, `zen.day.advances`,
  `zen.day.holds-at-dusk`, `zen.day.reduced-motion`
  (`runBeukSelfChecks()`; registered client-only in Housekeeping).

## Studio: Zen ambient sound (client-only)

Zen mode's sound toggle plays **pre-made sound files**, nothing
synthesized in the browser: gentle rain (a CC0 field recording by
Kresiek The Furry, OpenGameArt), soft waves (Dsw4's public-domain
recording of the Lake Ontario shore) and soft wind (rendered offline
for Beuk by `tools/sound/render_ambience.py`, seed 20261026, released
CC0). All three are free to use commercially with no attribution; the
earlier rain and wind (radio aporee uploads under a public-domain
*mark*, which is a label, not the recordist's waiver) were replaced in
round 6. Every source page, the exact licence line read on it, the
sha256 of the original and of the shipped file, the render command and
seed, and every edit are in `client/assets/sound/CREDITS.md`
(`tests/sound.test.ts` keeps that file and the folder in lock-step and
checks the size budget: ≤ 1.5 MB each, ≤ 4.5 MB together; today
3 × 954 KB).

- **Files.** `client/assets/sound/{rain,waves,wind}.mp3` — 0.5 s pad +
  60 s loop + 0.5 s pad, 44.1 kHz stereo MP3 128 kb/s, all mastered to
  −27 LUFS. For the recordings the loop seam is a 4 s equal-power
  crossfade; the render is periodic by construction. The pads are
  the loop's own tail and head, so the audio is periodic and the studio
  loops `[0.5 s, 60.5 s)` of the decoded buffer. That keeps the seam
  clean whatever MP3 encoder delay/padding a browser leaves in (measured
  in Playwright: Chromium and Firefox decode exactly 61.000 s, WebKit
  61.048 s). `tools/sound/build_loop.py` rebuilds the recordings and
  `tools/sound/render_ambience.py` re-renders ours
  (`tools/sound/README.md`).
- **Playback.** Web Audio: the first play of a scene fetches its file
  from this origin, `decodeAudioData`, one `AudioBufferSourceNode`
  (`loop = true`) through a gain into a master gain (0.7); ~2 s fades on
  start, stop and scene switches (a crossfade). No oscillators, filters
  or generated noise.
- **Honest status.** Opt-in only: entering zen never starts audio and
  sound never resumes on its own. The toggle reads "on" only while the
  AudioContext is actually running. While a file loads the popover says
  so; if it cannot load (offline before its first play), cannot be
  decoded, or the browser keeps audio suspended, the popover says that
  and nothing claims to play.
- **Offline.** The service worker keeps each file in
  `beuk-sound-v2` the first time it plays, so a scene that has played
  once plays offline.
- **Stored choice.** `beuk.zenScene.v1` — `rain` / `waves` / `wind`;
  the old synthesized `rain-drum` and anything unknown become `rain`.
- **Checks.** In-studio `zen.sound.opt-in` and `zen.sound.scenes`
  (`runBeukSelfChecks()`), plus two that need the network and the
  decoder, `zen.sound.files-decode` and `zen.sound.buffer-loop`
  (`window.runBeukAsyncSelfChecks()`; registered client-only in
  Housekeeping).

## Studio: Goals — the road so far, and History — what changed (client-only)

**The road so far (Goals).** A quiet line of the book's length over time,
between the goals and the habit calendar. Its data is the habit log
(`localStorage` `beuk.writelog.v1`), which now also keeps, under `len`,
the book's length at the studio's last observation of each day, per book
id (`len[bookId][YYYY-MM-DD] = words`). The log never kept a length
before this change, so days logged earlier — and every day the studio
was not open — have none: the line shows only days that were actually
observed, breaks wherever a day is missing (no line is drawn across a
gap; a lone day is a dot), and the section stays hidden until a book has
two such days. With a project target set it is drawn as a level line;
with a deadline ahead as well, a dashed line runs from today's length to
the target on the deadline — the steady pace, `(target − today) / days
left` words a day (the key shows `goals.linePace`'s rounded-up figure),
labelled as a pace, not a prediction. No pace line once the target is met
or the deadline has passed. Inline SVG at the room's own pixel width
(legible at 390 px, redrawn on resize); hover or tap for a crosshair and
date + words; the chart is one tab stop and the arrow keys / Home / End
step through the days with a polite live readout; a visually hidden table
lists every logged day. Colours are the studio's tokens: the book's line
`--ins-a`, the target `--zen-leaf` (the Voyage blue and its Candlelight
tint), the pace a neutral `--ink-2` dash, text in text tokens. The time
axis runs left to right in every language, Arabic included.

**What changed since each snapshot (History).** Each snapshot row shows
its change against the book as it stands now — "+1,240 words since",
"−310 words since" or "same length as now" (snapshot `words` vs
`bookWordTotal()`, plural per language). A snapshot's detail opens with
**Since this snapshot**: sections matched by id, grouped as *Added
since*, *No longer in the book*, *Left out of the book since* /
*Brought into the book since* (the sidebar eye flipped) and *Changed*
(word count moved, or the text changed at the same length — "same
length, edited"), each with its signed word change and a small centred
bar. Both sides are counted by the same rule as the chip and
`bookWordTotal()`: `snapshotSectionWords` (the snapshot against its own
meta), with a section left out of the book counting for nothing. A
section edited or added while left out is listed as "left out of the
book, not counted". So the section deltas always sum to the chip's
change. Computed on the
device from the stored snapshot; nothing new is stored. Automatic
snapshot labels are unchanged.

Self-checks (client-only in Housekeeping): `goals.road.only-logged-days`,
`goals.road.pace-line`, `history.delta.words`, `history.delta.sections`.

**Compare, word by word (History, `BEUK:compare`).** Every *Changed* row
in a snapshot's *Since this snapshot* list has a **Compare** button that
opens that section's snapshot text against its text now, under the row.
Paragraphs are matched first (`histLcs` over whole paragraphs, spacing
ignored), then the words inside each changed pair (`histWordDiff`:
common start and end trimmed, then a longest common run over words), so
a long chapter stays fast and an edit stays inside its own paragraph. A
pair too large to compare word by word (more than 4,000,000 cells) is
shown whole, removed then added. What the snapshot had is struck
through (`<del>`), what is new is underlined (`<ins>`), each with a
screen-reader word; a paragraph cut since is shown whole and struck, a
new one whole and underlined; a changed title or subtitle gets its own
line. *Changes only* (the default) folds unchanged paragraphs into
"Unchanged paragraphs: n"; *Whole section* shows them. The summary counts
the words added and removed. Computed on this device from the stored
snapshot; nothing is stored and the book does not change.

The sample ships with one snapshot of its own, **"Chapter One, an
earlier draft"** (`sampleDraftSnapshot`): the book as loaded, with three
of Chapter One's paragraphs in a plainer earlier wording and one
paragraph the revision cut, so Compare has a real then-and-now on first
open. Each edit names its paragraph by its opening words; if the
sample's text no longer has one, no snapshot is made. Removing the
sample removes that snapshot and keeps the writer's own History.
Self-check: `history.compare.words`.

## Studio: Goals — writing days, a plan from the deadline, pace, written vs kept (client-only)

All of this lives in the existing **Goals** room and the sidebar's goal
lines; nothing new appears anywhere until the writer sets it.

**Writing days.** Seven weekday toggles (Monday first, as the habit
calendar). Default: every day. At least one stays on. Stored with the
book's goals as `goals.days` (Sun..Sat, `Date.getDay` order) — kept only
when it differs from "every day", so books with plain goals keep their old
shape. **The deadline day counts** (`goals.dlDay`, default off: the
deadline is the hand-in day, as in Scrivener's "Allow writing on day of
deadline").

**Set my daily target from the deadline** (`goals.auto`; needs a project
target and a deadline, otherwise the switch rests and says so). The daily
target becomes `ceil(words left at the start of today ÷ writing days
left)`, today included when it is a writing day (`goalPlan`). Today's
words count toward today, so the figure holds still while you write; it
is worked out from the numbers as they stand each day, so a missed day
spreads over the days still to come, and words removed raise it. The room
shows the arithmetic under the daily line — "15,000 words left over 10
writing days → 1,500 a day" (Scrivener's own example). On a rest day:
"Today is a rest day; words you write still count", and the words left
spread over the writing days ahead. Passed deadline, target reached, no
writing days left, and no target/deadline each get one plain sentence and
no number. While it is on, the daily field shows the figure, read-only;
the separate "N words a day from here" line steps aside so two figures
never sit side by side. That "from here" pace (and the road chart's key)
now also counts writing days; with every day a writing day and the
deadline day off it is exactly the old calendar figure.

**On pace** (`goalOnPace`). When a deadline is set (or changed) in the
room, the book's length that day is stored as the start point
(`goals.start = { day, w }`, rides the book). A book that had a deadline
before this change gets its start point the first time Goals is opened —
from that day, never earlier. One line, in the room and the sidebar:
"On pace with the straight line from <date>." / "Behind by N words…" /
"Ahead by N words…", against the straight line from the start point to
the target on the deadline, stepped by writing days and read at the start
of today (only writing days already behind you are asked for, so a
morning never opens behind). "On pace" means within 1% of the whole
distance or 10 words. Nothing shows past the deadline, once the target is
reached, or without a start point. No red, no countdown.

**Written and kept.** The day log (`beuk.writelog.v1`) only ever kept one
net figure a day, floored at zero, so it cannot say what was written and
what was taken away. From the first observation after this change it also
keeps, per book, every rise in the count (written, `a`) and every fall
(removed, `r`) — the same count movement at the same funnel
(`updateStats` → `wlogObserve`), so imports and book arrivals never
count: `wlog.ar[bookId] = { from, days: { YYYY-MM-DD: { a, r } } }`.
`from` is the first day kept; if that day already had words in the old
tally the split starts the next day, so no day is half-counted. Nothing
before `from` is estimated or back-filled. The room shows Today / Last 7
days / Last 30 days: Written, Removed and Kept (net, signed), and "From
<date>, when the log began keeping words written and removed" whenever
the period starts before the split did. "Written" is count movement
observed at each edit, so replacing five words with three reads as two
removed, not five removed and three written.

**Rest days don't break the streak.** The local streak steps over every
day that is not a writing day (`goalStreakBridges`): Friday → Monday
continues on weekdays-only, a missed writing day still ends it, writing
on a rest day adds to it, and a rest day today reads "N-day writing
streak — today is a rest day. The streak is safe." The streak uses the
writing days of the book on the desk. The server streak shown when signed
in is computed by the server and does not know writing days yet.

**Just write** (`beuk.justwrite.v1`, per browser). Pauses the goal lines
beside the stats, the streak line ("Just writing — tracking is paused."),
and the room's progress, pace, written-and-kept, road and calendar; a note
in the room says so. Words, the streak and the split are still logged.

**Clear tracking data.** A button in the room's Tracking section; asks in
the studio's own confirm dialog (`cloudConfirm`, the safe choice holds
focus — never `window.confirm`). Yes wipes, on this device, the habit log
(days, the road's lengths, the written/removed split) and the local
streak, and restarts the pace line's start point from today. The goals
themselves stay and no section, meta or history is touched.

Self-checks (client-only in Housekeeping): `goals.deadline.daily`,
`goals.pace`, `goals.kept`, `goals.restdays.streak`,
`goals.justwrite.clear`.

## Studio: Story Insights (client-only)

The **Insights** button in the sidebar's tools row opens a quiet report on
the book on the desk. Everything is computed in the browser from the
manuscript as it stands — nothing is sent anywhere, no AI is involved,
and nothing is graded. Sections, in order (`INS_RENDERERS` in
`client/index.html`; another section joins by splicing its renderer in):

- **At a glance** — words (the sidebar's own count), chapters (body
  sections typed *chapter*, with any other body sections noted), reading
  time, pages, average sentence length and the share of dialogue.
  Reading time uses the studio's one pace, **238 words a minute**
  (`READ_WPM`; the sidebar statistics use the same) — the average silent
  reading rate that Brysbaert's 2019 meta-analysis of 190 studies
  (18,573 readers) found for adults reading English non-fiction; fiction
  ran a little faster, at 260 wpm
  (M. Brysbaert, "How many words do we read per minute? A review and
  meta-analysis of reading rate", *Journal of Memory and Language* 109,
  2019, [doi:10.1016/j.jml.2019.104047](https://doi.org/10.1016/j.jml.2019.104047)).
  Pages are the reading desk's own measured count for the device on the
  desk; until the desk has measured the book as it stands the card says so
  instead of showing a number. The sidebar's page count is the same
  measured number (its note names the device); before the desk has
  measured the book once it falls back to a rough 250 words a page, and
  while the writer types it keeps the last measurement until the desk
  re-measures.
- **The words that carry the book** — the 20 most-used words in two
  columns, with stopwords and **Beuk's own filler lists** set aside
  (`INS_FILLER`, per book language: speech tags such as *said*/*asked*,
  contractions, very common verbs, adverbs and counting words; en, es, fr,
  de, it, pt, nl). A possessive counts with its word (*Mara's* → *mara*).
  How often each comes up per 10,000 words is on hover and for screen
  readers.
- **Chapter rhythm**, **Cadence** (average sentence length) and
  **Reading ease** — one chart each (never two scales on one chart). Hover
  or keyboard focus on a chapter shows its words, average sentence,
  dialogue share and reading ease; click, Enter or Space opens the chapter.
  Arrow keys move along a chart (mirrored in right-to-left interfaces).
- **Reading ease** is the Flesch Reading Ease score,
  206.835 − 1.015 × (words ÷ sentences) − 84.6 × (syllables ÷ words)
  (Rudolf Flesch, "A new readability yardstick", 1948; formula as given at
  [Wikipedia: Flesch–Kincaid readability tests](https://en.wikipedia.org/wiki/Flesch%E2%80%93Kincaid_readability_tests)).
  It was built for English, so it is shown for English books only (other
  languages get a one-line note). Syllables are counted by a rule of thumb
  (vowel groups, a silent final *e*, *-es*/*-ed* endings), so the UI calls
  every score approximate. No grade levels or "difficult" labels are shown.
- **Dialogue and narration** — each chapter's row is a button that opens it.
- **Sentence variety** — a histogram of sentence lengths (1–5, 6–10 … 36–40,
  41+ words) for the whole book or one chapter, with a computed caption
  (most common length, median, the length nine in ten stay within).
- **Words to look at** — Beuk's own short lists of filter and hedge words
  (`INS_CRUTCH`), counted exactly as listed (no guessed inflections), per
  10,000 words, with the three chapters (of 150 words or more) where each
  gathers most as buttons. English: *felt, saw, heard, realized/realised,
  noticed, seemed, just, very, really, quite, suddenly, began to, started
  to*, plus words ending in *-ly* (a suffix heuristic, labelled approximate,
  with a list of common non-adverbs such as *family*, *lovely*, *only*
  left out). Spanish, French and German have their own lists (Spanish adds
  *-mente*); books in other languages see a line saying the section reads
  those four languages for now. The copy presents them as words to look
  at, not mistakes.
- **Echoes** — phrases that return three times or more (unchanged).

Every chart is inline SVG drawn with the studio's palette tokens
(`--ins-a`, `--ins-b`, `--muted`, `--line`), carries a visually hidden
table as its text equivalent, and is drawn at the modal's real width (so
it stays legible at 390 px). Results are cached per book revision (each
section's id, order, inclusion, type, titles and a hash of its text, plus
the book and interface language): reopening an unchanged book draws from
memory, any edit recomputes. Measured in headless Chromium (Playwright
1.49 container): the 24,825-word sample computes from cold in about
120 ms and is computed and drawn in about 200 ms; a ~99,000-word book
(the sample plus three copies with each sentence's words shuffled)
computes from cold in 430–470 ms; a reopen of an unchanged book is a
cache hit in under 1 ms. Client self-checks: `insights.glance.numbers-true`,
`insights.chart.click-opens-chapter`, `insights.crutch.counts`,
`insights.sentences.histogram`, `insights.readability.en-only`,
`insights.perf` (sample under 600 ms from cold, cache hit on reopen).

## Studio: Story Insights — Names on stage (client-only)

The last section of Story Insights is a heatmap of the names a book
keeps returning to: rows are the most-mentioned names (up to 12, by total
mentions), columns are the body sections in book order, and each square's
shade is that name's mentions **per 1,000 words of that section** (the
same `sectionWords` count the sidebar and the Rhythm chart use), in five
steps of one hue (`--ins-a`) on the modal surface. A square with no
mention shows an en-dash, never a pale fill; the legend prints the
lowest and highest rates actually shown (one decimal below 10; a rate
above zero that would round to 0.0 reads "<0.1", so a shaded square is
never labelled 0). Hover or focus a square for
"Mara — Ch. Three · The Wrong-Way Water: 6 mentions"; click it (or Enter)
to close Insights, open that section and select the first mention in the
editor. Cells are one keyboard stop (roving tabindex; arrows, Home/End,
mirrored in RTL); a visually-hidden table carries every count for screen
readers. The plot is inline SVG (`preserveAspectRatio="none"`, so the
cells fill the width at 390 px and 1440 px alike, with a non-scaling 2px
surface gap); the labels are HTML.

It says **names**, not characters: the rule is capital letters, and
capital letters cannot tell a person from a harbour or a ship. The copy
says so, and calls the rule what it is — Beuk's own rule of thumb, not a
reading of the story. The rule (`castCompute`, pure over sections,
language and title):

- a word is a candidate when it is capitalised at least once somewhere
  that is not the start of a sentence, a paragraph or a quotation, and
  it is written in lowercase at most one time in ten;
- it must be used at least N times — N = round(words / 8,000), between 3
  and 12 — and in at least two sections;
- two capitalised words side by side form one name when the pair
  recurs ("Captain Hale", "East Bank", "Mr. Venn"); a pair whose parts
  are each a name on their own and mostly appear apart (a first and last
  name) is counted as its parts;
- possessives merge ("Mara's" → Mara); stopwords, pronouns,
  interjections, days, months, titles on their own (Mr, Captain — they
  stay as part of the name after them), heading words (Chapter, Part,
  Prologue…) and the book's own title words never count; ALL-CAPS words
  and markdown heading lines are skipped;
- German capitalises every noun, so there a word that mostly follows an
  article (der/die/das/ein…) is left out, and a note says ordinary nouns
  may still slip in;
- a book whose letters are mostly caseless (Arabic, Hebrew, Japanese,
  Chinese, Korean, Devanagari, Thai… — measured on the text, not the
  language setting) gets a short note instead of guessed names.

On the sample (24,825 words, N = 3) it finds 32 names; the 12 shown are
Mara 120, Tomas 60, Gullwick 48, Nell 38, Agnes 29, Petra 25, Rill 22,
Mr. Venn 20, Cormorant 18, Miss Vane 17, Venn 17, East Bank 16.
Exact spellings stay separate rows (Vane, Miss Vane, Elias Vane): Beuk
does not decide they are one person.

**Hide a name.** Each row has a quiet hide control; hidden names are
kept with the book in `meta.castHidden` (an array of the names as shown,
deduplicated case-insensitively, absent when empty) — `serializeBook`
copies meta whole, so the list rides through IndexedDB, shelf sync,
History snapshots and the backup file; `applyBookDoc` reads it strictly
from the arriving book, and importing a new manuscript clears it, so one
book's hidden names never leak into the next. "Hidden names (n)" lists
them with "Show again".

**Cost.** Computed when Insights opens, cached by an FNV-1a hash of the
body sections (id, type, number, title, text), the book's title and
language and the UI language. Measured in headless Chromium: 50 ms on the
sample; 139–213 ms cold (two runs) and under 2 ms cached on a 97,379-word
book (the sample's body four times over).

Self-checks (client-only in Housekeeping): `insights.cast.detects`,
`insights.cast.hide-persists`, `insights.cast.caseless-note`. Strings:
all 13 UI packs, with Polish, Russian and Arabic plural forms.
## Studio: Covenant (client-only)

The **Covenant** (sidebar tool row → **Covenant**) keeps the people, places and things of a book with the book. It is AI-free: the entries are written by the writer, and Beuk only finds where their names appear in the text, on the device.

**Name.** The feature was called *Story Bible* (sidebar button *Bible*) until 2026-10-27 and is now **Covenant** in every user-facing string. Only the name changed: the code identifiers (`bible*`, `#modalBible`, `#btnBible`), the i18n keys (`bible.*`, `side.toolBible`), the self-check ids (`bible.*`) and the book-file key `bible` stay as they were, so saved books open unchanged. The export file is now `<title>-covenant.json`, but its format id stays `"beuk-story-bible"`, now version 2 (it adds facts, links, changes, the AI setting, scope and the writer's fields), so an old `-story-bible.json` (version 1) export imports into this studio with those absent, and an older studio reading a `-covenant.json` export takes the version 1 fields and ignores the rest. Per-locale names: Covenant, Pacto (es), Pacte (fr), Pakt (de), Patto (it), Pacto (pt), Verbond (nl), Przymierze (pl), Завет (ru), Ahit (tr), الميثاق (ar), 盟約 (ja), 盟约 (zh).

- **Entries** are of five types — Character, Place, Thing, Group, Lore — each with a name, aliases ("Also called": nicknames, short forms), a one-line description, free notes, an optional picture from the book's image library, and tags. A picture an entry wears counts as a use in the image library (role "picture of an entry"), so the unused-picture cleanup never takes it; deleting it there clears the entry's picture and Undo puts it back.
- **Changes, links and quick facts.** An entry can also hold *changes* (a note pinned to a passage by a quoted anchor that follows its passage through text added around it and chapter moves; a change whose pinned words are edited, or whose passage is deleted, is flagged to be marked again or removed, never dropped on its own; any change can be removed from Story so far, with Undo), *links* to other entries with a short label (shown from both ends), *quick facts* (fields the writer defines per type, with fantasy, science fiction and nonfiction starter sets) and an *AI context* setting (stored, hidden until BYOK exists). The card shows "Right now" (the latest change at or before the cursor) and folds Story so far and Details (a read-only formatted view of the Notes); Where it appears stays below the form. A change is marked from the desk with **Alt+M**, or, while underlines are on, from the small "Mark a change for …" menu that appears on selecting near a name; margin dots show where changes sit and never print or export. None of this is written to the book until used, so a book without it serializes as before.
- **Series Covenant.** Project Settings has *Series* and *Number in series*. For a signed-in writer, books whose Series names match (case and spacing ignored) are offered one shared Covenant (`/api/series-covenants`, versioned with If-Match, a stale save answered 409; a series the writer left is kept as a tombstone, migration 037: `DELETE` empties the doc and sets `deleted_at`, the revision keeps counting, lists and reads leave it out (the owner's `GET` is 410), a based `PUT` against it is 410 `BEUK-C804` (never a recreate) and a `PUT` with no revision revives it fresh (201); the studio's series net layer (`studio/src/covenant/net.ts` seriesGone) turns the save's 410 into letting the device's copy go and the read's 410 into 1.0's 404). Joining is never automatic; same-name entries are asked about pair by pair (Same in both / Different) and nothing merges unasked; leaving or renaming the series asks first; new entries go to the series unless set to *Only this book*; the list filters All / Book / Series. Right now and Story so far read across the books in series order; while the open book or the change's book has no Number in series, that change is listed by book, order unknown, and never counts toward Right now. While the series cannot be read (signed out, offline, or not loaded yet), a change to the Series name in Project Settings is held, with a note beside the field, unless the shelf has no series Covenant of that name or nothing in the book depends on one; then the change goes through. Signed out, the series part says it needs an account; the rest works on the single book.
- **The book file.** Entries ride the book as a top-level `bible: { entries: [...] }` (`serializeBook` / `applyBookDoc`, normalized strictly by `bibleNormalize`). The key is written only when the book has at least one entry, so a book without a Covenant serializes exactly as before; a book arriving without one has none (one book's Covenant never leaks into the next). Nothing from the Covenant reaches EPUB, print, Word or any word count — self-check `bible.notexported` compares all of them with and without entries.
- **Add from Story Insights** lists the names that Story Insights' *Names on stage* actually found in this book (`castData`, minus names the writer hid there), with their counts. Nothing is created until the writer picks a type for a name and presses Add; names already in the Covenant are marked as such. A book in a script without letter case (Arabic, Japanese…) gets an honest note, because Names on stage cannot find names there — entries are added by hand. The seed list shows Insights' own count (its capital-letter rule); the Covenant's own count (below) can differ by a few, because it also counts a name that opens a sentence and, in English, its plural.
- **Mentions — the matching rule** (`bibleBuildMatcher` / `bibleScan`, pure):
  - an entry's name and aliases are matched as **whole words in any script** — a letter, combining mark or digit on either side stops a match, so Arabic and Cyrillic work like Latin; case-insensitive, unless the entry asks to **match exact case** (for a name that is also a word: Will, Rose);
  - in an **English** book a possessive or plural rides with the name (Mara's, Mara’s, Maras) — not in other languages;
  - an entry's **"Not a mention"** phrases (e.g. "Will you") mask a hit inside them;
  - where names overlap, the **longest wins** (Captain Hale over Hale); a phrase that **two entries both claim** is skipped and counted as ambiguous (novl's rule), and the entry says how many places were left out;
  - words inside an image token or a link's address are never mentions.
  - Known limit: Arabic attaches some words to the next one (و "and", ب, ل, ال…); "ومارا" is a different word from "مارا" and is not counted. Add such forms as aliases if wanted.
- **Mentions view.** Per entry, a heatmap bar across the story's sections (prologue, chapters, epilogue — the same columns as Names on stage), each square shaded by its count; first and last appearance; and every passage (the first 300 listed) with its chapter. Choosing a square or a passage opens the writing desk at that mention, selected.
- **Underlines in the writing desk.** The desk is a `<textarea>`, which cannot style its own text, so the underlines are drawn on a mirror laid exactly over it: the same text in the textarea's own computed font, padding and wrapping (`white-space: pre-wrap`), transparent except for the lines, clipped to the textarea's client box (which also handles the scrollbar on the left in right-to-left text), moved with its scroll, re-laid on resize and font loads, and never taking the pointer. Only the active section is mirrored. Pointing at an underline (after a short pause), tapping or clicking it, or pressing **Alt+Enter** with the cursor on it shows a small card with the entry and an "Open in the Covenant" button; Escape closes it. No text is changed by any of this. A switch in the Covenant hides the underlines (kept per device). Measured in the harness on the 24,825-word sample with 8 entries (`bible.editor.perf`): whole-book mention pass ~6 ms, first draw of the longest chapter ~5 ms, ~5 ms per keystroke (budget: 10 ms median, 24 ms max), and the mirror's height equals the textarea's scroll height (same wrapping).
- **Export and import.** **Export** saves the Covenant as JSON (`<title>-covenant.json`, `format: "beuk-story-bible"`, `version: 2`, with the pictures entries wear embedded; a series book exports the series entries it reads with its own). JSON rather than Markdown because it round-trips every field exactly (types, aliases, exact case, exclusions, tags, pictures); Markdown would need a parser that guesses. **Import** into another book adds the entries; an entry whose name the book already has (ignoring case) is skipped and listed; a picture joins the image library once (an identical picture already there is reused); a file that is not a Covenant export is refused.
- **Spellcheck — not wired, honestly.** Beuk has no spellchecker or dictionary of its own (the brief's `dictlang` is the dictation language); the desk uses the browser's built-in spellcheck, which a web page cannot add words to. So entry names are not taught to any spellchecker; nothing pretends otherwise.
- Strings ship in all 15 interface languages; the room mirrors in Arabic and stacks list → entry at phone width.
- Self-checks (client-only, registered in `src/housekeeping/registry.ts`): `bible.seed.frominsights`, `bible.mentions.match`, `bible.mentions.heatmap` (every section count equals an independent brute-force count on the sample), `bible.notexported`, `bible.series.roundtrip`, `bible.model.compat`, `bible.change.anchor`, `bible.change.now`, `bible.card.folded`, `bible.change.mark`, `bible.links.facts`, `bible.series.number`, `bible.series.crossbook`, `bible.series.conflict`, `bible.series.signin`, `bible.series.join`, `bible.series.merge`, `bible.series.leave`, `bible.editor.perf`.

## Studio: Notebook (client-only)

The **Notebook** (sidebar tool row → **Notes**, `BEUK:notebook`) keeps
research, ideas and scraps with the book: Dabble's story notebook, with
three things more.

- **Notes** have a title, an optional folder (free text, offered from the
  book's other folders) and a body of up to 50,000 characters. The list
  groups them by folder ("No folder" last); **search** matches title,
  body and folder.
- **Pinned to chapters.** A note can be pinned to any sections. When the
  notebook opens, the notes pinned to the section on the desk come first
  under "Pinned to <section>", and that note is the one selected. A pin
  opens its section on the desk.
- **The Covenant's names, found.** Every name and alias the Covenant
  knows is found in the note's title and text with the Covenant's own
  matcher (`bibleScan`), shown as chips with their counts, most mentioned
  first; a chip opens that entry in the Covenant.
- **The book file.** `notebook: { notes: [{ id, title, body, folder?,
  secs?, at? }] }`, up to 500 notes, written only when the book has a
  note (`nbHas`), so a book without one serializes as before. Read
  strictly on arrival (`nbNormalize`): a pin to a section the book does
  not have is dropped, and a book arriving without notes has none, so one
  book's notes never ride onto the next. History snapshots carry the
  notebook with the rest of the book.
- **Not book text.** No export reads the notebook and no word count
  counts it. Delete comes with Undo.
- **In the sample.** *The Lantern Coast* ships with three notes
  (Research: "Keep the depths straight", "Notices to Mariners"; People:
  "Who keeps what"), each pinned to the chapters its facts come from.
- All 15 interface languages. Self-check: `notebook.notes`.

### Research files (`BEUK:research`)

Scrivener's Research folder, kept in the Notebook: a note carries the
files it was written about and the link it came from.

- **What a note holds.** Pictures (PNG, JPEG, GIF, WebP, SVG), PDFs,
  recordings (MP3, M4A, WAV, Ogg, WebM), video clips (MP4, WebM) and text
  (plain, Markdown, CSV), added with **Add files** or dropped on the open
  Notebook (on the note in hand, or a new one titled after the file).
  The type is the browser's, or the file name's when the browser gives
  none (`rsTypeOf`), plus saved web pages and Word documents (below);
  anything else is refused, as is an empty file. Limits (`rsLimits`): 25 MB a file, 20 files a note,
  200 files and 100 MB a book (raised from 10 MB, 60 and 25 MB by
  BEUK:localpics; see Local-first saving).
- **Opened in the Notebook.** One file at a time, under its note: a
  picture as an image (`data:`), text as text (the first 200,000
  characters), a PDF in the browser's own viewer in a frame, a
  recording or a clip in a player (both from one object URL, let go when
  the file closes, the note changes or the Notebook closes, which stops
  playback). A PDF or a raster picture also opens in a new tab, never an
  SVG: an object URL has the studio's origin, and an SVG opened as a
  document would run any script a shared book file put in it (`rsTabOk`;
  in the Notebook it is an `<img>`, where none runs). Every file can be
  saved back out. Search finds a note by its files' names and its link.
- **Source link.** One per note, `http(s)` only (`rsUrl`: one typed
  without a scheme is taken as `https://`; `javascript:` and the like
  are refused), opened in a new tab with `noopener`.
- **The book file.** `research: { files: [{ id, name, mediaType, data,
  bytes, at? }] }` (data: base64), each file once; a note names its own
  as `files: [id]`, and its link as `url`. A file no note names is not
  written, and a book whose notes name none writes no `research` key, so
  it serializes as before. Read strictly (`rsNormalize`): a file of a
  kind not on the list or with bad bytes is dropped, and so is a note's
  name for a file the book does not hold; a book arriving without files
  has none.
- **History.** A snapshot names the book's files the way it names its
  pictures (`chopSnapDoc` / `histPack`): a file the book still holds is
  `{ ref: id }`, one removed since is written once in
  `historyPool.research`, so a restore brings back exactly the files the
  snapshot had and no snapshot copies a PDF. Removing a file from a note
  comes with Undo.
- **On the shelf.** Files travel as pictures do (`BEUK:pics`): uploaded
  once by their SHA-256 and named in the saved book, so an autosave does
  not resend a 10 MB PDF. The picture store accepts these types
  (`PICTURE_MEDIA_RE` in `src/pictures.ts`), never HTML;
  `tests/pictures.test.ts` holds both (a saved web page is stored as
  `application/vnd.beuk.webpage`, never `text/html`, `multipart/related`
  or `message/rfc822`).
- **Content-Security-Policy.** The Caddyfile allows `blob:` in
  `frame-src` and `media-src` for the PDF frame and the players (see
  **Security headers**). Self-check `notebook.research.csp` reads the
  policy the studio was served with and loads a PDF frame and an audio
  player from object URLs, failing on any violation.
- **Not book text.** No export reads them and no word count counts them.
- **In the sample.** The "Keep the depths straight" note carries
  "Soundings, as the chapters give them.txt" (four lines, each quoted
  from its chapter, checked against the text by the self-check) and
  "East Bank sketch.svg" (labelled only with what the Prologue and the
  chapters say, marked "a sketch, not to scale"); "Notices to
  Mariners" links to Wikipedia's article on notices to mariners.
- All 15 interface languages. Self-checks: `notebook.research`,
  `notebook.research.csp`, `notebook.research.webword`.

### Web pages and Word documents (`BEUK:webword`)

- **What is kept.** A Word document (`.docx`, kept as
  `application/vnd.openxmlformats-officedocument.wordprocessingml.document`)
  and a saved web page (`.html`, `.htm`, and Chrome and Edge's
  "Webpage, Single File" `.mhtml` / `.mht`, kept as
  `application/vnd.beuk.webpage` whatever the browser typed it). Both
  are kept byte for byte; **Save a copy** gives the file back.
- **Opened before it is kept.** `rsAddFiles` hands each one to a Web
  Worker (`client/assets/rsdoc.js`, precached; shell cache v22) under a
  20 s limit (`rsDocJob`; past it the worker is terminated and the next
  job starts a fresh one). A `.docx` must be a zip holding
  `word/document.xml`, declaring at most 200 MB unpacked, with no part
  over 1 MB unpacking more than 200 times its packed size (a zip bomb is
  refused before anything is unpacked); an OLE file (an old `.doc`,
  renamed or not) is told to save as `.docx`. A web page must be an
  MHTML archive with an HTML part, or text that reads as HTML (a
  byte-order mark, the page's `<meta charset>`, else UTF-8; mostly NUL
  or replacement characters is binary and refused); a Safari
  `.webarchive` (a binary plist) is told to save as Page Source. The
  note takes the document's `dc:title` or the page's `<title>` (read as
  plain words, controls and direction overrides removed) when it has
  none, and the page's own address (MHTML `Snapshot-Content-Location`,
  Chrome's `saved from url` comment, `rel=canonical`, `og:url`, through
  `rsUrl`) when it has no link.
- **The reader view.** The worker unpacks (mammoth for Word; MHTML
  parts decoded from base64 or quoted-printable, in their own charset)
  and the studio rebuilds the result from an allowlist (`rsSanitize`):
  headings, paragraphs, lists, quotes, code, tables (numeric
  `colspan`/`rowspan`), links (`http(s)` only, read against the page's
  own address, opening in a new tab with `noopener noreferrer
  nofollow`), page boxes as plain `div`s, and pictures only as `data:`
  PNG, JPEG, GIF or WebP — those saved inside an MHTML by their
  `Content-Location` or `cid:`, never fetched from the web (a picture
  with words shows them in brackets). No attribute survives but those;
  scripts, styles, frames, SVG, MathML, forms, media, `<base>`, `<meta>`
  and their contents never reach the page. The walk is a work list, not
  recursion; output nesting stops at 120 and elements at 40,000 ("Only
  the start of this file is shown"). The rebuilt nodes are imported as
  they are: nothing is serialised and parsed again, so nothing can read
  differently the second time. Unwrapped elements and side-by-side
  links get a space, so words never run together.
- **Nothing added or removed unsaid.** Under every view one line says
  either "Every word in the file is shown here." or "Not shown here: …",
  each kind with its number: menus, form fields and buttons, embedded
  video/audio/frames, drawings and formulas (each with its words), parts
  the page itself hid (`hidden`, `display:none`, `visibility:hidden`),
  pictures not saved with the page, pictures in a format the view cannot
  show (EMF, TIFF…), links that lead nowhere on the web (their words are
  shown), scripts and styles (counted over the whole document, head
  included), and for Word the header and footer words, comment words and
  words deleted in tracked changes. Then the books are balanced in
  **letters and numbers** (`\p{L}\p{N}`, so spacing may change but
  characters may not): the file's own count — for Word from its XML in
  the worker (`docxStats`: runs, footnotes and endnotes; a text box's
  VML copy in `mc:Fallback` counted once; `<mc:Fallback/>` holds
  nothing and `</mc:AlternateContent>` closes any fallback left open),
  for a page from its visible text — must equal what is shown plus what
  was named. Anything left over is said as "other letters and numbers:
  N"; letters shown that the file does not hold are said as such. A
  footnote number mammoth writes ("[1]") is Word's own numbering. A
  picture that is not shown leaves a marked note in its place ("(a
  picture not saved with the page: …)", styled as a note, never counted
  as the file's words). The writer's own words are never re-spaced:
  inline elements (`span`, `em`…) are joined as the browser joins them,
  so a word split across them ("<span>O</span>urselves") stays one word.
- **What the count found on real files.** Steady Ground (a Word book):
  14 letters were missing, the "urselves" and "nxious" of two drop caps
  whose rest of the word sits in DrawingML text boxes with an empty
  fallback, which mammoth does not read. The worker now writes a text
  box's words in where the box sits, in the copy it hands mammoth (the
  file is never changed): "Ourselves" reads whole and the view says
  every word is shown. My first word-level probe had missed this.
- **Measured live** (`beuk-spikes/webword/smoke.mjs`, through the
  Notebook's own file picker): a 1.2 MB Word book (10,721 words) and the
  e2e manuscript (272 words, 4 headings, its picture, the note titled
  from the document), and the Help and Roadmap pages saved by Chrome as
  `.mhtml` (3,739 and 945 words, their logo) and `.html`; no unsafe
  element or attribute, no CSP report, no request outside the studio.
- **Self-check `notebook.research.webword`** (async, client-only) adds
  20 files through `rsAddFiles`: 7 kept (a real `.docx` with a heading,
  a table, a safe and a `javascript:` link and a picture; a Chrome-style
  `.mhtml` with its picture and a garbage-base64 part; an `.html` with a
  `saved from url` comment; UTF-16, Windows-1252, ten thousand nested
  `div`s plus two thousand nested `blockquote`s, a 300-character name
  with a right-to-left override) and 13 refused, each with its own
  sentence (truncated, a renamed picture, no document, a zip bomb, an
  OLE `.doc` by bytes and by name, empty, an MHTML with no boundary or
  no HTML part, random bytes, HTML padded with NULs, a Safari archive by
  name and by bytes). The test page carries scripts in its head and
  body, `onclick`, `onerror`, an `<iframe>`, `<svg onload>`, a form,
  `<meta refresh>`, a hostile `<base>`, `javascript:` and `data:` links,
  styles and a tracking pixel: none reaches the view, no script runs and
  no script or CSS text is shown. Broken Word XML is kept (its zip is
  sound) and says it cannot be shown; a job past its time is stopped and
  the next one works; the 200 MB total refuses incompressible parts past
  a limit the job tightens (a job can only tighten it). The accounting
  is held too: a drop-cap Word file (text box, `<mc:Fallback />`) reads
  "Ourselves and the Wmark after the box." and says every word is
  shown; a Word file with a header, footer, comment, tracked deletion
  and an EMF picture names each with its count; the test page names its
  1 form field, 2 frames, 1 drawing, 3 web pictures, 2 dead links and 4
  scripts and styles, claims nothing extra and leaves nothing
  unexplained; hidden parts and a menu are counted with their words; a
  page inside one `<form>` keeps its words; a word split across spans
  stays one; unexplained missing or extra letters are said. Mutation
  test (`beuk-spikes/webword/mutate.py`): 33 of 34 caught; the 34th
  (a self-closing fallback treated as open) is equivalent, since
  `mc:Fallback` is always the last child and `</mc:AlternateContent>`
  closes it.

## Studio: the preview keeps the writer's place (client-only)

Editing or formatting the section that is already in the preview no
longer sends the reader back to page 1.

- **What it keeps.** After editor activity (typing, a click or a
  selection in the editor, a toolbar button, a keyboard shortcut,
  Auto-Format, undo) the preview turns to the page holding the **caret**.
  After the reader turned pages by hand (Prev / Next, a tap on the
  screen, the arrow keys) it keeps **the first letter of the page being
  read**. Theme, font size and device-profile changes lay the same words
  out again and land on the page where that place now stands.
- **A section just opened is not a caret.** Writing the new section into
  the editor leaves the textarea's caret wherever the browser puts it
  (often the end of the text) — the writer never placed it. So opening a
  section switches to page mode at page 1, and caret-following starts
  only with the writer's own hand in the editor: input, a click, a
  keystroke other than Tab or a modifier, or a selection made while the
  editor has focus (a bare focus, or a caret set by code into an
  unfocused editor, does not count). Until then a font-size change, a
  keystroke in the Chapter Title field or a device change keeps the
  preview on the page being read — page 1 when nothing was turned.
- **How a place is found.** By its text, never by markup: the source
  paragraph's letters and digits (markdown markers, quotes and dashes
  carry none, so source and typeset agree), which occurrence of that
  paragraph it is, and the number of letters before the place. The page
  is read from the drawn box of that letter in the laid-out flow. When
  nothing matches, the page number is kept, clamped to the new count.
  Pages are measured once per render; a picture that decodes late
  re-measures and keeps the same place.
- **What still starts at page 1.** Opening another section (sidebar,
  desk rail, Zen navigation), or loading another book.
- **Auto-Format keeps the caret.** The editor takes focus before the
  rewrite: Chromium dropped a caret restored into an unfocused textarea
  whose value had just been replaced (it landed at 0 a frame later).
- **Zen corner controls.** The sound / scene / dictation cluster and the
  scene popover are placed with `inset-inline-end`, so in Arabic they
  stand left, clear of the right-hand tabs; below 900 px wide the tabs
  step down under the cluster. The editor's padding is now inside its
  width (`box-sizing: border-box`), so it never runs past its column.
- **Checks.** In-studio `preview.keeps-page-on-edit`,
  `preview.follows-caret`, `preview.new-section-page-one`,
  `preview.opened-section-stays-put` and `zen.controls.no-overlap` (`runBeukSelfChecks()`; registered
  client-only in Housekeeping). The preview checks measure at the Kindle
  Paperwhite profile on the sample's Chapter Three;
  `preview.opened-section-stays-put` opens it through `selectSection`
  (the sidebar's own path) with the caret at the end of the text and no
  editor activity, then changes font size, the chapter title and the
  device (on a phone they show
  the preview pane for the measure, then put the pane back); the Zen
  check measures all 15 interface languages in the current window.
- **Hooks (tests only, never in the UI):** `window.beukReader`
  (`flush`, `pageOf`, `caretAnchor`, `pageAnchor`, `follow`).

## Studio: chapter operations — delete with Undo, duplicate, split, merge (client-only)

Every row of the sidebar's section list that can be changed carries one
**action menu** (the `…` button after the eye; it replaces the old
one-click trash button). The menu offers **Duplicate**, **Split at
cursor**, **Merge with next** and **Delete**, as far as each applies to
that section. Generated pages (cover, half title, title page,
copyright, contents) have no menu.

- **One path for all four.** Each operation first takes an automatic
  History snapshot — "Before deleting <name>", "Before duplicating
  <name>", "Before splitting <name>", "Before merging <a> and <b>" (auto
  kind `chapterop`; the words are composed when shown, so they follow
  the interface language) — then makes the change, then shows a toast
  with **Undo** for ten seconds. The toast waits while the pointer rests
  on it or focus is in it; after a menu action chosen from the keyboard
  focus moves to its Undo button (a mouse or touch pick leaves focus
  where it was, so the toast times out), and when the toast leaves,
  focus returns to the active row.
  The toast stack is an `aria-live="polite"` region.
- **Snapshots kept.** Structural snapshots keep their own most recent
  **five**; they are counted apart from the ten kept for imports, the
  sample story, restores and the other automatic kinds, so a run of
  chapter edits never pushes those out. A snapshot stays in History after
  the toast is gone and restores like any other. Pressing Undo spends the
  operation's snapshot: it is dropped, so repeated delete-and-Undo never
  fills History with copies of the same moment.
- **What a snapshot costs.** Every snapshot — named, automatic or
  structural — is the whole book, but it **shares** the book's pictures,
  fonts and cover instead of holding a second copy. In memory the
  picture data is one shared string. In the saved book (local save,
  shelf, book file) each picture, font or cover a snapshot holds
  unchanged from the book's own is written once — as the book's — and
  the snapshot entry names it (`{ "ref": id }`, under `chopDoc` in place
  of `doc`). One the book has since changed or dropped is written
  **once** in the book's `historyPool`, however many snapshots hold it,
  and named by its place there (`{ "ref": id, "pool": i }`), so a
  restore always brings back exactly what was there. Measured on the
  sample (29 pictures; payload 7,828,735 bytes fresh): five delete +
  Undo add about 0.75 MB in all (each packed entry about 0.2 MB, mostly
  the book's text), where a full copy would add about 7.8 MB each. The
  shelf's limit (`MANUSCRIPT_MAX_BYTES`, 64 MiB by default) counts it
  all. An older snapshot saved as a plain `doc` still reads, and is
  packed on the next save. A studio from before this change does not
  read `chopDoc` entries: it skips them (it never restores half a book),
  and the next save from it leaves them out — which is why the shell
  cache moved to `beuk-shell-v6` with this change, so every open studio
  offers the update.
- **Undo is an inverse edit, not a restore.** It puts back only what the
  operation took or added, so writing done meanwhile elsewhere in the
  book stands. A deleted section returns next to the neighbour it stood
  beside (else at its old index) with its id — so reader comments, which
  the shelf keeps by section id, attach to it again — and with its text,
  notes, image references, scene images, plate, backdrop and every other
  per-section setting; the active section is restored too. If the
  sections an operation produced (the copy, the two halves of a split,
  the merged section) have been edited since, Undo leaves them alone and
  says so, pointing at the snapshot. A whole book arriving (shelf load,
  backup, sample, restore) ends any pending Undo.
- **Delete** works for the sections that could be deleted before (body
  sections: chapters, prologue, epilogue, Part dividers); a book keeps
  at least one section.
- **Duplicate** (body sections except Part dividers) inserts a deep copy
  right after the original: new id, title "<title> (copy)" (localised),
  the same text, image references and settings, and the audio script's
  per-section choice. **Reader comments are not copied** — they stay
  with the original. The copy is selected.
- **Split at cursor** (the active section; not generated pages or Part
  dividers) cuts at the cursor's paragraph: the paragraph holding the
  cursor opens the second part, or the next one when the cursor sits at
  a paragraph's very end. There must be text on both sides, otherwise
  the item is disabled with the reason. A heading line (`# …` / `## …`)
  right at the cut becomes the second part's title; otherwise it is
  "<title> (2)". Note definitions (`[^n]: …`) go with the text that
  cites them — to both parts when both cite the note, so neither
  reference goes dead; an uncited one stays on its own side. Images stay
  with their paragraphs and scene images with their breaks. The second
  part keeps the section's kind, type, drop-cap and small-caps settings,
  but not the chapter-opening plate, backdrop or contents-heading
  override (those belong to the opening of the first part). The second
  part is selected. There is no keyboard shortcut; the menu is reached
  with Tab (the row's tools show while focus is in the row) and Enter.
- **Merge with next** joins a section with the one after it, separated
  by the studio's scene break (`***`). The first section's title,
  number and settings are kept; the second's plate and backdrop are not
  (Undo, or the snapshot, brings them back). Note labels of the second
  that clash with the first's are renumbered so each note keeps its own
  text, and scene images move with their breaks. Merge refuses —
  disabled, with the reason as tooltip, as visible text in the menu and
  as a toast if chosen — across front matter / body / back matter, onto
  or from generated pages and Part dividers, and on the last section.
- **Chapter numbers.** When the chapters were numbered in sequence
  before the operation — 1 2 3, I II III, i ii iii, or English number
  words (One, ONE, one; Beuk's own pattern match, nothing more) — they
  are renumbered in the same style afterwards; any other numbering is
  left exactly as the writer set it. Undo renumbers the same way when
  the operation renumbered and the chapters are still in sequence —
  whatever other operations ran or were undone since, in any order (two
  deletes undone oldest first end at 1..n again, exactly as before).
  Where the writer has set numbers by hand since, Undo instead gives
  every chapter whose number the operation changed (and nobody changed
  since) its number back.
- **Where Undo leaves you.** Undo returns to the section that was
  active before the operation, unless the writer has since moved to
  another section — then they stay where they are.
- **Saving.** Each operation and each Undo is an ordinary edit: it marks
  the book for the local save and the shelf sync (revision /
  `If-Match`) like typing does, and structure changes never count as
  writing in the habit log.
- **Toasts, generally.** Toast action buttons now take clicks: the
  stack is `pointer-events: none` so it never blocks the page, and its
  buttons used to inherit that (before this change a mouse click on a
  toast's History button did nothing). On phones the stack is no longer
  squeezed to half the screen width.
- **Checks.** In-studio `chapters.delete.undo-restores-exactly`,
  `chapters.delete.snapshot-taken`, `chapters.duplicate.deep-copy`,
  `chapters.split.at-caret`, `chapters.merge.scene-break` and
  `chapters.merge.refuses-across-kinds` (`runBeukSelfChecks()`;
  registered client-only in Housekeeping). Each runs on its own fixture
  book, checks a serialize → apply round trip after the operation and
  after its Undo, and puts the desk back.
- **Hooks (tests only, never in the UI):** `window.beukChapters`
  (`del`, `duplicate`, `split`, `merge`, `undo`, `last`, `mergeWhy`,
  `splitPlan`, `menu`, `closeMenu`).

## Studio: comments and the split view (the Editorial Revision Studio, `studio/src/revision`)

Gemini's Editorial Revision Studio, taken in by V on 2026-12-10 and split
the same day ("Split it"). What ships: comments on the chapter's words
(kind, replies, Resolve/Reopen, Delete with Undo), the split reference
view (the chapter's comments, another chapter, the Covenant, the
Outline), and the selection toolbar. Suggest mode is rebuilt and still held (below).
The notes never reach anything that builds the book or shows it to
someone else (`docs/book-format.md`, `section.comments`).

- **Storage (`src/book/editor/notes.ts`, review C1).** In the shared doc
  each note is its own key on its section's map (`~c:<id>`, `~r:<id>`),
  holding the note in values.ts's stored form (one key per field; a
  comment's `replies` a keyed list, `section.comments[].replies` in
  `KEYED_PATHS`) and an order.ts position (`~pos`). Writes go through
  `applyChange` against what the writer read, so two tabs on one device
  adding, replying, resolving or deleting at once all keep their changes
  (`studio/test/revision-concurrent.test.ts`). Only a note's creator makes
  its key, so there is no container to race for. The book's JSON is
  unchanged: `sections.ts` converts at the Y boundary, and an array
  stored whole (by this branch before entries, or a list that is not
  keyable) still reads and becomes entries on the next write.
- **Across devices: no merge.** The Yjs sync is one device's (IndexedDB
  and a BroadcastChannel, `studio/src/book/store.ts`); nothing applies a
  Yjs update from another device (`studio/src/cloud` has no
  `applyUpdate`). The shelf saves the whole book with If-Match; two
  devices' concurrent saves meet as 1.0's three-way conflict
  (`resolveConflict`, run by `studio/src/cloud/cloud.ts`): "Use the shelf
  copy" opens the shelf's book and keeps this device's as a History
  snapshot, "Keep both" saves this device's and keeps the shelf's as a
  snapshot, "Keep mine" saves this device's over the shelf's. Either way
  one copy's notes are the book's; the other's survive only in a snapshot
  (or, with "Keep mine", not at all). Read from the code; not run
  across two devices.
- **Older builds (re-review I-1).** A tab still running the build before
  this one (main) reads an entry `~c:<id>` as a field `c:<id>` holding
  the raw stored form. Its backups, shelf saves, History snapshots and
  Project Archives carry such fields and no `comments`; its chapter and
  structure writes copy them into the live doc; a section it inserts
  holds them only as fields. This build folds them back wherever it reads
  a section (`foldStrayNotes`: `importBook`'s `stored()`, `chop.ts`
  `writeFields`; `readNoteField` for a section map): a note it does not
  hold is added after the others; a note it holds is replaced when the
  field's copy is newer (`updatedAt`, else `createdAt`); a tie keeps its
  own. The fields are never exported and are deleted from the map on the
  next write of that note list. A value that only looks like one (not a
  note whose id is the key's) stays a field, as does every such field
  beside a note field that is not a list (`studio/test/revision-old-build.test.ts`,
  main's read and write layer reproduced from its code).
- **Cost (review I1).** A note write is not a change to the output:
  `observeSections` does not call for it and the Style session does not
  rebuild for it (`notesOnly`; `studio/test/revision-notes-cost.test.tsx`).
- **Cost of the highlights (re-review I-2).** The comment highlights are
  their own plugin's `DecorationSet` (`editorialDecorationsPlugin`), built
  from scratch only when the notes change (the config
  `syncEditorialEditor` sends) or the chapter's content comes from Yjs
  (`ySyncPluginKey`: y-prosemirror replaces the changed blocks, and a
  mapped highlight in a replaced block is dropped), and mapped through
  every other edit. 30 keystrokes with 20 open comments build them 0
  times (`studio/test/revision-deco-cost.test.tsx`). jsdom, 64k-character
  chapter, 20 open comments: about 12–13 ms a keystroke before, 3–6 ms
  after (3–4 ms with none).
- **Keys.** Ctrl/Cmd+Alt+M (a comment) and Ctrl/Cmd+\ (the split, by the
  character \ only) are the desk's: they do nothing from an input,
  textarea, select or editable field outside the chapter's page, nor while
  AltGr is held. The divider moves from the keyboard (arrows, Home, End,
  Enter).

### Suggest mode: rebuilt, and on

Held back by V on 2026-12-10 and rebuilt on 2026-12-11 (design
`docs/superpowers/specs/2026-12-11-suggest-mode-rework-design.md`,
approach B, on the wild-fixes worktree; where a suggestion's place lives was
then rebuilt the same day, `2026-12-11-suggest-anchors-ride-with-text-design.md`,
below). The switch, `SUGGEST_MODE_AVAILABLE` in
`studio/src/revision/state.ts`, is on. Off is the way back: nothing in the
interface turns Suggest on, makes, shows or accepts a suggestion, and a
book's stored `revisions` are kept as they are
(`studio/test/revision-held.test.tsx`). Tests set either side with
`setSuggestModeForTests`.

**Switching it on in production** (V's step, in this order):
1. *Before* the deploy, count the suggestions already stored:
   `docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < tools/ops/suggestion-count.sql`.
   It only reads and prints numbers. On 2026-12-11 it was 0 of 46 books. All
   zeros in "in the books" means nobody meets an old suggestion. If
   `old_offset` is not zero, those are listed with their words and cannot be
   accepted; `old_no_place` ones are looked for once, then placed or
   detached; none changes a chapter by itself.
2. Deploy, then reload every open studio tab ("A tab on an older build",
   below).

**In a circle.** The owner and co-authors make and settle suggestions. A
viewer, a reviewer or a member whose plan lapsed sees them and settles
none: no Accept, Reject or Write/Suggest switch is drawn, Accept refuses,
and that member's tab places no record, because the server refuses such a
member's writes and the copy on their device would part from the book
(`studio/test/revision-circle-reader.test.tsx`).

**The record** (`studio/src/revision/record.ts`, `suggest.ts`). A
suggestion is an edit of the editor's document, not of 1.0 markup text:
its place is an anchor entry, two Yjs relative positions on the chapter's body
fragment, kept in the body doc (below), `slice` is the ProseMirror slice the writer's words would put there
(marks, paragraph splits and joins included), `deleted` is the plain text
it would replace, `context` up to 24 characters either side, `author` the
device's own id, `rev` and `place` (below). `detached: true` marks one that can
never be placed.
Gemini's offset form (`anchor`, `original`, `proposed`) reads only as
detached, its words kept, never accepted (`revision-suggest-record`).

**Recording** (`plugin.ts` filterTransaction, `record.ts`). In Suggest
mode a transaction that changes the chapter is refused and recorded:
each step becomes, or merges into, a suggestion. Typing at either end of
the last suggestion (same author, exact place) grows it, its marks
continued; Backspace right after any of the writer's own unaccepted
insertions shrinks it (review fix I1; Delete there takes the next letter,
as in Write mode: the caret is always after an insertion's words). Enter records a paragraph
split, Backspace at a paragraph start a join, paste, drop and cut their
slices with marks. Mark changes are refused with the mode's message. The
editor's own appended transactions (its normalising) pass. An IME
composition writes in the view as before. At its end (review fix C2) a
`Y.UndoManager` over the chapter's body, made as the composition starts
and tracking only the binding's own origin (`ySyncPluginKey`), undoes
this editor's composing (only the writes the filter kept out of the
undo, `addToHistory` false: an Accept made meanwhile stays accepted);
another tab's words, even typed inside the composed ones, stay. A tool
or dictation that changes words during a composition is recorded as a
suggestion like any other edit; only the IME's own changes (ProseMirror's
`composition` meta) pass. The composed change is recorded only when it is
apart from everything another tab changed meanwhile; touching it,
nothing is recorded (refused; the writer composes again)
(`revision-suggest-compose`, two Y.Docs).

**Where a suggestion's place lives: anchors ride with the text**
(`studio/src/revision/anchors.ts`, `ride.ts`; design
`docs/superpowers/specs/2026-12-11-suggest-anchors-ride-with-text-design.md`,
approach A, V's ruling 2026-12-11). Why: the y-tiptap binding writes a changed
paragraph to Yjs by its own start/end text difference, so the Yjs items under
a suggestion's old positions could end up under other, identical words (a
sentence dragged past one that ends alike) or be deleted. Only the editor's own
step mapping, in the tab that made the edit, knows where the words went. Rounds
5 to 9 of review had every other tab guess (searches, comparisons of the text
around a suggestion), and each guess raced the writing tab. Now the
writing tab's knowledge travels in the same Yjs update as the text.
- **Where.** Each chapter's body doc holds one Y.Map, `suggest-anchors`, keyed
  by record id. A value is `{ from, to, rev }` (two Yjs relative positions as
  JSON) or `{ detached: true, rev }`. The spine record (`r:<id>`) keeps
  everything else (slice, deleted, context, occ, marks) plus `rev` and `place`.
  New records get no `from`, `to`, `blocks` or `detached` on the spine. The map
  is not the chapter's text: the keystroke rescue and `isBodyKnown` do not see
  it, and no export carries it (`docs/book-format.md`).
- **Encoding** (`encodeAnchors`): on the suggestion's own characters. `from`
  is assoc >= 0 on its first character, `to` assoc < 0 on its last, and an
  insertion point assoc >= 0 on the character after it, so typing beside a
  suggestion moves no anchor and writes nothing. With no character after (a
  paragraph's or the chapter's end) the point is on the last character, assoc
  < 0: a split then leaves it unplaced. An empty paragraph and the gaps between
  blocks are encoded on the parent's children. The accepted exception: letters
  typed exactly at a paragraph's or the chapter's end where a range starts
  land inside the range; the ride re-points it in the same update, one write per
  keystroke there.
- **`rev`** is a counter. Making a suggestion writes 1 on both halves (the
  entry and the spine record); growing it (typing at its end, a Backspace that
  widens it: `record.ts` `grown()`) adds 1 to both. A tab draws and accepts
  only where the two agree, so in another tab a grow whose halves arrive in two
  messages is unplaced for one message, never wrong. A record with no `rev`
  gets 1 at its first placing.
- **`place`** on the spine record is `'anchors'` (its place is its entry) or
  `'search'` (its place is looked for once, below). A record without `place`
  reads as `'search'`. A record that is `'anchors'` with no entry in this tab's
  body has not arrived: it is never drawn, never searched, and is listed in the
  bar.
- **The gate** is `placedRange` (`anchors.ts`), the only test for drawing a
  suggestion and for Accept's placing (carry and the seal use it too). It gives
  a range only when the record is not detached on the spine, its entry exists
  and is not detached, the entry's `rev` is the record's, both anchors resolve
  (an anchor whose character, or whose type, is deleted resolves to nothing:
  never to the gap beside it), and the text between them is exactly the record's
  `deleted`. It can refuse; it never moves anything.

**Who writes anchors.** Nothing else does. Other tabs only read them; typing
beside a suggestion writes nothing (a test types 1,000 letters on both sides of
one: zero writes).
- *Making and growing* (`record.ts`): the entry is written into the body, then
  the spine record; an end that cannot be encoded writes `{ detached, rev: 1 }`.
  Backspace that takes a suggestion back whole deletes its entry
  (`shrinkLast`).
- *The ride* (`ride.ts`, the tab that edits). `createEditor.ts` wraps the
  binding instance's `_prosemirrorChanged` at runtime (y-tiptap 3.0.10 stays as
  it is), on every chapter editor whether or not `SUGGEST_MODE_AVAILABLE` is on,
  and unwraps it on destroy. The plugin accumulates a mapping of this tab's own
  transactions, and resets it on any transaction that came from Yjs. Before the
  original runs, the wrapper resolves the range of EVERY non-detached entry in
  the body's anchor map, its record in this tab's store or not (an entry can
  outlive its record, Reject, or precede it, the body's message before the
  spine's; `ride.ts` `heldAt`). After it has
  written the text, still inside the binding's own transaction, it carries each
  range through the steps, transaction by transaction: `from` and points
  right-biased, `to` left-biased (the side each is encoded on). Words a
  transaction's steps deleted are followed only when that transaction was all
  whole-block replaces (`follow.ts` `wholeBlocks`: a tool, the Find bar, the
  editor's own normalising) and `followByText` is certain where they stand;
  otherwise the entry is written `{ detached, rev }`. The new anchors are
  written only where they now resolve elsewhere; `rev` is kept. It writes
  nothing while an IME composes (ranges are held as they stood before the first
  composing write), nothing when the binding wrote nothing, and runs no timer.
  A drag, a split or a join writes a handful of entries; the other tabs get
  them in the same update as the text (`anchors.atomic`, and the two-tab tests
  that check both tabs after every message).
- *Undo and redo* (`ride.ts` `watchUndo`). Yjs follows `redone` items only in
  the tab that undid; in any other tab an item an undo brings back is a new
  item. Each of this editor's undo stack items therefore carries (meta
  `beukSuggestAnchors`) the entries as they were before its change. When one is
  popped, this tab resolves the stored entry, and only where it holds exactly the
  suggestion's own words (its record present and not detached, the same `rev`,
  words equal to `deleted`) writes it again on the items now there. A stored
  detached entry is written back detached, its record present or not (a Reject
  in between leaves the entry; the toast's Undo would bring the record back at
  the same `rev` onto identical words: final review I1, `revision-suggest-anchors`
  "undo.drag-own after a Reject"). A stored placed entry with no record in this
  tab is written again only where both its anchors' characters are ones the pop
  brought back (`redone`), otherwise detached. The write is INSIDE the undo's own
  transaction (the undo and redo are wrapped in one `body.transact` when an item
  on that stack carries entries), so the anchors travel in the undo's own
  update. The design's premise P5 allowed the write in the next update; it was
  false: in that one message the anchors could name items that survived under
  other, identical words (a drag's redo: the binding had kept the paragraph's
  common end, "she said.", for the line dragged over it), and another tab drew
  the suggestion there. Seen in the two-tab `undo.drag` test before the write
  moved inside. The opposite step gets the entries as they stood before the pop.
  Accept's Undo restores its records' entries as they were before the Accept
  (the ride detached the replaced words' entries in the Accept's own update);
  `accept.ts` takes the Accept's record from the pop's own transaction, in
  either event order.
- *The first placing* (`record.ts` `resolveRecords`), the one search left. It
  runs for a record that is not detached, whose `place` is not `'anchors'`, with
  no entry in this body, and whose `bodyAt` (below) this body has reached. It
  looks for `deleted` with the whole stored context (24 characters either side;
  a shorter context must reach the chapter's start or end) and places the record
  only when it was unique when recorded (`occ.n === 1`) AND stands exactly once
  in the chapter now: the unique rule, `suggest.ts` `placeSuggestion`, never the
  spine positions. A record without `occ` is detached on any search. Found:
  its entry is written, and `place: 'anchors'` and `rev` on the record. Not
  found: `{ detached, rev }` is written, and nothing un-detaches it; only Reject
  removes the record. It runs when an editor first has the records and after a
  change of the page or the records, on the next turn, never during a
  composition. By the design, two tabs doing it write the same answer: the rule allows
  one place only. This is the only search: during a session no context is
  compared and no timer runs.

**Accept and Reject** (`accept.ts`, `RevisionBar.tsx`). Accept first runs the
first placing for records flagged for it, then places each suggestion through
`placedRange` and nothing else. A suggestion with no place (its entry detached,
its words rewritten, its anchors on deleted items, the two halves of a grow
apart, not arrived) is not applied: Accept counts it `detached` or `unplaced`,
changes none of its words, and the others are applied. The bar lists it with its
words, shown as detached, to copy or reject (`listedDetached`: marked detached,
or drawn nowhere by the open editor). The bar follows what the page draws
(`usePlacedIds`), so a suggestion whose anchors arrive after its record becomes
acceptable without another change. Writers that rewrite a suggestion's words
with no editor on the chapter (Find & Replace across the book, Rename, a server
write) write no anchors, so the suggestion is left unplaced there, which the
writer sees as detached.
**Marks gained or lost after the suggestion** (re-check 7, M1). A record
keeps `marks`, the marks typing over its words gave when it was made
(ProseMirror's insertText: the marks shared across the range, or the
marks at a point). Accept adds to the suggested words the marks the
replaced words gained since and takes off the ones they lost
(`record.ts` `restyled`), as Write mode typing over them does: a word
made bold after the suggestion is replaced by bold words (before: plain).
A record without `marks` (an earlier build) is applied as made. Driven:
bold added after, bold removed after, each compared with Write mode.
The drawn preview of the suggested words still shows them as made.
Accept dispatches a real
`tr.replace(from, to, slice)` that the editor's Undo takes back, the
record with it. Accept all is one transaction in document order: one
Undo. Reject has an Undo toast; Reject all asks first
(`next.rev.rejectAllConfirm`), then a toast with Undo. A detached
suggestion cannot be accepted; it is shown with its words, to copy or
reject. Accept equals Write mode on 32 hand-written cases over three
texts, kept as named regressions (`revision-suggest-equivalence`), and on
300 generated ones a run (`revision-suggest-property`: a seeded generator
written for the test, mulberry32, no dependency; a fresh seed each run,
`BEUK_PROP_SEED` fixes it, printed with the case's seed, edit and
document on a failure; shown to fail with Backspace-shrink switched off).

**Showing it** (`plugin.ts`). The decorations are placed from the records
once and mapped through each transaction that does not touch them; only a
record that changed is placed again. One a local edit touches is taken
off the page and placed again on the next turn, from its anchors (the binding
writes a local edit, and the ride its anchors, after the transaction), exactly
as Accept places it:
the page never draws a mapped guess (review m4). After a change from Yjs
(another tab, the book arriving) all are placed again on the next turn,
not inside that transaction: there the binding's map from Yjs to the page
is not settled, and a placing there differed from Accept's (re-review
R1a). The decorations read the parsed record (`TextSuggestion`, with its
`rev` and `place`), and a record's drawing key holds its `rev`, `place` and
anchor entry; the plugin view also watches the body's anchor map, so another
tab's entry arriving alone re-runs the per-record placing. The tests assert
the drawn range is the range Accept changes. Counted with 20 open (`suggestDecoStats`):
typing elsewhere places none again, typing into one places that one, once
per keystroke. A Suggest keystroke is a note write, which neither the
Style session nor the preview redraws for: 0 builds, 0 patches, 0 preview
reads over ten keystrokes, and the Style session's next read after them
is no rebuild (`revision-notes-cost`; each guard shown to fail it: the
preview's `observeSections`, and the session's `notesOnly` by that read). An insertion is a
widget with the words in their marks and `dir=auto`; a click on it keeps
focus in the page (the widget-focus bug). A join shows a struck pilcrow.

**Every other writer** asks one guard, `suggestModeActive()`
(`studio/src/revision/gate.ts`; no imports, so the root suite's
generators can ask it). In Suggest mode each writer of a chapter's words
outside the editor refuses before reading or writing, with
`next.rev.suggestKeepsWords`:

| Writer | Where | In Suggest mode |
|---|---|---|
| Find & Replace in all chapters, the dash replacer | `findreplace/book.ts` `applyPlan` | refused (`ReplaceError('suggest')`) |
| their Undo | `findreplace/book.ts` `undoApplied` | refused |
| Replace all in the chapter | `findreplace/FindBar.tsx` `replaceAll` | one suggestion per match, a count, no Undo (Reject is the way back) |
| Workshop insert | `generators/model.ts` `appendToSection` | refused |
| Workshop take-back of an insert, its Undo | `generators/placements.ts` `removeInsert`, `undoTakeBack` | refused (a title's take-back is not the words: allowed) |
| Rename a character, its Undo | `generators/rename.ts` `applyRename`, `undoRename` | refused, before History's snapshot |
| Auto-format, its late Undo | `editor/EditorToolbar.tsx` | refused |
| Removing a picture in use, its Undo | `pictures/imagelib.ts` `removePictures`, `undoRemoval` | refused; an unused picture goes as always |
| Chapter split, merge, duplicate | `chapters/chop.ts` | allowed: the suggestions are carried (below) |
| History restore, opening a backup or cloud copy, import | `history/`, `book/`, `import/` | allowed: a whole book or chapter replaced |
| An MCP `update_chapter` arriving by sync | the server | allowed (V: the MCP stays as is) |
| The keystroke rescue, storage migration | `editor/rescueCore.ts`, `book/migrate.ts` | allowed: they replay writes already made |

Edits inside the editor (the toolbar's tools, dictation, an inserted
picture) are transactions, recorded or refused as above.

**Split, merge, duplicate, History restore and copies** (`studio/src/revision/carry.ts`,
`seal.ts`, `studio/src/chapters/chop.ts`). Each of these writes the chapter's
words anew, or leaves the book as a copy, so a record's anchors name nothing in
the text it goes to. Nothing is searched while the writer works; the one search
is the first placing above, run once, in the place the record arrives.
- **Carried by mapping.** Each record is placed in the chapter as it was
  (`carry.ts` `resolveOne`: its anchors; an older build's spine positions, in
  their context; positions never held, searched once by the unique rule; else
  detached), then mapped block by block into the text it goes to: a top-level
  block maps only to the one block there with the same content, and only when
  that content stands once on both sides. Its context and `occ` are read there;
  its words and whole context must stand there exactly once (n === 1), and the
  editor's own search must find it at exactly that place. Anything else is
  detached, its words kept: a record across a split's cut (on the first chapter,
  never applied half), one in a block the operation rewrote (a heading lifted into
  the title, a renumbered note label), one in a repeated block. A duplicate's
  records get new ids and the same flag.
- **Flagged for the first placing.** A carried record is written
  `place: 'search'`. `chop.ts` `writeFields` deletes the anchor entries of the
  records flagged search or detached, and of those that left the chapter
  (`carry.ts` `anchorsToDrop`), in the SAME body-doc transaction that writes the
  chapter's new text, so no tab reads new text against old entries. A History
  restore of one chapter (`restoreSection`) inserts a section with a new body key,
  so no entry exists for it; its records are flagged `place: 'search'`
  (`searchAgain`). Records come out placed once, by the unique rule, when the
  chapter is next opened.
- **The `bodyAt` stamp** (`anchors.ts`). The spine and a chapter's body are two
  Y.Docs, and Yjs orders nothing between them: a tab could receive the flagged
  record before the text it was flagged against. Searched there, it would be
  searched in the old text, and found nowhere (detached for every tab) or on
  other words. So `writeFields` takes the point the body write reached (the
  writing doc's client id and its clock right after that transaction) and writes
  it as `bodyAt` on each new-form, non-detached `place: 'search'` record of the
  section. The first placing runs only on a body whose state holds that point
  (`Y.getState(body.store, client) >= clock`): the update that wrote the text is
  applied there. No timer. Until then the record is unplaced (not drawn, Accept
  refuses, not detached). Placing drops the stamp; a record that moves to
  a new body (`carried()`, `detached()`) drops it too; a copy never carries it.
- **Every copy is sealed ON THE COPY** (`seal.ts`). The live doc is only read:
  making a copy writes nothing to it (its spine's state vector, the raw
  revisions and every entry are equal before and after a backup taken while
  another tab is mid-edit: test `rc9.backup-live-unchanged`). In the copy:
  a record drawn in the live doc (`placedRange`) leaves as `place: 'search'`
  with the context and `occ` read from the live chapter now; a record with
  anchors that is not drawn leaves `detached`, never searched for; a record
  still flagged for its first placing leaves as it is, without `bodyAt`, and the
  copy's own first placing decides it (if its body has not yet received the text
  it waits for, it leaves detached); detached records and the old offset form
  leave as they are. The doors: `OpenBook.export` and `exportOf` (`store.ts`:
  the shelf's and the cloud's save, the backup download, the Project Archive)
  return `sealBook(ydoc, exportBook(ydoc))`; History's `takeSnapshot` seals the
  snapshot's copy (`live()` no longer seals); a chapter operation's Undo data
  (`chop.ts` `sealUndoCopies`, and the entry put back into Recently removed by
  `chopRestore.undo`) is sealed when it is taken, so an Undo cannot put back
  records whose entries the operation's own write deleted. `sealSuggestions`
  (writes into a Y.Doc copy) has no production caller. Opening such a copy
  places each record once, by the unique rule; a suggestion on words that stand
  more than once there is detached.

What the review of 781c0e43 asked, and where it stands: C2 and C3 (markup
offsets, plain-text proposals) are gone with the record form; I1's
Suggest part is counted above; I2 (Accept, Reject, Reject all, Undo) and
I3 (split and join) are done as described; I4 is the table; M1 (Accept
re-parsing the paragraph) is gone with `tr.replace`; M2 (Replace all and
Auto-format reporting a success that did nothing) is the table's rows;
the widget-focus bug is fixed.

### Known, not fixed: Suggest mode (2026-12-11)

**What remains of anchors riding with the text.** Each fails closed: the
suggestion is listed with its words, to copy or reject, and is never drawn or
accepted on other words (unless the residue says otherwise).
- **Two tabs making overlapping structural edits to one paragraph within one
  sync interval.** Both write corrections to the same entry, the last writer
  wins (the entry is one Y.Map value, replaced whole), and the anchor may point
  at an item the other tab deleted, so the suggestion is unplaced. Driven for
  one loss in both clientID orders (`revision-suggest-lifecycle`, "two tabs at
  one loss"): each tab draws and accepts on the suggestion's own words or on
  nothing.
- **Copies made without the Suggest code.** The studio's doors seal every copy
  (above). A copy made outside them (a server write, any other caller of
  `exportBook` that does not go through `sealBook`; the server's paths were not
  audited) carries `place: 'anchors'` records without their entries: they open
  there as not arrived (listed, never drawn, never searched), and a record
  stamped `bodyAt` waits for a body point that copy never reaches.
- **Toolbar and Find-bar edits detach unless `followByText` is certain.**
  `applyTextEdit` replaces whole paragraphs. The ride follows a suggestion in
  such a paragraph only by `follow.ts` `followByText`: one paragraph changed, the
  words inside the characters the old and new text share at their start or end by
  both readings, not overlapping what the edit wrote. Otherwise it is detached:
  a tool edit over several paragraphs or one that adds a block (the toolbar's
  footnote adds its definition), a split by a tool, a heading, a list item, a
  quote. Making `applyTextEdit` emit minimal steps would be the real fix; it
  touches every tool, undo granularity and the caret keeper (V's call). Writers
  with no editor on the chapter (book-wide Find & Replace, Rename, the dash
  replacer, a server write) write no anchors, and their whole-chapter write
  keeps each paragraph's common start and end: a suggestion whose own words
  they rewrite is unplaced, but one whose words now stand on characters that
  write kept (identical characters, other words around them) can stay placed
  there.

Residue ledgered during the build:
- **A tab on an older build.** A tab running the code from before the ride
  can move anchors onto identical words with nothing to correct them. The ride
  is installed on every chapter editor whether or not `SUGGEST_MODE_AVAILABLE` is
  on, so it ships dark in the deploy before the switch; only a tab left open
  across both deploys can hit this. Accept's words check still refuses anchors
  on words that are not the suggestion's own. Also, an older build's tab still
  reads the new records as the legacy offset form (no `from`/`to`), detached.
- **Undo of a split or merge is not an exact inverse when the suggestion's
  words and context stand twice.** The Undo data is sealed when the operation
  runs (`sealUndoCopies`), so its records come back `place: 'search'` and are
  placed once by the unique rule; where the words and context stand twice, they
  are detached.
- **A transient unplaced state at backup or undo-capture time becomes a detach
  in that copy.** The seal detaches every record with anchors that is not drawn
  at that moment, and a record flagged for its first placing whose body has not
  yet received the text it waits for (a backup taken in a tab whose body is
  held: live it waits, the copy holds it detached; `revision-suggest-anchors`,
  "a backup taken in tab 2 while the body is held"). The live book is untouched.
- **Cloud save carries suggestions only once PR #242 is in, and its body must be
  the sealed export.** 1.0's `serializeBook` (`normalizeSection`, `client/index.html`)
  builds each section afresh and drops `revisions` (and `comments`), so until
  #242 copies them from `exportOf`'s output, a suggestion does not travel through
  cloud at all. That output is sealed; anything else sent in its place would be
  a copy without the seal (above).
- **Orphan entries.** Accept keeps the entry (its Undo restores it); Reject
  and the removal of a record by other means do not delete it; only a suggestion
  taken back whole by Backspace and a chapter operation do. The ride walks
  every non-detached entry, record or not, so orphans are ridden on every local
  write: the work grows with the suggestions ever made in the chapter (a cost,
  not a wrong result), never with keystrokes.

Must fix before Suggest is switched on (final whole-branch review, 2026-12-11):
- **Insertion points have no words check.** For `deleted === ''`, `placedRange`
  passes any point whose anchors resolve, so "fails closed" above (an older
  build's tab), an IME's remote message mid-composition, and two tabs writing
  at once do not hold for points: a point can end one identical letter off.
  **Closed for this build's tabs by the step writer, checked 2026-12-22**: the
  two-tab property test now makes half its suggestions points and names the
  letter each must stand before (next items). 80 random seeds green with the
  writer on; with it off (`BEUK_STEP_WRITER=0`) the same test goes red. **Still
  open: a tab running a build from before 2026-12-14**, whose writer rewrites
  whole paragraphs and rides nothing. No words check was added: a point has no
  words, and a check of the words around it would detach points two writers
  type near. Reload every open tab when Suggest is switched on.
- **A delete-only body write does not advance the clock,** so `bodyAt` "caught
  up" can be true before the deletion arrives (a loss only). Fix: one insertion
  in that transaction. **Fixed 2026-12-16.** `writeFields` (`chapters/chop.ts`)
  reads the body's clock before its text write; when the transaction inserted
  nothing, `tickIfDeleteOnly` (`revision/anchors.ts`) sets one entry in the
  body's own `suggest-clock` map (never read, never part of the words), so
  `bodyPoint` names that update. `studio/test/revision-suggest-bodyat-clock.test.ts`
  (delete-only red without the fix; the insertion case green either way).
- **`carry`'s `placedIn` searches without `bodyCaughtUp`** (a loss; rarely a
  misplacement where the passage and its context stand twice). Fix: the
  `bodyCaughtUp` gate. **Fixed 2026-12-16.** `placedIn` (`revision/carry.ts`)
  returns nothing for a record whose stamp its body does not hold (or with no
  body known), so a split, merge or duplicate leaves it detached with its words
  kept, as the editor (`record.ts`) never places it and a copy leaves it
  (`seal.ts`). `studio/test/revision-carry-waits.test.ts`: split, merge and
  duplicate, waiting (red without the fix: carried by search) and not waiting
  (carried, both ways).
- **An entry another tab does not hold yet is not ridden there (a
  misplacement).** Tab 1 makes a suggestion; before its entry reaches tab 2,
  tab 2 drags a sentence past it. Tab 2's ride re-points only the entries it
  holds, the binding's common-end diff leaves the entry's items under the
  other sentence's identical words, and tab 1 rides no change from Yjs: drawn
  and acceptable there in both tabs. Red at every commit tried from c20ab707
  (before Task 7) to the branch head (property two-tab seed 954479277; the
  shrunk repro is in the final-fix report). So "two tabs writing at once" above is not fail-closed for ranges
  either. The fix needs a design choice (V): a knowledge stamp so that a tab
  can tell a structural write was made without an entry, or writing the
  text to Yjs by the editor's own steps (forking the binding's write path).
  V took the fork: the step writer (`studio/src/editor/stepWriter.ts`), on
  since 2026-12-14 (Task 7). With it on, 954479277 and the other seeds red
  with it off (3238950330, 4097487275, 4294446387, 1531785524) are green.
- **Accept leaves a suggestion detached after a Delete next to it (fails
  closed, a loss).** Found by the one-tab property test's random seed on CI
  (2026-12-15, PR #284's run, a change with no editor code) and replayed on
  main f8f802c0: `BEUK_PROP_SEED=1813578142`, case 168 types "xx" at 13 and
  "dfh" at 22, then Delete at the end of "xx"; Accept places all but one
  suggestion (`res.detached` 1), so the result is not what Write mode gives.
  **Fixed 2026-12-16.** Cause: the Delete at the heading's end is a join, one
  `ReplaceStep(13, 15)` with `structure` set, and `editsOf` (`suggest.ts`)
  took only unstructured steps, so it recorded the transaction's net change:
  the whole next paragraph (13-44) re-made as heading content from its stored
  words, without the pending "dfh". "dfh" lay inside that range and
  `applyEdits` skipped it as an overlap. A join is now recorded as its own
  step, the block boundary alone. The case is a plain pinned case in
  `studio/test/revision-suggest-property.test.ts` (red without the fix).
- **Write mode lost the spaces at a paragraph break when the paragraphs were
  joined (Accept was right).** Found by the property test's random seed on
  main (2026-12-28, cc6361ac; `BEUK_PROP_SEED=2270357872`, case 42): "A"
  deleted from "A salt", then the paragraph joined to the one before; Write
  mode stored "boat.salt", Accept "boat. salt". **Fixed 2026-12-28.** Cause:
  the normaliser moves a block's leading spaces, and the trailing ones of the
  block before it, into the block's `pre`, and ProseMirror's join keeps only
  the first block's attrs. Accept joined before the space was tidied away.
  The same loss as the chapter's trailing whitespace (`lostPost`, V's ruling
  2026-12-12), on the other attr. `lostSpaces` (`editor/behaviour.ts`) now
  puts them back as characters where the two blocks meet, in the join's own
  undo step. Only for a step that takes the break alone; the line breaks and
  what is on the blank lines between go with it. It judges each step on its
  own, so a join accepted beside other edits gives what it gives alone. It
  cannot tell a typed space from an indent that came with the text: a
  paragraph indented with spaces keeps them on a join. Not during an IME
  composition, as `lostPost`. Pinned in the property test; named cases in
  `studio/test/editor.test.ts` and `revision-suggest-accept.test.ts`.
- **The property test's two-tab check is words-only** in about 12% of its
  placed checks: those do not check that a suggestion is on its own words.
  **Fixed 2026-12-22.** A second run of the same seeds ("tagged") gives every
  "said" a letter spacing of its own, which travels with the letters, so each
  placed check names the owner: none is words-only.

- **The caret after a redo in a chapter that holds a suggestion.** After a
  drag or typing, redo put the caret at a different place than in a chapter
  without a suggestion: the redraw that follows each undo there is a dispatch,
  and any dispatch made y-tiptap forget the caret it had kept for the redo.
  **Fixed 2026-12-22.** `dispatchBeside` (`revision/plugin.ts`) puts that caret
  back after a dispatch that only redraws suggestions.
  `studio/test/revision-suggest-undo-caret.test.ts` compares the same chapter
  with and without a suggestion.

**Also known**
- **An input method's interim text still syncs.** It is written to the
  Y doc while it composes (y-tiptap writes every view transaction; keeping
  it local would mean intercepting the binding or the providers), so
  other tabs see it for the composition's length plus about 40 ms, until
  its own writes are undone (C2). A composition that never ends cleanly
  leaves its words. A composition touching another tab's change made
  meanwhile is not recorded: the writer's composed words are gone and
  must be composed again (refused, with the mode's message). A plugin
  that handles text input itself during a composition (an input rule)
  dispatches without the `composition` meta and is recorded, not let
  through: TipTap's input rules are read to skip while composing, not
  checked in a browser. Not tested in a real browser with an IME; jsdom
  has none. The ride writes nothing during a composition and holds the ranges
  from before it.
- **A suggestion on repeated text** (words that, with their 24 characters
  either side, stand more than once in the chapter: a refrain, a stanza's
  repeated line) keeps its place in the chapter as it is open, by its anchors.
  Where it has to be placed again by the unique rule (a backup, a History
  restore, a book imported, a split, merge or duplicate, a split or merge
  undone) it is detached, its words kept, never misplaced. A loss of use, by
  design.
- **Rewriting a suggested word detaches it,** retyping the same word included:
  the words' items are deleted, and the ride follows only `followByText`'s
  certain cases.
- **A suggestion typed at the very start of a paragraph, then that paragraph
  joined to the one before,** is followed by the editor's own mapping (the join
  deletes the break beside the point, not the point), and Accept puts the words
  where typing them there before the join would
  (`revision-suggest-lifecycle`, the re-check 4 case of an insertion where two
  paragraphs meet). The property test's join step still leaves such cases out.
- **Not driven by a test:** a cloud copy opened (expected to be the backup's
  path: places records once by the unique rule; not checked); Undo of a
  Write-mode rewrite after the record was detached (the record is in the book's
  notes, not the chapter's text, so Undo is not expected to bring it back; not
  checked); the cost of a placing pass on a long chapter; the real double-Enter
  path of an undone split (the tests split with `tr.split`); a nested list or
  quote's anchors.
- **A Suggest keystroke's cost** is the ride's `resolveAnchors` per placed
  record before and after the binding writes, and `initProseMirrorDoc` over the
  chapter once per undo or redo of an item that carries entries. Not measured.
- **Records without `occ`** (made by a build of this rework before
  2026-12-11's count; Suggest was not on then, so only on test books) are
  detached on any search.
- **The count costs a read of the whole chapter** on each new
  suggestion and each Backspace or Delete that widens one (`occOf`
  builds the plain-text index; typing onto a suggestion does not). Not
  measured.
- **m2: an unaccepted insertion is edited only at its end.** Its words are a
  widget, not editable: typing grows the latest suggestion at its end,
  Backspace shrinks any own one from its end; the design's "typing inside
  an unaccepted insertion" is not built.
- **Old-form records in prod.** On 2026-12-11 prod held none (0 of 46
  books hold any suggestion). The count is `tools/ops/suggestion-count.sql`
  (`tests/suggestion-count.test.ts`), taken again before the deploy that
  switches Suggest on.
- **Marks are refused**, not suggested: bold, italic and the rest are a
  change of form, which Suggest mode does not record (the design's stated
  limit).

### Known, not fixed: comments (re-review of 781c0e43..7736b301, 2026-12-10)

- **Deploying this: reload every open studio tab.** A tab still running
  the build before this one keeps writing what it reads (above, "Older
  builds"). This build folds its fields back, but cannot tell a field
  that tab re-wrote from a note it never saw: a note deleted here comes
  back if a stale tab writes the chapter afterwards with its old copy
  (its `c:<id>` field, folded back as a note this build does not hold).
  Nor can it keep such a tab's saves off the server: the server stores
  the book it is sent, so a stale tab's shelf save puts `c:` / `r:`
  fields in the stored book, where the MCP connector's `get_chapter`
  (it reads the stored book; outside this repo) may show them, until
  this build saves the book again (its export folds them). The outputs
  built from such a book are the same as without notes
  (`tests/revision-privacy.test.ts`, the older-build case). The
  mitigation is the reload: once no tab runs the old build, nothing
  writes those fields.
- **M-1. Delete-with-Undo and delete-vs-edit lose another tab's change
  to that comment, silently** (`studio/src/revision/model.ts`,
  `src/book/editor/notes.ts`). Three cases, all run by the reviewer:
  Undo writes the comment back as a new entry map built from the copy
  taken at Delete, so a reply or resolve that another tab made to the
  comment between the Delete and the Undo is gone after the Undo;
  Delete then an immediate Undo on A, while B replies before syncing:
  B's reply lands in the replaced map and is lost; a reply racing a
  delete loses the reply. Each needs two live tabs on the same comment
  inside a sync window, so the reach is small. Delete winning is a
  defensible rule; losing a reply after the deleting side has Undone is
  not.
- **M-2. A chapter whose notes are stored the old way (one array) can
  resurrect a deleted note** (`notes.ts`). If one tab deletes a note
  while another adds one, the result is `["c1","c2","cmt_…"]`, with c1
  back. Both writers turn the whole value into entries, and the adder
  writes an entry for every old note, the deleted one included. The
  whole form arises only from builds of this branch before this pass, or
  from a list that is not keyable. Prod never wrote it.
- **M-5. M6 is partly done.** The divider's tip still names only the
  mouse. The split tabs have no arrow keys and no `aria-controls`. The
  kind row still reuses `composerTitle` as its group label.

## Studio: letter spacing on chosen words (BEUK:tracking)

Stored with the text as `{trk:STEP|WORDS}`, STEP one of tight, snug, open,
wide, display (em −0.02, −0.01, 0.05, 0.12, 0.2). The 2.0 editor reads it
as the mark `tracking` (`src/book/editor/convert.ts`, `schema.ts`); 1.0's
page reads it in `inlineMd` (`inlineTrackRead`), every plain reading in
`inlineTagsStrip`, Word in `docxInlineRuns`, Markdown in
`contentToMarkdown`, the share in `src/shares/render.ts`. A book file's
stylesheet carries the five rules only when a section holds a span
(`holdsTrackSpan` in `src/book/css/bookCss.ts`: log blocks left out, the
backslash rule below, a line break inside an older span allowed).

**A span per line** (review fix pass, 2026-12-11). The editor never stores
a line break inside a span: the guard in `studio/src/editor/tracking.ts`
takes the mark off every line break and off a hard break's backslash, in
every block, and `setTracking` sets one span per line. 1.0 joins a
paragraph's lines before reading it, so an older span holding a line
break is still drawn; every plain reading and the stylesheet's test read
it too (a blank line ends any span).

**Backslashes before a form** (review fix pass, 2026-12-11; the same rule
for `{trk:` and the six tags `<s>`, `</s>`, `<sup>`, `</sup>`, `<sub>`,
`</sub>`). A run of n backslashes right before a form is n >> 1 backslashes
the writer typed; when n is odd the form is the writer's characters (the
escape), when even it is the span or the mark. A backslash anywhere else is
a character. The converter writes a backslash of the writer's that ends
right before a form doubled (`inlinePlan` in `convert.ts`, shared with
`positions.ts` and the find, so text and offsets agree), and every reader
uses the rule: `ESCAPE_RE` in `convert.ts`; `inlineMd`, `inlineEscRead`
(under `inlineTagsStrip`), `docxEscRuns` (Word) and the Markdown export
in `client/index.html`; `inline` and `escRead` in `src/shares/render.ts`;
`holdsTrackSpan`. Imports write a file's own backslash run doubled before
the escape (n → 2n + 1); in Markdown an odd run is already the escape and
an even run takes one more (`irTrackWords`, the tag-escape sites, the
Markdown tag reader). What changed meaning: a stored `\\` (two) before a
form used to be a backslash and the escape; it is now a backslash and the
span or mark. A read-only count of prod (2026-12-11, counts only): 45
books; none holds a backslash, single or double, immediately before `<`
or `{trk:`; one holds sup/sub/s tags, with no backslash next to them. So
the rule changes the meaning of nothing stored.

**Known, not changed: Word spaces a heading's span at the body size.**
`docxTrackTwips` measures the step on the Word file's 12 pt body (Normal's
`w:sz 24`, `src/book/docx/docx.ts`), so a span in a heading (Heading 2 at
14 pt, the title at 26 pt) gets less than its em there. For V to decide.

## Studio: Outline — cards, list, status, tags and saved filters (client-only)

A third tab beside **Chapter Content** and **Typography Studio**:
**Outline** (`BEUK:outline`). It shows the book's own sections — never
copies of their text — as **Cards** (a corkboard, one index card per
section) or as a **List** (title, point of view, synopsis, status, tags,
words). The sidebar stays the binder; both views redraw whenever it does.

- **One data model.** Per section, optionally: `synopsis`, `status`
  (`todo` / `draft` / `revised` / `final`), `tags` (names) and `pov`.
  Each key is written only when it has a value (`normalizeSection` →
  `olSectionFields`), so a book saved before them serializes exactly as
  it always has. The book's tag colours and saved filters ride in
  `outline: { tags: [{ name, colour }], filters: [{ id, name, status, tags }] }`,
  absent when the book has none. Values outside the fixed set are dropped
  on load; a tag a section carries but the registry lacks is registered.
- **Not book text.** No export reads these fields: the EPUB, the print
  interior and the Word manuscript are byte-identical with and without
  them, and no word count counts them (`outline.synopsis.notexported`).
- **Scenes.** Beuk's scenes are the runs of text between scene breaks
  (`***`), and the breaks move as the writer edits, so planning fields
  live on the section. A card shows how many scenes its text holds,
  counted from the breaks as they stand.
- **Reordering** (drag a card or row; Alt + arrow keys on a focused card
  or row; the move buttons) runs through the chapter-operations path
  (`chopRun`): a "Before moving <name>" History snapshot, the tier law
  (front, body and back matter stay in their groups), chapter numbers
  kept in sequence when the book was numbered in sequence, and a
  ten-second Undo. Only the order moves. A Part moves as its divider,
  as in the binder.
- **Status** shows as a coloured stripe and dot *and* its text label.
  **Tags** are free text (case-insensitive: "Mara" and "mara" are one
  tag), up to 30 per section, each with one of eight colours chosen in
  *Tags in this book*, where a tag can also be removed from the whole
  book (with Undo).
- **Filters.** Status chips match any picked status (including "No
  status"); tag chips match only sections carrying every picked tag. The
  bar says how many are shown and how many the filter hides. A filter can
  be saved under a name ("Needs work") and reopened in one click; saved
  filters ride the book.
- **Grid** (the third view, `olGridHtml`). Rows are the story's own
  sections (body matter, Parts aside; `olGridSecs`), in book order and
  narrowed by the status and tag filter. A section with no words yet is a
  row too, so a book can be planned before it is written.
- **Plot threads** are the Grid's first columns, the writer's own
  (Dabble's Plot Grid). A thread is added from the bar above the grid,
  renamed in its header, and removed there with Undo (its notes go with
  it and come back with it). Each square is a note of up to 2,000
  characters on what that thread does in that section. Threads ride the
  book as `outline.threads: [{ id, name, colour }]` (up to 30); notes ride
  their section as `threads: { threadId: note }`, only the non-empty
  ones. A note whose thread the book does not have is dropped on load. A
  book without threads writes no `threads` key anywhere, so it serializes
  as before. Like synopses, notes are not book text: no export reads them
  and no word count counts them. Self-check: `outline.grid.threads`.
- **Custom fields** (Scrivener's custom metadata), the writer's own:
  text, list, checkbox or date (`OL_FIELD_TYPES`). Made, renamed and
  removed (with Undo, values and all) in the "Custom fields" panel under
  the filter bar, which shows in every view; a list's choices are typed
  there with commas between. Every card and List row gets one control per
  field, and the Grid gets a column per field before the plot threads,
  with a footer count of the sections that have a value. Fields ride the
  book as `outline.fields: [{ id, name, type, options? }]` (up to 20);
  values ride their section as `custom: { fieldId: value }`, only the set
  ones: text and a list choice up to 500 characters, a ticked box as
  `true`, a date as `YYYY-MM-DD` (anything else is refused). A choice
  taken off a list stays on the sections that have it and still shows. A
  value whose field the book does not have, or that does not fit its
  field, is dropped on load. A book without fields writes no `fields` or
  `custom` key, so it serializes as before. Never exported, never
  counted. Self-check: `outline.fields`.
- **Covenant columns** follow the threads: the Covenant's entries, by
  type, then by first appearance, then by name. Each square is the Covenant's own count
  of that name in that section (`bibleMentions`, cached on the text, so
  the matching rule is the Covenant's: aliases, exact case, "Not a
  mention", longest wins), shaded against that entry's busiest section;
  a footer row gives each entry's total. Nothing is typed into the grid
  and nothing is stored: opening it leaves the book file byte-identical.
  A square opens the desk with that section's first mention selected
  (`bibleJump`). An entry never named shows only empty squares, which is
  the point: a character who drops out of the middle of the book shows
  as a gap. With neither threads nor Covenant entries the view says how
  it fills and offers both. Closing the Covenant redraws the grid.
  Self-check: `outline.grid.fills-from-text`.
- **In the sample.** *The Lantern Coast* ships with nine Covenant entries
  (Mara, Elias Vane, Tomas, Nell, Agnes, Petra, Mr. Venn, Gullwick, Gull
  Terrace) and three plot threads (The east channel, Elias's chart,
  Harrow and Venn) with a note where each one moves, every note taken
  from that chapter's own text, and three custom fields: "Opens at" (a
  list), "When" (text) and "Check the depths" (a box, ticked on the three
  chapters the Notebook's depths note is pinned to). Each value is read
  from that chapter's own opening; a chapter whose opening does not say is
  left unset (`buildSampleBook`). The sample's word count stays exactly SAMPLE_WORDS (25,933 since the showcase pass).
- **Per device:** Cards, List or Grid and whether front and back matter show
  (`beuk.outline.v1` in localStorage, guarded). Not in the book.
- Phone width: cards become one column and list rows stack (container
  queries on the view). Arabic mirrors; planning text fields are
  `dir="auto"`. All 13 locales. Self-checks: `outline.cards.reorder`,
  `outline.synopsis.notexported`, `outline.status.tags`,
  `outline.filter.saved`.

## Studio: one palette with the site — sea blue and amber (client-only)

The studio's chrome wears the landing page's palette (`client/site/site.css`
`:root`), so `/` and `/studio` read as one product (`BEUK:studio-blue`).
Only interface tokens changed; the book's own themes, fonts, colours and
the preview of the book are untouched.

- **Paper** (default): `--bg #eceee0`, `--panel #f8f4e9`, `--panel-2
  #fffdf4`, `--ink #22333a`, `--muted #5d6d66`, `--line #d5dcc9`,
  `--accent #14607a` (the site's sea blue), `--gold #a87e2c` (the site's
  amber, for marks, bars and warnings) and `--gold-ink #7f5f1c` where amber
  is text.
- **Candlelight**: the same identity at night — deep sea-dark surfaces
  (`--bg #0a1317` … `--panel-3 #1a2b31`), a lighter sea blue accent
  `#5fb0c9` and lamp amber `#d6a94f`; Zen at night opens on a blue field
  with an amber lamp glow.
- New tokens: `--gold-ink`, `--focus` (a fallback `:focus-visible` ring for
  every control without its own), `--scrim` (dialog backdrop) and
  `--stage-glow` (the preview stage under Candlelight) and `--control-edge`
  (the off toggle's outline, 3:1 on every surface).
- The header mark is the site's own SVG lockup mark (ink stem, amber
  bands) instead of the raster logo.
- Every text/surface pair meets WCAG AA in both themes (4.5:1 text, 3:1
  marks and focus rings); self-check `ui.theme.palette` measures them, the
  computed colours of Export, an on toggle and the lockup, and scans the
  studio stylesheet for the old brown/maroon hex.
## Studio: Rights — all rights reserved, public domain, Creative Commons (client-only)

Project Settings has a **Rights** choice; it decides the generated copyright
page (print, EPUB, Markdown, Word) and the EPUB's `dc:rights`, and the
audio script's closing credits when they carry the rights line.

- **All rights reserved** (the default): `Copyright © <year> <author>. All
  rights reserved.`, the permission line and the fiction notice — exactly
  the page Beuk has always made.
- **Public domain**: "This work is in the public domain.", then "First
  published in <year>." when the original year is given, and "This edition ©
  <year> <name>." when a publisher or editor is named for what the edition
  adds of its own. The permission line and the fiction notice are left out
  (there is no permission to ask for, and the original author never made the
  notice).
- **Creative Commons**: one of CC BY, BY-SA, BY-NC, BY-NC-SA, BY-ND (all 4.0
  International) or CC0 1.0, each named with its licence URL. The copyright
  line stays (`Copyright © <year> <author>.`) with "This work is licensed
  under the … licence (CC BY 4.0): https://creativecommons.org/licenses/by/4.0/";
  CC0 reads as the standard waiver. The permission line is left out — the
  licence replaces it.
- **Custom**: the writer's own line (the old free-text Rights field), with
  the rest of the page as before.
- **Book file.** Only Public domain and Creative Commons are stored:
  `meta.rightsMode` (`"pd"` / `"cc"`), `meta.ccLicence`, and for public
  domain `meta.firstPublished` and `meta.editionHolder` when filled. A book
  without them is read exactly as before, from `meta.rights`, so old books
  keep their exact output and serialize unchanged. The keys are read
  strictly on arrival and never carried from the last book on the desk.
- The copyright page's own editor shows the Rights field for All rights
  reserved and Custom; for Public domain and Creative Commons it names the
  choice and points to Project Settings.
- The page's words are English, as the generated copyright page has always
  been; the controls are in all 15 interface languages.
- Self-checks: `rights.pd.everywhere`, `rights.cc.licence`,
  `rights.legacy.unchanged`, `rights.settings.form`. The simulation marks
  its Gutenberg saga volumes public domain and checks their EPUBs
  (`rights.saga-public-domain`).

## Studio: slim shell — the sample's pictures are files (BEUK:slim)

Step 1 of the staged refactor of `client/index.html`. The sample story's
36 pictures and its packaged cover used to ride inside the page as ~10.7 MB
of base64 (`SAMPLE_IMAGES`, `SAMPLE_COVER`), so every first visit downloaded
them before the studio could be used. They are now files:
`client/assets/sample/<id>.jpg` and `client/assets/sample/sample-cover.jpg`,
the exact JPEG bytes (decoded from the old base64, never re-encoded; the
base64 round-trips to the old text byte for byte), listed with size and
SHA-256 in `client/assets/sample/manifest.json` and in the page's own
`SAMPLE_IMAGE_FILES` / `SAMPLE_COVER_FILE`. The other big line,
`SAMPLE_SECTIONS` (~139 KB), is the novella's text and stays in the page.

- **Text stays synchronous.** Load still swaps the whole novella onto the
  desk in one synchronous state change. A picture that has not arrived yet
  rides as its usual entry with empty `data` and is filled in place when the
  file lands (every `applyBookDoc` fills from what is already here), so the
  book ends up with exactly the entries it always had — same id, name,
  mediaType, ext and base64 data; exports, backups, EPUB, print and the
  self-checks see the same book. Whether the sample is untouched ignores
  whether its pictures have arrived yet.
- **Where the files come from.** Cache Storage first, then the network;
  only bytes with the listed length and SHA-256 are accepted. Both service
  workers precache them (`BEUK_SAMPLE` in `client/sw.js` and
  `client/assets/sw.js`), but after the worker controls the page, on the
  page's request (`BEUK_SAMPLE_CACHE` → `BEUK_SAMPLE_READY`) — not in
  install (8 MB there would hold back the first visit's takeover reload by
  seconds) and not in activate (that would hold every fetch). The page
  warms them once that answer comes (or after 20 s without one), and at
  once when the sample is opened. Measured: the 37 files are downloaded
  once per first visit, by the worker.
- **Never exported without them.** EPUB, Word, box set, print view, print
  interior, print HTML, Markdown, standalone HTML, the archive exports,
  cover/wrap downloads, the backup file, the store-ready server run and the
  shelf save all wait for the sample's pictures when the sample is on the
  desk. If they cannot be fetched (a first visit that lost the network),
  the writer is told plainly ("The sample's pictures could not be
  downloaded…") and the export does not run; they are fetched again when
  the device comes back online. 2 new strings, 13 locales.
- **Measured** (Playwright 1.49.1 Chromium, fresh profile, the static
  server the self-checks use, no compression, median of 5):
  `index.html` 16,430,441 → 5,746,092 bytes (after this change's own code);
  bytes before the studio is usable 18,273,031 → 7,588,609 (document +
  scripts 17,895,636 → 7,211,214); time to usable 1,990 → 1,078 ms (an
  earlier pair of runs: 3,452 → 1,087 ms). Counting the service worker's
  traffic, a whole first visit with the sample opened moved 67.8 MB → 21.6
  MB (the old worker also re-downloaded the 16 MB page for its shell
  cache).
- Shell cache `beuk-shell-v18`. Self-check `shell.sample.external` (async);
  `tests/slim-shell.test.ts` holds the size budget (5,800,000 bytes), every
  manifest file's size and SHA-256, and the page / manifest / both workers
  naming the same files.

## Studio: removing pictures from the image library (client-only)

A picture lives once in the book's image library (`state.images`) and is
referenced by id from everywhere it appears. The library (the **Insert
Image** dialog, and the same grid in the scene-break picker) now lets the
writer take a picture out of the book.

- **Where is it used.** `imglibUsageMap()` / `imageUsage(id)` answer it in
  one pass for every role the studio has: image markers in any section's
  text (by section name; a frontispiece's marker is listed as the
  frontispiece), a chapter's opening plate and backdrop, a scene break's
  picture, the made cover's artwork (or "kept in the cover maker" when
  the recipe holds it but the chosen background does not show it), the
  jacket flap photo, the book's scene-break ornament and heading
  flourish, and the same two choices inside the writer's saved themes.
- **The delete control.** Each picture gets a small bin button in its
  corner (seen on hover or keyboard focus where a pointer can hover;
  always shown on touch). Its accessible name is "Remove “name” from the
  book". The cover maker's small artwork strip is a picker for the
  maker's working copy and offers no delete — remove from the library
  instead.
- **An unused picture** is removed at once: a History snapshot is taken
  first ("Before removing a picture"), the picture leaves the library,
  and a toast offers **Undo** for 10 seconds.
- **A used picture** asks first, listing where it is used ("Used in:
  Chapter Three (in the text), Chapter Five (plate)"), with **Remove it
  everywhere** and **Cancel** (focus starts on Cancel; Escape cancels and
  returns focus to the bin button). Remove it everywhere clears each use
  the way the editor's own controls do: the marker line leaves the text
  (like the section card's remove), plate and backdrop go to "No plate" /
  "No backdrop" (the plate's alt text is kept, as there), the scene break
  drops its picture (like the scene picker's Remove), a cover whose
  artwork it is goes the way of Settings' **Remove** cover (the made
  cover and its recipe — the dialog says so), the flap photo clears like
  the maker's own Remove, and a flourish falls back to the built-in
  fleuron / no heading flourish (like removing it under Your flourishes).
  Undo puts the picture and every use back; a use is restored only where
  its place still stands empty, so nothing done in the meantime is
  overwritten.
- **Remove unused pictures (n · size).** Counts the pictures nothing
  references and their total size (base64 length × 3/4, the figure the
  library shows for each picture), snapshots first, removes exactly those,
  and offers Undo. With none, only the note "Every picture in the library
  is in use." is shown.
- **The sample story's pictures** (ids `sample-img-…`) carry no delete
  control and are never counted as unused **while the sample is the book
  on the desk**: they belong to the sample, which can always be reloaded
  exactly. A note in the library says so. In a book imported over the
  sample they are ordinary pictures: unused ones are counted and removed
  like any other.
- **Storage truth.** After a removal the picture is gone from
  `serializeBook().images`, from the record the device save writes to
  IndexedDB (the previous record, `book-prev`, holds it until the next
  save) and from the next shelf save. **But the History snapshot taken
  before still holds it** — that is what lets a writer get a picture back
  after the toast has gone (History → restore). Its bytes move from the
  book's pictures to `historyPool`, written once however many snapshots
  hold it, so the saved book stays about the same size right after a
  removal (plus the snapshot's text), and gets smaller once every
  snapshot holding the picture is deleted in History or pushed out by
  newer automatic snapshots (ten are kept, `pruneAutoSnapshots`). The
  library note says this in plain words.
  To keep History from multiplying the book, a run of removals with no
  other edit in between shares one snapshot. Measured on the sample
  (`serializeBook()` JSON, 7,828,750 bytes with no History): two named
  snapshots and one automatic one make 8,281,626 bytes (the old
  full-copy format: 31,314,993); removing a 134,940-byte picture then
  leaves it at 8,281,652 — the picture's bytes moved from the book to
  `historyPool`, written once.
- **Toasts.** Toast action buttons take clicks again (`#toasts` passes
  pointer events through to the page; the button now opts back in — no
  toast's Undo could be clicked with a pointer before), and the toast
  stack is as wide as a toast may be, so a phone no longer squeezes a
  toast into a narrow column. `toast(msg, icon, { label, onClick, ms })`
  takes an optional `ms` for a longer Undo window.
- **Languages.** 32 strings in all 13 packs; sizes and file names are
  wrapped in Unicode isolates so an Arabic sentence keeps "141.3 KB" and
  "ferry.png" whole.
- **Checks.** In-studio `images.usage.finds-every-role`,
  `images.delete.unused-undo`, `images.delete.used-clears-roles`,
  `images.cleanup.unused-only` and `images.delete.leaves-serialized-book`
  (`runBeukSelfChecks()`; registered client-only in Housekeeping), on a
  fixture book holding one picture in every role; `tests/imagelib.test.ts`
  guards the registration, the 13 locales and the snapshot kind.
- **Hooks (tests only, never in the UI):** `window.beukImageLib`
  (`usage`, `usageMap`, `unused`, `remove`, `undo`, `requestDelete`,
  `cleanup`, `isSample`, `removeWithToast`).

## Warmth Phase 0 (M4)

The public surfaces that make Beuk feel like a place rather than a
checkout. All of it is unauthenticated and read-only except the
Founders' Shelf application; none of it touches pricing or checkout.

- **Help reading room** — now the Help & Support centre (H1/H2, its
  own section below): server-rendered from `content/help/`. Caddy
  proxies `/help*`, `/thanks*`, `/changelog` and `/roadmap` to the app;
  everything else at the site root is still Caddy's static mount.
- **Support contact** — rendered **only when `SUPPORT_EMAIL` is set**
  (V, 2026-10-25: the mailbox does not exist yet, so `.env.example`
  and Compose leave it empty). Unset, no page shows an address, a name
  or a reply promise: the Help pages' "When the guides run out" block
  (`#support`), the footer address, the "write to …" hints, and the
  `/support` page's write-in line (`<!--BEUK_IF_SUPPORT-->` block) are
  all absent — no empty mailto. `SUPPORT_NAME` and
  `SUPPORT_REPLY_PROMISE` are used only with `SUPPORT_EMAIL`, each only
  when set; there are no built-in defaults any more.
- **Ko-fi tip jar** — set `KOFI_URL` in `.env` and a "Support the
  maker" jar appears at the foot of the Help pages and on `/thanks`
  (the post-export landing). **While `KOFI_URL` is unset, no jar is
  rendered anywhere** — no placeholder, no dead link. It is never
  called a donation and never appears on a pricing or checkout surface
  (there are none in this codebase). **The jar is temporary: it stays
  only until paid plans are live** (V, 2026-10-25). Pages that carry it
  load `/help/billing-gate.js`, which asks `GET /api/billing/status`
  and hides every `data-kofi` element (the jar, the header "Support"
  link, the caife section of `/support`) only when the answer is an
  explicit `{ "live": true }`. A 404/501, any other answer, a network
  error or no answer within 1.5 s keeps the jar showing.
- **Caife** (V, 2026-10-29) — the Ko-fi button reads "Buy a Caife"
  (caife is Irish for coffee) on `/support` and on the jar; payment
  stays on Ko-fi, in a new tab. Clicking it on `/support` plays the
  thank-you on the page's plate: a note in Cormorant Garamond italic falls onto a dawn
  sea, folds into a paper boat and sails off, then "Go raibh maith
  agat". There is no payment check; the thank-you is said either way,
  and `localStorage` `beuk.support.lastCaife` keeps the boat out on
  the water for seven days on that device. The scene is
  `client/assets/caife/boat.js` on three.js r128, vendored as
  `client/assets/vendor/three.r128.min.js` (MIT; byte-identical to
  cdnjs, SRI-pinned on the page and re-hashed by
  `infra.deploy.vendored-libraries`); it draws only while the plate is
  on screen and the tab is visible, and its clock stops while the tab
  is hidden, so a writer back from Ko-fi still sees the note fold.
  Reduced motion shows one still frame; without WebGL the plate keeps
  a painted sea and the thank-you text. Since V's pick on 2026-10-31
  the plate is realistic: a real dawn (the last stars, cloud lit from
  below, the sun's glitter path on the water), a headland with a
  lighthouse, a ship in the haze and a few gulls, lit in linear HDR
  and tone-mapped once as it is printed onto the page. The paper is
  still the page's: the note is `--paper` with the BEUK mark in
  `--amber` and the words in `--ink`, and the printed grain (on by
  default) lets `--paper` show through the ink so the plate reads as
  part of the page rather than a video on it.
- **Brand** — the sub-brand beside the wordmark and the footer of every
  warmth page is `beuk.studio`, the production domain
  (`BRAND_SUBLINE` / `BRAND_FOOTNOTE` in `src/warmth/pages.ts`; the
  static pages are kept equal to them by `tests/branding.test.ts`). The
  studio tagline is "your EPUB & print studio" in all 15 interface
  languages. **Beuk is not open source**: the repo has no licence file
  and `package.json` is private, so no page claims otherwise. The
  `ui.brand.domain` self-check fails if "free" or "open source" returns
  to the tagline in any language. The sample book's imprint "Quiet
  Shelf Studio" is fictional demo data and stays as it is.
- **Changelog & roadmap** — `/changelog` renders `CHANGELOG.md` (repo
  root; entries credit the writers who asked), `/roadmap` renders
  `docs/roadmap.md` — the same file Housekeeping's Reference pillar
  serves — by status: In progress, Planned (in build order), Exploring,
  Shipped (newest first, dated). Edit the Markdown, the pages
  follow; there are no other copies to keep in sync.
  **Both wear the Help pages' frame** (`chrome` in `src/help/render.ts`:
  logo, Guides / Error codes / Search / Changelog / Roadmap, the shelf
  status pill, Candlelight, **Open the studio** → `/studio`), so Help,
  the changelog and the roadmap read as one place; they used to carry
  the older warmth header with no way back to the studio. **The roadmap
  is a board, not an essay** (`src/warmth/roadmap.ts`): the Markdown is
  read into its columns (`parseRoadmap`), each item shown as its title
  and first sentence with the rest under **More**; In progress is the
  band across the top, Planned (numbered, as it is the build order) and
  Exploring sit side by side, Shipped is a dated list with its newest
  six open and the rest under "N earlier releases", and a row of
  jump links gives each column's count. Write each item as
  `- **Title.** One sentence that says what it is. Anything else.`
  (Shipped: `- **YYYY-MM-DD — Title.** …`). `tests/roadmap-board.test.ts`
  reads the real roadmap and checks every item and every word arrive,
  then feeds it messy Markdown (CRLF, no bold, no full stop, a stop
  inside brackets, an empty column, raw `<script>`), which is read and
  escaped, never thrown.
- **Status line** — `GET /api/status` returns a scrubbed public
  summary (app, version, build stamp, db up/down, latest Self-checks
  outcome + when). (The Help pages no longer fetch it: they render
  their own shelf status server-side — see Help & Support below.) `GET /api/config/public` exposes just the
  support contact and jar URL for pages and the future client.
- **Founders' Shelf** — `POST /api/founders/apply` (public) takes a
  name, an email, and one line about what they write; validated and
  throttled per IP (in memory — proportional for a single-process
  deploy). Applications land in `founders_applications`; the only read
  path is Housekeeping's audited `founders.list` action. No emails are
  sent in this milestone.
- **Streak forgiveness, surfaced** — the streak API now also returns
  `freezesAvailable`, the upcoming `pauseDays`, and `pausedToday`, so
  the client can show the forgiving parts (repair balance, planned
  time off) instead of just a number.

## Help & Support (H1 + H2)

The Help centre is content plus a small renderer. Round 5 builds the
content model (H1) and search (H2) only; there is **no AI assistant, no
support-request form and no Housekeeping triage** (H3–H5 are out).

**Content (H1.1–1.2)** — `content/help/`:

- `guides/<slug>.md` — 13 guides in a small Markdown subset with front
  matter (`slug, title, blurb, group write|ship|keep, audience[],
  updated, readMinutes, related[]`, optional `new`), sections `## Steps`
  (each step may carry `tech:`, `pane:` and `highlight:` hints),
  `## Explanation`, `## Troubleshooting` and `## Panes` (format in
  `src/help/content.ts`). The 11 pre-H1 guides were migrated with their
  copy verbatim — `tests/help-content.test.ts` renders each one and
  compares its text with the old page's (`tests/fixtures/help-v0/`).
  The two intended edits: check-your-book gains a fourth step and an
  updated honest limit (server EPUBCheck from Your Archive → Run
  EPUBCheck), and the decoder's "present but undeclared" code is
  corrected from RSC-009 to **RSC-008** (EPUBCheck's RSC-009 is a
  fragment-identifier rule). `saving` and `share` are new, written from
  this README's Local-first saving and Beta-reader share links sections.
- The guide page's right-hand pane shows **real excerpts**, each with
  its source: the studio's validator results and file list for the
  sample book (KDP preset, captured 2026-10-25), and a real EPUBCheck
  5.2.1 run over a copy with one `</p>` removed on purpose. They are
  labelled "Excerpt, not live".
- `errors.json` — the BEUK- error dictionary (24 entries): `code,
  category, title, severity, says[], cause, steps[], guide, maps
  {epubcheck, validator, http, store}, sources[]`. Every EPUBCheck code
  and line is checked against the bundled EPUBCheck 5.4.0 message bundle
  (`tests/fixtures/epubcheck/MessageBundle-5.4.0.properties`; the report and console
  captures beside it are real 5.2.1 runs, labelled as such); validator, studio and server lines
  against the repo's own strings. Store wording is shown only when it
  was found on the store's own page — none was this round, so the KDP
  and Apple entries cite their pages but quote nothing.
- `home.json` — search suggestions, the four "start from where you
  are" cards, and the guide order.

**Codes at the source (H1.3)** — EPUBCheck job messages gain `beuk`
(the entry whose `maps.epubcheck` lists the id, or `null`); the studio's
validator shows the BEUK- code on every line that is not a pass, linked
to `/help/errors/<code>` (client self-check `help.validator.beuk-codes`);
HTTP error bodies gain `code` (see API).

**Pages (H1.4)** — `/help/`, `/help/<slug>`, `/help/errors`,
`/help/errors/<code>`, `/help/search`, from `src/help/render.ts`;
content cached in memory (re-read on change outside production). Paper
and Candlelight follow the studio's `beuk.theme.v1`, applied by a tiny
head script before first paint. Stylesheet and scripts are served at
content-hashed paths (`/help/static/help.<hash>.css` …) because the
studio's service worker answers static GETs cache-first. No inline
scripts or handlers; the enforced CSP is unchanged. Everything works
without JavaScript (search posts to `/help/search`; the dictionary rows
are `<details>`). The shelf-status strip is read live: app (up — it
rendered the page), db (`select 1`), the job queue, whether EPUBCheck
is **installed** (never "up"), and the latest Housekeeping self-check
run — or says it is unknown / none yet. The headline says "All's well
on the shelf" only when every one of those was checked and is fine
(db up, queue read, EPUBCheck installed, latest self-check passed); a
failed self-check reads "found something to tidy", db down reads
"Something is down", and anything else is a neutral "Up — …" line
naming each gap (for example "Up — EPUBCheck not installed; no
self-check run yet").

**Search (H2)** — migration `013_help_search.sql`: `help_docs` (one row
per guide, guide section and error entry; generated weighted tsvector +
GIN; pg_trgm GIN indexes on title and codes when the extension is
available — it is in `postgres:16-alpine`; where it is not, the
migration still succeeds and search uses an in-app trigram twin) and
`search_log (q_hash, q_text ≤ 200, results_count, clicked_ref,
created_at)` — no user id, no IP. `help_docs` is rebuilt from the
content at boot (idempotent upsert, rows for removed content deleted);
both tables are excluded from backups (derived / anonymous statistics).
A query matches, in order: every code in it (BEUK-…, EPUBCheck ids like
RSC-005, the HTTP statuses the dictionary maps — a pasted multi-line
report is scanned up to 20 000 characters), then
`websearch_to_tsquery('english')` ranked with `ts_headline` snippets,
then — only when nothing matched — trigram `word_similarity`.

Tests: `tests/help-content.test.ts` (guides parse, verbatim copy,
dictionary grounding, code mapping, old URLs, support on/off, live
status, codes in HTTP bodies) and `tests/help-search.test.ts` (exact
code wins, a real pasted EPUBCheck report, full text, trigram with and
without pg_trgm — PGlite loads it from its contrib build —, the
anonymous log, idempotent rebuild, rate limit, the no-JS page).

## Privacy and terms pages

`GET /privacy` and `GET /terms` (Caddy proxies `/privacy*` and
`/terms*` to the app; `src/legal/render.ts`, route in
`src/routes/warmth.ts`) render `content/legal/privacy.md` and
`content/legal/terms.md` in the warmth chrome (Voyage, `warmth.css`).
The text was written from what the code does: every statement traces to
a row of **`docs/privacy-inventory.md`**, which cites file and line.
When the code starts storing or sending something new, update the
inventory and the page in the same change. The text is a draft, not
legal advice — it has not been reviewed by a lawyer.

- **Operator slots** (`.env`): `LEGAL_OPERATOR_NAME`,
  `LEGAL_CONTACT_EMAIL` (falls back to `SUPPORT_EMAIL`),
  `LEGAL_POSTAL_ADDRESS`, `LEGAL_JURISDICTION` (terms),
  `LEGAL_HOSTING_LOCATION` (privacy), `LEGAL_EFFECTIVE_DATE`
  (`YYYY-MM-DD`). An unset slot renders a visible "has not been
  published yet — this part is being completed" notice in its place,
  and a box under the title lists every missing detail. No name,
  address or jurisdiction is ever invented.
- **The date** under the title is `LEGAL_EFFECTIVE_DATE` ("In effect
  from …") or, when unset, the content file's own `updated:` line
  ("Last changed …"). Bump `updated:` whenever you edit the text.
- **Content format:** `key: value` front matter ended by `===`
  (`title`, `updated`, `note` — the note becomes an HTML comment), then
  Markdown (`src/warmth/markdown.ts`). `[[if billing|kofi|offsite|stock|mail|schedule|noschedule]]
  … [[end]]` blocks appear only when that feature is on for this server
  (billing = live-mode checkout configured, the same rule as
  `/api/billing/status` `live`), so the page never describes something
  this server does not do. `{{contact}}`, `{{hosting}}`, `{{whoruns}}`,
  `{{jurisdiction}}` and the config numbers (`{{sessiondays}}`,
  `{{backuphours}}`, `{{keepdaily}}`, `{{keepweekly}}`,
  `{{keepmonthly}}`) are filled from config.
- **Linked from** the footer of every Help page, the warmth pages
  (changelog, roadmap, thanks, support), the reset page and the
  beta-reader `/read/` page; in the studio from the sign-in / create
  dialog and Project Settings → "Beuk on this device" (shown only when
  the studio has its server). Four studio strings (`legal.*`) in all 13
  locales. The service workers pass `/privacy` and `/terms` straight to
  the network, like Help.
- **Known gaps the pages state honestly:** no self-serve account
  deletion (requests go by email); no retention limit for help search
  records, Founders' Shelf entries and local backups (container logs
  are rotated by size, 3 x 10 MB, with no time limit).

Tests: `tests/legal.test.ts`.

## Hardening (abuse, crashes, shutdown, headers)

- **Rate limiting.** `POST /api/auth/login` and `POST /api/auth/register`
  each have an in-memory per-client-IP token bucket (separate buckets):
  `AUTH_RATE_BURST` attempts (default 10), then one more every
  `AUTH_RATE_REFILL_MS` (default 60000). Over the limit → `429` with
  `Retry-After` (seconds). In-memory means per process and reset on
  restart — proportional for the single-node deploy, not for replicas.
  Forgot / reset / change-password have their own limits (see the
  account-basics section).
- **Real client IP.** Express `trust proxy` is set to `TRUST_PROXY_HOPS`
  (default **1** — Caddy). Caddy ignores any client-sent
  `X-Forwarded-For` and sets its own, so `req.ip` is the address Caddy
  saw; a spoofed `X-Forwarded-For` does not buy a new bucket (verified
  live through Caddy). The Founders' Shelf throttle uses the same
  corrected `req.ip` (before this, every request looked like it came
  from Caddy, so one busy visitor throttled everyone). **If you run the
  app without a proxy in front, set `TRUST_PROXY_HOPS=0`**, or clients
  can pick their own IP.
- **No login timing oracle.** An unknown email still spends one argon2id
  verify against a per-process dummy hash, so response time does not
  reveal which emails have accounts.
- **Crash-proofing.** A download whose stored file vanishes or can't be
  read after the existence check answers `500 {"error": "export file is
  missing from storage"}` instead of killing Node (unhandled stream
  error). The pg pool has an `error` listener: a Postgres restart drops
  idle connections, gets logged, and the next query reconnects
  (verified live with `docker compose restart db`).
- **Graceful shutdown.** On SIGTERM/SIGINT the server stops accepting
  connections, lets in-flight requests finish, gives a running job up
  to `SHUTDOWN_GRACE_MS` (default 20000) and otherwise marks it
  **failed** with "the server was shutting down" (queued jobs stay
  queued and re-run at next boot), closes the pool and exits 0 (1 if
  requests had to be cut). Compose runs the app with `init: true`
  (Docker's tini as PID 1) and `stop_grace_period: 30s`.
- **Expired sessions** are deleted at boot and every
  `SESSION_PURGE_INTERVAL_MS` (default 1 h).
- **Keep-alive outlives the proxy pool** (`src/http-server.ts`). Caddy
  keeps idle connections to the app for 2 minutes and reuses them; Node
  closed idle keep-alive sockets after 5 s. A request Caddy wrote onto a
  socket at the moment Node closed it came back **502** ("read: connection
  reset by peer" in Caddy's log) and a POST is not retried — that is how a
  sign-in with the right password failed on a second device in simulation
  run 1, and it reproduces on demand with parallel sign-ins after ~5 s of
  idle. The app now keeps idle sockets 125 s (`keepAliveTimeout`, above
  Caddy's 2 min) with `headersTimeout` above that, so the proxy is always
  the side that closes. `tests/upstream-keepalive.test.ts`.
- **Sign-in refusals explain themselves.** Every refused `POST
  /api/auth/login` writes one JSON line to the app log:
  `{"event":"auth.login.refused","at":…,"reason":"no_account"|"mismatch"|"error","userId":…}`
  (`error` = argon2 threw, e.g. a malformed hash, which used to read as a
  wrong password). No email, password or hash is logged; the answer to
  the client is the same 401 for every reason.
- **The sign-in dialog says what really happened.** Only a 401 says the
  email and password don't match; a 5xx (a proxy 502 included) or no
  answer says the shelf is out of reach and to try again; a 429 shows the
  wait message. Self-check `auth.signin.error-by-status`.
- **Healthchecks.** `app` probes `/api/health` with node's `fetch` (the
  image has no curl); `caddy` probes its admin API on `localhost:2019`
  (independent of DOMAIN/TLS mode) and only starts once `app` is
  healthy.

### Security headers (Caddyfile)

Every response carries `X-Content-Type-Options: nosniff`,
`Referrer-Policy: strict-origin-when-cross-origin`,
`X-Frame-Options: SAMEORIGIN` and an **enforced**
`Content-Security-Policy` (the `/read` reader sends its own, stricter
policy instead; every other page — studio, help, thanks, support,
changelog, roadmap, `/reset` — gets this one):

```
default-src 'self';
script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval';
style-src 'self' 'unsafe-inline';
font-src 'self' data:;
img-src 'self' data: https://images.pexels.com https://api.openverse.org;
connect-src 'self' https://images.pexels.com https://api.openverse.org;
worker-src 'self'; manifest-src 'self';
media-src 'self' blob:; frame-src 'self' blob:;
form-action 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'self';
report-uri /api/csp-report; report-to csp
```

What is still allowed, and why — honestly:

- **`'unsafe-inline'` for scripts and styles.** The studio is one
  self-contained `index.html` whose code lives in inline `<script>`
  blocks and whose markup uses inline styles; the help index, support and `/reset` pages
  carry small inline scripts too. So the CSP does
  **not** stop an injected inline script — it stops scripts from any
  other origin, plugins, `<base>` hijacks, foreign form targets and
  framing. Moving the studio to nonces/hashes would be the next step.
- **`'wasm-unsafe-eval'` for scripts.** On-device dictation compiles its
  speech engine (ONNX Runtime, WebAssembly) from `/studio/dictation-model/`,
  Beuk's own origin. It permits WebAssembly compilation only;
  JavaScript `eval` and `new Function` stay refused.
- **`blob:` for frames and media.** A research file opens in the
  Notebook from an object URL made from the book's own bytes: a PDF in
  a frame, a recording or a clip in a player. The studio types each
  Blob from a fixed list (`rsKinds`), never HTML; research pictures
  stay `data:` URIs.
- **No third-party script host.** JSZip, mammoth, lucide and jsPDF are
  vendored under `client/assets/vendor/` (with SRI), so `script-src` names
  no CDN. `'unsafe-eval'` is **not** granted.
- **No font host.** The web fonts are self-hosted under `/assets/fonts/`
  (see **Web fonts** above), so `style-src` and `font-src` are `'self'`
  (plus `'unsafe-inline'` / `data:` for inline styles and uploaded fonts)
  and Google's font hosts appear nowhere in the policy — a browser
  enforcing it cannot fetch a font from Google. (Changed 2026-10-26; before
  that, both Google Fonts hosts were allowed in `style-src`/`font-src` and
  `connect-src`.)
- **`images.pexels.com`** — signed-in cover and scene photo search goes
  through `/api/stock` (Pexels); every Pexels photo URL is on this host
  ([Pexels API docs](https://www.pexels.com/api/documentation/)).
- **`api.openverse.org`** — when no shelf answers, photo search queries
  Openverse straight from the browser and shows its thumbnails
  (`/v1/images/{identifier}/thumb/`,
  [schema](https://api.openverse.org/v1/schema/)). Openverse *originals*
  live on each photographer's own host (Flickr, Wikimedia, …) and are
  **not** allowed: in that offline-from-the-server mode, picking a photo
  fetches the original first, the CSP refuses it (one `connect-src`
  violation), and the studio falls back to Openverse's thumbnail — a
  smaller picture. Signed-in Pexels search is unaffected.
- **`data:`** for images and fonts (book pictures, covers, uploaded fonts
  are data URIs). `blob:` is not needed and not allowed.

**Violation reports** go to `POST /api/csp-report`
(`src/routes/csp-report.ts`): both the legacy `report-uri` format
(`application/csp-report`) and the Reporting API (`report-to csp` +
`Reporting-Endpoints: csp="/api/csp-report"`, `application/reports+json`).
Per client IP it is rate-limited (token bucket, 30 burst, 1 per 2 s →
429), bodies over 16 KiB are refused (413), at most 20 reports per POST
are read, and each report becomes **one log line** — disposition,
directive, the blocked resource reduced to its origin or keyword, and the
document/source reduced to a path with queries and share/reset tokens cut
(`/read/:token`, `/reset`). No IP, user agent, referrer or script sample
is logged, and nothing is stored. Browsers that support `report-to`
ignore `report-uri`; the Reporting API only delivers over HTTPS or
localhost, with a delay of up to a minute.

`Strict-Transport-Security: max-age=31536000` is sent only over HTTPS
on a host other than `localhost`/`127.0.0.1`, so local mode
(`http://localhost:8090`, or `https://localhost`) is never pinned.

**How the allow-list was proven** (throwaway compose project
`beuk-csp`, no published ports, Playwright inside Caddy's network
namespace on `http://localhost`): a Playwright click-through of every
studio feature — load, sample book, typing, every toolbar button,
uploads (picture, font, flourish, cover, cover art), dictation (stub
recogniser), Read Aloud (stub voice), all 10 device previews incl. the
hardcover mini-book, cover maker, case-laminate wrap + dust-jacket PDF,
EPUB/DOCX/Markdown/HTML/ACX downloads, inspector/validate/a11y/preflight,
print preview + spreads, Store-ready report, DOCX/Markdown/TXT import +
import report, register / change password / sign out / sign in /
forgot / reset with a real emailed token, shelf save + open, export
archive saves, beta share link + `/read` + comment + comment in the
studio, Pexels cover and scene photo search, every help page, thanks,
support, changelog, roadmap, language switch to Arabic and Japanese,
service worker + offline reload, and the in-studio self-checks — with a
`securitypolicyviolation` listener in every frame, the console scanned
for CSP messages, and the app log watched for `/api/csp-report` lines
(the test stack's Caddyfile drops `report-to`, because headless Chromium
registered the `csp` endpoint but never uploaded a `report-to` report in
100 s, while it does send `report-uri` reports; a violation inside the
service worker's own context would only show up there, and none did).
Run first against the policy as report-only, then **enforced**: zero
violations and zero uncaught page errors, apart from the documented
Openverse-original case above. A positive control (a foreign
`<script>`, `fetch`, `<img>` and `<object>`) is refused and all four
reach `/api/csp-report`. Note: Chromium does not apply `'unsafe-eval'`
checks while DevTools/Playwright is attached, so the click-through wraps
`eval`, `Function` and string timers in a tripwire instead; a plain
headless Chrome (no DevTools) confirms `eval` and `new Function` throw
`EvalError` under this policy.

## Tests

```bash
npm test
```

Runs the full suite (node:test) against a real Postgres engine in-process
(PGlite — the same migration SQL and queries as production, no Docker or
database server needed). Covers: register/login/logout, duplicate and
invalid credentials, manuscript CRUD, **owner isolation** (user B gets 404 on
read/update/delete and an empty list), streak building across day
boundaries, a missed day **with** a freeze (repaired, streak kept) and
**without** (streak restarts, longest remembered), pause behaviour and
validation, and auth requirements on every protected route. M2 adds:
export save → list → download round-trip with SHA-256 integrity, all five
formats, export owner isolation, manuscript-link validation, the upload
cap (413), the webhook accepting a correctly-signed event and flipping
forged/unsigned webhooks changing nothing, and checkout/webhook
returning a clean 501 while billing is unconfigured. The billing
plumbing adds, against a local fake Stripe API (no real Stripe calls
anywhere in the suite): duplicate delivery processed once, a failed
delivery retried rather than skipped, unpaid async checkouts granting
nothing until `async_payment_succeeded`, out-of-order delivery (a stale
"active" after "deleted"), past_due grace (kept inside 7 days, gone
after; unpaid at once), refunds and disputes following the retrieved
status, test events never granting on a live server, no email
attribution (unattributed subscriptions fail the Housekeeping check),
checkout customer reuse, price allow-list and 409, and a lapsed writer
still listing, reading, saving and exporting books with share links
working.
M3 adds: 404 for anonymous and non-admin callers on **every**
Housekeeping route, admin granted only by the CLI (never by registering
or logging in) with immediate revoke, a healthy
Self-checks run (client-only cases reported with reasons, the run
stored), loud failure on a corrupted archive file, the 409 lock
conflict, a canary secret appearing in **no** Housekeeping output
(API responses, backup manifest/settings/dump, promotion manifest),
the restore preview → confirm flow on the test database, Rehearse
against a PGlite scratch database, and the promotion gate refusing
each missing precondition before succeeding with all of them.
Backups add (`tests/restore-coverage.test.ts`, `tests/offsite.test.ts`):
a share with two comments, a reader and a job surviving backup →
change → restore (and present in the `pre-restore-…` snapshot), jsonb
array round-trips under node-pg's parameter encoding, the table
completeness guard, the repeatable-read dump, password-reset tokens
emptied on restore, an old-format backup refused by name, and, against
a fake restic, the scheduler (backup, push, retention arguments, drill,
audit, lock), not-configured reporting, a broken credential and a
retrying probe turning freshness red with the real error, a tampered
snapshot failing the drill, and no restic or B2 secret in any output.
Real restic against an S3 server is the full-stack proof under
"Scheduled and off-site backups". The suite runs node's default
concurrency; on a small Docker VM, `node --import tsx --test
--test-concurrency=4 "tests/*.test.ts"` is the same suite with fewer
PGlite processes at once.
Zen sound adds (`tests/sound.test.ts`): every file in
`client/assets/sound/` listed in its CREDITS.md with a matching sha256
of the shipped bytes and nothing unlisted, each entry naming a CC0 /
public-domain source with the licence line quoted (never a
public-domain mark), or for our own renders CC0 plus the render command
whose seed matches the script's, the size budget,
one file per scene with the synthesis gone, and both service-worker
twins runtime-caching (never precaching) the files in `beuk-sound-v2`
and retiring older sound caches.
M4 adds: every help page, the decoder, and the thanks page serving
200 through the app; the tip jar present in the served HTML when
`KOFI_URL` is set and entirely absent (with the word "donation"
nowhere) when it isn't; the support block carrying the configured
human + promise; `/api/status` shape with a canary secret nowhere in
it and the latest Self-checks run summarised; the changelog/roadmap
pages rendering their seeded sources; Founders' Shelf apply →
validation → 429 throttle → admin-only audited listing (404 for
everyone else); and the streak response's freeze/pause surfacing.
M5 adds: the jobs pipeline end-to-end through the real adapters with
**stub tools** (a fake `java` script emitting a canned EPUBCheck
JSON report, a fake `gs` copying its input) — an epubcheck job on an
own export finishing `done` with the parsed counts/messages stored
(`passed: false` when the report has errors), cross-user 404s on
both job creation and job reads, wrong-format sources rejected per
kind, a pdfx job archiving its output as a `pdfx` export linked to
the source's manuscript, the unconfigured-tool path completing
**failed** with "not configured" (never a pass), and a runaway tool
killed by the per-job timeout. The real EPUBCheck/Ghostscript
binaries cannot run in the test sandbox — the stubs prove the
pipeline around them (see Jobs, residual limits).
Hardening adds (`tests/hardening.test.ts`): the token bucket's burst /
refill / retry-after maths, login and register 429 + `Retry-After` per
client IP (a spoofed left-most `X-Forwarded-For` entry doesn't escape
it; another IP is unaffected), the founders throttle keyed on the
corrected IP, unknown-email login costing comparable time to a wrong
password, concurrent duplicate register → one 201 + one 409, non-UUID
ids → 404 on every `:id` route and id-bearing body, a download whose
file became unreadable after the stat → 500 JSON with the server still
up, the pg pool surviving an `error` event, expired-session purge,
graceful shutdown (in-flight request finishes, new connections refused,
pool closed, exit 0), and a job outliving the shutdown grace marked
failed while queued jobs stay queued.
Account basics add (`tests/account.test.ts`): forgot-password giving
the identical status/body/headers for a known and an unknown address
(and mail only for the real one), the token stored only as a hash,
reset setting an argon2id hash and revoking every session, token reuse
rejected, expiry after 60 minutes, a short password not burning the
token, one link spending the others, change password (403 on a wrong
current password, other sessions revoked, this one kept), sign out
everywhere, the per-IP 429 and silent per-address limit, the
unconfigured path (`emailDelivery: "not-configured"`, link only in the
console log, nothing logged with `MAIL_LOG_LINKS` off), a real
nodemailer hand-off to an in-process SMTP stub (and an honest failure
when nothing listens), the `/reset` page headers, and Housekeeping's
mail status / test send / self-checks with SMTP credentials scrubbed.
The Store-ready tie-in adds: the PDF inspector over hand-built PDFs
(PDF/X-shaped file with inherited MediaBox, TrimBox, declaration,
OutputIntent and embedded fonts; an unembedded font plus RGB in a
Flate-compressed content stream; objects packed in a compressed object
stream with a UTF-16 hex string; files with no fonts or no PDF at all
staying unknown), the pdfx job carrying `inspection` on its result, and the
Ghostscript arguments permitting exactly the ICC profile the definition
file names (with `-dSAFER` kept first).
Share links add (`tests/shares.test.ts`): create → list → read with the
token returned once and stored only hashed; the frozen copy unchanged
until republish; revoke → 410 (page and comment API); expiry → 410 and
re-opened by clearing it; comment validation, honeypot and
resolve/unresolve/delete; **IDOR** — another writer gets 404 on every
owner route, including mixing their own share id with someone else's
comment id; **XSS** — a manuscript carrying `<script>`, `onerror=`,
`javascript:` links and SVG/HTML "images" renders inert (the only script
on the page is the nonce'd helper); the per-IP and per-share comment
limits; and the owner's email absent from every public page and the
public comment API.

### Node 24's wasm crash and `--no-wasm-code-gc`

Both test scripts start node with `--no-wasm-code-gc`, and the test runner
passes it on to every file's process. Running one file by hand, pass it
too: `node --no-wasm-code-gc --import tsx --test tests/x.test.ts`.

The studio suite and the e2e run carry it as well, since both run the real
app on PGlite under Node 24: `studio/vite.config.ts` gives it to the vitest
workers (`test.execArgv`; Node refuses the flag in `NODE_OPTIONS`), and CI
starts `node --no-wasm-code-gc studio/e2e/book.mjs`. Run by hand, the e2e
takes the flag the same way. Neither had shown the crash in its CI logs by
2026-12-04; the flag is there because the same V8 runs the same wasm.

**What it stops.** Without it, about one server-test run in 33 on CI lost
a whole file to a V8 abort: 6 of 202 completed server-test jobs, 2026-12-01 to 12-04, node
24.22.3, in account-portal, aris-draft, aris-editorial-route, aris-insert
(twice) and book-observe. The file's tests pass, or never start, and the
runner says only `'test failed'`. The log says `# Check failed:
jit_page.has_value().` or `# Check failed: jit_page_->allocations_.erase(addr)
== 1.`. Symbolized against the official node 24.22.3 binary, all six have
one stack: `Runtime_TierUpWasmToJSWrapper → ~WasmCodeRefScope →
WasmCode::DecrementRefCount → WasmEngine::FreeDeadCode →
FreeDeadCodeLocked → WasmImportWrapperCache::Free →
WasmCodeAllocator::FreeCode → ThreadIsolation::UnregisterWasmAllocation`.
That is V8 freeing a wasm-to-JS import wrapper that was already freed.

**The bug is V8's** (crbug 409379692). A wrapper that wasm code GC has
marked dying can still be found in the wrapper cache, and the lookup takes
a reference before it checks `is_dying()`. When a GC finishing on another
thread frees the wrapper, that reference frees it a second time. V8 fixed
it in [9b8ca54d5a](https://github.com/v8/v8/commit/9b8ca54d5a) (April
2025). Node 24 ships V8 13.6 without the fix, 24.23.0 included (its
`WasmImportWrapperCache::MaybeGet` is unchanged). The backport,
nodejs/node#66376, is still open (nodejs/node#66366, #67556 report the
same crash). Node 26's V8 has the fix (`AddRefIfNotDying`). The other
thread in our processes is esbuild's worker: with a cold tsx cache (a CI
runner starts with none), tsx calls esbuild's `transformSync`, which
starts a worker thread. All six crashed files are among the first 23 of
the 71 PGlite files to start, while the cache is still filling. That is a second V8 isolate, and it takes part in every
wasm code GC (`--trace-wasm-code-gc` shows two isolates reporting, and
the worker finishing some GCs). The app's own workers can do the same.
PGlite is only the wasm that runs; the bug isn't PGlite's, and upgrading
PGlite doesn't avoid it (#67556 is PGlite 0.5.16).

**Why the flag works.** With wasm code GC off, a dying wrapper is never
freed, so it cannot be freed twice. Turning the GC off is a mitigation:
the V8 bug is still in Node 24. The cost is that dead wasm code stays
until its module dies or the process ends. In a test process that showed
no cost: 20 PGlite rounds (one run each, on the Legion) peaked at
1,111 MB without the flag and 1,098 MB with it, and the suite's run time
on CI stayed within the runners' own spread.

**The repro.** `tools/wasm-crash/micro.mjs` runs the bare V8 path without
PGlite. It churns wasm instances whose JS imports are tiered up at once
(`--wasm-wrapper-tiering-budget=1`), under `--stress-wasm-code-gc`, with
an idle worker isolate. `tools/wasm-crash/stress.mjs` runs it in many
fresh processes and counts the endings:

    node tools/wasm-crash/stress.mjs --procs 400 --concurrency 4 --mode idle
    node tools/wasm-crash/stress.mjs --procs 400 --concurrency 4 --mode idle --node-flag=--no-wasm-code-gc

On Linux node 24.22.3 its crash stack has the same frame addresses as
the CI crashes. Counts on GitHub runners (2026-12-04, 400 processes a
job): node 24.22.3, 45 of 1,200 processes ended badly (33 `Check failed`,
9 signal deaths, those inspected on the same frames, and 3 hangs), and 0 of 1,200 with
`--no-wasm-code-gc`; node 24.23.0, 12 of 400; node 26.14.0, 0 of 800. On the Legion (node 24.15.0), 24 of 200 against 0 of 200. A worker
that churns wasm too (`--mode churn`) did not reproduce it (0 of 400).
The real suite under the same two V8 flags lost a file in 3 of 16 runs
without `--no-wasm-code-gc` (one printed the check; two died with nothing
in the log) and in 0 of 16 with it. That alone is weak (p ≈ 0.11); the
micro counts carry the weight.
**The flag can go** when the suite runs on a Node whose V8 has the fix
(a Node 24 with the backport, or Node 26): run the first command there,
and expect no `Check failed` in 400 processes.

### CI on GitHub (Linux)

`.github/workflows/ci.yml` runs the gates on GitHub-hosted `ubuntu-latest`
runners (standard runners only; larger runners are billed even on a public
repo) on every pull request, on every push to `main`, and by hand
(workflow_dispatch). The jobs run in parallel:

- **what changed** (`tools/ci/scope.mjs`, V, 2026-12-26): a pull request
  or merge that touches only public pages, their words, content, docs or server
  tests skips the studio suite, its typecheck, the page self-checks and
  e2e; one that touches the account page runs only the e2e group that
  opens it. Any file the script does not know means a full run, and so does
  a run by hand. A run on `main` is never cancelled by the next push, so
  each merge is judged by its own files. The run's summary says which it was and why;
  `node tools/ci/scope.mjs <file>...` says it beforehand.

- **server tests**: `npm ci`, then plain `npm test` (node's default
  concurrency is fine on a Linux runner; `test:bench` is the 16 GB Windows
  cap). Both scripts carry `--no-wasm-code-gc`: see "Node 24's wasm crash
  and `--no-wasm-code-gc`" above.
- **renderer image**: `docker compose build renderer`, then the container as
  the tools overlay runs it (internal network, read-only disk, memory limit),
  then `tools/ci/renderer-image-check.mjs` inside it: a book with a chapter in
  each script the image has a face for must come back as a PDF, every section
  set by the engine and every face from `fonts.lock`. The other jobs run the
  renderer's code on Playwright's browser, never the image itself. It runs on
  every pull request; the same command checks a freshly built image on the box.
- **studio suite**: `npm ci` at the root (studio tests import server code),
  `npm ci` in `studio/`, then `npx vitest run`. The DOCX oracle venv
  (msoffcrypto-tool 6.1.0) is installed and `BEUK_DOCX_ORACLE=required` is
  set, so a missing oracle is a red, not a condition-skip.
- **blog tools (Python)**: the Beuk editor's tests
  (`tools/blog/editor/test_beuk_editor.py`) and the blog importer's
  (`tools/blog/test_import_post.py`), each run as
  `python -I -X utf8 <file>` on Python 3.14, the version the editor runs on
  at the Legion. They need only the standard library and no network: each
  test puts its source page in a throwaway cache (V, 2026-12-07).
- **blog desk (browser)**: the blog desk's tests that the server job
  condition-skips, run where their tools are: the 13 that drive Chromium
  (`tests/blog-desk-browser.test.ts`, the editor's keys, clicks, pastes
  and autosave; `tests/blog-desk-pdf.test.ts`, the PDF) and the 2 that make
  pictures with the importer's `write_pictures`, which needs Pillow
  (`tests/blog-desk-edit.test.ts`, `tests/blog-desk-import.test.ts`). The
  job runs in Playwright's image with `.github/actions/browser`, and makes
  a Pillow 13.0.0 venv on uv's Python 3.14 (`DESK_PYTHON`); Pillow stays
  out of both package.json files. Until 2026-12-20 these 15 never ran in
  CI. A skip here would be fake-green, so the job fails unless the TAP
  summary says `# skipped 0`.
  Its last step runs `tests/old-fonts-browser.test.ts`, the page /old-fonts,
  under the same rule.
- **typesetting engine (browser)**: `tests/typeset-renderer.test.ts` and
  `tests/typeset-bidi.test.ts`, which need Chromium and the renderer's own
  packages (`npm ci` in `deploy/renderer`) and condition-skip in the server
  job. The job fails if any of them is skipped.
- **page self-checks**: `node tools/page-selfchecks/run.mjs` with
  playwright-core 1.61.1 installed outside the checkout
  (`.github/actions/browser`, which exports `PLAYWRIGHT_CORE`) and
  Playwright's own Chromium with its Linux libraries. It passes only when
  the result is exactly `known-not-passing.json`; that ledger was written
  from Windows runs, so a Linux difference shows up as a red to explain,
  never as a ledger entry added for green.
  This job and the e2e jobs run in Playwright's own image,
  `mcr.microsoft.com/playwright:v1.61.1-resolute`, which holds Chromium's
  system libraries and the 1.61.1 browsers. So no job runs apt: the
  Ubuntu mirrors had failed jobs before any test ran, even with apt
  retries. The image tag must equal the playwright-core version in
  `.github/actions/browser`; change both together. The image is the
  `-resolute` (Ubuntu 26.04) one, the same release as the runner host.
  Its fonts are not the host's: it has no DejaVu. The pages' sans
  (`--ui`) falls back to WenQuanYi Zen Hei there, against DejaVu Sans on
  the host, so the same chapter can lay out and print differently (4 A4
  pages against 5). A layout-dependent check has to hold in both.
  The job passes `--timing report` (V, 2026-12-01: "CI reports, the
  Legion gates"). Three checks hold a time budget tuned to the Legion:
  `bible.editor.perf`, `insights.perf` and `perf.typing.longbook`. Each
  notes apart whether its budget held and whether the rest held (the
  page's `scTiming`). With the switch, such a check whose rest held prints
  `MEASURED (not gated on CI …)` with its times and budgets, and counts
  neither as a pass nor as a failure. One whose rest failed fails as
  before. Without the switch (the Legion), nothing changes: the same
  verdicts, the same output. Only absolute bars count as timing. In
  `perf.typing.longbook` those are the long book's handler median
  (≤ 40 ms) and p95 (≤ 150 ms). Its two growth limits stay gated on CI.
  They compare the long book's medians with the short book's on the same
  machine, so they measure scaling, not raw speed (ruling 2026-12-01). If
  they flake on runners, that goes back to V.
- **e2e**: `studio/e2e/book.mjs`, one job per group (`E2E_ONLY=<group>`),
  all against one production build of the studio (the `studio-build` job,
  passed on as an artifact). Every group is in the matrix; a group red
  on `main` is left out, with the workflow saying why, and put back when
  it is green. `noEditGate` and `oneSafety` are back in
  (2026-12-01): both threw in `choose()`, which waited for the Title
  Page's text editor to be visible, though a generated page hides it and
  shows `#genEditor` (1.0's syncEditor, studio task 4). `choose()` now
  waits for the section's editor to be mounted and for it or
  `#genEditor` to be shown. `wave6` is back in the matrix (2026-12-01). Its two reds on
  `main`, constraint 79's report HTML and the throw on `#btnIrDismiss`,
  came from the import card (BEUK:importcard, af0af97e, 2026-11-20),
  which the e2e had never followed; now it does. Behind them was a
  third red: "a report event on Dumas costs under ~50 ms" (V,
  2026-11-04). The card made it 53 ms (32.8 ms before) by counting the
  book's words on every draw. BEUK:typingperf's memo was keyed by
  section object, and a 2.0 import session hands 1.0 new objects on
  every click. With the memo also found by section id, the report's own
  part of a click fell from 36-46 ms to 11-19 ms (an interleaved A/B on
  the Legion). The whole group then passed on the Legion, but the import
  session around each click still cost 30-55 ms there, and the bar
  measured 43.6-68.7 ms over five runs: marginal. V kept the bar
  (2026-12-01), and the session was made cheaper (`studio/src/import/
  import.ts`, "PERF"). Its time on Dumas was all JSON work on the whole
  book: exportBook ~14-18 ms, arriveForExport ~5-6, the state's clone
  ~6, the flush's two stringifies of the sections ~7. exportBook's book
  is now kept while nothing in the book changed (any transaction on the
  spine or a body, or a change in which bodies are attached, lets it
  go; each session gets its own structuredClone), and the session's
  start is kept as each key's JSON, parsed only when something changed.
  Both give exactly what they replace (`test/import-session-perf.test.ts`).
  In an interleaved A/B the bar measured 20.6-22.7 ms against main's
  40.0-43.8. It is a plain check, not a p95 line, so
  `BEUK_E2E_P95=report` does not cover it. `lockcopy` gets the DOCX oracle
  venv. It is built with uv's standalone Python, because setup-python's
  Python had no working ssl module inside the Playwright container. Its
  lock-off comparison still reports NOT RUN without
  `LOCKCOPY_BASE`. `studio/e2e/shell.mjs` is not in CI.
- **Typing latency: CI reports, the Legion gates** (V, 2026-12-01). The
  e2e matrix sets `BEUK_E2E_P95=report`, and only the matrix sets it.
  With it, each "p95 under N ms" constraint in `book.mjs` prints
  `MEASURED (not gated on CI: runner speed; the bar is the Legion's)`
  with the measured p95 and the bar. Such a line is neither a pass nor a
  failure, and the run's last line counts these lines separately. A
  non-speed part of the same check (wave3b's "at least 290 keystrokes
  measured") still fails the run. Without the variable (the Legion),
  these constraints gate exactly as before. A GitHub runner measured
  p95 17.6–20.4 ms where the Legion measured 11.5 ms (PR #94), so the
  16 ms bar is held on the Legion.

No secret is used: the suites run on controlled fakes and CI logs are
public. A newer push to the same ref cancels the run it supersedes.

The Legion's queue stays for local work (a branch before it is pushed, a
re-run alone, a real-tool check). The Linux baseline in CLAUDE.md
(2026-11-17) is stale; re-establish it from the first green CI run on
`main` (its job summary lines), not from memory.

## Deploy to Hetzner (outline)

**Step-by-step launch list:** `docs/launch-checklist.md` (server size,
firewall, DNS, every `.env` value, first admin, backup + restore drill,
smoke test, rollback). It was written from a full production rehearsal
on a fresh Debian 12 box.

**Fast path:** `git clone` this repository onto the box (a fresh clone,
not a copy of a dev folder — see below), point DNS at it, then run
`DEPLOY_DOMAIN=beuk.studio ./deploy/install.sh`.
The script installs Docker if needed, writes a real `.env` (generating
the Postgres password — it never overwrites an existing `.env` or
rotates an existing password), stamps the build, builds and starts the
stack, verifies `/api/health`, and — unless `INSTALL_TOOLS=0` — adds
the EPUBCheck/Ghostscript tools image described under "Jobs —
Production setup". The manual outline below is the reference for
everything it does. What else it takes care of:

- **`.env` pins the stack for later commands.** It writes
  `COMPOSE_PROJECT_NAME` (default `beuk`) and `COMPOSE_FILE` (the base
  file plus the tools overlay when the tools were installed), so a plain
  `docker compose exec app …`, `logs` or `up -d` typed later in the same
  directory reaches the same containers with the same files. Without
  them Compose uses the directory name as the project (a clone named
  `beuk-saas` found no running `app`) and drops the tools overlay.
- **Re-runs keep the domain.** Re-running after `git pull` keeps the
  `DOMAIN` already in `.env` unless `DEPLOY_DOMAIN` is given;
  `APP_VERSION` moves with the build stamp unless you set your own.
- **www.** By default it also sets `WWW_DOMAIN=www.<domain>`: Caddy gets
  a certificate for it and answers every request with a permanent
  redirect to the apex, so the studio, its cookie and its local saves
  live on one origin. `DEPLOY_WWW=0` serves the apex only (then do not
  create a www DNS record).
- **Caddyfile changes go live.** The Caddyfile is a single-file bind
  mount; a `git pull` replaces the file and the running Caddy would keep
  the old one. The script restarts Caddy when the file it sees differs
  from the tree's, and otherwise runs `caddy reload`.
- **No step waits for ever.** The images are built first, without a limit.
  After that every docker command has one: `UP_TIMEOUT` (300 s) for
  `docker compose up -d`, `EXEC_TIMEOUT` (30 s) for the short ones. If
  `up` overruns, the script checks that every service runs on the image
  just built and that the app carries the new build stamp, and stops the
  deploy if not. If a Caddy check or reload overruns, it restarts Caddy.
  Each step is named before it starts, so a stall shows where it is.
- **Refuses a dev override.** `docker-compose.override.yml`
  (start-local.ps1's dev file: Caddy on port 8090) is loaded
  automatically by any bare `docker compose` command; the script stops
  when it is present on a real domain.
- **Logs rotate.** Every service logs through `json-file` with
  `max-size 10m`, `max-file 3` (Docker's default is unlimited:
  https://docs.docker.com/engine/logging/drivers/json-file/).

1. Point DNS: `beuk.studio` (and `www` if wanted) A/AAAA records at the
   Hetzner box.
2. On the box: install Docker + Compose plugin, clone/copy this directory.
3. `cp .env.example .env` and set real values **on the server only**:
   `DOMAIN=beuk.studio`, a strong `POSTGRES_PASSWORD`, `COOKIE_SECURE=true`.
   Never commit `.env`.
4. `docker compose up -d --build` (by hand, also set
   `COMPOSE_PROJECT_NAME`, `WWW_DOMAIN` and — with the tools overlay —
   `COMPOSE_FILE=docker-compose.yml:deploy/docker-compose.tools.yml` in
   `.env`, as install.sh does). Caddy fetches the Let's Encrypt
   certificate automatically; the app runs migrations on boot.
5. Backups are owned by Housekeeping's Evidence pillar: a scheduled
   local backup every 24 h (DB + settings + export volume) and, once
   the five off-site settings are in `.env`, an encrypted restic copy
   in a private Backblaze B2 bucket with a weekly restore drill (setup
   steps: Housekeeping → "Scheduled and off-site backups"). Local
   backups are never pruned automatically; watch the `backupdata`
   volume. Volume-level snapshots of `pgdata`, `exportdata` and
   `backupdata` remain a useful outer net.
6. After first boot, register your account in the app and grant it
   admin: `docker compose exec app node dist/admin-cli.js grant <email>`
   (run in the deploy directory, so Compose reads `.env`).
   Set `BUILD_STAMP` (or `GIT_SHA`)
   per deploy so Self-checks runs and sign-offs stamp the right build.
7. Warmth (M4, all in `.env`, all optional): set `SUPPORT_EMAIL` once the
   support mailbox really exists (until then no page shows any address,
   name or reply promise), `SUPPORT_NAME` / `SUPPORT_REPLY_PROMISE` if you
   want them shown with it (no defaults), and `KOFI_URL` when a Ko-fi page exists — until then no tip
   jar is rendered anywhere.
8. Jobs (M5, optional, any time): install the JRE + EPUBCheck jar +
   Ghostscript, set `EPUBCHECK_JAR` / `GS_BIN` in `.env`, and point
   the tools overlay installs the pinned CMYK press profile that
   `tools/PDFX_def.ps` names — the five steps under "Jobs — Production
   setup" above. Until then, EPUBCheck and
   PDF/X jobs complete as honest "not configured" failures.
9. Email (password reset): set `SMTP_URL` + `MAIL_FROM` in `.env`
   (or pass them to `install.sh`), then use Housekeeping's mail test.
   Until then no reset email is sent and the studio says so.

The same Compose file runs locally — only `.env` differs.

## The front door: landing page at `/`, studio at `/studio`

- **`/` is the landing page** (`client/site/index.html`, the "Voyage Out"
  design). Caddy serves it for the bare root only and marks the response
  `X-Beuk-Page: landing`. Its buttons are real: **Start writing** opens
  `/studio`, **Sign in** opens `/studio?signin`, and **Start your free
  week** opens `/studio?signup`. The studio opens its sign-in dialog once
  in that mode (or the shelf, for a writer already signed in), then drops
  the word from the address.
- **Returning writers skip it.** Once a writer has written on a device,
  the studio sets `localStorage["beuk.desk"] = "1"`, and the landing page
  sends that device straight to `/studio`. `/?home` always shows the page.
- **The studio is Beuk 2.0** (React, `studio/`, built by the image to
  `client/next/`) at **`/studio/`**, served by the app
  (`src/routes/studio.ts`; Caddy proxies exactly `/studio` and
  `/studio/…` to it). `/studio` answers 2.0's page too (200,
  no redirect: a browser keeps a permanent redirect with no
  `Cache-Control` for good, so one between `/studio` and `/studio/` would
  loop the moment the rollback, or 1.0's old Caddy, had sent the opposite
  one), and the page tidies its own address to `/studio/` before anything
  else runs, the query and the hash kept. So every link that names
  `/studio`, `/studio?signin`, `/studio?signup` or `/studio?book=<id>`
  (the landing page, the account page, Help, emails, bookmarks) still
  opens the studio, and its door. The old 2.0 address `/next` is gone
  (2026-11-20): the app has no route for it and Caddy no longer proxies
  it, so it is an unknown path like any other (Caddy's catch-all: 302 to
  `/studio` without an extension, 404 with one). Hashed build files
  (`/studio/assets/…`) are immutable; the page, its worker and the precache list revalidate on every load; an
  extensionless path is the app's own route (the page); a missing file
  with an extension is a 404. 2.0 still reads 1.0's static files at the
  site root (`/assets/…`, Caddy's static mount).
- **Books on a device carry over.** 2.0 reads 1.0's device store
  (`beuk-local`) read-only and imports a book it finds there; it never
  writes to it. Books on the cloud shelf open as before.
- **Service workers.** 2.0's worker (`/studio/sw.js`, scope `/studio`
  with no slash, allowed by the app's `Service-Worker-Allowed: /studio`
  header, caches `beuk-next-*`, the prefix kept from the `/next` days so
  warm caches survive) controls the studio at both addresses, so an old
  `/studio` bookmark opens offline as `/studio/` does. A scope matches by
  prefix, so it also takes `/studiofoo`, `/studio.html` and the like;
  nothing lives there (Caddy answers them with a 302 to `/studio` or a
  404), and the worker leaves those navigations alone. 1.0's old root worker
  (`client/sw.js`, scope `/`) is v23 and retires itself: on a browser that
  still holds v22 it skips waiting, deletes 1.0's `beuk-shell-*` and
  `beuk-sound-*` caches (never a `beuk-next-*` one), claims the open
  pages its scope still wins (a page under `/studio` belongs to 2.0's
  worker once that is registered, which then claims it itself, and
  deletes any `beuk-shell-*`/`beuk-sound-*` cache v22 stored late),
  unregisters, and while it lives answers no request, so the
  cached 1.0 page is never served again. `client/assets/sw.js` is 1.0's
  fallback copy (scope `/assets/`, which controls no studio page) and is
  unchanged.
- **1.0 is not served** any more (only `STUDIO_CLASSIC=true` brings it
  back, below); `client/index.html` stays in the repo as 2.0's build-time
  source (strings, tokens, lifted functions). The static catch-all no
  longer falls back to it: `/index.html` (old bookmarks) answers a 308 to
  `/studio` with the query kept; a missing path without an extension (an
  old link, a typo) a 302 to `/studio`, query kept (to `/studio`, so the
  app decides 2.0 or the rollback); a missing path with an extension a
  plain 404, never a page. Existing static files (`/assets/…`, `/sw.js`)
  are served as before. So no second studio writes to a device's books.
- **The installed app.** 2.0 links its own manifest
  (`studio/public/manifest.webmanifest`, served at
  `/studio/manifest.webmanifest`, no-cache): 1.0's name, description,
  colours, display and icons (by absolute path, `/assets/icon-*.png`),
  `"id": "/"`, `"start_url": "/studio/"`, `"scope": "/"`. 1.0's manifest
  has no `id`, so its id is its `start_url` (`../` from `/assets/`, which
  is `/`); 2.0's `"/"` resolves against its start URL's origin to the same
  URL (W3C Web Application Manifest §1.11, "Processing the `id` member").
  The spec says a manifest with an installed app's id "SHOULD be used as a
  signal that this manifest is a replacement" (§1.11), so a browser that
  follows it updates the existing install in place: it opens at
  `/studio/`, where 2.0's worker serves the studio offline. Whether and
  when a given browser applies it is the browser's call and is unverified
  (Chrome re-checks a manifest when it has not since the browser started
  or in the last 24 hours, and advises against moving a manifest's file:
  web.dev "How Chrome handles updates to the web app manifest"). Until it does, an existing install
  still opens at `/`: online that is the landing page, which sends a
  writer who has written to `/studio`; **offline it now shows the
  browser's offline page** (no worker covers `/` after v22 retires), where
  v22 used to open the cached 1.0 studio. Reinstalling from `/studio/`
  fixes it at once. 1.0's own manifest is unchanged (the studio-directory
  hosting still uses it).
- **The rollback: `STUDIO_CLASSIC=true`** (`.env`, then restart the app).
  For emergencies, not a second studio. The app then serves 1.0's
  `client/index.html` at `/studio` (with `Cache-Control: no-cache`, as
  Caddy served it before the switch) and `/studio/` and every other page
  path under it answer a 302 (`Cache-Control: no-store`, so it is never
  kept and flipping back cannot loop) to `/studio`, the query kept; 2.0's
  files are not served.
  The costs, stated plainly:
  - **Going to 1.0: words written in 2.0 on a device are not in 1.0's
    device store.** 2.0 keeps its own device books (its own IndexedDB
    databases); 1.0 reads only `beuk-local`. A book on the cloud shelf
    opens in both. A book kept only on a device opens in 1.0 as 1.0 last
    saved it there, without anything written in 2.0 since.
  - **Coming back to 2.0: words written in 1.0 on a device during the
    rollback never reach 2.0.** 2.0 imports `beuk-local` once only; after
    that it opens its own existing book first and never reads 1.0's store
    again (`studio/src/book/store.ts`, `startBook` / `importLegacyOnce`).
    Those words stay in `beuk-local`, which nothing in 2.0 shows. **Before
    flipping back, writers must put device-only books on the cloud shelf
    or export them** (and import them in 2.0).
  - 1.0 runs **online only**: it registers `/sw.js`, which is the retiring
    v23 worker, so 1.0 has no offline shell (its `pwa.installable`
    self-check reports that).
  - A browser that already holds 2.0's worker keeps it (its update check
    finds no `/studio/sw.js`). Its scope `/studio` covers 1.0's `/studio`
    too: online it is network first, so 1.0 opens; **offline, or while the
    app answers a server error, it opens 2.0's cached studio instead**,
    and words written there are in 2.0's device store, not 1.0's (they
    are there again once you flip back to 2.0).
  Set it back to `false` (or remove it) and restart to return to 2.0.
- **The page's claims are the studio's.** It names beuk.studio (not the
  sample book's imprint), and says nothing about being free or open
  source. It says a 21-day free trial comes with the account, and that
  your own words stay downloadable after it. Its counts (11 store presets, 24 trim
  sizes, 54 book languages) are checked against the studio's own tables
  by `tests/site.test.ts`. Its fonts are self-hosted
  (`client/assets/fonts/fonts-site.css`: Karla, Literata and IBM Plex
  Mono, the same OFL files as the studio), and its picture is a WebP in
  `client/site/`. Content stays visible without JavaScript; only the
  scroll reveal needs it.
- **Search and link previews.** `GET /robots.txt` keeps `/api/`,
  `/read/`, `/reset`, `/studio` (and `/studio/…`, by prefix),
  `/index.html` and Help search out of
  search engines and names the sitemap. `GET /sitemap.xml` lists the
  landing page, Help (every guide, with its `updated` date, and every
  error entry), the changelog, roadmap, privacy and terms pages, and
  `/support` while `KOFI_URL` is set (`src/routes/site.ts`, on
  `APP_BASE_URL`). The landing page and every Help page carry Open Graph
  and Twitter card tags over one 1200 × 630 preview image
  (`client/site/og.png`).

## Back to the page a sign-in interrupted (2026-12-25)

- `/studio?signin&then=<name>` (or `?signup`) goes on to that page after signing in. `then` is a name from the list in
  `studio/src/cloud/doors.ts`, never an address, so the sign-in cannot send anyone out of Beuk. The one name today is
  `ai-key`: signed out, `/account#ai-key` puts it on its sign-in links (`client/account/ai-key.js`, since the server
  never sees the hash). Opening the sign-in dialog by hand forgets it.

## Page files carry their hash, because the edge keeps them 4 hours (2026-12-25)

- The app answers its CSS and JS with `Cache-Control: no-cache`, but the edge replaces that with `max-age=14400`
  (measured on beuk.studio on 2026-12-25: `/byok`, `/account`, `/site` and `/help/warmth.css`). HTML is not cached. So
  after a deploy a returning browser draws the new page with the old files: the new `/byok` came up garbled and still.
- `assetHref('/account/account.css')` (`src/warmth/asset-href.ts`) gives the address with the hash of the file's bytes
  as `?v=`. `/byok`, `/account` and the blog's sheet use it; Help has hashed paths of its own (`src/help/assets.ts`).
  A new server-rendered page should link its files through it.
- Still at plain addresses: the School, legal and ARC pages, the static pages under `client/site`, `client/support`,
  `client/thanks` and `client/reset`, and the font sheets. The edge's Browser Cache TTL set to "Respect Existing
  Headers" would cover those.

## Fine typesetting in the studio: the preview is the PDF's engine (2026-12-25)

- `printTypeset` is on for every book and is written only when off. On, the print document carries
  `<meta name="beuk-typeset" content="{}"/>` and the renderer sets it (`docs/typesetting-engine.md`). The switch stands
  in the export panel and in the Print Interior View.
- The Print Interior View, the hardcover and the viewer show pages set by the same code: `studio/src/typesetting/`
  (`host.ts` in the page, `frame.ts` in a hidden sandboxed frame). `npm run typeset` bundles both into
  `client/assets/typeset/`, for both studios. The frame sets one section at a time and what it has set is kept, so an edit
  sets one chapter. Work starts when the writer pauses; an edit ends what is under way.
- The studio's web fonts are not the renderer's files: ten families are cut from another master, and none holds U+2010.
  `tools/typeset/faces.py` makes what is missing; pages are measured and drawn in those files ("Beuk print …").
- The frame may not wait for anything that needs drawing (`img.decode()`, `document.fonts.ready`): on a phone Chrome
  never draws a frame nobody sees.
- The page count is `printPageCount()`: the finished PDF's, else the count of the set pages, else the estimate. It holds
  for one state of the book (`hcSignature`). Spine, wrap, store check and the notes beside them read it; nothing keeps it.
- `tools/typeset/parity.mjs` holds the preview against a running renderer's PDF, line by line (`--phone` too);
  `tools/typeset/typing.mjs` measures keystroke to paint. Run both after a change to the engine or to the frame.
- Past 2^18 px Chromium gives places to 1/32 px only, so a long book laid out in one column ended pages a line elsewhere
  than the preview. The engine therefore stands every section at the top of the column (one grid cell for all): keep it
  so. Checked on 968 pages (`parity.mjs valois-02-chicot+preset=practical+trim=5x8`).

## The typesetting grader: one core, two places (2026-12-25)

- `src/grader/` has no DOM and no imports outside itself, because three things run it: the command line
  (`tools/typeset-grade.mjs`, through tsx), the tests, and the browser (`/grade`). Keep it so.
- The browser gets it from `/grade/core/<hash>/`: in the image the compiled `dist/grader/*.js`, from source TypeScript's
  transpiler. The hash is a folder because the modules import each other by relative names, which carry no `?v=`.
- `readPdfjsPage` walks pdf.js's operator list as its canvas does. After an upgrade of the vendored pdf.js, compare it
  with `CanvasGraphics.showText` there and run `tests/grader.test.ts`.
- `/grade` runs pdf.js's parser in a real worker, not on the main thread as the studio's import does: a whole book is
  read, and the page has to stay usable meanwhile. The worker file is the site's own (`worker-src 'self'`) and loads
  without SRI, which workers do not have.
- A change to a measure or a curve changes grades people may have posted. `docs/typeset-grader.md` holds the numbers the
  scale was set from; measure again and change them together.

## The writer's AI key: one place, used everywhere (2026-12-22)

- To writers these tools are BYOK (V, 2026-12-22): Aris is Beuk's own editor, who uses no key and no outside AI. The
  code, `/api/aris`, `ARIS_ENABLED` and the `aris_*` tables keep their old name; no writer-facing text of a key-based
  tool does. The page is `/byok` (`src/routes/byok-page.ts`, `client/byok/`, words in `content/byok.md`), a landing page that
  asks the server nothing. Aris has a page of her own, `/aris` (`src/routes/aris-page.ts`, `client/aris/`, words in
  `src/i18n/site/arispage.json`): a made-up page on which a visitor answers three findings with the studio's own buttons. It
  does not depend on `ARIS_ENABLED`. When her screen's words change (`ariseditor.json`), change them there too.
- The key is entered, tested, chosen and removed only on `/account#ai-key` (`client/account/ai-key.js`; present while
  `ARIS_ENABLED` is on). So is the on/off switch (V, 2026-12-24), which the studio's top bar also carries. No feature asks for a
  key of its own, and no client names a key or a model: a `provider` or `model` sent to `/draft` or `/editorial` is ignored.
- `src/aris/key.ts` is the only way to call a provider. `keyInUse(db, config, userId, job)` answers with the key the
  writer chose (`aris_settings.key_in_use`, else their first saved one) and the model for that kind of work
  (`aris_keys.models[job]`, else `aris_keys.model`, else `DEFAULT_MODELS`). `recordUse` writes the row in
  `aris_key_uses` BEFORE the call and its outcome after: no record, no call. A new feature that uses AI goes through
  both, adds its job to `JOBS`, and is named on the BYOK page (`content/byok.md`, "What leaves my
  book?").
- `POST /api/aris/key/:provider/test` asks the provider about the key and its models and spends no tokens. OpenRouter's
  model list is public, so its key is checked at `GET /key`; an OpenAI-compatible service with no
  model list, or one that shows it to a made-up key too, answers `keyChecked: false`, and the page says so.
- Drafts and editorial reads stream when the body asks `stream: true` (`src/aris/sse.ts`): `start` (key and model),
  `text`, then `done` or `error`. When the browser goes, the provider call is aborted and recorded as `stopped`.
- What the writer sees in the studio is `studio/src/aris/use.ts`: the key named where a call can be started, "Using
  your key" beside the BYOK switch while one is out, and the key and model under the proposal, with "what was sent".
- A call reads the shelf's copy, so the studio saves what is unsaved before a call (`studio/src/aris/shelf.ts`).
- The series Covenant reaches the prompt through `covenantEntries` (`src/aris/prompts.ts`) in the shape the studio saves;
  entries marked `ai: 'never'` stay home, and a book outside a series sends none.

## Accounts — your typesetting portal (/account)

Writing never needs an account. An account adds a shelf that follows you to any device, an archive for finished files, and links for beta readers. **/account** is where all of it comes together: a page from the server in the Paper style of Help. Caddy sends `/account*` to the app, and the service workers leave it to the network.

- **Signed out**, it is a calm page with *Sign in* and *Create an account*, which open the studio's dialog (`/studio?signin`, `/studio?signup`).
- **Signed in**, it shows your email address and whether it is confirmed; your shelf (title, about how many words, last saved, *Open in the studio* → `/studio?book=<id>`); your export archive with downloads; your beta-reader links and how many comments wait; your streak; your plan; password and sign-in; *Download all my data*; and *Delete my account*.

**Email confirmation.** Sign-up sends a link (single-use, 48 hours; the server keeps only its SHA-256). The link opens `/account/confirm`, where one button confirms; just opening the link changes nothing, so mail scanners can't use it up. An unconfirmed account works exactly like a confirmed one; confirming only means a reset email can reach you. "Send the link again" makes a new link and retires the old ones. Without SMTP_URL / MAIL_FROM the server says "email isn't set up on this server" and never claims a message was sent.

**Changing your email** needs your current password. A link goes to the new address and a short notice to the old one. The address changes only when the link is opened, and a pending change can be cancelled. While email is not configured, a change is refused with that reason; an address never changes unconfirmed.

**Download all my data** (`GET /api/account/export`) is one ZIP made on the fly. It holds every book on your shelf as a studio backup file (`manuscripts/<title> (<id8>).beuk-backup.json`, which the studio opens with "Open a backup"; books in the older front/body/back shape are flattened so they open too) plus `manuscripts/index.json` (shelf id, revision, dates, whether the studio can open it), every archived file byte for byte with `exports/index.json`, each reading link's settings, frozen copy and comments, `streak.json`, `jobs.json`, `account.json` and a `README.txt` that says what is where. Left out: your password hash, sessions, link tokens and readers' abuse-control hashes. One download holds up to 3.5 GB (the classic ZIP format, no ZIP64).

**Delete my account** needs your current password and the typed phrase `delete my account`. One transaction removes everything the account owns: sign-ins, reset and confirmation links, books, archive rows, server jobs, streak, reading links with their comments and reader counts, billing subscription rows, and the account. Then the archive files are removed from disk. Not removed: Founders' Shelf entries (they have no account id), the admin Housekeeping records, and the Stripe event ledger, which keeps each event id with no user attached. Copies stay in backups for the time the privacy page describes.

**Plan.** The Plan section shows what the server knows from verified Stripe webhooks (src/entitlements.ts). Until billing is configured it says plans are not switched on and everything is open. It never shows a price; the price is V's setting and is not set. Export always stays open.

Rate limits, per user and in memory: resend 3/hour, email change 5/hour, data download 5/hour, delete attempts 5 per 15 minutes; the confirm page allows 30 per 15 minutes per IP. API: `GET /api/account/summary`, `POST /api/account/confirm/resend`, `POST /api/account/email`, `POST /api/account/email/cancel`, `GET /api/account/export`, `POST /api/account/delete`. Change password and sign out everywhere stay at `/api/auth/password` and `/api/auth/sessions/revoke-all`.

In the studio, the shelf dialog links to the account page and shows a calm line when the address isn't confirmed. Right after you sign in or create an account, a book on the desk that has real writing and isn't on your shelf is offered a place there once ("Bring it to my shelf" / "Not now"). It is never uploaded unless you choose.

`GET /api/account/export/check` (signed in) answers 200, 413 or 429 without counting against the download limit; the account page asks it first, so a refusal shows on the page instead of being saved as a file. With a Stripe key, deleting an account cancels its subscription at Stripe (`cancelBillingForDeletedAccount()` in `src/account/plan.ts`); without one, the Delete section says it doesn't and who to ask. The Plan section reads `accountPlan()` (same file). Accounts made before migration 014 start as "not confirmed".

## Lists

A block whose first line starts `- `, `* ` or `• ` sets as a bulleted list
(two items or more, so one dash-led line stays prose); one whose first line
starts `1. ` or `1) ` sets as a numbered list, starting at that number. A
marked line starts an item, an unmarked line continues it, and bold and
italic work inside items (`listItemsOf` / `contentBlocksToHtml` in
`client/index.html`). Lists set in the preview, the print interior and the
EPUB (`<ul>`/`<ol class="book-list">`); the Word export writes real Word
lists (`word/numbering.xml`, one numbering instance per list, so a numbered
list keeps its start); a Word file's lists import as lists instead of being
flattened. The marks are not counted as words. The editor's toolbar has
List and Numbered buttons that turn the selected lines (or the paragraph)
into a list and back. Self-check: `chapter.lists`.

## Containers: verse, centre, right

A line exactly `::: kind` (an optional argument may follow the kind) opens a
container and a line exactly `:::` closes it; what lies between may span
blank lines. Containers are read before the text is split into blocks
(`parseContainers` in `client/index.html`); an unclosed one runs to the
end of the section, a stray `:::` is dropped, containers do not nest, and
a kind Beuk does not know sets its content as ordinary paragraphs. The
fence lines are markup: never counted as words, never narrated, and kept as
fences in the Markdown export (the same fenced-div syntax Pandoc reads).

Each kind is one entry in `CONTAINER_KINDS` — `html(seg, cx)` for the
preview, print interior and EPUB, `docx(seg, cx)` for the Word export, and
`keepLines` / `keepIndent` flags (the beautifier keeps the leading indent of
lines inside a `keepIndent` kind). The kinds today:

- `verse` — every line break kept, stanzas separated by blank lines, a
  line's leading spaces kept as its indent (a tab is four). Set flush left
  and ragged whatever the book's justification, no first-line indent or
  drop cap, a long line's turn-over hung, a stanza kept on one page when it
  fits (in a right-to-left book: flush right, the inset and turn-over on
  the right edge). In Word: one `Verse`-style paragraph per stanza with
  real line breaks. A scene break, a note definition (`[^1]: …`, a stanza
  of its own) or a picture line inside a verse takes the ordinary block
  path: the definition joins the section's notes, the picture stands as a
  figure (split out of its stanza), never set as verse lines.
- `center` / `right` — the enclosed paragraphs set centred / flush right
  with no first-line indent (signs, notes, sign-offs); in Word the same
  paragraphs with `w:jc` center / right.

The editor toolbar's Verse, Centre and Right buttons fence the selected
lines (or the cursor's paragraph) and take the fences away again. A Word
file's centred and right-aligned paragraphs — Mammoth's HTML carries no
alignment, so it is read from `word/document.xml` itself, the paragraph's
own `w:jc` or its style's through `basedOn` (`irDocxParaAligns`) — come in
as `::: center` / `::: right`, a run of neighbours sharing one container.
That happens only after the manuscript's first heading, so a centred title
page stays the lines the title-page reader expects, and a centred chapter
heading line stays a heading. Self-checks: `chapter.containers`,
`chapter.verse`, `chapter.align`.

## Poem Mode (BEUK:poemmode)

Asked for by a reader aged ten: a chapter that is a poem from its first
line to its last, without typing a fence. Work order: Poem Mode for the
writer's desk, 2026-11-24.

**The mark.** Two optional fields on the section (`docs/book-format.md`):
`mode: "verse"`, stored only for a poem (absent, or anything else, reads as
prose), and `verseAlign: "left"`, stored only when the writer chose left
(absent reads as centred). Kept by `normalizeSection` in `client/index.html`
and by the server's reader (`src/book/schema.ts`, `src/book/read.ts`: any
other value is dropped with a `bad-enum` warning, as `plateFit` is). Nothing
is migrated: a book made before the fields reads as prose and gains no key.
Switching Poem Mode off removes `mode` and leaves `verseAlign`, so the
choice is remembered. Only a body chapter can be a poem, never a Part and
never front or back matter (`poemAlignOf` in the page, `poemCan` in the
studio): the editor offers the mode nowhere else, and a `mode` stored on
such a section is not read.

**The text is the source of truth.** The fields say how the chapter's
`content` is read and never change it. Read as a poem, a new line of the
text is a line and a blank line parts two stanzas. That is what a
`::: verse` block has always meant for the lines inside it, and it is what
the 2.0 editor already types: Enter is a new line of the same block, a blank
line starts a new block (`studio/src/editor/behaviour.ts`). So Poem Mode has
no typing model of its own and no second verse markup. The one key that
differs is Shift+Enter: in prose it writes the mark of a line break the
page keeps (a backslash before the new line, BEUK:breaksshown); in a poem
every new line is kept already, so it writes the plain new line. A mark
already in the text (typed while the chapter was prose) is read as the end
of its line and is not printed (`poemSeg`); it stays in the stored text.

**The editor** (`studio/src/editor/poem.ts`, `PoemMode.tsx`,
`studio/src/styles/poem.css`; 2.0 only, 1.0's page has no such control):

- The P button, `#btnPoemMode`, opens the insert toolbar in a group of its
  own (`data-tg="mode"`) on a chapter that can be a poem. A plain toggle
  button: `aria-pressed`, named "Poem Mode" (`aria-label` and tooltip); the
  italic P is `aria-hidden`. Pressed, it takes `--accent-soft` as its fill
  and `--accent` as its border.
- While on, the strip `#poemStrip` stands under the toolbar: the label and
  the two-way choice `#segPoemAlign`, the desk's own `.seg` control, each
  choice a button with `aria-pressed` (Centred first, the default; then
  Left). In a right-to-left book the second choice is named Right, since a
  "left" poem ranges where its lines begin; what is stored is the same.
- Both write the section's Y map in one transaction and nothing else. They
  show what the section stores (`usePoem` observes it), so another tab or an
  undo is followed.
- Layout is stylesheet work on the page's class (`ms-poem`, with
  `ms-poem-center` or `ms-poem-left`), since a paragraph of the editor
  already keeps its new lines: one grid column of at most 45 characters
  centred on the page, type 21/19 of the prose size, a line height of 2.24
  (1.4 times the prose page's 1.6; with the larger type that is 47px from
  line to line against prose's 30.4px), one more line of space between
  stanzas, a thin rule down the column's start edge in `--line-2` at 80%. Left: the column
  is only as wide as the longest line (`fit-content`), so the block stands
  centred as a whole, and a line that turns over hangs 1.5em
  (`text-indent: 1.5em hanging each-line`, where the browser knows it).
- The starter lines of an empty poem are a decoration of the editor's view
  (`poemPlugin`: a class and a `data-ghost` attribute on the one empty
  paragraph; the words are drawn by `::after`), and the title field's
  "Name your poem" is a placeholder. Neither is in the document, so no
  count, preview or export can read them, and one character typed removes
  the lines. The editor's root carries the lines as `aria-placeholder`
  meanwhile.
- While a chapter is a poem the drop cap and small-caps switches are not
  shown (`EditorMeta`; what they store is untouched), and the Verse tool is
  off (`aria-disabled`, its tooltip saying why).

**The page.** `contentBlocksToHtml` hands every stretch of a poem chapter's
running text (everything outside a fence) to the verse block's own renderer,
`CONTAINER_KINDS.verse`, as one verse block marked as the poem's (`poemSeg`).
So stanzas, lines, scene breaks, note definitions and picture lines behave
exactly as they do in a `::: verse` block, the chapter's first paragraph is
never the drop-cap or lead-in paragraph, and no line is joined, justified,
indented or hyphenated. A fenced block inside a poem chapter is set as it
always was. `structureText(text, poem)` keeps the leading indent of a poem's
lines, as it does inside a verse fence. The markup of one stanza:

    <div class="verse poem poem-center"><p class="stanza"><span class="vl">Line one</span><br/><span class="vl">Line two</span></p></div>

(`poem-left` for a left poem). This is the existing verse markup, and it
differs from the work order's literal tags (`div.stanza`, `p.line`, "never
`<br>`"): a stanza is a `p`, a line is a block-level `span`, and the `<br/>`
between lines stays as the fallback for a reader that ignores the stylesheet
(the stylesheet hides it). That was the briefing session's call, so that
there is one verse renderer and not two.

The book stylesheet (`buildBookCss`): `.verse.poem` stands at the page's own
margin (the 1.5em a verse block is set in by has no prose to part it from
here). `poem-center` centres every line and takes the hung turn-over off.
`poem-left` is the verse block exactly: lines flush, a turn-over hung 1.5em,
ragged, a stanza kept whole where it fits (`break-inside: avoid`). In print,
in the Print Interior View and in the studio's preview a left poem's block
is only as wide as its longest line and stands centred on the page
(`printLayoutCss`, and the scoped rule in `buildBookCss`); the EPUB and the
standalone page keep it at the margin, because an e-reader cannot be relied
on to shrink a block to its lines. A right-to-left book mirrors through the
verse block's own rules: a "left" poem ranges right.

**The other surfaces.**

- Word and the submission manuscript: `docxContentParas(raw, section)`
  writes a poem's stanzas as Verse paragraphs with real line breaks, through
  the verse block's own `docx()`. A centred poem's are centred and set flush
  (`w:ind` left 0), so they are centred on the page and not on the Verse
  style's inset.
- Markdown: a poem's lines are written as the book stores them, never run
  together (`contentToMarkdown(raw, section)`). The file does not say that
  the chapter is a poem (Markdown has no way to), so a Markdown reader still
  shows a stanza's lines run on.
- The narration script: each line of a stanza is a line of the script's
  paragraph (`poemLinesMarked`).
- Word counts read the text and not the mode. Story Insights keeps poems out
  of its sentence measures (v1.1, below).

**Version 1.1 (2026-12-22).** A book with no poem in it is built byte for byte as before.

- *The Index of First Lines* is a generated back-matter page, section type
  `firstlines` (`firstLineEntries`): each poem in the book by its first line, in
  the alphabetical order of the book's language, linked to its page. A book with
  no poem to list has no such page. Print shows no page numbers in it (its
  Contents has them, BEUK:tocnumbers). A poem stands in the Contents by its title, an untitled one by
  its first line.
- *Insights* leave poems out of every measure made of sentences and give each
  poem's facts instead: stanzas, lines, the longest line, and the lines that turn
  over. Nothing scores rhyme or syllables.
- *Print* (BEUK:poemprint). `printPoemStart` (`docs/book-format.md`): unset, a
  poem starts as chapters do; `page`, on the next page, left or right; `follow`,
  below the poem before it. A poem that fits one page has no running head, and a
  longer one is headed by its title and "(continued)" in the book's language.
  Which poems those are is known only once pages exist, so the print file names
  them in the `beuk-heads` meta (`poems`, `runs`) and `deploy/renderer/heads.mjs`
  decides per page; the Print Interior View applies the same rules. Poems that
  follow one another keep the ordinary heads. **The renderer must be deployed
  with the app**: an older renderer ignores the two fields and prints the
  ordinary heads.
- *Share poem* (`#btnPoemShare`, `studio/src/editor/PoemShare.tsx`) offers a
  picture and a reading link. The picture (`poemCard.ts`) is a PNG 1080 pixels
  wide drawn on the device: `poemCardOf` in the page reads the poem (a redaction
  is its blocks, a note mark is left out), `planCard` sets it in the largest type
  at which no line turns over. Nothing is cut: a longer poem makes a taller card,
  and one past 15,000 pixels gets none and is told so. The preview is a `data:`
  URL because the site's policy refuses `blob:` pictures. The link is
  `POST /api/shares` with `sectionId` ("Beta-reader share links"). A circle's
  book offers Share poem only to those who may export it.

Tests: `studio/test/poem-index.test.ts`, `poem-insights.test.ts`,
`poem-print.test.ts`, `poem-share.test.tsx`; `tests/print-heads.test.ts`,
`tests/share-one-poem.test.ts`. The card's drawing is not covered by either
suite (jsdom draws nothing); it was looked at in Chromium.

**Known limits of this first version.**

- A stanza whose lines open with a list mark (`- `, `1. `), `>` or `#` is
  still a list, a quotation or a heading in the editor's own model, and is
  shown as one in the editor. The page sets it as lines of verse with the
  marks as typed. The narration script reads such a list or heading as it
  reads any other.
- A Beuk EPUB imported back brings a poem home as a verse block inside a
  prose chapter (the import reads the `verse` class), not as a chapter
  marked as a poem.
- No rhyme or syllable tools, no shaped (concrete) poetry, no per-poem
  typeface, no drop cap.

Tests: `tests/book-read.test.ts`, `tests/book-editor-model.test.ts`,
`tests/poem-mode.test.ts` (the server's EPUB), `studio/test/poem-mode-data.test.ts`,
`studio/test/poem-mode.test.tsx` (the editor), `studio/test/poem-mode-surfaces.test.ts`
(the preview, EPUB, standalone and print pages), `studio/test/poem-mode-files.test.ts`
(Word, the manuscript, Markdown, the narration script, the print file).
Self-check: `chapter.poem`.

## Containers: texts and letters

Two more `CONTAINER_KINDS`, for fiction:

```
::: texts Ana
Tuesday, 9:41 pm
Ana: are you up?
Ben: no -- asleep
:::

::: letter
Dear Tom,

The roof leaks again.
The cat is fine.

Yours ever,
Margaret

P.S. Bring string.
:::
```

- `texts <MeName>` — a text-message conversation, one `Name: message` per
  line. Lines from `<MeName>` (case does not matter) are *sent*: set to the
  right in a tinted bubble; everyone else's are *received*: set to the left
  in an outlined bubble. The two sides differ by alignment and by tint
  versus outline, never by colour alone, so they read apart in black ink;
  the print file sets the tint as a solid grey (`#e6e6e6`, no
  transparency). The sender's name stands small above the first message of
  a run of one sender's messages only: a blank line between two of Ben's
  messages is a pause (a little more space, class `tx-gap`), never a
  repeated "Ben"; a time line or a picture between them starts a new run
  (round 13 fix — before, every blank line repeated the name). A line that is not `Name: message`
  (a time, "Read 9:41") is a small centred note. A name starts with a
  letter and holds letters, spaces and `.'-` only (so "Tuesday, 9:41" is a
  note, not a speaker). An ASCII colon needs a space after it; the
  full-width colon of Japanese and Chinese (`アナ：起きてる？`) needs none.
  A note definition (`[^1]: …`) on a line of its own inside the
  conversation is collected as a note and its reference links to it.
  With no `<MeName>` the first speaker is the sender.
  Bubbles are inline blocks on left- or right-set lines (no flexbox), so
  older reading systems keep the two sides; with no stylesheet at all each
  message still reads as the name and then the text. In Word: one `Text
  Sent` (right-aligned, shaded) or `Text Received` (left, with a bar)
  paragraph per message, the run's first carrying the name in bold and a
  line break; notes as `Text Note`.
- `letter` — a written note or letter: the book's body face in italic
  (emphasis inside turns upright) in a hairline box, set ragged, every line
  break kept, paragraphs separated by blank lines. A first paragraph that
  is one short line ending `,` or `:` is the salutation; the last paragraph
  (before any `P.S.`) whose first line ends `,` in at most three short
  lines is the sign-off, set flush right. In Word: `Letter`-style
  paragraphs (italic, indented both sides) with real line breaks, the
  sign-off right-aligned.

In a right-to-left book (Arabic) both mirror: the letter is set flush
right and signs off at the left; sent bubbles stand at the left, received
at the right, with the bubble tails turned (plain `left`/`right`, which
older reading systems understand, not logical `start`/`end`).

The speaker names are words (they are on the page); the fences are not.
Toolbar: Texts (fences the selection as `::: texts <first speaker>`, or
`Me` when there is none) and Letter, in all 13 languages. Not read back
from a Word import: an imported conversation or letter arrives as ordinary
paragraphs. Self-checks: `chapter.texts`, `chapter.letter`.

## Containers: transcripts, logs, inserts and redaction (BEUK:documents)

Documents inside a story — an interview, a chat export, a card found in a
coat, a page with names blacked out. Three more `CONTAINER_KINDS` and one
inline mark:

```
::: transcript
DET. RUIZ: Where were you on the night of the ninth?
HALE: At home.
[The witness looks at his hands.]

RUIZ: Alone?
:::

::: log dark
09:14:02 <ana> it's "done" -- really...
  indented  two  spaces
:::

::: insert Found in the coat
Meet me at the pier.
Ten sharp.
:::

The agent met ||Harriet Vance|| at the dock.
```

- `transcript` — one turn per line as `SPEAKER: words`. The speaker is set
  in bold small capitals (`font-variant: all-small-caps`, `small-caps` for
  older readers), the words hung under it (`padding-left: 2em;
  text-indent: -2em`), ragged. A line wholly in `[square brackets]` is a
  stage direction, set in italic. A blank line starts a new exchange (a
  breath above it). A line that names no speaker runs on the turn before
  it with its line break kept, so `10:42 pm, she left.` is never a speaker
  (an ASCII colon needs a space after it; the full-width colon of Japanese
  and Chinese needs none). A speaker is up to 40 letters, figures, spaces
  and `. ' ( ) & -`, and may itself be redacted (`||WITNESS||: …`).
  Word: one `Transcript` paragraph per turn (hanging indent, the speaker's
  run bold small caps, a run-on line a real line break, a new exchange
  with space before it) and `Transcript Direction` (italic).
- `log` / `log dark` — a log file or chat export in a monospace face
  (`'Courier New', 'Liberation Mono', 'DejaVu Sans Mono', … monospace`),
  every line exactly as typed. The beautifier never sees its body
  (`holdRawContainers` sets it aside before the typographic pass and puts
  it back after): straight quotes, `--`, `...`, `1-2` and runs of spaces
  survive, and `*stars*` are characters, not emphasis. Leading spaces and
  runs of spaces are held as no-break spaces (the last space of a run
  stays breakable) and the stylesheet sets `white-space: pre-wrap`, so
  columns line up; nothing is hyphenated (`hyphens: none`, no ligatures);
  a long line wraps under a hanging indent and breaks anywhere rather than
  overflow. A plain log has a hairline down its start edge; `dark` is
  light type on a solid near-black panel (`#f2f2f2` on `#161616`, contrast
  about 16:1, the self-check requires >= 7:1), inside the text block,
  closed on each page it runs over (`box-decoration-break: clone`), printed
  solid (`print-color-adjust: exact`). Word: one `Log` / `Log Dark`
  paragraph per line, Courier New 9pt, hung; the dark one shaded `161616`
  with light type.
- `insert` / `insert <Title>` — a loose insert: a paper card (`#fcfaf3`
  with its own ink, a hairline and a soft shadow), its title small and
  letterspaced at its head, every line break kept, never split across a
  page — unless it cannot fit on one: a card of more than 20 rows (title,
  stanza gaps and wrapped lines counted, `insertIsLong`) gets `ins-long`
  and is set square and allowed to break, each piece closed on its own
  page (`box-decoration-break: clone`), since a turned box cut at a page
  edge leaves a slanted sliver and stepped edges. The preview, the Print Interior View and the print interior turn
  it `-1.5deg`; the EPUB does not (some reading systems mis-set a
  transformed block) — there it is a plain box, square. The rotation lives
  in the scoped (studio) book CSS and in `buildPrintCss`, never in the
  unscoped stylesheet the EPUB and the standalone HTML ship. Ruled lines
  are not drawn. Word: `Insert Title` and `Insert` paragraphs (a shaded,
  bordered box).
- `||words||` — a redaction: a solid bar in the ink, the width of the
  words. Each word is its own `inline-block` bar (`0.5em` a character,
  `1em` for a wide CJK character, plus the space after it) joined by
  `<wbr/>`, so the bar reads as one stroke yet a long redaction still
  wraps; the whole is one `<span class="redact" role="img"
  aria-label="redacted">`, empty of text. The hidden words are written
  nowhere: `inlineMd` swaps each redaction for its bar before any other
  inline pass can read it (links, emphasis, notes), so they are absent
  from the preview DOM, the print HTML (so the PDF text layer), every EPUB
  file and the beta-reader share page (`src/shares/render.ts`, a bar of
  full blocks there because the share page allows no `style`). Word sets a
  run of U+2588 full blocks, one per character (bold/italic kept); Word
  import turns a run of full blocks back into `||███||`. The narration
  script and read-aloud say the book language's word for "redacted"
  (`tool.redactSpoken`). Works inside transcripts (speaker or words), logs
  and insert titles. A picture's alt text (inline, plate, scene picture)
  is read aloud, so a redaction in it becomes the word for "redacted"
  (`altSaid`) before it reaches any `alt` attribute — preview, print,
  EPUB, narration and the share page; a scene picture's caption and a
  chapter title on the share page are barred. A redaction runs to the next `||` on the same line
  and must not start or end with a space (so a shell's `a || b` is left
  alone). The manuscript itself — the editor, the `.md` export, a backup —
  keeps the words: they are the writer's source.

Word counts: speaker labels and an insert's title are words (they are on
the page); fences and redactions are not. In a right-to-left book the
transcript and the log hang from the right (the log's rule moves to the
right edge) — but each log line carries its own `dir` (`logLineDir`:
`rtl` when its first strong letter is Hebrew or Arabic, else `ltr`), so
the bidi algorithm never reorders a Latin line (`$ rm -rf build/ && echo
'ok'` stays as typed in an Arabic book) and the insert is set from the right and turned the other
way (`+1.5deg`). Word import knows all six paragraph styles (no converter
notes) and fences them back into their containers (see "Round two
together" below). Toolbar:
Redact (fits the selection: spaces at its ends stay outside the marks, a
selection over lines or paragraphs is redacted line by line with list,
quote and heading marks kept, a bare cursor redacts its word, and an
empty `||||` is never planted), Transcript, Log, Insert — all 13
languages. Self-checks: `chapter.transcript`, `chapter.log`,
`chapter.insert`, `chapter.redaction` (proves none of twelve hidden words
reaches the chapter HTML, the preview DOM, the EPUB, the print file, Word
`document.xml`, the narration script or read-aloud).

## Containers: margin notes, sideways, upside down (BEUK:layout)

Three `CONTAINER_KINDS` that place their content on the page rather than
style it — for annotated copies, found documents and ergodic books:

```
The second paragraph, the one both readers wrote beside.

::: margin M.
Not the ninth — the tenth.
:::

::: margin J.
The ninth. M. is using the new-style calendar again.
:::

::: sideways
**Soundings, March, in fathoms**

Watch 1 · 14 · 16 · 15 · 18 · 22
:::

::: upside-down
If you are reading this, turn the book back the right way up.
:::
```

- `margin <Name>` — a reader's note written beside the paragraph just
  before it (the block immediately above the fence; several notes in a
  row all stand beside that paragraph, stacked in order).
  - **Print, the Print Interior View and a wide preview** (a page of the
    preview at least 420 px wide — Kindle, Kobo, Oasis, Forma; not a phone
    or the iPad's two-up pages): the note floats into a narrow column at
    the side of the page area, smaller, in a handwriting face (Patrick
    Hand, already in the studio and the renderer) set italic, the name
    above it. Chromium clips print content to the page area, so the column
    lives **inside** it: a section that carries any margin note sets its
    text in a narrower measure (`.mn-body`, the text 68.5% of the area, a
    4.5% gap, the notes 27%), and each note floats (`float: right`,
    `clear: right`, a negative outer margin) into the room that leaves.
    Nothing overlaps or clips; the chapter opening and the page-foot notes
    keep the full width. The body is a `display: flow-root` box, so notes
    running past the section's last paragraph push the chapter's Notes
    block below them. In print the note's markup stands **before** its
    paragraph, so it floats level with the paragraph's first line.
  - **Side:** the column is on the right of every page (left in a
    right-to-left book), not the outer edge of each page: an element in
    Chromium's paged flow cannot know whether it lands on a recto or a
    verso, so on versos the notes sit by the gutter. Documented limitation.
  - **Inks:** each name gets an ink in the order the names first appear in
    the book as it stands (decided by its margin names alone, so the edit
    history never changes them) — blue / solid rule, red / dashed rule, green / dotted rule,
    violet / double rule, then round again — and its name's underline
    takes the same style, so two readers' notes stay apart in a greyscale
    print. Every ink is at least 7:1 on white; on a dark preview screen
    (true black, night) each takes a light tint, at least 7:1 on black.
  - **EPUB and a narrow preview:** an indented, ruled `<aside class="mnote">`
    after the paragraph, the name above the note (no rotation, no float —
    reading systems differ too much).
  - **Page-foot notes:** a note is a float, so the renderer's footnote
    pass (and the view's) takes it as no line of the page: its foot rides
    with the line it stands beside (its paragraph's first line on that
    page), and the page's text stops short of the foot notes only where a
    note would reach them. When one would, the paragraph moves to the next
    page with its notes — the forced break carried by an empty block before
    the first note (`fn-flbrk`), since Chromium ignores a float's own break.
    Notes Chromium pushes on to a later page constrain that page instead
    (`deploy/renderer/footnotes.mjs`, `FLOAT_CLASS`, `decidePage`). A
    stack taller than a page runs on beside the next page's text. A
    paragraph after a scene break, heading, quote or container keeps its
    unindented opening with a note set before it (`p.mn-ni`).
  - **Word:** a `Margin Note` paragraph (small italic, set in 3", a rule
    on its left) after the paragraph, the name in bold in its ink and a
    line break, then the note.
- `sideways` — the content on a page of its own, turned 90° clockwise and
  centred in the page area, in print (a page break before and after), the
  Print Interior View (a column of its own) and a wide preview. Content
  longer than one turned page is never cut: its blocks are measured in the
  turned box and set on as many turned pages as they fill
  (`sidewaysPrintPages`; a wide preview splits the same way in its laid-out
  flow); a single paragraph taller than a page is set smaller to fit
  (`zoom`, down to half size), and one too long even then is marked
  `sw-clip` and named by Print Preflight. EPUB and a narrow preview: set upright in a hairline box.
  Word: `Sideways` paragraphs in a box (Word does not turn them).
- `upside-down` — the content turned 180° where it stands, kept whole on
  its page, in the preview, the Print Interior View and print. The EPUB
  sets it upright (a turned block breaks some reading systems). Word:
  `Upside Down` paragraphs (not turned).

Right-to-left books mirror the margin column to the left (the note's rule
on its right). In print, a turned block's own box runs left to right with
its content right to left: Chromium writes no position for the footnote
pass's empty foot marker in a right-to-left box (measured: the chapter's
notes fell back to its end).

The note's words are words; its name (in the fence) and the fences are
not. Read-aloud and narration skip the fences and read a margin note where
it stands, after its paragraph; turned text reads as it is. Word import
knows the three styles (no "unrecognised style" note) and fences them
back into their containers (see "Round two together" below).
Toolbar: Margin Note (a dialog asks whose note it is — the book's last
margin name offered — and takes its words, prefilled from the selection
when there is one, which stays where it is; the fenced note goes after the
paragraph the selection ends in), Sideways and Upside
Down (fence the selection), in all 13 languages. Self-checks:
`chapter.margin`, `chapter.sideways`, `chapter.upsidedown`.

## Containers: back matter — hanging and columns (round 13)

```
::: hanging
Achebe, Chinua. *Things Fall Apart*. London: Heinemann, 1958.
Baldwin, James. *Go Tell It on the Mountain*. New York: Knopf, 1953.

Carson, Rachel. *Silent Spring*. Boston: Houghton Mifflin, 1962.
:::

::: columns
1. The harbour master's log survives only in a copy made in 1911.

2. Letters between the two brothers were read in the family's keeping.
:::

::: columns hanging
Anchors, 12, 40
Boats, fishing, 3, 7–9
:::
```

- `hanging` — one entry per line (a bibliography, a chronology, an index):
  each entry flush, its turn-over lines hung 1.5em under it, no first-line
  indent, set ragged whatever the book's justification. A blank line
  between entries is a breath (`hg-gap`: a new letter of an index, a new
  year). Scene breaks, pictures and note definitions on a line of their own
  pass through. The hang uses logical padding, so a right-to-left book
  hangs at the right and sets the entries flush right. Word: one `Hanging`
  paragraph per entry (left 720, hanging 720 twips; a breath is
  `w:spacing before`).
- `columns` — compact back matter (endnotes, a chronology, an index) in two
  balanced columns (`column-fill: balance`) on the printed page and in the
  Print Interior View (`printTypeCss`, so the two always agree), and in the
  studio preview when the page is wide enough for two 13em columns (one
  when it is narrow). The EPUB stylesheet (`buildBookCss("")`) sets no
  multicol at all: reading systems get one column. Type is 0.9em, block
  paragraphs, ragged. `columns hanging` sets its lines as hanging entries
  inside the columns (an index). Word: the paragraphs (`Columns`, or
  `Columns Hanging` for an index) stand in a real two-column Word section,
  fenced by two continuous section breaks; the body's last section is made
  continuous too so no page break follows the columns.

The Word import reads Beuk's own `Hanging`, `Columns` and `Columns Hanging`
styles back into their fences (`::: hanging`, one entry per line;
`::: columns`; `::: columns hanging`) with no converter notes; the
breath between hanging entries does not come back. Fences are not words;
entries are. Narration reads the entries, never the fences. Toolbar:
Columns and Hanging indent, in all 13 languages. Self-checks:
`chapter.hanging`, `chapter.columns`, `import.docx.backmatter` (async).

## Containers: table (BEUK:table)

Design: `docs/TABLE_BLOCK_DESIGN.md`. Slice 1 (render) is built; import,
a real Word table, editor nodes and Store-ready limits are later slices.

```
::: table header
Table 3. Tonnage by port, 1921
| Port | Ships | Tonnage |
| Leith | 14 | 9,200 |
| Hull | 22 | 15,750 |
:::
```

- **Rows** (`tableRowCells`): a line that starts with `|` is a row. Cells
  split on each unescaped bar, the bar at the line's end is optional,
  cells are trimmed, `\|` is a bar in the words. A redaction (`||x||`) is
  read first, so its bars are never cell edges, and a line that opens
  with one is not a row. Short rows are padded with empty cells at render.
  A Markdown rule row (`| --- | --- |`) is not part of the syntax: by the
  beautifier's rules its dashes become em dashes and it would set as a
  row of dashes (read from the code, not run).
- **Other lines** (`tableParts`): lines before the first row are the
  caption (several run together as one line; a picture, a scene break or
  a note's definition there is set as a block ahead of the table). Every
  line after the first row that is not a row is set as an ordinary block
  after the table, in order. Every row line belongs to the one table. A
  fence with no row at all sets its lines as paragraphs.
- **Column widths in print** (`printTablesHtml`): the stylesheet lets a cell break any word, so a column's least width is one
  letter. The print interior reckons how Chromium will share the page among the columns and, only where a word would break,
  holds columns to their longest word (`min-width` in ems on the first row, header words then breakable), choosing the set
  that breaks the fewest words and never adding up to more than the text area. Widths are reckoned from the letters
  (`printTextEm`), not measured, so the print HTML does not depend on the machine's fonts. The EPUB is not touched: its page
  has no known width. Word's own column widths (`w:tblGrid`) are not kept.
- **Captions in print** (`printKeepHtml`): the paragraph right above a table (all bold or italic, or a numbered caption), or a
  numbered caption right above a formula, gets `class="keep-next"` and `break-after: avoid`. It is read from the text; Word's
  "keep with next" is not stored. `deploy/renderer/footnotes.mjs` has its own list of such classes.
- **Header**: only `::: table header` makes the first row the header row.
- **Markup**, on every surface (preview, print, EPUB):
  `div.tbl > table > caption / thead th[scope=col] / tbody td`. Three
  additions to the design's markup: `class="num"` on the cells of a
  column of figures; `tbl-w1` / `tbl-w2` / `tbl-w3` on the `div` for
  five, seven and nine columns and more (cell type 0.84 / 0.77 / 0.7em;
  four columns and fewer 0.92em; the caption always 0.92em); and
  `class="nb"` on a short cell (one to ten characters, `tableCellShort`)
  of a table of up to four columns, which is never broken. Without it one
  long remark squeezes a column of dates until every date breaks (seen in
  a printed page: "11 / March").
- **Figures** (`TABLE_NUM_RE`, `tableNumericCols`): a column is set to the
  line's end (right; left in a right-to-left book) when at least one body
  cell is a figure and every other body cell is a figure or says nothing
  (empty, a lone dash, only a redaction). A figure is digits in groups
  joined by `.` or `,`, or by a space or apostrophe before three digits;
  an optional sign; an optional currency sign before or after; an optional
  `%` or `‰`; optionally in (brackets). Emphasis marks and note references
  are not read for it. `12 kg`, `1921–22` and `06:12` are words. The
  header row is never read for it; with no `header`, the first row is a
  body row and its words keep its columns from being figures.
- **CSS** (`buildBookCss`): as wide as its words need, at least half the
  measure (a caption is as wide as its table, so a narrower one would
  squeeze it) and at most the whole, centred; collapsed borders, a rule above
  and below the table and under the header row, no upright rules, caption
  above in italic, cells from the line's start with logical padding, rows
  never split (`break-inside: avoid`), caption and `thead` kept with the
  next row (`break-after: avoid`). No sideways scroll (the design asked
  for one in the preview): a scrolling box cannot break between pages and
  no e-reader scrolls one. A cell breaks at spaces, then hyphenates as
  the book's prose does (it inherits the book's `hyphens`; Chromium does
  not hyphenate a capitalised word), and only then anywhere
  (`overflow-wrap: anywhere`); a figure never does (`td.num` is `nowrap`)
  and a header word is kept whole up to eight columns (`th` is
  `break-word`). Measured in the 2.0 preview, an eight-column table
  stays inside the narrowest measures (334px two-up tablet, 353px phone)
  with its header words whole and long body words hyphenated
  ("unremark-able"; a capitalised "Unremarkable" still breaks
  "Unremarkabl/e"). A table with more or longer unbreakable cells than
  the measure holds will run past it; nothing prevents that yet. In a
  right-to-left book a figure column's words are wrapped in
  `<span dir="auto">` (the cell's own direction from its first strong
  letter, else left to right), so "+4%" is not set "4%+". This is markup,
  not CSS: EPUB 3.3 (6.3.1.2) forbids `unicode-bidi` and `direction` in a
  style sheet (EPUBCheck CSS-001), and the `unicode-bidi: plaintext` that
  stood here until 2026-11-27 failed every right-to-left book's EPUB. The
  span, not the cell, carries `dir`: on the cell it would also turn the
  cell's logical padding round (measured in Chromium, the column gap moved
  to the other side). Every surface sets the same span (the HTML is one).
- **Words**: a bar is never a word or part of one (`countWordsRaw`: once
  redactions are out, every bar and the backslash escaping it is a space,
  the one rule for a fence's rows and for the plain `cell | cell` rows an
  import keeps); the caption and cells are. Narration and read aloud
  (`spokenContainerText`) say the caption as a paragraph, then each row as
  a paragraph of its cells joined with `; `, empty cells passed over.
- **Markdown**: the fence exports as written (`keepLines`).
- **Word**: for now the caption and each row are `Normal` paragraphs, a
  row's cells joined with ` | ` (empty cells dropped, as the import
  report's undo writes them), the header row in bold. A real `w:tbl` is
  slice 3, with the Word import that can read one back.
- **2.0 editor**: a table is a verbatim `rawBlock` (`container:table`)
  until slice 4.
- **Print**: the studio's print file, printed to PDF by a bare headless
  Chromium (2026-11-20, a 70-row table over five 6 x 9 pages), repeats the
  header row at the head of every continued page and splits no row. Not
  established: the same through the production renderer
  (`deploy/renderer`), which runs its own passes after Chromium, and a
  table taller than a page in a section with page-foot notes (design
  decision 1).

Self-check: `chapter.table`.

Notes at the foot of the page and columns: the print renderer
(`deploy/renderer/footnotes.mjs`) knows a `.columns` block. Its entries
are units like any paragraph; their lines are told apart by column (a line
set higher than the one before it in the same block starts the next
column), and a reference in the columns is placed on the line holding the
word it follows. Only a multicol block's last fragment is balanced, so a
cut inside the columns ends the block there and reopens it on the next
page (`fn-brk fn-mc`; a numbered list reopens at its next number, and the
elements between block and entry close and reopen with it); the page
keeps as many column lines as, balanced anew in two columns, fit above its
notes. A block that runs over several pages, with references before and
inside it, now settles in a few passes with every note at the foot of its
reference's page (it once fell back to the section end after 60 passes,
where the Print Interior View still showed the notes at the page feet).
Test: `tests/print-footnotes.test.ts` (a two-column toy paginator).

## Round two together (integration, studio cache v14)

- **Toolbar.** The ":::" container buttons (Columns, Hanging, Verse,
  Centre, Right, Texts, Letter, Transcript, Log, Insert, Margin Note,
  Sideways, Upside Down) stand in a fifth group of their own, Blocks,
  between Structure (quote, attribution, lists, scene break, em dash,
  footnote) and Assist. With all three branches' buttons in one Structure
  group it no longer fit one row at a 642px toolbar
  (`editor.toolbar.layout`). Margin Note's icon is a pen line, so it
  does not share Insert's note icon.
- **Word round trip.** The import walk fences Beuk's own round-two Word
  styles back into their containers, by style id through `basedOn`, the
  way the back-matter styles are: `Transcript` / `Transcript Direction`
  -> `::: transcript` (the bold speaker becomes `SPEAKER: ` again, a
  paragraph with space before it starts a new exchange after a blank
  line), `Log` / `Log Dark` -> `::: log` / `::: log dark` (each paragraph
  one line, its text exactly as typed, Word's full blocks put back as
  `||███||`), `Insert Title` + `Insert` -> `::: insert <Title>` (line
  breaks kept), `Margin Note` -> `::: margin <Name>` (the bold first line
  is the name; a new name opens a new note), `Sideways` / `Upside Down`
  -> `::: sideways` / `::: upside-down`. A redaction comes back as a bar,
  never its words. Not fenced back: a blank line inside a log (Word keeps
  no empty paragraph), two untitled inserts or two logs in a row (they
  merge into one), and round one's texts and letters (as before).
  Self-check: `import.docx.ergodic` (async).
- **Renderer.** The page-foot note pass handles both a margin note's
  float and a two-column block on one page: a forced break before a
  float still goes on an empty block before it, a cut inside the columns
  still ends and reopens the block, and a line's reach counts the notes
  it carries (`floatBottom`) inside and outside the columns.

## Title page centring and picture-book type (round 13)

- The title page's subtitle, author and publisher are centred like the
  title in every theme. The cause was Large Print: its ruleset set
  `p { text-align: left }` on every paragraph, which beat the title page's
  inherited centring (and a chapter's centred subtitle). Large Print now
  sets its ragged alignment on the root only (flush right for a
  right-to-left book) and paragraphs inherit. Self-check
  `titlepage.centred` measures every preset in the preview/EPUB and print
  stylesheets at standard, Large Print and picture-book type, the Print
  Interior View's own stylesheet, and right to left.
- Picture-book type: a print type size beside Large Print (Export → Print
  Interior, and the Print Interior View toolbar) that sets the print
  interior's words at 24pt (`PRINT_PICTURE_BOOK_PT`, inside the 22–28pt
  picture books use) with 1.4 leading, ragged and unhyphenated, the running
  head and folio at the big-type sizes. It and Large Print replace each
  other (`printBigType()` covers both); the Large Print colophon line is
  not added. `printPictureBook` rides the book file (a file without it
  clears it). The studio preview does not follow print type sizes (it
  never has), so it is unchanged. Self-check `print.picturebook`.
- The title page at big type (Large Print or picture-book) is sized by
  the page, not by the body: its type stays at 18pt (picture-book's 24pt
  comes down to it), the publisher's drop (34% of the page's width, which
  on an 11 × 8.5 landscape page ran the publisher onto a second page under
  a running head and folio) is capped at 7em, and the block is kept on one
  page. `print.picturebook` lays the 11 × 8.5 picture-book title page out
  in the Print Interior View and asserts every line sits on its first page.

## Captions and quote attribution

**Image captions.** An image marker may carry a caption as a quoted title:
`![alt text](img:<id> "Caption")` (also with `|full`). The caption is set
under the picture as a `<figcaption>` (small, italic, centred; inline
`*emphasis*` kept and turned roman) in the preview, the print interior and
the EPUB; the alt text stays the alt text. The beautifier curls the quotes,
so straight and curly quotes both close a caption; a caption holds no
double quote of its own (`cleanCaption` drops them) and may hold
parentheses. Caption words are counted (they are read); the marker and the
alt are not. In the Word export a `Caption`-style paragraph follows the
image's `[Image: …]` placeholder; the Markdown export keeps the title. The
Insert Image dialog has a Caption field and the section's image card edits
it. Word import: a paragraph in Word's `Caption` style (by id or name,
through `basedOn`; read from `word/document.xml` beside the alignments in
`irDocxParaAligns`) straight after an imported picture becomes that
picture's caption. A frontispiece's caption is set under its plate
(`<p class="plate-caption">` in the `plate-full` page) in the preview, zen,
print and EPUB, and counted. In print a captioned picture — in the text or
the frontispiece — is held to the page area's height less 5.5em, so a tall
picture and its caption (up to three lines) never part across a page:
Chromium splits a figure taller than a page despite `break-inside: avoid`.

**Quote attribution.** In a `>` blockquote of two or more lines, a last line
opening with an em dash — `> — Name`, or `> -- Name`, which the beautifier
makes an em dash — is the quote's attribution
(`quoteAttribution`): set as `<p class="attribution">` on its own line under
the quote, ranged right (left in a right-to-left book: the line's end) and
upright, the quote kept whole across a page break. A one-line dash-led quote
stays a quote. A hyphen never names a speaker (`> - item` is a list mark,
and the beautifier leaves a hyphen at a quote line's head alone), and when
any earlier line of the quote also opens with a dash the quote is dialogue
(French, Spanish, Russian and Polish open spoken lines with `—`) or a list,
so its last line is not an attribution. The dash is not a word. In
Word the attribution is its own right-aligned `QuoteAttribution` paragraph
(based on `Quote`) under the Quote. The toolbar's Attribution button quotes
the cursor's paragraph if needed and adds the `> — ` line, cursor on it.
The Word export writes no right-to-left paragraphs (no `w:bidi`) for any
book, so its `QuoteAttribution` stays `jc=right`, the end of those
left-to-right paragraphs. Self-checks: `chapter.captions`,
`chapter.attribution`, `chapter.platecaption`.

## Agora: `/agora`

`/agora` (`client/site/agora.html`, with `agora.css`, `agora.js` and the two
pictures in `client/site/agora/`) is the page for Agora, the circle: writing
one book together, live. Agora is announced there as coming soon; the page's
words are the announcement's, and what is planned after it is named as
planned. It is a static site page like `/features` and `/ramp`: a Caddy
rewrite, English-only (in the l10n ledger), in the sitemap, wearing the
site's look (in the looks ledger). No top bar or footer links it yet.

- **The headline gathers.** The `<h1>` is real text. `agora.js` reads where
  the browser set each word (a `Range` per word), draws those words into an
  off-screen canvas with the heading's own computed font, samples the ink
  into grains (at most 9,000; 3,600 under 700px wide) and animates them on a
  2D canvas laid over the hero: they lift off as four flocks, one per person
  the lede names, circle (drawn toward the pointer), then spring back to
  their places, and the canvas fades out to leave the real heading. Scatter
  and Gather replay it. The loop stops when the grains are home and while
  the hero is off screen. With `prefers-reduced-motion: reduce`, or without
  a 2D canvas, the script does not start and the heading simply stays.
- **Dawn and Dusk.** Dawn is the site's paper. Dusk sets `class="dusk"` on
  `<html>` and re-points `site.css`'s own tokens to the studio's Candlelight
  values, so the shared top bar, buttons, cards and footer follow. The
  choice is kept in `localStorage` (`beuk.agora.theme`) and applied by a
  small inline script before first paint. This is the one site page with a
  dark choice; the others stay light.
- **The scene** (sky, city, library, people) is inline SVG with no words in
  it, coloured by the page's tokens; the lamps, lit windows and stars show
  only at Dusk, the sun only at Dawn.
- `tests/site-pages.test.ts` holds the page to the site pages' rules and to
  its own (real heading, optional motion, no other host, picture sizes,
  Candlelight values, the Caddy route).

## Ramp: `/ramp`

`/ramp` (`client/site/ramp.html`) is a gallery of books set in Beuk and
printed by Beuk's own renderer. Each book is a real Beuk book file (a
`.beuk-backup.json`, openable with Open a backup; kept outside the repo in
`beuk-whole-project/10-ramp-gallery/books/` with `ramp-books.json`, the words
and picture plan they were built from). Each was typeset in the studio,
printed to PDF through `deploy/renderer` (the facing-pages pass included),
and its spreads rendered from that PDF to WebP under `client/site/ramp/<slug>/`,
untouched. A book opens on four spreads (four turns) in a full-screen
reader: arrow keys, click either half, swipe, or `/ramp#<slug>` to open one
directly. Today, first on the shelf: *Poems of joy* (poems, 8.25 × 8.25 in, the poems in 18 pt), an
author's own book. Destiny Hernandez wrote the poems and made the pictures
with Gemini. It arrived as Beuk's PDF/X print, password-locked; its words
were set from that print, unchanged, into a Beuk book file
(`ramp-poems-of-joy.beuk-backup.json`: her theme and colour, each chapter a
poem), and the book was printed by the renderer like the others. Each
chapter's picture is one wide picture painted for the open book (2912 ×
1440), cut by `tools/wide_spread_plates.py` at its centre line into two
square halves of 1440 × 1440 (about 175 ppi over the 8.25 in page; trimmed
only at the two outer edges, nothing enlarged): the left half is the
chapter's plate, the right half its Spread backdrop, fading before the
poem. It opens on its title page alone on the right; its shelf cover is
the first chapter's spread. Its pictures have rows in `pictures.tsv`. Then
*Rain on Calder Street*
(noir, 8 × 8 in), *Four Kitchens*
(cookbook, 8.5 × 8.5 in), *The Sunken Vault* (fantasy, 6 × 9 in), *Luna's
Beach Treasure Hunt* and *The Woolly School* (picture books, 11 × 8.5 in
landscape), *Salt Road* (memoir, 6 × 9 in), *The Book That Reads You*
(ergodic novel, 6 × 9 in) and *The Travel Guide* (photo travel book, 11 ×
8.5 in landscape). In those books the pictures are V's, made with AI image tools and
owner-licensed; each has a row in the gallery's `pictures.tsv`, which also
says where a picture was enlarged to print resolution. The words are written
for the gallery; in the stories every name is invented, and the travel
guide's places are real.

**Adding a picture book** (the Luna pattern: a picture facing each page of
words) is three scripts in `beuk-whole-project/10-ramp-gallery/tools/`:
`make_picture_book.py specs/<slug>.json` writes the book file from a spec
(words, alt text, theme, colour, trim, the source pictures);
`print_and_sheet.py <dir>` sends the studio's print interior (saved from
`buildPrintHtml()` in the browser) to Beuk's renderer through the app
container and makes a contact sheet of every page; `spreads.py <dir> <slug>
L-R …` renders the four chosen spreads to `client/site/ramp/<slug>/`
(`--out <dir>` for a worktree's `client/site/ramp`). A book whose pictures
cross the gutter (the Calder pattern) is made by `make_spread_book.py
specs/<slug>.json` instead, and `print_ramp.mjs <repo> <book> <dir>` saves
the print interior headlessly (the studio page's `applyBookDoc`,
`preparePrintPress`, `buildPrintHtml`) for `print_and_sheet.py`. Then
add the book's shelf button and its `BOOKS` entry to `ramp.html`, and its
slug to `tests/site-pages.test.ts`. `tests/site-pages.test.ts` checks every spread
file against the size the reader states.

## Readers: full screen (BEUK:fullscreen) and whole spreads on the Ramp (BEUK:rampload)

Every place a book is read has a full-screen control:

| Reader | Control | What fills the screen |
|---|---|---|
| Ramp book reader (`/ramp`) | **Full screen** in the reader's top bar | the lamp-lit room (a `<dialog>` cannot go full screen itself, so its `.room` does) |
| Beta-reader share page (`/read/<token>`) | **Full screen** at the top right of the header (shown only when the nonce'd page script runs) | the whole page; it still scrolls |
| Studio device preview (every e-reader and the Hardcover) | the maximize button beside Prev / Next (Hardcover: in its bar) | the preview stage; the e-reader keeps its own page geometry and is scaled up, so lines and page breaks are what the device shows |
| Studio Print Interior View | **Full screen** beside Close | the dialog, re-fitted |
| Studio print preview (Print Interior) | **Full screen** beside Close | the dialog; the paginated frame takes the height |
| Landing page turning book (both) | **Full screen** under the book | the book, larger |

All use the Fullscreen API with the `webkit`-prefixed one for Safari and iPad.
Where neither exists (iPhone Safari) or the browser refuses, the reader fills
the window instead and **the control says so**: the studio and the landing page
say "Fill the window" / "Exit full window"; the Ramp room and the share page
already fill the window, so there it offers "Just the pages" (Ramp: the title
and the note step aside) and "Just the text" (share page: header details,
comments and footer step aside). Nothing claims "Full screen" that is not.
**F** toggles it (never while typing in a field; in the studio, F means the
open reading dialog on top, else the preview when its pane is on screen; on
the landing page, the book that has focus). **Escape** leaves it first, without
closing the dialog or the book underneath; a dialog that closes ends its full
window. The button carries `aria-pressed` and its words change with the
state. The share page keeps its CSP: no new script, the code lives in the one
nonce'd script and the button is hidden until it runs. Studio strings
(`fs.enter`, `fs.exit`, `fs.fill`, `fs.fillExit`) are in all 13 languages;
the site pages are English like the rest of the site. Checks: self-checks
`fullscreen.controls`, `fullscreen.fill-window`, async
`fullscreen.dialog-close`; `tests/fullscreen-readers.test.ts` for the site and
share markup.

**Ramp spreads arrive whole.** The reader used to paint a spread the moment a
book opened and fire off every spread of the book at once. On a slow phone
connection the first page showed half drawn (the top of the picture, white
below, as the image streamed in) or, on a phone, the blank left side of a
title spread as "Page 1" (which pages are blank is measured from the pictures,
and those measurements came only after all four spreads had downloaded) —
until the book was closed and opened again, when everything was cached. Now
each spread is downloaded and decoded (`img.decode()`) before the reader shows
it or turns to it, the rest of the book follows one spread at a time in
reading order, a failed request is retried twice and then the reader says
"This page did not arrive" with **try again**, and while a spread is on its
way the book lies open on blank paper and the counter says "Opening the
book…" / "Loading the next page…" (`aria-busy` on the book). On a phone the
counter reads "Page 1" until every spread has been measured, then "Page 1 of 7".
The design is unchanged. `/ramp` and `/site/` are network-only in the studio's
service worker, so it plays no part.

## Beuk School: `/school`

Free courses on the studio (V, 2026-10-28: free, at beuk.studio/school,
English first, media hosted on the box, AI narration, progress for
signed-in writers only). Linked as **School** in every site page's nav
and footer.

- **Content** — `content/school/<lang>/<course>/course.md` and
  `NN-<lesson>.md` (format in `src/school/content.ts`). Only `en/` exists;
  other languages go beside it. Each step has the Read text, a `say:` line
  (the narration) and `do:` commands (what the recorder does in the
  studio). `checkSchoolContent` and `tests/school.test.ts` keep it honest.
- **Pages** — `src/routes/school.ts` + `src/school/render.ts`, in the
  site's own shell; styles and script `client/site/school.css|js`. Every
  page works without JavaScript.
- **Progress** — `school_progress` (migration 018), `GET/POST
  /api/school/progress` behind sign-in. A visitor who is not signed in has
  nothing stored anywhere (not even in the browser). Included in
  "Download all my data" (`school.json`), removed by "Delete my account",
  and in the backup tables.
- **Media** — produced off the box, served from it. `./school-media/<lang>/
  <course>/<lesson>/` holds `video.mp4`, `audio.mp3`, `step-N.jpg` and
  `manifest.json`. Caddy serves the files at `/school/media/` (range
  requests, so seeking works); the app only reads each manifest. A lesson
  without a manifest is Read-only; a manifest naming a missing file drops
  that view. Nothing about a recording is typed in by hand.

### Making the lesson media

```bash
docker build -t beuk-school-voice tools/school-media     # Kokoro-82M (Apache-2.0) via kokoro-onnx (MIT), CPU
(cd tools/school-media && npm ci)                         # playwright-core for the recorder
npx tsx tools/school-media/record.ts --dry                # walk every step on the live studio, screenshots only
npx tsx tools/school-media/record.ts maiden-voyage        # speak, record, mux → ./school-media
```

`STUDIO_URL` (default `http://localhost:8090/studio`) is the studio it
records against; `CHROME` points at a Chromium if the Playwright cache has
none; `VOICE` picks the Kokoro voice (default `af_heart`). A `do:` command
whose control the studio does not show **fails that lesson** and writes
nothing for it, so a lesson can never narrate a button that isn't there.
Each lesson starts in a fresh browser, so a lesson's first step has to
open what it shows (`click "Export"`, then the group: `click "Print"`).
Re-run after a studio change that moves a control. Then copy
`./school-media` to the same folder beside `docker-compose.yml` on the box
(e.g. `rsync -a school-media/ box:/opt/beuk/school-media/`); compose
mounts it read-only into Caddy and the app.

### Beuk Weekly: `/school/weekly`

The School's newspaper (V, 2026-10-28): black ink on white, after the
1920s broadsheets — Old Standard TT masthead and text, Oswald headlines,
Playfair Display decks, all self-hosted (`fonts-weekly.css`, linked by the
Weekly pages and the School home only; `tools/fonts/vendor-weekly-fonts.mjs`).
The School's pages carry two tabs, **Courses** and **Beuk Weekly**, and the
School home shows the latest issue as a band.

- **An issue** is a folder, `content/weekly/en/NNN/`: `issue.md` (volume,
  week, banner + bannerDeck, the lead story's slug, the two ears) and one
  Markdown file per story with its `place` — `lead`, `front`, `brief`,
  `fold`, `notice`, `short`, `takeaway` or `leader`. Pictures sit in the same folder and are served at
  `/school/weekly/<n>/img/<file>`. Format: `src/weekly/content.ts`.
- **A news issue** (2026-11-20) adds to the same folder format: stories
  with `place: short` print whole on the front page under the lead, links
  included, and have a page of their own; a paragraph beginning `:: ` is a
  "Why it matters" box; one `place: takeaway` story is the numbered box
  that closes the issue; `issue.md`'s body is the Sources foot (a `## `
  heading, then `- ` lines). `weatherPlace` / `weatherReading` /
  `weatherNote` / `weatherIcon` put the Beuk lockup in the left ear and
  "The Weather Elsewhere" in the right. A reading is a real observation,
  cited in the sources: `checkWeeklyContent` refuses a weather ear with no
  sources, and the icon (an `.svg` in the folder) is set into the page only
  after `inkSvg` finds nothing in it but plain shapes. An issue without a
  reading keeps its forecast and late news. Optional `tagline`, `price`
  and `note` set the line under the masthead, a dateline entry and the
  line under the dateline.
- **The leader** (No. 6, 2026-11-23) is the paper's own opinion: one
  `place: leader` story, printed whole after the short stories in the same
  grid (boxed, in italic; a sentence marked `*…*` stands upright) and with
  a page of its own. It is kept apart from the news: `checkWeeklyContent`
  refuses a leader whose `section` does not say "Opinion", one that links
  nothing it answers, one that carries a "Why it matters" box, and a
  second leader in the same issue.
- **The shelf** runs in date order: No. 1 (19 Oct 2026), No. 2 (26 Oct),
  No. 3 (the School issue, week of 2 Nov, first published as No. 1), No. 4
  (9 Nov), No. 5 (16 Nov), No. 6 (23 Nov). A renumbered issue says `formerly: <n>`; its
  stories' addresses under the old number redirect (301) to the new ones.
  The next issue is the next folder; `/school/weekly` and the School
  home's band follow the highest number without being told.
- **Pages:** `/school/weekly` (latest), `/school/weekly/<n>`,
  `/school/weekly/<n>/<story>`. Briefs, notices and takeaways have no page
  of their own. Every issue closes on the same imprint.
- **Printed edition:** the dateline links "This issue as a printed PDF"
  only when `<SCHOOL_MEDIA_DIR>/weekly/en/issue-NNN.pdf` is on the box.
  Producing that PDF with Beuk's own renderer is not built yet.
- **Notices** (freebies, prizes, packs) print only when they are real; a
  notice's `link` points at the thing itself.
- `checkWeeklyContent`, `tests/weekly.test.ts` and the Housekeeping case
  `weekly.content.parses-clean` keep it honest.

### Bowmarket: `/school/bowmarket`

The School's bookshop, the third School tab beside Courses and Beuk Weekly
(V, 2026-10-29): box sets and single books, sold as files through Stripe
Payment Links.

- **Content:** `content/bowmarket/en/<slug>.md`, one file per item, with
  its pictures beside it (served at `/school/bowmarket/img/<file>`). An
  item is a `book` or a `set`; a set lists its books in `contents`, and
  its page count is theirs added up. Format: `src/bowmarket/content.ts`.
- **On sale only with both a price and a link.** `price` (USD, e.g.
  `2.99`) and `buy` (a `https://buy.stripe.com/…` Payment Link, nothing
  else accepted) go together; until both are set the button reads
  "Coming soon", the shop says nothing can be bought yet, and no Stripe
  link is on the page. Delivering the files after payment is not built.
- **Books in 3D.** Every book stands on the page as a 3D book (CSS
  only): front, back with its deck, spine in the item's `spine`/`spineInk`
  colours, page edge, head and foot, shaped by its trim (`shape: wide` lies
  landscape) and thickened by its page count. A set stands as its books
  side by side. On an item's page the stage turns all the way round: drag
  it, or focus it and use the arrow keys (Home resets); it makes one slow
  turn on arrival unless reduced motion is on (`client/site/bowmarket.js`).
  Without the script the books still stand, angled.
- **The fronts are pages from inside the books**, never passed off as
  covers (the PDFs have no cover art): an illustration with the title set
  over it, or a landscape book's own first page. The pages say so.
- **The manuscripts** (`source`, the PDFs in `marketbooks/` outside the
  repo) are never served; only the pictures in the content folder are.
- **Stocked today:** the Crashlanders trilogy box set (*CRASH!*, *The Howl
  Chase*, *Into the Maw*, by Max Fable; 101 + 119 + 121 pages, 6 × 9 in)
  and *What You See?* (a 20-page picture quiz book, A4 landscape); and
  the Frost Line trilogy box set (*The Moscow Dead Drop*, *The House of
  Mirrors*, *Zero Hour*, by Gisèle Torres; 312 + 302 + 293 pages, 6 × 9 in),
  whose blurbs stop short of the endings the books' own cast lists give
  away. Every description is quoted or drawn from the books' own pages.
- `checkBowmarketContent`, `tests/bowmarket.test.ts` and the Housekeeping
  case `bowmarket.content.parses-clean` keep it honest.

### The Bodega: `/bodega`

Small surprises for writers at no set time (V, 2026-12-14), at
beuk.studio/bodega (V, 2026-12-15). Each one is a drop. The pages wear the
School's shell with The Bodega as its fourth tab; Caddy sends `/bodega`
and `/bodega/*` to the app. Slice 1 of four: prompt and giveaway pages,
written by hand or in the Blog desk.

- **Content:** `content/drops/en/<NNN>/drop.md`, one folder per drop,
  numbered from 001 without gaps, with its picture and its download beside
  it (served at `/bodega/<n>/files/<file>`, only the two files its
  front matter names). Format: `src/drops/content.ts`.
- **Kinds:** `prompt` (the button opens the studio) and `giveaway` (the
  button downloads `file`: PDF, EPUB, DOCX, TXT, MD, ZIP or a picture,
  never anything that runs). Activities and contests are refused until
  their slice.
- **At no set time.** A drop dated in the future is neither listed nor
  served until its UTC day, so drops can be written ahead. A giveaway with
  `closes` is pinned on top of the list while open; after its last day its
  page says it closed and its download answers 410.
- **The Bodega explains itself first** (V, 2026-12-16: "the user needs to
  know that before they can use it"). `/bodega` opens with three short
  paragraphs (`#what`): what a bodega is, what a drop is (a prompt or a
  giveaway, at no set time), and that drops are free and judge nobody.
  Each drop's page ends with a line saying it comes from the Bodega,
  linking to `/bodega`.
- **The Bodega's picture** (V, 2026-12-16: "use this image on the /bodega
  landing page"): V's watercolour of a corner shop sits between the heading
  and those paragraphs, at the article's 720px width (`.dr-shop`). It is
  `client/site/bodega-1440.webp` (about 340 KB) and `bodega-800.webp`
  (about 115 KB, for phones through `srcset`), made from V's 2496×1664
  JPEG of 4.3 MB at WebP quality 75. To replace it, make both sizes again
  under the same names; `tests/drops.test.ts` checks their size and shape.
- **A drop is an article** (V, 2026-12-16: "prepare a scenario, a story,
  it needs to be an article"), not a card with a link. Its page goes: the
  stamp line (Drop No., date, kind, open until), the title, the `what`
  line (one plain sentence saying what the drop is, up to 200
  characters; the list shows it too), the hook, the twist and reward
  line, the picture, then the article. The body opens with its lede, the
  paragraphs before the first heading (the scene). One to six sections
  under headings the writer chooses come before `## Your turn` and may
  follow it. Your turn hands the reader the drop: the prompt card or what
  the giveaway holds, then one to five numbered steps, the one Beuk
  button and the AI label if any. Each part holds paragraphs, `> ` quotes,
  `- ` lists and at most one `>> ` pull quote. A giveaway's small print,
  the line from the Bodega and the way around (previous, all, next) close
  the page.
- **The School home** shows no drop (V, 2026-12-16: "we do not want
  that"); drops live at `/bodega`, reached by The Bodega tab.
- **The Blog desk** writes drops too (`tools/blog/desk/drops.ts`): a new
  drop, Edit on a published one (a draft `_draft-NNN` with a `.desk-edit`
  mark, published as branch `bodega/NNN-edit` with each file added,
  changed or removed), and Unpublish (branch `bodega/NNN-unpublish`). Only
  the newest drop can be unpublished, because the numbers have no gaps,
  and never the only one, because `tests/drops.test.ts` and the
  Housekeeping case need at least one. Every path ends at an open pull
  request; merging and deploying are V's.
- **The drop's form** has the form on the left and the page on the right,
  redrawn as it is typed (V, 2026-12-16): `tools/blog/desk/droplive.ts`
  posts the form's text fields to `POST /drops/live/NNN`, which answers
  with the page and the checks from `liveDrop`, unsaved. A picture chosen
  and not saved shows from the browser; Save still writes the draft. The
  frame shows the site's desktop width scaled to fit, or a phone's, and
  is sandboxed: the page runs no script. Without the script it shows the
  draft as last saved.
- **Later slices:** the studio `?drop=` door and the activity toys;
  claims for limited giveaways, opt-in mail and the studio mark.
- `checkDropsContent`, `tests/drops.test.ts` (with its own drops under
  `tests/fixtures/drops/`) and the Housekeeping case
  `drops.content.parses-clean` keep it honest.

## Features and comparison pages: `/features`, `/compare`, `/compare/<name>`

- **`/features`** (`client/site/features.html`) shows the studio feature by feature in eleven real screenshots and one captioned illustration under `client/site/shots/` (WebP, 600–1280 px wide, all under 100 KB, each with alt text and its real size). They were retaken on 3 December 2026 in the 2.0 studio's production build (served locally by `studio/e2e/serve.mjs`, light theme), each from a fresh browser with the bundled sample, *The Lantern Coast*, under its new packaged cover: the writing desk with the device preview, the Typography Studio, the Print Interior View, the cover maker on the sample's own cover and the print wrap, the export dialog as it opens, Story Insights, Goals and a History snapshot. Each is the screen cropped, never resized or painted over. Every line describes the studio as it is today (checked against the 2.0 code the same day). The beta-reader section has two real screenshots, taken the same day against the real server on embedded Postgres (`serve.mjs` with `api: true`) on a throwaway local test account with the sample on its shelf: the reader page below the end of Chapter Three with two posted comments and a third being written, and the studio's Reader comments window. The comment bodies are stand-ins written for the picture. (The October 2026 set showed the retired 1.0 studio.) Beside them, under the section's text, sits the page's one illustration (`readers-illustration.webp`, a watercolour supplied by the owner), captioned as an illustration, not a screenshot. The road-so-far chart isn't pictured because the browser had logged the sample's length on only one day.
- **`/compare`** (`client/site/compare/index.html`) and **`/compare/atticus`, `/compare/vellum`, `/compare/reedsy-studio`, `/compare/dabble`, `/compare/scrivener`, `/compare/novelcrafter`**: one page per tool. Each page states the date its sources were checked (26 October 2026 for the first four, 27 October 2026 for Scrivener and Novelcrafter); the test reads that date from the page and requires every source to carry it.
  - Each has a side-by-side table, "Where <tool> is stronger", "Where Beuk is different" and "What Beuk doesn't do".
  - Every fact about the other tool carries a `[n]` mark that links into a visible **Sources** list. Each source is a page on that tool's own website, with the date it was checked (26 October 2026). Anything we could not confirm from a source is left out.
  - Beuk's price reads "21 days free, then $20 a month — everything included".
  - When a competitor's price or features change, edit that page's table row and its source line together.
- **Design.** The pages share `client/site/site.css`, a copy of the landing page's tokens, top bar, buttons and footer. The landing page keeps its own inline CSS, so this file cannot change how the front page looks.
  - The landing page links Features and Compare in its top bar and footer.
  - To keep the top bar on one line, "Ports of call" and "Manifest" now appear only in the footer and the tour bar.
- **Serving.**
  - Caddy serves each path exactly (`handle /features` → `/site/features.html`, and so on). `/features/`, `/compare/` and `/compare/<name>/` redirect (308) to the bare path, and any other `/compare/...` path falls through to the studio like every unknown path.
  - `/sitemap.xml` lists all six pages (`COMPARE_SLUGS` in `src/routes/site.ts`).
  - Both service workers leave `/features` and `/compare` to the network, like Help and `/site/*`.
- **Tests.** `tests/site-pages.test.ts` covers:
  - Pages and copy: each page exists, makes no false claims (the landing page's list, plus no price for Beuk, no "best", no exclamation marks), and has its canonical and Open Graph tags.
  - Images: every referenced file exists, and each screenshot's WebP size matches its `width`/`height`.
  - Sources: every comparison has a sources list on the vendor's own site with the checked date, and every source mark points into it.
  - Wiring: the sitemap, the Caddy routes, both service workers, and the landing page's links.
- **Counts are tied to the studio.** The pages' numbers (themes, cover layouts, store presets, trim sizes, book and studio languages) are checked by `tests/site-pages.test.ts` against the studio's own tables (PRESETS, COVER_LAYOUTS, PLATFORM_PRESETS, TRIM_SIZES, LANG_PACKS, UI_LANG_ORDER); change a table and the test names every sentence that needs the new count. Account-only parts (beta-reader links, the server's PDF/X-1a conversion and EPUBCheck, and the Store-ready? checks that read the PDF/X file) are marked "with an account" on every page.

## Production ops: status page, backup alerts and retention, error reports, usage counts

**Public status: `/status` and `/api/status/public`.** A server-rendered page in Help's Paper style, readable without JavaScript, and the same reading as JSON for outside monitors. It covers:

- **Studio:** the studio's file is present in this deploy.
- **Shelf:** the database answers `select 1`.
- **Help:** the content loads and its own check finds no problems.
- **Server checks:** EPUBCheck and PDF/X tools *installed* or not. Never "working": whether a tool runs is known when a job runs it.
- **Email:** configured (SMTP_URL + MAIL_FROM) or not. Nothing is sent to test it.
- **Backups:** age of the newest complete local backup, whether the schedule's check is green, and whether a fresh off-site copy exists.

Each part carries its reading time. States are Working, Not set up, Needs attention and Down; a part that is switched off is "Not set up", never a failure, and never "working". Nothing internal is shown: no error text, hostnames, paths, setting values or build stamp. One reading is cached for 30 s (`Cache-Control: public, max-age=30` on the JSON). Both answer 503 when the database does not. Caddy proxies `/status*` to the app, the service workers leave `/status` to the network, and it is in the sitemap. The page says plainly that it comes from the server itself, so it cannot load when the server is down. Point an outside monitor at it: see `docs/uptime-monitoring.md`.

**Backup alerts.** After each 15-minute scheduler tick the server reads the three backup self-checks: `backup.schedule.running`, `backup.offsite.fresh` and `backup.offsite.drill`.

- When any turns red, an incident opens and one alert goes out.
- While it stays open nothing more is sent, even if the list of red checks changes.
- When every check is green or not configured again, one "working again" message goes out.
- `not-configured` is never an incident.
- The state is kept in `ops_alerts` (and in memory), so a restart or a database outage does not repeat alerts.

Channels:

- `ALERT_EMAIL` is used only when email is set up. Otherwise Housekeeping says "email isn't set up on this server" and nothing is claimed as sent.
- `ALERT_WEBHOOK_URL` gets a JSON POST, chosen by `ALERT_WEBHOOK_FORMAT`:
  - `json` (default): the full alert object, with `text` and `content` lines.
  - `slack`: `{"text"}`, the field Slack's incoming webhooks require.
  - `discord`: `{"content"}`, at most 2000 characters, Discord's Execute Webhook field.
- The webhook URL is a credential. It is never shown, it is scrubbed from every output, and it is excluded from backups by name.
- `POST /api/housekeeping/alerts/test` sends one test message on every configured channel.
- "Once per incident" means once **delivered**. If no channel accepts the opening alert (the webhook is down, SMTP refuses it, or no channel was set when the incident opened), later checks try again, at least 10 minutes apart and at most 4 attempts that reached a channel; a channel added during an incident still gets it. Housekeeping shows `incident.delivered`, `incident.openAttempts` and what each channel answered.

**Local backup retention.** Set with `BACKUP_KEEP_COUNT` (keep the n newest) and/or `BACKUP_KEEP_DAYS` (keep everything younger than d days). Both empty, the default, keeps every local backup, as before. With both set, a backup is kept if either rule keeps it. Never deleted:

- the newest complete backup;
- any directory without a readable manifest (unfinished or not a backup);
- the status dot-files.

Pruning runs after each tick under the one Housekeeping lock. If a backup, restore or rehearsal holds the lock, pruning is skipped until the next tick. `POST /api/housekeeping/backups/prune` runs it now; it answers 409 while retention is unset. `GET /api/housekeeping/ops` shows the policy, the last retention run, the alert channels and the incident with its last alert.

**Studio error reports.** The studio's `error` / `unhandledrejection` handlers POST a minimal report to `/api/client-errors`, sent without cookies:

- the message (at most 300 characters) and stack (at most 15 lines), scrubbed of URL queries and fragments, `/read/` tokens, email addresses, UUIDs, token-like strings, long quoted text and book/picture file names;
- the shell build;
- the UI language;
- the device class: phone, tablet or desktop.

It sends no user id. At most 5 reports go out per page load, each distinct error once. **Reports are opt-in**: nothing is sent until the writer turns on "Send error reports when something breaks" under "Beuk on this device" in Project Settings (all 13 locales; localStorage `beuk.errors.v1 = "on"`). They stay off by default until the privacy page, which says nothing is sent while signed out, is revised. The filter works on patterns: it removes web addresses, emails, ids, long codes, long quoted text and file names (quoted ones whole, unquoted ones with up to five capitalised words before them), but an error that quotes a few of the writer's words can still carry them, and the studio note says so.

The server scrubs again and caps the body at 4 KB. It rate-limits per IP (10, then one a minute, in memory) and allows at most 1000 new groups a day. Reports are stored aggregated, one row per day per error, language and device, with a count, and deleted after `CLIENT_ERRORS_KEEP_DAYS` (default 30). `GET /api/housekeeping/client-errors` groups them by message.

**Usage counts.** One number per day per counter in `usage_daily`. No cookies, IPs, user ids or per-user event log. The counters are sign-ups, sign-ins, first shelf saves, exports archived, EPUBCheck runs and share links created, each counted on a successful response. "Came back after 7 days" is computed from `streak_days`. `GET /api/housekeeping/usage` shows the last 30 days. Exactly what is and isn't counted: `docs/privacy-inventory.md` §11.

New tables (migration 015) are excluded from backups, with reasons: `client_errors`, `usage_daily` and `ops_alerts`.

## Hindi and Arabic book faces (Devanagari, Arabic)

- **Faces.** Arabic: **Amiri** (a Naskh book face; real bold and italic), for body and headings. Devanagari: **Noto Serif Devanagari** (real weights 400–700, one variable WOFF2 on the web). Both SIL OFL 1.1, no Reserved Font Name; `OFL.txt` from google/fonts at the pinned commit beside the files; provenance and sha256 in `client/assets/fonts/MANIFEST.tsv` and `deploy/renderer/fonts.lock`; vendored with `tools/fonts/vendor-script-fonts.mjs`.
- **Nothing to choose.** The studio's serif and sans stacks now read *Latin face → Noto Serif Devanagari → Amiri → fallbacks*. Latin text keeps the face the writer chose; Devanagari and Arabic letters fall to the script face, whether the whole book or one passage. The web files (`fonts-scripts.css`, studio only) load only when that script is on screen (unicode-range).
- **Print.** The renderer installs the same faces (rebuild the renderer image to pick them up).
- **EPUB.** A book whose language is hi/mr/ne/sa or ar/fa/ur, or whose text holds at least 20 letters of the script, embeds the regular and bold TrueType (font/ttf, with the family's OFL text in the CSS), bound with the same unicode-range as the preview so Latin text never switches face. Cost: about +454 KB (Hindi) or +737 KB (Arabic) per EPUB before compression; there is no subsetter yet, which matters for KDP's per-MB delivery fee at the 70% royalty.
- **Right to left.** Arabic, Persian, Hebrew and Urdu books now carry `dir="rtl"` in their EPUB pages and nav, the print HTML, the standalone HTML and the Print Interior View; flush-left headers and contents indents follow the book's side.
- **Limits.** Kindle may substitute its own fonts unless the reader turns on Publisher Font (not tested on a store reader). Devanagari has no italic: italic Hindi is slanted by the browser. A sans book's Hindi or Arabic text is set in these serif faces. Hebrew has no face yet. Self-checks: `fonts.script.preview-faces`, `epub.fonts.script-embedded`.

## Trial and one price

V's decision (2026-10-26): re-decided 2026-10-30: an account from day one, a free trial that starts at sign-up (TRIAL_DAYS, default **21**), then **one price for complete access**. After the trial without a plan the store-ready files and the account features lock, and **the writer's own words stay downloadable** (the backup file, Word, Markdown and Download all my data). Nothing on this page applies until billing is switched on (STRIPE_SECRET_KEY + STRIPE_WEBHOOK_SECRET + STRIPE_PRICE_ID, and a valid ENTITLEMENTS_FILE when one is set). Until then everything is open, no page mentions a trial or a price, and checkout and the portal answer **501** with a plain reason.

- **The trial clock** (migration 016): `users.trial_ends_at` is stamped at sign-up (now + TRIAL_DAYS). Changing TRIAL_DAYS later never moves a trial that has already started. Accounts made before 016 got `created_at + 7 days`; migration 021 (21-day trial) re-dated them to `created_at + 21 days` (it only lengthens) and cleared `trial_reminder_sent_at` on the rows it moved, so they get a reminder for the new end. **At switch-on** (V, 2026-12-24; `src/switch-on-trial.ts`, migration 038): the first time the server runs with billing on, every account that already exists gets a full TRIAL_DAYS from that moment, before any request is served. It never shortens a trial, and it clears `trial_reminder_sent_at` on the rows it moves so they get the reminder. It happens once per key mode (`billing_switch_on`; the boot log says how many accounts), so test keys do not use up the live grant. No SQL to run by hand.
- **Access** (`src/access.ts`, the only place it is decided): `open` (billing off), `trial`, `subscribed` (Stripe active or trialing), `grace` (past_due within BILLING_GRACE_DAYS: everything stays open, with a calm notice), `paused` (trial over and no granting subscription).
- **What pauses** (ACCESS_RULES, answered with 402 `{error, paused:true, feature, exportOpen:false, ownWordsOpen:true}`; `error` is plain words naming what stays open): adding new books to the shelf (`POST /api/manuscripts`), new beta-reader links and refreshing a link's copy (`POST /api/shares`, `/api/shares/:id/republish`), server EPUBCheck (`POST /api/jobs/epubcheck`, `jobs.run`), the server-made print-ready PDF (`POST /api/jobs/pdfx`, `export.print`), and saving to the export archive (`POST /api/exports`). Two more features are declared in `PAUSABLE_FEATURES` and have no route yet (they arrive when the server builds these files): `export.epub` (store-ready EPUB) and `export.wrap` (cover wrap).
- **What never pauses** (NEVER_PAUSED, each one tested): writing, typesetting and preview, and the own-words exports in the studio (the backup file, Word and Markdown; they never ask the server); opening, listing, **saving** and deleting books already on the shelf (on some browsers the device copy can be cleared, so the shelf copy keeps following the writing); archive downloads; job results; managing and closing reading links; readers reading and commenting on existing links; Download all my data; Delete my account.
- **Checkout** (`POST /api/billing/checkout`, the one price in STRIPE_PRICE_ID): inside the trial it passes `subscription_data[trial_end]` = Beuk's trial end, so the first charge waits for the end of the trial the writer already has. There is no second trial on top. Stripe requires that date at least 48 hours away, so with under 49 hours left the plan starts now. `BILLING_AUTOMATIC_TAX=true` adds `automatic_tax[enabled]=true`, and for a customer Stripe already has, `customer_update[address]=auto`. Success and cancel return to `/account?billing=success|cancelled`; the page waits for verified webhooks and never assumes the payment went through.
- **Manage billing** (`POST /api/billing/portal`): a Stripe Customer Portal session for the customer this server linked from a verified webhook (never an id from the client), returning to `/account`. Answers 409 when there is no billing account yet.
- **Deleting an account** cancels its live subscriptions at Stripe immediately (`DELETE /v1/subscriptions/:id`). With `BILLING_CANCEL_PRORATE=true` Stripe credits the unused time to the customer balance (not a refund); the default is Stripe's own (no credit). Without a Stripe key, or if Stripe refuses, the subscription is left unattributed for the operator, as before.
- **Price copy**: `BILLING_PRICE_LABEL` (for example the amount and interval with its currency) is the only place a price comes from. Unset, no page, email or studio line shows or implies one.
- **Where writers see it**: the account page's Plan section (trial end and days left, what pauses and what never does, the past_due notice, the paused notice, Choose a plan, Manage billing). In the studio, a compact plan line in the shelf dialog, in 13 languages; a paused action shows one calm toast per session.
- **Trial-ending email**: one per account, TRIAL_REMINDER_DAYS (default 3; 0 = off) before the end, sent from an hourly timer only when email (SMTP_URL + MAIL_FROM) and billing are both on and the account has no plan. It is recorded as sent only when the mail server accepts it.
- **Settings**: TRIAL_DAYS, BILLING_PRICE_LABEL, BILLING_AUTOMATIC_TAX, BILLING_CANCEL_PRORATE, TRIAL_REMINDER_DAYS (plus the existing STRIPE_* and BILLING_GRACE_DAYS).

**In the Stripe Dashboard (V):** save the Customer portal configuration in test and live (Settings > Billing > Customer portal). Before turning on BILLING_AUTOMATIC_TAX, add tax registrations (Tax > Registrations). Turn on Successful payments and Refunds receipts (Settings > Business > Customer emails). Turn on Smart Retries and choose what happens when they run out (Billing > Revenue recovery > Retries). Fill in business details for receipts. Never put test keys on the production server: that switches billing on for real writers who can't really pay.

The trial-ending email tick looks at every account whose trial ends inside the reminder window, page by page; accounts that already have a plan are skipped. Download all my data includes `plan.trialEndsAt` and `plan.trialReminderSentAt` (null = not sent), whether or not billing is on.

## Lifecycle email: layout, welcome, support address

**One layout** (`src/email/layout.ts`). Every email to a writer has a plain-text part and a simple HTML part. The HTML is one column with inline styles: no images, no remote fonts, no tracking pixel. A footer says why the email was sent, who sent it (`MAIL_FROM`) and links to `/account`. There is no unsubscribe link, because each email is caused by something the writer did. HTML is built with the `html` tag, which escapes every value it is given. The reset, confirmation and change-of-address emails and the Housekeeping test email all use it.

**Welcome at sign-up** (`src/email/welcome.ts`). When email is configured, creating an account sends one email: the welcome, with the confirmation link inside, not two messages in the same second. It says what an account adds (shelf, archive, beta-reader links, the server's EPUBCheck and PDF/X), and the trial in plain words: TRIAL_DAYS days (21 by default), then one price (`BILLING_PRICE_LABEL` exactly as set), and that the writer's own words stay downloadable after it. It links Help and /account. "Send the link again" sends the plain confirmation, never a second welcome. Without email nothing is sent: the would-be confirmation is logged (`MAIL_LOG_LINKS`) and the register response says `emailDelivery: "not-configured"`.

**Support address.** While `SUPPORT_EMAIL` is set it appears in Help, in the account page's footer and Help card, on the status page, in the studio (the top bar's Support button and a line in Project Settings) and in /compare's "tell us". While it is unset none of these name an address, a person or a reply time, and the studio hides its Support button.

**Setting it up:** see `docs/email-setup.md`. It covers providers, `SMTP_URL` / `MAIL_FROM`, DNS records for beuk.studio, testing, and a table of every email Beuk sends. Payment receipts are Stripe's; Beuk sends none.

The welcome reads the plan the way /account does (`accountPlan` in `src/account/plan.ts`): it mentions the trial only while billing is switched on and the account has one. When `SUPPORT_EMAIL` is set, every email carries it as Reply-To; while it is unset, replies go to `MAIL_FROM` (see `docs/email-setup.md`, "A mailbox for replies and support").

## Studio: the first-run quick tour (client-only)

A writer opening the studio on a new device sees four short steps, each beside the real control:

1. **Bring your book in.** Import Document, or start typing on the empty page, or open the sample story.
2. **Write here, see the book there.** The page and the device preview.
3. **Give it a look.** Typography Studio, or the Style tab on a phone.
4. **Export when the book is ready.** The store presets and the print edition. It ends with three ways to begin: Import a manuscript, Open the sample story, Start writing.

**When it shows.** Only once this device's book has been restored, and only when all of these hold:
- localStorage `beuk.tour.v1` is unset;
- `beuk.desk` is not `"1"`;
- the desk is empty (the sample counts as a book).

Where the browser keeps no storage it is not shown at all, because nothing could stop it coming back.

**How it ends.**
- At the writer's first action: words typed, an import landing, the sample opened, or one of the last step's buttons. It is then stored as `"done"`.
- Skip (the x) or Esc stores `"skipped"`. Esc that is closing an open menu leaves the tour alone.
- Either way it is never shown again by itself.

**It never blocks writing.** The card is not modal and has no backdrop. It sits under every dialog (z-index 59; `.modal-back` starts at 60) and hides while a dialog is open, while Zen is on, or while the desk is being restored.

**Showing it again.** "Show the quick tour", under the sample story's note, or `/studio#tour`.

**Accessibility and layout.** Focus goes to the step heading on open (not when the writer is already typing), with a polite live region for step changes. Placement is right-to-left aware; under 640 px the card docks to the top or bottom edge. Reduced motion turns off the fade and the ring movement.

**Self-checks.** A Self-checks run hides an open tour and restores it afterwards. The checks are `tour.fresh-device-only`, `tour.never-over-dialog-or-zen`, `tour.targets-visible`, `tour.skip-ends-for-good` and `tour.no-overflow-rtl-phone`. Run them at 390 px wide for the phone-width check. The static checks are `tests/tour.test.ts`.

Also reachable from the Help guide "Import a manuscript". Reopened on an empty desk it ends at the first import, the sample opening or the first words; reopened over a book, at the first real edit, or when finished or skipped.

## Studio: one tooltip for the whole studio (client-only, BEUK:tips)

Every help text in the studio now shows in one small, styled tip instead of the browser's own grey box. The code is one section in `client/index.html` (grep `BEUK:tips`: CSS beside the modal styles, the module right after the i18n block). No vendored library: about 300 lines of plain JS do it, and nothing new crosses the CSP.

**How a control gets a tip.**
- `data-tip="tips.export"` — an i18n key, resolved in the UI language at the moment it shows. Optional `data-tip-place="top|bottom|start|end"` (`start`/`end` follow the page direction). Default is top, flipping to whichever side fits.
- Any `title` — in the markup, through `setAttribute("title", …)`, `data-i18n-title`, or `el.title = …` — is absorbed (at once for `el.title = …`, the moment a pointer or focus reaches it, and by a light sweep every 1.5 s; no MutationObserver, so heavy re-rendering holds no extra memory): it moves into `data-tip-text` and `el.title` still reads it back, so existing code keeps working and the browser never shows its own tooltip. A control whose only name was its title keeps it as `aria-label`.
- An icon-only button with an accessible name and no tip of its own shows its name.
- Controls drawn by their own renderers get a tip from `TIP_MAP` in the module (the Comments tool, the preview device buttons — those read the screen size, resolution and ppi from `DEVICE_FACTS`).
- `title` stays where the browser itself uses it: `iframe`, `abbr`, `dfn`, `option`, inputs with a `pattern`, and the book pages (`.fc-page`, `.piv-book`, or any `[data-keep-titles]`).

**Behaviour.** Hover shows the tip after 450 ms (moving to the next control shows it straight away); keyboard focus shows it at once; on a touch screen a long press (500 ms) shows it and the release does not press the button; a short tap presses as usual. Escape hides it; with a focused or long-pressed control Escape is spent on the tip first (WCAG 1.4.13), the next Escape closes the dialog. One tip at a time, including Story Insights' own chart tip. The tip sits beside its control, never over it, clamps to the screen, mirrors in Arabic, has no motion under reduced motion, follows Paper and Candlelight, and stacks above dialogs (z-index 1000). While shown, the control's `aria-describedby` points at the `role="tooltip"` element (`#beukTip`) unless the tip only repeats the control's name; the accessible name is never changed.

**Strings.** 15 `tips.*` keys in all 13 UI languages (top bar, sidebar tools, Read Aloud, Zen, the preview devices).

**Public site.** The six port dots on the landing page's tour bar have a CSS-only tip showing their existing `aria-label` on hover and keyboard focus.

**Self-checks.** `ui.tooltips` (every icon-only button has a name and a tip; no help-style `title` left; focus shows a wired tip beside the control; top-edge flip; `start` mirrors in RTL; Escape hides; one at a time; `el.title` absorbed) and the async `ui.tooltips.touch` (long press shows without pressing; a tap presses without a tip).

## Display faces and book colour (Typography Studio)

- **Display faces for headings.** Three new heading faces sit in their own group in the Heading Font picker, "Display faces · headings only": **Pinyon Script** (a formal copperplate script), **Patrick Hand** (a clear handwriting face for children's books) and **Abril Fatface** (a heavy poster serif). They set chapter titles, drop caps, part and title pages, never running text. No body picker lists them, and a book that names one as its body face is set in the default body face. Each has one weight, so headings in them are set at 400 and nothing fakes a bold. With Pinyon Script, the small spaced capitals (chapter number, kickers, the title page's author, running heads) use the body face.
- **Same files everywhere.** The faces are self-hosted for the preview (`assets/fonts/fonts-display.css`), installed in the print renderer (`deploy/renderer/fonts.lock`, the same sha256), and embedded in an EPUB whose headings wear one, with its OFL.txt in the stylesheet. Reading systems don't have these faces, so without the file a reader would use its own. All three are SIL OFL 1.1; Abril Fatface carries the Reserved Font Names "Abril" and "Abril Fatface", and Beuk ships its files unmodified. Vendored with `node tools/fonts/vendor-display-fonts.mjs .`.
- **Book colour.** A new Colour section sets one accent colour for the whole book: chapter titles and numbers, rules and ornaments, drop caps, part pages and the title page. It also sets an optional page tint. Pick from ten named accents and four tints, or choose your own. The colour belongs to the book, not the theme: it stays when you try another theme, is saved with the book, and rides in History snapshots. With no colour set, the book's CSS is exactly what it was.
- **Contrast, said plainly.** An accent needs 3:1 contrast on the page (WCAG AA for large text), and a tint needs 4.5:1 for black text. A colour that falls short is refused with its measured ratio, and nothing changes.
- **Where colour shows.** The tint colours the page in the preview and the EPUB. Print ignores it: the book prints on the paper chosen at the store. Print keeps the accent, and its flattened tints (the lighter chapter number, ornament parts) blend the accent instead of black. On paper, the accent comes out in colour only in a colour-ink edition; KDP prints colour content in colour only when a colour ink option is chosen. Kindle and other e-ink readers show it as grey, and many reading apps replace the page tint with their own page colour, including in night mode.
- **Black-ink editions.** The accent prints as coloured ink. For a black-ink edition, tick "Print the accent in black ink": screens and the EPUB keep the colour, and the print interior sets the accented elements in pure black; otherwise the Store-ready report warns under "Text in black ink only" for a store that asks for black text. On the studio's dark screens (the phone preview, zen under Candlelight) the studio shows a lighter shade of the accent so it stays readable; the book keeps the colour chosen. The cover maker uses the text faces, not the display faces.

## The static client mount point

`client/` is bind-mounted into Caddy at `/srv/client`; `/api/*` is
proxied to the app. It holds the studio (`index.html`, served at
`/studio`), the landing page under `client/site/`, plus the M4 warmth pages under
`client/thanks/`, `client/support/` and `client/reset/` and the Help
stylesheet/scripts under `client/help/` — those paths are proxied to the
app instead (see the Caddyfile), which fills their config slots (the Help
pages themselves render from `content/help/`). The
existing Beuk web client drops its built files in here in a later
milestone — no server changes needed.

## Studio: the Word import report

After every import (`.docx`, `.md`, `.txt`) the studio opens a
**"Here's what we changed"** report, grouped and counted, with
before/after snippets. It records chapter splits (and the heading or
line each came from), front matter carved out by shape (copyright,
epigraph, dedication, title-page lines), scene breaks (including spaced
markers such as `* * *`, now read as breaks), smartened quotes/dashes/
ellipses per section, footnotes (Word notes are linked as Beuk `[^n]`
notes in the section that cites them; unmatched ones are reported as
orphaned), JPG/PNG images (imported into the image library, with their
alt-text status — including pictures inside headings, list items and
quotes; every picture in the file is counted, and any the import cannot
hold, such as one inside a footnote, is listed as left out), the language detected and any book details taken from
the manuscript. What the import **drops** is listed first and
prominently: tables, unsupported image formats, Word comments, tracked
changes (imported as if accepted), text boxes (text kept inline), page
headers/footers, list formatting, addresses of links that are not web or
mail links, underline, strike-through, sub/superscript, bold or italic on
chapter-title lines, and every Mammoth.js warning verbatim. The Word behaviours are those of
Mammoth.js 1.6.0, verified in its source (cited in the client code).

Each reversible change has a real **Undo this** that acts on the book as
it stands now (it refuses, and says why, if the text has since changed);
a change that cannot be reverted alone says so instead of offering a
button. **Undo the whole import** restores the pre-import book from the
History snapshot the import takes. The report is stored with the book
(`importReport` in the book JSON, not in History snapshots) and stays
reachable from the import area until dismissed. This is the studio's
main import only; Box Set volume import and Bulk import still use the
plain converter without a report.

### Word import keeps italic, bold and links

The `.docx` import walks each paragraph's runs instead of taking its
plain text, and writes the formatting back in Beuk's own marks:
italic → `*words*`, bold → `**words**`, bold italic → `***words***`,
and a link to a web (`http://`, `https://`) or mail (`mailto:`) address
→ `[words](address)` (the links markup the rest of the studio renders).
This holds in body paragraphs, headings below a chapter's first
sub-heading (see "Heading levels" below), quote
paragraphs (the quote's lines kept together as one `> ` block), list
items and footnotes. A paragraph in Word's Quote style (and Beuk's own
Quote Attribution, written under it by the Word export) is mapped to a
quotation, so a Beuk Word file's quote and its `> — Name` attribution
come back as one quote. A centred or right-set paragraph in the styles
Beuk's Word export uses for verse, letters, text messages, captions and
attributions is not fenced as `::: center` / `::: right` (that alignment
is the style's, not a block the writer centred), and a superscript `[1]`
note mark from a Beuk Word export is not reported as lost formatting.
Adjacent runs of the same kind are merged first (Word often splits one
italic word into several runs), and the marks always hug the words —
spaces stand outside them — so the preview, print, EPUB and Word export
read them as formatting. Link addresses are held aside while the
typography pass runs, so a date or `--` in an address is never turned
into a dash; quotes just inside an italic mark (`*"Run!"*`) curl as
opening quotes; emphasis marks are not word breaks in the word count
(`*Titanic*'s` is one word).

What has no Beuk mark keeps its words as plain text and is listed in the
import report: underline (Mammoth is given `u => u` so underlining is
seen and counted rather than silently ignored), strike-through,
superscript/subscript (a footnote reference is not counted), and links
to anywhere else (bookmarks, cross-references, files). Chapter titles
(Heading 1/2), a bold or italic paragraph whose words open a chapter
(`**Chapter Two**`), and short bold/italic lines before the first
chapter (title page, "by …") are written plain so the chapter split and
title-page reading still find them; the book's own styles set those
lines, and the report counts them. Italic and bold that came across are
no longer reported as dropped (`importReport.carried` records how many
italic, bold and link passages were kept). Self-check:
`import.docx.inline-formatting`.

The marks survive the round trip: the Word export reads `***words***` as
one run that is both bold and italic (it no longer leaves stray
asterisks), and `import.docx.inline-formatting` exports the imported
chapter and checks that no `<w:t>` carries a literal `*`. A first
paragraph that opens inside emphasis (`*It was night* …`, `**It**`,
`*“Run!”*`) keeps its drop cap, set inside the italic/bold; a
small-caps lead-in that ends inside the italic closes and reopens the
emphasis around its span so the XHTML stays well-formed
(`import.docx.dropcap-emphasis`). The box-set volume import and bulk
import read Word with the same Mammoth options and the same run walk,
so their text keeps italic, bold and links too (they have no import
report, so nothing is counted there) — `import.docx.other-paths-formatting`.

### Heading levels: a heading stays a heading, at its own depth (BEUK:headlevels, BEUK:headdepths)

A section's stored text holds a heading inside it as a block that opens
on one `#` for each depth and a space: `# ` (the page's `h2`) to `##### `
(its `h6`). Five is as deep as a page goes under the section's own `h1`;
six `#` is a paragraph.

Every reader of heading levels (Markdown and text, Word, OpenDocument,
RTF, web pages, EPUB) asks one function, `irHeadDepths`. It ranks the
levels the file uses (a file of Heading 1, 3 and 5 has three levels; Word
and RTF name nine and OpenDocument ten, and each is read at the level the
file gave it), asks `irSubHeadings` which second-level headings are
sub-headings, and gives every heading a depth: 0 where it opens a section,
otherwise its rank less the rank of the heading that opened its section.
A heading the parser then sets inside the chapter before it (an unnumbered
heading between two numbered chapters) takes the headings under it one
depth further down. The readers hand such a heading on with `irSubHold`
and `irFinish` writes its line.

Only a depth of six or more cannot be kept (seven levels of heading in
use in one file). That heading is set as a paragraph and listed in the
import report ("Heading 7 became body text"); its button sets it as a
`##### ` heading.

Each surface sets a stored heading by its depth: `contentBlocksToHtml`
(preview, EPUB, standalone page, print interior) writes `h2` to `h6` with
the class `inhead`; the Word export uses Heading 2 to Heading 6; the
Markdown export writes two levels below (`###` to `######`; the fifth
depth shares Markdown's sixth level with the fourth, so it reads back as
the fourth); the 2.0 editor's `heading` node has `level` 1 to 5; the share
page writes `h3` to `h6`. The rules that size `h4` to `h6` are written
into an exported stylesheet only for a book that holds such a heading.
A PDF marks no levels: its reader finds headings by type size and hands
each on at one depth. Tests: `studio/test/heading-levels-as-given.test.ts`.

### Chapter labels in the languages of India (BEUK:indicheads) and the language guess (BEUK:langevidence)

`parseManuscript` reads "प्रकरण २", "অধ্যায় ২: …", "परिशिष्ट ब" and named pages ("प्रस्तावना", "संदर्भसूची") as it reads
"Chapter 2", "Appendix B" and "Preface". The words are data in `client/index.html` (`INDIC_CHAPTER`, `INDIC_PART`,
`INDIC_APPENDIX`, `INDIC_PAGES`, `INDIC_COUNT`, `INDIC_ORDER`), not interface strings. They are ordinary words too
(प्रकरण is a case, भूमिका a role), so two steps decide:

- `indicRead(line)`: the whole line is the label, or the label, a mark and a short title. Anything else is prose.
- `indicLines(lines)`: where it stands. The numbers must count up; a plain line stands apart; a named page stands before
  the first chapter or after the last; one lone label among unlabelled headings is a title. باب counts only in a text
  with Urdu, Kashmiri or Sindhi letters: Arabic and Persian books are read as before.

A text with no letter of these scripts never reaches this code. There is no rule for "any word and a number": it
cannot tell a chapter from a diary's "Day 1", and the word would be lost. French, German and other labels are still
known to the PDF reader only (`labelRe`).

`detectLanguageInText` names a language only on words or letters of its own, and only when it is in `LANG_PACKS`; for
a language it recognises and Beuk has no pack for, the answer is null ("no clear language signal"). `langFitsText` sets
aside a Word file's declared Latin-script language over a text most of whose letters are not Latin.

### Formulas on import (BEUK:formulas)

A formula in a Word file (OMML), an EPUB or a web page (MathML) comes in as text on one line: `(a + b)/(2c)`, `<sup>` and
`<sub>`, `√(1 − x)`, `[1, 0; 0, 1]`. `irFormulaRuns(el)` writes it for both. `irDocxFormulas(buf)` puts the runs into the Word
package before Mammoth and every other reader sees it, and touches nothing else in the package; `irFormulaDom(root)` does
the same to a page. OpenDocument and RTF formulas are not read.

The tally asks `irFormulaText`: the same line, and after it every letter of the formula's own (`irFormulaLeaves`, read apart
from `irFormulaRuns`) that the line does not hold. A formula that is lost therefore counts as missing. TeX kept beside
a formula (`<annotation>`), a phantom and MathML's signs without a shape are counted as set aside.

### The book's title, subtitle and author on import (BEUK:importmeta)

An import looks for the book's credit in this order, best evidence first:

1. **What the document declares** — a Word file's `dc:title` /
   `dc:creator` (docProps/core.xml), a Markdown file's front matter
   (`title`, `subtitle`, `author`).
2. **The manuscript's own title page** — the short lines before the first
   chapter or matter heading: a title line, an optional subtitle line and a
   `by <Name>` line (also a Markdown / Heading 1 title whose only text is a
   by-line). These lines are lifted out of the body (they no longer turn
   into a "Dedication") and the report lists the lift with an Undo.
3. **The file name, cleaned** — extension, `-`/`_` separators, copy
   markers (`(1)`, `Copy of`, `- Copy`) removed; trailing draft/version
   words (`final`, `draft`, `v3`, `v2.1`, `rev2`, `revised`, `wip`) are
   left out only when a word with letters remains before them (so
   "Final Frontier" stays whole). The report names the words it left out.

The shape rules are **Beuk's own rules of thumb**, strict on purpose: a
title line is 1–12 words, at most 100 characters, starts with a capital,
a digit or a letter of a script without case, does not open with a quote
mark, dash or bracket, does not end with `. , ; : …`, holds no second
sentence, and never opens with "For", "To", "In memory" or "Dedicated".
A by-line is `by` / `written by` (or lowercase `par`, `von`, `por`,
`door`) followed by one to four capitalised names (initials and particles
such as "de", "van" allowed). Without a by-line, a lone title (plus an
optional subtitle), in title case or capitals, counts only when the
body or a copyright page follows straight after. Anything else stays
prose. By-lines in other words (for example Arabic or Japanese
credits) are not recognised yet.

For a `.docx`, a by-line on the title page outranks `dc:creator`,
because Word fills a new file's Author property from its User name
setting, not from the manuscript
([Microsoft Support](https://support.microsoft.com/en-us/word/change-the-author-name-for-documents-presentations-or-workbooks)).
Account-name defaults such as "Microsoft Office User", "User" or
"Author" are never taken as a credit.

**Provenance.** `meta.titleSource`, `subtitleSource`, `authorSource`
("writer" or "import"; absent when unknown) ride with the book. A credit
that came from an import may be replaced by the next import; one the
writer typed in Project Settings or on the Title Page / Copyright section
editor (or a credit of unknown provenance,
such as a book saved before this change) is never overwritten. The report
says instead "Kept your title X. The document calls itself Y." with a
**Use "Y"** button. When an import replaces an imported title with a
different book's title and the new document names no subtitle or author,
the earlier import's subtitle/author is cleared (reported, undoable).
Over the untouched sample the document's credit takes the desk outright,
as before.

**"Untitled Book" is display-only.** Project Settings stores a blank
title as `""` (the header, exports and shelf show the placeholder). A
stored title equal to the placeholder in any of the 15 interface
languages is treated as blank for these decisions; stored data is not
rewritten otherwise.

**Cover maker prefill.** A new cover takes the book's title, subtitle,
author and series (`meta.series`, set by Bulk/vault import) and seeds the
stock-photo search from the title. A saved cover recipe now keeps a
snapshot of the book's words at the time it was used (`bookText`); on
opening, each text field that is blank or still equals that snapshot
follows the book's current value, and text typed in the maker is kept.
The tagline is never filled automatically, even when the book has a
description. An already adopted cover image is not re-rendered until the
writer uses the maker again.

Bulk import uses the same title-page reading (the page is lifted from the
text, without a report) and falls back to the cleaned file name instead of
storing "Untitled Book".

### Names never come in with their words run together (BEUK:gluefix)

A title, byline or chapter title must arrive with its spaces. The import used
to lose them in three places; each is closed, and a last check catches any
other cause:

- **PDF title pages in spaced capitals.** PDF.js can hand over a whole
  letter-spaced line as one run (`T H E D E V I L ' S L E D G E R`) with the
  word breaks no wider than the letter spacing, so closing it up glued the
  words (`THEDEVIL'SLEDGER`). The letters are now parted by the book's own
  words: the vocabulary of the PDF's text, its declared title and author, and
  the words chapter labels are made of. A run is split only when it is not
  itself a word of the book and the book's words cover it whole — fewest
  words first, the commoner ones on a tie — so `NOWHERE` stays whole and
  `KLEOS` is never cut. A dash takes the spacing the book's prose gives it,
  and a bracket gets its space back (`STATION (CONTINUED)`). The report
  names the lines read this way, and names every spaced word of eight
  letters or more it could not part (`ANCHORAGEPD`) instead of passing it.
- **The PDF's declared title is kept over the page's copy of it.** The title
  page's spelling replaces the metadata title only when it is the same words,
  word for word (a curly `’` for `'`): never a run-together copy, and never
  the title page's capitals over the title's own case (`Kleos`, not `KLEOS`).
- **A line break inside a heading.** Word (`<br>` from Mammoth) and EPUB
  headings now read a line break as a space, as the RTF reader already read
  `\line`: `THE⏎DEVIL'S LEDGER` is the title, and `Chapter One⏎The Muster` is
  Chapter One titled The Muster in both formats (an EPUB chapter page's own
  heading now gives the chapter its number). A heading with its by-line under
  it, before numbered chapters, is the title page, not a preface.
- **The file name.** `book.rtf`, `book.pdf` and `book.epub` clean to `book`
  like `.docx`, `.md` and `.txt` always did.
- **The last check, every format.** After any import, the title, subtitle,
  author and every section title are checked against the book's own text.
  A word of eight letters or more that splits into the book's words — every
  piece three letters or more, two of them neighbours somewhere in the book —
  is named in the report (`The title “THEDEVIL'SLEDGER” has words run
  together. The book's own words read it as “THE DEVIL'S LEDGER”.`) with a
  one-click **Use** button; nothing is changed without that click. A real long
  word is left alone: `Frontispiece` is not "Front is piece", and `Seashore`
  is not "Sea shore" in a book that never sets those words side by side.

Self-checks: `import.gluefix.pdf-spaced-words`,
`import.gluefix.heading-line-breaks`, `import.gluefix.names-flagged` (each
fails when its fix is reverted).

### A PDF's chapters are its chapters, and nothing else (BEUK:chapfix)

A novel set with lines in a hand larger than its text — ledger entries, a
diary, a note (13.5pt against 10.5pt in *The Devil's Ledger*) — used to come
in with those lines as chapters of their own, numbered by position (`4`,
`17`, `24`…) between `Four` and `Five`. Three things are closed:

- **A label with a hyphenated number.** `C H A P T E R  T W E N T Y - O N E`
  closes up to `CHAPTER TWENTY-ONE`; the layout's label pattern now takes a
  hyphenated number, so Twenty-One to Twenty-Nine keep their label over
  their title (and the label is cased `Twenty-One`). Without it those
  chapters lost the guard that turns a stray mid-chapter heading into text.
- **A larger line that is a sentence is text.** The "running text" test read
  each printed line alone, so a sentence wrapped over two lines
  (`sold seventy men for a` / `commission — UNPAID.`) passed for a heading.
  The block is now read whole; a line that opens or ends on a dash is cut
  from its sentence; and two sentences (`God help us all. M.F.`) are text.
  A short title-like line in the same size (`The Ship's Articles`) is still a
  heading; `I. The Storm.` and `Mr. Darcy Returns.` still read as headings.
- **A set-in block keeps its lines together.** Lines in a size of their own,
  all at the same inset, read as one paragraph while a line leaves its
  sentence open — on the page and over a page turn — instead of one
  paragraph per printed line. Body-size text and list items are untouched
  (an interrupted `I've ever —` never runs into the next paragraph).

Swept over the twelve market-book PDFs before and after: *The Devil's
Ledger* goes from 39 body sections to its 30 chapters; *The Raven from
Darkness*'s diary pages read as entries, not lines; the Crashlanders 1 and 3
dedications keep their italic (their first line ends on a dash, so they were
read as headings before); the other eight are byte-identical.

Known limit: a single larger line alone at the foot of a page, its sentence
running on over the turn, is still read on its own page and can pass for a
heading.

Self-check: `import.chapfix.pdf-ledger-lines` (fails when any one of its
seven parts is reverted).

### Back matter starters, and empty pages left out (BEUK:starters)

Most books arrive without back matter, and the pages a book usually carries
there say much the same thing from book to book. An empty **About the
Author**, **Acknowledgments**, **Also by the Author**, **Call to Action** or
**Colophon** page now shows a strip above the editor: *Start from a
template*, with two starting points each (one for the colophon):

| Page | Starters |
| --- | --- |
| About the Author | Short bio, third person · Short bio, first person |
| Acknowledgments | Short thank-you · Fuller thanks |
| Also by the Author | Your series, in order (only when Project Settings names a series) · A list of your books |
| Call to Action | Ask for a review · Newsletter sign-up |
| Colophon | Your book's typefaces |

- **Nothing is written for the writer.** Picking a starter shows it; only
  **Use** puts it on the page. The strip is gone once the page has words.
- **What the book knows is filled in** — the author, the title, the series
  and this book's place in it (book 2 of 3 is listed at 2), and the body and
  heading typefaces (as they stand when Use is pressed; a later font change
  does not rewrite the colophon). **What only the writer knows is a marked
  blank**, `[[your town or region]]`. Use selects the first blank to type
  over; the strip counts the rest and *Go to the next blank* steps through
  them.
- **A blank never ships unseen.** Any `[[blank]]` left on a page in the
  book is an error in the EPUB check and a finding in the print preflight,
  naming the page and the blanks, with a jump to the page.
- **The book's language.** The starter text is written in the book's
  language for the 15 interface languages, and in English for any other;
  the strip itself follows the interface language.

**An empty page is left out of the book.** A page with no words of its own —
any back-matter page, or a written front page such as an epigraph or a
dedication — is in no export (EPUB, Markdown, web page, Word, print PDF,
box sets, audiobook plan) and no contents list until it has some. The sidebar
dims it and reads *Empty* (the tooltip says it is left out); its first words
bring it back. Generated pages (cover, half title, title page, copyright,
contents) and every body piece are untouched, and a page the writer switched
off stays off. One rule, `inBook(s)` in `client/index.html`, is read by every
exporter. A submission manuscript, which carries only the chapters, no longer
lists empty pages among those it leaves out.

Also fixed on the way: opening a page now shows that page's own word count
above the editor; it used to keep the previous page's number until the
first keystroke.

Self-checks: `starters.picker`, `starters.empty-left-out`,
`starters.blanks-flagged` (between them they fail when any one of ten parts
is reverted).

## Web and store links

`[words](https://…)`, `[words](http://…)` and `[words](mailto:…)` in the
text are links — a title on the "Also by the Author" page pointing at its
store page, a call to action's sign-up page, any https store at all (no
special scheme). Any other scheme (`javascript:`, `data:`, `file:` …) is not
a link and stays plain text; image markers `![alt](img:id)` and notes are
untouched. One pattern (`mdLinkRe` in `client/index.html`) is read by every
surface:

- **Preview and EPUB**: a real `<a class="ext-link" href="…">` (the address
  attribute-escaped); in the studio's preview it opens in a new tab with
  `rel="noopener noreferrer"`. The EPUB link validates (a link out is not a
  remote resource) and wears the text's own ink, underlined.
- **Print** (print interior and its view): the words alone, as a plain span
  in the text colour — no blue, no underline, no clickable box in the PDF
  (`printUnlink`).
- **Word export**: a real `w:hyperlink` on an External relationship in
  `word/_rels/document.xml.rels`, in Word's Hyperlink style. Links are set
  aside before emphasis is read (as in the preview), so an italic line
  around a link stays italic on both sides and on the link's own runs, a
  link whose words are digits is never a note marker, and a `*` in an
  address never closes an emphasis.
- **Markdown** keeps `[words](address)` as is; the standalone HTML links;
  the ACX script reads the words only.
- **Word count**, read-aloud and Insights count and read the words, never
  the address.
- **Word import**: a Word file's web and mail links come in as
  `[words](address)` through the Word import's run walk (see "Word import
  keeps italic, bold and links"), an italic or bold linked title keeping
  its emphasis as `*…*` / `**…**` / `***…***` (an italic inside a bold
  title is kept as bold italic, not lost); a space or parenthesis in the
  address is percent-encoded; a bookmark or other link stays text and is
  counted in the import report as dropped.

The typographic pass (Auto-Format, smart quotes, dashes) never touches an
address. A drop cap is not set on a paragraph that opens with a link, and a
small-caps lead-in never ends inside one. The toolbar's **Link** button
opens a dialog for the words (the selection, when there is one) and the
address: a bare `www.…` or `shop.example.com/…` is taken as https, a bare
e-mail address as mailto, parentheses are percent-encoded, and an unsafe or
spaced address is refused in the dialog. Self-checks: `chapter.links`,
`export.links`.

## Studio: the import repair, opt-in (BEUK:importrepair)

A manuscript with no styles at all (every heading typed as plain text, running headers left in, lines broken at the
page's width, mojibake, invisible characters) can be repaired on import. It is **opt-in** (V, 2026-12-09): the import
card offers it when the file has no `#` heading lines once read (a styled file is never offered it), and the writer
presses **Repair the structure**; the file is then read again with the repair.

**Where it runs.** `src/import/manuscript-repair.mjs` (v1, the module as handed over, pure functions) and
`src/import/repair-for-import.mjs` (Beuk's wrapper, which reads the module's ledger). The closure supplies
`repairForImport` (`studio/scripts/extract-closure.mjs` BROWSER_SUPPLIED, `studio/src/closure/index.ts`). The page calls
it once, as the first statement of `parseManuscript` (`irRepairAtParse`), so every reader (docx, odt, rtf, html, epub,
md, txt) goes through the same one. Not asked, the text passes through untouched: the book is byte for byte what it was.

**What it changes (V's ruling, 2026-12-08).** Structure only: headings, parts, running headers, joined lines, scene
breaks, front matter. Chapter and part numbers, heading case, dashes and quotes stay as typed (`IR_REPAIR_OPTS`).
Mojibake and invisible characters (soft hyphen, zero-width space, word joiner, byte-order mark) are still fixed.
Scene breaks are counted, not drawn: the reader's own placeholder takes them.

**What it reports.** Every applied entry is a counted line in the full account's part **What the repair changed**
(`repairFix`), with an example; every flagged entry (editor notes, repeated sentences, letter blocks, broken links, …)
is a counted line under **For you to look at** (`repairFlag`). None is undone on its own: Undo the whole import holds the book
before. Editor notes, repeats and letter blocks stay flag-only (V, 2026-12-08: Beuk never removes words on its own).
The tally names the repair's rows: running headers, scene breaks and invisible characters set aside; lines joined into
their paragraphs as the paragraphs row's reason. Mojibake is a character change and stays in the comparison, so a
repaired file's unaccounted count is not 0 by design.

**Known limits of the module (v1).**
- One specimen family. The wrap width (45 to 80 characters) and the header rule (the same words beside a climbing
  number, three times or more) are fitted to it.
- English only: number words, "chapter", "part", named pages, dash and quote conventions.
- Not tested: tables, pictures, footnotes, right-to-left text, a file mixing real heading styles with typed headings.
- The answer key lists no parts and does not list the seeded defects one by one, so parts and defect counts were
  checked against the file, not the key.

**Tests.** `tests/manuscript-repair.test.ts` (the module's own 21); `studio/test/import-repair.test.ts`: not asked,
nothing changes; the offer; the specimen's counts; the seed-42 set format by format against its answer key (the
owner's untracked set: `GLASS_HARBOR_SET`, else `tools/Testbooks/valhalla-vol1-en-reference-full-seed42`; a missing
file skips and says so); a clean Word file and a verse chapter come through untouched (with a wrapped-prose control
that is joined).

## Studio: PDF import (BEUK:pdfimport)

**Import Document** also takes a `.pdf`. A PDF keeps no paragraphs,
headings or styles, only glyphs placed on pages, so the import reads the
text layer and rebuilds the manuscript from the layout, then hands it to
the same pipeline and the same **"Here's what we changed"** report as a
Word or Markdown import (chapters split, front and back matter by heading
or shape, scene breaks, typography, per-item undo and Undo the whole
import).

- **Reader.** Mozilla PDF.js 6.4.299 (legacy build), vendored in
  `client/assets/vendor/pdfjs-6.4.299/` with its Apache-2.0 licence and a
  README of hashes (byte-identical to the npm release; checked against the
  registry integrity and jsDelivr's file hashes). It loads **only when a
  PDF is chosen**, as two `<script type="module">` elements carrying SRI
  (`sha384`), the worker build first: with `globalThis.pdfjsWorker` set,
  PDF.js parses on the main thread and never spawns a worker from a URL, so
  the production CSP (`script-src 'self'`, `worker-src 'self'`) needs no
  change and no `eval` is attempted (checked under the Caddyfile CSP: zero
  violation reports). The folder name carries the version, so the service
  worker's cache-first rule cannot serve a stale copy after an upgrade; it
  is not precached (about 1.8 MB), only kept after first use.
- **Lines and columns.** Glyph runs on one baseline make a line. A page with
  an empty gutter down the middle that both sides share baselines across is
  read as two columns, left first; full-width lines above them (a heading,
  an opening sentence) are read first. Letter-spaced type ("C H A P T E R")
  is closed up only where that is certain (one heading word, or a chapter
  label and its number).
- **Running heads and page numbers.** A page's outer lines (top and bottom
  fifth) that stand in a fixed place — the same words, once their digits
  are set aside ("Page 4 • Title", "TITLE · 12"), at the same height
  (±2 pt) on another page — or are a bare page number, are left out and
  counted. One set in the body's own size must also stand more than 1.3
  leads from the nearest text line and outside the band the book's text
  lines fill, so a short line of the story ("Why?") closing two pages at
  the text's leading is kept. A chapter label is never treated as one. The
  report lists each distinct line left out with its count.
- **Paragraphs.** A first-line indent, a taller gap (measured against the
  line's own leading), or a short line ending a sentence starts one. The
  indent is measured from the low end of the page's line starts and, on a
  one-column page, from the book's own margin for that side of the spread
  (so a page of nothing but indented one-line dialogue keeps its
  paragraphs apart); lines centred under each other run on unless the line
  above closed a sentence; a
  paragraph runs on over a page or column break. A gap of about three lines
  between body lines is a scene break (`***`), except above a chapter's
  drop cap. A hyphen at a line's end (`-`, or U+2010 from `hyphens: auto`)
  is settled by the PDF's own text, read on every line of every page,
  capitals aside, once the whole flow has been read (BEUK:hyphensgiven): it
  is kept when the hyphenated word stands whole elsewhere, taken off when
  only the joined word does, and where neither stands elsewhere, or both
  do, the page's own characters stay and the report lists the word with
  both readings (`pdfHyphenAsk`, with "Join it" and, for two or more,
  "Join all of these"). The two halves at a line's end are never counted as
  the word standing whole. A soft hyphen (U+00AD) is always taken off. Only
  a hyphen actually taken off is counted in the tally's `pdfRejoined` row.
  The rule takes a hyphen that stands straight after a letter or a digit
  where the next line opens on a letter or a digit, so a code, a measure or
  a range broken at its hyphen (`VIE-` + `04-10`, `5-` + `unit`, `12-` +
  `15`) closes up with no space added, like any word. It does not take a
  hyphen the page sets apart with a space before it, nor a next line that
  opens on a dash, a minus sign, a quotation mark or a bracket: those two
  lines are closed with a space, as lines are. (An em or en dash straight
  after a letter closes up to the next line, as it did.) A book set with
  hyphenation leaves many words for the writer (a 75,000-word novel set
  with the browser's hyphenation left 82 of its 828 line-end hyphens,
  measured 2026-11-22), so the import card
  states how many are still as the import left them (`ir.card.didHyphens`:
  a calm row at the foot of the verdict panel, which never puts the card in
  its "differs" state, with a button that opens the full account at them,
  under "For you to look at", their fold opened), and the "Join all of
  these" line is listed before the words it joins. A hyphen the writer has
  joined is taken off the card's "in your book" figure and named in a row
  of its own ("Hyphens you joined since the import"), so the arithmetic
  stays true.
- **Headings.** A line set clearly larger than the body type (×1.22), a
  short bold line standing alone, or a "Chapter …" label over a larger
  title, merged into one `# Chapter One: Title` heading. A contents page is
  left out (Beuk builds its own); a half-title page repeating the title page
  is dropped. The PDF's Title (minus a label after a dash, e.g. Beuk's own
  "— Print Interior (6 × 9 in)") and Author fill the book's credit like a
  Word file's properties; tool defaults ("untitled", "anonymous") are not
  used.
- **Italic and bold** come from the font names (`…-Italic`, `…Oblique`,
  `…-BoldIt`, `…Semibold`) as `*…*` and `**…**`. A drop cap and small
  capitals are not emphasis; a small-capital chapter opening is set back in
  ordinary case (true small capitals keep the writer's own capitals at full
  size, and words the book capitalises mid-sentence keep their capital).
- **Pictures** are decoded in the browser and imported into the image
  library at their place in the text (JPEG, or PNG when transparent; capped
  at 3000 px). A full-page picture on a page of its own goes after the next
  chapter heading; a full-page picture behind text is a background. Repeats,
  decorations under 24 px, stencil masks and pictures that cannot be decoded
  (no JPEG 2000 / JBIG2 decoders are vendored) are counted as left out.
- **Tables** are read as a grid, from what the page shows (BEUK:pdftables;
  `pdfTableRivers`, `pdfTableRegion`, `pdfTableGrid`, `pdfTableFind`). A
  line keeps its pieces as they stand: `segs`, parted at a gap wider than
  the line's size (no word space is that wide), and `fine`, parted at half
  that. The wider pieces say which lines may be a table's (a line of running
  text is one piece and crosses the columns); the finer ones give its
  columns and cells.
  - *Columns* are the spaces that run down between the pieces: a stretch
    more lines leave open than cover, where two lines at least leave it open
    or one leaves a gap of 2.2 sizes. A column 18 points from its neighbour
    is its own. A piece that crosses such a space is a cell set across
    columns: its words stand in the first, the places it covers stay empty.
  - *Rows* are the vertical bands, where the page shows that the table sets
    its rows so and nothing on it says otherwise: a gap a fifth taller than
    the table's own leading between bands; in no band a line with text in a
    column the line above it has left (cells are set from the top), a line
    under a cell's line that stopped with room for its first word (the
    writer ended it: measured against what the cell is known to hold, its
    widest line of two words or more, `pdfTableWidths`), or a piece of its
    own under a piece set across its column; and a word broken by a hyphen
    running from one line of a band into the next, or, in a table of three
    bands or more, a line with text in fewer columns than the line above.
    Two bands alone are a table only inside a cell, or where the table runs
    over a page turn and its header's repeat confirms it.
    The table has three columns or more (two columns are also how a list
    with a hanging indent stands, or two columns of text side by side: those
    stay the text's, and two columns are a table's only inside a table's
    cell); lines all in a monospace face are a log, never a table. Each cell is its own lines, joined as
    running text is joined; a hyphen at a cell line's end is settled by
    BEUK:hyphensgiven with all the others ("Join it" finds a word alone in
    its cell by the cell's bars).
  - A table set inside a cell (lines of several pieces standing in one
    column alone) is read the same way and follows its parent as a table of
    its own, as in every other format.
  - Where the page does not show the rows (no taller gap), the table is taken
    as before: three or more lines of two or more cells whose cells average
    28 characters or fewer, a row to a line; its cells are still set in their
    columns, so a row with an empty cell keeps the cells after it in place.
  - *Over a page turn*: where a table ends its page and the next page opens
    on lines that are, piece for piece, its first row, it is one table and
    the repeat is set aside (the tally's `tableHeads` row, `pdfTableHeads` in
    the report). The band under the repeat is the rest of the row the turn
    cut only where a hyphenated word runs over the turn, or it stands nearer
    under the header than a row does in that table (0.3 sizes or more) and
    no cell had stopped with room to spare; otherwise it is a row.
  - What the page does not settle is kept as rows and named:
    `pdfTableUnsure` lists each such table by its first row.
  - A page that is mostly a table is no longer read as two columns: where
    the page's gutter lies between the columns of a table found on it, the
    page is parted on what is left without the table.
  Not read: a table with no repeated header that continues on the next page
  (two tables, as before); a cell's text after a table set inside it (a row
  of its own); cells set to the middle or the foot of their row; a table of
  two columns, and a table of two bands that no page turn confirms, a header
  and one row say (both taken as before); tables read right to left; ruled lines
  (PDF.js gives text only). Known to read wrong: rows that all turn onto
  the same number of lines, set with no space between them, in a table that
  has a taller gap elsewhere and a hyphenated word over a line's end (its
  band is read as one row: nothing on the page tells its rows apart).
- **Footnotes** are linked where the page shows them (BEUK:pdfnotes, in
  `pdfLayout`, before and after the flow). A PDF holds no note: only a
  raised number in the text (a digit run 15% smaller than the piece it
  stands against, its baseline raised a quarter of the line's size) and a
  block of text that opens on the same number.
  - *A note's text* opens on a number and a stop or bracket (`7. …`,
    `7) …`) or on the number raised and small; it is set smaller than the
    text (three hundredths of the text's size or more, measured to the
    twentieth of a point: `zx`, since `size` is rounded to the half point
    and notes at 9.8 against 10.2 are both 10); and it stands where notes
    stand: at the foot of a page (every line from it to the page's last is
    small, and the first that opens on a number opens on one a raised mark
    of that page carries), or in a run of such lines, over page turns, from
    a line that opens on a number a raised mark before it carries down to a
    heading (or a heading's own label line) or the end of the book. Inside
    such a place a line begins a note where its number is greater than the
    note before it and a raised mark carries it or it is the next number.
  - *Which mark carries which note* is settled after the flow: a foot note
    by the raised marks of its number on its own page, above it; a note of
    a chapter's run by the marks of its number in its own chapter that have
    no nearer note after them (numbers that begin again in every chapter
    pair chapter by chapter); a note of a run in a part of the book with no
    marks of its own (notes at the book's end) only where one chapter alone
    has marks of that number left and it is the one such note.
  - A linked mark becomes `[^n]` against its word, in a paragraph or a
    table's cell; the note's text is handed to `irFinish` as a Word file's
    is (`ir.docNotes`, set in the section its mark stands in) under a
    working number, written back as the number the PDF shows
    (`ir.mdNoteLabels`, BEUK:notelabels). The mark's digits and the number
    the note opens on are counted in the tally's `noteMarks` row; the
    tally's file side counts the notes the pages show and the marks that
    carry one.
  - A raised number with no such note stays the number it was. A note no
    raised number marks stays a paragraph where it stood, its number with
    it, and is named (`noteOrphan`). A note cut by the page turn goes on
    in the lines above the next page's own notes where they stand under a
    rule or the note had left its sentence open; otherwise they stay text
    and `pdfNoteUnsure` names the note. A rule of characters over a page's
    notes is set aside (`noteRules`, `pdfNoteRules`).
  Not read: a note under a bare number and a space (`7 Text`: a turned
  line opens so too), except under Beuk's own NOTES label (BEUK:pdfback);
  notes under a sign (an asterisk, a dagger); notes at the text's own size;
  notes at the book's end whose numbers begin again in every chapter; pages
  in columns; a raised number inside a line set in a typewriter face (a log
  holds its lines as typed); a drawn rule, and the PDF's own links from a
  mark to its note and back (`pdfExtract` reads text only). A return arrow
  printed after a note's text is the PDF's text and stays in the note.
- **Right to left.** A line mostly in a right-to-left script (Hebrew,
  Arabic, Syriac, Thaana, N'Ko) is read from its right edge, and its
  column's paragraph rules are mirrored (the indent at the right, the
  short last line at the left). The report lists the pages read this way
  and asks the writer to check paragraph breaks and the order of numbers
  or Latin words inside them (mixed-direction lines are ordered run by
  run, not by the full Unicode bidi algorithm). Arabic presentation forms
  are set back to their letters.
- **Unreadable glyphs.** Glyphs the PDF gives no letter for arrive from
  PDF.js as control characters (U+0000 …); they, non-characters and lone
  surrogates are taken out (they would make the EPUB's XHTML malformed)
  and counted in the report; above 2 % of the text the report says the
  text layer is unreliable.
- **Scanned PDFs** (almost no text layer, pages that are pictures) are
  refused with a plain message; no text is ever guessed. In a PDF that
  mixes typed and scanned pages, every page with no text under a picture
  covering half of it or more is listed in the report (imported as a
  picture; its words, if any, not read — run OCR first). Password-protected
  and unreadable files get their own message.

The report adds what only a PDF import knows: the layout caveat (a footnote
is linked where the page shows its raised number and its note under the
same number, any other arrives as plain text where it stood; drawings made
of lines are not imported), italic/bold counts, rejoined hyphens, columned pages, small-cap
openings, running heads left out (each distinct line with its count), pages read
right to left, pages with no text layer, unreadable glyphs, contents pages, the
half-title, backgrounds, decorations, stencils, repeats, rotated text and
link addresses (link text is kept). Self-checks: `import.pdf` (async; it
writes a three-page PDF byte by byte and a text-less "scan", imports both
through the real pipeline, and undoes) and `import.pdf.layout` (the layout
reader on pages laid out as PDF.js hands them over: "Why?" at two page
feet kept, one-line indented paragraphs apart, an Arabic page right to
left, a text-less picture page reported, control characters out). Verified on Beuk's own print PDF
of the sample book (rendered by `deploy/renderer`): 15 chapters plus
prologue and epilogue come back with their numbers and titles, and 212 of
214 of the sample's body paragraphs are found verbatim in the matching
section.

Limits: PDFs whose fonts use predefined CJK CMaps without a ToUnicode table
are not readable (the `cmaps/` folder is not vendored); right-to-left
lines are ordered run by run (see above), not by the full bidi algorithm; a chapter subtitle arrives as an italic first
paragraph, not in the Subtitle field; footnote numbers stay inline as
`[n]`; Box Set volume import and Bulk import do not take PDFs yet.

## Box sets from whole books (Add a Book takes a backup)

Export → Box Set builds one EPUB from several books. The book open in the
studio is Book One; **Add a Book…** adds the others. It takes:

- **A Beuk backup file** (`.beuk-backup.json`, from Download a backup) —
  the book arrives whole: its sections, its cover and every picture.
  Picture ids are only unique inside one book (two books made from the
  same art, or the same book added twice, share ids), so each added
  volume's pictures are renamed under the volume's own id
  (`<volume id>-<picture id>`) and every reference follows — in-text
  markers, plates, backdrops and scene images. Book One keeps its ids.
- **A manuscript** (DOCX, Markdown, plain text) — its text only, as before.

A volume's title is the book's own: the backup's meta title, a Markdown
file's frontmatter `title:` (the frontmatter no longer lands in the
text), a Word file's `dc:title`. Only when the file names none does the
file name serve, with just the extension removed — hyphens and
underscores are kept.

Check: `boxset.volumes.whole-books` (async, `window.runBeukAsyncSelfChecks()`)
adds two backups whose picture ids collide with Book One's and with each
other plus two Markdown files, builds the box set and requires every
added volume's three pictures and cover to be shipped, declared once and
shown, the validator to report no error, and the four titles to be exact.
The simulation's box sets (tools/sim) now add volumes this way.
## Shelf pictures stored once: an autosave sends the book, not its pictures

Before, every shelf autosave PUT the whole book document, pictures
included as base64, and the answer echoed it back: The Marvelous Land of
Oz (137 pictures) sent 47.5 MB up and got 47.5 MB down on **every** save.
Now:

- **Pictures are stored once per account, content-addressed.** Any
  object in the book with a `mediaType` and base64 `data` (image library,
  cover, uploaded fonts, the copies History keeps) is uploaded once to
  `PUT /api/pictures/<sha256>` (`{ mediaType, data }`; the server checks
  that the name IS the SHA-256 of the decoded bytes and that the base64
  is canonical, so a name always stands for exactly those bytes). The
  saved doc carries `"beuk-pic:<sha256>"` where the data was. Before
  uploading, the studio asks `POST /api/pictures/missing { hashes }`
  which ones the shelf lacks; a picture it has already uploaded this
  session is not asked about again.
- **The doc PUT carries no image bytes** and asks for a small answer
  (`Prefer: return=minimal`, RFC 7240: the answer leaves the doc out).
  `Beuk-Pictures: ref` asks the server to return docs with the names
  (GET, and the 409/428 copy); the studio fills them in from the
  pictures it already holds and fetches only the rest
  (`GET /api/pictures/<sha256>`). Any reader that does not send the
  header — an older studio, the account export, beta-reader share
  snapshots — gets the whole book with its pictures filled in, exactly as
  before.
- **Revision / 409 semantics are unchanged.** A PUT still lands only on
  its `If-Match`; a stale one is 409 with the shelf copy. One new
  refusal: a doc naming a picture the account does not hold is **422**
  `{ missingPictures: [...] }` and nothing is written (the revision does
  not move). The studio then uploads those pictures and saves again,
  once.
- **Ownership** is enforced like manuscripts: every query is scoped to
  the session's account; another account's picture is the same 404 as a
  hash nobody has, `missing` answers only for the caller's own store, and
  a doc cannot name a picture its account does not hold. Deduplication is
  per account (never across accounts, which would leak that someone else
  has a picture). Picture reads are `Cache-Control: no-store`.
- **Collection** (`src/pictures.ts collectUnusedPictures`): after every
  doc write and book deletion, the account's pictures that no shelf book
  names and that nobody uploaded or asked about for
  `PICTURE_GC_GRACE_SECONDS` (default 3600 — a save uploads before it
  names) are deleted. `manuscript_pictures` records which book names
  which picture; its foreign key to `pictures` makes Postgres itself
  refuse to delete a picture a book still names.
- **Limits:** `PICTURE_MAX_BYTES` per picture (default 32 MiB decoded,
  413), `PICTURE_QUOTA_BYTES` per account (default 2 GiB, 413 after
  collecting unused ones). A refused picture simply rides inline in the
  doc, as before.
- **Old books** with inline pictures load unchanged; their next save
  from the studio uploads the pictures and names them (lazy migration).
  A shelf without the picture routes, or a picture upload that fails,
  falls back to the inline doc.
- Backups (`pictures`, `manuscript_pictures` in BACKUP_TABLES), the
  account export (pictures filled in), share snapshots (rendered from the
  filled-in doc) and account deletion all include the new tables.
- In the browser: hashing uses `crypto.subtle` where it exists and an
  in-page SHA-256 (FIPS 180-4, checked against its test vectors) on a
  plain-http LAN address, where `crypto.subtle` does not exist. Hashes
  and fetched pictures are kept in memory only, for the session.

Measured (studio's own `cloudSaveNow` / `cloudOpenBook` in headless
Chromium, server + Postgres 16 on this machine; bytes from the requests,
times from the studio; the machine was heavily loaded by other work, so times vary
run to run — the text-only rows are two interleaved runs of each build, and
their times are the same within that noise; the bytes are exact):

| Book | Save | Before (main): up / down / time | After (this branch): up / down / time |
|---|---|---|---|
| The Marvelous Land of Oz — 41,768 words, 137 pictures, 49.8 MB file | first save (POST) | 47.5 MB / 47.5 MB / 19.2 s | 47.5 MB (137 pictures uploaded once, three at a time, + 0.29 MB doc) / 0.02 MB / 21.4 s |
| | autosave (PUT) | 47.5 MB / 47.5 MB / 45.4 s, 123.8 s | **0.29 MB / 0 MB / 0.33–0.66 s** |
| | open from the shelf, new session | 47.5 MB down / 10.5 s | 47.5 MB down (doc + 137 pictures, four at a time) / 5.0–7.7 s |
| | first autosave after reopening | 47.5 MB / 47.5 MB / 28.9 s | **0.29 MB / 0 MB / 0.35–1.05 s** (no upload, no question) |
| | next autosave | 47.5 MB / 47.5 MB / 30.5 s | **0.29 MB / 0 MB / 0.49 s** |
| Twenty Years After — 241,642 words, no pictures, 1.46 MB file | first save (POST) | 1.44 MB / 1.44 MB / 0.75–1.2 s | 1.44 MB / **0 MB** / 1.1–1.2 s |
| | autosave (PUT) | 1.44 MB / 1.44 MB / 0.53–1.33 s | 1.44 MB / **0 MB** / 0.46–1.32 s |
| | open from the shelf | 1.44 MB down / 0.92–1.0 s | 1.44 MB down / 1.05–1.13 s |

**Decided against (for now): a section-level delta.** After the
pictures are out, a save is the book's text: 1.4 MB for a 240,000-word
volume. Sending only changed sections would cut that to a few KB, but the
studio would have to know, byte for byte, the shelf's doc at the base
revision, and there are paths where it holds a base revision without that
doc (a reconcile while the shelf is unreachable, the conflict choices, the
"same book" 409 agreement); a wrong guess there would compose a wrong book
on the server without any error. It also would not let a text-only book
over the 64 MiB `MANUSCRIPT_MAX_BYTES` (the 10,000,000-word load test is
70.5 MB) make its first save. Both need their own change.

Server tests: `tests/pictures.test.ts`. Studio self-check
`shelf.pics.save-once` (async, client-only).

## Simulation (tools/sim): many writers, series, readers — find gaps, test correctness

A deterministic simulation of Beuk in use: writer personas with shelves of
real books (the studio's sample, the Ramp gallery books and their re-cuts
into 3–4 volume series, and public-domain sagas — Dumas' d'Artagnan and
Valois romances, Baum's fourteen Oz books with their original
illustrations), Covenants carried from volume to volume, Also-by pages,
box sets, beta-reader links with reader comments, persona browsers working
in the real UI at the same time, one writer on two devices, and a load-test
book. It ends in a generated report of every check (pass/fail with
evidence) and every gap found, especially what a writer of an
interconnected series cannot do.

One command (Windows, Docker Desktop; Node 20+ on the host):

```
node tools/sim/sim.mjs all          # up -> world -> seed -> personas -> monster -> check -> report -> down
```

or phase by phase: `node tools/sim/sim.mjs up | world | seed | personas | monster | check | report | down [--images]`
(`all --keep` leaves the stack running). The report is
`tools/sim/out/report.md` (+ `report.json`).

- **Its own disposable stack.** Compose project `beuk-sim` on
  http://localhost:8190 (`tools/sim/docker-compose.sim.yml`,
  `tools/sim/sim.env`), its own volumes and its own image tags
  (`beuk-sim-*`). It never starts, stops or reads the local `beuk-saas`
  stack (start-local.ps1, port 8090) or its data. `down` removes the sim
  containers and volumes; `down --images` also removes the `beuk-sim-*`
  images. The tools overlay needs `tools-bin/epubcheck.jar`; `up` copies
  it from the main checkout (`SIM_TOOLS_BIN` to point elsewhere).
- **No new server flag.** The sim stack raises the existing
  `AUTH_RATE_BURST` knob for itself (many sign-ups from one address) and
  leaves billing unset, so `src/access.ts` keeps every account open; no
  product code changes.
- **Deterministic.** `tools/sim/world.mjs` builds the whole world (who,
  which books, which series, the reading order, which readers comment on
  what, every UI session's choices) from a seed and the committed
  `tools/sim/catalog.json` / `sagas.json` / `world.config.json` — no
  clock, no `Math.random`. `tests/sim-world.test.ts` holds it to that
  without the stack. Each run records the world's sha256 and a content
  digest of the seeded books in `out/runs.jsonl`; the report compares runs.
- **Nothing invented.** Books are real existing text; the only words the
  simulation writes are marked (`[sim] …` comments, `SIMTYPED-…` edits).
- **Sagas.** `node tools/sim/gutenberg.mjs fetch` downloads each ebook's
  HTML (with pictures) from gutenberg.org once and records URL, date and
  sha256 in `10-ramp-gallery/sagas/sources.json`; `prep` turns each into
  Markdown for Beuk's own importer (the Gutenberg header, footer and
  licence removed, the prose untouched; per-edition chapter rules in
  `sagas.json`); `node tools/sim/catalog.mjs` refreshes the catalog. The
  seed saves every built book as a `.beuk-backup.json` the studio opens,
  with `manifest.json` (series, reading order, words, Covenant entries, and
  which characters appear in which volume, counted by the studio's own
  Covenant matcher) in `10-ramp-gallery/sagas/`.
- **Browsers.** The Playwright image `mcr.microsoft.com/playwright:v1.49.1-noble`
  shares the sim Caddy's network namespace, so the studio runs on its real
  origin; Playwright itself is cached on the `beuk-pw-cache` volume.

## Opening a book replaces the desk's book (BEUK:metaleak)

The simulation (`meta.own-book`, `bug.meta-series-carries-over`) found a
standalone book opened after a series book arriving with that series, and
the next autosave writing it to the shelf (revision 2 `series: null` →
revision 3 `"Salt Road"`). The cause: `applyBookDoc` built the arriving
meta with `Object.assign({}, state.meta, doc.meta)`, so every meta key the
arriving book did not carry (series, publisher, ISBN, year, description,
rights — and the book id itself) kept the last book's value. Bulk-imported
shelf books carry only a few meta keys, no History, goals or print rules,
so they inherited the most.

Every arrival now replaces the desk's book with exactly the arriving one:

- `bookMetaDefaults()` / `bookPrintDefaults()` define what a book is when it
  says nothing. `applyBookDoc` lays the arriving meta over the meta defaults
  (a missing book id gets a fresh one), resets every print and export choice
  (trim, recto, large print, export platform, margins, running heads, folio)
  to its default before reading the book's own, and gives a book without a
  theme or sections the default theme / bare scaffold.
- History: a book that carries its own History brings it. One without
  keeps the desk's History only when it is the same book (same `bookId`) or
  when the arrival is a swap on this desk whose safety-net snapshot must
  survive (`applyBookDoc(doc, { keepHistory: true })`: the sample, Remove, a
  History restore, Undo import). Any other book arrives with none.
- Box-set volumes added this session clear when a different book arrives.
- An import over the sample replaces the sample's meta whole.
- A backup file that names no book id is no longer treated as the linked
  shelf book (it used to borrow the desk's id); it goes to the shelf as its
  own book.

Checked by `book.arrival.replaces-whole` (shelf/sync arrival, a legacy book
with no print choices, sample, Remove, backup, History restore, import over
the sample), the async `shelf.open.no-meta-carryover` (real `cloudOpenBook`
then the autosave PUT against a stand-in shelf) and
`tests/open-book-meta.test.ts`.
## Typing in long books (BEUK:typingperf)

A keystroke costs what the section being written costs, not what the
whole book costs. The simulation (`perf.typing-latency`) measured ~140 ms
per input event at 250,000 words, ~0.5 s at 1M and ~7 s at 10M; a CPU
profile of a real d'Artagnan volume put almost all of it in whole-book
work on every keystroke:

- **Word counts.** `updateStats()` (and the goals line, the sidebar
  summary and the desk) re-ran `countWords()` — a dozen regex passes —
  over every section on every keystroke. Each section's prose count is
  now remembered against exactly what it was counted from (its text,
  title, subtitle and the book's language; `sectionProseWords`), so a
  keystroke recounts only its own section; short strings (titles,
  credits) are remembered by text. `bookWordTotalFresh()` counts the same
  total from scratch with nothing remembered — the self-check holds the
  two equal.
- **The desk's page count.** Every edit changed the desk signature and
  re-laid-out *every* section in the hidden twin flow (40 ms slices, so
  in a long book it never finished while the writer typed). A section is
  now laid out again only when its own inputs (its text and every
  setting it carries) or the inputs every section shares (profile,
  reading area, fonts, theme, credits, the outline, pictures) changed;
  the others keep the count they were measured at under those very
  inputs. Slices are 8 ms, and a pass yields while the writer is typing
  (900 ms of quiet) and finishes in the next pause.
- **The hardcover preview** rebuilds its print model (the whole book) in
  the writer's pause, never between keystrokes.
- Smaller: one number / time formatter per UI language instead of a new
  `Intl` object per call; a sidebar row's count is rewritten only when
  it changed; the language suggestion gathers only the 60,000 characters
  it reads instead of joining the whole book first.

What the writer sees once the typing settles is unchanged: the same
totals, the same page counts. Self-check `perf.typing.longbook` (async)
builds a ~254,000-word book from the sample's chapters, types into its
last chapter and the sample's, and asserts the per-keystroke budget
(handler median ≤ 40 ms, p95 ≤ 150 ms — targets 16 and 50, with headroom
for slow hosts — and no growth with the book's size) and that every count
is exact afterwards (a from-scratch recount, the editor and sidebar
counts, and the desk total against a pass that forgets every remembered
count).

Not changed here: the device autosave still serializes the whole book
800 ms after the last keystroke (a separate piece of work: saving only
what changed), and the hardcover print model is still whole-book when it
does run.

## Studio: the export screen in groups, and the proof of the whole book (2.0)

V, 2026-11-23: "Don't we need to show a complete book from start to end
before exporting" and "the export screen is getting longer and longer".
Both are the 2.0 layer's (`studio/src/export/groups.ts`, `Proof.tsx`,
`studio/src/styles/export.css`, wired in `ExportModal.tsx`). 1.0's export
markup and its handlers in `client/index.html` are unchanged; that file
gains only the words (`BEUK:exportproof`, below). No export makes a
different file.

**The groups.** Once 1.0's `#modalExport` markup is placed, its parts are
moved, the very nodes, never cloned, into seven groups, so every id and
every listener 1.0's `initExport` puts on them is as it was:

| Group | 1.0's parts in it |
|---|---|
| E-book (EPUB) | the platform presets block (loose siblings in 1.0: heading, line, grid, detail, tree, check list, Build and Inspect), Structural Validation, Accessibility |
| Print | Print Preflight, Print Interior |
| Manuscript and other files | Markdown, Standalone HTML, Word, Submission Manuscript |
| The audiobook | `#audiobookSec`, 2.0's own (see "Studio: the one-click audiobook") |
| Audiobook script | ACX |
| Box set | Box Set |
| Archive and sharing | `#archiveSec`, and the share section the cloud module injects after it (`betaInjectDom`) |

- Each header is a real `<button>` with `aria-expanded` and
  `aria-controls`. All are closed each time the screen opens; opening one
  closes the others; nothing is stored.
- The title, its line, Store-ready? and Close stay outside the groups.
- A group none of whose parts shows hides its header too (the archive
  before a shelf is linked), and shows it when 1.0 shows the part.
- **Completeness guard.** A part of the modal no group claims (a section
  1.0 gains later) is never hidden: it stays in view after the groups, and
  `studio/test/export-groups.test.ts` fails naming it. Classify it in
  `EXPORT_GROUPS` or `EXPORT_FIXED`; do not change the test.
- **What 1.0 shows or moves to opens its group.** The validator's, the
  audit's and the preflight's panels on every answer written (`ANSWERS`);
  the print-ready note, the archive note and EPUBCheck's result when their
  words are new (`NOTES`: they are also redrawn unasked); the scroll to the
  trim sizes (`SCROLLS`, 1.0's `preflightJumpTo`); the focus of a new share
  link's field (`FOCUSES`, 1.0's `betaCopy`). What 1.0 draws as the screen
  opens opens nothing. A second guard in the same test lists every
  `scrollIntoView` and `.focus(` in 1.0's lifted code by the declaration
  it stands in; a new one fails until it is read and, if it reaches into
  the export modal, named in `SCROLLS` or `FOCUSES`.
- A group adds no inline padding and its header is whole pixels tall, and
  the first section of a group loses only the margin above it: each of
  1.0's sections keeps the box it has in 1.0's modal.
- Seam for the e2e: `window.beukExport.group(id | null)`,
  `.reveal(selector)`, `.openGroup()`.

**The proof.** Under the title, above Store-ready?: an offer, never a
gate. Nothing waits on it and nothing is disabled by it.

- Both buttons open the **book viewer** (`studio/src/viewer/`, 2026-11-29), one dialog over the whole
  window on the dialog stack: **Turn the print pages** opens it as print, **Read the whole book on screen**
  as an e-book; a switch inside (M) goes from one to the other and keeps the place. It is the prototype V
  accepted on 2026-11-28, ported; its pages are live HTML, never pictures.
- **Print**: 1.0's own Print Interior View pages (`buildPrintViewModel`, `pivPageEl`) as facing spreads in a
  case, the cover closed the first time (900 ms opening); a corner fold that follows the pointer, 420 ms
  key and click turns, a release scaled by the distance left, flick or spring-back, a corner peek, a held
  key riffles; reduced motion cross-fades. The fold (`fold.ts`, `leaf.ts`) writes only transform,
  clip-path and opacity while a page moves: the 60 fps gate (`tools/book-viewer-gate/`) measured it.
  Pages are built as they are needed (the spread shown and two each way), laid out and their pictures
  decoded ahead in an idle task.
- **E-book**: the sections of 1.0's standalone page, parsed inert and cleaned (the preview's flow cleaner,
  the pictures' bytes held aside meanwhile: `picturesAside`), in a 6-inch reader that pages them in
  CSS columns and slides 300 ms; chapters start on a new page; the position is the chapter and a
  percentage. Each section carries the book's direction and language (a right-to-left book reads right
  to left; the columns still page left to right). Its links never navigate: an in-book link turns to
  its target's page, any other does nothing and shows its address; nothing in it is in the tab order.
- Each half is built when first wanted (a long book with pictures costs seconds), after the book's
  typefaces have loaded. The place is remembered per book and per mode in this device's storage
  (`beuk.viewer.v1`, at most 50 books), never in the book; reading writes nothing to the book.
- 1.0's own Print Interior View stays in the print section (`#btnOpenSpreads`), unchanged.

**The e-book is the standalone page, not the EPUB.** Compared on the
fixture books (`epubFiles()` beside `buildStandaloneHtml()`; the server
builds the store-ready EPUB with the same 1.0 code,
`src/book/epub/closure.ts`): every section that is in the book is in both,
in the same order, with the same words, notes and pictures, and both
stylesheets begin with `buildBookCss("")`. They differ in this:

- The EPUB has `nav.xhtml`, `toc.ncx` and `package.opf` with its
  metadata; the page has none of them.
- The EPUB sets a section's plate on a page of its own, before the
  section; the page sets it at the head of the section.
- The EPUB embeds uploaded faces, the script faces a book's language
  needs and the display faces its headings use (`epubFonts`); the page
  embeds uploaded faces only, so the e-book shows the device's fonts for
  the rest.
- The page adds four lines of its own to the stylesheet (page width,
  space between sections, full-bleed pictures, print).
- A cover section with no cover picture is left out of the EPUB; the page
  shows 1.0's line "No cover image yet." for it.

(Until 2026-11-29 the proof was that page in a scrolling frame, and its own paragraph, `proof.note`, said so; the
book viewer replaced both.)

**Words.** 20 keys in `client/index.html` (`EXPORTPROOF_STRINGS`): 12
`expg.*` (each group's name and one line) and 8 `proof.*`; the viewer's own 27 `bv.*` keys are in
`BOOKVIEWER_STRINGS` (`BEUK:bookviewer`). English is the source; the other languages are drafts awaiting
V's sign-off, listed in `docs/strings-pending-signoff.md` sections 3 and 13.

**Tests.** `studio/test/export-groups.test.ts` (the grouping on 1.0's own
markup, the guards) and `studio/test/export-proof-ui.test.tsx` (in the
studio), and the viewer's own `studio/test/viewer-*.test.ts`. In Chromium, `studio/e2e/book.mjs`: waves 5a to
5d, 7b and lockcopy open a control's group before acting on it. Their
regions compared with 1.0's pixel for pixel are taken with the section
standing alone in a window tall enough that neither modal scrolls, because
what stands above a section is no longer what stands above it in 1.0's
one column.

**School and Help.** A lesson or guide that walks the export screen names
the group to open before the control inside it. In a lesson's `do:` line
that is one more command, for example `click "Print"`: the recorder takes
the first visible control whose text is exactly, then starts with, then
contains the words, and on the screen as it opens only the Print group's
header starts with "Print".

## Studio: Aris, Beuk's own editor (2.0, BEUK:houseeditor)

V, 2026-12-22: Aris is Beuk's own editor and must be independent of any AI service: no key is asked for and no
outside model is called. The key-based writing tools are **BYOK**; their code kept its old name (`src/aris`,
`studio/src/aris`, `/api/aris`, `ARIS_ENABLED`). The editor is `studio/src/houseEditor/`, and neither imports the
other. Inside `studio/src` this code never says "Aris": `studio/test/aris-isolation.test.ts` holds that name to BYOK's
folder and its mount, so here it is the house editor. Her name reaches the page through the strings (`ariseditor.json`).
**Her screen (V, 2026-12-29: "more simpler for the writer").** `HouseEditorPanel.tsx` is a panel, not a dialog: Shell seats it in
the reader's column (`#panes.with-house`), or under the page below 1024px, and the page stays open to write in. One
finding at a time, its words lit up in the editor (a ProseMirror decoration, never a change to the text), two answers and
"Later". `page.ts` holds a finding by its exact words, not its offset, and finds them again each time, because the writer
edits while going through them; a finding whose words are gone is passed over. `applyFix()` makes the three one-press
fixes (a bracketed note out, a contraction in full, a filter-word cut) through the same path as Find and Replace, so in
Suggest mode the change becomes a suggestion; its Undo refuses if the chapter has changed since. A contraction is only
spelled out where that is certain: a question or an "I can't" that would need new word order is left to the writer.
`Tell.tsx` is what the writer tells her, as sentences with blanks, written to the same `meta.houseEditor` lists as before.
`Counts.tsx` is a closed section of Insights that reads the book only when it is opened.

What she does today needs no training. The runner for a trained model is here too, but no model is trained or published, so
nothing of it is reachable.

- `text.ts` reads a chapter: markup, headings and container marks are blanked **in place**, so every offset is an
  offset in the stored text. Speech is found by double marks, or by single marks where the book uses more of those.
  `scenesOf()` splits a section on `SCENE_BREAK_BLOCK_RE` matching `olSceneSplits` (`at` indices align with
  `section.sceneCards[].at`), and `fencedRanges()` locates `::: verse`, `::: letter`, `::: poem`, `::: refrain` and
  `::: song` blocks.
- `rules.ts`, `continuity.ts` and `cut.ts` are pure: sections, Covenant names and writer marks in, flags and counts out.
  Where a rule cannot tell, it says nothing. Every flag carries `basis` (rule name/version, Covenant entry ids and
  content hashes when relied on, and optional model revision for future trained skills).
  - *Repeats*: the longest phrase of 3 to 8 words, in narration, twice within 5,000 words (three times for three
    words, or with only two that carry meaning), with at least two words that carry meaning. Names, speech tags ("cried
    the king") and what a thing is called ("the tide table") are left out, and so is what the story is about: a place ("the
    shore of the lake"), a person ("the lady with the black hood"), a pair, an hour. In English a phrase is quoted from a word
    that can open it to one that can close it. *Openers*: the same three first words in ten sentences or more, and at
    least one for every 2,000 words.
  - *Filter words*: a pronoun or a name, then "saw", "heard", "felt" and the like, then what was perceived. Not in
    speech. For the exact shape *Name or pronoun + saw/noticed/realised + "that" + a full clause*, outside speech and
    without markup, `cut.ts` offers a cut (only where the name is one word, titled, or in the Covenant: "Perhaps Nora saw that …"
    would lose its "Perhaps"), shown before and after; the change is made only when the writer presses "Use this". A lone filter word is counted, not raised: `pick()` shows one when it has a cut, when the
    trained check agrees, or when at least three (`GATHER`) stand within 1,500 characters. Left alone altogether: seeing the
    sentence hangs on ("when she saw the door open"), a crowd, and speech about to be told ("heard a voice say").
  - *Voice*: only paragraphs whose text names the speaker beside the speech. The habit measured is contracting
    ("don't") against not contracting; it takes 12 chances to call it one, and nine in ten one way. Writer voice notes
    (`meta.houseEditor.voiceNotes`) let the writer set always/never shortens words (winning over the measured habit,
    with no 12-chance minimum) and words a character would never say.
  - *Secrets, injuries, objects and gone characters*: writer-marked places (whole chapter, exact words, or never) in
    `meta.houseEditor`. Secrets ask about early speech or thought; injuries ask about upper-limb ("both hands",
    "two-handed", "both arms") or lower-limb (ran, sprinted, jumped, leapt, climbed, kicked) actions while hurt; objects
    ask about holding/drawing/wearing/pocketing while gone (same clause) and forbidden names anywhere; gone marks ask
    about acting or speaking after leaving (silent on memories, dreams, ghosts, pluperfect "had + past", and mere
    mentions). Injuries and objects exclude *not, never, could not, if, would, had* before the verb. Lost marked quotes
    are reported rather than guessed.
  - *Body beats*: small physical beats (nodded, shrugged, sighed, smiled, frowned, swallowed, blinked, let out a breath,
    and the like) with a person as subject in narration, more than 5 times in 5,000 words, flagged on the latest place.
  - *Scene openings*: three or more consecutive scenes whose first sentence opens on weather, sky or light as subject
    or after "it was", one flag on the third.
  - *Leftovers*: bracketed notes (`[TK]`, `[TODO …]`, `[TBD]`, `[INSERT …]`, `[author note: …]`, `[note: …]`),
    narration paragraphs starting with `Timeline:`, `Continuity:`, `Backstory:`, `Canon:`, and cast-sheet lines shaped
    *Name, 35 — role*. Never auto-deleted.
  - *Doubled passages*: two paragraphs within 8 of each other, each > 85 chars and > 12 distinct 5+ letter words with
    > 48% overlap, leaving out verse, letters, refrains and blockquotes.
  - *Meeting twice*: two Covenant characters in the same sentence as "had never met", "introduced himself/herself/themselves
    to", or "shook hands for the first time" after both already acted or spoke in an earlier scene.
  - *The clock*: a chapter opening on a date line earlier than the preceding chapter's date line, or night falling then
    noon / high sun inside one scene with no new-day or look-back words between them.
  - *Described again*: the same physical trait (eye colour, hair, height, scar, age in years) directly beside the same
    Covenant character's name in 3+ chapters, flagged once on the latest.
  - *Counts tables (never flags)*: filter counts, named speaker voices, scene pacing (words, dialogue share via
    `insDialogueText`, and `section.sceneCards[].tags` matched by `at`), and Who is where (Covenant characters × chapters).
  - Everything but repeats is English only (`reads()`); Korean keeps repeats; Japanese, Chinese and Thai are not read at all.
- `pick()` shows ten at most in fixed priority order (`leftover`, `secret`, `object`, `injury`, `gone`, `position`,
  `met`, `clock`, `doubled`, `voice`, `opening`, `beat`, `described`, `opener`, `repeat`, `pacing`, `filter`), and no
  kind crowds out the rest. Flags confirmed by both a rule and a trained check (`confirmed: true`, second opinion) rank
  first within their kind; single-source flags rank below.
- Part 2 reading engine (`events.ts`, `sceneCache.ts`, `ledger.ts`, `engine.ts`): cuts each section into scenes with
  `scenesOf()`, fingerprints each scene as SHA-256 of its text, the Covenant character names/aliases found in that
  scene, and the reader version (`<revision>:fmt<version>`), and caches scene-relative `SceneReading` records in
  IndexedDB `beuk-house-editor` keyed by `(bookId, fp)`. The cache is rebuildable, prunes stale fingerprints after a
  full pass, ignores storage refusal, and is cleared for a book when `forgetBook()` removes that book from the device
  (`studio/src/book/store.ts`). Reading sits behind one `SceneReader` interface (no model yet; tested with fakes) and
  yields between scenes so it never blocks the page. On any change, `replayLedger()` replays all scenes' events in book
  order from the start (only `now` changes state, plus `earlier` for `hurt` and `has` alone; `only said` never does;
  `person: null` events and mostly-`backstory` scenes are skipped; names match as whole words with matching capitals
  via `whoIs()`). All model-backed checks (`object`, `injury`, `position`, `secret`, `voice`, `pacing`, `opening`,
  `filter`) sit behind per-check switches (`DEFAULT_CHECKS`), all `false` by default; with every switch off,
  `readBookWithEngine()` returns Part 1's exact `read()` report.
- Part 3 on-device model runner (`studio/src/houseEditor/model/`, `ModelPanel.tsx`, `studio/scripts/house-editor-model.manifest.json`,
  `fetch-house-editor-model.mjs`, `make-house-editor-manifest.mjs`): copies dictation's same-origin download and worker
  pattern without modifying dictation. The committed manifest is empty (no revision, no files, every check `false`);
  while empty, no download button, no worker, no network request, and no mention of a model appear in the interface.
  With a filled manifest, `model/manifest.ts` downloads and SHA-256-verifies weights strictly from same-origin
  `/studio/house-editor-model/<revision>/` into Cache API bucket `beuk-house-editor-model-<revision>` (marker
  `beuk.houseEditorModel.v1` in `localStorage`) and can remove them cleanly; `model/card.ts` reads label orders from
  the card JSON and refuses rehearsal models or unknown labels; `model/offsets.ts` rebuilds UTF-16 character offsets
  from ModernBERT GPT-2 byte-level tokens (snapping split multi-byte characters/emoji to whole code points) and pads
  inputs to a multiple of 8 up to 512 tokens; `model/worker.ts` (excluded from offline precache by `worker-*.js`) runs
  WebGPU first and falls back to single-threaded WASM in a fresh worker on failure (`model/client.ts`). Weights are
  git-ignored (`/studio/public/house-editor-model/`) and never committed; protected-file diffs are documented in
  `studio/src/houseEditor/WIRING.md`.
- A dismissal is held under the flag's `key`, which names what was put away and is never an offset: a doubled paragraph, a
  row of like openings, a clock slip or a slow stretch stays put away after the chapter is edited above it.
- `marks.ts` reads what the writer told her out of `meta.houseEditor` (`toldFrom`) and makes the book she reads (`bookFor`).
  It knows no Yjs and no editor, so the exam runner reads a book by the same code.
- `store.ts` keeps dismissals (with optional `reason`: `meant`/`voice`/`fixed`, `basis`, and date `at`), secrets, voice
  notes, injuries, objects and gone marks in `meta.houseEditor` (docs/book-format.md): no table, no account, and they
  work in a book that lives on the device only. "It's fine" is one press; "Never ask about … again" is offered only after it
  (never auto-silencing). Since 2026-12-29 the screen asks for no reason and shows no `basis`; both are still kept and read
  where a book has them. Device-local "In all my books, on this device" dismissals
  for `repeat`, `opener`, `filter` and `beat` live in `localStorage` under `beuk.houseEditor.always.v1` (read
  defensively). `restoreDoc` carries the current `meta.houseEditor` over a History restore. Read-only Agora members
  (viewers and reviewers) see flags and marks with no writing controls.
- The exam (`tools/house-editor/`): `exam.ts` reads a clean and a planted backup and writes every flag of the six kinds of
  mistake. `exam-book.ts <folder>` takes a book as plain files (`book.md`, `people.csv`, `marks.csv`, `plants.csv`,
  `traps.csv`), makes both copies, tells her the marks, and marks her against the bar she ships at: 7 of 10 flags right, at
  most one wrong flag in 10,000 clean words, half the planted mistakes found. The exam books are never committed. **She has
  not sat it yet**: no accuracy is claimed anywhere until she has.
- Measured on four finished novels in `tests/fixtures/books/real` (~430,000 words), 2026-12-26: `beat`, `opening`, `leftover`,
  `doubled`, `met`, `clock` and `described` raise nothing. Repeats fell from about 340 to 59 and filter words from about 200
  to 18 with the rules above. With true marks on two of them (deaths, wounds, lost things, a secret) `gone`, `injury`,
  `object` and `secret` also raise nothing; with the deaths and the secret marked too early on purpose they raise 794 and
  6. That checks noise, not whether she finds real slips. The longest (68 chapters, ~229,500 words) is read in 1.3 s or less.
  Known-answer cases are pinned in `studio/test/house-editor-trial.test.ts` and `studio/test/house-editor-part1.test.ts`.

## Studio: one chapter's settings on every chapter (2.0)

V, 2026-11-24: "do we have the option to allow chapter plate or backdrop
to be applied across all the chapters?" (there was none: each is set one
chapter at a time), then "add the backdrop on every chapter option - also
check wherever bulk applications are necessary or helpful - we should
provide that option." That is all he said. Every choice below was made in
the session that built it and is his to overturn.

It is the 2.0 layer's (`studio/src/chapters/everych.ts` and
`EveryChapter.tsx`, placed by `studio/src/editor/EditorMeta.tsx`, styled in
`studio/src/styles/pictures.css`). `client/index.html` gains only the
words (`BEUK:everychapter`). The book format is unchanged: every value
written is one a chapter's own settings already write. No export makes a
different file from the same book.

**What the writer sees.** At the end of a chapter's settings, after the
art rows, a quiet button: "Use on every chapter…". It opens a dialog,
"Use this chapter's settings on every chapter", with one checkbox row per
setting, none ticked:

| Row | What is copied | Offered when | Reaches |
|---|---|---|---|
| Chapter backdrop | `backdropId` and `backdropStrength`, together | always | every other chapter |
| Drop cap | `dropCap`, on or off | always | every other chapter |
| Small-caps lead-in | `smallCaps`, on or off | always | every other chapter |
| Plate fit | `plateFit`, fill, whole or across | this chapter has a plate | other chapters that have a plate |

Each row says this chapter's value in words (the picture's name and its
strength, "No backdrop", "On", "Off", "Fill the page") and the exact
number of other chapters that would change ("Other chapters that would
change: 3 of 4", or "Every other chapter already has this."). Both are the
checkbox's accessible description. The counts are read from the book as it
stands, and read again if the book changes while the dialog is open. The
action is disabled until a row is ticked. Cancel, Escape and a click
outside change nothing, and focus returns to the button.

**Every chapter** is every section the chapter settings show these rows
for (1.0's `syncEditor`): a body section that is not a Part. A prologue or
an interlude is one. A chapter left out of the export is one: it is still
a chapter of the book. Front matter, back matter and Part dividers are
never changed, though they store the same keys. The dialog says this in
one line.

**What is compared** is what the settings show, as 1.0 reads a section
(`normalizeSection`, `plateFitOf`, `backdropImage`): the drop cap and the
lead-in are on unless the section says `false`; a fit that is not `whole`
is `fill`; a strength outside `BACKDROP_STRENGTHS` is `whisper`; a picture
id that is not in the book's library is no picture (so an id that names
nothing is never copied, and a chapter holding one "has no plate"). A
chapter is changed only when what it shows differs, and then only the keys
that differ are set. With no backdrop on the first chapter the others lose
their picture and keep the strength they stored.

**One transaction.** `applyToEvery` reads the book, takes a History
snapshot of it as it stands (auto kind `chapterop`, as `chopRun` takes
before a delete or a merge; it carries no `chop` record, so History names
it "Before a chapter change", and it counts among the five such snapshots
1.0 keeps), and writes History and then the changed keys in one Y
transaction. History is written first because packing it is the one step
that can fail: if it does, nothing has been written, and the message says
so with the error. When nothing differs nothing is written and no snapshot
is taken; the message says nothing was changed. No chapter's text is read
for the counts, and none is written.

**The way back: what is true, and nothing more.** The editor's own undo
(Ctrl+Z) covers the open chapter's text only; it never covered chapter
settings, and it does not cover this. Two things do:

- The message that follows ("Other chapters changed. Chapter backdrop: 3
  · Drop cap: 2") carries Undo for as long as 1.0's own Undo messages stay
  (`CHOP_TOAST_MS`, ten seconds; it waits while pointed at or focused).
  `undoEvery` puts back the exact value every changed key had (a key the
  chapter did not store is removed again) in one Y transaction and removes
  the spent snapshot. A chapter where a written key was changed again
  since, or that is gone, is left as it is, whole; the message then says
  how many were left and names the snapshot, which is kept. The record is
  held in memory: it is gone with the page, and a whole other book
  arriving takes the message down.
- The snapshot in History. Restoring from it (one chapter, or the whole
  book) is History's own restore: it also brings back the text as it was
  then. The dialog says so.

**A Spread backdrop.** `spread` is one of four strengths and needs
nothing else to be valid: 1.0 keeps any strength on any body section
(`normalizeSection`), the strength picker offers Spread on every chapter
with a backdrop, and `backdropLayerHtml` draws `bd-spread` with or without
a plate. So copying it cannot make a state a writer could not already make
by hand, one chapter at a time. What it can do is put a picture beside a
plate it was not painted for: a plate faces its chapter's opening page in
print (`isPairedSpread`), and the sample's chapters each carry a pair, the
two halves of one painting. When chapters with a plate would get the
copied backdrop the row says how many, and that the plate and the
backdrop will be side by side. Nothing is refused.

**Not offered, on purpose.** The chapter's number, title, subtitle and
running head, the plate picture and its alt text: each describes one
chapter, and the same value on every chapter is never what a writer means
(one plate picture before every chapter can be done, by hand, and is not
made easy here). Scene pictures belong to one break in one chapter's text.
Whether a section is included in the export is not a chapter setting and
is not here either.

**Rows are data.** `ROWS` in `everych.ts` is the list: a row is its label
key, the section keys it may write, `offered`, `reaches`, `patch` and
`said`, and optionally the words of its count line (`counted`, for a row
that does not reach every chapter) and one more line of its own (`note`).
The dialog, the counts, the write and the Undo are driven from it, and
`EveryChapter.tsx` names no row. One more shared setting is one more entry
there, plus its id in `RowId`. Poem Mode itself is not a row: whether a
chapter is a poem is not offered for copying.

**Poems.** Poem Mode (above) came to main the same day, on its own branch,
and the two met in the merge. A chapter whose `mode` is `verse` takes no
drop cap and no lead-in, its settings do not show those two switches, and
Poem Mode leaves what they store as it is. So the drop cap and lead-in
rows are not offered when the chapter copied from is a poem, and they
never write to a poem (`isPoem` in `everych.ts`; `mode` is read, never
written). The backdrop and the plate fit, which a poem does show, go to a
poem as to any chapter. When a row leaves a poem out its count is of the
chapters that are not poems, and its line says so (`everych.proseCount`,
`everych.proseSame`, `everych.proseNone`); a book with no poem reads as it
did before. A row's `spared` is how many other chapters it leaves out (not `left`: the studio's look guard reads that name as a physical CSS side).

**Words.** 26 keys in `client/index.html` (`EVERYCHAPTER_STRINGS`,
`everych.*`). Every count stands after a colon, so no key needs a plural
form in any language. English is the source; the 12 other languages are
drafts awaiting V's sign-off, listed in `docs/strings-pending-signoff.md`
section 5. The rows' names and values are the chapter settings' own keys,
but for "Plate fit" (`everych.plateFit`): the settings' own label there is
"Fit", which says enough only under the plate row.

**Tests.** `studio/test/every-chapter.test.tsx`: which sections are
chapters; each row's count on a book with mixed settings, and that the
count is the number of chapters the write then changes (from each of five
chapters, every row); the write compared section by section, key by key,
with every text byte for byte; the Part, front matter and back matter
unmoved though they store the same keys; the fit only where a plate is; a
row not picked changing nothing; one update per write and per Undo; the
snapshot; a failed write changing nothing; Undo whole, Undo with a chapter
changed since, with a chapter deleted, and on a book that is gone; the
dialog (unticked, disabled, named and described, Escape, Cancel, a click
outside, focus back on the button, the messages); poems (the two rows
never reach one and are not offered from one, the counts leave poems out
and still equal what the write changes, the count line names poems only
when one is left out); the 26 keys in 13 packs and their place in the
sign-off list. In Chromium, `studio/e2e/book.mjs`
`E2E_ONLY=everyChapter` on the production build under the served policy:
on the Lantern Coast a picture is uploaded as one chapter's backdrop and
set to Spread, another chapter's plate is taken away, the dialog is opened
and used by keyboard, every chapter's stored backdrop is read back from
the exported book with nothing else moved, the preview is turned to the
opening of another chapter and of the chapter with no plate, the Print
Interior View is turned from first spread to last (four openings with the
backdrop beside their plate, one with it and no plate), and a second use
is undone from its message, the exported book then identical to the one
before it, History included. Then one chapter is made a poem by its own P
button: its settings show no drop cap or lead-in switch, the dialog opened
from it offers neither row, and a use of the drop cap from another chapter
says "3 of 3. Poems are left as they are.", turns the drop cap off in the
three chapters that are not poems, and leaves the poem's section exactly
as it was, every key and its text.

**Not verified.** Firefox and Safari (neither is installed on the bench).
What a screen reader speaks: the names and descriptions are checked as
attributes, not heard. An EPUB or a print PDF built from a book after the
copy: no export code changed and every value written is one a chapter's
own settings write, but none was built and inspected for this. The dialog
on a phone-width screen. Two tabs writing at once. The time the snapshot
takes on a very long book (it is the same whole-book read a chapter delete
makes). The 12 translations are drafts no native speaker has read.

**Help.** No guide in `content/help/guides` describes setting a chapter's
plate or backdrop (the three that name them speak of removing a picture,
of empty pages and of bleed), so none was changed.

### Remove from every chapter (2026-12-01)

V, 2026-12-01: "We also need the option to remove from all chapters ->
what we apply 'use on all chapters.'" Beside "Use on every chapter…" a
second quiet button, "Remove from every chapter…", opens its own dialog
(`removalPlan` and `removeFromEvery` in `everych.ts`; the button and
dialog in `EveryChapter.tsx`).

**What it removes.** Each row of `ROWS` that has a "none" carries a
`removal` (what a chapter that has the setting shows, the keys that take
it away, and the dialog's question):

| Row | A chapter has it when | Removing it writes |
|---|---|---|
| Chapter backdrop | its `backdropId` is a picture of the library | `backdropId: null` |
| Drop cap | `dropCap` is not `false` (not stored reads as on) | `dropCap: false` |
| Small-caps lead-in | `smallCaps` is not `false` | `smallCaps: false` |

The plate fit is not offered: it has no "none" (every plate has a fit,
"fill" when none is stored). The plate picture itself is not something
"Use" copies, so it is not here either.

**A chapter's own setting goes, whatever it is.** Removing the backdrop
removes each chapter's backdrop, the same picture as the others' or its
own: that is what "remove from every chapter" says, and the question says
it before anything is done ("Each loses its own backdrop, whatever picture
it is; the pictures stay in the book"). The strength each chapter stored
stays, as "No backdrop" in the chapter's own settings leaves it (and as
the copy leaves it when the first chapter has no backdrop); it shows only
with a picture. A picture id that names nothing is no backdrop: not
counted, not touched. Pictures never leave the library.

**Scope** is the copy's, with one difference: the open chapter is
included (there is no chapter copied from). Every body section that is
not a Part, chapters left out of the export too; Parts, front and back
matter keep what they store. The drop cap and lead-in never reach a poem
(Poem Mode leaves what they store as it is), and the dialog says "Poems
are left as they are." when a poem is left out.

**The dialog.** One radio row per setting, none chosen when it opens,
each described by "Chapters that have it now: n of total"; a setting no
chapter has cannot be chosen and says "No chapter has it now." Choosing
one shows its question ("Remove the backdrop from every chapter? Chapters
with a backdrop now: 3 of 5. …"); the action is disabled until a setting
is chosen. Cancel, Escape and a click outside change nothing. The question
keeps the count after a colon rather than "from all 5 chapters?", which
would need a plural form in Polish, Russian and Arabic.

**The button** is `aria-disabled` (not `disabled`), with the reason as
its tooltip, while no chapter has any of the three ("No chapter has a
backdrop, a drop cap or a small-caps lead-in to remove.") or a chapter's
text has not arrived: it stays in the Tab order so the reason can be
reached on keyboard focus, as the chapter menu's refused items. Its state
follows the book: the component listens to the sections' own keys while
the settings are shown (typing in a chapter's text does not reach it).

**One transaction, one Undo.** `removeFromEvery` is `applyToEvery`'s
write: the "Before a chapter change" snapshot and the keys in one Y
transaction, History first; nothing written when no chapter has it. It
returns the same record, so the message's Undo is `undoEvery` (every key
back exactly, a key a chapter did not store removed again, the spent
snapshot removed). A use and a removal share the one Undo message: the
later replaces the earlier.

**Words.** 15 keys, `everych.rm*`, in `EVERYCHAPTER_STRINGS` and, for
Hindi and Marathi, in `BEUK:ui-hi-mr`. English is Claude's, for V to
confirm; the 14 others are unsigned drafts in
`docs/strings-pending-signoff.md` section 31.

**Tests.** `studio/test/every-chapter-remove.test.tsx`: Use on every
chapter, then Remove from every chapter, for each of the three, leaves
every chapter with none and one Undo puts each back as Use left it, the
words unchanged throughout (a sha256 of every section's id, title,
subtitle and text before and after each step); each chapter's own
different backdrop removed and its strength kept; an id that names
nothing left; the drop cap and lead-in stored as off where they were not
stored, and Undo removing the key again; poems left and not counted; the
plate fit not offered; nothing written when no chapter has it; the
snapshot; a failed History write changing nothing; the button (beside
the copy's, disabled with its reason, still focusable, opening nothing,
enabled again when a chapter gets one); the dialog (nothing chosen,
Cancel, a setting no chapter has, the question, the message and its
Undo, a failure). `studio/test/every-chapter.test.tsx` holds the 41
`everych.*` keys in every pack and the sign-off list.
`studio/e2e/everych-remove-shots.mjs` takes the screenshots on the built
studio (1280 and 390 px, Paper and Candlelight) and, on The Lantern
Coast, uses the removal, reads the exported book back (no chapter with a
backdrop, every section's words unchanged, the Part, front and back
matter untouched) and undoes it.

**Not verified.** Firefox and Safari. What a screen reader speaks. The
14 translations are drafts no native speaker has read.

## Studio: Scrivenings, the book as one page (2.0, 2026-12-22)

`studio/src/scrivenings/`. The switch (`#btnScrivenings`, in the toolbar's last group beside Zen; above the page for
a circle's read-only member, who has no toolbar) is a device setting, `beuk.scrivenings.v1`; nothing is written to
the book.

- **One editor.** The open chapter is the Desk's ordinary editor, in its place in the run; every other body chapter
  is drawn once by `pageDom.ts` with the same schema and the same markup, and no editor. Suggest mode, comments, an
  Agora member's read-only state, scene cards, the streak and everything that asks `activeEditor()` depend on there
  being one. A live editor per chapter was drafted on 2026-12-07 and not used for that reason.
- **What is on the page** (`runRows`): body sections in book order. A Part is its name; generated pages are left out.
- **Moving between chapters** (`useRunMoves`): a click opens the chapter with the caret at the clicked point and the
  page held still, which works because a drawn chapter and an edited one have the same height; the browser check
  compared both for every chapter it opened. Up and Down cross a chapter's edge only from its first or last line.
- **Redrawing**: a drawn chapter follows its own text (another tab, a circle, Find & Replace) through `watchBook`.
- **Measured** (headless Chromium, 4 cores): The Three Musketeers (79 sections, 1.29 M characters) turns on in 514
  ms, and typing to paint is 17 ms p50, 23 ms p95 with the 67 other pages on screen.
- **Zen** shows the open chapter alone. Its column rules (`environment.css`) had named `#panelContent > .desk`, which
  the split view's two wrappers broke, so `#manuscript` no longer scrolled inside itself; they now name the wrappers.

## Studio: research files in the side pane (2.0, 2026-12-22)

`FilesRefTab` in `studio/src/revision/SplitReferencePane.tsx`: the Notebook's own `RsView` (exported, with an `id`
so both can stand on the page) over the files `readResearch` gives, chosen from a list. The tab is there only while
the book has research files; the device remembers the tab, so a book without any opens the pane on its first tab.
Nothing is written. Headless Chromium has no PDF viewer: there a PDF was checked to its frame, not to its pages.

## Studio: the one-click audiobook (2.0, 2026-12-28)

`studio/src/audiobook/`, in Export's group "Audiobook" (`#audiobookSec`, `AudiobookSection.tsx`). One button makes the
whole book on the writer's own device: one MP3 per section, the credits, a retail sample, one zip. Nothing is sent
anywhere, and nothing is fetched before the button is pressed. Books in English only, and the screen says so.

**From book to files**

| Step | Where |
|---|---|
| What is read, in what order, under which file name; the credits and the sample | `plan.ts`: 1.0's own ACX plan (`exportRun`), with the credits' narrator set to "computer-made voices" for that one call. There is no second plan |
| Who says what | `reader.ts` (types in `types.ts`), run in a worker of its own (`bookreader.ts`, called by `reading.ts`) when the group is opened, not when Export is. The script is kept on the device under a key made of the text and of the worker's own built file name, so the same book is read once, and a better reader reads it again. If the worker cannot start, the screen says so; the book is never read on the page instead. The writer's corrections are laid over the script (`maker.ts`, `layOut`), never written into it |
| What the reader could not tell | People whose sex the text does not say are asked about before the button (woman, man, girl, boy: `BookRow.kind`). An unsure line offers the guess, the few who speak within eight lines, and the narrator; everyone else is behind one menu, at whose end the writer can add someone the reader did not find (`BookRow.added`). Unsure lines in one paragraph with one guess are one question. A guess too weak to cast (`Line.faint`) is the narrator's, told plainly (a whisper or a shout stays), until the writer picks; those lines come first, under "Who says this?". Unsure lines that do have a voice are apart, under the quieter "Lines worth a check". Someone with only faint lines gets no voice and is not in the voice list, but can be picked. The button waits for none of it. What a piece is kept under names the voice that spoke it, so a pick makes that line again and no other; and a voice once given stays put when the pick brings one more person into the cast (`casting.ts`), in a crowd that shares voices too |
| Which voice for whom | `casting.ts`: by sex and age, the people with most lines first, each as far as can be from those already chosen and from the narrator. A choice made once is kept (`beuk-audiobook`, per book), so the cast holds when the book changes |
| Lines cut into pieces, each with a key | `pieces.ts`. The key is a hash of the engine's version (model commit, packing, number of steps), the words as spoken, the voice and the seed. Nothing else decides the sound, so a changed line or a changed voice records only its own pieces |
| Speaking | `voice/`: one interface (`voice/engine.ts`), one engine behind it (`voice/first/`). Nothing outside `voice/first/` may name the engine (`test/audiobook-maker.test.ts`, "the seams") |
| Trimming, levelling, joining, the MP3, the measuring | `sound.ts`, `master.ts`, `mp3.ts`, in a worker of its own (`sounddesk.ts`) |
| Stop, close the tab, carry on | `maker.ts` over `store.ts` (IndexedDB `beuk-audiobook`: takes, files, books, scripts). A take is kept the moment it is spoken |

**The voices.** Supertonic 3, commit `3cadd1ee6394adea1bd021217a0e650ede09a323`, four ONNX models run by ONNX Runtime Web
1.31.1 (MIT) on the CPU, one thread a worker, several workers. Beuk's pages stay not cross-origin isolated.
`studio/scripts/audiobook-voices.manifest.json` pins every file by size and SHA-256. The image's build runs `npm run
audiobook-voices` (`fetch-audiobook-voices.mjs`): it fetches the originals at that commit, checks them, stores their
weights in 16 bits instead of 32 (`pack-voice-model.mjs`, 398 MB to 198 MB), and checks the result again. The studio
serves them at `/studio/audiobook-voices/3cadd1e-1/`, for a year. **A new model or a new packing needs a new
`basePath` and `cacheKey`.** The browser checks every SHA-256 again before it keeps a file (`voice/files.ts`).

- *What 16 bits cost*: 340 words read aloud and written down again by a speech checker: 20 words off, against 21 with the
  original weights; the spectrum differs by 0.3 dB on average.
- *Steps* (`STEPS`, `FINE_STEPS` in `voice/first/index.ts`): 5 by default, 8 for the writer's "Finer sound", off until
  chosen, beside the cast. Of 340 words the checker had 25 wrong at 5 steps, 22 at 8, 43 at 3. The number of steps is
  in every key, so one book never holds both.
- *Speed* (headless Chromium, 4 shared cores, seconds of speech made in a second): 1.17 with one worker, 2.13 with two,
  2.67 with three, at 1.3, 1.9 and 2.9 GB for the page at its highest; at 8 steps 0.75 and 1.27, so 1.56 to 1.67 times as
  long (`fineCost`, 1.6). Every run gave the same sound, sample for sample in its first line, however many workers. So
  `workersFor` takes half the cores, at most four, and never more than 40% of the memory the browser reports at 1 GB a
  worker: three at most where it says 8 GB, one where the browser does not say (Firefox, Safari), one on a phone. The screen
  gives no time until this device has been timed: the first lines are the timing, and the result is kept.
- *Twenty-three voices* from the model's ten: some are a mix of two (a voice is a list of numbers, so halfway between
  two is a third person), some are made smaller or bigger by playing them back at another rate, with the pace put right
  (`resample.ts`). 74 candidates each read the same 50 words; the 23 kept lose at most two words more than the best of
  them. `place` in `voices.ts` is where a voice lies by its measured pitch and colour, which is what casting keeps apart.
- *Very short lines.* "said Mara", "No.", "Why?" are spoken alone. All 23 voices read ten such pieces with three seeds each: of 690 none
  came out silent, and the checker heard 12 wrong. Speaking the piece beside another sentence and cutting it out at the
  pause was tried, as other engines need it, and is worse here (90 takes, three voices): 16 heard wrong with the sentence
  before it and 16 with it after, against 11 alone; in 27 and 11 of them there was no pause to cut at; and the pieces came
  out no shorter. A voice asked to speak faster than its own pace did give silence for "No." and "Why?", so no voice has a
  pace above 1.
- *Words swallowed, and what stops it* (2026-12-28). Asked for a piece that is mostly stops ("Seven. Eight. Nine.", "No, no,
  no.", "Yes. I do."), the engine gives it too little time and leaves words out: silence where the word should be. Measured on
  360 lines of our own in nine kinds, every voice, two seeds each, heard by Whisper base.en outside the product; a word counts
  only when nothing stands in its place. Four things were tried on takes that had lost a word: another seed still lost it in 22 of
  36, 8 steps in 30 of 36, a fifth more time in 6 of 36, and short sentences spoken alone with a fifth more time in 6 of 48.
  More time than that gained nothing (lists only: 7 of 219 at 1.2, 6 at 1.35, 5 at 1.5). So:
  - `pieces.ts`: a sentence of three words or fewer is a piece of its own; longer ones still go together.
  - `moreTime` in `voice/first/text.ts`: a fifth more time where the parts between two stops have nine letters or fewer on
    average, less up to fourteen, none from there on.
  - `voice/heard.ts` and `speaker.ts`: every piece must sound for 0.08 s a syllable (least seen in a whole piece: 0.085). If
    not, three more seeds are tried, always the same, each with more time. If none is long enough, the fullest is kept, marked
    `thin`, and the screen lists it under "Lines to listen to" until the writer says it is right or records it again.

  On 360 takes of fresh lines, not used while tuning: 49 with a word missing before, 6 after (the product's own code in
  Chromium). Of the 320 that are hard on purpose, 47 before; the 40 plain ones had 2 before and none after. Some of the rest is the listener: it
  writes no stutter ("They — they are gone") and hears "Ha, ha, ha" as it likes. On 180 short, stop-filled lines out of
  three novels (the same rule run outside the browser): 9 before, 4 after, of which three are names or French it could not spell. The hard lines run 4% longer.

  **What the check cannot do.** Single words starved of time on purpose (120 takes): it caught all 102 the listener heard
  nothing of. But one word gone from a list said in one piece ("Oh, oh, oh.") is not seen by it: over the old takes
  no measure of the sound alone told such a take from a whole one well enough to show a writer (voice per syllable, pauses,
  silence at the end: at best 76 pairs in 100 put the right way round, where a coin gets 50). The dictation model (Whisper Base on the device) was measured as a second
  listener: 3 to 6 s for each such piece on this machine and 750 MB more memory, for 550 to 800 list-like sentences in 100,000 words of
  Dumas; and it misheard good lines too. Not built.

**How names are said.** The voices spell their way through a name, and get many wrong ("Siobhan", "Ines"). Three things decide
it, first one first (`names.ts`, used by `pieces.ts`):

1. The writer's own spelling, from the book's one pronunciation guide (`state.audio.pron`, written with `acxSetPron`): the same list
   the audio script shows and exports. The group "Names" (`#abNames`) lists the names of the book with a box, "Say it like this", and
   a button that says the name in the narrator's voice. A capitalised word there matches itself and its all-capitals form
   only, so a spelling for May leaves "may" alone. `forVoice` turns a spelling made for people ("shi-VAWN") into one the voices read.
2. `tricky.ts`, 115 names with a spelling that was measured, shown in the box as what Beuk uses.
3. The name as it is written.

A changed spelling changes the words as spoken, so only the pieces with that name are recorded again.

*How the list was measured* (2026-12-28, tools outside the repository). 214 names, each with the sounds an English
reader would accept, said as written and in one to eight respellings, two to four rounds, by four voices; a phoneme recogniser (wav2vec2, trained on phonemes, not on words) wrote
down what it heard, and the distance to the accepted sounds was counted. A name is on the list only if the written form was plainly wrong
and a respelling plainly better. 106 of the 115 were then checked with six other voices, another sentence and another seed: of 636 readings,
116 were close (a quarter of the sounds off, or fewer) as written and 489 with the spelling. The other nine got a better spelling after that check
and were measured in eight voices, not checked again on fresh ones. The recogniser mishears too, so these are its numbers, not a listener's. Names with more than one usual
way (Lucia, Lyon, Mainwaring) are left to the writer. About 40 were already fine as written. For some no spelling helped enough (Dafydd, Guillermo, Thea,
Raul, Ciara, Qing, Xiao, Elijah): they are said as before.

**The files** are measured, not assumed. Each finished MP3 is read back: its frames are walked (`readFrames`: rate,
channels, constant 192 kbps), then the browser decodes it and the decoded sound is measured. The numbers on the screen
are those. `ASK` in `sound.ts` holds the limits (ACX's published ones), `AIM` what the mastering aims for: speech
levelled to −20 dB, a limiter at −3.6 dB. No noise is ever added, so the pauses are digital silence, and the screen
says "silence" where there is no floor to give a number for. A section over 120 minutes is reported, not split.

**The MP3 encoder** is LAME 3.100 (LGPL 2.0) as WebAssembly, from wasm-media-encoders 0.7.0 (its wrapper is MIT). It is
its own file, unchanged, fetched and loaded by its own address beside the voices, with its licence and where its source
is, so it can be replaced: that is what the LGPL asks. No browser encodes MP3 by itself.

**What the voices' licence asks** (BigScience Open RAIL-M): a copy of it and a notice of what Beuk changed stand beside
the files (`LICENSE`, `NOTICE.txt`); the uses it forbids are shown, word for word, where the book is made; and every
audiobook says that its voices are computer-made, in the opening and closing credits, in every file's tags and in the
zip's `Read me.txt`. None of the three can be turned off, and `AudiobookSection` has no setting for it.

**On the device**: about 35 KB for a second of recorded speech, plus the MP3 and the zip. When a book is finished, takes
no line uses any more are removed. If the space may not be enough, the screen says so before the work starts.

**Tests.** `test/audiobook-sound.test.ts` (the arithmetic: levels, limiter, tags, frames, zip, packing),
`audiobook-maker.test.ts` (plan, cast, pieces, keys, stop and carry on, with a fake engine), `audiobook-section.test.tsx`
(what the screen says in each state), `audiobook-reader.test.ts` (the reader). `test/audiobook-reader.ts` is a small stand-in
reader for the maker's tests. The real voices are run only by `studio/e2e/audiobook.mjs`: a two-chapter book from
the button to the zip in Chromium with the real reader, people and a speaker settled by the writer, a stop, a closed tab, one changed voice, the finer sound, every file measured again by
ffmpeg, both themes at laptop and phone width. It needs the voices on disk (`npm run audiobook-voices` in `studio/`)
and is not part of CI.

**Not verified.** Firefox, Safari and any real phone. A phone gets one worker, whose page took 1.4 GB at its highest in
Chromium on a computer; whether an iPhone allows that is not known. Whether a shop accepts a file: Spotify's,
Google Play's and Kobo's own help pages take computer-made voices when they are declared (read December 2026), Audible's
do not. The 14
translations are drafts no native speaker has read.

## Gemini drops: the first pass (tools/gemini-drop)

Features V builds with Gemini in Google AI Studio arrive as a whole copy of
the repository, on an older main, with AI Studio's preview scaffolding mixed
in. Before any of a drop is ported, run

    node --import tsx tools/gemini-drop/check.mjs <drop-folder> --out report.md

It finds the drop's base and sorts every changed file: never taken (server,
auth, deploy, manifests, AI Studio's own), older than main, already on main,
or the drop's own work. It also lists empty test files, changed translations
and new dependencies. It walks the drop's page from the server's EPUB and
cover roots with the server's own walker, and names anything reached that no
list names. Its leads (new `{token:` syntax in stored text, weakened cookie
or browser safeguards) need a person. The report is where an integration
starts, not a verdict: the suites, the page self-checks and a review decide.
Details and the known answers from both 2026-12 drops: `tools/gemini-drop/README.md`.

## Import: books typed in old Indian fonts (BEUK:legacyfont)

A Word file or PDF set in Kruti Dev, Shree-Lipi or their like holds Latin codes that only look like Hindi or Marathi.
`src/legacy` reads the letters from their drawings (its README says how). This is how that reaches an author.

- **Noticing.** `legacyShare` in `client/index.html` is a cheap look at the text by font: the share of words no language
  writes. Under 0.2 nothing more happens, nothing is fetched and the file imports as it always did. At 0.2 or more the
  page starts `client/assets/legacyrescue.js` in a worker, which fetches its data (about 6 MB with the fonts, before
  compression) and decides. A file it calls `none` goes on as before.
- **Reading.** `src/legacy-import`: a .docx is rewritten in Unicode in place (body, footnotes, endnotes) and a PDF's lines are
  swapped into the pages `pdfExtract` made; then today's import runs unchanged. A word nothing is known of stands as `[…]`.
- **Refusing.** No drawing and no published table for the font (`nofont`), or fewer than 45% known words (`nowords`): a
  plain message, and the desk is left as it was. The codes are never imported.
- **Telling.** `legacyReport` adds `legacyFound`, `legacyLetter` and `legacyWord` items to the import report. The drawings shown
  beside them live in memory only, never in the book.
- **Heading test.** `pdfLayout` wants two letters side by side in a large line, which many Devanagari headings lack. A rescued
  book is read with the vowel signs allowed for. An ordinary Devanagari PDF still has the old test (not changed here).

**The final check** (`src/legacy-check`, `node tools/legacy-check.mjs <file> [--fonts dir] [--json out]`). Each letter as read,
and each rival, is set in three open fonts and compared with the drawing. It is a doubt when one rival fits better in
all three, unless the letter as read makes known words and the rival makes none. It needs no answer. It gives a
result per page (a Word file: per 300 words) and the words that do not match.

Measured 2026-12-25 on ten practice files with answers (eight made, two real; not in the repo), words of the legacy fonts:

| Converter's output | Wrong words | Caught | Right words | Wrongly flagged |
|---|---|---|---|---|
| Current, 10 files | 15 | 12 | 11,459 | 45 (0.4%) |
| Earlier versions, 13 outputs of the same files | 514 | 468 (91%) | 14,092 | 51 (0.4%) |
| of these, the two real files (3 outputs) | 87 | 74 | 1,383 | 5 |

The answers cover one page of each real file (532 and 491 words). Over the whole real files, imported in the browser, 66 of
1,509 and 21 of 3,350 words are flagged; whether those are right is not known, except on the answered pages. 62 of the 66
are the digit १, said to look like ९, shown as one row. So on a real file the share flagged can be ten times the table's.
The rules were set while looking at these files, so this is not a held-out result, and nothing is measured on whole real
books. The 12 caught in the current output were already marked unsure by the converter. It cannot see: ः against a
colon, a missing nukta dot in some faces, quotation marks, letters whose drawing is not in the file, and द्ध read as द्व (0 of 7).

After a change in `src/legacy*` run `npm run legacy` (`tests/legacy-import.test.ts` fails on a stale worker). The service
worker serves assets cache-first: once this has shipped, a change to these files also needs `BEUK_CACHE` moved on in
`client/assets/sw.js`. Not read: .doc, .rtf, .odt and HTML in such fonts, scripts other than Devanagari, sideways text.

## The old-font page: /old-fonts (2026-12-26)

`src/routes/old-fonts-page.ts` sends the page, `client/old-fonts/old-fonts.js` is its script. The reading is the studio's import
in the studio's worker file; the page only shows it. `src/legacy-import/show.ts` cuts the first part and gives each word its
place on the page.

- **Nothing leaves the device, and the browser enforces it.** The page's CSP is `connect-src 'none'`. The worker needs the
  converter's data, so it is not loaded from `/assets/` but from `/old-fonts/reader.js` (the same bytes), which carries a policy
  of its own: it may connect to `shapes.net`, `hi.lm` and `mr.lm` and to nothing else, this site included. A policy names one file
  only by its full address, so the route writes the request's Host into it. If a proxy in front changes Host, the reader says that
  it did not load.
- **Nothing heavy before it is asked for.** The page loads its script, its style and the sample (`npm run legacy` makes it, from
  `tools/legacy-import/sample.json`). The reader, its data, pdf.js and the fonts come with the first file.
- **Two passes.** A PDF of more than ten pages is read twice: ten pages first, without the final check, then the whole book. Ten
  pages or fewer, and any Word file, are read once. Cancel, another file or leaving the page ends the worker. Where the browser
  says the device has 4 GB or less, a book over 150 pages (30 at 2 GB) stops after the first ten: 200 dense pages took 1.3 GB in
  desktop Chromium. The two numbers are guesses from that one measurement, not tried on phones.
- **A hostile file.** Everything from the file is set as text (`textContent`, a canvas), never as HTML; a test reads the script for
  the ways round that. Limits: 100 MB, 1,500 pages, and the unpacked size of a .docx (`src/legacy-import/zip.ts`).
- **Saying no.** `no.<reason>.h` and `.p` in `src/i18n/site/oldfonts.json`, one pair per way to fail. Over 60% of words to check is
  "not read"; over 25% shows a warning above the text. Both numbers were set by hand on the practice files, not measured.
- **The way into the studio.** The button writes a line with the file's name and the time to localStorage `beuk.bring.v1`, then the
  file, and any font files added to it, to IndexedDB `beuk-bring`, and opens `/studio?signup&then=bring`. If either write fails, both
  are removed. `studio/src/import/bring.ts` asks once the sign-up form is closed (signed up or not), hands the file to the normal
  import and deletes the copy when that ends, however it ends, and on "no". After a day either side deletes it when it is next
  opened. No code runs while both are closed, so the copy can stay longer than a day: the page says so. 1.0's page
  (`client/index.html` on its own) does not ask. `content/legal/privacy.md`, "Books in old Indian fonts", states all of this: change
  the two together.
- **Languages.** Open in English, Hindi and Marathi: `OLD_FONTS_OPEN` in `src/routes/old-fonts-page.ts`. `/old-fonts` picks the
  visitor's language among those, `/old-fonts/<code>` is that language's own address, with `hreflang` and a line in the sitemap. The
  other 12 translations in `src/i18n/site/oldfonts.json` are parked (V, 2026-12-26): named nowhere, and `/old-fonts/<parked>` answers
  302 to `/old-fonts/en`. Adding a code to that list opens the language everywhere, provided it has every key. A new key still needs
  all 14 translations, parked ones too. The page has its own copies of the site menu's words
  (`oldfonts.nav.*`), because `site.json` is English only; a test holds the English ones equal.
- **Placing words** (`src/legacy-import/words.ts`) follows the converter's own record of which codes made which word
  (`Rescue.made`). It used to compare the two texts, and stopped the studio's import too when they differed in order.

## The invite-only door

V, 2026-12-29: Beuk behind an invitation for now, switched off later; the blog for the owner only. `src/door/door.ts` is
the one place that decides who is let in. Two switches in `door_settings` (migration 039), both off until the owner turns
them on at `/account/access`, so a deploy changes nothing by itself. No setting in `.env`, and no address in the code: the
owner is whoever has `users.is_admin`.

- **The list** (`access_list`): every account there was at the migration, every account made since, every address an
  invitation is sent to from `/account/invite`, and whatever the owner types in. Taking an address off shuts that account
  out at its next request; it can still sign in, read its own books, download them and delete itself.
- **Signing up while shut** needs a listed address (403 otherwise), and the account gets in once its address is confirmed.
  Accounts older than the moment the door was shut aren't asked, nor is anyone on a server that can't send email.
- **Three doors ask it.** `pageGate` in `src/app.ts` (every page the app serves), `GET /api/door` (the pages Caddy serves
  from disk: each `file_server` for a page has `import door` before it), and `apiGate` (writes, by cookie or by a
  connector's token; reads stay open so nobody loses their words). Agora's live socket asks too.
- **What stays open** is `OPEN_PAGES`, each with its reason. A page not named there is shut from its first day. A new page
  Caddy serves from disk needs `import door` (`tests/door.test.ts` fails without it).
- **Answers:** 200 at `/` only, 401 elsewhere signed out, 403 signed in. Never 200 at `/studio`: the studio's service
  worker keeps a good answer there as the studio. A studio already kept on a device still opens offline.
- **While shut** the sitemap lists `/`, `/privacy`, `/terms` and `/status`, and the invitation page is `noindex` at every
  address but `/`.
- **The private blog** covers the articles and their pictures (`private, no-store`). Pictures fetched before the switch can
  stay in Cloudflare's cache for up to a day, so purge `/blog/` there after switching it on. The articles' source is in
  this public repository (`content/blog/`), which the switch can't change.

## What is deliberately NOT here yet

- **Live billing** — everything is built (verified, deduplicated,
  order-safe webhooks; entitlements as data; checkout; the trial, the
  access rules, the Customer Portal and the studio plan line — see
  "Trial and one price"), but the price is not set. It activates when V
  sets the price, keys and the entitlements file; until then the
  endpoints answer 501 and everything stays open.
- **Local backup retention and backup alerting** — local backups are
  never pruned (the number to keep is undecided), and a red backup
  self-check sends no email or ping by itself. Restore still lacks the
  plan's Phase 3 items (schema gate, dry-run, atomic file swap,
  maintenance mode).
- **Warmth Phases 1 and 2** — the Made-with-Beuk gallery, template
  sharing, seasonal challenges and spotlights (Phase 1, ~100–500
  users), and a real community (Phase 2, Discourse, on its trigger).
  Phase 0 shipped in M4; the later phases wait for their triggers.
- The web client wired to this API, first-login import of local
  manuscripts, and email verification on signup — later work.
  (Password reset, change password and sign out everywhere shipped:
  see Account basics.)

## Layout

```
src/
  index.ts        entrypoint: migrate, then listen; session purge timer,
                  SIGTERM/SIGINT → graceful shutdown
  shutdown.ts     graceful shutdown sequence (requests, jobs, pool)
  ratelimit.ts    in-memory per-IP token bucket + 429 middleware
  ids.ts          UUID validation (non-UUID ids → 404)
  migrate.ts      `npm run migrate`
  app.ts          buildApp() — express app (injectable clock for tests)
  config.ts       env → config
  db.ts           Db interface, pg pool impl, migration runner
  password.ts     argon2id hash/verify
  auth.ts         sessions (hashed tokens), cookie helpers, requireAuth
  streak.ts       day math + streak computation + heartbeat repair/pause
  billing.ts      billing provider interface + Stripe (signature verify,
                  retrieve subscription/charge, checkout) — inert w/o keys
  billing-sync.ts webhook pipeline: dedupe ledger, mode check, retrieve +
                  store subscription state, attribution (no email)
  entitlements.ts entitlements file, status policy, entitlementsFor,
                  requireEntitlement (applied to no route yet)
  jobs/           M5: tools.ts (EPUBCheck/Ghostscript adapters,
                  availability gating, report parsing) · runner.ts
                  (sequential in-process worker, per-job timeout,
                  boot recovery, PDF/X output back into the archive)
                  · pdfinspect.ts (reads the converted PDF: pages, page
                  box, PDF/X declaration, font embedding, RGB left)
  press/          Beuk's own PDF/X-1a writer (PDFX_ENGINE=beuk):
                  run.ts (starts it, Ghostscript for refused pages) ·
                  child.ts (its process) · convert.ts (the file) ·
                  content.ts, image.ts, shading.ts · icc.ts · jpeg.ts,
                  jpegread.ts · pdf.ts (reader and writer)
  housekeeping/   the M3 admin surface: admin.ts (gate) · scrub.ts
                  (secret scrubber) · lock.ts (one global lock) ·
                  registry.ts (Self-checks) · packages.ts + fixtures.ts
                  (zip/EPUB structural checks + fixture packages) ·
                  backup.ts (Evidence: backup/restore) · offsite.ts
                  (backup schedule, restic off-site copy, drill) · scratch.ts
                  (Rehearse scratch DBs) · reference.ts (docs reader) ·
                  context.ts · fsutil.ts · xml.ts
  routes/         auth.ts · manuscripts.ts · streak.ts · exports.ts ·
                  billing.ts · housekeeping.ts · public.ts (M4 status +
                  public config) · founders.ts (M4) · warmth.ts (M4 pages)
                  · help.ts (H1/H2 Help pages + search API)
                  · jobs.ts (M5) · shares.ts (beta-reader links:
                  owner API + public /read reader)
  shares/         render.ts (book JSON → frozen sanitized copy) ·
                  sanitize.ts (allowlist HTML sanitizer) · reader.ts
                  (reader / 410 / 404 pages, CSP headers)
  help/           H1/H2 Help: content.ts (guides/errors/home loader +
                  checks) · render.ts (pages) · search.ts (index,
                  query, log) · codes.ts (BEUK- mapping) · status.ts
                  (live shelf status) · assets.ts (hashed css/js)
  warmth/         M4 page machinery: pages.ts (chrome, config slots,
                  Ko-fi jar) · markdown.ts (safe md→HTML for the
                  changelog/roadmap pages)
docs/             architecture.md + roadmap.md (Housekeeping Reference
                  renders these files; the public roadmap page renders
                  roadmap.md too)
tools/            PDFX_def.ps — the PDF/X-1a definition file the
                  pdfx job hands to Ghostscript (edit its ICC path);
                  the press writer reads the profile's path from it
migrations/       001 users+sessions · 002 manuscripts · 003 streaks ·
                  004 exports · 005 user plan/billing · 006 housekeeping
                  · 007 founders (M4) · 008 jobs (M5) · 009 manuscript
                  revision (optimistic concurrency) · 010 password
                  resets · 011 shares · 012 billing state (events
                  ledger, subscriptions; users.plan = display label)
                  · 013 help search (help_docs, search_log)
tests/            node:test suite (PGlite-backed)
content/help/     H1 Help content: guides/*.md, errors.json, home.json
client/           static mount point (the studio, the Help stylesheet
                  and scripts under help/, thanks/, reset/, support/)
CHANGELOG.md      the public changelog source (/changelog renders it)
docker-compose.yml · Dockerfile · Caddyfile · .env.example
```
