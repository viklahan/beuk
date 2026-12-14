import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { TextSelection } from '@tiptap/pm/state';
import type { Editor } from '@tiptap/core';
import { prosemirrorToYXmlFragment } from 'y-prosemirror';
import { bodyDoc, exportBook, importBook, sectionByKey, sectionKeys, toDoc } from '@book/editor/index.js';
import { loadClosure, type Closure } from '../src/closure/index';
import { chopDuplicate, chopMerge, chopSplit } from '../src/chapters/chop';
import { applyTextEdit, editorText } from '../src/editor/insert';
import { backupJson, parseBackup } from '../src/book/backup';
import { exportOf } from '../src/book/store';
import { acceptSuggestions } from '../src/revision/accept';
import { readAnchor } from '../src/revision/anchors';
import { placedSuggestions } from '../src/revision/plugin';
import { listedDetached } from '../src/revision/RevisionBar';
import { stubLayout } from './caret-pair';
import { fixtures } from './fixtures';
import { cleanupChapters, key, mountChapter, tick, type } from './suggest-harness';

/* BEUK:suggest, review fix pass C1 (2026-12-11): the rescue fails closed. Accept only ever changes the words a
   suggestion was made on. Its positions, when they name words still there, must hold its deleted words, else it is
   detached; only when they name nothing (the words written anew) is it found by its words and its whole stored
   context, and only when they stand exactly once. What the page draws is what Accept would apply. */

type Rec = Record<string, unknown>;
let c: Closure;
beforeAll(async () => {
  stubLayout();
  c = await loadClosure();
});
afterEach(cleanupChapters);

const sel = (ed: Editor, from: number, to = from) => ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, from, to)));
/** The n-th place (0-based) of `word` in the editor, plus k. */
function nth(ed: Editor, word: string, n: number, k = 0): number {
  const hits: number[] = [];
  ed.state.doc.descendants((node, pos) => {
    if (!node.isText) return;
    for (let i = node.text!.indexOf(word); i !== -1; i = node.text!.indexOf(word, i + 1)) hits.push(pos + i);
  });
  if (hits[n] === undefined) throw new Error(`no ${word} #${n}`);
  return hits[n]! + k;
}
function twoTabs(text: string) {
  const a = mountChapter(text, { author: 'dev_a' });
  const bodyB = new Y.Doc();
  Y.applyUpdate(bodyB, Y.encodeStateAsUpdate(a.body));
  const spineB = new Y.Doc();
  Y.applyUpdate(spineB, Y.encodeStateAsUpdate(a.spine));
  const k = [...a.spine.getMap('sections').keys()][0]!;
  const b = mountChapter(text, { author: 'dev_b', body: bodyB, spine: spineB, sec: spineB.getMap('sections').get(k) as Y.Map<unknown> });
  const link = (x: Y.Doc, y: Y.Doc) =>
    x.on('update', (u: Uint8Array, origin: unknown) => {
      if (origin !== 'remote') Y.applyUpdate(y, u, 'remote');
    });
  link(a.body, bodyB);
  link(bodyB, a.body);
  link(a.spine, spineB);
  link(spineB, a.spine);
  return { a, b };
}
/** Another tab writes the chapter's words anew: every item replaced, the words as `text` (a whole-chapter replace;
 *  prosemirrorToYXmlFragment alone would keep the paragraphs whose words did not change). */
const anew = (tab: { body: Y.Doc; frag: Y.XmlFragment }, text: string) =>
  tab.body.transact(() => {
    tab.frag.delete(0, tab.frag.length);
    prosemirrorToYXmlFragment(toDoc(text) as never, tab.frag as never);
  });
/** The words each drawn suggestion covers (its range in the page). */
const drawn = (ed: Editor) => [...placedSuggestions(ed.state).values()].map((p) => ed.state.doc.textBetween(p.from, p.to));

/** What the page draws is what Accept applies: the drawn ranges' words (each one, before Accept), Accept's counts,
 *  and the chapter after it, which must be the drawn words replaced by the proposal (or unchanged when none drawn). */
