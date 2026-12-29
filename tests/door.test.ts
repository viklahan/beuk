import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { setAdmin } from '../src/housekeeping/admin.js';
import { OPEN_PAGES, openWhileShut } from '../src/door/door.js';
import type { Db } from '../src/db.js';
import type { Config } from '../src/config.js';
import type { MailMessage, Mailer, MailResult } from '../src/mailer.js';
import { issueOAuthToken, registerClient } from '../src/oauth/model.js';
import { createTestDb, startTestServer } from './helpers.js';

/* The invite-only door and the private blog (V, 2026-12-29), src/door/door.ts:
   both off until the owner turns them on, then: strangers get the invitation
   page everywhere but the open pages, only listed addresses can sign up, an
   account made while it is shut proves its address, and the blog is the
   owner's alone. */

class RecordingMailer implements Mailer {
  sent: MailMessage[] = [];
  fail = false;
  constructor(private readonly on = true) {}
  status() {
    return { configured: this.on, transport: 'smtp' as const, from: 'beuk@example.com', detail: 'recording (test)' };
  }
  async send(m: MailMessage): Promise<MailResult> {
    if (this.fail) return { delivered: false, reason: 'refused (test)' } as MailResult;
    this.sent.push(m);
    return { delivered: true, messageId: `<door-${this.sent.length}@example.com>` };
  }
  async verify() {
    return { ok: true, detail: 'recording (test)' };
  }
}

const OWNER = 'owner@example.com';
const PASSWORD = 'correct horse battery';

interface Reply {
  status: number;
  text: string;
  json: Record<string, unknown>;
  headers: Headers;
}
/** One browser: keeps its session cookie. */
class Visitor {
  cookie = '';
  constructor(readonly base: string) {}
  async go(p: string, opts: { method?: string; json?: unknown; headers?: Record<string, string> } = {}): Promise<Reply> {
    const headers: Record<string, string> = { accept: 'text/html', ...opts.headers };
    if (this.cookie) headers.cookie = this.cookie;
    if (opts.json !== undefined) headers['content-type'] = 'application/json';
    const r = await fetch(this.base + p, { method: opts.method ?? (opts.json === undefined ? 'GET' : 'POST'), headers, body: opts.json === undefined ? undefined : JSON.stringify(opts.json), redirect: 'manual' });
    const set = (r.headers.getSetCookie?.() ?? []).find((c) => c.startsWith('beuk_session='));
    if (set) this.cookie = set.split(';')[0];
    const text = await r.text();
    let json: Record<string, unknown> = {};
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      /* a page */
    }
    return { status: r.status, text, json, headers: r.headers };
  }
  signUp(email: string) {
    return this.go('/api/auth/register', { json: { email, password: PASSWORD } });
  }
}

async function setup(opts: { mailOn?: boolean; config?: Partial<Config> } = {}) {
  const db: Db = await createTestDb();
  const mailer = new RecordingMailer(opts.mailOn ?? true);
  const server = await startTestServer(db, undefined, opts.config, undefined, { mailer });
  const owner = new Visitor(server.base);
  assert.equal((await owner.signUp(OWNER)).status, 201);
  assert.equal(await setAdmin(db, OWNER, true), 'granted');
  const flip = async (change: Record<string, boolean>) => {
    const r = await owner.go('/api/access/switches', { json: change });
    assert.equal(r.status, 200, r.text);
    return r;
  };
  return { db, mailer, server, owner, flip, visitor: () => new Visitor(server.base) };
}

const isDoor = (r: Reply) => /<body class="door">/.test(r.text);

test('off by default: pages, sign-up, the sitemap and the public config are as they were', async () => {
  const { server, visitor } = await setup();
  try {
    const v = visitor();
    for (const p of ['/help', '/blog', '/school', '/changelog']) assert.equal((await v.go(p)).status, 200, p);
    const ask = await v.go('/api/door');
    assert.equal(ask.status, 204);
    assert.equal(ask.headers.get('x-beuk-door'), 'open');
    assert.equal('blog' in (await v.go('/api/config/public')).json, false);
    assert.match((await v.go('/sitemap.xml')).text, /\/blog</);
    assert.equal((await v.signUp('anyone@example.com')).status, 201);
  } finally {
    await server.close();
  }
});

