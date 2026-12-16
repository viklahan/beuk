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

import type { SaveShelfResult } from './conversion';

export interface AgoraHostActions {
  saveShelfFirst: () => Promise<SaveShelfResult>;
  refreshStatus: () => Promise<void>;
  openDrawer: (initialPrompt?: 'close' | 'leave' | null) => void;
  openFeedback: (tab?: 'chapter' | 'book') => void;
  jumpToPeer: (peer: AgoraPeerPresence) => void;
  toggleFollowPeer: (peer: AgoraPeerPresence) => void;
}

let hostActions: AgoraHostActions | null = null;

export function registerAgoraActions(actions: AgoraHostActions | null): void {
  hostActions = actions;
}

export function getAgoraActions(): AgoraHostActions | null {
  return hostActions;
}

export interface AgoraRuntimeState {
  loaded: boolean;
  /** True when the server answered /api/agora/status with 200 or 401 (false on 404 / AGORA_ENABLED=false). */
  serverAvailable: boolean;
  /** True when Agora is enabled on the server, but the visitor is signed out (401). */
  authRequired: boolean;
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
  /** Dedicated Studio Feedback panel state (Ask 7.2). */
  feedbackOpen: boolean;
  feedbackTab: 'chapter' | 'book';
  /** Local-only peer userId currently being followed (Ask 7.3 — never broadcast, never locks). */
  followingPeerId: string | null;
  /** Agora Part 3: a comment the address asked for (?comment=, the "assigned to you" email); the Feedback panel opens at
   *  it once it is in the book, then clears this. */
  pendingCommentId: string | null;
}

const INITIAL_SYNC: AgoraSyncSnapshot = {
  state: 'idle',
  unsyncedCount: 0,
  lastSavedAt: null,
  serverAcked: false,
  errorMessage: null,
  oversizedError: null,
};

let state: AgoraRuntimeState = {
  loaded: false,
  serverAvailable: false,
  authRequired: false,
  status: null,
  books: [],
  activeBook: null,
  sync: { ...INITIAL_SYNC },
  peers: [],
  blockingRemoval: null,
  presenceBanner: null,
  drawerOpen: false,
  startDialogOpen: false,
  feedbackOpen: false,
  feedbackTab: 'chapter',
  followingPeerId: null,
  pendingCommentId: null,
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
    serverAvailable: false,
    authRequired: false,
    status: null,
    books: [],
    activeBook: null,
    sync: { ...INITIAL_SYNC },
    peers: [],
    blockingRemoval: null,
    presenceBanner: null,
    drawerOpen: false,
    startDialogOpen: false,
    feedbackOpen: false,
    feedbackTab: 'chapter',
    followingPeerId: null,
  pendingCommentId: null,
  };
  emit();
}

export function setAgoraAuthRequired(): void {
  knownAgoraManuscriptIds.clear();
  knownAgoraBookIds.clear();
  state = {
    ...state,
    loaded: true,
    serverAvailable: true,
    authRequired: true,
    status: null,
    books: [],
    activeBook: null,
  };
  emit();
}

export function setAgoraStatus(
  status: AgoraStatusResponse | null,
  books: AgoraBookSummary[] = [],
  serverAvailable = Boolean(status?.enabled),
): void {
  knownAgoraManuscriptIds.clear();
  knownAgoraBookIds.clear();
  for (const b of books) {
    knownAgoraBookIds.add(b.agoraBookId);
    knownAgoraManuscriptIds.add(b.manuscriptId);
  }
  state = {
    ...state,
    loaded: true,
    serverAvailable,
    authRequired: false,
    status,
    books,
  };
  emit();
}

/** True when the Export -> Archiving and Sharing Agora section should be mounted. */
export function isAgoraExportVisible(s: AgoraRuntimeState = state): boolean {
  if (!s.serverAvailable) return false;
  if (s.authRequired) return true;
  return Boolean(s.status?.enabled && s.status?.allowed);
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
    feedbackOpen: book ? state.feedbackOpen : false,
    followingPeerId: book ? state.followingPeerId : null,
  };
  emit();
}

