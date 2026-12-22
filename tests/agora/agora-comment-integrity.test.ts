/* Agora's comment integrity and the spine's cap (round-5 review C-1, I-1, I-2, I-3).
   C-1: comments go through the server, for every role, and the socket cannot get round it.
   A comment is a "~c:<id>" note on its section's map in the spine (src/book/editor/notes.ts); the comment endpoints
   (src/agora/comments.ts) stamp who wrote it from the session. A co-author's socket can write the spine, so without a
   check its update could add a comment under another member's name, delete someone's comment, or rewrite one.
   What an honest client does to comments over the socket stays allowed: a chapter split or merge re-anchors its
   comments and moves them between sections (studio/src/chapters/chop.ts), deleting a chapter takes its comments, and
   duplicating one copies them under new ids. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import WebSocket from 'ws';
import * as Y from 'yjs';
import { buildApp } from '../../src/app.js';
import { createSession, SESSION_COOKIE } from '../../src/auth.js';
import { hashPassword } from '../../src/password.js';
import { attachAgoraWebSocket, DEFAULT_AGORA_CONFIG, sectionDocName, spineDocName } from '../../src/agora/index.js';
import { createAgoraHub, type AgoraHub } from '../../src/agora/hub.js';
import type { AccountAccess } from '../../src/access.js';
import type { IncomingMessage } from 'node:http';
import { getMetaValue, insertSectionsAt, readNoteField, removeSection, sectionByKey, sectionKeys, setMetaValue, writeNoteField } from '../../src/book/editor/index.js';
import { MAX_AGORA_DOC_STATE_BYTES } from '../../src/agora/storage.js';
import { createAgoraSnapshot, getAgoraSnapshot, restoreAgoraSnapshotInPlace } from '../../src/agora/snapshots.js';
import { replaceBodyFragmentText } from '../../src/agora/threeWay.js';
import { agoraT } from '../../src/agora/strings.js';
import { AGORA_MAX_COMMENTS_PER_SECTION, AGORA_MAX_REPLIES_PER_COMMENT } from '../../src/agora/comments.js';
import { createTestDb, testConfig } from '../helpers.js';
import { fixturePath } from '../book-fixtures.js';

type Rec = Record<string, any>;
const BASE = (JSON.parse(readFileSync(fixturePath('real', 'bookbinders-letter.json'), 'utf8')) as { book: Rec }).book;

function bookDoc(): Rec {
  const book = structuredClone(BASE);
  book.meta = { ...book.meta, bookId: `urn:uuid:${randomUUID()}`, title: 'Integrity', author: 'A', language: 'en' };
  book.images = [];
  book.fonts = [];
  book.sections = [1, 2].map((n) => ({
    id: `ch-${n}`, kind: 'body', type: 'chapter', title: `Chapter ${n}`, subtitle: '', number: String(n),
    content: `Chapter ${n} prose.`, dropCap: false, smallCaps: false, included: true, plateId: null, plateAlt: '',
  }));
  return book;
}

async function env() {
  const db = await createTestDb();
  const config = testConfig({
    appBaseUrl: 'https://beuk.studio',
    billingEnabled: false,
    agora: { ...DEFAULT_AGORA_CONFIG, enabled: true, allowlist: [], appBaseUrl: 'https://beuk.studio', storeDebounceMs: 25 },
  });
  const billing = { configured: false, checkoutUrl: async () => '', portalUrl: async () => '', verifyWebhook: () => { throw new Error('unused'); } };
  const app = buildApp({ db, config, billing } as any);
  const hub = app.locals.agoraHub;
  const server: http.Server = await new Promise((r) => { const s = http.createServer(app).listen(0, '127.0.0.1', () => r(s)); });
  const attached = attachAgoraWebSocket(server, hub);
  const port = (server.address() as { port: number }).port;
  const base = `http://127.0.0.1:${port}`;
  const makeUser = async (email: string) => {
    const id = (await db.query<{ id: string }>(`insert into users (email, password_hash) values ($1, 'x') returning id`, [email])).rows[0]!.id;
    const s = await createSession(db, id, 7, 'Integrity test');
    return { id, email, cookie: `${SESSION_COOKIE}=${s.token}` };
  };
  const api = async (method: string, path: string, cookie: string, body?: unknown, headers: Record<string, string> = {}) => {
    const h: Record<string, string> = { cookie, ...headers };
    if (body !== undefined) h['content-type'] = 'application/json';
    const res = await fetch(base + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, body: (text ? JSON.parse(text) : {}) as Rec };
  };
  const circle = async (owner: { id: string; cookie: string }, members: Array<{ u: { cookie: string; email: string }; role: string }>) => {
    const ms = (await db.query<{ id: string; revision: number }>(`insert into manuscripts (user_id, title, doc) values ($1, 'I', $2) returning id, revision`, [owner.id, JSON.stringify(bookDoc())])).rows[0]!;
    const st = await api('POST', `/api/agora/books/${ms.id}/start`, owner.cookie, undefined, { 'If-Match': `"${ms.revision}"` });
    assert.equal(st.status, 201, JSON.stringify(st.body));
    const bookId = String(st.body.agoraBookId);
    for (const m of members) {
      const inv = await api('POST', `/api/agora/books/${bookId}/invites`, owner.cookie, { email: m.u.email, role: m.role });
      assert.equal(inv.status, 201, JSON.stringify(inv.body));
      assert.equal((await api('POST', `/api/agora/invites/${inv.body.token}/accept`, m.u.cookie)).status, 200);
    }
    return bookId;
  };
  const socket = async (cookie: string) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/agora/ws`, { headers: { origin: 'https://beuk.studio', cookie } });
    const queue: Rec[] = [];
    const waiters: Array<{ p: (m: Rec) => boolean; r: (m: Rec) => void }> = [];
    ws.on('message', (raw: Buffer) => {
      const m = JSON.parse(raw.toString('utf8')) as Rec;
      const i = waiters.findIndex((w) => w.p(m));
      if (i >= 0) waiters.splice(i, 1)[0]!.r(m);
      else queue.push(m);
    });
    await new Promise<void>((r, j) => { ws.once('open', () => r()); ws.once('error', j); });
    const waitFor = (p: (m: Rec) => boolean, label: string): Promise<Rec> => {
      const i = queue.findIndex(p);
      if (i >= 0) return Promise.resolve(queue.splice(i, 1)[0]!);
      return new Promise((r, j) => {
        const t = setTimeout(() => j(new Error('timeout: ' + label)), 5000);
        waiters.push({ p, r: (m) => { clearTimeout(t); r(m); } });
      });
    };
    return { ws, waitFor };
  };
  const close = async () => {
    attached.close();
    await hub.shutdown();
    server.closeAllConnections?.();
    await new Promise<void>((r) => server.close(() => r()));
  };
  return { db, config, hub, api, makeUser, circle, socket, close };
}

const b64 = (u8: Uint8Array) => Buffer.from(u8).toString('base64');

/** An update made on a copy of the server's spine, as a client holding the spine would make it. */
function spineUpdate(serverSpine: Y.Doc, change: (copy: Y.Doc) => void): Uint8Array {
  const copy = new Y.Doc();
  Y.applyUpdate(copy, Y.encodeStateAsUpdate(serverSpine));
  const sv = Y.encodeStateVector(copy);
  change(copy);
  const up = Y.encodeStateAsUpdate(copy, sv);
  copy.destroy();
  return up;
}
const notesOf = (doc: Y.Doc, key: string): Rec[] => {
  const v = readNoteField(sectionByKey(doc, key) as Y.Map<unknown>, 'comments');
  return Array.isArray(v) ? structuredClone(v) : [];
};
const setNotes = (doc: Y.Doc, key: string, list: Rec[]) => {
  const sec = sectionByKey(doc, key) as Y.Map<unknown>;
  writeNoteField(doc, sec, 'comments', readNoteField(sec, 'comments'), list);
};

