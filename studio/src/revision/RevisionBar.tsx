import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import type * as Y from 'yjs';
import { textOffsetToPos } from '@book/editor/index.js';
import { toBook } from '../editor/bridge';
import { editorText } from '../editor/insert';
import { fmtNum } from '../history/HistoryDialog';
import { useLocale } from '../i18n/LocaleProvider';
import type { UiKey } from '../i18n/strings';
import { Icon } from '../shell/Icon';
import { closureIfLoaded } from '../closure';
import { useToast } from '../shell/Toasts';
import { useConfirm } from '../shell/Dialog';
import { acceptSuggestions } from './accept';
import { placedSuggestions } from './plugin';
import { getAgoraActions, isAgoraEditorReadOnly, useAgoraState } from '../agora/state';
import {
  addCommentReply,
  addSectionComment,
  COMMENT_CATEGORIES,
  deleteSectionComment,
  rejectSectionRevision,
  rejectSectionRevisions,
  resolveAnchor,
  setCommentResolved,
  type AnchorRange,
  type AuthorComment,
  type CommentCategory,
  type TextSuggestion,
} from './model';
import {
  closeCommentComposer,
  focusEditorialItem,
  setSplitOpen,
  setWriteMode,
  suggestModeAvailable,
  useEditorialUi,
} from './state';

/* Quiet editorial revision strip above the writing page + inline comment composer
   + compact focused-item card (when Split View is closed). */

/** Beuk's delete-with-Undo (as a chapter's delete): "Comment deleted", Undo for CHOP_TOAST_MS; Undo puts it back as it
 *  was (deleteSectionComment's restore). Shared by the focused-comment card and the side pane. */
export function deletedToast(
  toast: ReturnType<typeof useToast>,
  t: (k: UiKey) => string,
  restore: () => boolean,
): void {
  toast(t('next.rev.deletedToast'), 'Trash2', {
    label: t('chop.undo'),
    ms: closureIfLoaded()?.api.CHOP_TOAST_MS,
    onClick: () => {
      if (restore()) toast(t('chop.undone'), 'Undo2');
    },
  });
}

/** Reject's toast: "Dismissed N suggestions", Undo for CHOP_TOAST_MS puts them back (rejectSectionRevisions' restore). */
export function rejectedToast(
  toast: ReturnType<typeof useToast>,
  t: (k: UiKey, v?: Record<string, string | number>) => string,
  lang: string,
  n: number,
  restore: () => boolean,
): void {
  toast(t('next.rev.rejectedToast', { count: n, n: fmtNum(n, lang) }), 'X', {
    label: t('chop.undo'),
    ms: closureIfLoaded()?.api.CHOP_TOAST_MS,
    onClick: () => {
      if (restore()) toast(t('chop.undone'), 'Undo2');
    },
  });
}

/** Accept's toast: how many were accepted, and a word when some could not be placed. Detached and unplaced (anchors
 *  that do not stand on its words: Accept's `unplaced`) are one state to the writer (design "Draw and Accept": "listed
 *  in the bar with its words, unplaced, to copy or reject"): both are told as detached. */
export function acceptedToast(toast: ReturnType<typeof useToast>, t: (k: UiKey, v?: Record<string, string | number>) => string, lang: string, r: { accepted: number; detached: number; unplaced?: number }): void {
  if (r.accepted > 0) toast(t('next.rev.acceptedToast', { count: r.accepted, n: fmtNum(r.accepted, lang) }), 'Check');
  if (r.detached + (r.unplaced ?? 0) > 0) toast(t('next.rev.detached'), 'Info');
}

/** Shown as detached: marked detached, or drawn nowhere by the open editor (`placed`: its placedSuggestions; null when
 *  no editor is open here, where only the stored mark is known). Design "Draw and Accept": a suggestion that is not
 *  drawn "is listed in the bar with its words, unplaced, to copy or reject", the same state as detached. */
export function listedDetached(s: { id: string; detached: boolean }, placed: { has(id: string): boolean } | null): boolean {
  return s.detached || (!!placed && !placed.has(s.id));
}

/** The ids the open editor draws (placedSuggestions), as React state. Drawing ('place', 'anchors': a suggestion's anchors
 *  arriving alone) changes no doc and no React state, so the bar listens to the editor's transactions; the state changes
 *  only when the set of ids does (not on each keystroke, whose mapping makes a new map). null: no editor open here. */
