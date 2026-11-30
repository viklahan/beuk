import 'fake-indexeddb/auto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { App } from '../src/App';
import { resetSidePrefsCache } from '../src/book/sidePrefs';
import { importToDevice } from '../src/book/store';
import { cloudFacts, loadClosure, setClosureLang, setClosureT } from '../src/closure/index';
import { LocaleProvider } from '../src/i18n/LocaleProvider';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { desk } from '../src/environment/page';
import { styleReset } from '../src/style/session';
import { exportReset } from '../src/export/state';
import { fixtures } from './fixtures';
import { installCanvas } from './print-fixture';
import { backupClicked } from './backup-wait';

/* BEUK:customtrim (2026-11-30): the writer's own trim size and the page rulers, in the 2.0 studio — 1.0's entry under
   the trim grid and 1.0's rulers on the Print Interior View, run in the export session, so what they set is written
   into the book as 1.0's serializeBook writes it (the backup file shows it). A ruler drag must write exactly what
   typing the value in its margin field writes; the arrow keys move a handle and write it too. jsdom lays nothing out:
   the page measured by the rulers is given a box (100 px an inch) so a pointer's place means a margin; the real
   layout's halves are 1.0's own self-checks (print.rulers.*) and the e2e's screenshots. */

type Rec = Record<string, unknown>;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
beforeAll(async () => {
  await loadClosure();
  setClosureT(t);
  setClosureLang('en');
  installCanvas();
  Element.prototype.scrollIntoView = function () {} as never;
  Range.prototype.getClientRects = function () {
    return [] as unknown as DOMRectList;
  };
  Range.prototype.getBoundingClientRect = function () {
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) } as DOMRect;
  };
  // jsdom has no PointerEvent: a MouseEvent carrying the pointer's id and type
  if (typeof (window as unknown as { PointerEvent?: unknown }).PointerEvent !== 'function') {
    class PE extends MouseEvent {
      pointerId: number;
      pointerType: string;
      constructor(type: string, init: PointerEventInit = {}) {
        super(type, init);
        this.pointerId = init.pointerId ?? 1;
        this.pointerType = init.pointerType ?? 'mouse';
      }
    }
    (window as unknown as { PointerEvent: unknown }).PointerEvent = PE;
    (globalThis as unknown as { PointerEvent: unknown }).PointerEvent = PE;
  }
});
beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('beuk.tour.v1', 'done');
  resetSidePrefsCache();
  styleReset();
  exportReset();
  cloudFacts.available = false;
  cloudFacts.user = null;
});
afterEach(async () => {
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
});

const LANTERN = () => structuredClone(fixtures('real').find((f) => f.name === 'real/lantern-coast-book-one')!.book) as Rec;
const $ = (id: string) => document.getElementById(id) as HTMLElement;
const click = (el: Element | null) => act(() => void fireEvent.click(el!));
const isOpen = (id: string) => !!$(id) && $(id).classList.contains('open');
async function studioWith(doc: Rec) {
  await importToDevice(doc);
  const r = render(
    <LocaleProvider initial="en">
      <App />
    </LocaleProvider>,
  );
  await waitFor(() => expect($('btnExport')?.getAttribute('aria-disabled')).toBeNull(), { timeout: 20_000 });
  return r;
}
async function openExport() {
  await click($('btnExport'));
  await waitFor(() => expect(document.querySelectorAll('#trimGrid [data-trim]').length).toBeGreaterThan(10));
}
async function backup(): Promise<Rec> {
  let last: Blob | null = null;
  const got: Blob[] = [];
  const sp = [
    vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => ((last = b as Blob), 'blob:x')),
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined),
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => void (last && got.push(last))),
  ];
  await backupClicked(() => click($('btnLocalBackup')));
  sp.forEach((s) => s.mockRestore());
  return (JSON.parse(await got[0]!.text()) as { book: Rec }).book;
}
const change = (id: string, value: string) =>
  act(async () => {
    const el = $(id) as HTMLInputElement | HTMLSelectElement;
    el.value = value;
    fireEvent.change(el);
  });
/** The page the rulers measure (a 6 × 9 in page here) gets a box: 100 px an inch, its left edge at 100, its top at 50. */
function pageBox() {
  const real = Element.prototype.getBoundingClientRect;
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (this.classList.contains('piv-page') || this.classList.contains('piv-trimbox'))
      return { x: 100, y: 50, left: 100, top: 50, right: 700, bottom: 950, width: 600, height: 900, toJSON: () => ({}) } as DOMRect;
    return real.call(this);
  });
}
const pointer = (el: Element, type: string, x: number, y: number) =>
  act(() => void el.dispatchEvent(new PointerEvent(type, { pointerId: 7, pointerType: 'mouse', button: 0, clientX: x, clientY: y, bubbles: true, cancelable: true })));
