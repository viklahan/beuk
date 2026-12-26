/**
 * Part 2.1: Scene fingerprinting (SHA-256) and IndexedDB cache (`beuk-house-editor`).
 * Offsets stored inside cached readings are always relative to the scene.
 * Cache is strictly disposable: handles storage refusal cleanly and prunes stale fingerprints.
 */

import { type CovenantMatchEntry, findCharacterMentions } from './text.ts';

export const EVENT_FORMAT_VERSION = 'v1';
export const CACHE_DB_NAME = 'beuk-house-editor';
export const CACHE_DB_VERSION = 1;
export const CACHE_STORE_NAME = 'scenes';

export interface CachedSceneRecord<TReading = unknown> {
  key: string; // `${bookId}::${fingerprint}`
  bookId: string;
  fingerprint: string;
  reading: TReading;
  savedAt: number;
}

export interface SceneCache<TReading = unknown> {
  get(bookId: string, fingerprint: string): Promise<TReading | null>;
  set(bookId: string, fingerprint: string, reading: TReading): Promise<void>;
  pruneBook(bookId: string, activeFingerprints: ReadonlySet<string>): Promise<void>;
  deleteBook(bookId: string): Promise<void>;
}

/**
 * Pure SHA-256 hex digest using Web Crypto API (browser & Node 22+ `globalThis.crypto.subtle`).
 */
export async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Computes the SHA-256 fingerprint of a scene from:
 *  1) its exact text
 *  2) the Covenant character names and aliases found inside it (sorted, deduplicated)
 *  3) the reader's version (model revision + event format version)
 *
 * Editing the scene or renaming a character inside it changes the fingerprint;
 * moving the scene to another position or chapter does NOT.
 */
export async function fingerprintScene(
  sceneText: string,
  characters: CovenantMatchEntry[],
  modelRevision: string,
  eventFormatVersion = EVENT_FORMAT_VERSION,
): Promise<string> {
  const found = findCharacterMentions(sceneText, characters);
  const matchedLabels = Array.from(
    new Set(found.map((m) => `${m.entry.id}:${m.label}`)),
  ).sort();

  const payload = JSON.stringify({
    v: eventFormatVersion,
    rev: modelRevision,
    chars: matchedLabels,
    text: sceneText,
  });
  return sha256Hex(payload);
}

/**
 * In-memory fallback cache (used in tests or when IndexedDB refuses / is unavailable).
 */
export function createMemoryCache<TReading = unknown>(): SceneCache<TReading> {
  const store = new Map<string, CachedSceneRecord<TReading>>();

  return {
    async get(bookId, fingerprint) {
      return store.get(`${bookId}::${fingerprint}`)?.reading ?? null;
    },
    async set(bookId, fingerprint, reading) {
      const key = `${bookId}::${fingerprint}`;
      store.set(key, { key, bookId, fingerprint, reading, savedAt: Date.now() });
    },
    async pruneBook(bookId, activeFingerprints) {
      for (const [key, rec] of store.entries()) {
        if (rec.bookId === bookId && !activeFingerprints.has(rec.fingerprint)) {
          store.delete(key);
        }
      }
    },
    async deleteBook(bookId) {
      for (const [key, rec] of store.entries()) {
        if (rec.bookId === bookId) {
          store.delete(key);
        }
      }
    },
  };
}

function openCacheDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') {
        resolve(null);
        return;
      }
      const req = indexedDB.open(CACHE_DB_NAME, CACHE_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(CACHE_STORE_NAME)) {
          const os = db.createObjectStore(CACHE_STORE_NAME, { keyPath: 'key' });
          os.createIndex('byBook', 'bookId', { unique: false });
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

/**
 * Browser IndexedDB cache under database `beuk-house-editor`.
 * Every operation degrades silently if storage is blocked or full.
 */
export function createIndexedDbCache<TReading = unknown>(): SceneCache<TReading> {
  let dbPromise: Promise<IDBDatabase | null> | null = null;
  const getDb = () => {
    if (!dbPromise) dbPromise = openCacheDb();
    return dbPromise;
  };

  return {
    async get(bookId, fingerprint) {
      const db = await getDb();
      if (!db) return null;
      return new Promise((resolve) => {
        try {
          const tx = db.transaction(CACHE_STORE_NAME, 'readonly');
          const req = tx.objectStore(CACHE_STORE_NAME).get(`${bookId}::${fingerprint}`);
          req.onsuccess = () => {
            const rec = req.result as CachedSceneRecord<TReading> | undefined;
            resolve(rec ? rec.reading : null);
          };
          req.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      });
    },

    async set(bookId, fingerprint, reading) {
      const db = await getDb();
      if (!db) return;
      return new Promise((resolve) => {
        try {
          const tx = db.transaction(CACHE_STORE_NAME, 'readwrite');
          const record: CachedSceneRecord<TReading> = {
            key: `${bookId}::${fingerprint}`,
            bookId,
            fingerprint,
            reading,
            savedAt: Date.now(),
          };
          tx.objectStore(CACHE_STORE_NAME).put(record);
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
          tx.onabort = () => resolve();
        } catch {
          resolve();
        }
      });
    },

    async pruneBook(bookId, activeFingerprints) {
      const db = await getDb();
      if (!db) return;
      return new Promise((resolve) => {
        try {
          const tx = db.transaction(CACHE_STORE_NAME, 'readwrite');
          const index = tx.objectStore(CACHE_STORE_NAME).index('byBook');
          const req = index.openCursor(IDBKeyRange.only(bookId));
          req.onsuccess = () => {
            const cursor = req.result;
            if (!cursor) return;
            const rec = cursor.value as CachedSceneRecord<TReading>;
            if (!activeFingerprints.has(rec.fingerprint)) {
              cursor.delete();
            }
            cursor.continue();
          };
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
          tx.onabort = () => resolve();
        } catch {
          resolve();
        }
      });
    },

    async deleteBook(bookId) {
      const db = await getDb();
      if (!db) return;
      return new Promise((resolve) => {
        try {
          const tx = db.transaction(CACHE_STORE_NAME, 'readwrite');
          const index = tx.objectStore(CACHE_STORE_NAME).index('byBook');
          const req = index.openCursor(IDBKeyRange.only(bookId));
          req.onsuccess = () => {
            const cursor = req.result;
            if (!cursor) return;
            cursor.delete();
            cursor.continue();
          };
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
          tx.onabort = () => resolve();
        } catch {
          resolve();
        }
      });
    },
  };
}
