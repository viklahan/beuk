import { useCallback, useEffect, useRef, useState } from 'react';
import type * as Y from 'yjs';
import { IndexeddbPersistence } from 'y-indexeddb';
import { BLOB_ORIGIN } from '@book/editor/index.js';
import { useBook } from '../book/BookProvider';
import { watchBook } from '../book/store';
import { useStats } from '../book/stats';
import { getAccountTour, onAccountTourChange, type AccountTourInfo } from '../cloud/cloud';
import { useLocale } from '../i18n/LocaleProvider';
import { sampleLoaded } from '../sample/sample';
import { useToast } from '../shell/Toasts';
import { TourOverlay } from './TourOverlay';
import {
  closeTourUi,
  getTourUi,
  openTourInvite,
  openTourPicker,
  persistTourOutcome,
  setTourStep,
  shouldOfferImportTour,
  shouldOfferLoginTour,
  startTourSpotlight,
  useTourUi,
  type ImportedBookContext,
} from './state';
import { stopsForTrack, type TourCenterTab, type TourTrackId } from './tracks';
import { isActiveAgoraDeskBook } from '../agora/state';
import { bringWaiting } from '../import/bring';

export const TOUR_DESK_FLAG = '1';

type Props = {
  center?: TourCenterTab;
  setCenter?: (tab: TourCenterTab) => void;
  onWrite: () => void;
};

function isStudioBlocked(restoring: boolean): boolean {
  if (typeof document === 'undefined') return true;
  if (restoring) return true;
  if (bringWaiting() !== null) return true; // a book from /old-fonts is offered first
  if (document.documentElement.hasAttribute('data-local-restore')) return true;
  const b = document.body;
  if (b.classList.contains('zen') || b.classList.contains('zen-fading') || b.classList.contains('zen-returning')) {
    return true;
  }
  if (document.querySelector('.modal-back.open')) return true;
  return false;
}

