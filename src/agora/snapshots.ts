/**
 * Agora Part 1 — Server-held History snapshots and owner-only in-place restore.
 *
 * Authority: 2026-11-25-agora-design.md ("History and restore", "Use on every chapter"):
 *  - Snapshots live on the server (`agora_snapshots`) so one shared history exists
 *    for the circle, not per-device snapshots.
 *  - Restoring a snapshot is owner-only, requires confirmation, takes a
 *    `pre_restore` snapshot of the live book first, and writes the restored state
 *    into the live spine + chapter Y.Docs IN PLACE (never swapping IDs or kicking
 *    connected writers off), so everyone sees it as one attributed edit.
 *  - Before a multi-chapter write ("Use on every chapter"), the client calls
 *    `createAgoraSnapshot(..., 'chapterop')` synchronously and waits for the
 *    server to confirm it is stored before writing.
 */

import { randomUUID } from 'node:crypto';
import * as Y from 'yjs';
import {
  insertSectionsAt,
  keyOfId,
  removeSection,
  sectionByKey,
  sectionFields,
  sectionKeys,
  setSectionOrder,
  TEXT,
  escKey,
  writeChanges,
} from '../book/editor/index.js';
import type { Db } from '../db.js';
import { displayNameFromEmail } from './access.js';
import { assembleAgoraBook, mirrorAgoraToManuscript } from './storage.js';
import {
  replaceBodyFragmentText,
  type OpenDirectConnection,
} from './threeWay.js';
import {
  sectionDocName,
  spineDocName,
  type AgoraSnapshotKind,
  type AgoraSnapshotMeta,
} from './types.js';

export type SnapshotKind = AgoraSnapshotKind;
export type SnapshotSummary = AgoraSnapshotMeta;

function countBookWords(doc: Record<string, unknown>): number {
  const sections = Array.isArray(doc.sections) ? doc.sections : [];
  let total = 0;
  for (const s of sections) {
    if (s && typeof s === 'object' && typeof (s as { content?: unknown }).content === 'string') {
      const text = ((s as { content: string }).content).trim();
      if (text) total += text.split(/\s+/).length;
    }
  }
  return total;
}

/**
 * Take a server-held snapshot of the Agora book right now and wait for Postgres
 * to commit it before returning.
 */
