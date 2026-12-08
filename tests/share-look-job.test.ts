import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { before, test } from 'node:test';
import type { Db } from '../src/db.js';
import { LookBuildError, type LookSandbox, type RawLook } from '../src/book/look/closure.js';
import { BuildBusyError } from '../src/book/studio/queue.js';
import type { EpubQueue } from '../src/book/epub/queue.js';
import { EpubQueue as RealQueue } from '../src/book/epub/queue.js';
import { renderSnapshot } from '../src/shares/render.js';
import { LOOK_STALE_MS, lookStatusOf, startLookBuild, type LookShare } from '../src/shares/lookJob.js';
import { createTestDb } from './helpers.js';

/* BEUK:booklook-job — the background build of a share's look: the real
   builder on a small book, and fakes for the studio in the failure and
   race cases. */

const doc = {
  meta: { title: 'The Lantern Coast', author: 'A. Writer', language: 'en' },
  sections: [
    { id: 'sec-one', kind: 'body', type: 'chapter', number: 'One', title: 'First Light', content: 'It began with the tide.\n\nThe second paragraph, here it is.' },
    { id: 'sec-two', kind: 'body', type: 'chapter', number: 'Two', title: 'Fog', content: 'The fog came in over the water, slowly.' },
  ],
  images: [],
};
const limits = { maxBytes: 5 * 1024 * 1024, timeoutMs: 60_000, heapMb: 512 };
const direct = { run: (_u: string, _s: unknown, fn: () => Promise<unknown>) => fn() } as unknown as EpubQueue;

let db: Db;
before(async () => {
  db = await createTestDb();
});

async function makeShare(): Promise<LookShare> {
  const u = await db.query<{ id: string }>(`insert into users (email, password_hash) values ($1, 'x') returning id`, [`look-${Math.random()}@example.com`]);
  const ownerId = u.rows[0].id;
  const m = await db.query<{ id: string }>(`insert into manuscripts (user_id, title, doc) values ($1, 'T', $2) returning id`, [ownerId, JSON.stringify(doc)]);
  const { snapshot, images } = renderSnapshot(doc, 'T');
  const s = await db.query<{ id: string }>(
    `insert into shares (owner_id, manuscript_id, token_hash, title, snapshot, images) values ($1, $2, $3, 'T', $4, $5) returning id`,
    [ownerId, m.rows[0].id, `h-${Math.random()}`, JSON.stringify(snapshot), JSON.stringify(images)],
  );
  return { id: s.rows[0].id, ownerId, manuscriptId: m.rows[0].id };
}
const rowOf = async (id: string) =>
  (await db.query<{ look: { sections: unknown[]; builtAt: string } | null; look_status: string | null; look_why: string | null }>(
    'select look, look_status, look_why from shares where id = $1', [id])).rows[0];

const fakeStudio = (build: LookSandbox['build']): (() => LookSandbox) => () => ({ source: { code: 'fake' } as LookSandbox['source'], build });

test('a share gets its look', async () => {
  const share = await makeShare();
  await startLookBuild({ db, queue: direct, limits }, share);
  const r = await rowOf(share.id);
  assert.equal(r.look_status, 'ready', String(r.look_why));
  assert.equal(r.look_why, null);
  assert.ok(r.look && r.look.sections.length > 0, 'the look has sections');
});

test('a busy queue leaves it plain, saying so', async () => {
  const share = await makeShare();
  const busy = { run: async () => { throw new BuildBusyError('queue-full'); } } as unknown as EpubQueue;
  await startLookBuild({ db, queue: busy, limits, retryEveryMs: 5, retryWindowMs: 20 }, share);
  const r = await rowOf(share.id);
  assert.equal(r.look_status, 'plain');
  assert.equal(r.look_why, 'busy');
  assert.equal(r.look, null);
});

test("a real queue already building this writer's look leaves a second look plain: busy", async () => {
  const share = await makeShare();
  const q = new RealQueue(1, 1);
  let release!: () => void;
  // A look builds under its own key (look:<ownerId>), never the writer's own EPUB slot.
  const holder = q.run(`look:${share.ownerId}`, undefined, () => new Promise<void>((res) => { release = res; }));
  await startLookBuild({ db, queue: q, limits, retryEveryMs: 5, retryWindowMs: 20 }, share);
  assert.equal((await rowOf(share.id)).look_why, 'busy');
  release();
  await holder;
});

test("the writer's own EPUB build does not refuse the look", async () => {
  const share = await makeShare();
  const q = new RealQueue(2, 1);
  let release!: () => void;
  const holder = q.run(share.ownerId, undefined, () => new Promise<void>((res) => { release = res; }));
  await startLookBuild({ db, queue: q, limits, retryEveryMs: 5, retryWindowMs: 20 }, share);
  assert.equal((await rowOf(share.id)).look_status, 'ready');
  release();
  await holder;
});

