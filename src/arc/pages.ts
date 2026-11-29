import { html, raw, type SafeHtml } from '../email/layout.js';
import { MARK } from '../school/render.js';
import { ARC_CLAIM_RULES, type SignupView } from './claims.js';
import { arcDir, arcT, type ArcKey, type ArcLang } from './strings.js';

/**
 * ARC campaigns: the server-rendered pages a reader sees (slice 1, Task 6:
 * the claim page, the code page, the waiting page, and the calm 404/410
 * pages; Task 7: the copy page, the closed copy, and the Not me / Stop
 * pages with their done, used-link and unavailable pages). Strangers read
 * these, so:
 *   - every line comes from src/arc/strings.ts through t('…'), in the
 *     book's language (arcLang(snapshot.language)) and direction (arcDir);
 *   - every value is escaped by the `html` tag (src/email/layout.ts);
 *   - the routes send them with readerHeaders (noindex, a nonce'd CSP);
 *   - no Beuk marketing: the footer is Privacy and Terms only, and the
 *     Beuk mark at the top is not a link;
 *   - the one script fills the hidden tz field; the form works without it.
 *
 * The look (2026-11-28) is the public site's and the reader emails' house
 * style: the site's tokens and self-hosted faces (/site/site.css and
 * /assets/fonts/fonts-site.css, both 'self', which readerHeaders' CSP
 * allows for styles and fonts), and this page's own rules in the nonce'd
 * <style> below. No style="" attribute anywhere: the CSP's style-src has a
 * nonce and no 'unsafe-inline', so a browser would drop one. Light only,
 * as the site. Logical properties, so Arabic mirrors.
 */

const PAGE_CSS = `
body{background:var(--bg)}
.arc{max-width:36rem;margin:0 auto;padding:30px 16px 8px}
.arc-brand{display:flex;align-items:center;gap:10px;margin:0 0 18px;padding:0 6px;color:var(--ink)}
.arc-brand .mark{flex:none;width:22px;height:auto;color:var(--ink)}
.arc-brand .word{font-family:var(--book);font-weight:700;font-size:22px;line-height:1;letter-spacing:-.01em}
.arc-card{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:34px 34px 28px;box-shadow:0 24px 48px -28px rgba(13,74,95,.35)}
.arc-card::before{content:"";display:block;width:46px;height:2px;background:var(--amber);margin:0 0 18px}
@media(max-width:560px){.arc{padding-top:20px}.arc-card{padding:26px 20px 22px}}
.arc h1{font-family:var(--book);font-weight:600;font-size:clamp(26px,5.4vw,32px);line-height:1.2;letter-spacing:-.01em;margin:0 0 14px}
.arc .book{font-family:var(--book);font-style:italic;font-size:16px;line-height:1.45;color:var(--muted);margin:0 0 8px}
.arc p{margin:0 0 12px;line-height:1.65}
.arc .lede{font-size:17.5px;line-height:1.6;color:var(--ink);margin:0 0 14px}
.arc .note{font-size:14.5px;line-height:1.6;color:var(--muted)}
.arc form .note{margin-top:8px}
.arc .cover{display:block;width:auto;max-width:11rem;max-height:17rem;height:auto;margin:10px 0 22px;border-radius:4px;box-shadow:0 20px 32px -18px rgba(13,74,95,.6),0 2px 6px rgba(34,51,58,.14)}
.arc .blurb{margin:18px 0;padding-inline-start:16px;border-inline-start:2px solid var(--amber);font-family:var(--book);font-size:16.5px;color:var(--ink)}
.arc .blurb p{margin:0 0 .7em}
.arc .blurb p:last-child{margin-bottom:0}
.arc .err{border:1px solid #c98a5a;background:#fdf1e6;color:#5a3418;border-radius:10px;padding:12px 14px;margin:0 0 16px}
.arc form{margin:22px 0 0;padding:18px 0 0;border-top:1px dashed var(--line)}
.arc label{display:block;margin:14px 0 6px;font-size:12.5px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}
.arc input[type=text],.arc input[type=email],.arc input[type=url]{display:block;width:100%;padding:12px 14px;border:1px solid var(--line);border-radius:10px;background:#fff;color:var(--ink);font:inherit;font-size:16px}
.arc input[type=text]:focus,.arc input[type=email]:focus,.arc input[type=url]:focus{outline:2px solid var(--accent);outline-offset:1px;border-color:transparent}
.arc input.code{max-width:14rem;font-family:var(--mono);font-size:24px;letter-spacing:.3em;text-align:center;direction:ltr}
.arc button,.arc a.btn{display:inline-flex;align-items:center;gap:10px;margin:18px 0 8px;padding:14px 28px;border:1px solid var(--cta);border-radius:999px;background:var(--cta);color:var(--cta-ink);font:inherit;font-weight:800;font-size:16px;line-height:1.2;text-decoration:none;cursor:pointer;transition:transform .25s,box-shadow .25s}
.arc button:hover,.arc a.btn:hover{transform:translateY(-1px);box-shadow:0 12px 26px -12px rgba(13,74,95,.55)}
.arc .hp{position:absolute;width:1px;height:1px;margin:-1px;padding:0;border:0;overflow:hidden;clip:rect(0 0 0 0);clip-path:inset(50%);white-space:nowrap}
.arc .get{margin:20px 0 6px}
.arc .get a.btn{margin:0}
.arc a{color:var(--accent2)}
.arc a.btn{color:var(--cta-ink)}
.arc a.alt{font-weight:700}
.arc-foot{border-top:0;margin:22px 0 0;padding:0 16px 40px;text-align:center}
.arc-foot .foot-links{margin:0;font-size:13.5px;color:var(--muted)}
.arc-foot a{color:var(--muted)}
:lang(ar) .arc label,:lang(hi) .arc label,:lang(mr) .arc label,:lang(ja) .arc label,:lang(zh) .arc label{letter-spacing:0;text-transform:none}
@media (prefers-reduced-motion: reduce){.arc button,.arc a.btn{transition:none}}
`;

