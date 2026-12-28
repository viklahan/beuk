import { calledNames } from './continuity';
import {
  EVENT_FORMAT_VERSION,
  stripReadingText,
  validateSceneReading,
  type SceneReading,
  type StoredSceneReading,
} from './events';
import { whoIs, type Person } from './rules';

/* Part 2.1 — Scene fingerprinting (SHA-256) and IndexedDB cache (`beuk-house-editor`).

   - A scene's fingerprint hashes: (1) its text, (2) ONLY the Covenant character names and aliases found in that scene
     using the same `calledNames` + `whoIs` rule as the rest of the editor (so single first names match when unique,
     and become unclear if a second character shares that first name), and (3) the reader version.
   - The IndexedDB database `beuk-house-editor` stores offsets-only readings (no Mention.text prose copies) keyed by
     `(bookId, fp)`, and reconstructs Mention.text from the scene text on read after validating every field.
   - Active readings are tracked per `bookId`: forgetting a book (`forgetBook` or Agora removal
     `wipeRemovedAgoraBookFromDevice`) immediately aborts any in-flight reading for that book, blocks any later writes
     for it, and deletes its cached rows. Other tabs are told, and do the same.
   - Forgetting never creates the database: where nothing was ever read, nothing is left. */

export const SCENE_CACHE_DB = 'beuk-house-editor';
const STORE_NAME = 'scenes';
const BOOK_INDEX = 'byBook';
const DB_VERSION = 1;

const esc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const straight = (s: string): string => s.replace(/\u2019/g, "'");

/** Canonical cache book id: `agora:<agoraBookId>` for shared Agora books (matching `agoraDeviceStorageKey`),
 *  or the solo `bookId` otherwise. Ensures `wipeRemovedAgoraBookFromDevice` clears the exact key the engine uses. */
export function cacheBookIdFor(bookId: string, agoraBookId?: string | null): string {
  return agoraBookId ? `agora:${agoraBookId}` : bookId;
}

/** Return only the Covenant people (and the exact names/aliases/unique first names from `calledNames` + `whoIs`)
 *  that appear as whole words with matching capitals inside `sceneText`. Deterministic sort. */
