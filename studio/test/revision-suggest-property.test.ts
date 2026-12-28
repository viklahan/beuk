import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import type { Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';
import { Mapping } from '@tiptap/pm/transform';
import { acceptSuggestions, placeInEditor } from '../src/revision/accept';
import { placedSuggestions } from '../src/revision/plugin';
import { cleanupChapters, key, mountChapter, tick, type } from './suggest-harness';
import { undoManager } from '../src/editor/insert';
import { stubLayout } from './caret-pair';
import { stepWriterOn } from '../src/editor/stepWriter';

/* Accept equivalence as a property (BEUK:suggest, review fix pass I2/m1, 2026-12-11). The design's promise: an edit
   made in Write mode gives exactly the chapter that the same edit made in Suggest mode and then accepted gives (as the
   stored text and as the ProseMirror document), and in Suggest mode the words do not move until Accept.
   Here the documents and the edits are generated, from a seeded generator written for this test (mulberry32; no
   dependency): paragraphs (a heading now and then) of words, some bold or em; an edit is a selection made before
   anything changes (the same positions in both editors), then keys and typed letters one event at a time.
   The seed is fresh each run (BEUK_PROP_SEED fixes it) and printed on a failure with the case's own seed, document
   and edit, so a failure is reproduced exactly. The hand-written cases (revision-suggest-equivalence) stay as named
   regressions. */

beforeAll(stubLayout);
afterEach(cleanupChapters);

/** mulberry32: a small seeded generator (32-bit state), enough to spread cases; not for anything but tests. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
type Rng = () => number;
const int = (r: Rng, lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
const pick = <T,>(r: Rng, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]!;

const WORDS = ['the', 'harbour', 'boat', 'salt', 'road', 'old', 'man', 'smiled', 'at', 'a', 'dog', 'light', 'was', 'grey', 'and', 'we', 'left'] as const;
const LETTERS = 'abcdefghijklmnopqrstuvwxyz ';

function genDoc(r: Rng): string {
  const blocks: string[] = [];
  if (r() < 0.25) blocks.push('# ' + Array.from({ length: int(r, 1, 3) }, () => pick(r, WORDS)).join(' '));
  const n = int(r, 2, 4);
  for (let b = 0; b < n; b++) {
    const words = Array.from({ length: int(r, 3, 8) }, () => {
      const w = pick(r, WORDS);
      const m = r();
      return m < 0.12 ? `**${w}**` : m < 0.22 ? `*${w}*` : w;
    });
    words[0] = words[0]!.replace(/[a-z]/, (c) => c.toUpperCase());
    blocks.push(words.join(' ') + '.');
  }
  return blocks.join('\n\n');
}

/** `caret`: put the caret at `w` in Write mode, `s` in Suggest mode (the words move in one and not the other). */
/** `caret`: in Suggest mode the words do not move, so the caret goes to `s` (a position in the document as it was);
 *  in Write mode it goes where the editor's own mapping takes that place ('orig': `s` mapped through every change
 *  since the edit began, the normaliser's appended ones included; 'mark': the place `mark` noted after typing, mapped
 *  the same way). Never by adding lengths: a space typed at a paragraph's start is kept in the paragraph's `pre`, not
 *  as a character (property run seed 404433948, case 54: the sum put Write mode's caret one past the typed words, and
 *  Write mode deleted the next letter but one). */
type Action = { k: 'type'; s: string } | { k: 'key'; name: 'Backspace' | 'Delete' | 'Enter' } | { k: 'mark' } | { k: 'caret'; w: 'orig' | 'mark'; s: number };
type Edit = { from: number; to: number; actions: Action[]; label: string };

/** Positions inside textblocks (a caret can be there), in document order. */
function caretPlaces(ed: Editor): number[] {
  const out: number[] = [];
  ed.state.doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    for (let i = 0; i <= node.content.size; i++) out.push(pos + 1 + i);
    return false;
  });
  return out;
}
/** Starts of textblocks after the first (a Backspace there joins). */
function blockStarts(ed: Editor): number[] {
  const out: number[] = [];
  ed.state.doc.descendants((node, pos) => {
    if (node.isTextblock) out.push(pos + 1);
    return !node.isTextblock;
  });
  return out.slice(1);
}
const word = (r: Rng) => Array.from({ length: int(r, 1, 4) }, () => LETTERS[int(r, 0, LETTERS.length - 1)]!).join('');

