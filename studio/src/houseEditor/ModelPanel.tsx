import { useEffect, useRef, useState } from 'react';
import { readBookWithEngine } from './engine';
import { anyCheckOn, effectiveChecksForSkills, resolveChecks } from './events';
import type { T } from './MarksPanels';
import { createWorkerSceneReader, type ManagedSceneReader } from './model/client';
import {
  activeModelManifest,
  clearOldModelRevisions,
  downloadHouseEditorModel,
  hasModelMarker,
  isHouseEditorModelCached,
  isManifestFilled,
  modelDownloadSizeMb,
  removeHouseEditorModel,
  type ModelDownloadProgress,
} from './model/manifest';
import type { Input, Report } from './rules';

/* Part 3.2–3.4 — On-device model download, progress, stop/resume, credit, and removal panel.
   CRITICAL: renders null when the active manifest is empty (the shipped default): no button, no worker,
   no network request, and no mention of a model anywhere in the interface. */

type Props = {
  t: T;
  bookId: string;
  input: Input;
  readOnly: boolean;
  onReport: (report: Report | null) => void;
};

type RunState = 'idle' | 'reading' | 'paused' | 'partial' | 'done' | 'error';

export function ModelPanel({ t, bookId, input, readOnly, onReport }: Props) {
  const manifest = activeModelManifest();
  const filled = isManifestFilled(manifest);

  const [cached, setCached] = useState<boolean>(() => (filled ? hasModelMarker(manifest) : false));
  const [downloading, setDownloading] = useState(false);
  const [dlProgress, setDlProgress] = useState<ModelDownloadProgress | null>(null);
  const [dlError, setDlError] = useState(false);

  const [runState, setRunState] = useState<RunState>('idle');
  const [progress, setProgress] = useState<{ done: number; total: number; failed: number }>({ done: 0, total: 0, failed: 0 });

  const dlAbortRef = useRef<AbortController | null>(null);
  const readAbortRef = useRef<AbortController | null>(null);
  const readerRef = useRef<ManagedSceneReader | null>(null);
  const mountedRef = useRef(true);
  // A reading belongs to the text it was started on: whatever raises this number makes what an older one still brings void
  const runRef = useRef(0);
  const onReportRef = useRef(onReport);
  onReportRef.current = onReport;
  const readFor = useRef({ bookId, input });

  useEffect(() => {
    mountedRef.current = true;
    if (!filled) return;
    void isHouseEditorModelCached(manifest).then((ok) => {
      if (mountedRef.current) setCached(ok);
    });
    void clearOldModelRevisions(manifest);
    return () => {
      mountedRef.current = false;
      dlAbortRef.current?.abort();
      dlAbortRef.current = null;
      readAbortRef.current?.abort();
      readAbortRef.current = null;
      readerRef.current?.dispose();
      readerRef.current = null;
    };
  }, [filled, manifest]);

  // The text changed: stop the reading of the old one, and take back what it said
  useEffect(() => {
    if (readFor.current.input === input && readFor.current.bookId === bookId) return;
    readFor.current = { bookId, input };
    if (!filled) return;
    runRef.current++;
    readAbortRef.current?.abort();
    readAbortRef.current = null;
    readerRef.current?.dispose();
    readerRef.current = null;
    setRunState('idle');
    setProgress({ done: 0, total: 0, failed: 0 });
    onReportRef.current(null);
  }, [filled, bookId, input]);

  // Empty manifest -> render nothing, spawn nothing, request nothing, mention nothing
  if (!filled) return null;

  const sizeMb = modelDownloadSizeMb(manifest);
  const hasEnabledChecks = anyCheckOn(effectiveChecksForSkills(resolveChecks(manifest.checks), manifest.skills));

  const startDownload = async () => {
    if (downloading || readOnly) return;
    setDlError(false);
    setDownloading(true);
    setDlProgress({ loadedBytes: 0, totalBytes: sizeMb * 1_048_576, percent: 0, currentFile: '' });
    const ac = new AbortController();
    dlAbortRef.current = ac;
    try {
      await downloadHouseEditorModel({
        manifest,
        signal: ac.signal,
        onProgress: (p) => {
          if (mountedRef.current) setDlProgress(p);
        },
      });
      if (mountedRef.current) {
        setCached(true);
        setDownloading(false);
        setDlProgress(null);
      }
    } catch (err) {
      if (!mountedRef.current) return;
      setDownloading(false);
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        setDlError(true);
      }
    } finally {
      if (dlAbortRef.current === ac) dlAbortRef.current = null;
    }
  };

  const cancelDownload = () => {
    dlAbortRef.current?.abort();
    dlAbortRef.current = null;
    setDownloading(false);
  };

  const startReading = async () => {
    if (runState === 'reading' || !cached) return;
    const reader = createWorkerSceneReader(manifest);
    if (!reader) return;

    readerRef.current?.dispose();
    readerRef.current = reader;
    const ac = new AbortController();
    readAbortRef.current = ac;
    const run = ++runRef.current;
    const current = () => mountedRef.current && runRef.current === run;

    setRunState('reading');
    try {
      const res = await readBookWithEngine({
        bookId,
        input,
        reader,
        checks: manifest.checks,
        signal: ac.signal,
        onProgress: (done, total) => {
          if (current()) setProgress({ done, total, failed: 0 });
        },
      });
      if (!current()) return;
      onReport(res.report);
      const readCount = Math.max(0, res.stats.scenes - res.stats.failed);
      if (res.stats.startupError || (res.stats.scenes > 0 && res.stats.failed >= res.stats.scenes)) {
        setProgress({ done: readCount, total: res.stats.scenes, failed: res.stats.failed });
        setRunState('error');
      } else if (res.stats.aborted) {
        setProgress({ done: res.stats.cacheHits + res.stats.cacheMisses, total: res.stats.scenes, failed: res.stats.failed });
        setRunState('paused');
      } else if (res.stats.failed > 0) {
        setProgress({ done: readCount, total: res.stats.scenes, failed: res.stats.failed });
        setRunState('partial');
      } else {
        setProgress({ done: res.stats.scenes, total: res.stats.scenes, failed: 0 });
        setRunState('done');
      }
    } catch {
      if (!current()) return;
      if (ac.signal.aborted) setRunState('paused');
      else setRunState('error');
    } finally {
      if (readAbortRef.current === ac) readAbortRef.current = null;
      if (readerRef.current === reader) {
        reader.dispose();
        readerRef.current = null;
      }
    }
  };

  const stopReading = () => {
    readAbortRef.current?.abort();
    readerRef.current?.dispose();
    readerRef.current = null;
    setRunState('paused');
  };

  const handleRemove = async () => {
    if (readOnly) return;
    runRef.current++;
    readAbortRef.current?.abort();
    readerRef.current?.dispose();
    readerRef.current = null;
    await removeHouseEditorModel(manifest);
    if (!mountedRef.current) return;
    setCached(false);
    setRunState('idle');
    setProgress({ done: 0, total: 0, failed: 0 });
    onReport(null);
  };

  return (
    <details className="ared-part" id="houseModel" open>
      <summary>{t('ared.mHeading')}</summary>
      {manifest.credit && <p className="ared-sub">{manifest.credit}</p>}

      {!cached ? (
        <div className="ared-acts">
          {!readOnly && !downloading && (
            <button type="button" className="tb-btn" id="btnHouseModelDownload" onClick={() => void startDownload()}>
              {t('ared.mDownload', { mb: String(sizeMb) })}
            </button>
          )}
          {downloading && (
            <>
              <span role="status">{t('ared.mDownloading', { pct: String(dlProgress?.percent ?? 0) })}</span>
              <button type="button" className="linkish" onClick={cancelDownload}>{t('ared.mCancel')}</button>
            </>
          )}
          {dlError && <p className="ared-warn" role="alert">{t('ared.mDlError')}</p>}
        </div>
      ) : (
        <div className="ared-acts">
          {!hasEnabledChecks ? (
            <span className="ared-sub">{t('ared.mNoChecks')}</span>
          ) : runState === 'reading' ? (
            <>
              <span role="status">
                {t('ared.mProgress', { done: String(progress.done), total: String(progress.total) })}
              </span>
              <button type="button" className="tb-btn" id="btnHouseModelStop" onClick={stopReading}>
                {t('ared.mStop')}
              </button>
            </>
          ) : (
            <button type="button" className="tb-btn" id="btnHouseModelRead" onClick={() => void startReading()}>
              {runState === 'paused' ? t('ared.mResume') : runState === 'partial' ? t('ared.mRetryFailed') : t('ared.mRead')}
            </button>
          )}
          {runState === 'paused' && progress.total > 0 && (
            <span className="ared-sub" role="status">
              {t('ared.mPaused', { done: String(progress.done), total: String(progress.total) })}
            </span>
          )}
          {runState === 'partial' && progress.total > 0 && (
            <span className="ared-warn" role="status">
              {t('ared.mPartial', { read: String(progress.done), failed: String(progress.failed) })}
            </span>
          )}
          {runState === 'done' && progress.total > 0 && (
            <span className="ared-sub" role="status">
              {t('ared.mDone', { total: String(progress.total) })}
            </span>
          )}
          {runState === 'error' && <span className="ared-warn" role="alert">{t('ared.mReadError')}</span>}
          {!readOnly && runState !== 'reading' && (
            <button type="button" className="linkish" id="btnHouseModelRemove" onClick={() => void handleRemove()}>
              {t('ared.mRemove')}
            </button>
          )}
        </div>
      )}
    </details>
  );
}
