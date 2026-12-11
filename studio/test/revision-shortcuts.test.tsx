import 'fake-indexeddb/auto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import en from '../src/generated/packs/en.json';
import { App } from '../src/App';
import { resetSidePrefsCache } from '../src/book/sidePrefs';
import { LocaleProvider } from '../src/i18n/LocaleProvider';
import { getEditorialUi, resetEditorialUi, setSuggestModeForTests } from '../src/revision/state';
import { fixtures } from './fixtures';

/* The revision studio's shortcuts (fix pass, 2026-12-10):
   - Suggest mode is Ctrl+Alt+Shift+X (Cmd+Option+Shift+X on a Mac), the combination Google Docs uses for suggesting;
     Gemini's Ctrl+Shift+E is Firefox's Network Monitor. Comment stays Ctrl+Alt+M, the split view Ctrl+\.
   - No shortcut fires while AltGr is held: on a German or Polish keyboard AltGr is Ctrl+Alt to the browser, and
     AltGr+M (µ), AltGr+letters must type their characters.
   - The labels say Ctrl/Cmd, as the studio's other shortcut tooltips do (tool.boldTitle "Bold (Ctrl/Cmd+B)"). */

beforeAll(() => {
  const rect = { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) };
  Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => rect as DOMRect;
  Element.prototype.scrollIntoView = () => undefined;
  document.elementFromPoint = () => null;
});
beforeEach(() => {
  // Suggest mode is held back (state.ts SUGGEST_MODE_AVAILABLE, V 2026-12-10): its tests run with it turned on, so the
  // held code keeps being checked
  setSuggestModeForTests(true);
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

async function open() {
  const f = fixtures('real').find((x) => x.name === 'real/salt-road-standalone')!;
  const file = new File([JSON.stringify({ format: 'beuk-backup', version: 1, exportedAt: '2026-10-31T00:00:00.000Z', book: structuredClone(f.book) })], 'a.beuk-backup.json', { type: 'application/json' });
  render(
    <LocaleProvider initial="en">
      <App />
    </LocaleProvider>,
  );
  await waitFor(() => expect(document.getElementById('btnOpenBackup')).not.toBeNull(), { timeout: 10_000 });
  await act(async () => {
    fireEvent.change(document.querySelector('#btnOpenBackup + input')!, { target: { files: [file] } });
  });
  await waitFor(() => expect(document.querySelector('#manuscript .ms-editor')).not.toBeNull(), { timeout: 20_000 });
}

const press = async (init: KeyboardEventInit & { modifierAltGraph?: boolean }) => {
  await act(async () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
  });
};

describe("the revision studio's shortcuts", () => {
  it('Ctrl+Alt+Shift+X turns Suggest on and off; Ctrl+Shift+E (Firefox\'s Network Monitor) does nothing', async () => {
    await open();
    expect(getEditorialUi().mode).toBe('write');
    await press({ key: 'E', code: 'KeyE', ctrlKey: true, shiftKey: true });
    expect(getEditorialUi().mode).toBe('write');
    await press({ key: 'X', code: 'KeyX', ctrlKey: true, altKey: true, shiftKey: true });
    expect(getEditorialUi().mode).toBe('suggest');
    await press({ key: 'X', code: 'KeyX', ctrlKey: true, altKey: true, shiftKey: true });
    expect(getEditorialUi().mode).toBe('write');
  });

  it('nothing fires while AltGr is held: AltGr+M types µ, AltGr+Shift+X and AltGr+\\ type theirs', async () => {
    await open();
    await press({ key: 'µ', code: 'KeyM', ctrlKey: true, altKey: true, modifierAltGraph: true });
    expect(document.getElementById('revCommentComposer')).toBeNull();
    await press({ key: 'X', code: 'KeyX', ctrlKey: true, altKey: true, shiftKey: true, modifierAltGraph: true });
    expect(getEditorialUi().mode).toBe('write');
    await press({ key: '\\', code: 'Backslash', ctrlKey: true, altKey: true, modifierAltGraph: true });
    expect(getEditorialUi().splitOpen).toBe(false);
    // and without AltGr the same keys work
    await press({ key: 'm', code: 'KeyM', ctrlKey: true, altKey: true });
    await waitFor(() => expect(document.getElementById('revCommentComposer')).not.toBeNull());
  });

  // review M4 (2026-12-10): the shortcuts are the desk's, not every field's
  it('from a field (the comment box, a reply, any input) the shortcuts do nothing; from the chapter they work', async () => {
    await open();
    const at = async (el: HTMLElement, init: KeyboardEventInit) => {
      el.focus();
      await act(async () => {
        el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
      });
    };
    const field = document.createElement('textarea');
    document.body.appendChild(field);
    const input = document.createElement('input');
    document.body.appendChild(input);
    try {
      for (const el of [field, input]) {
        await at(el, { key: '\\', code: 'Backslash', ctrlKey: true });
        expect(getEditorialUi().splitOpen).toBe(false);
        await at(el, { key: 'm', code: 'KeyM', ctrlKey: true, altKey: true });
        expect(document.getElementById('revCommentComposer')).toBeNull();
        await at(el, { key: 'X', code: 'KeyX', ctrlKey: true, altKey: true, shiftKey: true });
        expect(getEditorialUi().mode).toBe('write');
      }
      const page = document.querySelector<HTMLElement>('#manuscript .ms-editor')!;
      await at(page, { key: '\\', code: 'Backslash', ctrlKey: true });
      expect(getEditorialUi().splitOpen).toBe(true);
      await at(page, { key: '\\', code: 'Backslash', ctrlKey: true });
      expect(getEditorialUi().splitOpen).toBe(false);
    } finally {
      field.remove();
      input.remove();
    }
  });

  it("the split is the \\ character, not the key's place: Ctrl+# on a German keyboard (code Backslash) does nothing", async () => {
    await open();
    await press({ key: '#', code: 'Backslash', ctrlKey: true });
    expect(getEditorialUi().splitOpen).toBe(false);
    await press({ key: '\\', code: 'Backslash', ctrlKey: true });
    expect(getEditorialUi().splitOpen).toBe(true);
  });

  it('the labels name each shortcut as the studio names its others: Ctrl/Cmd', () => {
    const p = en as Record<string, string>;
    expect(p['tool.boldTitle']).toContain('Ctrl/Cmd+B');
    expect(p['next.rev.suggestTitle']).toContain('(Ctrl/Cmd+Alt+Shift+X)');
    expect(p['next.rev.writeTitle']).toContain('(Ctrl/Cmd+Alt+Shift+X)');
    expect(p['next.rev.commentTitle']).toContain('(Ctrl/Cmd+Alt+M)');
    expect(p['next.rev.splitTitle']).toContain('(Ctrl/Cmd+\\)');
    for (const v of Object.entries(p).filter(([k]) => k.startsWith('next.rev.')).map(([, v]) => v)) expect(v).not.toMatch(/Ctrl\+Shift\+E|\(Ctrl\+/);
  });
});
