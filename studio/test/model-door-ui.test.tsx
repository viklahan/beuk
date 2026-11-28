import 'fake-indexeddb/auto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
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
