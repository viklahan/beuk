/**
 * Agora — Dedicated Studio Feedback Panel (Ask 7.2).
 *
 * - Paper & Candlelight tokens (single-elevation hairline cards, zero-pill
 *   metadata with `·` separators, tabular-nums, logical CSS properties).
 * - Two tabs: "This chapter" and "Whole book", plus Open / Resolved filter.
 * - Live reactive reads straight from the Yjs spine (updates immediately when
 *   any member posts/replies/resolves/deletes via server REST routes).
 * - ALL comment mutations route strictly through server-validated REST
 *   endpoints (`/api/agora/books/:bookId/comments...`) — never direct Yjs writes.
 * - `@mention` autocomplete popover populated strictly from active circle members.
 */

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import * as Y from 'yjs';
import {
  sectionByKey,
  sectionFields,
  sectionKeys,
} from '@book/editor/index.js';
import { useBook } from '../book/BookProvider';
import { watchBook } from '../book/store';
import { activeEditor } from '../editor/active';
import { editorText } from '../editor/insert';
import { useLocale } from '../i18n/LocaleProvider';
import {
  buildAnchor,
  expandAnchorForComment,
  readSectionComments,
  type AuthorComment,
} from '../revision/model';
import { jumpToEditorialAnchor } from '../revision/RevisionBar';
import { Icon } from '../shell/Icon';
import { useToast } from '../shell/Toasts';
import {
  createAgoraComment,
  deleteAgoraComment,
  listAgoraComments,
  replyAgoraComment,
  updateAgoraComment,
} from './api';
import { extractAtMentionQuery, filterMentionMembers } from './presence';
import {
  agoraLapsedNoteKey,
  canAgoraComment,
  setAgoraFeedbackOpen,
  setPendingAgoraComment,
  setAgoraFeedbackTab,
  useAgoraState,
} from './state';
import {
  AGORA_COMMENT_MAX_BODY_CHARS,
  AGORA_COMMENT_MAX_MENTIONS,
  AGORA_REPLY_MAX_BODY_CHARS,
  peerColorIndex,
  type AgoraMember,
  type AgoraRole,
} from './types';

export interface FeedbackEntry {
  sectionKey: string;
  sectionIndex: number;
  sectionTitle: string;
  comment: AuthorComment;
}

/** Collect all comments across every section of the spine Y.Doc in book order. */
export function collectBookFeedback(
  spine: Y.Doc | null,
  untitledLabel: string,
): FeedbackEntry[] {
  if (!spine) return [];
  const keys = sectionKeys(spine);
  const out: FeedbackEntry[] = [];
  keys.forEach((key, idx) => {
    const map = sectionByKey(spine, key);
    if (!(map instanceof Y.Map)) return;
    const fields = Object.fromEntries(sectionFields(map));
    const rawTitle =
      typeof fields.title === 'string' && fields.title.trim()
        ? fields.title.trim()
        : typeof fields.name === 'string' && fields.name.trim()
          ? fields.name.trim()
          : '';
    const title = rawTitle || `${untitledLabel} ${idx + 1}`;
    const comments = readSectionComments(map);
    for (const c of comments) {
      out.push({ sectionKey: key, sectionIndex: idx, sectionTitle: title, comment: c });
    }
  });
  return out;
}

/** M-7 (V's ruling, 2026-12-14): an author whose Beuk account is gone keeps their name, with "deactivated" next to it.
 *  Marked at display only; the stored authorName is never rewritten. */
type T = (key: string, params?: Record<string, unknown>) => string;

/** Agora Part 3: who may assign a comment: the owner and co-authors any; an editor or reviewer only one they wrote;
 *  a viewer none (the server's rule, src/agora/comments.ts). */
export function canAssignComment(role: AgoraRole, isAuthor: boolean): boolean {
  if (role === 'owner' || role === 'co_author') return true;
  return (role === 'editor' || role === 'reviewer') && isAuthor;
}

/** Agora Part 3: who can be given a comment: every member who can comment (never a viewer), by name. */
export function assignableMembers(members: readonly AgoraMember[]): AgoraMember[] {
  const label = (m: AgoraMember) => m.name || m.email;
  return members.filter((m) => m.role !== 'viewer').sort((a, b) => label(a).localeCompare(label(b)));
}

