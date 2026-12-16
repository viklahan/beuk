/**
 * Agora Part 1 — Multiplexed WebSocket server (`AGORA_SOCKET_PATH`, `/agora/ws`).
 *
 * Bridges Studio's JSON wire protocol (`AgoraWireMessage` in `src/book/agoraWire.ts`)
 * onto `AgoraHub` (`src/agora/hub.ts`) using Node's `ws@8.18.0`:
 *  - Validates upgrade via `hub.checkUpgrade(req)` (feature flag, exact Origin,
 *    rate limit, session cookie, allowlist, per-user connection cap).
 *  - Multiplexes spine (`book/<id>/spine`) and section (`book/<id>/sec/<key>`)
 *    Y.Docs over ONE WebSocket per browser tab.
 *  - Sends explicit `{ type: 'stored', documentName, seq }` ONLY AFTER
 *    `hub.handleClientUpdate(..., { flushImmediately: true })` commits to Postgres.
 *  - Stamps authoritative user identity (`userId`, `role`) on awareness broadcasts
 *    so peers cannot spoof one another.
 */

import type { IncomingMessage, Server as HttpServer } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer, type WebSocket } from 'ws';
import * as Y from 'yjs';
import { AgoraAuthError, type AgoraHub, type ManagedConnection } from './hub.js';
import { agoraT, pickAgoraLang } from './strings.js';
import { AGORA_SOCKET_PATH } from '../book/agoraWire.js';
import { parseAgoraDocName, type AgoraWireMessage } from './types.js';

function toBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64');
}

function fromBase64(b64: string): Uint8Array | null {
  try {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  } catch {
    return null;
  }
}

function httpStatusText(status: number): string {
  switch (status) {
    case 400:
      return 'Bad Request';
    case 401:
      return 'Unauthorized';
    case 403:
      return 'Forbidden';
    case 404:
      return 'Not Found';
    case 429:
      return 'Too Many Requests';
    case 503:
      return 'Service Unavailable';
    default:
      return 'Error';
  }
}

/**
 * Truncates a WebSocket close reason to at most `maxBytes` UTF-8 bytes (RFC 6455
 * limits close frame reasons to 123 bytes) without splitting a multi-byte Unicode
 * code point, preventing `ws.close()` from throwing and degrading 4403/4408 to 1006.
 */
export function truncateWsCloseReason(reason: string, maxBytes = 123): string {
  if (!reason) return '';
  if (Buffer.byteLength(reason, 'utf8') <= maxBytes) return reason;
  let out = '';
  let used = 0;
  for (const ch of reason) {
    const chBytes = Buffer.byteLength(ch, 'utf8');
    if (used + chBytes > maxBytes) break;
    out += ch;
    used += chBytes;
  }
  return out;
}

function sendJson(ws: WebSocket, msg: AgoraWireMessage): void {
  if (ws.readyState !== 1) return;
  try {
    ws.send(JSON.stringify(msg));
  } catch {
    /* socket closed mid-send */
  }
}

export interface AttachedAgoraWebSocket {
  close: () => void;
}

export interface AgoraUpgradeHandler {
  onUpgrade: (req: IncomingMessage, socket: Duplex, head: Buffer) => void;
  close: () => void;
}

