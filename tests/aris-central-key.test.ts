import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { after, before, beforeEach, test } from 'node:test';
import { ArisUpstreamError, providerFor } from '../src/aris/providers.js';
import { verifyProposalToken } from '../src/aris/token.js';
import { Client, createTestDb, registerUser, startTestServer, testConfig } from './helpers.js';

/* One key, one place (2026-12-22): the key in use and its models are the account's choice for every feature; a key can
   be tested without spending; replies stream; and every call leaves a record before it goes out. The provider is a
   local stub. */

const SECRET = 'test-secret';
type Seen = { method: string; url: string; headers: IncomingMessage['headers']; body: any };
let stub: Server;
let base = '';
let seen: Seen[] = [];
let handler: (req: IncomingMessage, res: ServerResponse, body: any) => void = () => {};

before(async () => {
  stub = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const body = raw ? JSON.parse(raw) : null;
      seen.push({ method: req.method ?? '', url: req.url ?? '', headers: req.headers, body });
      handler(req, res, body);
    });
  });
  await new Promise<void>((r) => stub.listen(0, '127.0.0.1', () => r()));
  const a = stub.address();
  if (!a || typeof a === 'string') throw new Error('no stub address');
  base = `http://127.0.0.1:${a.port}`;
});
after(async () => {
  stub.closeAllConnections();
  await new Promise<void>((r) => stub.close(() => r()));
});
beforeEach(() => {
  seen = [];
});

const json = (res: ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};
const sse = (res: ServerResponse, events: unknown[], end = true) => {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  for (const e of events) res.write(`data: ${typeof e === 'string' ? e : JSON.stringify(e)}\n\n`);
  if (end) res.end();
};
const until = async (what: string, ok: () => Promise<boolean> | boolean) => {
  for (let i = 0; i < 200; i++) {
    if (await ok()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(`never happened: ${what}`);
};

const DOC = {
  meta: { title: 'Salt Road' },
  sections: [{ id: 'sec-1', title: 'One', content: 'The tide came in. Mara waited by the pier.' }],
};

async function boot() {
  const db = await createTestDb();
  const server = await startTestServer(db, undefined, {
    arisEnabled: true,
    arisKeySecret: SECRET,
    arisOpenrouterBase: `${base}/or`,
    arisAnthropicBase: `${base}/an`,
  });
  const client = new Client(server.base);
  await registerUser(client, 'central-key@example.com');
  await client.put('/api/aris/settings', { optedIn: true });
  const made = await client.post('/api/manuscripts', { title: 'Salt Road', doc: DOC });
  const manuscriptId = ((made.body.manuscript as { id?: string } | undefined)?.id ?? made.body.id) as string;
  const cookie = (client as unknown as { cookieHeader(): Record<string, string> }).cookieHeader();
  /** A draft over the wire, its events as they came. */
  const streamed = async (body: Record<string, unknown>, signal?: AbortSignal) => {
    const res = await fetch(`${server.base}/api/aris/draft`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...cookie },
      body: JSON.stringify({ manuscriptId, sectionId: 'sec-1', stream: true, ...body }),
      signal,
    });
    return res;
  };
  const events = (text: string) =>
    [...text.matchAll(/^event: (\w+)\ndata: (.*)$/gm)].map((m) => ({ event: m[1]!, data: JSON.parse(m[2]!) as Record<string, any> }));
  return { db, server, client, manuscriptId, streamed, events };
}

const okChat = (req: IncomingMessage, res: ServerResponse) =>
  req.url!.startsWith('/an')
    ? json(res, 200, { model: 'an-served', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: 'Salt.' }], stop_reason: 'end_turn' })
    : json(res, 200, { model: 'or-served', choices: [{ message: { content: 'Salt.' }, finish_reason: 'stop' }] });