async function drawnIsAccepted(ch: { ed: Editor; spine: Y.Doc; sec: Y.Map<unknown>; text: () => string }, want: { accepted: 0 } | { accepted: 1; word: string; proposed: string }) {
  await tick();
  const placed = [...placedSuggestions(ch.ed.state).values()];
  const before = ch.ed.state.doc;
  const beforeText = ch.text();
  const res = acceptSuggestions(ch.ed, ch.spine, ch.sec, null);
  await tick();
  if (want.accepted === 0) {
    expect(placed, 'drawn').toEqual([]);
    expect(res.accepted).toBe(0);
    expect(ch.text()).toBe(beforeText);
    return;
  }
  expect(placed.map((p) => before.textBetween(p.from, p.to)), 'drawn').toEqual([want.word]);
  expect(res).toEqual({ accepted: 1, detached: 0 });
  // exactly the drawn range changed: the words before and after it are the same
  const p = placed[0]!;
  const after = ch.ed.state.doc;
  expect(after.textBetween(0, p.from, '\n'), 'before the drawn range').toBe(before.textBetween(0, p.from, '\n'));
  const tail = before.content.size - p.to;
  expect(after.textBetween(after.content.size - tail, after.content.size, '\n'), 'after the drawn range').toBe(before.textBetween(p.to, before.content.size, '\n'));
  expect(after.textBetween(p.from, after.content.size - tail)).toBe(want.proposed);
}

/* Re-review C1 (R1): a paragraph repeated word for word (a refrain), so the suggested words with their whole 24
   characters of context stand twice. Rewriting one copy must never send its suggestion to the other. */
const PAR = 'Again and again the old man smiled at the dog and the boy in the yard today.';
const REP = ['Opening words of the chapter.', PAR, PAR, 'Closing words of the chapter.'].join('\n\n');

