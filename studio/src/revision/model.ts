import { useEffect, useState } from 'react';
import type * as Y from 'yjs';
import { noteFieldOfKey, readNoteField, writeNoteField } from '@book/editor/index.js';
import { suggestModeAvailable } from './state';
import { isNewFormSuggestion, mergeSuggestions, splitSuggestions, type ChapterBody } from './carry';
import { occFrom, sliceText, type Occ, type RelPosJSON, type SliceJSON, type SuggestContext } from './suggest';

/* Local-first Editorial Revision Studio data model & Yjs persistence.
   Comments and suggestions are the section's book-format arrays `comments` and `revisions`, kept on its Y.Map one
   entry per note (src/book/editor/notes.ts: two writers' changes at once both stay, review C1) rather than inline
   prose markup, so:
   - bookSchema and ProseMirror serialization remain untouched,
   - published EPUB, Print PDF, Word DOCX, and Book Preview outputs stay 100% clean
     and byte-for-byte unaffected until a suggestion is explicitly Accepted,
   - revisions & comments persist in IndexedDB, cross-tab Yjs sync, and .beuk-backup.json. */

export type CommentCategory = 'general' | 'prose' | 'plot' | 'continuity' | 'fact';
export const COMMENT_CATEGORIES: readonly CommentCategory[] = ['general', 'prose', 'plot', 'continuity', 'fact'] as const;

export type AnchorRange = {
  start: number;
  end: number;
  quote: string;
  prefix: string;
  suffix: string;
};

export type CommentReply = {
  id: string;
  body: string;
  createdAt: string;
  authorId?: string;
  authorName?: string;
  mentions?: string[];
};

export type AuthorComment = {
  id: string;
  category: CommentCategory;
  anchor: AnchorRange;
  body: string;
  replies: CommentReply[];
  resolved: boolean;
  resolvedAt?: string;
  createdAt: string;
  updatedAt: string;
  authorId?: string;
  authorName?: string;
  mentions?: string[];
  /** Agora Part 3: whose job the comment is (src/book/agoraWire.ts); kept as stored so no write on this device drops it */
  assignedTo?: string;
  assignedName?: string;
  assignedBy?: string;
  assignedAt?: string;
};

export type SuggestionKind = 'insert' | 'delete' | 'replace';

/** A suggestion as the interface reads it (normalizeRevisions): the stored record (suggest.ts) and, for display, what
 *  it is and its words. `detached`: it can never be placed (carried across a chapter's cut, or Gemini's old offset
 *  form, `legacy`): shown with its text, never accepted. */
export type TextSuggestion = {
  id: string;
  author: string;
  createdAt: string;
  updatedAt: string;
  from: RelPosJSON | null;
  to: RelPosJSON | null;
  /** The blocks its two ends are in, as relative positions naming each block (suggest.ts blockRelOf; null: none kept).
   *  Read for placing it exactly as Accept reads the stored record (re-review R1). */
  blocks: [RelPosJSON | null, RelPosJSON | null] | null;
  /** Which of how many places with its words and whole context it is (suggest.ts Occ; null: none kept). Read for
   *  placing it exactly as Accept reads the stored record (re-review C1). */
  occ: Occ | null;
  slice: SliceJSON | null;
  deleted: string;
  context: SuggestContext;
  /** The spine half's counter (design, "Where things live"): placed only while the anchor entry in the chapter's body
   *  carries the same (anchors.ts placedRange). Null: a record written before it was kept. */
  rev: number | null;
  /** `anchors`: its place is its anchor entry in the chapter's body. `search`: placed once by the unique rule (a
   *  record written before `place` was, a carried or restored one, a copy's), which then writes its anchors. */
  place: 'anchors' | 'search';
  note?: string;
  detached: boolean;
  legacy: boolean;
  kind: SuggestionKind;
  /** The words it takes out (display). */
  original: string;
  /** The words it puts in, as plain text (display). */
  proposed: string;
};

export type ResolvedAnchor = {
  start: number;
  end: number;
  detached: boolean;
};

