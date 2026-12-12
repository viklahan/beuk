import 'fake-indexeddb/auto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import * as Y from 'yjs';
import { exportBook, importBook } from '../../src/book/editor/index';
import { readBook } from '../../src/book/read';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { App } from '../src/App';
import { resetSidePrefsCache } from '../src/book/sidePrefs';
import { importToDevice } from '../src/book/store';
import { loadClosure, setClosureLang, setClosureT, type Closure } from '../src/closure/index';
import { LocaleProvider } from '../src/i18n/LocaleProvider';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { desk } from '../src/environment/page';
import { boardEdit, boardState, type BoardUi } from '../src/outline/board';
import { covReset, covRun, covUi } from '../src/covenant/covenant';
import { backupClicked } from './backup-wait';

/* BEUK:threaddetail (Job D): a plot thread is a fuller record. Optional `summary` (<= 400 characters) and `entries`
   (Covenant entry ids, <= 30), each stored only when it holds something, a stale id dropped on load. The cleaning
   rule is 1.0's (olCleanThreadSummary / olCleanThreadEntries / olNormalize in client/index.html), reached here
   through the generated closure. The panel is the Outline Grid's; the Covenant entry lists its threads; deleting an
   entry removes its id from every thread in the same write. */

type Rec = Record<string, unknown>;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
let c: Closure;

beforeAll(async () => {
  const rect = { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) };
  Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => rect as DOMRect;
  Element.prototype.scrollIntoView = () => undefined;
  document.elementFromPoint = () => null;
  c = await loadClosure();
  setClosureT(t);
  setClosureLang('en');
});
beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('beuk.tour.v1', 'done');
  resetSidePrefsCache();
  covReset();
  Object.assign(c.api.bibleUi, { sel: null, mode: 'entry', query: '', detail: false, filter: 'all', merge: null });
  c.vars.bibleSeries = null;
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

const SECS = (): Rec[] => [
  { id: 'tdc1', kind: 'body', type: 'chapter', number: '1', title: 'The Quay', subtitle: '', content: 'At dawn Mara walked to the quay where Captain Hale was waiting. The ferry from Gullwick was late.' },
  { id: 'tdc2', kind: 'body', type: 'chapter', number: '2', title: 'Crossing', subtitle: '', content: 'They left Gullwick behind, and Mara watched the gulls. Captain Hale said nothing.' },
];
const ENTRIES = (): Rec[] => [
  { id: 'e-mara', type: 'character', name: 'Mara' },
  { id: 'e-hale', type: 'character', name: 'Captain Hale' },
  { id: 'e-gull', type: 'place', name: 'Gullwick' },
];
const book = (extra: Rec = {}): Rec => ({ meta: { title: 'Threads', author: 'Fixture', language: 'en', langSource: 'manual' }, sections: SECS(), images: [], ...extra });
const outline = (threads: Rec[], more: Rec = {}): Rec => ({ tags: [], filters: [], threads, ...more });
const open = (doc: Rec) => {
  const y = new Y.Doc();
  importBook(doc, y);
  return y;
};
const onDesk = (doc: Rec) => {
  const y = open(doc);
  desk.ydoc = y;
  desk.active = null;
  covReset();
  return y;
};
const threadsOf = (y: Y.Doc) => ((exportBook(y).outline as Rec | undefined)?.threads ?? []) as Rec[];
const UI: BoardUi = { view: 'grid', matter: false, status: [], tags: [], savedId: null, tagsOpen: false, fieldsOpen: false };
const edit = <R,>(y: Y.Doc, fn: () => R) => boardEdit(c, y, UI, fn).value;

