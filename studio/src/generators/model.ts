import * as Y from 'yjs';
import { prosemirrorToYXmlFragment } from 'y-prosemirror';
import { BODY_ROOT, bodyDoc } from '../../../src/book/editor/bodies.js';
import { toDoc } from '../../../src/book/editor/convert.js';
import { exportBook, writeChanges } from '../../../src/book/editor/model.js';
import { SECS, sectionKeys } from '../../../src/book/editor/sections.js';
import { formatFrameAsContainer } from '../../../src/book/generators/resolve.js';
import type { BookV1 } from '../../../src/book/schema.js';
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
 * Studio model mutations for Generators.
 *
 * Every accepted item, Covenant character binding, section epigraph, and
 * inserted document frame is written straight into the book's Y.Doc via
 * `writeChanges` / model v3 section maps & body docs (the exact same path
 * every other Studio edit takes), so it saves locally, syncs through cloud
 * saves, and merges cleanly when Agora lands.
 *
 * Changing a Covenant binding records an ordinary History snapshot on the book
 * so the writer can always undo or inspect it.
 */

type Rec = Record<string, unknown>;

function readGenerated(book: BookV1): GeneratedBookData {
  const g = book.generated as GeneratedBookData | undefined;
  return g ? structuredClone(g) : {};
}

function cleanGenerated(g: GeneratedBookData): GeneratedBookData | undefined {
  const out: GeneratedBookData = {};
  if (g.names && g.names.length) out.names = g.names;
  if (g.titles && g.titles.length) out.titles = g.titles;
  if (g.chapters && g.chapters.length) out.chapters = g.chapters;
  if (g.epigraphs && g.epigraphs.length) out.epigraphs = g.epigraphs;
  if (g.frames && g.frames.length) out.frames = g.frames;
  if (g.prompts && g.prompts.length) out.prompts = g.prompts;
  if (g.imagePrompts && g.imagePrompts.length) out.imagePrompts = g.imagePrompts;
  if (g.bindings && Object.keys(g.bindings).length) out.bindings = g.bindings;
  return isGeneratedDataEmpty(out) ? undefined : out;
}

function applyTopLevelGenerated(
  ydoc: Y.Doc,
  mutator: (cur: GeneratedBookData, book: BookV1) => GeneratedBookData,
): BookV1 {
  const before = exportBook(ydoc) as BookV1;
  const after = structuredClone(before);
  const next = cleanGenerated(mutator(readGenerated(before), after));
  if (next) {
    (after as unknown as Rec).generated = next;
  } else {
    delete (after as unknown as Rec).generated;
  }
  writeChanges(ydoc, before as unknown as Rec, after as unknown as Rec);
  return exportBook(ydoc) as BookV1;
}

function findSectionKey(ydoc: Y.Doc, sectionId: string): { key: string; map: Y.Map<unknown> } {
  const secs = ydoc.getMap<unknown>(SECS);
  for (const key of sectionKeys(ydoc)) {
    const entry = secs.get(key);
    if (entry instanceof Y.Map && entry.get('id') === sectionId) {
      return { key, map: entry };
    }
  }
  throw new Error(`section "${sectionId}" not found`);
}

/** Accept a generated NameItem into `book.generated.names` (idempotent by id). */
export function acceptName(ydoc: Y.Doc, item: NameItem): BookV1 {
  return applyTopLevelGenerated(ydoc, (g) => {
    const list = g.names ? [...g.names] : [];
    const idx = list.findIndex((x) => x.id === item.id);
    if (idx >= 0) list[idx] = item;
    else list.push(item);
    return { ...g, names: list };
  });
}

/** Accept a generated EpigraphItem into `book.generated.epigraphs` (idempotent by id). */
export function acceptEpigraph(ydoc: Y.Doc, item: EpigraphItem): BookV1 {
  return applyTopLevelGenerated(ydoc, (g) => {
    const list = g.epigraphs ? [...g.epigraphs] : [];
    const idx = list.findIndex((x) => x.id === item.id);
    if (idx >= 0) list[idx] = item;
    else list.push(item);
    return { ...g, epigraphs: list };
  });
}

/** Accept a generated FrameItem into `book.generated.frames` (idempotent by id). */
export function acceptFrame(ydoc: Y.Doc, item: FrameItem): BookV1 {
  return applyTopLevelGenerated(ydoc, (g) => {
    const list = g.frames ? [...g.frames] : [];
    const idx = list.findIndex((x) => x.id === item.id);
    if (idx >= 0) list[idx] = item;
    else list.push(item);
    return { ...g, frames: list };
  });
}

