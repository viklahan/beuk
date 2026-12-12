import 'fake-indexeddb/auto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { App } from '../src/App';
import { resetSidePrefsCache } from '../src/book/sidePrefs';
import { importToDevice } from '../src/book/store';
import { loadClosure, resetCloudFacts, setClosureLang, setClosureT } from '../src/closure/index';
import { LocaleProvider } from '../src/i18n/LocaleProvider';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { desk } from '../src/environment/page';
import { styleReset } from '../src/style/session';
import { exportReset } from '../src/export/state';
import { cloudReset } from '../src/cloud/cloud';
import { resetCloudProbe } from '../src/pictures/stock';
import { fixtures } from './fixtures';
import { installCanvas } from './print-fixture';
import { hazards } from './hazards';
import { browser, startShelf, type Shelf } from './cloud-server';

type Rec = Record<string, unknown>;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
const PASSWORD = 'correct horse battery';
let off: Shelf;
const realFetch = globalThis.fetch;
let net: ReturnType<typeof browser>;

beforeAll(async () => {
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
});

afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  globalThis.fetch = realFetch;
  cloudReset();
  resetCloudFacts();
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

const LANTERN = () => structuredClone(fixtures('real').find((f) => f.name === 'real/lantern-coast-book-one')!.book) as Rec;
const $ = (id: string) => document.getElementById(id) as HTMLElement;
const click = (el: Element | null) => act(() => void fireEvent.click(el!));
const isOpen = (id: string) => !!$(id) && $(id).classList.contains('open');
const typeId = (id: string, v: string) => act(() => void fireEvent.input(Object.assign($(id) as HTMLInputElement, { value: v })));
let seq = 0;
const email = () => `arcux${++seq}-${Date.now()}@example.test`;

async function studio(shelf: Shelf, doc: Rec = LANTERN()) {
  net = browser(shelf.base);
  globalThis.fetch = net.fetch;
  await importToDevice(doc);
  const r = render(
    <LocaleProvider initial="en">
      <App />
    </LocaleProvider>,
  );
  await waitFor(() => expect($('btnAccount')?.style.display).toBe(''), { timeout: 20_000 });
  return r;
}

async function signUpAndBring(addr: string) {
  await click($('btnAccount'));
  await waitFor(() => expect(isOpen('modalAuth')).toBe(true));
  await click($('authToggle'));
  await typeId('authEmail', addr);
  await typeId('authPassword', PASSWORD);
  await click($('btnAuthSubmit'));
  await waitFor(() => expect(isOpen('modalConfirm')).toBe(true));
  await click($('btnConfirmYes'));
  await waitFor(() => expect(net.requests.some((r) => r.method === 'POST' && r.path === '/api/manuscripts')).toBe(true), { timeout: 20_000 });
}

async function seedShelfBook(title: string): Promise<string> {
  const res = await net.fetch('/api/manuscripts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title, doc: { v: 1, meta: { title }, sections: [{ id: 's1', type: 'chapter', title: 'One', body: 'Hello' }] } }),
  });
  const j = (await res.json()) as { manuscript: { id: string } };
  return j.manuscript.id;
}