describe('the cleaning rule (1.0\'s olNormalize, through the closure)', () => {
  it('caps the summary at 400 characters, strips control characters, trims, and stores nothing for an empty summary', () => {
    const out = c.api.olNormalize(
      outline([
        { id: 'a', name: 'Long', colour: 1, summary: '  ' + 'x'.repeat(500) + '  ' },
        { id: 'b', name: 'Control', colour: 2, summary: 'ab\u0000c\u0007d\u001fe' },
        { id: 'c', name: 'Blank', colour: 3, summary: '   \u0000  ' },
        { id: 'd', name: 'Number', colour: 4, summary: 42 },
        { id: 'e', name: 'Exact', colour: 5, summary: 'y'.repeat(400) },
      ]),
      [],
      [],
    );
    expect(out.threads[0]!.summary).toBe('x'.repeat(400));
    expect(out.threads[1]!.summary).toBe('abcde');
    expect('summary' in out.threads[2]!).toBe(false);
    expect(out.threads[3]!.summary).toBe('42');
    expect(out.threads[4]!.summary).toBe('y'.repeat(400));
    expect(c.api.OL_THREAD_SUMMARY_MAX).toBe(400);
  });

  it('caps entries at 30, keeps first-seen order, drops duplicates, non-strings and empty ids, and stores nothing for an empty list', () => {
    const ids = Array.from({ length: 40 }, (_, i) => 'ent-' + i);
    const out = c.api.olNormalize(
      outline([
        { id: 'a', name: 'Many', colour: 0, entries: ['ent-5', ...ids, 'ent-5', 7, null, '', '   ', ' ent-6 '] },
        { id: 'b', name: 'None', colour: 1, entries: [] },
        { id: 'c', name: 'Junk', colour: 2, entries: 'ent-1' },
        { id: 'd', name: 'Nothing', colour: 3, entries: [7, '', null] },
      ]),
      [],
      ids,
    );
    expect(out.threads[0]!.entries).toEqual(['ent-5', ...ids.filter((x) => x !== 'ent-5').slice(0, 29)]);
    expect(out.threads[0]!.entries).toHaveLength(30);
    for (const i of [1, 2, 3]) expect('entries' in out.threads[i]!).toBe(false);
    expect(c.api.OL_THREAD_ENTRIES_MAX).toBe(30);
  });

  it('drops ids that no longer name an entry (a Set or an array of valid ids), and the key goes when none are left', () => {
    const src = () => outline([{ id: 'a', name: 'A', colour: 0, entries: ['e-mara', 'ghost', 'e-gull'] }, { id: 'b', name: 'B', colour: 1, entries: ['ghost-1', 'ghost-2'] }]);
    for (const valid of [new Set(['e-mara', 'e-gull']), ['e-mara', 'e-gull']]) {
      const out = c.api.olNormalize(src(), [], valid);
      expect(out.threads[0]!.entries).toEqual(['e-mara', 'e-gull']);
      expect('entries' in out.threads[1]!).toBe(false);
    }
  });

  it('loading a book: board state drops ids that name no Covenant entry and keeps the ones that do', () => {
    const y = open(book({ bible: { entries: ENTRIES() }, outline: outline([{ id: 'th-a', name: 'The letter', colour: 2, summary: 'Who sealed it.', entries: ['e-mara', 'gone-1', 'e-hale', 'gone-2'] }]) }));
    const st = boardState(c, y);
    expect((st.outline as { threads: Rec[] }).threads).toEqual([{ id: 'th-a', name: 'The letter', colour: 2, summary: 'Who sealed it.', entries: ['e-mara', 'e-hale'] }]);
  });

  it('loading a book with a 600-character summary and 35 real entries gives 400 characters and 30 ids', () => {
    const many = Array.from({ length: 35 }, (_, i) => ({ id: 'bx-' + i, type: 'thing', name: 'Thing ' + i }));
    const y = open(book({ bible: { entries: many }, outline: outline([{ id: 'th-a', name: 'Big', colour: 0, summary: 's'.repeat(600), entries: many.map((e) => e.id) }]) }));
    const th = (boardState(c, y).outline as { threads: Rec[] }).threads[0]!;
    expect(th.summary).toBe('s'.repeat(400));
    expect(th.entries).toEqual(many.slice(0, 30).map((e) => e.id));
  });

  it('a book with no Covenant at all drops every entry id, and the thread keeps its name and colour', () => {
    const y = open(book({ outline: outline([{ id: 'th-a', name: 'The letter', colour: 2, entries: ['e-mara'] }]) }));
    expect((boardState(c, y).outline as { threads: Rec[] }).threads).toEqual([{ id: 'th-a', name: 'The letter', colour: 2 }]);
  });
});

