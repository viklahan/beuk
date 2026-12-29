import { PAUSABLE_FEATURES } from '../access.js';
import type { Config } from '../config.js';
import type { TwoStepStatus } from '../twostep/store.js';
import { humanDate, humanDateTimeUtc } from '../help/render-util.js';
import { escAttr, escText, htmlLangAttrs, t, tText } from '../i18n/server.js';
import { assetHref } from '../warmth/asset-href.js';
import { escapeHtml as esc } from '../warmth/markdown.js';
import { BRAND_SUBLINE, SITE_HOME_HREF, SITE_ICON_HTML, footVersionHtml, siteNavHtml, siteFootLinksHtml } from '../warmth/pages.js';
import type { AccountOverview } from './data.js';
import type { AccountPlan } from './plan.js';

/**
 * The account page, /account — "your typesetting portal". Server-
 * rendered in the Paper style of the Help and warmth pages
 * (client/help/warmth.css) plus client/account/account.css. Everything
 * is readable with JavaScript off; client/account/account.js only sends
 * the forms (change email/password, sign out everywhere, resend the
 * confirmation link, delete) to the JSON API and says what happened.
 *
 * Its words are src/i18n/site/account.json (and the site chrome's,
 * site.json); `lang` picks the language (src/i18n/server.ts, pickLang).
 */

/** The features (src/i18n/site/) these pages read. */
export const ACCOUNT_FEATURES = ['site', 'account'] as const;

/** The phrase the delete form asks for. The server compares it (src/routes/account.ts), so it stays English in every language. */
export const DELETE_PHRASE = 'delete my account';

const FORMAT_KEYS: Record<string, string> = {
  epub: 'account.format.epub',
  markdown: 'account.format.markdown',
  html: 'account.format.html',
  'print-html': 'account.format.print',
  docx: 'account.format.docx',
  pdfx: 'account.format.pdfx',
};

function bytes(lang: string, n: number): string {
  if (n < 1024) return t(lang, 'account.size.b', { n: `${n}` });
  if (n < 1024 * 1024) return t(lang, 'account.size.kb', { n: (n / 1024).toFixed(0) });
  return t(lang, 'account.size.mb', { n: (n / (1024 * 1024)).toFixed(1) });
}

const num = (n: number) => n.toLocaleString('en-US');
/** A count line: the plural form chosen by the number, the number written as the page always wrote it. */
const counted = (lang: string, key: string, n: number, more: Record<string, string> = {}) => tText(lang, key, { count: n, n: num(n), ...more }, esc);

/** The rows a long list shows before the rest folds away (V, 2026-12-09: the shelf made this page "a whole scrolling of more scrolling"). */
const LIST_SHOWN = 3;
/** A list, newest first: past one row more than LIST_SHOWN, the rest wait under "N more". A <details>, so it opens with JavaScript off too. */
function foldedList(rows: string[], more: (n: number) => string): string {
  const list = (some: string[]) => `<ul class="portal-list">\n${some.join('\n')}\n        </ul>`;
  if (rows.length <= LIST_SHOWN + 1) return list(rows);
  const rest = rows.slice(LIST_SHOWN);
  return `${list(rows.slice(0, LIST_SHOWN))}
        <details class="portal-more" data-more><summary>${more(rest.length)}</summary>
        ${list(rest)}
        </details>`;
}

