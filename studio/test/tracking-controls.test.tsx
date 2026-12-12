import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import type { Editor } from '@tiptap/core';
import { TRACKING_EM, TRACKING_STEPS } from '@book/editor/index.js';
import { App } from '../src/App';
import { resetSidePrefsCache } from '../src/book/sidePrefs';
import { HEADING_TRACKINGS } from '../src/editor/KerningControl';
import { LocaleProvider } from '../src/i18n/LocaleProvider';
import { resetEditorialUi } from '../src/revision/state';
import { fixtures } from './fixtures';

/* BEUK:tracking (V, 2026-12-10; docs/superpowers/specs/2026-12-10-letter-spacing-design.md) — the controls:
   - the selection bar's Spacing button: a menu of the five steps and Clear, each with its tooltip, reachable and
     walkable from the keyboard; a step spaces the selected words ({trk:STEP|WORDS} in the chapter), Clear unspaces;
   - the Kerning popover's book-wide part: the chapter headings' steps are exactly the renderer's (TITLE_TRACKINGS,
     with its values), pressed as the book holds them; a live specimen that follows them and writes nothing; and its
     "Selected text" part, the same five steps and Clear on the selection. */

type MsHost = HTMLElement & {
  beukEditor?: Editor;
  beukText?: { read: () => { text: string; start: number; end: number }; select: (s: number, e: number) => unknown };
};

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

/** `box`: Project Settings' "show the spacing controls" is on from the start (the selection bar's button needs it; the
 *  popover tests turn it on themselves, through the dialog). */
