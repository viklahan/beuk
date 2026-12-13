import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { prosemirrorToYXmlFragment } from 'y-prosemirror';
import {
  absolutePositionToRelativePosition,
  initProseMirrorDoc,
  relativePositionToAbsolutePosition,
  updateYFragment,
  ySyncPluginKey,
  type ProsemirrorBinding,
  type ProsemirrorMapping,
} from '@tiptap/y-tiptap';
import type { Editor } from '@tiptap/core';
import { EditorState, TextSelection, type Transaction } from '@tiptap/pm/state';
import { Schema, type Node as PMNode } from '@tiptap/pm/model';
import { Mapping, ReplaceStep } from '@tiptap/pm/transform';
import { bookSchema, fragmentText, toDoc, toText } from '@book/editor/index.js';
import {
  STEP_WRITER,
  isTextStep,
  resetStepWriterStats,
  setStepWriterForTests,
  stepWriterStats,
  writeTextSteps,
  type StepBatch,
  type WriteOutcome,
} from '../src/editor/stepWriter';
import { undoManager } from '../src/editor/insert';
import { charIds, dragDrop, identityBetween, identityOf, ytiptapKind } from './step-writer-harness';
import { cleanupChapters, mountChapter, posOf, press, tick, type } from './suggest-harness';
import { stubLayout } from './caret-pair';

/* The step writer as a pure function (plan 2026-12-11 fork-binding-text-steps, Task 2): no editor. A chapter is put in
   Yjs the way the studio's writers put it there (y-prosemirror), read back the way the binding reads it
   (initProseMirrorDoc: the batch's start and the binding's mapping), and a transaction built on that start is written
   from its own steps. The property: a character that survives keeps its own item on its own place; typed and moved
   text gets new items; what cannot be translated gets all-new items (a loss, never a misplacement); a refusal writes
   nothing. */

type Ctx = { ydoc: Y.Doc; frag: Y.XmlFragment; mapping: ProsemirrorMapping; doc: PMNode };
type Delta = { insert: string; attributes?: Record<string, unknown> };

function setup(doc: PMNode, schema: Schema = bookSchema): { ydoc: Y.Doc; frag: Y.XmlFragment; mapping: ProsemirrorMapping; start: PMNode } {
  const ydoc = new Y.Doc();
  const frag = ydoc.getXmlFragment('body');
  prosemirrorToYXmlFragment(doc, frag);
  const init = initProseMirrorDoc(frag, schema);
  return { ydoc, frag, mapping: init.mapping, start: init.doc };
}

function ctxOf(doc: PMNode): Ctx {
  const { ydoc, frag, mapping, start } = setup(doc);
  return { ydoc, frag, mapping, doc: start };
}

function batchOf(start: PMNode, build: (tr: Transaction) => void): StepBatch {
  const tr = EditorState.create({ doc: start }).tr;
  build(tr);
  return { start, steps: tr.steps, docs: tr.docs, end: tr.doc, broken: false };
}

const mappingOf = (b: StepBatch) => new Mapping(b.steps.map((s) => s.getMap()));
const textAt = (doc: PMNode) => (p: number) => doc.textBetween(p, p + 1);

/** Per textblock (document order): its XmlText's delta, and its PM text nodes as a delta (key = mark name, value =
 *  the mark's attrs; no `attributes` for an unmarked run). A textblock's Y element holds at most one child. */
function deltaOf(frag: Y.XmlFragment, doc: PMNode): { y: Delta[][]; pm: Delta[][] } {
  const y: Delta[][] = [];
  const pm: Delta[][] = [];
  const walk = (node: PMNode, yel: Y.XmlFragment | Y.XmlElement) => {
    if (node.isTextblock) {
      expect(yel.length, `a ${node.type.name}'s Y element holds at most one child`).toBeLessThanOrEqual(1);
      const t = yel.length ? yel.get(0) : null;
      y.push(t instanceof Y.XmlText ? (t.toDelta() as Delta[]) : []);
      const runs: Delta[] = [];
      node.forEach((c) => {
        const attributes: Record<string, unknown> = {};
        for (const mk of c.marks) attributes[mk.type.name] = mk.attrs;
        runs.push(c.marks.length ? { insert: c.text!, attributes } : { insert: c.text! });
      });
      pm.push(runs);
      return;
    }
    node.forEach((c, _o, i) => walk(c, yel.get(i) as Y.XmlElement));
  };
  walk(doc, frag);
  return { y, pm };
}

/** The position of `needle`'s nth occurrence (1-based) inside the document's textblocks. */
function posIn(doc: PMNode, needle: string, nth = 1): number {
  let seen = 0;
  let at = -1;
  doc.descendants((n, p) => {
    if (at !== -1) return false;
    if (!n.isTextblock) return true;
    const t = n.textContent;
    for (let i = t.indexOf(needle); i !== -1 && at === -1; i = t.indexOf(needle, i + 1)) if (++seen === nth) at = p + 1 + i;
    return false;
  });
  if (at === -1) throw new Error(`posIn: no ${JSON.stringify(needle)} #${nth}`);
  return at;
}

/** Every position inside a textblock of `doc`: from the start of its content to its end, both included. */
function textPositions(doc: PMNode): number[] {
  const out: number[] = [];
  doc.descendants((n, p) => {
    if (!n.isTextblock) return true;
    for (let i = 0; i <= n.content.size; i++) out.push(p + 1 + i);
    return false;
  });
  return out;
}

/** The Y element at `path` from the fragment down (no checks: the tests build the shape they read). */
function yAt(frag: Y.XmlFragment, path: readonly number[]): Y.XmlElement {
  let y: Y.XmlFragment | Y.XmlElement = frag;
  for (const i of path) y = y.get(i) as Y.XmlElement;
  return y as Y.XmlElement;
}

/** ProseMirror's own drop of a moved selection (as the harness's dragDrop, on a bare transaction). */
function drag(tr: Transaction, a: number, b: number, dropAt: number): void {
  const slice = tr.doc.slice(a, b);
  tr.delete(a, b);
  const at = tr.mapping.map(dropAt);
  tr.replaceRange(at, at, slice);
}

const sizeOf = (b: StepBatch) => ({
  inserted: b.steps.reduce((n, s) => n + (s as ReplaceStep).slice.size, 0),
  removed: b.steps.reduce((n, s) => n + ((s as ReplaceStep).to - (s as ReplaceStep).from), 0),
});

