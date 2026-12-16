// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import type { Editor } from '@tiptap/core';
import * as Y from 'yjs';
import { bodyKeyOf, readNoteField, sectionByKey, sectionKeys, writeNoteField } from '../../../src/book/editor/index.js';
import en from '../../src/generated/packs/en.json';
import { App } from '../../src/App';
import { resetSidePrefsCache } from '../../src/book/sidePrefs';
import { LocaleProvider } from '../../src/i18n/LocaleProvider';
import { getAgoraState, resetAgoraState, setActiveAgoraBook, setAgoraFetch, type AgoraBookDetails } from '../../src/agora/index';
import { openCommentsByChapter } from '../../src/agora/ExportCheckDialog';
import { FeedbackPanel, type FeedbackEntry } from '../../src/agora/FeedbackPanel';

/* AgoraHost decides for itself whether the open book is a circle book (it matches the desk book against the server's
   list and fetches the details); here the circle book is set directly, so the host is replaced by the one part of it
   this test needs: the Feedback panel it hosts (src/agora/AgoraHost.tsx renders <FeedbackPanel>). */
vi.mock('../../src/agora/AgoraHost', async (orig) => ({
  ...(await orig<typeof import('../../src/agora/AgoraHost')>()),
  AgoraHost: () => <FeedbackPanel currentUserId="user-owner" />,
}));

/* Agora Part 3 (design approved by V 2026-12-16, "warn and confirm"): exporting a circle book with comments still open
   first lists them by chapter. The owner chooses Resolve first (the default) or Export anyway; a co-author has Resolve
   first only, and a line that the owner can export anyway. No open comment: Export opens as ever. */

type Rec = Record<string, unknown>;
const E = en as Record<string, string>;
const BOOK = (): Rec => ({
  meta: { title: 'Circle Book', author: 'A. Writer', language: 'en' },
  images: [],
  sections: [
    { id: 's1', kind: 'body', type: 'chapter', number: '1', title: 'The First', content: 'Opening words stand here.' },
    { id: 's2', kind: 'body', type: 'chapter', number: '2', title: 'The Second', content: 'More words follow.' },
  ],
});
const details = (role: AgoraBookDetails['role']): AgoraBookDetails => ({
  agoraBookId: 'ag-book-1', manuscriptId: 'ms-1', ownerId: 'user-owner', title: 'Circle Book', role,
  readOnly: false, readOnlyReason: null, readOnlyMessage: null, paid: true, accessState: 'subscribed', maxMembers: 25,
  members: [], invites: [],
});
const note = (id: string, body: string, resolved = false): Rec => ({
  id, body, category: 'general', anchor: { quote: '', before: '', after: '', offset: 0 }, replies: [], resolved,
  createdAt: '2026-12-16T00:00:00Z', updatedAt: '2026-12-16T00:00:00Z',
});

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
  resetAgoraState();
});
afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  resetAgoraState();
  setAgoraFetch(null);
  localStorage.clear();
  for (const d of await indexedDB.databases()) {
    if (!d.name) continue;
    await new Promise<void>((res) => {
      const r = indexedDB.deleteDatabase(d.name!);
      r.onsuccess = r.onerror = r.onblocked = () => res();
    });
  }
});

const settle = (ms = 0) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const backupFile = (book: unknown) => new File([JSON.stringify({ format: 'beuk-backup', version: 1, exportedAt: '2026-12-16T00:00:00.000Z', book })], 'a.beuk-backup.json', { type: 'application/json' });
const editor = () => (document.getElementById('manuscript') as HTMLElement & { beukEditor?: Editor }).beukEditor;
function spine(): Y.Doc {
  const collab = editor()!.extensionManager.extensions.find((x) => x.name === 'collaboration')!;
  return bodyKeyOf((collab.options as { fragment: Y.XmlFragment }).fragment.doc!)!.spine;
}
const exportOpen = () => !!document.getElementById('modalExport')?.classList.contains('open');
const check = () => document.getElementById('modalAgoraExportCheck');

/** The studio with a two-chapter book, open as a circle book in `role`, chapter 2 carrying `comments`. */
async function openCircle(role: AgoraBookDetails['role'], comments: Rec[]) {
  render(
    <LocaleProvider initial="en">
      <App />
    </LocaleProvider>,
  );
  await waitFor(() => expect(document.getElementById('btnOpenBackup')).not.toBeNull(), { timeout: 10_000 });
  await act(async () => {
    fireEvent.change(document.querySelector('#btnOpenBackup + input')!, { target: { files: [backupFile(BOOK())] } });
  });
  await waitFor(() => expect(document.querySelector('#manuscript .ms-editor')).not.toBeNull(), { timeout: 20_000 });
  await waitFor(() => expect(document.getElementById('btnExport')?.getAttribute('aria-disabled')).toBeNull(), { timeout: 20_000 });
  const y = spine();
  const sec = sectionByKey(y, sectionKeys(y)[1]!) as Y.Map<unknown>;
  await act(async () => { writeNoteField(y, sec, 'comments', readNoteField(sec, 'comments'), comments); });
  await act(async () => setActiveAgoraBook(details(role)));
  await settle();
}
const pressExport = () => act(async () => { fireEvent.click(document.getElementById('btnExport')!); });

