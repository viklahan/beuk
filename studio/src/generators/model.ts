import * as Y from 'yjs';
import { prosemirrorToYXmlFragment } from 'y-prosemirror';
import { bodyDoc, bodyFragment, isBodyKnown } from '../../../src/book/editor/bodies.js';
import { toDoc } from '../../../src/book/editor/convert.js';
import { getMetaValue, setMetaValue } from '../../../src/book/editor/model.js';
import { fragmentText, keyOfId, sectionByKey, sectionMapHasBody } from '../../../src/book/editor/sections.js';
import {
  isGeneratedDataEmpty,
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

/**
 * The Workshop's writes into the open book. Each goes through the book's own doors, the ones every other studio edit
 * uses, on the shared Y.Doc the BookProvider holds (no copy, no callback, no second path):
 * - top-level values (`generated`, `notebook`, `meta`) through setMetaValue, the one write door (writeChanges);
 * - a section's fields (`title`, `subtitle`, `epigraph`) on its section map, as EditorMeta writes them;
 * - a section's text in its body doc, as the chapter operations (chapters/chop.ts) write it.
 * The studio's watchers see each write as any other edit: it saves on the device, syncs to the shelf and merges.
 */

type Rec = Record<string, unknown>;

/** The lists of `book.generated`, one per Workshop category. */
export type GeneratedList = 'names' | 'titles' | 'chapters' | 'epigraphs' | 'frames' | 'prompts' | 'imagePrompts';
export type GeneratedItemOf<L extends GeneratedList> = NonNullable<GeneratedBookData[L]>[number];
type AnyGeneratedItem = NameItem | BookTitleItem | ChapterNameItem | EpigraphItem | FrameItem | PromptItem | ImagePromptItem;

/** The book's `generated` value as stored (a fresh copy; `{}` when the book has none). */
export function readGenerated(ydoc: Y.Doc): GeneratedBookData {
  const g = getMetaValue(ydoc, 'generated');
  return g && typeof g === 'object' ? (structuredClone(g) as GeneratedBookData) : {};
}

function writeGenerated(ydoc: Y.Doc, g: GeneratedBookData): void {
  const out: GeneratedBookData = {};
  for (const k of ['names', 'titles', 'chapters', 'epigraphs', 'frames', 'prompts', 'imagePrompts'] as const) {
    const list = g[k];
    if (list && list.length) (out as Rec)[k] = list;
  }
  if (g.bindings && Object.keys(g.bindings).length) out.bindings = g.bindings;
  // an empty `generated` is no `generated`: a book that keeps nothing from the Workshop serializes as before
  setMetaValue(ydoc, 'generated', isGeneratedDataEmpty(out) ? undefined : out);
}

/** Accept a candidate into its list of `book.generated` (by id: accepting it again replaces it). */
export function acceptGenerated<L extends GeneratedList>(ydoc: Y.Doc, list: L, item: GeneratedItemOf<L>): void {
  const g = readGenerated(ydoc);
  const cur = ((g[list] ?? []) as AnyGeneratedItem[]).slice();
  const i = cur.findIndex((x) => x.id === item.id);
  if (i >= 0) cur[i] = item as AnyGeneratedItem;
  else cur.push(item as AnyGeneratedItem);
  (g as Rec)[list] = cur;
  writeGenerated(ydoc, g);
}

/** Remove an accepted item; a removed name also leaves every binding that named it. */
export function removeGenerated(ydoc: Y.Doc, list: GeneratedList, id: string): void {
  const g = readGenerated(ydoc);
  (g as Rec)[list] = ((g[list] ?? []) as AnyGeneratedItem[]).filter((x) => x.id !== id);
  if (list === 'names' && g.bindings) {
    g.bindings = Object.fromEntries(Object.entries(g.bindings).filter(([, nameId]) => nameId !== id));
  }
  writeGenerated(ydoc, g);
}

/** Bind a Covenant character (`bible.entries[].id`) to an accepted name, or unbind it (`null`). Exports then print the
 *  name in the character's place (client/index.html resolveBoundText); the stored text never changes. The History
 *  snapshot before the change is the caller's (the studio's own autoSnapshot). */
export function bindCharacterName(ydoc: Y.Doc, characterId: string, nameId: string | null): void {
  const g = readGenerated(ydoc);
  const bindings: Record<string, string> = { ...(g.bindings ?? {}) };
  if (nameId === null) delete bindings[characterId];
  else {
    if (!(g.names ?? []).some((n) => n.id === nameId)) throw new Error(`no accepted name "${nameId}" to bind`);
    bindings[characterId] = nameId;
  }
  g.bindings = bindings;
  writeGenerated(ydoc, g);
}

function sectionMap(ydoc: Y.Doc, sectionId: string): { key: string; map: Y.Map<unknown> } {
  const key = keyOfId(ydoc, sectionId);
  const map = key === null ? undefined : sectionByKey(ydoc, key);
  if (key === null || !(map instanceof Y.Map)) throw new Error(`section "${sectionId}" not found`);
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
  const { key, map } = sectionMap(ydoc, sectionId);
  const frag = sectionMapHasBody(map) ? bodyFragment(ydoc, key) : null;
  const doc = bodyDoc(ydoc, key);
  if (!frag || !doc) throw new Error(`section "${sectionId}" has no text to add to`);
  // book/store.ts textArrived's rule, read here so the root suite can import this file without the device store
  if (!isBodyKnown(doc)) throw new Error(`the text of section "${sectionId}" has not arrived`);
  const existing = fragmentText(frag).trimEnd();
  const next = existing ? `${existing}\n\n${block}` : block;
  doc.transact(() => prosemirrorToYXmlFragment(toDoc(next), frag));
}
