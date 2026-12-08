import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { Db } from '../src/db.js';
import { LookBuildError, studioLook, type LookSandbox, type RawLook } from '../src/book/look/closure.js';
import { BuildBusyError } from '../src/book/studio/queue.js';
import type { EpubQueue } from '../src/book/epub/queue.js';
import { EpubQueue as RealQueue } from '../src/book/epub/queue.js';
import { renderSnapshot } from '../src/shares/render.js';
import { LOOK_STALE_MS, lookStatusOf, startLookBuild, type LookShare } from '../src/shares/lookJob.js';
import { LOOK_MAX_BYTES, lookFontFamilyOk, lookFontWeight, withLookFonts, type StoredLook } from '../src/shares/look.js';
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

async function makeShare(d: Record<string, unknown> = doc, before?: (ownerId: string) => Promise<void>): Promise<LookShare> {
  const u = await db.query<{ id: string }>(`insert into users (email, password_hash) values ($1, 'x') returning id`, [`look-${Math.random()}@example.com`]);
  const ownerId = u.rows[0].id;
  if (before) await before(ownerId);
  const m = await db.query<{ id: string }>(`insert into manuscripts (user_id, title, doc) values ($1, 'T', $2) returning id`, [ownerId, JSON.stringify(d)]);
  const { snapshot, images } = renderSnapshot(d, 'T');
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


/* ---------- BEUK:booklook-fonts — the book's uploaded fonts, served from the share (V, 2026-12-08) ---------- */

const FIX = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
/** The uploaded-font book: one upload, "Writer Hand" (a real TrueType), the body font. */
const fontBook = (): Record<string, unknown> =>
  structuredClone((JSON.parse(readFileSync(path.join(FIX, 'epub-parity/books/uploaded-font.json'), 'utf8')) as { book: Record<string, unknown> }).book);
const fontsOf = (d: Record<string, unknown>) => d.fonts as Array<Record<string, unknown>>;
const shaOf = (b64: string) => createHash('sha256').update(Buffer.from(b64, 'base64')).digest('hex').slice(0, 16);
type FontLook = StoredLook & { fonts?: Array<{ sha: string; family: string; ext: string; weight: string }>; fontFiles?: Record<string, string> };
const fontLookOf = async (id: string) =>
  (await db.query<{ look: FontLook | null; look_status: string | null; look_why: string | null }>('select look, look_status, look_why from shares where id = $1', [id])).rows[0];
/** The real studio, with the engine's font list edited on the way out. */
const realWith = (edit: (raw: RawLook) => RawLook) => fakeStudio(async (state, opts) => edit(await studioLook().build(state, opts)));
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 7)]).toString('base64');

test("the uploaded-font book's look carries its font", async () => {
  const d = fontBook();
  const data = String(fontsOf(d)[0].data);
  const share = await makeShare(d);
  await startLookBuild({ db, queue: direct, limits }, share);
  const r = await fontLookOf(share.id);
  assert.equal(r.look_status, 'ready', String(r.look_why));
  const sha = shaOf(data);
  assert.deepEqual(r.look!.fonts, [{ sha, family: 'Writer Hand', ext: 'ttf', weight: 'normal' }]);
  assert.deepEqual(r.look!.fontsLeftOut, []);
  assert.deepEqual(Object.keys(r.look!.fontFiles!), [sha]);
  assert.equal(r.look!.fontFiles![sha], Buffer.from(data, 'base64').toString('base64'), 'the exact bytes');
  assert.ok(!/@font-face/i.test(r.look!.css), 'the stored stylesheet still declares no @font-face (the server writes them at serve time)');
});

test("a font stored on the shelf (a picture reference) is taken from the hydrated doc", async () => {
  const d = fontBook();
  const data = String(fontsOf(d)[0].data);
  const bytes = Buffer.from(data, 'base64');
  const full = createHash('sha256').update(bytes).digest('hex');
  fontsOf(d)[0].data = `beuk-pic:${full}`;
  const share = await makeShare(d, async (ownerId) => {
    await db.query(`insert into pictures (user_id, sha256, media_type, byte_size, data) values ($1, $2, 'font/ttf', $3, $4)`, [ownerId, full, bytes.length, bytes.toString('base64')]);
  });
  await startLookBuild({ db, queue: direct, limits }, share);
  const r = await fontLookOf(share.id);
  assert.equal(r.look_status, 'ready', String(r.look_why));
  assert.deepEqual(r.look!.fonts!.map((f) => f.sha), [shaOf(data)]);
  assert.deepEqual(r.look!.fontsLeftOut, []);
});