/** Build the multiplexed `/agora/ws` WebSocket upgrade handler backed by `AgoraHub`. */
export function createAgoraUpgradeHandler(hub: AgoraHub): AgoraUpgradeHandler {
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: hub.config.maxPayloadBytes,
  });

  // Track sockets and latest awareness per connection so newly joined peers see active writers.
  const sockets = new Map<string, WebSocket>();
  const lastAwareness = new Map<
    string,
    { bookId: string; documentName: string; awareness: NonNullable<AgoraWireMessage['awareness']> }
  >();

  const broadcastAwareness = (
    bookId: string,
    documentName: string,
    awareness: NonNullable<AgoraWireMessage['awareness']>,
    excludeConnId: string,
  ): void => {
    for (const [otherId, otherConn] of hub.connections) {
      if (otherConn.closed || otherId === excludeConnId) continue;
      let inBook = false;
      for (const docCtx of otherConn.documents.values()) {
        if (docCtx.bookId === bookId) {
          inBook = true;
          break;
        }
      }
      if (!inBook) continue;
      const ws = sockets.get(otherId);
      if (ws) {
        sendJson(ws, { type: 'awareness', documentName, awareness });
      }
    }
  };

  const refuse = (socket: Duplex, status: string): void => {
    try {
      socket.write(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`);
    } catch {
      /* socket already gone */
    }
    socket.destroy();
  };

  const onUpgrade = async (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    let pathname = '/';
    try {
      pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
    } catch {
      pathname = '';
    }
    if (pathname !== AGORA_SOCKET_PATH) {
      // No other upgrade is served here; answer instead of leaving the socket open (the branch's index.ts did so).
      refuse(socket, '404 Not Found');
      return;
    }

    let check: Awaited<ReturnType<AgoraHub['checkUpgrade']>>;
    try {
      check = await hub.checkUpgrade(req);
    } catch (err) {
      // A failed session or database read refuses the upgrade; it must not become an unhandled rejection.
      console.error('[agora] upgrade check failed', err);
      refuse(socket, '503 Service Unavailable');
      return;
    }
    if (!check.ok) {
      // HTTP/1.1 reason-phrases must remain strictly ASCII even when user-facing errors are localized.
      refuse(socket, `${check.status} ${httpStatusText(check.status)}`);
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      const lang = pickAgoraLang(req.headers['accept-language']);
      let conn: ManagedConnection;
      try {
        conn = hub.registerConnection(check.user, {
          close: (code, reason) => {
            try {
              ws.close(code ?? 1000, truncateWsCloseReason(reason ?? ''));
            } catch {
              ws.terminate();
            }
          },
          sendUpdate: (docName, update) => {
            sendJson(ws, {
              type: 'update',
              documentName: docName,
              payload: toBase64(update),
            });
          },
          sendStatus: (docName, payload) => {
            sendJson(ws, {
              type: 'status',
              documentName: docName,
              readOnly: payload.readOnly,
              readOnlyReason: payload.readOnlyReason,
              maxPayloadBytes: hub.config.maxPayloadBytes,
            });
          },
          sendRemoved: (docName, payload) => {
            sendJson(ws, {
              type: 'removed',
              documentName: docName,
              code: payload.code,
              message: payload.message,
              removal: payload.removal,
            });
          },
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : agoraT('agora.error.connectionRefused', undefined, lang);
        ws.close(4429, truncateWsCloseReason(msg));
        return;
      }

      sockets.set(conn.id, ws);

      const ensureDocAuth = async (docName: string) => {
        const existing = conn.documents.get(docName);
        if (existing) return existing;
        return hub.authenticateDocument(req, docName, conn);
      };

      ws.on('message', (raw) => {
        if (conn.closed) return;

        let msg: AgoraWireMessage;
        try {
          const text = typeof raw === 'string' ? raw : raw.toString('utf8');
          msg = JSON.parse(text) as AgoraWireMessage;
        } catch {
          return;
        }
        if (!msg || typeof msg.type !== 'string' || typeof msg.documentName !== 'string') {
          return;
        }

        const docName = msg.documentName;
        const parsed = parseAgoraDocName(docName);
        if (!parsed) {
          try {
            hub.recordUnauthMessage(conn, '__invalid__');
          } catch (err) {
            if (err instanceof AgoraAuthError) {
              sendJson(ws, {
                type: 'error',
                documentName: docName,
                code: err.code,
                message: err.message,
              });
            }
            return;
          }
          sendJson(ws, {
            type: 'error',
            documentName: docName,
            code: 'invalid_doc_name',
            message: agoraT('agora.error.invalidDocName', undefined, lang),
          });
          return;
        }

        // Enforce per-book unauthQueueLimit and maxPendingAuthBooks synchronously BEFORE any
        // async DB auth call so floods close the socket with 4408 without hammering the DB,
        // while all chapters of a single book share one cached auth promise.
        const needsBookAuth = !conn.documents.has(docName) && !conn.bookAuths.has(parsed.bookId);
        if (needsBookAuth) {
          try {
            hub.recordUnauthMessage(conn, parsed.bookId);
          } catch (err) {
            if (err instanceof AgoraAuthError) {
              sendJson(ws, {
                type: 'error',
                documentName: docName,
                code: err.code,
                message: err.message,
              });
            }
            return;
          }
        }

        void (async () => {
          let ctx;
          try {
            ctx = await ensureDocAuth(docName);
          } catch (err) {
            if (conn.closed) return;
            if (err instanceof AgoraAuthError) {
              if (err.code === 'removed' || err.code === 'not_member') {
                sendJson(ws, {
                  type: 'removed',
                  documentName: docName,
                  code: err.code,
                  removal: err.removal,
                  message: err.message,
                });
                conn.close(4403, err.code);
                return;
              }
              if (err.code === 'auth_retry') {
                // M-3: not a removal; 1013 (try again later) is not terminal for the studio, which reconnects
                conn.close(1013, err.code);
                return;
              }
              sendJson(ws, {
                type: 'error',
                documentName: docName,
                code: err.code,
                message: err.message,
              });
              return;
            }
            sendJson(ws, {
              type: 'error',
              documentName: docName,
              code: 'auth_failed',
              message: agoraT('agora.error.authFailed', undefined, lang),
            });
            return;
          }

          if (conn.closed) return;

          if (msg.type === 'sync_step_1') {
            const doc = await hub.loadDocument(docName);
            if (conn.closed) return;
            const clientSv = msg.payload ? fromBase64(msg.payload) : null;
            const diff = clientSv && clientSv.byteLength > 0
              ? Y.encodeStateAsUpdate(doc, clientSv)
              : Y.encodeStateAsUpdate(doc);

            sendJson(ws, {
              type: 'sync_step_2',
              documentName: docName,
              payload: toBase64(diff),
            });
            sendJson(ws, {
              type: 'sync_step_1',
              documentName: docName,
              payload: toBase64(Y.encodeStateVector(doc)),
            });
            sendJson(ws, {
              type: 'status',
              documentName: docName,
              readOnly: ctx.readOnly,
              readOnlyReason: ctx.readOnlyReason,
              maxPayloadBytes: hub.config.maxPayloadBytes,
            });

            // Replay current active peers in this book to the joining writer.
            if (parsed.kind === 'spine') {
              for (const [otherId, entry] of lastAwareness) {
                if (otherId !== conn.id && entry.bookId === ctx.bookId) {
                  sendJson(ws, {
                    type: 'awareness',
                    documentName: entry.documentName,
                    awareness: entry.awareness,
                  });
                }
              }
            }
            return;
          }

          if (msg.type === 'update' || msg.type === 'sync_step_2') {
            if (!msg.payload) return;
            const bytes = fromBase64(msg.payload);
            if (!bytes) return;
            const result = await hub.handleClientUpdate(conn, docName, bytes, { flushImmediately: true });
            if (!result.accepted) {
              sendJson(ws, {
                type: 'error',
                documentName: docName,
                code: result.code ?? 'write_refused',
                message: result.reason,
                seq: typeof msg.seq === 'number' ? msg.seq : undefined,
              });
              return;
            }
            // Send explicit stored acknowledgement ONLY after Postgres commit completed.
            sendJson(ws, {
              type: 'stored',
              documentName: docName,
              seq: typeof msg.seq === 'number' ? msg.seq : undefined,
            });
            return;
          }

          if (msg.type === 'awareness' && msg.awareness && typeof msg.awareness === 'object') {
            // Stamp authoritative identity from server session so clients cannot spoof peers.
            const stamped: NonNullable<AgoraWireMessage['awareness']> = {
              ...msg.awareness,
              userId: conn.userId,
              role: ctx.role,
              name:
                typeof msg.awareness.name === 'string' && msg.awareness.name.trim()
                  ? msg.awareness.name.trim().slice(0, 80)
                  : conn.email,
            };
            if (stamped.offline === true) {
              lastAwareness.delete(conn.id);
            } else {
              lastAwareness.set(conn.id, { bookId: ctx.bookId, documentName: docName, awareness: stamped });
            }
            broadcastAwareness(ctx.bookId, docName, stamped, conn.id);
          }
        })().catch((err) => {
          console.error('agora.ws_message_error', err instanceof Error ? err.message : err);
        });
      });

      ws.on('close', () => {
        sockets.delete(conn.id);
        const prev = lastAwareness.get(conn.id);
        if (prev) {
          lastAwareness.delete(conn.id);
          broadcastAwareness(
            prev.bookId,
            prev.documentName,
            { ...prev.awareness, offline: true },
            conn.id,
          );
        }
        hub.unregisterConnection(conn.id);
      });

      ws.on('error', () => {
        /* close follows */
      });
    });
  };

  return {
    onUpgrade: (req, socket, head) => {
      onUpgrade(req, socket, head).catch((err) => {
        console.error('[agora] upgrade failed', err);
        socket.destroy();
      });
    },
    close: () => {
      wss.close();
    },
  };
}

/** Attach the multiplexed `/agora/ws` WebSocket server onto an HTTP server. */
export function attachAgoraWebSocket(server: HttpServer, hub: AgoraHub): AttachedAgoraWebSocket {
  const handler = createAgoraUpgradeHandler(hub);
  server.on('upgrade', handler.onUpgrade);
  return {
    close: () => {
      server.off('upgrade', handler.onUpgrade);
      handler.close();
    },
  };
}
