/**
 * Agora Part 1 — Top-level Studio 2.0 host component.
 *
 * Mount rule:
 * - Queries `GET /api/agora/status` once on mount and whenever auth changes.
 * - When Agora is OFF (`enabled: false`), returns 404, or the account is not
 *   in the allowlist (`allowed: false`), renders NOTHING AT ALL — solo Beuk
 *   remains completely untouched and visually identical.
 * - When Agora is enabled & allowed:
 *   - On an Agora book: renders the Olive & Cream `<AgoraBadge />`, honest
 *     `<SyncLine />`, live `<AgoraSyncController />`, `<CircleDrawer />`,
 *     quiet join/leave presence banner, and blocking `<RemovalNoticeModal />`.
 *   - On a solo shelf book: renders the quiet `"Start a circle…"` trigger
 *     and `<StartCircleDialog />`.
 */

import { useCallback, useEffect, useRef } from 'react';
import { sectionKeys } from '@book/editor/index.js';
import { useBook } from '../book/BookProvider';
import { cloudFacts } from '../closure/index';
import { onAuthChange } from '../cloud/cloud';
import { useLocale } from '../i18n/LocaleProvider';
import { Icon } from '../shell/Icon';
import { AgoraBadge } from './AgoraBadge';
import { CircleDrawer } from './CircleDrawer';
import { RemovalNoticeModal } from './RemovalNoticeModal';
import { StartCircleDialog } from './StartCircleDialog';
import { SyncLine } from './SyncLine';
import { AgoraApiError, getAgoraBook, getAgoraStatus, listAgoraBooks } from './api';
import type { SaveShelfResult } from './conversion';
import { diffPeerPresence } from './presence';
import {
  getAgoraState,
  setActiveAgoraBook,
  setAgoraDrawerOpen,
  setAgoraPresenceBanner,
  setAgoraStartDialogOpen,
  setAgoraStatus,
  setBlockingRemoval,
  useAgoraState,
} from './state';
import { AgoraSyncController } from './transport';
import type { AgoraPeerPresence } from './types';

let activeController: AgoraSyncController | null = null;

export function getActiveAgoraController(): AgoraSyncController | null {
  return activeController;
}

