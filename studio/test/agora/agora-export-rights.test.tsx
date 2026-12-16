// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import en from '../../src/generated/packs/en.json';
import { App } from '../../src/App';
import { resetSidePrefsCache } from '../../src/book/sidePrefs';
import { LocaleProvider } from '../../src/i18n/LocaleProvider';
import { agoraLapsedNoteKey, isAgoraExportAllowed, resetAgoraState, setActiveAgoraBook, type AgoraBookDetails } from '../../src/agora/index';
import { ROLE_RIGHTS } from '../../../src/agora/types';

/* V 2026-12-16: "Limit export to owner and co-authors." In a circle, a reviewer or a viewer reads the book but does not
   take it away: the Export button and "Export a backup" say why and open nothing; the owner and co-authors export as
   before. (They can still read every word: this is the studio's door, not a lock on the text.) */

type Rec = Record<string, unknown>;
const E = en as Record<string, string>;
const WHY = () => E['agora.exportOwnersOnly']!;

const BOOK = (): Rec => ({
  meta: { title: 'Circle Book', author: 'A. Writer', language: 'en' },
  images: [],
  sections: [{ id: 's1', kind: 'body', type: 'chapter', number: '1', title: 'The First', content: 'Opening words stand here.' }],
});
const details = (role: AgoraBookDetails['role']): AgoraBookDetails => ({
  agoraBookId: 'ag-book-1',
  manuscriptId: 'ms-1',
  ownerId: 'user-owner',
  title: 'Circle Book',
  role,
  readOnly: role === 'viewer' || role === 'reviewer',
  readOnlyReason: role === 'viewer' ? 'viewer' : role === 'reviewer' ? 'reviewer' : null,
  readOnlyMessage: null,
  paid: true,
  accessState: 'subscribed',
  maxMembers: 25,
  members: [],
  invites: [],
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
const toasts = () => Array.from(document.querySelectorAll('#toasts .toast')).map((x) => x.textContent || '');
const exportOpen = () => !!document.getElementById('modalExport')?.classList.contains('open');

async function openStudio() {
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
  await settle();
}

describe('export in a circle: the owner and co-authors only', () => {
  it('the rule: no circle book open, the owner or a co-author may export; a reviewer, a viewer or an editor may not', () => {
    expect(isAgoraExportAllowed()).toBe(true);
    for (const [role, ok] of [['owner', true], ['co_author', true], ['reviewer', false], ['viewer', false], ['editor', false]] as const) {
      setActiveAgoraBook(details(role));
      expect(isAgoraExportAllowed(), role).toBe(ok);
    }
    // the server's role table says the same (src/agora/types.ts): a role given or denied export there fails here
    for (const role of Object.keys(ROLE_RIGHTS) as (keyof typeof ROLE_RIGHTS)[]) {
      setActiveAgoraBook(details(role));
      expect(isAgoraExportAllowed(), `${role} vs ROLE_RIGHTS`).toBe(ROLE_RIGHTS[role].has('export'));
    }
  });

  it('a paused plan: only an owner or a co-author is told exporting stays open; a reviewer or a viewer is not', () => {
    const paused = (role: AgoraBookDetails['role']) => ({ ...details(role), readOnly: true, readOnlyReason: 'plan_lapsed' as const });
    expect(agoraLapsedNoteKey(paused('owner'))).toBe('agora.lapsedReadOnly');
    expect(agoraLapsedNoteKey(paused('co_author'))).toBe('agora.lapsedReadOnly');
    for (const role of ['reviewer', 'viewer', 'editor'] as const) expect(agoraLapsedNoteKey(paused(role))).toBe('agora.lapsedNoExport');
    expect(E['agora.lapsedReadOnly']).toMatch(/export/i);
    expect(E['agora.lapsedNoExport']).toBeTruthy();
    expect(E['agora.lapsedNoExport']).not.toMatch(/export/i);
  });
  it('a viewer: Export says why on the button and when pressed, and opens nothing; Export a backup downloads nothing', async () => {
    await openStudio();
    const made = vi.spyOn(URL, 'createObjectURL');
    await act(async () => setActiveAgoraBook(details('viewer')));
    const ex = document.getElementById('btnExport')!;
    await waitFor(() => expect(ex.title).toBe(WHY()));
    expect(ex.getAttribute('aria-disabled')).toBe('true');
    await act(async () => { fireEvent.click(ex); });
    await settle(20);
    expect(exportOpen()).toBe(false);
    expect(toasts().some((x) => x.includes(WHY()))).toBe(true);

    const before = toasts().filter((x) => x.includes(WHY())).length;
    await act(async () => { fireEvent.click(document.getElementById('btnLocalBackup')!); });
    await settle(20);
    expect(made).not.toHaveBeenCalled();
    expect(toasts().filter((x) => x.includes(WHY())).length).toBeGreaterThan(before);
  }, 60_000);

  it('a co-author exports as before', async () => {
    await openStudio();
    await act(async () => setActiveAgoraBook(details('co_author')));
    const ex = document.getElementById('btnExport')!;
    expect(ex.getAttribute('aria-disabled')).toBeNull();
    expect(ex.title).not.toBe(WHY());
    await act(async () => { fireEvent.click(ex); });
    await waitFor(() => expect(exportOpen()).toBe(true));
  }, 60_000);
});