describe('olUpdateThread (the panel\'s one write)', () => {
  const base = () => open(book({ bible: { entries: ENTRIES() }, outline: outline([{ id: 'th-a', name: 'The letter', colour: 2 }]) }));

  it('sets the summary, trims it, caps it at 400, and removes the key when it is cleared', () => {
    const y = base();
    expect(edit(y, () => c.api.olUpdateThread('th-a', { summary: '  It is sealed.  ' }))).toBe(true);
    expect(threadsOf(y)[0]).toEqual({ id: 'th-a', name: 'The letter', colour: 2, summary: 'It is sealed.' });
    expect(edit(y, () => c.api.olUpdateThread('th-a', { summary: 'z'.repeat(450) }))).toBe(true);
    expect(threadsOf(y)[0]!.summary).toBe('z'.repeat(400));
    expect(edit(y, () => c.api.olUpdateThread('th-a', { summary: '   ' }))).toBe(true);
    expect(threadsOf(y)[0]).toEqual({ id: 'th-a', name: 'The letter', colour: 2 });
  });

  it('sets the entries (stale ids dropped, duplicates dropped) and removes the key when the list empties', () => {
    const y = base();
    expect(edit(y, () => c.api.olUpdateThread('th-a', { entries: ['e-gull', 'nope', 'e-mara', 'e-gull'] }))).toBe(true);
    expect(threadsOf(y)[0]!.entries).toEqual(['e-gull', 'e-mara']);
    expect(edit(y, () => c.api.olUpdateThread('th-a', { entries: [] }))).toBe(true);
    expect('entries' in threadsOf(y)[0]!).toBe(false);
  });

  it('refuses an empty name, an out-of-range colour and an unknown thread, and reports no change as false without writing', () => {
    const y = base();
    const before = JSON.stringify(exportBook(y));
    expect(edit(y, () => c.api.olUpdateThread('th-a', { name: '   ' }))).toBe(false);
    expect(edit(y, () => c.api.olUpdateThread('th-a', { colour: 99 }))).toBe(false);
    expect(edit(y, () => c.api.olUpdateThread('th-a', { colour: -1 }))).toBe(false);
    expect(edit(y, () => c.api.olUpdateThread('nope', { summary: 'x' }))).toBe(false);
    expect(edit(y, () => c.api.olUpdateThread('th-a', {}))).toBe(false);
    expect(edit(y, () => c.api.olUpdateThread('th-a', { name: 'The letter', colour: 2, summary: '' }))).toBe(false);
    expect(JSON.stringify(exportBook(y))).toBe(before);
  });

  it('renames and recolours in one patch, cleaning the name as every thread name is cleaned', () => {
    const y = base();
    expect(edit(y, () => c.api.olUpdateThread('th-a', { name: '  The   sealed   letter ', colour: 5 }))).toBe(true);
    expect(threadsOf(y)[0]).toEqual({ id: 'th-a', name: 'The sealed letter', colour: 5 });
  });

  it('keeps every section\'s thread notes when the detail changes', () => {
    const secs = SECS();
    secs[0]!.threads = { 'th-a': 'She finds it.' };
    const y = open(book({ sections: secs, bible: { entries: ENTRIES() }, outline: outline([{ id: 'th-a', name: 'The letter', colour: 2 }]) }));
    edit(y, () => c.api.olUpdateThread('th-a', { summary: 'S', entries: ['e-mara'] }));
    expect((exportBook(y).sections as Rec[])[0]!.threads).toEqual({ 'th-a': 'She finds it.' });
  });
});

describe('a book that does not use the new fields saves as before', () => {
  const PLAIN = () => outline([{ id: 'th-a', name: 'The letter', colour: 2 }, { id: 'th-b', name: 'The storm', colour: 4 }]);

  it('export of a book with plain threads has exactly {id, name, colour} per thread and no summary or entries key anywhere', () => {
    const y = open(book({ bible: { entries: ENTRIES() }, outline: PLAIN() }));
    const out = exportBook(y);
    expect((out.outline as Rec).threads).toEqual([{ id: 'th-a', name: 'The letter', colour: 2 }, { id: 'th-b', name: 'The storm', colour: 4 }]);
    expect(JSON.stringify(out.outline)).not.toMatch(/"summary"|"entries"/);
  });

  it('a no-op board edit, and a thread added through the board, write threads as {id, name, colour} only', () => {
    const y = open(book({ bible: { entries: ENTRIES() }, outline: PLAIN() }));
    const before = JSON.stringify(exportBook(y));
    edit(y, () => undefined);
    expect(JSON.stringify(exportBook(y))).toBe(before);
    edit(y, () => c.api.olAddThread('The tide'));
    const added = threadsOf(y);
    expect(added.map((x) => Object.keys(x))).toEqual([['id', 'name', 'colour'], ['id', 'name', 'colour'], ['id', 'name', 'colour']]);
    expect(added.slice(0, 2)).toEqual(PLAIN().threads);
  });

  it('setting detail and clearing it again restores the saved book byte for byte', () => {
    const y = open(book({ bible: { entries: ENTRIES() }, outline: PLAIN() }));
    const before = JSON.stringify(exportBook(y));
    edit(y, () => c.api.olUpdateThread('th-a', { summary: 'Something', entries: ['e-mara', 'e-hale'] }));
    expect(JSON.stringify(exportBook(y))).not.toBe(before);
    edit(y, () => c.api.olUpdateThread('th-a', { summary: '', entries: [] }));
    expect(JSON.stringify(exportBook(y))).toBe(before);
  });

  it('1.0\'s serializer packs a plain thread as {id, name, colour} and a detailed one with its summary and entries', () => {
    const y = open(book({ bible: { entries: ENTRIES() }, outline: outline([{ id: 'th-a', name: 'A', colour: 1 }, { id: 'th-b', name: 'B', colour: 2, summary: 'Why', entries: ['e-gull'] }]) }));
    const packed = boardEdit(c, y, UI, () => c.api.olBookPack()).value as { threads: Rec[] };
    expect(packed.threads).toEqual([{ id: 'th-a', name: 'A', colour: 1 }, { id: 'th-b', name: 'B', colour: 2, summary: 'Why', entries: ['e-gull'] }]);
  });

  it('readBook accepts the new fields (status ok) and the saved book round-trips them unchanged', () => {
    const doc = book({ bible: { entries: ENTRIES() }, outline: outline([{ id: 'th-a', name: 'A', colour: 1, summary: 'Why', entries: ['e-gull', 'e-mara'] }]) });
    expect(readBook(doc).status).toBe('ok');
    const y = open(doc);
    expect(threadsOf(y)).toEqual([{ id: 'th-a', name: 'A', colour: 1, summary: 'Why', entries: ['e-gull', 'e-mara'] }]);
    expect(threadsOf(open(exportBook(y)))).toEqual(threadsOf(y));
  });

  it('the manuscript never carries the thread detail: 1.0\'s section serializer and the book\'s text are equal with and without it', () => {
    const plain = open(book({ bible: { entries: ENTRIES() }, outline: PLAIN() }));
    const rich = open(book({ bible: { entries: ENTRIES() }, outline: outline([{ id: 'th-a', name: 'The letter', colour: 2, summary: 'UNIQUE-SUMMARY-TEXT', entries: ['e-mara'] }, { id: 'th-b', name: 'The storm', colour: 4 }]) }));
    expect(JSON.stringify(exportBook(rich).sections)).toBe(JSON.stringify(exportBook(plain).sections));
    expect(JSON.stringify(exportBook(rich).sections)).not.toContain('UNIQUE-SUMMARY-TEXT');
  });
});

