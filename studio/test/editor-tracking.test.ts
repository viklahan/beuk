import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { TextSelection } from '@tiptap/pm/state';
import type { Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { prosemirrorToYXmlFragment as ypPmToFrag } from 'y-prosemirror';
import { fragmentText, toDoc } from '@book/editor/index.js';
import { createChapterEditor } from '../src/editor/createEditor';
import { flushNormalize } from '../src/editor/behaviour';
import { setTracking, trackingInfo } from '../src/editor/tracking';
import { resetEditorialUi, setSuggestModeForTests, setWriteMode } from '../src/revision/state';

/* BEUK:tracking (V, 2026-12-10) — the chapter editor shows a spaced span as spaced words (span.trk.trk-STEP with its
   letter-spacing), writes it back byte for byte, and typing can never break one: a "{" or "}" typed inside spaced
   words, or a line break in a block whose lines the page does not join, is typed as an ordinary character outside
   the spacing, so the stored text still reads back as the same spans. */

beforeAll(() => {
  const rect = { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) };
  Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => rect as DOMRect;
  Element.prototype.scrollIntoView = () => undefined;
  document.elementFromPoint = () => null;
});

const editors: Editor[] = [];
afterEach(() => {
  for (const e of editors.splice(0)) if (!e.isDestroyed) e.destroy();
  document.body.innerHTML = '';
});

function mount(text: string): { ed: Editor; frag: Y.XmlFragment } {
  const doc = new Y.Doc();
  const frag = doc.getXmlFragment('body');
  ypPmToFrag(toDoc(text), frag);
  const element = document.createElement('div');
  document.body.appendChild(element);
  const ed = createChapterEditor({ element, fragment: frag, dir: 'ltr', lang: 'en', label: 'Chapter', onRefuse: () => undefined });
  editors.push(ed);
  return { ed, frag };
}

/** The stored text reads back as the editor's document (nothing the writer typed changed its meaning). */
function readsBack(ed: Editor, frag: Y.XmlFragment): string {
  const text = fragmentText(frag);
  const back = toDoc(text);
  const mine = (n: PMNode): string => JSON.stringify(n.toJSON());
  expect(mine(back), text).toBe(mine(ed.state.doc));
  return text;
}

/** The position just after `needle`'s first occurrence in the document's text (one textblock). */
function after(ed: Editor, needle: string): number {
  let at = -1;
  ed.state.doc.descendants((n, pos) => {
    if (at === -1 && n.isTextblock) { const i = n.textContent.indexOf(needle); if (i !== -1) at = pos + 1 + i + needle.length; }
    return at === -1;
  });
  if (at === -1) throw new Error(`no ${needle}`);
  return at;
}

/** The editor's own keyboard handling for a key ("Enter", "Shift-Enter"); true when something handled it. */
function key(ed: Editor, k: string): boolean {
  const ev = new KeyboardEvent('keydown', { key: k.replace('Shift-', ''), shiftKey: k.startsWith('Shift-'), bubbles: true });
  let handled = false;
  ed.view.someProp('handleKeyDown', (f) => { if (!handled && f(ed.view, ev)) handled = true; return handled; });
  return handled;
}

