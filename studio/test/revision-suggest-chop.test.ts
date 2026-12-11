import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TextSelection } from '@tiptap/pm/state';
import type { Editor } from '@tiptap/core';
import type * as Y from 'yjs';
import { bodyDoc, exportBook, importBook, sectionByKey, sectionKeys } from '@book/editor/index.js';
import { exportOf } from '../src/book/store';
import { loadClosure, type Closure } from '../src/closure/index';
import { chopDuplicate, chopMerge, chopSplit, chopUndo } from '../src/chapters/chop';
import { acceptSuggestions } from '../src/revision/accept';
import { writeRawRevisions } from '../src/revision/model';
import { placedSuggestions } from '../src/revision/plugin';
import { stubLayout } from './caret-pair';
import { fixtures } from './fixtures';
import { cleanupChapters, key, mountChapter, posOf, tick, type } from './suggest-harness';

/* BEUK:suggest, step 5 (design: "Splits, merges, old builds"). Records in the new form, made by the editor itself in
   Suggest mode, go through a chapter split, a merge and a duplicate; each resulting chapter is then opened and every
   carried suggestion is placed and accepted there, giving what the same edits give in Write mode. A record whose range
   spans the cut is detached, its words kept, and never applied half. */

type Rec = Record<string, unknown>;
const t = (k: string) => k;
let c: Closure;
beforeAll(async () => {
  stubLayout();
  c = await loadClosure();
});
afterEach(cleanupChapters);

function makeBook(sections: Rec[]) {
  const f = structuredClone(fixtures('real').find((x) => x.name === 'real/salt-road-standalone')!.book) as Rec;
  f.sections = sections.map((s, i) => ({
    id: `sec-${i + 1}`, kind: 'body', type: 'chapter', title: `Chapter ${i + 1}`, subtitle: '', number: String(i + 1), content: '',
    dropCap: true, smallCaps: true, included: true, plateId: null, plateAlt: '', backdropId: null, backdropStrength: 'whisper',
    htLine1: null, htLine2: '', tocHeading: null, scenes: [], ...s,
  }));
  return f;
}
const sel = (ed: Editor, from: number, to = from) => ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, from, to)));
const replaceWord = async (ed: Editor, word: string, by: string) => {
  sel(ed, posOf(ed, word, 0), posOf(ed, word, word.length));
  await type(ed, by);
};

/** The records the editor makes for `edits` on `text`, in Suggest mode (the chapter's words unchanged), as a copy of
 *  the book carries them (store.ts exportOf). Task 6: a record's anchors live in its chapter's body doc and no copy
 *  carries them, so the copy is sealed (revision/seal.ts): each record drawn here leaves flagged for its first placing
 *  (`place: 'search'`), which is how records reach another book. (Before Task 4 the raw records travelled with their
 *  spine positions; raw records with `place: 'anchors'` in a book without their anchors would wait for them forever.) */
async function recordsFor(text: string, edits: (ed: Editor) => Promise<void>): Promise<Rec[]> {
  const { ydoc } = importBook(makeBook([{ id: 'src', content: text }]));
  const k = sectionKeys(ydoc)[0]!;
  const ch = mountChapter('', { body: bodyDoc(ydoc, k)!, spine: ydoc, sec: sectionByKey(ydoc, k) as unknown as Y.Map<unknown> });
  ch.setMode('suggest');
  await edits(ch.ed);
  await tick();
  expect(ch.text()).toBe(text);
  const made = ch.raw();
  const copy = ((exportOf(ydoc).sections as Rec[])[0]!.revisions ?? []) as Rec[];
  expect(copy.map((r) => [r.id, r.place, r.detached === true]), 'each drawn, so flagged for search in the copy').toEqual(made.map((r) => [r.id, 'search', false]));
  return copy;
}

/** A chapter with `text` holding `recs`, opened: how many of them are placed, and the text once all are accepted. */
async function openAndAccept(text: string, recs: unknown): Promise<{ placed: number; accepted: string }> {
  const ch = mountChapter(text);
  writeRawRevisions(ch.spine, ch.sec, () => (Array.isArray(recs) ? (recs as Rec[]) : []));
  await tick();
  const placed = placedSuggestions(ch.ed.state).size;
  acceptSuggestions(ch.ed, ch.spine, ch.sec, null);
  return { placed, accepted: ch.text() };
}

const T = 'The harbour lay still before dawn.\n\nClara lit the lantern.\n\nThe ferry came in late.\n\nShe counted the passengers twice.';

