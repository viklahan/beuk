import { beforeAll, describe, expect, it } from 'vitest';
import { importBook, exportBook } from '@book/editor/index.js';
import { loadClosure, type Closure } from '../src/closure/index';
import { chopDuplicate, chopSplit, chopMerge, chopUndo } from '../src/chapters/chop';
import { buildAnchor, deleteSectionComment, readSectionComments, resolveAnchor, type AnchorRange } from '../src/revision/model';
import { sectionByKey, sectionKeys } from '@book/editor/index.js';
import type * as Y from 'yjs';
import { fixtures } from './fixtures';

/* The Editorial Revision Studio's notes follow the chapter's words through a split and a merge (fix pass, 2026-12-10),
   as scene cards do: a split sends each comment and suggestion with the words it is on, re-anchored there; a merge
   appends the second chapter's notes after the first's, re-anchored in the joined text; Undo puts both chapters'
   notes back exactly as they were. */

type Rec = Record<string, unknown>;
const t = (k: string) => k;

function makeBook(sections: Rec[]) {
  const f = structuredClone(fixtures('real').find((x) => x.name === 'real/salt-road-standalone')!.book) as Rec;
  f.sections = sections.map((s, i) => ({
    id: `sec-${i + 1}`, kind: 'body', type: 'chapter', title: `Chapter ${i + 1}`, subtitle: '', number: String(i + 1), content: '',
    dropCap: true, smallCaps: true, included: true, plateId: null, plateAlt: '', backdropId: null, backdropStrength: 'whisper',
    htLine1: null, htLine2: '', tocHeading: null, scenes: [], ...s,
  }));
  return f;
}

const comment = (id: string, text: string, quote: string) => {
  const at = text.indexOf(quote);
  return { id, category: 'general', anchor: buildAnchor(text, at, at + quote.length), body: 'note ' + id, replies: [], resolved: false, createdAt: '2026-12-10T00:00:00.000Z', updatedAt: '2026-12-10T00:00:00.000Z' };
};
const suggestion = (id: string, text: string, quote: string, proposed: string) => {
  const at = text.indexOf(quote);
  return { id, kind: 'replace', anchor: buildAnchor(text, at, at + quote.length), original: quote, proposed, createdAt: '2026-12-10T00:00:00.000Z' };
};
/** The words each note stands on, in its chapter's text (null when it does not resolve there). */
const on = (text: string, notes: unknown) =>
  ((notes as { id: string; anchor: AnchorRange }[] | undefined) ?? []).map((n) => {
    const r = resolveAnchor(text, n.anchor);
    return [n.id, r.detached ? null : text.slice(r.start, r.end)];
  });

