import 'fake-indexeddb/auto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import type { Editor } from '@tiptap/core';
import * as Y from 'yjs';
import { BLOBS, BLOB_MARKS, bodyFragment, bodyKeyOf, exportBook, getMetaValue, sectionKeys, shaOfData } from '../../src/book/editor/index';
import { App } from '../src/App';
import { resetSidePrefsCache } from '../src/book/sidePrefs';
import { BLOB_GC_MS, bookOf, importToDevice, openGeneration, type OpenBook } from '../src/book/store';
import { loadClosure, type Closure } from '../src/closure/index';
import { covReset, covRun } from '../src/covenant/covenant';
import { createChapterEditor } from '../src/editor/createEditor';
import { EditorMeta } from '../src/editor/EditorMeta';
import { desk } from '../src/environment/page';
import { deleteSnapshot, live, saveNamed } from '../src/history/history';
import { LocaleProvider } from '../src/i18n/LocaleProvider';
import { nbState, nowIso, writeNotes } from '../src/notebook/notebook';
import { removePictures } from '../src/pictures/imagelib';
import { addPicture, bytesToBase64, readPictureFile, sectionMapById } from '../src/pictures/pictures';
import { DialogStackProvider } from '../src/shell/Dialog';
import { ToastProvider } from '../src/shell/Toasts';
import { backupClicked } from './backup-wait';

/* Agora Part 0B, Task 10: two tabs on one device, end to end in jsdom.

   THE TWO TABS. jsdom cannot host two whole studios in one document: the 1.0 closure, the desk (`desk.ydoc`), the
   Covenant session, the dialog stack and the page's ids are each one per page. So, per test:
   - tab A is the whole studio (`<App/>`), opened on the book from this device the way a reload opens it (the book's
     generation imported first, then the studio opens the remembered book: its own OpenBook, its own channel);
   - tab B is a second OpenBook on the same generation (store.ts openGeneration, as a second tab's BookProvider opens
     it), driven through the same entry points the studio's own controls call (named per test), and where the control
     is a component that runs on any book (EditorMeta: the chapter settings, the art rows), through that component,
     rendered for tab B's book.
   The two sync as the studio syncs: the store's per-document relay over Node's BroadcastChannel, each tab persisting
   through y-indexeddb on fake-indexeddb.

   "AT ONCE". Both tabs make their change before either has received the other's: tab B's channel is held (what it
   sends and what reaches it wait, in order, `gate`), both changes are made, and only then is it let go, both ways.
   Each test checks, before letting go, that neither tab holds the other's change. */

type Rec = Record<string, unknown>;

const FAKE_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
/** A PNG (1.0's sniff reads its header: 1 × 1) with `n` more bytes after it: big enough for the picture store to hold
 *  its bytes by hash (PIC_MIN, 1,024 base64 characters), distinct per seed. */
function pngFile(name: string, seed: number, n = 1500): { file: File; data: string } {
  const head = Uint8Array.from(atob(FAKE_PNG), (ch) => ch.charCodeAt(0));
  const bytes = new Uint8Array(head.length + n);
  bytes.set(head);
  let x = (seed * 2654435761) >>> 0;
  for (let i = head.length; i < bytes.length; i++) {
    x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0;
    bytes[i] = x & 255;
  }
  return { file: new File([bytes], name, { type: 'image/png' }), data: bytesToBase64(bytes) };
}

const SECTIONS = (): Rec[] => [
  { id: 's1', kind: 'body', type: 'chapter', number: '1', title: 'The First', dropCap: false, content: 'Opening words stand here at the start.' },
  { id: 's2', kind: 'body', type: 'chapter', number: '2', title: 'The Second', content: 'More words follow in the second one.' },
  { id: 's3', kind: 'body', type: 'chapter', number: '3', title: 'The Third', content: 'A third chapter closes the book.' },
];
/** A book with no notebook, no Covenant, no History and (unless `extra` says) no pictures. */
const BOOK = (extra: Rec = {}): Rec => ({ meta: { title: 'Two Tabs', author: 'A. Writer', language: 'en' }, sections: SECTIONS(), ...extra });

let c: Closure;
beforeAll(async () => {
  const rect = { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) };
  Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => rect as DOMRect;
  Element.prototype.scrollIntoView = () => undefined;
  document.elementFromPoint = () => null;
  c = await loadClosure();
});
const open: OpenBook[] = [];
const editors: Editor[] = [];
beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('beuk.tour.v1', 'done');
  resetSidePrefsCache();
  covReset();
});
afterEach(async () => {
  for (const e of editors.splice(0)) if (!e.isDestroyed) e.destroy();
  cleanup();
  vi.restoreAllMocks();
  covReset();
  for (const b of open.splice(0)) await b.close();
  localStorage.clear();
  for (const d of await indexedDB.databases()) {
    if (!d.name) continue;
    await new Promise<void>((res) => {
      const r = indexedDB.deleteDatabase(d.name!);
      r.onsuccess = r.onerror = r.onblocked = () => res();
    });
  }
});

