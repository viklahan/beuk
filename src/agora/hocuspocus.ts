/**
 * Agora Part 1 — WebSocket upgrade guard, Hocuspocus 4.8.0 hooks, per-document
 * multiplexed authorization, server keystroke rescue integration, and direct
 * connection hub.
 *
 * Security & operational invariants (2026-11-25-agora-design.md):
 *  1. Twice-checked upgrade:
 *     - Upgrade checks exact `Origin` header against Beuk's `appBaseUrl` origin
 *       (plus rate limiter & per-user connection cap).
 *     - `onAuthenticate` resolves the `beuk_session` cookie through `sessionUser`
 *       (the Hocuspocus provider token is a non-secret placeholder; the cookie is
 *       the ONLY credential), validates allowlist + paid plan + membership, and
 *       sets `readOnly` per document on the shared multiplexed socket.
 *  2. Limits:
 *     - `maxPayload` (default 5 MiB)
 *     - `unauthQueueLimit` (default 32 messages queued prior to auth)
 *     - `maxConnectionsPerUser` (default 12 concurrent sockets per user)
 *  3. Per-document rights on ONE shared socket:
 *     - A single socket may multiplex documents across different books or roles
 *       (e.g., co-author in Book A, viewer in Book B). Every document join &
 *       incoming update checks THAT document's `readOnly` flag independently.
 *  4. Server half of Keystroke Rescue:
 *     - In `beforeHandleMessage` / `handleClientUpdate`, section document updates
 *       run through `applyUpdateWithServerRescue` so unseen cascade-deleted
 *       letters are rescued once on the server and broadcast in the same window.
 *  5. Live lifecycle signals:
 *     - `disconnectUser(userId, bookId?)` closes open sockets immediately on
 *       removal / leave / book delete, and refuses the next upgrade.
 *     - `updateUserPlanState(userId, plan)` flips `readOnly` immediately on open
 *       connections when a member lapses (`paused`) or renews (`subscribed`/`grace`).
 *  6. Direct connections (`openDirectConnection`):
 *     - Allows three-way outside writes (MCP / Aris) and owner-only in-place
 *       snapshot restores to mutate live Y.Docs, persist to `agora_docs`, mirror
 *       to `manuscripts.doc`, and broadcast to connected editors.
 */

import type { IncomingMessage } from 'node:http';
import * as Y from 'yjs';
import type { Db } from '../db.js';
import {
  isAccountAllowedForAgora,
  resolveAgoraMembership,
  type AccessResolver,
  type MembershipCheck,
} from './access.js';
import { applyUpdateWithServerRescue, type ServerRescueReport } from './rescue.js';
import {
  DebouncedAgoraStore,
  loadAgoraDocState,
  mirrorAgoraToManuscript,
  storeAgoraDocState,
} from './storage.js';
import type { DirectConnectionHandle } from './threeWay.js';
import {
  parseAgoraDocName,
  type AgoraConfig,
  type AgoraPlanStatus,
  type RemovalNotice,
} from './types.js';

export interface SessionIdentity {
  id: string;
  email: string;
}

export type CookieSessionResolver = (req: IncomingMessage) => Promise<SessionIdentity | null>;

/**
 * Exact Origin validation for WebSocket upgrade requests.
 * Rejects missing Origin, malformed Origin, or any origin whose protocol + host + port
 * differs from Beuk's configured `appBaseUrl`.
 */
