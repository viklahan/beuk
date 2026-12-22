/**
 * Agora Part 1 — Membership, paid-member enforcement, allowlist,
 * removal-notice persistence (surviving book/circle deletion),
 * and unified "owner or member with this right" manuscript access helper.
 *
 * Paid-member rule (V's answer 1):
 *   - "Paid" means AccessState 'subscribed' or 'grace' (or 'open' when billing is off).
 *   - Beuk's own free trial ('trial') is NOT paid.
 *   - Every role pays, including viewers.
 *   - A lapsed member ('paused'), including the owner, drops to read-only immediately,
 *     keeps reading and exporting (P4), keeps their seat, and cannot invite.
 */

import type { AccessState, AccountAccess } from '../access.js';
import type { Db } from '../db.js';
import { agoraT } from './strings.js';
import {
  ROLE_RIGHTS,
  type AgoraConfig,
  type AgoraPlanStatus,
  type AgoraReadOnlyReason,
  type AgoraRemovalNotice,
  type AgoraRemovalReason,
  type AgoraRight,
  type AgoraRole,
} from './types.js';

export type AccessResolver = (userId: string) => Promise<AccountAccess>;

/**
 * True when an account meets V's paid-member rule for Agora.
 *
 * Billing-off rule: when `billingOn === false` and `state === 'open'` (self-hosted
 * or local dev without Stripe keys), `paid` is `true` so circles remain usable
 * without Stripe. When `billingOn === true`, ONLY `'subscribed'` and `'grace'`
 * qualify — `'trial'` and `'paused'` do NOT.
 */
export function evaluateAgoraPlan(
  access: Pick<AccountAccess, 'billingOn' | 'state'>,
  lang = 'en',
): AgoraPlanStatus {
  if (!access.billingOn && access.state === 'open') {
    return { paid: true, accessState: 'open', reason: null };
  }
  if (access.state === 'subscribed' || access.state === 'grace') {
    return { paid: true, accessState: access.state, reason: null };
  }
  if (access.state === 'trial') {
    return {
      paid: false,
      accessState: 'trial',
      reason: agoraT('agora.paidGate', undefined, lang),
    };
  }
  return {
    paid: false,
    accessState: access.state,
    reason: agoraT('agora.lapsedReadOnly', undefined, lang),
  };
}

/** True when `state` itself is a paid subscription state. */
export function isPaidState(state: AccessState, billingOn = true): boolean {
  if (!billingOn && state === 'open') return true;
  return state === 'subscribed' || state === 'grace';
}

/** Check whether the server flag and optional account allowlist enable Agora for `userId`. */
export function isAccountAllowedForAgora(config: AgoraConfig, userId: string): boolean {
  if (!config.enabled) return false;
  if (config.allowlist.length === 0) return true;
  return config.allowlist.includes(userId);
}

/** Does `role` grant `right` under Part 1 rules? */
export function roleHasRight(role: AgoraRole, right: AgoraRight): boolean {
  return ROLE_RIGHTS[role]?.has(right) ?? false;
}

export interface MembershipCheck {
  agoraBookId: string;
  manuscriptId: string;
  ownerId: string;
  role: AgoraRole;
  /** Effective read-only status (true for viewers, future roles, or lapsed members). */
  readOnly: boolean;
  /** Structured read-only reason for Studio UI (`'viewer' | 'plan_lapsed' | null`). */
  readOnlyReason: AgoraReadOnlyReason;
  /** Human-readable reason when writing is blocked due to role or lapsed plan. */
  readOnlyMessage: string | null;
  plan: AgoraPlanStatus;
}

export type MembershipResolution =
  | { ok: true; membership: MembershipCheck }
  | {
      ok: false;
      code: 'not_found' | 'not_member' | 'removed' | 'not_paid' | 'not_allowed';
      status: number;
      reason: string;
      removal?: AgoraRemovalNotice;
    };

