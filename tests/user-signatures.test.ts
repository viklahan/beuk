import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { after, before, test } from 'node:test';
import { Client, createTestDb, registerUser, startTestServer, type TestServer } from './helpers.js';
import { collectUnusedPictures } from '../src/pictures.js';
import { readZip } from '../src/housekeeping/packages.js';
import { ACCOUNT_DELETED_TABLES } from '../src/account/data.js';
import { BACKUP_TABLES } from '../src/housekeeping/backup.js';
import { SIGNATURE_DOC_MAX_BYTES, SIGNATURES_PER_USER } from '../src/routes/user-signatures.js';
import type { Db } from '../src/db.js';

/* My signatures (migration 034): GET/PUT/DELETE /api/signatures, signed in only, owner-scoped, a revision and 409 on a
   stale write, the limits, the font named by hash and held in the account's own picture store (never collected while a
   signature names it), and the account's export / deletion / backup covering the tables. The route follows My themes
   (tests/user-themes.test.ts). */

let db: Db;
let server: TestServer;
let alice: Client;
let bob: Client;

const b64 = (s: string) => Buffer.from(s).toString('base64');
const sha = (data: string) => createHash('sha256').update(Buffer.from(data, 'base64')).digest('hex');
/** A signature font's bytes (the server does not read fonts; the studio forges and checks them). */
const FONT = b64('\u0000\u0001\u0000\u0000 pretend forged signature face for alice');
const FONT2 = b64('\u0000\u0001\u0000\u0000 a second forged signature face');

const sig = (id: string, font = FONT, extra: Record<string, unknown> = {}) => ({
  id,
  family: 'Alice Signature',
  sha256: sha(font),
  mediaType: 'font/ttf',
  aspectRatio: 3.2,
  glyphCode: 0xe090,
  svgPath: 'M10 50 L100 20 Q150 10 200 60 Z',
  svgWidth: 230,
  svgHeight: 72,
  ...extra,
});

async function upload(c: Client, data: string, mediaType = 'font/ttf'): Promise<number> {
  return (await c.put(`/api/pictures/${sha(data)}`, { mediaType, data })).status;
}
/** The font held by the account, whether it was (200) or not (201): the route collects a font nothing names. */
async function hold(c: Client, data: string): Promise<void> {
  const status = await upload(c, data);
  assert.ok(status === 200 || status === 201, `upload: ${status}`);
}
const userId = async (email: string) => (await db.query<{ id: string }>('select id from users where email = $1', [email])).rows[0]!.id;

before(async () => {
  db = await createTestDb();
  server = await startTestServer(db, undefined, { pictureGcGraceSeconds: 0 });
  alice = new Client(server.base);
  bob = new Client(server.base);
  await registerUser(alice, 'alice@example.com');
  await registerUser(bob, 'bob@example.com');
  assert.equal(await upload(alice, FONT), 201);
});

after(async () => {
  await server.close();
});

test('create, read with an ETag, list (with the docs), update with the revision, delete', async () => {
  const created = await alice.put('/api/signatures/s1', { name: 'My hand', doc: sig('s1') });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const s = created.body.signature as { key: string; name: string; revision: number; doc: { id: string } };
  assert.equal(s.key, 's1');
  assert.equal(s.name, 'My hand');
  assert.equal(s.revision, 1);
  assert.equal(created.headers.get('etag'), '"1"');

  const got = await alice.get('/api/signatures/s1');
  assert.equal(got.status, 200);
  assert.equal(got.headers.get('etag'), '"1"');
  assert.deepEqual((got.body.signature as { doc: unknown }).doc, sig('s1'));

  const list = await alice.get('/api/signatures');
  assert.equal(list.status, 200);
  const rows = list.body.signatures as { key: string; revision: number; doc: unknown }[];
  assert.deepEqual(rows.map((r) => [r.key, r.revision]), [['s1', 1]]);
  assert.deepEqual(rows[0]!.doc, sig('s1'), 'the list carries each doc (the studio draws its cards from the outline)');

  const upd = await alice.put('/api/signatures/s1', { name: 'My hand II', doc: sig('s1'), revision: 1 });
  assert.equal(upd.status, 200);
  assert.equal((upd.body.signature as { revision: number }).revision, 2);
  const viaHeader = await alice.put('/api/signatures/s1', { name: 'My hand III', doc: sig('s1') }, { 'if-match': '"2"' });
  assert.equal(viaHeader.status, 200);
  assert.equal(viaHeader.headers.get('etag'), '"3"');

  const staleDel = await alice.request('DELETE', '/api/signatures/s1', undefined, { 'if-match': '"2"' });
  assert.equal(staleDel.status, 409);
  assert.equal((staleDel.body.signature as { revision: number }).revision, 3);
  assert.equal((await alice.request('DELETE', '/api/signatures/s1', undefined, { 'if-match': '"3"' })).status, 204);
  assert.equal((await alice.get('/api/signatures/s1')).status, 404);
  assert.equal((await alice.delete('/api/signatures/s1')).status, 404);
});

