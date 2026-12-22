import * as Y from 'yjs';
import { prosemirrorToYXmlFragment } from 'y-prosemirror';
import { foldStrayNotes, isNoteField, readNoteField, writeNoteField } from '@book/editor/index.js';
import { BookExportError, PENDING, bodyDoc, bodyFragment, escKey, getMetaValue, sectionByKey, setMetaValue, sectionFields, sectionKeys, sectionMapHasBody, sectionPlain, toDoc } from '@book/editor/index.js';
import { textArrived } from '../book/store';
import { pageToast, type Closure, type HistoryEntry } from '../closure/index';
import { arrivingRefusal } from '../book/notArrived';
import { live, takeSnapshot, writeHistory } from '../history/history';
import { writeOrdered } from '../structure/structure';
import { freshNoteIds, mergeChapterNotes, setChapterNotes, splitChapterNotes } from '../revision/model';
import { anchorsToDrop, copiedSuggestions, waitForBody, type ChapterBody } from '../revision/carry';
import { bodyPoint, deleteAnchors, tickIfDeleteOnly, type BodyAt } from '../revision/anchors';
import { sealBook } from '../revision/seal';

/** The body (Yjs) of the section with this 1.0 id, as it is before an operation writes it: its suggestions' positions
 *  name its words (revision/carry.ts). */
function bodyOfId(ydoc: Y.Doc, id: unknown): ChapterBody {
  for (const k of sectionKeys(ydoc)) {
    const m = sectionByKey(ydoc, k);
    if (!(m instanceof Y.Map) || String(m.get('id')) !== String(id)) continue;
    const fragment = bodyFragment(ydoc, k);
    const doc = bodyDoc(ydoc, k);
    return fragment && doc ? { ydoc: doc, fragment } : null;
  }
  return null;
}

/* BEUK:chapterops — 1.0's structural edits on the section list (inventory
   B2; client/index.html chopRun / chopUndo / chopDelete / chopDuplicate /
   chopSplit / chopMerge), ported onto the Y.Doc.

   ONE SOURCE. What each operation may do, where a split cuts, how a merge
   joins and relabels notes, the names, the signatures and the chapter
   numbering styles are 1.0's own functions, run through the browser closure
   against 1.0's state built from the book (chopSplitPlan, chopMergePlan,
   chopMergeWhy, chopCanDelete / Duplicate / SplitKind, chopGenerated,
   chopName, chopSig, chopNumberStyle, chopStyleFits, normalizeScenes, uid).
   What is ported here is chopRun's flow and each operation's apply / undo:

   - chopRun: a History snapshot first ("Before deleting …", auto kind
     "chapterop", with its chop record; 1.0's pruning keeps five), then the
     change, then — when the chapters were numbered in a style 1.0 knows —
     the chapters renumbered in that style. The snapshot, the change and the
     renumbering are ONE Y transaction (one update, one step).
   - chopUndo: an inverse edit, not a restore: it puts back only what the
     operation took; a section the operation produced that has been edited
     since is left alone, and the caller says so (1.0's chop.undoChanged).
     The spent snapshot is removed; numbering as 1.0 does it. One Y
     transaction.

   How the change reaches the Y.Doc: each operation works on the book's
   sections as book format (exportBook's sections, a copy), exactly as 1.0's
   apply works on state.sections; then writeSections lays the result over the
   book's sections (structure.ts writeOrdered, through the sections door) —
   removed sections removed, new ones inserted, and a section that stays
   keeps its Y.Map: only the keys whose value changed are set (its text
   through y-prosemirror's diffing update, so an open chapter editor stays
   bound to its fragment) and it gets a new position only when its place
   changed. An Undo puts the order back the same way: a section that still
   stands is moved, never re-created; only one really deleted is inserted.

   Differences, each a consequence of 2.0's rules (see the wave report):
   - activeId is not written (wave 1a ruling 9: 2.0 never writes it on a
     selection); the caller selects the section 1.0 would make active;
   - a split cuts at a TEXT offset (the caret mapped through
     src/book/editor/positions.ts), so wherever the caret stands — inside
     emphasis, a note reference, a raw block — the halves are 1.0's
     chopSplitPlan texts exactly, written through toDoc. */

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

export type ChopOp = 'delete' | 'duplicate' | 'split' | 'merge' | 'move' | 'restore';
type T = (key: string, params?: Record<string, unknown>) => string;
type Style = (n: number) => string;

/** One operation's record (1.0's rec): what Undo needs. Lives in memory, as 1.0's does. */
export type ChopRec = {
  op: ChopOp;
  ydoc: Y.Doc;
  snapId: string;
  snap: HistoryEntry;
  pre: { activeId: string | null; numbers: Record<string, string>; style: Style | null };
  post: { numbers: Record<string, string>; activeId: string | null };
  data: Rec;
  undo: (d: Rec, secs: Rec[], w: Work) => true | string;
  /** Extra writes in Undo's transaction (Recently removed: the entry goes back out, or back in). */
  undoExtra?: (d: Rec, ydoc: Y.Doc) => void;
  done: boolean;
};
export type ChopEnv = { c: Closure; ydoc: Y.Doc; t: T; activeId: string | null };
export type ChopDone = { rec: ChopRec; activeId: string | null };
export type UndoResult = { ok: true; activeId: string | null } | { ok: false; changed: string | null };

