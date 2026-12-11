import * as Y from 'yjs';
import { prosemirrorToYXmlFragment } from 'y-prosemirror';
import { bodyDoc, bodyFragment, isBodyKnown } from '../../../src/book/editor/bodies.js';
import { toDoc } from '../../../src/book/editor/convert.js';
import { getMetaValue, setMetaValue } from '../../../src/book/editor/model.js';
import { fragmentText, keyOfId, sectionByKey, sectionMapHasBody } from '../../../src/book/editor/sections.js';
import type {
  BookTitleItem,
  BookTitlePlacement,
  ChapterNameItem,
  ChapterTitlePlacement,
  GeneratedBookData,
  InsertPlacement,
  Placement,
} from '../../../src/generators/types.js';
import { appendToSection, applyBookTitle, applyChapterTitle, readGenerated, WorkshopWriteError } from './model';
import { suggestModeActive } from '../revision/gate';

/* The way back from what the Workshop wrote into the book (V, 2026-12-02: "Whatever we insert in the chapter from
   Workshop should also be deleted from the chapter from Workshop").

   RECORD. Every insert and every applied title made from a saved item is recorded on that item, in the book
   (`placements`, src/generators/types.ts), so the record travels with the book. An insert records the chapter and the
   exact text the chapter gained, read back from the chapter after the write (never the text the Workshop meant to
   write: what the chapter holds is what counts). An applied title records the title (and the subtitle, when the apply
   set one) before and after. An apply that changed nothing records nothing. Items saved before this have no record,
   and nothing is offered for them.

   STATUS (what the saved card may offer), read from the book as it stands:
   - an insert: the chapter's text holds the recorded text exactly once as a whole block (it starts a line and ends
     one) -> "present"; not at all -> "changed" (the writer edited, moved or deleted it); more than once -> "many"
     (which one the Workshop put there cannot be proven, so nothing is removed); the chapter's text has not arrived in
     this tab -> "notArrived"; the chapter is no longer in the book -> "gone".
   - a title: the title still equals the applied title -> "applies"; else "changed" (nothing is offered);
     the chapter is gone -> "gone".

   TAKE BACK. Checked again against the book at that moment (the card may be older than the book): a removal takes out
   exactly the recorded block and the blank line before it (after it, when it opens the chapter), nothing else; a
   restore puts back the title, and the subtitle only while it still reads as the apply left it. Every record of
   that insert in that chapter (or that record of the title) is cleared. The History snapshot before it is the
   caller's (the studio's autoSnapshot), as for a rename.

   UNDO. Puts the chapter text (or the title fields) back exactly as they were, and the item's records, only while
   what the take-back wrote is still what the book holds; otherwise nothing is written and it says so. */

type Rec = Record<string, unknown>;
export type PlacedList = 'frames' | 'imagePrompts' | 'chapters' | 'titles';
type PlacedItem = { id: string; placements?: Placement[] };

export class TakeBackError extends Error {
  constructor(readonly code: 'stale' | 'notArrived' | 'gone' | 'noItem' | 'suggest') {
    super(code);
    this.name = 'TakeBackError';
  }
}

/* ---- reading ---- */

/** The chapter's text as the book holds it now, or why it cannot be read. */
function chapterText(ydoc: Y.Doc, sectionId: string): { key: string; text: string } | 'gone' | 'notArrived' {
  const key = keyOfId(ydoc, sectionId);
  const map = key === null ? undefined : sectionByKey(ydoc, key);
  if (key === null || !(map instanceof Y.Map)) return 'gone';
  if (!sectionMapHasBody(map)) return { key, text: '' };
  const doc = bodyDoc(ydoc, key), frag = bodyFragment(ydoc, key);
  if (!doc || !frag || !isBodyKnown(doc)) return 'notArrived';
  return { key, text: fragmentText(frag) };
}

/** Where `block` stands in `text` as a whole block of its own: it starts the text or follows a blank line, and ends
 *  the text or is followed by one (the way the chapter's text separates its blocks). */