export async function createAgoraSnapshot(
  db: Db,
  bookId: string,
  createdBy: string | null,
  kind: SnapshotKind,
  label: string,
  liveDocs?: ReadonlyMap<string, Y.Doc>,
): Promise<SnapshotSummary> {
  const { exported, exportedJson } = await assembleAgoraBook(db, bookId, liveDocs);
  const words = countBookWords(exported);
  const id = randomUUID();
  const cleanLabel = label.trim().slice(0, 140) || defaultLabelForKind(kind);

  const r = await db.query<{
    id: string;
    book_id: string;
    created_by: string | null;
    kind: SnapshotKind;
    label: string;
    words: number;
    created_at: string;
  }>(
    `insert into agora_snapshots (id, book_id, created_by, kind, label, doc, words, created_at)
     values ($1, $2, $3, $4, $5, $6::jsonb, $7, now())
     returning id, book_id, created_by, kind, label, words, created_at`,
    [id, bookId, createdBy, kind, cleanLabel, exportedJson, words],
  );
  const row = r.rows[0]!;
  let createdByEmail: string | null = null;
  if (row.created_by) {
    const u = await db.query<{ email: string }>('select email from users where id = $1', [row.created_by]);
    createdByEmail = u.rows[0]?.email ?? null;
  }
  return {
    id: row.id,
    bookId: row.book_id,
    createdBy: row.created_by,
    createdByEmail,
    createdByName: createdByEmail ? displayNameFromEmail(createdByEmail) || createdByEmail : null,
    kind: row.kind,
    label: row.label,
    words: row.words,
    wordCount: row.words,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

function defaultLabelForKind(kind: SnapshotKind): string {
  switch (kind) {
    case 'chapterop':
      return 'Before chapter-wide update';
    case 'pre_restore':
      return 'Before restore';
    case 'manual':
      return 'Manual snapshot';
    default:
      return 'Automatic snapshot';
  }
}

/** List server-held snapshots for an Agora book (newest first). */
export async function listAgoraSnapshots(
  db: Db,
  bookId: string,
  limit = 60,
): Promise<SnapshotSummary[]> {
  const r = await db.query<{
    id: string;
    book_id: string;
    created_by: string | null;
    created_by_email: string | null;
    kind: SnapshotKind;
    label: string;
    words: number;
    created_at: string;
  }>(
    `select s.id, s.book_id, s.created_by, u.email as created_by_email,
            s.kind, s.label, s.words, s.created_at
     from agora_snapshots s
     left join users u on u.id = s.created_by
     where s.book_id = $1
     order by s.created_at desc
     limit $2`,
    [bookId, Math.max(1, Math.min(limit, 200))],
  );
  return r.rows.map((row) => ({
    id: row.id,
    bookId: row.book_id,
    createdBy: row.created_by,
    createdByEmail: row.created_by_email,
    createdByName: row.created_by_email
      ? displayNameFromEmail(row.created_by_email) || row.created_by_email
      : null,
    kind: row.kind,
    label: row.label,
    words: row.words,
    wordCount: row.words,
    createdAt: new Date(row.created_at).toISOString(),
  }));
}

/** Fetch one snapshot's full document JSON. */
export async function getAgoraSnapshot(
  db: Db,
  bookId: string,
  snapshotId: string,
): Promise<(SnapshotSummary & { doc: Record<string, unknown> }) | null> {
  const r = await db.query<{
    id: string;
    book_id: string;
    created_by: string | null;
    created_by_email: string | null;
    kind: SnapshotKind;
    label: string;
    doc: unknown;
    words: number;
    created_at: string;
  }>(
    `select s.id, s.book_id, s.created_by, u.email as created_by_email,
            s.kind, s.label, s.doc, s.words, s.created_at
     from agora_snapshots s
     left join users u on u.id = s.created_by
     where s.book_id = $1 and s.id = $2`,
    [bookId, snapshotId],
  );
  const row = r.rows[0];
  if (!row) return null;
  const doc = (typeof row.doc === 'string' ? JSON.parse(row.doc) : row.doc) as Record<string, unknown>;
  return {
    id: row.id,
    bookId: row.book_id,
    createdBy: row.created_by,
    createdByEmail: row.created_by_email,
    createdByName: row.created_by_email
      ? displayNameFromEmail(row.created_by_email) || row.created_by_email
      : null,
    kind: row.kind,
    label: row.label,
    words: row.words,
    wordCount: row.words,
    createdAt: new Date(row.created_at).toISOString(),
    doc,
  };
}

export interface RestoreResult {
  restoredSnapshotId: string;
  preRestoreSnapshot: SnapshotSummary;
  sectionCount: number;
}

/**
 * Owner-only in-place restore of a server-held snapshot into live Agora docs.
 *
 * 1. Captures a `pre_restore` snapshot of the current live book first.
 * 2. Writes meta + section structure + section bodies into the live Y.Docs via
 *    `openDirectConnection` so every connected writer receives the restore as
 *    an attributed edit on the same Agora book ID.
 * 3. Updates the JSON mirror in `manuscripts.doc`.
 */
export async function restoreAgoraSnapshotInPlace(
  db: Db,
  bookId: string,
  snapshotId: string,
  ownerId: string,
  openDirectConnection: OpenDirectConnection,
  getLiveDocs: (bookId: string) => ReadonlyMap<string, Y.Doc>,
): Promise<RestoreResult> {
  const target = await getAgoraSnapshot(db, bookId, snapshotId);
  if (!target) {
    throw new Error('Snapshot not found');
  }

  // 1. Always take a pre-restore safety snapshot before overwriting live docs.
  const preRestoreSnapshot = await createAgoraSnapshot(
    db,
    bookId,
    ownerId,
    'pre_restore',
    `Before restoring "${target.label}"`,
    getLiveDocs(bookId),
  );

  const targetDoc = target.doc;
  const targetSections = Array.isArray(targetDoc.sections)
    ? targetDoc.sections.filter((s): s is Record<string, unknown> => typeof s === 'object' && s !== null)
    : [];

  const bodyWrites: Array<{ key: string; content: string }> = [];

  const ctx = { source: 'agora:restore', actorUserId: ownerId, snapshotId };
  // M-6 (round-5 review): every connection the overwrite needs is opened first (each may load from the database); then
  // the book is read from those live docs and overwritten with no I/O between the read and the writes, so a
  // co-author's edit that lands meanwhile is in the read, and the checkpoint is brought up to it (step 4).
  const spineConn = await openDirectConnection(spineDocName(bookId), ctx);
  const bodyConns = new Map<string, Awaited<ReturnType<OpenDirectConnection>>>();
  let before: Awaited<ReturnType<typeof assembleAgoraBook>>;
  try {
    for (const key of sectionKeys(spineConn.document)) {
      bodyConns.set(key, await openDirectConnection(sectionDocName(bookId, key), ctx));
    }
    before = await assembleAgoraBook(db, bookId, getLiveDocs(bookId));
    const currentExported = before.exported;

    // 2. Write spine meta & section list in place.
    await spineConn.transact((spine) => {
      writeChanges(spine, currentExported, targetDoc);

      const targetIds = new Set<string>();
      for (const s of targetSections) {
        if (typeof s.id === 'string') targetIds.add(s.id);
      }

      // Remove live sections that did not exist in the snapshot.
      for (const existingKey of [...sectionKeys(spine)]) {
        const sec = sectionByKey(spine, existingKey);
        const existingId = sec instanceof Y.Map ? sec.get('id') : undefined;
        if (typeof existingId !== 'string' || !targetIds.has(existingId)) {
          removeSection(spine, existingKey);
        }
      }

      // Restore or create every section in snapshot order.
      const finalOrderKeys: string[] = [];
      for (let i = 0; i < targetSections.length; i++) {
        const sec = targetSections[i]!;
        const secId = typeof sec.id === 'string' ? sec.id : null;
        const existingKey = secId ? keyOfId(spine, secId) : null;

        if (existingKey) {
          const secMap = sectionByKey(spine, existingKey);
          if (secMap instanceof Y.Map) {
            // Remove fields absent in snapshot (except TEXT marker).
            for (const [k] of sectionFields(secMap)) {
              if (!Object.hasOwn(sec, k)) secMap.delete(escKey(k));
            }
            for (const [k, v] of Object.entries(sec)) {
              if (k === 'content' && typeof v === 'string') {
                secMap.set(TEXT, true);
                secMap.delete('content');
              } else {
                secMap.set(escKey(k), structuredClone(v));
              }
            }
          }
          finalOrderKeys.push(existingKey);
          if (typeof sec.content === 'string') {
            bodyWrites.push({ key: existingKey, content: sec.content });
          }
        } else {
          const inserted = insertSectionsAt(spine, sectionKeys(spine).length, [sec]);
          const createdKey = inserted[0];
          if (createdKey) {
            finalOrderKeys.push(createdKey);
            if (typeof sec.content === 'string') {
              bodyWrites.push({ key: createdKey, content: sec.content });
            }
          }
        }
      }

      if (finalOrderKeys.length > 0) {
        setSectionOrder(spine, finalOrderKeys);
      }
    });

    // 3. Write every chapter body that already had a connection, still with no I/O in between.
    for (const bw of bodyWrites) {
      const conn = bodyConns.get(bw.key);
      if (conn) await conn.transact((bodyDoc) => replaceBodyFragmentText(bodyDoc, bw.content));
    }
  } finally {
    await spineConn.disconnect();
    for (const conn of bodyConns.values()) await conn.disconnect();
  }

  // 3b. A chapter the restore created has a new document: nobody could write it before the spine named it.
  for (const bw of bodyWrites) {
    if (bodyConns.has(bw.key)) continue;
    const bodyConn = await openDirectConnection(sectionDocName(bookId, bw.key), ctx);
    try {
      await bodyConn.transact((bodyDoc) => replaceBodyFragmentText(bodyDoc, bw.content));
    } finally {
      await bodyConn.disconnect();
    }
  }

  // 4. The checkpoint was taken before the connections opened; an edit that landed since is in `before`.
  let preRestore = preRestoreSnapshot;
  const words = countBookWords(before.exported);
  const caughtUp = await db.query<{ id: string }>(
    'update agora_snapshots set doc = $1::jsonb, words = $2 where id = $3 and doc is distinct from $1::jsonb returning id',
    [before.exportedJson, words, preRestoreSnapshot.id],
  );
  if (caughtUp.rows.length > 0) preRestore = { ...preRestoreSnapshot, words };

  // 5. Refresh the owner's `manuscripts.doc` mirror immediately.
  await mirrorAgoraToManuscript(db, bookId, getLiveDocs(bookId));

  return {
    restoredSnapshotId: snapshotId,
    preRestoreSnapshot: preRestore,
    sectionCount: targetSections.length,
  };
}
