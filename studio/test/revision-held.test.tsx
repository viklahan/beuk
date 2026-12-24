import 'fake-indexeddb/auto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import type * as Y from 'yjs';
import type { Editor } from '@tiptap/core';
import { bodyFragment, exportBook, fragmentText, sectionByKey, sectionKeys } from '@book/editor/index.js';
import { App } from '../src/App';
import { resetSidePrefsCache } from '../src/book/sidePrefs';
import { desk } from '../src/environment/page';
import { LocaleProvider } from '../src/i18n/LocaleProvider';
import { addSectionComment, buildAnchor, readSectionRevisions } from '../src/revision/model';
import {
  getEditorialUi,
  resetEditorialUi,
  setSplitOpen,
  setSuggestModeForTests,
  setWriteMode,
  SUGGEST_MODE_AVAILABLE,
  toggleWriteMode,
} from '../src/revision/state';
import { fixtures } from './fixtures';

/* Suggest mode is behind one switch (SUGGEST_MODE_AVAILABLE in src/revision/state.ts), held off from V's ruling of
   2026-12-10 until its rework was done, and on now. Off stays a way back that must work: with the switch off nothing in the interface can turn Suggest on or make or accept
   a suggestion, typing changes the words as on main, and a book that already holds suggestions (a backup could)
   opens, keeps them untouched, and shows none of them. */

type Rec = Record<string, unknown>;
type MsHost = HTMLElement & { beukEditor?: Editor; beukText?: { read: () => { text: string }; select: (a: number, b: number) => unknown } };

