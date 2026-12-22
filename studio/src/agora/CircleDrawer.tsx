/**
 * Agora Part 1 — Circle Drawer.
 *
 * Uses Beuk's Paper & Candlelight tokens (NOT Olive & Cream — Olive & Cream
 * belongs strictly to the top-bar badge, invite email, and invite landing page).
 *
 * Capabilities:
 * - Lists circle members with role badges and live chapter presence.
 * - Shows a clear read-only banner for viewers and paused/lapsed members.
 * - Owner can invite by email + role (`co_author` | `viewer`), view the
 *   one-time invite link with Copy button, revoke pending invites, change
 *   member roles, or remove a member with a labeled Remove button and
 *   localized confirmation.
 * - Owner can close the circle (returning the book to solo mode and notifying
 *   all members).
 * - Displays the server's 25-member cap refusal verbatim.
 * - Non-owner members can leave the circle cleanly.
 */

import { useEffect, useState, type FormEvent } from 'react';
import { Dialog } from '../shell/Dialog';
import { Icon } from '../shell/Icon';
import { useLocale } from '../i18n/LocaleProvider';
import { useToast } from '../shell/Toasts';
import {
  closeAgoraCircle,
  createAgoraInvite,
  getAgoraBook,
  leaveAgoraCircle,
  removeAgoraMember,
  revokeAgoraInvite,
  updateAgoraMemberRole,
} from './api';
import { wipeAgoraLocalDatabases, wipeRemovedAgoraBookFromDevice } from './conversion';
import { agoraLapsedNoteKey, getAgoraActions, setActiveAgoraBook, useAgoraState } from './state';
import {
  peerColorIndex,
  type AgoraBookDetails,
  type AgoraInviteCreated,
  type AgoraMember,
  type AgoraPeerPresence,
  type AgoraRole,
  type InvitableAgoraRole,
} from './types';

export interface CircleDrawerProps {
  open: boolean;
  onClose: () => void;
  book: AgoraBookDetails | null;
  peers: readonly AgoraPeerPresence[];
  currentUserId: string | null;
  chapterTitleByKey?: (sectionKey: string) => string | null;
  knownSectionKeys?: readonly string[];
  initialPrompt?: 'close' | 'leave' | null;
  onLeftCircle?: () => void;
  onClosedCircle?: () => void;
}

function roleLabelKey(
  role: AgoraRole,
): 'agora.role.owner' | 'agora.role.co_author' | 'agora.role.reviewer' | 'agora.role.viewer' {
  if (role === 'owner') return 'agora.role.owner';
  if (role === 'reviewer') return 'agora.role.reviewer';
  if (role === 'viewer') return 'agora.role.viewer';
  return 'agora.role.co_author';
}

function normalizeInvitableRole(val: string): InvitableAgoraRole {
  if (val === 'reviewer') return 'reviewer';
  if (val === 'viewer') return 'viewer';
  return 'co_author';
}

function initialOf(name: string, email: string): string {
  const src = (name || email || '?').trim();
  return src.charAt(0).toUpperCase();
}

