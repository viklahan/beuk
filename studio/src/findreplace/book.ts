import * as Y from 'yjs';
import { prosemirrorToYXmlFragment } from 'y-prosemirror';
import { bodyDoc, bodyFragment, escKey, fragmentText, isBodyKnown, sectionByKey, sectionKeys, sectionMapHasBody, toDoc } from '@book/editor/index.js';
import type { Closure } from '../closure/index';
import { autoSnapshot, live, writeHistory } from '../history/history';
import { applyEdits, contextOf, findIn, readText, type Edit, type FindOpts, type Reading, type Run } from './match';
import { dashPlaces, type DashChoice, type DashNote } from './dash';
import { suggestModeActive } from '../revision/gate';

/* BEUK:findreplace — Find and Replace over the whole book, and the way back.

   WHICH SECTIONS: every section that has a text (its body), in the book's order, except the pages the book makes
   itself (1.0's AUTO_TYPES: the cover, the title pages, the contents, the copyright page...): the toolbar refuses its
   tools there too (EditorToolbar AUTO_GUARDED). Only a section's text is searched: its title and subtitle are not.
   A section whose text has not arrived in this tab yet (another tab's new chapter) is named, never read: a replace
   over the book is refused while there is one (book/notArrived.ts arrivingRefusal), as every book-wide action is.

   THE PLAN is what the preview dialog shows: per chapter, every place with its words around it, what it becomes,
   ticked or not (with the reason when not), read from the text as it stands. A place whose change would alter
   anything but its own characters (match.ts applyEdits: formatting, a marker, the structure) is marked `unsafe`: it is
   shown, unticked, and cannot be ticked.

   WRITING (applyPlan), in this order and only when everything holds:
   1. each chapter with a ticked place is read again: it must hold exactly the text the plan was made from (else the
      whole replace is refused, 'stale': nothing written);
   2. its new text is made and checked (applyEdits); a refusal there refuses the whole replace ('unsafe');
   3. History's automatic snapshot of the book as it stood ("Before replacing text", auto kind "replace"; 1.0's
      autoSnapshot rules: none on an empty desk or the untouched sample);
   4. each chapter's new text, ONE Yjs transaction per chapter (its body is its own Y.Doc), written as the rest of the
      studio writes a chapter's text (generators/rename.ts: the text read as a document, into the chapter's fragment).
   The record kept for Undo holds every changed chapter's text before and after.

   UNDO (undoApplied): each chapter that still reads exactly as the replace left it gets its old text back, byte for
   byte; a chapter changed since is left as it is and named. When every chapter went back, the spent snapshot is taken
   out of History again (as "Use on every chapter" does, chapters/everych.ts); otherwise it stays, holding the book as
   it was. */

export type Place = {
  /** stable within one plan: `${key}|${start}` */
  id: string;
  key: string;
  start: number;
  end: number;
  found: string;
  to: string;
  before: string;
  after: string;
  /** ticked when the dialog opens */
  on: boolean;
  /** why it starts unticked (an em-dash rule), or null */
  note: DashNote | null;
  /** its change would alter more than its own characters: shown, never written */
  unsafe: boolean;
};
export type ChapterPlan = { key: string; index: number; id: string; title: string; text: string; places: Place[] };
export type Plan = { chapters: ChapterPlan[]; notArrived: string[]; leftOut: number };

export class ReplaceError extends Error {
  constructor(readonly code: 'stale' | 'unsafe' | 'empty' | 'notArrived' | 'suggest') {
    super(code);
    this.name = 'ReplaceError';
  }
}

/** A section that Find reads: its key, place in the book, 1.0 id and title. */
export type Section = { key: string; index: number; id: string; title: string; arrived: boolean };

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** The sections Find reads (see the header), in the book's order. `only`: just these keys. */
export function searchable(ydoc: Y.Doc, autoTypes: readonly string[], only?: ReadonlySet<string>): Section[] {
  const out: Section[] = [];
  sectionKeys(ydoc).forEach((key, index) => {
    if (only && !only.has(key)) return;
    const map = sectionByKey(ydoc, key);
    if (!(map instanceof Y.Map) || !sectionMapHasBody(map)) return;
    if (autoTypes.includes(str(map.get(escKey('type'))) || 'chapter')) return;
    const d = bodyDoc(ydoc, key);
    out.push({ key, index, id: str(map.get('id')), title: str(map.get('title')).trim(), arrived: !!d && isBodyKnown(d) && !!bodyFragment(ydoc, key) });
  });
  return out;
}

/** A chapter's text as stored, or null when it has not arrived. */
export function chapterText(ydoc: Y.Doc, key: string): string | null {
  const d = bodyDoc(ydoc, key);
  const f = bodyFragment(ydoc, key);
  return d && f && isBodyKnown(d) ? fragmentText(f) : null;
}
/** Write a chapter's whole text: one transaction of its body doc. */
export function writeChapterText(ydoc: Y.Doc, key: string, text: string): void {
  const d = bodyDoc(ydoc, key)!;
  const f = bodyFragment(ydoc, key)!;
  d.transact(() => prosemirrorToYXmlFragment(toDoc(text), f));
}