export function wholeBlockAt(text: string, block: string): number[] {
  const at: number[] = [];
  if (!block) return at;
  for (let i = text.indexOf(block); i >= 0; i = text.indexOf(block, i + 1)) {
    const end = i + block.length;
    if ((i === 0 || text.slice(i - 2, i) === '\n\n') && (end === text.length || text.slice(end, end + 2) === '\n\n')) at.push(i);
  }
  return at;
}

/** `text` without the block at `i`: the block, and the blank line before it (or after it, when it opens the text). */
export function withoutBlock(text: string, i: number, block: string): string {
  const end = i + block.length;
  if (i >= 2 && text.slice(i - 2, i) === '\n\n') return text.slice(0, i - 2) + text.slice(end);
  if (text.slice(end, end + 2) === '\n\n') return text.slice(0, i) + text.slice(end + 2);
  return text.slice(0, i) + text.slice(end);
}

export type InsertStatus =
  | { state: 'present'; sectionId: string; title: string; text: string }
  | { state: 'changed' | 'many' | 'notArrived'; sectionId: string; title: string; text: string }
  | { state: 'gone'; sectionId: string; text: string };

const sectionTitle = (ydoc: Y.Doc, sectionId: string): string | null => {
  const key = keyOfId(ydoc, sectionId);
  const map = key === null ? undefined : sectionByKey(ydoc, key);
  if (!(map instanceof Y.Map)) return null;
  const v = map.get('title');
  return typeof v === 'string' ? v : '';
};

/** One status per chapter and text the item was inserted into (a chapter it went into twice with the same text is
 *  one status: its text then holds it twice, and says so). In the order of the records. */
export function insertStatuses(ydoc: Y.Doc, item: PlacedItem): InsertStatus[] {
  const out: InsertStatus[] = [];
  const seen = new Set<string>();
  for (const p of item.placements ?? []) {
    if (p.kind !== 'insert') continue;
    const k = p.sectionId + '\u0000' + p.text;
    if (seen.has(k)) continue;
    seen.add(k);
    const title = sectionTitle(ydoc, p.sectionId);
    const ch = chapterText(ydoc, p.sectionId);
    if (ch === 'gone' || title === null) {
      out.push({ state: 'gone', sectionId: p.sectionId, text: p.text });
      continue;
    }
    if (ch === 'notArrived') {
      out.push({ state: 'notArrived', sectionId: p.sectionId, title, text: p.text });
      continue;
    }
    const n = wholeBlockAt(ch.text, p.text).length;
    out.push({ state: n === 1 ? 'present' : n === 0 ? 'changed' : 'many', sectionId: p.sectionId, title, text: p.text });
  }
  return out;
}

export type TitleStatus = { state: 'applies' | 'changed' | 'gone'; placement: ChapterTitlePlacement | BookTitlePlacement; title: string };

/** What the title or subtitle reads now: a chapter's on its section map, the book's in `meta`. Null: not stored. */
function titleNow(ydoc: Y.Doc, p: ChapterTitlePlacement | BookTitlePlacement): { title: string | null; subtitle: string | null } | 'gone' {
  if (p.kind === 'bookTitle') {
    const meta = getMetaValue(ydoc, 'meta') as Rec | undefined;
    const s = (v: unknown) => (typeof v === 'string' ? v : null);
    return { title: s(meta?.title), subtitle: s(meta?.subtitle) };
  }
  const key = keyOfId(ydoc, p.sectionId);
  const map = key === null ? undefined : sectionByKey(ydoc, key);
  if (!(map instanceof Y.Map)) return 'gone';
  const s = (v: unknown) => (typeof v === 'string' ? v : null);
  return { title: s(map.get('title')), subtitle: s(map.get('subtitle')) };
}

