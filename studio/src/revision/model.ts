import { useEffect, useState } from 'react';
import type { Editor } from '@tiptap/core';
import type * as Y from 'yjs';
import { noteFieldOfKey, readNoteField, writeNoteField } from '@book/editor/index.js';
import { applyTextEdit, editorText } from '../editor/insert';
import { suggestModeAvailable } from './state';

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
};

export type SuggestionKind = 'insert' | 'delete' | 'replace';

export type TextSuggestion = {
  id: string;
  kind: SuggestionKind;
  anchor: AnchorRange;
  original: string;
  proposed: string;
  note?: string;
  createdAt: string;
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
  const start = typeof raw.start === 'number' && Number.isFinite(raw.start) ? Math.max(0, Math.floor(raw.start)) : 0;
  const end = typeof raw.end === 'number' && Number.isFinite(raw.end) ? Math.max(start, Math.floor(raw.end)) : start;
  return {
    start,
    end,
    quote: typeof raw.quote === 'string' ? raw.quote : '',
    prefix: typeof raw.prefix === 'string' ? raw.prefix : '',
    suffix: typeof raw.suffix === 'string' ? raw.suffix : '',
  };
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
          .map((r) => ({
            id: r.id as string,
            body: r.body as string,
            createdAt: typeof r.createdAt === 'string' ? r.createdAt : '',
          }))
      : [];
    const createdAt = typeof item.createdAt === 'string' ? item.createdAt : '';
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
    });
  }
  return out;
}

