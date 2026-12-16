/* Agora Part 3 (Conversations): a comment assigned to one circle member, the email that tells them, and the
   assignment cleared when they can no longer act on it. Design approved by V 2026-12-16
   (beuk-final/agora-research/2026-12-16-agora-part-3-conversations-design.md):
   - owner and co-authors assign any comment; an editor or reviewer only a comment they wrote;
   - assignable: a current member who can comment (never a viewer, never someone who has left);
   - the email quotes the comment's own words, never the book's text, at most once per comment and person in 10 min;
   - leaving, being removed, or becoming a viewer clears that member's assignments. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import * as Y from 'yjs';
import { buildApp } from '../../src/app.js';
import { createSession, SESSION_COOKIE } from '../../src/auth.js';
import { cleanupMemberOnAccountDeletion, DEFAULT_AGORA_CONFIG, spineDocName } from '../../src/agora/index.js';
import { readNoteField, sectionByKey, sectionKeys } from '../../src/book/editor/index.js';
import type { MailMessage } from '../../src/mailer.js';
import { createTestDb, testConfig } from '../helpers.js';
import { fixturePath } from '../book-fixtures.js';

type Rec = Record<string, any>;
const BASE = (JSON.parse(readFileSync(fixturePath('real', 'bookbinders-letter.json'), 'utf8')) as { book: Rec }).book;
/* a passage of the book that must never reach an email (the anti-goal: mail never carries the writer's text) */
const BOOK_WORDS = 'QUILLMARK-PASSAGE-7731';