async function openStudio(box = false): Promise<MsHost> {
  const f = fixtures('real').find((x) => x.name === 'real/salt-road-standalone')!;
  const book = structuredClone(f.book) as Record<string, unknown>;
  if (box) book.meta = { ...((book.meta as Record<string, unknown> | undefined) ?? {}), kerningToolbar: true };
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

/** Select the first plain word of the chapter (letters only): its offsets and its text. */
async function selectFirstWord(host: MsHost): Promise<{ s: number; e: number; word: string; text: string }> {
  const text = host.beukText!.read().text;
  const m = /[A-Za-z]{3,}/.exec(text)!;
  const s = m.index, e = s + m[0].length;
  await act(async () => {
    host.beukText!.select(s, e);
  });
  return { s, e, word: m[0], text };
}

const LABELS = { tight: 'Tight', snug: 'Snug', open: 'Open', wide: 'Wide', display: 'Display' } as const;

describe('the steps offered are the ones the renderer draws, with its values', () => {
  const html = readFileSync(path.join(import.meta.dirname, '..', '..', 'client', 'index.html'), 'utf8');
  const table = (name: string): Record<string, number> => {
    const m = new RegExp('const ' + name + ' = (\\{[^}]*\\})').exec(html);
    expect(m, name).not.toBeNull();
    return JSON.parse(m![1]!.replace(/(\w+):/g, '"$1":')) as Record<string, number>;
  };
  it('selected words: TRK_EM, in its order', () => {
    expect(table('TRK_EM')).toEqual(TRACKING_EM);
    expect(Object.keys(table('TRK_EM'))).toEqual([...TRACKING_STEPS]);
  });
  it('chapter headings: TITLE_TRACKINGS, in its order (tight included: 1.0 draws it on every surface)', () => {
    expect(Object.fromEntries(HEADING_TRACKINGS)).toEqual(table('TITLE_TRACKINGS'));
    expect(HEADING_TRACKINGS.map(([k]) => k)).toEqual(Object.keys(table('TITLE_TRACKINGS')));
  });
});

describe('letter spacing from the selection bar', () => {
  it('a Spacing button with its tooltip opens the five steps and Clear; a step spaces the selected words, Clear takes it away', async () => {
    const host = await openStudio(true);
    const { word, text, s, e } = await selectFirstWord(host);
    await waitFor(() => expect(document.getElementById('selectionToolbar')).not.toBeNull());
    const btn = document.getElementById('selBtnSpacing')!;
    expect(btn.getAttribute('data-tip')).toBe('next.kerning.selBtnTitle');
    expect(btn.getAttribute('aria-label')).toBe('Letter spacing');
    expect(btn.getAttribute('aria-haspopup')).toBe('menu');
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    await act(async () => {
      fireEvent.click(btn);
    });
    const menu = document.getElementById('selTrkMenu')!;
    expect(menu.getAttribute('role')).toBe('menu');
    expect(btn.getAttribute('aria-expanded')).toBe('true');
    const steps = [...menu.querySelectorAll<HTMLButtonElement>('[data-trk-step]')];
    expect(steps.map((b) => [b.getAttribute('data-trk-step'), b.getAttribute('role'), b.textContent!.trim(), b.title])).toEqual([
      ['tight', 'menuitemradio', 'Tight', 'Tight · -0.02 em'],
      ['snug', 'menuitemradio', 'Snug', 'Snug · -0.01 em'],
      ['open', 'menuitemradio', 'Open', 'Open · +0.05 em'],
      ['wide', 'menuitemradio', 'Wide', 'Wide · +0.12 em'],
      ['display', 'menuitemradio', 'Display', 'Display · +0.2 em'],
    ]);
    const clear = menu.querySelector<HTMLButtonElement>('[data-trk-clear]')!;
    expect([clear.getAttribute('role'), clear.textContent!.trim(), clear.disabled]).toEqual(['menuitem', 'Clear', true]);
    await act(async () => {
      fireEvent.click(menu.querySelector('[data-trk-step="wide"]')!);
    });
    expect(host.beukText!.read().text).toBe(text.slice(0, s) + '{trk:wide|' + word + '}' + text.slice(e));
    expect(document.getElementById('selTrkMenu')).toBeNull();
    expect(document.getElementById('selBtnSpacing')!.getAttribute('data-trk')).toBe('wide');
    await act(async () => {
      fireEvent.click(document.getElementById('selBtnSpacing')!);
    });
    expect(document.querySelector('#selTrkMenu [data-trk-step="wide"]')!.getAttribute('aria-checked')).toBe('true');
    const clear2 = document.querySelector<HTMLButtonElement>('#selTrkMenu [data-trk-clear]')!;
    expect(clear2.disabled).toBe(false);
    await act(async () => {
      fireEvent.click(clear2);
    });
    expect(host.beukText!.read().text).toBe(text);
  }, 60_000);

  it('from the keyboard: Enter opens the menu on its first step, the arrows walk it, Escape closes it and gives Spacing the focus', async () => {
    const host = await openStudio(true);
    await selectFirstWord(host);
    await waitFor(() => expect(document.getElementById('selectionToolbar')).not.toBeNull());
    const btn = document.getElementById('selBtnSpacing')!;
    btn.focus();
    await act(async () => {
      fireEvent.keyDown(btn, { key: 'Enter' });
    });
    expect(document.activeElement?.getAttribute('data-trk-step')).toBe('tight');
    await act(async () => {
      fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
    });
    expect(document.activeElement?.getAttribute('data-trk-step')).toBe('snug');
    await act(async () => {
      fireEvent.keyDown(document.activeElement!, { key: 'End' });
    });
    expect(document.activeElement?.hasAttribute('data-trk-clear')).toBe(false); // Clear is disabled: End is the last step
    expect(document.activeElement?.getAttribute('data-trk-step')).toBe('display');
    await act(async () => {
      fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
    });
    expect(document.activeElement?.getAttribute('data-trk-step')).toBe('tight');
    await act(async () => {
      fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    });
    expect(document.getElementById('selTrkMenu')).toBeNull();
    expect(document.getElementById('selectionToolbar')).not.toBeNull(); // the bar stays: Escape closed only the menu
    expect(document.activeElement?.id).toBe('selBtnSpacing');
  }, 60_000);
});

describe('the Kerning popover: chapter headings, the specimen and the selected words', () => {
  async function openPopover(host: MsHost): Promise<HTMLElement> {
    await act(async () => {
      fireEvent.click(document.getElementById('btnSettings2')!);
    });
    const cb = await waitFor(() => {
      const el = document.getElementById('setKerningToolbar') as HTMLInputElement | null;
      expect(el).not.toBeNull();
      return el!;
    });
    await act(async () => {
      fireEvent.click(cb);
    });
    await act(async () => {
      fireEvent.click(document.getElementById('btnSaveSettings')!);
    });
    const btn = await waitFor(() => {
      const el = document.getElementById('btnKerning');
      expect(el).not.toBeNull();
      return el!;
    });
    expect(host).toBeTruthy();
    await act(async () => {
      fireEvent.click(btn);
    });
    return document.getElementById('knPop')!;
  }

  it('offers the renderer\'s four heading steps, pressed as the book holds them; the specimen follows them and writes nothing else', async () => {
    const host = await openStudio();
    const pop = await openPopover(host);
    expect(pop.getAttribute('aria-label')).toBe('Kerning & tracking');
    const tiles = () => [...pop.querySelectorAll<HTMLButtonElement>('[data-kn-heading]')];
    expect(tiles().map((b) => [b.getAttribute('data-kn-heading'), b.getAttribute('aria-pressed')])).toEqual([
      ['tight', 'false'], ['standard', 'true'], ['open', 'false'], ['wide', 'false'],
    ]);
    for (const b of tiles()) expect(b.title, 'a tooltip on every tile').not.toBe('');
    const specimen = pop.querySelector<HTMLElement>('#knSpecimen')!;
    expect(specimen.getAttribute('aria-hidden')).toBe('true');
    expect(specimen.style.letterSpacing).toBe(''); // Standard: the look's own spacing, which the specimen does not claim
    await act(async () => {
      fireEvent.click(pop.querySelector('[data-kn-heading="open"]')!);
    });
    await waitFor(() => expect(pop.querySelector('[data-kn-heading="open"]')!.getAttribute('aria-pressed')).toBe('true'));
    expect(pop.querySelector<HTMLElement>('#knSpecimen')!.style.letterSpacing).toBe('0.03em');
    expect(pop.querySelector('#knSpecimenReadout')!.textContent).toBe('Kern On · +0.03 em');
    await act(async () => {
      fireEvent.click(pop.querySelector('[data-kn-heading="standard"]')!);
    });
    await waitFor(() => expect(pop.querySelector('[data-kn-heading="standard"]')!.getAttribute('aria-pressed')).toBe('true'));
    expect(pop.querySelector('#knSpecimenReadout')!.textContent).toBe('Kern On · Standard');
  }, 60_000);

  it('"Selected text": disabled with no words selected; with words selected, a step spaces them and Clear unspaces them', async () => {
    const host = await openStudio();
    const pop = await openPopover(host);
    const track = (k: string) => pop.querySelector<HTMLButtonElement>('[data-kn-track="' + k + '"]')!;
    expect(TRACKING_STEPS.map((k) => [k, track(k).disabled])).toEqual(TRACKING_STEPS.map((k) => [k, true]));
    expect(pop.querySelector('#knSelectedHint')!.textContent).toBe('Highlight text to track');
    const { word, text, s, e } = await selectFirstWord(host);
    await waitFor(() => expect(track('display').disabled).toBe(false));
    for (const k of TRACKING_STEPS) expect(track(k).title).toContain(LABELS[k]);
    await act(async () => {
      fireEvent.click(track('display'));
    });
    expect(host.beukText!.read().text).toBe(text.slice(0, s) + '{trk:display|' + word + '}' + text.slice(e));
    await waitFor(() => expect(pop.querySelector('#knSelectedHint')!.textContent).toBe('Display · +0.2 em'));
    expect(track('display').getAttribute('aria-pressed')).toBe('true');
    await act(async () => {
      fireEvent.click(track('clear'));
    });
    expect(host.beukText!.read().text).toBe(text);
  }, 60_000);
});
