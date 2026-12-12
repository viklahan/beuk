/**
 * Agora Part 1 — reactive client state store for Studio 2.0.
 *
 * Keeps Agora's runtime state completely isolated from solo books. When
 * Agora is disabled or the signed-in account is not allowed, every query
 * returns false/null so solo editing is 100% unaffected.
 */

import { useSyncExternalStore } from 'react';
import {
  isAgoraStorageKey,
  type AgoraBookDetails,
  type AgoraBookSummary,
  type AgoraPeerPresence,
  type AgoraRemovalNotice,
  type AgoraStatusResponse,
  type AgoraSyncSnapshot,
  type AgoraSyncState,
} from './types';

export interface AgoraRuntimeState {
  loaded: boolean;
  status: AgoraStatusResponse | null;
  books: AgoraBookSummary[];
  /** Currently open Agora book, if the desk holds an Agora book. */
  activeBook: AgoraBookDetails | null;
  /** Sync line state for the open Agora book. */
  sync: AgoraSyncSnapshot;
  /** Live peers in the open Agora book (excluding self). */
  peers: AgoraPeerPresence[];
  /** Pending blocking removal notice that must be confirmed before continuing. */
  blockingRemoval: {
    notice: AgoraRemovalNotice;
    unsyncedCount: number;
  } | null;
  /** Transient live presence announcements ("<Name> joined/left the circle"). */
  presenceBanner: string | null;
  /** Drawer / dialog visibility. */
  drawerOpen: boolean;
  startDialogOpen: boolean;
}

const INITIAL_SYNC: AgoraSyncSnapshot = {
  state: 'idle',
  unsyncedCount: 0,
  lastSavedAt: null,
  serverAcked: false,
  errorMessage: null,
};

let state: AgoraRuntimeState = {
  loaded: false,
  status: null,
  books: [],
  activeBook: null,
  sync: { ...INITIAL_SYNC },
  peers: [],
  blockingRemoval: null,
  presenceBanner: null,
  drawerOpen: false,
  startDialogOpen: false,
};

const listeners = new Set<() => void>();
const knownAgoraManuscriptIds = new Set<string>();
const knownAgoraBookIds = new Set<string>();

function emit(): void {
  for (const fn of listeners) fn();
}

export function getAgoraState(): AgoraRuntimeState {
  return state;
}

