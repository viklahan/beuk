/**
 * Agora Part 1 — Olive & Cream invite landing page (`/agora/invite/:token`).
 *
 * Authority: 2026-11-25-agora-design.md ("Inviting, joining, roles, leaving, removal"):
 *  - Branded in Agora's Olive & Cream (#45450C, #F9F1DD, #2B2B1E) with the named
 *    wordmark image slot (`alt="Agora"`).
 *  - Headline: "You're invited into the circle of <book>".
 *  - Signed-out visitors are guided to sign in or create an account and come right back.
 *  - Trial / unpaid visitors see "Agora is part of the paid plan" with a clear path
 *    to subscribe while keeping the invitation alive for its 14-day window.
 *  - Paid signed-in visitors click "Join the circle", which POSTs to
 *    `/api/agora/invites/:token/accept` and opens the book in Studio.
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
import type { AgoraRole } from './types.js';

export type InviteLandingState =
  | {
      kind: 'valid';
      token: string;
      bookTitle: string;
      ownerName: string;
      role: AgoraRole;
      expiresAt: string;
      signedIn: boolean;
      userEmail?: string;
      paid: boolean;
      alreadyMember?: boolean;
      manuscriptId?: string;
    }
  | {
      kind: 'invalid';
      reason: 'not_found' | 'expired' | 'revoked' | 'accepted' | 'disabled';
    };

function wordmarkHtml(): string {
  if (existsSync(AGORA_WORDMARK_ASSET_PATH)) {
    return `<img src="/assets/agora-wordmark.png" alt="Agora" class="agora-wordmark" />`;
  }
  return `<span class="agora-wordmark-text" role="img" aria-label="Agora">Agora</span>`;
}

export function renderAgoraInviteLanding(state: InviteLandingState): string {
  const title =
    state.kind === 'valid'
      ? `You're invited into the circle of ${state.bookTitle} — Agora`
      : 'Invitation — Agora';

  let bodyHtml: string;

  if (state.kind === 'invalid') {
    const messages: Record<typeof state.reason, { heading: string; copy: string }> = {
      not_found: {
        heading: 'This invitation could not be found',
        copy: 'Check the link in your email, or ask the book owner to send a fresh invitation.',
      },
      expired: {
        heading: 'This invitation has expired',
        copy: 'Agora invitations keep for 14 days. Ask the book owner to send a new invitation.',
      },
      revoked: {
        heading: 'This invitation was revoked',
        copy: 'The book owner cancelled this invitation before it was used.',
      },
      accepted: {
        heading: 'This invitation has already been used',
        copy: 'If you already joined this circle, open Beuk Studio to find the book on your shelf.',
      },
      disabled: {
        heading: 'Agora is not enabled on this server',
        copy: 'Live co-writing is currently turned off here.',
      },
    };
    const m = messages[state.reason];
    bodyHtml = `
      <h1>${escapeHtml(m.heading)}</h1>
      <p class="lead">${escapeHtml(m.copy)}</p>
      <div class="actions">
        <a class="btn-secondary" href="/studio/">Go to Beuk Studio</a>
      </div>
    `;
  } else {
    const roleLabel = roleDisplayLabel(state.role);
    const expiresLabel = new Date(state.expiresAt).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
    const returnUrl = encodeURIComponent(`/agora/invite/${state.token}`);

    let actionBlock: string;
    if (state.alreadyMember && state.manuscriptId) {
      actionBlock = `
        <p class="note">You are already in this circle.</p>
        <div class="actions">
          <a class="btn-primary" href="/studio/?book=${encodeURIComponent(state.manuscriptId)}">Open in Beuk Studio</a>
        </div>
      `;
    } else if (!state.signedIn) {
      actionBlock = `
        <p class="note">Sign in or create a Beuk account to join this circle. You will come right back to this invitation.</p>
        <div class="actions">
          <a class="btn-primary" href="/?next=${returnUrl}">Sign in to join</a>
        </div>
      `;
    } else if (!state.paid) {
      actionBlock = `
        <div class="plan-gate" role="status">
          <strong>Agora is part of the paid plan</strong>
          <p>Your invitation stays open until ${escapeHtml(expiresLabel)}. Subscribe to a paid Beuk plan to join this circle — Beuk&#39;s free trial does not include Agora.</p>
        </div>
        <div class="actions">
          <a class="btn-primary" href="/account?next=${returnUrl}">See paid plan</a>
          <a class="btn-secondary" href="/studio/">Back to Studio</a>
        </div>
      `;
    } else {
      actionBlock = `
        <p class="note">Signed in as <strong>${escapeHtml(state.userEmail ?? '')}</strong>.</p>
        <div class="actions">
          <button type="button" id="agora-accept-btn" class="btn-primary">Join the circle</button>
        </div>
        <p id="agora-status" class="status" role="status" aria-live="polite"></p>
        <script>
          (function () {
            var btn = document.getElementById('agora-accept-btn');
            var status = document.getElementById('agora-status');
            if (!btn) return;
            btn.addEventListener('click', function () {
              btn.disabled = true;
              status.textContent = 'Joining the circle…';
              fetch('/api/agora/invites/${encodeURIComponent(state.token)}/accept', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'same-origin'
              })
                .then(function (r) { return r.json().then(function (d) { return { ok: r.ok, status: r.status, data: d }; }); })
                .then(function (res) {
                  if (res.ok && res.data && res.data.manuscriptId) {
                    status.textContent = 'Joined. Opening Beuk Studio…';
                    window.location.assign('/studio/?book=' + encodeURIComponent(res.data.manuscriptId));
                    return;
                  }
                  btn.disabled = false;
                  status.textContent = (res.data && res.data.error) || 'Could not join this circle.';
                })
                .catch(function () {
                  btn.disabled = false;
                  status.textContent = 'Network error. Please try again.';
                });
            });
          })();
        </script>
      `;
    }

    bodyHtml = `
      <p class="eyebrow">You&#39;re invited into the circle of</p>
      <h1>${escapeHtml(state.bookTitle)}</h1>
      <p class="lead">
        <strong>${escapeHtml(state.ownerName)}</strong> asked you into the circle of
        <em>${escapeHtml(state.bookTitle)}</em>, as a <strong>${escapeHtml(roleLabel)}</strong>.
        Let&#39;s collaborate and write together.
      </p>
      ${actionBlock}
      <p class="footnote">This invitation keeps until ${escapeHtml(expiresLabel)}.</p>
    `;
  }

  return `<!doctype html>
<html lang="en">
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
    .eyebrow {
      margin: 0 0 6px;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      font-size: 13px;
      letter-spacing: 0.02em;
      color: #6B684A;
    }
    h1 {
      margin: 0 0 16px;
      font-size: 28px;
      line-height: 1.25;
      font-weight: 600;
      color: var(--agora-ink);
    }
    .lead {
      margin: 0 0 24px;
      font-size: 16px;
      line-height: 1.65;
    }
    .note {
      margin: 0 0 18px;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      font-size: 14px;
      line-height: 1.5;
      color: #5B5942;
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