export function verifyUpgradeOrigin(
  req: Pick<IncomingMessage, 'headers'>,
  appBaseUrl: string,
): { ok: true; origin: string } | { ok: false; reason: string } {
  const rawOrigin = req.headers.origin;
  if (typeof rawOrigin !== 'string' || !rawOrigin.trim()) {
    return { ok: false, reason: 'Missing Origin header' };
  }
  let expectedOrigin: string;
  let actualOrigin: string;
  try {
    expectedOrigin = new URL(appBaseUrl).origin;
  } catch {
    return { ok: false, reason: 'Invalid server appBaseUrl configuration' };
  }
  try {
    actualOrigin = new URL(rawOrigin).origin;
  } catch {
    return { ok: false, reason: 'Malformed Origin header' };
  }
  if (actualOrigin !== expectedOrigin) {
    return { ok: false, reason: `Origin mismatch (${actualOrigin} !== ${expectedOrigin})` };
  }
  return { ok: true, origin: actualOrigin };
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
  readOnlyReason: string | null;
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
  | 'connection_cap';

export class AgoraAuthError extends Error {
  readonly code: AuthFailureCode;
  readonly status: number;
  readonly removal?: RemovalNotice;
  constructor(code: AuthFailureCode, status: number, message: string, removal?: RemovalNotice) {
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
  /** Per-document auth contexts multiplexed on this single socket. */
  documents: Map<string, DocumentAuthContext>;
  /** Number of messages queued before authentication finished. */
  unauthQueued: number;
  closed: boolean;
  closeReason?: string;
  /** Transport hook invoked to close the underlying socket (code 4401/4403/4408/etc.). */
  close: (code?: number, reason?: string) => void;
  /** Transport hook invoked when a server-side update or plan state change should be pushed. */
  sendUpdate?: (docName: string, update: Uint8Array) => void;
  sendStatus?: (docName: string, payload: { readOnly: boolean; reason: string | null }) => void;
}

export interface AgoraServerDeps {
  db: Db;
  config: AgoraConfig;
  resolveSession: CookieSessionResolver;
  resolveAccess: AccessResolver;
  /** Optional rate-limiter check run on WebSocket upgrade before accepting. */
  checkUpgradeRateLimit?: (req: IncomingMessage) => Promise<boolean> | boolean;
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
      sendStatus?: (docName: string, payload: { readOnly: boolean; reason: string | null }) => void;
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

  /** Enforce unauth queue limit on a connection. */
  recordUnauthMessage(conn: ManagedConnection): void;

  /** Load (or return live) Y.Doc for `docName` from `agora_docs`. */
  loadDocument(docName: string): Promise<Y.Doc>;

  /**
   * Apply a raw client Yjs update for `docName` on `conn`:
   *  - enforces `maxPayloadBytes`,
   *  - enforces THAT document's `readOnly` right on the shared socket,
   *  - runs `applyUpdateWithServerRescue` for section bodies,
   *  - broadcasts the resulting update to other connected clients,
   *  - schedules debounced persistence + JSON mirror.
   */
  handleClientUpdate(
    conn: ManagedConnection,
    docName: string,
    rawUpdate: Uint8Array,
    opts?: { flushImmediately?: boolean },
  ): Promise<{ accepted: true; rescue: ServerRescueReport | null } | { accepted: false; reason: string }>;

  /** Persist a document immediately and refresh the JSON mirror in `manuscripts.doc`. */
  storeDocumentNow(docName: string): Promise<void>;

  /** Return all currently loaded live Y.Docs for a given Agora book ID. */
  getLiveDocsForBook(bookId: string): ReadonlyMap<string, Y.Doc>;

  /**
   * Close open connections for `userId` immediately (optionally scoped to one `bookId`).
   * Used when a member is removed, leaves, or the book/owner account is deleted.
   */
  disconnectUser(userId: string, bookId?: string, reason?: string): number;

  /**
   * Update `readOnly` immediately across every open connection for `userId`
   * when their subscription lapses (`paused`) or renews (`subscribed`/`grace`).
   */
  updateUserPlanState(userId: string, plan: AgoraPlanStatus): number;

  /**
   * Hocuspocus-compatible `openDirectConnection` for three-way outside writes
   * (MCP / Aris) and owner-only in-place snapshot restores.
   */
  openDirectConnection(
    docName: string,
    context?: Record<string, unknown>,
  ): Promise<DirectConnectionHandle>;

  /**
   * Build the Hocuspocus 4.8.0 configuration object (`onAuthenticate`,
   * `onLoadDocument`, `onStoreDocument`, `beforeHandleMessage`, `onDisconnect`,
   * `debounce`, `maxDebounce`) ready to pass to `new Hocuspocus(...)` in WIRING.md.
   */
  createHocuspocusConfig(): Record<string, unknown>;

  /** Flush all debounced writes and tear down live state cleanly. */
  shutdown(): Promise<void>;
}

let nextConnSeq = 1;

export function createAgoraHub(deps: AgoraServerDeps): AgoraHub {
  const { db, config, resolveSession, resolveAccess, checkUpgradeRateLimit } = deps;
  const liveDocs = new Map<string, Y.Doc>();
  const connections = new Map<string, ManagedConnection>();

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
    if (!config.enabled) {
      return { ok: false, status: 404, code: 'flag_off', reason: 'Agora is not enabled' };
    }
    const originCheck = verifyUpgradeOrigin(req, config.appBaseUrl);
    if (!originCheck.ok) {
      return { ok: false, status: 403, code: 'invalid_origin', reason: originCheck.reason };
    }
    if (checkUpgradeRateLimit) {
      const allowed = await checkUpgradeRateLimit(req);
      if (!allowed) {
        return { ok: false, status: 429, code: 'connection_cap', reason: 'Too many upgrade requests' };
      }
    }
    const user = await resolveSession(req);
    if (!user) {
      return { ok: false, status: 401, code: 'unauthenticated', reason: 'Sign in required' };
    }
    if (!isAccountAllowedForAgora(config, user.id)) {
      return { ok: false, status: 403, code: 'not_allowed', reason: 'Agora is not enabled for this account' };
    }
    if (countUserConnections(user.id) >= config.maxConnectionsPerUser) {
      return {
        ok: false,
        status: 429,
        code: 'connection_cap',
        reason: `Connection limit (${config.maxConnectionsPerUser}) reached`,
      };
    }
    return { ok: true, user };
  };

  const registerConnection: AgoraHub['registerConnection'] = (user, hooks) => {
    if (countUserConnections(user.id) >= config.maxConnectionsPerUser) {
      throw new AgoraAuthError(
        'connection_cap',
        429,
        `Connection limit (${config.maxConnectionsPerUser}) reached`,
      );
    }
    const id = `agora-conn-${nextConnSeq++}`;
    const conn: ManagedConnection = {
      id,
      userId: user.id,
      email: user.email,
      documents: new Map(),
      unauthQueued: 0,
      closed: false,
      close: (code = 1000, reason = '') => {
        if (conn.closed) return;
        conn.closed = true;
        conn.closeReason = reason;
        connections.delete(id);
        hooks.close(code, reason);
      },
      sendUpdate: hooks.sendUpdate,
      sendStatus: hooks.sendStatus,
    };
    connections.set(id, conn);
    return conn;
  };

  const unregisterConnection: AgoraHub['unregisterConnection'] = (connId) => {
    const conn = connections.get(connId);
    if (conn) {
      conn.closed = true;
      connections.delete(connId);
    }
  };

  const authenticateDocument: AgoraHub['authenticateDocument'] = async (req, docName, conn) => {
    if (!config.enabled) {
      throw new AgoraAuthError('flag_off', 404, 'Agora is not enabled');
    }
    const originCheck = verifyUpgradeOrigin(req, config.appBaseUrl);
    if (!originCheck.ok) {
      throw new AgoraAuthError('invalid_origin', 403, originCheck.reason);
    }
    const user = await resolveSession(req);
    if (!user) {
      throw new AgoraAuthError('unauthenticated', 401, 'Sign in required');
    }
    if (!isAccountAllowedForAgora(config, user.id)) {
      throw new AgoraAuthError('not_allowed', 403, 'Agora is not enabled for this account');
    }
    const parsed = parseAgoraDocName(docName);
    if (!parsed) {
      throw new AgoraAuthError('invalid_doc_name', 400, `Invalid Agora document name: ${docName}`);
    }

    const resolved = await resolveAgoraMembership(db, config, resolveAccess, parsed.bookId, user.id);
    if (!resolved.ok) {
      throw new AgoraAuthError(resolved.code, resolved.status, resolved.reason, resolved.removal);
    }

    const ctx: DocumentAuthContext = {
      userId: user.id,
      email: user.email,
      bookId: parsed.bookId,
      manuscriptId: resolved.membership.manuscriptId,
      docName: parsed.docName,
      docKind: parsed.kind,
      role: resolved.membership.role,
      readOnly: resolved.membership.readOnly,
      readOnlyReason: resolved.membership.readOnlyReason,
      plan: resolved.membership.plan,
    };

    if (conn) {
      conn.documents.set(parsed.docName, ctx);
    }
    return ctx;
  };

  const recordUnauthMessage: AgoraHub['recordUnauthMessage'] = (conn) => {
    conn.unauthQueued++;
    if (conn.unauthQueued > config.unauthQueueLimit) {
      conn.close(4408, 'Unauthenticated message queue limit exceeded');
      throw new AgoraAuthError('connection_cap', 429, 'Unauthenticated message queue limit exceeded');
    }
  };

  const loadDocument: AgoraHub['loadDocument'] = async (docName) => {
    const existing = liveDocs.get(docName);
    if (existing) return existing;

    const parsed = parseAgoraDocName(docName);
    if (!parsed) {
      throw new AgoraAuthError('invalid_doc_name', 400, `Invalid Agora document name: ${docName}`);
    }
    const doc = new Y.Doc();
    const state = await loadAgoraDocState(db, parsed.bookId, parsed.docName);
    if (state && state.byteLength > 0) {
      Y.applyUpdate(doc, state, 'agora:load');
    }
    liveDocs.set(parsed.docName, doc);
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
    await store.storeNow(parsed.bookId, parsed.docName, state);
  };

  const handleClientUpdate: AgoraHub['handleClientUpdate'] = async (conn, docName, rawUpdate, opts) => {
    if (conn.closed) {
      return { accepted: false, reason: 'Connection closed' };
    }
    if (rawUpdate.byteLength > config.maxPayloadBytes) {
      conn.close(1009, 'Message exceeds maximum payload size');
      return { accepted: false, reason: 'Payload exceeds maxPayloadBytes' };
    }
    const ctx = conn.documents.get(docName);
    if (!ctx) {
      return { accepted: false, reason: 'Document not authenticated on this connection' };
    }
    if (ctx.readOnly) {
      return {
        accepted: false,
        reason: ctx.readOnlyReason ?? 'Read-only access to this document',
      };
    }

    const doc = await loadDocument(docName);
    const beforeSV = Y.encodeStateVector(doc);
    let rescue: ServerRescueReport | null = null;

    if (ctx.docKind === 'section') {
      rescue = applyUpdateWithServerRescue(doc, rawUpdate, `agora:client:${conn.id}`);
    } else {
      Y.applyUpdate(doc, rawUpdate, `agora:client:${conn.id}`);
    }

    const diffForOthers = Y.encodeStateAsUpdate(doc, beforeSV);
    // Broadcast server's merged diff (including any server-rescued letters).
    broadcastUpdate(docName, diffForOthers, rescue && rescue.rescued > 0 ? undefined : conn.id);

    const fullState = Y.encodeStateAsUpdate(doc);
    if (opts?.flushImmediately) {
      await store.storeNow(ctx.bookId, docName, fullState);
    } else {
      store.scheduleStore(ctx.bookId, docName, fullState);
    }

    return { accepted: true, rescue };
  };

  const disconnectUser: AgoraHub['disconnectUser'] = (userId, bookId, reason = 'Removed from circle') => {
    let affected = 0;
    for (const c of [...connections.values()]) {
      if (c.closed || c.userId !== userId) continue;
      if (!bookId) {
        c.close(4403, reason);
        affected++;
        continue;
      }
      let touchesBook = false;
      for (const docCtx of c.documents.values()) {
        if (docCtx.bookId === bookId) {
          touchesBook = true;
          break;
        }
      }
      if (touchesBook) {
        // Close the connection immediately so the removed user cannot keep reading or writing.
        c.close(4403, reason);
        affected++;
      }
    }
    return affected;
  };

  const updateUserPlanState: AgoraHub['updateUserPlanState'] = (userId, plan) => {
    let updated = 0;
    for (const c of connections.values()) {
      if (c.closed || c.userId !== userId) continue;
      for (const [docName, ctx] of c.documents) {
        const canRoleWrite = ctx.role === 'owner' || ctx.role === 'co_author';
        const nextReadOnly = !canRoleWrite || !plan.paid;
        const nextReason = !plan.paid
          ? plan.reason
          : !canRoleWrite
            ? 'You are a viewer in this circle.'
            : null;
        if (ctx.readOnly !== nextReadOnly || ctx.readOnlyReason !== nextReason) {
          ctx.readOnly = nextReadOnly;
          ctx.readOnlyReason = nextReason;
          ctx.plan = plan;
          c.sendStatus?.(docName, { readOnly: nextReadOnly, reason: nextReason });
          updated++;
        }
      }
    }
    return updated;
  };

  const openDirectConnection: AgoraHub['openDirectConnection'] = async (docName, _context) => {
    const parsed = parseAgoraDocName(docName);
    if (!parsed) {
      throw new AgoraAuthError('invalid_doc_name', 400, `Invalid Agora document name: ${docName}`);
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
          broadcastUpdate(docName, diff);
        }
      },
      disconnect: async () => {
        if (dirty) {
          const fullState = Y.encodeStateAsUpdate(doc);
          await storeAgoraDocState(db, parsed.bookId, parsed.docName, fullState);
          await mirrorAgoraToManuscript(db, parsed.bookId, getLiveDocsForBook(parsed.bookId));
        }
      },
    };
  };

  /**
   * Hook table directly compatible with `@hocuspocus/server@4.8.0` (`new Hocuspocus(hub.createHocuspocusConfig())`).
   * Kept framework-agnostic at the type level so `src/agora/` compiles cleanly
   * before `WIRING.md` pins `@hocuspocus/server@4.8.0` in `package.json`.
   */
  const createHocuspocusConfig: AgoraHub['createHocuspocusConfig'] = () => ({
    debounce: config.storeDebounceMs,
    maxDebounce: Math.max(config.storeDebounceMs * 4, 5000),
    quiet: true,
    async onAuthenticate(payload: {
      request: IncomingMessage;
      documentName: string;
      connectionConfig?: { readOnly?: boolean };
      context?: Record<string, unknown>;
    }) {
      const ctx = await authenticateDocument(payload.request, payload.documentName);
      if (payload.connectionConfig) {
        payload.connectionConfig.readOnly = ctx.readOnly;
      }
      return { agora: ctx };
    },
    async onLoadDocument(payload: { documentName: string; document: Y.Doc }) {
      const parsed = parseAgoraDocName(payload.documentName);
      if (!parsed) throw new AgoraAuthError('invalid_doc_name', 400, 'Invalid document name');
      const bytes = await loadAgoraDocState(db, parsed.bookId, parsed.docName);
      if (bytes && bytes.byteLength > 0) {
        Y.applyUpdate(payload.document, bytes, 'agora:load');
      }
      liveDocs.set(parsed.docName, payload.document);
      return payload.document;
    },
    async onStoreDocument(payload: { documentName: string; document: Y.Doc }) {
      const parsed = parseAgoraDocName(payload.documentName);
      if (!parsed) return;
      liveDocs.set(parsed.docName, payload.document);
      const state = Y.encodeStateAsUpdate(payload.document);
      await store.storeNow(parsed.bookId, parsed.docName, state);
    },
    async beforeHandleMessage(payload: {
      documentName: string;
      document: Y.Doc;
      update?: Uint8Array;
      context?: { agora?: DocumentAuthContext };
    }) {
      const ctx = payload.context?.agora;
      if (ctx?.readOnly && payload.update && payload.update.byteLength > 0) {
        throw new AgoraAuthError('not_paid', 403, ctx.readOnlyReason ?? 'Read-only access');
      }
      if (ctx?.docKind === 'section' && payload.update && payload.update.byteLength > 0) {
        // Server half of Keystroke Rescue runs against the sender's raw update bytes
        // before Hocuspocus re-encodes its broadcast.
        applyUpdateWithServerRescue(payload.document, payload.update, 'agora:hocuspocus-rescue');
      }
    },
  });

  const shutdown: AgoraHub['shutdown'] = async () => {
    for (const c of [...connections.values()]) {
      c.close(1001, 'Server shutting down');
    }
    await store.flushAll();
    liveDocs.clear();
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
    disconnectUser,
    updateUserPlanState,
    openDirectConnection,
    createHocuspocusConfig,
    shutdown,
  };
}
