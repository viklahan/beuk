/**
 * Agora Part 1 — HTTP API routes (`/api/agora/*`), Invite Landing Page
 * (`/agora/invite/:token`), and Account Deletion helpers.
 *
 * Every route is gated on `config.enabled`: when `AGORA_ENABLED` is off
 * (default), the router calls `next()` (404) so nothing answers and Beuk
 * behaves identically to before Agora existed.
 *
 * All dependencies (db, mailer, config, session resolver, access resolver, hub)
 * are passed explicitly so the router can be mounted cleanly via `WIRING.md`
 * and tested standalone in-process.
 */

import { Router, type Request, type Response, type NextFunction, type RequestHandler } from 'express';
import { uuidParam } from '../ids.js';
import type { Db } from '../db.js';
import type { Mailer } from '../mailer.js';
import {
  displayNameFromEmail,
  evaluateAgoraPlan,
  isAccountAllowedForAgora,
  listPendingRemovalNotices,
  resolveAgoraMembership,
  revokeMemberBookShares,
  roleHasRight,
  type AccessResolver,
} from './access.js';
import {
  buildAgoraRemovalEmail,
  buildOwnerDeletedAccountEmail,
  OWNER_ACCOUNT_DELETE_CONFIRM_LINE,
} from './email.js';
import type { AgoraHub, SessionIdentity } from './hocuspocus.js';
import {
  acceptAgoraInvite,
  AgoraInviteError,
  createAgoraInvite,
  isInvitableRole,
  listPendingInvites,
  lookupAgoraInviteByToken,
  revokeAgoraInvite,
} from './invites.js';
import { renderAgoraInviteLanding } from './landing.js';
import {
  AgoraPictureError,
  getAgoraPictureByHash,
  uploadAgoraPictureToOwnerStore,
} from './pictures.js';
import {
  createAgoraSnapshot,
  getAgoraSnapshot,
  listAgoraSnapshots,
  restoreAgoraSnapshotInPlace,
  type SnapshotKind,
} from './snapshots.js';
import {
  AgoraConversionError,
  convertManuscriptToAgora,
} from './storage.js';
import type { AgoraConfig, AgoraRole } from './types.js';

export type RequestSessionResolver = (req: Request) => Promise<SessionIdentity | null>;

export interface AgoraRouterDeps {
  db: Db;
  config: AgoraConfig;
  mailer: Mailer;
  hub: AgoraHub;
  resolveSession: RequestSessionResolver;
  resolveAccess: AccessResolver;
  now?: () => Date;
}

