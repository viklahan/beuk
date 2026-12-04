import { english, escText, htmlLangAttrs, jsString, t, tText } from '../i18n/server.js';
import { escapeHtml as esc } from '../warmth/markdown.js';

/** The features (src/i18n/site/) the connection pages read: oauth.json. */
export const OAUTH_FEATURES = ['oauth'] as const;

const SCOPE_KEYS: Record<string, string> = {
  'beuk:read': 'oauth.scope.read',
  'beuk:write': 'oauth.scope.write',
  'beuk:export': 'oauth.scope.export',
};

/** What each scope means, in the writer's words — shown on the consent
 *  screen so approval is informed, not a shrug. English, as the security
 *  email (src/email/security.ts) reads it; the consent screen reads the keys. */
export const SCOPE_COPY: Record<string, string> = Object.fromEntries(Object.entries(SCOPE_KEYS).map(([s, k]) => [s, english(k)]));

/** One shared shell: small, self-contained, inline styles only (the
 *  Caddy CSP allows 'unsafe-inline' for style/script, nothing foreign). */
function page(title: string, body: string, lang: string): string {
  return `<!doctype html>
<html ${htmlLangAttrs(lang)}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${esc(title)}</title>
<style>
  :root { color-scheme: light dark; }
  body { margin: 0; font-family: system-ui, sans-serif; background: #faf8f5; color: #262220;
         display: grid; min-height: 100vh; place-items: center; }
  @media (prefers-color-scheme: dark) { body { background: #16140f; color: #e8e2d9; } }
  main { max-width: 26rem; width: calc(100% - 2rem); padding: 2rem 1.5rem; }
  h1 { font-size: 1.25rem; margin: 0 0 0.75rem; }
  p { line-height: 1.5; margin: 0.5rem 0; }
  ul { padding-left: 1.2rem; line-height: 1.7; }
  label { display: block; margin: 0.75rem 0 0.25rem; font-size: 0.9rem; }
  input { width: 100%; box-sizing: border-box; padding: 0.55rem 0.6rem; font: inherit;
          border: 1px solid #8884; border-radius: 6px; background: transparent; color: inherit; }
  .row { display: flex; gap: 0.6rem; margin-top: 1.25rem; }
  button { font: inherit; padding: 0.55rem 1.1rem; border-radius: 6px; cursor: pointer;
           border: 1px solid #8886; background: transparent; color: inherit; }
  button.primary { background: #2a6f4e; border-color: #2a6f4e; color: #fff; }
  .error { color: #b4362e; min-height: 1.2rem; font-size: 0.9rem; }
  .fine { font-size: 0.8rem; opacity: 0.75; }
</style>
</head>
<body><main>${body}</main></body>
</html>`;
}

/** /authorize while signed out: sign in with the EXISTING session login
 *  (POST /api/auth/login sets the beuk_session cookie), then reload this
 *  same /authorize URL, query string and all.
 *
 *  Two-step sign-in (migration 025): with it on, /api/auth/login answers
 *  200 {twoStep, challenge} and sets NO cookie, so a reload would land on
 *  this same form forever. The page then asks for the code (authenticator
 *  or recovery code) and sends it to /api/auth/login/code with the
 *  challenge; that answer sets the cookie, and the reload reaches the
 *  consent screen. The password and the code are never kept. */