/** Accept a generated PromptItem into `book.generated.prompts` (idempotent by id). */
export function acceptPrompt(ydoc: Y.Doc, item: PromptItem): BookV1 {
  return applyTopLevelGenerated(ydoc, (g) => {
    const list = g.prompts ? [...g.prompts] : [];
    const idx = list.findIndex((x) => x.id === item.id);
    if (idx >= 0) list[idx] = item;
    else list.push(item);
    return { ...g, prompts: list };
  });
}

/** Accept a generated BookTitleItem into `book.generated.titles` (idempotent by id). */
export function acceptBookTitle(ydoc: Y.Doc, item: BookTitleItem): BookV1 {
  return applyTopLevelGenerated(ydoc, (g) => {
    const list = g.titles ? [...g.titles] : [];
    const idx = list.findIndex((x) => x.id === item.id);
    if (idx >= 0) list[idx] = item;
    else list.push(item);
    return { ...g, titles: list };
  });
}

/** Apply an accepted BookTitleItem to the book's metadata (`book.meta.title` and optional `subtitle`). */
export function applyBookTitle(
  ydoc: Y.Doc,
  item: Pick<BookTitleItem, 'title' | 'subtitle'>,
): BookV1 {
  const before = exportBook(ydoc) as BookV1;
  const after = structuredClone(before);
  after.meta.title = item.title.trim();
  if (item.subtitle && item.subtitle.trim()) {
    after.meta.subtitle = item.subtitle.trim();
  }
  writeChanges(ydoc, before as unknown as Rec, after as unknown as Rec);
  return exportBook(ydoc) as BookV1;
}

/** Save an accepted BookTitleItem into the book's Notebook (`book.notebook.notes`). */
export function saveBookTitleToNotebook(
  ydoc: Y.Doc,
  item: BookTitleItem,
  opts: { now?: () => Date } = {},
): BookV1 {
  const before = exportBook(ydoc) as BookV1;
  const after = structuredClone(before);
  const nowIso = (opts.now ?? (() => new Date()))().toISOString();
  const nb = (after.notebook && typeof after.notebook === 'object' ? after.notebook : {}) as {
    notes?: Array<Record<string, unknown>>;
    [k: string]: unknown;
  };
  const notes = Array.isArray(nb.notes) ? [...nb.notes] : [];
  const noteId = `nb-${item.id}`;
  const parts = [item.title];
  if (item.subtitle) parts.push(item.subtitle);
  parts.push(`Tagline: ${item.tagline}`);
  const entry = {
    id: noteId,
    title: `Book title idea: ${item.title}`,
    body: parts.join('\n\n'),
    updated: nowIso,
  };
  const existingIdx = notes.findIndex((n) => n && n.id === noteId);
  if (existingIdx >= 0) notes[existingIdx] = entry;
  else notes.unshift(entry);
  (after as unknown as Rec).notebook = { ...nb, notes };
  writeChanges(ydoc, before as unknown as Rec, after as unknown as Rec);
  return exportBook(ydoc) as BookV1;
}

/** Accept a generated ChapterNameItem into `book.generated.chapters` (idempotent by id). */
export function acceptChapterName(ydoc: Y.Doc, item: ChapterNameItem): BookV1 {
  return applyTopLevelGenerated(ydoc, (g) => {
    const list = g.chapters ? [...g.chapters] : [];
    const idx = list.findIndex((x) => x.id === item.id);
    if (idx >= 0) list[idx] = item;
    else list.push(item);
    return { ...g, chapters: list };
  });
}

/** Accept a generated ImagePromptItem into `book.generated.imagePrompts` (idempotent by id). */
export function acceptImagePrompt(ydoc: Y.Doc, item: ImagePromptItem): BookV1 {
  return applyTopLevelGenerated(ydoc, (g) => {
    const list = g.imagePrompts ? [...g.imagePrompts] : [];
    const idx = list.findIndex((x) => x.id === item.id);
    if (idx >= 0) list[idx] = item;
    else list.push(item);
    return { ...g, imagePrompts: list };
  });
}

/** Apply an accepted ChapterNameItem to a chapter/section's title (and subtitle if present). */
export function applyChapterTitle(
  ydoc: Y.Doc,
  sectionId: string,
  item: Pick<ChapterNameItem, 'title' | 'subtitle'>,
): BookV1 {
  const { map } = findSectionKey(ydoc, sectionId);
  ydoc.transact(() => {
    map.set('title', item.title.trim());
    if (item.subtitle && item.subtitle.trim()) {
      map.set('subtitle', item.subtitle.trim());
    }
  });
  return exportBook(ydoc) as BookV1;
}