test('a stale write gets 409 with the current copy; no base on an existing row 428; a base on a missing row 404', async () => {
  await hold(alice, FONT);
  assert.equal((await alice.put('/api/signatures/s2', { name: 'Two', doc: sig('s2') })).status, 201);
  const stale = await alice.put('/api/signatures/s2', { name: 'Two', doc: sig('s2'), revision: 7 });
  assert.equal(stale.status, 409);
  assert.equal((stale.body.signature as { revision: number }).revision, 1);
  const noBase = await alice.put('/api/signatures/s2', { name: 'Two', doc: sig('s2') });
  assert.equal(noBase.status, 428);
  assert.equal((await alice.put('/api/signatures/nobody', { name: 'X', doc: sig('nobody'), revision: 1 })).status, 404);
  assert.equal((await alice.delete('/api/signatures/s2')).status, 204);
});

test("owner isolation: bob can't list, read, write or delete alice's signatures (404 like a missing row)", async () => {
  await hold(alice, FONT);
  assert.equal((await alice.put('/api/signatures/mine', { name: 'Mine', doc: sig('mine') })).status, 201);
  assert.deepEqual((await bob.get('/api/signatures')).body.signatures, []);
  await hold(bob, FONT); // the same bytes in bob's own store: his write then reaches the row check
  assert.equal((await bob.get('/api/signatures/mine')).status, 404);
  assert.equal((await bob.put('/api/signatures/mine', { name: 'Taken', doc: sig('mine'), revision: 1 })).status, 404);
  assert.equal((await bob.delete('/api/signatures/mine')).status, 404);
  // bob's own create under the same key is his own row: alice's stays hers, untouched
  assert.equal((await bob.put('/api/signatures/mine', { name: 'His', doc: sig('mine') })).status, 201);
  assert.equal(((await alice.get('/api/signatures/mine')).body.signature as { name: string }).name, 'Mine');
  assert.equal(((await bob.get('/api/signatures/mine')).body.signature as { name: string }).name, 'His');
  assert.equal((await bob.delete('/api/signatures/mine')).status, 204);
  assert.equal((await alice.get('/api/signatures/mine')).status, 200, "bob's delete took his row only");
  assert.equal((await alice.delete('/api/signatures/mine')).status, 204);
});

test('the font must be held first (422 naming it), then the signature saves', async () => {
  const missing = await alice.put('/api/signatures/s3', { name: 'Three', doc: sig('s3', FONT2) });
  assert.equal(missing.status, 422);
  assert.deepEqual(missing.body.missingPictures, [sha(FONT2)]);
  assert.equal((await alice.get('/api/signatures/s3')).status, 404);
  assert.equal(await upload(alice, FONT2), 201);
  assert.equal((await alice.put('/api/signatures/s3', { name: 'Three', doc: sig('s3', FONT2) })).status, 201);
});

test('a font a signature names is never collected; it goes once no signature names it', async () => {
  const uid = await userId('alice@example.com');
  const held = async (h: string) => (await db.query('select 1 from pictures where user_id = $1 and sha256 = $2', [uid, h])).rows.length === 1;
  await collectUnusedPictures(db, uid, 0);
  assert.ok(await held(sha(FONT2)), 'named by s3');
  // s3 redrawn with the first font: the second is named by nothing and goes after the write
  await hold(alice, FONT);
  assert.equal((await alice.put('/api/signatures/s3', { name: 'Three', doc: sig('s3', FONT), revision: 1 })).status, 200);
  assert.ok(!(await held(sha(FONT2))), 'the old font is collected after the update');
  assert.ok(await held(sha(FONT)));
  assert.equal((await alice.delete('/api/signatures/s3')).status, 204);
  assert.ok(!(await held(sha(FONT))), 'collected once nothing names it');
});