export type FeedbackFilter = 'open' | 'resolved' | 'mine';

/** The panel's filters: Open, Resolved, and Agora Part 3's "Assigned to me" (my open comments only). */
export function filterFeedback(entries: readonly FeedbackEntry[], filter: FeedbackFilter, me: string | null): FeedbackEntry[] {
  if (filter === 'mine') return me ? entries.filter((e) => !e.comment.resolved && e.comment.assignedTo === me) : [];
  return entries.filter((e) => (filter === 'open' ? !e.comment.resolved : e.comment.resolved));
}

/** Agora Part 3's comment door: which list shows the comment the address asked for, or null while it is not here. */
export function commentDoorFilter(entries: readonly FeedbackEntry[], id: string | null): FeedbackFilter | null {
  if (!id) return null;
  const e = entries.find((x) => x.comment.id === id);
  return e ? (e.comment.resolved ? 'resolved' : 'open') : null;
}

/** The card's line for an assigned comment ("Assigned to you" / "Assigned to {name}"), or null when nobody's. */
export function assignedLabel(c: { assignedTo?: string; assignedName?: string }, me: string | null, t: T): string | null {
  if (!c.assignedTo) return null;
  if (me && c.assignedTo === me) return t('agora.assignedToYou');
  return t('agora.assignedTo', { name: c.assignedName || '' });
}

export function authorLabel(
  name: string,
  authorId: string | undefined,
  deactivated: ReadonlySet<string>,
  t: (key: 'agora.comment.deactivated', params: { name: string }) => string,
): string {
  return authorId && deactivated.has(authorId.toLowerCase()) ? t('agora.comment.deactivated', { name }) : name;
}

/** The authors the server says no longer have an account (GET .../comments, deactivatedAuthorIds). A failed request
 *  marks nobody: no name is called deactivated without the server saying so. */
export async function fetchDeactivatedAuthors(bookId: string): Promise<Set<string>> {
  try {
    const res = await listAgoraComments(bookId);
    return new Set((res.deactivatedAuthorIds ?? []).map((id) => id.toLowerCase()));
  } catch {
    return new Set();
  }
}

/** The deactivated authors among this book's comments: asked again whenever the set of authors changes. */
function useDeactivatedAuthors(bookId: string | null, entries: FeedbackEntry[]): ReadonlySet<string> {
  const [gone, setGone] = useState<ReadonlySet<string>>(() => new Set());
  const authors = useMemo(() => {
    const ids = new Set<string>();
    for (const e of entries) {
      if (e.comment.authorId) ids.add(e.comment.authorId);
      for (const r of e.comment.replies) if (r.authorId) ids.add(r.authorId);
    }
    return [...ids].sort().join(',');
  }, [entries]);
  useEffect(() => {
    if (!bookId || !authors) return;
    let live = true;
    void fetchDeactivatedAuthors(bookId).then((s) => {
      if (live) setGone(s);
    });
    return () => {
      live = false;
    };
  }, [bookId, authors]);
  return gone;
}

/** Reactive hook observing all section comment entries across the open spine. */
export function useBookFeedback(spine: Y.Doc | null, untitledLabel: string): FeedbackEntry[] {
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!spine) return;
    // through the store's watcher (model-door G3), and only for the spine ('' key): comments live on its section maps,
    // so a chapter's typing does not walk every comment again
    return watchBook(spine, (docKey) => {
      if (docKey === '') setTick((n) => n + 1);
    });
  }, [spine]);

  return useMemo(() => collectBookFeedback(spine, untitledLabel), [spine, untitledLabel, tick]);
}

