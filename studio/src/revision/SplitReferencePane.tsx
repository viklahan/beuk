import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import * as Y from 'yjs';
import {
  bodyFragment,
  escKey,
  fragmentText,
  getMetaValue,
  observeMetaKeys,
  sectionByKey,
  sectionKeys,
  sectionMapHasBody,
  textOffsetToPos,
} from '@book/editor/index.js';
import { toBook } from '../editor/bridge';
import { useBook } from '../book/BookProvider';
import { textArrived, watchBook } from '../book/store';
import { activeEditor } from '../editor/active';
import { editorText } from '../editor/insert';
import { useMeta } from '../book/hooks';
import { closureIfLoaded, loadClosure, type Closure } from '../closure/index';
import { fmtNum } from '../history/HistoryDialog';
import { readResearch } from '../notebook/notebook';
import { RsView } from '../notebook/NotebookDialog';
import { useLocale } from '../i18n/LocaleProvider';
import type { UiKey } from '../i18n/strings';
import { Icon } from '../shell/Icon';
import { useToast } from '../shell/Toasts';
import { getAgoraActions, isAgoraEditorReadOnly, useAgoraState } from '../agora/state';
import { openCovenant } from '../covenant/CovenantDialog';
import { acceptedToast, CATEGORY_KEY, deletedToast, jumpToEditorialAnchor, jumpToSuggestion, listedDetached, rejectedToast, usePlacedIds } from './RevisionBar';
import { acceptSuggestions } from './accept';
import { placedSuggestions } from './plugin';
import {
  addCommentReply,
  deleteSectionComment,
  expandAnchorForComment,
  rejectSectionRevision,
  resolveAnchor,
  setCommentResolved,
  useSectionEditorial,
  type AuthorComment,
  type TextSuggestion,
} from './model';
import {
  focusEditorialItem,
  openCommentComposer,
  setSplitFileId,
  setSplitOpen,
  setSplitRatio,
  setSplitSectionId,
  setSplitTab,
  SPLIT_MAX,
  SPLIT_MIN,
  suggestModeAvailable,
  useEditorialUi,
  type SplitTab,
} from './state';

/* Side-by-side Split Reference View inside the writing desk:
   - Revisions: unified reading-order feed of suggestions & inline author comments
   - Chapter: read-only reference view of any other section in the book
   - Bible: live searchable Story Bible (Covenant) cards without blocking modals
   - Outline: active chapter synopsis, Scene Cards, and Notebook research notes
   - Research: one of the Notebook's research files, read only, when the book has any */

type RevFilter = 'all' | 'suggestions' | 'comments' | 'resolved';

type BibleEntryLite = {
  id: string;
  name: string;
  kind: string;
  aliases: string[];
  notes: string;
  changes: { note: string; secId?: string }[];
};

type NotebookNoteLite = {
  id: string;
  title: string;
  body: string;
  folder: string;
};

type SceneCardLite = {
  at: number;
  title: string;
  pov: string;
  summary: string;
  tags: string[];
};

