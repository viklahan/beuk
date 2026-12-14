/**
 * Agora Part 1 — Storage (`agora_docs`), initial conversion (`convertManuscriptToAgora`),
 * and the byte-identical JSON mirror (`mirrorAgoraToManuscript`).
 *
 * Design invariants:
 *  - A book is stored as a spine Y.Doc (`book/<bookId>/spine`) plus one Y.Doc
 *    per section body (`book/<bookId>/sec/<sectionKey>`).
 *  - `convertManuscriptToAgora` verifies the manuscript ETag (forced save first),
 *    externalizes any inline base64 pictures into the owner's `pictures` table,
 *    runs Beuk's own `importBook` once, and writes spine + bodies + owner row atomically.
 *  - After each debounced store of any document in a book, `mirrorAgoraToManuscript`
 *    reassembles the book's v1 JSON via `exportBook` and writes it to `manuscripts.doc`
 *    so exports, beta shares, and backups stay byte-identical to `exportBook`.
 */

import { randomUUID } from 'node:crypto';
import * as Y from 'yjs';
import {
  attachBody,
  bodyEntries,
  exportBook,
  importBook,
  isPicRef,
  PIC_MIN,
  PIC_REF,
  picSwapValue,
  sectionKeys,
} from '../book/editor/index.js';
import type { Db } from '../db.js';
import {
  canonicalBase64Sha,
  collectPicRefs,
  PICTURE_MEDIA_RE,
  writePictureRefs,
} from '../pictures.js';
import {
  sectionDocName,
  spineDocName,
  type AgoraDocRow,
} from './types.js';

/** Maximum Yjs document state size persisted in a single `agora_docs` bytea row (5 MiB). */
export const MAX_AGORA_DOC_STATE_BYTES = 5 * 1024 * 1024;

export interface ConversionResult {
  agoraBookId: string;
  manuscriptId: string;
  revision: number;
  sectionCount: number;
}

export class AgoraConversionError extends Error {
  readonly status: number;
  readonly code: string;
  readonly currentRevision?: number;
  constructor(status: number, code: string, message: string, currentRevision?: number) {
    super(message);
    this.name = 'AgoraConversionError';
    this.status = status;
    this.code = code;
    this.currentRevision = currentRevision;
  }
}

export class AgoraDocTooLargeError extends Error {
  readonly code = 'doc_too_large' as const;
  readonly docName: string;
  readonly actualBytes: number;
  readonly maxBytes: number;
  constructor(docName: string, actualBytes: number, maxBytes = MAX_AGORA_DOC_STATE_BYTES) {
    super(
      `Agora document state for ${docName} exceeds maximum allowed size (${actualBytes} > ${maxBytes})`,
    );
    this.name = 'AgoraDocTooLargeError';
    this.docName = docName;
    this.actualBytes = actualBytes;
    this.maxBytes = maxBytes;
  }
}

/**
 * Extract any inline base64 picture blobs from a book JSON document into the
 * owner's `pictures` table and replace them with lightweight `beuk-pic:<sha256>`
 * references so Yjs `agora_docs` never carry multi-megabyte inline image payloads.
 */
export async function externalizeInlinePictures(
  tx: Db,
  ownerId: string,
  doc: unknown,
): Promise<{ doc: unknown; extractedCount: number }> {
  const found = new Map<string, { mediaType: string; data: string; bytes: number }>();
  const swapped = picSwapValue(doc, (data, owner) => {
    if (data.length < PIC_MIN || isPicRef(data)) return null;
    const mediaType = typeof owner.mediaType === 'string' ? owner.mediaType : '';
    if (!PICTURE_MEDIA_RE.test(mediaType)) return null;
    const checked = canonicalBase64Sha(data);
    if (!checked) return null;
    if (!found.has(checked.sha256)) {
      found.set(checked.sha256, { mediaType, data, bytes: checked.bytes });
    }
    return PIC_REF + checked.sha256;
  });

  for (const [sha256, pic] of found) {
    await tx.query(
      `insert into pictures (user_id, sha256, media_type, byte_size, data)
       values ($1, $2, $3, $4, $5)
       on conflict (user_id, sha256) do update set touched_at = now()`,
      [ownerId, sha256, pic.mediaType, pic.bytes, pic.data],
    );
  }
  return { doc: swapped, extractedCount: found.size };
}

