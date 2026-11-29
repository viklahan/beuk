import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Config } from '../config.js';
import { accountFooter, accountUrl, escapeHtml, html, raw, SafeHtml, type RenderedEmail } from '../email/layout.js';
import type { MailAttachment } from '../mailer.js';
import { clientDir } from '../warmth/pages.js';
import { arcDir, arcPlaceholderRe, arcT, type ArcKey, type ArcLang } from './strings.js';

/**
 * ARC campaigns: the reader emails, and the one account email the author
 * gets ("a reader is waiting").
 *
 * Reader emails go to people with no Beuk account, so they have their own
 * layout (renderArcEmail below), built with src/email/layout.ts's `html`
 * tag and escaping (imported, not copied): the reader's language and
 * direction, and a footer saying why the email came, who it is from
 * ("<author>, through Beuk"), and the two links every reader email
 * carries, "Not you?" (Not me: no email from any author, ever) and "No more
 * email from <author>" (Stop). There is no "Your account" link. The same
 * Stop link goes in the List-Unsubscribe header (src/arc/mail.ts).
 *
 * The look (V, 2026-11-28: "aesthetically pleasing … a visually beautiful
 * experience"; the three pasted URLs had to go) is the founding-reader
 * invitation's house style (src/email/invite.ts): cream paper, teal ink,
 * a gold rule, the gilt "b" as an inline CID attachment (email clients
 * drop SVG and block remote pictures), and (V, 2026-11-28, after the
 * preview) the invite's faint ghosted "b" behind the card, the one remote
 * picture: a cell background, so a client that blocks it shows the plain
 * card (arcWatermarkUrl). Table-based and inline-styled, light only.
 * The book leads (its title, and "by <author>" when the book names one);
 * each email has at most one button for its one action; the HTML shows no
 * raw URL anywhere: the code page, the copy, Not me and Stop are linked
 * words. The plain-text part keeps every full URL, for text-only clients.
 *
 * Every string comes from src/arc/strings.ts through t('…'). A builder
 * only renders; sending is sendArcMail's job, which checks suppression and
 * the limits first, and passes the attachments on.
 */

export interface ArcMailContext {
  lang: ArcLang;
  title: string;
  author: string;
  mailToken: string;
}

export function arcActionUrl(config: Config, mailToken: string, action: 'not-me' | 'stop'): string {
  return `${config.appBaseUrl}/arc/m/${mailToken}/${action}`;
}

type Vars = Record<string, string | number | SafeHtml>;

/** A string-table line as HTML: the literal parts escaped, each {name}
 *  filled once from `vars` (SafeHtml as it is, anything else escaped). */
function htmlLine(template: string, vars: Vars): SafeHtml {
  let out = '';
  let last = 0;
  for (const m of template.matchAll(arcPlaceholderRe())) {
    out += escapeHtml(template.slice(last, m.index));
    const v = Object.prototype.hasOwnProperty.call(vars, m[1]) ? vars[m[1]] : m[0];
    out += v instanceof SafeHtml ? v.value : escapeHtml(String(v));
    last = (m.index ?? 0) + m[0].length;
  }
  return new SafeHtml(out + escapeHtml(template.slice(last)));
}

/** t for text and h for HTML, over the same line. */
function strings(lang: ArcLang) {
  const t = arcT(lang);
  const h = (key: ArcKey, vars: Vars = {}) => htmlLine(t(key), vars);
  return { t, h };
}

/* ------------------------------------------------------------------ */
/* The house style                                                     */

/** The inline logo's Content-ID: the invite's (src/email/invite.ts). */
export const ARC_LOGO_CID = 'beuk-logo';

/** The gilt "b" (client/assets/icon-192.png), read once. Null when it
 *  cannot be read: the email then goes out without the picture (the
 *  wordmark stays), never with a broken one. */