function isRec(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function readBibleEntries(ydoc: Y.Doc): BibleEntryLite[] {
  const raw = getMetaValue(ydoc, 'bible');
  if (!isRec(raw) || !Array.isArray(raw.entries)) return [];
  const out: BibleEntryLite[] = [];
  for (const e of raw.entries) {
    if (!isRec(e) || typeof e.name !== 'string' || !e.name.trim()) continue;
    out.push({
      id: typeof e.id === 'string' && e.id ? e.id : e.name,
      name: e.name.trim(),
      kind: typeof e.type === 'string' && e.type ? e.type : typeof e.kind === 'string' && e.kind ? e.kind : 'character',
      aliases: Array.isArray(e.aliases) ? e.aliases.filter((x): x is string => typeof x === 'string' && !!x.trim()) : [],
      notes: typeof e.notes === 'string' && e.notes ? e.notes : typeof e.summary === 'string' ? e.summary : '',
      changes: Array.isArray(e.changes)
        ? e.changes
            .filter((c): c is Record<string, unknown> => isRec(c) && typeof c.note === 'string' && !!c.note.trim())
            .map((c) => ({ note: (c.note as string).trim(), secId: typeof c.secId === 'string' ? c.secId : undefined }))
        : [],
    });
  }
  return out;
}

function readNotebookNotes(ydoc: Y.Doc): NotebookNoteLite[] {
  const raw = getMetaValue(ydoc, 'notebook');
  if (!isRec(raw) || !Array.isArray(raw.notes)) return [];
  const out: NotebookNoteLite[] = [];
  for (const n of raw.notes) {
    if (!isRec(n)) continue;
    const title = typeof n.title === 'string' ? n.title.trim() : '';
    const body = typeof n.body === 'string' ? n.body.trim() : '';
    if (!title && !body) continue;
    out.push({
      id: typeof n.id === 'string' && n.id ? n.id : `n_${out.length}`,
      title: title || body.slice(0, 48),
      body,
      folder: typeof n.folder === 'string' ? n.folder : '',
    });
  }
  return out;
}

function readSectionSceneCards(sec: Y.Map<unknown> | null): SceneCardLite[] {
  if (!sec) return [];
  const raw = sec.get(escKey('sceneCards'));
  const val = raw instanceof Object && 'toJSON' in raw && typeof (raw as { toJSON: () => unknown }).toJSON === 'function' ? (raw as { toJSON: () => unknown }).toJSON() : raw;
  if (!Array.isArray(val)) return [];
  return val
    .filter((x): x is Record<string, unknown> => isRec(x))
    .map((x, idx) => ({
      at: typeof x.at === 'number' ? x.at : idx,
      title: typeof x.title === 'string' ? x.title : '',
      pov: typeof x.pov === 'string' ? x.pov : '',
      summary: typeof x.summary === 'string' ? x.summary : '',
      tags: Array.isArray(x.tags) ? x.tags.filter((t): t is string => typeof t === 'string') : [],
    }))
    .sort((a, b) => a.at - b.at);
}

function shortTime(iso: string, t: ReturnType<typeof useLocale>['t'], lang: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const diffMin = Math.round((Date.now() - d.getTime()) / 60000);
  if (diffMin < 1) return t('next.rev.timeJustNow');
  if (diffMin < 60) return t('next.rev.timeMinAgo', { n: fmtNum(diffMin, lang) });
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return t('next.rev.timeHrAgo', { n: fmtNum(diffHr, lang) });
  try {
    return d.toLocaleDateString(lang, { month: 'short', day: 'numeric' });
  } catch {
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }
}

export function SplitDivider({ containerRef }: { containerRef: React.RefObject<HTMLDivElement | null> }) {
  const { t } = useLocale();
  const ratio = useEditorialUi().splitRatio;
  const dragging = useRef(false);

  // the keyboard (review M6): an arrow toward the page grows the pane, as dragging there does (the pane sits at the
  // desk's end: right in a left-to-right desk, left in a right-to-left one); Home/End the ends, Enter the default
  const onKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const el = containerRef.current;
    const rtl = !!el && getComputedStyle(el).direction === 'rtl';
    let next: number | null = null;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') next = ratio + ((e.key === 'ArrowLeft') !== rtl ? 0.02 : -0.02);
    else if (e.key === 'Home') next = SPLIT_MIN;
    else if (e.key === 'End') next = SPLIT_MAX;
    else if (e.key === 'Enter') next = 0.4;
    if (next === null) return;
    e.preventDefault();
    setSplitRatio(Math.round(next * 100) / 100);
  };

  const onDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    const el = containerRef.current;
    if (!el) return;
    dragging.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    e.preventDefault();
  };

  const onMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragging.current || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    if (rect.width <= 0) return;
    const rtl = getComputedStyle(containerRef.current).direction === 'rtl';
    const fromEnd = rtl ? (e.clientX - rect.left) : (rect.right - e.clientX); // look: data, not a style
    setSplitRatio(fromEnd / rect.width);
  };

  const onUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragging.current) return;
    dragging.current = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* already released */
    }
  };

  return (
    <div
      className="split-divider"
      role="separator"
      aria-orientation="vertical"
      aria-label={t('next.rev.resizeSplit')}
      data-tip="next.rev.resizeSplit"
      tabIndex={0}
      aria-valuemin={Math.round(SPLIT_MIN * 100)}
      aria-valuemax={Math.round(SPLIT_MAX * 100)}
      aria-valuenow={Math.round(ratio * 100)}
      onKeyDown={onKey}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onDoubleClick={() => setSplitRatio(0.4)}
    />
  );
}

