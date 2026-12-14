import * as Y from 'yjs';
import { initProseMirrorDoc } from '@tiptap/y-tiptap';
import type { Node as PMNode } from '@tiptap/pm/model';
import { bookSchema } from '@book/editor/index.js';
import { bodyDoc, bodyFragment, isBodyKnown } from '../../../src/book/editor/bodies.js';
import { sectionByKey, sectionKeys, sectionMapHasBody } from '../../../src/book/editor/sections.js';
import { bodyAtOf, bodyCaughtUp, placedRange, readAnchor, withoutBodyAt } from './anchors';
import { isNewFormSuggestion } from './carry';
import { readRawRevisions, writeRawRevisions } from './model';
import { contextAround, occOf, plainIndex, type PlainIndex, type YPlace } from './suggest';

/* BEUK:suggest — every copy of the book is sealed, ON THE COPY (design "Carry, History restore, copies": "The seal
   moves onto the copy"; re-check 9: a backup taken mid-edit detached a live suggestion). A copy (a backup, the shelf's
   save, a download, a History snapshot) holds the spine records but never the chapters' anchor entries (they live in
   each body doc's `suggest-anchors` map, which no export carries), so in the copy a record anchored here would wait
   for anchors that never come. So, reading this doc and writing only the copy:
   - a record drawn here (anchors.ts placedRange: its anchors resolve, the revs agree, its own words between them)
     leaves as `place: 'search'`, with the context and occ read here now: the copy places it once, by the unique rule,
     when its chapter is first opened;
   - a record anchored here and not drawn (unplaced: its words rewritten, its anchors on deleted items, the two halves
     of a grow apart) leaves detached, its words kept: never searched for in the copy;
   - a record still flagged for its first placing (carried, restored or copied here and its chapter not opened since,
     or an older build's: no `place: 'anchors'`, no anchor entry) leaves exactly as it is: the copy's own first
     placing decides it, as this doc's would; if it waits for text its body here has not received yet (anchors.ts
     `bodyAt`), it leaves detached; it never carries the stamp out;
   - a detached record, and an old offset-form note (its own `anchor`, no Yjs anchors), leave as they are.
   The live doc is only read: not one Yjs change is made to it (its state vector is the same before and after). */

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);

/** What each record of section `key` of `source` is written as in a copy, by id (only the records that change, and
 *  only the fields that change). Reads `source` only. A section whose body is not here gives nothing (it is copied as
 *  it is; a copy that leaves the tab is refused before that, store.ts arrivalGaps). */
function sealOf(source: Y.Doc, key: string): Map<string, Rec> {
  const out = new Map<string, Rec>();
  const map = sectionByKey(source, key);
  if (!(map instanceof Y.Map) || !sectionMapHasBody(map)) return out;
  // only new-form records have anchors (an old offset-form note's `anchor` is its own, and travels as it is)
  const list = readRawRevisions(map).filter((r) => isNewFormSuggestion(r) && typeof r.id === 'string' && r.detached !== true);
  if (!list.length) return out;
  const body = bodyDoc(source, key);
  const fragment = bodyFragment(source, key);
  if (!body || !fragment || !isBodyKnown(body)) return out;
  let pm: PMNode;
  let place: YPlace;
  try {
    const init = initProseMirrorDoc(fragment as never, bookSchema as never);
    pm = init.doc as unknown as PMNode;
    place = { ydoc: body, fragment, mapping: init.mapping as never };
  } catch {
    return out;
  }
  let index: PlainIndex | null = null;
  const idx = () => (index ??= plainIndex(pm));
  for (const r of list) {
    const id = r.id as string;
    // flagged for its first placing (no `place: 'anchors'`), which has not run here: left as it is, for the copy's own;
    // one still waiting for the text it was flagged against (anchors.ts bodyAt, not in this body yet) leaves detached:
    // the copy holds this body's text, the one it is not in; one whose text is here leaves without the stamp (the
    // copy's body is another doc, the stamp names a point of this one)
    if (r.place !== 'anchors' && !readAnchor(body, id)) {
      if (bodyAtOf(r)) out.set(id, bodyCaughtUp(body, r) ? {} : { detached: true });
      continue;
    }
    const at = placedRange(place, pm, body, r);
    if (!at) {
      out.set(id, { detached: true });
      continue;
    }
    const context = contextAround(pm, at.from, at.to);
    out.set(id, { place: 'search', context, occ: occOf(pm, { deleted: r.deleted as string, context }, at, idx()) });
  }
  return out;
}

/** `list` with `seal` laid over its records (detached ones as they are), and how many changed. */
function sealed(list: unknown[], seal: Map<string, Rec>): { list: unknown[]; n: number } {
  let n = 0;
  const next = list.map((r) => {
    if (!isRec(r) || typeof r.id !== 'string' || r.detached === true) return r;
    const o = seal.get(r.id);
    if (!o) return r;
    n++;
    return withoutBodyAt({ ...r, ...o });
  });
  return { list: next, n };
}

/** Seal the copy `copy` (a Y.Doc built from `source`'s encoded state: the same section keys and records) against
 *  `source`, for every section (or only `keys`). Writes only into `copy`. Returns how many records were written.
 *  No production caller: the interface the brief defined; the studio's copies go through `sealBook`. */
export function sealSuggestions(source: Y.Doc, copy: Y.Doc, keys?: Iterable<string>): number {
  let n = 0;
  for (const key of keys ?? sectionKeys(source)) {
    const seal = sealOf(source, key);
    if (!seal.size) continue;
    const map = sectionByKey(copy, key);
    if (!(map instanceof Y.Map)) continue;
    const recs = readRawRevisions(map);
    const s = sealed(recs, seal);
    if (!s.n) continue;
    writeRawRevisions(copy, map, () => s.list as Rec[]);
    n += s.n;
  }
  return n;
}

/** `book`, the book format of `source` (exportBook's: its sections in `source`'s order), with every section's records
 *  sealed against `source`. `book` itself is not changed: a new book is returned when anything is sealed. */
export function sealBook<B extends Rec>(source: Y.Doc, book: B): B {
  const secs = book.sections;
  if (!Array.isArray(secs)) return book;
  const keys = sectionKeys(source);
  const idAt = (k: string | undefined) => {
    const m = k === undefined ? undefined : sectionByKey(source, k);
    return m instanceof Y.Map ? m.get('id') : undefined;
  };
  const byId = new Map<unknown, string>();
  for (const k of keys) if (!byId.has(idAt(k))) byId.set(idAt(k), k);
  let changed = false;
  const out = secs.map((s: unknown, i: number) => {
    if (!isRec(s) || !Array.isArray(s.revisions) || !s.revisions.length) return s;
    const key = idAt(keys[i]) === s.id ? keys[i] : byId.get(s.id);
    if (key === undefined) return s;
    const r = sealed(s.revisions, sealOf(source, key));
    if (!r.n) return s;
    changed = true;
    return { ...s, revisions: r.list };
  });
  return changed ? { ...book, sections: out } : book;
}