function formatRelativeTime(iso: string): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d`;
  return new Date(ts).toLocaleDateString();
}

function renderWithMentions(body: string, members: readonly AgoraMember[]) {
  if (!body) return null;
  const names = members
    .map((m) => (m.name || m.email).trim())
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  if (names.length === 0) return body;
  const escaped = names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const re = new RegExp(`(@(?:${escaped.join('|')}))`, 'gi');
  const parts = body.split(re);
  return parts.map((part, idx) =>
    part.startsWith('@') && names.some((n) => `@${n}`.toLowerCase() === part.toLowerCase()) ? (
      <span className="agora-mention-hl" key={idx}>
        {part}
      </span>
    ) : (
      <span key={idx}>{part}</span>
    ),
  );
}

interface MentionTextareaProps {
  id?: string;
  value: string;
  onChange: (nextValue: string) => void;
  mentions: string[];
  onMentionsChange: (nextMentions: string[]) => void;
  members: readonly AgoraMember[];
  placeholder: string;
  maxLength: number;
  disabled?: boolean;
  rows?: number;
  onSubmitShortcut?: () => void;
}

function MentionTextarea({
  id,
  value,
  onChange,
  mentions,
  onMentionsChange,
  members,
  placeholder,
  maxLength,
  disabled,
  rows = 3,
  onSubmitShortcut,
}: MentionTextareaProps) {
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const [cursor, setCursor] = useState(0);
  const [activeIdx, setActiveIdx] = useState(0);
  const [dismissed, setDismissed] = useState(false);

  const token = useMemo(
    () => (dismissed ? null : extractAtMentionQuery(value, cursor)),
    [dismissed, value, cursor],
  );
  const candidates = useMemo(
    () =>
      token
        ? filterMentionMembers(members, token.query, mentions, AGORA_COMMENT_MAX_MENTIONS)
        : [],
    [token, members, mentions],
  );

  useEffect(() => {
    setActiveIdx(0);
  }, [token?.query]);

  const pickMember = (member: AgoraMember) => {
    if (!token) return;
    const label = member.name || member.email;
    const inserted = `@${label} `;
    const nextText = value.slice(0, token.start) + inserted + value.slice(token.end);
    onChange(nextText);
    if (!mentions.includes(member.userId) && mentions.length < AGORA_COMMENT_MAX_MENTIONS) {
      onMentionsChange([...mentions, member.userId]);
    }
    const nextPos = token.start + inserted.length;
    setCursor(nextPos);
    setDismissed(false);
    requestAnimationFrame(() => {
      areaRef.current?.focus();
      areaRef.current?.setSelectionRange(nextPos, nextPos);
    });
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (candidates.length > 0 && token) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIdx((i) => (i + 1) % candidates.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIdx((i) => (i - 1 + candidates.length) % candidates.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        pickMember(candidates[activeIdx]!);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setDismissed(true);
        return;
      }
    }
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && onSubmitShortcut) {
      e.preventDefault();
      onSubmitShortcut();
    }
  };

  return (
    <div className="agora-mention-wrap">
      <textarea
        ref={areaRef}
        id={id}
        className="agora-fb-textarea"
        rows={rows}
        maxLength={maxLength}
        disabled={disabled}
        placeholder={placeholder}
        value={value}
        onChange={(e) => {
          setDismissed(false);
          onChange(e.target.value);
          setCursor(e.target.selectionStart ?? e.target.value.length);
        }}
        onClick={(e) => setCursor(e.currentTarget.selectionStart ?? value.length)}
        onKeyUp={(e) => setCursor(e.currentTarget.selectionStart ?? value.length)}
        onKeyDown={handleKeyDown}
      />
      {candidates.length > 0 && token && (
        <ul
          className="agora-mention-popover"
          role="listbox"
          aria-label="Mention circle member"
        >
          {candidates.map((m, idx) => (
            <li
              key={m.userId}
              role="option"
              aria-selected={idx === activeIdx}
              className={'agora-mention-item' + (idx === activeIdx ? ' is-active' : '')}
              onMouseDown={(e) => {
                e.preventDefault();
                pickMember(m);
              }}
            >
              <span
                className="agora-mention-dot"
                data-agora-color={peerColorIndex(m.userId)}
                aria-hidden="true"
              />
              <span className="agora-mention-name">{m.name || m.email}</span>
              <span className="agora-mention-email">{m.email}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export interface FeedbackPanelProps {
  currentUserId: string | null;
}

export function FeedbackPanel({ currentUserId }: FeedbackPanelProps) {
  const { t } = useLocale();
  const toast = useToast();
  const ag = useAgoraState();
  const bk = useBook();

  const book = ag.activeBook;
  const open = ag.feedbackOpen && Boolean(book);
  const tab = ag.feedbackTab;

  const [filter, setFilter] = useState<FeedbackFilter>('open');
  const [draftBody, setDraftBody] = useState('');
  const [draftMentions, setDraftMentions] = useState<string[]>([]);
  const [replyForId, setReplyForId] = useState<string | null>(null);
  const [replyBody, setReplyBody] = useState('');
  const [replyMentions, setReplyMentions] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editBody, setEditBody] = useState('');
  const [busy, setBusy] = useState(false);

  const allEntries = useBookFeedback(bk.spine, t('misc.untitledBook'));
  const deactivated = useDeactivatedAuthors(book?.agoraBookId ?? null, allEntries);

  // Part 3: the comment the address asked for (?comment=): once it is in the book, the panel opens on the whole book,
  // in the list that holds it, and the card is brought into view
  const pendingComment = ag.pendingCommentId;
  useEffect(() => {
    if (!book) return;
    const list = commentDoorFilter(allEntries, pendingComment);
    if (!list || !pendingComment) return;
    setFilter(list);
    setAgoraFeedbackOpen(true, 'book');
    setPendingAgoraComment(null);
    const id = pendingComment;
    requestAnimationFrame(() => {
      const card = document.querySelector(`.agora-fb-card[data-comment-id="${CSS.escape(id)}"]`);
      card?.scrollIntoView({ block: 'center' });
      card?.classList.add('is-target');
    });
  }, [book, allEntries, pendingComment]);

  const currentSectionKey = useMemo(() => {
    if (!bk.spine || bk.active === null) return null;
    const keys = sectionKeys(bk.spine);
    return keys[bk.active] ?? null;
  }, [bk.spine, bk.active]);

  const scopedEntries = useMemo(() => {
    const byScope =
      tab === 'chapter' && currentSectionKey
        ? allEntries.filter((e) => e.sectionKey === currentSectionKey)
        : allEntries;
    return filterFeedback(byScope, filter, currentUserId);
  }, [allEntries, tab, currentSectionKey, filter, currentUserId]);
  // Part 3: how many open comments in this tab are mine to act on
  const mineCount = useMemo(() => {
    const byScope =
      tab === 'chapter' && currentSectionKey ? allEntries.filter((e) => e.sectionKey === currentSectionKey) : allEntries;
    return filterFeedback(byScope, 'mine', currentUserId).length;
  }, [allEntries, tab, currentSectionKey, currentUserId]);

  const openChapterCount = useMemo(
    () =>
      allEntries.filter(
        (e) => e.sectionKey === currentSectionKey && !e.comment.resolved,
      ).length,
    [allEntries, currentSectionKey],
  );
  const openBookCount = useMemo(
    () => allEntries.filter((e) => !e.comment.resolved).length,
    [allEntries],
  );

  if (!open || !book) return null;

  const allowComment = canAgoraComment(book);
  const isOwner = book.role === 'owner';
  const isCoAuthor = book.role === 'co_author';

  const captureCurrentAnchor = () => {
    const ed = activeEditor()?.editor ?? null;
    if (!ed || ed.isDestroyed) {
      return { quote: '', before: '', after: '', offset: 0 };
    }
    const snap = editorText(ed);
    const hasSelection = snap.end > snap.start;
    const range = hasSelection
      ? buildAnchor(snap.text, snap.start, snap.end)
      : expandAnchorForComment(snap.text, snap.start, snap.end);
    return {
      quote: range.quote,
      before: range.prefix,
      after: range.suffix,
      offset: range.start,
    };
  };

  const handleCreate = async () => {
    if (!allowComment || busy || !draftBody.trim() || !currentSectionKey) return;
    setBusy(true);
    try {
      const anchor = captureCurrentAnchor();
      await createAgoraComment(book.agoraBookId, {
        sectionKey: currentSectionKey,
        body: draftBody.trim(),
        category: 'general',
        anchor,
        mentions: draftMentions,
      });
      setDraftBody('');
      setDraftMentions([]);
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'TriangleAlert');
    } finally {
      setBusy(false);
    }
  };

  const handleReply = async (entry: FeedbackEntry) => {
    if (!allowComment || busy || !replyBody.trim()) return;
    setBusy(true);
    try {
      await replyAgoraComment(book.agoraBookId, entry.comment.id, {
        body: replyBody.trim(),
        mentions: replyMentions,
        sectionKey: entry.sectionKey,
      });
      setReplyBody('');
      setReplyMentions([]);
      setReplyForId(null);
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'TriangleAlert');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleResolve = async (entry: FeedbackEntry) => {
    if (!allowComment || busy) return;
    setBusy(true);
    try {
      await updateAgoraComment(book.agoraBookId, entry.comment.id, {
        resolved: !entry.comment.resolved,
        sectionKey: entry.sectionKey,
      });
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'TriangleAlert');
    } finally {
      setBusy(false);
    }
  };

  const handleAssign = async (entry: FeedbackEntry, to: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await updateAgoraComment(book.agoraBookId, entry.comment.id, {
        assignedTo: to || null,
        sectionKey: entry.sectionKey,
      });
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'TriangleAlert');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEdit = async (entry: FeedbackEntry) => {
    if (!allowComment || busy || !editBody.trim()) return;
    setBusy(true);
    try {
      await updateAgoraComment(book.agoraBookId, entry.comment.id, {
        body: editBody.trim(),
        sectionKey: entry.sectionKey,
      });
      setEditingId(null);
      setEditBody('');
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'TriangleAlert');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (entry: FeedbackEntry) => {
    if (!allowComment || busy) return;
    setBusy(true);
    try {
      await deleteAgoraComment(book.agoraBookId, entry.comment.id, entry.sectionKey);
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'TriangleAlert');
    } finally {
      setBusy(false);
    }
  };

  const handleJump = (entry: FeedbackEntry) => {
    if (entry.sectionIndex !== bk.active) {
      bk.select(entry.sectionIndex);
      setTimeout(() => {
        jumpToEditorialAnchor(activeEditor()?.editor ?? null, entry.comment.anchor);
      }, 120);
    } else {
      jumpToEditorialAnchor(activeEditor()?.editor ?? null, entry.comment.anchor);
    }
  };

  return (
    <aside
      className="agora-feedback-panel"
      id="agoraFeedbackPanel"
      role="complementary"
      aria-label={t('agora.feedbackTitle')}
    >
      <div className="agora-fb-head">
        <div className="agora-fb-title-row">
          <h2 className="agora-fb-title">
            <Icon name="MessagesSquare" />
            <span>{t('agora.feedbackTitle')}</span>
          </h2>
          <button
            type="button"
            className="tb-btn"
            aria-label={t('agora.drawerClose')}
            onClick={() => setAgoraFeedbackOpen(false)}
          >
            <Icon name="X" />
          </button>
        </div>

        <div className="agora-fb-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            id="tabAgoraFeedbackChapter"
            aria-selected={tab === 'chapter'}
            className={'agora-fb-tab' + (tab === 'chapter' ? ' is-active' : '')}
            onClick={() => setAgoraFeedbackTab('chapter')}
          >
            <span>{t('agora.feedbackThisChapter')}</span>
            <span className="agora-fb-num">{openChapterCount}</span>
          </button>
          <button
            type="button"
            role="tab"
            id="tabAgoraFeedbackBook"
            aria-selected={tab === 'book'}
            className={'agora-fb-tab' + (tab === 'book' ? ' is-active' : '')}
            onClick={() => setAgoraFeedbackTab('book')}
          >
            <span>{t('agora.feedbackWholeBook')}</span>
            <span className="agora-fb-num">{openBookCount}</span>
          </button>
        </div>

        <div className="agora-fb-filter-row">
          <button
            type="button"
            className={'agora-fb-filter' + (filter === 'open' ? ' is-active' : '')}
            onClick={() => setFilter('open')}
          >
            {t('agora.feedbackOpen')}
          </button>
          <span className="agora-fb-sep" aria-hidden="true">·</span>
          <button
            type="button"
            className={'agora-fb-filter' + (filter === 'resolved' ? ' is-active' : '')}
            onClick={() => setFilter('resolved')}
          >
            {t('agora.feedbackResolved')}
          </button>
          <span className="agora-fb-sep" aria-hidden="true">·</span>
          <button
            type="button"
            id="btnAgoraFeedbackMine"
            className={'agora-fb-filter' + (filter === 'mine' ? ' is-active' : '')}
            onClick={() => setFilter('mine')}
          >
            {t('agora.feedbackMine')} <span className="agora-fb-num">{mineCount}</span>
          </button>
        </div>
      </div>

      {allowComment ? (
        <div className="agora-fb-composer">
          <MentionTextarea
            id="agoraFeedbackComposer"
            value={draftBody}
            onChange={setDraftBody}
            mentions={draftMentions}
            onMentionsChange={setDraftMentions}
            members={book.members}
            placeholder={t('agora.feedbackPlaceholder')}
            maxLength={AGORA_COMMENT_MAX_BODY_CHARS}
            disabled={busy || !currentSectionKey}
            rows={2}
            onSubmitShortcut={() => void handleCreate()}
          />
          <div className="agora-fb-composer-foot">
            <span className="agora-fb-hint">{t('agora.feedbackMentionHint')}</span>
            <button
              type="button"
              className="tb-btn primary"
              id="btnAgoraPostComment"
              disabled={busy || !draftBody.trim() || !currentSectionKey}
              onClick={() => void handleCreate()}
            >
              {t('agora.feedbackPost')}
            </button>
          </div>
        </div>
      ) : (
        <p className="agora-fb-readonly-note">
          {book.readOnlyReason === 'plan_lapsed'
            ? t(agoraLapsedNoteKey(book))
            : t('agora.viewerReadOnly')}
        </p>
      )}

      <div className="agora-fb-list">
        {scopedEntries.length === 0 ? (
          <p className="agora-fb-empty">{t('agora.feedbackEmpty')}</p>
        ) : (
          scopedEntries.map((entry) => {
            const c = entry.comment;
            const isAuthor = Boolean(currentUserId && c.authorId === currentUserId);
            const canResolve = allowComment && (isOwner || isCoAuthor || isAuthor);
            // I-2: the words are the author's; the owner may delete any comment, not rewrite it (server: comments.ts)
            const canEdit = allowComment && isAuthor;
            const canDelete = allowComment && (isOwner || isAuthor);
            const canAssign = allowComment && !c.resolved && canAssignComment(book.role, isAuthor);
            const assigned = assignedLabel(c, currentUserId, t as T);
            const people = assignableMembers(book.members);
            // an assignee the member list no longer names still shows as chosen (the server clears it when they go)
            if (c.assignedTo && !people.some((m) => m.userId === c.assignedTo)) {
              people.push({ userId: c.assignedTo, name: c.assignedName || '', email: '', role: 'reviewer', addedAt: '' });
            }
            const rel = formatRelativeTime(c.createdAt);

            return (
              <article
                className={'agora-fb-card' + (c.resolved ? ' is-resolved' : '')}
                key={c.id}
                data-comment-id={c.id}
              >
                <div className="agora-fb-card-meta">
                  <span className="agora-fb-author">{authorLabel(c.authorName || t('agora.defaultOwner'), c.authorId, deactivated, t)}</span>
                  {rel && (
                    <>
                      <span className="agora-fb-sep" aria-hidden="true">·</span>
                      <span className="agora-fb-time">{rel}</span>
                    </>
                  )}
                  {tab === 'book' && (
                    <>
                      <span className="agora-fb-sep" aria-hidden="true">·</span>
                      <span className="agora-fb-chapter">{entry.sectionTitle}</span>
                    </>
                  )}
                </div>
                {assigned && <p className="agora-fb-assigned">{assigned}</p>}

                {c.anchor.quote && (
                  <button
                    type="button"
                    className="agora-fb-quote"
                    onClick={() => handleJump(entry)}
                    title={t('agora.feedbackJump')}
                  >
                    “{c.anchor.quote}”
                  </button>
                )}

                {editingId === c.id ? (
                  <div className="agora-fb-edit-box">
                    <textarea
                      className="agora-fb-textarea"
                      rows={2}
                      maxLength={AGORA_COMMENT_MAX_BODY_CHARS}
                      value={editBody}
                      onChange={(e) => setEditBody(e.target.value)}
                      disabled={busy}
                    />
                    <div className="agora-fb-actions">
                      <button
                        type="button"
                        className="agora-fb-link"
                        disabled={busy}
                        onClick={() => {
                          setEditingId(null);
                          setEditBody('');
                        }}
                      >
                        {t('set.cancel')}
                      </button>
                      <button
                        type="button"
                        className="agora-fb-link is-strong"
                        disabled={busy || !editBody.trim()}
                        onClick={() => void handleSaveEdit(entry)}
                      >
                        {t('agora.feedbackSave')}
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="agora-fb-body">{renderWithMentions(c.body, book.members)}</p>
                )}

                {c.replies.length > 0 && (
                  <ul className="agora-fb-replies">
                    {c.replies.map((rep) => (
                      <li key={rep.id} className="agora-fb-reply">
                        <div className="agora-fb-card-meta">
                          <span className="agora-fb-author">
                            {authorLabel(rep.authorName || t('agora.defaultOwner'), rep.authorId, deactivated, t)}
                          </span>
                          {formatRelativeTime(rep.createdAt) && (
                            <>
                              <span className="agora-fb-sep" aria-hidden="true">·</span>
                              <span className="agora-fb-time">
                                {formatRelativeTime(rep.createdAt)}
                              </span>
                            </>
                          )}
                        </div>
                        <p className="agora-fb-body">
                          {renderWithMentions(rep.body, book.members)}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}

                {replyForId === c.id && allowComment && (
                  <div className="agora-fb-reply-box">
                    <MentionTextarea
                      value={replyBody}
                      onChange={setReplyBody}
                      mentions={replyMentions}
                      onMentionsChange={setReplyMentions}
                      members={book.members}
                      placeholder={t('agora.feedbackReplyPlaceholder')}
                      maxLength={AGORA_REPLY_MAX_BODY_CHARS}
                      disabled={busy}
                      rows={2}
                      onSubmitShortcut={() => void handleReply(entry)}
                    />
                    <div className="agora-fb-actions">
                      <button
                        type="button"
                        className="agora-fb-link"
                        disabled={busy}
                        onClick={() => {
                          setReplyForId(null);
                          setReplyBody('');
                          setReplyMentions([]);
                        }}
                      >
                        {t('set.cancel')}
                      </button>
                      <button
                        type="button"
                        className="agora-fb-link is-strong"
                        disabled={busy || !replyBody.trim()}
                        onClick={() => void handleReply(entry)}
                      >
                        {t('agora.feedbackReply')}
                      </button>
                    </div>
                  </div>
                )}

                <div className="agora-fb-actions">
                  <button
                    type="button"
                    className="agora-fb-link"
                    onClick={() => handleJump(entry)}
                  >
                    {t('agora.feedbackJump')}
                  </button>
                  {allowComment && (
                    <button
                      type="button"
                      className="agora-fb-link"
                      onClick={() => {
                        setReplyForId(replyForId === c.id ? null : c.id);
                        setReplyBody('');
                        setReplyMentions([]);
                      }}
                    >
                      {t('agora.feedbackReply')}
                    </button>
                  )}
                  {canResolve && (
                    <button
                      type="button"
                      className="agora-fb-link"
                      disabled={busy}
                      onClick={() => void handleToggleResolve(entry)}
                    >
                      {c.resolved ? t('agora.feedbackReopen') : t('agora.feedbackResolve')}
                    </button>
                  )}
                  {canEdit && (
                    <button
                      type="button"
                      className="agora-fb-link"
                      disabled={busy}
                      onClick={() => {
                        setEditingId(c.id);
                        setEditBody(c.body);
                      }}
                    >
                      {t('agora.feedbackEdit')}
                    </button>
                  )}
                  {canAssign && (
                    <select
                      className="agora-fb-assign"
                      aria-label={t('agora.assignLabel')}
                      title={t('agora.assignLabel')}
                      value={c.assignedTo ?? ''}
                      disabled={busy}
                      onChange={(e) => void handleAssign(entry, e.target.value)}
                    >
                      <option value="">{c.assignedTo ? t('agora.assignNobody') : t('agora.assignLabel') + '…'}</option>
                      {people.map((m) => (
                        <option key={m.userId} value={m.userId}>
                          {m.userId === currentUserId ? t('agora.assignedToYou') : m.name || m.email}
                        </option>
                      ))}
                    </select>
                  )}
                  {canDelete && (
                    <button
                      type="button"
                      className="agora-fb-link is-danger"
                      disabled={busy}
                      onClick={() => void handleDelete(entry)}
                    >
                      {t('agora.feedbackDelete')}
                    </button>
                  )}
                </div>
              </article>
            );
          })
        )}
      </div>
    </aside>
  );
}
