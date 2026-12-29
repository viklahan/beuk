import type { Config } from '../config.js';
import { humanDate } from '../help/render-util.js';
import { escAttr, escText, htmlLangAttrs, t, tText } from '../i18n/server.js';
import { portalChrome } from '../account/page.js';
import { MARK } from '../school/render.js';
import { assetHref } from '../warmth/asset-href.js';
import { escapeHtml as esc } from '../warmth/markdown.js';
import { SITE_ICON_HTML } from '../warmth/pages.js';
import type { AccessRow, DoorState, Visitor } from './door.js';

/**
 * The invitation page: what anyone outside sees while Beuk is invite-only,
 * at whatever address they asked for (so signing in brings them to it). The
 * same page, with other words, stands at /blog while the blog is private.
 * And /account/access, the owner's page with the switches and the list.
 *
 * The words are src/i18n/site/door.json.
 */

export const DOOR_FEATURES = ['door', 'site'] as const;
export const ACCESS_FEATURES = ['door', 'site', 'account'] as const;

/** Words for a script. Data, not code; "<" is escaped so no word can close the element. */
const wordsJson = (lang: string, keys: Record<string, string>): string =>
  JSON.stringify(Object.fromEntries(Object.entries(keys).map(([k, key]) => [k, t(lang, key)]))).replace(/</g, '\\u003c');

export interface DoorPageOpts {
  visitor: Visitor | null;
  reason: 'door' | 'blog';
  lang?: string;
}

