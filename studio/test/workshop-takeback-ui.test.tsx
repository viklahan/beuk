import 'fake-indexeddb/auto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import en from '../src/generated/packs/en.json';
import { App } from '../src/App';
import { resetSidePrefsCache } from '../src/book/sidePrefs';
import { generateDeterministic } from '../src/generators/deterministic';
import { formatFrameAsContainer } from '../src/generators/frames';
import { LocaleProvider } from '../src/i18n/LocaleProvider';
import { translate, type Pack } from '../src/i18n/translate';
import type { FrameItem } from '../../src/generators/types.js';
import { fixtures } from './fixtures';
import { backupClicked } from './backup-wait';

/* The way back from the Workshop's writes, in the studio (WorkshopPanel.tsx, TakeBackDialog.tsx; V 2026-12-02:
   "Whatever we insert in the chapter from Workshop should also be deleted from the chapter from Workshop"). Insert a
   document or an image brief, apply a chapter or book title: the saved card offers the way back; it asks first; after
   it the book is exactly what it was before the write (the backup, History aside), and Undo gives the write back. A
   record whose text the chapter no longer holds exactly, or holds twice, offers nothing and says why. */

type Rec = Record<string, unknown>;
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
}
/** The book as the device's backup writes it, History aside (a take-back adds a snapshot there on purpose). */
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
  const b = out.book;
  delete b.history;
  delete b.historyPool;
  return b;
}
/** Where two books differ (the first few paths), so a failure names the place instead of printing two books. */
function differ(a: unknown, b: unknown, at = '', out: string[] = []): string[] {
  if (out.length >= 5 || JSON.stringify(a) === JSON.stringify(b)) return out;
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    for (const k of new Set([...Object.keys(a as Rec), ...Object.keys(b as Rec)])) differ((a as Rec)[k], (b as Rec)[k], at + '.' + k, out);
    if (Object.keys(a as Rec).join() !== Object.keys(b as Rec).join() && !out.length) out.push(at + ' (key order)');
    return out;
  }
  if (typeof a === 'string' && typeof b === 'string') {
    let i = 0;
    while (i < a.length && a[i] === b[i]) i++;
    out.push(`${at} (lengths ${a.length} / ${b.length}) from ${i}: ${JSON.stringify(a.slice(Math.max(0, i - 40), i + 160))} != ${JSON.stringify(b.slice(Math.max(0, i - 40), i + 160))}`);
    return out;
  }
  out.push(`${at}: ${JSON.stringify(a)?.slice(0, 300)} != ${JSON.stringify(b)?.slice(0, 300)}`);
  return out;
}
const same = (a: Rec, b: Rec) => expect(differ(a, b).join('\n')).toBe('');
const content = (b: Rec, id: string) => ((b.sections as { id: string; content?: string }[]).find((s) => s.id === id)?.content ?? '');
async function openWorkshop() {
  await act(async () => {
    fireEvent.click(document.getElementById('tabBtnWorkshop')!);
  });
  await waitFor(() => expect(document.querySelector('#panelWorkshop .ws-root')).not.toBeNull(), { timeout: 10_000 });
}
const button = (label: string) =>
  Array.from(document.querySelectorAll<HTMLButtonElement>('#panelWorkshop button')).find((b) => b.textContent!.trim() === label);
const click = async (el: Element | null | undefined) => {
  expect(el, 'the button is there').toBeTruthy();
  await act(async () => {
    fireEvent.click(el!);
  });
};
async function pick(group: string, sub: string) {
  await click(button(E[group]!));
  await click(Array.from(document.querySelectorAll<HTMLButtonElement>('#panelWorkshop .ol-chip')).find((b) => b.textContent!.startsWith(E[sub]!)));
}
async function generateAndAccept() {
  await click(button(E['ws.generate']!));
  await click(button(E['ws.accept']!));
}
const savedCard = () => document.querySelector('#panelWorkshop section[aria-labelledby="wsSavedH"] .ws-card:not(.ws-current)')!;
const takeBackButtons = () => Array.from(savedCard().querySelectorAll<HTMLButtonElement>('.ws-takeback'));
async function confirmTakeBack(label: string, shows: (dialog: HTMLElement) => void) {
  await click(takeBackButtons().find((b) => b.textContent === label));
  const dialog = await waitFor(() => {
    const d = document.getElementById('modalWsTakeBack');
    expect(d).not.toBeNull();
    return d!;
  });
  shows(dialog);
  await act(async () => {
    fireEvent.click(document.getElementById('btnWsTakeBack')!);
  });
  await waitFor(() => expect(document.getElementById('modalWsTakeBack')).toBeNull());
}
async function undo() {
  const b = await waitFor(() => {
    // the newest message's Undo (an earlier round's message may still be up)
    const x = Array.from(document.querySelectorAll<HTMLButtonElement>('.toast-action')).filter((y) => y.textContent === E['chop.undo']).pop();
    expect(x).toBeTruthy();
    return x!;
  });
  await click(b);
}
const lantern = () => structuredClone(fixtures('real').find((x) => x.name === 'real/lantern-coast-book-one')!.book);
const CH = 'sample-sec-8'; // the Prologue, the chapter the book opens on

