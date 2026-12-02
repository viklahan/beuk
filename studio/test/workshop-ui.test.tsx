import 'fake-indexeddb/auto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import en from '../src/generated/packs/en.json';
import { App } from '../src/App';
import { resetSidePrefsCache } from '../src/book/sidePrefs';
import { generateDeterministic } from '../src/generators/deterministic';
import { LocaleProvider } from '../src/i18n/LocaleProvider';
import { BOOK_LANGUAGES, type BookLanguage, type NameItem } from '../../src/generators/types.js';
import { fixtures } from './fixtures';
import { backupClicked } from './backup-wait';

/* The Workshop tab in the studio (studio/src/workshop/WorkshopPanel.tsx): offline only. Generate deals exactly what the
   offline generator gives for the panel's settings and seed (the wiring, beside tests/generators-deterministic.test.ts for
   the engine); Accept puts the name into the book (the backup has it, and a new studio on the device opens the book with it);
   opening the tab and generating without accepting leave the book exactly as it was; and there is no provider choice and
   no key field anywhere in the panel. */

type Rec = Record<string, unknown>;
const E = en as Record<string, string>;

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

const backupFile = (book: unknown) => new File([JSON.stringify({ format: 'beuk-backup', version: 1, exportedAt: '2026-10-31T00:00:00.000Z', book })], 'a.beuk-backup.json', { type: 'application/json' });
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
async function openWorkshop() {
  await act(async () => {
    fireEvent.click(document.getElementById('tabBtnWorkshop')!);
  });
  await waitFor(() => expect(document.querySelector('#panelWorkshop .ws-root')).not.toBeNull(), { timeout: 10_000 });
  expect(document.getElementById('panelWorkshop')!.style.display).toBe('');
  expect(document.getElementById('panelContent')!.style.display).toBe('none');
}
const button = (label: string) =>
  Array.from(document.querySelectorAll<HTMLButtonElement>('#panelWorkshop button')).find((b) => b.textContent!.trim() === label)!;
const cardTitles = (section: string) =>
  Array.from(document.querySelectorAll(`#panelWorkshop section[aria-labelledby="${section}"] .ws-card .ws-title`)).map((x) => x.textContent!.replace(/\s*\(.*\)$/, '').trim());

// a book with no Covenant and nothing accepted, so the panel excludes no names: its batch is the generator's own
function plainBook(): Rec {
  const f = fixtures('real').find((x) => x.name === 'real/salt-road-standalone')!;
  const book = structuredClone(f.book);
  delete book.bible;
  delete book.generated;
  return book;
}

