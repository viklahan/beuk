/**
 * Agora Part 1 — Transactional emails (invite, removal, owner account deletion).
 *
 * Brand rules (2026-11-25-agora-design.md, "The look and voice of Agora"):
 *  - Plain "Agora" in running text; "circle" for the gathering.
 *  - Olive & Cream (#45450C, #F9F1DD, ink #2B2B1E) ONLY on Agora's own surfaces
 *    (the invite email, the invite landing page, and the Agora badge).
 *  - Wordmark is a supplied image asset: render a named `cid:agora-wordmark`
 *    slot when supplied, or clean serif wordmark text ("Agora") when the PNG
 *    asset has not been dropped in yet — never a hand-drawn SVG logo.
 */

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { MailAttachment, MailMessage } from '../mailer.js';
import type { AgoraRole } from './types.js';

export const AGORA_OLIVE = '#45450C';
export const AGORA_CREAM = '#F9F1DD';
export const AGORA_INK = '#2B2B1E';
export const AGORA_BORDER = '#D9D2B8';

/** Named slot where V drops the supplied Agora wordmark PNG (optional until dropped). */
export const AGORA_WORDMARK_ASSET_PATH = join(process.cwd(), 'client', 'assets', 'agora-wordmark.png');
export const AGORA_WORDMARK_CID = 'agora-wordmark';

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function roleDisplayLabel(role: AgoraRole): string {
  switch (role) {
    case 'co_author':
      return 'co-author';
    case 'viewer':
      return 'viewer';
    case 'owner':
      return 'owner';
    case 'editor':
      return 'editor';
    case 'reviewer':
      return 'reviewer';
  }
}

function loadWordmarkAttachment(): { attachments: MailAttachment[]; headerHtml: string } {
  if (existsSync(AGORA_WORDMARK_ASSET_PATH)) {
    const content = readFileSync(AGORA_WORDMARK_ASSET_PATH);
    return {
      attachments: [
        {
          filename: 'agora-wordmark.png',
          content,
          cid: AGORA_WORDMARK_CID,
          contentType: 'image/png',
        },
      ],
      headerHtml: `<img src="cid:${AGORA_WORDMARK_CID}" alt="Agora" width="128" style="display:block;border:0;height:auto;max-width:140px;" />`,
    };
  }
  return {
    attachments: [],
    headerHtml: `<span style="font-family:Georgia,'Times New Roman',serif;font-size:22px;font-weight:600;letter-spacing:0.04em;color:${AGORA_OLIVE};">Agora</span>`,
  };
}

export interface InviteEmailParams {
  to: string;
  ownerName: string;
  bookTitle: string;
  role: AgoraRole;
  inviteUrl: string;
  expiryDays?: number;
}

/** Olive & Cream Agora invitation email matching the approved wording verbatim. */
export function buildAgoraInviteEmail(p: InviteEmailParams): MailMessage {
  const days = p.expiryDays ?? 14;
  const roleLabel = roleDisplayLabel(p.role);
  const subject = `${p.ownerName} invited you to write ${p.bookTitle} with them in Agora`;
  const text = [
    `${p.ownerName} asked you into the circle of ${p.bookTitle}, as a ${roleLabel}. Let's collaborate and write together.`,
    '',
    `Join the circle: ${p.inviteUrl}`,
    '',
    `This invitation keeps for ${days} days.`,
  ].join('\n');

  const { attachments, headerHtml } = loadWordmarkAttachment();
  const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8" /><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:32px 16px;background-color:${AGORA_CREAM};color:${AGORA_INK};font-family:Georgia,'Times New Roman',serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:540px;margin:0 auto;background-color:#FFFDF7;border:1px solid ${AGORA_BORDER};border-radius:10px;overflow:hidden;">
    <tr>
      <td style="padding:28px 32px 18px;border-bottom:1px solid ${AGORA_BORDER};background-color:${AGORA_CREAM};">
        ${headerHtml}
      </td>
    </tr>
    <tr>
      <td style="padding:28px 32px 24px;line-height:1.65;font-size:16px;color:${AGORA_INK};">
        <p style="margin:0 0 18px;">
          <strong>${escapeHtml(p.ownerName)}</strong> asked you into the circle of
          <em>${escapeHtml(p.bookTitle)}</em>, as a ${escapeHtml(roleLabel)}. Let&#39;s collaborate and write together.
        </p>
        <p style="margin:24px 0;">
          <a href="${escapeHtml(p.inviteUrl)}"
             style="display:inline-block;padding:12px 24px;background-color:${AGORA_OLIVE};color:${AGORA_CREAM};text-decoration:none;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;font-size:14px;font-weight:600;border-radius:6px;">
            Join the circle
          </a>
        </p>
        <p style="margin:20px 0 0;font-size:13px;color:#5B5942;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">
          This invitation keeps for ${days} days.
        </p>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { to: p.to, subject, text, html, attachments };
}

