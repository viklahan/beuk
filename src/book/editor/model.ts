import * as Y from 'yjs';
import { readBook, type ReadResult } from '../read.js';
import { attachBody, bodyDoc, bodyEntries, isBodyKnown } from './bodies.js';
import { combineHistory, splitHistory, type StoredEntry } from './historyStore.js';
import { BLOB_MARKS, BLOB_ORIGIN, BLOBS, PIC_REF, isPicRef, packValue, unpackValue } from './pics.js';
import { BookExportError, LAYOUT, MODEL, insertSectionsAt, sectionKeys, sectionPlain, type PendingMode } from './sections.js';
import { LIST, MISSING, absentContainer, applyChange, deepEqual, fromStored, toStored } from './values.js';

/* BEUK:editor-model — a book as a spine Y.Doc plus one Y.Doc per chapter body (model v3, Agora Part 0B).

   The spine:
   - `meta` (Y.Map): every top-level value of the book except `sections`, stored through the value door
     (values.ts): an object as a Y.Map field by field (its key order kept), a list of objects with ids as a keyed list
     element by element, anything else as one JSON value; pictures named "beuk-pic:<sha256>", bytes once in `blobs`.
     Every write goes through writeChanges(before, after), which writes only what changed, so what another writer
     changed since `before` stays.
   - History (`history` + `historyPool`, one pair): when splitHistory takes the pair, `meta.history` is a keyed list
     of the snapshots, each element { id, snap: [{ entry, pool }] }: the snapshot with its own small pool as ONE JSON
     value, so its pool stand-ins and its pool never get out of step; no `meta.historyPool` is stored, and the list
     map's own field `poolKeys` holds the pool's key order (an ordered array: a book synced through the shelf comes
     back from Postgres jsonb with its pool reordered; inside the list map, so it is replaced together with the list,
     ruling R16). The pair is rebuilt on read exactly as 1.0's histPack builds it (historyStore.ts). A pair
     splitHistory refuses is stored whole, as two JSON values, as before. `layout.history` says which
     ('split' / 'whole'); the stored shape is what is read (a keyed list map is split).
   - Optional containers (`colour`, `outline`, `bible`, `notebook`, `research`, and the keyed lists inside them) the
     book lacks are made at import, empty and marked `~absent`: they export as absent, and two writers adding the
     first note at once write into one container.
   - the sections (sections.ts: `secs` + `order`, one Y.Map of JSON fields per section; a section whose text is a
     string has its text in its body doc, bodies.ts).
   - `layout` (Y.Map): `keys`, the book's top-level key order (a key no longer in the book is skipped; one added since
     goes after them, sorted, so every tab exports the same order), `model` 3, `history`.
   - `blobs` (pics.ts): the book's pictures, fonts, cover and research files, each distinct content once, and
     `blobMarks`, the two-phase collect's marks (collectBlobs).

   importBook runs readBook (the one door every book goes through) and refuses a book readBook did not read as 'ok'
   ('newer' or 'failed' must never be saved). exportBook writes book-format v1 back, byte for byte what was imported
   (JSON.stringify, key order included), and refuses with BookExportError a section whose text has not arrived.
   Pure TypeScript: no DOM, runs in Node and the browser.

   The one normalisation: Yjs stores strings as UTF-8 (lib0), so a lone UTF-16 surrogate (half of an emoji, cut by
   some old tool) cannot survive it and would silently become U+FFFD. importBook does that replacement itself, before
   anything reaches a Y.Doc, in every string and key of the book (section content, meta, everything), and reports each
   one in `textWarnings` (path, section id, field, count) so the studio can tell the writer. Nothing else is changed.

   A v1 or v2 Y.Doc (one doc per book) is read by v2.ts, frozen, for the migration only. */

