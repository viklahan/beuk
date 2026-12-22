/**
 * Agora Part 1 — Three-way outside write (`applyThreeWayManuscriptWrite` and
 * `applyOutsideWriteToAgoraIfNeeded`).
 *
 * Authority: 2026-11-25-agora-design.md ("Outside writers (MCP and Aris)"):
 *  - An outside writer (MCP `PUT /api/manuscripts/:id` or Aris-approved text)
 *    reads a book at revision R, modifies some chapters or meta fields, and
 *    submits the edited copy alongside its base copy (from revision R).
 *  - Instead of replacing the book wholesale (which would wipe concurrent live
 *    typing), we diff the incoming copy against its base, and apply ONLY the
 *    deltas through the Agora hub's `openDirectConnection` into the live Y.Docs.
 *  - Inside any changed section body, we perform a character/paragraph-level
 *    three-way merge against the live text so concurrent live typing in other
 *    sentences or paragraphs stays intact.
 */

import * as Y from 'yjs';
import { prosemirrorToYXmlFragment } from 'y-prosemirror';
import {
  BODY_ROOT,
  escKey,
  fragmentText,
  insertSectionsAt,
  keyOfId,
  markBodyKnown,
  removeSection,
  sectionByKey,
  sectionKeys,
  setSectionOrder,
  TEXT,
  toDoc,
  writeChanges,
} from '../book/editor/index.js';
import type { Db } from '../db.js';
import { mirrorAgoraToManuscript } from './storage.js';
import { sectionDocName, spineDocName } from './types.js';

export const OUTSIDE_WRITE_ORIGIN = 'agora:outside-write';

export interface DirectConnectionHandle {
  document: Y.Doc;
  transact: (fn: (doc: Y.Doc) => void) => Promise<void> | void;
  disconnect: () => Promise<void> | void;
}

export type OpenDirectConnection = (
  docName: string,
  context?: Record<string, unknown>,
) => Promise<DirectConnectionHandle>;

/**
 * Simple deterministic three-way text merge:
 *  - If `incoming === base`, no change (returns `live`).
 *  - If `live === base`, incoming cleanly replaces (`incoming`).
 *  - If `live === incoming`, already identical (`live`).
 *  - Otherwise, compute the common prefix and suffix between `base` and `incoming`
 *    to isolate the incoming edit span `(baseStart..baseEnd -> replacement)`, and
 *    locate that edit relative to `live` (if untouched in `live`, apply it while
 *    preserving concurrent edits elsewhere; if overlapping, keep both with a
 *    clean boundary so neither writer's words are silently erased).
 */
export function mergeSectionTextThreeWay(base: string, live: string, incoming: string): string {
  if (incoming === base) return live;
  if (live === base) return incoming;
  if (live === incoming) return live;

  // Paragraph-level three-way merge when both sides share paragraph boundaries.
  const baseParas = base.split('\n\n');
  const liveParas = live.split('\n\n');
  const incParas = incoming.split('\n\n');

  if (baseParas.length === liveParas.length && baseParas.length === incParas.length) {
    const mergedParas = baseParas.map((bp, idx) =>
      mergeSpanThreeWay(bp, liveParas[idx]!, incParas[idx]!),
    );
    return mergedParas.join('\n\n');
  }

  return mergeSpanThreeWay(base, live, incoming);
}

