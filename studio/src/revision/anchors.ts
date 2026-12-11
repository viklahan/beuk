import type { Node as PMNode } from '@tiptap/pm/model';
import { absolutePositionToRelativePosition } from '@tiptap/y-tiptap';
import * as Y from 'yjs';
import { absOf, type RelPosJSON, type YPlace } from './suggest';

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

/** The Y.XmlText the binding maps `pos` into, and the character index in it; null when `pos` lies in no Y.XmlText
 *  (between blocks, in an empty paragraph, beside a picture with no text on that side). The binding's own walk finds
 *  it (absolutePositionToRelativePosition, the caret keeper's), read back as its type and index. */
function textIndexOf(place: YPlace, pos: number): { text: Y.XmlText; index: number } | null {
  try {
    const r = absolutePositionToRelativePosition(pos, place.fragment, place.mapping as never);
    const at = Y.createAbsolutePositionFromRelativePosition(r, place.ydoc);
    return at && at.type instanceof Y.XmlText ? { text: at.type, index: at.index } : null;
  } catch {
    return null;
  }
}

const relJSON = (t: Y.XmlText, index: number, assoc: number): RelPosJSON =>
  Y.relativePositionToJSON(Y.createRelativePositionFromTypeIndex(t, index, assoc)) as RelPosJSON;

/** The character after a place, assoc ≥ 0 on it; with none in its text (a paragraph's or the chapter's end, or a
 *  picture next), the end of that Y.XmlText, assoc < 0 (on its last character). */
const onAfter = (x: { text: Y.XmlText; index: number }): RelPosJSON =>
  x.index < x.text.length ? relJSON(x.text, x.index, 0) : relJSON(x.text, x.text.length, -1);

/** [from, to]'s anchors, encoded on the suggestion's own characters (design, "Where things live"), so that typing
 *  next to it moves neither: `from` assoc ≥ 0 on the character at `from`, `to` assoc < 0 on the character before `to`
 *  (at a paragraph's start, none before it: that text's start, assoc < 0). A pure insertion point (`from === to`):
 *  both assoc ≥ 0 on the character after it, so letters typed at the point land before it. Null when either end lies
 *  in no Y.XmlText. */
export function encodeAnchors(place: YPlace, doc: PMNode, from: number, to: number): { from: RelPosJSON; to: RelPosJSON } | null {
  if (from < 0 || from > to || to > doc.content.size) return null;
  const a = textIndexOf(place, from);
  if (!a) return null;
  if (from === to) return { from: onAfter(a), to: onAfter(a) };
  const b = textIndexOf(place, to);
  if (!b) return null;
  return { from: onAfter(a), to: relJSON(b.text, b.index, -1) };
}

/** Where an anchor entry's range is in `doc`: null when there is no entry, it is detached, either anchor's character
 *  is deleted (P7: never the gap; suggest.ts absOf's check), or its ends come out of order. */
export function resolveAnchors(place: YPlace, doc: PMNode, e: AnchorEntry | undefined): { from: number; to: number } | null {
  if (!e || 'detached' in e) return null;
  const from = absOf(place, e.from);
  const to = absOf(place, e.to);
  if (from === null || to === null || from > to || to > doc.content.size) return null;
  return { from, to };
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