/** The book's sections as book format, and 1.0's state for the closure (set as its global state). */
type Work = { c: Closure; t: T; ydoc: Y.Doc; meta: { audio?: unknown } };

const chaptersOf = (secs: Rec[]): Rec[] => secs.filter((s) => s.type === 'chapter');
/** 1.0's chopNumbers, over book-format sections. */
const numbersOf = (secs: Rec[]): Record<string, string> => {
  const m: Record<string, string> = {};
  chaptersOf(secs).forEach((c) => {
    m[String(c.id)] = String(c.number || '');
  });
  return m;
};

/* ---- writing the result into the Y.Doc ---- */

/** Lay `plain` (one section as book format) over the stored section `key` of `spine`: only changed keys are set, keys
 *  gone are deleted, the text through a diffing update of its body doc's fragment (model v3: the text is not under the
 *  section's map). The section's fields are walked through sectionFields (R10): its text marker is never read as a
 *  field, so never deleted. A text that has not arrived in this tab is never written (it would merge with the real
 *  text when it comes): refused with BookExportError before anything of this section is written. */
export function writeFields(spine: Y.Doc, key: string, plain0: Rec, prev0: Rec | undefined): void {
  // an older build's copies of notes ("c:<id>" fields, re-review I-1) folded into the notes, both sides alike
  const plain = foldStrayNotes(plain0);
  const prev = prev0 && foldStrayNotes(prev0);
  if (prev && same(prev, plain)) return; // untouched (the common case: every section the operation did not change)
  const map = sectionByKey(spine, key);
  if (!(map instanceof Y.Map)) return;
  const text = sectionMapHasBody(map);
  // a display read's section (R35a: a text section read pending, so with no content) is never written back, nor a
  // text that has not arrived (a book's own field named "pending" sits beside its content, and is written as any)
  const displayRead = text && plain[PENDING] === true && !Object.hasOwn(plain, 'content');
  if (displayRead || (text && typeof plain.content === 'string' && !textArrived(spine, key))) {
    const i = sectionKeys(spine).indexOf(key);
    throw new BookExportError(`sections[${i}]: its text has not arrived`);
  }
  // the text first: the suggestions written below wait for it (stamp)
  let stamp: BodyAt | null = null;
  const v0 = plain.content;
  if (typeof v0 === 'string' && text) {
    const frag = bodyFragment(spine, key)!;
    const was = prev ? prev.content : (sectionPlain(spine, key) as Rec).content;
    // in the body doc, under the origin of the spine's write this is part of (an operation's own origin, e.g. the
    // picture library's, is not taken for the writer's typing by a watcher of the whole book)
    if (was !== v0) {
      const body = bodyDoc(spine, key)!;
      // BEUK:suggest (Task 6): the anchor entries of the records carried, restored or moved out drop in the same
      // transaction as the text they named (revision/carry.ts anchorsToDrop): one update, so no tab ever reads an
      // entry against the new text; those records are placed once, by the unique rule, when the chapter is opened
      const drop = anchorsToDrop(prev ? prev.revisions : readNoteField(map, 'revisions'), plain.revisions);
      const clockBefore = Y.getState(body.store, body.clientID);
      body.transact(() => {
        prosemirrorToYXmlFragment(toDoc(v0), frag);
        deleteAnchors(body, drop);
        // a write that only cut text moves no clock: one tick, so the stamp below names this update (anchors.ts)
        tickIfDeleteOnly(body, clockBefore);
      }, spine._transaction?.origin ?? null);
      // fix round 1: the body and the spine reach another tab in either order; a record flagged for its first placing
      // is searched only in a body holding this write (revision/anchors.ts bodyAt)
      stamp = bodyPoint(body);
    }
  }
  for (const [k, v] of Object.entries(plain)) {
    if (k === 'content' && typeof v === 'string' && text) continue;
    // a chapter's comments and suggestions: through their own door, one entry per note (notes.ts), only what this
    // operation changed since what it read
    if (isNoteField(k)) {
      writeNoteField(spine, map, k, prev ? prev[k] : readNoteField(map, k), k === 'revisions' && stamp ? waitForBody(v, stamp) : v);
      continue;
    }
    const sk = escKey(k);
    const cur = map.get(sk);
    const curPlain = cur instanceof Y.AbstractType ? cur.toJSON() : cur;
    if (!map.has(sk) || !same(curPlain, v)) map.set(sk, clone(v));
  }
  for (const [k] of sectionFields(map)) {
    if (Object.hasOwn(plain, k)) continue;
    if (isNoteField(k)) writeNoteField(spine, map, k, prev ? prev[k] : readNoteField(map, k), undefined);
    else map.delete(escKey(k));
  }
}

/** True when every section has its own, unique string id (the writer below matches sections by id). */
function idsOk(secs: unknown[]): boolean {
  const seen = new Set<string>();
  for (const s of secs) {
    if (!isRec(s) || typeof s.id !== 'string' || !s.id || seen.has(s.id)) return false;
    seen.add(s.id);
  }
  return true;
}

