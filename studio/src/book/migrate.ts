import * as Y from 'yjs';
import { exportBookV2, importBook, isModelV2OrV1 } from '@book/editor/index.js';
import {
  LEGACY_EPOCH, REGISTRY_KEY, bookMeta, dbNameV2, dropGeneration, listGenerations, newEpoch, newSpine, openGeneration, openStoredV3,
  persistGeneration, readRegistry, remember, sweepOrphanBodies, type OpenBook,
} from './store';

/* Opening a book an older build stored (model v2, or v1 before it) as model v3 (Agora Part 0B, Task 6).

   A migration never writes into the old generation. It reads the old database as it is (its updates, read straight
   from IndexedDB: y-indexeddb's own open would write the doc's state back into it), exports it (`a`, exportBookV2,
   which reads a v1 doc through the v1 path v2.ts keeps), imports `a` into a NEW v3 generation (a new epoch, new
   client ids) and writes it as a staging generation: nothing names it yet. That generation is then opened again from
   the device, into fresh docs, and exported (`b`). Only when `a` and `b` are the same, word for word and key for key,
   does the v3 generation become the book's (its registry entry). The fresh open (controller ruling R1) means the check
   reads what is really stored, and that the migrating session writes none of the book's text under its own client id
   (the keystroke rescue would otherwise count every letter of the book as this writer's own typing).

   The old generation is left exactly as it was (R1): its database and its registry entry. An older build that opens
   the book later still finds it; this build opens the v3 generation, which comes first once it exists.

   It runs alone:
   - under the Web Lock `beuk-next-migrate-<id>` (two tabs of this build make one v3 generation; the second opens it);
   - and only when no tab answers on the old generation's channel within 400 ms. An older-build tab answers every
     hello there (its store did, `{sv}` → `{u}`). Then nothing is migrated (busy): what that tab writes goes on into the
     old database, and a later try moves it with everything else.

   A check that fails deletes the staging generation, leaves the old one untouched, and returns `failed` with the first
   path where the two exports differ and the old export as a backup to download. */

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);

export type OpenOutcome =
  | { kind: 'open'; book: OpenBook }
  | { kind: 'busy' }
  | { kind: 'failed'; detail: string; backup: () => Record<string, unknown> };
export type BlockedOutcome = Exclude<OpenOutcome, { kind: 'open' }>;

/** A stored book could not be opened as v3 now: an older-build tab holds it (busy), or its move was refused (failed).
 *  Nothing was written. The studio shows the outcome's notice. */
export class MigrationBlockedError extends Error {
  readonly outcome: BlockedOutcome;
  constructor(outcome: BlockedOutcome) {
    super(outcome.kind === 'busy' ? 'this book is open in an older build in another tab' : `this book could not be moved: ${outcome.detail}`);
    this.name = 'MigrationBlockedError';
    this.outcome = outcome;
  }
}

/** Same-tab fallback when the browser has no Web Locks: one at a time per name. */
const chains = new Map<string, Promise<unknown>>();
function withLock<T>(name: string, fn: () => Promise<T>): Promise<T> {
  const locks = (globalThis.navigator as Navigator | undefined)?.locks;
  if (locks && typeof locks.request === 'function') return locks.request(name, fn) as Promise<T>;
  const run = (chains.get(name) ?? Promise.resolve()).then(fn, fn);
  chains.set(name, run.catch(() => undefined));
  return run;
}

/** Is anyone else on this generation's channel? Posts a presence ping (`{sv}`: the state vector of an empty doc, with a
 *  probe id) and answers false on any message heard within `ms`. Every v2 build answers a hello's `sv`, and every v3
 *  build answers a ping. `self`, a book open on that channel, does not answer its own ping (it asks about the others).
 *  True where there is no BroadcastChannel (no tab could be heard). */
