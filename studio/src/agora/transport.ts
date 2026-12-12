/**
 * Agora Part 1 — Multi-document WebSocket sync transport for Studio 2.0.
 *
 * Design invariants:
 * - ONE shared WebSocket to `/agora` carries the spine (`book/<id>/spine`)
 *   and every chapter body (`book/<id>/sec/<sectionKey>`), matching the
 *   Hocuspocus v4 multiplexed protocol and Part 1a server (`src/agora/hocuspocus.ts`).
 * - Every remote Yjs update passes through `applyRemoteUpdate(doc, bytes, origin)`
 *   so client-side Keystroke Rescue + CaretKeeper run on every remote change.
 * - Local persistence uses `agora:<agoraBookId>` (and `agora:<agoraBookId>~<key>`),
 *   never rewriting `meta.bookId`.
 * - Honest sync line: `"Saved to the circle"` is set ONLY after an explicit
 *   server acknowledgement (`stored` / `sync_ack`), NEVER on a local write or
 *   local IndexedDB commit.
 * - Pictures in Agora books are fetched on demand by SHA-256 and uploaded to
 *   the owner's picture store; client-side picture deletion (`collectBlobs`)
 *   does not run for Agora books (the server's 30-day sweep owns cleanup).
 */

import * as Y from 'yjs';
import { IndexeddbPersistence } from 'y-indexeddb';
import {
  BLOB_ORIGIN,
  BLOBS,
  META,
  PIC_REF,
  attachBody,
  bodyDoc,
  bodyEntries,
  fromStored,
  isPicRef,
  observeSections,
  onBodyAttached,
  sectionHasBody,
  sectionKeys,
} from '@book/editor/index.js';
import { applyRemoteUpdate } from '../editor/rescueCore';
import { fetchAgoraPicture, uploadAgoraPicture } from './api';
import {
  setActiveAgoraBook,
  setAgoraPeers,
  setAgoraSyncState,
  setBlockingRemoval,
  updateAgoraSync,
} from './state';
import {
  agoraDeviceStorageKey,
  peerColorIndex,
  type AgoraPeerPresence,
  type AgoraRemovalNotice,
  type AgoraRole,
  type AgoraSyncSnapshot,
} from './types';

export const AGORA_REMOTE_ORIGIN = 'agora-remote';
export const AGORA_PICTURE_ORIGIN = BLOB_ORIGIN;

export interface AgoraWireMessage {
  type:
    | 'auth'
    | 'sync_step_1'
    | 'sync_step_2'
    | 'update'
    | 'stored'
    | 'awareness'
    | 'status'
    | 'removed'
    | 'error';
  documentName: string;
  /** Base64-encoded Yjs update or state vector. */
  payload?: string;
  /** Monotonic sequence id for explicit server storage acknowledgements. */
  seq?: number;
  /** Awareness payload. */
  awareness?: Partial<AgoraPeerPresence> & { offline?: boolean };
  /** Plan / permission update pushed by server mid-session. */
  readOnly?: boolean;
  readOnlyReason?: 'viewer' | 'plan_lapsed' | null;
  removal?: AgoraRemovalNotice;
  code?: string;
  message?: string;
}