let logoCache: Buffer | null | undefined;
function logoBytes(): Buffer | null {
  if (logoCache === undefined) {
    try {
      logoCache = readFileSync(path.join(clientDir(), 'assets', 'icon-192.png'));
    } catch {
      logoCache = null;
    }
  }
  return logoCache;
}

/** The invite's palette and faces (src/email/invite.ts), but for one ink:
 *  the gold text (the kicker, the code's label). The invite's #a87e2c is
 *  3.6:1 on the card, under WCAG AA's 4.5:1 for small text, so the text
 *  is a deeper gold. Measured 2026-11-28 against the watermark's darkest
 *  pixel (#eeece3), every text colour here is at least 4.5:1:
 *  ink 11.1, teal 5.9, goldInk 4.7, muted 4.6; tests/arc-mail.test.ts
 *  decodes the watermark and checks it. The rules stay the invite's gold. */
const C = {
  page: '#f8f4e9',
  card: '#fffdf4',
  line: '#d5dcc9',
  panel: '#eef0e2',
  ink: '#22333a',
  muted: '#5d6d66',
  teal: '#14607a',
  tealInk: '#f4fbfa',
  gold: '#c99b3f',
  goldInk: '#85621d',
};

/** The faint ghosted "b" behind the card: the invite's own pre-baked PNG
 *  (client/assets/invite-watermark.png, opaque, on the card's colour;
 *  email clients have no blend modes). One fixed URL for every recipient:
 *  no query, no per-reader part, nothing that could track an open. A mail
 *  app that blocks images, and Outlook's Word engine (which draws no cell
 *  backgrounds), show the plain card colour underneath: no box, no shift. */
export function arcWatermarkUrl(config: Config): string {
  return `${config.appBaseUrl}/assets/invite-watermark.png`;
}
const SERIF = "Georgia,'Times New Roman',serif";
const SANS = 'Arial,Helvetica,sans-serif';
const MONO = "'Courier New',Courier,monospace";

/** Scripts that take capitals and tracking. Arabic must never be
 *  letter-spaced (it breaks the joins); Devanagari, Japanese and Chinese
 *  have no capitals and read worse spaced out. */
const TRACKED: ReadonlySet<ArcLang> = new Set(['en', 'es', 'fr', 'de', 'it', 'pt', 'nl', 'pl', 'ru', 'tr']);

interface Look {
  lang: ArcLang;
  dir: 'ltr' | 'rtl';
  /** 'left' or 'right': where a line starts (Outlook's Word engine knows no `start`). */
  start: 'left' | 'right';
  tracked: boolean;
}

function lookOf(lang: ArcLang): Look {
  const dir = arcDir(lang);
  return { lang, dir, start: dir === 'rtl' ? 'right' : 'left', tracked: TRACKED.has(lang) };
}

const P = `margin:0 0 14px;font-size:16px;line-height:1.6;color:${C.ink};`;
const LEAD = `margin:0 0 18px;font-size:17px;line-height:1.6;color:${C.ink};`;
const QUIET = `margin:0 0 12px;font-size:14.5px;line-height:1.6;color:${C.muted};`;
const FOOT = `margin:0 0 6px;font-size:12.5px;line-height:1.55;color:${C.muted};`;

function para(content: SafeHtml | string, style = P): SafeHtml {
  return html`<p style="${style}">${content}</p>`;
}

/** The one button: a teal pill, table-based so Outlook keeps its colour. */
function button(look: Look, href: string, label: string): SafeHtml {
  const arrow = look.dir === 'rtl' ? raw('&larr;') : raw('&rarr;');
  return html`<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px;"><tr><td align="center" bgcolor="${C.teal}" style="border-radius:999px;background:${C.teal};">
    <a href="${href}" target="_blank" style="display:inline-block;padding:14px 30px;font-family:${raw(SANS)};font-weight:bold;font-size:16px;line-height:1.2;color:${C.tealInk};text-decoration:none;border-radius:999px;">${label}&nbsp;${arrow}</a>
  </td></tr></table>`;
}