/** Make the book's sections hold `after` (book format): structure.ts writeOrdered (matched by id, kept sections keep
 *  their Y.Map, only a changed place gets a new position). `prev`: the sections as the Y.Doc holds them now (read in
 *  the same synchronous step). Call inside a transaction. */
export function writeSections(ydoc: Y.Doc, after: Rec[], prev: Rec[]): void {
  writeOrdered(ydoc, after, prev);
}

/** 1.0's state.audio.include rides along with a duplicate (a top-level `audio` value in 2.0's meta), read through the
 *  value door (a fresh copy). It is written back with setMetaValue against the value as it stands: `include` is a record,
 *  merged per section id, so a copy's flag added here and another tab's at the same moment both stay. */
function audioInclude(ydoc: Y.Doc): Rec | null {
  const a = getMetaValue(ydoc, 'audio');
  return isRec(a) && isRec(a.include) ? a : null;
}

/* ---- the shared path ---- */

/** The sections an operation keeps for its Undo (and a deleted one's Recently removed entry). */
const UNDO_COPIES = ['sec', 'before', 'aBefore', 'bSec'] as const;
/** BEUK:suggest (Task 6): what an operation keeps of a section for its Undo is a copy of it as it stood: its records
 *  sealed (revision/seal.ts: drawn ones flagged for their first placing with their context now, unplaced ones
 *  detached), never the open book. An Undo writes that text back and the records come with it, their anchors gone
 *  with the text they named (writeFields), so each is placed once, by the unique rule, when the chapter is opened. */
function sealUndoCopies(ydoc: Y.Doc, before: Rec[], data: Rec): void {
  const kept = UNDO_COPIES.map((k) => data[k]).filter((v): v is Rec => isRec(v) && Object.hasOwn(v, 'revisions'));
  if (!kept.length) return;
  const ids = new Set(kept.map((v) => String(v.id)));
  const sealed = sealBook(ydoc, { sections: before.filter((s) => ids.has(String(s.id))) }).sections as Rec[];
  for (const v of kept) {
    const s = sealed.find((x) => String(x.id) === String(v.id));
    if (s && Object.hasOwn(s, 'revisions')) v.revisions = clone(s.revisions);
  }
}

type Spec = {
  op: ChopOp;
  a: string;
  b?: string;
  /** 1.0's apply, on the book-format sections (mutated in place). Null: nothing to do. */
  apply: (secs: Rec[], w: Work) => (Rec & { activeId: string | null }) | null;
  /** 1.0's settle: signatures of what the operation produced, read back from the book. */
  settle?: (d: Rec, now: Now) => void;
  undo: (d: Rec, secs: Rec[], w: Work) => true | string;
  /** Extra writes in the same transaction (the audio choice of a duplicate; the Recently removed list). */
  extra?: (d: Rec) => void;
  /** Extra writes in Undo's transaction. */
  undoExtra?: (d: Rec, ydoc: Y.Doc) => void;
};

/** The book's sections as they stand now: their ids, and one section as book format on demand (a whole-book read
 *  would convert every chapter's text). */
type Now = { ids: string[]; get: (id: unknown) => Rec | undefined; numbers: () => Record<string, string> };
function nowOf(ydoc: Y.Doc): Now {
  const keys = sectionKeys(ydoc);
  const list = keys.map((k) => sectionByKey(ydoc, k));
  const idOf = (m: unknown): string => String(m instanceof Y.Map ? m.get('id') : isRec(m) ? m.id : '');
  const ids = list.map(idOf);
  return {
    ids,
    get: (id) => {
      const i = ids.indexOf(String(id));
      return i < 0 ? undefined : (sectionPlain(ydoc, keys[i]!, `sections[${i}]`) as Rec);
    },
    numbers: () => {
      const m: Record<string, string> = {};
      for (const x of list) if (x instanceof Y.Map && x.get('type') === 'chapter') m[idOf(x)] = String(x.get('number') || '');
      return m;
    },
  };
}

/** R35c: a chapter operation reads every section (and may renumber them): refused while a chapter's text has not
 *  arrived in this tab, the reason said (the page's toast); nothing is read or written. True when refused. */
function refusedArriving(env: ChopEnv): boolean {
  const why = arrivingRefusal(env.ydoc, env.t);
  if (why) pageToast.fn(why, 'info');
  return why !== null;
}