export const META = 'meta';
export { SECTIONS, SECS, ORDER, LAYOUT, BODY, TEXT, MODEL, MIGRATE_ORIGIN, PENDING, escKey, BookExportError, fragmentText, sectionPlain } from './sections.js';
export type { PendingMode } from './sections.js';
export { BLOBS, BLOB_MARKS, BLOB_ORIGIN, PIC_REF, PIC_MIN, isPicRef, picSwapValue, shaOfData, packValue, unpackValue } from './pics.js';
/** `layout.history`: 'split' (one stored element per snapshot) or 'whole' (the pair as two JSON values). */
export const HISTORY_MODE = 'history';
/** The field of the split `meta.history` list map that holds the History pool's own key order, an ordered array of
 *  its list names (ruling R16: inside the list, so a replacement carries its own order and an in-place reorder is an
 *  edit inside the list it belongs to). */
export const HISTORY_POOL_KEYS = 'poolKeys';
/** How long a picture nothing names stays stored after a collect first marks it (collectBlobs, ruling R17). */
export const BLOB_GRACE_MS = 24 * 60 * 60 * 1000;

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
/** Own data property, so a key such as "__proto__" is set as data, never as the prototype. */
const setOwn = (o: Rec, k: string, v: unknown): void => {
  Object.defineProperty(o, k, { value: v, writable: true, enumerable: true, configurable: true });
};
const own = (o: Rec, k: string): unknown => (Object.hasOwn(o, k) && o[k] !== undefined ? o[k] : MISSING);

/** A string (or key) importBook had to change: lone surrogates replaced with U+FFFD. `sectionId` names the section when the
 *  string is inside one; `field` is the key holding it (for a renamed key, the key itself). */
export type TextWarning = { code: 'lone-surrogate'; path: string; sectionId: string | null; field: string; count: number };
export type ImportResult = Omit<ReadResult, 'book'> & { ydoc: Y.Doc; textWarnings: TextWarning[] };

const SURROGATE = /[\uD800-\uDFFF]/;
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

/** `v` with every lone surrogate in its strings and keys replaced by U+FFFD; each change is reported. */
function wellFormed(v: unknown, path: string, sectionId: string | null, field: string, out: TextWarning[]): unknown {
  if (typeof v === 'string') {
    if (!SURROGATE.test(v)) return v;
    let count = 0;
    const w = v.replace(LONE_SURROGATE, () => { count++; return '\uFFFD'; });
    if (count) out.push({ code: 'lone-surrogate', path, sectionId, field, count });
    return w;
  }
  if (Array.isArray(v)) {
    let changed = false;
    const a = v.map((x, i) => { const y = wellFormed(x, `${path}[${i}]`, sectionId, field, out); if (y !== x) changed = true; return y; });
    return changed ? a : v;
  }
  if (isRec(v)) {
    let changed = false;
    const o: Rec = {};
    for (const [k, x] of Object.entries(v)) {
      const nk = wellFormed(k, path ? `${path}.${k}` : k, sectionId, k, out) as string;
      const y = wellFormed(x, path ? `${path}.${nk}` : nk, sectionId, nk, out);
      if (nk !== k || y !== x) changed = true;
      setOwn(o, nk, y);
    }
    return changed ? o : v;
  }
  return v;
}

/** The read book made safe for Yjs (lone surrogates only), with the list of what changed. Shared with v2.ts. */
export function forYjs(book: Rec): { book: Rec; textWarnings: TextWarning[] } {
  const textWarnings: TextWarning[] = [];
  const out: Rec = {};
  for (const [k, v] of Object.entries(book)) {
    if (k === 'sections' && Array.isArray(v)) {
      setOwn(out, k, v.map((sec, i) => wellFormed(sec, `sections[${i}]`, isRec(sec) && typeof sec.id === 'string' ? sec.id : null, 'sections', textWarnings)));
    } else {
      const nk = wellFormed(k, k, null, k, textWarnings) as string;
      setOwn(out, nk, wellFormed(v, nk, null, nk, textWarnings));
    }
  }
  return { book: out, textWarnings };
}

