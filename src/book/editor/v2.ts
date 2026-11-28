import * as Y from 'yjs';
import { prosemirrorToYXmlFragment } from 'y-prosemirror';
import { readBook } from '../read.js';
import { toDoc } from './convert.js';
import { BookImportError, META, forYjs, unwrapBackup, type ImportResult } from './model.js';
import { isPosition, spread } from './order.js';
import { BLOB_ORIGIN, packValue, unpackValue } from './pics.js';
import { BODY, LAYOUT, MIGRATE_ORIGIN, ORDER, SECS, SECTIONS, escKey, fragmentText } from './sections.js';

/* BEUK:editor-model-v2 — FROZEN. Read only for migration (Agora Part 0B, Task 6) and tests.

   Today's (model v2, and the v1 read path) import and export, copied from model.ts and sections.ts as they stood on
   91d13d1 and renamed, with no edit to their logic, so a v1 or v2 Y.Doc reads exactly as it always has. A book is ONE
   Y.Doc here: `meta` holds every top-level value as one JSON value (pictures named, bytes in `blobs`), `secs` + `order`
   the sections (v2), each a Y.Map whose `body` is the chapter's Y.XmlFragment, or the `sections` Y.Array (v1, before
   migrateSections). Nothing in the studio writes this shape any more: model v3 (model.ts, sections.ts, bodies.ts) is a
   spine plus one Y.Doc per chapter body. Do not change this file; a v2 book that reads differently here is a book
   whose migration check compares against the wrong thing. */

const MODEL_V2 = 2;

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
/** Own data property, so a key such as "__proto__" is set as data, never as the prototype. */
const setOwn = (o: Rec, k: string, v: unknown): void => {
  Object.defineProperty(o, k, { value: v, writable: true, enumerable: true, configurable: true });
};
const unescKey = (k: string): string => (k.startsWith('~') ? k.slice(1) : k);
const plain = (v: unknown): unknown => (v instanceof Y.AbstractType ? v.toJSON() : v === undefined ? v : structuredClone(v));

const secsOf = (y: Y.Doc) => y.getMap<unknown>(SECS);
const orderOf = (y: Y.Doc) => y.getMap<unknown>(ORDER);
const arrOf = (y: Y.Doc) => y.getArray<unknown>(SECTIONS);
const migKey = (i: number): string => 'm' + String(i).padStart(6, '0');

/** True when the doc is a v1 or v2 book (not model 3, and not empty): the migration's input. */
export function isModelV2OrV1(ydoc: Y.Doc): boolean {
  const model = ydoc.getMap<unknown>(LAYOUT).get('model');
  if (model === 3) return false;
  return model === MODEL_V2 || arrOf(ydoc).length > 0 || ydoc.getMap<unknown>(META).size > 0 || secsOf(ydoc).size > 0;
}

/* ---- sections.ts on 91d13d1 (model v2, with the v1 read path) ---- */

/** True when the doc still holds its sections in the v1 array (not migrated yet). */
export function isV1(ydoc: Y.Doc): boolean {
  return ydoc.getMap<unknown>(LAYOUT).get('model') !== MODEL_V2 && arrOf(ydoc).length > 0;
}

/** The section keys, in book order. */
function sectionKeysV2(ydoc: Y.Doc): string[] {
  if (isV1(ydoc)) return arrOf(ydoc).toArray().map((_s, i) => migKey(i));
  const order = orderOf(ydoc);
  const placed: [string, string][] = [];
  const loose: string[] = [];
  for (const k of secsOf(ydoc).keys()) {
    const p = order.get(k);
    if (isPosition(p)) placed.push([p, k]);
    else loose.push(k);
  }
  placed.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
  loose.sort();
  return [...placed.map((x) => x[1]), ...loose];
}

/** Every section, in book order. */
function sectionListV2(ydoc: Y.Doc): unknown[] {
  if (isV1(ydoc)) return arrOf(ydoc).toArray();
  const secs = secsOf(ydoc);
  return sectionKeysV2(ydoc).map((k) => secs.get(k));
}

