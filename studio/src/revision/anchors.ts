import type { Node as PMNode } from '@tiptap/pm/model';
import { absolutePositionToRelativePosition } from '@tiptap/y-tiptap';
import * as Y from 'yjs';
import { absOf, plainBetween, type RelPosJSON, type YPlace } from './suggest';

/* BEUK:suggest — a suggestion's anchors ride with the text (design: docs/superpowers/specs/2026-12-11-suggest-anchors-
   ride-with-text-design.md). Each chapter's body doc holds one Y.Map, `suggest-anchors`, keyed by record id: the
   record's two ends as Yjs relative positions (JSON) and a `rev`, or `{detached, rev}` once it cannot be placed. The
   spine record keeps everything else. The writing tab corrects these inside the binding's own transaction (y-tiptap
   3.0.10: _prosemirrorChanged runs in doc.transact(…, ySyncPluginKey)), so an anchor and the text it names reach
   every other tab in the same update (test/revision-suggest-anchors.test.ts, anchors.atomic).
   The map is not the chapter's text: the keystroke rescue (it reads only what changed inside the body fragment) and
   isBodyKnown (the BODY_MADE marker) do not see it. */

export const ANCHORS = 'suggest-anchors';

export type AnchorEntry = { from: RelPosJSON; to: RelPosJSON; rev: number } | { detached: true; rev: number };

/** The body doc's anchor map. */
export function anchorMap(body: Y.Doc): Y.Map<AnchorEntry> {
  return body.getMap<AnchorEntry>(ANCHORS);
}

/** True when `tr` changed nothing but its doc's anchor map: a suggestion's placing, never the chapter's text, so the
    book's output (the Style session, the preview) has nothing to redo. Like notesOnly for the spine's notes. */
export function anchorsOnly(tr: Y.Transaction): boolean {
  if (!tr.changed.size) return false;
  const map = tr.doc.share.get(ANCHORS);
  if (!map) return false;
  for (const t of tr.changed.keys()) {
    let x = t as Y.AbstractType<unknown>;
    while (x._item) x = x._item.parent as Y.AbstractType<unknown>;
    if (x !== map) return false;
  }
  return true;
}

/* ---- A record flagged for its first placing waits for the text it was flagged against (Task 6, fix round 1) ----
   The spine and a chapter's body are two docs: their updates reach another tab in either order. A record a chapter
   operation flags for search (carried in by a join, brought back by a split's Undo) names text that the same
   operation wrote into the body. Searched before that text arrives, it would be searched in the old text, and found
   nowhere (then detached for every tab), or found on other words. So the operation stamps the record with the point
   the body's write reached, `bodyAt` (the writing doc's client id and its clock after that transaction), and the
   first placing runs only on a body whose state holds that point: the update that wrote the text is applied there.
   That is observable in the tab itself, no timer. A copy never carries the stamp (seal.ts). */

/** The body point a record waits for: `{ client, clock }`, or null when it waits for none. */
export type BodyAt = { client: number; clock: number };
export function bodyAtOf(r: Record<string, unknown>): BodyAt | null {
  const b = r.bodyAt as Partial<BodyAt> | undefined;
  return b && typeof b === 'object' && Number.isInteger(b.client) && Number.isInteger(b.clock) ? { client: b.client!, clock: b.clock! } : null;
}
/** The point `body` reached with its own last write (call right after the transaction that wrote the text). */
export function bodyPoint(body: Y.Doc): BodyAt {
  return { client: body.clientID, clock: Y.getState(body.store, body.clientID) };
}
/** A body's own clock counts insertions only (a deletion goes in the delete set), so a write that only cut text would
 *  leave `bodyPoint` where it was, and a tab holding the body from before the cut would read "caught up" before the
 *  cut reached it. Call inside the transaction that writes the text, with the clock read before it: when the
 *  transaction inserted nothing, one entry in a map of its own (never read, never part of the chapter's words) moves
 *  the clock, so the stamp names this update. */