export interface AgoraSocketLike {
  readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: string }) => void) | null;
  onclose: ((ev: { code?: number; reason?: string }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
}

export type AgoraSocketFactory = (url: string) => AgoraSocketLike;

export interface AgoraTransportOptions {
  agoraBookId: string;
  spine: Y.Doc;
  selfUserId: string;
  selfName: string;
  selfRole: AgoraRole;
  readOnly: boolean;
  wsUrl?: string;
  socketFactory?: AgoraSocketFactory;
  /** Disable IndexedDB in headless unit tests if desired. */
  persistLocal?: boolean;
  onPresenceChange?: (peers: AgoraPeerPresence[]) => void;
  onRemoved?: (notice: AgoraRemovalNotice | null, unsyncedCount: number) => void;
  onReadOnlyChange?: (readOnly: boolean, reason: 'viewer' | 'plan_lapsed' | null) => void;
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function agoraSpineDocName(agoraBookId: string): string {
  return `book/${agoraBookId}/spine`;
}

export function agoraSectionDocName(agoraBookId: string, sectionKey: string): string {
  return `book/${agoraBookId}/sec/${sectionKey}`;
}

export function defaultAgoraWsUrl(): string {
  if (typeof window === 'undefined') return 'ws://localhost:3000/agora';
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/agora`;
}

interface TrackedDoc {
  docName: string;
  sectionKey: string | null;
  doc: Y.Doc;
  persistence: IndexeddbPersistence | null;
  offUpdate: () => void;
}

/**
 * Coordinates one multiplexed WebSocket, spine + chapter Y.Docs, local
 * `agora:<id>` IndexedDB persistence, honest server-acked sync state,
 * live peer awareness, and picture proxy syncing.
 */
export class AgoraSyncController {
  readonly agoraBookId: string;
  readonly spine: Y.Doc;
  private readonly opts: AgoraTransportOptions;
  private readonly tracked = new Map<string, TrackedDoc>();
  private readonly peers = new Map<string, AgoraPeerPresence>();
  private readonly pendingSeqs = new Set<number>();
  private readonly fetchedPictures = new Set<string>();
  private readonly uploadedPictures = new Set<string>();

  private socket: AgoraSocketLike | null = null;
  private seq = 0;
  private unsyncedCount = 0;
  private destroyed = false;
  private removed = false;
  private readOnly: boolean;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectDelayMs = 800;
  private localChapterKey: string | null = null;
  private localCaretOffset: number | null = null;
  private localAnchorOffset: number | null = null;
  private offSections: (() => void) | null = null;
  private offBodyAttach: (() => void) | null = null;
  private offOnline: (() => void) | null = null;
  private offOffline: (() => void) | null = null;

  constructor(opts: AgoraTransportOptions) {
    this.opts = opts;
    this.agoraBookId = opts.agoraBookId;
    this.spine = opts.spine;
    this.readOnly = opts.readOnly;
  }

  /** Starts local persistence, attaches spine & bodies, and opens the socket. */
  start(): void {
    if (this.destroyed) return;
    const spineName = agoraSpineDocName(this.agoraBookId);
    this.attachDoc(spineName, null, this.spine);

    for (const [key, doc] of bodyEntries(this.spine)) {
      this.attachDoc(agoraSectionDocName(this.agoraBookId, key), key, doc);
    }

    this.offBodyAttach = onBodyAttached(this.spine, (key, doc) => {
      const name = agoraSectionDocName(this.agoraBookId, key);
      this.attachDoc(name, key, doc);
      this.sendSyncStep1(name, doc);
    });

    this.offSections = observeSections(this.spine, () => {
      this.ensureSectionDocs();
      void this.reconcilePictures();
    });
    this.ensureSectionDocs();
    void this.reconcilePictures();

    if (typeof window !== 'undefined') {
      const onOnline = () => {
        if (!this.destroyed && !this.removed) this.connect();
      };
      const onOffline = () => {
        if (!this.destroyed && !this.removed) {
          setAgoraSyncState('offline', {
            unsyncedCount: this.unsyncedCount,
            serverAcked: false,
          });
        }
      };
      window.addEventListener('online', onOnline);
      window.addEventListener('offline', onOffline);
      this.offOnline = () => window.removeEventListener('online', onOnline);
      this.offOffline = () => window.removeEventListener('offline', onOffline);
    }

    this.connect();
  }

  private ensureSectionDocs(): void {
    for (const key of sectionKeys(this.spine)) {
      if (!sectionHasBody(this.spine, key)) continue;
      let doc = bodyDoc(this.spine, key);
      if (!doc) {
        doc = new Y.Doc({ gc: this.spine.gc });
        attachBody(this.spine, key, doc);
      }
      const name = agoraSectionDocName(this.agoraBookId, key);
      if (!this.tracked.has(name)) {
        this.attachDoc(name, key, doc);
        this.sendSyncStep1(name, doc);
      }
    }
  }

  private attachDoc(docName: string, sectionKey: string | null, doc: Y.Doc): void {
    if (this.tracked.has(docName)) return;

    const persistLocal = this.opts.persistLocal !== false && typeof indexedDB !== 'undefined';
    const baseKey = agoraDeviceStorageKey(this.agoraBookId);
    const dbName = sectionKey ? `${baseKey}~${sectionKey}` : baseKey;
    const persistence = persistLocal ? new IndexeddbPersistence(dbName, doc) : null;

    const onUpdate = (update: Uint8Array, origin: unknown) => {
      if (this.destroyed || this.removed) return;
      // Ignore remote updates and local IndexedDB hydration; only real local edits count.
      if (
        origin === AGORA_REMOTE_ORIGIN ||
        (persistence !== null && origin === persistence) ||
        origin === AGORA_PICTURE_ORIGIN
      ) {
        return;
      }
      if (this.readOnly) {
        // Read-only members never push updates to the circle.
        return;
      }

      this.unsyncedCount += 1;
      const nextSeq = ++this.seq;
      this.pendingSeqs.add(nextSeq);

      if (this.isSocketOpen()) {
        // Sent to server, but NOT yet "Saved to the circle" until server acks!
        updateAgoraSync({
          state: 'connected',
          unsyncedCount: this.unsyncedCount,
          serverAcked: false,
        });
        this.sendMessage({
          type: 'update',
          documentName: docName,
          payload: bytesToBase64(update),
          seq: nextSeq,
        });
      } else {
        setAgoraSyncState('offline', {
          unsyncedCount: this.unsyncedCount,
          serverAcked: false,
        });
      }

      if (sectionKey === null) {
        void this.reconcilePictures();
      }
    };

    doc.on('update', onUpdate);
    this.tracked.set(docName, {
      docName,
      sectionKey,
      doc,
      persistence,
      offUpdate: () => doc.off('update', onUpdate),
    });
  }

  private isSocketOpen(): boolean {
    return this.socket !== null && this.socket.readyState === 1;
  }

  private sendMessage(msg: AgoraWireMessage): void {
    if (!this.isSocketOpen()) return;
    try {
      this.socket!.send(JSON.stringify(msg));
    } catch {
      /* socket dropped mid-send; close handler transitions to offline */
    }
  }

  private sendSyncStep1(docName: string, doc: Y.Doc): void {
    if (!this.isSocketOpen()) return;
    const sv = Y.encodeStateVector(doc);
    this.sendMessage({
      type: 'sync_step_1',
      documentName: docName,
      payload: bytesToBase64(sv),
    });
  }

  /** Opens (or reopens) the shared WebSocket to `/agora`. */
  connect(): void {
    if (this.destroyed || this.removed) return;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.socket && (this.socket.readyState === 0 || this.socket.readyState === 1)) {
      return;
    }

    setAgoraSyncState(this.unsyncedCount > 0 ? 'offline' : 'connecting', {
      unsyncedCount: this.unsyncedCount,
      serverAcked: false,
    });

    const url = this.opts.wsUrl ?? defaultAgoraWsUrl();
    const factory =
      this.opts.socketFactory ??
      ((u: string) => new WebSocket(u) as unknown as AgoraSocketLike);

    let ws: AgoraSocketLike;
    try {
      ws = factory(url);
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.socket = ws;

    ws.onopen = () => {
      if (this.destroyed || this.socket !== ws) return;
      this.reconnectDelayMs = 800;
      setAgoraSyncState('connected', {
        unsyncedCount: this.unsyncedCount,
        serverAcked: false,
      });

      // Reconnect order: spine first, then every chapter body, then flush unsynced state.
      const spineName = agoraSpineDocName(this.agoraBookId);
      const spineTracked = this.tracked.get(spineName);
      if (spineTracked) {
        this.sendSyncStep1(spineTracked.docName, spineTracked.doc);
        if (!this.readOnly && this.unsyncedCount > 0) {
          const seq = ++this.seq;
          this.pendingSeqs.add(seq);
          this.sendMessage({
            type: 'update',
            documentName: spineTracked.docName,
            payload: bytesToBase64(Y.encodeStateAsUpdate(spineTracked.doc)),
            seq,
          });
        }
      }

      for (const entry of this.tracked.values()) {
        if (entry.docName === spineName) continue;
        this.sendSyncStep1(entry.docName, entry.doc);
        if (!this.readOnly && this.unsyncedCount > 0) {
          const seq = ++this.seq;
          this.pendingSeqs.add(seq);
          this.sendMessage({
            type: 'update',
            documentName: entry.docName,
            payload: bytesToBase64(Y.encodeStateAsUpdate(entry.doc)),
            seq,
          });
        }
      }

      this.broadcastLocalPresence();
    };

    ws.onmessage = (ev) => {
      if (this.destroyed || this.socket !== ws) return;
      this.handleRawMessage(ev.data);
    };

    ws.onclose = (ev) => {
      if (this.destroyed || this.socket !== ws) return;
      this.socket = null;
      // 4403 / 4401 = explicit server refusal / removal from circle
      if (ev.code === 4403 || ev.reason === 'removed' || ev.reason === 'not_member') {
        this.handleRemoval(null);
        return;
      }
      setAgoraSyncState('offline', {
        unsyncedCount: this.unsyncedCount,
        serverAcked: false,
      });
      this.scheduleReconnect();
    };

    ws.onerror = () => {
      /* onclose follows and transitions cleanly to offline + backoff */
    };
  }

  private scheduleReconnect(): void {
    if (this.destroyed || this.removed || this.reconnectTimer) return;
    const delay = this.reconnectDelayMs;
    this.reconnectDelayMs = Math.min(this.reconnectDelayMs * 1.8, 12_000);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  /** Processes an incoming server wire message (public for deterministic tests). */
  handleRawMessage(raw: string): void {
    let msg: AgoraWireMessage;
    try {
      msg = JSON.parse(raw) as AgoraWireMessage;
    } catch {
      return;
    }

    if (msg.type === 'removed' || msg.code === 'removed') {
      this.handleRemoval(msg.removal ?? null);
      return;
    }

    if (msg.type === 'status' && typeof msg.readOnly === 'boolean') {
      this.readOnly = msg.readOnly;
      this.opts.onReadOnlyChange?.(msg.readOnly, msg.readOnlyReason ?? null);
      return;
    }

    if (msg.type === 'stored') {
      if (typeof msg.seq === 'number') {
        this.pendingSeqs.delete(msg.seq);
      } else {
        this.pendingSeqs.clear();
      }
      if (this.pendingSeqs.size === 0) {
        this.unsyncedCount = 0;
        // ONLY here — after explicit server acknowledgement — may we say "Saved to the circle".
        setAgoraSyncState('saved', {
          unsyncedCount: 0,
          serverAcked: true,
        });
      } else {
        this.unsyncedCount = this.pendingSeqs.size;
        updateAgoraSync({
          state: 'connected',
          unsyncedCount: this.unsyncedCount,
          serverAcked: false,
        });
      }
      return;
    }

    if (msg.type === 'awareness' && msg.awareness) {
      this.handleAwarenessMessage(msg.awareness);
      return;
    }

    if ((msg.type === 'update' || msg.type === 'sync_step_2') && msg.payload) {
      const target = this.tracked.get(msg.documentName);
      if (!target) return;
      const bytes = base64ToBytes(msg.payload);
      // CRITICAL: route every remote update through applyRemoteUpdate so Keystroke Rescue runs!
      applyRemoteUpdate(target.doc, bytes, AGORA_REMOTE_ORIGIN);
      if (target.sectionKey === null) {
        this.ensureSectionDocs();
        void this.reconcilePictures();
      }
      if (msg.type === 'sync_step_2' && this.pendingSeqs.size === 0 && this.unsyncedCount === 0) {
        setAgoraSyncState('connected', {
          unsyncedCount: 0,
          serverAcked: false,
        });
      }
      return;
    }

    if (msg.type === 'sync_step_1' && msg.payload) {
      const target = this.tracked.get(msg.documentName);
      if (!target || this.readOnly) return;
      const remoteSv = base64ToBytes(msg.payload);
      const diff = Y.encodeStateAsUpdate(target.doc, remoteSv);
      if (diff.byteLength > 2) {
        const seq = ++this.seq;
        this.pendingSeqs.add(seq);
        this.sendMessage({
          type: 'sync_step_2',
          documentName: msg.documentName,
          payload: bytesToBase64(diff),
          seq,
        });
      }
    }
  }

  private handleAwarenessMessage(a: Partial<AgoraPeerPresence> & { offline?: boolean }): void {
    const clientId = a.clientId ?? a.userId;
    if (!clientId || a.userId === this.opts.selfUserId) return;

    if (a.offline) {
      this.peers.delete(clientId);
    } else {
      const existing = this.peers.get(clientId);
      const userId = a.userId ?? existing?.userId ?? clientId;
      this.peers.set(clientId, {
        clientId,
        userId,
        name: a.name ?? existing?.name ?? 'Co-author',
        role: a.role ?? existing?.role ?? 'co_author',
        colorIndex: peerColorIndex(userId),
        chapterKey: a.chapterKey !== undefined ? a.chapterKey : existing?.chapterKey ?? null,
        caretOffset: a.caretOffset !== undefined ? a.caretOffset : existing?.caretOffset ?? null,
        anchorOffset:
          a.anchorOffset !== undefined ? a.anchorOffset : existing?.anchorOffset ?? null,
        updatedAt: Date.now(),
      });
    }

    const list = Array.from(this.peers.values());
    setAgoraPeers(list);
    this.opts.onPresenceChange?.(list);
  }

  private handleRemoval(notice: AgoraRemovalNotice | null): void {
    this.removed = true;
    this.readOnly = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    try {
      this.socket?.close(1000, 'removed');
    } catch {
      /* ignore */
    }
    this.socket = null;
    setAgoraSyncState('removed', {
      unsyncedCount: this.unsyncedCount,
      serverAcked: false,
      errorMessage: notice?.headline ?? null,
    });
    if (notice) {
      setBlockingRemoval(notice, this.unsyncedCount);
    }
    this.opts.onRemoved?.(notice, this.unsyncedCount);
  }

  /** Broadcasts this writer's active chapter and caret offset to the circle. */
  setLocalPresence(
    chapterKey: string | null,
    caretOffset: number | null,
    anchorOffset: number | null = null,
  ): void {
    this.localChapterKey = chapterKey;
    this.localCaretOffset = caretOffset;
    this.localAnchorOffset = anchorOffset;
    this.broadcastLocalPresence();
  }

  private broadcastLocalPresence(): void {
    if (!this.isSocketOpen() || this.removed) return;
    this.sendMessage({
      type: 'awareness',
      documentName: agoraSpineDocName(this.agoraBookId),
      awareness: {
        clientId: `${this.opts.selfUserId}:${this.spine.clientID}`,
        userId: this.opts.selfUserId,
        name: this.opts.selfName,
        role: this.opts.selfRole,
        colorIndex: peerColorIndex(this.opts.selfUserId),
        chapterKey: this.localChapterKey,
        caretOffset: this.localCaretOffset,
        anchorOffset: this.localAnchorOffset,
      },
    });
  }

  /**
   * Picture sync in Agora books:
   * - If the spine references a `beuk-pic:<sha256>` whose bytes are missing locally,
   *   fetch from `GET /api/agora/books/:bookId/pictures/:sha256` and hydrate `blobs`.
   * - If the local spine has bytes not yet uploaded, upload them to the owner's
   *   picture store (`PUT /api/agora/books/:bookId/pictures/:sha256`).
   * - NEVER deletes pictures on the client (the server's 30-day sweep handles cleanup).
   */
  async reconcilePictures(): Promise<void> {
    if (this.destroyed || this.removed) return;
    const blobs = this.spine.getMap<unknown>(BLOBS);
    const meta = this.spine.getMap<unknown>(META);

    const referencedShas = new Set<string>();
    const walk = (val: unknown): void => {
      if (typeof val === 'string') {
        if (isPicRef(val)) referencedShas.add(val.slice(PIC_REF.length));
      } else if (Array.isArray(val)) {
        for (const item of val) walk(item);
      } else if (val && typeof val === 'object') {
        for (const v of Object.values(val as Record<string, unknown>)) walk(v);
      }
    };

    for (const [, rawVal] of meta.entries()) {
      walk(fromStored(rawVal));
    }

    for (const sha of referencedShas) {
      const existing = blobs.get(sha);
      if (typeof existing === 'string' && existing.length > 0) {
        if (!this.readOnly && !this.uploadedPictures.has(sha)) {
          this.uploadedPictures.add(sha);
          void uploadAgoraPicture(this.agoraBookId, sha, 'image/png', existing).catch(() => {
            this.uploadedPictures.delete(sha);
          });
        }
      } else if (!this.fetchedPictures.has(sha)) {
        this.fetchedPictures.add(sha);
        try {
          const fetched = await fetchAgoraPicture(this.agoraBookId, sha);
          if (!this.destroyed && fetched.data) {
            this.spine.transact(() => {
              blobs.set(sha, fetched.data);
            }, AGORA_PICTURE_ORIGIN);
          }
        } catch {
          this.fetchedPictures.delete(sha);
        }
      }
    }
  }

  getUnsyncedCount(): number {
    return this.unsyncedCount;
  }

  setReadOnly(readOnly: boolean): void {
    this.readOnly = readOnly;
  }

  /** Cleanly disconnects the socket and local persistence without deleting data. */
  async destroy(): Promise<void> {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.offSections?.();
    this.offBodyAttach?.();
    this.offOnline?.();
    this.offOffline?.();

    if (this.isSocketOpen()) {
      this.sendMessage({
        type: 'awareness',
        documentName: agoraSpineDocName(this.agoraBookId),
        awareness: {
          clientId: `${this.opts.selfUserId}:${this.spine.clientID}`,
          userId: this.opts.selfUserId,
          offline: true,
        },
      });
    }

    try {
      this.socket?.close(1000, 'closing');
    } catch {
      /* ignore */
    }
    this.socket = null;

    const persistences: Promise<unknown>[] = [];
    for (const entry of this.tracked.values()) {
      entry.offUpdate();
      if (entry.persistence) {
        persistences.push(entry.persistence.destroy().catch(() => undefined));
      }
    }
    this.tracked.clear();
    this.peers.clear();
    setAgoraPeers([]);
    await Promise.all(persistences);
  }
}

/**
 * Formats the honest sync-line label and accessible name for any sync state.
 * Never claims "Saved to the circle" unless `sync.serverAcked` is true.
 */
export function formatSyncLine(
  sync: AgoraSyncSnapshot,
  t: (key: string, params?: Record<string, unknown>) => string,
): { label: string; ariaLabel: string } {
  if (sync.state === 'removed') {
    const label = t('agora.status.removed');
    return { label, ariaLabel: `Agora: ${label}` };
  }
  if (sync.state === 'saved' && sync.serverAcked && sync.unsyncedCount === 0) {
    const label = t('agora.status.saved');
    return { label, ariaLabel: t('agora.status.savedAria') || 'Agora: saved to the circle' };
  }
  if (sync.state === 'offline') {
    const label =
      sync.unsyncedCount === 1
        ? t('agora.status.offlineOne')
        : sync.unsyncedCount > 1
          ? t('agora.status.offline', { n: sync.unsyncedCount })
          : t('agora.status.offlineZero');
    return { label, ariaLabel: `Agora: ${label}` };
  }
  if (sync.state === 'connecting') {
    const label = t('agora.status.connecting');
    return { label, ariaLabel: `Agora: ${label}` };
  }
  const label = t('agora.status.connected');
  return { label, ariaLabel: `Agora: ${label}` };
}

/** Helper to cleanly leave/reset active Agora book state on close. */
export function clearActiveAgoraSession(): void {
  setActiveAgoraBook(null);
  setAgoraPeers([]);
}
