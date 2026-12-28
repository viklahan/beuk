import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { TextSelection } from '@tiptap/pm/state';
import type { Editor } from '@tiptap/core';
import { prosemirrorToYXmlFragment as ytPmToFrag, yXmlFragmentToProseMirrorRootNode as ytFragToPm } from '@tiptap/y-tiptap';
import { prosemirrorToYXmlFragment as ypPmToFrag } from 'y-prosemirror';
import { bodyDoc, bodyFragment, sectionHasBody, sectionKeys, bookSchema, exportBook, fragmentText, importBook, toDoc, toText } from '@book/editor/index.js';
import { readBook } from '@book/read.js';
import { createChapterEditor } from '../src/editor/createEditor';
import { flushNormalize, pendingBlocks, toggleBookMark } from '../src/editor/behaviour';
import { setStepWriterForTests } from '../src/editor/stepWriter';
import { fixtures } from './fixtures';

/* The chapter editor against Part B's core:
   - constraint 2: what the y-tiptap binding writes, Part B's export reads
     back byte for byte (and the other way round);
   - review focus #1 in jsdom: mount every chapter, type nothing, export =
     the original;
   - constraints 3 and 4: Enter is "\n", normalising waits for the
     selection to leave the block, remote edits are never normalised;
   - the mark refusal. */

