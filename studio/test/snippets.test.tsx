import 'fake-indexeddb/auto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import * as Y from 'yjs';
import { TextSelection } from '@tiptap/pm/state';
import type { Editor } from '@tiptap/core';
import { prosemirrorToYXmlFragment as ypPmToFrag } from 'y-prosemirror';
import { exportBook, fragmentText, importBook, textOffsetToPos, toDoc } from '../../src/book/editor/index';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { App } from '../src/App';
import { resetSidePrefsCache } from '../src/book/sidePrefs';
import { importToDevice } from '../src/book/store';
import { loadClosure, loadSample, setClosureLang, setClosureT, type Closure, type Note } from '../src/closure/index';
import { toBook } from '../src/editor/bridge';
import { createChapterEditor } from '../src/editor/createEditor';
import { activeEditor, clearActiveEditor, setActiveEditor } from '../src/editor/active';
import { editorText } from '../src/editor/insert';
import { insertSnippetAtCursor, readSnippets, snippetAutoTypes, snippetFirstLine, snippetRefusalKey, SnippetButton } from '../src/editor/snippets';
import { LocaleProvider } from '../src/i18n/LocaleProvider';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { nbState, writeNotes } from '../src/notebook/notebook';
import { ToastProvider } from '../src/shell/Toasts';
import { fixtures } from './fixtures';
import { backupClicked } from './backup-wait';

/* Job A, Snippets (BEUK:snippets): a Notebook note marked `snippet: true`, inserted verbatim at the caret.
   The data rule lives in 1.0's nbNormalize (client/index.html) and reaches the studio through the closure; it is tested
   here through the studio's own notebook path (nbState / writeNotes / exportBook / importBook). */

type Rec = Record<string, unknown>;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
let c: Closure;

beforeAll(async () => {
  c = await loadClosure();
  await loadSample();
  setClosureT(t);
  setClosureLang('en');
  const rect = { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) };
  Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => rect as DOMRect;
  Element.prototype.scrollIntoView = () => undefined;
  document.elementFromPoint = () => null;
});

const editors: Editor[] = [];
beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('beuk.tour.v1', 'done');
  resetSidePrefsCache();
});
afterEach(async () => {
  cleanup();
  for (const e of editors.splice(0)) {
    clearActiveEditor(e);
    if (!e.isDestroyed) e.destroy();
  }
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  localStorage.clear();
  for (const d of await indexedDB.databases()) {
    if (!d.name) continue;
    await new Promise<void>((res) => {
      const r = indexedDB.deleteDatabase(d.name!);
      r.onsuccess = r.onerror = r.onblocked = () => res();
    });
  }
});

const open = (doc: Rec) => {
  const y = new Y.Doc();
  importBook(doc, y);
  return y;
};
const LUNA = () => fixtures('real').find((x) => x.name === 'real/lunas-beach-standalone')!;
const notesOf = (doc: Rec) => ((doc.notebook as { notes: Note[] } | undefined)?.notes ?? []) as Note[];

/* ---------- the data: the flag survives, an absent flag saves as before ---------- */