/** One circle: owner, co-author, reviewer; the reviewer's comment on chapter 1 through the endpoint; the co-author's
 *  socket on the spine. `send` returns the server's answer to one spine update. */
async function scene() {
  const e = await env();
  const owner = await e.makeUser('int-owner@example.com');
  const co = await e.makeUser('int-co@example.com');
  const rev = await e.makeUser('int-rev@example.com');
  const bookId = await e.circle(owner, [{ u: co, role: 'co_author' }, { u: rev, role: 'reviewer' }]);
  const spine: Y.Doc = await e.hub.loadDocument(spineDocName(bookId));
  const [k1, k2] = sectionKeys(spine) as [string, string];
  const posted = await e.api('POST', `/api/agora/books/${bookId}/comments`, rev.cookie, { sectionKey: k1, body: 'REVIEWER_NOTE', anchor: { quote: 'Chapter' } });
  assert.equal(posted.status, 201, JSON.stringify(posted.body));
  const revComment = posted.body.comment as Rec;
  const s = await e.socket(co.cookie);
  s.ws.send(JSON.stringify({ type: 'sync_step_1', documentName: spineDocName(bookId), payload: b64(Y.encodeStateVector(new Y.Doc())) }));
  const st = await s.waitFor((m) => m.type === 'status' && m.documentName === spineDocName(bookId), 'spine status');
  assert.equal(st.readOnly, false, 'a co-author writes the spine');
  let seq = 0;
  const send = async (update: Uint8Array): Promise<Rec> => {
    const n = ++seq;
    s.ws.send(JSON.stringify({ type: 'update', documentName: spineDocName(bookId), payload: b64(update), seq: n }));
    return s.waitFor((m) => (m.type === 'stored' || m.type === 'error') && m.seq === n, `answer ${n}`);
  };
  const listed = async () => ((await e.api('GET', `/api/agora/books/${bookId}/comments`, owner.cookie)).body.comments as Rec[]) ?? [];
  const done = async () => { s.ws.close(); await e.close(); };
  return { e, owner, co, rev, bookId, spine, k1, k2, revComment, send, listed, done, s };
}

