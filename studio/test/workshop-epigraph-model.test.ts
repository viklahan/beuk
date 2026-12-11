// @vitest-environment node
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { exportBook, importBook } from '../../src/book/editor/model.js';
import { keyOfId, sectionByKey } from '../../src/book/editor/sections.js';
import { readBook } from '../../src/book/read.js';
import { changeSectionEpigraph, sameEpigraph, sectionEpigraph, setSectionEpigraph, undoEpigraphChange } from '../src/generators/model';

/* The Undo of a Workshop epigraph change (studio/src/generators/model.ts, 2026-12-11): it puts the previous epigraph
   back only while the chapter still holds exactly what the change wrote, the take-back's rule (placements.ts
   undoTakeBack). A change made after it by any other door (another tab, a sync, a restore) is never overwritten. */

const A = { text: 'The sea remembers what the shore forgets.', attributedTo: 'Harbour saying' };
const B = { text: 'Every lantern is a promise to someone still out there.', attributedTo: 'Mara Quill' };

function book(epigraph?: unknown): Y.Doc {
  const res = readBook({
    version: 1,
    meta: { title: 'The Salt Ledger', subtitle: 'A Harbour Tale', author: 'A. Writer', lang: 'en' },
    sections: [{ id: 's1', type: 'chapter', title: 'One', content: 'The harbour was quiet.', ...(epigraph ? { epigraph } : {}) }],
  });
  if (res.status !== 'ok') throw new Error('fixture did not read');
  return importBook(res.book).ydoc;
}
const stored = (ydoc: Y.Doc) => (exportBook(ydoc).sections as { epigraph?: unknown }[])[0]!.epigraph;
/** A change by another door: the section map written directly, as a sync or another tab would. */
const elsewhere = (ydoc: Y.Doc, v: unknown) => {
  // sectionByKey answers unknown: a section is a Y.Map on the spine (WorkshopPanel reads it the same way)
  const map = sectionByKey(ydoc, keyOfId(ydoc, 's1')!);
  if (!(map instanceof Y.Map)) throw new Error('section s1 is not a Y.Map');
  ydoc.transact(() => map.set('epigraph', v));
};

describe('the Undo of a Workshop epigraph change', () => {
  it('attach, replace and remove each come back exactly, the book byte for byte', () => {
    for (const [start, next] of [
      [undefined, A],
      [A, B],
      [A, null],
    ] as const) {
      const ydoc = book(start);
      const before = JSON.stringify(exportBook(ydoc));
      const rec = changeSectionEpigraph(ydoc, 's1', next);
      expect(sameEpigraph(sectionEpigraph(ydoc, 's1'), next)).toBe(true);
      expect(rec.before).toEqual(start ?? null);
      expect(undoEpigraphChange(rec)).toBe(true);
      expect(JSON.stringify(exportBook(ydoc))).toBe(before);
    }
  });
  it('a later change by another door is never overwritten: Undo refuses and writes nothing', () => {
    for (const later of [B, { ...A, attributedTo: 'Someone else' }, null] as const) {
      const ydoc = book();
      const rec = changeSectionEpigraph(ydoc, 's1', A);
      if (later) elsewhere(ydoc, later);
      else setSectionEpigraph(ydoc, 's1', null);
      const after = JSON.stringify(exportBook(ydoc));
      expect(undoEpigraphChange(rec)).toBe(false);
      expect(JSON.stringify(exportBook(ydoc))).toBe(after);
    }
  });
  it('the same epigraph written back by another door still counts as what the change wrote', () => {
    const ydoc = book(B);
    const rec = changeSectionEpigraph(ydoc, 's1', A);
    elsewhere(ydoc, { ...A });
    expect(undoEpigraphChange(rec)).toBe(true);
    expect(stored(ydoc)).toEqual(B);
  });
});
