import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as Y from 'yjs';
import { getMetaValue, insertSectionsAt, moveSection, observeMetaKeys, observeSections, removeSection, sectionKeys, sectionPlain, sectionsCount, setMetaValue, writeChanges } from '@book/editor/index.js';
import type { BookV1 } from '@book/schema.js';
import { useBook, useBookIfAny } from './BookProvider';
import { allTextArrived, watchBook } from './store';

/* Typed book hooks (step 5 wave 1a, task 2). Every write goes through Yjs:
   - a book setting is a top-level key of the book. Since Agora Part 0B (model v3) it is stored as nested Yjs types in
     the `meta` map, and read and written only through the value door (src/book/editor model.ts getMetaValue,
     setMetaValue, writeChanges): a write changes only what differs, so two writers' changes to one value merge.
     setMeta never keeps the object it was handed, and a reader is always handed a fresh copy;
   - sections change only through structural operations through the
     sections door (src/book/editor/sections.ts: a move is one position
     write, the section itself stays), each one Y transaction (one undo
     step, one update).
   Keys and value types come from the book format (src/book/schema.ts). */

export type MetaKey = Exclude<keyof BookV1, 'sections'>;
export type MetaValue<K extends MetaKey> = BookV1[K];
/** One section as the book format writes it. */
export type BookSection = BookV1['sections'][number];

type Rec = Record<string, unknown>;

/** A top-level book value, read through the value door (getMetaValue: a fresh copy, its pictures' bytes filled in from
 *  the picture store), or undefined when the book has no such key. */
export function getMeta<K extends MetaKey>(ydoc: Y.Doc, key: K): MetaValue<K> | undefined {
  return getMetaValue(ydoc, key) as MetaValue<K> | undefined;
}

/** Store a top-level book value through the door, against the value as it stands now: only what differs from it is
 *  written (writeChanges), so what another writer changed elsewhere in the value stays. undefined removes the key; a
 *  value equal to the stored one writes nothing (no transaction). */
export function setMeta<K extends MetaKey>(ydoc: Y.Doc, key: K, value: MetaValue<K> | undefined): void {
  // pictures, fonts, the cover and research files are stored once in the picture store and named (model.ts BLOBS)
  setMetaValue(ydoc, key, value);
}

/** Several top-level values in ONE transaction (e.g. history and historyPool together), through the door against the
 *  values as they stand now: one writeChanges, so History's pair is written as one. Nothing changed: nothing written. */
export function setMetaMany(ydoc: Y.Doc, values: Partial<{ [K in MetaKey]: MetaValue<K> | undefined }>): void {
  const before: Rec = {}, after: Rec = {};
  for (const [k, v] of Object.entries(values)) {
    Object.defineProperty(before, k, { value: getMetaValue(ydoc, k), enumerable: true, writable: true, configurable: true });
    Object.defineProperty(after, k, { value: v, enumerable: true, writable: true, configurable: true });
  }
  writeChanges(ydoc, before, after);
}

/* useMeta's version of each value: one observer per book (observeMetaKeys) counts the changes to each top-level key,
   so a component re-reads a value (a fresh copy, getMetaValue) only when it changed, and a value that did not change
   keeps its identity across renders (a memo or effect keyed on it does not run again). */
const metaVersions = new WeakMap<Y.Doc, Map<string, number>>();
function metaVersion(ydoc: Y.Doc, key: string): number {
  let v = metaVersions.get(ydoc);
  if (!v) {
    const box = new Map<string, number>();
    v = box;
    metaVersions.set(ydoc, box);
    observeMetaKeys(ydoc, (keys) => {
      for (const k of keys) box.set(k, (box.get(k) ?? 0) + 1);
    });
  }
  return v.get(key) ?? 0;
}

/** The open book's spine (BookProvider's context; null with no book, or outside <BookProvider>). A component bound to a
 *  chapter's fragment takes the spine from here: the fragment's own doc is the chapter's body doc (model v3). */
export function useSpine(): Y.Doc | null {
  return useBookIfAny()?.spine ?? null;
}