describe('comments and suggestions through split, merge and Undo', () => {
  let c: Closure;
  beforeAll(async () => {
    c = await loadClosure();
  });

  it('a split sends each note with its words to the new chapter, re-anchored; Undo restores both exactly', () => {
    const content = 'The harbour lay still before dawn.\n\nClara lit the lantern.\n\nThe ferry came in late.\n\nShe counted the passengers twice.';
    const comments = [comment('c1', content, 'harbour'), comment('c2', content, 'ferry')];
    const revisions = [suggestion('s1', content, 'lantern', 'lamp'), suggestion('s2', content, 'passengers', 'travellers')];
    const book = makeBook([{ id: 'ch1', content, comments, revisions }]);
    const { ydoc } = importBook(book);
    const before = structuredClone(exportBook(ydoc).sections) as Rec[];
    const env = { c, ydoc, t, activeId: 'ch1' };

    const done = chopSplit(env, 'ch1', content.indexOf('The ferry'));
    expect(done).not.toBeNull();
    const [a, b] = exportBook(ydoc).sections as Rec[];
    expect(on(String(a!.content), a!.comments)).toEqual([['c1', 'harbour']]);
    expect(on(String(a!.content), a!.revisions)).toEqual([['s1', 'lantern']]);
    expect(on(String(b!.content), b!.comments)).toEqual([['c2', 'ferry']]);
    expect(on(String(b!.content), b!.revisions)).toEqual([['s2', 'passengers']]);
    // re-anchored: the stored offsets are the new chapter's, not the old one's
    const s2 = (b!.revisions as { anchor: AnchorRange }[])[0]!.anchor;
    expect(String(b!.content).slice(s2.start, s2.end)).toBe('passengers');

    expect(chopUndo(env, done!.rec, () => true).ok).toBe(true);
    expect(exportBook(ydoc).sections).toEqual(before);
  });

  it('a merge appends the second chapter\'s notes after the first\'s, re-anchored in the joined text; Undo restores both exactly', () => {
    const t1 = 'Clara lit the lantern.\n\nThe harbour lay still.';
    const t2 = 'The ferry came in late.\n\nShe counted the passengers.';
    const book = makeBook([
      { id: 'ch1', content: t1, comments: [comment('a1', t1, 'harbour')], revisions: [suggestion('as1', t1, 'lantern', 'lamp')] },
      { id: 'ch2', content: t2, comments: [comment('b1', t2, 'ferry')], revisions: [suggestion('bs1', t2, 'passengers', 'travellers')] },
    ]);
    const { ydoc } = importBook(book);
    const before = structuredClone(exportBook(ydoc).sections) as Rec[];
    const env = { c, ydoc, t, activeId: 'ch1' };

    const done = chopMerge(env, 'ch1');
    expect(done).not.toBeNull();
    const merged = exportBook(ydoc).sections as Rec[];
    expect(merged).toHaveLength(1);
    const m = merged[0]!;
    expect(on(String(m.content), m.comments)).toEqual([['a1', 'harbour'], ['b1', 'ferry']]);
    expect(on(String(m.content), m.revisions)).toEqual([['as1', 'lantern'], ['bs1', 'passengers']]);
    const bs1 = (m.revisions as { anchor: AnchorRange }[])[1]!.anchor;
    expect(String(m.content).slice(bs1.start, bs1.end)).toBe('passengers');

    expect(chopUndo(env, done!.rec, () => true).ok).toBe(true);
    expect(exportBook(ydoc).sections).toEqual(before);
  });

  // the re-review's M-3 (2026-12-10): a copy's notes are new notes, so the copy merged back never holds one id twice
  it('a duplicate\'s notes get new ids; merged back, every note keeps its own id, and Delete removes only the one', () => {
    const content = 'The harbour lay still before dawn.\n\nThe ferry came in late.';
    const book = makeBook([{ id: 'ch1', content, comments: [comment('c1', content, 'harbour')], revisions: [suggestion('s1', content, 'ferry', 'boat')] }]);
    const { ydoc } = importBook(book);
    const env = { c, ydoc, t, activeId: 'ch1' };
    const done = chopDuplicate(env, 'ch1');
    expect(done).not.toBeNull();
    const [orig, copy] = exportBook(ydoc).sections as Rec[];
    const ids = (s: Rec, f: string) => ((s[f] as Rec[] | undefined) ?? []).map((n) => String(n.id));
    expect(ids(orig!, 'comments')).toEqual(['c1']);
    expect(ids(copy!, 'comments')).toHaveLength(1);
    expect(ids(copy!, 'comments')[0]).not.toBe('c1');
    expect(ids(copy!, 'revisions')).toHaveLength(1);
    expect(ids(copy!, 'revisions')[0]).not.toBe('s1');
    // the copy's notes stand on the same words as the original's
    expect(on(String(copy!.content), copy!.comments).map((x) => x[1])).toEqual(['harbour']);
    // merged back into one chapter: two comments, two ids
    expect(chopMerge({ ...env, activeId: 'ch1' }, 'ch1')).not.toBeNull();
    const sec = sectionByKey(ydoc, sectionKeys(ydoc)[0]!) as unknown as Y.Map<unknown>;
    const cmts = readSectionComments(sec);
    expect(cmts).toHaveLength(2);
    expect(new Set(cmts.map((x) => x.id)).size).toBe(2);
    deleteSectionComment(ydoc, sec, 'c1');
    expect(readSectionComments(sec).map((x) => x.id)).toEqual([cmts[1]!.id]);
  });

  it('merging two chapters whose notes share an id (a copy made before copies got new ids) keeps both, with two ids', () => {
    const t1 = 'Clara lit the lantern.';
    const t2 = 'The ferry came in late.';
    const book = makeBook([
      { id: 'ch1', content: t1, comments: [comment('c1', t1, 'lantern')] },
      { id: 'ch2', content: t2, comments: [comment('c1', t2, 'ferry')] },
    ]);
    const { ydoc } = importBook(book);
    expect(chopMerge({ c, ydoc, t, activeId: 'ch1' }, 'ch1')).not.toBeNull();
    const m = (exportBook(ydoc).sections as Rec[])[0]!;
    const list = m.comments as { id: string }[];
    expect(list).toHaveLength(2);
    expect(list[0]!.id).toBe('c1');
    expect(list[1]!.id).not.toBe('c1');
    expect(on(String(m.content), m.comments).map((x) => x[1])).toEqual(['lantern', 'ferry']);
  });

  it('a chapter with no notes splits and merges with none (no empty arrays written)', () => {
    const content = 'One.\n\nTwo.';
    const { ydoc } = importBook(makeBook([{ id: 'ch1', content }]));
    const env = { c, ydoc, t, activeId: 'ch1' };
    expect(chopSplit(env, 'ch1', content.indexOf('Two'))).not.toBeNull();
    for (const s of exportBook(ydoc).sections as Rec[]) {
      expect(Object.hasOwn(s, 'comments')).toBe(false);
      expect(Object.hasOwn(s, 'revisions')).toBe(false);
    }
  });
});