describe('deleting a Covenant entry updates the threads in the same write', () => {
  const threads = () => [
    { id: 'th-a', name: 'The letter', colour: 2, summary: 'Sealed.', entries: ['e-mara', 'e-hale'] },
    { id: 'th-b', name: 'The storm', colour: 4, entries: ['e-hale'] },
    { id: 'th-c', name: 'The ferry', colour: 5, entries: ['e-mara', 'e-gull'] },
    { id: 'th-d', name: 'No one', colour: 6 },
  ];
  const make = () => {
    const secs = SECS();
    secs[0]!.threads = { 'th-a': 'Note A', 'th-b': 'Note B' };
    return onDesk(book({ sections: secs, bible: { entries: ENTRIES() }, outline: outline(threads()) }));
  };

  it('removes the id from every thread that lists it, drops the key where nothing is left, and leaves the other threads, summaries and notes alone', () => {
    const y = make();
    covUi.toast = () => undefined;
    covRun((cc) => cc.api.bibleDelete('e-hale'));
    expect(threadsOf(y)).toEqual([
      { id: 'th-a', name: 'The letter', colour: 2, summary: 'Sealed.', entries: ['e-mara'] },
      { id: 'th-b', name: 'The storm', colour: 4 },
      { id: 'th-c', name: 'The ferry', colour: 5, entries: ['e-mara', 'e-gull'] },
      { id: 'th-d', name: 'No one', colour: 6 },
    ]);
    expect(((exportBook(y).bible as Rec).entries as Rec[]).map((e) => e.id)).toEqual(['e-mara', 'e-gull']);
    expect((exportBook(y).sections as Rec[])[0]!.threads).toEqual({ 'th-a': 'Note A', 'th-b': 'Note B' });
  });

  it('is one write: the Covenant entry and the thread lists change in a single Yjs transaction', () => {
    const y = make();
    covUi.toast = () => undefined;
    let updates = 0;
    y.on('update', () => updates++);
    covRun((cc) => cc.api.bibleDelete('e-mara'));
    expect(updates).toBe(1);
    expect(((exportBook(y).bible as Rec).entries as Rec[]).map((e) => e.id)).toEqual(['e-hale', 'e-gull']);
    expect(threadsOf(y).map((x) => x.entries)).toEqual([['e-hale'], ['e-hale'], ['e-gull'], undefined]);
  });

  it('the toast\'s Undo puts the id back in each thread at its old place', () => {
    const y = make();
    const before = JSON.stringify(threadsOf(y));
    let undo: (() => void) | null = null;
    covUi.toast = (_m, _i, action) => {
      undo = action!.onClick;
    };
    covRun((cc) => cc.api.bibleDelete('e-mara'));
    expect(JSON.stringify(threadsOf(y))).not.toBe(before);
    expect(undo).toBeTruthy();
    undo!();
    expect(JSON.stringify(threadsOf(y))).toBe(before);
    expect(((exportBook(y).bible as Rec).entries as Rec[]).map((e) => e.id)).toContain('e-mara');
  });

  it('deleting the last entry that a thread lists leaves the thread, with no entries key', () => {
    const y = onDesk(book({ bible: { entries: ENTRIES() }, outline: outline([{ id: 'th-a', name: 'Solo', colour: 1, entries: ['e-gull'] }]) }));
    covUi.toast = () => undefined;
    covRun((cc) => cc.api.bibleDelete('e-gull'));
    expect(threadsOf(y)).toEqual([{ id: 'th-a', name: 'Solo', colour: 1 }]);
  });

  it('deleting an entry no thread lists writes no outline change', () => {
    const y = onDesk(book({ bible: { entries: [...ENTRIES(), { id: 'e-free', type: 'thing', name: 'Lamp' }] }, outline: outline(threads()) }));
    covUi.toast = () => undefined;
    const before = JSON.stringify(threadsOf(y));
    covRun((cc) => cc.api.bibleDelete('e-free'));
    expect(JSON.stringify(threadsOf(y))).toBe(before);
  });

  it('deleting a plot thread still removes every section\'s note for it, and leaves the other threads\' entries', () => {
    const secs = SECS();
    secs[0]!.threads = { 'th-a': 'Note A', 'th-b': 'Note B' };
    secs[1]!.threads = { 'th-a': 'Later A' };
    const y = open(book({ sections: secs, bible: { entries: ENTRIES() }, outline: outline(threads()) }));
    edit(y, () => c.api.olDeleteThread('th-a'));
    expect(threadsOf(y).map((x) => x.id)).toEqual(['th-b', 'th-c', 'th-d']);
    const out = exportBook(y).sections as Rec[];
    expect(out[0]!.threads).toEqual({ 'th-b': 'Note B' });
    expect('threads' in out[1]!).toBe(false);
    expect(threadsOf(y)[0]!.entries).toEqual(['e-hale']);
  });
});

