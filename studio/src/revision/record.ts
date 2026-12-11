import type { Node as PMNode, Schema } from '@tiptap/pm/model';
import { Fragment, Mark, Slice } from '@tiptap/pm/model';
import { ReplaceStep, Transform } from '@tiptap/pm/transform';
import { deleteAnchors, encodeAnchors, placedRange, readAnchor, writeAnchor, type AnchorEntry } from './anchors';
import { makeEditorialId } from './model';
import {
  applyEdits,
  blockRelOf,
  contextAround,
  endOf,
  occFrom,
  occOf,
  plainBetween,
  placeSuggestion,
  plainIndex,
  relOf,
  sliceFromJSON,
  sliceToJSON,
  type Edit,
  type End,
  type Placed,
  type PlainIndex,
  type YPlace,
} from './suggest';

/* BEUK:suggest — making and growing suggestions from the editor's own changes (plugin.ts stops the change and hands
   its edits here). The merge rules (the design left them to the builder; docs/ENGINEERING.md, "Suggest mode"):
   - one insertion (typing, a paste, Enter's "\n") at either end of the suggestion this editor made or grew last, by
     this author, still placed, goes onto the end of that suggestion's words (typed after a deletion it makes the
     deletion a replacement, as typing after Backspace does in Write mode);
   - one deletion next to (or overlapping) that suggestion widens its range; one wholly inside a pending deletion
     changes nothing;
   - Backspace straight after a pending insertion takes its last character back (shrink), never the writer's own;
   - anything else is a new suggestion per edit (a drag-move: a deletion and an insertion, each its own).
   Every merge is checked: the merged suggestion, applied alone, must give exactly what applying the two would. When it
   does not, the edit is its own suggestion. */

type Rec = Record<string, unknown>;

/** Where the suggestions live: the section's raw records (model.ts readRawRevisions / writeRawRevisions). */
export type SuggestStore = {
  author: string;
  read: () => Rec[];
  write: (fn: (list: Rec[]) => Rec[]) => void;
};

/** The suggestion this editor made or grew last, as placed in the document it was made against. */
export type LastSuggestion = { id: string; from: number; to: number };

export type RecordResult = { id: string; caret: number } | null;

const now = () => new Date().toISOString();

/** The marks typing over [from, to] of `doc` gives the typed words (ProseMirror's insertText: the marks shared
 *  across the range, or the marks at a point), as JSON (BEUK:suggest re-check 7, M1). */
function typedMarks(doc: PMNode, from: number, to: number): unknown[] {
  try {
    const $f = doc.resolve(from);
    const ms = from === to ? $f.marks() : $f.marksAcross(doc.resolve(to));
    return (ms ?? []).map((m) => m.toJSON());
  } catch {
    return [];
  }
}

/** `slice`, the words a suggestion puts at [from, to] of `doc`, as typing them there now would give them (re-check 7,
 *  M1): the marks the replaced words carry now and did not carry when the suggestion was made (`r.marks`) are added
 *  to its words, and the ones they carried then and no longer carry are taken off. So a word made bold after the
 *  suggestion was made is replaced by bold words, as Write mode does. A record without `marks` (made before it was
 *  kept) is applied as it was made. */
export function restyled(doc: PMNode, from: number, to: number, slice: Slice, r: Record<string, unknown>): Slice {
  if (!Array.isArray(r.marks) || !slice.content.size) return slice;
  const schema = doc.type.schema;
  const read = (js: unknown[]): Mark[] => {
    const out: Mark[] = [];
    for (const j of js) {
      try {
        out.push(schema.markFromJSON(j as never));
      } catch {
        return [];
      }
    }
    return out;
  };
  const was = read(r.marks as unknown[]);
  const now = read(typedMarks(doc, from, to));
  const added = now.filter((m) => !m.isInSet(was));
  const removed = was.filter((m) => !m.isInSet(now));
  if (!added.length && !removed.length) return slice;
  const fix = (f: Fragment, parent: PMNode['type'] | null): Fragment => {
    const kids: PMNode[] = [];
    f.forEach((n) => {
      if (!n.isInline) {
        kids.push(n.copy(fix(n.content, n.type)));
        return;
      }
      let ms = n.marks;
      for (const m of removed) ms = m.removeFromSet(ms);
      for (const m of added) if (!parent || parent.allowsMarkType(m.type)) ms = m.addToSet(ms);
      kids.push(n.mark(ms));
    });
    return Fragment.from(kids);
  };
  let top: PMNode['type'] | null = null;
  try {
    top = doc.resolve(from).parent.type;
  } catch {
    top = null;
  }
  return new Slice(fix(slice.content, slice.content.firstChild?.isInline ? top : null), slice.openStart, slice.openEnd);
}

