import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { Editor } from '@tiptap/core';
import { Slice, Fragment } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';
import { applyTextEdit, editorText } from '../src/editor/insert';
import { acceptSuggestions } from '../src/revision/accept';
import { cleanupChapters, key, mountChapter, posOf, tick, type } from './suggest-harness';
import { stubLayout } from './caret-pair';

/* The design's first test (BEUK:suggest, "Accept equivalence"): for a corpus of documents and edits, making the edit
   in Write mode gives exactly the chapter that making it in Suggest mode and then accepting gives — compared as the
   ProseMirror document and as the stored text — and in Suggest mode, until Accept, not one Yjs change reaches the
   chapter (its body doc's state vector does not move). Each edit is made as a writer makes it: a selection set before
   anything changes, then keys and typed characters one event at a time (in Suggest mode the words do not move, so a
   position read after the first change would differ; the writer's caret is what both follow). */

beforeAll(stubLayout);
afterEach(cleanupChapters);

const PROSE = 'Alpha **bold words** omega and more.\n\nSecond *em* para with a [link here](https://example.com) inside it.\n\nThird para ends.';

const RICH = '# The Harbour\n\nBefore the list.\n\n- first item\n- second item\n\n> quoted words here\n\nAfter **all**.';

type Case = {
  name: string;
  text?: string;
  /** Run once, before any change, on each editor (a selection: the same positions in both). */
  select?: (ed: Editor) => void;
  /** The writer's actions, in order. */
  act: (ed: Editor) => Promise<void> | void;
};

const sel = (ed: Editor, from: number, to = from) => ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, from, to)));

