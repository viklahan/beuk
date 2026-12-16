/**
 * Agora Part 1 — Typed HTTP client matching `src/agora/routes.ts` via the
 * shared wire types in `@book/agoraWire.js`.
 */

import type {
  AgoraBookDetails,
  AgoraBookSummary,
  AgoraCloseCircleResponse,
  AgoraComment,
  AgoraCommentAnchor,
  AgoraCommentCategory,
  AgoraCommentReply,
  AgoraInviteCreated,
  AgoraRemovalNotice,
  AgoraRole,
  AgoraSnapshotFull,
  AgoraSnapshotMeta,
  AgoraStatusResponse,
} from './types';

export class AgoraApiError extends Error {
  readonly status: number;
  readonly code: string | null;
  readonly removal: AgoraRemovalNotice | null;

  constructor(
    message: string,
    status: number,
    code: string | null = null,
    removal: AgoraRemovalNotice | null = null,
  ) {
    super(message);
    this.name = 'AgoraApiError';
    this.status = status;
    this.code = code;
    this.removal = removal;
  }
}

export type FetchLike = typeof fetch;

let customFetch: FetchLike | null = null;

/** Test hook to inject a stubbed fetch implementation. */
export function setAgoraFetch(fn: FetchLike | null): void {
  customFetch = fn;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const fn = customFetch ?? globalThis.fetch;
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fn(path, {
    credentials: 'same-origin',
    ...init,
    headers,
  });

  const text = await res.text();
  let data: Record<string, unknown> | null = null;
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      data = null;
    }
  }

  if (!res.ok) {
    const message =
      (data && typeof data.error === 'string' && data.error) ||
      (data && typeof data.message === 'string' && data.message) ||
      `Request failed (${res.status})`;
    const code = data && typeof data.code === 'string' ? data.code : null;
    const removal =
      data && data.removal && typeof data.removal === 'object'
        ? (data.removal as AgoraRemovalNotice)
        : null;
    throw new AgoraApiError(message, res.status, code, removal);
  }

  return (data ?? {}) as T;
}

export async function getAgoraStatus(): Promise<AgoraStatusResponse> {
  return request<AgoraStatusResponse>('/api/agora/status');
}

export async function listAgoraBooks(): Promise<{ books: AgoraBookSummary[] }> {
  return request<{ books: AgoraBookSummary[] }>('/api/agora/books');
}

export async function startAgoraCircle(
  manuscriptId: string,
  revision: number,
): Promise<{ agoraBookId: string; manuscriptId: string; revision: number; sectionCount: number }> {
  return request(`/api/agora/books/${encodeURIComponent(manuscriptId)}/start`, {
    method: 'POST',
    headers: { 'If-Match': `"${revision}"` },
    body: JSON.stringify({ revision }),
  });
}

export async function closeAgoraCircle(bookId: string): Promise<AgoraCloseCircleResponse> {
  return request<AgoraCloseCircleResponse>(
    `/api/agora/books/${encodeURIComponent(bookId)}/close`,
    { method: 'POST' },
  );
}

export async function getAgoraBook(bookId: string): Promise<AgoraBookDetails> {
  return request<AgoraBookDetails>(`/api/agora/books/${encodeURIComponent(bookId)}`);
}

export async function createAgoraInvite(
  bookId: string,
  email: string,
  role: Exclude<AgoraRole, 'owner'>,
): Promise<AgoraInviteCreated> {
  return request<AgoraInviteCreated>(`/api/agora/books/${encodeURIComponent(bookId)}/invites`, {
    method: 'POST',
    body: JSON.stringify({ email, role }),
  });
}

export async function revokeAgoraInvite(bookId: string, inviteId: string): Promise<{ revoked: true }> {
  return request<{ revoked: true }>(
    `/api/agora/books/${encodeURIComponent(bookId)}/invites/${encodeURIComponent(inviteId)}`,
    { method: 'DELETE' },
  );
}

export async function acceptAgoraInvite(token: string): Promise<{
  bookId: string;
  manuscriptId: string;
  role: AgoraRole;
  alreadyMember: boolean;
}> {
  return request(`/api/agora/invites/${encodeURIComponent(token)}/accept`, {
    method: 'POST',
  });
}