export function portalChrome(config: Config, title: string, body: string, opts: { signedIn: boolean; script?: boolean; aiKey?: boolean; wide?: boolean; lang?: string }): string {
  const lang = opts.lang ?? 'en';
  return `<!doctype html>
<html ${htmlLangAttrs(lang)}>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex" />
    <meta name="referrer" content="no-referrer" />
    <title>${esc(title)} — Beuk</title>
    ${SITE_ICON_HTML}
    <link rel="preload" href="/assets/fonts/literata/literata-latin-normal-400_500_600_700.woff2" as="font" type="font/woff2" crossorigin />
    <link rel="stylesheet" href="/assets/fonts/fonts.css" />
    <link rel="stylesheet" href="/assets/fonts/fonts-help.css" />
    <link rel="stylesheet" href="${assetHref('/help/warmth.css')}" />
    <link rel="stylesheet" href="${assetHref('/account/account.css')}" />
  </head>
  <body${opts.wide ? ' class="portal-wide"' : ''}>
    <header class="site-head">
      <a class="wordmark" href="${SITE_HOME_HREF}">beuk</a>
      <span class="subbrand">${esc(BRAND_SUBLINE)}</span>
      <nav class="site-nav" aria-label="${escAttr(t(lang, 'site.navAria'))}">
        ${siteNavHtml({ signedIn: opts.signedIn, current: '/account', lang })}
      </nav>
    </header>
    <main class="page portal">
${body}
    </main>
    <footer class="site-foot">
      <p class="foot-note">${esc(t(lang, 'site.brandFootnote'))}</p>
      <p class="foot-links">${supportFootLink(config)}${siteFootLinksHtml(lang)}${footVersionHtml()}</p>
    </footer>
    ${opts.script ? `<script src="${assetHref('/account/account.js')}" defer></script>` : ''}${opts.aiKey ? `\n    <script src="${assetHref('/account/ai-key.js')}" defer></script>` : ''}
  </body>
</html>
`;
}

/** The support address in the footer, as Help's footer has it. Nothing
 *  at all while SUPPORT_EMAIL is unset: no empty mailto, no promise. */
function supportFootLink(config: Config): string {
  if (!config.supportEmail) return '';
  return `<a href="mailto:${esc(config.supportEmail)}" data-support-email>${esc(config.supportEmail)}</a> · `;
}

/** The account page's Help card: Help always; the address only when set. */
export function helpSection(config: Config, lang = 'en'): string {
  const write = config.supportEmail ? ` ${t(lang, 'account.help.writeHtml', { email: esc(config.supportEmail) })}` : '';
  return `<section class="portal-card" id="help" aria-labelledby="help-h">
        <h2 id="help-h">${escText(t(lang, 'account.help.heading'))}</h2>
        <p>${t(lang, 'account.help.bodyHtml')}${write}</p>
      </section>`;
}

/** The owner's own card on the account page: the way to the invite page, which nothing else links to. Admins only. */
const ownerSection = (lang: string) => `

      <section class="portal-card" id="owner" aria-labelledby="owner-h">
        <h2 id="owner-h">${escText(t(lang, 'account.owner.heading'))}</h2>
        <p><a href="/account/invite">${escText(t(lang, 'account.owner.invite'))}</a></p>
        <p><a href="/account/access">${escText(t(lang, 'account.owner.access'))}</a></p>
      </section>`;

export function signedOutPage(config: Config, lang = 'en'): string {
  const body = `      <p class="kicker">${escText(t(lang, 'account.kicker'))}</p>
      <h1>${escText(t(lang, 'account.heading'))}</h1>
      <p class="lede">${escText(t(lang, 'account.signedOut.lede'))}</p>
      <p class="portal-actions">
        <a class="portal-button" href="/studio?signin">${escText(t(lang, 'account.signedOut.signIn'))}</a>
        <a class="portal-button quiet" href="/studio?signup">${escText(t(lang, 'account.signedOut.create'))}</a>
      </p>
      <p class="muted">${escText(t(lang, 'account.signedOut.why'))}</p>`;
  return portalChrome(config, t(lang, 'account.heading'), body, { signedIn: false, aiKey: config.arisEnabled, lang });
}