function chopRun(env: ChopEnv, spec: Spec): ChopDone | null {
  const { c, ydoc, t } = env;
  if (refusedArriving(env)) return null;
  const L = live(c, ydoc);
  const before = clone(L.book.sections as Rec[]);
  if (!idsOk(before)) return null;
  c.setState(L.state);
  const pre = { activeId: env.activeId, numbers: numbersOf(before), style: c.api.chopNumberStyle() };
  const w: Work = { c, t, ydoc, meta: {} };
  const secs = clone(before);
  const data = spec.apply(secs, w);
  if (!data) return null;
  if (!idsOk(secs)) return null;
  sealUndoCopies(ydoc, before, data);
  const snap = takeSnapshot(c, L, '', 'chapterop');
  snap.chop = { op: spec.op, a: spec.a || '', b: spec.b || '' };
  if (pre.style) chaptersOf(secs).forEach((s, i) => { s.number = pre.style!(i + 1); });
  ydoc.transact(() => {
    writeSections(ydoc, secs, before);
    spec.extra?.(data);
    writeHistory(c, ydoc, L);
  });
  const now = nowOf(ydoc);
  spec.settle?.(data, now);
  const rec: ChopRec = {
    op: spec.op, ydoc, snapId: snap.id, snap,
    pre, post: { numbers: now.numbers(), activeId: null }, data, undo: spec.undo, undoExtra: spec.undoExtra, done: false,
  };
  const has = (x: string | null): x is string => !!x && now.ids.includes(x);
  const activeId = has(data.activeId) ? data.activeId : has(env.activeId) ? env.activeId : now.ids[0] ?? null;
  rec.post.activeId = activeId;
  return { rec, activeId };
}

/** 1.0's chopUndo. `isLive`: the book this tab holds is still rec's (1.0's chopEpoch). */
export function chopUndo(env: ChopEnv, rec: ChopRec, isLive: (y: Y.Doc) => boolean): UndoResult {
  if (rec.done) return { ok: false, changed: null };
  if (rec.ydoc !== env.ydoc || !isLive(rec.ydoc)) {
    rec.done = true;
    return { ok: false, changed: null };
  }
  if (refusedArriving(env)) return { ok: false, changed: null };
  const { c, ydoc, t } = env;
  const L = live(c, ydoc);
  c.setState(L.state);
  const style = rec.pre.style ? (c.api.chopStyleFits(rec.pre.style) ? rec.pre.style : c.api.chopNumberStyle()) : null;
  const prev = L.book.sections as Rec[];
  const secs = clone(prev);
  const w: Work = { c, t, ydoc, meta: {} };
  const res = rec.undo(rec.data, secs, w);
  if (res !== true) return { ok: false, changed: res };
  rec.done = true;
  L.state.history = (L.state.history || []).filter((h) => h.id !== rec.snapId);
  if (style) chaptersOf(secs).forEach((s, i) => { s.number = style(i + 1); });
  else
    chaptersOf(secs).forEach((s) => {
      const id = String(s.id);
      if (Object.hasOwn(rec.pre.numbers, id) && rec.post.numbers[id] === String(s.number || '')) s.number = rec.pre.numbers[id];
    });
  if (!idsOk(secs)) return { ok: false, changed: null };
  ydoc.transact(() => {
    writeSections(ydoc, secs, prev);
    rec.undoExtra?.(rec.data, ydoc);
    if (rec.op === 'duplicate') {
      const a = audioInclude(ydoc);
      const copyId = String(rec.data.copyId);
      if (a && Object.hasOwn(a.include as Rec, copyId)) {
        const inc = { ...(a.include as Rec) };
        delete inc[copyId];
        setMetaValue(ydoc, 'audio', { ...a, include: inc });
      }
    }
    writeHistory(c, ydoc, L);
  });
  const now = nowOf(ydoc);
  const cur = env.activeId;
  const back = cur === rec.post.activeId || !cur || !now.ids.includes(cur) ? rec.pre.activeId : cur;
  return { ok: true, activeId: back && now.ids.includes(back) ? back : now.ids[0] ?? null };
}

/* ---- what each operation may do here (1.0's rules, through the closure) ---- */

const stateSection = (c: Closure, id: string): Rec | undefined => c.getState().sections.find((s) => s.id === id);

/** The row menu's items (1.0's chopMenuItems): act, label key, the reason it is refused ("" when allowed). */
export type MenuItem = { act: 'dup' | 'split' | 'merge' | 'del' | 'leave'; icon: 'CopyPlus' | 'Scissors' | 'Merge' | 'Trash2' | 'Eye' | 'EyeOff'; label: string; why: string; danger?: boolean };
export function chopMenuItems(c: Closure, ydoc: Y.Doc, id: string, t: T, splitWhy: (s: Rec) => string): MenuItem[] {
  // the menu is a display (R35a: a chapter not arrived is read pending); while one is arriving every operation is
  // offered disabled, the reason as its "why" (R35c)
  const L = live(c, ydoc, { display: true });
  c.setState(L.state);
  const s = stateSection(c, id);
  const items: MenuItem[] = [];
  if (!s) return items;
  // Batch 1: a page Beuk builds is left out or put back (the row's eye), never deleted: Beuk would only build it again
  if (c.api.chopGenerated(s)) {
    const out = s.included === false;
    return [{ act: 'leave', icon: out ? 'Eye' : 'EyeOff', label: t(out ? 'chop.putBack' : 'chop.leaveOut'), why: '' }];
  }
  const wait = arrivingRefusal(ydoc, t);
  if (c.api.chopCanDuplicate(s)) items.push({ act: 'dup', icon: 'CopyPlus', label: t('chop.duplicate'), why: wait ?? '' });
  if (c.api.chopCanSplitKind(s)) items.push({ act: 'split', icon: 'Scissors', label: t('chop.split'), why: wait ?? splitWhy(s) });
  items.push({ act: 'merge', icon: 'Merge', label: t('chop.merge'), why: wait ?? c.api.chopMergeWhy(s) });
  if (c.api.chopCanDelete(s)) items.push({ act: 'del', icon: 'Trash2', label: t('chop.delete'), why: wait ?? '', danger: true });
  return items;
}

