import * as Y from 'yjs';
import { packValue, unpackValue } from './pics.js';
import { isPosition, spread } from './order.js';
import { placeOrder } from './sections.js';

/* BEUK:values — a book's top-level values as nested Yjs types, written through one door (Agora Part 0B, model v3).

   Why: stored whole, a value is replaced whole, so two writers who change two fields of one object (or add two
   elements to one list) at once lose one of the two edits. Stored as nested types and written only where they
   differ from the base the writer read, both edits stay.

   Stored shapes (toStored / fromStored):
   - object -> Y.Map. A field is stored under its own name, except a name starting with "~", which gains a leading
     "~" (so the markers below can never collide with a field). KEYS ("~keys") holds the field order as a JSON array.
   - keyed list -> Y.Map { "~list": true, items: Y.Map<id, stored>, order: Y.Map<id, position> }. A list of objects
     with distinct non-empty string ids merges element by element, ordered by positions (order.ts, the scheme the
     book's sections use).
   - anything else (a leaf: string, number, bool, null, an array that is not a keyed list) -> its JSON value, after
     packValue (a big picture's data named "beuk-pic:<sha>", its bytes held once in `blobs`).
   - a container marked ABSENT ("~absent") reads as MISSING: the book has no such value. The first real write into it
     clears the mark. Made at import, so two writers adding the first note at once write into one container.

   applyChange(before, after) writes only what changed between the two, so what someone else changed since `before`
   stays. Where one thing is changed by both (the same field, the same new key deeper down), one write wins on every
   doc: Yjs decides, the same everywhere. */

/** Marks a Y.Map as a keyed list. */
export const LIST = '~list';
/** An object's field order, a JSON array of its (unescaped) field names. */
export const KEYS = '~keys';
/** Marks a container the book does not have (yet). */
export const ABSENT = '~absent';

/** Stands for an absent `before` or `after`: the value does not exist. */
export const MISSING: unique symbol = Symbol('beuk.values.missing');

/** The lists that merge per element even while empty (a list with ids merges wherever it stands). `[]` marks an array
 *  element, `<type>` any key. */
export const KEYED_PATHS: readonly string[] = [
  'images', 'fonts', 'customThemes', 'history',
  'outline.filters', 'outline.threads', 'outline.fields',
  'bible.entries', 'bible.entries[].changes', 'bible.fields.<type>',
  'notebook.notes', 'research.files',
  'generated.names', 'generated.titles', 'generated.chapters', 'generated.epigraphs', 'generated.frames', 'generated.prompts',
  'generated.imagePrompts',
  // Recently removed (2026-12-08): each entry's id is its section's, so two writers' deletes merge entry by entry
  'removed',
  // a comment's replies (notes.ts: each comment one entry of its section, its replies merging reply by reply)
  'section.comments[].replies',
];

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
/** Own data property, so a key such as "__proto__" is set as data, never as the prototype. */
const setOwn = (o: Rec, k: string, v: unknown): void => {
  Object.defineProperty(o, k, { value: v, writable: true, enumerable: true, configurable: true });
};
/** A field's name as the Y.Map stores it. */
const esc = (k: string): string => (k.startsWith('~') ? '~' + k : k);
/** The field a Y.Map key stands for, or null for a marker ("~list", "~keys", "~absent"). */
const unesc = (k: string): string | null => (k.startsWith('~~') ? k.slice(1) : k.startsWith('~') ? null : k);
/** An own field's value (never a built-in member such as "constructor" or "__proto__"), else undefined. */
const val = (o: Rec, k: string): unknown => (Object.hasOwn(o, k) ? o[k] : undefined);
const keysOf = (o: Rec): string[] => Object.keys(o).filter((k) => val(o, k) !== undefined);
const plain = (v: unknown): unknown => (v instanceof Y.AbstractType ? v.toJSON() : v === undefined ? v : structuredClone(v));

const keyedPathRes = KEYED_PATHS.map((p) => new RegExp('^' + p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace('<type>', '.+') + '$'));
const keyedPath = (path: string): boolean => keyedPathRes.some((r) => r.test(path));