function parseIfMatchRevision(req: Request): number | null {
  const header = req.header('if-match') ?? req.header('If-Match');
  if (header) {
    const cleaned = header.replace(/^W\//i, '').replace(/^"+|"+$/g, '').trim();
    const n = Number.parseInt(cleaned, 10);
    if (Number.isInteger(n) && n >= 1) return n;
  }
  const bodyRev = (req.body as { revision?: unknown } | undefined)?.revision;
  if (typeof bodyRev === 'number' && Number.isInteger(bodyRev) && bodyRev >= 1) return bodyRev;
  return null;
}

/**
 * Summary shown on the two-step "Delete my account" confirmation screen
 * whenever the deleting user owns one or more Agora circles (V's answer 2).
 */
export async function getOwnerDeletionWarning(
  db: Db,
  ownerUserId: string,
): Promise<{
  hasAgoraBooks: boolean;
  confirmLine: string;
  books: Array<{
    bookId: string;
    manuscriptId: string;
    title: string;
    members: Array<{ userId: string; name: string; email: string; role: AgoraRole }>;
  }>;
}> {
  const rows = await db.query<{
    book_id: string;
    manuscript_id: string;
    title: string;
    member_id: string | null;
    member_email: string | null;
    member_role: AgoraRole | null;
  }>(
    `select ab.id as book_id,
            ab.manuscript_id,
            coalesce(m.title, 'Untitled Book') as title,
            am.user_id as member_id,
            u.email as member_email,
            am.role as member_role
     from agora_books ab
     join manuscripts m on m.id = ab.manuscript_id
     left join agora_members am
       on am.book_id = ab.id and am.user_id <> ab.owner_id and am.removed_at is null
     left join users u on u.id = am.user_id
     where ab.owner_id = $1
     order by m.title, u.email`,
    [ownerUserId],
  );

  const byBook = new Map<
    string,
    {
      bookId: string;
      manuscriptId: string;
      title: string;
      members: Array<{ userId: string; name: string; email: string; role: AgoraRole }>;
    }
  >();

  for (const r of rows.rows) {
    let entry = byBook.get(r.book_id);
    if (!entry) {
      entry = {
        bookId: r.book_id,
        manuscriptId: r.manuscript_id,
        title: r.title,
        members: [],
      };
      byBook.set(r.book_id, entry);
    }
    if (r.member_id && r.member_email && r.member_role) {
      entry.members.push({
        userId: r.member_id,
        name: displayNameFromEmail(r.member_email) || r.member_email,
        email: r.member_email,
        role: r.member_role,
      });
    }
  }

  const books = [...byBook.values()];
  return {
    hasAgoraBooks: books.length > 0,
    confirmLine: OWNER_ACCOUNT_DELETE_CONFIRM_LINE,
    books,
  };
}

/**
 * Notify all circle members and close their sockets right before an owner's
 * account is deleted (V's answer 2).
 */
export async function notifyCircleMembersOfOwnerDeletion(opts: {
  db: Db;
  mailer: Mailer;
  hub: AgoraHub;
  ownerUserId: string;
  ownerEmail: string;
}): Promise<{ notified: number; disconnected: number }> {
  const { db, mailer, hub, ownerUserId, ownerEmail } = opts;
  const warning = await getOwnerDeletionWarning(db, ownerUserId);
  const ownerName = displayNameFromEmail(ownerEmail) || ownerEmail;

  let notified = 0;
  let disconnected = 0;

  for (const book of warning.books) {
    for (const member of book.members) {
      disconnected += hub.disconnectUser(member.userId, book.bookId, `${ownerName} deleted their account`);
      // email-kind: agora-owner-deleted
      await mailer.send(
        buildOwnerDeletedAccountEmail({
          to: member.email,
          ownerName,
          bookTitle: book.title,
        }),
      );
      notified++;
    }
  }

  return { notified, disconnected };
}

/** Clean up a departing member's active sockets and beta shares when deleting their account. */
export async function cleanupMemberOnAccountDeletion(opts: {
  db: Db;
  hub: AgoraHub;
  userId: string;
}): Promise<{ disconnected: number; sharesRevoked: number }> {
  const { db, hub, userId } = opts;
  const disconnected = hub.disconnectUser(userId, undefined, 'Account deleted');
  const memberships = await db.query<{ manuscript_id: string }>(
    `select ab.manuscript_id
     from agora_members am
     join agora_books ab on ab.id = am.book_id
     where am.user_id = $1 and ab.owner_id <> $1`,
    [userId],
  );
  let sharesRevoked = 0;
  for (const row of memberships.rows) {
    sharesRevoked += await revokeMemberBookShares(db, row.manuscript_id, userId);
  }
  return { disconnected, sharesRevoked };
}

/**
 * A Router whose async handlers hand a rejection to Express (`next(err)`, the app's 500) instead of leaving it
 * unhandled. Express 4 does not catch a rejected promise: the request then never gets an answer and Node reports
 * an unhandled rejection (port of 2026-12-12: a signed-in GET /api/agora/books/<not-a-uuid> hung until the
 * client gave up, on Postgres's "invalid input syntax for type uuid").
 */
function catchingRouter(): Router {
  const router = Router();
  for (const m of ['get', 'post', 'put', 'patch', 'delete'] as const) {
    const original = router[m].bind(router) as (path: string, ...handlers: RequestHandler[]) => Router;
    (router as unknown as Record<string, unknown>)[m] = (path: string, ...handlers: RequestHandler[]) =>
      original(
        path,
        ...handlers.map((h): RequestHandler => (req, res, next) => {
          try {
            const out = h(req, res, next) as unknown;
            if (out && typeof (out as Promise<unknown>).then === 'function') (out as Promise<unknown>).catch(next);
          } catch (err) {
            next(err);
          }
        }),
      );
  }
  return router;
}

/** Express router mounted at `/api/agora`. */
export function createAgoraApiRouter(deps: AgoraRouterDeps): Router {
  const router = catchingRouter();
  // Every id in these paths is a uuid column; anything else names no row (as src/ids.ts does for main's routes).
  for (const name of ['bookId', 'manuscriptId', 'inviteId', 'memberUserId', 'snapId']) {
    router.param(name, uuidParam('not found'));
  }
  const { db, config, mailer, hub, resolveSession, resolveAccess } = deps;
  const getNow = deps.now ?? (() => new Date());

  // Feature-flag gate: when AGORA_ENABLED is off, nothing answers (404).
  router.use((_req: Request, _res: Response, next: NextFunction) => {
    if (!config.enabled) return next('router');
    return next();
  });

  // Helper to require a signed-in session.
  const requireUser = async (req: Request, res: Response): Promise<SessionIdentity | null> => {
    const user = await resolveSession(req);
    if (!user) {
      res.status(401).json({ error: 'Sign in required' });
      return null;
    }
    return user;
  };

  /** GET /api/agora/status — Studio checks flag, allowlist, paid state, and pending removal notices. */
  router.get('/status', async (req: Request, res: Response) => {
    const user = await requireUser(req, res);
    if (!user) return;
    const allowed = isAccountAllowedForAgora(config, user.id);
    const plan = evaluateAgoraPlan(await resolveAccess(user.id));
    const removalNotices = await listPendingRemovalNotices(db, user.id);
    res.json({
      enabled: config.enabled,
      allowed,
      paid: plan.paid,
      accessState: plan.accessState,
      reason: plan.reason,
      maxMembers: config.maxMembers,
      removalNotices,
    });
  });

  /** GET /api/agora/books — List all Agora circles the user belongs to (for shelf badges & sync). */
  router.get('/books', async (req: Request, res: Response) => {
    const user = await requireUser(req, res);
    if (!user) return;
    const r = await db.query<{
      book_id: string;
      manuscript_id: string;
      owner_id: string;
      owner_email: string;
      title: string;
      role: AgoraRole;
      member_count: string | number;
      created_at: string;
    }>(
      `select ab.id as book_id,
              ab.manuscript_id,
              ab.owner_id,
              coalesce(ou.email, '') as owner_email,
              coalesce(m.title, 'Untitled Book') as title,
              am.role,
              (select count(*) from agora_members m2 where m2.book_id = ab.id and m2.removed_at is null) as member_count,
              ab.created_at
       from agora_members am
       join agora_books ab on ab.id = am.book_id
       join manuscripts m on m.id = ab.manuscript_id
       left join users ou on ou.id = ab.owner_id
       where am.user_id = $1 and am.removed_at is null
       order by ab.created_at desc`,
      [user.id],
    );
    const plan = evaluateAgoraPlan(await resolveAccess(user.id));
    res.json({
      books: r.rows.map((row) => ({
        agoraBookId: row.book_id,
        manuscriptId: row.manuscript_id,
        ownerId: row.owner_id,
        ownerName: displayNameFromEmail(row.owner_email) || row.owner_email,
        title: row.title,
        role: row.role,
        memberCount: Number(row.member_count),
        readOnly: !roleHasRight(row.role, 'write') || !plan.paid,
        createdAt: new Date(row.created_at).toISOString(),
      })),
    });
  });

  /** POST /api/agora/books/:manuscriptId/start — Convert owned shelf book into an Agora circle once. */
  router.post('/books/:manuscriptId/start', async (req: Request, res: Response) => {
    const user = await requireUser(req, res);
    if (!user) return;

    if (!isAccountAllowedForAgora(config, user.id)) {
      res.status(403).json({ error: 'Agora is not enabled for this account.' });
      return;
    }

    const plan = evaluateAgoraPlan(await resolveAccess(user.id));
    if (!plan.paid) {
      res.status(402).json({
        code: 'not_paid',
        error: 'Agora is part of the paid plan',
      });
      return;
    }

    const expectedRevision = parseIfMatchRevision(req);
    if (expectedRevision === null) {
      res.status(428).json({
        code: 'if_match_required',
        error: 'Save your book first and send its current revision in If-Match before starting a circle.',
      });
      return;
    }

    try {
      const result = await convertManuscriptToAgora(
        db,
        req.params.manuscriptId!,
        user.id,
        expectedRevision,
      );
      res.status(201).json(result);
    } catch (err) {
      if (err instanceof AgoraConversionError) {
        res.status(err.status).json({
          code: err.code,
          error: err.message,
          ...(err.currentRevision !== undefined ? { currentRevision: err.currentRevision } : {}),
        });
        return;
      }
      console.error('[agora] start circle failed', err);
      res.status(500).json({ error: 'Could not start the circle.' });
    }
  });

  /** GET /api/agora/books/:bookId — Circle details, active members, role, readOnly state, and (owner-only) pending invites. */
  router.get('/books/:bookId', async (req: Request, res: Response) => {
    const user = await requireUser(req, res);
    if (!user) return;

    const resolved = await resolveAgoraMembership(
      db,
      config,
      resolveAccess,
      req.params.bookId!,
      user.id,
    );
    if (!resolved.ok) {
      res.status(resolved.status).json({
        code: resolved.code,
        error: resolved.reason,
        ...(resolved.removal ? { removal: resolved.removal } : {}),
      });
      return;
    }

    const { membership } = resolved;
    const membersRes = await db.query<{
      user_id: string;
      email: string;
      role: AgoraRole;
      added_at: string;
    }>(
      `select am.user_id, u.email, am.role, am.added_at
       from agora_members am
       join users u on u.id = am.user_id
       where am.book_id = $1 and am.removed_at is null
       order by case am.role when 'owner' then 0 when 'co_author' then 1 else 2 end, am.added_at`,
      [membership.agoraBookId],
    );

    const pendingInvites =
      membership.role === 'owner'
        ? await listPendingInvites(db, membership.agoraBookId, getNow())
        : [];

    const titleRes = await db.query<{ title: string }>(
      'select title from manuscripts where id = $1',
      [membership.manuscriptId],
    );

    res.json({
      agoraBookId: membership.agoraBookId,
      manuscriptId: membership.manuscriptId,
      ownerId: membership.ownerId,
      title: titleRes.rows[0]?.title ?? 'Untitled Book',
      role: membership.role,
      readOnly: membership.readOnly,
      readOnlyReason: membership.readOnlyReason,
      paid: membership.plan.paid,
      accessState: membership.plan.accessState,
      maxMembers: config.maxMembers,
      members: membersRes.rows.map((m) => ({
        userId: m.user_id,
        email: m.email,
        name: displayNameFromEmail(m.email) || m.email,
        role: m.role,
        addedAt: new Date(m.added_at).toISOString(),
      })),
      invites: pendingInvites,
    });
  });

  /** POST /api/agora/books/:bookId/invites — Owner sends an email invite (returns token once). */
  router.post('/books/:bookId/invites', async (req: Request, res: Response) => {
    const user = await requireUser(req, res);
    if (!user) return;
    const body = (req.body ?? {}) as { email?: string; role?: string };
    try {
      const created = await createAgoraInvite({
        db,
        config,
        mailer,
        resolveAccess,
        bookId: req.params.bookId!,
        ownerUserId: user.id,
        ownerEmail: user.email,
        inviteeEmail: String(body.email ?? ''),
        role: String(body.role ?? 'co_author'),
        now: getNow(),
      });
      res.status(201).json(created);
    } catch (err) {
      if (err instanceof AgoraInviteError) {
        res.status(err.status).json({ code: err.code, error: err.message });
        return;
      }
      console.error('[agora] invite create failed', err);
      res.status(500).json({ error: 'Could not send invitation.' });
    }
  });

  /** DELETE /api/agora/books/:bookId/invites/:inviteId — Owner revokes a pending invite. */
  router.delete('/books/:bookId/invites/:inviteId', async (req: Request, res: Response) => {
    const user = await requireUser(req, res);
    if (!user) return;
    try {
      const ok = await revokeAgoraInvite(db, req.params.bookId!, req.params.inviteId!, user.id);
      if (!ok) {
        res.status(404).json({ error: 'Invitation not found or already accepted.' });
        return;
      }
      res.json({ revoked: true });
    } catch (err) {
      if (err instanceof AgoraInviteError) {
        res.status(err.status).json({ code: err.code, error: err.message });
        return;
      }
      res.status(500).json({ error: 'Could not revoke invitation.' });
    }
  });

  /** POST /api/agora/invites/:token/accept — Signed-in paid member accepts a single-use invite. */
  router.post('/invites/:token/accept', async (req: Request, res: Response) => {
    const user = await requireUser(req, res);
    if (!user) return;
    try {
      const result = await acceptAgoraInvite({
        db,
        config,
        resolveAccess,
        token: req.params.token!,
        userId: user.id,
        now: getNow(),
      });
      res.json(result);
    } catch (err) {
      if (err instanceof AgoraInviteError) {
        res.status(err.status).json({ code: err.code, error: err.message });
        return;
      }
      console.error('[agora] invite accept failed', err);
      res.status(500).json({ error: 'Could not accept invitation.' });
    }
  });

  /** PATCH /api/agora/books/:bookId/members/:memberUserId — Owner changes a member's role. */
  router.patch('/books/:bookId/members/:memberUserId', async (req: Request, res: Response) => {
    const user = await requireUser(req, res);
    if (!user) return;
    const bookId = req.params.bookId!;
    const targetUserId = req.params.memberUserId!;
    const nextRole = String((req.body as { role?: string } | undefined)?.role ?? '');

    if (!isInvitableRole(nextRole)) {
      res.status(400).json({ error: 'Role must be co_author or viewer.' });
      return;
    }

    const bookRes = await db.query<{ owner_id: string }>(
      'select owner_id from agora_books where id = $1',
      [bookId],
    );
    const book = bookRes.rows[0];
    if (!book) {
      res.status(404).json({ error: 'Circle not found.' });
      return;
    }
    if (book.owner_id !== user.id) {
      res.status(403).json({ error: 'Only the book owner can change member roles.' });
      return;
    }
    if (targetUserId === book.owner_id) {
      res.status(400).json({ error: 'The book owner role cannot be changed.' });
      return;
    }

    const updated = await db.query<{ user_id: string; role: AgoraRole }>(
      `update agora_members
       set role = $3
       where book_id = $1 and user_id = $2 and removed_at is null
       returning user_id, role`,
      [bookId, targetUserId, nextRole],
    );
    if (!updated.rows[0]) {
      res.status(404).json({ error: 'Member not found in this circle.' });
      return;
    }

    // Re-evaluate live connection readOnly status immediately.
    const targetPlan = evaluateAgoraPlan(await resolveAccess(targetUserId));
    for (const c of hub.connections.values()) {
      if (c.closed || c.userId !== targetUserId) continue;
      for (const [docName, ctx] of c.documents) {
        if (ctx.bookId !== bookId) continue;
        ctx.role = nextRole;
        const canWrite = roleHasRight(nextRole, 'write') && targetPlan.paid;
        ctx.readOnly = !canWrite;
        ctx.readOnlyReason = !targetPlan.paid
          ? targetPlan.reason
          : nextRole === 'viewer'
            ? 'You are a viewer in this circle.'
            : null;
        c.sendStatus?.(docName, { readOnly: ctx.readOnly, reason: ctx.readOnlyReason });
      }
    }

    res.json({ userId: targetUserId, role: nextRole });
  });

  /**
   * DELETE /api/agora/books/:bookId/members/:memberUserId — Owner removes a member.
   * Immediately closes their open sockets, revokes their beta shares of this book,
   * records the removal notice for their devices, and emails them at once.
   */
  router.delete('/books/:bookId/members/:memberUserId', async (req: Request, res: Response) => {
    const user = await requireUser(req, res);
    if (!user) return;
    const bookId = req.params.bookId!;
    const targetUserId = req.params.memberUserId!;

    const bookRes = await db.query<{ id: string; manuscript_id: string; owner_id: string; title: string }>(
      `select ab.id, ab.manuscript_id, ab.owner_id, coalesce(m.title, 'Untitled Book') as title
       from agora_books ab
       join manuscripts m on m.id = ab.manuscript_id
       where ab.id = $1`,
      [bookId],
    );
    const book = bookRes.rows[0];
    if (!book) {
      res.status(404).json({ error: 'Circle not found.' });
      return;
    }
    if (book.owner_id !== user.id) {
      res.status(403).json({ error: 'Only the book owner can remove members.' });
      return;
    }
    if (targetUserId === book.owner_id) {
      res.status(400).json({ error: 'The book owner cannot be removed.' });
      return;
    }

    const memberInfo = await db.query<{ email: string }>(
      `select u.email
       from agora_members am
       join users u on u.id = am.user_id
       where am.book_id = $1 and am.user_id = $2 and am.removed_at is null`,
      [bookId, targetUserId],
    );
    const target = memberInfo.rows[0];
    if (!target) {
      res.status(404).json({ error: 'Member not found in this circle.' });
      return;
    }

    const nowIso = getNow().toISOString();
    const ownerName = displayNameFromEmail(user.email) || user.email;
    let revokedShares = 0;

    await db.tx(async (tx) => {
      await tx.query(
        `update agora_members
         set removed_at = $3,
             removed_by = $4,
             removal_reason = 'removed',
             removed_book_title = $5,
             removed_by_label = $6,
             removal_acknowledged_at = null
         where book_id = $1 and user_id = $2`,
        [bookId, targetUserId, nowIso, user.id, book.title, user.email],
      );
      revokedShares = await revokeMemberBookShares(tx, book.manuscript_id, targetUserId);
    });

    const disconnected = hub.disconnectUser(targetUserId, bookId, 'Removed from circle');
    // email-kind: agora-removed
    const mail = await mailer.send(
      buildAgoraRemovalEmail({
        to: target.email,
        ownerName,
        bookTitle: book.title,
      }),
    );

    res.json({
      removed: true,
      disconnected,
      revokedShares,
      mailDelivered: mail.delivered,
    });
  });

  /** POST /api/agora/books/:bookId/leave — Non-owner leaves the circle. */
  router.post('/books/:bookId/leave', async (req: Request, res: Response) => {
    const user = await requireUser(req, res);
    if (!user) return;
    const bookId = req.params.bookId!;

    const bookRes = await db.query<{ id: string; manuscript_id: string; owner_id: string; title: string }>(
      `select ab.id, ab.manuscript_id, ab.owner_id, coalesce(m.title, 'Untitled Book') as title
       from agora_books ab
       join manuscripts m on m.id = ab.manuscript_id
       where ab.id = $1`,
      [bookId],
    );
    const book = bookRes.rows[0];
    if (!book) {
      res.status(404).json({ error: 'Circle not found.' });
      return;
    }
    if (book.owner_id === user.id) {
      res.status(400).json({ error: 'The book owner cannot leave their own circle.' });
      return;
    }

    const nowIso = getNow().toISOString();
    let revokedShares = 0;
    const updated = await db.tx(async (tx) => {
      const r = await tx.query<{ user_id: string }>(
        `update agora_members
         set removed_at = $3,
             removed_by = $2,
             removal_reason = 'left',
             removed_book_title = $4,
             removed_by_label = $5,
             removal_acknowledged_at = null
         where book_id = $1 and user_id = $2 and removed_at is null
         returning user_id`,
        [bookId, user.id, nowIso, book.title, user.email],
      );
      if (r.rows.length > 0) {
        revokedShares = await revokeMemberBookShares(tx, book.manuscript_id, user.id);
      }
      return r.rows.length > 0;
    });

    if (!updated) {
      res.status(404).json({ error: 'Not in this circle.' });
      return;
    }

    const disconnected = hub.disconnectUser(user.id, bookId, 'Left circle');
    res.json({ left: true, disconnected, revokedShares });
  });

  /** POST /api/agora/books/:bookId/ack-removal — Device confirms local copy was removed after showing the blocking notice. */
  router.post('/books/:bookId/ack-removal', async (req: Request, res: Response) => {
    const user = await requireUser(req, res);
    if (!user) return;
    await db.query(
      `update agora_members
       set removal_acknowledged_at = now()
       where book_id = $1 and user_id = $2 and removed_at is not null`,
      [req.params.bookId!, user.id],
    );
    res.json({ acknowledged: true });
  });

  /** GET /api/agora/books/:bookId/snapshots — List server-held snapshots. */
  router.get('/books/:bookId/snapshots', async (req: Request, res: Response) => {
    const user = await requireUser(req, res);
    if (!user) return;
    const resolved = await resolveAgoraMembership(db, config, resolveAccess, req.params.bookId!, user.id);
    if (!resolved.ok) {
      res.status(resolved.status).json({ code: resolved.code, error: resolved.reason });
      return;
    }
    const snapshots = await listAgoraSnapshots(db, resolved.membership.agoraBookId);
    res.json({ snapshots });
  });

  /** POST /api/agora/books/:bookId/snapshots — Take a manual / chapterop snapshot synchronously and confirm stored. */
  router.post('/books/:bookId/snapshots', async (req: Request, res: Response) => {
    const user = await requireUser(req, res);
    if (!user) return;
    const resolved = await resolveAgoraMembership(db, config, resolveAccess, req.params.bookId!, user.id);
    if (!resolved.ok) {
      res.status(resolved.status).json({ code: resolved.code, error: resolved.reason });
      return;
    }
    if (resolved.membership.readOnly || !roleHasRight(resolved.membership.role, 'snapshot')) {
      res.status(403).json({ error: resolved.membership.readOnlyReason ?? 'Cannot take snapshots with this role.' });
      return;
    }
    const body = (req.body ?? {}) as { kind?: string; label?: string };
    const allowedKinds: SnapshotKind[] = ['manual', 'chapterop', 'auto'];
    const kind: SnapshotKind = allowedKinds.includes(body.kind as SnapshotKind)
      ? (body.kind as SnapshotKind)
      : 'manual';
    const snapshot = await createAgoraSnapshot(
      db,
      resolved.membership.agoraBookId,
      user.id,
      kind,
      String(body.label ?? ''),
      hub.getLiveDocsForBook(resolved.membership.agoraBookId),
    );
    res.status(201).json({ stored: true, snapshot });
  });

  /** GET /api/agora/books/:bookId/snapshots/:snapId — Read one server-held snapshot (for preview/diff). */
  router.get('/books/:bookId/snapshots/:snapId', async (req: Request, res: Response) => {
    const user = await requireUser(req, res);
    if (!user) return;
    const resolved = await resolveAgoraMembership(db, config, resolveAccess, req.params.bookId!, user.id);
    if (!resolved.ok) {
      res.status(resolved.status).json({ code: resolved.code, error: resolved.reason });
      return;
    }
    const snapshot = await getAgoraSnapshot(db, resolved.membership.agoraBookId, req.params.snapId!);
    if (!snapshot) {
      res.status(404).json({ error: 'Snapshot not found.' });
      return;
    }
    res.json({ snapshot });
  });

  /** POST /api/agora/books/:bookId/snapshots/:snapId/restore — Owner-only, confirmed in-place restore. */
  router.post('/books/:bookId/snapshots/:snapId/restore', async (req: Request, res: Response) => {
    const user = await requireUser(req, res);
    if (!user) return;
    const resolved = await resolveAgoraMembership(db, config, resolveAccess, req.params.bookId!, user.id);
    if (!resolved.ok) {
      res.status(resolved.status).json({ code: resolved.code, error: resolved.reason });
      return;
    }
    if (!roleHasRight(resolved.membership.role, 'restore')) {
      res.status(403).json({ error: 'Only the book owner can restore a snapshot.' });
      return;
    }
    if (resolved.membership.readOnly) {
      res.status(402).json({ error: resolved.membership.readOnlyReason ?? 'Renew to restore snapshots.' });
      return;
    }
    const confirmed = Boolean((req.body as { confirm?: unknown } | undefined)?.confirm);
    if (!confirmed) {
      res.status(400).json({ error: 'Explicit confirmation is required before restoring a snapshot.' });
      return;
    }
    try {
      const result = await restoreAgoraSnapshotInPlace(
        db,
        resolved.membership.agoraBookId,
        req.params.snapId!,
        user.id,
        hub.openDirectConnection,
        hub.getLiveDocsForBook,
      );
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Restore failed';
      res.status(msg === 'Snapshot not found' ? 404 : 500).json({ error: msg });
    }
  });

  /** GET /api/agora/books/:bookId/pictures/:sha256 — Serve picture bytes from the owner's store to any active member. */
  router.get('/books/:bookId/pictures/:sha256', async (req: Request, res: Response) => {
    const user = await requireUser(req, res);
    if (!user) return;
    const resolved = await resolveAgoraMembership(db, config, resolveAccess, req.params.bookId!, user.id);
    if (!resolved.ok) {
      res.status(resolved.status).json({ code: resolved.code, error: resolved.reason });
      return;
    }
    const pic = await getAgoraPictureByHash(db, resolved.membership.ownerId, req.params.sha256!);
    if (!pic) {
      res.status(404).json({ error: 'Picture not found.' });
      return;
    }
    res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
    res.json(pic);
  });

  /** PUT /api/agora/books/:bookId/pictures/:sha256 — Upload a picture into the book owner's store. */
  router.put('/books/:bookId/pictures/:sha256', async (req: Request, res: Response) => {
    const user = await requireUser(req, res);
    if (!user) return;
    const resolved = await resolveAgoraMembership(db, config, resolveAccess, req.params.bookId!, user.id);
    if (!resolved.ok) {
      res.status(resolved.status).json({ code: resolved.code, error: resolved.reason });
      return;
    }
    if (resolved.membership.readOnly) {
      res.status(403).json({ error: resolved.membership.readOnlyReason ?? 'Read-only members cannot upload pictures.' });
      return;
    }
    const body = (req.body ?? {}) as { mediaType?: string; data?: string };
    try {
      const stored = await uploadAgoraPictureToOwnerStore(
        db,
        resolved.membership.ownerId,
        resolved.membership.manuscriptId,
        req.params.sha256!,
        String(body.mediaType ?? ''),
        String(body.data ?? ''),
      );
      res.status(201).json({ sha256: stored.sha256, mediaType: stored.mediaType, bytes: stored.bytes });
    } catch (err) {
      if (err instanceof AgoraPictureError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'Could not store picture.' });
    }
  });

  return router;
}

