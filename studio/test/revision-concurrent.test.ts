import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { exportBook, importBook, sectionByKey, sectionKeys } from '@book/editor/index.js';
import {
  addCommentReply,
  addSectionComment,
  buildAnchor,
  deleteSectionComment,
  readSectionComments,
  readSectionRevisions,
  rejectSectionRevision,
  writeRawRevisions,
  setCommentResolved,
} from '../src/revision/model';
import { fixtures } from './fixtures';

/* Review C1 (2026-12-10): each comment and each suggestion is its own entry in the shared doc, so two writers who
   change the same chapter's notes at the same time both keep their change. Before, each write put the whole array
   back as one value, and a Y.Map key is last-writer-wins: one side's notes were dropped, silently.
   This merge is between tabs on one device: they reach each other through Yjs updates (BroadcastChannel, and the
   device's IndexedDB store a tab opening later reads). It is modelled here as Y.Docs exchanging updates, directly or
   through a third doc. No Yjs path joins two devices: the shelf (src/cloud/cloud.ts, 1.0's resolveConflict) saves
   the whole book, and two devices' concurrent saves meet as a conflict the writer settles by choosing one copy (the
   other kept as a History snapshot, or with "keep mine" the shelf's copy replaced) — their notes are not merged. */

type Rec = Record<string, unknown>;
const TEXT = 'The road ran to the sea, and the sea ran back to the road at every tide.';
const at = (q: string) => buildAnchor(TEXT, TEXT.indexOf(q), TEXT.indexOf(q) + q.length);
const comment = (id: string, q: string) => ({
  id, category: 'general', anchor: at(q), body: 'note ' + id, replies: [], resolved: false,
  createdAt: '2026-12-10T00:00:00.000Z', updatedAt: '2026-12-10T00:00:00.000Z',
});

function book(sections: Rec[]): Rec {
  const f = structuredClone(fixtures('real').find((x) => x.name === 'real/salt-road-standalone')!.book) as Rec;
  f.sections = sections.map((s, i) => ({
    id: `sec-${i + 1}`, kind: 'body', type: 'chapter', title: `Chapter ${i + 1}`, subtitle: '', number: String(i + 1), content: TEXT,
    dropCap: true, smallCaps: true, included: true, plateId: null, plateAlt: '', backdropId: null, backdropStrength: 'whisper',
    htLine1: null, htLine2: '', tocHeading: null, scenes: [], ...s,
  }));
  return f;
}

/** Two docs holding the same book, as two tabs on one device do once synced. */
function pair(b: Rec): [Y.Doc, Y.Doc] {
  const a = new Y.Doc();
  importBook(b, a);
  const c = new Y.Doc();
  Y.applyUpdate(c, Y.encodeStateAsUpdate(a));
  return [a, c];
}
/** Each doc gets what the other has (a tab's broadcast, both ways). */
function exchange(a: Y.Doc, b: Y.Doc): void {
  const ua = Y.encodeStateAsUpdate(a, Y.encodeStateVector(b));
  const ub = Y.encodeStateAsUpdate(b, Y.encodeStateVector(a));
  Y.applyUpdate(b, ua);
  Y.applyUpdate(a, ub);
}
const sec = (d: Y.Doc, i = 0) => sectionByKey(d, sectionKeys(d)[i]!) as Y.Map<unknown>;
const ids = (d: Y.Doc) => readSectionComments(sec(d)).map((c) => c.id).sort();

