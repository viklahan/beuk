import 'fake-indexeddb/auto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import type { Editor } from '@tiptap/core';
import type * as Y from 'yjs';
import { bodyKeyOf, getMetaValue, sectionKeys } from '../../src/book/editor/index';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { App } from '../src/App';
import { resetSidePrefsCache } from '../src/book/sidePrefs';
import { loadClosure, setClosureLang, setClosureT } from '../src/closure/index';
import { editorText } from '../src/editor/insert';
import { chapterText } from '../src/findreplace/book';
import { resetFind } from '../src/findreplace/state';
import { LocaleProvider } from '../src/i18n/LocaleProvider';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { desk } from '../src/environment/page';
import { styleReset } from '../src/style/session';

/* BEUK:findreplace and BEUK:autoformatreport, in the studio (jsdom): the find bar opened by its button and by the
   shortcut; Find and Next/Previous; Replace one; Replace all in this chapter (one step of the editor's undo, and the
   toast's Undo); Replace in all chapters → the preview → every chapter changed exactly as previewed → Undo → every
   chapter byte-identical to before; the Whole book list opening a chapter at its first match; the em-dash preset; and
   Auto-Format's toast with its counts and its Undo. Layout (the bar at 390 px, dark) needs a real browser: the
   screenshots in the report are of the built studio in Chromium. */

type Rec = Record<string, unknown>;
const E = en as Record<string, string>;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);

const C1 = 'The tide came in.\n\nThe *tide* turned at noon.\n\nA tidal pool.';
const C2 = 'Gulls over the tide.\n\nNo tide—no gulls.';
const C3 = 'Quiet harbour — "I was—" she said.';
const BOOK = (first = C1): Rec => ({
  meta: { title: 'Find Book', author: 'A. Writer', language: 'en' },
  sections: [
    { id: 'c1', kind: 'body', type: 'chapter', number: '1', title: 'Tide', content: first },
    { id: 'c2', kind: 'body', type: 'chapter', number: '2', title: 'Gulls', content: C2 },
    { id: 'c3', kind: 'body', type: 'chapter', number: '3', title: 'Harbour', content: C3 },
  ],
});