export function SplitReferencePane({
  ydoc,
  activeSectionMap,
  activeIndex,
}: {
  ydoc: Y.Doc;
  activeSectionMap: Y.Map<unknown> | null;
  activeIndex: number | null;
}) {
  const { t, lang } = useLocale();
  const ui = useEditorialUi();
  const { comments, revisions } = useSectionEditorial(activeSectionMap);
  const openCount = revisions.length + comments.filter((c) => !c.resolved).length;

  const suggestOn = suggestModeAvailable();
  const research = useMeta('research');
  const hasFiles = isRec(research) && Array.isArray(research.files) && research.files.length > 0;
  // the tab is remembered on the device: a book without research files opens on the first one
  const shown: SplitTab = ui.splitTab === 'files' && !hasFiles ? 'revisions' : ui.splitTab;
  const tabs: { id: SplitTab; label: string; tip: UiKey; count?: number }[] = [
    // with Suggest mode held back (state.ts) the first tab holds the comments alone, and says so
    {
      id: 'revisions',
      label: t(suggestOn ? 'next.rev.tabRevisions' : 'next.rev.filterComments'),
      tip: suggestOn ? 'next.rev.tabRevisionsTip' : 'next.rev.tabCommentsTip',
      count: openCount || undefined,
    },
    { id: 'chapter', label: t('next.rev.tabChapter'), tip: 'next.rev.tabChapterTip' },
    { id: 'bible', label: t('next.rev.tabBible'), tip: 'next.rev.tabBibleTip' },
    { id: 'notes', label: t('next.rev.tabNotes'), tip: 'next.rev.tabNotesTip' },
    ...(hasFiles ? [{ id: 'files' as const, label: t('next.rev.tabFiles'), tip: 'next.rev.tabFilesTip' as const }] : []),
  ];

  return (
    <aside className="split-pane" id="splitRefPane" aria-label={t('next.rev.split')}>
      <div className="split-head">
        <div className="split-tabs" role="tablist">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              className={'split-tab' + (shown === tab.id ? ' is-active' : '')}
              aria-selected={shown === tab.id}
              data-split-tab={tab.id}
              data-tip={tab.tip}
              onClick={() => setSplitTab(tab.id)}
            >
              <span>{tab.label}</span>
              {tab.count !== undefined && <span className="split-tab-cnt">{fmtNum(tab.count, lang)}</span>}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="rev-mini"
          id="btnCloseSplit"
          data-tip="next.rev.closeSplit"
          aria-label={t('next.rev.closeSplit')}
          onClick={() => setSplitOpen(false)}
        >
          <Icon name="X" />
        </button>
      </div>

      <div className="split-body">
        {shown === 'revisions' && (
          <RevisionsTab ydoc={ydoc} sectionMap={activeSectionMap} comments={comments} revisions={revisions} />
        )}
        {shown === 'chapter' && <ChapterRefTab ydoc={ydoc} activeIndex={activeIndex} />}
        {shown === 'bible' && <BibleRefTab ydoc={ydoc} />}
        {shown === 'notes' && <NotesRefTab ydoc={ydoc} sectionMap={activeSectionMap} />}
        {shown === 'files' && <FilesRefTab ydoc={ydoc} />}
      </div>
    </aside>
  );
}

/* ---- Tab 1: Unified Revisions & Comments Feed ---- */

