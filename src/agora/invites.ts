/**
 * Agora Part 1 — Invitation tokens, creation, lookup, acceptance, and revocation.
 *
 * Security & business rules (2026-11-25-agora-design.md + Round 2):
 *  - Token: 32 URL-safe characters (`randomBytes(24).toString('base64url')`).
 *  - Returned to the creator ONCE; only its SHA-256 hex digest is stored in Postgres.
 *  - Default expiry: 14 days (`config.inviteExpiryDays`).
 *  - Single-use, email-bound (accepting account's email MUST match the invite's `email` column),
 *    and revocable by the book owner.
 *  - Member cap: 25 active members per book (`config.maxMembers`).
 *  - Paid-member rule (V's answer 1):
 *    - Owner must be paid (`subscribed` or `grace`, or `open` with billing off) to send an invite.
 *    - Invitee must be paid to accept. Trial or paused accounts receive 402
 *      `"Agora is part of the paid plan"` and the invite stays unconsumed so
 *      they can subscribe and return within the 14-day window.
 */

import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Db } from '../db.js';
import type { Mailer, MailResult } from '../mailer.js';
import {
  countActiveMembers,
  displayNameFromEmail,
  evaluateAgoraPlan,
  isAccountAllowedForAgora,
  type AccessResolver,
} from './access.js';
import { buildAgoraInviteEmail } from './email.js';
import { agoraT } from './strings.js';
import {
  INVITABLE_ROLES,
  type AgoraConfig,
  type AgoraRole,
  type InvitableAgoraRole,
} from './types.js';

export class AgoraInviteError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'AgoraInviteError';
    this.status = status;
    this.code = code;
  }
}

/** Generate a 32-character URL-safe invitation token (192 bits of entropy). */
export function generateInviteToken(): string {
  return randomBytes(24).toString('base64url');
}

/** Hash an invite token with SHA-256 (lowercase hex) for database storage. */
export function hashInviteToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

export function isInvitableRole(role: string): role is InvitableAgoraRole {
  return (INVITABLE_ROLES as readonly string[]).includes(role);
}

export interface CreatedInvite {
  id: string;
  bookId: string;
  email: string;
  role: InvitableAgoraRole;
  /** Returned ONCE at creation time; never stored in plaintext. */
  token: string;
  inviteUrl: string;
  createdAt: string;
  expiresAt: string;
  mail: MailResult;
}