/** Y.snapshot around `fn`: the same before and after = `fn` wrote nothing. */
function writesNothing(ydoc: Y.Doc, fn: () => void): boolean {
  const before = Y.snapshot(ydoc);
  fn();
  return Y.equalSnapshots(before, Y.snapshot(ydoc));
}

/** The binding's own pass over the batch's end, as `_prosemirrorChanged` runs it after the writer. */
const reconcile = (c: Ctx, end: PMNode) => updateYFragment(c.ydoc, c.frag, end, { mapping: c.mapping, isOMark: new Map() });

/** One batch on the context's document: written, must come back `translated`; then the text, the deltas and the
 *  identity (every old character kept or deleted as the steps say, every typed or moved one fresh) are checked; the
 *  context moves to the batch's end. Then the binding's own pass runs, as it does after every write, and must write
 *  nothing. That pass also maps the top-level blocks to the end, which the next batch's identity check reads; below
 *  the top level the writer itself has mapped them to the end (Task 3). */
function translate(c: Ctx, build: (tr: Transaction, doc: PMNode) => void, label: string): StepBatch {
  const start = c.doc;
  const before = charIds(start, c.frag);
  const b = batchOf(start, (tr) => build(tr, start));
  expect(writeTextSteps(c.ydoc, c.frag, c.mapping, b), label).toBe('translated');
  c.doc = b.end;
  const { y, pm } = deltaOf(c.frag, b.end);
  expect(y, `${label}: deltas`).toEqual(pm);
  expect(fragmentText(c.frag), `${label}: text`).toBe(toText(b.end));
  const r = identityBetween(before, charIds(b.end, c.frag), mappingOf(b), textAt(start));
  const { inserted, removed } = sizeOf(b);
  expect(r, `${label}: identity`).toEqual({ kept: before.size - removed, lost: 0, deleted: removed, fresh: inserted, misplaced: [] });
  expect(writesNothing(c.ydoc, () => reconcile(c, b.end)), `${label}: the reconcile pass wrote`).toBe(true);
  return b;
}

const strong = bookSchema.marks.strong!.create();
const link = bookSchema.marks.link!.create({ href: 'https://example.com' });
const para = (...content: PMNode[]) => bookSchema.nodes.paragraph!.create(null, content);
const docOf = (...blocks: PMNode[]) => bookSchema.nodes.doc!.create(null, blocks);
const txt = (s: string, marks: readonly ReturnType<typeof bookSchema.mark>[] = []) => bookSchema.text(s, marks);

/** Every translated case of this file, by name: each runs on its own context and returns its batches. */
type Case = () => StepBatch[];
const CASES: Record<string, Case> = {
  'typed duplicate': () => [translate(ctxOf(toDoc('C said. D')), (tr) => tr.insertText('said. ', 3), 'typed duplicate')],
  Backspace: () =>
    [translate(ctxOf(toDoc('Hello world.')), (tr, d) => {
      const p = posIn(d, ' world');
      tr.delete(p - 1, p);
    }, 'Backspace')],
  'a selection replaced': () =>
    [translate(ctxOf(toDoc('The quick brown fox.')), (tr, d) => tr.insertText('slow', posIn(d, 'quick'), posIn(d, 'quick') + 5), 'a selection replaced')],
  'a sentence dragged inside its paragraph': () => {
    const P = 'A: "Go home now," she said. B: "Stay here," she said.';
    return [translate(ctxOf(toDoc(P)), (tr) => drag(tr, 1, 1 + 'A: "Go home now," she said. '.length, 1 + P.length), 'a sentence dragged inside its paragraph')];
  },
  'a cross-paragraph inline drag': () =>
    [translate(ctxOf(toDoc('One two three.\n\nFour five six.')), (tr, d) => drag(tr, posIn(d, 'two '), posIn(d, 'two ') + 4, posIn(d, 'five')), 'a cross-paragraph inline drag')],
  'plain after bold': () => [translate(ctxOf(docOf(para(txt('Bold', [strong]), txt(' tail')))), (tr) => tr.insert(5, txt('x')), 'plain after bold')],
  'bold inside plain': () => [translate(ctxOf(docOf(para(txt('plain words')))), (tr, d) => tr.insert(posIn(d, 'words'), txt('B', [strong])), 'bold inside plain')],
  "typed at a link's end": () => [translate(ctxOf(docOf(para(txt('site', [link]), txt(' after')))), (tr) => tr.insertText('s', 5), "typed at a link's end")],
  "linked text at a link's end": () => [translate(ctxOf(docOf(para(txt('site', [link]), txt(' after')))), (tr) => tr.insert(5, txt('X', [link])), "linked text at a link's end")],
  'a selection across bold|plain replaced by one letter': () =>
    [translate(ctxOf(docOf(para(txt('bold', [strong]), txt(' plain')))), (tr) => tr.insertText('x', 3, 1 + 'bold pl'.length), 'a selection across bold|plain')],
  'typing into an empty paragraph (no XmlText)': () => {
    const c = ctxOf(docOf(para(txt('Before.')), bookSchema.nodes.paragraph!.create(), para(txt('After.'))));
    expect((c.frag.get(1) as Y.XmlElement).length, 'the empty paragraph holds no XmlText').toBe(0);
    const b = translate(c, (tr, d) => tr.insertText('Hi', d.child(0).nodeSize + 1), 'typing into an empty paragraph');
    expect((c.frag.get(1) as Y.XmlElement).get(0), 'typing created one').toBeInstanceOf(Y.XmlText);
    return [b];
  },
  'Backspace to empty, then typing into it': () => {
    const c = ctxOf(docOf(para(txt('Before.')), para(txt('A')), para(txt('After.'))));
    const at = c.doc.child(0).nodeSize + 1;
    const b1 = translate(c, (tr) => tr.delete(at, at + 1), 'Backspace to empty');
    const el = c.frag.get(1) as Y.XmlElement;
    expect(el.length, 'its XmlText kept').toBe(1);
    expect((el.get(0) as Y.XmlText).length, 'empty').toBe(0);
    const b2 = translate(c, (tr) => tr.insertText('Back', at), 'typing into the emptied paragraph');
    return [b1, b2];
  },
  'plain typed at the start of a bold run at paragraph start': () =>
    [translate(ctxOf(docOf(para(txt('Bold', [strong]), txt(' rest')))), (tr) => tr.insert(1, txt('x')), 'plain at the start of a bold run')],
  "ProseMirror's own typing at the start of a bold run at paragraph start": () =>
    [translate(ctxOf(docOf(para(txt('Bold', [strong]), txt(' rest')))), (tr) => tr.insertText('x', 1), "PM's typing at the start of a bold run")],
  'typed duplicate in a list item': () => [translate(ctxOf(toDoc('- one\n- C said. D')), (tr, d) => tr.insertText('said. ', posIn(d, 'said')), 'typed duplicate in a list item')],
  'typed duplicate in a quote line': () => [translate(ctxOf(toDoc('> first\n> C said. D')), (tr, d) => tr.insertText('said. ', posIn(d, 'said')), 'typed duplicate in a quote line')],
  'typed duplicate in a paragraph in a container': () =>
    [translate(ctxOf(toDoc('::: center\nC said. D\n:::')), (tr, d) => tr.insertText('said. ', posIn(d, 'said')), 'typed duplicate in a container')],
  'astral characters': () => {
    const c = ctxOf(toDoc('Smile here.'));
    const at = posIn(c.doc, ' here');
    const b1 = translate(c, (tr) => tr.insertText('😀', at), 'an emoji typed');
    expect(c.doc.textContent).toBe('Smile😀 here.');
    const b2 = translate(c, (tr) => tr.delete(at, at + 2), 'the emoji deleted whole');
    expect(c.doc.textContent).toBe('Smile here.');
    return [b1, b2];
  },
};

