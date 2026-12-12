import 'fake-indexeddb/auto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import en from '../src/generated/packs/en.json';
import { App } from '../src/App';
import { resetSidePrefsCache } from '../src/book/sidePrefs';
import { LocaleProvider } from '../src/i18n/LocaleProvider';
import { translate, type Pack } from '../src/i18n/translate';
import { fixtures } from './fixtures';
import { backupClicked } from './backup-wait';

/* Found 2026-12-11 (OBSERVED on 5eefab4f): the Workshop's "Attach to current chapter" wrote the chapter's epigraph with
   a plain set: a chapter that already had one lost it with no question, no History snapshot and no Undo, and "Remove
   chapter epigraph" had no Undo either. Now: replacing a DIFFERENT epigraph asks first, showing the one there and the
   one coming; every attach and every remove saves History's snapshot first and offers Undo, which puts the previous
   epigraph back only while the chapter still holds what the Workshop wrote (the take-back's rule), and says so when
   it does not. The same epigraph attached again asks nothing and changes nothing. */

type Rec = Record<string, unknown>;
type Epi = { text: string; attributedTo: string };
const E = en as Record<string, string>;
const tt = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: {} }, 'en', k, p);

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

const backupFile = (book: unknown) => new File([JSON.stringify({ format: 'beuk-backup', version: 1, exportedAt: '2026-12-11T00:00:00.000Z', book })], 'a.beuk-backup.json', { type: 'application/json' });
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
}
/** The book as the device's backup writes it, History included. */
async function exported(): Promise<Rec> {
  let blob: Blob | null = null;
  vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => {
    blob = b as Blob;
    return 'blob:test';
  });
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  await backupClicked(() => fireEvent.click(document.getElementById('btnLocalBackup')!));
  const out = JSON.parse(await (blob as unknown as Blob).text()) as { book: Rec };
  vi.restoreAllMocks();
  return out.book;
}
const CH = 'sample-sec-8'; // the Prologue, the chapter the book opens on
const epigraphOf = (b: Rec): Epi | null => ((b.sections as { id: string; epigraph?: Epi }[]).find((s) => s.id === CH)?.epigraph ?? null);
const snapshots = (b: Rec): string[] => ((b.history ?? []) as { auto?: string | null }[]).map((h) => String(h.auto));

async function openWorkshop() {
  await act(async () => {
    fireEvent.click(document.getElementById('tabBtnWorkshop')!);
  });
  await waitFor(() => expect(document.querySelector('#panelWorkshop .ws-root')).not.toBeNull(), { timeout: 10_000 });
}
const buttons = (label: string, root: ParentNode = document) =>
  Array.from(root.querySelectorAll<HTMLButtonElement>('button')).filter((b) => b.textContent!.trim() === label);
const click = async (el: Element | null | undefined) => {
  expect(el, 'the button is there').toBeTruthy();
  await act(async () => {
    fireEvent.click(el!);
  });
};
async function pickEpigraphs() {
  await click(buttons(E['ws.group.manuscript']!, document.getElementById('panelWorkshop')!)[0]);
  await click(Array.from(document.querySelectorAll<HTMLButtonElement>('#panelWorkshop .ol-chip')).find((b) => b.textContent!.startsWith(E['ws.sub.epigraphs']!)));
}
/** Two epigraphs generated and saved; their attach buttons, in the saved list's order. */
async function twoSaved(): Promise<void> {
  for (let i = 0; i < 2; i++) {
    await click(buttons(E['ws.generate']!, document.getElementById('panelWorkshop')!)[0]);
    await click(buttons(E['ws.accept']!, document.getElementById('panelWorkshop')!)[0]);
  }
  await waitFor(() => expect(attachButtons().length).toBe(2));
}
const attachButtons = () => buttons(E['ws.attachEpigraph']!, document.querySelector('#panelWorkshop section[aria-labelledby="wsSavedH"]')!);
const removeButton = () => buttons(E['ws.clearEpigraph']!, document.querySelector('#panelWorkshop section[aria-labelledby="wsSavedH"]')!)[0];
const dialog = () => document.getElementById('modalWsEpigraph');
/** The Undo of a message: the newest one's, or the one `back` messages before it. */
async function undo(back = 0) {
  const b = await waitFor(() => {
    const all = Array.from(document.querySelectorAll<HTMLButtonElement>('.toast-action')).filter((y) => y.textContent === E['chop.undo']);
    const x = all[all.length - 1 - back];
    expect(x).toBeTruthy();
    return x!;
  });
  await click(b);
}
const lastToast = () => Array.from(document.querySelectorAll('.toast')).map((x) => x.textContent ?? '').pop() ?? '';
const lantern = () => structuredClone(fixtures('real').find((x) => x.name === 'real/lantern-coast-book-one')!.book) as Rec;

