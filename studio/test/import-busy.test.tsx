import 'fake-indexeddb/auto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import markup from '../src/generated/import-markup.json';
import { App } from '../src/App';
import { resetSidePrefsCache } from '../src/book/sidePrefs';
import { importToDevice } from '../src/book/store';
import { cloudFacts, loadClosure, setClosureLang, setClosureT } from '../src/closure/index';
import { LocaleProvider } from '../src/i18n/LocaleProvider';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { desk } from '../src/environment/page';
import { styleReset } from '../src/style/session';
import { exportReset } from '../src/export/state';
import { importPending } from '../src/import/import';
import { exportBook } from '../../src/book/editor/index';
import { fixtures } from './fixtures';
import { createRequire } from 'node:module';
createRequire(import.meta.url)('../../client/assets/vendor/jszip.min.js');

/* BEUK:importbusy (V, 2026-11-30: "If you click on import multiple times, it tries multiple times, we should grayout with
   a progress bar and cancel button while importing"). 1.0's handleImportFile, as the studio runs it:
   - while an import is in hand the page is greyed (#importBusy, 1.0's markup), the Import button is off, and a second
     file does not start a second import;
   - the bar names the stage; a stage with no count is an indeterminate bar (no aria-valuenow), never a number;
   - Cancel, offered while the file is read (nothing has written the book yet), leaves the book exactly as it was: the
     same generation, the same book (History and the report included), no confirm, no report;
   - from the step that writes the book, Cancel is off and the overlay says why;
   - afterwards (done, cancelled, failed) the overlay goes and the Import button works again; a failure keeps its message. */