export function aloneOnGeneration(channelName: string, ms = 400, self?: OpenBook): Promise<boolean> {
  if (typeof BroadcastChannel !== 'function') return Promise.resolve(true);
  const ch = new BroadcastChannel(channelName);
  const r = globalThis.crypto.getRandomValues(new Uint8Array(8));
  const probe = Array.from(r, (b) => b.toString(16).padStart(2, '0')).join('');
  const unmute = self?.ignoreProbe(probe);
  return new Promise<boolean>((res) => {
    let done = false;
    const finish = (alone: boolean): void => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      ch.close();
      unmute?.();
      res(alone);
    };
    const timer = setTimeout(() => finish(true), ms);
    ch.onmessage = () => finish(false);
    ch.postMessage({ sv: Y.encodeStateVector(new Y.Doc()), probe });
  });
}

/** The doc a y-indexeddb database holds, read without writing: its updates applied in order, as y-indexeddb loads them.
 *  Null when there is no such database (opening it is undone, so none is created) or it holds no updates store. */
export async function readStoredDoc(name: string): Promise<Y.Doc | null> {
  const idb = globalThis.indexedDB;
  if (!idb) throw new DOMException('IndexedDB is not available', 'NotSupportedError');
  const db = await new Promise<IDBDatabase | null>((res, rej) => {
    let absent = false;
    const req = idb.open(name);
    req.onupgradeneeded = () => {
      // the database did not exist: abort its creation (an aborted first version leaves no database behind)
      absent = true;
      req.transaction?.abort();
    };
    req.onsuccess = () => res(req.result);
    req.onerror = (e) => {
      if (absent) {
        e.preventDefault();
        res(null);
      } else rej(req.error);
    };
    req.onblocked = () => undefined;
  });
  if (!db) return null;
  try {
    if (!db.objectStoreNames.contains('updates')) return null;
    const updates = await new Promise<unknown[]>((res, rej) => {
      const q = db.transaction('updates', 'readonly').objectStore('updates').getAll();
      q.onsuccess = () => res(q.result as unknown[]);
      q.onerror = () => rej(q.error);
    });
    const doc = new Y.Doc();
    doc.transact(() => {
      for (const u of updates) if (ArrayBuffer.isView(u)) Y.applyUpdate(doc, new Uint8Array(u.buffer, u.byteOffset, u.byteLength));
    });
    return doc;
  } finally {
    db.close();
  }
}

/** The old doc of generation (id, epoch), read only, when it holds a v1 or v2 book. */
async function readOld(id: string, epoch: string): Promise<Y.Doc | null> {
  const d = await readStoredDoc(dbNameV2(id, epoch));
  if (d && isModelV2OrV1(d)) return d;
  d?.destroy();
  return null;
}

/** The first path where two exports differ (`meta.title`, `sections[3].content`; a key out of order or missing is
 *  named with "(key order or a missing key)"), or null when they are the same. */
export function firstDifference(a: unknown, b: unknown, at = ''): string | null {
  if (Object.is(a, b)) return null;
  const here = at || '(the whole book)';
  if (Array.isArray(a) && Array.isArray(b)) {
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      const p = `${at}[${i}]`;
      if (i >= a.length || i >= b.length) return p;
      const d = firstDifference(a[i], b[i], p);
      if (d) return d;
    }
    return null;
  }
  if (isRec(a) && isRec(b)) {
    const ka = Object.keys(a), kb = Object.keys(b);
    for (let i = 0; i < Math.max(ka.length, kb.length); i++) {
      const k = ka[i], k2 = kb[i];
      if (k !== k2) return `${at ? at + '.' : ''}${k ?? k2} (key order or a missing key)`;
      const d = firstDifference(a[k!], b[k!], at ? `${at}.${k}` : k!);
      if (d) return d;
    }
    return null;
  }
  return JSON.stringify(a) === JSON.stringify(b) ? null : here;
}

const message = (e: unknown): string => (e instanceof Error ? `${e.name}: ${e.message}` : String(e));