/** `[from, to]` of `doc` as an anchor entry with `rev` (anchors.ts encodeAnchors); detached when it cannot be encoded. */
function entryAt(place: YPlace, doc: PMNode, from: number, to: number, rev: number): AnchorEntry {
  const enc = encodeAnchors(place, doc, from, to);
  return enc ? { ...enc, rev } : { detached: true, rev };
}

/** A new record for `e` in `doc`: the spine half (`rev` 1, `place: 'anchors'`; no spine positions, design "Where things
 *  live") and its anchor entry for the chapter's body, rev 1. */
function newRecord(doc: PMNode, place: YPlace, e: Edit, author: string): { rec: Rec; anchor: AnchorEntry } {
  const t = now();
  const deleted = plainBetween(doc, e.from, e.to);
  const context = contextAround(doc, e.from, e.to);
  return {
    rec: {
      id: makeEditorialId('sug'),
      author,
      createdAt: t,
      updatedAt: t,
      rev: 1,
      place: 'anchors',
      slice: sliceToJSON(e.slice),
      deleted,
      context,
      occ: occOf(doc, { deleted, context }, e),
      marks: typedMarks(doc, e.from, e.to),
    },
    anchor: entryAt(place, doc, e.from, e.to, 1),
  };
}

/** `r`'s two ends as its relative positions give them in `doc` (suggest.ts endOf). */
function endsOf(place: YPlace, doc: PMNode, r: Rec): { from: End; to: End } {
  const b = Array.isArray(r.blocks) ? (r.blocks as unknown[]) : [];
  return {
    from: endOf(place, doc, (r.from ?? null) as never, (b[0] ?? null) as never),
    to: endOf(place, doc, (r.to ?? null) as never, (b[1] ?? null) as never),
  };
}

type Ctx = { before: string; after: string };
const ctxOf = (v: unknown): Ctx | null =>
  typeof v === 'object' && v !== null ? { before: String((v as Rec).before ?? ''), after: String((v as Rec).after ?? '') } : null;

/** Where `ends` hold exactly `deleted` in `doc`: both ends on words still there, the text between them those words. */
function wordsAt(doc: PMNode, ends: { from: End; to: End }, deleted: string): { from: number; to: number } | null {
  const { from, to } = ends;
  if (from?.at !== 'live' || to?.at !== 'live') return null;
  const f = from.pos;
  const t = to.pos;
  return f >= 0 && t >= f && t <= doc.content.size && plainBetween(doc, f, t) === deleted ? { from: f, to: t } : null;
}

/** Whether the words at `at` stand in their whole context `ctx`: the CONTEXT_CHARS characters either side read now
 *  (cut short by the chapter's start or end, as when it was stored) are the stored ones, exactly (re-check 8). */
function inContext(doc: PMNode, at: { from: number; to: number }, ctx: Ctx): boolean {
  const c = contextAround(doc, at.from, at.to);
  return c.before === ctx.before && c.after === ctx.after;
}

/* BEUK:suggest, re-check 8 — the records whose new context this tab owes. When this tab's own editor follows a
   record's words (its mapping, through its own edits) to where its positions say they are, but the text around them
   changed (typing nearby), the new context is written after a pause (plugin.ts), not at each key. Meanwhile this tab
   alone still places the record there: the words its own mapping followed, at positions it saw agree. Per body doc
   (one chapter's words); keyed by the record's id, holding its positions as they were when this tab saw them agree. */
const owedByDoc = new WeakMap<object, Map<string, string>>();
function owedOf(place: YPlace): Map<string, string> {
  let m = owedByDoc.get(place.ydoc);
  if (!m) owedByDoc.set(place.ydoc, (m = new Map()));
  return m;
}
const posKey = (r: Rec): string => JSON.stringify([r.from ?? null, r.to ?? null]);
/** This tab vouches for the records `ids` as they stand now (plugin.ts: ones it made while an IME composed, whose
 *  context held the interim letters its own undo then took back): their context is owed, as above. */
