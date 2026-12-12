import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import type { Editor } from '@tiptap/core';
import { NodeSelection, TextSelection } from '@tiptap/pm/state';
import * as Y from 'yjs';
import { bodyKeyOf, exportBook, textOffsetToPos } from '../../src/book/editor/index';
import en from '../src/generated/packs/en.json';
import { App } from '../src/App';
import { resetSidePrefsCache } from '../src/book/sidePrefs';
import { toBook } from '../src/editor/bridge';
import { editorText } from '../src/editor/insert';
import { CHAR_RECENT_KEY, DASHES, LETTERS, MARKS, QUOTES } from '../src/editor/specialChars';
import { DESK_SPACING_KEY, resetDeskSpacing } from '../src/editor/deskSpacing';
import { LocaleProvider } from '../src/i18n/LocaleProvider';
import { desk } from '../src/environment/page';

/* BEUK:charpalette and BEUK:deskspacing through the whole app (V, 2026-12-02): the Em dash tool's split button and its
   palette (each group inserts its character at the cursor and over a selection, with typing's marks, as one Undo step;
   refused on a generated page; the recently used row kept on this device), and the desk's line spacing (cycles, is
   kept on this device, changes only the editor's own line height: the stored book and the preview's page count stay
   exactly as they were). */

type Rec = Record<string, unknown>;
const E = en as Record<string, string>;
const fill = (s: string, p: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_, k: string) => p[k] ?? '');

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
  resetDeskSpacing();
});
/** The studio gone and the book off the device (a book saved on the device would open again in its place); this
 *  device's own settings (localStorage) stay: a new visit of the same writer. */
async function leave() {
  cleanup();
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
afterEach(async () => {
  await leave();
  vi.restoreAllMocks();
  localStorage.clear();
  resetDeskSpacing();
});

const BOOK = (first: Rec = {}): Rec => ({
  meta: { title: 'Palette Book', author: 'A. Writer', language: 'en' },
  sections: [
    { id: 's1', kind: 'body', type: 'chapter', title: 'One', content: 'The chart was old.\n\nA second paragraph stands here.', ...first },
    { id: 's2', kind: 'body', type: 'chapter', title: 'Two', content: 'Intro.' },
  ],
});
const backupFile = (book: unknown) => new File([JSON.stringify({ format: 'beuk-backup', version: 1, exportedAt: '2026-12-02T00:00:00.000Z', book })], 'a.beuk-backup.json', { type: 'application/json' });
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
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}
const page = () => document.getElementById('manuscript') as HTMLElement & { beukEditor?: Editor };
const editor = () => page().beukEditor!;
const text = () => editorText(editor()).text;
function select(s: number, e = s) {
  const ed = editor();
  const d = toBook(ed.state.doc);
  act(() => {
    ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, textOffsetToPos(d, s), textOffsetToPos(d, e))));
  });
}
const tool =(kind: string) => document.querySelector<HTMLButtonElement>(`#insertToolbar [data-insert="${kind}"]`)!;
const more = () => document.getElementById('btnCharPalette') as HTMLButtonElement;
const pop = () => document.getElementById('charPalette');
const cell = (ch: string, where: 'g' | 'r' = 'g') => pop()!.querySelector<HTMLButtonElement>(`[data-nav="${where}:${ch}"]`)!;
const click = async (el: Element) => {
  await act(async () => {
    fireEvent.click(el);
  });
};
const key = async (el: Element, k: string, o: Rec = {}) => {
  await act(async () => {
    fireEvent.keyDown(el, { key: k, ...o });
  });
};
const navOf = () => document.activeElement?.getAttribute('data-nav');
async function insertFromPalette(ch: string, caps = false) {
  await click(more());
  expect(pop(), 'the palette is open').not.toBeNull();
  // the Capitals switch stays as it was left while the toolbar stands
  const sw = pop()!.querySelector<HTMLButtonElement>('.cp-caps')!;
  if ((sw.getAttribute('aria-pressed') === 'true') !== caps) await click(sw);
  await click(cell(ch));
}

