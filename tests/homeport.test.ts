import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTestDb, startTestServer } from './helpers.js';

/* /homeport: the studio's Homeport button as an address, and its link on Help's support block. */

test('/homeport redirects 302 to /?home, keeping any query after it', async () => {
  const db = await createTestDb();
  const s = await startTestServer(db);
  try {
    for (const [from, to] of [
      ['/homeport', '/?home'],
      ['/homeport/', '/?home'],
      ['/homeport?utm_source=help', '/?home&utm_source=help'],
    ] as const) {
      const r = await fetch(`${s.base}${from}`, { redirect: 'manual' });
      assert.equal(r.status, 302, from);
      assert.equal(r.headers.get('location'), to, from);
    }
  } finally {
    await s.close();
  }
});

test('Help support section carries the Homeport link, with and without SUPPORT_EMAIL', async () => {
  for (const supportEmail of ['shelf@example.com', null]) {
    const db = await createTestDb();
    const s = await startTestServer(db, undefined, { supportEmail });
    try {
      const html = await (await fetch(`${s.base}/help/`)).text();
      const section = html.match(/<section class="h-support" id="support"[\s\S]*?<\/section>/)?.[0] ?? '';
      assert.ok(section, `${supportEmail}: section#support is on the page`);
      assert.match(section, /<a href="\/homeport"[^>]*>Homeport<\/a>: Beuk's home page/, `${supportEmail}: the Homeport link`);
      if (supportEmail) assert.match(section, /Write to a human|mailto:/);
      else assert.doesNotMatch(section, /mailto:|Write to a human|When the guides run out/, 'no human promised without an address');
    } finally {
      await s.close();
    }
  }
});

test('Homeport is first in the header of the Help home, a guide, the dictionary and the changelog', async () => {
  const db = await createTestDb();
  const s = await startTestServer(db);
  try {
    for (const at of ['/help/', '/help/check-your-book', '/help/errors', '/changelog']) {
      const html = await (await fetch(s.base + at)).text();
      assert.match(html, /<nav class="hh-nav"[^>]*><a class="nav-homeport" href="\/homeport" aria-label="Homeport — Beuk’s home page"><svg[^>]*aria-hidden="true">[\s\S]*?<\/svg>Homeport<\/a>/, at);
    }
  } finally {
    await s.close();
  }
});
