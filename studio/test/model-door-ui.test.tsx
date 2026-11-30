import 'fake-indexeddb/auto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { useEffect, useRef } from 'react';
import type { Editor } from '@tiptap/core';
import * as Y from 'yjs';
import { bodyDoc, bodyFragment, bodyKeyOf, exportBook, getMetaValue, importBook, insertSectionsAt, sectionAt, sectionKeys, setMetaValue } from '../../src/book/editor/index';
import en from '../src/generated/packs/en.json';
import { App } from '../src/App';
import { BookProvider, useBook } from '../src/book/BookProvider';
import { useMeta } from '../src/book/hooks';
import { resetSidePrefsCache } from '../src/book/sidePrefs';
import { EditorMeta } from '../src/editor/EditorMeta';
import { LocaleProvider } from '../src/i18n/LocaleProvider';
import { DialogStackProvider } from '../src/shell/Dialog';
import { ToastProvider } from '../src/shell/Toasts';

/* Agora Part 0B, Task 7, in the studio itself: what model-door.test.ts's guards hold the sources to, seen working.
   - "Name your poem" re-reads as the writer types: the text is the chapter's body doc, not under its section map.
   - A chapter whose text has not arrived in this tab is read-only (no editor), says why, and opens for writing the
     moment its text arrives (another tab's new chapter: its spine update came first).
   - An export refused for that reason says what is missing, and downloads nothing.
   - Typing in a chapter reaches the stats' and the outline's watchers (onBookUpdate), and a nested change of a book
     value (meta.title) re-renders useMeta("meta"). */

type Rec = Record<string, unknown>;
const E = en as Record<string, string>;

const BOOK = (): Rec => ({
  meta: { title: 'Door Book', author: 'A. Writer', language: 'en' },
  images: [],
  sections: [
    { id: 's1', kind: 'body', type: 'chapter', number: '1', title: 'The First', content: 'Opening words stand here at the start.' },
    { id: 's2', kind: 'body', type: 'chapter', number: '2', title: 'The Second', content: 'More words follow in the second one.' },
    { id: 's3', kind: 'body', type: 'chapter', number: '3', title: 'A Poem', mode: 'verse', content: '' },
  ],
});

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
});
afterEach(async () => {
  cleanup();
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

const backupFile = (book: unknown) => new File([JSON.stringify({ format: 'beuk-backup', version: 1, exportedAt: '2026-11-28T00:00:00.000Z', book })], 'a.beuk-backup.json', { type: 'application/json' });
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
  await settle();
}
const editor = () => (document.getElementById('manuscript') as HTMLElement & { beukEditor?: Editor }).beukEditor;
/** The open book's spine, from the open chapter's editor (bound to its body doc). */
function spine(): Y.Doc {
  const collab = editor()!.extensionManager.extensions.find((x) => x.name === 'collaboration')!;
  return bodyKeyOf((collab.options as { fragment: Y.XmlFragment }).fragment.doc!)!.spine;
}
async function openSection(i: number) {
  await act(async () => {
    fireEvent.click(document.querySelector(`#structureList .sec-item[data-index="${i}"]`)!);
  });
  await settle();
}
const toasts = () => Array.from(document.querySelectorAll('#toasts .toast')).map((x) => x.textContent || '');

/** Another tab adds a chapter at the end: the studio receives the spine's update now and the chapter's body later
 *  (as the relay can deliver them). Returns the new section's key and its body's update, to deliver it. */
function otherTabAddsChapter(y: Y.Doc, section: Rec): { key: string; body: Uint8Array } {
  const other = new Y.Doc();
  Y.applyUpdate(other, Y.encodeStateAsUpdate(y));
  const sent: Uint8Array[] = [];
  other.on('update', (u: Uint8Array) => sent.push(u));
  const [key] = insertSectionsAt(other, sectionKeys(other).length, [section]);
  const body = Y.encodeStateAsUpdate(bodyDoc(other, key!)!);
  // the spine's own update only (insertSectionsAt writes the body doc first, then the spine in one transaction)
  expect(sent).toHaveLength(1);
  act(() => Y.applyUpdate(y, sent[0]!, 'another tab'));
  return { key: key!, body };
}

describe("EditorMeta's \"no text yet\" reads the body doc", () => {
  it("re-reads as the writer types in the chapter's body doc (rev 2026-11-28): \"Name your poem\" goes", async () => {
    const y = new Y.Doc();
    importBook(BOOK(), y);
    const section = sectionAt(y, 2) as Y.Map<unknown>;
    render(
      <LocaleProvider initial="en">
        <ToastProvider>
          <EditorMeta ydoc={y} section={section} />
        </ToastProvider>
      </LocaleProvider>,
    );
    const field = () => document.getElementById('chTitle') as HTMLInputElement;
    await waitFor(() => expect(field()).not.toBeNull());
    expect(field().placeholder).toBe(E['poem.titlePh']);
    const frag = bodyFragment(y, sectionKeys(y)[2]!)!;
    act(() => {
      frag.doc!.transact(() => (frag.get(0) as Y.XmlElement).insert(0, [new Y.XmlText('A line')]));
    });
    await waitFor(() => expect(field().placeholder).toBe(E['editor.chTitlePh']));
    act(() => {
      frag.doc!.transact(() => ((frag.get(0) as Y.XmlElement).get(0) as Y.XmlText).delete(0, 6));
    });
    await waitFor(() => expect(field().placeholder).toBe(E['poem.titlePh']));
  });
});

describe('a chapter whose text has not arrived in this tab', () => {
  it('is read-only with a note saying why, and opens for writing the moment its text arrives', async () => {
    await openStudio(BOOK());
    const y = spine();
    const doc0 = Y.encodeStateAsUpdate(bodyDoc(y, sectionKeys(y)[0]!)!);
    const { key, body } = otherTabAddsChapter(y, { id: 's4', kind: 'body', type: 'chapter', number: '4', title: 'From Afar', content: 'Words typed in the other tab.' });
    await settle();
    await openSection(3);
    // no editor on it: nothing here can write into a body that has not arrived
    await waitFor(() => expect(document.getElementById('bodyNotArrived')).not.toBeNull());
    expect(document.getElementById('bodyNotArrived')!.textContent).toBe(E['next.bodyNotArrived']);
    expect(document.querySelector('#manuscript .ms-editor')).toBeNull();
    // nothing was written into its body doc meanwhile (the stray-write hazard), and no other chapter changed
    expect(bodyDoc(y, key)!.store.clients.size).toBe(0);
    expect(Y.encodeStateAsUpdate(bodyDoc(y, sectionKeys(y)[0]!)!)).toEqual(doc0);
    // the text arrives (the relay's body update): the editor opens on it, editable
    act(() => Y.applyUpdate(bodyDoc(y, key)!, body, 'another tab'));
    await waitFor(() => expect(document.querySelector('#manuscript .ms-editor')).not.toBeNull());
    expect(document.getElementById('bodyNotArrived')).toBeNull();
    expect(editor()!.isEditable).toBe(true);
    expect(editor()!.getText()).toContain('Words typed in the other tab.');
    expect((exportBook(y).sections as Rec[])[3]!.content).toBe('Words typed in the other tab.');
  }, 60_000);

  it('a backup refused for it says what is missing and downloads nothing', async () => {
    await openStudio(BOOK());
    const y = spine();
    otherTabAddsChapter(y, { id: 's4', kind: 'body', type: 'chapter', number: '4', title: 'From Afar', content: 'Words typed in the other tab.' });
    await settle();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => 'blob:test');
    await act(async () => {
      fireEvent.click(document.getElementById('btnLocalBackup')!);
    });
    await settle(50);
    expect(click).not.toHaveBeenCalled();
    const said = E['next.notArrived'].replace('{what}', 'From Afar');
    await waitFor(() => expect(toasts().some((x) => x.includes(said))).toBe(true));
  }, 60_000);
});