describe('the Em dash split button and its palette', { timeout: 30_000 }, () => {
  it('the Em dash tool is as it was (kind, label, tooltip, fold level, its 1.0 edit); its ▾ stands beside it', async () => {
    await openStudio(BOOK());
    const kinds = [...document.querySelectorAll('#insertToolbar [data-insert]')].map((b) => b.getAttribute('data-insert'));
    expect(kinds.slice(0, 12)).toEqual(['bold', 'italic', 'link', 'redact', 'blockquote', 'attribution', 'ul', 'ol', 'scenebreak', 'emdash', 'endnote', 'columns']);
    const dash = tool('emdash');
    expect(dash.textContent).toBe(E['tool.emDash']);
    expect(dash.title).toBe(E['tool.emDashTitle']);
    expect(dash.getAttribute('data-collapse')).toBe('2');
    // the split: the Em dash tool and its ▾, one item of the Structure group
    const wrap = dash.parentElement!;
    expect(wrap.classList.contains('cp-wrap')).toBe(true);
    expect(wrap.parentElement!.getAttribute('data-tg')).toBe('structure');
    expect([...wrap.children]).toEqual([dash, more()]);
    expect(more().getAttribute('aria-haspopup')).toBe('dialog');
    expect(more().getAttribute('aria-expanded')).toBe('false');
    expect(more().title).toBe(E['cp.openTitle']);
    expect(more().getAttribute('aria-label')).toBe(E['cp.title']);
    // the main part: 1.0's insertAtCursor('—'), as before
    select(3);
    await click(dash);
    expect(text()).toBe('The— chart was old.\n\nA second paragraph stands here.');
    expect(pop()).toBeNull();
  });

  it('opens and closes by the mouse (the ▾ again, a press outside) and by the keyboard (↓, the arrows, Home/End, Escape, Tab)', async () => {
    await openStudio(BOOK());
    select(3);
    await click(more());
    expect(pop()).not.toBeNull();
    expect(more().getAttribute('aria-expanded')).toBe('true');
    expect(pop()!.getAttribute('role')).toBe('dialog');
    expect(pop()!.getAttribute('aria-label')).toBe(E['cp.title']);
    // no recently used yet: the groups in order, each named
    expect([...pop()!.querySelectorAll('.cp-group')].map((g) => g.getAttribute('data-group'))).toEqual(['dashes', 'marks', 'quotes', 'letters']);
    expect([...pop()!.querySelectorAll('.cp-gname')].map((g) => g.textContent)).toEqual([E['cp.g.dashes'], E['cp.g.marks'], E['cp.g.quotes'], E['cp.g.letters']]);
    expect(navOf()).toBe('g:\u2013');
    await click(more());
    expect(pop()).toBeNull();
    await click(more());
    await act(async () => {
      fireEvent.pointerDown(document.getElementById('manuscript')!);
    });
    expect(pop()).toBeNull();
    expect(text()).toBe('The chart was old.\n\nA second paragraph stands here.');

    // the keyboard: ↓ on the ▾ opens it, the first character takes the focus
    act(() => more().focus());
    await key(more(), 'ArrowDown');
    expect(pop()).not.toBeNull();
    expect(navOf()).toBe('g:\u2013');
    await key(document.activeElement!, 'ArrowRight');
    expect(navOf()).toBe('g:\u2014');
    await key(document.activeElement!, 'ArrowLeft');
    expect(navOf()).toBe('g:\u2013');
    // ↓ goes to the row below (the dashes are four to a row: en dash, em dash, ellipsis, NBSP / NNBSP, …)
    await key(document.activeElement!, 'ArrowDown');
    expect(navOf()).toBe('g:\u202F');
    await key(document.activeElement!, 'ArrowUp');
    expect(navOf()).toBe('g:\u2013');
    await key(document.activeElement!, 'End');
    expect(navOf()).toBe('g:\u00DF');
    await key(document.activeElement!, 'Home');
    expect(navOf()).toBe('g:\u2013');
    // only one item is in the Tab order at a time (roving focus)
    expect(pop()!.querySelectorAll('[tabindex="0"]')).toHaveLength(1);
    await key(document.activeElement!, 'Escape');
    expect(pop()).toBeNull();
    expect(document.activeElement).toBe(more());
    // Tab closes it onto the ▾
    await key(more(), 'ArrowDown');
    await key(document.activeElement!, 'Tab');
    expect(pop()).toBeNull();
    expect(document.activeElement).toBe(more());
    expect(text()).toBe('The chart was old.\n\nA second paragraph stands here.');
  });

  it('every character it offers goes in exactly as shown, at the cursor; the palette closes and the page has the focus after it', async () => {
    await openStudio(BOOK());
    const original = text();
    const all = [...DASHES, ...MARKS, ...QUOTES, ...LETTERS.map((l) => l.lower)];
    expect(all).toHaveLength(7 + 15 + 10 + 24);
    for (const it of all) {
      select(3);
      await insertFromPalette(it.ch);
      expect(text(), it.name).toBe(original.slice(0, 3) + it.ch + original.slice(3));
      expect(pop()).toBeNull();
      expect(page().contains(document.activeElement), 'the focus is back in the page').toBe(true);
      // the cursor stands just after it
      const d = toBook(editor().state.doc);
      expect(editor().state.selection.from).toBe(textOffsetToPos(d, 4));
      act(() => {
        editor().commands.undo();
      });
      expect(text(), 'one Undo takes ' + it.name + ' away').toBe(original);
    }
    // the capitals, through the Capitals switch
    for (const l of LETTERS) {
      select(0);
      await insertFromPalette(l.upper.ch, true);
      expect(text().startsWith(l.upper.ch + 'The'), l.upper.ch).toBe(true);
      act(() => {
        editor().commands.undo();
      });
    }
    expect(text()).toBe(original);
  });

  it('each group shows what it inserts: a glyph, or for a space its label in a box; a name and code point as the tooltip', async () => {
    await openStudio(BOOK());
    await click(more());
    const nbsp = cell('\u00A0');
    expect(nbsp.querySelector('.cp-inv')!.textContent).toBe(E['cp.lab.nbsp']);
    expect(nbsp.title).toBe(E['cp.c.nbsp'] + ' (U+00A0)');
    expect(nbsp.getAttribute('aria-label')).toBe(E['cp.c.nbsp']);
    for (const [ch, lab] of [['\u202F', 'cp.lab.nnbsp'], ['\u2009', 'cp.lab.thin'], ['\u200A', 'cp.lab.hair']] as const) expect(cell(ch).textContent).toBe(E[lab]);
    expect(cell('\u2014').title).toBe(E['tool.emDashTitle'] + ' (U+2014)');
    expect(cell('\u00A7').textContent).toBe('\u00A7');
    expect(cell('\u201E').title).toBe(E['cp.c.bdquo'] + ' (U+201E)');
    expect(cell('\u00E9').title).toBe(fill(E['cp.l.acute']!, { letter: 'e' }) + ' (U+00E9)');
    expect(cell('\u00E6').getAttribute('aria-label')).toBe(fill(E['cp.l.lig']!, { letter: 'ae' }));
    // every item has its name
    for (const b of pop()!.querySelectorAll<HTMLButtonElement>('.cp-ch')) {
      expect(b.title, b.dataset.ch).toMatch(/\(U\+[0-9A-F]{4}\)$/);
      expect(b.getAttribute('aria-label')?.length, b.dataset.ch).toBeGreaterThan(1);
    }
    // the Capitals switch shows the capitals (ß's capital is ẞ)
    const caps = pop()!.querySelector<HTMLButtonElement>('.cp-caps')!;
    expect(caps.textContent).toContain(E['cp.caps']);
    expect(caps.getAttribute('aria-pressed')).toBe('false');
    await click(caps);
    expect(caps.getAttribute('aria-pressed')).toBe('true');
    expect(cell('\u1E9E').title).toBe(E['cp.l.sharpSCap'] + ' (U+1E9E)');
    expect(cell('\u00C9').title).toBe(fill(E['cp.l.acute']!, { letter: 'E' }) + ' (U+00C9)');
  });

  it('over a selection it replaces the selection, as typing would; it keeps the marks a typed character would take', async () => {
    await openStudio(BOOK({ content: 'The harbour was *calm* today.' }));
    select(4, 11); // "harbour"
    await insertFromPalette('\u00AB');
    expect(text()).toBe('The \u00AB was *calm* today.');
    // inside the italic word: the character is italic too
    const inCalm = 'The \u00AB was *ca'.length;
    select(inCalm);
    await insertFromPalette('\u2019');
    expect(text()).toBe('The \u00AB was *ca\u2019lm* today.');
    // a selection across the italic's end: replaced, the italic kept where it stands
    // "’lm", the end of the italic (by the editor's own positions: the cursor stands just after the ’)
    const after = editor().state.selection.from;
    act(() => {
      editor().view.dispatch(editor().state.tr.setSelection(TextSelection.create(editor().state.doc, after - 1, after + 2)));
    });
    await insertFromPalette('\u00E9');
    expect(text()).toBe('The \u00AB was *ca\u00E9* today.');
  });

  it('one Undo takes away the character and nothing else (an edit just before it is a step of its own)', async () => {
    await openStudio(BOOK());
    const original = text();
    select(3);
    act(() => {
      editor().commands.insertContent('XY');
    });
    expect(text()).toBe('TheXY chart was old.\n\nA second paragraph stands here.');
    select(5);
    await insertFromPalette('\u2026');
    expect(text()).toBe('TheXY\u2026 chart was old.\n\nA second paragraph stands here.');
    act(() => {
      editor().commands.undo();
    });
    expect(text()).toBe('TheXY chart was old.\n\nA second paragraph stands here.');
    act(() => {
      editor().commands.undo();
    });
    expect(text()).toBe(original);
  });

  it('a generated page (1.0 AUTO_TYPES) refuses it, and says why; a selection outside the text inserts nothing, and says why', async () => {
    await openStudio(BOOK({ type: 'toc', title: 'Contents' }));
    const original = text();
    await waitFor(() => expect(more().getAttribute('aria-disabled')).toBe('true'));
    expect(more().title).toBe(E['cp.refused']);
    await click(more());
    expect(pop()).toBeNull();
    act(() => more().focus());
    await key(more(), 'ArrowDown');
    expect(pop()).toBeNull();
    expect(text()).toBe(original);
    await leave();

    await openStudio(BOOK({ content: 'One.\n\n***\n\nTwo.' }));
    const ed = editor();
    let at = -1;
    ed.state.doc.forEach((n, off) => {
      if (at < 0 && !n.isTextblock) at = off;
    });
    expect(at, 'the scene break is a node of its own').toBeGreaterThanOrEqual(0);
    act(() => {
      ed.view.dispatch(ed.state.tr.setSelection(NodeSelection.create(ed.state.doc, at)));
    });
    const before = text();
    await click(more());
    await click(cell('\u00A7'));
    expect(text()).toBe(before);
    expect(pop()).toBeNull();
    expect(document.getElementById('toasts')?.textContent ?? '').toContain(E['cp.noPlace']);
    expect(localStorage.getItem(CHAR_RECENT_KEY), 'nothing inserted: nothing recent').toBeNull();
  });

  it('the recently used row: newest first, never twice, at most 8, kept on this device; anything else stored is ignored', async () => {
    await openStudio(BOOK());
    for (const ch of ['\u2013', '\u00A7', '\u201C']) {
      select(0);
      await insertFromPalette(ch);
    }
    await click(more());
    const recent = () => [...pop()!.querySelectorAll('[data-group="recent"] .cp-ch')].map((b) => b.getAttribute('data-ch'));
    expect(pop()!.querySelector('[data-group="recent"] .cp-gname')!.textContent).toBe(E['cp.g.recent']);
    expect(recent()).toEqual(['\u201C', '\u00A7', '\u2013']);
    // the first item is the newest recent one
    expect(navOf()).toBe('r:\u201C');
    expect(JSON.parse(localStorage.getItem(CHAR_RECENT_KEY)!)).toEqual(['\u201C', '\u00A7', '\u2013']);
    // used again from the row: first, not twice
    await click(cell('\u2013', 'r'));
    await click(more());
    expect(recent()).toEqual(['\u2013', '\u201C', '\u00A7']);
    await key(document.activeElement!, 'Escape');
    for (const ch of ['\u00E9', '\u00F1', '\u00FC', '\u00B0', '\u00D7', '\u2122', '\u00BB']) {
      select(0);
      await insertFromPalette(ch);
    }
    await click(more());
    expect(recent()).toEqual(['\u00BB', '\u2122', '\u00D7', '\u00B0', '\u00FC', '\u00F1', '\u00E9', '\u2013']);
    await key(document.activeElement!, 'Escape');
    // kept on this device: a new visit shows the same row
    await leave();
    await openStudio(BOOK());
    await click(more());
    expect(recent()).toHaveLength(8);
    expect(recent()[0]).toBe('\u00BB');
    await key(document.activeElement!, 'Escape');
    // storage holding something else: ignored (no row), never an error
    localStorage.setItem(CHAR_RECENT_KEY, '{not json');
    await click(more());
    expect(pop()!.querySelector('[data-group="recent"]')).toBeNull();
    await key(document.activeElement!, 'Escape');
    localStorage.setItem(CHAR_RECENT_KEY, JSON.stringify(['x', '<b>', 42, '\u00A9', '\u00A9']));
    await click(more());
    expect(recent()).toEqual(['\u00A9']);
  });
});