describe('the data: `snippet: true`, stored only when true', () => {
  it('the flag survives save and load: written, exported, imported and read back as true, with the rest of the note untouched', () => {
    const y = open(LUNA().book);
    writeNotes(c, y, nbState(c, y), [
      { id: 'sn1', title: 'Oath', body: 'I swear by the tide.\nTwice.', folder: 'Reuse', snippet: true },
      { id: 'n2', title: 'Plain', body: 'just a note' },
    ]);
    const doc = exportBook(y) as Rec;
    expect(notesOf(doc)).toEqual([
      { id: 'sn1', title: 'Oath', body: 'I swear by the tide.\nTwice.', folder: 'Reuse', snippet: true },
      { id: 'n2', title: 'Plain', body: 'just a note' },
    ]);
    // through the book file: export -> JSON -> import -> read
    const y2 = open(JSON.parse(JSON.stringify(doc)) as Rec);
    const back = nbState(c, y2).notebook.notes;
    expect(back.map((n) => [n.id, n.snippet])).toEqual([['sn1', true], ['n2', undefined]]);
    expect(back[0]!.body).toBe('I swear by the tide.\nTwice.');
  });

  it('anything but exactly true is dropped on the way in: false, "true", 1, null leave no `snippet` key', () => {
    const y = open(LUNA().book);
    const dirty = [
      { id: 'a', title: 'a', body: '', snippet: false },
      { id: 'b', title: 'b', body: '', snippet: 'true' },
      { id: 'c', title: 'c', body: '', snippet: 1 },
      { id: 'd', title: 'd', body: '', snippet: null },
      { id: 'e', title: 'e', body: '', snippet: true },
    ] as unknown as Note[];
    writeNotes(c, y, nbState(c, y), dirty);
    const out = notesOf(exportBook(y) as Rec);
    expect(out.map((n) => [n.id, 'snippet' in n])).toEqual([['a', false], ['b', false], ['c', false], ['d', false], ['e', true]]);
  });

  it('absent flag saves as before: a book of plain notes writes the same notebook value it always did, with no snippet key anywhere', () => {
    const y = open(LUNA().book);
    writeNotes(c, y, nbState(c, y), [
      { id: 'n1', title: 'A', body: 'one', folder: 'F' },
      { id: 'n2', title: 'B', body: 'two' },
    ]);
    const doc = exportBook(y) as Rec;
    // exactly the pre-snippet shape (1.0's serialize before BEUK:snippets): id, title, body, folder only
    expect(JSON.stringify(doc.notebook)).toBe('{"notes":[{"id":"n1","title":"A","body":"one","folder":"F"},{"id":"n2","title":"B","body":"two"}]}');
    expect(JSON.stringify(doc)).not.toContain('snippet');
  });

  it('a book without a notebook exports byte for byte as it was read: opening and reading the notebook writes nothing', () => {
    const book = LUNA().book as Rec;
    const y = open(book);
    const before = JSON.stringify(exportBook(y));
    nbState(c, y); // reading the notebook (what opening the dialog does)
    expect(JSON.stringify(exportBook(y))).toBe(before);
    expect('notebook' in (exportBook(y) as Rec)).toBe(false);
  });

  it('a stored note without the flag stays without it after an unrelated edit to another note', () => {
    const y = open({ ...structuredClone(LUNA().book), notebook: { notes: [{ id: 'k1', title: 'Keep', body: 'x' }, { id: 'k2', title: 'Edit', body: 'y' }] } } as Rec);
    const s = nbState(c, y);
    writeNotes(c, y, s, [s.notebook.notes[0]!, { ...s.notebook.notes[1]!, body: 'y changed' }]);
    expect(JSON.stringify((exportBook(y) as Rec).notebook)).toBe('{"notes":[{"id":"k1","title":"Keep","body":"x"},{"id":"k2","title":"Edit","body":"y changed"}]}');
  });

  it('readSnippets (the toolbar\'s reader) lists only notes with snippet === true, in notebook order, with title, body and folder', () => {
    const y = open({
      ...structuredClone(LUNA().book),
      notebook: { notes: [
        { id: 'p1', title: 'Plain', body: 'no' },
        { id: 's1', title: 'First', body: 'one\ntwo', folder: 'F', snippet: true },
        { id: 's2', title: '', body: 'three', snippet: true },
      ] },
    } as Rec);
    expect(readSnippets(y)).toEqual([
      { id: 's1', title: 'First', body: 'one\ntwo', folder: 'F', snippet: true },
      { id: 's2', title: '', body: 'three', folder: undefined, snippet: true },
    ]);
    expect(readSnippets(null)).toEqual([]);
    expect(readSnippets(open(LUNA().book))).toEqual([]);
  });

  it('snippetFirstLine is the first non-blank line, trimmed; refusal keys map to their strings', () => {
    expect(snippetFirstLine('\n  \n  Dear reader,  \nsecond')).toBe('Dear reader,');
    expect(snippetFirstLine('')).toBe('');
    expect(snippetRefusalKey('empty')).toBe('sn.emptyBody');
    expect(snippetRefusalKey('auto')).toBe('sn.refusedAuto');
    expect(snippetRefusalKey('no-chapter')).toBe('sn.refusedNoChapter');
  });
});

