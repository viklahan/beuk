import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Node } from 'prosemirror-model';
import * as Y from 'yjs';
import { prosemirrorToYXmlFragment, yXmlFragmentToProseMirrorRootNode } from 'y-prosemirror';
import { blockCoverage, canApplyMark, normalizeDoc, toDoc, toText, type ConvertStats } from '../src/book/editor/convert.js';
import { posToTextOffset, textOffsetToPos as offsetToPos } from '../src/book/editor/positions.js';
import { DELIMITED_MARKS, bookSchema as S } from '../src/book/editor/schema.js';

/* BEUK:tracking (V, 2026-12-10; docs/superpowers/specs/2026-12-10-letter-spacing-design.md) — the 2.0 editor reads
   "{trk:STEP|WORDS}" as a mark `tracking` with its step, exactly where 1.0's inlineMd sets the span, so the writer
   sees spaced words and never the syntax, and writes it back byte for byte. "\{trk:" is the writer's characters. */

const BS = '\\';
const STEPS = ['tight', 'snug', 'open', 'wide', 'display'];

function throughYjs(doc: Node): Node {
  const a = new Y.Doc();
  prosemirrorToYXmlFragment(doc, a.getXmlFragment('body'));
  const b = new Y.Doc();
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
  return yXmlFragmentToProseMirrorRootNode(b.getXmlFragment('body'), S);
}
/** Lossless, through Yjs too, no check fallback, and no raw block. */
const modelled = (t: string): Node => {
  const st: ConvertStats = { blocks: 0, raw: 0, rawWhy: {} };
  const doc = toDoc(t, st);
  assert.equal(toText(doc), t, `not lossless: ${JSON.stringify(t)}`);
  assert.equal(toText(throughYjs(doc)), t, `not lossless through Yjs: ${JSON.stringify(t)}`);
  assert.equal(st.rawWhy.mismatch ?? 0, 0, `check fallback: ${JSON.stringify(t)}`);
  assert.equal(blockCoverage(doc).raw, 0, `a raw block: ${JSON.stringify(t)}`);
  return doc;
};
/** Each text node: its text and its marks (tracking with its step). */
function runs(doc: Node): [string, string[]][] {
  const out: [string, string[]][] = [];
  doc.descendants((n) => { if (n.isText) out.push([n.text!, n.marks.map((m) => (m.type.name === 'tracking' ? 'tracking:' + String(m.attrs.step) : m.type.name))]); return true; });
  return out;
}
const trk = (step: string) => S.marks.tracking!.create({ step });
const para = (...kids: Node[]) => S.node('doc', null, [S.node('paragraph', null, kids)]);

test('tracking: a mark with a step, not typed through, ranked after link and before every other delimited mark', () => {
  assert.ok(S.marks.tracking, 'bookSchema has the mark');
  assert.equal(S.marks.tracking!.spec.inclusive, false);
  assert.deepEqual([...DELIMITED_MARKS], ['link', 'tracking', 'em', 'strong', 's', 'sup', 'sub']);
});

test('tracking: every step reads as the mark on its words and writes back exactly', () => {
  for (const k of STEPS) {
    assert.deepEqual(runs(modelled('a {trk:' + k + '|two words} b')), [['a ', []], ['two words', ['tracking:' + k]], [' b', []]], k);
  }
  assert.deepEqual(runs(modelled('{trk:wide|x}{trk:open|y}')), [['x', ['tracking:wide']], ['y', ['tracking:open']]]);
});