function genEdit(r: Rng, ed: Editor): Edit {
  const places = caretPlaces(ed);
  const at = pick(r, places);
  const range = () => {
    const a = pick(r, places);
    const b = pick(r, places);
    return a <= b ? [a, b] : [b, a];
  };
  switch (int(r, 0, 10)) {
    case 8:
    case 9: {
      // two suggestions, then an edit at the end of the OLDER one (re-review: the property test never reached it)
      const p1 = at;
      const others = places.filter((x) => x !== p1);
      const p2 = pick(r, others.length ? others : places);
      // the older suggestion's words: no space at either end and none doubled. The normaliser rewrites a block whole
      // when the caret leaves it (a leading space goes into the paragraph's `pre`), and a place inside a block
      // rewritten whole maps to its edge: Write mode's caret could not come back to the end of these words. Spaces
      // at a block's edges are still typed by every other kind of case, whose caret never comes back.
      const a = word(r).split(' ').filter(Boolean).join(' ') || 'q';
      const b = word(r);
      const last = pick(r, ['Backspace', 'Delete', 'type'] as const);
      const c = word(r);
      const tail: Action[] = last === 'type' ? [{ k: 'type', s: c }] : [{ k: 'key', name: last }];
      return {
        from: p1,
        to: p1,
        actions: [{ k: 'type', s: a }, { k: 'mark' }, { k: 'caret', w: 'orig', s: p2 }, { k: 'type', s: b }, { k: 'caret', w: 'mark', s: p1 }, ...tail],
        label: `type "${a}" at ${p1}, "${b}" at ${p2}, then ${last === 'type' ? `type "${c}"` : last} at the end of "${a}"`,
      };
    }
    case 10: {
      // the same as above with the older words' spaces kept: at their edges or doubled (re-check 3, the Minor). The
      // other suggestion goes in the same paragraph, so the caret never leaves it before it comes back: the
      // normaliser rewrites a paragraph only when the caret leaves it, and until then the editor's mapping follows
      // every change exactly
      const p1 = at;
      const $p = ed.state.doc.resolve(p1);
      const same = places.filter((x) => x !== p1 && x >= $p.start() && x <= $p.end());
      const a = pick(r, [' ', '  ', '']) + word(r) + pick(r, [' ', '  ', '']);
      if (!same.length) return { from: p1, to: p1, actions: [{ k: 'type', s: a }], label: `type "${a}" at ${p1}` };
      const p2 = pick(r, same);
      const b = word(r);
      const last = pick(r, ['Backspace', 'Delete', 'type'] as const);
      const c = word(r);
      const tail: Action[] = last === 'type' ? [{ k: 'type', s: c }] : [{ k: 'key', name: last }];
      return {
        from: p1,
        to: p1,
        actions: [{ k: 'type', s: a }, { k: 'mark' }, { k: 'caret', w: 'orig', s: p2 }, { k: 'type', s: b }, { k: 'caret', w: 'mark', s: p1 }, ...tail],
        label: `type "${a}" at ${p1}, "${b}" at ${p2} (same paragraph), then ${last === 'type' ? `type "${c}"` : last} at the end of "${a}"`,
      };
    }
    case 0: {
      const s = word(r);
      return { from: at, to: at, actions: [{ k: 'type', s }], label: `type "${s}" at ${at}` };
    }
    case 1: {
      const [f, t] = range();
      return { from: f!, to: t!, actions: [{ k: 'key', name: 'Backspace' }], label: `Backspace over ${f}-${t}` };
    }
    case 2: {
      const [f, t] = range();
      const s = word(r);
      return { from: f!, to: t!, actions: [{ k: 'type', s }], label: `type "${s}" over ${f}-${t}` };
    }
    case 3:
      return { from: at, to: at, actions: [{ k: 'key', name: 'Enter' }], label: `Enter at ${at}` };
    case 4: {
      const s = blockStarts(ed);
      const p = s.length ? pick(r, s) : at;
      return { from: p, to: p, actions: [{ k: 'key', name: 'Backspace' }], label: `Backspace at ${p}` };
    }
    case 5:
      return { from: at, to: at, actions: [{ k: 'key', name: 'Delete' }], label: `Delete at ${at}` };
    case 6: {
      const s = word(r) + 'q';
      return { from: at, to: at, actions: [{ k: 'type', s }, { k: 'key', name: 'Backspace' }], label: `type "${s}", Backspace at ${at}` };
    }
    default: {
      const a = word(r);
      const b = word(r);
      return { from: at, to: at, actions: [{ k: 'type', s: a }, { k: 'key', name: 'Enter' }, { k: 'type', s: b }], label: `type "${a}", Enter, "${b}" at ${at}` };
    }
  }
}

async function run(ed: Editor, e: Edit, mode: 'write' | 'suggest'): Promise<void> {
  ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, e.from, e.to)));
  // every change since the edit began, as the editor maps it (Write mode's carets follow it)
  const maps = new Mapping();
  const onTr = ({ transaction, appendedTransactions }: { transaction: { mapping: Mapping }; appendedTransactions: { mapping: Mapping }[] }) => {
    maps.appendMapping(transaction.mapping);
    for (const t of appendedTransactions) maps.appendMapping(t.mapping);
  };
  ed.on('transaction', onTr);
  let mark = { pos: 0, from: 0 };
  try {
    for (const a of e.actions) {
      if (a.k === 'mark') mark = { pos: ed.state.selection.head, from: maps.maps.length };
      else if (a.k === 'caret') {
        const w = a.w === 'orig' ? maps.map(a.s, -1) : maps.slice(mark.from).map(mark.pos, -1);
        ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, mode === 'write' ? w : a.s)));
      } else if (a.k === 'type') await type(ed, a.s);
      else await key(ed, a.name);
    }
    await tick();
  } finally {
    ed.off('transaction', onTr);
  }
}