/* ---- the screens, in the studio ---- */
async function studioWith(doc: Rec) {
  await importToDevice(doc);
  const r = render(
    <LocaleProvider initial="en">
      <App />
    </LocaleProvider>,
  );
  await waitFor(() => expect(document.getElementById('btnBible')!.getAttribute('aria-disabled')).toBeNull(), { timeout: 20_000 });
  return r;
}
async function exported(): Promise<Rec> {
  let blob: Blob | null = null;
  const sp = [
    vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => ((blob = b as Blob), 'blob:x')),
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined),
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined),
  ];
  await backupClicked(() => fireEvent.click(document.getElementById('btnLocalBackup')!));
  sp.forEach((s) => s.mockRestore());
  return (JSON.parse(await (blob as unknown as Blob).text()) as { book: Rec }).book;
}
const savedThreads = async () => ((await exported()).outline as Rec).threads as Rec[];
async function openGrid() {
  await act(async () => {
    fireEvent.click(document.getElementById('tabBtnOutline')!);
  });
  await waitFor(() => expect(document.getElementById('olTitle')).not.toBeNull(), { timeout: 10_000 });
  await act(async () => {
    fireEvent.click(document.querySelector('[data-olview="grid"]')!);
  });
  await waitFor(() => expect(document.querySelector('[data-olth-detail]')).not.toBeNull());
}
const headerBtn = (id: string) => document.querySelector<HTMLButtonElement>(`[data-olth-detail="${id}"]`)!;
const panel = () => document.getElementById('olThreadPanel');
const field = (id: string) => document.getElementById(id) as HTMLInputElement | HTMLTextAreaElement;
const typeAndBlur = async (el: HTMLInputElement | HTMLTextAreaElement, v: string) => {
  await act(async () => {
    fireEvent.change(el, { target: { value: v } });
  });
  await act(async () => {
    fireEvent.blur(el);
  });
};
const UIDOC = () =>
  book({
    bible: { entries: ENTRIES() },
    outline: outline([
      { id: 'th-a', name: 'The letter', colour: 2, summary: 'Who sealed it.', entries: ['e-mara'] },
      { id: 'th-b', name: 'The storm', colour: 4 },
    ]),
  });