/** Whether `v` (standing at `path`) is stored as a keyed list: every element an object with a distinct non-empty
 *  string `id`, or an empty list at a known keyed path. Any other array is one value. */
export function isKeyedList(v: unknown, path: string): boolean {
  if (!Array.isArray(v)) return false;
  if (v.length === 0) return keyedPath(path);
  const seen = new Set<string>();
  for (const e of v) {
    if (!isRec(e) || typeof e.id !== 'string' || e.id === '' || seen.has(e.id)) return false;
    seen.add(e.id);
  }
  return true;
}

/** Structural equality, object key order and array order included (a reorder is a change). */
export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((x, i) => deepEqual(x, b[i]));
  }
  const ka = keysOf(a as Rec), kb = keysOf(b as Rec);
  if (ka.length !== kb.length) return false;
  return ka.every((k, i) => k === kb[i] && deepEqual(val(a as Rec, k), val(b as Rec, k)));
}

const sameList = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

const isListMap = (v: unknown): v is Y.Map<unknown> =>
  v instanceof Y.Map && v.get(LIST) === true && v.get('items') instanceof Y.Map && v.get('order') instanceof Y.Map;
const isObjectMap = (v: unknown): v is Y.Map<unknown> => v instanceof Y.Map && v.get(LIST) !== true;

/** An empty container marked ABSENT, to set where the book has no value yet: `object` (a Y.Map) or `list` (a keyed list). */
export function absentContainer(kind: 'object' | 'list'): Y.Map<unknown> {
  const m = new Y.Map<unknown>();
  if (kind === 'list') {
    m.set(LIST, true);
    m.set('items', new Y.Map<unknown>());
    m.set('order', new Y.Map<unknown>());
  }
  m.set(ABSENT, true);
  return m;
}

/** A list map's element ids by (position, id); an id without a usable position goes last, by id. */
function listIds(items: Y.Map<unknown>, order: Y.Map<unknown>): string[] {
  const placed: [string, string][] = [];
  const loose: string[] = [];
  for (const id of items.keys()) {
    const p = order.get(id);
    if (isPosition(p)) placed.push([p, id]);
    else loose.push(id);
  }
  placed.sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : x[1] < y[1] ? -1 : x[1] > y[1] ? 1 : 0));
  loose.sort();
  return [...placed.map((x) => x[1]), ...loose];
}

/** Write a fresh copy of one element of a top-level keyed list (its `items` entry and its `order` position), unchanged.
 *  A delete only removes the item it has seen, so a removal of that element made concurrently elsewhere (another tab,
 *  another device, not yet merged) no longer takes it: the copy survives the merge. For a writer that has just chosen
 *  to keep using the element (studio BEUK:pictures, an upload that reuses an existing picture). The cost: a concurrent
 *  edit of a field of the old copy is lost to this one. Call inside the write's transaction. False (nothing written):
 *  the value is not a keyed list, or holds no such id. */
export function keepListElement(ydoc: Y.Doc, key: string, id: string): boolean {
  const list = ydoc.getMap<unknown>('meta').get(key); // 'meta': model.ts META
  if (!isListMap(list)) return false;
  const items = list.get('items') as Y.Map<unknown>, order = list.get('order') as Y.Map<unknown>;
  if (!items.has(id)) return false;
  const plain = fromStored(items.get(id));
  const pos = order.get(id);
  items.set(id, toStored(ydoc, unpackValue(ydoc, plain), key + '[]'));
  if (pos !== undefined) order.set(id, pos);
  return true;
}

/* ---- toStored / fromStored ---- */

/** The value of field `k` of `v` to store. A picture's own data (a string `data` beside a string `mediaType`) is named
 *  here, its bytes put in `blobs`: the object is a Y.Map, so packValue never sees it whole. Every write of a field goes
 *  through this, the first write and every later one. */
function namedData(ydoc: Y.Doc, v: Rec, k: string): unknown {
  const x = val(v, k);
  const mt = val(v, 'mediaType');
  if (k === 'data' && typeof x === 'string' && typeof mt === 'string') return (packValue(ydoc, { mediaType: mt, data: x }, true, true) as Rec).data;
  return x;
}