beforeAll(() => {
  // jsdom has no layout: ProseMirror's scrollIntoView asks for rects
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

function mount(fragment: Y.XmlFragment, onRefuse: () => void = () => undefined): Editor {
  const element = document.createElement('div');
  document.body.appendChild(element);
  const ed = createChapterEditor({ element, fragment, dir: 'ltr', lang: 'en', label: 'Chapter', onRefuse });
  editors.push(ed);
  return ed;
}

/** A fresh fragment holding `text`, written by Part B's writer (y-prosemirror), as importBook does. */
function fragOf(text: string): { doc: Y.Doc; frag: Y.XmlFragment } {
  const doc = new Y.Doc();
  const frag = doc.getXmlFragment('body');
  ypPmToFrag(toDoc(text), frag);
  return { doc, frag };
}

const SMALL = fixtures('all').filter((f) => !/dartagnan|valois|oz-14/.test(f.name));
const sectionTexts = (list = fixtures('all')) =>
  list.flatMap((f) => (Array.isArray(f.book.sections) ? (f.book.sections as { content?: unknown }[]) : []).filter((s) => typeof s.content === 'string').map((s, i) => ({ where: `${f.name}#${i}`, text: s.content as string })));

describe('y-tiptap and Part B write and read the same fragment (constraint 2)', () => {
  it('every section of every fixture: y-tiptap writes, exportBook\'s reader gives the text back byte for byte; Part B writes, y-tiptap reads the same document', () => {
    const all = sectionTexts();
    expect(all.length).toBeGreaterThan(300);
    for (const { where, text } of all) {
      const pm = toDoc(text);
      const d1 = new Y.Doc();
      const f1 = d1.getXmlFragment('body');
      ytPmToFrag(pm, f1);
      expect(fragmentText(f1, where), where).toBe(text);
      const { frag } = fragOf(text);
      expect(ytFragToPm(frag, bookSchema).eq(pm), where).toBe(true);
      // and the two writers produce the same Yjs content
      expect(JSON.stringify(f1.toJSON()), where).toBe(JSON.stringify(frag.toJSON()));
    }
  });

  it('through the live binding: an editor on an empty fragment, given a chapter, writes what exportBook reads back exactly', () => {
    for (const { where, text } of sectionTexts(SMALL)) {
      const doc = new Y.Doc();
      const frag = doc.getXmlFragment('body');
      const ed = mount(frag);
      const pm = ed.schema.nodeFromJSON(toDoc(text).toJSON());
      ed.view.dispatch(ed.state.tr.replaceWith(0, ed.state.doc.content.size, pm.content));
      expect(fragmentText(frag, where), where).toBe(text);
      ed.destroy();
    }
  });

  it('typing through the binding: the fragment always reads back as the editor\'s own text', () => {
    const { frag } = fragOf('One *two* three.\n\nFour [^1] five.\n\n[^1]: A note.');
    const ed = mount(frag);
    ed.commands.setTextSelection(5); // after "One "
    for (const ch of 'abc *d* e') ed.view.dispatch(ed.state.tr.insertText(ch));
    expect(fragmentText(frag)).toBe(toText(bookSchema.nodeFromJSON(ed.state.doc.toJSON())));
    expect(fragmentText(frag).startsWith('One abc *d* e*two*')).toBe(true);
  });
});

describe('the no-edit gate with real editors (review focus #1, jsdom)', () => {
  it('every fixture but the three longest: open, mount every chapter\'s editor, type nothing, close, export = readBook\'s book', () => {
    expect(SMALL.length).toBeGreaterThanOrEqual(20);
    for (const f of SMALL) {
      const { ydoc } = importBook(f.book);
      const updates: Uint8Array[] = [];
      const count = (u: Uint8Array) => updates.push(u);
      ydoc.on('update', count);
      // every chapter's editor, on its body doc's fragment (model v3): a write would be that body doc's update
      const keys = sectionKeys(ydoc).filter((k) => sectionHasBody(ydoc, k));
      expect(keys.length, f.name).toBeGreaterThan(0);
      for (const k of keys) bodyDoc(ydoc, k)!.on('update', count);
      for (const k of keys) {
        const ed = mount(bodyFragment(ydoc, k)!);
        flushNormalize(ed); // the chapter closes
        ed.destroy();
      }
      expect(updates.length, `${f.name}: mounting and closing editors wrote to the book`).toBe(0);
      const r = readBook(f.book);
      const out = exportBook(ydoc);
      const want = JSON.parse(JSON.stringify(r.book)) as Record<string, Record<string, unknown>>;
      if (r.upgrades.includes('bookid-missing')) want.meta!.bookId = (out.meta as Record<string, unknown>).bookId;
      expect(JSON.stringify(out), f.name).toBe(JSON.stringify(want));
    }
  }, 120_000);
});

describe('typing and normalising (constraints 3 and 4)', () => {
  const blockTexts = (ed: Editor) => {
    const out: string[] = [];
    ed.state.doc.forEach((b) => out.push(b.type.name + ':' + b.textContent));
    return out;
  };

  /* BEUK:breaksshown — Shift-Enter used to insert the same "\n" as Enter, so a line break the writer made could not be
     told from a paragraph typed on several lines, and no surface showed it. It now types the book's mark of a break
     (a backslash straight before the newline), which every surface sets as a line break. */
  it('Shift-Enter in a paragraph types the mark of a line break (a backslash before the "\\n"); Backspace straight after it takes both back; in a heading it is the plain "\\n" it was', () => {
    const BS = String.fromCharCode(92);
    const { frag } = fragOf('First line\n\n# A heading\n\nLast.');
    const ed = mount(frag);
    ed.commands.setTextSelection(1 + 'First line'.length);
    ed.commands.keyboardShortcut('Shift-Enter');
    ed.view.dispatch(ed.state.tr.insertText('next'));
    expect(blockTexts(ed)[0]).toBe('paragraph:First line' + BS + '\nnext');
    expect(fragmentText(frag)).toBe('First line' + BS + '\nnext\n\n# A heading\n\nLast.');
    // the mark's backslash is shown dimmed (a decoration: the document holds only the two characters)
    const marks = Array.from(ed.view.dom.querySelectorAll('.ms-brmark')).map((n) => n.textContent);
    expect(marks).toEqual([BS]);
    // the text reads back as the same paragraph: nothing to normalise once the selection leaves
    ed.view.dispatch(ed.state.tr.setSelection(TextSelection.atEnd(ed.state.doc)));
    expect(blockTexts(ed)).toEqual(['paragraph:First line' + BS + '\nnext', 'heading:A heading', 'paragraph:Last.']);
    // Backspace straight after the mark: the backslash and its new line go together
    ed.commands.setTextSelection(1 + ('First line' + BS + '\n').length);
    ed.commands.keyboardShortcut('Backspace');
    expect(blockTexts(ed)[0]).toBe('paragraph:First linenext');
    expect(ed.view.dom.querySelectorAll('.ms-brmark').length).toBe(0);
    // in a heading the page reads no mark (it would show the backslash): Shift-Enter is the plain new line
    let head = 0;
    ed.state.doc.forEach((n, off) => { if (n.type.name === 'heading') head = off; });
    ed.commands.setTextSelection(head + 1 + 'A'.length);
    ed.commands.keyboardShortcut('Shift-Enter');
    expect(blockTexts(ed)[1]).toBe('heading:A\n heading');
    expect(fragmentText(frag)).not.toContain(BS);
  });

  it('Enter straight after a mark ends the paragraph there: the mark\'s backslash goes, so none is left for the page to show', () => {
    const BS = String.fromCharCode(92);
    const { frag } = fragOf('First line\n\nSecond.');
    const ed = mount(frag);
    ed.commands.setTextSelection(1 + 'First line'.length);
    ed.commands.keyboardShortcut('Shift-Enter');
    expect(fragmentText(frag)).toBe('First line' + BS + '\n\n\nSecond.');
    ed.commands.keyboardShortcut('Enter');
    ed.view.dispatch(ed.state.tr.insertText('third'));
    expect(fragmentText(frag)).toBe('First line\n\nthird\n\nSecond.');
    ed.view.dispatch(ed.state.tr.setSelection(TextSelection.atEnd(ed.state.doc)));
    expect(blockTexts(ed)).toEqual(['paragraph:First line', 'paragraph:third', 'paragraph:Second.']);
    expect(fragmentText(frag)).not.toContain(BS);
  });

  it('Enter inserts "\\n" inside the paragraph; two make a blank line that splits the block once the selection leaves', () => {
    const { frag } = fragOf('First line\n\nSecond.');
    const ed = mount(frag);
    ed.commands.setTextSelection(1 + 'First line'.length);
    ed.commands.keyboardShortcut('Enter');
    ed.view.dispatch(ed.state.tr.insertText('next'));
    expect(blockTexts(ed)).toEqual(['paragraph:First line\nnext', 'paragraph:Second.']);
    ed.commands.keyboardShortcut('Enter');
    ed.commands.keyboardShortcut('Enter');
    ed.view.dispatch(ed.state.tr.insertText('third'));
    // still one block while the writer is in it
    expect(blockTexts(ed)).toEqual(['paragraph:First line\nnext\n\nthird', 'paragraph:Second.']);
    expect(fragmentText(frag)).toBe('First line\nnext\n\nthird\n\nSecond.');
    // the selection leaves: the blank line now splits it, and the text is unchanged
    ed.view.dispatch(ed.state.tr.setSelection(TextSelection.atEnd(ed.state.doc)));
    expect(blockTexts(ed)).toEqual(['paragraph:First line\nnext', 'paragraph:third', 'paragraph:Second.']);
    expect(fragmentText(frag)).toBe('First line\nnext\n\nthird\n\nSecond.');
  });

  it('typing "2*3 and 4*5" does not jump while typing; it normalises (to em) after the selection leaves', () => {
    const { frag } = fragOf('Sum: \n\nNext paragraph.');
    const ed = mount(frag);
    // "Sum:" — the trailing space is the block's post; put the cursor after "Sum:"
    ed.commands.setTextSelection(1 + 'Sum:'.length);
    const typed = ' 2*3 and 4*5';
    let sofar = 'Sum:';
    for (const ch of typed) {
      ed.view.dispatch(ed.state.tr.insertText(ch));
      sofar += ch;
      const first = ed.state.doc.firstChild!;
      expect(first.textContent, `after "${sofar}"`).toBe(sofar);
      expect(first.content.content.every((n) => n.marks.length === 0), `no mark yet after "${sofar}"`).toBe(true);
      expect(ed.state.selection.from, 'the cursor stays where the writer types').toBe(1 + sofar.length);
    }
    expect(pendingBlocks(ed.state)).toEqual([0]);
    ed.view.dispatch(ed.state.tr.setSelection(TextSelection.atEnd(ed.state.doc)));
    const first = ed.state.doc.firstChild!;
    expect(first.textContent).toBe('Sum: 23 and 45');
    const em: string[] = [];
    first.forEach((n) => { if (n.marks.some((m) => m.type.name === 'em')) em.push(n.text!); });
    expect(em).toEqual(['3 and 4']);
    expect(pendingBlocks(ed.state)).toEqual([]);
    // the space that followed "Sum:" is the next block's separator, as before
    expect(fragmentText(frag)).toBe('Sum: 2*3 and 4*5 \n\nNext paragraph.');
  });

  it('trailing spaces in the block being typed in stay until the selection leaves; closing the chapter normalises the held block', () => {
    const { frag } = fragOf('Alpha\n\nBeta');
    const ed = mount(frag);
    ed.commands.setTextSelection(1 + 'Alpha'.length);
    ed.view.dispatch(ed.state.tr.insertText('  '));
    expect(ed.state.doc.firstChild!.textContent).toBe('Alpha  ');
    flushNormalize(ed);
    expect(ed.state.doc.firstChild!.textContent).toBe('Alpha');
    expect(ed.state.doc.firstChild!.attrs.post).toBe('');
    expect(fragmentText(frag)).toBe('Alpha  \n\nBeta');
  });

  it('remote (Yjs) changes are never normalised', () => {
    const { doc, frag } = fragOf('One\n\nTwo');
    const ed = mount(frag);
    // another tab writes a block whose text holds a blank line (not normal: it reads back as two blocks)
    const other = new Y.Doc();
    Y.applyUpdate(other, Y.encodeStateAsUpdate(doc));
    const ofrag = other.getXmlFragment('body');
    const p = new Y.XmlElement('paragraph');
    p.insert(0, [new Y.XmlText('a\n\nb')]);
    ofrag.insert(ofrag.length, [p]);
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(other, Y.encodeStateVector(doc)));
    expect(ed.state.doc.childCount).toBe(3);
    expect(ed.state.doc.lastChild!.textContent).toBe('a\n\nb');
    expect(pendingBlocks(ed.state)).toEqual([]);
    ed.view.dispatch(ed.state.tr.setSelection(TextSelection.atStart(ed.state.doc)));
    expect(ed.state.doc.childCount).toBe(3);
  });

  /* The chapter's trailing whitespace is its last block's `post` (toDoc puts it there; so does the normaliser). A join
     that removes the last block hands that post to the block that ends the chapter now (bbabc297, property seed
     2515359937 case 293). These pin what the carry must not change. */
  describe("the chapter's trailing whitespace (the last block's post) across joins and deletes", () => {
    const backspaceAt = (ed: Editor, p: number) => {
      ed.commands.setTextSelection(p);
      ed.commands.keyboardShortcut('Backspace');
    };

    it('a join removing the last paragraph keeps the trailing space', () => {
      const { frag } = fragOf('One.\n\nTwo. ');
      const ed = mount(frag);
      expect(ed.state.doc.lastChild!.attrs.post).toBe(' ');
      backspaceAt(ed, ed.state.doc.firstChild!.nodeSize + 1);
      flushNormalize(ed);
      expect(fragmentText(frag)).toBe('One.Two. ');
    });

    it('Select All, then Backspace or Delete: the chapter is empty, as before the carry (59379661 stored "")', () => {
      for (const k of ['Backspace', 'Delete']) {
        const { frag } = fragOf('One.\n\nTwo. ');
        const ed = mount(frag);
        ed.commands.selectAll();
        ed.commands.keyboardShortcut(k);
        flushNormalize(ed);
        expect(fragmentText(frag), k).toBe('');
        expect(ed.state.doc.childCount, k).toBe(1);
        expect(ed.state.doc.lastChild!.attrs.post, k).toBe('');
      }
    });

    it('a selection from the chapter\'s start to its end (a drag, or Shift+Ctrl+End from the start), then Delete or Backspace: the chapter is empty, as with Select All', () => {
      // (tiptap 3.32's clearDocument, @tiptap/core dist/index.js:6124-6150, clears an emptied chapter when the whole of
      // it was selected; 'unguarded' sets its preventClearDocument meta, so the carry's own rule is what is tested)
      for (const k of ['Backspace', 'Delete', 'deleteSelection', 'unguarded']) {
        const { frag } = fragOf('One.\n\nTwo. ');
        const ed = mount(frag);
        // a TextSelection from the first character to the last (Select All is an AllSelection: the test above)
        ed.commands.setTextSelection({ from: 1, to: ed.state.doc.content.size - 1 });
        expect(ed.state.selection.constructor.name, k).toBe('TextSelection');
        if (k === 'deleteSelection') ed.view.dispatch(ed.state.tr.deleteSelection());
        else if (k === 'unguarded') ed.view.dispatch(ed.state.tr.deleteSelection().setMeta('preventClearDocument', true));
        else ed.commands.keyboardShortcut(k);
        flushNormalize(ed);
        expect(fragmentText(frag), k).toBe('');
        expect(ed.state.doc.lastChild!.attrs.post, k).toBe('');
      }
    });

    it('an IME composition\'s change carries nothing: a join made by a "composition" transaction, or while the view composes, keeps main\'s behaviour', () => {
      const cases: [string, (ed: Editor) => void][] = [
        ['the "composition" meta (prosemirror-view readDOMChange)', (ed) => {
          ed.view.dispatch(ed.state.tr.join(ed.state.doc.firstChild!.nodeSize).setMeta('composition', 1));
        }],
        ['the view composing (view.composing)', (ed) => {
          const input = (ed.view as unknown as { input: { composing: boolean } }).input;
          input.composing = true;
          try {
            ed.view.dispatch(ed.state.tr.join(ed.state.doc.firstChild!.nodeSize));
          } finally {
            input.composing = false;
          }
        }],
      ];
      for (const [name, join] of cases) {
        const { frag } = fragOf('One.\n\nTwo. ');
        const ed = mount(frag);
        join(ed);
        expect(ed.state.doc.childCount, name).toBe(1);
        expect(ed.state.doc.lastChild!.attrs.post, name).toBe('');
        flushNormalize(ed);
        expect(fragmentText(frag), name).toBe('One.Two.');
      }
      // the same join without either: the trailing space is carried
      const { frag } = fragOf('One.\n\nTwo. ');
      const ed = mount(frag);
      ed.view.dispatch(ed.state.tr.join(ed.state.doc.firstChild!.nodeSize));
      flushNormalize(ed);
      expect(fragmentText(frag)).toBe('One.Two. ');
    });

    it('a deletion from inside the first paragraph into a final multi-line quote or list: pinned as it is today (not ruled)', () => {
      const got: Record<string, string> = {};
      for (const text of ['One.\n\n> Two words\n> Three. ', 'One.\n\n1. Two words\n2. Three. ']) {
        const { frag } = fragOf(text);
        const ed = mount(frag);
        // from after "On" to after "Two" in the block's first line
        const lineStart = ed.state.doc.firstChild!.nodeSize + 2; // the first line's words (as the one-line test above)
        expect(ed.state.doc.textBetween(lineStart, lineStart + 3), text).toBe('Two');
        ed.commands.setTextSelection({ from: 1 + 'On'.length, to: lineStart + 'Two'.length });
        ed.commands.keyboardShortcut('Backspace');
        flushNormalize(ed);
        got[text] = fragmentText(frag);
      }
      // OBSERVED 2026-12-12 (copied from the run): the block's first line keeps its rest, the second line and the
      // trailing space stay; the list's second item keeps its own number
      expect(got).toEqual({ 'One.\n\n> Two words\n> Three. ': 'On words\n\n> Three. ', 'One.\n\n1. Two words\n2. Three. ': 'On words\n\n2. Three. ' });
    });

    /* V's ruling (2026-12-12): "keep the trailing space in both cases". Deleting from inside the first paragraph to the
       end of the last words keeps the chapter's trailing whitespace, exactly as deleting only the last words does.
       Write mode, with the step writer off and on. */
    it('deleting to the end of the last words keeps the trailing space, from inside the first paragraph or within the last (V 2026-12-12)', () => {
      const was = setStepWriterForTests(null);
      try {
        for (const flag of [false, true]) {
          setStepWriterForTests(flag);
          const got: Record<string, string> = {};
          for (const [name, from] of [
            ['the last words only', (ed: Editor) => ed.state.doc.firstChild!.nodeSize + 1],
            ['from inside the first paragraph', () => 1 + 'On'.length],
          ] as const) {
            const { frag } = fragOf('One.\n\nTwo. ');
            const ed = mount(frag);
            ed.commands.setTextSelection({ from: from(ed), to: ed.state.doc.content.size - 1 });
            ed.commands.keyboardShortcut('Backspace');
            flushNormalize(ed);
            got[name] = fragmentText(frag);
          }
          expect(got, `writer ${flag ? 'on' : 'off'}`).toEqual({ 'the last words only': 'One.\n\n ', 'from inside the first paragraph': 'On ' });
        }
      } finally {
        setStepWriterForTests(was);
      }
    });

    it('Delete at the end of the first paragraph (the join from the other side) keeps the trailing space', () => {
      const { frag } = fragOf('One.\n\nTwo. ');
      const ed = mount(frag);
      ed.commands.setTextSelection(1 + 'One.'.length);
      ed.commands.keyboardShortcut('Delete');
      flushNormalize(ed);
      expect(fragmentText(frag)).toBe('One.Two. ');
    });

    it('a deletion from the middle of the first paragraph to the middle of the last keeps the trailing space', () => {
      const { frag } = fragOf('One.\n\nTwo. ');
      const ed = mount(frag);
      const p1 = ed.state.doc.firstChild!.nodeSize + 1;
      ed.commands.setTextSelection({ from: 1 + 'On'.length, to: p1 + 'Tw'.length });
      ed.commands.keyboardShortcut('Backspace');
      flushNormalize(ed);
      expect(fragmentText(frag)).toBe('Ono. ');
    });

    it('the chapter ends in a one-line quote or a one-item list: Backspace at its start keeps the trailing space', () => {
      for (const [text, kind] of [['One.\n\n> Two. ', 'quote'], ['One.\n\n1. Two. ', 'list']] as const) {
        const { frag } = fragOf(text);
        const ed = mount(frag);
        const last = ed.state.doc.lastChild!;
        expect(last.type.name, text).toBe(kind);
        expect(last.childCount, text).toBe(1);
        expect(last.attrs.post, text).toBe(' ');
        // the start of its one line's words
        backspaceAt(ed, ed.state.doc.firstChild!.nodeSize + 2);
        flushNormalize(ed);
        expect(fragmentText(frag), text).toBe('One.Two. ');
      }
    });

    it('Undo after the join gives the two paragraphs back exactly, Redo joins them again (the editor\'s Y.UndoManager)', async () => {
      const { frag } = fragOf('One.\n\nTwo. ');
      const ed = mount(frag);
      backspaceAt(ed, ed.state.doc.firstChild!.nodeSize + 1);
      flushNormalize(ed);
      expect(fragmentText(frag)).toBe('One.Two. ');
      // Ctrl+Z and Ctrl+Shift+Z as the page gets them (a keydown on the editor; tiptap's keyboardShortcut command
      // runs the undo inside its own chain, after which the redo stack is empty here with or without the carry)
      const keydown = async (shift: boolean) => {
        ed.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, shiftKey: shift, bubbles: true, cancelable: true }));
        await new Promise<void>((r) => setTimeout(r, 0));
      };
      await keydown(false);
      flushNormalize(ed);
      expect(fragmentText(frag)).toBe('One.\n\nTwo. ');
      expect(ed.state.doc.childCount).toBe(2);
      expect(ed.state.doc.firstChild!.attrs.post).toBe('');
      expect(ed.state.doc.lastChild!.attrs.post).toBe(' ');
      await keydown(true);
      flushNormalize(ed);
      expect(fragmentText(frag)).toBe('One.Two. ');
    });

    it('a join whose removed paragraph is not the last: no trailing text moves', () => {
      const { frag } = fragOf('One.\n\nTwo.\n\nThree. ');
      const ed = mount(frag);
      backspaceAt(ed, ed.state.doc.firstChild!.nodeSize + 1);
      flushNormalize(ed);
      expect(fragmentText(frag)).toBe('One.Two.\n\nThree. ');
      expect(ed.state.doc.childCount).toBe(2);
      expect(ed.state.doc.firstChild!.attrs.post).toBe('');
      expect(ed.state.doc.lastChild!.attrs.post).toBe(' ');
    });

    it('Backspace at the start of the only paragraph: nothing to join, nothing changes', () => {
      const { doc, frag } = fragOf('Only. ');
      const ed = mount(frag);
      const before = Y.encodeStateVector(doc);
      backspaceAt(ed, 1);
      flushNormalize(ed);
      expect(Y.encodeStateVector(doc)).toEqual(before);
      expect(fragmentText(frag)).toBe('Only. ');
    });
  });

  /* The spaces at a paragraph break (after the words before it, before the words after it) are the second block's `pre`
     once tidied. A join keeps them, as the chapter's trailing whitespace above (property seed 2270357872, case 42). */
  describe('the spaces at a break (the joined block\'s pre) across joins and deletes', () => {
    const at = (ed: Editor, k: 'Backspace' | 'Delete') => {
      ed.commands.setTextSelection(ed.state.doc.firstChild!.nodeSize + (k === 'Backspace' ? 1 : -1));
      ed.commands.keyboardShortcut(k);
    };
    const joins: [text: string, want: string][] = [
      ['One.\n\n Two.\n\nEnd.', 'One. Two.\n\nEnd.'],
      ['One. \n\nTwo.\n\nEnd.', 'One. Two.\n\nEnd.'],
      ['One. \n\n  Two. ', 'One.   Two. '],
      ['One.\n \n\nTwo.', 'One.Two.'], // a space on the blank line between is the break's
      ['One. \r\n\r\nTwo.', 'One. Two.'], // so is a carriage return
      ['# One\n\n Two.', '# One Two.'],
      ['One.\n\nTwo.', 'One.Two.'],
    ];
    for (const [text, want] of joins)
      it(`${JSON.stringify(text)}: Backspace and Delete at the break both store ${JSON.stringify(want)}`, () => {
        for (const k of ['Backspace', 'Delete'] as const) {
          const { frag } = fragOf(text);
          const ed = mount(frag);
          at(ed, k);
          flushNormalize(ed);
          expect(fragmentText(frag), k).toBe(want);
        }
      });

    it('the caret stays on its side of the spaces: after them for Backspace, before them for Delete', () => {
      for (const [k, head] of [['Backspace', 6], ['Delete', 5]] as const) {
        const { frag } = fragOf('One.\n\n Two.');
        const ed = mount(frag);
        at(ed, k);
        expect(ed.state.selection.empty, k).toBe(true);
        expect(ed.state.selection.head, k).toBe(head);
      }
    });

    it('a deletion of words across the break takes the spaces between them', () => {
      const { frag } = fragOf('One.\n\n Two.');
      const ed = mount(frag);
      ed.commands.setTextSelection({ from: 3, to: ed.state.doc.firstChild!.nodeSize + 2 });
      ed.commands.keyboardShortcut('Backspace');
      flushNormalize(ed);
      expect(fragmentText(frag)).toBe('Onwo.');
    });

    it('blocks waiting to be tidied after the join are still the ones tidied', () => {
      const { frag } = fragOf('One.\n\n   Two.\n\nThree.');
      const ed = mount(frag);
      // the join and a blank line typed into the last paragraph, in one transaction: two blocks to tidy
      const first = ed.state.doc.firstChild!.nodeSize;
      const last = ed.state.doc.content.size - 1;
      const tr = ed.state.tr.insertText('\n\nFour.', last).join(first);
      ed.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, 1)));
      expect(blockTexts(ed)).toEqual(['paragraph:One.   Two.', 'paragraph:Three.', 'paragraph:Four.']);
      flushNormalize(ed);
      expect(fragmentText(frag)).toBe('One.   Two.\n\nThree.\n\nFour.');
    });

    it('an IME composition\'s join carries nothing, as with the trailing whitespace', () => {
      const { frag } = fragOf('One.\n\n Two.');
      const ed = mount(frag);
      ed.view.dispatch(ed.state.tr.join(ed.state.doc.firstChild!.nodeSize).setMeta('composition', 1));
      flushNormalize(ed);
      expect(fragmentText(frag)).toBe('One.Two.');
    });

    it('Undo gives the two paragraphs and their spaces back in one step, Redo joins them again', async () => {
      const { frag } = fragOf('One.\n\n Two.');
      const ed = mount(frag);
      at(ed, 'Backspace');
      const keydown = async (shift: boolean) => {
        ed.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, shiftKey: shift, bubbles: true, cancelable: true }));
        await new Promise<void>((r) => setTimeout(r, 0));
      };
      await keydown(false);
      expect(fragmentText(frag)).toBe('One.\n\n Two.');
      await keydown(true);
      expect(fragmentText(frag)).toBe('One. Two.');
    });
  });

  it('nothing is normalised when nothing was typed: selection moves alone never change the document', () => {
    const text = 'Indented first line?\n\n  Leading spaces kept.\n\n*a**b*\n\n';
    const { doc, frag } = fragOf(text);
    const ed = mount(frag);
    const before = Y.encodeStateVector(doc);
    for (let p = 1; p < ed.state.doc.content.size; p += 3) ed.view.dispatch(ed.state.tr.setSelection(TextSelection.near(ed.state.doc.resolve(p))));
    flushNormalize(ed);
    expect(Y.encodeStateVector(doc)).toEqual(before);
    expect(fragmentText(frag)).toBe(text);
  });
});

