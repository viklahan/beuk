import 'fake-indexeddb/auto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import * as Y from 'yjs';
import { IndexeddbPersistence } from 'y-indexeddb';
import { exportBookV2, importBookV2 } from '@book/editor/index.js';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { App } from '../src/App';
import { BookProvider, useBook, type BookApi } from '../src/book/BookProvider';
import { ToastProvider } from '../src/shell/Toasts';
import { DialogStackProvider } from '../src/shell/Dialog';
import { resetSidePrefsCache } from '../src/book/sidePrefs';
import { BY_WRITER, REGISTRY_KEY, REGISTRY_KEY_V3, bookMeta, dbNameV2, exportOf, importToDevice, newEpoch, openStoredBook, openStoredV3, parseDbName, type OpenBook } from '../src/book/store';
import { loadClosure, resetCloudFacts, setClosureLang, setClosureT, cloudFacts } from '../src/closure/index';
import { LocaleProvider } from '../src/i18n/LocaleProvider';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { desk } from '../src/environment/page';
import { styleReset } from '../src/style/session';
import { exportReset } from '../src/export/state';
import { cloudReset } from '../src/cloud/cloud';
import { resetCloudProbe } from '../src/pictures/stock';
import { exportBook } from '../../src/book/editor/index';
import { fixtures } from './fixtures';
import { installCanvas } from './print-fixture';
import { browser, startShelf, type Shelf } from './cloud-server';

/* BEUK:deskbusy (V, 2026-11-30: "when switching between books on shelf, it takes time and user clicked multiple books to
   be brought on the desk and we followed each almost freezing the app for a lonnnnnnnnnnnng time"; ruling: "show
   progress bar and gray out, just keep cancel"). Against the REAL server (test/cloud-server.ts), 1.0's shelf list as the
   studio runs it:
   - five clicks on five books, one after another while the first is on its way, bring ONE book: one GET, one new
     generation; the others start nothing;
   - while it is on its way the page is greyed (#deskBusy) naming the book and the stage, Cancel offered while the book is
     fetched; afterwards the overlay is gone and the shelf opens a book again;
   - Cancel while the book is fetched writes nothing: the same book on the desk (the same generation), no database
     made or deleted, the registry as it was, nothing sent;
   - a new generation of a book whose one-time move to model v3 is under way waits for the move (store.ts
     importToDevice under migrate.ts withMigrateLock): the move is never cut off, and the book that arrived is the one
     the device keeps. */

type Rec = Record<string, unknown>;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
const PASSWORD = 'correct horse battery';
let off: Shelf;
const realFetch = globalThis.fetch;
let net: ReturnType<typeof browser>;
/** The desk's job module (src/book/deskJob.ts): absent on the code before BEUK:deskbusy, where these tests ran red first. */
let deskBusyReset: () => void = () => undefined;
beforeAll(async () => {
  try {
    const at = '../src/book/deskJob';
    deskBusyReset = ((await import(/* @vite-ignore */ at)) as { deskBusyReset: () => void }).deskBusyReset;
  } catch {
    /* the code before the fix: nothing to reset */
  }
  for (const P of [Range.prototype, Element.prototype, Text.prototype] as unknown as Record<string, unknown>[]) {
    if (typeof P.getClientRects !== 'function') P.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: function* () {} });
    if (typeof P.getBoundingClientRect !== 'function') P.getBoundingClientRect = () => ({ x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 });
  }
  installCanvas();
  await loadClosure();
  setClosureT(t);
  setClosureLang('en');
  off = await startShelf();
}, 60_000);
afterAll(async () => {
  await off.close();
});
beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('beuk.tour.v1', 'done');
  resetSidePrefsCache();
  styleReset();
  exportReset();
  resetCloudFacts();
  cloudReset();
  resetCloudProbe();
  deskBusyReset();
});
afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  globalThis.fetch = realFetch;
  cloudReset();
  resetCloudFacts();
  deskBusyReset();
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