describe('agora.part3.exportCheck', () => {
  it('open comments by chapter, in book order, each with the start of its words; resolved ones are not listed', () => {
    const e = (key: string, idx: number, title: string, id: string, body: string, resolved = false): FeedbackEntry =>
      ({ sectionKey: key, sectionIndex: idx, sectionTitle: title, comment: note(id, body, resolved) as unknown as FeedbackEntry['comment'] });
    const long = 'w'.repeat(200);
    const groups = openCommentsByChapter([e('k1', 0, 'One', 'a', 'Fix the tide.'), e('k2', 1, 'Two', 'b', long), e('k2', 1, 'Two', 'c', 'done', true), e('k1', 0, 'One', 'd', 'Also here.')]);
    expect(groups.map((g) => [g.sectionTitle, g.comments.map((c) => c.id)])).toEqual([['One', ['a', 'd']], ['Two', ['b']]]);
    expect(groups[1]!.comments[0]!.excerpt.length).toBeLessThanOrEqual(81);
    expect(openCommentsByChapter([e('k1', 0, 'One', 'c', 'done', true)])).toEqual([]);
  });

  it('the owner: Export lists the open comment; Export anyway opens Export; nothing opened before that', async () => {
    await openCircle('owner', [note('c1', 'The tide times disagree with chapter one.')]);
    await pressExport();
    await waitFor(() => expect(check()).not.toBeNull());
    expect(exportOpen()).toBe(false);
    expect(check()!.textContent).toContain(E['agora.exportCheckTitle']);
    expect(check()!.textContent).toContain('The Second');
    expect(check()!.textContent).toContain('The tide times disagree with chapter one.');
    await waitFor(() => expect(document.activeElement?.id, 'Resolve first is the default').toBe('btnAgoraExportResolve'));
    await act(async () => { fireEvent.click(document.getElementById('btnAgoraExportAnyway')!); });
    await waitFor(() => expect(exportOpen()).toBe(true));
    expect(check()).toBeNull();
  }, 60_000);

  it('Resolve first closes the warning and opens Feedback on the whole book at the first open comment', async () => {
    await openCircle('owner', [note('c1', 'First open one.'), note('c2', 'Second open one.')]);
    await pressExport();
    await waitFor(() => expect(check()).not.toBeNull());
    await act(async () => { fireEvent.click(document.getElementById('btnAgoraExportResolve')!); });
    await settle(20);
    expect(check()).toBeNull();
    expect(exportOpen()).toBe(false);
    expect(getAgoraState().feedbackOpen).toBe(true);
    expect(getAgoraState().feedbackTab).toBe('book');
  }, 60_000);

  it('a co-author has Resolve first only, and is told the owner can export anyway', async () => {
    await openCircle('co_author', [note('c1', 'Still open.')]);
    await pressExport();
    await waitFor(() => expect(check()).not.toBeNull());
    expect(document.getElementById('btnAgoraExportAnyway')).toBeNull();
    expect(check()!.textContent).toContain(E['agora.exportCheckOwnerOnly']);
  }, 60_000);

  // Review I-1: the warning closes when nothing is left open, and does not come back unasked with the next comment
  it('every listed comment resolved while the warning is up: it goes; a new comment later does not bring it back', async () => {
    await openCircle('owner', [note('c1', 'Soon resolved elsewhere.')]);
    await pressExport();
    await waitFor(() => expect(check()).not.toBeNull());
    const y = spine();
    const sec = sectionByKey(y, sectionKeys(y)[1]!) as Y.Map<unknown>;
    await act(async () => { writeNoteField(y, sec, 'comments', readNoteField(sec, 'comments'), [note('c1', 'Soon resolved elsewhere.', true)]); });
    await waitFor(() => expect(check()).toBeNull());
    await act(async () => { writeNoteField(y, sec, 'comments', readNoteField(sec, 'comments'), [note('c1', 'Soon resolved elsewhere.', true), note('c2', 'A new one.')]); });
    await settle(50);
    expect(check(), 'no Export was pressed since').toBeNull();
    expect(exportOpen()).toBe(false);
  }, 60_000);

  it('every comment resolved: Export opens as ever', async () => {
    await openCircle('owner', [note('c1', 'Done with.', true)]);
    await pressExport();
    await waitFor(() => expect(exportOpen()).toBe(true));
    expect(check()).toBeNull();
  }, 60_000);
});