describe('the thread panel in the Outline Grid', { timeout: 90_000 }, () => {
  it('a thread header opens the panel for that thread: its name, summary with a count, colour and the Covenant entries, checked where involved', async () => {
    await studioWith(UIDOC());
    await openGrid();
    expect(panel()).toBeNull();
    const hb = headerBtn('th-a');
    expect(hb.getAttribute('aria-expanded')).toBe('false');
    expect(hb.getAttribute('aria-label')).toBe(t('td.openPanelFor', { name: 'The letter' }));
    expect(hb.getAttribute('title')).toBe('Who sealed it.');
    await act(async () => {
      fireEvent.click(hb);
    });
    expect(panel()!.getAttribute('aria-label')).toBe(t('td.panelAria', { name: 'The letter' }));
    expect(panel()!.getAttribute('data-olth-panel')).toBe('th-a');
    expect(headerBtn('th-a').getAttribute('aria-expanded')).toBe('true');
    expect(field('olThEditName').value).toBe('The letter');
    expect(field('olThEditSummary').value).toBe('Who sealed it.');
    expect(panel()!.textContent).toContain('14 / 400');
    expect(document.querySelectorAll('[data-olth-colour]').length).toBe(c.api.OL_TAG_COLOURS);
    expect(document.querySelector('[data-olth-colour="2"]')!.getAttribute('aria-pressed')).toBe('true');
    const boxes = [...document.querySelectorAll<HTMLInputElement>('[data-olth-entry]')];
    expect(boxes.map((b) => [b.getAttribute('data-olth-entry'), b.checked])).toEqual([['e-mara', true], ['e-hale', false], ['e-gull', false]]);
    expect(headerBtn('th-a').textContent).toContain('1');
  });

  it('opening the panel and closing it (button, then Escape) writes nothing to the book', async () => {
    await studioWith(UIDOC());
    await openGrid();
    const before = JSON.stringify(await exported());
    await act(async () => {
      fireEvent.click(headerBtn('th-a'));
    });
    await act(async () => {
      fireEvent.click(document.getElementById('olThreadClose')!);
    });
    expect(panel()).toBeNull();
    await act(async () => {
      fireEvent.click(headerBtn('th-b'));
    });
    expect(panel()!.getAttribute('data-olth-panel')).toBe('th-b');
    await act(async () => {
      fireEvent.keyDown(panel()!, { key: 'Escape' });
    });
    expect(panel()).toBeNull();
    expect(JSON.stringify(await exported())).toBe(before);
  });

  it('edits to name, colour, summary and entries are saved in the book, each as one change', async () => {
    await studioWith(UIDOC());
    await openGrid();
    await act(async () => {
      fireEvent.click(headerBtn('th-b'));
    });
    await typeAndBlur(field('olThEditName'), 'The great storm');
    await act(async () => {
      fireEvent.click(document.querySelector('[data-olth-colour="6"]')!);
    });
    await typeAndBlur(field('olThEditSummary'), '  Wind rises.  ');
    await act(async () => {
      fireEvent.click(document.querySelector('[data-olth-entry="e-gull"]')!);
    });
    await act(async () => {
      fireEvent.click(document.querySelector('[data-olth-entry="e-hale"]')!);
    });
    expect((await savedThreads())[1]).toEqual({ id: 'th-b', name: 'The great storm', colour: 6, summary: 'Wind rises.', entries: ['e-gull', 'e-hale'] });
    expect((await savedThreads())[0]).toEqual({ id: 'th-a', name: 'The letter', colour: 2, summary: 'Who sealed it.', entries: ['e-mara'] });
  });

  it('Undo reverts each edit in turn: entries, summary, colour, then name; the button is gone when nothing is left', async () => {
    await studioWith(UIDOC());
    await openGrid();
    await act(async () => {
      fireEvent.click(headerBtn('th-b'));
    });
    expect(document.getElementById('olThUndo')).toBeNull();
    await typeAndBlur(field('olThEditName'), 'Renamed');
    await act(async () => {
      fireEvent.click(document.querySelector('[data-olth-colour="1"]')!);
    });
    await typeAndBlur(field('olThEditSummary'), 'Rain');
    await act(async () => {
      fireEvent.click(document.querySelector('[data-olth-entry="e-hale"]')!);
    });
    expect((await savedThreads())[1]).toEqual({ id: 'th-b', name: 'Renamed', colour: 1, summary: 'Rain', entries: ['e-hale'] });
    const undo = async () => {
      await act(async () => {
        fireEvent.click(document.getElementById('olThUndo')!);
      });
    };
    await undo();
    expect((await savedThreads())[1]).toEqual({ id: 'th-b', name: 'Renamed', colour: 1, summary: 'Rain' });
    await undo();
    expect((await savedThreads())[1]).toEqual({ id: 'th-b', name: 'Renamed', colour: 1 });
    await undo();
    expect((await savedThreads())[1]).toEqual({ id: 'th-b', name: 'Renamed', colour: 4 });
    await undo();
    expect((await savedThreads())[1]).toEqual({ id: 'th-b', name: 'The storm', colour: 4 });
    expect(document.getElementById('olThUndo')).toBeNull();
  });

  it('renaming from the header\'s own field is an edit with the same Undo', async () => {
    await studioWith(UIDOC());
    await openGrid();
    await act(async () => {
      fireEvent.click(headerBtn('th-b'));
    });
    const inp = document.querySelector<HTMLInputElement>('[data-olthname="th-b"]')!;
    await act(async () => {
      fireEvent.change(inp, { target: { value: 'Gale' } });
      fireEvent.blur(inp);
    });
    expect((await savedThreads())[1]!.name).toBe('Gale');
    await act(async () => {
      fireEvent.click(document.getElementById('olThUndo')!);
    });
    expect((await savedThreads())[1]!.name).toBe('The storm');
  });

  it('the summary box holds at most 400 characters and shows its count', async () => {
    await studioWith(UIDOC());
    await openGrid();
    await act(async () => {
      fireEvent.click(headerBtn('th-b'));
    });
    expect(field('olThEditSummary').getAttribute('maxlength')).toBe('400');
    await typeAndBlur(field('olThEditSummary'), 'q'.repeat(450));
    expect(((await savedThreads())[1]!.summary as string).length).toBe(400);
    expect(panel()!.textContent).toContain('400 / 400');
  });

  it('with 30 entries chosen, the unchecked ones are disabled and the checked ones can still be cleared', async () => {
    const many = Array.from({ length: 32 }, (_, i) => ({ id: 'bx-' + i, type: 'thing', name: 'Thing ' + i }));
    await studioWith(book({ bible: { entries: many }, outline: outline([{ id: 'th-a', name: 'Big', colour: 0, entries: many.slice(0, 30).map((e) => e.id) }]) }));
    await openGrid();
    await act(async () => {
      fireEvent.click(headerBtn('th-a'));
    });
    const boxes = [...document.querySelectorAll<HTMLInputElement>('[data-olth-entry]')];
    expect(boxes.filter((b) => b.checked).length).toBe(30);
    expect(boxes.filter((b) => !b.checked).map((b) => b.disabled)).toEqual([true, true]);
    expect(boxes.filter((b) => b.checked).every((b) => !b.disabled)).toBe(true);
    await act(async () => {
      fireEvent.click(document.querySelector('[data-olth-entry="bx-0"]')!);
    });
    expect(((await savedThreads())[0]!.entries as string[]).length).toBe(29);
    expect(document.querySelector<HTMLInputElement>('[data-olth-entry="bx-30"]')!.disabled).toBe(false);
  });

  it('a book with no Covenant entries shows the empty line and a button that opens the Covenant', async () => {
    await studioWith(book({ outline: outline([{ id: 'th-a', name: 'The letter', colour: 2 }]) }));
    await openGrid();
    await act(async () => {
      fireEvent.click(headerBtn('th-a'));
    });
    expect(panel()!.textContent).toContain(t('td.entriesEmpty'));
    expect(document.querySelector('[data-olth-entry]')).toBeNull();
    const openBtn = [...panel()!.querySelectorAll('button')].find((b) => b.textContent === t('td.openCovenant'))!;
    await act(async () => {
      fireEvent.click(openBtn);
    });
    await waitFor(() => expect(document.querySelector('#modalBible .bib-modal')).not.toBeNull());
  });

  it('deleting the open thread closes its panel and removes the thread and its notes', async () => {
    const secs = SECS();
    secs[0]!.threads = { 'th-b': 'Storm note' };
    await studioWith({ ...UIDOC(), sections: secs });
    await openGrid();
    await act(async () => {
      fireEvent.click(headerBtn('th-b'));
    });
    await act(async () => {
      fireEvent.click(document.querySelector('[data-olthdel="th-b"]')!);
    });
    expect(panel()).toBeNull();
    const out = await exported();
    expect(((out.outline as Rec).threads as Rec[]).map((x) => x.id)).toEqual(['th-a']);
    expect((out.sections as Rec[])[0]!.threads).toBeUndefined();
  });
});