describe('a refrain: rewriting the suggested copy never moves the suggestion to the other (re-review R1)', () => {
  for (const rewrite of ['beamed', 'smiles'] as const) {
    it(`R1a: the writer rewrites the words in Write mode ("${rewrite}"): detached, the other copy untouched`, async () => {
      const ch = mountChapter(REP);
      ch.setMode('suggest');
      sel(ch.ed, nth(ch.ed, 'smiled', 0), nth(ch.ed, 'smiled', 0, 6));
      await type(ch.ed, 'XX');
      ch.setMode('write');
      sel(ch.ed, nth(ch.ed, 'smiled', 0), nth(ch.ed, 'smiled', 0, 6));
      await type(ch.ed, rewrite);
      ch.setMode('suggest');
      await tick();
      await drawnIsAccepted(ch, { accepted: 0 });
      expect(ch.text()).toBe(REP.replace('smiled', rewrite));
    });
  }

  it('R1b: another tab rewrites them: detached, the other copy untouched', async () => {
    const t = twoTabs(REP);
    t.a.setMode('suggest');
    sel(t.a.ed, nth(t.a.ed, 'smiled', 0), nth(t.a.ed, 'smiled', 0, 6));
    await key(t.a.ed, 'Backspace');
    sel(t.b.ed, nth(t.b.ed, 'smiled', 0), nth(t.b.ed, 'smiled', 0, 6));
    await type(t.b.ed, 'beamed');
    await tick();
    await drawnIsAccepted(t.a, { accepted: 0 });
    expect(t.a.text()).toBe(REP.replace('smiled', 'beamed'));
  });

  it('R1c: another tab writes the whole chapter anew with the first copy rewritten: never the other copy', async () => {
    const t = twoTabs(REP);
    t.a.setMode('suggest');
    sel(t.a.ed, nth(t.a.ed, 'smiled', 0), nth(t.a.ed, 'smiled', 0, 6));
    await type(t.a.ed, 'XX');
    const next = REP.replace('smiled', 'beamed');
    anew(t.b, next);
    await tick();
    await drawnIsAccepted(t.a, { accepted: 0 });
    expect(t.a.text()).toBe(next);
  });

  it('R1 through a split, a merge and a duplicate: a suggestion whose words were rewritten is detached, never carried to the other copy', async () => {
    const run = async (op: 'split' | 'merge' | 'duplicate') => {
      const f = structuredClone(fixtures('real').find((x) => x.name === 'real/salt-road-standalone')!.book) as Rec;
      const base = { kind: 'body', type: 'chapter', subtitle: '', included: true, scenes: [] };
      f.sections = [
        { ...base, id: 'ch1', title: 'Chapter 1', number: '1', content: REP },
        { ...base, id: 'ch2', title: 'Chapter 2', number: '2', content: 'Another chapter here.' },
      ];
      const { ydoc } = importBook(f);
      const k = sectionKeys(ydoc).find((x) => String((sectionByKey(ydoc, x) as unknown as Y.Map<unknown>).get('id')) === 'ch1')!;
      // the editor on the book's own body, as the studio has it: the records' positions name its words
      const ch = mountChapter(REP, { body: bodyDoc(ydoc, k)!, spine: ydoc, sec: sectionByKey(ydoc, k) as unknown as Y.Map<unknown> });
      ch.setMode('suggest');
      sel(ch.ed, nth(ch.ed, 'smiled', 0), nth(ch.ed, 'smiled', 0, 6));
      await type(ch.ed, 'XX');
      ch.setMode('write');
      sel(ch.ed, nth(ch.ed, 'smiled', 0), nth(ch.ed, 'smiled', 0, 6));
      await type(ch.ed, 'beamed');
      await tick();
      const env = { c, ydoc, t: (s: string) => s, activeId: 'ch1' };
      const content = String((exportBook(ydoc).sections as Rec[])[0]!.content);
      expect(content).toBe(REP.replace('smiled', 'beamed'));
      cleanupChapters();
      const done =
        op === 'split' ? chopSplit(env, 'ch1', content.indexOf(PAR, content.indexOf('beamed'))) : op === 'merge' ? chopMerge(env, 'ch1') : chopDuplicate(env, 'ch1');
      expect(done, op).not.toBeNull();
      const all = (exportBook(ydoc).sections as Rec[]).flatMap((s) => ((s.revisions as Rec[] | undefined) ?? []).map((r) => ({ s: String(s.id), r })));
      // a duplicate leaves the original's record as it was (still not placeable there); the copy's is the one carried
      const recs = op === 'duplicate' ? all.filter(({ s }) => s !== 'ch1') : all;
      // re-check 3: the editor wrote `detached` on the original's record when its words were rewritten (before the
      // duplicate); the duplicate leaves it as it is
      // Task 4: the editor writes it into the record's anchor entry (design "Where things live"), no longer the spine
      const entryDetached = (r: Rec) => (readAnchor(bodyDoc(ydoc, k)!, String(r.id)) as { detached?: boolean } | undefined)?.detached === true;
      if (op === 'duplicate') expect(all.filter(({ s }) => s === 'ch1').map(({ r }) => r.detached === true || entryDetached(r)), 'the original as the editor left it').toEqual([true]);
      expect(recs.length, op).toBeGreaterThan(0);
      expect(recs.every(({ r }) => r.detached === true), `${op}: ${JSON.stringify(recs.map(({ s, r }) => [s, r.detached]))}`).toBe(true);
    };
    await run('split');
    await run('merge');
    await run('duplicate');
  });
});

const RESCUE ='The old man smiled at the dog and the boy.\n\nLater on, the old man smiled at the cat. She left.';

