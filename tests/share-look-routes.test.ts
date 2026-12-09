import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { Db } from '../src/db.js';
import { studioLook, type LookSandbox } from '../src/book/look/closure.js';
import { STUDIO_FONT_CSS } from '../src/book/studio/fonts.js';
import { readerHeaders, renderReaderPage } from '../src/shares/reader.js';
import { renderSnapshot, type Snapshot } from '../src/shares/render.js';
import type { StoredLook } from '../src/shares/look.js';
import { Client, createTestDb, registerUser, startTestServer, type TestServer } from './helpers.js';

/* BEUK:booklook-routes — the share routes start the look's background build
   (Task 5) and the reader page wears the stored look when it is ready: the
   page's CSP unchanged, the look's stylesheet from /read/<token>/book.css,
   comments pinned as the plain copy pins them. Old shares serve as before. */

const doc = {
  meta: { title: 'The Lantern Coast', author: 'A. Writer', language: 'en' },
  sections: [
    { id: 'sec-tp', kind: 'front', type: 'titlepage', title: '', content: '' },
    { id: 'sec-one', kind: 'body', type: 'chapter', number: 'One', title: 'First Light', content: 'It began with the tide, as these things do.\n\nThe second paragraph, here it is, long enough to pin.' },
    { id: 'sec-two', kind: 'body', type: 'chapter', number: 'Two', title: 'Fog', content: 'The fog came in over the water, slowly.' },
  ],
  images: [],
};

/* The studio the server's look builds use: the real one, behind a gate a test may close. */
let gate: Promise<void> | null = null;
/** Set when a build reached the gate (it holds its place on the EPUB queue then). */
let atGate = false;
const studio = (): LookSandbox => {
  const real = studioLook();
  return {
    source: real.source,
    build: async (state, opts) => {
      if (gate) {
        atGate = true;
        await gate;
      }
      return real.build(state, opts);
    },
  };
};

/* A save between the route's snapshot and the job's start: when armed, the
   manuscript's updated_at moves just before the job stamps 'building'. */
let bumpBeforeStart = false;
/* When armed, the job's 'building' stamp fails: the build never starts (plain() is then a guarded no-op). */
let failBuildingStamp = false;
let base: Db;
const spy = (inner: Db): Db => ({
  query: (async (text: string, params?: unknown[]) => {
    if (failBuildingStamp && /update shares set look_status = 'building'/.test(text)) {
      failBuildingStamp = false;
      throw new Error('the building stamp failed (test)');
    }
    if (bumpBeforeStart && /update shares set look_status = 'building'/.test(text)) {
      bumpBeforeStart = false;
      await inner.query(
        `update manuscripts set updated_at = updated_at + interval '1 second' where id = (select manuscript_id from shares where id = $1)`,
        [params?.[0]],
      );
    }
    return inner.query(text, params);
  }) as Db['query'],
  tx: (fn) => inner.tx(fn),
});

let server: TestServer;
let db: Db;
let alice: Client;

before(async () => {
  base = await createTestDb();
  db = spy(base);
  // ARC set up as page-looks.test.ts sets it, so a campaign can be started (its EPUB is built on the same queue).
  const arc = { mailFrom: 'Beuk readers <readers@example.com>', smtpUrl: 'smtp://u:p@127.0.0.1:9', suppressionSalt: 'salt-look-routes-0123456789abcdef' };
  server = await startTestServer(db, undefined, { arc }, undefined, {
    arcMailer: null,
    shareLook: { studio, retryEveryMs: 20, retryWindowMs: 60_000 },
  });
  alice = new Client(server.base);
  await registerUser(alice, 'look-routes@example.com');
});

after(async () => {
  await server.close();
});

async function newManuscript(d: Record<string, unknown> = doc): Promise<string> {
  const r = await alice.post('/api/manuscripts', { doc: d });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return (r.body.manuscript as { id: string }).id;
}

type ListedShare = { id: string; look: { status: string; why: string | null } };
async function listed(id: string): Promise<ListedShare> {
  const r = await alice.get('/api/shares');
  assert.equal(r.status, 200);
  const s = (r.body.shares as ListedShare[]).find((x) => x.id === id);
  assert.ok(s, 'the share is listed');
  return s;
}