/** The code, large and spaced on a panel. Letter-spacing spaces it out
 *  without adding characters, so a copied code is the six digits; the
 *  digits run left to right in every language. */
function codePanel(look: Look, label: string, code: string): SafeHtml {
  const tracking = look.tracked ? 'letter-spacing:2px;text-transform:uppercase;' : '';
  return html`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.panel}" style="margin:4px 0 22px;background:${C.panel};border:1px solid ${C.line};border-radius:12px;"><tr><td align="center" style="padding:18px 16px 20px;text-align:center;">
    <div style="font-family:${raw(MONO)};font-size:11px;font-weight:bold;${raw(tracking)}color:${C.goldInk};margin:0 0 8px;">${label}</div>
    <div class="bk-code" dir="ltr" style="font-family:${raw(MONO)};font-size:36px;line-height:1.15;font-weight:bold;letter-spacing:8px;padding-left:8px;color:${C.teal};">${code}</div>
  </td></tr></table>`;
}

interface HouseDoc {
  look: Look;
  subject: string;
  /** The inbox preview line (hidden in the body). */
  preheader: string;
  kicker: string;
  title: string;
  byline: SafeHtml | null;
  body: SafeHtml;
  footer: SafeHtml;
  /** The ghosted logo's URL (arcWatermarkUrl). */
  watermark: string;
}

/** The house-style document: the logo and wordmark, a gold rule, the
 *  kicker, the book's title (and byline), the body, a dashed gold rule and
 *  the footer, on a cream card with the ghosted "b" centred behind it (the
 *  invite's placement: the card cell's background, `background` attribute
 *  and CSS both, over the solid card colour). `dir` sits on the content tables too:
 *  Gmail drops the <html> element's attributes. The card is fluid (100%
 *  up to 540px; an Outlook-only ghost table holds Outlook's Word engine,
 *  which ignores max-width, at 540), so a phone never scrolls sideways. */
function houseHtml(d: HouseDoc, logo: boolean): string {
  const { look } = d;
  const kickerTracking = look.tracked ? 'letter-spacing:2px;text-transform:uppercase;' : '';
  const padEnd = look.dir === 'rtl' ? 'padding-left' : 'padding-right';
  const logoCell = logo
    ? html`<td style="${raw(padEnd)}:12px;vertical-align:middle;"><img src="cid:${ARC_LOGO_CID}" width="42" height="42" alt="Beuk" style="display:block;border:0;width:42px;height:42px;border-radius:9px;"></td>`
    : '';
  return html`<!doctype html>
<html lang="${look.lang}" dir="${look.dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light only">
<meta name="supported-color-schemes" content="light only">
<meta name="format-detection" content="telephone=no, date=no, address=no, email=no">
<title>${d.subject}</title>
<style>
@media only screen and (max-width:480px){
  .bk-outer{padding:20px 10px !important}
  .bk-pad{padding:28px 22px 24px !important}
  .bk-title{font-size:26px !important}
  .bk-code{font-size:30px !important;letter-spacing:6px !important;padding-left:6px !important}
}
</style>
</head>
<body style="margin:0;padding:0;background:${C.page};">
<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;color:${C.page};">${d.preheader}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" dir="${look.dir}" style="background:${C.page};">
<tr><td class="bk-outer" align="center" style="padding:32px 12px;">
<!--[if mso]><table role="presentation" width="540" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" dir="${look.dir}" lang="${look.lang}" style="width:100%;max-width:540px;margin:0 auto;background:${C.card};border:1px solid ${C.line};border-radius:16px;">
<tr><td class="bk-pad" dir="${look.dir}" align="${look.start}" background="${d.watermark}" bgcolor="${C.card}" style="padding:36px 38px 30px;font-family:${raw(SANS)};color:${C.ink};text-align:${look.start};border-radius:15px;background-color:${C.card};background-image:url('${d.watermark}');background-repeat:no-repeat;background-position:center;">

  <table role="presentation" cellpadding="0" cellspacing="0" border="0" dir="${look.dir}"><tr>
    ${logoCell}
    <td style="vertical-align:middle;font-family:${raw(SERIF)};font-weight:bold;font-size:25px;line-height:1;color:${C.ink};">beuk</td>
  </tr></table>

  <div style="width:46px;height:2px;background:${C.gold};margin:20px 0 16px;font-size:0;line-height:0;">&nbsp;</div>

  <div style="font-family:${raw(MONO)};font-size:11px;font-weight:bold;${raw(kickerTracking)}color:${C.goldInk};margin:0 0 10px;">${d.kicker}</div>
  <h1 class="bk-title" style="margin:0;font-family:${raw(SERIF)};font-weight:normal;font-size:30px;line-height:1.2;color:${C.ink};"><bdi>${d.title}</bdi></h1>
  ${d.byline ? html`<p style="margin:8px 0 0;font-family:${raw(SERIF)};font-style:italic;font-size:16px;line-height:1.4;color:${C.muted};">${d.byline}</p>` : ''}
  <div style="height:24px;font-size:0;line-height:0;">&nbsp;</div>

${d.body}

  <div style="border-top:1px dashed ${C.gold};margin:26px 0 16px;font-size:0;line-height:0;">&nbsp;</div>
${d.footer}

</td></tr></table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table>
</body>
</html>
`.value;
}