/* ---------- the insert ---------- */

function mount(text: string): { ed: Editor; frag: Y.XmlFragment; doc: Y.Doc } {
  const doc = new Y.Doc();
  const frag = doc.getXmlFragment('body');
  ypPmToFrag(toDoc(text), frag);
  const element = document.createElement('div');
  document.body.appendChild(element);
  const ed = createChapterEditor({ element, fragment: frag, dir: 'ltr', lang: 'en', label: 'Chapter', onRefuse: () => undefined });
  editors.push(ed);
  return { ed, frag, doc };
}
function caretAt(ed: Editor, offset: number, end = offset) {
  const book = toBook(ed.state.doc);
  ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, textOffsetToPos(book, offset), textOffsetToPos(book, end))));
}

describe('insertSnippetAtCursor', () => {
  const TEXT = 'First paragraph stands.\n\nSecond paragraph rests here.';
  const SNIP = 'the tide';

  it('at the start of a paragraph: the snippet goes in first, nothing else moves; the caret lands after it', () => {
    const { ed, frag } = mount(TEXT);
    caretAt(ed, 0);
    expect(insertSnippetAtCursor(SNIP, { editor: ed })).toEqual({ ok: true });
    expect(fragmentText(frag)).toBe('the tideFirst paragraph stands.\n\nSecond paragraph rests here.');
    expect(editorText(ed).start).toBe(SNIP.length);
  });

  it('in the middle of a paragraph: exactly the snippet is added at the caret', () => {
    const { ed, frag } = mount(TEXT);
    const at = 'First paragraph'.length;
    caretAt(ed, at);
    expect(insertSnippetAtCursor(SNIP, { editor: ed }).ok).toBe(true);
    expect(fragmentText(frag)).toBe('First paragraphthe tide stands.\n\nSecond paragraph rests here.');
    expect(editorText(ed).start).toBe(at + SNIP.length);
  });

  it('at the end of a paragraph (the first, before the blank line): appended to that paragraph, the next stays', () => {
    const { ed, frag } = mount(TEXT);
    caretAt(ed, 'First paragraph stands.'.length);
    expect(insertSnippetAtCursor(SNIP, { editor: ed }).ok).toBe(true);
    expect(fragmentText(frag)).toBe('First paragraph stands.the tide\n\nSecond paragraph rests here.');
  });

  it('at the very end of the chapter', () => {
    const { ed, frag } = mount(TEXT);
    caretAt(ed, TEXT.length);
    expect(insertSnippetAtCursor(SNIP, { editor: ed }).ok).toBe(true);
    expect(fragmentText(frag)).toBe(TEXT + SNIP);
  });

  it('puts the text in exactly as saved: multi-line, markdown characters, leading and trailing spaces; CRLF becomes LF and nothing else changes', () => {
    const { ed, frag } = mount('A B');
    caretAt(ed, 1);
    const body = '  *not emphasis* [^1] #hash\r\nline two  \n\n> quote ';
    expect(insertSnippetAtCursor(body, { editor: ed }).ok).toBe(true);
    expect(fragmentText(frag)).toBe('A' + '  *not emphasis* [^1] #hash\nline two  \n\n> quote ' + ' B');
  });

  it('a selection is replaced by the snippet (the caret stands over the selected words)', () => {
    const { ed, frag } = mount('keep SELECTED keep');
    caretAt(ed, 5, 13);
    expect(insertSnippetAtCursor('NEW', { editor: ed }).ok).toBe(true);
    expect(fragmentText(frag)).toBe('keep NEW keep');
  });

  it('is one undo step: a single undo gives the original text back (a multi-paragraph snippet too)', () => {
    const { ed, frag } = mount(TEXT);
    caretAt(ed, 'First'.length);
    expect(insertSnippetAtCursor('X\n\nY\n\nZ', { editor: ed }).ok).toBe(true);
    expect(fragmentText(frag)).toBe('FirstX\n\nY\n\nZ paragraph stands.\n\nSecond paragraph rests here.');
    expect(ed.commands.undo()).toBe(true);
    expect(fragmentText(frag)).toBe(TEXT);
    expect(ed.commands.undo()).toBe(false); // nothing more behind it: it was one step
  });

  it('two inserts in a row are two undo steps (each its own)', () => {
    const { ed, frag } = mount('ab');
    caretAt(ed, 1);
    insertSnippetAtCursor('1', { editor: ed });
    insertSnippetAtCursor('2', { editor: ed });
    expect(fragmentText(frag)).toBe('a12b');
    ed.commands.undo();
    expect(fragmentText(frag)).toBe('a1b');
    ed.commands.undo();
    expect(fragmentText(frag)).toBe('ab');
  });

  it('refused when the body is empty (nothing in the chapter changes)', () => {
    const { ed, frag } = mount(TEXT);
    caretAt(ed, 3);
    expect(insertSnippetAtCursor('', { editor: ed })).toEqual({ ok: false, reason: 'empty' });
    expect(fragmentText(frag)).toBe(TEXT);
  });

  it('refused with no chapter open: no editor given and no active editor; and a destroyed editor', () => {
    expect(insertSnippetAtCursor('x', { editor: null })).toEqual({ ok: false, reason: 'no-chapter' });
    expect(insertSnippetAtCursor('x')).toEqual({ ok: false, reason: 'no-chapter' });
    const { ed } = mount(TEXT);
    ed.destroy();
    expect(insertSnippetAtCursor('x', { editor: ed })).toEqual({ ok: false, reason: 'no-chapter' });
  });

  it('refused in every section Beuk generates itself (AUTO_TYPES) and the text is untouched; allowed in a body or front-matter chapter', () => {
    const autos = snippetAutoTypes();
    expect([...autos].sort()).toEqual([...c.api.AUTO_TYPES].sort());
    expect(autos.length).toBeGreaterThan(0);
    for (const type of autos) {
      const { ed, frag } = mount(TEXT);
      caretAt(ed, 2);
      expect(insertSnippetAtCursor('x', { editor: ed, sectionType: () => type }), type).toEqual({ ok: false, reason: 'auto' });
      expect(fragmentText(frag), type).toBe(TEXT);
    }
    const { ed, frag } = mount(TEXT);
    caretAt(ed, 0);
    expect(insertSnippetAtCursor('x', { editor: ed, sectionType: () => 'chapter' }).ok).toBe(true);
    expect(fragmentText(frag).startsWith('xFirst')).toBe(true);
  });

  it('uses the active chapter editor when none is passed, and reads the type from its section map', () => {
    const { ed, frag } = mount('hello');
    caretAt(ed, 5);
    const sec = new Y.Doc().getMap('s');
    sec.set('type', 'toc');
    setActiveEditor(ed, 0, sec);
    expect(insertSnippetAtCursor(' world')).toEqual({ ok: false, reason: 'auto' });
    expect(fragmentText(frag)).toBe('hello');
    sec.set('type', 'chapter');
    expect(insertSnippetAtCursor(' world')).toEqual({ ok: true });
    expect(fragmentText(frag)).toBe('hello world');
  });
});

