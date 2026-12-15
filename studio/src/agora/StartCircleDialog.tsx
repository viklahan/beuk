/**
 * Agora Part 1 — "Start a circle…" dialog.
 *
 * - Owner-only trigger for converting a solo shelf book into an Agora circle.
 * - Trial / lapsed accounts see `"Agora is part of the paid plan"` with a
 *   subscribe link; nothing is converted.
 * - Paid accounts save their latest shelf copy FIRST before starting the
 *   circle (`If-Match` revision); if the save fails, conversion is refused
 *   with a clear reason.
 */

import { useState } from 'react';
import { Dialog } from '../shell/Dialog';
import { Icon } from '../shell/Icon';
import { useLocale } from '../i18n/LocaleProvider';
import { startCircleForBook, type SaveShelfResult } from './conversion';
import type { AgoraBookDetails } from './types';

export interface StartCircleDialogProps {
  open: boolean;
  onClose: () => void;
  bookTitle: string;
  paid: boolean;
  onSaveShelfFirst: () => Promise<SaveShelfResult>;
  onStarted: (details: AgoraBookDetails, storageKey: string) => void;
}

export function StartCircleDialog({
  open,
  onClose,
  bookTitle,
  paid,
  onSaveShelfFirst,
  onStarted,
}: StartCircleDialogProps) {
  const { t } = useLocale();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleStart = async () => {
    if (busy) return;
    setError(null);
    setBusy(true);
    try {
      const result = await startCircleForBook(onSaveShelfFirst);
      if (!result.ok || !result.details || !result.storageKey) {
        setError(result.error ?? t('agora.startSaveFirst'));
        return;
      }
      onStarted(result.details, result.storageKey);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={() => {
        if (!busy) {
          setError(null);
          onClose();
        }
      }}
      id="modalAgoraStart"
      z={76}
      labelledBy="agoraStartTitle"
      modalStyle={{ maxWidth: 480 }}
    >
      <h2 id="agoraStartTitle">
        <Icon name="Users" />
        <span>{t('agora.startCircle')}</span>
      </h2>

      {!paid ? (
        <>
          <p className="m-sub" id="agoraPaidGateCopy">
            {t('agora.paidGate')}
          </p>
          <p className="cover-note">{t('agora.lapsedReadOnly')}</p>
          <div className="modal-actions">
            <button type="button" className="tb-btn" onClick={onClose}>
              {t('set.cancel')}
            </button>
            <a className="tb-btn primary" href="/account#plan" id="btnAgoraSubscribe">
              {t('agora.joinCircle')}
            </a>
          </div>
        </>
      ) : (
        <>
          <p className="m-sub">
            {t('agora.startConfirm', { book: bookTitle || t('misc.untitledBook') })}
          </p>
          <p className="cover-note">{t('agora.startSaveFirst')}</p>
          {error && (
            <p className="agora-error" role="alert" id="agoraStartError">
              {error}
            </p>
          )}
          <div className="modal-actions">
            <button type="button" className="tb-btn" disabled={busy} onClick={onClose}>
              {t('set.cancel')}
            </button>
            <button
              type="button"
              className="tb-btn primary"
              id="btnAgoraConfirmStart"
              disabled={busy}
              onClick={() => void handleStart()}
            >
              <Icon name={busy ? 'Loader2' : 'Users'} />
              <span>{t('agora.startCircle')}</span>
            </button>
          </div>
        </>
      )}
    </Dialog>
  );
}