/** 1.0's chopSplitWhy. `caret`: the text offset of the caret in the open chapter, or -1 when this section is not the
 *  one open (1.0's chopCaret). */
export function chopSplitWhy(c: Closure, s: Rec, activeId: string | null, caret: number, t: T): string {
  if (!c.api.chopCanSplitKind(s)) return t('chop.splitNeedsCaret');
  if (s.id !== activeId) return t('chop.splitNeedsActive');
  return c.api.chopSplitPlan(s, caret) ? '' : t('chop.splitNeedsCaret');
}

/* ---- the four operations ---- */

/** 1.0's chopDelete. 'keepOne': refused because a book keeps one body section (1.0 says chop.keepOne). */
export function chopDelete(env: ChopEnv, id: string): ChopDone | 'keepOne' | null {
  if (refusedArriving(env)) return null;
  const { c, t } = env;
  const L = live(env.c, env.ydoc);
  c.setState(L.state);
  const s = stateSection(c, id);
  if (!s) return null;
  if (!c.api.chopCanDelete(s)) return s.kind === 'body' ? 'keepOne' : null;
  const name = c.api.chopName(s);
  return chopRun(env, {
    op: 'delete', a: name,
    apply(secs) {
      const i = secs.findIndex((x) => x.id === id);
      if (i < 0) return null;
      const d: Rec & { activeId: string | null } = {
        sec: clone(secs[i]), anchor: { idx: i, prevId: i > 0 ? secs[i - 1]!.id : null, nextId: secs[i + 1] ? secs[i + 1]!.id : null }, activeId: env.activeId,
        removedAt: new Date().toISOString(),
      };
      secs.splice(i, 1);
      if (env.activeId === id) {
        const next = secs[Math.min(i, secs.length - 1)];
        d.activeId = next ? String(next.id) : null;
      }
      return d;
    },
    // Batch 1: the section waits in Recently removed until the writer restores it or empties the list
    extra(d) {
      const entry: RemovedEntry = { id, section: clone(d.sec) as RemovedEntry['section'], removedAt: String(d.removedAt), anchor: clone(d.anchor) as RemovedEntry['anchor'] };
      writeRemoved(env.ydoc, [...removedList(env.ydoc).filter((e) => e.section.id !== id), entry]);
    },
    undoExtra(_d, ydoc) {
      writeRemoved(ydoc, storedRemoved(ydoc).filter((e) => e.section.id !== id));
    },
    undo(d, secs, w) {
      const sec = d.sec as Rec;
      // Recently removed: refused (the toast's "changed since", History offered) when the section is back in the book
      // by another door, or was deleted again since: an older Undo never brings back an older copy over a newer one
      if (secs.some((x) => x.id === sec.id)) return name;
      const again = storedRemoved(w.ydoc).find((e) => e.id === sec.id);
      if (again && again.removedAt !== d.removedAt) return name;
      if (!secs.some((x) => x.id === sec.id)) {
        // 1.0's chopInsertAt: after its old previous neighbour, else before its old next one, else at its old index
        const a = d.anchor as { idx: number; prevId: unknown; nextId: unknown };
        let at = -1;
        if (a.prevId) { const p = secs.findIndex((x) => x.id === a.prevId); if (p >= 0) at = p + 1; }
        if (at < 0 && a.nextId) { const p = secs.findIndex((x) => x.id === a.nextId); if (p >= 0) at = p; }
        if (at < 0) at = Math.min(Math.max(0, a.idx), secs.length);
        secs.splice(at, 0, clone(sec));
      }
      return true;
    },
  });
}

/** 1.0's chopDuplicate. */
export function chopDuplicate(env: ChopEnv, id: string): ChopDone | null {
  if (refusedArriving(env)) return null;
  const { c, t, ydoc } = env;
  const L = live(c, ydoc);
  c.setState(L.state);
  const s = stateSection(c, id);
  if (!s || !c.api.chopCanDuplicate(s)) return null;
  const name = c.api.chopName(s);
  const sigOf = (x: Rec | undefined) => c.api.chopSig(x);
  return chopRun(env, {
    op: 'duplicate', a: name,
    apply(secs) {
      const i = secs.findIndex((x) => x.id === id);
      if (i < 0) return null;
      const copy = clone(secs[i]!);
      copy.id = c.api.uid();
      copy.title = t('chop.copyTitle', { title: name });
      // the copy's comments and suggestions are new notes, with ids of their own (an id is a note's key, notes.ts)
      if (Object.hasOwn(copy, 'comments')) copy.comments = freshNoteIds(copy.comments, 'cmt');
      if (Object.hasOwn(copy, 'revisions')) copy.revisions = freshNoteIds(copiedSuggestions(copy.revisions, String(copy.content || ''), bodyOfId(ydoc, id)), 'sug');
      secs.splice(i + 1, 0, copy);
      return { copyId: copy.id, origId: id, activeId: String(copy.id) };
    },
    extra(d) {
      // the audio script's per-section choice rides along (reader comments stay with the original)
      const a = audioInclude(ydoc);
      if (a && Object.hasOwn(a.include as Rec, id)) setMetaValue(ydoc, 'audio', { ...a, include: { ...(a.include as Rec), [String(d.copyId)]: clone((a.include as Rec)[id]) } });
    },
    settle(d, now) {
      d.copySig = sigOf(now.get(d.copyId));
    },
    undo(d, secs) {
      const i = secs.findIndex((x) => x.id === d.copyId);
      if (i < 0) return true;
      if (sigOf(secs[i]) !== d.copySig) return c.api.chopName(secs[i]);
      secs.splice(i, 1);
      return true;
    },
  });
}

