import * as Y from 'yjs';
import { between, isPosition, spread } from './order.js';
import { applyChange, deepEqual, fromStored, fromStoredJSON, isKeyedList, MISSING, toStored } from './values.js';

/* BEUK:notes — a chapter's comments and suggestions (its book-format fields `comments` and `revisions`), stored one
   entry per note, so two writers who change the same chapter's notes at once both keep their change (review C1,
   2026-12-10).

   Why: stored as one JSON value, the whole array is replaced on every write, and a Y.Map key is last-writer-wins: of
   two writes made at once (two tabs on one device), one array is dropped with every note it held. No Yjs path joins
   two devices: the shelf saves whole books, and two devices' concurrent saves are a conflict the writer settles by
   choosing one copy (1.0's resolveConflict), so notes are not merged across devices, with entries or without.

   Stored shape, on the section's own Y.Map:
   - each note: key "~c:<id>" (a comment) or "~r:<id>" (a suggestion) -> the note in values.ts's stored form (an object
     map: one key per field, so two writers' different fields merge; a comment's `replies` a keyed list, so two
     replies merge), plus the marker "~pos": its place in the list (order.ts, the scheme sections use). Only the
     note's creator ever makes its key (ids are unique), so no two writers race to create one container — which is
     why the notes are not one keyed-list container per chapter: every chapter of every book made before this has no
     such container, and two writers adding the first note at once would each make one, one of them lost.
   - the field stored whole, as before, under its own name ("comments"): an empty list, a list whose elements are not
     objects with distinct ids, or what a device stored before entries. Read together with the entries (an entry
     wins on its id); the first entry write turns the whole value into entries.
   A section map's "~c:…" / "~r:…" keys are never book fields: no book key escapes to them (escKey gives "~~…").

   A build before this one (main) reads an entry as a field "c:<id>" / "r:<id>" (it unescapes "~c:<id>") holding the
   raw stored form, and its backups, shelf saves, History snapshots and chapter writes carry or copy such fields
   (re-review I-1). Wherever this build reads a section — a section object it stores (foldStrayNotes: importBook,
   chop's writes) and a section map it reads (readNoteField) — it folds them back into the notes: a note it does not
   hold is added (after the others, in the fields' order); a note it holds is replaced when the field's copy is newer
   (updatedAt, else createdAt); a tie keeps its own. The fields go: never exported, deleted from the map on the next
   write of that note list. A value that only looks like one (not a note whose id is the key's) stays a field.

   The book format does not change: exportBook, readBook, a backup, history and the server see `comments` and
   `revisions` as the same arrays as before (sections.ts converts at the Y boundary through readNoteField). */

export const NOTE_FIELDS = ['comments', 'revisions'] as const;
export type NoteField = (typeof NOTE_FIELDS)[number];
const PREFIX: Readonly<Record<NoteField, string>> = { comments: '~c:', revisions: '~r:' };
/** An entry's place in its list (order.ts); a marker, so fromStored never reads it as a field. */
const POS = '~pos';

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const plain = (v: unknown): unknown => (v instanceof Y.AbstractType ? v.toJSON() : v === undefined ? v : structuredClone(v));

export const isNoteField = (k: string): k is NoteField => k === 'comments' || k === 'revisions';

/** The note field a stored key of a section map holds (part of), or null: an entry key, or the field stored whole. */
export function noteFieldOfKey(sk: string): NoteField | null {
  if (sk === 'comments' || sk.startsWith(PREFIX.comments)) return 'comments';
  if (sk === 'revisions' || sk.startsWith(PREFIX.revisions)) return 'revisions';
  return null;
}

const path = (field: NoteField): string => `section.${field}[]`;

/** The field a build before notes.ts makes of an entry (its unescKey turns "~c:<id>" into "c:<id>"). */
const STRAY: Readonly<Record<NoteField, string>> = { comments: 'c:', revisions: 'r:' };
type Stray = { key: string; note: Rec; pos: string | null };
/** A field `k` holding `v` read as an older build's copy of a note of `field`: the note (from the stored form as a Y
 *  type or as JSON, or a plain note) when its id is the key's; else null. */
