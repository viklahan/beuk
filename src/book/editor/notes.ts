import * as Y from 'yjs';
import { between, isPosition, spread } from './order.js';
import { applyChange, deepEqual, fromStored, isKeyedList, MISSING, toStored } from './values.js';

/* BEUK:notes — a chapter's comments and suggestions (its book-format fields `comments` and `revisions`), stored one
   entry per note, so two writers who change the same chapter's notes at once both keep their change (review C1,
   2026-12-10).

   Why: stored as one JSON value, the whole array is replaced on every write, and a Y.Map key is last-writer-wins: of
   two writes made at once (two tabs, two devices, one offline), one array is dropped with every note it held.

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
