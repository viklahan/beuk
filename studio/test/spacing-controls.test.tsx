import 'fake-indexeddb/auto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import * as Y from 'yjs';
import type { Editor } from '@tiptap/core';
import { exportBook, importBook, META } from '../../src/book/editor/index';
import { App } from '../src/App';
import { resetSidePrefsCache } from '../src/book/sidePrefs';
import { KerningButton, resetBookSpacing, setBookKerning, setBookTitleTracking } from '../src/editor/KerningControl';
import { LocaleProvider } from '../src/i18n/LocaleProvider';
import { ToastProvider } from '../src/shell/Toasts';
import { resetEditorialUi } from '../src/revision/state';
import { fixtures } from './fixtures';

/* Spacing controls (V, 2026-12-12): the selection bar's letter-spacing button follows the same Project Settings box
   as the toolbar's (meta.kerningToolbar), except where the selection already carries spacing (so it can be cleared);
   the toolbar button is called Spacing, the bar's button draws A↔V; and the popover's Reset to default puts back ONLY
   theme.kerning and theme.titleTracking. */

type MsHost = HTMLElement & {
  beukEditor?: Editor;
  beukText?: { read: () => { text: string; start: number; end: number }; select: (s: number, e: number) => unknown };
};
type Rec = Record<string, unknown>;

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

const backupFile = (book: unknown) =>
  new File([JSON.stringify({ format: 'beuk-backup', version: 1, exportedAt: '2026-10-31T00:00:00.000Z', book })], 'a.beuk-backup.json', { type: 'application/json' });
const fixture = (): Rec => structuredClone(fixtures('real').find((x) => x.name === 'real/salt-road-standalone')!.book) as Rec;

async function openStudio(box: boolean): Promise<MsHost> {
  const book = fixture();
  if (box) book.meta = { ...((book.meta as Rec | undefined) ?? {}), kerningToolbar: true };
  render(
    <LocaleProvider initial="en">
      <App />
    </LocaleProvider>,
  );
  await waitFor(() => expect(document.getElementById('btnOpenBackup')).not.toBeNull(), { timeout: 10_000 });
  await act(async () => {
    fireEvent.change(document.querySelector('#btnOpenBackup + input')!, { target: { files: [backupFile(book)] } });
  });
  await waitFor(() => expect(document.querySelector('#manuscript .ms-editor')).not.toBeNull(), { timeout: 20_000 });
  const host = document.getElementById('manuscript') as MsHost;
  host.beukEditor!.view.coordsAtPos = () => ({ left: 220, right: 320, top: 240, bottom: 264 });
  return host;
}

/** Select the n-th plain word (letters only, 3+) of the chapter. */
async function selectWord(host: MsHost, n: number): Promise<{ s: number; e: number; word: string; text: string }> {
  const text = host.beukText!.read().text;
  const m = [...text.matchAll(/[A-Za-z]{3,}/g)][n]!;
  const s = m.index!, e = s + m[0].length;
  await act(async () => {
    host.beukText!.select(s, e);
  });
  await waitFor(() => expect(document.getElementById('selectionToolbar')).not.toBeNull());
  return { s, e, word: m[0], text };
}

async function setBox(on: boolean): Promise<void> {
  await act(async () => {
    fireEvent.click(document.getElementById('btnSettings2')!);
  });
  const cb = await waitFor(() => {
    const el = document.getElementById('setKerningToolbar') as HTMLInputElement | null;
    expect(el).not.toBeNull();
    return el!;
  });
  if (cb.checked !== on)
    await act(async () => {
      fireEvent.click(cb);
    });
  await act(async () => {
    fireEvent.click(document.getElementById('btnSaveSettings')!);
  });
  await waitFor(() => expect(document.getElementById('btnSaveSettings')).toBeNull());
}

describe("the selection bar's letter-spacing button follows the Project Settings box", () => {
  it('box off, no spacing in the selection: the button is not there', async () => {
    const host = await openStudio(false);
    await selectWord(host, 0);
    expect(document.getElementById('selBtnSpacing')).toBeNull();
  }, 60_000);

  it('box on: the button is there, aria-label "Letter spacing", drawn A↔V', async () => {
    const host = await openStudio(true);
    await selectWord(host, 0);
    const btn = await waitFor(() => {
      const el = document.getElementById('selBtnSpacing');
      expect(el).not.toBeNull();
      return el!;
    });
    expect(btn.getAttribute('aria-label')).toBe('Letter spacing');
    expect(btn.textContent!.trim()).toBe('A↔V');
  }, 60_000);

  it('box off but the selection already carries spacing: the button is there (to clear it), and the spacing is kept', async () => {
    const host = await openStudio(true);
    const { word, text, s, e } = await selectWord(host, 0);
    await act(async () => {
      fireEvent.click(document.getElementById('selBtnSpacing')!);
    });
    await act(async () => {
      fireEvent.click(document.querySelector('#selTrkMenu [data-trk-step="wide"]')!);
    });
    const spaced = text.slice(0, s) + '{trk:wide|' + word + '}' + text.slice(e);
    expect(host.beukText!.read().text).toBe(spaced);
    await setBox(false);
    expect(document.getElementById('btnKerning')).toBeNull(); // the toolbar's button is gone with the box
    expect(host.beukText!.read().text).toBe(spaced); // the writer's formatting stays
    // the spaced word: the button is shown, and Clear works
    await act(async () => {
      // by the editor's own positions (the first paragraph opens at 1): beukText reads the span back with its braces, so its offsets move
      host.beukEditor!.commands.setTextSelection({ from: s + 1, to: e + 1 });
    });
    await waitFor(() => expect(document.getElementById('selBtnSpacing')).not.toBeNull());
    await act(async () => {
      fireEvent.click(document.getElementById('selBtnSpacing')!);
    });
    await act(async () => {
      fireEvent.click(document.querySelector<HTMLButtonElement>('#selTrkMenu [data-trk-clear]')!);
    });
    expect(host.beukText!.read().text).toBe(text);
    // another word, no spacing: the box is off, so no button
    await selectWord(host, 3);
    expect(document.getElementById('selBtnSpacing')).toBeNull();
  }, 90_000);
});