export function subscribeAgoraState(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useAgoraState(): AgoraRuntimeState {
  return useSyncExternalStore(subscribeAgoraState, getAgoraState, getAgoraState);
}

export function resetAgoraState(): void {
  knownAgoraManuscriptIds.clear();
  knownAgoraBookIds.clear();
  state = {
    loaded: false,
    status: null,
    books: [],
    activeBook: null,
    sync: { ...INITIAL_SYNC },
    peers: [],
    blockingRemoval: null,
    presenceBanner: null,
    drawerOpen: false,
    startDialogOpen: false,
  };
  emit();
}

export function setAgoraStatus(status: AgoraStatusResponse | null, books: AgoraBookSummary[] = []): void {
  knownAgoraManuscriptIds.clear();
  knownAgoraBookIds.clear();
  for (const b of books) {
    knownAgoraBookIds.add(b.agoraBookId);
    knownAgoraManuscriptIds.add(b.manuscriptId);
  }
  state = {
    ...state,
    loaded: true,
    status,
    books,
  };
  emit();
}

export function registerAgoraBookMapping(agoraBookId: string, manuscriptId: string): void {
  knownAgoraBookIds.add(agoraBookId);
  knownAgoraManuscriptIds.add(manuscriptId);
}

export function setActiveAgoraBook(book: AgoraBookDetails | null): void {
  if (book) {
    knownAgoraBookIds.add(book.agoraBookId);
    knownAgoraManuscriptIds.add(book.manuscriptId);
  }
  state = {
    ...state,
    activeBook: book,
    sync: book ? state.sync : { ...INITIAL_SYNC },
    peers: book ? state.peers : [],
    presenceBanner: book ? state.presenceBanner : null,
  };
  emit();
}

export function updateAgoraSync(patch: Partial<AgoraSyncSnapshot>): void {
  const next: AgoraSyncSnapshot = { ...state.sync, ...patch };
  // Enforce honesty invariant: "saved" is ONLY permitted when explicitly server-acked.
  if (next.state === 'saved' && !next.serverAcked) {
    next.state = next.unsyncedCount > 0 ? 'offline' : 'connected';
  }
  state = { ...state, sync: next };
  emit();
}

export function setAgoraSyncState(
  syncState: AgoraSyncState,
  opts: { unsyncedCount?: number; serverAcked?: boolean; errorMessage?: string | null } = {},
): void {
  const serverAcked = opts.serverAcked ?? (syncState === 'saved');
  const unsyncedCount = opts.unsyncedCount ?? state.sync.unsyncedCount;
  const resolvedState: AgoraSyncState =
    syncState === 'saved' && !serverAcked
      ? unsyncedCount > 0
        ? 'offline'
        : 'connected'
      : syncState;
  state = {
    ...state,
    sync: {
      state: resolvedState,
      unsyncedCount,
      serverAcked,
      lastSavedAt: resolvedState === 'saved' ? Date.now() : state.sync.lastSavedAt,
      errorMessage: opts.errorMessage ?? null,
    },
  };
  emit();
}

export function setAgoraPeers(peers: AgoraPeerPresence[]): void {
  state = { ...state, peers };
  emit();
}

export function setAgoraPresenceBanner(banner: string | null): void {
  state = { ...state, presenceBanner: banner };
  emit();
}

export function setBlockingRemoval(notice: AgoraRemovalNotice | null, unsyncedCount = 0): void {
  state = {
    ...state,
    blockingRemoval: notice ? { notice, unsyncedCount } : null,
    sync: notice
      ? {
          state: 'removed',
          unsyncedCount,
          lastSavedAt: state.sync.lastSavedAt,
          serverAcked: false,
          errorMessage: notice.headline,
        }
      : state.sync,
  };
  emit();
}

export function setAgoraDrawerOpen(open: boolean): void {
  if (state.drawerOpen === open) return;
  state = { ...state, drawerOpen: open };
  emit();
}

export function setAgoraStartDialogOpen(open: boolean): void {
  if (state.startDialogOpen === open) return;
  state = { ...state, startDialogOpen: open };
  emit();
}

/* ---- Guards consumed by existing Studio modules (zero-cost when Agora is off) ---- */

/** True when Agora is enabled and allowed for the current signed-in account. */
export function isAgoraAvailable(): boolean {
  return Boolean(state.status?.enabled && state.status?.allowed);
}

/**
 * True when `id` (device book id, storage key, or manuscript id) belongs to an
 * Agora book. Used by cloud.ts to bypass the solo Web Lock and turn solo cloud
 * save off for Agora books.
 */
export function isAgoraBookId(id: string | null | undefined): boolean {
  if (!id) return false;
  if (isAgoraStorageKey(id)) return true;
  if (state.activeBook && (state.activeBook.agoraBookId === id || state.activeBook.manuscriptId === id)) {
    return true;
  }
  return knownAgoraBookIds.has(id) || knownAgoraManuscriptIds.has(id);
}

/** True when the open desk book is currently an Agora book. */
export function isActiveAgoraDeskBook(): boolean {
  return state.activeBook !== null;
}

/**
 * True when the open Agora book MUST be strictly read-only in TipTap:
 * - viewer role, OR
 * - lapsed/trial/paused plan, OR
 * - removed from the circle.
 */
export function isAgoraEditorReadOnly(): boolean {
  if (state.blockingRemoval) return true;
  if (state.sync.state === 'removed') return true;
  if (!state.activeBook) return false;
  return state.activeBook.readOnly || state.activeBook.role === 'viewer';
}

export function getAgoraUnsyncedCount(): number {
  return state.sync.unsyncedCount;
}