test('shut: a stranger gets the invitation page at every page but the open ones', async () => {
  const { server, flip, visitor } = await setup();
  try {
    await flip({ inviteOnly: true });
    const v = visitor();
    for (const p of ['/help', '/help/errors', '/HELP', '/school', '/blog', '/blog/pre-launch-checklist', '/bodega', '/changelog', '/roadmap', '/grade', '/aris', '/old-fonts', '/studio', '/studio/', '/studio?signup', '/studio/index.html', '/thanks', '/no-such-page']) {
      const r = await v.go(p);
      assert.equal(r.status, 401, `${p}: never a 200, which the studio's service worker could keep`);
      assert.ok(isDoor(r), `${p} is the invitation page`);
      assert.equal(r.headers.get('cache-control'), 'no-store', p);
      assert.equal(r.headers.get('x-robots-tag'), 'noindex', p);
    }
    for (const p of ['/account', '/account/confirm?token=x', '/account/door.js', '/reset', '/privacy', '/terms', '/status', '/robots.txt', '/sitemap.xml', '/.well-known/oauth-authorization-server', '/help/warmth.css', '/read/no-such-link', '/arc/no-such-link']) {
      assert.ok(!isDoor(await v.go(p)), `${p} stays open`);
    }
    const map = [...(await v.go('/sitemap.xml')).text.matchAll(/<loc>[^<]*?:\/\/[^/<]+([^<]*)<\/loc>/g)].map((m) => m[1]);
    assert.deepEqual(map, ['/', '/privacy', '/terms', '/status']);
  } finally {
    await server.close();
  }
});

test('shut: Caddy asks for the static pages; the front page answers 200, the others 401', async () => {
  const { server, owner, flip, visitor } = await setup();
  try {
    await flip({ inviteOnly: true });
    const front = await visitor().go('/api/door', { headers: { 'x-beuk-page': '/' } });
    assert.equal(front.status, 200);
    assert.ok(isDoor(front));
    assert.equal(front.headers.get('x-beuk-door'), null);
    assert.equal(front.headers.get('x-robots-tag'), null);
    assert.equal((await visitor().go('/api/door', { headers: { 'x-beuk-page': '/features' } })).status, 401);
    assert.equal((await owner.go('/api/door')).headers.get('x-beuk-door'), 'open');
  } finally {
    await server.close();
  }
});

test('shut: only a listed address can sign up, and it comes in once the address is confirmed', async () => {
  const { server, mailer, owner, flip, visitor } = await setup();
  try {
    await flip({ inviteOnly: true });
    const stranger = visitor();
    const no = await stranger.signUp('stranger@example.com');
    assert.equal(no.status, 403);
    assert.equal(no.json.inviteOnly, true);
    const add = await owner.go('/api/access/add', { json: { emails: ' Rhea@Example.com, not-an-address\nrhea@example.com' } });
    assert.equal(add.json.added, 1);
    assert.deepEqual(add.json.bad, ['not-an-address']);

    const rhea = visitor();
    assert.equal((await rhea.signUp('rhea@example.com')).status, 201);
    const wait = await rhea.go('/help');
    assert.equal(wait.status, 403);
    assert.match(wait.text, /data-unconfirmed/);
    assert.match(wait.text, /rhea@example\.com/);
    const write = await rhea.go('/api/manuscripts', { json: { doc: { meta: { title: 'T' }, sections: [] } } });
    assert.equal(write.status, 403);
    assert.equal(write.json.inviteOnly, true);

    await server.settle();
    const letter = mailer.sent.find((m) => m.to === 'rhea@example.com')!;
    const token = /\/account\/confirm\?token=([A-Za-z0-9_-]+)/.exec(letter.text)![1];
    const done = await fetch(`${server.base}/account/confirm`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token }) });
    assert.equal(done.status, 200);
    assert.equal((await rhea.go('/help')).status, 200);
    assert.equal((await rhea.go('/api/manuscripts', { json: { doc: { meta: { title: 'T' }, sections: [] } } })).status, 201);
  } finally {
    await server.close();
  }
});