describe('the toolbar button is called Spacing', () => {
  it('its label is Spacing; its tooltip names kerning and the headings', async () => {
    const host = await openStudio(true);
    expect(host).toBeTruthy();
    const btn = await waitFor(() => {
      const el = document.getElementById('btnKerning');
      expect(el).not.toBeNull();
      return el!;
    });
    expect(btn.querySelector('.tl')!.textContent).toBe('Spacing');
    expect(btn.title).toBe('Spacing (kerning On) — book-wide kerning and chapter-heading spacing');
  }, 60_000);
});

describe('Reset to default in the popover', () => {
  const theme = (y: Y.Doc): Rec => exportBook(y).theme as Rec;
  function mount(themeIn: Rec) {
    const book = fixture();
    book.meta = { ...((book.meta as Rec | undefined) ?? {}), kerningToolbar: true };
    book.theme = { ...(book.theme as Rec), ...themeIn };
    delete (book as Rec).activePreset;
    // a chapter with spacing on chosen words in it
    const sec = (book.sections as Rec[]).find((x) => typeof x.content === 'string' && (x.content as string).trim() !== '')!;
    sec.content = (sec.content as string) + '\n\nA line with {trk:wide|spaced words} in it.';
    const y = new Y.Doc();
    importBook(book, y);
    render(
      <LocaleProvider initial="en">
        <ToastProvider>
          <KerningButton ydoc={y} />
        </ToastProvider>
      </LocaleProvider>,
    );
    fireEvent.click(document.getElementById('btnKerning')!);
    return y;
  }
  const reset = () => document.querySelector<HTMLButtonElement>('#knPop [data-kn-reset]')!;

  it('is disabled while both book-wide settings are at their defaults, and says "Reset to default"', () => {
    mount({});
    expect(reset().textContent).toBe('Reset to default');
    expect(reset().disabled).toBe(true);
  });

  it('puts theme.kerning and theme.titleTracking back (keys removed), touches no other theme key, and is one step', () => {
    const y = mount({ kerning: 'off', titleTracking: 'wide', titleScale: 'larger', bodyFont: 'Lora', lineHeight: 1.7 });
    const before = theme(y);
    expect(before).toMatchObject({ kerning: 'off', titleTracking: 'wide' });
    expect(reset().disabled).toBe(false);
    const um = new Y.UndoManager(y.getMap(META), { trackedOrigins: new Set(['kerning-toolbar']), captureTimeout: 0 });
    const origins: unknown[] = [];
    y.on('afterTransaction', (tr: Y.Transaction) => origins.push(tr.origin));
    act(() => {
      fireEvent.click(reset());
    });
    const after = theme(y);
    expect(Object.hasOwn(after, 'kerning')).toBe(false);
    expect(Object.hasOwn(after, 'titleTracking')).toBe(false);
    const { kerning: _k, titleTracking: _t, ...rest } = before;
    expect(after).toEqual(rest); // every other theme key exactly as it was, Fine-tune's titleScale included
    expect(origins).toEqual(['kerning-toolbar']); // one transaction
    expect(reset().disabled).toBe(true);
    um.undo();
    expect(theme(y)).toEqual(before); // one undo brings both back
    expect(um.undoStack.length).toBe(0);
  });

  it('either key alone is enough to enable it; a book with only one reset puts back only that one', () => {
    const y = mount({ titleTracking: 'tight' });
    expect(reset().disabled).toBe(false);
    act(() => {
      fireEvent.click(reset());
    });
    expect(Object.hasOwn(theme(y), 'titleTracking')).toBe(false);
    expect(Object.hasOwn(theme(y), 'kerning')).toBe(false);
  });

  it('leaves the {trk:} spacing in the text alone (it is not a theme key; the setters and Reset never read the chapters)', () => {
    const y = mount({ kerning: 'off' });
    const sections = () => JSON.stringify(exportBook(y).sections);
    const before = sections();
    expect(before).toContain('{trk:wide|spaced words}');
    act(() => {
      fireEvent.click(reset());
    });
    expect(sections()).toBe(before);
  });

  it('resetBookSpacing with nothing to reset writes nothing; the setters are unchanged', () => {
    const y = mount({});
    const origins: unknown[] = [];
    y.on('afterTransaction', (tr: Y.Transaction) => origins.push(tr.origin));
    resetBookSpacing(y);
    expect(origins).toEqual([]);
    setBookKerning(y, 'off');
    setBookTitleTracking(y, 'open');
    expect(origins).toEqual(['kerning-toolbar', 'kerning-toolbar']);
    expect(theme(y)).toMatchObject({ kerning: 'off', titleTracking: 'open' });
  });
});