/* Re-check 4: now and then, the paragraph holding the edit is joined to the one before (Backspace at its start, Write
   mode): after the edit in Write mode, and in Suggest mode before Accept, with its suggestions pending. Drawn from its
   own generator, so the cases above are the ones they were. Not with an Enter in the edit (it splits the paragraph in
   Write mode only, before Accept), nor with a suggestion made at the paragraph's very start. */
function joinIndex(ed: Editor, e: Edit): number | null {
  if (e.actions.some((a) => a.k === 'key' && a.name === 'Enter')) return null;
  const doc = ed.state.doc;
  let pos = 0;
  for (let i = 0; i < doc.childCount; i++) {
    const c = doc.child(i);
    // and no suggestion made exactly at its start: a pending insertion where the two paragraphs meet is detached by
    // the join (fail closed; revision-suggest-lifecycle names it)
    const at = [e.from, ...e.actions.flatMap((x) => (x.k === 'caret' ? [x.s] : []))];
    if (i > 0 && c.isTextblock && doc.child(i - 1).isTextblock && at.every((p) => p > pos + 1) && e.to <= pos + c.nodeSize - 1) return i;
    pos += c.nodeSize;
  }
  return null;
}
async function joinAt(ed: Editor, k: number) {
  let pos = 0;
  for (let i = 0; i < k; i++) pos += ed.state.doc.child(i).nodeSize;
  ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, pos + 1)));
  await key(ed, 'Backspace');
  await tick();
  await tick();
}
let joined = 0;

const RUN_SEED = process.env.BEUK_PROP_SEED ? Number(process.env.BEUK_PROP_SEED) : (Math.random() * 2 ** 32) >>> 0;
const CASES = Number(process.env.BEUK_PROP_CASES ?? 300);
const BATCHES = 6;

/** One generated case: case `i` of the run seeded `runSeed`. 'same': Write mode changes nothing (nothing to compare). */
async function equivalenceCase(runSeed: number, i: number): Promise<'compared' | 'same'> {
  const caseSeed = (runSeed + Math.imul(i, 0x9e3779b1)) >>> 0;
  const r = mulberry32(caseSeed);
  const text = genDoc(r);
  const w = mountChapter(text);
  const edit = genEdit(r, w.ed);
  const k = mulberry32(caseSeed ^ 0x2545f491)() < 0.3 ? joinIndex(w.ed, edit) : null;
  const where = `run seed ${runSeed}, case ${i} (seed ${caseSeed}): ${edit.label}${k === null ? '' : `, then paragraph ${k} joined`} in ${JSON.stringify(text)}`;
  try {
    await run(w.ed, edit, 'write');
    // whether the edit itself changes the chapter (Delete at the chapter's very end does not; the join after it does)
    const editChanges = w.text() !== text;
    if (k !== null) await joinAt(w.ed, k);
    const wantText = w.text();
    const wantDoc = w.ed.state.doc.toJSON();
    if (wantText === text) return 'same'; // the edit changes nothing in Write mode (Backspace at the very start)
    const s = mountChapter(text);
    s.setMode('suggest');
    const xml = s.frag.toString();
    const ledger = s.ledger();
    await run(s.ed, edit, 'suggest');
    expect(s.text(), `${where}: the words stay until Accept`).toBe(text);
    expect(s.frag.toString(), `${where}: the chapter's stored XML stays until Accept`).toBe(xml);
    // Task 4: only the records' own anchor writes (creation rev 1, each growth +1), nothing on the chapter's text
    const acc = ledger.account();
    expect(acc.other, `${where}: not one Yjs change reached the chapter text`).toBe(0);
    expect(acc.unaccounted, `${where}: every anchor write is a creation or a growth of a record`).toEqual([]);
    // an edit that changes nothing in Write mode records nothing (Task 7: seeds 1421621252 case 59 and 1213744573 case
    // 43, "Delete at the chapter's end, then a join", asked for a record where there is no change to record)
    if (editChanges) expect(s.revisions().length, `${where}: recorded`).toBeGreaterThan(0);
    else expect(s.revisions(), `${where}: the edit changes nothing: nothing recorded`).toHaveLength(0);
    if (k !== null) {
      s.setMode('write');
      await joinAt(s.ed, k);
      expect(s.revisions().filter((x) => x.detached), `${where}: none detached by the join`).toHaveLength(0);
      joined++;
    }
    const res = acceptSuggestions(s.ed, s.spine, s.sec, null);
    expect(res.detached, `${where}: none detached`).toBe(0);
    await tick();
    expect(s.text(), `${where}: the stored text`).toBe(wantText);
    expect(s.ed.state.doc.toJSON(), `${where}: the document`).toEqual(wantDoc);
    expect(s.revisions(), `${where}: all accepted`).toHaveLength(0);
    return 'compared';
  } finally {
    cleanupChapters();
  }
}

