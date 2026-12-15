/**
 * Agora Part 1 — WebSocket upgrade guard, per-document multiplexed
 * authorization, server keystroke rescue integration, live lifecycle signals,
 * and direct-connection hub (`src/agora/hub.ts`).
 *
 * Security & operational invariants (2026-11-25-agora-design.md + Round 2):
 *  1. Twice-checked upgrade:
 *     - Upgrade checks exact `Origin` header against Beuk's `appBaseUrl` origin
 *       (plus rate limiter & per-user connection cap).
 *     - Document authentication resolves the `beuk_session` cookie through
 *       `resolveSession` (the cookie is the ONLY credential), validates
 *       allowlist + paid plan + membership, and sets `readOnly` per document on
 *       the shared multiplexed socket.
 *  2. Limits:
 *     - `maxPayloadBytes` (default 5 MiB)
 *     - `unauthQueueLimit` (default 32 messages queued prior to auth)
 *     - `maxConnectionsPerUser` (default 12 concurrent sockets per user)
 *  3. Per-document rights on ONE shared socket:
 *     - A single socket may multiplex documents across different books or roles
 *       (e.g., co-author in Book A, viewer in Book B). Every document join &
 *       incoming update checks THAT document's `readOnly` flag independently.
 *  4. Server half of Keystroke Rescue:
 *     - In `handleClientUpdate`, section document updates run through
 *       `applyUpdateWithServerRescue` so unseen cascade-deleted letters are
 *       rescued once on the server and broadcast in the same window.
 *  5. Live lifecycle signals:
 *     - `disconnectUser(userId, bookId?, reason?, notice?)` and
 *       `disconnectBook(bookId, reason?, noticesByUser?)` push any removal notice
 *       and close open sockets immediately on removal / leave / circle close /
 *       book delete / owner account delete, and refuse the next upgrade.
 *     - `updateUserPlanState(userId, plan)` and `refreshConnectedPlanStates()`
 *       flip `readOnly` immediately on open connections when a member lapses
 *       (`paused`), expires trial, or renews (`subscribed`/`grace`).
 *  6. Direct connections (`openDirectConnection`):
 *     - Allows three-way outside writes (MCP / Aris) and owner-only in-place
 *       snapshot restores to mutate live Y.Docs, persist to `agora_docs`, mirror
 *       to `manuscripts.doc`, and broadcast to connected editors.
 */

import type { IncomingMessage } from 'node:http';
import * as Y from 'yjs';
import type { Db } from '../db.js';
import {
  evaluateAgoraPlan,
  isAccountAllowedForAgora,
  resolveAgoraMembership,
  type AccessResolver,
  type MembershipCheck,
} from './access.js';
import { applyUpdateWithServerRescue, type ServerRescueReport } from './rescue.js';
import {
  AgoraDocTooLargeError,
  DebouncedAgoraStore,
  loadAgoraDocState,
  MAX_AGORA_DOC_STATE_BYTES,
  mirrorAgoraToManuscript,
  storeAgoraDocState,
} from './storage.js';
import { agoraT, pickAgoraLang } from './strings.js';
import { spineUpdateCommentRefusal } from './commentIntegrity.js';
import type { DirectConnectionHandle } from './threeWay.js';
import {
  parseAgoraDocName,
  type AgoraConfig,
  type AgoraPlanStatus,
  type AgoraReadOnlyReason,
  type AgoraRemovalNotice,
} from './types.js';

export interface SessionIdentity {
  id: string;
  email: string;
  /** When the session this identity came from expires (ms since the epoch), where the resolver knows it. */
  expiresAt?: number;
  /** M-1: a key to the session this identity came from (the token's hash, never the token), where the resolver knows it. */
  sessionKey?: string;
}

export type CookieSessionResolver = (req: IncomingMessage) => Promise<SessionIdentity | null>;

/**
 * Exact Origin validation for WebSocket upgrade requests.
 * Rejects missing Origin, malformed Origin, or any origin whose protocol + host + port
 * differs from Beuk's configured `appBaseUrl` (unless an explicit preview-only
 * `allowOrigin` callback approves it).
 */
export function verifyUpgradeOrigin(
  req: Pick<IncomingMessage, 'headers'>,
  appBaseUrl: string,
  allowOrigin?: (origin: string, req: Pick<IncomingMessage, 'headers'>) => boolean,
  lang = 'en',
): { ok: true; origin: string } | { ok: false; reason: string } {
  const rawOrigin = req.headers.origin;
  if (typeof rawOrigin !== 'string' || !rawOrigin.trim()) {
    return { ok: false, reason: agoraT('agora.error.originMissing', undefined, lang) };
  }
  let expectedOrigin: string;
  let actualOrigin: string;
  try {
    expectedOrigin = new URL(appBaseUrl).origin;
  } catch {
    return { ok: false, reason: agoraT('agora.error.originConfig', undefined, lang) };
  }
  try {
    actualOrigin = new URL(rawOrigin).origin;
  } catch {
    return { ok: false, reason: agoraT('agora.error.originMalformed', undefined, lang) };
  }
  if (actualOrigin !== expectedOrigin) {
    if (allowOrigin && allowOrigin(actualOrigin, req)) {
      return { ok: true, origin: actualOrigin };
    }
    return {
      ok: false,
      reason: agoraT(
        'agora.error.originMismatch',
        { actual: actualOrigin, expected: expectedOrigin },
        lang,
      ),
    };
  }
  return { ok: true, origin: actualOrigin };
}