export const BODY_TICK = 'suggest-clock';
export function tickIfDeleteOnly(body: Y.Doc, clockBefore: number): void {
  if (Y.getState(body.store, body.clientID) === clockBefore) body.getMap<number>(BODY_TICK).set('w', clockBefore);
}
/** True when `body` holds the text record `r` was flagged against (or it waits for nothing). */
export function bodyCaughtUp(body: Y.Doc, r: Record<string, unknown>): boolean {
  const at = bodyAtOf(r);
  return !at || Y.getState(body.store, at.client) >= at.clock;
}
/** `r` without its stamp (placed, or leaving in a copy). */
export function withoutBodyAt<T extends Record<string, unknown>>(r: T): T {
  if (!Object.hasOwn(r, 'bodyAt')) return r;
  const { bodyAt: _gone, ...rest } = r;
  return rest as T;
}

/** Record `id`'s anchor entry in `body`, or undefined when it has none. */
export function readAnchor(body: Y.Doc, id: string): AnchorEntry | undefined {
  return anchorMap(body).get(id);
}

/** Plain JSON values equal (key order aside). */
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a as object);
  const kb = Object.keys(b as object);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => Object.hasOwn(b as object, k) && same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/** Set record `id`'s anchor entry. Writes nothing when the entry already holds an equal value (typing beside a
 *  suggestion writes nothing). Opens no transaction of its own inside one already open: the write joins it, and its
 *  origin (the binding's, when called from inside _prosemirrorChanged), so it travels in that transaction's update. */
export function writeAnchor(body: Y.Doc, id: string, e: AnchorEntry): void {
  const m = anchorMap(body);
  if (same(m.get(id), e)) return;
  // Y.Map.set joins the open transaction when there is one (Yjs transact), and opens one only when there is none
  m.set(id, e);
}

/* ---- Encoding on the suggestion's own characters, and resolving ---- */

/** Where the binding puts `pos`, as a Yjs type and an index in it, read back from the binding's own walk
 *  (absolutePositionToRelativePosition, the caret keeper's):
 *  - in a textblock: the Y.XmlText and the character index in it; or, in no Y.XmlText (an empty paragraph: the
 *    writer's own, which the normalising keeps while the selection is in it, or an empty chapter), that textblock's
 *    own Y.XmlElement and the index among its children;
 *  - between blocks (beside a picture or a scene break, which are blocks): the parent's type (the body fragment, or
 *    the Y.XmlElement of the block holding them) and the child index, which must be ProseMirror's own.
 *  Null when the walk lands anywhere else. */
function yIndexOf(place: YPlace, doc: PMNode, pos: number): { type: Y.AbstractType<any>; index: number } | null {
  const $p = doc.resolve(pos);
  const parent = $p.parent;
  try {
    const r = absolutePositionToRelativePosition(pos, place.fragment, place.mapping as never);
    const at = Y.createAbsolutePositionFromRelativePosition(r, place.ydoc);
    if (!at) return null;
    const t = at.type;
    if (parent.isTextblock) {
      if (t instanceof Y.XmlText) return { type: t, index: at.index };
      if (t instanceof Y.XmlElement && t.nodeName === parent.type.name) return { type: t, index: at.index };
      return null;
    }
    const sameParent = $p.depth === 0 ? t === place.fragment : t instanceof Y.XmlElement && t.nodeName === parent.type.name;
    return sameParent && at.index === $p.index() ? { type: t, index: at.index } : null;
  } catch {
    return null;
  }
}

const relJSON = (t: Y.AbstractType<any>, index: number, assoc: number): RelPosJSON =>
  Y.relativePositionToJSON(Y.createRelativePositionFromTypeIndex(t, index, assoc)) as RelPosJSON;