test('the key in use is the account’s choice, whatever a client names', async () => {
  const { server, client, manuscriptId } = await boot();
  try {
    handler = okChat;
    const draft = () =>
      client.post('/api/aris/draft', { manuscriptId, sectionId: 'sec-1', action: 'continue', provider: 'openrouter', model: 'client/guess' });
    await client.put('/api/aris/key', { provider: 'openrouter', apiKey: 'sk-or-1111' });
    await client.put('/api/aris/key', { provider: 'anthropic', apiKey: 'sk-ant-2222' });
    // no choice yet: the oldest key
    assert.equal(((await client.get('/api/aris/status')).body.inUse as any).provider, 'openrouter');
    const chosen = await client.put('/api/aris/settings', { keyInUse: 'anthropic' });
    assert.equal((chosen.body.inUse as any).last4, '2222');
    const r = await draft();
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(seen.at(-1)!.url, '/an/v1/messages');
    assert.equal(seen.at(-1)!.headers['x-api-key'], 'sk-ant-2222');
    assert.notEqual(seen.at(-1)!.body.model, 'client/guess');
    // the voice switch leaves the choice alone; a key that is not saved cannot be chosen
    assert.equal(((await client.put('/api/aris/settings', { voice: 'homeric' })).body.inUse as any).provider, 'anthropic');
    assert.equal((await client.put('/api/aris/settings', { keyInUse: 'openai-compat' })).status, 400);
    // the chosen key deleted: the other one serves
    await client.delete('/api/aris/key/anthropic');
    assert.equal((await draft()).status, 200);
    assert.equal(seen.at(-1)!.url, '/or/chat/completions');
  } finally {
    await server.close();
  }
});

test('a model per kind of work, changed without the key', async () => {
  const { server, client, manuscriptId } = await boot();
  try {
    handler = okChat;
    await client.put('/api/aris/key', { provider: 'openrouter', apiKey: 'sk-or-1111' });
    const put = await client.put('/api/aris/key/openrouter/models', { model: 'main/one', models: { summarize: 'cheap/one', rewrite: '' } });
    assert.equal(put.status, 200);
    assert.deepEqual((put.body.inUse as any).models, { write: 'main/one', rewrite: 'main/one', summarize: 'cheap/one', editorial: 'main/one' });
    const run = async (body: Record<string, unknown>) => {
      assert.equal((await client.post('/api/aris/draft', { manuscriptId, sectionId: 'sec-1', ...body })).status, 200);
      return seen.at(-1)!.body.model;
    };
    assert.equal(await run({ action: 'summarize' }), 'cheap/one');
    assert.equal(await run({ action: 'fill' }), 'main/one');
    assert.equal(await run({ action: 'expand', selection: { text: 'The tide came in.' } }), 'main/one');
    assert.equal((await client.put('/api/aris/key/openrouter/models', { models: { sing: 'x' } })).status, 400);
    assert.equal((await client.put('/api/aris/key/anthropic/models', { model: 'x' })).status, 404);
  } finally {
    await server.close();
  }
});

test('an OpenAI-compatible key with no model says so instead of guessing one', async () => {
  const { server, client, manuscriptId } = await boot();
  try {
    await client.put('/api/aris/key', { provider: 'openai-compat', apiKey: 'AIza-3333', baseUrl: 'https://llm.example.com/v1' });
    const r = await client.post('/api/aris/draft', { manuscriptId, sectionId: 'sec-1', action: 'continue' });
    assert.equal(r.status, 400);
    assert.match(String(r.body.error), /no model yet/);
    assert.equal(seen.length, 0);
  } finally {
    await server.close();
  }
});

test('the key test: a good key lists its models, a wrong one is refused in the provider’s words, neither writes', async () => {
  const { server, client } = await boot();
  try {
    await client.put('/api/aris/key', { provider: 'openrouter', apiKey: 'sk-or-1111' });
    await client.put('/api/aris/key', { provider: 'anthropic', apiKey: 'sk-ant-2222' });
    handler = (req, res) => {
      if (req.url === '/or/key') return json(res, 200, { data: { label: 'k' } });
      if (req.url === '/or/models') return json(res, 200, { data: [{ id: 'a/b', name: 'A: B' }, { id: 'c/d' }] });
      return json(res, 401, { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } });
    };
    const good = await client.post('/api/aris/key/openrouter/test');
    assert.deepEqual(good.body, { ok: true, keyChecked: true, models: [{ id: 'a/b', name: 'A: B' }, { id: 'c/d' }] });
    const bad = await client.post('/api/aris/key/anthropic/test');
    assert.equal(bad.status, 200);
    assert.deepEqual(bad.body, { ok: false, status: 401, detail: 'invalid x-api-key' });
    assert.ok(seen.every((s) => s.method === 'GET'), 'a key test only ever reads');
    // OpenRouter's model list is public: a wrong key must be caught by /key, not passed by the list
    handler = (req, res) => (req.url === '/or/key' ? json(res, 401, { error: { message: 'User not found.' } }) : json(res, 200, { data: [{ id: 'a/b' }] }));
    assert.equal((await client.post('/api/aris/key/openrouter/test')).body.ok, false);
    assert.equal((await client.post('/api/aris/key/openai-compat/test')).status, 404);
    assert.deepEqual((await client.get('/api/aris/uses')).body, { last30Days: 0, recent: [] });
  } finally {
    await server.close();
  }
});