function mergeSpanThreeWay(base: string, live: string, incoming: string): string {
  if (incoming === base) return live;
  if (live === base) return incoming;
  if (live === incoming) return live;

  // Find minimal edit in base -> incoming
  let incPre = 0;
  const minBI = Math.min(base.length, incoming.length);
  while (incPre < minBI && base[incPre] === incoming[incPre]) incPre++;

  let incSuf = 0;
  while (
    incSuf < base.length - incPre &&
    incSuf < incoming.length - incPre &&
    base[base.length - 1 - incSuf] === incoming[incoming.length - 1 - incSuf]
  ) {
    incSuf++;
  }

  const incBaseStart = incPre;
  const incBaseEnd = base.length - incSuf;
  const incInserted = incoming.slice(incPre, incoming.length - incSuf);

  // Find minimal edit in base -> live
  let livePre = 0;
  const minBL = Math.min(base.length, live.length);
  while (livePre < minBL && base[livePre] === live[livePre]) livePre++;

  let liveSuf = 0;
  while (
    liveSuf < base.length - livePre &&
    liveSuf < live.length - livePre &&
    base[base.length - 1 - liveSuf] === live[live.length - 1 - liveSuf]
  ) {
    liveSuf++;
  }

  const liveBaseStart = livePre;
  const liveBaseEnd = base.length - liveSuf;
  const liveInserted = live.slice(livePre, live.length - liveSuf);

  // Disjoint edit: incoming strictly before live
  if (incBaseEnd <= liveBaseStart) {
    return (
      base.slice(0, incBaseStart) +
      incInserted +
      base.slice(incBaseEnd, liveBaseStart) +
      liveInserted +
      base.slice(liveBaseEnd)
    );
  }

  // Disjoint edit: live strictly before incoming
  if (liveBaseEnd <= incBaseStart) {
    return (
      base.slice(0, liveBaseStart) +
      liveInserted +
      base.slice(liveBaseEnd, incBaseStart) +
      incInserted +
      base.slice(incBaseEnd)
    );
  }

  // Overlapping region: preserve live typing and append incoming's new text if distinct.
  const prefix = base.slice(0, Math.min(liveBaseStart, incBaseStart));
  const suffix = base.slice(Math.max(liveBaseEnd, incBaseEnd));
  const liveMid = live.slice(prefix.length, live.length - suffix.length);
  const incMid = incoming.slice(prefix.length, incoming.length - suffix.length);
  if (liveMid.includes(incMid)) return live;
  if (incMid.includes(liveMid)) return incoming;
  const joiner = liveMid.endsWith(' ') || incMid.startsWith(' ') || !liveMid || !incMid ? '' : ' ';
  return `${prefix}${liveMid}${joiner}${incMid}${suffix}`;
}

/** Replace the ProseMirror fragment inside a section body Y.Doc with `nextText`. */
export function replaceBodyFragmentText(bodyDoc: Y.Doc, nextText: string): void {
  const frag = bodyDoc.getXmlFragment(BODY_ROOT);
  const pmDoc = toDoc(nextText);
  if (frag.length > 0) frag.delete(0, frag.length);
  prosemirrorToYXmlFragment(pmDoc, frag);
  markBodyKnown(bodyDoc);
}

interface RawSection {
  id?: string;
  content?: unknown;
  [k: string]: unknown;
}

function asSectionList(doc: Record<string, unknown>): RawSection[] {
  return Array.isArray(doc.sections)
    ? doc.sections.filter((s): s is RawSection => typeof s === 'object' && s !== null)
    : [];
}

export interface ThreeWayWriteResult {
  metaKeysWritten: string[];
  sectionsUpdated: string[];
  sectionsInserted: number;
  sectionsRemoved: number;
}

/**
 * Apply an outside writer's `incomingDoc` (based on `baseDoc`) into a live Agora
 * book through `openDirectConnection`.
 */
