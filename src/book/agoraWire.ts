/**
 * Agora Part 1 — Shared wire types (single source of truth).
 *
 * Lives under `src/book/` so BOTH the server (`src/agora/*`) and Studio 2.0
 * (`studio/src/agora/*` via `@book/agoraWire.js`, already copied into the Docker
 * studio stage) import the exact same wire contracts. Any field mismatch between
 * server and client fails TypeScript compilation on both sides.
 *
 * Keep this file 100% runtime-agnostic (zero Node-only or DOM-only imports).
 */

export type AgoraRole = 'owner' | 'co_author' | 'viewer' | 'editor' | 'reviewer';

export type AgoraAccessState = 'open' | 'subscribed' | 'grace' | 'trial' | 'paused';

export type AgoraRemovalReason =
  | 'removed'
  | 'left'
  | 'circle_closed'
  | 'book_deleted'
  | 'owner_deleted';

export type AgoraReadOnlyReason = 'viewer' | 'reviewer' | 'plan_lapsed' | null;

export type AgoraSnapshotKind = 'auto' | 'manual' | 'chapterop' | 'pre_restore';

export type AgoraCommentCategory = 'general' | 'craft' | 'continuity' | 'research' | 'cut';

export const AGORA_COMMENT_MAX_BODY_CHARS = 4000;
export const AGORA_REPLY_MAX_BODY_CHARS = 2000;
export const AGORA_COMMENT_MAX_MENTIONS = 10;
export const AGORA_COMMENT_MAX_QUOTE_CHARS = 500;

export interface AgoraCommentAnchor {
  quote: string;
  before: string;
  after: string;
  offset: number;
}

export interface AgoraCommentReply {
  id: string;
  body: string;
  createdAt: string;
  authorId?: string;
  authorName?: string;
  mentions?: string[];
}

export interface AgoraComment {
  id: string;
  sectionKey?: string;
  sectionId?: string;
  sectionTitle?: string;
  category: AgoraCommentCategory;
  anchor: AgoraCommentAnchor;
  body: string;
  replies: AgoraCommentReply[];
  resolved: boolean;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
  authorId?: string;
  authorName?: string;
  mentions?: string[];
  /** Agora Part 3: whose job the comment is (one circle member who can comment), absent when nobody's. */
  assignedTo?: string;
  /** The assignee's display name when it was assigned, as `authorName` is. */
  assignedName?: string;
  assignedBy?: string;
  assignedAt?: string;
}

/**
 * Wire payload for an unacknowledged removal / circle-closed / deletion notice.
 * Used in `GET /api/agora/status`, 403 removal responses, WebSocket `removed`
 * frames, and `POST /api/agora/books/:bookId/ack-removal`.
 */
export interface AgoraRemovalNotice {
  agoraBookId: string;
  manuscriptId: string | null;
  bookTitle: string;
  ownerName: string;
  reason: AgoraRemovalReason;
  removedAt: string;
  headline: string;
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
  addedAt: string;
  readOnly?: boolean;
  planState?: AgoraAccessState;
}

export interface AgoraInviteSummary {
  id: string;
  email: string;
  role: AgoraRole;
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
  readOnlyReason: AgoraReadOnlyReason;
  readOnlyMessage: string | null;
  paid: boolean;
  accessState: AgoraAccessState;
  maxMembers: number;
  members: AgoraMember[];
  invites: AgoraInviteSummary[];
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

export interface AgoraSnapshotMeta {
  id: string;
  bookId: string;
  kind: AgoraSnapshotKind;
  label: string;
  createdBy: string | null;
  createdByEmail: string | null;
  createdByName: string | null;
  words: number;
  wordCount: number;
  createdAt: string;
}

export interface AgoraSnapshotFull extends AgoraSnapshotMeta {
  doc: Record<string, unknown>;
}

export interface AgoraCloseCircleResponse {
  closed: true;
  manuscriptId: string;
  revision: number;
  disconnected: number;
  revokedShares: number;
  notifiedMembers: number;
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

/** Shared JSON wire frame exchanged between `src/agora/wsServer.ts` and `studio/src/agora/transport.ts`. */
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
  readOnlyReason?: AgoraReadOnlyReason;
  /** Optional server-configured maximum WebSocket frame size in bytes (advertised in status frames). */
  maxPayloadBytes?: number;
  removal?: AgoraRemovalNotice;
  code?: string;
  message?: string;
}

/**
 * Shared maximum WebSocket wire frame size in bytes (5 MiB).
 * Single source of truth for both the server (`ws` `maxPayload`) and the
 * Studio transport's pre-send JSON frame-size guard.
 */
export const AGORA_MAX_WS_PAYLOAD_BYTES = 5 * 1024 * 1024;

/**
 * The path of the live socket, shared by the server (`src/agora/wsServer.ts`) and Studio's transport. Not `/agora`
 * itself: that is the public page (`client/site/agora.html`), which Caddy serves (V, 2026-12-16).
 */
export const AGORA_SOCKET_PATH = '/agora/ws';

const utf8FrameEncoder = new TextEncoder();

/** UTF-8 byte length of a serialized JSON WebSocket frame. */
export function agoraFrameByteLength(serializedFrame: string): number {
  return utf8FrameEncoder.encode(serializedFrame).byteLength;
}
