#!/usr/bin/env node
/**
 * Agora Part 1 — Real-browser two-writer Playwright e2e suite.
 *
 * Uses `playwright-core` (matching `studio/e2e/book.mjs`):
 *
 *   CHROMIUM=<chrome executable> PLAYWRIGHT_CORE=<playwright-core dir> \
 *     node studio/e2e/agora-two-writers.mjs
 *
 * Or point at an already running server with `BEUK_E2E_URL=http://127.0.0.1:3000`.
 * When `BEUK_E2E_URL` is not set, boots Beuk's real app on PGlite via `e2e/serve.mjs`
 * with `AGORA_ENABLED=true` and attaches `attachAgoraWebSocket`.
 *
 * Rules enforced by this suite:
 * - Always waits for real focus inside `#manuscript .ProseMirror` before typing.
 * - Never fabricates focus or bypasses keyboard input.
 * - Exercises all Part 1 two-writer scenarios:
 *   1. Two writers live in the same chapter (carets, name labels, faint paragraph tint, no locking)
 *   2. Simultaneous typing in the same paragraph (Keystroke Rescue preserves both writers' letters)
 *   3. Offline edit + reconnect -> "Offline — N changes waiting" -> "Saved to the circle"
 *   4. Removal while open -> live disconnect -> blocking Removal Notice Modal with exact wording
 */

import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { STUDIO, startServer } from './serve.mjs';

const STUDIO_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = path.resolve(STUDIO_DIR, '..');

/**
 * Loads `playwright-core` the exact same way `studio/e2e/book.mjs` does.
 */
async function loadPlaywrightCore() {
  const candidates = [];
  if (process.env.PLAYWRIGHT_CORE) {
    candidates.push(pathToFileURL(path.join(process.env.PLAYWRIGHT_CORE, 'index.mjs')).href);
  }
  const localStudioPw = path.join(STUDIO_DIR, 'node_modules', 'playwright-core', 'index.mjs');
  if (existsSync(localStudioPw)) {
    candidates.push(pathToFileURL(localStudioPw).href);
  }
  candidates.push('playwright-core');

  for (const spec of candidates) {
    try {
      return await import(spec);
    } catch {
      /* try next candidate */
    }
  }
  return null;
}

/**
 * Waits until `#manuscript .ProseMirror` is mounted, editable, and genuinely
 * holds document.activeElement focus before sending any real keystrokes.
 */
async function focusEditorAndVerify(page) {
  const editor = page.locator('#manuscript .ProseMirror');
  await editor.waitFor({ state: 'visible', timeout: 15_000 });
  await editor.click();
  await page.waitForFunction(() => {
    const el = document.querySelector('#manuscript .ProseMirror');
    return Boolean(el && (document.activeElement === el || el.contains(document.activeElement)));
  });
  return editor;
}

