import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Config } from '../config.js';
import type { MailAttachment } from '../mailer.js';
import { english, escText, htmlLangAttrs, t, tText } from '../i18n/server.js';
import { clientDir } from '../warmth/pages.js';
import { escapeHtml } from './layout.js';

/**
 * The founding-reader invitation (owner-only; see routes/invite.ts).
 *
 * This is NOT the minimal account-email layout (src/email/layout.ts): it
 * is a designed, branded invite in Beuk's house style — cream paper, teal
 * ink, gold foil, the gilt "b" — sent to a handful of people by hand. The
 * logo rides along as an inline CID attachment because email clients drop
 * SVG and remote images; the browser preview uses a URL instead (a cid:
 * image does not render outside an email).
 *
 * Its words are src/i18n/site/email-invite.json; `lang` picks the language
 * (English unless the sender asks for another).
 */

export const INVITE_LOGO_CID = 'beuk-logo';
export const INVITE_SUBJECT = english('email.invite.subject');
/** The features (src/i18n/site/) the invite email reads. */
export const INVITE_EMAIL_FEATURES = ['email-invite'] as const;

/** The greeting uses the first name only ("Marcus Vane" -> "Marcus"). */
export function firstNameOf(name: string, lang = 'en'): string {
  const first = name.trim().split(/\s+/)[0] ?? '';
  return first || t(lang, 'email.invite.there');
}

/** The logo PNG (client/assets/icon-192.png), read once and cached. Null
 *  when it cannot be read, in which case the email goes out without it. */
let logoPromise: Promise<Buffer | null> | undefined;
function logoBytes(): Promise<Buffer | null> {
  if (!logoPromise) {
    logoPromise = readFile(path.join(clientDir(), 'assets', 'icon-192.png')).catch(() => null);
  }
  return logoPromise;
}