test('C-1: a co-author cannot add a comment over the socket (here one stamped with the owner\'s name)', async () => {
  const c = await scene();
  try {
    const forgedId = randomUUID();
    const now = new Date().toISOString();
    const r = await c.send(spineUpdate(c.spine, (d) => setNotes(d, c.k1, [...notesOf(d, c.k1), {
      id: forgedId, category: 'general', anchor: { quote: 'Chapter', before: '', after: '', offset: 0 }, body: 'FORGED_AS_OWNER',
      replies: [], resolved: false, createdAt: now, updatedAt: now, authorId: c.owner.id, authorName: 'Int Owner',
    }])));
    assert.equal(r.type, 'error', 'the forged comment is refused');
    assert.equal(r.code, 'write_refused');
    assert.ok(!(await c.listed()).some((x) => x.id === forgedId), 'and is not in the book');
    assert.ok(!notesOf(c.spine, c.k1).some((x) => x.id === forgedId), 'nor in the live spine');
  } finally {
    await c.done();
  }
});

test('C-1: a co-author cannot delete another member\'s comment over the socket', async () => {
  const c = await scene();
  try {
    const r = await c.send(spineUpdate(c.spine, (d) => setNotes(d, c.k1, notesOf(d, c.k1).filter((x) => x.id !== c.revComment.id))));
    assert.equal(r.type, 'error');
    assert.equal(r.code, 'write_refused');
    assert.ok((await c.listed()).some((x) => x.id === c.revComment.id), "the reviewer's comment is still there");
  } finally {
    await c.done();
  }
});

test('C-1: a co-author cannot rewrite, resolve or re-attribute a comment over the socket', async () => {
  const c = await scene();
  try {
    for (const change of [{ body: 'REWRITTEN' }, { resolved: true }, { authorName: 'Someone Else' }, { replies: [{ id: 'r1', body: 'x', createdAt: '2026-12-14T00:00:00.000Z' }] }]) {
      const r = await c.send(spineUpdate(c.spine, (d) => setNotes(d, c.k1, notesOf(d, c.k1).map((x) => (x.id === c.revComment.id ? { ...x, ...change } : x)))));
      assert.equal(r.type, 'error', 'refused: ' + JSON.stringify(change));
      assert.equal(r.code, 'write_refused');
    }
    const now = (await c.listed()).find((x) => x.id === c.revComment.id)!;
    assert.equal(now.body, 'REVIEWER_NOTE');
    assert.equal(now.resolved, false);
  } finally {
    await c.done();
  }
});

test('C-1: what an honest client does to comments over the socket is still stored', async () => {
  const c = await scene();
  try {
    // an ordinary spine change, no comment touched
    assert.equal((await c.send(spineUpdate(c.spine, (d) => setMetaValue(d, 'title', 'Integrity, revised')))).type, 'stored', 'a title change');
    // a split re-anchors: only the anchor changes
    const reanchored = await c.send(spineUpdate(c.spine, (d) => setNotes(d, c.k1, notesOf(d, c.k1).map((x) => (x.id === c.revComment.id ? { ...x, anchor: { quote: 'prose', before: '', after: '', offset: 10 } } : x)))));
    assert.equal(reanchored.type, 'stored', 'a re-anchored comment');
    // a duplicate is a new chapter whose comments are copies with ids of their own (chop.ts, freshNoteIds)
    const copied = await c.send(spineUpdate(c.spine, (d) => {
      insertSectionsAt(d, 2, [{
        id: 'ch-copy', kind: 'body', type: 'chapter', title: 'Chapter 1 (copy)', subtitle: '', number: '3', dropCap: false, smallCaps: false,
        included: true, plateId: null, plateAlt: '', comments: notesOf(d, c.k1).map((x) => ({ ...x, id: 'cmt-' + randomUUID() })),
      }]);
    }));
    assert.equal(copied.type, 'stored', "a duplicated chapter's copied comments");
    // a merge moves a comment to the other chapter, unchanged (its anchor re-pointed)
    const moved = await c.send(spineUpdate(c.spine, (d) => {
      const it = notesOf(d, c.k1).find((x) => x.id === c.revComment.id)!;
      setNotes(d, c.k1, notesOf(d, c.k1).filter((x) => x.id !== c.revComment.id));
      setNotes(d, c.k2, [...notesOf(d, c.k2), { ...it, anchor: { quote: 'Chapter', before: '', after: '', offset: 0 } }]);
    }));
    assert.equal(moved.type, 'stored', 'a comment moved between chapters');
    assert.ok(notesOf(c.spine, c.k2).some((x) => x.id === c.revComment.id), 'it is in chapter 2 now');
    // deleting a chapter takes its comments with it
    const gone = await c.send(spineUpdate(c.spine, (d) => removeSection(d, c.k2)));
    assert.equal(gone.type, 'stored', 'a chapter deleted with its comments');
  } finally {
    await c.done();
  }
});

test('I-2: only the author rewrites a comment; the owner may resolve another member\'s comment but not change its words', async () => {
  const c = await scene();
  try {
    const path = `/api/agora/books/${c.bookId}/comments/${c.revComment.id}`;
    const edit = await c.e.api('PATCH', path, c.owner.cookie, { body: 'This chapter is terrible.' });
    assert.equal(edit.status, 403, 'the owner editing a reviewer\'s words is refused: ' + JSON.stringify(edit.body));
    const resolve = await c.e.api('PATCH', path, c.owner.cookie, { resolved: true });
    assert.equal(resolve.status, 200, 'the owner may resolve it: ' + JSON.stringify(resolve.body));
    const own = await c.e.api('PATCH', path, c.rev.cookie, { body: 'REVIEWER_NOTE, revised' });
    assert.equal(own.status, 200, 'the author edits their own: ' + JSON.stringify(own.body));
    const now = (await c.listed()).find((x) => x.id === c.revComment.id)!;
    assert.equal(now.body, 'REVIEWER_NOTE, revised');
    assert.equal(now.resolved, true);
  } finally {
    await c.done();
  }
});

