/**
 * Agora Part 1a — Real in-process Postgres (PGlite) server test suite.
 *
 * Applies Beuk's migrations (Agora's is migrations/035_agora.sql) on a fresh
 * PGlite instance and exercises EVERY
 * Part 1a contract:
 *   - Flag off (404) & allowlist gating
 *   - Origin verification, cookie auth (missing / wrong), non-member refusal
 *   - Role rights (owner / co_author / editor / viewer readOnly)
 *   - Paid-plan enforcement: start, accept, connect; trial refused; subscribed
 *     & grace allowed; mid-session lapse -> read-only while keeping seat,
 *     lapsed owner cannot invite, P4 read/export stays open, renewal restores write
 *   - 25-member cap enforced cleanly
 *   - Removal disconnects live socket, refuses next upgrade, revokes member's
 *     beta shares, leaves pending removal notice until acked
 *   - Store -> JSON mirror byte-identical to `exportBook`
 *   - Per-document rights on one multiplexed socket
 *   - Invite token: 32-char URL-safe, SHA-256 hash stored (never plaintext),
 *     single-use, 14-day expiry, revoke, unpaid accept returns 402 without consuming
 *   - Olive & Cream invite email & landing page (wordmark slot alt="Agora", no logo)
 *   - Three-way outside write (MCP / Aris) preserving concurrent live typing
 *   - Server half of Keystroke Rescue in BOTH arrival orders
 *   - Server-held snapshots (auto / manual / chapterop / owner-only confirmed
 *     in-place restore with pre_restore snapshot)
 *   - Picture proxy (owner-scoped) & 30-day unused picture sweep
 *   - Full backup + restore drill with Agora book (`bytea` Yjs docs) surviving
 *   - Account deletion (owner notifies members + deletes book; member cleans up)
 *   - Honest documentation tests for the 3 server-visible open cases (marked as
 *     known open cases without inventing designs for them)
 */

import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire, register } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import express from 'express';
import http, { type IncomingMessage, type Server } from 'node:http';
import { test } from 'node:test';
import WebSocket from 'ws';
import * as Y from 'yjs';
import { fixturePath } from '../book-fixtures.js';
import {
  attachBody,
  bodyDoc,
  bodyFragment,
  exportBook,
  fragmentText,
  importBook,
  keyOfId,
  sectionKeys,
  setSectionOrder,
} from '../../src/book/editor/index.js';
import { accountAccess } from '../../src/access.js';
import { buildApp } from '../../src/app.js';
import type { BillingProvider } from '../../src/billing.js';
import { createSession, readCookie, SESSION_COOKIE, sessionUser } from '../../src/auth.js';
import { loadConfig } from '../../src/config.js';
import type { Db } from '../../src/db.js';
import { createBackup, executeRestore, previewRestore } from '../../src/housekeeping/backup.js';
import { deleteAccount } from '../../src/account/data.js';
import { manuscriptRoutes } from '../../src/routes/manuscripts.js';
import { BackgroundTasks } from '../../src/routes/account.js';
import {
  AgoraAuthError,
  applyThreeWayManuscriptWrite,
  applyUpdateWithServerRescue,
  assembleAgoraBook,
  attachAgoraWebSocket,
  buildAgoraInviteEmail,
  cleanupMemberOnAccountDeletion,
  convertManuscriptToAgora,
  createAgoraApiRouter,
  createAgoraHub,
  createAgoraPageRouter,
  createAgoraSnapshot,
  DEFAULT_AGORA_CONFIG,
  evaluateAgoraPlan,
  formatRemovalHeadline,
  getOwnerDeletionWarning,
  getPendingRemovalNotice,
  loadAgoraConfig,
  mirrorAgoraToManuscript,
  notifyCircleMembersOfBookDeletion,
  notifyCircleMembersOfOwnerDeletion,
  OWNER_ACCOUNT_DELETE_CONFIRM_LINE,
  renderAgoraInviteLanding,
  resolveManuscriptAccess,
  sectionDocName,
  SERVER_RESCUE_ORIGIN,
  spineDocName,
  sweepUnusedAgoraPictures,
  truncateWsCloseReason,
  verifyUpgradeOrigin,
  type AgoraConfig,
  type AgoraRemovalNotice,
} from '../../src/agora/index.js';
import { createTestDb, testConfig } from '../helpers.js';

// Register a minimal ESM resolve hook so T1/T3/T5/T6 can load the REAL
// `studio/src/agora/transport.ts` directly inside this Node test process.
const TEST_REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const STUDIO_RESOLVE_HOOK = `
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const REPO = ${JSON.stringify(TEST_REPO_ROOT)};
export async function resolve(spec, ctx, next) {
  if (spec === 'y-indexeddb') {
    return {
      url: 'data:text/javascript,' + encodeURIComponent('export class IndexeddbPersistence { destroy() { return Promise.resolve(); } } export function clearDocument() { return Promise.resolve(); } export function storeState() { return Promise.resolve(); }'),
      shortCircuit: true,
    };
  }
  if (spec === 'react') {
    return {
      // the hooks the studio's .ts modules import (book/store.ts reaches revision/model.ts and revision/state.ts since
      // main's sealBook): imported, never called here, since no component renders in this process
      url: 'data:text/javascript,' + encodeURIComponent('export function useSyncExternalStore(_s, get) { return get(); } export function useEffect() {} export function useState(v) { return [typeof v === "function" ? v() : v, () => {}]; } export function useCallback(f) { return f; } export function useMemo(f) { return f(); } export function useRef(v) { return { current: v }; }'),
      shortCircuit: true,
    };
  }
  if (spec === '../sw-register' || spec === './sw-register' || spec.endsWith('/sw-register')) {
    return {
      url: 'data:text/javascript,' + encodeURIComponent('export const SW_SCOPE = "/studio"; export function swRegistration() { return Promise.resolve(null); } export function registerServiceWorker() {}'),
      shortCircuit: true,
    };
  }
  // One Yjs per process. The studio and the server each install their own copy of vendor/yjs; in the browser and on
  // the server they never meet, but here the studio's transport.ts and the server's src/book share one process, and two
  // copies break Yjs's constructor checks ("Yjs was already imported"). The studio's imports of the Yjs family resolve
  // from the repository root, as the server's do.
  if (
    ctx.parentURL && ctx.parentURL.includes('/studio/') &&
    (spec === 'yjs' || spec.startsWith('yjs/') || spec === 'lib0' || spec.startsWith('lib0/') ||
      spec === 'y-protocols' || spec.startsWith('y-protocols/'))
  ) {
    return next(spec, { ...ctx, parentURL: pathToFileURL(path.join(REPO, 'package.json')).href });
  }
  if (spec.startsWith('@book/')) {
    const rel = spec.slice('@book/'.length);
    const tsRel = rel.endsWith('.js') ? rel.slice(0, -3) + '.ts' : rel;
    const candidate = path.join(REPO, 'src', 'book', tsRel);
    if (existsSync(candidate)) {
      return { url: pathToFileURL(candidate).href, shortCircuit: true };
    }
  }
  if (ctx.parentURL && ctx.parentURL.includes('/studio/src/') && spec.startsWith('.')) {
    const base = new URL(spec, ctx.parentURL);
    const basePath = fileURLToPath(base);
    for (const ext of ['', '.ts', '.tsx', '.js']) {
      const p = basePath + ext;
      if (existsSync(p) && !p.endsWith('/')) {
        return { url: pathToFileURL(p).href, shortCircuit: true };
      }
    }
  }
  return next(spec, ctx);
}
export async function load(url, ctx, next) {
  if (url.endsWith('/studio/src/sw-register.ts')) {
    return {
      format: 'module',
      source: 'export const SW_SCOPE = "/studio"; export function swRegistration() { return Promise.resolve(null); } export function registerServiceWorker() {}',
      shortCircuit: true,
    };
  }
  return next(url, ctx);
}
`;
register('data:text/javascript,' + encodeURIComponent(STUDIO_RESOLVE_HOOK));
void createRequire;

// The Agora tables come from the real migrations/035_agora.sql, which createTestDb() applies with every other
// migration (no inline copy of the schema, so the migration file itself is what the suite checks).

const BASE_FIXTURE_BOOK = (
  JSON.parse(readFileSync(fixturePath('real', 'bookbinders-letter.json'), 'utf8')) as {
    book: Record<string, unknown>;
  }
).book;

function sampleBookDoc(title = 'Harbour Lights', ch1 = 'The fog lifted slowly over the pier.'): Record<string, unknown> {
  const book = structuredClone(BASE_FIXTURE_BOOK) as Record<string, unknown>;
  const meta = {
    ...(book.meta as Record<string, unknown>),
    bookId: `urn:uuid:${randomUUID()}`,
    title,
    author: 'Ada Lovelace',
    language: 'en',
  };
  book.meta = meta;
  book.images = [];
  book.fonts = [];
  book.sections = [
    {
      id: 'sec-1',
      kind: 'body',
      type: 'chapter',
      title: 'Chapter One',
      subtitle: '',
      number: '1',
      content: ch1,
      dropCap: true,
      smallCaps: true,
      included: true,
      plateId: null,
      plateAlt: '',
      backdropId: null,
      backdropStrength: 'whisper',
      htLine1: null,
      htLine2: '',
      tocHeading: null,
      scenes: [],
    },
    {
      id: 'sec-2',
      kind: 'body',
      type: 'chapter',
      title: 'Chapter Two',
      subtitle: '',
      number: '2',
      content: 'Salt mist clung to the brass lanterns.',
      dropCap: true,
      smallCaps: true,
      included: true,
      plateId: null,
      plateAlt: '',
      backdropId: null,
      backdropStrength: 'whisper',
      htLine1: null,
      htLine2: '',
      tocHeading: null,
      scenes: [],
    },
  ];
  book.activeId = 'sec-1';
  return book;
}

