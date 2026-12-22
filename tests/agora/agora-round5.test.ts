/**
 * Agora Round 5 — Dedicated verification suite for Fixes 1–6 and Live Critique
 * & Co-Author Presence (Ask 7). Every test is watched fail (red) before its fix
 * and pass (green) after.
 */

import assert from 'node:assert/strict';
import http, { type Server } from 'node:http';
import { register } from 'node:module';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import * as Y from 'yjs';
import { fixturePath } from '../book-fixtures.js';
import { buildApp } from '../../src/app.js';
import { createSession, SESSION_COOKIE } from '../../src/auth.js';
import type { BillingProvider } from '../../src/billing.js';
import type { Db } from '../../src/db.js';
import {
  attachAgoraWebSocket,
  DEFAULT_AGORA_CONFIG,
  sectionDocName,
  spineDocName,
  type AgoraConfig,
  type AgoraHub,
} from '../../src/agora/index.js';
import {
  bodyDoc,
  fragmentText,
  sectionKeys,
} from '../../src/book/editor/index.js';
import { createTestDb, testConfig } from '../helpers.js';

// Register minimal ESM hook so tests can import real `studio/src/agora/transport.ts`.
const TEST_REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const STUDIO_RESOLVE_HOOK = `
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const REPO = ${JSON.stringify(TEST_REPO_ROOT)};
export async function resolve(spec, ctx, next) {
  if (spec === 'y-indexeddb') {
    return {
      url: 'data:text/javascript,' + encodeURIComponent('export class IndexeddbPersistence { destroy() { return Promise.resolve(); } } export function clearDocument() { return Promise.resolve(); } export function storeState() { return Promise.resolve(); }'),
      shortCircuit: true,
    };
  }
  if (spec === 'react') {
    return {
      url: 'data:text/javascript,' + encodeURIComponent('export function useSyncExternalStore(_s, get) { return get(); } export function useEffect() {} export function useState(v) { return [typeof v === "function" ? v() : v, () => {}]; } export function useCallback(f) { return f; } export function useMemo(f) { return f(); } export function useRef(v) { return { current: v }; }'),
      shortCircuit: true,
    };
  }
  if (spec === '../sw-register' || spec === './sw-register' || spec.endsWith('/sw-register')) {
    return {
      url: 'data:text/javascript,' + encodeURIComponent('export const SW_SCOPE = "/studio"; export function swRegistration() { return Promise.resolve(null); } export function registerServiceWorker() {}'),
      shortCircuit: true,
    };
  }
  if (
    ctx.parentURL && ctx.parentURL.includes('/studio/') &&
    (spec === 'yjs' || spec.startsWith('yjs/') || spec === 'lib0' || spec.startsWith('lib0/') ||
      spec === 'y-protocols' || spec.startsWith('y-protocols/'))
  ) {
    return next(spec, { ...ctx, parentURL: pathToFileURL(path.join(REPO, 'package.json')).href });
  }
  if (spec.startsWith('@book/')) {
    const rel = spec.slice('@book/'.length);
    const tsRel = rel.endsWith('.js') ? rel.slice(0, -3) + '.ts' : rel;
    const candidate = path.join(REPO, 'src', 'book', tsRel);
    if (existsSync(candidate)) {
      return { url: pathToFileURL(candidate).href, shortCircuit: true };
    }
  }
  if (ctx.parentURL && ctx.parentURL.includes('/studio/src/') && spec.startsWith('.')) {
    const base = new URL(spec, ctx.parentURL);
    const basePath = fileURLToPath(base);
    for (const ext of ['', '.ts', '.tsx', '.js']) {
      const p = basePath + ext;
      if (existsSync(p) && !p.endsWith('/')) {
        return { url: pathToFileURL(p).href, shortCircuit: true };
      }
    }
  }
  return next(spec, ctx);
}
export async function load(url, ctx, next) {
  if (url.endsWith('/studio/src/sw-register.ts')) {
    return {
      format: 'module',
      source: 'export const SW_SCOPE = "/studio"; export function swRegistration() { return Promise.resolve(null); } export function registerServiceWorker() {}',
      shortCircuit: true,
    };
  }
  return next(url, ctx);
}
`;
register(`data:text/javascript,${encodeURIComponent(STUDIO_RESOLVE_HOOK)}`);

interface TestUser {
  id: string;
  email: string;
  cookie: string;
  token: string;
}

const BASE_FIXTURE_BOOK = (
  JSON.parse(readFileSync(fixturePath('real', 'bookbinders-letter.json'), 'utf8')) as {
    book: Record<string, unknown>;
  }
).book;

function makeBookDoc(title: string, chapters: Array<{ id: string; title: string; content: string }>) {
  const book = structuredClone(BASE_FIXTURE_BOOK) as Record<string, unknown>;
  book.meta = {
    ...(book.meta as Record<string, unknown>),
    bookId: `urn:uuid:${randomUUID()}`,
    title,
    author: 'Author',
    language: 'en',
  };
  book.images = [];
  book.fonts = [];
  book.sections = chapters.map((c, idx) => ({
    id: c.id,
    kind: 'body',
    type: 'chapter',
    title: c.title,
    subtitle: '',
    number: String(idx + 1),
    content: c.content,
    dropCap: false,
    smallCaps: false,
    included: true,
    plateId: null,
    plateAlt: '',
  }));
  return book;
}

function twoChapterBookDoc(title = 'Round 5 Novel') {
  return makeBookDoc(title, [
    { id: 'ch-1', title: 'Chapter 1', content: 'Opening chapter prose.' },
    { id: 'ch-2', title: 'Chapter 2', content: 'Second chapter prose.' },
  ]);
}

function makeWsMessageWaiter(ws: WebSocket) {
  const queue: Array<Record<string, unknown>> = [];
  const waiters: Array<{
    pred: (m: Record<string, unknown>) => boolean;
    resolve: (m: Record<string, unknown>) => void;
    reject: (err: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }> = [];

  ws.on('message', (raw) => {
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(raw.toString('utf8')) as Record<string, unknown>;
    } catch {
      return;
    }
    for (let i = 0; i < waiters.length; i++) {
      if (waiters[i]!.pred(parsed)) {
        const w = waiters.splice(i, 1)[0]!;
        clearTimeout(w.timer);
        w.resolve(parsed);
        return;
      }
    }
    queue.push(parsed);
  });

  return {
    waitFor(pred: (m: Record<string, unknown>) => boolean, label: string, timeoutMs = 4000) {
      for (let i = 0; i < queue.length; i++) {
        if (pred(queue[i]!)) {
          return Promise.resolve(queue.splice(i, 1)[0]!);
        }
      }
      return new Promise<Record<string, unknown>>((resolve, reject) => {
        const timer = setTimeout(() => {
          const idx = waiters.findIndex((w) => w.resolve === resolve);
          if (idx >= 0) waiters.splice(idx, 1);
          reject(new Error(`Timed out waiting for WS message: ${label}`));
        }, timeoutMs);
        waiters.push({ pred, resolve, reject, timer });
      });
    },
  };
}

function makeUpdateInsertingText(baseState: Uint8Array, text: string): Uint8Array {
  const d = new Y.Doc();
  if (baseState.byteLength > 0) Y.applyUpdate(d, baseState);
  let captured = new Uint8Array();
  d.once('update', (u: Uint8Array) => {
    captured = u;
  });
  d.transact(() => {
    const frag = d.getXmlFragment('body');
    if (frag.length > 0 && frag.get(0) instanceof Y.XmlElement) {
      const p = frag.get(0) as Y.XmlElement;
      if (p.length > 0 && p.get(0) instanceof Y.XmlText) {
        (p.get(0) as Y.XmlText).insert(0, text);
        return;
      }
    }
    const p = new Y.XmlElement('paragraph');
    const t = new Y.XmlText();
    t.insert(0, text);
    p.insert(0, [t]);
    frag.insert(0, [p]);
  });
  return captured;
}

