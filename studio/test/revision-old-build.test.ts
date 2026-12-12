import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { exportBook, importBook, insertSectionsAt, sectionByKey, sectionKeys, sectionPlain } from '@book/editor/index.js';
import { addCommentReply, addSectionComment, buildAnchor, deleteSectionComment, readSectionComments, readSectionRevisions, setCommentResolved } from '../src/revision/model';
import { writeFields } from '../src/chapters/chop';
import { fixtures } from './fixtures';

/* The re-review's I-1 (2026-12-10): a tab still running the build before this one (main, prod's) on the same device
   reads each note's entry ("~c:<id>", "~r:<id>", notes.ts) as a field "c:<id>" / "r:<id>" holding the raw stored form:
   its backup, shelf save, History snapshot and Project Archive carry those fields and no `comments`; its chapter and
   structure operations copy them into the live doc as fields; a section it inserts carries them only as fields.
   The new build folds such fields back into the notes wherever it reads a section (importBook's sections, the live
   doc's section maps, chop's writes), the newest copy of a note winning, and drops them.

   main's read and write layer is reproduced here from its code (git show main:src/book/editor/sections.ts and
   main:studio/src/chapters/chop.ts, cited per helper); the re-review ran main's own files against the same doc
   (tmp/revA/split-scratch) and logged the same shapes these helpers make. */

type Rec = Record<string, unknown>;
const TEXT = 'The road ran to the sea, and the sea ran back to the road at every tide.';
const at = (q: string) => buildAnchor(TEXT, TEXT.indexOf(q), TEXT.indexOf(q) + q.length);
const comment = (id: string, q: string, extra: Rec = {}) => ({
  id, category: 'general', anchor: at(q), body: 'note ' + id, replies: [] as Rec[], resolved: false,
  createdAt: '2026-12-10T00:00:00.000Z', updatedAt: '2026-12-10T00:00:00.000Z', ...extra,
});
const suggestion = { id: 'sug_1', kind: 'replace', anchor: at('sea'), original: 'sea', proposed: 'ocean', createdAt: '2026-12-10T00:00:00.000Z' };
function book(sections: Rec[]): Rec {
  const f = structuredClone(fixtures('real').find((x) => x.name === 'real/salt-road-standalone')!.book) as Rec;
  f.sections = sections.map((s, i) => ({ id: `sec-${i + 1}`, kind: 'body', type: 'chapter', title: `Chapter ${i + 1}`, number: String(i + 1), content: TEXT, ...s }));
  return f;
}
const secAt = (d: Y.Doc, i = 0) => sectionByKey(d, sectionKeys(d)[i]!) as Y.Map<unknown>;
const strays = (o: Rec) => Object.keys(o).filter((k) => /^[cr]:/.test(k));

/* ---- main's layer ---- */
/** main sections.ts:46. */
const mainEscKey = (k: string): string => (k === 'body' || k.startsWith('~') ? '~' + k : k);
/** main sections.ts:47. */
const mainUnescKey = (k: string): string => (k.startsWith('~') ? k.slice(1) : k);
/** main sections.ts:113-117 (sectionFields). */
const mainFields = (m: Y.Map<unknown>): [string, unknown][] => [...m.entries()].filter(([sk]) => sk !== '~text').map(([sk, v]) => [mainUnescKey(sk), v]);
/** main sections.ts:176-193 (sectionPlain), its fields; the text is the new build's own read (the same body doc). */
function mainPlain(d: Y.Doc, key: string): Rec {
  const o: Rec = {};
  const m = sectionByKey(d, key) as Y.Map<unknown>;
  for (const [sk, v] of m.entries()) {
    if (sk === '~text') {
      o.content = (sectionPlain(d, key) as Rec).content;
      continue;
    }
    o[mainUnescKey(sk)] = v instanceof Y.AbstractType ? v.toJSON() : structuredClone(v);
  }
  return o;
}
/** main's exportBook, its sections read as mainPlain (what that tab's backup, shelf save and History snapshot hold). */
const mainExport = (d: Y.Doc): Rec => ({ ...(exportBook(d) as Rec), sections: sectionKeys(d).map((k) => mainPlain(d, k)) });
/** main chop.ts:105-123 (writeFields), its text branch left out (the text is not changed here). */
function mainWriteFields(spine: Y.Doc, key: string, plain: Rec, prev: Rec): void {
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  if (same(prev, plain)) return;
  const map = sectionByKey(spine, key) as Y.Map<unknown>;
  spine.transact(() => {
    for (const [k, v] of Object.entries(plain)) {
      if (k === 'content') continue;
      const sk = mainEscKey(k);
      const cur = map.get(sk);
      const curPlain = cur instanceof Y.AbstractType ? cur.toJSON() : cur;
      if (!map.has(sk) || !same(curPlain, v)) map.set(sk, structuredClone(v));
    }
    for (const [k] of mainFields(map)) if (!Object.hasOwn(plain, k)) map.delete(mainEscKey(k));
  });
}