const book = (name: string) => structuredClone(fixtures('real').find((f) => f.name === 'real/' + name)!.book) as Rec;
const titleOf = (b: Rec) => String((b.meta as Rec).title);
const $ = (id: string) => document.getElementById(id) as HTMLElement;
const click = (el: Element | null) => act(() => void fireEvent.click(el!));
const isOpen = (id: string) => !!$(id) && $(id).classList.contains('open');
const toasts = () => Array.from(document.querySelectorAll('#toasts .toast')).map((x) => x.textContent || '');
const type = (id: string, v: string) => act(() => void fireEvent.input(Object.assign($(id) as HTMLInputElement, { value: v })));
const names = async (): Promise<string[]> => (await indexedDB.databases()).map((d) => d.name!).filter(Boolean).sort();
const gets = () => net.requests.filter((r) => r.method === 'GET' && /^\/api\/manuscripts\/[^/?]+$/.test(r.path)).map((r) => r.path);
const writes = () => net.requests.filter((r) => r.path.startsWith('/api/manuscripts') && r.method !== 'GET');
let seq = 0;
const email = () => `desk${++seq}-${Date.now()}@example.test`;
const FIVE = ['bookbinders-letter', 'four-kitchens-book-one', 'reads-you', 'salt-road-book-one', 'lunas-beach-standalone'];

/** The studio with the Lantern on the desk, signed up and the Lantern brought to the shelf, and five more books on the
 *  shelf (POSTed as another device would have put them there). Returns their ids, in FIVE's order. */
async function shelfOfSix(): Promise<string[]> {
  net = browser(off.base);
  globalThis.fetch = net.fetch;
  await importToDevice(book('lantern-coast-book-one'));
  render(
    <LocaleProvider initial="en">
      <App />
    </LocaleProvider>,
  );
  await waitFor(() => expect($('btnAccount')?.style.display).toBe(''), { timeout: 20_000 });
  await click($('btnAccount'));
  await waitFor(() => expect(isOpen('modalAuth')).toBe(true));
  await click($('authToggle'));
  await type('authEmail', email());
  await type('authPassword', PASSWORD);
  await click($('btnAuthSubmit'));
  await waitFor(() => expect(isOpen('modalConfirm')).toBe(true), { timeout: 20_000 });
  await click($('btnConfirmYes'));
  await waitFor(() => expect(cloudFacts.linkState).toBe('linked'), { timeout: 20_000 });
  await waitFor(() => expect(writes().length).toBe(1));
  const ids: string[] = [];
  for (const n of FIVE) {
    const b = book(n);
    const r = await net.fetch('/api/manuscripts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: titleOf(b), doc: b }) });
    expect(r.status).toBe(201);
    ids.push(((await r.json()) as { manuscript: { id: string } }).manuscript.id);
  }
  await click($('btnAccount'));
  await waitFor(() => expect(isOpen('modalShelf')).toBe(true));
  for (const id of ids) await waitFor(() => expect(document.querySelector(`[data-open-book="${id}"]`)).not.toBeNull(), { timeout: 20_000 });
  return ids;
}
/** The manuscript GETs held until `release()` (a slow shelf); everything else goes. */
function holdGets(): { release: () => void } {
  let open: () => void = () => undefined;
  const gate = new Promise<void>((r) => (open = r));
  const f = net.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const u = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const res = await f(input, init);
    if ((!init?.method || init.method === 'GET') && /\/api\/manuscripts\/[^/?]+$/.test(new URL(u, off.base).pathname)) await gate;
    return res;
  }) as typeof fetch;
  return { release: () => open() };
}
const deskTitle = () => titleOf(exportBook(desk.ydoc!) as Rec);
const stage = () => $('deskBusyStage')?.textContent ?? null;

