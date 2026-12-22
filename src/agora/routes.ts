/**
 * Agora Part 1 — HTTP API routes (`/api/agora/*`), Invite Landing Page
 * (`/agora/invite/:token`), Circle Closing, Book Deletion & Account Deletion helpers.
 *
 * Every route is gated on `config.enabled`: when `AGORA_ENABLED` is off
 * (default), the router calls `next('router')` (404) so nothing answers and Beuk
 * behaves identically to before Agora existed.
 *
 * Preserves 52bcf2ba fixes:
 *  - `catchingRouter()` catches async rejections into Express `next(err)`.
 *  - `uuidParam('not found')` validates every UUID path parameter (`404` on malformed IDs).
 *  - All Studio links target `/studio/` (never `/next/`).
 */

import { Router, type Request, type Response, type NextFunction, type RequestHandler } from 'express';
import { uuidParam } from '../ids.js';
import type { Db } from '../db.js';
import type { Mailer } from '../mailer.js';
import { hydrateDoc } from '../pictures.js';
import {
  ackAgoraRemovalNotice,
  buildRemovalNotice,
  displayNameFromEmail,
  evaluateAgoraPlan,
  isAccountAllowedForAgora,
  listPendingRemovalNotices,
  recordAgoraRemovalNotice,
  resolveAgoraMembership,
  revokeMemberBookShares,
  roleHasRight,
  type AccessResolver,
} from './access.js';
import {
  AgoraCommentError,
  createAgoraComment,
  deleteAgoraComment,
  deactivatedCommentAuthors,
  listAgoraComments,
  replyAgoraComment,
  updateAgoraComment,
  clearAgoraAssignments,
  type AgoraAssignment,
} from './comments.js';
import {
  buildAgoraBookDeletedEmail,
  buildAgoraCircleClosedEmail,
  buildAgoraRemovalEmail,
  buildAgoraAssignedEmail,
  buildOwnerDeletedAccountEmail,
  OWNER_ACCOUNT_DELETE_CONFIRM_LINE,
} from './email.js';
import type { AgoraHub, SessionIdentity } from './hub.js';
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
  AgoraDocTooLargeError,
  convertManuscriptToAgora,
  mirrorAgoraToManuscript,
} from './storage.js';
import { agoraT, pickAgoraLang } from './strings.js';
import type {
  AgoraBookDetails,
  AgoraCloseCircleResponse,
  AgoraConfig,
  AgoraReadOnlyReason,
  AgoraRemovalNotice,
  AgoraRole,
  AgoraStatusResponse,
} from './types.js';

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
    title: string | null;
    member_id: string | null;
    member_email: string | null;
    member_role: AgoraRole | null;
  }>(
    `select ab.id as book_id,
            ab.manuscript_id,
            m.title as title,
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
        title: r.title || agoraT('agora.untitledBook'),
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
 * Notify all circle members, persist standalone `owner_deleted` removal notices
 * BEFORE the owner's account & `agora_books` rows are deleted, and close open
 * sockets immediately (Round 2 item 4 + C1).
 */
export async function notifyCircleMembersOfOwnerDeletion(opts: {
  db: Db;
  mailer: Mailer;
  hub: AgoraHub;
  ownerUserId: string;
  ownerEmail: string;
  now?: Date;
}): Promise<{ notified: number; disconnected: number }> {
  const { db, mailer, hub, ownerUserId, ownerEmail } = opts;
  const nowIso = (opts.now ?? new Date()).toISOString();
  const warning = await getOwnerDeletionWarning(db, ownerUserId);
  const ownerName = displayNameFromEmail(ownerEmail) || ownerEmail;

  let notified = 0;
  let disconnected = 0;

  for (const book of warning.books) {
    const noticesByUser = new Map<string, AgoraRemovalNotice>();
    for (const member of book.members) {
      const notice = buildRemovalNotice({
        agoraBookId: book.bookId,
        manuscriptId: book.manuscriptId,
        bookTitle: book.title,
        ownerName,
        reason: 'owner_deleted',
        removedAt: nowIso,
      });
      await recordAgoraRemovalNotice(db, {
        userId: member.userId,
        agoraBookId: book.bookId,
        manuscriptId: book.manuscriptId,
        bookTitle: book.title,
        ownerName,
        reason: 'owner_deleted',
        removedAt: nowIso,
      });
      noticesByUser.set(member.userId, notice);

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
    disconnected += hub.disconnectBook(book.bookId, 'owner_deleted', noticesByUser);
  }

  return { notified, disconnected };
}

/**
 * Notify all active circle members, persist standalone `book_deleted` removal
 * notices, revoke member beta shares, and close open sockets right before
 * `DELETE /api/manuscripts/:id` removes the book (Round 2 item 4).
 */
export async function notifyCircleMembersOfBookDeletion(opts: {
  db: Db;
  mailer: Mailer;
  hub: AgoraHub;
  manuscriptId: string;
  ownerUserId: string;
  ownerEmail: string;
  now?: Date;
}): Promise<{ isAgora: boolean; notified: number; disconnected: number; revokedShares: number }> {
  const { db, mailer, hub, manuscriptId, ownerUserId, ownerEmail } = opts;
  const nowIso = (opts.now ?? new Date()).toISOString();

  const bookRes = await db.query<{ id: string; title: string | null }>(
    `select ab.id, m.title as title
     from agora_books ab
     join manuscripts m on m.id = ab.manuscript_id
     where ab.manuscript_id = $1 and ab.owner_id = $2`,
    [manuscriptId, ownerUserId],
  );
  const rawBook = bookRes.rows[0];
  if (!rawBook) {
    return { isAgora: false, notified: 0, disconnected: 0, revokedShares: 0 };
  }
  const book = { id: rawBook.id, title: rawBook.title || agoraT('agora.untitledBook') };

  const membersRes = await db.query<{ user_id: string; email: string }>(
    `select am.user_id, u.email
     from agora_members am
     join users u on u.id = am.user_id
     where am.book_id = $1 and am.user_id <> $2 and am.removed_at is null`,
    [book.id, ownerUserId],
  );

  const ownerName = displayNameFromEmail(ownerEmail) || ownerEmail;
  const noticesByUser = new Map<string, AgoraRemovalNotice>();
  let revokedShares = 0;
  let notified = 0;

  for (const m of membersRes.rows) {
    const notice = buildRemovalNotice({
      agoraBookId: book.id,
      manuscriptId,
      bookTitle: book.title,
      ownerName,
      reason: 'book_deleted',
      removedAt: nowIso,
    });
    await recordAgoraRemovalNotice(db, {
      userId: m.user_id,
      agoraBookId: book.id,
      manuscriptId,
      bookTitle: book.title,
      ownerName,
      reason: 'book_deleted',
      removedAt: nowIso,
    });
    noticesByUser.set(m.user_id, notice);
    revokedShares += await revokeMemberBookShares(db, manuscriptId, m.user_id);

    // email-kind: agora-book-deleted
    await mailer.send(
      buildAgoraBookDeletedEmail({
        to: m.email,
        ownerName,
        bookTitle: book.title,
      }),
    );
    notified++;
  }

  const disconnected = hub.disconnectBook(book.id, 'book_deleted', noticesByUser);
  return { isAgora: true, notified, disconnected, revokedShares };
}

/** Clean up a departing member's active sockets and beta shares when deleting their account. */
export async function cleanupMemberOnAccountDeletion(opts: {
  db: Db;
  hub: AgoraHub;
  userId: string;
}): Promise<{ disconnected: number; sharesRevoked: number }> {
  const { db, hub, userId } = opts;
  const disconnected = hub.disconnectUser(userId, undefined, agoraT('agora.close.accountDeleted'));
  const memberships = await db.query<{ manuscript_id: string; book_id: string }>(
    `select ab.manuscript_id, ab.id::text as book_id
     from agora_members am
     join agora_books ab on ab.id = am.book_id
     where am.user_id = $1 and ab.owner_id <> $1`,
    [userId],
  );
  let sharesRevoked = 0;
  for (const row of memberships.rows) {
    sharesRevoked += await revokeMemberBookShares(db, row.manuscript_id, userId);
    // Part 3: no card keeps "Assigned to" an account that is gone; a failure here never stops the account's deletion
    try {
      await clearAgoraAssignments(hub, row.book_id, userId, userId);
    } catch (err) {
      console.warn(`agora: clearing a deleted account's assignments in book ${row.book_id} failed: ${(err as Error).message}`);
    }
  }
  return { disconnected, sharesRevoked };
}