export interface CachedBookAuth {
  userId: string;
  email: string;
  bookId: string;
  manuscriptId: string;
  role: MembershipCheck['role'];
  readOnly: boolean;
  readOnlyReason: AgoraReadOnlyReason;
  readOnlyMessage: string | null;
  plan: AgoraPlanStatus;
  /** Membership generation observed when this auth check started. */
  membershipGen: number;
  /** I-5: when the session the auth was made from expires (ms); past it the cached auth counts as absent. */
  sessionExpiresAt?: number;
}

export interface DocumentAuthContext {
  userId: string;
  email: string;
  bookId: string;
  manuscriptId: string;
  docName: string;
  docKind: 'spine' | 'section';
  role: MembershipCheck['role'];
  readOnly: boolean;
  readOnlyReason: AgoraReadOnlyReason;
  readOnlyMessage: string | null;
  plan: AgoraPlanStatus;
}

export type AuthFailureCode =
  | 'flag_off'
  | 'invalid_origin'
  | 'unauthenticated'
  | 'not_allowed'
  | 'invalid_doc_name'
  | 'not_found'
  | 'not_member'
  | 'removed'
  | 'not_paid'
  | 'connection_cap'
  /** M-3: the membership changed under every check; come back and authenticate afresh (never terminal). */
  | 'auth_retry';

export class AgoraAuthError extends Error {
  readonly code: AuthFailureCode;
  readonly status: number;
  readonly removal?: AgoraRemovalNotice;
  constructor(code: AuthFailureCode, status: number, message: string, removal?: AgoraRemovalNotice) {
    super(message);
    this.name = 'AgoraAuthError';
    this.code = code;
    this.status = status;
    this.removal = removal;
  }
}

export interface ManagedConnection {
  id: string;
  userId: string;
  email: string;
  /** M-1: the session the socket was opened with (SessionIdentity.sessionKey). */
  sessionKey?: string;
  /** Per-document auth contexts multiplexed on this single socket. */
  documents: Map<string, DocumentAuthContext>;
  /** Per-book cached auth contexts shared across all chapters of that book on this socket. */
  bookAuths: Map<string, CachedBookAuth>;
  /** In-flight per-book auth promises so concurrent chapters share ONE DB auth check per book. */
  pendingBookAuths: Map<string, Promise<CachedBookAuth>>;
  /** Number of messages queued per pending book before that book's auth finishes. */
  pendingBookQueues: Map<string, number>;
  /** Total number of messages currently queued prior to book authentication finishing. */
  unauthQueued: number;
  closed: boolean;
  closeReason?: string;
  /** I-5: fires when this socket's session expires (armed when a book's auth is cached); cleared on close. */
  sessionTimer?: ReturnType<typeof setTimeout>;
  /** Transport hook invoked to close the underlying socket (code 4401/4403/4408/etc.). */
  close: (code?: number, reason?: string) => void;
  /** Transport hook invoked when a server-side update should be pushed. */
  sendUpdate?: (docName: string, update: Uint8Array) => void;
  /** Transport hook invoked when a plan/role readOnly change should be pushed. */
  sendStatus?: (
    docName: string,
    payload: { readOnly: boolean; readOnlyReason: AgoraReadOnlyReason; reason: string | null },
  ) => void;
  /** Transport hook invoked right before closing a socket on removal / circle close / deletion. */
  sendRemoved?: (
    docName: string,
    payload: { code: string; message: string; removal?: AgoraRemovalNotice },
  ) => void;
}

export interface AgoraServerDeps {
  db: Db;
  config: AgoraConfig;
  resolveSession: CookieSessionResolver;
  resolveAccess: AccessResolver;
  /** Optional rate-limiter check run on WebSocket upgrade before accepting. */
  checkUpgradeRateLimit?: (req: IncomingMessage) => Promise<boolean> | boolean;
  /** Optional preview-only Origin override (never set in production). */
  allowOrigin?: (origin: string, req: Pick<IncomingMessage, 'headers'>) => boolean;
  /** M-1: whether the session with this key is still live (closeEndedSessions); without it, every socket closes. */
  sessionAlive?: (sessionKey: string) => Promise<boolean>;
}

export interface AgoraHub {
  readonly config: AgoraConfig;
  readonly store: DebouncedAgoraStore;
  /** Live Y.Docs currently held in memory, keyed by `docName`. */
  readonly docs: ReadonlyMap<string, Y.Doc>;
  /** Active connections by connection ID. */
  readonly connections: ReadonlyMap<string, ManagedConnection>;

  /** Check HTTP upgrade headers (flag, Origin, rate limit, cookie presence). */
  checkUpgrade(req: IncomingMessage): Promise<
    | { ok: true; user: SessionIdentity }
    | { ok: false; status: number; code: AuthFailureCode; reason: string }
  >;

  /** Register a newly upgraded multiplexed socket (enforces per-user connection cap). */
  registerConnection(
    user: SessionIdentity,
    hooks: {
      close: (code?: number, reason?: string) => void;
      sendUpdate?: (docName: string, update: Uint8Array) => void;
      sendStatus?: (
        docName: string,
        payload: { readOnly: boolean; readOnlyReason: AgoraReadOnlyReason; reason: string | null },
      ) => void;
      sendRemoved?: (
        docName: string,
        payload: { code: string; message: string; removal?: AgoraRemovalNotice },
      ) => void;
    },
  ): ManagedConnection;

  /** Unregister a closed socket. */
  unregisterConnection(connId: string): void;

  /** Authenticate one document on a (possibly multiplexed) connection. */
  authenticateDocument(
    req: IncomingMessage,
    docName: string,
    conn?: ManagedConnection,
  ): Promise<DocumentAuthContext>;

