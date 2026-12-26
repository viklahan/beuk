import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  Client,
  createTestDb,
  registerUser,
  startTestServer,
  testConfig,
} from './helpers.js';
import { setAdmin } from '../src/housekeeping/admin.js';
import type { MailMessage, Mailer, MailerStatus, MailResult } from '../src/mailer.js';
import { inviteEmail, INVITE_SUBJECT } from '../src/email/invite.js';

/** A configured mailer that records instead of sending. */
class RecordingMailer implements Mailer {
  sent: MailMessage[] = [];
  status(): MailerStatus {
    return { configured: true, transport: 'smtp', from: 'beuk@example.com', detail: 'recording (test)' };
  }
  async send(message: MailMessage): Promise<MailResult> {
    this.sent.push(message);
    return { delivered: true, messageId: `<test-${this.sent.length}@example.com>` };
  }
  async verify() {
    return { ok: true, detail: 'recording (test)' };
  }
}

const ADMIN = 'admin@example.com';

/** Only the invite emails, ignoring the signup-confirmation mail that
 *  registering a test user sends through the same recorder. */
const invitesSent = (m: RecordingMailer) => m.sent.filter((x) => x.subject === INVITE_SUBJECT);

async function setup() {
  const db = await createTestDb();
  const mailer = new RecordingMailer();
  const server = await startTestServer(db, undefined, undefined, undefined, { mailer });
  const admin = new Client(server.base);
  const alice = new Client(server.base);
  const anon = new Client(server.base);
  await registerUser(admin, ADMIN);
  await registerUser(alice, 'alice@example.com');
  assert.equal(await setAdmin(db, ADMIN, true), 'granted');
  return { db, mailer, server, admin, alice, anon };
}

/** GET an HTML page carrying a client's cookie jar (Client.get parses JSON). */
async function getHtml(client: Client, base: string, p: string): Promise<{ status: number; text: string }> {
  const cookie = (client as unknown as { cookieHeader(): Record<string, string> }).cookieHeader();
  const res = await fetch(base + p, { headers: cookie });
  return { status: res.status, text: await res.text() };
}

test('GET /account/invite: an admin sees the form; everyone else is told why it is closed', async () => {
  const { server, admin, alice, anon } = await setup();
  try {
    const seen = await getHtml(admin, server.base, '/account/invite');
    assert.equal(seen.status, 200);
    assert.match(seen.text, /name="name"/);
    assert.match(seen.text, /name="email"/);
    assert.match(seen.text, /beuk@example\.com/, 'says who the invite comes from');
    assert.doesNotMatch(seen.text, /data-mail-off/);

    const writer = await getHtml(alice, server.base, '/account/invite');
    assert.equal(writer.status, 403);
    assert.match(writer.text, /alice@example\.com/, 'names the account that is signed in');
    const out = await getHtml(anon, server.base, '/account/invite');
    assert.equal(out.status, 401);
    assert.match(out.text, /href="\/studio\?signin&amp;then=invite"/, 'the way in, and back');
    for (const page of [writer, out]) assert.doesNotMatch(page.text, /invite-form/, 'no form for anyone else');
  } finally {
    await server.close();
  }
});

test('/account links the invite page for an admin only', async () => {
  const { server, admin, alice, anon } = await setup();
  try {
    assert.match((await getHtml(admin, server.base, '/account')).text, /href="\/account\/invite"/);
    assert.doesNotMatch((await getHtml(alice, server.base, '/account')).text, /account\/invite/);
    assert.doesNotMatch((await getHtml(anon, server.base, '/account')).text, /account\/invite/);
  } finally {
    await server.close();
  }
});

test('GET /account/invite: with email not set up the page says so and cannot send', async () => {
  const db = await createTestDb();
  const server = await startTestServer(db);
  try {
    const admin = new Client(server.base);
    await registerUser(admin, ADMIN);
    await setAdmin(db, ADMIN, true);
    const page = await getHtml(admin, server.base, '/account/invite');
    assert.match(page.text, /data-mail-off/);
    assert.match(page.text, /data-send disabled/);
  } finally {
    await server.close();
  }
});