/** One status per title record, newest last (as recorded). */
export function titleStatuses(ydoc: Y.Doc, item: PlacedItem): TitleStatus[] {
  const out: TitleStatus[] = [];
  for (const p of item.placements ?? []) {
    if (p.kind !== 'chapterTitle' && p.kind !== 'bookTitle') continue;
    const now = titleNow(ydoc, p);
    if (now === 'gone') out.push({ state: 'gone', placement: p, title: '' });
    // it applies while the title reads as applied and a restore would put something back
    else out.push({ state: now.title === p.titleAfter && restoreFields(p, now).length > 0 ? 'applies' : 'changed', placement: p, title: now.title ?? '' });
  }
  return out;
}

/* ---- the item's records ---- */

function itemOf(g: GeneratedBookData, list: PlacedList, id: string): PlacedItem | undefined {
  return ((g[list] ?? []) as PlacedItem[]).find((x) => x.id === id);
}

/** Set the item's records (an empty list removes the field). False when the item is no longer saved. */
function setPlacements(ydoc: Y.Doc, list: PlacedList, id: string, placements: Placement[]): boolean {
  const g = readGenerated(ydoc);
  const items = ((g[list] ?? []) as PlacedItem[]).slice();
  const i = items.findIndex((x) => x.id === id);
  if (i < 0) return false;
  const next: PlacedItem = { ...items[i]! };
  if (placements.length) next.placements = placements;
  else delete next.placements;
  items[i] = next;
  (g as Rec)[list] = items;
  setMetaValue(ydoc, 'generated', g);
  return true;
}
const placementsOf = (ydoc: Y.Doc, list: PlacedList, id: string): Placement[] => structuredClone(itemOf(readGenerated(ydoc), list, id)?.placements ?? []);
const samePlacement = (a: Placement, b: Placement): boolean => JSON.stringify(a) === JSON.stringify(b);

/* ---- writing, recorded ---- */

/** Insert `block` at the end of the chapter (generators/model.ts appendToSection) and record, on the saved item,
 *  exactly what the chapter gained. Returns the record; null when the chapter's text before it did not come back
 *  unchanged (then what it gained cannot be told, and nothing is recorded: no removal is offered for it). */
export function insertRecorded(ydoc: Y.Doc, list: 'frames' | 'imagePrompts', itemId: string, sectionId: string, block: string): InsertPlacement | null {
  const before = chapterText(ydoc, sectionId);
  appendToSection(ydoc, sectionId, block); // refuses (WorkshopWriteError) a chapter it cannot write
  if (typeof before === 'string') return null;
  const after = chapterText(ydoc, sectionId);
  if (typeof after === 'string') return null;
  const kept = before.text.trimEnd();
  let text: string | null = null;
  if (!kept) text = after.text;
  else if (after.text.startsWith(kept + '\n\n')) text = after.text.slice(kept.length + 2);
  if (!text || wholeBlockAt(after.text, text).length === 0) return null;
  const rec: InsertPlacement = { kind: 'insert', sectionId, text };
  if (!setPlacements(ydoc, list, itemId, [...placementsOf(ydoc, list, itemId), rec])) return null;
  return rec;
}

/** Apply a chapter name as the chapter's title (model.ts applyChapterTitle) and record what it changed. */
export function applyChapterTitleRecorded(ydoc: Y.Doc, sectionId: string, item: ChapterNameItem): ChapterTitlePlacement | null {
  const probe = { kind: 'chapterTitle', sectionId, titleBefore: null, titleAfter: '' } as ChapterTitlePlacement;
  const was = titleNow(ydoc, probe);
  applyChapterTitle(ydoc, sectionId, item); // refuses (WorkshopWriteError) a chapter no longer in the book
  if (was === 'gone') return null;
  return record(ydoc, 'chapters', item.id, { ...probe }, was, item);
}

/** Apply a book title (model.ts applyBookTitle) and record what it changed. */
export function applyBookTitleRecorded(ydoc: Y.Doc, item: BookTitleItem): BookTitlePlacement | null {
  const probe = { kind: 'bookTitle', titleBefore: null, titleAfter: '' } as BookTitlePlacement;
  const was = titleNow(ydoc, probe);
  applyBookTitle(ydoc, item);
  if (was === 'gone') return null;
  return record(ydoc, 'titles', item.id, { ...probe }, was, item);
}