export function oweContexts(place: YPlace, store: SuggestStore, ids: ReadonlySet<string>): void {
  const owed = owedOf(place);
  for (const r of store.read()) if (typeof r.id === 'string' && ids.has(r.id) && r.detached !== true) owed.set(r.id, posKey(r));
}
/** The records whose new context this tab still owes for this chapter (plugin.ts writes them after the pause). */
export function contextsOwed(place: YPlace): ReadonlySet<string> {
  return new Set(owedOf(place).keys());
}

/** `r`'s range and slice where it is drawn or accepted in `doc` (null: not, now): only through its anchors and its own
 *  words (anchors.ts placedRange, the one gate; design "Draw and Accept"). Never a search: a record flagged for its
 *  first placing is placed by resolveRecords, once, which writes its anchors. */
export function placedEdit(doc: PMNode, schema: Schema, place: YPlace, r: Rec): (Edit & Placed) | null {
  const at = placedRange(place, doc, place.ydoc, r);
  if (!at) return null;
  const slice = sliceFromJSON(schema, (r.slice ?? null) as never);
  return slice ? { ...at, rescued: false, slice } : null;
}

/** A record's earlier positions, newest first (`was`; one object in a build of 2026-12-11): each time its words are
 *  followed to new positions, or its context is written anew, the ones it leaves are put first (with the context they
 *  had, since re-check 8), at most WAS_KEPT. An undo (of one change or of several at once) brings back the words and
 *  the context one of them names, and it is followed back there. */
export const WAS_KEPT = 8;
type PosSet = { from: unknown; to: unknown; blocks: unknown; context?: unknown };
export function wasOf(r: Rec): PosSet[] {
  const w = r.was;
  const list = Array.isArray(w) ? w : w && typeof w === 'object' ? [w] : [];
  return list.filter((x): x is PosSet => !!x && typeof x === 'object').slice(0, WAS_KEPT);
}

/** What a record's positions say now:
 *  - `live`: they hold its words in their whole stored context (re-check 8); or, `search` false, this editor's own
 *    mapping followed its words there (`hint`: drawn by this editor's own mapping);
 *  - `refresh`: they hold its words where this editor's own mapping followed them, but the text around changed (typing
 *    nearby): its new context is to be written (now, or after the pause: resolveRecords `refresh`);
 *  - `follow`: its own words followed to where they stand now: through this editor's own edit (`hint`; and, re-check
 *    8, whenever that mapping and the positions disagree, the mapping wins: the Yjs binding writes a changed paragraph
 *    as its own text difference and can leave the positions under other words), or back to earlier positions, `was[i]`,
 *    when an undo brought those words and that context back;
 *  - `move`: they were lost, and the search found its words once;
 *  - `pending` (re-check 8): they hold its words, but not in their stored context, and nothing here followed them:
 *    not drawn, not accepted, not detached; it waits for the tab whose editor followed them to write the new context
 *    (a copy taken meanwhile, `seal`, detaches it);
 *  - `detach`: lost and not found, or they hold other words.
 *  Null: nothing to decide (detached already, a record that does not read, a loss left to the tab that made it).
 *  `search` false: drawn or not only (never `follow`, `move`, `pending` or `detach`). */
export type Resolution =
  | { k: 'live' | 'move' | 'refresh'; at: Edit & Placed }
  | { k: 'follow'; at: Edit & Placed; was: number | null }
  | { k: 'detach' }
  | { k: 'pending' }
  | null;