export function AgoraHost() {
  const { t } = useLocale();
  const bk = useBook();
  const ag = useAgoraState();
  const prevPeersRef = useRef<AgoraPeerPresence[]>([]);
  const bannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const refreshStatus = useCallback(async () => {
    try {
      const status = await getAgoraStatus();
      if (!status.enabled || !status.allowed) {
        setAgoraStatus(status, []);
        setActiveAgoraBook(null);
        return;
      }
      const { books } = await listAgoraBooks();
      setAgoraStatus(status, books);

      if (status.removalNotices && status.removalNotices.length > 0) {
        const first = status.removalNotices[0]!;
        setBlockingRemoval(first, getAgoraState().sync.unsyncedCount);
      }
    } catch {
      // 404 when AGORA_ENABLED is off, or unauthenticated: stay completely invisible.
      setAgoraStatus(null, []);
      setActiveAgoraBook(null);
    }
  }, []);

  useEffect(() => {
    void refreshStatus();
    return onAuthChange(() => {
      void refreshStatus();
    });
  }, [refreshStatus]);

  // Detect whether the currently open desk book is an Agora book.
  const linkedManuscriptId =
    typeof cloudFacts.linkedId === 'string' && cloudFacts.linkedId ? cloudFacts.linkedId : null;
  const openBookId = bk.book?.id ?? null;

  useEffect(() => {
    if (!ag.status?.enabled || !ag.status?.allowed || bk.phase !== 'open' || !bk.book) {
      setActiveAgoraBook(null);
      return;
    }

    const match = ag.books.find(
      (b) =>
        b.agoraBookId === openBookId ||
        `agora:${b.agoraBookId}` === openBookId ||
        (linkedManuscriptId !== null && b.manuscriptId === linkedManuscriptId),
    );
    if (!match) {
      setActiveAgoraBook(null);
      return;
    }

    let cancelled = false;
    void getAgoraBook(match.agoraBookId)
      .then((details) => {
        if (!cancelled) setActiveAgoraBook(details);
      })
      .catch((err) => {
        if (cancelled) return;
        if (err instanceof AgoraApiError && err.code === 'removed' && err.removal) {
          setBlockingRemoval(err.removal, getAgoraState().sync.unsyncedCount);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [ag.status?.enabled, ag.status?.allowed, ag.books, bk.phase, bk.book, openBookId, linkedManuscriptId]);

  // Manage live multiplexed AgoraSyncController lifecycle for an active Agora book.
  useEffect(() => {
    const activeBook = ag.activeBook;
    const spine = bk.spine;
    if (!activeBook || !spine || ag.blockingRemoval) {
      if (activeController) {
        void activeController.destroy();
        activeController = null;
      }
      return;
    }

    const user = cloudFacts.user as { id?: string; name?: string; email?: string } | null;
    const selfUserId = user?.id ?? 'local-user';
    const selfName = user?.name || user?.email || 'Writer';

    const controller = new AgoraSyncController({
      agoraBookId: activeBook.agoraBookId,
      spine,
      selfUserId,
      selfName,
      selfRole: activeBook.role,
      readOnly: activeBook.readOnly,
      onPresenceChange: (nextPeers) => {
        const notices = diffPeerPresence(
          prevPeersRef.current,
          nextPeers,
          t as (k: string, p?: Record<string, unknown>) => string,
        );
        prevPeersRef.current = nextPeers;
        if (notices.length > 0) {
          setAgoraPresenceBanner(notices[0]!);
          if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
          bannerTimerRef.current = setTimeout(() => {
            setAgoraPresenceBanner(null);
          }, 4000);
        }
      },
      onReadOnlyChange: (readOnly, reason) => {
        const cur = getAgoraState().activeBook;
        if (cur && cur.agoraBookId === activeBook.agoraBookId) {
          setActiveAgoraBook({ ...cur, readOnly, readOnlyReason: reason });
        }
      },
    });

    activeController = controller;
    controller.start();

    return () => {
      if (bannerTimerRef.current) {
        clearTimeout(bannerTimerRef.current);
        bannerTimerRef.current = null;
      }
      if (activeController === controller) {
        activeController = null;
      }
      void controller.destroy();
    };
  }, [ag.activeBook?.agoraBookId, ag.activeBook?.readOnly, ag.blockingRemoval, bk.spine, t]);

  // Invisible when Agora is off or account is not allowed.
  if (!ag.status?.enabled || !ag.status?.allowed) {
    return null;
  }

  const currentUserId =
    cloudFacts.user && typeof (cloudFacts.user as { id?: unknown }).id === 'string'
      ? ((cloudFacts.user as { id: string }).id)
      : null;

  const knownKeys = bk.spine ? sectionKeys(bk.spine) : [];

  const saveShelfFirst = async (): Promise<SaveShelfResult> => {
    const id = typeof cloudFacts.linkedId === 'string' ? cloudFacts.linkedId : null;
    const rev = typeof cloudFacts.baseRevision === 'number' ? cloudFacts.baseRevision : null;
    if (!id || rev === null) {
      return { ok: false, error: t('agora.startSaveFirst') };
    }
    return { ok: true, manuscriptId: id, revision: rev };
  };

  const chapterTitleByKey = (secKey: string): string | null => {
    if (!bk.spine) return null;
    const keys = sectionKeys(bk.spine);
    const idx = keys.indexOf(secKey);
    if (idx < 0) return null;
    return bk.rows.find((r) => r.index === idx)?.name ?? null;
  };

  return (
    <>
      {ag.activeBook ? (
        <>
          <AgoraBadge
            inCircleCount={Math.max(ag.activeBook.members.length, ag.peers.length + 1)}
            onClick={() => setAgoraDrawerOpen(true)}
          />
          <SyncLine sync={ag.sync} />
        </>
      ) : bk.phase === 'open' && linkedManuscriptId ? (
        <button
          type="button"
          className="tb-btn agora-start-btn"
          id="btnAgoraStartCircle"
          onClick={() => setAgoraStartDialogOpen(true)}
        >
          <Icon name="Users" />
          <span className="tb-label">{t('agora.startCircle')}</span>
        </button>
      ) : null}

      {ag.presenceBanner && (
        <div className="agora-presence-banner" role="status" aria-live="polite" id="agoraPresenceBanner">
          <Icon name="Users" />
          <span>{ag.presenceBanner}</span>
        </div>
      )}

      <CircleDrawer
        open={ag.drawerOpen}
        onClose={() => setAgoraDrawerOpen(false)}
        book={ag.activeBook}
        peers={ag.peers}
        currentUserId={currentUserId}
        chapterTitleByKey={chapterTitleByKey}
        knownSectionKeys={knownKeys}
        onLeftCircle={() => void refreshStatus()}
      />

      <StartCircleDialog
        open={ag.startDialogOpen}
        onClose={() => setAgoraStartDialogOpen(false)}
        bookTitle={bk.title}
        paid={ag.status.paid}
        onSaveShelfFirst={saveShelfFirst}
        onStarted={() => void refreshStatus()}
      />

      <RemovalNoticeModal
        notice={ag.blockingRemoval?.notice ?? null}
        unsyncedCount={ag.blockingRemoval?.unsyncedCount ?? 0}
        knownSectionKeys={knownKeys}
        onRemoved={() => void refreshStatus()}
      />
    </>
  );
}