const CONTEXT_LEN = 24;
/** The meta key on the revision studio's own edits to the chapter (Accept, Accept all, and the plugin putting back
 *  what an IME composition wrote in Suggest mode): Suggest mode's guard (plugin.ts) lets these through. */
export const REVISION_PASS_META = 'beukRevisionPass';

let seq = 0;
/** A note's id: unique across tabs and devices too (each note is its own entry under its id, notes.ts), so beside the
 *  time and this page's count it carries 6 random base-36 characters: two pages minting in one millisecond differ. */
export function makeEditorialId(prefix: 'cmt' | 'rep' | 'sug'): string {
  seq += 1;
  const r = new Uint32Array(1);
  globalThis.crypto.getRandomValues(r);
  return `${prefix}_${Date.now().toString(36)}_${seq.toString(36)}${r[0]!.toString(36).padStart(7, '0').slice(-6)}`;
}

/** Capture an anchor range + surrounding prefix/suffix fingerprint from chapter text. */
export function buildAnchor(text: string, rawStart: number, rawEnd: number): AnchorRange {
  const len = text.length;
  const start = Math.max(0, Math.min(len, Math.min(rawStart, rawEnd)));
  const end = Math.max(start, Math.min(len, Math.max(rawStart, rawEnd)));
  return {
    start,
    end,
    quote: text.slice(start, end),
    prefix: text.slice(Math.max(0, start - CONTEXT_LEN), start),
    suffix: text.slice(end, Math.min(len, end + CONTEXT_LEN)),
  };
}