export function peopleInScene(
  sceneText: string,
  people: readonly Person[],
): { id: string; name: string; names: string[]; matched: string[] }[] {
  if (!sceneText || !people.length) return [];
  const plain = straight(sceneText);
  const who = whoIs(people);
  const out: { id: string; name: string; names: string[]; matched: string[] }[] = [];
  for (const p of people) {
    const candidates = [...new Set(calledNames(p, p.name, p.id, who))].sort();
    const matched: string[] = [];
    for (const n of candidates) {
      const re = new RegExp(`(?<![\\p{L}'])${esc(n)}(?!\\p{L})`, 'u');
      if (re.test(plain)) matched.push(n);
    }
    if (matched.length) {
      out.push({ id: p.id, name: p.name, names: [...p.names], matched });
    }
  }
  return out.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Reader version string folded into every scene fingerprint. */
export const readerVersionOf = (revision: string): string => `${revision}:fmt${EVENT_FORMAT_VERSION}`;

/* ---- Active-reading tracking & forget-epoch guard (Point 8) ---- */

const activeReaders = new Map<string, Set<AbortController>>();
const forgetEpochs = new Map<string, number>();
/** Bumped when every book's readings are forgotten at once (the model was removed). */
let allForgotten = 0;

export function currentForgetEpoch(bookId: string): number {
  return (forgetEpochs.get(bookId) ?? 0) + allForgotten;
}

/* TABS. A reading in another tab does not see this tab's forgetting: it would go on writing rows for a book that is gone.
   So forgetting is said on a BroadcastChannel (the book's id, or null for all; nothing else), and a tab that has read
   listens from its first reading on, stops, and deletes what it saved after the telling tab had deleted. Nothing is opened
   before a reading. Without BroadcastChannel no other tab can be told. */
const CHANNEL = 'beuk-house-editor';
let ear: BroadcastChannel | null = null;

function listenForForgetting(): void {
  if (ear || typeof BroadcastChannel !== 'function') return;
  try {
    ear = new BroadcastChannel(CHANNEL);
  } catch {
    return;
  }
  (ear as BroadcastChannel & { unref?: () => void }).unref?.(); // Node (tests): never what keeps the process alive
  ear.onmessage = (ev: MessageEvent) => {
    const book = (ev.data as { forget?: unknown } | null)?.forget;
    if (typeof book === 'string') {
      markBookForgotten(book);
      void deleteRows(globalThis.indexedDB, book);
    } else if (book === null) {
      markAllForgotten();
      void deleteDatabase(globalThis.indexedDB);
    }
  };
}

function tellOtherTabs(book: string | null): void {
  if (typeof BroadcastChannel !== 'function') return;
  try {
    if (ear) {
      ear.postMessage({ forget: book }); // a channel does not hear itself
      return;
    }
    const ch = new BroadcastChannel(CHANNEL);
    ch.postMessage({ forget: book });
    ch.close();
  } catch {
    /* no other tab can be told */
  }
}

/** Register an in-flight reading for `bookId` so `dropBookCache(bookId)` immediately aborts it. */
export function registerBookReading(bookId: string, ctrl: AbortController): { epoch: number; unregister: () => void } {
  listenForForgetting();
  const epoch = currentForgetEpoch(bookId);
  let set = activeReaders.get(bookId);
  if (!set) {
    set = new Set();
    activeReaders.set(bookId, set);
  }
  set.add(ctrl);
  return {
    epoch,
    unregister: () => {
      const cur = activeReaders.get(bookId);
      if (!cur) return;
      cur.delete(ctrl);
      if (cur.size === 0) activeReaders.delete(bookId);
    },
  };
}

/** True once `dropBookCache(bookId)` has been called since `startEpoch`. */
export function isBookForgottenSince(bookId: string, startEpoch: number): boolean {
  return currentForgetEpoch(bookId) !== startEpoch;
}

/** Abort any in-flight reading for `bookId` and bump its forget epoch so nothing can be saved for it afterwards. */
export function markBookForgotten(bookId: string): void {
  forgetEpochs.set(bookId, (forgetEpochs.get(bookId) ?? 0) + 1);
  stopReadings(bookId);
}

function markAllForgotten(): void {
  allForgotten++;
  for (const id of [...activeReaders.keys()]) stopReadings(id);
}

function stopReadings(bookId: string): void {
  const set = activeReaders.get(bookId);
  if (set) {
    for (const ctrl of [...set]) {
      try {
        ctrl.abort();
      } catch {
        /* ignore */
      }
    }
    activeReaders.delete(bookId);
  }
}

/* ---- SHA-256 (Web Crypto primary, pure-JS FIPS 180-4 fallback when crypto.subtle is unavailable) ---- */

const K256 = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function sha256Fallback(data: Uint8Array): string {
  const bitLen = data.length * 8;
  const paddedLen = Math.ceil((data.length + 9) / 64) * 64;
  const buf = new Uint8Array(paddedLen);
  buf.set(data);
  buf[data.length] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  dv.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let off = 0; off < paddedLen; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15]!, 7) ^ rotr(w[i - 15]!, 18) ^ (w[i - 15]! >>> 3);
      const s1 = rotr(w[i - 2]!, 17) ^ rotr(w[i - 2]!, 19) ^ (w[i - 2]! >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K256[i]! + w[i]!) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }
  return [h0, h1, h2, h3, h4, h5, h6, h7].map((v) => v.toString(16).padStart(8, '0')).join('');
}

export async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const subtle = globalThis.crypto?.subtle;
  if (subtle && typeof subtle.digest === 'function') {
    try {
      const digest = await subtle.digest('SHA-256', bytes);
      return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
    } catch {
      /* fall through to pure-JS SHA-256 */
    }
  }
  return sha256Fallback(bytes);
}