/** Wait for the share's build to end (the list says neither building nor old). */
async function settled(id: string, ms = 120_000): Promise<ListedShare> {
  const until = Date.now() + ms;
  for (;;) {
    const s = await listed(id);
    if (s.look.status !== 'building') return s;
    if (Date.now() > until) throw new Error(`the look of ${id} was still building after ${ms} ms`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

async function newShare(manuscriptId: string) {
  const r = await alice.post('/api/shares', { manuscriptId });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body as { share: ListedShare; token: string };
}

async function readyShare(d: Record<string, unknown> = doc) {
  const created = await newShare(await newManuscript(d));
  const s = await settled(created.share.id);
  assert.equal(s.look.status, 'ready', `why: ${s.look.why}`);
  const row = await base.query<{ look: StoredLook }>('select look from shares where id = $1', [created.share.id]);
  return { ...created, look: row.rows[0].look };
}

async function getPage(path: string) {
  const res = await fetch(`${server.base}${path}`);
  return { status: res.status, headers: res.headers, html: await res.text() };
}

const nonceOf = (csp: string) => /'nonce-([^']+)'/.exec(csp)?.[1] ?? '';

test('a share made before the look reads exactly as before', async () => {
  const u = await base.query<{ id: string }>('select id from users where email = $1', ['look-routes@example.com']);
  const { snapshot, images } = renderSnapshot(doc, 'T');
  const token = randomBytes(24).toString('base64url');
  const sh = await base.query<{ id: string }>(
    `insert into shares (owner_id, token_hash, title, snapshot, images) values ($1, $2, 'T', $3, $4) returning id`,
    [u.rows[0].id, createHash('sha256').update(token).digest('hex'), JSON.stringify(snapshot), JSON.stringify(images)],
  );
  const check = async (what: string) => {
    const page = await getPage(`/read/${token}`);
    assert.equal(page.status, 200);
    const csp = page.headers.get('content-security-policy') ?? '';
    const nonce = nonceOf(csp);
    assert.ok(nonce, 'the page has a nonce');
    assert.equal(csp, readerHeaders(nonce)['Content-Security-Policy']);
    assert.doesNotMatch(page.html, /rd-booklook/, what);
    assert.doesNotMatch(page.html, /book\.css/, what);
    const expected = renderReaderPage({
      nonce, token, snapshot: snapshot as Snapshot, chapter: 0, allowComments: true, readerNameRequired: true, lang: 'en',
    });
    assert.equal(page.html, expected, what);
  };
  await check('look_status null');
  // a look still building, or left plain, is read plain too
  await base.query(`update shares set look_status = 'building', look_started_at = now() where id = $1`, [sh.rows[0].id]);
  await check('building');
  await base.query(`update shares set look_status = 'plain', look_why = 'failed' where id = $1`, [sh.rows[0].id]);
  await check('plain');
  assert.equal((await getPage(`/read/${token}/book.css`)).status, 404, 'no look, no book.css');
  // the list says old for a share from before the feature
  await base.query(`update shares set look_status = null, look_why = null, look_started_at = null where id = $1`, [sh.rows[0].id]);
  assert.deepEqual((await listed(sh.rows[0].id)).look, { status: 'old', why: null });
});

test("a ready share reads in the book's look", async () => {
  const { token, look } = await readyShare();
  assert.equal(look.sections[0].comments, false, 'the title page leads');
  const page = await getPage(`/read/${token}`);
  assert.equal(page.status, 200);
  const csp = page.headers.get('content-security-policy') ?? '';
  const nonce = nonceOf(csp);
  assert.equal(csp, readerHeaders(nonce)['Content-Security-Policy'], 'the CSP is not loosened');
  for (const [k, v] of Object.entries(readerHeaders(nonce))) assert.equal(page.headers.get(k), v, k);
  assert.match(page.html, /<main class="rd-lookpage" id="rdRoot" dir="ltr"/);
  assert.match(page.html, /<div class="rd-booklook">/);
  assert.match(page.html, /<link rel="stylesheet" href="\/assets\/fonts\/fonts\.css"/);
  assert.ok(page.html.includes(`<link rel="stylesheet" href="/read/${token}/book.css"`), 'the look stylesheet is linked');
  assert.doesNotMatch(page.html, /\sstyle=/, 'no style attribute anywhere');
  // the title page's empty label reads in the reader's words; it takes no comments
  assert.match(page.html, /aria-current="page">Title page</);
  assert.match(page.html, /data-allow="0"/);
  assert.match(page.html, /Comments are open on the chapters, not on this page\./);
  assert.doesNotMatch(page.html, /id="rdForm"/);
  // a chapter: the comment form, as today
  const ch = await getPage(`/read/${token}?c=1`);
  assert.match(ch.html, /data-allow="1"/);
  assert.match(ch.html, /id="rdForm"/);
  assert.match(ch.html, /data-section="sec-one"/);
  assert.match(ch.html, /data-p="\d+"/);
  // the reader script finds blocks in either body
  assert.ok(ch.html.includes(".rd-page [data-p], .rd-booklook [data-p]"));
});

/* BEUK:sharecontents (V, 2026-12-09: "we want it tappable and easier") — a share with the book's Contents page
   opens on it; each entry is a link to its page in the share; a Contents link in the header leads back from every
   page; a book with no Contents page keeps its chapter menu, opened by a Contents button. */
const tocDoc = {
  meta: { title: 'The Lantern Coast', author: 'A. Writer', language: 'en' },
  sections: [
    { id: 'sec-tp', kind: 'front', type: 'titlepage', title: '', content: '' },
    { id: 'sec-toc', kind: 'front', type: 'toc', title: 'Contents', content: '' },
    { id: 'sec-part', kind: 'body', type: 'part', number: 'One', title: 'Ebb', content: '' },
    { id: 'sec-one', kind: 'body', type: 'chapter', number: 'One', title: 'First Light', content: 'It began with the tide, as these things do.' },
    { id: 'sec-two', kind: 'body', type: 'chapter', number: 'Two', title: 'Fog', content: 'The fog came in over the water, slowly.' },
  ],
  images: [],
};

test('a share with a Contents page opens on it, and each entry opens its page', async () => {
  const { token, look } = await readyShare(tocDoc);
  const ids = look.sections.map((s) => s.id);
  assert.deepEqual(ids, ['sec-tp', 'sec-toc', 'sec-one', 'sec-two'], 'the title-only Part is not in the share');
  const at = (id: string) => ids.indexOf(id);
  const page = await getPage(`/read/${token}`);
  assert.equal(page.status, 200);
  assert.match(page.html, /data-section="sec-toc"/, 'a new reader starts on the Contents page');
  // the entries: links to the share's own pages, in the Contents order; the Part, not in the share, is text
  const entries = [...page.html.matchAll(/<li[^>]*>(?:<a class="toc-link" href="([^"]+)">)?<span class="toc-label">([^<]*)<\/span>/g)].map((m) => [m[2], m[1] ?? null]);
  assert.deepEqual(entries, [
    // the engine lists the untitled title page with no words: set as text, never a link with nothing to read
    ['', null],
    ['Part One · Ebb', null],
    ['Chapter One · First Light', `/read/${token}?c=${at('sec-one')}`],
    ['Chapter Two · Fog', `/read/${token}?c=${at('sec-two')}`],
  ]);
  assert.doesNotMatch(page.html, /<a class="toc-link" href="[^"]*"><span class="toc-label"><\/span><\/a>/, 'no empty link');
  // the way back: a Contents link in the header, current here, on every page
  assert.match(page.html, new RegExp(`<a class="rd-contents" href="/read/${token}\\?c=${at('sec-toc')}" aria-current="page">Contents</a>`));
  const ch = await getPage(`/read/${token}?c=${at('sec-two')}`);
  assert.match(ch.html, /data-section="sec-two"/);
  assert.match(ch.html, new RegExp(`<a class="rd-contents" href="/read/${token}\\?c=${at('sec-toc')}">Contents</a>`));
  // a link a mail app or shortener left an empty or garbled ?c= on opens where the plain link does
  for (const q of ['?c=', '?c=abc']) assert.match((await getPage(`/read/${token}${q}`)).html, /data-section="sec-toc"/, q);
  // the title page is still there, a page back
  const tp = await getPage(`/read/${token}?c=0`);
  assert.match(tp.html, /data-section="sec-tp"/);
  // and the chapter menu stays, as a quick jump
  assert.match(page.html, /<details class="rd-nav"/);
  // still the same CSP: links only, no script of their own
  assert.equal(page.headers.get('content-security-policy'), readerHeaders(nonceOf(page.headers.get('content-security-policy') ?? ''))['Content-Security-Policy']);
  assert.doesNotMatch(page.html, /\son[a-z]+=/i, 'no inline handlers');
});

test('a share with no Contents page opens as before, with a Contents button for the chapter menu', async () => {
  const { token } = await readyShare();
  const page = await getPage(`/read/${token}`);
  assert.match(page.html, /data-section="sec-tp"/, 'it opens on its first page, as before');
  assert.doesNotMatch(page.html, /class="rd-contents"/);
  // the button is hidden until the page's script can open the menu with it
  assert.match(page.html, /<button type="button" class="rd-menu" id="rdContents" hidden aria-controls="rdNav" aria-expanded="false">Contents<\/button>/);
  assert.match(page.html, /<details class="rd-nav" id="rdNav">/);
});

test('book.css', async () => {
  const { token, look, share } = await readyShare();
  const res = await fetch(`${server.base}/read/${token}/book.css`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'text/css; charset=utf-8');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('cache-control'), 'private, no-cache');
  assert.equal(await res.text(), look.css);
  assert.equal((await fetch(`${server.base}/read/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/book.css`)).status, 404);
  assert.equal((await alice.post(`/api/shares/${share.id}/revoke`, {})).status, 200);
  assert.equal((await fetch(`${server.base}/read/${token}/book.css`)).status, 410);
});

test('a comment on a pinned paragraph keeps its pin', async () => {
  const { token, look } = await readyShare();
  const sec = look.sections.find((s) => s.id === 'sec-one');
  assert.ok(sec && sec.comments);
  const pins = [...sec.html.matchAll(/data-p="(\d+)"/g)].map((m) => Number(m[1]));
  assert.ok(pins.length > 0, 'the chapter has pinned blocks');
  const p = pins[pins.length - 1];
  const post = async (body: Record<string, unknown>) => {
    const res = await fetch(`${server.base}/read/${token}/comments`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    return { status: res.status, body: (await res.json()) as { comment: { id: string } } };
  };
  const pinned = await post({ sectionId: 'sec-one', paragraph: p, quote: 'the second paragraph', body: 'Lovely.', readerName: 'R' });
  assert.equal(pinned.status, 201);
  const quoteOnly = await post({ sectionId: 'sec-one', paragraph: null, quote: 'First Light', body: 'The title!', readerName: 'R' });
  assert.equal(quoteOnly.status, 201);
  const rows = await base.query<{ id: string; paragraph_index: number | null; quote: string | null }>(
    'select id, paragraph_index, quote from share_comments where id = any($1::uuid[])',
    [[pinned.body.comment.id, quoteOnly.body.comment.id]],
  );
  const byId = new Map(rows.rows.map((r) => [r.id, r]));
  assert.equal(byId.get(pinned.body.comment.id)?.paragraph_index, p);
  assert.equal(byId.get(quoteOnly.body.comment.id)?.paragraph_index, null);
  assert.equal(byId.get(quoteOnly.body.comment.id)?.quote, 'First Light');
  // the title page is shown but takes no comments
  const front = await post({ sectionId: look.sections[0].id, paragraph: null, quote: '', body: 'x', readerName: 'R' });
  assert.equal(front.status, 400);
});

test('making a share answers at once', async () => {
  let release!: () => void;
  gate = new Promise<void>((r) => { release = r; });
  try {
    const mid = await newManuscript();
    const timeout = new Promise<'slow'>((r) => setTimeout(() => r('slow'), 5_000));
    const answered = await Promise.race([alice.post('/api/shares', { manuscriptId: mid }), timeout]);
    assert.notEqual(answered, 'slow', 'POST /api/shares answered before the build ended');
    if (answered === 'slow') return;
    assert.equal(answered.status, 201);
    const id = (answered.body.share as ListedShare).id;
    assert.deepEqual((answered.body.share as ListedShare).look, { status: 'building', why: null });
    assert.deepEqual((await listed(id)).look, { status: 'building', why: null });
    release();
    assert.deepEqual((await settled(id)).look, { status: 'ready', why: null });
  } finally {
    gate = null;
    release();
  }
});

test("an ARC started right after sharing is never refused for the look", async () => {
  // page-looks.test.ts does exactly this: share a book, then start an ARC at once, as the same writer.
  let release!: () => void;
  gate = new Promise<void>((r) => { release = r; });
  atGate = false;
  try {
    const created = await newShare(await newManuscript());
    const until = Date.now() + 60_000;
    while (!atGate) {
      if (Date.now() > until) throw new Error('the look build never reached its build step');
      await new Promise((r) => setTimeout(r, 20));
    }
    // the look holds the EPUB queue now; the writer's own ARC build waits behind it at most
    const arc = alice.post('/api/arc', {
      manuscriptId: await newManuscript(),
      launchDate: '2027-02-14',
      closesAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
      tz: 'Europe/London',
    });
    await new Promise((r) => setTimeout(r, 300));
    release();
    const r = await arc;
    assert.notEqual(r.status, 429, JSON.stringify(r.body));
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal((await settled(created.share.id)).look.status, 'ready');
  } finally {
    gate = null;
    release();
  }
});

test('republish drops the old look at once and builds the new one', async () => {
  const { share, token } = await readyShare();
  let release!: () => void;
  gate = new Promise<void>((r) => { release = r; });
  try {
    const r = await alice.post(`/api/shares/${share.id}/republish`, {});
    assert.equal(r.status, 200);
    const during = ['building', 'old'];
    assert.ok(during.includes((r.body.share as ListedShare).look.status), JSON.stringify(r.body.share));
    // before the new build settles: readers get the new plain copy, never the old look
    const page = await getPage(`/read/${token}`);
    assert.equal(page.status, 200);
    assert.doesNotMatch(page.html, /rd-booklook/);
    assert.equal((await getPage(`/read/${token}/book.css`)).status, 404);
    assert.ok(during.includes((await listed(share.id)).look.status));
    release();
    assert.equal((await settled(share.id)).look.status, 'ready');
    assert.match((await getPage(`/read/${token}`)).html, /rd-booklook/);
  } finally {
    gate = null;
    release();
  }
});

test('a republish whose build never starts leaves no old look behind', async () => {
  const { share, token } = await readyShare();
  failBuildingStamp = true;
  const r = await alice.post(`/api/shares/${share.id}/republish`, {});
  assert.equal(r.status, 200);
  await new Promise((res) => setTimeout(res, 200));
  assert.equal(failBuildingStamp, false, 'the stamp was tried and failed');
  const page = await getPage(`/read/${token}`);
  assert.doesNotMatch(page.html, /rd-booklook/, 'the old look is not served over the new snapshot');
  assert.equal((await getPage(`/read/${token}/book.css`)).status, 404);
  assert.deepEqual((await listed(share.id)).look, { status: 'old', why: null });
  const row = await base.query<{ look: unknown }>('select look from shares where id = $1', [share.id]);
  assert.equal(row.rows[0].look, null);
});

test('a save between the snapshot and the build is plain: changed', async () => {
  bumpBeforeStart = true;
  const created = await newShare(await newManuscript());
  const s = await settled(created.share.id);
  assert.equal(bumpBeforeStart, false, 'the save happened');
  assert.deepEqual(s.look, { status: 'plain', why: 'changed' });
});

test('an ARC share builds no look', async () => {
  const mid = await newManuscript();
  const created = await newShare(mid);
  await settled(created.share.id);
  const u = await base.query<{ id: string }>('select id from users where email = $1', ['look-routes@example.com']);
  await base.query(
    `insert into arc_campaigns (share_id, owner_id, manuscript_id, signup_token_hash, max_claims, approval_mode, launch_date, closes_at, tz)
     values ($1, $2, $3, $4, 5, 'instant', '2030-01-01', '2030-02-01T00:00:00Z', 'UTC')`,
    [created.share.id, u.rows[0].id, mid, `arc-${Math.random()}`],
  );
  await base.query('update shares set look = null, look_status = null, look_why = null, look_started_at = null where id = $1', [created.share.id]);
  const r = await alice.post(`/api/shares/${created.share.id}/republish`, {});
  assert.equal(r.status, 409);
  await new Promise((res) => setTimeout(res, 200));
  const row = await base.query<{ look_status: string | null }>('select look_status from shares where id = $1', [created.share.id]);
  assert.equal(row.rows[0].look_status, null);
});

test('a look page labels an untitled copyright page, and a right-to-left look sets dir', () => {
  const snapshot = renderSnapshot(doc, 'T').snapshot;
  const look: StoredLook = {
    v: 1,
    css: '.rd-booklook p{margin:0}',
    sections: [
      { id: 'cr', label: '', html: '<div class="copyright"><p>© 2026</p></div>', comments: false },
      ...snapshot.sections.map((s) => ({ id: s.id, label: s.label, html: s.html, comments: true })),
    ],
    fontsLeftOut: [],
    anchored: { matched: 0, total: 0 },
    dir: 'rtl',
    builtAt: '2026-12-07T00:00:00.000Z',
    engine: 'e',
  };
  const html = renderReaderPage({ nonce: 'n', token: 'tok', snapshot, chapter: 0, allowComments: true, readerNameRequired: true, lang: 'en', look });
  assert.match(html, /aria-current="page">Copyright</);
  assert.match(html, /<main class="rd-lookpage" id="rdRoot" dir="rtl"/);
  // the comment box paints above the look (a fixed element in the book cannot cover the form)
  assert.match(html, /\.rd-box\{position:relative;z-index:2\}/);
});

test("a look page links every font stylesheet the studio links, before book.css; a plain page none of the new ones", () => {
  const snapshot = renderSnapshot(doc, 'T').snapshot;
  const look: StoredLook = {
    v: 1,
    css: '.rd-booklook h2{font-family:"Abril Fatface",serif}',
    sections: snapshot.sections.map((s) => ({ id: s.id, label: s.label, html: s.html, comments: true })),
    fontsLeftOut: [],
    anchored: { matched: 0, total: 0 },
    dir: 'ltr',
    builtAt: '2026-12-07T00:00:00.000Z',
    engine: 'e',
  };
  const page = (o: { look?: StoredLook }) =>
    renderReaderPage({ nonce: 'n', token: 'tok', snapshot, chapter: 0, allowComments: true, readerNameRequired: true, lang: 'en', ...o });
  assert.ok(STUDIO_FONT_CSS.includes('fonts-display.css') && STUDIO_FONT_CSS.includes('fonts-scripts.css'));
  const withLook = page({ look });
  const links = [...withLook.matchAll(/<link rel="stylesheet" href="([^"]+)" \/>/g)].map((m) => m[1]);
  assert.deepEqual(links, ['/help/warmth.css', ...STUDIO_FONT_CSS.map((f) => `/assets/fonts/${f}`), '/read/tok/book.css']);
  const plain = page({});
  for (const f of STUDIO_FONT_CSS) assert.ok(!plain.includes(`/assets/fonts/${f}`), `a plain page links no ${f}`);
});

test("a named link's watermark stays over the book's look", () => {
  const snapshot = renderSnapshot(doc, 'T').snapshot;
  const look: StoredLook = {
    v: 1,
    css: '.rd-booklook .insert{background:#fcfaf3}',
    sections: snapshot.sections.map((s) => ({ id: s.id, label: s.label, html: s.html, comments: true })),
    fontsLeftOut: [],
    anchored: { matched: 0, total: 0 },
    dir: 'ltr',
    builtAt: '2026-12-07T00:00:00.000Z',
    engine: 'e',
  };
  const recipient = { name: 'Rhea', createdAt: '2026-12-01T00:00:00.000Z' };
  const page = (o: { look?: StoredLook; recipient?: typeof recipient }) =>
    renderReaderPage({ nonce: 'n', token: 'tok', snapshot, chapter: 0, allowComments: true, readerNameRequired: true, lang: 'en', ...o });
  const lift = /\.rd-stamp\{z-index:2\}/;
  // the engine paints opaque blocks (.insert, .log-dark, backdrops): the stamp must not sit under them
  assert.match(page({ look, recipient }), lift);
  assert.match(page({ look, recipient }), /<div class="rd-stamp" aria-hidden="true"><\/div>/);
  assert.doesNotMatch(page({ recipient }), lift, 'a plain named page is as it was');
  assert.doesNotMatch(page({ look }), lift, 'no stamp, no rule');
});


/* ---------- BEUK:booklook-fonts — the book's uploaded fonts, served from the share's own link (V, 2026-12-08) ---------- */

const FIX = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
/** The uploaded-font book: one upload, "Writer Hand" (a real TrueType), the body font. */
const fontBook = (): Record<string, unknown> =>
  structuredClone((JSON.parse(readFileSync(path.join(FIX, 'epub-parity/books/uploaded-font.json'), 'utf8')) as { book: Record<string, unknown> }).book);
type LookFontEntry = { sha: string; family: string; ext: string; weight: string };
type FontLook = StoredLook & { fonts?: LookFontEntry[]; fontFiles?: Record<string, string> };
const faceRule = (token: string, f: LookFontEntry) =>
  `@font-face{font-family:"${f.family}";src:url("/read/${token}/font/${f.sha}.${f.ext}") format("${({ ttf: 'truetype', otf: 'opentype', woff: 'woff', woff2: 'woff2' } as Record<string, string>)[f.ext]}");font-weight:${f.weight};font-style:normal;}`;

let fontShare: Promise<{ share: ListedShare; token: string; look: FontLook; data: string }> | null = null;
/** One ready share of the uploaded-font book (its look is built once, by the real studio). */
const fontReady = () =>
  (fontShare ??= (async () => {
    const d = fontBook();
    const data = String((d.fonts as Array<{ data: string }>)[0].data);
    const r = await readyShare(d);
    return { ...r, look: r.look as FontLook, data };
  })());

test("the uploaded-font book: book.css leads with its @font-face, and the font route serves the exact bytes", async () => {
  const { token, look, data } = await fontReady();
  const sha = createHash('sha256').update(Buffer.from(data, 'base64')).digest('hex').slice(0, 16);
  assert.deepEqual(look.fonts, [{ sha, family: 'Writer Hand', ext: 'ttf', weight: 'normal' }]);
  assert.deepEqual(look.fontsLeftOut, []);
  const css = await fetch(`${server.base}/read/${token}/book.css`);
  assert.equal(css.status, 200);
  const text = await css.text();
  const rule = faceRule(token, look.fonts![0]);
  assert.equal(rule, `@font-face{font-family:"Writer Hand";src:url("/read/${token}/font/${sha}.ttf") format("truetype");font-weight:normal;font-style:normal;}`);
  assert.equal(text, `${rule}\n${look.css}`, 'the @font-face first, then the stored stylesheet unchanged');
  const res = await fetch(`${server.base}/read/${token}/font/${sha}.ttf`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'font/ttf');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('cache-control'), 'private, no-cache');
  assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
  assert.ok(Buffer.from(await res.arrayBuffer()).equals(Buffer.from(data, 'base64')), 'the exact bytes');
  // the page itself carries no font bytes and no @font-face (the CSP and the page are as before)
  const page = await getPage(`/read/${token}`);
  assert.equal(page.status, 200);
  assert.equal(page.headers.get('content-security-policy'), readerHeaders(nonceOf(page.headers.get('content-security-policy') ?? ''))['Content-Security-Policy']);
  assert.doesNotMatch(page.html, /@font-face|\/font\//);
});

test('the font route: a wrong sha or extension, a bad name, an unknown token: 404', async () => {
  const { token, look } = await fontReady();
  const f = look.fonts![0];
  const st = async (p: string) => (await fetch(`${server.base}${p}`)).status;
  assert.equal(await st(`/read/${token}/font/${f.sha}.otf`), 404, 'the URL ext must be the stored one');
  assert.equal(await st(`/read/${token}/font/${f.sha}.woff2`), 404);
  assert.equal(await st(`/read/${token}/font/${'0'.repeat(16)}.ttf`), 404);
  assert.equal(await st(`/read/${token}/font/${f.sha.toUpperCase()}.ttf`), 404);
  assert.equal(await st(`/read/${token}/font/${f.sha}`), 404);
  assert.equal(await st(`/read/${token}/font/${f.sha}.ttf.css`), 404);
  assert.equal(await st(`/read/${token}/font/fontFiles.ttf`), 404);
  assert.equal(await st(`/read/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/font/${f.sha}.ttf`), 404);
});

test('a named link gets the fonts under its own token, and a closed one 410', async () => {
  const { share, look } = await readyShare(fontBook()).then((r) => ({ ...r, look: r.look as FontLook }));
  const add = await alice.post(`/api/shares/${share.id}/readers`, { name: 'Rhea' });
  assert.equal(add.status, 201, JSON.stringify(add.body));
  const named = add.body.token as string;
  const f = look.fonts![0];
  const css = await (await fetch(`${server.base}/read/${named}/book.css`)).text();
  assert.ok(css.startsWith(faceRule(named, f) + '\n'), 'the rule points under the named token');
  const res = await fetch(`${server.base}/read/${named}/font/${f.sha}.ttf`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'font/ttf');
  const rid = (add.body.recipient as { id: string }).id;
  assert.equal((await alice.post(`/api/shares/${share.id}/readers/${rid}/revoke`, {})).status, 200);
  assert.equal((await fetch(`${server.base}/read/${named}/font/${f.sha}.ttf`)).status, 410);
});

test('a revoked share: 410 on the font route', async () => {
  const { share, token, look } = await readyShare(fontBook()).then((r) => ({ ...r, look: r.look as FontLook }));
  const f = look.fonts![0];
  assert.equal((await fetch(`${server.base}/read/${token}/font/${f.sha}.ttf`)).status, 200);
  assert.equal((await alice.post(`/api/shares/${share.id}/revoke`, {})).status, 200);
  assert.equal((await fetch(`${server.base}/read/${token}/font/${f.sha}.ttf`)).status, 410);
});

test('a font whose bytes are not a font is never served', async () => {
  const d = fontBook();
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 7)]);
  (d.fonts as Array<{ data: string }>)[0].data = png.toString('base64');
  const { token, look } = await readyShare(d).then((r) => ({ ...r, look: r.look as FontLook }));
  assert.deepEqual(look.fonts, []);
  assert.deepEqual(look.fontsLeftOut, ['Writer Hand']);
  const css = await (await fetch(`${server.base}/read/${token}/book.css`)).text();
  assert.equal(css, look.css, 'no @font-face');
  const sha = createHash('sha256').update(png).digest('hex').slice(0, 16);
  for (const ext of ['ttf', 'otf', 'woff', 'woff2', 'png']) assert.equal((await fetch(`${server.base}/read/${token}/font/${sha}.${ext}`)).status, 404, ext);
});