describe('spaced words in the chapter editor', () => {
  it('a span shows as the spaced words (class and letter-spacing), never its syntax, and writes back exactly', () => {
    const text = 'One {trk:wide|two three} four {trk:tight|five}.';
    const { ed, frag } = mount(text);
    const spans = [...ed.view.dom.querySelectorAll('span.trk')] as HTMLElement[];
    expect(spans.map((s) => [s.className, s.textContent, s.style.letterSpacing])).toEqual([['trk trk-wide', 'two three', '0.12em'], ['trk trk-tight', 'five', '-0.02em']]);
    expect(ed.view.dom.textContent).not.toContain('{trk:');
    flushNormalize(ed);
    expect(fragmentText(frag)).toBe(text);
  });

  it('typing at the edge of spaced words types ordinary text', () => {
    const { ed, frag } = mount('a {trk:wide|bc} d');
    ed.view.dispatch(ed.state.tr.insertText('X', after(ed, 'a bc')));
    flushNormalize(ed);
    expect(fragmentText(frag)).toBe('a {trk:wide|bc}X d');
  });

  it('a "}" or "{" typed inside spaced words is an ordinary character outside the spacing: the span is never broken', () => {
    const { ed, frag } = mount('a {trk:wide|bc} d');
    // inside the words the typed character inherits nothing it cannot keep
    const wide = ed.state.schema.marks.tracking!.create({ step: 'wide' });
    const at = after(ed, 'a b');
    ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, at)));
    ed.view.dispatch(ed.state.tr.insertText('}', at).addMark(at, at + 1, wide));
    expect(readsBack(ed, frag)).toBe('a {trk:wide|b}}{trk:wide|c} d');
    const at2 = after(ed, 'a b}');
    ed.view.dispatch(ed.state.tr.insertText('{', at2).addMark(at2, at2 + 1, wide));
    expect(readsBack(ed, frag)).toBe('a {trk:wide|b}}{{trk:wide|c} d');
  });

  it('pasted spaced words holding a brace keep their words; the brace is set outside the spacing', () => {
    const { ed, frag } = mount('a b');
    const tracked = ed.state.schema.text('x}y', [ed.state.schema.marks.tracking!.create({ step: 'open' })]);
    ed.view.dispatch(ed.state.tr.insert(after(ed, 'a '), tracked));
    expect(readsBack(ed, frag)).toBe('a {trk:open|x}}{trk:open|y}b');
  });

  it('a line break typed inside spaced words in a heading is outside the spacing (a heading\'s lines are not joined)', () => {
    const { ed, frag } = mount('# {trk:display|Big Title}');
    const at = after(ed, 'Big');
    ed.view.dispatch(ed.state.tr.insertText('\n', at).addMark(at, at + 1, ed.state.schema.marks.tracking!.create({ step: 'display' })));
    expect(readsBack(ed, frag)).toBe('# {trk:display|Big}\n{trk:display| Title}');
  });

  /* Review fix pass (2026-12-11), C1: a span never holds a line break in the stored text, in any block: a line break
     that comes to carry the mark loses it, and so does a hard break's backslash, so a span is written per line. */
  it('a line break inside spaced words in a paragraph is outside the spacing too: one span per line', () => {
    const { ed, frag } = mount('{trk:wide|ab}');
    const at = after(ed, 'a');
    ed.view.dispatch(ed.state.tr.insertText('\n', at).addMark(at, at + 1, ed.state.schema.marks.tracking!.create({ step: 'wide' })));
    expect(readsBack(ed, frag)).toBe('{trk:wide|a}\n{trk:wide|b}');
  });

  it('Shift-Enter (a hard break) inside spaced words closes the span before the break and opens it again after', () => {
    const { ed, frag } = mount('Before {trk:wide|line one line two} after.');
    ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, after(ed, 'line one'))));
    expect(key(ed, 'Shift-Enter')).toBe(true);
    flushNormalize(ed);
    expect(readsBack(ed, frag)).toBe('Before {trk:wide|line one}\\\n{trk:wide| line two} after.');
  });

  it('Enter inside spaced words (a new line in the paragraph): each line carries its own span', () => {
    const { ed, frag } = mount('Before {trk:wide|line one line two} after.');
    ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, after(ed, 'line one'))));
    key(ed, 'Enter');
    flushNormalize(ed);
    expect(readsBack(ed, frag)).toBe('Before {trk:wide|line one}\n{trk:wide| line two} after.');
  });

  /* I1: the writer's own backslash right before spaced words or a mark is written doubled, never the escape */
  it('a backslash typed right before spaced words, or before a struck word, stays a backslash: the span and the mark stay', () => {
    let m = mount('a {trk:wide|b} c');
    m.ed.view.dispatch(m.ed.state.tr.insertText('\\', after(m.ed, 'a ')));
    flushNormalize(m.ed);
    expect(readsBack(m.ed, m.frag)).toBe('a \\\\{trk:wide|b} c');
    m = mount('a <s>b</s> c');
    m.ed.view.dispatch(m.ed.state.tr.insertText('\\', after(m.ed, 'a ')));
    flushNormalize(m.ed);
    expect(readsBack(m.ed, m.frag)).toBe('a \\\\<s>b</s> c');
  });

  it('deleting the space between a backslash and spaced words keeps the backslash and the span', () => {
    const { ed, frag } = mount('a\\ {trk:wide|b} c');
    ed.view.dispatch(ed.state.tr.delete(after(ed, 'a\\'), after(ed, 'a\\ ')));
    flushNormalize(ed);
    expect(readsBack(ed, frag)).toBe('a\\\\{trk:wide|b} c');
  });

  it('deleting the whole spaced words leaves no stray character', () => {
    const { ed, frag } = mount('a {trk:wide|bc} d');
    ed.view.dispatch(ed.state.tr.delete(after(ed, 'a '), after(ed, 'a bc')));
    flushNormalize(ed);
    expect(fragmentText(frag)).toBe('a  d');
  });

  it('a chapter with no span opens and closes byte for byte (the guard never touches it)', () => {
    const text = 'Plain {curly} words, *it* and **bold**.\n\n# A {heading}';
    const { ed, frag } = mount(text);
    ed.view.dispatch(ed.state.tr.insertText('}{', after(ed, 'Plain')));
    flushNormalize(ed);
    expect(fragmentText(frag)).toBe('Plain}{ {curly} words, *it* and **bold**.\n\n# A {heading}');
  });
});