const KEY_DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
function newKey(taken: Y.Map<unknown>): string {
  for (;;) {
    const b = new Uint8Array(12);
    globalThis.crypto.getRandomValues(b);
    let k = '';
    for (const x of b) k += KEY_DIGITS[x % 62];
    if (!taken.has(k)) return k;
  }
}

/** The v1 -> v2 migration: each array entry copied into `secs` under "m" + its index (6 digits), positions spread by
 *  index, layout.model = 2, the array emptied; ONE transaction (origin beuk-migrate). Deterministic, so two tabs
 *  migrating the same v1 book at once write the same keys and converge to one copy. False when there was nothing to do. */
export function migrateSections(ydoc: Y.Doc): boolean {
  if (!isV1(ydoc)) return false;
  ydoc.transact(() => {
    const arr = arrOf(ydoc), secs = secsOf(ydoc), order = orderOf(ydoc);
    const list = arr.toArray();
    const pos = spread(null, null, list.length);
    list.forEach((s, i) => {
      secs.set(migKey(i), s instanceof Y.AbstractType ? s.clone() : s);
      order.set(migKey(i), pos[i]!);
    });
    ydoc.getMap<unknown>(LAYOUT).set('model', MODEL_V2);
    arr.delete(0, arr.length);
  }, MIGRATE_ORIGIN);
  return true;
}

/** Longest run of `keys` (in this order) whose current positions in `order` strictly increase: they keep their positions. */
function keepers(order: Y.Map<unknown>, keys: readonly string[]): Set<string> {
  const tails: number[] = []; // index into keys of the smallest tail of each length
  const back: number[] = new Array(keys.length).fill(-1);
  const posOf = (i: number) => order.get(keys[i]!) as string;
  for (let i = 0; i < keys.length; i++) {
    const p = order.get(keys[i]!);
    if (!isPosition(p)) continue;
    let lo = 0, hi = tails.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (posOf(tails[m]!) < p) lo = m + 1;
      else hi = m;
    }
    back[i] = lo > 0 ? tails[lo - 1]! : -1;
    tails[lo] = i;
  }
  const keep = new Set<string>();
  for (let i = tails.length ? tails[tails.length - 1]! : -1; i >= 0; i = back[i]!) keep.add(keys[i]!);
  return keep;
}

/** Give `keys` (every key of the list, in the wanted order) positions in `order`: those in the longest run already in
 *  order keep theirs, each other one gets a new position between its kept neighbours. Call inside a transaction. */
function placeOrderV2(order: Y.Map<unknown>, keys: readonly string[]): void {
  const keep = keepers(order, keys);
  let i = 0;
  while (i < keys.length) {
    if (keep.has(keys[i]!)) { i++; continue; }
    let j = i;
    while (j < keys.length && !keep.has(keys[j]!)) j++;
    const lo = i > 0 ? (order.get(keys[i - 1]!) as string) : null;
    const hi = j < keys.length ? (order.get(keys[j]!) as string) : null;
    const ps = spread(lo, hi, j - i);
    for (let k = i; k < j; k++) if (order.get(keys[k]!) !== ps[k - i]) order.set(keys[k]!, ps[k - i]!);
    i = j;
  }
}

/** A section as `secs` stores it: a Y.Map (its string `content` as a `body` fragment, filled once integrated), or the
 *  JSON value of an entry that is not an object. */
function store(secs: Y.Map<unknown>, key: string, s: unknown): void {
  if (!isRec(s)) { secs.set(key, s); return; }
  const m = new Y.Map<unknown>();
  for (const [k, v] of Object.entries(s)) {
    if (k === 'content' && typeof v === 'string') m.set(BODY, new Y.XmlFragment());
    else m.set(escKey(k), v);
  }
  secs.set(key, m);
  if (typeof s.content === 'string') prosemirrorToYXmlFragment(toDoc(s.content), m.get(BODY) as Y.XmlFragment);
}

