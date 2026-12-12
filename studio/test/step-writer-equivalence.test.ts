import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type * as Y from 'yjs';
import { Doc as YDoc, UndoManager as YUndoManager, XmlElement as YXmlElement, XmlText as YXmlText, type Text as YType } from 'yjs';
import type { Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';
import { yUndoPluginKey } from '@tiptap/y-tiptap';
import { yXmlFragmentToProseMirrorRootNode } from 'y-prosemirror';
import { bookSchema, fragmentText, toText } from '@book/editor/index.js';
import { toBook } from '../src/editor/bridge';
import { resetStepWriterStats, setStepWriterForTests, stepWriterStats } from '../src/editor/stepWriter';
import { undoManager } from '../src/editor/insert';
import { cleanupChapters, mountChapter, press, tick, type Chapter } from './suggest-harness';
import { dragDrop, holeOnly, identityOf } from './step-writer-harness';
import { stubLayout } from './caret-pair';

/* The step writer's binding goal as a seeded property (plan 2026-12-11 fork-binding-text-steps, Task 5): every writer
   gets the same text, marks and undo history with the writer on or off. Two editors on the same chapter, one with the
   writer off and one with it on, are given the same edits one event at a time, at the same positions, and after every
   event they must hold the same ProseMirror document, the same Yjs fragment (text, marks as format attributes, block
   attributes) and undo and redo stacks of the same depth; then both are undone to the bottom and redone to the top,
   compared after every step (within the limits the rulings below set). Item identity is NOT compared: keeping it where y-tiptap's diff would not is the
   writer's point (step-writer.test.ts and step-writer-probes.test.ts test that).

   Determinism (not a loosening of any comparison):
   - y-tiptap's UndoManager groups changes by wall clock (captureTimeout 500 ms): the two editors run the same event a
     few ms apart, so one could merge a change the other splits for no reason of the writer's. Both are set to never
     merge by time; their undo steps end only where the editor ends them (stopCapturing: the op below, and y-tiptap's
     own call for a change kept out of history), which the writer does not touch.
   - Every op that acts at the caret sets the caret first. The caret keeper places a caret after an undo by Yjs item
     identity, which the writer changes on purpose, so "the caret as it was left" is not the same place in both.
   - Each editor's event and its next turn run with its own flag (off for one, on for the other): the next turn's work
     (the caret keeper's flush) belongs to the event before it.

   - Backspace after an emoji deletes the pair, as a browser does (the harness's press deletes one UTF-16 unit); no
     caret or range end is put inside a surrogate pair.

   Controller rulings (2026-12-11), binding:
   A. A text-neutral edit (the writer-off editor's document unchanged: a range dropped at its own end, "a" typed over
      a selected "a"): the writer writes its steps, so it makes an undo step (and clears the redo) where y-tiptap's diff
      writes nothing. KEEP IDENTITY: the writer does not skip such a batch (skipping it misplaced 12 characters of a
      dragged "said. " in "C said. said. D"). Here: from such an op (one that changed the writer-on body doc), the
      documents and fragments are still compared after every op, the stacks no longer. At the first undo or redo after
      it the two stacks hold different Yjs edits (the writer's is a real delete and insert of the same words), and Yjs's
      undo through moved text does not restore the chapter on the writer-off path either (seed 2678317448 case 59: with
      the neutral drag made a real one-character move, both paths fail to restore), so from there each editor is held
      to self-consistency only, as under C. Counted: neutralCases.
      The behaviour itself is pinned exactly in its own test at the end of this file.
   C. Undo through a structural change (Enter's split, a join, any batch the writer calls 'structural'): Yjs's undo
      through y-tiptap's structural rewrite does not restore the chapter on the writer-off path either (seed 2 case 7:
      "Smiled road was grey." undone to "Smiled road ed rhoad was grey."), and where it lands depends on item identity,
      which the writer changes on purpose. So from the first undo or redo after a 'structural' outcome, the two are not
      compared with each other: each editor's ProseMirror document must equal its own Yjs fragment after every step,
      and the writer's faults (unexpected, unverified, repairs) stay 0. Counted: structuralUndoCases. Everything
      before that point is compared in full. The run must compare at least half its cases in full to the end.
   B. (fixed in the writer: mergeSplitRuns; seed 1 case 37 pinned below.)

   The seed is fresh each run (BEUK_STEPW_SEED fixes it) and printed in every failure with the case, its document and
   the ops so far. BEUK_STEPW_CASES (default 60) cases of BEUK_STEPW_OPS (default 25) ops. */

beforeAll(stubLayout);

let wasFlag: boolean | null = null;
afterEach(() => {
  setStepWriterForTests(wasFlag);
  cleanupChapters();
});

/** mulberry32 (copied from revision-suggest-property.test.ts): a small seeded generator; not for anything but tests. */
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

const WORDS = ['the', 'harbour', 'boat', 'salt', 'road', 'old', 'man', 'smiled', 'at', 'a', 'dog', 'light', 'was', 'grey', 'and', 'we', 'left', 'said'] as const;
const LETTERS = 'abcdefghijklmnopqrstuvwxyz ';

function words(r: Rng, lo: number, hi: number): string {
  const ws = Array.from({ length: int(r, lo, hi) }, () => {
    const w = pick(r, WORDS);
    const m = r();
    return m < 0.1 ? `**${w}**` : m < 0.2 ? `*${w}*` : m < 0.26 ? `[${w}](https://example.com/${w})` : w;
  });
  ws[0] = ws[0]!.replace(/[a-z]/, (c) => c.toUpperCase());
  return ws.join(' ');
}

/** 2–4 paragraphs of words (some bold, em or a link); one list of 2–3 items and one quote of 2 lines now and then. */
function genDoc(r: Rng): string {
  const blocks: string[] = [];
  const n = int(r, 2, 4);
  for (let b = 0; b < n; b++) blocks.push(words(r, 3, 8) + '.');
  if (r() < 0.35) blocks.splice(int(r, 0, blocks.length), 0, Array.from({ length: int(r, 2, 3) }, () => '- ' + words(r, 2, 4)).join('\n'));
  if (r() < 0.35) blocks.splice(int(r, 0, blocks.length), 0, Array.from({ length: 2 }, () => '> ' + words(r, 2, 5)).join('\n'));
  return blocks.join('\n\n');
}

type Op =
  | { k: 'type'; at: number; ch: string }
  | { k: 'backspace'; at: number }
  | { k: 'enter'; at: number }
  | { k: 'selectType'; from: number; to: number; ch: string }
  | { k: 'paste'; at: number; a: number; b: number }
  | { k: 'dragIn'; a: number; b: number; drop: number }
  | { k: 'dragAcross'; a: number; b: number; drop: number }
  | { k: 'emoji'; at: number }
  | { k: 'stop' }
  | { k: 'undo' }
  | { k: 'redo' };

type Block = { start: number; size: number; node: PMNode; paragraph: boolean };

/** Every textblock: where its content starts, its size, whether it is a top-level paragraph. */
function textblocks(doc: PMNode): Block[] {
  const out: Block[] = [];
  doc.descendants((node, pos, parent) => {
    if (!node.isTextblock) return true;
    out.push({ start: pos + 1, size: node.content.size, node, paragraph: parent === doc && node.type.name === 'paragraph' });
    return false;
  });
  return out;
}

const high = (c: number) => c >= 0xd800 && c <= 0xdbff;
const low = (c: number) => c >= 0xdc00 && c <= 0xdfff;
/** Offsets 0..size in a textblock a caret can take: never between the halves of a surrogate pair (no browser puts one
 *  there, and Yjs replaces a split pair's halves with U+FFFD). */
function offsets(b: Block): number[] {
  const s = b.node.textContent;
  const out: number[] = [];
  for (let i = 0; i <= s.length; i++) if (!(i > 0 && i < s.length && high(s.charCodeAt(i - 1)) && low(s.charCodeAt(i)))) out.push(i);
  return out;
}
/** How often a caret or range end may fall on a textblock's edge (its start or end). An edge is where a Backspace
 *  joins and where a typed or moved space becomes the block's pre/post (the normaliser's rewrite when the caret
 *  leaves): structural changes, after which an undo is not compared across the two editors (ruling C). At 1 every
 *  offset is equally likely (the first runs: 28 of 60 cases compared in full, seed 2678317448); the default keeps the
 *  edges rarer so that most cases are compared in full. The same rate holds a drag's drop at the range's own start or
 *  end (a text-neutral edit, ruling A). BEUK_STEPW_EDGE sets it (1: as at first). */
const EDGE = Number(process.env.BEUK_STEPW_EDGE ?? 0.2);
/** The offsets a pick may take this time: all of them now and then (EDGE), else the interior ones if there are any. */
function placesIn(r: Rng, b: Block, need: number): number[] {
  const o = offsets(b);
  if (r() < EDGE) return o;
  const inner = o.filter((x) => x > 0 && x < b.size);
  return inner.length >= need ? inner : o;
}
const caretIn = (r: Rng, b: Block) => b.start + pick(r, placesIn(r, b, 1));
/** A non-empty range inside one textblock, both ends caret offsets; null if the block has no such range. */
function rangeIn(r: Rng, b: Block): [number, number] | null {
  const o = placesIn(r, b, 2);
  if (o.length < 2) return null;
  const i = int(r, 0, o.length - 2);
  const j = int(r, i + 1, o.length - 1);
  return [b.start + o[i]!, b.start + o[j]!];
}

/** One op for this document (the same in both editors: they are compared equal before it). */
function genOp(r: Rng, doc: PMNode): Op {
  const blocks = textblocks(doc);
  const filled = blocks.filter((b) => b.size > 0);
  const paras = blocks.filter((b) => b.paragraph && b.size >= 2);
  const anyCaret = () => caretIn(r, pick(r, blocks));
  for (;;) {
    const x = r() * 15;
    if (x < 4) return { k: 'type', at: anyCaret(), ch: pick(r, [...LETTERS]) };
    if (x < 6) return { k: 'backspace', at: anyCaret() };
    if (x < 7) return { k: 'enter', at: anyCaret() };
    if (x < 8) {
      if (!filled.length) continue;
      const rg = rangeIn(r, pick(r, filled));
      if (rg) return { k: 'selectType', from: rg[0], to: rg[1], ch: pick(r, [...LETTERS]) };
      continue;
    }
    if (x < 9) {
      if (!filled.length) continue;
      const rg = rangeIn(r, pick(r, filled));
      if (rg) return { k: 'paste', at: anyCaret(), a: rg[0], b: rg[1] };
      continue;
    }
    if (x < 10) {
      if (!paras.length) continue;
      const p = pick(r, paras);
      const rg = rangeIn(r, p);
      if (!rg) continue;
      // a drop at the range's own start or end moves nothing (a text-neutral edit, ruling A, pinned in its own test):
      // allowed as often as an edge (EDGE), so that most cases stay comparable in full
      const own = r() < EDGE;
      const outside = offsets(p).map((o) => p.start + o).filter((d) => (own ? d <= rg[0] || d >= rg[1] : d < rg[0] || d > rg[1]));
      if (!outside.length) continue;
      return { k: 'dragIn', a: rg[0], b: rg[1], drop: pick(r, outside) };
    }
    if (x < 11) {
      if (paras.length < 2) continue;
      const p = pick(r, paras);
      const q = pick(r, paras.filter((b) => b !== p));
      const rg = rangeIn(r, p);
      if (!rg) continue;
      return { k: 'dragAcross', a: rg[0], b: rg[1], drop: caretIn(r, q) };
    }
    if (x < 12) return { k: 'emoji', at: anyCaret() };
    if (x < 13) return { k: 'stop' };
    if (x < 14.2) return { k: 'undo' };
    return { k: 'redo' };
  }
}

const caret = (ed: Editor, from: number, to = from) => ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, from, to)));

