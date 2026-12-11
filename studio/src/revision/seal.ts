import * as Y from 'yjs';
import { initProseMirrorDoc } from '@tiptap/y-tiptap';
import type { Node as PMNode } from '@tiptap/pm/model';
import { bookSchema } from '@book/editor/index.js';
import { bodyDoc, bodyFragment, isBodyKnown } from '../../../src/book/editor/bodies.js';
import { sectionByKey, sectionKeys, sectionMapHasBody } from '../../../src/book/editor/sections.js';
import { readRawRevisions, writeRawRevisions } from './model';
import { resolveRecords } from './record';
import type { YPlace } from './suggest';

/* BEUK:suggest, re-check 5 — every copy of the book is sealed before it leaves this doc. A copy (a backup, the shelf's
   save, a History snapshot, a chapter carried by a split, merge or duplicate) holds the records with positions that
   name this doc's items, which the copy never holds: its first placing searches the whole chapter for each. A record
   whose words were rewritten here and not yet decided (a writer that changed the body straight in Yjs, or a loss left
   to another tab) would then be searched for there, and an identical copy of its words would be the one match. So,
   before the copy is taken: every record this doc's positions name (held) that does not stand on its own words, now
   or through its `was`, is written `detached: true`. No search runs here. Positions this doc never held (a record
   opened from another copy, not placed yet) are left to the search, which they get anyway. */

/** Seal the records of every section of `spine` (or only `keys`) whose body has arrived. Returns how many were written
 *  detached. */
export function sealSuggestions(spine: Y.Doc, keys?: Iterable<string>): number {
  let n = 0;
  for (const key of keys ?? sectionKeys(spine)) {
    const map = sectionByKey(spine, key);
    if (!(map instanceof Y.Map) || !sectionMapHasBody(map)) continue;
    const list = readRawRevisions(map);
    if (!list.some((r) => r.detached !== true)) continue;
    const doc = bodyDoc(spine, key);
    const fragment = bodyFragment(spine, key);
    if (!doc || !fragment || !isBodyKnown(doc)) continue; // a body not here is copied as it is: not this doc's to read
    let pm: PMNode;
    let place: YPlace;
    try {
      const init = initProseMirrorDoc(fragment as never, bookSchema as never);
      pm = init.doc as unknown as PMNode;
      place = { ydoc: doc, fragment, mapping: init.mapping as never };
    } catch {
      continue;
    }
    n += resolveRecords(pm, pm.type.schema, place, { author: '', read: () => readRawRevisions(map), write: (fn) => writeRawRevisions(spine, map, fn) }, null, {
      seal: true,
    });
  }
  return n;
}