/* Pinned cases: run seeds whose case failed once, re-run whatever the run's own seed (Task 7). Both were "Delete, then
   the paragraph joined: nothing recorded" (red at 81466a02 and after, so older than the anchors). Root cause: the Delete
   is at the chapter's very end (57 and 51 are the last paragraph's end), where Delete changes nothing in Write mode
   too; the join after it is what changed the text, so the case was compared, and asked for a record of a no-op. The
   record path was right: the case now asks for no record when the edit alone changes nothing.
   The third (2026-12-15, CI on PR #284; fixed 2026-12-16): "xx" typed at the heading's end (13), "dfh" typed inside the
   next paragraph (22), then Delete at the end of "xx", which joins the two. The join is one ReplaceStep(13, 15) with
   `structure` set, and editsOf took only unstructured steps, so it recorded the transaction's net change instead: the
   whole next paragraph (13-44) re-made as heading content, its words as stored, without the pending "dfh". "dfh" then
   lay inside the join's range and Accept's applyEdits skipped it as an overlap (detached 1). The join is now recorded
   as its own step, the block boundary alone, so the two do not overlap.
   The fourth (2026-12-22, CI on PR #314): "in l" typed over the "i" of "light". The first letter typed is the one
   selected, so the document did not change, and the plugin let the transaction through as the editor's own tidying:
   the chapter's Yjs text had its "i" deleted and written again. Such a transaction now moves the caret only.
   The fifth (2026-12-28, CI on main cc6361ac): "A" deleted from "A salt …", then the paragraph joined to the one before.
   The space left at the paragraph's start is tidied into its `pre`, and ProseMirror's join drops the joined block's
   attrs: Write mode stored "boat.salt", Accept "boat. salt". Accept was right: no selection held the space. A join now
   keeps the spaces of the joined block's `pre` (editor/behaviour.ts lostSpaces). */
const PINNED: [runSeed: number, i: number][] = [
  [1421621252, 59],
  [1213744573, 43],
  [1813578142, 168],
  [2325097147, 274],
  [2270357872, 42],
];
describe('Accept gives what Write mode gives: pinned cases', () => {
  for (const [seed, i] of PINNED)
    it(`run seed ${seed}, case ${i}`, async () => {
      expect(await equivalenceCase(seed, i)).toBe('compared');
    }, 60_000);
});

describe(`Accept gives what Write mode gives: generated cases (seed ${RUN_SEED})`, () => {
  let made = 0;
  let noChange = 0;
  for (let b = 0; b < BATCHES; b++) {
    it(`batch ${b + 1} of ${BATCHES}`, async () => {
      const per = Math.ceil(CASES / BATCHES);
      for (let i = b * per; i < Math.min(CASES, (b + 1) * per); i++) {
        if ((await equivalenceCase(RUN_SEED, i)) === 'same') noChange++;
        else made++;
      }
    }, 600_000);
  }
  it('compared enough cases', () => {
    // an edit that changes nothing in Write mode is skipped, with its count; the rest must be most of them
    expect(made + noChange).toBe(CASES);
    console.log(`property: ${made} compared, ${joined} with a join`);
    expect(made, `seed ${RUN_SEED}: ${noChange} of ${CASES} changed nothing`).toBeGreaterThan(CASES * 0.8);
  });
});


/* Re-check 8: a sentence dragged inside its paragraph (ProseMirror's own drop, Write mode) after a suggestion was made
   on one of the paragraph's words. The Yjs binding writes the paragraph as its own start/end difference, so the
   suggestion's Yjs items can end up under another sentence's words (sentences that end alike: "she said."). Whatever
   the drag, Accept either changes exactly the suggested words, where the drag put them, or changes nothing: never
   other words. Now and then a letter is typed elsewhere in its own undo step and undone first (a change from Yjs,
   placed again from it). */