test('C-1: a second copy of a comment under its own id is refused, wherever it sits (the check reads every copy)', async () => {
  const c = await scene();
  try {
    // the reviewer's comment moves to chapter 2, unchanged: allowed
    const moved = await c.send(spineUpdate(c.spine, (d) => {
      const it = notesOf(d, c.k1).find((x) => x.id === c.revComment.id)!;
      setNotes(d, c.k1, notesOf(d, c.k1).filter((x) => x.id !== c.revComment.id));
      setNotes(d, c.k2, [...notesOf(d, c.k2), it]);
    }));
    assert.equal(moved.type, 'stored');
    // a rewritten copy under the same id in chapter 1, which is read first: refused
    const r = await c.send(spineUpdate(c.spine, (d) => {
      const it = notesOf(d, c.k2).find((x) => x.id === c.revComment.id)!;
      setNotes(d, c.k1, [...notesOf(d, c.k1), { ...it, body: 'FORGED_IN_THEIR_NAME' }]);
    }));
    assert.equal(r.type, 'error', 'the shadow copy is refused');
    assert.equal(r.code, 'write_refused');
    assert.ok(!(await c.listed()).some((x) => x.body === 'FORGED_IN_THEIR_NAME'));
  } finally {
    await c.done();
  }
});

test('C-1: a copy of a comment under a new id is allowed only into a new chapter (a duplicate), not into one already there', async () => {
  const c = await scene();
  try {
    const r = await c.send(spineUpdate(c.spine, (d) => {
      const it = notesOf(d, c.k1).find((x) => x.id === c.revComment.id)!;
      setNotes(d, c.k2, [...notesOf(d, c.k2), { ...it, id: 'cmt-' + randomUUID() }]);
    }));
    assert.equal(r.type, 'error', 'a copy into an existing chapter is refused');
    assert.equal(r.code, 'write_refused');
  } finally {
    await c.done();
  }
});

/* I-1 (round-5 review): a comment write checks the room left in the spine before it writes, and the comments of a
   chapter and the replies of a comment are bounded. Before this a reviewer's comment past the cap was live but never
   stored (500), and then every spine write was refused. */
test('I-1: a comment that would take the spine past its cap is refused with 413; the live spine is unchanged; the owner still renames a chapter', async () => {
  const c = await scene();
  try {
    // setup, server-side: fill the spine to about 20 KB under the cap
    const room = MAX_AGORA_DOC_STATE_BYTES - Y.encodeStateAsUpdate(c.spine).byteLength - 20_000;
    const conn = await c.e.hub.openDirectConnection(spineDocName(c.bookId), { source: 'test:fill', actorUserId: c.owner.id });
    await conn.transact((d: Y.Doc) => setMetaValue(d, 'testFiller', 'x'.repeat(room)));
    await conn.disconnect();
    const sizeBefore = Y.encodeStateAsUpdate(c.spine).byteLength;

    const r = await c.e.api('POST', `/api/agora/books/${c.bookId}/comments`, c.rev.cookie, { sectionKey: c.k1, body: 'y'.repeat(4000), anchor: { quote: 'Chapter' } });
    assert.equal(r.status, 413, JSON.stringify(r.body).slice(0, 300));
    assert.equal(r.body.code, 'doc_too_large');
    assert.equal(Y.encodeStateAsUpdate(c.spine).byteLength, sizeBefore, 'the live spine is unchanged');
    assert.equal(notesOf(c.spine, c.k1).length, 1, "only the reviewer's first comment");

    const rename = await c.send(spineUpdate(c.spine, (d) => (sectionByKey(d, c.k2) as Y.Map<unknown>).set('title', 'Chapter Two')));
    assert.equal(rename.type, 'stored', 'the owner side of the book still writes: ' + JSON.stringify(rename));
  } finally {
    await c.done();
  }
});

test('I-1: a chapter holds at most AGORA_MAX_COMMENTS_PER_SECTION comments and a comment at most AGORA_MAX_REPLIES_PER_COMMENT replies', async () => {
  const c = await scene();
  try {
    // setup, server-side: fill chapter 1 to the cap with copies of the reviewer's comment, and give it the reply cap
    const first = notesOf(c.spine, c.k1)[0]!;
    const conn = await c.e.hub.openDirectConnection(spineDocName(c.bookId), { source: 'test:fill', actorUserId: c.owner.id });
    await conn.transact((d: Y.Doc) => {
      const replies = Array.from({ length: AGORA_MAX_REPLIES_PER_COMMENT }, (_, i) => ({ id: `r${i}`, body: 'ok', authorId: c.rev.id, authorName: 'Rev', createdAt: first.createdAt }));
      const list = [{ ...first, replies }, ...Array.from({ length: AGORA_MAX_COMMENTS_PER_SECTION - 1 }, (_, i) => ({ ...first, id: `fill-${i}` }))];
      setNotes(d, c.k1, list);
    });
    await conn.disconnect();

    const more = await c.e.api('POST', `/api/agora/books/${c.bookId}/comments`, c.rev.cookie, { sectionKey: c.k1, body: 'one more', anchor: { quote: 'Chapter' } });
    assert.equal(more.status, 413, JSON.stringify(more.body));
    assert.equal(more.body.code, 'too_many_comments');
    const reply = await c.e.api('POST', `/api/agora/books/${c.bookId}/comments/${first.id}/replies`, c.rev.cookie, { body: 'one more reply' });
    assert.equal(reply.status, 413, JSON.stringify(reply.body));
    assert.equal(reply.body.code, 'too_many_replies');
    const other = await c.e.api('POST', `/api/agora/books/${c.bookId}/comments`, c.rev.cookie, { sectionKey: c.k2, body: 'chapter two is open', anchor: { quote: 'Chapter' } });
    assert.equal(other.status, 201, 'another chapter takes comments: ' + JSON.stringify(other.body));
  } finally {
    await c.done();
  }
});

