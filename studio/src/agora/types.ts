/**
 * Agora Part 1 — Studio 2.0 shared types.
 *
 * Strictly scoped to Part 1 (live multi-writer co-writing):
 * no suggestions, conversations, who-wrote-what, or stages.
 */

export type AgoraRole = 'owner' | 'co_author' | 'editor' | 'viewer';

export type AgoraAccessState = 'open' | 'subscribed' | 'grace' | 'trial' | 'paused';

export type AgoraSyncState =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'offline'
  | 'saved'
  | 'removed';

export interface AgoraRemovalNotice {
  agoraBookId: string;
  manuscriptId: string;
  bookTitle: string;
  ownerName: string;
  removedAt: string;
  headline: string;
}

export interface AgoraStatusResponse {
  enabled: boolean;
  allowed: boolean;
  paid: boolean;
  accessState: AgoraAccessState;
  reason: string | null;
  maxMembers: number;
  removalNotices: AgoraRemovalNotice[];
}

export interface AgoraBookSummary {
  agoraBookId: string;
  manuscriptId: string;
  ownerId: string;
  ownerName: string;
  title: string;
  role: AgoraRole;
  memberCount: number;
  readOnly: boolean;
  createdAt: string;
}

export interface AgoraMember {
  userId: string;
  name: string;
  email: string;
  role: AgoraRole;
  joinedAt: string;
  readOnly: boolean;
  planState?: AgoraAccessState;
}

export interface AgoraInviteSummary {
  id: string;
  email: string;
  role: Exclude<AgoraRole, 'owner'>;
  createdAt: string;
  expiresAt: string;
}

export interface AgoraInviteCreated extends AgoraInviteSummary {
  bookId: string;
  token: string;
  inviteUrl: string;
  mail?: { delivered: boolean; reason?: string };
}

export interface AgoraBookDetails {
  agoraBookId: string;
  manuscriptId: string;
  ownerId: string;
  title: string;
  role: AgoraRole;
  readOnly: boolean;
  readOnlyReason: 'viewer' | 'plan_lapsed' | null;
  paid: boolean;
  accessState: AgoraAccessState;
  maxMembers: number;
  members: AgoraMember[];
  invites: AgoraInviteSummary[];
}

export interface AgoraSnapshotMeta {
  id: string;
  bookId: string;
  kind: 'auto' | 'manual' | 'chapterop' | 'pre_restore';
  label: string;
  createdBy: string | null;
  createdByName: string | null;
  wordCount: number;
  createdAt: string;
}

export interface AgoraSnapshotFull extends AgoraSnapshotMeta {
  doc: Record<string, unknown>;
}

export interface AgoraPeerPresence {
  clientId: string;
  userId: string;
  name: string;
  role: AgoraRole;
  /** Index into Beuk's existing curated outline palette (--ol-c0 .. --ol-c7). */
  colorIndex: number;
  /** Current section key the writer is viewing/editing. */
  chapterKey: string | null;
  /** ProseMirror character offset in the active chapter, if in this chapter. */
  caretOffset: number | null;
  /** Optional selection anchor offset. */
  anchorOffset?: number | null;
  updatedAt: number;
}

export interface AgoraSyncSnapshot {
  state: AgoraSyncState;
  unsyncedCount: number;
  lastSavedAt: number | null;
  serverAcked: boolean;
  errorMessage: string | null;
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
