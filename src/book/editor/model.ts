import * as Y from 'yjs';
import { readBook, type ReadResult } from '../read.js';
import { attachBody, bodyDoc, bodyEntries, isBodyKnown, markBodyKnown } from './bodies.js';
import { combineHistory, splitHistory, type StoredEntry } from './historyStore.js';
import { BLOB_ORIGIN, BLOBS, PIC_REF, isPicRef, packValue, unpackValue } from './pics.js';
import { BookExportError, LAYOUT, MODEL, insertSectionsAt, sectionKeys, sectionPlain } from './sections.js';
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
     value, so its pool stand-ins and its pool never get out of step; no `meta.historyPool` is stored, and
     `layout.historyPoolKeys` holds the pool's own key order (an ordered array: a book synced through the shelf comes
     back from Postgres jsonb with its pool reordered). The pair is rebuilt on read exactly as 1.0's histPack builds
     it (historyStore.ts). A pair splitHistory refuses is stored whole, as two JSON values, as before.
     `layout.history` says which ('split' / 'whole'); the stored shape is what is read (a keyed list map is split).
   - Optional containers (`colour`, `outline`, `bible`, `notebook`, `research`, and the keyed lists inside them) the
     book lacks are made at import, empty and marked `~absent`: they export as absent, and two writers adding the
     first note at once write into one container.
   - the sections (sections.ts: `secs` + `order`, one Y.Map of JSON fields per section; a section whose text is a
     string has its text in its body doc, bodies.ts).
   - `layout` (Y.Map): `keys`, the book's top-level key order (a key no longer in the book is skipped; one added since
     goes after them, sorted, so every tab exports the same order), `model` 3, `history`, `historyPoolKeys`.
   - `blobs` (pics.ts): the book's pictures, fonts, cover and research files, each distinct content once.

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
export { SECTIONS, SECS, ORDER, LAYOUT, BODY, TEXT, MODEL, MIGRATE_ORIGIN, escKey, BookExportError, fragmentText, sectionPlain } from './sections.js';
export { BLOBS, BLOB_ORIGIN, PIC_REF, PIC_MIN, isPicRef, picSwapValue, shaOfData, packValue, unpackValue } from './pics.js';
/** `layout.history`: 'split' (one stored element per snapshot) or 'whole' (the pair as two JSON values). */
export const HISTORY_MODE = 'history';
/** `layout.historyPoolKeys`: the History pool's own key order, an ordered array of its list names (split mode). */
export const HISTORY_POOL_KEYS = 'historyPoolKeys';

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
};

/** Each optional container the book lacks, and each such list missing from one it has, made empty and marked absent. */
function makeAbsent(meta: Y.Map<unknown>, book: Rec): void {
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
    const pk = ydoc.getMap<unknown>(LAYOUT).get(HISTORY_POOL_KEYS);
    const poolKeys = Array.isArray(pk) && pk.every((k) => typeof k === 'string') ? (pk as string[]) : DEFAULT_POOL_KEYS;
    const { history, historyPool } = combineHistory(entries, poolKeys);
    return { history, historyPool };
  }
  return {
    history: meta.has(HISTORY) ? fromStored(h) : MISSING,
    historyPool: meta.has(HISTORY_POOL) ? fromStored(meta.get(HISTORY_POOL)) : MISSING,
  };
}

/** Write the History pair `a` (the writer's base was `b`). Call inside a transaction.
 *
 *  - In place, whenever the store is split and `a` splits (rulings R12, R14): only the snapshots that changed are
 *    written, through the door, against the writer's base when it splits, else against the store as it is now (a
 *    writer that read the book while it was whole). A new pool key order is one more in-place write
 *    (layout.historyPoolKeys). So two writers who each take a snapshot at once both keep theirs, the first snapshot
 *    after a shelf round trip (a new pool key order) included; the key order itself is one writer's (one JSON value).
 *  - A replacement only when the mode changes (split <-> whole): it SETS every key the pair is read from, every time:
 *    meta.history, meta.historyPool, layout.history, and the pool key order in split mode. Two concurrent replacements
 *    set the same keys from the same base, and Yjs settles concurrent sets of a key the same way for every key (by
 *    client id), so the write that wins meta.history wins the others too. A replacement racing an in-place write wins
 *    meta.history (a set beats edits inside the value it replaces) and layout.history (the in-place write never sets
 *    it). A pair value a replacement has no value for is SET to an absent container (it reads as missing), never
 *    deleted: a delete would lose to a concurrent set by the losing writer, leaving its value beside the winner's. The
 *    pool key order is deleted in whole mode: it is read only in split mode, where every split store's writer set it.
 *  The stored shape (a keyed list map is split) decides how the pair is read, and agrees with layout.history.
 *
 *  Pictures: a snapshot's pool and the whole-mode pair are named WITHOUT setting stored bytes again (no `fresh`): a
 *  History write would otherwise send every picture it pools, every time (8.3x the blobs budget log in whole mode, the
 *  whole pool per new snapshot in split mode). keepReferencedBlobs keeps those bytes when a concurrent collect drops
 *  them (ruling R13). */