const DRAG_CASES = Number(process.env.BEUK_PROP_DRAG_CASES ?? 60);
describe(`a sentence dragged inside its paragraph: Accept never lands on other words (seed ${RUN_SEED})`, () => {
  it(`${DRAG_CASES} generated drags`, async () => {
    let landed = 0;
    let refused = 0;
    for (let i = 0; i < DRAG_CASES; i++) {
      const caseSeed = (RUN_SEED + Math.imul(i, 0x85ebca6b)) >>> 0;
      const r = mulberry32(caseSeed);
      const sentences = Array.from({ length: int(r, 2, 3) }, () => {
        const words: string[] = Array.from({ length: int(r, 1, 3) }, () => pick(r, WORDS));
        words[0] = words[0]!.replace(/[a-z]/, (c) => c.toUpperCase());
        return words.join(' ') + (r() < 0.7 ? ', she said.' : '.');
      });
      const para = sentences.join(' ');
      const text = ['Opening words of the chapter.', para, 'Closing words of the chapter.'].join('\n\n');
      // the sentences' spans in the paragraph, and the words' spans
      const spans: [number, number][] = [];
      let o = 0;
      for (const s of sentences) {
        spans.push([o, o + s.length]);
        o += s.length + 1;
      }
      const words = [...para.matchAll(/[A-Za-z]+/g)].map((m) => [m.index!, m.index! + m[0].length] as [number, number]);
      const [wf, wt] = pick(r, words);
      const di = int(r, 0, sentences.length - 1);
      const drops = [...spans.map(([s]) => s), para.length].filter((d) => d < spans[di]![0] || d > spans[di]![1]);
      const drop = pick(r, drops);
      const later = r() < 0.4;
      const where = `run seed ${RUN_SEED}, drag case ${i} (seed ${caseSeed}): "${para.slice(wf, wt)}" at ${wf} suggested, sentence ${di} dropped at ${drop}${later ? ', then a letter typed and undone' : ''}`;

      const w = mountChapter(text);
      const p0 = w.ed.state.doc.child(0).nodeSize + 1;
      w.setMode('suggest');
      w.ed.view.dispatch(w.ed.state.tr.setSelection(TextSelection.create(w.ed.state.doc, p0 + wf, p0 + wt)));
      await type(w.ed, 'XX');
      await tick();
      expect(w.revisions(), `${where}: recorded`).toHaveLength(1);
      w.setMode('write');
      // the drop: the dragged sentence deleted and put at the drop point (mapped), in one transaction
      const [a, b] = spans[di]!;
      const d0 = w.ed.state.doc;
      const slice = d0.slice(p0 + a, p0 + b);
      const tr = w.ed.state.tr.setSelection(TextSelection.create(d0, p0 + a, p0 + b));
      tr.deleteSelection();
      const at = tr.mapping.map(p0 + drop);
      tr.replaceRange(at, at, slice);
      w.ed.view.dispatch(tr);
      await tick();
      await tick();
      // the same drag on the string, and where the suggested words went
      const seg = para.slice(a, b);
      const rest = para.slice(0, a) + para.slice(b);
      const dropped = drop > a ? drop - (b - a) : drop;
      const moved = rest.slice(0, dropped) + seg + rest.slice(dropped);
      let nf: number;
      if (wf >= a && wt <= b) nf = dropped + (wf - a);
      else {
        nf = wf >= b ? wf - (b - a) : wf;
        if (nf >= dropped) nf += seg.length;
      }
      const target = moved.slice(0, nf) + 'XX' + moved.slice(nf + (wt - wf));
      expect(w.ed.state.doc.child(1).textContent, `${where}: the drag`).toBe(moved);
      if (later) {
        undoManager(w.ed)?.stopCapturing();
        const close = w.ed.state.doc.content.size - 2;
        w.ed.view.dispatch(w.ed.state.tr.setSelection(TextSelection.create(w.ed.state.doc, close)));
        await type(w.ed, 'Z');
        await tick();
        undoManager(w.ed)?.stopCapturing();
        w.ed.commands.undo();
        await tick();
        await tick();
        expect(w.ed.state.doc.child(1).textContent, `${where}: after the undo`).toBe(moved);
      }
      w.setMode('suggest');
      await tick();
      const res = acceptSuggestions(w.ed, w.spine, w.sec, null);
      await tick();
      // (a space at the paragraph's start goes into its `pre` when the normaliser runs: compared without it)
      const got = w.ed.state.doc.child(1).textContent.trimStart();
      if (res.accepted === 0) {
        expect(got, `${where}: refused, nothing changed`).toBe(moved.trimStart());
        refused++;
      } else {
        expect(got, `${where}: accepted on the suggested words`).toBe(target.trimStart());
        landed++;
      }
      cleanupChapters();
    }
    console.log(`drag property: ${landed} accepted on their words, ${refused} refused`);
    expect(landed, `seed ${RUN_SEED}: some drags leave the words to accept`).toBeGreaterThan(0);
  }, 600_000);
});

/* property.two-tab-drag (Task 7; design "Tests": "the drag property test, extended to two tabs with random message
   interleaving"). Two tabs on one chapter: two body docs and two spines, linked only through a queue of the updates
   each makes (the studio's relay posts one message per Yjs update, P3). Suggestions are made in tab 1 in Suggest mode,
   on "said" in sentences that all end ", she said." (the words stand once per sentence and alike in every one). Then,
   in random tabs: a sentence dragged inside the paragraph (ProseMirror's drop: one transaction), a letter typed, an
   undo, a redo; meanwhile the queued messages are delivered in random order (any queued message, from either tab) and
   in random chunks. After every message (synchronously, where Accept places it) and after every chunk (the next turn,
   where the page draws it too), in both tabs: a suggestion drawn or acceptable stands on its own sentence's "said",
   exactly its deleted words, or nowhere. A sentence is known by its first word, which nothing types into (a concurrent
   drag in both tabs can leave a sentence twice: either copy is its own). Seeds: the four named, and four random ones,
   printed on a failure. */
