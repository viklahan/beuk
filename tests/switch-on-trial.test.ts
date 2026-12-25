import assert from 'node:assert/strict';
import { test } from 'node:test';
import { accountAccess } from '../src/access.js';
import { StripeBillingProvider } from '../src/billing.js';
import type { Config } from '../src/config.js';
import type { Db } from '../src/db.js';
import type { MailMessage, MailResult, Mailer } from '../src/mailer.js';
import { grantSwitchOnTrials } from '../src/switch-on-trial.js';
import { TrialReminders } from '../src/trial-mail.js';
import { createTestDb, testConfig } from './helpers.js';

/*
 * V, 2026-12-24: when checkout is switched on, every account that already
 * exists gets a fresh free trial, once. Without it, every account older
 * than its trial would pause that minute, with no email. Keys are
 * placeholders; nothing here calls Stripe.
 */

const DAY = 86_400_000;
const NOW = new Date('2027-01-10T12:00:00Z');
const FRESH_END = new Date(NOW.getTime() + 21 * DAY).toISOString();

const keys = (mode: 'test' | 'live'): Partial<Config> => ({
  stripeSecretKey: `sk_${mode}_placeholder_not_a_real_key`,
  stripeWebhookSecret: 'whsec_test_placeholder_not_a_real_key',
  stripePriceId: 'price_fixture_one',
});

function deps(db: Db, overrides: Partial<Config>, at: Date = NOW) {
  const config = testConfig(overrides);
  return { db, config, billing: new StripeBillingProvider(config), now: () => at };
}

let seq = 0;
async function account(db: Db, ends: Date | null, reminded: Date | null = null, created = '2026-10-01T00:00:00Z'): Promise<string> {
  return (
    await db.query<{ id: string }>(
      `insert into users (email, password_hash, created_at, trial_ends_at, trial_reminder_sent_at)
       values ($1, 'x', $2, $3, $4) returning id`,
      [`s-${++seq}@example.com`, created, ends, reminded],
    )
  ).rows[0].id;
}

async function row(db: Db, id: string): Promise<{ ends: string | null; reminded: boolean }> {
  const r = (
    await db.query<{ e: Date | null; r: Date | null }>('select trial_ends_at as e, trial_reminder_sent_at as r from users where id = $1', [id])
  ).rows[0];
  return { ends: r.e ? new Date(r.e).toISOString() : null, reminded: r.r !== null };
}

test('switch-on: an account whose trial ended long ago is in a fresh full trial, not paused', async () => {
  const db = await createTestDb();
  const d = deps(db, keys('live'));
  const id = await account(db, new Date('2026-10-22T00:00:00Z'), new Date('2026-10-19T00:00:00Z'));
  assert.equal((await accountAccess(d, id))!.state, 'paused', 'the problem: paused the minute billing is on');

  assert.deepEqual(await grantSwitchOnTrials(d), { mode: 'live', accounts: 1 });
  const access = (await accountAccess(d, id))!;
  assert.equal(access.state, 'trial');
  assert.equal(access.trial.daysLeft, 21);
  assert.deepEqual(await row(db, id), { ends: FRESH_END, reminded: false }, 'the old reminder is forgotten, so the new end gets one');
});

test('switch-on: running trials are topped up, longer ones are never shortened, unstamped accounts are stamped', async () => {
  const db = await createTestDb();
  const running = await account(db, new Date(NOW.getTime() + 2 * DAY));
  const longer = await account(db, new Date(NOW.getTime() + 60 * DAY), NOW);
  const unstamped = await account(db, null);
  assert.deepEqual(await grantSwitchOnTrials(deps(db, keys('live'))), { mode: 'live', accounts: 2 });
  assert.equal((await row(db, running)).ends, FRESH_END);
  assert.equal((await row(db, unstamped)).ends, FRESH_END);
  assert.deepEqual(await row(db, longer), { ends: new Date(NOW.getTime() + 60 * DAY).toISOString(), reminded: true });
});