test('an endpoint with no model list is reported as unchecked, not as a good or a bad key', async () => {
  const p = providerFor('openai-compat', testConfig(), { allowPrivateHosts: true });
  handler = (_req, res) => json(res, 404, { error: 'no such route' });
  assert.deepEqual(await p.check({ apiKey: 'k', baseUrl: `${base}/v1` }), { keyChecked: false, models: [] });
  // a list shown to anyone says nothing about the key; one that refuses a made-up key does
  handler = (_req, res) => json(res, 200, { data: [{ id: 'm1' }] });
  assert.equal((await p.check({ apiKey: 'k', baseUrl: `${base}/v1` })).keyChecked, false);
  handler = (req, res) => (req.headers.authorization === 'Bearer k' ? json(res, 200, { data: [{ id: 'm1' }] }) : json(res, 401, { error: { message: 'no' } }));
  assert.equal((await p.check({ apiKey: 'k', baseUrl: `${base}/v1` })).keyChecked, true);
  handler = (_req, res) => json(res, 401, { error: { message: 'bad key' } });
  await assert.rejects(() => p.check({ apiKey: 'k', baseUrl: `${base}/v1` }), (e: unknown) => e instanceof ArisUpstreamError && e.status === 401);
});

test('a draft streams: which key first, then the text, then the signed whole and what was sent', async () => {
  const { server, client, streamed, events } = await boot();
  try {
    await client.put('/api/aris/key', { provider: 'openrouter', apiKey: 'sk-or-1111', model: 'main/one' });
    handler = (_req, res) =>
      sse(res, [
        { model: 'or-served', choices: [{ delta: { content: 'A sail ' } }] },
        { choices: [{ delta: { content: 'cut the line. — é' } }] },
        { choices: [{ delta: {}, finish_reason: 'stop' }] },
        '[DONE]',
      ]);
    const res = await streamed({ action: 'continue' });
    assert.match(res.headers.get('content-type') ?? '', /event-stream/);
    const got = events(await res.text());
    assert.deepEqual(got.map((e) => e.event), ['start', 'text', 'text', 'done']);
    assert.deepEqual(got[0]!.data, { provider: 'openrouter', last4: '1111', model: 'main/one' });
    const done = got[3]!.data;
    assert.equal(done.proposal.text, 'A sail cut the line. — é');
    assert.equal(done.proposal.model, 'or-served');
    assert.equal(verifyProposalToken(SECRET, done.token)!.proposalChars, done.proposal.text.length);
    assert.deepEqual(done.sent, seen[0]!.body.messages, 'what the writer is shown is what left');
    assert.ok(!JSON.stringify(got).includes('sk-or-1111'));
  } finally {
    await server.close();
  }
});

test('a refusal while streaming arrives as an error event with the provider’s words', async () => {
  const { server, client, streamed, events } = await boot();
  try {
    await client.put('/api/aris/key', { provider: 'anthropic', apiKey: 'sk-ant-2222' });
    handler = (_req, res) => json(res, 429, { error: { message: 'rate limited' } });
    const got = events(await (await streamed({ action: 'continue' })).text());
    assert.deepEqual(got.at(-1), { event: 'error', data: { error: 'anthropic refused the request', detail: 'rate limited', status: 502 } });
    // checks made before the call still answer with their own status
    assert.equal((await streamed({ action: 'sing' })).status, 400);
  } finally {
    await server.close();
  }
});

test('Stop ends the call at the provider, and the record says so', async () => {
  const { server, client, streamed } = await boot();
  try {
    await client.put('/api/aris/key', { provider: 'openrouter', apiKey: 'sk-or-1111' });
    let hungUp = false;
    handler = (_req, res) => {
      res.on('close', () => (hungUp = true));
      sse(res, [{ choices: [{ delta: { content: 'A sail' } }] }], false); // and never ends
    };
    const stop = new AbortController();
    const res = await streamed({ action: 'continue' }, stop.signal);
    const reader = res.body!.getReader();
    await reader.read();
    // the row stands while the call is still out
    assert.equal(((await client.get('/api/aris/uses')).body.recent as any[])[0].outcome, 'started');
    stop.abort();
    await until('the provider’s connection closed', () => hungUp);
    await until('the record says stopped', async () => ((await client.get('/api/aris/uses')).body.recent as any[])[0].outcome === 'stopped');
  } finally {
    await server.close();
  }
});