// (1721821913 and 1473296979: random seeds that found two faults of this test's own sentence check, kept as cases;
// BEUK_PROP_TWO_TAB_SEEDS, comma-separated, runs those seeds instead)
const TWO_TAB_SEEDS = process.env.BEUK_PROP_TWO_TAB_SEEDS
  ? process.env.BEUK_PROP_TWO_TAB_SEEDS.split(',').map(Number)
  : [
      1476046130, 7, 99, 31337, 1721821913, 1473296979,
      // 4294446387 (drawn on PR #262's run) and 1531785524 (on main 0420060f's): random seeds that were red with the step
      // writer off, the y-tiptap diff path's two-tab hole (as 954479277). Pinned on V's word (#264); green since the
      // writer is on (Task 7), kept as cases.
      4294446387,
      1531785524,
      // 2590517336 (drawn on PR #266's run): none of the seeds above leaves a suggestion drawn at the end, so the check
      // "some suggestions are still drawn at the end" passed only when one of the four random seeds below drew one (red
      // on #254's run 2026-12-14, seeds 1796582352, 560278803, 1628859990, 1016758521: 0 drawn). This one draws, so
      // the check no longer rests on chance.
      2590517336,
      // 132957707 (drawn on PR #346's run, red on main too): a message held back while a later one from the same tab lands
      // hides the paragraph, and the one after it, until the held one comes. The test then read a paragraph that was not
      // there. The relay posts in order, so a real tab does not meet this; the words are all back at the end (checked).
      132957707,
      // 954479277: the seed the shrunk repro in revision-suggest-anchors.test.ts came from; red on y-tiptap's diff path,
      // so it runs where the step writer is on (always, once STEP_WRITER is on)
      ...(stepWriterOn() ? [954479277] : []),
      ...Array.from({ length: 4 }, () => (Math.random() * 2 ** 32) >>> 0),
    ];
const TWO_TAB_STEPS = Number(process.env.BEUK_PROP_TWO_TAB_STEPS ?? 30);
const HEADS = ['Alpha', 'Bravo', 'Charlie', 'Delta'] as const;

/* `tagged` (2026-12-22): the same run with each sentence's "said" in a letter spacing of its
   own (the tracking mark's steps), which a drag, an undo or a merge carries with the letters. The words are as identical as before to everything that
   reads words (a suggestion's words check, `plainBetween`), but the test can now name the owner of any "said", also in
   text no sentence owns, so nothing is `unknown`. Half the suggestions there are insertion points: they have no words
   to check, so the spacing and the letter after them are the only witness that they stand where they were made. */
const TAGS: Record<(typeof HEADS)[number], string> = { Alpha: 'tight', Bravo: 'snug', Charlie: 'open', Delta: 'wide' };