/** Build a unified wire `AgoraRemovalNotice` with localized headline. */
export function buildRemovalNotice(
  input: {
    agoraBookId: string;
    manuscriptId: string | null;
    bookTitle: string;
    ownerName: string;
    reason: AgoraRemovalReason;
    removedAt: string;
  },
  lang = 'en',
): AgoraRemovalNotice {
  const base: AgoraRemovalNotice = {
    agoraBookId: input.agoraBookId,
    manuscriptId: input.manuscriptId,
    bookTitle: input.bookTitle || agoraT('agora.untitledBook', undefined, lang),
    ownerName: input.ownerName || agoraT('agora.defaultOwner', undefined, lang),
    reason: input.reason,
    removedAt: input.removedAt,
    headline: '',
  };
  base.headline = formatRemovalHeadline(base, lang);
  return base;
}

/**
 * Persist an unacknowledged removal / circle-closed / book-deleted / owner-deleted
 * notice in the standalone `agora_removal_notices` table so it SURVIVES deletion
 * of the `agora_books` row (C1 fix).
 */
export async function recordAgoraRemovalNotice(
  db: Db,
  notice: {
    userId: string;
    agoraBookId: string;
    manuscriptId: string | null;
    bookTitle: string;
    ownerName: string;
    reason: AgoraRemovalReason;
    removedAt: string;
  },
): Promise<void> {
  await db.query(
    `insert into agora_removal_notices
       (user_id, agora_book_id, manuscript_id, book_title, owner_name, reason, removed_at, acknowledged_at)
     values ($1, $2, $3, $4, $5, $6, $7, null)
     on conflict (user_id, agora_book_id)
     do update set
       manuscript_id = excluded.manuscript_id,
       book_title = excluded.book_title,
       owner_name = excluded.owner_name,
       reason = excluded.reason,
       removed_at = excluded.removed_at,
       acknowledged_at = null`,
    [
      notice.userId,
      notice.agoraBookId,
      notice.manuscriptId,
      notice.bookTitle || agoraT('agora.untitledBook'),
      notice.ownerName || agoraT('agora.defaultOwner'),
      notice.reason,
      notice.removedAt,
    ],
  );
}

/** Acknowledge a removal notice in both `agora_removal_notices` and `agora_members`. */
export async function ackAgoraRemovalNotice(
  db: Db,
  userId: string,
  agoraBookId: string,
): Promise<void> {
  await db.query(
    `update agora_removal_notices
     set acknowledged_at = now()
     where user_id = $1 and agora_book_id = $2 and acknowledged_at is null`,
    [userId, agoraBookId],
  );
  await db.query(
    `update agora_members
     set removal_acknowledged_at = now()
     where book_id = $1 and user_id = $2 and removed_at is not null`,
    [agoraBookId, userId],
  );
}