/* I-3 (round-5 review): a socket update over the spine's cap was refused but kept in the live doc when the hub's size
   record was stale, as it is between a server-side write and that write's disconnect (a snapshot restore awaits its
   chapter writes in between). The hub now records the size at every write and probes on a copy before applying. */
test('I-3: an update over the cap is refused AND left out of the live doc, even while a server-side write is still open', async () => {
  const c = await scene();
  try {
    const conn = await c.e.hub.openDirectConnection(spineDocName(c.bookId), { source: 'test:fill', actorUserId: c.owner.id });
    const room = MAX_AGORA_DOC_STATE_BYTES - Y.encodeStateAsUpdate(c.spine).byteLength - 30_000;
    await conn.transact((d: Y.Doc) => setMetaValue(d, 'testFiller', 'x'.repeat(room)));
    // the server-side write is still open (not disconnected) when the co-author's update arrives
    const r = await c.send(spineUpdate(c.spine, (d) => setMetaValue(d, 'testBig', 'z'.repeat(60_000))));
    assert.equal(r.type, 'error', 'refused');
    assert.equal(r.code, 'doc_too_large');
    assert.equal(getMetaValue(c.spine, 'testBig'), undefined, 'and not kept in the live spine');
    assert.ok(Y.encodeStateAsUpdate(c.spine).byteLength <= MAX_AGORA_DOC_STATE_BYTES, 'the live spine is within its cap');
    await conn.disconnect();
  } finally {
    await c.done();
  }
});

/* I-5 (round-5 review): a socket's book auth is cached (one check per book per socket); it must not outlive the
   session it was made from. */
test('I-5: after the session expires, the old socket cannot open another chapter', async () => {
  const c = await scene();
  try {
    const short = await createSession(c.e.db, c.co.id, 3 / 86_400, 'Short-lived'); // expires in 3 seconds
    const s = await c.e.socket(`${SESSION_COOKIE}=${short.token}`);
    // listened for from the start: since the other half of I-5 the socket closes AT expiry, before the chapter is asked
    const closedAt = new Promise<Rec>((r) => s.ws.once('close', (code: number) => r({ type: 'closed', code })));
    s.ws.send(JSON.stringify({ type: 'sync_step_1', documentName: spineDocName(c.bookId), payload: b64(Y.encodeStateVector(new Y.Doc())) }));
    const st = await s.waitFor((m) => m.type === 'status' && m.documentName === spineDocName(c.bookId), 'spine status');
    assert.equal(st.readOnly, false, 'the live session opens the spine');
    await new Promise((r) => setTimeout(r, Math.max(0, short.expiresAt.getTime() - Date.now()) + 300));
    const chapter = sectionDocName(c.bookId, c.k2);
    if (s.ws.readyState === WebSocket.OPEN) s.ws.send(JSON.stringify({ type: 'sync_step_1', documentName: chapter, payload: b64(Y.encodeStateVector(new Y.Doc())) }));
    const answer = await Promise.race([
      s.waitFor((m) => m.documentName === chapter && (m.type === 'sync_step_2' || m.type === 'error' || m.type === 'status'), 'chapter answer'),
      closedAt,
    ]);
    assert.notEqual(answer.type, 'sync_step_2', 'the chapter is not served: ' + JSON.stringify(answer).slice(0, 200));
    assert.ok(answer.type === 'error' || answer.type === 'closed', JSON.stringify(answer).slice(0, 200));
    s.ws.close();
  } finally {
    await c.done();
  }
});

/* I-5, the other half (found by Gemini's round 6, confirmed on main 2026-12-14): a chapter opened BEFORE the session
   expired kept taking edits after it, for as long as the socket lived. Sessions do not slide (only last_seen_at moves),
   so the socket's cached expiry is exact: at it, the socket closes as signed out, and an edit that arrives is refused. */
