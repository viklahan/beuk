/**
 * Agora Part 1 — Multi-document WebSocket sync transport for Studio 2.0.
 *
 * Design invariants:
 * - ONE shared WebSocket to `/agora/ws` (AGORA_SOCKET_PATH) carries the spine (`book/<id>/spine`)
 *   and every chapter body (`book/<id>/sec/<sectionKey>`), matching the
 *   Part 1 server protocol (`src/agora/wsServer.ts`, `src/agora/hub.ts`, and
 *   shared wire types in `src/book/agoraWire.ts`).
 * - Every remote Yjs update passes through `applyRemoteUpdate(doc, bytes, origin)`
 *   so client-side Keystroke Rescue + CaretKeeper run on every remote change.
 * - Local persistence uses `agora:<agoraBookId>` (and `agora:<agoraBookId>~<key>`),
 *   never rewriting `meta.bookId`.
 * - Pending unsynced update markers are persisted in `localStorage` so the
 *   unsynced counter survives a page reload and is never reset to 0 before
 *   server ack.
 * - Updates whose serialized wire frame exceeds `AGORA_MAX_WS_PAYLOAD_BYTES`
 *   (5 MiB, shared with the server) are NEVER silently dropped: they remain
 *   counted as unsynced and surface a clear oversized warning until cleared
 *   or synced.
 * - Honest sync line: `"Saved to the circle"` is set ONLY after an explicit
 *   server acknowledgement (`stored`) when no unsynced or oversized updates
 *   remain — NEVER on a local write or local IndexedDB commit.
 * - Initial spine hydration replaces solo-clock section keys cleanly with the
 *   server's canonical spine so converting a solo book never doubles chapters.
 * - Pictures in Agora books are fetched on demand by SHA-256 and uploaded to
 *   the owner's picture store; the `blobs` map is never pushed over the socket,
 *   and client-side picture deletion (`collectBlobs`) does not run for Agora
 *   books (the server's 30-day sweep owns cleanup).
 */

import * as Y from 'yjs';
import { IndexeddbPersistence } from 'y-indexeddb';
import {
  BLOB_MARKS,
  BLOB_ORIGIN,
  BLOBS,
  attachBody,
  bodyDoc,
  bodyEntries,
  detachBody,
  observeSections,
  onBodyAttached,
  picRefsInMeta,
  removeSection,
  sectionByKey,
  sectionHasBody,
  sectionKeys,
} from '@book/editor/index.js';
import { watchBookUpdates } from '../book/store';
import { applyRemoteUpdate } from '../editor/rescueCore';
import { fetchAgoraPicture, uploadAgoraPicture } from './api';
import {
  setActiveAgoraBook,
  setAgoraPeers,
  setAgoraSyncState,
  setBlockingRemoval,
  updateAgoraSync,
} from './state';
import { AGORA_SOCKET_PATH } from '@book/agoraWire.js';
import {
  AGORA_MAX_WS_PAYLOAD_BYTES,
  agoraDeviceStorageKey,
  agoraFrameByteLength,
  peerColorIndex,
  type AgoraPeerPresence,
  type AgoraReadOnlyReason,
  type AgoraRemovalNotice,
  type AgoraRole,
  type AgoraSyncSnapshot,
  type AgoraWireMessage,
} from './types';

/** M-4 (round-5 review): how long a reconnect waits for the spine's status before it closes the socket and tries again. */
export const AGORA_SPINE_AUTH_TIMEOUT_MS = 15_000;

export { AGORA_MAX_WS_PAYLOAD_BYTES } from './types';
export type { AgoraWireMessage } from './types';

export const AGORA_REMOTE_ORIGIN = 'agora-remote';
export const AGORA_PICTURE_ORIGIN = BLOB_ORIGIN;

/** Shared maximum serialized WebSocket wire frame size in bytes (5 MiB). */
export const MAX_WS_UPDATE_BYTES = AGORA_MAX_WS_PAYLOAD_BYTES;

export interface AgoraStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

interface PersistedPendingEntry {
  docName: string;
  seq: number;
  oversized?: boolean;
  docTooLarge?: boolean;
  /** The circle answered this change with an error and did not store it (write_refused, a read-only document). */
  refused?: boolean;
}

function pendingStorageKey(agoraBookId: string): string {
  return `beuk.agora.pending.${agoraBookId}`;
}

function hydratedStorageKey(agoraBookId: string): string {
  return `beuk.agora.hydrated.${agoraBookId}`;
}

function spineExcludedSvStorageKey(agoraBookId: string): string {
  return `beuk.agora.spineSv.${agoraBookId}`;
}

function loadSpineExcludedSv(
  agoraBookId: string,
  storage: AgoraStorageLike | null,
): Map<number, number> {
  if (!storage) return new Map();
  try {
    const raw = storage.getItem(spineExcludedSvStorageKey(agoraBookId));
    if (!raw) return new Map();
    return Y.decodeStateVector(base64ToBytes(raw));
  } catch {
    return new Map();
  }
}