export async function updateAgoraMemberRole(
  bookId: string,
  memberUserId: string,
  role: Exclude<AgoraRole, 'owner'>,
): Promise<{ userId: string; role: Exclude<AgoraRole, 'owner'> }> {
  return request(
    `/api/agora/books/${encodeURIComponent(bookId)}/members/${encodeURIComponent(memberUserId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    },
  );
}

export async function removeAgoraMember(
  bookId: string,
  memberUserId: string,
): Promise<{
  removed: true;
  disconnected: number;
  revokedShares: number;
  mailDelivered: boolean;
}> {
  return request(
    `/api/agora/books/${encodeURIComponent(bookId)}/members/${encodeURIComponent(memberUserId)}`,
    { method: 'DELETE' },
  );
}

export async function leaveAgoraCircle(
  bookId: string,
): Promise<Record<'left', true> & { disconnected: number; revokedShares: number }> {
  return request(`/api/agora/books/${encodeURIComponent(bookId)}/leave`, {
    method: 'POST',
  });
}

export async function ackAgoraRemoval(bookId: string): Promise<{ acknowledged: true }> {
  return request(`/api/agora/books/${encodeURIComponent(bookId)}/ack-removal`, {
    method: 'POST',
  });
}

export async function listAgoraSnapshots(
  bookId: string,
): Promise<{ snapshots: AgoraSnapshotMeta[] }> {
  return request(`/api/agora/books/${encodeURIComponent(bookId)}/snapshots`);
}

export async function createAgoraSnapshot(
  bookId: string,
  kind: 'manual' | 'chapterop' | 'auto' = 'manual',
  label = '',
): Promise<{ stored: true; snapshot: AgoraSnapshotMeta }> {
  return request(`/api/agora/books/${encodeURIComponent(bookId)}/snapshots`, {
    method: 'POST',
    body: JSON.stringify({ kind, label }),
  });
}

export async function getAgoraSnapshot(
  bookId: string,
  snapId: string,
): Promise<{ snapshot: AgoraSnapshotFull }> {
  return request(
    `/api/agora/books/${encodeURIComponent(bookId)}/snapshots/${encodeURIComponent(snapId)}`,
  );
}

export async function restoreAgoraSnapshot(
  bookId: string,
  snapId: string,
): Promise<{
  restoredSnapshotId: string;
  preRestoreSnapshot: AgoraSnapshotMeta;
  sectionCount: number;
}> {
  return request(
    `/api/agora/books/${encodeURIComponent(bookId)}/snapshots/${encodeURIComponent(snapId)}/restore`,
    {
      method: 'POST',
      body: JSON.stringify({ confirm: true }),
    },
  );
}

export async function fetchAgoraPicture(
  bookId: string,
  sha256: string,
): Promise<{ sha256: string; mediaType: string; data: string; bytes: number }> {
  return request(
    `/api/agora/books/${encodeURIComponent(bookId)}/pictures/${encodeURIComponent(sha256)}`,
  );
}

export async function uploadAgoraPicture(
  bookId: string,
  sha256: string,
  mediaType: string,
  data: string,
): Promise<{ sha256: string; mediaType: string; bytes: number }> {
  return request(
    `/api/agora/books/${encodeURIComponent(bookId)}/pictures/${encodeURIComponent(sha256)}`,
    {
      method: 'PUT',
      body: JSON.stringify({ mediaType, data }),
    },
  );
}

/** Dedicated Agora book-read endpoint for active circle members. */
export async function getAgoraBookManuscript(bookId: string): Promise<{
  agoraBookId: string;
  role: AgoraRole;
  manuscript: {
    id: string;
    title: string;
    revision: number;
    createdAt: string;
    updatedAt: string;
    doc: Record<string, unknown>;
  };
}> {
  return request(`/api/agora/books/${encodeURIComponent(bookId)}/manuscript`);
}

export async function listAgoraComments(
  bookId: string,
): Promise<{ comments: AgoraComment[]; deactivatedAuthorIds?: string[] }> {
  return request(`/api/agora/books/${encodeURIComponent(bookId)}/comments`);
}

export async function createAgoraComment(
  bookId: string,
  input: {
    sectionKey?: string;
    sectionId?: string;
    body: string;
    category?: AgoraCommentCategory;
    anchor?: Partial<AgoraCommentAnchor>;
    mentions?: string[];
  },
): Promise<{ comment: AgoraComment; sectionKey: string; sectionId: string }> {
  return request(`/api/agora/books/${encodeURIComponent(bookId)}/comments`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function replyAgoraComment(
  bookId: string,
  commentId: string,
  input: {
    body: string;
    mentions?: string[];
    sectionKey?: string;
  },
): Promise<{
  comment: AgoraComment;
  reply: AgoraCommentReply;
  sectionKey: string;
  sectionId: string;
}> {
  return request(
    `/api/agora/books/${encodeURIComponent(bookId)}/comments/${encodeURIComponent(commentId)}/replies`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export async function updateAgoraComment(
  bookId: string,
  commentId: string,
  input: {
    body?: string;
    category?: AgoraCommentCategory;
    resolved?: boolean;
    mentions?: string[];
    sectionKey?: string;
    /** Agora Part 3: a member's account id, or null to clear the assignment */
    assignedTo?: string | null;
  },
): Promise<{ comment: AgoraComment; sectionKey: string; sectionId: string }> {
  return request(
    `/api/agora/books/${encodeURIComponent(bookId)}/comments/${encodeURIComponent(commentId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(input),
    },
  );
}

export async function deleteAgoraComment(
  bookId: string,
  commentId: string,
  sectionKey?: string,
): Promise<{ deleted: true; commentId: string; sectionKey: string }> {
  const qs = sectionKey ? `?sectionKey=${encodeURIComponent(sectionKey)}` : '';
  return request(
    `/api/agora/books/${encodeURIComponent(bookId)}/comments/${encodeURIComponent(commentId)}${qs}`,
    { method: 'DELETE' },
  );
}
