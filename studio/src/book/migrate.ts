import * as Y from 'yjs';
import { exportBookV2, getMetaValue, importBook, isModelV2OrV1, sha256Hex } from '@book/editor/index.js';
import { swRegistration } from '../sw-register';
import { backupFilename, backupJson } from './backup';
import {
  LEGACY_EPOCH, REGISTRY_KEY, bookMeta, databaseNames, dbNameV2, dropGeneration, isStaging, listGenerations, markStaging, newEpoch, newSpine,
  ON_ITS_OWN, openGeneration, openStoredV3, parseDbName, parseStagingName, persistGeneration, readRegistry, registryEpoch, remember, sweepOrphanBodies,
  unmarkStaging, type OpenBook, type Opener,
} from './store';

/* Opening a book an older build stored (model v2, or v1 before it) as model v3 (Agora Part 0B, Task 6).

   A migration never writes into the old generation. It reads the old database as it is (its updates, read straight
   from IndexedDB: y-indexeddb's own open would write the doc's state back into it), exports it (`a`, exportBookV2,
   which reads a v1 doc through the v1 path v2.ts keeps), imports `a` into a NEW v3 generation (a new epoch, new
   client ids) and writes it as a STAGING generation. That generation is then opened again from the device, into fresh
   docs, and exported (`b`). Only when `a` and `b` are the same, word for word and key for key, does the v3 generation
   become the book's (its registry entry). The fresh open (controller ruling R1) means the check reads what is really
   stored, and that the migrating session writes none of the book's text under its own client id (the keystroke rescue
   would otherwise count every letter of the book as this writer's own typing).

   STAGING (ruling R24). Before the first database of the new generation is written, a marker database is made
   (store.ts stagingName: `beuk-next-staging-<id>-<epoch>`, a name no build parses as a book). An ordinary open never
   opens a marked generation. The marker goes only after the registry names the generation (the check passed), so a
   crash mid-check, a refused check whose drop did not finish, or another tab opening mid-move never makes it the
   book's. Under the lock, the next move settles what an earlier one did not finish: a marked generation the registry names
   passed its check (only its unmarking was lost): unmarked; any other marked generation is dropped, then unmarked.

   The old generation is left exactly as it was (R1): its database and its registry entry. An older build that runs
   after the move (a waiting service worker's cached shell offline, a rollback) opens and edits that copy, and this
   build opens the v3 generation. So the move is recorded (ruling R23: `beuk.next.moved.v1`, see below) and every v3
   open asks changedOldCopy whether the old copy was edited since: if so the writer is told, and offered it as a
   backup; it is never merged and never deleted. After a move the waiting service worker (the newer build) is asked to
   take over, so the old build's cached shell is no longer served offline.

   It runs alone:
   - under the Web Lock `beuk-next-migrate-<id>` (two tabs of this build make one v3 generation; the second opens it);
   - and only when no tab answers on the old generation's channel within 400 ms. An older-build tab answers every
     hello there (its store did, `{sv}` → `{u}`). Then nothing is migrated (busy): what that tab writes goes on into the
     old database, and a later try moves it with everything else.

   A check that fails deletes the staging generation, leaves the old one untouched, and returns `failed` with the first
   path where the two exports differ and the old export as a backup to download. An old book that cannot be exported
   at all is `failed` too (ruling R26), and its download is the stored generation itself (rawCopy). */

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);

export type OpenOutcome =
  | { kind: 'open'; book: OpenBook }
  | { kind: 'busy' }
  /** `raw`: the old book could not be exported; `backup()` is the stored generation itself (rawCopy), not a book. */
  | { kind: 'failed'; detail: string; backup: () => Record<string, unknown>; raw?: true };
export type BlockedOutcome = Exclude<OpenOutcome, { kind: 'open' }>;

/** A stored book could not be opened as v3 now: an older-build tab holds it (busy), or its move was refused (failed).
 *  Nothing was written. The studio shows the outcome's notice. `id` is the book's. */
export class MigrationBlockedError extends Error {
  readonly outcome: BlockedOutcome;
  readonly id: string;
  constructor(outcome: BlockedOutcome, id: string) {
    super(outcome.kind === 'busy' ? 'this book is open in an older build in another tab' : `this book could not be moved: ${outcome.detail}`);
    this.name = 'MigrationBlockedError';
    this.outcome = outcome;
    this.id = id;
  }
}

