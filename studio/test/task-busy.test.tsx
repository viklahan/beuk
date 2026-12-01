import 'fake-indexeddb/auto';
import { createRequire } from 'node:module';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { App } from '../src/App';
import { resetSidePrefsCache } from '../src/book/sidePrefs';
import { importToDevice } from '../src/book/store';
import { cloudFacts, exportEnv, loadClosure, setClosureLang, setClosureT, shelfEnv } from '../src/closure/index';
import { LocaleProvider } from '../src/i18n/LocaleProvider';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { desk } from '../src/environment/page';
import { styleReset } from '../src/style/session';
import { exportReset } from '../src/export/state';
import { fixtures } from './fixtures';

/* BEUK:taskbusy (V, 2026-12-01: "yes, put them all on the boat"). Each heavy task the writer waits on wears the busy
   overlay: the page greyed (everything else on <body> inert), the Beuk progress bar (the boat), the task named and its
   stage said; a counted stage carries its true fraction; Cancel only while nothing has been written, and a cancelled
   task saves nothing; one heavy task at a time; a server job's wait can be sent to the background. Each task below is
   held part-way (its zip's writing, a file's reading, the server's answer), so the overlay is seen while it runs. */

type Rec = Record<string, unknown>;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
createRequire(import.meta.url)('../../client/assets/vendor/jszip.min.js'); // its UMD sets the global JSZip
const JSZip = (globalThis as unknown as { JSZip: { prototype: { generateAsync: (...a: unknown[]) => Promise<unknown>; file: (...a: unknown[]) => unknown } } }).JSZip;
/** The desk's job module: absent on the code before BEUK:taskbusy (where these tests ran red first). */
let jobs: Rec | null = null;
beforeAll(async () => {
  await loadClosure();
  setClosureT(t);
  setClosureLang('en');
  try {
    const at = '../src/book/deskJob';
    jobs = (await import(/* @vite-ignore */ at)) as Rec;
  } catch {
    jobs = null;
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
  (jobs?.deskBusyReset as (() => void) | undefined)?.();
});
afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  shelfEnv.apiFetch = null;
  (jobs?.deskBusyReset as (() => void) | undefined)?.();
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

const book = (name: string) => structuredClone(fixtures('all').find((f) => f.name === name)!.book) as Rec;
const $ = (id: string) => document.getElementById(id) as HTMLElement;
const click = (el: Element | null) => act(() => void fireEvent.click(el!));
const toasts = () => Array.from(document.querySelectorAll('#toasts .toast')).map((x) => x.textContent || '');
const backupFile = (b: Rec, name: string) => new File([JSON.stringify({ format: 'beuk-backup', book: b })], name, { type: 'application/json' });
async function studioWith(doc: Rec) {
  await importToDevice(doc);
  render(
    <LocaleProvider initial="en">
      <App />
    </LocaleProvider>,
  );
  await waitFor(() => expect($('btnExport')?.getAttribute('aria-disabled')).toBeNull(), { timeout: 20_000 });
}
async function openExport() {
  await click($('btnExport'));
  await waitFor(() => expect(document.querySelectorAll('#platformGrid [data-platform]').length).toBe(11));
}
/** Every download the page makes (its name), as the anchors' clicks. */
function downloads(): string[] {
  const got: string[] = [];
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => 'blob:x');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    got.push(this.download);
  });
  return got;
}
/** Every zip the page writes waits at the gate (JSZip's generateAsync), until `release`. */
function holdZips(): { release: () => void } {
  let open: () => void = () => undefined;
  const gate = new Promise<void>((r) => (open = r));
  const real = JSZip.prototype.generateAsync;
  vi.spyOn(JSZip.prototype, 'generateAsync').mockImplementation(function (this: unknown, ...a: unknown[]) {
    return gate.then(() => real.apply(this, a));
  });
  return { release: () => open() };
}
/** The overlay is up for `kind`: the page greyed (everything else on <body> inert), the boat, the task's heading. */
async function boatUp(kind: string) {
  await waitFor(() => expect($('deskBusy'), 'the busy overlay for ' + kind).not.toBeNull(), { timeout: 3_000 });
  expect($('deskBusyTitle').textContent).toBe(t('taskbusy.title.' + kind));
  expect($('deskBusyBar').getAttribute('role')).toBe('progressbar');
  expect($('deskBusyBar').querySelector('.bk-progress-boat'), 'the boat').not.toBeNull();
  for (const el of Array.from(document.body.children)) if (el.id !== 'deskBusy') expect(el.hasAttribute('inert'), el.id || el.className).toBe(true);
}