/** Resolve a user's active membership and effective readOnly flag for an Agora book. */
export async function resolveAgoraMembership(
  db: Db,
  config: AgoraConfig,
  resolveAccess: AccessResolver,
  bookId: string,
  userId: string,
  lang = 'en',
): Promise<MembershipResolution> {
  if (!config.enabled) {
    return { ok: false, code: 'not_found', status: 404, reason: agoraT('agora.error.notEnabled', undefined, lang) };
  }

  const bookRes = await db.query<{ id: string; manuscript_id: string; owner_id: string; title: string | null }>(
    `select ab.id, ab.manuscript_id, ab.owner_id, m.title as title
     from agora_books ab
     left join manuscripts m on m.id = ab.manuscript_id
     where ab.id = $1`,
    [bookId],
  );
  const book = bookRes.rows[0];
  if (!book) {
    const notice = await getPendingRemovalNotice(db, userId, bookId, lang);
    if (notice) {
      return {
        ok: false,
        code: 'removed',
        status: 403,
        reason: notice.headline,
        removal: notice,
      };
    }
    return { ok: false, code: 'not_found', status: 404, reason: agoraT('agora.error.circleNotFound', undefined, lang) };
  }

  const memRes = await db.query<{
    role: AgoraRole;
    removed_at: string | null;
    removal_reason: AgoraRemovalReason | null;
    actor_email: string | null;
  }>(
    `select am.role, am.removed_at, am.removal_reason, u.email as actor_email
     from agora_members am
     left join users u on u.id = am.removed_by
     where am.book_id = $1 and am.user_id = $2`,
    [bookId, userId],
  );
  const mem = memRes.rows[0];
  if (!mem) {
    return { ok: false, code: 'not_member', status: 403, reason: agoraT('agora.error.notInCircle', undefined, lang) };
  }
  if (mem.removed_at) {
    const notice = buildRemovalNotice(
      {
        agoraBookId: book.id,
        manuscriptId: book.manuscript_id,
        bookTitle: book.title || agoraT('agora.untitledBook', undefined, lang),
        ownerName: displayNameFromEmail(mem.actor_email) || agoraT('agora.defaultOwner', undefined, lang),
        reason: mem.removal_reason ?? 'removed',
        removedAt: new Date(mem.removed_at).toISOString(),
      },
      lang,
    );
    return {
      ok: false,
      code: 'removed',
      status: 403,
      reason: notice.headline,
      removal: notice,
    };
  }

  const access = await resolveAccess(userId);
  const plan = evaluateAgoraPlan(access, lang);

  // Free trial accounts are refused outright (V's answer 1: trial is not paid).
  if (!plan.paid && plan.accessState === 'trial') {
    return {
      ok: false,
      code: 'not_paid',
      status: 402,
      reason: agoraT('agora.paidGate', undefined, lang),
    };
  }

  // Paused/lapsed members keep reading & exporting (P4) and keep their seat,
  // but go read-only immediately until they renew.
  const canRoleWrite = roleHasRight(mem.role, 'write');
  const readOnly = !canRoleWrite || !plan.paid;
  const readOnlyReason: AgoraReadOnlyReason = !plan.paid
    ? 'plan_lapsed'
    : !canRoleWrite
      ? mem.role === 'reviewer'
        ? 'reviewer'
        : 'viewer'
      : null;
  const readOnlyMessage = !plan.paid
    ? plan.reason
    : !canRoleWrite
      ? mem.role === 'reviewer'
        ? agoraT('agora.reviewerReadOnly', undefined, lang)
        : agoraT('agora.viewerReadOnly', undefined, lang)
      : null;

  return {
    ok: true,
    membership: {
      agoraBookId: book.id,
      manuscriptId: book.manuscript_id,
      ownerId: book.owner_id,
      role: mem.role,
      readOnly,
      readOnlyReason,
      readOnlyMessage,
      plan,
    },
  };
}

export interface ManuscriptAccess {
  manuscriptId: string;
  ownerId: string;
  isOwner: boolean;
  agoraBookId: string | null;
  role: AgoraRole;
}

/**
 * THE ONE helper replacing owner-scoped manuscript queries across routes
 * (read, export, beta-reader shares) when Agora is enabled.
 *
 * Returns null (caller responds 404 so existence is never leaked) if the user
 * is neither the manuscript owner nor an active Agora member with `right`.
 */
export async function resolveManuscriptAccess(
  db: Db,
  manuscriptId: string,
  userId: string,
  right: AgoraRight,
  agoraEnabled: boolean,
): Promise<ManuscriptAccess | null> {
  // Fast path: direct owner of the manuscript.
  const ownRes = await db.query<{ id: string; user_id: string; agora_id: string | null }>(
    `select m.id, m.user_id, ab.id as agora_id
     from manuscripts m
     left join agora_books ab on ab.manuscript_id = m.id
     where m.id = $1 and m.user_id = $2`,
    [manuscriptId, userId],
  );
  const own = ownRes.rows[0];
  if (own) {
    return {
      manuscriptId: own.id,
      ownerId: own.user_id,
      isOwner: true,
      agoraBookId: agoraEnabled ? own.agora_id : null,
      role: 'owner',
    };
  }

  if (!agoraEnabled) return null;

  // Member path: active (non-removed) member of an Agora book linked to this manuscript.
  const memRes = await db.query<{
    manuscript_id: string;
    owner_id: string;
    agora_id: string;
    role: AgoraRole;
  }>(
    `select ab.manuscript_id, ab.owner_id, ab.id as agora_id, am.role
     from agora_books ab
     join agora_members am on am.book_id = ab.id
     where ab.manuscript_id = $1
       and am.user_id = $2
       and am.removed_at is null`,
    [manuscriptId, userId],
  );
  const mem = memRes.rows[0];
  if (!mem) return null;
  if (!roleHasRight(mem.role, right)) return null;

  return {
    manuscriptId: mem.manuscript_id,
    ownerId: mem.owner_id,
    isOwner: false,
    agoraBookId: mem.agora_id,
    role: mem.role,
  };
}