const CASES: Case[] = [
  { name: 'type inside bold', select: (ed) => sel(ed, posOf(ed, 'bold words', 2)), act: (ed) => type(ed, 'XY') },
  { name: 'type at the end edge of bold', select: (ed) => sel(ed, posOf(ed, 'bold words', 10)), act: (ed) => type(ed, 'Z') },
  { name: 'type at the start edge of bold', select: (ed) => sel(ed, posOf(ed, 'bold words', 0)), act: (ed) => type(ed, 'Q') },
  { name: 'type inside a link', select: (ed) => sel(ed, posOf(ed, 'link here', 4)), act: (ed) => type(ed, '!') },
  { name: 'type in em', select: (ed) => sel(ed, posOf(ed, 'em', 1)), act: (ed) => type(ed, 'mm') },
  { name: 'spacing: two spaces typed', select: (ed) => sel(ed, posOf(ed, 'omega', 0)), act: (ed) => type(ed, '  ') },
  {
    name: 'delete across a mark boundary (review C2: plain into bold)',
    select: (ed) => sel(ed, posOf(ed, 'Alpha', 3), posOf(ed, 'bold words', 2)),
    act: (ed) => key(ed, 'Backspace'),
  },
  {
    name: 'replace across a mark boundary by typing',
    select: (ed) => sel(ed, posOf(ed, 'Alpha', 3), posOf(ed, 'bold words', 2)),
    act: (ed) => type(ed, 'xyz'),
  },
  { name: 'Backspace three times', select: (ed) => sel(ed, posOf(ed, 'omega', 3)), act: async (ed) => { for (let i = 0; i < 3; i++) await key(ed, 'Backspace'); } },
  { name: 'Delete twice', select: (ed) => sel(ed, posOf(ed, 'omega', 1)), act: async (ed) => { await key(ed, 'Delete'); await key(ed, 'Delete'); } },
  {
    name: 'Backspace, then type (a replacement)',
    select: (ed) => sel(ed, posOf(ed, 'omega', 5)),
    act: async (ed) => {
      for (let i = 0; i < 5; i++) await key(ed, 'Backspace');
      await type(ed, 'beta');
    },
  },
  { name: 'type, then Backspace takes the typed letter back', select: (ed) => sel(ed, posOf(ed, 'omega', 0)), act: async (ed) => { await type(ed, 'abc'); await key(ed, 'Backspace'); await type(ed, 'd'); } },
  { name: 'Enter once (a new line of the paragraph)', select: (ed) => sel(ed, posOf(ed, 'omega', 0)), act: (ed) => key(ed, 'Enter') },
  { name: 'Enter twice (a paragraph split, review I3)', select: (ed) => sel(ed, posOf(ed, 'omega', 0)), act: async (ed) => { await key(ed, 'Enter'); await key(ed, 'Enter'); await type(ed, 'New'); } },
  { name: 'Shift-Enter (a marked line break)', select: (ed) => sel(ed, posOf(ed, 'omega', 0)), act: (ed) => key(ed, 'Enter', { shift: true }) },
  { name: 'Backspace at a paragraph start (a join, review I3)', select: (ed) => sel(ed, posOf(ed, 'Second', 0)), act: (ed) => key(ed, 'Backspace') },
  { name: 'Delete at a paragraph end (a join)', select: (ed) => sel(ed, posOf(ed, 'more.', 5)), act: (ed) => key(ed, 'Delete') },
  {
    name: 'cut across two paragraphs',
    select: (ed) => sel(ed, posOf(ed, 'and more', 4), posOf(ed, 'Second', 3)),
    act: (ed) => ed.view.dispatch(ed.state.tr.deleteSelection().setMeta('uiEvent', 'cut')),
  },
  {
    name: 'paste of formatted HTML over a selection',
    select: (ed) => sel(ed, posOf(ed, 'omega', 0), posOf(ed, 'omega', 5)),
    act: (ed) => void (ed.view as unknown as { pasteHTML: (h: string, e: Event) => boolean }).pasteHTML('<p>very <strong>strong</strong> <em>words</em></p>', new Event('paste')),
  },
  {
    name: 'paste of two paragraphs',
    select: (ed) => sel(ed, posOf(ed, 'omega', 0)),
    act: (ed) => void (ed.view as unknown as { pasteHTML: (h: string, e: Event) => boolean }).pasteHTML('<p>one</p><p>two</p>', new Event('paste')),
  },
  {
    name: 'drop: a drag-move of bold words to another paragraph',
    act: (ed) => {
      const from = posOf(ed, 'bold words', 0);
      const to = posOf(ed, 'bold words', 4);
      const slice = ed.state.doc.slice(from, to);
      const tr = ed.state.tr.delete(from, to);
      const at = tr.mapping.map(posOf(ed, 'Third', 0));
      tr.replace(at, at, slice);
      ed.view.dispatch(tr.setMeta('uiEvent', 'drop'));
    },
  },
  {
    name: 'drop: text dropped in from outside',
    act: (ed) => {
      const at = posOf(ed, 'Third', 6);
      ed.view.dispatch(ed.state.tr.replace(at, at, new Slice(Fragment.from(ed.state.schema.text('dropped ', [ed.state.schema.marks.em!.create()])), 0, 0)).setMeta('uiEvent', 'drop'));
    },
  },
  {
    name: "a toolbar text tool over two paragraphs and a mark (review C3: applyTextEdit)",
    act: (ed) => {
      const t = editorText(ed).text;
      void applyTextEdit(ed, { text: t.replace('Alpha', 'A').replace('Second', '2nd').replace('ends.', 'ends!'), start: 0, end: 0 });
    },
  },
  {
    name: 'literal asterisks typed around a word (review M1)',
    text: 'Alpha beta gamma delta.',
    select: (ed) => sel(ed, posOf(ed, 'beta', 0)),
    act: async (ed) => {
      await type(ed, '*');
      sel(ed, posOf(ed, 'beta', 4));
      await type(ed, '*');
    },
  },
  { name: 'type in a heading', text: RICH, select: (ed) => sel(ed, posOf(ed, 'Harbour', 3)), act: (ed) => type(ed, 'xx') },
  { name: 'type in a list item', text: RICH, select: (ed) => sel(ed, posOf(ed, 'second item', 6)), act: (ed) => type(ed, ' good') },
  { name: 'Backspace at a list item start', text: RICH, select: (ed) => sel(ed, posOf(ed, 'second item', 0)), act: (ed) => key(ed, 'Backspace') },
  { name: 'type in a quote line', text: RICH, select: (ed) => sel(ed, posOf(ed, 'quoted', 0)), act: (ed) => type(ed, 'well ') },
  { name: 'delete from a paragraph into a list', text: RICH, select: (ed) => sel(ed, posOf(ed, 'Before the', 7), posOf(ed, 'first item', 5)), act: (ed) => key(ed, 'Delete') },
  {
    // review fix pass I1: the caret back after an older pending insertion (another typed since), Backspace shrinks it
    name: 'Backspace right after an older pending insertion (review I1)',
    select: (ed) => sel(ed, posOf(ed, 'omega', 0)),
    act: async (ed) => {
      await type(ed, 'abc');
      sel(ed, posOf(ed, 'Third', 0));
      await type(ed, 'X');
      sel(ed, posOf(ed, 'omega', 0)); // right after "abc" in Write mode; the insertion's place in Suggest mode
      await key(ed, 'Backspace');
    },
  },
  {
    // its mirror: Delete there takes the next letter in both modes (the caret is always after a pending insertion's
    // words, the widget sitting before its place: Delete never reaches them, as in Write mode with the caret after them)
    name: 'Delete right after an older pending insertion (review I1 mirror)',
    select: (ed) => sel(ed, posOf(ed, 'omega', 0)),
    act: async (ed) => {
      await type(ed, 'abc');
      sel(ed, posOf(ed, 'Third', 0));
      await type(ed, 'X');
      sel(ed, posOf(ed, 'omega', 0));
      await key(ed, 'Delete');
    },
  },
  {
    name: 'an IME composition',
    select: (ed) => sel(ed, posOf(ed, 'omega', 0)),
    act: async (ed) => {
      const view = ed.view as unknown as { input: { composing: boolean }; dom: HTMLElement };
      view.dom.dispatchEvent(new CompositionEvent('compositionstart', { data: '', bubbles: true }));
      view.input.composing = true;
      ed.view.dispatch(ed.state.tr.insertText('k').setMeta('composition', 1));
      ed.view.dispatch(ed.state.tr.insertText('か', ed.state.selection.from - 1, ed.state.selection.from).setMeta('composition', 1));
      view.input.composing = false;
      view.dom.dispatchEvent(new CompositionEvent('compositionend', { data: 'か', bubbles: true }));
      await new Promise((r) => setTimeout(r, 80));
    },
  },
];