/** BEUK:deskbusy — a book's move lock, for a write of a new generation of that book (store.ts importToDevice): it waits
 *  for a move of the same book under way, and a move waits for it. Never taken inside a move (it would wait on itself). */
export function withMigrateLock<T>(id: string, fn: () => Promise<T>): Promise<T> {
  return withLock(`beuk-next-migrate-${id}`, fn);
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
 *  probe id) and answers false on any message heard within `ms`, except another tab's ping (it carries a probe: a tab of
 *  this build asking too, which holds nothing by asking). Every v2 build answers a hello's `sv`, and every v3 build
 *  answers a ping. `self`, a book open on that channel, does not answer its own ping (it asks about the others). True
 *  where there is no BroadcastChannel (no tab could be heard). */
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
    ch.onmessage = (e: MessageEvent) => {
      const m = e.data as { probe?: unknown } | null;
      if (m && typeof m === 'object' && typeof m.probe === 'string') return;
      finish(false);
    };
    ch.postMessage({ sv: Y.encodeStateVector(new Y.Doc()), probe });
  });
}

/** Open a database that exists, or null (opening a missing one is undone, so none is created). */
function openExisting(name: string): Promise<IDBDatabase | null> {
  const idb = globalThis.indexedDB;
  if (!idb) return Promise.reject(new DOMException('IndexedDB is not available', 'NotSupportedError'));
  return new Promise<IDBDatabase | null>((res, rej) => {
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
}

/** What a y-indexeddb database holds, read without writing: its update keys and updates, in key order. */
type Stored = { keys: unknown[]; updates: Uint8Array[] };
async function readStored(name: string): Promise<Stored | null> {
  const db = await openExisting(name);
  if (!db) return null;
  try {
    if (!db.objectStoreNames.contains('updates')) return null;
    const store = db.transaction('updates', 'readonly').objectStore('updates');
    const ask = <T>(q: IDBRequest): Promise<T> => new Promise<T>((res, rej) => {
      q.onsuccess = () => res(q.result as T);
      q.onerror = () => rej(q.error);
    });
    const [keys, vals] = await Promise.all([ask<unknown[]>(store.getAllKeys()), ask<unknown[]>(store.getAll())]);
    const updates = vals.flatMap((u) => (ArrayBuffer.isView(u) ? [new Uint8Array(u.buffer, u.byteOffset, u.byteLength)] : []));
    return { keys, updates };
  } finally {
    db.close();
  }
}

const docOf = (s: Stored): Y.Doc => {
  const doc = new Y.Doc();
  doc.transact(() => {
    for (const u of s.updates) Y.applyUpdate(doc, u);
  });
  return doc;
};

/** The doc a y-indexeddb database holds, read without writing: its updates applied in order, as y-indexeddb loads them.
 *  Null when there is no such database or it holds no updates store. */
export async function readStoredDoc(name: string): Promise<Y.Doc | null> {
  const s = await readStored(name);
  return s ? docOf(s) : null;
}

/** The key of the last update a database holds (one cursor step, nothing else read), or null when it holds none or
 *  does not exist. */
export async function lastUpdateKey(name: string): Promise<unknown> {
  const db = await openExisting(name);
  if (!db) return null;
  try {
    if (!db.objectStoreNames.contains('updates')) return null;
    return await new Promise<unknown>((res, rej) => {
      const q = db.transaction('updates', 'readonly').objectStore('updates').openCursor(null, 'prev');
      q.onsuccess = () => res(q.result ? q.result.key : null);
      q.onerror = () => rej(q.error);
    });
  } finally {
    db.close();
  }
}

/** The old generation (id, epoch), read only, when it holds a v1 or v2 book: the stored updates and the doc. */
async function readOld(id: string, epoch: string): Promise<{ stored: Stored; doc: Y.Doc } | null> {
  const stored = await readStored(dbNameV2(id, epoch));
  if (!stored) return null;
  const doc = docOf(stored);
  if (isModelV2OrV1(doc)) return { stored, doc };
  doc.destroy();
  return null;
}

/* ---- the stored generation itself, for support (ruling R26) ---- */

function base64(u: Uint8Array): string {
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
}

/** A stored generation as a file support can read when no book can be exported from it: every y-indexeddb update of
 *  its database, in key order, as base64 (`Y.applyUpdate` each, in order, into one Y.Doc rebuilds what the device holds),
 *  with the database's name and the title the doc holds (for the file name).
 *  Format `beuk-device-copy`, version 1. It is not a backup: Open a backup… does not read it. */
export function rawCopy(name: string, s: Stored, title = '', d: Date = new Date()): Rec {
  return { format: 'beuk-device-copy', version: 1, exportedAt: d.toISOString(), database: name, title, keys: s.keys, updates: s.updates.map(base64) };
}

/** A copy of the old book as a file to save: a backup (`.beuk-backup.json`), or the raw stored generation
 *  (`.beuk-device-copy.json`) when no book could be exported from it. */
export type OldCopy = { raw: false; book: Rec } | { raw: true; record: Rec; title: string };
export function copyFile(c: OldCopy, d: Date = new Date()): { name: string; text: string } {
  if (!c.raw) return { name: backupFilename((isRec(c.book.meta) ? c.book.meta : {}).title, d), text: backupJson(c.book, d) };
  return { name: backupFilename(c.title, d).replace(/\.beuk-backup\.json$/, '.beuk-device-copy.json'), text: JSON.stringify(c.record) };
}

/** The title an old doc holds, read without exporting it (for a raw copy's file name). */
function rawTitle(doc: Y.Doc): string {
  try {
    const m = getMetaValue(doc, 'meta'); // a v1 or v2 doc holds its values as plain JSON: the door reads them as they are
    return isRec(m) && typeof m.title === 'string' ? m.title : '';
  } catch {
    return ''; // a raw copy's name never stops the copy (the file is named without a title)
  }
}

/* ---- what was moved (ruling R23) ---- */

/** localStorage: per moved book, the old generation it came from, that database's last update key at the move, and a
 *  hash of the old export. Kept apart from the v3 registry (remember rewrites its entries field by field) and out of
 *  the v3 spine (a write there would be this session's own after the check). Losing it loses the warning, never a book. */
export const MOVED_KEY = 'beuk.next.moved.v1';
export type MovedRecord = { v2Epoch: string; v3Epoch: string; lastKey: unknown; hash: string; at: string };

function readMoved(): Record<string, MovedRecord> {
  try {
    const raw = globalThis.localStorage?.getItem(MOVED_KEY);
    const r = raw ? (JSON.parse(raw) as { v?: unknown; books?: unknown }) : null;
    if (!r || r.v !== 1 || !isRec(r.books)) return {};
    const out: Record<string, MovedRecord> = {};
    for (const [id, x] of Object.entries(r.books)) {
      if (isRec(x) && typeof x.v2Epoch === 'string' && typeof x.hash === 'string') out[id] = x as MovedRecord;
    }
    return out;
  } catch {
    return {};
  }
}
function writeMoved(id: string, rec: MovedRecord | null): void {
  try {
    const books = readMoved();
    if (rec) books[id] = rec;
    else delete books[id];
    globalThis.localStorage?.setItem(MOVED_KEY, JSON.stringify({ v: 1, books }));
  } catch {
    /* blocked or full: the warning is lost, never a book */
  }
}
/** The move recorded for a book, if any (read only). */
export const movedRecord = (id: string): MovedRecord | null => readMoved()[id] ?? null;

const hashOf = (book: Rec): string => sha256Hex(new TextEncoder().encode(JSON.stringify(book)));

/** Was the old copy of a moved book edited since the move (by an older build)? Cheap when nothing changed: one cursor
 *  step on the old database (and the database list). Only when its last update key or its newest generation changed is
 *  it read and exported, and its export hashed: an older build's own open writes the doc's state back (and moves a v1
 *  doc's sections), which changes the key but not the export. Returns the old copy when its export differs from the
 *  one moved (or it can no longer be exported), else null. Never writes the old copy; never merges it. */
const lastAnswer = new Map<string, { at: string; copy: OldCopy }>();
export async function changedOldCopy(id: string): Promise<OldCopy | null> {
  const rec = movedRecord(id);
  if (!rec) return null;
  const gens = await listGenerations();
  let epoch = rec.v2Epoch;
  if (gens) {
    const olds = gens.filter((g) => g.id === id && g.model === 2).map((g) => g.epoch).sort();
    if (!olds.length) {
      writeMoved(id, null); // the old copy is gone (the book forgotten, or its database deleted by hand): nothing left to tell
      return null;
    }
    epoch = olds[olds.length - 1]!;
  }
  const name = dbNameV2(id, epoch);
  const key = JSON.stringify(await lastUpdateKey(name));
  if (epoch === rec.v2Epoch && key === JSON.stringify(rec.lastKey)) return null;
  // review m7: an old copy that differs and has not changed since the last ask is not read and exported again
  const at = `${epoch} ${key}`;
  const seen = lastAnswer.get(id);
  if (seen && seen.at === at) return seen.copy;
  const copy = await readChanged(id, epoch, name, rec);
  if (copy) lastAnswer.set(id, { at, copy });
  else lastAnswer.delete(id);
  return copy;
}

async function readChanged(id: string, epoch: string, name: string, rec: MovedRecord): Promise<OldCopy | null> {
  const old = await readOld(id, epoch);
  if (!old) return null;
  try {
    let a: Rec;
    try {
      a = exportBookV2(old.doc);
    } catch {
      const title = rawTitle(old.doc);
      return { raw: true, record: rawCopy(name, old.stored, title), title };
    }
    if (hashOf(a) === rec.hash) {
      // written, not edited (an older build's open): remember where it stands now, so the next check is cheap again
      writeMoved(id, { ...rec, v2Epoch: epoch, lastKey: old.stored.keys[old.stored.keys.length - 1] ?? null });
      return null;
    }
    return { raw: false, book: a };
  } finally {
    old.doc.destroy();
  }
}

/** The parts of a service worker registration the release reads (a real ServiceWorkerRegistration has them). */
export type WorkerLike = { state: string; postMessage: (m: unknown) => void } & Pick<EventTarget, 'addEventListener' | 'removeEventListener'>;
export type RegistrationLike = { waiting: WorkerLike | null; installing: WorkerLike | null } & Pick<EventTarget, 'addEventListener' | 'removeEventListener'>;

/** Workers this page has asked to skip waiting (or is watching to ask): each is asked at most once, however many moves
 *  this page makes (ruling R31). */
const told = new WeakSet<object>();
const postSkip = (w: WorkerLike): boolean => {
  try {
    w.postMessage({ type: 'SKIP_WAITING' });
    return true;
  } catch {
    return false;
  }
};

/** After a move: the newer build's service worker is asked to take over (SKIP_WAITING), so the old build's cached shell
 *  is no longer what an offline or failed navigation falls back to (public/sw.js answers SKIP_WAITING: skipWaiting, then
 *  it claims the pages and deletes the old cache). No page is reloaded here.
 *  - A worker already waiting is asked now (true).
 *  - A worker installing when the move ends (on the first move after an update it most likely still is: R28) is watched
 *    and asked once, the moment its state becomes `installed`; the listener goes then. Returns false.
 *  - Nothing installing and nothing waiting: nothing at all (R31). No `updatefound` is listened to, so the worker of a
 *    LATER deploy is never told to skip the update bar.
 *  A worker already asked (or being watched) by this page is never asked again. */
export function releaseWaitingWorker(reg: RegistrationLike | Pick<RegistrationLike, 'waiting'> | null): boolean {
  if (!reg) return false;
  if (reg.waiting) {
    if (told.has(reg.waiting)) return false;
    told.add(reg.waiting);
    return postSkip(reg.waiting);
  }
  const w = (reg as Partial<RegistrationLike>).installing;
  if (!w || typeof w.addEventListener !== 'function' || told.has(w)) return false;
  told.add(w);
  const onState = (): void => {
    if (w.state !== 'installed') {
      if (w.state === 'redundant' || w.state === 'activated') w.removeEventListener('statechange', onState);
      return;
    }
    w.removeEventListener('statechange', onState);
    postSkip(w);
  };
  w.addEventListener('statechange', onState);
  return false;
}

/* ---- the move ---- */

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

/** No database of v3 generation (id, epoch) is listed any more (unknown without databases(): false). */
async function generationGone(id: string, epoch: string): Promise<boolean> {
  const names = await databaseNames();
  if (!names) return false;
  return !names.some((n) => {
    const p = parseDbName(n);
    return !!p && p.model === 3 && p.id === id && p.epoch === epoch;
  });
}

/** Under the lock: settle the staging generations an earlier move of this book left (a crash mid-check, a refused check
 *  whose drop did not finish). One the registry names passed its check: unmarked. Any other is dropped, then unmarked
 *  once no database of it is left. */
async function settleStaging(id: string): Promise<void> {
  const names = await databaseNames();
  const epochs = new Set<string>();
  if (names) {
    for (const n of names) {
      const p = parseStagingName(n);
      if (p && p.id === id) epochs.add(p.epoch);
    }
  } else {
    const reg = registryEpoch(id);
    if (reg && (await isStaging(id, reg, null))) epochs.add(reg);
  }
  for (const e of epochs) {
    if (registryEpoch(id) === e) {
      await unmarkStaging(id, e);
      continue;
    }
    await dropGeneration(id, e);
    if (await generationGone(id, e)) await unmarkStaging(id, e);
  }
}

/** A book with a marked generation and no old copy left to move (a move whose unmarking was lost, then the old copy
 *  removed): settled under the lock, then opened (review m1). */
export function settleAndOpen(id: string, by: Opener = ON_ITS_OWN): Promise<OpenBook | null> {
  return withLock(`beuk-next-migrate-${id}`, async () => {
    await settleStaging(id);
    return openStoredV3(id, by);
  });
}

/** Open generation (id, epoch), stored by an older build as model v1 or v2, as model v3 (see the header for the order
 *  and why). `opts.verify` is a second check on the two exports, for the Review Focus 5 test only. Throws (writing
 *  nothing) only when the device cannot be read; every refusal after that is a `failed` outcome. */
export function migrateGeneration(id: string, epoch: string, opts: { verify?: (a: unknown, b: unknown) => boolean; by?: Opener } = {}): Promise<OpenOutcome> {
  return withLock(`beuk-next-migrate-${id}`, async (): Promise<OpenOutcome> => {
    // 0. what an earlier move left half done; 1. another tab of this build moved it while this one waited: open that
    await settleStaging(id);
    const done = await openStoredV3(id, opts.by ?? ON_ITS_OWN);
    if (done) return { kind: 'open', book: done };
    // 2. an older-build tab holds the old generation: nothing is moved beside it
    if (!(await aloneOnGeneration(dbNameV2(id, epoch)))) return { kind: 'busy' };
    // 3. the old book, read only
    const old = await readOld(id, epoch);
    if (!old) throw new Error(`no v1 or v2 book is stored in ${dbNameV2(id, epoch)}`);
    let a: Rec;
    try {
      a = exportBookV2(old.doc);
    } catch (e) {
      // R26: a book its own build could not export is a refused move too; its download is the stored generation
      const record = rawCopy(dbNameV2(id, epoch), old.stored, rawTitle(old.doc));
      return { kind: 'failed', detail: message(e), backup: () => structuredClone(record), raw: true };
    } finally {
      old.doc.destroy();
    }
    const lastKey = old.stored.keys[old.stored.keys.length - 1] ?? null;
    const failed = (detail: string): OpenOutcome => ({ kind: 'failed', detail, backup: () => structuredClone(a) });
    // 4. a new generation, marked staging, written, then opened again from the device into fresh docs (R1, R24)
    const e3 = newEpoch();
    let fresh: OpenBook | null = null;
    let detail: string | null = null;
    let b: Rec | null = null;
    try {
      await markStaging(id, e3);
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
      // the marker goes only once nothing of the refused copy is left (else the next move drops what remains)
      if (await generationGone(id, e3)) await unmarkStaging(id, e3);
      return failed(detail ?? 'the new copy could not be read back from this device');
    }
    // 6. the v3 generation is the book's (registry first, then the marker goes); the old generation stays as it was (R1)
    // the record first (review m2: a crash before the unmarking never loses it; one for a copy later dropped is harmless:
    // the next move writes its own), then the registry, then the marker goes
    writeMoved(id, { v2Epoch: epoch, v3Epoch: e3, lastKey, hash: hashOf(a), at: new Date().toISOString() });
    remember(id, e3, String(bookMeta(fresh.ydoc).title ?? ''), opts.by ?? ON_ITS_OWN); // R32: the one rule decides `last` (mayTakeLast)
    await unmarkStaging(id, e3);
    fresh.announce();
    await sweepOrphanBodies(fresh);
    void swRegistration().then((reg) => releaseWaitingWorker(reg)).catch(() => false);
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
export async function migrateStoredBook(id: string, opts: { verify?: (a: unknown, b: unknown) => boolean; by?: Opener; progress?: (stage: 'move') => void } = {}): Promise<OpenOutcome | null> {
  for (const epoch of await oldEpochs(id)) {
    const old = await readOld(id, epoch);
    if (!old) continue;
    old.doc.destroy();
    opts.progress?.('move'); // BEUK:deskbusy — the one-time move begins (the overlay says so; no Cancel from here)
    return migrateGeneration(id, epoch, opts);
  }
  return null;
}