test('a font whose bytes are not a font is left out, and named', async () => {
  const d = fontBook();
  fontsOf(d)[0].data = PNG; // PNG bytes under a .ttf name
  const share = await makeShare(d);
  await startLookBuild({ db, queue: direct, limits }, share);
  const r = await fontLookOf(share.id);
  assert.equal(r.look_status, 'ready', String(r.look_why));
  assert.deepEqual(r.look!.fonts, []);
  assert.deepEqual(r.look!.fontsLeftOut, ['Writer Hand']);
  assert.deepEqual(r.look!.fontFiles ?? {}, {});
});

test('a family that could write CSS is left out', async () => {
  for (const family of ['Writer" Hand', 'Writer; Hand', 'Writer} Hand', 'url(x)', 'Hand\\', 'Writer\nHand', '', ' ', 'x'.repeat(65)]) {
    const share = await makeShare(fontBook());
    const studio = realWith((raw) => ({ ...raw, uploadedFonts: raw.uploadedFonts.map((f) => ({ ...f, family })) }));
    await startLookBuild({ db, queue: direct, limits, studio }, share);
    const r = await fontLookOf(share.id);
    assert.equal(r.look_status, 'ready', `${JSON.stringify(family)}: ${r.look_why}`);
    assert.deepEqual(r.look!.fonts, [], JSON.stringify(family));
    assert.deepEqual(r.look!.fontFiles ?? {}, {}, JSON.stringify(family));
    assert.equal(r.look!.fontsLeftOut.length, 1, JSON.stringify(family));
  }
});

test('fonts that would pass the look cap are left out; the look is still ready', async () => {
  const d = fontBook();
  // a TrueType header and 3.2 MB more: its base64 alone is over LOOK_MAX_BYTES
  fontsOf(d)[0].data = Buffer.concat([Buffer.from([0, 1, 0, 0]), Buffer.alloc(3_200_000)]).toString('base64');
  assert.ok(String(fontsOf(d)[0].data).length > LOOK_MAX_BYTES);
  const share = await makeShare(d);
  await startLookBuild({ db, queue: direct, limits: { ...limits, maxBytes: 32 * 1024 * 1024 } }, share);
  const r = await fontLookOf(share.id);
  assert.equal(r.look_status, 'ready', String(r.look_why));
  assert.deepEqual(r.look!.fonts, []);
  assert.deepEqual(r.look!.fontsLeftOut, ['Writer Hand']);
  assert.deepEqual(r.look!.fontFiles ?? {}, {});
});

