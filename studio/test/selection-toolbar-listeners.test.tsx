import 'fake-indexeddb/auto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import type { Editor } from '@tiptap/core';
import { App } from '../src/App';
import { resetSidePrefsCache } from '../src/book/sidePrefs';
import { LocaleProvider } from '../src/i18n/LocaleProvider';
import { resetEditorialUi } from '../src/revision/state';
import { fixtures } from './fixtures';

/* CI on PR #235 (2026-12-10): insights.test's "the room leaves nothing behind" counted a window resize listener the
   floating selection toolbar (src/editor/SelectionToolbar.tsx) had added with nothing selected. The toolbar held its
   window listeners (pointerdown, pointerup, keydown, resize, scroll) whenever the desk had an editor, selection or no
   selection. Now it holds them only while words are selected (the bar shown, or scrolled out of view and waiting to
   come back); a press on the page holds a one-shot pointerup for that press only. */

type MsHost = HTMLElement & {
  beukEditor?: Editor;
  beukText?: { select: (s: number, e: number) => unknown };
};

const TYPES = ['pointerdown', 'pointerup', 'keydown', 'resize', 'scroll'];
/** The window listeners the toolbar holds right now (by the stack that added them), one per listener and type. */
let live: { fn: EventListenerOrEventListenerObject; type: string }[];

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
  live = [];
  const add = window.addEventListener.bind(window);
  const rem = window.removeEventListener.bind(window);
  vi.spyOn(window, 'addEventListener').mockImplementation((type: string, fn: EventListenerOrEventListenerObject, o?: boolean | AddEventListenerOptions) => {
    if (TYPES.includes(type) && (new Error().stack ?? '').includes('SelectionToolbar')) live.push({ fn, type });
    return add(type, fn, o);
  });
  vi.spyOn(window, 'removeEventListener').mockImplementation((type: string, fn: EventListenerOrEventListenerObject, o?: boolean | EventListenerOptions) => {
    const i = live.findIndex((l) => l.fn === fn && l.type === type);
    if (i >= 0) live.splice(i, 1);
    return rem(type, fn, o);
  });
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

const held = () => live.map((l) => l.type).sort();

describe('the floating selection toolbar and the window', () => {
  it('with nothing selected it holds no window listener; selecting words attaches them; collapsing the selection removes them all', async () => {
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
    host.beukEditor!.view.coordsAtPos = () => ({ left: 220, right: 320, top: 240, bottom: 264 });
    await act(async () => {
      host.beukText!.select(0, 0);
    });
    // a collapsed caret on a mounted desk: the toolbar holds nothing on the window
    expect(held()).toEqual([]);

    await act(async () => {
      host.beukText!.select(0, 4);
    });
    await waitFor(() => expect(document.getElementById('selectionToolbar')).not.toBeNull());
    expect(held()).toEqual(['keydown', 'pointerdown', 'resize', 'scroll']);

    await act(async () => {
      host.beukText!.select(2, 2);
    });
    await waitFor(() => expect(document.getElementById('selectionToolbar')).toBeNull());
    expect(held()).toEqual([]);
  }, 60_000);

  it('a press on the page hides the bar and its release brings it back (a one-shot pointerup); scrolled out of view it hides, scrolled back it shows; an outside press hides it', async () => {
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
    let box = { left: 220, right: 320, top: 240, bottom: 264 };
    host.beukEditor!.view.coordsAtPos = () => box;
    const bar = () => document.getElementById('selectionToolbar');
    await act(async () => {
      host.beukText!.select(0, 4);
    });
    await waitFor(() => expect(bar()).not.toBeNull());

    // a press on the page: hidden while it lasts, a pointerup held for it alone, shown again on release
    const page = host.querySelector('.ms-editor')!;
    await act(async () => {
      fireEvent.pointerDown(page);
    });
    expect(bar()).toBeNull();
    expect(held()).toEqual(['keydown', 'pointerdown', 'pointerup', 'resize', 'scroll']);
    await act(async () => {
      fireEvent.pointerUp(window);
    });
    await waitFor(() => expect(bar()).not.toBeNull());
    expect(held()).toEqual(['keydown', 'pointerdown', 'resize', 'scroll']);

    // scrolled out of view: hidden, the listeners kept; scrolled back: shown
    box = { left: 220, right: 320, top: -200, bottom: -176 };
    await act(async () => {
      fireEvent.scroll(window);
    });
    expect(bar()).toBeNull();
    expect(held()).toEqual(['keydown', 'pointerdown', 'resize', 'scroll']);
    box = { left: 220, right: 320, top: 240, bottom: 264 };
    await act(async () => {
      fireEvent.scroll(window);
    });
    await waitFor(() => expect(bar()).not.toBeNull());

    // a press outside the page and the bar hides it
    await act(async () => {
      fireEvent.pointerDown(document.body);
    });
    expect(bar()).toBeNull();
  }, 60_000);
});
