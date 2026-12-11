import 'fake-indexeddb/auto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import type { Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { Slice, Fragment } from '@tiptap/pm/model';
import { bodyFragment, fragmentText, sectionByKey, sectionKeys, textOffsetToPos } from '@book/editor/index.js';
import { App } from '../src/App';
import { resetSidePrefsCache } from '../src/book/sidePrefs';
import { toBook } from '../src/editor/bridge';
import { applyTextEdit, editorText } from '../src/editor/insert';
import { desk } from '../src/environment/page';
import { writeChapterText } from '../src/findreplace/book';
import { openFind, resetFind, setFind } from '../src/findreplace/state';
import { applyEdits, findIn, readText } from '../src/findreplace/match';
import { LocaleProvider } from '../src/i18n/LocaleProvider';
import { acceptSuggestions } from '../src/revision/accept';
import { readSectionRevisions } from '../src/revision/model';
import { resetEditorialUi, setSuggestModeForTests, setWriteMode } from '../src/revision/state';
import { fixtures } from './fixtures';

/* Suggest mode's promise: no word of the chapter changes until the writer accepts a suggestion. Typing, Backspace,
   Enter and a plain-text paste were caught by Gemini's handlers; every other way into the text (cut, drop, the
   toolbar's text tools, a mark, an IME composition, undo) is caught here at the transaction, as the editor sees it:
   a change of words becomes a suggestion, a change of form is refused with a word to the writer. What Yjs brings
   (another tab, the book arriving) is applied as it comes: the editor never parts from the book. With Suggest off each
   behaves exactly as it always did. */

type Rec = Record<string, unknown>;
type MsHost = HTMLElement & { beukEditor?: Editor; beukText?: { read: () => { text: string; start: number; end: number } } };

beforeAll(() => {
  const rect = { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) };
  Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => rect as DOMRect;
  Element.prototype.scrollIntoView = () => undefined;
  document.elementFromPoint = () => null;
});
beforeEach(() => {
  // Suggest mode is held back (state.ts SUGGEST_MODE_AVAILABLE, V 2026-12-10): its tests run with it turned on, so the
  // held code keeps being checked
  setSuggestModeForTests(true);
  localStorage.clear();
  resetSidePrefsCache();
  resetEditorialUi();
});
afterEach(async () => {
  setSuggestModeForTests(null);
  resetFind();
  cleanup();
  resetEditorialUi();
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

const backupFile = (book: unknown) =>
  new File([JSON.stringify({ format: 'beuk-backup', version: 1, exportedAt: '2026-10-31T00:00:00.000Z', book })], 'a.beuk-backup.json', { type: 'application/json' });

async function open(suggest: boolean) {
  const f = fixtures('real').find((x) => x.name === 'real/salt-road-standalone')!;
  render(
    <LocaleProvider initial="en">
      <App />
    </LocaleProvider>,
  );
  await waitFor(() => expect(document.getElementById('btnOpenBackup')).not.toBeNull(), { timeout: 10_000 });
  await act(async () => {
    fireEvent.change(document.querySelector('#btnOpenBackup + input')!, { target: { files: [backupFile(structuredClone(f.book) as Rec)] } });
  });
  await waitFor(() => expect(document.querySelector('#manuscript .ms-editor')).not.toBeNull(), { timeout: 20_000 });
  const host = document.getElementById('manuscript') as MsHost;
  const ed = host.beukEditor!;
  const text = () => host.beukText!.read().text;
  const ydoc = desk.ydoc!;
  const key = sectionKeys(ydoc).find((k) => {
    const fr = bodyFragment(ydoc, k);
    return !!fr && fragmentText(fr) === text();
  })!;
  expect(key, 'the open chapter is found in the book').toBeTruthy();
  const sec = sectionByKey(ydoc, key)!;
  if (suggest) {
    await act(async () => {
      setWriteMode('suggest');
    });
    await waitFor(() => expect(host.getAttribute('data-suggest-mode')).toBe('on'));
  }
  const pos = (o: number) => textOffsetToPos(toBook(ed.state.doc), o);
  const select = (a: number, b: number) => ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, pos(a), pos(b))));
  const revisions = () => readSectionRevisions(sec as never);
  const toasts = () => [...document.querySelectorAll('#toasts .toast')].map((x) => x.textContent || '');
  return { host, ed, text, ydoc, key, sec, pos, select, revisions, toasts };
}