test('switch-on: once only — restarts, two servers at once and keys taken out and put back give no second trial', async () => {
  const db = await createTestDb();
  const id = await account(db, new Date('2026-10-22T00:00:00Z'));
  const both = await Promise.all([grantSwitchOnTrials(deps(db, keys('live'))), grantSwitchOnTrials(deps(db, keys('live')))]);
  assert.equal(both.filter(Boolean).length, 1);

  const later = new Date(NOW.getTime() + 30 * DAY);
  assert.equal(await grantSwitchOnTrials(deps(db, {}, later)), null);
  assert.equal(await grantSwitchOnTrials(deps(db, keys('live'), later)), null);
  assert.equal((await row(db, id)).ends, FRESH_END);
  assert.equal((await accountAccess(deps(db, keys('live'), later), id))!.state, 'paused', 'the fresh trial ends like any other');
});

test('switch-on: nothing happens, and nothing is used up, while billing is off or half set up', async () => {
  const db = await createTestDb();
  const old = new Date('2026-10-22T00:00:00Z');
  const id = await account(db, old);
  const notYet: Partial<Config>[] = [
    {},
    { ...keys('live'), stripePriceId: null },
    { ...keys('live'), stripeWebhookSecret: null },
    { ...keys('live'), stripeMode: 'test' },
    { ...keys('live'), trialDays: 0 },
  ];
  for (const overrides of notYet) assert.equal(await grantSwitchOnTrials(deps(db, overrides)), null, JSON.stringify(overrides));
  assert.equal((await row(db, id)).ends, old.toISOString());
  assert.deepEqual(await grantSwitchOnTrials(deps(db, keys('live'))), { mode: 'live', accounts: 1 });
});

test('switch-on: a rehearsal with test keys does not use up the grant for the real switch', async () => {
  const db = await createTestDb();
  const id = await account(db, new Date('2026-10-22T00:00:00Z'));
  assert.deepEqual(await grantSwitchOnTrials(deps(db, keys('test'))), { mode: 'test', accounts: 1 });
  const later = new Date(NOW.getTime() + 30 * DAY);
  assert.deepEqual(await grantSwitchOnTrials(deps(db, keys('live'), later)), { mode: 'live', accounts: 1 });
  assert.equal((await row(db, id)).ends, new Date(later.getTime() + 21 * DAY).toISOString());
});

test('switch-on: if re-dating fails, the once-only mark is not kept, so the next try grants it', async () => {
  const db = await createTestDb();
  const id = await account(db, new Date('2026-10-22T00:00:00Z'));
  const broken: Db = {
    query: db.query,
    tx: (fn) =>
      db.tx((tx) =>
        fn({ ...tx, query: (text, params) => (/update users/.test(text) ? Promise.reject(new Error('boom')) : tx.query(text, params)) }),
      ),
  };
  await assert.rejects(grantSwitchOnTrials(deps(broken, keys('live'))), /boom/);
  assert.deepEqual(await grantSwitchOnTrials(deps(db, keys('live'))), { mode: 'live', accounts: 1 });
  assert.equal((await row(db, id)).ends, FRESH_END);
});

test('switch-on: the reminder email goes out 3 days before the fresh trial ends', async () => {
  const db = await createTestDb();
  await account(db, new Date('2026-10-22T00:00:00Z'), new Date('2026-10-19T00:00:00Z'));
  await grantSwitchOnTrials(deps(db, keys('live')));
  const sent: MailMessage[] = [];
  const mailer: Mailer = {
    status: () => ({ configured: true, transport: 'smtp', from: 'beuk@example.com', detail: 'test' }),
    send: async (m): Promise<MailResult> => (sent.push(m), { delivered: true, messageId: '<t@example.com>' }),
    verify: async () => ({ ok: true, detail: 'test' }),
  };
  const tickAt = (days: number) => new TrialReminders({ ...deps(db, keys('live'), new Date(NOW.getTime() + days * DAY)), mailer }).tick();
  assert.equal((await tickAt(17)).sent, 0);
  assert.equal((await tickAt(18.5)).sent, 1);
  assert.equal(sent.length, 1);
});