function strayNote(field: NoteField, k: string, v: unknown): Stray | null {
  if (!k.startsWith(STRAY[field]) || k.length === STRAY[field].length) return null;
  const note = v instanceof Y.Map ? fromStored(v) : v instanceof Y.AbstractType ? null : fromStoredJSON(v);
  if (!isRec(note) || note.id !== k.slice(STRAY[field].length)) return null;
  const p = v instanceof Y.Map ? v.get(POS) : isRec(v) && Object.hasOwn(v, POS) ? v[POS] : undefined;
  return { key: k, note, pos: isPosition(p) ? (p as string) : null };
}
const byPos = (x: Stray, y: Stray): number => {
  if (x.pos !== y.pos) return x.pos === null ? 1 : y.pos === null ? -1 : x.pos < y.pos ? -1 : 1;
  const a = String(x.note.id), b = String(y.note.id);
  return a < b ? -1 : a > b ? 1 : 0;
};
const stamp = (n: unknown): string => (isRec(n) ? String(typeof n.updatedAt === 'string' ? n.updatedAt : typeof n.createdAt === 'string' ? n.createdAt : '') : '');
/** Whether strays can be folded into `list` (absent, or a list): any other value stays as it is, and so do they. */
const foldable = (list: unknown): boolean => list === undefined || Array.isArray(list);
/** `list` with the strays folded in (a fresh array), or `list` when there are none. */
function foldInto(list: unknown, found: Stray[]): unknown {
  if (!found.length || !foldable(list)) return list;
  const out: unknown[] = Array.isArray(list) ? [...list] : [];
  for (const st of [...found].sort(byPos)) {
    const i = out.findIndex((e) => isRec(e) && e.id === st.note.id);
    if (i < 0) out.push(st.note);
    else if (stamp(st.note) > stamp(out[i])) out[i] = st.note;
  }
  return out;
}
function straysIn(section: Y.Map<unknown>, field: NoteField): Stray[] {
  const out: Stray[] = [];
  for (const [sk, v] of section.entries()) {
    const st = strayNote(field, sk, v);
    if (st) out.push(st);
  }
  return out;
}
const canFoldIn = (section: Y.Map<unknown>, field: NoteField): boolean => !section.has(field) || Array.isArray(plain(section.get(field)));

/** The note field a key of a section map holds (part of), given its value: an entry, the field stored whole, or an
 *  older build's copy of a note this build folds back (readNoteField); else null (a field). */
export function noteFieldOfEntry(section: Y.Map<unknown>, sk: string, v: unknown): NoteField | null {
  const nf = noteFieldOfKey(sk);
  if (nf) return nf;
  for (const f of NOTE_FIELDS) if (strayNote(f, sk, v) && canFoldIn(section, f)) return f;
  return null;
}

/** A section object with an older build's copies of its notes ("c:<id>", "r:<id>" fields) folded into `comments` and
 *  `revisions` and the fields dropped; the same object when it holds none. The note field stands where it stood, or
 *  where the first of its fields did. */
export function foldStrayNotes<T>(o: T): T {
  if (!isRec(o)) return o;
  const found: Record<NoteField, Stray[]> = { comments: [], revisions: [] };
  let any = false;
  for (const k of Object.keys(o)) {
    for (const f of NOTE_FIELDS) {
      const st = strayNote(f, k, o[k]);
      if (st && foldable(o[f])) {
        found[f].push(st);
        any = true;
      }
    }
  }
  if (!any) return o;
  const drop = new Set([...found.comments, ...found.revisions].map((x) => x.key));
  const out: Rec = {};
  const set = (k: string, v: unknown) => Object.defineProperty(out, k, { value: v, writable: true, enumerable: true, configurable: true });
  for (const k of Object.keys(o)) {
    if (drop.has(k)) {
      for (const f of NOTE_FIELDS) if (found[f].some((x) => x.key === k) && !Object.hasOwn(out, f) && !Object.hasOwn(o, f)) set(f, foldInto(undefined, found[f]));
      continue;
    }
    set(k, isNoteField(k) ? foldInto(o[k], found[k]) : o[k]);
  }
  return out as T;
}
/** Stored one entry per note: a non-empty list of objects with distinct non-empty string ids. */
const keyable = (v: unknown, field: NoteField): v is Rec[] => Array.isArray(v) && v.length > 0 && isKeyedList(v, path(field));

function entriesOf(section: Y.Map<unknown>, field: NoteField): Map<string, Y.Map<unknown>> {
  const pre = PREFIX[field];
  const out = new Map<string, Y.Map<unknown>>();
  for (const [sk, v] of section.entries()) if (sk.startsWith(pre) && v instanceof Y.Map) out.set(sk.slice(pre.length), v);
  return out;
}
const posOf = (m: unknown): string | null => (m instanceof Y.Map && isPosition(m.get(POS)) ? (m.get(POS) as string) : null);