test('I-5: after the session expires, an edit to a chapter opened before it is not stored, and the socket closes 4401', async () => {
  const c = await scene();
  try {
    const short = await createSession(c.e.db, c.co.id, 4 / 86_400, 'Short-lived'); // expires in 4 seconds
    const s = await c.e.socket(`${SESSION_COOKIE}=${short.token}`);
    const closed = new Promise<number>((r) => s.ws.once('close', (code: number) => r(code)));
    s.ws.send(JSON.stringify({ type: 'sync_step_1', documentName: spineDocName(c.bookId), payload: b64(Y.encodeStateVector(new Y.Doc())) }));
    await s.waitFor((m) => m.type === 'status' && m.documentName === spineDocName(c.bookId), 'spine status');
    const chapter = sectionDocName(c.bookId, c.k2);
    const local = new Y.Doc();
    s.ws.send(JSON.stringify({ type: 'sync_step_1', documentName: chapter, payload: b64(Y.encodeStateVector(local)) }));
    const step2 = await s.waitFor((m) => m.type === 'sync_step_2' && m.documentName === chapter, 'chapter served while the session lives');
    Y.applyUpdate(local, Buffer.from(String(step2.payload), 'base64'));
    await new Promise((r) => setTimeout(r, Math.max(0, short.expiresAt.getTime() - Date.now()) + 300));
    let upd = new Uint8Array();
    local.once('update', (u: Uint8Array) => { upd = u; });
    local.transact(() => { local.getText('probe').insert(0, 'WRITTEN_AFTER_EXPIRY'); });
    if (s.ws.readyState === WebSocket.OPEN) s.ws.send(JSON.stringify({ type: 'update', documentName: chapter, seq: 9, payload: b64(upd) }));
    const answer = await Promise.race([
      s.waitFor((m) => m.documentName === chapter && m.type === 'stored', 'stored').then(() => 'stored' as const),
      closed.then((code) => code),
      new Promise<'timeout'>((r) => setTimeout(() => r('timeout'), 4000)),
    ]);
    assert.equal(answer, 4401, 'the socket closes as signed out; the edit is not stored (got ' + String(answer) + ')');
    const live = await c.e.hub.loadDocument(chapter);
    assert.equal(live.getText('probe').toString(), '', 'the edit is not in the live chapter');
  } finally {
    await c.done();
  }
});

/* M-7 (V's ruling, 2026-12-14): when a member deletes their Beuk account, their comments stay in the book under their
   name, shown with "deactivated". The server says which authors no longer have an account; the stored names stay. A
   member removed from the circle still has an account and is not deactivated. */
test('M-7: the comments list names the authors whose account is gone; a removed member is not one of them', async () => {
  const c = await scene();
  try {
    const listing = async () => (await c.e.api('GET', `/api/agora/books/${c.bookId}/comments`, c.owner.cookie)).body;
    // the co-author replies to the reviewer's comment, then the reviewer's account is deleted
    const rep = await c.e.api('POST', `/api/agora/books/${c.bookId}/comments/${c.revComment.id}/replies`, c.co.cookie, { body: 'Agreed.' });
    assert.equal(rep.status, 201, JSON.stringify(rep.body));
    assert.deepEqual((await listing()).deactivatedAuthorIds, [], 'nobody is deactivated yet');

    await c.e.db.query('delete from users where id = $1', [c.rev.id]);
    const after = await listing();
    assert.deepEqual(after.deactivatedAuthorIds, [c.rev.id]);
    const kept = (after.comments as Rec[]).find((x) => x.id === c.revComment.id)!;
    assert.equal(kept.body, 'REVIEWER_NOTE', 'the comment stays');
    assert.equal(kept.authorId, c.rev.id, 'its stored author stays');
    assert.equal(typeof kept.authorName, 'string');

    // the owner removes the co-author from the circle: their account is still there, so they are not deactivated
    const members = (await c.e.api('GET', `/api/agora/books/${c.bookId}/members`, c.owner.cookie)).body;
    assert.ok(members, 'members listed');
    const rm = await c.e.api('DELETE', `/api/agora/books/${c.bookId}/members/${c.co.id}`, c.owner.cookie);
    assert.ok(rm.status === 200 || rm.status === 204, JSON.stringify(rm.body));
    assert.deepEqual((await listing()).deactivatedAuthorIds, [c.rev.id], 'the removed co-author is not deactivated');
  } finally {
    await c.done();
  }
});

/* M-3 (round-5 review): when a member's book membership changed during each of the hub's three auth attempts, the hub
   threw not_member, which the socket server turns into a "removed" frame and a 4403 close: the studio's terminal
   removal, for a member who was never removed. It now asks for a retry. */
test('M-3: a membership that keeps changing during the auth is a retry, never a removal', async () => {
  const c = await scene();
  try {
    let churn: AgoraHub | null = null;
    churn = createAgoraHub({
      db: c.e.db,
      config: c.e.config.agora,
      resolveSession: async () => ({ id: c.co.id, email: c.co.email }),
      // every membership check sees the book's membership change under it (a role change, an invite accepted...)
      resolveAccess: async () => {
        churn!.invalidateMemberAuth(c.bookId);
        return { billingOn: false, state: 'open' } as unknown as AccountAccess;
      },
    });
    const req = { headers: { origin: 'https://beuk.studio' } } as unknown as IncomingMessage;
    await assert.rejects(churn.authenticateDocument(req, sectionDocName(c.bookId, c.k1)), (e: Rec) => {
      assert.equal(e.code, 'auth_retry', `a retry, not ${e.code}`);
      return true;
    });
    await churn.shutdown();
  } finally {
    await c.done();
  }
});

