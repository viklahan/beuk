import assert from 'node:assert/strict';
import { existsSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';
import { createTestDb, startTestServer } from './helpers.js';

const ON = { arisEnabled: true, arisKeySecret: 'test-secret' };

async function get(base: string, p: string) {
  const res = await fetch(`${base}${p}`);
  return { status: res.status, type: res.headers.get('content-type') ?? '', text: await res.text() };
}

test('/byok says which parts of the studio use the key, and never in the name of Aris', async () => {
  const db = await createTestDb();
  const server = await startTestServer(db, undefined, ON);
  try {
    const page = await get(server.base, '/byok');
    assert.equal(page.status, 200);
    assert.match(page.type, /html/);
    assert.match(page.text, /<h1>BYOK: bring your own key<\/h1>/);
    assert.match(page.text, /Three places in the studio use AI[\s\S]*the \/ menu[\s\S]*a selection[\s\S]*Editorial read[\s\S]*works without your key/);
    // Aris is Beuk's own editor and uses no key (V, 2026-12-22)
    assert.doesNotMatch(page.text, /\bAris\b/);
    assert.equal((page.text.match(/<details class="byok-faq-item"/g) ?? []).length, 8);
    // the key has one entry, on the account page: this page links there and has no field for it
    assert.match(page.text, /href="\/account#ai-key"/);
    assert.match(page.text, /data-byok-signed-out/);
    const js = await get(server.base, '/byok/byok.js');
    assert.equal(js.status, 200);
    assert.match(js.type, /javascript/);
    assert.match(js.text, /\/api\/aris\/status/);
    assert.doesNotMatch(js.text, /apiKey|password|\bAris\b/);
    assert.equal((await get(server.base, '/byok/byok.css')).status, 200);
  } finally {
    await server.close();
  }
});

test('/aris leads to /byok until her own page is made; what that page was built with still answers', async () => {
  const db = await createTestDb();
  const server = await startTestServer(db, undefined, ON);
  try {
    const r = await fetch(`${server.base}/aris`, { redirect: 'manual' });
    assert.equal(r.status, 302);
    assert.equal(r.headers.get('location'), '/byok');
    for (const p of ['calling.js', 'journey.js', 'aris.css', 'cards/1']) assert.equal((await get(server.base, `/aris/${p}`)).status, 200, p);
  } finally {
    await server.close();
  }
});

test('/aris/cards/N serves the writer-dropped image, or a placeholder until then', async () => {
  const db = await createTestDb();
  const server = await startTestServer(db, undefined, ON);
  // The writer's real art may occupy any slot. It is MOVED ASIDE, never
  // overwritten or unlinked, and always put back — a test must not eat art.
  const slot3 = 'content/aris/cards/card-3.webp';
  const slot6 = 'content/aris/cards/card-6.webp';
  const aside = (f: string) => { if (existsSync(f)) renameSync(f, `${f}.test-aside`); };
  const restore = (f: string) => { if (existsSync(`${f}.test-aside`)) renameSync(`${f}.test-aside`, f); };
  aside(slot3);
  aside(slot6);
  try {
    // an empty slot: a built-in SVG placeholder, never a broken image
    const ph = await get(server.base, '/aris/cards/3');
    assert.equal(ph.status, 200);
    assert.match(ph.type, /svg/);
    assert.match(ph.text, /<svg/);
    // a dropped file wins the slot
    writeFileSync(slot6, Buffer.from([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]));
    const img = await fetch(`${server.base}/aris/cards/6`);
    assert.equal(img.status, 200);
    assert.match(img.headers.get('content-type') ?? '', /webp/);
    // only the six slots exist
    for (const bad of ['0', '7', 'x', '1.webp']) assert.equal((await get(server.base, `/aris/cards/${bad}`)).status, 404);
  } finally {
    try { unlinkSync(slot6); } catch { /* our dummy, if it was written */ }
    restore(slot3);
    restore(slot6);
    await server.close();
  }
});

test('/byok and /aris are 404 when the feature is off', async () => {
  const db = await createTestDb();
  const server = await startTestServer(db);
  try {
    assert.equal((await get(server.base, '/aris')).status, 404);
    assert.equal((await get(server.base, '/byok')).status, 404);
    assert.equal((await get(server.base, '/byok/byok.js')).status, 404);
    assert.equal((await get(server.base, '/aris/aris.css')).status, 404);
    assert.equal((await get(server.base, '/aris/calling.js')).status, 404);
    assert.equal((await get(server.base, '/aris/journey.js')).status, 404);
    assert.equal((await get(server.base, '/aris/cards/1')).status, 404);
  } finally {
    await server.close();
  }
});

test('the sitemap, service workers and Caddyfile carry /byok', async () => {
  const db = await createTestDb();
  const off = await startTestServer(db);
  const on = await startTestServer(db, undefined, ON);
  try {
    // Listed only when the page exists (the /support pattern): never a 404 in the sitemap.
    assert.match((await get(on.base, '/sitemap.xml')).text, /\/byok</);
    assert.doesNotMatch((await get(off.base, '/sitemap.xml')).text, /\/byok</);
  } finally {
    await on.close();
    await off.close();
  }
  // 1.0's assets copy of its worker still caches, so /byok is on its straight-to-the-network list.
  assert.match(readFileSync('client/assets/sw.js', 'utf8'), /\|aris\|byok\)/, 'client/assets/sw.js');
  // The root worker retired itself with the 2.0 switch (v23): it answers no fetch at all, so /byok, like every
  // address, goes to the network and needs no entry in a list (tests/sw-retire.test.ts runs that worker).
  assert.doesNotMatch(readFileSync('client/sw.js', 'utf8'), /respondWith\s*\(/, 'client/sw.js answers no fetch');
  assert.match(readFileSync('Caddyfile', 'utf8'), /@byok path \/byok \/byok\/\*\s+handle @byok \{\s*reverse_proxy app:3000/);
  assert.match(readFileSync('Caddyfile', 'utf8'), /@aris path \/aris \/aris\/\*\s+handle @aris \{\s*reverse_proxy app:3000/);
});