test('input validation: key, name, doc fields, family, outline, sizes', async () => {
  await hold(alice, FONT);
  const bad = async (path: string, body: unknown, status: number, what: string) => {
    const r = await alice.put(path, body);
    assert.equal(r.status, status, `${what}: ${JSON.stringify(r.body)}`);
    assert.equal((await alice.get(path)).status, 404, `${what}: nothing written`);
  };
  await bad('/api/signatures/has%20space', { name: 'x', doc: sig('has space') }, 400, 'a key with a space');
  await bad('/api/signatures/' + 'k'.repeat(65), { name: 'x', doc: sig('k'.repeat(65)) }, 400, 'a key of 65 characters');
  await bad('/api/signatures/v1', { name: 'x', doc: sig('other') }, 400, "the path key is not the doc's id");
  await bad('/api/signatures/v1', { name: '  ', doc: sig('v1') }, 400, 'a blank name');
  await bad('/api/signatures/v1', { name: 'x'.repeat(121), doc: sig('v1') }, 400, 'a name of 121 characters');
  await bad('/api/signatures/v1', { name: 'x', doc: [] }, 400, 'an array doc');
  await bad('/api/signatures/v1', { name: 'x' }, 400, 'no doc');
  await bad('/api/signatures/v1', { name: 'x', doc: sig('v1', FONT, { ttfBase64: FONT }) }, 400, 'the font bytes inside the row');
  await bad('/api/signatures/v1', { name: 'x', doc: sig('v1', FONT, { family: 'Bad"; } body { color: red' }) }, 400, 'a family that could break a stylesheet');
  await bad('/api/signatures/v1', { name: 'x', doc: sig('v1', FONT, { family: ' Padded' }) }, 400, 'a family with a leading space');
  await bad('/api/signatures/v1', { name: 'x', doc: sig('v1', FONT, { mediaType: 'font/otf' }) }, 400, 'a font that is not the forged TrueType');
  await bad('/api/signatures/v1', { name: 'x', doc: sig('v1', FONT, { sha256: 'abc' }) }, 400, 'a hash that is not sha256 hex');
  await bad('/api/signatures/v1', { name: 'x', doc: sig('v1', FONT, { aspectRatio: 0 }) }, 400, 'a zero aspect ratio');
  await bad('/api/signatures/v1', { name: 'x', doc: sig('v1', FONT, { aspectRatio: 50 }) }, 400, 'an aspect ratio over 20');
  await bad('/api/signatures/v1', { name: 'x', doc: sig('v1', FONT, { svgPath: 'M0 0 <script>' }) }, 400, 'markup in the outline');
  await bad('/api/signatures/v1', { name: 'x', doc: sig('v1', FONT, { svgWidth: -1 }) }, 400, 'a negative width');
  const big = sig('v1', FONT, { svgPath: 'M0 0 ' + 'L1 1 '.repeat(SIGNATURE_DOC_MAX_BYTES / 5) });
  await bad('/api/signatures/v1', { name: 'x', doc: big }, 413, 'a doc over the limit');
  // the outline's own limit, under the doc's
  await bad('/api/signatures/v1', { name: 'x', doc: sig('v1', FONT, { svgPath: 'L'.repeat(96 * 1024 + 1) }) }, 400, 'an outline over its limit');
  assert.equal((await alice.put('/api/signatures/v1', { name: 'x', doc: sig('v1', FONT, { svgPath: 'L'.repeat(96 * 1024) }) })).status, 201, 'the longest outline saves');
  assert.equal((await alice.delete('/api/signatures/v1')).status, 204);
});

test(`at most ${SIGNATURES_PER_USER} signatures per account (413 with the limit); an update of an existing one still saves`, async () => {
  const uid = await userId('bob@example.com');
  for (let i = 0; i < SIGNATURES_PER_USER; i++)
    await db.query('insert into user_signatures (user_id, signature_key, name, doc) values ($1, $2, $3, $4)', [uid, 'cap' + i, 'Cap ' + i, JSON.stringify(sig('cap' + i))]);
  const bobFont = b64('\u0000\u0001\u0000\u0000 bob face');
  assert.equal(await upload(bob, bobFont), 201);
  const full = await bob.put(`/api/signatures/cap${SIGNATURES_PER_USER}`, { name: 'One Too Many', doc: sig(`cap${SIGNATURES_PER_USER}`, bobFont) });
  assert.equal(full.status, 413);
  assert.equal(full.body.limitSignatures, SIGNATURES_PER_USER);
  assert.equal((await bob.put('/api/signatures/cap7', { name: 'Seven', doc: sig('cap7', bobFont), revision: 1 })).status, 200);
  await db.query('delete from user_signatures where user_id = $1', [uid]);
});

