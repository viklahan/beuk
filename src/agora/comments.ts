/**
 * Agora — Server-validated margin comments & replies (Ask 7.1).
 *
 * Every comment mutation (create, reply, edit, resolve/unresolve, delete) for
 * ALL roles (owner, co_author, reviewer) flows through this module:
 *  1. Fresh DB membership & role check via `resolveAgoraMembership` (never stale cache).
 *  2. Server stamps `authorId` and `authorName` from the authenticated session
 *     (any client-supplied author fields are ignored).
 *  3. Enforces body/reply/quote length caps and validates `@mentions` strictly
 *     against active, non-removed circle members (bounded to max 10).
 *  4. Writes into the live spine `Y.Doc` section map (`~c:<id>`) via
 *     `hub.openDirectConnection` + `readNoteField`/`writeNoteField` so changes
 *     broadcast live over WebSockets, persist to `agora_docs`, mirror to
 *     `manuscripts`, and NEVER enter exported EPUB/PDF/DOCX prose.
 */

import { randomUUID } from 'node:crypto';
import * as Y from 'yjs';
import {
  keyOfId,
  readNoteField,
  sectionByKey,
  sectionFields,
  sectionKeys,
  writeNoteField,
} from '../book/editor/index.js';
import type { Db } from '../db.js';
import {
  displayNameFromEmail,
  resolveAgoraMembership,
  roleHasRight,
  type AccessResolver,
} from './access.js';
import type { AgoraHub, SessionIdentity } from './hub.js';
import { MAX_AGORA_DOC_STATE_BYTES } from './storage.js';
import { agoraT, type AgoraStringKey } from './strings.js';
import {
  AGORA_COMMENT_MAX_BODY_CHARS,
  AGORA_COMMENT_MAX_MENTIONS,
  AGORA_COMMENT_MAX_QUOTE_CHARS,
  AGORA_REPLY_MAX_BODY_CHARS,
  spineDocName,
  type AgoraComment,
  type AgoraCommentAnchor,
  type AgoraCommentCategory,
  type AgoraCommentReply,
  type AgoraConfig,
  type AgoraRole,
} from './types.js';

const VALID_CATEGORIES = new Set<AgoraCommentCategory>([
  'general',
  'craft',
  'continuity',
  'research',
  'cut',
]);

/** I-1 (round-5 review): how many comments one chapter holds, and how many replies one comment holds. Each is far past
 *  what a circle of at most 25 members writes on a chapter; they bound what one member can pile into the spine. */
export const AGORA_MAX_COMMENTS_PER_SECTION = 500;
export const AGORA_MAX_REPLIES_PER_COMMENT = 100;

/** What a comment write leaves free under the spine's cap (MAX_AGORA_DOC_STATE_BYTES): the note's own encoding
 *  overhead, and room for the book's next ordinary writes (a chapter rename, a reorder). */
const SPINE_ROOM_MARGIN_BYTES = 65_536;

export class AgoraCommentError extends Error {
  readonly status: number;
  readonly code: string;
  /** M-5 (round-5 review): the string the message came from, so the route answers in the writer's language. */
  readonly i18n?: { key: AgoraStringKey; params?: Readonly<Record<string, string | number>> };
  constructor(status: number, code: string, message: string, i18n?: AgoraCommentError['i18n']) {
    super(message);
    this.name = 'AgoraCommentError';
    this.status = status;
    this.code = code;
    this.i18n = i18n;
  }
}

/** A comment error from a string in agora.json: English here, the writer's language at the route. */
function commentError(status: number, code: string, key: AgoraStringKey, params?: Readonly<Record<string, string | number>>): AgoraCommentError {
  return new AgoraCommentError(status, code, agoraT(key, params), { key, params });
}

export interface AgoraCommentCtx {
  db: Db;
  config: AgoraConfig;
  hub: AgoraHub;
  resolveAccess: AccessResolver;
  bookId: string;
  user: SessionIdentity;
  lang?: string;
  /** the router's clock (Part 3 stamps assignedAt with it) */
  now?: () => Date;
}