beforeAll(() => {
  const rect = { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) };
  Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => rect as DOMRect;
  Element.prototype.scrollIntoView = () => undefined;
  document.elementFromPoint = () => null;
});
beforeEach(() => {
  localStorage.clear();
  resetSidePrefsCache();
  resetEditorialUi();
});
afterEach(async () => {
  cleanup();
  setSuggestModeForTests(null);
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

/** Salt Road, with a suggestion on every chapter that has text (as a backup made with Suggest mode could hold). */
function bookWithSuggestions(): { book: Rec; revs: Map<string, unknown> } {
  const book = structuredClone(fixtures('real').find((x) => x.name === 'real/salt-road-standalone')!.book) as Rec;
  const revs = new Map<string, unknown>();
  for (const s of book.sections as Rec[]) {
    const text = typeof s.content === 'string' ? s.content : '';
    if (text.length < 12) continue;
    s.revisions = [
      { id: `sug_${String(s.id)}`, kind: 'replace', anchor: buildAnchor(text, 0, 5), original: text.slice(0, 5), proposed: 'HELD', createdAt: '2026-12-10T00:00:00.000Z' },
      { id: `sug_${String(s.id)}_i`, kind: 'insert', anchor: buildAnchor(text, 8, 8), original: '', proposed: 'INSERTED', createdAt: '2026-12-10T00:00:00.000Z' },
    ];
    revs.set(String(s.id), structuredClone(s.revisions));
  }
  return { book, revs };
}

async function open(book: Rec) {
  render(
    <LocaleProvider initial="en">
      <App />
    </LocaleProvider>,
  );
  await waitFor(() => expect(document.getElementById('btnOpenBackup')).not.toBeNull(), { timeout: 10_000 });
  const file = new File([JSON.stringify({ format: 'beuk-backup', version: 1, exportedAt: '2026-10-31T00:00:00.000Z', book })], 'a.beuk-backup.json', { type: 'application/json' });
  await act(async () => {
    fireEvent.change(document.querySelector('#btnOpenBackup + input')!, { target: { files: [file] } });
  });
  await waitFor(() => expect(document.querySelector('#manuscript .ms-editor')).not.toBeNull(), { timeout: 20_000 });
  const host = document.getElementById('manuscript') as MsHost;
  const ydoc = desk.ydoc!;
  const text = () => host.beukText!.read().text;
  const key = sectionKeys(ydoc).find((k) => {
    const fr = bodyFragment(ydoc, k);
    return !!fr && fragmentText(fr) === text();
  })!;
  return { host, ed: host.beukEditor!, ydoc, text, sec: sectionByKey(ydoc, key)! as unknown as Y.Map<unknown> };
}
const plainBook = () => structuredClone(fixtures('real').find((x) => x.name === 'real/salt-road-standalone')!.book) as Rec;
const press = (init: KeyboardEventInit) =>
  act(async () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
  });

describe('Suggest mode, the switch as built', () => {
  it('is on: the desk has its button, and the shortcut turns it on', async () => {
    expect(SUGGEST_MODE_AVAILABLE).toBe(true);
    await open(plainBook());
    expect(document.getElementById('btnSuggestMode')).not.toBeNull();
    expect(getEditorialUi().mode).toBe('write'); // a book opens in Write
    await press({ key: 'X', code: 'KeyX', ctrlKey: true, altKey: true, shiftKey: true });
    expect(getEditorialUi().mode).toBe('suggest');
  }, 30_000);

  it('a book that holds suggestions in the first, offset form lists them with their words, as detached: none can be accepted, and the chapter keeps its words', async () => {
    const s = await open(bookWithSuggestions().book);
    const before = s.text();
    await act(async () => setSplitOpen(true, 'revisions'));
    await waitFor(() => expect(document.querySelectorAll('.rev-card-sug').length).toBe(2));
    expect(document.getElementById('splitRevisions')!.textContent).toContain('HELD');
    expect([...document.querySelectorAll<HTMLButtonElement>('[data-sug-accept]')].map((b) => b.disabled)).toEqual([true, true]);
    await act(async () => {
      fireEvent.click(document.getElementById('btnRevAcceptAll')!);
    });
    expect(s.text()).toBe(before);
    expect(readSectionRevisions(s.sec).length).toBe(2);
  }, 30_000);
});

describe('Suggest mode, the switch turned off', () => {
  beforeEach(() => setSuggestModeForTests(false));

  it('a rendered desk has no Suggest control: no toolbar button, no selection-bar control, no mode switch, and the shortcut and the state refuse it', async () => {
    const s = await open(plainBook());
    expect(document.getElementById('btnSuggestMode')).toBeNull();
    // the selection bar shows (Bold is there) without its Suggest control
    s.ed.view.coordsAtPos = () => ({ left: 220, right: 320, top: 240, bottom: 264 });
    await act(async () => {
      s.host.beukText!.select(0, 4);
    });
    await waitFor(() => expect(document.getElementById('selBtnBold')).not.toBeNull());
    expect(document.getElementById('selBtnSuggest')).toBeNull();
    // the shortcut, and every door of the state
    await press({ key: 'X', code: 'KeyX', ctrlKey: true, altKey: true, shiftKey: true });
    expect(getEditorialUi().mode).toBe('write');
    await act(async () => {
      setWriteMode('suggest');
      toggleWriteMode();
    });
    expect(getEditorialUi().mode).toBe('write');
    // the revision bar (shown once there is a comment) has no Write/Suggest switch and counts no suggestions
    await act(async () => {
      addSectionComment(s.ydoc, s.sec, { anchor: buildAnchor(s.text(), 0, 4), body: 'a note', category: 'general' });
    });
    await waitFor(() => expect(document.getElementById('revisionBar')).not.toBeNull());
    expect(document.querySelector('#revisionBar .rev-mode-seg')).toBeNull();
    expect(document.getElementById('revSummary')!.textContent).toBe('1 comment');
  }, 30_000);

  it('typing changes the words exactly as on main', async () => {
    const s = await open(plainBook());
    const before = s.text();
    // through ProseMirror's own text-input path (handleTextInput first, as the DOM observer does), at the caret
    await act(async () => {
      for (const ch of 'Wx') {
        const { from, to } = s.ed.state.selection;
        const handled = s.ed.view.someProp('handleTextInput', (f) => f(s.ed.view, from, to, ch, () => s.ed.state.tr.insertText(ch, from, to)));
        if (!handled) s.ed.view.dispatch(s.ed.state.tr.insertText(ch, from, to));
      }
    });
    expect(s.text().length).toBe(before.length + 2);
    expect(s.text()).toContain('Wx');
    expect(getEditorialUi().mode).toBe('write');
    expect(readSectionRevisions(s.sec)).toEqual([]);
  }, 30_000);

  it('a book that already holds suggestions opens, shows none of them and nothing that accepts them, and keeps them untouched', async () => {
    const { book, revs } = bookWithSuggestions();
    const s = await open(book);
    // nothing on the page
    expect(document.querySelectorAll('#manuscript .ms-rev-ins, #manuscript .ms-rev-del').length).toBe(0);
    // no bar (no open comments), no Accept anywhere; the side pane's first tab is the comments, with no suggestion card
    expect(document.getElementById('revisionBar')).toBeNull();
    await act(async () => setSplitOpen(true, 'revisions'));
    await waitFor(() => expect(document.getElementById('splitRefPane')).not.toBeNull());
    expect(document.querySelector('[data-split-tab="revisions"]')!.textContent).toBe('Comments');
    expect(document.querySelector('[data-split-tab="revisions"]')!.getAttribute('data-tip')).toBe('next.rev.tabCommentsTip');
    expect(document.querySelector('[data-rev-filter="suggestions"]')).toBeNull();
    expect(document.querySelectorAll('[data-sug-accept], [data-sug-reject], #btnRevAcceptAll, #btnRevRejectAll, .rev-card-sug').length).toBe(0);
    expect(document.getElementById('splitRevisions')!.textContent).toContain('No comments in this chapter yet.');
    // the writer works: a comment, some typing; the stored suggestions stay as they were, in every chapter
    await act(async () => {
      addSectionComment(s.ydoc, s.sec, { anchor: buildAnchor(s.text(), 0, 4), body: 'a note', category: 'general' });
      s.ed.view.dispatch(s.ed.state.tr.insertText('typed ', 1, 1));
    });
    const out = exportBook(s.ydoc) as { sections: Rec[] };
    let n = 0;
    for (const sec of out.sections) {
      if (!revs.has(String(sec.id))) continue;
      expect(sec.revisions).toEqual(revs.get(String(sec.id)));
      n++;
    }
    expect(n).toBeGreaterThan(3);
  }, 30_000);

  it('turned on again, the controls come back', async () => {
    setSuggestModeForTests(true);
    await open(plainBook());
    expect(document.getElementById('btnSuggestMode')).not.toBeNull();
    await press({ key: 'X', code: 'KeyX', ctrlKey: true, altKey: true, shiftKey: true });
    expect(getEditorialUi().mode).toBe('suggest');
  }, 30_000);
});