/** Animation frames drawn, as entries in `log` ('frame'), from now on. */
function countFrames(log: string[]): void {
  const raf = window.requestAnimationFrame.bind(window);
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb: FrameRequestCallback) =>
    raf((ts: number) => {
      log.push('frame');
      cb(ts);
    }),
  );
}
/** The frames drawn between the click and the work, and whether the overlay was up when the work began. */
function before(log: string[]): { frames: number; work: string | undefined } {
  const at = log.indexOf('click'), work = log.findIndex((x) => x.startsWith('work'));
  return { frames: log.slice(at, work < 0 ? undefined : work).filter((x) => x === 'frame').length, work: log[work] };
}

describe('every heavy task on the boat', { timeout: 120_000 }, () => {
  /* V, 2026-12-01, on a Kindle export of a long book: "I thought the app froze". The overlay is put up at the click and
     painted (two animation frames) before the work that holds the page begins: Word's file put together (synchronous,
     just before its first zip entry is written), the store-ready EPUB's book serialized. */
  it('the boat is on screen before the work begins: two frames drawn with the overlay up before Word is put together, and before the EPUB’s book is serialized', async () => {
    await studioWith(book('real/lantern-coast-book-one'));
    await openExport();
    const log: string[] = [];
    countFrames(log);
    const realFile = JSZip.prototype.file;
    vi.spyOn(JSZip.prototype, 'file').mockImplementation(function (this: unknown, ...a: unknown[]) {
      if (!log.some((x) => x.startsWith('work'))) log.push($('deskBusy') ? 'work, the overlay up' : 'work, no overlay');
      return realFile.apply(this, a);
    });
    const got = downloads();
    log.push('click');
    await click($('btnDownloadDocx'));
    await waitFor(() => expect(got.length).toBe(1), { timeout: 30_000 });
    expect(before(log).work, 'Word').toBe('work, the overlay up');
    expect(before(log).frames, 'frames drawn before Word is put together').toBeGreaterThanOrEqual(2);
    await waitFor(() => expect($('deskBusy')).toBeNull());

    // the store-ready EPUB: its book is serialized (exportEnv.serialize, 1.0's serializeBook on the export's state)
    log.length = 0;
    cloudFacts.available = true;
    cloudFacts.user = { id: 'u1', email: 'a@example.test' } as never;
    shelfEnv.apiFetch = async (path: string) => (path === '/api/epub' ? { __blob: new Blob(['x'], { type: 'application/epub+zip' }), __headers: new Headers() } : null);
    let ser = exportEnv.serialize;
    Object.defineProperty(exportEnv, 'serialize', {
      configurable: true,
      get: () =>
        ser &&
        (() => {
          if (!log.some((x) => x.startsWith('work'))) log.push($('deskBusy') ? 'work, the overlay up' : 'work, no overlay');
          return ser!();
        }),
      set: (v) => {
        ser = v;
      },
    });
    try {
      log.push('click');
      await click($('btnBuildEpub'));
      await waitFor(() => expect(got.length).toBe(2), { timeout: 30_000 });
    } finally {
      Object.defineProperty(exportEnv, 'serialize', { configurable: true, writable: true, enumerable: true, value: null });
    }
    expect(before(log).work, 'the EPUB').toBe('work, the overlay up');
    expect(before(log).frames, 'frames drawn before the book is serialized').toBeGreaterThanOrEqual(2);
  });


  it('Word: greyed with the boat while it is built; Cancel saves nothing; one heavy task at a time; the page is the page again after', async () => {
    await studioWith(book('real/lantern-coast-book-one'));
    await openExport();
    const got = downloads();
    const held = holdZips();
    await click($('btnDownloadDocx'));
    await boatUp('docx');
    expect($('deskBusyStage').textContent).toBe(t('taskbusy.stage.build'));
    expect(($('btnDeskBusyCancel') as HTMLButtonElement).disabled).toBe(false);
    // a second heavy task (a box set's Add a Book) is refused while this one runs, and the writer is told
    const input = $('boxSetFileInput') as HTMLInputElement;
    Object.defineProperty(input, 'files', { value: [backupFile(book('real/reads-you'), 'reads-you.json')], configurable: true });
    await act(async () => void fireEvent.change(input));
    await waitFor(() => expect(toasts()).toContain(t('taskbusy.busy')));
    expect($('boxSetList').querySelectorAll('.bs-row').length).toBe(1);
    await click($('btnDeskBusyCancel'));
    expect($('deskBusy')).toBeNull();
    await waitFor(() => expect(toasts()).toContain(t('taskbusy.cancelled')));
    held.release();
    await new Promise((r) => setTimeout(r, 300));
    expect(got).toEqual([]); // nothing downloaded
    for (const el of Array.from(document.body.children)) expect(el.hasAttribute('inert')).toBe(false);
    // and the next one runs to its file
    vi.restoreAllMocks();
    const got2 = downloads();
    await click($('btnDownloadDocx'));
    await waitFor(() => expect(got2.length).toBe(1), { timeout: 30_000 });
  });

  it('the box set: its archive written as a counted stage (the boat at its true fraction), then the file', async () => {
    await studioWith(book('real/salt-road-book-one'));
    await openExport();
    const input = $('boxSetFileInput') as HTMLInputElement;
    Object.defineProperty(input, 'files', { value: [backupFile(book('real/reads-you'), 'reads-you.json')], configurable: true });
    await act(async () => void fireEvent.change(input));
    await waitFor(() => expect($('boxSetList').querySelectorAll('.bs-row').length).toBe(2), { timeout: 10_000 });
    const got = downloads();
    const held = holdZips();
    await click($('btnBuildBoxSet'));
    await boatUp('boxset');
    // the overlay is up from the click; the task's steps (each painted first) bring it to this stage
    await waitFor(() => expect($('deskBusyStage').textContent).toBe(t('taskbusy.stage.pack')), { timeout: 10_000 });
    expect($('deskBusyBar').getAttribute('aria-valuemax')).toBe('100');
    expect($('deskBusyBar').getAttribute('aria-valuenow')).toBe('0');
    held.release();
    await waitFor(() => expect(got.length).toBe(1), { timeout: 30_000 });
    await waitFor(() => expect($('deskBusy')).toBeNull());
  });

  it("a box set's Add a Book: the books read are counted, and a Cancel while they are read adds none", async () => {
    await studioWith(book('real/salt-road-book-one'));
    await openExport();
    let open: () => void = () => undefined;
    const gate = new Promise<void>((r) => (open = r));
    const slow = backupFile(book('real/reads-you'), 'reads-you.json');
    // the first book's reading waits at the gate (the studio reads a picked file through Blob.prototype.text)
    const realText = Blob.prototype.text;
    vi.spyOn(Blob.prototype, 'text').mockImplementation(function (this: Blob) {
      return this === slow ? gate.then(() => realText.call(this)) : realText.call(this);
    });
    const input = $('boxSetFileInput') as HTMLInputElement;
    Object.defineProperty(input, 'files', { value: [slow, backupFile(book('real/four-kitchens-book-one'), 'four.json')], configurable: true });
    await act(async () => void fireEvent.change(input));
    await boatUp('boxAdd');
    // the overlay is up from the click; the task's steps (each painted first) bring it to this stage
    await waitFor(() => expect($('deskBusyStage').textContent).toBe(t('taskbusy.stage.read', { done: 0, total: 2 })), { timeout: 10_000 });
    expect($('deskBusyBar').getAttribute('aria-valuenow')).toBe('0');
    expect($('deskBusyBar').getAttribute('aria-valuemax')).toBe('2');
    await click($('btnDeskBusyCancel'));
    open();
    await new Promise((r) => setTimeout(r, 300));
    expect($('boxSetList').querySelectorAll('.bs-row').length).toBe(1); // only the book on the desk: nothing added
    expect(toasts().some((x) => x.startsWith('Added as Book'))).toBe(false);
  });

  it('the submission manuscript: greyed with the boat while it is built', async () => {
    await studioWith(book('real/lantern-coast-book-one'));
    await openExport();
    const got = downloads();
    const held = holdZips();
    await click($('btnMsOpen'));
    await click($('btnMsDownload'));
    await boatUp('ms');
    held.release();
    await waitFor(() => expect(got.length).toBe(1), { timeout: 30_000 });
    await waitFor(() => expect($('deskBusy')).toBeNull());
  });

  it('the audio script: greyed with the boat while it is built', async () => {
    await studioWith(book('real/lantern-coast-book-one'));
    await openExport();
    const got = downloads();
    const held = holdZips();
    await click($('btnAcxOpen'));
    await click($('btnAcxDownload'));
    await boatUp('acx');
    held.release();
    await waitFor(() => expect(got.length).toBe(1), { timeout: 30_000 });
    await waitFor(() => expect($('deskBusy')).toBeNull());
  });

  it("the store-ready EPUB, made on Beuk's server: greyed with the boat while the server makes it; Cancel downloads nothing", async () => {
    await studioWith(book('real/lantern-coast-book-one'));
    await openExport();
    cloudFacts.available = true;
    cloudFacts.user = { id: 'u1', email: 'a@example.test' } as never;
    let open: () => void = () => undefined;
    const gate = new Promise<void>((r) => (open = r));
    shelfEnv.apiFetch = (path: string) => gate.then(() => (path === '/api/epub' ? { __blob: new Blob(['x'], { type: 'application/epub+zip' }), __headers: new Headers() } : null));
    const got = downloads();
    await click($('btnBuildEpub'));
    await boatUp('epub');
    // the overlay is up from the click; the task's steps (each painted first) bring it to this stage
    await waitFor(() => expect($('deskBusyStage').textContent).toBe(t('taskbusy.stage.server')), { timeout: 10_000 });
    await click($('btnDeskBusyCancel'));
    open();
    await new Promise((r) => setTimeout(r, 300));
    expect(got).toEqual([]);
  });

  it("a job on Beuk's server: its wait offers Keep working (not Cancel); the page is let go, and the job's later steps change nothing", async () => {
    await studioWith(book('real/lantern-coast-book-one'));
    expect(jobs, 'the desk job module (src/book/deskJob.ts)').not.toBeNull();
    const seam = (window as unknown as { beukTaskBusy?: { begin: (k: string, n: string) => Rec | null; step: (j: unknown, s: string) => void; end: (j: unknown) => void } }).beukTaskBusy;
    expect(seam, 'window.beukTaskBusy').toBeTruthy();
    let job: Rec | null = null;
    act(() => {
      job = seam!.begin('pdfx', 'The Lantern Coast');
      seam!.step(job, 'upload');
    });
    await boatUp('pdfx');
    expect(($('btnDeskBusyCancel') as HTMLButtonElement).disabled).toBe(true);
    expect($('deskBusyNote').textContent).toBe(t('taskbusy.noCancel'));
    act(() => seam!.step(job, 'wait'));
    expect($('deskBusyNote').textContent).toBe(t('taskbusy.waitNote'));
    await click($('btnDeskBusyBackground'));
    expect($('deskBusy')).toBeNull();
    expect(() => seam!.step(job, 'wait')).not.toThrow();
    seam!.end(job);
  });
});