function normalizeCategory(raw: unknown): AgoraCommentCategory {
  if (typeof raw === 'string' && VALID_CATEGORIES.has(raw as AgoraCommentCategory)) {
    return raw as AgoraCommentCategory;
  }
  return 'general';
}

function normalizeAnchor(raw: unknown): AgoraCommentAnchor {
  const a = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const str = (v: unknown, max: number): string =>
    typeof v === 'string' ? v.slice(0, max) : '';
  const offsetRaw = typeof a.offset === 'number' && Number.isFinite(a.offset) ? Math.floor(a.offset) : 0;
  return {
    quote: str(a.quote, AGORA_COMMENT_MAX_QUOTE_CHARS),
    before: str(a.before, 160),
    after: str(a.after, 160),
    offset: Math.max(0, offsetRaw),
  };
}

function validateBody(raw: unknown, maxChars: number): string {
  if (typeof raw !== 'string') {
    throw commentError(400, 'invalid_body', 'agora.error.commentBodyRequired');
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    throw commentError(400, 'empty_body', 'agora.error.commentBodyEmpty');
  }
  if (trimmed.length > maxChars) {
    throw commentError(400, 'body_too_long', 'agora.error.commentBodyTooLong', { n: maxChars });
  }
  return trimmed;
}

/** Validate `@mentions` against active, non-removed circle members of `bookId`. */
async function validateMentions(
  db: Db,
  bookId: string,
  raw: unknown,
): Promise<string[]> {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    throw commentError(400, 'invalid_mentions', 'agora.error.mentionsNotArray');
  }
  if (raw.length > AGORA_COMMENT_MAX_MENTIONS) {
    throw commentError(400, 'too_many_mentions', 'agora.error.tooManyMentions', { n: AGORA_COMMENT_MAX_MENTIONS });
  }
  const deduped: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== 'string' || !item.trim()) {
      throw commentError(400, 'invalid_mentions', 'agora.error.mentionNotId');
    }
    const id = item.trim();
    if (!seen.has(id)) {
      seen.add(id);
      deduped.push(id);
    }
  }
  if (deduped.length === 0) return [];

  const activeRes = await db.query<{ user_id: string }>(
    `select user_id from agora_members where book_id = $1 and removed_at is null`,
    [bookId],
  );
  const activeIds = new Set(activeRes.rows.map((r) => r.user_id));
  for (const id of deduped) {
    if (!activeIds.has(id)) {
      throw commentError(400, 'invalid_mention_member', 'agora.error.mentionNotMember');
    }
  }
  return deduped;
}

async function requireCommentMember(
  ctx: AgoraCommentCtx,
  right: 'read' | 'comment',
): Promise<{ role: AgoraRole; authorName: string }> {
  const lang = ctx.lang ?? 'en';
  const resolved = await resolveAgoraMembership(
    ctx.db,
    ctx.config,
    ctx.resolveAccess,
    ctx.bookId,
    ctx.user.id,
    lang,
  );
  if (!resolved.ok) {
    throw new AgoraCommentError(resolved.status, resolved.code, resolved.reason);
  }
  const { membership } = resolved;
  if (!roleHasRight(membership.role, right)) {
    throw new AgoraCommentError(
      403,
      'forbidden',
      agoraT('agora.error.commentForbidden', undefined, lang),
    );
  }
  if (right === 'comment' && !membership.plan.paid) {
    throw new AgoraCommentError(
      403,
      'plan_lapsed',
      membership.plan.reason ?? agoraT('agora.lapsedReadOnly', undefined, lang),
    );
  }
  const authorName = displayNameFromEmail(ctx.user.email) || ctx.user.email;
  return { role: membership.role, authorName };
}

/** I-1: refuse, before anything is written, a comment write that would take the spine past its cap. Called inside the
 *  write's own transaction, so a refusal leaves the live spine, every socket and the stored state as they were (the
 *  cap was checked only when storing, after the change was live and broadcast). `note`: what the write adds, as
 *  stored. Deletes and resolves are never refused: they free room or change a flag. */