export class BookImportError extends Error {
  readonly read: ReadResult;
  constructor(read: ReadResult) {
    super(`this book cannot be opened for editing: readBook returned status '${read.status}'`);
    this.name = 'BookImportError';
    this.read = read;
  }
}

/** A 1.0 backup file (`.beuk-backup.json`: { format: "beuk-backup", version, exportedAt, book }) -> its book; anything else as is. */
export function unwrapBackup(doc: unknown): unknown {
  return isRec(doc) && doc.format === 'beuk-backup' && Object.hasOwn(doc, 'book') ? doc.book : doc;
}

/* ---- optional containers ---- */

/** The optional top-level objects, each with the keyed lists inside it that merge per element while empty. */
const OPTIONAL: Readonly<Record<string, readonly string[]>> = {
  colour: [],
  outline: ['filters', 'threads', 'fields'],
  bible: ['entries'],
  notebook: ['notes'],
  research: ['files'],
  generated: ['names', 'titles', 'chapters', 'epigraphs', 'frames', 'prompts', 'imagePrompts'],
};

/** The optional top-level keyed lists: made empty and marked absent at import when the book lacks one (two writers
 *  adding the first element at once write into one list), and an empty one exports as absent (the book format writes
 *  `removed` only when it holds something, so a book that never deleted anything exports as before). */
const OPTIONAL_LISTS: readonly string[] = ['removed'];

/** Each optional container the book lacks, and each such list missing from one it has, made empty and marked absent. */
function makeAbsent(meta: Y.Map<unknown>, book: Rec): void {
  for (const k of OPTIONAL_LISTS) if (own(book, k) === MISSING) meta.set(k, absentContainer('list'));
  for (const [k, lists] of Object.entries(OPTIONAL)) {
    const v = own(book, k);
    if (v === MISSING) {
      const c = absentContainer('object');
      for (const l of lists) c.set(l, absentContainer('list'));
      meta.set(k, c);
    } else if (isRec(v)) {
      const c = meta.get(k);
      if (c instanceof Y.Map) for (const l of lists) if (own(v, l) === MISSING) c.set(l, absentContainer('list'));
    }
  }
}

/* ---- History ---- */

const HISTORY = 'history';
const HISTORY_POOL = 'historyPool';
const PAIR: readonly string[] = [HISTORY, HISTORY_POOL];
/** 1.0's histPack writes images, fonts, covers, and research only when it holds something (combineHistory writes a
 *  list left out of the order last, and only when it holds something). Read when no pool key order is stored. */
const DEFAULT_POOL_KEYS: readonly string[] = ['images', 'fonts', 'covers'];

type Pair = { h: unknown; p: unknown };
/** The stored element of each snapshot: its id, and the snapshot with its own pool as one JSON value, pictures named.
 *  With `write`, a picture whose bytes are not stored yet is added to `blobs`; one already stored is not set again. */
const wrap = (ydoc: Y.Doc, entries: readonly StoredEntry[], write: boolean): Rec[] =>
  entries.map((e) => ({ id: e.entry.id, snap: [packValue(ydoc, e, write)] }));
const isStoredEntry = (v: unknown): v is StoredEntry => isRec(v) && isRec(v.entry) && isRec(v.pool);
const sameList = (a: unknown, b: readonly string[]): boolean => Array.isArray(a) && a.length === b.length && a.every((x, i) => x === b[i]);

/** A split store: `meta.history` is a keyed list map (one element per snapshot). Anything else is whole mode. */
const isSplitStore = (h: unknown): h is Y.Map<unknown> => h instanceof Y.Map && h.get(LIST) === true;
/** The pool key order a split list map holds, or null (none stored: the 1.0 default order is read). */
const storedPoolKeys = (h: Y.Map<unknown>): string[] | null => {
  const pk = h.get(HISTORY_POOL_KEYS);
  return Array.isArray(pk) && pk.every((k) => typeof k === 'string') ? (pk as string[]) : null;
};