type Rec = Record<string, unknown>;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
beforeAll(async () => {
  await loadClosure();
  setClosureT(t);
  setClosureLang('en');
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

const book = (name: string) => structuredClone(fixtures('all').find((f) => f.name === name)!.book) as Rec;
const LANTERN = 'real/lantern-coast-book-one';
const $ = (id: string) => document.getElementById(id) as HTMLElement;
const click = (el: Element | null) => act(() => void fireEvent.click(el!));
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const button = (label: string) => Array.from(document.querySelectorAll('button')).find((x) => x.textContent === label) as HTMLElement | undefined;
const live = () => exportBook(desk.ydoc!) as Rec;
const NL2 = '\n\n';
async function studioWith(doc: Rec) {
  await importToDevice(doc);
  render(
    <LocaleProvider initial="en">
      <App />
    </LocaleProvider>,
  );
  await waitFor(() => expect($('btnImport')?.getAttribute('aria-disabled')).toBeNull(), { timeout: 20_000 });
  await waitFor(() => expect(desk.ydoc).not.toBeNull());
}
async function settle() {
  for (let i = 0; i < 4; i++) await act(() => tick(5));
  const p = importPending();
  if (p) await act(() => p);
  for (let i = 0; i < 3; i++) await act(() => tick(5));
}
/** A manuscript whose reading waits until the test lets it go (its text() is held), counting each read. */
function held(name: string, text: string) {
  let open!: () => void;
  const gate = new Promise<void>((r) => (open = r));
  const file = new File([text], name, { type: 'text/plain' });
  const real = File.prototype.text;
  let reads = 0;
  Object.defineProperty(file, 'text', { configurable: true, value: () => { reads++; return gate.then(() => real.call(file)); } });
  return { file, open: () => open(), reads: () => reads };
}
/** The file as the browser hands it to 1.0's #fileInput. */
async function pick(file: File) {
  const input = $('fileInput') as HTMLInputElement;
  Object.defineProperty(input, 'files', { configurable: true, value: [file] });
  await act(async () => void fireEvent.change(input));
}
const shown = () => !$('importBusy').hidden;

describe('BEUK:importbusy — one import at a time, its progress and its Cancel', () => {
  it("1.0's overlay is in the studio: its markup, its words", async () => {
    await studioWith(book(LANTERN));
    expect(markup.busy).toContain('id="importBusy"');
    expect($('importBusy')).not.toBeNull();
    expect(shown()).toBe(false);
    expect($('importBusyTitle').textContent).toBe(t('impbusy.title'));
    expect($('btnImportBusyCancel').textContent).toBe(t('impbusy.cancel'));
    expect($('importBusyBar').getAttribute('aria-label')).toBe(t('impbusy.bar'));
    expect(($('btnImport') as HTMLButtonElement).disabled).toBe(false);
  }, 60_000);

  it('a second import cannot start while one runs; the first finishes; then the button works again', async () => {
    await studioWith(book(LANTERN));
    const first = held('first.txt', '# Chapter 1' + NL2 + 'The first file, the one that was chosen.');
    await pick(first.file);
    await act(() => tick(5));
    // greyed, the stage named, an indeterminate bar (no value), Cancel on, the Import button off
    expect(shown()).toBe(true);
    expect($('importBusyFile').textContent).toBe('first.txt');
    expect($('importBusyStage').textContent).toBe(t('impbusy.read'));
    expect($('importBusyBar').classList.contains('indeterminate')).toBe(true);
    expect($('importBusyBar').hasAttribute('aria-valuenow')).toBe(false);
    expect(($('btnImportBusyCancel') as HTMLButtonElement).disabled).toBe(false);
    expect($('importBusyNote').hidden).toBe(true);
    expect(($('btnImport') as HTMLButtonElement).disabled).toBe(true);
    // a second file (the picker, again) is not read; the Import button opens no picker
    const second = held('second.txt', '# Chapter 1' + NL2 + 'The second file, never imported.');
    await pick(second.file);
    const picker = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined);
    await click($('btnImport'));
    expect(picker).not.toHaveBeenCalled();
    second.open();
    await act(() => tick(20));
    expect(second.reads()).toBe(0);
    // the first goes on: its confirm, then the book
    first.open();
    await waitFor(() => expect(document.body.textContent).toContain(t('import.replaceTitle')));
    expect(shown()).toBe(false); // it steps aside for the confirm
    await click(button(t('import.replaceYes'))!);
    // from here the book is written: no Cancel, and the overlay says why
    expect(shown()).toBe(true);
    expect(['impbusy.build', 'impbusy.save'].map((k) => t(k))).toContain($('importBusyStage').textContent);
    expect(($('btnImportBusyCancel') as HTMLButtonElement).disabled).toBe(true);
    expect($('importBusyNote').hidden).toBe(false);
    await settle();
    await waitFor(() => expect(shown()).toBe(false));
    const text = JSON.stringify(live().sections);
    expect(text).toContain('The first file, the one that was chosen.');
    expect(text).not.toContain('never imported');
    expect(second.reads()).toBe(0);
    expect(($('btnImport') as HTMLButtonElement).disabled).toBe(false);
    // the button works again: it opens the picker
    await click($('btnImport'));
    expect(picker).toHaveBeenCalledTimes(1);
  }, 60_000);

  it('Cancel while the file is read leaves the book exactly as it was: no snapshot, no report, no confirm', async () => {
    await studioWith(book(LANTERN));
    const before = live();
    const gen = desk.ydoc;
    const f = held('wrong.txt', '# Chapter 1' + NL2 + 'The wrong file, cancelled.');
    await pick(f.file);
    await act(() => tick(5));
    expect(shown()).toBe(true);
    await click($('btnImportBusyCancel'));
    // at once: the overlay goes, the Import button is back, and the writer is told
    expect(shown()).toBe(false);
    expect(($('btnImport') as HTMLButtonElement).disabled).toBe(false);
    await waitFor(() => expect(document.body.textContent).toContain(t('impbusy.cancelled')));
    // the reading returns later: it is dropped
    f.open();
    await settle();
    await act(() => tick(80));
    expect(f.reads()).toBeGreaterThan(0);
    expect(document.body.textContent).not.toContain(t('import.replaceTitle'));
    expect(desk.ydoc).toBe(gen);
    expect(live()).toEqual(before);
    expect(JSON.stringify(live())).not.toContain('The wrong file');
    expect((live().history as Rec[]).length).toBe(((before.history as Rec[]) || []).length);
    expect(live().importReport ?? null).toEqual(before.importReport ?? null);
    expect($('modalImportReport').classList.contains('open')).toBe(false);
    expect(shown()).toBe(false);
  }, 60_000);

  it('after a Cancel the next import runs (it waits for the cancelled reading to let go first, and says so)', async () => {
    await studioWith(book(LANTERN));
    const f = held('slow.txt', '# Chapter 1' + NL2 + 'Cancelled words.');
    await pick(f.file);
    await act(() => tick(5));
    await click($('btnImportBusyCancel'));
    expect(($('btnImport') as HTMLButtonElement).disabled).toBe(false);
    // a new file while the cancelled reading still holds the reader
    await pick(new File(['# Chapter 1' + NL2 + 'The right file, imported.'], 'right.txt', { type: 'text/plain' }));
    await act(() => tick(5));
    expect(shown()).toBe(true);
    expect($('importBusyStage').textContent).toBe(t('impbusy.wait'));
    f.open();
    await waitFor(() => expect(document.body.textContent).toContain(t('import.replaceTitle')));
    await click(button(t('import.replaceYes'))!);
    await settle();
    await waitFor(() => expect(shown()).toBe(false));
    const text = JSON.stringify(live().sections);
    expect(text).toContain('The right file, imported.');
    expect(text).not.toContain('Cancelled words.');
    expect(($('btnImport') as HTMLButtonElement).disabled).toBe(false);
  }, 60_000);

  it('Keep my book at the confirm: nothing written, the overlay gone, the button on', async () => {
    await studioWith(book(LANTERN));
    const before = live();
    await pick(new File(['# Chapter 1' + NL2 + 'Not wanted after all.'], 'maybe.txt', { type: 'text/plain' }));
    await waitFor(() => expect(document.body.textContent).toContain(t('import.replaceTitle')));
    await click(button(t('import.replaceNo'))!);
    await settle();
    expect(shown()).toBe(false);
    expect(live()).toEqual(before);
    expect(($('btnImport') as HTMLButtonElement).disabled).toBe(false);
  }, 60_000);

  it('a failure keeps its own message; the overlay goes and the button works again', async () => {
    await studioWith(book(LANTERN));
    const before = live();
    await pick(new File([''], 'empty.txt', { type: 'text/plain' }));
    await settle();
    await waitFor(() => expect(document.body.textContent).toContain('That file is empty — there is nothing in it to import.'));
    expect(shown()).toBe(false);
    expect(live()).toEqual(before);
    expect(($('btnImport') as HTMLButtonElement).disabled).toBe(false);
  }, 60_000);
});