function assertSpineRoom(spine: Y.Doc, note: unknown, lang: string | undefined): void {
  const now = Y.encodeStateAsUpdate(spine).byteLength;
  const adds = Buffer.byteLength(JSON.stringify(note), 'utf8');
  if (now + adds > MAX_AGORA_DOC_STATE_BYTES - SPINE_ROOM_MARGIN_BYTES) {
    throw new AgoraCommentError(413, 'doc_too_large', agoraT('agora.error.commentNoRoom', undefined, lang));
  }
}

function readSectionComments(secMap: Y.Map<unknown>): AgoraComment[] {
  const raw = readNoteField(secMap, 'comments');
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is AgoraComment => Boolean(item && typeof item === 'object' && typeof (item as { id?: unknown }).id === 'string'));
}

function readSectionMeta(map: Y.Map<unknown>, fallbackKey: string): { secId: string; title: string } {
  const fields = Object.fromEntries(sectionFields(map));
  const secId = typeof fields.id === 'string' && fields.id ? fields.id : fallbackKey;
  const title =
    typeof fields.title === 'string' && fields.title
      ? fields.title
      : typeof fields.name === 'string' && fields.name
        ? fields.name
        : '';
  return { secId, title };
}

function resolveSectionInSpine(
  spine: Y.Doc,
  sectionKey?: string,
  sectionId?: string,
): { key: string; secId: string; title: string; map: Y.Map<unknown> } {
  let key: string | null = null;
  if (typeof sectionKey === 'string' && sectionKey.trim()) {
    const candidate = sectionKey.trim();
    if (sectionByKey(spine, candidate) instanceof Y.Map) key = candidate;
  }
  if (!key && typeof sectionId === 'string' && sectionId.trim()) {
    key = keyOfId(spine, sectionId.trim());
  }
  if (!key) {
    throw commentError(404, 'section_not_found', 'agora.error.chapterNotFound');
  }
  const map = sectionByKey(spine, key);
  if (!(map instanceof Y.Map)) {
    throw commentError(404, 'section_not_found', 'agora.error.chapterNotFound');
  }
  const { secId, title } = readSectionMeta(map, key);
  return { key, secId, title, map };
}

function findCommentInSpine(
  spine: Y.Doc,
  commentId: string,
  hintSectionKey?: string,
): {
  key: string;
  secId: string;
  title: string;
  map: Y.Map<unknown>;
  comments: AgoraComment[];
  index: number;
} {
  const keys = sectionKeys(spine);
  const orderedKeys =
    hintSectionKey && keys.includes(hintSectionKey)
      ? [hintSectionKey, ...keys.filter((k) => k !== hintSectionKey)]
      : keys;

  for (const key of orderedKeys) {
    const map = sectionByKey(spine, key);
    if (!(map instanceof Y.Map)) continue;
    const comments = readSectionComments(map);
    const index = comments.findIndex((c) => c.id === commentId);
    if (index >= 0) {
      const { secId, title } = readSectionMeta(map, key);
      return { key, secId, title, map, comments, index };
    }
  }
  throw commentError(404, 'comment_not_found', 'agora.error.commentNotFound');
}

/** List all margin comments across every section of an Agora book. */
export async function listAgoraComments(
  ctx: AgoraCommentCtx,
): Promise<AgoraComment[]> {
  await requireCommentMember(ctx, 'read');
  const spine = await ctx.hub.loadDocument(spineDocName(ctx.bookId));
  const out: AgoraComment[] = [];
  for (const key of sectionKeys(spine)) {
    const map = sectionByKey(spine, key);
    if (!(map instanceof Y.Map)) continue;
    const { secId, title: secTitle } = readSectionMeta(map, key);
    for (const c of readSectionComments(map)) {
      out.push({
        ...c,
        sectionKey: key,
        sectionId: secId,
        sectionTitle: secTitle,
      });
    }
  }
  return out;
}