async function createFullAppEnv(opts?: {
  agoraOverrides?: Partial<AgoraConfig>;
  wrapDb?: (db: Db) => Db;
}) {
  const rawDb = await createTestDb();
  const db = opts?.wrapDb ? opts.wrapDb(rawDb) : rawDb;
  const billing: BillingProvider = {
    configured: false,
    checkoutUrl: async () => '',
    portalUrl: async () => '',
    verifyWebhook: () => {
      throw new Error('unused');
    },
  };
  const cfg = testConfig({
    appBaseUrl: 'https://beuk.studio',
    billingEnabled: false,
    agora: {
      ...DEFAULT_AGORA_CONFIG,
      enabled: true,
      allowlist: [],
      appBaseUrl: 'https://beuk.studio',
      storeDebounceMs: 25,
      ...(opts?.agoraOverrides ?? {}),
    },
  });
  const app = buildApp({ db, config: cfg, billing });
  const hub = app.locals.agoraHub as AgoraHub;
  const server: Server = await new Promise((resolve) => {
    const s = http.createServer(app).listen(0, '127.0.0.1', () => resolve(s));
  });
  const attached = attachAgoraWebSocket(server, hub);
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('bind failed');
  const base = `http://127.0.0.1:${addr.port}`;
  const wsUrl = `ws://127.0.0.1:${addr.port}/agora/ws`;

  async function makeUser(email: string): Promise<TestUser> {
    const ins = await db.query<{ id: string }>(
      `insert into users (email, password_hash) values ($1, $2) returning id`,
      [email, 'not-a-real-hash'],
    );
    const id = ins.rows[0]!.id;
    const sess = await createSession(db, id, 7, 'Test Browser');
    return { id, email, token: sess.token, cookie: `${SESSION_COOKIE}=${sess.token}` };
  }

  async function seedManuscript(userId: string, doc: Record<string, unknown>) {
    const ins = await db.query<{ id: string; revision: number }>(
      `insert into manuscripts (user_id, title, doc) values ($1, $2, $3) returning id, revision`,
      [userId, String(doc.title ?? 'Untitled'), JSON.stringify(doc)],
    );
    return ins.rows[0]!;
  }

  async function api(
    method: string,
    urlPath: string,
    cookie: string,
    body?: unknown,
    extraHeaders?: Record<string, string>,
  ) {
    const headers: Record<string, string> = { cookie, ...(extraHeaders ?? {}) };
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(`${base}${urlPath}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
      parsed = { raw: text };
    }
    return { status: res.status, body: parsed, headers: res.headers };
  }

  async function close() {
    attached.close();
    await hub.shutdown();
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  return { db, hub, base, wsUrl, makeUser, seedManuscript, api, close };
}

// ---------------------------------------------------------------------------
// Ask 1a: Role change drops cached bookAuth so a demoted co-author cannot write
// a chapter opened on the SAME socket after demotion.
// ---------------------------------------------------------------------------
test('R5-Ask1a: co-author demoted to viewer cannot write a newly opened chapter on the same socket', async () => {
  const env = await createFullAppEnv();
  try {
    const owner = await env.makeUser('r5-1a-owner@example.com');
    const co = await env.makeUser('r5-1a-co@example.com');
    const ms = await env.seedManuscript(owner.id, twoChapterBookDoc('Role Change Novel'));

    const started = await env.api('POST', `/api/agora/books/${ms.id}/start`, owner.cookie, undefined, {
      'If-Match': `"${ms.revision}"`,
    });
    assert.equal(started.status, 201);
    const bookId = String(started.body.agoraBookId);

    const inv = await env.api('POST', `/api/agora/books/${bookId}/invites`, owner.cookie, {
      email: co.email,
      role: 'co_author',
    });
    assert.equal((await env.api('POST', `/api/agora/invites/${inv.body.token}/accept`, co.cookie)).status, 200);

    const spineDoc = await env.hub.loadDocument(spineDocName(bookId));
    const keys = sectionKeys(spineDoc);
    assert.ok(keys.length >= 2);
    const ch1DocName = sectionDocName(bookId, keys[0]!);
    const ch2DocName = sectionDocName(bookId, keys[1]!);

    // Co-author opens a single WebSocket and syncs spine + chapter 1 (NOT chapter 2).
    const ws = new WebSocket(env.wsUrl, {
      headers: { origin: 'https://beuk.studio', cookie: co.cookie },
    });
    const waiter = makeWsMessageWaiter(ws);
    await new Promise<void>((resolve, reject) => {
      ws.once('open', () => resolve());
      ws.once('error', reject);
    });

    const emptySv = Buffer.from(Y.encodeStateVector(new Y.Doc())).toString('base64');
    ws.send(JSON.stringify({ type: 'sync_step_1', documentName: spineDocName(bookId), payload: emptySv }));
    await waiter.waitFor((m) => m.type === 'status' && m.documentName === spineDocName(bookId), 'spine status');

    ws.send(JSON.stringify({ type: 'sync_step_1', documentName: ch1DocName, payload: emptySv }));
    const ch1Status = await waiter.waitFor((m) => m.type === 'status' && m.documentName === ch1DocName, 'ch1 status');
    assert.equal(ch1Status.readOnly, false);

    // Owner demotes co-author -> viewer.
    const patch = await env.api('PATCH', `/api/agora/books/${bookId}/members/${co.id}`, owner.cookie, {
      role: 'viewer',
    });
    assert.equal(patch.status, 200);

    // Now on the SAME socket, demoted member opens chapter 2 for the first time and tries to write!
    ws.send(JSON.stringify({ type: 'sync_step_1', documentName: ch2DocName, payload: emptySv }));
    const ch2Status = await waiter.waitFor((m) => m.type === 'status' && m.documentName === ch2DocName, 'ch2 status');
    assert.equal(ch2Status.readOnly, true, 'newly opened chapter 2 must be readOnly after demotion');

    const ch2Doc = await env.hub.loadDocument(ch2DocName);
    const forged = makeUpdateInsertingText(Y.encodeStateAsUpdate(ch2Doc), 'DEMOTED_WRITE ');
    ws.send(
      JSON.stringify({
        type: 'update',
        documentName: ch2DocName,
        payload: Buffer.from(forged).toString('base64'),
        seq: 42,
      }),
    );
    const reply = await waiter.waitFor(
      (m) => (m.type === 'error' || m.type === 'stored') && m.documentName === ch2DocName && m.seq === 42,
      'ch2 write reply',
    );
    assert.equal(reply.type, 'error', 'demoted co-author write to chapter 2 must be refused');
    assert.equal(reply.code, 'write_refused');
    assert.doesNotMatch(fragmentText(ch2Doc.getXmlFragment('body')), /DEMOTED_WRITE/);
    ws.close();
  } finally {
    await env.close();
  }
});

// ---------------------------------------------------------------------------
// Ask 1b: In-flight auth race — hold an auth DB check open, demote the member
// while it is in flight, release it, then assert the next chapter write is refused.
// ---------------------------------------------------------------------------
test('R5-Ask1b: in-flight auth settling after role demotion must not poison cache for next chapter', async () => {
  let holdMembershipRead = false;
  let releaseMembershipRead: (() => void) | null = null;
  let membershipReadEntered!: () => void;
  const membershipReadStarted = new Promise<void>((r) => {
    membershipReadEntered = r;
  });

  const env = await createFullAppEnv({
    wrapDb(rawDb) {
      return new Proxy(rawDb, {
        get(target, prop, receiver) {
          if (prop === 'query') {
            return async (sql: string, params?: unknown[]) => {
              const res = await target.query(sql, params);
              if (
                holdMembershipRead &&
                typeof sql === 'string' &&
                sql.includes('from agora_members am') &&
                sql.includes('where am.book_id = $1 and am.user_id = $2')
              ) {
                holdMembershipRead = false;
                membershipReadEntered();
                await new Promise<void>((resolve) => {
                  releaseMembershipRead = resolve;
                });
              }
              return res;
            };
          }
          return Reflect.get(target, prop, receiver);
        },
      });
    },
  });

  try {
    const owner = await env.makeUser('r5-1b-owner@example.com');
    const co = await env.makeUser('r5-1b-co@example.com');
    const ms = await env.seedManuscript(owner.id, twoChapterBookDoc('In-Flight Race Novel'));

    const started = await env.api('POST', `/api/agora/books/${ms.id}/start`, owner.cookie, undefined, {
      'If-Match': `"${ms.revision}"`,
    });
    const bookId = String(started.body.agoraBookId);

    const inv = await env.api('POST', `/api/agora/books/${bookId}/invites`, owner.cookie, {
      email: co.email,
      role: 'co_author',
    });
    assert.equal((await env.api('POST', `/api/agora/invites/${inv.body.token}/accept`, co.cookie)).status, 200);

    const spineDoc = await env.hub.loadDocument(spineDocName(bookId));
    const keys = sectionKeys(spineDoc);
    const ch1DocName = sectionDocName(bookId, keys[0]!);
    const ch2DocName = sectionDocName(bookId, keys[1]!);

    const ws = new WebSocket(env.wsUrl, {
      headers: { origin: 'https://beuk.studio', cookie: co.cookie },
    });
    const waiter = makeWsMessageWaiter(ws);
    await new Promise<void>((resolve, reject) => {
      ws.once('open', () => resolve());
      ws.once('error', reject);
    });

    // Hold the member's FIRST book auth check right after the DB returned `co_author`.
    holdMembershipRead = true;
    const emptySv = Buffer.from(Y.encodeStateVector(new Y.Doc())).toString('base64');
    ws.send(JSON.stringify({ type: 'sync_step_1', documentName: ch1DocName, payload: emptySv }));
    await Promise.race([
      membershipReadStarted,
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Timed out waiting for membership read')), 4000)),
    ]);

    // While that auth check is paused mid-flight, owner demotes co -> viewer!
    const patch = await env.api('PATCH', `/api/agora/books/${bookId}/members/${co.id}`, owner.cookie, {
      role: 'viewer',
    });
    assert.equal(patch.status, 200);

    // Release the held in-flight auth check.
    releaseMembershipRead!();
    await waiter.waitFor((m) => m.type === 'status' && m.documentName === ch1DocName, 'ch1 status after release');

    // Now open chapter 2 on the same socket and attempt a write -> MUST be refused!
    ws.send(JSON.stringify({ type: 'sync_step_1', documentName: ch2DocName, payload: emptySv }));
    const ch2Status = await waiter.waitFor((m) => m.type === 'status' && m.documentName === ch2DocName, 'ch2 status');
    assert.equal(ch2Status.readOnly, true, 'stale in-flight auth must not make chapter 2 writable');

    const ch2Doc = await env.hub.loadDocument(ch2DocName);
    const forged = makeUpdateInsertingText(Y.encodeStateAsUpdate(ch2Doc), 'RACE_WRITE ');
    ws.send(
      JSON.stringify({
        type: 'update',
        documentName: ch2DocName,
        payload: Buffer.from(forged).toString('base64'),
        seq: 77,
      }),
    );
    const reply = await waiter.waitFor(
      (m) => (m.type === 'error' || m.type === 'stored') && m.documentName === ch2DocName && m.seq === 77,
      'ch2 write reply',
    );
    assert.equal(reply.type, 'error', 'chapter 2 write after in-flight demotion race must be refused');
    assert.equal(reply.code, 'write_refused');
    assert.doesNotMatch(fragmentText(ch2Doc.getXmlFragment('body')), /RACE_WRITE/);
    ws.close();
  } finally {
    await env.close();
  }
});

// ---------------------------------------------------------------------------
// Ask 2: Sign-out mid-socket — signing out closes the user's open Agora socket
// and stops a new chapter opening on the old socket.
// ---------------------------------------------------------------------------
test('R5-Ask2: signing out mid-socket closes Agora socket and stops opening a new chapter', async () => {
  const env = await createFullAppEnv();
  try {
    const owner = await env.makeUser('r5-2-owner@example.com');
    const ms = await env.seedManuscript(owner.id, twoChapterBookDoc('Sign Out Novel'));
    const started = await env.api('POST', `/api/agora/books/${ms.id}/start`, owner.cookie, undefined, {
      'If-Match': `"${ms.revision}"`,
    });
    const bookId = String(started.body.agoraBookId);
    const spineDoc = await env.hub.loadDocument(spineDocName(bookId));
    const keys = sectionKeys(spineDoc);
    const ch1DocName = sectionDocName(bookId, keys[0]!);

    const ws = new WebSocket(env.wsUrl, {
      headers: { origin: 'https://beuk.studio', cookie: owner.cookie },
    });
    const waiter = makeWsMessageWaiter(ws);
    await new Promise<void>((resolve, reject) => {
      ws.once('open', () => resolve());
      ws.once('error', reject);
    });

    const emptySv = Buffer.from(Y.encodeStateVector(new Y.Doc())).toString('base64');
    ws.send(JSON.stringify({ type: 'sync_step_1', documentName: spineDocName(bookId), payload: emptySv }));
    await waiter.waitFor((m) => m.type === 'status' && m.documentName === spineDocName(bookId), 'spine status');

    let closedCode: number | null = null;
    const closedPromise = new Promise<number>((resolve) => {
      ws.once('close', (code) => {
        closedCode = code;
        resolve(code);
      });
    });

    // Sign out via POST /api/auth/logout.
    const logout = await env.api('POST', '/api/auth/logout', owner.cookie);
    assert.equal(logout.status, 204);

    // Wait briefly to see if the socket was closed (or if still open, try opening ch1).
    const race = await Promise.race([
      closedPromise.then((code) => ({ closed: true as const, code })),
      new Promise<{ closed: false }>((r) => setTimeout(() => r({ closed: false }), 250)),
    ]);

    if (!race.closed) {
      // Attempt to open ch1 on the old socket — must be refused, never synced!
      ws.send(JSON.stringify({ type: 'sync_step_1', documentName: ch1DocName, payload: emptySv }));
      const msg = await waiter.waitFor(
        (m) => m.documentName === ch1DocName && (m.type === 'sync_step_2' || m.type === 'error'),
        'ch1 response after logout',
      );
      assert.equal(msg.type, 'error', 'signed-out socket must not sync a new chapter');
      ws.close();
    } else {
      assert.ok(closedCode !== null, 'socket closed on sign-out');
      assert.notEqual(ws.readyState, WebSocket.OPEN);
    }
  } finally {
    await env.close();
  }
});

// ---------------------------------------------------------------------------
// Ask 3: 300-chapter book with an unsynced edit in every chapter reconnects
// on ONE socket with 0 closes and every edit stored in Postgres.
// ---------------------------------------------------------------------------
test('R5-Ask3: 300-chapter book with an unsynced edit per chapter reconnects on one socket with 0 closes', async () => {
  const { AgoraSyncController } = await import('../../studio/src/agora/transport.ts');
  const { attachBody, bodyDoc } = await import('../../src/book/editor/index.js');
  const env = await createFullAppEnv();
  let ctrl: InstanceType<typeof AgoraSyncController> | null = null;
  const openSockets: WebSocket[] = [];
  const reconnectCloseCodes: number[] = [];

  try {
    const owner = await env.makeUser('r5-3-owner@example.com');
    const chapters = Array.from({ length: 300 }, (_, i) => ({
      id: `ch-${i + 1}`,
      title: `Chapter ${i + 1}`,
      content: `Base text ${i}.`,
    }));
    const ms = await env.seedManuscript(owner.id, makeBookDoc('Three Hundred Chapters', chapters));
    const started = await env.api('POST', `/api/agora/books/${ms.id}/start`, owner.cookie, undefined, {
      'If-Match': `"${ms.revision}"`,
    });
    assert.equal(started.status, 201);
    const bookId = String(started.body.agoraBookId);

    const storeMap = new Map<string, string>();
    const storage = {
      getItem: (k: string) => storeMap.get(k) ?? null,
      setItem: (k: string, v: string) => { storeMap.set(k, v); },
      removeItem: (k: string) => { storeMap.delete(k); },
    };

    let trackReconnectCloses = false;
    const socketFactory = (url: string) => {
      const ws = new WebSocket(url, {
        headers: { origin: 'https://beuk.studio', cookie: owner.cookie },
      });
      openSockets.push(ws);
      const adapter: {
        readyState: number;
        send: (data: string) => void;
        close: (code?: number, reason?: string) => void;
        onopen: (() => void) | null;
        onmessage: ((ev: { data: string }) => void) | null;
        onclose: ((ev: { code: number; reason: string }) => void) | null;
        onerror: (() => void) | null;
      } = {
        get readyState() { return ws.readyState; },
        send: (data: string) => ws.send(data),
        close: (code?: number, reason?: string) => ws.close(code, reason),
        onopen: null,
        onmessage: null,
        onclose: null,
        onerror: null,
      };
      ws.on('open', () => adapter.onopen?.());
      ws.on('message', (raw) => adapter.onmessage?.({ data: raw.toString('utf8') }));
      ws.on('close', (code, reason) => {
        if (trackReconnectCloses) reconnectCloseCodes.push(code);
        adapter.onclose?.({ code, reason: reason.toString('utf8') });
      });
      ws.on('error', () => adapter.onerror?.());
      return adapter;
    };

    const spine = new Y.Doc();
    ctrl = new AgoraSyncController({
      agoraBookId: bookId,
      spine,
      selfUserId: owner.id,
      selfName: 'Owner',
      selfRole: 'owner',
      readOnly: false,
      wsUrl: env.wsUrl,
      socketFactory,
      persistLocal: false,
      storage,
    });
    ctrl.start();

    // Wait for initial spine hydration + all 300 body sections attached.
    const waitFor = async (pred: () => boolean, label: string, timeoutMs = 10_000) => {
      const start = Date.now();
      while (Date.now() - start < timeoutMs) {
        if (pred()) return;
        await new Promise((r) => setTimeout(r, 25));
      }
      throw new Error(`Timed out waiting for: ${label}`);
    };

    await waitFor(() => sectionKeys(spine).length >= 300, '300 sections hydrated on spine', 10_000);
    // Find the 300 chapter keys (those whose body includes "Base text ").
    await waitFor(() => {
      let hydrated = 0;
      for (const k of sectionKeys(spine)) {
        const bd = bodyDoc(spine, k);
        if (bd && fragmentText(bd.getXmlFragment('body')).includes('Base text ')) hydrated++;
      }
      return hydrated >= 300;
    }, 'all 300 chapter bodies hydrated', 12_000);

    // Drop the socket cleanly to simulate offline, then edit EVERY ONE of the 300 chapters!
    const firstWs = openSockets[0]!;
    firstWs.terminate();
    await waitFor(() => firstWs.readyState === WebSocket.CLOSED, 'initial socket closed', 3000);

    const chapterKeys: string[] = [];
    for (const k of sectionKeys(spine)) {
      const bd = bodyDoc(spine, k) ?? attachBody(spine, k);
      const txt = fragmentText(bd.getXmlFragment('body'));
      if (txt.includes('Base text ')) {
        const idx = chapterKeys.length;
        chapterKeys.push(k);
        bd.transact(() => {
          const frag = bd.getXmlFragment('body');
          const p = frag.get(0) as Y.XmlElement;
          const t = p.get(0) as Y.XmlText;
          t.insert(t.length, ` EDIT_${idx}`);
        });
      }
    }
    assert.equal(chapterKeys.length, 300);
    assert.ok(ctrl.getUnsyncedCount() >= 300, 'at least 300 unsynced edits queued');

    // Reconnect on ONE socket: must suffer 0 closes (no 4408!) and flush all 300 edits!
    trackReconnectCloses = true;
    const beforeSocketCount = openSockets.length;
    ctrl.connect();

    await waitFor(
      () => ctrl!.getUnsyncedCount() === 0 || reconnectCloseCodes.length > 0,
      'all 300 edits acked on reconnect',
      15_000,
    );
    assert.deepEqual(reconnectCloseCodes, [], `reconnect socket must not close (got codes ${JSON.stringify(reconnectCloseCodes)})`);
    assert.equal(openSockets.length, beforeSocketCount + 1, 'reconnect must complete on ONE socket');
    assert.equal(ctrl.getUnsyncedCount(), 0, 'all 300 edits acknowledged');

    // Verify all 300 edits are persisted in Postgres (`agora_docs`).
    const rows = await env.db.query<{ doc_name: string; state: Buffer }>(
      `select doc_name, state from agora_docs where book_id = $1`,
      [bookId],
    );
    const byName = new Map(rows.rows.map((r) => [r.doc_name, r.state]));
    for (let i = 0; i < chapterKeys.length; i++) {
      const state = byName.get(sectionDocName(bookId, chapterKeys[i]!));
      assert.ok(state, `chapter ${i} persisted in agora_docs`);
      const checkDoc = new Y.Doc();
      Y.applyUpdate(checkDoc, new Uint8Array(state!));
      assert.ok(
        fragmentText(checkDoc.getXmlFragment('body')).includes(`EDIT_${i}`),
        `chapter ${i} stored EDIT_${i}`,
      );
      checkDoc.destroy();
    }
  } finally {
    await ctrl?.destroy();
    for (const s of openSockets) {
      try { s.terminate(); } catch { /* ignore */ }
    }
    await env.close();
  }
});

// ---------------------------------------------------------------------------
// Ask 4: Fix 2's three open leads — no destroy of live Y.Doc on cap rejection,
// no wasted full-doc pre-encode on normal path, and neutral spine/chapter wording.
// ---------------------------------------------------------------------------
test('R5-Ask4: cap rejection preserves live Y.Doc instance and docTooLarge wording covers spine or chapter', async () => {
  const { agoraT } = await import('../../src/agora/strings.js');
  const { MAX_AGORA_DOC_STATE_BYTES } = await import('../../src/agora/storage.js');

  // 4c: wording must not say "This chapter is too large" since the spine can hit the cap too.
  for (const key of ['agora.docTooLargeOne', 'agora.docTooLarge', 'agora.error.docTooLarge']) {
    const text = agoraT(key, { n: 2 }, 'en');
    assert.doesNotMatch(text, /^This chapter is too large/i, `${key} should cover spine or chapter, got: ${text}`);
  }

  // 4b: rejecting an oversized update must NOT destroy or swap the live Y.Doc instance.
  const env = await createFullAppEnv();
  try {
    const owner = await env.makeUser('r5-4-owner@example.com');
    const ms = await env.seedManuscript(owner.id, twoChapterBookDoc('Cap Probe Novel'));
    const started = await env.api('POST', `/api/agora/books/${ms.id}/start`, owner.cookie, undefined, {
      'If-Match': `"${ms.revision}"`,
    });
    const bookId = String(started.body.agoraBookId);
    const spineDoc = await env.hub.loadDocument(spineDocName(bookId));
    const ch1DocName = sectionDocName(bookId, sectionKeys(spineDoc)[0]!);

    const liveDoc = await env.hub.loadDocument(ch1DocName);
    let wasDestroyed = false;
    liveDoc.on('destroy', () => { wasDestroyed = true; });

    const conn = env.hub.registerConnection({ id: owner.id, email: owner.email }, { close: () => {} });
    await env.hub.authenticateDocument(
      { headers: { origin: 'https://beuk.studio', cookie: owner.cookie } } as http.IncomingMessage,
      ch1DocName,
      conn,
    );

    // Grow doc to ~3 MiB cleanly first (under 5 MiB cap), then push a ~2.5 MiB update that exceeds 5 MiB.
    const chunkA = makeUpdateInsertingText(Y.encodeStateAsUpdate(liveDoc), 'A'.repeat(3 * 1024 * 1024));
    const resA = await env.hub.handleClientUpdate(conn, ch1DocName, chunkA, { flushImmediately: true });
    assert.equal(resA.accepted, true, '3 MiB update within 5 MiB cap should succeed');

    const chunkB = makeUpdateInsertingText(
      Y.encodeStateAsUpdate(liveDoc),
      'B'.repeat(MAX_AGORA_DOC_STATE_BYTES - 2_500_000),
    );
    const resB = await env.hub.handleClientUpdate(conn, ch1DocName, chunkB, { flushImmediately: true });
    assert.equal(resB.accepted, false);
    assert.equal(resB.code, 'doc_too_large');
    assert.equal(wasDestroyed, false, 'live Y.Doc must NOT be destroyed on cap rejection');
    assert.equal(await env.hub.loadDocument(ch1DocName), liveDoc, 'live Y.Doc instance must remain unchanged');
  } finally {
    await env.close();
  }
});

// ---------------------------------------------------------------------------
// Ask 5: navigator.onLine is a hint only — never refuse connect() or report
// socket closed solely because navigator.onLine === false.
// ---------------------------------------------------------------------------
test('R5-Ask5: AgoraSyncController connects and syncs edits when navigator.onLine is false but server is reachable', async () => {
  const { AgoraSyncController } = await import('../../studio/src/agora/transport.ts');
  const { bodyDoc } = await import('../../src/book/editor/index.js');
  const env = await createFullAppEnv();
  let ctrl: InstanceType<typeof AgoraSyncController> | null = null;
  const openSockets: WebSocket[] = [];
  const origNavigatorDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

  try {
    Object.defineProperty(globalThis, 'navigator', {
      value: { onLine: false },
      configurable: true,
      writable: true,
    });

    const owner = await env.makeUser('r5-5-owner@example.com');
    const ms = await env.seedManuscript(owner.id, twoChapterBookDoc('Offline Hint Novel'));
    const started = await env.api('POST', `/api/agora/books/${ms.id}/start`, owner.cookie, undefined, {
      'If-Match': `"${ms.revision}"`,
    });
    assert.equal(started.status, 201);
    const bookId = String(started.body.agoraBookId);

    const storeMap = new Map<string, string>();
    const storage = {
      getItem: (k: string) => storeMap.get(k) ?? null,
      setItem: (k: string, v: string) => { storeMap.set(k, v); },
      removeItem: (k: string) => { storeMap.delete(k); },
    };

    const socketFactory = (url: string) => {
      const ws = new WebSocket(url, {
        headers: { origin: 'https://beuk.studio', cookie: owner.cookie },
      });
      openSockets.push(ws);
      const adapter: {
        readyState: number;
        send: (data: string) => void;
        close: (code?: number, reason?: string) => void;
        onopen: (() => void) | null;
        onmessage: ((ev: { data: string }) => void) | null;
        onclose: ((ev: { code: number; reason: string }) => void) | null;
        onerror: (() => void) | null;
      } = {
        get readyState() { return ws.readyState; },
        send: (data: string) => ws.send(data),
        close: (code?: number, reason?: string) => ws.close(code, reason),
        onopen: null,
        onmessage: null,
        onclose: null,
        onerror: null,
      };
      ws.on('open', () => adapter.onopen?.());
      ws.on('message', (raw) => adapter.onmessage?.({ data: raw.toString('utf8') }));
      ws.on('close', (code, reason) => adapter.onclose?.({ code, reason: reason.toString('utf8') }));
      ws.on('error', () => adapter.onerror?.());
      return adapter;
    };

    const spine = new Y.Doc();
    ctrl = new AgoraSyncController({
      agoraBookId: bookId,
      spine,
      selfUserId: owner.id,
      selfName: 'Owner',
      selfRole: 'owner',
      readOnly: false,
      wsUrl: env.wsUrl,
      socketFactory,
      persistLocal: false,
      storage,
    });
    ctrl.start();

    const waitFor = async (pred: () => boolean, label: string, timeoutMs = 4000) => {
      const start = Date.now();
      while (Date.now() - start < timeoutMs) {
        if (pred()) return;
        await new Promise((r) => setTimeout(r, 25));
      }
      throw new Error(`Timed out waiting for: ${label}`);
    };

    await waitFor(() => sectionKeys(spine).length >= 2, 'spine hydrated while navigator.onLine === false');
    let ch1Key: string | null = null;
    await waitFor(() => {
      for (const k of sectionKeys(spine)) {
        const bd = bodyDoc(spine, k);
        if (bd && fragmentText(bd.getXmlFragment('body')).includes('Opening chapter prose.')) {
          ch1Key = k;
          return true;
        }
      }
      return false;
    }, 'chapter 1 body hydrated while navigator.onLine === false');

    const ch1Doc = bodyDoc(spine, ch1Key!)!;
    ch1Doc.transact(() => {
      const p = ch1Doc.getXmlFragment('body').get(0) as Y.XmlElement;
      const t = p.get(0) as Y.XmlText;
      t.insert(t.length, ' — synced despite navigator.onLine=false');
    });

    await waitFor(() => ctrl!.getUnsyncedCount() === 0, 'edit acked while navigator.onLine === false');

    // Confirm edit reached Postgres.
    const row = await env.db.query<{ state: Buffer }>(
      `select state from agora_docs where book_id = $1 and doc_name = $2`,
      [bookId, sectionDocName(bookId, ch1Key!)],
    );
    assert.equal(row.rows.length, 1);
    const persisted = new Y.Doc();
    Y.applyUpdate(persisted, new Uint8Array(row.rows[0]!.state));
    assert.ok(fragmentText(persisted.getXmlFragment('body')).includes('synced despite navigator.onLine=false'));
    persisted.destroy();
  } finally {
    if (origNavigatorDesc) {
      Object.defineProperty(globalThis, 'navigator', origNavigatorDesc);
    } else {
      delete (globalThis as { navigator?: unknown }).navigator;
    }
    await ctrl?.destroy();
    for (const s of openSockets) {
      try { s.terminate(); } catch { /* ignore */ }
    }
    await env.close();
  }
});

// ---------------------------------------------------------------------------
// Ask 6: Revert Round 4 change to GET /api/manuscripts/:id (owner-only) and
// serve circle reads via dedicated /api/agora/books/:bookId/manuscript route.
// ---------------------------------------------------------------------------
test('R5-Ask6: /api/manuscripts/:id is strictly owner-only while /api/agora/books/:bookId/manuscript serves circle members', async () => {
  const env = await createFullAppEnv();
  try {
    const owner = await env.makeUser('r5-6-owner@example.com');
    const coAuthor = await env.makeUser('r5-6-co@example.com');
    const viewer = await env.makeUser('r5-6-viewer@example.com');
    const outsider = await env.makeUser('r5-6-outsider@example.com');

    const ms = await env.seedManuscript(owner.id, twoChapterBookDoc('Dedicated Read Route Novel'));
    const started = await env.api('POST', `/api/agora/books/${ms.id}/start`, owner.cookie, undefined, {
      'If-Match': `"${ms.revision}"`,
    });
    assert.equal(started.status, 201);
    const bookId = String(started.body.agoraBookId);

    const invCo = await env.api('POST', `/api/agora/books/${bookId}/invites`, owner.cookie, {
      email: coAuthor.email,
      role: 'co_author',
    });
    await env.api('POST', `/api/agora/invites/${invCo.body.token}/accept`, coAuthor.cookie);

    const invView = await env.api('POST', `/api/agora/books/${bookId}/invites`, owner.cookie, {
      email: viewer.email,
      role: 'viewer',
    });
    await env.api('POST', `/api/agora/invites/${invView.body.token}/accept`, viewer.cookie);

    // Owner still reads /api/manuscripts/:id.
    const ownerMs = await env.api('GET', `/api/manuscripts/${ms.id}`, owner.cookie);
    assert.equal(ownerMs.status, 200);

    // Non-owner circle members MUST get 404 on /api/manuscripts/:id (Round 4 change reverted).
    const coMs = await env.api('GET', `/api/manuscripts/${ms.id}`, coAuthor.cookie);
    assert.equal(coMs.status, 404, 'co-author must NOT read owner manuscript via /api/manuscripts/:id');
    const viewerMs = await env.api('GET', `/api/manuscripts/${ms.id}`, viewer.cookie);
    assert.equal(viewerMs.status, 404, 'viewer must NOT read owner manuscript via /api/manuscripts/:id');

    // Dedicated Agora book-read route serves active circle members.
    const coAgora = await env.api('GET', `/api/agora/books/${bookId}/manuscript`, coAuthor.cookie);
    assert.equal(coAgora.status, 200, 'co-author must read shared book via /api/agora/books/:bookId/manuscript');
    assert.equal((coAgora.body.manuscript as { id: string }).id, ms.id);
    assert.equal(
      ((coAgora.body.manuscript as { doc: { meta: { title: string } } }).doc.meta.title),
      'Dedicated Read Route Novel',
    );

    const viewerAgora = await env.api('GET', `/api/agora/books/${bookId}/manuscript`, viewer.cookie);
    assert.equal(viewerAgora.status, 200, 'viewer must read shared book via /api/agora/books/:bookId/manuscript');

    // Dedicated lookup by manuscriptId for Studio ?book=<msId> opens.
    const coByMs = await env.api('GET', `/api/agora/manuscripts/${ms.id}`, coAuthor.cookie);
    assert.equal(coByMs.status, 200, 'co-author must read shared book via /api/agora/manuscripts/:manuscriptId');
    assert.equal((coByMs.body.manuscript as { id: string }).id, ms.id);

    // Outsiders are refused on both Agora read routes.
    const outAgora = await env.api('GET', `/api/agora/books/${bookId}/manuscript`, outsider.cookie);
    assert.equal(outAgora.status, 403, 'outsider must be refused on /api/agora/books/:bookId/manuscript');
    const outByMs = await env.api('GET', `/api/agora/manuscripts/${ms.id}`, outsider.cookie);
    assert.equal(outByMs.status, 404, 'outsider must not discover manuscript via /api/agora/manuscripts/:manuscriptId');
  } finally {
    await env.close();
  }
});

// ---------------------------------------------------------------------------
// Ask 7.1: Reviewer role is read-only on WebSocket Yjs writes, yet can post
// comments through server-validated REST routes with server-stamped identity.
// ---------------------------------------------------------------------------
test('R5-Ask7.1: reviewer Yjs WS update is refused while REST comment is stored with server-stamped identity', async () => {
  const env = await createFullAppEnv();
  let ws: WebSocket | null = null;
  try {
    const owner = await env.makeUser('r5-71-owner@example.com');
    const reviewer = await env.makeUser('r5-71-reviewer@example.com');
    const ms = await env.seedManuscript(owner.id, twoChapterBookDoc('Reviewer Critique Novel'));
    const started = await env.api('POST', `/api/agora/books/${ms.id}/start`, owner.cookie, undefined, {
      'If-Match': `"${ms.revision}"`,
    });
    const bookId = String(started.body.agoraBookId);

    const inv = await env.api('POST', `/api/agora/books/${bookId}/invites`, owner.cookie, {
      email: reviewer.email,
      role: 'reviewer',
    });
    assert.equal(inv.status, 201, `inviting reviewer must succeed, got ${inv.status}: ${JSON.stringify(inv.body)}`);
    const acc = await env.api('POST', `/api/agora/invites/${inv.body.token}/accept`, reviewer.cookie);
    assert.equal(acc.status, 200);
    assert.equal(acc.body.role, 'reviewer');

    const spineDoc = await env.hub.loadDocument(spineDocName(bookId));
    const keys = sectionKeys(spineDoc);
    const ch1Key = keys[0]!;
    const ch1DocName = sectionDocName(bookId, ch1Key);

    // 1. WebSocket prose write by reviewer MUST be refused (read_only).
    ws = new WebSocket(env.wsUrl, {
      headers: { origin: 'https://beuk.studio', cookie: reviewer.cookie },
    });
    const waiter = makeWsMessageWaiter(ws);
    await new Promise<void>((resolve, reject) => {
      ws!.once('open', () => resolve());
      ws!.once('error', reject);
    });
    const emptySv = Buffer.from(Y.encodeStateVector(new Y.Doc())).toString('base64');
    ws.send(JSON.stringify({ type: 'sync_step_1', documentName: ch1DocName, payload: emptySv }));
    const status = await waiter.waitFor((m) => m.type === 'status' && m.documentName === ch1DocName, 'reviewer ch1 status');
    assert.equal(status.readOnly, true, 'reviewer WS connection must be readOnly');
    const sync2 = await waiter.waitFor((m) => m.type === 'sync_step_2' && m.documentName === ch1DocName, 'reviewer ch1 sync_step_2');

    const illegalUpdate = makeUpdateInsertingText(
      new Uint8Array(Buffer.from(String(sync2.payload), 'base64')),
      ' [ILLEGAL REVIEWER PROSE]',
    );
    ws.send(JSON.stringify({
      type: 'update',
      documentName: ch1DocName,
      payload: Buffer.from(illegalUpdate).toString('base64'),
      seq: 1,
    }));
    const errFrame = await waiter.waitFor(
      (m) => (m.type === 'error' || m.type === 'stored') && m.documentName === ch1DocName && m.seq === 1,
      'reviewer illegal update rejection',
    );
    assert.equal(errFrame.type, 'error');
    assert.equal(errFrame.code, 'write_refused', 'reviewer WS prose write must be rejected with write_refused');

    // 2. REST comment by reviewer MUST succeed and stamp reviewer's real session identity.
    const created = await env.api('POST', `/api/agora/books/${bookId}/comments`, reviewer.cookie, {
      sectionKey: ch1Key,
      body: 'Tighten the opening line here.',
      category: 'craft',
      anchor: { quote: 'Opening chapter prose.', before: '', after: '', offset: 0 },
    });
    assert.equal(created.status, 201, `reviewer comment must succeed, got ${created.status}: ${JSON.stringify(created.body)}`);
    const comment = created.body.comment as Record<string, unknown>;
    assert.equal(comment.authorId, reviewer.id);
    assert.equal(typeof comment.authorName, 'string');
    assert.ok(String(comment.authorName).length > 0);
    assert.equal(comment.body, 'Tighten the opening line here.');
  } finally {
    try { ws?.close(); } catch { /* ignore */ }
    await env.close();
  }
});

// ---------------------------------------------------------------------------
// Ask 7.2: Co-author comment with spoofed authorId/authorName is ALWAYS stored
// under the authenticated sender's identity.
// ---------------------------------------------------------------------------
test('R5-Ask7.2: co-author comment with spoofed authorId/authorName is stored under sender session identity', async () => {
  const env = await createFullAppEnv();
  try {
    const owner = await env.makeUser('r5-72-owner@example.com');
    const coAuthor = await env.makeUser('r5-72-co@example.com');
    const ms = await env.seedManuscript(owner.id, twoChapterBookDoc('Identity Spoof Novel'));
    const started = await env.api('POST', `/api/agora/books/${ms.id}/start`, owner.cookie, undefined, {
      'If-Match': `"${ms.revision}"`,
    });
    const bookId = String(started.body.agoraBookId);

    const inv = await env.api('POST', `/api/agora/books/${bookId}/invites`, owner.cookie, {
      email: coAuthor.email,
      role: 'co_author',
    });
    await env.api('POST', `/api/agora/invites/${inv.body.token}/accept`, coAuthor.cookie);

    const spineDoc = await env.hub.loadDocument(spineDocName(bookId));
    const ch1Key = sectionKeys(spineDoc)[0]!;

    const created = await env.api('POST', `/api/agora/books/${bookId}/comments`, coAuthor.cookie, {
      sectionKey: ch1Key,
      body: 'Trying to impersonate owner.',
      authorId: owner.id,
      authorName: 'Fake Owner Name',
      anchor: { quote: 'Opening', before: '', after: '', offset: 0 },
    });
    assert.equal(created.status, 201);
    const comment = created.body.comment as Record<string, unknown>;
    assert.equal(comment.authorId, coAuthor.id, 'server must stamp real sender authorId');
    assert.notEqual(comment.authorName, 'Fake Owner Name', 'server must ignore spoofed authorName');

    // Also verify replies cannot spoof identity.
    const rep = await env.api(
      'POST',
      `/api/agora/books/${bookId}/comments/${comment.id}/replies`,
      coAuthor.cookie,
      {
        body: 'Reply with spoofed identity',
        authorId: owner.id,
        authorName: 'Impostor Reply',
      },
    );
    assert.equal(rep.status, 201);
    const reply = rep.body.reply as Record<string, unknown>;
    assert.equal(reply.authorId, coAuthor.id);
    assert.notEqual(reply.authorName, 'Impostor Reply');
  } finally {
    await env.close();
  }
});

// ---------------------------------------------------------------------------
// Ask 7.3: Reviewer cannot delete another member's comment (403); owner can
// resolve anyone's comment.
// ---------------------------------------------------------------------------
test('R5-Ask7.3: reviewer cannot delete another member comment (403); owner can resolve anyone comment', async () => {
  const env = await createFullAppEnv();
  try {
    const owner = await env.makeUser('r5-73-owner@example.com');
    const coAuthor = await env.makeUser('r5-73-co@example.com');
    const reviewer = await env.makeUser('r5-73-rev@example.com');
    const ms = await env.seedManuscript(owner.id, twoChapterBookDoc('Permission Matrix Novel'));
    const started = await env.api('POST', `/api/agora/books/${ms.id}/start`, owner.cookie, undefined, {
      'If-Match': `"${ms.revision}"`,
    });
    const bookId = String(started.body.agoraBookId);

    const invCo = await env.api('POST', `/api/agora/books/${bookId}/invites`, owner.cookie, {
      email: coAuthor.email,
      role: 'co_author',
    });
    await env.api('POST', `/api/agora/invites/${invCo.body.token}/accept`, coAuthor.cookie);

    const invRev = await env.api('POST', `/api/agora/books/${bookId}/invites`, owner.cookie, {
      email: reviewer.email,
      role: 'reviewer',
    });
    await env.api('POST', `/api/agora/invites/${invRev.body.token}/accept`, reviewer.cookie);

    const spineDoc = await env.hub.loadDocument(spineDocName(bookId));
    const ch1Key = sectionKeys(spineDoc)[0]!;

    const coComment = await env.api('POST', `/api/agora/books/${bookId}/comments`, coAuthor.cookie, {
      sectionKey: ch1Key,
      body: 'Co-author note.',
      anchor: { quote: 'Opening', before: '', after: '', offset: 0 },
    });
    assert.equal(coComment.status, 201);
    const commentId = String((coComment.body.comment as { id: string }).id);

    // Reviewer cannot delete or edit co-author's comment.
    const revDel = await env.api('DELETE', `/api/agora/books/${bookId}/comments/${commentId}`, reviewer.cookie);
    assert.equal(revDel.status, 403, 'reviewer must not delete another member comment');
    const revEdit = await env.api('PATCH', `/api/agora/books/${bookId}/comments/${commentId}`, reviewer.cookie, {
      body: 'Tampered text',
    });
    assert.equal(revEdit.status, 403, 'reviewer must not edit another member comment');
    const revResolve = await env.api('PATCH', `/api/agora/books/${bookId}/comments/${commentId}`, reviewer.cookie, {
      resolved: true,
    });
    assert.equal(revResolve.status, 403, 'reviewer must not resolve another member comment');

    // Owner CAN resolve anyone's comment.
    const ownerResolve = await env.api('PATCH', `/api/agora/books/${bookId}/comments/${commentId}`, owner.cookie, {
      resolved: true,
    });
    assert.equal(ownerResolve.status, 200);
    assert.equal((ownerResolve.body.comment as { resolved: boolean }).resolved, true);
  } finally {
    await env.close();
  }
});

// ---------------------------------------------------------------------------
// Ask 7.4: Demoting reviewer to viewer immediately blocks their next comment (403).
// ---------------------------------------------------------------------------
test('R5-Ask7.4: demoting reviewer to viewer immediately blocks their next comment (403)', async () => {
  const env = await createFullAppEnv();
  try {
    const owner = await env.makeUser('r5-74-owner@example.com');
    const reviewer = await env.makeUser('r5-74-rev@example.com');
    const ms = await env.seedManuscript(owner.id, twoChapterBookDoc('Demote Reviewer Novel'));
    const started = await env.api('POST', `/api/agora/books/${ms.id}/start`, owner.cookie, undefined, {
      'If-Match': `"${ms.revision}"`,
    });
    const bookId = String(started.body.agoraBookId);

    const inv = await env.api('POST', `/api/agora/books/${bookId}/invites`, owner.cookie, {
      email: reviewer.email,
      role: 'reviewer',
    });
    await env.api('POST', `/api/agora/invites/${inv.body.token}/accept`, reviewer.cookie);

    const spineDoc = await env.hub.loadDocument(spineDocName(bookId));
    const ch1Key = sectionKeys(spineDoc)[0]!;

    const first = await env.api('POST', `/api/agora/books/${bookId}/comments`, reviewer.cookie, {
      sectionKey: ch1Key,
      body: 'Comment while still reviewer.',
      anchor: { quote: 'Opening', before: '', after: '', offset: 0 },
    });
    assert.equal(first.status, 201);

    // Owner demotes reviewer to viewer.
    const demote = await env.api('PATCH', `/api/agora/books/${bookId}/members/${reviewer.id}`, owner.cookie, {
      role: 'viewer',
    });
    assert.equal(demote.status, 200);

    // Next comment MUST be rejected immediately with 403.
    const second = await env.api('POST', `/api/agora/books/${bookId}/comments`, reviewer.cookie, {
      sectionKey: ch1Key,
      body: 'Comment after demotion to viewer.',
      anchor: { quote: 'Opening', before: '', after: '', offset: 0 },
    });
    assert.equal(second.status, 403, 'demoted viewer must be blocked from commenting immediately');
  } finally {
    await env.close();
  }
});

// ---------------------------------------------------------------------------
// Ask 7.5: In-place restore creates an automatic pre_restore checkpoint that
// restores exact pre-restore text.
// ---------------------------------------------------------------------------
test('R5-Ask7.5: in-place restore creates automatic pre_restore checkpoint that restores exact pre-restore text', async () => {
  const env = await createFullAppEnv();
  try {
    const owner = await env.makeUser('r5-75-owner@example.com');
    const ms = await env.seedManuscript(owner.id, twoChapterBookDoc('Checkpoint Restore Novel'));
    const started = await env.api('POST', `/api/agora/books/${ms.id}/start`, owner.cookie, undefined, {
      'If-Match': `"${ms.revision}"`,
    });
    const bookId = String(started.body.agoraBookId);

    // 1. Create named Checkpoint A ("Draft 1").
    const cpA = await env.api('POST', `/api/agora/books/${bookId}/snapshots`, owner.cookie, {
      kind: 'manual',
      label: 'Draft 1',
    });
    assert.equal(cpA.status, 201);
    const snapAId = String((cpA.body.snapshot as { id: string }).id);

    // 2. Edit chapter 1 live text to something distinct ("Post-Draft-1 live prose").
    const spineDoc = await env.hub.loadDocument(spineDocName(bookId));
    const ch1Key = sectionKeys(spineDoc)[0]!;
    const ch1DocName = sectionDocName(bookId, ch1Key);
    const liveCh1 = await env.hub.loadDocument(ch1DocName);
    const conn = env.hub.registerConnection({ id: owner.id, email: owner.email }, { close: () => {} });
    await env.hub.authenticateDocument(
      { headers: { origin: 'https://beuk.studio', cookie: owner.cookie } } as http.IncomingMessage,
      ch1DocName,
      conn,
    );
    const editUpdate = makeUpdateInsertingText(Y.encodeStateAsUpdate(liveCh1), ' POST_DRAFT_1_UNIQUE_TEXT');
    const applied = await env.hub.handleClientUpdate(conn, ch1DocName, editUpdate, { flushImmediately: true });
    assert.equal(applied.accepted, true);
    assert.ok(fragmentText(liveCh1.getXmlFragment('body')).includes('POST_DRAFT_1_UNIQUE_TEXT'));

    // 3. Restore Checkpoint A ("Draft 1") in place -> must auto-create a `pre_restore` checkpoint!
    const restored = await env.api('POST', `/api/agora/books/${bookId}/snapshots/${snapAId}/restore`, owner.cookie, {
      confirm: true,
    });
    assert.equal(restored.status, 200);
    const preRestore = restored.body.preRestoreSnapshot as { id: string; kind: string; label: string };
    assert.equal(preRestore.kind, 'pre_restore');
    assert.ok(preRestore.id);
    assert.ok(!fragmentText(liveCh1.getXmlFragment('body')).includes('POST_DRAFT_1_UNIQUE_TEXT'), 'live doc restored back to Draft 1');

    // 4. Restore the automatic `pre_restore` checkpoint -> must recover exact pre-restore text!
    const undoRestore = await env.api(
      'POST',
      `/api/agora/books/${bookId}/snapshots/${preRestore.id}/restore`,
      owner.cookie,
      { confirm: true },
    );
    assert.equal(undoRestore.status, 200);
    assert.ok(
      fragmentText(liveCh1.getXmlFragment('body')).includes('POST_DRAFT_1_UNIQUE_TEXT'),
      'restoring pre_restore checkpoint must recover exact pre-restore text',
    );
  } finally {
    await env.close();
  }
});

// ---------------------------------------------------------------------------
// Ask 7.6: Exporting a book with Agora comments contains zero comment text.
// ---------------------------------------------------------------------------
test('R5-Ask7.6: exporting a book with Agora comments contains zero comment text', async () => {
  const { buildEpub } = await import('../../src/book/epub/build.js');
  const { readZip } = await import('../../src/housekeeping/packages.js');
  const env = await createFullAppEnv();
  try {
    const owner = await env.makeUser('r5-76-owner@example.com');
    const reviewer = await env.makeUser('r5-76-rev@example.com');
    const ms = await env.seedManuscript(owner.id, twoChapterBookDoc('Clean Export Novel'));
    const started = await env.api('POST', `/api/agora/books/${ms.id}/start`, owner.cookie, undefined, {
      'If-Match': `"${ms.revision}"`,
    });
    const bookId = String(started.body.agoraBookId);

    const inv = await env.api('POST', `/api/agora/books/${bookId}/invites`, owner.cookie, {
      email: reviewer.email,
      role: 'reviewer',
    });
    await env.api('POST', `/api/agora/invites/${inv.body.token}/accept`, reviewer.cookie);

    const spineDoc = await env.hub.loadDocument(spineDocName(bookId));
    const ch1Key = sectionKeys(spineDoc)[0]!;

    const SECRET_COMMENT = 'XYZZY_PRIVATE_CRITIQUE_NOTE_NEVER_EXPORT';
    const SECRET_REPLY = 'XYZZY_PRIVATE_REPLY_NEVER_EXPORT';

    const c = await env.api('POST', `/api/agora/books/${bookId}/comments`, reviewer.cookie, {
      sectionKey: ch1Key,
      body: SECRET_COMMENT,
      mentions: [owner.id],
      anchor: { quote: 'Opening chapter prose.', before: '', after: '', offset: 0 },
    });
    assert.equal(c.status, 201);
    const commentId = String((c.body.comment as { id: string }).id);

    const rep = await env.api('POST', `/api/agora/books/${bookId}/comments/${commentId}/replies`, owner.cookie, {
      body: SECRET_REPLY,
    });
    assert.equal(rep.status, 201);

    // Fetch mirrored manuscript via dedicated Agora read route and build a real EPUB!
    const msRes = await env.api('GET', `/api/agora/books/${bookId}/manuscript`, owner.cookie);
    assert.equal(msRes.status, 200);
    const book = (msRes.body.manuscript as { doc: Record<string, unknown> }).doc;

    // Verify chapter prose content itself does not contain comment text.
    const sections = book.sections as Array<{ content?: string }>;
    for (const s of sections) {
      assert.ok(!(s.content ?? '').includes(SECRET_COMMENT));
      assert.ok(!(s.content ?? '').includes(SECRET_REPLY));
    }

    // Build real EPUB and inspect EVERY file in the archive.
    const epub = await buildEpub(env.db, owner.id, { book }, 'generic', 'en', {
      maxBytes: 25 * 1024 * 1024,
      timeoutMs: 30_000,
      heapMb: 512,
    });
    const entries = readZip(epub.bytes);
    assert.ok(entries.length > 0, 'EPUB archive has files');
    for (const entry of entries) {
      const content = entry.data.toString('utf8');
      assert.ok(!content.includes(SECRET_COMMENT), `EPUB entry ${entry.name} leaked comment text!`);
      assert.ok(!content.includes(SECRET_REPLY), `EPUB entry ${entry.name} leaked reply text!`);
    }
  } finally {
    await env.close();
  }
});

// ---------------------------------------------------------------------------
// Ask 7.7: @mentions accept only active circle members and are bounded;
// oversized comment bodies are rejected (400).
// ---------------------------------------------------------------------------
test('R5-Ask7.7: @mentions accept only active circle members and are bounded; oversized comment bodies rejected (400)', async () => {
  const env = await createFullAppEnv();
  try {
    const owner = await env.makeUser('r5-77-owner@example.com');
    const coAuthor = await env.makeUser('r5-77-co@example.com');
    const outsider = await env.makeUser('r5-77-outsider@example.com');
    const ms = await env.seedManuscript(owner.id, twoChapterBookDoc('Mentions Validation Novel'));
    const started = await env.api('POST', `/api/agora/books/${ms.id}/start`, owner.cookie, undefined, {
      'If-Match': `"${ms.revision}"`,
    });
    const bookId = String(started.body.agoraBookId);

    const inv = await env.api('POST', `/api/agora/books/${bookId}/invites`, owner.cookie, {
      email: coAuthor.email,
      role: 'co_author',
    });
    await env.api('POST', `/api/agora/invites/${inv.body.token}/accept`, coAuthor.cookie);

    const spineDoc = await env.hub.loadDocument(spineDocName(bookId));
    const ch1Key = sectionKeys(spineDoc)[0]!;

    // 1. Mentioning an outsider MUST be rejected (400).
    const badMention = await env.api('POST', `/api/agora/books/${bookId}/comments`, owner.cookie, {
      sectionKey: ch1Key,
      body: 'Hey outsider!',
      mentions: [outsider.id],
      anchor: { quote: 'Opening', before: '', after: '', offset: 0 },
    });
    assert.equal(badMention.status, 400, 'mentioning non-member must fail with 400');

    // 2. Too many mentions (> 10) MUST be rejected (400).
    const tooManyMentions = await env.api('POST', `/api/agora/books/${bookId}/comments`, owner.cookie, {
      sectionKey: ch1Key,
      body: 'Mention spam',
      mentions: Array.from({ length: 11 }, () => coAuthor.id),
      anchor: { quote: 'Opening', before: '', after: '', offset: 0 },
    });
    assert.equal(tooManyMentions.status, 400, 'exceeding max mentions must fail with 400');

    // 3. Oversized body (> 4000 chars) MUST be rejected (400).
    const tooLong = await env.api('POST', `/api/agora/books/${bookId}/comments`, owner.cookie, {
      sectionKey: ch1Key,
      body: 'X'.repeat(4001),
      anchor: { quote: 'Opening', before: '', after: '', offset: 0 },
    });
    assert.equal(tooLong.status, 400, 'oversized comment body must fail with 400');

    // 4. Valid active member mention MUST succeed and store normalized mentions.
    const valid = await env.api('POST', `/api/agora/books/${bookId}/comments`, owner.cookie, {
      sectionKey: ch1Key,
      body: 'Check pacing here @co',
      mentions: [coAuthor.id],
      anchor: { quote: 'Opening', before: '', after: '', offset: 0 },
    });
    assert.equal(valid.status, 201);
    assert.deepEqual((valid.body.comment as { mentions?: string[] }).mentions, [coAuthor.id]);
  } finally {
    await env.close();
  }
});