/** Express router mounted at `/agora` for server-rendered pages (invite landing page). */
export function createAgoraPageRouter(deps: AgoraRouterDeps): Router {
  const router = catchingRouter();
  const { db, config, resolveSession, resolveAccess } = deps;
  const getNow = deps.now ?? (() => new Date());

  router.get('/invite/:token', async (req: Request, res: Response) => {
    if (!config.enabled) {
      res.status(404).type('html').send(renderAgoraInviteLanding({ kind: 'invalid', reason: 'disabled' }));
      return;
    }
    const token = req.params.token!;
    const lookup = await lookupAgoraInviteByToken(db, token, getNow());
    if (lookup.status !== 'valid') {
      res.status(lookup.status === 'not_found' ? 404 : 410).type('html').send(
        renderAgoraInviteLanding({ kind: 'invalid', reason: lookup.status }),
      );
      return;
    }

    const user = await resolveSession(req);
    let paid = false;
    let alreadyMember = false;
    if (user) {
      paid = evaluateAgoraPlan(await resolveAccess(user.id)).paid;
      const mem = await db.query<{ user_id: string }>(
        'select user_id from agora_members where book_id = $1 and user_id = $2 and removed_at is null',
        [lookup.bookId, user.id],
      );
      alreadyMember = mem.rows.length > 0;
    }

    res.status(200).type('html').send(
      renderAgoraInviteLanding({
        kind: 'valid',
        token,
        bookTitle: lookup.bookTitle,
        ownerName: lookup.ownerName,
        role: lookup.role,
        expiresAt: lookup.expiresAt,
        signedIn: Boolean(user),
        userEmail: user?.email,
        paid,
        alreadyMember,
        manuscriptId: lookup.manuscriptId,
      }),
    );
  });

  return router;
}