/** The History pool's stored key order (split mode), or null: whole mode, or none stored. */
export function historyPoolKeys(ydoc: Y.Doc): string[] | null {
  const h = ydoc.getMap<unknown>(META).get(HISTORY);
  return isSplitStore(h) ? storedPoolKeys(h) : null;
}

/** The History pair as stored (pictures still named), each side MISSING when the book has none. */
function readPair(ydoc: Y.Doc): { history: unknown; historyPool: unknown } {
  const meta = ydoc.getMap<unknown>(META);
  const h = meta.get(HISTORY);
  if (isSplitStore(h)) {
    const list = fromStored(h);
    if (!Array.isArray(list)) return { history: MISSING, historyPool: MISSING };
    const entries = list.map((el) => {
      const s = isRec(el) && Array.isArray(el.snap) ? el.snap[0] : undefined;
      if (!isStoredEntry(s)) throw new BookExportError('history: a stored snapshot cannot be read');
      return s;
    });
    const { history, historyPool } = combineHistory(entries, storedPoolKeys(h) ?? DEFAULT_POOL_KEYS);
    return { history, historyPool };
  }
  return {
    history: meta.has(HISTORY) ? fromStored(h) : MISSING,
    historyPool: meta.has(HISTORY_POOL) ? fromStored(meta.get(HISTORY_POOL)) : MISSING,
  };
}

/** Write the History pair `a` (the writer's base was `b`). Call inside a transaction.
 *
 *  - In place, whenever the store is split and `a` splits (rulings R12, R14, R18): only the snapshots that changed
 *    are written, through the door. The base is the writer's own (when it splits) or, for a writer that read the
 *    book while it was whole, the stored snapshots whose ids its base held: a snapshot that reached the doc after
 *    the writer read its base is not in it, so it stays (what another writer changed since `before` stays). A new
 *    pool key order is one more edit inside the list map (its `poolKeys` field, R16). So two writers who each take a
 *    snapshot at once both keep theirs, the first snapshot after a shelf round trip (a new key order) included; the
 *    key order itself is one writer's (one JSON value).
 *  - A replacement only when the mode changes (split <-> whole): it SETS every key the pair is read from, every time:
 *    meta.history (in split mode a new list map, its pool key order inside it), meta.historyPool and layout.history.
 *    These three keys are set ONLY by replacements, always together, so every writer's sets of them have the same
 *    origins (the last replacement it saw), and Yjs settles them alike: the write that wins meta.history wins the
 *    other two. A replacement racing in-place writes replaces the list they edited (their edits, the pool key order
 *    included, go with it); in-place writes set none of the three. A pair value a replacement has no value for is
 *    SET to an absent container (it reads as missing), never deleted: a delete would lose to a concurrent set.
 *  The stored shape (a keyed list map is split) decides how the pair is read, and agrees with layout.history.
 *
 *  Pictures: a snapshot's pool and the whole-mode pair are named WITHOUT setting stored bytes again (no `fresh`): a
 *  History write would otherwise send every picture it pools, every time (8.3x the blobs budget log in whole mode, the
 *  whole pool per new snapshot in split mode). The two-phase collect (collectBlobs, R17) and keepReferencedBlobs
 *  (R13) keep those bytes when a collect races the snapshot. */