test('a plain share, and a look from before fonts: the font route 404, book.css as before', async () => {
  // a plain (old) share
  const u = await base.query<{ id: string }>('select id from users where email = $1', ['look-routes@example.com']);
  const { snapshot, images } = renderSnapshot(doc, 'T');
  const token = randomBytes(24).toString('base64url');
  await base.query(
    `insert into shares (owner_id, token_hash, title, snapshot, images) values ($1, $2, 'T', $3, $4)`,
    [u.rows[0].id, createHash('sha256').update(token).digest('hex'), JSON.stringify(snapshot), JSON.stringify(images)],
  );
  assert.equal((await fetch(`${server.base}/read/${token}/font/${'a'.repeat(16)}.ttf`)).status, 404);
  // a ready look stored before fonts were served: no fonts, no fontFiles
  const r = await readyShare(fontBook());
  const sha = (r.look as FontLook).fonts![0].sha;
  await base.query(`update shares set look = (look - 'fonts' - 'fontFiles') || '{"fontsLeftOut":["Writer Hand"]}'::jsonb where id = $1`, [r.share.id]);
  const old = (await base.query<{ look: FontLook }>('select look from shares where id = $1', [r.share.id])).rows[0].look;
  assert.equal(old.fonts, undefined);
  const css = await fetch(`${server.base}/read/${r.token}/book.css`);
  assert.equal(css.status, 200);
  assert.equal(await css.text(), old.css, 'book.css is the stored stylesheet, as before');
  assert.equal((await fetch(`${server.base}/read/${r.token}/font/${sha}.ttf`)).status, 404);
  assert.equal((await getPage(`/read/${r.token}`)).status, 200);
});