function saveSpineExcludedSv(
  agoraBookId: string,
  storage: AgoraStorageLike | null,
  sv: Map<number, number>,
): void {
  if (!storage) return;
  try {
    if (sv.size === 0) {
      storage.removeItem(spineExcludedSvStorageKey(agoraBookId));
    } else {
      storage.setItem(
        spineExcludedSvStorageKey(agoraBookId),
        bytesToBase64(Y.encodeStateVector(sv)),
      );
    }
  } catch {
    /* ignore storage quota failures */
  }
}

function mergeStateVectorMaps(
  base: Map<number, number>,
  extra: Map<number, number>,
): Map<number, number> {
  const out = new Map<number, number>(base);
  for (const [client, clock] of extra) {
    const cur = out.get(client) ?? 0;
    if (clock > cur) out.set(client, clock);
  }
  return out;
}

function loadHydratedCanonicalKeys(
  agoraBookId: string,
  storage: AgoraStorageLike | null,
): string[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(hydratedStorageKey(agoraBookId));
    if (!raw || raw === '1') return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((k): k is string => typeof k === 'string' && k.length > 0);
  } catch {
    return [];
  }
}

function saveHydratedCanonicalKeys(
  agoraBookId: string,
  storage: AgoraStorageLike | null,
  keys: readonly string[],
): void {
  if (!storage || keys.length === 0) return;
  try {
    storage.setItem(hydratedStorageKey(agoraBookId), JSON.stringify(keys.slice(0, 16)));
  } catch {
    /* ignore */
  }
}

function sectionIdOf(doc: Y.Doc, key: string): string | null {
  const sec = sectionByKey(doc, key);
  if (sec instanceof Y.Map) {
    const id = sec.get('id');
    return typeof id === 'string' && id.length > 0 ? id : null;
  }
  if (sec && typeof sec === 'object' && 'id' in sec) {
    const id = (sec as { id?: unknown }).id;
    return typeof id === 'string' && id.length > 0 ? id : null;
  }
  return null;
}

function resolveStorage(explicit?: AgoraStorageLike | null): AgoraStorageLike | null {
  if (explicit !== undefined) return explicit;
  if (typeof localStorage !== 'undefined') return localStorage;
  return null;
}

function loadPendingEntries(
  agoraBookId: string,
  storage: AgoraStorageLike | null,
): PersistedPendingEntry[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(pendingStorageKey(agoraBookId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is PersistedPendingEntry =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof (item as PersistedPendingEntry).docName === 'string' &&
          typeof (item as PersistedPendingEntry).seq === 'number',
      )
      .map((item) => ({
        docName: item.docName,
        seq: item.seq,
        ...(item.oversized ? { oversized: true } : {}),
        ...(item.docTooLarge ? { docTooLarge: true } : {}),
        ...(item.refused ? { refused: true } : {}),
      }));
  } catch {
    return [];
  }
}

function savePendingEntries(
  agoraBookId: string,
  storage: AgoraStorageLike | null,
  entries: readonly PersistedPendingEntry[],
): void {
  if (!storage) return;
  try {
    if (entries.length === 0) {
      storage.removeItem(pendingStorageKey(agoraBookId));
    } else {
      storage.setItem(pendingStorageKey(agoraBookId), JSON.stringify(entries));
    }
  } catch {
    /* ignore storage quota failures */
  }
}

/** Reads persisted unsynced edit count for an Agora book across reloads. */
export function readPersistedUnsyncedCount(
  agoraBookId: string,
  storage?: AgoraStorageLike | null,
): number {
  return loadPendingEntries(agoraBookId, resolveStorage(storage)).length;
}