export function CircleDrawer({
  open,
  onClose,
  book,
  peers,
  currentUserId,
  chapterTitleByKey,
  knownSectionKeys = [],
  initialPrompt = null,
  onLeftCircle,
  onClosedCircle,
}: CircleDrawerProps) {
  const { t } = useLocale();
  const toast = useToast();
  const ag = useAgoraState();

  const [email, setEmail] = useState('');
  const [role, setRole] = useState<InvitableAgoraRole>('co_author');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdInvite, setCreatedInvite] = useState<AgoraInviteCreated | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<AgoraMember | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);

  useEffect(() => {
    if (!open) {
      setConfirmRemove(null);
      setConfirmLeave(false);
      setConfirmClose(false);
      setError(null);
      return;
    }
    if (initialPrompt === 'close') {
      setConfirmClose(true);
      setConfirmLeave(false);
    } else if (initialPrompt === 'leave') {
      setConfirmLeave(true);
      setConfirmClose(false);
    }
  }, [open, initialPrompt]);

  if (!book) return null;

  const isOwner = book.role === 'owner';
  const canInvite = isOwner && !book.readOnly && book.paid;
  const peerByUser = new Map<string, AgoraPeerPresence>();
  for (const p of peers) peerByUser.set(p.userId, p);

  const refreshBook = async () => {
    const fresh = await getAgoraBook(book.agoraBookId);
    setActiveAgoraBook(fresh);
  };

  const handleInviteSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !email.trim()) return;
    setError(null);
    setCreatedInvite(null);
    setBusy(true);
    try {
      const created = await createAgoraInvite(book.agoraBookId, email.trim(), role);
      setCreatedInvite(created);
      setEmail('');
      await refreshBook();
    } catch (err) {
      // Surface server's refusal (including 25-member cap) verbatim.
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCopyInvite = async () => {
    if (!createdInvite) return;
    const url = createdInvite.inviteUrl.startsWith('http')
      ? createdInvite.inviteUrl
      : `${window.location.origin}${createdInvite.inviteUrl}`;
    try {
      await navigator.clipboard.writeText(url);
      toast(t('agora.inviteSend'), 'Check');
    } catch {
      /* clipboard blocked in iframe; input remains selectable */
    }
  };

  const handleRevokeInvite = async (inviteId: string) => {
    if (busy) return;
    setError(null);
    setBusy(true);
    try {
      await revokeAgoraInvite(book.agoraBookId, inviteId);
      await refreshBook();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRoleChange = async (memberUserId: string, nextRole: InvitableAgoraRole) => {
    if (busy) return;
    setError(null);
    setBusy(true);
    try {
      await updateAgoraMemberRole(book.agoraBookId, memberUserId, nextRole);
      await refreshBook();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmRemove = async () => {
    if (busy || !confirmRemove) return;
    setError(null);
    setBusy(true);
    try {
      await removeAgoraMember(book.agoraBookId, confirmRemove.userId);
      setConfirmRemove(null);
      await refreshBook();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmLeave = async () => {
    if (busy) return;
    setError(null);
    setBusy(true);
    try {
      await leaveAgoraCircle(book.agoraBookId);
      await wipeRemovedAgoraBookFromDevice(book.agoraBookId, knownSectionKeys);
      setConfirmLeave(false);
      onClose();
      onLeftCircle?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmCloseCircle = async () => {
    if (busy) return;
    setError(null);
    setBusy(true);
    try {
      await closeAgoraCircle(book.agoraBookId);
      await wipeAgoraLocalDatabases(book.agoraBookId, knownSectionKeys);
      setActiveAgoraBook(null);
      setConfirmClose(false);
      toast(t('agora.closeCircleSuccess'), 'Check');
      onClose();
      onClosedCircle?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const bookDisplayTitle = book.title || t('misc.untitledBook');

  return (
    <Dialog
      open={open}
      onClose={() => {
        setConfirmRemove(null);
        setConfirmLeave(false);
        setConfirmClose(false);
        setError(null);
        onClose();
      }}
      id="modalAgoraCircle"
      z={75}
      labelledBy="agoraCircleTitle"
      modalStyle={{ maxWidth: 560 }}
    >
      <div className="agora-drawer-head">
        <div>
          <h2 id="agoraCircleTitle">
            <Icon name="Users" />
            <span>{t('agora.circleDrawerTitle')}</span>
          </h2>
          <p className="agora-drawer-sub">
            {bookDisplayTitle} · {t('agora.badgeCount', { n: book.members.length })}
          </p>
        </div>
        <button type="button" className="tb-btn" aria-label={t('agora.drawerClose')} onClick={onClose}>
          <Icon name="X" />
        </button>
      </div>

      {book.readOnly && (
        <div className="agora-readonly-banner" role="status" id="agoraReadOnlyBanner">
          <Icon
            name={
              book.readOnlyReason === 'plan_lapsed'
                ? 'Lock'
                : book.readOnlyReason === 'reviewer'
                  ? 'MessagesSquare'
                  : 'Eye'
            }
          />
          <span>
            {book.readOnlyReason === 'plan_lapsed'
              ? t(agoraLapsedNoteKey(book))
              : book.readOnlyReason === 'reviewer'
                ? t('agora.reviewerReadOnly')
                : t('agora.viewerReadOnly')}
          </span>
        </div>
      )}

      {error && (
        <p className="agora-error" role="alert" id="agoraDrawerError">
          {error}
        </p>
      )}

      <div className="agora-section">
        <h3 className="agora-section-h">
          <span>{t('agora.circleDrawerTitle')}</span>
          <span>
            {book.members.length} / {book.maxMembers}
          </span>
        </h3>
        <ul className="agora-member-list" id="agoraMemberList">
          {book.members.map((member) => {
            const livePeer = peerByUser.get(member.userId);
            const isSelf = currentUserId !== null && member.userId === currentUserId;
            const memberDisplay = member.name || member.email;
            const liveChapter =
              livePeer?.chapterKey && chapterTitleByKey
                ? chapterTitleByKey(livePeer.chapterKey)
                : null;
            return (
              <li
                className="agora-member-row"
                key={member.userId}
                data-member-id={member.userId}
                data-agora-color={peerColorIndex(member.userId)}
              >
                <div className="agora-member-id">
                  <span className="agora-avatar" aria-hidden="true">
                    {initialOf(member.name, member.email)}
                  </span>
                  <div className="agora-member-meta">
                    <div className="agora-member-name">
                      <span>{memberDisplay}</span>
                      {(livePeer || isSelf) && (
                        <span className="agora-member-here">
                          · {liveChapter ? liveChapter : t('agora.status.connected')}
                        </span>
                      )}
                    </div>
                    <div className="agora-member-email">{member.email}</div>
                  </div>
                </div>
                <div className="agora-member-controls">
                  {livePeer && !isSelf && (
                    <div className="agora-peer-actions">
                      <button
                        type="button"
                        className="tb-btn agora-peer-act-btn"
                        data-peer-jump={member.userId}
                        title={t('agora.jumpToWriter', { name: memberDisplay })}
                        onClick={() => {
                          onClose();
                          getAgoraActions()?.jumpToPeer(livePeer);
                        }}
                      >
                        {t('agora.jumpShort')}
                      </button>
                      <button
                        type="button"
                        className={
                          'tb-btn agora-peer-act-btn' +
                          (ag.followingPeerId === member.userId ? ' is-active' : '')
                        }
                        data-peer-follow={member.userId}
                        aria-pressed={ag.followingPeerId === member.userId}
                        onClick={() => {
                          getAgoraActions()?.toggleFollowPeer(livePeer);
                          if (ag.followingPeerId !== member.userId) onClose();
                        }}
                      >
                        {ag.followingPeerId === member.userId
                          ? t('agora.stopFollowing')
                          : t('agora.followWriter')}
                      </button>
                    </div>
                  )}
                  {isOwner && member.role !== 'owner' && !book.readOnly ? (
                    <>
                      <select
                        className="agora-role-select"
                        aria-label={t('agora.inviteRoleLabel')}
                        value={normalizeInvitableRole(member.role)}
                        disabled={busy}
                        onChange={(e) =>
                          void handleRoleChange(
                            member.userId,
                            normalizeInvitableRole(e.target.value),
                          )
                        }
                      >
                        <option value="co_author">{t('agora.role.co_author')}</option>
                        <option value="reviewer">{t('agora.role.reviewer')}</option>
                        <option value="viewer">{t('agora.role.viewer')}</option>
                      </select>
                      <button
                        type="button"
                        className="tb-btn agora-remove-btn"
                        aria-label={t('agora.removeMemberAria', { name: memberDisplay })}
                        disabled={busy}
                        onClick={() => setConfirmRemove(member)}
                      >
                        <Icon name="Trash2" />
                        <span>{t('agora.removeMember')}</span>
                      </button>
                    </>
                  ) : (
                    <span className="agora-role-tag">{t(roleLabelKey(member.role))}</span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>

        {confirmRemove && (
          <div className="agora-confirm-box" role="alertdialog" id="agoraRemoveConfirmBox">
            <p>{t('agora.removeConfirm', { name: confirmRemove.name || confirmRemove.email })}</p>
            <div className="agora-confirm-actions">
              <button
                type="button"
                className="tb-btn"
                disabled={busy}
                onClick={() => setConfirmRemove(null)}
              >
                {t('set.cancel')}
              </button>
              <button
                type="button"
                className="tb-btn primary"
                id="btnAgoraConfirmRemove"
                disabled={busy}
                onClick={() => void handleConfirmRemove()}
              >
                {t('agora.removeMember')}
              </button>
            </div>
          </div>
        )}
      </div>

      {isOwner && (
        <div className="agora-section">
          <h3 className="agora-section-h">
            <span>{t('agora.inviteHeading')}</span>
          </h3>
          {!canInvite ? (
            <p className="cover-note">{t('agora.lapsedReadOnly')}</p>
          ) : (
            <form className="agora-invite-form" onSubmit={(e) => void handleInviteSubmit(e)}>
              <input
                type="email"
                className="txt-input"
                id="agoraInviteEmail"
                required
                placeholder={t('agora.inviteEmailLabel')}
                aria-label={t('agora.inviteEmailLabel')}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={busy}
              />
              <select
                className="agora-role-select"
                id="agoraInviteRole"
                aria-label={t('agora.inviteRoleLabel')}
                value={role}
                onChange={(e) => setRole(normalizeInvitableRole(e.target.value))}
                disabled={busy}
              >
                <option value="co_author">{t('agora.role.co_author')}</option>
                <option value="reviewer">{t('agora.role.reviewer')}</option>
                <option value="viewer">{t('agora.role.viewer')}</option>
              </select>
              <button
                type="submit"
                className="tb-btn primary"
                id="btnAgoraInviteSend"
                disabled={busy || !email.trim()}
              >
                <Icon name="Mail" />
                <span>{t('agora.inviteSend')}</span>
              </button>
            </form>
          )}

          {createdInvite && (
            <div className="agora-invite-created" id="agoraInviteCreatedBox">
              <p>
                {createdInvite.email} ({t(roleLabelKey(createdInvite.role))})
              </p>
              <div className="agora-invite-link-row">
                <input
                  type="text"
                  readOnly
                  className="txt-input agora-invite-link-input"
                  id="agoraInviteLinkOutput"
                  value={createdInvite.inviteUrl}
                  onFocus={(e) => e.currentTarget.select()}
                />
                <button
                  type="button"
                  className="tb-btn"
                  id="btnAgoraCopyInvite"
                  onClick={() => void handleCopyInvite()}
                >
                  <Icon name="Copy" />
                </button>
              </div>
            </div>
          )}

          {book.invites.length > 0 && (
            <ul className="agora-member-list" style={{ marginBlockStart: 10 }}>
              {book.invites.map((inv) => (
                <li className="agora-member-row" key={inv.id} data-invite-id={inv.id}>
                  <div className="agora-member-meta">
                    <div className="agora-member-name">{inv.email}</div>
                    <div className="agora-member-email">{t(roleLabelKey(inv.role))}</div>
                  </div>
                  <button
                    type="button"
                    className="tb-btn"
                    aria-label={t('agora.revokeInvite')}
                    disabled={busy}
                    onClick={() => void handleRevokeInvite(inv.id)}
                  >
                    <Icon name="X" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="agora-section">
        <div className="agora-drawer-tools">
          <button
            type="button"
            className="tb-btn"
            id="btnAgoraOpenCheckpoints"
            onClick={() => {
              onClose();
              document.getElementById('btnHistory')?.click();
            }}
          >
            <Icon name="History" />
            <span>{t('agora.checkpointsOpen')}</span>
          </button>
          <button
            type="button"
            className="tb-btn"
            id="btnAgoraOpenFeedbackFromDrawer"
            onClick={() => {
              onClose();
              getAgoraActions()?.openFeedback('book');
            }}
          >
            <Icon name="MessagesSquare" />
            <span>{t('agora.feedbackTitle')}</span>
          </button>
        </div>
      </div>

      {isOwner ? (
        <div className="agora-section">
          {!confirmClose ? (
            <button
              type="button"
              className="tb-btn agora-close-circle-btn"
              id="btnAgoraCloseCircle"
              title={t('agora.closeCircleTitle')}
              onClick={() => setConfirmClose(true)}
            >
              <Icon name="X" />
              <span>{t('agora.closeCircle')}</span>
            </button>
          ) : (
            <div className="agora-confirm-box" role="alertdialog" id="agoraCloseConfirmBox">
              <p>{t('agora.closeCircleConfirm', { book: bookDisplayTitle })}</p>
              <div className="agora-confirm-actions">
                <button
                  type="button"
                  className="tb-btn"
                  disabled={busy}
                  onClick={() => setConfirmClose(false)}
                >
                  {t('set.cancel')}
                </button>
                <button
                  type="button"
                  className="tb-btn primary"
                  id="btnAgoraConfirmClose"
                  disabled={busy}
                  onClick={() => void handleConfirmCloseCircle()}
                >
                  {t('agora.closeCircle')}
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="agora-section">
          {!confirmLeave ? (
            <button
              type="button"
              className="tb-btn"
              id="btnAgoraLeaveCircle"
              onClick={() => setConfirmLeave(true)}
            >
              <Icon name="LogOut" />
              <span>{t('agora.leaveCircle')}</span>
            </button>
          ) : (
            <div className="agora-confirm-box" role="alertdialog" id="agoraLeaveConfirmBox">
              <p>{t('agora.leaveConfirm', { book: bookDisplayTitle })}</p>
              <div className="agora-confirm-actions">
                <button
                  type="button"
                  className="tb-btn"
                  disabled={busy}
                  onClick={() => setConfirmLeave(false)}
                >
                  {t('set.cancel')}
                </button>
                <button
                  type="button"
                  className="tb-btn primary"
                  id="btnAgoraConfirmLeave"
                  disabled={busy}
                  onClick={() => void handleConfirmLeave()}
                >
                  {t('agora.leaveCircle')}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </Dialog>
  );
}