/** Where 1.0's chopSplitPlan cuts `val` for a split at `pos`: the first offset of the second part (the block the
 *  offset stands in goes to the second part, unless the offset is at the end of a block with words in it). */
function splitCut(c: Closure, val: string, pos: number): number {
  const blocks = c.api.editorBlocks(val);
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i]!;
    if (pos < b.start) return b.start;
    if (pos <= b.end) {
      if (pos === b.end && pos > b.start && b.text.trim()) return blocks[i + 1] ? blocks[i + 1]!.start : val.length;
      return b.start;
    }
  }
  return val.length;
}

/** 1.0's chopSplit at text offset `pos` of the section's content. */
export function chopSplit(env: ChopEnv, id: string, pos: number): ChopDone | null {
  if (refusedArriving(env)) return null;
  const { c, ydoc } = env;
  const L = live(c, ydoc);
  c.setState(L.state);
  const s = stateSection(c, id);
  if (!s) return null;
  const plan = c.api.chopSplitPlan(s, pos);
  if (!plan) return null;
  const name = c.api.chopName(s);
  const sigOf = (x: Rec | undefined) => c.api.chopSig(x);
  return chopRun(env, {
    op: 'split', a: name,
    apply(secs) {
      const i = secs.findIndex((x) => x.id === id);
      if (i < 0) return null;
      const a = secs[i]!;
      const d: Rec & { activeId: string | null } = { before: clone(a), aId: a.id, activeId: null };
      const b = Object.assign(clone(a), {
        id: c.api.uid(), title: plan.title, subtitle: '', content: plan.c2, scenes: plan.sc2,
        plateId: null, plateAlt: '', backdropId: null, htLine1: null, htLine2: '', tocHeading: null,
      });
      if (plan.cards2 && plan.cards2.length) b.sceneCards = plan.cards2;
      else delete b.sceneCards;
      // the revision studio's notes go with their words (revision/model.ts), as the scene cards do
      const was = String(a.content || '');
      const notes = splitChapterNotes(was, splitCut(c, was, pos), plan.c1, plan.c2, a.comments, a.revisions, bodyOfId(ydoc, a.id));
      setChapterNotes(a, notes.a);
      setChapterNotes(b, notes.b);
      a.content = plan.c1;
      a.scenes = plan.sc1;
      if (plan.cards1 && plan.cards1.length) a.sceneCards = plan.cards1;
      else delete a.sceneCards;
      secs.splice(i + 1, 0, b);
      d.bId = b.id;
      d.activeId = String(b.id);
      return d;
    },
    settle(d, now) {
      d.aSig = sigOf(now.get(d.aId));
      d.bSig = sigOf(now.get(d.bId));
    },
    undo(d, secs) {
      const ai = secs.findIndex((x) => x.id === d.aId), bi = secs.findIndex((x) => x.id === d.bId);
      if (ai < 0) return c.api.chopName(d.before);
      if (sigOf(secs[ai]) !== d.aSig) return c.api.chopName(secs[ai]);
      if (bi >= 0 && sigOf(secs[bi]) !== d.bSig) return c.api.chopName(secs[bi]);
      const restored = clone(d.before as Rec);
      restored.number = secs[ai]!.number;
      if (!Object.hasOwn(d.before as Rec, 'number') && restored.number === undefined) delete restored.number;
      secs[ai] = restored;
      if (bi >= 0) secs.splice(secs.findIndex((x) => x.id === d.bId), 1);
      return true;
    },
  });
}

