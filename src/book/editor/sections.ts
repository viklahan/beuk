import * as Y from 'yjs';
import { prosemirrorToYXmlFragment, yXmlFragmentToProseMirrorRootNode } from 'y-prosemirror';
import { attachBody, bodyDoc, BODY_ROOT, isBodyKnown, markBodyKnown } from './bodies.js';
import { toDoc, toText } from './convert.js';
import { foldStrayNotes, isNoteField, noteFieldOfEntry, noteFieldOfKey, readNoteField, storedNoteField, type NoteField } from './notes.js';
import { isPosition, spread } from './order.js';
import { bookSchema } from './schema.js';

/* BEUK:sections — the one door to a book's sections (spec 2026-11-01-beuk-2-section-order; model v3, Agora Part 0B).

   - `secs` (Y.Map, in the spine): key -> one section, a Y.Map of its fields, each one JSON value (keys escaped: "body"
     and any key starting with "~" gain a leading "~"), or the JSON value of an entry that is not an object.
   - A section whose book-format `content` is a string holds no text: its map carries TEXT ("~text": true) where
     `content` stood, and the text lives in its own body doc (bodies.ts), registered under the section's key. A
     section whose `content` is not a string keeps it as the JSON field `content`, as before.
   - `order` (Y.Map): key -> the section's position (order.ts).
   - `layout.model` is 3. A v1 (the `sections` Y.Array) or v2 (`secs` maps holding a `body` fragment) Y.Doc is read
     only by v2.ts, for the migration.

   The book order: every key in both maps, by (position, key); the key breaks ties, so two tabs inserting at one spot
   at once read the same order. A key in `secs` without a usable position (a broken write) goes last, by key; a
   position whose section is gone is ignored. A key is internal (random, 12 characters), never a 1.0 id, and never
   leaves the device.

   A move is one `order` write: the section's Y.Map, its body doc and every editor bound to them stay. Only this
   module touches `secs` and `order`. */

export const SECTIONS = 'sections';
export const SECS = 'secs';
export const ORDER = 'order';
export const LAYOUT = 'layout';
/** A book-format section key the maps escape ("body" is stored as "~body"); in model v3 no section map holds a body. */
export const BODY = 'body';
/** The section-map key that says "this section's text is its body doc" (value true). A real "~text" key is "~~text". */
export const TEXT = '~text';
export const MODEL = 3;
/** The origin of the v1 -> v2 migration's one transaction (v2.ts; storage housekeeping, never a writer's edit). */
export const MIGRATE_ORIGIN = 'beuk-migrate';

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
/** Own data property, so a key such as "__proto__" is set as data, never as the prototype. */
const setOwn = (o: Rec, k: string, v: unknown): void => {
  Object.defineProperty(o, k, { value: v, writable: true, enumerable: true, configurable: true });
};
/** The Y.Map key a section's book key is stored under ("body" and "~…" gain a leading "~"). */
export const escKey = (k: string): string => (k === BODY || k.startsWith('~') ? '~' + k : k);
const unescKey = (k: string): string => (k.startsWith('~') ? k.slice(1) : k);
const plain = (v: unknown): unknown => (v instanceof Y.AbstractType ? v.toJSON() : v === undefined ? v : structuredClone(v));

const secsOf = (y: Y.Doc) => y.getMap<unknown>(SECS);
const orderOf = (y: Y.Doc) => y.getMap<unknown>(ORDER);

export class BookExportError extends Error {
  constructor(detail: string) {
    super(`this book cannot be exported: ${detail}`);
    this.name = 'BookExportError';
  }
}