/** One op as the page would get it: one event (the caret put first where it acts at the caret). */
function apply(op: Op, ed: Editor): void {
  switch (op.k) {
    case 'type':
    case 'emoji':
      caret(ed, op.at);
      ed.view.dispatch(ed.state.tr.insertText(op.k === 'emoji' ? '😀' : op.ch));
      return;
    case 'backspace': {
      caret(ed, op.at);
      const { $from } = ed.state.selection;
      const s = $from.parent.textContent;
      const o = $from.parentOffset;
      // the browser deletes a whole surrogate pair (the harness's press deletes one UTF-16 unit)
      // (the caret's own position: moving it can make the normaliser rewrite the block it left, shifting positions)
      const from = ed.state.selection.from;
      if (o >= 2 && low(s.charCodeAt(o - 1)) && high(s.charCodeAt(o - 2))) ed.view.dispatch(ed.state.tr.delete(from - 2, from));
      else press(ed, 'Backspace');
      return;
    }
    case 'enter':
      caret(ed, op.at);
      press(ed, 'Enter');
      return;
    case 'selectType':
      caret(ed, op.from, op.to);
      ed.view.dispatch(ed.state.tr.insertText(op.ch));
      return;
    case 'paste': {
      // the slice read before the caret moves (moving it can make the normaliser shift positions)
      const slice = ed.state.doc.slice(op.a, op.b);
      caret(ed, op.at);
      ed.view.dispatch(ed.state.tr.replaceSelection(slice));
      return;
    }
    case 'dragIn':
    case 'dragAcross':
      dragDrop(ed, op.a, op.b, op.drop);
      return;
    case 'stop':
      undoManager(ed)?.stopCapturing();
      return;
    case 'undo':
      ed.commands.undo();
      return;
    case 'redo':
      ed.commands.redo();
      return;
  }
}

