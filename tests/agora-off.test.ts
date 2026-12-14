import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { buildApp } from '../src/app.js';
import { loadAgoraConfig } from '../src/agora/types.js';
import { loadConfig } from '../src/config.js';
import type { Db } from '../src/db.js';
import { createTestDb, startTestServer, testConfig, type TestServer } from './helpers.js';

/* Agora Part 1's switch (port of Gemini's drop, 2026-12-12). AGORA_ENABLED is off unless it is "true" or "1".
   With it off, src/app.ts builds no hub and mounts no Agora router, and src/index.ts attaches no /agora upgrade
   (it only does so when app.locals.agoraHub exists). These tests hold that on the real app, as buildApp makes
   it, and show the same requests answer once the switch is on, so the 404s are the switch's and not a typo's. */

const root = path.resolve(import.meta.dirname, '..');

/** Every Agora route the drop's routers define, with a dummy id where a parameter is. */
const AGORA_REQUESTS: Array<[method: string, path: string]> = [
  ['GET', '/api/agora/status'],
  ['GET', '/api/agora/books'],
  ['POST', '/api/agora/books/m-1/start'],
  ['GET', '/api/agora/books/b-1'],
  ['POST', '/api/agora/books/b-1/invites'],
  ['DELETE', '/api/agora/books/b-1/invites/i-1'],
  ['POST', '/api/agora/invites/tok/accept'],
  ['PATCH', '/api/agora/books/b-1/members/u-1'],
  ['DELETE', '/api/agora/books/b-1/members/u-1'],
  ['POST', '/api/agora/books/b-1/leave'],
  ['POST', '/api/agora/books/b-1/ack-removal'],
  ['GET', '/api/agora/books/b-1/snapshots'],
  ['POST', '/api/agora/books/b-1/snapshots'],
  ['GET', '/api/agora/books/b-1/snapshots/s-1'],
  ['POST', '/api/agora/books/b-1/snapshots/s-1/restore'],
  ['GET', '/api/agora/books/b-1/pictures/abc'],
  ['PUT', '/api/agora/books/b-1/pictures/abc'],
  ['GET', '/agora/invite/tok'],
];

let db: Db;
let off: TestServer;
let on: TestServer;
let offCookie = '';
let onCookie = '';