describe('bringing a book from the shelf to the desk', () => {
  it('five clicks on five books while the first is on its way bring one book: one fetch, one new generation; greyed while it comes, and the shelf works again after', async () => {
    const ids = await shelfOfSix();
    const before = (await names()).filter((n) => parseDbName(n)?.model === 3 && parseDbName(n)?.key === null);
    const held = holdGets();
    // the five Open buttons, clicked one after another while the first book is on its way. V, 2026-12-01: "1st click and
    // we show busy until the process is done": the overlay is up from the first click itself, with no grace period
    for (const [i, id] of ids.entries()) {
      const btn = document.querySelector(`[data-open-book="${id}"]`);
      expect(btn, 'the Open button of ' + id).not.toBeNull();
      await click(btn);
      if (i === 0) expect($('deskBusy'), 'the overlay at once, on the first click').not.toBeNull();
    }
    // the four later clicks are told why nothing happened (review of #97: never silent)
    await waitFor(() => expect(toasts()).toContain(t('deskbusy.wait')));
    // greyed, naming the first book and its stage, Cancel offered while it is fetched
    await waitFor(() => expect($('deskBusy')).not.toBeNull());
    expect($('deskBusyBook').textContent).toBe(titleOf(book(FIVE[0]!)));
    expect(stage()).toBe(t('deskbusy.fetch'));
    expect(($('btnDeskBusyCancel') as HTMLButtonElement).disabled).toBe(false);
    expect($('deskBusyBar').getAttribute('role')).toBe('progressbar');
    expect($('deskBusyBar').classList.contains('indeterminate')).toBe(true);
    expect($('deskBusyBar').hasAttribute('aria-valuenow')).toBe(false);
    // what a screen reader is told is the stage, in a live region of its own; the counts are seen, not said
    expect($('deskBusyStage').hasAttribute('aria-live')).toBe(false);
    expect($('deskBusySaid').getAttribute('aria-live')).toBe('polite');
    expect($('deskBusySaid').textContent).toBe(t('deskbusy.fetch'));
    // the page under it is inert, and the focus cannot leave it (review of #97)
    for (const el of Array.from(document.body.children)) if (el.id !== 'deskBusy') expect(el.hasAttribute('inert'), el.id || el.className).toBe(true);
    act(() => $('btnAccount').focus());
    expect($('deskBusy').contains(document.activeElement)).toBe(true);
    act(() => void fireEvent.keyDown(document.body, { key: 'Tab' }));
    expect($('deskBusy').contains(document.activeElement)).toBe(true);
    held.release();
    await waitFor(() => expect(deskTitle()).toBe(titleOf(book(FIVE[0]!))), { timeout: 20_000 });
    await waitFor(() => expect($('deskBusy')).toBeNull(), { timeout: 20_000 });
    // the page is the page again, and the focus is in the new book's editor (not on <body>, not in the closed shelf)
    for (const el of Array.from(document.body.children)) expect(el.hasAttribute('inert'), el.id || el.className).toBe(false);
    await waitFor(() => expect(document.getElementById('manuscript')!.contains(document.activeElement)).toBe(true), { timeout: 5_000 });
    await new Promise((r) => setTimeout(r, 300));
    // one fetch, one book: the other four clicks started nothing
    expect(gets()).toEqual(['/api/manuscripts/' + ids[0]]);
    expect(deskTitle()).toBe(titleOf(book(FIVE[0]!)));
    const spines = (await names()).filter((n) => parseDbName(n)?.model === 3 && parseDbName(n)?.key === null);
    expect(spines.filter((n) => !before.includes(n)).length).toBe(1);
    // the shelf works again: the next book opens
    globalThis.fetch = net.fetch;
    await click($('btnAccount'));
    await waitFor(() => expect(document.querySelector(`[data-open-book="${ids[3]}"]`)).not.toBeNull(), { timeout: 20_000 });
    await click(document.querySelector(`[data-open-book="${ids[3]}"]`));
    await waitFor(() => expect(deskTitle()).toBe(titleOf(book(FIVE[3]!))), { timeout: 20_000 });
    await waitFor(() => expect($('deskBusy')).toBeNull(), { timeout: 20_000 });
  }, 90_000);

  it('Cancel while the book is fetched writes nothing: the desk keeps its book, no database made or deleted, the registry as it was', async () => {
    const ids = await shelfOfSix();
    await new Promise((r) => setTimeout(r, 1000)); // the Lantern's own saves settle
    const y0 = desk.ydoc;
    const t0 = deskTitle();
    const dbs = await names();
    const reg = localStorage.getItem(REGISTRY_KEY_V3);
    const sent = writes().length;
    const held = holdGets();
    await click(document.querySelector(`[data-open-book="${ids[1]}"]`));
    await waitFor(() => expect($('deskBusy')).not.toBeNull());
    const cancel = $('btnDeskBusyCancel') as HTMLButtonElement;
    expect(cancel.disabled).toBe(false);
    // Escape, wherever the focus is, is the overlay's Cancel and never reaches the shelf dialog under it (review of #97)
    act(() => (document.activeElement as HTMLElement | null)?.blur());
    act(() => void fireEvent.keyDown(document.body, { key: 'Escape' }));
    // gone at once, and said; the shelf is where the writer left it
    expect($('deskBusy')).toBeNull();
    expect(isOpen('modalShelf')).toBe(true);
    await waitFor(() => expect(toasts()).toContain(t('deskbusy.cancelled')));
    held.release();
    await new Promise((r) => setTimeout(r, 1500));
    expect(desk.ydoc).toBe(y0);
    expect(deskTitle()).toBe(t0);
    expect(await names()).toEqual(dbs);
    expect(localStorage.getItem(REGISTRY_KEY_V3)).toBe(reg);
    expect(writes().length).toBe(sent);
    expect(cloudFacts.linkedId).not.toBe(ids[1]);
    // and the shelf works again
    globalThis.fetch = net.fetch;
    await click(document.querySelector(`[data-open-book="${ids[2]}"]`));
    await waitFor(() => expect(deskTitle()).toBe(titleOf(book(FIVE[2]!))), { timeout: 20_000 });
  }, 90_000);
});