/* ---------- the toolbar button ---------- */

const NOTEBOOK = {
  notes: [
    { id: 'p1', title: 'Plain note', body: 'not a snippet at all' },
    { id: 's1', title: 'Oath', body: '\n  I swear by the tide.\nSecond line', snippet: true },
    { id: 's2', title: 'Letterhead', body: 'Gullwick Harbour Office', folder: 'Office', snippet: true },
    { id: 's3', title: 'Sketch', body: 'The lamp over the harbour', snippet: true },
  ],
};

function mountButton(opts: { type?: unknown; text?: string; notebook?: unknown } = {}) {
  const { ed, frag } = mount(opts.text ?? 'Start end');
  caretAt(ed, 5);
  const ydoc = open({ ...structuredClone(LUNA().book), ...(opts.notebook === null ? {} : { notebook: opts.notebook ?? NOTEBOOK }) } as Rec);
  const r = render(
    <LocaleProvider initial="en">
      <ToastProvider>
        <SnippetButton ydoc={ydoc} editor={() => ed} sectionType={() => opts.type} />
      </ToastProvider>
    </LocaleProvider>,
  );
  return { ed, frag, ydoc, ...r };
}
const $ = (id: string) => document.getElementById(id) as HTMLInputElement;
const titles = () => [...document.querySelectorAll('#snPop .sn-item-title')].map((e) => e.textContent);