function writeHistory(ydoc: Y.Doc, b: Pair, a: Pair): void {
  const meta = ydoc.getMap<unknown>(META);
  const layout = ydoc.getMap<unknown>(LAYOUT);
  const sa = a.h === MISSING || a.p === MISSING ? null : splitHistory(a.h, a.p);
  if (!sa) {
    for (const [k, v] of [[HISTORY, a.h], [HISTORY_POOL, a.p]] as const)
      meta.set(k, v === MISSING ? absentContainer('object') : packValue(ydoc, structuredClone(v), true));
    layout.set(HISTORY_MODE, 'whole');
    if (layout.has(HISTORY_POOL_KEYS)) layout.delete(HISTORY_POOL_KEYS);
    return;
  }
  const after = wrap(ydoc, sa.entries, true);
  const cur = meta.get(HISTORY);
  if (isSplitStore(cur)) {
    const sb = b.h === MISSING || b.p === MISSING ? null : splitHistory(b.h, b.p);
    const before = sb ? wrap(ydoc, sb.entries, false) : fromStored(cur);
    applyChange(ydoc, meta, HISTORY, before, after, HISTORY);
    if (!sameList(layout.get(HISTORY_POOL_KEYS), sa.poolKeys)) layout.set(HISTORY_POOL_KEYS, sa.poolKeys);
    return;
  }
  meta.set(HISTORY, toStored(ydoc, after, HISTORY));
  meta.set(HISTORY_POOL, absentContainer('object'));
  layout.set(HISTORY_MODE, 'split');
  layout.set(HISTORY_POOL_KEYS, sa.poolKeys);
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
 *  not known. Reads only: an export never changes a doc. */
export function exportBook(spine: Y.Doc): Rec {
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
      setOwn(out, k, sectionKeys(spine).map((sk, i) => sectionPlain(spine, sk, `sections[${i}]`)));
    } else if (PAIR.includes(k)) {
      const v = pair[k as keyof typeof pair];
      if (v !== MISSING) setOwn(out, k, unpackValue(spine, v));
    } else if (meta.has(k)) {
      const v = fromStored(meta.get(k));
      if (v !== MISSING) setOwn(out, k, unpackValue(spine, v));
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
 *  change deep inside a value included. `history` and `historyPool` are reported together (they are read as one pair),
 *  also when only `layout.historyPoolKeys` or `layout.history` changed (the pool's key order alone is a change of
 *  `historyPool`). Returns the unsubscribe. */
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
        if (subs.has(HISTORY_POOL_KEYS) || subs.has(HISTORY_MODE)) keys.add(HISTORY);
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
 *  when none is), then marked known; then the spine. Bodies first, so the spine never names a section whose text is
 *  still on its way. */
export function applyBookState(spine: Y.Doc, s: ReturnType<typeof encodeBookState>): void {
  for (const k of Object.keys(s.bodies)) {
    let d = bodyDoc(spine, k);
    if (!d) {
      d = new Y.Doc({ gc: spine.gc });
      attachBody(spine, k, d);
    }
    Y.applyUpdate(d, s.bodies[k]!);
    markBodyKnown(d);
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

/** Keep a picture's bytes while the book names it (ruling R13). When an entry of `blobs` is deleted (by a local
 *  collect, or by a collect another tab or device made, arriving in an update) while a value of the book still names
 *  it (a live value, a split History snapshot's own pool, the whole-mode pair), the entry is set again from the
 *  deletion event's old value, in its own transaction under BLOB_ORIGIN (housekeeping, never a writer's edit).
 *
 *  Why: a collect deletes what nothing names in ITS state. A writer that named the same picture at the same moment
 *  (a snapshot pooling it, a whole-mode History pair that wins) is not in that state, so after the merge the picture
 *  would be named without bytes. The doc that names it sees the delete arrive and still holds the bytes then: Yjs
 *  calls observers before it frees deleted content. The repair is a set the deleter never saw, so it survives, and it
 *  reaches the deleter like any update. Two docs repairing at once set one key twice; Yjs keeps one, and the
 *  overwritten one is an update, not a delete, so no repair answers a repair.
 *
 *  The window: until the repair arrives, a doc that received the name before the repair (not the delete) reads the
 *  picture as its name. A live picture add does not wait on this: its write sets the bytes itself (pics.ts `fresh`).
 *
 *  REQUIRED: the device store installs this on every spine doc it opens (Agora Part 0B, Task 5), for as long as the
 *  doc is open. Returns the unsubscribe. */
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

/** Let go of every stored picture no value names any more; never one still named anywhere. Returns how many went. */
export function collectBlobs(ydoc: Y.Doc): number {
  const blobs = ydoc.getMap<unknown>(BLOBS);
  if (!blobs.size) return 0;
  const named = picRefsInMeta(ydoc);
  const gone = Array.from(blobs.keys()).filter((k) => !named.has(k));
  if (gone.length) ydoc.transact(() => gone.forEach((k) => blobs.delete(k)), BLOB_ORIGIN);
  return gone.length;
}
