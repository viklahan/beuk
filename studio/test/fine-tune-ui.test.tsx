import 'fake-indexeddb/auto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import type { Editor } from '@tiptap/core';
import type * as Y from 'yjs';
import { bodyKeyOf, exportBook, getMetaValue } from '../../src/book/editor/index';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { App } from '../src/App';
import { resetSidePrefsCache } from '../src/book/sidePrefs';
import { loadClosure, setClosureLang, setClosureT, type Closure } from '../src/closure/index';
import { LocaleProvider } from '../src/i18n/LocaleProvider';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { desk } from '../src/environment/page';
import { styleReset } from '../src/style/session';
import { backupClicked } from './backup-wait';

/* BEUK:finetune — the Typography Studio's Fine-tune in the studio (jsdom, the whole App):
   - the Style tab shows the disclosure closed under Chapter Header Style; opened, Larger and Wide are written into the
     book's theme (the Y meta theme), the theme becomes the writer's own, and the preview's stylesheet (#bookStyle, the
     page's .fc-page scope) carries the rules;
   - Standard on both takes the fields away and the preview's stylesheet is byte for byte what it was before;
   - the steps survive a backup and a reopen, shown pressed.
   Layout (the fold at 1280 and 390 px, Paper and Candlelight, the title on the page) needs a real browser: Chromium
   screenshots of the built studio, in the PR. */

type Rec = Record<string, unknown>;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
let c: Closure;

const PROSE = 'The tide came in.\n\nThe gulls woke and started to call.\n\nThe morning light lay on the wall.';
const BOOK = (theme: Rec): Rec => ({
  meta: { title: 'Fine Book', author: 'A. Writer', language: 'en' },
  theme,
  activePreset: 'classic',
  sections: [
    { id: 's1', kind: 'body', type: 'chapter', number: '1', title: 'Tide', content: PROSE },
    { id: 's2', kind: 'body', type: 'chapter', number: '2', title: 'Gulls', content: PROSE },
  ],
});
const THEME = (over: Rec = {}): Rec => ({ ...structuredClone(c.api.PRESETS[0]!.theme as Rec), ...over });

beforeAll(async () => {
  c = await loadClosure();
  setClosureT(t);
  setClosureLang('en');
  const rect = { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) };
  Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => rect as DOMRect;
  Element.prototype.scrollIntoView = () => undefined;
  document.elementFromPoint = () => null;
});
beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('beuk.tour.v1', 'done');
  resetSidePrefsCache();
  styleReset();
});
async function wipe() {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  desk.ydoc = null;
  desk.active = null;
  for (const d of await indexedDB.databases()) {
    if (!d.name) continue;
    await new Promise<void>((res) => {
      const r = indexedDB.deleteDatabase(d.name!);
      r.onsuccess = r.onerror = r.onblocked = () => res();
    });
  }
}
afterEach(wipe);

const backupFile = (book: unknown) => new File([JSON.stringify({ format: 'beuk-backup', version: 1, exportedAt: '2026-12-02T00:00:00.000Z', book })], 'a.beuk-backup.json', { type: 'application/json' });
const settle = (ms = 0) =>
  act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
async function openStudio(book: Rec) {
  const r = render(
    <LocaleProvider initial="en">
      <App />
    </LocaleProvider>,
  );
  await waitFor(() => expect(document.getElementById('btnOpenBackup')).not.toBeNull(), { timeout: 10_000 });
  await act(async () => {
    fireEvent.change(document.querySelector('#btnOpenBackup + input')!, { target: { files: [backupFile(book)] } });
  });
  await waitFor(() => expect(document.querySelector('#manuscript .ms-editor')).not.toBeNull(), { timeout: 20_000 });
  await settle();
  return r;
}
const page = () => document.getElementById('manuscript') as HTMLElement & { beukEditor?: Editor };
function ydoc(): Y.Doc {
  const collab = page().beukEditor!.extensionManager.extensions.find((x) => x.name === 'collaboration')!;
  return bodyKeyOf((collab.options as { fragment: Y.XmlFragment }).fragment.doc!)!.spine;
}
const theme = (): Rec => getMetaValue(ydoc(), 'theme') as Rec;
const $ = (id: string) => document.getElementById(id) as HTMLElement;
async function openStyle() {
  fireEvent.click($('tabBtnType'));
  await waitFor(() => expect(document.querySelectorAll('#presetGrid [data-preset]').length).toBe(15), { timeout: 20_000 });
  await settle();
}
const pressedText = (id: string) => Array.from(document.querySelectorAll('#' + id + ' button[aria-pressed="true"]')).map((b) => b.textContent);
/** The preview's stylesheet as the page holds it (1.0's #bookStyle, written through the preview's cleaner). */
const previewCss = () => document.getElementById('bookStyle')?.textContent ?? '';
async function choose(sel: string) {
  await act(async () => {
    fireEvent.click(document.querySelector(sel)!);
  });
  await settle(200); // the preview redraws on its own timer
}
async function savedBackup(): Promise<Rec> {
  let blob: Blob | null = null;
  const sp = [
    vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => ((blob = b as Blob), 'blob:x')),
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined),
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined),
  ];
  await backupClicked(() => fireEvent.click($('btnLocalBackup')));
  sp.forEach((s) => s.mockRestore());
  return (JSON.parse(await (blob as unknown as Blob).text()) as { book: Rec }).book;
}