describe('the whole book is watched through onBookUpdate', () => {
  it("typing in a chapter fires the stats' watcher (the word count follows)", async () => {
    await openStudio(BOOK());
    const words = () => Number((document.getElementById('statWords')!.textContent || '').replace(/\D/g, ''));
    await waitFor(() => expect(words()).toBeGreaterThan(0), { timeout: 10_000 });
    const n0 = words();
    const y = spine();
    const frag = bodyFragment(y, sectionKeys(y)[1]!)!;
    act(() => {
      frag.doc!.transact(() => ((frag.get(0) as Y.XmlElement).get(0) as Y.XmlText).insert(0, 'Three new words '));
    });
    await waitFor(() => expect(words()).toBe(n0 + 3), { timeout: 10_000 });
  }, 60_000);

  it("typing in a chapter fires the outline board's watcher (its card's word count follows)", async () => {
    await openStudio(BOOK());
    await act(async () => {
      fireEvent.click(document.getElementById('tabBtnOutline')!);
    });
    await waitFor(() => expect(document.getElementById('olTitle')).not.toBeNull(), { timeout: 10_000 });
    const card = () => document.querySelector<HTMLElement>('#olRoot [data-ol="s2"]')!;
    // the card's count, as 1.0's board writes it: fmtNum(words) + " " + side.wordUnit ("w" in English)
    const count = () => Number(/^(\d+)/.exec(card().querySelector('.ol-meta')?.textContent || '')?.[1] ?? NaN);
    await waitFor(() => expect(count()).toBeGreaterThan(0));
    const n0 = count();
    const y = spine();
    const frag = bodyFragment(y, sectionKeys(y)[1]!)!;
    act(() => {
      frag.doc!.transact(() => ((frag.get(0) as Y.XmlElement).get(0) as Y.XmlText).insert(0, 'Two more '));
    });
    await waitFor(() => expect(count()).toBe(n0 + 2), { timeout: 5_000 });
  }, 60_000);

  // (useMeta's own observer and BookProvider's both go through observeMetaKeys: before, neither saw a nested change)
  it('a nested change (meta.title) re-renders useMeta("meta")', async () => {
    const renders: number[] = [];
    let api: ReturnType<typeof useBook> | null = null;
    function Probe() {
      api = useBook();
      useMeta('meta');
      const n = useRef(0);
      n.current++;
      useEffect(() => void renders.push(n.current));
      return null;
    }
    render(
      <LocaleProvider initial="en">
        <ToastProvider>
          <DialogStackProvider>
            <BookProvider>
              <Probe />
            </BookProvider>
          </DialogStackProvider>
        </ToastProvider>
      </LocaleProvider>,
    );
    await waitFor(() => expect(api!.phase).toBe('empty'), { timeout: 10_000 });
    await act(async () => {
      await api!.openBackupFile(backupFile(BOOK()));
    });
    await waitFor(() => expect(api!.phase).toBe('open'), { timeout: 20_000 });
    await settle();
    const y = api!.book!.ydoc;
    const before = renders.length;
    // meta.title only: a field of the stored meta map (no key of META itself changes)
    act(() => setMetaValue(y, 'meta', { ...(getMetaValue(y, 'meta') as Rec), title: 'A Nested Title' }));
    await settle();
    expect(renders.length).toBeGreaterThan(before);
  }, 60_000);
});