test('every call is on the record: when, what, which book and model, and how it ended', async () => {
  const { server, client, db, manuscriptId } = await boot();
  try {
    await client.put('/api/aris/key', { provider: 'openrouter', apiKey: 'sk-or-1111', model: 'main/one' });
    handler = okChat;
    await client.post('/api/aris/draft', { manuscriptId, sectionId: 'sec-1', action: 'summarize' });
    handler = (_req, res) => json(res, 402, { error: { message: 'Insufficient credits' } });
    await client.post('/api/aris/draft', { manuscriptId, sectionId: 'sec-1', action: 'continue' });
    const uses = (await client.get('/api/aris/uses')).body as any;
    assert.equal(uses.last30Days, 2);
    assert.deepEqual(uses.recent.map((u: any) => [u.action, u.outcome, u.model, u.book]), [
      ['continue', 'refused', 'main/one', 'Salt Road'],
      ['summarize', 'answered', 'main/one', 'Salt Road'],
    ]);
    // another writer sees none of it
    const other = new Client(server.base);
    await registerUser(other, 'central-other@example.com');
    assert.deepEqual((await other.get('/api/aris/uses')).body, { last30Days: 0, recent: [] });
    // no record, no call
    await db.query('alter table aris_key_uses rename to aris_key_uses_gone');
    const before = seen.length;
    assert.equal((await client.post('/api/aris/draft', { manuscriptId, sectionId: 'sec-1', action: 'continue' })).status, 500);
    assert.equal(seen.length, before);
  } finally {
    await server.close();
  }
});

/* ---- the adapters */
const MSGS = [{ role: 'user' as const, content: 'hi' }];
const ask = { apiKey: 'k', model: 'm', messages: MSGS, maxTokens: 9 };

test('a Claude reply that opens with thinking is read for its text, whole and streamed', async () => {
  const p = providerFor('anthropic', testConfig({ arisAnthropicBase: base }));
  handler = (_req, res) =>
    json(res, 200, { model: 'c', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: 'po' }, { type: 'text', text: 'ng' }], stop_reason: 'end_turn' });
  assert.deepEqual(await p.chat(ask), { text: 'pong', model: 'c' });
  handler = (_req, res) =>
    sse(res, [
      { type: 'message_start', message: { model: 'c' } },
      { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'hmm' } },
      { type: 'ping' },
      { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: 'pong' } },
      { type: 'message_delta', delta: { stop_reason: 'max_tokens' } },
      { type: 'message_stop' },
    ]);
  const pieces: string[] = [];
  assert.deepEqual(await p.chat({ ...ask, onText: (t) => pieces.push(t) }), { text: 'pong', model: 'c', cut: true });
  assert.deepEqual(pieces, ['pong']);
});

test('a declined, empty or broken-off reply is never handed on as prose', async () => {
  const an = providerFor('anthropic', testConfig({ arisAnthropicBase: base }));
  const or = providerFor('openrouter', testConfig({ arisOpenrouterBase: base }), { idleMs: 60 });
  const says = (re: RegExp) => (e: unknown) => e instanceof ArisUpstreamError && re.test(e.detail);
  const onText = () => {};
  handler = (_req, res) => json(res, 200, { content: [], stop_reason: 'refusal' });
  await assert.rejects(() => an.chat(ask), says(/declined/));
  handler = (_req, res) => json(res, 200, { choices: [{ message: { content: null }, finish_reason: 'length' }] });
  await assert.rejects(() => or.chat(ask), says(/length limit/));
  handler = (_req, res) => sse(res, [{ choices: [{ delta: { content: 'half a sent' } }] }]);
  await assert.rejects(() => or.chat({ ...ask, onText }), says(/broke off/));
  handler = (_req, res) => sse(res, [{ choices: [{ delta: { content: 'x' } }] }, { error: { message: 'upstream died' } }]);
  await assert.rejects(() => or.chat({ ...ask, onText }), says(/upstream died/));
  handler = (_req, res) => sse(res, [{ choices: [{ delta: { content: 'x' } }] }], false);
  await assert.rejects(() => or.chat({ ...ask, onText }), says(/quiet/));
});

test('a model that takes the limit only as max_completion_tokens is asked again that way', async () => {
  const p = providerFor('openrouter', testConfig({ arisOpenrouterBase: base }));
  handler = (_req, res, body) =>
    'max_tokens' in body
      ? json(res, 400, { error: { message: "Unsupported parameter: 'max_tokens'. Use 'max_completion_tokens' instead." } })
      : json(res, 200, { choices: [{ message: { content: 'pong' }, finish_reason: 'stop' }] });
  assert.equal((await p.chat(ask)).text, 'pong');
  assert.equal(seen.at(-1)!.body.max_completion_tokens, 9);
});