/** What pauses after the trial, and what never does (src/access.ts): account.plan.pausedList and .alwaysOpen. */
function planSection(lang: string, plan: AccountPlan, billingReturn: 'success' | 'cancelled' | null): string {
  const s = plan.subscription;
  const lines: string[] = [];
  const upgrade = `<button class="portal-button" type="button" data-action="upgrade">${escText(t(lang, 'account.plan.choose'))}</button>`;
  const manage = `<button class="portal-button quiet" type="button" data-action="manage">${escText(t(lang, 'account.plan.manage'))}</button>`;
  const buttons: string[] = [];
  const price = plan.priceLabel ? ` ${tText(lang, 'account.plan.price', { price: plan.priceLabel }, esc)}` : '';
  const paused = t(lang, 'account.plan.pausedList');
  const open = t(lang, 'account.plan.alwaysOpen');

  if (!plan.billingConfigured) {
    // Billing off: no trial, no price, nothing paused (as before).
    if (s.status !== 'none') {
      lines.push(`<p>${t(lang, 'account.plan.stripeSaysHtml', { label: s.label ? esc(s.label) : escText(t(lang, 'account.plan.yourSubscription')), status: esc(s.status) })}</p>`);
    }
    lines.push(`<p>${escText(t(lang, 'account.plan.notOn'))}</p>`);
  } else {
    if (billingReturn === 'success') {
      lines.push(`<p class="note-line" data-billing-return="success">${escText(t(lang, 'account.plan.returnSuccess'))}</p>`);
    } else if (billingReturn === 'cancelled') {
      lines.push(`<p class="muted" data-billing-return="cancelled">${escText(t(lang, 'account.plan.returnCancelled'))}</p>`);
    }
    switch (plan.access) {
      case 'subscribed': {
        const label = s.label ? esc(s.label) : escText(t(lang, 'account.plan.yourPlan'));
        lines.push(`<p>${t(lang, s.status === 'trialing' ? 'account.plan.activeTrialingHtml' : 'account.plan.activeHtml', { label })}</p>`);
        if (s.renewsAt) {
          lines.push(`<p class="muted">${tText(lang, s.cancelAtPeriodEnd ? 'account.plan.endsOn' : 'account.plan.renewsOn', { date: humanDate(s.renewsAt) }, esc)}</p>`);
        }
        break;
      }
      case 'grace':
        lines.push(
          `<p class="note-line" data-plan-notice="past-due">${tText(lang, 'account.plan.grace', { date: humanDate(s.graceEndsAt!) }, esc)}</p>`,
        );
        break;
      case 'trial':
        if (plan.trial) {
          const left = plan.trial.daysLeft;
          lines.push(
            `<p>${tText(lang, 'account.plan.trialRuns', { date: humanDate(plan.trial.endsAt), count: left, n: left }, esc)}${price}</p>`,
          );
          lines.push(
            `<p class="muted">${tText(lang, 'account.plan.afterTrial', { paused, open })}${plan.firstChargeWaits ? ` ${escText(t(lang, 'account.plan.firstChargeWaits'))}` : ''}</p>`,
          );
        }
        break;
      case 'paused':
        lines.push(
          `<p class="note-line" data-plan-notice="paused">${plan.trial ? tText(lang, 'account.plan.trialEnded', { date: humanDate(plan.trial.endsAt) }, esc) : escText(t(lang, 'account.plan.noPlan'))}${s.status !== 'none' ? ` ${tText(lang, 'account.plan.stripeStatus', { status: s.status }, esc)}` : ''} ${tText(lang, 'account.plan.pausedUntil', { paused })}${price}</p>`,
        );
        lines.push(`<p>${tText(lang, 'account.plan.alwaysOpenLine', { open })}</p>`);
        break;
      default:
        break;
    }
    // Choose a plan only when no subscription is still running (a
    // past_due or unpaid one needs the card fixed, not a second plan).
    const running = plan.liveSubscriptions > 0;
    if (!running && plan.access !== 'subscribed') buttons.push(upgrade);
    if (plan.hasBillingAccount) buttons.push(manage);
    if (plan.mode === 'test') lines.push(`<p class="muted">${escText(t(lang, 'account.plan.testMode'))}</p>`);
  }
  if (buttons.length) lines.push(`<p class="portal-actions">${buttons.join(' ')}</p>`);
  lines.push(`<p class="muted">${escText(t(lang, 'account.plan.wordsStay'))}</p>`);
  return `<section class="portal-card" id="plan" aria-labelledby="plan-h" data-plan-status="${esc(s.status)}" data-plan-access="${esc(plan.access)}">
        <h2 id="plan-h">${escText(t(lang, 'account.plan.heading'))}</h2>
        ${lines.join('\n        ')}
      </section>`;
}

export interface PortalPageOpts {
  emailConfigured: boolean;
  /** /account?billing=success|cancelled, back from Stripe Checkout. */
  billingReturn?: 'success' | 'cancelled' | null;
  /** Two-step sign-in for this account (twoStepStatus); off when absent. */
  twoStep?: TwoStepStatus;
  /** The page's language (pickLang); English when absent. */
  lang?: string;
  /** The signed-in writer is Beuk's owner (users.is_admin): the page links the owner's tools. */
  admin?: boolean;
}