test('signed out gets 401', async () => {
  const anon = new Client(server.base);
  assert.equal((await anon.get('/api/signatures')).status, 401);
  assert.equal((await anon.get('/api/signatures/x')).status, 401);
  assert.equal((await anon.put('/api/signatures/x', { name: 'x', doc: sig('x') })).status, 401);
  assert.equal((await anon.delete('/api/signatures/x')).status, 401);
});

test("Download all my data carries signatures.json, each font once as a file of its own, and the README's line; another account's never", async () => {
  const c = new Client(server.base);
  await registerUser(c, 'sigs-zip@example.com');
  assert.equal(await upload(c, FONT), 201);
  assert.equal((await c.put('/api/signatures/z1', { name: 'Zip One', doc: sig('z1') })).status, 201);
  assert.equal((await c.put('/api/signatures/z2', { name: 'Zip Two', doc: sig('z2') })).status, 201);
  await hold(alice, FONT);
  assert.equal((await alice.put('/api/signatures/not-yours', { name: 'Not Yours Sig', doc: sig('not-yours') })).status, 201);
  const res = await c.download('/api/account/export');
  assert.equal(res.status, 200);
  const entries = readZip(res.bytes);
  const get = (n: string) => entries.find((e) => e.name === n)?.data.toString('utf8');
  const file = JSON.parse(get('signatures.json') ?? 'null') as {
    signatures: { key: string; name: string; revision: number; createdAt: string; updatedAt: string; doc: unknown }[];
    fonts: { sha256: string; mediaType: string; file: string }[];
  };
  assert.deepEqual(file.signatures.map((x) => x.key), ['z1', 'z2']);
  assert.equal(file.signatures[0]!.name, 'Zip One');
  assert.ok(file.signatures[0]!.createdAt && file.signatures[0]!.updatedAt);
  assert.deepEqual(file.signatures[0]!.doc, sig('z1'), 'the doc as stored, outline included');
  assert.deepEqual(file.fonts, [{ sha256: sha(FONT), mediaType: 'font/ttf', file: `signatures/fonts/${sha(FONT)}.ttf` }]);
  const bytes = entries.find((e) => e.name === `signatures/fonts/${sha(FONT)}.ttf`);
  assert.ok(bytes && bytes.data.equals(Buffer.from(FONT, 'base64')), 'the font itself, byte for byte');
  assert.equal(entries.filter((e) => e.name.startsWith('signatures/fonts/')).length, 1);
  assert.match(get('README.txt') ?? '', /signatures\.json\s+Your signature fonts \(My signatures\) \(2\)/);
  assert.equal(JSON.parse(get('account.json') ?? '{}').counts.user_signatures, 2);
  assert.ok(!entries.some((e) => e.data.toString('utf8').includes('Not Yours Sig')));
  assert.equal((await alice.delete('/api/signatures/not-yours')).status, 204);
});

test('Delete my account removes its signatures (counted) and their fonts; the tables are owned, backed up and restorable', async () => {
  const c = new Client(server.base);
  await registerUser(c, 'sigs-leaving@example.com');
  const uid = await userId('sigs-leaving@example.com');
  assert.equal(await upload(c, FONT), 201);
  assert.equal((await c.put('/api/signatures/d1', { name: 'Leaving', doc: sig('d1') })).status, 201);
  const del = await c.post('/api/account/delete', { currentPassword: 'correct horse battery', confirmPhrase: 'delete my account' });
  assert.equal(del.status, 200, JSON.stringify(del.body));
  assert.equal((del.body.removed as Record<string, number>).user_signatures, 1);
  assert.equal((await db.query('select 1 from user_signatures where user_id = $1', [uid])).rows.length, 0);
  assert.equal((await db.query('select 1 from user_signature_pictures where user_id = $1', [uid])).rows.length, 0);
  assert.equal((await db.query('select 1 from pictures where user_id = $1', [uid])).rows.length, 0);
  assert.ok((ACCOUNT_DELETED_TABLES as readonly string[]).includes('user_signatures'));
  const order = BACKUP_TABLES as readonly string[];
  assert.ok(order.includes('user_signatures') && order.includes('user_signature_pictures'));
  assert.ok(order.indexOf('user_signatures') < order.indexOf('user_signature_pictures'), 'parents before children');
  assert.ok(order.indexOf('pictures') < order.indexOf('user_signature_pictures'), 'parents before children');
});