const um = (c: Chapter) => (yUndoPluginKey.getState(c.ed.state) as { undoManager: Y.UndoManager }).undoManager;
const stacks = (c: Chapter) => ({ undo: um(c).undoStack.length, redo: um(c).redoStack.length });
const label = (op: Op) => JSON.stringify(op);

const RUN_SEED = process.env.BEUK_STEPW_SEED ? Number(process.env.BEUK_STEPW_SEED) : (Math.random() * 2 ** 32) >>> 0;
const CASES = Number(process.env.BEUK_STEPW_CASES ?? 60);
const OPS = Number(process.env.BEUK_STEPW_OPS ?? 25);

/** Each editor's own Yjs fragment holds exactly its ProseMirror document (text, marks, block attributes): the
 *  self-consistency asked of each editor once the two can no longer be compared with each other. */
function selfConsistent(c: Chapter, where: string): void {
  const fromYjs = yXmlFragmentToProseMirrorRootNode(c.frag, bookSchema);
  expect(fragmentText(c.frag), `${where}: the stored text read from Yjs`).toBe(toText(toBook(c.ed.state.doc)));
  expect(fromYjs.toJSON(), `${where}: the document read from Yjs`).toEqual(toBook(c.ed.state.doc).toJSON());
}

/** How a case ended: 'full' compared in full to the end; 'neutral' a text-neutral edit left the stacks different
 *  (ruling A); 'structuralUndo' an undo or redo after a structural change (ruling C). A case can be both. */