/** SHA-256 fingerprint of a scene's text, the Covenant character names and aliases found in it, the reader version,
 *  and (when provided) the sorted list of tasks run on the scene so switching a check on later re-reads it. */
export async function sceneFingerprint(
  sceneText: string,
  people: readonly Person[],
  readerRevision: string,
  tasks?: readonly string[],
): Promise<{ fp: string; foundPeople: { id: string; name: string; names: string[]; called: string[] }[] }> {
  const found = peopleInScene(sceneText, people);
  const sortedTasks = tasks && tasks.length ? [...new Set(tasks)].sort() : undefined;
  const payload = JSON.stringify({
    v: readerVersionOf(readerRevision),
    text: sceneText,
    cast: found.map((p) => [p.id, p.matched]),
    ...(sortedTasks ? { tasks: sortedTasks } : {}),
  });
  const fp = await sha256Hex(payload);
  return {
    fp,
    foundPeople: found.map(({ id, name, names, matched }) => ({ id, name, names, called: matched })),
  };
}

/* ---- Cache interface & IndexedDB implementation (`beuk-house-editor`, offsets-only) ---- */

export type SceneCacheStore = {
  get: (bookId: string, fp: string, sceneText: string) => Promise<SceneReading | null>;
  put: (bookId: string, fp: string, reading: SceneReading) => Promise<boolean>;
  prune: (bookId: string, keepFingerprints: ReadonlySet<string>) => Promise<void>;
  dropBook: (bookId: string) => Promise<void>;
};

type CacheRow = { bookId: string; fp: string; reading: StoredSceneReading; savedAt: number };