/** Expand a collapsed caret to its surrounding word (or line fallback) for quick commenting. */
export function expandAnchorForComment(text: string, start: number, end: number): AnchorRange {
  if (end > start) return buildAnchor(text, start, end);
  const len = text.length;
  if (len === 0) return buildAnchor(text, 0, 0);
  const pos = Math.max(0, Math.min(len, start));
  const isWord = (ch: string) => /[\p{L}\p{N}'’-]/u.test(ch);
  let a = pos;
  let b = pos;
  if (a > 0 && isWord(text[a - 1]!)) {
    while (a > 0 && isWord(text[a - 1]!)) a--;
  }
  while (b < len && isWord(text[b]!)) b++;
  if (b > a) return buildAnchor(text, a, b);
  // Fallback: take up to 28 chars around caret on the same line
  const lineStart = text.lastIndexOf('\n', Math.max(0, pos - 1)) + 1;
  const nl = text.indexOf('\n', pos);
  const lineEnd = nl === -1 ? len : nl;
  const clampedStart = Math.max(lineStart, pos);
  const clampedEnd = Math.min(lineEnd, clampedStart + 28);
  return buildAnchor(text, clampedStart, Math.max(clampedStart, clampedEnd));
}

function commonSuffixLen(a: string, b: string): number {
  const n = Math.min(a.length, b.length);
  let k = 0;
  while (k < n && a[a.length - 1 - k] === b[b.length - 1 - k]) k++;
  return k;
}

function commonPrefixLen(a: string, b: string): number {
  const n = Math.min(a.length, b.length);
  let k = 0;
  while (k < n && a[k] === b[k]) k++;
  return k;
}

/** Resolve an anchor against the current chapter text using offset fast-path + context scoring. */
export function resolveAnchor(text: string, anchor: AnchorRange): ResolvedAnchor {
  const len = text.length;
  const clampedStart = Math.max(0, Math.min(len, anchor.start));
  const clampedEnd = Math.max(clampedStart, Math.min(len, anchor.end));

  // Pure point anchor (insertion suggestion)
  if (!anchor.quote) {
    const curPre = text.slice(Math.max(0, clampedStart - anchor.prefix.length), clampedStart);
    const curSuf = text.slice(clampedStart, clampedStart + anchor.suffix.length);
    if (
      (!anchor.prefix || curPre === anchor.prefix) &&
      (!anchor.suffix || curSuf === anchor.suffix)
    ) {
      return { start: clampedStart, end: clampedStart, detached: false };
    }
    // Try prefix + suffix seam search
    const seam = anchor.prefix + anchor.suffix;
    if (seam.length >= 4) {
      let bestPos = -1;
      let bestDist = Infinity;
      let idx = text.indexOf(seam);
      while (idx !== -1) {
        const cand = idx + anchor.prefix.length;
        const dist = Math.abs(cand - anchor.start);
        if (dist < bestDist) {
          bestDist = dist;
          bestPos = cand;
        }
        idx = text.indexOf(seam, idx + 1);
      }
      if (bestPos !== -1) return { start: bestPos, end: bestPos, detached: false };
    }
    if (anchor.prefix.length >= 6) {
      const idx = text.indexOf(anchor.prefix);
      if (idx !== -1) {
        const pos = idx + anchor.prefix.length;
        return { start: pos, end: pos, detached: false };
      }
    }
    if (anchor.suffix.length >= 6) {
      const idx = text.indexOf(anchor.suffix);
      if (idx !== -1) return { start: idx, end: idx, detached: false };
    }
    return { start: clampedStart, end: clampedStart, detached: len > 0 };
  }

  // Fast path: exact match at stored offset
  if (clampedEnd - clampedStart === anchor.quote.length && text.slice(clampedStart, clampedEnd) === anchor.quote) {
    return { start: clampedStart, end: clampedEnd, detached: false };
  }

  // Search all occurrences of quote and score by surrounding context + proximity
  let bestStart = -1;
  let bestScore = -1;
  let idx = text.indexOf(anchor.quote);
  while (idx !== -1) {
    const end = idx + anchor.quote.length;
    const pre = text.slice(Math.max(0, idx - CONTEXT_LEN), idx);
    const suf = text.slice(end, Math.min(len, end + CONTEXT_LEN));
    const ctxScore = commonSuffixLen(pre, anchor.prefix) * 2 + commonPrefixLen(suf, anchor.suffix) * 2;
    const proxScore = Math.max(0, 10 - Math.abs(idx - anchor.start) / 40);
    const total = ctxScore + proxScore;
    if (total > bestScore) {
      bestScore = total;
      bestStart = idx;
    }
    idx = text.indexOf(anchor.quote, idx + 1);
  }

  if (bestStart !== -1) {
    return { start: bestStart, end: bestStart + anchor.quote.length, detached: false };
  }

  // Quote was edited or removed
  return { start: clampedStart, end: clampedStart, detached: true };
}

/* ---- Normalization & Yjs persistence ---- */

function isRec(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function normAnchor(raw: unknown): AnchorRange {
  if (!isRec(raw)) return { start: 0, end: 0, quote: '', prefix: '', suffix: '' };
  const quote = typeof raw.quote === 'string' ? raw.quote : '';
  const rawStart =
    typeof raw.start === 'number' && Number.isFinite(raw.start)
      ? raw.start
      : typeof raw.offset === 'number' && Number.isFinite(raw.offset)
        ? raw.offset
        : 0;
  const start = Math.max(0, Math.floor(rawStart));
  const rawEnd =
    typeof raw.end === 'number' && Number.isFinite(raw.end)
      ? raw.end
      : start + quote.length;
  const end = Math.max(start, Math.floor(rawEnd));
  return {
    start,
    end,
    quote,
    prefix: typeof raw.prefix === 'string' ? raw.prefix : typeof raw.before === 'string' ? raw.before : '',
    suffix: typeof raw.suffix === 'string' ? raw.suffix : typeof raw.after === 'string' ? raw.after : '',
  };
}

function normMentions(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const ids = raw.filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
  return ids.length > 0 ? ids : undefined;
}

export function normalizeComments(raw: unknown): AuthorComment[] {
  if (!Array.isArray(raw)) return [];
  const out: AuthorComment[] = [];
  for (const item of raw) {
    if (!isRec(item) || typeof item.id !== 'string' || !item.id) continue;
    const cat = typeof item.category === 'string' && (COMMENT_CATEGORIES as readonly string[]).includes(item.category)
      ? (item.category as CommentCategory)
      : 'general';
    const replies: CommentReply[] = Array.isArray(item.replies)
      ? item.replies
          .filter((r): r is Record<string, unknown> => isRec(r) && typeof r.id === 'string' && typeof r.body === 'string')
          .map((r) => {
            const repMentions = normMentions(r.mentions);
            return {
              id: r.id as string,
              body: r.body as string,
              createdAt: typeof r.createdAt === 'string' ? r.createdAt : '',
              ...(typeof r.authorId === 'string' && r.authorId ? { authorId: r.authorId } : {}),
              ...(typeof r.authorName === 'string' && r.authorName ? { authorName: r.authorName } : {}),
              ...(repMentions ? { mentions: repMentions } : {}),
            };
          })
      : [];
    const createdAt = typeof item.createdAt === 'string' ? item.createdAt : '';
    const mentions = normMentions(item.mentions);
    out.push({
      id: item.id,
      category: cat,
      anchor: normAnchor(item.anchor),
      body: typeof item.body === 'string' ? item.body : '',
      replies,
      resolved: item.resolved === true,
      resolvedAt: typeof item.resolvedAt === 'string' ? item.resolvedAt : undefined,
      createdAt,
      updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : createdAt,
      ...(typeof item.authorId === 'string' && item.authorId ? { authorId: item.authorId } : {}),
      ...(typeof item.authorName === 'string' && item.authorName ? { authorName: item.authorName } : {}),
      ...(mentions ? { mentions } : {}),
      // Agora Part 3: an assignment as the server stored it (a text field each, or not there)
      ...(['assignedTo', 'assignedName', 'assignedBy', 'assignedAt'] as const).reduce<Record<string, string>>((o, f) => {
        const v = item[f];
        if (typeof v === 'string' && v) o[f] = v;
        return o;
      }, {}),
    });
  }
  return out;
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** A stored suggestion in this build's form (suggest.ts): it has its text, its context and its place: spine positions
 *  (written before the anchors, 72b505f3) or `place` (anchors.ts: its anchors in the chapter's body). */
function isRecordForm(item: Record<string, unknown>): boolean {
  const placeField = item.place === 'anchors' || item.place === 'search' || (Object.hasOwn(item, 'from') && Object.hasOwn(item, 'to'));
  return typeof item.deleted === 'string' && isRec(item.context) && Object.hasOwn(item, 'slice') && placeField;
}
/** A record's `rev` (null: none kept) and `place` (a record without one reads as 'search'). */
export const revOf = (item: Record<string, unknown>): number | null => (Number.isInteger(item.rev) ? (item.rev as number) : null);
export const placeFieldOf = (item: Record<string, unknown>): 'anchors' | 'search' => (item.place === 'anchors' ? 'anchors' : 'search');

export function normalizeRevisions(raw: unknown): TextSuggestion[] {
  if (!Array.isArray(raw)) return [];
  const out: TextSuggestion[] = [];
  for (const item of raw) {
    if (!isRec(item) || typeof item.id !== 'string' || !item.id) continue;
    const createdAt = str(item.createdAt);
    const note = typeof item.note === 'string' && item.note ? item.note : undefined;
    if (isRecordForm(item)) {
      const ctx = item.context as Record<string, unknown>;
      const slice = isRec(item.slice) ? (item.slice as SliceJSON) : null;
      const deleted = item.deleted as string;
      const proposed = sliceText(slice);
      out.push({
        id: item.id,
        author: str(item.author),
        createdAt,
        updatedAt: str(item.updatedAt) || createdAt,
        from: isRec(item.from) ? (item.from as RelPosJSON) : null,
        to: isRec(item.to) ? (item.to as RelPosJSON) : null,
        blocks: Array.isArray(item.blocks) ? [isRec(item.blocks[0]) ? (item.blocks[0] as RelPosJSON) : null, isRec(item.blocks[1]) ? (item.blocks[1] as RelPosJSON) : null] : null,
        occ: occFrom(item.occ),
        slice,
        deleted,
        context: { before: str(ctx.before), after: str(ctx.after) },
        rev: revOf(item),
        place: placeFieldOf(item),
        note,
        detached: item.detached === true,
        legacy: false,
        kind: !deleted ? 'insert' : slice ? 'replace' : 'delete',
        original: deleted,
        proposed,
      });
      continue;
    }
    // Gemini's form (kind, anchor, original, proposed; offsets into the markup text): read only as detached, its words
    // kept for display, never accepted blind (design: "old builds")
    const anchor = normAnchor(item.anchor);
    const original = typeof item.original === 'string' ? item.original : anchor.quote;
    const proposed = str(item.proposed);
    out.push({
      id: item.id,
      author: str(item.author),
      createdAt,
      updatedAt: str(item.updatedAt) || createdAt,
      from: null,
      to: null,
      blocks: null,
      occ: null,
      slice: null,
      deleted: original,
      context: { before: anchor.prefix, after: anchor.suffix },
      rev: null,
      place: 'search',
      note,
      detached: true,
      legacy: true,
      kind: item.kind === 'insert' || item.kind === 'delete' || item.kind === 'replace' ? item.kind : !original ? 'insert' : proposed ? 'replace' : 'delete',
      original,
      proposed,
    });
  }
  return out;
}

export function readSectionComments(sectionMap: Y.Map<unknown> | null): AuthorComment[] {
  return sectionMap ? normalizeComments(readNoteField(sectionMap, 'comments')) : [];
}

export function readSectionRevisions(sectionMap: Y.Map<unknown> | null): TextSuggestion[] {
  return sectionMap ? normalizeRevisions(readNoteField(sectionMap, 'revisions')) : [];
}

/* Every write is a read-modify-write within one synchronous call: `before` is read here, at the write, and only what
   differs between it and `list` is written (notes.ts), so what another tab on this device changed meanwhile stays. An
   empty list removes the field, as before. */
function writeSectionComments(ydoc: Y.Doc, sectionMap: Y.Map<unknown>, list: AuthorComment[]): void {
  ydoc.transact(() => {
    writeNoteField(ydoc, sectionMap, 'comments', readSectionComments(sectionMap), list.length ? list : undefined);
  }, 'editorial-comments');
}

/** The section's suggestions as stored (book format, each record as it is: a write changes only what it means to). */
export function readRawRevisions(sectionMap: Y.Map<unknown> | null): Record<string, unknown>[] {
  if (!sectionMap) return [];
  const v = readNoteField(sectionMap, 'revisions');
  return Array.isArray(v) ? (v as unknown[]).filter((x): x is Record<string, unknown> => isRec(x)) : [];
}

/** Change the section's suggestions: `fn` gets them as stored and returns what they become; only the difference is
 *  written (notes.ts), one transaction. */
export function writeRawRevisions(ydoc: Y.Doc, sectionMap: Y.Map<unknown>, fn: (list: Record<string, unknown>[]) => Record<string, unknown>[]): void {
  const before = readNoteField(sectionMap, 'revisions');
  const cur = Array.isArray(before) ? (before as unknown[]) : [];
  const recs = cur.filter((x): x is Record<string, unknown> => isRec(x));
  const next = fn(recs.map((r) => structuredClone(r)));
  // what is not a record (a list that never was one) stays as it is
  const kept = cur.filter((x) => !isRec(x));
  const after = [...kept, ...next];
  ydoc.transact(() => {
    writeNoteField(ydoc, sectionMap, 'revisions', before, after.length ? after : undefined);
  }, 'editorial-revisions');
}

export function addSectionComment(
  ydoc: Y.Doc,
  sectionMap: Y.Map<unknown>,
  input: { anchor: AnchorRange; body: string; category: CommentCategory },
): AuthorComment {
  const now = new Date().toISOString();
  const item: AuthorComment = {
    id: makeEditorialId('cmt'),
    category: input.category,
    anchor: input.anchor,
    body: input.body.trim(),
    replies: [],
    resolved: false,
    createdAt: now,
    updatedAt: now,
  };
  const next = [...readSectionComments(sectionMap), item];
  writeSectionComments(ydoc, sectionMap, next);
  return item;
}

export function addCommentReply(ydoc: Y.Doc, sectionMap: Y.Map<unknown>, commentId: string, body: string): void {
  const trimmed = body.trim();
  if (!trimmed) return;
  const now = new Date().toISOString();
  const next = readSectionComments(sectionMap).map((c) =>
    c.id === commentId
      ? { ...c, replies: [...c.replies, { id: makeEditorialId('rep'), body: trimmed, createdAt: now }], updatedAt: now }
      : c,
  );
  writeSectionComments(ydoc, sectionMap, next);
}

export function setCommentResolved(ydoc: Y.Doc, sectionMap: Y.Map<unknown>, commentId: string, resolved: boolean): void {
  const now = new Date().toISOString();
  const next = readSectionComments(sectionMap).map((c) =>
    c.id === commentId ? { ...c, resolved, resolvedAt: resolved ? now : undefined, updatedAt: now } : c,
  );
  writeSectionComments(ydoc, sectionMap, next);
}

/** Delete a comment (with its replies). Returns the way back, for the Undo toast: restore() puts the comment back as it
 *  was (same id, body, replies, state), after the comment that came before it if that one is still there, else at its
 *  old place; false (and nothing written) when it is back already. Null when there was no such comment. */
export function deleteSectionComment(ydoc: Y.Doc, sectionMap: Y.Map<unknown>, commentId: string): (() => boolean) | null {
  const list = readSectionComments(sectionMap);
  const at = list.findIndex((c) => c.id === commentId);
  if (at < 0) return null;
  const gone = list[at]!;
  const prevId = at > 0 ? list[at - 1]!.id : null;
  writeSectionComments(ydoc, sectionMap, list.filter((c) => c.id !== commentId));
  return () => {
    const now = readSectionComments(sectionMap);
    if (now.some((c) => c.id === gone.id)) return false;
    const after = prevId === null ? -1 : now.findIndex((c) => c.id === prevId);
    const i = prevId === null ? 0 : after >= 0 ? after + 1 : Math.min(at, now.length);
    writeSectionComments(ydoc, sectionMap, [...now.slice(0, i), gone, ...now.slice(i)]);
    return true;
  };
}

/** Reject a suggestion: its record goes. Returns the way back (the Undo toast): restore() puts the record back as it was,
 *  at its place in the list; false when it is back already. Null when there was no such suggestion. */
export function rejectSectionRevision(ydoc: Y.Doc, sectionMap: Y.Map<unknown>, id: string): (() => boolean) | null {
  const back = rejectSectionRevisions(ydoc, sectionMap, (r) => r.id === id);
  return back.n ? back.restore : null;
}

/** Reject every suggestion `which` picks (all of them by default): their records go, in one write. `restore` puts back
 *  those not back already, each after the record that came before it. */
export function rejectSectionRevisions(
  ydoc: Y.Doc,
  sectionMap: Y.Map<unknown>,
  which: (r: Record<string, unknown>) => boolean = () => true,
): { n: number; restore: () => boolean } {
  const list = readRawRevisions(sectionMap);
  const gone = list.map((r, i) => ({ r, i, prev: i > 0 ? String(list[i - 1]!.id) : null })).filter((x) => typeof x.r.id === 'string' && which(x.r));
  if (!gone.length) return { n: 0, restore: () => false };
  const ids = new Set(gone.map((g) => g.r.id));
  writeRawRevisions(ydoc, sectionMap, (cur) => cur.filter((r) => !ids.has(r.id)));
  return { n: gone.length, restore: () => restoreRevisions(ydoc, sectionMap, gone) };
}

/** Put records back (Undo of a Reject, or of an Accept): each not already there goes after the record that came before
 *  it, if that one is still there, else at its old place. False when every one is back already. */
export function restoreRevisions(ydoc: Y.Doc, sectionMap: Y.Map<unknown>, gone: { r: Record<string, unknown>; i: number; prev: string | null }[]): boolean {
  const have = new Set(readRawRevisions(sectionMap).map((r) => r.id));
  const missing = gone.filter((g) => !have.has(g.r.id));
  if (!missing.length) return false;
  writeRawRevisions(ydoc, sectionMap, (cur) => {
    const out = cur.slice();
    for (const g of missing) {
      const after = g.prev === null ? -1 : out.findIndex((r) => r.id === g.prev);
      const at = g.prev === null ? 0 : after >= 0 ? after + 1 : Math.min(g.i, out.length);
      out.splice(at, 0, structuredClone(g.r));
    }
    return out;
  });
  return true;
}

/** Remove records by id (Accept, and the Redo of one), returning them as restoreRevisions takes them. */
export function takeRevisions(ydoc: Y.Doc, sectionMap: Y.Map<unknown>, ids: ReadonlySet<string>): { r: Record<string, unknown>; i: number; prev: string | null }[] {
  const list = readRawRevisions(sectionMap);
  const gone = list.map((r, i) => ({ r, i, prev: i > 0 ? String(list[i - 1]!.id) : null })).filter((x) => ids.has(String(x.r.id)));
  if (gone.length) writeRawRevisions(ydoc, sectionMap, (cur) => cur.filter((r) => !ids.has(String(r.id))));
  return gone;
}

/* ---- A chapter split in two, or two chapters joined (BEUK:chapterops, chapters/chop.ts) ----
   The notes follow the words, as scene cards do: each comment and suggestion goes with the passage it is on and is
   re-anchored there (resolveAnchor: the quote and its context, the offset only as a hint). A note that no longer
   resolves stays on the first chapter, as it was. Every other field of a note is kept as stored. */

/** A chapter's notes as stored (book format: the section's `comments` and `revisions`). */
export type ChapterNotes = { comments: unknown[]; revisions: unknown[] };

const notesOf = (raw: unknown): unknown[] => (Array.isArray(raw) ? raw : []);

/** `item` re-anchored in `text`, the offset hint `hint` (its anchor as it stood, moved to where its text now is). */
function reanchor(item: unknown, text: string, hint: AnchorRange): unknown {
  const r = resolveAnchor(text, hint);
  if (!isRec(item)) return item;
  return { ...item, anchor: r.detached ? hint : buildAnchor(text, r.start, r.end) };
}

/** A chapter's notes when it is split: `oldText` cut at text offset `cut` (the first offset of the second part) into
 *  `text1` and `text2` (1.0's chopSplitPlan c1 / c2). */
export function splitChapterNotes(oldText: string, cut: number, text1: string, text2: string, comments: unknown, revisions: unknown, body: ChapterBody = null): { a: ChapterNotes; b: ChapterNotes } {
  const a: ChapterNotes = { comments: [], revisions: [] };
  const b: ChapterNotes = { comments: [], revisions: [] };
  const place = (list: unknown[], key: keyof ChapterNotes) => {
    for (const item of list) {
      const anchor = normAnchor(isRec(item) ? item.anchor : null);
      const r = resolveAnchor(oldText, anchor);
      if (r.detached) {
        a[key].push(item);
        continue;
      }
      const second = r.start >= cut;
      const shift = second ? cut : 0;
      const hint = { ...anchor, start: Math.max(0, r.start - shift), end: Math.max(0, r.end - shift) };
      (second ? b : a)[key].push(reanchor(item, second ? text2 : text1, hint));
    }
  };
  place(notesOf(comments), 'comments');
  // suggestions in the new form are placed where they were and mapped block by block (carry.ts); the old offset form as comments do
  const revs = notesOf(revisions);
  place(revs.filter((r) => !isNewFormSuggestion(r)), 'revisions');
  const s = splitSuggestions(oldText, cut, text1, text2, revs.filter(isNewFormSuggestion), body);
  a.revisions.push(...s.a);
  b.revisions.push(...s.b);
  return { a, b };
}

/** The notes of two chapters joined: the first's, then the second's, re-anchored in `joined` (1.0's chopMergePlan
 *  content). */
/** A copy of a chapter's notes as new notes: each with a new id (a duplicated chapter's, so that merged back, no two
 *  notes share an id: an id is its note's key, notes.ts). Everything else as it was. Not a list: as it is. */
export function freshNoteIds(list: unknown, prefix: 'cmt' | 'sug'): unknown {
  if (!Array.isArray(list)) return list;
  return list.map((n) => (isRec(n) && typeof n.id === 'string' ? { ...n, id: makeEditorialId(prefix) } : n));
}

export function mergeChapterNotes(
  textA: string,
  textB: string,
  joined: string,
  first: { comments?: unknown; revisions?: unknown },
  second: { comments?: unknown; revisions?: unknown },
  bodies: { a: ChapterBody; b: ChapterBody } = { a: null, b: null },
): ChapterNotes {
  const off = joined.endsWith(textB) ? joined.length - textB.length : Math.max(0, joined.indexOf(textB.slice(0, 40)));
  const move = (list: unknown[], from: string, shift: number) =>
    list.map((item) => {
      const anchor = normAnchor(isRec(item) ? item.anchor : null);
      const r = resolveAnchor(from, anchor);
      if (r.detached) return item;
      return reanchor(item, joined, { ...anchor, start: r.start + shift, end: r.end + shift });
    });
  // a second chapter's note whose id the first already holds (a copy made before copies' notes got new ids) gets a
  // new one, so the merged chapter never holds one id twice
  const own = (a: unknown[], b: unknown[], prefix: 'cmt' | 'sug') => {
    const seen = new Set(a.map((n) => (isRec(n) ? n.id : undefined)));
    return b.map((n) => (isRec(n) && typeof n.id === 'string' && seen.has(n.id) ? { ...n, id: makeEditorialId(prefix) } : n));
  };
  const ca = move(notesOf(first.comments), textA, 0);
  // suggestions in the new form are placed where they were and mapped block by block (carry.ts); the old offset form as comments do
  const nA = notesOf(first.revisions), nB = notesOf(second.revisions);
  const m = mergeSuggestions(textA, textB, joined, nA.filter(isNewFormSuggestion), nB.filter(isNewFormSuggestion), bodies.a, bodies.b);
  const ra = [...move(nA.filter((r) => !isNewFormSuggestion(r)), textA, 0), ...m.a];
  const rb = [...move(nB.filter((r) => !isNewFormSuggestion(r)), textB, off), ...m.b];
  return {
    comments: [...ca, ...own(ca, move(notesOf(second.comments), textB, off), 'cmt')],
    revisions: [...ra, ...own(ra, rb, 'sug')],
  };
}

/** Write `notes` onto a section as book format: each array only while it holds something. */
export function setChapterNotes(sec: Record<string, unknown>, notes: ChapterNotes): void {
  if (notes.comments.length) sec.comments = notes.comments;
  else delete sec.comments;
  if (notes.revisions.length) sec.revisions = notes.revisions;
  else delete sec.revisions;
}

/** Reactive hook reading the active section's inline comments and suggestions. */
export function useSectionEditorial(sectionMap: Y.Map<unknown> | null): {
  comments: AuthorComment[];
  revisions: TextSuggestion[];
} {
  // Suggest mode held back (state.ts SUGGEST_MODE_AVAILABLE): the interface gets no suggestions to show or accept;
  // the stored `revisions` stay as they are
  const read = () => ({
    comments: readSectionComments(sectionMap),
    revisions: suggestModeAvailable() ? readSectionRevisions(sectionMap) : [],
  });
  const [data, setData] = useState(read);
  useEffect(() => {
    setData(read());
    if (!sectionMap) return;
    // deep: a reply or a resolve changes inside a note's own entry (notes.ts), not a key of the section map
    const on = (evs: Y.YEvent<Y.AbstractType<unknown>>[]) => {
      const mine = evs.some((e) => {
        if (e.target !== sectionMap) return true; // inside an entry: only notes are nested maps under a section
        // an entry, the field stored whole, or an older build's copy of a note ("c:<id>", re-review I-1; a deleted
        // key's old value is not at hand, so any key of that shape counts)
        return [...e.keys.keys()].some((k) => noteFieldOfKey(k) !== null || k.startsWith('c:') || k.startsWith('r:'));
      });
      if (mine) setData(read());
    };
    sectionMap.observeDeep(on);
    return () => sectionMap.unobserveDeep(on);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sectionMap]);
  return data;
}