/* BEUK:supsubs — a chapter holding the writer's raised, lowered and struck words loads, draws them as the preview does,
   and types and saves as the converter reads and writes; a tag the writer types is words, written "\<s>". */
describe('raised, lowered and struck words; a typed tag', () => {
  const BS = String.fromCharCode(92);
  it('draws <sup class="wmark">, <sub class="wmark"> and <s class="wmark">, and writes the chapter back byte for byte', () => {
    const text = '10<sup>3</sup> and H<sub>2</sub>O and <s>gone</s>, **<s><sup>4</sup></s>** and a typed ' + BS + '<s>.';
    const { frag } = fragOf(text);
    const ed = mount(frag);
    const html = ed.view.dom.innerHTML;
    expect(html).toContain('<sup class="wmark">3</sup>');
    expect(html).toContain('<sub class="wmark">2</sub>');
    expect(html).toContain('<s class="wmark">gone</s>');
    expect(html).toContain('<strong><s class="wmark"><sup class="wmark">4</sup></s></strong>');
    expect(ed.state.doc.textContent).toContain('a typed <s>.');
    flushNormalize(ed);
    expect(fragmentText(frag)).toBe(text);
  });
  it('typing at the end of a raised figure types plain text (inclusive: false)', () => {
    const { frag } = fragOf('10<sup>3</sup> m');
    const ed = mount(frag);
    ed.commands.setTextSelection(1 + '103'.length);
    ed.view.dispatch(ed.state.tr.insertText('4'));
    ed.view.dispatch(ed.state.tr.setSelection(TextSelection.atEnd(ed.state.doc)));
    flushNormalize(ed);
    expect(fragmentText(frag)).toBe('10<sup>3</sup>4 m');
  });
  it('a tag typed in a paragraph saves as "\\<s>" and reloads as the characters "<s>"', () => {
    const { frag } = fragOf('Alpha\n\nBeta');
    const ed = mount(frag);
    ed.commands.setTextSelection(1 + 'Alpha'.length);
    for (const ch of ' <s>x</s>') ed.view.dispatch(ed.state.tr.insertText(ch));
    ed.view.dispatch(ed.state.tr.setSelection(TextSelection.atEnd(ed.state.doc)));
    flushNormalize(ed);
    const saved = fragmentText(frag);
    expect(saved).toBe('Alpha ' + BS + '<s>x' + BS + '</s>\n\nBeta');
    const again = mount(fragOf(saved).frag);
    const first = again.state.doc.firstChild!;
    expect(first.textContent).toBe('Alpha <s>x</s>');
    first.forEach((n) => expect(n.marks, n.text).toEqual([]));
  });
});