function withNotes(): Y.Doc {
  const replies = [{ id: 'rep_1', body: 'a reply', createdAt: '2026-12-10T00:00:01.000Z' }];
  const d = new Y.Doc();
  importBook(book([{ comments: [comment('cmt_1', 'road', { replies }), comment('cmt_2', 'tide')], revisions: [suggestion] }, {}]), d);
  return d;
}
const ids = (l: { id: string }[]) => l.map((x) => x.id);

describe('the new build reads what the build before it makes of the notes', () => {
  it('main reads each note as a field c:<id> / r:<id>, as the re-review logged (the helpers reproduce main)', () => {
    const d = withNotes();
    const o = mainPlain(d, sectionKeys(d)[0]!);
    expect(Object.hasOwn(o, 'comments')).toBe(false);
    expect(strays(o).sort()).toEqual(['c:cmt_1', 'c:cmt_2', 'r:sug_1']);
    expect(Object.keys(o['c:cmt_1'] as Rec)).toEqual(expect.arrayContaining(['~keys', '~pos', 'replies']));
    expect((o['c:cmt_1'] as Rec).replies).toMatchObject({ '~list': true });
  });

  it("main's backup (or shelf save, or History snapshot) opened by the new build has every note, and no stray field", () => {
    const d = withNotes();
    const before = { c: readSectionComments(secAt(d)), r: readSectionRevisions(secAt(d)) };
    const old = mainExport(d);
    const d2 = new Y.Doc();
    importBook(structuredClone(old), d2);
    expect(readSectionComments(secAt(d2))).toEqual(before.c);
    expect(readSectionRevisions(secAt(d2))).toEqual(before.r);
    const out = exportBook(d2) as { sections: Rec[] };
    for (const s of out.sections) expect(strays(s)).toEqual([]);
    expect(out.sections[0]!.comments).toEqual(before.c);
    // and that backup round-trips with its notes
    const d3 = new Y.Doc();
    importBook(structuredClone(out), d3);
    expect(exportBook(d3)).toEqual(out);
  });

  it("main's chapter operation copies the notes into the live doc as fields; the new build reads each note once, exports none of the fields, and a delete takes the copy too", () => {
    const d = withNotes();
    const k0 = sectionKeys(d)[0]!;
    const prev = mainPlain(d, k0);
    mainWriteFields(d, k0, { ...structuredClone(prev), title: 'Renamed' }, prev);
    expect([...secAt(d).keys()]).toEqual(expect.arrayContaining(['c:cmt_1', 'c:cmt_2', 'r:sug_1']));
    const s = (exportBook(d) as { sections: Rec[] }).sections[0]!;
    expect(strays(s)).toEqual([]);
    expect(ids(s.comments as { id: string }[])).toEqual(['cmt_1', 'cmt_2']);
    expect((s.comments as Rec[])[0]!.replies).toHaveLength(1);
    expect(s.title).toBe('Renamed');
    // the writer deletes a note: gone, the field main copied with it
    deleteSectionComment(d, secAt(d), 'cmt_2');
    expect(ids(readSectionComments(secAt(d)))).toEqual(['cmt_1']);
    expect(secAt(d).has('c:cmt_2')).toBe(false);
    expect(ids((exportBook(d) as { sections: Rec[] }).sections[0]!.comments as { id: string }[])).toEqual(['cmt_1']);
  });

  it('a section main inserted (a split\'s new half, a duplicate) carrying the notes as fields reads with its notes', () => {
    const d = withNotes();
    const k0 = sectionKeys(d)[0]!;
    const copy = { ...structuredClone(mainPlain(d, k0)), id: 'sec-copy' };
    // main's stored() (sections.ts:254-262) sets every field as it is: the same as inserting the fields beside
    const fields = Object.fromEntries(Object.entries(copy).filter(([k]) => /^[cr]:/.test(k)));
    const rest = Object.fromEntries(Object.entries(copy).filter(([k]) => !/^[cr]:/.test(k)));
    const [nk] = insertSectionsAt(d, 1, [rest]);
    const m = sectionByKey(d, nk!) as Y.Map<unknown>;
    d.transact(() => {
      for (const [k, v] of Object.entries(fields)) m.set(mainEscKey(k), v);
    });
    expect(ids(readSectionComments(m))).toEqual(['cmt_1', 'cmt_2']);
    expect(ids(readSectionRevisions(m))).toEqual(['sug_1']);
    expect(strays((exportBook(d) as { sections: Rec[] }).sections[1]!)).toEqual([]);
  });

  it('a note both as an entry and as a field: the newer copy wins (updatedAt, else createdAt); a tie keeps the entry', () => {
    const d = withNotes();
    const k0 = sectionKeys(d)[0]!;
    // the old tab's copies, as it holds them (its view stays as it was)
    const frozen = mainPlain(d, k0);
    // the new tab replies and resolves (each a newer updatedAt); its write takes away any copy then in the map
    addCommentReply(d, secAt(d), 'cmt_1', 'a later reply');
    setCommentResolved(d, secAt(d), 'cmt_2', true);
    // then the old tab writes its stale copies back (main's writeFields: a retitle from its own view)
    mainWriteFields(d, k0, { ...structuredClone(frozen), title: 'Renamed' }, { ...structuredClone(frozen), title: 'x' });
    const m = secAt(d);
    expect(m.has('c:cmt_1')).toBe(true);
    const now = readSectionComments(m);
    expect(now.find((c) => c.id === 'cmt_1')!.replies).toHaveLength(2); // the entry is newer
    expect(now.find((c) => c.id === 'cmt_2')!.resolved).toBe(true);
    // a copy as new as the entry (the same updatedAt) loses to the entry
    const tie = structuredClone((m.get('~c:cmt_1') as Y.Map<unknown>).toJSON()) as Rec;
    tie.body = 'the same moment';
    m.set('c:cmt_1', tie);
    expect(readSectionComments(m).find((c) => c.id === 'cmt_1')!.body).toBe('note cmt_1');
    // a copy newer than the entry wins
    const newer = { ...tie, body: 'edited in the old tab', updatedAt: '2030-01-01T00:00:00.000Z' };
    m.set('c:cmt_1', newer);
    expect(readSectionComments(m).find((c) => c.id === 'cmt_1')!.body).toBe('edited in the old tab');
  });

  it('a book field that only looks like one (c:fake, a non-note value) stays a field', () => {
    const d = new Y.Doc();
    importBook(book([{ 'c:fake': { a: 1 }, 'r:': 'x', comments: [comment('cmt_1', 'road')] }]), d);
    const s = (exportBook(d) as { sections: Rec[] }).sections[0]!;
    expect(s['c:fake']).toEqual({ a: 1 });
    expect(s['r:']).toBe('x');
    expect(ids(s.comments as { id: string }[])).toEqual(['cmt_1']);
  });

  it("the studio's own chapter writer (chop writeFields) folds a section object's fields too", () => {
    const d = withNotes();
    const k0 = sectionKeys(d)[0]!;
    const prev = sectionPlain(d, k0) as Rec;
    const old = mainPlain(d, k0);
    // an operation whose section object came from main's read (no `comments`, the fields instead)
    const plainFromOld: Rec = { ...structuredClone(prev), title: 'Again' };
    delete plainFromOld.comments;
    delete plainFromOld.revisions;
    for (const k of strays(old)) plainFromOld[k] = old[k];
    writeFields(d, k0, plainFromOld, prev);
    const s = (exportBook(d) as { sections: Rec[] }).sections[0]!;
    expect(strays(s)).toEqual([]);
    expect(ids(s.comments as { id: string }[])).toEqual(['cmt_1', 'cmt_2']);
    expect(ids(s.revisions as { id: string }[])).toEqual(['sug_1']);
    expect([...secAt(d).keys()].filter((k) => /^[cr]:/.test(k))).toEqual([]);
  });

  it('a comment the new build adds later sits after the folded ones', () => {
    const d = new Y.Doc();
    importBook(structuredClone(mainExport(withNotes())), d);
    addSectionComment(d, secAt(d), { anchor: at('every'), body: 'new', category: 'general' });
    expect(readSectionComments(secAt(d)).map((c) => c.body)).toEqual(['note cmt_1', 'note cmt_2', 'new']);
  });
});
