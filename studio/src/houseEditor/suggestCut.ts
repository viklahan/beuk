import { Fragment, Slice, type Node as PMNode, type Schema } from '@tiptap/pm/model';
import { initProseMirrorDoc } from '@tiptap/y-tiptap';
import * as Y from 'yjs';
import { bookSchema, textOffsetToPos, toText } from '@book/editor/index.js';
import { bodyDoc, bodyFragment, isBodyKnown } from '../../../src/book/editor/bodies.js';
import { sectionByKey, sectionKeys, sectionMapHasBody } from '../../../src/book/editor/sections.js';
import { activeEditor } from '../editor/active';
import { toBook } from '../editor/bridge';
import { yPlaceOf } from '../revision/accept';
import { readRawRevisions, writeRawRevisions } from '../revision/model';
import { recordEdits, type SuggestStore } from '../revision/record';
import { plainBetween, type YPlace } from '../revision/suggest';
import type { Cut } from './cut';

/* 1.5 Offer the cut (Suggest-mode recorder): records a Cut as an ordinary suggestion through recordEdits (passing
   last = null), leaving the chapter text untouched until the writer accepts it in the revision bar. */

export function suggestCut(
  ydoc: Y.Doc,
  secId: string,
  cut: Cut,
  author: string,
  note: string,
): { id: string } | null {
  const key = sectionKeys(ydoc).find((k) => {
    const m = sectionByKey(ydoc, k);
    return m instanceof Y.Map && m.get('id') === secId;
  });
  if (!key) return null;
  const sectionMap = sectionByKey(ydoc, key);
  if (!(sectionMap instanceof Y.Map) || !sectionMapHasBody(sectionMap)) return null;

  let doc: PMNode;
  let schema: Schema;
  let place: YPlace;

  const active = activeEditor();
  if (active && active.sectionMap === sectionMap) {
    const p = yPlaceOf(active.editor.state);
    if (!p) return null;
    doc = active.editor.state.doc;
    schema = active.editor.state.schema;
    place = p;
  } else {
    const body = bodyDoc(ydoc, key);
    const fragment = bodyFragment(ydoc, key);
    if (!body || !fragment || !isBodyKnown(body)) return null;
    try {
      const init = initProseMirrorDoc(fragment as never, bookSchema as never);
      doc = init.doc as unknown as PMNode;
      schema = bookSchema as unknown as Schema;
      place = { ydoc: body, fragment, mapping: init.mapping as never };
    } catch {
      return null;
    }
  }

  const bookDoc = toBook(doc);
  if (toText(bookDoc).slice(cut.from, cut.to) !== cut.original) return null;
  const from = textOffsetToPos(bookDoc, cut.from);
  const to = textOffsetToPos(bookDoc, cut.to);
  if (to <= from || plainBetween(doc, from, to) !== cut.original) return null;

  // the same cut already waits for the writer's answer: show that one
  const waiting = readRawRevisions(sectionMap).find((r) => r.author === author && r.deleted === cut.original && r.detached !== true);
  if (waiting) return { id: String(waiting.id) };

  const slice = new Slice(Fragment.from(schema.text(cut.replacement)), 0, 0);
  const store: SuggestStore = {
    author,
    read: () => readRawRevisions(sectionMap),
    write: (fn) =>
      writeRawRevisions(ydoc, sectionMap, (cur) => {
        const had = new Set(cur.map((r) => r.id));
        return fn(cur).map((r) => (!had.has(r.id) ? { ...r, note } : r));
      }),
  };

  const res = recordEdits(doc, schema, place, store, [{ from, to, slice }], null, false);
  return res ? { id: res.id } : null;
}