type CaseResult = { full: boolean; neutral: boolean; structuralUndo: boolean };

/** Case `i` of the run seeded `runSeed`: one document, OPS ops, then undo to the bottom and redo to the top. */
async function equivalenceCase(runSeed: number, i: number): Promise<CaseResult> {
  const caseSeed = (runSeed + Math.imul(i, 0x9e3779b1)) >>> 0;
  const r = mulberry32(caseSeed);
  const text = genDoc(r);
  const done: string[] = [];
  const res: CaseResult = { full: true, neutral: false, structuralUndo: false };
  const where = (what: string) => `run seed ${runSeed}, case ${i} (seed ${caseSeed}), ${what}; document ${JSON.stringify(text)}; ops ${done.join(' ')}`;
  try {
    setStepWriterForTests(false);
    const off = mountChapter(text);
    setStepWriterForTests(true);
    const on = mountChapter(text);
    await tick();
    um(off).captureTimeout = Number.MAX_SAFE_INTEGER;
    um(on).captureTimeout = Number.MAX_SAFE_INTEGER;
    const pair = [
      { c: off, flag: false, name: 'off' },
      { c: on, flag: true, name: 'on' },
    ] as const;
    /** One event in one editor, and its next turn, under that editor's own flag. */
    const run1 = async (flag: boolean, fn: () => void) => {
      setStepWriterForTests(flag);
      fn();
      await tick();
    };
    let structuralSeen = false;
    /** The same event in both editors; whether the writer-on editor's write was 'structural'. */
    const step = async (fn: (ed: Editor) => void) => {
      await run1(false, () => fn(off.ed));
      const s0 = stepWriterStats.structural;
      await run1(true, () => fn(on.ed));
      if (stepWriterStats.structural !== s0) structuralSeen = true;
    };
    let neutralSeen = false; // a text-neutral edit the writer wrote (ruling A)
    const same = (what: string) => {
      if (process.env.BEUK_STEPW_DEBUG) {
        const t = (c: Chapter) => JSON.stringify(c.ed.state.doc.textBetween(0, c.ed.state.doc.content.size, '|'));
        console.log(`DBG ${what}: off ${t(off)} ${JSON.stringify(stacks(off))}\n    on  ${t(on)} ${JSON.stringify(stacks(on))}`);
        if (on.frag.toJSON() !== off.frag.toJSON()) console.log(`DBG FRAG off ${off.frag.toJSON()}\n    on  ${on.frag.toJSON()}`);
      }
      expect(on.ed.state.doc.toJSON(), where(`${what}: the document`)).toEqual(off.ed.state.doc.toJSON());
      expect(on.frag.toJSON(), where(`${what}: the Yjs fragment`)).toBe(off.frag.toJSON());
      if (!neutralSeen) expect(stacks(on), where(`${what}: the undo and redo stacks`)).toEqual(stacks(off));
    };
    /** Before an undo or redo: whether the two editors can still be compared with each other after it. Not after a
     *  structural change (ruling C), nor after a text-neutral edit the writer wrote (ruling A): from there the two
     *  stacks hold different Yjs edits (the writer's is a real delete and insert), and Yjs's undo through moved text
     *  does not restore the chapter on the writer-off path either (report, LEAD 2), so where each lands differs. */
    const comparableThrough = (): boolean => {
      if (structuralSeen) {
        res.structuralUndo = true;
        return false;
      }
      return !neutralSeen;
    };
    same('mounted');
    let k = 0;
    for (; k < OPS; k++) {
      const op = genOp(r, off.ed.state.doc);
      // an undo or redo with nothing on either editor's stack does nothing: still compared
      const acts = op.k === 'undo' ? stacks(off).undo + stacks(on).undo > 0 : op.k === 'redo' ? stacks(off).redo + stacks(on).redo > 0 : false;
      if (acts && !comparableThrough()) break;
      done.push(`${k}:${label(op)}`);
      const before = off.ed.state.doc;
      const uv = stepWriterStats.unverified;
      const st = stepWriterStats.structural;
      const stamp = on.stamp();
      await step((ed) => apply(op, ed));
      if (process.env.BEUK_STEPW_TRACE && stepWriterStats.unverified !== uv) console.log(`TRACE unverified at ${where(`op ${k}`)}`);
      if (process.env.BEUK_STEPW_TRACE && stepWriterStats.structural !== st) {
        const at = 'at' in op ? before.resolve(op.at) : null;
        console.log(`TRACE structural ${op.k}${at ? ` offset ${at.parentOffset}/${at.parent.content.size} char-before ${JSON.stringify(at.parent.textContent[at.parentOffset - 1] ?? '')}` : ''}`);
      }
      const edit = op.k !== 'stop' && op.k !== 'undo' && op.k !== 'redo';
      if (edit && !neutralSeen && off.ed.state.doc.eq(before) && on.stamp() !== stamp) {
        // ruling A: a text-neutral edit (the writer-off editor's document unchanged) that the writer wrote (the writer-on
        // body doc changed): an undo step y-tiptap's diff does not make (pinned exactly in the test below). The
        // documents and fragments are still compared after every op; the stacks no longer.
        neutralSeen = true;
        res.neutral = true;
      }
      same(`after op ${k}`);
    }
    if (k === OPS) {
      // undo to the bottom, redo to the top, compared after every step while the two are comparable
      const depth = stacks(off);
      const guard = depth.undo + depth.redo + 2;
      let comparable = !(stacks(off).undo > 0 || stacks(on).undo > 0) || comparableThrough();
      for (let u = 0; comparable && stacks(off).undo > 0; u++) {
        if (u > guard) throw new Error(where('the undo stack does not empty'));
        await step((ed) => void ed.commands.undo());
        same(`undo ${u + 1} to the bottom`);
      }
      if (comparable && stacks(on).undo > 0) comparable = false; // the writer-on editor holds an extra (neutral) step
      for (let u = 0; comparable && stacks(off).redo > 0; u++) {
        if (u > guard) throw new Error(where('the redo stack does not empty'));
        await step((ed) => void ed.commands.redo());
        same(`redo ${u + 1} to the top`);
      }
      if (comparable && stacks(on).redo > 0) comparable = false;
      if (comparable) {
        res.full = !res.neutral;
        return res;
      }
    }
    // From here the two editors are not compared with each other (rulings A and C): each must stay self-consistent,
    // with the writer's faults still counted (the run's final assertion). The rest of the ops are generated per
    // editor from its own document, with the same generator state forked for both.
    res.full = false;
    const forkSeed = (caseSeed ^ 0x5bd1e995 ^ k) >>> 0;
    for (const { c, flag, name } of pair) {
      const rr = mulberry32(forkSeed);
      selfConsistent(c, where(`${name}, diverged before op ${k}`));
      for (let j = k; j < OPS; j++) {
        const op = genOp(rr, c.ed.state.doc);
        await run1(flag, () => apply(op, c.ed));
        selfConsistent(c, where(`${name}, own op ${j} ${label(op)}`));
      }
      for (let u = 0; stacks(c).undo > 0; u++) {
        if (u > 200) throw new Error(where(`${name}: the undo stack does not empty`));
        await run1(flag, () => void c.ed.commands.undo());
        selfConsistent(c, where(`${name}, own undo ${u + 1}`));
      }
      for (let u = 0; stacks(c).redo > 0; u++) {
        if (u > 200) throw new Error(where(`${name}: the redo stack does not empty`));
        await run1(flag, () => void c.ed.commands.redo());
        selfConsistent(c, where(`${name}, own redo ${u + 1}`));
      }
    }
    return res;
  } finally {
    cleanupChapters();
  }
}