describe('the toolbar Snippets button', () => {
  it('shows nothing without a book; with one it is a button labelled Snippets that opens a dialog listing only snippets by title with their first line', () => {
    const { container } = render(
      <LocaleProvider initial="en">
        <ToastProvider>
          <SnippetButton ydoc={null} editor={() => null} sectionType={() => undefined} />
        </ToastProvider>
      </LocaleProvider>,
    );
    expect(container.querySelector('#btnSnippets')).toBeNull();
    cleanup();

    mountButton();
    const btn = $('btnSnippets');
    expect(btn.getAttribute('aria-label')).toBe('Snippets');
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    expect(document.getElementById('snPop')).toBeNull();
    fireEvent.click(btn);
    expect(btn.getAttribute('aria-expanded')).toBe('true');
    expect(titles()).toEqual(['Oath', 'Letterhead', 'Sketch']);
    expect([...document.querySelectorAll('#snPop .sn-item-line')].map((e) => e.textContent)).toEqual(['I swear by the tide.', 'Gullwick Harbour Office', 'The lamp over the harbour']);
  });

  it('typing filters the list by title, body and folder (case-blind); no match says so; clearing brings the list back', () => {
    mountButton();
    fireEvent.click($('btnSnippets'));
    fireEvent.change($('snSearch'), { target: { value: 'LETTER' } });
    expect(titles()).toEqual(['Letterhead']);
    fireEvent.change($('snSearch'), { target: { value: 'harbour' } }); // Letterhead's body and Sketch's body
    expect(titles()).toEqual(['Letterhead', 'Sketch']);
    fireEvent.change($('snSearch'), { target: { value: 'office' } }); // Letterhead's folder
    expect(titles()).toEqual(['Letterhead']);
    fireEvent.change($('snSearch'), { target: { value: 'zzzz' } });
    expect(document.querySelector('#snPop .sn-empty')!.textContent).toBe(t('sn.noMatch', { q: 'zzzz' }));
    expect(titles()).toEqual([]);
    fireEvent.change($('snSearch'), { target: { value: '' } });
    expect(titles()).toEqual(['Oath', 'Letterhead', 'Sketch']);
  });

  it('a note that is not a snippet never shows, even when the search matches it', () => {
    mountButton();
    fireEvent.click($('btnSnippets'));
    fireEvent.change($('snSearch'), { target: { value: 'not a snippet' } });
    expect(titles()).toEqual([]);
  });

  it('a book with no snippets shows the "no snippets yet" line', () => {
    mountButton({ notebook: { notes: [{ id: 'p1', title: 'Plain', body: 'x' }] } });
    fireEvent.click($('btnSnippets'));
    expect(document.querySelector('#snPop .sn-empty')!.textContent).toBe(t('sn.none'));
  });

  it('Enter inserts the highlighted snippet verbatim at the caret, closes the list and says so; arrows move the highlight', () => {
    const { frag } = mountButton();
    fireEvent.click($('btnSnippets'));
    expect(document.querySelector('#snPop .sn-item.is-active .sn-item-title')!.textContent).toBe('Oath');
    fireEvent.keyDown($('snSearch'), { key: 'ArrowDown' });
    expect(document.querySelector('#snPop .sn-item.is-active .sn-item-title')!.textContent).toBe('Letterhead');
    fireEvent.keyDown($('snSearch'), { key: 'ArrowUp' });
    fireEvent.keyDown($('snSearch'), { key: 'ArrowUp' }); // wraps to the last
    expect(document.querySelector('#snPop .sn-item.is-active .sn-item-title')!.textContent).toBe('Sketch');
    fireEvent.keyDown($('snSearch'), { key: 'Enter' });
    expect(fragmentText(frag)).toBe('StartThe lamp over the harbour end');
    expect(document.getElementById('snPop')).toBeNull();
    expect(document.querySelector('#toasts .toast')!.textContent).toContain(t('sn.inserted'));
  });

  it('typing then Enter inserts the first match; the body goes in exactly as saved (leading newline and spaces kept)', () => {
    const { frag } = mountButton();
    fireEvent.click($('btnSnippets'));
    fireEvent.change($('snSearch'), { target: { value: 'oath' } });
    fireEvent.keyDown($('snSearch'), { key: 'Enter' });
    expect(fragmentText(frag)).toBe('Start' + '\n  I swear by the tide.\nSecond line' + ' end');
  });

  it('clicking a list entry inserts it', () => {
    const { frag } = mountButton();
    fireEvent.click($('btnSnippets'));
    fireEvent.click(document.querySelector('#snPop [data-sn="s2"]')!);
    expect(fragmentText(frag)).toBe('StartGullwick Harbour Office end');
  });

  it('Enter with no match inserts nothing and keeps the list open', () => {
    const { frag } = mountButton();
    fireEvent.click($('btnSnippets'));
    fireEvent.change($('snSearch'), { target: { value: 'zzzz' } });
    fireEvent.keyDown($('snSearch'), { key: 'Enter' });
    expect(fragmentText(frag)).toBe('Start end');
    expect(document.getElementById('snPop')).not.toBeNull();
  });

  it('in a generated section the insert is refused with the plain message, the text stays and the list stays open', () => {
    const { frag } = mountButton({ type: 'toc' });
    fireEvent.click($('btnSnippets'));
    fireEvent.keyDown($('snSearch'), { key: 'Enter' });
    expect(fragmentText(frag)).toBe('Start end');
    expect(document.querySelector('#toasts .toast')!.textContent).toContain(t('sn.refusedAuto'));
    expect(document.getElementById('snPop')).not.toBeNull();
  });

  it('with no chapter open (no editor) the insert is refused with the "open a chapter first" message', () => {
    const ydoc = open({ ...structuredClone(LUNA().book), notebook: NOTEBOOK } as Rec);
    render(
      <LocaleProvider initial="en">
        <ToastProvider>
          <SnippetButton ydoc={ydoc} editor={() => null} sectionType={() => undefined} />
        </ToastProvider>
      </LocaleProvider>,
    );
    fireEvent.click($('btnSnippets'));
    fireEvent.keyDown($('snSearch'), { key: 'Enter' });
    expect(document.querySelector('#toasts .toast')!.textContent).toContain(t('sn.refusedNoChapter'));
  });

  it('Escape closes the list; a note marked as a snippet later shows up in the open button without a reload', async () => {
    const { ydoc } = mountButton();
    fireEvent.click($('btnSnippets'));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(document.getElementById('snPop')).toBeNull();
    act(() => writeNotes(c, ydoc, nbState(c, ydoc), [...NOTEBOOK.notes, { id: 's9', title: 'Fresh', body: 'new one', snippet: true }] as Note[]));
    fireEvent.click($('btnSnippets'));
    await waitFor(() => expect(titles()).toEqual(['Oath', 'Letterhead', 'Sketch', 'Fresh']));
  });
});

