import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import express from 'express';
import { createSession, SESSION_COOKIE } from '../src/auth.js';
import { GEMINI_TEXT_MODEL, type Config } from '../src/config.js';
import { defaultMigrationsDir, runMigrations, type Db } from '../src/db.js';
import type { GeminiClientFactory } from '../src/generators/gemini.js';
import { generatorRoutes } from '../src/generators/routes.js';
import {
  BACKUP_TABLES,
  classifyTables,
  createBackup,
  EXCLUDED_TABLES,
  SECRET_CONFIG_KEYS,
} from '../src/housekeeping/backup.js';
import { collectSecrets } from '../src/housekeeping/scrub.js';

async function createTestDb(): Promise<{ db: Db; close: () => Promise<void> }> {
  const pg = new PGlite();
  const makeDb = (exec: { query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }> }): Db => ({
    query: async <T>(text: string, params?: unknown[]) => {
      if (!params || params.length === 0) {
        if (text.includes(';') && !/^\s*(select|insert|update|delete|with|set)\b/i.test(text.trim())) {
          await pg.exec(text);
          return { rows: [] as T[] };
        }
      }
      const res = await exec.query(text, params);
      return { rows: res.rows as T[] };
    },
    tx: async <T>(fn: (txDb: Db) => Promise<T>): Promise<T> => {
      return pg.transaction(async (tx) => {
        const txWrapped: Db = {
          query: async <R>(text: string, params?: unknown[]) => {
            if ((!params || params.length === 0) && text.includes(';') && !/^\s*(select|insert|update|delete|with|set)\b/i.test(text.trim())) {
              await tx.exec(text);
              return { rows: [] as R[] };
            }
            const res = await tx.query(text, params);
            return { rows: res.rows as R[] };
          },
          tx: async () => {
            throw new Error('nested tx not supported');
          },
        };
        return fn(txWrapped);
      });
    },
  });
  const db = makeDb(pg);
  await runMigrations(db, defaultMigrationsDir());
  return { db, close: () => pg.close() };
}

function makeConfig(tmpDir: string): Config {
  return {
    port: 0,
    databaseUrl: 'postgres://test:test@localhost/test',
    exportDir: path.join(tmpDir, 'exports'),
    backupDir: path.join(tmpDir, 'backups'),
    buildStamp: 'test-build',
    cookieSecure: false,
    sessionTtlDays: 7,
    exportMaxBytes: 10_000_000,
    appBaseUrl: 'http://localhost',
    stripeSecretKey: null,
    stripeWebhookSecret: null,
    stripePriceId: null,
    timeZone: 'UTC',
    treeClean: true,
    smtpUrl: null,
    mailFrom: null,
    mailReplyTo: null,
    adminEmails: [],
    offsiteResticRepo: null,
    offsiteResticPassword: null,
    offsiteB2KeyId: null,
    offsiteB2AppKey: null,
    offsiteScheduleHours: 24,
    alertWebhookUrl: null,
    alertWarnHours: 26,
    alertFailHours: 50,
    backupKeep: 14,
    backupPruneSafetyHours: 168,
    epubWorkerHeapMb: 512,
    wrapWorkerHeapMb: 512,
    printRendererUrl: null,
    printWorkerHeapMb: 512,
    printTimeoutMs: 60_000,
    printCacheMaxBytes: 10_000_000,
    arisKeySecret: null,
    arisMaxSteps: 8,
    arisRateBurst: 10,
    arisRateWindowMs: 60_000,
    geminiTextModel: GEMINI_TEXT_MODEL,
    generatorKeySecret: 'test-generator-vault-secret-32-chars!!',
    generatorRateBurst: 3,
    generatorRateWindowMs: 60_000,
    arcSmtpUrl: null,
    arcMailFrom: null,
    arcSuppressionSalt: null,
    arcBaseUrl: 'http://localhost',
    arcRatePerHour: 10,
    arcMaxRecipients: 50,
    arcMaxBytes: 10_000_000,
  };
}

test('migrations 001..032 apply cleanly, classifyTables passes, and account deletion lists include generator tables', async () => {
  const { db, close } = await createTestDb();
  try {
    const cls = await classifyTables(db);
    assert.deepEqual(cls.unclassified, [], `unclassified tables: ${cls.unclassified.join(', ')}`);
    assert.deepEqual(cls.both, [], `tables in both backup and excluded: ${cls.both.join(', ')}`);
    assert.deepEqual(cls.missing, [], `missing tables: ${cls.missing.join(', ')}`);

    assert.ok('generator_keys' in EXCLUDED_TABLES);
    assert.ok('generator_cache' in EXCLUDED_TABLES);
    assert.ok(!(BACKUP_TABLES as readonly string[]).includes('generator_keys'));
    assert.ok(!(BACKUP_TABLES as readonly string[]).includes('generator_cache'));
    assert.ok((SECRET_CONFIG_KEYS as readonly string[]).includes('GENERATOR_KEY_SECRET'));

    // Verify src/account/data.ts classifies both tables in ACCOUNT_DELETED_TABLES and deletes them
    // (direct ESM import of src/account/data.ts is blocked by pre-existing repo truncation of src/streak.ts).
    const accountDataSrc = await readFile(path.resolve(import.meta.dirname, '..', 'src', 'account', 'data.ts'), 'utf8');
    assert.ok(accountDataSrc.includes("'generator_keys'"));
    assert.ok(accountDataSrc.includes("'generator_cache'"));
    assert.ok(accountDataSrc.includes('delete from generator_keys where user_id = $1'));
    assert.ok(accountDataSrc.includes('delete from generator_cache where user_id = $1'));
  } finally {
    await close();
  }
});

