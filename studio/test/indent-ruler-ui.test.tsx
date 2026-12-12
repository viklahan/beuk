import 'fake-indexeddb/auto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import type { Editor } from '@tiptap/core';
import * as Y from 'yjs';
import { bodyDoc, bodyKeyOf, exportBook, getMetaValue, insertSectionsAt, sectionKeys } from '../../src/book/editor/index';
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

/* BEUK:indentruler — the ruler above the writing page, in the studio (jsdom):

   - an arrow key on the first-line marker, and a drag of it, set the BOOK's theme.indentDepth through 1.0's own
     Indent Depth handler (setIndentDepth, in the Style session): the theme becomes the writer's own (activePreset
     cleared), exactly as when the writer picks from the Style tab's list; while dragging, the page follows before
     anything is written;
   - a free value (1.75 em) survives a save and a reopen, and the Style tab's list shows it as itself ("Custom:
     1.75 em"), selected, without rewriting it; a listed depth chosen there takes the custom entry away and the ruler
     follows; the ruler moved while the Style tab is open redraws the list;
   - a spaced book (paraMode "block"): the marker is disabled, says why (the note names the Style tab's switch), and
     neither keys nor a drag write anything; the page is told "block";
   - a right-to-left book: the arrow that points into the line (Left) deepens the indent.

   Layout (the scale over the text column, the marker's place in px, 390 px, dark) needs a real browser: the
   screenshots in the PR are of the built studio in Chromium. */

type Rec = Record<string, unknown>;
const E = en as Record<string, string>;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
let c: Closure;

