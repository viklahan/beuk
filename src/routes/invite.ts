import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import { portalChrome } from '../account/page.js';
import { readCookie, SESSION_COOKIE, sessionUser } from '../auth.js';
import type { Config } from '../config.js';
import type { Db } from '../db.js';
import type { Door } from '../door/door.js';
import type { Mailer } from '../mailer.js';
import { isAdmin, requireAdmin } from '../housekeeping/admin.js';
import { firstNameOf, inviteEmail, inviteHtml } from '../email/invite.js';
import { escText, pickLang, t, tText } from '../i18n/server.js';
import { escapeHtml as esc } from '../email/layout.js';
import { assetHref } from '../warmth/asset-href.js';
import { clientDir } from '../warmth/pages.js';

/**
 * Owner-only invite sender. Admin is granted only by the CLI on the server.
 * The page tells everyone else why it is closed (sign in, or which account
 * this is); the API under it stays a plain 404 to them, so nobody but an
 * admin can preview or send.
 *
 *   GET  /account/invite       the form, with the email beside it
 *   GET  /account/invite.js    its script (client/account/invite.js)
 *   GET  /api/invite/preview   the email rendered for the browser (URL logo)
 *   POST /api/invite/preview   the same, for the page's live preview
 *   POST /api/invite           send one personalised invite via the mailer
 *
 * Sending goes through the app's configured mailer, which in production is
 * the owner's own Gmail (SMTP_URL). Sending one puts the address on the
 * access list (src/door/door.ts), so whoever is invited can come in while
 * Beuk is invite-only; the note itself is kept nowhere.
 *
 * The page's words are src/i18n/site/invite.json; the email's, email-invite.json.
 * The page picks its language like every server page (pickLang); the preview
 * and the send stay English until a language is chosen for the email itself.
 */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The features (src/i18n/site/) the invite page reads. */
export const INVITE_PAGE_FEATURES = ['site', 'invite', 'email-invite'] as const;

/** The longest personal note, in characters. The form stops there, so nothing typed is cut off without a word. */
export const NOTE_MAX = 2000;

export interface InvitePageOpts {
  /** The signed-in owner's own address: where "Send it to me first" goes. */
  me: string;
  /** What the mailer says of itself: who invites come from, and whether any can go. */
  mail: { configured: boolean; from: string | null };
  lang?: string;
}

/** The form, with the email itself beside it (client/account/invite.js keeps the two in step). */
export function invitePage(config: Config, opts: InvitePageOpts): string {
  const lang = opts.lang ?? 'en';
  // The words the script says. Data, not code; "<" is escaped so no word can close the element.
  const words = JSON.stringify({
    addName: t(lang, 'invite.page.addName'),
    addEmail: t(lang, 'invite.page.addEmail'),
    sending: t(lang, 'invite.page.sending'),
    sent: t(lang, 'invite.page.sent'),
    sentToMe: t(lang, 'invite.page.sentToMe'),
    notSent: t(lang, 'invite.page.notSent'),
    offline: t(lang, 'invite.page.offline'),
    signedOut: t(lang, 'invite.page.signedOut'),
    previewFailed: t(lang, 'invite.page.previewFailed'),
  }).replace(/</g, '\\u003c');
  const off = opts.mail.configured ? '' : ' disabled';
  const mailLine = opts.mail.configured
    ? ''
    : `
      <div class="note-line" data-mail-off><p>${escText(t(lang, 'invite.page.mailOff'))}</p></div>`;
  const body = `      <p class="kicker">${escText(t(lang, 'invite.page.kicker'))}</p>
      <h1>${escText(t(lang, 'invite.page.heading'))}</h1>
      <p class="lede">${escText(t(lang, 'invite.page.sub'))}</p>${mailLine}
      <div class="invite-desk">
        <div>
          <form class="portal-card portal-form invite-form" id="invite-form" autocomplete="off" novalidate>
            <label>${escText(t(lang, 'invite.page.name'))} <input name="name" type="text" maxlength="200" placeholder="${esc(t(lang, 'invite.page.namePlaceholder'))}" required /></label>
            <label>${escText(t(lang, 'invite.page.email'))} <input name="email" type="email" maxlength="320" spellcheck="false" autocapitalize="off" placeholder="${esc(t(lang, 'invite.page.emailPlaceholder'))}" required /></label>
            <label>${escText(t(lang, 'invite.page.message'))} <textarea name="message" rows="5" maxlength="${NOTE_MAX}" placeholder="${esc(t(lang, 'invite.page.messagePlaceholder'))}"></textarea></label>
            <div class="portal-actions">
              <button type="submit" data-send${off}>${escText(t(lang, 'invite.page.send'))}</button>
              <button type="button" class="quiet" data-send-me${off}>${escText(t(lang, 'invite.page.sendMe'))}</button>
            </div>
            <p class="invite-msg" id="invite-msg" role="status" aria-live="polite"></p>
            <p class="muted small">${tText(lang, 'invite.page.sendMeNote', { email: opts.me }, esc)}</p>
          </form>
          <section class="portal-card" id="invite-sent" aria-labelledby="invite-sent-h" hidden>
            <h2 id="invite-sent-h">${escText(t(lang, 'invite.page.sentHeading'))}</h2>
            <ul class="portal-list"></ul>
            <p class="muted small">${escText(t(lang, 'invite.page.sentNote'))}</p>
          </section>
        </div>
        <section class="invite-preview" aria-label="${esc(t(lang, 'invite.page.previewTitle'))}">
          <dl>${opts.mail.from ? `
            <dt>${escText(t(lang, 'invite.page.from'))}</dt><dd>${esc(opts.mail.from)}</dd>` : ''}
            <dt>${escText(t(lang, 'invite.page.subject'))}</dt><dd>${escText(t(lang, 'email.invite.subject'))}</dd>
          </dl>
          <iframe id="invite-preview" title="${esc(t(lang, 'invite.page.previewTitle'))}" sandbox="allow-same-origin"></iframe>
        </section>
      </div>
      <script type="application/json" id="invite-words">${words}</script>
      <script src="${assetHref('/account/invite.js')}" defer></script>`;
  return portalChrome(config, t(lang, 'invite.page.title'), body, { signedIn: true, wide: true, lang });
}

