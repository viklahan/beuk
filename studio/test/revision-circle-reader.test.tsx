import 'fake-indexeddb/auto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import type * as Y from 'yjs';
import type { Editor } from '@tiptap/core';
import { sectionByKey, sectionKeys } from '@book/editor/index.js';
import { App } from '../src/App';
import { resetAgoraState, setActiveAgoraBook, type AgoraBookDetails } from '../src/agora/index';
import { resetSidePrefsCache } from '../src/book/sidePrefs';
import { desk } from '../src/environment/page';
import { LocaleProvider } from '../src/i18n/LocaleProvider';
import { acceptSuggestions } from '../src/revision/accept';
import { readRawRevisions, writeRawRevisions } from '../src/revision/model';
import { focusEditorialItem, getEditorialUi, resetEditorialUi, setSplitOpen, setSuggestModeForTests, setWriteMode, toggleWriteMode } from '../src/revision/state';

/* Suggest mode in a circle (2026-12-23): the server refuses every write of a viewer, a reviewer and a member whose plan
   lapsed. Accept, Reject and the first placing of a record all write, and a write made on such a member's device alone
   parts that copy from the book. So a circle's reader sees the suggestions and settles none; an owner and a co-author do. */

type Rec = Record<string, unknown>;
type MsHost = HTMLElement & { beukEditor?: Editor; beukText?: { read: () => { text: string } } };

beforeAll(() => {
  const rect = { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) };
  Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => rect as DOMRect;
  Element.prototype.scrollIntoView = () => undefined;
  document.elementFromPoint = () => null;
});
beforeEach(() => {
  setSuggestModeForTests(true);
  localStorage.clear();
  resetSidePrefsCache();
  resetEditorialUi();
  resetAgoraState();
});
afterEach(async () => {
  cleanup();
  setSuggestModeForTests(null);
  resetEditorialUi();
  resetAgoraState();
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

const TEXT = 'Opening words stand here.';
/** A stored suggestion waiting for its first placing: "words" -> "lines". */
const waiting = () => ({
  id: 'sug_1', author: 'other-device', createdAt: '2026-12-20T00:00:00.000Z', updatedAt: '2026-12-20T00:00:00.000Z', rev: 1, place: 'search',
  slice: { content: [{ type: 'text', text: 'lines' }] }, deleted: 'words', context: { before: 'Opening ', after: ' stand here.' }, occ: { n: 1 },
});
const BOOK = (): Rec => ({
  meta: { title: 'Circle Book', author: 'A. Writer', language: 'en' },
  images: [],
  sections: [{ id: 's1', kind: 'body', type: 'chapter', number: '1', title: 'The First', content: TEXT }],
});
const circle = (role: AgoraBookDetails['role'], lapsed = false): AgoraBookDetails => ({
  agoraBookId: 'ag-book-1', manuscriptId: 'ms-1', ownerId: 'user-owner', title: 'Circle Book', role,
  readOnly: lapsed || role === 'viewer' || role === 'reviewer',
  readOnlyReason: lapsed ? 'plan_lapsed' : role === 'viewer' ? 'viewer' : role === 'reviewer' ? 'reviewer' : null,
  readOnlyMessage: null, paid: !lapsed, accessState: 'subscribed', maxMembers: 25, members: [], invites: [],
});
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });

async function open(book: AgoraBookDetails) {
  render(
    <LocaleProvider initial="en">
      <App />
    </LocaleProvider>,
  );
  await waitFor(() => expect(document.getElementById('btnOpenBackup')).not.toBeNull(), { timeout: 10_000 });
  const file = new File([JSON.stringify({ format: 'beuk-backup', version: 1, exportedAt: '2026-12-16T00:00:00.000Z', book: BOOK() })], 'a.beuk-backup.json', { type: 'application/json' });
  await act(async () => {
    fireEvent.change(document.querySelector('#btnOpenBackup + input')!, { target: { files: [file] } });
  });
  await waitFor(() => expect(document.querySelector('#manuscript .ms-editor')).not.toBeNull(), { timeout: 20_000 });
  await act(async () => setActiveAgoraBook(book));
  await settle();
  const host = document.getElementById('manuscript') as MsHost;
  const ydoc = desk.ydoc!;
  const sec = sectionByKey(ydoc, sectionKeys(ydoc)[0]!)! as unknown as Y.Map<unknown>;
  // the suggestion comes in once the role is known, as another member's does
  await act(async () => writeRawRevisions(ydoc, sec, () => [waiting()]));
  await settle();
  return { ed: host.beukEditor!, ydoc, sec, text: () => host.beukText!.read().text };
}

describe("Suggest mode for a circle's reader", () => {
  for (const [name, book] of [['a viewer', circle('viewer')], ['a reviewer', circle('reviewer')], ['a co-author whose plan lapsed', circle('co_author', true)]] as const) {
    it(`${name} sees the suggestion and nothing that writes it`, async () => {
      const s = await open(book);
      expect(s.ed.isEditable).toBe(false);
      await waitFor(() => expect(document.getElementById('revSummary')?.textContent).toContain('1 suggestion'));
      const stored = JSON.stringify(readRawRevisions(s.sec));
      expect(stored).toContain('"search"'); // not placed from this tab
      await act(async () => focusEditorialItem('sug_1'));
      expect(document.querySelectorAll('#btnRevAcceptAll, #btnRevRejectAll, #revisionBar .rev-mode-seg, .rev-quick-actions').length).toBe(0);
      await act(async () => setSplitOpen(true, 'revisions'));
      await waitFor(() => expect(document.querySelectorAll('.rev-card-sug').length).toBe(1));
      expect(document.querySelectorAll('[data-sug-accept], [data-sug-reject]').length).toBe(0);
      await act(async () => {
        setWriteMode('suggest');
        toggleWriteMode();
      });
      expect(getEditorialUi().mode).toBe('write');
      expect(acceptSuggestions(s.ed, s.ydoc, s.sec, null)).toEqual({ accepted: 0, detached: 0 });
      expect(s.text()).toBe(TEXT);
      expect(JSON.stringify(readRawRevisions(s.sec))).toBe(stored);
    }, 30_000);
  }

  it('a co-author has every control, and Accept puts the words in', async () => {
    const s = await open(circle('co_author'));
    await waitFor(() => expect(document.getElementById('btnRevAcceptAll')).not.toBeNull());
    expect(document.querySelector('#revisionBar .rev-mode-seg')).not.toBeNull();
    expect(document.getElementById('btnRevRejectAll')).not.toBeNull();
    await act(async () => {
      fireEvent.click(document.getElementById('btnRevAcceptAll')!);
    });
    expect(s.text()).toBe('Opening lines stand here.');
    expect(readRawRevisions(s.sec)).toEqual([]);
  }, 30_000);
});