describe('a suggestion whose words were rewritten is detached, never moved onto other words', () => {
  it('the writer rewrites them in Write mode: nothing drawn, Accept changes nothing ("smiled" elsewhere stays)', async () => {
    const ch = mountChapter(RESCUE);
    ch.setMode('suggest');
    sel(ch.ed, nth(ch.ed, 'smiled', 0), nth(ch.ed, 'smiled', 0, 6));
    await type(ch.ed, 'grinned');
    ch.setMode('write');
    sel(ch.ed, nth(ch.ed, 'smiled', 0), nth(ch.ed, 'smiled', 0, 6));
    await type(ch.ed, 'beamed');
    ch.setMode('suggest');
    await tick();
    await tick();
    const before = ch.text();
    expect(before).toBe('The old man beamed at the dog and the boy.\n\nLater on, the old man smiled at the cat. She left.');
    expect(drawn(ch.ed)).toEqual([]);
    expect(acceptSuggestions(ch.ed, ch.spine, ch.sec, null)).toEqual({ accepted: 0, detached: 1 });
    expect(ch.text()).toBe(before);
  });

  it('another tab rewrites them: Accept changes nothing', async () => {
    const t = twoTabs(RESCUE);
    t.a.setMode('suggest');
    sel(t.a.ed, nth(t.a.ed, 'smiled', 0), nth(t.a.ed, 'smiled', 0, 6));
    await key(t.a.ed, 'Backspace');
    sel(t.b.ed, nth(t.b.ed, 'smiled', 0), nth(t.b.ed, 'smiled', 0, 6));
    await type(t.b.ed, 'laughed');
    await tick();
    const before = t.a.text();
    expect(drawn(t.a.ed)).toEqual([]);
    expect(acceptSuggestions(t.a.ed, t.a.spine, t.a.sec, null)).toEqual({ accepted: 0, detached: 1 });
    expect(t.a.text()).toBe(before);
    expect(before).toContain('the old man smiled at the cat');
  });

  it('the same sentence twice, the chapter written anew by another tab: two places, so detached', async () => {
    const S = 'The old man smiled at the dog and the boy.';
    const text = [S, S, S, S].join('\n\n');
    const t = twoTabs(text);
    t.a.setMode('suggest');
    sel(t.a.ed, nth(t.a.ed, 'smiled', 1), nth(t.a.ed, 'smiled', 1, 6));
    await type(t.a.ed, 'grinned');
    // another tab writes the chapter anew, the same words (a book-wide Replace elsewhere does this)
    anew(t.b, text);
    await tick();
    expect(drawn(t.a.ed)).toEqual([]);
    // what the writer sees (Task 4 ruling; design "Draw and Accept": "listed in the bar with its words, unplaced"):
    // listed with its words, shown as detached (unplaced and detached are one state), Accept refused and told as detached
    expect(t.a.revisions().map((s) => [s.original, listedDetached(s, placedSuggestions(t.a.ed.state))])).toEqual([['smiled', true]]);
    const res = acceptSuggestions(t.a.ed, t.a.spine, t.a.sec, null);
    expect(res.accepted).toBe(0);
    expect(res.detached + (res.unplaced ?? 0), 'told as detached (acceptedToast)').toBe(1);
    expect(t.a.text()).toBe(text);
  });

  it('written anew whole (every block replaced by another tab): its positions locate nothing, so detached, though its words and context stand once (re-review R1: no whole-chapter search for a tombstone)', async () => {
    const text = 'First para here.\n\nThe old man smiled at the dog and the boy.\n\nLast para.';
    const t = twoTabs(text);
    t.a.setMode('suggest');
    sel(t.a.ed, nth(t.a.ed, 'smiled', 0), nth(t.a.ed, 'smiled', 0, 6));
    await type(t.a.ed, 'grinned');
    const next = 'First para here.\n\nThe old man smiled at the dog and the boy.\n\nLast para, longer now.';
    anew(t.b, next);
    await tick();
    await drawnIsAccepted(t.a, { accepted: 0 });
    expect(t.a.text()).toBe(next);
  });

  it('another tab rewrites a word of its paragraph far from it (the paragraph replaced whole): followed by that tab (the unchanged start of the paragraph), drawn where Accept applies it', async () => {
    const LONG = 'The old man smiled at the dog and the boy, while far away along the quiet shore the boats came in.';
    const text = ['First para here.', LONG, 'Last para.'].join('\n\n');
    const t = twoTabs(text);
    t.a.setMode('suggest');
    sel(t.a.ed, nth(t.a.ed, 'smiled', 0), nth(t.a.ed, 'smiled', 0, 6));
    await type(t.a.ed, 'grinned');
    applyTextEdit(t.b.ed, { text: editorText(t.b.ed).text.replace('boats', 'ships'), start: 0, end: 0 });
    await tick();
    await tick();
    const next = text.replace('boats', 'ships');
    expect(t.a.text()).toBe(next);
    await drawnIsAccepted(t.a, { accepted: 1, word: 'smiled', proposed: 'grinned' });
    expect(t.a.text()).toBe(next.replace('smiled', 'grinned'));
  });

  it('a split that puts the same words in the other half: the rewritten suggestion is not carried onto them', async () => {
    const ch = mountChapter(RESCUE);
    ch.setMode('suggest');
    sel(ch.ed, nth(ch.ed, 'smiled', 0), nth(ch.ed, 'smiled', 0, 6));
    await key(ch.ed, 'Backspace');
    ch.setMode('write');
    sel(ch.ed, nth(ch.ed, 'smiled', 0), nth(ch.ed, 'smiled', 0, 6));
    await type(ch.ed, 'beamed');
    const content = ch.text();
    const revisions = ch.raw();
    const f = structuredClone(fixtures('real').find((x) => x.name === 'real/salt-road-standalone')!.book) as Rec;
    f.sections = [{ id: 'ch1', kind: 'body', type: 'chapter', title: 'Chapter 1', subtitle: '', number: '1', content, revisions, included: true, scenes: [] }];
    const { ydoc } = importBook(f);
    expect(chopSplit({ c, ydoc, t: (k: string) => k, activeId: 'ch1' }, 'ch1', content.indexOf('Later'))).not.toBeNull();
    const [a, b] = exportBook(ydoc).sections as Rec[];
    expect(Object.hasOwn(b!, 'revisions')).toBe(false);
    expect(((a!.revisions as Rec[]) ?? []).every((r) => r.detached === true)).toBe(true);
  });
});