/** The recovery codes, shown once: after turning two-step on, and after
 *  "Get new recovery codes". client/account/account.js fills the list. */
const recoveryCodesStep = (lang: string) => `<div class="twostep-step" data-twostep-codes hidden>
            <p>${t(lang, 'account.recovery.introHtml')}</p>
            <ol class="recovery-codes" data-recovery-list></ol>
            <p class="portal-actions">
              <button class="portal-button quiet" type="button" data-recovery-copy>${escText(t(lang, 'account.recovery.copy'))}</button>
              <button class="portal-button quiet" type="button" data-recovery-download>${escText(t(lang, 'account.recovery.download'))}</button>
            </p>
            <p><button class="portal-button" type="button" data-recovery-done>${escText(t(lang, 'account.recovery.saved'))}</button></p>
          </div>`;

/** "Current password" and its field, as every form here asks for it. */
const currentPasswordLabel = (lang: string) =>
  `<label>${escText(t(lang, 'account.currentPassword'))} <input name="currentPassword" type="password" autocomplete="current-password" required /></label>`;

/** The second-factor fields the off and new-codes forms share. */
const passwordAndCode = (lang: string) => `${currentPasswordLabel(lang)}
              <label>${escText(t(lang, 'account.twoStep.codeLabel'))} <input name="code" type="text" autocomplete="one-time-code" autocapitalize="characters" spellcheck="false" required /></label>`;

/**
 * "Two-step sign-in" inside the Password and sign-in card. Off: the start
 * button and the steps account.js walks through (password, then the QR
 * code, the key and the 6-digit code, then the recovery codes). Day 22
 * unpaid: the pause note instead (twoStep.setup, src/access.ts), the
 * data-plan-access pattern of the Plan card. On: since when, the codes
 * left, and turning it off / new codes, which are never paused.
 */
function twoStepSection(lang: string, config: Config, plan: AccountPlan, ts: TwoStepStatus): string {
  const head = `<h3 id="twostep-h">${escText(t(lang, 'account.twoStep.heading'))}</h3>`;
  if (ts.on) {
    const lost = config.supportEmail
      ? t(lang, 'account.twoStep.lostSupportHtml', { email: esc(config.supportEmail) })
      : escText(t(lang, 'account.twoStep.lost'));
    return `<div class="portal-sub twostep" id="two-step" role="group" aria-labelledby="twostep-h" data-twostep="on">
          ${head}
          <p class="ok-line">${tText(lang, 'account.twoStep.onSince', { date: humanDate(ts.since ?? ''), count: ts.recoveryLeft, n: num(ts.recoveryLeft) }, esc)}</p>
          <p>${escText(t(lang, 'account.twoStep.onHow'))}</p>
          <details class="portal-more" data-twostep-codes-more>
            <summary>${escText(t(lang, 'account.twoStep.newCodes'))}</summary>
            <form class="portal-form" data-form="twostep-codes" novalidate>
              ${passwordAndCode(lang)}
              <button type="submit">${escText(t(lang, 'account.twoStep.newCodes'))}</button>
              <p class="muted small">${escText(t(lang, 'account.twoStep.newCodesNote'))}</p>
            </form>
          </details>
          ${recoveryCodesStep(lang)}
          <details class="portal-more">
            <summary>${escText(t(lang, 'account.twoStep.turnOff'))}</summary>
            <form class="portal-form" data-form="twostep-off" novalidate>
              ${passwordAndCode(lang)}
              <button type="submit">${escText(t(lang, 'account.twoStep.turnOff'))}</button>
              <p class="muted small">${escText(t(lang, 'account.twoStep.turnOffNote'))}</p>
            </form>
          </details>
          <p class="muted small" data-twostep-lost>${lost}</p>
        </div>`;
  }
  const intro = `<p>${escText(t(lang, 'account.twoStep.intro'))}</p>`;
  if (plan.access === 'paused') {
    return `<div class="portal-sub twostep" id="two-step" role="group" aria-labelledby="twostep-h" data-twostep="paused" data-plan-access="paused">
          ${head}
          ${intro}
          <p class="note-line" data-twostep-paused>${tText(lang, 'account.twoStep.paused', { feature: PAUSABLE_FEATURES['twoStep.setup'] }, esc)}</p>
        </div>`;
  }
  const cancel = escText(t(lang, 'account.twoStep.cancel'));
  return `<div class="portal-sub twostep" id="two-step" role="group" aria-labelledby="twostep-h" data-twostep="off">
          ${head}
          ${intro}
          <p data-twostep-begin><button class="portal-button" type="button" data-action="twostep-begin">${escText(t(lang, 'account.twoStep.turnOn'))}</button></p>
          <form class="portal-form twostep-step" data-form="twostep-start" novalidate hidden>
            ${currentPasswordLabel(lang)}
            <p class="portal-actions"><button type="submit">${escText(t(lang, 'account.twoStep.continue'))}</button> <button class="linkish" type="button" data-twostep-cancel>${cancel}</button></p>
          </form>
          <div class="twostep-step" data-twostep-scan hidden>
            <p>${escText(t(lang, 'account.twoStep.scan'))}</p>
            <div class="twostep-qr" data-twostep-qr></div>
            <p>${escText(t(lang, 'account.twoStep.key'))} <code class="twostep-key" data-twostep-key></code></p>
            <form class="portal-form" data-form="twostep-enable" novalidate>
              <label>${escText(t(lang, 'account.twoStep.appCode'))} <input name="code" type="text" inputmode="numeric" autocomplete="one-time-code" spellcheck="false" required /></label>
              <p class="portal-actions"><button type="submit">${escText(t(lang, 'account.twoStep.turnOnShort'))}</button> <button class="linkish" type="button" data-twostep-cancel>${cancel}</button></p>
            </form>
          </div>
          ${recoveryCodesStep(lang)}
        </div>`;
}