/** Insert book-format sections so the first stands at book index `index` (clamped). One transaction; returns their keys. */
function insertSectionsAtV2(ydoc: Y.Doc, index: number, list: readonly unknown[]): string[] {
  migrateSections(ydoc);
  const out: string[] = [];
  ydoc.transact(() => {
    const secs = secsOf(ydoc);
    const keys = sectionKeysV2(ydoc);
    const at = Math.max(0, Math.min(index, keys.length));
    for (const s of list) {
      const k = newKey(secs);
      store(secs, k, s);
      out.push(k);
    }
    keys.splice(at, 0, ...out);
    placeOrderV2(orderOf(ydoc), keys);
  });
  return out;
}

/* ---- model.ts on 91d13d1 ---- */

/** Open a book (or a backup file) into a fresh Y.Doc as model v2. Throws BookImportError unless readBook reads it as 'ok'. */
export function importBookV2(doc: unknown, ydoc: Y.Doc = new Y.Doc()): ImportResult {
  const read = readBook(unwrapBackup(doc));
  if (read.status !== 'ok') throw new BookImportError(read);
  const { book, textWarnings } = forYjs(read.book as unknown as Rec);
  const meta = ydoc.getMap<unknown>(META);
  const layout = ydoc.getMap<unknown>(LAYOUT);
  ydoc.transact(() => {
    for (const [k, v] of Object.entries(book)) if (k !== 'sections') meta.set(k, packValue(ydoc, v, true));
    layout.set('keys', Object.keys(book));
    layout.set('model', MODEL_V2);
    insertSectionsAtV2(ydoc, 0, Array.isArray(book.sections) ? book.sections : []);
  });
  const { book: _book, ...rest } = read;
  return { ...rest, ydoc, textWarnings };
}

/** One section (its Y.Map, or a JSON entry) as book-format v1. */
function sectionPlainV2(s: unknown, where = 'section'): unknown {
  if (!(s instanceof Y.Map)) return plain(s);
  const o: Rec = {};
  for (const [sk, v] of s.entries()) {
    if (sk === BODY && v instanceof Y.XmlFragment) setOwn(o, 'content', fragmentText(v, where));
    else setOwn(o, unescKey(sk), plain(v));
  }
  return o;
}

/** A v1 or v2 Y.Doc -> a book-format v1 document (the `book` of a backup), keys in the order the book had them. */
export function exportBookV2(ydoc: Y.Doc): Rec {
  const meta = ydoc.getMap<unknown>(META);
  const order = ydoc.getMap<unknown>(LAYOUT).get('keys');
  const keys = Array.isArray(order) ? order.filter((k): k is string => typeof k === 'string') : [];
  for (const k of meta.keys()) if (!keys.includes(k)) keys.push(k);
  if (!Array.isArray(order) && !keys.includes('sections')) keys.push('sections'); // a doc without a layout (not made by importBook)
  const out: Rec = {};
  for (const k of keys) {
    if (k === 'sections') {
      setOwn(out, k, sectionListV2(ydoc).map((s, i) => sectionPlainV2(s, `sections[${i}]`)));
    } else if (meta.has(k)) {
      setOwn(out, k, unpackValue(ydoc, plain(meta.get(k))));
    }
  }
  return out;
}

/** A book stored before `blobs` existed (2.0 waves 1a-1c held its pictures inline in `meta`): every value that holds a
 *  picture to name is stored again, packed, in ONE transaction. A storage change only: exportBookV2 is the same before
 *  and after. Returns whether anything changed. */
export function packBlobs(ydoc: Y.Doc): boolean {
  const meta = ydoc.getMap<unknown>(META);
  const changed: [string, unknown][] = [];
  for (const [k, v] of meta.entries()) {
    const p = packValue(ydoc, v, false);
    if (p !== v) changed.push([k, v]);
  }
  if (!changed.length) return false;
  ydoc.transact(() => {
    for (const [k, v] of changed) meta.set(k, packValue(ydoc, structuredClone(v), true));
  }, BLOB_ORIGIN);
  return true;
}