/** A value in its stored form, ready to `set` into a Y.Map (or to be a field of one). `path` is where it stands in the
 *  book ("bible.entries", an element's is "bible.entries[]"). Pictures are named and their bytes stored in `blobs`:
 *  call it inside the write's transaction. */
export function toStored(ydoc: Y.Doc, v: unknown, path: string): unknown {
  if (isRec(v)) {
    const m = new Y.Map<unknown>();
    const keys = keysOf(v);
    for (const k of keys) {
      const x = namedData(ydoc, v, k);
      m.set(esc(k), toStored(ydoc, x, path + '.' + k));
    }
    m.set(KEYS, keys);
    return m;
  }
  if (Array.isArray(v) && isKeyedList(v, path)) {
    const m = new Y.Map<unknown>();
    const items = new Y.Map<unknown>(), order = new Y.Map<unknown>();
    const pos = spread(null, null, v.length);
    (v as Rec[]).forEach((e, i) => {
      items.set(e.id as string, toStored(ydoc, e, path + '[]'));
      order.set(e.id as string, pos[i]!);
    });
    m.set(LIST, true);
    m.set('items', items);
    m.set('order', order);
    return m;
  }
  return packValue(ydoc, structuredClone(v), true, true); // a new entry: its pictures' bytes are set with it (pics.ts)
}

/** A stored value as plain JSON, objects in their stored field order, lists in their stored order; pictures still named
 *  (`unpackValue` fills them). A container marked ABSENT is MISSING. */
export function fromStored(s: unknown): unknown {
  if (!(s instanceof Y.Map)) return plain(s);
  if (s.has(ABSENT)) return MISSING;
  if (s.get(LIST) === true) {
    const items = s.get('items'), order = s.get('order');
    if (!(items instanceof Y.Map) || !(order instanceof Y.Map)) return [];
    const out: unknown[] = [];
    for (const id of listIds(items, order)) {
      const e = fromStored(items.get(id));
      if (e !== MISSING) out.push(e);
    }
    return out;
  }
  const fields = new Map<string, unknown>();
  for (const [sk, x] of s.entries()) {
    const k = unesc(sk);
    if (k === null) continue;
    const v = fromStored(x);
    if (v !== MISSING) fields.set(k, v);
  }
  const order = s.get(KEYS);
  const out: Rec = {};
  if (Array.isArray(order)) for (const k of order) if (typeof k === 'string' && fields.has(k) && !Object.hasOwn(out, k)) setOwn(out, k, fields.get(k));
  for (const k of [...fields.keys()].filter((x) => !Object.hasOwn(out, x)).sort()) setOwn(out, k, fields.get(k));
  return out;
}

/** fromStored for a stored value as JSON: what `toJSON()` of the stored types gives (a build before notes.ts copies a
 *  note's entry so, re-review I-1). The same plain value fromStored gives. An object without a field order (not a
 *  stored one) keeps its own key order. */
export function fromStoredJSON(s: unknown): unknown {
  if (!isRec(s)) return s === undefined ? s : structuredClone(s);
  if (Object.hasOwn(s, ABSENT)) return MISSING;
  if (val(s, LIST) === true) {
    const items = val(s, 'items'), order = val(s, 'order');
    if (!isRec(items) || !isRec(order)) return [];
    const placed: [string, string][] = [];
    const loose: string[] = [];
    for (const id of Object.keys(items)) {
      const p = val(order, id);
      if (isPosition(p)) placed.push([p, id]);
      else loose.push(id);
    }
    placed.sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : x[1] < y[1] ? -1 : x[1] > y[1] ? 1 : 0));
    loose.sort();
    const out: unknown[] = [];
    for (const id of [...placed.map((x) => x[1]), ...loose]) {
      const e = fromStoredJSON(val(items, id));
      if (e !== MISSING) out.push(e);
    }
    return out;
  }
  const fields = new Map<string, unknown>();
  for (const sk of Object.keys(s)) {
    const k = unesc(sk);
    if (k === null) continue;
    const v = fromStoredJSON(val(s, sk));
    if (v !== MISSING) fields.set(k, v);
  }
  const order = val(s, KEYS);
  if (!Array.isArray(order)) {
    const own: Rec = {};
    for (const [k, v] of fields) setOwn(own, k, v);
    return own;
  }
  const out: Rec = {};
  for (const k of order) if (typeof k === 'string' && fields.has(k) && !Object.hasOwn(out, k)) setOwn(out, k, fields.get(k));
  for (const k of [...fields.keys()].filter((x) => !Object.hasOwn(out, x)).sort()) setOwn(out, k, fields.get(k));
  return out;
}