test('shut on a server that cannot send email: nobody is asked to confirm what they cannot', async () => {
  const { server, owner, flip, visitor } = await setup({ mailOn: false });
  try {
    await flip({ inviteOnly: true });
    await owner.go('/api/access/add', { json: { emails: 'rhea@example.com' } });
    const rhea = visitor();
    await rhea.signUp('rhea@example.com');
    assert.equal((await rhea.go('/help')).status, 200);
  } finally {
    await server.close();
  }
});

test('accounts made before it was shut stay in; one taken off the list keeps its own words and nothing else', async () => {
  const { db, server, owner, flip, visitor } = await setup();
  try {
    const writer = visitor();
    await writer.signUp('writer@example.com');
    const made = await writer.go('/api/manuscripts', { json: { doc: { meta: { title: 'The Tide Clock' }, sections: [] } } });
    const id = (made.json.manuscript as { id: string }).id;
    await flip({ inviteOnly: true });
    assert.equal((await writer.go('/help')).status, 200, 'unconfirmed, but here before');

    const user = (await db.query<{ id: string }>("select id from users where email = 'writer@example.com'")).rows[0].id;
    const { id: clientId } = await registerClient(db, 'Claude', ['https://claude.ai/cb']);
    const bearer = await issueOAuthToken(db, { kind: 'access', userId: user, clientId, scopes: 'beuk:read beuk:write', ttlMs: 60_000 });
    const asClaude = (p: string, json?: unknown) => visitor().go(p, { json, headers: { authorization: `Bearer ${bearer}` } });
    assert.equal((await asClaude('/api/manuscripts')).status, 200, 'the connector works for someone on the list');

    const off = await owner.go('/api/access/remove', { json: { email: 'writer@example.com' } });
    assert.equal(off.status, 200);
    assert.doesNotMatch(off.json.rowsHtml as string, /writer@example\.com/);
    const out = await writer.go('/studio');
    assert.equal(out.status, 403);
    assert.match(out.text, /data-outside/);
    assert.equal((await writer.go(`/api/manuscripts/${id}`)).status, 200, 'their book can still be read');
    assert.equal((await writer.go('/api/account/export')).status, 200, 'and downloaded');
    assert.equal((await writer.go('/account')).status, 200);
    assert.equal((await writer.go('/api/manuscripts', { json: { doc: {} } })).status, 403);
    assert.equal((await asClaude('/api/manuscripts', { doc: {} })).json.inviteOnly, true, 'nor through the connector');

    await flip({ inviteOnly: false });
    assert.equal((await writer.go('/help')).status, 200, 'open again: everyone');
  } finally {
    await server.close();
  }
});

test('the owner is never shut out, on the list or not', async () => {
  const { server, owner, flip } = await setup();
  try {
    await flip({ inviteOnly: true });
    await owner.go('/api/access/remove', { json: { email: OWNER } });
    assert.equal((await owner.go('/help')).status, 200);
    assert.equal((await owner.go('/account/access')).status, 200);
  } finally {
    await server.close();
  }
});

test('the private blog: the owner reads it; anyone else, in or out, does not, pictures included', async () => {
  const { server, owner, flip, visitor } = await setup();
  try {
    const writer = visitor();
    await writer.signUp('writer@example.com');
    await flip({ blogPrivate: true });
    const post = '/blog/pre-launch-checklist';
    for (const p of ['/blog', '/Blog/', post, `${post}/thumb.jpg`]) {
      const out = await visitor().go(p);
      assert.equal(out.status, 401, p);
      assert.ok(isDoor(out));
      assert.doesNotMatch(out.text, /checklist/i, 'names no article');
      assert.equal((await writer.go(p)).status, 403, `${p} for a signed-in writer`);
    }
    assert.equal((await visitor().go('/help')).status, 200, 'only the blog');
    assert.equal((await owner.go('/blog')).status, 200);
    assert.equal((await owner.go(post)).status, 200);
    const picture = await owner.go(`${post}/thumb.jpg`);
    assert.equal(picture.status, 200);
    assert.equal(picture.headers.get('cache-control'), 'private, no-store', 'no shared cache keeps it');
    assert.doesNotMatch((await visitor().go('/sitemap.xml')).text, /\/blog/);
    assert.equal((await visitor().go('/api/config/public')).json.blog, false);
  } finally {
    await server.close();
  }
});