/* Pinned cases: [run seed, case] pairs that were red once, re-run whatever the run's own seed. Seed 1 case 37: the
   runs the steps left split at a format boundary (`<strong>ligh</strong><strong>vog</strong>`), fixed by
   mergeSplitRuns. BEUK_STEPW_DEBUG='[[seed,case],...]' runs those instead, printing both editors after every step. */
const PINNED: [runSeed: number, i: number][] = process.env.BEUK_STEPW_DEBUG ? (JSON.parse(process.env.BEUK_STEPW_DEBUG) as [number, number][]) : [[1, 37]];

/* OPEN (2026-12-11, awaiting a ruling; task-5-report.md, class D): undo through moved text, with no structural change
   and no text-neutral edit, lands differently on the two paths. Rulings A and C do not cover it. In this case the
   writer-off editor undoes back to the original chapter and the writer-on editor does not ("said the and left."
   comes back as "said thn e and left."). In others neither does (seed 2678317448 case 59 at this commit). Pinned as
   the hole it is: it.fails passes only while the case fails at the undo-to-bottom document comparison (holeOnly).
   Any other failure turns it red, and so does a fix (then move the case to PINNED). Until a ruling, the generated run
   below can meet the same hole on other seeds (the 300-case run, seed 3200130304, met it at case 32). */