/** The words the editor shows bold, in order. */
function strongText(ed: Editor): string {
  let out = '';
  ed.state.doc.descendants((n) => {
    if (n.isText && n.marks.some((m) => m.type.name === 'strong')) out += n.text;
  });
  return out;
}

const settle = () => act(async () => {
  await new Promise((r) => setTimeout(r, 60));
});

describe('Suggest mode: no path changes the words', () => {
  it('a cut becomes a deletion suggestion; the words stay', async () => {
    const s = await open(true);
    const before = s.text();
    await act(async () => {
      s.select(4, 12);
      s.ed.view.dispatch(s.ed.state.tr.deleteSelection().setMeta('uiEvent', 'cut'));
    });
    await settle();
    expect(s.text()).toBe(before);
    expect(s.revisions()).toHaveLength(1);
    expect(s.revisions()[0]).toMatchObject({ kind: 'delete', original: before.slice(4, 12), proposed: '' });
  });

  it('a drop (moving words) becomes a suggestion; the words stay', async () => {
    const s = await open(true);
    const before = s.text();
    await act(async () => {
      // what ProseMirror's drop does for a move: the dragged words out, the same words in at the drop point
      const from = s.pos(0);
      const to = s.pos(3);
      const slice = s.ed.state.doc.slice(from, to);
      const tr = s.ed.state.tr.delete(from, to);
      tr.replace(tr.mapping.map(s.pos(20)), tr.mapping.map(s.pos(20)), slice);
      s.ed.view.dispatch(tr.setMeta('uiEvent', 'drop'));
    });
    await settle();
    expect(s.text()).toBe(before);
    // a move is two suggestions (design, "Left to the builder"): the words out where they were, and in where dropped
    expect(s.revisions().map((r) => r.kind).sort()).toEqual(['delete', 'insert']);
    // accepted, they give exactly the text the drop would have made
    await act(async () => {
      acceptSuggestions(s.ed, s.ydoc, s.sec as never, null);
    });
    expect(s.text()).toBe(before.slice(3, 20) + before.slice(0, 3) + before.slice(20));
  });

  it("the toolbar's text tools (applyTextEdit) become a suggestion; the words stay, and the editor's text reads true after", async () => {
    const s = await open(true);
    const before = s.text();
    const next = before.slice(0, 10) + '—' + before.slice(10);
    await act(async () => {
      applyTextEdit(s.ed, { text: next, start: 11, end: 11 });
    });
    await settle();
    expect(s.text()).toBe(before);
    expect(editorText(s.ed).text).toBe(before);
    expect(s.revisions()).toHaveLength(1);
    expect(s.revisions()[0]).toMatchObject({ kind: 'insert', proposed: '—' });
  });

  it('Bold is refused with a word to the writer, and nothing is suggested', async () => {
    const s = await open(true);
    const before = s.text();
    const boldBefore = strongText(s.ed);
    await act(async () => {
      s.select(4, 12);
      fireEvent.keyDown(s.ed.view.dom, { key: 'b', code: 'KeyB', ctrlKey: true });
      fireEvent.keyDown(s.ed.view.dom, { key: 'b', code: 'KeyB', metaKey: true });
    });
    await settle();
    expect(s.text()).toBe(before);
    expect(s.revisions()).toHaveLength(0);
    expect(strongText(s.ed)).toBe(boldBefore);
    await waitFor(() => expect(s.toasts().some((x) => x.includes('turn Suggest off'))).toBe(true));
  });

  it('undo (Ctrl/Cmd+Z) is refused in Suggest mode, with the same word', async () => {
    const s = await open(true);
    const before = s.text();
    await act(async () => {
      fireEvent.keyDown(s.ed.view.dom, { key: 'z', code: 'KeyZ', ctrlKey: true });
      fireEvent.keyDown(s.ed.view.dom, { key: 'z', code: 'KeyZ', metaKey: true });
    });
    await settle();
    expect(s.text()).toBe(before);
    await waitFor(() => expect(s.toasts().some((x) => x.includes('turn Suggest off'))).toBe(true));
  });

  it('an IME composition runs undisturbed, and when it ends its words become a suggestion', async () => {
    const s = await open(true);
    const before = s.text();
    const view = s.ed.view as unknown as { input: { composing: boolean }; composing: boolean; dom: HTMLElement };
    await act(async () => {
      s.select(10, 10);
      fireEvent.compositionStart(view.dom, { data: '' });
      view.input.composing = true;
      // the IME's interim and final text, as ProseMirror reads them from the page mid-composition
      s.ed.view.dispatch(s.ed.state.tr.insertText('k').setMeta('composition', 1));
      s.ed.view.dispatch(s.ed.state.tr.insertText('か', s.ed.state.selection.from - 1, s.ed.state.selection.from).setMeta('composition', 1));
    });
    // not blocked mid-composition: the page shows what the IME wrote
    expect(s.text()).toBe(before.slice(0, 10) + 'か' + before.slice(10));
    await act(async () => {
      view.input.composing = false;
      fireEvent.compositionEnd(view.dom, { data: 'か' });
    });
    await waitFor(() => expect(s.text()).toBe(before));
    await waitFor(() => expect(s.revisions()).toHaveLength(1));
    expect(s.revisions()[0]).toMatchObject({ kind: 'insert', proposed: 'か' });
  });

  it("a change arriving from Yjs (another tab) is applied as it comes, and is not made a suggestion", async () => {
    const s = await open(true);
    const before = s.text();
    const remote = 'Remote ' + before;
    await act(async () => {
      writeChapterText(s.ydoc, s.key, remote);
    });
    await settle();
    expect(s.text()).toBe(remote);
    expect(fragmentText(bodyFragment(s.ydoc, s.key)!)).toBe(remote);
    expect(s.revisions()).toHaveLength(0);
  });

  it('Accept (the revision code\'s own edit) still changes the words in Suggest mode', async () => {
    const s = await open(true);
    const before = s.text();
    await act(async () => {
      s.select(4, 12);
      s.ed.view.dispatch(s.ed.state.tr.deleteSelection().setMeta('uiEvent', 'cut'));
    });
    await settle();
    expect(s.revisions()).toHaveLength(1);
    await act(async () => {
      fireEvent.click(document.getElementById('btnRevAcceptAll')!);
    });
    await waitFor(() => expect(s.text()).toBe(before.slice(0, 4) + before.slice(12)));
    expect(s.revisions()).toHaveLength(0);
  });
});