describe('the Covenant entry lists its plot threads', { timeout: 90_000 }, () => {
  const doc = () =>
    book({
      bible: { entries: ENTRIES() },
      outline: outline([
        { id: 'th-a', name: 'The letter', colour: 2, summary: 'Who sealed it.', entries: ['e-mara', 'e-hale'] },
        { id: 'th-b', name: 'The storm', colour: 4, entries: ['e-hale'] },
        { id: 'th-c', name: 'The ferry', colour: 5 },
      ]),
    });
  async function openEntry(id: string) {
    fireEvent.click(document.getElementById('btnBible')!);
    await waitFor(() => expect(document.querySelector('#bibList')?.childNodes.length).toBeGreaterThan(0), { timeout: 20_000 });
    await act(async () => {
      (document.querySelector(`.bib-item[data-bib-id="${id}"]`) as HTMLElement).click();
    });
    await waitFor(() => expect(document.getElementById('bibFName')).not.toBeNull());
  }

  it('shows a "Plot threads" section with a button per thread the entry is part of, in the book\'s order, with the summary as its tooltip', async () => {
    await studioWith(doc());
    await openEntry('e-hale');
    const sec = document.getElementById('bibThreads')!;
    expect(sec.querySelector('h3')!.textContent).toBe(t('td.covenantHeading'));
    const chips = [...sec.querySelectorAll<HTMLButtonElement>('[data-bib-thread]')];
    expect(chips.map((b) => [b.getAttribute('data-bib-thread'), b.textContent, b.getAttribute('title')])).toEqual([
      ['th-a', 'The letter', 'Who sealed it.'],
      ['th-b', 'The storm', null],
    ]);
    expect(chips.every((b) => b.tagName === 'BUTTON' && b.getAttribute('type') === 'button')).toBe(true);
  });

  it('shows only the threads this entry is part of, and no section at all for an entry in none', async () => {
    await studioWith(doc());
    await openEntry('e-mara');
    expect([...document.querySelectorAll('#bibThreads [data-bib-thread]')].map((b) => b.getAttribute('data-bib-thread'))).toEqual(['th-a']);
    await act(async () => {
      document.getElementById('btnBibBack')!.click();
    });
    await act(async () => {
      (document.querySelector('.bib-item[data-bib-id="e-gull"]') as HTMLElement).click();
    });
    await waitFor(() => expect((document.getElementById('bibFName') as HTMLInputElement).value).toBe('Gullwick'));
    expect(document.getElementById('bibThreads')).toBeNull();
  });

  it('a thread button closes the Covenant and opens the Outline Grid with that thread\'s panel', async () => {
    await studioWith(doc());
    await openEntry('e-hale');
    await act(async () => {
      document.querySelector<HTMLElement>('#bibThreads [data-bib-thread="th-b"]')!.click();
    });
    await waitFor(() => expect(document.getElementById('modalBible')).toBeNull());
    await waitFor(() => expect(document.getElementById('olThreadPanel')).not.toBeNull(), { timeout: 10_000 });
    expect(document.getElementById('olThreadPanel')!.getAttribute('data-olth-panel')).toBe('th-b');
    expect(document.querySelector('[data-olview="grid"]')!.getAttribute('aria-pressed')).toBe('true');
    expect(field('olThEditName').value).toBe('The storm');
  });

  it('deleting the entry in the room removes its id from every thread in the saved book', async () => {
    await studioWith(doc());
    await openEntry('e-hale');
    await act(async () => {
      document.getElementById('btnBibDelete')!.click();
    });
    await waitFor(() => expect(document.querySelector('.bib-item[data-bib-id="e-hale"]')).toBeNull());
    const out = await exported();
    expect(((out.bible as Rec).entries as Rec[]).map((e) => e.id)).toEqual(['e-mara', 'e-gull']);
    expect((out.outline as Rec).threads).toEqual([
      { id: 'th-a', name: 'The letter', colour: 2, summary: 'Who sealed it.', entries: ['e-mara'] },
      { id: 'th-b', name: 'The storm', colour: 4 },
      { id: 'th-c', name: 'The ferry', colour: 5 },
    ]);
  });
});

