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
 *     `<SyncLine />`, a top-bar close/leave button, live `<AgoraSyncController />`,
 *     `<CircleDrawer />`, quiet join/leave presence banner, and blocking
 *     `<RemovalNoticeModal />`.
 *   - On a solo book: renders the quiet `"Start a circle…"` trigger and
 *     `<StartCircleDialog />`, saving the book to the shelf first (and refusing
 *     cleanly if the save fails).
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  PIC_MIN,
  PIC_REF,
  isPicRef,
  picSwapValue,
  sectionKeys,
  shaOfData,
} from '@book/editor/index.js';
import { useBook } from '../book/BookProvider';
import { cloudFacts } from '../closure/index';
import {
  cloudIfLoaded,
  deskSerialize,
  notifyShelfLinkChanged,
  onAuthChange,
  onShelfLinkChange,
} from '../cloud/cloud';
import { useLocale } from '../i18n/LocaleProvider';
import { activeEditor } from '../editor/active';
import { Icon } from '../shell/Icon';
import { AgoraBadge } from './AgoraBadge';
import { CircleDrawer } from './CircleDrawer';
import { FeedbackPanel, useBookFeedback } from './FeedbackPanel';
import { RemovalNoticeModal } from './RemovalNoticeModal';
import { StartCircleDialog } from './StartCircleDialog';
import { SyncLine } from './SyncLine';
import { AgoraApiError, getAgoraBook, getAgoraStatus, listAgoraBooks } from './api';
import type { SaveShelfResult } from './conversion';
import { diffPeerPresence, scrollEditorToCaretOffset } from './presence';
import {
  getAgoraActions,
  getAgoraState,
  registerAgoraActions,
  setActiveAgoraBook,
  setAgoraAuthRequired,
  setAgoraDrawerOpen,
  setAgoraFeedbackOpen,
  setAgoraFeedbackTab,
  setAgoraPresenceBanner,
  setAgoraStartDialogOpen,
  setAgoraStatus,
  setBlockingRemoval,
  setFollowingPeerId,
  stopFollowingPeer,
  useAgoraState,
} from './state';
import { AgoraSyncController, readPersistedUnsyncedCount } from './transport';
import { peerColorIndex, type AgoraPeerPresence } from './types';
import { AgoraWordmark } from './wordmark';

let activeController: AgoraSyncController | null = null;

export function getActiveAgoraController(): AgoraSyncController | null {
  return activeController;
}

function currentLinkedManuscriptId(): string | null {
  return typeof cloudFacts.linkedId === 'string' && cloudFacts.linkedId
    ? cloudFacts.linkedId
    : null;
}

/**
 * Unmistakable Olive & Cream top indicator strip rendered above Studio's top bar
 * ONLY while the active tab is in Agora mode. Zero footprint in solo Beuk.
 */