describe('taking back what the Workshop wrote', () => {
  it('a document and an image brief: Remove from the chapter gives it back byte for byte; Undo puts it back', async () => {
    await openStudio(lantern());
    await openWorkshop();
    for (const [group, sub, insert] of [
      ['ws.group.manuscript', 'ws.sub.frames', 'ws.insertFrame'],
      ['ws.group.prompts', 'ws.sub.images', 'ws.insertImageBrief'],
    ] as const) {
      await pick(group, sub);
      await generateAndAccept();
      const accepted = await exported();
      expect(takeBackButtons().length, 'nothing to take back before an insert').toBe(0);
      await click(button(E[insert]!));
      const inserted = await exported();
      expect(content(inserted, CH)).not.toBe(content(accepted, CH));
      expect(content(inserted, CH).startsWith(content(accepted, CH))).toBe(true);
      const removeLabel = tt('wsremove.removeFrom', { chapter: 'Prologue' });
      await waitFor(() => expect(takeBackButtons().map((b) => b.textContent)).toEqual([removeLabel]));
      // the question shows exactly the block that comes out; Cancel changes nothing
      await click(takeBackButtons()[0]);
      const pre = document.querySelector('#modalWsTakeBack .ws-take-block')!.textContent!;
      expect(content(inserted, CH).endsWith('\n\n' + pre)).toBe(true);
      expect(document.getElementById('wsTakeBackH')!.textContent).toBe(tt('wsremove.removeAsk', { chapter: 'Prologue' }));
      await click(Array.from(document.querySelectorAll<HTMLButtonElement>('#modalWsTakeBack button')).find((b) => b.textContent === E['ws.rename.cancel']));
      expect(document.getElementById('modalWsTakeBack')).toBeNull();
      same(await exported(), inserted);
      // Remove: the chapter text is what it was before the insert, byte for byte, and so is the whole book
      await confirmTakeBack(removeLabel, () => undefined);
      const removed = await exported();
      expect(content(removed, CH)).toBe(content(accepted, CH));
      same(removed, accepted);
      expect(JSON.stringify(removed)).toBe(JSON.stringify(accepted));
      await waitFor(() => expect(takeBackButtons().length).toBe(0));
      // Undo: the block and its record are back
      await undo();
      const back = await exported();
      same(back, inserted);
      expect(JSON.stringify(back)).toBe(JSON.stringify(inserted));
      await waitFor(() => expect(takeBackButtons().map((b) => b.textContent)).toEqual([removeLabel]));
      // leave the chapter as it was for the next round
      await confirmTakeBack(removeLabel, () => undefined);
      expect(content(await exported(), CH)).toBe(content(accepted, CH));
    }
  }, 180_000);

  it('a chapter title and a book title: Restore previous puts them back; Undo applies them again', async () => {
    await openStudio(lantern());
    await openWorkshop();
    for (const [sub, apply, restore, ask] of [
      ['ws.sub.chapters', 'ws.applyChapterTitle', 'wsremove.restoreTitle', 'wsremove.restoreAsk'],
      ['ws.sub.titles', 'ws.applyBookTitle', 'wsremove.restoreBookTitle', 'wsremove.restoreBookAsk'],
    ] as const) {
      await pick('ws.group.naming', sub);
      await generateAndAccept();
      const accepted = await exported();
      await click(button(E[apply]!));
      const applied = await exported();
      expect(JSON.stringify(applied)).not.toBe(JSON.stringify(accepted));
      await waitFor(() => expect(takeBackButtons().map((b) => b.textContent)).toEqual([E[restore]]));
      await confirmTakeBack(E[restore]!, (d) => {
        expect(document.getElementById('wsTakeBackH')!.textContent).toBe(E[ask]);
        const was = sub === 'ws.sub.chapters' ? 'Prologue' : 'The Lantern Coast';
        expect(d.querySelector('.ws-take-back')!.textContent).toBe(tt('wsremove.goesBack', { value: was }));
      });
      same(await exported(), accepted);
      await waitFor(() => expect(takeBackButtons().length).toBe(0));
      await undo();
      same(await exported(), applied);
      await waitFor(() => expect(takeBackButtons().map((b) => b.textContent)).toEqual([E[restore]]));
    }
  }, 180_000);

  it('a record the chapter no longer holds exactly says so and offers nothing; one held twice cannot be told apart', async () => {
    const book = lantern();
    const fr = generateDeterministic({ kind: 'frames', count: 1, language: 'en', frameKind: 'telegram', seed: 'tb-ui' }).items[0] as FrameItem;
    const block = formatFrameAsContainer(fr, 'Telegram');
    const secs = book.sections as { id: string; content?: string }[];
    const ch9 = secs.find((s) => s.id === 'sample-sec-9')!;
    // the Prologue holds an edited copy (the writer changed one value); chapter one holds it twice
    const s8 = secs.find((s) => s.id === CH)!;
    s8.content = s8.content + '\n\n' + block.replace(fr.fields[0]!.value, fr.fields[0]!.value + ' (edited)');
    ch9.content = ch9.content + '\n\n' + block + '\n\n' + block;
    book.generated = {
      frames: [{ ...fr, placements: [{ kind: 'insert', sectionId: CH, text: block }, { kind: 'insert', sectionId: 'sample-sec-9', text: block }] }],
    };
    await openStudio(book);
    const before = JSON.stringify(await exported());
    await openWorkshop();
    await pick('ws.group.manuscript', 'ws.sub.frames');
    await waitFor(() => expect(savedCard()).toBeTruthy());
    expect(takeBackButtons().length).toBe(0);
    const lines = Array.from(savedCard().querySelectorAll('.ws-placed')).map((x) => [x.getAttribute('data-state'), x.textContent]);
    expect(lines).toEqual([
      ['changed', tt('wsremove.changed', { chapter: 'Prologue' })],
      ['many', tt('wsremove.many', { chapter: 'The Ferry Crossing' })],
    ]);
    expect(JSON.stringify(await exported())).toBe(before);
  }, 120_000);
});