const ACCOUNT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** M-7 (V's ruling, 2026-12-14): the authors of these comments and their replies whose Beuk account no longer exists,
 *  sorted. The studio shows their name with "deactivated"; the stored authorId and authorName are never rewritten. A
 *  member removed from a circle, or who left it, still has an account and is not one of them. An author id that is not
 *  an account id (an older build's note) is never looked up and never counted. */
export async function deactivatedCommentAuthors(db: Db, comments: readonly AgoraComment[]): Promise<string[]> {
  const ids = new Set<string>();
  for (const c of comments) {
    if (typeof c.authorId === 'string' && ACCOUNT_ID.test(c.authorId)) ids.add(c.authorId.toLowerCase());
    for (const r of Array.isArray(c.replies) ? c.replies : []) {
      const a = (r as { authorId?: unknown }).authorId;
      if (typeof a === 'string' && ACCOUNT_ID.test(a)) ids.add(a.toLowerCase());
    }
  }
  if (ids.size === 0) return [];
  const found = await db.query<{ id: string }>('select id::text as id from users where id = any($1::uuid[])', [[...ids]]);
  const live = new Set(found.rows.map((r) => r.id.toLowerCase()));
  return [...ids].filter((id) => !live.has(id)).sort();
}

/** Create a server-validated, server-attributed margin comment on a section. */
export async function createAgoraComment(
  ctx: AgoraCommentCtx,
  input: {
    sectionKey?: unknown;
    sectionId?: unknown;
    body?: unknown;
    category?: unknown;
    anchor?: unknown;
    mentions?: unknown;
  },
): Promise<{ comment: AgoraComment; sectionKey: string; sectionId: string }> {
  const { authorName } = await requireCommentMember(ctx, 'comment');
  const body = validateBody(input.body, AGORA_COMMENT_MAX_BODY_CHARS);
  const category = normalizeCategory(input.category);
  const anchor = normalizeAnchor(input.anchor);
  const mentions = await validateMentions(ctx.db, ctx.bookId, input.mentions);

  const nowIso = new Date().toISOString();
  const comment: AgoraComment = {
    id: randomUUID(),
    category,
    anchor,
    body,
    replies: [],
    resolved: false,
    resolvedAt: null,
    createdAt: nowIso,
    updatedAt: nowIso,
    authorId: ctx.user.id,
    authorName,
    ...(mentions.length > 0 ? { mentions } : {}),
  };

  let resolvedKey = '';
  let resolvedSecId = '';
  const conn = await ctx.hub.openDirectConnection(spineDocName(ctx.bookId), {
    source: 'agora:comment',
    actorUserId: ctx.user.id,
  });
  try {
    await conn.transact((spine) => {
      const sec = resolveSectionInSpine(
        spine,
        typeof input.sectionKey === 'string' ? input.sectionKey : undefined,
        typeof input.sectionId === 'string' ? input.sectionId : undefined,
      );
      resolvedKey = sec.key;
      resolvedSecId = sec.secId;
      const before = readNoteField(sec.map, 'comments');
      const existing = readSectionComments(sec.map);
      if (existing.length >= AGORA_MAX_COMMENTS_PER_SECTION) {
        throw new AgoraCommentError(413, 'too_many_comments', agoraT('agora.error.tooManyComments', { n: AGORA_MAX_COMMENTS_PER_SECTION }, ctx.lang));
      }
      assertSpineRoom(spine, comment, ctx.lang);
      const after = [...existing, comment];
      writeNoteField(spine, sec.map, 'comments', before, after);
    });
  } finally {
    await conn.disconnect();
  }

  // M-9 (round-5 review): the connection's disconnect mirrored the manuscript already, whenever the write changed it
  return {
    comment: { ...comment, sectionKey: resolvedKey, sectionId: resolvedSecId },
    sectionKey: resolvedKey,
    sectionId: resolvedSecId,
  };
}

/** Add a server-validated, server-attributed reply to an existing comment. */
export async function replyAgoraComment(
  ctx: AgoraCommentCtx,
  commentId: string,
  input: {
    body?: unknown;
    mentions?: unknown;
    sectionKey?: unknown;
  },
): Promise<{ comment: AgoraComment; reply: AgoraCommentReply; sectionKey: string; sectionId: string }> {
  const { authorName } = await requireCommentMember(ctx, 'comment');
  const body = validateBody(input.body, AGORA_REPLY_MAX_BODY_CHARS);
  const mentions = await validateMentions(ctx.db, ctx.bookId, input.mentions);

  const nowIso = new Date().toISOString();
  const reply: AgoraCommentReply = {
    id: randomUUID(),
    body,
    createdAt: nowIso,
    authorId: ctx.user.id,
    authorName,
    ...(mentions.length > 0 ? { mentions } : {}),
  };

  let updatedComment: AgoraComment | null = null;
  let resolvedKey = '';
  let resolvedSecId = '';
  const conn = await ctx.hub.openDirectConnection(spineDocName(ctx.bookId), {
    source: 'agora:comment-reply',
    actorUserId: ctx.user.id,
  });
  try {
    await conn.transact((spine) => {
      const found = findCommentInSpine(
        spine,
        commentId,
        typeof input.sectionKey === 'string' ? input.sectionKey : undefined,
      );
      resolvedKey = found.key;
      resolvedSecId = found.secId;
      const before = readNoteField(found.map, 'comments');
      const target = found.comments[found.index]!;
      const replies = Array.isArray(target.replies) ? target.replies : [];
      if (replies.length >= AGORA_MAX_REPLIES_PER_COMMENT) {
        throw new AgoraCommentError(413, 'too_many_replies', agoraT('agora.error.tooManyReplies', { n: AGORA_MAX_REPLIES_PER_COMMENT }, ctx.lang));
      }
      assertSpineRoom(spine, reply, ctx.lang);
      const next: AgoraComment = {
        ...target,
        replies: [...replies, reply],
        updatedAt: nowIso,
      };
      const after = found.comments.slice();
      after[found.index] = next;
      writeNoteField(spine, found.map, 'comments', before, after);
      updatedComment = next;
    });
  } finally {
    await conn.disconnect();
  }

  // M-9 (round-5 review): the connection's disconnect mirrored the manuscript already, whenever the write changed it
  return {
    comment: { ...updatedComment!, sectionKey: resolvedKey, sectionId: resolvedSecId },
    reply,
    sectionKey: resolvedKey,
    sectionId: resolvedSecId,
  };
}

/** Edit body/category/mentions (author or owner) or resolve/unresolve (owner, co_author, or author). */
export async function updateAgoraComment(
  ctx: AgoraCommentCtx,
  commentId: string,
  input: {
    body?: unknown;
    category?: unknown;
    resolved?: unknown;
    mentions?: unknown;
    sectionKey?: unknown;
    /** Agora Part 3: a member's account id to assign the comment to, or null to clear it. */
    assignedTo?: unknown;
  },
): Promise<{ comment: AgoraComment; sectionKey: string; sectionId: string; sectionTitle: string; assigned: AgoraAssignment | null }> {
  const { role } = await requireCommentMember(ctx, 'comment');
  const wantsEdit = input.body !== undefined || input.category !== undefined || input.mentions !== undefined;
  const wantsResolve = typeof input.resolved === 'boolean';
  const wantsAssign = input.assignedTo !== undefined;
  if (!wantsEdit && !wantsResolve && !wantsAssign) {
    throw commentError(400, 'nothing_to_update', 'agora.error.commentNothingToUpdate');
  }
  const assignee = wantsAssign ? await validateAssignee(ctx.db, ctx.bookId, input.assignedTo) : null;

  const nextBody = input.body !== undefined ? validateBody(input.body, AGORA_COMMENT_MAX_BODY_CHARS) : undefined;
  const nextCategory = input.category !== undefined ? normalizeCategory(input.category) : undefined;
  const nextMentions = input.mentions !== undefined ? await validateMentions(ctx.db, ctx.bookId, input.mentions) : undefined;

  let updatedComment: AgoraComment | null = null;
  let resolvedKey = '';
  let resolvedSecId = '';
  let resolvedTitle = '';
  let assigned: AgoraAssignment | null = null;
  const conn = await ctx.hub.openDirectConnection(spineDocName(ctx.bookId), {
    source: 'agora:comment-update',
    actorUserId: ctx.user.id,
  });
  try {
    await conn.transact((spine) => {
      const found = findCommentInSpine(
        spine,
        commentId,
        typeof input.sectionKey === 'string' ? input.sectionKey : undefined,
      );
      const target = found.comments[found.index]!;
      const isAuthor = Boolean(target.authorId && target.authorId === ctx.user.id);
      const isOwner = role === 'owner';
      const isCoAuthor = role === 'co_author';

      // I-2 (round-5 review): the words are the author's. The owner may resolve or delete any comment, never rewrite
      // another member's, which would still show that member as its author.
      if (wantsEdit && !isAuthor) {
        throw commentError(403, 'forbidden', 'agora.error.commentEditAuthorOnly');
      }
      if (wantsResolve && !isOwner && !isCoAuthor && !isAuthor) {
        throw commentError(403, 'forbidden', 'agora.error.commentResolveOthers');
      }
      // Part 3: the owner and co-authors assign any comment; an editor or reviewer only a comment they wrote
      if (wantsAssign && !isOwner && !isCoAuthor && !isAuthor) {
        throw commentError(403, 'forbidden', 'agora.error.commentAssignOthers');
      }

      resolvedKey = found.key;
      resolvedSecId = found.secId;
      resolvedTitle = found.title;
      const before = readNoteField(found.map, 'comments');
      const nowIso = new Date().toISOString();
      const next: AgoraComment = {
        ...target,
        ...(nextBody !== undefined ? { body: nextBody } : {}),
        ...(nextCategory !== undefined ? { category: nextCategory } : {}),
        ...(nextMentions !== undefined ? { mentions: nextMentions } : {}),
        ...(wantsResolve
          ? {
              resolved: Boolean(input.resolved),
              resolvedAt: input.resolved ? nowIso : null,
            }
          : {}),
        updatedAt: nowIso,
      };
      if (nextMentions !== undefined && nextMentions.length === 0) {
        delete next.mentions;
      }
      if (wantsAssign) {
        delete next.assignedTo;
        delete next.assignedName;
        delete next.assignedBy;
        delete next.assignedAt;
        if (assignee) {
          next.assignedTo = assignee.id;
          next.assignedName = assignee.name;
          next.assignedBy = ctx.user.id;
          next.assignedAt = ctx.now ? ctx.now().toISOString() : nowIso;
          // told only when it is newly theirs, and not when you assign yourself
          if (assignee.id !== target.assignedTo && assignee.id !== ctx.user.id) {
            assigned = { commentId, to: assignee.id, toEmail: assignee.email, body: next.body };
          }
        }
      }
      if (wantsEdit) assertSpineRoom(spine, next, ctx.lang);
      const after = found.comments.slice();
      after[found.index] = next;
      writeNoteField(spine, found.map, 'comments', before, after);
      updatedComment = next;
    });
  } finally {
    await conn.disconnect();
  }

  // Part 3: the assignee was checked before the write. Should they have left or been removed (or made a viewer) in
  // between, the leave/remove clean-up may have run before this write landed: check again, and undo it and send nothing.
  if (assignee) {
    try {
      await validateAssignee(ctx.db, ctx.bookId, assignee.id);
    } catch (err) {
      if (!(err instanceof AgoraCommentError)) throw err;
      await clearAgoraAssignments(ctx.hub, ctx.bookId, assignee.id, ctx.user.id);
      assigned = null;
      const c = updatedComment as AgoraComment | null;
      if (c) {
        delete c.assignedTo;
        delete c.assignedName;
        delete c.assignedBy;
        delete c.assignedAt;
      }
    }
  }

  // M-9 (round-5 review): the connection's disconnect mirrored the manuscript already, whenever the write changed it
  return {
    comment: { ...updatedComment!, sectionKey: resolvedKey, sectionId: resolvedSecId },
    sectionKey: resolvedKey,
    sectionId: resolvedSecId,
    sectionTitle: resolvedTitle,
    assigned,
  };
}

/** Agora Part 3: a comment newly assigned to someone, for the email that tells them (sent after the write commits). */
export interface AgoraAssignment {
  commentId: string;
  to: string;
  toEmail: string;
  /** the comment's own words; never the anchored passage of the book */
  body: string;
}

/** Part 3: who may be assigned a comment: a current member of the circle whose role can comment (never a viewer,
 *  never someone who has left or been removed). Anything else is a plain 400. */
async function validateAssignee(db: Db, bookId: string, raw: unknown): Promise<{ id: string; email: string; name: string } | null> {
  if (raw === null) return null;
  if (typeof raw !== 'string' || !ACCOUNT_ID.test(raw)) {
    throw commentError(400, 'invalid_assignee', 'agora.error.assigneeNotMember');
  }
  // the account's own id from the row, never the string as sent: a uuid matches in any case, and everything later
  // (the clean-up on leave, the throttle, "is it the same person") compares exact strings
  const r = await db.query<{ id: string; role: AgoraRole; email: string }>(
    `select m.user_id::text as id, m.role, u.email from agora_members m join users u on u.id = m.user_id
     where m.book_id = $1 and m.user_id = $2 and m.removed_at is null`,
    [bookId, raw],
  );
  const row = r.rows[0];
  if (!row || !roleHasRight(row.role, 'comment')) {
    throw commentError(400, 'invalid_assignee', 'agora.error.assigneeNotMember');
  }
  return { id: row.id, email: row.email, name: displayNameFromEmail(row.email) || row.email };
}

/** Part 3: clear every assignment one member holds in a book, when they leave, are removed or become a viewer. The
 *  comments stay as they were (open or resolved), only unassigned. Returns how many were cleared. */
export async function clearAgoraAssignments(hub: AgoraHub, bookId: string, userId: string, actorUserId: string): Promise<number> {
  let cleared = 0;
  const conn = await hub.openDirectConnection(spineDocName(bookId), {
    source: 'agora:assignments-clear',
    actorUserId,
  });
  try {
    await conn.transact((spine) => {
      for (const key of sectionKeys(spine)) {
        const map = sectionByKey(spine, key);
        if (!(map instanceof Y.Map)) continue;
        const comments = readSectionComments(map);
        if (!comments.some((c) => c.assignedTo === userId)) continue;
        const before = readNoteField(map, 'comments');
        const after = comments.map((c) => {
          if (c.assignedTo !== userId) return c;
          cleared++;
          const next = { ...c };
          delete next.assignedTo;
          delete next.assignedName;
          delete next.assignedBy;
          delete next.assignedAt;
          return next;
        });
        writeNoteField(spine, map, 'comments', before, after);
      }
    });
  } finally {
    await conn.disconnect();
  }
  return cleared;
}

/** Delete a comment (author or owner ONLY). */
export async function deleteAgoraComment(
  ctx: AgoraCommentCtx,
  commentId: string,
  hintSectionKey?: string,
): Promise<{ deleted: true; commentId: string; sectionKey: string }> {
  const { role } = await requireCommentMember(ctx, 'comment');

  let resolvedKey = '';
  const conn = await ctx.hub.openDirectConnection(spineDocName(ctx.bookId), {
    source: 'agora:comment-delete',
    actorUserId: ctx.user.id,
  });
  try {
    await conn.transact((spine) => {
      const found = findCommentInSpine(spine, commentId, hintSectionKey);
      const target = found.comments[found.index]!;
      const isAuthor = Boolean(target.authorId && target.authorId === ctx.user.id);
      const isOwner = role === 'owner';
      if (!isAuthor && !isOwner) {
        throw commentError(403, 'forbidden', 'agora.error.commentDeleteAuthorOrOwner');
      }
      resolvedKey = found.key;
      const before = readNoteField(found.map, 'comments');
      const after = found.comments.filter((c) => c.id !== commentId);
      writeNoteField(spine, found.map, 'comments', before, after);
    });
  } finally {
    await conn.disconnect();
  }

  // M-9 (round-5 review): the connection's disconnect mirrored the manuscript already, whenever the write changed it
  return { deleted: true, commentId, sectionKey: resolvedKey };
}