/** Count active (non-removed) members in an Agora book. */
export async function countActiveMembers(db: Db, bookId: string): Promise<number> {
  const r = await db.query<{ n: string | number }>(
    'select count(*) as n from agora_members where book_id = $1 and removed_at is null',
    [bookId],
  );
  return Number(r.rows[0]?.n ?? 0);
}

/** Revoke any beta-reader shares a departing/removed co-author created for this book. */
export async function revokeMemberBookShares(
  tx: Db,
  manuscriptId: string,
  memberUserId: string,
): Promise<number> {
  const r = await tx.query<{ id: string }>(
    `update shares
     set revoked_at = coalesce(revoked_at, now())
     where manuscript_id = $1 and owner_id = $2 and revoked_at is null
     returning id`,
    [manuscriptId, memberUserId],
  );
  return r.rows.length;
}

/** Look up an unacknowledged removal / circle-closed / deletion notice for a user's device. */
export async function getPendingRemovalNotice(
  db: Db,
  userId: string,
  bookId: string,
  lang = 'en',
): Promise<AgoraRemovalNotice | null> {
  // 1. Check standalone `agora_removal_notices` first (survives circle close & book deletion).
  const standalone = await db.query<{
    agora_book_id: string;
    manuscript_id: string | null;
    book_title: string;
    owner_name: string;
    reason: AgoraRemovalReason;
    removed_at: string;
  }>(
    `select agora_book_id, manuscript_id, book_title, owner_name, reason, removed_at
     from agora_removal_notices
     where user_id = $1
       and agora_book_id = $2
       and acknowledged_at is null`,
    [userId, bookId],
  );
  const s = standalone.rows[0];
  if (s) {
    return buildRemovalNotice(
      {
        agoraBookId: s.agora_book_id,
        manuscriptId: s.manuscript_id,
        bookTitle: s.book_title,
        ownerName: s.owner_name,
        reason: s.reason,
        removedAt: new Date(s.removed_at).toISOString(),
      },
      lang,
    );
  }

  // 2. Fallback to `agora_members` for still-existing books.
  const r = await db.query<{
    book_id: string;
    manuscript_id: string | null;
    book_title: string | null;
    removed_at: string;
    removal_reason: AgoraRemovalReason | null;
    actor_email: string | null;
  }>(
    `select am.book_id,
            ab.manuscript_id,
            coalesce(am.removed_book_title, m.title) as book_title,
            am.removed_at,
            am.removal_reason,
            coalesce(am.removed_by_label, u.email) as actor_email
     from agora_members am
     left join agora_books ab on ab.id = am.book_id
     left join manuscripts m on m.id = ab.manuscript_id
     left join users u on u.id = am.removed_by
     where am.user_id = $1
       and am.book_id = $2
       and am.removed_at is not null
       and am.removal_acknowledged_at is null`,
    [userId, bookId],
  );
  const row = r.rows[0];
  if (!row) return null;
  return buildRemovalNotice(
    {
      agoraBookId: row.book_id,
      manuscriptId: row.manuscript_id,
      bookTitle: row.book_title || agoraT('agora.untitledBook', undefined, lang),
      ownerName: displayNameFromEmail(row.actor_email) || agoraT('agora.defaultOwner', undefined, lang),
      reason: row.removal_reason ?? 'removed',
      removedAt: new Date(row.removed_at).toISOString(),
    },
    lang,
  );
}