/** Clears all persisted pending-update and hydration state for an Agora book. */
export function clearPersistedAgoraBookState(
  agoraBookId: string,
  storage?: AgoraStorageLike | null,
): void {
  const s = resolveStorage(storage);
  if (!s) return;
  try {
    s.removeItem(pendingStorageKey(agoraBookId));
    s.removeItem(hydratedStorageKey(agoraBookId));
    s.removeItem(spineExcludedSvStorageKey(agoraBookId));
  } catch {
    /* ignore */
  }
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
  /** Injectable key/value storage for persisted pending queue & hydration flag (defaults to localStorage). */
  storage?: AgoraStorageLike | null;
  onPresenceChange?: (peers: AgoraPeerPresence[]) => void;
  onRemoved?: (notice: AgoraRemovalNotice | null, unsyncedCount: number) => void;
  onReadOnlyChange?: (readOnly: boolean, reason: AgoraReadOnlyReason) => void;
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

const EMPTY_STATE_VECTOR = Y.encodeStateVector(new Y.Doc());

export function agoraSpineDocName(agoraBookId: string): string {
  return `book/${agoraBookId}/spine`;
}

export function agoraSectionDocName(agoraBookId: string, sectionKey: string): string {
  return `book/${agoraBookId}/sec/${sectionKey}`;
}

export function defaultAgoraWsUrl(): string {
  if (typeof window === 'undefined') return `ws://localhost:3000${AGORA_SOCKET_PATH}`;
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}${AGORA_SOCKET_PATH}`;
}

interface TrackedDoc {
  docName: string;
  sectionKey: string | null;
  doc: Y.Doc;
  persistence: IndexeddbPersistence | null;
}

/**
 * Coordinates one multiplexed WebSocket, spine + chapter Y.Docs, local
 * `agora:<id>` IndexedDB persistence, persisted pending-update tracking,
 * honest server-acked sync state, live peer awareness, and picture proxy syncing.
 */
export class AgoraSyncController {
  readonly agoraBookId: string;
  readonly spine: Y.Doc;
  private readonly opts: AgoraTransportOptions;
  private readonly storage: AgoraStorageLike | null;
  private readonly tracked = new Map<string, TrackedDoc>();
  private readonly peers = new Map<string, AgoraPeerPresence>();
  private readonly fetchedPictures = new Set<string>();
  private readonly uploadedPictures = new Set<string>();
  /** In-flight reconnect / sync_step_1 resync seq -> docName (never pushed into pendingEntries). */
  private readonly inFlightResyncs = new Map<number, string>();
  /** Docs whose full-state resync exceeded maxWsPayloadBytes (transient; cleared on doc stored ack). */
  private readonly resyncOversizedDocs = new Set<string>();

  private pendingEntries: PersistedPendingEntry[] = [];
  private spineExcludedSv: Map<number, number> = new Map();
  private socket: AgoraSocketLike | null = null;
  private maxWsPayloadBytes = AGORA_MAX_WS_PAYLOAD_BYTES;
  private seq = 0;
  private unsyncedCount = 0;
  private oversizedError: string | null = null;
  private spineHydrated = false;
  private awaitingSpineReconnectAuth = false;
  private spineAuthTimer: ReturnType<typeof setTimeout> | null = null;
  private destroyed = false;
  private removed = false;
  private readOnly: boolean;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectDelayMs = 800;
  private localChapterKey: string | null = null;
  private localCaretOffset: number | null = null;
  private localAnchorOffset: number | null = null;
  private offBookUpdates: (() => void) | null = null;
  private offSections: (() => void) | null = null;
  private offBodyAttach: (() => void) | null = null;
  private offOnline: (() => void) | null = null;
  private offOffline: (() => void) | null = null;

  constructor(opts: AgoraTransportOptions) {
    this.opts = opts;
    this.agoraBookId = opts.agoraBookId;
    this.spine = opts.spine;
    this.readOnly = opts.readOnly;
    this.storage = resolveStorage(opts.storage);

    this.pendingEntries = loadPendingEntries(this.agoraBookId, this.storage);
    for (const entry of this.pendingEntries) {
      if (entry.seq > this.seq) this.seq = entry.seq;
    }
    this.syncCountersFromPending();

    // A spine is already hydrated ONLY if THIS Y.Doc already holds at least one
    // canonical server section key from an earlier hydration. A freshly imported
    // solo Y.Doc (e.g. second tab opening ?book=&agora= via cloudOpenBook) mints
    // brand-new random 12-char keys and MUST hydrate cleanly from the server so
    // solo-clock and server-clock sections never double up.
    this.spineExcludedSv = loadSpineExcludedSv(this.agoraBookId, this.storage);
    const storedCanonicalKeys = loadHydratedCanonicalKeys(this.agoraBookId, this.storage);
    const localKeys = new Set(sectionKeys(this.spine));
    this.spineHydrated =
      storedCanonicalKeys.length > 0 &&
      localKeys.size > 0 &&
      storedCanonicalKeys.some((k) => localKeys.has(k));
  }

  private syncCountersFromPending(): void {
    this.unsyncedCount = this.pendingEntries.length;
    const hasDocTooLarge = this.pendingEntries.some((e) => e.docTooLarge === true);
    const hasOversized =
      this.pendingEntries.some((e) => e.oversized === true) || this.resyncOversizedDocs.size > 0;
    const hasRefused = this.pendingEntries.some((e) => e.refused === true);
    this.oversizedError = hasDocTooLarge ? 'doc_too_large' : hasRefused ? 'write_refused' : hasOversized ? 'oversized' : null;
  }

  private persistPending(): void {
    this.syncCountersFromPending();
    savePendingEntries(this.agoraBookId, this.storage, this.pendingEntries);
  }

  private markSpineHydrated(canonicalKeys: readonly string[]): void {
    this.spineHydrated = true;
    saveHydratedCanonicalKeys(this.agoraBookId, this.storage, canonicalKeys);
  }

  private enableDocPersistence(docName: string): void {
    const entry = this.tracked.get(docName);
    if (!entry || entry.persistence !== null) return;
    const persistLocal = this.opts.persistLocal !== false && typeof indexedDB !== 'undefined';
    if (!persistLocal) return;
    const baseKey = agoraDeviceStorageKey(this.agoraBookId);
    const dbName = entry.sectionKey ? `${baseKey}~${entry.sectionKey}` : baseKey;
    entry.persistence = new IndexeddbPersistence(dbName, entry.doc);
  }

  /** Starts local persistence, attaches spine & bodies, and opens the socket. */
  start(): void {
    if (this.destroyed) return;
    const spineName = agoraSpineDocName(this.agoraBookId);
    // Never attach IndexedDB persistence to an unhydrated solo spine before
    // canonical hydration completes, or y-indexeddb would merge stored server
    // keys directly on top of solo-clock keys and double every page.
    this.attachDoc(spineName, null, this.spine, this.spineHydrated);

    if (this.spineHydrated) {
      for (const [key, doc] of bodyEntries(this.spine)) {
        this.attachDoc(agoraSectionDocName(this.agoraBookId, key), key, doc, true);
      }
      this.ensureSectionDocs();
    }

    this.offBookUpdates = watchBookUpdates(this.spine, (docKey, update, origin, doc, tr) => {
      this.handleBookUpdate(docKey, update, origin, doc, tr);
    });

    this.offBodyAttach = onBodyAttached(this.spine, (key, doc) => {
      if (!this.spineHydrated) return;
      const name = agoraSectionDocName(this.agoraBookId, key);
      this.attachDoc(name, key, doc);
      this.sendSyncStep1(name, doc);
    });

    this.offSections = observeSections(this.spine, () => {
      if (this.spineHydrated) {
        this.ensureSectionDocs();
      }
      void this.reconcilePictures();
    });
    void this.reconcilePictures();

    if (typeof window !== 'undefined') {
      const onOnline = () => {
        if (!this.destroyed && !this.removed) {
          this.reconnectDelayMs = 800;
          this.connect();
        }
      };
      const onOffline = () => {
        if (this.destroyed || this.removed) return;
        // navigator.onLine is only a hint: verify reachability before tearing down a live socket.
        if (typeof globalThis.fetch === 'function') {
          void globalThis
            .fetch('/api/health', { cache: 'no-store' })
            .then((res) => {
              if (res.ok) return;
              this.handleConfirmedOffline();
            })
            .catch(() => {
              this.handleConfirmedOffline();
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

  private untrackDoc(docName: string): void {
    const entry = this.tracked.get(docName);
    if (!entry) return;
    if (entry.persistence) {
      void entry.persistence.destroy().catch(() => undefined);
    }
    this.tracked.delete(docName);
  }

  private isBlobsOnlyTransaction(doc: Y.Doc, tr: Y.Transaction | undefined): boolean {
    if (!tr || !tr.changed || tr.changed.size === 0) return false;
    const blobsMap = doc.share.get(BLOBS);
    const marksMap = doc.share.get(BLOB_MARKS);
    for (const changedType of tr.changed.keys()) {
      if (changedType !== blobsMap && changedType !== marksMap) {
        return false;
      }
    }
    return true;
  }

  private attachDoc(
    docName: string,
    sectionKey: string | null,
    doc: Y.Doc,
    enablePersistence = true,
  ): void {
    if (this.tracked.has(docName)) return;

    const persistLocal =
      enablePersistence && this.opts.persistLocal !== false && typeof indexedDB !== 'undefined';
    const baseKey = agoraDeviceStorageKey(this.agoraBookId);
    const dbName = sectionKey ? `${baseKey}~${sectionKey}` : baseKey;
    const initialPersistence = persistLocal ? new IndexeddbPersistence(dbName, doc) : null;

    this.tracked.set(docName, {
      docName,
      sectionKey,
      doc,
      persistence: initialPersistence,
    });
  }

  private handleBookUpdate(
    docKey: string,
    update: Uint8Array,
    origin: unknown,
    doc: Y.Doc,
    tr?: Y.Transaction,
  ): void {
    if (this.destroyed || this.removed) return;
    const docName =
      docKey === ''
        ? agoraSpineDocName(this.agoraBookId)
        : agoraSectionDocName(this.agoraBookId, docKey);
    const entry = this.tracked.get(docName);
    if (!entry || entry.doc !== doc) return;
    const sectionKey = entry.sectionKey;

    // Ignore remote updates, local IndexedDB hydration, and picture blob-store writes.
    const isPictureOrBlobWrite =
      origin === AGORA_PICTURE_ORIGIN || (sectionKey === null && this.isBlobsOnlyTransaction(doc, tr));
    if (isPictureOrBlobWrite && sectionKey === null && tr?.afterState) {
      const hasPendingSpine = this.pendingEntries.some((e) => e.docName === docName && !e.oversized);
      if (!hasPendingSpine) {
        this.spineExcludedSv = mergeStateVectorMaps(this.spineExcludedSv, tr.afterState);
        saveSpineExcludedSv(this.agoraBookId, this.storage, this.spineExcludedSv);
      }
      return;
    }
    if (
      origin === AGORA_REMOTE_ORIGIN ||
      (entry.persistence !== null && origin === entry.persistence) ||
      isPictureOrBlobWrite
    ) {
      return;
    }
    if (this.readOnly) {
      // Read-only members never push updates to the circle.
      return;
    }

    const nextSeq = ++this.seq;
    const frame = JSON.stringify({
      type: 'update',
      documentName: docName,
      payload: bytesToBase64(update),
      seq: nextSeq,
    } satisfies AgoraWireMessage);
    if (agoraFrameByteLength(frame) > this.maxWsPayloadBytes) {
      // Never silently drop oversized frames: persist as unsynced & surface a clear warning.
      this.pendingEntries.push({ docName, seq: nextSeq, oversized: true });
      this.persistPending();
      updateAgoraSync({
        state: this.isSocketOpen() ? 'connected' : 'offline',
        unsyncedCount: this.unsyncedCount,
        serverAcked: false,
        oversizedError: this.oversizedError,
      });
      return;
    }

    this.pendingEntries.push({ docName, seq: nextSeq });
    this.persistPending();

    if (this.isSocketOpen()) {
      // Sent to server, but NOT yet "Saved to the circle" until server acks!
      updateAgoraSync({
        state: 'connected',
        unsyncedCount: this.unsyncedCount,
        serverAcked: false,
        oversizedError: this.oversizedError,
      });
      this.sendRawFrame(frame);
    } else {
      setAgoraSyncState('offline', {
        unsyncedCount: this.unsyncedCount,
        serverAcked: false,
        oversizedError: this.oversizedError,
      });
    }

    if (sectionKey === null) {
      void this.reconcilePictures();
    }
  }

  private handleConfirmedOffline(): void {
    if (this.destroyed || this.removed) return;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    const stale = this.socket;
    this.socket = null;
    this.inFlightResyncs.clear();
    if (stale) {
      try {
        stale.close(1000, 'offline');
      } catch {
        /* ignore */
      }
    }
    setAgoraSyncState('offline', {
      unsyncedCount: this.unsyncedCount,
      serverAcked: false,
      oversizedError: this.oversizedError,
    });
    this.scheduleReconnect();
  }

  private isSocketOpen(): boolean {
    return this.socket !== null && this.socket.readyState === 1;
  }

  private sendRawFrame(serializedFrame: string): void {
    if (!this.isSocketOpen()) return;
    try {
      this.socket!.send(serializedFrame);
    } catch {
      /* socket dropped mid-send; close handler transitions to offline */
    }
  }

  private sendMessage(msg: AgoraWireMessage): void {
    this.sendRawFrame(JSON.stringify(msg));
  }

  private sendSyncStep1(docName: string, doc: Y.Doc, empty = false): void {
    if (!this.isSocketOpen()) return;
    const sv = empty ? EMPTY_STATE_VECTOR : Y.encodeStateVector(doc);
    this.sendMessage({
      type: 'sync_step_1',
      documentName: docName,
      payload: bytesToBase64(sv),
    });
  }

  private sendResyncUpdate(
    docName: string,
    payloadBytes: Uint8Array,
    type: 'update' | 'sync_step_2',
  ): void {
    const seq = ++this.seq;
    const frame = JSON.stringify({
      type,
      documentName: docName,
      payload: bytesToBase64(payloadBytes),
      seq,
    } satisfies AgoraWireMessage);
    if (agoraFrameByteLength(frame) > this.maxWsPayloadBytes) {
      // Do not permanently taint small pending edits as oversized when a full-state reconnect
      // resync exceeds the frame cap; the smaller diff sent in response to `sync_step_1` can
      // still succeed and clear `resyncOversizedDocs` upon `stored` ack.
      this.resyncOversizedDocs.add(docName);
      this.syncCountersFromPending();
      updateAgoraSync({
        state: this.isSocketOpen() ? 'connected' : 'offline',
        unsyncedCount: this.unsyncedCount,
        serverAcked: false,
        oversizedError: this.oversizedError,
      });
      return;
    }

    // Track reconnect / sync_step_1 resync seqs separately so reconnecting NEVER inflates unsyncedCount.
    this.inFlightResyncs.set(seq, docName);
    this.sendRawFrame(frame);
  }

  /** Opens (or reopens) the shared WebSocket to `/agora/ws`. */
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
      oversizedError: this.oversizedError,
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
        oversizedError: this.oversizedError,
      });

      const spineName = agoraSpineDocName(this.agoraBookId);
      const spineTracked = this.tracked.get(spineName);

      if (!this.spineHydrated) {
        // First connection for this book on this device: request the server's
        // canonical spine cleanly so solo-clock section keys never double up.
        if (spineTracked) {
          this.sendSyncStep1(spineTracked.docName, spineTracked.doc, true);
        }
        this.broadcastLocalPresence();
        return;
      }

      // Reconnect order (already hydrated): authenticate the spine FIRST so the
      // server populates `conn.bookAuths` for this book before we send chapter
      // sync/resync frames — preventing large books (300+ chapters) from hitting
      // the pre-auth queue limit (`4408`).
      const pendingDocs = new Set(
        this.pendingEntries.filter((e) => !e.oversized).map((e) => e.docName),
      );
      if (spineTracked) {
        this.awaitingSpineReconnectAuth = true;
        // M-4: a spine status that never comes (its auth answered with an error, or not at all) would leave the
        // chapters un-synced on this socket for good: give up after a while and reconnect, with the usual backoff
        this.clearSpineAuthTimer();
        this.spineAuthTimer = setTimeout(() => {
          this.spineAuthTimer = null;
          if (this.destroyed || this.socket !== ws || !this.awaitingSpineReconnectAuth) return;
          ws.close(4000, 'spine_auth_timeout');
        }, AGORA_SPINE_AUTH_TIMEOUT_MS);
        this.sendSyncStep1(spineTracked.docName, spineTracked.doc);
        if (!this.readOnly && pendingDocs.has(spineTracked.docName)) {
          const spineDiff = this.encodeDocDiffForServer(spineTracked, null);
          if (spineDiff.byteLength > 2) {
            this.sendResyncUpdate(spineTracked.docName, spineDiff, 'update');
          }
        }
      } else {
        this.flushChapterReconnectSync();
      }
    };

    ws.onmessage = (ev) => {
      if (this.destroyed || this.socket !== ws) return;
      this.handleRawMessage(ev.data);
    };

    ws.onclose = (ev) => {
      if (this.destroyed || this.socket !== ws) return;
      this.socket = null;
      this.awaitingSpineReconnectAuth = false;
      this.clearSpineAuthTimer();
      this.inFlightResyncs.clear();
      // 4403 / 4401 = explicit server refusal / removal from circle
      if (ev.code === 4403 || ev.reason === 'removed' || ev.reason === 'not_member') {
        this.handleRemoval(null);
        return;
      }
      setAgoraSyncState('offline', {
        unsyncedCount: this.unsyncedCount,
        serverAcked: false,
        oversizedError: this.oversizedError,
      });
      this.scheduleReconnect();
    };

    ws.onerror = () => {
      /* onclose follows and transitions cleanly to offline + backoff */
    };
  }

  private clearSpineAuthTimer(): void {
    if (this.spineAuthTimer) {
      clearTimeout(this.spineAuthTimer);
      this.spineAuthTimer = null;
    }
  }

  private flushChapterReconnectSync(): void {
    if (this.destroyed || this.removed || !this.isSocketOpen()) return;
    const spineName = agoraSpineDocName(this.agoraBookId);
    const pendingDocs = new Set(
      this.pendingEntries.filter((e) => !e.oversized).map((e) => e.docName),
    );
    const hasUnsynced = pendingDocs.size > 0;
    for (const entry of this.tracked.values()) {
      if (entry.docName === spineName) continue;
      this.sendSyncStep1(entry.docName, entry.doc);
      if (!this.readOnly && hasUnsynced && pendingDocs.has(entry.docName)) {
        this.sendResyncUpdate(entry.docName, Y.encodeStateAsUpdate(entry.doc), 'update');
      }
    }
    this.broadcastLocalPresence();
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

  /** Replaces pre-hydration solo-clock sections with the canonical server spine. */
  private hydrateInitialSpine(serverBytes: Uint8Array): void {
    const existingKeys = sectionKeys(this.spine);
    let serverKeys: string[] = [];
    const serverSectionIds = new Set<string>();
    try {
      const probe = new Y.Doc();
      Y.applyUpdate(probe, serverBytes);
      serverKeys = sectionKeys(probe);
      for (const sk of serverKeys) {
        const sid = sectionIdOf(probe, sk);
        if (sid) serverSectionIds.add(sid);
      }
      probe.destroy();
    } catch {
      serverKeys = [];
    }

    if (existingKeys.length > 0 && serverKeys.length > 0) {
      const serverKeySet = new Set(serverKeys);
      const hasAnyCanonicalKey = existingKeys.some((k) => serverKeySet.has(k));
      const keysToRemove = hasAnyCanonicalKey
        ? existingKeys.filter((k) => {
            if (serverKeySet.has(k)) return false;
            const localId = sectionIdOf(this.spine, k);
            return localId !== null && serverSectionIds.has(localId);
          })
        : existingKeys;

      if (keysToRemove.length > 0) {
        this.spine.transact(() => {
          for (const oldKey of keysToRemove) {
            removeSection(this.spine, oldKey);
            detachBody(this.spine, oldKey);
            this.untrackDoc(agoraSectionDocName(this.agoraBookId, oldKey));
          }
        }, AGORA_REMOTE_ORIGIN);
      }
    }

    applyRemoteUpdate(this.spine, serverBytes, AGORA_REMOTE_ORIGIN);
    // Record the complete post-hydration spine state vector as excluded baseline so
    // pre-hydration solo-import history and local picture `blobs` (> 4 MB) are NEVER
    // pushed back to the server in response to sync_step_1 or on reconnect.
    this.spineExcludedSv = mergeStateVectorMaps(
      this.spineExcludedSv,
      Y.decodeStateVector(Y.encodeStateVector(this.spine)),
    );
    saveSpineExcludedSv(this.agoraBookId, this.storage, this.spineExcludedSv);
    const canonicalKeys = serverKeys.length > 0 ? serverKeys : sectionKeys(this.spine);
    this.markSpineHydrated(canonicalKeys);
    this.enableDocPersistence(agoraSpineDocName(this.agoraBookId));
    this.ensureSectionDocs();
    void this.reconcilePictures();
  }

  /**
   * Encodes the update diff to push to the server for a tracked doc.
   * For the spine, merges `spineExcludedSv` into `remoteSv` so pre-hydration
   * solo-import history and local `blobs` binary payloads are never pushed over WS.
   */
  private encodeDocDiffForServer(target: TrackedDoc, remoteSvBytes: Uint8Array | null): Uint8Array {
    if (target.sectionKey === null && this.spineExcludedSv.size > 0) {
      const base =
        remoteSvBytes && remoteSvBytes.byteLength > 0
          ? Y.decodeStateVector(remoteSvBytes)
          : new Map<number, number>();
      const merged = mergeStateVectorMaps(base, this.spineExcludedSv);
      return Y.encodeStateAsUpdate(target.doc, Y.encodeStateVector(merged));
    }
    return remoteSvBytes && remoteSvBytes.byteLength > 0
      ? Y.encodeStateAsUpdate(target.doc, remoteSvBytes)
      : Y.encodeStateAsUpdate(target.doc);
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

    if (msg.type === 'status') {
      if (
        typeof msg.maxPayloadBytes === 'number' &&
        Number.isFinite(msg.maxPayloadBytes) &&
        msg.maxPayloadBytes >= 1024
      ) {
        this.maxWsPayloadBytes = Math.min(
          AGORA_MAX_WS_PAYLOAD_BYTES,
          Math.floor(msg.maxPayloadBytes),
        );
      }
      if (typeof msg.readOnly === 'boolean') {
        this.readOnly = msg.readOnly;
        this.opts.onReadOnlyChange?.(msg.readOnly, msg.readOnlyReason ?? null);
      }
      if (this.awaitingSpineReconnectAuth && msg.documentName === agoraSpineDocName(this.agoraBookId)) {
        this.awaitingSpineReconnectAuth = false;
        this.clearSpineAuthTimer();
        this.flushChapterReconnectSync();
      }
      return;
    }

    // The circle did not store an update. src/agora/wsServer.ts answers such an update with an error that echoes its
    // seq (write_refused, a read-only document, a closed connection); a sign-in error carries no seq and is not this.
    // The change stays on this device, marked, and the line says it is not saved: a later save of another change
    // never paints it green, and only an accepted resync of its chapter (the circle then holds it) clears it.
    if (msg.type === 'error' && typeof msg.seq === 'number' && msg.code !== 'doc_too_large') {
      const seq = msg.seq;
      const resyncDoc = this.inFlightResyncs.get(seq);
      this.inFlightResyncs.delete(seq);
      const exact = this.pendingEntries.find((e) => e.seq === seq);
      const forResync =
        resyncDoc !== undefined ? this.pendingEntries.filter((e) => e.docName === resyncDoc && !e.oversized) : [];
      if (exact) exact.refused = true;
      else if (forResync.length > 0) for (const e of forResync) e.refused = true;
      else this.pendingEntries.push({ docName: msg.documentName, seq, refused: true });
      console.warn(`[agora] the circle did not store a change to ${msg.documentName}: ${msg.code ?? 'refused'}${msg.message ? ' (' + msg.message + ')' : ''}`);
      this.persistPending();
      updateAgoraSync({
        state: this.isSocketOpen() ? 'connected' : 'offline',
        unsyncedCount: this.unsyncedCount,
        serverAcked: false,
        errorMessage: msg.message ?? null,
        oversizedError: this.oversizedError,
      });
      return;
    }

    if (msg.type === 'error' && msg.code === 'doc_too_large') {
      if (typeof msg.seq === 'number') {
        this.inFlightResyncs.delete(msg.seq);
      }
      const docName = msg.documentName;
      let marked = false;
      if (typeof msg.seq === 'number') {
        const exact = this.pendingEntries.find((e) => e.seq === msg.seq);
        if (exact) {
          exact.docTooLarge = true;
          marked = true;
        }
      }
      if (!marked) {
        const forDoc = this.pendingEntries.filter((e) => e.docName === docName && !e.oversized);
        if (forDoc.length > 0) {
          for (const e of forDoc) e.docTooLarge = true;
          marked = true;
        }
      }
      if (!marked) {
        this.pendingEntries.push({
          docName,
          seq: typeof msg.seq === 'number' ? msg.seq : ++this.seq,
          docTooLarge: true,
        });
      }
      this.persistPending();
      updateAgoraSync({
        state: this.isSocketOpen() ? 'connected' : 'offline',
        unsyncedCount: this.unsyncedCount,
        serverAcked: false,
        errorMessage: msg.message ?? null,
        oversizedError: this.oversizedError,
      });
      return;
    }

    if (msg.type === 'stored') {
      if (typeof msg.seq === 'number') {
        const ackSeq = msg.seq;
        const resyncDoc = this.inFlightResyncs.get(ackSeq);
        if (resyncDoc !== undefined) {
          this.inFlightResyncs.delete(ackSeq);
          this.resyncOversizedDocs.delete(resyncDoc);
          // Acknowledging a full-state/doc resync commits all earlier non-oversized pending edits on that doc.
          this.pendingEntries = this.pendingEntries.filter(
            (e) => e.oversized || !(e.docName === resyncDoc && e.seq <= ackSeq),
          );
        } else {
          const matched = this.pendingEntries.find((e) => !e.oversized && e.seq === ackSeq);
          if (matched) {
            this.resyncOversizedDocs.delete(matched.docName);
            // Acknowledging a doc update clears earlier entries for that doc too, except a change the circle did not store
          // (refused, or too large: the server measures against the copy it holds, so a later small change fits and is
          // stored without it). Only an accepted resync of the chapter, above, clears those.
            this.pendingEntries = this.pendingEntries.filter(
              (e) =>
                e.oversized ||
                e.refused ||
                e.docTooLarge ||
                (e.seq !== ackSeq && !(e.docName === matched.docName && e.seq <= ackSeq)),
            );
          } else if (msg.documentName) {
            this.resyncOversizedDocs.delete(msg.documentName);
          }
        }
      } else {
        this.inFlightResyncs.clear();
        this.resyncOversizedDocs.clear();
        this.pendingEntries = this.pendingEntries.filter((e) => e.oversized || e.refused || e.docTooLarge);
      }
      this.persistPending();

      if (this.pendingEntries.length === 0 && this.resyncOversizedDocs.size === 0) {
        // ONLY here — after explicit server acknowledgement with zero unsynced/oversized items —
        // may we claim "Saved to the circle".
        setAgoraSyncState('saved', {
          unsyncedCount: 0,
          serverAcked: true,
          errorMessage: null,
          oversizedError: null,
        });
      } else {
        updateAgoraSync({
          state: 'connected',
          unsyncedCount: this.unsyncedCount,
          serverAcked: false,
          oversizedError: this.oversizedError,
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

      if (target.sectionKey === null && !this.spineHydrated && msg.type === 'sync_step_2') {
        this.hydrateInitialSpine(bytes);
      } else {
        // CRITICAL: route every remote update through applyRemoteUpdate so Keystroke Rescue runs!
        applyRemoteUpdate(target.doc, bytes, AGORA_REMOTE_ORIGIN);
        if (target.sectionKey === null) {
          this.ensureSectionDocs();
          void this.reconcilePictures();
        }
      }

      if (
        msg.type === 'sync_step_2' &&
        this.pendingEntries.length === 0 &&
        this.resyncOversizedDocs.size === 0
      ) {
        setAgoraSyncState('connected', {
          unsyncedCount: 0,
          serverAcked: false,
          oversizedError: null,
        });
      }
      return;
    }

    if (msg.type === 'sync_step_1' && msg.payload) {
      const target = this.tracked.get(msg.documentName);
      if (!target || this.readOnly) return;
      // Never push solo-clock spine entries to the server before initial canonical hydration.
      if (!this.spineHydrated) return;
      const remoteSv = base64ToBytes(msg.payload);
      const diff = this.encodeDocDiffForServer(target, remoteSv);
      if (diff.byteLength > 2) {
        this.sendResyncUpdate(msg.documentName, diff, 'sync_step_2');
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
      oversizedError: this.oversizedError,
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
    const referencedShas = picRefsInMeta(this.spine);

    for (const sha of referencedShas) {
      const existing = blobs.get(sha);
      let existingData: string | null = null;
      let existingMediaType = 'image/png';
      if (typeof existing === 'string' && existing.length > 0) {
        existingData = existing;
      } else if (
        existing &&
        typeof existing === 'object' &&
        typeof (existing as { data?: unknown }).data === 'string' &&
        ((existing as { data: string }).data.length > 0)
      ) {
        existingData = (existing as { data: string }).data;
        if (typeof (existing as { mediaType?: unknown }).mediaType === 'string') {
          existingMediaType = (existing as { mediaType: string }).mediaType;
        }
      }

      if (existingData) {
        if (!this.readOnly && !this.uploadedPictures.has(sha)) {
          this.uploadedPictures.add(sha);
          void uploadAgoraPicture(this.agoraBookId, sha, existingMediaType, existingData).catch(
            () => {
              this.uploadedPictures.delete(sha);
            },
          );
        }
      } else if (!this.fetchedPictures.has(sha)) {
        this.fetchedPictures.add(sha);
        try {
          const fetched = await fetchAgoraPicture(this.agoraBookId, sha);
          if (!this.destroyed && fetched.data) {
            this.spine.transact(() => {
              blobs.set(sha, {
                mediaType: fetched.mediaType || 'image/png',
                data: fetched.data,
              });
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

  getOversizedError(): string | null {
    return this.oversizedError;
  }

  isReadOnly(): boolean {
    return this.readOnly;
  }

  setReadOnly(readOnly: boolean): void {
    this.readOnly = readOnly;
  }

  /** Cleanly disconnects the socket and local persistence without deleting persisted unsynced queue. */
  async destroy(): Promise<void> {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.clearSpineAuthTimer();
    this.offBookUpdates?.();
    this.offBookUpdates = null;
    this.offSections?.();
    this.offBodyAttach?.();
    this.offOnline?.();
    this.offOffline?.();
    this.inFlightResyncs.clear();
    this.resyncOversizedDocs.clear();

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
 * Never claims "Saved to the circle" unless `sync.serverAcked` is true and
 * there are no unsynced or oversized updates pending.
 */
export function formatSyncLine(
  sync: AgoraSyncSnapshot,
  t: (key: string, params?: Record<string, unknown>) => string,
): { label: string; ariaLabel: string } {
  if (sync.state === 'removed') {
    const label = t('agora.status.removed');
    return { label, ariaLabel: `Agora: ${label}` };
  }
  if (sync.oversizedError === 'doc_too_large') {
    const label =
      sync.unsyncedCount <= 1
        ? t('agora.docTooLargeOne')
        : t('agora.docTooLarge', { n: sync.unsyncedCount });
    return { label, ariaLabel: `Agora: ${label}` };
  }
  if (sync.oversizedError === 'write_refused') {
    const label =
      sync.unsyncedCount <= 1
        ? t('agora.writeRefusedOne')
        : t('agora.writeRefused', { n: sync.unsyncedCount });
    return { label, ariaLabel: `Agora: ${label}` };
  }
  if (sync.oversizedError) {
    const label =
      sync.unsyncedCount <= 1
        ? t('agora.updateTooLargeOne')
        : t('agora.updateTooLarge', { n: sync.unsyncedCount });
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
