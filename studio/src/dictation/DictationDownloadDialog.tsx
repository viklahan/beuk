/* BEUK:dictlocal — First-use on-device speech model download consent dialog (2.0 Studio only).
   Never starts downloading until the writer explicitly taps Download. */

import { useEffect, useRef, useState } from 'react';
import { useLocale } from '../i18n/LocaleProvider';
import { Dialog } from '../shell/Dialog';
import { Icon } from '../shell/Icon';
import { dictationDownloadSizeMb, downloadDictationModel, type DownloadProgress } from './modelCache';
import { closeDownloadDialog, useDictLocalUi } from './router';

export function DictationDownloadDialog() {
  const { t } = useLocale();
  const ui = useDictLocalUi();
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState<DownloadProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const sizeMb = dictationDownloadSizeMb();

  useEffect(() => {
    if (!ui.dialogOpen) {
      abortRef.current?.abort();
      abortRef.current = null;
      setDownloading(false);
      setProgress(null);
      setError(null);
    }
  }, [ui.dialogOpen]);

  const handleClose = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setDownloading(false);
    closeDownloadDialog(false);
  };

  const handleStartDownload = async () => {
    if (downloading) return;
    setError(null);
    setDownloading(true);
    setProgress({ loadedBytes: 0, totalBytes: sizeMb * 1_048_576, percent: 0, currentFile: '' });

    const ac = new AbortController();
    abortRef.current = ac;

    try {
      await downloadDictationModel({
        signal: ac.signal,
        onProgress: (p) => setProgress(p),
      });
      abortRef.current = null;
      setDownloading(false);
      closeDownloadDialog(true);
    } catch (err) {
      abortRef.current = null;
      setDownloading(false);
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      setError(t('dictlocal.dlError'));
    }
  };

  const reasonLine =
    ui.dialogReason === 'language'
      ? t('dictlocal.dlReasonLang')
      : ui.dialogReason === 'opt-in' || ui.dialogReason === 'settings'
        ? t('dictlocal.dlReasonOptIn')
        : t('dictlocal.dlReasonFallback');

  const pct = progress?.percent ?? 0;

  return (
    <Dialog
      open={ui.dialogOpen}
      onClose={handleClose}
      id="modalDictLocalDownload"
      labelledBy="dictLocalDlTitle"
      className="dictlocal-dialog"
    >
      <div className="dictlocal-head">
        <Icon name="Mic" />
        <h2 id="dictLocalDlTitle">{t('dictlocal.dlTitle')}</h2>
      </div>
      <p className="dictlocal-lead">{reasonLine}</p>
      <p className="dictlocal-note">{t('dictlocal.dlBody', { mb: String(sizeMb) })}</p>
      <p className="dictlocal-privacy">{t('dictlocal.privacy')}</p>

      {downloading ? (
        <div className="dictlocal-progress-wrap" aria-live="polite">
          <div className="dictlocal-progress-row">
            <span>{t('dictlocal.dlProgress', { pct: String(pct) })}</span>
            <span>{t('dictlocal.dlSize', { mb: String(sizeMb) })}</span>
          </div>
          <div
            className="dictlocal-progress-track"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={pct}
            aria-label={t('dictlocal.dlTitle')}
          >
            <div className="dictlocal-progress-fill" style={{ width: `${pct}%` }} />
          </div>
        </div>
      ) : null}

      {error ? (
        <p className="dictlocal-error" role="alert">
          {error}
        </p>
      ) : null}

      <div className="modal-actions">
        <button type="button" className="tb-btn" id="btnDictLocalCancel" onClick={handleClose}>
          {t('dictlocal.cancel')}
        </button>
        <button
          type="button"
          className="tb-btn primary"
          id="btnDictLocalConfirm"
          onClick={() => void handleStartDownload()}
          disabled={downloading}
        >
          <Icon name="Download" />
          <span>{error ? t('dictlocal.retry') : t('dictlocal.download', { mb: String(sizeMb) })}</span>
        </button>
      </div>
    </Dialog>
  );
}