type T = ReturnType<typeof arcT>;

function shell(o: { nonce: string; lang: ArcLang; title: string; body: SafeHtml; script?: SafeHtml }): string {
  const t = arcT(o.lang);
  return html`<!doctype html>
<html lang="${o.lang}" dir="${arcDir(o.lang)}">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex, nofollow" />
    <meta name="referrer" content="no-referrer" />
    <meta name="color-scheme" content="light" />
    <title>${o.title}</title>
    <link rel="stylesheet" href="/assets/fonts/fonts-site.css" />
    <link rel="stylesheet" href="/site/site.css" />
    <style nonce="${o.nonce}">${raw(PAGE_CSS)}</style>
  </head>
  <body>
    <main class="arc">
      <p class="arc-brand">${raw(MARK)}<span class="word">beuk</span></p>
      <div class="arc-card">
${o.body}
      </div>
    </main>
    <footer class="arc-foot"><p class="foot-links"><a href="/privacy" rel="noreferrer">${t('arc.foot.privacy')}</a> · <a href="/terms" rel="noreferrer">${t('arc.foot.terms')}</a></p></footer>
${o.script ?? ''}  </body>
</html>
`.value;
}

/** The launch date as the reader's language writes it (UTC, so the date
 *  is the one the author typed, whatever the server's zone). Marathi in
 *  Western digits, as the studio's Marathi pack writes every number
 *  (docs/ui-hi-mr-glossary.md; Intl's 'mr' default is Devanagari digits). */