describe('Suggest mode: the writers outside the editor (review I1, M2)', () => {
  it('Replace all in the chapter makes one suggestion per match, says so with no Undo, and the stored chapter does not move', async () => {
    const s = await open(true);
    const stored = fragmentText(bodyFragment(s.ydoc, s.key)!);
    // a plain word the chapter holds more than once (outside any markup)
    const counts = new Map<string, number>();
    for (const w of stored.split(/[^A-Za-z]+/)) if (/^[a-z]{4,}$/.test(w)) counts.set(w, (counts.get(w) ?? 0) + 1);
    const word = [...counts].sort((a, b) => b[1] - a[1])[0]![0];
    // the find bar's own engine: its matches, the ones it can replace, and what Replace all writes in Write mode
    const reading = readText(stored)!;
    const W = word.toUpperCase();
    const safe = findIn(reading, { query: word, matchCase: true, wholeWord: true }).filter((m) => applyEdits(reading, [{ start: m.start, end: m.end, to: W }]) !== null);
    const n = safe.length;
    const written = applyEdits(reading, safe.map((m) => ({ start: m.start, end: m.end, to: W })))!;
    expect(n, 'the chapter has the word more than once').toBeGreaterThan(1);
    await act(async () => {
      openFind(true);
      setFind({ query: word, to: W, wholeWord: true, matchCase: true, scope: 'chapter' });
    });
    await waitFor(() => expect(document.getElementById('frReplaceAll')).not.toBeNull());
    await act(async () => {
      fireEvent.click(document.getElementById('frReplaceAll')!);
    });
    await settle();
    expect(fragmentText(bodyFragment(s.ydoc, s.key)!)).toBe(stored);
    expect(s.text()).toBe(stored);
    expect(s.revisions()).toHaveLength(n);
    expect(s.revisions().every((r) => r.kind === 'replace' && r.original === word && r.proposed === W)).toBe(true);
    await waitFor(() => expect(s.toasts().some((x) => x.includes(`${n} suggestions`))).toBe(true));
    // and accepting them all gives what Replace all gives in Write mode
    await act(async () => {
      fireEvent.click(document.getElementById('btnRevAcceptAll')!);
    });
    await waitFor(() => expect(s.text()).toBe(written));
  });

  it('Auto-format is refused in Suggest mode, with the word to the writer; the chapter does not move', async () => {
    const s = await open(true);
    const stored = fragmentText(bodyFragment(s.ydoc, s.key)!);
    await act(async () => {
      fireEvent.click(document.getElementById('btnBeautify')!);
    });
    await settle();
    expect(fragmentText(bodyFragment(s.ydoc, s.key)!)).toBe(stored);
    expect(s.revisions()).toHaveLength(0);
    await waitFor(() => expect(s.toasts().some((x) => x.includes('turn Suggest off'))).toBe(true));
  });
});