/* Re-review C1, one rule for every search (2026-12-11, re-check 2). A search cannot tell "my copy, rewritten" from
   "another copy": the k-th of n relocated the ambiguity (a refrain within one paragraph; two refrain paragraphs
   swapped before a backup). So a record is placed by a search (the block search after its words were deleted, the
   whole-chapter search for positions this copy never held) only when it was unique when recorded, widened or
   carried (`occ.n === 1`) AND its words with their whole context stand exactly once in the chapter now. Anything else
   is detached, never moved. Positions that name the words still there are unaffected. The cost, stated: a
   suggestion on repeated text survives only while its own positions live (a backup round trip, a split, merge or
   duplicate, another tab's paragraph replace: detached). */
const CORE = 'Again and again the old man smiled at the dog and the boy in the yard today';
const REF = ['Opening words of the chapter.', `First time: ${CORE}.`, `Second time, ${CORE}, once more.`, 'Closing words of the chapter.'].join('\n\n');
const ONE = ['Opening words of the chapter.', `First time: ${CORE}.`, 'Closing words of the chapter.'].join('\n\n');
/* The reviewer's stanza: one paragraph (Poem mode's lines, joined by a line break), the same line three times. */
const LINE = 'And the rain fell on the roof all night long';
const POEM = ['Opening words of the chapter.', ['The first line is here.', LINE, LINE, LINE, 'The last line is here.'].join('\n'), 'Closing words of the chapter.'].join('\n\n');

function bookWith(content: string): Y.Doc {
  const f = structuredClone(fixtures('real').find((x) => x.name === 'real/salt-road-standalone')!.book) as Rec;
  const base = { kind: 'body', type: 'chapter', subtitle: '', included: true, scenes: [] };
  f.sections = [
    { ...base, id: 'ch1', title: 'Chapter 1', number: '1', content },
    { ...base, id: 'ch2', title: 'Chapter 2', number: '2', content: 'Another chapter here.' },
  ];
  return importBook(f).ydoc;
}
const keyOf = (ydoc: Y.Doc, id: string) => sectionKeys(ydoc).find((x) => String((sectionByKey(ydoc, x) as unknown as Y.Map<unknown>).get('id')) === id)!;
/** An editor on the book's own body of section `id`, as the studio has it. */
function mountOn(ydoc: Y.Doc, id: string) {
  const k = keyOf(ydoc, id);
  return mountChapter('', { body: bodyDoc(ydoc, k)!, spine: ydoc, sec: sectionByKey(ydoc, k) as unknown as Y.Map<unknown> });
}
/** The book through a backup file and back (backupJson, parseBackup, opened as a new book): every body written anew,
 *  so the records' positions name nothing in it. Taken the way the studio takes one (store.ts exportOf: the copy
 *  that leaves the tab, sealed on the copy, Task 6): a record's anchors live in its chapter's body and no copy carries
 *  them, so a drawn record leaves flagged for its first placing and an unplaced one detached (revision/seal.ts). */