/** 1.0's chopMerge: the section with the one after it. */
export function chopMerge(env: ChopEnv, id: string): ChopDone | null {
  if (refusedArriving(env)) return null;
  const { c, t, ydoc } = env;
  const L = live(c, ydoc);
  c.setState(L.state);
  const a = stateSection(c, id);
  if (!a || c.api.chopMergeWhy(a)) return null;
  const all = c.getState().sections;
  const b = all[all.indexOf(a) + 1]!;
  const an = c.api.chopName(a), bn = c.api.chopName(b);
  const plan = c.api.chopMergePlan(a, b);
  const sigOf = (x: Rec | undefined) => c.api.chopSig(x);
  return chopRun(env, {
    op: 'merge', a: an, b: bn,
    apply(secs) {
      const i = secs.findIndex((x) => x.id === id);
      const A = secs[i], B = secs[i + 1];
      if (!A || !B || B.id !== b.id) return null;
      const d: Rec & { activeId: string | null } = { aBefore: clone(A), bSec: clone(B), aId: A.id, activeId: env.activeId === B.id ? String(A.id) : env.activeId };
      // the second chapter's notes join the first's, re-anchored in the joined text (revision/model.ts)
      setChapterNotes(A, mergeChapterNotes(String(A.content || ''), String(B.content || ''), String(plan.content || ''), A, B, { a: bodyOfId(ydoc, A.id), b: bodyOfId(ydoc, B.id) }));
      A.content = plan.content;
      A.scenes = plan.scenes;
      if (plan.sceneCards && plan.sceneCards.length) A.sceneCards = plan.sceneCards;
      else delete A.sceneCards;
      secs.splice(i + 1, 1);
      return d;
    },
    settle(d, now) {
      d.aSig = sigOf(now.get(d.aId));
    },
    undo(d, secs) {
      const ai = secs.findIndex((x) => x.id === d.aId);
      if (ai < 0) return c.api.chopName(d.aBefore);
      if (sigOf(secs[ai]) !== d.aSig) return c.api.chopName(secs[ai]);
      const restored = clone(d.aBefore as Rec);
      restored.number = secs[ai]!.number;
      if (!Object.hasOwn(d.aBefore as Rec, 'number') && restored.number === undefined) delete restored.number;
      secs[ai] = restored;
      const bSec = d.bSec as Rec;
      if (!secs.some((x) => x.id === bSec.id)) secs.splice(ai + 1, 0, clone(bSec));
      return true;
    },
  });
}

/** 1.0's olMoveTo (BEUK:outline): the board's move through chopRun — a "Before moving …" snapshot, the tier law
 *  (refused across front / body / back: 'tier', 1.0's toast.moveTier), chapters renumbered when numbered in sequence,
 *  and an Undo that puts the section back beside its old neighbours (chopInsertAt). Only the order moves. */
export function chopMove(env: ChopEnv, dragId: string, targetId: string, after: boolean): ChopDone | 'tier' | null {
  const { c, ydoc } = env;
  const L = live(c, ydoc);
  c.setState(L.state);
  const all = c.getState().sections as Rec[];
  const from = all.findIndex((s) => s.id === dragId), to = all.findIndex((s) => s.id === targetId);
  if (from < 0 || to < 0 || from === to) return null;
  if (all[from]!.kind !== all[to]!.kind) return 'tier';
  const ids = all.map((s) => String(s.id));
  const sim = ids.filter((x) => x !== dragId);
  sim.splice(sim.indexOf(targetId) + (after ? 1 : 0), 0, dragId);
  if (sim.join(',') === ids.join(',')) return null;
  const name = c.api.chopName(all[from]);
  return chopRun(env, {
    op: 'move', a: name,
    apply(secs) {
      const i = secs.findIndex((x) => x.id === dragId);
      if (i < 0) return null;
      const anchor = { idx: i, prevId: i > 0 ? secs[i - 1]!.id : null, nextId: secs[i + 1] ? secs[i + 1]!.id : null };
      const s = secs.splice(i, 1)[0]!;
      const at = secs.findIndex((x) => x.id === targetId);
      if (at < 0) {
        secs.splice(i, 0, s);
        return null;
      }
      secs.splice(at + (after ? 1 : 0), 0, s);
      return { id: dragId, anchor, activeId: env.activeId };
    },
    undo(d, secs) {
      const i = secs.findIndex((x) => x.id === d.id);
      if (i < 0) return true;
      const s = secs.splice(i, 1)[0]!;
      // 1.0's chopInsertAt: after its old previous neighbour, else before its old next one, else at its old index
      const a = d.anchor as { idx: number; prevId: unknown; nextId: unknown };
      let at = -1;
      if (a.prevId) { const p = secs.findIndex((x) => x.id === a.prevId); if (p >= 0) at = p + 1; }
      if (at < 0 && a.nextId) { const p = secs.findIndex((x) => x.id === a.nextId); if (p >= 0) at = p; }
      if (at < 0) at = Math.min(Math.max(0, a.idx), secs.length);
      secs.splice(at, 0, s);
      return true;
    },
  });
}

/* ---- Recently removed (Batch 1, V 2026-12-08: "keep until emptied") ----
   A deleted section waits in the book's top-level `removed` list (book format: { section, removedAt, anchor }, 1.0's
   rmNormalize; docs/book-format.md) until the writer restores it or empties the list; no timer, no cap. A section is
   in the book or in the list, never both and never neither: Delete writes the entry in its own transaction, its Undo
   takes it out; Restore takes it out, its Undo puts it back. Nothing that reads the sections sees the list. */

export type RemovedEntry = { id: string; section: Rec & { id: string }; removedAt: string; anchor: { idx: number; prevId: string | null; nextId: string | null } };
const REMOVED = 'removed';
const entryOk = (e: unknown): e is RemovedEntry => isRec(e) && isRec(e.section) && typeof e.section.id === 'string' && e.section.id !== '' && e.id === e.section.id;

