/**
 * Agora Part 1 — Membership, paid-member enforcement, allowlist,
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
import {
  ROLE_RIGHTS,
  type AgoraConfig,
  type AgoraPlanStatus,
  type AgoraRight,
  type AgoraRole,
  type RemovalNotice,
  type RemovalReason,
} from './types.js';

export type AccessResolver = (userId: string) => Promise<AccountAccess>;

/** True when an account meets V's paid-member rule for Agora.
 *  When billing is off (`billingOn === false`, state `'open'`), paid checks pass
 *  so self-hosted or dev deployments without Stripe keys remain testable.
 *  When billing is on, ONLY `'subscribed'` and `'grace'` qualify — `'trial'` and
 *  `'paused'` do NOT. */
export function evaluateAgoraPlan(access: Pick<AccountAccess, 'billingOn' | 'state'>): AgoraPlanStatus {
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
      reason: 'Agora is part of the paid plan',
    };
  }
  return {
    paid: false,
    accessState: access.state,
    reason: 'Your Beuk subscription has paused. Reading and exporting stay open; renew to write in this circle.',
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
  /** Non-null when writing is blocked due to role or lapsed plan. */
  readOnlyReason: string | null;
  plan: AgoraPlanStatus;
}

export type MembershipResolution =
  | { ok: true; membership: MembershipCheck }
  | {
      ok: false;
      code: 'not_found' | 'not_member' | 'removed' | 'not_paid' | 'not_allowed';
      status: number;
      reason: string;
      removal?: RemovalNotice;
    };

/** Resolve a user's active membership and effective readOnly flag for an Agora book. */
export async function resolveAgoraMembership(
  db: Db,
  config: AgoraConfig,
  resolveAccess: AccessResolver,
  bookId: string,
  userId: string,
): Promise<MembershipResolution> {
  if (!config.enabled) {
    return { ok: false, code: 'not_found', status: 404, reason: 'Agora is not enabled' };
  }

  const bookRes = await db.query<{ id: string; manuscript_id: string; owner_id: string; title: string }>(
    `select ab.id, ab.manuscript_id, ab.owner_id, coalesce(m.title, 'Untitled Book') as title
     from agora_books ab
     left join manuscripts m on m.id = ab.manuscript_id
     where ab.id = $1`,
    [bookId],
  );
  const book = bookRes.rows[0];
  if (!book) {
    const notice = await getPendingRemovalNotice(db, userId, bookId);
    if (notice) {
      return {
        ok: false,
        code: 'removed',
        status: 403,
        reason: formatRemovalHeadline(notice),
        removal: notice,
      };
    }
    return { ok: false, code: 'not_found', status: 404, reason: 'Circle not found' };
  }

  const memRes = await db.query<{
    role: AgoraRole;
    removed_at: string | null;
    removal_reason: RemovalReason | null;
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
    return { ok: false, code: 'not_member', status: 403, reason: 'Not in this circle' };
  }
  if (mem.removed_at) {
    const notice: RemovalNotice = {
      bookId: book.id,
      manuscriptId: book.manuscript_id,
      bookTitle: book.title,
      reason: mem.removal_reason ?? 'removed',
      actorName: displayNameFromEmail(mem.actor_email) || 'The owner',
      at: new Date(mem.removed_at).toISOString(),
    };
    return {
      ok: false,
      code: 'removed',
      status: 403,
      reason: formatRemovalHeadline(notice),
      removal: notice,
    };
  }

  const access = await resolveAccess(userId);
  const plan = evaluateAgoraPlan(access);

  // Free trial accounts are refused outright (V's answer 1: trial is not paid).
  if (!plan.paid && plan.accessState === 'trial') {
    return {
      ok: false,
      code: 'not_paid',
      status: 402,
      reason: 'Agora is part of the paid plan',
    };
  }

  // Paused/lapsed members keep reading & exporting (P4) and keep their seat,
  // but go read-only immediately until they renew.
  const canRoleWrite = roleHasRight(mem.role, 'write');
  const readOnly = !canRoleWrite || !plan.paid;
  const readOnlyReason = !plan.paid
    ? plan.reason
    : !canRoleWrite
      ? 'You are a viewer in this circle.'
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

/** Look up an unacknowledged removal / departure / deletion notice for a user's device. */
export async function getPendingRemovalNotice(
  db: Db,
  userId: string,
  bookId: string,
): Promise<RemovalNotice | null> {
  const r = await db.query<{
    book_id: string;
    manuscript_id: string | null;
    book_title: string | null;
    removed_at: string;
    removal_reason: RemovalReason | null;
    actor_email: string | null;
  }>(
    `select am.book_id,
            ab.manuscript_id,
            coalesce(am.removed_book_title, m.title, 'Untitled Book') as book_title,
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
  return {
    bookId: row.book_id,
    manuscriptId: row.manuscript_id,
    bookTitle: row.book_title || 'Untitled Book',
    reason: row.removal_reason ?? 'removed',
    actorName: displayNameFromEmail(row.actor_email) || 'The owner',
    at: new Date(row.removed_at).toISOString(),
  };
}

/** List all unacknowledged removal notices for a user (returned on shelf refresh). */
export async function listPendingRemovalNotices(db: Db, userId: string): Promise<RemovalNotice[]> {
  const r = await db.query<{
    book_id: string;
    manuscript_id: string | null;
    book_title: string | null;
    removed_at: string;
    removal_reason: RemovalReason | null;
    actor_email: string | null;
  }>(
    `select am.book_id,
            ab.manuscript_id,
            coalesce(am.removed_book_title, m.title, 'Untitled Book') as book_title,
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
  return r.rows.map((row) => ({
    bookId: row.book_id,
    manuscriptId: row.manuscript_id,
    bookTitle: row.book_title || 'Untitled Book',
    reason: row.removal_reason ?? 'removed',
    actorName: displayNameFromEmail(row.actor_email) || 'The owner',
    at: new Date(row.removed_at).toISOString(),
  }));
}

export function displayNameFromEmail(email: string | null | undefined): string {
  if (!email) return '';
  const at = email.indexOf('@');
  if (at <= 0) return email;
  const local = email.slice(0, at).replace(/[._-]+/g, ' ').trim();
  if (!local) return email;
  return local.replace(/\b\w/g, (c) => c.toUpperCase());
}

export function formatRemovalHeadline(n: RemovalNotice): string {
  const dateStr = new Date(n.at).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
  if (n.reason === 'left') {
    return `You left ${n.bookTitle} on ${dateStr}. It will be removed from this device.`;
  }
  if (n.reason === 'book_deleted') {
    return `${n.actorName} deleted ${n.bookTitle} on ${dateStr}. It will be removed from this device.`;
  }
  if (n.reason === 'owner_deleted') {
    return `${n.actorName} deleted their account and with it ${n.bookTitle} on ${dateStr}. It will be removed from this device.`;
  }
  return `${n.actorName} removed you from ${n.bookTitle} on ${dateStr}. It will be removed from this device.`;
}
