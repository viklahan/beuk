import * as Y from 'yjs';
import { prosemirrorToYXmlFragment } from 'y-prosemirror';
import { bodyDoc, bodyFragment, isBodyKnown } from '../../../src/book/editor/bodies.js';
import { toDoc } from '../../../src/book/editor/convert.js';
import { getMetaValue, setMetaValue } from '../../../src/book/editor/model.js';
import { fragmentText, keyOfId, sectionByKey, sectionMapHasBody } from '../../../src/book/editor/sections.js';
import {
  type BookTitleItem,
  type ChapterNameItem,
  type EpigraphItem,
  type FrameItem,
  type GeneratedBookData,
  type ImagePromptItem,
  type NameItem,
  type PromptItem,
  type SectionEpigraph,
} from '../../../src/generators/types.js';
import { suggestModeActive } from '../revision/gate.js';

/**
 * The Workshop's writes into the open book. Each goes through the book's own doors, the ones every other studio edit
 * uses, on the shared Y.Doc the BookProvider holds (no copy, no callback, no second path):
 * - top-level values (`generated`, `notebook`, `meta`) through setMetaValue, the one write door (writeChanges);
 * - a section's fields (`title`, `subtitle`, `epigraph`) on its section map, as EditorMeta writes them;
 * - a section's text in its body doc, as the chapter operations (chapters/chop.ts) write it.
 * The studio's watchers see each write as any other edit: it saves on the device, syncs to the shelf and merges.
 */

type Rec = Record<string, unknown>;

/** Why a write was refused, as the writer is told it (WorkshopPanel's WRITE_ERR keys): the chapter is no longer in
 *  the book; the page has no text to add to; its text has not arrived in this tab yet. */
export class WorkshopWriteError extends Error {
  constructor(readonly code: 'noSection' | 'noText' | 'notArrived' | 'suggest') {
    super(code);
    this.name = 'WorkshopWriteError';
  }
}

/** The lists of `book.generated`, one per Workshop category. */
export type GeneratedList = 'names' | 'titles' | 'chapters' | 'epigraphs' | 'frames' | 'prompts' | 'imagePrompts';
export type GeneratedItemOf<L extends GeneratedList> = NonNullable<GeneratedBookData[L]>[number];
type AnyGeneratedItem = NameItem | BookTitleItem | ChapterNameItem | EpigraphItem | FrameItem | PromptItem | ImagePromptItem;

/** The book's `generated` value as stored (a fresh copy; `{}` when the book has none). */
export function readGenerated(ydoc: Y.Doc): GeneratedBookData {
  const g = getMetaValue(ydoc, 'generated');
  return g && typeof g === 'object' ? (structuredClone(g) as GeneratedBookData) : {};
}

/** Write `generated` back. A list that empties stays, empty, and so does `generated` (review defect 5): deleting the
 *  container when its last item goes would drop an item another device accepted into it at the same moment (Yjs merges
 *  writes into one container; a deleted one takes the other device's writes with it). A book that never used the
 *  Workshop still has no `generated`; serializeBook leaves out a `generated` whose lists are all empty. */
function writeGenerated(ydoc: Y.Doc, g: GeneratedBookData): void {
  setMetaValue(ydoc, 'generated', g);
}

/** Accept a candidate into its list of `book.generated` (by id: accepting it again replaces it, keeping the record of
 *  what the saved one wrote into the book, its `placements`, generators/placements.ts). */
export function acceptGenerated<L extends GeneratedList>(ydoc: Y.Doc, list: L, item: GeneratedItemOf<L>): void {
  const g = readGenerated(ydoc);
  const cur = ((g[list] ?? []) as AnyGeneratedItem[]).slice();
  const i = cur.findIndex((x) => x.id === item.id);
  const had = i >= 0 ? (cur[i] as { placements?: unknown }).placements : undefined;
  if (i >= 0) cur[i] = (had !== undefined && !('placements' in item) ? { ...item, placements: had } : item) as AnyGeneratedItem;
  else cur.push(item as AnyGeneratedItem);
  (g as Rec)[list] = cur;
  writeGenerated(ydoc, g);
}

/** Remove an accepted item. */
export function removeGenerated(ydoc: Y.Doc, list: GeneratedList, id: string): void {
  const g = readGenerated(ydoc);
  (g as Rec)[list] = ((g[list] ?? []) as AnyGeneratedItem[]).filter((x) => x.id !== id);
  writeGenerated(ydoc, g);
}

function sectionMap(ydoc: Y.Doc, sectionId: string): { key: string; map: Y.Map<unknown> } {
  const key = keyOfId(ydoc, sectionId);
  const map = key === null ? undefined : sectionByKey(ydoc, key);
  if (key === null || !(map instanceof Y.Map)) throw new WorkshopWriteError('noSection');
  return { key, map };
}

/** Attach an epigraph under a chapter's title (`section.epigraph`), or take it away (`null`). */
export function setSectionEpigraph(ydoc: Y.Doc, sectionId: string, epigraph: SectionEpigraph | null): void {
  const { map } = sectionMap(ydoc, sectionId);
  ydoc.transact(() => {
    if (epigraph && epigraph.text.trim()) map.set('epigraph', { text: epigraph.text.trim(), attributedTo: epigraph.attributedTo.trim() });
    else map.delete('epigraph');
  });
}