test('a build that throws leaves it plain', async () => {
  const share = await makeShare();
  const studio = fakeStudio(async () => { throw new Error('boom'); });
  await startLookBuild({ db, queue: direct, limits, studio }, share);
  const r = await rowOf(share.id);
  assert.equal(r.look_status, 'plain');
  assert.equal(r.look_why, 'failed');
});

test('a build that times out', async () => {
  const share = await makeShare();
  const studio = fakeStudio(async () => { throw new LookBuildError('too slow', 'timeout'); });
  await startLookBuild({ db, queue: direct, limits, studio }, share);
  const r = await rowOf(share.id);
  assert.equal(r.look_status, 'plain');
  assert.equal(r.look_why, 'timeout');
});

test('the newer build wins', async () => {
  const share = await makeShare();
  const real = (await import('../src/book/look/closure.js')).studioLook();
  let releaseFirst!: () => void;
  const gate = new Promise<void>((res) => { releaseFirst = res; });
  let made = 0;
  // Each start asks for its studio once; the look's engine is the hash of that studio's code, so it names the build that wrote it.
  const studio = (): LookSandbox => {
    const n = ++made;
    return {
      source: { code: `build-${n}` } as LookSandbox['source'],
      build: async (state, opts) => {
        const raw = await real.build(state, opts);
        if (n === 1) await gate; // the first build finishes last
        return raw;
      },
    };
  };
  const engineOf = (n: number) => createHash('sha256').update(`build-${n}`).digest('hex').slice(0, 12);
  let t = Date.parse('2026-12-07T10:00:00Z');
  const now = () => new Date((t += 1000));
  const first = startLookBuild({ db, queue: direct, limits, studio, now }, share);
  await new Promise((r) => setTimeout(r, 50)); // the first has stamped and entered the build
  await startLookBuild({ db, queue: direct, limits, studio, now }, share);
  releaseFirst();
  await first;
  const r = await db.query<{ look: { engine: string }; look_started_at: Date }>('select look, look_started_at from shares where id = $1', [share.id]);
  assert.equal(r.rows[0].look.engine, engineOf(2));
  assert.notEqual(r.rows[0].look.engine, engineOf(1));
  assert.equal(r.rows[0].look_started_at.getTime(), Date.parse('2026-12-07T10:00:02Z'));
});

test('a doc over the cap through many references is too-big, without hydrating', async () => {
  const sha = 'ab'.repeat(32);
  const u = await db.query<{ id: string }>(`insert into users (email, password_hash) values ($1, 'x') returning id`, [`pic-${Math.random()}@example.com`]);
  const ownerId = u.rows[0].id;
  await db.query(`insert into pictures (user_id, sha256, media_type, byte_size, data) values ($1, $2, 'image/png', 15000, $3)`, [ownerId, sha, 'A'.repeat(20_000)]);
  const many = { ...doc, images: Array.from({ length: 500 }, (_, i) => ({ id: `i${i}`, mediaType: 'image/png', data: `beuk-pic:${sha}` })) };
  const m = await db.query<{ id: string }>(`insert into manuscripts (user_id, title, doc) values ($1, 'T', $2) returning id`, [ownerId, JSON.stringify(many)]);
  const { snapshot } = renderSnapshot(doc, 'T');
  const sh = await db.query<{ id: string }>(
    `insert into shares (owner_id, manuscript_id, token_hash, title, snapshot) values ($1, $2, $3, 'T', $4) returning id`,
    [ownerId, m.rows[0].id, `h-${Math.random()}`, JSON.stringify(snapshot)],
  );
  const seen: string[] = [];
  const spy: Db = { ...db, query: (async (text: string, params?: unknown[]) => { seen.push(text); return db.query(text, params); }) as Db['query'] };
  await startLookBuild({ db: spy, queue: direct, limits: { ...limits, maxBytes: 1024 * 1024 } }, { id: sh.rows[0].id, ownerId, manuscriptId: m.rows[0].id });
  const r = await rowOf(sh.rows[0].id);
  assert.equal(r.look_status, 'plain');
  assert.equal(r.look_why, 'too-big');
  assert.equal(seen.some((q) => /select sha256, data from pictures/.test(q)), false, 'the pictures were never pulled in');
});

test('a doc that moved while the build waited is plain: changed', async () => {
  const share = await makeShare();
  const moving = {
    run: async (_u: string, _s: unknown, fn: () => Promise<unknown>) => {
      await db.query(`update manuscripts set updated_at = updated_at + interval '1 second' where id = $1`, [share.manuscriptId]);
      return fn();
    },
  } as unknown as EpubQueue;
  await startLookBuild({ db, queue: moving, limits }, share);
  const r = await rowOf(share.id);
  assert.equal(r.look_status, 'plain');
  assert.equal(r.look_why, 'changed');
});