export type ResolveOpts = {
  /** This editor's own edit deleted the words and could not follow them (plugin.ts `cut`, re-check 7): detached,
   *  whatever its positions read now. */
  cut?: boolean;
  /** Where this editor's own mapping took the record's words through its local edits since they were placed (the
   *  drawn ones, and the ones an edit here touched without deleting their words). */
  hint?: { from: number; to: number } | null;
  /** Whether a lost record is decided here (searched, or detached). False: the loss came from another tab, which
   *  decides it and writes the outcome. Always decided anyway: positions this copy never held (searched), and words
   *  deleted inside a block still there in a record never followed (detached: rule 1 of re-check 5). */
  decide?: boolean;
  /** A copy of the book is about to leave this doc (re-check 5): a held record that does not stand on its own words
   *  in their context is detached here, never searched for; positions never held are left to the copy's own search. */
  seal?: boolean;
};
export function resolveOne(doc: PMNode, schema: Schema, place: YPlace, r: Rec, index?: () => PlainIndex, search = true, opts: ResolveOpts = {}): Resolution {
  if (r.detached === true || typeof r.deleted !== 'string') return null;
  const ctx = ctxOf(r.context);
  if (!ctx) return null;
  if (opts.cut && search && !opts.seal) return { k: 'detach' };
  const slice = sliceFromJSON(schema, (r.slice ?? null) as never);
  if (!slice) return null;
  // Task 4: a record placed by its anchors (or one whose anchor entry is here) stands where they put its own words, or
  // nowhere: its spine positions, if any, are never read, and it is never searched for (a carry reads its place here)
  if (r.place === 'anchors' || readAnchor(place.ydoc, String(r.id))) {
    const at = placedRange(place, doc, place.ydoc, r);
    return at ? { k: 'live', at: { ...at, rescued: false, slice } } : null;
  }
  const rec = { deleted: r.deleted, context: ctx, occ: occFrom(r.occ) };
  const ends = endsOf(place, doc, r);
  const at = wordsAt(doc, ends, r.deleted);
  // its own words, followed by this editor's mapping: never a search, so a copy anywhere never takes it (re-check 4,
  // the paragraph join); and where the positions say otherwise, the mapping wins (re-check 8)
  const h = opts.seal ? null : opts.hint;
  if (h && h.from >= 0 && h.to >= h.from && h.to <= doc.content.size && plainBetween(doc, h.from, h.to) === r.deleted) {
    const here = { from: h.from, to: h.to, rescued: false, slice };
    if (at && at.from === h.from && at.to === h.to) return { k: inContext(doc, at, ctx) ? 'live' : 'refresh', at: here };
    return search ? { k: 'follow', at: here, was: null } : { k: 'live', at: here };
  }
  if (at) {
    const here = { ...at, rescued: false, slice };
    if (inContext(doc, at, ctx)) return { k: 'live', at: here };
    // this tab saw these positions agree with its own mapping, and owes the new context
    if (owedOf(place).get(String(r.id)) === posKey(r)) return { k: 'refresh', at: here };
  }
  if (!search) return null;
  const was = wasOf(r);
  for (let i = 0; i < was.length; i++) {
    const back = wordsAt(doc, endsOf(place, doc, was[i] as Rec), r.deleted);
    if (back && inContext(doc, back, ctxOf(was[i]!.context) ?? ctx)) return { k: 'follow', at: { ...back, rescued: false, slice }, was: i };
  }
  // its words where its positions say, the text around them not what it was, and nothing here followed them: it waits
  // (another tab's edit, its new context not here yet; or a writer no editor follows). Never searched for, never
  // detached here; a copy taken now cannot check it, so the seal detaches it
  if (at) return opts.seal ? { k: 'detach' } : { k: 'pending' };
  const neverHeld = ends.from?.at === 'foreign' || ends.to?.at === 'foreign';
  if (neverHeld) {
    if (opts.seal) return null; // the copy's own first placing searches for it
  } else if (opts.seal) {
    return { k: 'detach' };
  } else if (ends.from?.at === 'gone' || ends.to?.at === 'gone' || (ends.from?.at === 'live' && ends.to?.at === 'live')) {
    // its own words deleted where they stood, in a paragraph still there (a rewrite, by the editor or straight into Yjs
    // by Find & Replace, Rename, a placement: Yjs keeps the ends and the words between them differ, or the ends
    // themselves are deleted): detached by whichever tab sees it, at once, never searched (re-check 5, rule 1). A join
    // never does this (it deletes the joined paragraph). An undo of a join in another tab does, to a record that tab
    // followed: such a record (one with `was`) is left to that tab, which follows it back; a copy taken meanwhile is
    // sealed
    if (!was.length) return { k: 'detach' };
    if (opts.decide === false) return null;
  } else if (opts.decide === false) return null;
  const p = placeSuggestion(doc, rec, ends, index, true);
  if (p) return { k: 'move', at: { ...p, slice } };
  return { k: 'detach' };
}