/** List all unacknowledged removal notices for a user (returned on shelf refresh). */
export async function listPendingRemovalNotices(
  db: Db,
  userId: string,
  lang = 'en',
): Promise<AgoraRemovalNotice[]> {
  const byBook = new Map<string, AgoraRemovalNotice>();

  // 1. Standalone notices that survive `agora_books` deletion (circle closed, book deleted, owner deleted, removed).
  const standalone = await db.query<{
    agora_book_id: string;
    manuscript_id: string | null;
    book_title: string;
    owner_name: string;
    reason: AgoraRemovalReason;
    removed_at: string;
  }>(
    `select agora_book_id, manuscript_id, book_title, owner_name, reason, removed_at
     from agora_removal_notices
     where user_id = $1
       and acknowledged_at is null
     order by removed_at desc`,
    [userId],
  );
  for (const s of standalone.rows) {
    byBook.set(
      s.agora_book_id,
      buildRemovalNotice(
        {
          agoraBookId: s.agora_book_id,
          manuscriptId: s.manuscript_id,
          bookTitle: s.book_title,
          ownerName: s.owner_name,
          reason: s.reason,
          removedAt: new Date(s.removed_at).toISOString(),
        },
        lang,
      ),
    );
  }

  // 2. Member-row notices for books whose `agora_books` row still exists.
  const r = await db.query<{
    book_id: string;
    manuscript_id: string | null;
    book_title: string | null;
    removed_at: string;
    removal_reason: AgoraRemovalReason | null;
    actor_email: string | null;
  }>(
    `select am.book_id,
            ab.manuscript_id,
            coalesce(am.removed_book_title, m.title) as book_title,
            am.removed_at,
            am.removal_reason,
            coalesce(am.removed_by_label, u.email) as actor_email
     from agora_members am
     left join agora_books ab on ab.id = am.book_id
     left join manuscripts m on m.id = ab.manuscript_id
     left join users u on u.id = am.removed_by
     where am.user_id = $1
       and am.removed_at is not null
       and am.removal_acknowledged_at is null
     order by am.removed_at desc`,
    [userId],
  );
  for (const row of r.rows) {
    if (!byBook.has(row.book_id)) {
      byBook.set(
        row.book_id,
        buildRemovalNotice(
          {
            agoraBookId: row.book_id,
            manuscriptId: row.manuscript_id,
            bookTitle: row.book_title || agoraT('agora.untitledBook', undefined, lang),
            ownerName: displayNameFromEmail(row.actor_email) || agoraT('agora.defaultOwner', undefined, lang),
            reason: row.removal_reason ?? 'removed',
            removedAt: new Date(row.removed_at).toISOString(),
          },
          lang,
        ),
      );
    }
  }

  return [...byBook.values()].sort(
    (a, b) => new Date(b.removedAt).getTime() - new Date(a.removedAt).getTime(),
  );
}

export function displayNameFromEmail(email: string | null | undefined): string {
  if (!email) return '';
  const at = email.indexOf('@');
  if (at <= 0) return email;
  const local = email.slice(0, at).replace(/[._-]+/g, ' ').trim();
  if (!local) return email;
  return local.replace(/\b\w/g, (c) => c.toUpperCase());
}

export function formatRemovalHeadline(n: AgoraRemovalNotice, lang = 'en'): string {
  const dateStr = new Date(n.removedAt).toLocaleDateString(lang === 'en' ? 'en-US' : lang, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
  const params = { owner: n.ownerName, book: n.bookTitle, date: dateStr };
  switch (n.reason) {
    case 'circle_closed':
      return agoraT('agora.closedHeadline', params, lang);
    case 'book_deleted':
      return agoraT('agora.bookDeletedHeadline', params, lang);
    case 'owner_deleted':
      return agoraT('agora.ownerDeletedHeadline', params, lang);
    case 'left':
      return agoraT('agora.leaveConfirm', { book: n.bookTitle }, lang);
    case 'removed':
    default:
      return agoraT('agora.removedHeadline', params, lang);
  }
}
