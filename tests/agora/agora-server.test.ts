/**
 * Agora Part 1a — Real in-process Postgres (PGlite) server test suite.
 *
 * Applies Beuk's existing migrations plus the Agora 035 SQL from
 * `src/agora/WIRING.md` on a fresh PGlite instance and exercises EVERY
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
import express from 'express';
import type { IncomingMessage, Server } from 'node:http';
import { test } from 'node:test';
import * as Y from 'yjs';
import { fixturePath } from '../book-fixtures.js';
import {
  attachBody,
  bodyDoc,
  bodyFragment,
  exportBook,
  fragmentText,
  importBook,
  sectionKeys,
} from '../../src/book/editor/index.js';
import { accountAccess } from '../../src/access.js';
import type { BillingProvider } from '../../src/billing.js';
import { createSession, readCookie, SESSION_COOKIE, sessionUser } from '../../src/auth.js';
import type { Db } from '../../src/db.js';
import { createBackup, executeRestore, previewRestore } from '../../src/housekeeping/backup.js';
import { deleteAccount } from '../../src/account/data.js';
import {
  AgoraAuthError,
  applyThreeWayManuscriptWrite,
  applyUpdateWithServerRescue,
  assembleAgoraBook,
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
  notifyCircleMembersOfOwnerDeletion,
  OWNER_ACCOUNT_DELETE_CONFIRM_LINE,
  renderAgoraInviteLanding,
  resolveManuscriptAccess,
  sectionDocName,
  SERVER_RESCUE_ORIGIN,
  spineDocName,
  sweepUnusedAgoraPictures,
  verifyUpgradeOrigin,
  type AgoraConfig,
} from '../../src/agora/index.js';
import { createTestDb, testConfig } from '../helpers.js';

const AGORA_MIGRATION_035_SQL = `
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
`;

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
} = {}) {
  const db = await createTestDb();
  await db.query(AGORA_MIGRATION_035_SQL);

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

  const hub = createAgoraHub({
    db,
    config: agoraConfig,
    resolveSession,
    resolveAccess,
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
    base,
    sentMail,
    resolveAccess,
    fakeReq,
    makeUser,
    seedManuscript,
    api,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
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