/** Open generation (id, epoch), stored by an older build as model v1 or v2, as model v3 (see the header for the order
 *  and why). `opts.verify` is a second check on the two exports, for the Review Focus 5 test only. Throws (writing
 *  nothing) when the device cannot be read, or when the old book cannot be exported at all; every later refusal is a
 *  `failed` outcome with the old export as its backup. */
export function migrateGeneration(id: string, epoch: string, opts: { verify?: (a: unknown, b: unknown) => boolean } = {}): Promise<OpenOutcome> {
  return withLock(`beuk-next-migrate-${id}`, async (): Promise<OpenOutcome> => {
    // 1. another tab of this build moved it while this one waited for the lock: open that
    const done = await openStoredV3(id);
    if (done) return { kind: 'open', book: done };
    // 2. an older-build tab holds the old generation: nothing is moved beside it
    if (!(await aloneOnGeneration(dbNameV2(id, epoch)))) return { kind: 'busy' };
    // 3. the old book, read only
    const old = await readOld(id, epoch);
    if (!old) throw new Error(`no v1 or v2 book is stored in ${dbNameV2(id, epoch)}`);
    let a: Rec;
    try {
      a = exportBookV2(old);
    } finally {
      old.destroy();
    }
    const failed = (detail: string): OpenOutcome => ({ kind: 'failed', detail, backup: () => structuredClone(a) });
    // 4. a new generation, written as staging, then opened again from the device into fresh docs (R1)
    const e3 = newEpoch();
    let fresh: OpenBook | null = null;
    let detail: string | null = null;
    let b: Rec | null = null;
    try {
      const spine = newSpine();
      const res = importBook(a, spine);
      const staged = await persistGeneration(spine, id, e3, res.textWarnings);
      await staged.close();
      fresh = await openGeneration(id, e3, { remember: false });
      if (!fresh) detail = 'the new copy could not be read back from this device';
      else b = fresh.export();
    } catch (e) {
      detail = message(e);
    }
    // 5. the word-for-word check
    if (detail === null && b !== null) {
      detail = JSON.stringify(a) === JSON.stringify(b) ? null : firstDifference(a, b) ?? 'the two exports differ';
      if (detail === null && opts.verify && !opts.verify(a, b)) detail = 'the check refused the new copy';
    }
    if (detail !== null || !fresh) {
      if (fresh) await fresh.close();
      await dropGeneration(id, e3);
      return failed(detail ?? 'the new copy could not be read back from this device');
    }
    // 6. the v3 generation is the book's; the old generation stays exactly as it was (R1)
    remember(id, e3, String(bookMeta(fresh.ydoc).title ?? ''));
    fresh.announce();
    await sweepOrphanBodies(fresh);
    return { kind: 'open', book: fresh };
  });
}

/** The epochs of a book's v1/v2 generations on this device, newest first (the listed ones; without a list, the older
 *  build's registry entry and the fixed first generation its 1.0 import wrote). */
async function oldEpochs(id: string): Promise<string[]> {
  const gens = await listGenerations();
  const epochs = new Set<string>();
  if (gens) {
    for (const g of gens) if (g.id === id && g.model === 2) epochs.add(g.epoch);
  } else {
    for (const b of readRegistry(REGISTRY_KEY).books) if (b.id === id) epochs.add(b.epoch);
    epochs.add(LEGACY_EPOCH);
  }
  return [...epochs].sort().reverse();
}

/** Open a book that only an older build stored (no v3 generation yet) as v3: its newest v1/v2 generation holding a book
 *  goes through migrateGeneration. Null when no such generation is on this device. */
export async function migrateStoredBook(id: string, opts: { verify?: (a: unknown, b: unknown) => boolean } = {}): Promise<OpenOutcome | null> {
  for (const epoch of await oldEpochs(id)) {
    const old = await readOld(id, epoch);
    if (!old) continue;
    old.destroy();
    return migrateGeneration(id, epoch, opts);
  }
  return null;
}