/** "Where you're signed in": account.js fills the list from
 *  /api/account/sessions, with a Sign out on every row but this one. */
const sessionsSection = (lang: string) => `<div class="portal-sub" id="devices" role="group" aria-labelledby="devices-h">
          <h3 id="devices-h">${escText(t(lang, 'account.devices.heading'))}</h3>
          <ul class="portal-list sessions" data-sessions aria-live="polite"></ul>
          <noscript><p class="muted">${escText(t(lang, 'account.devices.noScript'))}</p></noscript>
        </div>`;

export function accountPage(config: Config, o: AccountOverview, plan: AccountPlan, opts: PortalPageOpts): string {
  const lang = opts.lang ?? 'en';
  const u = o.user;
  const confirmed = Boolean(u.emailConfirmedAt);

  const emailState = confirmed
    ? `<p class="ok-line">${tText(lang, 'account.email.confirmedOn', { date: humanDate(u.emailConfirmedAt!) }, esc)}</p>`
    : `<div class="note-line" id="unconfirmed" data-unconfirmed>
          <p>${escText(t(lang, 'account.email.unconfirmed'))}</p>
          ${
            opts.emailConfigured
              ? `<p><button class="linkish" type="button" data-action="resend">${escText(t(lang, 'account.email.resend'))}</button></p>`
              : `<p class="muted" data-mail-off>${escText(t(lang, 'account.email.mailOff'))}</p>`
          }
        </div>`;

  const pending = o.pendingEmail
    ? `<div class="note-line" data-pending>
          <p>${t(lang, 'account.email.pendingHtml', { newEmail: esc(o.pendingEmail), email: esc(u.email) })}</p>
          <p><button class="linkish" type="button" data-action="cancel-email">${escText(t(lang, 'account.email.cancelChange'))}</button></p>
        </div>`
    : '';

  const changeEmail = opts.emailConfigured
    ? `<details class="portal-more">
          <summary>${escText(t(lang, 'account.email.change'))}</summary>
          <form class="portal-form" data-form="email" novalidate>
            <label>${escText(t(lang, 'account.email.newAddress'))} <input name="newEmail" type="email" autocomplete="email" required /></label>
            ${currentPasswordLabel(lang)}
            <button type="submit">${escText(t(lang, 'account.email.send'))}</button>
            <p class="muted small">${escText(t(lang, 'account.email.changeNote'))}</p>
          </form>
        </details>`
    : `<p class="muted small" data-mail-off>${escText(t(lang, 'account.email.changeMailOff'))}</p>`;

  const books = o.books.length
    ? foldedList(
        o.books.map(
          (b) => `          <li><div><span class="item-title">${esc(b.title || t(lang, 'account.shelf.untitled'))}</span>
            <span class="item-meta">${counted(lang, 'account.shelf.meta', b.words, { when: humanDateTimeUtc(b.updatedAt) })}</span></div>
            <a class="item-link" href="/studio?book=${encodeURIComponent(b.id)}">${escText(t(lang, 'account.shelf.open'))}</a></li>`,
        ),
        (n) => counted(lang, 'account.shelf.more', n),
      )
    : `<p class="muted">${escText(t(lang, 'account.shelf.empty'))}</p>`;

  const archive = o.archive.length
    ? foldedList(
        o.archive.map(
          (x) => `          <li><div><span class="item-title">${esc(x.filename)}</span>
            <span class="item-meta">${esc(FORMAT_KEYS[x.format] ? t(lang, FORMAT_KEYS[x.format]!) : x.format)}${x.preset ? ` · ${esc(x.preset)}` : ''} · ${escText(bytes(lang, x.byteSize))} · ${esc(humanDate(x.createdAt))}</span></div>
            <a class="item-link" href="/api/exports/${encodeURIComponent(x.id)}/download">${escText(t(lang, 'account.archive.download'))}</a></li>`,
        ),
        (n) => counted(lang, 'account.archive.more', n),
      )
    : `<p class="muted">${escText(t(lang, 'account.archive.empty'))}</p>`;

  const sh = o.shares;
  const shares = sh.total
    ? `<p>${counted(lang, 'account.readers.links', sh.total, { open: num(sh.active) })} ${sh.comments ? counted(lang, 'account.readers.leftOpen', sh.comments, { open: num(sh.openComments) }) : counted(lang, 'account.readers.left', sh.comments)}</p>
        <p class="muted">${escText(t(lang, 'account.readers.where'))}</p>`
    : `<p class="muted">${escText(t(lang, 'account.readers.none'))}</p>`;

  const st = o.streak;
  const streak = `<p>${st.current ? counted(lang, st.todayCovered ? 'account.streak.runToday' : 'account.streak.run', st.current) : escText(t(lang, 'account.streak.none'))} ${counted(lang, 'account.streak.longest', st.longest)}</p>
        <p class="muted">${counted(lang, 'account.streak.freezes', st.freezesAvailable)}${st.pausedToday ? ` ${escText(t(lang, 'account.streak.paused'))}` : ''}</p>`;

  const body = `      <p class="kicker">${escText(t(lang, 'account.kicker'))}</p>
      <h1>${escText(t(lang, 'account.heading'))}</h1>
      <p class="lede">${t(lang, 'account.signedInAsHtml', { email: esc(u.email), date: esc(humanDate(u.createdAt)) })}</p>
      <p class="portal-msg" role="status" aria-live="polite" data-msg hidden></p>

      <section class="portal-card" id="email" aria-labelledby="email-h">
        <h2 id="email-h">${escText(t(lang, 'account.email.heading'))}</h2>
        <p>${esc(u.email)}</p>
        ${emailState}
        ${pending}
        ${changeEmail}
      </section>

      <section class="portal-card" id="shelf" aria-labelledby="shelf-h">
        <h2 id="shelf-h">${escText(t(lang, 'account.shelf.heading'))}</h2>
        ${books}
      </section>

      <section class="portal-card" id="archive" aria-labelledby="archive-h">
        <h2 id="archive-h">${escText(t(lang, 'account.archive.heading'))}</h2>
        ${archive}
      </section>

      <section class="portal-card" id="readers" aria-labelledby="readers-h">
        <h2 id="readers-h">${escText(t(lang, 'account.readers.heading'))}</h2>
        ${shares}
      </section>

      <section class="portal-card" id="streak" aria-labelledby="streak-h">
        <h2 id="streak-h">${escText(t(lang, 'account.streak.heading'))}</h2>
        ${streak}
      </section>

      ${planSection(lang, plan, opts.billingReturn ?? null)}

      ${config.arisEnabled ? `${aiKeySection(lang)}\n\n      ` : ''}<section class="portal-card" id="security" aria-labelledby="security-h">
        <h2 id="security-h">${escText(t(lang, 'account.security.heading'))}</h2>
        <details class="portal-more">
          <summary>${escText(t(lang, 'account.password.change'))}</summary>
          <form class="portal-form" data-form="password" novalidate>
            ${currentPasswordLabel(lang)}
            <label>${escText(t(lang, 'account.password.new'))} <input name="newPassword" type="password" autocomplete="new-password" minlength="8" required placeholder="${esc(t(lang, 'account.password.placeholder'))}" /></label>
            <button type="submit">${escText(t(lang, 'account.password.change'))}</button>
            <p class="muted small">${escText(t(lang, 'account.password.note'))}</p>
          </form>
        </details>
        <p>${escText(t(lang, 'account.everywhere.why'))}</p>
        <p><button class="portal-button quiet" type="button" data-action="everywhere">${escText(t(lang, 'account.everywhere.button'))}</button></p>
        ${sessionsSection(lang)}
        ${twoStepSection(lang, config, plan, opts.twoStep ?? { on: false, since: null, recoveryLeft: 0 })}
      </section>

      <section class="portal-card" id="data" aria-labelledby="data-h">
        <h2 id="data-h">${escText(t(lang, 'account.data.heading'))}</h2>
        <p>${escText(t(lang, 'account.data.body'))}</p>
        <p><a class="portal-button" href="/api/account/export" download data-export>${escText(t(lang, 'account.data.download'))}</a></p>
      </section>${opts.admin ? ownerSection(lang) : ''}

      ${helpSection(config, lang)}

      <section class="portal-card danger" id="delete" aria-labelledby="delete-h">
        <h2 id="delete-h">${escText(t(lang, 'account.delete.heading'))}</h2>
        <p>${escText(t(lang, 'account.delete.body'))}</p>
        <p><a href="/api/account/export" download data-export>${escText(t(lang, 'account.delete.downloadFirst'))}</a></p>${subscriptionNote(lang, plan, config)}
        <details class="portal-more">
          <summary>${escText(t(lang, 'account.delete.heading'))}</summary>
          <form class="portal-form" data-form="delete" novalidate>
            ${currentPasswordLabel(lang)}
            <label>${t(lang, 'account.delete.typeHtml', { phrase: DELETE_PHRASE })} <input name="confirmPhrase" type="text" autocomplete="off" spellcheck="false" required /></label>
            <button type="submit" class="danger-button">${escText(t(lang, 'account.delete.button'))}</button>
            <p class="muted small">${escText(t(lang, 'account.delete.backups'))}</p>
          </form>
        </details>
      </section>`;
  return portalChrome(config, t(lang, 'account.heading'), body, { signedIn: true, script: true, aiKey: config.arisEnabled, lang });
}