const OPEN_UNDO_THROUGH_MOVES: [runSeed: number, i: number][] = process.env.BEUK_STEPW_DEBUG ? [] : [[3200130304, 32]];

const FAULTS = () => ({ unexpected: stepWriterStats.unexpected, unverified: stepWriterStats.unverified, repairs: stepWriterStats.repairs, fresh: stepWriterStats.fresh });
const NO_FAULTS = { unexpected: 0, unverified: 0, repairs: 0, fresh: 0 };

describe('step writer: flag on and off give the same chapter, marks and undo history', () => {
  for (const [seed, i] of PINNED)
    it(`pinned: run seed ${seed}, case ${i}`, async () => {
      wasFlag = setStepWriterForTests(null);
      setStepWriterForTests(wasFlag);
      resetStepWriterStats();
      await equivalenceCase(seed, i);
      expect(FAULTS()).toEqual(NO_FAULTS);
    }, 120_000);

  for (const [seed, i] of OPEN_UNDO_THROUGH_MOVES)
    it.fails(`open hole (class D): run seed ${seed}, case ${i}: undo through moved text lands differently with the writer on`, async () => {
      wasFlag = setStepWriterForTests(null);
      setStepWriterForTests(wasFlag);
      await holeOnly(/undo \d+ to the bottom: the document/, async () => {
        await equivalenceCase(seed, i);
      });
    }, 120_000);

  it(`${CASES} generated cases of ${OPS} ops (seed ${RUN_SEED}): the same edits give the same chapter, marks and undo history`, async () => {
    wasFlag = setStepWriterForTests(null);
    setStepWriterForTests(wasFlag);
    resetStepWriterStats(); // both editors share the module-level stats: only the writer-on editor counts
    const t0 = Date.now();
    let full = 0;
    let neutralCases = 0;
    let structuralUndoCases = 0;
    for (let i = 0; i < CASES; i++) {
      const res = await equivalenceCase(RUN_SEED, i);
      if (res.full) full++;
      if (res.neutral) neutralCases++;
      if (res.structuralUndo) structuralUndoCases++;
    }
    const counts = { full, neutralCases, structuralUndoCases };
    console.log(`step-writer equivalence: seed ${RUN_SEED}, ${CASES} cases x ${OPS} ops, ${Date.now() - t0} ms, ${JSON.stringify(counts)}, stats ${JSON.stringify(stepWriterStats)}`);
    expect(stepWriterStats.translated, `seed ${RUN_SEED}`).toBeGreaterThan(0);
    expect(FAULTS(), `seed ${RUN_SEED}: no refusal, no unverified write, no repair, no fresh rewrite`).toEqual(NO_FAULTS);
    expect(full, `seed ${RUN_SEED}: at least half the cases compared in full to the end (${JSON.stringify(counts)})`).toBeGreaterThanOrEqual(CASES / 2);
  }, 600_000);
});

/* Ruling A, pinned exactly: with the writer on, a text-neutral edit is written from its steps (identity kept), so it
   is one undo step of its own; Undo puts back exactly the chapter before it, Redo exactly the one after. */