describe("an automatic arrival that waited for the writer's switch (review of #97)", () => {
  it('never replaces the book the writer chose: it asks again once the desk is free, and writes nothing', async () => {
    await importToDevice(book('lantern-coast-book-one'));
    const h: { api: BookApi | null } = { api: null };
    function Grab() {
      h.api = useBook();
      return null;
    }
    render(
      <LocaleProvider initial="en">
        <ToastProvider>
          <DialogStackProvider>
            <BookProvider>
              <Grab />
            </BookProvider>
          </DialogStackProvider>
        </ToastProvider>
      </LocaleProvider>,
    );
    await waitFor(() => expect(h.api?.phase).toBe('open'), { timeout: 20_000 });
    const fromA = h.api!.spine!;
    // the writer's switch to B begins (its job is in hand at once) ...
    const writer = h.api!.replaceWith(book('reads-you'), fromA);
    // ... and an arrival the writer did not ask for, read from A, passes its check and waits for the desk
    const auto = h.api!.replaceWith(book('salt-road-book-one'), fromA, { by: 'auto', follows: null });
    const [w, a] = await Promise.all([writer, auto]);
    expect(w).not.toBeNull();
    expect(a).toBeNull();
    // the desk holds the writer's book, and stays on it (its meta: its chapters may still be loading)
    await waitFor(() => expect(h.api!.spine).toBe(w!.ydoc));
    expect(String(bookMeta(h.api!.spine!).title)).toBe(titleOf(book('reads-you')));
    await new Promise((r) => setTimeout(r, 500));
    expect(h.api!.spine).toBe(w!.ydoc);
    const kept = await openStoredV3(String((book('salt-road-book-one').meta as Rec).bookId));
    expect(kept).toBeNull(); // nothing of the late arrival was written
  }, 60_000);
});