/** The one place the writer's AI key is entered, for every feature that uses it (src/aris/key.ts). The controls and the
 *  record of the key's use are filled by client/account/ai-key.js from /api/aris. */
function aiKeySection(lang: string): string {
  return `<section class="portal-card" id="ai-key" aria-labelledby="ai-key-h">
        <h2 id="ai-key-h">${escText(t(lang, 'account.aiKey.heading'))}</h2>
        <p>${escText(t(lang, 'account.aiKey.body'))}</p>
        <p class="portal-msg" role="status" aria-live="polite" data-ai-key-msg hidden></p>
        <noscript><p class="note-line">${escText(t(lang, 'account.aiKey.noscript'))}</p></noscript>
        <div data-ai-key></div>
      </section>`;
}

/** Before the delete form: a live subscription is not cancelled by
 *  deleting the account yet (see cancelBillingForDeletedAccount). */
function subscriptionNote(lang: string, plan: AccountPlan, config: Config): string {
  if (!plan.liveSubscriptions) return '';
  if (plan.canCancel) {
    return `
        <p class="note-line" data-subscription-cancels>${escText(t(lang, 'account.delete.subCancels'))}</p>`;
  }
  const warning = config.supportEmail
    ? t(lang, 'account.delete.subWarningSupportHtml', { email: esc(config.supportEmail) })
    : escText(t(lang, 'account.delete.subWarningOperator'));
  return `
        <p class="note-line" data-subscription-warning>${warning}</p>`;
}