function record<P extends ChapterTitlePlacement | BookTitlePlacement>(
  ydoc: Y.Doc,
  list: 'chapters' | 'titles',
  itemId: string,
  p: P,
  was: { title: string | null; subtitle: string | null },
  item: { title: string; subtitle: string | null },
): P | null {
  const title = item.title.trim();
  const sub = item.subtitle && item.subtitle.trim() ? item.subtitle.trim() : null;
  const titleChanged = was.title !== title;
  const subChanged = sub !== null && was.subtitle !== sub;
  if (!titleChanged && !subChanged) return null; // nothing changed: nothing to take back
  p.titleBefore = was.title;
  p.titleAfter = title;
  if (sub !== null) {
    p.subtitleBefore = was.subtitle;
    p.subtitleAfter = sub;
  }
  return setPlacements(ydoc, list, itemId, [...placementsOf(ydoc, list, itemId), p]) ? p : null;
}

/* ---- taking back ---- */

/** What one take-back wrote, held in memory for its Undo. */
export type TakeBack =
  | { kind: 'insert'; ydoc: Y.Doc; list: PlacedList; itemId: string; sectionId: string; before: string; after: string; placementsBefore: Placement[]; placementsAfter: Placement[] }
  | {
      kind: 'title';
      ydoc: Y.Doc;
      list: PlacedList;
      itemId: string;
      placement: ChapterTitlePlacement | BookTitlePlacement;
      /** Each field written: what it held, what it holds now (null: not stored). */
      fields: { field: 'title' | 'subtitle'; before: string | null; after: string | null }[];
      placementsBefore: Placement[];
      placementsAfter: Placement[];
    };

function writeChapterText(ydoc: Y.Doc, key: string, text: string): void {
  const doc = bodyDoc(ydoc, key)!, frag = bodyFragment(ydoc, key)!;
  doc.transact(() => prosemirrorToYXmlFragment(toDoc(text), frag));
}

/** Take an inserted block out of its chapter. Throws TakeBackError when the chapter no longer holds it exactly once. */
export function removeInsert(ydoc: Y.Doc, list: 'frames' | 'imagePrompts', itemId: string, sectionId: string, text: string): TakeBack {
  if (suggestModeActive()) throw new TakeBackError('suggest'); // BEUK:suggest: the words change only by Accept
  const before = placementsOf(ydoc, list, itemId);
  if (!itemOf(readGenerated(ydoc), list, itemId)) throw new TakeBackError('noItem');
  const ch = chapterText(ydoc, sectionId);
  if (ch === 'gone') throw new TakeBackError('gone');
  if (ch === 'notArrived') throw new TakeBackError('notArrived');
  const at = wholeBlockAt(ch.text, text);
  if (at.length !== 1) throw new TakeBackError('stale');
  const next = withoutBlock(ch.text, at[0]!, text);
  writeChapterText(ydoc, ch.key, next);
  const written = chapterText(ydoc, sectionId);
  const after = typeof written === 'string' ? next : written.text;
  const kept = before.filter((p) => !(p.kind === 'insert' && p.sectionId === sectionId && p.text === text));
  setPlacements(ydoc, list, itemId, kept);
  return { kind: 'insert', ydoc, list, itemId, sectionId, before: ch.text, after, placementsBefore: before, placementsAfter: kept };
}

/** Put back the title (and the subtitle, while it still reads as the apply left it) a record says. Throws
 *  TakeBackError when the title no longer reads as applied. */
export function restoreTitle(ydoc: Y.Doc, list: 'chapters' | 'titles', itemId: string, p: ChapterTitlePlacement | BookTitlePlacement): TakeBack {
  const before = placementsOf(ydoc, list, itemId);
  if (!before.some((x) => samePlacement(x, p))) throw new TakeBackError('noItem');
  const now = titleNow(ydoc, p);
  if (now === 'gone') throw new TakeBackError('gone');
  const fields = now.title === p.titleAfter ? restoreFields(p, now) : [];
  if (!fields.length) throw new TakeBackError('stale');
  writeTitleFields(ydoc, p, fields.map((f) => ({ field: f.field, value: f.after })));
  const kept = before.filter((x) => !samePlacement(x, p));
  setPlacements(ydoc, list, itemId, kept);
  return { kind: 'title', ydoc, list, itemId, placement: p, fields, placementsBefore: before, placementsAfter: kept };
}

