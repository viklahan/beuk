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
import { previewMounted, previewSafety } from '../src/preview/preview';
import { addCommentReply, addSectionComment, buildAnchor, deleteSectionComment, readSectionRevisions, setCommentResolved } from '../src/revision/model';
import { resetEditorialUi, setSuggestModeForTests, setWriteMode } from '../src/revision/state';
import { styleEnter, styleStats } from '../src/style/session';
import { fixtures } from './fixtures';

/* Review I1, the part that ships (2026-12-10): a comment never changes the book's output, so writing one (add, reply,
   resolve, delete) must not rebuild the Style session nor redraw the preview. Measured with the review's own counters:
   styleStats.builds / .patches (the session) and previewSafety.reads (each preview draw reads the book once). Before,
   every note write was a spine transaction on a section's own fields: the session was marked for a FULL rebuild and
   observeSections drew the preview at once. */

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
  localStorage.clear();
  resetSidePrefsCache();
  resetEditorialUi();
});
afterEach(async () => {
  setSuggestModeForTests(null);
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
const settle = (ms = 400) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

async function open() {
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
  const text = () => host.beukText!.read().text;
  const ydoc = desk.ydoc!;
  const key = sectionKeys(ydoc).find((k) => {
    const fr = bodyFragment(ydoc, k);
    return !!fr && fragmentText(fr) === text();
  })!;
  return { ed: host.beukEditor!, text, ydoc, sec: sectionByKey(ydoc, key)! as unknown as Y.Map<unknown> };
}

describe('a comment write rebuilds nothing and redraws nothing (review I1)', () => {
  it('add, reply, resolve and delete: 0 Style-session builds, 0 patches, 0 preview reads; typing after still patches', async () => {
    const s = await open();
    await settle(800);
    expect(previewMounted()).toBe(true);
    const snap = () => ({ builds: styleStats.builds, patches: styleStats.patches, reads: previewSafety.reads });
    const t0 = snap();
    const text = s.text();
    await act(async () => {
      for (let i = 0; i < 5; i++) {
        const c = addSectionComment(s.ydoc, s.sec, { anchor: buildAnchor(text, i * 4, i * 4 + 3), body: 'note ' + i, category: 'general' });
        addCommentReply(s.ydoc, s.sec, c.id, 'reply ' + i);
        setCommentResolved(s.ydoc, s.sec, c.id, true);
        if (i % 2) deleteSectionComment(s.ydoc, s.sec, c.id);
      }
    });
    await settle(600);
    const t1 = snap();
    expect({ builds: t1.builds - t0.builds, patches: t1.patches - t0.patches, reads: t1.reads - t0.reads }).toEqual({ builds: 0, patches: 0, reads: 0 });
    // the session was not marked for a full rebuild: the next keystroke is a patch of that one chapter, as on main
    await act(async () => {
      const { from } = s.ed.state.selection;
      s.ed.view.dispatch(s.ed.state.tr.insertText('w', from, from));
    });
    await settle(600);
    const t2 = snap();
    expect(t2.builds - t1.builds).toBe(0);
    expect(t2.reads - t1.reads).toBe(1);
  });
});

describe('typing in Suggest mode rebuilds nothing and redraws nothing (BEUK:suggest, step 4)', () => {
  it('ten keystrokes recorded as a suggestion: 0 Style-session builds, 0 patches, 0 preview reads; the stored chapter unchanged', async () => {
    setSuggestModeForTests(true);
    const s = await open();
    await settle(800);
    expect(previewMounted()).toBe(true);
    // the Style tab, opened once, then back to the words: the session (the preview built it already) watches the book
    await act(async () => void fireEvent.click(document.getElementById('tabBtnType')!));
    await settle(800);
    expect(styleStats.builds, 'the session is built').toBeGreaterThan(0);
    await act(async () => void fireEvent.click(document.getElementById('tabBtnContent')!));
    await settle(400);
    act(() => setWriteMode('suggest'));
    await settle(200);
    const stored = s.text();
    const snap = () => ({ builds: styleStats.builds, patches: styleStats.patches, reads: previewSafety.reads });
    const t0 = snap();
    for (let i = 0; i < 10; i++) {
      await act(async () => {
        const { from } = s.ed.state.selection;
        s.ed.view.dispatch(s.ed.state.tr.insertText('w', from, from));
      });
    }
    await settle(600);
    const t1 = snap();
    expect(s.text()).toBe(stored);
    expect(readSectionRevisions(s.sec)).toHaveLength(1);
    expect({ builds: t1.builds - t0.builds, patches: t1.patches - t0.patches, reads: t1.reads - t0.reads }).toEqual({ builds: 0, patches: 0, reads: 0 });
    // the session's next read (the Style tab, the preview, an export) finds the book unchanged: no rebuild, no patch.
    // Review fix pass: the counts above stay 0 even without the session's own guard (notesOnly), since nothing reads
    // the session meanwhile; this read is where a missing guard shows (a full rebuild)
    act(() => void styleEnter());
    const t2 = snap();
    expect({ builds: t2.builds - t1.builds, patches: t2.patches - t1.patches }).toEqual({ builds: 0, patches: 0 });
  });
});