/* ---- fix round 1 (rulings R35, R36): the arrival window never takes the studio down ---- */

const TOC_BOOK = (): Rec => ({
  meta: { title: 'Contents Book', author: 'A. Writer', language: 'en' },
  images: [],
  sections: [
    { id: 't0', kind: 'front', type: 'toc', title: 'Contents', content: '' },
    { id: 's1', kind: 'body', type: 'chapter', number: '1', title: 'The First', content: 'Opening words stand here.' },
    { id: 's2', kind: 'body', type: 'chapter', number: '2', title: 'The Second', content: 'More words follow.' },
  ],
});
const arrivingE = E['next.arrivingShort'];
const waitE = (what: string) => E['next.notArrivedWait'].replace('{what}', what);

describe('R35: a display reads the book with a chapter arriving; a writer action that changes several chapters waits', () => {
  it("the review's probe: the contents page open while another tab's chapter arrives spine-first — the studio stays up, lists it arriving, then lists it", async () => {
    await openStudio(TOC_BOOK());
    const y = spine();
    await openSection(0);
    await waitFor(() => expect(document.querySelector('.gen-toc-list')).not.toBeNull(), { timeout: 10_000 });
    const entries = () => Array.from(document.querySelectorAll('.gen-toc-list li')).map((li) => li.textContent || '');
    expect(entries().some((x) => x.includes('From Afar'))).toBe(false);
    const { key, body } = otherTabAddsChapter(y, { id: 's9', kind: 'body', type: 'chapter', number: '3', title: 'From Afar', content: 'Words from the other tab.' });
    await settle(50);
    // the studio is still mounted (the outline, the contents page), and the new entry says it is arriving
    expect(document.getElementById('structureList')).not.toBeNull();
    await waitFor(() => expect(entries().find((x) => x.includes('From Afar'))).toContain(arrivingE));
    expect(document.querySelector('.panel-failed')).toBeNull();
    // the text arrives: the entry is listed as any other
    act(() => Y.applyUpdate(bodyDoc(y, key)!, body, 'another tab'));
    await waitFor(() => expect(entries().find((x) => x.includes('From Afar'))).not.toContain(arrivingE));
    expect(document.querySelector('[data-arriving]')).toBeNull();
  }, 60_000);

  it('Use on every chapter is disabled with the reason while a chapter is arriving, enabled the moment it arrives', async () => {
    await openStudio(BOOK());
    const y = spine();
    const { key, body } = otherTabAddsChapter(y, { id: 's4', kind: 'body', type: 'chapter', number: '4', title: 'From Afar', content: 'Words typed in the other tab.' });
    await settle(50);
    const every = () => document.getElementById('btnEveryChapter') as HTMLButtonElement;
    await waitFor(() => expect(every().disabled).toBe(true));
    expect(every().title).toBe(waitE('From Afar'));
    act(() => Y.applyUpdate(bodyDoc(y, key)!, body, 'another tab'));
    await waitFor(() => expect(every().disabled).toBe(false));
  }, 60_000);

  it('R37: Auto-format stays enabled while a chapter is arriving, and formats only the open chapter', async () => {
    const book = BOOK();
    (book.sections as Rec[])[0]!.content = '"Straight quotes," she said... -- and on.';
    await openStudio(book);
    const y = spine();
    const others = () => (exportBook(y, { pending: 'mark' }).sections as Rec[]).slice(1).map((s) => JSON.stringify(s));
    otherTabAddsChapter(y, { id: 's4', kind: 'body', type: 'chapter', number: '4', title: 'From Afar', content: 'Words typed in the other tab.' });
    await settle(50);
    const auto = document.getElementById('btnBeautify') as HTMLButtonElement;
    expect(auto.disabled).toBe(false);
    const before = others();
    await act(async () => {
      fireEvent.click(auto);
    });
    await settle(50);
    expect(toasts().some((x) => x.includes('Auto-Format applied'))).toBe(true);
    expect(editor()!.getText()).toContain('“'); // the open chapter's quotes are curly now
    expect(others()).toEqual(before); // no other chapter changed (the arriving one still pending)
  }, 60_000);

  it('History while a chapter is arriving: the list opens (a display read), says the count is partial, and Save waits with the reason', async () => {
    await openStudio(BOOK());
    const y = spine();
    otherTabAddsChapter(y, { id: 's4', kind: 'body', type: 'chapter', number: '4', title: 'From Afar', content: 'Words typed in the other tab.' });
    await settle(50);
    await act(async () => {
      fireEvent.click(document.getElementById('btnHistory')!);
    });
    await waitFor(() => expect(document.getElementById('btnHistSave')).not.toBeNull(), { timeout: 10_000 });
    expect(document.querySelector('#modalHistory [data-arriving="partial"]')!.textContent).toBe(E['next.partial'].replace('{what}', 'From Afar'));
    expect((document.getElementById('btnHistSave') as HTMLButtonElement).disabled).toBe(true);
    expect(document.querySelector('.panel-failed')).toBeNull();
  }, 60_000);
});