test('each font check, on its own', () => {
  const ttf = Buffer.concat([Buffer.from([0, 1, 0, 0]), Buffer.alloc(40, 1)]).toString('base64');
  const trueMac = Buffer.concat([Buffer.from('true'), Buffer.alloc(40, 2)]).toString('base64');
  const otf = Buffer.concat([Buffer.from('OTTO'), Buffer.alloc(40, 3)]).toString('base64');
  const woff = Buffer.concat([Buffer.from('wOFF'), Buffer.alloc(40, 4)]).toString('base64');
  const woff2 = Buffer.concat([Buffer.from('wOF2'), Buffer.alloc(40, 5)]).toString('base64');
  const base: StoredLook = { v: 1, css: '', sections: [], fontsLeftOut: [], anchored: { matched: 0, total: 0 }, dir: 'ltr', builtAt: 'x', engine: 'e' };
  const one = (ext: string, data: string, extra: Record<string, string> = {}, maxBytes?: number) =>
    withLookFonts(base, [{ id: 'f1', family: 'Face', ext, weight: 'normal', ...extra }], new Map([['f1', data]]), maxBytes) as FontLook;
  for (const [ext, data] of [['ttf', ttf], ['ttf', trueMac], ['otf', otf], ['woff', woff], ['woff2', woff2]] as const) {
    const l = one(ext, data);
    assert.deepEqual(l.fonts, [{ sha: shaOf(data), family: 'Face', ext, weight: 'normal' }], `${ext} kept`);
    assert.deepEqual(l.fontsLeftOut, []);
    assert.equal(l.fontFiles![shaOf(data)], data);
  }
  // the magic must be the extension's
  for (const [ext, data] of [['ttf', otf], ['otf', ttf], ['woff', woff2], ['woff2', woff], ['ttf', PNG], ['svg', ttf], ['TTF', ttf], ['eot', ttf]] as const) {
    const l = one(ext, data);
    assert.deepEqual(l.fonts, [], `${ext} with other bytes is left out`);
    assert.deepEqual(l.fontsLeftOut, ['Face']);
  }
  // no bytes, or not base64, or no such id in the doc
  assert.deepEqual(one('ttf', '').fonts, []);
  assert.deepEqual(one('ttf', 'AAEAAA!!').fonts, []);
  assert.deepEqual(withLookFonts(base, [{ id: 'f2', family: 'Face', ext: 'ttf', weight: 'normal' }], new Map([['f1', ttf]])).fontsLeftOut, ['Face']);
  // the family is trimmed
  assert.equal(one('ttf', ttf, { family: '  Face  ' }).fonts![0].family, 'Face');
  // families in any script (the studio's translated default family when a file name has no Latin letters)
  for (const family of ['Мой шрифт', 'मेरा फ़ॉन्ट', 'Yazı Tipim', '私のフォント', 'خطي', '我的字体', 'Écriture 2', 'ш'.repeat(64), '𝐀'.repeat(64)]) {
    assert.equal(lookFontFamilyOk(family), true, family);
    assert.deepEqual(one('ttf', ttf, { family }).fonts!.map((f) => f.family), [family], family);
  }
  // never a character that can leave the quoted CSS string, and at most 64 code points
  for (const family of ['A"B', 'A\\B', 'A;B', 'A}B', 'A{B', 'A(B', 'A)B', 'A<B', 'A>B', 'A\nB', 'A\u0000B', 'A\tB', "A'B", 'ш'.repeat(65), '𝐀'.repeat(65), '', '  ']) {
    assert.equal(lookFontFamilyOk(family.trim()), false, JSON.stringify(family));
    assert.deepEqual(one('ttf', ttf, { family }).fonts, [], JSON.stringify(family));
  }
  // weights: normal, bold, 100-900 in hundreds; anything else is normal
  for (const [w, want] of [['normal', 'normal'], ['bold', 'bold'], ['100', '100'], ['700', '700'], ['900', '900'], ['750', 'normal'], ['1000', 'normal'], ['0', 'normal'], ['bold;}', 'normal'], ['', 'normal'], ['lighter', 'normal']]) {
    assert.equal(lookFontWeight(w), want, w);
    assert.equal(one('ttf', ttf, { weight: w }).fonts![0].weight, want, `weight ${w}`);
  }
  assert.equal(lookFontWeight(700), '700');
  assert.equal(lookFontWeight(undefined), 'normal');
  // the cap: a font that would take the look over it is left out, the look kept
  const capped = one('ttf', ttf, {}, Buffer.byteLength(JSON.stringify({ ...base, fonts: [], fontFiles: {} })) + 10);
  assert.deepEqual(capped.fonts, []);
  assert.deepEqual(capped.fontsLeftOut, ['Face']);
  // the same bytes under two families: two rules, one file
  const two = withLookFonts(base, [{ id: 'f1', family: 'A', ext: 'ttf', weight: 'normal' }, { id: 'f2', family: 'B', ext: 'ttf', weight: 'bold' }], new Map([['f1', ttf], ['f2', ttf]])) as FontLook;
  assert.deepEqual(two.fonts!.map((f) => f.family), ['A', 'B']);
  assert.deepEqual(Object.keys(two.fontFiles!), [shaOf(ttf)]);
});
