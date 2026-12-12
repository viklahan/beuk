/**
 * Agora Part 1 — Blocking Removal Notice Modal.
 *
 * Shown before a removed book can be opened on a member's device:
 * - Headline: "<owner> removed you from <book> on <date>. It will be removed from this device."
 * - If unsyncedCount > 0: "<N> changes made on this device never reached the circle and will be lost."
 * - ONE button: "Remove from this device" (no "keep a copy" route).
 * - Closing the tab without clicking only postpones this notice; the server
 *   keeps it pending until `ack-removal` succeeds after local wipe.
 */

import { useState } from 'react';
import { Dialog } from '../shell/Dialog';
import { Icon } from '../shell/Icon';
import { useLocale } from '../i18n/LocaleProvider';
import { wipeRemovedAgoraBookFromDevice } from './conversion';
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

export function RemovalNoticeModal({
  notice,
  unsyncedCount,
  knownSectionKeys = [],
  onRemoved,
}: RemovalNoticeModalProps) {
  const { t, lang } = useLocale();
  const [busy, setBusy] = useState(false);

  if (!notice) return null;

  const dateText = formatRemovalDate(notice.removedAt, lang);
  const headline =
    notice.headline ||
    t('agora.removedHeadline', {
      owner: notice.ownerName,
      book: notice.bookTitle,
      date: dateText,
    });

  const unsyncedText =
    unsyncedCount === 1
      ? t('agora.removedUnsyncedOne')
      : t('agora.removedUnsynced', { n: unsyncedCount });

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
      {unsyncedCount > 0 && (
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
