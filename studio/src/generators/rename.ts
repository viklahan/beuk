import * as Y from 'yjs';
import { prosemirrorToYXmlFragment } from 'y-prosemirror';
import { bodyDoc, bodyFragment, isBodyKnown } from '../../../src/book/editor/bodies.js';
import { toDoc } from '../../../src/book/editor/convert.js';
import { getMetaValue, setMetaValue } from '../../../src/book/editor/model.js';
import { fragmentText, sectionByKey, sectionKeys, sectionMapHasBody } from '../../../src/book/editor/sections.js';
import { suggestModeActive } from '../revision/gate';

/* "Rename in the manuscript" (V's ruling, 2026-12-01): the Workshop's way of giving a Covenant character an accepted
   name. Nothing is substituted at export any more; the writer renames the text itself, from a list they confirm.
   - findOccurrences: every whole-word occurrence of the character's name and its aliases in every section's title,
     subtitle and text, case-insensitive, each with the form it was found in and its context.
   - applyRename: only the occurrences the writer kept ticked, each replaced once from the text the list was made from
     (no chaining: a replacement is never searched again); refused when that text has changed since. Titles and
     subtitles on their section maps, text in its body doc, as the rest of the studio writes them. The Covenant entry's
     name too, when the writer asks. Returns what it changed, for Undo.
   - undoRename: puts back each place that still reads as the rename left it; reports the ones that changed since.
   The History snapshot before a rename is the caller's (the studio's autoSnapshot). */

export type Field = 'title' | 'subtitle' | 'content';
export type Occurrence = {
  /** stable within one search: `${key}|${field}|${start}` */
  id: string;
  sectionId: string;
  key: string;
  field: Field;
  start: number;
  end: number;
  /** the text as found (its case), and the name or alias it matched */
  found: string;
  term: string;
  before: string;
  after: string;
};
export type Search = { terms: string[]; occurrences: Occurrence[]; texts: Map<string, string>; notArrived: string[] };
export type RenameChange = { key: string; field: Field | 'covenant'; before: string; after: string };
export type RenameRecord = { changes: RenameChange[] };

export class RenameError extends Error {
  constructor(readonly code: 'stale' | 'notArrived' | 'noSection' | 'empty' | 'suggest') {
    super(code);
    this.name = 'RenameError';
  }
}

const CONTEXT = 48;
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Whole word: no letter, digit or underscore (any script) just before or after. */
function matcher(terms: string[]): RegExp {
  const alt = [...terms].sort((a, b) => b.length - a.length).map(esc).join('|');
  return new RegExp(`(?<![\\p{L}\\p{M}\\p{N}_])(?:${alt})(?![\\p{L}\\p{M}\\p{N}_])`, 'giu');
}
const fieldText = (map: Y.Map<unknown>, f: 'title' | 'subtitle'): string => {
  const v = map.get(f);
  return typeof v === 'string' ? v : '';
};

/** The terms a character is known by in the book: its name, then its aliases (blank ones and repeats left out). */
export function characterTerms(entry: { name?: unknown; aliases?: unknown }): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const t of [entry.name, ...(Array.isArray(entry.aliases) ? entry.aliases : [])]) {
    if (typeof t !== 'string' || !t.trim()) continue;
    const k = t.trim().toLocaleLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(t.trim());
  }
  return out;
}

export function findOccurrences(ydoc: Y.Doc, terms: string[]): Search {
  const occurrences: Occurrence[] = [];
  const texts = new Map<string, string>();
  const notArrived: string[] = [];
  if (!terms.length) return { terms, occurrences, texts, notArrived };
  const re = matcher(terms);
  const lower = new Map(terms.map((t) => [t.toLocaleLowerCase(), t]));
  for (const key of sectionKeys(ydoc)) {
    const map = sectionByKey(ydoc, key);
    if (!(map instanceof Y.Map)) continue;
    const sectionId = String(map.get('id') ?? '');
    const fields: [Field, string][] = [['title', fieldText(map, 'title')], ['subtitle', fieldText(map, 'subtitle')]];
    if (sectionMapHasBody(map)) {
      const doc = bodyDoc(ydoc, key), frag = bodyFragment(ydoc, key);
      if (!doc || !frag || !isBodyKnown(doc)) {
        notArrived.push(sectionId);
        continue;
      }
      fields.push(['content', fragmentText(frag)]);
    }
    for (const [field, text] of fields) {
      texts.set(`${key}|${field}`, text);
      for (const m of text.matchAll(re)) {
        const start = m.index!, end = start + m[0].length;
        occurrences.push({
          id: `${key}|${field}|${start}`, sectionId, key, field, start, end, found: m[0],
          term: lower.get(m[0].toLocaleLowerCase()) ?? m[0],
          before: text.slice(Math.max(0, start - CONTEXT), start), after: text.slice(end, end + CONTEXT),
        });
      }
    }
  }
  return { terms, occurrences, texts, notArrived };
}