function writeHistory(ydoc: Y.Doc, b: Pair, a: Pair): void {
  const meta = ydoc.getMap<unknown>(META);
  const layout = ydoc.getMap<unknown>(LAYOUT);
  const sa = a.h === MISSING || a.p === MISSING ? null : splitHistory(a.h, a.p);
  if (!sa) {
    for (const [k, v] of [[HISTORY, a.h], [HISTORY_POOL, a.p]] as const)
      meta.set(k, v === MISSING ? absentContainer('object') : packValue(ydoc, structuredClone(v), true));
    layout.set(HISTORY_MODE, 'whole');
    return;
  }
  const after = wrap(ydoc, sa.entries, true);
  const cur = meta.get(HISTORY);
  if (isSplitStore(cur)) {
    const sb = b.h === MISSING || b.p === MISSING ? null : splitHistory(b.h, b.p);
    let before: unknown;
    if (sb) before = wrap(ydoc, sb.entries, false);
    else {
      const seen = new Set<unknown>(Array.isArray(b.h) ? b.h.map((e) => (isRec(e) ? e.id : undefined)).filter((id) => typeof id === 'string') : []);
      before = (fromStored(cur) as Rec[]).filter((el) => seen.has(el.id));
    }
    applyChange(ydoc, meta, HISTORY, before, after, HISTORY);
    if (!sameList(cur.get(HISTORY_POOL_KEYS), sa.poolKeys)) cur.set(HISTORY_POOL_KEYS, sa.poolKeys);
    return;
  }
  const list = toStored(ydoc, after, HISTORY) as Y.Map<unknown>;
  list.set(HISTORY_POOL_KEYS, sa.poolKeys);
  meta.set(HISTORY, list);
  meta.set(HISTORY_POOL, absentContainer('object'));
  layout.set(HISTORY_MODE, 'split');
}

/* ---- import / export ---- */

/** Open a book (or a backup file) into a spine (a fresh Y.Doc unless given) and one body doc per chapter text.
 *  Throws BookImportError unless readBook reads it as 'ok'. `bodies` holds the body docs this import made, by key. */
export function importBook(doc: unknown, spine: Y.Doc = new Y.Doc()): ImportResult & { bodies: Map<string, Y.Doc> } {
  const read = readBook(unwrapBackup(doc));
  if (read.status !== 'ok') throw new BookImportError(read);
  const { book, textWarnings } = forYjs(read.book as unknown as Rec);
  const meta = spine.getMap<unknown>(META);
  const layout = spine.getMap<unknown>(LAYOUT);
  let keys: string[] = [];
  spine.transact(() => {
    for (const [k, v] of Object.entries(book)) if (k !== 'sections' && !PAIR.includes(k)) meta.set(k, toStored(spine, v, k));
    makeAbsent(meta, book);
    if (own(book, HISTORY) !== MISSING || own(book, HISTORY_POOL) !== MISSING)
      writeHistory(spine, { h: MISSING, p: MISSING }, { h: own(book, HISTORY), p: own(book, HISTORY_POOL) });
    layout.set('keys', Object.keys(book));
    layout.set('model', MODEL);
    keys = insertSectionsAt(spine, 0, Array.isArray(book.sections) ? book.sections : []);
  });
  const bodies = new Map<string, Y.Doc>();
  for (const k of keys) {
    const d = bodyDoc(spine, k);
    if (d) bodies.set(k, d);
  }
  const { book: _book, ...rest } = read;
  return { ...rest, ydoc: spine, textWarnings, bodies };
}

/** The spine (and its bodies) -> a book-format v1 document (the `book` of a backup), keys in the order the book had
 *  them. Throws BookExportError('sections[i]: its text has not arrived') for a section whose body is not attached or
 *  not known — unless `opts.pending` is 'mark': a DISPLAY read, never a copy that leaves the tab, where such a section
 *  comes back with its fields, no content, and PENDING: true (sections.ts). Reads only: an export never changes a doc. */
export function exportBook(spine: Y.Doc, opts: { pending?: PendingMode } = {}): Rec {
  const meta = spine.getMap<unknown>(META);
  const order = spine.getMap<unknown>(LAYOUT).get('keys');
  const keys = Array.isArray(order) ? order.filter((k): k is string => typeof k === 'string') : [];
  const pair = readPair(spine);
  const present = new Set<string>(meta.keys());
  for (const k of PAIR) if (pair[k as keyof typeof pair] !== MISSING) present.add(k);
  keys.push(...[...present].filter((k) => !keys.includes(k)).sort());
  if (!Array.isArray(order) && !keys.includes('sections')) keys.push('sections'); // a doc without a layout (not made by importBook)
  const out: Rec = {};
  for (const k of keys) {
    if (k === 'sections') {
      setOwn(out, k, sectionKeys(spine).map((sk, i) => sectionPlain(spine, sk, `sections[${i}]`, opts.pending)));
    } else if (PAIR.includes(k)) {
      const v = pair[k as keyof typeof pair];
      if (v !== MISSING) setOwn(out, k, unpackValue(spine, v));
    } else if (meta.has(k)) {
      const v = fromStored(meta.get(k));
      if (v !== MISSING && !(OPTIONAL_LISTS.includes(k) && Array.isArray(v) && v.length === 0)) setOwn(out, k, unpackValue(spine, v));
    }
  }
  return out;
}