/** The list as stored (valid entries only). */
function storedRemoved(ydoc: Y.Doc): RemovedEntry[] {
  const v = getMetaValue(ydoc, REMOVED);
  return Array.isArray(v) ? v.filter(entryOk) : [];
}

/** The list as the writer sees it (1.0's rmReconcile): an entry whose section is in the book again (a History restore,
 *  another tab) is not shown, and one entry per section. */
export function removedList(ydoc: Y.Doc): RemovedEntry[] {
  const inBook = new Set(nowOf(ydoc).ids);
  const seen = new Set<string>();
  return storedRemoved(ydoc).filter((e) => {
    const id = e.section.id;
    if (inBook.has(id) || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

/** Write the list. It is a keyed list (each entry's id is its section's): only the entries this write adds or drops
 *  change, so another tab's delete or restore at the same moment stands (values.ts). It is never removed as a whole (an
 *  empty list exports as absent, model.ts). Call inside a transaction. */
function writeRemoved(ydoc: Y.Doc, list: RemovedEntry[]): void {
  if (!list.length && getMetaValue(ydoc, REMOVED) === undefined) return;
  setMetaValue(ydoc, REMOVED, list);
}

/** Empty Recently removed, for good (the caller asks first): the entries the writer was shown (`ids`), so one another
 *  tab removed while the dialog stood open stays. The book's sections are untouched. */
export function emptyRemoved(ydoc: Y.Doc, ids?: readonly string[]): void {
  const gone = ids ? new Set(ids) : null;
  ydoc.transact(() => writeRemoved(ydoc, gone ? storedRemoved(ydoc).filter((e) => !gone.has(e.id)) : []));
}

/** Where a restored section goes (1.0's chopInsertAt): after the section that preceded it, else before the one that
 *  followed it, else at the end of its own group (front, body, back). */
function restoreAt(secs: Rec[], e: RemovedEntry): number {
  const a = e.anchor;
  if (a.prevId) { const p = secs.findIndex((x) => x.id === a.prevId); if (p >= 0) return p + 1; }
  if (a.nextId) { const p = secs.findIndex((x) => x.id === a.nextId); if (p >= 0) return p; }
  const tier = (s: Rec) => ['front', 'body', 'back'].indexOf(String(s.kind || 'body'));
  const mine = tier(e.section);
  for (let i = secs.length - 1; i >= 0; i--) if (tier(secs[i]!) <= mine) return i + 1; // after the last of its group or an earlier one
  return 0;
}

/** Restore a section from Recently removed: a chapter operation (snapshot "Before restoring …", renumbering, its own
 *  Undo, which puts it back in the list as it then stands). Null when it is not in the list. */
export function chopRestore(env: ChopEnv, id: string): ChopDone | null {
  if (refusedArriving(env)) return null;
  const entry = removedList(env.ydoc).find((e) => e.section.id === id);
  if (!entry) return null;
  env.c.setState(live(env.c, env.ydoc).state);
  const name = env.c.api.chopName(entry.section);
  return chopRun(env, {
    op: 'restore', a: name,
    apply(secs) {
      if (secs.some((x) => x.id === id)) return null;
      secs.splice(restoreAt(secs, entry), 0, clone(entry.section));
      return { entry: clone(entry), at: storedRemoved(env.ydoc).findIndex((e) => e.section.id === id), activeId: id };
    },
    extra() {
      writeRemoved(env.ydoc, storedRemoved(env.ydoc).filter((e) => e.section.id !== id));
    },
    undo(d, secs, w) {
      const i = secs.findIndex((x) => x.id === id);
      if (i < 0) return name; // gone from the book again since (deleted, merged): refused, as an edited section is
      // as it stands now: an edit made since the restore goes back into the list with it. A copy (BEUK:suggest, Task 6
      // fix round 1): its records sealed against the book (revision/seal.ts), as Undo data is (sealUndoCopies); the
      // section comes back from the list with a body written anew, which holds no anchor entry
      d.back = (sealBook(w.ydoc, { sections: [clone(secs[i]!)] }).sections as Rec[])[0];
      secs.splice(i, 1);
      return true;
    },
    undoExtra(d, ydoc) {
      const e = { ...(d.entry as RemovedEntry), section: (d.back ?? (d.entry as RemovedEntry).section) as RemovedEntry['section'] };
      const list = storedRemoved(ydoc).filter((x) => x.section.id !== id);
      list.splice(Math.max(0, Math.min(Number(d.at), list.length)), 0, e);
      writeRemoved(ydoc, list);
    },
  });
}

/** The toast text and icon of a finished operation (1.0's spec.msg / spec.icon). */
export function chopMessage(rec: ChopRec, t: T): string {
  const ch = rec.snap.chop!;
  if (rec.op === 'delete') return t('rm.deletedKept', { name: ch.a });
  if (rec.op === 'restore') return t('rm.restored', { name: ch.a });
  if (rec.op === 'duplicate') return t('chop.duplicated', { name: ch.a });
  if (rec.op === 'split') return t('chop.splitDone', { name: ch.a });
  if (rec.op === 'move') return t('ol.moved', { name: ch.a });
  return t('chop.merged', { a: ch.a, b: ch.b });
}
