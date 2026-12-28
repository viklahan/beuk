/**
 * Agora Part 1 — Book conversion (solo -> Agora), unsynced solo-edit
 * preservation, and confirmed removal cleanup on device.
 *
 * Key invariants:
 * - Converting a solo book forces a shelf save FIRST; if the save fails,
 *   conversion is refused with a clear reason and nothing changes.
 * - Device storage switches to `agora:<agoraBookId>` while `meta.bookId`
 *   stays untouched so export, shelf, and backup identity remain identical.
 * - If another device opens a book that became an Agora book while holding
 *   unsynced solo edits, those solo edits are preserved as a SEPARATE solo
 *   book on device (never blindly merged into the circle, never dropped).
 * - Removing a book from a removed member's device wipes every
 *   `agora:<agoraBookId>*` IndexedDB database, clears persisted pending
 *   updates, and calls ack-removal.
 */

import { ackAgoraRemoval, getAgoraBook, startAgoraCircle } from './api';
import { dropBookCache } from '../houseEditor/sceneCache';
import { getAgoraState, registerAgoraBookMapping, setActiveAgoraBook, setBlockingRemoval } from './state';
import { clearPersistedAgoraBookState } from './transport';
import { agoraDeviceStorageKey, type AgoraBookDetails } from './types';

/** Which local book is linked to which shelf book: cloud.ts's LINKS_KEY. Written out here because the server's tests run this
 *  module on Node, where neither cloud.ts nor legacy10.ts loads (they need the generated closure). legacy10.test.ts holds the
 *  three together. */
const SHELF_LINKS_KEY = 'beuk.next.shelfLinks.v1';

export interface SaveShelfResult {
  ok: boolean;
  manuscriptId?: string;
  revision?: number;
  error?: string;
}

export interface StartCircleResult {
  ok: boolean;
  details?: AgoraBookDetails;
  storageKey?: string;
  error?: string;
  status?: number;
}

/**
 * Forced-save-first conversion from a solo shelf book to an Agora circle.
 *
 * 1. Forces the latest desk edits to save to the shelf first.
 * 2. Refuses cleanly if the shelf save fails or yields no revision.
 * 3. Calls `POST /api/agora/books/:manuscriptId/start` with `If-Match`.
 * 4. Registers the Agora book mapping and returns the new `agora:<id>`
 *    device storage key (leaving `meta.bookId` untouched).
 */
export async function startCircleForBook(
  saveShelfFirst: () => Promise<SaveShelfResult>,
): Promise<StartCircleResult> {
  const saved = await saveShelfFirst();
  if (!saved.ok || !saved.manuscriptId || typeof saved.revision !== 'number') {
    return {
      ok: false,
      error:
        saved.error ||
        'Save your book to the shelf before starting a circle. Nothing was changed.',
    };
  }

  try {
    const started = await startAgoraCircle(saved.manuscriptId, saved.revision);
    registerAgoraBookMapping(started.agoraBookId, started.manuscriptId);
    const details = await getAgoraBook(started.agoraBookId);
    setActiveAgoraBook(details);
    return {
      ok: true,
      details,
      storageKey: agoraDeviceStorageKey(started.agoraBookId),
    };
  } catch (err) {
    const status =
      err && typeof err === 'object' && 'status' in err && typeof err.status === 'number'
        ? err.status
        : undefined;
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, error: message, status };
  }
}

export interface UnsyncedSoloPreservation {
  preserved: boolean;
  separateBookId: string;
  separateTitle: string;
  doc: Record<string, unknown>;
}

/**
 * When another device discovers that a solo book has become an Agora book
 * while this device holds unsynced solo edits, produce a clean SEPARATE solo
 * book document with a fresh `meta.bookId` and disambiguated title so the
 * writer's unsynced work is kept safely on device without blindly merging
 * into the live circle.
 */