test('/api/generate routes enforce encryption, tested key gate, validation, ownership, caching, rate limit, no doc mutation, and secret-free backups', async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'beuk-gen-test-'));
  const { db, close } = await createTestDb();
  let server: ReturnType<express.Express['listen']> | null = null;
  const origLog = console.log;
  const origErr = console.error;
  const capturedLogs: string[] = [];
  console.log = (...args: unknown[]) => capturedLogs.push(args.map(String).join(' '));
  console.error = (...args: unknown[]) => capturedLogs.push(args.map(String).join(' '));

  try {
    const config = makeConfig(tmpDir);
    let providerCalls = 0;
    const mockFactory: GeminiClientFactory = () => ({
      generateContent: async (params) => {
        if (params.contents.includes('{"ok":true}')) {
          return { text: '{"ok":true}' };
        }
        providerCalls += 1;
        return {
          text: JSON.stringify({
            items: [
              {
                display: 'Nora Vestergaard',
                transliteration: null,
                gender: 'f',
                meaning: 'light of the western farm',
              },
            ],
          }),
        };
      },
    });

    const app = express();
    app.use(express.json());
    app.use('/api/generate', generatorRoutes(db, config, { clientFactory: mockFactory }));

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    const baseUrl = `http://127.0.0.1:${(server!.address() as AddressInfo).port}`;

    // Create two users and one manuscript per user.
    const u1 = (await db.query<{ id: string }>(
      `insert into users (email, password_hash) values ('writer1@example.com', 'hash1') returning id`,
    )).rows[0]!;
    const u2 = (await db.query<{ id: string }>(
      `insert into users (email, password_hash) values ('writer2@example.com', 'hash2') returning id`,
    )).rows[0]!;
    const s1 = await createSession(db, u1.id, 7);
    const cookie1 = `${SESSION_COOKIE}=${s1.token}`;

    const initialDoc = { version: 1, meta: { title: 'Original Book', author: 'W1', lang: 'en' }, sections: [] };
    const ms1 = (await db.query<{ id: string }>(
      `insert into manuscripts (user_id, title, doc) values ($1, 'Original Book', $2::jsonb) returning id`,
      [u1.id, JSON.stringify(initialDoc)],
    )).rows[0]!;
    const ms2 = (await db.query<{ id: string }>(
      `insert into manuscripts (user_id, title, doc) values ($1, 'Other Book', $2::jsonb) returning id`,
      [u2.id, JSON.stringify(initialDoc)],
    )).rows[0]!;

    // 1. Unauthenticated request -> 401
    const unauth = await fetch(`${baseUrl}/api/generate/key/status`);
    assert.equal(unauth.status, 401);

    // 2. Save writer's Gemini key -> stored encrypted, never returned
    const rawSecretKey = 'AIzaSyTEST-SUPER-SECRET-WRITER-KEY-9876';
    const saveRes = await fetch(`${baseUrl}/api/generate/key`, {
      method: 'PUT',
      headers: { Cookie: cookie1, 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey: rawSecretKey }),
    });
    assert.equal(saveRes.status, 200);
    const saveBody = await saveRes.text();
    assert.equal(saveBody.includes(rawSecretKey), false);

    // Verify ciphertext in DB does not contain raw key
    const dbRow = (await db.query<{ key_ciphertext: string; key_last4: string }>(
      'select key_ciphertext, key_last4 from generator_keys where user_id = $1',
      [u1.id],
    )).rows[0]!;
    assert.equal(dbRow.key_last4, '9876');
    assert.equal(dbRow.key_ciphertext.includes(rawSecretKey), false);

    // Status reports hasKey=true, tested=false, never raw key
    const statusBefore = await (await fetch(`${baseUrl}/api/generate/key/status`, { headers: { Cookie: cookie1 } })).json();
    assert.equal(statusBefore.hasKey, true);
    assert.equal(statusBefore.tested, false);
    assert.equal(JSON.stringify(statusBefore).includes(rawSecretKey), false);

    // 3. Cannot generate before testing the key
    const preTestGen = await fetch(`${baseUrl}/api/generate`, {
      method: 'POST',
      headers: { Cookie: cookie1, 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'names', count: 1, language: 'en', seed: 's1' }),
    });
    assert.equal(preTestGen.status, 400);

    // 4. Test the key -> ok: true
    const testRes = await (await fetch(`${baseUrl}/api/generate/key/test`, {
      method: 'POST',
      headers: { Cookie: cookie1 },
    })).json();
    assert.deepEqual(testRes, { ok: true });

    // 5. Validation errors -> 400
    for (const badCount of [0, 21, 1.5]) {
      const bad = await fetch(`${baseUrl}/api/generate`, {
        method: 'POST',
        headers: { Cookie: cookie1, 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'names', count: badCount, language: 'en' }),
      });
      assert.equal(bad.status, 400, `count=${badCount} must return 400`);
    }

    // 6. Manuscript ownership check -> 404 for another user's manuscript
    const wrongOwner = await fetch(`${baseUrl}/api/generate`, {
      method: 'POST',
      headers: { Cookie: cookie1, 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'names', count: 1, language: 'en', manuscriptId: ms2.id }),
    });
    assert.equal(wrongOwner.status, 404);

    // 7. First valid generation -> cached: false, 1 provider call
    const payload = { kind: 'names', count: 1, language: 'da', nameKind: 'person', seed: 'fjord-1', manuscriptId: ms1.id };
    const gen1Resp = await fetch(`${baseUrl}/api/generate`, {
      method: 'POST',
      headers: { Cookie: cookie1, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    assert.equal(gen1Resp.status, 200);
    const gen1 = await gen1Resp.json();
    assert.equal(gen1.cached, false);
    assert.equal(gen1.provider, 'gemini');
    assert.equal(providerCalls, 1);

    // 8. Second identical request -> cached: true, 0 additional provider calls
    const gen2Resp = await fetch(`${baseUrl}/api/generate`, {
      method: 'POST',
      headers: { Cookie: cookie1, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    assert.equal(gen2Resp.status, 200);
    const gen2 = await gen2Resp.json();
    assert.equal(gen2.cached, true);
    assert.equal(providerCalls, 1);
    assert.deepEqual(gen2.items, gen1.items);

    // 9. Manuscript doc in Postgres was NEVER modified by /api/generate
    const msRow = (await db.query<{ doc: unknown }>('select doc from manuscripts where id = $1', [ms1.id])).rows[0]!;
    assert.deepEqual(msRow.doc, initialDoc);

    // 10. Rate limit cap (burst=3: calls #1, #2, #3 passed; #4 must 429 with Retry-After)
    // Note: preTestGen (#1), gen1 (#2), gen2 (#3) already consumed 3 slots for u1!
    const rateHit = await fetch(`${baseUrl}/api/generate`, {
      method: 'POST',
      headers: { Cookie: cookie1, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, seed: 'fjord-2' }),
    });
    assert.equal(rateHit.status, 429);
    assert.ok(Number(rateHit.headers.get('retry-after')) >= 1);

    // 11. Backups NEVER contain generator_keys, generator_cache, or the raw key / vault secret
    const manifest = await createBackup(db, config, {
      name: 'gen-safety-backup',
      createdBy: 'test',
      secrets: collectSecrets(config),
    });
    assert.equal('generator_keys' in manifest.tables, false);
    assert.equal('generator_cache' in manifest.tables, false);
    const backupDir = path.join(config.backupDir, 'gen-safety-backup');
    for (const file of await readdir(backupDir)) {
      if (!file.endsWith('.json')) continue;
      const content = await readFile(path.join(backupDir, file), 'utf8');
      assert.equal(content.includes(rawSecretKey), false, `raw Gemini key leaked in ${file}`);
      assert.equal(content.includes(config.generatorKeySecret!), false, `vault secret leaked in ${file}`);
      assert.equal(content.includes(dbRow.key_ciphertext), false, `key ciphertext leaked in ${file}`);
    }

    // 12. Key never appeared in any console log
    assert.equal(capturedLogs.join('\n').includes(rawSecretKey), false);

    // 13. Delete key works
    const delRes = await fetch(`${baseUrl}/api/generate/key`, { method: 'DELETE', headers: { Cookie: cookie1 } });
    assert.equal(delRes.status, 200);
    const statusAfter = await (await fetch(`${baseUrl}/api/generate/key/status`, { headers: { Cookie: cookie1 } })).json();
    assert.equal(statusAfter.hasKey, false);
    assert.equal(statusAfter.tested, false);
  } finally {
    console.log = origLog;
    console.error = origErr;
    if (server) await new Promise<void>((resolve) => server!.close(() => resolve()));
    await close();
    await rm(tmpDir, { recursive: true, force: true });
  }
});