function RevisionsTab({
  ydoc,
  sectionMap,
  comments,
  revisions,
}: {
  ydoc: Y.Doc;
  sectionMap: Y.Map<unknown> | null;
  comments: AuthorComment[];
  revisions: TextSuggestion[];
}) {
  const { t, lang } = useLocale();
  const toast = useToast();
  const ui = useEditorialUi();
  const ag = useAgoraState();
  const isAgoraBook = ag.activeBook !== null;
  const suggestOn = suggestModeAvailable();
  const [filter, setFilter] = useState<RevFilter>(suggestOn ? 'all' : 'comments');
  const [replyText, setReplyText] = useState<Record<string, string>>({});

  const ed = activeEditor()?.editor ?? null;
  const currentText = ed && !ed.isDestroyed ? editorText(ed).text : '';
  // the ids the page draws, kept current (drawing alone changes no prop): each entry's detached line and the order
  const placedIds = usePlacedIds(ed);

  type FeedItem =
    | { type: 'suggestion'; sortOffset: number; detached: boolean; item: TextSuggestion }
    | { type: 'comment'; sortOffset: number; detached: boolean; item: AuthorComment };

  const feed = useMemo<FeedItem[]>(() => {
    const out: FeedItem[] = [];
    const book = ed && !ed.isDestroyed ? toBook(ed.state.doc) : null;
    const toPos = (off: number) => (book ? textOffsetToPos(book, off) : off);
    if (filter === 'all' || filter === 'suggestions') {
      // where the page draws each suggestion (its position, mapped to the text's order through the comments' scale:
      // both are positions in the open chapter's document); one that is not drawn goes last, as detached
      const placed = ed && !ed.isDestroyed ? placedSuggestions(ed.state) : new Map<string, { from: number; to: number }>();
      for (const s of revisions) {
        const p = placed.get(s.id);
        // drawn nowhere (unplaced) is listed as detached: one state to the writer (RevisionBar listedDetached)
        out.push({ type: 'suggestion', sortOffset: p ? p.from : Infinity, detached: listedDetached(s, placedIds), item: s });
      }
    }
    if (filter === 'all' || filter === 'comments') {
      for (const c of comments) {
        if (c.resolved) continue;
        const res = currentText ? resolveAnchor(currentText, c.anchor) : { start: c.anchor.start, detached: false };
        out.push({ type: 'comment', sortOffset: toPos(res.start), detached: res.detached, item: c });
      }
    }
    if (filter === 'resolved') {
      for (const c of comments) {
        if (!c.resolved) continue;
        const res = currentText ? resolveAnchor(currentText, c.anchor) : { start: c.anchor.start, detached: false };
        out.push({ type: 'comment', sortOffset: res.start, detached: res.detached, item: c });
      }
    }
    out.sort((a, b) => a.sortOffset - b.sortOffset);
    return out;
  }, [comments, revisions, filter, currentText, placedIds]);

  const resolvedCount = comments.filter((c) => c.resolved).length;
  const openCommentsCount = comments.length - resolvedCount;

  return (
    <div className="split-col" id="splitRevisions">
      <div className="split-subbar">
        <div className="split-filters" role="group" aria-label={t(suggestOn ? 'next.rev.tabRevisions' : 'next.rev.filterComments')}>
          {(
            [
              ['all', t('next.rev.filterAll'), revisions.length + openCommentsCount, 'next.rev.filterAllTip'],
              ['suggestions', t('next.rev.filterSuggestions'), revisions.length, 'next.rev.filterSuggestionsTip'],
              ['comments', t('next.rev.filterComments'), openCommentsCount, 'next.rev.filterOpenTip'],
              ['resolved', t('next.rev.filterResolved'), resolvedCount, 'next.rev.filterResolvedTip'],
            ] as const
          ).filter(([id]) => suggestOn || (id !== 'all' && id !== 'suggestions')).map(([id, label, count, tip]) => (
            <button
              key={id}
              type="button"
              className={'split-flt' + (filter === id ? ' is-active' : '')}
              aria-pressed={filter === id}
              data-rev-filter={id}
              data-tip={tip}
              onClick={() => setFilter(id)}
            >
              {label}
              {count > 0 ? ` (${fmtNum(count, lang)})` : ''}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="rev-btn"
          id="btnSplitAddComment"
          data-tip="next.rev.commentTitle"
          onClick={() => {
            const live = activeEditor()?.editor ?? null;
            if (!live || live.isDestroyed) return;
            const snap = editorText(live);
            openCommentComposer(expandAnchorForComment(snap.text, snap.start, snap.end));
          }}
        >
          <Icon name="Plus" />
          <span>{t('next.rev.comment')}</span>
        </button>
      </div>

      {feed.length === 0 ? (
        <p className="split-empty">{t(suggestOn ? 'next.rev.emptyRevisions' : 'next.rev.emptyComments')}</p>
      ) : (
        <div className="rev-feed">
          {feed.map((entry) => {
            if (entry.type === 'suggestion') {
              const s = entry.item;
              const active = ui.activeId === s.id;
              return (
                <article
                  key={s.id}
                  className={'rev-card rev-card-sug' + (active ? ' is-active' : '')}
                  data-rev-card={s.id}
                  onClick={() => {
                    focusEditorialItem(s.id);
                    jumpToSuggestion(activeEditor()?.editor ?? null, s.id);
                  }}
                >
                  <div className="rev-card-top">
                    <span className="rev-meta-line">
                      {t(s.kind === 'insert' ? 'next.rev.kindInsert' : s.kind === 'delete' ? 'next.rev.kindDelete' : 'next.rev.kindReplace')}
                      {s.createdAt ? ` · ${shortTime(s.createdAt, t, lang)}` : ''}
                    </span>
                    <button
                      type="button"
                      className="rev-link"
                      data-tip="next.rev.jumpTip"
                      onClick={(e) => {
                        e.stopPropagation();
                        focusEditorialItem(s.id);
                        jumpToSuggestion(activeEditor()?.editor ?? null, s.id);
                      }}
                    >
                      {t('next.rev.jump')}
                    </button>
                  </div>
                  {entry.detached && <p className="rev-detached">{t('next.rev.detached')}</p>}
                  <div className="rev-diff">
                    {s.original && <span className="rev-diff-del">{s.original}</span>}
                    {s.proposed && <span className="rev-diff-ins">{s.proposed}</span>}
                  </div>
                  {s.note && <p className="rev-card-body">{s.note}</p>}
                  {sectionMap && !isAgoraEditorReadOnly() && (
                    <div className="rev-card-actions" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        className="rev-btn good"
                        data-sug-accept={s.id}
                        data-tip="next.rev.acceptTip"
                        disabled={entry.detached}
                        onClick={() => {
                          const live = activeEditor()?.editor ?? null;
                          if (!live) return;
                          const r = acceptSuggestions(live, ydoc, sectionMap, [s.id]);
                          if (r.accepted > 0) focusEditorialItem(null);
                          acceptedToast(toast, t, lang, r);
                        }}
                      >
                        <Icon name="Check" />
                        <span>{t('next.rev.accept')}</span>
                      </button>
                      <button
                        type="button"
                        className="rev-btn"
                        data-sug-reject={s.id}
                        data-tip="next.rev.rejectTip"
                        onClick={() => {
                          const restore = rejectSectionRevision(ydoc, sectionMap, s.id);
                          focusEditorialItem(null);
                          if (restore) rejectedToast(toast, t, lang, 1, restore);
                        }}
                      >
                        <Icon name="X" />
                        <span>{t('next.rev.reject')}</span>
                      </button>
                    </div>
                  )}
                </article>
              );
            }

            const c = entry.item;
            const active = ui.activeId === c.id;
            const rVal = replyText[c.id] ?? '';
            return (
              <article
                key={c.id}
                className={'rev-card rev-card-cmt' + (active ? ' is-active' : '') + (c.resolved ? ' is-resolved' : '')}
                data-rev-card={c.id}
                onClick={() => {
                  focusEditorialItem(c.id);
                  jumpToEditorialAnchor(activeEditor()?.editor ?? null, c.anchor);
                }}
              >
                <div className="rev-card-top">
                  <span className="rev-meta-line">
                    {t(CATEGORY_KEY[c.category])}
                    {c.createdAt ? ` · ${shortTime(c.createdAt, t, lang)}` : ''}
                    {c.resolved ? ` · ${t('next.rev.filterResolved')}` : ''}
                  </span>
                  <button
                    type="button"
                    className="rev-link"
                    data-tip="next.rev.jumpTip"
                    onClick={(e) => {
                      e.stopPropagation();
                      focusEditorialItem(c.id);
                      jumpToEditorialAnchor(activeEditor()?.editor ?? null, c.anchor);
                    }}
                  >
                    {t('next.rev.jump')}
                  </button>
                </div>
                {entry.detached && <p className="rev-detached">{t('next.rev.detached')}</p>}
                {c.anchor.quote && <p className="rev-card-quote">“{c.anchor.quote}”</p>}
                <p className="rev-card-body">{c.body}</p>
                {c.replies.length > 0 && (
                  <div className="rev-replies">
                    {c.replies.map((rep) => (
                      <p className="rev-reply" key={rep.id}>
                        {rep.authorName ? <strong>{rep.authorName}: </strong> : null}
                        {rep.body}
                      </p>
                    ))}
                  </div>
                )}
                {sectionMap && !isAgoraBook && (
                  <div className="rev-reply-row" onClick={(e) => e.stopPropagation()}>
                    <input
                      type="text"
                      className="txt-input rev-reply-input"
                      placeholder={t('next.rev.replyPh')}
                      value={rVal}
                      onChange={(e) => setReplyText((prev) => ({ ...prev, [c.id]: e.target.value }))}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && rVal.trim()) {
                          e.preventDefault();
                          addCommentReply(ydoc, sectionMap, c.id, rVal);
                          setReplyText((prev) => ({ ...prev, [c.id]: '' }));
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="rev-btn"
                      data-tip="next.rev.replyTip"
                      disabled={!rVal.trim()}
                      onClick={() => {
                        addCommentReply(ydoc, sectionMap, c.id, rVal);
                        setReplyText((prev) => ({ ...prev, [c.id]: '' }));
                      }}
                    >
                      {t('next.rev.reply')}
                    </button>
                  </div>
                )}
                {sectionMap && (
                  <div className="rev-card-actions" onClick={(e) => e.stopPropagation()}>
                    {isAgoraBook ? (
                      <button
                        type="button"
                        className="rev-btn"
                        onClick={() => getAgoraActions()?.openFeedback('chapter')}
                      >
                        <Icon name="MessagesSquare" />
                        <span>{t('agora.feedbackTitle')}</span>
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="rev-btn"
                          data-cmt-resolve={c.id}
                          data-tip={c.resolved ? 'next.rev.reopenTip' : 'next.rev.resolveTip'}
                          onClick={() => setCommentResolved(ydoc, sectionMap, c.id, !c.resolved)}
                        >
                          <Icon name={c.resolved ? 'RotateCcw' : 'CheckCircle2'} />
                          <span>{t(c.resolved ? 'next.rev.reopen' : 'next.rev.resolve')}</span>
                        </button>
                        <button
                          type="button"
                          className="rev-btn"
                          data-cmt-delete={c.id}
                          data-tip="next.rev.deleteTip"
                          onClick={() => {
                            const restore = deleteSectionComment(ydoc, sectionMap, c.id);
                            if (ui.activeId === c.id) focusEditorialItem(null);
                            if (restore) deletedToast(toast, t, restore);
                          }}
                        >
                          <Icon name="Trash2" />
                          <span>{t('next.rev.delete')}</span>
                        </button>
                      </>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ---- Tab 2: Read-Only Reference Chapter ---- */

function ChapterRefTab({ ydoc, activeIndex }: { ydoc: Y.Doc; activeIndex: number | null }) {
  const { t } = useLocale();
  const bk = useBook();
  const ui = useEditorialUi();
  const [query, setQuery] = useState('');
  const [rev, bump] = useState(0);

  const sections = useMemo(() => {
    const keys = sectionKeys(ydoc);
    return keys.map((k, idx) => {
      const rawMap = sectionByKey(ydoc, k);
      const m = rawMap instanceof Y.Map ? rawMap : null;
      const id = m && typeof m.get(escKey('id')) === 'string' ? (m.get(escKey('id')) as string) : k;
      const title = m && typeof m.get(escKey('title')) === 'string' ? (m.get(escKey('title')) as string).trim() : '';
      const num = m && typeof m.get(escKey('number')) === 'string' ? (m.get(escKey('number')) as string).trim() : '';
      const row = bk.rows.find((r) => r.index === idx);
      const label = [num, title || row?.name || t('side.untitled')].filter(Boolean).join(' — ');
      return { key: k, id, idx, label, map: m };
    });
  }, [ydoc, bk.rows, t]);

  // Default to the previous chapter (or next available) for continuity reference
  const picked = useMemo(() => {
    if (ui.splitSectionId) {
      const found = sections.find((s) => s.id === ui.splitSectionId);
      if (found) return found;
    }
    if (activeIndex !== null && activeIndex > 0 && sections[activeIndex - 1]) return sections[activeIndex - 1]!;
    if (activeIndex !== null && sections[activeIndex + 1]) return sections[activeIndex + 1]!;
    return sections[0] ?? null;
  }, [sections, ui.splitSectionId, activeIndex]);

  useEffect(() => {
    if (!picked) return;
    return watchBook(ydoc, (dk) => {
      if (dk === '' || dk === picked.key) bump((n) => n + 1);
    });
  }, [ydoc, picked]);

  const prose = useMemo(() => {
    void rev;
    if (!picked) return '';
    if (picked.map && sectionMapHasBody(picked.map) && textArrived(ydoc, picked.key)) {
      const frag = bodyFragment(ydoc, picked.key);
      return frag ? fragmentText(frag) : '';
    }
    const raw = picked.map?.get(escKey('content'));
    return typeof raw === 'string' ? raw : '';
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ydoc, picked, bk.book?.epoch, rev]);

  const paragraphs = useMemo(() => {
    const q = query.trim().toLowerCase();
    const parts = prose
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean);
    return q ? parts.filter((p) => p.toLowerCase().includes(q)) : parts;
  }, [prose, query]);

  return (
    <div className="split-col" id="splitChapter">
      <div className="split-chap-bar">
        <select
          className="txt-input split-select"
          id="splitChapterSelect"
          aria-label={t('next.rev.pickChapter')}
          value={picked?.id ?? ''}
          onChange={(e) => setSplitSectionId(e.target.value)}
        >
          {sections.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
        {picked && picked.idx !== activeIndex && (
          <button type="button" className="rev-btn" id="btnSplitOpenChap" data-tip="next.rev.openForEditTip" onClick={() => bk.select(picked.idx)}>
            <Icon name="PenLine" />
            <span>{t('next.rev.openForEdit')}</span>
          </button>
        )}
      </div>
      <div className="split-search-row">
        <input
          type="search"
          className="txt-input split-search"
          placeholder={t('next.rev.searchChapterPh')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <div className="split-prose" dir={bk.bookDir} lang={bk.bookLang}>
        {paragraphs.length === 0 ? (
          <p className="split-empty">{t('next.rev.emptyChapter')}</p>
        ) : (
          paragraphs.map((p, i) => (
            <p className="split-prose-p" key={i}>
              {p}
            </p>
          ))
        )}
      </div>
    </div>
  );
}

/* ---- Tab 3: Live Searchable Story Bible ---- */

/** The Covenant's five kinds, in the interface's words (its own labels); any other stored kind as stored. */
const BIBLE_KIND_KEY: Readonly<Record<string, UiKey>> = {
  character: 'bible.type.character',
  place: 'bible.type.place',
  thing: 'bible.type.thing',
  group: 'bible.type.group',
  lore: 'bible.type.lore',
};
function bibleKindLabel(kind: string, t: ReturnType<typeof useLocale>['t']): string {
  const key = Object.hasOwn(BIBLE_KIND_KEY, kind) ? BIBLE_KIND_KEY[kind] : undefined;
  return key ? t(key) : kind;
}

function BibleRefTab({ ydoc }: { ydoc: Y.Doc }) {
  const { t } = useLocale();
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<string>('all');
  const [entries, setEntries] = useState<BibleEntryLite[]>(() => readBibleEntries(ydoc));

  useEffect(() => {
    setEntries(readBibleEntries(ydoc));
    return observeMetaKeys(ydoc, (keys) => {
      if (keys.has('bible')) setEntries(readBibleEntries(ydoc));
    });
  }, [ydoc]);

  const kinds = useMemo(() => Array.from(new Set(entries.map((e) => e.kind))), [entries]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries.filter((e) => {
      if (kind !== 'all' && e.kind !== kind) return false;
      if (!q) return true;
      return (
        e.name.toLowerCase().includes(q) ||
        e.aliases.some((a) => a.toLowerCase().includes(q)) ||
        e.notes.toLowerCase().includes(q)
      );
    });
  }, [entries, kind, query]);

  return (
    <div className="split-col" id="splitBible">
      <div className="split-search-row">
        <input
          type="search"
          className="txt-input split-search"
          id="splitBibleSearch"
          placeholder={t('next.rev.searchBiblePh')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      {kinds.length > 1 && (
        <div className="split-filters">
          <button type="button" className={'split-flt' + (kind === 'all' ? ' is-active' : '')} aria-pressed={kind === 'all'} data-tip="next.rev.filterAllEntriesTip" onClick={() => setKind('all')}>
            {t('next.rev.filterAll')}
          </button>
          {kinds.map((k) => (
            <button key={k} type="button" className={'split-flt' + (kind === k ? ' is-active' : '')} aria-pressed={kind === k} data-tip="next.rev.filterKindTip" onClick={() => setKind(k)}>
              {bibleKindLabel(k, t)}
            </button>
          ))}
        </div>
      )}
      {shown.length === 0 ? (
        <p className="split-empty">{t('next.rev.emptyBible')}</p>
      ) : (
        <div className="split-list">
          {shown.map((e) => (
            <article className="split-ref-card" key={e.id}>
              <div className="rev-card-top">
                <div className="split-ref-title">{e.name}</div>
                <button
                  type="button"
                  className="rev-link"
                  data-tip="next.rev.openInCovenantTip"
                  onClick={() => openCovenant(e.id)}
                >
                  {t('next.rev.openInCovenant')}
                </button>
              </div>
              <div className="rev-meta-line">
                {bibleKindLabel(e.kind, t)}
                {e.aliases.length > 0 ? ` · ${e.aliases.join(', ')}` : ''}
              </div>
              {e.notes && <p className="rev-card-body">{e.notes}</p>}
              {e.changes.length > 0 && (
                <div className="rev-replies">
                  {e.changes.slice(-3).map((ch, idx) => (
                    <p className="rev-reply" key={idx}>
                      {ch.note}
                    </p>
                  ))}
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---- Tab 4: Active Chapter Synopsis, Scene Cards & Notebook ---- */

function NotesRefTab({ ydoc, sectionMap }: { ydoc: Y.Doc; sectionMap: Y.Map<unknown> | null }) {
  const { t } = useLocale();
  const [, bump] = useState(0);
  const [notes, setNotes] = useState<NotebookNoteLite[]>(() => readNotebookNotes(ydoc));

  useEffect(() => {
    setNotes(readNotebookNotes(ydoc));
    return observeMetaKeys(ydoc, (keys) => {
      if (keys.has('notebook')) setNotes(readNotebookNotes(ydoc));
    });
  }, [ydoc]);

  useEffect(() => {
    if (!sectionMap) return;
    const on = () => bump((n) => n + 1);
    sectionMap.observe(on);
    return () => sectionMap.unobserve(on);
  }, [sectionMap]);

  const synopsis = sectionMap && typeof sectionMap.get(escKey('synopsis')) === 'string' ? (sectionMap.get(escKey('synopsis')) as string).trim() : '';
  const pov = sectionMap && typeof sectionMap.get(escKey('pov')) === 'string' ? (sectionMap.get(escKey('pov')) as string).trim() : '';
  const status = sectionMap && typeof sectionMap.get(escKey('status')) === 'string' ? (sectionMap.get(escKey('status')) as string).trim() : '';
  const sceneCards = readSectionSceneCards(sectionMap);

  const hasAnything = !!synopsis || !!pov || !!status || sceneCards.length > 0 || notes.length > 0;

  return (
    <div className="split-col" id="splitNotes">
      {!hasAnything ? (
        <p className="split-empty">{t('next.rev.emptyNotes')}</p>
      ) : (
        <div className="split-list">
          {(synopsis || pov || status) && (
            <section className="split-ref-card">
              <div className="split-ref-title">{t('next.rev.synopsisLabel')}</div>
              {(pov || status) && (
                <div className="rev-meta-line">{[pov, status].filter(Boolean).join(' · ')}</div>
              )}
              {synopsis && <p className="rev-card-body">{synopsis}</p>}
            </section>
          )}

          {sceneCards.length > 0 && (
            <section className="split-section">
              <div className="split-sec-h">{t('next.rev.sceneCardsLabel')}</div>
              {sceneCards.map((sc) => (
                <article className="split-ref-card" key={sc.at}>
                  <div className="split-ref-title">{sc.title || t('next.rev.sceneFallback', { n: sc.at + 1 })}</div>
                  {(sc.pov || sc.tags.length > 0) && (
                    <div className="rev-meta-line">{[sc.pov, ...sc.tags].filter(Boolean).join(' · ')}</div>
                  )}
                  {sc.summary && <p className="rev-card-body">{sc.summary}</p>}
                </article>
              ))}
            </section>
          )}

          {notes.length > 0 && (
            <section className="split-section">
              <div className="split-sec-h">{t('next.rev.notebookLabel')}</div>
              {notes.map((n) => (
                <article className="split-ref-card" key={n.id}>
                  <div className="split-ref-title">{n.title}</div>
                  {n.folder && <div className="rev-meta-line">{n.folder}</div>}
                  {n.body && <p className="rev-card-body">{n.body}</p>}
                </article>
              ))}
            </section>
          )}
        </div>
      )}
    </div>
  );
}

/* ---- Tab 5: The Notebook's research files ---- */

/** One research file as the Notebook shows it (its RsView: a picture, a PDF, a recording, text, a Word document or a
 *  saved page), chosen from the book's files. Adding and removing files stays in the Notebook. */
function FilesRefTab({ ydoc }: { ydoc: Y.Doc }) {
  const { t } = useLocale();
  const ui = useEditorialUi();
  const stored = useMeta('research');
  const [c, setC] = useState<Closure | null>(() => closureIfLoaded());
  useEffect(() => {
    let alive = true;
    if (!c) void loadClosure().then((got) => alive && setC(got)).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [c]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `stored` is the value readResearch reads
  const files = useMemo(() => (c ? readResearch(c, ydoc).files : []), [c, ydoc, stored]);
  const f = files.find((x) => x.id === ui.splitFileId) ?? files[0];
  if (!c || !f) return null;
  return (
    <div className="split-col" id="splitFiles">
      <select className="txt-input split-select" id="splitFileSelect" aria-label={t('rs.filesLab')} value={f.id} onChange={(e) => setSplitFileId(e.target.value)}>
        {files.map((x) => (
          <option key={x.id} value={x.id}>
            {x.name}
          </option>
        ))}
      </select>
      <RsView c={c} f={f} t={(k, p) => t(k as UiKey, p as never)} id="splitFileView" key={f.id + ':' + f.data.length} />
    </div>
  );
}