/**
 * A Router whose async handlers hand a rejection to Express (`next(err)`, the app's 500) instead of leaving it
 * unhandled. Express 4 does not catch a rejected promise: the request then never gets an answer and Node reports
 * an unhandled rejection.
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
  /* Part 3: at most one "assigned to you" email per comment and person in 10 minutes, so reassigning back and forth
     sends one. In memory: prod runs one app container; a restart forgets it, which can only send one more. */
  const ASSIGN_MAIL_GAP_MS = 10 * 60_000;
  const assignMailAt = new Map<string, number>();

  // Feature-flag gate: when AGORA_ENABLED is off, nothing answers (404).
  router.use((_req: Request, _res: Response, next: NextFunction) => {
    if (!config.enabled) return next('router');
    return next();
  });

  // Helper to require a signed-in session.
  const requireUser = async (req: Request, res: Response): Promise<SessionIdentity | null> => {
    const user = await resolveSession(req);
    if (!user) {
      const lang = pickAgoraLang(req.header('accept-language'));
      res.status(401).json({ error: agoraT('agora.error.signInRequired', undefined, lang) });
      return null;
    }
    return user;
  };

  /** GET /api/agora/status — Studio checks flag, allowlist, paid state, and pending removal notices. */
  router.get('/status', async (req: Request, res: Response) => {
    const user = await requireUser(req, res);
    if (!user) return;
    const lang = pickAgoraLang(req.header('accept-language'));
    const allowed = isAccountAllowedForAgora(config, user.id);
    const plan = evaluateAgoraPlan(await resolveAccess(user.id), lang);
    const removalNotices = await listPendingRemovalNotices(db, user.id, lang);
    const payload: AgoraStatusResponse = {
      enabled: config.enabled,
      allowed,
      paid: plan.paid,
      accessState: plan.accessState,
      reason: plan.reason,
      maxMembers: config.maxMembers,
      removalNotices,
    };
    res.json(payload);
  });

  /** GET /api/agora/books — List all Agora circles the user belongs to (for shelf badges & sync). */
  router.get('/books', async (req: Request, res: Response) => {
    const user = await requireUser(req, res);
    if (!user) return;
    const lang = pickAgoraLang(req.header('accept-language'));
    const r = await db.query<{
      book_id: string;
      manuscript_id: string;
      owner_id: string;
      owner_email: string;
      title: string | null;
      role: AgoraRole;
      member_count: string | number;
      created_at: string;
    }>(
      `select ab.id as book_id,
              ab.manuscript_id,
              ab.owner_id,
              coalesce(ou.email, '') as owner_email,
              m.title as title,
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
    const plan = evaluateAgoraPlan(await resolveAccess(user.id), lang);
    res.json({
      books: r.rows.map((row) => ({
        agoraBookId: row.book_id,
        manuscriptId: row.manuscript_id,
        ownerId: row.owner_id,
        ownerName: displayNameFromEmail(row.owner_email) || row.owner_email,
        title: row.title || agoraT('agora.untitledBook', undefined, lang),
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
    const lang = pickAgoraLang(req.header('accept-language'));

    if (!isAccountAllowedForAgora(config, user.id)) {
      res.status(403).json({ error: agoraT('agora.error.notAllowed', undefined, lang) });
      return;
    }

    const plan = evaluateAgoraPlan(await resolveAccess(user.id), lang);
    if (!plan.paid) {
      res.status(402).json({
        code: 'not_paid',
        error: agoraT('agora.paidGate', undefined, lang),
      });
      return;
    }

    const expectedRevision = parseIfMatchRevision(req);
    if (expectedRevision === null) {
      res.status(428).json({
        code: 'if_match_required',
        error: agoraT('agora.error.ifMatchRequired', undefined, lang),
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
      res.status(500).json({ error: agoraT('agora.error.startFailed', undefined, lang) });
    }
  });

  /**
   * POST /api/agora/books/:bookId/close — Owner closes the circle and returns the book to solo mode.
   *
   * C1 invariants:
   *  1. Owner-only (403 for co-authors/viewers).
   *  2. Flush & mirror all live Y.Doc edits into the owner's `manuscripts.doc` first.
   *  3. Record a standalone `agora_removal_notices` row (`reason: 'circle_closed'`) for
   *     EVERY active non-owner member BEFORE deleting `agora_books`, so offline members
   *     receive the blocking notice when they next return!
   *  4. Revoke non-owner beta shares on this manuscript, delete `agora_books`, disconnect
   *     every live socket with the notice, and email every non-owner member.
   */
  router.post('/books/:bookId/close', async (req: Request, res: Response) => {
    const user = await requireUser(req, res);
    if (!user) return;
    const lang = pickAgoraLang(req.header('accept-language'));
    const bookId = req.params.bookId!;

    const bookRes = await db.query<{
      id: string;
      manuscript_id: string;
      owner_id: string;
      title: string | null;
      revision: number;
    }>(
      `select ab.id, ab.manuscript_id, ab.owner_id,
              m.title as title,
              m.revision
       from agora_books ab
       join manuscripts m on m.id = ab.manuscript_id
       where ab.id = $1`,
      [bookId],
    );
    const rawBook = bookRes.rows[0];
    if (!rawBook) {
      res.status(404).json({ error: agoraT('agora.error.circleNotFound', undefined, lang) });
      return;
    }
    const book = {
      ...rawBook,
      title: rawBook.title || agoraT('agora.untitledBook', undefined, lang),
    };
    if (book.owner_id !== user.id) {
      res.status(403).json({ error: agoraT('agora.ownerOnlyClose', undefined, lang) });
      return;
    }

    // 1. Flush any queued debounced writes and mirror latest live Y.Docs into `manuscripts.doc`.
    await hub.store.flushAll();
    const mirrored = await mirrorAgoraToManuscript(db, bookId, hub.getLiveDocsForBook(bookId));
    const finalRevision = mirrored?.revision ?? book.revision;

    // 2. Collect every active non-owner member BEFORE deleting `agora_books`.
    const membersRes = await db.query<{ user_id: string; email: string }>(
      `select am.user_id, u.email
       from agora_members am
       join users u on u.id = am.user_id
       where am.book_id = $1 and am.user_id <> $2 and am.removed_at is null`,
      [bookId, user.id],
    );

    const nowIso = getNow().toISOString();
    const ownerName = displayNameFromEmail(user.email) || user.email;
    const noticesByUser = new Map<string, AgoraRemovalNotice>();
    let revokedShares = 0;

    // 3. Persist standalone removal notices, revoke member beta shares, and delete the circle atomically.
    await db.tx(async (tx) => {
      for (const m of membersRes.rows) {
        const notice = buildRemovalNotice(
          {
            agoraBookId: bookId,
            manuscriptId: book.manuscript_id,
            bookTitle: book.title,
            ownerName,
            reason: 'circle_closed',
            removedAt: nowIso,
          },
          lang,
        );
        await recordAgoraRemovalNotice(tx, {
          userId: m.user_id,
          agoraBookId: bookId,
          manuscriptId: book.manuscript_id,
          bookTitle: book.title,
          ownerName,
          reason: 'circle_closed',
          removedAt: nowIso,
        });
        noticesByUser.set(m.user_id, notice);
        revokedShares += await revokeMemberBookShares(tx, book.manuscript_id, m.user_id);
      }

      await tx.query('delete from agora_books where id = $1', [bookId]);
    });

    // 4. Close every open socket for this book immediately and evict live Y.Docs.
    const disconnected = hub.disconnectBook(bookId, 'circle_closed', noticesByUser);

    // 5. Email every non-owner member so they know the circle closed.
    for (const m of membersRes.rows) {
      // email-kind: agora-circle-closed
      await mailer.send(
        buildAgoraCircleClosedEmail({
          to: m.email,
          ownerName,
          bookTitle: book.title,
          lang,
        }),
      );
    }

    const payload: AgoraCloseCircleResponse = {
      closed: true,
      manuscriptId: book.manuscript_id,
      revision: finalRevision,
      disconnected,
      revokedShares,
      notifiedMembers: membersRes.rows.length,
    };
    res.json(payload);
  });

  /** GET /api/agora/books/:bookId — Circle details, active members, role, readOnly state, and (owner-only) pending invites. */
  router.get('/books/:bookId', async (req: Request, res: Response) => {
    const user = await requireUser(req, res);
    if (!user) return;
    const lang = pickAgoraLang(req.header('accept-language'));

    const resolved = await resolveAgoraMembership(
      db,
      config,
      resolveAccess,
      req.params.bookId!,
      user.id,
      lang,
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

    const details: AgoraBookDetails = {
      agoraBookId: membership.agoraBookId,
      manuscriptId: membership.manuscriptId,
      ownerId: membership.ownerId,
      title: titleRes.rows[0]?.title || agoraT('agora.untitledBook', undefined, lang),
      role: membership.role,
      readOnly: membership.readOnly,
      readOnlyReason: membership.readOnlyReason,
      readOnlyMessage: membership.readOnlyMessage,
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
    };
    res.json(details);
  });

  const serveAgoraManuscript = async (
    req: Request,
    res: Response,
    agoraBookId: string,
    userId: string,
    notMemberAs404 = false,
  ): Promise<void> => {
    const lang = pickAgoraLang(req.header('accept-language'));
    const resolved = await resolveAgoraMembership(db, config, resolveAccess, agoraBookId, userId, lang);
    if (!resolved.ok) {
      if (notMemberAs404) {
        res.status(404).json({ error: 'manuscript not found' });
        return;
      }
      res.status(resolved.status).json({
        code: resolved.code,
        error: resolved.reason,
        ...(resolved.removal ? { removal: resolved.removal } : {}),
      });
      return;
    }
    if (!roleHasRight(resolved.membership.role, 'read')) {
      res.status(403).json({ error: agoraT('agora.error.notMember', undefined, lang) });
      return;
    }
    const msRes = await db.query<{
      id: string;
      title: string;
      doc: unknown;
      revision: number;
      created_at: string;
      updated_at: string;
    }>(
      `select id, title, doc, revision, created_at, updated_at
       from manuscripts
       where id = $1 and user_id = $2`,
      [resolved.membership.manuscriptId, resolved.membership.ownerId],
    );
    const row = msRes.rows[0];
    if (!row) {
      res.status(404).json({ error: 'manuscript not found' });
      return;
    }
    const wantsRefs = req.header('beuk-pictures')?.trim().toLowerCase() === 'ref';
    const doc = wantsRefs ? row.doc : await hydrateDoc(db, resolved.membership.ownerId, row.doc);
    res.set('ETag', `"${row.revision}"`);
    res.json({
      agoraBookId: resolved.membership.agoraBookId,
      role: resolved.membership.role,
      manuscript: {
        id: row.id,
        title: row.title,
        revision: row.revision,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        doc,
      },
    });
  };

  /** GET /api/agora/books/:bookId/manuscript — Dedicated Agora book-read route for active circle members. */
  router.get('/books/:bookId/manuscript', async (req: Request, res: Response) => {
    const user = await requireUser(req, res);
    if (!user) return;
    await serveAgoraManuscript(req, res, req.params.bookId!, user.id, false);
  });

  /** GET /api/agora/manuscripts/:manuscriptId — Dedicated Agora read lookup by manuscriptId (404 for non-members). */
  router.get('/manuscripts/:manuscriptId', async (req: Request, res: Response) => {
    const user = await requireUser(req, res);
    if (!user) return;
    const bookRes = await db.query<{ id: string }>(
      `select id from agora_books where manuscript_id = $1`,
      [req.params.manuscriptId!],
    );
    const bookId = bookRes.rows[0]?.id;
    if (!bookId) {
      res.status(404).json({ error: 'manuscript not found' });
      return;
    }
    await serveAgoraManuscript(req, res, bookId, user.id, true);
  });

  /** POST /api/agora/books/:bookId/invites — Owner sends an email invite (returns token once). */
  router.post('/books/:bookId/invites', async (req: Request, res: Response) => {
    const user = await requireUser(req, res);
    if (!user) return;
    const lang = pickAgoraLang(req.header('accept-language'));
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
        lang,
      });
      res.status(201).json(created);
    } catch (err) {
      if (err instanceof AgoraInviteError) {
        res.status(err.status).json({ code: err.code, error: err.message });
        return;
      }
      console.error('[agora] invite create failed', err);
      res.status(500).json({ error: agoraT('agora.error.inviteSendFailed', undefined, lang) });
    }
  });

  /** DELETE /api/agora/books/:bookId/invites/:inviteId — Owner revokes a pending invite. */
  router.delete('/books/:bookId/invites/:inviteId', async (req: Request, res: Response) => {
    const user = await requireUser(req, res);
    if (!user) return;
    const lang = pickAgoraLang(req.header('accept-language'));
    try {
      const ok = await revokeAgoraInvite(db, req.params.bookId!, req.params.inviteId!, user.id, lang);
      if (!ok) {
        res.status(404).json({ error: agoraT('agora.error.inviteNotFound', undefined, lang) });
        return;
      }
      res.json({ revoked: true });
    } catch (err) {
      if (err instanceof AgoraInviteError) {
        res.status(err.status).json({ code: err.code, error: err.message });
        return;
      }
      res.status(500).json({ error: agoraT('agora.error.inviteRevokeFailed', undefined, lang) });
    }
  });

  /** POST /api/agora/invites/:token/accept — Signed-in paid invited member accepts a single-use invite. */
  router.post('/invites/:token/accept', async (req: Request, res: Response) => {
    const user = await requireUser(req, res);
    if (!user) return;
    const lang = pickAgoraLang(req.header('accept-language'));
    try {
      const result = await acceptAgoraInvite({
        db,
        config,
        resolveAccess,
        token: req.params.token!,
        userId: user.id,
        now: getNow(),
        lang,
      });
      res.json(result);
    } catch (err) {
      if (err instanceof AgoraInviteError) {
        res.status(err.status).json({ code: err.code, error: err.message });
        return;
      }
      console.error('[agora] invite accept failed', err);
      res.status(500).json({ error: agoraT('agora.error.inviteAcceptFailed', undefined, lang) });
    }
  });

  /** PATCH /api/agora/books/:bookId/members/:memberUserId — Owner changes a member's role. */
  router.patch('/books/:bookId/members/:memberUserId', async (req: Request, res: Response) => {
    const user = await requireUser(req, res);
    if (!user) return;
    const lang = pickAgoraLang(req.header('accept-language'));
    const bookId = req.params.bookId!;
    const targetUserId = req.params.memberUserId!;
    const nextRole = String((req.body as { role?: string } | undefined)?.role ?? '');

    if (!isInvitableRole(nextRole)) {
      res.status(400).json({ error: agoraT('agora.error.invalidRole', undefined, lang) });
      return;
    }

    const bookRes = await db.query<{ owner_id: string }>(
      'select owner_id from agora_books where id = $1',
      [bookId],
    );
    const book = bookRes.rows[0];
    if (!book) {
      res.status(404).json({ error: agoraT('agora.error.circleNotFound', undefined, lang) });
      return;
    }
    if (book.owner_id !== user.id) {
      res.status(403).json({ error: agoraT('agora.error.ownerOnlyRoles', undefined, lang) });
      return;
    }
    if (targetUserId === book.owner_id) {
      res.status(400).json({ error: agoraT('agora.error.ownerRoleFixed', undefined, lang) });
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
      res.status(404).json({ error: agoraT('agora.error.memberNotFound', undefined, lang) });
      return;
    }

    // Bump membership generation and drop any cached or in-flight per-book auth
    // so neither subsequent chapters nor a settling in-flight check can reuse the old role.
    hub.invalidateMemberAuth(bookId, targetUserId);
    // Part 3: a member who can no longer comment (a viewer) cannot act on a comment, so theirs are cleared
    if (!roleHasRight(updated.rows[0].role, 'comment')) await clearAgoraAssignments(hub, bookId, targetUserId, user.id);

    // Re-evaluate live connection readOnly status immediately.
    const targetPlan = evaluateAgoraPlan(await resolveAccess(targetUserId), lang);
    for (const c of hub.connections.values()) {
      if (c.closed || c.userId !== targetUserId) continue;
      // The book's auth cached on this socket (round 4, fix 6) holds the old role, and a chapter the socket opens next
      // is authorised from it: drop it, so that next chapter makes one fresh check and reads the new role.
      c.bookAuths.delete(bookId);
      c.pendingBookAuths.delete(bookId);
      for (const [docName, ctx] of c.documents) {
        if (ctx.bookId !== bookId) continue;
        ctx.role = nextRole;
        const canWrite = roleHasRight(nextRole, 'write') && targetPlan.paid;
        ctx.readOnly = !canWrite;
        const nextReason: AgoraReadOnlyReason = !targetPlan.paid
          ? 'plan_lapsed'
          : !roleHasRight(nextRole, 'write')
            ? nextRole === 'reviewer'
              ? 'reviewer'
              : 'viewer'
            : null;
        ctx.readOnlyReason = nextReason;
        ctx.readOnlyMessage = !targetPlan.paid
          ? targetPlan.reason
          : !roleHasRight(nextRole, 'write')
            ? nextRole === 'reviewer'
              ? agoraT('agora.reviewerReadOnly', undefined, lang)
              : agoraT('agora.viewerReadOnly', undefined, lang)
            : null;
        c.sendStatus?.(docName, {
          readOnly: ctx.readOnly,
          readOnlyReason: ctx.readOnlyReason,
          reason: ctx.readOnlyMessage,
        });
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
    const lang = pickAgoraLang(req.header('accept-language'));
    const bookId = req.params.bookId!;
    const targetUserId = req.params.memberUserId!;

    const bookRes = await db.query<{ id: string; manuscript_id: string; owner_id: string; title: string | null }>(
      `select ab.id, ab.manuscript_id, ab.owner_id, m.title as title
       from agora_books ab
       join manuscripts m on m.id = ab.manuscript_id
       where ab.id = $1`,
      [bookId],
    );
    const rawBook = bookRes.rows[0];
    if (!rawBook) {
      res.status(404).json({ error: agoraT('agora.error.circleNotFound', undefined, lang) });
      return;
    }
    const book = {
      ...rawBook,
      title: rawBook.title || agoraT('agora.untitledBook', undefined, lang),
    };
    if (book.owner_id !== user.id) {
      res.status(403).json({ error: agoraT('agora.error.ownerOnlyRemove', undefined, lang) });
      return;
    }
    if (targetUserId === book.owner_id) {
      res.status(400).json({ error: agoraT('agora.error.ownerCannotBeRemoved', undefined, lang) });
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
      res.status(404).json({ error: agoraT('agora.error.memberNotFound', undefined, lang) });
      return;
    }

    const nowIso = getNow().toISOString();
    const ownerName = displayNameFromEmail(user.email) || user.email;
    const notice = buildRemovalNotice(
      {
        agoraBookId: bookId,
        manuscriptId: book.manuscript_id,
        bookTitle: book.title,
        ownerName,
        reason: 'removed',
        removedAt: nowIso,
      },
      lang,
    );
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
      await recordAgoraRemovalNotice(tx, {
        userId: targetUserId,
        agoraBookId: bookId,
        manuscriptId: book.manuscript_id,
        bookTitle: book.title,
        ownerName,
        reason: 'removed',
        removedAt: nowIso,
      });
      revokedShares = await revokeMemberBookShares(tx, book.manuscript_id, targetUserId);
    });

    const disconnected = hub.disconnectUser(targetUserId, bookId, 'removed', notice);
    await clearAgoraAssignments(hub, bookId, targetUserId, user.id); // Part 3: nobody's job is left with them
    // email-kind: agora-removed
    const mail = await mailer.send(
      buildAgoraRemovalEmail({
        to: target.email,
        ownerName,
        bookTitle: book.title,
        lang,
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
    const lang = pickAgoraLang(req.header('accept-language'));
    const bookId = req.params.bookId!;

    const bookRes = await db.query<{ id: string; manuscript_id: string; owner_id: string; title: string | null }>(
      `select ab.id, ab.manuscript_id, ab.owner_id, m.title as title
       from agora_books ab
       join manuscripts m on m.id = ab.manuscript_id
       where ab.id = $1`,
      [bookId],
    );
    const rawBook = bookRes.rows[0];
    if (!rawBook) {
      res.status(404).json({ error: agoraT('agora.error.circleNotFound', undefined, lang) });
      return;
    }
    const book = {
      ...rawBook,
      title: rawBook.title || agoraT('agora.untitledBook', undefined, lang),
    };
    if (book.owner_id === user.id) {
      res.status(400).json({ error: agoraT('agora.error.ownerCannotLeave', undefined, lang) });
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
      res.status(404).json({ error: agoraT('agora.error.notInCircle', undefined, lang) });
      return;
    }

    const disconnected = hub.disconnectUser(user.id, bookId, agoraT('agora.close.left', undefined, lang));
    await clearAgoraAssignments(hub, bookId, user.id, user.id); // Part 3
    res.json({ left: true, disconnected, revokedShares });
  });

  /** POST /api/agora/books/:bookId/ack-removal — Device confirms local copy was removed after showing the blocking notice. */
  router.post('/books/:bookId/ack-removal', async (req: Request, res: Response) => {
    const user = await requireUser(req, res);
    if (!user) return;
    await ackAgoraRemovalNotice(db, user.id, req.params.bookId!);
    res.json({ acknowledged: true });
  });

  /** GET /api/agora/books/:bookId/snapshots — List server-held snapshots. */
  router.get('/books/:bookId/snapshots', async (req: Request, res: Response) => {
    const user = await requireUser(req, res);
    if (!user) return;
    const lang = pickAgoraLang(req.header('accept-language'));
    const resolved = await resolveAgoraMembership(db, config, resolveAccess, req.params.bookId!, user.id, lang);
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
    const lang = pickAgoraLang(req.header('accept-language'));
    const resolved = await resolveAgoraMembership(db, config, resolveAccess, req.params.bookId!, user.id, lang);
    if (!resolved.ok) {
      res.status(resolved.status).json({ code: resolved.code, error: resolved.reason });
      return;
    }
    if (resolved.membership.readOnly || !roleHasRight(resolved.membership.role, 'snapshot')) {
      res.status(403).json({
        error: resolved.membership.readOnlyMessage ?? agoraT('agora.error.cannotSnapshot', undefined, lang),
      });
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
    const lang = pickAgoraLang(req.header('accept-language'));
    const resolved = await resolveAgoraMembership(db, config, resolveAccess, req.params.bookId!, user.id, lang);
    if (!resolved.ok) {
      res.status(resolved.status).json({ code: resolved.code, error: resolved.reason });
      return;
    }
    const snapshot = await getAgoraSnapshot(db, resolved.membership.agoraBookId, req.params.snapId!);
    if (!snapshot) {
      res.status(404).json({ error: agoraT('agora.error.snapshotNotFound', undefined, lang) });
      return;
    }
    res.json({ snapshot });
  });

  /** POST /api/agora/books/:bookId/snapshots/:snapId/restore — Owner-only, confirmed in-place restore. */
  router.post('/books/:bookId/snapshots/:snapId/restore', async (req: Request, res: Response) => {
    const user = await requireUser(req, res);
    if (!user) return;
    const lang = pickAgoraLang(req.header('accept-language'));
    const resolved = await resolveAgoraMembership(db, config, resolveAccess, req.params.bookId!, user.id, lang);
    if (!resolved.ok) {
      res.status(resolved.status).json({ code: resolved.code, error: resolved.reason });
      return;
    }
    if (!roleHasRight(resolved.membership.role, 'restore')) {
      res.status(403).json({ error: agoraT('agora.error.ownerOnlyRestore', undefined, lang) });
      return;
    }
    if (resolved.membership.readOnly) {
      res.status(402).json({
        error: resolved.membership.readOnlyMessage ?? agoraT('agora.error.renewToRestore', undefined, lang),
      });
      return;
    }
    const confirmed = Boolean((req.body as { confirm?: unknown } | undefined)?.confirm);
    if (!confirmed) {
      res.status(400).json({ error: agoraT('agora.error.restoreConfirmRequired', undefined, lang) });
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
      const isNotFound = err instanceof Error && err.message === 'Snapshot not found';
      res.status(isNotFound ? 404 : 500).json({
        error: isNotFound
          ? agoraT('agora.error.snapshotNotFound', undefined, lang)
          : agoraT('agora.error.restoreFailed', undefined, lang),
      });
    }
  });

  /** GET /api/agora/books/:bookId/pictures/:sha256 — Serve picture bytes from the owner's store to any active member. */
  router.get('/books/:bookId/pictures/:sha256', async (req: Request, res: Response) => {
    const user = await requireUser(req, res);
    if (!user) return;
    const lang = pickAgoraLang(req.header('accept-language'));
    const resolved = await resolveAgoraMembership(db, config, resolveAccess, req.params.bookId!, user.id, lang);
    if (!resolved.ok) {
      res.status(resolved.status).json({ code: resolved.code, error: resolved.reason });
      return;
    }
    const pic = await getAgoraPictureByHash(db, resolved.membership.ownerId, req.params.sha256!);
    if (!pic) {
      res.status(404).json({ error: agoraT('agora.error.pictureNotFound', undefined, lang) });
      return;
    }
    res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
    res.json(pic);
  });

  /** PUT /api/agora/books/:bookId/pictures/:sha256 — Upload a picture into the book owner's store. */
  router.put('/books/:bookId/pictures/:sha256', async (req: Request, res: Response) => {
    const user = await requireUser(req, res);
    if (!user) return;
    const lang = pickAgoraLang(req.header('accept-language'));
    const resolved = await resolveAgoraMembership(db, config, resolveAccess, req.params.bookId!, user.id, lang);
    if (!resolved.ok) {
      res.status(resolved.status).json({ code: resolved.code, error: resolved.reason });
      return;
    }
    if (resolved.membership.readOnly) {
      res.status(403).json({
        error: resolved.membership.readOnlyMessage ?? agoraT('agora.error.readOnlyPictureUpload', undefined, lang),
      });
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
        undefined,
        lang,
      );
      res.status(201).json({ sha256: stored.sha256, mediaType: stored.mediaType, bytes: stored.bytes });
    } catch (err) {
      if (err instanceof AgoraPictureError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: agoraT('agora.error.pictureStoreFailed', undefined, lang) });
    }
  });

  // -------------------------------------------------------------------------
  // Server-validated Margin Comments & Replies (Ask 7.1 — ALL roles)
  // -------------------------------------------------------------------------
  const handleCommentError = (res: Response, err: unknown, lang: string): void => {
    if (err instanceof AgoraCommentError) {
      // M-5: an error from a string answers in the writer's language
      const error = err.i18n ? agoraT(err.i18n.key, err.i18n.params, lang) : err.message;
      res.status(err.status).json({ code: err.code, error });
      return;
    }
    // I-1: the store's own cap, should a comment write pass the room check and still not fit: a 413, not a 500
    if (err instanceof AgoraDocTooLargeError) {
      res.status(413).json({ code: 'doc_too_large', error: agoraT('agora.error.commentNoRoom', undefined, lang) });
      return;
    }
    throw err;
  };

  /** GET /api/agora/books/:bookId/comments — List all margin comments across every chapter. */
  router.get('/books/:bookId/comments', async (req: Request, res: Response) => {
    const user = await requireUser(req, res);
    if (!user) return;
    const lang = pickAgoraLang(req.header('accept-language'));
    try {
      const comments = await listAgoraComments({
        db,
        config,
        hub,
        resolveAccess,
        bookId: req.params.bookId!,
        user,
        lang,
      });
      // M-7: which authors no longer have an account (shown with "deactivated"; the comments are unchanged)
      res.json({ comments, deactivatedAuthorIds: await deactivatedCommentAuthors(db, comments) });
    } catch (err) {
      handleCommentError(res, err, lang);
    }
  });

  /** POST /api/agora/books/:bookId/comments — Create a server-validated, server-attributed margin comment. */
  router.post('/books/:bookId/comments', async (req: Request, res: Response) => {
    const user = await requireUser(req, res);
    if (!user) return;
    const lang = pickAgoraLang(req.header('accept-language'));
    const body = (req.body ?? {}) as Record<string, unknown>;
    try {
      const result = await createAgoraComment(
        { db, config, hub, resolveAccess, bookId: req.params.bookId!, user, lang },
        {
          sectionKey: body.sectionKey,
          sectionId: body.sectionId,
          body: body.body,
          category: body.category,
          anchor: body.anchor,
          mentions: body.mentions,
        },
      );
      res.status(201).json(result);
    } catch (err) {
      handleCommentError(res, err, lang);
    }
  });

  /** POST /api/agora/books/:bookId/comments/:commentId/replies — Add a server-attributed reply. */
  router.post('/books/:bookId/comments/:commentId/replies', async (req: Request, res: Response) => {
    const user = await requireUser(req, res);
    if (!user) return;
    const lang = pickAgoraLang(req.header('accept-language'));
    const body = (req.body ?? {}) as Record<string, unknown>;
    try {
      const result = await replyAgoraComment(
        { db, config, hub, resolveAccess, bookId: req.params.bookId!, user, lang },
        req.params.commentId!,
        {
          body: body.body,
          mentions: body.mentions,
          sectionKey: body.sectionKey,
        },
      );
      res.status(201).json(result);
    } catch (err) {
      handleCommentError(res, err, lang);
    }
  });

  /** PATCH /api/agora/books/:bookId/comments/:commentId — Edit body/category or resolve/unresolve. */
  router.patch('/books/:bookId/comments/:commentId', async (req: Request, res: Response) => {
    const user = await requireUser(req, res);
    if (!user) return;
    const lang = pickAgoraLang(req.header('accept-language'));
    const body = (req.body ?? {}) as Record<string, unknown>;
    try {
      const result = await updateAgoraComment(
        { db, config, hub, resolveAccess, bookId: req.params.bookId!, user, lang, now: getNow },
        req.params.commentId!,
        {
          body: body.body,
          category: body.category,
          resolved: body.resolved,
          mentions: body.mentions,
          sectionKey: body.sectionKey,
          assignedTo: body.assignedTo,
        },
      );
      if (result.assigned) await mailAssignee(req.params.bookId!, user, result.assigned, result.sectionTitle);
      res.json({ comment: result.comment, sectionKey: result.sectionKey, sectionId: result.sectionId });
    } catch (err) {
      handleCommentError(res, err, lang);
    }
  });

  /** Part 3: tell a member a comment is theirs now, once per comment and person in 10 minutes. */
  async function mailAssignee(bookId: string, by: SessionIdentity, a: AgoraAssignment, chapterTitle: string): Promise<void> {
    const key = `${a.commentId}:${a.to}`;
    const now = getNow().getTime();
    const last = assignMailAt.get(key);
    if (last !== undefined && now - last < ASSIGN_MAIL_GAP_MS) return;
    assignMailAt.set(key, now);
    const b = (await db.query<{ title: string; manuscript_id: string }>(
      'select m.title, ab.manuscript_id from agora_books ab join manuscripts m on m.id = ab.manuscript_id where ab.id = $1',
      [bookId],
    )).rows[0];
    if (!b) return;
    const base = String(config.appBaseUrl || '').replace(/\/+$/, '');
    // email-kind: agora-assigned
    await mailer.send(
      buildAgoraAssignedEmail({
        to: a.toEmail,
        assignerName: displayNameFromEmail(by.email) || by.email,
        bookTitle: b.title,
        chapterTitle,
        commentBody: a.body,
        bookUrl: `${base}/studio/?book=${encodeURIComponent(b.manuscript_id)}&comment=${encodeURIComponent(a.commentId)}`,
      }),
    );
  }

  /** DELETE /api/agora/books/:bookId/comments/:commentId — Delete a comment (author or owner only). */
  router.delete('/books/:bookId/comments/:commentId', async (req: Request, res: Response) => {
    const user = await requireUser(req, res);
    if (!user) return;
    const lang = pickAgoraLang(req.header('accept-language'));
    const sectionKey =
      typeof req.query.sectionKey === 'string'
        ? req.query.sectionKey
        : typeof (req.body as { sectionKey?: unknown } | undefined)?.sectionKey === 'string'
          ? ((req.body as { sectionKey: string }).sectionKey)
          : undefined;
    try {
      const result = await deleteAgoraComment(
        { db, config, hub, resolveAccess, bookId: req.params.bookId!, user, lang },
        req.params.commentId!,
        sectionKey,
      );
      res.json(result);
    } catch (err) {
      handleCommentError(res, err, lang);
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
    const lang = pickAgoraLang(req.header('accept-language'));
    if (!config.enabled) {
      res.status(404).type('html').send(renderAgoraInviteLanding({ kind: 'invalid', reason: 'disabled', lang }));
      return;
    }
    const token = req.params.token!;
    const lookup = await lookupAgoraInviteByToken(db, token, getNow(), lang);
    if (lookup.status !== 'valid') {
      res.status(lookup.status === 'not_found' ? 404 : 410).type('html').send(
        renderAgoraInviteLanding({ kind: 'invalid', reason: lookup.status, lang }),
      );
      return;
    }

    const user = await resolveSession(req);
    let paid = false;
    let alreadyMember = false;
    if (user) {
      paid = evaluateAgoraPlan(await resolveAccess(user.id), lang).paid;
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
        invitedEmail: lookup.email,
        role: lookup.role,
        expiresAt: lookup.expiresAt,
        signedIn: Boolean(user),
        userEmail: user?.email,
        paid,
        alreadyMember,
        manuscriptId: lookup.manuscriptId,
        lang,
      }),
    );
  });

  return router;
}