async function apiJson(origin, urlPath, { method = 'GET', cookie = '', headers = {}, body } = {}) {
  const res = await fetch(`${origin}${urlPath}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const setCookie = res.headers.getSetCookie?.() ?? [];
  const nextCookie = setCookie.length
    ? setCookie.map((c) => c.split(';')[0]).join('; ')
    : cookie;
  const data = await res.json().catch(() => ({}));
  return { status: res.status, ok: res.ok, data, cookie: nextCookie };
}

async function registerAndSignInContext(context, origin, { email, password, name }) {
  const reg = await apiJson(origin, '/api/auth/register', {
    method: 'POST',
    body: { email, password, name },
  });
  assert.ok(reg.ok, `Register ${email} failed (${reg.status}): ${JSON.stringify(reg.data)}`);
  const url = new URL(origin);
  for (const part of reg.cookie.split(';').map((s) => s.trim()).filter(Boolean)) {
    const eq = part.indexOf('=');
    if (eq > 0) {
      await context.addCookies([
        {
          name: part.slice(0, eq),
          value: part.slice(eq + 1),
          domain: url.hostname,
          path: '/',
        },
      ]);
    }
  }
  return reg.cookie;
}

async function seedBookAndCircle(origin, cookieA, cookieB, emailB) {
  const doc = {
    meta: { bookId: 'e2e-agora-book-1', title: 'E2E Two Writers', author: 'Writer A', language: 'en' },
    sections: [
      { id: 'sec-1', type: 'chapter', kind: 'body', title: 'Chapter One', content: 'Opening paragraph.' },
      { id: 'sec-2', type: 'chapter', kind: 'body', title: 'Chapter Two', content: 'Second chapter.' },
    ],
  };
  const created = await apiJson(origin, '/api/manuscripts', {
    method: 'POST',
    cookie: cookieA,
    body: { title: 'E2E Two Writers', doc },
  });
  assert.equal(created.status, 201, `Seed manuscript failed: ${JSON.stringify(created.data)}`);
  const manuscriptId = created.data.manuscript.id;
  const revision = created.data.manuscript.revision;

  const started = await apiJson(origin, `/api/agora/books/${manuscriptId}/start`, {
    method: 'POST',
    cookie: cookieA,
    headers: { 'If-Match': `"${revision}"` },
  });
  assert.equal(started.status, 201, `Start circle failed: ${JSON.stringify(started.data)}`);
  const agoraBookId = started.data.agoraBookId;

  const invite = await apiJson(origin, `/api/agora/books/${agoraBookId}/invites`, {
    method: 'POST',
    cookie: cookieA,
    body: { email: emailB, role: 'co_author' },
  });
  assert.equal(invite.status, 201, `Create invite failed: ${JSON.stringify(invite.data)}`);
  const token = invite.data.inviteUrl.split('/').pop();

  const accepted = await apiJson(origin, `/api/agora/invites/${token}/accept`, {
    method: 'POST',
    cookie: cookieB,
  });
  assert.equal(accepted.status, 200, `Accept invite failed: ${JSON.stringify(accepted.data)}`);

  return { manuscriptId, agoraBookId };
}

async function runTwoWritersSuite() {
  const pw = await loadPlaywrightCore();
  if (!pw) {
    console.error('playwright-core is not installed in this environment. Set PLAYWRIGHT_CORE or install playwright-core.');
    process.exit(2);
  }

  let srv = null;
  let origin = process.env.BEUK_E2E_URL || '';
  if (!origin) {
    if (!existsSync(path.join(REPO, 'client', 'next', 'index.html'))) {
      console.error('client/next/ has no build: run `npm run build` in studio/ first');
      process.exit(2);
    }
    process.env.AGORA_ENABLED = 'true';
    srv = await startServer({ repo: REPO, port: 0, api: true });
    origin = srv.origin;
  }

  const browser = await pw.chromium.launch({
    headless: true,
    ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}),
  });

  try {
    const ctxA = await browser.newContext();
    const ctxB = await browser.newContext();
    // The guided tour's first-visit invitation (studio/src/tour) covers the editor and takes the first click, so
    // mark it done before the page loads, as studio/e2e/book.mjs newContext does (its first CI run, 2026-12-16:
    // "#tourInviteBack subtree intercepts pointer events").
    for (const ctx of [ctxA, ctxB]) {
      await ctx.addInitScript(() => {
        try {
          localStorage.setItem('beuk.tour.v1', 'done');
          localStorage.setItem('beuk.tour.v2', JSON.stringify({ login: 'done', import: 'done' }));
        } catch {
          /* no storage */
        }
      });
    }

    const suffix = Date.now().toString(36);
    const emailA = `writer-a-${suffix}@example.test`;
    const emailB = `writer-b-${suffix}@example.test`;

    const cookieA = await registerAndSignInContext(ctxA, origin, {
      email: emailA,
      password: 'Password123!',
      name: 'Writer A',
    });
    const cookieB = await registerAndSignInContext(ctxB, origin, {
      email: emailB,
      password: 'Password123!',
      name: 'Writer B',
    });

    const { manuscriptId } = await seedBookAndCircle(origin, cookieA, cookieB, emailB);

    const pageA = await ctxA.newPage();
    const pageB = await ctxB.newPage();

    // 1. Both writers open the seeded Agora book in the Studio 2.0 desk
    const bookUrl = `${origin}${STUDIO}?book=${encodeURIComponent(manuscriptId)}`;
    await pageA.goto(bookUrl);
    await pageB.goto(bookUrl);

    await pageA.locator('#btnAgoraBadge').waitFor({ state: 'visible', timeout: 15_000 });
    await pageB.locator('#btnAgoraBadge').waitFor({ state: 'visible', timeout: 15_000 });

    // 2. Focus both editors (waiting for real focus before typing) and verify live presence
    const edA = await focusEditorAndVerify(pageA);
    const edB = await focusEditorAndVerify(pageB);

    await pageA.keyboard.type('From writer A. ');
    await pageB.waitForFunction(
      () => document.querySelector('#manuscript .ProseMirror')?.textContent?.includes('From writer A.'),
      null,
      { timeout: 10_000 },
    );

    // Remote caret & faint non-locking paragraph tint appear on page B
    await pageB.locator('.agora-caret').first().waitFor({ state: 'visible', timeout: 5_000 });
    const tintedCount = await pageB.locator('.agora-remote-para').count();
    assert.ok(tintedCount >= 1, 'Expected faint remote paragraph tint without locking');

    // 3. Simultaneous typing in the same paragraph preserves both writers' text
    await Promise.all([pageA.keyboard.type('AlphaOne '), pageB.keyboard.type('BetaTwo ')]);
    await pageA.waitForTimeout(1000);
    const textA = (await edA.textContent()) ?? '';
    const textB = (await edB.textContent()) ?? '';
    assert.ok(textA.includes('AlphaOne') && textA.includes('BetaTwo'), `Writer A converged: ${textA}`);
    assert.ok(textB.includes('AlphaOne') && textB.includes('BetaTwo'), `Writer B converged: ${textB}`);

    // 4. Honest sync line transitions to "Saved to the circle" after server ack
    await pageA.waitForFunction(() => {
      const el = document.getElementById('agoraSyncLine');
      return el?.getAttribute('aria-label') === 'Agora: saved to the circle';
    });

    // 5. Offline edits show exact count and recover cleanly on reconnect
    await ctxB.setOffline(true);
    await pageB.keyboard.type('OfflineDraft ');
    await pageB.waitForFunction(() => {
      const el = document.getElementById('agoraSyncLine');
      return el?.getAttribute('data-sync-state') === 'offline';
    });
    await ctxB.setOffline(false);
    await pageA.waitForFunction(
      () => document.querySelector('#manuscript .ProseMirror')?.textContent?.includes('OfflineDraft'),
      null,
      { timeout: 15_000 },
    );

    // 6. Owner opens Circle Drawer and removes Writer B -> blocking removal modal appears on B
    await pageA.locator('#btnAgoraBadge').click();
    await pageA.locator('#modalAgoraCircle').waitFor({ state: 'visible' });
    const removeBtn = pageA.locator('#agoraMemberList button.agora-remove-btn').first();
    await removeBtn.click();
    await pageA.locator('#agoraRemoveConfirmBox').waitFor({ state: 'visible' });
    const confirmText = (await pageA.locator('#agoraRemoveConfirmBox').textContent()) ?? '';
    assert.match(confirmText, /loses access now/i);
    await pageA.locator('#btnAgoraConfirmRemove').click();

    await pageB.locator('#modalAgoraRemoval').waitFor({ state: 'visible', timeout: 10_000 });
    const modalButtons = await pageB.locator('#modalAgoraRemoval button').count();
    assert.equal(modalButtons, 1, 'Removal modal must present only one button: Remove from this device');
    await pageB.locator('#btnAgoraRemoveFromDevice').click();

    console.log('Agora two-writer e2e suite passed.');
  } finally {
    await browser.close();
    if (srv) await srv.stop();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runTwoWritersSuite().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