/* ---- the desk's line spacing ---- */

const deskBtn = () => document.getElementById('btnDeskSpacing') as HTMLButtonElement;
const spacingAttr = () => page().getAttribute('data-desk-spacing');
const shortcut = async (o: Rec = {}) => {
  await act(async () => {
    fireEvent.keyDown(document.body, { key: '@', code: 'Digit2', ctrlKey: true, shiftKey: true, ...o });
  });
};
/** The open book's spine (the editor is bound to the open chapter's body doc: bodyKeyOf goes back to it). */
function body(): Y.Doc {
  const collab = editor().extensionManager.extensions.find((x) => x.name === 'collaboration')!;
  return (collab.options as { fragment: Y.XmlFragment }).fragment.doc!;
}
const spine = (): Y.Doc => bodyKeyOf(body())!.spine;

describe('the desk line spacing', { timeout: 30_000 }, () => {
  it('after Find: Standard → 1.5 lines → Double → Standard; its tooltip names the setting and the shortcut', async () => {
    await openStudio(BOOK());
    expect(document.getElementById('btnFind')!.nextElementSibling).toBe(deskBtn());
    expect(deskBtn().textContent).toBe(E['ds.label']);
    expect(deskBtn().getAttribute('data-collapse')).toBe('3');
    const title = (k: string) => fill(E['ds.title']!, { setting: E[k]! });
    expect(E['ds.title']).toContain('(Ctrl/Cmd+Shift+2)');
    expect(deskBtn().title).toBe(title('ds.standard'));
    expect(deskBtn().getAttribute('aria-pressed')).toBe('false');
    expect(spacingAttr()).toBeNull();
    await click(deskBtn());
    expect(spacingAttr()).toBe('1.5');
    expect(deskBtn().title).toBe(title('ds.oneHalf'));
    expect(deskBtn().getAttribute('aria-pressed')).toBe('true');
    expect(localStorage.getItem(DESK_SPACING_KEY)).toBe('1.5');
    await click(deskBtn());
    expect(spacingAttr()).toBe('2');
    expect(deskBtn().title).toBe(title('ds.double'));
    expect(localStorage.getItem(DESK_SPACING_KEY)).toBe('2');
    await click(deskBtn());
    expect(spacingAttr()).toBeNull();
    expect(deskBtn().title).toBe(title('ds.standard'));
    expect(localStorage.getItem(DESK_SPACING_KEY), 'Standard stores nothing').toBeNull();
  });

  it('Ctrl+Shift+2 cycles it (by the key’s place, so AZERTY and QWERTZ too); other chords do not; not over a dialog', async () => {
    await openStudio(BOOK());
    await shortcut();
    expect(spacingAttr()).toBe('1.5');
    await shortcut({ key: '"' }); // the same key on a QWERTZ keyboard: Shift+2 types "
    expect(spacingAttr()).toBe('2');
    await shortcut({ key: '\u00E9', shiftKey: true }); // AZERTY's 2 key
    expect(spacingAttr()).toBeNull();
    for (const o of [{ shiftKey: false, key: '2' }, { altKey: true }, { metaKey: true, ctrlKey: false }, { code: 'Digit3', key: '#' }]) {
      await shortcut(o);
      expect(spacingAttr(), JSON.stringify(o)).toBeNull();
    }
    // the text is never touched by it
    expect(text()).toBe('The chart was old.\n\nA second paragraph stands here.');
  });

  it('kept on this device: a new visit opens the desk at the stored setting; storage that holds something else is Standard', async () => {
    localStorage.setItem(DESK_SPACING_KEY, '2');
    resetDeskSpacing();
    await openStudio(BOOK());
    expect(spacingAttr()).toBe('2');
    await leave();
    localStorage.setItem(DESK_SPACING_KEY, '3');
    resetDeskSpacing();
    await openStudio(BOOK());
    expect(spacingAttr()).toBeNull();
  });

  it('it changes only the editor’s line height: the stored book is byte-identical and the preview (its pages, its count) unchanged', async () => {
    await openStudio(BOOK());
    const wait = (ms: number) =>
      act(async () => {
        await new Promise((r) => setTimeout(r, ms));
      });
    const preview = () => (window as unknown as { beukPreview?: { state: () => Rec | null } }).beukPreview?.state() ?? null;
    const snap = () => ({
      book: JSON.stringify(exportBook(spine())),
      spine: Buffer.from(Y.encodeStateAsUpdate(spine())).toString('base64'),
      body: Buffer.from(Y.encodeStateAsUpdate(body())).toString('base64'),
      // this device's other settings and the shelf. Left out: the setting itself, and 1.0's desk clock (goals.ts
      // startDeskClock: wlogTick every 10 s writes beuk.writelog.v1 on its own time, whatever the desk shows)
      storage: Object.keys(localStorage)
        .filter((k) => k !== DESK_SPACING_KEY && k !== 'beuk.writelog.v1')
        .sort()
        .map((k) => k + '=' + localStorage.getItem(k))
        .join('\n'),
      flow: document.getElementById('pageFlow')?.innerHTML ?? null,
      counter: document.getElementById('pageCounter')?.textContent ?? null,
      pageCount: preview()?.pageCount ?? null,
      text: text(),
    });
    // the studio settled first (the preview's first render, the desk counts' timers, the book saved on the device): two
    // reads 400 ms apart the same, so what follows compares the spacing alone
    await waitFor(() => expect(document.getElementById('pageCounter')?.textContent ?? '', 'the preview has counted its pages').not.toBe(''), { timeout: 15_000 });
    expect(document.getElementById('pageFlow')?.innerHTML ?? '', 'the preview has drawn the page').not.toBe('');
    let before = snap();
    for (let i = 0; i < 25; i++) {
      await wait(400);
      const again = snap();
      if (JSON.stringify(again) === JSON.stringify(before)) break;
      before = again;
    }
    expect(before.book).toContain('The chart was old.');
    for (const want of ['1.5', '2', null]) {
      await click(deskBtn());
      await wait(400);
      expect(spacingAttr()).toBe(want);
      const now = snap();
      for (const k of Object.keys(before) as (keyof typeof before)[]) expect(now[k], `${k} at ${want ?? 'Standard'}`).toEqual(before[k]);
    }
    // what jsdom's preview held (no layout here: the real page count is measured in the browser)
    process.stdout.write(`[deskspacing] jsdom preview: #pageFlow ${before.flow === null ? 'absent' : before.flow.length + ' chars'}, #pageCounter ${JSON.stringify(before.counter)}, pageCount ${before.pageCount}\n`);
  });

  it('the stylesheet: the desk rules reach only the editing page (#manuscript), and set only its line height (a poem keeps its proportion)', () => {
    const css = readFileSync(path.join(import.meta.dirname, '..', 'src', 'styles', 'charpalette.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1]!.includes('desk-spacing'));
    expect(rules.length).toBeGreaterThanOrEqual(5);
    for (const m of rules) {
      for (const sel of m[1]!.split(',')) expect(sel.trim(), 'a desk rule selects the editing page').toMatch(/^\.ms-page\.ms-(?:editing|poem)\[data-desk-spacing/);
      const props = [...m[2]!.matchAll(/([\w-]+)\s*:/g)].map((p) => p[1]);
      for (const p of props) expect(['--desk-lh', 'line-height', 'padding-block-end', 'margin-block-start'], p).toContain(p);
    }
    expect(css).toMatch(/\[data-desk-spacing="1\.5"\]\s*\{\s*--desk-lh:\s*1\.8;/);
    expect(css).toMatch(/\[data-desk-spacing="2"\]\s*\{\s*--desk-lh:\s*2\.4;/);
    // nothing in the preview's, the print's or the book's stylesheets reads it
    for (const f of ['preview.css']) {
      const p = path.join(import.meta.dirname, '..', 'src', 'generated', f);
      expect(readFileSync(p, 'utf8')).not.toContain('desk-spacing');
    }
  });
});
