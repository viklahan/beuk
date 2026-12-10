import 'fake-indexeddb/auto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import type * as Y from 'yjs';
import type { Editor } from '@tiptap/core';
import { bodyFragment, fragmentText, sectionByKey, sectionKeys } from '@book/editor/index.js';
import { App } from '../src/App';
import { resetSidePrefsCache } from '../src/book/sidePrefs';
import { desk } from '../src/environment/page';
import { LocaleProvider } from '../src/i18n/LocaleProvider';
import { addSectionComment, buildAnchor, setCommentResolved } from '../src/revision/model';
import { editorialDecoStats } from '../src/revision/plugin';
import { resetEditorialUi } from '../src/revision/state';
import { fixtures } from './fixtures';

/* The re-review's I-2 (2026-12-10): with open comments on a chapter, every keystroke rebuilt the comment highlights
   from scratch (each comment's anchor found again in the whole chapter's text). Now the highlights are built when the
   notes change (a comment added, resolved, focused) or the chapter arrives from Yjs (another tab, the book opening),
   and otherwise carried through each edit by ProseMirror's own mapping. */

type MsHost = HTMLElement & { beukEditor?: Editor; beukText?: { read: () => { text: string } } };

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

const highlights = () => [...document.querySelectorAll<HTMLElement>('#manuscript .ms-rev-comment')];

describe('comment highlights while typing', () => {
  it('20 open comments: 30 keystrokes rebuild them 0 times, and each still covers its words', async () => {
    const book = structuredClone(fixtures('real').find((x) => x.name === 'real/salt-road-standalone')!.book);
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
    const ed = host.beukEditor!;
    const ydoc = desk.ydoc!;
    const text = host.beukText!.read().text;
    const key = sectionKeys(ydoc).find((k) => {
      const fr = bodyFragment(ydoc, k);
      return !!fr && fragmentText(fr) === text;
    })!;
    const sec = sectionByKey(ydoc, key)! as unknown as Y.Map<unknown>;
    // 20 comments, each on a word of its own, spread through the chapter's prose (a picture's line is its alt text and
    // caption, which the editor shows as a picture, not as text a highlight can sit on)
    const lineOf = (i: number) => text.slice(text.lastIndexOf('\n', i - 1) + 1);
    const words = [...text.matchAll(/[A-Za-z]{5,}/g)].filter((w) => !lineOf(w.index!).startsWith('!['));
    expect(words.length).toBeGreaterThan(40);
    const picked = Array.from({ length: 20 }, (_, i) => words[Math.floor((i * words.length) / 20)]!);
    const ids: string[] = [];
    await act(async () => {
      for (const w of picked) ids.push(addSectionComment(ydoc, sec, { anchor: buildAnchor(text, w.index!, w.index! + w[0].length), body: 'n', category: 'general' }).id);
    });
    await waitFor(() => expect(highlights()).toHaveLength(20));
    expect(highlights().map((h) => h.textContent)).toEqual(picked.map((w) => w[0]));

    // type 30 characters at the start of the chapter (before every comment: every anchor moves)
    const b0 = editorialDecoStats.builds;
    await act(async () => {
      ed.commands.setTextSelection(1);
    });
    for (let i = 0; i < 30; i++) {
      await act(async () => {
        const { from } = ed.state.selection;
        ed.view.dispatch(ed.state.tr.insertText('w', from, from));
      });
    }
    expect(editorialDecoStats.builds - b0).toBe(0);
    expect(highlights().map((h) => h.textContent)).toEqual(picked.map((w) => w[0]));

    // the notes changing rebuilds them: one resolved, 19 left
    await act(async () => {
      setCommentResolved(ydoc, sec, ids[0]!, true);
    });
    await waitFor(() => expect(highlights()).toHaveLength(19));
    expect(editorialDecoStats.builds - b0).toBeGreaterThan(0);
    expect(highlights().map((h) => h.textContent)).toEqual(picked.slice(1).map((w) => w[0]));

    // an edit arriving through Yjs (another tab, an undo): y-prosemirror replaces the blocks it changed, which mapping
    // cannot carry a highlight through, so they are built again; every highlight still covers its words
    const b1 = editorialDecoStats.builds;
    const fr = bodyFragment(ydoc, key)!;
    // the paragraph holding the first open comment's word (picked[1]), so that block's highlight is one Yjs replaces
    const plainOf = (t: Y.XmlText) => (t.toDelta() as { insert?: unknown }[]).map((d) => (typeof d.insert === 'string' ? d.insert : '')).join('');
    const para = fr
      .toArray()
      .map((el) => (el as Y.XmlElement).get?.(0) as Y.XmlText | undefined)
      .find((t) => !!t && typeof t.toDelta === 'function' && plainOf(t).includes(picked[1]![0]))!;
    expect(para).toBeTruthy();
    await act(async () => {
      ydoc.transact(() => para.insert(0, 'Yz '));
    });
    await waitFor(() => expect(host.beukText!.read().text).toContain('Yz '));
    expect(highlights().map((h) => h.textContent)).toEqual(picked.slice(1).map((w) => w[0]));
    expect(editorialDecoStats.builds - b1).toBeGreaterThan(0);
  }, 60_000);
});