describe('R35d: a panel that throws while drawing shows a calm note, the rest of the studio stays', () => {
  it('the net catches the throw, says so, and draws the panel again on the button', async () => {
    const { PanelBoundary } = await import('../src/shell/PanelBoundary');
    let throws = true;
    const Bomb = () => {
      if (throws) throw new Error('a draw that fails');
      return <p id="bombDrawn">drawn</p>;
    };
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(
      <LocaleProvider initial="en">
        <p id="neighbour">still here</p>
        <PanelBoundary id="probe">
          <Bomb />
        </PanelBoundary>
      </LocaleProvider>,
    );
    const note = document.querySelector('.panel-failed[data-panel="probe"]')!;
    expect(note.textContent).toContain(E['next.panelFailed']);
    expect(document.getElementById('neighbour')).not.toBeNull();
    throws = false;
    await act(async () => {
      fireEvent.click(note.querySelector('button')!);
    });
    expect(document.getElementById('bombDrawn')).not.toBeNull();
    expect(document.querySelector('.panel-failed')).toBeNull();
  });
});

describe('R35c: structure and chapter operations are refused with the reason while a chapter is arriving', () => {
  it('a move and a duplicate on a book with a chapter on its way: refused, said, nothing written', async () => {
    const { loadClosure, pageToast } = await import('../src/closure/index');
    const { moveStep } = await import('../src/structure/structure');
    const { chopDuplicate } = await import('../src/chapters/chop');
    const c = await loadClosure();
    const y = new Y.Doc();
    importBook(BOOK(), y);
    // another tab's chapter: its spine update here, its body doc not (yet)
    const other = new Y.Doc();
    Y.applyUpdate(other, Y.encodeStateAsUpdate(y));
    const sent: Uint8Array[] = [];
    other.on('update', (u: Uint8Array) => sent.push(u));
    insertSectionsAt(other, sectionKeys(other).length, [{ id: 's9', kind: 'body', type: 'chapter', title: 'From Afar', content: 'Elsewhere.' }]);
    Y.applyUpdate(y, sent[0]!);
    const said: string[] = [];
    const keep = pageToast.fn;
    pageToast.fn = (m) => void said.push(m);
    try {
      let n = 0;
      y.on('update', () => n++);
      const t = (k: string, p?: Rec) => (E[k] ?? k).replace('{what}', String(p?.what ?? ''));
      const r = moveStep(c, y, 's1', 'down');
      expect(r.wrote).toBe(false);
      expect(r.refused).toBe(true);
      expect(chopDuplicate({ c, ydoc: y, t, activeId: 's1' }, 's1')).toBe(null);
      expect(said).toEqual([waitE('From Afar'), waitE('From Afar')]);
      expect(n).toBe(0);
    } finally {
      pageToast.fn = keep;
    }
  }, 60_000);
});

describe('R39: Goals and Insights draw themselves again the moment the missing chapter arrives', () => {
  for (const [room, btn, fn] of [
    ['Insights', 'btnInsights', 'computeInsights'],
    ['Goals', 'btnGoals', 'goalsRenderRoom'],
  ] as const) {
    it(`${room}: opened partial, redrawn on the arrival (no Refresh), its partial note gone`, async () => {
      const { loadClosure } = await import('../src/closure/index');
      const c = await loadClosure();
      await openStudio(BOOK());
      const y = spine();
      const { key, body } = otherTabAddsChapter(y, { id: 's4', kind: 'body', type: 'chapter', number: '4', title: 'From Afar', content: 'Words typed in the other tab, four more.' });
      await settle(50);
      await act(async () => {
        fireEvent.click(document.getElementById(btn)!);
      });
      await waitFor(() => expect(document.querySelector('[data-arriving="partial"]')).not.toBeNull(), { timeout: 10_000 });
      await settle(200);
      const spy = vi.spyOn(c.api, fn as 'computeInsights');
      act(() => Y.applyUpdate(bodyDoc(y, key)!, body, 'another tab'));
      await waitFor(() => expect(spy).toHaveBeenCalled(), { timeout: 5_000 });
      expect(document.querySelector('[data-arriving="partial"]')).toBeNull();
      expect(document.querySelector('.panel-failed')).toBeNull();
    }, 60_000);
  }
});

describe('R44: a Goals change waiting for a chapter, its book closed or replaced first: never written, and said', () => {
  const notSaved = (title: string) => E['next.goalsNotSaved'].replace('{title}', title);
  /** A book opened by the store, another tab's chapter on its way, and a goal change queued for it (not run). */
  async function queuedChange() {
    const { importToDevice } = await import('../src/book/store');
    const { loadClosure, pageToast } = await import('../src/closure/index');
    const { goalsWaiting, goalsWrite } = await import('../src/goals/goals');
    await loadClosure();
    const book = await importToDevice({ ...BOOK(), goals: { project: 50000 } });
    const y = book.ydoc;
    otherTabAddsChapter(y, { id: 's4', kind: 'body', type: 'chapter', number: '4', title: 'From Afar', content: 'Words typed in the other tab.' });
    await settle(50);
    const said: string[] = [];
    pageToast.fn = (m) => void said.push(m);
    let ran = 0;
    expect(goalsWrite(y, (c) => (ran++, c.api.goalsApply({ project: 64000 })))).toBe(false);
    expect(goalsWaiting(y)).toBe(1);
    return { book, y, said, ran: () => ran, waiting: () => goalsWaiting(y) };
  }

  it('the book closes before its chapter arrives: a toast names the book, nothing is written', async () => {
    const q = await queuedChange();
    await settle(100);
    expect(q.said).toEqual([]); // waiting, not yet lost
    await q.book.close();
    await waitFor(() => expect(q.said).toContain(notSaved('Door Book')), { timeout: 5_000 });
    expect(q.ran()).toBe(0);
    expect(q.waiting()).toBe(0);
  }, 60_000);

  it('a newer generation replaces the book before its chapter arrives: a toast names the book, nothing is written', async () => {
    const q = await queuedChange();
    q.book.markStale(); // what another tab's replace does to this generation (store: the database's versionchange)
    await waitFor(() => expect(q.said).toContain(notSaved('Door Book')), { timeout: 5_000 });
    expect(q.ran()).toBe(0);
    expect((getMetaValue(q.y, 'goals') as Rec).project).toBe(50000);
    await q.book.close();
  }, 60_000);
});

