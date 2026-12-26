import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { App } from '../src/App';
import { resetSidePrefsCache } from '../src/book/sidePrefs';
import { importToDevice } from '../src/book/store';
import { LocaleProvider } from '../src/i18n/LocaleProvider';
import { fixtures } from './fixtures';

/* Aris's room in the studio: opened by its button only, and what the writer tells her there. */

type Rec = Record<string, unknown>;
// jsdom draws nothing; ProseMirror asks where the selection stands to scroll to it
Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect ??= () => new DOMRect();
beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('beuk.tour.v1', 'done');
  resetSidePrefsCache();
});
afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  for (const d of await indexedDB.databases())
    if (d.name) await new Promise<void>((res) => { const r = indexedDB.deleteDatabase(d.name!); r.onsuccess = r.onerror = r.onblocked = () => res(); });
});

const TEXT = [
  'She saw that the lamp was out. Rain fell on the roof.\n\n“The forged will is mine,” said Tomas.',
  'He found the drawer. She noticed that the sea was loud.',
];
async function open(lang = 'en') {
  const book = structuredClone(fixtures('real').find((x) => x.name === 'real/bookbinders-letter')!.book) as Rec & { sections: Rec[]; meta: Rec };
  const body = book.sections.find((s) => s.kind === 'body')!;
  book.meta.language = lang;
  book.sections = TEXT.map((content, i) => ({ ...structuredClone(body), id: 'sec' + (i + 1), type: 'chapter', number: String(i + 1), title: 'Part ' + (i + 1), content, scenes: [] }));
  book.activeId = 'sec1';
  delete book.bible;
  await importToDevice(book);
  render(<LocaleProvider initial="en"><App /></LocaleProvider>);
  await waitFor(() => expect(document.getElementById('btnHouseEditor')!.getAttribute('aria-disabled')).toBeNull(), { timeout: 20_000 });
}
const room = () => document.getElementById('modalHouseEditor');
async function ask() {
  fireEvent.click(document.getElementById('btnHouseEditor')!);
  await waitFor(() => expect(room()!.querySelector('.ared-body, .ins-none')).not.toBeNull(), { timeout: 20_000 });
}
const flags = () => [...room()!.querySelectorAll<HTMLElement>('.ared-flags > li')];
const button = (el: Element, label: string) => [...el.querySelectorAll('button')].find((b) => b.textContent === label)!;
const leave = () => { fireEvent.keyDown(document, { key: 'Escape' }); };

describe('Aris’s room', () => {
  it('nothing until she is called; a dismissed passage is gone when she reads again, and can be brought back', async () => {
    const sent = vi.spyOn(globalThis, 'fetch');
    await open();
    expect(room()).toBeNull();
    await ask();
    expect(flags().map((f) => f.querySelector('blockquote')!.textContent)).toEqual(expect.arrayContaining(['She saw that the lamp was out.', 'She noticed that the sea was loud.']));
    // the studio asks its own server for its settings as it starts; no request ever carries the book's words
    for (const [url, init] of sent.mock.calls) expect(String(url) + String(init?.body ?? '')).not.toMatch(/lamp|forged|the sea was loud/);
    fireEvent.click(button(flags().find((f) => f.textContent!.includes('lamp'))!, 'Leave this one'));
    await waitFor(() => expect(flags()).toHaveLength(1));
    leave();
    await waitFor(() => expect(room()).toBeNull());
    await ask();
    expect(flags().map((f) => f.querySelector('blockquote')!.textContent)).toEqual(['She noticed that the sea was loud.']);
    fireEvent.click(button(document.getElementById('houseAway')!, 'Bring back'));
    await waitFor(() => expect(flags()).toHaveLength(2));
    fireEvent.click(button(room()!, 'This chapter'));
    await waitFor(() => expect(flags()).toHaveLength(1));
  });

  it('a secret marked in the room: she asks about the line spoken too early, and Show me opens the chapter on it', async () => {
    await open();
    await ask();
    const set = (el: Element, value: string) => fireEvent.change(el, { target: { value } });
    set(document.getElementById('houseSecretName')!, 'The will');
    set(document.getElementById('houseSecretWords')!, 'forged will, false will');
    fireEvent.click(button(document.getElementById('houseSecrets')!, 'Add secret'));
    const card = await waitFor(() => { const s = room()!.querySelector('.ared-secret'); expect(s).not.toBeNull(); return s!; });
    set(card.querySelector('input')!, 'Tomas');
    set(card.querySelector('select')!, 'sec:sec2');
    fireEvent.click(button(card, 'Add'));
    const f = await waitFor(() => { const x = room()!.querySelector('[data-kind="secret"]'); expect(x).not.toBeNull(); return x!; });
    expect(f.querySelector('.ared-say')!.textContent).toBe('Tomas speaks of “The will” before the place you marked. Is that meant?');
    fireEvent.click(button(f, 'Show me'));
    await waitFor(() => expect(room()).toBeNull());
    expect(document.getElementById('manuscript')!.getAttribute('data-section')).toBe('0');
  });

  it('a book in French: she says she looks only for repeats', async () => {
    await open('fr');
    await ask();
    expect(room()!.textContent).toContain('In this book she looks only for phrases that come back and sentences that keep beginning the same way.');
    expect(document.getElementById('houseSecrets')).toBeNull();
  });
});