export function AgoraModeStrip() {
  const { t } = useLocale();
  const ag = useAgoraState();
  const bk = useBook();
  const allFeedback = useBookFeedback(bk.spine, t('misc.untitledBook'));
  if (!ag.activeBook) return null;

  const memberCount = Math.max(ag.activeBook.members.length, ag.peers.length + 1);
  const title = ag.activeBook.title || bk.title || t('misc.untitledBook');
  const isOwner = ag.activeBook.role === 'owner';
  const openComments = allFeedback.filter((e) => !e.comment.resolved).length;
  const followedPeer = ag.followingPeerId
    ? ag.peers.find((p) => p.userId === ag.followingPeerId) ?? null
    : null;

  return (
    <div className="agora-mode-strip" id="agoraModeStrip" role="region" aria-label={t('agora.modeIndicator')}>
      <div className="agora-mode-strip-left">
        <span className="agora-mode-pill">
          <span className="agora-badge-dot" aria-hidden="true" />
          <AgoraWordmark />
          <span>· {t('agora.modeIndicator')}</span>
        </span>
        <span className="agora-mode-title" title={title}>
          {title}
        </span>
        <span className="agora-mode-count">
          · {t('agora.badgeCount', { n: memberCount })}
        </span>
        {ag.peers.length > 0 && (
          <div className="agora-strip-peers" id="agoraStripPeers" aria-label={t('agora.circleDrawerTitle')}>
            {ag.peers.slice(0, 5).map((peer) => {
              const isFollowed = ag.followingPeerId === peer.userId;
              return (
                <button
                  key={peer.userId}
                  type="button"
                  className={'agora-strip-peer' + (isFollowed ? ' is-following' : '')}
                  data-agora-color={peerColorIndex(peer.userId)}
                  data-peer-id={peer.userId}
                  title={t('agora.jumpToWriter', { name: peer.name })}
                  onClick={() => getAgoraActions()?.jumpToPeer(peer)}
                >
                  <span className="agora-strip-peer-dot" aria-hidden="true" />
                  <span className="agora-strip-peer-name">{peer.name}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
      <div className="agora-mode-strip-right">
        {followedPeer && (
          <span className="agora-follow-bar" id="agoraFollowBar" role="status" aria-live="polite">
            <span>{t('agora.followingWriter', { name: followedPeer.name })}</span>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              className="agora-follow-stop"
              id="btnAgoraStopFollow"
              onClick={() => stopFollowingPeer()}
            >
              {t('agora.stopFollowing')}
            </button>
          </span>
        )}
        <SyncLine sync={ag.sync} />
        <button
          type="button"
          className={'agora-strip-btn' + (ag.feedbackOpen ? ' is-active' : '')}
          id="btnAgoraFeedback"
          aria-pressed={ag.feedbackOpen}
          onClick={() => setAgoraFeedbackOpen(!ag.feedbackOpen)}
        >
          <Icon name="MessagesSquare" />
          <span>
            {t('agora.feedbackTitle')}
            {openComments > 0 ? ` · ${openComments}` : ''}
          </span>
        </button>
        <button
          type="button"
          className="agora-strip-btn"
          id="btnAgoraStripDrawer"
          onClick={() => getAgoraActions()?.openDrawer(null)}
        >
          <Icon name="Users" />
          <span>{t('agora.exportManageCircle')}</span>
        </button>
        <button
          type="button"
          className="agora-strip-btn agora-strip-btn-close"
          id="btnAgoraStripClose"
          title={isOwner ? t('agora.closeCircleTitle') : t('agora.leaveCircle')}
          onClick={() => getAgoraActions()?.openDrawer(isOwner ? 'close' : 'leave')}
        >
          <Icon name="X" />
          <span>{isOwner ? t('agora.closeCircleTitle') : t('agora.leaveCircle')}</span>
        </button>
      </div>
    </div>
  );
}

export function AgoraHost() {
  const { t } = useLocale();
  const bk = useBook();
  const ag = useAgoraState();
  const prevPeersRef = useRef<AgoraPeerPresence[]>([]);
  const bannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [linkedManuscriptId, setLinkedManuscriptId] = useState<string | null>(
    currentLinkedManuscriptId,
  );
  const [drawerInitialPrompt, setDrawerInitialPrompt] = useState<'close' | 'leave' | null>(null);
  const savedTitleRef = useRef<string | null>(null);
  const programmaticScrollUntilRef = useRef(0);
  const lastFollowTargetRef = useRef<{
    userId: string;
    chapterKey: string | null;
    caretOffset: number | null;
  } | null>(null);

  const syncLinkedId = useCallback(() => {
    setLinkedManuscriptId(currentLinkedManuscriptId());
  }, []);

  const openDrawer = useCallback((initialPrompt: 'close' | 'leave' | null = null) => {
    setDrawerInitialPrompt(initialPrompt);
    setAgoraDrawerOpen(true);
  }, []);

  const openFeedback = useCallback((tab?: 'chapter' | 'book') => {
    if (tab) setAgoraFeedbackTab(tab);
    setAgoraFeedbackOpen(true);
  }, []);

  const jumpToPeer = useCallback(
    (peer: AgoraPeerPresence) => {
      if (!bk.spine) return;
      programmaticScrollUntilRef.current = Date.now() + 500;
      const keys = sectionKeys(bk.spine);
      const targetIdx = peer.chapterKey ? keys.indexOf(peer.chapterKey) : -1;
      const switched = targetIdx >= 0 && targetIdx !== bk.active;
      if (switched) {
        bk.select(targetIdx);
      }
      const doScroll = () => {
        scrollEditorToCaretOffset(activeEditor()?.editor ?? null, peer.caretOffset);
      };
      if (!switched) {
        doScroll();
      } else {
        requestAnimationFrame(() => {
          setTimeout(doScroll, 100);
        });
      }
    },
    [bk],
  );

  const toggleFollowPeer = useCallback(
    (peer: AgoraPeerPresence) => {
      if (getAgoraState().followingPeerId === peer.userId) {
        stopFollowingPeer();
        lastFollowTargetRef.current = null;
        return;
      }
      setFollowingPeerId(peer.userId);
      lastFollowTargetRef.current = {
        userId: peer.userId,
        chapterKey: peer.chapterKey,
        caretOffset: peer.caretOffset,
      };
      jumpToPeer(peer);
    },
    [jumpToPeer],
  );

  const refreshStatus = useCallback(async () => {
    syncLinkedId();
    try {
      const status = await getAgoraStatus();
      if (!status.enabled || !status.allowed) {
        setAgoraStatus(status, [], Boolean(status.enabled));
        setActiveAgoraBook(null);
        return;
      }
      const { books } = await listAgoraBooks();
      setAgoraStatus(status, books, true);

      if (status.removalNotices && status.removalNotices.length > 0) {
        const first = status.removalNotices[0]!;
        const unsynced = Math.max(
          getAgoraState().sync.unsyncedCount,
          readPersistedUnsyncedCount(first.agoraBookId),
        );
        setBlockingRemoval(first, unsynced);
      }
    } catch (err) {
      if (err instanceof AgoraApiError && err.status === 401) {
        // Server has Agora enabled, but visitor is signed out: show sign-in prompt in Export -> Archiving & Sharing.
        setAgoraAuthRequired();
        setActiveAgoraBook(null);
        return;
      }
      // 404 when AGORA_ENABLED is off: stay completely invisible.
      setAgoraStatus(null, [], false);
      setActiveAgoraBook(null);
    }
  }, [syncLinkedId]);

  useEffect(() => {
    void refreshStatus();
    const offAuth = onAuthChange(() => {
      void refreshStatus();
    });
    const offLink = onShelfLinkChange(() => {
      syncLinkedId();
    });
    return () => {
      offAuth();
      offLink();
    };
  }, [refreshStatus, syncLinkedId]);

  const openBookId = bk.book?.id ?? null;

  // Keep linkedManuscriptId fresh whenever the open desk book changes.
  useEffect(() => {
    syncLinkedId();
  }, [openBookId, bk.phase, syncLinkedId]);

  // Prefix the browser tab title while in Agora mode so the separate tab is unmistakable.
  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (ag.activeBook) {
      if (savedTitleRef.current === null) savedTitleRef.current = document.title;
      const title = ag.activeBook.title || bk.title || t('misc.untitledBook');
      document.title = `Agora · ${title}`;
    } else if (savedTitleRef.current !== null) {
      document.title = savedTitleRef.current;
      savedTitleRef.current = null;
    }
  }, [ag.activeBook, bk.title, t]);

  // Detect whether the currently open desk book is an Agora book.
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
          const unsynced = Math.max(
            getAgoraState().sync.unsyncedCount,
            readPersistedUnsyncedCount(err.removal.agoraBookId),
          );
          setBlockingRemoval(err.removal, unsynced);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    ag.status?.enabled,
    ag.status?.allowed,
    ag.books,
    bk.phase,
    bk.book,
    openBookId,
    linkedManuscriptId,
  ]);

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

  const saveShelfFirstRef = useRef<() => Promise<SaveShelfResult>>(async () => ({
    ok: false,
    error: t('agora.startSaveFirst'),
  }));

  useEffect(() => {
    registerAgoraActions({
      saveShelfFirst: () => saveShelfFirstRef.current(),
      refreshStatus,
      openDrawer,
      openFeedback,
      jumpToPeer,
      toggleFollowPeer,
    });
    return () => {
      registerAgoraActions(null);
    };
  }, [refreshStatus, openDrawer, openFeedback, jumpToPeer, toggleFollowPeer]);

  // Follow mode: gently track followed peer's chapter + caret without broadcasting or locking.
  useEffect(() => {
    if (!ag.followingPeerId) {
      lastFollowTargetRef.current = null;
      return;
    }
    const followed = ag.peers.find((p) => p.userId === ag.followingPeerId);
    if (!followed) {
      stopFollowingPeer();
      lastFollowTargetRef.current = null;
      return;
    }
    const prev = lastFollowTargetRef.current;
    if (
      !prev ||
      prev.userId !== followed.userId ||
      prev.chapterKey !== followed.chapterKey ||
      prev.caretOffset !== followed.caretOffset
    ) {
      lastFollowTargetRef.current = {
        userId: followed.userId,
        chapterKey: followed.chapterKey,
        caretOffset: followed.caretOffset,
      };
      jumpToPeer(followed);
    }
  }, [ag.followingPeerId, ag.peers, jumpToPeer]);

  // Follow mode auto-cancels immediately if the local user scrolls or begins typing/clicking in the manuscript.
  useEffect(() => {
    if (!ag.followingPeerId) return;
    const cancelIfManual = () => {
      if (Date.now() <= programmaticScrollUntilRef.current) return;
      stopFollowingPeer();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Shift' || e.key === 'Control' || e.key === 'Alt' || e.key === 'Meta') return;
      cancelIfManual();
    };
    const onPointerDown = (e: Event) => {
      const target = e.target as HTMLElement | null;
      if (target && target.closest('#agoraModeStrip, #modalAgoraCircle, #agoraFeedbackPanel')) return;
      cancelIfManual();
    };
    window.addEventListener('wheel', cancelIfManual, { passive: true });
    window.addEventListener('touchmove', cancelIfManual, { passive: true });
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      window.removeEventListener('wheel', cancelIfManual);
      window.removeEventListener('touchmove', cancelIfManual);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [ag.followingPeerId]);

  const currentUserId =
    cloudFacts.user && typeof (cloudFacts.user as { id?: unknown }).id === 'string'
      ? (cloudFacts.user as { id: string }).id
      : null;

  const knownKeys = bk.spine ? sectionKeys(bk.spine) : [];

  /** Upload any inline pictures to the shelf store and replace them with lightweight beuk-pic:<sha256> refs. */
  const prepareShelfDoc = async (
    rawDoc: Record<string, unknown>,
  ): Promise<Record<string, unknown>> => {
    const blobs = new Map<string, { mediaType: string; data: string }>();
    const swapped = picSwapValue(rawDoc, (data, owner) => {
      if (data.length < PIC_MIN || isPicRef(data)) return null;
      const mediaType = typeof owner.mediaType === 'string' ? owner.mediaType : '';
      if (!mediaType) return null;
      const sha = shaOfData(data);
      if (!sha) return null;
      if (!blobs.has(sha)) blobs.set(sha, { mediaType, data });
      return PIC_REF + sha;
    }) as Record<string, unknown>;

    if (blobs.size > 0) {
      const hashes = Array.from(blobs.keys());
      const missRes = await fetch('/api/pictures/missing', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hashes }),
      });
      if (!missRes.ok) return rawDoc;
      const missData = (await missRes.json().catch(() => ({}))) as { missing?: string[] };
      const missing = Array.isArray(missData.missing) ? missData.missing : [];
      for (const sha of missing) {
        const entry = blobs.get(sha);
        if (!entry) continue;
        const putRes = await fetch(`/api/pictures/${encodeURIComponent(sha)}`, {
          method: 'PUT',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mediaType: entry.mediaType, data: entry.data }),
        });
        if (!putRes.ok) return rawDoc;
      }
    }
    return swapped;
  };

  /**
   * Forces the open book onto the shelf BEFORE starting a circle.
   * Any network error, HTTP failure, or missing revision refuses conversion
   * with a clear reason — never falling through with a stale revision.
   */
  const saveShelfFirst = async (): Promise<SaveShelfResult> => {
    const cm = cloudIfLoaded();
    let id = currentLinkedManuscriptId();
    let rev = typeof cloudFacts.baseRevision === 'number' ? cloudFacts.baseRevision : null;

    if (!id || rev === null) {
      try {
        const doc = await prepareShelfDoc(deskSerialize());
        const title = bk.title || (typeof doc.title === 'string' ? doc.title : '') || t('misc.untitledBook');
        const res = await fetch('/api/manuscripts', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' },
          body: JSON.stringify({ title, doc }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          manuscript?: { id?: string; revision?: number; updatedAt?: string };
          error?: string;
        };
        if (!res.ok || !data.manuscript?.id || typeof data.manuscript.revision !== 'number') {
          return { ok: false, error: data.error ?? t('agora.startSaveFirst') };
        }
        id = data.manuscript.id;
        rev = data.manuscript.revision;
        cloudFacts.linkedId = id;
        cloudFacts.linkState = 'linked';
        cloudFacts.baseRevision = rev;
        cloudFacts.baseUpdatedAt = data.manuscript.updatedAt ?? new Date().toISOString();
        cloudFacts.shelfUpdatedAt = cloudFacts.baseUpdatedAt;
        if (cm) {
          cm.vars.cloudDirty = false;
          cm.api.renderSyncLine?.();
          cm.api.cloudLoadShelf?.();
        }
        notifyShelfLinkChanged();
        syncLinkedId();
      } catch (err) {
        const detail = err instanceof Error && err.message ? err.message : t('agora.startSaveFirst');
        return { ok: false, error: detail };
      }
    } else if (cm && cm.vars.cloudDirty) {
      try {
        const doc = await prepareShelfDoc(deskSerialize());
        const title = bk.title || (typeof doc.title === 'string' ? doc.title : '') || t('misc.untitledBook');
        const res = await fetch(`/api/manuscripts/${encodeURIComponent(id)}`, {
          method: 'PUT',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'If-Match': `"${rev}"`,
            Prefer: 'return=minimal',
          },
          body: JSON.stringify({ title, doc }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          manuscript?: { revision?: number; updatedAt?: string };
          error?: string;
        };
        if (!res.ok || typeof data.manuscript?.revision !== 'number') {
          return { ok: false, error: data.error ?? t('agora.startSaveFirst') };
        }
        rev = data.manuscript.revision;
        cloudFacts.baseRevision = rev;
        if (data.manuscript.updatedAt) {
          cloudFacts.baseUpdatedAt = data.manuscript.updatedAt;
          cloudFacts.shelfUpdatedAt = data.manuscript.updatedAt;
        }
        cm.vars.cloudDirty = false;
        cm.api.renderSyncLine?.();
      } catch (err) {
        const detail = err instanceof Error && err.message ? err.message : t('agora.startSaveFirst');
        return { ok: false, error: detail };
      }
    }

    return { ok: true, manuscriptId: id, revision: rev };
  };

  saveShelfFirstRef.current = saveShelfFirst;

  // Invisible when Agora is off or account is not allowed.
  if (!ag.status?.enabled || !ag.status?.allowed) {
    return null;
  }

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
            onClick={() => openDrawer(null)}
          />
          <SyncLine sync={ag.sync} />
          <button
            type="button"
            className="tb-btn agora-top-close"
            id="btnAgoraTopClose"
            title={
              ag.activeBook.role === 'owner'
                ? t('agora.closeCircleTitle')
                : t('agora.leaveCircle')
            }
            onClick={() => openDrawer(ag.activeBook?.role === 'owner' ? 'close' : 'leave')}
          >
            <Icon name="X" />
            <span className="tb-label">{t('agora.drawerClose')}</span>
          </button>
        </>
      ) : null}

      {ag.presenceBanner && (
        <div
          className="agora-presence-banner"
          role="status"
          aria-live="polite"
          id="agoraPresenceBanner"
        >
          <Icon name="Users" />
          <span>{ag.presenceBanner}</span>
        </div>
      )}

      <CircleDrawer
        open={ag.drawerOpen}
        onClose={() => {
          setDrawerInitialPrompt(null);
          setAgoraDrawerOpen(false);
        }}
        book={ag.activeBook}
        peers={ag.peers}
        currentUserId={currentUserId}
        chapterTitleByKey={chapterTitleByKey}
        knownSectionKeys={knownKeys}
        initialPrompt={drawerInitialPrompt}
        onLeftCircle={() => void refreshStatus()}
        onClosedCircle={() => void refreshStatus()}
      />

      <StartCircleDialog
        open={ag.startDialogOpen}
        onClose={() => setAgoraStartDialogOpen(false)}
        bookTitle={bk.title}
        paid={ag.status.paid}
        onSaveShelfFirst={saveShelfFirst}
        onStarted={() => void refreshStatus()}
      />

      <FeedbackPanel currentUserId={currentUserId} />

      <RemovalNoticeModal
        notice={ag.blockingRemoval?.notice ?? null}
        unsyncedCount={ag.blockingRemoval?.unsyncedCount ?? 0}
        knownSectionKeys={knownKeys}
        onRemoved={() => void refreshStatus()}
      />
    </>
  );
}