/** Load raw Yjs state bytes for one named Agora document, or null when not stored yet. */
export async function loadAgoraDocState(
  db: Db,
  bookId: string,
  docName: string,
): Promise<Uint8Array | null> {
  const r = await db.query<AgoraDocRow>(
    'select state from agora_docs where book_id = $1 and doc_name = $2',
    [bookId, docName],
  );
  const row = r.rows[0];
  if (!row || !row.state) return null;
  return row.state instanceof Uint8Array ? row.state : new Uint8Array(row.state);
}

/** Upsert a Yjs document's binary state in `agora_docs`. */
export async function storeAgoraDocState(
  db: Db,
  bookId: string,
  docName: string,
  state: Uint8Array,
): Promise<void> {
  if (state.byteLength > MAX_AGORA_DOC_STATE_BYTES) {
    throw new AgoraDocTooLargeError(docName, state.byteLength, MAX_AGORA_DOC_STATE_BYTES);
  }
  await db.query(
    `insert into agora_docs (book_id, doc_name, state, updated_at)
     values ($1, $2, $3, now())
     on conflict (book_id, doc_name)
     do update set state = excluded.state, updated_at = now()`,
    [bookId, docName, Buffer.from(state)],
  );
}

/**
 * Assemble a complete v3 book (spine + all attached section bodies) from `agora_docs`
 * and optionally overlay live in-memory docs from the Agora hub before calling `exportBook`.
 */
export async function assembleAgoraBook(
  db: Db,
  bookId: string,
  liveDocs?: ReadonlyMap<string, Y.Doc>,
): Promise<{ spine: Y.Doc; exported: Record<string, unknown>; exportedJson: string }> {
  const rows = await db.query<{ doc_name: string; state: Buffer | Uint8Array }>(
    'select doc_name, state from agora_docs where book_id = $1',
    [bookId],
  );
  const byName = new Map<string, Uint8Array>();
  for (const row of rows.rows) {
    const bytes = row.state instanceof Uint8Array ? row.state : new Uint8Array(row.state);
    byName.set(row.doc_name, bytes);
  }

  const sName = spineDocName(bookId);
  const liveSpine = liveDocs?.get(sName);
  const spine = new Y.Doc();
  if (liveSpine) {
    Y.applyUpdate(spine, Y.encodeStateAsUpdate(liveSpine));
  } else {
    const spineBytes = byName.get(sName);
    if (!spineBytes) {
      throw new Error(`agora spine document missing for book ${bookId}`);
    }
    Y.applyUpdate(spine, spineBytes);
  }

  // Attach every section body referenced by the spine (and any stored section docs).
  const keys = sectionKeys(spine);
  for (const key of keys) {
    const dName = sectionDocName(bookId, key);
    const liveBody = liveDocs?.get(dName);
    const storedBody = byName.get(dName);
    if (liveBody) {
      const copy = new Y.Doc();
      Y.applyUpdate(copy, Y.encodeStateAsUpdate(liveBody));
      attachBody(spine, key, copy);
    } else if (storedBody) {
      const body = new Y.Doc();
      Y.applyUpdate(body, storedBody);
      attachBody(spine, key, body);
    }
  }

  const exported = exportBook(spine) as Record<string, unknown>;
  const exportedJson = JSON.stringify(exported);
  return { spine, exported, exportedJson };
}

/**
 * Mirror the Agora book's current Yjs state into the owner's `manuscripts.doc` row.
 * Guarantees byte-identical JSON to `exportBook` and refreshes `manuscript_pictures`
 * references inside the owner's store.
 */
