import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { TextSelection } from '@tiptap/pm/state';
import type { Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { prosemirrorToYXmlFragment as ypPmToFrag } from 'y-prosemirror';
import { fragmentText, toDoc } from '@book/editor/index.js';
import { createChapterEditor } from '../src/editor/createEditor';
import { flushNormalize } from '../src/editor/behaviour';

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

  it('a line break inside spaced words in a paragraph stays inside them (the page joins a paragraph\'s lines)', () => {
    const { ed, frag } = mount('{trk:wide|ab}');
    const at = after(ed, 'a');
    ed.view.dispatch(ed.state.tr.insertText('\n', at).addMark(at, at + 1, ed.state.schema.marks.tracking!.create({ step: 'wide' })));
    expect(readsBack(ed, frag)).toBe('{trk:wide|a\nb}');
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