describe('bold and italic (constraint 4: canApplyMark)', () => {
  it('a clean selection takes the mark; the text writes the asterisks back', () => {
    const { frag } = fragOf('A plain word here.');
    const ed = mount(frag);
    let refused = 0;
    ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, 1 + 'A plain '.length, 1 + 'A plain word'.length)));
    expect(toggleBookMark(ed, 'em', () => refused++)).toBe(true);
    flushNormalize(ed);
    expect(fragmentText(frag)).toBe('A plain *word* here.');
    expect(toggleBookMark(ed, 'strong', () => refused++)).toBe(true);
    flushNormalize(ed);
    expect(fragmentText(frag)).toBe('A plain ***word*** here.');
    // toggling again removes it
    expect(toggleBookMark(ed, 'strong', () => refused++)).toBe(true);
    expect(toggleBookMark(ed, 'em', () => refused++)).toBe(true);
    flushNormalize(ed);
    expect(fragmentText(frag)).toBe('A plain word here.');
    expect(refused).toBe(0);
  });

  it('a selection the text cannot say back (an asterisk inside) is refused with the toast callback, and nothing changes', () => {
    const { frag } = fragOf('Price 2*3 today.');
    const ed = mount(frag);
    let refused = 0;
    ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, 1 + 'Price '.length, 1 + 'Price 2*3'.length)));
    expect(toggleBookMark(ed, 'em', () => refused++)).toBe(false);
    expect(refused).toBe(1);
    expect(fragmentText(frag)).toBe('Price 2*3 today.');
  });

  it('a raw block takes no marks: refused', () => {
    // (a quote was raw until wave 2a; a verse container still is)
    const { frag } = fragOf('::: verse\na verse line\n:::');
    const ed = mount(frag);
    expect(ed.state.doc.firstChild!.type.name).toBe('rawBlock');
    let refused = 0;
    ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, 3, 8)));
    expect(toggleBookMark(ed, 'strong', () => refused++)).toBe(false);
    ed.commands.setTextSelection(4);
    expect(toggleBookMark(ed, 'strong', () => refused++)).toBe(false);
    expect(refused).toBe(2);
    expect(fragmentText(frag)).toBe('::: verse\na verse line\n:::');
  });

  it('a quote line and a list item take a mark, read back with their whole block (wave 2a)', () => {
    const { frag } = fragOf('> a quote line\n> another\n\n- one item\n- two');
    const ed = mount(frag);
    expect(ed.state.doc.firstChild!.type.name).toBe('quote');
    // doc > quote > quoteLine: the line's text starts two positions in
    ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, 2 + 'a '.length, 2 + 'a quote'.length)));
    expect(toggleBookMark(ed, 'strong', () => undefined)).toBe(true);
    expect(ed.state.doc.child(1).type.name).toBe('list');
    const at = ed.state.doc.child(0).nodeSize + 2;
    ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, at + 'one '.length, at + 'one item'.length)));
    expect(toggleBookMark(ed, 'em', () => undefined)).toBe(true);
    flushNormalize(ed);
    expect(fragmentText(frag)).toBe('> a **quote** line\n> another\n\n- one *item*\n- two');
  });

  it('Mod-b and Mod-i run the same commands', () => {
    const { frag } = fragOf('Make this bold.');
    const ed = mount(frag);
    ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, 1 + 'Make '.length, 1 + 'Make this'.length)));
    ed.commands.keyboardShortcut('Mod-b');
    flushNormalize(ed);
    expect(fragmentText(frag)).toBe('Make **this** bold.');
  });
});