/* ---------- the Notebook screen ---------- */

async function studioWith(book: Rec) {
  await importToDevice(book);
  const r = render(
    <LocaleProvider initial="en">
      <App />
    </LocaleProvider>,
  );
  await waitFor(() => expect(document.getElementById('btnNotebook')!.getAttribute('aria-disabled')).toBeNull(), { timeout: 20_000 });
  return r;
}
async function openNotebook() {
  fireEvent.click(document.getElementById('btnNotebook')!);
  await waitFor(() => expect(document.getElementById('nbList')).not.toBeNull(), { timeout: 20_000 });
}
async function exported(): Promise<Rec> {
  let blob: Blob | null = null;
  const sp = [
    vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => ((blob = b as Blob), 'blob:x')),
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined),
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined),
  ];
  await backupClicked(() => fireEvent.click($('btnLocalBackup')));
  sp.forEach((s) => s.mockRestore());
  return (JSON.parse(await (blob as unknown as Blob).text()) as { book: Rec }).book;
}
const bookWithNotes = (): Rec => ({
  ...structuredClone(LUNA().book),
  notebook: { notes: [
    { id: 'nb-a', title: 'Alpha plain', body: 'plain body' },
    { id: 'nb-b', title: 'Beta snippet', body: 'Beta body text', snippet: true },
    { id: 'nb-c', title: 'Gamma plain', body: 'gamma body' },
  ] },
});