/** BEUK:suggest, anchors ride with the text (Task 4) — the first placing, the one search left. For each record of `ids`
 *  (null: all) flagged for it (`place` not 'anchors': written before `place` was, by an older build, or carried,
 *  restored or copied) that has no anchor entry in the chapter's body and is not detached: placed by the unique rule
 *  (suggest.ts placeSuggestion with no positions: its words with their whole context, recorded once and standing once
 *  now), never by its spine positions (Review Focus 3: an older build's tab has no ride, so they may sit on other
 *  words). Its anchor entry is written (detached when not found: never a guess) with its `rev` (1 when it has none),
 *  then its spine record's `place: 'anchors'` and `rev`. Two tabs doing it at once write the same answer (one place
 *  only). `seal`: the copy's seal, below (Task 6 moves it onto the copy). Returns how many records were written. */
export function resolveRecords(doc: PMNode, schema: Schema, place: YPlace, store: SuggestStore, ids: ReadonlySet<string> | null = null, opts: { seal?: boolean } = {}): number {
  if (opts.seal) return sealRecords(doc, schema, place, store, ids);
  const body = place.ydoc;
  let index: PlainIndex | null = null;
  const idx = () => (index ??= plainIndex(doc));
  const entries = new Map<string, AnchorEntry>();
  const out = new Map<string, Rec>();
  for (const r of store.read()) {
    if (typeof r.id !== 'string' || (ids && !ids.has(r.id))) continue;
    if (r.detached === true || r.place === 'anchors' || readAnchor(body, r.id) || typeof r.deleted !== 'string') continue;
    const ctx = ctxOf(r.context);
    if (!ctx || !sliceFromJSON(schema, (r.slice ?? null) as never)) continue;
    const rev = typeof r.rev === 'number' ? r.rev : 1;
    const p = placeSuggestion(doc, { deleted: r.deleted, context: ctx, occ: occFrom(r.occ) }, null, idx);
    entries.set(r.id, p ? entryAt(place, doc, p.from, p.to, rev) : { detached: true, rev });
    out.set(r.id, { place: 'anchors', rev });
  }
  if (!out.size) return 0;
  body.transact(() => {
    for (const [id, e] of entries) writeAnchor(body, id, e);
  });
  store.write((cur) => cur.map((x) => (typeof x.id === 'string' && out.has(x.id) && x.place !== 'anchors' && x.detached !== true ? { ...x, ...out.get(x.id)! } : x)));
  return out.size;
}

/** BEUK:suggest, re-checks 3 to 5 and 8 — the seal (seal.ts; Task 6 moves it onto the copy). For each record
 *  of `ids` (null: all) that is not detached:
 *  - its own words followed (`hints`: this editor's mapping, when it disagrees with the positions or a change here
 *    touched them; or one of its earlier positions, `was`, live again with its words and context after an undo): its
 *    new positions and context are written, and the ones it leaves go first in its `was`;
 *  - its words where this editor's mapping and its positions agree, the text around them changed: its new context
 *    (and `occ`) is written, the old one first in its `was`; `refresh: 'defer'` only notes it as owed (plugin.ts
 *    writes it after a pause in typing);
 *  - else, when its positions lost its words and this tab decides it (`decide`; see resolveOne for what is always
 *    decided): found by the search (unique when recorded, unique now): its new positions are written; not found, or
 *    its positions hold other words: `detached: true` is written. Nothing un-detaches a record. `seal`: no search,
 *    held and not standing on its words in their context is detached.
 *  Each outcome is a write of only those fields of the record's own entry (notes.ts), so two tabs meeting merge
 *  field by field: a re-anchor never writes `detached`, a detach writes only `detached`, and a record with both reads
 *  as detached everywhere (detached wins). A re-anchor is written only onto a record whose positions are still the
 *  ones it was decided from. Returns how many records were written. */