export function usePlacedIds(editor: Editor | null): ReadonlySet<string> | null {
  const live = editor && !editor.isDestroyed ? editor : null;
  const [sig, setSig] = useState<string | null>(() => (live ? placedSig(live) : null));
  useEffect(() => {
    if (!live) {
      setSig(null);
      return;
    }
    const on = () => {
      if (!live.isDestroyed) setSig(placedSig(live));
    };
    on();
    live.on('transaction', on);
    return () => {
      live.off('transaction', on);
    };
  }, [live]);
  return useMemo(() => (sig === null ? null : new Set(sig ? sig.split('\n') : [])), [sig]);
}
const placedSig = (e: Editor): string => [...placedSuggestions(e.state).keys()].sort().join('\n');

/** Select and scroll to a suggestion where the page draws it. False when it is not placed (detached). */
export function jumpToSuggestion(editor: Editor | null, id: string): boolean {
  if (!editor || editor.isDestroyed) return false;
  const p = placedSuggestions(editor.state).get(id);
  if (!p) return false;
  editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, p.from, p.to)).scrollIntoView());
  editor.view.focus();
  return true;
}

export const CATEGORY_KEY: Readonly<Record<CommentCategory, UiKey>> = {
  general: 'next.rev.cat.general',
  prose: 'next.rev.cat.prose',
  plot: 'next.rev.cat.plot',
  continuity: 'next.rev.cat.continuity',
  fact: 'next.rev.cat.fact',
};

/** Select and scroll the chapter editor directly to a comment/suggestion anchor. */
export function jumpToEditorialAnchor(editor: Editor | null, anchor: AnchorRange): boolean {
  if (!editor || editor.isDestroyed) return false;
  const snap = editorText(editor);
  const res = resolveAnchor(snap.text, anchor);
  const bookDoc = toBook(editor.state.doc);
  const maxPos = editor.state.doc.content.size;
  const from = Math.max(0, Math.min(maxPos, textOffsetToPos(bookDoc, res.start)));
  const to = Math.max(from, Math.min(maxPos, textOffsetToPos(bookDoc, res.end)));
  editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, from, to)).scrollIntoView());
  editor.view.focus();
  return !res.detached;
}

type Props = {
  ydoc: Y.Doc | null;
  sectionMap: Y.Map<unknown> | null;
  editor: Editor | null;
  comments: AuthorComment[];
  revisions: TextSuggestion[];
};