test('tracking: nested with each other mark, in the order the editor writes, never a raw block', () => {
  assert.deepEqual(runs(modelled('{trk:wide|**a** *b*}')), [['a', ['tracking:wide', 'strong']], [' ', ['tracking:wide']], ['b', ['tracking:wide', 'em']]]);
  assert.deepEqual(runs(modelled('**{trk:open|a} b**')), [['a', ['tracking:open', 'strong']], [' b', ['strong']]]);
  assert.deepEqual(runs(modelled('{trk:wide|*x*}')), [['x', ['tracking:wide', 'em']]]);
  assert.deepEqual(runs(modelled('[{trk:wide|a b}](https://x.y)')), [['a b', ['link', 'tracking:wide']]]);
  assert.deepEqual(runs(modelled('{trk:tight|<s>gone</s> 10<sup>3</sup> H<sub>2</sub>O}')).map(([, m]) => m.includes('tracking:tight')), [true, true, true, true, true, true]);
  assert.deepEqual(runs(modelled('{trk:wide|x[^1]}')), [['x', ['tracking:wide']], ['[^1]', ['tracking:wide', 'footnoteRef']]]);
  // in a heading, a quote, a list, a note's text and a centred block too
  for (const t of ['# {trk:display|Title}', '> {trk:open|a}\n> b', '- {trk:wide|x}\n- y', '[^1]: see {trk:snug|this}', '::: center\n{trk:wide|x}\n:::'])
    assert.ok(runs(modelled(t)).some(([, m]) => m.some((x) => x.startsWith('tracking:'))), t);
});

test('tracking: the escape "\\{trk:" is the characters, and "{trk:" typed in plain text is written back escaped', () => {
  assert.deepEqual(runs(modelled(BS + '{trk:wide|x}')), [['{trk:wide|x}', []]]);
  assert.deepEqual(runs(modelled('{trk:wide|a ' + BS + '{trk: b}')), [['a {trk: b', ['tracking:wide']]]);
  for (const typed of ['a {trk:wide|x} b', '{trk:', 'x{trk:huge', BS]) {
    const doc = para(S.text(typed));
    const text = toText(doc);
    assert.ok(toDoc(text).eq(doc), `${JSON.stringify(typed)} -> ${JSON.stringify(text)} reads back differently`);
  }
  assert.equal(toText(para(S.text('a {trk:wide|x} b'))), 'a ' + BS + '{trk:wide|x} b');
  // other braces are characters as they always were
  assert.equal(toText(para(S.text('a {b} c'))), 'a {b} c');
});

test('tracking: malformed forms stay the text they are, never a raw block', () => {
  for (const t of ['{trk:huge|x}', '{trk:wide|}', '{trk:wide|a{b}', '{trk:wide|x', '{TRK:wide|x}', 'a {b} c', '{trk:wide|a *b} c*']) {
    const doc = modelled(t);
    assert.equal(runs(doc).some(([, m]) => m.some((x) => x.startsWith('tracking:'))), false, t);
  }
  // an unescaped "{trk:" that opens no span is kept as typed, so it is never written back with a backslash
  assert.deepEqual(runs(modelled('x {trk:huge|y}')), [['x ', []], ['{trk:', ['rawInline']], ['huge|y}', []]]);
});

test('tracking: forms the editor writes the other way round are kept as typed (rawInline), never a raw block', () => {
  for (const t of ['*{trk:wide|x}*', '{trk:wide|[a](https://x.y)}', '{trk:wide|a}{trk:wide|b}', '*a*{trk:wide|*b*}', '<s>{trk:wide|x}</s>']) modelled(t);
});

test('tracking: a book without a span reads exactly as before (no tracking mark anywhere)', () => {
  for (const t of ['plain {curly} words', '**a** *b* [c](https://x.y) <s>d</s> x<sup>2</sup>', BS + '<s>x' + BS + '</s>', '||secret||']) {
    assert.equal(runs(modelled(t)).some(([, m]) => m.some((x) => x.startsWith('tracking'))), false, t);
  }
});

test('tracking: offsets count the delimiters the mark writes and the escape\'s backslash', () => {
  const t = 'ab {trk:wide|cd} ' + BS + '{trk: e';
  const doc = toDoc(t);
  // a mark's opening counts with its first character (as "*" does): the position before "c" is where "{trk:wide|"
  // starts; "d", and "e" after the escape's backslash, map to themselves both ways
  const c = t.indexOf('cd'), d = c + 1, e = t.lastIndexOf('e');
  assert.equal(posToTextOffset(doc, offsetToPos(doc, c)), t.indexOf('{trk:wide'));
  assert.equal(posToTextOffset(doc, offsetToPos(doc, d)), d);
  assert.equal(posToTextOffset(doc, offsetToPos(doc, e)), e);
  assert.equal(doc.textBetween(offsetToPos(doc, d) - 1, offsetToPos(doc, d) + 1), 'cd');
});

