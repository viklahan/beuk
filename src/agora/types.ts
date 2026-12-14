/**
 * Agora Part 1 — Shared server types, configuration defaults, role matrix,
 * and document naming conventions.
 *
 * Authority: 2026-11-25-agora-design.md (revised 2026-11-26, approved 2026-11-27).
 */

import {
  AGORA_MAX_WS_PAYLOAD_BYTES,
  type AgoraAccessState,
  type AgoraReadOnlyReason,
  type AgoraRemovalNotice,
  type AgoraRemovalReason,
  type AgoraRole,
  type AgoraSnapshotKind,
} from './wireTypes.js';

export {
  AGORA_COMMENT_MAX_BODY_CHARS,
  AGORA_COMMENT_MAX_MENTIONS,
  AGORA_COMMENT_MAX_QUOTE_CHARS,
  AGORA_MAX_WS_PAYLOAD_BYTES,
  AGORA_REPLY_MAX_BODY_CHARS,
  agoraFrameByteLength,
} from './wireTypes.js';
export type {
  AgoraAccessState,
  AgoraBookDetails,
  AgoraBookSummary,
  AgoraCloseCircleResponse,
  AgoraComment,
  AgoraCommentAnchor,
  AgoraCommentCategory,
  AgoraCommentReply,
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
} from './wireTypes.js';

/** Backwards-compatible aliases backed by the single shared wire contract. */
export type RemovalReason = AgoraRemovalReason;
export type RemovalNotice = AgoraRemovalNotice;

/** Roles active in Agora (owner, co_author, reviewer, viewer). The database
 *  column also accepts 'editor' for future inline suggestions. */
export type Part1AgoraRole = 'owner' | 'co_author' | 'reviewer' | 'viewer';
export type InvitableAgoraRole = 'co_author' | 'reviewer' | 'viewer';

export const PART1_ROLES: readonly Part1AgoraRole[] = ['owner', 'co_author', 'reviewer', 'viewer'] as const;
export const INVITABLE_ROLES: readonly InvitableAgoraRole[] = ['co_author', 'reviewer', 'viewer'] as const;
export const ALL_SCHEMA_ROLES: readonly AgoraRole[] = ['owner', 'co_author', 'viewer', 'editor', 'reviewer'] as const;

export interface AgoraConfig {
  /** Master feature flag (AGORA_ENABLED). Default false: no socket, no routes, no UI. */
  enabled: boolean;
  /** Optional account ID allowlist (AGORA_ALLOWLIST). Empty = all paid members when enabled. */
  allowlist: readonly string[];
  /** Maximum active members per Agora book (AGORA_MAX_MEMBERS). Default 25. */
  maxMembers: number;
  /** Invite expiry window in days (AGORA_INVITE_EXPIRY_DAYS). Default 14. */
  inviteExpiryDays: number;
  /** Unreferenced picture retention window in days (AGORA_PICTURE_SWEEP_DAYS). Default 30. */
  pictureSweepDays: number;
  /** Maximum WebSocket frame size in bytes (AGORA_WS_MAX_PAYLOAD_BYTES). Default 5 MiB. */
  maxPayloadBytes: number;
  /** Maximum simultaneous WebSocket connections per user (AGORA_MAX_CONNECTIONS_PER_USER). Default 12. */
  maxConnectionsPerUser: number;
  /** Maximum queued messages per pending book before auth finishes (AGORA_UNAUTH_QUEUE_LIMIT). Default 512. */
  unauthQueueLimit: number;
  /** Maximum distinct books simultaneously pending authentication on one socket (AGORA_MAX_PENDING_AUTH_BOOKS). Default 8. */
  maxPendingAuthBooks: number;
  /** Debounce delay in milliseconds before persisting a Yjs doc update. Default 1200. */
  storeDebounceMs: number;
  /** Public site origin (e.g., https://beuk.studio) for strict WebSocket Origin validation. */
  appBaseUrl: string;
}

export const DEFAULT_AGORA_CONFIG: AgoraConfig = {
  enabled: false,
  allowlist: [],
  maxMembers: 25,
  inviteExpiryDays: 14,
  pictureSweepDays: 30,
  maxPayloadBytes: AGORA_MAX_WS_PAYLOAD_BYTES,
  maxConnectionsPerUser: 12,
  unauthQueueLimit: 512,
  maxPendingAuthBooks: 8,
  storeDebounceMs: 1200,
  appBaseUrl: 'http://localhost:3000',
};