describe('new-form suggestions through split, merge and duplicate', () => {
  it('a split sends each with its words; each part placed and accepted gives the Write-mode text; Undo restores exactly', async () => {
    const revisions = await recordsFor(T, async (ed) => {
      await replaceWord(ed, 'lantern', 'lamp');
      sel(ed, posOf(ed, 'lantern', 'lantern.'.length)); // after the full stop, the last words before the cut
      await type(ed, ' Late.');
      sel(ed, posOf(ed, 'ferry', 0) - 'The '.length); // the first words after the cut
      await type(ed, 'Then ');
      await replaceWord(ed, 'passengers', 'travellers');
    });
    expect(revisions).toHaveLength(4);
    const { ydoc } = importBook(makeBook([{ id: 'ch1', content: T, revisions }]));
    const before = structuredClone(exportOf(ydoc).sections) as Rec[];
    const env = { c, ydoc, t, activeId: 'ch1' };
    const done = chopSplit(env, 'ch1', T.indexOf('The ferry'));
    expect(done).not.toBeNull();
    // the parts' records go to another book as a copy carries them (exportOf: sealed; a live record waiting for its
    // chapter's text names a point of this book's body, revision/anchors.ts bodyAt, which a copy never carries)
    const [a, b] = exportOf(ydoc).sections as Rec[];
    expect((a!.revisions as Rec[]).map((r) => r.id)).toEqual([revisions[0]!.id, revisions[1]!.id]);
    expect((b!.revisions as Rec[]).map((r) => r.id)).toEqual([revisions[2]!.id, revisions[3]!.id]);
    expect([...(a!.revisions as Rec[]), ...(b!.revisions as Rec[])].every((r) => r.detached !== true && r.from === null && r.to === null)).toBe(true);
    expect(await openAndAccept(String(a!.content), a!.revisions)).toEqual({ placed: 2, accepted: 'The harbour lay still before dawn.\n\nClara lit the lamp. Late.' });
    expect(await openAndAccept(String(b!.content), b!.revisions)).toEqual({ placed: 2, accepted: 'Then The ferry came in late.\n\nShe counted the travellers twice.' });
    expect(chopUndo(env, done!.rec, () => true).ok).toBe(true);
    expect(exportOf(ydoc).sections, 'as a copy of the book holds it').toEqual(before);
  });

  it('a suggestion across the cut (a join) is detached on the first part with its words kept, and never applied', async () => {
    const text = 'One two three.\n\nFour five six.';
    const revisions = await recordsFor(text, async (ed) => {
      sel(ed, posOf(ed, 'Four', 0));
      await key(ed, 'Backspace');
    });
    expect(revisions).toHaveLength(1);
    const { ydoc } = importBook(makeBook([{ id: 'ch1', content: text, revisions }]));
    expect(chopSplit({ c, ydoc, t, activeId: 'ch1' }, 'ch1', text.indexOf('Four'))).not.toBeNull();
    const [a, b] = exportBook(ydoc).sections as Rec[];
    expect(Object.hasOwn(b!, 'revisions')).toBe(false);
    const kept = (a!.revisions as Rec[])[0]!;
    expect(kept.detached).toBe(true);
    expect(kept.slice).toEqual(revisions[0]!.slice);
    expect(kept.deleted).toBe(revisions[0]!.deleted);
    expect(await openAndAccept(String(a!.content), a!.revisions)).toEqual({ placed: 0, accepted: 'One two three.' });
  });

  it("a merge carries both chapters' suggestions into the joined text; accepted, they give the Write-mode text", async () => {
    const t1 = 'Clara lit the lantern.\n\nThe harbour lay still.';
    const t2 = 'The ferry came in late.\n\nShe counted the passengers.';
    const r1 = await recordsFor(t1, async (ed) => {
      await replaceWord(ed, 'lantern', 'lamp');
      sel(ed, posOf(ed, 'still', 'still.'.length)); // the first chapter's last words
      await type(ed, ' Dawn came.');
    });
    const r2 = await recordsFor(t2, async (ed) => {
      sel(ed, posOf(ed, 'ferry', 0) - 'The '.length); // the second chapter's first words
      await type(ed, 'Then ');
      await replaceWord(ed, 'passengers', 'travellers');
    });
    const { ydoc } = importBook(makeBook([{ id: 'ch1', content: t1, revisions: r1 }, { id: 'ch2', content: t2, revisions: r2 }]));
    const before = structuredClone(exportOf(ydoc).sections) as Rec[];
    const env = { c, ydoc, t, activeId: 'ch1' };
    const done = chopMerge(env, 'ch1');
    expect(done).not.toBeNull();
    const m = (exportOf(ydoc).sections as Rec[])[0]!; // as a copy carries them (see the split above)
    expect((m.revisions as Rec[]).map((r) => r.id)).toEqual([...r1, ...r2].map((r) => r.id));
    // the merge puts its own scene break between the two (chopMergePlan); the edits land as in Write mode
    const joined = String(m.content);
    expect(joined).toBe('Clara lit the lantern.\n\nThe harbour lay still.\n\n***\n\nThe ferry came in late.\n\nShe counted the passengers.');
    expect(await openAndAccept(joined, m.revisions)).toEqual({
      placed: 4,
      accepted: 'Clara lit the lamp.\n\nThe harbour lay still. Dawn came.\n\n***\n\nThen The ferry came in late.\n\nShe counted the travellers.',
    });
    expect(chopUndo(env, done!.rec, () => true).ok).toBe(true);
    expect(exportOf(ydoc).sections, 'as a copy of the book holds it').toEqual(before);
  });

  it("a duplicate's suggestions are new ones (new ids, no positions) placed in the copy; the original's are untouched", async () => {
    const revisions = await recordsFor(T, async (ed) => {
      await replaceWord(ed, 'lantern', 'lamp');
      await replaceWord(ed, 'passengers', 'travellers');
    });
    const { ydoc } = importBook(makeBook([{ id: 'ch1', content: T, revisions }]));
    expect(chopDuplicate({ c, ydoc, t, activeId: 'ch1' }, 'ch1')).not.toBeNull();
    const [orig, copy] = exportBook(ydoc).sections as Rec[];
    expect(orig!.revisions).toEqual(revisions);
    const cr = copy!.revisions as Rec[];
    expect(cr.map((r) => r.id).some((id) => revisions.some((r) => r.id === id))).toBe(false);
    expect(cr.every((r) => r.from === null && r.to === null)).toBe(true);
    expect(await openAndAccept(String(copy!.content), cr)).toEqual({
      placed: 2,
      accepted: 'The harbour lay still before dawn.\n\nClara lit the lamp.\n\nThe ferry came in late.\n\nShe counted the travellers twice.',
    });
  });
});