test('canApplyMark: spacing reads back exactly over plain words, and is refused where the text cannot say it', () => {
  const wide = trk('wide');
  const p = S.node('paragraph', null, [S.text('one two three')]);
  assert.equal(canApplyMark(p, 4, 7, wide), true);
  // a brace or a line break inside the words: the span cannot hold them
  assert.equal(canApplyMark(S.node('paragraph', null, [S.text('a {b} c')]), 0, 7, wide), false);
  assert.equal(canApplyMark(S.node('paragraph', null, [S.text('a}b')]), 0, 3, wide), false);
  // over italic words, inside a link's words
  assert.equal(canApplyMark(S.node('paragraph', null, [S.text('x '), S.text('it', [S.marks.em!.create()]), S.text(' y')]), 0, 6, wide), true);
  assert.equal(canApplyMark(S.node('paragraph', null, [S.text('ab', [S.marks.link!.create({ href: 'https://x.y' })])]), 0, 2, wide), true);
});

test('normalizeDoc keeps a document with spacing as it is', () => {
  const doc = para(S.text('a '), S.text('b c', [trk('display')]), S.text(' d'));
  assert.equal(toText(doc), 'a {trk:display|b c} d');
  assert.ok(normalizeDoc(doc).eq(doc));
  // deleting the whole span's words leaves no stray character
  assert.equal(toText(para(S.text('a '), S.text(' d'))), 'a  d');
});

/* Review fix pass (2026-12-11), I1 — one rule for backslashes before a form ("{trk:" or one of the six tags "<s>",
   "</s>", "<sup>", "</sup>", "<sub>", "</sub>"), the same in the editor and on every surface: a run of n backslashes
   right before the form is n >> 1 backslashes the writer typed, and the form is the writer's characters (the escape)
   when n is odd, the span or the mark when n is even. A backslash anywhere else is a character, as before. */
const B2 = BS + BS, B3 = BS + BS + BS;
test('I1: a run of backslashes before a form: each two is one backslash, an odd one over is the escape', () => {
  assert.deepEqual(runs(modelled('a ' + B2 + '{trk:wide|b} c')), [['a ' + BS, []], ['b', ['tracking:wide']], [' c', []]]);
  assert.deepEqual(runs(modelled('a ' + B3 + '{trk:wide|b} c')), [['a ' + BS + '{trk:wide|b} c', []]]);
  assert.deepEqual(runs(modelled('a ' + B2 + '<s>b</s> c')), [['a ' + BS, []], ['b', ['s']], [' c', []]]);
  assert.deepEqual(runs(modelled('a ' + B3 + '<sup> c')), [['a ' + BS + '<sup> c', []]]);
  assert.deepEqual(runs(modelled('<s>x' + B2 + '</s>')), [['x' + BS, ['s']]]);
  // elsewhere a backslash is a character, two of them two
  assert.deepEqual(runs(modelled('a ' + B2 + ' b')), [['a ' + B2 + ' b', []]]);
});

test('I1: the writer\'s own backslash before spaced words or a mark is written doubled, so it never becomes the escape', () => {
  const cases: [Node, string][] = [
    [para(S.text('a ' + BS), S.text('b', [trk('wide')]), S.text(' c')), 'a ' + B2 + '{trk:wide|b} c'],
    [para(S.text('a ' + B2), S.text('b', [trk('wide')])), 'a ' + B2 + B2 + '{trk:wide|b}'],
    [para(S.text('a ' + BS), S.text('b', [S.marks.s!.create()])), 'a ' + B2 + '<s>b</s>'],
    [para(S.text('x' + BS, [S.marks.sup!.create()]), S.text(' y')), '<sup>x' + B2 + '</sup> y'],
    [para(S.text('a ' + BS + '{trk:wide|b} c')), 'a ' + B3 + '{trk:wide|b} c'],
    [para(S.text('a ' + BS + '<s> c')), 'a ' + B3 + '<s> c'],
    [para(S.text('a ' + BS, [trk('open')]), S.text('b', [trk('wide')])), '{trk:open|a ' + BS + '}{trk:wide|b}'],
  ];
  for (const [doc, want] of cases) {
    assert.equal(toText(doc), want);
    assert.ok(toDoc(want).eq(doc), `${JSON.stringify(want)} reads back differently`);
    modelled(want);
  }
});