describe('the schema bridge (TipTap\'s Schema instance is not bookSchema\'s)', () => {
  it('toBook / toEditor translate node for node, and toBook reuses unchanged blocks', async () => {
    const { toBook, toEditor } = await import('../src/editor/bridge');
    const { frag } = fragOf('One *two* [^1].\n\n::: center\nMid\n:::\n\n***\n\n> raw\n\n[^1]: Note.');
    const ed = mount(frag);
    const bookDoc = toBook(ed.state.doc);
    expect(bookDoc.type.schema).toBe(bookSchema);
    expect(bookDoc.eq(toDoc(fragmentText(frag)))).toBe(true);
    const back = toEditor(bookDoc, ed.schema);
    expect(back.eq(ed.state.doc)).toBe(true);
    // a second translation after an edit in block 0 reuses the other blocks' copies
    ed.commands.setTextSelection(2);
    ed.view.dispatch(ed.state.tr.insertText('x'));
    const again = toBook(ed.state.doc);
    expect(again.child(0)).not.toBe(bookDoc.child(0));
    for (let i = 1; i < again.childCount; i++) expect(again.child(i)).toBe(bookDoc.child(i));
  });

  it('typing then deleting the same character in a block leaves it exactly as it was after the selection leaves', () => {
    const text = 'Keep *this* as is.\n\nAnd this.';
    const { frag } = fragOf(text);
    const ed = mount(frag);
    const before = ed.state.doc;
    ed.commands.setTextSelection(3);
    ed.view.dispatch(ed.state.tr.insertText('z'));
    ed.view.dispatch(ed.state.tr.delete(3, 4));
    ed.view.dispatch(ed.state.tr.setSelection(TextSelection.atEnd(ed.state.doc)));
    expect(ed.state.doc.eq(before)).toBe(true);
    expect(fragmentText(frag)).toBe(text);
  });
});