describe('Fine-tune in the studio', { timeout: 90_000 }, () => {
  it('closed under Chapter Header Style; Larger and Wide reach the book and the preview; Standard puts the preview back byte for byte', async () => {
    await openStudio(BOOK(THEME()));
    await openStyle();
    const det = document.getElementById('fineTune') as HTMLDetailsElement;
    expect(det.tagName).toBe('DETAILS');
    expect(det.open).toBe(false);
    // under Chapter Header Style: the control right before it in the same grid
    expect((det.previousElementSibling as HTMLElement).querySelector('#selHeaderStyle')).not.toBeNull();
    expect(pressedText('segTitleScale')).toEqual([en['type.titleSizeStandard']]);
    expect(pressedText('segTitleTracking')).toEqual([en['type.titleSpacingStandard']]);

    await waitFor(() => expect(previewCss()).toContain('.fc-page .chapter-title { font-family:'), { timeout: 20_000 });
    const before = previewCss();
    expect(before).not.toContain('2.128em');
    const storedBefore = JSON.stringify(exportBook(ydoc()).theme);

    await act(async () => {
      det.open = true;
      det.dispatchEvent(new Event('toggle'));
    });
    await choose('#segTitleScale [data-scale="larger"]');
    await choose('#segTitleTracking [data-tracking="wide"]');
    expect(theme()).toMatchObject({ titleScale: 'larger', titleTracking: 'wide' });
    expect(exportBook(ydoc()).activePreset ?? null).toBeNull();
    expect(pressedText('segTitleScale')).toEqual([en['type.titleSizeLarger']]);
    expect(pressedText('segTitleTracking')).toEqual([en['type.titleSpacingWide']]);
    await waitFor(() => expect(previewCss()).toContain('.fc-page .chapter-title { font-size: 2.128em; letter-spacing: 0.07em; }'));
    expect(previewCss()).toContain('.fc-page .ch-editorial_left .chapter-title { font-size: 2.358em; }');
    expect(det.open).toBe(true); // a step chosen leaves the fold open

    await choose('#segTitleScale [data-scale="standard"]');
    await choose('#segTitleTracking [data-tracking="standard"]');
    expect('titleScale' in theme() || 'titleTracking' in theme()).toBe(false);
    expect(JSON.stringify(exportBook(ydoc()).theme)).toBe(storedBefore);
    await waitFor(() => expect(previewCss()).toBe(before));
  });

  it('the steps survive a backup and a reopen, shown pressed; the preview carries them from the first draw', async () => {
    const r = await openStudio(BOOK(THEME()));
    await openStyle();
    await choose('#segTitleScale [data-scale="smaller"]');
    await choose('#segTitleTracking [data-tracking="open"]');
    const saved = await savedBackup();
    expect(saved.theme).toMatchObject({ titleScale: 'smaller', titleTracking: 'open' });
    r.unmount();
    await wipe();
    localStorage.setItem('beuk.tour.v1', 'done');
    resetSidePrefsCache();
    styleReset();

    await openStudio(saved);
    expect(theme()).toMatchObject({ titleScale: 'smaller', titleTracking: 'open' });
    await waitFor(() => expect(previewCss()).toContain('.fc-page .chapter-title { font-size: 1.573em; letter-spacing: 0.03em; }'), { timeout: 20_000 });
    const sv = JSON.stringify(exportBook(ydoc()));
    await openStyle();
    expect(pressedText('segTitleScale')).toEqual([en['type.titleSizeSmaller']]);
    expect(pressedText('segTitleTracking')).toEqual([en['type.titleSpacingOpen']]);
    expect(JSON.stringify(exportBook(ydoc()))).toBe(sv); // opening the tab rewrote nothing
  });
});
