import * as Y from 'yjs';
import type { RelPosJSON } from './suggest';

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

/** Remove the anchor entries of `ids` (those present), in one transaction (the open one, when there is one). */
export function deleteAnchors(body: Y.Doc, ids: Iterable<string>): void {
  const m = anchorMap(body);
  const gone = [...ids].filter((id) => m.has(id));
  if (!gone.length) return;
  body.transact(() => {
    for (const id of gone) m.delete(id);
  });
}