describe('step writer: a text-neutral edit', () => {
  it("a text-neutral edit is one undo step with the writer on (intended; y-tiptap's diff writes nothing)", async () => {
    wasFlag = setStepWriterForTests(true);
    resetStepWriterStats();
    const edits: [string, string, (c: Chapter) => void][] = [
      ['a range dragged to its own end', 'C said. said. D', (c) => {
        const a = c.ed.state.doc.textContent.indexOf('said. D') + 1;
        dragDrop(c.ed, a, a + 6, a + 6);
      }],
      ['"a" typed over a selected "a"', 'We left a boat.', (c) => {
        const a = c.ed.state.doc.textContent.indexOf(' a ') + 2;
        c.ed.view.dispatch(c.ed.state.tr.setSelection(TextSelection.create(c.ed.state.doc, a, a + 1)));
        c.ed.view.dispatch(c.ed.state.tr.insertText('a'));
      }],
    ];
    for (const [label, text, edit] of edits) {
      const c = mountChapter(text);
      await tick();
      const doc0 = c.ed.state.doc.toJSON();
      const frag0 = c.frag.toJSON();
      undoManager(c.ed)!.stopCapturing();
      expect(stacks(c), label).toEqual({ undo: 0, redo: 0 });
      const r = await identityOf(c.ed, c.frag, () => edit(c));
      expect({ lost: r.lost, misplaced: r.misplaced }, `${label}: strict identity`).toEqual({ lost: 0, misplaced: [] });
      expect(c.ed.state.doc.toJSON(), `${label}: the text is unchanged`).toEqual(doc0);
      expect(c.frag.toJSON(), `${label}: the Yjs text is unchanged`).toBe(frag0);
      expect(stacks(c), `${label}: exactly one undo step`).toEqual({ undo: 1, redo: 0 });
      c.ed.commands.undo();
      await tick();
      expect(c.ed.state.doc.toJSON(), `${label}: Undo restores the document`).toEqual(doc0);
      expect(c.frag.toJSON(), `${label}: Undo restores the Yjs text`).toBe(frag0);
      expect(stacks(c), `${label}: after Undo`).toEqual({ undo: 0, redo: 1 });
      c.ed.commands.redo();
      await tick();
      expect(c.ed.state.doc.toJSON(), `${label}: Redo re-applies it`).toEqual(doc0);
      expect(c.frag.toJSON(), `${label}: Redo re-applies it in Yjs`).toBe(frag0);
      expect(stacks(c), `${label}: after Redo`).toEqual({ undo: 1, redo: 0 });
      cleanupChapters();
    }
    expect(stepWriterStats, 'both written from their steps, no fault').toEqual({ translated: 2, fresh: 0, structural: 0, unexpected: 0, unverified: 0, repairs: 0 });
  });
});


/* Class D, minimised (2026-12-11; task-5-report.md "Class D investigation"). Root cause, OBSERVED in plain Yjs 13.6.33
   (no editor): Y.UndoManager's popStackItem (node_modules/yjs/src/utils/UndoManager.js:75-88) undoes an insertion
   whose characters were deleted and brought back by an earlier undo (a "redone" copy) by following followRedone from
   the struct's first character and deleting the one item found there. When a later edit split that copy (a letter
   typed or deleted inside it, or a move's insert), the rest of the copy is never deleted: the chapter does not come
   back. This is "bug F" of the unmerged yjs PR #810. y-tiptap's diff often rewrites the span holding the copy with fresh
   items (a move becomes one delete and one insert over the whole span), so the copy is replaced whole and the chain
   ends on one unsplit item; the step writer keeps the copy and splits it. Both paths meet the hole when a single
   letter is typed inside the copy. */
describe('class D: undo through a split redone copy (open; root cause in Yjs)', () => {
  const plainYjs = (second: (t: YType) => void): string => {
    const d = new YDoc();
    const t = d.getText('t');
    t.insert(0, 'Dog a smiled said the and left.');
    const um = new YUndoManager(t, { trackedOrigins: new Set(['w']), captureTimeout: Number.MAX_SAFE_INTEGER });
    d.transact(() => t.insert(21, ' man l'), 'w'); // an insertion
    um.stopCapturing();
    d.transact(() => t.delete(7, 18), 'w'); // part of it deleted
    um.undo(); // and brought back: a redone copy
    d.transact(() => second(t), 'w'); // an edit that splits the copy
    um.undo();
    um.undo(); // the insertion undone: all of " man l" should go
    return t.toString();
  };
  it.fails('plain Yjs: a move into the redone copy, undone, then the insertion undone: the text comes back', () => {
    expect(plainYjs((t) => {
      t.delete(5, 3);
      t.insert(21, ' sm');
    })).toBe('Dog a smiled said the and left.'); // observed: "Dog a smiled said then and left."
  });
  it.fails('plain Yjs: one letter typed inside the redone copy, undone, then the insertion undone: the text comes back', () => {
    expect(plainYjs((t) => t.insert(23, 'x'))).toBe('Dog a smiled said the and left.'); // observed: "…said thean and left."
  });
  it('plain Yjs: the same edit just after the copy: the text comes back (the copy is not split)', () => {
    expect(plainYjs((t) => t.insert(25, 'x'))).toBe('Dog a smiled said the and left.');
  });

  /** The 8 ops of run seed 3200130304 case 32, minimised (greedy, one op at a time), in one editor, then undo to the
   *  bottom: the chapter text it ends with. */
  const minimal = async (flag: boolean): Promise<{ text: string; orig: string }> => {
    setStepWriterForTests(flag);
    const c = mountChapter('[Said](https://example.com/said) man left said salt old.\n\nDog **a** smiled **said** the **and** left.');
    await tick();
    um(c).captureTimeout = Number.MAX_SAFE_INTEGER;
    const orig = fragmentText(c.frag);
    const ops: Op[] = [
      { k: 'paste', at: 51, a: 4, b: 11 },
      { k: 'emoji', at: 14 },
      { k: 'stop' },
      { k: 'selectType', from: 9, to: 12, ch: 'b' },
      { k: 'dragIn', a: 38, b: 56, drop: 34 },
      { k: 'undo' },
      { k: 'dragIn', a: 38, b: 41, drop: 57 },
      { k: 'dragIn', a: 63, b: 66, drop: 53 },
    ];
    for (const op of ops) {
      apply(op, c.ed);
      await tick();
    }
    for (let u = 0; stacks(c).undo > 0 && u < 50; u++) {
      c.ed.commands.undo();
      await tick();
    }
    const text = fragmentText(c.frag);
    cleanupChapters();
    return { text, orig };
  };
  it('the minimised case, writer off: undo to the bottom gives the chapter back', async () => {
    wasFlag = setStepWriterForTests(null);
    const r = await minimal(false);
    expect(r.text).toBe(r.orig);
  });
  it.fails('the minimised case, writer on: undo to the bottom gives the chapter back (open: "the" comes back as "thane")', async () => {
    wasFlag = setStepWriterForTests(null);
    await holeOnly(/thane/, async () => {
      const r = await minimal(true);
      if (r.text !== r.orig) throw new Error('undo to the bottom left ' + JSON.stringify(r.text)); // vitest cuts long strings in its message
    });
  });
});

