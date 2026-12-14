import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { exportBook, foldStrayNotes, importBook, sectionByKey, sectionKeys } from '@book/editor/index.js';
import { readRawRevisions, readSectionRevisions, rejectSectionRevision, writeRawRevisions } from '../src/revision/model';
import { snapshotDoc } from '../src/history/history';
import { fixtures } from './fixtures';

/* The suggestion's record (BEUK:suggest, suggest.ts): Yjs relative positions, the ProseMirror slice to put in, the
   deleted text and its context; no offsets into the markup text. Stored one entry per note as comments are
   (notes.ts), and the book format everywhere a book is read or written. Gemini's offset form reads only as detached. */

type Rec = Record<string, unknown>;
const TEXT = 'The road ran to the sea, and the sea ran back to the road at every tide.';

/** A record in this build's form, as Suggest mode writes one. */
const record = (id: string, extra: Rec = {}): Rec => ({
  id,
  author: 'dev_test',
  createdAt: '2026-12-11T10:00:00.000Z',
  updatedAt: '2026-12-11T10:00:05.000Z',
  from: { type: null, tname: null, item: { client: 12, clock: 3 }, assoc: -1 },
  to: { type: null, tname: null, item: { client: 12, clock: 6 }, assoc: -1 },
  // "ocean" in bold, then a new paragraph (open at both ends): what a slice with marks and a split looks like
  slice: {
    content: [
      { type: 'paragraph', content: [{ type: 'text', marks: [{ type: 'strong' }], text: 'ocean' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'And' }] },
    ],
    openStart: 1,
    openEnd: 1,
  },
  deleted: 'sea',
  context: { before: 'The road ran to the ', after: ', and the sea ran back t' },
  ...extra,
});
/** Gemini's form: offsets into the markup text, plain proposed words. */
const legacy = { id: 'sug_old', kind: 'replace', anchor: { start: 16, end: 19, quote: 'sea', prefix: 'The road ran to the ', suffix: ', and' }, original: 'sea', proposed: 'ocean', createdAt: '2026-12-10T00:00:00.000Z' };

function bookWith(revisions: unknown[]): Rec {
  const f = structuredClone(fixtures('real').find((x) => x.name === 'real/salt-road-standalone')!.book) as Rec;
  f.sections = [{ id: 'sec-1', kind: 'body', type: 'chapter', title: 'One', number: '1', content: TEXT, revisions }];
  return f;
}
const secOf = (d: Y.Doc) => sectionByKey(d, sectionKeys(d)[0]!) as Y.Map<unknown>;