/** The field as book format (a fresh copy), or undefined when the section has none. */
export function readNoteField(section: Y.Map<unknown>, field: NoteField): unknown {
  // an older build's copies of notes (re-review I-1), folded in
  return foldInto(readOwn(section, field), straysIn(section, field));
}
function readOwn(section: Y.Map<unknown>, field: NoteField): unknown {
  const ents = entriesOf(section, field);
  const whole = section.has(field) ? plain(section.get(field)) : undefined;
  if (!ents.size) return whole;
  // by (position, id), as values.ts orders a keyed list; an entry without a usable position goes last, by id
  const placed: [string, string][] = [];
  const loose: string[] = [];
  for (const [id, m] of ents) {
    const p = posOf(m);
    if (p) placed.push([p, id]);
    else loose.push(id);
  }
  placed.sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : x[1] < y[1] ? -1 : x[1] > y[1] ? 1 : 0));
  loose.sort();
  const out: unknown[] = [];
  for (const id of [...placed.map((x) => x[1]), ...loose]) {
    const v = fromStored(ents.get(id));
    if (v !== MISSING) out.push(v);
  }
  // a whole value beside entries (a device that stored it the old way, at the same time): its notes are kept too
  if (Array.isArray(whole)) for (const e of whole) if (!(isRec(e) && typeof e.id === 'string' && ents.has(e.id))) out.push(e);
  return out;
}

/** The section's note fields in stored form, for a new section map (sections.ts insertSectionsAt): `set(key, value)`
 *  pairs, entries in the list's order. */
export function storedNoteField(ydoc: Y.Doc, field: NoteField, v: unknown): [string, unknown][] {
  if (!keyable(v, field)) return [[field, structuredClone(v)]];
  const pos = spread(null, null, v.length);
  return v.map((el, i) => {
    const m = toStored(ydoc, el, path(field)) as Y.Map<unknown>;
    m.set(POS, pos[i]!);
    return [PREFIX[field] + (el.id as string), m];
  });
}

const byId = (l: unknown): Map<string, Rec> =>
  new Map(Array.isArray(l) ? (l as unknown[]).filter((e): e is Rec => isRec(e) && typeof e.id === 'string' && e.id !== '').map((e) => [e.id as string, e]) : []);

/** Write the difference between `before` (the field as this writer read it; undefined: absent) and `after` (what it
 *  wants) and nothing else: a note another writer added, or a field of a note another writer changed, since `before`
 *  stays. A note this writer removed goes; a note it added is placed after the nearest earlier note of `after`.
 *  One transaction. */
export function writeNoteField(ydoc: Y.Doc, section: Y.Map<unknown>, field: NoteField, before: unknown, after: unknown): void {
  if (deepEqual(before, after)) return;
  const pre = PREFIX[field];
  ydoc.transact(() => {
    // an older build's copies of these notes: the writer read them (readNoteField), so what it wants is in `after`
    const strays = canFoldIn(section, field) ? straysIn(section, field) : [];
    for (const st of strays) section.delete(st.key);
    const ents = entriesOf(section, field);
    const b = byId(before);
    if (!keyable(after, field)) {
      // absent, empty, or not a list of distinct ids: the field is one value again; the entries this writer read go
      for (const id of b.keys()) if (ents.has(id)) section.delete(pre + id);
      if (after === undefined) {
        if (section.has(field)) section.delete(field);
      } else if (!section.has(field) || !deepEqual(plain(section.get(field)), after)) section.set(field, structuredClone(after));
      return;
    }
    const a = byId(after);
    // the whole value (if any) becomes entries: every element this writer kept is in `after`
    if (section.has(field)) section.delete(field);
    for (const id of b.keys()) if (!a.has(id) && ents.has(id)) section.delete(pre + id);
    const ids = [...a.keys()];
    const posAt = (id: string): string | null => posOf(section.get(pre + id));
    ids.forEach((id, i) => {
      const el = a.get(id)!;
      const cur = section.get(pre + id);
      if (cur instanceof Y.Map) {
        applyChange(ydoc, section, pre + id, b.has(id) ? b.get(id) : fromStored(cur), el, path(field));
        return;
      }
      let lo: string | null = null;
      for (let j = i - 1; j >= 0 && lo === null; j--) lo = posAt(ids[j]!);
      let hi: string | null = null;
      for (let j = i + 1; j < ids.length && hi === null; j++) {
        const p = posAt(ids[j]!);
        if (p !== null && (lo === null || p > lo)) hi = p;
      }
      const m = toStored(ydoc, el, path(field)) as Y.Map<unknown>;
      m.set(POS, between(lo, hi));
      section.set(pre + id, m);
    });
  });
}