describe('R41: Goals draws from what is here, but every write waits for every chapter (then is done)', () => {
  const GOAL_BOOK = (): Rec => ({ ...BOOK(), goals: { project: 50000, deadline: '2030-06-01' } });
  /** The book's total words as 1.0 counts them, read strictly (every chapter here). */
  async function wholeTotal(y: Y.Doc): Promise<number> {
    const { loadClosure, bookState } = await import('../src/closure/index');
    const c = await loadClosure();
    const keep = c.getState();
    c.setState(bookState(c, y).state);
    const n = c.api.bookTotalWords() as number;
    c.setState(keep);
    return n;
  }
  const goals = (y: Y.Doc) => getMetaValue(y, 'goals') as Rec;
  const waitSaid = (what: string) => E['next.goalsWait'].replace('{what}', what);
  const AFAR = { id: 's4', kind: 'body', type: 'chapter', number: '4', title: 'From Afar', content: 'Words typed in the other tab, seven of them here.' };

  it("opening the room takes no start count from a partial book; the moment the chapter arrives it is taken from the whole", async () => {
    await openStudio(GOAL_BOOK());
    const y = spine();
    const { key, body } = otherTabAddsChapter(y, AFAR);
    await settle(50);
    await act(async () => {
      fireEvent.click(document.getElementById('btnGoals')!);
    });
    await waitFor(() => expect(document.getElementById('goalDeadlineInput')).not.toBeNull(), { timeout: 10_000 });
    await settle(200);
    expect(goals(y).start).toBeUndefined(); // nothing written while the chapter is on its way
    act(() => Y.applyUpdate(bodyDoc(y, key)!, body, 'another tab'));
    await waitFor(() => expect(goals(y).start).toBeDefined(), { timeout: 5_000 });
    expect((goals(y).start as Rec).w).toBe(await wholeTotal(y));
  }, 60_000);

  it('a deadline changed while a chapter is arriving waits (said), then is written with the start count of the whole book', async () => {
    const book = GOAL_BOOK();
    book.goals = { project: 50000 }; // no deadline yet: opening writes nothing
    await openStudio(book);
    const y = spine();
    await act(async () => {
      fireEvent.click(document.getElementById('btnGoals')!);
    });
    await waitFor(() => expect(document.getElementById('goalDeadlineInput')).not.toBeNull(), { timeout: 10_000 });
    await settle(200);
    const { key, body } = otherTabAddsChapter(y, AFAR);
    await settle(50);
    const dl = document.getElementById('goalDeadlineInput') as HTMLInputElement;
    await act(async () => {
      dl.value = '2030-06-01';
      fireEvent.change(dl);
    });
    await settle(50);
    expect(toasts()).toContain(waitSaid('From Afar'));
    expect(goals(y).deadline || '').toBe(''); // not written while the chapter is on its way
    act(() => Y.applyUpdate(bodyDoc(y, key)!, body, 'another tab'));
    await waitFor(() => expect(goals(y).deadline).toBe('2030-06-01'), { timeout: 5_000 });
    expect((goals(y).start as Rec).w).toBe(await wholeTotal(y));
  }, 60_000);

  it('R43: a goal changed while a chapter is arriving, the room then closed: stored the moment the chapter arrives, and the room shows the stored value', async () => {
    const book = GOAL_BOOK();
    book.goals = { project: 50000 }; // no deadline: opening writes nothing
    await openStudio(book);
    const y = spine();
    await act(async () => {
      fireEvent.click(document.getElementById('btnGoals')!);
    });
    await waitFor(() => expect(document.getElementById('goalProjectInput')).not.toBeNull(), { timeout: 10_000 });
    await settle(200);
    const { key, body } = otherTabAddsChapter(y, AFAR);
    await settle(50);
    const pj = document.getElementById('goalProjectInput') as HTMLInputElement;
    const dl = document.getElementById('goalDeadlineInput') as HTMLInputElement;
    await act(async () => {
      pj.value = '64000';
      fireEvent.change(pj);
    });
    await act(async () => {
      dl.value = '2031-03-01';
      fireEvent.change(dl);
    });
    await settle(50);
    expect(toasts()).toContain(waitSaid('From Afar'));
    expect(goals(y).project).toBe(50000); // not written while the chapter is on its way
    // the writer closes the room; the change is the book's, not the room's
    await act(async () => {
      fireEvent.click(document.getElementById('btnCloseGoals')!);
    });
    await waitFor(() => expect(document.getElementById('goalProjectInput')).toBeNull());
    act(() => Y.applyUpdate(bodyDoc(y, key)!, body, 'another tab'));
    await waitFor(() => expect(goals(y).project).toBe(64000), { timeout: 5_000 });
    expect(goals(y).deadline).toBe('2031-03-01');
    expect((goals(y).start as Rec).w).toBe(await wholeTotal(y)); // the deadline's start count: the whole book's
    // reopened, the room shows what is stored
    await act(async () => {
      fireEvent.click(document.getElementById('btnGoals')!);
    });
    await waitFor(() => expect(document.getElementById('goalProjectInput')).not.toBeNull(), { timeout: 10_000 });
    await settle(100);
    expect((document.getElementById('goalProjectInput') as HTMLInputElement).value).toBe('64000');
    expect((document.getElementById('goalDeadlineInput') as HTMLInputElement).value).toBe('2031-03-01');
  }, 60_000);

  it("Clear tracking while a chapter is arriving waits (said; no confirm yet); once it arrives it asks, and the new baseline is the whole book's total", async () => {
    await openStudio(GOAL_BOOK());
    const y = spine();
    await act(async () => {
      fireEvent.click(document.getElementById('btnGoals')!);
    });
    await waitFor(() => expect(document.getElementById('btnGoalClearData')).not.toBeNull(), { timeout: 10_000 });
    await settle(200);
    const { key, body } = otherTabAddsChapter(y, AFAR);
    await settle(50);
    await act(async () => {
      fireEvent.click(document.getElementById('btnGoalClearData')!);
    });
    await settle(50);
    expect(toasts()).toContain(waitSaid('From Afar'));
    expect(document.getElementById('btnConfirmYes')).toBeNull();
    act(() => Y.applyUpdate(bodyDoc(y, key)!, body, 'another tab'));
    await waitFor(() => expect(document.getElementById('btnConfirmYes')).not.toBeNull(), { timeout: 5_000 });
    await act(async () => {
      fireEvent.click(document.getElementById('btnConfirmYes')!);
    });
    await settle(100);
    const { loadClosure } = await import('../src/closure/index');
    const c = await loadClosure();
    expect((c.vars.wlog as { base: number }).base).toBe(await wholeTotal(y));
  }, 60_000);
});