export function doorPage(config: Config, opts: DoorPageOpts): string {
  const lang = opts.lang ?? 'en';
  const s = (key: string) => escText(t(lang, key));
  const { visitor, reason } = opts;
  const blog = reason === 'blog';
  const title = `${t(lang, blog ? 'door.blog.title' : 'door.title')} — Beuk`;
  const email = visitor ? { email: visitor.email } : {};
  const field = (id: string, name: string, type: string, label: string, more: string) =>
    `<label for="${id}">${s(label)}</label>
              <input id="${id}" name="${name}" type="${type}" ${more} required />`;
  const signOut = `<button type="button" class="door-link" data-sign-out>${s('door.signOut')}</button>`;

  let card: string;
  if (visitor && blog) {
    card = `<section class="door-view">
              <p>${tText(lang, 'door.blog.signedIn', email, esc)}</p>
              <p class="door-acts"><a class="btn" href="/">${s('door.blog.back')}</a></p>
              <p class="door-more">${signOut}</p>
            </section>`;
  } else if (visitor?.refusal === 'unconfirmed') {
    card = `<section class="door-view" data-unconfirmed>
              <h2>${s('door.unconfirmed.heading')}</h2>
              <p>${tText(lang, 'door.unconfirmed.body', email, esc)}</p>
              <p class="door-acts"><button type="button" class="btn" data-go>${s('door.unconfirmed.done')}</button></p>
              <p class="door-more"><button type="button" class="door-link" data-resend>${s('door.unconfirmed.again')}</button>${signOut}</p>
            </section>`;
  } else if (visitor) {
    card = `<section class="door-view" data-outside>
              <h2>${s('door.outside.heading')}</h2>
              <p>${tText(lang, 'door.outside.body', email, esc)}</p>
              <p>${s('door.outside.yours')}</p>
              <p class="door-acts"><a class="btn" href="/account">${s('door.outside.account')}</a></p>
              <p class="door-more">${signOut}</p>
            </section>`;
  } else {
    const signUp = blog
      ? ''
      : `
            <form class="door-view" data-view="signup" novalidate hidden>
              <h2>${s('door.signUp.heading')}</h2>
              <p>${s('door.signUp.body')}</p>
              ${field('up-email', 'email', 'email', 'door.email', 'autocomplete="email" maxlength="254"')}
              ${field('up-password', 'password', 'password', 'door.signUp.password', 'autocomplete="new-password" minlength="8"')}
              <p class="door-acts"><button class="btn" type="submit">${s('door.signUp.submit')}</button></p>
              <p class="door-more"><button type="button" class="door-link" data-show="signin">${s('door.toSignIn')}</button></p>
            </form>`;
    card = `<form class="door-view" data-view="signin" novalidate>
              <h2>${s(blog ? 'door.blog.signInHeading' : 'door.signIn.heading')}</h2>
              ${field('in-email', 'email', 'email', 'door.email', 'autocomplete="username" maxlength="254"')}
              ${field('in-password', 'password', 'password', 'door.password', 'autocomplete="current-password"')}
              <p class="door-acts"><button class="btn" type="submit">${s('door.signIn.submit')}</button></p>
              <p class="door-more">${blog ? '' : `<button type="button" class="door-link" data-show="signup">${s('door.toSignUp')}</button>`}<button type="button" class="door-link" data-show="forgot">${s('door.signIn.forgot')}</button></p>
            </form>${signUp}
            <form class="door-view" data-view="code" novalidate hidden>
              <h2>${s('door.code.heading')}</h2>
              <p>${s('door.code.body')}</p>
              ${field('code', 'code', 'text', 'door.code.label', 'autocomplete="one-time-code" autocapitalize="off" spellcheck="false" maxlength="32"')}
              <p class="door-acts"><button class="btn" type="submit">${s('door.code.submit')}</button></p>
              <p class="door-more"><button type="button" class="door-link" data-show="signin">${s('door.toSignIn')}</button></p>
            </form>
            <form class="door-view" data-view="forgot" novalidate hidden>
              <h2>${s('door.forgot.heading')}</h2>
              <p>${s('door.forgot.body')}</p>
              ${field('fp-email', 'email', 'email', 'door.email', 'autocomplete="email" maxlength="254"')}
              <p class="door-acts"><button class="btn" type="submit">${s('door.forgot.submit')}</button></p>
              <p class="door-more"><button type="button" class="door-link" data-show="signin">${s('door.toSignIn')}</button></p>
            </form>`;
  }
  const words = wordsJson(lang, {
    busy: 'door.busy',
    offline: 'door.offline',
    failed: 'door.failed',
    wrong: 'door.wrong',
    wrongCode: 'door.wrongCode',
    expired: 'door.expired',
    notInvited: 'door.notInvited',
    already: 'door.already',
    resetSent: 'door.forgot.sent',
    resetNoMail: 'door.forgot.noMail',
    linkSent: 'door.unconfirmed.sent',
    linkNotSent: 'door.unconfirmed.notSent',
  });
  const contact = config.supportEmail ? `<p class="micro">${t(lang, 'door.contactHtml', { email: esc(config.supportEmail) })}</p>` : '';
  return `<!doctype html>
<html ${htmlLangAttrs(lang)}>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <meta name="color-scheme" content="light" />
    <title>${esc(title)}</title>
    <meta name="description" content="${escAttr(t(lang, 'door.description'))}" />
    ${SITE_ICON_HTML}
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="Beuk" />
    <meta property="og:title" content="${esc(title)}" />
    <meta property="og:description" content="${escAttr(t(lang, 'door.description'))}" />
    <link rel="stylesheet" href="/assets/fonts/fonts-site.css" />
    <link rel="stylesheet" href="${assetHref('/site/site.css')}" />
    <link rel="stylesheet" href="${assetHref('/site/door.css')}" />
  </head>
  <body class="door">
    <header class="topbar">
      <div class="topbar-in">
        <span class="lockup">
          ${MARK}
          <span><span class="word">beuk</span><span class="sub">beuk.studio</span></span>
          <span class="tagline">${s('site.shell.tagline')}</span>
        </span>
      </div>
    </header>
    <main class="wrap door-main">
      <div class="door-say">
        <h1>${s(blog ? 'door.blog.heading' : 'door.heading')}</h1>
        <p class="lede">${s(blog ? 'door.blog.lede' : 'door.lede')}</p>
        <div class="door-card">
            ${card}
            <p class="door-msg" role="status" aria-live="polite"></p>
        </div>
        ${blog ? '' : `<p class="micro">${s('door.readers')}</p>`}${contact}
      </div>
      <img class="door-pic" src="/site/lantern-coast.webp" width="800" height="1200" alt="${escAttr(t(lang, 'door.picture'))}" />
    </main>
    <footer>
      <div class="wrap door-foot">
        <nav aria-label="${escAttr(t(lang, 'door.footAria'))}"><a href="/privacy">${s('site.link.privacy')}</a><a href="/terms">${s('site.link.terms')}</a></nav>
      </div>
    </footer>
    <script type="application/json" id="door-words">${words}</script>
    <script src="${assetHref('/account/door.js')}" defer></script>
  </body>
</html>
`;
}

/* ------------------------------------------------ the owner's page */