export function RevisionBar({ ydoc, sectionMap, editor, comments, revisions }: Props) {
  const { t, lang } = useLocale();
  const toast = useToast();
  const ui = useEditorialUi();
  const ag = useAgoraState();
  const isAgoraBook = ag.activeBook !== null;
  const [cat, setCat] = useState<CommentCategory>('general');
  const [draft, setDraft] = useState('');
  const [replyDraft, setReplyDraft] = useState('');
  const draftRef = useRef<HTMLTextAreaElement>(null);

  const confirm = useConfirm();
  const openComments = useMemo(() => comments.filter((c) => !c.resolved), [comments]);

  // Reset composer fields when opening on a new anchor
  useLayoutEffect(() => {
    if (ui.composer) {
      setDraft('');
      setCat('general');
      draftRef.current?.focus({ preventScroll: true });
    }
  }, [ui.composer]);

  useEffect(() => {
    setReplyDraft('');
  }, [ui.activeId]);

  // the ids the page draws, kept current (drawing alone changes no prop): the card's detached line and the order
  const placedIds = usePlacedIds(editor);
  const orderedItems = useMemo(() => {
    // in the page's order: a suggestion where it is drawn, a comment where its anchor is (a detached one last)
    const live = editor && !editor.isDestroyed ? editor : null;
    const text = live ? editorText(live).text : '';
    const book = live ? toBook(live.state.doc) : null;
    const placed = live ? placedSuggestions(live.state) : new Map<string, { from: number; to: number }>();
    type Entry = { id: string; pos: number; jump: () => void };
    const entries: Entry[] = [
      ...revisions.map((r) => ({ id: r.id, pos: placed.get(r.id)?.from ?? Infinity, jump: () => void jumpToSuggestion(live, r.id) })),
      ...openComments.map((c) => ({
        id: c.id,
        pos: book && text ? textOffsetToPos(book, resolveAnchor(text, c.anchor).start) : c.anchor.start,
        jump: () => void jumpToEditorialAnchor(live, c.anchor),
      })),
    ];
    entries.sort((a, b) => a.pos - b.pos);
    return entries;
  }, [editor, revisions, openComments, placedIds]);

  const showBar = ui.mode === 'suggest' || revisions.length > 0 || openComments.length > 0 || ui.composer !== null;
  if (!showBar || !ydoc || !sectionMap) return null;

  const stepItem = (dir: -1 | 1) => {
    if (!orderedItems.length) return;
    const curIdx = orderedItems.findIndex((x) => x.id === ui.activeId);
    const nextIdx = curIdx === -1 ? (dir > 0 ? 0 : orderedItems.length - 1) : (curIdx + dir + orderedItems.length) % orderedItems.length;
    const target = orderedItems[nextIdx]!;
    focusEditorialItem(target.id);
    target.jump();
  };

  const saveComment = () => {
    if (!ui.composer || !draft.trim()) return;
    if (isAgoraBook) {
      closeCommentComposer();
      getAgoraActions()?.openFeedback('chapter');
      return;
    }
    const created = addSectionComment(ydoc, sectionMap, {
      anchor: ui.composer,
      body: draft,
      category: cat,
    });
    closeCommentComposer();
    focusEditorialItem(created.id);
    setDraft('');
  };

  const suggestOn = suggestModeAvailable();
  // a circle's reader (a viewer, a reviewer, a lapsed plan) sees the suggestions and settles none: no Accept, no Reject,
  // no Write/Suggest switch (useAgoraState above redraws this when the role changes)
  const canSettle = !isAgoraEditorReadOnly();
  const focusedSuggestion = !ui.splitOpen && ui.activeId ? revisions.find((r) => r.id === ui.activeId) ?? null : null;
  const focusedComment = !ui.splitOpen && ui.activeId ? comments.find((c) => c.id === ui.activeId) ?? null : null;
  // drawn nowhere (unplaced) or marked detached: one state to the writer, shown as detached (listedDetached)
  const focusedDetached = !!focusedSuggestion && listedDetached(focusedSuggestion, placedIds);

  return (
    <div className="rev-wrap" id="revisionBarWrap">
      <div className={'rev-bar' + (ui.mode === 'suggest' ? ' is-suggesting' : '')} id="revisionBar" role="region" aria-label={t(suggestOn ? 'next.rev.tabRevisions' : 'next.rev.filterComments')}>
        <div className="rev-bar-start">
          {suggestOn && canSettle && <div className="rev-mode-seg" role="group" aria-label={t('next.rev.suggestMode')}>
            <button
              type="button"
              className={ui.mode === 'write' ? 'is-active' : ''}
              aria-pressed={ui.mode === 'write'}
              data-tip="next.rev.writeTitle"
              onClick={() => setWriteMode('write')}
            >
              {t('next.rev.writeMode')}
            </button>
            <button
              type="button"
              className={ui.mode === 'suggest' ? 'is-active' : ''}
              aria-pressed={ui.mode === 'suggest'}
              data-tip="next.rev.suggestTitle"
              onClick={() => setWriteMode('suggest')}
            >
              {t('next.rev.suggestMode')}
            </button>
          </div>}
          <span className="rev-bar-meta" id="revSummary">
            {/* each count in its language's own plural form (t's count: the CLDR category, then the Plural twin);
                with Suggest mode held back, the comments alone */}
            {(suggestOn ? t('next.rev.summarySug', { count: revisions.length, n: fmtNum(revisions.length, lang) }) + ' · ' : '') +
              t('next.rev.summaryCom', { count: openComments.length, n: fmtNum(openComments.length, lang) })}
          </span>
        </div>

        <div className="rev-bar-end">
          {orderedItems.length > 0 && (
            <div className="rev-nav">
              <button type="button" className="rev-mini" data-tip="next.rev.prev" aria-label={t('next.rev.prev')} onClick={() => stepItem(-1)}>
                <Icon name="ChevronUp" />
              </button>
              <button type="button" className="rev-mini" data-tip="next.rev.next" aria-label={t('next.rev.next')} onClick={() => stepItem(1)}>
                <Icon name="ChevronDown" />
              </button>
            </div>
          )}
          {revisions.length > 0 && canSettle && (
            <>
              <button
                type="button"
                className="rev-btn good"
                id="btnRevAcceptAll"
                data-tip="next.rev.acceptAllTip"
                onClick={() => {
                  if (!editor) return;
                  // one transaction, one undo step (accept.ts)
                  const r = acceptSuggestions(editor, ydoc, sectionMap, null);
                  if (r.accepted > 0) focusEditorialItem(null);
                  acceptedToast(toast, t, lang, r);
                }}
              >
                <Icon name="Check" />
                <span>{t('next.rev.acceptAll')}</span>
              </button>
              <button
                type="button"
                className="rev-btn"
                id="btnRevRejectAll"
                data-tip="next.rev.rejectAllTip"
                onClick={async () => {
                  // every suggestion at once: asked first, and Undo in the toast (design: "Reject")
                  const ok = await confirm({ title: t('next.rev.rejectAll'), body: t('next.rev.rejectAllConfirm'), yes: t('next.rev.rejectAll'), no: t('next.rev.cancel'), defaultNo: true });
                  if (!ok) return;
                  const r = rejectSectionRevisions(ydoc, sectionMap);
                  if (r.n > 0) {
                    focusEditorialItem(null);
                    rejectedToast(toast, t, lang, r.n, r.restore);
                  }
                }}
              >
                <Icon name="X" />
                <span>{t('next.rev.rejectAll')}</span>
              </button>
            </>
          )}
          {!ui.splitOpen && (
            <button type="button" className="rev-btn" id="btnRevOpenPane" data-tip={suggestOn ? 'next.rev.openFeedTip' : 'next.rev.openFeedTipComments'} onClick={() => setSplitOpen(true, 'revisions')}>
              <Icon name="Columns2" />
              <span>{t('next.rev.openFeed')}</span>
            </button>
          )}
        </div>
      </div>

      {ui.composer && (
        <div className="rev-composer" id="revCommentComposer" role="region" aria-label={t('next.rev.composerTitle')}>
          <div className="rev-composer-top">
            <span className="rev-composer-h">{t('next.rev.composerTitle')}</span>
            {ui.composer.quote && <span className="rev-quote-inline">“{ui.composer.quote.slice(0, 88)}”</span>}
          </div>
          <div className="rev-cat-row" role="group" aria-label={t('next.rev.composerTitle')}>
            {COMMENT_CATEGORIES.map((c) => (
              <button key={c} type="button" className={'rev-cat-btn' + (cat === c ? ' is-active' : '')} aria-pressed={cat === c} data-tip="next.rev.catTip" onClick={() => setCat(c)}>
                {t(CATEGORY_KEY[c])}
              </button>
            ))}
          </div>
          <textarea
            ref={draftRef}
            id="revCommentInput"
            className="txt-input rev-textarea"
            rows={2}
            placeholder={t('next.rev.composerPh')}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                closeCommentComposer();
              } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                saveComment();
              }
            }}
          />
          <div className="rev-composer-actions">
            <button type="button" className="rev-btn" id="btnCancelComment" data-tip="next.rev.cancelCommentTip" onClick={closeCommentComposer}>
              {t('next.rev.cancel')}
            </button>
            <button type="button" className="rev-btn primary" id="btnSaveComment" data-tip="next.rev.saveCommentTip" disabled={!draft.trim()} onClick={saveComment}>
              <Icon name="Check" />
              <span>{t('next.rev.saveComment')}</span>
            </button>
          </div>
        </div>
      )}

      {focusedSuggestion && (
        <div className="rev-quick" id="revQuickCard">
          <div className="rev-quick-head">
            <span className="rev-meta-line">
              {t(focusedSuggestion.kind === 'insert' ? 'next.rev.kindInsert' : focusedSuggestion.kind === 'delete' ? 'next.rev.kindDelete' : 'next.rev.kindReplace')}
            </span>
            <button type="button" className="rev-mini" data-tip="next.rev.cancel" aria-label={t('next.rev.cancel')} onClick={() => focusEditorialItem(null)}>
              <Icon name="X" />
            </button>
          </div>
          {focusedDetached && <p className="rev-detached">{t('next.rev.detached')}</p>}
          <div className="rev-diff">
            {focusedSuggestion.original && <span className="rev-diff-del">{focusedSuggestion.original}</span>}
            {focusedSuggestion.proposed && <span className="rev-diff-ins">{focusedSuggestion.proposed}</span>}
          </div>
          {canSettle && <div className="rev-quick-actions">
            <button
              type="button"
              className="rev-btn good"
              data-tip="next.rev.acceptTip"
              disabled={focusedDetached}
              onClick={() => {
                if (!editor) return;
                const r = acceptSuggestions(editor, ydoc, sectionMap, [focusedSuggestion.id]);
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
              data-tip="next.rev.rejectTip"
              onClick={() => {
                const restore = rejectSectionRevision(ydoc, sectionMap, focusedSuggestion.id);
                focusEditorialItem(null);
                if (restore) rejectedToast(toast, t, lang, 1, restore);
              }}
            >
              <Icon name="X" />
              <span>{t('next.rev.reject')}</span>
            </button>
          </div>}
        </div>
      )}

      {focusedComment && (
        <div className="rev-quick" id="revQuickCard">
          <div className="rev-quick-head">
            <span className="rev-meta-line">
              {focusedComment.authorName ? `${focusedComment.authorName} · ` : ''}
              {t(CATEGORY_KEY[focusedComment.category])}
              {focusedComment.resolved ? ` · ${t('next.rev.filterResolved')}` : ''}
            </span>
            <button type="button" className="rev-mini" data-tip="next.rev.cancel" aria-label={t('next.rev.cancel')} onClick={() => focusEditorialItem(null)}>
              <Icon name="X" />
            </button>
          </div>
          {focusedComment.anchor.quote && <p className="rev-card-quote">“{focusedComment.anchor.quote}”</p>}
          <p className="rev-card-body">{focusedComment.body}</p>
          {focusedComment.replies.length > 0 && (
            <div className="rev-replies">
              {focusedComment.replies.map((rep) => (
                <p className="rev-reply" key={rep.id}>
                  {rep.authorName ? <strong>{rep.authorName}: </strong> : null}
                  {rep.body}
                </p>
              ))}
            </div>
          )}
          {isAgoraBook ? (
            <div className="rev-quick-actions">
              <button
                type="button"
                className="rev-btn"
                onClick={() => {
                  focusEditorialItem(null);
                  getAgoraActions()?.openFeedback('chapter');
                }}
              >
                <Icon name="MessagesSquare" />
                <span>{t('agora.feedbackTitle')}</span>
              </button>
            </div>
          ) : (
            <>
              <div className="rev-reply-row">
                <input
                  type="text"
                  className="txt-input rev-reply-input"
                  placeholder={t('next.rev.replyPh')}
                  value={replyDraft}
                  onChange={(e) => setReplyDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && replyDraft.trim()) {
                      e.preventDefault();
                      addCommentReply(ydoc, sectionMap, focusedComment.id, replyDraft);
                      setReplyDraft('');
                    }
                  }}
                />
                <button
                  type="button"
                  className="rev-btn"
                  data-tip="next.rev.replyTip"
                  disabled={!replyDraft.trim()}
                  onClick={() => {
                    addCommentReply(ydoc, sectionMap, focusedComment.id, replyDraft);
                    setReplyDraft('');
                  }}
                >
                  {t('next.rev.reply')}
                </button>
              </div>
              <div className="rev-quick-actions">
                <button
                  type="button"
                  className="rev-btn"
                  id="btnRevCmtResolve"
                  data-tip={focusedComment.resolved ? 'next.rev.reopenTip' : 'next.rev.resolveTip'}
                  onClick={() => {
                    setCommentResolved(ydoc, sectionMap, focusedComment.id, !focusedComment.resolved);
                    if (!focusedComment.resolved) focusEditorialItem(null);
                  }}
                >
                  <Icon name={focusedComment.resolved ? 'RotateCcw' : 'CheckCircle2'} />
                  <span>{t(focusedComment.resolved ? 'next.rev.reopen' : 'next.rev.resolve')}</span>
                </button>
                <button
                  type="button"
                  className="rev-btn"
                  id="btnRevCmtDelete"
                  data-tip="next.rev.deleteTip"
                  onClick={() => {
                    const restore = deleteSectionComment(ydoc, sectionMap, focusedComment.id);
                    focusEditorialItem(null);
                    if (restore) deletedToast(toast, t, restore);
                  }}
                >
                  <Icon name="Trash2" />
                  <span>{t('next.rev.delete')}</span>
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