describe('the suggestion record', () => {
  it('reads as what it is: an insertion, a deletion or a replacement, its words from the deleted text and the slice', () => {
    const d = new Y.Doc();
    importBook(bookWith([record('sug_a'), record('sug_b', { slice: null }), record('sug_c', { deleted: '' })]), d);
    const r = readSectionRevisions(secOf(d));
    expect(r.map((x) => [x.id, x.kind, x.original, x.proposed, x.detached, x.legacy])).toEqual([
      ['sug_a', 'replace', 'sea', 'ocean\nAnd', false, false],
      ['sug_b', 'delete', 'sea', '', false, false],
      ['sug_c', 'insert', '', 'ocean\nAnd', false, false],
    ]);
    expect(r[0]!.from).toEqual({ type: null, tname: null, item: { client: 12, clock: 3 }, assoc: -1 });
    expect(r[0]!.context).toEqual({ before: 'The road ran to the ', after: ', and the sea ran back t' });
    expect(r[0]!.author).toBe('dev_test');
    expect(r[0]!).not.toHaveProperty('anchor');
  });

  it('round-trips byte for byte through the section map, a backup and a History snapshot', () => {
    const recs = [record('sug_a'), record('sug_b', { slice: null, note: 'tighter' })];
    const d = new Y.Doc();
    importBook(bookWith(recs), d);
    // the live doc: each record its own entry (notes.ts), read back as stored
    expect(readRawRevisions(secOf(d))).toEqual(recs);
    expect([...secOf(d).keys()].filter((k) => k.startsWith('~r:')).sort()).toEqual(['~r:sug_a', '~r:sug_b']);
    // a backup (exportBook → JSON → importBook) and a History snapshot (snapshotDoc → JSON → importBook)
    const out = exportBook(d) as Rec & { sections: Rec[] };
    expect(out.sections[0]!.revisions).toEqual(recs);
    for (const via of [out, snapshotDoc(out) as unknown as Rec]) {
      const d2 = new Y.Doc();
      importBook(JSON.parse(JSON.stringify(via)), d2);
      expect(readRawRevisions(secOf(d2))).toEqual(recs);
    }
  });

  it("an older build's copy of a record (an r:<id> field) folds back whole", () => {
    const rec = record('sug_a');
    const sec = { id: 'sec-1', kind: 'body', type: 'chapter', content: TEXT, 'r:sug_a': rec };
    const folded = foldStrayNotes(sec) as Rec;
    expect(folded.revisions).toEqual([rec]);
    expect(Object.keys(folded).some((k) => k.startsWith('r:'))).toBe(false);
  });

  it("Gemini's offset form reads only as detached, its words kept; a write to another record leaves it as stored", () => {
    const d = new Y.Doc();
    importBook(bookWith([legacy, record('sug_a')]), d);
    const r = readSectionRevisions(secOf(d));
    expect(r[0]).toMatchObject({ id: 'sug_old', legacy: true, detached: true, kind: 'replace', original: 'sea', proposed: 'ocean', from: null, to: null, slice: null });
    expect(r[0]!.context).toEqual({ before: 'The road ran to the ', after: ', and' });
    // rejecting the other record writes only that change: the old one stays exactly as stored
    rejectSectionRevision(d, secOf(d), 'sug_a');
    expect(readRawRevisions(secOf(d))).toEqual([legacy]);
  });

  it('a record marked detached (carried across a cut) reads as detached', () => {
    const d = new Y.Doc();
    importBook(bookWith([record('sug_a', { detached: true, from: null, to: null })]), d);
    expect(readSectionRevisions(secOf(d))[0]).toMatchObject({ detached: true, legacy: false, from: null, to: null });
  });

  it('Reject gives a way back that puts the record back at its place, once', () => {
    const d = new Y.Doc();
    importBook(bookWith([record('sug_a'), record('sug_b'), record('sug_c')]), d);
    const restore = rejectSectionRevision(d, secOf(d), 'sug_b')!;
    expect(readRawRevisions(secOf(d)).map((r) => r.id)).toEqual(['sug_a', 'sug_c']);
    expect(restore()).toBe(true);
    expect(readRawRevisions(secOf(d)).map((r) => r.id)).toEqual(['sug_a', 'sug_b', 'sug_c']);
    expect(readRawRevisions(secOf(d))[1]).toEqual(record('sug_b'));
    expect(restore()).toBe(false);
    expect(rejectSectionRevision(d, secOf(d), 'nope')).toBeNull();
  });

  it('writeRawRevisions writes only the difference: a field of one record changed, the others untouched', () => {
    const d = new Y.Doc();
    importBook(bookWith([record('sug_a'), record('sug_b')]), d);
    const sec = secOf(d);
    const entryB = sec.get('~r:sug_b');
    let updates = 0;
    d.on('update', () => updates++);
    writeRawRevisions(d, sec, (list) => list.map((r) => (r.id === 'sug_a' ? { ...r, deleted: 'the sea', updatedAt: '2026-12-11T10:00:09.000Z' } : r)));
    expect(updates).toBe(1);
    expect(sec.get('~r:sug_b')).toBe(entryB); // the same Y.Map: not rewritten
    expect(readRawRevisions(sec)[0]).toMatchObject({ deleted: 'the sea' });
  });
});
