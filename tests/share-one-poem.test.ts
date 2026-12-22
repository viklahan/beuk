import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { studioLook } from '../src/book/look/closure.js';
import type { Db } from '../src/db.js';
import { ONLY_NOTHING } from '../src/routes/shares.js';
import type { StoredLook } from '../src/shares/look.js';
import { renderSnapshot } from '../src/shares/render.js';
import { Client, createTestDb, registerUser, startTestServer, type TestServer } from './helpers.js';

/* BEUK:poemshare — a reading link to one section of a book, a single poem (Poem Mode v1.1, item 4): the copy holds that
   page and nothing else of the book, plain or in the book's look, and keeps to it when it is refreshed. And the plain
   copy sets a poem line by line. The poems and the picture were made up for the test. */

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const TIDE = 'The tide comes in on quiet feet,\n    it counts *the stones*\nand goes.\n\nAnd so do I.';
const doc = {
  meta: { title: 'Small Hours', author: 'A. Writer', language: 'en' },
  sections: [
    { id: 'stitle', kind: 'front', type: 'titlepage', title: '', content: '' },
    { id: 'scopy', kind: 'front', type: 'copyright', title: 'Copyright', content: 'Copyright words nobody was sent.' },
    { id: 'stoc', kind: 'front', type: 'toc', title: 'Contents', content: '' },
    { id: 'ssecret', kind: 'body', type: 'chapter', number: '1', title: 'Not For You', content: 'The unshared page.\n\n![A private picture](img:im1)' },
    { id: 'stide', kind: 'body', type: 'chapter', number: '2', title: 'Tide', mode: 'verse', content: TIDE },
    { id: 'snone', kind: 'body', type: 'chapter', number: '3', title: '', mode: 'verse', content: '*and* nobody was there\nto see it go' },
    { id: 'sout', kind: 'body', type: 'chapter', number: '4', title: 'Left Out', mode: 'verse', content: 'Unfinished', included: false },
  ],
  images: [{ id: 'im1', name: 'p', mediaType: 'image/png', ext: 'png', data: PNG }],
};
const OTHERS = /Not For You|unshared page|Copyright words|private picture|nobody was there|im1/;

let server: TestServer;
let db: Db;
let alice: Client;

before(async () => {
  db = await createTestDb();
  server = await startTestServer(db, undefined, {}, undefined, { shareLook: { studio: () => studioLook(), retryEveryMs: 20, retryWindowMs: 60_000 } });
  alice = new Client(server.base);
  await registerUser(alice, 'one-poem@example.com');
});
after(async () => {
  await server.close();
});

type Listed = { id: string; title: string; sectionId: string | null; sectionCount: number; look: { status: string; why: string | null } };
const shelve = async (d: unknown = doc) => {
  const r = await alice.post('/api/manuscripts', { doc: d });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.manuscript as { id: string; revision: number };
};
const settled = async (id: string): Promise<Listed> => {
  const until = Date.now() + 120_000;
  for (;;) {
    const s = ((await alice.get('/api/shares')).body.shares as Listed[]).find((x) => x.id === id)!;
    if (s.look.status !== 'building') return s;
    assert.ok(Date.now() < until, 'the look was built in time');
    await new Promise((r) => setTimeout(r, 100));
  }
};
const page = async (p: string) => (await fetch(server.base + p)).text();

test('the plain copy sets a poem line by line, its indents kept; prose is as it was', () => {
  const { snapshot } = renderSnapshot(doc, '');
  const html = (id: string) => snapshot.sections.find((s) => s.id === id)!.html;
  assert.ok(html('stide').includes('<p class="vs" data-p="0">The tide comes in on quiet feet,<br>\u00a0\u00a0\u00a0\u00a0it counts <em>the stones</em><br>and goes.</p>'), html('stide'));
  assert.ok(html('stide').includes('<p class="vs" data-p="1">And so do I.</p>'));
  const prose = renderSnapshot({ sections: [{ id: 'a', kind: 'body', type: 'chapter', title: 'A', content: TIDE }] }, '').snapshot.sections[0].html;
  assert.ok(prose.includes('<p data-p="0">The tide comes in on quiet feet,  it counts <em>the stones</em> and goes.</p>'), prose);
  // a poem is listed as the Contents page lists it: its title, an untitled one by its first line
  assert.deepEqual(snapshot.sections.map((s) => s.label), ['Copyright', '1 · Not For You', 'Tide', 'and nobody was there']);
});

