import 'fake-indexeddb/auto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import type * as Y from 'yjs';
import { bodyFragment, fragmentText, sectionByKey, sectionKeys, writeNoteField } from '@book/editor/index.js';
import { App } from '../src/App';
import { resetSidePrefsCache } from '../src/book/sidePrefs';
import { desk } from '../src/environment/page';
import { fmtNum } from '../src/history/HistoryDialog';
import { LocaleProvider } from '../src/i18n/LocaleProvider';
import { loadPack } from '../src/i18n/strings';
import { addSectionComment, buildAnchor, readSectionComments } from '../src/revision/model';
import { resetEditorialUi, setSplitOpen } from '../src/revision/state';
import { fixtures } from './fixtures';

/* Review M7: the revision studio's numbers in the interface's own digits (fmtNum), as its summary and toasts already
   were: the toolbar's count, the side pane's tab and filter counts, and "n min ago" / "n h ago". Marathi, whose
   numbers are Devanagari digits (३, not 3). */

type MsHost = HTMLElement & { beukText?: { read: () => { text: string } } };
const LANG = 'mr';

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

describe("the revision studio's numbers in the interface's digits", () => {
  it('the toolbar count, the tab and filter counts, minutes and hours ago', async () => {
    // the comparison can see a difference: Marathi's 3 is not "3"
    expect(fmtNum(3, LANG)).not.toBe('3');
    await loadPack(LANG);
    const book = structuredClone(fixtures('real').find((x) => x.name === 'real/salt-road-standalone')!.book);
    render(
      <LocaleProvider initial={LANG}>
        <App />
      </LocaleProvider>,
    );
    await waitFor(() => expect(document.getElementById('btnOpenBackup')).not.toBeNull(), { timeout: 10_000 });
    const file = new File([JSON.stringify({ format: 'beuk-backup', version: 1, exportedAt: '2026-10-31T00:00:00.000Z', book })], 'a.beuk-backup.json', { type: 'application/json' });
    await act(async () => {
      fireEvent.change(document.querySelector('#btnOpenBackup + input')!, { target: { files: [file] } });
    });
    await waitFor(() => expect(document.querySelector('#manuscript .ms-editor')).not.toBeNull(), { timeout: 20_000 });
    const ydoc = desk.ydoc!;
    const text = (document.getElementById('manuscript') as MsHost).beukText!.read().text;
    const key = sectionKeys(ydoc).find((k) => {
      const fr = bodyFragment(ydoc, k);
      return !!fr && fragmentText(fr) === text;
    })!;
    const sec = sectionByKey(ydoc, key)! as unknown as Y.Map<unknown>;
    // three comments: one 5 minutes old, one 3 hours old, one new
    await act(async () => {
      for (const [a, b] of [[0, 4], [6, 10], [12, 16]] as const) addSectionComment(ydoc, sec, { anchor: buildAnchor(text, a, b), body: 'n' + a, category: 'general' });
    });
    const before = readSectionComments(sec);
    const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
    await act(async () => {
      writeNoteField(ydoc, sec, 'comments', before, [
        { ...before[0]!, createdAt: ago(5) },
        { ...before[1]!, createdAt: ago(180) },
        before[2]!,
      ]);
    });
    const three = fmtNum(3, LANG);

    await waitFor(() => expect(document.querySelector('.rev-tb-cnt')?.textContent).toBe(three));
    await act(async () => setSplitOpen(true, 'revisions'));
    await waitFor(() => expect(document.querySelector('[data-split-tab="revisions"] .split-tab-cnt')).not.toBeNull());
    expect(document.querySelector('[data-split-tab="revisions"] .split-tab-cnt')!.textContent).toBe(three);
    expect(document.querySelector('[data-rev-filter="comments"]')!.textContent).toContain(`(${three})`);
    const meta = [...document.querySelectorAll('#splitRevisions .rev-meta-line')].map((x) => x.textContent ?? '').join(' | ');
    expect(meta).toContain(fmtNum(5, LANG));
    expect(meta).toContain(fmtNum(3, LANG));
    expect(meta).not.toMatch(/[0-9]/);
  }, 60_000);
});