describe('Task 8 (R34, R35b): the EPUB export and the import while a chapter is arriving: a reason, never a throw or a partial copy', () => {
  const FAR = { id: 's4', kind: 'body', type: 'chapter', number: '4', title: 'From Afar', content: 'Words typed in the other tab.' };
  const waitSaid = E['next.notArrivedWait'].replace('{what}', 'From Afar');
  const isOpen = () => !!document.getElementById('modalExport')?.classList.contains('open');
  async function exportReady() {
    await waitFor(() => expect(document.getElementById('btnExport')?.getAttribute('aria-disabled')).toBeNull(), { timeout: 20_000 });
  }

  it("Export book: not opened while the chapter is on its way, the reason said; opened the moment it arrives", async () => {
    await openStudio(BOOK());
    await exportReady();
    const y = spine();
    const { key, body } = otherTabAddsChapter(y, FAR);
    await settle();
    await act(async () => {
      fireEvent.click(document.getElementById('btnExport')!);
    });
    await settle();
    expect(isOpen()).toBe(false);
    expect(toasts().some((x) => x.includes(waitSaid))).toBe(true);
    act(() => Y.applyUpdate(bodyDoc(y, key)!, body, 'another tab'));
    await settle();
    await act(async () => {
      fireEvent.click(document.getElementById('btnExport')!);
    });
    await waitFor(() => expect(isOpen()).toBe(true));
  }, 60_000);

  it("the export screen open when a chapter goes on its way: Download EPUB is stopped before 1.0's listener, the reason said; it runs once the chapter is here", async () => {
    await openStudio(BOOK());
    await exportReady();
    await act(async () => {
      fireEvent.click(document.getElementById('btnExport')!);
    });
    await waitFor(() => expect(isOpen()).toBe(true));
    const y = spine();
    const { key, body } = otherTabAddsChapter(y, FAR);
    await settle();
    const offline = E['epub.offline'];
    await act(async () => {
      fireEvent.click(document.getElementById('btnBuildEpub')!);
    });
    await settle(20);
    expect(toasts().some((x) => x.includes(waitSaid))).toBe(true);
    expect(toasts().some((x) => x.includes(offline))).toBe(false); // 1.0's buildEpub never ran
    act(() => Y.applyUpdate(bodyDoc(y, key)!, body, 'another tab'));
    await settle();
    await act(async () => {
      fireEvent.click(document.getElementById('btnBuildEpub')!);
    });
    // 1.0's buildEpub ran on the whole book (no shelf in the test: it says it is offline)
    await waitFor(() => expect(toasts().some((x) => x.includes(offline))).toBe(true));
  }, 60_000);

  it('Import Document while the chapter is on its way (and stays so): nothing imported, nothing asked, the reason said', async () => {
    await openStudio(BOOK());
    await waitFor(() => expect(document.getElementById('btnImport')?.getAttribute('aria-disabled')).toBeNull(), { timeout: 20_000 });
    const y = spine();
    otherTabAddsChapter(y, FAR);
    await settle();
    const before = JSON.stringify(exportBook(y, { pending: 'mark' }));
    const input = document.getElementById('fileInput') as HTMLInputElement;
    Object.defineProperty(input, 'files', { configurable: true, value: [new File(['# Elsewhere\n\nA manuscript from a file.'], 'elsewhere.md', { type: 'text/markdown' })] });
    await act(async () => void fireEvent.change(input));
    // (the import first waits a few seconds for the chapter, import.ts deskSettled; it never comes here)
    await waitFor(() => expect(toasts().some((x) => x.includes(waitSaid))).toBe(true), { timeout: 8000 });
    expect(document.body.textContent).not.toContain(E['import.replaceTitle']);
    expect(JSON.stringify(exportBook(y, { pending: 'mark' }))).toBe(before);
  }, 60_000);
});