/** One person on the list. client/account/access.js replaces the whole list with these after each change. */
export function accessRowsHtml(rows: readonly AccessRow[], lang = 'en'): string {
  return rows
    .map((r) => {
      const about = [t(lang, r.admin ? 'door.access.row.owner' : !r.hasAccount ? 'door.access.row.noAccount' : r.confirmed ? 'door.access.row.account' : 'door.access.row.unconfirmed')];
      if (r.invitedAt) about.push(t(lang, 'door.access.row.invited', { date: humanDate(r.invitedAt.slice(0, 10)) }));
      const remove = r.admin
        ? ''
        : `<button type="button" class="linkish" data-remove="${esc(r.email)}" aria-label="${escAttr(t(lang, 'door.access.remove.aria', { email: r.email }))}">${escText(t(lang, 'door.access.remove'))}</button>`;
      return `<li><span><span class="item-title">${esc(r.email)}</span><span class="item-meta">${escText(about.join(' · '))}</span></span>${remove}</li>`;
    })
    .join('\n');
}

/** The lines that change with the switches and the list: the page draws them first, the script replaces them. */
export function accessLines(state: DoorState, rows: readonly AccessRow[], owners: readonly string[], lang = 'en'): { door: string; blog: string; count: string } {
  return {
    door: t(lang, state.inviteOnly ? 'door.access.door.on' : 'door.access.door.off'),
    blog: state.blogPrivate ? t(lang, 'door.access.blog.on', { owners: owners.join(', ') }) : t(lang, 'door.access.blog.off'),
    count: t(lang, 'door.access.list.count', { n: rows.length }),
  };
}

export function accessPage(config: Config, opts: { state: DoorState; rows: readonly AccessRow[]; owners: readonly string[]; lang?: string }): string {
  const lang = opts.lang ?? 'en';
  const s = (key: string) => escText(t(lang, key));
  const lines = accessLines(opts.state, opts.rows, opts.owners, lang);
  const toggle = (name: 'inviteOnly' | 'blogPrivate', label: string, on: boolean, line: string) => `<div class="ai-key-switch">
          <label><input type="checkbox" role="switch" data-switch="${name}"${on ? ' checked' : ''} /> ${s(label)}</label>
          <p data-line="${name}">${escText(line)}</p>
        </div>`;
  const words = wordsJson(lang, {
    saved: 'door.access.saved',
    failed: 'door.access.failed',
    signedOut: 'door.access.signedOut',
    offline: 'door.access.offline',
    added: 'door.access.add.done',
    addedNone: 'door.access.add.none',
    bad: 'door.access.add.bad',
    sure: 'door.access.remove.sure',
    yes: 'door.access.remove.yes',
    no: 'door.access.remove.no',
  });
  const body = `      <h1>${s('door.access.heading')}</h1>
      <p class="lede">${s('door.access.lede')}</p>
      <p class="portal-msg" id="access-msg" role="status" aria-live="polite" hidden></p>
      <section class="portal-card" aria-labelledby="door-h">
        <h2 id="door-h">${s('door.access.door.heading')}</h2>
        ${toggle('inviteOnly', 'door.access.door.label', opts.state.inviteOnly, lines.door)}
        <p class="muted small">${s('door.access.door.open')} <a href="/account/access/preview" target="_blank" rel="noopener">${s('door.access.door.look')}</a></p>
      </section>
      <section class="portal-card" aria-labelledby="list-h">
        <h2 id="list-h">${s('door.access.list.heading')}</h2>
        <form class="portal-form" id="access-add" novalidate>
          <label>${s('door.access.add.label')} <textarea name="emails" rows="3" spellcheck="false" autocapitalize="off" required></textarea></label>
          <button type="submit">${s('door.access.add.submit')}</button>
        </form>
        <p class="muted small">${t(lang, 'door.access.add.noteHtml')}</p>
        <p class="muted" data-line="count">${escText(lines.count)}</p>
        <ul class="portal-list" id="access-list">
${accessRowsHtml(opts.rows, lang)}
        </ul>
      </section>
      <section class="portal-card" aria-labelledby="blog-h">
        <h2 id="blog-h">${s('door.access.blog.heading')}</h2>
        ${toggle('blogPrivate', 'door.access.blog.label', opts.state.blogPrivate, lines.blog)}
      </section>
      <script type="application/json" id="access-words">${words}</script>
      <script src="${assetHref('/account/access.js')}" defer></script>`;
  return portalChrome(config, t(lang, 'door.access.title'), body, { signedIn: true, lang });
}