/** Save an accepted writing prompt into the book's Notebook (`book.notebook.notes`). */
export function savePromptToNotebook(
  ydoc: Y.Doc,
  item: PromptItem,
  opts: { now?: () => Date } = {},
): BookV1 {
  const before = exportBook(ydoc) as BookV1;
  const after = structuredClone(before);
  const nowIso = (opts.now ?? (() => new Date()))().toISOString();
  const nb = (after.notebook && typeof after.notebook === 'object' ? after.notebook : {}) as {
    notes?: Array<Record<string, unknown>>;
    [k: string]: unknown;
  };
  const notes = Array.isArray(nb.notes) ? [...nb.notes] : [];
  const noteId = `nb-${item.id}`;
  const entry = {
    id: noteId,
    title: item.title,
    body: `${item.prompt}\n\nCraft hook: ${item.hook}`,
    updated: nowIso,
  };
  const existingIdx = notes.findIndex((n) => n && n.id === noteId);
  if (existingIdx >= 0) notes[existingIdx] = entry;
  else notes.unshift(entry);
  (after as unknown as Rec).notebook = { ...nb, notes };
  writeChanges(ydoc, before as unknown as Rec, after as unknown as Rec);
  return exportBook(ydoc) as BookV1;
}

/** Save an accepted image prompt brief into the book's Notebook (`book.notebook.notes`). */
export function saveImagePromptToNotebook(
  ydoc: Y.Doc,
  item: ImagePromptItem,
  opts: { now?: () => Date } = {},
): BookV1 {
  const before = exportBook(ydoc) as BookV1;
  const after = structuredClone(before);
  const nowIso = (opts.now ?? (() => new Date()))().toISOString();
  const nb = (after.notebook && typeof after.notebook === 'object' ? after.notebook : {}) as {
    notes?: Array<Record<string, unknown>>;
    [k: string]: unknown;
  };
  const notes = Array.isArray(nb.notes) ? [...nb.notes] : [];
  const noteId = `nb-${item.id}`;
  const entry = {
    id: noteId,
    title: item.title,
    body: `Use: ${item.use} · Medium: ${item.medium} · Aspect: ${item.aspectRatio}\n\n${item.prompt}\n\nAlt text: ${item.altText}`,
    updated: nowIso,
  };
  const existingIdx = notes.findIndex((n) => n && n.id === noteId);
  if (existingIdx >= 0) notes[existingIdx] = entry;
  else notes.unshift(entry);
  (after as unknown as Rec).notebook = { ...nb, notes };
  writeChanges(ydoc, before as unknown as Rec, after as unknown as Rec);
  return exportBook(ydoc) as BookV1;
}

/** Insert an accepted image prompt brief into a section's body as a `::: note` block. */
export function insertImagePromptIntoSection(
  ydoc: Y.Doc,
  sectionId: string,
  item: ImagePromptItem,
): BookV1 {
  const { key } = findSectionKey(ydoc, sectionId);
  const body = bodyDoc(ydoc, key);
  if (!body) throw new Error(`section "${sectionId}" has no attached body doc`);

  const before = exportBook(ydoc) as BookV1;
  const sec = before.sections.find((s) => s.id === sectionId);
  if (!sec) throw new Error(`section "${sectionId}" not found`);

  const block = `::: note Illustration brief — ${item.title}\nUse: ${item.use} · Medium: ${item.medium} · Aspect: ${item.aspectRatio}\n${item.prompt}\nAlt text: ${item.altText}\n:::`;
  const existing = String(sec.content || '').trimEnd();
  const nextContent = existing ? `${existing}\n\n${block}` : block;

  const frag = body.getXmlFragment(BODY_ROOT);
  body.transact(() => {
    if (frag.length > 0) frag.delete(0, frag.length);
    prosemirrorToYXmlFragment(toDoc(nextContent), frag);
  });

  return exportBook(ydoc) as BookV1;
}