export async function applyThreeWayManuscriptWrite(
  bookId: string,
  baseDoc: Record<string, unknown>,
  incomingDoc: Record<string, unknown>,
  openDirectConnection: OpenDirectConnection,
  actorContext: Record<string, unknown> = { source: OUTSIDE_WRITE_ORIGIN },
): Promise<ThreeWayWriteResult> {
  const result: ThreeWayWriteResult = {
    metaKeysWritten: [],
    sectionsUpdated: [],
    sectionsInserted: 0,
    sectionsRemoved: 0,
  };

  const baseSections = asSectionList(baseDoc);
  const incomingSections = asSectionList(incomingDoc);
  const baseById = new Map<string, RawSection>();
  for (const s of baseSections) {
    if (typeof s.id === 'string') baseById.set(s.id, s);
  }
  const incomingById = new Map<string, RawSection>();
  for (const s of incomingSections) {
    if (typeof s.id === 'string') incomingById.set(s.id, s);
  }

  // Track which section keys need body updates once the spine transaction completes.
  const bodyUpdates: Array<{ sectionKey: string; sectionId: string; baseText: string; incomingText: string }> = [];
  const newSectionBodies: Array<{ sectionKey: string; text: string }> = [];

  const spineConn = await openDirectConnection(spineDocName(bookId), actorContext);
  try {
    await spineConn.transact((spine) => {
      // 1. Field-level three-way merge for top-level metadata (`meta` map).
      result.metaKeysWritten = writeChanges(spine, baseDoc, incomingDoc);

      // 2. Remove sections deleted by the outside writer (present in base, absent in incoming).
      for (const [id] of baseById) {
        if (!incomingById.has(id)) {
          const key = keyOfId(spine, id);
          if (key) {
            removeSection(spine, key);
            result.sectionsRemoved++;
          }
        }
      }

      // 3. Update existing sections' fields & schedule body merges; insert brand-new sections.
      for (let i = 0; i < incomingSections.length; i++) {
        const inc = incomingSections[i]!;
        const id = typeof inc.id === 'string' ? inc.id : null;
        const base = id ? baseById.get(id) : undefined;
        const existingKey = id ? keyOfId(spine, id) : null;

        if (existingKey) {
          const secMap = sectionByKey(spine, existingKey);
          if (secMap instanceof Y.Map) {
            // Apply changed non-content fields only (3-way at field granularity).
            const baseKeys = new Set(base ? Object.keys(base) : []);
            const incKeys = new Set(Object.keys(inc));
            const allKeys = new Set([...baseKeys, ...incKeys]);
            for (const k of allKeys) {
              if (k === 'content') continue;
              const bv = base ? base[k] : undefined;
              const iv = inc[k];
              if (JSON.stringify(bv) === JSON.stringify(iv)) continue;
              const ek = escKey(k);
              if (iv === undefined) secMap.delete(ek);
              else secMap.set(ek, structuredClone(iv));
            }
            // Queue text body 3-way merge if content string changed vs base.
            const baseText = typeof base?.content === 'string' ? base.content : '';
            const incText = typeof inc.content === 'string' ? inc.content : '';
            if (incText !== baseText && secMap.get(TEXT) === true) {
              bodyUpdates.push({
                sectionKey: existingKey,
                sectionId: id!,
                baseText,
                incomingText: incText,
              });
            } else if (typeof inc.content !== 'string' && JSON.stringify(base?.content) !== JSON.stringify(inc.content)) {
              // Non-string content stored directly in section map.
              if (inc.content === undefined) secMap.delete('content');
              else secMap.set('content', structuredClone(inc.content));
            }
          }
        } else {
          // Brand-new section introduced by the outside writer.
          const insertIdx = Math.min(i, sectionKeys(spine).length);
          const createdKeys = insertSectionsAt(spine, insertIdx, [inc]);
          const createdKey = createdKeys[0];
          if (createdKey) {
            result.sectionsInserted++;
            if (typeof inc.content === 'string') {
              newSectionBodies.push({ sectionKey: createdKey, text: inc.content });
            }
          }
        }
      }

      // 4. Carry a move: when the outside writer put the sections both copies hold in another order, take that order.
      //    A section only the live book holds keeps its slot; with no move, a live writer's own move stands.
      const kept = (list: RawSection[], other: Map<string, RawSection>) =>
        list.flatMap((s) => (typeof s.id === 'string' && other.has(s.id) ? [s.id] : []));
      if (kept(baseSections, incomingById).join('\n') !== kept(incomingSections, baseById).join('\n')) {
        setSectionOrder(
          spine,
          incomingSections.flatMap((s) => (typeof s.id === 'string' ? (keyOfId(spine, s.id) ?? []) : [])),
        );
      }
    });

    // 5. Write brand-new section bodies while the spine is still open. Closing any of these connections stores and
    //    mirrors the WHOLE book, which cannot be exported while the spine names a section whose text has not arrived:
    //    so every new body is written first, and only then is anything closed.
    const opened: DirectConnectionHandle[] = [];
    try {
      for (const nb of newSectionBodies) {
        const conn = await openDirectConnection(sectionDocName(bookId, nb.sectionKey), actorContext);
        opened.push(conn);
        await conn.transact((bodyDoc) => {
          replaceBodyFragmentText(bodyDoc, nb.text);
        });
      }
    } finally {
      for (const conn of opened) await conn.disconnect();
    }
  } finally {
    await spineConn.disconnect();
  }

  // 6. Three-way merge changed section bodies against live Y.Doc content.
  for (const upd of bodyUpdates) {
    const conn = await openDirectConnection(sectionDocName(bookId, upd.sectionKey), actorContext);
    try {
      await conn.transact((bodyDoc) => {
        const frag = bodyDoc.getXmlFragment(BODY_ROOT);
        const liveText = frag.length > 0 ? fragmentText(frag, upd.sectionId) : '';
        const merged = mergeSectionTextThreeWay(upd.baseText, liveText, upd.incomingText);
        if (merged !== liveText) {
          replaceBodyFragmentText(bodyDoc, merged);
          result.sectionsUpdated.push(upd.sectionId);
        }
      });
    } finally {
      await conn.disconnect();
    }
  }

  return result;
}

