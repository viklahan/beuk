/**
 * Agora Part 1 — Export -> Archiving and Sharing section (mounted right before "Beta readers").
 *
 * Flow (same tab):
 * - Invisible when Agora is disabled on the server (AGORA_ENABLED=false) or account is not allowlisted.
 * - When Agora is enabled and visitor is signed out: explains Agora and offers a Sign-in trigger.
 * - When signed in & paid on a solo book: provides a direct "Save & start Agora" button that
 *   prompts the writer to confirm the current story will be shared, saves to the shelf first
 *   (refusing on save failure), creates the circle, and starts Agora mode directly in the
 *   current tab with the top Agora indicator bar.
 * - When the open book is already an Agora circle: shows active status and "Manage circle".
 */

import { useEffect, useState } from 'react';
import { useBook } from '../book/BookProvider';
import { cloudFacts } from '../closure/index';
import { cloudIfLoaded } from '../cloud/cloud';
import { useLocale } from '../i18n/LocaleProvider';
import { useConfirm } from '../shell/Dialog';
import { Icon } from '../shell/Icon';
import { startCircleForBook } from './conversion';
import {
  getAgoraActions,
  isAgoraExportVisible,
  useAgoraState,
} from './state';
import { AgoraWordmark } from './wordmark';

export interface AgoraExportSectionProps {
  onCloseExport: () => void;
}

export function AgoraExportSection({ onCloseExport }: AgoraExportSectionProps) {
  const { t } = useLocale();
  const bk = useBook();
  const confirm = useConfirm();
  const ag = useAgoraState();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Re-check status when opening Export while signed out in case auth just completed.
  useEffect(() => {
    if (ag.authRequired) {
      void getAgoraActions()?.refreshStatus();
    }
  }, [ag.authRequired]);

  if (!isAgoraExportVisible(ag)) return null;

  const linkedManuscriptId =
    typeof cloudFacts.linkedId === 'string' && cloudFacts.linkedId ? cloudFacts.linkedId : null;
  const matchingSummary = ag.activeBook
    ? {
        agoraBookId: ag.activeBook.agoraBookId,
        manuscriptId: ag.activeBook.manuscriptId,
        memberCount: Math.max(ag.activeBook.members.length, ag.peers.length + 1),
      }
    : linkedManuscriptId
      ? ag.books.find((b) => b.manuscriptId === linkedManuscriptId) ?? null
      : null;

  const handleSignIn = () => {
    onCloseExport();
    cloudIfLoaded()?.api.openAuth();
  };

  const handleEnableAndSave = async () => {
    if (busy) return;
    const actions = getAgoraActions();
    if (!actions) return;

    const bookTitle = bk.title || t('misc.untitledBook');
    const confirmed = await confirm({
      title: t('agora.exportConfirmTitle'),
      body: t('agora.exportConfirmBody', { book: bookTitle }),
      yes: t('agora.exportConfirmYes'),
      no: t('set.cancel'),
    });
    if (confirmed !== true) return;

    setError(null);
    setBusy(true);
    try {
      const result = await startCircleForBook(actions.saveShelfFirst);
      if (!result.ok || !result.details) {
        setError(result.error ?? t('agora.startSaveFirst'));
        return;
      }
      await actions.refreshStatus();
      onCloseExport();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="agora-export-sec">
      <h3 className="agora-export-heading">
        <Icon name="Users" />
        <AgoraWordmark />
        <span>{t('agora.exportHeading')}</span>
      </h3>

      {ag.authRequired ? (
        <>
          <p className="fmt-desc">{t('agora.exportSignInDesc')}</p>
          <div className="fmt-actions">
            <button
              type="button"
              className="tb-btn primary"
              id="btnAgoraExportSignIn"
              onClick={handleSignIn}
            >
              <Icon name="Users" />
              <span>{t('agora.exportSignInBtn')}</span>
            </button>
          </div>
        </>
      ) : matchingSummary ? (
        <>
          <p className="fmt-desc">
            {t('agora.exportActiveDesc', { n: Math.max(1, matchingSummary.memberCount) })}
          </p>
          <div className="fmt-actions">
            <button
              type="button"
              className="tb-btn primary"
              id="btnAgoraManageCircle"
              onClick={() => {
                onCloseExport();
                getAgoraActions()?.openDrawer(null);
              }}
            >
              <Icon name="Users" />
              <span>{t('agora.exportManageCircle')}</span>
            </button>
          </div>
        </>
      ) : ag.status && !ag.status.paid ? (
        <>
          <p className="fmt-desc">{t('agora.paidGate')}</p>
          <div className="fmt-actions">
            <a className="tb-btn primary" href="/account#plan" id="btnAgoraExportSubscribe">
              {t('agora.joinCircle')}
            </a>
          </div>
        </>
      ) : (
        <>
          <p className="fmt-desc">{t('agora.exportSoloDesc')}</p>
          {error && (
            <p className="agora-error" role="alert" id="agoraExportError">
              {error}
            </p>
          )}
          <div className="fmt-actions">
            <button
              type="button"
              className="tb-btn primary"
              id="btnAgoraEnableAndSave"
              disabled={busy}
              onClick={() => void handleEnableAndSave()}
            >
              <Icon name={busy ? 'Loader2' : 'Users'} />
              <span>{t('agora.exportSaveAndOpen')}</span>
            </button>
          </div>
        </>
      )}
    </div>
  );
}