export async function createAgoraInvite(opts: {
  db: Db;
  config: AgoraConfig;
  mailer: Mailer;
  resolveAccess: AccessResolver;
  bookId: string;
  ownerUserId: string;
  ownerEmail: string;
  inviteeEmail: string;
  role: string;
  now?: Date;
  lang?: string;
}): Promise<CreatedInvite> {
  const { db, config, mailer, resolveAccess, bookId, ownerUserId, ownerEmail, role } = opts;
  const now = opts.now ?? new Date();
  const lang = opts.lang ?? 'en';

  if (!isAccountAllowedForAgora(config, ownerUserId)) {
    throw new AgoraInviteError(403, 'not_allowed', agoraT('agora.error.notAllowed', undefined, lang));
  }
  if (!isInvitableRole(role)) {
    throw new AgoraInviteError(400, 'invalid_role', agoraT('agora.error.invalidRole', undefined, lang));
  }

  const email = opts.inviteeEmail.trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new AgoraInviteError(400, 'invalid_email', agoraT('agora.error.invalidEmail', undefined, lang));
  }
  if (email === ownerEmail.trim().toLowerCase()) {
    throw new AgoraInviteError(400, 'self_invite', agoraT('agora.error.selfInvite', undefined, lang));
  }

  // Verify owner & book
  const bookRes = await db.query<{ id: string; manuscript_id: string; owner_id: string; title: string | null }>(
    `select ab.id, ab.manuscript_id, ab.owner_id, m.title as title
     from agora_books ab
     join manuscripts m on m.id = ab.manuscript_id
     where ab.id = $1`,
    [bookId],
  );
  const book = bookRes.rows[0];
  if (!book) {
    throw new AgoraInviteError(404, 'not_found', agoraT('agora.error.circleNotFound', undefined, lang));
  }
  if (book.owner_id !== ownerUserId) {
    throw new AgoraInviteError(403, 'owner_only', agoraT('agora.error.ownerOnlyInvite', undefined, lang));
  }

  // Paid check: lapsed or trial owners cannot invite.
  const plan = evaluateAgoraPlan(await resolveAccess(ownerUserId), lang);
  if (!plan.paid) {
    throw new AgoraInviteError(
      402,
      'not_paid',
      plan.accessState === 'trial'
        ? agoraT('agora.paidGate', undefined, lang)
        : agoraT('agora.lapsedReadOnly', undefined, lang),
    );
  }

  // Member cap check (default 25 active members).
  const activeCount = await countActiveMembers(db, bookId);
  if (activeCount >= config.maxMembers) {
    throw new AgoraInviteError(
      409,
      'member_cap',
      agoraT('agora.error.memberCap', { max: config.maxMembers }, lang),
    );
  }

  // Check if invitee is already an active member.
  const existingMember = await db.query<{ user_id: string }>(
    `select am.user_id
     from agora_members am
     join users u on u.id = am.user_id
     where am.book_id = $1 and lower(u.email) = $2 and am.removed_at is null`,
    [bookId, email],
  );
  if (existingMember.rows[0]) {
    throw new AgoraInviteError(409, 'already_member', agoraT('agora.error.alreadyMember', undefined, lang));
  }

  const token = generateInviteToken();
  const tokenHash = hashInviteToken(token);
  const id = randomUUID();
  const createdAtIso = now.toISOString();
  const expiresAt = new Date(now.getTime() + config.inviteExpiryDays * 24 * 60 * 60 * 1000);
  const expiresAtIso = expiresAt.toISOString();

  await db.query(
    `insert into agora_invites (id, book_id, email, role, token_hash, invited_by, created_at, expires_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [id, bookId, email, role, tokenHash, ownerUserId, createdAtIso, expiresAtIso],
  );

  const base = config.appBaseUrl.replace(/\/+$/, '');
  const inviteUrl = `${base}/agora/invite/${token}`;
  const ownerName = displayNameFromEmail(ownerEmail) || ownerEmail;
  const bookTitle = book.title || agoraT('agora.untitledBook', undefined, lang);

  // email-kind: agora-invite
  const mail = await mailer.send(
    buildAgoraInviteEmail({
      to: email,
      ownerName,
      bookTitle,
      role,
      inviteUrl,
      expiryDays: config.inviteExpiryDays,
      expiresAt: expiresAtIso,
      lang,
    }),
  );

  return {
    id,
    bookId,
    email,
    role,
    token,
    inviteUrl,
    createdAt: createdAtIso,
    expiresAt: expiresAtIso,
    mail,
  };
}

export type InviteLookupResult =
  | {
      status: 'valid';
      inviteId: string;
      bookId: string;
      manuscriptId: string;
      bookTitle: string;
      ownerName: string;
      ownerEmail: string;
      email: string;
      role: AgoraRole;
      expiresAt: string;
    }
  | { status: 'not_found' | 'expired' | 'revoked' | 'accepted' };

export async function lookupAgoraInviteByToken(
  db: Db,
  token: string,
  now: Date = new Date(),
  lang = 'en',
): Promise<InviteLookupResult> {
  if (!token || typeof token !== 'string' || token.length < 16 || token.length > 128) {
    return { status: 'not_found' };
  }
  const tokenHash = hashInviteToken(token);
  const r = await db.query<{
    id: string;
    book_id: string;
    manuscript_id: string;
    book_title: string | null;
    owner_email: string;
    email: string;
    role: AgoraRole;
    expires_at: string;
    accepted_at: string | null;
    revoked_at: string | null;
  }>(
    `select ai.id, ai.book_id, ab.manuscript_id,
            m.title as book_title,
            coalesce(u.email, '') as owner_email,
            ai.email, ai.role, ai.expires_at, ai.accepted_at, ai.revoked_at
     from agora_invites ai
     join agora_books ab on ab.id = ai.book_id
     join manuscripts m on m.id = ab.manuscript_id
     left join users u on u.id = ab.owner_id
     where ai.token_hash = $1`,
    [tokenHash],
  );
  const row = r.rows[0];
  if (!row) return { status: 'not_found' };
  if (row.revoked_at) return { status: 'revoked' };
  if (row.accepted_at) return { status: 'accepted' };
  if (new Date(row.expires_at).getTime() <= now.getTime()) return { status: 'expired' };

  return {
    status: 'valid',
    inviteId: row.id,
    bookId: row.book_id,
    manuscriptId: row.manuscript_id,
    bookTitle: row.book_title || agoraT('agora.untitledBook', undefined, lang),
    ownerName: displayNameFromEmail(row.owner_email) || agoraT('agora.defaultOwner', undefined, lang),
    ownerEmail: row.owner_email,
    email: row.email,
    role: row.role,
    expiresAt: new Date(row.expires_at).toISOString(),
  };
}

export interface AcceptedInviteResult {
  bookId: string;
  manuscriptId: string;
  role: AgoraRole;
  alreadyMember: boolean;
}

/**
 * Accept an Agora invitation by plaintext token.
 * Single-use, email-bound (refuses mismatched signed-in email with 403 `email_mismatch`
 * without consuming the invite), checks allowlist + paid plan (402 without consuming!)
 * + 25-member cap.
 */
export async function acceptAgoraInvite(opts: {
  db: Db;
  config: AgoraConfig;
  resolveAccess: AccessResolver;
  token: string;
  userId: string;
  now?: Date;
  lang?: string;
}): Promise<AcceptedInviteResult> {
  const { db, config, resolveAccess, token, userId } = opts;
  const now = opts.now ?? new Date();
  const lang = opts.lang ?? 'en';

  if (!isAccountAllowedForAgora(config, userId)) {
    throw new AgoraInviteError(403, 'not_allowed', agoraT('agora.error.notAllowed', undefined, lang));
  }

  const found = await lookupAgoraInviteByToken(db, token, now, lang);
  if (found.status === 'not_found') {
    throw new AgoraInviteError(404, 'not_found', agoraT('agora.landing.notFoundHeading', undefined, lang));
  }
  if (found.status === 'revoked') {
    throw new AgoraInviteError(410, 'revoked', agoraT('agora.landing.revokedHeading', undefined, lang));
  }
  if (found.status === 'accepted') {
    throw new AgoraInviteError(410, 'accepted', agoraT('agora.landing.acceptedHeading', undefined, lang));
  }
  if (found.status === 'expired') {
    throw new AgoraInviteError(410, 'expired', agoraT('agora.landing.expiredHeading', undefined, lang));
  }

  if (found.status !== 'valid') {
    throw new AgoraInviteError(410, 'expired', agoraT('agora.landing.expiredHeading', undefined, lang));
  }
  const validInvite = found;

  // Security check (Round 2, item 3): invitations are bound to the invited email address.
  // Check BEFORE consuming the invite so a forwarded link can never let a different account in.
  const userRow = await db.query<{ email: string }>('select email from users where id = $1', [userId]);
  const userEmail = userRow.rows[0]?.email?.trim().toLowerCase() ?? '';
  if (!userEmail || userEmail !== validInvite.email.trim().toLowerCase()) {
    throw new AgoraInviteError(403, 'email_mismatch', agoraT('agora.inviteWrongEmail', undefined, lang));
  }

  // Paid-member check (V's answer 1): check BEFORE consuming the invite so an unpaid
  // visitor's invite stays alive for its 14-day window while they subscribe.
  const plan = evaluateAgoraPlan(await resolveAccess(userId), lang);
  if (!plan.paid) {
    throw new AgoraInviteError(402, 'not_paid', agoraT('agora.paidGate', undefined, lang));
  }

  return db.tx(async (tx) => {
    // Re-check active membership inside the transaction.
    const mem = await tx.query<{ role: AgoraRole; removed_at: string | null }>(
      'select role, removed_at from agora_members where book_id = $1 and user_id = $2',
      [validInvite.bookId, userId],
    );
    if (mem.rows[0] && !mem.rows[0].removed_at) {
      return {
        bookId: validInvite.bookId,
        manuscriptId: validInvite.manuscriptId,
        role: mem.rows[0].role,
        alreadyMember: true,
      };
    }

    // Re-check 25-member cap inside the transaction.
    const activeCount = await countActiveMembers(tx, validInvite.bookId);
    if (activeCount >= config.maxMembers) {
      throw new AgoraInviteError(
        409,
        'member_cap',
        agoraT('agora.error.memberCap', { max: config.maxMembers }, lang),
      );
    }

    // Consume single-use token atomically (guards against double-click / race).
    const consumed = await tx.query<{ id: string; invited_by: string | null }>(
      `update agora_invites
       set accepted_at = $2
       where id = $1
         and accepted_at is null
         and revoked_at is null
         and expires_at > $2
       returning id, invited_by`,
      [validInvite.inviteId, now.toISOString()],
    );
    if (!consumed.rows[0]) {
      throw new AgoraInviteError(410, 'accepted', agoraT('agora.landing.acceptedHeading', undefined, lang));
    }

    await tx.query(
      `insert into agora_members (book_id, user_id, role, invited_by, added_at, removed_at, removed_by, removal_reason, removed_book_title, removed_by_label, removal_acknowledged_at)
       values ($1, $2, $3, $4, $5, null, null, null, null, null, null)
       on conflict (book_id, user_id)
       do update set
         role = excluded.role,
         invited_by = excluded.invited_by,
         added_at = excluded.added_at,
         removed_at = null,
         removed_by = null,
         removal_reason = null,
         removed_book_title = null,
         removed_by_label = null,
         removal_acknowledged_at = null`,
      [validInvite.bookId, userId, validInvite.role, consumed.rows[0].invited_by, now.toISOString()],
    );

    return {
      bookId: validInvite.bookId,
      manuscriptId: validInvite.manuscriptId,
      role: validInvite.role,
      alreadyMember: false,
    };
  });
}

/** Revoke a pending invite (owner only). */
export async function revokeAgoraInvite(
  db: Db,
  bookId: string,
  inviteId: string,
  ownerUserId: string,
  lang = 'en',
): Promise<boolean> {
  const book = await db.query<{ owner_id: string }>('select owner_id from agora_books where id = $1', [bookId]);
  if (!book.rows[0]) {
    throw new AgoraInviteError(404, 'not_found', agoraT('agora.error.circleNotFound', undefined, lang));
  }
  if (book.rows[0].owner_id !== ownerUserId) {
    throw new AgoraInviteError(403, 'owner_only', agoraT('agora.error.ownerOnlyRevoke', undefined, lang));
  }
  const r = await db.query<{ id: string }>(
    `update agora_invites
     set revoked_at = coalesce(revoked_at, now())
     where id = $1 and book_id = $2 and accepted_at is null
     returning id`,
    [inviteId, bookId],
  );
  return r.rows.length > 0;
}

/** List pending (unaccepted, unrevoked, unexpired) invitations for a book (owner view). */
export async function listPendingInvites(
  db: Db,
  bookId: string,
  now: Date = new Date(),
): Promise<Array<{ id: string; email: string; role: AgoraRole; createdAt: string; expiresAt: string }>> {
  const r = await db.query<{
    id: string;
    email: string;
    role: AgoraRole;
    created_at: string;
    expires_at: string;
  }>(
    `select id, email, role, created_at, expires_at
     from agora_invites
     where book_id = $1
       and accepted_at is null
       and revoked_at is null
       and expires_at > $2
     order by created_at desc`,
    [bookId, now.toISOString()],
  );
  return r.rows.map((row) => ({
    id: row.id,
    email: row.email,
    role: row.role,
    createdAt: new Date(row.created_at).toISOString(),
    expiresAt: new Date(row.expires_at).toISOString(),
  }));
}