describe('a series book: a thread keeps its links to the series Covenant while that Covenant is not loaded', () => {
  // The series Covenant arrives later (on a timer), or never while offline or signed out; its entries are not in the
  // book's own Covenant. Until it is here an id cannot be judged stale, so it is kept (1.0's loose-link rule,
  // bibleNormalize); once it is here, an id that names nothing is dropped as before.
  const SERIES = (): Rec => ({ meta: { title: 'Threads', author: 'Fixture', language: 'en', langSource: 'manual', series: 'The Salt Road' } });
  const seriesBook = () => open({ ...book({ bible: { entries: ENTRIES() }, outline: outline([{ id: 'th-a', name: 'The letter', colour: 2, entries: ['e-mara', 's-ferryman'] }]) }), ...SERIES() });

  it('loading the board and editing another field keep the series entry id', () => {
    const y = seriesBook();
    expect((boardState(c, y).outline as { threads: Rec[] }).threads[0]!.entries).toEqual(['e-mara', 's-ferryman']);
    expect(edit(y, () => c.api.olUpdateThread('th-a', { summary: 'Who sealed it.' }))).toBe(true);
    expect(threadsOf(y)[0]!.entries).toEqual(['e-mara', 's-ferryman']);
  });

  it('once the series Covenant is loaded, its entry stays and an id naming nothing is dropped', () => {
    const y = open({ ...book({ bible: { entries: ENTRIES() }, outline: outline([{ id: 'th-a', name: 'The letter', colour: 2, entries: ['e-mara', 's-ferryman', 'gone-1'] }]) }), ...SERIES() });
    c.vars.bibleSeries = { key: 'the salt road', name: 'The Salt Road', doc: { entries: [{ id: 's-ferryman', type: 'character', name: 'The Ferryman', scope: 'series' }] } } as never;
    expect((boardState(c, y).outline as { threads: Rec[] }).threads[0]!.entries).toEqual(['e-mara', 's-ferryman']);
  });
});