/** [from, to]'s anchors, encoded on the suggestion's own characters (design, "Where things live"), so that typing
 *  next to it moves neither:
 *  - `from`: assoc ≥ 0 on the character at `from`;
 *  - `to`: assoc < 0 on the character before `to` (at a paragraph's start, none before it: that text's start);
 *  - a pure insertion point (`from === to`): both assoc ≥ 0 on the character after it, so letters typed at the point
 *    land before it;
 *  - with no character after (a paragraph's or the chapter's end): the LAST character, assoc < 0. Fail closed: a
 *    split of the paragraph keeps the original Y.XmlText for its first half (y-tiptap 3.0.10), so an anchor on the
 *    text's own end would resolve to the split point; on the last character it is unplaced (deleted with the half that
 *    moved), as it is when that character is deleted. The accepted exception to "letters typed at a point land before
 *    it": letters typed exactly at such an end land after the point, and a range starting there takes them in; the
 *    writing tab's ride (Task 3) re-points it, and any other tab finds its words no longer equal;
 *  - in an empty paragraph: on that paragraph's Y.XmlElement children (its end, assoc ≥ 0);
 *  - between blocks: the same, on the parent's children (blocks): `from` assoc ≥ 0 on the block after it, `to`
 *    assoc < 0 on the block before it, so a block put in right before or after a range stays outside it.
 *  Null when an end cannot be found in the body (out of range, or the binding's walk disagrees with the document). */
export function encodeAnchors(place: YPlace, doc: PMNode, from: number, to: number): { from: RelPosJSON; to: RelPosJSON } | null {
  if (from < 0 || from > to || to > doc.content.size) return null;
  const a = yIndexOf(place, doc, from);
  if (!a) return null;
  const start = (): RelPosJSON =>
    a.type instanceof Y.XmlText && a.index >= a.type.length && a.type.length > 0
      ? relJSON(a.type, a.type.length, -1) // no character after: the last one (fail closed)
      : relJSON(a.type, a.index, 0);
  if (from === to) return { from: start(), to: start() };
  const b = yIndexOf(place, doc, to);
  if (!b) return null;
  return { from: start(), to: relJSON(b.type, b.index, -1) };
}

/** Where an anchor entry's range is in `doc`: null when there is no entry, it is detached, either anchor's character
 *  (or, for one on a type's end, that Y.XmlText or paragraph) is deleted (P7: never the gap; suggest.ts absOf's
 *  check), or its ends come out of order. absOf turns a type-level position back into a ProseMirror one through the
 *  binding (relativePositionToAbsolutePosition: a Y.XmlElement's index is summed over its children's sizes). */
export function resolveAnchors(place: YPlace, doc: PMNode, e: AnchorEntry | undefined): { from: number; to: number } | null {
  if (!e || 'detached' in e) return null;
  const from = absOf(place, e.from);
  const to = absOf(place, e.to);
  if (from === null || to === null || from > to || to > doc.content.size) return null;
  return { from, to };
}

/** Where the record `r` (a spine record: its `id`, `rev` and `deleted`) stands in `doc`, or null. The one gate for
 *  drawing it and for Accept (design, "Draw and Accept"): non-null only when its anchor entry in `body` exists, is not
 *  detached, carries the record's own `rev` (a grow writes both halves; in another tab one half can arrive first: the
 *  suggestion is unplaced for that message, never wrong), resolves, and the text between its anchors is exactly its
 *  deleted words. The words check can refuse, never move: anchors on other text (an older build's tab, which has no
 *  ride; a join that took out the break between its words) are unplaced. A record marked detached on the spine (an
 *  older build's, or a copy's seal) is never placed. */
export function placedRange(place: YPlace, doc: PMNode, body: Y.Doc, r: Record<string, unknown>): { from: number; to: number } | null {
  if (typeof r.id !== 'string' || typeof r.deleted !== 'string' || typeof r.rev !== 'number' || r.detached === true) return null;
  const e = readAnchor(body, r.id);
  if (!e || 'detached' in e || e.rev !== r.rev) return null;
  const at = resolveAnchors(place, doc, e);
  return at && plainBetween(doc, at.from, at.to) === r.deleted ? at : null;
}

/** Remove the anchor entries of `ids` (those present), in one transaction (the open one, when there is one). */
export function deleteAnchors(body: Y.Doc, ids: Iterable<string>): void {
  const m = anchorMap(body);
  const gone = [...ids].filter((id) => m.has(id));
  if (!gone.length) return;
  body.transact(() => {
    for (const id of gone) m.delete(id);
  });
}
