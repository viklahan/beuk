# Agora Part 1 — Exact Wiring Diffs (against `feat/agora-part-1` @ `52bcf2ba`)

> **Applied (Claude, 2026-12-12, round-2 port).** Every section below is applied on `feat/agora-part-1`, by hand,
> with these differences from the diffs as written:
> - §1: the migration is `migrations/035_agora.sql` (renumbered; 033 and 034 are claimed by the tour and signatures
>   branches), and its `circle_closed` reason and `agora_removal_notices` table are in that file.
> - §4: `src/index.ts` calls `attachAgoraWebSocket` (the same handler), and `src/agora/wsServer.ts` keeps the branch's
>   two upgrade guards that the diff dropped: 404 for an upgrade on any other path, and 503 (never an unhandled
>   rejection) when the session or database read behind `checkUpgrade` throws.
> - `src/agora/access.ts` no longer swallows a missing `agora_removal_notices` table: the table ships in the same
>   migration as `agora_books`, so a missing table is a real failure and must not lose notices without a word.
> - `aistudio-preview.ts` (the preview's PGlite lock, `AGORA_ENABLED=true` and localhost Origin fallback) is not taken.

Per hand-off rule 2, none of the off-limits paths below were modified in this delivery.
Every change Agora Part 1 requires outside `src/agora/` and `studio/src/agora/` is provided
below as an **exact unified diff** generated directly against commit `52bcf2ba` of `feat/agora-part-1`.

Apply all diffs from the repository root (e.g., extract the `diff` blocks and run `patch -p1`).

---

## 1. Migration (`migrations/033_agora.sql`)

Adds `agora_removal_notices` (FK only to `users(id) on delete cascade`, no FK to `agora_books` or `manuscripts`) so blocking removal notices survive circle close, book deletion, and owner account deletion, and allows `circle_closed` in `agora_members.removal_reason`.

```diff
--- a/migrations/033_agora.sql
+++ b/migrations/033_agora.sql
@@ -28,7 +28,7 @@
   added_at timestamptz not null default now(),
   removed_at timestamptz,
   removed_by uuid references users(id) on delete set null,
-  removal_reason text check (removal_reason in ('removed', 'left', 'book_deleted', 'owner_deleted')),
+  removal_reason text check (removal_reason in ('removed', 'left', 'circle_closed', 'book_deleted', 'owner_deleted')),
   removed_book_title text,
   removed_by_label text,
   removal_acknowledged_at timestamptz,
@@ -61,3 +61,20 @@
   created_at timestamptz not null default now()
 );
 create index if not exists idx_agora_snapshots_book on agora_snapshots(book_id, created_at desc);
+
+-- Standalone pending removal notices (survive agora_books / manuscripts deletion
+-- when a circle is closed, a book is deleted, or an owner deletes their account).
+create table if not exists agora_removal_notices (
+  user_id uuid not null references users(id) on delete cascade,
+  agora_book_id uuid not null,
+  manuscript_id uuid,
+  book_title text not null,
+  owner_name text not null,
+  reason text not null check (reason in ('removed', 'left', 'circle_closed', 'book_deleted', 'owner_deleted')),
+  removed_at timestamptz not null default now(),
+  acknowledged_at timestamptz,
+  primary key (user_id, agora_book_id)
+);
+create index if not exists idx_agora_removal_notices_pending
+  on agora_removal_notices(user_id)
+  where acknowledged_at is null;
```

---

## 2. Backup & Account-Deletion Table Lists (`src/housekeeping/backup.ts`, `src/account/data.ts`)

Registers `agora_removal_notices` in `BACKUP_TABLES` and `ACCOUNT_DELETED_TABLES` so backups include pending notices and deleting a member account removes their notices cleanly.

```diff
--- a/src/housekeeping/backup.ts
+++ b/src/housekeeping/backup.ts
@@ -64,6 +64,7 @@
   'agora_members',
   'agora_invites',
   'agora_snapshots',
+  'agora_removal_notices',
   'series_covenants',
   'user_themes',
   'pictures',
```

```diff
--- a/src/account/data.ts
+++ b/src/account/data.ts
@@ -50,6 +50,7 @@
   // members, invites, and snapshots; a member's own agora_members rows delete with their account.
   'agora_books',
   'agora_members',
+  'agora_removal_notices',
   'series_covenants',
   'user_themes',
   'pictures',
```

---

## 3. Dependencies (`package.json`, `studio/package.json`)

Removes the unused server and client collaboration packages while keeping the exact pinned `ws` (`8.18.0`) and `@types/ws` (`8.5.14`) versions from `52bcf2ba`.

```diff
--- a/package.json
+++ b/package.json
@@ -1 +1 @@
-{"dependencies":{"@hocuspocus/server":"4.8.0","@napi-rs/canvas":"1.0.11","@xmldom/xmldom":"0.9.12","argon2":"^0.41.1","express":"^4.21.2","nodemailer":"10.0.13","pdf-lib":"1.17.1","pg":"^8.13.1","prosemirror-model":"1.25.12","prosemirror-state":"1.4.4","prosemirror-view":"1.42.6","qrcode":"1.5.4","typescript":"^5.9.3","ws":"8.18.0","y-prosemirror":"1.3.7","y-protocols":"1.0.7","yjs":"file:vendor/yjs","zod":"4.6.7"},"description":"Beuk SaaS server — M1 accounts/manuscripts/streak, M2 export archive & billing hooks, M3 Housekeeping admin surface, M4 warmth Phase 0 surfaces, M5 EPUBCheck + PDF/X jobs","devDependencies":{"@electric-sql/pglite":"^0.2.17","@types/express":"^4.17.21","@types/node":"^22.10.5","@types/pg":"^8.11.10","@types/qrcode":"1.5.6","@types/ws":"8.5.14","prosemirror-commands":"1.7.2","prosemirror-history":"1.5.1","prosemirror-keymap":"1.2.3","tsx":"^4.19.2"},"engines":{"node":">=22"},"name":"beuk-saas","overrides":{"prosemirror-transform":"1.12.2","yjs":"file:vendor/yjs"},"private":true,"scripts":{"build":"tsc -p tsconfig.json","desk":"node --import tsx tools/blog/desk/desk.ts","dev":"tsx watch src/index.ts","engine":"node tools/engine/engine.mjs","migrate":"tsx src/migrate.ts","start":"node dist/index.js","strings":"node tools/strings/strings.mjs","test":"node --no-wasm-code-gc --import tsx --test \"tests/*.test.ts\" \"tests/agora/*.test.ts\"","test:bench":"node --no-wasm-code-gc --import tsx --test --test-concurrency=2 \"tests/*.test.ts\" \"tests/agora/*.test.ts\"","test:studio":"cd studio && npm ci && npx vitest run"},"type":"module","version":"0.1.0"}
\ No newline at end of file
+{"dependencies":{"@napi-rs/canvas":"1.0.11","@xmldom/xmldom":"0.9.12","argon2":"^0.41.1","express":"^4.21.2","nodemailer":"10.0.13","pdf-lib":"1.17.1","pg":"^8.13.1","prosemirror-model":"1.25.12","prosemirror-state":"1.4.4","prosemirror-view":"1.42.6","qrcode":"1.5.4","typescript":"^5.9.3","ws":"8.18.0","y-prosemirror":"1.3.7","y-protocols":"1.0.7","yjs":"file:vendor/yjs","zod":"4.6.7"},"description":"Beuk SaaS server — M1 accounts/manuscripts/streak, M2 export archive & billing hooks, M3 Housekeeping admin surface, M4 warmth Phase 0 surfaces, M5 EPUBCheck + PDF/X jobs","devDependencies":{"@electric-sql/pglite":"^0.2.17","@types/express":"^4.17.21","@types/node":"^22.10.5","@types/pg":"^8.11.10","@types/qrcode":"1.5.6","@types/ws":"8.5.14","prosemirror-commands":"1.7.2","prosemirror-history":"1.5.1","prosemirror-keymap":"1.2.3","tsx":"^4.19.2"},"engines":{"node":">=22"},"name":"beuk-saas","overrides":{"prosemirror-transform":"1.12.2","yjs":"file:vendor/yjs"},"private":true,"scripts":{"build":"tsc -p tsconfig.json","desk":"node --import tsx tools/blog/desk/desk.ts","dev":"tsx watch src/index.ts","engine":"node tools/engine/engine.mjs","migrate":"tsx src/migrate.ts","start":"node dist/index.js","strings":"node tools/strings/strings.mjs","test":"node --no-wasm-code-gc --import tsx --test \"tests/*.test.ts\" \"tests/agora/*.test.ts\"","test:bench":"node --no-wasm-code-gc --import tsx --test --test-concurrency=2 \"tests/*.test.ts\" \"tests/agora/*.test.ts\"","test:studio":"cd studio && npm ci && npx vitest run"},"type":"module","version":"0.1.0"}
\ No newline at end of file
```

```diff
--- a/studio/package.json
+++ b/studio/package.json
@@ -15,10 +15,8 @@
     "e2e": "node e2e/shell.mjs"
   },
   "dependencies": {
-    "@hocuspocus/provider": "4.8.0",
     "@tiptap/core": "3.32.0",
     "@tiptap/extension-collaboration": "3.32.0",
-    "@tiptap/extension-collaboration-caret": "3.32.0",
     "@tiptap/pm": "3.32.0",
     "@tiptap/y-tiptap": "3.0.10",
     "prosemirror-model": "1.25.12",
```

---

## 4. WebSocket Server & Periodic Plan-Expiry Refresh (`src/index.ts`)

Replaces the old upgrade handler with `attachAgoraWebSocket(server, agoraHub)` from `./agora/index.js`, adds a 60-second `agoraHub.refreshConnectedPlanStates()` sweep for live trial expiry, and preserves `await agoraHub?.shutdown()` on graceful shutdown.

```diff
--- a/src/index.ts
+++ b/src/index.ts
@@ -15,9 +15,7 @@
 import type { BackupScheduler } from './housekeeping/offsite.js';
 import type { OpsService } from './ops/service.js';
 import type { TrialReminders } from './trial-mail.js';
-import { WebSocketServer } from 'ws';
-import { Hocuspocus, type WebSocketLike } from '@hocuspocus/server';
-import type { AgoraHub } from './agora/hocuspocus.js';
+import { createAgoraUpgradeHandler, type AgoraHub } from './agora/index.js';
 
 const config = loadConfig();
 if (!config.databaseUrl) {
@@ -135,58 +133,24 @@
   }),
 );
 
-// Agora Part 1 (src/agora/WIRING.md section 5): the /agora WebSocket upgrade. app.locals.agoraHub exists only
-// while AGORA_ENABLED is on (src/app.ts), so with it off no upgrade listener is attached at all.
+// Agora Part 1 (src/agora/WIRING.md): the multiplexed /agora WebSocket server.
+// app.locals.agoraHub exists only while AGORA_ENABLED=true (src/app.ts), so with
+// it off no upgrade listener or plan-refresh timer is attached at all.
 const agoraHub = app.locals.agoraHub as AgoraHub | undefined;
+let agoraPlanTimer: ReturnType<typeof setInterval> | null = null;
 if (config.agora.enabled && agoraHub) {
-  const hocuspocus = new Hocuspocus(agoraHub.createHocuspocusConfig());
-  const wss = new WebSocketServer({ noServer: true, maxPayload: config.agora.maxPayloadBytes });
-  server.on('upgrade', async (req, socket, head) => {
-    const url = new URL(req.url ?? '/', config.appBaseUrl);
-    if (url.pathname !== '/agora') {
-      // No other upgrade is served here; answer instead of leaving the socket open.
-      socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
-      socket.destroy();
-      return;
-    }
-    let check: Awaited<ReturnType<AgoraHub['checkUpgrade']>>;
-    try {
-      check = await agoraHub.checkUpgrade(req);
-    } catch (err) {
-      // A failed session or database read refuses the upgrade; it must not become an unhandled rejection.
-      console.error('[agora] upgrade check failed', err);
-      socket.write('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
-      socket.destroy();
-      return;
-    }
-    if (!check.ok) {
-      socket.write(`HTTP/1.1 ${check.status} ${check.reason}\r\nConnection: close\r\n\r\n`);
-      socket.destroy();
-      return;
-    }
-    const user = check.user;
-    wss.handleUpgrade(req, socket, head, (ws) => {
-      let conn: ReturnType<AgoraHub['registerConnection']>;
-      try {
-        conn = agoraHub.registerConnection(user, { close: (code, reason) => ws.close(code, reason) });
-      } catch {
-        // The per-user cap was reached between the check and here (registerConnection throws): refuse, never crash.
-        ws.close(4429, 'Connection limit reached');
-        return;
-      }
-      // Hocuspocus 4.8.0's handleConnection reads nothing from the socket itself: its host hands it every message
-      // and the close (its own Server does so through crossws). The drop's WIRING.md left these two out.
-      const client = hocuspocus.handleConnection(ws as unknown as WebSocketLike, req as never, { agoraConnection: conn });
-      ws.on('message', (data: Buffer | ArrayBuffer | Buffer[]) => {
-        const bytes = Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data as ArrayBuffer);
-        client.handleMessage(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
-      });
-      ws.on('close', (code: number, reason: Buffer) => {
-        client.handleClose({ code, reason: reason.toString() });
-        agoraHub.unregisterConnection(conn.id);
-      });
-    });
+  const agoraWs = createAgoraUpgradeHandler(agoraHub);
+  server.on('upgrade', agoraWs.onUpgrade);
+  server.once('close', () => {
+    server.off('upgrade', agoraWs.onUpgrade);
+    agoraWs.close();
   });
+  // Periodically re-check connected writers' plan state so trial expiries take
+  // effect live on open WebSocket connections (flipping to read-only immediately).
+  agoraPlanTimer = setInterval(() => {
+    void agoraHub.refreshConnectedPlanStates().catch((err) => console.error('[agora] plan refresh failed', err));
+  }, 60_000);
+  agoraPlanTimer.unref();
 }
 
 const shutdown = createShutdown({
@@ -197,7 +161,7 @@
     await agoraHub?.shutdown();
     await db.end();
   },
-  timers: [purgeTimer, backupTimer, trialTimer],
+  timers: [purgeTimer, backupTimer, trialTimer, ...(agoraPlanTimer ? [agoraPlanTimer] : [])],
 });
 process.on('SIGTERM', () => void shutdown('SIGTERM'));
 process.on('SIGINT', () => void shutdown('SIGINT'));
```

---

## 5. App Assembly (`src/app.ts`)

Creates `agoraHub` only when `config.agora.enabled` is true (`AGORA_ENABLED=true`) and passes it into `accountPortalRoutes`, `manuscriptRoutes`, and `billingRoutes`. When `AGORA_ENABLED` is off, `agoraHub` stays `undefined` and no Agora route or hook runs.

```diff
--- a/src/app.ts
+++ b/src/app.ts
@@ -62,7 +62,7 @@
 import { statusPageRoutes } from './routes/status-page.js';
 import { accountAccess, type AccountAccess } from './access.js';
 import { readCookie, SESSION_COOKIE, sessionUser } from './auth.js';
-import { createAgoraApiRouter, createAgoraHub, createAgoraPageRouter } from './agora/index.js';
+import { createAgoraApiRouter, createAgoraHub, createAgoraPageRouter, type AgoraHub } from './agora/index.js';
 
 export interface AppDeps {
   db: Db;
@@ -166,36 +166,11 @@
   for (const rule of ACCESS_RULES) app.post(rule.path, gate(rule.feature));
   // The trial-ending email (once per account); index.ts runs its tick.
   app.locals.trialReminders = new TrialReminders({ db, config, billing: billingProvider, mailer: mail, now: now ?? (() => new Date()) });
-  // Accounts portal (/account + /api/account): the sign-up hook sends the
-  // email confirmation after the register response.
-  const portal = accountPortalRoutes({ db, config, mailer: mail, tasks: accountTasks, billing: billingProvider, now, limits: portalLimits });
-  // Owner-only invite sender (admin-gated). Sends through mail — the owner's Gmail in production.
-  const invite = inviteRoutes(db, config, mail);
-  // Account hardening: the security emails, after the response (src/email/security.ts).
-  const security = securityEmails({ db, config, mailer: mail, tasks: accountTasks, now });
-  // The per-account sign-in limit, shared so a password reset can lift it.
-  const signInLimit = signInLimitHandle();
-  app.use(
-    '/api/auth',
-    authRoutes(
-      db,
-      config,
-      {
-        afterRegister: signupConfirmationHook({ db, config, mailer: mail, tasks: accountTasks, billing: billingProvider, now }),
-        onSignedIn: (user, _req, sessionToken) => security.signedIn(user, sessionToken),
-        onRecoveryUsed: (user, left) => security.recoveryUsed(user, left),
-      },
-      { billing: billingProvider, now: now ?? (() => new Date()) },
-      { now, signInLimit },
-    ),
-  );
-  // P0 #5: forgot/reset password, change password, sign out everywhere.
-  app.use('/api/auth', accountRoutes(db, config, mail, accountTasks, accountLimits, signInLimit));
-  app.use('/api/manuscripts', manuscriptRoutes(db, config, accountTasks));
-  // Agora Part 1 (src/agora/WIRING.md section 4): the live co-writing hub, its HTTP API and the invite landing
-  // page. Built and mounted only while AGORA_ENABLED is on: with it off nothing here exists, /api/agora/* and
-  // /agora/* fall through to the ordinary 404s, and app.locals.agoraHub stays undefined (src/index.ts then
-  // attaches no /agora socket).
+  // Agora Part 1: build the live hub up front when AGORA_ENABLED=true so
+  // manuscripts, billing webhooks, and account deletion can coordinate with it.
+  // When AGORA_ENABLED is off, agoraHub remains undefined and nothing is mounted.
+  let agoraHub: AgoraHub | undefined;
+  let agoraDeps: Parameters<typeof createAgoraApiRouter>[0] | undefined;
   if (config.agora.enabled) {
     const agoraNow = now ?? (() => new Date());
     const agoraResolveAccess = async (userId: string): Promise<AccountAccess> => {
@@ -208,14 +183,14 @@
       const u = token ? await sessionUser(db, token) : null;
       return u ? { id: u.id, email: u.email } : null;
     };
-    const agoraHub = createAgoraHub({
+    agoraHub = createAgoraHub({
       db,
       config: config.agora,
       resolveSession: agoraResolveSession,
       resolveAccess: agoraResolveAccess,
     });
     app.locals.agoraHub = agoraHub;
-    const agoraDeps = {
+    agoraDeps = {
       db,
       config: config.agora,
       mailer: mail,
@@ -224,6 +199,35 @@
       resolveAccess: agoraResolveAccess,
       now,
     };
+  }
+  // Accounts portal (/account + /api/account): the sign-up hook sends the
+  // email confirmation after the register response.
+  const portal = accountPortalRoutes({ db, config, mailer: mail, tasks: accountTasks, billing: billingProvider, now, limits: portalLimits, agoraHub });
+  // Owner-only invite sender (admin-gated). Sends through mail — the owner's Gmail in production.
+  const invite = inviteRoutes(db, config, mail);
+  // Account hardening: the security emails, after the response (src/email/security.ts).
+  const security = securityEmails({ db, config, mailer: mail, tasks: accountTasks, now });
+  // The per-account sign-in limit, shared so a password reset can lift it.
+  const signInLimit = signInLimitHandle();
+  app.use(
+    '/api/auth',
+    authRoutes(
+      db,
+      config,
+      {
+        afterRegister: signupConfirmationHook({ db, config, mailer: mail, tasks: accountTasks, billing: billingProvider, now }),
+        onSignedIn: (user, _req, sessionToken) => security.signedIn(user, sessionToken),
+        onRecoveryUsed: (user, left) => security.recoveryUsed(user, left),
+      },
+      { billing: billingProvider, now: now ?? (() => new Date()) },
+      { now, signInLimit },
+    ),
+  );
+  // P0 #5: forgot/reset password, change password, sign out everywhere.
+  app.use('/api/auth', accountRoutes(db, config, mail, accountTasks, accountLimits, signInLimit));
+  app.use('/api/manuscripts', manuscriptRoutes(db, config, accountTasks, agoraHub ? { hub: agoraHub, mailer: mail } : undefined));
+  // Agora Part 1: mount HTTP API and invite landing page only while AGORA_ENABLED=true.
+  if (agoraDeps) {
     app.use('/api/agora', createAgoraApiRouter(agoraDeps));
     app.use('/agora', createAgoraPageRouter(agoraDeps));
   }
@@ -252,7 +256,7 @@
   }
   app.use(
     '/api/billing',
-    billingRoutes(db, config, billingProvider, now),
+    billingRoutes(db, config, billingProvider, now, agoraHub),
   );
   const hk = createHousekeepingContext(config, housekeeping);
   // Scheduled local backups + off-site copies + restore drill; the
```

---

## 6. Live Plan Lapse / Renewal on Billing Webhook (`src/routes/billing.ts`)

Pushes updated plan state immediately into open Agora WebSocket connections via `agoraHub.updateUserPlanState(...)` after `processVerifiedEvent`.

```diff
--- a/src/routes/billing.ts
+++ b/src/routes/billing.ts
@@ -4,6 +4,7 @@
 import type { Config } from '../config.js';
 import type { Db } from '../db.js';
 import { accountAccess, TRIAL_END_MIN_MS } from '../access.js';
+import { evaluateAgoraPlan, type AgoraHub } from '../agora/index.js';
 import { readCookie, requireAuth, SESSION_COOKIE, tokenHash } from '../auth.js';
 import {
   entitlementsFor,
@@ -20,6 +21,7 @@
   config: Config,
   billing: BillingProvider,
   now: () => Date = () => new Date(),
+  agoraHub?: AgoraHub,
 ): Router {
   const router = Router();
   const loaded = loadEntitlements(config);
@@ -186,7 +188,19 @@
         Array.isArray(signatureHeader) ? signatureHeader[0] : (signatureHeader ?? null),
       );
       if (!event) return res.status(400).json({ error: 'unverifiable webhook event' });
-      return res.json(await processVerifiedEvent(deps, event));
+      const result = await processVerifiedEvent(deps, event);
+      if (agoraHub) {
+        const evRow = await db.query<{ user_id: string | null }>(
+          'select user_id from billing_events where event_id = $1',
+          [event.id],
+        );
+        const uid = evRow.rows[0]?.user_id;
+        if (uid) {
+          const access = await accountAccess({ db, config, billing, now }, uid);
+          if (access) agoraHub.updateUserPlanState(uid, evaluateAgoraPlan(access));
+        }
+      }
+      return res.json(result);
     } catch (err) {
       return next(err);
     }
```

---

## 7. Outside Writes Three-Way Merge & Book Deletion Notice (`src/routes/manuscripts.ts`)

Routes `PUT /api/manuscripts/:id` (MCP `update_chapter`, Aris, or direct API writes) through `applyOutsideWriteToAgoraIfNeeded` when the manuscript belongs to an active Agora circle, and calls `notifyCircleMembersOfBookDeletion` right before `DELETE /api/manuscripts/:id`.

```diff
--- a/src/routes/manuscripts.ts
+++ b/src/routes/manuscripts.ts
@@ -10,6 +10,12 @@
 import { uuidParam } from '../ids.js';
 import { HTTP_CODES } from '../help/codes.js';
 import { collectPicRefs, collectUnusedPictures, hydrateDoc, isMissingPictureError, missingPictures, writePictureRefs } from '../pictures.js';
+import type { Mailer } from '../mailer.js';
+import {
+  applyOutsideWriteToAgoraIfNeeded,
+  notifyCircleMembersOfBookDeletion,
+  type AgoraHub,
+} from '../agora/index.js';
 
 interface ManuscriptRow {
   id: string;
@@ -81,7 +87,12 @@
   missingPictures: missing,
 });
 
-export function manuscriptRoutes(db: Db, config: Config, tasks: BackgroundTasks): Router {
+export function manuscriptRoutes(
+  db: Db,
+  config: Config,
+  tasks: BackgroundTasks,
+  agora?: { hub: AgoraHub; mailer: Mailer },
+): Router {
   const router = Router();
   // Phase 2 (MCP): the studio's cookie sessions work as before; an
   // OAuth bearer may also read (beuk:read) or write (beuk:write) the
@@ -275,6 +286,71 @@
       if (base !== null) {
         const missing = await missingPictures(db, req.user!.id, refs);
         if (missing.length) return res.status(422).json(missingBody(missing));
+        // Agora Part 1: route outside writes (PUT /api/manuscripts/:id, MCP update_chapter,
+        // Aris) through three-way merge into the live Agora Y.Docs so live typing is preserved.
+        if (agora && doc !== undefined) {
+          const existingRes = await db.query<ManuscriptRow>(
+            'select id, title, doc, revision, created_at, updated_at from manuscripts where id = $1 and user_id = $2',
+            [req.params.id, req.user!.id],
+          );
+          const existing = existingRes.rows[0];
+          if (existing && (base === '*' || existing.revision === base)) {
+            const baseDocObj = (
+              typeof existing.doc === 'string' ? JSON.parse(existing.doc) : existing.doc
+            ) as Record<string, unknown>;
+            const merged = await applyOutsideWriteToAgoraIfNeeded({
+              db,
+              hub: agora.hub,
+              manuscriptId: existing.id,
+              baseDoc: baseDocObj,
+              incomingDoc: doc,
+              actorContext: {
+                source: req.oauthGrant ? 'mcp' : 'manuscript-put',
+                userId: req.user!.id,
+              },
+            });
+            if (merged.isAgora) {
+              await db.tx(async (tx) => {
+                if (title !== undefined) {
+                  await tx.query('update manuscripts set title = $2 where id = $1 and user_id = $3', [
+                    existing.id,
+                    title,
+                    req.user!.id,
+                  ]);
+                }
+                await writePictureRefs(tx, existing.id, req.user!.id, refs);
+                if (req.oauthGrant) {
+                  const beforeJson =
+                    typeof existing.doc === 'string' ? existing.doc : JSON.stringify(existing.doc);
+                  await tx.query(
+                    `insert into mcp_writes
+                       (user_id, client_id, token_id, manuscript_id, changed_sections, bytes_before, bytes_after)
+                     values ($1, $2, $3, $4, $5, $6, $7)`,
+                    [
+                      req.user!.id,
+                      req.oauthGrant.clientId,
+                      req.oauthGrant.tokenId,
+                      existing.id,
+                      JSON.stringify(changedSections(existing.doc, doc)),
+                      Buffer.byteLength(beforeJson),
+                      Buffer.byteLength(JSON.stringify(doc)),
+                    ],
+                  );
+                }
+              });
+              const freshRes = await db.query<ManuscriptRow>(
+                'select id, title, doc, revision, created_at, updated_at from manuscripts where id = $1 and user_id = $2',
+                [existing.id, req.user!.id],
+              );
+              const fresh = freshRes.rows[0]!;
+              await collect(req.user!.id);
+              res.set('ETag', etagOf(fresh.revision));
+              observe(fresh.id, fresh.doc);
+              if (wantsMinimal(req)) return res.json({ manuscript: metadata(fresh) });
+              return res.json({ manuscript: await withDoc(req, fresh) });
+            }
+          }
+        }
         let row: ManuscriptRow | undefined;
         try {
           row = await db.tx(async (tx) => {
@@ -367,6 +443,16 @@
       // RESTRICT, so this is the only way a book with one goes), then the
       // book. Beta shares stay, detached (shares.manuscript_id set null).
       const userId = req.user!.id;
+      if (agora) {
+        await notifyCircleMembersOfBookDeletion({
+          db,
+          mailer: agora.mailer,
+          hub: agora.hub,
+          manuscriptId: req.params.id,
+          ownerUserId: userId,
+          ownerEmail: req.user!.email,
+        });
+      }
       const deleted = await db.tx(async (tx) => {
         const own = await tx.query('select id from manuscripts where id = $1 and user_id = $2 for update', [req.params.id, userId]);
         if (!own.rows.length) return false;
```

---

## 8. Account Deletion Warning & Member Cleanup (`src/routes/account-portal.ts`)

Returns `agoraWarning` (via `getOwnerDeletionWarning`) in `GET /api/account/summary` and invokes `notifyCircleMembersOfOwnerDeletion` and `cleanupMemberOnAccountDeletion` before `deleteAccount` in `POST /api/account/delete`.

```diff
--- a/src/routes/account-portal.ts
+++ b/src/routes/account-portal.ts
@@ -41,6 +41,12 @@
 import { ZipWriter } from '../account/zip.js';
 import { sendSignupEmail } from '../email/welcome.js';
 import { twoStepStatus } from '../twostep/store.js';
+import {
+  cleanupMemberOnAccountDeletion,
+  getOwnerDeletionWarning,
+  notifyCircleMembersOfOwnerDeletion,
+  type AgoraHub,
+} from '../agora/index.js';
 
 /**
  * Accounts — "your typesetting portal".
@@ -97,6 +103,7 @@
   billing: BillingProvider;
   now?: () => Date;
   limits?: PortalLimits;
+  agoraHub?: AgoraHub;
 }
 
 /** The session's user, or null — for pages, which never answer 401. */
@@ -145,7 +152,7 @@
 }
 
 export function accountPortalRoutes(deps: PortalDeps): { pages: Router; api: Router } {
-  const { db, config, mailer, tasks, billing } = deps;
+  const { db, config, mailer, tasks, billing, agoraHub } = deps;
   const now = deps.now ?? (() => new Date());
   const limits = deps.limits ?? DEFAULT_PORTAL_LIMITS;
   const lim = (l: { max: number; windowMs: number }) => new SlidingWindowLimiter(l.max, l.windowMs);
@@ -269,6 +276,7 @@
         accountPage: '/account',
         plan: await studioPlan(req.user!.id),
         twoStep: await twoStepStatus(db, req.user!.id),
+        ...(agoraHub ? { agoraWarning: await getOwnerDeletionWarning(db, req.user!.id) } : {}),
       });
     } catch (err) {
       return next(err);
@@ -455,6 +463,17 @@
         return res.status(403).json({ error: 'current password is incorrect' });
       }
       const billingOutcome = await cancelBillingForDeletedAccount({ db, billing, config }, user.id);
+      if (agoraHub) {
+        await notifyCircleMembersOfOwnerDeletion({
+          db,
+          mailer,
+          hub: agoraHub,
+          ownerUserId: user.id,
+          ownerEmail: user.email,
+          now: now(),
+        });
+        await cleanupMemberOnAccountDeletion({ db, hub: agoraHub, userId: user.id });
+      }
       const result = await deleteAccount(db, config, user.id, billingOutcome.leftForOperator);
       if (billingOutcome.leftForOperator.length) {
         console.warn(
```