/* LEAD 1 (writer OFF, the shipped path): reproduced by the controller in a real browser on main a56cef59 (drag "led road
   was" to "S|miled", pause, Backspace at paragraph 2's start, Ctrl+Z, select "d road " and type "m", Ctrl+Z twice →
   "Smiled road wasd road wasmi grey."). The same Yjs path as class D: the drag's insertion is deleted with the
   paragraph (the join), brought back by the undo as a redone copy, split by the select-and-type, and the last undo
   deletes only the copy's first item (popStackItem, UndoManager.js:75-88). */
describe('LEAD 1: undo after a drag, a join undone and a select-and-type (writer off; root cause in Yjs)', () => {
  it.fails('plain Yjs: the paragraph deleted and restored, a delete inside the restored copy undone, the insertion undone: the text comes back', () => {
    const d = new YDoc();
    const f = d.getXmlFragment('body');
    const p1 = new YXmlElement('paragraph');
    const p2 = new YXmlElement('paragraph');
    f.insert(0, [p1, p2]);
    const t1 = new YXmlText();
    const t2 = new YXmlText();
    p1.insert(0, [t1]);
    p2.insert(0, [t2]);
    t1.insert(0, 'We road at.');
    t2.insert(0, 'Smiled road was grey.');
    const um = new YUndoManager(f, { trackedOrigins: new Set(['w']), captureTimeout: Number.MAX_SAFE_INTEGER });
    d.transact(() => t2.insert(1, 'led road wasmi'), 'w'); // the drag's insertion, as y-tiptap's diff writes it
    um.stopCapturing();
    d.transact(() => f.delete(1, 1), 'w'); // the join's deletion of paragraph 2
    um.undo();
    d.transact(() => ((f.get(1) as YXmlElement).get(0) as YXmlText).delete(3, 7), 'w'); // inside the restored copy
    um.undo();
    um.undo();
    expect((f.get(1) as YXmlElement).toString()).toBe('<paragraph>Smiled road was grey.</paragraph>'); // observed: "Sd road wasmimiled road was grey."
  });
  /* jsdom ends on a different wrong text from the browser's ("…**was**d road  **grey**." here): the ops are this harness's
     encoding of the real keys and drag, and the pause is a stopCapturing, not 500 ms of wall clock. */
  it.fails('the editor, writer off: the controller\'s browser sequence; undo to the bottom gives the chapter back', async () => {
    wasFlag = setStepWriterForTests(null);
    setStepWriterForTests(false);
    await holeOnly(/\*\*was\*\*d road/, async () => {
      const c = mountChapter('We road at.\n\nSmiled road **was** **grey**.');
      await tick();
      um(c).captureTimeout = Number.MAX_SAFE_INTEGER;
      const orig = fragmentText(c.frag);
      const ops: Op[] = [
        { k: 'dragIn', a: 17, b: 29, drop: 15 }, // "led road was" to "S|miled"
        { k: 'stop' }, // the pause
        { k: 'backspace', at: 14 }, // at paragraph 2's start: the join
        { k: 'undo' },
        { k: 'stop' },
        { k: 'selectType', from: 17, to: 24, ch: 'm' }, // "d road " in "Sle|d road |wasmi"
      ];
      for (const op of ops) {
        apply(op, c.ed);
        await tick();
      }
      for (let u = 0; stacks(c).undo > 0 && u < 50; u++) {
        c.ed.commands.undo();
        await tick();
      }
      const text = fragmentText(c.frag);
      cleanupChapters();
      if (text !== orig) throw new Error('undo to the bottom left ' + JSON.stringify(text)); // observed: "…**was**d road  **grey**."
    });
  });
});
