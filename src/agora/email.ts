/**
 * Agora Part 1 — Transactional emails (invite, removal, circle closed, book
 * deleted, owner account deletion).
 *
 * Brand rules (2026-11-25-agora-design.md, "The look and voice of Agora"):
 *  - Plain "Agora" in running text; "circle" for the gathering.
 *  - Olive & Cream (#45450C, #F9F1DD, ink #2B2B1E) ONLY on Agora's own surfaces
 *    (emails, invite landing page, and the Agora badge).
 *  - Wordmark is a supplied image asset: render a named `cid:agora-wordmark`
 *    slot when supplied, or clean serif wordmark text ("Agora") when the PNG
 *    asset has not been dropped in yet — never a hand-drawn SVG logo.
 */

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { MailAttachment, MailMessage } from '../mailer.js';
import { agoraT } from './strings.js';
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

export function roleDisplayLabel(role: AgoraRole, lang = 'en'): string {
  switch (role) {
    case 'co_author':
      return agoraT('agora.role.co_author', undefined, lang).toLowerCase();
    case 'viewer':
      return agoraT('agora.role.viewer', undefined, lang).toLowerCase();
    case 'owner':
      return agoraT('agora.role.owner', undefined, lang).toLowerCase();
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

function renderNoticeEmailHtml(opts: {
  lang: string;
  subject: string;
  headline: string;
  body: string;
}): string {
  return `<!doctype html>
<html lang="${escapeHtml(opts.lang)}">
<head><meta charset="utf-8" /><title>${escapeHtml(opts.subject)}</title></head>
<body style="margin:0;padding:32px 16px;background-color:${AGORA_CREAM};color:${AGORA_INK};font-family:Georgia,'Times New Roman',serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;margin:0 auto;background-color:#FFFDF7;border:1px solid ${AGORA_BORDER};border-radius:8px;">
    <tr>
      <td style="padding:28px 32px;line-height:1.65;font-size:15px;color:${AGORA_INK};">
        <p style="margin:0 0 14px;font-weight:600;color:${AGORA_OLIVE};">${escapeHtml(opts.headline)}</p>
        <p style="margin:0;color:${AGORA_INK};font-size:14px;">
          ${escapeHtml(opts.body)}
        </p>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export interface InviteEmailParams {
  to: string;
  ownerName: string;
  bookTitle: string;
  role: AgoraRole;
  inviteUrl: string;
  expiryDays?: number;
  expiresAt?: string;
  lang?: string;
}

/** Olive & Cream Agora invitation email using the `agora.json` string table. */
export function buildAgoraInviteEmail(p: InviteEmailParams): MailMessage {
  const lang = p.lang ?? 'en';
  const days = p.expiryDays ?? 14;
  const roleLabel = roleDisplayLabel(p.role, lang);
  const expiresLabel = p.expiresAt
    ? new Date(p.expiresAt).toLocaleDateString(lang === 'en' ? 'en-US' : lang, {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      })
    : `${days} days`;

  const subject = agoraT('agora.email.inviteSubject', { book: p.bookTitle }, lang);
  const headline = agoraT('agora.email.inviteHeadline', { book: p.bookTitle }, lang);
  const bodyCopy = agoraT(
    'agora.email.inviteBody',
    { owner: p.ownerName, book: p.bookTitle, role: roleLabel },
    lang,
  );
  const ctaLabel = agoraT('agora.joinCircle', undefined, lang);
  const expiryLine = agoraT('agora.email.inviteExpiry', { expires: expiresLabel }, lang);
  const footerLine = agoraT('agora.email.inviteFooter', { owner: p.ownerName }, lang);

  const text = [headline, '', bodyCopy, '', `${ctaLabel}: ${p.inviteUrl}`, '', expiryLine, '', footerLine].join('\n');

  const { attachments, headerHtml } = loadWordmarkAttachment();
  const html = `<!doctype html>
<html lang="${escapeHtml(lang)}">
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
        <p style="margin:0 0 12px;font-size:20px;font-weight:600;color:${AGORA_INK};">
          ${escapeHtml(headline)}
        </p>
        <p style="margin:0 0 18px;">
          ${escapeHtml(bodyCopy)}
        </p>
        <p style="margin:24px 0;">
          <a href="${escapeHtml(p.inviteUrl)}"
             style="display:inline-block;padding:12px 24px;background-color:${AGORA_OLIVE};color:${AGORA_CREAM};text-decoration:none;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;font-size:14px;font-weight:600;border-radius:6px;">
            ${escapeHtml(ctaLabel)}
          </a>
        </p>
        <p style="margin:20px 0 0;font-size:13px;color:#5B5942;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">
          ${escapeHtml(expiryLine)}
        </p>
        <p style="margin:8px 0 0;font-size:12px;color:#7A775A;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">
          ${escapeHtml(footerLine)}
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
  lang?: string;
}

/** Removal notification email sent immediately when an owner removes a member. */
export function buildAgoraRemovalEmail(p: RemovalEmailParams): MailMessage {
  const lang = p.lang ?? 'en';
  const subject = agoraT('agora.email.removedSubject', { book: p.bookTitle }, lang);
  const headline = agoraT('agora.email.removedHeadline', { book: p.bookTitle }, lang);
  const body = agoraT('agora.email.removedBody', { owner: p.ownerName, book: p.bookTitle }, lang);
  const text = `${headline}\n\n${body}`;
  const html = renderNoticeEmailHtml({ lang, subject, headline, body });
  return { to: p.to, subject, text, html };
}

/** Notification email sent when the owner closes a circle and returns the book to solo mode. */
export function buildAgoraCircleClosedEmail(p: RemovalEmailParams): MailMessage {
  const lang = p.lang ?? 'en';
  const subject = agoraT('agora.email.closedSubject', { book: p.bookTitle }, lang);
  const headline = agoraT('agora.email.closedHeadline', { book: p.bookTitle }, lang);
  const body = agoraT('agora.email.closedBody', { owner: p.ownerName, book: p.bookTitle }, lang);
  const text = `${headline}\n\n${body}`;
  const html = renderNoticeEmailHtml({ lang, subject, headline, body });
  return { to: p.to, subject, text, html };
}

/** Notification email sent when the owner deletes the underlying book. */
export function buildAgoraBookDeletedEmail(p: RemovalEmailParams): MailMessage {
  const lang = p.lang ?? 'en';
  const subject = agoraT('agora.email.bookDeletedSubject', { book: p.bookTitle }, lang);
  const headline = agoraT('agora.email.bookDeletedHeadline', { book: p.bookTitle }, lang);
  const body = agoraT('agora.email.bookDeletedBody', { owner: p.ownerName, book: p.bookTitle }, lang);
  const text = `${headline}\n\n${body}`;
  const html = renderNoticeEmailHtml({ lang, subject, headline, body });
  return { to: p.to, subject, text, html };
}

export interface OwnerDeletionEmailParams {
  to: string;
  ownerName: string;
  bookTitle: string;
  lang?: string;
}

/** Notification email sent to every active circle member when the book owner deletes their account. */
export function buildOwnerDeletedAccountEmail(p: OwnerDeletionEmailParams): MailMessage {
  const lang = p.lang ?? 'en';
  const subject = agoraT('agora.email.ownerDeletedSubject', { book: p.bookTitle }, lang);
  const headline = agoraT('agora.email.ownerDeletedHeadline', { book: p.bookTitle }, lang);
  const body = agoraT('agora.email.ownerDeletedBody', { owner: p.ownerName, book: p.bookTitle }, lang);
  const text = `${headline}\n\n${body}`;
  const html = renderNoticeEmailHtml({ lang, subject, headline, body });
  return { to: p.to, subject, text, html };
}

/** Required confirmation copy shown to an owner who has active Agora books when deleting their account. */
export const OWNER_ACCOUNT_DELETE_CONFIRM_LINE = 'These books are deleted for everyone in their circle.';