export function normalizeRevisions(raw: unknown): TextSuggestion[] {
  if (!Array.isArray(raw)) return [];
  const out: TextSuggestion[] = [];
  for (const item of raw) {
    if (!isRec(item) || typeof item.id !== 'string' || !item.id) continue;
    const kind: SuggestionKind = item.kind === 'insert' || item.kind === 'delete' || item.kind === 'replace' ? item.kind : 'replace';
    out.push({
      id: item.id,
      kind,
      anchor: normAnchor(item.anchor),
      original: typeof item.original === 'string' ? item.original : '',
      proposed: typeof item.proposed === 'string' ? item.proposed : '',
      note: typeof item.note === 'string' && item.note ? item.note : undefined,
      createdAt: typeof item.createdAt === 'string' ? item.createdAt : '',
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

function writeSectionRevisions(ydoc: Y.Doc, sectionMap: Y.Map<unknown>, list: TextSuggestion[]): void {
  ydoc.transact(() => {
    writeNoteField(ydoc, sectionMap, 'revisions', readSectionRevisions(sectionMap), list.length ? list : undefined);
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

/** Add a new suggestion or coalesce consecutive typing / deletions at the same anchor point. */
export function addOrMergeSectionRevision(
  ydoc: Y.Doc,
  sectionMap: Y.Map<unknown>,
  text: string,
  /** `backspace`: the plugin's mark for a Backspace inside the active suggestion (the merge reads `proposed === ''`). */
  input: { start: number; end: number; proposed: string; note?: string; activeSuggestionId?: string | null; backspace?: boolean },
): TextSuggestion {
  const list = readSectionRevisions(sectionMap);
  const start = Math.max(0, Math.min(text.length, Math.min(input.start, input.end)));
  const end = Math.max(start, Math.min(text.length, Math.max(input.start, input.end)));
  const original = text.slice(start, end);
  const proposed = input.proposed;

  // Coalesce consecutive insertions/replacements when typing at the exact anchor end of the active suggestion
  if (start === end && proposed.length > 0 && input.activeSuggestionId) {
    const idx = list.findIndex((r) => r.id === input.activeSuggestionId);
    if (idx !== -1) {
      const existing = list[idx]!;
      const res = resolveAnchor(text, existing.anchor);
      if (!res.detached && res.end === start && (existing.kind === 'insert' || existing.kind === 'replace')) {
        const merged: TextSuggestion = {
          ...existing,
          proposed: existing.proposed + proposed,
        };
        const next = list.slice();
        next[idx] = merged;
        writeSectionRevisions(ydoc, sectionMap, next);
        return merged;
      }
    }
  }

  // Coalesce Backspace inside a pending insertion/replacement (trim last char of proposed text)
  if (start === end && proposed === '' && input.activeSuggestionId) {
    const idx = list.findIndex((r) => r.id === input.activeSuggestionId);
    if (idx !== -1) {
      const existing = list[idx]!;
      const res = resolveAnchor(text, existing.anchor);
      if (!res.detached && res.end === start && existing.proposed.length > 0) {
        const trimmed = existing.proposed.slice(0, -1);
        if (trimmed === '' && existing.original === '') {
          writeSectionRevisions(ydoc, sectionMap, list.filter((r) => r.id !== existing.id));
          return { ...existing, proposed: '' };
        }
        const merged: TextSuggestion = {
          ...existing,
          kind: trimmed === '' ? 'delete' : existing.original ? 'replace' : 'insert',
          proposed: trimmed,
        };
        const next = list.slice();
        next[idx] = merged;
        writeSectionRevisions(ydoc, sectionMap, next);
        return merged;
      }
    }
  }

  // Coalesce adjacent deletion (e.g. pressing Backspace repeatedly in Suggest mode)
  if (proposed === '' && original.length > 0) {
    const adjacentIdx = list.findIndex((r) => {
      if (r.kind !== 'delete') return false;
      const res = resolveAnchor(text, r.anchor);
      return !res.detached && (res.start === end || res.end === start);
    });
    if (adjacentIdx !== -1) {
      const existing = list[adjacentIdx]!;
      const res = resolveAnchor(text, existing.anchor);
      const newStart = Math.min(start, res.start);
      const newEnd = Math.max(end, res.end);
      const merged: TextSuggestion = {
        ...existing,
        anchor: buildAnchor(text, newStart, newEnd),
        original: text.slice(newStart, newEnd),
      };
      const next = list.slice();
      next[adjacentIdx] = merged;
      writeSectionRevisions(ydoc, sectionMap, next);
      return merged;
    }
  }

  // Replace an existing suggestion covering the exact same range instead of stacking duplicates
  const sameIdx = list.findIndex((r) => {
    const res = resolveAnchor(text, r.anchor);
    return !res.detached && res.start === start && res.end === end;
  });
  const kind: SuggestionKind = original.length === 0 ? 'insert' : proposed.length === 0 ? 'delete' : 'replace';
  const item: TextSuggestion = {
    id: sameIdx !== -1 ? list[sameIdx]!.id : makeEditorialId('sug'),
    kind,
    anchor: buildAnchor(text, start, end),
    original,
    proposed,
    note: input.note?.trim() || undefined,
    createdAt: new Date().toISOString(),
  };
  const next = sameIdx !== -1 ? list.map((r, i) => (i === sameIdx ? item : r)) : [...list, item];
  writeSectionRevisions(ydoc, sectionMap, next);
  return item;
}

export function rejectSectionRevision(ydoc: Y.Doc, sectionMap: Y.Map<unknown>, id: string): void {
  const next = readSectionRevisions(sectionMap).filter((r) => r.id !== id);
  writeSectionRevisions(ydoc, sectionMap, next);
}

export function rejectAllSectionRevisions(ydoc: Y.Doc, sectionMap: Y.Map<unknown>): number {
  const cur = readSectionRevisions(sectionMap);
  if (!cur.length) return 0;
  writeSectionRevisions(ydoc, sectionMap, []);
  return cur.length;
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
export function splitChapterNotes(oldText: string, cut: number, text1: string, text2: string, comments: unknown, revisions: unknown): { a: ChapterNotes; b: ChapterNotes } {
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
  place(notesOf(revisions), 'revisions');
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

export function mergeChapterNotes(textA: string, textB: string, joined: string, first: { comments?: unknown; revisions?: unknown }, second: { comments?: unknown; revisions?: unknown }): ChapterNotes {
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
  const ca = move(notesOf(first.comments), textA, 0), ra = move(notesOf(first.revisions), textA, 0);
  return {
    comments: [...ca, ...own(ca, move(notesOf(second.comments), textB, off), 'cmt')],
    revisions: [...ra, ...own(ra, move(notesOf(second.revisions), textB, off), 'sug')],
  };
}

/** Write `notes` onto a section as book format: each array only while it holds something. */
export function setChapterNotes(sec: Record<string, unknown>, notes: ChapterNotes): void {
  if (notes.comments.length) sec.comments = notes.comments;
  else delete sec.comments;
  if (notes.revisions.length) sec.revisions = notes.revisions;
  else delete sec.revisions;
}

/** Re-anchor remaining comments and suggestions after a text mutation so stored offsets stay fresh. */
function refreshAnchorsAfterEdit(
  ydoc: Y.Doc,
  sectionMap: Y.Map<unknown>,
  nextText: string,
  remainingRevisions: TextSuggestion[],
): void {
  const updatedComments = readSectionComments(sectionMap).map((c) => {
    const res = resolveAnchor(nextText, c.anchor);
    return res.detached ? c : { ...c, anchor: buildAnchor(nextText, res.start, res.end) };
  });
  const updatedRevs = remainingRevisions.map((r) => {
    const res = resolveAnchor(nextText, r.anchor);
    return res.detached ? r : { ...r, anchor: buildAnchor(nextText, res.start, res.end) };
  });
  ydoc.transact(() => {
    writeNoteField(ydoc, sectionMap, 'comments', readSectionComments(sectionMap), updatedComments.length ? updatedComments : undefined);
    writeNoteField(ydoc, sectionMap, 'revisions', readSectionRevisions(sectionMap), updatedRevs.length ? updatedRevs : undefined);
  }, 'editorial-reanchor');
}

/** Accept a single suggestion: commits its proposed text in one undoable editor edit and removes the record. */
export function acceptSuggestionInEditor(
  ydoc: Y.Doc,
  sectionMap: Y.Map<unknown>,
  editor: Editor,
  id: string,
): boolean {
  if (editor.isDestroyed) return false;
  const list = readSectionRevisions(sectionMap);
  const target = list.find((r) => r.id === id);
  if (!target) return false;

  const snap = editorText(editor);
  const res = resolveAnchor(snap.text, target.anchor);
  if (res.detached) return false;

  const nextText = snap.text.slice(0, res.start) + target.proposed + snap.text.slice(res.end);
  const caret = res.start + target.proposed.length;
  applyTextEdit(editor, { text: nextText, start: caret, end: caret }, { meta: [REVISION_PASS_META, true] });
  const remaining = list.filter((r) => r.id !== id);
  refreshAnchorsAfterEdit(ydoc, sectionMap, nextText, remaining);
  return true;
}

/** Accept all resolvable suggestions in reverse offset order inside a single undoable edit. */
export function acceptAllSuggestionsInEditor(
  ydoc: Y.Doc,
  sectionMap: Y.Map<unknown>,
  editor: Editor,
): number {
  if (editor.isDestroyed) return 0;
  const list = readSectionRevisions(sectionMap);
  if (!list.length) return 0;

  const snap = editorText(editor);
  const resolved = list
    .map((item) => ({ item, res: resolveAnchor(snap.text, item.anchor) }))
    .filter((x) => !x.res.detached)
    .sort((a, b) => b.res.start - a.res.start || b.res.end - a.res.end);

  let nextText = snap.text;
  let lastStart = Infinity;
  const appliedIds = new Set<string>();
  for (const { item, res } of resolved) {
    // Skip overlapping range to keep deterministic splice order
    if (res.end > lastStart) continue;
    nextText = nextText.slice(0, res.start) + item.proposed + nextText.slice(res.end);
    lastStart = res.start;
    appliedIds.add(item.id);
  }

  if (appliedIds.size === 0) return 0;
  applyTextEdit(editor, { text: nextText, start: Math.min(snap.start, nextText.length), end: Math.min(snap.start, nextText.length) }, { meta: [REVISION_PASS_META, true] });
  const remaining = list.filter((r) => !appliedIds.has(r.id));
  refreshAnchorsAfterEdit(ydoc, sectionMap, nextText, remaining);
  return appliedIds.size;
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