/** The confirm page: a button that POSTs the token (prefetch-safe). */
export function confirmPage(config: Config, token: string | null, lang = 'en'): string {
  const body = token
    ? `      <p class="kicker">${escText(t(lang, 'account.kicker'))}</p>
      <h1>${escText(t(lang, 'account.confirm.title'))}</h1>
      <p class="lede">${escText(t(lang, 'account.confirm.lede'))}</p>
      <form method="post" action="/account/confirm" class="portal-form">
        <input type="hidden" name="token" value="${esc(token)}" />
        <button type="submit">${escText(t(lang, 'account.confirm.button'))}</button>
      </form>`
    : `      <h1>${escText(t(lang, 'account.confirm.title'))}</h1>
      <p class="lede">${t(lang, 'account.confirm.needLinkHtml')}</p>`;
  return portalChrome(config, t(lang, 'account.confirm.title'), body, { signedIn: false, lang });
}

export function confirmResultPage(
  config: Config,
  outcome: { ok: true; purpose: 'signup' | 'change'; email: string } | { ok: false; reason: 'invalid' | 'taken' | 'busy' },
  lang = 'en',
): string {
  const yours = `<a class="portal-button" href="/account">${escText(t(lang, 'account.heading'))}</a>`;
  const back = `<a class="portal-button quiet" href="/studio">${escText(t(lang, 'account.backToStudio'))}</a>`;
  let body: string;
  if (outcome.ok && outcome.purpose === 'signup') {
    body = `      <h1>${escText(t(lang, 'account.confirmed.heading'))}</h1>
      <p class="lede">${tText(lang, 'account.confirmed.lede', { email: outcome.email }, esc)}</p>
      <p>${yours} ${back}</p>`;
  } else if (outcome.ok) {
    body = `      <h1>${escText(t(lang, 'account.changed.heading'))}</h1>
      <p class="lede">${tText(lang, 'account.changed.lede', { email: outcome.email }, esc)}</p>
      <p>${yours} ${back}</p>`;
  } else if (outcome.reason === 'busy') {
    body = `      <h1>${escText(t(lang, 'account.busy.heading'))}</h1>
      <p class="lede" data-confirm-busy>${escText(t(lang, 'account.busy.lede'))}</p>`;
  } else if (outcome.reason === 'taken') {
    body = `      <h1>${escText(t(lang, 'account.taken.heading'))}</h1>
      <p class="lede">${escText(t(lang, 'account.taken.lede'))}</p>
      <p>${yours}</p>`;
  } else {
    body = `      <h1>${escText(t(lang, 'account.invalid.heading'))}</h1>
      <p class="lede">${escText(t(lang, 'account.invalid.lede'))}</p>
      <p>${t(lang, 'account.invalid.newLinkHtml')}</p>`;
  }
  return portalChrome(config, t(lang, 'account.confirm.title'), body, { signedIn: false, lang });
}

/** After deletion: a calm last page. */
export function deletedPage(config: Config, opts: { subscriptionLeft?: boolean; lang?: string } = {}): string {
  const lang = opts.lang ?? 'en';
  const contact = config.supportEmail ? ` ${t(lang, 'account.deleted.contactHtml', { email: esc(config.supportEmail) })}` : '';
  const sub = opts.subscriptionLeft
    ? `
      <p class="note-line" data-subscription-left>${escText(t(lang, 'account.deleted.subLeft'))}${contact}</p>`
    : '';
  const body = `      <h1>${escText(t(lang, 'account.deleted.heading'))}</h1>
      <p class="lede">${escText(t(lang, 'account.deleted.lede'))}</p>${sub}
      <p><a class="portal-button" href="/studio">${escText(t(lang, 'site.openStudio'))}</a></p>`;
  return portalChrome(config, t(lang, 'account.deleted.title'), body, { signedIn: false, lang });
}
