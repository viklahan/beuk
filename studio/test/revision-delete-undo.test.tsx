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
import { addCommentReply, addSectionComment, buildAnchor, readSectionComments } from '../src/revision/model';
import { focusEditorialItem, resetEditorialUi, setSplitOpen } from '../src/revision/state';
import { fixtures } from './fixtures';

/* Review I2 (the part that ships): deleting a comment takes Beuk's delete-with-Undo pattern — a toast with Undo, as a
   chapter's delete has (chop.undo, CHOP_TOAST_MS) — and Undo puts the comment back as it was: the same id, body,
   replies, state and place among the chapter's comments. From the side pane and from the focused-comment card. */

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

async function open() {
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
  const ydoc = desk.ydoc!;
  const text = host.beukText!.read().text;
  const key = sectionKeys(ydoc).find((k) => {
    const fr = bodyFragment(ydoc, k);
    return !!fr && fragmentText(fr) === text;
  })!;
  const sec = sectionByKey(ydoc, key)! as unknown as Y.Map<unknown>;
  // three comments; the middle one with two replies and resolved, so "as it was" has something to keep
  await act(async () => {
    for (const [a, b, body] of [[0, 4, 'first'], [6, 10, 'middle'], [12, 16, 'last']] as const) {
      addSectionComment(ydoc, sec, { anchor: buildAnchor(text, a, b), body, category: 'general' });
    }
  });
  const mid = readSectionComments(sec)[1]!;
  await act(async () => {
    addCommentReply(ydoc, sec, mid.id, 'reply one');
    addCommentReply(ydoc, sec, mid.id, 'reply two');
  });
  return { ydoc, sec, mid: readSectionComments(sec)[1]! };
}

const toastWith = (text: string) => [...document.querySelectorAll('#toasts .toast')].find((el) => el.textContent?.includes(text)) ?? null;

async function deleteThenUndo(sec: Y.Map<unknown>, id: string, click: () => void) {
  const before = structuredClone(readSectionComments(sec));
  await act(async () => click());
  expect(readSectionComments(sec).map((c) => c.id)).toEqual(before.filter((c) => c.id !== id).map((c) => c.id));
  await waitFor(() => expect(toastWith('Comment deleted')).not.toBeNull());
  const undo = [...toastWith('Comment deleted')!.querySelectorAll('button.toast-action')].find((b) => b.textContent === 'Undo') as HTMLButtonElement;
  expect(undo).toBeTruthy();
  await act(async () => undo.click());
  expect(readSectionComments(sec)).toEqual(before);
}

describe('Delete comment, with Undo', () => {
  it('from the side pane: a toast with Undo, and Undo puts the comment back as it was', async () => {
    const s = await open();
    await act(async () => setSplitOpen(true, 'revisions'));
    await waitFor(() => expect(document.querySelector(`[data-cmt-delete="${s.mid.id}"]`)).not.toBeNull());
    await deleteThenUndo(s.sec, s.mid.id, () => fireEvent.click(document.querySelector(`[data-cmt-delete="${s.mid.id}"]`)!));
  }, 40_000);

  it('from the focused-comment card: the same', async () => {
    const s = await open();
    await act(async () => focusEditorialItem(s.mid.id));
    await waitFor(() => expect(document.getElementById('btnRevCmtDelete')).not.toBeNull());
    await deleteThenUndo(s.sec, s.mid.id, () => fireEvent.click(document.getElementById('btnRevCmtDelete')!));
  }, 40_000);

  it('Undo after the comment is back (another tab undid it) does not make a second copy', async () => {
    const s = await open();
    await act(async () => setSplitOpen(true, 'revisions'));
    await waitFor(() => expect(document.querySelector(`[data-cmt-delete="${s.mid.id}"]`)).not.toBeNull());
    const before = structuredClone(readSectionComments(s.sec));
    await act(async () => fireEvent.click(document.querySelector(`[data-cmt-delete="${s.mid.id}"]`)!));
    await waitFor(() => expect(toastWith('Comment deleted')).not.toBeNull());
    const undo = [...toastWith('Comment deleted')!.querySelectorAll('button.toast-action')].find((b) => b.textContent === 'Undo') as HTMLButtonElement;
    await act(async () => undo.click());
    await act(async () => undo.click());
    expect(readSectionComments(s.sec)).toEqual(before);
  }, 40_000);
});