export interface RemovalEmailParams {
  to: string;
  ownerName: string;
  bookTitle: string;
}

/** Removal notification email sent immediately when an owner removes a member. */
export function buildAgoraRemovalEmail(p: RemovalEmailParams): MailMessage {
  const subject = `${p.ownerName} removed you from ${p.bookTitle}`;
  const text = [
    `${p.ownerName} removed you from ${p.bookTitle}.`,
    '',
    'Your access to the circle has ended, and Beuk will remove the book from your devices the next time you open it. What you wrote stays in the book.',
  ].join('\n');

  const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8" /><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:32px 16px;background-color:#F7F5EE;color:${AGORA_INK};font-family:Georgia,'Times New Roman',serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;margin:0 auto;background-color:#FFFFFF;border:1px solid ${AGORA_BORDER};border-radius:8px;">
    <tr>
      <td style="padding:28px 32px;line-height:1.65;font-size:15px;color:${AGORA_INK};">
        <p style="margin:0 0 14px;"><strong>${escapeHtml(p.ownerName)}</strong> removed you from <em>${escapeHtml(p.bookTitle)}</em>.</p>
        <p style="margin:0;color:#5B5942;font-size:14px;">
          Your access to the circle has ended, and Beuk will remove the book from your devices the next time you open it. What you wrote stays in the book.
        </p>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { to: p.to, subject, text, html };
}

export interface OwnerDeletionEmailParams {
  to: string;
  ownerName: string;
  bookTitle: string;
}

/** Notification email sent to every active circle member when the book owner deletes their account. */
export function buildOwnerDeletedAccountEmail(p: OwnerDeletionEmailParams): MailMessage {
  const subject = `${p.ownerName} deleted their account, and with it ${p.bookTitle}`;
  const text = [
    `${p.ownerName} deleted their account, and with it ${p.bookTitle}.`,
    '',
    'Beuk will remove the book from your devices the next time you open it.',
  ].join('\n');

  const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8" /><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:32px 16px;background-color:#F7F5EE;color:${AGORA_INK};font-family:Georgia,'Times New Roman',serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;margin:0 auto;background-color:#FFFFFF;border:1px solid ${AGORA_BORDER};border-radius:8px;">
    <tr>
      <td style="padding:28px 32px;line-height:1.65;font-size:15px;color:${AGORA_INK};">
        <p style="margin:0 0 14px;"><strong>${escapeHtml(p.ownerName)}</strong> deleted their account, and with it <em>${escapeHtml(p.bookTitle)}</em>.</p>
        <p style="margin:0;color:#5B5942;font-size:14px;">
          Beuk will remove the book from your devices the next time you open it.
        </p>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { to: p.to, subject, text, html };
}

/** Required confirmation copy shown to an owner who has active Agora books when deleting their account. */
export const OWNER_ACCOUNT_DELETE_CONFIRM_LINE = 'These books are deleted for everyone in their circle.';