/** The section keys, in book order. */
export function sectionKeys(ydoc: Y.Doc): string[] {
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

/** One section (its Y.Map, or the JSON value of an entry that is not an object), or undefined. */
export function sectionByKey(ydoc: Y.Doc, key: string): unknown {
  return secsOf(ydoc).get(key);
}

/** The section at book index `i`, or undefined. */
export function sectionAt(ydoc: Y.Doc, i: number): unknown {
  const k = sectionKeys(ydoc)[i];
  return k === undefined ? undefined : sectionByKey(ydoc, k);
}

/** Every section, in book order. */
export function sectionList(ydoc: Y.Doc): unknown[] {
  const secs = secsOf(ydoc);
  return sectionKeys(ydoc).map((k) => secs.get(k));
}

export function sectionsCount(ydoc: Y.Doc): number {
  return sectionKeys(ydoc).length;
}

/** THE has-body test: true when this section (its Y.Map from `secs`) keeps its text in a body doc, i.e. its map holds
 *  TEXT === true. sectionHasBody and sectionPlain both use it; so must anything else that asks. */
export function sectionMapHasBody(section: unknown): boolean {
  return section instanceof Y.Map && section.get(TEXT) === true;
}

/** True when the section's text is a body doc (its book-format `content` is a string). */
export function sectionHasBody(ydoc: Y.Doc, key: string): boolean {
  return sectionMapHasBody(secsOf(ydoc).get(key));
}

/** A section map's book-format fields, as [book key, stored JSON value] in stored order: keys unescaped ("~body" is
 *  "body", "~~x" is "~x"), the TEXT marker never among them (the text lives in the body doc; sectionPlain reads it).
 *  EVERY walker of a section map (a cleanup that deletes fields a new plain lacks, a reader that copies fields out)
 *  must use this, never `map.keys()` / `map.entries()`: stripping one "~" off the marker turns it into a field
 *  "text", and a cleanup would then delete it, taking the chapter's text out of the export. Values are the stored
 *  JSON (not copies): do not mutate them. A JSON `content` (not a string) is a field like any other. */
export function sectionFields(section: Y.Map<unknown>): [string, unknown][] {
  const out: [string, unknown][] = [];
  const notes = new Set<NoteField>();
  for (const [sk, v] of section.entries()) {
    if (sk === TEXT) continue;
    // a chapter's comments and suggestions: one field each, read from its entries (notes.ts), where the first stood;
    // an older build's copies of notes ("c:<id>") are part of them
    const nf = noteFieldOfEntry(section, sk, v);
    if (nf) {
      if (notes.has(nf)) continue;
      notes.add(nf);
      const nv = readNoteField(section, nf);
      if (nv !== undefined) out.push([nf, nv]);
      continue;
    }
    out.push([unescKey(sk), v]);
  }
  return out;
}

/** True when a spine transaction changed nothing but chapters' comments and suggestions (notes.ts): a note never
 *  reaches the book's output, so a watcher of the output (the Style session, the preview) has nothing to redo. */
export function notesOnly(spine: Y.Doc, tr: Y.Transaction): boolean {
  if (tr.doc !== spine || !tr.changed.size) return false;
  const secs = secsOf(spine);
  for (const [type, keys] of tr.changed) {
    // up to the section map this change is in, and the key under it the change stands in
    let x = type as Y.AbstractType<unknown>;
    let under: string | null = null;
    while (x._item && x._item.parent !== secs) {
      under = x._item.parentSub;
      x = x._item.parent as Y.AbstractType<unknown>;
    }
    if (!x._item) return false; // the section list itself, the order, the book's values, the layout
    if (x === type) {
      for (const k of keys) if (k === null || !noteFieldOfKey(k)) return false;
    } else if (under === null || !noteFieldOfKey(under)) return false;
  }
  return true;
}

/** The key of the section whose 1.0 `id` is `id` (the first, in book order), or null. */
export function keyOfId(ydoc: Y.Doc, id: string): string | null {
  for (const k of sectionKeys(ydoc)) {
    const s = sectionByKey(ydoc, k);
    const v = s instanceof Y.Map ? s.get('id') : isRec(s) ? s.id : undefined;
    if (v === id) return k;
  }
  return null;
}

/** The Y types that hold the sections (an undo scope). A chapter's text is in its body doc, not here. */
export function sectionTypes(ydoc: Y.Doc): Y.AbstractType<unknown>[] {
  return [secsOf(ydoc), orderOf(ydoc)] as Y.AbstractType<unknown>[];
}

/* ---- reading a section as book-format v1 ---- */

const HASHED_MARK = /(.*)(--[a-zA-Z0-9+/=]{8})$/; // y-prosemirror's hashed name for a mark that may overlap itself

/** y-prosemirror's reader deletes, from the Y.Doc, any element or text it cannot build. Check first, so an export never edits the book. */
function assertKnown(t: Y.XmlFragment | Y.XmlElement, where: string, top = true): void {
  for (const c of t.toArray()) {
    if (c instanceof Y.XmlElement) {
      if (!bookSchema.nodes[c.nodeName]) throw new BookExportError(`${where}: unknown node "${c.nodeName}"`);
      assertKnown(c, where, false);
    } else if (c instanceof Y.XmlText) {
      if (top) throw new BookExportError(`${where}: text outside a block`);
      for (const op of c.toDelta() as { attributes?: Rec }[])
        for (const name of Object.keys(op.attributes ?? {})) {
          const mark = HASHED_MARK.exec(name)?.[1] ?? name;
          if (!bookSchema.marks[mark]) throw new BookExportError(`${where}: unknown mark "${mark}"`);
        }
    } else {
      throw new BookExportError(`${where}: unexpected ${c.constructor.name}`);
    }
  }
}

/** A chapter fragment's text, as 1.0's `content`. */
export function fragmentText(frag: Y.XmlFragment, where = 'section'): string {
  assertKnown(frag, where);
  return toText(yXmlFragmentToProseMirrorRootNode(frag, bookSchema));
}

/** The field a display read (`pending: 'mark'`) puts on a section whose text has not arrived, in place of its
 *  `content`. Never part of book format: a writer refuses a section carrying it (studio chop.ts writeFields). */
export const PENDING = 'pending';
/** How a read meets a section whose text has not arrived: 'refuse' (the default: BookExportError, never an empty
 *  chapter) or 'mark' (a DISPLAY read: the section's fields, no `content`, and PENDING: true). */
export type PendingMode = 'refuse' | 'mark';

/** One section as book-format v1 (what exportBook writes for it): its fields, and its text read from its body doc,
 *  at the place the TEXT marker holds. Throws BookExportError naming `where` when the section's body is not attached
 *  or not known yet (its text has not arrived: never an empty chapter) — unless `pending` is 'mark' (a display read:
 *  that section comes back with its fields, no content, and PENDING: true) —, when its map holds both the marker and a
 *  stored `content` (which one is the text cannot be told: never export the wrong one), or when the marker is not
 *  `true` (a broken write). Reads only. */
export function sectionPlain(spine: Y.Doc, key: string, where = 'section', pending: PendingMode = 'refuse'): unknown {
  const s = secsOf(spine).get(key);
  if (!(s instanceof Y.Map)) return plain(s);
  const body = sectionMapHasBody(s);
  if (!body && s.has(TEXT)) throw new BookExportError(`${where}: its text marker is broken`);
  if (body && s.has('content')) throw new BookExportError(`${where}: it holds both a chapter text and a stored content`);
  const o: Rec = {};
  for (const [sk, v] of s.entries()) {
    if (sk === TEXT) {
      const doc = bodyDoc(spine, key);
      if (!doc || !isBodyKnown(doc)) {
        if (pending !== 'mark') throw new BookExportError(`${where}: its text has not arrived`);
        setOwn(o, PENDING, true);
        continue;
      }
      setOwn(o, 'content', fragmentText(doc.getXmlFragment(BODY_ROOT), where));
      continue;
    }
    const nf = noteFieldOfEntry(s, sk, v);
    if (nf) {
      if (Object.hasOwn(o, nf)) continue;
      const nv = readNoteField(s, nf);
      if (nv !== undefined) setOwn(o, nf, nv);
      continue;
    }
    setOwn(o, unescKey(sk), plain(v));
  }
  return o;
}

/* ---- writes ---- */

const KEY_DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
/** A key no section and no attached body (a removed section's, kept for undo) has. */
function newKey(spine: Y.Doc, taken: ReadonlySet<string>): string {
  const secs = secsOf(spine);
  for (;;) {
    const b = new Uint8Array(12);
    globalThis.crypto.getRandomValues(b);
    let k = '';
    for (const x of b) k += KEY_DIGITS[x % 62];
    if (!secs.has(k) && !taken.has(k) && !bodyDoc(spine, k)) return k;
  }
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
 *  order keep theirs, each other one gets a new position between its kept neighbours. Call inside a transaction.
 *  Used by the book's sections and by every keyed list of values.ts. */
export function placeOrder(order: Y.Map<unknown>, keys: readonly string[]): void {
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

/** A section as `secs` stores it: a Y.Map of its fields (a string `content` replaced by TEXT, where it stood), or the
 *  JSON value of an entry that is not an object. */
function stored(spine: Y.Doc, s0: unknown): unknown {
  if (!isRec(s0)) return s0;
  const s = foldStrayNotes(s0); // an older build's copies of notes ("c:<id>" fields), folded into them (notes.ts)
  const m = new Y.Map<unknown>();
  for (const [k, v] of Object.entries(s)) {
    if (k === 'content' && typeof v === 'string') m.set(TEXT, true);
    else if (isNoteField(k)) for (const [sk, sv] of storedNoteField(spine, k, v)) m.set(sk, sv); // one entry per note
    else m.set(escKey(k), v);
  }
  return m;
}

/** Insert book-format sections so the first stands at book index `index` (clamped); returns their keys. Each new
 *  section's body doc is made first (attached, its text written, marked known), and only then is the spine written,
 *  in one transaction: a section never names a body that does not hold its text. A body doc shares the spine's `gc`. */
export function insertSectionsAt(spine: Y.Doc, index: number, list: readonly unknown[]): string[] {
  const out: string[] = [];
  const taken = new Set<string>();
  for (const s of list) {
    const k = newKey(spine, taken);
    taken.add(k);
    out.push(k);
    if (isRec(s) && typeof s.content === 'string') {
      const doc = new Y.Doc({ gc: spine.gc });
      attachBody(spine, k, doc);
      const text = s.content;
      // the text and the creation marker in ONE transaction: one update, so no tab ever holds the one without the other
      doc.transact(() => {
        prosemirrorToYXmlFragment(toDoc(text), doc.getXmlFragment(BODY_ROOT));
        markBodyKnown(doc);
      });
    }
  }
  spine.transact(() => {
    const secs = secsOf(spine);
    const keys = sectionKeys(spine);
    const at = Math.max(0, Math.min(index, keys.length));
    list.forEach((s, i) => secs.set(out[i]!, stored(spine, s)));
    keys.splice(at, 0, ...out);
    placeOrder(orderOf(spine), keys);
  });
  return out;
}

/** Remove one section (its entry and its position). One transaction. Its body doc stays attached (an undo of the
 *  removal brings the section back with its text); the device store sweeps bodies whose section is gone. */
export function removeSection(ydoc: Y.Doc, key: string): void {
  ydoc.transact(() => {
    secsOf(ydoc).delete(key);
    orderOf(ydoc).delete(key);
  });
}

/** Move a section so it stands at `toIndex` of the list without it (clamped): its position only. One transaction. */
export function moveSection(ydoc: Y.Doc, key: string, toIndex: number): void {
  const keys = sectionKeys(ydoc);
  const from = keys.indexOf(key);
  if (from < 0) return;
  keys.splice(from, 1);
  keys.splice(Math.max(0, Math.min(toIndex, keys.length)), 0, key);
  ydoc.transact(() => placeOrder(orderOf(ydoc), keys));
}

/** Put the sections in the order `keys` gives (normally every key of the book). A key named twice counts once, at its
 *  first place; a key of the book not named keeps its slot (its index) while the named ones fill the other slots in
 *  the order given. Only the sections whose place changed get a new position. One transaction. */
export function setSectionOrder(ydoc: Y.Doc, keys: readonly string[]): void {
  const secs = secsOf(ydoc);
  const want = [...new Set(keys)].filter((k) => secs.has(k));
  const named = new Set(want);
  const all = sectionKeys(ydoc);
  // keys left out keep their slot; the named ones fill the remaining slots in the order given
  const full: string[] = [];
  let wi = 0;
  for (const k of all) {
    if (named.has(k)) full.push(want[wi++]!);
    else full.push(k);
  }
  ydoc.transact(() => placeOrder(orderOf(ydoc), full));
}

/** Run `fn` when the sections change: their list, their order, or a section's own fields (a retype, the include eye);
 *  never on typing inside a chapter's text (that is a body doc). Returns the unsubscribe. */
export function observeSections(ydoc: Y.Doc, fn: () => void): () => void {
  const secs = secsOf(ydoc), order = orderOf(ydoc);
  // a section's comments and suggestions (notes.ts) are not its fields as the book's output knows them: never a call
  const deep = (evs: Y.YEvent<Y.AbstractType<unknown>>[]) => {
    const own = (e: Y.YEvent<Y.AbstractType<unknown>>) => e.target instanceof Y.Map && e.target.parent === secs && [...e.keys.keys()].some((k) => !noteFieldOfKey(k));
    if (evs.some((e) => e.target === secs || own(e))) fn();
  };
  const on = () => fn();
  secs.observeDeep(deep);
  order.observe(on);
  return () => {
    secs.unobserveDeep(deep);
    order.unobserve(on);
  };
}