/** The chapter's epigraph as stored (null: none, or nothing a reader would read as one). */
export function sectionEpigraph(ydoc: Y.Doc, sectionId: string): SectionEpigraph | null {
  const { map } = sectionMap(ydoc, sectionId);
  const ep = map.get('epigraph');
  const v = (ep instanceof Y.AbstractType ? ep.toJSON() : ep) as Partial<SectionEpigraph> | undefined;
  if (!v || typeof v.text !== 'string' || !v.text.trim()) return null;
  return { text: v.text, attributedTo: typeof v.attributedTo === 'string' ? v.attributedTo : '' };
}

/** Whether two epigraphs read the same (as setSectionEpigraph stores them: text and attribution trimmed). */
export function sameEpigraph(a: SectionEpigraph | null, b: SectionEpigraph | null): boolean {
  if (!a || !b) return !a && !b;
  return a.text.trim() === b.text.trim() && (a.attributedTo ?? '').trim() === (b.attributedTo ?? '').trim();
}

/** One change of a chapter's epigraph, as the Workshop made it: what it held before and what it holds after, and the
 *  stored value before (`stored`, undefined when the chapter had none), which Undo puts back exactly as it was. */
export type EpigraphChange = { ydoc: Y.Doc; sectionId: string; before: SectionEpigraph | null; after: SectionEpigraph | null; stored: unknown };

/** Attach (or, with null, remove) the chapter's epigraph and record the change for its Undo. */
export function changeSectionEpigraph(ydoc: Y.Doc, sectionId: string, next: SectionEpigraph | null): EpigraphChange {
  const before = sectionEpigraph(ydoc, sectionId);
  const raw = sectionMap(ydoc, sectionId).map.get('epigraph');
  const stored = raw instanceof Y.AbstractType ? raw.toJSON() : raw === undefined ? undefined : structuredClone(raw);
  setSectionEpigraph(ydoc, sectionId, next);
  return { ydoc, sectionId, before, after: sectionEpigraph(ydoc, sectionId), stored };
}

/** Undo one change: the epigraph before it goes back, but only while the chapter still holds what the change wrote
 *  (the take-back's rule, placements.ts undoTakeBack). False, and nothing written, when it does not, or when the
 *  chapter is gone. */
export function undoEpigraphChange(rec: EpigraphChange): boolean {
  if (rec.ydoc.isDestroyed) return false;
  let now: SectionEpigraph | null;
  try {
    now = sectionEpigraph(rec.ydoc, rec.sectionId);
  } catch {
    return false;
  }
  if (!sameEpigraph(now, rec.after)) return false;
  const { map } = sectionMap(rec.ydoc, rec.sectionId);
  rec.ydoc.transact(() => {
    if (rec.stored === undefined) map.delete('epigraph');
    else map.set('epigraph', structuredClone(rec.stored));
  });
  return true;
}

/** Make an accepted chapter name the chapter's title (and its subtitle, when the name has one). */
export function applyChapterTitle(ydoc: Y.Doc, sectionId: string, item: Pick<ChapterNameItem, 'title' | 'subtitle'>): void {
  const { map } = sectionMap(ydoc, sectionId);
  ydoc.transact(() => {
    map.set('title', item.title.trim());
    if (item.subtitle && item.subtitle.trim()) map.set('subtitle', item.subtitle.trim());
  });
}

/** Make an accepted book title the book's title (and its subtitle, when it has one). */
export function applyBookTitle(ydoc: Y.Doc, item: Pick<BookTitleItem, 'title' | 'subtitle'>): void {
  const cur = getMetaValue(ydoc, 'meta');
  const meta: Rec = cur && typeof cur === 'object' ? { ...(cur as Rec) } : {};
  meta.title = item.title.trim();
  if (item.subtitle && item.subtitle.trim()) meta.subtitle = item.subtitle.trim();
  setMetaValue(ydoc, 'meta', meta);
}

/** A Notebook note in 1.0's stored shape (nbNormalize: id, title, body, at). */
export type WorkshopNote = { id: string; title: string; body: string };

/** Put a note at the top of the book's Notebook; a note with the same id is replaced where it stands. */
export function saveToNotebook(ydoc: Y.Doc, note: WorkshopNote, now: () => Date = () => new Date()): void {
  const cur = getMetaValue(ydoc, 'notebook');
  const nb: Rec = cur && typeof cur === 'object' ? { ...(cur as Rec) } : {};
  const notes = Array.isArray(nb.notes) ? (nb.notes as Rec[]).slice() : [];
  const entry = { id: note.id, title: note.title, body: note.body, at: now().toISOString() };
  const i = notes.findIndex((n) => n && n.id === note.id);
  if (i >= 0) notes[i] = entry;
  else notes.unshift(entry);
  nb.notes = notes;
  setMetaValue(ydoc, 'notebook', nb);
}

/** Add a block (a `::: insert` frame, a `::: note` brief) after the chapter's last paragraph. Refused while the
 *  chapter's text has not arrived in this tab (a write into it would merge with the real text when it comes). */
export function appendToSection(ydoc: Y.Doc, sectionId: string, block: string): void {
  if (suggestModeActive()) throw new WorkshopWriteError('suggest'); // BEUK:suggest: the words change only by Accept
  const { key, map } = sectionMap(ydoc, sectionId);
  const frag = sectionMapHasBody(map) ? bodyFragment(ydoc, key) : null;
  const doc = bodyDoc(ydoc, key);
  if (!frag || !doc) throw new WorkshopWriteError('noText');
  // book/store.ts textArrived's rule, read here so the root suite can import this file without the device store
  if (!isBodyKnown(doc)) throw new WorkshopWriteError('notArrived');
  const existing = fragmentText(frag).trimEnd();
  const next = existing ? `${existing}\n\n${block}` : block;
  doc.transact(() => prosemirrorToYXmlFragment(toDoc(next), frag));
}
