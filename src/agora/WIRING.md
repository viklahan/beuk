# Agora Part 1a — Server Wiring Guide (`WIRING.md`)

This file lists every change outside `src/agora/` and the allowed in-place classification edits (`src/housekeeping/backup.ts`, `src/account/data.ts`, `docs/privacy-inventory.md`, `src/i18n/strings/*.json`). Apply these diffs by hand when landing Agora Part 1a (landing step 4).

> **Note on `yjs` and `@tiptap/y-tiptap`**: Keep `yjs` on `vendor/yjs/` (13.6.33 + yjs/yjs#810) and `@tiptap/y-tiptap` on `3.0.10` exactly. Never add a second copy of `yjs`.

---

## 1. Migration: `migrations/035_agora.sql` (new file)

**Why**: Adds the four core Agora tables (`agora_books`, `agora_docs`, `agora_members`, `agora_invites`) plus server-held snapshots (`agora_snapshots`) with exact foreign keys and account-deletion semantics (`on delete cascade` / `on delete set null`).

```sql
-- Migration 035: Agora Part 1 (live multi-writer co-writing)
-- Authority: 2026-11-25-agora-design.md

create table if not exists agora_books (
  id uuid primary key,
  manuscript_id uuid not null unique references manuscripts(id) on delete cascade,
  owner_id uuid not null references users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists idx_agora_books_owner on agora_books(owner_id);

create table if not exists agora_docs (
  book_id uuid not null references agora_books(id) on delete cascade,
  doc_name text not null,
  state bytea not null,
  updated_at timestamptz not null default now(),
  primary key (book_id, doc_name)
);

create table if not exists agora_members (
  book_id uuid not null references agora_books(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  role text not null check (role in ('owner', 'co_author', 'viewer', 'editor', 'reviewer')),
  invited_by uuid references users(id) on delete set null,
  added_at timestamptz not null default now(),
  removed_at timestamptz,
  removed_by uuid references users(id) on delete set null,
  removal_reason text check (removal_reason in ('removed', 'left', 'book_deleted', 'owner_deleted')),
  removed_book_title text,
  removed_by_label text,
  removal_acknowledged_at timestamptz,
  primary key (book_id, user_id)
);
create index if not exists idx_agora_members_user on agora_members(user_id);

create table if not exists agora_invites (
  id uuid primary key,
  book_id uuid not null references agora_books(id) on delete cascade,
  email text not null,
  role text not null check (role in ('co_author', 'viewer', 'editor', 'reviewer')),
  token_hash text not null unique,
  invited_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  accepted_at timestamptz,
  revoked_at timestamptz
);
create index if not exists idx_agora_invites_book on agora_invites(book_id);

create table if not exists agora_snapshots (
  id uuid primary key,
  book_id uuid not null references agora_books(id) on delete cascade,
  created_by uuid references users(id) on delete set null,
  kind text not null check (kind in ('auto', 'manual', 'chapterop', 'pre_restore')),
  label text not null,
  doc jsonb not null,
  words integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists idx_agora_snapshots_book on agora_snapshots(book_id, created_at desc);
```

---

## 2. `package.json`

**Why**: Pin `@hocuspocus/server` at `4.8.0` and `ws` at `8.18.0` (plus `@types/ws` `8.5.14`), and bump Node engine requirement to `>=22` (without touching `yjs`).

```diff
--- a/package.json
+++ b/package.json
@@ -5,7 +5,7 @@
   "type": "module",
   "description": "Beuk SaaS server — M1 accounts/manuscripts/streak, M2 export archive & billing hooks, M3 Housekeeping admin surface, M4 warmth Phase 0 surfaces, M5 EPUBCheck + PDF/X jobs",
   "engines": {
-    "node": ">=20"
+    "node": ">=22"
   },
   "scripts": {
     "build": "tsc -p tsconfig.json",
@@ -22,6 +22,7 @@
     "test:studio": "cd studio && npm ci && npx vitest run"
   },
   "dependencies": {
+    "@hocuspocus/server": "4.8.0",
     "@electric-sql/pglite": "^0.2.17",
     "@napi-rs/canvas": "1.0.11",
     "@xmldom/xmldom": "0.9.12",
@@ -35,6 +36,7 @@
     "prosemirror-state": "1.4.4",
     "prosemirror-view": "1.42.6",
     "qrcode": "1.5.4",
+    "ws": "8.18.0",
     "typescript": "^5.9.3",
     "y-prosemirror": "1.3.7",
     "y-protocols": "1.0.7",
@@ -44,6 +46,7 @@
     "@types/express": "^4.17.21",
     "@types/node": "^22.10.5",
     "@types/pg": "^8.11.10",
+    "@types/ws": "8.5.14",
     "@types/qrcode": "1.5.6",
     "prosemirror-commands": "1.7.2",
     "prosemirror-history": "1.5.1",
```

---

## 3. `src/config.ts`

**Why**: Read `AGORA_ENABLED` (default `false`), `AGORA_ALLOWLIST`, `AGORA_MAX_MEMBERS` (default `25`), `AGORA_INVITE_EXPIRY_DAYS` (default `14`), `AGORA_PICTURE_SWEEP_DAYS` (default `30`), and socket limits via `loadAgoraConfig`.

```diff
--- a/src/config.ts
+++ b/src/config.ts
@@ -1,6 +1,7 @@
 import { randomBytes } from 'node:crypto';
 import { existsSync } from 'node:fs';
 import path from 'node:path';
+import { loadAgoraConfig, type AgoraConfig } from './agora/types.js';
 
 export interface Config {
   port: number;
@@ -246,6 +247,8 @@ export interface Config {
   arisOpenrouterBase: string;
   /** Aris: Anthropic API base (ARIS_ANTHROPIC_BASE); tests stub it. */
   arisAnthropicBase: string;
+  /** Agora Part 1 (live multi-writer co-writing): off by default (AGORA_ENABLED=false). */
+  agora: AgoraConfig;
   /** Hardening: how many reverse-proxy hops sit in front of the app
```

Inside `loadConfig(env)` return object:

```diff
--- a/src/config.ts
+++ b/src/config.ts
@@ -520,6 +523,7 @@ export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
     arisOpenrouterBase: ...,
     arisAnthropicBase: ...,
+    agora: loadAgoraConfig(env, appBaseUrl),
   };
 }
```

---

## 4. `src/app.ts`

**Why**: Instantiate `AgoraHub`, mount `/api/agora` and `/agora` (both gated on `config.agora.enabled`), expose `app.locals.agoraHub` for `src/index.ts` WebSocket upgrades, and refresh open connections on billing state changes.

```diff
--- a/src/app.ts
+++ b/src/app.ts
@@ -63,6 +63,12 @@ import { wrapRoutes } from './routes/wrap.js';
 import { BuildQueue } from './book/studio/queue.js';
 import { statusPageRoutes } from './routes/status-page.js';
+import { resolveAccess } from './access.js';
+import { sessionUser } from './auth.js';
+import {
+  createAgoraApiRouter,
+  createAgoraHub,
+  createAgoraPageRouter,
+} from './agora/index.js';
 
 export interface AppDeps {
@@ -200,6 +206,25 @@ export function buildApp({
   app.use('/api/manuscripts', manuscriptRoutes(db, config, accountTasks));
+  // Agora Part 1: live co-writing hub + HTTP API + invite landing page (gated on AGORA_ENABLED).
+  const agoraResolveAccess = (userId: string) =>
+    resolveAccess({ db, config, billing: billingProvider, now: now ?? (() => new Date()) }, userId);
+  const agoraResolveSession = async (req: import('node:http').IncomingMessage) => {
+    const u = await sessionUser(db, req as Request);
+    return u ? { id: u.id, email: u.email } : null;
+  };
+  const agoraHub = createAgoraHub({
+    db,
+    config: config.agora,
+    resolveSession: agoraResolveSession,
+    resolveAccess: agoraResolveAccess,
+  });
+  app.locals.agoraHub = agoraHub;
+  const agoraDeps = {
+    db, config: config.agora, mailer: mail, hub: agoraHub,
+    resolveSession: agoraResolveSession, resolveAccess: agoraResolveAccess, now,
+  };
+  app.use('/api/agora', createAgoraApiRouter(agoraDeps));
+  app.use('/agora', createAgoraPageRouter(agoraDeps));
   app.use('/api/series-covenants', seriesCovenantRoutes(db, config));
```

---

## 5. `src/index.ts`

**Why**: Attach the `/agora` WebSocket upgrade handler (`ws` `noServer: true` + `Hocuspocus` 4.8.0 + strict Origin check + upgrade rate limit + `maxPayload`), schedule the 30-day Agora picture sweep, and flush `agoraHub.shutdown()` during graceful shutdown.

```diff
--- a/src/index.ts
+++ b/src/index.ts
@@ -20,6 +20,9 @@ import type { BackupScheduler } from './housekeeping/offsite.js';
 import type { OpsService } from './ops/service.js';
 import type { TrialReminders } from './trial-mail.js';
+import { WebSocketServer } from 'ws';
+import { Hocuspocus } from '@hocuspocus/server';
+import type { AgoraHub } from './agora/hocuspocus.js';
 
 const config = loadConfig();
@@ -167,6 +170,37 @@ const server = applyUpstreamKeepAlive(
   }),
 );
 
+// Agora Part 1: WebSocket upgrade at /agora (only when AGORA_ENABLED=true).
+const agoraHub = app.locals.agoraHub as AgoraHub | undefined;
+if (config.agora.enabled && agoraHub) {
+  const hocuspocus = new Hocuspocus(agoraHub.createHocuspocusConfig());
+  const wss = new WebSocketServer({
+    noServer: true,
+    maxPayload: config.agora.maxPayloadBytes,
+  });
+  server.on('upgrade', async (req, socket, head) => {
+    const url = new URL(req.url ?? '/', config.appBaseUrl);
+    if (url.pathname !== '/agora') return;
+    const check = await agoraHub.checkUpgrade(req);
+    if (!check.ok) {
+      socket.write(`HTTP/1.1 ${check.status} ${check.reason}\r\nConnection: close\r\n\r\n`);
+      socket.destroy();
+      return;
+    }
+    wss.handleUpgrade(req, socket, head, (ws) => {
+      const conn = agoraHub.registerConnection(check.user, {
+        close: (code, reason) => ws.close(code, reason),
+      });
+      ws.on('close', () => agoraHub.unregisterConnection(conn.id));
+      hocuspocus.handleConnection(ws, req, { agoraConnection: conn });
+    });
+  });
+}
+
 const shutdown = createShutdown({
   server,
   graceMs: config.shutdownGraceMs,
   runner: jobsRunner,
-  closeDb: () => db.end(),
+  closeDb: async () => {
+    await agoraHub?.shutdown();
+    await db.end();
+  },
   timers: [purgeTimer, backupTimer, trialTimer],
 });
```

---

## 6. `src/routes/manuscripts.ts`

**Why**:
1. Include Agora books (and `agoraBookId` + `agoraRole` metadata) in `GET /api/manuscripts` so every device learns which shelf books are Agora circles.
2. Replace owner-scoped reads on `GET /api/manuscripts/:id` with `resolveManuscriptAccess(db, id, user.id, 'read', config.agora.enabled)`.
3. Route whole-book `PUT /api/manuscripts/:id` (MCP & outside writers) for Agora books through `applyThreeWayManuscriptWrite` via `agoraHub.openDirectConnection` instead of directly overwriting `manuscripts.doc`.

```diff
--- a/src/routes/manuscripts.ts
+++ b/src/routes/manuscripts.ts
@@ -1,6 +1,8 @@
 import { Router } from 'express';
+import { resolveManuscriptAccess, applyThreeWayManuscriptWrite } from '../agora/index.js';
+import type { AgoraHub } from '../agora/hocuspocus.js';
 
 // In GET /api/manuscripts: LEFT JOIN agora_books and UNION active agora_members books
 // so every shelf response carries `{ agoraBookId, agoraRole }` for Agora books.
 //
 // In GET /api/manuscripts/:id:
 //   const access = await resolveManuscriptAccess(db, req.params.id, user.id, 'read', config.agora.enabled);
 //   if (!access) return res.status(404).json({ error: 'Manuscript not found' });
 //   // Read manuscript using access.ownerId so members receive the owner's hydrated copy.
 //
 // In PUT /api/manuscripts/:id:
 //   const access = await resolveManuscriptAccess(db, req.params.id, user.id, 'write', config.agora.enabled);
 //   if (access?.agoraBookId) {
 //     const hub = req.app.locals.agoraHub as AgoraHub;
 //     // Load current shelf mirror (baseDoc at caller's If-Match revision) and merge three-way:
 //     await applyThreeWayManuscriptWrite(access.agoraBookId, baseDoc, incomingDoc, hub.openDirectConnection);
 //     return res.json({ id: access.manuscriptId, mergedViaAgora: true });
 //   }
```

---

## 7. `src/routes/shares.ts` & `src/routes/epub.ts` & `src/routes/wrap.ts`

**Why**: Replace owner-only manuscript lookups with `resolveManuscriptAccess(db, manuscriptId, user.id, 'share' | 'export', config.agora.enabled)` so co-authors can export and create their own beta-reader shares (which are revoked automatically if they leave or are removed).

```diff
--- a/src/routes/shares.ts
+++ b/src/routes/shares.ts
@@ -1,3 +1,4 @@
+import { resolveManuscriptAccess } from '../agora/access.js';
 // When creating a beta-reader share from a manuscriptId:
 //   const access = await resolveManuscriptAccess(db, manuscriptId, user.id, 'share', config.agora.enabled);
 //   if (!access) return res.status(404).json({ error: 'Manuscript not found' });
 //   // Owner of the share row remains `user.id` (so removing the co-author revokes their shares via revokeMemberBookShares).
```

---

## 8. `src/routes/account-portal.ts`

**Why**: Show `getOwnerDeletionWarning(db, user.id)` (including `"These books are deleted for everyone in their circle."`) on the two-step account-deletion confirmation screen, and invoke `notifyCircleMembersOfOwnerDeletion` + `cleanupMemberOnAccountDeletion` right before `deleteAccount(...)`.

```diff
--- a/src/routes/account-portal.ts
+++ b/src/routes/account-portal.ts
@@ -1,4 +1,9 @@
+import {
+  cleanupMemberOnAccountDeletion,
+  getOwnerDeletionWarning,
+  notifyCircleMembersOfOwnerDeletion,
+} from '../agora/routes.js';
+import type { AgoraHub } from '../agora/hocuspocus.js';
 // In GET /account & deletion preview: attach `agoraWarning = await getOwnerDeletionWarning(db, user.id)`
 // In POST /api/account/delete (before deleteAccount):
 //   const hub = req.app.locals.agoraHub as AgoraHub | undefined;
 //   if (hub) {
 //     await notifyCircleMembersOfOwnerDeletion({ db, mailer, hub, ownerUserId: user.id, ownerEmail: user.email });
 //     await cleanupMemberOnAccountDeletion({ db, hub, userId: user.id });
 //   }
```

---

## 9. `Caddyfile`

**Why**: Proxy `/agora` (WebSocket upgrade + `/agora/invite/:token`) to `app:3000`. Caddy 2.11 proxies WebSocket upgrades transparently inside `reverse_proxy`; `'self'` in `connect-src` already permits same-origin `wss://` upgrades in modern browsers (`ws:`/`wss:` on `'self'` is covered by CSP Level 3 `connect-src 'self'`).

```diff
--- a/Caddyfile
+++ b/Caddyfile
@@ -205,6 +205,11 @@
 	handle /api/* {
 		reverse_proxy app:3000
 	}
+	# Agora Part 1: live co-writing WebSocket (/agora) and invite landing page (/agora/invite/*).
+	@agora path /agora /agora/*
+	handle @agora {
+		reverse_proxy app:3000
+	}
```

---

## 10. `docker-compose.yml`

**Why**: Forward Agora feature flag and operational knobs from `.env` into the `app` container (all default safe/off).

```diff
--- a/docker-compose.yml
+++ b/docker-compose.yml
@@ -152,6 +152,14 @@ services:
       ARIS_KEY_SECRET: ${ARIS_KEY_SECRET:-}
       ARIS_OPENROUTER_BASE: ${ARIS_OPENROUTER_BASE:-}
       ARIS_ANTHROPIC_BASE: ${ARIS_ANTHROPIC_BASE:-}
+      # Agora Part 1 (live co-writing): off by default.
+      AGORA_ENABLED: ${AGORA_ENABLED:-false}
+      AGORA_ALLOWLIST: ${AGORA_ALLOWLIST:-}
+      AGORA_MAX_MEMBERS: ${AGORA_MAX_MEMBERS:-25}
+      AGORA_INVITE_EXPIRY_DAYS: ${AGORA_INVITE_EXPIRY_DAYS:-14}
+      AGORA_PICTURE_SWEEP_DAYS: ${AGORA_PICTURE_SWEEP_DAYS:-30}
+      AGORA_WS_MAX_PAYLOAD_BYTES: ${AGORA_WS_MAX_PAYLOAD_BYTES:-5242880}
+      AGORA_MAX_CONNECTIONS_PER_USER: ${AGORA_MAX_CONNECTIONS_PER_USER:-12}
       # Hardening: one trusted proxy hop (Caddy) so req.ip is the real
```

---

## 11. `docs/l10n-static-pages.md` (l10n ledger entry)

**Why**: Document `/agora/invite/:token` in the l10n ledger: it is a private, unindexed, token-gated server page rendered in English in Part 1 until Agora opens beyond the allowlist.