beforeAll(async () => {
  await loadClosure();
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
  resetFind();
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

const backupFile = (book: unknown) => new File([JSON.stringify({ format: 'beuk-backup', version: 1, exportedAt: '2026-12-02T00:00:00.000Z', book })], 'a.beuk-backup.json', { type: 'application/json' });
const settle = (ms = 0) =>
  act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
async function openStudio(book: Rec) {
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
  await settle(50);
}
const page = () => document.getElementById('manuscript') as HTMLElement & { beukEditor?: Editor };
const editor = () => page().beukEditor!;
const text = () => editorText(editor()).text;
function spine(): Y.Doc {
  const collab = editor().extensionManager.extensions.find((x) => x.name === 'collaboration')!;
  return bodyKeyOf((collab.options as { fragment: Y.XmlFragment }).fragment.doc!)!.spine;
}
const texts = () => sectionKeys(spine()).map((k) => chapterText(spine(), k));
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const click = async (el: Element) => {
  await act(async () => {
    fireEvent.click(el);
  });
  await settle();
};
const type = async (id: string, value: string) => {
  await act(async () => {
    fireEvent.change($(id), { target: { value } });
  });
  await settle();
};
const key = async (el: Element | Window, k: string, o: Rec = {}) => {
  await act(async () => {
    fireEvent.keyDown(el, { key: k, ...o });
  });
  await settle();
};
const sel = () => {
  const { from, to } = editor().state.selection;
  return editor().state.doc.textBetween(from, to);
};
const toasts = () => Array.from(document.querySelectorAll('#toasts .toast')).map((x) => x.textContent || '');
/** The action button of the last toast whose text starts with `start`. */
const toastAction = (start: string) => {
  const all = Array.from(document.querySelectorAll('#toasts .toast')).filter((x) => (x.textContent || '').startsWith(start));
  return all[all.length - 1]!.querySelector('.toast-action') as HTMLButtonElement;
};

describe('Find and Replace in the studio', { timeout: 90_000 }, () => {
  it('opens from the toolbar button and from Ctrl+F / Ctrl+H; finds, steps through, and closes with Escape', async () => {
    await openStudio(BOOK());
    const btn = $('btnFind');
    expect(btn.getAttribute('title')).toBe(E['fr.findTitle']);
    expect(btn.textContent).toBe(E['fr.find']);
    await click(btn);
    expect($('findBar')).not.toBeNull();
    expect(document.activeElement).toBe($('frFind'));
    expect($('frTo')).toBeNull(); // Find only
    await type('frFind', 'tide');
    expect($('frCount').textContent).toBe(t('fr.countAll', { n: '2' }));
    expect(document.querySelectorAll('#manuscript .fr-hit')).toHaveLength(2);
    await key($('frFind'), 'Enter');
    expect($('frCount').textContent).toBe(t('fr.count', { i: '1', n: '2' }));
    expect(sel()).toBe('tide');
    expect(editor().state.selection.from).toBe(5); // "The |tide"
    await key($('frFind'), 'Enter');
    expect($('frCount').textContent).toBe(t('fr.count', { i: '2', n: '2' }));
    expect(document.querySelectorAll('#manuscript .fr-cur')).toHaveLength(1);
    await key($('frFind'), 'Enter', { shiftKey: true });
    expect($('frCount').textContent).toBe(t('fr.count', { i: '1', n: '2' }));
    await click($('frWord'));
    await type('frFind', 'tid');
    expect($('frCount').textContent).toBe(E['fr.none']);
    await key($('frFind'), 'Escape');
    expect($('findBar')).toBeNull();
    expect(document.querySelectorAll('#manuscript .fr-hit')).toHaveLength(0);
    // the shortcuts (this test machine is not a Mac): Ctrl+F opens Find, Ctrl+H Find and Replace
    await key(window, 'f', { ctrlKey: true });
    expect($('findBar')).not.toBeNull();
    expect($('frTo')).toBeNull();
    await key($('frFind'), 'Escape');
    await key(window, 'h', { ctrlKey: true });
    expect($('frTo')).not.toBeNull();
    // the options came back as the writer left them
    expect(($('frWord') as HTMLInputElement).checked).toBe(true);
  });

  it('Replace changes the selected match (its italic kept) and moves on; Replace all in this chapter is one undo step, and its toast’s Undo', async () => {
    await openStudio(BOOK());
    await key(window, 'h', { ctrlKey: true });
    await type('frFind', 'tide');
    await type('frTo', 'sea');
    await click($('frReplace')); // nothing selected yet: selects the first
    expect(text()).toBe(C1);
    expect(sel()).toBe('tide');
    await click($('frReplace'));
    expect(text()).toBe('The sea came in.\n\nThe *tide* turned at noon.\n\nA tidal pool.');
    expect(sel()).toBe('tide'); // moved to the next
    await click($('frReplace'));
    expect(text()).toBe('The sea came in.\n\nThe *sea* turned at noon.\n\nA tidal pool.');
    act(() => {
      editor().commands.undo();
    });
    act(() => {
      editor().commands.undo();
    });
    expect(text()).toBe(C1);

    await click($('frReplaceAll'));
    expect(text()).toBe('The sea came in.\n\nThe *sea* turned at noon.\n\nA tidal pool.');
    expect(toasts().some((x) => x.startsWith(t('fr.doneChapter', { n: 2 })))).toBe(true);
    act(() => {
      editor().commands.undo(); // ONE step of the editor's own undo
    });
    expect(text()).toBe(C1);
    await click($('frReplaceAll'));
    await click(toastAction(t('fr.doneChapter', { n: 2 })));
    expect(text()).toBe(C1);
    expect(texts()).toEqual([C1, C2, C3]);
  });

  it('BEUK:supsubs — Replace with a typed tag writes it as words ("\\<s>") and moves on past what it wrote', async () => {
    await openStudio(BOOK());
    await key(window, 'h', { ctrlKey: true });
    await type('frFind', 'e');
    await type('frTo', '<s>e');
    await click($('frReplace')); // selects the first: "The"'s "e"
    expect(editor().state.selection.from).toBe(3);
    await click($('frReplace'));
    expect(text().startsWith('Th\\<s>e tide came in.')).toBe(true);
    // the next "e" is "tide"'s, never the "e" it just wrote (the backslash makes the text one longer than "<s>e")
    expect(sel()).toBe('e');
    expect(editor().state.selection.from).toBe('Th<s>e tid'.length + 1);
  });

  it('Replace in all chapters: the preview, every chapter changed as previewed, one snapshot; Undo gives every chapter back byte for byte', async () => {
    await openStudio(BOOK());
    const before = texts();
    const hist0 = ((getMetaValue(spine(), 'history') as unknown[]) ?? []).length;
    await key(window, 'h', { ctrlKey: true });
    await click($('frWord'));
    await type('frFind', 'tide');
    await type('frTo', 'sea');
    await click($('frReplaceBook'));
    const dlg = $('modalReplace');
    expect(dlg.querySelector('h2')!.textContent).toBe(E['fr.pvTitle']);
    expect(dlg.textContent).toContain(t('fr.pvWhat', { find: 'tide', to: 'sea' }));
    const rows = () => Array.from(dlg.querySelectorAll('.fr-chapter')).map((s) => [s.querySelector('.fr-ch-name')!.textContent, s.querySelector('.fr-ch-n')!.textContent]);
    expect(rows()).toEqual([['Tide', '2'], ['Gulls', '2']]);
    const ctx = Array.from(dlg.querySelectorAll('.fr-ctx')).map((x) => x.textContent);
    expect(ctx[2]).toBe('Gulls over the tidesea.');
    // keep "No tide—no gulls." as it is
    const boxes = () => Array.from(dlg.querySelectorAll<HTMLInputElement>('.fr-occ input[type="checkbox"]'));
    await click(boxes()[3]!);
    expect($('btnDoReplace').textContent).toBe(t('fr.pvGo', { n: 3 }));
    await click($('btnDoReplace'));
    expect($('modalReplace')).toBeNull();
    expect(texts()).toEqual(['The sea came in.\n\nThe *sea* turned at noon.\n\nA tidal pool.', 'Gulls over the sea.\n\nNo tide—no gulls.', C3]);
    const hist = (getMetaValue(spine(), 'history') as { auto?: string }[]) ?? [];
    expect(hist.length).toBe(hist0 + 1);
    expect(hist[0]!.auto).toBe('replace');
    expect(toasts().some((x) => x.startsWith(t('fr.done', { n: 3, chapters: 2 })))).toBe(true);
    await click(toastAction(t('fr.done', { n: 3, chapters: 2 })));
    expect(texts()).toEqual(before);
    expect(text()).toBe(C1); // the open chapter's editor too
    expect(((getMetaValue(spine(), 'history') as unknown[]) ?? []).length).toBe(hist0);
  });

  it('Whole book lists the chapters with their counts; choosing one opens it at its first match', async () => {
    await openStudio(BOOK());
    await click($('btnFind'));
    await type('frFind', 'gulls');
    await act(async () => {
      fireEvent.change($('frScope'), { target: { value: 'book' } });
    });
    await settle();
    const list = () => Array.from(document.querySelectorAll('#frBook .fr-book-row')).map((b) => [b.querySelector('.fr-ch-name')!.textContent, b.querySelector('.fr-ch-n')!.textContent]);
    expect(list()).toEqual([['Gulls', '2']]);
    await click(document.querySelector('#frBook .fr-book-row')!);
    await waitFor(() => expect(document.querySelector('#structureList .sec-item.active')!.getAttribute('data-sec')).toBe('c2'), { timeout: 10_000 });
    await waitFor(() => expect(sel()).toBe('Gulls'), { timeout: 10_000 });
    expect($('frCount').textContent).toBe(t('fr.count', { i: '1', n: '2' }));
    expect(($('frFind') as HTMLInputElement).value).toBe('gulls'); // the bar stayed
  });

  it('Replace em dashes…: the choice, the same preview (an interruption unticked, with its note), the change, and Undo', async () => {
    await openStudio(BOOK());
    const before = texts();
    await click($('btnFind'));
    await act(async () => {
      fireEvent.change($('frScope'), { target: { value: 'book' } });
    });
    await click($('frMore'));
    await click($('frEmDash'));
    const ask = $('modalEmDash');
    expect(ask.querySelectorAll('input[type="radio"]')).toHaveLength(4);
    await click($('btnDashShow')); // the comma, chosen first
    const dlg = $('modalReplace');
    expect(dlg.querySelector('h2')!.textContent).toBe(E['fr.dashTitle']);
    const occ = Array.from(dlg.querySelectorAll('.fr-occ li')).map((li) => [li.querySelector('del')!.textContent, li.querySelector('ins')!.textContent, (li.querySelector('input') as HTMLInputElement).checked, li.querySelector('.fr-note')?.textContent ?? null]);
    expect(occ).toEqual([
      ['—', ',·', true, null], // (a space is drawn as a dot)
      ['·—·', ',·', true, null],
      ['—', ',', false, E['fr.noteQuote']],
    ]);
    await click($('btnDoReplace'));
    expect(texts()).toEqual([C1, 'Gulls over the tide.\n\nNo tide, no gulls.', 'Quiet harbour, "I was—" she said.']);
    await click(toastAction(t('fr.done', { n: 2, chapters: 2 })));
    expect(texts()).toEqual(before);
  });
});

describe('Auto-Format says what it changed', { timeout: 90_000 }, () => {
  it('counts per kind in the toast; its Undo gives the chapter back exactly; nothing to change says so', async () => {
    const start = 'He said "hi" -- then... and \'twas so.\n\n###\n\nEnd.';
    await openStudio(BOOK(start));
    await click($('btnBeautify'));
    await waitFor(() => expect(text()).toBe('He said “hi” — then… and ‘twas so.\n\n***\n\nEnd.'), { timeout: 10_000 }); // (1.0's curlify reads a quote after a space as opening)
    const said = 'Auto-Format: 3 quotes, 1 dash, 1 ellipsis, 1 scene break';
    await waitFor(() => expect(toasts().some((x) => x.startsWith(said))).toBe(true), { timeout: 10_000 });
    await click(toastAction(said));
    expect(text()).toBe(start);
    expect(texts()[0]).toBe(start);
    await click($('btnBeautify'));
    await waitFor(() => expect(text()).not.toBe(start), { timeout: 10_000 });
    await click($('btnBeautify'));
    await waitFor(() => expect(toasts().some((x) => x.startsWith(E['af.clean']!))).toBe(true), { timeout: 10_000 });
  });
});
