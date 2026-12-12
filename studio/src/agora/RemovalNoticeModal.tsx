/**
 * Agora Part 1 — Blocking Removal Notice Modal.
 *
 * Shown before a removed/closed/deleted book can be opened on a member's device:
 * - Headline derived from server notice or localized fallback by `notice.reason`.
 * - If unsynced edits exist (combining live + persisted unsynced count):
 *   "<N> changes made on this device never reached the circle and will be lost."
 * - ONE button: "Remove from this device" (no "keep a copy" route).
 * - Closing the tab without clicking only postpones this notice; the server
 *   keeps it pending until `ack-removal` succeeds after local wipe.
 */

import { useState } from 'react';
import { Dialog } from '../shell/Dialog';
import { Icon } from '../shell/Icon';
import { useLocale } from '../i18n/LocaleProvider';
import { wipeRemovedAgoraBookFromDevice } from './conversion';
import { readPersistedUnsyncedCount } from './transport';
import type { AgoraRemovalNotice } from './types';

export interface RemovalNoticeModalProps {
  notice: AgoraRemovalNotice | null;
  unsyncedCount: number;
  knownSectionKeys?: readonly string[];
  onRemoved?: () => void;
}

function formatRemovalDate(iso: string, lang: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat(lang, {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    }).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

function fallbackHeadlineKey(
  reason: AgoraRemovalNotice['reason'],
): 'agora.closedHeadline' | 'agora.bookDeletedHeadline' | 'agora.ownerDeletedHeadline' | 'agora.removedHeadline' {
  switch (reason) {
    case 'circle_closed':
      return 'agora.closedHeadline';
    case 'book_deleted':
      return 'agora.bookDeletedHeadline';
    case 'owner_deleted':
      return 'agora.ownerDeletedHeadline';
    default:
      return 'agora.removedHeadline';
  }
}

export function RemovalNoticeModal({
  notice,
  unsyncedCount,
  knownSectionKeys = [],
  onRemoved,
}: RemovalNoticeModalProps) {
  const { t, lang } = useLocale();
  const [busy, setBusy] = useState(false);

  if (!notice) return null;

  const effectiveUnsynced = Math.max(
    unsyncedCount,
    readPersistedUnsyncedCount(notice.agoraBookId),
  );

  const dateText = formatRemovalDate(notice.removedAt, lang);
  const headline =
    notice.headline ||
    t(fallbackHeadlineKey(notice.reason), {
      owner: notice.ownerName,
      book: notice.bookTitle,
      date: dateText,
    });

  const unsyncedText =
    effectiveUnsynced === 1
      ? t('agora.removedUnsyncedOne')
      : t('agora.removedUnsynced', { n: effectiveUnsynced });

  const handleConfirmRemoval = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await wipeRemovedAgoraBookFromDevice(notice.agoraBookId, knownSectionKeys);
      onRemoved?.();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onClose={() => undefined}
      id="modalAgoraRemoval"
      z={95}
      labelledBy="agoraRemovalTitle"
      describedBy="agoraRemovalBody"
      role="alertdialog"
      modalStyle={{ maxWidth: 480 }}
    >
      <h2 id="agoraRemovalTitle">
        <Icon name="TriangleAlert" />
        <span>{t('agora.status.removed')}</span>
      </h2>
      <p className="m-sub" id="agoraRemovalBody">
        {headline}
      </p>
      {effectiveUnsynced > 0 && (
        <p className="agora-removal-unsynced" id="agoraRemovalUnsynced">
          {unsyncedText}
        </p>
      )}
      <div className="modal-actions">
        <button
          type="button"
          className="tb-btn primary"
          id="btnAgoraRemoveFromDevice"
          disabled={busy}
          onClick={() => void handleConfirmRemoval()}
        >
          <Icon name="Trash2" />
          <span>{t('agora.removedDismiss')}</span>
        </button>
      </div>
    </Dialog>
  );
}