/** The new name in the case the old one was found in: as typed, ALL CAPS or all lower case; else as given. */
export function inCaseOf(found: string, term: string, to: string): string {
  if (found === term) return to;
  const hasCase = found.toLocaleUpperCase() !== found.toLocaleLowerCase();
  if (hasCase && found === found.toLocaleUpperCase()) return to.toLocaleUpperCase();
  if (hasCase && found === found.toLocaleLowerCase()) return to.toLocaleLowerCase();
  return to;
}

/** Each case the search found, with its count ("Elena" ×12, "ELENA" ×1), in order of first appearance. */
export function casesFound(occ: readonly Occurrence[]): { found: string; n: number }[] {
  const m = new Map<string, number>();
  for (const o of occ) m.set(o.found, (m.get(o.found) ?? 0) + 1);
  return [...m].map(([found, n]) => ({ found, n }));
}

function readField(ydoc: Y.Doc, key: string, field: Field): string | null {
  const map = sectionByKey(ydoc, key);
  if (!(map instanceof Y.Map)) return null;
  if (field !== 'content') return fieldText(map, field);
  const doc = bodyDoc(ydoc, key), frag = bodyFragment(ydoc, key);
  if (!doc || !frag || !isBodyKnown(doc)) return null;
  return fragmentText(frag);
}
function writeField(ydoc: Y.Doc, key: string, field: Field, text: string): void {
  const map = sectionByKey(ydoc, key) as Y.Map<unknown>;
  if (field !== 'content') {
    ydoc.transact(() => map.set(field, text));
    return;
  }
  const doc = bodyDoc(ydoc, key)!, frag = bodyFragment(ydoc, key)!;
  doc.transact(() => prosemirrorToYXmlFragment(toDoc(text), frag));
}

type Bible = { entries?: { id?: unknown; name?: unknown }[] };

/** Rename the chosen occurrences to `to`; `entryId`: also rename that Covenant entry. One step: everything is checked
 *  against the search's text first, and nothing is written when anything has changed since. */
export function applyRename(ydoc: Y.Doc, search: Search, chosen: ReadonlySet<string>, to: string, entryId: string | null): RenameRecord {
  if (suggestModeActive()) throw new RenameError('suggest'); // BEUK:suggest: the words change only by Accept
  const name = to.trim();
  const picked = search.occurrences.filter((o) => chosen.has(o.id));
  if (!name || (!picked.length && !entryId)) throw new RenameError('empty');
  const byField = new Map<string, Occurrence[]>();
  for (const o of picked) {
    const k = `${o.key}|${o.field}`;
    byField.set(k, [...(byField.get(k) ?? []), o]);
  }
  const changes: RenameChange[] = [];
  for (const [k, occ] of byField) {
    const [key, field] = k.split('|') as [string, Field];
    const was = search.texts.get(k);
    const now = readField(ydoc, key, field);
    if (now === null) throw new RenameError(sectionByKey(ydoc, key) ? 'notArrived' : 'noSection');
    if (was === undefined || now !== was) throw new RenameError('stale');
    let out = '', at = 0;
    for (const o of [...occ].sort((a, b) => a.start - b.start)) {
      out += was.slice(at, o.start) + inCaseOf(o.found, o.term, name);
      at = o.end;
    }
    out += was.slice(at);
    changes.push({ key, field, before: was, after: out });
  }
  let bibleAfter: Bible | null = null, bibleBefore: string | null = null;
  if (entryId) {
    const bible = getMetaValue(ydoc, 'bible') as Bible | undefined;
    const entries = Array.isArray(bible?.entries) ? bible!.entries : [];
    const i = entries.findIndex((e) => e && e.id === entryId);
    if (i < 0) throw new RenameError('stale');
    bibleBefore = String(entries[i]!.name ?? '');
    bibleAfter = { ...bible, entries: entries.map((e, j) => (j === i ? { ...e, name } : e)) };
    changes.push({ key: entryId, field: 'covenant', before: bibleBefore, after: name });
  }
  for (const c of changes) if (c.field !== 'covenant') writeField(ydoc, c.key, c.field, c.after);
  if (bibleAfter) setMetaValue(ydoc, 'bible', bibleAfter);
  return { changes };
}

/** Undo a rename: each place that still reads as the rename left it goes back; the others are named, untouched. */
export function undoRename(ydoc: Y.Doc, rec: RenameRecord): { restored: number; changedSince: RenameChange[] } {
  if (suggestModeActive()) throw new RenameError('suggest');
  const changedSince: RenameChange[] = [];
  let restored = 0;
  for (const c of rec.changes) {
    if (c.field === 'covenant') {
      const bible = getMetaValue(ydoc, 'bible') as Bible | undefined;
      const entries = Array.isArray(bible?.entries) ? bible!.entries : [];
      const i = entries.findIndex((e) => e && e.id === c.key);
      if (i < 0 || entries[i]!.name !== c.after) {
        changedSince.push(c);
        continue;
      }
      setMetaValue(ydoc, 'bible', { ...bible, entries: entries.map((e, j) => (j === i ? { ...e, name: c.before } : e)) });
      restored++;
      continue;
    }
    if (readField(ydoc, c.key, c.field) !== c.after) {
      changedSince.push(c);
      continue;
    }
    writeField(ydoc, c.key, c.field, c.before);
    restored++;
  }
  return { restored, changedSince };
}