export async function mirrorAgoraToManuscript(
  db: Db,
  bookId: string,
  liveDocs?: ReadonlyMap<string, Y.Doc>,
): Promise<{ manuscriptId: string; revision: number; exportedJson: string } | null> {
  const meta = await db.query<{ manuscript_id: string; owner_id: string }>(
    'select manuscript_id, owner_id from agora_books where id = $1',
    [bookId],
  );
  const row = meta.rows[0];
  if (!row) return null;

  const { exported, exportedJson } = await assembleAgoraBook(db, bookId, liveDocs);
  const title =
    typeof (exported.meta as Record<string, unknown> | undefined)?.title === 'string' &&
    String((exported.meta as Record<string, unknown>).title).trim()
      ? String((exported.meta as Record<string, unknown>).title).trim()
      : null;

  const refs = collectPicRefs(exported);
  const updated = await db.tx(async (tx) => {
    const res = await tx.query<{ revision: number }>(
      `update manuscripts
       set doc = $2::jsonb,
           title = coalesce($3, title),
           revision = revision + 1,
           updated_at = now()
       where id = $1 and user_id = $4
       returning revision`,
      [row.manuscript_id, exportedJson, title, row.owner_id],
    );
    const rev = res.rows[0]?.revision;
    if (rev !== undefined) {
      // Only write picture refs that exist in the owner's picture store so mirror never fails on FK.
      if (refs.length) {
        const present = await tx.query<{ sha256: string }>(
          'select sha256 from pictures where user_id = $1 and sha256 = any($2::text[])',
          [row.owner_id, refs],
        );
        const validRefs = present.rows.map((p) => p.sha256);
        await writePictureRefs(tx, row.manuscript_id, row.owner_id, validRefs);
      } else {
        await writePictureRefs(tx, row.manuscript_id, row.owner_id, []);
      }
    }
    return rev;
  });

  if (updated === undefined) return null;
  return { manuscriptId: row.manuscript_id, revision: updated, exportedJson };
}

/**
 * Convert an owned shelf manuscript into an Agora circle once.
 *
 * Requires `expectedRevision` matching the shelf's current ETag/revision so a
 * device must force-save its latest edits before starting the circle.
 */
export async function convertManuscriptToAgora(
  db: Db,
  manuscriptId: string,
  ownerId: string,
  expectedRevision: number,
): Promise<ConversionResult> {
  if (!Number.isInteger(expectedRevision) || expectedRevision < 1) {
    throw new AgoraConversionError(
      400,
      'invalid_revision',
      'A valid manuscript revision (If-Match ETag) is required before starting a circle.',
    );
  }

  return db.tx(async (tx) => {
    const existing = await tx.query<{ id: string }>(
      'select id from agora_books where manuscript_id = $1',
      [manuscriptId],
    );
    if (existing.rows[0]) {
      throw new AgoraConversionError(
        409,
        'already_agora',
        'This book is already in an Agora circle.',
      );
    }

    const msRes = await tx.query<{ id: string; user_id: string; doc: unknown; revision: number }>(
      'select id, user_id, doc, revision from manuscripts where id = $1 and user_id = $2',
      [manuscriptId, ownerId],
    );
    const ms = msRes.rows[0];
    if (!ms) {
      throw new AgoraConversionError(404, 'not_found', 'Manuscript not found.');
    }
    if (ms.revision !== expectedRevision) {
      throw new AgoraConversionError(
        409,
        'revision_mismatch',
        'The shelf copy changed before the circle could start. Save your latest changes and try again.',
        ms.revision,
      );
    }

    const rawDoc = typeof ms.doc === 'string' ? (JSON.parse(ms.doc) as unknown) : ms.doc;
    const { doc: lightweightDoc } = await externalizeInlinePictures(tx, ownerId, rawDoc);
    const refs = collectPicRefs(lightweightDoc);
    if (refs.length) {
      const present = await tx.query<{ sha256: string }>(
        'select sha256 from pictures where user_id = $1 and sha256 = any($2::text[])',
        [ownerId, refs],
      );
      await writePictureRefs(tx, manuscriptId, ownerId, present.rows.map((p) => p.sha256));
    }

    const imported = importBook(lightweightDoc);
    const spine = imported.ydoc;

    const agoraBookId = randomUUID();
    await tx.query(
      `insert into agora_books (id, manuscript_id, owner_id, created_at)
       values ($1, $2, $3, now())`,
      [agoraBookId, manuscriptId, ownerId],
    );
    await tx.query(
      `insert into agora_members (book_id, user_id, role, invited_by, added_at)
       values ($1, $2, 'owner', $2, now())`,
      [agoraBookId, ownerId],
    );

    const spineBytes = Y.encodeStateAsUpdate(spine);
    await storeAgoraDocState(tx, agoraBookId, spineDocName(agoraBookId), spineBytes);

    let sectionCount = 0;
    for (const [secKey, body] of bodyEntries(spine)) {
      const bodyBytes = Y.encodeStateAsUpdate(body);
      await storeAgoraDocState(tx, agoraBookId, sectionDocName(agoraBookId, secKey), bodyBytes);
      sectionCount++;
    }

    return {
      agoraBookId,
      manuscriptId,
      revision: ms.revision,
      sectionCount,
    };
  });
}