/** The logo part for a message whose HTML references it, or none. */
function logoParts(): MailAttachment[] {
  const logo = logoBytes();
  return logo ? [{ filename: 'beuk.png', content: logo, cid: ARC_LOGO_CID, contentType: 'image/png' }] : [];
}

/* ------------------------------------------------------------------ */
/* The reader emails                                                   */

interface ArcBody {
  subject: string;
  /** Plain-text lines ('' for a blank line). */
  text: string[];
  /** The inbox preview line: the email's first sentence. */
  preheader: string;
  html: SafeHtml;
}

/** Wrap one reader email in the house style and the reader footer. */
function renderArcEmail(config: Config, ctx: ArcMailContext, body: ArcBody): RenderedEmail {
  const { t, h } = strings(ctx.lang);
  const look = lookOf(ctx.lang);
  const notMeUrl = arcActionUrl(config, ctx.mailToken, 'not-me');
  const stopUrl = arcActionUrl(config, ctx.mailToken, 'stop');
  const text = [
    ...body.text,
    '',
    '--',
    t('arc.mail.why', { title: ctx.title }),
    t('arc.mail.who', { author: ctx.author }),
    t('arc.mail.notMe', { url: notMeUrl }),
    t('arc.mail.stop', { author: ctx.author, url: stopUrl }),
  ].join('\n');

  // The link words are the titles of the pages they open (arc.notMe.title,
  // arc.stop.title), which follow the email's own link lines.
  const linkStyle = `color:${C.teal};text-decoration:underline;`;
  const author = html`<bdi>${ctx.author}</bdi>`;
  const footer = html`  <p style="${FOOT}">${h('arc.mail.why', { title: ctx.title })}</p>
  <p style="${FOOT}">${h('arc.mail.who', { author: ctx.author })}</p>
  <p style="margin:10px 0 0;font-size:12.5px;line-height:1.7;color:${C.muted};"><a href="${notMeUrl}" style="${linkStyle}">${t('arc.notMe.title')}</a>&nbsp;&nbsp;&middot;&nbsp;&nbsp;<a href="${stopUrl}" style="${linkStyle}">${h('arc.stop.title', { author })}</a></p>`;

  // A book that names no author reads "the author" (arc.theAuthor): no
  // "by the author" line under its title then.
  const named = ctx.author !== t('arc.theAuthor');
  const logo = logoParts();
  const doc = houseHtml(
    {
      look,
      subject: body.subject,
      preheader: body.preheader,
      kicker: t('arc.mail.kicker'),
      title: ctx.title,
      byline: named ? h('arc.mail.by', { author }) : null,
      body: body.html,
      footer,
      watermark: arcWatermarkUrl(config),
    },
    logo.length > 0,
  );
  return { subject: body.subject, text, html: doc, attachments: logo };
}