/** Open the readings' database. With `create` false, null when there is none: nothing is made by looking. */
async function openDb(idbFactory?: IDBFactory | null, create = true): Promise<IDBDatabase | null> {
  const idb = idbFactory === undefined ? globalThis.indexedDB : idbFactory;
  if (!idb || typeof idb.open !== 'function') return null;
  if (!create && typeof idb.databases === 'function') {
    try {
      if (!(await idb.databases()).some((d) => d.name === SCENE_CACHE_DB)) return null;
    } catch {
      /* the browser will not list them: the open below stops itself */
    }
  }
  return new Promise((resolve) => {
    try {
      const req = idb.open(SCENE_CACHE_DB, DB_VERSION);
      req.onupgradeneeded = (ev) => {
        if (!create && ev.oldVersion === 0) {
          req.transaction?.abort(); // there was none: an aborted first upgrade leaves none
          return;
        }
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: ['bookId', 'fp'] });
          store.createIndex(BOOK_INDEX, 'bookId', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function txDone(tx: IDBTransaction): Promise<boolean> {
  return new Promise((resolve) => {
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => resolve(false);
    tx.onabort = () => resolve(false);
  });
}

/** Delete one book's rows, if the database is there at all. Never throws. */
async function deleteRows(idbFactory: IDBFactory | null | undefined, bookId: string): Promise<void> {
  const db = await openDb(idbFactory, false);
  if (!db) return;
  try {
    const tx = db.transaction([STORE_NAME], 'readwrite');
    const range = typeof IDBKeyRange !== 'undefined' ? IDBKeyRange.only(bookId) : bookId;
    const req = tx.objectStore(STORE_NAME).index(BOOK_INDEX).openCursor(range as IDBValidKey);
    req.onsuccess = () => {
      const cur = req.result;
      if (!cur) return;
      cur.delete();
      cur.continue();
    };
    await txDone(tx);
  } catch {
    /* ignore storage refusal */
  } finally {
    try {
      db.close();
    } catch {
      /* ignore */
    }
  }
}

/** Delete the whole database; deleting one that is not there creates nothing. Never throws. */
function deleteDatabase(idb: IDBFactory | undefined): Promise<void> {
  if (!idb || typeof idb.deleteDatabase !== 'function') return Promise.resolve();
  return new Promise((resolve) => {
    try {
      const req = idb.deleteDatabase(SCENE_CACHE_DB);
      req.onsuccess = req.onerror = req.onblocked = () => resolve();
    } catch {
      resolve();
    }
  });
}

/** Create an IndexedDB-backed cache store (database `beuk-house-editor`, offsets-only). Never throws on storage refusal. */
export function createIdbSceneCache(idbFactory?: IDBFactory | null): SceneCacheStore {
  return {
    async get(bookId, fp, sceneText) {
      const db = await openDb(idbFactory);
      if (!db) return null;
      try {
        return await new Promise<SceneReading | null>((resolve) => {
          const tx = db.transaction([STORE_NAME], 'readonly');
          const req = tx.objectStore(STORE_NAME).get([bookId, fp]);
          req.onsuccess = () => {
            const row = req.result as Partial<CacheRow> | undefined;
            if (!row || !row.reading) {
              resolve(null);
              return;
            }
            // Strict schema + bounds validation and hydration of Mention.text from sceneText
            resolve(validateSceneReading(row.reading, sceneText, true));
          };
          req.onerror = () => resolve(null);
        });
      } catch {
        return null;
      } finally {
        try {
          db.close();
        } catch {
          /* ignore */
        }
      }
    },

    async put(bookId, fp, reading) {
      const startEpoch = currentForgetEpoch(bookId);
      const db = await openDb(idbFactory);
      if (!db) return false;
      try {
        // Re-check forget epoch after async openDb so a forgotten book never receives a late write
        if (isBookForgottenSince(bookId, startEpoch)) return false;
        const tx = db.transaction([STORE_NAME], 'readwrite');
        const row: CacheRow = { bookId, fp, reading: stripReadingText(reading), savedAt: Date.now() };
        tx.objectStore(STORE_NAME).put(row);
        return await txDone(tx);
      } catch {
        return false;
      } finally {
        try {
          db.close();
        } catch {
          /* ignore */
        }
      }
    },

    async prune(bookId, keepFingerprints) {
      const startEpoch = currentForgetEpoch(bookId);
      const db = await openDb(idbFactory);
      if (!db) return;
      try {
        if (isBookForgottenSince(bookId, startEpoch)) return;
        const tx = db.transaction([STORE_NAME], 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const idx = store.index(BOOK_INDEX);
        const range = typeof IDBKeyRange !== 'undefined' ? IDBKeyRange.only(bookId) : bookId;
        await new Promise<void>((resolve) => {
          const req = idx.openCursor(range as IDBValidKey);
          req.onsuccess = () => {
            const cur = req.result;
            if (!cur) {
              resolve();
              return;
            }
            const row = cur.value as Partial<CacheRow>;
            if (typeof row.fp !== 'string' || !keepFingerprints.has(row.fp)) {
              cur.delete();
            }
            cur.continue();
          };
          req.onerror = () => resolve();
        });
        await txDone(tx);
      } catch {
        /* ignore storage refusal */
      } finally {
        try {
          db.close();
        } catch {
          /* ignore */
        }
      }
    },

    async dropBook(bookId) {
      markBookForgotten(bookId);
      tellOtherTabs(bookId);
      await deleteRows(idbFactory, bookId);
    },
  };
}

export const defaultSceneCache: SceneCacheStore = createIdbSceneCache();

/** Stop any active reading for `bookId` and remove its cached scene readings from `beuk-house-editor`. */
export async function dropBookCache(bookId: string): Promise<void> {
  await defaultSceneCache.dropBook(bookId);
}

/** The model was removed: stop every reading, here and in other tabs, and delete all cached readings with their database. */
export async function dropAllReadings(): Promise<void> {
  markAllForgotten();
  tellOtherTabs(null);
  await deleteDatabase(globalThis.indexedDB);
}