async function signUp(base: string, email: string): Promise<string> {
  const r = await fetch(`${base}/api/auth/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: 'correct horse battery' }),
  });
  assert.equal(r.status, 201, await r.text());
  const c = (r.headers.getSetCookie?.() ?? []).find((x) => x.startsWith('beuk_session='));
  assert.ok(c, 'signed in');
  return c.split(';')[0]!;
}

before(async () => {
  db = await createTestDb();
  off = await startTestServer(db);
  on = await startTestServer(db, undefined, { agora: loadAgoraConfig({ AGORA_ENABLED: 'true' }, 'http://localhost') });
  offCookie = await signUp(off.base, 'off@agora-off.example.com');
  onCookie = await signUp(on.base, 'on@agora-off.example.com');
});

after(async () => {
  await off.close();
  await on.close();
});

test('the switch is off by default: loadConfig with AGORA_ENABLED unset, "false" or "0" is off; "true" and "1" are on', () => {
  const base = { DATABASE_URL: 'postgres://x' } as NodeJS.ProcessEnv;
  assert.equal(loadConfig(base).agora.enabled, false, 'unset');
  assert.equal(loadConfig({ ...base, AGORA_ENABLED: 'false' }).agora.enabled, false);
  assert.equal(loadConfig({ ...base, AGORA_ENABLED: '0' }).agora.enabled, false);
  assert.equal(loadConfig({ ...base, AGORA_ENABLED: 'true' }).agora.enabled, true);
  assert.equal(loadConfig({ ...base, AGORA_ENABLED: '1' }).agora.enabled, true);
  assert.equal(testConfig().agora.enabled, false, 'every other server test runs with it off');
});

test('off: no hub is built (app.locals.agoraHub is undefined); on: it is', async () => {
  const offApp = buildApp({ db, config: testConfig(), shareLook: false });
  assert.equal(offApp.locals.agoraHub, undefined);
  const onApp = buildApp({
    db,
    config: testConfig({ agora: loadAgoraConfig({ AGORA_ENABLED: 'true' }, 'http://localhost') }),
    shareLook: false,
  });
  assert.ok(onApp.locals.agoraHub, 'the hub exists when the switch is on');
  await (onApp.locals.agoraHub as { shutdown(): Promise<void> }).shutdown();
});

test('off: src/index.ts attaches the /agora upgrade only when the switch is on and the hub exists', () => {
  // index.ts runs a real server and cannot be imported by a test; this reads the gate around attachAgoraWebSocket
  // and verifies wsServer.ts registers the sole upgrade listener inside attachAgoraWebSocket.
  const indexSrc = readFileSync(path.join(root, 'src', 'index.ts'), 'utf8');
  const gate = indexSrc.indexOf('if (config.agora.enabled && agoraHub) {');
  const attachCall = indexSrc.indexOf('attachAgoraWebSocket(server');
  assert.ok(gate > 0, 'the gate is there');
  assert.ok(attachCall > gate, 'attachAgoraWebSocket(server, ...) is called inside the gate');
  assert.equal(indexSrc.split('attachAgoraWebSocket(server').length - 1, 1, 'attachAgoraWebSocket is called once');
  assert.equal(
    indexSrc.split("server.on('upgrade'").length - 1,
    0,
    'index.ts adds no direct server.on("upgrade") listener of its own',
  );

  const wsSrc = readFileSync(path.join(root, 'src', 'agora', 'wsServer.ts'), 'utf8');
  const fnStart = wsSrc.indexOf('export function attachAgoraWebSocket(');
  const listener = wsSrc.indexOf("server.on('upgrade'");
  assert.ok(fnStart > 0, 'attachAgoraWebSocket exists in src/agora/wsServer.ts');
  assert.ok(listener > fnStart, 'server.on("upgrade") is registered inside attachAgoraWebSocket');
  assert.equal(
    wsSrc.split("server.on('upgrade'").length - 1,
    1,
    'wsServer.ts registers server.on("upgrade") exactly once',
  );
});

test('off: no Agora route answers, signed in or not (every one is the app\'s ordinary 404)', async () => {
  for (const [method, p] of AGORA_REQUESTS) {
    for (const cookie of [offCookie, '']) {
      const r = await fetch(`${off.base}${p}`, {
        method,
        headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
        body: method === 'GET' || method === 'DELETE' ? undefined : '{}',
      });
      const text = await r.text();
      assert.equal(r.status, 404, `${method} ${p}${cookie ? ' (signed in)' : ''} answered ${r.status}`);
      assert.doesNotMatch(text, /--agora-olive|agora-wordmark|"enabled":/, `${method} ${p}: the 404 is not an Agora page`);
    }
  }
});

test('on (the contrast): the same app answers the Agora routes', async () => {
  const status = await fetch(`${on.base}/api/agora/status`, { headers: { cookie: onCookie } });
  assert.equal(status.status, 200, await status.clone().text());
  const body = (await status.json()) as { enabled?: boolean };
  assert.equal(body.enabled, true);
  const landing = await fetch(`${on.base}/agora/invite/tok`);
  assert.equal(landing.status, 404, 'an unknown invite');
  assert.match(await landing.text(), /--agora-olive/, 'answered by the Agora landing page, not the app 404');
});

test('on: a malformed id is answered 404 at once (it used to leave the request unanswered on an unhandled rejection)', async () => {
  for (const p of ['/api/agora/books/b-1', '/api/agora/books/b-1/snapshots', '/api/agora/books/b-1/snapshots/s-1', '/api/agora/books/b-1/pictures/abc']) {
    const r = await fetch(`${on.base}${p}`, { headers: { cookie: onCookie }, signal: AbortSignal.timeout(5000) });
    assert.equal(r.status, 404, `${p} answered ${r.status}`);
  }
});
