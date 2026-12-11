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
import { acceptSuggestions } from '../src/revision/accept';
import { placedSuggestions } from '../src/revision/plugin';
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
      if (op === 'duplicate') expect(all.filter(({ s }) => s === 'ch1').map(({ r }) => r.detached === true), 'the original untouched').toEqual([false]);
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
    expect(acceptSuggestions(t.a.ed, t.a.spine, t.a.sec, null)).toEqual({ accepted: 0, detached: 1 });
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

  it('another tab rewrites a word of its paragraph far from it (the paragraph replaced whole): found in that paragraph, drawn where Accept applies it', async () => {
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

/* Re-review C1, the copies' count (2026-12-11): a record whose positions name nothing this copy of the chapter ever
   held (a backup opened, an import, a split, merge or duplicate) is found by its words and whole context over the
   whole chapter. It carries `occ`: how many times that stood in the chapter when it was recorded (n) and which of
   them it is (k). It is placed only when the chapter holds exactly n now, on the k-th; any other count: detached.
   The refrain here repeats the words and context, not the paragraph (a repeated paragraph is never mapped by a
   carry at all). */
const CORE = 'Again and again the old man smiled at the dog and the boy in the yard today';
const REF = ['Opening words of the chapter.', `First time: ${CORE}.`, `Second time, ${CORE}, once more.`, 'Closing words of the chapter.'].join('\n\n');
const ONE = ['Opening words of the chapter.', `First time: ${CORE}.`, 'Closing words of the chapter.'].join('\n\n');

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
 *  so the records' positions name nothing in it. */
const throughBackup = (ydoc: Y.Doc): Y.Doc => importBook(parseBackup(backupJson(exportBook(ydoc)))!).ydoc;
const sectionsOf = (ydoc: Y.Doc) => exportBook(ydoc).sections as Rec[];
const recsOf = (s: Rec) => (s.revisions as Rec[] | undefined) ?? [];
/** REF with the `n`-th "smiled" (0-based) as `w`. */
const nthReplaced = (text: string, n: number, w: string) => {
  let at = -1;
  for (let i = 0; i <= n; i++) at = text.indexOf('smiled', at + 1);
  return text.slice(0, at) + w + text.slice(at + 'smiled'.length);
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

describe('the copies\' count: a record its positions cannot place is placed only on its own copy, of as many as there were (re-review C1, occ)', () => {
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

  it('a refrain where nothing was rewritten: after a backup round trip it is placed on its own copy (the second), drawn where Accept applies it', async () => {
    const ydoc = bookWith(REF);
    await suggestOn(ydoc, 1);
    cleanupChapters();
    const back = mountOn(throughBackup(ydoc), 'ch1');
    back.setMode('suggest');
    await drawnIsAccepted(back, { accepted: 1, word: 'smiled', proposed: 'XX' });
    expect(back.text()).toBe(nthReplaced(REF, 1, 'XX'));
  });

  for (const via of ['in the session', 'after a backup round trip'] as const)
    for (const op of ['split', 'merge', 'duplicate'] as const) {
      it(`a refrain where nothing was rewritten, a ${op} ${via}: carried to its own copy, drawn where Accept applies it`, async () => {
        let ydoc = bookWith(REF);
        await suggestOn(ydoc, 1);
        cleanupChapters();
        if (via !== 'in the session') ydoc = throughBackup(ydoc);
        // the split's cut after both copies: the first part holds both, and the suggestion is still the second of two
        expect(chop(ydoc, op, 'Closing words'), op).not.toBeNull();
        const holding = sectionsOf(ydoc).filter((s) => recsOf(s).length && !(op === 'duplicate' && s.id === 'ch1'));
        expect(holding.length, op).toBe(1);
        const s = holding[0]!;
        expect(recsOf(s).map((r) => r.detached === true), op).toEqual([false]);
        expect(recsOf(s)[0]!.occ, op).toEqual({ n: 2, k: 1 });
        const ch = mountOn(ydoc, String(s.id));
        ch.setMode('suggest');
        const before = ch.text();
        await drawnIsAccepted(ch, { accepted: 1, word: 'smiled', proposed: 'XX' });
        expect(ch.text()).toBe(nthReplaced(before, 1, 'XX'));
      });
    }

  it('another copy added after the record, then a backup round trip: two where it was made on one, so detached', async () => {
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
