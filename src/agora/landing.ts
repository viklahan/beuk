/**
 * Agora Part 1 — Olive & Cream invite landing page (`/agora/invite/:token`).
 *
 * Authority: 2026-11-25-agora-design.md ("Inviting, joining, roles, leaving, removal"):
 *  - Branded in Agora's Olive & Cream (#45450C, #F9F1DD, #2B2B1E) with the named
 *    wordmark image slot (`alt="Agora"`).
 *  - Signed-out visitors can sign in or create a Beuk account right on this page
 *    (pre-filled with the invited email) and immediately join without leaving `/agora/invite/:token`.
 *  - Signed-in visitors whose account email differs from the invited address are
 *    guided to sign out and sign in with the invited address (invites are email-bound).
 *  - Trial / unpaid visitors see "Agora is part of the paid plan" with a clear path
 *    to subscribe while keeping the invitation alive for its 14-day window.
 *  - Paid signed-in invited visitors click "Join the circle", which POSTs to
 *    `/api/agora/invites/:token/accept` and opens the book in `/studio/`.
 */

import { existsSync } from 'node:fs';
import {
  AGORA_BORDER,
  AGORA_CREAM,
  AGORA_INK,
  AGORA_OLIVE,
  AGORA_WORDMARK_ASSET_PATH,
  escapeHtml,
  roleDisplayLabel,
} from './email.js';
import { agoraT } from './strings.js';
import type { AgoraRole } from './types.js';

export type InviteLandingState =
  | {
      kind: 'valid';
      token: string;
      bookTitle: string;
      ownerName: string;
      invitedEmail?: string;
      role: AgoraRole;
      expiresAt: string;
      signedIn: boolean;
      userEmail?: string;
      paid?: boolean;
      alreadyMember?: boolean;
      manuscriptId?: string;
      lang?: string;
    }
  | {
      kind: 'invalid';
      reason: 'not_found' | 'expired' | 'revoked' | 'accepted' | 'disabled';
      lang?: string;
    };

function wordmarkHtml(): string {
  if (existsSync(AGORA_WORDMARK_ASSET_PATH)) {
    return `<img src="/assets/agora-wordmark.png" alt="Agora" class="agora-wordmark" />`;
  }
  return `<span class="agora-wordmark-text" role="img" aria-label="Agora">Agora</span>`;
}