/* ---- the one write door ---- */

/** Write, in ONE transaction, the difference between `before` (the top-level values this writer read) and `after`
 *  (what it wants), and nothing else: what another writer changed since `before` stays. A key in either is written;
 *  an absent or undefined side means the value does not exist (a key in `before` only is removed). `sections` is
 *  ignored (the sections keep their own door: insertSectionsAt / removeSection / the section maps). `history` and
 *  `historyPool` are written as one pair: a pair key given alone takes the other from the current state. Returns the
 *  keys whose value changed. */
export function writeChanges(ydoc: Y.Doc, before: Record<string, unknown>, after: Record<string, unknown>): string[] {
  const meta = ydoc.getMap<unknown>(META);
  const given = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((k) => k !== 'sections');
  const written = given.filter((k) => !deepEqual(own(before, k), own(after, k)));
  if (!written.length) return written;
  ydoc.transact(() => {
    const pair = given.filter((k) => PAIR.includes(k));
    if (pair.length && written.some((k) => PAIR.includes(k))) {
      const side = (o: Rec, k: string): unknown => {
        if (pair.includes(k)) return own(o, k);
        const v = getMetaValue(ydoc, k);
        return v === undefined ? MISSING : v;
      };
      writeHistory(ydoc, { h: side(before, HISTORY), p: side(before, HISTORY_POOL) }, { h: side(after, HISTORY), p: side(after, HISTORY_POOL) });
    }
    for (const k of written) if (!PAIR.includes(k)) applyChange(ydoc, meta, k, own(before, k), own(after, k), k);
  });
  return written;
}

/** Set one top-level book value: writeChanges(ydoc, {[key]: getMetaValue(ydoc, key)}, {[key]: value}). undefined removes
 *  the key. For a synchronous read-modify-write only (the base is read now). Returns the keys written. */
export function setMetaValue(ydoc: Y.Doc, key: string, value: unknown): string[] {
  const before: Rec = {}, after: Rec = {};
  setOwn(before, key, getMetaValue(ydoc, key));
  setOwn(after, key, value);
  return writeChanges(ydoc, before, after);
}

/** A top-level book value with its pictures filled in (a fresh copy), or undefined. */
export function getMetaValue(ydoc: Y.Doc, key: string): unknown {
  if (PAIR.includes(key)) {
    const v = readPair(ydoc)[key as 'history' | 'historyPool'];
    return v === MISSING ? undefined : unpackValue(ydoc, v);
  }
  const meta = ydoc.getMap<unknown>(META);
  if (!meta.has(key)) return undefined;
  const v = fromStored(meta.get(key));
  return v === MISSING ? undefined : unpackValue(ydoc, v);
}

/** Run `fn` once after each transaction that changed book values, with the top-level keys whose values it touched, a
 *  change deep inside a value included. `history` and `historyPool` are reported together (they are read as one pair;
 *  the pool's key order alone, a field of the split list map, is a change of `historyPool`), also when only
 *  `layout.history` changed. Returns the unsubscribe. */