/** What anyone but the owner gets: signed out, the way to sign in and come back; signed in without admin, which account
 *  this is, because the owner on the wrong account used to see only {"error":"not found"} (V, 2026-12-26). */
export function inviteClosedPage(config: Config, email: string | null, lang = 'en', page: 'invite' | 'access' = 'invite'): string {
  const title = page === 'access' ? 'access.title' : 'invite.page.title';
  const body = email === null
    ? `      <h1>${escText(t(lang, 'invite.closed.signInHeading'))}</h1>
      <p class="lede">${escText(t(lang, 'invite.closed.signInBody'))}</p>
      <p class="portal-actions"><a class="portal-button" href="/studio?signin&amp;then=${page}">${escText(t(lang, 'invite.closed.signIn'))}</a></p>`
    : `      <h1>${escText(t(lang, 'invite.closed.ownerHeading'))}</h1>
      <p class="lede">${tText(lang, 'invite.closed.ownerBody', { email }, esc)}</p>
      <p class="portal-actions"><a class="portal-button" href="/account">${escText(t(lang, 'invite.closed.account'))}</a></p>`;
  return portalChrome(config, t(lang, title), body, { signedIn: email !== null, lang });
}

export function inviteRoutes(db: Db, config: Config, mailer: Mailer, door: Door): { pages: Router; api: Router } {
  const pages = Router();
  pages.get('/account/invite.js', async (_req, res, next) => {
    try {
      const body = await readFile(path.join(clientDir(), 'account', 'invite.js'), 'utf8');
      res.setHeader('Cache-Control', 'no-cache');
      return res.type('application/javascript').send(body);
    } catch (err) {
      return next(err);
    }
  });
  pages.get('/account/invite', async (req, res, next) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Referrer-Policy', 'no-referrer');
      res.setHeader('X-Robots-Tag', 'noindex');
      const { lang } = pickLang(req, res, INVITE_PAGE_FEATURES, { secure: config.cookieSecure });
      const token = readCookie(req, SESSION_COOKIE);
      const user = token ? await sessionUser(db, token) : null;
      if (!user) return res.status(401).type('html').send(inviteClosedPage(config, null, lang));
      if (!(await isAdmin(db, user.id))) return res.status(403).type('html').send(inviteClosedPage(config, user.email, lang));
      const mail = mailer.status();
      return res.type('html').send(invitePage(config, { me: user.email, mail: { configured: mail.configured, from: mail.from ?? null }, lang }));
    } catch (err) {
      return next(err);
    }
  });

  const api = Router();
  api.use(requireAdmin(db));

  // The email rendered for the browser: the logo is a URL here, because a
  // cid: image only resolves inside an email.
  api.get('/preview', (req, res) => {
    const name = firstNameOf(String(req.query.name ?? ''));
    const message = String(req.query.message ?? '').slice(0, NOTE_MAX);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex');
    return res.type('html').send(inviteHtml(config, name, '/assets/icon-192.png', message));
  });

  // The same for the page's live preview: a POST, so a long note never outgrows an address.
  api.post('/preview', (req, res) => {
    const body = (req.body ?? {}) as { name?: unknown; message?: unknown };
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ html: inviteHtml(config, firstNameOf(String(body.name ?? '')), '/assets/icon-192.png', String(body.message ?? '').slice(0, NOTE_MAX)) });
  });

  // Send one personalised invite through the mailer (the owner's Gmail in prod).
  api.post('/', async (req, res, next) => {
    try {
      const name = String((req.body as { name?: unknown })?.name ?? '').trim();
      // toMe: the owner's own copy, to read in a real inbox first. The address is the session's, never the form's.
      const toMe = (req.body as { toMe?: unknown })?.toMe === true;
      const email = toMe ? req.user!.email : String((req.body as { email?: unknown })?.email ?? '').trim().toLowerCase();
      const message = String((req.body as { message?: unknown })?.message ?? '').slice(0, NOTE_MAX);
      if (!name) return res.status(400).json({ error: 'A name is required.' });
      if (!EMAIL_RE.test(email)) return res.status(400).json({ error: 'A valid email address is required.' });
      // On the list before the email leaves: nobody is ever invited to a door that will not open.
      const newlyListed = toMe ? false : await door.add(email, 'invite');
      const msg = await inviteEmail(config, name, message);
      // email-kind: invite
      const result = await mailer.send({
        to: email,
        subject: msg.subject,
        text: msg.text,
        html: msg.html,
        attachments: msg.attachments,
      });
      if (!result.delivered) {
        if (newlyListed) await door.remove(email);
        return res.status(502).json({ error: `Not sent: ${result.reason}` });
      }
      if (!toMe) await door.markInvited(email);
      return res.json({ ok: true, sent: email });
    } catch (err) {
      return next(err);
    }
  });

  return { pages, api };
}