describe('Task 8 fix round 1 (R47, R48): the writer can always leave; a waiting Export says why; Import is wired for whichever book is open', () => {
  const isOpen = () => !!document.getElementById('modalExport')?.classList.contains('open');
  const said = (title: string) => E['next.notArrivedWait'].replace('{what}', title);
  async function exportReady() {
    await waitFor(() => expect(document.getElementById('btnExport')?.getAttribute('aria-disabled')).toBeNull(), { timeout: 20_000 });
  }
  async function openExport() {
    await act(async () => {
      fireEvent.click(document.getElementById('btnExport')!);
    });
    await waitFor(() => expect(isOpen()).toBe(true));
  }
  const chapter = (n: number) => ({ id: `far${n}`, kind: 'body', type: 'chapter', number: String(3 + n), title: `Far ${n}`, content: `Text ${n} from the other tab.` });

  it('R47: with a chapter on its way, Close, Escape and a click on the backdrop each close the export screen; an export action only says why', async () => {
    await openStudio(BOOK());
    await exportReady();
    const y = spine();
    const leave: [string, () => void][] = [
      ['Close', () => fireEvent.click(document.getElementById('btnCloseExport')!)],
      ['Escape', () => fireEvent.keyDown(document.getElementById('btnBuildEpub')!, { key: 'Escape' })],
      ['backdrop', () => fireEvent.click(document.getElementById('modalExport')!)],
    ];
    let n = 0;
    for (const [how, act0] of leave) {
      await openExport();
      n++;
      const { key, body } = otherTabAddsChapter(y, chapter(n));
      await settle();
      // an export action waits: the reason, nothing else (1.0's buildEpub never ran: no offline / sign-in word)
      await act(async () => {
        fireEvent.click(document.getElementById('btnBuildEpub')!);
      });
      await settle(20);
      expect(toasts().some((x) => x.includes(said(`Far ${n}`))), how).toBe(true);
      expect(toasts().some((x) => x.includes(E['epub.offline']!) || x.includes(E['epub.signin']!)), how).toBe(false);
      expect(isOpen(), how).toBe(true);
      // the writer leaves
      await act(async () => act0());
      await settle();
      expect(isOpen(), how).toBe(false);
      act(() => Y.applyUpdate(bodyDoc(y, key)!, body, 'another tab'));
      await settle();
    }
  }, 90_000);

  it('R48: a book opened with a chapter missing — Export says why (its title, and when pressed); Import is wired at once (it never waits on the book) and refuses with the reason', async () => {
    const { importToDevice, bodyDbName, dbNameFor } = await import('../src/book/store');
    const b = await importToDevice(BOOK());
    const key = sectionKeys(b.ydoc)[1]!;
    const name = bodyDbName(b.id, b.epoch, key);
    await b.close();
    await new Promise<void>((res) => {
      const r = indexedDB.deleteDatabase(name);
      r.onsuccess = r.onerror = r.onblocked = () => res();
    });
    // final fix wave (R62): a chapter whose body is nowhere on this device and that no tab holds is marked arrived as
    // an empty chapter at open. This test is about a chapter still on its way, so another tab holds the generation: it
    // answers the presence ping (an empty update, as a tab with nothing to add) and never sends the chapter's text
    const other = new BroadcastChannel(dbNameFor(b.id, b.epoch));
    other.onmessage = (e: MessageEvent) => {
      if ((e.data as { probe?: unknown } | null)?.probe !== undefined) other.postMessage({ d: '', u: Y.encodeStateAsUpdate(new Y.Doc()) });
    };
    onTestFinished(() => other.close());
    render(
      <LocaleProvider initial="en">
        <App />
      </LocaleProvider>,
    );
    // the book opens without the second chapter's text (its body: nowhere on this device; the other tab does not send it)
    await waitFor(() => expect(document.querySelectorAll('#structureList .sec-item').length).toBe(3), { timeout: 20_000 });
    const why = said('The Second');
    const ex = () => document.getElementById('btnExport')!;
    await waitFor(() => expect(ex().getAttribute('title')).toBe(why), { timeout: 10_000 });
    expect(ex().getAttribute('aria-disabled')).toBe('true');
    await act(async () => {
      fireEvent.click(ex());
    });
    await waitFor(() => expect(toasts().some((x) => x.includes(why))).toBe(true));
    expect(isOpen()).toBe(false);
    // Import is wired at once (never waiting on this book), and refuses with the reason
    await waitFor(() => expect(document.getElementById('btnImport')?.getAttribute('aria-disabled')).toBeNull(), { timeout: 20_000 });
    const input = document.getElementById('fileInput') as HTMLInputElement;
    const md = () => new File(['# Elsewhere\n\nA manuscript from a file.'], 'elsewhere.md', { type: 'text/markdown' });
    Object.defineProperty(input, 'files', { configurable: true, value: [md()] });
    const before = toasts().filter((x) => x.includes(why)).length;
    await act(async () => void fireEvent.change(input));
    await waitFor(() => expect(toasts().filter((x) => x.includes(why)).length).toBeGreaterThan(before), { timeout: 8000 });
    expect(document.body.textContent).not.toContain(E['import.replaceTitle']);
    // (switching to another book in this state is itself refused while the chapter is missing — a backup, a new book
    // and the sample each take a snapshot of this book first — so nothing here waits on this book: Import was wired
    // while it was open, and stays wired whatever book comes next)
  }, 90_000);
});

