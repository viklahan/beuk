import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTestDb } from './helpers.js';

/**
 * The share remembers its look: the schema of migrations/032_share_look.sql,
 * row by row through SQL. Four nullable columns on shares; null means the
 * share was made before the look existed.
 */

const db = await createTestDb();

async function newShare(email: string): Promise<string> {
  const u = await db.query<{ id: string }>(
    `insert into users (email, password_hash) values ($1, 'x') returning id`,
    [email],
  );
  const s = await db.query<{ id: string }>(
    `insert into shares (owner_id, token_hash, title, snapshot)
     values ($1, $2, 'Look Book', '{}'::jsonb) returning id`,
    [u.rows[0].id, `hash-${email}`],
  );
  return s.rows[0].id;
}

test('a share made before the look has no look status', async () => {
  const id = await newShare('before@example.com');
  const r = await db.query<{ look: unknown; look_status: string | null; look_why: string | null; look_started_at: unknown }>(
    'select look, look_status, look_why, look_started_at from shares where id = $1',
    [id],
  );
  assert.equal(r.rows[0].look, null);
  assert.equal(r.rows[0].look_status, null);
  assert.equal(r.rows[0].look_why, null);
  assert.equal(r.rows[0].look_started_at, null);
});

test('the look status takes only its four values', async () => {
  const id = await newShare('values@example.com');
  for (const ok of ['building', 'ready', 'plain']) {
    await db.query('update shares set look_status = $2 where id = $1', [id, ok]);
  }
  await db.query('update shares set look_status = null where id = $1', [id]);
  await assert.rejects(db.query(`update shares set look_status = 'green' where id = $1`, [id]), (err: unknown) => {
    assert.equal((err as { code?: string }).code, '23514', String(err));
    return true;
  });
});