export function TourHost({ center = 'content', setCenter, onWrite }: Props) {
  const { t } = useLocale();
  const bk = useBook();
  const stats = useStats();
  const toast = useToast();
  const ui = useTourUi();

  const [accountInfo, setAccountInfo] = useState<AccountTourInfo | null>(() => getAccountTour());
  const [blocked, setBlocked] = useState<boolean>(() => isStudioBlocked(bk.phase === 'starting'));

  const editsRef = useRef(0);
  const spotlightEdits0Ref = useRef(0);
  const offeredLoginThisSession = useRef(false);
  const queuedImportRef = useRef<ImportedBookContext | null>(null);
  const pendingSampleTourRef = useRef(false);

  const live = useRef({ bk, stats, t, toast, center, setCenter, onWrite, accountInfo });
  live.current = { bk, stats, t, toast, center, setCenter, onWrite, accountInfo };

  const ydoc = bk.book?.ydoc ?? null;
  const known = bk.phase === 'empty' || (bk.phase === 'open' && stats !== null);

  // Subscribe to account auth / verified-login tour info
  useEffect(() => {
    setAccountInfo(getAccountTour());
    return onAccountTourChange((next) => setAccountInfo(next));
  }, []);

  // Poll/observe quiet-moment blockers (open dialogs, Zen mode, book restoration)
  useEffect(() => {
    const syncBlocked = () => setBlocked(isStudioBlocked(live.current.bk.phase === 'starting'));
    syncBlocked();
    const id = window.setInterval(syncBlocked, 300);
    return () => window.clearInterval(id);
  }, [bk.phase]);

  // Track genuine writer edits on the active book (sets legacy beuk.desk flag + respects live typing during non-replay tour)
  useEffect(() => {
    if (!ydoc) return;
    const on = (tr: Y.Transaction) => {
      if (!tr.local || tr.changed.size === 0 || tr.origin instanceof IndexeddbPersistence || tr.origin === BLOB_ORIGIN) {
        return;
      }
      editsRef.current += 1;
      if (editsRef.current === 1) {
        try {
          localStorage.setItem('beuk.desk', TOUR_DESK_FLAG);
        } catch {
          /* no storage */
        }
      }
      const cur = getTourUi();
      if (cur.phase === 'spotlight' && !cur.replay && editsRef.current > spotlightEdits0Ref.current) {
        persistTourOutcome(cur.track, 'done');
        closeTourUi();
      }
    };
    return watchBook(ydoc, (_k, tr) => on(tr));
  }, [ydoc]);

  // Trigger 1: First-time verified user login -> offer Login Welcome Invite at a quiet moment
  useEffect(() => {
    if (!known || blocked || ui.phase !== 'idle') return;
    if (offeredLoginThisSession.current) return;
    if (!shouldOfferLoginTour(accountInfo)) return;

    const timer = window.setTimeout(() => {
      if (offeredLoginThisSession.current) return;
      if (getTourUi().phase !== 'idle') return;
      if (isStudioBlocked(live.current.bk.phase === 'starting')) return;
      if (!shouldOfferLoginTour(live.current.accountInfo)) return;
      offeredLoginThisSession.current = true;
      openTourInvite('login');
    }, 450);

    return () => window.clearTimeout(timer);
  }, [known, blocked, ui.phase, accountInfo]);

  // Trigger 2: First manuscript import -> listen for beuk:first-import and offer Post-Import Invite once unblocked
  useEffect(() => {
    const onImport = (e: Event) => {
      const detail = (e as CustomEvent<ImportedBookContext | undefined>).detail;
      const ctx: ImportedBookContext = {
        title: typeof detail?.title === 'string' ? detail.title : '',
        chapters: typeof detail?.chapters === 'number' && detail.chapters > 0 ? detail.chapters : 1,
      };
      if (!shouldOfferImportTour(live.current.accountInfo)) return;
      if (getTourUi().phase !== 'idle') {
        queuedImportRef.current = ctx;
        return;
      }
      if (isStudioBlocked(live.current.bk.phase === 'starting')) {
        queuedImportRef.current = ctx;
        return;
      }
      openTourInvite('import', ctx);
    };
    window.addEventListener('beuk:first-import', onImport);
    return () => window.removeEventListener('beuk:first-import', onImport);
  }, []);

  // Flush queued post-import invite as soon as modals close and studio is idle
  useEffect(() => {
    if (blocked || ui.phase !== 'idle' || !queuedImportRef.current) return;
    if (!shouldOfferImportTour(accountInfo)) {
      queuedImportRef.current = null;
      return;
    }
    const ctx = queuedImportRef.current;
    queuedImportRef.current = null;
    const timer = window.setTimeout(() => {
      if (getTourUi().phase === 'idle' && !isStudioBlocked(live.current.bk.phase === 'starting')) {
        openTourInvite('import', ctx);
      }
    }, 280);
    return () => window.clearTimeout(timer);
  }, [blocked, ui.phase, accountInfo]);

  // If user chose "Load sample book & tour", launch Login spotlight right after sample opens
  useEffect(() => {
    if (!pendingSampleTourRef.current || bk.phase !== 'open' || !ydoc) return;
    if (!sampleLoaded(ydoc)) return;
    pendingSampleTourRef.current = false;
    spotlightEdits0Ref.current = editsRef.current;
    startTourSpotlight({ track: 'login', replay: false, returnTab: live.current.center, step: 0 });
  }, [bk.phase, ydoc]);

  // Manual replay via sidebar button (#btnTourAgain) and /studio/#tour URL hash
  useEffect(() => {
    const onClick = (e: Event) => {
      const btn = e.target instanceof Element ? e.target.closest('#btnTourAgain') : null;
      if (!btn) return;
      e.preventDefault();
      openTourPicker();
    };
    document.addEventListener('click', onClick);

    let hashTimer: number | null = null;
    const hash = (location.hash || '').toLowerCase();
    if (hash === '#tour' || hash === '#tour=login' || hash === '#tour=import') {
      try {
        history.replaceState(null, '', location.pathname + location.search);
      } catch {
        /* history locked */
      }
      hashTimer = window.setTimeout(() => {
        if (hash === '#tour=import') {
          spotlightEdits0Ref.current = editsRef.current;
          startTourSpotlight({ track: 'import', replay: true, returnTab: live.current.center, step: 0 });
        } else if (hash === '#tour=login') {
          spotlightEdits0Ref.current = editsRef.current;
          startTourSpotlight({ track: 'login', replay: true, returnTab: live.current.center, step: 0 });
        } else {
          openTourPicker();
        }
      }, 320);
    }

    return () => {
      document.removeEventListener('click', onClick);
      if (hashTimer !== null) window.clearTimeout(hashTimer);
    };
  }, []);

  const restoreTab = useCallback((override?: TourCenterTab) => {
    const target = override ?? getTourUi().returnTab;
    if (target && live.current.setCenter) {
      live.current.setCenter(target);
    }
  }, []);

  const handleStartSpotlight = useCallback((track: TourTrackId, replay = false) => {
    spotlightEdits0Ref.current = editsRef.current;
    startTourSpotlight({
      track,
      replay,
      returnTab: live.current.center,
      step: 0,
    });
  }, []);

  const handleLoadSampleAndTour = useCallback(() => {
    const curY = live.current.bk.book?.ydoc ?? null;
    // Agora: a circle's book is never replaced by the sample; the tour goes on over the circle's own book
    if ((curY && sampleLoaded(curY)) || isActiveAgoraDeskBook()) {
      handleStartSpotlight('login', false);
      return;
    }
    pendingSampleTourRef.current = true;
    closeTourUi();
    document.getElementById('btnSampleStory')?.click();
    // Safety fallback if sample button is unavailable
    window.setTimeout(() => {
      if (pendingSampleTourRef.current) {
        pendingSampleTourRef.current = false;
        handleStartSpotlight('login', false);
      }
    }, 1800);
  }, [handleStartSpotlight]);

  const handleSkip = useCallback(() => {
    const cur = getTourUi();
    if (!cur.replay) {
      persistTourOutcome(cur.track, 'skipped');
    }
    restoreTab();
    closeTourUi();
    if (!cur.replay) {
      live.current.toast(live.current.t('next.tour.skippedToast'), 'Map');
    }
  }, [restoreTab]);

  const handleFinish = useCallback(
    (action?: 'import' | 'sample' | 'write') => {
      const cur = getTourUi();
      if (!cur.replay) {
        persistTourOutcome(cur.track, 'done');
      }
      restoreTab(action === 'write' ? 'content' : undefined);
      closeTourUi();
      if (action === 'import') {
        document.getElementById('btnImport')?.click();
      } else if (action === 'sample') {
        const curY = live.current.bk.book?.ydoc ?? null;
        if (!curY || !sampleLoaded(curY)) document.getElementById('btnSampleStory')?.click();
      } else if (action === 'write') {
        live.current.onWrite();
      } else if (!cur.replay) {
        live.current.toast(live.current.t('next.tour.doneToast'), 'Check');
      }
    },
    [restoreTab],
  );

  const handleEnsureTab = useCallback((tab: TourCenterTab) => {
    if (live.current.setCenter && live.current.center !== tab) {
      live.current.setCenter(tab);
    }
  }, []);

  // Expose window.beukTour seam for diagnostics, tests, and compatibility
  useEffect(() => {
    const w = window as unknown as { beukTour?: unknown };
    w.beukTour = {
      start: (opts?: { track?: TourTrackId; replay?: boolean }) =>
        handleStartSpotlight(opts?.track ?? 'login', opts?.replay ?? true),
      openInvite: (track: TourTrackId = 'login', imported?: ImportedBookContext) =>
        openTourInvite(track, imported ?? null),
      openPicker: () => openTourPicker(),
      go: (i: number) => setTourStep(i),
      end: (reason: 'done' | 'skipped' = 'skipped') => (reason === 'done' ? handleFinish() : handleSkip()),
      shouldOfferLogin: () => shouldOfferLoginTour(live.current.accountInfo),
      shouldOfferImport: () => shouldOfferImportTour(live.current.accountInfo),
      steps: (track: TourTrackId = 'login') => stopsForTrack(track),
      get state() {
        return getTourUi();
      },
    };
    return () => {
      delete w.beukTour;
    };
  }, [handleStartSpotlight, handleFinish, handleSkip]);

  const isEmptyDesk = bk.phase !== 'open' || (stats ? stats.emptyDesk : false);
  const isSample = sampleLoaded(ydoc);
  const importBtn = typeof document !== 'undefined' ? document.getElementById('btnImport') : null;
  const importReady = !!importBtn && importBtn.getAttribute('aria-disabled') !== 'true';
  const canWrite = typeof document !== 'undefined' && !!document.querySelector('#manuscript.ms-editing');

  return (
    <TourOverlay
      phase={ui.phase}
      track={ui.track}
      step={ui.step}
      replay={ui.replay}
      imported={ui.imported}
      blocked={blocked}
      emptyDesk={isEmptyDesk}
      sampleLoaded={isSample}
      importReady={importReady}
      canWrite={canWrite}
      onStartSpotlight={handleStartSpotlight}
      onLoadSampleAndTour={handleLoadSampleAndTour}
      onStep={setTourStep}
      onSkip={handleSkip}
      onFinish={handleFinish}
      onClosePicker={closeTourUi}
      onEnsureTab={handleEnsureTab}
    />
  );
}