describe('the Notebook screen', { timeout: 40_000 }, () => {
  it('the Snippet switch on a note: on writes `snippet: true`, off removes the key from the book file, and the list marks it', async () => {
    await studioWith(bookWithNotes());
    await openNotebook();
    act(() => (document.querySelector('#nbList [data-nb="nb-a"]') as HTMLElement).click());
    await waitFor(() => expect($('nbSnippet')).not.toBeNull());
    expect($('nbSnippet').checked).toBe(false);
    act(() => $('nbSnippet').click());
    expect($('nbSnippet').checked).toBe(true);
    let notes = notesOf(await exported());
    const on = notes.find((n) => n.id === 'nb-a')!;
    expect({ id: on.id, title: on.title, body: on.body, snippet: on.snippet }).toEqual({ id: 'nb-a', title: 'Alpha plain', body: 'plain body', snippet: true });
    expect(document.querySelector('#nbList [data-nb="nb-a"]')!.textContent).toContain(t('sn.label'));
    act(() => $('nbSnippet').click());
    expect($('nbSnippet').checked).toBe(false);
    notes = notesOf(await exported());
    const a = notes.find((n) => n.id === 'nb-a')!;
    expect('snippet' in a).toBe(false);
    expect({ id: a.id, title: a.title, body: a.body }).toEqual({ id: 'nb-a', title: 'Alpha plain', body: 'plain body' });
    // the other snippet stayed a snippet
    expect(notes.find((n) => n.id === 'nb-b')!.snippet).toBe(true);
  });

  it('the filter shows snippets only; All brings the rest back', async () => {
    await studioWith(bookWithNotes());
    await openNotebook();
    const ids = () => [...document.querySelectorAll('#nbList [data-nb]')].map((e) => e.getAttribute('data-nb'));
    expect(ids().sort()).toEqual(['nb-a', 'nb-b', 'nb-c']);
    expect($('nbFilterAll').getAttribute('aria-pressed')).toBe('true');
    act(() => $('nbFilterSnippets').click());
    expect(ids()).toEqual(['nb-b']);
    expect($('nbFilterSnippets').getAttribute('aria-pressed')).toBe('true');
    expect($('nbFilterAll').getAttribute('aria-pressed')).toBe('false');
    act(() => $('nbFilterAll').click());
    expect(ids().sort()).toEqual(['nb-a', 'nb-b', 'nb-c']);
  });

  it('the snippets-only filter on a book without snippets says there are none', async () => {
    const b = bookWithNotes();
    (b.notebook as { notes: Note[] }).notes = (b.notebook as { notes: Note[] }).notes.filter((n) => !n.snippet);
    await studioWith(b);
    await openNotebook();
    act(() => $('nbFilterSnippets').click());
    expect([...document.querySelectorAll('#nbList [data-nb]')].length).toBe(0);
    expect(document.querySelector('#nbList .nb-quiet')!.textContent).toBe(t('sn.none'));
  });

  it('Insert at cursor puts the note\'s body into the open chapter at the caret, closes the Notebook and says so; the body is the note\'s as saved', async () => {
    const book = bookWithNotes();
    const body = '  Exactly *as* saved\nsecond line  ';
    (book.notebook as { notes: Note[] }).notes[1]!.body = body;
    await studioWith(book);
    // open the first body chapter on the desk
    const secs = book.sections as Rec[];
    const idx = secs.findIndex((s) => s.kind === 'body');
    await waitFor(() => expect(document.querySelector(`#structureList .sec-item[data-index="${idx}"]`)).not.toBeNull());
    act(() => (document.querySelector(`#structureList .sec-item[data-index="${idx}"]`) as HTMLElement).click());
    await waitFor(() => expect(document.querySelector('.ProseMirror')).not.toBeNull(), { timeout: 10_000 });
    const cur = editorText(activeEditor()!.editor);
    await openNotebook();
    act(() => (document.querySelector('#nbList [data-nb="nb-b"]') as HTMLElement).click());
    await waitFor(() => expect($('nbInsertSnippet')).not.toBeNull());
    act(() => $('nbInsertSnippet').click());
    await waitFor(() => expect(document.getElementById('nbList')).toBeNull());
    expect(document.querySelector('#toasts .toast')!.textContent).toContain(t('sn.inserted'));
    const after = editorText(activeEditor()!.editor).text;
    // exactly the body, at the caret, nothing else added or changed
    expect(after).toBe(cur.text.slice(0, cur.start) + body + cur.text.slice(cur.end));
  });

  it('the editor toolbar of the open chapter carries the Snippets button; it lists the snippets of the book and Enter inserts one at the caret', async () => {
    await studioWith(bookWithNotes());
    const idx = (LUNA().book.sections as Rec[]).findIndex((s) => s.kind === 'body');
    await waitFor(() => expect(document.querySelector(`#structureList .sec-item[data-index="${idx}"]`)).not.toBeNull());
    act(() => (document.querySelector(`#structureList .sec-item[data-index="${idx}"]`) as HTMLElement).click());
    await waitFor(() => expect(activeEditor()).not.toBeNull(), { timeout: 10_000 });
    await waitFor(() => expect(document.getElementById('btnSnippets')).not.toBeNull());
    const cur = editorText(activeEditor()!.editor);
    fireEvent.click($('btnSnippets'));
    expect(titles()).toEqual(['Beta snippet']);
    expect(document.querySelector('#snPop .sn-item-line')!.textContent).toBe('Beta body text');
    fireEvent.keyDown($('snSearch'), { key: 'Enter' });
    expect(editorText(activeEditor()!.editor).text).toBe(cur.text.slice(0, cur.start) + 'Beta body text' + cur.text.slice(cur.end));
    expect(document.getElementById('snPop')).toBeNull();
  });

  it('Insert at cursor while the Title Page (a section Beuk generates) is the open one is refused with a plain message; the Notebook stays open', async () => {
    await studioWith(bookWithNotes());
    await waitFor(() => expect(document.querySelector('#structureList .sec-item[data-index="0"]')).not.toBeNull());
    act(() => (document.querySelector('#structureList .sec-item[data-index="0"]') as HTMLElement).click());
    await openNotebook();
    act(() => (document.querySelector('#nbList [data-nb="nb-b"]') as HTMLElement).click());
    await waitFor(() => expect($('nbInsertSnippet')).not.toBeNull());
    act(() => $('nbInsertSnippet').click());
    const msg = document.querySelector('#toasts .toast')!.textContent!;
    expect(msg).toContain(t('sn.refusedAuto'));
    expect(document.getElementById('nbList')).not.toBeNull();
  });
});