/** The refusal cases: each returns its batch, the outcome and whether the write left Yjs untouched. */
type Refusal = () => { b: StepBatch; outcome: WriteOutcome; untouched: boolean };
function refused(c: Ctx, b: StepBatch): { b: StepBatch; outcome: WriteOutcome; untouched: boolean } {
  let outcome: WriteOutcome = 'translated';
  const untouched = writesNothing(c.ydoc, () => (outcome = writeTextSteps(c.ydoc, c.frag, c.mapping, b)));
  return { b, outcome, untouched };
}
const STRUCTURAL: Record<string, Refusal> = {
  'a mark step after typing': () => {
    const c = ctxOf(toDoc('Alpha beta.\n\nGamma.'));
    return refused(c, batchOf(c.doc, (tr) => {
      tr.insertText('x', 2);
      tr.addMark(1, 4, strong);
    }));
  },
  'a block replace': () => {
    const c = ctxOf(toDoc('Alpha beta.\n\nGamma.'));
    return refused(c, batchOf(c.doc, (tr) => tr.replaceWith(0, c.doc.child(0).nodeSize, para(txt('New.')))));
  },
  'a setNodeMarkup after typing': () => {
    const c = ctxOf(toDoc('Alpha beta.\n\nGamma.'));
    return refused(c, batchOf(c.doc, (tr) => {
      tr.insertText('x', 2);
      tr.setNodeMarkup(0, bookSchema.nodes.heading);
    }));
  },
};
const UNEXPECTED: Record<string, Refusal> = {
  'a block Yjs does not hold': () => {
    const c = ctxOf(toDoc('One.\n\nTwo.'));
    c.frag.delete(1, 1);
    return refused(c, batchOf(c.doc, (tr) => tr.insertText('x', posIn(c.doc, 'Two'))));
  },
  'a block Yjs holds under another name': () => {
    const c = ctxOf(toDoc('One.\n\nTwo.'));
    c.ydoc.transact(() => {
      c.frag.delete(1, 1);
      const h = new Y.XmlElement('heading');
      c.frag.insert(1, [h]);
      h.insert(0, [new Y.XmlText('Two.')]);
      c.mapping.set(h, c.doc.child(1)); // mapped to the start's block, so only the name refuses it
    });
    return refused(c, batchOf(c.doc, (tr) => tr.insertText('x', posIn(c.doc, 'Two'))));
  },
  // Yjs moved on structurally since the start (a block inserted above): the path names another block. Same text: the
  // steps would land in the wrong paragraph (a misplacement); other text: fresh would rewrite the wrong one.
  'Yjs holds an extra paragraph above, with the same text': () => {
    const c = ctxOf(toDoc('Intro.\n\nYes.'));
    c.ydoc.transact(() => {
      const p = new Y.XmlElement('paragraph');
      c.frag.insert(1, [p]);
      p.insert(0, [new Y.XmlText('Yes.')]);
    });
    return refused(c, batchOf(c.doc, (tr) => tr.insertText('x', posIn(c.doc, 'Yes'))));
  },
  'Yjs holds an extra paragraph above, with other text': () => {
    const c = ctxOf(toDoc('Intro.\n\nYes.'));
    c.ydoc.transact(() => {
      const p = new Y.XmlElement('paragraph');
      c.frag.insert(1, [p]);
      p.insert(0, [new Y.XmlText('Other.')]);
    });
    return refused(c, batchOf(c.doc, (tr) => tr.insertText('x', posIn(c.doc, 'Yes'))));
  },
  'a textblock holding a non-text child (Beuk: text* only)': () => {
    const schema = new Schema({
      nodes: { doc: { content: 'paragraph+' }, paragraph: { content: 'inline*' }, text: { group: 'inline' }, pin: { group: 'inline', inline: true, atom: true } },
    });
    const { ydoc, frag, mapping, start } = setup(schema.node('doc', null, [schema.node('paragraph', null, [schema.text('One'), schema.node('pin'), schema.text('Two')])]), schema);
    const c: Ctx = { ydoc, frag, mapping, doc: start };
    return refused(c, batchOf(start, (tr) => tr.insertText('x', 2)));
  },
  'a broken batch': () => {
    const c = ctxOf(toDoc('One.'));
    return refused(c, { ...batchOf(c.doc, (tr) => tr.insertText('x', 2)), broken: true });
  },
  'a batch with no steps': () => {
    const c = ctxOf(toDoc('One.'));
    return refused(c, batchOf(c.doc, () => undefined));
  },
  'a mark that does not exclude itself (y-tiptap would key it name--hash)': () => {
    const schema = new Schema({
      nodes: { doc: { content: 'paragraph+' }, paragraph: { content: 'text*' }, text: {} },
      marks: { note: { attrs: { id: { default: '' } }, excludes: '' } },
    });
    const { ydoc, frag, mapping, start } = setup(schema.node('doc', null, [schema.node('paragraph', null, [schema.text('One.')])]), schema);
    const c: Ctx = { ydoc, frag, mapping, doc: start };
    return refused(c, batchOf(start, (tr) => tr.insert(2, schema.text('x', [schema.marks.note!.create({ id: '1' })]))));
  },
};