describe('Task 8 fix round 2 (R50): the import report can always be left while a chapter is on its way', () => {
  it("its Escape and its Close leave it; Keep, an action, waits with the reason", async () => {
    await openStudio(BOOK());
    await waitFor(() => expect(document.getElementById('btnImport')?.getAttribute('aria-disabled')).toBeNull(), { timeout: 20_000 });
    const isReport = () => !!document.getElementById('modalImportReport')?.classList.contains('open');
    const importMd = async () => {
      const input = document.getElementById('fileInput') as HTMLInputElement;
      Object.defineProperty(input, 'files', { configurable: true, value: [new File(['# Elsewhere\n\nA manuscript from a file.'], 'elsewhere.md', { type: 'text/markdown' })] });
      await act(async () => void fireEvent.change(input));
      await waitFor(() => expect(document.body.textContent).toContain(E['import.replaceTitle']), { timeout: 8000 });
      const yes = Array.from(document.querySelectorAll('button')).find((x) => x.textContent === E['import.replaceYes'])!;
      await act(async () => void fireEvent.click(yes));
      await waitFor(() => expect(isReport()).toBe(true), { timeout: 20_000 });
      await waitFor(() => expect(document.querySelector('#manuscript .ms-editor')).not.toBeNull(), { timeout: 20_000 });
      await settle(20);
    };
    await importMd();
    const y = spine();
    const far = (n: number) => ({ id: `ir${n}`, kind: 'body', type: 'chapter', number: String(9 + n), title: `Away ${n}`, content: `Away text ${n}.` });
    const { key, body } = otherTabAddsChapter(y, far(1));
    await settle();
    // an action of the report waits, with the reason
    await act(async () => void fireEvent.click(document.getElementById('btnIrKeep')!));
    await settle(20);
    expect(toasts().some((x) => x.includes(E['next.notArrivedWait']!.replace('{what}', 'Away 1')))).toBe(true);
    expect(isReport()).toBe(true);
    // Escape (the dialog stack, from inside the report) leaves it
    await act(async () => void fireEvent.keyDown(document.getElementById('btnIrKeep')!, { key: 'Escape' }));
    await settle();
    expect(isReport()).toBe(false);
    act(() => Y.applyUpdate(bodyDoc(y, key)!, body, 'another tab'));
    await settle();
    // again, and its Close ("Open my book") leaves it
    await act(async () => void fireEvent.click(document.getElementById('btnIrReopen')!));
    await waitFor(() => expect(isReport()).toBe(true));
    otherTabAddsChapter(y, far(2));
    await settle();
    await act(async () => void fireEvent.click(document.getElementById('btnIrClose')!));
    await settle();
    expect(isReport()).toBe(false);
  }, 90_000);
});

describe("the book viewer (merged from main, #84) while a chapter is on its way: the reason, never 'nothing to show'", () => {
  const FAR = { id: 's4', kind: 'body', type: 'chapter', number: '4', title: 'From Afar', content: 'Words typed in the other tab.' };
  const waitSaid = E['next.notArrivedWait'].replace('{what}', 'From Afar');
  const stateText = () => document.querySelector('#modalBookViewer .bv-state p')?.textContent ?? '';

  async function exportOpen() {
    await openStudio(BOOK());
    await waitFor(() => expect(document.getElementById('btnExport')?.getAttribute('aria-disabled')).toBeNull(), { timeout: 20_000 });
    await act(async () => void fireEvent.click(document.getElementById('btnExport')!));
    await waitFor(() => expect(document.getElementById('modalExport')?.classList.contains('open')).toBe(true));
  }

  it('the export screen open, another tab adds a chapter: "Read the whole book on screen" is stopped by the export guard with the reason; once it arrives the viewer opens', async () => {
    await exportOpen();
    const y = spine();
    const { key, body } = otherTabAddsChapter(y, FAR);
    await settle();
    await act(async () => void fireEvent.click(document.getElementById('btnProofRead')!));
    await settle(20);
    expect(document.getElementById('modalBookViewer')).toBeNull();
    expect(toasts().some((x) => x.includes(waitSaid))).toBe(true);
    act(() => Y.applyUpdate(bodyDoc(y, key)!, body, 'another tab'));
    await settle();
    await act(async () => void fireEvent.click(document.getElementById('btnProofRead')!));
    await waitFor(() => expect(document.querySelector('#modalBookViewer .bv-viewer')).not.toBeNull(), { timeout: 20_000 });
  }, 60_000);

  it('the chapter goes on its way after the click but before the viewer is built: the reason, not proof.empty', async () => {
    await exportOpen();
    const y = spine();
    await act(async () => void fireEvent.click(document.getElementById('btnProofRead')!));
    // the viewer builds after the next paint (BookViewer afterPaint): the chapter leaves in between
    otherTabAddsChapter(y, FAR);
    await waitFor(() => expect(['', E['proof.preparing']]).not.toContain(stateText()), { timeout: 10_000 });
    expect(stateText()).toBe(waitSaid);
  }, 60_000);
});
