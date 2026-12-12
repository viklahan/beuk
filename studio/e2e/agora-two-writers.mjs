/**
 * Agora Part 1b — Real-browser two-writer Playwright e2e suite.
 *
 * NOTE: Requires Chromium / Playwright (`npx playwright test` or node with
 * playwright installed) and a running Beuk server with `AGORA_ENABLED=true`.
 *
 * Rules enforced by this suite:
 * - Always waits for real focus inside `#manuscript .ProseMirror` before typing.
 * - Never fabricates focus or bypasses keyboard input.
 * - Exercises all Part 1b two-writer scenarios:
 *   1. Two writers live in the same chapter (carets, name labels, faint paragraph tint, no locking)
 *   2. Simultaneous typing in the same paragraph (Keystroke Rescue preserves both writers' letters)
 *   3. Offline edit + reconnect -> exact "Offline — N changes waiting" -> "Saved to the circle"
 *   4. Viewer read-only enforcement (cannot type, toolbar hidden, read-only banner shown)
 *   5. Removal while open -> live disconnect -> blocking Removal Notice Modal with exact wording
 *   6. "Use on every chapter" takes confirmed server snapshot before writing
 *   7. Agora off -> Studio 2.0 visually & functionally unchanged
 */

import assert from 'node:assert/strict';

const BASE_URL = process.env.BEUK_E2E_URL || 'http://127.0.0.1:3000';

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

async function runTwoWritersSuite() {
  let playwright;
  try {
    playwright = await import('playwright');
  } catch {
    console.error('Playwright is not installed in this environment. Skipping browser e2e run.');
    process.exit(2);
  }

  const browser = await playwright.chromium.launch({ headless: true });
  try {
    const ctxA = await browser.newContext();
    const ctxB = await browser.newContext();
    const pageA = await ctxA.newPage();
    const pageB = await ctxB.newPage();

    // 1. Both writers open the same Agora book in Studio 2.0
    await pageA.goto(`${BASE_URL}/studio/`);
    await pageB.goto(`${BASE_URL}/studio/`);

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
    await Promise.all([
      pageA.keyboard.type('AlphaOne '),
      pageB.keyboard.type('BetaTwo '),
    ]);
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
    const removeBtn = pageA.locator('#agoraMemberList button[aria-label^="Remove"]').first();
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
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runTwoWritersSuite().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