const throughBackup = (ydoc: Y.Doc): Y.Doc => importBook(parseBackup(backupJson(exportOf(ydoc)))!).ydoc;
const sectionsOf = (ydoc: Y.Doc) => exportBook(ydoc).sections as Rec[];
const recsOf = (s: Rec) => (s.revisions as Rec[] | undefined) ?? [];
/** `text` with the `n`-th `word` (0-based) as `w`. */
const nthReplaced = (text: string, n: number, w: string, word = 'smiled') => {
  let at = -1;
  for (let i = 0; i <= n; i++) at = text.indexOf(word, at + 1);
  return text.slice(0, at) + w + text.slice(at + word.length);
};
/** A suggestion "XX" for the `n`-th "smiled" of ch1, made in an editor on the book's body. */
async function suggestOn(ydoc: Y.Doc, n: number) {
  const ch = mountOn(ydoc, 'ch1');
  ch.setMode('suggest');
  sel(ch.ed, nth(ch.ed, 'smiled', n), nth(ch.ed, 'smiled', n, 6));
  await type(ch.ed, 'XX');
  await tick();
  return ch;
}
const chop = (ydoc: Y.Doc, op: 'split' | 'merge' | 'duplicate', cutBefore: string) => {
  const env = { c, ydoc, t: (s: string) => s, activeId: 'ch1' };
  const content = String(sectionsOf(ydoc)[0]!.content);
  return op === 'split' ? chopSplit(env, 'ch1', content.indexOf(cutBefore)) : op === 'merge' ? chopMerge(env, 'ch1') : chopDuplicate(env, 'ch1');
};
/** The one section holding the record after `op` (a duplicate's copy, not the original). */
const holdingAfter = (ydoc: Y.Doc, op: 'split' | 'merge' | 'duplicate') => {
  const holding = sectionsOf(ydoc).filter((s) => recsOf(s).length && !(op === 'duplicate' && s.id === 'ch1'));
  expect(holding.length, op).toBe(1);
  return holding[0]!;
};