export function updateAgoraSync(patch: Partial<AgoraSyncSnapshot>): void {
  const next: AgoraSyncSnapshot = { ...state.sync, ...patch };
  // Enforce honesty invariant: "saved" is ONLY permitted when explicitly server-acked and nothing oversized is waiting.
  if (next.state === 'saved' && (!next.serverAcked || next.unsyncedCount > 0 || next.oversizedError)) {
    next.state = next.unsyncedCount > 0 ? 'offline' : 'connected';
  }
  state = { ...state, sync: next };
  emit();
}

export function setAgoraSyncState(
  syncState: AgoraSyncState,
  opts: {
    unsyncedCount?: number;
    serverAcked?: boolean;
    errorMessage?: string | null;
    oversizedError?: string | null;
  } = {},
): void {
  const serverAcked = opts.serverAcked ?? (syncState === 'saved');
  const unsyncedCount = opts.unsyncedCount ?? state.sync.unsyncedCount;
  const oversizedError =
    opts.oversizedError !== undefined ? opts.oversizedError : state.sync.oversizedError;
  const resolvedState: AgoraSyncState =
    syncState === 'saved' && (!serverAcked || unsyncedCount > 0 || Boolean(oversizedError))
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
      oversizedError,
    },
  };
  emit();
}

export function setAgoraPeers(peers: AgoraPeerPresence[]): void {
  const stillHere =
    state.followingPeerId !== null && peers.some((p) => p.userId === state.followingPeerId);
  state = {
    ...state,
    peers,
    followingPeerId: stillHere ? state.followingPeerId : null,
  };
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
          oversizedError: state.sync.oversizedError,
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

export function setAgoraFeedbackOpen(open: boolean, tab?: 'chapter' | 'book'): void {
  const nextTab = tab ?? state.feedbackTab;
  if (state.feedbackOpen === open && state.feedbackTab === nextTab) return;
  state = { ...state, feedbackOpen: open, feedbackTab: nextTab };
  emit();
}

export function setAgoraFeedbackTab(tab: 'chapter' | 'book'): void {
  if (state.feedbackTab === tab) return;
  state = { ...state, feedbackTab: tab };
  emit();
}

export function setPendingAgoraComment(commentId: string | null): void {
  if (state.pendingCommentId === commentId) return;
  state = { ...state, pendingCommentId: commentId };
  emit();
}

export function setFollowingPeerId(userId: string | null): void {
  if (state.followingPeerId === userId) return;
  state = { ...state, followingPeerId: userId };
  emit();
}

export function stopFollowingPeer(): void {
  if (state.followingPeerId === null) return;
  state = { ...state, followingPeerId: null };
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

/** V 2026-12-16: "Limit export to owner and co-authors." In a circle only the owner and co-authors take the book away
 *  (every Export format, share links, ARC, a backup file); a reviewer, a viewer or an editor reads it in the studio.
 *  No circle book open: export as ever. (The text is readable all the same: this is the studio's door, not a lock.) */
export function isAgoraExportAllowed(book = state.activeBook): boolean {
  if (!book) return true;
  return book.role === 'owner' || book.role === 'co_author';
}

/** The paused-plan note's key: "Reading and exporting stay open" is true only for those who may export. */
export function agoraLapsedNoteKey(book: AgoraBookDetails): 'agora.lapsedReadOnly' | 'agora.lapsedNoExport' {
  return isAgoraExportAllowed(book) ? 'agora.lapsedReadOnly' : 'agora.lapsedNoExport';
}

/**
 * True when the open Agora book MUST be strictly read-only in TipTap:
 * - viewer or reviewer role (reviewers comment via REST, never edit prose), OR
 * - lapsed/trial/paused plan, OR
 * - removed from the circle.
 */
export function isAgoraEditorReadOnly(): boolean {
  if (state.blockingRemoval) return true;
  if (state.sync.state === 'removed') return true;
  if (!state.activeBook) return false;
  return (
    state.activeBook.readOnly ||
    state.activeBook.role === 'viewer' ||
    state.activeBook.role === 'reviewer'
  );
}

/** True when the current user can post/reply to margin comments in the active Agora book. */
export function canAgoraComment(book = state.activeBook): boolean {
  if (!book || state.blockingRemoval || state.sync.state === 'removed') return false;
  if (!book.paid) return false;
  return book.role === 'owner' || book.role === 'co_author' || book.role === 'reviewer';
}

export function getAgoraUnsyncedCount(): number {
  return state.sync.unsyncedCount;
}