test('sending an invitation puts the address on the list; one that could not be sent does not', async () => {
  const { server, mailer, owner } = await setup();
  try {
    const invite = (email: string, toMe = false) => owner.go('/api/invite', { json: { name: 'Rhea', email, toMe } });
    assert.equal((await invite('Rhea@Example.com')).status, 200);
    const page = await owner.go('/account/access');
    assert.match(page.text, /rhea@example\.com<\/span><span class="item-meta">No account yet · invited \d+ \w+ \d{4}/);
    mailer.fail = true;
    assert.equal((await invite('lost@example.com')).status, 502);
    assert.doesNotMatch((await owner.go('/account/access')).text, /lost@example\.com/);
  } finally {
    await server.close();
  }
});

test('the list follows a changed address and forgets a deleted account', async () => {
  const { db, server, mailer, visitor } = await setup();
  try {
    const listed = async () => (await db.query<{ email: string }>("select email from access_list where source = 'account' and email <> $1 order by email", [OWNER])).rows.map((r) => r.email);
    const writer = visitor();
    await writer.signUp('old@example.com');
    assert.equal((await writer.go('/api/account/email', { json: { newEmail: 'new@example.com', currentPassword: PASSWORD } })).status, 200);
    await server.settle();
    const token = /\/account\/confirm\?token=([A-Za-z0-9_-]+)/.exec(mailer.sent.find((m) => m.to === 'new@example.com')!.text)![1];
    await fetch(`${server.base}/account/confirm`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token }) });
    assert.deepEqual(await listed(), ['new@example.com']);
    const gone = await writer.go('/api/account/delete', { json: { currentPassword: PASSWORD, confirmPhrase: 'delete my account' } });
    assert.equal(gone.status, 200, gone.text);
    assert.deepEqual(await listed(), []);
  } finally {
    await server.close();
  }
});

test("the owner's page and its API are closed to everyone else", async () => {
  const { server, visitor } = await setup();
  try {
    const writer = visitor();
    await writer.signUp('writer@example.com');
    for (const p of ['/account/access', '/account/access/preview']) {
      const out = await visitor().go(p);
      assert.equal(out.status, 401);
      assert.match(out.text, /\?signin&amp;then=access/);
      assert.equal((await writer.go(p)).status, 403);
      assert.doesNotMatch((await writer.go(p)).text, /data-switch|class="door"/);
    }
    for (const p of ['switches', 'add', 'remove']) {
      assert.equal((await writer.go(`/api/access/${p}`, { json: { inviteOnly: true, emails: 'a@b.co', email: OWNER } })).status, 404, p);
      assert.equal((await visitor().go(`/api/access/${p}`, { json: {} })).status, 404, p);
    }
  } finally {
    await server.close();
  }
});

test('what stays open is exactly the list, and a new page is shut from its first day', () => {
  for (const o of OPEN_PAGES) assert.ok(openWhileShut(o.path) && o.why, o.path);
  for (const p of ['/', '/accounts', '/reading', '/arcade', '/agora', '/statuses', '/blog/x/pic-1.jpg', '/studio/index.html', '/something-new', '/bodega/1/kit.zip', '/bodega/1/kit.pdf']) assert.ok(!openWhileShut(p), p);
  for (const p of ['/studio/sw.js', '/studio/assets/a.js', '/studio/dictation-model/x/m.onnx', '/help/static/help.abc.css']) assert.ok(openWhileShut(p), p);
});

test('Caddy: every page it serves from disk asks at the door first', () => {
  const caddy = readFileSync(path.resolve(import.meta.dirname, '..', 'Caddyfile'), 'utf8');
  const pages = [...caddy.matchAll(/rewrite \* \/site\/[\w/.-]+\.html\n([^}]*)\}/g)];
  assert.ok(pages.length >= 11);
  for (const m of pages) assert.equal(m[1], '\t\timport door\n\t\tfile_server\n\t', m[0]);
  assert.match(caddy, /@pageFile path \*\.html \*\/\n\t\thandle @pageFile \{\n\t\t\timport door\n\t\t\tfile_server\n\t\t\}/);
});
