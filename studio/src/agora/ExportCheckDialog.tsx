/**
 * Agora Part 3 — "Comments are still open" before an export (design approved by V 2026-12-16: "warn and confirm").
 *
 * The Export button of a circle book with open comments opens this first. It lists the open comments by chapter, each
 * a link that opens the Feedback panel at it. The owner chooses Resolve first (the default) or Export anyway; a
 * co-author has Resolve first only, and a line that the owner can export anyway. (Reviewers and viewers do not
 * export at all.) It covers every export action, because every one of them is inside the Export screen it guards.
 */

import { useEffect } from 'react';
import { useLocale } from '../i18n/LocaleProvider';
import { Dialog } from '../shell/Dialog';
import { Icon } from '../shell/Icon';
import type { FeedbackEntry } from './FeedbackPanel';
import type { AgoraRole } from './types';

export interface ExportCheckGroup {
  sectionKey: string;
  sectionTitle: string;
  comments: { id: string; excerpt: string }[];
}

const EXCERPT_CHARS = 80;

/** The open comments, by chapter in book order; each with the start of its own words. */
export function openCommentsByChapter(entries: readonly FeedbackEntry[]): ExportCheckGroup[] {
  const groups = new Map<string, ExportCheckGroup & { idx: number }>();
  for (const e of entries) {
    if (e.comment.resolved) continue;
    let g = groups.get(e.sectionKey);
    if (!g) {
      g = { sectionKey: e.sectionKey, sectionTitle: e.sectionTitle, comments: [], idx: e.sectionIndex };
      groups.set(e.sectionKey, g);
    }
    const chars = Array.from(e.comment.body.trim());
    const excerpt = chars.length > EXCERPT_CHARS ? chars.slice(0, EXCERPT_CHARS).join('').trimEnd() + '…' : chars.join('');
    g.comments.push({ id: e.comment.id, excerpt });
  }
  return [...groups.values()].sort((a, b) => a.idx - b.idx).map(({ idx: _idx, ...g }) => g);
}

export interface ExportCheckDialogProps {
  open: boolean;
  role: AgoraRole;
  groups: readonly ExportCheckGroup[];
  /** Resolve first: close, and open the Feedback panel (at the first open comment). */
  onResolve: () => void;
  /** The owner's Export anyway: close, and open the Export screen. */
  onExportAnyway: () => void;
  /** A listed comment: close, and open the Feedback panel at it. */
  onOpenComment: (commentId: string) => void;
  onClose: () => void;
}

export function ExportCheckDialog({ open, role, groups, onResolve, onExportAnyway, onOpenComment, onClose }: ExportCheckDialogProps) {
  const { t } = useLocale();
  const isOwner = role === 'owner';
  // Resolve first is the default: the dialog focuses its first control (a comment's link), so move to it after
  useEffect(() => {
    if (!open) return;
    const id = requestAnimationFrame(() => document.getElementById('btnAgoraExportResolve')?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(id);
  }, [open]);

  return (
    <Dialog open={open} onClose={onClose} id="modalAgoraExportCheck" z={76} labelledBy="agoraExportCheckTitle" describedBy="agoraExportCheckBody" modalStyle={{ maxWidth: 520 }}>
      <h2 id="agoraExportCheckTitle">
        <Icon name="MessagesSquare" />
        <span>{t('agora.exportCheckTitle')}</span>
      </h2>
      <p className="m-sub" id="agoraExportCheckBody">
        {t('agora.exportCheckBody')}
      </p>
      <div className="agora-xc-list">
        {groups.map((g) => (
          <section key={g.sectionKey} className="agora-xc-group">
            <h3 className="agora-xc-chapter">{g.sectionTitle}</h3>
            <ul>
              {g.comments.map((c) => (
                <li key={c.id}>
                  <button type="button" className="agora-fb-link agora-xc-comment" onClick={() => onOpenComment(c.id)}>
                    {c.excerpt}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      {!isOwner && <p className="cover-note">{t('agora.exportCheckOwnerOnly')}</p>}
      <div className="modal-actions">
        {isOwner && (
          <button type="button" className="tb-btn" id="btnAgoraExportAnyway" onClick={onExportAnyway}>
            {t('agora.exportCheckAnyway')}
          </button>
        )}
        <button type="button" className="tb-btn primary" id="btnAgoraExportResolve" onClick={onResolve}>
          {t('agora.exportCheckResolve')}
        </button>
      </div>
    </Dialog>
  );
}