/* ---- the change door ---- */

/** Write the difference between `before` (what this writer read) and `after` (what it wants) into `parent[key]`, and
 *  nothing else: what another writer changed since `before` stays. `key` is the physical key in `parent` (a top-level
 *  book key as it is; below that, an object's field escaped); `path` is where the value stands in the book. `before` or
 *  `after` is MISSING when the value does not exist. One transaction. */
export function applyChange(ydoc: Y.Doc, parent: Y.Map<unknown>, key: string, before: unknown, after: unknown, path: string): void {
  ydoc.transact(() => apply(ydoc, parent, key, before, after, path));
}

function apply(ydoc: Y.Doc, parent: Y.Map<unknown>, key: string, before: unknown, after: unknown, path: string): void {
  if (deepEqual(before, after)) return;
  const cur = parent.get(key);
  if (after === MISSING) {
    if (cur instanceof Y.Map && cur.has(ABSENT)) return; // already reads as missing
    parent.delete(key);
    return;
  }

  if (isRec(after) && (isRec(before) || before === MISSING) && isObjectMap(cur)) {
    const b: Rec = before === MISSING ? {} : (before as Rec);
    const bk = keysOf(b), ak = keysOf(after);
    for (const k of [...bk, ...ak.filter((x) => val(b, x) === undefined)]) {
      if (val(after, k) === undefined) { cur.delete(esc(k)); continue; } // this writer removed it
      const had = val(b, k) !== undefined;
      if (had && deepEqual(b[k], after[k])) continue; // this writer did not touch it
      apply(ydoc, cur, esc(k), had ? b[k] : MISSING, namedData(ydoc, after, k), path + '.' + k);
    }
    if (!sameList(bk, ak)) cur.set(KEYS, ak);
    cur.delete(ABSENT);
    return;
  }

  if (
    Array.isArray(after) && isKeyedList(after, path) && isListMap(cur) &&
    (before === MISSING || (Array.isArray(before) && (before.length === 0 || isKeyedList(before, path))))
  ) {
    const items = cur.get('items') as Y.Map<unknown>, order = cur.get('order') as Y.Map<unknown>;
    const byId = (l: unknown): Map<string, Rec> => new Map(Array.isArray(l) ? (l as Rec[]).map((e) => [e.id as string, e]) : []);
    const b = byId(before), a = byId(after);
    for (const id of b.keys()) if (!a.has(id)) { items.delete(id); order.delete(id); }
    const fresh = new Set<string>();
    for (const [id, el] of a) {
      if (b.has(id)) apply(ydoc, items, id, b.get(id), el, path + '[]');
      else { items.set(id, toStored(ydoc, el, path + '[]')); fresh.add(id); }
    }
    // where each id stands now (the other writers' too); a new id waits until it is placed
    const ids = listIds(items, order).filter((id) => !fresh.has(id));
    const wanted = [...a.keys()].filter((id) => items.has(id)); // an element another writer deleted and this one did not touch stays gone
    for (const id of wanted) {
      if (!fresh.has(id)) continue;
      let at = 0; // right after the nearest earlier id of `after` that is placed, else first
      for (let j = wanted.indexOf(id) - 1; j >= 0; j--) {
        const p = ids.indexOf(wanted[j]!);
        if (p >= 0) { at = p + 1; break; }
      }
      ids.splice(at, 0, id);
    }
    // this writer's ids fill their own slots in its order; every other id keeps its slot (setSectionOrder's rule)
    const mine = new Set(wanted);
    let w = 0;
    for (let i = 0; i < ids.length; i++) if (mine.has(ids[i]!)) ids[i] = wanted[w++]!;
    placeOrder(order, ids);
    cur.delete(ABSENT);
    return;
  }

  parent.set(key, toStored(ydoc, after, path)); // a leaf, or the shape changed: the last writer wins
}