  /** Enforce per-book unauth queue limit and pending-book cap on a connection. */
  recordUnauthMessage(conn: ManagedConnection, bookId?: string): void;

  /** Load (or return live) Y.Doc for `docName` from `agora_docs`. */
  loadDocument(docName: string): Promise<Y.Doc>;

  /**
   * Apply a raw client Yjs update for `docName` on `conn`:
   *  - enforces `maxPayloadBytes`,
   *  - enforces THAT document's `readOnly` right on the shared socket,
   *  - runs `applyUpdateWithServerRescue` for section bodies,
   *  - broadcasts the resulting update to other connected clients,
   *  - persists immediately (when `flushImmediately` is true) or schedules debounced persistence + JSON mirror.
   */
  handleClientUpdate(
    conn: ManagedConnection,
    docName: string,
    rawUpdate: Uint8Array,
    opts?: { flushImmediately?: boolean },
  ): Promise<
    | { accepted: true; rescue: ServerRescueReport | null }
    | { accepted: false; reason: string; code?: string }
  >;

  /** Persist a document immediately and refresh the JSON mirror in `manuscripts.doc`. */
  storeDocumentNow(docName: string): Promise<void>;

  /** Return all currently loaded live Y.Docs for a given Agora book ID. */
  getLiveDocsForBook(bookId: string): ReadonlyMap<string, Y.Doc>;

  /**
   * Bump the membership generation for `bookId` (and optionally `userId`) and evict
   * cached & in-flight per-book auth entries on open connections so role changes and
   * removals immediately take effect and never get poisoned by stale in-flight checks.
   */
  invalidateMemberAuth(bookId: string, userId?: string): void;

  /**
   * M-1: close the sockets of `userId` whose session has ended (signed out, revoked, reset), and only those; a socket
   * whose session is still live stays open. Answers how many closed.
   */
  closeEndedSessions(userId: string): Promise<number>;

  /**
   * Close open connections for `userId` immediately (optionally scoped to one `bookId`).
   * Used when a member is removed, leaves, signs out, or their account is deleted.
   */
  disconnectUser(
    userId: string,
    bookId?: string,
    reason?: string,
    notice?: AgoraRemovalNotice,
  ): number;

  /**
   * Close EVERY open connection touching `bookId` and evict its live Y.Docs from memory.
   * Used when a circle is closed, a book is deleted, or the owner deletes their account.
   */
  disconnectBook(
    bookId: string,
    reason?: string,
    noticesByUser?: ReadonlyMap<string, AgoraRemovalNotice>,
  ): number;

  /**
   * Update `readOnly` immediately across every open connection for `userId`
   * when their subscription lapses (`paused`) or renews (`subscribed`/`grace`).
   */
  updateUserPlanState(userId: string, plan: AgoraPlanStatus): number;

  /**
   * Re-check `resolveAccess` for every currently connected user and push any
   * plan-state transition (e.g. trial expiry or subscription pause) live.
   */
  refreshConnectedPlanStates(): Promise<number>;

  /**
   * Open a direct server-side handle to a live Y.Doc for three-way outside writes
   * (MCP / Aris) and owner-only in-place snapshot restores.
   */
  openDirectConnection(
    docName: string,
    context?: Record<string, unknown>,
  ): Promise<DirectConnectionHandle>;

  /** Flush all debounced writes and tear down live state cleanly. */
  shutdown(): Promise<void>;
}

let nextConnSeq = 1;