function bookDoc(firstTitle = 'Chapter 1'): Rec {
  const book = structuredClone(BASE);
  book.meta = { ...book.meta, bookId: `urn:uuid:${randomUUID()}`, title: 'The Glass Harbor', author: 'A', language: 'en' };
  book.images = [];
  book.fonts = [];
  book.sections = [1, 2].map((n) => ({
    id: `ch-${n}`, kind: 'body', type: 'chapter', title: n === 1 ? firstTitle : `Chapter ${n}`, subtitle: '', number: String(n),
    content: `Chapter ${n} opens. ${BOOK_WORDS} sits in the prose.`, dropCap: false, smallCaps: false, included: true, plateId: null, plateAlt: '',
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
  const sent: MailMessage[] = [];
  const mailer = {
    status: () => ({ configured: true }),
    verify: async () => ({ ok: true, detail: '' }),
    send: async (m: MailMessage) => { sent.push(m); return { delivered: true as const, messageId: String(sent.length) }; },
  };
  const clock = { t: Date.parse('2026-12-16T10:00:00Z') };
  const app = buildApp({ db, config, billing, mailer, now: () => new Date(clock.t) } as any);
  const hub = app.locals.agoraHub;
  const server: http.Server = await new Promise((r) => { const s = http.createServer(app).listen(0, '127.0.0.1', () => r(s)); });
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const makeUser = async (email: string) => {
    const id = (await db.query<{ id: string }>(`insert into users (email, password_hash) values ($1, 'x') returning id`, [email])).rows[0]!.id;
    const s = await createSession(db, id, 7, 'Assign test');
    return { id, email, cookie: `${SESSION_COOKIE}=${s.token}` };
  };
  const api = async (method: string, path: string, cookie: string, body?: unknown, headers: Record<string, string> = {}) => {
    const h: Record<string, string> = { cookie, ...headers };
    if (body !== undefined) h['content-type'] = 'application/json';
    const res = await fetch(base + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, body: (text ? JSON.parse(text) : {}) as Rec };
  };
  const close = async () => {
    await hub.shutdown();
    server.closeAllConnections?.();
    await new Promise<void>((r) => server.close(() => r()));
  };
  return { db, hub, api, makeUser, sent, clock, close };
}

/** Owner, co-author, reviewer, viewer; one comment by the owner and one by the reviewer on chapter 1. */
async function scene(firstTitle?: string) {
  const e = await env();
  const owner = await e.makeUser('ada.quill@example.com');
  const co = await e.makeUser('co.writer@example.com');
  const rev = await e.makeUser('rev.reader@example.com');
  const viewer = await e.makeUser('view.only@example.com');
  const ms = (await e.db.query<{ id: string; revision: number }>(`insert into manuscripts (user_id, title, doc) values ($1, 'The Glass Harbor', $2) returning id, revision`, [owner.id, JSON.stringify(bookDoc(firstTitle))])).rows[0]!;
  const st = await e.api('POST', `/api/agora/books/${ms.id}/start`, owner.cookie, undefined, { 'If-Match': `"${ms.revision}"` });
  assert.equal(st.status, 201, JSON.stringify(st.body));
  const bookId = String(st.body.agoraBookId);
  for (const [u, role] of [[co, 'co_author'], [rev, 'reviewer'], [viewer, 'viewer']] as const) {
    const inv = await e.api('POST', `/api/agora/books/${bookId}/invites`, owner.cookie, { email: u.email, role });
    assert.equal(inv.status, 201, JSON.stringify(inv.body));
    assert.equal((await e.api('POST', `/api/agora/invites/${inv.body.token}/accept`, u.cookie)).status, 200);
  }
  const spine: Y.Doc = await e.hub.loadDocument(spineDocName(bookId));
  const k1 = sectionKeys(spine)[0]!;
  const post = async (who: { cookie: string }, body: string) => {
    const r = await e.api('POST', `/api/agora/books/${bookId}/comments`, who.cookie, { sectionKey: k1, body, anchor: { quote: BOOK_WORDS } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    return String(r.body.comment.id);
  };
  const ownerNote = await post(owner, 'Tighten the harbour scene before the storm.');
  const revNote = await post(rev, 'The tide times in this chapter disagree with chapter 2.');
  e.sent.length = 0; // invitations
  const assign = (who: { cookie: string }, commentId: string, assignedTo: string | null) =>
    e.api('PATCH', `/api/agora/books/${bookId}/comments/${commentId}`, who.cookie, { assignedTo, sectionKey: k1 });
  const stored = async (commentId: string): Promise<Rec> => {
    const doc: Y.Doc = await e.hub.loadDocument(spineDocName(bookId));
    const list = readNoteField(sectionByKey(doc, k1) as Y.Map<unknown>, 'comments') as Rec[];
    return list.find((c) => c.id === commentId)!;
  };
  return { e, owner, co, rev, viewer, bookId, ownerNote, revNote, assign, stored };
}

test('the owner assigns a comment to a co-author: the comment says whose it is, and the co-author gets one email', async () => {
  const s = await scene();
  try {
    const r = await s.assign(s.owner, s.ownerNote, s.co.id);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.comment.assignedTo, s.co.id);
    assert.equal(r.body.comment.assignedName, 'Co Writer');
    assert.equal(r.body.comment.assignedBy, s.owner.id);
    assert.equal(r.body.comment.assignedAt, '2026-12-16T10:00:00.000Z');
    assert.equal((await s.stored(s.ownerNote)).assignedTo, s.co.id, 'stored in the spine');
    assert.equal(s.e.sent.length, 1);
    const m = s.e.sent[0]!;
    assert.equal(m.to, s.co.email);
    assert.match(m.subject, /Ada Quill/);
    assert.match(m.subject, /The Glass Harbor/);
    assert.match(m.text, /Tighten the harbour scene before the storm\./, 'the comment\'s own words');
    assert.match(m.text, /Chapter 1/, 'the chapter it is in');
    for (const part of [m.subject, m.text, m.html ?? '']) assert.ok(!part.includes(BOOK_WORDS), 'never the book\'s text');
  } finally {
    await s.e.close();
  }
});

test('reassign and clear: the new assignee is told; clearing tells no one; assigning yourself tells no one', async () => {
  const s = await scene();
  try {
    assert.equal((await s.assign(s.owner, s.ownerNote, s.co.id)).status, 200);
    const r = await s.assign(s.co, s.ownerNote, s.rev.id); // a co-author may reassign any comment
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.comment.assignedTo, s.rev.id);
    assert.deepEqual(s.e.sent.map((m) => m.to), [s.co.email, s.rev.email]);
    const c = await s.assign(s.owner, s.ownerNote, null);
    assert.equal(c.status, 200, JSON.stringify(c.body));
    for (const f of ['assignedTo', 'assignedName', 'assignedBy', 'assignedAt']) assert.equal(f in c.body.comment, false, f);
    assert.equal((await s.stored(s.ownerNote)).assignedTo, undefined);
    assert.equal((await s.assign(s.owner, s.ownerNote, s.owner.id)).status, 200);
    assert.equal(s.e.sent.length, 2, 'no email for clearing or for assigning yourself');
  } finally {
    await s.e.close();
  }
});

test('who may assign, and to whom', async () => {
  const s = await scene();
  try {
    for (const [to, why] of [[s.viewer.id, 'a viewer cannot be assigned'], [randomUUID(), 'nor someone outside the circle'], ['not-an-id', 'nor something that is no account']] as const) {
      const r = await s.assign(s.owner, s.ownerNote, to);
      assert.equal(r.status, 400, why);
      assert.equal(r.body.code, 'invalid_assignee', why);
    }
    assert.equal((await s.assign(s.rev, s.ownerNote, s.rev.id)).status, 403, 'a reviewer only on a comment they wrote');
    assert.equal((await s.assign(s.rev, s.revNote, s.co.id)).status, 200, 'their own comment, yes');
    assert.equal((await s.assign(s.viewer, s.revNote, s.owner.id)).status, 403, 'a viewer cannot assign');
    assert.equal((await s.stored(s.revNote)).assignedTo, s.co.id, 'the refused writes changed nothing');
    assert.equal((await s.stored(s.ownerNote)).assignedTo, undefined);
  } finally {
    await s.e.close();
  }
});

test('reassigning back and forth sends one email per comment and person in 10 minutes', async () => {
  const s = await scene();
  try {
    for (const to of [s.co, s.rev, s.co, s.rev, s.co]) assert.equal((await s.assign(s.owner, s.ownerNote, to.id)).status, 200);
    assert.deepEqual(s.e.sent.map((m) => m.to), [s.co.email, s.rev.email]);
    s.e.clock.t += 10 * 60_000 + 1;
    assert.equal((await s.assign(s.owner, s.ownerNote, s.rev.id)).status, 200);
    assert.deepEqual(s.e.sent.map((m) => m.to), [s.co.email, s.rev.email, s.rev.email], 'after 10 minutes, again');
    assert.equal((await s.assign(s.owner, s.revNote, s.co.id)).status, 200);
    assert.equal(s.e.sent.at(-1)!.to, s.co.email, 'another comment is another email');
  } finally {
    await s.e.close();
  }
});

test('leaving, being removed, or becoming a viewer clears that member\'s assignments; the comments stay open', async () => {
  const s = await scene();
  try {
    assert.equal((await s.assign(s.owner, s.ownerNote, s.co.id)).status, 200);
    assert.equal((await s.assign(s.owner, s.revNote, s.rev.id)).status, 200);
    assert.equal((await s.e.api('POST', `/api/agora/books/${s.bookId}/leave`, s.co.cookie)).status, 200);
    const left = await s.stored(s.ownerNote);
    assert.equal(left.assignedTo, undefined, 'cleared when they left');
    assert.equal(left.resolved, false);
    assert.equal((await s.stored(s.revNote)).assignedTo, s.rev.id, 'others keep theirs');

    const role = await s.e.api('PATCH', `/api/agora/books/${s.bookId}/members/${s.rev.id}`, s.owner.cookie, { role: 'viewer' });
    assert.equal(role.status, 200, JSON.stringify(role.body));
    assert.equal((await s.stored(s.revNote)).assignedTo, undefined, 'cleared when they became a viewer');

    assert.equal((await s.e.api('PATCH', `/api/agora/books/${s.bookId}/members/${s.rev.id}`, s.owner.cookie, { role: 'reviewer' })).status, 200);
    assert.equal((await s.assign(s.owner, s.revNote, s.rev.id)).status, 200);
    assert.equal((await s.e.api('DELETE', `/api/agora/books/${s.bookId}/members/${s.rev.id}`, s.owner.cookie)).status, 200);
    assert.equal((await s.stored(s.revNote)).assignedTo, undefined, 'cleared when they were removed');
  } finally {
    await s.e.close();
  }
});

test('an id written in capitals names the same member: stored as the account\'s own id, so leaving still clears it', async () => {
  const s = await scene();
  try {
    const r = await s.assign(s.owner, s.ownerNote, s.co.id.toUpperCase());
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.comment.assignedTo, s.co.id);
    assert.equal((await s.assign(s.owner, s.ownerNote, s.co.id)).status, 200);
    assert.equal(s.e.sent.length, 1, 'the same person, so no second email');
    assert.equal((await s.e.api('POST', `/api/agora/books/${s.bookId}/leave`, s.co.cookie)).status, 200);
    assert.equal((await s.stored(s.ownerNote)).assignedTo, undefined);
  } finally {
    await s.e.close();
  }
});

// Review I-2: deleting an account is leaving too: no card keeps pointing at an account that is gone
test('a member who deletes their account no longer holds any assignment', async () => {
  const s = await scene();
  try {
    assert.equal((await s.assign(s.owner, s.ownerNote, s.co.id)).status, 200);
    assert.equal((await s.assign(s.owner, s.revNote, s.rev.id)).status, 200);
    await cleanupMemberOnAccountDeletion({ db: s.e.db, hub: s.e.hub, userId: s.co.id });
    const after = await s.stored(s.ownerNote);
    assert.equal(after.assignedTo, undefined);
    assert.equal(after.assignedName, undefined);
    assert.equal((await s.stored(s.revNote)).assignedTo, s.rev.id, 'others keep theirs');
  } finally {
    await s.e.close();
  }
});

// Review M-5: an untitled chapter's comment: the email reads as a sentence, not "in  of The Glass Harbor"
test('the email for a comment in an untitled chapter names the book only', async () => {
  const s = await scene('');
  try {
    assert.equal((await s.assign(s.owner, s.ownerNote, s.co.id)).status, 200);
    assert.equal(s.e.sent.length, 1);
    const text = String(s.e.sent[0]!.text);
    assert.doesNotMatch(text, / in {2,}of /);
    assert.doesNotMatch(text, / in of /);
    assert.match(text, /a comment to look at in The Glass Harbor:/);
  } finally {
    await s.e.close();
  }
});