export function renderAgoraInviteLanding(state: InviteLandingState): string {
  const lang = state.lang ?? 'en';
  const title =
    state.kind === 'valid'
      ? agoraT('agora.landing.titleValid', { book: state.bookTitle }, lang)
      : agoraT('agora.landing.titleInvalid', undefined, lang);

  let bodyHtml: string;

  if (state.kind === 'invalid') {
    const map = {
      not_found: {
        heading: agoraT('agora.landing.notFoundHeading', undefined, lang),
        copy: agoraT('agora.landing.notFoundCopy', undefined, lang),
      },
      expired: {
        heading: agoraT('agora.landing.expiredHeading', undefined, lang),
        copy: agoraT('agora.landing.expiredCopy', undefined, lang),
      },
      revoked: {
        heading: agoraT('agora.landing.revokedHeading', undefined, lang),
        copy: agoraT('agora.landing.revokedCopy', undefined, lang),
      },
      accepted: {
        heading: agoraT('agora.landing.acceptedHeading', undefined, lang),
        copy: agoraT('agora.landing.acceptedCopy', undefined, lang),
      },
      disabled: {
        heading: agoraT('agora.landing.disabledHeading', undefined, lang),
        copy: agoraT('agora.landing.disabledCopy', undefined, lang),
      },
    } as const;
    const m = map[state.reason];
    bodyHtml = `
      <h1>${escapeHtml(m.heading)}</h1>
      <p class="lead">${escapeHtml(m.copy)}</p>
      <div class="actions">
        <a class="btn-secondary" href="/studio/">${escapeHtml(agoraT('agora.landing.goToStudio', undefined, lang))}</a>
      </div>
    `;
  } else {
    const roleLabel = roleDisplayLabel(state.role, lang);
    const expiresLabel = new Date(state.expiresAt).toLocaleDateString(
      lang === 'en' ? 'en-US' : lang,
      {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      },
    );
    const returnUrl = encodeURIComponent(`/agora/invite/${state.token}`);
    const invitedEmail = state.invitedEmail ?? '';
    const invitedEmailNorm = invitedEmail.trim().toLowerCase();
    const userEmailNorm = (state.userEmail ?? '').trim().toLowerCase();
    const wrongEmail = Boolean(state.signedIn && userEmailNorm && invitedEmailNorm && userEmailNorm !== invitedEmailNorm);

    let actionBlock: string;
    if (state.alreadyMember && state.manuscriptId) {
      actionBlock = `
        <p class="note">${escapeHtml(agoraT('agora.landing.alreadyMember', undefined, lang))}</p>
        <div class="actions">
          <a class="btn-primary" href="/studio/?book=${encodeURIComponent(state.manuscriptId)}">${escapeHtml(agoraT('agora.landing.openInStudio', undefined, lang))}</a>
        </div>
      `;
    } else if (!state.signedIn) {
      const signInCta = agoraT('agora.landing.signInCta', undefined, lang);
      const createCta = agoraT('agora.landing.createAccountCta', undefined, lang);
      const switchToRegister = agoraT('agora.landing.switchToRegister', undefined, lang);
      const switchToLogin = agoraT('agora.landing.switchToLogin', undefined, lang);
      const networkErr = agoraT('agora.landing.networkError', undefined, lang);
      const emailLabel = agoraT('agora.inviteEmailLabel', undefined, lang);
      const passwordLabel = agoraT('agora.landing.passwordLabel', undefined, lang);

      actionBlock = `
        <p class="note">${escapeHtml(agoraT('agora.landing.signInPrompt', { email: invitedEmail }, lang))}</p>
        <form id="agora-auth-form" class="auth-form" novalidate>
          <label class="field">
            <span>${escapeHtml(emailLabel)}</span>
            <input type="email" id="agora-auth-email" name="email" required autocomplete="email" value="${escapeHtml(invitedEmail)}" />
          </label>
          <label class="field">
            <span>${escapeHtml(passwordLabel)}</span>
            <input type="password" id="agora-auth-password" name="password" required autocomplete="current-password" minlength="8" />
          </label>
          <div class="actions">
            <button type="submit" id="agora-auth-submit" class="btn-primary">${escapeHtml(signInCta)}</button>
            <button type="button" id="agora-auth-toggle" class="btn-link">${escapeHtml(switchToRegister)}</button>
          </div>
        </form>
        <p id="agora-status" class="status" role="status" aria-live="polite"></p>
        <script>
          (function () {
            var form = document.getElementById('agora-auth-form');
            var emailEl = document.getElementById('agora-auth-email');
            var passEl = document.getElementById('agora-auth-password');
            var submitBtn = document.getElementById('agora-auth-submit');
            var toggleBtn = document.getElementById('agora-auth-toggle');
            var status = document.getElementById('agora-status');
            if (!form || !submitBtn || !toggleBtn) return;
            var mode = 'login';
            var labels = ${JSON.stringify({
              signInCta,
              createCta,
              switchToRegister,
              switchToLogin,
              networkErr,
            })};
            toggleBtn.addEventListener('click', function () {
              mode = mode === 'login' ? 'register' : 'login';
              submitBtn.textContent = mode === 'login' ? labels.signInCta : labels.createCta;
              toggleBtn.textContent = mode === 'login' ? labels.switchToRegister : labels.switchToLogin;
              if (passEl) passEl.autocomplete = mode === 'login' ? 'current-password' : 'new-password';
              status.textContent = '';
            });
            form.addEventListener('submit', function (ev) {
              ev.preventDefault();
              var email = emailEl ? emailEl.value.trim() : '';
              var password = passEl ? passEl.value : '';
              if (!email || !password) return;
              submitBtn.disabled = true;
              status.textContent = '';
              var url = mode === 'login' ? '/api/auth/login' : '/api/auth/register';
              fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'same-origin',
                body: JSON.stringify({ email: email, password: password })
              })
                .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { return { ok: r.ok, data: d }; }); })
                .then(function (res) {
                  if (res.ok) {
                    window.location.reload();
                    return;
                  }
                  submitBtn.disabled = false;
                  status.textContent = (res.data && res.data.error) || labels.networkErr;
                })
                .catch(function () {
                  submitBtn.disabled = false;
                  status.textContent = labels.networkErr;
                });
            });
          })();
        </script>
      `;
    } else if (wrongEmail) {
      actionBlock = `
        <div class="plan-gate" role="alert">
          <p>${escapeHtml(agoraT('agora.landing.wrongEmail', { invitedEmail, currentEmail: state.userEmail ?? '' }, lang))}</p>
        </div>
        <div class="actions">
          <button type="button" id="agora-signout-btn" class="btn-primary">${escapeHtml(agoraT('agora.landing.signOutAndSwitch', undefined, lang))}</button>
          <a class="btn-secondary" href="/studio/">${escapeHtml(agoraT('agora.landing.goToStudio', undefined, lang))}</a>
        </div>
        <script>
          (function () {
            var btn = document.getElementById('agora-signout-btn');
            if (!btn) return;
            btn.addEventListener('click', function () {
              btn.disabled = true;
              fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' })
                .finally(function () { window.location.reload(); });
            });
          })();
        </script>
      `;
    } else if (!state.paid) {
      actionBlock = `
        <div class="plan-gate" role="status">
          <strong>${escapeHtml(agoraT('agora.paidGate', undefined, lang))}</strong>
          <p>${escapeHtml(agoraT('agora.landing.paidNote', { expires: expiresLabel }, lang))}</p>
        </div>
        <div class="actions">
          <a class="btn-primary" href="/account?next=${returnUrl}">${escapeHtml(agoraT('agora.landing.viewPlans', undefined, lang))}</a>
          <a class="btn-secondary" href="/studio/">${escapeHtml(agoraT('agora.landing.goToStudio', undefined, lang))}</a>
        </div>
      `;
    } else {
      const joiningCopy = agoraT('agora.landing.joining', undefined, lang);
      const couldNotAccept = agoraT('agora.landing.couldNotAccept', undefined, lang);
      const networkErr = agoraT('agora.landing.networkError', undefined, lang);
      actionBlock = `
        <p class="note">${escapeHtml(agoraT('agora.landing.signedInAs', { email: state.userEmail ?? '', book: state.bookTitle }, lang))}</p>
        <div class="actions">
          <button type="button" id="agora-accept-btn" class="btn-primary">${escapeHtml(agoraT('agora.joinCircle', undefined, lang))}</button>
        </div>
        <p id="agora-status" class="status" role="status" aria-live="polite"></p>
        <script>
          (function () {
            var btn = document.getElementById('agora-accept-btn');
            var status = document.getElementById('agora-status');
            if (!btn) return;
            var copy = ${JSON.stringify({ joiningCopy, couldNotAccept, networkErr })};
            btn.addEventListener('click', function () {
              btn.disabled = true;
              status.textContent = copy.joiningCopy;
              fetch('/api/agora/invites/${encodeURIComponent(state.token)}/accept', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'same-origin'
              })
                .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { return { ok: r.ok, status: r.status, data: d }; }); })
                .then(function (res) {
                  if (res.ok && res.data && res.data.manuscriptId) {
                    window.location.assign('/studio/?book=' + encodeURIComponent(res.data.manuscriptId));
                    return;
                  }
                  btn.disabled = false;
                  status.textContent = (res.data && res.data.error) || copy.couldNotAccept;
                })
                .catch(function () {
                  btn.disabled = false;
                  status.textContent = copy.networkErr;
                });
            });
          })();
        </script>
      `;
    }

    bodyHtml = `
      <h1>${escapeHtml(agoraT('agora.landing.headline', { book: state.bookTitle }, lang))}</h1>
      <p class="lead">
        ${escapeHtml(agoraT('agora.landing.subtitle', { owner: state.ownerName, role: roleLabel }, lang))}
      </p>
      ${actionBlock}
      <p class="footnote">${escapeHtml(agoraT('agora.landing.footerNote', undefined, lang))}</p>
    `;
  }

  return `<!doctype html>
<html lang="${escapeHtml(lang)}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <style>
    :root {
      --agora-olive: ${AGORA_OLIVE};
      --agora-cream: ${AGORA_CREAM};
      --agora-ink: ${AGORA_INK};
      --agora-border: ${AGORA_BORDER};
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
      background: var(--agora-cream);
      color: var(--agora-ink);
      font-family: Georgia, 'Times New Roman', serif;
    }
    main {
      width: 100%;
      max-width: 540px;
      background: #FFFDF7;
      border: 1px solid var(--agora-border);
      border-radius: 12px;
      overflow: hidden;
      box-shadow: 0 18px 48px rgba(69, 69, 12, 0.08);
    }
    header {
      padding: 24px 32px 18px;
      background: var(--agora-cream);
      border-bottom: 1px solid var(--agora-border);
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .agora-wordmark { height: 28px; width: auto; display: block; }
    .agora-wordmark-text {
      font-size: 22px;
      font-weight: 600;
      letter-spacing: 0.04em;
      color: var(--agora-olive);
    }
    .beuk-tag {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      font-size: 12px;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: #6B684A;
    }
    .body { padding: 32px; }
    h1 {
      margin: 0 0 14px;
      font-size: 26px;
      line-height: 1.25;
      font-weight: 600;
      color: var(--agora-ink);
    }
    .lead {
      margin: 0 0 22px;
      font-size: 16px;
      line-height: 1.65;
    }
    .note {
      margin: 0 0 16px;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      font-size: 14px;
      line-height: 1.5;
      color: #5B5942;
    }
    .auth-form {
      display: flex;
      flex-direction: column;
      gap: 12px;
      margin: 0 0 12px;
    }
    .field {
      display: flex;
      flex-direction: column;
      gap: 4px;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      font-size: 13px;
      color: #5B5942;
    }
    .field input {
      padding: 10px 12px;
      border: 1px solid var(--agora-border);
      border-radius: 6px;
      background: #FFFFFF;
      color: var(--agora-ink);
      font-size: 14px;
      font-family: inherit;
    }
    .plan-gate {
      margin: 0 0 22px;
      padding: 16px 18px;
      background: var(--agora-cream);
      border-left: 3px solid var(--agora-olive);
      border-radius: 6px;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      font-size: 14px;
      line-height: 1.55;
    }
    .plan-gate strong { display: block; margin-bottom: 6px; color: var(--agora-olive); }
    .plan-gate p { margin: 0; color: var(--agora-ink); }
    .actions { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; }
    .btn-primary {
      appearance: none;
      border: none;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 12px 24px;
      background: var(--agora-olive);
      color: var(--agora-cream);
      text-decoration: none;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      font-size: 14px;
      font-weight: 600;
      border-radius: 6px;
    }
    .btn-primary:disabled { opacity: 0.6; cursor: wait; }
    .btn-secondary {
      display: inline-flex;
      align-items: center;
      padding: 11px 18px;
      border: 1px solid var(--agora-border);
      color: var(--agora-ink);
      text-decoration: none;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      font-size: 14px;
      border-radius: 6px;
    }
    .btn-link {
      appearance: none;
      border: none;
      background: transparent;
      padding: 6px 4px;
      color: var(--agora-olive);
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      font-size: 13px;
      text-decoration: underline;
      cursor: pointer;
    }
    .status {
      margin: 14px 0 0;
      min-height: 1.2em;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      font-size: 13px;
      color: var(--agora-olive);
    }
    .footnote {
      margin: 24px 0 0;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      font-size: 12px;
      color: #7A775A;
    }
  </style>
</head>
<body>
  <main>
    <header>
      ${wordmarkHtml()}
      <span class="beuk-tag">Beuk</span>
    </header>
    <div class="body">
      ${bodyHtml}
    </div>
  </main>
</body>
</html>`;
}