describe('writeTextSteps', () => {
  it('typed duplicate: translated; every old character keeps its own place, the typed ones are new', () => {
    const { ydoc, frag, mapping, start } = setup(toDoc('C said. D'));
    const before = charIds(start, frag);
    const b = batchOf(start, (tr) => tr.insertText('said. ', 3));
    expect(writeTextSteps(ydoc, frag, mapping, b)).toBe('translated');
    expect(fragmentText(frag)).toBe('C said. said. D');
    const r = identityBetween(before, charIds(b.end, frag), mappingOf(b), textAt(start));
    expect(r).toEqual({ kept: 9, lost: 0, deleted: 0, fresh: 6, misplaced: [] });
  });

  it('Backspace, a selection replaced, a sentence dragged inside its paragraph, a cross-paragraph inline drag (two steps): translated, strict identity', () => {
    expect(CASES.Backspace!()[0]!.end.textContent).toBe('Hell world.');
    expect(CASES['a selection replaced']!()[0]!.end.textContent).toBe('The slow brown fox.');
    const [inPara] = CASES['a sentence dragged inside its paragraph']!();
    expect(inPara!.steps.length, 'a drag is a delete and an insert').toBe(2);
    expect(inPara!.end.textContent).toBe('B: "Stay here," she said.A: "Go home now," she said. ');
    const [cross] = CASES['a cross-paragraph inline drag']!();
    expect(cross!.steps.length, 'a drag is a delete and an insert').toBe(2);
    expect([cross!.end.child(0).textContent, cross!.end.child(1).textContent]).toEqual(['One three.', 'Four two five six.']);
  });

  it('writes marks exactly as the step has them (Review Focus 1, 2)', () => {
    // each case checks its deltas (Yjs against the PM text nodes) and returns only on 'translated'
    for (const name of ['plain after bold', 'bold inside plain', "typed at a link's end", "linked text at a link's end", 'a selection across bold|plain replaced by one letter']) {
      const [b] = CASES[name]!();
      expect(b!.end.childCount, name).toBe(1);
    }
    // what ProseMirror made of each, so a change in its mark rules is seen here first
    const plainAfterBold = CASES['plain after bold']!()[0]!.end.child(0);
    expect(plainAfterBold.childCount).toBe(2);
    expect(plainAfterBold.child(1).text).toBe('x tail');
    const typedAtLink = CASES["typed at a link's end"]!()[0]!.end.child(0);
    expect(typedAtLink.child(0).text, 'a link does not take typing at its end').toBe('site');
    const across = CASES['a selection across bold|plain replaced by one letter']!()[0]!.end.child(0);
    expect(across.textContent).toBe('boxain');
    const plainAtStart = CASES['plain typed at the start of a bold run at paragraph start']!()[0]!.end.child(0);
    expect([plainAtStart.child(0).text, plainAtStart.child(0).marks.length], 'plain before the bold run').toEqual(['x', 0]);
    CASES["ProseMirror's own typing at the start of a bold run at paragraph start"]!();
  });

  it('a nested textblock (a list item, a quote line, a paragraph in a container): typed duplicate translated, strict identity', () => {
    // the first batch after a projection: the mapping holds every level as createNodeFromYElement left it
    for (const [name, outer, inner] of [
      ['typed duplicate in a list item', 'list', 'listItem'],
      ['typed duplicate in a quote line', 'quote', 'quoteLine'],
      ['typed duplicate in a paragraph in a container', 'container', 'paragraph'],
    ] as const) {
      const [b] = CASES[name]!();
      const wrapper = b!.end.child(0);
      expect([wrapper.type.name, wrapper.lastChild!.type.name], name).toEqual([outer, inner]);
      expect(wrapper.lastChild!.textContent, name).toBe('C said. said. D');
    }
  });

  it('nested list items and quote lines: positions after the edit are what a fresh projection gives', () => {
    // (toDoc gives list/listItem and quote/quoteLine: asserted below)
    for (const [where, word] of [['list item', 'two'], ['quote line', 'first']] as const) {
      const { ydoc, frag, mapping, start } = setup(toDoc('- one\n- two\n- three\n\n> first\n> second\n\nAfter.'));
      expect([start.child(0).type.name, start.child(0).child(1).type.name, start.child(1).type.name, start.child(1).child(0).type.name]).toEqual([
        'list',
        'listItem',
        'quote',
        'quoteLine',
      ]);
      const b = batchOf(start, (tr) => tr.insertText('xyz', posIn(start, word)));
      expect(writeTextSteps(ydoc, frag, mapping, b), where).toBe('translated');
      updateYFragment(ydoc, frag, b.end, { mapping, isOMark: new Map() });
      const truth = initProseMirrorDoc(frag, bookSchema).mapping;
      for (const p of textPositions(b.end)) {
        const rel = absolutePositionToRelativePosition(p, frag, mapping);
        expect(JSON.stringify(rel), `${where}, position ${p}`).toBe(JSON.stringify(absolutePositionToRelativePosition(p, frag, truth)));
        // and back: a caret anywhere (inside the nested block too) comes back where it was
        expect(relativePositionToAbsolutePosition(ydoc, frag, rel, mapping), `${where}, position ${p} back`).toBe(p);
      }
      if (where === 'list item') expect(mapping.get(yAt(frag, [0, 1])), 'the touched list item maps to the end').toBe(b.end.child(0).child(1));
    }
  });

  it('a second and a third batch on a nested textblock (list item, quote line, container paragraph): translated, the binding\'s pass run between', () => {
    // the binding's own updateYFragment maps only the top-level block; the writer must leave the levels below mapped to
    // the end, or the next batch on the same block is refused (observed before Task 3: translated, unexpected)
    for (const [where, md, outer] of [
      ['list item', '- one\n- C said. D\n- three', 'list'],
      ['quote line', '> first\n> C said. D', 'quote'],
      ['container paragraph', '::: center\nC said. D\n:::', 'container'],
    ] as const) {
      const c = ctxOf(toDoc(md));
      expect(c.doc.child(0).type.name, where).toBe(outer);
      for (const n of [1, 2, 3]) translate(c, (tr, d) => tr.insertText('said. ', posIn(d, 'said')), `${where}, batch ${n}`);
      expect(c.doc.textContent, where).toContain('C said. said. said. said. D');
      const truth = initProseMirrorDoc(c.frag, bookSchema).mapping;
      for (const p of textPositions(c.doc))
        expect(JSON.stringify(absolutePositionToRelativePosition(p, c.frag, c.mapping)), `${where}, position ${p}`).toBe(
          JSON.stringify(absolutePositionToRelativePosition(p, c.frag, truth)),
        );
    }
  });

  it('the mapping after a write: each element below the top level maps to the end, the XmlText to its text nodes (none when empty); the top level is left for the binding', () => {
    const sameNodes = (got: unknown, block: PMNode) =>
      Array.isArray(got) && got.length === block.childCount && got.every((n, i) => n === block.child(i));

    // translated, a list item (list > listItem): the list keeps start's node until the binding's pass compares it deep
    {
      const c = ctxOf(toDoc('- one\n- two\n\nAfter.'));
      const b = batchOf(c.doc, (tr) => tr.insertText('xyz', posIn(c.doc, 'two')));
      expect(writeTextSteps(c.ydoc, c.frag, c.mapping, b)).toBe('translated');
      expect(c.mapping.get(yAt(c.frag, [0])), 'the top level left alone').toBe(c.doc.child(0));
      expect(c.mapping.get(yAt(c.frag, [0, 1])), 'the list item').toBe(b.end.child(0).child(1));
      expect(sameNodes(c.mapping.get(yAt(c.frag, [0, 1]).get(0)), b.end.child(0).child(1)), "the list item's XmlText").toBe(true);
      expect(c.mapping.get(yAt(c.frag, [0, 0])), 'the untouched list item').toBe(b.end.child(0).child(0));
    }
    // translated, a top-level paragraph: the element left alone, its XmlText to the end's text nodes
    {
      const c = ctxOf(docOf(para(txt('Bold', [strong]), txt(' tail'))));
      const b = batchOf(c.doc, (tr) => tr.insert(5, txt('x')));
      expect(writeTextSteps(c.ydoc, c.frag, c.mapping, b)).toBe('translated');
      expect(c.mapping.get(yAt(c.frag, [0])), 'the top level left alone').toBe(c.doc.child(0));
      expect(sameNodes(c.mapping.get(yAt(c.frag, [0]).get(0)), b.end.child(0)), "the paragraph's XmlText").toBe(true);
    }
    // translated, a quote line emptied: its XmlText kept, and no entry for it (as updateYFragment.ts:171-174). A
    // projection maps no XmlText, so a first batch gives it its entry; the second empties the line.
    {
      const c = ctxOf(toDoc('> first\n> AB'));
      const at = posIn(c.doc, 'AB');
      translate(c, (tr) => tr.delete(at + 1, at + 2), 'a quote line: B deleted');
      const yt = yAt(c.frag, [0, 1]).get(0);
      expect(sameNodes(c.mapping.get(yt as Y.XmlText), c.doc.child(0).child(1)), 'the entry the first batch gave').toBe(true);
      const b = batchOf(c.doc, (tr) => tr.delete(at, at + 1));
      expect(writeTextSteps(c.ydoc, c.frag, c.mapping, b)).toBe('translated');
      expect(yAt(c.frag, [0, 1]).get(0), 'its XmlText kept').toBe(yt);
      expect(c.mapping.get(yAt(c.frag, [0, 1])), 'the quote line').toBe(b.end.child(0).child(1));
      expect(c.mapping.has(yt as Y.XmlText), 'no entry for an empty XmlText').toBe(false);
    }
    // translated, typing into an empty quote line (no XmlText): the new XmlText mapped
    {
      const q = bookSchema.nodes.quote!.create(null, [bookSchema.nodes.quoteLine!.create(null, [txt('first')]), bookSchema.nodes.quoteLine!.create()]);
      const c = ctxOf(docOf(q));
      expect(yAt(c.frag, [0, 1]).length, 'the empty quote line holds no XmlText').toBe(0);
      const at = c.doc.child(0).child(0).nodeSize + 2;
      const b = batchOf(c.doc, (tr) => tr.insertText('Hi', at));
      expect(writeTextSteps(c.ydoc, c.frag, c.mapping, b)).toBe('translated');
      expect(b.end.child(0).child(1).textContent).toBe('Hi');
      expect(c.mapping.get(yAt(c.frag, [0, 1])), 'the quote line').toBe(b.end.child(0).child(1));
      expect(sameNodes(c.mapping.get(yAt(c.frag, [0, 1]).get(0)), b.end.child(0).child(1)), 'the new XmlText').toBe(true);
    }
    // fresh, a list item: the new XmlText mapped, the removed one's entry gone (a first batch gives it one)
    {
      const c = ctxOf(toDoc('- one\n- two'));
      translate(c, (tr, d) => tr.insertText('w', posIn(d, 'two')), 'a list item: w typed');
      const old = yAt(c.frag, [0, 1]).get(0) as Y.XmlText;
      expect(c.mapping.has(old), 'the entry the first batch gave').toBe(true);
      old.insert(0, 'Z'); // Yjs moved on; the batch did not see it
      const b = batchOf(c.doc, (tr) => tr.insertText('xyz', posIn(c.doc, 'two')));
      expect(writeTextSteps(c.ydoc, c.frag, c.mapping, b)).toBe('fresh');
      expect(c.mapping.get(yAt(c.frag, [0])), 'the top level left alone').toBe(c.doc.child(0));
      expect(c.mapping.get(yAt(c.frag, [0, 1])), 'the list item').toBe(b.end.child(0).child(1));
      const yt = yAt(c.frag, [0, 1]).get(0);
      expect(yt, 'a new XmlText').not.toBe(old);
      expect(sameNodes(c.mapping.get(yt as Y.XmlText), b.end.child(0).child(1)), 'the new XmlText').toBe(true);
      expect(c.mapping.has(old), "the removed XmlText's entry").toBe(false);
    }
  });

  it('empty paragraphs (Review Focus 3)', () => {
    CASES['typing into an empty paragraph (no XmlText)']!();
    CASES['Backspace to empty, then typing into it']!();
  });

  it('astral characters (Review Focus 4)', () => {
    CASES['astral characters']!();
  });

  it("a write that leaves Yjs other than the end: unverified, the mapping not refreshed, the binding's pass repairs it", () => {
    // forced with a deliberately wrong `end` (same structure, other text or marks): the steps write their own text, the
    // writer's check against `end` must see the difference and leave the mapping alone, so y-tiptap's deep compare
    // still reaches the textblock and writes `end` there, as before Task 3
    const cases: [string, PMNode, (d: PMNode) => number, string, PMNode][] = [
      ['a list item, other text', toDoc('- one\n- two\n\nAfter.'), (d) => posIn(d, 'two'), 'xyz', toDoc('- one\n- xyztwX\n\nAfter.')],
      ['a quote line, other text', toDoc('> first\n> second'), (d) => posIn(d, 'second'), 'xyz', toDoc('> first\n> xyzsecondQ')],
      ['a top-level paragraph, other text', toDoc('Alpha.'), (d) => posIn(d, 'lpha'), 'x', toDoc('AxlphaZ.')],
      ['a top-level paragraph, other marks', toDoc('Alpha.'), (d) => posIn(d, 'lpha'), 'x', docOf(para(txt('A'), txt('x', [strong]), txt('lpha.')))],
      // as many runs as the end has text nodes, the same text: only the marks differ
      ['a top-level paragraph, the same runs, other marks', toDoc('Alpha.'), (d) => posIn(d, 'lpha'), 'x', docOf(para(txt('Axlpha.', [strong])))],
      [
        "a linked paragraph, the link's attrs other",
        docOf(para(txt('site', [link]))),
        () => 2,
        'X',
        docOf(para(txt('sXite', [bookSchema.marks.link!.create({ href: 'https://example.org' })]))),
      ],
    ];
    for (const [name, doc, at, typed, wrongEnd] of cases) {
      const c = ctxOf(doc);
      const real = batchOf(c.doc, (tr) => tr.insertText(typed, at(c.doc)));
      if (name.startsWith('a linked')) expect(real.end.child(0).childCount, `${name}: typing inside a link keeps it one run`).toBe(1);
      const b: StepBatch = { ...real, end: wrongEnd };
      const path = b.end.child(0).isTextblock ? [0] : [0, b.end.child(0).childCount - 1];
      const ytBefore = yAt(c.frag, path).get(0);
      const entriesBefore = path.map((_, d) => c.mapping.get(yAt(c.frag, path.slice(0, d + 1))));
      const textEntryBefore = c.mapping.get(ytBefore as Y.XmlText);
      expect(writeTextSteps(c.ydoc, c.frag, c.mapping, b), name).toBe('unverified');
      expect(fragmentText(c.frag), `${name}: the steps were written`).toBe(toText(real.end));
      path.forEach((_, d) => expect(c.mapping.get(yAt(c.frag, path.slice(0, d + 1))), `${name}: level ${d} not refreshed`).toBe(entriesBefore[d]));
      expect(c.mapping.get(yAt(c.frag, path).get(0) as Y.XmlText), `${name}: the XmlText not refreshed`).toBe(textEntryBefore);
      reconcile(c, b.end);
      expect(fragmentText(c.frag), `${name}: the binding's pass wrote the end`).toBe(toText(wrongEnd));
      const { y, pm } = deltaOf(c.frag, wrongEnd);
      expect(y, `${name}: deltas after the pass`).toEqual(pm);
    }
  });

  it('the reconcile pass then writes nothing', () => {
    // after every write of every translated case above, the binding's own updateYFragment over the batch's end
    let n = 0;
    for (const run of Object.values(CASES)) n += run().length;
    expect(n, 'every case ran').toBeGreaterThanOrEqual(Object.keys(CASES).length);
    // the control: the same check sees the pass write when Yjs and the end differ
    const c = ctxOf(toDoc('Alpha.'));
    const b = batchOf(c.doc, (tr) => tr.insertText('x', 2));
    expect(writesNothing(c.ydoc, () => reconcile(c, b.end)), 'the pass writes an edit the writer did not make').toBe(false);
  });

  it('a Yjs text that is not the batch start: fresh; the touched paragraph all new items, the others kept', () => {
    const c = ctxOf(toDoc('First para.\n\nSecond para.\n\nThird para.'));
    const start = c.doc;
    const before = charIds(start, c.frag);
    ((c.frag.get(1) as Y.XmlElement).get(0) as Y.XmlText).insert(0, 'Z'); // Yjs moved on; the batch did not see it
    const b = batchOf(start, (tr) => tr.insertText('new ', posIn(start, 'para', 2)));
    expect(writeTextSteps(c.ydoc, c.frag, c.mapping, b)).toBe('fresh');
    const { y, pm } = deltaOf(c.frag, b.end);
    expect(y).toEqual(pm);
    expect(fragmentText(c.frag)).toBe(toText(b.end));
    const r = identityBetween(before, charIds(b.end, c.frag), mappingOf(b), textAt(start));
    const [p1, p2, p3] = [0, 1, 2].map((i) => start.child(i).textContent.length);
    expect(r).toEqual({ kept: p1! + p3!, lost: p2!, deleted: 0, fresh: b.end.child(1).textContent.length, misplaced: [] });
    expect(writesNothing(c.ydoc, () => reconcile(c, b.end)), 'the reconcile pass wrote').toBe(true);
  });

  it('a block Yjs does not hold: unexpected, nothing written', () => {
    // every case at once, so a red names all the cases it hits
    const seen: Record<string, string> = {};
    const want: Record<string, string> = {};
    for (const [name, run] of Object.entries(UNEXPECTED)) {
      try {
        const r = run();
        seen[name] = `${r.outcome}, ${r.untouched ? 'nothing written' : 'WROTE'}`;
      } catch (e) {
        seen[name] = `threw: ${e instanceof Error ? e.message : String(e)}`;
      }
      want[name] = 'unexpected, nothing written';
    }
    expect(seen).toEqual(want);
  });

  it('a mark step, a block replace, a setNodeMarkup in the batch: structural, nothing written', () => {
    for (const [name, run] of Object.entries(STRUCTURAL)) {
      const r = run();
      expect(r.outcome, name).toBe('structural');
      expect(r.untouched, `${name}: nothing written`).toBe(true);
    }
  });

  it("isTextStep agrees with y-tiptap's rule (ytiptapKind) on every step above", () => {
    const batches: StepBatch[] = [];
    for (const run of Object.values(CASES)) batches.push(...run());
    for (const run of [...Object.values(STRUCTURAL), ...Object.values(UNEXPECTED)]) batches.push(run().b);
    const kinds = { text: 0, structural: 0 };
    for (const b of batches)
      b.steps.forEach((s, i) => {
        const kind = ytiptapKind(s, b.docs[i]!);
        expect(isTextStep(s, b.docs[i]!), `${s.constructor.name} ${JSON.stringify(s.toJSON())}`).toBe(kind === 'text');
        kinds[kind]++;
      });
    expect(kinds.text, 'text steps seen').toBeGreaterThan(15);
    expect(kinds.structural, 'structural steps seen (mark, block replace, setNodeMarkup)').toBeGreaterThanOrEqual(3);
  });
});