/** The open book's value for `key` (through the door: getMeta), re-read when that key changes and only then. */
export function useMeta<K extends MetaKey>(key: K): MetaValue<K> | undefined {
  const { book } = useBook();
  const ydoc = book?.ydoc ?? null;
  const [, bump] = useState(0);
  const ver = ydoc ? metaVersion(ydoc, key) : 0;
  const seen = useRef(ver);
  seen.current = ver;
  useEffect(() => {
    if (!ydoc) return;
    // the key's value changed, at its top or anywhere inside it (meta.title is a field of the stored meta map)
    const off = observeMetaKeys(ydoc, (keys) => {
      if (keys.has(key)) bump((n) => n + 1);
    });
    // a change between this render and the subscription: read again
    if (metaVersion(ydoc, key) !== seen.current) bump((n) => n + 1);
    return off;
  }, [ydoc, key]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => (ydoc ? getMeta(ydoc, key) : undefined), [ydoc, key, ver]);
}

/* ---- sections ---- */

/** The sections as book format (content as text), for reading. Strict by default (a chapter whose text has not arrived
 *  refuses: BookExportError); `display` (R35a): for showing only, such a chapter comes back with its fields, no content,
 *  and `pending: true`. */
export function sectionsPlain(ydoc: Y.Doc, opts: { display?: boolean } = {}): unknown[] {
  return sectionKeys(ydoc).map((k, i) => sectionPlain(ydoc, k, `sections[${i}]`, opts.display ? 'mark' : 'refuse'));
}

/** True while every chapter's text has arrived in this tab (store.ts allTextArrived), re-read as the book changes (a
 *  body's arrival is its own transaction). A keystroke in a book that is all here reads nothing. */
export function useAllArrived(ydoc: Y.Doc | null): boolean {
  const read = () => !ydoc || allTextArrived(ydoc);
  const [all, setAll] = useState(read);
  const now = useRef(all);
  now.current = all;
  useEffect(() => {
    setAll(read());
    if (!ydoc) return;
    return watchBook(ydoc, (docKey) => {
      if (docKey !== '' && now.current) return;
      const next = read();
      if (next !== now.current) setAll(next); // (no render at all for a change that leaves it as it was)
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ydoc]);
  return all;
}

export type SectionOps = {
  length: number;
  /** Insert book-format sections at `index` (one transaction). */
  insert: (index: number, list: readonly BookSection[] | readonly unknown[]) => void;
  /** Remove `count` sections from `index` (one transaction). */
  remove: (index: number, count?: number) => void;
  /** Move the section at `from` so it stands at `to` (indices before the move; one transaction). */
  move: (from: number, to: number) => void;
  /** Insert a copy of the section at `index` right after it, with `patch` laid over it (a new id, at least). One transaction. */
  duplicate: (index: number, patch: Partial<BookSection> & { id: string }) => void;
};

/** The structural operations on a book's sections, each one Y transaction. */
export function sectionOps(ydoc: Y.Doc): SectionOps {
  return {
    get length() {
      return sectionsCount(ydoc);
    },
    insert: (index, list) => void insertSectionsAt(ydoc, index, list),
    remove: (index, count = 1) => {
      const gone = sectionKeys(ydoc).slice(Math.max(0, index), Math.max(0, index) + count);
      ydoc.transact(() => gone.forEach((k) => removeSection(ydoc, k)));
    },
    move: (from, to) => {
      const keys = sectionKeys(ydoc);
      if (from === to || from < 0 || from >= keys.length) return;
      // the section's position only: its Y.Map, its text and an editor bound to it stay (spec 2026-11-01)
      moveSection(ydoc, keys[from]!, to);
    },
    duplicate: (index, patch) => {
      const k = sectionKeys(ydoc)[index];
      if (k === undefined) return;
      // the copy's text is read from the section's body doc (refused, nothing inserted, while it has not arrived)
      const s = sectionPlain(ydoc, k, `sections[${index}]`);
      const copy = s && typeof s === 'object' && !Array.isArray(s) ? { ...(s as Rec), ...patch } : s;
      insertSectionsAt(ydoc, index + 1, [copy]);
    },
  };
}

/** The open book's structural section operations, and its section count (re-read when the list changes). */
export function useSections(): SectionOps | null {
  const { book } = useBook();
  const ydoc = book?.ydoc ?? null;
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!ydoc) return;
    const on = () => setN(sectionsCount(ydoc));
    on();
    return observeSections(ydoc, on);
  }, [ydoc]);
  const ops = useMemo(() => (ydoc ? sectionOps(ydoc) : null), [ydoc]);
  void n;
  return ops;
}

/** A stable callback that writes one meta key of the open book (no-op with no book). */
export function useSetMeta<K extends MetaKey>(key: K): (value: MetaValue<K> | undefined) => void {
  const { book } = useBook();
  const ydoc = book?.ydoc ?? null;
  return useCallback((value) => {
    if (ydoc) setMeta(ydoc, key, value);
  }, [ydoc, key]);
}
