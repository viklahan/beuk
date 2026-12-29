# Privacy inventory — what Beuk actually stores and sends

Drafted from the code on 2026-10-25 (branch feat/legal-r6, from main
d2bcc11). This is the evidence the public /privacy and /terms pages
(content/legal/) were written from. Every row cites the file and line
that does it. **Not legal advice.** Have a lawyer review it, and update
it in the same commit as any change to what is stored.

Where this file says "no limit", the code really has no deletion rule.
That is a fact about the code, not a policy decision.

## 1. Server: database (Postgres)

| Data | What is stored | Evidence | How long |
|---|---|---|---|
| Account | email (trimmed, lower-cased), password **hash**, created_at, email_confirmed_at (when the writer opened a confirmation link; null = not confirmed) | migrations/001_users_sessions.sql:2-7, 014_account_portal.sql; src/routes/auth.ts | Until the writer deletes the account on /account ("Delete my account": current password + typed phrase; src/routes/account-portal.ts `POST /delete`, src/account/data.ts `deleteAccount`), which removes in one transaction every row the account owns (sessions, reset and confirmation links, manuscripts, series Covenants, exports and their files on disk, jobs, streak, shares with their comments and reader counts, ARC campaigns with their builds, readers and events, billing subscriptions) and the user row. Not removed: Founders' Shelf entries (no user id), admin Housekeeping records, ARC mail suppressions (hashes only, kept on purpose), billing_events (user id set null; event id kept as the webhook dedupe ledger), and a live Stripe subscription the server could not cancel (kept with user id null for the operator). When a Stripe key is configured, deletion first cancels the account's live subscriptions at Stripe immediately (src/account/plan.ts `cancelBillingForDeletedAccount`; BILLING_CANCEL_PRORATE decides whether Stripe credits unused time); without a key, or when Stripe refuses, they are left for the operator. Copies remain in backups (§6). |
| Access list (`access_list`), the invite-only door | an email address (trimmed, lower-cased; it may belong to someone with no account), how it got there ('account', 'invite' or 'owner'), added_at, invited_at. Seeded with every account's address by the migration; a new account's address and every address an invitation is sent to are added whether the door is shut or not. `door_settings` beside it holds the two switches and no personal data. | migrations/039_door.sql; src/door/door.ts; src/routes/door.ts, src/routes/invite.ts, src/routes/auth.ts | Until the owner removes it on /account/access. An account's address leaves with the account (src/account/data.ts `deleteAccount`) and follows a changed address (src/account/confirm.ts). In backups (BACKUP_TABLES) |
| Email confirmations | user_id, purpose ('signup' or 'change'), the address the link went to (for a change: the NEW address, before it is confirmed), **SHA-256 hash** of the token, expires_at (48 h), used_at | migrations/014_account_portal.sql; src/account/confirm.ts | Rows older than expiry + 7 days are deleted when the next link is made (src/account/confirm.ts `issueConfirmation`). Deleted with the account. Excluded from backups (src/housekeeping/backup.ts EXCLUDED_TABLES) |
| Password hash | argon2id, the library's default parameters. The password itself is never stored. | src/password.ts:4-7 | Replaced when the password changes (src/routes/account.ts:214) |
| Plan / billing link | users.plan (display label, default 'free'), plan_updated_at, stripe_customer_id | migrations/005_user_billing.sql:5-8 | With the account |
| Free trial | users.trial_ends_at (sign-up + TRIAL_DAYS, default 21; accounts made before migration 016 got created_at + 7 days, re-dated by migration 021 to created_at + 21 days; every account that exists when billing is first switched on gets a fresh TRIAL_DAYS from then, src/switch-on-trial.ts), users.trial_reminder_sent_at (when the one trial-ending email was accepted by the mail server; null = not sent) | migrations/016_trial.sql; src/routes/auth.ts; src/access.ts; src/trial-mail.ts | With the account; included in Download all my data whether or not billing is switched on (account.json `plan.trialEndsAt`, `plan.trialReminderSentAt`) |
| Admin flag | users.is_admin | migrations/006_housekeeping.sql:4 | With the account |
| Sessions | user_id, **SHA-256 hash** of the session token, created_at, expires_at; since migration 025 a coarse device label ("Firefox on Windows", no versions, from src/account/device.ts `deviceLabel`; the User-Agent itself is not kept) and last_seen_at (refreshed by `requireAuth` at most once every 10 minutes). No IP, no raw user agent. Listed to the writer at GET /api/account/sessions (src/routes/sessions.ts) and in security.json. | migrations/001_users_sessions.sql:9-15, 025_account_hardening.sql; src/auth.ts `createSession`, `requireAuth` | SESSION_TTL_DAYS (default 30, src/config.ts `sessionTtlDays`); expired rows are purged at boot and every SESSION_PURGE_INTERVAL_MS (default 1 h): src/index.ts:78-88, src/auth.ts:73. Sign-out deletes the row (src/auth.ts:65); "sign out everywhere" deletes all of them (src/routes/account.ts:254). |
| Two-step sign-in (optional) | user_two_step: user_id, the TOTP secret (base32, stored as it is: the server needs it to check codes), enabled_at, last_step, created_at; two_step_recovery_codes: user_id, **SHA-256 hash** of each normalized code, used_at; sign_in_challenges: user_id, **SHA-256 hash** of the 5-minute challenge token, expires_at, attempts, created_at | migrations/025_account_hardening.sql; src/twostep/store.ts; src/routes/two-step.ts; src/routes/auth.ts `/login/code` | Until two-step is turned off (`clearTwoStep` deletes the row, the codes and pending challenges) or the account is deleted; a challenge is deleted when used, after 5 wrong codes or found dead, on a password reset, a password change or "Sign out everywhere", and once expired by `purgeExpiredSessions` (src/auth.ts: at boot, then every SESSION_PURGE_INTERVAL_MS, 1 hour by default) or at the next password sign-in that needs a code. In backups (BACKUP_TABLES). security.json in the export carries only on/since/recoveryLeft. |
| Manuscripts (the shelf) | the whole book as one JSON document (text, settings, snapshot history, and what the writer told Aris, Beuk's own editor: findings put away with optional reasons/audit basis, secrets, voice notes, injuries, objects and gone marks, `meta.houseEditor`; her reading itself runs in the browser and sends nothing), title, revision, timestamps. Since migration 017 a book saved by the studio names each of its pictures ("beuk-pic:<sha256>") instead of carrying the bytes; an older doc, or one saved by an older studio, still carries them inline | migrations/002_manuscripts.sql:4-11, 009_manuscript_revision.sql:9 | Until the writer deletes it (src/routes/manuscripts.ts, DELETE) or the account goes (on delete cascade) |
| Agora circles (`agora_books`, `agora_docs`) | links an owned manuscript to a live co-writing circle (book id, manuscript id, owner id) and stores the binary Yjs state (`bytea`) of its spine and chapter body documents; mirrored back into the owner's `manuscripts.doc` after each debounced store | migrations/035_agora.sql; src/agora/storage.ts | Deleted when the owner deletes the book or deletes their account (on delete cascade; members are notified by email and their devices remove local copies). In backups (BACKUP_TABLES) |
| Agora circle memberships (`agora_members`) | circle id, member user id, role (`owner`, `co_author`, `viewer`), inviter id, added/removed timestamps, removal reason (`removed`, `left`, `circle_closed`, `book_deleted`, `owner_deleted`), and whether the member's device has acknowledged local cleanup | migrations/035_agora.sql; src/agora/access.ts, src/agora/routes.ts | Deleted with the circle or when the member deletes their account (`on delete cascade`). In backups (BACKUP_TABLES) |
| Agora invitations (`agora_invites`) | circle id, invited email address, invited role, **SHA-256 hash** of the 32-char single-use token (plaintext token is returned once at creation and never stored), inviter id, expiry (default 14 days), accepted/revoked timestamps | migrations/035_agora.sql; src/agora/invites.ts | Expires after `AGORA_INVITE_EXPIRY_DAYS` (14 days) or on revoke/acceptance; deleted with the circle (`on delete cascade`); `invited_by` set null if the inviter deletes their account. In backups (BACKUP_TABLES) |
| Agora snapshots (`agora_snapshots`) | server-held whole-book History snapshots for a circle: snapshot id, circle id, creator user id, kind (`auto`, `manual`, `chapterop`, `pre_restore`), label, full book JSON, word count, timestamp | migrations/035_agora.sql; src/agora/snapshots.ts | Deleted with the circle (`on delete cascade`); `created_by` set null if the snapshot creator deletes their account. In backups (BACKUP_TABLES) |
| Agora removal notices (`agora_removal_notices`) | the notice a removed member must see on their next visit: member user id, circle id, manuscript id, book title, owner's display name, reason (`removed`, `left`, `circle_closed`, `book_deleted`, `owner_deleted`), when it happened, and when the member's device acknowledged it | migrations/035_agora.sql; src/agora/access.ts, src/agora/routes.ts | Kept after the circle, the book or the owner's account is deleted (no foreign key to them), so the member still sees it; deleted when the member deletes their account (`on delete cascade`). In backups (BACKUP_TABLES) |
| Shelf pictures | each picture a shelf book holds (images, cover, uploaded fonts, and the copies its History keeps), stored once per account: the account id, the SHA-256 of the bytes, media type, decoded size, the bytes (base64), created and last-touched times. Plus which shelf books name which picture (manuscript id, account id, hash). Per account only: two accounts with the same picture each hold their own row; another account's hash is answered "not found" | migrations/017_pictures.sql; src/pictures.ts; src/routes/pictures.ts | A picture is deleted as soon as no shelf book of that account names it and it has not been uploaded or asked about for PICTURE_GC_GRACE_SECONDS (default 1 hour): checked after every shelf save and book deletion (src/pictures.ts collectUnusedPictures). Deleting the account deletes them all (src/account/data.ts deleteAccount). Limits: PICTURE_MAX_BYTES per picture (default 32 MiB), PICTURE_QUOTA_BYTES per account (default 2 GiB) |
| Series Covenants | the shared Covenant (story bible) of a series as one JSON document, the series name as the writer typed it, a key derived from it (lower-cased, spaces collapsed), revision, timestamps. One row per account and series | migrations/019_series_covenants.sql; src/routes/series-covenants.ts | Until the writer deletes it (DELETE /api/series-covenants/:key: the document is emptied; the name, key, revision and the time of removal stay, so another device's late edit cannot make it again, migrations/037_series_tombstone.sql) or deletes the account (src/account/data.ts `deleteAccount`). Included in "Download all my data" as series-covenants.json |
| My signatures | a writer's own signature fonts: per signature, its key, the name the writer gave it, a description (the font's family name, the SHA-256 of its .ttf, its width-to-height ratio, the glyph's code point and the signature's outline as an SVG path, with its width and height), revision and timestamps; which stored picture (the .ttf, media type font/ttf, in Shelf pictures) each signature names. The outline is the writer's own handwriting, traced from their drawing or photo; the drawing or photo itself is never sent | migrations/034_user_signatures.sql; src/routes/user-signatures.ts | Until the writer deletes it (DELETE /api/signatures/:key, which leaves books that already carry the font as they are) or deletes the account (src/account/data.ts `deleteAccount`). At most 60 per account. In backups (BACKUP_TABLES). Included in "Download all my data" as signatures.json, with each font file in signatures/fonts/ |
| AI keys (BYOK, `aris_keys`), only while ARIS_ENABLED | provider, the key encrypted with AES-256-GCM (its secret is ARIS_KEY_SECRET, never in the database), last four characters, the endpoint address for an OpenAI-compatible service, the chosen models | migrations/029_aris.sql, 030, 036; src/aris/vault.ts, key.ts | Until the writer removes the key (DELETE in src/aris/routes.ts) or deletes the account. **Not** in backups (EXCLUDED_TABLES). Not in "Download all my data" |
| BYOK settings and records (`aris_settings`, `aris_key_uses`, `ai_writes`) | the opt-in, voice and key in use; one row per call: provider, model, action, book id, outcome, time; one row per inserted passage: book and section id, action, provider, model, character and byte counts, whether it was edited. No prompt, no book text | migrations/029_aris.sql, 036_aris_central_key.sql; src/aris/key.ts `recordUse`; src/aris/routes.ts | With the account; deleting the book or the key does not erase them. In backups (BACKUP_TABLES). Not in "Download all my data" |
| Writing streak | the days the server saw activity, freeze ledger, freeze balance | migrations/003_streaks.sql:8-30; heartbeat every ≥10 min while signed in: client/index.html `cloudHeartbeat` (~27494) | No limit (with the account) |
| Beuk School progress | which School lessons the writer marked done (course slug, lesson slug, when). Signed-in writers only; nothing is stored for a visitor who is not signed in | migrations/018_school_progress.sql; src/routes/school.ts `POST /api/school/progress` | No limit (with the account); removed by "Delete my account", included in "Download all my data" as school.json |
| Guided tour progress | per account, whether the writer finished, skipped or has not yet taken each of the studio's two guided tours (the first-login tour and the post-import tour), and when that last changed. Signed-in writers only; a visitor who is not signed in keeps it on the device alone (`beuk.tour.v2`, below) | migrations/033_tour_progress.sql; src/tour-state.ts; src/routes/auth.ts `PATCH /api/auth/tour`, read back on `GET /api/auth/me` | No limit (with the account); removed by "Delete my account" (also `on delete cascade`), included in "Download all my data" as tour.json. In backups (BACKUP_TABLES) |
| Export archive | metadata row (format, preset, filename, size, sha256, manuscript id) + the export **bytes** on the exportdata volume at EXPORT_DIR/<user_id>/<export_id> | migrations/004_exports.sql:1-17; src/routes/exports.ts:107; client uploads on export/store-check: client/index.html `storeUpload` (~26911) | Until the writer deletes it (src/routes/exports.ts:191-193). Survives deleting the manuscript (manuscript_id set null). |
| Server jobs (EPUBCheck, PDF/X) | kind, status, result JSON (tool output about the writer's own file), source/artifact export ids | migrations/008_jobs.sql:7-29 | No limit (with the account) |
| Jobs processing | EPUBCheck runs on the server (java + jar, src/config.ts `epubcheckJar`); PDF/X rendering runs in an isolated renderer container with no network egress, every outgoing request aborted (deploy/renderer/server.mjs:8-30,141-159; deploy/docker-compose.tools.yml:14,74-76) | — | — |
| Password reset | user_id, **SHA-256 hash** of the token, expires_at (60 min), used_at | migrations/010_password_resets.sql:5-12; src/routes/account.ts:36,129-132 | Rows older than expiry + 1 day are deleted on the next reset request (src/routes/account.ts:129). Excluded from backups (src/housekeeping/backup.ts:57-58) |
| Share links (beta readers) | owner, SHA-256 of the link token, title, a frozen sanitized copy of the book (snapshot + images), expiry, revoked_at, comment settings | migrations/011_shares.sql:5-28 | Until the writer deletes the share (src/routes/shares.ts:384-388). Revoking/expiry closes the link but keeps the row. |
| Reader comments | section id, paragraph index, the selected quote (≤500 chars), the comment (≤2000), the reader's name (≤60, may be required by the writer), created_at, resolved_at, **ip_hash = SHA-256(share id + client IP)** "for abuse review only" | migrations/011_shares.sql:30-45; src/routes/shares.ts:43-45,576-625 | Until the writer deletes the comment (src/routes/shares.ts:433) or the share |
| Comment visibility | **Anyone holding the link can read every comment on that copy, with the reader names** (GET /read/:token/comments is public to link holders) | src/routes/shares.ts:549-571; src/shares/reader.ts:114 | — |
| Reader count | share_readers: SHA-256(share id + an opaque random cookie value), first_seen_at | migrations/011_shares.sql:47-54; src/routes/shares.ts:493-506 | With the share |
| ARC campaigns | arc_campaigns: owner, book, its own share (a share with **no open link**: token_hash null), **SHA-256 hash** of the sign-up link token, the cap (1-50), approval mode, launch date, sign-up close time, the author's IANA time zone (from the studio's browser), when the author was last notified, created/ended times. arc_builds: one row per version (slice 1 makes version 1 only): the unstamped EPUB of the book as base64 text with its SHA-256, size and file name, the cover at build time ({mediaType, data}) and the blurb as plain text. No reader data in either | migrations/031_arc.sql. Written by the ARC code of slice 1 (src/arc/campaigns.ts; arrives in later tasks of this branch) | The campaign goes with its share (on delete cascade), and with the account (src/account/data.ts `deleteAccount` deletes it first). The book cannot be deleted while a campaign names it (manuscript_id on delete restrict): the book's deletion goes through the ARC code, which removes the campaign's share first. Builds go with their campaign (on delete cascade). In backups (BACKUP_TABLES) |
| ARC readers | share_recipients rows with role 'arc' on the campaign share: the name the reader typed, their **email** (required), when it was verified, a profile link (stored and shown as text; Beuk never fetches it), their IANA time zone, status (unverified / pending / claimed / declined), the version they hold (build_id), a random public id (the recipient id written into their stamped EPUB, never the token), claimed/opened/closed times, and only **SHA-256 hashes** of the verify reference, the 6-digit code and the mail-link token (the token itself is derived from a server secret per reader, never stored), plus the verify expiry, attempt and codes-sent counters and when "Stop" was pressed. Each downloaded EPUB is stamped "Advance Review Copy prepared for [Name] ([Email])" at download time; the stamped copy is never stored | migrations/031_arc.sql; migrations/023_share_recipients.sql. Written by the ARC code of slice 1 (src/arc/claims.ts, src/arc/readers.ts; later tasks of this branch) | With the campaign share (on delete cascade), so with the campaign, its book or the account. "Not me" deletes the reader's row and email (later task). A comment the reader left stays under the name they gave, with the link to the reader row set null (migrations/023_share_recipients.sql:25). In backups (BACKUP_TABLES) |
| ARC events | arc_events: campaign, reader (set null when the reader row goes), a kind (what happened, e.g. a claim or a mail sent), the time. **No addresses** | migrations/031_arc.sql | With the campaign (on delete cascade). In backups (BACKUP_TABLES) |
| ARC mail suppressions | mail_suppressions: only **SHA-256(lower-cased email + ARC_SUPPRESSION_SALT)**, a scope ('all' for "Not me", the author's user id as text for "Stop"), created_at. No address, no FK to users | migrations/031_arc.sql | **No limit, on purpose**: an opt-out must outlive the author's account, so account deletion leaves these rows. In backups (BACKUP_TABLES), so a restore never mails someone who said stop |
| Founders' Shelf | name (≤80), email, "what do you write" (≤500), created_at. Public form on /help/. | migrations/007_founders.sql:5-11; src/routes/founders.ts:51-80; client/help/help.js:217 | **No limit and no deletion route** — removal only by the operator |
| Billing (only if Stripe is configured; it is NOT live today) | billing_events: Stripe event id, type, mode, object id, outcome (payloads NOT stored); billing_subscriptions: subscription id, customer id, status, price ids, period end | migrations/012_billing_state.sql:13-56 | No limit |
| Help search log | sha-256 of the normalised query, its **first 200 characters**, result count, the result clicked. **No user id, no IP** (confirmed: insert has only those columns) | migrations/013_help_search.sql:1-8,47-54; src/help/search.ts:310-311,320 | **No limit**. Excluded from backups (src/housekeeping/backup.ts:64) |
| Housekeeping audit | actor user id + **actor email** (admins only), action, params summary, result | migrations/006_housekeeping.sql:12-21 | No limit (append-only, excluded from backups and restore) |
| Self-check runs / sign-offs | build stamp, counts, results; sign-off user id + email + note (admins only) | migrations/006_housekeeping.sql:27-50 | No limit |
| help_docs | derived from content/help/ — no personal data | migrations/013_help_search.sql:21-33 | Rebuilt each boot |
| Studio error reports | client_errors: the error **message** and **stack** (scrubbed: URL queries/fragments cut, `/read/<token>` → `/read/:token`, emails → [email], UUIDs → [id], 24+ char letter-and-digit runs → [token], a quoted book/picture file name of any length → "[file]", other quoted text over 24 chars → "[…]", book/picture file names → [file] together with up to five capitalised or numbered words before them; message ≤300 chars, stack ≤15 lines/2000 chars), the studio shell build (e.g. beuk-shell-v18), the server build stamp, UI language, device class (phone/tablet/desktop), kind, day, last hour seen, a count. **No user id, no IP, no user agent, no cookies** (sent with `credentials: 'omit'`) | migrations/015_ops.sql; src/ops/client-errors.ts; client/index.html `BEUK:errors` | Rows older than CLIENT_ERRORS_KEEP_DAYS (default **30**) are deleted (hourly on new reports, every scheduler tick, and on the Housekeeping read). Excluded from backups |
| Book format observation | book_format_observations: one row per book, the latest save's readBook finding: status (ok/newer), upgrade step names, warnings as **code + field path only** (never the warning detail, which can quote writer text), the names of top-level keys the format does not know, when it was observed, how long reading took. Paths are cut to 120 characters, unknown key names to 80; at most 200 warnings and 50 key names are kept, with a final "N more" entry when capped. **No book text, no values, no user id** (the row is tied to the book) | migrations/020_book_format_observations.sql; src/book/observe.ts | One row per book, overwritten on every save and deleted with the book (on delete cascade, so also with the account). Shown only in aggregate to admins in Housekeeping (GET /api/housekeeping/ops, `bookFormat`). Excluded from backups |
| Usage counts | usage_daily: day, counter name, a number, a final flag — **nothing else** (see §11) | migrations/015_ops.sql; src/ops/usage.ts | **No limit** (one row per day per counter). Excluded from backups |
| Backup alert state | ops_alerts: whether a backup incident is open, which self-check ids are red and their scrubbed detail, when the last alert went out and what each channel answered, whether the opening alert was delivered and how many attempts it took. ALERT_EMAIL (the operator's own address) is configuration, not stored here | migrations/015_ops.sql; src/ops/alerts.ts | One row, overwritten on each change. Excluded from backups |

## 2. Server: cookies

| Cookie | Set by | Flags | Lifetime | Purpose |
|---|---|---|---|---|
| `beuk_session` | src/auth.ts:5,49-57 | HttpOnly, SameSite=Lax, Path=/, Secure when COOKIE_SECURE=true | until expires_at (SESSION_TTL_DAYS, default 30) | keeps a signed-in writer signed in |
| `beuk_reader` | src/routes/shares.ts:462,494-503 | HttpOnly, SameSite=Lax, Path=/read, Secure when COOKIE_SECURE=true | 365 days | random value; counts distinct readers of a share (stored only hashed with the share id) |

No analytics, advertising or tracking cookies exist in the code (grep of
`res.cookie(` in src/: only the two above).

## 3. Server: in-memory only (lost on restart)

Rate limits keyed by client IP or user id: studio error reports per IP
(src/ops/client-errors.ts), login/register token buckets
(src/routes/auth.ts:34; src/ratelimit.ts:27-28), forgot/reset per IP and
per email, password change per user (src/routes/account.ts:52-55,109-112),
confirmation-link resend, email change, data download and account deletion per
user id, confirmation page per IP (src/routes/account-portal.ts `DEFAULT_PORTAL_LIMITS`),
Founders' form per IP (src/routes/founders.ts:28-49), help search per IP
(src/routes/help.ts:106,142), reader comments per IP and
per share (src/routes/shares.ts:63-66,606-607), stock search per user id
(src/routes/stock.ts:52-67). Not written to disk.

## 4. Server: logs

- **Caddy access log: off.** The Caddyfile has no `log` directive.
  Verified 2026-10-25 against caddy:2-alpine v2.11.7 with a minimal
  Caddyfile: a served request produced no access-log line.
- **Caddy error log: on (Caddy's default).** Verified the same day: a
  request that failed inside the proxy (upstream down → 502) wrote one
  `http.log.error` line holding the request's **remote_ip, client_ip,
  method, host, URI (with query) and request headers incl. User-Agent**.
  So an IP address is logged when a request errors at the proxy.
- **App log (stdout):** no request log. Lines written: startup, errors
  (`console.error(err)`, src/app.ts:158 — may hold request details of
  the failing call), "password reset requested but not emailed" with the
  reason only (src/routes/account.ts:141), one PII-free line per CSP
  report (src/routes/csp-report.ts:26-34,141), and — only when
  MAIL_LOG_LINKS is on (default off in production, src/config.ts
  `mailLogLinks`) — the would-be reset email including the link
  (src/mailer.ts:92-120).
- **Retention of container logs:** docker-compose.yml sets no `logging:`
  options, so Docker's json-file driver keeps them, and its `max-size`
  "Defaults to -1 (unlimited)"
  (https://docs.docker.com/engine/logging/drivers/json-file/). No limit
  unless the operator configures rotation.

## 5. CSP reports

POST /api/csp-report: nothing stored. One log line per report holding
disposition, directive, the blocked resource reduced to its origin, the
document path with tokens removed. No client address, no user agent, no
script sample (src/routes/csp-report.ts:26-34,56-90).

## 6. Backups

- **Local:** every BACKUP_INTERVAL_HOURS (default 24) a backup under
  BACKUP_DIR: a logical dump of BACKUP_TABLES (users incl. password
  hashes, manuscripts, series Covenants, shelf pictures and which books name them,
  streaks, School progress, exports, jobs, sessions,
  founders_applications, shares, share_comments, share_readers, billing)
  and a copy of the export files (src/housekeeping/backup.ts:1-55,221).
  **Local backups are never deleted automatically** (.env.example
  "Local backups are NEVER deleted automatically";
  src/housekeeping/offsite.ts:33). So data the writer deletes stays in
  older local backups with no limit.
- **Off-site (optional, only when all five OFFSITE_* settings are set):**
  restic to a private Backblaze B2 bucket, encrypted before it leaves the
  box (src/housekeeping/offsite.ts:7-21). Retention: restic forget
  --keep-daily 7 --keep-weekly 4 --keep-monthly 12 by default
  (.env.example RESTIC_KEEP_*; src/config.ts `keepDaily/keepWeekly/
  keepMonthly`), i.e. a deleted item can survive in off-site snapshots
  for about a year. The bucket region is whatever endpoint the operator
  configures (OFFSITE_B2_ENDPOINT).
- Excluded from backups: aris_keys, password_resets, email_confirmations,
  housekeeping_*, help_docs, search_log, schema_migrations, client_errors,
  book_format_observations, usage_daily, ops_alerts
  (src/housekeeping/backup.ts EXCLUDED_TABLES).
- **Local retention (optional):** BACKUP_KEEP_DAYS / BACKUP_KEEP_COUNT.
  **Unset (today) = keep everything**, as above. When set, older local
  backups are deleted (src/ops/retention.ts), never the newest complete
  one and never while a backup runs. Deleted data then leaves the box's
  local backups after that many days / backups; off-site snapshots keep
  their own restic retention.

## 7. Email

Password-reset emails (src/routes/account.ts `resetEmail`), the welcome
email sent once at sign-up when email is configured, which carries the
email-confirmation link (src/email/welcome.ts), the plain confirmation link
on "Send the link again" (and, while email is not configured, the would-be
sign-up confirmation, logged and never sent), and for a change of
address a confirmation link to the NEW address plus a short notice to the
OLD one (src/account/confirm.ts), and the admin test email
(src/routes/housekeeping.ts:623-630), and backup alerts to the
operator's own ALERT_EMAIL (src/ops/alerts.ts; no writer data: check
names and their scrubbed detail), and one trial-ending email per account,
TRIAL_REMINDER_DAYS (default 3) before the trial ends, only while billing
is switched on and the account has no plan (src/trial-mail.ts; it names
the end date, the account page link, and the price label only if V set
one). While email is not configured a change
of address is refused (src/routes/account-portal.ts `POST /email` → 501), so
an address never changes unconfirmed. Sent through the SMTP
server the operator configures in SMTP_URL (src/config.ts `smtpUrl`;
src/mailer.ts). The provider is not named in the code. Nothing is sent
while SMTP_URL / MAIL_FROM are unset. No newsletters; the Founders' Shelf
sends no email (src/routes/founders.ts:9-10).
Every email to a writer uses one layout (src/email/layout.ts): plain text
plus simple HTML, no images, no remote fonts, no tracking pixel, no link
rewriting by Beuk, and a footer saying why it was sent, the sender
(MAIL_FROM) and a link to /account. When SUPPORT_EMAIL is set, every
email carries it as the Reply-To address (src/mailer.ts `smtpMessage`), so
replies go to the support mailbox. Beuk keeps no record of which emails
were sent; the SMTP provider keeps its own delivery logs under its own
terms. Payment receipts are Stripe's, sent by Stripe when turned on in its
Dashboard; Beuk sends none. The full list of emails is in
docs/email-setup.md.

## 8. Third parties

| Party | Who contacts it | What it receives | Evidence |
|---|---|---|---|
| Google Fonts (fonts.googleapis.com, fonts.gstatic.com) | **the visitor's browser**, on every studio, help, warmth and legal page | the visitor's IP address, user agent and the page as referrer (per the Referrer-Policy strict-origin-when-cross-origin, only the origin) | client/index.html:31-34; src/help/render.ts:33-34,170-173; src/warmth/pages.ts:137-139; Caddyfile CSP style-src/font-src; client/sw.js BEUK_FONT_ORIGINS. **Not** on /read/ (font-src 'self', src/shares/reader.ts:27-36) |
| Pexels (api.pexels.com) | the **server**, for signed-in cover photo search, only when PEXELS_API_KEY is set | the search words and page size, with the server's key. No user id, no email | src/routes/stock.ts:69-100 |
| The writer's own AI provider (OpenRouter, Anthropic, or the OpenAI-compatible address the writer typed), only while ARIS_ENABLED | the **server**, only when the writer uses a BYOK tool or tests a key | the writer's key and the call's prompt: section text, book title, series covenant entries, the typed beat, running notes in an editorial read. No email, no user id. A key test sends no writing | src/aris/providers.ts; src/aris/prompts.ts; src/aris/editorial.ts |
| Pexels images (images.pexels.com) | the **visitor's browser** shows result thumbnails and downloads the chosen photo | the visitor's IP address | Caddyfile CSP img-src/connect-src; src/routes/stock.ts:118-127 |
| Openverse (api.openverse.org) | the **visitor's browser**, only when the studio cannot reach its own server (standalone/offline-from-server) | the search words, the visitor's IP | client/index.html `cmStockGate`/`stockDirectUrl` (~22423-22429) |
| Ko-fi | nobody automatically — a link only, rendered only when KOFI_URL is set | whatever the visitor gives Ko-fi after following the link | src/warmth/pages.ts:51-66 |
| Stripe | the **server**, only when billing is configured (it is not live) | the account email (customer_email) and user id (client_reference_id, metadata) when the writer starts a checkout; the stored Stripe customer id when the writer opens Manage billing (Customer Portal) and when a deleted account's subscription is cancelled; with BILLING_AUTOMATIC_TAX on, Stripe's checkout collects the billing address it needs for tax. Card details and addresses go to Stripe's pages, never to Beuk | src/billing.ts:237-256; src/routes/billing.ts:94-127 |
| SMTP provider | the server | the recipient address and the email (reset link, confirmation link, change-of-address notice) | §7 |
| Backblaze B2 | the server, if off-site backups are configured | encrypted backup snapshots | §6 |
| Alert webhook (e.g. Slack or Discord), only if ALERT_WEBHOOK_URL is set | the server, when a backup incident opens or closes, or on a test | the server's address (APP_BASE_URL), the time, the red backup check names and their scrubbed detail. No writer data | src/ops/alerts.ts |
| An outside uptime monitor (not set up; V's choice) | the monitor, on a timer | it fetches /api/health or /api/status/public: no writer data in either | docs/uptime-monitoring.md |
| CDN scripts | **none**: script-src is 'self' 'unsafe-inline' 'wasm-unsafe-eval' (WebAssembly compile only, for on-device dictation's engine served from /studio/dictation-model/ and the audiobook maker's served from /studio/audiobook-voices/); the libraries are vendored under /assets/vendor/ | — | Caddyfile CSP comment + header; client/index.html:36-42 |

## 8b. "Download all my data"

GET /api/account/export (signed in, rate-limited per user) streams one ZIP
built on the fly and not stored: every shelf manuscript as a studio
backup file (.beuk-backup.json, its stored pictures filled back in, so the
file holds the whole book) with manuscripts/index.json for each
book's id, revision and dates (a stored doc with no readable chapters is
kept as plain .json and marked), every
archived export's bytes with exports/index.json, each share's settings,
frozen reading copy and comments (reader names and comment text, NOT the
comment ip_hash), the writer's signatures (signatures.json, each font in signatures/fonts/), streak days and freezes, School lessons marked done, server jobs and their results,
account.json, security.json (two-step on/since/recoveryLeft and each live session's label and dates) and a README.txt. Password hash, session and link tokens, the two-step secret and every code or challenge hash
are left out (src/account/data.ts `writeAccountExport`, `securityExport`).

## 9. Client side (the browser)

- **IndexedDB "beuk-house-editor"** (store "scenes"): rebuildable
  per-scene reading cache for Aris's reading engine, keyed by `(bookId,
  fp)` where `fp` is the SHA-256 of the scene text, the Covenant
  character names/aliases found in that scene, and the reader version.
  Holds only structured events, passage kinds, speaker ids and filter
  verdicts with character offsets only — mention strings are stripped
  before writing and read back from the scene in memory, so never prose
  copies and never sent to the server. Stale fingerprints are pruned
  automatically, storage refusal is tolerated, and a book's cached
  scenes are stopped and removed when the book is removed from the
  device (`studio/src/houseEditor/sceneCache.ts`,
  `studio/src/book/store.ts` `forgetBook`, and
  `studio/src/agora/conversion.ts` `wipeRemovedAgoraBookFromDevice`).
- **IndexedDB "beuk-signatures"** (store "signatures"): My signatures on
  this device, each with its .ttf (base64), kept per owner (the account
  id when signed in, "device" when not). Signed in, a signature made here
  is sent to the account (PUT /api/signatures, its font to /api/pictures);
  signed out, it stays on the device. Removed when the writer deletes the
  signature or clears the browser's site data
  (studio/src/signatures/store.ts).
- **IndexedDB "beuk-local"** (store "kv"): the open book ("book",
  "book-prev") and the shelf link. Stays on the device; reaches the
  server only when the writer is signed in and the book syncs to the
  shelf (client/index.html ~35134-35170). For a signed-in writer whose
  book names a series with a shared Covenant on the shelf, also a copy
  of that series Covenant ("series:<account id>:<series key>": the
  series name, its Covenant document, its revision, whether it has
  unsaved edits, and — once the writer has picked "Use the shelf copy"
  in a series conflict — the device copy that choice replaced, with the
  time, carried on every later write of that record until a later "Use
  the shelf copy" replaces it with the copy that one set aside; it is
  not shown in the studio), so it opens offline and offline edits wait
  there. The record stays until the browser's site data is cleared.
  Stays on the device; only the series Covenant document itself reaches
  the server, as the series Covenant save (client/index.html,
  BEUK:bible `bibleSeriesCachePut`).
- **IndexedDB "beuk-bring"** (store "book"): only when someone on /old-fonts presses
  "Bring the whole book into Beuk": the file they chose and any font files
  added to it, kept on the device until the studio offers it (once the sign-up
  form is closed, whether or not the visitor signed up).
  Deleted when it is declined or when its import ends, also when that failed or
  was cancelled (`bringOffer`, `bringDrop`), and after a day when /old-fonts
  or the studio is next opened (no other page does it). When the browser has no room, neither half is
  kept. Beside it the localStorage key `beuk.bring.v1`: the file's name and the time. The page itself sends
  nothing (its CSP); the book reaches the server only by the studio's
  ordinary import (client/old-fonts/old-fonts.js, studio/src/import/bring.ts).
  The same press sets uiLang.v1 to the page's language when none was chosen
  on this device.
- **localStorage** (all prefixed `beuk.`): theme.v1, uiLang.v1,
  sidebar.v1, streak.v1, writelog.v1, dictSeen.v1, dictLocal.v1 ("on"
  when the writer turns on "Dictate on this device" in Project Settings;
  absent = off), dictLocalModel.v1 (the pinned Whisper revision id, set
  once the writer has downloaded the on-device speech model; no content),
  zenScene.v1,
  zenSound.v1, errors.v1 ("on" when the writer turns error reports on
  in Project Settings; absent = off), betaTokens.v1 — the share-link tokens the writer made,
  kept so the studio can show the links again (client/index.html:38224-38231) —
  and desk ("1" once the writer has written on this device, so the landing
  page at / sends them straight back to the studio; no content, no id),
  and tour.v1 ("done" or "skipped" once the first-run quick tour has
  ended, so it is not shown again; never sent to the server),
  tour.v2 (the guided tours' outcome on this device, one of "pending",
  "done" or "skipped" for each of the two tours, as JSON; for a signed-in
  writer the same outcome is also kept with the account, see "Guided
  tour progress" above),
  charRecent.v1 (the studio's special-characters palette: the characters
  this device inserted from it last, newest first, at most 8, only
  characters the palette offers; no text around them, no book id), and
  deskSpacing.v1 ("1.5" or "2" while the desk's line spacing is not
  Standard; absent = Standard), and houseEditor.always.v1 (Aris's "In all
  my books, on this device" dismissals for repeats, openers, filter words
  and body beats, with optional reason, rule basis and date. For a repeat
  or an opener that holds the phrase itself, up to eight words of the
  book; it stays until the writer brings it back or clears the browser's
  site data. Never in the book, never sent to the server,
  studio/src/houseEditor/store.ts), and houseEditorModel.v1 (the pinned
  on-device house-editor model revision id, set only when a writer
  downloads a published model; absent while the manifest is empty; no
  content, studio/src/houseEditor/model/manifest.ts; model weights stay
  in a dedicated Cache API bucket `beuk-house-editor-model-<revision>`
  fetched same-origin only; Remove model deletes it, every older
  revision and all the cached scene readings). These are this device's view and editor
  settings, never in the book and never sent to the server
  (studio/src/editor/specialChars.ts, studio/src/editor/deskSpacing.ts,
  studio/src/dictation/prefs.ts, studio/src/dictation/modelCache.ts).
  For a signed-in writer whose book names a series, also
  `beuk.bible.series.<account id>`: the series keys this device left or
  renamed on purpose (so a late save never makes them again), the series
  whose "Share one Covenant?" offer the writer dismissed, and, per shelf
  book read for the series, its id, revision, title, series name and
  key, number in series, book ids, last-saved time and per-entry
  mention totals (no text, no pictures), so each book is read only once
  per revision. Never sent to the server (client/index.html, BEUK:bible
  `bibleSeriesNet.pref`). A series book's own document also carries
  `bible.counts` (per-section mention counts per entry), saved with the
  book like the rest of its Covenant.
- **Service worker caches**: beuk-shell-v18 (the app shell), beuk-sound-v2
  (ambient sound files), and the self-hosted font files under assets/fonts/ (client/sw.js).
  The shell cache also holds the sample story's 37 pictures (client/assets/sample/*.jpg,
  ~8.0 MB, listed in client/assets/sample/manifest.json): Beuk's own bundled artwork, the
  same for every visitor, precached by the service worker once it controls the page, so the sample opens offline. They contain
  no writer data, are fetched only from the studio's own origin, and leave the device
  only as part of an export the writer makes of the sample. When the sample is on the
  desk its pictures are copied into the book (state.images / the cover) exactly as before,
  and saved with it in IndexedDB like any book picture.
- **On-device speech model cache** (`beuk-dictation-v1`, Cache API): made
  only when the writer presses Download for on-device dictation (about
  105 MB on most browsers, 92 MB on Safari before 26, both counted in MiB).
  It holds only the Whisper Base model files, fetched from Beuk's own
  /studio/dictation-model/ (studio/src/dictation/modelCache.ts); the speech
  runtime beside them is fetched from the same address into the browser's
  ordinary cache. Listening and transcribing run inside the browser
  (studio/src/dictation/worker.ts): no audio and no transcript is sent
  anywhere by this engine. Project Settings' **Remove speech model**
  deletes the cache and the dictLocalModel.v1 marker.
- **The audiobook maker** (studio/src/audiobook/): only when the writer
  presses its button. The voices (about 218 MB, the same files for every
  writer) are fetched from Beuk's own /studio/audiobook-voices/ into the
  Cache API bucket `beuk-audiobook-voices-3cadd1e-1`. The IndexedDB database
  `beuk-audiobook` holds, per book, the recorded lines, the finished MP3
  files, the book's text divided into who says what (made on the device when
  the Audiobook part of Export is opened), and the writer's choices (which
  voice speaks for whom, who is a woman or a man, people added by name,
  corrected speakers, lines to say again). Reading the book, speaking, mastering and
  measuring all run in the browser: no text and no sound is sent anywhere.
  **Remove this audiobook from the device** deletes the book's lines, files and
  divided text;
  **Remove the voices from this device** deletes the voices.
- **Backup files** (.beuk-backup.json) and exports are files the writer
  downloads; Beuk does not see where they go.

## 10. Not found in the code (so not claimed)

- No self-serve deletion of Founders' Shelf entries (account deletion
  exists since migration 014: /account, "Delete my account").
- No third-party analytics, ad trackers, fingerprinting, or third-party
  scripts. Beuk's own usage counting is the daily aggregate in §11.
- The public status page (/status, /api/status/public) shows no writer
  data: component states, plain summaries, reading times.
- No marketing email. (Email confirmation exists since migration 014;
  it never blocks writing, saving, exporting or the trial.)
- No retention limit for: streak days, jobs, help search_log,
  founders_applications, housekeeping records, local backups (unless
  BACKUP_KEEP_* is set), usage counts, container logs.

## 11. Usage counts (src/ops/usage.ts, migration 015)

**What is stored:** one row per day per counter in `usage_daily`: the
day (APP_TIMEZONE), the counter's name, a number, and whether the day is
final. No cookies are set, and no IP address, user id, email, session,
user agent or per-event row is written anywhere for this.

**What is counted** (only when the server's answer was a success):

| Counter | Counted when |
|---|---|
| sign_ups | POST /api/auth/register answered 201 |
| sign_ins | POST /api/auth/login answered 200 (a wrong password is not counted) |
| first_shelf_saves | POST /api/manuscripts answered 201 and that account now has exactly one book on the shelf. To know that, the number of that account's manuscripts is read at that moment; the account is not written anywhere. An account that deletes all its books and saves again counts again |
| exports_archived | POST /api/exports answered 201 |
| epubcheck_runs | POST /api/jobs/epubcheck answered 2xx (a job was queued; whether EPUBCheck is installed is not part of it) |
| share_links_created | POST /api/shares answered 201 |
| came_back_after_7_days | computed from `streak_days` (already kept, §1): accounts with a writing day on that day whose previous writing day was 7 or more days earlier. Today is recomputed; a past day is computed one last time after it ends, then kept as it is |

**What is NOT counted:** page views, visits, the landing page, Help
reads, which features are used inside the studio, anything about books,
anything that happens on a device without the server (writing never
needs an account), failed requests.

Shown to admins in Housekeeping (`GET /api/housekeeping/usage`, last 30
days). No retention limit.

## 12. Studio error reports (src/ops/client-errors.ts, client/index.html BEUK:errors)

Off by default (opt-in): a writer turns them on in Project Settings, under "Beuk
on this device" ("Send error reports when something breaks"), stored on that device as
localStorage `beuk.errors.v1 = "on"`. They stay opt-in until the privacy page
(which says nothing is sent while signed out) is revised. When an uncaught error or an
unhandled promise rejection happens in the studio, it sends at most 5
reports per page load (each distinct error once) to POST
/api/client-errors, **without cookies**. What is sent and kept: §1
"Studio error reports". Scrubbing happens in the studio and again on the
server. It is pattern-based, so it is a strong filter, not a proof:

- a quoted file name is removed whole ("Failed to read 'The Lantern
  Coast.epub'" → "Failed to read '[file]'");
- an unquoted file name with spaces is removed with up to five words
  before it that start with a capital letter or a digit ("Could not open
  My Secret Novel.docx" → "Could not open [file]"), but a lower-case one
  keeps its first words ("open my secret novel.docx" → "open my secret
  [file]");
- an error message that quotes 24 characters of text or fewer, or that
  names a chapter or title without quotes ("Bad chapter: The Night My
  Father Left"), keeps that text.

The studio's settings note says this in plain words ("most file names",
"an error that quotes a few of your own words could still carry them")
rather than promising that no book text can ever be in a report. The
gaps matter for error messages that quote what they choked on (from the
browser, a library, or the studio itself); no audit of every error
message in the studio has been made. Admins see reports
grouped by message in Housekeeping (`GET /api/housekeeping/client-errors`).
Kept CLIENT_ERRORS_KEEP_DAYS days (default 30). The studio note does not
name a number ("kept for a limited time, then deleted"), so changing the
setting never makes it wrong; the privacy page should either not name a
number either or be updated when the setting changes.