export function buildPreservedSoloCopy(
  soloDoc: Record<string, unknown>,
  mintBookId: () => string,
  suffix = '(unsynced copy)',
): UnsyncedSoloPreservation {
  const copy = JSON.parse(JSON.stringify(soloDoc)) as Record<string, unknown>;
  const meta =
    copy.meta && typeof copy.meta === 'object' && !Array.isArray(copy.meta)
      ? ({ ...(copy.meta as Record<string, unknown>) } as Record<string, unknown>)
      : {};

  const oldTitle = typeof meta.title === 'string' && meta.title.trim() ? meta.title.trim() : 'Untitled Book';
  const separateBookId = mintBookId();
  const separateTitle = oldTitle.includes(suffix) ? oldTitle : `${oldTitle} ${suffix}`;

  meta.bookId = separateBookId;
  meta.title = separateTitle;
  copy.meta = meta;

  return {
    preserved: true,
    separateBookId,
    separateTitle,
    doc: copy,
  };
}

/** The plain book ids this device knows the shared book by. The house editor keeps its readings under the plain id
 *  whenever the circle's details have not arrived (or failed to), so removal must clear that one too. Its shelf book is
 *  named by the open book, the list or the removal notice, and the device's shelf links say which local book is linked to
 *  it. Call it before the notice and the open book are cleared. */
function plainBookIdsOf(agoraBookId: string): string[] {
  const s = getAgoraState();
  const shelf = new Set(
    [s.activeBook, s.blockingRemoval?.notice, ...s.books].flatMap((b) => (b && b.agoraBookId === agoraBookId && b.manuscriptId ? [b.manuscriptId] : [])),
  );
  if (!shelf.size) return [];
  try {
    const links: unknown = JSON.parse(localStorage.getItem(SHELF_LINKS_KEY) || '{}');
    if (!links || typeof links !== 'object') return [];
    return Object.entries(links as Record<string, { link?: { linkedId?: unknown } } | null>).flatMap(([id, e]) =>
      typeof e?.link?.linkedId === 'string' && shelf.has(e.link.linkedId) ? [id] : [],
    );
  } catch {
    return [];
  }
}

/** Delete all local `agora:<agoraBookId>*` IndexedDB databases & persisted pending state on device. */
export async function wipeAgoraLocalDatabases(
  agoraBookId: string,
  knownSectionKeys: readonly string[] = [],
): Promise<string[]> {
  clearPersistedAgoraBookState(agoraBookId);

  const prefix = agoraDeviceStorageKey(agoraBookId);
  // Stop any in-flight house-editor reading and wipe cached readings for this shared book
  await dropBookCache(prefix).catch(() => undefined);
  for (const id of [agoraBookId, ...plainBookIdsOf(agoraBookId)]) await dropBookCache(id).catch(() => undefined);
  const toDelete = new Set<string>([prefix]);
  for (const key of knownSectionKeys) {
    toDelete.add(`${prefix}~${key}`);
  }

  const idb = typeof indexedDB !== 'undefined' ? indexedDB : undefined;
  if (idb && typeof idb.databases === 'function') {
    try {
      const listed = await idb.databases();
      for (const db of listed) {
        if (db.name && (db.name === prefix || db.name.startsWith(`${prefix}~`))) {
          toDelete.add(db.name);
        }
      }
    } catch {
      /* browser without databases() enumeration; delete known names */
    }
  }

  const deletedDatabases: string[] = [];
  if (idb) {
    for (const name of toDelete) {
      await new Promise<void>((resolve) => {
        try {
          const req = idb.deleteDatabase(name);
          req.onsuccess = () => {
            deletedDatabases.push(name);
            resolve();
          };
          req.onerror = () => resolve();
          req.onblocked = () => resolve();
        } catch {
          resolve();
        }
      });
    }
  }
  return deletedDatabases;
}

/**
 * Deletes every local IndexedDB database belonging to `agora:<agoraBookId>`
 * (both spine and every chapter body), clears persisted pending updates,
 * then acknowledges removal with the server so the blocking notice is cleared permanently.
 */
export async function wipeRemovedAgoraBookFromDevice(
  agoraBookId: string,
  knownSectionKeys: readonly string[] = [],
): Promise<{ deletedDatabases: string[]; acknowledged: boolean }> {
  const deletedDatabases = await wipeAgoraLocalDatabases(agoraBookId, knownSectionKeys);

  let acknowledged = false;
  try {
    const res = await ackAgoraRemoval(agoraBookId);
    acknowledged = res.acknowledged === true;
  } catch {
    acknowledged = false;
  }

  setBlockingRemoval(null, 0);
  setActiveAgoraBook(null);

  return { deletedDatabases, acknowledged };
}