describe('one rule for every search: placed only when unique when recorded and unique now (re-review C1, re-check 2)', () => {
  /* the reviewer's route 1: a refrain inside one block; the block search took the other line */
  for (const rewrite of ['fall', 'fills'] as const) {
    it(`a stanza with the line three times: Write mode rewrites the suggested line's word ("${rewrite}"): detached, the other lines untouched`, async () => {
      const ch = mountChapter(POEM);
      ch.setMode('suggest');
      sel(ch.ed, nth(ch.ed, 'fell', 1), nth(ch.ed, 'fell', 1, 4));
      await type(ch.ed, 'XX');
      ch.setMode('write');
      sel(ch.ed, nth(ch.ed, 'fell', 1), nth(ch.ed, 'fell', 1, 4));
      await type(ch.ed, rewrite);
      ch.setMode('suggest');
      await tick();
      const next = nthReplaced(POEM, 1, rewrite, 'fell');
      expect(ch.text()).toBe(next);
      await drawnIsAccepted(ch, { accepted: 0 });
      expect(ch.text()).toBe(next);
    });
  }

  it("the stanza: another tab rewrites the suggested line's word: detached, the other lines untouched", async () => {
    const t = twoTabs(POEM);
    t.a.setMode('suggest');
    sel(t.a.ed, nth(t.a.ed, 'fell', 1), nth(t.a.ed, 'fell', 1, 4));
    await key(t.a.ed, 'Backspace');
    sel(t.b.ed, nth(t.b.ed, 'fell', 1), nth(t.b.ed, 'fell', 1, 4));
    await type(t.b.ed, 'fall');
    await tick();
    const next = nthReplaced(POEM, 1, 'fall', 'fell');
    expect(t.a.text()).toBe(next);
    await drawnIsAccepted(t.a, { accepted: 0 });
    expect(t.a.text()).toBe(next);
  });

  it("the stanza: another tab's tool rewrites the paragraph (the suggested line's word changed): detached, the other lines untouched", async () => {
    const t = twoTabs(POEM);
    t.a.setMode('suggest');
    sel(t.a.ed, nth(t.a.ed, 'fell', 1), nth(t.a.ed, 'fell', 1, 4));
    await type(t.a.ed, 'XX');
    const cur = editorText(t.b.ed).text;
    const at = cur.indexOf('fell', cur.indexOf('fell') + 1);
    applyTextEdit(t.b.ed, { text: cur.slice(0, at) + 'fall' + cur.slice(at + 4), start: 0, end: 0 });
    await tick();
    await tick();
    const next = nthReplaced(POEM, 1, 'fall', 'fell');
    expect(t.a.text()).toBe(next);
    await drawnIsAccepted(t.a, { accepted: 0 });
    expect(t.a.text()).toBe(next);
  });

  /* the reviewer's route 2: two refrain paragraphs swapped, then a backup; the count was right, k named the other */
  it('two refrain paragraphs swapped in Write mode, then a backup round trip: detached, both copies untouched', async () => {
    const ydoc = bookWith(REF);
    const ch = await suggestOn(ydoc, 1);
    ch.setMode('write');
    const parts = editorText(ch.ed).text.split('\n\n');
    applyTextEdit(ch.ed, { text: [parts[0], parts[2], parts[1], parts[3]].join('\n\n'), start: 0, end: 0 });
    await tick();
    cleanupChapters();
    const y2 = throughBackup(ydoc);
    const swapped = String(sectionsOf(y2)[0]!.content);
    expect(swapped.indexOf('Second time')).toBeLessThan(swapped.indexOf('First time'));
    const back = mountOn(y2, 'ch1');
    back.setMode('suggest');
    await drawnIsAccepted(back, { accepted: 0 });
    expect(back.text()).toBe(swapped);
  });

  it('a refrain, the suggested copy rewritten, then a backup round trip: detached, the other copy untouched', async () => {
    const ydoc = bookWith(REF);
    const ch = await suggestOn(ydoc, 0);
    ch.setMode('write');
    sel(ch.ed, nth(ch.ed, 'smiled', 0), nth(ch.ed, 'smiled', 0, 6));
    await type(ch.ed, 'beamed');
    await tick();
    cleanupChapters();
    const next = nthReplaced(REF, 0, 'beamed');
    const y2 = throughBackup(ydoc);
    expect(String(sectionsOf(y2)[0]!.content)).toBe(next);
    const back = mountOn(y2, 'ch1');
    back.setMode('suggest');
    await drawnIsAccepted(back, { accepted: 0 });
    expect(back.text()).toBe(next);
  });

  for (const op of ['split', 'merge', 'duplicate'] as const) {
    it(`the same, then a ${op}: detached, never carried onto the other copy`, async () => {
      const ydoc = bookWith(REF);
      const ch = await suggestOn(ydoc, 0);
      ch.setMode('write');
      sel(ch.ed, nth(ch.ed, 'smiled', 0), nth(ch.ed, 'smiled', 0, 6));
      await type(ch.ed, 'beamed');
      await tick();
      cleanupChapters();
      const y2 = throughBackup(ydoc);
      expect(chop(y2, op, 'Second time'), op).not.toBeNull();
      const all = sectionsOf(y2).flatMap((s) => recsOf(s).map((r) => ({ s: String(s.id), r })));
      const recs = op === 'duplicate' ? all.filter(({ s }) => s !== 'ch1') : all;
      expect(recs.length, op).toBe(1);
      expect(recs[0]!.r.detached, `${op}: ${JSON.stringify(recs.map(({ s, r }) => [s, r.detached]))}`).toBe(true);
    });
  }

  /* The price of the one rule, pinned so it is seen: a suggestion on repeated text whose words were NOT rewritten is
     detached once its own positions are gone (it was placed on its own copy by the k-th rule; that rule is gone
     because a reorder makes the k-th another copy, and nothing in the text tells the two apart). */
  it('a refrain where nothing was rewritten: after a backup round trip it is detached (repeated text survives only on its own positions)', async () => {
    const ydoc = bookWith(REF);
    const ch = await suggestOn(ydoc, 1);
    expect(ch.raw().map((r) => (r.occ as Rec | undefined)?.n)).toEqual([2]);
    cleanupChapters();
    const back = mountOn(throughBackup(ydoc), 'ch1');
    back.setMode('suggest');
    await drawnIsAccepted(back, { accepted: 0 });
    expect(back.text()).toBe(REF);
  });

  for (const op of ['split', 'merge', 'duplicate'] as const) {
    it(`a refrain where nothing was rewritten, a ${op}: detached (the same price)`, async () => {
      const ydoc = bookWith(REF);
      await suggestOn(ydoc, 1);
      cleanupChapters();
      expect(chop(ydoc, op, 'Closing words'), op).not.toBeNull();
      const s = holdingAfter(ydoc, op);
      expect(recsOf(s).map((r) => r.detached === true), op).toEqual([true]);
    });
  }

  /* what the rule keeps: a suggestion on words that stand once */
  it('a suggestion on words that stand once survives a backup round trip: placed, drawn where Accept applies it', async () => {
    const ydoc = bookWith(ONE);
    const ch = await suggestOn(ydoc, 0);
    expect(ch.raw().map((r) => (r.occ as Rec | undefined)?.n)).toEqual([1]);
    cleanupChapters();
    const back = mountOn(throughBackup(ydoc), 'ch1');
    back.setMode('suggest');
    await drawnIsAccepted(back, { accepted: 1, word: 'smiled', proposed: 'XX' });
    expect(back.text()).toBe(nthReplaced(ONE, 0, 'XX'));
  });

  for (const via of ['in the session', 'after a backup round trip'] as const)
    for (const op of ['split', 'merge', 'duplicate'] as const) {
      it(`a suggestion on words that stand once, a ${op} ${via}: carried, drawn where Accept applies it`, async () => {
        let ydoc = bookWith(ONE);
        await suggestOn(ydoc, 0);
        cleanupChapters();
        if (via !== 'in the session') ydoc = throughBackup(ydoc);
        expect(chop(ydoc, op, 'Closing words'), op).not.toBeNull();
        const s = holdingAfter(ydoc, op);
        expect(recsOf(s).map((r) => r.detached === true), op).toEqual([false]);
        expect((recsOf(s)[0]!.occ as Rec).n, op).toBe(1);
        const ch = mountOn(ydoc, String(s.id));
        ch.setMode('suggest');
        const before = ch.text();
        await drawnIsAccepted(ch, { accepted: 1, word: 'smiled', proposed: 'XX' });
        expect(ch.text()).toBe(nthReplaced(before, 0, 'XX'));
      });
    }

  it("a suggestion on words that stand once, another tab's tool replacing its paragraph: followed by that tab (the paragraph's unchanged end), placed there", async () => {
    const t = twoTabs(ONE);
    t.a.setMode('suggest');
    sel(t.a.ed, nth(t.a.ed, 'smiled', 0), nth(t.a.ed, 'smiled', 0, 6));
    await type(t.a.ed, 'XX');
    applyTextEdit(t.b.ed, { text: editorText(t.b.ed).text.replace('First time:', 'The first time:'), start: 0, end: 0 });
    await tick();
    await tick();
    const next = ONE.replace('First time:', 'The first time:');
    expect(t.a.text()).toBe(next);
    await drawnIsAccepted(t.a, { accepted: 1, word: 'smiled', proposed: 'XX' });
    expect(t.a.text()).toBe(nthReplaced(next, 0, 'XX'));
  });

  it('another copy added after the record, then a backup round trip: two now, so detached', async () => {
    const ydoc = bookWith(ONE);
    const ch = await suggestOn(ydoc, 0);
    ch.setMode('write');
    applyTextEdit(ch.ed, { text: editorText(ch.ed).text.replace('Closing words', `Second time, ${CORE}, once more.\n\nClosing words`), start: 0, end: 0 });
    await tick();
    cleanupChapters();
    const y2 = throughBackup(ydoc);
    expect(String(sectionsOf(y2)[0]!.content)).toBe(REF);
    const back = mountOn(y2, 'ch1');
    back.setMode('suggest');
    await drawnIsAccepted(back, { accepted: 0 });
    expect(back.text()).toBe(REF);
  });
});