/** What a restore would write: the title, and the subtitle while it still reads as the apply left it. */
export function restoreFields(p: ChapterTitlePlacement | BookTitlePlacement, now: { title: string | null; subtitle: string | null }): { field: 'title' | 'subtitle'; before: string | null; after: string | null }[] {
  const out: { field: 'title' | 'subtitle'; before: string | null; after: string | null }[] = [];
  if (now.title !== p.titleBefore) out.push({ field: 'title', before: now.title, after: p.titleBefore });
  if (p.subtitleAfter !== undefined && now.subtitle === p.subtitleAfter && now.subtitle !== (p.subtitleBefore ?? null)) {
    out.push({ field: 'subtitle', before: now.subtitle, after: p.subtitleBefore ?? null });
  }
  return out;
}
/** The fields a restore of `p` would write, read from the book now (empty when it would write nothing, or cannot). */
export function restorePreview(ydoc: Y.Doc, p: ChapterTitlePlacement | BookTitlePlacement): { field: 'title' | 'subtitle'; before: string | null; after: string | null }[] {
  const now = titleNow(ydoc, p);
  return now === 'gone' || now.title !== p.titleAfter ? [] : restoreFields(p, now);
}

function writeTitleFields(ydoc: Y.Doc, p: ChapterTitlePlacement | BookTitlePlacement, fields: { field: 'title' | 'subtitle'; value: string | null }[]): void {
  if (!fields.length) return;
  if (p.kind === 'bookTitle') {
    const cur = getMetaValue(ydoc, 'meta');
    const meta: Rec = cur && typeof cur === 'object' ? { ...(cur as Rec) } : {};
    for (const f of fields) {
      if (f.value === null) delete meta[f.field];
      else meta[f.field] = f.value;
    }
    setMetaValue(ydoc, 'meta', meta);
    return;
  }
  const key = keyOfId(ydoc, p.sectionId);
  const map = key === null ? undefined : sectionByKey(ydoc, key);
  if (!(map instanceof Y.Map)) throw new WorkshopWriteError('noSection');
  ydoc.transact(() => {
    for (const f of fields) {
      if (f.value === null) map.delete(f.field);
      else map.set(f.field, f.value);
    }
  });
}

/** Undo a take-back: only while the book still holds what it wrote; then the text (or title) and the item's records
 *  go back exactly. False: the book changed since, and nothing was written. */
export function undoTakeBack(rec: TakeBack): boolean {
  const { ydoc } = rec;
  if (rec.kind === 'insert' && suggestModeActive()) throw new TakeBackError('suggest'); // a title is not the words
  if (ydoc.isDestroyed) return false;
  if (rec.kind === 'insert') {
    const ch = chapterText(ydoc, rec.sectionId);
    if (typeof ch === 'string' || ch.text !== rec.after) return false;
    writeChapterText(ydoc, ch.key, rec.before);
  } else {
    const now = titleNow(ydoc, rec.placement);
    if (now === 'gone' || rec.fields.some((f) => now[f.field] !== f.after)) return false;
    writeTitleFields(ydoc, rec.placement, rec.fields.map((f) => ({ field: f.field, value: f.before })));
  }
  const cur = placementsOf(ydoc, rec.list, rec.itemId);
  // the records as they were; when something else changed them since, the cleared ones are added back to what is there
  const back = JSON.stringify(cur) === JSON.stringify(rec.placementsAfter)
    ? rec.placementsBefore
    : [...cur, ...rec.placementsBefore.filter((p) => !rec.placementsAfter.some((q) => samePlacement(p, q)) && !cur.some((q) => samePlacement(p, q)))];
  setPlacements(ydoc, rec.list, rec.itemId, back);
  return true;
}