describe('Accept gives what Write mode gives', () => {
  it.each(CASES.map((c) => [c.name, c] as const))('%s', async (_n, c) => {
    const text = c.text ?? PROSE;
    // Write mode
    const w = mountChapter(text);
    c.select?.(w.ed);
    await c.act(w.ed);
    await tick();
    const wantDoc = (w.text(), w.ed.state.doc.toJSON());
    const wantText = w.text();
    expect(wantText, 'the edit changed something').not.toBe(text);

    // Suggest mode: the words do not move, then Accept all
    const s = mountChapter(text);
    s.setMode('suggest');
    const before = s.text();
    const xml = s.frag.toString();
    const ledger = s.ledger();
    c.select?.(s.ed);
    await c.act(s.ed);
    await tick();
    expect(s.text(), 'the words stay until Accept').toBe(before);
    expect(s.frag.toString(), "the chapter's stored XML stays until Accept").toBe(xml);
    // Task 4: the body doc now carries the records' anchor entries (design "Where things live"), so its state vector
    // moves when a suggestion is made or grows. Exactly those writes and nothing else: not one transaction on the
    // chapter's text, and each record's entry written exactly `rev` times (creation 1, each growth +1)
    const acc = ledger.account();
    if (c.name !== 'an IME composition') expect(acc.other, 'not one Yjs change reached the chapter text').toBe(0);
    expect(acc.unaccounted, 'every anchor write is a creation or a growth of a record').toEqual([]);
    expect(s.revisions().length).toBeGreaterThan(0);
    expect(s.revisions().every((r) => !r.detached)).toBe(true);
    const r = acceptSuggestions(s.ed, s.spine, s.sec, null);
    expect(r.detached).toBe(0);
    await tick();
    expect(s.text()).toBe(wantText);
    expect(s.ed.state.doc.toJSON()).toEqual(wantDoc);
    expect(s.frag.toString()).toBe(w.frag.toString());
    expect(s.revisions()).toHaveLength(0);
  });
});
