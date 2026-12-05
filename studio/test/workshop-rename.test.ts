import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { exportBook, importBook } from '../../src/book/editor/model.js';
import { readBook } from '../../src/book/read.js';
import type { BookV1 } from '../../src/book/schema.js';
import { applyRename, characterTerms, findOccurrences, inCaseOf, undoRename } from '../src/generators/rename';

/* Rename in the manuscript (V's ruling A, 2026-12-01): studio/src/generators/rename.ts. The list holds every
   whole-word place of the character's name and aliases with the case found; only the ticked places change; one Undo
   gives back the book exactly; nothing is written by searching; a rename is applied once (never chained). */

function book(): BookV1 {
  const res = readBook({
    version: 1,
    meta: { title: 'The Salt Ledger', author: 'A. Writer', language: 'en' },
    sections: [
      { id: 'sec-1', kind: 'body', type: 'chapter', title: 'Elena at the Quay', subtitle: 'Ellie, again', content: 'Elena crossed the quay. "Will you wait, Ellie?" ELENA shouted.\n\nElenas and Helena are other words.' },
      { id: 'sec-2', kind: 'body', type: 'chapter', title: 'Second Crossing', content: "Later, Elena's log was signed. Will you sign it too?" },
    ],
    bible: { entries: [{ id: 'char-elena', type: 'character', name: 'Elena', aliases: ['Ellie'] }] },
  });
  if (res.status !== 'ok') throw new Error('fixture did not read');
  return res.book;
}
/** A fingerprint of every section's title, subtitle and text, and the Covenant. */
const hash = (b: BookV1) =>
  createHash('sha256')
    .update(JSON.stringify([b.sections.map((s) => [s.id, s.title, s.subtitle ?? '', s.content]), b.bible]))
    .digest('hex');

describe('rename in the manuscript', () => {
  it('lists every whole-word place of the name and its aliases, with the case found, and writes nothing', () => {
    const { ydoc } = importBook(book());
    const before = hash(exportBook(ydoc) as BookV1);
    const terms = characterTerms({ name: 'Elena', aliases: ['Ellie', ' ', 'elena'] });
    expect(terms).toEqual(['Elena', 'Ellie']);
    const s = findOccurrences(ydoc, terms);
    expect(s.notArrived).toEqual([]);
    expect(s.occurrences.map((o) => [o.sectionId, o.field, o.found])).toEqual([
      ['sec-1', 'title', 'Elena'],
      ['sec-1', 'subtitle', 'Ellie'],
      ['sec-1', 'content', 'Elena'],
      ['sec-1', 'content', 'Ellie'],
      ['sec-1', 'content', 'ELENA'],
      ['sec-2', 'content', 'Elena'],
    ]);
    // "Elenas", "Helena" are other words; "Elena's" is the name
    expect(s.occurrences.some((o) => o.found === 'Elenas' || o.found === 'Helena')).toBe(false);
    expect(s.occurrences.find((o) => o.found === 'ELENA')!.before).toContain('Ellie?"');
    expect(hash(exportBook(ydoc) as BookV1)).toBe(before);
  });

  it('changes only the ticked places, in the case found, once; one Undo gives the book back exactly', () => {
    const { ydoc } = importBook(book());
    const before = hash(exportBook(ydoc) as BookV1);
    const s = findOccurrences(ydoc, ['Elena', 'Ellie']);
    // keep the alias in the dialogue ("Will you wait, Ellie?") as it is
    const chosen = new Set(s.occurrences.filter((o) => !(o.field === 'content' && o.found === 'Ellie')).map((o) => o.id));
    // the new name contains the old one: a rename is applied once, never searched again
    const rec = applyRename(ydoc, s, chosen, 'Elena Marsh', 'char-elena');
    const out = exportBook(ydoc) as BookV1;
    expect(out.sections[0]!.title).toBe('Elena Marsh at the Quay');
    expect(out.sections[0]!.subtitle).toBe('Elena Marsh, again');
    expect(out.sections[0]!.content).toBe('Elena Marsh crossed the quay. "Will you wait, Ellie?" ELENA MARSH shouted.\n\nElenas and Helena are other words.');
    expect(out.sections[1]!.content).toBe("Later, Elena Marsh's log was signed. Will you sign it too?");
    expect((out.bible as { entries: { name: string }[] }).entries[0]!.name).toBe('Elena Marsh');
    expect(rec.changes.length).toBe(5); // title, subtitle, two texts, the Covenant entry
    const r = undoRename(ydoc, rec);
    expect(r).toEqual({ restored: 5, changedSince: [] });
    expect(hash(exportBook(ydoc) as BookV1)).toBe(before);
  });

  it('is refused, writing nothing, when the text changed after the list was made; Undo leaves later edits alone', () => {
    const { ydoc } = importBook(book());
    const s = findOccurrences(ydoc, ['Elena']);
    const all = new Set(s.occurrences.map((o) => o.id));
    const rec = applyRename(ydoc, s, all, 'Mara', null);
    const after = hash(exportBook(ydoc) as BookV1);
    expect(() => applyRename(ydoc, s, all, 'Mara', null)).toThrow(/stale/);
    expect(hash(exportBook(ydoc) as BookV1)).toBe(after);
    // the title is changed by hand after the rename: Undo puts back the rest and names it
    const again = findOccurrences(ydoc, ['Mara']);
    applyRename(ydoc, again, new Set(again.occurrences.filter((o) => o.field === 'title').map((o) => o.id)), 'Mira', null);
    const u = undoRename(ydoc, rec);
    expect(u.changedSince.map((c) => c.field)).toEqual(['title']);
    expect((exportBook(ydoc) as BookV1).sections[1]!.content).toBe("Later, Elena's log was signed. Will you sign it too?");
  });

  it('keeps the case it found: as typed, ALL CAPS, all lower case', () => {
    expect(inCaseOf('Elena', 'Elena', 'Mara Vance')).toBe('Mara Vance');
    expect(inCaseOf('ELENA', 'Elena', 'Mara Vance')).toBe('MARA VANCE');
    expect(inCaseOf('elena', 'Elena', 'Mara Vance')).toBe('mara vance');
    expect(inCaseOf('eLeNa', 'Elena', 'Mara Vance')).toBe('Mara Vance');
  });
});