function sealRecords(doc: PMNode, schema: Schema, place: YPlace, store: SuggestStore, ids: ReadonlySet<string> | null): number {
  const opts: { hints?: ReadonlyMap<string, { from: number; to: number }>; decide?: (id: string) => boolean; seal: true; cut?: ReadonlySet<string>; refresh?: 'defer' } = { seal: true };
  const list = store.read();
  let index: PlainIndex | null = null;
  const idx = () => (index ??= plainIndex(doc));
  const owed = owedOf(place);
  const out = new Map<string, Rec>();
  const from0 = new Map<string, string>();
  for (const r of list) {
    if (typeof r.id !== 'string' || (ids && !ids.has(r.id))) continue;
    const res = resolveOne(doc, schema, place, r, idx, true, {
      hint: opts.seal ? null : (opts.hints?.get(r.id) ?? null),
      decide: opts.decide ? opts.decide(r.id) : true,
      seal: opts.seal === true,
      cut: opts.cut?.has(r.id) === true,
    });
    if (!res || res.k === 'live' || res.k === 'pending') {
      owed.delete(r.id);
      continue;
    }
    if (res.k === 'refresh' && opts.refresh === 'defer') {
      owed.set(r.id, posKey(r));
      continue;
    }
    if (res.k === 'detach') {
      out.set(r.id, { detached: true });
      continue;
    }
    const { from, to } = res.at;
    const context = contextAround(doc, from, to);
    const moved: Rec = { context, occ: occOf(doc, { deleted: r.deleted as string, context }, { from, to }, idx()) };
    if (res.k !== 'refresh') {
      const f = relOf(place, from);
      const t = to === from ? f : relOf(place, to);
      if (!f || !t) {
        out.set(r.id, { detached: true }); // no positions can be written here: detached, never searched again
        continue;
      }
      moved.from = f;
      moved.to = t;
      moved.blocks = [blockRelOf(place, doc, from), blockRelOf(place, doc, to)];
    }
    if (res.k === 'follow' || res.k === 'refresh') {
      const skip = res.k === 'follow' ? res.was : null;
      const left: PosSet = { from: r.from ?? null, to: r.to ?? null, blocks: r.blocks ?? null, context: r.context ?? null };
      moved.was = [left, ...wasOf(r).filter((_, i) => i !== skip)].slice(0, WAS_KEPT);
    }
    out.set(r.id, moved);
    from0.set(r.id, posKey(r));
  }
  for (const id of out.keys()) owed.delete(id);
  if (!out.size) return 0;
  // each change is made to the record as stored at the write (another tab's fields kept), and only its own fields; a
  // re-anchor or a new context only while its positions are the ones it was decided from
  store.write((cur) =>
    cur.map((x) => {
      if (typeof x.id !== 'string' || !out.has(x.id) || x.detached === true) return x;
      const o = out.get(x.id)!;
      if (o.detached !== true && posKey(x) !== from0.get(x.id)) return x;
      return { ...x, ...o };
    }),
  );
  return out.size;
}

/** The record `r` (placed at [from, to] in `doc`) with its words now `slice` and its range [nf, nt]. Its `rev` goes up
 *  by one on both halves (design, "Where things live"): its anchor entry for [nf, nt] is written here, with the new
 *  `rev`, and the spine record returned carries it. */
function grown(doc: PMNode, place: YPlace, r: Rec, at: { from: number; to: number }, nf: number, nt: number, slice: Slice): Rec {
  const rev = (typeof r.rev === 'number' ? r.rev : 1) + 1;
  const out: Rec = { ...r, updatedAt: now(), slice: sliceToJSON(slice), rev };
  writeAnchor(place.ydoc, String(r.id), entryAt(place, doc, nf, nt, rev));
  if (nf !== at.from || nt !== at.to) {
    const deleted = plainBetween(doc, nf, nt);
    const context = contextAround(doc, nf, nt);
    out.deleted = deleted;
    out.context = context;
    out.occ = occOf(doc, { deleted, context }, { from: nf, to: nt });
    out.marks = typedMarks(doc, nf, nt);
  }
  return out;
}

/** `doc` with `edits` applied (null when one does not apply). */
function applied(doc: PMNode, edits: Edit[]): PMNode | null {
  try {
    const t = new Transform(doc);
    return applyEdits(t, edits).length === edits.length ? t.doc : null;
  } catch {
    return null;
  }
}

const same = (a: PMNode | null, b: PMNode | null): boolean => !!a && !!b && a.eq(b);

/** `s`'s words with `add` put on their end (s replaces [from, to] of doc). Null when the result is not exactly the two
 *  applied one after the other. */