/* Task 4: the writer installed at the runtime seam (createChapterEditor: under the anchor ride), behind STEP_WRITER.
   Each test here turns it on for itself (setStepWriterForTests) and puts back what it found. */
describe('the step writer installed: through the editor, behind STEP_WRITER', () => {
  const ZERO = { translated: 0, fresh: 0, structural: 0, unexpected: 0, unverified: 0, repairs: 0 };
  const bindingOf = (ed: Editor) => (ySyncPluginKey.getState(ed.state) as { binding: ProsemirrorBinding }).binding;
  const caret = (ed: Editor, p: number) => ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, p)));
  let was: boolean | null = null;
  beforeAll(stubLayout);
  beforeEach(() => {
    was = setStepWriterForTests(true);
    resetStepWriterStats();
  });
  afterEach(() => {
    setStepWriterForTests(was);
    cleanupChapters();
  });

  it('the flag is off by default (Task 7 turns it on after the gate)', () => {
    expect(STEP_WRITER).toBe(false);
  });

  it('flag off: typing goes the old way, the writer counts nothing', async () => {
    setStepWriterForTests(false);
    const c = mountChapter('Alpha omega and more.');
    await tick();
    caret(c.ed, posOf(c.ed, 'omega'));
    await type(c.ed, 'said ');
    expect(c.ed.state.doc.textContent).toBe('Alpha said omega and more.');
    expect(fragmentText(c.frag)).toBe('Alpha said omega and more.');
    expect(stepWriterStats).toEqual(ZERO);
  });

  it('one keystroke: one update on the body doc, origin ySyncPluginKey, translated, no repair', async () => {
    const c = mountChapter('Alpha omega and more.');
    await tick();
    const updates: unknown[] = [];
    c.body.on('update', (_u: Uint8Array, origin: unknown) => void updates.push(origin));
    c.ed.view.dispatch(c.ed.state.tr.insertText('Z', posOf(c.ed, 'omega')));
    await tick();
    expect(updates).toEqual([ySyncPluginKey]);
    expect(stepWriterStats).toEqual({ translated: 1, fresh: 0, structural: 0, unexpected: 0, unverified: 0, repairs: 0 });
  });

  it('typing, Backspace, Enter, an inline paste, a drag in a list item and a quote line through the editor: strict identity, no repair', async () => {
    const strict = (label: string, r: { lost: number; misplaced: string[] }) => expect({ lost: r.lost, misplaced: r.misplaced }, label).toEqual({ lost: 0, misplaced: [] });
    {
      const c = mountChapter('C said. D');
      await tick();
      caret(c.ed, posOf(c.ed, 'said'));
      strict('typing', await identityOf(c.ed, c.frag, () => type(c.ed, 'said. ')));
      expect(fragmentText(c.frag)).toBe('C said. said. D');
    }
    {
      const c = mountChapter('Hello said. world said.');
      await tick();
      caret(c.ed, posOf(c.ed, ' world'));
      strict('Backspace', await identityOf(c.ed, c.frag, () => press(c.ed, 'Backspace')));
      expect(fragmentText(c.frag)).toBe('Hello said world said.');
    }
    {
      const c = mountChapter('Alpha said. omega said.\n\nNext.');
      await tick();
      caret(c.ed, posOf(c.ed, 'omega'));
      // Beuk's Enter types "\n" in the paragraph (a text step); two make a blank line, which splits the block once the
      // caret leaves it (the normaliser: a structural change, on y-tiptap's own path)
      strict('Enter', await identityOf(c.ed, c.frag, () => void c.ed.commands.keyboardShortcut('Enter')));
      expect(c.ed.state.doc.child(0).textContent).toBe('Alpha said. \nomega said.');
      strict('Enter, Enter, the caret out', await identityOf(c.ed, c.frag, async () => {
        c.ed.commands.keyboardShortcut('Enter');
        await tick();
        c.ed.view.dispatch(c.ed.state.tr.setSelection(TextSelection.atEnd(c.ed.state.doc)));
      }));
      expect(c.ed.state.doc.childCount).toBe(3);
      expect(fragmentText(c.frag)).toBe('Alpha said. \n\nomega said.\n\nNext.');
    }
    {
      const c = mountChapter('C said. D');
      await tick();
      caret(c.ed, posOf(c.ed, 'said'));
      // the editor's own paste path (jsdom has no ClipboardEvent: a plain paste event stands in)
      strict('an inline paste', await identityOf(c.ed, c.frag, () => expect(c.ed.view.pasteText('said. ', new Event('paste') as ClipboardEvent), 'pasted').toBe(true)));
      expect(fragmentText(c.frag)).toBe('C said. said. D');
    }
    for (const [where, md] of [
      ['a list item', '- A said. B said. C\n- other'],
      ['a quote line', '> A said. B said. C\n> other'],
    ] as const) {
      const c = mountChapter(md);
      await tick();
      const b0 = posOf(c.ed, 'B said');
      const r = await identityOf(c.ed, c.frag, () => dragDrop(c.ed, b0, posOf(c.ed, 'C'), posOf(c.ed, 'A said')));
      strict(`a drag in ${where}`, r);
      expect(c.ed.state.doc.child(0).child(0).textContent, where).toBe('B said. A said. C');
      expect(fragmentText(c.frag), where).toBe(c.text());
    }
    // translated: typing (6), Backspace, Enter (2), the paste, the two drags; structural: the split (y-tiptap's path)
    expect(stepWriterStats, 'no fresh, no refusal, no fault, no repair').toEqual({ ...ZERO, translated: 12, structural: 1 });
  });

  it('a mixed dispatch: the writer stands aside (structural), the text as the flag-off editor has it', async () => {
    const run = async (on: boolean) => {
      setStepWriterForTests(on);
      resetStepWriterStats();
      const c = mountChapter('She {trk:wide|said it} and she said it.');
      await tick();
      c.ed.view.dispatch(c.ed.state.tr.insertText('{', posOf(c.ed, 'said', 2)));
      await tick();
      return { text: c.text(), yjs: fragmentText(c.frag), stats: { ...stepWriterStats } };
    };
    const off = await run(false);
    const on = await run(true);
    expect(off.stats).toEqual(ZERO);
    expect(on.stats).toEqual({ ...ZERO, structural: 1 });
    expect(on.text).toBe(off.text);
    expect(on.yjs).toBe(off.yjs);
  });

  it('remote then local in one paragraph (Review Focus 5)', async () => {
    const seed = new Y.Doc();
    prosemirrorToYXmlFragment(toDoc('Alpha omega and more.\n\nSecond para.'), seed.getXmlFragment('body'));
    const copy = () => {
      const d = new Y.Doc();
      Y.applyUpdate(d, Y.encodeStateAsUpdate(seed));
      return d;
    };
    const t1 = mountChapter('', { body: copy() });
    const t2 = mountChapter('', { body: copy() });
    await tick();
    const outOf = (d: Y.Doc) => {
      const out: Uint8Array[] = [];
      d.on('update', (u: Uint8Array, origin: unknown) => void (origin !== 'remote' && out.push(u)));
      return out;
    };
    const from1 = outOf(t1.body);
    const from2 = outOf(t2.body);
    t2.ed.view.dispatch(t2.ed.state.tr.insertText('X', posOf(t2.ed, 'omega')));
    await tick();
    expect(from2).toHaveLength(1);
    // tab 2's change reaches tab 1, and tab 1 types in the same paragraph at once (no turn between)
    for (const u of from2.splice(0)) Y.applyUpdate(t1.body, u, 'remote');
    t1.ed.view.dispatch(t1.ed.state.tr.insertText('Y', posOf(t1.ed, 'more')));
    await tick();
    for (const u of from1.splice(0)) Y.applyUpdate(t2.body, u, 'remote');
    await tick();
    expect(stepWriterStats.translated).toBeGreaterThanOrEqual(1);
    expect({ ...stepWriterStats, translated: 0 }).toEqual(ZERO);
    expect(fragmentText(t1.frag)).toBe('Alpha Xomega and Ymore.\n\nSecond para.');
    expect(fragmentText(t2.frag)).toBe(fragmentText(t1.frag));
  });

  it("y-tiptap's re-render call (ySyncPlugin.ts:122: not inside the plugin view's write, no addToHistory meta): the original only", async () => {
    const c = mountChapter('Alpha omega and more.');
    await tick();
    const b = bindingOf(c.ed);
    // a local change the binding has not written (its mutex held, as during a render): the batch holds its steps
    b.mux(() => c.ed.view.dispatch(c.ed.state.tr.insertText('Z', posOf(c.ed, 'omega'))));
    expect(fragmentText(c.frag)).toBe('Alpha omega and more.');
    // ySyncPlugin.ts:122 calls it bare (the ride, which has steps too, opens its own transaction around it)
    b._prosemirrorChanged(c.ed.state.doc);
    expect(stepWriterStats).toEqual(ZERO);
    expect(fragmentText(c.frag), "the original's write").toBe('Alpha Zomega and more.');
  });

  it("a snapshot shown or a projection error: the original only (it returns early itself), nothing written", async () => {
    const c = mountChapter('Alpha omega and more.');
    await tick();
    const b = bindingOf(c.ed);
    b.mux(() => c.ed.view.dispatch(c.ed.state.tr.insertText('Z', posOf(c.ed, 'omega'))));
    /** The call as the plugin view makes it (ySyncPlugin.ts:168-171). */
    const viewWrite = () =>
      c.body.transact((tr) => {
        tr.meta.set('addToHistory', true);
        b._prosemirrorChanged(c.ed.state.doc, null);
      }, ySyncPluginKey);
    const internals = b as unknown as { _projectionError: Error | null };
    internals._projectionError = new Error('a projection error (test)');
    let at = Y.snapshot(c.body);
    viewWrite();
    expect(Y.equalSnapshots(at, Y.snapshot(c.body)), 'projection error: nothing written').toBe(true);
    internals._projectionError = null;
    // a snapshot shown: y-tiptap renders it on a timer, which the destroy below makes a no-op (binding.prosemirrorView null)
    c.ed.view.dispatch(c.ed.state.tr.setMeta(ySyncPluginKey, { snapshot: Y.snapshot(c.body), prevSnapshot: Y.snapshot(c.body) }));
    at = Y.snapshot(c.body);
    viewWrite();
    expect(Y.equalSnapshots(at, Y.snapshot(c.body)), 'snapshot: nothing written').toBe(true);
    expect(stepWriterStats).toEqual(ZERO);
    c.ed.destroy();
  });

  it('one undo after a keystroke undoes exactly that keystroke (the write joins the binding\'s transaction: one stack item)', async () => {
    const c = mountChapter('Alpha omega and more.');
    await tick();
    c.ed.view.dispatch(c.ed.state.tr.insertText('X', posOf(c.ed, 'Alpha')));
    await tick();
    undoManager(c.ed)!.stopCapturing();
    c.ed.view.dispatch(c.ed.state.tr.insertText('Z', posOf(c.ed, 'omega')));
    await tick();
    expect(stepWriterStats).toEqual({ ...ZERO, translated: 2 });
    c.ed.commands.undo();
    await tick();
    expect(c.ed.state.doc.textContent).toBe('XAlpha omega and more.');
    expect(fragmentText(c.frag)).toBe('XAlpha omega and more.');
    c.ed.commands.undo();
    await tick();
    expect(fragmentText(c.frag)).toBe('Alpha omega and more.');
  });
});