/* ---- step 3: setting spacing on the selection (the controls' one command) ---- */

describe('setting spacing on the selected words', () => {
  const select = (ed: Editor, a: number, b: number) => ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, a, b)));
  afterEach(() => {
    setSuggestModeForTests(null);
    resetEditorialUi();
  });

  it('each step is set, changed and cleared through the editor\'s own transactions, and reads back', () => {
    const { ed, frag } = mount('One two three.');
    select(ed, after(ed, 'One '), after(ed, 'One two'));
    const refused: string[] = [];
    for (const step of ['tight', 'snug', 'open', 'wide', 'display'] as const) {
      expect(setTracking(ed, step, (w) => refused.push(w))).toBe(true);
      expect(readsBack(ed, frag)).toBe('One {trk:' + step + '|two} three.');
      expect(trackingInfo(ed.state)).toEqual({ selected: true, step, any: true });
    }
    expect(setTracking(ed, null, (w) => refused.push(w))).toBe(true);
    expect(readsBack(ed, frag)).toBe('One two three.');
    expect(trackingInfo(ed.state)).toEqual({ selected: true, step: null, any: false });
    expect(refused).toEqual([]);
  });

  it('over spaced and plain words the selection has no one step; over two paragraphs each is spaced', () => {
    const { ed, frag } = mount('a {trk:wide|bc} de\n\nfg h');
    select(ed, after(ed, 'a '), after(ed, 'a bc d'));
    expect(trackingInfo(ed.state)).toEqual({ selected: true, step: null, any: true });
    select(ed, after(ed, 'a bc '), after(ed, 'fg'));
    expect(setTracking(ed, 'open', () => undefined)).toBe(true);
    expect(readsBack(ed, frag)).toBe('a {trk:wide|bc} {trk:open|de}\n\n{trk:open|fg} h');
  });

  it('over a line break (hard or soft) each line\'s words get their own span; the break stays outside (review fix pass, C1)', () => {
    let m = mount('Before line one\\\nline two after.');
    select(m.ed, after(m.ed, 'Before '), after(m.ed, 'line two'));
    expect(setTracking(m.ed, 'wide', () => undefined)).toBe(true);
    expect(readsBack(m.ed, m.frag)).toBe('Before {trk:wide|line one}\\\n{trk:wide|line two} after.');
    m = mount('# Head one\nHead two');
    select(m.ed, 1, after(m.ed, 'Head two'));
    expect(setTracking(m.ed, 'display', () => undefined)).toBe(true);
    expect(readsBack(m.ed, m.frag)).toBe('# {trk:display|Head one}\n{trk:display|Head two}');
  });

  it('words the span could not hold (a brace) are refused, with the reason, and nothing changes', () => {
    const { ed, frag } = mount('a {b} c');
    select(ed, after(ed, 'a'), after(ed, 'a {b}'));
    const refused: string[] = [];
    expect(setTracking(ed, 'wide', (w) => refused.push(w))).toBe(false);
    expect(refused).toEqual(['text']);
    expect(fragmentText(frag)).toBe('a {b} c');
  });

  it('Suggest mode refuses spacing (it is a change of form, never suggested), and nothing changes', () => {
    setSuggestModeForTests(true);
    setWriteMode('suggest');
    const { ed, frag } = mount('One two three.');
    select(ed, after(ed, 'One '), after(ed, 'One two'));
    const refused: string[] = [];
    expect(setTracking(ed, 'wide', (w) => refused.push(w))).toBe(false);
    expect(setTracking(ed, null, (w) => refused.push(w))).toBe(false);
    expect(refused).toEqual(['suggest', 'suggest']);
    expect(fragmentText(frag)).toBe('One two three.');
  });

  it('one Undo takes a step off, and Redo puts it back (the chapter editor\'s own undo)', () => {
    const { ed, frag } = mount('One two three.');
    select(ed, after(ed, 'One '), after(ed, 'One two'));
    expect(setTracking(ed, 'wide', () => undefined)).toBe(true);
    expect(fragmentText(frag)).toBe('One {trk:wide|two} three.');
    expect(ed.commands.undo()).toBe(true);
    expect(fragmentText(frag)).toBe('One two three.');
    expect(ed.commands.redo()).toBe(true);
    expect(readsBack(ed, frag)).toBe('One {trk:wide|two} three.');
  });

  it('a caret with no words selected sets nothing', () => {
    const { ed, frag } = mount('One two.');
    select(ed, after(ed, 'One'), after(ed, 'One'));
    expect(trackingInfo(ed.state)).toEqual({ selected: false, step: null, any: false });
    expect(setTracking(ed, 'wide', () => undefined)).toBe(false);
    expect(fragmentText(frag)).toBe('One two.');
  });
});