function append(doc: PMNode, s: Edit, add: Slice, at: number): Slice | null {
  try {
    const st1 = new ReplaceStep(s.from, s.to, s.slice);
    const r1 = st1.apply(doc);
    if (!r1.doc) return null;
    const end = st1.getMap().map(s.to, 1);
    const st2 = new ReplaceStep(end, end, typedOn(add, doc.resolve(at).marks(), r1.doc.resolve(end).marks()));
    const r2 = st2.apply(r1.doc);
    if (!r2.doc) return null;
    const end2 = st2.getMap().map(end, 1);
    const merged = r2.doc.slice(s.from, end2);
    return doc.replace(s.from, s.to, merged).eq(r2.doc) ? merged : null;
  } catch {
    return null;
  }
}

/** Typed text takes the marks at the caret (ProseMirror's insertText). The editor's caret is in the writer's words,
 *  where Write mode's caret would be after the suggestion's own words: text typed there, marked as the real caret's
 *  place is (`real`), is marked as the place after the suggestion's words is (`virtual`) — what typing it in Write mode
 *  gives. Anything else (a paste, a drop: its own marks) is kept as it is. */
function typedOn(add: Slice, real: readonly Mark[], virtual: readonly Mark[]): Slice {
  if (add.openStart !== 0 || add.openEnd !== 0 || !add.content.childCount) return add;
  let typed = true;
  add.content.forEach((n) => {
    if (!n.isText || !Mark.sameSet(n.marks, real)) typed = false;
  });
  if (!typed || Mark.sameSet(real, virtual)) return add;
  const kids: PMNode[] = [];
  add.content.forEach((n) => void kids.push(n.mark(virtual)));
  return new Slice(Fragment.from(kids), 0, 0);
}

/** `s`'s words less their last character (or picture, or block break). Null when there is nothing to take back or the
 *  result does not check. */
export function shrink(doc: PMNode, s: Edit): Slice | null {
  if (s.slice.size === 0) return null;
  try {
    const st1 = new ReplaceStep(s.from, s.to, s.slice);
    const r1 = st1.apply(doc);
    if (!r1.doc) return null;
    const v = r1.doc;
    const end = st1.getMap().map(s.to, 1);
    if (end <= s.from) return null;
    const $e = v.resolve(end);
    const before = $e.nodeBefore;
    let cut: number;
    if (before?.isText) {
      const t = before.text!;
      const last = t.charCodeAt(t.length - 1);
      cut = last >= 0xdc00 && last <= 0xdfff && t.length > 1 ? 2 : 1;
    } else if (before) cut = before.nodeSize;
    else cut = 2; // at a block's start: the break before it (a join)
    const from = end - cut;
    if (from < s.from) return null;
    const st2 = new ReplaceStep(from, end, Slice.empty);
    const r2 = st2.apply(v);
    if (!r2.doc) return null;
    const end2 = st2.getMap().map(end, -1);
    const merged = r2.doc.slice(s.from, end2);
    return doc.replace(s.from, s.to, merged).eq(r2.doc) ? merged : null;
  } catch {
    return null;
  }
}

/** Record `edits` (positions in `doc`) as suggestions in `store`, merging per the rules above. `backward`: the edit was
 *  a deletion toward the caret's start (Backspace), so the caret goes to its start. Returns the suggestion made or grown
 *  and where the caret goes (null when nothing was written). */
export function recordEdits(
  doc: PMNode,
  schema: Schema,
  place: YPlace,
  store: SuggestStore,
  edits: Edit[],
  last: LastSuggestion | null,
  backward: boolean,
): RecordResult {
  if (!edits.length) return null;
  const list = store.read();
  if (edits.length === 1) {
    const e = edits[0]!;
    const merged = last ? mergeInto(doc, schema, place, store, list, last, e, backward) : null;
    if (merged) return merged;
  }
  const made = edits.map((e) => newRecord(doc, place, e, store.author));
  // the anchors into the chapter's body (one update), then the records into the spine: another tab that has the
  // record before its anchors lists it unplaced until they arrive (never searched: `place` is 'anchors')
  place.ydoc.transact(() => {
    for (const m of made) writeAnchor(place.ydoc, String(m.rec.id), m.anchor);
  });
  store.write((cur) => [...cur, ...made.map((m) => m.rec)]);
  const e = edits[edits.length - 1]!;
  const caret = e.slice.size > 0 ? e.to : backward ? e.from : e.to;
  return { id: String(made[made.length - 1]!.rec.id), caret };
}