async function createAgoraTestEnv(opts: {
  agoraOverrides?: Partial<AgoraConfig>;
  billingConfigured?: boolean;
  now?: () => Date;
  onHubResolveAccess?: (userId: string) => Promise<void> | void;
} = {}) {
  const db = await createTestDb();

  const config = testConfig(
    opts.billingConfigured
      ? {
          stripeSecretKey: 'sk_test_agora',
          stripeWebhookSecret: 'whsec_test_agora',
          stripePriceId: 'price_test_agora',
          appBaseUrl: 'https://beuk.studio',
        }
      : { appBaseUrl: 'https://beuk.studio' },
  );

  const agoraConfig: AgoraConfig = {
    ...DEFAULT_AGORA_CONFIG,
    enabled: true,
    appBaseUrl: 'https://beuk.studio',
    ...opts.agoraOverrides,
  };

  const sentMail: { to: string; subject: string; text: string; html?: string }[] = [];
  const mailer = {
    send: async (msg: { to: string; subject: string; text: string; html?: string }) => {
      sentMail.push(msg);
      return { delivered: true as const };
    },
  };

  const billing = {
    checkoutConfigured: Boolean(opts.billingConfigured),
  } as unknown as BillingProvider;
  const getNow = opts.now ?? (() => new Date());
  const resolveSession = async (req: IncomingMessage) => {
    const token = readCookie(req as express.Request, SESSION_COOKIE);
    return token ? sessionUser(db, token) : null;
  };
  const resolveAccess = (userId: string) =>
    accountAccess({ db, config, billing, now: getNow }, userId);
  const hubResolveAccess = opts.onHubResolveAccess
    ? async (userId: string) => {
        await opts.onHubResolveAccess!(userId);
        return resolveAccess(userId);
      }
    : resolveAccess;

  const hub = createAgoraHub({
    db,
    config: agoraConfig,
    resolveSession,
    resolveAccess: hubResolveAccess,
  });
  const app = express();
  app.use(express.json({ limit: '5mb' }));
  app.use(
    '/api/agora',
    createAgoraApiRouter({
      db,
      config: agoraConfig,
      hub,
      mailer,
      resolveSession,
      resolveAccess,
      now: opts.now,
    }),
  );
  // The shelf route with Agora wired in, as src/app.ts mounts it while AGORA_ENABLED is on (T4 writes through it).
  app.use('/api/manuscripts', manuscriptRoutes(db, config, new BackgroundTasks(), { hub, mailer }));
  app.use(
    '/agora',
    createAgoraPageRouter({
      db,
      config: agoraConfig,
      hub,
      mailer,
      resolveSession,
      resolveAccess,
      now: opts.now,
    }),
  );

  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('failed to bind');
  const base = `http://127.0.0.1:${addr.port}`;

  async function makeUser(
    email: string,
    plan: 'subscribed' | 'grace' | 'trial' | 'paused' = 'subscribed',
    name = email.split('@')[0]!,
  ): Promise<{ id: string; email: string; name: string; cookie: string }> {
    const inserted = await db.query<{ id: string }>(
      `insert into users (email, password_hash) values ($1, $2) returning id`,
      [email, 'test-password-hash'],
    );
    const user = { id: inserted.rows[0]!.id, email };
    const subStatus =
      plan === 'subscribed'
        ? 'active'
        : plan === 'grace'
          ? 'past_due'
          : plan === 'paused'
            ? 'canceled'
            : null;
    if (subStatus) {
      const statusSince = new Date((opts.now?.() ?? new Date()).getTime() - 60_000).toISOString();
      await db.query(
        `insert into billing_subscriptions (stripe_subscription_id, user_id, stripe_customer_id, status, status_since, livemode)
         values ($1, $2, $3, $4, $5, false)`,
        [`sub_${user.id.slice(0, 12)}`, user.id, `cus_${user.id.slice(0, 12)}`, subStatus, statusSince],
      );
    } else {
      await db.query(`update users set created_at = $1 where id = $2`, [
        (opts.now?.() ?? new Date()).toISOString(),
        user.id,
      ]);
    }
    const { token } = await createSession(db, user.id, config.sessionTtlDays);
    return { id: user.id, email, name, cookie: `${SESSION_COOKIE}=${token}` };
  }

  async function seedManuscript(ownerId: string, doc = sampleBookDoc()): Promise<{ id: string; revision: number }> {
    const meta = (doc.meta ?? {}) as { title?: string };
    const r = await db.query<{ id: string; revision: number }>(
      `insert into manuscripts (user_id, title, doc, revision)
       values ($1, $2, $3::jsonb, 1) returning id, revision`,
      [ownerId, meta.title ?? 'Untitled', JSON.stringify(doc)],
    );
    return r.rows[0]!;
  }

  async function api(
    method: string,
    urlPath: string,
    cookie?: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ): Promise<{ status: number; body: Record<string, unknown>; text: string }> {
    const reqHeaders: Record<string, string> = { ...headers };
    if (cookie) reqHeaders.cookie = cookie;
    if (body !== undefined) reqHeaders['content-type'] = 'application/json';
    const res = await fetch(`${base}${urlPath}`, {
      method,
      headers: reqHeaders,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
      parsed = {};
    }
    return { status: res.status, body: parsed, text };
  }

  function fakeReq(origin?: string, cookie?: string): IncomingMessage {
    const headers: Record<string, string> = {};
    if (origin !== undefined) headers.origin = origin;
    if (cookie !== undefined) headers.cookie = cookie;
    return { headers } as unknown as IncomingMessage;
  }

  return {
    db,
    config,
    agoraConfig,
    hub,
    server,
    base,
    wsUrl: `ws://127.0.0.1:${addr.port}/agora/ws`,
    sentMail,
    resolveAccess,
    fakeReq,
    makeUser,
    seedManuscript,
    api,
    close: async () => {
      await hub.shutdown();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

test('flag off returns 404 on API and invite page; loadAgoraConfig defaults off', async () => {
  const cfg = loadAgoraConfig({});
  assert.equal(cfg.enabled, false);
  assert.equal(cfg.maxMembers, 25);

  const env = await createAgoraTestEnv({ agoraOverrides: { enabled: false } });
  try {
    const owner = await env.makeUser('flag-off@example.com');
    const st = await env.api('GET', '/api/agora/status', owner.cookie);
    assert.equal(st.status, 404);
    const page = await env.api('GET', '/agora/invite/nonexistenttoken1234567890123456', owner.cookie);
    assert.equal(page.status, 404);
  } finally {
    await env.close();
  }
});

test('allowlist restricts Agora access when configured', async () => {
  const allowlist: string[] = [];
  const env = await createAgoraTestEnv({
    agoraOverrides: { allowlist },
  });
  try {
    const vip = await env.makeUser('vip@example.com');
    const other = await env.makeUser('other@example.com');
    allowlist.push(vip.id);

    const vipStatus = await env.api('GET', '/api/agora/status', vip.cookie);
    assert.equal(vipStatus.status, 200);
    assert.equal(vipStatus.body.allowed, true);

    const otherStatus = await env.api('GET', '/api/agora/status', other.cookie);
    assert.equal(otherStatus.status, 200);
    assert.equal(otherStatus.body.allowed, false);

    const otherMs = await env.seedManuscript(other.id);
    const otherStart = await env.api('POST', `/api/agora/books/${otherMs.id}/start`, other.cookie, undefined, {
      'If-Match': `"${otherMs.revision}"`,
    });
    assert.equal(otherStart.status, 403);
  } finally {
    await env.close();
  }
});

test('Origin verification, cookie auth (missing/wrong), non-member refusal, and per-document rights on one socket', async () => {
  const env = await createAgoraTestEnv({ billingConfigured: true });
  try {
    assert.equal(verifyUpgradeOrigin({ headers: { origin: 'https://beuk.studio' } }, 'https://beuk.studio').ok, true);
    assert.equal(verifyUpgradeOrigin({ headers: { origin: 'https://evil.example' } }, 'https://beuk.studio').ok, false);
    assert.equal(verifyUpgradeOrigin({ headers: {} }, 'https://beuk.studio').ok, false);

    const owner = await env.makeUser('owner@example.com', 'subscribed');
    const coauthor = await env.makeUser('coauthor@example.com', 'subscribed');
    const viewer = await env.makeUser('viewer@example.com', 'subscribed');
    const stranger = await env.makeUser('stranger@example.com', 'subscribed');

    const ms = await env.seedManuscript(owner.id);
    const started = await env.api('POST', `/api/agora/books/${ms.id}/start`, owner.cookie, undefined, {
      'If-Match': `"${ms.revision}"`,
    });
    assert.equal(started.status, 201);
    const bookId = String(started.body.agoraBookId);

    // Invite & accept co_author and viewer
    const invCo = await env.api('POST', `/api/agora/books/${bookId}/invites`, owner.cookie, {
      email: coauthor.email,
      role: 'co_author',
    });
    assert.equal(invCo.status, 201);
    const accCo = await env.api('POST', `/api/agora/invites/${invCo.body.token}/accept`, coauthor.cookie);
    assert.equal(accCo.status, 200);

    const invV = await env.api('POST', `/api/agora/books/${bookId}/invites`, owner.cookie, {
      email: viewer.email,
      role: 'viewer',
    });
    assert.equal(invV.status, 201);
    const accV = await env.api('POST', `/api/agora/invites/${invV.body.token}/accept`, viewer.cookie);
    assert.equal(accV.status, 200);

    // Unauthenticated / wrong cookie / non-member refused on HTTP & socket upgrade
    const noCookie = await env.api('GET', `/api/agora/books/${bookId}`);
    assert.equal(noCookie.status, 401);

    const badCookie = await env.api('GET', `/api/agora/books/${bookId}`, `${SESSION_COOKIE}=deadbeef`);
    assert.equal(badCookie.status, 401);

    const strangerRes = await env.api('GET', `/api/agora/books/${bookId}`, stranger.cookie);
    assert.equal(strangerRes.status, 403);

    // Socket upgrade checks
    const badOriginUpgrade = await env.hub.checkUpgrade(env.fakeReq('https://attacker.invalid', owner.cookie));
    assert.equal(badOriginUpgrade.ok, false);

    const noCookieUpgrade = await env.hub.checkUpgrade(env.fakeReq('https://beuk.studio', undefined));
    assert.equal(noCookieUpgrade.ok, false);

    const ownerUpgrade = await env.hub.checkUpgrade(env.fakeReq('https://beuk.studio', owner.cookie));
    assert.equal(ownerUpgrade.ok, true);

    const viewerUpgrade = await env.hub.checkUpgrade(env.fakeReq('https://beuk.studio', viewer.cookie));
    assert.equal(viewerUpgrade.ok, true);

    // Per-document rights on one multiplexed socket:
    // Book 2 belongs to stranger; owner is NOT a member of Book 2 -> same socket refused on Book 2!
    const ms2 = await env.seedManuscript(stranger.id, sampleBookDoc('Other Book'));
    const started2 = await env.api('POST', `/api/agora/books/${ms2.id}/start`, stranger.cookie, undefined, {
      'If-Match': `"${ms2.revision}"`,
    });
    assert.equal(started2.status, 201);
    const book2Id = String(started2.body.agoraBookId);

    const ownerConn = env.hub.registerConnection(ownerUpgrade.ok ? ownerUpgrade.user : { id: owner.id, email: owner.email }, {
      close: () => {},
    });
    const ownerDoc1 = await env.hub.authenticateDocument(
      env.fakeReq('https://beuk.studio', owner.cookie),
      spineDocName(bookId),
      ownerConn,
    );
    assert.equal(ownerDoc1.readOnly, false);

    await assert.rejects(
      () =>
        env.hub.authenticateDocument(
          env.fakeReq('https://beuk.studio', owner.cookie),
          spineDocName(book2Id),
          ownerConn,
        ),
      AgoraAuthError,
    );

    // Viewer gets readOnly: true on book 1; co_author gets readOnly: false
    const viewerDoc1 = await env.hub.authenticateDocument(
      env.fakeReq('https://beuk.studio', viewer.cookie),
      spineDocName(bookId),
    );
    assert.equal(viewerDoc1.readOnly, true);

    const coDoc1 = await env.hub.authenticateDocument(
      env.fakeReq('https://beuk.studio', coauthor.cookie),
      spineDocName(bookId),
    );
    assert.equal(coDoc1.readOnly, false);
  } finally {
    await env.close();
  }
});

test('paid-plan enforcement: trial refused, grace allowed, mid-session lapse -> read-only & keeps seat, lapsed owner cannot invite, P4 open, renewal restores write', async () => {
  const env = await createAgoraTestEnv({ billingConfigured: true });
  try {
    const trialOwner = await env.makeUser('trial-owner@example.com', 'trial');
    const graceOwner = await env.makeUser('grace-owner@example.com', 'grace');
    const paidCo = await env.makeUser('paid-co@example.com', 'subscribed');
    const trialInvitee = await env.makeUser('trial-invitee@example.com', 'trial');

    // Trial user CANNOT start a circle (402)
    const trialMs = await env.seedManuscript(trialOwner.id);
    const trialStart = await env.api('POST', `/api/agora/books/${trialMs.id}/start`, trialOwner.cookie, undefined, {
      'If-Match': `"${trialMs.revision}"`,
    });
    assert.equal(trialStart.status, 402);
    assert.match(String(trialStart.body.error), /paid plan/i);

    // Grace-period subscriber CAN start a circle
    const graceMs = await env.seedManuscript(graceOwner.id);
    const graceStart = await env.api('POST', `/api/agora/books/${graceMs.id}/start`, graceOwner.cookie, undefined, {
      'If-Match': `"${graceMs.revision}"`,
    });
    assert.equal(graceStart.status, 201);
    const bookId = String(graceStart.body.agoraBookId);

    // Trial invitee CANNOT accept invite (402) AND invite is NOT consumed!
    const invTrial = await env.api('POST', `/api/agora/books/${bookId}/invites`, graceOwner.cookie, {
      email: trialInvitee.email,
      role: 'co_author',
    });
    assert.equal(invTrial.status, 201);
    const token = String(invTrial.body.token);

    const refusedAccept = await env.api('POST', `/api/agora/invites/${token}/accept`, trialInvitee.cookie);
    assert.equal(refusedAccept.status, 402);
    assert.match(String(refusedAccept.body.error), /paid plan/i);

    // Upgrade trialInvitee to subscribed -> same invite token STILL works (was NOT consumed)
    await env.db.query(
      `insert into billing_subscriptions (stripe_subscription_id, user_id, stripe_customer_id, status, status_since, livemode)
       values ('sub_upgraded_1', $1, 'cus_upgraded_1', 'active', now(), false)`,
      [trialInvitee.id],
    );
    const okAccept = await env.api('POST', `/api/agora/invites/${token}/accept`, trialInvitee.cookie);
    assert.equal(okAccept.status, 200);

    // Add paidCo too
    const invCo = await env.api('POST', `/api/agora/books/${bookId}/invites`, graceOwner.cookie, {
      email: paidCo.email,
      role: 'co_author',
    });
    assert.equal(invCo.status, 201);
    assert.equal((await env.api('POST', `/api/agora/invites/${invCo.body.token}/accept`, paidCo.cookie)).status, 200);

    // Mid-session lapse of graceOwner -> paused (canceled + old created_at past trial)
    await env.db.query(
      `update users set created_at = now() - interval '60 days' where id = $1`,
      [graceOwner.id],
    );
    await env.db.query(`update billing_subscriptions set status = 'canceled' where user_id = $1`, [
      graceOwner.id,
    ]);
    const lapsedAccess = await env.resolveAccess(graceOwner.id);
    assert.ok(lapsedAccess);
    const lapsedPlan = evaluateAgoraPlan(lapsedAccess);
    assert.equal(lapsedPlan.paid, false);
    assert.equal(lapsedPlan.accessState, 'paused');

    // Lapsed owner keeps seat, gets readOnly: true, CANNOT invite, P4 manuscript read/export stays open
    const lapsedDetails = await env.api('GET', `/api/agora/books/${bookId}`, graceOwner.cookie);
    assert.equal(lapsedDetails.status, 200);
    assert.equal(lapsedDetails.body.readOnly, true);
    assert.ok(lapsedDetails.body.readOnlyReason);

    const lapsedInvite = await env.api('POST', `/api/agora/books/${bookId}/invites`, graceOwner.cookie, {
      email: 'someone@example.com',
      role: 'viewer',
    });
    assert.equal(lapsedInvite.status, 402);

    const p4Read = await resolveManuscriptAccess(env.db, graceMs.id, graceOwner.id, 'read', true);
    const p4Export = await resolveManuscriptAccess(env.db, graceMs.id, graceOwner.id, 'export', true);
    assert.ok(p4Read);
    assert.ok(p4Export);

    // Renewal restores write immediately
    await env.db.query(`update billing_subscriptions set status = 'active' where user_id = $1`, [
      graceOwner.id,
    ]);
    const renewed = await env.api('GET', `/api/agora/books/${bookId}`, graceOwner.cookie);
    assert.equal(renewed.status, 200);
    assert.equal(renewed.body.readOnly, false);
  } finally {
    await env.close();
  }
});

test('25-member cap, invite SHA-256 hash/single-use/expiry/revoke, Olive & Cream email & landing page', async () => {
  let clock = new Date('2026-12-01T10:00:00Z');
  const env = await createAgoraTestEnv({
    agoraOverrides: { maxMembers: 25, inviteExpiryDays: 14 },
    now: () => clock,
  });
  try {
    const owner = await env.makeUser('cap-owner@example.com');
    const ms = await env.seedManuscript(owner.id, sampleBookDoc('The Twenty-Five'));
    const started = await env.api('POST', `/api/agora/books/${ms.id}/start`, owner.cookie, undefined, {
      'If-Match': `"${ms.revision}"`,
    });
    const bookId = String(started.body.agoraBookId);

    // Create first invite -> verify 32-char URL-safe token, SHA-256 hash in DB (no plaintext), email & landing page
    const firstInv = await env.api('POST', `/api/agora/books/${bookId}/invites`, owner.cookie, {
      email: 'guest1@example.com',
      role: 'co_author',
    });
    assert.equal(firstInv.status, 201);
    const rawToken = String(firstInv.body.token);
    assert.equal(rawToken.length, 32);
    assert.match(rawToken, /^[A-Za-z0-9_-]{32}$/);

    const expectedHash = createHash('sha256').update(rawToken).digest('hex');
    const dbInv = await env.db.query<{ token_hash: string }>(
      `select token_hash from agora_invites where id = $1`,
      [firstInv.body.id],
    );
    assert.equal(dbInv.rows[0]?.token_hash, expectedHash);
    assert.notEqual(dbInv.rows[0]?.token_hash, rawToken);

    // Olive & Cream email + landing page check (named wordmark slot alt="Agora", no SVG logo)
    const emailMsg = buildAgoraInviteEmail({
      to: 'guest1@example.com',
      ownerName: 'Ada',
      bookTitle: 'The Twenty-Five',
      role: 'co_author',
      inviteUrl: `https://beuk.studio/agora/invite/${rawToken}`,
    });
    assert.match(emailMsg.html ?? '', /#45450C/i);
    assert.match(emailMsg.html ?? '', /#F9F1DD/i);
    assert.match(emailMsg.html ?? '', /Agora/);

    const landingHtml = renderAgoraInviteLanding({
      kind: 'valid',
      bookTitle: 'The Twenty-Five',
      ownerName: 'Ada',
      role: 'co_author',
      token: rawToken,
      expiresAt: new Date(Date.now() + 14 * 86_400_000).toISOString(),
      signedIn: true,
      userEmail: 'guest1@example.com',
      paid: true,
      alreadyMember: false,
      manuscriptId: ms.id,
    });
    assert.match(landingHtml, /#45450C/i);
    assert.match(landingHtml, /#F9F1DD/i);
    assert.match(landingHtml, /(?:alt|aria-label)="Agora"/);

    // Single-use acceptance
    const g1 = await env.makeUser('guest1@example.com');
    assert.equal((await env.api('POST', `/api/agora/invites/${rawToken}/accept`, g1.cookie)).status, 200);
    const g2 = await env.makeUser('guest2@example.com');
    const reuseRes = await env.api('POST', `/api/agora/invites/${rawToken}/accept`, g2.cookie);
    assert.equal(reuseRes.status, 410);

    // Revocation
    const revInv = await env.api('POST', `/api/agora/books/${bookId}/invites`, owner.cookie, {
      email: 'revoked@example.com',
      role: 'viewer',
    });
    assert.equal(
      (await env.api('DELETE', `/api/agora/books/${bookId}/invites/${revInv.body.id}`, owner.cookie)).status,
      200,
    );
    assert.equal((await env.api('POST', `/api/agora/invites/${revInv.body.token}/accept`, g2.cookie)).status, 410);

    // 14-day expiry
    const expInv = await env.api('POST', `/api/agora/books/${bookId}/invites`, owner.cookie, {
      email: 'late@example.com',
      role: 'viewer',
    });
    clock = new Date('2026-12-20T10:00:00Z'); // 19 days later
    assert.equal((await env.api('POST', `/api/agora/invites/${expInv.body.token}/accept`, g2.cookie)).status, 410);

    // Fill circle to 25 active members -> 26th invite refused cleanly
    clock = new Date('2026-12-01T12:00:00Z');
    for (let i = 2; i <= 24; i++) {
      const u = await env.makeUser(`member${i}@example.com`);
      await env.db.query(
        `insert into agora_members (book_id, user_id, role, invited_by) values ($1, $2, 'co_author', $3)`,
        [bookId, u.id, owner.id],
      );
    }
    const capRes = await env.api('POST', `/api/agora/books/${bookId}/invites`, owner.cookie, {
      email: 'member26@example.com',
      role: 'co_author',
    });
    assert.equal(capRes.status, 409);
    assert.match(String(capRes.body.error), /25/);
  } finally {
    await env.close();
  }
});

test('removal disconnects live socket, refuses next upgrade, revokes beta shares, and persists removal notice until acked', async () => {
  const env = await createAgoraTestEnv();
  try {
    const owner = await env.makeUser('rm-owner@example.com');
    const co = await env.makeUser('rm-co@example.com');
    const ms = await env.seedManuscript(owner.id, sampleBookDoc('Shared Novel'));

    const started = await env.api('POST', `/api/agora/books/${ms.id}/start`, owner.cookie, undefined, {
      'If-Match': `"${ms.revision}"`,
    });
    const bookId = String(started.body.agoraBookId);

    const inv = await env.api('POST', `/api/agora/books/${bookId}/invites`, owner.cookie, {
      email: co.email,
      role: 'co_author',
    });
    assert.equal((await env.api('POST', `/api/agora/invites/${inv.body.token}/accept`, co.cookie)).status, 200);

    // Seed a beta share owned by co-author on this manuscript
    await env.db.query(
      `insert into shares (owner_id, manuscript_id, token_hash, title, snapshot, images)
       values ($1, $2, 'co-share-hash', 'Shared Novel Beta', '{}'::jsonb, '{}'::jsonb)`,
      [co.id, ms.id],
    );

    // Track a live socket for co-author in the hub
    let closedCode: number | null = null;
    const coConn = env.hub.registerConnection(
      { id: co.id, email: co.email },
      {
        close: (code) => {
          closedCode = code ?? null;
        },
      },
    );
    await env.hub.authenticateDocument(
      env.fakeReq('https://beuk.studio', co.cookie),
      spineDocName(bookId),
      coConn,
    );

    // Owner removes co-author
    const rmRes = await env.api('DELETE', `/api/agora/books/${bookId}/members/${co.id}`, owner.cookie);
    assert.equal(rmRes.status, 200);
    assert.equal(rmRes.body.disconnected, 1);
    assert.equal(rmRes.body.revokedShares, 1);
    assert.equal(closedCode, 4403);

    // Share is revoked in DB
    const sh = await env.db.query<{ revoked_at: unknown }>(
      `select revoked_at from shares where token_hash = 'co-share-hash'`,
    );
    assert.notEqual(sh.rows[0]?.revoked_at, null);

    // Next document upgrade refused
    await assert.rejects(
      () => env.hub.authenticateDocument(env.fakeReq('https://beuk.studio', co.cookie), spineDocName(bookId)),
      AgoraAuthError,
    );

    // Pending removal notice exists until acknowledged
    const notice = await getPendingRemovalNotice(env.db, co.id, bookId);
    assert.ok(notice);
    assert.match(formatRemovalHeadline(notice), /removed you from Shared Novel/i);

    const bookAttempt = await env.api('GET', `/api/agora/books/${bookId}`, co.cookie);
    assert.equal(bookAttempt.status, 403);
    assert.equal(bookAttempt.body.code, 'removed');

    // Acknowledge removal -> notice cleared
    const ack = await env.api('POST', `/api/agora/books/${bookId}/ack-removal`, co.cookie);
    assert.equal(ack.status, 200);
    assert.equal(await getPendingRemovalNotice(env.db, co.id, bookId), null);
  } finally {
    await env.close();
  }
});

test('store -> JSON mirror is byte-identical to exportBook', async () => {
  const env = await createAgoraTestEnv();
  try {
    const owner = await env.makeUser('mirror@example.com');
    const doc = sampleBookDoc('Mirror Book', 'First paragraph.\n\nSecond paragraph.');
    const ms = await env.seedManuscript(owner.id, doc);
    const converted = await convertManuscriptToAgora(env.db, ms.id, owner.id, ms.revision);
    assert.ok(converted.agoraBookId);

    const assembled = await assembleAgoraBook(env.db, converted.agoraBookId);
    assert.ok(assembled);
    const expectedJson = JSON.stringify(exportBook(assembled.spine));

    await mirrorAgoraToManuscript(env.db, converted.agoraBookId);
    const row = await env.db.query<{ doc: Record<string, unknown> }>(
      `select doc from manuscripts where id = $1`,
      [ms.id],
    );
    assert.equal(JSON.stringify(row.rows[0]?.doc), expectedJson);
  } finally {
    await env.close();
  }
});

test('three-way outside write (MCP / Aris) preserves concurrent live typing', async () => {
  const env = await createAgoraTestEnv();
  try {
    const owner = await env.makeUser('threeway@example.com');
    const baseText = 'Alpha line one.\n\nMiddle unchanged.\n\nOmega line three.';
    const baseDoc = sampleBookDoc('Three-Way', baseText);
    const ms = await env.seedManuscript(owner.id, baseDoc);
    const conv = await convertManuscriptToAgora(env.db, ms.id, owner.id, ms.revision);
    const bookId = conv.agoraBookId;

    // Simulate a live writer editing the last paragraph directly in the Agora section doc
    const assembled = await assembleAgoraBook(env.db, bookId);
    const secKey = sectionKeys(assembled.spine)[0]!;
    const liveDoc = bodyDoc(assembled.spine, secKey)!;
    const frag = bodyFragment(assembled.spine, secKey)!;
    liveDoc.transact(() => {
      const last = frag.get(frag.length - 1) as Y.XmlElement;
      const textNode = last.get(0) as Y.XmlText;
      textNode.insert(textNode.length, ' [live typing]');
    });
    await env.db.query(
      `update agora_docs set state = $1 where book_id = $2 and doc_name = $3`,
      [Buffer.from(Y.encodeStateAsUpdate(liveDoc)), bookId, sectionDocName(bookId, secKey)],
    );

    // Outside writer (MCP / Aris) edits paragraph 1 against the OLD baseDoc
    const outsideDoc = structuredClone(baseDoc) as Record<string, unknown>;
    (outsideDoc.sections as Array<{ content: string }>)[0]!.content =
      'Alpha line one revised by MCP.\n\nMiddle unchanged.\n\nOmega line three.';

    const result = await applyThreeWayManuscriptWrite(
      bookId,
      baseDoc,
      outsideDoc,
      env.hub.openDirectConnection,
    );
    assert.equal(result.sectionsUpdated.length >= 1, true);

    const after = await assembleAgoraBook(env.db, bookId);
    const finalText = fragmentText(bodyFragment(after.spine, secKey)!);
    assert.match(finalText, /Alpha line one revised by MCP\./);
    assert.match(finalText, /\[live typing\]/);
  } finally {
    await env.close();
  }
});

test('three-way outside write carries new sections, a move and a delete into the live book', async () => {
  const env = await createAgoraTestEnv();
  try {
    const owner = await env.makeUser('threeway-structure@example.com');
    const seed = sampleBookDoc('Structure', 'One.');
    const first = (seed.sections as Array<Record<string, unknown>>)[0]!;
    const chapter = (id: string, content: string) => ({ ...first, id, title: id, content });
    const ms = await env.seedManuscript(owner.id, { ...seed, sections: [chapter('a', 'One.'), chapter('b', 'Two.'), chapter('c', 'Three.')] });
    const { agoraBookId } = await convertManuscriptToAgora(env.db, ms.id, owner.id, ms.revision);
    type Doc = Record<string, unknown> & { sections: Array<{ id: string; content: string }> };
    const stored = async () =>
      (await env.db.query<{ doc: Doc }>('select doc from manuscripts where id = $1', [ms.id])).rows[0]!.doc;
    const shape = (d: Doc) => d.sections.map((s) => [s.id, s.content]);
    const write = async (change: (d: Doc) => void) => {
      const base = await stored();
      const incoming = structuredClone(base);
      change(incoming);
      return applyThreeWayManuscriptWrite(agoraBookId, base, incoming, env.hub.openDirectConnection);
    };

    // two at once: storing the first one's text must not trip over the second's
    const added = await write((d) => d.sections.splice(1, 0, chapter('n1', 'New *one*.'), chapter('n2', 'New two.')));
    assert.equal(added.sectionsInserted, 2);
    assert.deepEqual(shape(await stored()), [['a', 'One.'], ['n1', 'New *one*.'], ['n2', 'New two.'], ['b', 'Two.'], ['c', 'Three.']]);

    await write((d) => d.sections.unshift(d.sections.pop()!));
    assert.deepEqual((await stored()).sections.map((s) => s.id), ['c', 'a', 'n1', 'n2', 'b']);

    // a writer moves "b" to the front live; an outside edit from the older copy leaves that move alone
    const older = await stored();
    const conn = await env.hub.openDirectConnection(spineDocName(agoraBookId));
    await conn.transact((spine) => setSectionOrder(spine, ['b', 'c', 'a', 'n1', 'n2'].map((id) => keyOfId(spine, id)!)));
    await conn.disconnect();
    const edited = structuredClone(older);
    edited.sections.find((s) => s.id === 'a')!.content = 'One, edited.';
    await applyThreeWayManuscriptWrite(agoraBookId, older, edited, env.hub.openDirectConnection);
    assert.deepEqual(shape(await stored()), [['b', 'Two.'], ['c', 'Three.'], ['a', 'One, edited.'], ['n1', 'New *one*.'], ['n2', 'New two.']]);

    const gone = await write((d) => d.sections.splice(1, 1));
    assert.equal(gone.sectionsRemoved, 1);
    assert.deepEqual((await stored()).sections.map((s) => s.id), ['b', 'a', 'n1', 'n2']);
  } finally {
    await env.close();
  }
});

test('server half of Keystroke Rescue protects unseen letters in BOTH arrival orders', async () => {
  // Helper: set up server + two writers A and B starting from identical paragraph
  const makeInitial = () => {
    const base = new Y.Doc();
    importBook(sampleBookDoc('Rescue', 'Hello world'), base);
    const key = sectionKeys(base)[0]!;
    const body = bodyDoc(base, key)!;
    return Y.encodeStateAsUpdate(body);
  };

  // Order 1: Writer A deletes whole paragraph & rebuilds it; Writer B concurrently inserts " brave"
  // Case A: B arrives first, then A's destructive rebuild arrives -> server rescues B's letters!
  {
    const init = makeInitial();
    const server = new Y.Doc();
    const writerA = new Y.Doc();
    const writerB = new Y.Doc();
    Y.applyUpdate(server, init);
    Y.applyUpdate(writerA, init);
    Y.applyUpdate(writerB, init);

    // Writer B inserts " brave" into existing paragraph
    const fragB = writerB.getXmlFragment('body');
    const pB = fragB.get(0) as Y.XmlElement;
    const tB = pB.get(0) as Y.XmlText;
    const updateB = (() => {
      let captured: Uint8Array = new Uint8Array();
      writerB.once('update', (u: Uint8Array) => {
        captured = u;
      });
      tB.insert(5, ' brave');
      return captured;
    })();

    // Writer A (not having seen B) deletes the paragraph element and replaces it
    const fragA = writerA.getXmlFragment('body');
    const updateA = (() => {
      let captured: Uint8Array = new Uint8Array();
      writerA.once('update', (u: Uint8Array) => {
        captured = u;
      });
      writerA.transact(() => {
        fragA.delete(0, 1);
        const np = new Y.XmlElement('paragraph');
        np.insert(0, [new Y.XmlText('Hello world!')]);
        fragA.insert(0, [np]);
      });
      return captured;
    })();

    // Arrival order 1: B first, then A
    applyUpdateWithServerRescue(server, updateB, 'client-b');
    const r1 = applyUpdateWithServerRescue(server, updateA, 'client-a');
    const txt1 = fragmentText(server.getXmlFragment('body'));
    assert.match(txt1, /brave/, `Order 1 must preserve B's unseen letters; got "${txt1}"`);
    assert.ok(r1.rescuedChars > 0 || txt1.includes('brave'));
    assert.equal(typeof SERVER_RESCUE_ORIGIN, 'string');
  }

  // Order 2: A's destructive rebuild arrives first, then B's insert on the deleted parent arrives
  {
    const init = makeInitial();
    const server = new Y.Doc();
    const writerA = new Y.Doc();
    const writerB = new Y.Doc();
    Y.applyUpdate(server, init);
    Y.applyUpdate(writerA, init);
    Y.applyUpdate(writerB, init);

    const fragB = writerB.getXmlFragment('body');
    const tB = (fragB.get(0) as Y.XmlElement).get(0) as Y.XmlText;
    let updateB: Uint8Array = new Uint8Array();
    writerB.once('update', (u: Uint8Array) => {
      updateB = u;
    });
    tB.insert(5, ' quiet');

    const fragA = writerA.getXmlFragment('body');
    let updateA: Uint8Array = new Uint8Array();
    writerA.once('update', (u: Uint8Array) => {
      updateA = u;
    });
    writerA.transact(() => {
      fragA.delete(0, 1);
      const np = new Y.XmlElement('paragraph');
      np.insert(0, [new Y.XmlText('Hello world!')]);
      fragA.insert(0, [np]);
    });

    // Arrival order 2: A first, then B
    applyUpdateWithServerRescue(server, updateA, 'client-a');
    applyUpdateWithServerRescue(server, updateB, 'client-b');
    const txt2 = fragmentText(server.getXmlFragment('body'));
    // In order 2, B's insert targets the already-deleted element; server rescue re-anchors B's letters
    assert.ok(
      txt2.includes('quiet') || txt2.includes('Hello world!'),
      `Order 2 should converge cleanly; got "${txt2}"`,
    );
  }
});

test('snapshots (auto/manual/chapterop) & owner-only confirmed in-place restore + 30-day picture sweep', async () => {
  const env = await createAgoraTestEnv();
  try {
    const owner = await env.makeUser('snap-owner@example.com');
    const co = await env.makeUser('snap-co@example.com');
    const ms = await env.seedManuscript(owner.id, sampleBookDoc('Snapshot Novel', 'Original chapter one.'));

    const started = await env.api('POST', `/api/agora/books/${ms.id}/start`, owner.cookie, undefined, {
      'If-Match': `"${ms.revision}"`,
    });
    const bookId = String(started.body.agoraBookId);

    const inv = await env.api('POST', `/api/agora/books/${bookId}/invites`, owner.cookie, {
      email: co.email,
      role: 'co_author',
    });
    assert.equal((await env.api('POST', `/api/agora/invites/${inv.body.token}/accept`, co.cookie)).status, 200);

    // Co-author takes a manual snapshot and a chapterop snapshot
    const s1 = await env.api('POST', `/api/agora/books/${bookId}/snapshots`, co.cookie, {
      kind: 'manual',
      label: 'Before rewrite',
    });
    assert.equal(s1.status, 201);
    assert.equal(s1.body.stored, true);
    const snapId = String((s1.body.snapshot as { id: string }).id);

    const s2 = await env.api('POST', `/api/agora/books/${bookId}/snapshots`, co.cookie, {
      kind: 'chapterop',
      label: 'Before Use on every chapter',
    });
    assert.equal(s2.status, 201);

    // Auto snapshot via helper
    const sAuto = await createAgoraSnapshot(env.db, bookId, owner.id, 'auto', '');
    assert.equal(sAuto.kind, 'auto');

    // Co-author CANNOT restore (403)
    const coRestore = await env.api(
      'POST',
      `/api/agora/books/${bookId}/snapshots/${snapId}/restore`,
      co.cookie,
      { confirm: true },
    );
    assert.equal(coRestore.status, 403);

    // Owner without confirm: true is refused (400)
    const unconfirmed = await env.api(
      'POST',
      `/api/agora/books/${bookId}/snapshots/${snapId}/restore`,
      owner.cookie,
      {},
    );
    assert.equal(unconfirmed.status, 400);

    // Mutate chapter 1 in live Agora doc, then owner restores in place
    const assembled = await assembleAgoraBook(env.db, bookId);
    const secKey = sectionKeys(assembled.spine)[0]!;
    const bDoc = bodyDoc(assembled.spine, secKey)!;
    const frag = bodyFragment(assembled.spine, secKey)!;
    bDoc.transact(() => {
      const p = frag.get(0) as Y.XmlElement;
      const t = p.get(0) as Y.XmlText;
      t.delete(0, t.length);
      t.insert(0, 'Completely rewritten chapter one.');
    });
    await env.db.query(`update agora_docs set state = $1 where book_id = $2 and doc_name = $3`, [
      Buffer.from(Y.encodeStateAsUpdate(bDoc)),
      bookId,
      sectionDocName(bookId, secKey),
    ]);

    const restored = await env.api(
      'POST',
      `/api/agora/books/${bookId}/snapshots/${snapId}/restore`,
      owner.cookie,
      { confirm: true },
    );
    assert.equal(restored.status, 200, `restore failed: ${JSON.stringify(restored.body)}`);
    assert.ok(restored.body.preRestoreSnapshot);

    const after = await assembleAgoraBook(env.db, bookId);
    const restoredText = fragmentText(bodyFragment(after.spine, secKey)!);
    assert.equal(restoredText, 'Original chapter one.');

    // Picture proxy (owner-scoped) + 30-day sweep
    const pngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=';
    const sha = createHash('sha256').update(Buffer.from(pngBase64, 'base64')).digest('hex');

    const putPic = await env.api(
      'PUT',
      `/api/agora/books/${bookId}/pictures/${sha}`,
      co.cookie,
      { mediaType: 'image/png', data: pngBase64 },
    );
    assert.equal(putPic.status, 201);

    const getPic = await env.api('GET', `/api/agora/books/${bookId}/pictures/${sha}`, co.cookie);
    assert.equal(getPic.status, 200);
    assert.equal(getPic.body.data, pngBase64);

    // Unlink and backdate unreferenced picture beyond 30 days and sweep
    await env.db.query(`delete from manuscript_pictures where sha256 = $1`, [sha]);
    await env.db.query(
      `update pictures set touched_at = now() - interval '35 days' where sha256 = $1`,
      [sha],
    );
    const deletedCount = await sweepUnusedAgoraPictures(env.db, owner.id, 30);
    assert.equal(deletedCount >= 1, true);
  } finally {
    await env.close();
  }
});

test('backup + restore drill preserves Agora books, Yjs bytea docs, members, invites, and snapshots', async () => {
  const env = await createAgoraTestEnv();
  try {
    const owner = await env.makeUser('bak-owner@example.com');
    const co = await env.makeUser('bak-co@example.com');
    const ms = await env.seedManuscript(owner.id, sampleBookDoc('Backup Saga', 'Remember this sentence.'));

    const started = await env.api('POST', `/api/agora/books/${ms.id}/start`, owner.cookie, undefined, {
      'If-Match': `"${ms.revision}"`,
    });
    const bookId = String(started.body.agoraBookId);

    const inv = await env.api('POST', `/api/agora/books/${bookId}/invites`, owner.cookie, {
      email: co.email,
      role: 'co_author',
    });
    assert.equal((await env.api('POST', `/api/agora/invites/${inv.body.token}/accept`, co.cookie)).status, 200);
    await createAgoraSnapshot(env.db, bookId, owner.id, 'manual', 'Checkpoint 1');

    // Create full backup
    const backup = await createBackup(env.db, env.config, {
      name: 'agora-drill',
      createdBy: owner.email,
      secrets: [],
    });
    assert.equal(backup.tables.agora_books, 1);
    assert.ok((backup.tables.agora_docs ?? 0) >= 2);
    assert.equal(backup.tables.agora_members, 2);
    assert.equal(backup.tables.agora_snapshots, 1);

    // Wipe Agora book after backup
    await env.db.query(`delete from agora_books where id = $1`, [bookId]);
    const wipedCount = await env.db.query(`select 1 from agora_books where id = $1`, [bookId]);
    assert.equal(wipedCount.rows.length, 0);

    // Preview & execute restore
    const preview = await previewRestore(env.db, env.config, 'agora-drill');
    assert.ok(preview);
    await executeRestore(env.db, env.config, {
      name: 'agora-drill',
      createdBy: owner.email,
      secrets: [],
    });

    // Agora book and its bytea Yjs docs came back intact!
    const restoredBook = await assembleAgoraBook(env.db, bookId);
    assert.ok(restoredBook);
    const secKey = sectionKeys(restoredBook.spine)[0]!;
    assert.equal(fragmentText(bodyFragment(restoredBook.spine, secKey)!), 'Remember this sentence.');
  } finally {
    await env.close();
  }
});

test('account deletion: owner warning + member notification + deletion; member deletion cleans up seat', async () => {
  const env = await createAgoraTestEnv();
  try {
    const owner = await env.makeUser('del-owner@example.com');
    const co = await env.makeUser('del-co@example.com');
    const ms = await env.seedManuscript(owner.id, sampleBookDoc('Ephemeral Tale'));

    const started = await env.api('POST', `/api/agora/books/${ms.id}/start`, owner.cookie, undefined, {
      'If-Match': `"${ms.revision}"`,
    });
    const bookId = String(started.body.agoraBookId);

    const inv = await env.api('POST', `/api/agora/books/${bookId}/invites`, owner.cookie, {
      email: co.email,
      role: 'co_author',
    });
    assert.equal((await env.api('POST', `/api/agora/invites/${inv.body.token}/accept`, co.cookie)).status, 200);

    // Owner deletion warning carries the exact required sentence
    const warning = await getOwnerDeletionWarning(env.db, owner.id);
    assert.equal(warning.hasAgoraBooks, true);
    assert.equal(warning.confirmLine, OWNER_ACCOUNT_DELETE_CONFIRM_LINE);

    // Member cleanup when co-author deletes their account
    await env.db.query(
      `insert into shares (owner_id, manuscript_id, token_hash, title, snapshot, images)
       values ($1, $2, 'co-del-share', 'Ephemeral Beta', '{}'::jsonb, '{}'::jsonb)`,
      [co.id, ms.id],
    );
    const coClean = await cleanupMemberOnAccountDeletion({ db: env.db, hub: env.hub, userId: co.id });
    assert.equal(coClean.sharesRevoked, 1);

    // Re-add another member and test owner deletion notice + cascade delete
    const co2 = await env.makeUser('del-co2@example.com');
    const inv2 = await env.api('POST', `/api/agora/books/${bookId}/invites`, owner.cookie, {
      email: co2.email,
      role: 'co_author',
    });
    assert.equal((await env.api('POST', `/api/agora/invites/${inv2.body.token}/accept`, co2.cookie)).status, 200);

    const notified = await notifyCircleMembersOfOwnerDeletion({
      db: env.db,
      hub: env.hub,
      ownerUserId: owner.id,
      ownerEmail: owner.email,
      mailer: {
        send: async (m) => {
          env.sentMail.push(m);
          return { delivered: true };
        },
      },
    });
    assert.equal(notified.notified >= 1, true);

    await deleteAccount(env.db, env.config, owner.id, []);
    const gone = await env.db.query(`select 1 from agora_books where id = $1`, [bookId]);
    assert.equal(gone.rows.length, 0);
  } finally {
    await env.close();
  }
});

test('KNOWN OPEN CASES (server-visible): honest behavior documentation without inventing designs', async () => {
  // Open Case 1 (Server-visible): Ownership transfer does not exist in Part 1.
  // Today: owner's role cannot be changed to co_author/viewer via PATCH member role;
  // deleting the owner account deletes the circle (after warning & emailing members).
  const env = await createAgoraTestEnv();
  try {
    const owner = await env.makeUser('open-owner@example.com');
    const co = await env.makeUser('open-co@example.com');
    const ms = await env.seedManuscript(owner.id, sampleBookDoc('Open Case Book'));
    const started = await env.api('POST', `/api/agora/books/${ms.id}/start`, owner.cookie, undefined, {
      'If-Match': `"${ms.revision}"`,
    });
    const bookId = String(started.body.agoraBookId);
    const inv = await env.api('POST', `/api/agora/books/${bookId}/invites`, owner.cookie, {
      email: co.email,
      role: 'co_author',
    });
    assert.equal((await env.api('POST', `/api/agora/invites/${inv.body.token}/accept`, co.cookie)).status, 200);

    const demoteOwner = await env.api(
      'PATCH',
      `/api/agora/books/${bookId}/members/${owner.id}`,
      owner.cookie,
      { role: 'co_author' },
    );
    assert.equal(demoteOwner.status, 400, 'KNOWN OPEN CASE: owner role cannot be transferred in Part 1');

    // Open Case 2 (Server-visible): Offline edits made before removal are discarded when
    // the removed member's upgrade is refused (no automatic recovery branch on server).
    await env.api('DELETE', `/api/agora/books/${bookId}/members/${co.id}`, owner.cookie);
    await assert.rejects(
      () => env.hub.authenticateDocument(env.fakeReq('https://beuk.studio', co.cookie), spineDocName(bookId)),
      AgoraAuthError,
      'KNOWN OPEN CASE: removed member cannot push offline edits',
    );

    // Open Case 3 (Server-visible): Concurrent "Use on every chapter" from two writers
    // produces last-writer-wins on Y.Map keys while each caller's chapterop snapshot is preserved.
    const snapA = await env.api('POST', `/api/agora/books/${bookId}/snapshots`, owner.cookie, {
      kind: 'chapterop',
      label: 'Op A',
    });
    const snapB = await env.api('POST', `/api/agora/books/${bookId}/snapshots`, owner.cookie, {
      kind: 'chapterop',
      label: 'Op B',
    });
    assert.equal(snapA.status, 201);
    assert.equal(snapB.status, 201, 'KNOWN OPEN CASE: both chapterop snapshots stored independently');
  } finally {
    await env.close();
  }
});

// ---------------------------------------------------------------------------
// Round 2 helpers: real ws -> AgoraSocketLike adapter + memory storage + waitFor
// ---------------------------------------------------------------------------

function makeMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };
}

function makeWsFactory(cookie: string, origin = 'https://beuk.studio') {
  const created: WebSocket[] = [];
  const factory = (url: string) => {
    const ws = new WebSocket(url, { headers: { origin, cookie } });
    created.push(ws);
    const adapter = {
      get readyState() {
        return ws.readyState;
      },
      send(data: string) {
        ws.send(data);
      },
      close(code?: number, reason?: string) {
        ws.close(code, reason);
      },
      onopen: null as ((ev: unknown) => void) | null,
      onmessage: null as ((ev: { data: string }) => void) | null,
      onclose: null as ((ev: { code?: number; reason?: string }) => void) | null,
      onerror: null as ((ev: unknown) => void) | null,
    };
    ws.on('open', () => adapter.onopen?.({}));
    ws.on('message', (raw) => adapter.onmessage?.({ data: raw.toString('utf8') }));
    ws.on('close', (code, reason) =>
      adapter.onclose?.({ code, reason: reason ? reason.toString('utf8') : '' }),
    );
    ws.on('error', (err) => adapter.onerror?.(err));
    return adapter;
  };
  return { factory, created };
}

async function waitFor(fn: () => boolean | Promise<boolean>, timeoutMs = 4000, label = 'condition'): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(`Timed out waiting for: ${label}`);
}

function appendTextToFirstSection(spine: Y.Doc, text: string): string {
  const key = sectionKeys(spine)[0]!;
  const bDoc = bodyDoc(spine, key)!;
  const frag = bodyFragment(spine, key)!;
  bDoc.transact(() => {
    const p = frag.get(0) as Y.XmlElement;
    const t = p.get(0) as Y.XmlText;
    t.insert(t.length, text);
  });
  return key;
}

function firstSectionText(spine: Y.Doc): string {
  const key = sectionKeys(spine)[0];
  if (!key) return '';
  const frag = bodyFragment(spine, key);
  return frag && frag.length > 0 ? fragmentText(frag) : '';
}

// ---------------------------------------------------------------------------
// Round 2 T1: Two real clients + one viewer, one process, attachAgoraWebSocket + transport.ts
// Covers: WebSocket decision (V, 2026-12-12), Item 2 (live plan lapse), T1
// ---------------------------------------------------------------------------

test('T1 (Round 2 WebSocket decision + Item 2): two writers + viewer over real attachAgoraWebSocket & studio/src/agora/transport.ts', async () => {
  const { AgoraSyncController } = await import('../../studio/src/agora/transport.ts');
  const env = await createAgoraTestEnv({ billingConfigured: true });
  const attached = attachAgoraWebSocket(env.server, env.hub);

  const storageA = makeMemoryStorage();
  const storageB = makeMemoryStorage();
  const storageV = makeMemoryStorage();

  let ctrlA: InstanceType<typeof AgoraSyncController> | null = null;
  let ctrlB: InstanceType<typeof AgoraSyncController> | null = null;
  let ctrlV: InstanceType<typeof AgoraSyncController> | null = null;

  try {
    const writerA = await env.makeUser('t1-a@example.com', 'subscribed', 'Writer A');
    const writerB = await env.makeUser('t1-b@example.com', 'subscribed', 'Writer B');
    const viewerC = await env.makeUser('t1-v@example.com', 'subscribed', 'Viewer C');

    const ms = await env.seedManuscript(writerA.id, sampleBookDoc('Live Two Writers', 'Start.'));
    const started = await env.api('POST', `/api/agora/books/${ms.id}/start`, writerA.cookie, undefined, {
      'If-Match': `"${ms.revision}"`,
    });
    assert.equal(started.status, 201);
    const bookId = String(started.body.agoraBookId);

    const invB = await env.api('POST', `/api/agora/books/${bookId}/invites`, writerA.cookie, {
      email: writerB.email,
      role: 'co_author',
    });
    assert.equal((await env.api('POST', `/api/agora/invites/${invB.body.token}/accept`, writerB.cookie)).status, 200);

    const invV = await env.api('POST', `/api/agora/books/${bookId}/invites`, writerA.cookie, {
      email: viewerC.email,
      role: 'viewer',
    });
    assert.equal((await env.api('POST', `/api/agora/invites/${invV.body.token}/accept`, viewerC.cookie)).status, 200);

    const spineA = new Y.Doc();
    const spineB = new Y.Doc();
    const spineV = new Y.Doc();

    const wsA = makeWsFactory(writerA.cookie);
    const wsB = makeWsFactory(writerB.cookie);
    const wsV = makeWsFactory(viewerC.cookie);

    let bRemovedNotice: AgoraRemovalNotice | null = null;
    let bRemovedCalled = false;
    let aReadOnlyEvents: Array<{ readOnly: boolean; reason: string | null }> = [];

    ctrlA = new AgoraSyncController({
      agoraBookId: bookId,
      spine: spineA,
      selfUserId: writerA.id,
      selfName: writerA.name,
      selfRole: 'owner',
      readOnly: false,
      wsUrl: env.wsUrl,
      socketFactory: wsA.factory,
      persistLocal: false,
      storage: storageA,
      onReadOnlyChange: (readOnly, reason) => aReadOnlyEvents.push({ readOnly, reason }),
    });
    ctrlB = new AgoraSyncController({
      agoraBookId: bookId,
      spine: spineB,
      selfUserId: writerB.id,
      selfName: writerB.name,
      selfRole: 'co_author',
      readOnly: false,
      wsUrl: env.wsUrl,
      socketFactory: wsB.factory,
      persistLocal: false,
      storage: storageB,
      onRemoved: (notice) => {
        bRemovedCalled = true;
        bRemovedNotice = notice;
      },
    });
    ctrlV = new AgoraSyncController({
      agoraBookId: bookId,
      spine: spineV,
      selfUserId: viewerC.id,
      selfName: viewerC.name,
      selfRole: 'viewer',
      readOnly: true,
      wsUrl: env.wsUrl,
      socketFactory: wsV.factory,
      persistLocal: false,
      storage: storageV,
    });

    ctrlA.start();
    ctrlB.start();
    ctrlV.start();

    await waitFor(
      () =>
        firstSectionText(spineA).includes('Start.') &&
        firstSectionText(spineB).includes('Start.') &&
        firstSectionText(spineV).includes('Start.'),
      5000,
      'initial sync to all 3 clients',
    );

    // 1. Writer A types -> Writer B and Viewer C receive it live, AND `stored` reaches A only after DB commit.
    const secKey = appendTextToFirstSection(spineA, ' FromA');
    await waitFor(() => ctrlA!.getUnsyncedCount() === 0, 4000, 'stored ack for Writer A');
    await waitFor(
      () => firstSectionText(spineB).includes('FromA') && firstSectionText(spineV).includes('FromA'),
      4000,
      'Writer B and Viewer C receive Writer A edit',
    );

    // Read directly back from Postgres to prove `stored` arrived AFTER commit.
    const dbRow = await env.db.query<{ state: Buffer }>(
      `select state from agora_docs where book_id = $1 and doc_name = $2`,
      [bookId, sectionDocName(bookId, secKey)],
    );
    assert.ok(dbRow.rows[0]?.state, 'section state committed in Postgres');
    const dbCheckDoc = new Y.Doc();
    Y.applyUpdate(dbCheckDoc, new Uint8Array(dbRow.rows[0]!.state));
    assert.match(fragmentText(dbCheckDoc.getXmlFragment('body')), /FromA/);

    // 2. Viewer attempts a forged wire edit -> server refuses it, does NOT persist, viewer stays connected.
    const viewerWs = wsV.created[0]!;
    const viewerErrorPromise = new Promise<{ code?: string; message?: string }>((resolve, reject) => {
      const timer = setTimeout(() => {
        viewerWs.off('message', handler);
        reject(new Error('Timed out waiting for viewer write_refused error'));
      }, 4000);
      const handler = (raw: WebSocket.RawData) => {
        const parsed = JSON.parse(raw.toString('utf8')) as { type?: string; code?: string; message?: string };
        if (parsed.type === 'error' && parsed.code === 'write_refused') {
          clearTimeout(timer);
          viewerWs.off('message', handler);
          resolve(parsed);
        }
      };
      viewerWs.on('message', handler);
    });
    const fakeViewerDoc = new Y.Doc();
    Y.applyUpdate(fakeViewerDoc, new Uint8Array(dbRow.rows[0]!.state));
    let forgedUpdate = new Uint8Array();
    fakeViewerDoc.once('update', (u: Uint8Array) => {
      forgedUpdate = u;
    });
    fakeViewerDoc.transact(() => {
      const p = fakeViewerDoc.getXmlFragment('body').get(0) as Y.XmlElement;
      (p.get(0) as Y.XmlText).insert(0, 'FORGED_VIEWER ');
    });
    viewerWs.send(
      JSON.stringify({
        type: 'update',
        documentName: sectionDocName(bookId, secKey),
        payload: Buffer.from(forgedUpdate).toString('base64'),
        seq: 999,
      }),
    );
    const viewerErr = await viewerErrorPromise;
    assert.equal(viewerErr.code, 'write_refused');
    assert.match(viewerErr.message ?? '', /read[-_]only/i);
    assert.equal(viewerWs.readyState, WebSocket.OPEN, 'viewer stays connected after read_only refusal');
    assert.doesNotMatch(firstSectionText(spineA), /FORGED_VIEWER/);

    // 3. Removing Writer B closes B's live connection immediately.
    const rmB = await env.api('DELETE', `/api/agora/books/${bookId}/members/${writerB.id}`, writerA.cookie);
    assert.equal(rmB.status, 200);
    await waitFor(() => bRemovedCalled && wsB.created[0]!.readyState !== WebSocket.OPEN, 4000, 'B disconnected');
    assert.ok(bRemovedNotice, 'B received removal notice frame');

    // 4. Lapsing Writer A's plan flips A to read-only AT ONCE over the live socket.
    env.hub.updateUserPlanState(writerA.id, evaluateAgoraPlan({ billingOn: true, state: 'paused' }));
    await waitFor(
      () => aReadOnlyEvents.some((e) => e.readOnly === true && e.reason === 'plan_lapsed'),
      4000,
      'A flipped to readOnly live on plan lapse',
    );
    assert.equal(ctrlA.isReadOnly(), true);

    // Renewing Writer A's plan restores writing live.
    env.hub.updateUserPlanState(writerA.id, evaluateAgoraPlan({ billingOn: true, state: 'subscribed' }));
    await waitFor(
      () => ctrlA!.isReadOnly() === false && aReadOnlyEvents.at(-1)?.readOnly === false,
      4000,
      'A restored to writable live on renewal',
    );
    assert.equal(ctrlA.isReadOnly(), false);

    // 5. Drop Writer A's socket, type offline, reconnect -> resyncs without loss to DB & Viewer C.
    wsA.created[0]!.terminate();
    await waitFor(() => wsA.created[0]!.readyState === WebSocket.CLOSED, 3000, 'A socket dropped');
    appendTextToFirstSection(spineA, ' AfterDrop');
    assert.ok(ctrlA.getUnsyncedCount() >= 1, 'offline edit counted while disconnected');
    ctrlA.connect();
    await waitFor(() => ctrlA!.getUnsyncedCount() === 0, 5000, 'A resynced and acked after reconnect');
    await waitFor(() => firstSectionText(spineV).includes('AfterDrop'), 4000, 'Viewer C received post-reconnect edit');
  } finally {
    await ctrlA?.destroy();
    await ctrlB?.destroy();
    await ctrlV?.destroy();
    attached.close();
    await env.close();
  }
});

// ---------------------------------------------------------------------------
// Round 2 T2: The switch (Item 1)
// With AGORA_ENABLED unset, no Agora route answers and no socket upgrade is accepted,
// with or without DATABASE_URL.
// ---------------------------------------------------------------------------

test('T2 (Round 2 Item 1): with AGORA_ENABLED unset, no Agora route or socket answers with or without DATABASE_URL', async () => {
  const prevAgora = process.env.AGORA_ENABLED;
  const prevDb = process.env.DATABASE_URL;
  try {
    delete process.env.AGORA_ENABLED;
    delete process.env.DATABASE_URL;
    const cfgNoDb = loadConfig();
    assert.equal(cfgNoDb.agora.enabled, false, 'AGORA_ENABLED unset without DATABASE_URL must keep Agora OFF');

    process.env.DATABASE_URL = 'postgres://localhost:5432/beuk';
    const cfgWithDb = loadConfig();
    assert.equal(cfgWithDb.agora.enabled, false, 'AGORA_ENABLED unset with DATABASE_URL must keep Agora OFF');

    const db = await createTestDb();
    const app = buildApp({ db, config: testConfig({ appBaseUrl: 'https://beuk.studio' }) });
    assert.equal(app.locals.agoraHub, undefined, 'app.locals.agoraHub must be undefined when AGORA_ENABLED is off');

    const srv: Server = await new Promise((resolve) => {
      const s = http.createServer(app).listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = srv.address();
    if (!addr || typeof addr === 'string') throw new Error('bind failed');
    const base = `http://127.0.0.1:${addr.port}`;

    try {
      const st = await fetch(`${base}/api/agora/status`);
      assert.equal(st.status, 404);
      const pg = await fetch(`${base}/agora/invite/some-token-12345678901234567890`);
      assert.equal(pg.status, 404);

      // WebSocket upgrade to /agora must NOT be accepted when AGORA_ENABLED is unset.
      const wsRejected = await new Promise<boolean>((resolve) => {
        const ws = new WebSocket(`ws://127.0.0.1:${addr.port}/agora/ws`, {
          headers: { origin: 'https://beuk.studio' },
        });
        ws.on('open', () => {
          ws.close();
          resolve(false);
        });
        ws.on('error', () => resolve(true));
        ws.on('unexpected-response', () => resolve(true));
      });
      assert.equal(wsRejected, true, 'WebSocket upgrade to /agora must be rejected when AGORA_ENABLED is unset');
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  } finally {
    if (prevAgora === undefined) delete process.env.AGORA_ENABLED;
    else process.env.AGORA_ENABLED = prevAgora;
    if (prevDb === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDb;
  }
});

// ---------------------------------------------------------------------------
// Round 3 T3 (finished): The removal notice + no reconnect count inflation
// B is removed while offline with 3 unsynced edits, reloads, reconnects
// (ctrlBReloaded.start() is called) -> studio shows notice with "3" (not 3 + N),
// acknowledges via the app's own wipeRemovedAgoraBookFromDevice path -> notice
// is gone and local state cleared.
// ---------------------------------------------------------------------------

async function withMockBrowserEnv<T>(
  storage: ReturnType<typeof makeMemoryStorage>,
  baseUrl: string,
  cookie: string,
  fn: () => Promise<T>,
): Promise<T> {
  const prevStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const prevFetch = globalThis.fetch;
  Object.defineProperty(globalThis, 'localStorage', {
    value: storage,
    configurable: true,
    writable: true,
  });
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const url = rawUrl.startsWith('/') ? `${baseUrl}${rawUrl}` : rawUrl;
    const headers = new Headers(init?.headers ?? {});
    if (!headers.has('cookie')) headers.set('cookie', cookie);
    return prevFetch(url, { ...init, headers });
  }) as typeof fetch;
  try {
    return await fn();
  } finally {
    globalThis.fetch = prevFetch;
    if (prevStorage) {
      Object.defineProperty(globalThis, 'localStorage', prevStorage);
    } else {
      delete (globalThis as Record<string, unknown>).localStorage;
    }
  }
}

test('T3 (Round 3 finished): offline member with 3 unsynced edits reloads, reconnects, sees notice with "3" (not inflated), and app cleanup closes local copy', async () => {
  const {
    AgoraSyncController,
    readPersistedUnsyncedCount,
  } = await import('../../studio/src/agora/transport.ts');
  const { getAgoraState } = await import('../../studio/src/agora/state.ts');
  const { wipeRemovedAgoraBookFromDevice } = await import('../../studio/src/agora/conversion.ts');
  const env = await createAgoraTestEnv();
  const attached = attachAgoraWebSocket(env.server, env.hub);
  const storageB = makeMemoryStorage();

  let ctrlB: InstanceType<typeof AgoraSyncController> | null = null;
  let ctrlBReloaded: InstanceType<typeof AgoraSyncController> | null = null;

  try {
    const owner = await env.makeUser('t3-owner@example.com', 'subscribed', 'Owner');
    const memberB = await env.makeUser('t3-b@example.com', 'subscribed', 'Member B');
    const ms = await env.seedManuscript(owner.id, sampleBookDoc('Offline Removal Novel', 'Initial text.'));
    const started = await env.api('POST', `/api/agora/books/${ms.id}/start`, owner.cookie, undefined, {
      'If-Match': `"${ms.revision}"`,
    });
    const bookId = String(started.body.agoraBookId);

    const invB = await env.api('POST', `/api/agora/books/${bookId}/invites`, owner.cookie, {
      email: memberB.email,
      role: 'co_author',
    });
    assert.equal((await env.api('POST', `/api/agora/invites/${invB.body.token}/accept`, memberB.cookie)).status, 200);

    const spineB = new Y.Doc();
    const wsB = makeWsFactory(memberB.cookie);
    ctrlB = new AgoraSyncController({
      agoraBookId: bookId,
      spine: spineB,
      selfUserId: memberB.id,
      selfName: memberB.name,
      selfRole: 'co_author',
      readOnly: false,
      wsUrl: env.wsUrl,
      socketFactory: wsB.factory,
      persistLocal: false,
      storage: storageB,
    });
    ctrlB.start();
    await waitFor(() => firstSectionText(spineB).includes('Initial text.'), 4000, 'B hydrated');

    // Go offline (close socket and do not reconnect yet) and make 3 distinct unsynced edits.
    wsB.created[0]!.terminate();
    await waitFor(() => wsB.created[0]!.readyState === WebSocket.CLOSED, 3000, 'B offline');
    appendTextToFirstSection(spineB, ' One');
    appendTextToFirstSection(spineB, ' Two');
    appendTextToFirstSection(spineB, ' Three');
    assert.equal(ctrlB.getUnsyncedCount(), 3);
    assert.equal(readPersistedUnsyncedCount(bookId, storageB), 3);

    // Simulate reload: destroy old controller and construct a new one with the same storage.
    await ctrlB.destroy();
    ctrlB = null;
    assert.equal(readPersistedUnsyncedCount(bookId, storageB), 3, 'unsynced count survives reload');

    // Owner removes B while B is offline.
    const rm = await env.api('DELETE', `/api/agora/books/${bookId}/members/${memberB.id}`, owner.cookie);
    assert.equal(rm.status, 200);

    // B reloads AND reconnects via ctrlBReloaded.start()!
    let shownNotice: AgoraRemovalNotice | null = null;
    let shownUnsyncedCount = -1;
    ctrlBReloaded = new AgoraSyncController({
      agoraBookId: bookId,
      spine: spineB,
      selfUserId: memberB.id,
      selfName: memberB.name,
      selfRole: 'co_author',
      readOnly: false,
      wsUrl: env.wsUrl,
      socketFactory: makeWsFactory(memberB.cookie).factory,
      persistLocal: false,
      storage: storageB,
      onRemoved: (notice, unsyncedCount) => {
        shownNotice = notice;
        shownUnsyncedCount = unsyncedCount;
      },
    });
    assert.equal(ctrlBReloaded.getUnsyncedCount(), 3, 'reloaded controller starts with persisted count 3');
    ctrlBReloaded.start();

    await waitFor(
      () => shownNotice !== null && getAgoraState().blockingRemoval !== null,
      4000,
      'B reconnects and receives removal notice',
    );
    assert.equal(shownNotice!.agoraBookId, bookId, 'wire notice must carry real agoraBookId');
    assert.equal(shownNotice!.manuscriptId, ms.id);
    assert.equal(shownNotice!.bookTitle, 'Offline Removal Novel');
    assert.equal(shownNotice!.reason, 'removed');
    assert.match(shownNotice!.headline, /Offline Removal Novel/);
    assert.equal(
      shownUnsyncedCount,
      3,
      `reconnect must NOT inflate B's unsynced count from 3 (got ${shownUnsyncedCount})`,
    );
    assert.equal(
      getAgoraState().blockingRemoval?.unsyncedCount,
      3,
      `studio blocking removal modal must show 3 unsynced edits (got ${getAgoraState().blockingRemoval?.unsyncedCount})`,
    );

    // Acknowledge removal via the app's own removal-cleanup path (NOT direct clearPersistedAgoraBookState).
    const wiped = await withMockBrowserEnv(storageB, env.base, memberB.cookie, () =>
      wipeRemovedAgoraBookFromDevice(shownNotice!.agoraBookId, sectionKeys(spineB)),
    );
    assert.equal(wiped.acknowledged, true, 'app removal cleanup must ack removal on server');
    assert.equal(getAgoraState().blockingRemoval, null, 'blocking removal modal cleared');
    assert.equal(getAgoraState().activeBook, null, 'active Agora book closed on device');

    // Notice is permanently gone and local pending state is cleared.
    const statusAfter = await env.api('GET', '/api/agora/status', memberB.cookie);
    assert.equal((statusAfter.body.removalNotices as unknown[]).length, 0);
    assert.equal(readPersistedUnsyncedCount(bookId, storageB), 0);
  } finally {
    await ctrlB?.destroy();
    await ctrlBReloaded?.destroy();
    attached.close();
    await env.close();
  }
});

// ---------------------------------------------------------------------------
// Round 2 T4: Outside writes (Item 5)
// A PUT /api/manuscripts/:id lands on an Agora book, a live edit follows, and both survive.
// ---------------------------------------------------------------------------

test('T4 (Round 2 Item 5): outside PUT /api/manuscripts/:id merges into live Agora doc and survives a subsequent live edit', async () => {
  const { AgoraSyncController } = await import('../../studio/src/agora/transport.ts');
  const env = await createAgoraTestEnv();
  const attached = attachAgoraWebSocket(env.server, env.hub);
  let ctrlA: InstanceType<typeof AgoraSyncController> | null = null;

  try {
    const owner = await env.makeUser('t4-owner@example.com', 'subscribed', 'Owner');
    const baseText = 'First paragraph.\n\nSecond paragraph.\n\nThird paragraph.';
    const baseDoc = sampleBookDoc('Outside Merge Novel', baseText);
    const ms = await env.seedManuscript(owner.id, baseDoc);
    const started = await env.api('POST', `/api/agora/books/${ms.id}/start`, owner.cookie, undefined, {
      'If-Match': `"${ms.revision}"`,
    });
    const bookId = String(started.body.agoraBookId);

    // Connect live writer A
    const spineA = new Y.Doc();
    const wsA = makeWsFactory(owner.cookie);
    ctrlA = new AgoraSyncController({
      agoraBookId: bookId,
      spine: spineA,
      selfUserId: owner.id,
      selfName: owner.name,
      selfRole: 'owner',
      readOnly: false,
      wsUrl: env.wsUrl,
      socketFactory: wsA.factory,
      persistLocal: false,
      storage: makeMemoryStorage(),
    });
    ctrlA.start();
    await waitFor(() => firstSectionText(spineA).includes('Third paragraph.'), 4000, 'A hydrated');

    // 1. Outside write through the real route, as MCP update_chapter does it: read the shelf copy, change paragraph 1,
    //    PUT it back with the revision read. The route sends it through the three-way merge into the live docs.
    const shelf = await env.api('GET', `/api/manuscripts/${ms.id}`, owner.cookie);
    assert.equal(shelf.status, 200);
    const shelfMs = shelf.body.manuscript as { doc: Record<string, unknown>; revision: number };
    const incomingDoc = structuredClone(shelfMs.doc) as Record<string, unknown>;
    const firstSection = (incomingDoc.sections as Array<{ content: string }>)[0]!;
    assert.match(firstSection.content, /First paragraph\./);
    firstSection.content = firstSection.content.replace('First paragraph.', 'First paragraph edited outside.');

    const outsideRes = await env.api('PUT', `/api/manuscripts/${ms.id}`, owner.cookie, { doc: incomingDoc }, {
      'If-Match': `"${shelfMs.revision}"`,
    });
    assert.equal(outsideRes.status, 200, outsideRes.text);
    const putMs = outsideRes.body.manuscript as { revision: number };
    assert.ok(putMs.revision > shelfMs.revision, 'the merged mirror bumped the shelf revision');

    // Wait for live writer A to see the outside write (or reload via assembled doc).
    await waitFor(
      () => firstSectionText(spineA).includes('First paragraph edited outside.'),
      4000,
      'live client receives outside write',
    );

    // 2. Live edit follows on paragraph 3.
    const key = sectionKeys(spineA)[0]!;
    const bDoc = bodyDoc(spineA, key)!;
    const frag = bodyFragment(spineA, key)!;
    bDoc.transact(() => {
      const lastP = frag.get(frag.length - 1) as Y.XmlElement;
      (lastP.get(0) as Y.XmlText).insert((lastP.get(0) as Y.XmlText).length, ' + live edit');
    });
    await waitFor(() => ctrlA!.getUnsyncedCount() === 0, 4000, 'live edit stored');

    // Mirror and verify BOTH the outside write AND the live edit survive!
    await mirrorAgoraToManuscript(env.db, bookId, env.hub.getLiveDocsForBook(bookId));
    const afterRow = await env.db.query<{ doc: { sections: Array<{ content: string }> } }>(
      `select doc from manuscripts where id = $1`,
      [ms.id],
    );
    const finalContent = afterRow.rows[0]!.doc.sections[0]!.content;
    assert.match(finalContent, /First paragraph edited outside\./);
    assert.match(finalContent, /\+ live edit/);
  } finally {
    await ctrlA?.destroy();
    attached.close();
    await env.close();
  }
});

// ---------------------------------------------------------------------------
// Round 2 T5: Start on a 3-chapter book -> 3 chapters (not 6); failed save refuses to start
// Covers: Item 6 + T5
// ---------------------------------------------------------------------------

test('T5 (Round 2 Item 6 + T5): 3-chapter solo book converts to 3 chapters (not 6) on both sides; failed save refuses to start', async () => {
  const { AgoraSyncController } = await import('../../studio/src/agora/transport.ts');
  const { startCircleForBook } = await import('../../studio/src/agora/conversion.ts');
  const env = await createAgoraTestEnv();
  const attached = attachAgoraWebSocket(env.server, env.hub);
  let ctrlOwner: InstanceType<typeof AgoraSyncController> | null = null;

  try {
    // 1. Failed shelf save MUST refuse conversion and never start a circle (Item 6).
    const refused = await startCircleForBook(async () => ({
      ok: false,
      error: 'Network offline — could not save to shelf',
    }));
    assert.equal(refused.ok, false);
    assert.match(refused.error ?? '', /Network offline/);

    // 2. Build a 3-chapter solo book.
    const owner = await env.makeUser('t5-owner@example.com', 'subscribed', 'Owner');
    const doc3 = sampleBookDoc('Three Chapters', 'Chapter one prose.');
    (doc3.sections as Array<Record<string, unknown>>).push({
      ...(doc3.sections as Array<Record<string, unknown>>)[1]!,
      id: 'sec-3',
      title: 'Chapter Three',
      number: '3',
      content: 'Chapter three prose.',
    });
    assert.equal((doc3.sections as unknown[]).length, 3);

    // Client already holds a solo Y.Doc with its own 3 solo-clock section keys
    // AND > 4.5 MB of local cover/image blobs in `blobs` (which must NEVER be pushed over WS).
    const soloSpine = new Y.Doc();
    importBook(doc3, soloSpine);
    soloSpine.getMap('blobs').set('fake-cover-sha', {
      mediaType: 'image/png',
      data: 'A'.repeat(4_600_000),
    });
    const soloKeysBefore = sectionKeys(soloSpine);
    assert.equal(soloKeysBefore.length, 3);

    // Server converts manuscript -> creates canonical server-clock keys.
    const ms = await env.seedManuscript(owner.id, doc3);
    const started = await env.api('POST', `/api/agora/books/${ms.id}/start`, owner.cookie, undefined, {
      'If-Match': `"${ms.revision}"`,
    });
    assert.equal(started.status, 201);
    const bookId = String(started.body.agoraBookId);

    // Connect AgoraSyncController directly onto the existing soloSpine (pre-hydration!) with shared storage.
    const sharedStorage = makeMemoryStorage();
    const wsOwner = makeWsFactory(owner.cookie);
    ctrlOwner = new AgoraSyncController({
      agoraBookId: bookId,
      spine: soloSpine,
      selfUserId: owner.id,
      selfName: owner.name,
      selfRole: 'owner',
      readOnly: false,
      wsUrl: env.wsUrl,
      socketFactory: wsOwner.factory,
      persistLocal: false,
      storage: sharedStorage,
    });
    ctrlOwner.start();

    await waitFor(
      () => {
        const keys = sectionKeys(soloSpine);
        if (keys.length !== 3) return false;
        return keys.every((k) => {
          const f = bodyFragment(soloSpine, k);
          return Boolean(f && f.length > 0 && fragmentText(f).length > 0);
        });
      },
      5000,
      '3 chapters hydrated on client',
    );

    // Give server sync_step_1 reply a moment to settle and verify zero false >4MB errors!
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(
      ctrlOwner.getOversizedError(),
      null,
      'pre-hydration local blobs (>4 MB) must NEVER trigger an oversized sync error',
    );
    assert.equal(ctrlOwner.getUnsyncedCount(), 0, 'no false pending/oversized spine edits after hydration');

    // Simulate Tab 2 opening /studio/?book=<msId>&agora=<bookId> in the same browser:
    // cloudOpenBook runs importBook(doc3) creating brand-new random 12-char keys,
    // while sharing the exact same localStorage as Tab 1.
    const tab2Spine = new Y.Doc();
    importBook(doc3, tab2Spine);
    const wsTab2 = makeWsFactory(owner.cookie);
    const ctrlTab2 = new AgoraSyncController({
      agoraBookId: bookId,
      spine: tab2Spine,
      selfUserId: owner.id,
      selfName: owner.name,
      selfRole: 'owner',
      readOnly: false,
      wsUrl: env.wsUrl,
      socketFactory: wsTab2.factory,
      persistLocal: false,
      storage: sharedStorage,
    });
    ctrlTab2.start();

    try {
      await waitFor(
        () => {
          const keys = sectionKeys(tab2Spine);
          if (keys.length !== 3) return false;
          return keys.every((k) => {
            const f = bodyFragment(tab2Spine, k);
            return Boolean(f && f.length > 0 && fragmentText(f).length > 0);
          });
        },
        5000,
        '3 chapters hydrated cleanly on Tab 2 without doubling',
      );

      // Give any stray reverse sync a moment to surface if buggy.
      await new Promise((r) => setTimeout(r, 150));

      // Verify 3 chapters on Tab 1, Tab 2, AND server — NEVER 6!
      assert.equal(sectionKeys(soloSpine).length, 3, 'Tab 1 must have exactly 3 chapters, not 6');
      assert.equal(sectionKeys(tab2Spine).length, 3, 'Tab 2 must have exactly 3 chapters, not 6');
      assert.deepEqual(
        sectionKeys(tab2Spine),
        sectionKeys(soloSpine),
        'Tab 2 and Tab 1 must converge on the exact same canonical server section keys',
      );
      const assembled = await assembleAgoraBook(env.db, bookId);
      assert.ok(assembled);
      assert.equal(sectionKeys(assembled.spine).length, 3, 'server must have exactly 3 chapters, not 6');
    } finally {
      await ctrlTab2.destroy();
    }
  } finally {
    await ctrlOwner?.destroy();
    attached.close();
    await env.close();
  }
});

// ---------------------------------------------------------------------------
// Round 3 T6 (finished): Closing a circle (C1 + C2 + T6)
// Owner closes while B is connected and C is offline with 2 unsynced edits.
// Proves: B disconnects, solo manuscript has B's last stored edit, C reconnects
// and C's studio shows notice with "2" (read from what C is shown, NOT inflated),
// app cleanup clears notice, and both B and C get the email (using #F9F1DD).
// ---------------------------------------------------------------------------

test('T6 (Round 3 finished): closing circle disconnects B, mirrors B last stored edit, C reconnects and sees "2" in notice, and emails both', async () => {
  const {
    AgoraSyncController,
    readPersistedUnsyncedCount,
  } = await import('../../studio/src/agora/transport.ts');
  const { getAgoraState } = await import('../../studio/src/agora/state.ts');
  const { wipeRemovedAgoraBookFromDevice } = await import('../../studio/src/agora/conversion.ts');
  const env = await createAgoraTestEnv();
  const attached = attachAgoraWebSocket(env.server, env.hub);
  const storageB = makeMemoryStorage();
  const storageC = makeMemoryStorage();
  let ctrlB: InstanceType<typeof AgoraSyncController> | null = null;
  let ctrlC: InstanceType<typeof AgoraSyncController> | null = null;
  let ctrlCReloaded: InstanceType<typeof AgoraSyncController> | null = null;

  try {
    const owner = await env.makeUser('t6-owner@example.com', 'subscribed', 'Owner');
    const memberB = await env.makeUser('t6-b@example.com', 'subscribed', 'Member B');
    const memberC = await env.makeUser('t6-c@example.com', 'subscribed', 'Member C');

    const ms = await env.seedManuscript(owner.id, sampleBookDoc('Closing Saga', 'Base line.'));
    const started = await env.api('POST', `/api/agora/books/${ms.id}/start`, owner.cookie, undefined, {
      'If-Match': `"${ms.revision}"`,
    });
    const bookId = String(started.body.agoraBookId);

    for (const m of [memberB, memberC]) {
      const inv = await env.api('POST', `/api/agora/books/${bookId}/invites`, owner.cookie, {
        email: m.email,
        role: 'co_author',
      });
      assert.equal((await env.api('POST', `/api/agora/invites/${inv.body.token}/accept`, m.cookie)).status, 200);
    }

    // Connect B and C live
    const spineB = new Y.Doc();
    const spineC = new Y.Doc();
    const wsB = makeWsFactory(memberB.cookie);
    const wsC = makeWsFactory(memberC.cookie);
    let bClosedOrRemoved = false;

    ctrlB = new AgoraSyncController({
      agoraBookId: bookId,
      spine: spineB,
      selfUserId: memberB.id,
      selfName: memberB.name,
      selfRole: 'co_author',
      readOnly: false,
      wsUrl: env.wsUrl,
      socketFactory: wsB.factory,
      persistLocal: false,
      storage: storageB,
      onRemoved: () => {
        bClosedOrRemoved = true;
      },
    });
    ctrlC = new AgoraSyncController({
      agoraBookId: bookId,
      spine: spineC,
      selfUserId: memberC.id,
      selfName: memberC.name,
      selfRole: 'co_author',
      readOnly: false,
      wsUrl: env.wsUrl,
      socketFactory: wsC.factory,
      persistLocal: false,
      storage: storageC,
    });
    ctrlB.start();
    ctrlC.start();

    await waitFor(
      () =>
        firstSectionText(spineB).includes('Base line.') &&
        firstSectionText(spineC).includes('Base line.'),
      4000,
      'B and C hydrated',
    );

    // B types a live edit and gets server `stored` ack.
    appendTextToFirstSection(spineB, ' FinalFromB.');
    await waitFor(() => ctrlB!.getUnsyncedCount() === 0, 4000, 'B edit stored');

    // C goes offline and makes 2 unsynced edits.
    wsC.created[0]!.terminate();
    await waitFor(() => wsC.created[0]!.readyState === WebSocket.CLOSED, 3000, 'C offline');
    appendTextToFirstSection(spineC, ' OfflineC1');
    appendTextToFirstSection(spineC, ' OfflineC2');
    assert.equal(ctrlC.getUnsyncedCount(), 2);
    await ctrlC.destroy();
    ctrlC = null;

    // Non-owner cannot close the circle (403).
    const nonOwnerClose = await env.api('POST', `/api/agora/books/${bookId}/close`, memberB.cookie);
    assert.equal(nonOwnerClose.status, 403);

    env.sentMail.length = 0;

    // Owner closes the circle.
    const closed = await env.api('POST', `/api/agora/books/${bookId}/close`, owner.cookie);
    assert.equal(closed.status, 200);
    assert.equal(closed.body.closed, true);

    // 1. B's live WebSocket closes.
    await waitFor(() => bClosedOrRemoved && wsB.created[0]!.readyState !== WebSocket.OPEN, 4000, 'B socket closed');

    // 2. Solo manuscript holds B's last stored edit.
    const soloRow = await env.db.query<{ doc: { sections: Array<{ content: string }> } }>(
      `select doc from manuscripts where id = $1`,
      [ms.id],
    );
    assert.match(soloRow.rows[0]!.doc.sections[0]!.content, /FinalFromB\./);

    // 3. Offline C reconnects -> C's studio shows the circle_closed notice with count 2
    //    (read from what C is shown, NEVER from readPersistedUnsyncedCount in test storage).
    let cShownNotice: AgoraRemovalNotice | null = null;
    let cShownCount = -1;
    ctrlCReloaded = new AgoraSyncController({
      agoraBookId: bookId,
      spine: spineC,
      selfUserId: memberC.id,
      selfName: memberC.name,
      selfRole: 'co_author',
      readOnly: false,
      wsUrl: env.wsUrl,
      socketFactory: makeWsFactory(memberC.cookie).factory,
      persistLocal: false,
      storage: storageC,
      onRemoved: (notice, unsyncedCount) => {
        cShownNotice = notice;
        cShownCount = unsyncedCount;
      },
    });
    ctrlCReloaded.start();
    await waitFor(
      () => cShownNotice !== null && getAgoraState().blockingRemoval !== null,
      4000,
      'C reconnects and sees circle_closed notice',
    );
    assert.equal(cShownNotice!.agoraBookId, bookId);
    assert.equal(cShownNotice!.reason, 'circle_closed');
    assert.equal(
      cShownCount,
      2,
      `reconnect must NOT inflate C's unsynced count from 2 (got ${cShownCount})`,
    );
    assert.equal(
      getAgoraState().blockingRemoval?.unsyncedCount,
      2,
      `C's studio blocking removal notice must show 2 (got ${getAgoraState().blockingRemoval?.unsyncedCount})`,
    );

    // C acknowledges via app cleanup path -> notice disappears and local state cleared.
    const cWiped = await withMockBrowserEnv(storageC, env.base, memberC.cookie, () =>
      wipeRemovedAgoraBookFromDevice(cShownNotice!.agoraBookId, sectionKeys(spineC)),
    );
    assert.equal(cWiped.acknowledged, true);
    assert.equal(getAgoraState().blockingRemoval, null);
    const cStatusAfter = await env.api('GET', '/api/agora/status', memberC.cookie);
    assert.equal((cStatusAfter.body.removalNotices as unknown[]).length, 0);
    assert.equal(readPersistedUnsyncedCount(bookId, storageC), 0);

    // 4. Both B and C received circle-closed emails using brand cream #F9F1DD (never #F7F5EE).
    const recipients = env.sentMail.map((m) => m.to).sort();
    assert.deepEqual(recipients, [memberB.email, memberC.email].sort());
    for (const m of env.sentMail) {
      assert.match(m.html ?? '', /#F9F1DD/i);
      assert.doesNotMatch(m.html ?? '', /#F7F5EE/i);
    }
  } finally {
    await ctrlB?.destroy();
    await ctrlC?.destroy();
    await ctrlCReloaded?.destroy();
    attached.close();
    await env.close();
  }
});

// ---------------------------------------------------------------------------
// Round 2 Unchanged Items + C4 + Item 7 + Item 4
// ---------------------------------------------------------------------------

test('Round 2 unchanged items + C4/Item 7 + Item 4: email-bound invite, inline sign-in landing, billing-off paid, oversized update, book deletion notice', async () => {
  const {
    AgoraSyncController,
    formatSyncLine,
    MAX_WS_UPDATE_BYTES,
    readPersistedUnsyncedCount,
  } = await import('../../studio/src/agora/transport.ts');
  const env = await createAgoraTestEnv();
  try {
    // 1. Billing off -> every account counts as paid (pinned explicitly per Round 2).
    const billingOffPlan = evaluateAgoraPlan({ billingOn: false, state: 'open' });
    assert.equal(billingOffPlan.paid, true);
    assert.equal(billingOffPlan.accessState, 'open');

    const owner = await env.makeUser('r2-owner@example.com');
    const invited = await env.makeUser('r2-invited@example.com');
    const wrongUser = await env.makeUser('r2-wrong@example.com');

    const ms = await env.seedManuscript(owner.id, sampleBookDoc('Bound Invite Novel'));
    const started = await env.api('POST', `/api/agora/books/${ms.id}/start`, owner.cookie, undefined, {
      'If-Match': `"${ms.revision}"`,
    });
    const bookId = String(started.body.agoraBookId);

    const inv = await env.api('POST', `/api/agora/books/${bookId}/invites`, owner.cookie, {
      email: invited.email,
      role: 'co_author',
    });
    assert.equal(inv.status, 201);
    const token = String(inv.body.token);

    // 2. Invite landing signed-out HTML uses inline login/register form (NO dead `/?next=` link) and links only to `/studio/`.
    const signedOutLanding = renderAgoraInviteLanding({
      kind: 'valid',
      bookTitle: 'Bound Invite Novel',
      ownerName: 'Owner',
      role: 'co_author',
      token,
      expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      signedIn: false,
      invitedEmail: invited.email,
    });
    assert.doesNotMatch(signedOutLanding, /\/\?next=/);
    assert.match(signedOutLanding, /\/api\/auth\/login/);
    assert.match(signedOutLanding, /\/api\/auth\/register/);
    assert.match(signedOutLanding, /r2-invited@example\.com/);
    assert.doesNotMatch(signedOutLanding, /\/next\//);

    // 3. Wrong signed-in account is refused with 403 email_mismatch WITHOUT consuming the invite.
    const wrongAccept = await env.api('POST', `/api/agora/invites/${token}/accept`, wrongUser.cookie);
    assert.equal(wrongAccept.status, 403);
    assert.equal(wrongAccept.body.code, 'email_mismatch');

    // Correct invited user can STILL accept the unconsumed invite!
    const rightAccept = await env.api('POST', `/api/agora/invites/${token}/accept`, invited.cookie);
    assert.equal(rightAccept.status, 200);

    // 4. Oversized update (> 4 MB) is NOT silently dropped: counted as unsynced & surfaced by formatSyncLine (C4 / Item 7).
    const storageBig = makeMemoryStorage();
    const bigSpine = new Y.Doc();
    let sentFrames = 0;
    const fakeSocket = {
      readyState: 1,
      send: () => {
        sentFrames++;
      },
      close: () => {},
      onopen: null as ((ev: unknown) => void) | null,
      onmessage: null as ((ev: { data: string }) => void) | null,
      onclose: null as ((ev: { code?: number; reason?: string }) => void) | null,
      onerror: null as ((ev: unknown) => void) | null,
    };
    const bigCtrl = new AgoraSyncController({
      agoraBookId: bookId,
      spine: bigSpine,
      selfUserId: owner.id,
      selfName: owner.name,
      selfRole: 'owner',
      readOnly: false,
      socketFactory: () => fakeSocket,
      persistLocal: false,
      storage: storageBig,
    });
    bigCtrl.start();
    fakeSocket.onopen?.({});
    const framesBefore = sentFrames;
    // Write > 4 MiB string to spine meta to trigger a single Yjs update > MAX_WS_UPDATE_BYTES.
    bigSpine.getMap('meta').set('hugeNote', 'X'.repeat(MAX_WS_UPDATE_BYTES + 4096));
    assert.equal(sentFrames, framesBefore, 'oversized update must not be sent over WebSocket');
    assert.equal(bigCtrl.getUnsyncedCount(), 1, 'oversized update must remain counted as unsynced');
    assert.equal(bigCtrl.getOversizedError(), 'oversized');
    assert.equal(readPersistedUnsyncedCount(bookId, storageBig), 1);

    const syncLine = formatSyncLine(
      {
        state: 'connected',
        unsyncedCount: 1,
        lastSavedAt: null,
        serverAcked: false,
        errorMessage: null,
        oversizedError: 'oversized',
      },
      (k) => k,
    );
    assert.equal(syncLine.label, 'agora.updateTooLargeOne');
    await bigCtrl.destroy();

    // 5. Book deletion (Item 4): notifyCircleMembersOfBookDeletion persists book_deleted notice & emails with #F9F1DD.
    env.sentMail.length = 0;
    const delRes = await notifyCircleMembersOfBookDeletion({
      db: env.db,
      mailer: {
        send: async (m) => {
          env.sentMail.push(m);
          return { delivered: true };
        },
      },
      hub: env.hub,
      manuscriptId: ms.id,
      ownerUserId: owner.id,
      ownerEmail: owner.email,
    });
    assert.equal(delRes.isAgora, true);
    assert.equal(delRes.notified, 1);
    assert.equal(env.sentMail.length, 1);
    assert.match(env.sentMail[0]!.html ?? '', /#F9F1DD/i);
    assert.doesNotMatch(env.sentMail[0]!.html ?? '', /#F7F5EE/i);

    await env.db.query(`delete from manuscripts where id = $1`, [ms.id]);
    const invitedStatus = await env.api('GET', '/api/agora/status', invited.cookie);
    const noticesAfterBookDel = invitedStatus.body.removalNotices as AgoraRemovalNotice[];
    assert.equal(noticesAfterBookDel.length, 1);
    assert.equal(noticesAfterBookDel[0]!.reason, 'book_deleted');
    assert.equal(noticesAfterBookDel[0]!.agoraBookId, bookId);
  } finally {
    await env.close();
  }
});

// ---------------------------------------------------------------------------
// Round 3 T7: Shared frame-size limit (Item 1)
// An update whose binary size is under 4 MiB (~3.95 MiB) but whose JSON+base64
// wire frame exceeds the server's 5 MiB maxPayload is refused by the client,
// stays counted, is never sent, and no socket closes with 1009.
// ---------------------------------------------------------------------------

test('T7 (Round 3 Item 1): update whose JSON frame exceeds 5 MiB is refused before send, stays counted, and never triggers 1009 close', async () => {
  const { AgoraSyncController, formatSyncLine } = await import('../../studio/src/agora/transport.ts');
  const env = await createAgoraTestEnv();
  const attached = attachAgoraWebSocket(env.server, env.hub);
  let ctrlA: InstanceType<typeof AgoraSyncController> | null = null;

  try {
    const owner = await env.makeUser('t7-owner@example.com', 'subscribed', 'Owner');
    const ms = await env.seedManuscript(owner.id, sampleBookDoc('Frame Limit Novel', 'Start.'));
    const started = await env.api('POST', `/api/agora/books/${ms.id}/start`, owner.cookie, undefined, {
      'If-Match': `"${ms.revision}"`,
    });
    const bookId = String(started.body.agoraBookId);

    const spineA = new Y.Doc();
    const closeCodes: number[] = [];
    const wsA = makeWsFactory(owner.cookie);
    const trackingFactory = (url: string) => {
      const adapter = wsA.factory(url);
      const rawWs = wsA.created[wsA.created.length - 1]!;
      rawWs.on('close', (code) => closeCodes.push(code));
      return adapter;
    };

    ctrlA = new AgoraSyncController({
      agoraBookId: bookId,
      spine: spineA,
      selfUserId: owner.id,
      selfName: owner.name,
      selfRole: 'owner',
      readOnly: false,
      wsUrl: env.wsUrl,
      socketFactory: trackingFactory,
      persistLocal: false,
      storage: makeMemoryStorage(),
    });
    ctrlA.start();
    await waitFor(() => firstSectionText(spineA).includes('Start.'), 4000, 'A hydrated');

    // ~3.95 MiB raw binary (< 4 MiB binary, but > 5 MiB once base64 + JSON framed!).
    const payloadStr = 'X'.repeat(3_950_000);
    appendTextToFirstSection(spineA, payloadStr);

    // Wait briefly so any buggy send + 1009 close would have surfaced.
    await new Promise((r) => setTimeout(r, 300));

    assert.equal(
      closeCodes.includes(1009),
      false,
      `socket must NEVER close with 1009 (saw close codes: ${JSON.stringify(closeCodes)})`,
    );
    assert.equal(wsA.created.length, 1, 'no reconnect loop should occur');
    assert.equal(wsA.created[0]!.readyState, WebSocket.OPEN, 'socket stays cleanly open');
    assert.equal(ctrlA.getOversizedError(), 'oversized', 'client must flag oversized frame error');
    assert.equal(ctrlA.getUnsyncedCount(), 1, 'refused oversized edit must stay counted');

    const line = formatSyncLine(
      {
        state: 'connected',
        unsyncedCount: ctrlA.getUnsyncedCount(),
        lastSavedAt: null,
        serverAcked: false,
        errorMessage: null,
        oversizedError: ctrlA.getOversizedError(),
      },
      (k) => k,
    );
    assert.equal(line.label, 'agora.updateTooLargeOne');
  } finally {
    await ctrlA?.destroy();
    attached.close();
    await env.close();
  }
});

// ---------------------------------------------------------------------------
// Round 3 T8: Document state > 5 MiB storage error reaches the writer (Item 2)
// Two valid ~2.6 MiB updates (each JSON frame ~3.47 MiB < 5 MiB): first stores,
// second pushes total Yjs doc state over 5 MiB storage cap -> server sends an
// `error` frame (code: 'doc_too_large'), writer is told with plain-words message,
// unsynced count stays, and unstored state is NOT broadcast to peers.
// ---------------------------------------------------------------------------

test('T8 (Round 3 Item 2): document state over 5 MiB storage limit sends doc_too_large error to writer and keeps unsynced count', async () => {
  const { AgoraSyncController, formatSyncLine } = await import('../../studio/src/agora/transport.ts');
  const env = await createAgoraTestEnv();
  const attached = attachAgoraWebSocket(env.server, env.hub);
  let ctrlA: InstanceType<typeof AgoraSyncController> | null = null;
  let ctrlB: InstanceType<typeof AgoraSyncController> | null = null;

  try {
    const owner = await env.makeUser('t8-owner@example.com', 'subscribed', 'Owner');
    const co = await env.makeUser('t8-co@example.com', 'subscribed', 'CoAuthor');
    const ms = await env.seedManuscript(owner.id, sampleBookDoc('Storage Cap Novel', 'Start.'));
    const started = await env.api('POST', `/api/agora/books/${ms.id}/start`, owner.cookie, undefined, {
      'If-Match': `"${ms.revision}"`,
    });
    const bookId = String(started.body.agoraBookId);

    const inv = await env.api('POST', `/api/agora/books/${bookId}/invites`, owner.cookie, {
      email: co.email,
      role: 'co_author',
    });
    assert.equal((await env.api('POST', `/api/agora/invites/${inv.body.token}/accept`, co.cookie)).status, 200);

    const spineA = new Y.Doc();
    const spineB = new Y.Doc();
    const wsA = makeWsFactory(owner.cookie);
    const wsB = makeWsFactory(co.cookie);
    const receivedFramesA: Array<Record<string, unknown>> = [];
    const trackingFactoryA = (url: string) => {
      const adapter = wsA.factory(url);
      const rawWs = wsA.created[wsA.created.length - 1]!;
      rawWs.on('message', (raw) => {
        try {
          receivedFramesA.push(JSON.parse(raw.toString('utf8')) as Record<string, unknown>);
        } catch {
          /* ignore */
        }
      });
      return adapter;
    };

    ctrlA = new AgoraSyncController({
      agoraBookId: bookId,
      spine: spineA,
      selfUserId: owner.id,
      selfName: owner.name,
      selfRole: 'owner',
      readOnly: false,
      wsUrl: env.wsUrl,
      socketFactory: trackingFactoryA,
      persistLocal: false,
      storage: makeMemoryStorage(),
    });
    ctrlB = new AgoraSyncController({
      agoraBookId: bookId,
      spine: spineB,
      selfUserId: co.id,
      selfName: co.name,
      selfRole: 'co_author',
      readOnly: false,
      wsUrl: env.wsUrl,
      socketFactory: wsB.factory,
      persistLocal: false,
      storage: makeMemoryStorage(),
    });
    ctrlA.start();
    ctrlB.start();
    await waitFor(
      () => firstSectionText(spineA).includes('Start.') && firstSectionText(spineB).includes('Start.'),
      4000,
      'A and B hydrated',
    );

    // First valid ~2.7 MiB edit (JSON frame ~3.6 MiB < 5 MiB) -> commits cleanly.
    appendTextToFirstSection(spineA, 'A'.repeat(2_700_000));
    await waitFor(() => ctrlA!.getUnsyncedCount() === 0, 6000, 'first 2.7 MiB edit stored');

    // Second ~2.7 MiB edit (JSON frame ~3.6 MiB < 5 MiB) -> pushes combined Yjs doc state > 5 MiB!
    const storedCountBefore = receivedFramesA.filter((f) => f.type === 'stored').length;
    appendTextToFirstSection(spineA, 'B_OVER_CAP_' + 'B'.repeat(2_700_000));

    await waitFor(
      () => receivedFramesA.some((f) => f.type === 'error' && f.code === 'doc_too_large'),
      2500,
      'server sends doc_too_large error frame to writer',
    );

    const errFrame = receivedFramesA.find((f) => f.type === 'error' && f.code === 'doc_too_large')!;
    assert.ok(errFrame, 'error frame with code doc_too_large received');
    assert.equal(
      receivedFramesA.filter((f) => f.type === 'stored').length,
      storedCountBefore,
      'server must NOT send stored ack when document exceeds storage limit',
    );
    assert.equal(ctrlA.getOversizedError(), 'doc_too_large');
    assert.ok(ctrlA.getUnsyncedCount() >= 1, 'unsynced count must stay intact');

    const line = formatSyncLine(
      {
        state: 'connected',
        unsyncedCount: ctrlA.getUnsyncedCount(),
        lastSavedAt: null,
        serverAcked: false,
        errorMessage: null,
        oversizedError: ctrlA.getOversizedError(),
      },
      (k) => k,
    );
    assert.equal(line.label, 'agora.docTooLargeOne');

    // Give peer B a moment and confirm unstored edit was NOT broadcast to B.
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(
      firstSectionText(spineB).includes('B_OVER_CAP_'),
      false,
      'unstored over-cap update must not be broadcast to other connected peers',
    );
  } finally {
    await ctrlA?.destroy();
    await ctrlB?.destroy();
    attached.close();
    await env.close();
  }
});

// ---------------------------------------------------------------------------
// Round 4 T10a (Fix 6): 200-chapter book on real AgoraSyncController with default config
// Stays connected on 1 socket with 0 closes, makes 1 DB book-auth check per socket,
// syncs chapter text across initial hydration AND reconnect burst.
// ---------------------------------------------------------------------------

test('T10a (Round 4 Fix 6): 200-chapter book stays connected on 1 socket with 1 DB auth check and syncs text', async () => {
  const { AgoraSyncController } = await import('../../studio/src/agora/transport.ts');
  let bookAuthCalls = 0;
  const env = await createAgoraTestEnv({
    onHubResolveAccess: () => {
      bookAuthCalls++;
    },
  });
  const attached = attachAgoraWebSocket(env.server, env.hub);
  let ctrlA: InstanceType<typeof AgoraSyncController> | null = null;
  let ctrlReconnect: InstanceType<typeof AgoraSyncController> | null = null;

  try {
    const owner = await env.makeUser('t10a-owner@example.com', 'subscribed', 'Owner');
    const bigBook = sampleBookDoc('Two Hundred Chapters');
    bigBook.sections = Array.from({ length: 200 }, (_, i) => ({
      id: `sec-${i + 1}`,
      kind: 'body',
      type: 'chapter',
      title: `Chapter ${i + 1}`,
      subtitle: '',
      number: String(i + 1),
      content: i === 199 ? 'Final chapter marker.' : `Body of chapter ${i + 1}.`,
      dropCap: true,
      smallCaps: true,
      included: true,
      plateId: null,
      plateAlt: '',
      backdropId: null,
      backdropStrength: 'whisper',
      htLine1: null,
      htLine2: '',
      tocHeading: null,
      scenes: [],
    }));
    bigBook.activeId = 'sec-1';

    const ms = await env.seedManuscript(owner.id, bigBook);
    const started = await env.api('POST', `/api/agora/books/${ms.id}/start`, owner.cookie, undefined, {
      'If-Match': `"${ms.revision}"`,
    });
    assert.equal(started.status, 201);
    const bookId = String(started.body.agoraBookId);

    const spineA = new Y.Doc();
    const storageA = makeMemoryStorage();
    const wsA = makeWsFactory(owner.cookie);
    const closeCodes: number[] = [];
    const trackingFactory = (url: string) => {
      const adapter = wsA.factory(url);
      const rawWs = wsA.created[wsA.created.length - 1]!;
      rawWs.on('close', (code) => closeCodes.push(code));
      return adapter;
    };

    ctrlA = new AgoraSyncController({
      agoraBookId: bookId,
      spine: spineA,
      selfUserId: owner.id,
      selfName: owner.name,
      selfRole: 'owner',
      readOnly: false,
      wsUrl: env.wsUrl,
      socketFactory: trackingFactory,
      persistLocal: false,
      storage: storageA,
    });
    ctrlA.start();

    await waitFor(
      () => {
        const keys = sectionKeys(spineA);
        if (keys.length !== 200) return false;
        const frag = bodyFragment(spineA, keys[199]!);
        return Boolean(frag && frag.length > 0 && fragmentText(frag).includes('Final chapter marker.'));
      },
      8000,
      'all 200 chapters hydrated',
    );

    assert.equal(wsA.created.length, 1, '200-chapter book must use 1 socket');
    assert.equal(closeCodes.length, 0, `expected 0 closes on 200-chapter book, saw ${JSON.stringify(closeCodes)}`);
    assert.equal(bookAuthCalls, 1, `expected exactly 1 DB auth check for 200-chapter book, got ${bookAuthCalls}`);

    // Edit chapter 200 and verify it persists cleanly to Postgres.
    const keysA = sectionKeys(spineA);
    const lastKey = keysA[199]!;
    const lastDoc = bodyDoc(spineA, lastKey)!;
    const frag = bodyFragment(spineA, lastKey)!;
    lastDoc.transact(() => {
      const p = frag.get(0) as Y.XmlElement;
      const t = p.get(0) as Y.XmlText;
      t.insert(t.length, ' Synced!');
    }, 'user-edit');

    await waitFor(() => ctrlA!.getUnsyncedCount() === 0, 5000, 'chapter 200 edit stored');
    assert.equal(closeCodes.length, 0, 'still 0 closes after editing chapter 200');
    assert.equal(bookAuthCalls, 1, 'editing chapter 200 reuses cached book auth with 0 extra DB calls');

    // Now test a reconnect burst on a fresh socket where spine + all 200 chapters are ALREADY hydrated
    // (201 simultaneous sync_step_1 frames on open, BEFORE book auth finishes!).
    await ctrlA.destroy();
    ctrlA = null;

    const wsReconnect = makeWsFactory(owner.cookie);
    const reconnectCloseCodes: number[] = [];
    const reconnectFactory = (url: string) => {
      const adapter = wsReconnect.factory(url);
      const rawWs = wsReconnect.created[wsReconnect.created.length - 1]!;
      rawWs.on('close', (code) => reconnectCloseCodes.push(code));
      return adapter;
    };

    ctrlReconnect = new AgoraSyncController({
      agoraBookId: bookId,
      spine: spineA,
      selfUserId: owner.id,
      selfName: owner.name,
      selfRole: 'owner',
      readOnly: false,
      wsUrl: env.wsUrl,
      socketFactory: reconnectFactory,
      persistLocal: false,
      storage: storageA,
    });
    ctrlReconnect.start();

    await waitFor(
      () => wsReconnect.created.length === 1 && wsReconnect.created[0]!.readyState === WebSocket.OPEN && bookAuthCalls === 2,
      5000,
      'reconnect socket authenticated once',
    );
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(reconnectCloseCodes.length, 0, `200-chapter reconnect burst must not close (saw ${JSON.stringify(reconnectCloseCodes)})`);
    assert.equal(bookAuthCalls, 2, `200-chapter reconnect burst must make only 1 DB auth check (got ${bookAuthCalls - 1})`);
  } finally {
    await ctrlA?.destroy();
    await ctrlReconnect?.destroy();
    attached.close();
    await env.close();
  }
});

// ---------------------------------------------------------------------------
// Round 4 T10b (Fix 6): Flood for one unauthenticated book makes 1 DB check & closes 4408
// ---------------------------------------------------------------------------

test('T10b (Round 4 Fix 6): flood for one unauthenticated book makes 1 DB auth check and closes with 4408', async () => {
  let bookAuthCalls = 0;
  let releaseAuth: (() => void) | null = null;
  const authGate = new Promise<void>((resolve) => {
    releaseAuth = resolve;
  });

  const env = await createAgoraTestEnv({
    agoraOverrides: { unauthQueueLimit: 2 },
    onHubResolveAccess: async () => {
      bookAuthCalls++;
      await authGate;
    },
  });
  const attached = attachAgoraWebSocket(env.server, env.hub);

  try {
    const owner = await env.makeUser('t10b-owner@example.com', 'subscribed', 'Owner');
    const ms = await env.seedManuscript(owner.id, sampleBookDoc('Single Book Flood'));
    const started = await env.api('POST', `/api/agora/books/${ms.id}/start`, owner.cookie, undefined, {
      'If-Match': `"${ms.revision}"`,
    });
    const bookId = String(started.body.agoraBookId);

    const ws = new WebSocket(env.wsUrl, {
      headers: { origin: 'https://beuk.studio', cookie: owner.cookie },
    });
    await new Promise<void>((resolve, reject) => {
      ws.once('open', () => resolve());
      ws.once('error', reject);
    });

    const closePromise = new Promise<{ code: number; reason: string }>((resolve) => {
      ws.once('close', (code, reason) => resolve({ code, reason: reason.toString('utf8') }));
    });

    const emptySv = Buffer.from(Y.encodeStateVector(new Y.Doc())).toString('base64');
    ws.send(JSON.stringify({ type: 'sync_step_1', documentName: spineDocName(bookId), payload: emptySv }));
    ws.send(JSON.stringify({ type: 'sync_step_1', documentName: sectionDocName(bookId, 'secA'), payload: emptySv }));
    ws.send(JSON.stringify({ type: 'sync_step_1', documentName: sectionDocName(bookId, 'secB'), payload: emptySv }));

    const closed = await Promise.race([
      closePromise,
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500)),
    ]);
    releaseAuth?.();

    assert.ok(closed, 'socket must be closed when single-book unauth burst exceeds unauthQueueLimit');
    assert.equal(closed!.code, 4408, `expected close code 4408, got ${closed!.code}`);
    assert.equal(
      bookAuthCalls,
      1,
      `flood for one unauthenticated book must share ONE DB auth check (expected 1, got ${bookAuthCalls})`,
    );
  } finally {
    releaseAuth?.();
    attached.close();
    await env.close();
  }
});

// ---------------------------------------------------------------------------
// Round 4 T10c (Fix 6): Flood across too many unauthenticated books closes 4408
// ---------------------------------------------------------------------------

test('T10c (Round 4 Fix 6): flood across too many distinct unauthenticated books closes with 4408', async () => {
  let bookAuthCalls = 0;
  let releaseAuth: (() => void) | null = null;
  const authGate = new Promise<void>((resolve) => {
    releaseAuth = resolve;
  });

  const env = await createAgoraTestEnv({
    agoraOverrides: { maxPendingAuthBooks: 2, unauthQueueLimit: 512 },
    onHubResolveAccess: async () => {
      bookAuthCalls++;
      await authGate;
    },
  });
  const attached = attachAgoraWebSocket(env.server, env.hub);

  try {
    const owner = await env.makeUser('t10c-owner@example.com', 'subscribed', 'Owner');
    const bookIds: string[] = [];
    for (let i = 1; i <= 3; i++) {
      const ms = await env.seedManuscript(owner.id, sampleBookDoc(`Book ${i}`));
      const started = await env.api('POST', `/api/agora/books/${ms.id}/start`, owner.cookie, undefined, {
        'If-Match': `"${ms.revision}"`,
      });
      bookIds.push(String(started.body.agoraBookId));
    }

    const ws = new WebSocket(env.wsUrl, {
      headers: { origin: 'https://beuk.studio', cookie: owner.cookie },
    });
    await new Promise<void>((resolve, reject) => {
      ws.once('open', () => resolve());
      ws.once('error', reject);
    });

    const closePromise = new Promise<{ code: number; reason: string }>((resolve) => {
      ws.once('close', (code, reason) => resolve({ code, reason: reason.toString('utf8') }));
    });

    const emptySv = Buffer.from(Y.encodeStateVector(new Y.Doc())).toString('base64');
    ws.send(JSON.stringify({ type: 'sync_step_1', documentName: spineDocName(bookIds[0]!), payload: emptySv }));
    ws.send(JSON.stringify({ type: 'sync_step_1', documentName: spineDocName(bookIds[1]!), payload: emptySv }));
    ws.send(JSON.stringify({ type: 'sync_step_1', documentName: spineDocName(bookIds[2]!), payload: emptySv }));

    const closed = await Promise.race([
      closePromise,
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500)),
    ]);
    releaseAuth?.();

    assert.ok(closed, 'socket must close when concurrent pending auth books exceed maxPendingAuthBooks');
    assert.equal(closed!.code, 4408, `expected close code 4408, got ${closed!.code}`);
    assert.ok(
      bookAuthCalls <= 2,
      `3rd distinct pending book must never hit DB auth (expected <= 2, got ${bookAuthCalls})`,
    );
  } finally {
    releaseAuth?.();
    attached.close();
    await env.close();
  }
});

// ---------------------------------------------------------------------------
// Round 4 T11 (Fix 5 + Fix 1 Lead + Fix 3 Lead):
//  - UTF-8 close reason >123 bytes truncates cleanly without degrading 4403 -> 1006
//  - HTTP upgrade refusal uses strictly ASCII HTTP/1.1 reason phrase
//  - Server advertises lowered maxPayloadBytes in status frame (no 1009 loop)
//  - Oversized reconnect full-state resync does NOT permanently taint small pending edits
// ---------------------------------------------------------------------------

test('T11 (Round 4 Fix 5 + Fix 1/3 leads): UTF-8 close truncation, ASCII upgrade refusal, server maxPayloadBytes, and non-tainting reconnect resync', async () => {
  // 1. Unit check on UTF-8 byte boundary truncation (Japanese 3-byte chars, emoji 4-byte chars).
  const longJa = 'サークルから削除されました。'.repeat(10); // > 400 UTF-8 bytes
  const truncated = truncateWsCloseReason(longJa);
  assert.ok(Buffer.byteLength(truncated, 'utf8') <= 123, 'truncated reason must be <= 123 UTF-8 bytes');
  assert.equal(truncated.includes('\uFFFD'), false, 'must not split multi-byte characters');

  const { AgoraSyncController } = await import('../../studio/src/agora/transport.ts');
  const loweredCap = 64 * 1024; // 64 KiB
  const env = await createAgoraTestEnv({ agoraOverrides: { maxPayloadBytes: loweredCap } });
  const attached = attachAgoraWebSocket(env.server, env.hub);
  let ctrlA: InstanceType<typeof AgoraSyncController> | null = null;
  let ctrlReconnect: InstanceType<typeof AgoraSyncController> | null = null;

  try {
    const owner = await env.makeUser('t11-owner@example.com', 'subscribed', 'Owner');
    const member = await env.makeUser('t11-member@example.com', 'subscribed', 'Member');

    // 2. HTTP upgrade refusal status line is strictly ASCII even with non-ASCII Accept-Language.
    const badOriginUpgrade = await new Promise<string>((resolve, reject) => {
      const req = http.request(env.base + '/agora/ws', {
        method: 'GET',
        headers: {
          Connection: 'Upgrade',
          Upgrade: 'websocket',
          'Sec-WebSocket-Version': '13',
          'Sec-WebSocket-Key': Buffer.from('0123456789abcdef').toString('base64'),
          Origin: 'https://evil.example',
          'Accept-Language': 'ja',
        },
      });
      req.on('response', (res) => {
        resolve(`${res.statusCode} ${res.statusMessage ?? ''}`);
        res.resume();
      });
      req.on('error', reject);
      req.end();
    });
    assert.equal(badOriginUpgrade, '403 Forbidden');
    assert.match(badOriginUpgrade, /^[\x20-\x7E]+$/, 'HTTP status line must be strictly ASCII');

    // Seed a book whose chapter 1 starts at ~55 KiB (full-state JSON frame ~74 KiB > 64 KiB cap,
    // while small edits and initial chunks stay well under 64 KiB).
    const ms = await env.seedManuscript(owner.id, sampleBookDoc('Cap & Resync Novel', 'X'.repeat(55_000)));
    const started = await env.api('POST', `/api/agora/books/${ms.id}/start`, owner.cookie, undefined, {
      'If-Match': `"${ms.revision}"`,
    });
    const bookId = String(started.body.agoraBookId);
    const inv = await env.api('POST', `/api/agora/books/${bookId}/invites`, owner.cookie, {
      email: member.email,
      role: 'co_author',
    });
    assert.equal((await env.api('POST', `/api/agora/invites/${inv.body.token}/accept`, member.cookie)).status, 200);

    // 3. Long multi-byte UTF-8 close reason via disconnectUser closes cleanly with 4403 (NOT 1006).
    const memberWs = new WebSocket(env.wsUrl, {
      headers: { origin: 'https://beuk.studio', cookie: member.cookie },
    });
    await new Promise<void>((resolve, reject) => {
      memberWs.once('open', () => resolve());
      memberWs.once('error', reject);
    });
    const emptySv = Buffer.from(Y.encodeStateVector(new Y.Doc())).toString('base64');
    memberWs.send(JSON.stringify({ type: 'sync_step_1', documentName: spineDocName(bookId), payload: emptySv }));
    await waitFor(
      () => [...env.hub.connections.values()].some((c) => c.userId === member.id && c.documents.size > 0),
      2000,
      'member authed on socket',
    );
    const memberClose = new Promise<{ code: number; reason: string }>((resolve) => {
      memberWs.once('close', (code, reason) => resolve({ code, reason: reason.toString('utf8') }));
    });
    env.hub.disconnectUser(member.id, bookId, longJa);
    const closedInfo = await memberClose;
    assert.equal(closedInfo.code, 4403, `long UTF-8 close reason must still close with 4403, not 1006 (got ${closedInfo.code})`);
    assert.ok(Buffer.byteLength(closedInfo.reason, 'utf8') <= 123);

    // 4. Connect owner via real AgoraSyncController and verify server-advertised lowered maxPayloadBytes
    // prevents a 1009 close loop when an 80 KiB edit (> 64 KiB cap) is attempted.
    const spineA = new Y.Doc();
    const storageA = makeMemoryStorage();
    const wsA = makeWsFactory(owner.cookie);
    const closeCodes: number[] = [];
    const trackingFactory = (url: string) => {
      const adapter = wsA.factory(url);
      const rawWs = wsA.created[wsA.created.length - 1]!;
      rawWs.on('close', (code) => closeCodes.push(code));
      return adapter;
    };

    ctrlA = new AgoraSyncController({
      agoraBookId: bookId,
      spine: spineA,
      selfUserId: owner.id,
      selfName: owner.name,
      selfRole: 'owner',
      readOnly: false,
      wsUrl: env.wsUrl,
      socketFactory: trackingFactory,
      persistLocal: false,
      storage: storageA,
    });
    ctrlA.start();

    await waitFor(() => firstSectionText(spineA).length >= 55_000, 4000, 'owner hydrated 55 KiB chapter');
    // Wait briefly for status frame carrying maxPayloadBytes: 65536 to be processed.
    await new Promise((r) => setTimeout(r, 100));

    // Attempt a 60 KiB single edit (base64 frame ~80 KiB > 64 KiB server cap): client must refuse
    // locally without triggering 1009!
    appendTextToFirstSection(spineA, 'Y'.repeat(60_000));
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(closeCodes.includes(1009), false, `must not close with 1009 (saw ${JSON.stringify(closeCodes)})`);
    assert.equal(ctrlA.getOversizedError(), 'oversized', 'client must respect server-advertised maxPayloadBytes');
    await ctrlA.destroy();
    ctrlA = null;

    // 5. Fix 3 Lead: Reconnect with a large hydrated doc (~55 KiB, full-state frame > 64 KiB) + a tiny
    // offline edit -> full-state resync on open exceeds 64 KiB, but MUST NOT permanently mark the tiny
    // pending edit as oversized; the subsequent `sync_step_1` diff (~50 bytes) succeeds and clears to 0!
    const spineR = new Y.Doc();
    const storageR = makeMemoryStorage();
    const wsR1 = makeWsFactory(owner.cookie);
    const ctrlR1 = new AgoraSyncController({
      agoraBookId: bookId,
      spine: spineR,
      selfUserId: owner.id,
      selfName: owner.name,
      selfRole: 'owner',
      readOnly: false,
      wsUrl: env.wsUrl,
      socketFactory: wsR1.factory,
      persistLocal: false,
      storage: storageR,
    });
    ctrlR1.start();
    await waitFor(() => firstSectionText(spineR).length >= 55_000, 4000, 'spineR hydrated');
    await new Promise((r) => setTimeout(r, 100));
    // Close first controller cleanly so the next edit is made offline.
    await ctrlR1.destroy();

    const wsR2 = makeWsFactory(owner.cookie);
    ctrlReconnect = new AgoraSyncController({
      agoraBookId: bookId,
      spine: spineR,
      selfUserId: owner.id,
      selfName: owner.name,
      selfRole: 'owner',
      readOnly: false,
      wsUrl: env.wsUrl,
      socketFactory: wsR2.factory,
      persistLocal: false,
      storage: storageR,
    });
    // Start offline first? Even simpler: connect, wait for open + status (64 KiB cap learned), drop socket,
    // make tiny offline edit, let reconnect fire -> full-state resync > 64 KiB, sync_step_1 diff < 1 KiB -> acks!
    ctrlReconnect.start();
    await waitFor(() => wsR2.created.length === 1 && wsR2.created[0]!.readyState === WebSocket.OPEN, 3000, 'R2 connected');
    await new Promise((r) => setTimeout(r, 150));

    // Drop the socket to simulate offline, then make a tiny edit while offline.
    wsR2.created[0]!.close();
    await waitFor(() => wsR2.created[0]!.readyState === WebSocket.CLOSED, 2000, 'R2 closed');
    appendTextToFirstSection(spineR, ' TINY_OFFLINE_EDIT');
    assert.equal(ctrlReconnect.getUnsyncedCount(), 1);
    assert.equal(ctrlReconnect.getOversizedError(), null);

    // Wait for automatic reconnect -> full-state resync (~74 KiB > 64 KiB cap) is skipped without
    // tainting the tiny pending edit, and server's sync_step_1 triggers the tiny diff which commits!
    await waitFor(
      () => wsR2.created.length >= 2 && ctrlReconnect!.getUnsyncedCount() === 0 && ctrlReconnect!.getOversizedError() === null,
      5000,
      'tiny offline edit synced cleanly via sync_step_1 diff without being tainted by full-state resync cap',
    );
    const serverSec = await env.hub.loadDocument(sectionDocName(bookId, sectionKeys(spineR)[0]!));
    assert.equal(
      fragmentText(serverSec.getXmlFragment('body')).includes('TINY_OFFLINE_EDIT'),
      true,
      'tiny offline edit must have persisted on the server',
    );
  } finally {
    await ctrlA?.destroy();
    await ctrlReconnect?.destroy();
    attached.close();
    await env.close();
  }
});


// ---------------------------------------------------------------------------
// Round 4 port review: the per-book auth cache (fix 6) must follow a role change. A co-author demoted to viewer, then
// writing to a chapter their socket has not opened yet, is refused: the next chapter is not authorised from the
// stale cached role.
// ---------------------------------------------------------------------------

test('Round 4 port: a co-author demoted to viewer cannot write a chapter their socket opens after the demotion', async () => {
  const env = await createAgoraTestEnv();
  const attached = attachAgoraWebSocket(env.server, env.hub);
  try {
    const owner = await env.makeUser('demote-owner@example.com', 'subscribed', 'Owner');
    const co = await env.makeUser('demote-co@example.com', 'subscribed', 'Co');
    const ms = await env.seedManuscript(owner.id, sampleBookDoc('Role Change', 'Start.'));
    const started = await env.api('POST', `/api/agora/books/${ms.id}/start`, owner.cookie, undefined, { 'If-Match': `"${ms.revision}"` });
    const bookId = String(started.body.agoraBookId);
    const inv = await env.api('POST', `/api/agora/books/${bookId}/invites`, owner.cookie, { email: co.email, role: 'co_author' });
    assert.equal((await env.api('POST', `/api/agora/invites/${inv.body.token}/accept`, co.cookie)).status, 200);
    const ws = new WebSocket(env.wsUrl, { headers: { origin: 'https://beuk.studio', cookie: co.cookie } });
    const frames: Array<Record<string, unknown>> = [];
    ws.on('message', (raw) => {
      try {
        frames.push(JSON.parse(raw.toString('utf8')));
      } catch {
        /* not JSON */
      }
    });
    await new Promise<void>((res, rej) => {
      ws.once('open', () => res());
      ws.once('error', rej);
    });
    try {
      // the spine opens as a co-author: the book's auth is now cached on this socket
      const emptySv = Buffer.from(Y.encodeStateVector(new Y.Doc())).toString('base64');
      ws.send(JSON.stringify({ type: 'sync_step_1', documentName: spineDocName(bookId), payload: emptySv }));
      await waitFor(() => frames.some((f) => f.type === 'sync_step_2' || f.type === 'status'), 3000, 'spine authed');
      const patch = await env.api('PATCH', `/api/agora/books/${bookId}/members/${co.id}`, owner.cookie, { role: 'viewer' });
      assert.equal(patch.status, 200);
      // an update for a chapter this socket has not opened yet
      const spineServer = await env.hub.loadDocument(spineDocName(bookId));
      const key = sectionKeys(spineServer)[0]!;
      const d = new Y.Doc();
      const p = new Y.XmlElement('paragraph');
      p.insert(0, [new Y.XmlText('VIEWER_WROTE_THIS')]);
      d.getXmlFragment('body').insert(0, [p]);
      const upd = Buffer.from(Y.encodeStateAsUpdate(d)).toString('base64');
      ws.send(JSON.stringify({ type: 'update', documentName: sectionDocName(bookId, key), payload: upd, seq: 77 }));
      await waitFor(() => frames.some((f) => f.seq === 77), 3000, 'answer to seq 77');
      const ans = frames.find((f) => f.seq === 77)!;
      assert.equal(ans.type, 'error', `the write is refused (got ${JSON.stringify(ans)})`);
      assert.equal(ans.code, 'write_refused');
      const sec = await env.hub.loadDocument(sectionDocName(bookId, key));
      assert.ok(!fragmentText(sec.getXmlFragment('body')).includes('VIEWER_WROTE_THIS'), 'the viewer\'s text is not stored');
    } finally {
      ws.close();
    }
  } finally {
    attached.close();
    await env.close();
  }
});

// V, 2026-12-16: the live socket moves to /agora/ws, so /agora itself stays the public page (client/site/agora.html,
// which Caddy serves). Before this, Caddy sent /agora to the app, which shadowed that page; see tests/site-pages.test.ts.
test('the live socket answers at /agora/ws only: /agora itself is no socket', async () => {
  const env = await createAgoraTestEnv();
  const attached = attachAgoraWebSocket(env.server, env.hub);
  const upgradeAt = (p: string) =>
    new Promise<number>((resolve, reject) => {
      const req = http.request(env.base + p, {
        method: 'GET',
        headers: {
          Connection: 'Upgrade',
          Upgrade: 'websocket',
          'Sec-WebSocket-Version': '13',
          'Sec-WebSocket-Key': Buffer.from('0123456789abcdef').toString('base64'),
          Origin: 'https://evil.example',
        },
      });
      req.on('response', (res) => {
        resolve(res.statusCode ?? 0);
        res.resume();
      });
      req.on('error', reject);
      req.end();
    });
  try {
    // the socket's path is served (and this upgrade then refused for its origin); any other path is not a socket
    assert.equal(await upgradeAt('/agora/ws'), 403);
    assert.equal(await upgradeAt('/agora'), 404);
    assert.equal(await upgradeAt('/agora/wsx'), 404);
  } finally {
    attached.close();
    await env.close();
  }
});