test('a copy of one poem holds that poem and nothing else of the book, plain and in its look', async () => {
  const m = await shelve();
  const r = await alice.post('/api/shares', { manuscriptId: m.id, sectionId: 'stide' });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const { share, token } = r.body as { share: Listed; token: string };
  assert.deepEqual([share.title, share.sectionId, share.sectionCount], ['Tide', 'stide', 1]);
  const s = await settled(share.id);
  assert.equal(s.look.status, 'ready', `why: ${s.look.why}`);
  const row = (await db.query<{ snapshot: unknown; images: unknown; look: StoredLook }>('select snapshot, images, look from shares where id = $1', [share.id])).rows[0];
  assert.deepEqual(row.look.sections.map((x) => x.id), ['stide']);
  assert.deepEqual([...row.look.sections[0].html.matchAll(/ data-p="(\d+)"/g)].map((x) => x[1]), ['0', '1'], 'a reader can comment on each stanza');
  assert.deepEqual(row.images, {});
  assert.doesNotMatch(JSON.stringify(row), OTHERS, 'what is stored for the link names nothing else of the book');
  const html = await page(`/read/${token}`);
  assert.match(html, /<title>[^<]*Tide[^<]*<\/title>/);
  assert.match(html, /<h1 class="rd-book">Small Hours<\/h1>/);
  assert.match(html, /data-section="stide"/);
  assert.doesNotMatch(html, OTHERS);
  assert.doesNotMatch(html, /id="rdContents"|<details class="rd-nav"|<nav class="rd-pager"/, 'one page: nothing to list or turn to');
  // asked for another page, it answers with the one it has
  assert.match(await page(`/read/${token}?c=3`), /data-section="stide"/);
  assert.equal((await fetch(`${server.base}/read/${token}/img/im1`)).status, 404);
  // the look carries the book's own stylesheet; without one, the plain page sets the stanzas apart itself
  assert.ok(!html.includes('p.vs{'), 'the look page needs no rule of the plain one');
  await db.query("update shares set look = null where id = $1", [share.id]);
  const plain = await page(`/read/${token}`);
  assert.ok(plain.includes('<p class="vs" data-p="1">And so do I.</p>') && plain.includes('.rd-page p.vs{text-indent:0'), 'the stanzas stand apart');
});

test('refreshed, the copy is still of that poem; gone from the book, the readers keep the copy they have', async () => {
  const m = await shelve();
  const { share, token } = (await alice.post('/api/shares', { manuscriptId: m.id, sectionId: 'snone', title: 'For Ana' })).body as { share: Listed; token: string };
  assert.equal(share.title, 'For Ana');
  await settled(share.id);
  const put = async (sections: unknown[]) => {
    await db.query('update manuscripts set doc = $2::jsonb, updated_at = now() where id = $1', [m.id, JSON.stringify({ ...doc, sections })]);
  };
  await put(doc.sections.map((s) => (s.id === 'snone' ? { ...s, content: 'and somebody came' } : s)));
  const again = await alice.post(`/api/shares/${share.id}/republish`, {});
  assert.equal(again.status, 200, JSON.stringify(again.body));
  assert.deepEqual([(again.body.share as Listed).sectionId, (again.body.share as Listed).sectionCount], ['snone', 1]);
  assert.equal((await settled(share.id)).look.status, 'ready');
  assert.match(await page(`/read/${token}`), /and somebody came/);
  await put(doc.sections.filter((s) => s.id !== 'snone'));
  const gone = await alice.post(`/api/shares/${share.id}/republish`, {});
  assert.deepEqual([gone.status, gone.body.error], [409, ONLY_NOTHING]);
  assert.match(await page(`/read/${token}`), /and somebody came/);
});

test('a poem that is not in the book, or a name that is none, makes no link', async () => {
  const m = await shelve();
  for (const id of ['sout', 'stoc', 'nowhere']) {
    const r = await alice.post('/api/shares', { manuscriptId: m.id, sectionId: id });
    assert.deepEqual([r.status, r.body.error], [409, ONLY_NOTHING], id);
  }
  for (const id of ['', 'a b', '../x', 7, null]) assert.equal((await alice.post('/api/shares', { manuscriptId: m.id, sectionId: id })).status, 400, String(id));
  const all = ((await alice.get(`/api/shares?manuscriptId=${m.id}`)).body.shares as Listed[]).length;
  assert.equal(all, 0);
  // a copy of the whole book is as it was
  const whole = (await alice.post('/api/shares', { manuscriptId: m.id })).body.share as Listed;
  assert.deepEqual([whole.title, whole.sectionId, whole.sectionCount], ['Small Hours', null, 4]);
  await settled(whole.id);
});