function mergeInto(
  doc: PMNode,
  schema: Schema,
  place: YPlace,
  store: SuggestStore,
  list: Rec[],
  last: LastSuggestion,
  e: Edit,
  backward: boolean,
): RecordResult {
  const r = list.find((x) => x.id === last.id);
  if (!r || r.author !== store.author || r.detached === true) return null;
  const at = placedEdit(doc, schema, place, r);
  // where Yjs and the rescue put it must be where this editor last saw it (else it moved: a new suggestion is safer)
  if (!at || at.from !== last.from || at.to !== last.to) return null;
  const write = (next: Rec | null) =>
    store.write((cur) => (next ? cur.map((x) => (x.id === r.id ? next : x)) : cur.filter((x) => x.id !== r.id)));

  // an insertion at either end: onto the end of its words
  if (e.from === e.to && e.slice.size > 0 && (e.from === at.to || e.from === at.from)) {
    // at the start of a replacement whose words are already written, the insertion would go before those words: its
    // own suggestion. At the start of a pending deletion (after Backspace) or its end (after Delete) it is what typing
    // there after deleting is in Write mode: the range's replacement.
    if (e.from === at.from && at.from !== at.to && at.slice.size > 0) return null;
    const slice = append(doc, at, e.slice, e.from);
    if (!slice) return null;
    write(grown(doc, place, r, at, at.from, at.to, slice));
    return { id: String(r.id), caret: at.to };
  }

  // a deletion next to it, or overlapping it: one wider range, its words kept
  if (e.slice.size === 0 && e.to > e.from) {
    if (e.from >= at.from && e.to <= at.to) return { id: String(r.id), caret: backward ? at.from : at.to };
    const touches = e.to >= at.from && e.from <= at.to;
    if (!touches) return null;
    const nf = Math.min(e.from, at.from);
    const nt = Math.max(e.to, at.to);
    // only when the wider range does what the two do (an overlap has no "two": the struck words simply widen)
    const overlap = e.to > at.from && e.from < at.to;
    if (!overlap) {
      const both = applied(doc, [{ from: at.from, to: at.to, slice: at.slice }, e]);
      const one = applied(doc, [{ from: nf, to: nt, slice: at.slice }]);
      if (!same(both, one)) return null;
    }
    write(grown(doc, place, r, at, nf, nt, at.slice));
    return { id: String(r.id), caret: backward ? nf : nt };
  }
  return null;
}

/** Backspace with the caret straight after the suggestion this editor made last (its words drawn just before the
 *  caret): take back its last character. Returns the caret, or null when this is not that case (the writer's own
 *  character is then suggested for deletion as usual). */
export function shrinkLast(doc: PMNode, schema: Schema, place: YPlace, store: SuggestStore, last: LastSuggestion | null, caret: number): RecordResult {
  // BEUK:suggest, review fix pass I1: any of this writer's own pending insertions the caret is right after (its words
  // are drawn there), not only the latest; the latest first when more than one ends there
  const list = store.read();
  const own = list.filter((x) => x.author === store.author && x.detached !== true);
  if (last) own.sort((a, b) => Number(b.id === last.id) - Number(a.id === last.id));
  let r: Rec | null = null;
  let at: ReturnType<typeof placedEdit> = null;
  for (const x of own) {
    const p = placedEdit(doc, schema, place, x);
    if (!p || p.to !== caret || p.slice.size === 0) continue;
    r = x;
    at = p;
    break;
  }
  if (!r || !at) return null;
  const slice = shrink(doc, at);
  if (!slice) return null;
  if (slice.size === 0 && at.from === at.to) {
    deleteAnchors(place.ydoc, [String(r.id)]); // taken back whole: its anchor entry goes with it
    store.write((cur) => cur.filter((x) => x.id !== r.id));
    return { id: String(r.id), caret: at.from };
  }
  const next = grown(doc, place, r, at, at.from, at.to, slice);
  store.write((cur) => cur.map((x) => (x.id === r.id ? next : x)));
  return { id: String(r.id), caret: at.to };
}