async function seedArchiveFile(manuscriptId: string, filename: string, format = 'markdown', preset = ''): Promise<string> {
  const q = `?manuscriptId=${encodeURIComponent(manuscriptId)}&format=${encodeURIComponent(format)}&filename=${encodeURIComponent(filename)}${preset ? `&preset=${encodeURIComponent(preset)}` : ''}`;
  const res = await net.fetch(`/api/exports${q}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: new Uint8Array([35, 32, 72, 101, 108, 108, 111]),
  });
  const j = (await res.json()) as { export: { id: string } };
  return j.export.id;
}

describe('large-shelf archiving and shelf filtering', () => {
  it('scopes, groups, filters, and removes archived exports across a multi-book shelf without losing focus', async () => {
    await studio(off);
    await signUpAndBring(email());

    // Add 5 more books on the shelf (6 total) and archive files across 4 books (8 files total)
    const shelfRes = await net.fetch('/api/manuscripts', {});
    const shelfJson = (await shelfRes.json()) as { manuscripts: Array<{ id: string; title: string }> };
    const openBookId = shelfJson.manuscripts[0].id;
    const b2 = await seedShelfBook('Harbor Fog');
    const b3 = await seedShelfBook('Salt & Cedar');
    const b4 = await seedShelfBook('Winter Meridian');
    await seedShelfBook('Glass Orchard');
    await seedShelfBook('Paper Lanterns');

    await seedArchiveFile(openBookId, 'lantern-coast-kdp.epub', 'epub', 'kdp');
    await seedArchiveFile(openBookId, 'lantern-coast-draft.md', 'markdown');
    await seedArchiveFile(b2, 'harbor-fog-apple.epub', 'epub', 'apple');
    await seedArchiveFile(b2, 'harbor-fog.docx', 'docx');
    await seedArchiveFile(b3, 'salt-cedar.epub', 'epub', 'kobo');
    await seedArchiveFile(b4, 'winter-meridian-proof.html', 'html');
    await seedArchiveFile(b4, 'winter-meridian-print.html', 'print-html');
    await seedArchiveFile(b4, 'winter-meridian-final.md', 'markdown');

    // Open Export modal and jump to the Archive group
    await click($('btnExport'));
    await waitFor(() => expect(isOpen('modalExport')).toBe(true));
    const archiveGroupBtn = document.querySelector('[data-exg="archive"] .exg-head') as HTMLButtonElement;
    await click(archiveGroupBtn);

    // Defaults to "This book" scope showing only the open book's 2 files, with scope switcher + search visible
    await waitFor(() => expect($('archiveList').querySelectorAll('.arc-row').length).toBe(2), { timeout: 20_000 });
    const btnThis = $('archiveList').querySelector('[data-arc-scope="book"]') as HTMLButtonElement;
    const btnAll = $('archiveList').querySelector('[data-arc-scope="all"]') as HTMLButtonElement;
    expect(btnThis.getAttribute('aria-pressed')).toBe('true');
    expect(btnAll.getAttribute('aria-pressed')).toBe('false');
    expect($('archiveList').querySelector('.arc-summary')?.textContent).toContain('8 files');
    expect($('archiveList').querySelector('.arc-summary')?.textContent).toContain('4 books');

    // Switch to "All books": renders 4 collapsible book groups; 4+ books collapses older groups by default
    await click(btnAll);
    await waitFor(() => expect($('archiveList').querySelectorAll('details.arc-book-group').length).toBe(4));
    await waitFor(() => expect($('archiveList').textContent).toContain('Harbor Fog'), { timeout: 20_000 });
    const groups = Array.from($('archiveList').querySelectorAll('details.arc-book-group')) as HTMLDetailsElement[];
    // Current book is first and open; at least one later book group is collapsed for scannability
    expect(groups[0].open).toBe(true);
    expect(groups[0].getAttribute('data-arc-book')).toBe(openBookId);
    expect(groups[0].querySelector('.arc-book-cur')?.textContent).toBe(t('arc.thisBook'));
    expect(groups.some((g) => !g.open)).toBe(true);
    // a book with one file says "1 file", not "1 files" (the …Plural twin)
    const one = groups.find((g) => g.getAttribute('data-arc-book') === b3)!;
    expect(one.querySelector('.arc-book-meta')?.textContent).toMatch(/^1 file · /);
    expect(groups.find((g) => g.getAttribute('data-arc-book') === b4)!.querySelector('.arc-book-meta')?.textContent).toMatch(/^3 files · /);
    expect(hazards($('archiveList').innerHTML, 'archiveList')).toEqual([]);

    // Live filter keeps the exact same <input> node mounted (never loses focus)
    const search = $('archiveList').querySelector('.arc-search') as HTMLInputElement;
    expect(search).toBeTruthy();
    await act(() => {
      search.value = 'harbor';
      fireEvent.input(search);
    });
    expect($('archiveList').querySelector('.arc-search')).toBe(search);
    expect($('archiveList').querySelectorAll('.arc-row').length).toBe(2);
    expect($('archiveList').textContent).toContain('harbor-fog-apple.epub');

    // Clear filter and remove an archived file behind cloudConfirm -> real DELETE /api/exports/:id
    await act(() => {
      search.value = '';
      fireEvent.input(search);
    });
    await click(btnThis);
    await waitFor(() => expect($('archiveList').querySelectorAll('.arc-row').length).toBe(2));
    const delBtn = $('archiveList').querySelector('[data-arc-remove]') as HTMLButtonElement;
    await click(delBtn);
    await waitFor(() => expect(isOpen('modalConfirm')).toBe(true));
    expect($('confirmTitle').textContent).toBe(t('arc.removeTitle'));
    await click($('btnConfirmYes'));
    await waitFor(() => expect($('archiveList').querySelectorAll('.arc-row').length).toBe(1), { timeout: 20_000 });
    expect(net.requests.some((r) => r.method === 'DELETE' && r.path.startsWith('/api/exports/'))).toBe(true);

    // Close export, open Shelf modal: 6 books shows count + search and filters without unmounting the input
    await click($('btnCloseExport'));
    await click($('btnAccount'));
    await waitFor(() => expect(isOpen('modalShelf')).toBe(true));
    await waitFor(() => expect($('shelfList').querySelectorAll('.shelf-row').length).toBe(6), { timeout: 20_000 });
    expect($('shelfList').querySelector('.shelf-count')?.textContent).toBe(t('shelf.count', { n: 6 }));
    const shelfSearch = $('shelfList').querySelector('.shelf-search') as HTMLInputElement;
    expect(shelfSearch).toBeTruthy();
    await act(() => {
      shelfSearch.value = 'cedar';
      fireEvent.input(shelfSearch);
    });
    expect($('shelfList').querySelector('.shelf-search')).toBe(shelfSearch);
    expect($('shelfList').querySelectorAll('.shelf-row').length).toBe(1);
    expect($('shelfList').querySelector('.sh-title')?.textContent).toBe('Salt & Cedar');
    expect(hazards($('modalShelf').outerHTML, 'shelf')).toEqual([]);
  }, 60_000);
});