describe('Suggest off: each path behaves as it always did', () => {
  it('cut, drop, applyTextEdit, Bold and an IME composition change the words directly, and nothing is suggested', async () => {
    const s = await open(false);
    const before = s.text();
    await act(async () => {
      s.select(4, 12);
      s.ed.view.dispatch(s.ed.state.tr.deleteSelection().setMeta('uiEvent', 'cut'));
    });
    const cut = before.slice(0, 4) + before.slice(12);
    expect(s.text()).toBe(cut);
    await act(async () => {
      applyTextEdit(s.ed, { text: '—' + cut, start: 1, end: 1 });
    });
    expect(s.text()).toBe('—' + cut);
    expect(editorText(s.ed).text).toBe('—' + cut);
    await act(async () => {
      s.select(1, 5);
      fireEvent.keyDown(s.ed.view.dom, { key: 'b', code: 'KeyB', ctrlKey: true });
    });
    expect(strongText(s.ed)).toContain(s.text().slice(1, 5).replace(/\*/g, ''));
    const view = s.ed.view as unknown as { input: { composing: boolean }; dom: HTMLElement };
    const mid = s.text();
    await act(async () => {
      s.select(0, 0);
      view.input.composing = true;
      s.ed.view.dispatch(s.ed.state.tr.insertText('か').setMeta('composition', 2));
      view.input.composing = false;
      fireEvent.compositionEnd(view.dom, { data: 'か' });
    });
    await settle();
    expect(s.text()).toBe('か' + mid);
    await act(async () => {
      s.ed.view.dispatch(s.ed.state.tr.replace(s.pos(0), s.pos(0), new Slice(Fragment.from(s.ed.state.schema.text('D')), 0, 0)).setMeta('uiEvent', 'drop'));
    });
    expect(s.text()).toBe('Dか' + mid);
    expect(s.revisions()).toHaveLength(0);
    expect(s.toasts().some((x) => x.includes('turn Suggest off'))).toBe(false);
  });
});