test('a save between the snapshot and the job start is plain: changed', async () => {
  const share = await makeShare();
  // the route read the doc (and this stamp) for its snapshot; then the writer saved, before the job began
  const t = (await db.query<{ t: string }>('select updated_at::text as t from manuscripts where id = $1', [share.manuscriptId])).rows[0].t;
  await db.query(`update manuscripts set updated_at = updated_at + interval '1 second' where id = $1`, [share.manuscriptId]);
  await startLookBuild({ db, queue: direct, limits }, { ...share, docUpdatedAt: t });
  const r = await rowOf(share.id);
  assert.equal(r.look_status, 'plain');
  assert.equal(r.look_why, 'changed');
});

const busyTimes = (n: number, why: 'user-busy' | 'queue-full' = 'user-busy') => {
  let left = n;
  const q = { calls: 0, run: async (_u: string, _s: unknown, fn: () => Promise<unknown>) => {
    q.calls++;
    if (left-- > 0) throw new BuildBusyError(why);
    return fn();
  } };
  return q;
};

test('a queue busy twice, then free: the look is built', async () => {
  const share = await makeShare();
  const q = busyTimes(2, 'queue-full');
  await startLookBuild({ db, queue: q as unknown as EpubQueue, limits, retryEveryMs: 5, retryWindowMs: 1000 }, share);
  assert.equal(q.calls, 3);
  assert.equal((await rowOf(share.id)).look_status, 'ready');
});

test('a queue busy for the whole window: plain, busy', async () => {
  const share = await makeShare();
  const q = busyTimes(1000);
  await startLookBuild({ db, queue: q as unknown as EpubQueue, limits, retryEveryMs: 5, retryWindowMs: 40 }, share);
  const r = await rowOf(share.id);
  assert.equal(r.look_status, 'plain');
  assert.equal(r.look_why, 'busy');
  assert.ok(q.calls > 1 && q.calls < 20, `retried a bounded number of times: ${q.calls}`);
});

test('an aborted wait is plain busy at once', async () => {
  const share = await makeShare();
  const q = { calls: 0, run: async () => { q.calls++; throw new BuildBusyError('aborted'); } };
  await startLookBuild({ db, queue: q as unknown as EpubQueue, limits, retryEveryMs: 5, retryWindowMs: 1000 }, share);
  assert.equal(q.calls, 1);
  assert.equal((await rowOf(share.id)).look_why, 'busy');
});

test('a build superseded while it waits writes nothing', async () => {
  const share = await makeShare();
  const newer = new Date('2030-01-01T00:00:00Z');
  const q = { calls: 0, run: async () => {
    q.calls++;
    await db.query(`update shares set look_started_at = $2, look_status = 'building' where id = $1`, [share.id, newer.toISOString()]);
    throw new BuildBusyError('user-busy');
  } };
  await startLookBuild({ db, queue: q as unknown as EpubQueue, limits, retryEveryMs: 5, retryWindowMs: 1000 }, share);
  const r = await db.query<{ look_status: string; look_why: string | null; look_started_at: Date }>('select look_status, look_why, look_started_at from shares where id = $1', [share.id]);
  assert.equal(q.calls, 1, 'it stopped retrying');
  assert.equal(r.rows[0].look_status, 'building');
  assert.equal(r.rows[0].look_why, null);
  assert.equal(r.rows[0].look_started_at.getTime(), newer.getTime());
});

test('a build that never finished reads as unfinished', () => {
  const now = new Date('2026-12-07T12:00:00Z');
  const started = new Date(now.getTime() - 11 * 60_000);
  assert.ok(11 * 60_000 > LOOK_STALE_MS);
  assert.deepEqual(lookStatusOf({ look_status: 'building', look_why: null, look_started_at: started }, now), { status: 'plain', why: 'unfinished' });
  assert.deepEqual(lookStatusOf({ look_status: 'building', look_why: null, look_started_at: new Date(now.getTime() - 60_000) }, now), { status: 'building', why: null });
  assert.deepEqual(lookStatusOf({ look_status: null, look_why: null, look_started_at: null }, now), { status: 'old', why: null });
  assert.deepEqual(lookStatusOf({ look_status: 'ready', look_why: null, look_started_at: started }, now), { status: 'ready', why: null });
  assert.deepEqual(lookStatusOf({ look_status: 'plain', look_why: 'css', look_started_at: started }, now), { status: 'plain', why: 'css' });
});
