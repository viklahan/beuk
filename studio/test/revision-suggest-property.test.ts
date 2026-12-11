import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { Mapping } from '@tiptap/pm/transform';
import { acceptSuggestions } from '../src/revision/accept';
import { cleanupChapters, key, mountChapter, tick, type } from './suggest-harness';
import { undoManager } from '../src/editor/insert';
import { stubLayout } from './caret-pair';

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

describe(`Accept gives what Write mode gives: generated cases (seed ${RUN_SEED})`, () => {
  let made = 0;
  let noChange = 0;
  for (let b = 0; b < BATCHES; b++) {
    it(`batch ${b + 1} of ${BATCHES}`, async () => {
      const per = Math.ceil(CASES / BATCHES);
      for (let i = b * per; i < Math.min(CASES, (b + 1) * per); i++) {
        const caseSeed = (RUN_SEED + Math.imul(i, 0x9e3779b1)) >>> 0;
        const r = mulberry32(caseSeed);
        const text = genDoc(r);
        const w = mountChapter(text);
        const edit = genEdit(r, w.ed);
        const k = mulberry32(caseSeed ^ 0x2545f491)() < 0.3 ? joinIndex(w.ed, edit) : null;
        const where = `run seed ${RUN_SEED}, case ${i} (seed ${caseSeed}): ${edit.label}${k === null ? '' : `, then paragraph ${k} joined`} in ${JSON.stringify(text)}`;
        await run(w.ed, edit, 'write');
        if (k !== null) await joinAt(w.ed, k);
        const wantText = w.text();
        const wantDoc = w.ed.state.doc.toJSON();
        if (wantText === text) {
          noChange++; // the edit changes nothing in Write mode (Backspace at the very start): nothing to compare
          cleanupChapters();
          continue;
        }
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
        expect(s.revisions().length, `${where}: recorded`).toBeGreaterThan(0);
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
        made++;
        cleanupChapters();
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