const settle = (ms = 0) =>
  act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
/** Wait until `ok()` holds (the relay, IndexedDB); fails after 8 s. */
async function until(ok: () => boolean, what: string, got?: () => unknown): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (ok()) return;
    await settle(20);
  }
  throw new Error(`timed out waiting for ${what}` + (got ? `; got ${JSON.stringify(got())}` : ''));
}
const $ = (id: string) => document.getElementById(id) as HTMLInputElement;
const click = async (el: Element | null) => {
  expect(el).not.toBeNull();
  await act(async () => void fireEvent.click(el!));
};
const typeIn = (el: HTMLInputElement, v: string, ev: 'input' | 'change' = 'input') =>
  act(() => {
    el.value = v;
    el.dispatchEvent(new Event(ev, { bubbles: true }));
  });
const toasts = () => [...document.querySelectorAll('#toasts .toast')].map((x) => x.textContent || '');
const editor = () => (document.getElementById('manuscript') as HTMLElement & { beukEditor?: Editor }).beukEditor!;
/** Tab A's spine: the studio's open chapter editor is bound to a body doc of it. */
function studioSpine(): Y.Doc {
  const collab = editor().extensionManager.extensions.find((x) => x.name === 'collaboration')!;
  return bodyKeyOf((collab.options as { fragment: Y.XmlFragment }).fragment.doc!)!.spine;
}

/** Tab B's channel, held on demand: while held, what tab B sends and what reaches it wait, in order; let go, what it
 *  sent is posted and what reached it is received, as the store's own handler receives it. The store's code is not
 *  touched: only the moment its messages travel. */
function gate(b: OpenBook): { hold: () => void; release: (after?: () => void) => void; held: () => number; inbox: () => number } {
  const ch = (b as unknown as { channel: BroadcastChannel }).channel;
  const receive = ch.onmessage as (e: MessageEvent) => void;
  const post = ch.postMessage.bind(ch);
  let holding = false;
  const inbox: MessageEvent[] = [];
  const outbox: unknown[] = [];
  ch.onmessage = (e: MessageEvent) => (holding ? void inbox.push(e) : receive.call(ch, e));
  ch.postMessage = (m: unknown) => (holding ? void outbox.push(m) : post(m));
  return {
    hold: () => void (holding = true),
    held: () => inbox.length + outbox.length,
    inbox: () => inbox.length,
    /** `after` runs in the same act as the delivery: after the updates are applied, before React draws again (an
     *  event already queued behind the message, handled by the components as they were last drawn). */
    release: (after?: () => void) => {
      holding = false;
      for (const m of outbox.splice(0)) post(m);
      act(() => {
        for (const e of inbox.splice(0)) receive.call(ch, e);
        after?.();
      });
    },
  };
}
/** Type into an input as the writer does (its value, then the input event), with no act of its own. */
const typeRaw = (el: HTMLInputElement, v: string) => {
  el.value = v;
  el.dispatchEvent(new Event('input', { bubbles: true }));
};
/** Tab B's Covenant code: covRun on tab B's book, the desk pointed at it for this one synchronous call. */
function covRunOnB<T>(b: OpenBook, fn: (cc: Closure) => T): T | undefined {
  const keep = { ydoc: desk.ydoc, active: desk.active };
  desk.ydoc = b.ydoc;
  desk.active = null;
  try {
    return covRun(fn);
  } finally {
    desk.ydoc = keep.ydoc;
    desk.active = keep.active;
  }
}