/* M-2 (round-5 review): the session hooks that close a user's Agora sockets ran unwrapped after the password change,
   revoke-all and one-device revoke had already committed, so a hook that throws would answer 500 for a change that was
   made. Logout already wrapped its hook. */
test('M-2: a session hook that throws never turns a committed password change or revoke into a 500', async () => {
  const c = await scene();
  try {
    (c.e.hub as unknown as Rec).closeEndedSessions = () => {
      throw new Error('hook blew up');
    };
    const pw = 'correct horse battery staple 1';
    await c.e.db.query('update users set password_hash = $1 where id = $2', [await hashPassword(pw), c.co.id]);
    await createSession(c.e.db, c.co.id, 7, 'Other device');
    const list = await c.e.api('GET', '/api/account/sessions', c.co.cookie);
    const otherId = (list.body.sessions as Rec[]).find((s) => s.label === 'Other device')!.id;
    const r1 = await c.e.api('POST', `/api/account/sessions/${otherId}/revoke`, c.co.cookie);
    assert.equal(r1.status, 204, 'one-device revoke: ' + JSON.stringify(r1.body));
    await createSession(c.e.db, c.co.id, 7, 'Third device');
    const change = await c.e.api('POST', '/api/auth/password', c.co.cookie, { currentPassword: pw, newPassword: 'another long passphrase 2' });
    assert.equal(change.status, 200, 'password change: ' + JSON.stringify(change.body));
    const all = await c.e.api('POST', '/api/auth/sessions/revoke-all', c.co.cookie);
    assert.equal(all.status, 200, 'revoke-all: ' + JSON.stringify(all.body));
  } finally {
    await c.done();
  }
});

/* M-6 (round-5 review): a restore took its pre_restore checkpoint, then awaited (the book assembled again, each chapter's
   connection opened) before overwriting; a co-author's edit landing there was in neither the checkpoint nor the
   result. Here the edit lands while the restore opens its connections. */
test('M-6: an edit that lands while a restore opens its connections is kept in the pre_restore checkpoint', async () => {
  const c = await scene();
  try {
    const hub = c.e.hub as AgoraHub;
    const target = await createAgoraSnapshot(c.e.db, c.bookId, c.owner.id, 'manual', 'target', hub.getLiveDocsForBook(c.bookId));
    let injected = false;
    const openWithEditInWindow: typeof hub.openDirectConnection = async (docName, ctx) => {
      if (!injected) {
        injected = true;
        const co = await hub.openDirectConnection(sectionDocName(c.bookId, c.k1), { source: 'test:co-author' });
        await co.transact((d) => replaceBodyFragmentText(d, 'WRITTEN_IN_THE_WINDOW'));
        await co.disconnect();
      }
      return hub.openDirectConnection(docName, ctx);
    };
    const result = await restoreAgoraSnapshotInPlace(c.e.db, c.bookId, target.id, c.owner.id, openWithEditInWindow, hub.getLiveDocsForBook);
    assert.ok(injected, 'the edit was made during the restore');
    const pre = await getAgoraSnapshot(c.e.db, c.bookId, result.preRestoreSnapshot.id);
    assert.ok(JSON.stringify(pre!.doc).includes('WRITTEN_IN_THE_WINDOW'), 'the co-author\'s words are in the pre_restore checkpoint');
  } finally {
    await c.done();
  }
});

/* M-5 (round-5 review): the comment routes' errors were English literals, unlike the rest of src/agora after round 4.
   They are strings in agora.json now, answered in the writer's language. */
test('M-5: comment errors answer in the writer\'s language', async () => {
  const c = await scene();
  try {
    const fr = { 'accept-language': 'fr' };
    const empty = await c.e.api('POST', `/api/agora/books/${c.bookId}/comments`, c.co.cookie, { sectionKey: c.k1, body: '   ' }, fr);
    assert.equal(empty.status, 400);
    assert.equal(empty.body.code, 'empty_body');
    assert.equal(empty.body.error, agoraT('agora.error.commentBodyEmpty', undefined, 'fr'));
    assert.notEqual(empty.body.error, agoraT('agora.error.commentBodyEmpty', undefined, 'en'), 'a French text, not the English one');
    const edit = await c.e.api('PATCH', `/api/agora/books/${c.bookId}/comments/${String(c.revComment.id)}`, c.co.cookie, { body: 'NOT_MINE' }, fr);
    assert.equal(edit.status, 403);
    assert.equal(edit.body.error, agoraT('agora.error.commentEditAuthorOnly', undefined, 'fr'));
    const gone = await c.e.api('DELETE', `/api/agora/books/${c.bookId}/comments/${randomUUID()}`, c.owner.cookie, undefined, fr);
    assert.equal(gone.status, 404);
    assert.equal(gone.body.error, agoraT('agora.error.commentNotFound', undefined, 'fr'));
  } finally {
    await c.done();
  }
});

/* M-1 (round-5 review): every session hook closed the user's sockets on every device, including those whose session was
   still valid (signing out on one device, revoking one device, changing the password from this one). Probe D: logout on
   device 1 closed device 2's socket 4401 while device 2's session still answered. Only the sockets of ended sessions
   close now. */