describe('the Workshop tab', () => {
  it('Generate deals the offline generator’s batch for the seed; opening and generating change nothing in the book', async () => {
    const book = plainBook();
    await openStudio(book);
    const before = JSON.stringify(await exported());
    await openWorkshop();
    expect(document.querySelectorAll('#panelWorkshop .ws-card').length).toBe(0);
    await act(async () => {
      fireEvent.click(button(E['ws.generate']!));
    });
    // the panel starts on the book's language when the generator has it (asBookLanguage), else English
    const code = String((book.meta as Rec | undefined)?.language ?? '');
    const lang: BookLanguage = (BOOK_LANGUAGES as readonly string[]).includes(code) ? (code as BookLanguage) : 'en';
    const want = generateDeterministic(
      { kind: 'names', count: 5, language: lang, seed: 'chapter-1', nameKind: 'person', gender: 'any' },
      undefined,
      { displays: new Set(), given: new Set(), surnames: new Set() },
    ).items as NameItem[];
    expect(want.length).toBe(5);
    expect(cardTitles('wsCandH')).toEqual(want.map((n) => n.display));
    expect(JSON.stringify(await exported())).toBe(before);
  }, 60_000);

  it('Accept puts the name in the book, and it is there after a reload', async () => {
    await openStudio(plainBook());
    await openWorkshop();
    await act(async () => {
      fireEvent.click(button(E['ws.generate']!));
    });
    const first = cardTitles('wsCandH')[0]!;
    await act(async () => {
      fireEvent.click(button(E['ws.accept']!));
    });
    expect(button(E['ws.accepted']!)).toBeTruthy();
    const out = await exported();
    const names = ((out.generated as Rec).names as NameItem[]).map((n) => n.display);
    expect(names).toEqual([first]);
    expect(cardTitles('wsSavedH')).toEqual([first]);
    // a reload: a new studio on this device opens the book the device stored, with the accepted name in it
    cleanup();
    render(
      <LocaleProvider initial="en">
        <App />
      </LocaleProvider>,
    );
    await waitFor(() => expect(document.querySelector('#manuscript .ms-editor')).not.toBeNull(), { timeout: 20_000 });
    await openWorkshop();
    expect(cardTitles('wsSavedH')).toEqual([first]);
  }, 90_000);

  it('Rename changes nothing until confirmed, changes only the ticked places, and one Undo gives the book back', async () => {
    const f = fixtures('real').find((x) => x.name === 'real/lantern-coast-book-one')!;
    await openStudio(f.book);
    const before = JSON.stringify(await exported());
    await openWorkshop();
    await act(async () => {
      fireEvent.click(button(E['ws.generate']!));
    });
    await act(async () => {
      fireEvent.click(button(E['ws.accept']!));
    });
    const to = cardTitles('wsSavedH')[0]!;
    const openRename = async () => {
      await act(async () => {
        fireEvent.click(button(E['ws.rename.open']!));
      });
      await waitFor(() => expect(document.querySelector('#modalWsRename')).not.toBeNull());
    };
    const boxes = () => Array.from(document.querySelectorAll<HTMLInputElement>('#modalWsRename .ws-occ input[type="checkbox"]'));
    const accepted = JSON.stringify(await exported());
    // the list, then Cancel: nothing changes
    await openRename();
    expect(boxes().length).toBeGreaterThan(1);
    expect(boxes().every((b) => b.checked)).toBe(true);
    await act(async () => {
      fireEvent.click(Array.from(document.querySelectorAll<HTMLButtonElement>('#modalWsRename button')).find((b) => b.textContent === E['ws.rename.cancel'])!);
    });
    expect(document.querySelector('#modalWsRename')).toBeNull();
    expect(JSON.stringify(await exported())).toBe(accepted);
    // untick the first place, Rename the rest
    await openRename();
    // the first place in the list is the first in its field: no earlier renamed place stands in the words before it
    const ctx = document.querySelector('#modalWsRename .ws-occ li .ws-occ-ctx')!;
    const mark = ctx.querySelector('mark')!.textContent!;
    const lead = (ctx.textContent!.slice(0, ctx.textContent!.indexOf(mark)).replace(/^…/, '')).slice(-20);
    await act(async () => {
      fireEvent.click(boxes()[0]!);
    });
    const n = boxes().filter((b) => b.checked).length;
    await act(async () => {
      fireEvent.click(Array.from(document.querySelectorAll<HTMLButtonElement>('#modalWsRename button')).find((b) => b.classList.contains('primary'))!);
    });
    await waitFor(() => expect(document.querySelector('#modalWsRename')).toBeNull());
    const renamed = JSON.stringify(await exported());
    expect(renamed).not.toBe(accepted);
    expect(renamed.split(to).length - 1).toBeGreaterThanOrEqual(n);
    // the unticked place still reads as it did: the words before it and the name as found
    const texts = ((JSON.parse(renamed) as { sections: { title?: string; subtitle?: string; content?: string }[] }).sections)
      .map((x) => [x.title ?? '', x.subtitle ?? '', x.content ?? ''].join('\n').replace(/\s+/g, ' '))
      .join('\n');
    expect(texts).toContain((lead + mark).replace(/\s+/g, ' '));
    // one Undo
    const undo = await waitFor(() => {
      const b = Array.from(document.querySelectorAll<HTMLButtonElement>('.toast-action')).find((x) => x.textContent === E['chop.undo']);
      expect(b).toBeTruthy();
      return b!;
    });
    await act(async () => {
      fireEvent.click(undo);
    });
    expect(JSON.stringify(await exported())).toBe(accepted);
    expect(accepted).not.toBe(before); // the accepted name is in the book; the text is as it was
  }, 120_000);

  it('offers no provider choice and no key field', async () => {
    await openStudio(plainBook());
    await openWorkshop();
    for (const k of ['ws.presets', 'ws.options']) {
      const b = button(E[k]!);
      if (!b) continue;
      await act(async () => {
        fireEvent.click(b);
      });
    }
    const panel = document.getElementById('panelWorkshop')!;
    expect(panel.textContent).not.toMatch(/gemini|api key/i);
    expect(panel.querySelector('input[type="password"]')).toBeNull();
    expect(panel.querySelectorAll('input[type="text"]').length).toBeGreaterThan(0);
  }, 60_000);
});