const handle = (key: string) => document.querySelector<HTMLElement>('#pivBox .piv-rhandle[data-margin="' + key + '"]')!;
async function openSpreads() {
  await click($('btnOpenSpreads'));
  await waitFor(() => expect(isOpen('modalPrintView')).toBe(true));
  await click($('btnPivNext')); // pages 2–3: the rulers measure the recto, page 3 (its gutter on its left edge)
}
const margins = (b: Rec) => ({ mode: b.printMarginMode, m: b.printCustomMargins });

describe('your own trim size and the page rulers, in the studio', { timeout: 120_000 }, () => {
  it("the entry under the trim grid sets the book's own size, written as printTrim \"custom-…\"; the view lists it; a size that is no page is refused and nothing is written", async () => {
    await studioWith(LANTERN());
    await openExport();
    await change('trimCustomW', '0');
    await change('trimCustomH', '220');
    await change('trimCustomUnit', 'mm');
    await click($('btnTrimCustom'));
    expect($('trimCustomMsg').textContent).toBe(t('trim.badNumber'));
    expect((await backup()).printTrim).toBe('6x9');
    await change('trimCustomW', '150');
    await click($('btnTrimCustom'));
    expect($('trimCustomMsg').textContent).toContain(t('trim.chosen', { trim: '150 × 220 mm (5.906 × 8.661 in)' }));
    expect($('trimGrid').querySelector('.trim-btn.active')!.getAttribute('data-trim')).toBe('custom-150x220mm');
    expect((await backup()).printTrim).toBe('custom-150x220mm');
    await click($('btnOpenSpreads'));
    await waitFor(() => expect(isOpen('modalPrintView')).toBe(true));
    const sel = $('pivTrim') as HTMLSelectElement;
    expect(sel.options.length).toBe(25);
    expect(sel.value).toBe('custom-150x220mm');
    expect($('pivSub').textContent).toContain('150 × 220 mm (5.906 × 8.661 in) trim');
  });

  let typed: Rec = {};
  it('typing 0.9 in the inside margin field (Custom margins): what it writes', async () => {
    await studioWith(LANTERN());
    await openExport();
    await change('selMarginMode', 'custom');
    await change('pmIn', '0.9');
    typed = margins(await backup());
    expect(typed.mode).toBe('custom');
    expect((typed.m as Rec).inside).toBe(0.9);
  });

  it('a ruler drag writes exactly what typing the value in its margin field writes', async () => {
    expect(typed.mode).toBe('custom');
    await studioWith(LANTERN());
    await openExport();
    await change('selMarginMode', 'custom');
    await openSpreads();
    pageBox();
    const h = handle('inside');
    expect(h.getAttribute('aria-label')).toBe(t('ruler.inside', { v: '0.625' }));
    await pointer(h, 'pointerdown', 162.5, 20);
    await pointer(h, 'pointermove', 190, 20);
    expect(($('pmIn') as HTMLInputElement).value).toBe('0.9'); // the field follows while the handle moves
    await pointer(h, 'pointerup', 190, 20);
    expect(handle('inside').getAttribute('aria-label')).toBe(t('ruler.inside', { v: '0.9' }));
    expect(margins(await backup())).toEqual(typed);
  });

  it('from Auto a drag switches the margins to Custom, keeping the three it did not move; the arrow keys move a handle and write it', async () => {
    await studioWith(LANTERN());
    await openExport();
    await openSpreads();
    pageBox();
    const top = handle('top');
    const auto = { top: Number(top.getAttribute('aria-valuenow')), bottom: Number(handle('bottom').getAttribute('aria-valuenow')), inside: Number(handle('inside').getAttribute('aria-valuenow')), outside: Number(handle('outside').getAttribute('aria-valuenow')) };
    await pointer(top, 'pointerdown', 20, 50 + auto.top * 100);
    await pointer(top, 'pointermove', 20, 150);
    await pointer(top, 'pointerup', 20, 150);
    let b = await backup();
    expect(b.printMarginMode).toBe('custom');
    expect(b.printCustomMargins).toEqual({ ...auto, top: 1 });
    // the keys: ↓ moves the top handle down a step of its field (0.025 in), → on a recto's gutter widens it
    const tk = handle('top');
    await act(async () => void tk.focus());
    await act(async () => void fireEvent.keyDown(tk, { key: 'ArrowDown' }));
    expect(handle('top').getAttribute('aria-valuenow')).toBe('1.025');
    await act(async () => void fireEvent.keyDown(handle('inside'), { key: 'ArrowRight' }));
    b = await backup();
    const m = b.printCustomMargins as Record<string, number>;
    expect([m.top, m.bottom, m.outside]).toEqual([1.025, auto.bottom, auto.outside]);
    expect(m.inside).toBeCloseTo(auto.inside + 0.025, 9);
    // a handle's keys never turn the spread
    expect($('pivCounter').textContent).toMatch(/^Spread 2 of /);
  });
});
