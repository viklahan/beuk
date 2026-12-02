import 'fake-indexeddb/auto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import en from '../src/generated/packs/en.json';
import { App } from '../src/App';
import { resetSidePrefsCache } from '../src/book/sidePrefs';
import { LocaleProvider } from '../src/i18n/LocaleProvider';
import { fixtures } from './fixtures';
import { backupClicked } from './backup-wait';

/* BEUK:frontishidden (controller review of #127, 2026-12-01). A frontispiece draws only its picture (1.0's
   frontBackHtml: the first picture marker and its caption). Retyping a section with words into one used to make the
   words vanish from the EPUB and print without a word to the writer. Held here, in the studio:
   - retyping a section whose text has words asks first, saying how many (the studio's count: a picture marker reads as
     its caption, and the caption of the picture the frontispiece draws is drawn, so it is not counted); Cancel is the
     default, and Cancel keeps the type;
   - confirming retypes, and the text is byte for byte what it was;
   - the frontispiece's editor then says the same words in a quiet line above it;
   - retyping a section with no words asks nothing. */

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
async function secs(): Promise<Rec[]> {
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
  return out.book.sections as Rec[];
}
async function open(id: string) {
  await act(async () => {
    fireEvent.click(document.querySelector(`#structureList .sec-item[data-sec="${id}"]`)!);
  });
  await waitFor(() => expect(document.querySelector('#structureList .sec-item.active')!.getAttribute('data-sec')).toBe(id));
}
const sel = () => document.getElementById('secTypeSel') as HTMLSelectElement;

/* six words of text, and a picture whose caption ("The harbour", two words) is the one the frontispiece would draw */
const WORDS = 'The ferry left before the light.\n\n![A chart](img:fpnochart "The harbour")';
const HIDDEN = E['frontis.hiddenPlural']!.replace('{n}', '6');

/** The Luna's Beach book with two chapters of our own first in its body: one with WORDS, one with no text at all. */
function book(): Rec {
  const b = structuredClone(fixtures('real').find((x) => x.name === 'real/lunas-beach-standalone')!.book) as Rec & { sections: Rec[] };
  const ch = b.sections.find((s) => s.type === 'chapter')!;
  const at = b.sections.indexOf(ch);
  b.sections.splice(at, 0, { ...structuredClone(ch), id: 'fpwords1', title: 'Harbour notes', number: '', content: WORDS, scenes: [] }, { ...structuredClone(ch), id: 'fpempty1', title: 'Blank', number: '', content: '', scenes: [] });
  return b;
}

describe('retyping into a frontispiece: words it would not draw are asked about first', () => {
  it('a section with words: the retype asks, saying how many; Cancel is the default and keeps the type', async () => {
    await openStudio(book());
    await open('fpwords1');
    expect(sel().value).toBe('body:chapter');
    await act(async () => {
      fireEvent.change(sel(), { target: { value: 'front:frontispiece' } });
    });
    await waitFor(() => expect(document.getElementById('confirmBody')).not.toBeNull());
    expect(document.getElementById('confirmTitle')!.textContent).toBe(E['frontis.retypeTitle']);
    expect(document.getElementById('confirmBody')!.textContent).toBe(HIDDEN);
    expect(document.getElementById('btnConfirmYes')!.textContent).toBe(E['frontis.retypeYes']);
    const no = document.getElementById('btnConfirmNo')!;
    expect(no.textContent).toBe(E['frontis.cancel']);
    expect(document.activeElement).toBe(no); // Cancel holds the focus: Enter keeps the type
    expect(no.className).toContain('primary');
    await act(async () => {
      fireEvent.click(no);
    });
    await waitFor(() => expect(document.getElementById('confirmBody')).toBeNull());
    const s = (await secs()).find((x) => x.id === 'fpwords1')!;
    expect(s).toMatchObject({ kind: 'body', type: 'chapter', content: WORDS });
    expect(sel().value).toBe('body:chapter');
  }, 60_000);

  it('confirmed: it is a frontispiece, its text byte for byte what it was, and its editor says what is not drawn', async () => {
    await openStudio(book());
    await open('fpwords1');
    await act(async () => {
      fireEvent.change(sel(), { target: { value: 'front:frontispiece' } });
    });
    await waitFor(() => expect(document.getElementById('btnConfirmYes')).not.toBeNull());
    await act(async () => {
      fireEvent.click(document.getElementById('btnConfirmYes')!);
    });
    await waitFor(() => expect(sel().value).toBe('front:frontispiece'));
    const s = (await secs()).find((x) => x.id === 'fpwords1')!;
    expect(s).toMatchObject({ kind: 'front', type: 'frontispiece' });
    expect(s.content).toBe(WORDS);
    await waitFor(() => expect(document.getElementById('frontisHiddenNote')?.textContent).toBe(HIDDEN));
  }, 60_000);

  it('a section with no words is retyped without a question, and its editor has no such line', async () => {
    await openStudio(book());
    await open('fpempty1');
    await act(async () => {
      fireEvent.change(sel(), { target: { value: 'front:frontispiece' } });
    });
    await waitFor(() => expect(sel().value).toBe('front:frontispiece'));
    expect(document.getElementById('confirmBody')).toBeNull();
    const s = (await secs()).find((x) => x.id === 'fpempty1')!;
    expect(s).toMatchObject({ kind: 'front', type: 'frontispiece', content: '' });
    expect(document.getElementById('frontisHiddenNote')).toBeNull();
  }, 60_000);
});