describe('the Workshop\'s epigraph: a question before a replace, History and Undo for every change', () => {
  it('attach (snapshot, Undo), replace asks (Cancel keeps the old one; confirm, then Undo brings it back), the same one again asks nothing', async () => {
    await openStudio(lantern());
    await openWorkshop();
    await pickEpigraphs();
    await twoSaved();
    const start = await exported();
    expect(epigraphOf(start)).toBeNull();
    const snaps0 = snapshots(start).length;

    // the first attach: no question (nothing to replace), History's snapshot first, a message with Undo
    await click(attachButtons()[0]);
    expect(dialog()).toBeNull();
    const a = await exported();
    const A = epigraphOf(a)!;
    expect(A).toBeTruthy();
    expect(snapshots(a).slice(snaps0)).toEqual(['wsepigraph']);
    expect(tt('history.auto.wsepigraph')).not.toBe('history.auto.wsepigraph');
    await undo();
    expect(epigraphOf(await exported())).toBeNull();
    await click(attachButtons()[0]);
    expect(epigraphOf(await exported())).toEqual(A);

    // a different one: the question shows the one there and the one coming; Cancel writes nothing
    const beforeAsk = JSON.stringify(await exported());
    await click(attachButtons()[1]);
    const d = await waitFor(() => {
      expect(dialog()).not.toBeNull();
      return dialog()!;
    });
    expect(d.textContent).toContain(A.text);
    expect(document.getElementById('wsEpigraphH')!.textContent).toBe(tt('wsepi.replaceAsk', { chapter: 'Prologue' }));
    await click(buttons(E['ws.rename.cancel']!, d)[0]);
    expect(dialog()).toBeNull();
    expect(JSON.stringify(await exported())).toBe(beforeAsk);

    // confirm: the new one is there, a snapshot was taken first; Undo brings the old one back
    const snapsBefore = snapshots(await exported()).length;
    await click(attachButtons()[1]);
    const d2 = await waitFor(() => dialog()!);
    const B = (() => {
      const shown = d2.textContent!;
      expect(shown).toContain(A.text);
      return shown;
    })();
    await click(document.getElementById('btnWsEpigraph'));
    await waitFor(() => expect(dialog()).toBeNull());
    const b = await exported();
    const Bep = epigraphOf(b)!;
    expect(Bep.text).not.toBe(A.text);
    expect(B).toContain(Bep.text);
    expect(snapshots(b).slice(snapsBefore)).toEqual(['wsepigraph']);
    await undo();
    expect(epigraphOf(await exported())).toEqual(A);

    // the same epigraph again: no question, no snapshot, nothing written
    const same = JSON.stringify(await exported());
    await click(attachButtons()[0]);
    expect(dialog()).toBeNull();
    expect(JSON.stringify(await exported())).toBe(same);
    expect(lastToast()).toContain(tt('wsepi.already', { chapter: 'Prologue' }));
  }, 180_000);

  it('Undo after a later change does nothing and says so; Remove then Undo restores the epigraph', async () => {
    await openStudio(lantern());
    await openWorkshop();
    await pickEpigraphs();
    await twoSaved();
    await click(attachButtons()[0]);
    const A = epigraphOf(await exported())!;

    // Remove: a snapshot first, the epigraph gone; Undo puts it back
    const snaps = snapshots(await exported()).length;
    await click(removeButton());
    const removed = await exported();
    expect(epigraphOf(removed)).toBeNull();
    expect(snapshots(removed).slice(snaps)).toEqual(['wsepigraph']);
    await undo();
    expect(epigraphOf(await exported())).toEqual(A);

    // replace A with B, then change it again (Remove); the replace's Undo, one message back, finds B gone: nothing is
    // written and the message says so, naming History's snapshot
    await click(attachButtons()[1]);
    await click(await waitFor(() => document.getElementById('btnWsEpigraph')!));
    await waitFor(() => expect(dialog()).toBeNull());
    await click(removeButton());
    const after = JSON.stringify(await exported());
    await undo(1);
    expect(JSON.stringify(await exported())).toBe(after);
    await waitFor(() => expect(lastToast()).toContain(tt('wsremove.undoChanged', { snap: tt('history.auto.wsepigraph') })));
  }, 180_000);
});