test('POST /api/invite/preview: the longest note renders, escaped, for an admin only', async () => {
  const { server, admin, alice, anon, mailer } = await setup();
  try {
    // Devanagari: in an address this note would be 18,000 characters, past what Node accepts in a request's headers.
    const res = await admin.post('/api/invite/preview', { name: 'Myra <M>', message: 'न'.repeat(1990) + '<b>' });
    assert.equal(res.status, 200);
    assert.match(res.body.html, /Hey Myra/);
    assert.match(res.body.html, /न&lt;b&gt;/);
    assert.equal((await alice.post('/api/invite/preview', { name: 'X' })).status, 404);
    assert.equal((await anon.post('/api/invite/preview', { name: 'X' })).status, 404);
    assert.equal(invitesSent(mailer).length, 0);
  } finally {
    await server.close();
  }
});

test('POST /api/invite: "send it to me first" goes to the admin, whatever address the form holds', async () => {
  const { server, admin, mailer } = await setup();
  try {
    const res = await admin.post('/api/invite', { name: 'Marcus', email: 'marcus@example.com', toMe: true });
    assert.equal(res.status, 200);
    assert.equal(res.body.sent, ADMIN);
    assert.deepEqual(invitesSent(mailer).map((m) => m.to), [ADMIN]);
  } finally {
    await server.close();
  }
});

test('POST /api/invite: an admin sends a personalised invite through the mailer', async () => {
  const { server, admin, mailer } = await setup();
  try {
    const res = await admin.post('/api/invite', { name: 'Marcus Vane', email: 'Marcus@Example.com' });
    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);

    const sent = invitesSent(mailer);
    assert.equal(sent.length, 1);
    const m = sent[0];
    assert.equal(m.to, 'marcus@example.com'); // normalised to lowercase
    assert.match(m.subject, /Beuk/);
    assert.match(m.html, /Hey Marcus/); // first name only, interpolated
    assert.ok(Array.isArray(m.attachments));
    assert.ok(m.attachments!.some((a) => a.cid === 'beuk-logo'), 'carries the inline logo');
  } finally {
    await server.close();
  }
});

test('POST /api/invite: non-admins and anonymous callers get 404', async () => {
  const { server, alice, anon, mailer } = await setup();
  try {
    assert.equal((await alice.post('/api/invite', { name: 'X', email: 'x@y.com' })).status, 404);
    assert.equal((await anon.post('/api/invite', { name: 'X', email: 'x@y.com' })).status, 404);
    assert.equal(invitesSent(mailer).length, 0);
  } finally {
    await server.close();
  }
});

test('POST /api/invite: a malformed email is refused and nothing is sent', async () => {
  const { server, admin, mailer } = await setup();
  try {
    const res = await admin.post('/api/invite', { name: 'X', email: 'not-an-email' });
    assert.equal(res.status, 400);
    assert.equal(invitesSent(mailer).length, 0);
  } finally {
    await server.close();
  }
});

test('POST /api/invite: an empty name is refused', async () => {
  const { server, admin, mailer } = await setup();
  try {
    const res = await admin.post('/api/invite', { name: '   ', email: 'ok@example.com' });
    assert.equal(res.status, 400);
    assert.equal(invitesSent(mailer).length, 0);
  } finally {
    await server.close();
  }
});

test('inviteEmail: renders the recipient first name and attaches the logo', async () => {
  const msg = await inviteEmail(testConfig(), 'Marcus Vane');
  assert.match(msg.subject, /Beuk/);
  assert.match(msg.html, /Hey Marcus/);
  assert.ok(!/Hey Marcus Vane/.test(msg.html), 'greets by first name only');
  assert.match(msg.text, /Marcus/);
  assert.ok(msg.attachments.some((a) => a.cid === 'beuk-logo'));
  assert.match(msg.html, /invite-watermark\.png/, 'carries the watermark background');
});

test('inviteEmail: carries a personal note when given, omits it otherwise', async () => {
  const withNote = await inviteEmail(testConfig(), 'Marcus Vane', 'You were the first editor I ever trusted.');
  assert.match(withNote.html, /You were the first editor I ever trusted\./);
  assert.match(withNote.text, /You were the first editor I ever trusted\./);
  const without = await inviteEmail(testConfig(), 'Marcus Vane');
  assert.ok(!/first editor/.test(without.html), 'no note block when none was given');
});

test('POST /api/invite: a personal note reaches the sent email', async () => {
  const { server, admin, mailer } = await setup();
  try {
    const res = await admin.post('/api/invite', { name: 'Marcus', email: 'm@example.com', message: 'Thought of you first.' });
    assert.equal(res.status, 200);
    const sent = invitesSent(mailer);
    assert.equal(sent.length, 1);
    assert.match(sent[0].html, /Thought of you first\./);
  } finally {
    await server.close();
  }
});