export function createAgoraHub(deps: AgoraServerDeps): AgoraHub {
  const { db, config, resolveSession, resolveAccess, checkUpgradeRateLimit, allowOrigin, sessionAlive } = deps;
  const liveDocs = new Map<string, Y.Doc>();
  const docStateBytes = new Map<string, number>();
  const connections = new Map<string, ManagedConnection>();
  let membershipGenSeq = 0;
  const bookMembershipGen = new Map<string, number>();
  const memberBookMembershipGen = new Map<string, number>();

  const currentMembershipGen = (bookId: string, userId: string): number =>
    Math.max(bookMembershipGen.get(bookId) ?? 0, memberBookMembershipGen.get(`${bookId}:${userId}`) ?? 0);

  const invalidateMemberAuth: AgoraHub['invalidateMemberAuth'] = (bookId, userId) => {
    const nextGen = ++membershipGenSeq;
    if (userId) {
      memberBookMembershipGen.set(`${bookId}:${userId}`, nextGen);
    } else {
      bookMembershipGen.set(bookId, nextGen);
    }
    for (const c of connections.values()) {
      if (c.closed) continue;
      if (userId && c.userId !== userId) continue;
      c.bookAuths.delete(bookId);
      c.pendingBookAuths.delete(bookId);
    }
  };

  const getLiveDocsForBook = (bookId: string): ReadonlyMap<string, Y.Doc> => {
    const prefix = `book/${bookId}/`;
    const subset = new Map<string, Y.Doc>();
    for (const [name, doc] of liveDocs) {
      if (name.startsWith(prefix)) subset.set(name, doc);
    }
    return subset;
  };

  const store = new DebouncedAgoraStore(db, config.storeDebounceMs, getLiveDocsForBook);

  const countUserConnections = (userId: string): number => {
    let n = 0;
    for (const c of connections.values()) {
      if (!c.closed && c.userId === userId) n++;
    }
    return n;
  };

  const checkUpgrade: AgoraHub['checkUpgrade'] = async (req) => {
    const lang = pickAgoraLang(req.headers['accept-language']);
    if (!config.enabled) {
      return { ok: false, status: 404, code: 'flag_off', reason: agoraT('agora.error.notEnabled', undefined, lang) };
    }
    const originCheck = verifyUpgradeOrigin(req, config.appBaseUrl, allowOrigin, lang);
    if (!originCheck.ok) {
      return { ok: false, status: 403, code: 'invalid_origin', reason: originCheck.reason };
    }
    if (checkUpgradeRateLimit) {
      const allowed = await checkUpgradeRateLimit(req);
      if (!allowed) {
        return {
          ok: false,
          status: 429,
          code: 'connection_cap',
          reason: agoraT('agora.error.tooManyUpgrades', undefined, lang),
        };
      }
    }
    const user = await resolveSession(req);
    if (!user) {
      return {
        ok: false,
        status: 401,
        code: 'unauthenticated',
        reason: agoraT('agora.error.signInRequired', undefined, lang),
      };
    }
    if (!isAccountAllowedForAgora(config, user.id)) {
      return {
        ok: false,
        status: 403,
        code: 'not_allowed',
        reason: agoraT('agora.error.notAllowed', undefined, lang),
      };
    }
    if (countUserConnections(user.id) >= config.maxConnectionsPerUser) {
      return {
        ok: false,
        status: 429,
        code: 'connection_cap',
        reason: agoraT('agora.error.connectionLimit', { max: config.maxConnectionsPerUser }, lang),
      };
    }
    return { ok: true, user };
  };

  /* I-5: a socket's session ends at its expiry, even for chapters it already has open. Sessions do not slide (a use
     moves only last_seen_at), so the expiry cached with a book's auth is exact. At it the socket closes as signed
     out, as a sign-out does; an edit that arrives first is refused. One timer per socket: every book on it shares
     the session. setTimeout cannot wait past 2^31-1 ms, so a longer wait is taken in steps. */
  const MAX_TIMER_MS = 2_147_483_647;
  const sessionExpired = (conn: ManagedConnection): boolean => {
    const now = Date.now();
    for (const a of conn.bookAuths.values()) {
      if (a.sessionExpiresAt !== undefined && now >= a.sessionExpiresAt) return true;
    }
    return false;
  };
  const endExpiredSession = (conn: ManagedConnection): void => {
    if (conn.closed) return;
    conn.bookAuths.clear();
    conn.pendingBookAuths.clear();
    conn.documents.clear();
    conn.close(4401, 'signed_out');
  };
  const armSessionExpiry = (conn: ManagedConnection, expiresAt: number): void => {
    if (conn.closed || conn.sessionTimer !== undefined) return;
    const fire = (): void => {
      conn.sessionTimer = undefined;
      if (conn.closed) return;
      const left = expiresAt - Date.now();
      if (left > 0) {
        conn.sessionTimer = setTimeout(fire, Math.min(left, MAX_TIMER_MS));
        conn.sessionTimer.unref?.();
        return;
      }
      endExpiredSession(conn);
    };
    conn.sessionTimer = setTimeout(fire, Math.min(Math.max(0, expiresAt - Date.now()), MAX_TIMER_MS));
    conn.sessionTimer.unref?.();
  };
  const disarmSessionExpiry = (conn: ManagedConnection): void => {
    if (conn.sessionTimer !== undefined) clearTimeout(conn.sessionTimer);
    conn.sessionTimer = undefined;
  };

  const registerConnection: AgoraHub['registerConnection'] = (user, hooks) => {
    if (countUserConnections(user.id) >= config.maxConnectionsPerUser) {
      throw new AgoraAuthError(
        'connection_cap',
        429,
        agoraT('agora.error.connectionLimit', { max: config.maxConnectionsPerUser }),
      );
    }
    const id = `agora-conn-${nextConnSeq++}`;
    const conn: ManagedConnection = {
      id,
      userId: user.id,
      email: user.email,
      ...(user.sessionKey !== undefined ? { sessionKey: user.sessionKey } : {}),
      documents: new Map(),
      bookAuths: new Map(),
      pendingBookAuths: new Map(),
      pendingBookQueues: new Map(),
      unauthQueued: 0,
      closed: false,
      close: (code = 1000, reason = '') => {
        if (conn.closed) return;
        conn.closed = true;
        conn.closeReason = reason;
        disarmSessionExpiry(conn);
        conn.pendingBookAuths.clear();
        conn.pendingBookQueues.clear();
        conn.unauthQueued = 0;
        connections.delete(id);
        hooks.close(code, reason);
      },
      sendUpdate: hooks.sendUpdate,
      sendStatus: hooks.sendStatus,
      sendRemoved: hooks.sendRemoved,
    };
    connections.set(id, conn);
    return conn;
  };

  const unregisterConnection: AgoraHub['unregisterConnection'] = (connId) => {
    const conn = connections.get(connId);
    if (conn) {
      conn.closed = true;
      disarmSessionExpiry(conn);
      conn.bookAuths.clear();
      conn.pendingBookAuths.clear();
      conn.pendingBookQueues.clear();
      conn.unauthQueued = 0;
      connections.delete(connId);
    }
  };

  const buildDocumentAuthContext = (
    bookAuth: CachedBookAuth,
    parsed: { docName: string; kind: 'spine' | 'section' },
  ): DocumentAuthContext => ({
    userId: bookAuth.userId,
    email: bookAuth.email,
    bookId: bookAuth.bookId,
    manuscriptId: bookAuth.manuscriptId,
    docName: parsed.docName,
    docKind: parsed.kind,
    role: bookAuth.role,
    readOnly: bookAuth.readOnly,
    readOnlyReason: bookAuth.readOnlyReason,
    readOnlyMessage: bookAuth.readOnlyMessage,
    plan: bookAuth.plan,
  });

  const authenticateDocument: AgoraHub['authenticateDocument'] = async (req, docName, conn) => {
    const lang = pickAgoraLang(req.headers['accept-language']);
    if (!config.enabled) {
      throw new AgoraAuthError('flag_off', 404, agoraT('agora.error.notEnabled', undefined, lang));
    }
    const originCheck = verifyUpgradeOrigin(req, config.appBaseUrl, allowOrigin, lang);
    if (!originCheck.ok) {
      throw new AgoraAuthError('invalid_origin', 403, originCheck.reason);
    }
    const parsed = parseAgoraDocName(docName);
    if (!parsed) {
      throw new AgoraAuthError('invalid_doc_name', 400, agoraT('agora.error.invalidDocName', undefined, lang));
    }

    for (let attempt = 0; attempt < 3; attempt++) {
      if (conn) {
        const cached = conn.bookAuths.get(parsed.bookId);
        if (cached) {
          const sessionLive = cached.sessionExpiresAt === undefined || Date.now() < cached.sessionExpiresAt;
          if (sessionLive && cached.membershipGen === currentMembershipGen(parsed.bookId, cached.userId)) {
            const ctx = buildDocumentAuthContext(cached, parsed);
            if (!conn.closed) conn.documents.set(parsed.docName, ctx);
            return ctx;
          }
          conn.bookAuths.delete(parsed.bookId);
        }
      }

      let pending = conn?.pendingBookAuths.get(parsed.bookId);
      if (!pending) {
        let settled = false;
        let myPending!: Promise<CachedBookAuth>;
        const runBookAuth = async (): Promise<CachedBookAuth> => {
          try {
            const user = await resolveSession(req);
            if (!user) {
              throw new AgoraAuthError('unauthenticated', 401, agoraT('agora.error.signInRequired', undefined, lang));
            }
            if (!isAccountAllowedForAgora(config, user.id)) {
              throw new AgoraAuthError('not_allowed', 403, agoraT('agora.error.notAllowed', undefined, lang));
            }
            const startGen = currentMembershipGen(parsed.bookId, user.id);
            const resolved = await resolveAgoraMembership(db, config, resolveAccess, parsed.bookId, user.id, lang);
            if (!resolved.ok) {
              throw new AgoraAuthError(resolved.code, resolved.status, resolved.reason, resolved.removal);
            }
            const bookAuth: CachedBookAuth = {
              userId: user.id,
              email: user.email,
              bookId: parsed.bookId,
              manuscriptId: resolved.membership.manuscriptId,
              role: resolved.membership.role,
              readOnly: resolved.membership.readOnly,
              readOnlyReason: resolved.membership.readOnlyReason,
              readOnlyMessage: resolved.membership.readOnlyMessage,
              plan: resolved.membership.plan,
              membershipGen: startGen,
              ...(user.expiresAt !== undefined ? { sessionExpiresAt: user.expiresAt } : {}),
            };
            // Only cache if membership generation has NOT changed while this DB check was in flight.
            const endGen = currentMembershipGen(parsed.bookId, user.id);
            if (conn && !conn.closed && endGen === startGen) {
              conn.bookAuths.set(parsed.bookId, bookAuth);
              if (bookAuth.sessionExpiresAt !== undefined) armSessionExpiry(conn, bookAuth.sessionExpiresAt);
            }
            return bookAuth;
          } finally {
            settled = true;
            if (conn) {
              const current = conn.pendingBookAuths.get(parsed.bookId);
              if (current === myPending) {
                conn.pendingBookAuths.delete(parsed.bookId);
              }
              // M-4 (round-5 review): an auth a membership change dropped (invalidateMemberAuth) leaves the book's queue
              // count to the auth that replaced it; it clears the count only if it is still the book's auth, or none is
              // pending (nothing leaks)
              if (current === myPending || current === undefined) {
                const queuedForBook = conn.pendingBookQueues.get(parsed.bookId) ?? 0;
                conn.pendingBookQueues.delete(parsed.bookId);
                conn.unauthQueued = Math.max(0, conn.unauthQueued - queuedForBook);
              }
            }
          }
        };

        myPending = runBookAuth();
        pending = myPending;
        if (conn && !settled) {
          conn.pendingBookAuths.set(parsed.bookId, pending);
        }
      }

      const bookAuth = await pending;
      // If membership changed while the auth check was in flight, discard the stale result and re-check.
      if (currentMembershipGen(parsed.bookId, bookAuth.userId) !== bookAuth.membershipGen) {
        conn?.bookAuths.delete(parsed.bookId);
        continue;
      }

      const ctx = buildDocumentAuthContext(bookAuth, parsed);
      if (conn && !conn.closed) {
        conn.documents.set(parsed.docName, ctx);
      }
      return ctx;
    }

    // M-3 (round-5 review): the membership changed under each of three checks. That is not a removal (not_member
    // becomes the studio's terminal "removed"): the socket is asked to come back and authenticate afresh.
    throw new AgoraAuthError('auth_retry', 503, agoraT('agora.error.authFailed', undefined, lang));
  };

  const recordUnauthMessage: AgoraHub['recordUnauthMessage'] = (conn, bookId = '__socket__') => {
    if (bookId !== '__socket__' && conn.bookAuths.has(bookId)) {
      return;
    }
    if (!conn.pendingBookQueues.has(bookId) && conn.pendingBookQueues.size >= config.maxPendingAuthBooks) {
      const msg = agoraT('agora.error.unauthQueueLimit');
      conn.close(4408, msg);
      throw new AgoraAuthError('connection_cap', 429, msg);
    }
    const next = (conn.pendingBookQueues.get(bookId) ?? 0) + 1;
    conn.pendingBookQueues.set(bookId, next);
    conn.unauthQueued++;
    if (next > config.unauthQueueLimit) {
      const msg = agoraT('agora.error.unauthQueueLimit');
      conn.close(4408, msg);
      throw new AgoraAuthError('connection_cap', 429, msg);
    }
  };

  const loadDocument: AgoraHub['loadDocument'] = async (docName) => {
    const existing = liveDocs.get(docName);
    if (existing) return existing;

    const parsed = parseAgoraDocName(docName);
    if (!parsed) {
      throw new AgoraAuthError('invalid_doc_name', 400, agoraT('agora.error.invalidDocName'));
    }
    const doc = new Y.Doc();
    const state = await loadAgoraDocState(db, parsed.bookId, parsed.docName);
    if (state && state.byteLength > 0) {
      Y.applyUpdate(doc, state, 'agora:load');
    }
    liveDocs.set(parsed.docName, doc);
    docStateBytes.set(parsed.docName, state?.byteLength ?? 0);
    return doc;
  };

  const broadcastUpdate = (docName: string, update: Uint8Array, excludeConnId?: string): void => {
    if (update.byteLength === 0) return;
    for (const c of connections.values()) {
      if (c.closed || c.id === excludeConnId) continue;
      if (c.documents.has(docName)) {
        c.sendUpdate?.(docName, update);
      }
    }
  };

  const storeDocumentNow: AgoraHub['storeDocumentNow'] = async (docName) => {
    const parsed = parseAgoraDocName(docName);
    const doc = liveDocs.get(docName);
    if (!parsed || !doc) return;
    const state = Y.encodeStateAsUpdate(doc);
    docStateBytes.set(docName, state.byteLength);
    await store.storeNow(parsed.bookId, parsed.docName, state);
  };

  /** I-3: a live doc that holds what cannot be stored is dropped, and every socket on it closed (the sender last, after
   *  its refusal is answered): the next load comes from the stored state, and each client resends its own edits. */
  const dropUnstorableDoc = (docName: string, sender: { id: string }): void => {
    console.error(`[agora] ${docName}: a state past the storage cap reached the live doc; dropping it`);
    liveDocs.delete(docName);
    docStateBytes.delete(docName);
    for (const c of [...connections.values()]) {
      if (c.closed || c.id === sender.id || !c.documents.has(docName)) continue;
      c.close(1011, agoraT('agora.error.docTooLarge'));
    }
    const s = connections.get(sender.id);
    if (s && !s.closed) setTimeout(() => s.close(1011, agoraT('agora.error.docTooLarge')), 0);
  };

  const handleClientUpdate: AgoraHub['handleClientUpdate'] = async (conn, docName, rawUpdate, opts) => {
    if (conn.closed) {
      return { accepted: false, reason: agoraT('agora.error.connectionClosed') };
    }
    if (sessionExpired(conn)) {
      endExpiredSession(conn); // I-5: the session ended; the edit is not taken
      return { accepted: false, reason: agoraT('agora.error.connectionClosed') };
    }
    if (rawUpdate.byteLength > config.maxPayloadBytes) {
      const msg = agoraT('agora.error.payloadTooLarge');
      conn.close(1009, msg);
      return { accepted: false, code: 'payload_too_large', reason: msg };
    }
    const ctx = conn.documents.get(docName);
    if (!ctx) {
      return { accepted: false, reason: agoraT('agora.error.docNotAuthed') };
    }
    if (ctx.readOnly) {
      return {
        accepted: false,
        reason: ctx.readOnlyMessage ?? agoraT('agora.error.readOnlyDoc'),
      };
    }

    const doc = await loadDocument(docName);

    // C-1: comments go through the server (comments.ts) for every role; a spine update may not add, delete or change
    // one beyond what an honest client's own edits do (commentIntegrity.ts). Chapter text is in section docs, so typing
    // never pays for this copy.
    if (ctx.docKind === 'spine') {
      const refused = spineUpdateCommentRefusal(doc, rawUpdate);
      if (refused) {
        console.warn(`[agora] refused a spine update from ${conn.id}: it ${refused}`);
        return { accepted: false, code: 'write_refused', reason: agoraT('agora.error.commentViaServer') };
      }
    }

    const knownBytes = docStateBytes.get(docName);
    const PROBE_MARGIN_BYTES = 131_072; // 128 KiB headroom before probing
    const needsPreProbe =
      knownBytes === undefined || knownBytes + rawUpdate.byteLength > MAX_AGORA_DOC_STATE_BYTES - PROBE_MARGIN_BYTES;

    // Only encode the whole doc and probe on a disposable Y.Doc when the incoming update could
    // push this document near the 5 MiB persisted-state cap. Normal edits skip the redundant
    // pre-encode, and cap rejections leave the live Y.Doc completely untouched (never destroyed).
    // I-3 (round-5 review): the probe is the size gate. It ran only when the exact state plus the update came within
    // 64 KiB of the cap, so an update that grew the state by more than its own bytes (a server rescue adds letters) or
    // one measured against a stale record was applied, refused, and kept. Now every update that may cross the margin
    // is tried on a copy first, and the record is exact at every write (openDirectConnection.transact included).
    if (needsPreProbe) {
      const beforeState = Y.encodeStateAsUpdate(doc);
      docStateBytes.set(docName, beforeState.byteLength);
      {
        const probe = new Y.Doc();
        try {
          if (beforeState.byteLength > 0) Y.applyUpdate(probe, beforeState, 'agora:probe');
          if (ctx.docKind === 'section') {
            applyUpdateWithServerRescue(probe, rawUpdate, `agora:probe:${conn.id}`);
          } else {
            Y.applyUpdate(probe, rawUpdate, `agora:probe:${conn.id}`);
          }
          const probeState = Y.encodeStateAsUpdate(probe);
          if (probeState.byteLength > MAX_AGORA_DOC_STATE_BYTES) {
            return {
              accepted: false,
              code: 'doc_too_large',
              reason: agoraT('agora.error.docTooLarge'),
            };
          }
        } finally {
          probe.destroy();
        }
      }
    }

    const beforeSV = Y.encodeStateVector(doc);
    let rescue: ServerRescueReport | null = null;
    if (ctx.docKind === 'section') {
      rescue = applyUpdateWithServerRescue(doc, rawUpdate, `agora:client:${conn.id}`);
    } else {
      Y.applyUpdate(doc, rawUpdate, `agora:client:${conn.id}`);
    }

    const fullState = Y.encodeStateAsUpdate(doc);
    docStateBytes.set(docName, fullState.byteLength);
    if (fullState.byteLength > MAX_AGORA_DOC_STATE_BYTES) {
      // I-3: past the probe, this is an internal error: the live doc now holds a state that cannot be stored and the
      // update cannot be taken back out of it. Nothing is broadcast; the doc is dropped and every socket on it closed,
      // so the next load comes from the stored state and each client resends what it has.
      dropUnstorableDoc(docName, conn);
      return {
        accepted: false,
        code: 'doc_too_large',
        reason: agoraT('agora.error.docTooLarge'),
      };
    }

    const diffForOthers = Y.encodeStateAsUpdate(doc, beforeSV);

    if (opts?.flushImmediately) {
      try {
        await store.storeNow(ctx.bookId, docName, fullState, { mirrorImmediately: false });
      } catch (err) {
        if (err instanceof AgoraDocTooLargeError) {
          dropUnstorableDoc(docName, conn); // I-3, as above
          return {
            accepted: false,
            code: 'doc_too_large',
            reason: agoraT('agora.error.docTooLarge'),
          };
        }
        throw err;
      }
    } else {
      store.scheduleStore(ctx.bookId, docName, fullState);
    }

    // Broadcast server's merged diff (including any server-rescued letters) only after
    // persistence succeeds or is scheduled within the size limit.
    broadcastUpdate(docName, diffForOthers, rescue && rescue.rescued > 0 ? undefined : conn.id);

    return { accepted: true, rescue };
  };

  const closeEndedSessions: AgoraHub['closeEndedSessions'] = async (userId) => {
    let closed = 0;
    for (const c of [...connections.values()]) {
      if (c.closed || c.userId !== userId) continue;
      let alive = false;
      if (c.sessionKey !== undefined && sessionAlive) {
        try {
          alive = await sessionAlive(c.sessionKey);
        } catch {
          alive = false; // a check that fails closes the socket, as before M-1
        }
      }
      if (alive || c.closed) continue;
      c.bookAuths.clear();
      c.pendingBookAuths.clear();
      c.documents.clear();
      c.close(4401, 'signed_out');
      closed++;
    }
    return closed;
  };

  const disconnectUser: AgoraHub['disconnectUser'] = (
    userId,
    bookId,
    reason = agoraT('agora.close.removed'),
    notice,
  ) => {
    if (bookId) {
      invalidateMemberAuth(bookId, userId);
    }
    let affected = 0;
    const closeCode = !bookId && reason === 'signed_out' ? 4401 : 4403;
    for (const c of [...connections.values()]) {
      if (c.closed || c.userId !== userId) continue;
      if (!bookId) {
        c.bookAuths.clear();
        c.pendingBookAuths.clear();
        c.documents.clear();
        if (notice) {
          const firstDoc = `book/${notice.agoraBookId}/spine`;
          c.sendRemoved?.(firstDoc, { code: 'removed', message: notice.headline || reason, removal: notice });
        }
        c.close(closeCode, reason);
        affected++;
        continue;
      }
      let matchedDocName: string | null = null;
      for (const [docName, docCtx] of c.documents) {
        if (docCtx.bookId === bookId) {
          matchedDocName = docName;
          break;
        }
      }
      const touchesBook =
        matchedDocName !== null || c.bookAuths.has(bookId) || c.pendingBookAuths.has(bookId);
      if (touchesBook) {
        c.bookAuths.delete(bookId);
        c.pendingBookAuths.delete(bookId);
        c.pendingBookQueues.delete(bookId);
        if (notice) {
          c.sendRemoved?.(matchedDocName ?? `book/${bookId}/spine`, {
            code: 'removed',
            message: notice.headline || reason,
            removal: notice,
          });
        }
        // Close the connection immediately so the removed user cannot keep reading or writing.
        c.close(4403, reason);
        affected++;
      }
    }
    return affected;
  };

  const disconnectBook: AgoraHub['disconnectBook'] = (
    bookId,
    reason = 'circle_closed',
    noticesByUser,
  ) => {
    invalidateMemberAuth(bookId);
    store.cancelBook(bookId);
    let affected = 0;
    for (const c of [...connections.values()]) {
      if (c.closed) continue;
      let matchedDocName: string | null = null;
      for (const [docName, docCtx] of c.documents) {
        if (docCtx.bookId === bookId) {
          matchedDocName = docName;
          break;
        }
      }
      const touchesBook =
        matchedDocName !== null || c.bookAuths.has(bookId) || c.pendingBookAuths.has(bookId);
      if (!touchesBook) continue;
      c.bookAuths.delete(bookId);
      c.pendingBookAuths.delete(bookId);
      c.pendingBookQueues.delete(bookId);
      const notice = noticesByUser?.get(c.userId);
      if (notice) {
        c.sendRemoved?.(matchedDocName ?? `book/${bookId}/spine`, {
          code: 'removed',
          message: notice.headline || reason,
          removal: notice,
        });
      }
      c.close(4403, reason);
      affected++;
    }
    const prefix = `book/${bookId}/`;
    for (const name of [...liveDocs.keys()]) {
      if (name.startsWith(prefix)) {
        liveDocs.delete(name);
        docStateBytes.delete(name);
      }
    }
    return affected;
  };

  const updateUserPlanState: AgoraHub['updateUserPlanState'] = (userId, plan) => {
    let updated = 0;
    for (const c of connections.values()) {
      if (c.closed || c.userId !== userId) continue;
      for (const bookAuth of c.bookAuths.values()) {
        const canRoleWrite = bookAuth.role === 'owner' || bookAuth.role === 'co_author';
        bookAuth.readOnly = !canRoleWrite || !plan.paid;
        bookAuth.readOnlyReason = !plan.paid
          ? 'plan_lapsed'
          : !canRoleWrite
            ? bookAuth.role === 'reviewer'
              ? 'reviewer'
              : 'viewer'
            : null;
        bookAuth.readOnlyMessage = !plan.paid
          ? plan.reason
          : !canRoleWrite
            ? bookAuth.role === 'reviewer'
              ? agoraT('agora.reviewerReadOnly')
              : agoraT('agora.viewerReadOnly')
            : null;
        bookAuth.plan = plan;
      }
      for (const [docName, ctx] of c.documents) {
        const canRoleWrite = ctx.role === 'owner' || ctx.role === 'co_author';
        const nextReadOnly = !canRoleWrite || !plan.paid;
        const nextReason: AgoraReadOnlyReason = !plan.paid
          ? 'plan_lapsed'
          : !canRoleWrite
            ? ctx.role === 'reviewer'
              ? 'reviewer'
              : 'viewer'
            : null;
        const nextMessage = !plan.paid
          ? plan.reason
          : !canRoleWrite
            ? ctx.role === 'reviewer'
              ? agoraT('agora.reviewerReadOnly')
              : agoraT('agora.viewerReadOnly')
            : null;
        if (
          ctx.readOnly !== nextReadOnly ||
          ctx.readOnlyReason !== nextReason ||
          ctx.readOnlyMessage !== nextMessage
        ) {
          ctx.readOnly = nextReadOnly;
          ctx.readOnlyReason = nextReason;
          ctx.readOnlyMessage = nextMessage;
          ctx.plan = plan;
          c.sendStatus?.(docName, {
            readOnly: nextReadOnly,
            readOnlyReason: nextReason,
            reason: nextMessage,
          });
          updated++;
        }
      }
    }
    return updated;
  };

  const refreshConnectedPlanStates: AgoraHub['refreshConnectedPlanStates'] = async () => {
    const userIds = new Set<string>();
    for (const c of connections.values()) {
      if (!c.closed && (c.documents.size > 0 || c.bookAuths.size > 0)) userIds.add(c.userId);
    }
    let updated = 0;
    for (const userId of userIds) {
      try {
        const plan = evaluateAgoraPlan(await resolveAccess(userId));
        updated += updateUserPlanState(userId, plan);
      } catch (err) {
        console.error('[agora] plan state refresh failed', { userId, err });
      }
    }
    return updated;
  };

  const openDirectConnection: AgoraHub['openDirectConnection'] = async (docName, _context) => {
    const parsed = parseAgoraDocName(docName);
    if (!parsed) {
      throw new AgoraAuthError('invalid_doc_name', 400, agoraT('agora.error.invalidDocName'));
    }
    const doc = await loadDocument(docName);
    let dirty = false;

    return {
      document: doc,
      transact: async (fn) => {
        const beforeSV = Y.encodeStateVector(doc);
        doc.transact(() => fn(doc), 'agora:direct');
        const diff = Y.encodeStateAsUpdate(doc, beforeSV);
        if (diff.byteLength > 2) {
          dirty = true;
          // I-3: the size record is exact at every write, not only at disconnect (a restore awaits between the two)
          docStateBytes.set(parsed.docName, Y.encodeStateAsUpdate(doc).byteLength);
          broadcastUpdate(docName, diff);
        }
      },
      disconnect: async () => {
        if (dirty) {
          const fullState = Y.encodeStateAsUpdate(doc);
          docStateBytes.set(parsed.docName, fullState.byteLength);
          await storeAgoraDocState(db, parsed.bookId, parsed.docName, fullState);
          await mirrorAgoraToManuscript(db, parsed.bookId, getLiveDocsForBook(parsed.bookId));
        }
      },
    };
  };

  const shutdown: AgoraHub['shutdown'] = async () => {
    const reason = agoraT('agora.close.shutdown');
    for (const c of [...connections.values()]) {
      c.close(1001, reason);
    }
    await store.flushAll();
    liveDocs.clear();
    docStateBytes.clear();
  };

  return {
    config,
    store,
    docs: liveDocs,
    connections,
    checkUpgrade,
    registerConnection,
    unregisterConnection,
    authenticateDocument,
    recordUnauthMessage,
    loadDocument,
    handleClientUpdate,
    storeDocumentNow,
    getLiveDocsForBook,
    invalidateMemberAuth,
    closeEndedSessions,
    disconnectUser,
    disconnectBook,
    updateUserPlanState,
    refreshConnectedPlanStates,
    openDirectConnection,
    shutdown,
  };
}