/** Debounced per-book store + mirror coordinator used by the Agora hub. */
export class DebouncedAgoraStore {
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  /** The state each waiting timer would store, so flushAll can store it instead of dropping it. */
  private readonly queued = new Map<string, { bookId: string; docName: string; state: Uint8Array }>();
  private readonly pending = new Map<string, Promise<void>>();
  private readonly mirrorTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly mirrorPending = new Map<string, Promise<void>>();

  constructor(
    private readonly db: Db,
    private readonly debounceMs: number,
    private readonly getLiveDocs: (bookId: string) => ReadonlyMap<string, Y.Doc>,
  ) {}

  async storeNow(
    bookId: string,
    docName: string,
    state: Uint8Array,
    opts?: { mirrorImmediately?: boolean },
  ): Promise<void> {
    await storeAgoraDocState(this.db, bookId, docName, state);
    if (opts?.mirrorImmediately === false) {
      this.scheduleMirror(bookId);
    } else {
      await mirrorAgoraToManuscript(this.db, bookId, this.getLiveDocs(bookId));
    }
  }

  /** Coalesce manuscript JSON mirror writes per book so multi-chapter reconnect bursts mirror once. */
  scheduleMirror(bookId: string): void {
    const prev = this.mirrorTimers.get(bookId);
    if (prev) clearTimeout(prev);
    const timer = setTimeout(() => this.runMirror(bookId), Math.max(this.debounceMs, 50));
    timer.unref?.();
    this.mirrorTimers.set(bookId, timer);
  }

  private runMirror(bookId: string): void {
    this.mirrorTimers.delete(bookId);
    const job = mirrorAgoraToManuscript(this.db, bookId, this.getLiveDocs(bookId))
      .then(() => undefined)
      .catch((err) => {
        console.error('[agora] coalesced mirror failed', { bookId, err });
      });
    this.mirrorPending.set(bookId, job);
    void job.finally(() => {
      if (this.mirrorPending.get(bookId) === job) this.mirrorPending.delete(bookId);
    });
  }

  scheduleStore(bookId: string, docName: string, state: Uint8Array): void {
    const key = `${bookId}:${docName}`;
    const prev = this.timers.get(key);
    if (prev) clearTimeout(prev);
    this.queued.set(key, { bookId, docName, state });
    const timer = setTimeout(() => this.runQueued(key), this.debounceMs);
    timer.unref?.();
    this.timers.set(key, timer);
  }

  /** Cancel queued debounced writes for a book that is being closed or deleted. */
  cancelBook(bookId: string): void {
    const prefix = `${bookId}:`;
    for (const [key, timer] of [...this.timers]) {
      if (key.startsWith(prefix)) {
        clearTimeout(timer);
        this.timers.delete(key);
        this.queued.delete(key);
      }
    }
    const mTimer = this.mirrorTimers.get(bookId);
    if (mTimer) {
      clearTimeout(mTimer);
      this.mirrorTimers.delete(bookId);
    }
  }

  private runQueued(key: string): void {
    this.timers.delete(key);
    const q = this.queued.get(key);
    this.queued.delete(key);
    if (!q) return;
    const job = this.storeNow(q.bookId, q.docName, q.state).catch((err) => {
      console.error('[agora] debounced store failed', { bookId: q.bookId, docName: q.docName, err });
    });
    this.pending.set(key, job);
    void job.finally(() => {
      if (this.pending.get(key) === job) this.pending.delete(key);
    });
  }

  /** Stores every state still waiting for its timer, then waits for every store & mirror in flight. */
  async flushAll(): Promise<void> {
    for (const [key, timer] of [...this.timers]) {
      clearTimeout(timer);
      this.runQueued(key);
    }
    await Promise.allSettled([...this.pending.values()]);
    for (const [bookId, timer] of [...this.mirrorTimers]) {
      clearTimeout(timer);
      this.runMirror(bookId);
    }
    await Promise.allSettled([...this.mirrorPending.values()]);
  }
}