/** Tab A: the studio, opened on the book from this device. Tab B: the same generation opened again. */
async function twoTabs(book: Rec): Promise<{ a: OpenBook; b: OpenBook; g: ReturnType<typeof gate> }> {
  const imported = await importToDevice(book);
  const { id, epoch } = imported;
  await imported.close();
  render(
    <LocaleProvider initial="en">
      <App />
    </LocaleProvider>,
  );
  await waitFor(() => expect(document.querySelector('#manuscript .ms-editor')).not.toBeNull(), { timeout: 20_000 });
  await settle();
  const a = bookOf(studioSpine())!;
  expect([a.id, a.epoch]).toEqual([id, epoch]);
  const b = await openGeneration(id, epoch, { remember: false });
  if (!b) throw new Error('tab B did not open');
  open.push(b);
  await settle(200); // the hellos are answered
  expect(JSON.stringify(exportBook(b.ydoc))).toBe(JSON.stringify(exportBook(a.ydoc)));
  return { a, b, g: gate(b) };
}
/** A third tab, opened from the device after both wrote: what the device holds. */
async function fromDevice(a: OpenBook): Promise<Rec> {
  await settle(150);
  const t = await openGeneration(a.id, a.epoch, { remember: false });
  if (!t) throw new Error('nothing on the device');
  open.push(t);
  await t.bodiesReady;
  return t.export();
}
/** Tab A's backup, downloaded through its own button (Export a backup). */
async function backupOfA(): Promise<Rec> {
  let blob: Blob | null = null;
  const sp = [
    vi.spyOn(URL, 'createObjectURL').mockImplementation((x) => ((blob = x as Blob), 'blob:x')),
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined),
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined),
  ];
  await backupClicked(() => fireEvent.click(document.getElementById('btnLocalBackup')!));
  sp.forEach((s) => s.mockRestore());
  return (JSON.parse(await (blob as unknown as Blob).text()) as { book: Rec }).book;
}
/** EditorMeta (the chapter settings, with the art rows) for one chapter of tab B's book, in a container of its own. */
function settingsOfB(b: OpenBook, sectionId: string) {
  const host = document.body.appendChild(document.createElement('div'));
  const r = render(
    <LocaleProvider initial="en">
      <ToastProvider>
        <DialogStackProvider>
          <EditorMeta ydoc={b.ydoc} section={sectionMapById(b.ydoc, sectionId)!} />
        </DialogStackProvider>
      </ToastProvider>
    </LocaleProvider>,
    { container: host },
  );
  return { q: (sel: string) => host.querySelector(sel) as HTMLInputElement | null, unmount: () => (r.unmount(), host.remove()) };
}
const sections = (e: Rec) => e.sections as Rec[];
const byId = (e: Rec, id: string) => sections(e).find((s) => s.id === id)!;
const view = (y: Y.Doc) => exportBook(y) as Rec;