describe.each([
  ['', false],
  [', every "said" tagged, half of them points', true],
] as const)('property.two-tab-drag: two tabs, random drags, typing, undo and redo, messages in random order and chunks%s', (_name, tagged) => {
  let drawnAtEnd = 0;
  /** Checks of a suggestion (per tab, per way) that found it placed, of all made: the property did not check nothing. */
  let placedSeen = 0;
  let checks = 0;
  /** Of those, the ones on text no sentence owns (its deleted words checked only). */
  let unknown = 0;
  for (const seed of TWO_TAB_SEEDS)
    it(`seed ${seed}`, async () => {
      const r = mulberry32(seed);
      const n = int(r, 3, 4);
      const sentences = HEADS.slice(0, n).map((h) => [h, ...Array.from({ length: int(r, 0, 2) }, () => pick(r, WORDS))].join(' ') + ', she said.');
      const text = ['Opening words of the chapter.', sentences.join(' '), 'Closing words of the chapter.'].join('\n\n');
      const t1 = mountChapter(text);
      await tick();
      if (tagged) {
        const doc0 = t1.ed.state.doc;
        const tr = t1.ed.state.tr;
        const start = doc0.child(0).nodeSize + 1;
        for (const h of HEADS.slice(0, n)) {
          const at = start + doc0.child(1).textContent.indexOf('said', doc0.child(1).textContent.indexOf(h));
          tr.addMark(at, at + 4, t1.ed.schema.marks.tracking!.create({ step: TAGS[h] }));
        }
        t1.ed.view.dispatch(tr);
        (undoManager(t1.ed) as unknown as Y.UndoManager).clear(); // the tags are the book's, no step of the run
        await tick();
      }
      const body2 = new Y.Doc();
      Y.applyUpdate(body2, Y.encodeStateAsUpdate(t1.body));
      const spine2 = new Y.Doc();
      Y.applyUpdate(spine2, Y.encodeStateAsUpdate(t1.spine));
      const key = [...t1.spine.getMap('sections').entries()].find(([, v]) => v === t1.sec)![0];
      const t2 = mountChapter('', { body: body2, spine: spine2, sec: spine2.getMap('sections').get(key) as Y.Map<unknown>, author: 'dev_b' });
      await tick();
      const tabs = [t1, t2] as const;
      const queue: { label: string; to: Y.Doc; u: Uint8Array }[] = [];
      for (const [a, b, l] of [
        [t1, t2, '1>2'],
        [t2, t1, '2>1'],
      ] as const) {
        a.body.on('update', (u: Uint8Array, o: unknown) => void (o !== 'remote' && queue.push({ label: `${l} body`, to: b.body, u })));
        a.spine.on('update', (u: Uint8Array, o: unknown) => void (o !== 'remote' && queue.push({ label: `${l} spine`, to: b.spine, u })));
      }
      const log: string[] = [];
      const where = () => `seed ${seed}, in ${JSON.stringify(text)}; steps: ${log.join('; ')}`;

      // the suggestions: "said" replaced by "XX" in one or two sentences, made in tab 1
      const heads = new Map<string, string>();
      /** An insertion point's place in its "said" (tagged runs only). */
      const points = new Map<string, number>();
      for (const h of [pick(r, HEADS.slice(0, n)), ...(r() < 0.5 ? [pick(r, HEADS.slice(0, n))] : [])]) {
        if ([...heads.values()].includes(h)) continue;
        const para = t1.ed.state.doc.child(1);
        const p0 = t1.ed.state.doc.child(0).nodeSize + 1;
        const at = para.textContent.indexOf('said', para.textContent.indexOf(h));
        const k = tagged && r() < 0.5 ? int(r, 0, 3) : null;
        const before = new Set(t1.raw().map((x) => String(x.id)));
        t1.setMode('suggest');
        t1.ed.view.dispatch(t1.ed.state.tr.setSelection(TextSelection.create(t1.ed.state.doc, p0 + at + (k ?? 0), p0 + at + (k ?? 4))));
        await type(t1.ed, 'XX');
        await tick();
        t1.setMode('write');
        const made = t1.raw().filter((x) => !before.has(String(x.id)));
        expect(made, `${where()}: one suggestion on ${h}'s "said"`).toHaveLength(1);
        heads.set(String(made[0]!.id), h);
        if (k !== null) points.set(String(made[0]!.id), k);
        log.push(k === null ? `suggested on ${h}'s "said"` : `suggested a point ${k} into ${h}'s "said"`);
      }
      await tick();

      /** Whether [from, to] of `doc` is the "said" of the sentence headed `h` (or nowhere else). */
      /** Whether [from, to] of `doc` is the "said" of a sentence headed `h`. Known only while the paragraph reads as
       *  whole sentences (the letters typed aside): each one of the sentences it began with, any of them twice. Two
       *  drags of one paragraph in one sync interval (and their undos) can interleave the binding's two differences into
       *  text no sentence owns ("…dog, shCharlie grey dog, she said. Alpha ae said."); there a suggestion's own words
       *  are not known, and the check is its deleted words only (the design's "What remains"). */
      const own = (doc: PMNode, p: { from: number; to: number }, h: string): boolean | 'unknown' => {
        const $f = doc.resolve(p.from);
        if ($f.parent !== doc.resolve(p.to).parent) return false;
        const t = $f.parent.textContent;
        const off = p.from - $f.start();
        if (t.slice(off, off + (p.to - p.from)) !== 'said') return false;
        const plain = t.replace(/Z/g, '');
        const whole = plain.split(/(?<=\.)\s*/).filter(Boolean).every((x) => sentences.includes(x));
        if (!whole) return 'unknown';
        const at = t.slice(0, off).replace(/Z/g, '').length;
        let owner: string | null = null;
        let best = -1;
        for (const x of HEADS)
          for (let i = plain.indexOf(x); i !== -1; i = plain.indexOf(x, i + 1))
            if (i <= at && i > best) {
              best = i;
              owner = x;
            }
        return owner === h;
      };
      /** The same, read off the spacing (tagged runs): every letter of the range, or the one after the point. */
      const ownTag = (doc: PMNode, p: { from: number; to: number }, h: string, k: number | undefined): boolean => {
        const to = k === undefined ? p.to : p.from + 1;
        if (doc.textBetween(p.from, to) !== (k === undefined ? 'said' : 'said'[k])) return false;
        for (let q = p.from; q < to; q++) {
          if (doc.nodeAt(q)!.marks.find((m) => m.type.name === 'tracking')?.attrs.step !== TAGS[h as keyof typeof TAGS]) return false;
        }
        return k === undefined || p.to === p.from;
      };
      const check = (when: string, drawnToo: boolean) => {
        for (const [ti, t] of tabs.entries())
          for (const rec of t.raw()) {
            const h = heads.get(String(rec.id));
            if (!h) continue;
            const doc = t.ed.state.doc;
            const ps: [string, { from: number; to: number } | null][] = [['acceptable', placeInEditor(t.ed, rec)]];
            if (drawnToo) ps.push(['drawn', placedSuggestions(t.ed.state).get(String(rec.id)) ?? null]);
            for (const [how, p] of ps) {
              checks++;
              if (!p) continue;
              placedSeen++;
              const said = JSON.stringify(doc.resolve(p.from).parent.textContent);
              const o = tagged ? ownTag(doc, p, h, points.get(String(rec.id))) : own(doc, p, h);
              if (o === 'unknown') unknown++;
              expect(o, `${where()}; ${when}: tab ${ti + 1}, ${h}'s suggestion ${how} at ${p.from}-${p.to} of ${said}`).not.toBe(false);
            }
          }
      };
      /** Deliver a random chunk (1–4) of queued messages, each picked at random from the whole queue. */
      const deliver = async (k: number, when: string) => {
        for (let j = 0; j < k && queue.length; j++) {
          const m = queue.splice(int(r, 0, queue.length - 1), 1)[0]!;
          Y.applyUpdate(m.to, m.u, 'remote');
          check(`${when}, message ${m.label}`, false);
        }
        await tick();
        check(`${when}, after the chunk`, true);
      };

      for (let step = 0; step < TWO_TAB_STEPS; step++) {
        const ti = int(r, 0, 1);
        const t = tabs[ti]!;
        const ed = t.ed;
        const op = int(r, 0, 5);
        const doc = ed.state.doc;
        // the paragraph of sentences: the one holding the most heads (a drag in one tab never moves it)
        const pi = 1;
        let pos = 0;
        let p0 = 0;
        for (let i = 0; i < doc.childCount; i++) {
          if (i === pi) p0 = pos + 1;
          pos += doc.child(i).nodeSize;
        }
        if (pi >= doc.childCount) {
          // hidden while a message it needs is still queued, and for no other reason: Yjs says so itself
          const held = t.body.store.pendingStructs !== null || t.body.store.pendingDs !== null;
          expect(held && queue.length > 0, `${where()}; step ${step}: tab ${ti + 1}'s paragraph is gone with nothing held back`).toBe(true);
          log.push(`tab ${ti + 1} waits for a held message`);
          await deliver(int(r, 1, 4), `step ${step}, waiting`);
          continue;
        }
        const para = doc.child(pi).textContent;
        // every head, every copy (a concurrent drag in both tabs can leave a sentence twice)
        const heads0 = HEADS.flatMap((h) => {
          const out: { s: number; h: string }[] = [];
          for (let i = para.indexOf(h); i !== -1; i = para.indexOf(h, i + 1)) out.push({ s: i, h });
          return out;
        }).sort((a, b) => a.s - b.s);
        const starts = heads0.map((x) => x.s);
        if (op <= 1 && starts.length >= 2) {
          // a drag: the sentence from one head to the next (or the paragraph's end), dropped before another head or at
          // the end
          const si = int(r, 0, starts.length - 1);
          const a = starts[si]!;
          const b = si + 1 < starts.length ? starts[si + 1]! : para.length;
          const drops = [...starts, para.length].filter((d) => d < a || d > b);
          if (drops.length) {
            const drop = pick(r, drops);
            const slice = doc.slice(p0 + a, p0 + b);
            const tr = ed.state.tr.setSelection(TextSelection.create(doc, p0 + a, p0 + b));
            tr.deleteSelection();
            const at = tr.mapping.map(p0 + drop);
            tr.replaceRange(at, at, slice);
            undoManager(ed)?.stopCapturing();
            ed.view.dispatch(tr);
            log.push(`tab ${ti + 1} drags ${JSON.stringify(para.slice(a, b))} to ${drop}`);
          }
        } else if (op === 2) {
          // a letter typed anywhere in the paragraph but inside a sentence's first word
          const places = Array.from({ length: para.length + 1 }, (_, i) => i).filter((i) => !heads0.some((x) => i > x.s && i < x.s + x.h.length));
          const at = pick(r, places);
          ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(doc, p0 + at)));
          undoManager(ed)?.stopCapturing();
          await type(ed, 'Z');
          log.push(`tab ${ti + 1} types Z at ${at}`);
        } else if (op === 3) {
          log.push(`tab ${ti + 1} undo: ${ed.commands.undo()}`);
        } else if (op === 4) {
          log.push(`tab ${ti + 1} redo: ${ed.commands.redo()}`);
        }
        await tick();
        check(`step ${step}, tab ${ti + 1} itself`, true);
        await deliver(int(r, 0, 4), `step ${step}`);
      }
      // everything delivered: both tabs hold the same chapter
      while (queue.length) await deliver(4, 'the rest');
      await tick();
      expect(t2.ed.state.doc.toJSON(), `${where()}: both tabs hold the same chapter`).toEqual(t1.ed.state.doc.toJSON());
      // and nothing stayed hidden or was lost on the way: every sentence and the paragraphs around them
      const end = t1.ed.state.doc.textContent.replace(/Z/g, '');
      for (const words of ['Opening words of the chapter.', ...HEADS.slice(0, n), 'Closing words of the chapter.'])
        expect(end, `${where()}: at the end`).toContain(words);
      for (const t of tabs) drawnAtEnd += placedSuggestions(t.ed.state).size;
    }, 600_000);
  it('some suggestions are still drawn at the end (the check above was not empty)', () => {
    console.log(`two-tab drag property${tagged ? ', tagged' : ''}: ${placedSeen} of ${checks} checks found a suggestion placed (${unknown} on text no sentence owns); ${drawnAtEnd} drawn at the end; seeds ${TWO_TAB_SEEDS.join(', ')}`);
    expect(placedSeen).toBeGreaterThan(0);
    expect(drawnAtEnd).toBeGreaterThan(0);
  });
});