export interface OutsideWriteHubLike {
  openDirectConnection: OpenDirectConnection;
  getLiveDocsForBook: (bookId: string) => ReadonlyMap<string, Y.Doc>;
}

/**
 * Intercept `PUT /api/manuscripts/:id` (used by MCP `update_chapter` and Aris)
 * when the target manuscript belongs to an active Agora circle:
 *  - If not an Agora book, returns `{ isAgora: false }` so the normal solo PUT runs untouched.
 *  - If an Agora book, diffs `incomingDoc` against `baseDoc` (stored `manuscripts.doc`),
 *    merges ONLY the deltas into live Y.Docs via `hub.openDirectConnection`, broadcasts
 *    them to connected writers, and mirrors the merged result back into `manuscripts.doc`.
 */
export async function applyOutsideWriteToAgoraIfNeeded(opts: {
  db: Db;
  hub: OutsideWriteHubLike;
  manuscriptId: string;
  baseDoc: Record<string, unknown>;
  incomingDoc: Record<string, unknown>;
  actorContext?: Record<string, unknown>;
}): Promise<
  | { isAgora: false }
  | {
      isAgora: true;
      agoraBookId: string;
      revision: number;
      result: ThreeWayWriteResult;
    }
> {
  const { db, hub, manuscriptId, baseDoc, incomingDoc, actorContext } = opts;
  const r = await db.query<{ id: string }>(
    'select id from agora_books where manuscript_id = $1',
    [manuscriptId],
  );
  const agoraBookId = r.rows[0]?.id;
  if (!agoraBookId) return { isAgora: false };

  const result = await applyThreeWayManuscriptWrite(
    agoraBookId,
    baseDoc,
    incomingDoc,
    hub.openDirectConnection,
    actorContext ?? { source: OUTSIDE_WRITE_ORIGIN },
  );
  const mirrored = await mirrorAgoraToManuscript(db, agoraBookId, hub.getLiveDocsForBook(agoraBookId));
  return {
    isAgora: true,
    agoraBookId,
    revision: mirrored?.revision ?? 1,
    result,
  };
}