export function loadAgoraConfig(
  env: NodeJS.ProcessEnv = process.env,
  appBaseUrl = 'http://localhost:3000',
): AgoraConfig {
  const bool = (v: string | undefined, fallback: boolean): boolean => {
    if (v === undefined || v === '') return fallback;
    return v === '1' || v.toLowerCase() === 'true';
  };
  const int = (v: string | undefined, fallback: number, min: number): number => {
    if (!v) return fallback;
    const n = Number.parseInt(v, 10);
    return Number.isFinite(n) && n >= min ? n : fallback;
  };
  const allowlist = (env.AGORA_ALLOWLIST ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  return {
    enabled: bool(env.AGORA_ENABLED, DEFAULT_AGORA_CONFIG.enabled),
    allowlist,
    maxMembers: int(env.AGORA_MAX_MEMBERS, DEFAULT_AGORA_CONFIG.maxMembers, 1),
    inviteExpiryDays: int(env.AGORA_INVITE_EXPIRY_DAYS, DEFAULT_AGORA_CONFIG.inviteExpiryDays, 1),
    pictureSweepDays: int(env.AGORA_PICTURE_SWEEP_DAYS, DEFAULT_AGORA_CONFIG.pictureSweepDays, 1),
    maxPayloadBytes: int(env.AGORA_WS_MAX_PAYLOAD_BYTES, DEFAULT_AGORA_CONFIG.maxPayloadBytes, 64 * 1024),
    maxConnectionsPerUser: int(env.AGORA_MAX_CONNECTIONS_PER_USER, DEFAULT_AGORA_CONFIG.maxConnectionsPerUser, 1),
    unauthQueueLimit: int(env.AGORA_UNAUTH_QUEUE_LIMIT, DEFAULT_AGORA_CONFIG.unauthQueueLimit, 1),
    maxPendingAuthBooks: int(env.AGORA_MAX_PENDING_AUTH_BOOKS, DEFAULT_AGORA_CONFIG.maxPendingAuthBooks, 1),
    storeDebounceMs: int(env.AGORA_STORE_DEBOUNCE_MS, DEFAULT_AGORA_CONFIG.storeDebounceMs, 50),
    appBaseUrl,
  };
}

export type AgoraRight =
  | 'read'
  | 'write'
  | 'comment'
  | 'export'
  | 'share'
  | 'invite'
  | 'manage_members'
  | 'restore'
  | 'delete_book'
  | 'leave'
  | 'snapshot';

/** Agora Roles table: reviewers can read and comment (never edit prose). */
export const ROLE_RIGHTS: Readonly<Record<AgoraRole, ReadonlySet<AgoraRight>>> = {
  owner: new Set<AgoraRight>([
    'read',
    'write',
    'comment',
    'export',
    'share',
    'invite',
    'manage_members',
    'restore',
    'delete_book',
    'snapshot',
  ]),
  co_author: new Set<AgoraRight>(['read', 'write', 'comment', 'export', 'share', 'leave', 'snapshot']),
  reviewer: new Set<AgoraRight>(['read', 'comment', 'leave']),
  viewer: new Set<AgoraRight>(['read', 'leave']),
  // Reserved for future inline suggestions; read-only on prose for now.
  editor: new Set<AgoraRight>(['read', 'comment', 'leave']),
};

export interface AgoraBookRow {
  id: string;
  manuscript_id: string;
  owner_id: string;
  created_at: string;
}

export interface AgoraDocRow {
  book_id: string;
  doc_name: string;
  state: Buffer | Uint8Array;
  updated_at: string;
}

export interface AgoraMemberRow {
  book_id: string;
  user_id: string;
  email?: string;
  role: AgoraRole;
  invited_by: string | null;
  added_at: string;
  removed_at: string | null;
  removed_by?: string | null;
  removed_by_email?: string | null;
  removal_reason?: RemovalReason | null;
  removal_acknowledged_at?: string | null;
}

export interface AgoraInviteRow {
  id: string;
  book_id: string;
  email: string;
  role: AgoraRole;
  token_hash: string;
  invited_by: string | null;
  created_at: string;
  expires_at: string;
  accepted_at: string | null;
  revoked_at: string | null;
}

export interface AgoraSnapshotRow {
  id: string;
  book_id: string;
  created_by: string | null;
  created_by_email?: string | null;
  kind: AgoraSnapshotKind;
  label: string;
  doc: unknown;
  words: number;
  created_at: string;
}

/** Parsed Agora document name (`book/<bookId>/spine` or `book/<bookId>/sec/<sectionKey>`). */
export type ParsedDocName =
  | { kind: 'spine'; bookId: string; docName: string }
  | { kind: 'section'; bookId: string; sectionKey: string; docName: string };

const UUID_OR_ID_RE = /^[0-9A-Za-z_-]{8,64}$/;
const SECTION_KEY_RE = /^[0-9A-Za-z_-]{1,64}$/;

export const spineDocName = (bookId: string): string => `book/${bookId}/spine`;
export const sectionDocName = (bookId: string, sectionKey: string): string => `book/${bookId}/sec/${sectionKey}`;

export function parseAgoraDocName(docName: string): ParsedDocName | null {
  if (typeof docName !== 'string') return null;
  const parts = docName.split('/');
  if (parts.length === 3 && parts[0] === 'book' && parts[2] === 'spine') {
    const bookId = parts[1]!;
    if (!UUID_OR_ID_RE.test(bookId)) return null;
    return { kind: 'spine', bookId, docName };
  }
  if (parts.length === 4 && parts[0] === 'book' && parts[2] === 'sec') {
    const bookId = parts[1]!;
    const sectionKey = parts[3]!;
    if (!UUID_OR_ID_RE.test(bookId) || !SECTION_KEY_RE.test(sectionKey)) return null;
    return { kind: 'section', bookId, sectionKey, docName };
  }
  return null;
}

export interface AgoraPlanStatus {
  /** True when the account satisfies Agora's paid-member requirement (subscribed, grace, or open with billing off). */
  paid: boolean;
  /** Underlying Beuk AccessState ('open' | 'trial' | 'subscribed' | 'grace' | 'paused'). */
  accessState: AgoraAccessState;
  /** Human-readable reason when writing is blocked or paused. */
  reason: string | null;
  /** Machine-readable read-only classification for Studio UI. */
  readOnlyReason?: AgoraReadOnlyReason;
}