function siteLabel(config: Config): string {
  return config.appBaseUrl.replace(/^https?:\/\//, '').replace(/\/$/, '');
}

/** The invite body as HTML. `logoSrc` is `cid:<cid>` for a real send and a
 *  URL for the in-browser preview. Everything is inline-styled and
 *  table-based so it survives an email client. */
export function inviteHtml(config: Config, firstName: string, logoSrc: string, message?: string, lang = 'en'): string {
  const site = escapeHtml(config.appBaseUrl);
  const label = escapeHtml(siteLabel(config));
  // The ghosted logo is a pre-baked faint PNG set as the card's background
  // (email clients have no blend modes); Caddy serves it from client/assets.
  const watermark = `${config.appBaseUrl}/assets/invite-watermark.png`;
  // An optional personal line the sender typed, shown right after the greeting.
  const note = (message ?? '').trim();
  const noteBlock = note
    ? `<p style="margin:0 0 14px;font-size:15.5px;line-height:1.65;color:#22333a;">${escapeHtml(note).replace(/\r?\n/g, '<br>')}</p>`
    : '';
  return `<!doctype html>
<html ${htmlLangAttrs(lang)}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light only">
<title>${escapeHtml(t(lang, 'email.invite.subject'))}</title>
</head>
<body style="margin:0;padding:0;background:#f8f4e9;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f8f4e9;">
<tr><td align="center" style="padding:32px 16px;">
<table role="presentation" width="540" cellpadding="0" cellspacing="0" style="width:100%;max-width:540px;background:#fffdf4;border:1px solid #d5dcc9;border-radius:16px;">
<tr><td background="${watermark}" style="padding:36px 38px 30px;font-family:Arial,Helvetica,sans-serif;color:#22333a;background-color:#fffdf4;background-image:url('${watermark}');background-repeat:no-repeat;background-position:center;border-radius:16px;">

  <table role="presentation" cellpadding="0" cellspacing="0"><tr>
    <td style="padding-right:12px;vertical-align:middle;"><img src="${logoSrc}" width="42" alt="Beuk" style="display:block;border:0;width:42px;height:auto;"></td>
    <td style="vertical-align:middle;">
      <div style="font-family:Georgia,'Times New Roman',serif;font-weight:bold;font-size:25px;line-height:1;color:#22333a;">beuk</div>
      <div style="font-size:9px;font-weight:bold;letter-spacing:3px;color:#14607a;text-transform:uppercase;padding-top:4px;">Beuk.Studio</div>
    </td>
  </tr></table>

  <div style="width:46px;height:2px;background:#c99b3f;margin:22px 0 16px;font-size:0;line-height:0;">&nbsp;</div>

  <div style="font-family:'Courier New',monospace;font-size:11px;font-weight:bold;letter-spacing:2px;text-transform:uppercase;color:#a87e2c;margin-bottom:12px;">${t(lang, 'email.invite.kickerHtml')}</div>

  <div style="font-family:Georgia,'Times New Roman',serif;font-size:30px;line-height:1.15;color:#22333a;margin-bottom:22px;">${t(lang, 'email.invite.headlineHtml')}</div>

  <p style="margin:0 0 14px;font-size:16px;line-height:1.6;color:#22333a;">${tText(lang, 'email.invite.greeting', { name: firstName }, escapeHtml)}</p>
  ${noteBlock}
  <p style="margin:0 0 14px;font-size:15px;line-height:1.65;color:#5d6d66;">${t(lang, 'email.invite.p1Html')}</p>
  <p style="margin:0 0 14px;font-size:15px;line-height:1.65;color:#5d6d66;">${t(lang, 'email.invite.p2Html', { beuk: `<span style="font-family:Georgia,'Times New Roman',serif;color:#22333a;">Beuk</span>` })}</p>
  <p style="margin:0 0 20px;font-size:15px;line-height:1.65;color:#5d6d66;">${t(lang, 'email.invite.p3Html')}</p>

  <table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="border-radius:999px;background:#14607a;">
    <a href="${site}" style="display:inline-block;padding:14px 28px;font-family:Arial,Helvetica,sans-serif;font-weight:bold;font-size:15px;color:#f4fbfa;text-decoration:none;border-radius:999px;">${t(lang, 'email.invite.ctaHtml')}</a>
  </td></tr></table>
  <div style="font-family:'Courier New',monospace;font-size:12px;color:#5d6d66;margin-top:10px;">${label}</div>

  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:24px 0 6px;background:#eef0e2;border:1px solid #d5dcc9;border-radius:12px;"><tr><td style="padding:18px 20px;font-family:Arial,Helvetica,sans-serif;">
    <div style="font-family:'Courier New',monospace;font-size:12px;font-weight:bold;color:#22333a;margin-bottom:12px;">${t(lang, 'email.invite.askHtml')}</div>
    <div style="font-size:14px;line-height:1.5;color:#5d6d66;margin-bottom:8px;"><span style="color:#c99b3f;">&#9679;</span>&nbsp;&nbsp;${escText(t(lang, 'email.invite.q1'))}</div>
    <div style="font-size:14px;line-height:1.5;color:#22333a;font-weight:bold;margin-bottom:8px;"><span style="color:#14607a;">&#9679;</span>&nbsp;&nbsp;${escText(t(lang, 'email.invite.q2'))}</div>
    <div style="font-size:14px;line-height:1.5;color:#5d6d66;"><span style="color:#c99b3f;">&#9679;</span>&nbsp;&nbsp;${escText(t(lang, 'email.invite.q3'))}</div>
  </td></tr></table>

  <p style="font-family:Georgia,'Times New Roman',serif;font-style:italic;font-size:15px;color:#5d6d66;margin:16px 0 0;">${escText(t(lang, 'email.invite.inbox'))}</p>

  <div style="border-top:1px dashed #c99b3f;margin:26px 0 18px;font-size:0;line-height:0;">&nbsp;</div>

  <div style="font-family:Georgia,'Times New Roman',serif;font-weight:bold;font-size:17px;color:#22333a;">&mdash; Beuk Studio</div>
  <div style="font-family:'Courier New',monospace;font-size:11px;color:#5d6d66;margin-top:10px;">${t(lang, 'email.invite.footHtml', { site: label })}</div>

</td></tr></table>
</td></tr></table>
</body>
</html>`;
}

/** The plain-text part (what a text-only client shows). */
export function inviteText(config: Config, firstName: string, message?: string, lang = 'en'): string {
  const note = (message ?? '').trim();
  return [
    t(lang, 'email.invite.greeting', { name: firstName }),
    '',
    ...(note ? [note, ''] : []),
    t(lang, 'email.invite.p1'),
    '',
    t(lang, 'email.invite.p2'),
    '',
    t(lang, 'email.invite.p3'),
    '',
    t(lang, 'email.invite.cta', { url: config.appBaseUrl }),
    '',
    t(lang, 'email.invite.ask'),
    `  - ${t(lang, 'email.invite.q1')}`,
    `  - ${t(lang, 'email.invite.q2')}`,
    `  - ${t(lang, 'email.invite.q3')}`,
    '',
    t(lang, 'email.invite.inbox'),
    '',
    '— Beuk Studio',
    t(lang, 'email.invite.foot', { site: siteLabel(config) }),
  ].join('\n');
}

export interface InviteEmail {
  subject: string;
  text: string;
  html: string;
  attachments: MailAttachment[];
}

/** Build the invite for one recipient: subject, both bodies, and the
 *  inline logo (when the asset can be read). */
export async function inviteEmail(config: Config, recipientName: string, message?: string, lang = 'en'): Promise<InviteEmail> {
  const first = firstNameOf(recipientName, lang);
  const html = inviteHtml(config, first, `cid:${INVITE_LOGO_CID}`, message, lang);
  const text = inviteText(config, first, message, lang);
  const logo = await logoBytes();
  const attachments: MailAttachment[] = logo
    ? [{ filename: 'beuk.png', content: logo, cid: INVITE_LOGO_CID, contentType: 'image/png' }]
    : [];
  return { subject: t(lang, 'email.invite.subject'), text, html, attachments };
}