export function signInPage(clientName: string, lang = 'en'): string {
  return page(
    t(lang, 'oauth.signIn.title'),
    `<h1>${escText(t(lang, 'oauth.signIn.title'))}</h1>
<p>${t(lang, 'oauth.signIn.askingHtml', { client: esc(clientName) })}</p>
<form id="f">
  <div id="pwStep">
    <label for="email">${escText(t(lang, 'oauth.signIn.email'))}</label>
    <input id="email" name="email" type="email" autocomplete="email" required>
    <label for="password">${escText(t(lang, 'oauth.signIn.password'))}</label>
    <input id="password" name="password" type="password" autocomplete="current-password" required>
  </div>
  <div id="codeStep" hidden>
    <p>${escText(t(lang, 'oauth.signIn.twoStep'))}</p>
    <label for="code">${escText(t(lang, 'oauth.signIn.code'))}</label>
    <input id="code" name="code" type="text" inputmode="text" autocomplete="one-time-code" maxlength="32">
  </div>
  <p class="error" id="err" role="alert"></p>
  <div class="row"><button class="primary" type="submit" id="go">${escText(t(lang, 'oauth.signIn.submit'))}</button></div>
</form>
<script>
let challenge = null;
const post = (path, body) => fetch(path, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
}).catch(() => null);
const failText = async (res) => {
  const body = res ? await res.json().catch(() => ({})) : {};
  return body.error || ${jsString(t(lang, 'oauth.signIn.failed'))};
};
document.getElementById('f').addEventListener('submit', async (e) => {
  e.preventDefault();
  const err = document.getElementById('err');
  const go = document.getElementById('go');
  err.textContent = '';
  go.disabled = true;
  try {
    if (challenge) {
      const codeField = document.getElementById('code');
      const res = await post('/api/auth/login/code', { challenge, code: codeField.value });
      codeField.value = '';
      if (res && res.ok) { location.reload(); return; }
      // 410: the challenge died (5 minutes or 5 wrong codes) — start over.
      if (res && res.status === 410) {
        challenge = null;
        document.getElementById('codeStep').hidden = true;
        document.getElementById('pwStep').hidden = false;
        document.getElementById('password').required = true;
        document.getElementById('code').required = false;
      }
      err.textContent = await failText(res);
      return;
    }
    const passwordField = document.getElementById('password');
    const res = await post('/api/auth/login', {
      email: document.getElementById('email').value,
      password: passwordField.value,
    });
    passwordField.value = '';
    if (res && res.ok) {
      const body = await res.json().catch(() => ({}));
      if (body.twoStep && typeof body.challenge === 'string') {
        challenge = body.challenge;
        document.getElementById('pwStep').hidden = true;
        document.getElementById('codeStep').hidden = false;
        passwordField.required = false;
        const codeField = document.getElementById('code');
        codeField.required = true;
        codeField.focus();
        return;
      }
      location.reload();
      return;
    }
    err.textContent = await failText(res);
  } finally {
    go.disabled = false;
  }
});
</script>`,
    lang,
  );
}

/** The consent screen. `consentToken` is the single-use CSRF token bound
 *  to this user + request (oauth_tokens kind 'consent'). */
export function consentPage(args: {
  clientName: string;
  /** The registered redirect's host: where approval sends the writer. */
  redirectHost: string;
  email: string;
  scopes: string[];
  consentToken: string;
  /** The page's language (pickLang); English when absent. */
  lang?: string;
}): string {
  const lang = args.lang ?? 'en';
  const items = args.scopes
    .map((s) => `<li>${esc(SCOPE_KEYS[s] ? t(lang, SCOPE_KEYS[s]!) : s)} <span class="fine">(${esc(s)})</span></li>`)
    .join('');
  return page(
    t(lang, 'oauth.consent.title'),
    `<h1>${tText(lang, 'oauth.consent.heading', { client: args.clientName }, esc)}</h1>
<p>${t(lang, 'oauth.consent.signedInHtml', { email: esc(args.email) })}</p>
<p>${t(lang, 'oauth.consent.returnHtml', { host: esc(args.redirectHost) })}</p>
<p>${t(lang, 'oauth.consent.ableHtml', { client: esc(args.clientName) })}</p>
<ul>${items}</ul>
<form method="post" action="/authorize/decision">
  <input type="hidden" name="consent" value="${esc(args.consentToken)}">
  <div class="row">
    <button class="primary" type="submit" name="decision" value="approve">${escText(t(lang, 'oauth.consent.approve'))}</button>
    <button type="submit" name="decision" value="deny">${escText(t(lang, 'oauth.consent.deny'))}</button>
  </div>
</form>
<p class="fine">${escText(t(lang, 'oauth.consent.cutOff'))}</p>`,
    lang,
  );
}

/** The post-decision page. The Caddy CSP's form-action 'self' makes
 *  Chrome refuse a 302 from a form POST to a foreign origin, so the
 *  decision answers 200 with a meta refresh (plain navigation, which
 *  CSP does not gate) plus a visible link. */
export function returnPage(redirectUrl: string, lang = 'en'): string {
  return page(
    t(lang, 'oauth.return.title'),
    `<meta http-equiv="refresh" content="0;url=${esc(redirectUrl)}">
<h1>${escText(t(lang, 'oauth.return.heading'))}</h1>
<p>${t(lang, 'oauth.return.bodyHtml', { url: esc(redirectUrl) })}</p>`,
    lang,
  );
}

/** Errors that must NOT redirect (unknown client / unregistered
 *  redirect_uri — RFC 6749 §4.1.2.1: never send the browser to an
 *  address the client did not register). */
export function errorPage(message: string, lang = 'en'): string {
  return page(
    t(lang, 'oauth.error.title'),
    `<h1>${escText(t(lang, 'oauth.error.heading'))}</h1>
<p>${esc(message)}</p>
<p class="fine">${escText(t(lang, 'oauth.error.retry'))}</p>`,
    lang,
  );
}