/** Remove an accepted item from `book.generated` (and any binding pointing at a removed name). */
export function removeAcceptedItem(
  ydoc: Y.Doc,
  category: 'names' | 'titles' | 'chapters' | 'epigraphs' | 'frames' | 'prompts' | 'imagePrompts',
  id: string,
): BookV1 {
  return applyTopLevelGenerated(ydoc, (g) => {
    const next: GeneratedBookData = { ...g };
    if (category === 'names') {
      next.names = (g.names ?? []).filter((x) => x.id !== id);
      if (g.bindings) {
        const cleanedBindings: Record<string, string> = {};
        for (const [charId, nameId] of Object.entries(g.bindings)) {
          if (nameId !== id) cleanedBindings[charId] = nameId;
        }
        next.bindings = cleanedBindings;
      }
    } else if (category === 'titles') {
      next.titles = (g.titles ?? []).filter((x) => x.id !== id);
    } else if (category === 'chapters') {
      next.chapters = (g.chapters ?? []).filter((x) => x.id !== id);
    } else if (category === 'epigraphs') {
      next.epigraphs = (g.epigraphs ?? []).filter((x) => x.id !== id);
    } else if (category === 'prompts') {
      next.prompts = (g.prompts ?? []).filter((x) => x.id !== id);
    } else if (category === 'imagePrompts') {
      next.imagePrompts = (g.imagePrompts ?? []).filter((x) => x.id !== id);
    } else {
      next.frames = (g.frames ?? []).filter((x) => x.id !== id);
    }
    return next;
  });
}

/**
 * Bind (or unbind with `null`) a Covenant character (`bible.entries[].id`) to an
 * accepted `NameItem.id`. Records a History snapshot so changing a binding is
 * an ordinary undoable edit.
 */
export function bindCharacterName(
  ydoc: Y.Doc,
  characterId: string,
  nameItemId: string | null,
  opts: { snapshotLabel?: string; now?: () => Date } = {},
): BookV1 {
  const before = exportBook(ydoc) as BookV1;
  const after = structuredClone(before);
  const g = readGenerated(before);
  const bindings: Record<string, string> = { ...(g.bindings ?? {}) };

  if (nameItemId === null) {
    delete bindings[characterId];
  } else {
    const exists = (g.names ?? []).some((n) => n.id === nameItemId);
    if (!exists) {
      throw new Error(`Cannot bind character "${characterId}" to unaccepted name "${nameItemId}"`);
    }
    bindings[characterId] = nameItemId;
  }

  const nextGen = cleanGenerated({ ...g, bindings });
  if (nextGen) (after as unknown as Rec).generated = nextGen;
  else delete (after as unknown as Rec).generated;

  const now = opts.now ?? (() => new Date());
  const words = before.sections.reduce(
    (sum, s) => sum + (String(s.content || '').trim() ? String(s.content).trim().split(/\s+/).length : 0),
    0,
  );
  const snapId = `h-${now().getTime().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
  const history = Array.isArray(after.history) ? [...after.history] : [];
  history.unshift({
    id: snapId,
    name: opts.snapshotLabel ?? (nameItemId ? 'Bound character name' : 'Cleared character name binding'),
    at: now().toISOString(),
    words,
    auto: null,
    doc: { sections: structuredClone(before.sections) },
  });
  after.history = history;

  writeChanges(ydoc, before as unknown as Rec, after as unknown as Rec);
  return exportBook(ydoc) as BookV1;
}

/** Attach or clear a chapter/section epigraph (`section.epigraph`) through the book Y.Doc. */
export function setSectionEpigraph(
  ydoc: Y.Doc,
  sectionId: string,
  epigraph: SectionEpigraph | null,
): BookV1 {
  const { map } = findSectionKey(ydoc, sectionId);
  ydoc.transact(() => {
    if (epigraph && epigraph.text.trim()) {
      map.set('epigraph', {
        text: epigraph.text.trim(),
        attributedTo: epigraph.attributedTo.trim(),
      });
    } else {
      map.delete('epigraph');
    }
  });
  return exportBook(ydoc) as BookV1;
}

/** Insert an accepted document frame into a section's body using Beuk's `::: insert` container syntax. */
export function insertFrameIntoSection(
  ydoc: Y.Doc,
  sectionId: string,
  frame: FrameItem,
): BookV1 {
  const { key } = findSectionKey(ydoc, sectionId);
  const body = bodyDoc(ydoc, key);
  if (!body) throw new Error(`section "${sectionId}" has no attached body doc`);

  const before = exportBook(ydoc) as BookV1;
  const sec = before.sections.find((s) => s.id === sectionId);
  if (!sec) throw new Error(`section "${sectionId}" not found`);

  const block = formatFrameAsContainer(frame);
  const existing = String(sec.content || '').trimEnd();
  const nextContent = existing ? `${existing}\n\n${block}` : block;

  const frag = body.getXmlFragment(BODY_ROOT);
  body.transact(() => {
    if (frag.length > 0) frag.delete(0, frag.length);
    prosemirrorToYXmlFragment(toDoc(nextContent), frag);
  });

  return exportBook(ydoc) as BookV1;
}