/** The copy button, the stamp note and the review line: what a reader
 *  gets with a copy (ready and approved). The plain text keeps the link. */
function copyLines(ctx: ArcMailContext, copyUrl: string): { text: string[]; html: SafeHtml } {
  const { t } = strings(ctx.lang);
  const look = lookOf(ctx.lang);
  return {
    text: [t('arc.mail.copyLink', { url: copyUrl }), '', t('arc.mail.stampNote'), '', t('arc.mail.review')],
    html: html`${button(look, copyUrl, t('arc.mail.copy.button'))}
${para(t('arc.mail.stampNote'), QUIET)}
${para(t('arc.mail.review'), `margin:0;font-family:${SERIF};font-style:italic;font-size:15px;line-height:1.6;color:${C.muted};`)}`,
  };
}

/**
 * The code that confirms the address. It names the name the code confirms
 * (final review Important 1: an unverified claim's name is the one typed
 * with its newest code) and carries the code page's link with its ref
 * (ruling C6), so the address's real owner can use a code someone else
 * asked for — the email only ever reaches that address. In the HTML the
 * link is the "Enter your code" button; the plain text keeps the URL.
 */
export function arcCodeEmail(config: Config, ctx: ArcMailContext, code: string, about: { name: string; codePage: string }): RenderedEmail {
  // email-kind: arc-code
  const { t, h } = strings(ctx.lang);
  const look = lookOf(ctx.lang);
  const v = { title: ctx.title, author: ctx.author };
  return renderArcEmail(config, ctx, {
    subject: t('arc.mail.code.subject', v),
    text: [
      t('arc.mail.code.lead', { code }),
      '',
      t('arc.mail.code.body', v),
      t('arc.mail.code.link', { url: about.codePage }),
      '',
      t('arc.mail.code.for', { name: about.name }),
      '',
      t('arc.mail.code.ignore'),
    ],
    preheader: t('arc.mail.code.lead', { code }),
    html: html`${codePanel(look, t('arc.code.label'), code)}
${para(t('arc.mail.code.body', v))}
${button(look, about.codePage, t('arc.mail.code.button'))}
${para(h('arc.mail.code.for', { name: html`<bdi>${about.name}</bdi>` }), QUIET)}
${para(t('arc.mail.code.ignore'), `margin:0;font-size:14.5px;line-height:1.6;color:${C.muted};`)}`,
  });
}

export function arcReadyEmail(config: Config, ctx: ArcMailContext, copyUrl: string): RenderedEmail {
  // email-kind: arc-ready
  const { t } = strings(ctx.lang);
  const v = { title: ctx.title, author: ctx.author };
  const copy = copyLines(ctx, copyUrl);
  return renderArcEmail(config, ctx, {
    subject: t('arc.mail.ready.subject', v),
    text: [t('arc.mail.ready.lead', v), '', ...copy.text],
    preheader: t('arc.mail.ready.lead', v),
    html: html`${para(t('arc.mail.ready.lead', v), LEAD)}
${copy.html}`,
  });
}

export function arcPendingEmail(config: Config, ctx: ArcMailContext): RenderedEmail {
  // email-kind: arc-pending
  const { t } = strings(ctx.lang);
  const v = { title: ctx.title, author: ctx.author };
  return renderArcEmail(config, ctx, {
    subject: t('arc.mail.pending.subject', v),
    text: [t('arc.mail.pending.lead', v), '', t('arc.mail.pending.body', v)],
    preheader: t('arc.mail.pending.lead', v),
    html: html`${para(t('arc.mail.pending.lead', v), LEAD)}
${para(t('arc.mail.pending.body', v), `margin:0;font-size:16px;line-height:1.6;color:${C.ink};`)}`,
  });
}