const PROSE = 'The tide came in.\n\nThe gulls woke and started to call.\n\nThe morning light lay on the wall.';
const BOOK = (theme: Rec, language = 'en'): Rec => ({
  meta: { title: 'Ruler Book', author: 'A. Writer', language },
  theme,
  activePreset: 'classic',
  sections: [
    { id: 's1', kind: 'body', type: 'chapter', number: '1', title: 'Tide', content: PROSE },
    { id: 's2', kind: 'front', type: 'dedication', title: 'Dedication', content: 'For the keepers.' },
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
/** The studio gone and the device emptied (a book saved on the device would open again in its place). */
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

const backupFile = (book: unknown) => new File([JSON.stringify({ format: 'beuk-backup', version: 1, exportedAt: '2026-11-30T00:00:00.000Z', book })], 'a.beuk-backup.json', { type: 'application/json' });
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
  await waitFor(() => expect(document.querySelector('.irl-marker')).not.toBeNull(), { timeout: 20_000 });
  await settle();
  return r;
}
const page = () => document.getElementById('manuscript') as HTMLElement & { beukEditor?: Editor };
/** The open book's spine (the editor is bound to the open chapter's body doc, model v3: bodyKeyOf goes back to it). */
function ydoc(): Y.Doc {
  const collab = page().beukEditor!.extensionManager.extensions.find((x) => x.name === 'collaboration')!;
  return bodyKeyOf((collab.options as { fragment: Y.XmlFragment }).fragment.doc!)!.spine;
}
const stored = (): Rec => exportBook(ydoc());
/** The book's theme as the spine holds it (read directly: a whole-book read waits while a chapter is on its way). */
const theme = (): Rec => getMetaValue(ydoc(), 'theme') as Rec;
const iso = (v: string) => '\u2068' + v + '\u2069'; // the ruler's toast isolates each depth (bidi)
const toasts = () => Array.from(document.querySelectorAll('#toasts .toast')).map((x) => x.textContent || '');
/** Another tab adds a chapter at the end: this tab gets the spine's update now and the chapter's body later (main's
 *  test/model-door-ui.test.tsx). Returns the new section's key and its body's update, to deliver it. */
function otherTabAddsChapter(y: Y.Doc, section: Rec): { key: string; body: Uint8Array } {
  const other = new Y.Doc();
  Y.applyUpdate(other, Y.encodeStateAsUpdate(y));
  const sent: Uint8Array[] = [];
  other.on('update', (u: Uint8Array) => sent.push(u));
  const [key] = insertSectionsAt(other, sectionKeys(other).length, [section]);
  const body = Y.encodeStateAsUpdate(bodyDoc(other, key!)!);
  expect(sent).toHaveLength(1);
  act(() => Y.applyUpdate(y, sent[0]!, 'another tab'));
  return { key: key!, body };
}
const marker = () => document.querySelector('.irl-marker') as HTMLElement;
const $ = (id: string) => document.getElementById(id) as HTMLSelectElement;
const key = async (k: string) => {
  await act(async () => {
    fireEvent.keyDown(marker(), { key: k });
  });
};
/** The Style session writes a key's change after its pause (300 ms). */
const paused = () => settle(450);
const pointer = async (type: 'pointerDown' | 'pointerMove' | 'pointerUp', x: number) => {
  await act(async () => {
    fireEvent[type](marker(), { clientX: x, clientY: 5, pointerId: 1, pointerType: 'mouse', button: 0, buttons: type === 'pointerUp' ? 0 : 1 });
  });
};
async function openStyle() {
  fireEvent.click($('tabBtnType'));
  await waitFor(() => expect(document.querySelectorAll('#presetGrid [data-preset]').length).toBe(15), { timeout: 20_000 });
  await settle();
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

describe('the indent ruler sets the book’s first-line indent through the Style tab’s path', { timeout: 60_000 }, () => {
  it('shows the book’s indent; an arrow key writes indentDepth with 1.0’s own handler, and the page draws it', async () => {
    await openStudio(BOOK(THEME({ indentDepth: '1.5em' })));
    expect(marker().getAttribute('role')).toBe('slider');
    expect(marker().getAttribute('tabindex')).toBe('0');
    expect(marker().getAttribute('aria-valuenow')).toBe('1.5');
    expect(marker().getAttribute('aria-label')).toBe(t('indentRuler.marker', { v: '1.5 em' }));
    expect(document.querySelector('.indent-ruler')!.getAttribute('aria-label')).toBe(E['indentRuler.label']);
    expect(page().getAttribute('data-para')).toBe('indent');
    expect(page().style.getPropertyValue('--book-indent')).toBe('1.5em');
    expect(page().hasAttribute('data-first')).toBe(true); // a body chapter: its first paragraph is the book's p.first
    expect(stored().activePreset).toBe('classic');

    const spy = vi.spyOn(c.api, 'setIndentDepth');
    await key('ArrowRight');
    expect(marker().getAttribute('aria-valuenow')).toBe('1.75'); // at once
    expect(page().style.getPropertyValue('--book-indent')).toBe('1.75em');
    await paused();
    expect(spy).toHaveBeenCalledWith('1.75em');
    expect(theme().indentDepth).toBe('1.75em');
    expect(stored().activePreset ?? null).toBeNull(); // customTheme(): the writer's own theme, as the list makes it
    expect(theme().paraMode).toBe('indent');
    expect(marker().getAttribute('aria-label')).toBe(t('indentRuler.marker', { v: '1.75 em' }));

    // a run of presses is one write, after the pause
    spy.mockClear();
    await key('ArrowRight');
    await key('ArrowRight');
    await key('ArrowUp');
    expect(marker().getAttribute('aria-valuenow')).toBe('2.5');
    await paused();
    expect(theme().indentDepth).toBe('2.5em');
    await key('Home');
    await paused();
    expect(theme().indentDepth).toBe('0em');
    await key('End');
    await paused();
    expect(theme().indentDepth).toBe('4em');
    await key('ArrowRight'); // the range's end: nothing moves, nothing is written
    await key('PageDown');
    await paused();
    expect(theme().indentDepth).toBe('3em');
    // nothing else in the book moved: the sections are as they were
    expect((stored().sections as Rec[]).map((s) => s.content)).toEqual([PROSE, 'For the keepers.']);
  });

  it('a drag moves the page’s indent with it, and letting go writes the book once', async () => {
    await openStudio(BOOK(THEME({ indentDepth: '1.5em' })));
    const spy = vi.spyOn(c.api, 'setIndentDepth');
    await pointer('pointerDown', 100);
    await pointer('pointerMove', 100 + 19 * 0.6); // the page's type is 19 px: 0.6 em, onto the quarter grid: 0.5 em
    expect(marker().getAttribute('aria-valuenow')).toBe('2');
    expect(page().style.getPropertyValue('--book-indent')).toBe('2em');
    expect(spy).not.toHaveBeenCalled();
    expect(theme().indentDepth).toBe('1.5em'); // nothing written while dragging
    await pointer('pointerMove', 100 + 19 * 0.3);
    expect(marker().getAttribute('aria-valuenow')).toBe('1.75');
    await pointer('pointerUp', 100 + 19 * 0.3);
    await settle();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith('1.75em');
    expect(theme().indentDepth).toBe('1.75em');
    expect(stored().activePreset ?? null).toBeNull();
    // the capture's loss that every pointerup brings (the browser releases it) undoes nothing
    await act(async () => {
      fireEvent.lostPointerCapture(marker(), { pointerId: 1 });
    });
    await settle();
    expect(theme().indentDepth).toBe('1.75em');
    expect(page().style.getPropertyValue('--book-indent')).toBe('1.75em');
    // back to where it stood: the drag cancelled by the system writes nothing
    await pointer('pointerDown', 50);
    await pointer('pointerMove', 50 + 19);
    await act(async () => {
      fireEvent.pointerCancel(marker(), { pointerId: 1 });
    });
    await settle();
    expect(theme().indentDepth).toBe('1.75em');
    expect(page().style.getPropertyValue('--book-indent')).toBe('1.75em');
    // the capture lost (the element went away, another element took the pointer): the drag ends, nothing written, and
    // a pointerup that follows writes nothing either
    await pointer('pointerDown', 50);
    await pointer('pointerMove', 50 + 19);
    expect(page().style.getPropertyValue('--book-indent')).toBe('2.75em');
    await act(async () => {
      fireEvent.lostPointerCapture(marker(), { pointerId: 1 });
    });
    await pointer('pointerUp', 50 + 19);
    await settle();
    expect(theme().indentDepth).toBe('1.75em');
    expect(page().style.getPropertyValue('--book-indent')).toBe('1.75em');
  });

  // V 2026-12-02 (invitee: "a way to go back in case the paragraphs are accidentally moved"; Ctrl+Z does not)
  it('a move says what it did, book-wide, with an Undo; a run of moves is one toast from where it began', async () => {
    await openStudio(BOOK(THEME({ indentDepth: '1.5em' })));
    const said = (from: string, to: string) => t('rulerUndo.changed', { from: iso(from), to: iso(to) });
    const fromStart = said('1.5 em', '@@TO@@').split('@@TO@@')[0]!; // the toast's text up to the new depth
    await key('ArrowRight');
    await paused();
    expect(theme().indentDepth).toBe('1.75em');
    await waitFor(() => expect(toasts()).toContain(said('1.5 em', '1.75 em') + E['chop.undo']));
    // more presses while the toast is up: still one toast, still from 1.5 em
    await key('ArrowRight');
    await key('ArrowRight');
    await paused();
    expect(theme().indentDepth).toBe('2.25em');
    await waitFor(() => expect(toasts().filter((x) => x.startsWith(fromStart))).toEqual([said('1.5 em', '2.25 em') + E['chop.undo']]));
    // Undo: the whole run goes back, through the same path, and says so
    const spy = vi.spyOn(c.api, 'setIndentDepth');
    await act(async () => {
      fireEvent.click(document.querySelector('#toasts .toast-action') as HTMLElement);
    });
    await settle();
    expect(spy).toHaveBeenCalledWith('1.5em');
    expect(theme().indentDepth).toBe('1.5em');
    expect(marker().getAttribute('aria-valuenow')).toBe('1.5');
    expect(page().style.getPropertyValue('--book-indent')).toBe('1.5em');
    await waitFor(() => expect(toasts()).toContain(E['chop.undone']));
    expect(toasts().some((x) => x.startsWith(fromStart))).toBe(false); // the change toast is gone
    // nothing else in the book moved
    expect((stored().sections as Rec[]).map((s) => s.content)).toEqual([PROSE, 'For the keepers.']);
  });

  it('a drag that ends where its run began shows no Undo (nothing to take back)', async () => {
    await openStudio(BOOK(THEME({ indentDepth: '1.5em' })));
    await pointer('pointerDown', 100);
    await pointer('pointerMove', 100 + 19 * 0.5);
    await pointer('pointerUp', 100 + 19 * 0.5);
    await settle();
    expect(theme().indentDepth).toBe('2em');
    await waitFor(() => expect(toasts()).toContain(t('rulerUndo.changed', { from: iso('1.5 em'), to: iso('2 em') }) + E['chop.undo']));
    await pointer('pointerDown', 200);
    await pointer('pointerMove', 200 - 19 * 0.5);
    await pointer('pointerUp', 200 - 19 * 0.5);
    await settle();
    expect(theme().indentDepth).toBe('1.5em');
    await waitFor(() => expect(document.querySelector('#toasts .toast-action')).toBeNull());
  });

  it('a press that does not move (a click, a tap) writes nothing, even off the quarter grid', async () => {
    await openStudio(BOOK(THEME({ indentDepth: '1.3em' })));
    const before = JSON.stringify(stored());
    expect(marker().getAttribute('aria-valuenow')).toBe('1.3');
    await pointer('pointerDown', 80);
    await pointer('pointerMove', 81);
    await pointer('pointerUp', 81);
    await settle();
    expect(JSON.stringify(stored())).toBe(before);
    expect(marker().getAttribute('aria-valuenow')).toBe('1.3');
    // a key steps onto the grid first: 1.3 → 1.25 + 0.25
    await key('ArrowRight');
    await paused();
    expect(theme().indentDepth).toBe('1.5em');
  });

  it('a free value survives a save and a reopen, and the Style tab lists it as itself, never rewritten', async () => {
    const r = await openStudio(BOOK(THEME({ indentDepth: '1.5em' })));
    await key('ArrowRight');
    await paused();
    expect(theme().indentDepth).toBe('1.75em');
    const saved = await savedBackup();
    expect((saved.theme as Rec).indentDepth).toBe('1.75em');
    r.unmount();
    await wipe();
    localStorage.setItem('beuk.tour.v1', 'done');
    resetSidePrefsCache();
    styleReset();

    await openStudio(saved);
    expect(marker().getAttribute('aria-valuenow')).toBe('1.75');
    expect(page().style.getPropertyValue('--book-indent')).toBe('1.75em');
    await openStyle();
    const sel = $('selIndentDepth');
    expect(sel.value).toBe('1.75em');
    expect(sel.options[sel.selectedIndex]!.textContent).toBe(t('type.indentCustom', { v: '1.75 em' }));
    expect(Array.from(sel.options).map((o) => o.value)).toEqual(['1em', '1.5em', '2em', '2.5em', '1.75em']);
    expect(theme().indentDepth).toBe('1.75em'); // opening the tab rewrote nothing

    // a listed depth chosen in the list: the custom entry goes, the ruler follows
    await act(async () => {
      sel.value = '2em';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await settle();
    expect(theme().indentDepth).toBe('2em');
    expect(Array.from(sel.options).map((o) => o.value)).toEqual(['1em', '1.5em', '2em', '2.5em']);
    expect(marker().getAttribute('aria-valuenow')).toBe('2');

    // the ruler moved while the Style tab is open: the list shows the new depth as itself
    await key('ArrowRight');
    await paused();
    expect(theme().indentDepth).toBe('2.25em');
    expect(sel.value).toBe('2.25em');
    expect(sel.options[sel.selectedIndex]!.textContent).toBe(t('type.indentCustom', { v: '2.25 em' }));
  });

  it('a spaced book: the marker is disabled and says why; keys and a drag write nothing; the page is told "block"', async () => {
    await openStudio(BOOK(THEME({ paraMode: 'block', indentDepth: '1.5em' })));
    expect(page().getAttribute('data-para')).toBe('block');
    expect(marker().getAttribute('aria-disabled')).toBe('true');
    const note = document.querySelector('.irl-note')!;
    expect(note.textContent).toBe(t('indentRuler.blockNote', { indent: E['type.paraIndent'], tab: E['tab.type'], section: E['type.rhythmH'] }));
    expect(marker().getAttribute('aria-describedby')).toBe(note.id);
    const before = JSON.stringify(stored());
    const spy = vi.spyOn(c.api, 'setIndentDepth');
    await key('ArrowRight');
    await pointer('pointerDown', 100);
    await pointer('pointerMove', 140);
    await pointer('pointerUp', 140);
    await paused();
    expect(spy).not.toHaveBeenCalled();
    expect(JSON.stringify(stored())).toBe(before);
    expect(marker().getAttribute('aria-valuenow')).toBe('1.5');
  });

  it('a dedication: no chapter opening (buildBookCss’s p.first is a body section’s), and its type on the page', async () => {
    await openStudio(BOOK(THEME()));
    await act(async () => {
      fireEvent.click(document.querySelector('#structureList .sec-item[data-index="1"]')!);
    });
    await waitFor(() => expect(document.querySelector('#manuscript[data-section="1"]')).not.toBeNull());
    await settle();
    expect(page().hasAttribute('data-first')).toBe(false);
    expect(page().getAttribute('data-para')).toBe('indent');
    expect(page().getAttribute('data-type')).toBe('dedication'); // buildBookCss's .dedication p: every paragraph flush
  });

  it('a chapter still on its way from another tab: the write is refused, the reason said, the marker back where it was', async () => {
    await openStudio(BOOK(THEME({ indentDepth: '1.5em' })));
    const y = ydoc();
    const far = otherTabAddsChapter(y, { id: 's9', kind: 'body', type: 'chapter', number: '3', title: 'From Afar', content: 'Words typed in the other tab.' });
    await settle();
    await key('ArrowRight');
    await paused();
    expect(toasts()).toContain(E['next.notArrivedWait']!.replace('{what}', 'From Afar'));
    expect(marker().getAttribute('aria-valuenow')).toBe('1.5');
    expect(theme().indentDepth).toBe('1.5em');
    act(() => Y.applyUpdate(bodyDoc(y, far.key)!, far.body, 'another tab'));
    await settle();
    await key('ArrowRight');
    await paused();
    expect(theme().indentDepth).toBe('1.75em');
  });

  it('a Part: its first paragraph is indented, as the book sets it (partDividerHtml: no p.first)', async () => {
    const book = BOOK(THEME());
    (book.sections as Rec[]).push({ id: 's3', kind: 'body', type: 'part', number: 'One', title: 'The Coast', content: 'Here the coast begins.\n\nAnd here it goes on.' });
    await openStudio(book);
    expect(page().hasAttribute('data-first')).toBe(true); // the chapter first
    await act(async () => {
      fireEvent.click(document.querySelector('#structureList .sec-item[data-index="2"]')!);
    });
    await waitFor(() => expect(document.querySelector('#manuscript[data-section="2"] .ms-editor')).not.toBeNull());
    await settle();
    expect(page().getAttribute('data-type')).toBe('part');
    expect(page().hasAttribute('data-first')).toBe(false);
  });

  it('a right-to-left book: the ruler runs right to left, and the arrow pointing into the line deepens the indent', async () => {
    await openStudio(BOOK(THEME({ indentDepth: '1.5em' }), 'ar'));
    expect(document.querySelector('.indent-ruler')!.getAttribute('dir')).toBe('rtl');
    await key('ArrowLeft');
    await paused();
    expect(theme().indentDepth).toBe('1.75em');
    await key('ArrowRight');
    await key('ArrowRight');
    await paused();
    expect(theme().indentDepth).toBe('1.25em');
    // a drag to the left deepens it too
    await pointer('pointerDown', 300);
    await pointer('pointerMove', 300 - 19);
    await pointer('pointerUp', 300 - 19);
    await settle();
    expect(theme().indentDepth).toBe('2.25em');
  });
});