/** Per section, its match count (Whole book in the find bar); null for one whose text has not arrived. */
export function countBook(ydoc: Y.Doc, autoTypes: readonly string[], o: FindOpts): { section: Section; n: number | null }[] {
  return searchable(ydoc, autoTypes).map((section) => {
    if (!section.arrived) return { section, n: null };
    const r = readText(chapterText(ydoc, section.key) ?? '');
    return { section, n: r ? findIn(r, o).length : 0 };
  });
}

type Candidate = { start: number; end: number; to: string; run: Run; found: string; on: boolean; note: DashNote | null };

function planOf(sections: Section[], ydoc: Y.Doc, pick: (r: Reading) => { list: Candidate[]; leftOut: number }): Plan {
  const plan: Plan = { chapters: [], notArrived: [], leftOut: 0 };
  for (const s of sections) {
    if (!s.arrived) {
      plan.notArrived.push(s.title);
      continue;
    }
    const text = chapterText(ydoc, s.key);
    const r = text === null ? null : readText(text);
    if (!r) continue; // (readText refuses only a text its own walk cannot account for: never seen; nothing offered)
    const { list, leftOut } = pick(r);
    plan.leftOut += leftOut;
    if (!list.length) continue;
    const all = applyEdits(r, list) !== null;
    const places = list.map((c): Place => {
      const unsafe = !all && applyEdits(r, [c]) === null;
      return { id: `${s.key}|${c.start}`, key: s.key, start: c.start, end: c.end, found: c.found, to: c.to, ...contextOf(r, c.run, c.start, c.end), on: c.on && !unsafe, note: c.note, unsafe };
    });
    plan.chapters.push({ key: s.key, index: s.index, id: s.id, title: s.title, text: r.text, places });
  }
  return plan;
}

/** "Replace in all chapters": every match of `o` becomes `to`. */
export function planReplace(ydoc: Y.Doc, autoTypes: readonly string[], o: FindOpts, to: string, only?: ReadonlySet<string>): Plan {
  return planOf(searchable(ydoc, autoTypes, only), ydoc, (r) => ({ list: findIn(r, o).map((m) => ({ start: m.start, end: m.end, to, run: m.run, found: m.found, on: true, note: null })), leftOut: 0 }));
}

/** "Replace em dashes…": the places dash.ts finds, for the writer's choice. */
export function planDashes(ydoc: Y.Doc, autoTypes: readonly string[], choice: DashChoice, custom: string, only?: ReadonlySet<string>): Plan {
  return planOf(searchable(ydoc, autoTypes, only), ydoc, (r) => {
    const { places, leftOut } = dashPlaces(r, choice, custom);
    return { list: places, leftOut };
  });
}

/** What a replace wrote, held in memory for its Undo. */
export type Applied = {
  ydoc: Y.Doc;
  changes: { key: string; title: string; before: string; after: string; n: number }[];
  snapId: string | null;
  done: boolean;
};

/** Write the ticked places of `plan` (see WRITING in the header). Throws ReplaceError; nothing is written then. */
export function applyPlan(c: Closure, ydoc: Y.Doc, plan: Plan, chosen: ReadonlySet<string>, untouchedSample: boolean): Applied {
  if (suggestModeActive()) throw new ReplaceError('suggest'); // BEUK:suggest: the words change only by Accept (gate.ts)
  if (plan.notArrived.length) throw new ReplaceError('notArrived');
  const changes: Applied['changes'] = [];
  for (const ch of plan.chapters) {
    const picked: Edit[] = ch.places.filter((p) => chosen.has(p.id) && !p.unsafe).map((p) => ({ start: p.start, end: p.end, to: p.to }));
    if (!picked.length) continue;
    const now = chapterText(ydoc, ch.key);
    if (now === null) throw new ReplaceError(sectionByKey(ydoc, ch.key) ? 'notArrived' : 'stale');
    if (now !== ch.text) throw new ReplaceError('stale');
    const r = readText(now);
    const after = r ? applyEdits(r, picked) : null;
    if (after === null) throw new ReplaceError('unsafe');
    changes.push({ key: ch.key, title: ch.title, before: now, after, n: picked.length });
  }
  if (!changes.length) throw new ReplaceError('empty');
  const snap = autoSnapshot(c, ydoc, 'replace', untouchedSample);
  for (const x of changes) writeChapterText(ydoc, x.key, x.after);
  return { ydoc, changes, snapId: snap ? snap.id : null, done: false };
}

/** Put back what `rec` wrote (see UNDO in the header). Null when already undone or the book is gone. */
export function undoApplied(c: Closure, rec: Applied): { restored: number; changedSince: string[] } | null {
  if (suggestModeActive()) throw new ReplaceError('suggest');
  if (rec.done || rec.ydoc.isDestroyed) return null;
  const { ydoc } = rec;
  const changedSince: string[] = [];
  const back: Applied['changes'] = [];
  for (const x of rec.changes) {
    if (chapterText(ydoc, x.key) === x.after) back.push(x);
    else changedSince.push(x.title);
  }
  if (!changedSince.length && rec.snapId) {
    const L = live(c, ydoc);
    L.state.history = (L.state.history || []).filter((h) => h.id !== rec.snapId);
    writeHistory(c, ydoc, L); // first: if packing History fails, nothing has been put back
  }
  for (const x of back) writeChapterText(ydoc, x.key, x.before);
  rec.done = true;
  return { restored: back.length, changedSince };
}