describe('link hrefs on the page are sanitised (display only)', () => {
  it('toDOM: javascript:, data: and friends render as "#"; http(s), mailto and relative/fragment hrefs pass as written', async () => {
    const { safeHref } = await import('../src/editor/schema');
    for (const bad of ['javascript:alert(1)', ' JaVaScRiPt:x', 'java\tscript:x', 'java\nscript:x', '\u0001javascript:x', 'data:text/html,x', 'vbscript:x', 'file:///etc/passwd', 'blob:https://a.b/x', 'http://[bad'])
      expect(safeHref(bad), JSON.stringify(bad)).toBe('#');
    for (const good of ['https://a.b', 'http://a.b/c?d#e', 'mailto:a@b.c', '#fn1', 'chapter-2', '/x/y'])
      expect(safeHref(good), good).toBe(good);
  });

  it('a javascript: link in the fragment renders href="#" in the editor, and the text still exports byte for byte', () => {
    const doc = bookSchema.node('doc', null, [
      bookSchema.node('paragraph', null, [bookSchema.text('see '), bookSchema.text('here', [bookSchema.mark('link', { href: 'javascript:alert(1)' })]), bookSchema.text(' and '), bookSchema.text('there', [bookSchema.mark('link', { href: 'https://a.b' })])]),
    ]);
    const y = new Y.Doc();
    const frag = y.getXmlFragment('body');
    ypPmToFrag(doc, frag);
    const ed = mount(frag);
    const hrefs = Array.from(ed.view.dom.querySelectorAll('a')).map((a) => a.getAttribute('href'));
    expect(hrefs).toEqual(['#', 'https://a.b']);
    expect(ed.state.doc.firstChild!.child(1).marks[0]!.attrs.href).toBe('javascript:alert(1)'); // the stored attr is untouched
    flushNormalize(ed);
    expect(fragmentText(frag)).toBe(toText(doc));
    expect(fragmentText(frag)).toBe('see [here](javascript:alert(1)) and [there](https://a.b)');
  });
});