describe('a new generation while the book moves to model v3', () => {
  const OLD_ID = 'urn:uuid:7a7a7a7a-1111-4222-8333-666666666666';
  const old = (): Rec => ({
    meta: { title: 'The Device Copy', bookId: OLD_ID },
    sections: [
      { id: 'c1', type: 'chapter', title: 'One', content: 'Kept by an older build.' },
      { id: 'c2', type: 'chapter', title: 'Two', content: 'Its second chapter.' },
    ],
  });
  const arriving = (): Rec => ({
    meta: { title: 'The Shelf Copy', bookId: OLD_ID },
    sections: [{ id: 'c1', type: 'chapter', title: 'One', content: 'The book the writer opened.' }],
  });

  it('waits for the move: the move ends whole (its book opens, nothing of it deleted while it ran), then the arrival is the book the device keeps', async () => {
    // what an older build left: a model v2 book in its v2 database, named by its registry
    const y = importBookV2(old()).ydoc;
    expect(String((exportBookV2(y).meta as Rec).bookId)).toBe(OLD_ID);
    const epoch = newEpoch();
    const p = new IndexeddbPersistence(dbNameV2(OLD_ID, epoch), y);
    await p.whenSynced;
    await new Promise((r) => setTimeout(r, 50));
    await p.destroy();
    localStorage.setItem(REGISTRY_KEY, JSON.stringify({ v: 1, last: OLD_ID, books: [{ id: OLD_ID, title: 'The Device Copy', epoch, openedAt: '2026-11-01T00:00:00.000Z' }] }));
    // the move's staging marker being made is the moment: the arrival is asked for then (mid-move)
    const log: string[] = [];
    let arrival: Promise<OpenBook> | null = null;
    let moveDone = false;
    const IDB = indexedDB as IDBFactory;
    const realOpen = IDB.open.bind(IDB);
    const realDelete = IDB.deleteDatabase.bind(IDB);
    vi.spyOn(IDB, 'open').mockImplementation((name: string, v?: number) => {
      if (!arrival && name.startsWith('beuk-next-staging-')) {
        log.push('arrival asked');
        arrival = importToDevice(arriving(), BY_WRITER).then((b) => {
          log.push('arrival written');
          return b;
        });
      }
      return realOpen(name, v);
    });
    vi.spyOn(IDB, 'deleteDatabase').mockImplementation((name: string) => {
      const g = parseDbName(name);
      if (g && g.id === OLD_ID && g.model === 3 && !moveDone) log.push('deleted mid-move: ' + name);
      return realDelete(name);
    });
    const moved = await openStoredBook(OLD_ID, BY_WRITER);
    moveDone = true;
    log.push('move done');
    expect(moved).not.toBeNull(); // the move was not cut off: its book opened
    expect(exportOf(moved!.ydoc).meta).toMatchObject({ title: 'The Device Copy' });
    expect(arrival).not.toBeNull();
    const b = await arrival!;
    await moved!.close();
    await b.close();
    expect(log.filter((l) => l.startsWith('deleted mid-move'))).toEqual([]);
    expect(log).toEqual(['arrival asked', 'move done', 'arrival written']);
    // the book the device keeps is the one that arrived, in the newest generation; no staging marker is left
    const kept = await openStoredV3(OLD_ID);
    expect(exportOf(kept!.ydoc).meta).toMatchObject({ title: 'The Shelf Copy' });
    await kept!.close();
    expect((await names()).filter((n) => n.startsWith('beuk-next-staging-'))).toEqual([]);
    expect(JSON.parse(localStorage.getItem(REGISTRY_KEY_V3)!).books.find((x: { id: string }) => x.id === OLD_ID).epoch).toBe(b.epoch);
  }, 60_000);
});

void Y;