export function arcApprovedEmail(config: Config, ctx: ArcMailContext, copyUrl: string): RenderedEmail {
  // email-kind: arc-approved
  const { t } = strings(ctx.lang);
  const v = { title: ctx.title, author: ctx.author };
  const copy = copyLines(ctx, copyUrl);
  return renderArcEmail(config, ctx, {
    subject: t('arc.mail.approved.subject', v),
    text: [t('arc.mail.approved.lead', v), '', ...copy.text],
    preheader: t('arc.mail.approved.lead', v),
    html: html`${para(t('arc.mail.approved.lead', v), LEAD)}
${copy.html}`,
  });
}

export function arcDeclinedEmail(config: Config, ctx: ArcMailContext): RenderedEmail {
  // email-kind: arc-declined
  const { t } = strings(ctx.lang);
  const v = { title: ctx.title, author: ctx.author };
  return renderArcEmail(config, ctx, {
    subject: t('arc.mail.declined.subject', v),
    text: [t('arc.mail.declined.lead', v), '', t('arc.mail.declined.body', v)],
    preheader: t('arc.mail.declined.lead', v),
    html: html`${para(t('arc.mail.declined.lead', v), LEAD)}
${para(t('arc.mail.declined.body', v), `margin:0;font-size:16px;line-height:1.6;color:${C.ink};`)}`,
  });
}

/* ------------------------------------------------------------------ */
/* The author's email                                                  */

/** To the author (account mail, English like every account email): readers
 *  are waiting for approval. Wording: Task 2's, V's to change. Drawn in the
 *  house style with the account footer (why, who sent it, "Your account");
 *  the plain text ends exactly as every account email does
 *  (src/email/layout.ts accountFooter). The HTML links the studio with a
 *  button and "Beuk" instead of showing their URLs. */
export function arcAuthorWaitingEmail(config: Config, title: string, waiting: number): RenderedEmail {
  // email-kind: arc-author-waiting
  const who = waiting === 1 ? '1 reader is' : `${waiting} readers are`;
  const studio = `${config.appBaseUrl}/studio/`;
  const subject = `${waiting === 1 ? 'A reader is' : 'Readers are'} waiting for your approval: ${title}`;
  const foot = accountFooter(config, 'you run an advance-copy campaign for this book in which you approve each reader');
  const text = [
    `${who} waiting for your approval for an advance copy of ${title}.`,
    '',
    `Open the book in the studio to approve or decline each one: ${studio}`,
    '',
    'Beuk sends this email at most once a day.',
    ...foot.text,
  ].join('\n');
  const look = lookOf('en');
  const linkStyle = `color:${C.teal};text-decoration:underline;`;
  const sender = config.mailFrom
    ? html`Sent by <a href="${config.appBaseUrl}" style="${linkStyle}">Beuk</a> from ${config.mailFrom}.`
    : html`Sent by <a href="${config.appBaseUrl}" style="${linkStyle}">Beuk</a>.`;
  const logo = logoParts();
  const doc = houseHtml(
    {
      look,
      subject,
      preheader: `${who} waiting for your approval for an advance copy of ${title}.`,
      kicker: 'Advance copies',
      title,
      byline: null,
      body: html`${para(`${who} waiting for your approval for an advance copy of ${title}.`, LEAD)}
${para('Open the book in the studio to approve or decline each one.')}
${button(look, studio, 'Open the studio')}
${para('Beuk sends this email at most once a day.', `margin:0;font-size:14.5px;line-height:1.6;color:${C.muted};`)}`,
      footer: html`  <p style="${FOOT}">${foot.why}</p>
  <p style="${FOOT}">${sender}</p>
  <p style="margin:10px 0 0;font-size:12.5px;line-height:1.7;color:${C.muted};"><a href="${accountUrl(config)}" style="${linkStyle}">Your account</a></p>`,
      watermark: arcWatermarkUrl(config),
    },
    logo.length > 0,
  );
  return { subject, text, html: doc, attachments: logo };
}