export function launchDateText(lang: ArcLang, launchDate: string): string {
  const d = new Date(`${launchDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return launchDate;
  return new Intl.DateTimeFormat(lang === 'mr' ? 'mr-u-nu-latn' : lang, { dateStyle: 'long', timeZone: 'UTC' }).format(d);
}

function errorBox(message: string | null): SafeHtml | string {
  return message ? html`<p class="err" role="alert">${message}</p>` : '';
}

/** Why a claim or a code was refused, as the page says it. */
export type ClaimRefusal =
  | 'closed' | 'full' | 'blocked' | 'mail-off' | 'mail-failed' | 'signups-busy' | 'busy' | 'bad-name' | 'bad-email' | 'bad-profile' | 'answered';
export type CodeRefusal = 'wrong' | 'expired' | 'unknown' | 'closed' | 'full' | 'answered' | 'busy';

const CLAIM_ERR: Record<ClaimRefusal, ArcKey> = {
  closed: 'arc.claim.err.closed',
  full: 'arc.claim.err.full',
  blocked: 'arc.claim.err.blocked',
  'mail-off': 'arc.claim.err.mailOff',
  'mail-failed': 'arc.claim.err.mailFailed',
  'signups-busy': 'arc.claim.err.signupsBusy',
  busy: 'arc.claim.err.busy',
  'bad-name': 'arc.claim.err.badName',
  'bad-email': 'arc.claim.err.badEmail',
  'bad-profile': 'arc.claim.err.badProfile',
  answered: 'arc.claim.err.answered',
};

const CODE_ERR: Record<CodeRefusal, ArcKey> = {
  wrong: 'arc.code.err.wrong',
  expired: 'arc.code.err.expired',
  unknown: 'arc.code.err.unknown',
  closed: 'arc.claim.err.closed',
  full: 'arc.claim.err.full',
  answered: 'arc.claim.err.answered',
  busy: 'arc.claim.err.busy',
};

function claimError(t: T, view: Pick<SignupView, 'author'>, why: ClaimRefusal | CodeRefusal | undefined, table: Record<string, ArcKey>): string | null {
  if (!why) return null;
  return t(table[why], { author: view.author });
}

function heading(t: T, view: Pick<SignupView, 'title' | 'author'>): string {
  return t('arc.claim.title', { title: view.title, author: view.author });
}

/** The values a refused claim keeps in the form (never the honeypot). */
export interface ClaimValues {
  name?: string;
  email?: string;
  profile?: string;
}

/**
 * The claim page: who is giving the copy, the blurb, the review line (never
 * a condition: Amazon's rule), the form (approval mode adds the profile
 * link), and the stamp note. Exported for Task 9's language test (ruling
 * F12). `view` needs only what the page shows.
 */
export function renderClaimPage(
  view: Pick<SignupView, 'campaign' | 'title' | 'author' | 'lang' | 'blurb' | 'hasCover'>,
  opts: { nonce: string; signup: string; values?: ClaimValues; error?: ClaimRefusal },
): string {
  const t = arcT(view.lang);
  const approval = view.campaign.approval_mode === 'approval';
  const base = `/arc/${opts.signup}`;
  const blurb = view.blurb
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => html`<p>${p}</p>`);
  const body = html`      <h1>${heading(t, view)}</h1>
      ${errorBox(claimError(t, view, opts.error, CLAIM_ERR))}
      ${view.hasCover ? html`<img class="cover" src="${base}/cover" alt="${t('arc.claim.cover', { title: view.title })}" />` : ''}
      <p class="lede">${t('arc.claim.lede', { author: view.author, date: launchDateText(view.lang, view.campaign.launch_date) })}</p>
      ${blurb.length ? html`<div class="blurb">${blurb}</div>` : ''}
      <p>${t('arc.claim.review')}</p>
      ${approval ? html`<p class="note">${t('arc.claim.approvalNote', { author: view.author })}</p>` : ''}
      ${claimForm(t, view, base, opts.values ?? {})}
      <p class="note">${t('arc.claim.stampNote')}</p>`;
  return shell({ nonce: opts.nonce, lang: view.lang, title: heading(t, view), body, script: tzScript(opts.nonce) });
}

/** The claim form (name, email; approval mode: the profile link; the tz
 *  and honeypot fields), posting to the signup link. */
function claimForm(t: T, view: Pick<SignupView, 'campaign' | 'author'>, base: string, v: ClaimValues): SafeHtml {
  const profile =
    view.campaign.approval_mode === 'approval'
      ? html`
      <label for="arcProfile">${t('arc.claim.profile')}</label>
      <input type="url" id="arcProfile" name="profile" maxlength="300" required inputmode="url" value="${v.profile ?? ''}" />
      <p class="note">${t('arc.claim.profileNote', { author: view.author })}</p>`
      : '';
  return html`<form method="post" action="${base}" autocomplete="on">
      <label for="arcName">${t('arc.claim.name')}</label>
      <input type="text" id="arcName" name="name" maxlength="60" required autocomplete="name" value="${v.name ?? ''}" />
      <label for="arcEmail">${t('arc.claim.email')}</label>
      <input type="email" id="arcEmail" name="email" maxlength="254" required autocomplete="email" value="${v.email ?? ''}" />${profile}
      <input type="hidden" id="arcTz" name="tz" value="" />
      <div class="hp" aria-hidden="true"><label for="arcWebsite">${t('arc.claim.honeypot')}</label><input type="text" id="arcWebsite" name="website" tabindex="-1" autocomplete="off" /></div>
      <p class="note">${t('arc.claim.codeNote')}</p>
      <button type="submit">${t('arc.claim.submit')}</button>
      </form>`;
}

/** The reader's own zone, for later slices' reminders; the form works without it. */
function tzScript(nonce: string): SafeHtml {
  return html`    <script nonce="${nonce}">try{document.getElementById('arcTz').value=Intl.DateTimeFormat().resolvedOptions().timeZone||''}catch(e){}</script>
`;
}

/** The code page: where the code went, the code field, and a way back for
 *  a new one. `email` is shown when the ref names a row (never otherwise:
 *  the honeypot's page looks the same as any other). */
export function renderCodePage(
  view: Pick<SignupView, 'title' | 'author' | 'lang'>,
  opts: { nonce: string; signup: string; ref: string; email: string | null; error?: CodeRefusal },
): string {
  const t = arcT(view.lang);
  const minutes = Math.round(ARC_CLAIM_RULES.codeTtlMs / 60_000);
  const base = `/arc/${opts.signup}`;
  const sent = opts.email ? t('arc.code.sentTo', { email: opts.email, minutes }) : t('arc.code.sentAny', { minutes });
  const ended = opts.error === 'closed' || opts.error === 'full' || opts.error === 'answered';
  const form = ended
    ? ''
    : html`
      <form method="post" action="${base}/check" autocomplete="off">
      <input type="hidden" name="r" value="${opts.ref}" />
      <label for="arcCode">${t('arc.code.label')}</label>
      <input type="text" class="code" id="arcCode" name="code" inputmode="numeric" pattern="[0-9 ]{6,9}" maxlength="9" required autocomplete="one-time-code" />
      <button type="submit">${t('arc.code.submit')}</button>
      </form>
      <p class="note"><a href="${base}">${t('arc.code.again')}</a></p>`;
  const body = html`      <p class="book">${heading(t, view)}</p>
      <h1>${t('arc.code.title')}</h1>
      ${errorBox(claimError(t, view, opts.error, CODE_ERR))}
      ${ended ? '' : html`<p class="lede">${sent}</p>`}${form}`;
  return shell({ nonce: opts.nonce, lang: view.lang, title: t('arc.code.title'), body });
}

/** Approval mode: the address is confirmed and the request is waiting. */
export function renderWaitingPage(view: Pick<SignupView, 'title' | 'author' | 'lang'>, opts: { nonce: string; name: string }): string {
  const t = arcT(view.lang);
  const title = t('arc.wait.title', { author: view.author });
  const body = html`      <p class="book">${heading(t, view)}</p>
      <h1>${title}</h1>
      <p class="lede">${t('arc.wait.lead', { name: opts.name })}</p>
      <p>${t('arc.wait.body', { author: view.author })}</p>
      <p class="note">${t('arc.claim.stampNote')}</p>`;
  return shell({ nonce: opts.nonce, lang: view.lang, title, body });
}

/** Sign-ups closed (by date, or by the author): the 410 page. */
export function renderClosedPage(view: Pick<SignupView, 'title' | 'author' | 'lang'>, opts: { nonce: string }): string {
  const t = arcT(view.lang);
  const body = html`      <p class="book">${heading(t, view)}</p>
      <h1>${t('arc.page.closedTitle')}</h1>
      <p class="lede">${t('arc.claim.err.closed')}</p>`;
  return shell({ nonce: opts.nonce, lang: view.lang, title: t('arc.page.closedTitle'), body });
}

/* ---------------- Task 7: the reader's copy and the mail links ---------------- */

/** What the copy page shows of a reader (ReaderView, src/arc/readers.ts). */
export interface CopyPageView {
  name: string;
  title: string;
  author: string;
  lang: ArcLang;
}

/** Why a download did not happen, as the copy page says it. */
export type CopyRefusal = 'limit' | 'busy' | 'server-busy' | 'failed';

const COPY_ERR: Record<CopyRefusal, ArcKey> = {
  limit: 'arc.copy.err.limit',
  busy: 'arc.copy.err.busy',
  'server-busy': 'arc.copy.err.serverBusy',
  failed: 'arc.copy.err.failed',
};

/**
 * The reader's copy page (/arc/r/:token): Download EPUB first, today's web
 * reader (/read/:token, ruling R4a) as the fallback (spec: the copy goes to
 * the device first), the stamp note and "keep this page". A refused
 * download shows the same page with the reason on top.
 */
export function renderCopyPage(view: CopyPageView, opts: { nonce: string; token: string; error?: CopyRefusal }): string {
  const t = arcT(view.lang);
  const title = t('arc.copy.title', { title: view.title });
  const body = html`      <p class="book">${heading(t, view)}</p>
      <h1>${title}</h1>
      ${errorBox(opts.error ? t(COPY_ERR[opts.error]) : null)}
      <p class="lede">${t('arc.copy.for', { name: view.name })}</p>
      <p class="get"><a class="btn" href="/arc/r/${opts.token}/epub">${t('arc.copy.download')}</a></p>
      <p><a class="alt" href="/read/${opts.token}">${t('arc.copy.read')}</a></p>
      <p class="note">${t('arc.copy.stampNote')}</p>
      <p class="note">${t('arc.copy.keep')}</p>`;
  return shell({ nonce: opts.nonce, lang: view.lang, title, body });
}

/** A closed copy: the 410 page. It never names the reader. */
export function renderCopyGonePage(view: Pick<CopyPageView, 'title' | 'author' | 'lang'>, opts: { nonce: string }): string {
  const t = arcT(view.lang);
  const body = html`      <p class="book">${heading(t, view)}</p>
      <h1>${t('arc.copy.goneTitle')}</h1>
      <p class="lede">${t('arc.copy.gone')}</p>`;
  return shell({ nonce: opts.nonce, lang: view.lang, title: t('arc.copy.goneTitle'), body });
}

export type MailAction = 'not-me' | 'stop';

/** What the mail pages show (MailReader, src/arc/readers.ts). */
export type MailPageView = Pick<CopyPageView, 'title' | 'author' | 'lang'>;

const MAIL_PAGE: Record<MailAction, { title: ArcKey; body: ArcKey; button: ArcKey; done: ArcKey }> = {
  'not-me': { title: 'arc.notMe.title', body: 'arc.notMe.body', button: 'arc.notMe.button', done: 'arc.notMe.done' },
  stop: { title: 'arc.stop.title', body: 'arc.stop.body', button: 'arc.stop.button', done: 'arc.stop.done' },
};

/**
 * A mail link's page (GET /arc/m/:mailToken/:action): what pressing does,
 * and one POST button. Opening it changes nothing (a mail scanner opens
 * every link; plan: "A GET never acts on a mail link").
 */
export function renderMailActionPage(view: MailPageView, opts: { nonce: string; mailToken: string; action: MailAction }): string {
  const t = arcT(view.lang);
  const words = MAIL_PAGE[opts.action];
  const vars = { title: view.title, author: view.author };
  const title = t(words.title, vars);
  const body = html`      <p class="book">${heading(t, view)}</p>
      <h1>${title}</h1>
      <p class="lede">${t(words.body, vars)}</p>
      <form method="post" action="/arc/m/${opts.mailToken}/${opts.action}">
      <input type="hidden" name="confirm" value="1" />
      <button type="submit">${t(words.button, vars)}</button>
      </form>`;
  return shell({ nonce: opts.nonce, lang: view.lang, title, body });
}

/** After the button: what was done. Not me adds what backups keep (the
 *  privacy page's words, no stronger); Stop says the copy keeps working
 *  only to a reader who holds a copy that still opens (ruling C7). */
export function renderMailDonePage(view: MailPageView & { copyOpen?: boolean }, opts: { nonce: string; action: MailAction }): string {
  const t = arcT(view.lang);
  const vars = { title: view.title, author: view.author };
  const extra =
    opts.action === 'not-me'
      ? html`<p class="note">${t('arc.notMe.backups')}</p>`
      : view.copyOpen
        ? html`<p>${t('arc.stop.doneCopy')}</p>`
        : '';
  const body = html`      <p class="book">${heading(t, view)}</p>
      <h1>${t('arc.mail.doneTitle')}</h1>
      <p class="lede">${t(MAIL_PAGE[opts.action].done, vars)}</p>
      ${extra}`;
  return shell({ nonce: opts.nonce, lang: view.lang, title: t('arc.mail.doneTitle'), body });
}

/** A used or unknown mail link: the 404 page, in English (a used Not me
 *  link names nobody any more). */
export function renderMailGonePage(opts: { nonce: string }): string {
  const t = arcT('en');
  const body = html`      <h1>${t('arc.mail.goneTitle')}</h1>
      <p class="lede">${t('arc.mail.gone')}</p>`;
  return shell({ nonce: opts.nonce, lang: 'en', title: t('arc.mail.goneTitle'), body });
}

/** The opt-out cannot be kept on this server right now: the 503 page. */
export function renderMailUnavailablePage(view: MailPageView, opts: { nonce: string; action: MailAction }): string {
  const t = arcT(view.lang);
  const title = t(MAIL_PAGE[opts.action].title, { title: view.title, author: view.author });
  const body = html`      <p class="book">${heading(t, view)}</p>
      <h1>${title}</h1>
      ${errorBox(t('arc.mail.unavailable'))}`;
  return shell({ nonce: opts.nonce, lang: view.lang, title, body });
}

/** A form body the server refused to read (too long, too many fields;
 *  ruling C7): a calm page, in English — the body is refused before the
 *  route reads its link, so no book and no language is known. */
export function renderBadFormPage(opts: { nonce: string }): string {
  const t = arcT('en');
  const body = html`      <h1>${t('arc.page.badFormTitle')}</h1>
      <p class="lede">${t('arc.page.badForm')}</p>`;
  return shell({ nonce: opts.nonce, lang: 'en', title: t('arc.page.badFormTitle'), body });
}

/** No campaign behind the link: the 404 page, in English (no book to take
 *  a language from). */
export function renderUnknownPage(opts: { nonce: string; lang?: ArcLang }): string {
  const lang = opts.lang ?? 'en';
  const t = arcT(lang);
  const body = html`      <h1>${t('arc.page.unknownTitle')}</h1>
      <p class="lede">${t('arc.page.unknown')}</p>`;
  return shell({ nonce: opts.nonce, lang, title: t('arc.page.unknownTitle'), body });
}