describe('two writers change the same chapter\'s notes at once: both changes are kept (review C1)', () => {
  it('add / add, on a chapter with no notes yet: both comments on both sides', () => {
    const [a, b] = pair(book([{}]));
    const ca = addSectionComment(a, sec(a), { anchor: at('road'), body: 'from A', category: 'general' });
    const cb = addSectionComment(b, sec(b), { anchor: at('sea'), body: 'from B', category: 'plot' });
    exchange(a, b);
    expect(ids(a)).toEqual([ca.id, cb.id].sort());
    expect(ids(b)).toEqual(ids(a));
    expect(readSectionComments(sec(a)).map((c) => c.body).sort()).toEqual(['from A', 'from B']);
  });

  it('add / add, on a chapter that already holds a comment: all three kept', () => {
    const [a, b] = pair(book([{ comments: [comment('c1', 'tide')] }]));
    addSectionComment(a, sec(a), { anchor: at('road'), body: 'from A', category: 'general' });
    addSectionComment(b, sec(b), { anchor: at('sea'), body: 'from B', category: 'general' });
    exchange(a, b);
    expect(readSectionComments(sec(a)).map((c) => c.body)).toEqual(['note c1', ...readSectionComments(sec(a)).slice(1).map((c) => c.body)]);
    expect(readSectionComments(sec(a)).length).toBe(3);
    expect(ids(b)).toEqual(ids(a));
  });

  it('reply / reply on the same comment: both replies kept', () => {
    const [a, b] = pair(book([{ comments: [comment('c1', 'tide')] }]));
    addCommentReply(a, sec(a), 'c1', 'reply on A');
    addCommentReply(b, sec(b), 'c1', 'reply on B');
    exchange(a, b);
    for (const d of [a, b]) expect(readSectionComments(sec(d))[0]!.replies.map((r) => r.body).sort()).toEqual(['reply on A', 'reply on B']);
  });

  it('reply / resolve on the same comment: the reply is there and the comment is resolved', () => {
    const [a, b] = pair(book([{ comments: [comment('c1', 'tide')] }]));
    addCommentReply(a, sec(a), 'c1', 'reply on A');
    setCommentResolved(b, sec(b), 'c1', true);
    exchange(a, b);
    for (const d of [a, b]) {
      const c = readSectionComments(sec(d))[0]!;
      expect(c.replies.map((r) => r.body)).toEqual(['reply on A']);
      expect(c.resolved).toBe(true);
    }
  });

  it('edit (resolve) / delete of different comments: one resolved, the other gone, nothing else touched', () => {
    const [a, b] = pair(book([{ comments: [comment('c1', 'tide'), comment('c2', 'road')] }]));
    setCommentResolved(a, sec(a), 'c1', true);
    deleteSectionComment(b, sec(b), 'c2');
    exchange(a, b);
    for (const d of [a, b]) {
      const list = readSectionComments(sec(d));
      expect(list.map((c) => [c.id, c.resolved])).toEqual([['c1', true]]);
    }
  });

  it('a tab reaching the others only through a third doc (as through the device store): add on one, reply on the other, both arrive everywhere', () => {
    const [a, relay] = pair(book([{ comments: [comment('c1', 'tide')] }]));
    const b = new Y.Doc();
    Y.applyUpdate(b, Y.encodeStateAsUpdate(relay));
    const added = addSectionComment(a, sec(a), { anchor: at('road'), body: 'from tab A', category: 'general' });
    addCommentReply(b, sec(b), 'c1', 'from tab B');
    exchange(a, relay);
    exchange(b, relay);
    exchange(a, relay);
    for (const d of [a, b, relay]) {
      const list = readSectionComments(sec(d));
      expect(list.map((c) => c.id)).toEqual(['c1', added.id]);
      expect(list[0]!.replies.map((r) => r.body)).toEqual(['from tab B']);
    }
  });

  it('suggestions: add / add both kept, and a reject on one side keeps a comment added on the other', () => {
    const [a, b] = pair(book([{}]));
    // two tabs each record a suggestion in the stored form (BEUK:suggest), at the same moment
    const sug = (id: string, start: number, end: number, proposed: string) => ({
      id, author: 'dev_' + id, createdAt: '2026-12-10T00:00:00.000Z', updatedAt: '2026-12-10T00:00:00.000Z', from: null, to: null,
      slice: { content: [{ type: 'text', text: proposed }] }, deleted: TEXT.slice(start, end),
      context: { before: TEXT.slice(Math.max(0, start - 24), start), after: TEXT.slice(end, end + 24) },
    });
    writeRawRevisions(a, sec(a), (l) => [...l, sug('sug_a', 4, 8, 'lane')]);
    writeRawRevisions(b, sec(b), (l) => [...l, sug('sug_b', 22, 25, 'ocean')]);
    exchange(a, b);
    expect(readSectionRevisions(sec(a)).map((r) => r.proposed).sort()).toEqual(['lane', 'ocean']);
    expect(readSectionRevisions(sec(b)).map((r) => r.proposed).sort()).toEqual(['lane', 'ocean']);
    const first = readSectionRevisions(sec(a))[0]!.id;
    rejectSectionRevision(a, sec(a), first);
    const cb = addSectionComment(b, sec(b), { anchor: at('tide'), body: 'kept', category: 'general' });
    exchange(a, b);
    for (const d of [a, b]) {
      expect(readSectionRevisions(sec(d)).length).toBe(1);
      expect(ids(d)).toEqual([cb.id]);
    }
  });
});

describe('the book JSON keeps the arrays it has today', () => {
  it('a backup round trip (import, export) gives back the same comments and revisions, in order, key for key', () => {
    const comments = [
      { ...comment('c2', 'tide'), replies: [{ id: 'r2', body: 'second', createdAt: '2026-12-10T00:00:02.000Z' }, { id: 'r1', body: 'first', createdAt: '2026-12-10T00:00:01.000Z' }] },
      { ...comment('c1', 'road'), resolved: true, resolvedAt: '2026-12-10T01:00:00.000Z' },
    ];
    const revisions = [
      { id: 'sug_b', kind: 'insert', anchor: at('sea'), original: '', proposed: 'grey ', createdAt: '2026-12-10T00:00:00.000Z' },
      { id: 'sug_a', kind: 'replace', anchor: at('road'), original: 'road', proposed: 'lane', note: 'why', createdAt: '2026-12-10T00:00:00.000Z' },
    ];
    const b = book([{ comments, revisions }, { comments: [] }, {}]);
    const d = new Y.Doc();
    importBook(b, d);
    const out = exportBook(d) as { sections: Rec[] };
    expect(JSON.stringify(out.sections[0]!.comments)).toBe(JSON.stringify(comments));
    expect(JSON.stringify(out.sections[0]!.revisions)).toBe(JSON.stringify(revisions));
    expect(out.sections[1]!.comments).toEqual([]);
    expect(Object.hasOwn(out.sections[2]!, 'comments')).toBe(false);
    expect(Object.keys(out.sections[0]!)).toEqual(Object.keys((b.sections as Rec[])[0]!));
  });

  it('a chapter whose notes were stored the old way (one array value) still reads, and the next write keeps them', () => {
    const [a] = pair(book([{}]));
    a.transact(() => sec(a).set('comments', [comment('c1', 'tide')]));
    expect(ids(a)).toEqual(['c1']);
    addSectionComment(a, sec(a), { anchor: at('road'), body: 'new', category: 'general' });
    expect(readSectionComments(sec(a)).map((c) => c.id)[0]).toBe('c1');
    expect(readSectionComments(sec(a)).length).toBe(2);
    expect((exportBook(a) as { sections: Rec[] }).sections[0]!.comments).toHaveLength(2);
  });
});