export function observeMetaKeys(ydoc: Y.Doc, fn: (keys: Set<string>) => void): () => void {
  const meta = ydoc.getMap<unknown>(META);
  const layout = ydoc.getMap<unknown>(LAYOUT);
  const on = (tr: Y.Transaction): void => {
    const keys = new Set<string>();
    for (const [changed, subs] of tr.changed) {
      const type = changed as unknown as Y.AbstractType<unknown>;
      if (type === meta) {
        for (const k of subs) if (typeof k === 'string') keys.add(k);
        continue;
      }
      if (type === layout) {
        if (subs.has(HISTORY_MODE)) keys.add(HISTORY);
        continue;
      }
      // a type deeper down: the top-level key it sits under, if it sits under META
      let t: Y.AbstractType<unknown> = type;
      while (t._item && t._item.parent !== meta) t = t._item.parent as Y.AbstractType<unknown>;
      const k = t._item?.parentSub;
      if (t._item && typeof k === 'string') keys.add(k);
    }
    if (keys.has(HISTORY) || keys.has(HISTORY_POOL)) {
      keys.add(HISTORY);
      keys.add(HISTORY_POOL);
    }
    if (keys.size) fn(keys);
  };
  ydoc.on('afterTransaction', on);
  return () => ydoc.off('afterTransaction', on);
}

/* ---- the stored state ---- */

/** The book's state: the spine's, and each known body's, as Yjs updates. A body not known yet (its text not arrived)
 *  is left out, so a copy never takes an empty body for a chapter's text. */
export function encodeBookState(spine: Y.Doc): { spine: Uint8Array; bodies: Record<string, Uint8Array> } {
  const bodies: Record<string, Uint8Array> = {};
  for (const [k, d] of bodyEntries(spine)) if (isBodyKnown(d)) setOwn(bodies, k, Y.encodeStateAsUpdate(d));
  return { spine: Y.encodeStateAsUpdate(spine), bodies };
}

/** Apply a state from encodeBookState: each body into the body doc attached under its key (one is made and attached
 *  when none is); then the spine. A body is known once its state carries its creation marker (bodies.ts, R21): this
 *  never marks one itself. Bodies first, so the spine never names a section whose text is still on its way. */
export function applyBookState(spine: Y.Doc, s: ReturnType<typeof encodeBookState>): void {
  for (const k of Object.keys(s.bodies)) {
    let d = bodyDoc(spine, k);
    if (!d) {
      d = new Y.Doc({ gc: spine.gc });
      attachBody(spine, k, d);
    }
    Y.applyUpdate(d, s.bodies[k]!);
  }
  Y.applyUpdate(spine, s.spine);
}

/* ---- the picture store (BLOBS) ---- */

/** Every picture name the book's values hold (History in either mode included). Chapter bodies hold none. */
export function picRefsInMeta(ydoc: Y.Doc): Set<string> {
  const seen = new Set<string>();
  const walk = (v: unknown): void => {
    if (typeof v === 'string') {
      if (isPicRef(v)) seen.add(v.slice(PIC_REF.length));
      return;
    }
    if (Array.isArray(v)) v.forEach(walk);
    else if (isRec(v)) for (const k of Object.keys(v)) walk(v[k]);
  };
  for (const v of ydoc.getMap<unknown>(META).values()) {
    const p = fromStored(v);
    if (p !== MISSING) walk(p);
  }
  return seen;
}