test('a stored font entry that fails the checks is never written into book.css', async () => {
  // the job never stores one; the serve side checks the fields again before it writes a rule
  const r = await readyShare(fontBook());
  const good = (r.look as FontLook).fonts![0];
  const bad: LookFontEntry[] = [
    { ...good, family: 'X";}body{color:red}' },
    { ...good, family: 'url(evil)' },
    { ...good, sha: '../../etc/passwd' },
    { ...good, ext: 'css' },
    { ...good, weight: '400;}body{color:red' },
  ];
  await base.query(`update shares set look = jsonb_set(look, '{fonts}', $2::jsonb) where id = $1`, [r.share.id, JSON.stringify([...bad, good])]);
  const css = await (await fetch(`${server.base}/read/${r.token}/book.css`)).text();
  assert.equal(css, `${faceRule(r.token, good)}\n${r.look.css}`, 'only the good entry is written');
});

test('a family in any script is served under that exact name', async () => {
  for (const family of ['Мой шрифт', 'मेरा फ़ॉन्ट', 'Yazı Tipim']) {
    const d = fontBook();
    (d.fonts as Array<{ family: string }>)[0].family = family;
    (d.theme as { bodyFont: string }).bodyFont = family;
    const { token, look } = await readyShare(d).then((r) => ({ ...r, look: r.look as FontLook }));
    assert.equal(look.fonts?.length, 1, family);
    assert.equal(look.fonts![0].family, family);
    assert.deepEqual(look.fontsLeftOut, [], family);
    const css = await (await fetch(`${server.base}/read/${token}/book.css`)).text();
    assert.ok(css.startsWith(`@font-face{font-family:"${family}";src:url("/read/${token}/font/${look.fonts![0].sha}.ttf") format("truetype");`), `${family}: ${css.slice(0, 160)}`);
    assert.equal((await fetch(`${server.base}/read/${token}/font/${look.fonts![0].sha}.ttf`)).status, 200, family);
  }
});