describe('two tabs on one device: everything each writes is kept', { timeout: 90_000 }, () => {
  it('Review Focus 3: a book with no notebook; each tab adds the first note at once: both notes in both tabs and in the export', async () => {
    const { a, b, g } = await twoTabs(BOOK());
    expect('notebook' in view(a.ydoc)).toBe(false);
    const notes = (y: Y.Doc) => ((getMetaValue(y, 'notebook') as { notes?: Rec[] } | undefined)?.notes ?? []).map((n) => n.title).sort();
    g.hold();
    // tab A: the Notebook, New note, its title typed (NotebookDialog: nbNew, then the title's writeNotes)
    await click($('btnNotebook'));
    await waitFor(() => expect($('nbList')).not.toBeNull(), { timeout: 20_000 });
    act(() => $('btnNbNew').click());
    await waitFor(() => expect(document.activeElement?.id).toBe('nbTitle'), { timeout: 5000 });
    await typeIn($('nbTitle'), 'From tab A');
    // tab B: what its New note does (nbNew: writeNotes against the state its notebook loaded, the new note first)
    const sb = nbState(c, b.ydoc);
    writeNotes(c, b.ydoc, sb, [{ id: 'noteB', title: 'From tab B', body: '', at: nowIso() }, ...sb.notebook.notes]);
    expect([notes(a.ydoc), notes(b.ydoc)]).toEqual([['From tab A'], ['From tab B']]); // neither has the other's yet
    expect(g.held()).toBeGreaterThan(0);
    g.release();
    await until(() => notes(a.ydoc).length === 2 && notes(b.ydoc).length === 2, 'both notes in both tabs');
    for (const y of [a.ydoc, b.ydoc]) expect(notes(y)).toEqual(['From tab A', 'From tab B']);
    // tab A's own list shows both
    await waitFor(() => expect(document.querySelectorAll('#nbList [data-nb]').length).toBe(2));
    // fix round 1 (I10-2): tab A writes again from a notebook loaded BEFORE another change of tab B's arrived. Tab A's
    // channel is held; tab B adds a second note; the moment it reaches tab A, before the dialog draws again, the writer
    // retitles A's note in the dialog as it was last drawn (its notes, its state: without B's second note)
    const ga = gate(a);
    ga.hold();
    const sb2 = nbState(c, b.ydoc);
    writeNotes(c, b.ydoc, sb2, [{ id: 'noteB2', title: 'Again from tab B', body: '', at: nowIso() }, ...sb2.notebook.notes]);
    await until(() => ga.inbox() > 0, "tab B's second note on its way to tab A");
    expect($('nbTitle').value).toBe('From tab A');
    ga.release(() => {
      expect(notes(a.ydoc)).toContain('Again from tab B'); // it has arrived in the book…
      expect(document.querySelectorAll('#nbList [data-nb]').length).toBe(2); // …and the dialog has not drawn it yet
      typeRaw($('nbTitle'), 'From tab A, retitled');
    });
    const three = ['Again from tab B', 'From tab A, retitled', 'From tab B'];
    await until(() => JSON.stringify(notes(a.ydoc)) === JSON.stringify(three) && JSON.stringify(notes(b.ydoc)) === JSON.stringify(three), 'all three notes in both tabs', () => ({ A: notes(a.ydoc), B: notes(b.ydoc) }));
    await settle(100);
    for (const y of [a.ydoc, b.ydoc]) expect(notes(y)).toEqual(three);
    await waitFor(() => expect(document.querySelectorAll('#nbList [data-nb]').length).toBe(3));
    // and the export: tab A's backup download, tab B's export, and what the device holds
    for (const doc of [await backupOfA(), b.export(), await fromDevice(a)]) {
      expect(((doc.notebook as { notes: Rec[] }).notes).map((n) => n.title).sort()).toEqual(three);
    }
    expect(JSON.stringify(view(a.ydoc))).toBe(JSON.stringify(view(b.ydoc)));
  });

  it('Review Focus 3: the first Covenant entry in each tab at once: both', async () => {
    const { a, b, g } = await twoTabs(BOOK());
    expect('bible' in view(a.ydoc)).toBe(false);
    const names = (y: Y.Doc) => ((getMetaValue(y, 'bible') as { entries?: Rec[] } | undefined)?.entries ?? []).map((e) => e.name).sort();
    g.hold();
    // tab B first, with tab A's room still closed: 1.0's own New entry (the room's btnBibNew → bibleNewEntry) through
    // covRun on tab B's book (the desk pointed at it for the call), and the name set on the entry as the name field's
    // handler sets it; covRun writes when the call returns
    covRunOnB(b, (cc) => {
      const e = cc.api.bibleNewEntry() as Rec | null;
      if (e) e.name = 'Hale';
    });
    expect(desk.ydoc).toBe(a.ydoc);
    // tab A: the room, New entry, the name typed (written after the room's 300 ms of quiet)
    await click($('btnBible'));
    await waitFor(() => expect($('btnBibNew')).not.toBeNull(), { timeout: 20_000 });
    act(() => $('btnBibNew').click());
    await waitFor(() => expect(document.activeElement?.id).toBe('bibFName'));
    await typeIn($('bibFName'), 'Mara');
    await settle(400);
    expect([names(a.ydoc), names(b.ydoc)]).toEqual([['Mara'], ['Hale']]); // neither has the other's yet
    g.release();
    await until(() => names(a.ydoc).length === 2 && names(b.ydoc).length === 2, 'both entries in both tabs');
    for (const y of [a.ydoc, b.ydoc]) expect(names(y)).toEqual(['Hale', 'Mara']);
    // tab A's room lists both once it draws again (an open room does not redraw on another tab's change, as on main:
    // CovenantHost's observer moves the marks only), here closed and opened again
    const listed = () => [...document.querySelectorAll('#bibList .bib-item .bib-item-name')].map((x) => x.textContent).sort();
    expect(listed()).toEqual(['Mara']);
    await click($('btnCloseBible'));
    await waitFor(() => expect(document.getElementById('modalBible')).toBeNull());
    await click($('btnBible'));
    await waitFor(() => expect(listed()).toEqual(['Hale', 'Mara']), { timeout: 10_000 });
    // fix round 1 (I10-2): tab A writes again from a session loaded BEFORE another change of tab B's arrived. Mara's
    // card open in A's room; tab B's channel held; tab B renames Hale (its own covRun); tab A types Mara's new name
    // (the room's typing: held for 300 ms, in a session built from A's book without B's rename); tab B's channel is
    // let go while A's edit is still held, so A's save runs after B's rename has arrived
    const mara = ((getMetaValue(a.ydoc, 'bible') as { entries: Rec[] }).entries.find((e) => e.name === 'Mara')!).id as string;
    await click(document.querySelector(`.bib-item[data-bib-id="${mara}"]`));
    await waitFor(() => expect($('bibFName')?.value).toBe('Mara'));
    g.hold();
    covRunOnB(b, (cc) => {
      const e = (cc.api.bibleAllEntries() as Rec[]).find((x) => x.name === 'Hale');
      if (e) e.name = 'Captain Hale';
    });
    expect(names(b.ydoc)).toEqual(['Captain Hale', 'Mara']);
    act(() => typeRaw($('bibFName'), 'Mara Quill'));
    expect(names(a.ydoc)).toEqual(['Hale', 'Mara']); // A's edit is held (the room's pause), B's rename not here yet
    const seenInA: unknown[][] = [];
    const rec = () => void seenInA.push(names(a.ydoc));
    a.ydoc.on('afterTransaction', rec);
    g.release();
    await until(() => seenInA.some((n) => n.includes('Captain Hale')), "B's rename in tab A", () => seenInA);
    await settle(400); // A's held save runs (or ran when B's rename arrived), after B's rename
    a.ydoc.off('afterTransaction', rec);
    // the order: B's rename reached tab A while A's edit was still held, and A's save came after it
    const arrived = seenInA.findIndex((n) => n.includes('Captain Hale'));
    const saved = seenInA.findIndex((n) => n.includes('Mara Quill'));
    expect(arrived).toBeGreaterThanOrEqual(0);
    expect(seenInA[arrived]).toEqual(['Captain Hale', 'Mara']);
    expect(saved).toBeGreaterThan(arrived);
    const both = ['Captain Hale', 'Mara Quill'];
    await until(() => JSON.stringify(names(a.ydoc)) === JSON.stringify(both) && JSON.stringify(names(b.ydoc)) === JSON.stringify(both), 'both renames in both tabs', () => ({ A: names(a.ydoc), B: names(b.ydoc), seenInA }));
    await settle(100);
    for (const y of [a.ydoc, b.ydoc]) expect(names(y)).toEqual(both);
    expect(((await fromDevice(a)).bible as { entries: Rec[] }).entries.map((e) => e.name).sort()).toEqual(both);
    expect(JSON.stringify(view(a.ydoc))).toBe(JSON.stringify(view(b.ydoc)));
  });

  it('Review Focus 3: the first picture in each tab at once (a book with no images): both, bytes once each', async () => {
    const { a, b, g } = await twoTabs(BOOK());
    expect((view(a.ydoc).images as Rec[] | undefined) ?? []).toEqual([]);
    const pa = pngFile('from-a.png', 1), pb = pngFile('from-b.png', 2);
    const shas = [shaOfData(pa.data), shaOfData(pb.data)].sort();
    const pictures = (y: Y.Doc) => ((getMetaValue(y, 'images') as Rec[] | undefined) ?? []).map((im) => im.name).sort();
    g.hold();
    // tab A: Insert Image, Upload (ImageDialog onFile: readPictureFile, then addPicture)
    await click($('btnInsertImage'));
    await waitFor(() => expect($('imgFileInput')).not.toBeNull(), { timeout: 10_000 });
    await act(async () => void fireEvent.change($('imgFileInput'), { target: { files: [pa.file] } }));
    await until(() => pictures(a.ydoc).length === 1, "tab A's picture");
    // tab B: what the same upload does
    const up = await readPictureFile(pb.file);
    if (!up.ok) throw new Error('the picture was not read');
    addPicture(c, b.ydoc, { id: c.api.uid(), ...up.im } as never);
    expect([pictures(a.ydoc), pictures(b.ydoc)]).toEqual([['from-a.png'], ['from-b.png']]);
    g.release();
    await until(() => pictures(a.ydoc).length === 2 && pictures(b.ydoc).length === 2, 'both pictures in both tabs');
    for (const y of [a.ydoc, b.ydoc]) {
      expect(pictures(y)).toEqual(['from-a.png', 'from-b.png']);
      // bytes once each: the picture store holds each picture's bytes under its hash, and nothing else
      const blobs = y.getMap<unknown>(BLOBS);
      expect([...blobs.keys()].sort()).toEqual(shas);
      expect((blobs.get(shaOfData(pa.data)) as Rec).data).toBe(pa.data);
      expect((blobs.get(shaOfData(pb.data)) as Rec).data).toBe(pb.data);
      const out = (view(y).images as Rec[]).map((im) => [im.name, im.data]).sort();
      expect(out).toEqual([['from-a.png', pa.data], ['from-b.png', pb.data]]);
    }
    // the backup carries each picture's bytes once
    const doc = await backupOfA();
    const json = JSON.stringify(doc);
    expect([json.split(pa.data).length - 1, json.split(pb.data).length - 1]).toEqual([1, 1]);
    expect([...(await fromDevice(a)).images as Rec[]].map((im) => im.name).sort()).toEqual(['from-a.png', 'from-b.png']);
  });

  it("the same file uploaded in tab A while tab B removes that picture: A's upload reuses the entry, and the entry survives the merge (final review I1)", async () => {
    const p = pngFile('harbour.png', 7);
    const { a, b, g } = await twoTabs(BOOK({ images: [{ id: 'p1', name: 'harbour.png', mediaType: 'image/png', ext: 'png', data: p.data }] }));
    const ids = (y: Y.Doc) => ((getMetaValue(y, 'images') as Rec[] | undefined) ?? []).map((im) => String(im.id));
    g.hold();
    expect(removePictures(c, b.ydoc, ['p1'])).not.toBeNull(); // B lets it go
    expect(ids(b.ydoc)).toEqual([]);
    // A, which has not seen that, uploads the same file in Insert picture: "Already in your library", p1 chosen
    await click($('btnInsertImage'));
    await waitFor(() => expect($('imgFileInput')).not.toBeNull(), { timeout: 10_000 });
    await act(async () => void fireEvent.change($('imgFileInput'), { target: { files: [p.file] } }));
    await waitFor(() => expect(document.querySelector('#imgLib .img-cell.active')?.getAttribute('data-libimg')).toBe('p1'), { timeout: 10_000 });
    expect(ids(a.ydoc)).toEqual(['p1']); // reused: no second entry
    g.release();
    await until(() => JSON.stringify(ids(a.ydoc)) === '["p1"]' && JSON.stringify(ids(b.ydoc)) === '["p1"]', 'p1 in both tabs after the merge');
    expect((getMetaValue(b.ydoc, 'images') as Rec[])[0]!.data).toBe(p.data);
  });

  it("a picture tab A re-adds while tab B lets it go, A's write arriving within BLOB_GC_MS: the picture and its bytes survive", async () => {
    const p = pngFile('harbour.png', 7);
    const sha = shaOfData(p.data);
    const { a, b, g } = await twoTabs(BOOK({ images: [{ id: 'p1', name: 'harbour.png', mediaType: 'image/png', ext: 'png', data: p.data }] }));
    const ids = (y: Y.Doc) => ((getMetaValue(y, 'images') as Rec[] | undefined) ?? []).map((im) => String(im.id));
    const sweeps: { tab: 'A' | 'B'; at: number }[] = [];
    for (const [t, tab] of [[a, 'A'], [b, 'B']] as const) {
      const orig = t.collect.bind(t);
      (t as unknown as { collect: (now?: number) => Promise<number> }).collect = (now?: number) => (sweeps.push({ tab, at: Date.now() }), orig(now));
    }
    g.hold();
    // tab B lets it go: the image library's Remove (imagelib removePictures: 1.0's imglibRemove, with its "Before
    // removing a picture" History snapshot); its sweep is due BLOB_GC_MS later
    const t0 = Date.now();
    expect(removePictures(c, b.ydoc, ['p1'])).not.toBeNull();
    expect(ids(b.ydoc)).toEqual([]);
    // tab A, which has not seen that, adds the same picture again as a new library entry (the same bytes) through the
    // write door every add goes through. Since the Pictures screen (BEUK:pictures, 2026-12-13) an Upload of the same
    // file in A reuses p1 instead (addOrReusePicture); the door itself still appends (a credited copy of uncredited
    // bytes, an import), so the sweep race this pins stays reachable
    const up = await readPictureFile(p.file);
    if (!up.ok) throw new Error('the test picture did not read');
    addPicture(c, a.ydoc, { id: 'p2', ...up.im });
    await until(() => ids(a.ydoc).length === 2, "tab A's re-added picture");
    const again = ids(a.ydoc).find((x) => x !== 'p1')!;
    // A's write reaches B (both ways at once) within BLOB_GC_MS of B's change, before any sweep ran
    g.release();
    const at = Date.now() - t0;
    expect(at).toBeLessThan(BLOB_GC_MS);
    expect(sweeps).toEqual([]);
    await until(() => JSON.stringify(ids(a.ydoc)) === JSON.stringify([again]) && JSON.stringify(ids(b.ydoc)) === JSON.stringify([again]), 'one library in both tabs');
    // fix round 1 (I10-1): B's removal took a History snapshot ("Before removing a picture") that pools the same bytes,
    // so the bytes would survive whatever became of A's re-add. That snapshot is the only other value naming them;
    // it is deleted through History's own delete (HistoryDialog askDelete → deleteSnapshot), so that A's re-added
    // library picture is the one value left naming the bytes when the sweeps run
    const hist = (y: Y.Doc) => ((view(y).history as Rec[] | undefined) ?? []).map((h) => h.auto);
    const holders = (y: Y.Doc) => JSON.stringify(view(y)).split(p.data).length - 1;
    for (const y of [a.ydoc, b.ydoc]) {
      expect(hist(y)).toEqual(['imgremove']);
      expect(holders(y)).toBe(2); // the library picture and the snapshot's pool
    }
    const snapId = live(c, b.ydoc).state.history[0]!.id;
    const tDel = Date.now();
    expect(deleteSnapshot(c, b.ydoc, snapId)).toBe(true);
    await until(() => hist(a.ydoc).length === 0 && hist(b.ydoc).length === 0, 'the snapshot gone in both tabs');
    for (const y of [a.ydoc, b.ydoc]) expect(holders(y)).toBe(1); // A's re-added picture alone names the bytes now
    // the sweeps run with only A's re-add naming the bytes: tab B's (its delete changed the book's values: due
    // BLOB_GC_MS later), and one more now in each tab
    await settle(BLOB_GC_MS + 400);
    expect(sweeps.some((s) => s.tab === 'B' && s.at > tDel)).toBe(true);
    for (const t of [a, b]) await t.collect();
    for (const t of [a, b]) {
      const y = t.ydoc;
      expect((view(y).images as Rec[]).map((im) => [im.id, im.name, im.data])).toEqual([[again, 'harbour.png', p.data]]);
      expect([...y.getMap(BLOBS).keys()]).toEqual([sha]);
      expect((y.getMap(BLOBS).get(sha) as Rec).data).toBe(p.data);
      expect(y.getMap(BLOB_MARKS).has(sha)).toBe(false); // never marked: it was named again when the sweep ran
      // and a day later a sweep still lets nothing go
      expect(await t.collect(Date.now() + 25 * 60 * 60 * 1000)).toBe(0);
      expect(y.getMap(BLOBS).has(sha)).toBe(true);
    }
    const dev = await fromDevice(a);
    expect((dev.images as Rec[]).map((im) => [im.id, im.data])).toEqual([[again, p.data]]);
  });

  it('a History snapshot in each tab at once: both in the list', async () => {
    const { a, b, g } = await twoTabs(BOOK());
    const snaps = (y: Y.Doc) => (((view(y).history as Rec[] | undefined) ?? []).map((h) => h.name) as string[]).sort();
    expect(snaps(a.ydoc)).toEqual([]);
    g.hold();
    // tab A: History, a name, Save (HistoryDialog doSave → saveNamed)
    await click($('btnHistory'));
    await waitFor(() => expect((document.getElementById('btnHistSave') as HTMLButtonElement | null)?.disabled).toBe(false), { timeout: 10_000 });
    await act(async () => void fireEvent.change($('histNameInput'), { target: { value: 'Saved in tab A' } }));
    await click($('btnHistSave'));
    // tab B: the same save
    saveNamed(c, b.ydoc, 'Saved in tab B');
    expect([snaps(a.ydoc), snaps(b.ydoc)]).toEqual([['Saved in tab A'], ['Saved in tab B']]);
    g.release();
    await until(() => snaps(a.ydoc).length === 2 && snaps(b.ydoc).length === 2, 'both snapshots in both tabs');
    for (const y of [a.ydoc, b.ydoc]) expect(snaps(y)).toEqual(['Saved in tab A', 'Saved in tab B']);
    // tab A's list shows both
    await waitFor(() => expect([...document.querySelectorAll('#historyList .hist-name')].map((x) => x.textContent).sort()).toEqual(['Saved in tab A', 'Saved in tab B']), { timeout: 5000 });
    expect((((await fromDevice(a)).history as Rec[]).map((h) => h.name) as string[]).sort()).toEqual(['Saved in tab A', 'Saved in tab B']);
    expect(JSON.stringify(view(a.ydoc))).toBe(JSON.stringify(view(b.ydoc)));
  });

  it('each tab types in a different chapter while the other renames a third: all three', async () => {
    const { a, b, g } = await twoTabs(BOOK());
    const want = (e: Rec) => [byId(e, 's1').content, byId(e, 's2').content, byId(e, 's3').title];
    g.hold();
    // tab A types at the start of chapter 1, in the studio's editor (a typing transaction)
    act(() => {
      const ed = editor();
      ed.view.dispatch(ed.state.tr.insertText('Typed in tab A. ', 1));
    });
    // tab B types at the start of chapter 2, in its own chapter editor (createChapterEditor on tab B's body doc)
    const el = document.body.appendChild(document.createElement('div'));
    const k2 = sectionKeys(b.ydoc)[1]!;
    const eb = createChapterEditor({ element: el, fragment: bodyFragment(b.ydoc, k2)!, dir: 'ltr', lang: 'en', label: 'The Second', onRefuse: () => undefined });
    editors.push(eb);
    act(() => eb.view.dispatch(eb.state.tr.insertText('Typed in tab B. ', 1)));
    // and renames chapter 3 in its chapter settings (EditorMeta's title field)
    const sb = settingsOfB(b, 's3');
    await act(async () => void fireEvent.change(sb.q('#chTitle')!, { target: { value: 'Renamed in tab B' } }));
    sb.unmount();
    expect(want(view(a.ydoc))).toEqual(['Typed in tab A. Opening words stand here at the start.', 'More words follow in the second one.', 'The Third']);
    expect(want(view(b.ydoc))).toEqual(['Opening words stand here at the start.', 'Typed in tab B. More words follow in the second one.', 'Renamed in tab B']);
    g.release();
    const all = ['Typed in tab A. Opening words stand here at the start.', 'Typed in tab B. More words follow in the second one.', 'Renamed in tab B'];
    await until(() => JSON.stringify(want(view(a.ydoc))) === JSON.stringify(all) && JSON.stringify(want(view(b.ydoc))) === JSON.stringify(all), 'all three in both tabs');
    // tab A shows them: its editor, its outline
    expect(editor().getText()).toContain('Typed in tab A. Opening words');
    await waitFor(() => expect(document.querySelector('#structureList .sec-item[data-index="2"]')!.textContent).toContain('Renamed in tab B'));
    expect(want(await fromDevice(a))).toEqual(all);
    expect(JSON.stringify(view(a.ydoc))).toBe(JSON.stringify(view(b.ydoc)));
  });

  it('tab A uses "Use on every chapter" (drop cap) while tab B changes one chapter\'s backdrop: both, and A\'s Undo still restores its chapters (revision 10)', async () => {
    const p = pngFile('dusk.png', 11);
    const { a, b, g } = await twoTabs(BOOK({ images: [{ id: 'p1', name: 'dusk.png', mediaType: 'image/png', ext: 'png', data: p.data }] }));
    const keys = (e: Rec, id: string) => {
      const s = byId(e, id);
      return { dropCap: s.dropCap, backdropId: s.backdropId, backdropStrength: s.backdropStrength };
    };
    const before = view(a.ydoc);
    expect([keys(before, 's2'), keys(before, 's3')]).toEqual([{ dropCap: undefined, backdropId: undefined, backdropStrength: undefined }, { dropCap: undefined, backdropId: undefined, backdropStrength: undefined }]);
    const hist = (y: Y.Doc) => ((view(y).history as Rec[] | undefined) ?? []).map((h) => h.auto);
    g.hold();
    // tab A, in chapter 1's settings (its drop cap is off): Use on every chapter…, Drop cap, Use on every chapter
    await click($('btnEveryChapter'));
    expect($('modalEveryChapter')).not.toBeNull();
    await click($('everyCh-dropCap'));
    await click($('btnEveryChApply'));
    expect(toasts().some((x) => x.startsWith('Other chapters changed. Drop cap: 2'))).toBe(true);
    // tab B: chapter 3's Backdrop chosen in its chapter settings (ArtRows onBackdrop)
    const sb = settingsOfB(b, 's3');
    await act(async () => void fireEvent.change(sb.q('#chBackdrop')!, { target: { value: 'p1' } }));
    sb.unmount();
    expect([keys(view(a.ydoc), 's3'), keys(view(b.ydoc), 's3')]).toEqual([
      { dropCap: false, backdropId: undefined, backdropStrength: undefined },
      { dropCap: undefined, backdropId: 'p1', backdropStrength: 'whisper' },
    ]);
    g.release();
    const both = (e: Rec) => JSON.stringify([keys(e, 's2'), keys(e, 's3')]);
    const merged = JSON.stringify([{ dropCap: false }, { dropCap: false, backdropId: 'p1', backdropStrength: 'whisper' }]);
    await until(() => both(view(a.ydoc)) === merged && both(view(b.ydoc)) === merged, 'both changes in both tabs');
    for (const y of [a.ydoc, b.ydoc]) expect(hist(y)).toEqual(['chapterop']);
    // tab A's Undo (in its message): its two chapters go back; tab B's backdrop stays
    await click(document.querySelector('#toasts .toast .toast-action'));
    await waitFor(() => expect(toasts().some((x) => x.startsWith('Undone'))).toBe(true));
    const undone = JSON.stringify([{}, { backdropId: 'p1', backdropStrength: 'whisper' }]);
    await until(() => both(view(a.ydoc)) === undone && both(view(b.ydoc)) === undone, 'the Undo in both tabs');
    for (const y of [a.ydoc, b.ydoc]) expect(hist(y)).toEqual([]); // every chapter went back: the spent snapshot is gone
    const dev = await fromDevice(a);
    expect([keys(dev, 's2'), keys(dev, 's3')]).toEqual([{ dropCap: undefined, backdropId: undefined, backdropStrength: undefined }, { dropCap: undefined, backdropId: 'p1', backdropStrength: 'whisper' }]);
    expect(JSON.stringify(view(a.ydoc))).toBe(JSON.stringify(view(b.ydoc)));
  });
});