/** The second net under the two-phase collect (ruling R13; collectBlobs is the first, R17). When an entry of `blobs`
 *  is deleted (by a collect here, or one another tab or device made, arriving in an update) while a value of the book
 *  still names it (a live value, a split History snapshot's own pool, the whole-mode pair), the entry is set again
 *  from the deletion event's old value, in its own transaction under BLOB_ORIGIN (housekeeping, never a writer's edit).
 *
 *  When it acts: only a doc that, at the moment the delete arrives, both still holds the bytes and names the picture
 *  can put them back (Yjs calls observers before it frees deleted content). That is the doc of the writer whose name
 *  the collector did not see. A third tab that hears the delete before that name, or a fresh device that loads the
 *  name and the delete together, cannot. With the two-phase collect a delete happens only after a picture has stayed
 *  unnamed in the collector's view for BLOB_GRACE_MS (a day), so this net is needed only when a writer's name stays
 *  unseen for longer than that (a device away for over a day). The window then lasts until that device next receives
 *  the delete (it repairs at once, and the repair reaches every doc); if that device's copy is lost before it syncs
 *  (a private window, cleared storage, a lost device), the bytes are gone.
 *
 *  Cost: each guarded doc that names the picture and hears the delete sets it again: N such docs put N times the
 *  picture's bytes into the relay and device logs (until they compact), though the merged state keeps one entry
 *  (a repair overwritten by another repair is an update, not a delete, so no repair answers a repair). Every blobs
 *  delete walks all of meta through fromStored (History included): fine for collects, which are rare.
 *
 *  A live picture add does not depend on this: its write sets the bytes itself (pics.ts `fresh`).
 *
 *  REQUIRED: the device store installs this on every spine doc it opens (Agora Part 0B, Task 5), BEFORE the doc loads
 *  from the device and before its first remote update, for as long as the doc is open: a delete applied while unguarded
 *  cannot be repaired by that doc. Returns the unsubscribe. */
export function keepReferencedBlobs(ydoc: Y.Doc): () => void {
  const blobs = ydoc.getMap<unknown>(BLOBS);
  const on = (e: Y.YMapEvent<unknown>): void => {
    const lost: [string, unknown][] = [];
    for (const [k, ch] of e.changes.keys) if (ch.action === 'delete' && ch.oldValue !== undefined) lost.push([k, ch.oldValue]);
    if (!lost.length) return;
    const named = picRefsInMeta(ydoc);
    const back = lost.filter(([k]) => named.has(k) && !blobs.has(k));
    if (back.length) ydoc.transact(() => back.forEach(([k, v]) => blobs.set(k, v)), BLOB_ORIGIN);
  };
  blobs.observe(on);
  return () => blobs.unobserve(on);
}

/** The picture collect, in two phases (ruling R17), one transaction under BLOB_ORIGIN:
 *  - a stored picture no value names is MARKED (`blobMarks`: sha -> `now`, a ms timestamp), not deleted;
 *  - it is deleted only when it is still unnamed AND its mark is at least BLOB_GRACE_MS (a day) old;
 *  - a mark whose picture is named again, or whose bytes are gone, is cleared (and every write that names a picture
 *    clears its mark at once, pics.ts).
 *  The marks are a spine map, so they are kept with the book on the device and travel to every tab and device like any
 *  other update: a collect on any of them counts the same day. Two collectors marking at once keep one mark (one
 *  timestamp), the same on every doc. Why: a collect deletes what nothing names in ITS state, and a writer can name
 *  the same picture at the same moment (a snapshot pooling it) without the collector seeing it yet. A day's grace lets
 *  that name arrive first; keepReferencedBlobs covers a name that stays away longer. `now` is injectable for tests.
 *  Returns how many pictures were deleted. */
export function collectBlobs(ydoc: Y.Doc, now: number = Date.now()): number {
  const blobs = ydoc.getMap<unknown>(BLOBS);
  const marks = ydoc.getMap<unknown>(BLOB_MARKS);
  if (!blobs.size && !marks.size) return 0;
  const named = picRefsInMeta(ydoc);
  const clear = [...marks.keys()].filter((k) => named.has(k) || !blobs.has(k));
  const mark: string[] = [];
  const gone: string[] = [];
  for (const k of blobs.keys()) {
    if (named.has(k)) continue;
    const at = marks.get(k);
    if (typeof at !== 'number' || !Number.isFinite(at)) mark.push(k);
    else if (now - at >= BLOB_GRACE_MS) gone.push(k);
  }
  if (clear.length || mark.length || gone.length)
    ydoc.transact(() => {
      clear.forEach((k) => marks.delete(k));
      mark.forEach((k) => marks.set(k, now));
      gone.forEach((k) => {
        blobs.delete(k);
        marks.delete(k);
      });
    }, BLOB_ORIGIN);
  return gone.length;
}