test('M-1: signing out on one device closes that device\'s socket only', async () => {
  const c = await scene();
  try {
    const second = await createSession(c.e.db, c.co.id, 7, 'Second device');
    const cookie2 = `${SESSION_COOKIE}=${second.token}`;
    const d2 = await c.e.socket(cookie2);
    const closes: Array<{ who: string; code: number }> = [];
    const d1Closed = new Promise<void>((r) => c.s.ws.once('close', (code: number) => { closes.push({ who: 'device 1', code }); r(); }));
    d2.ws.once('close', (code: number) => closes.push({ who: 'device 2', code }));

    const out = await c.e.api('POST', '/api/auth/logout', c.co.cookie);
    assert.equal(out.status, 204);
    await d1Closed;
    await new Promise((r) => setTimeout(r, 400));
    assert.deepEqual(closes, [{ who: 'device 1', code: 4401 }], 'only the signed-out device\'s socket closed');
    assert.equal(d2.ws.readyState, WebSocket.OPEN, 'device 2 is still in the circle');
    d2.ws.close();
  } finally {
    await c.done();
  }
});

/* M-4 (round-5 review, server half): a membership change drops the book's pending auth A; a message then starts auth B
   and more messages queue behind B. When A settled, its finally deleted the book's whole queue count, B's messages
   included, so the flood bound under-counted while B was pending. */
test('M-4: an auth dropped by a membership change does not clear the queue count of the auth after it', async () => {
  const c = await scene();
  try {
    const gates: Array<() => void> = [];
    let gated = 0;
    const hub = createAgoraHub({
      db: c.e.db,
      config: c.e.config.agora,
      resolveSession: async () => ({ id: c.co.id, email: c.co.email }),
      resolveAccess: async () => {
        if (gated > 0) {
          gated--;
          await new Promise<void>((r) => gates.push(r));
        }
        return { billingOn: false, state: 'open' } as unknown as AccountAccess;
      },
    });
    const conn = hub.registerConnection({ id: c.co.id, email: c.co.email }, { close: () => {} });
    const req = { headers: { origin: 'https://beuk.studio' } } as unknown as IncomingMessage;
    const doc = sectionDocName(c.bookId, c.k1);
    const until = async (p: () => boolean) => { for (let i = 0; i < 200 && !p(); i++) await new Promise((r) => setTimeout(r, 10)); assert.ok(p()); };

    gated = 2;
    hub.recordUnauthMessage(conn, c.bookId);
    const a = hub.authenticateDocument(req, doc, conn).catch(() => null); // auth A, held at its access check
    await until(() => gates.length === 1);
    hub.invalidateMemberAuth(c.bookId); // a membership change drops A
    hub.recordUnauthMessage(conn, c.bookId);
    const b = hub.authenticateDocument(req, doc, conn).catch(() => null); // auth B, held too
    await until(() => gates.length === 2);
    hub.recordUnauthMessage(conn, c.bookId);
    hub.recordUnauthMessage(conn, c.bookId);
    assert.equal(conn.pendingBookQueues.get(c.bookId), 4);

    gates[0]!(); // A settles while B is still pending
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(conn.pendingBookQueues.get(c.bookId), 4, 'B\'s queued messages are still counted');
    assert.equal(conn.unauthQueued, 4);

    gates[1]!(); // B settles: the count is cleared
    await Promise.all([a, b]);
    assert.equal(conn.pendingBookQueues.get(c.bookId), undefined);
    assert.equal(conn.unauthQueued, 0);
    hub.unregisterConnection(conn.id);
    await hub.shutdown();
  } finally {
    await c.done();
  }
});

/* M-9 (round-5 review): each comment write mirrored the owner's manuscript twice, once in the direct connection's
   disconnect (whenever the write changed the spine) and once more after it; each mirror bumps the revision. */
test('M-9: one comment write mirrors the manuscript once', async () => {
  const c = await scene();
  try {
    const rev = async () => (await c.e.db.query<{ revision: number }>(
      'select m.revision from manuscripts m join agora_books b on b.manuscript_id = m.id where b.id = $1', [c.bookId])).rows[0]!.revision;
    const r0 = await rev();
    const posted = await c.e.api('POST', `/api/agora/books/${c.bookId}/comments`, c.co.cookie, { sectionKey: c.k1, body: 'ONE_MIRROR', anchor: { quote: 'Chapter' } });
    assert.equal(posted.status, 201);
    assert.equal(await rev(), r0 + 1, 'a create mirrors once');
    const id = String((posted.body.comment as Rec).id);
    const r1 = await rev();
    assert.equal((await c.e.api('POST', `/api/agora/books/${c.bookId}/comments/${id}/replies`, c.rev.cookie, { body: 'A_REPLY' })).status, 201);
    assert.equal(await rev(), r1 + 1, 'a reply mirrors once');
    const r2 = await rev();
    assert.equal((await c.e.api('PATCH', `/api/agora/books/${c.bookId}/comments/${id}`, c.co.cookie, { body: 'EDITED' })).status, 200);
    assert.equal(await rev(), r2 + 1, 'an edit mirrors once');
    const r3 = await rev();
    assert.equal((await c.e.api('DELETE', `/api/agora/books/${c.bookId}/comments/${id}`, c.co.cookie)).status, 200);
    assert.equal(await rev(), r3 + 1, 'a delete mirrors once');
  } finally {
    await c.done();
  }
});
