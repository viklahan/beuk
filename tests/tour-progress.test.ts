import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readZip } from '../src/housekeeping/packages.js';
import { Client, createTestDb, registerUser, startTestServer } from './helpers.js';

/* The guided tour's progress per account (migration 033, user_tour_state): read back on GET /api/auth/me, written by
   PATCH /api/auth/tour, in "Download all my data" as tour.json, and gone with "Delete my account". */

test('tour progress: /api/auth/me carries it for a session; PATCH /api/auth/tour validates and stores each track', async () => {
  const db = await createTestDb();
  const s = await startTestServer(db);
  try {
    // Not signed in: refused
    const anon = new Client(s.base);
    assert.equal((await anon.request('PATCH', '/api/auth/tour', { track: 'login', status: 'done' })).status, 401);

    const c = new Client(s.base);
    assert.equal((await registerUser(c, 'tour-author@example.com')).status, 201);

    // A new account: both tracks pending, email not confirmed; this test server sends no mail, so no confirmation gate
    const me1 = await c.get('/api/auth/me');
    assert.equal(me1.status, 200);
    assert.equal(me1.body.emailConfirmed, false);
    assert.equal(me1.body.emailVerificationRequired, false);
    assert.deepEqual(me1.body.tour, { login: 'pending', import: 'pending' });
    const uid = (me1.body.user as { id: string }).id;

    // An unknown track or status is refused, and nothing is stored
    assert.equal((await c.request('PATCH', '/api/auth/tour', { track: 'unknown', status: 'done' })).status, 400);
    assert.equal((await c.request('PATCH', '/api/auth/tour', { track: 'login', status: 'finished' })).status, 400);
    assert.equal((await db.query('select 1 from user_tour_state where user_id = $1', [uid])).rows.length, 0);

    const p1 = await c.request('PATCH', '/api/auth/tour', { track: 'login', status: 'done' });
    assert.equal(p1.status, 200);
    assert.deepEqual(p1.body, { ok: true, tour: { login: 'done', import: 'pending' } });
    const p2 = await c.request('PATCH', '/api/auth/tour', { track: 'import', status: 'skipped' });
    assert.equal(p2.status, 200);
    assert.deepEqual(p2.body, { ok: true, tour: { login: 'done', import: 'skipped' } });

    // Once the email is confirmed, /me says so, with the stored progress
    await db.query('update users set email_confirmed_at = now() where id = $1', [uid]);
    const me2 = await c.get('/api/auth/me');
    assert.equal(me2.body.emailConfirmed, true);
    assert.deepEqual(me2.body.tour, { login: 'done', import: 'skipped' });

    // Another writer's progress is their own
    const other = new Client(s.base);
    await registerUser(other, 'other-tour@example.com');
    assert.deepEqual((await other.get('/api/auth/me')).body.tour, { login: 'pending', import: 'pending' });
  } finally {
    await s.close();
  }
});

test('tour progress belongs to the account: in "Download all my data" and gone with "Delete my account"', async () => {
  const db = await createTestDb();
  const s = await startTestServer(db);
  try {
    const c = new Client(s.base);
    await registerUser(c, 'leaving-tour@example.com');
    assert.equal((await c.request('PATCH', '/api/auth/tour', { track: 'import', status: 'done' })).status, 200);

    const zip = await c.download('/api/account/export');
    assert.equal(zip.status, 200);
    const entry = readZip(zip.bytes).find((e) => e.name === 'tour.json');
    assert.ok(entry, 'tour.json is in the export');
    const tour = JSON.parse(entry.data.toString('utf8')) as { login: string; import: string; updatedAt: string };
    assert.equal(tour.login, 'pending');
    assert.equal(tour.import, 'done');
    assert.match(tour.updatedAt, /^\d{4}-\d{2}-\d{2}T/);

    const del = await c.post('/api/account/delete', { currentPassword: 'correct horse battery', confirmPhrase: 'delete my account' });
    assert.equal(del.status, 200);
    assert.equal((del.body.removed as Record<string, number>).user_tour_state, 1);
    assert.equal(Number((await db.query<{ n: number }>('select count(*)::int as n from user_tour_state')).rows[0].n), 0);
  } finally {
    await s.close();
  }
});
