/**
 * Agora Part 1 — Studio 2.0 shared types.
 *
 * All wire types are imported directly from the single shared contract in
 * `@book/agoraWire.js` (`src/book/agoraWire.ts`) so server and Studio never drift.
 *
 * Strictly scoped to Part 1 (live multi-writer co-writing):
 * no suggestions, conversations, who-wrote-what, or stages.
 */

export type {
  AgoraAccessState,
  AgoraBookDetails,
  AgoraBookSummary,
  AgoraCloseCircleResponse,
  AgoraInviteCreated,
  AgoraInviteSummary,
  AgoraMember,
  AgoraPeerPresence,
  AgoraReadOnlyReason,
  AgoraRemovalNotice,
  AgoraRemovalReason,
  AgoraRole,
  AgoraSnapshotFull,
  AgoraSnapshotKind,
  AgoraSnapshotMeta,
  AgoraStatusResponse,
  AgoraWireMessage,
} from '@book/agoraWire.js';

export type AgoraSyncState =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'offline'
  | 'saved'
  | 'removed';

export interface AgoraSyncSnapshot {
  state: AgoraSyncState;
  unsyncedCount: number;
  lastSavedAt: number | null;
  serverAcked: boolean;
  errorMessage: string | null;
  /** Non-null when one or more local updates exceeded the 4 MB wire limit. */
  oversizedError: string | null;
}

/**
 * Deterministic color slot (0..7) mapped to Beuk's Paper & Candlelight
 * tokens `--ol-c0` through `--ol-c7`. Keeps carets legible in both themes
 * with zero custom hex colors.
 */
export function peerColorIndex(userId: string): number {
  let hash = 2166136261;
  for (let i = 0; i < userId.length; i++) {
    hash ^= userId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % 8;
}

/**
 * Device-local storage identifier for an Agora book.
 * Kept distinct from `meta.bookId` so export, shelf, and backup identity
 * remain completely untouched.
 */
export function agoraDeviceStorageKey(agoraBookId: string): string {
  return `agora:${agoraBookId}`;
}

export function isAgoraStorageKey(id: string | null | undefined): boolean {
  return typeof id === 'string' && id.startsWith('agora:');
}
