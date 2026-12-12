import 'fake-indexeddb/auto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import en from '../src/generated/packs/en.json';
import { App } from '../src/App';
import { resetSidePrefsCache } from '../src/book/sidePrefs';
import { LocaleProvider } from '../src/i18n/LocaleProvider';
import { fixtures } from './fixtures';
import { backupClicked } from './backup-wait';

/* Batch 1 in the studio (V 2026-12-08): Delete on a written page's menu, the "Recently removed" group at the foot of
   the panel (collapsed, shown only while it holds something) with Restore on each row and Empty behind Beuk's own
   confirm dialog; Leave out / Put back on a generated page's menu. */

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
  await waitFor(() => expect(document.querySelector('.chop-more')).not.toBeNull(), { timeout: 20_000 });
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
  return out.book;
}
const rowOf = (id: string) => document.querySelector<HTMLElement>(`#structureList .sec-item[data-sec="${id}"]`);
const group = () => document.querySelector<HTMLButtonElement>('#structureList .group-toggle[data-og="removed"]');
const toasts = () => document.getElementById('toasts')!.textContent ?? '';
async function pick(id: string, act_: string) {
  await act(async () => {
    fireEvent.click(rowOf(id)!.querySelector('[data-act="more"]')!);
  });
  const item = document.querySelector<HTMLElement>(`#chopMenu [data-chop-act="${act_}"]`);
  expect(item).not.toBeNull();
  await act(async () => {
    fireEvent.click(item!);
  });
}

describe('Recently removed in the studio', { timeout: 60_000 }, () => {
  it('Delete on a Preface: out of the panel, into Recently removed (collapsed); Restore puts it back where it was', async () => {
    const f = fixtures('real').find((x) => x.name === 'real/bookbinders-letter')!;
    const secs = f.book.sections as Rec[];
    const pf = String(secs.find((s) => s.type === 'preface')!.id);
    const order = secs.map((s) => String(s.id));
    await openStudio(f.book);
    expect(group()).toBeNull();
    await pick(pf, 'del');
    await waitFor(() => expect(rowOf(pf)).toBeNull());
    expect(toasts()).toContain(E['rm.deletedKept']!.replace('{name}', 'A Note on This Edition'));
    const g = group()!;
    expect(g.getAttribute('aria-expanded')).toBe('false');
    expect(g.querySelector('.og-count')!.textContent).toBe('1');
    expect(g.textContent).toContain(E['rm.group']);
    const box = document.getElementById('og-removed')!;
    expect(box.classList.contains('og-collapsed')).toBe(true);
    await act(async () => {
      fireEvent.click(g);
    });
    expect(group()!.getAttribute('aria-expanded')).toBe('true');
    const item = box.querySelector<HTMLElement>(`.rm-item[data-removed="${pf}"]`)!;
    expect(item.querySelector('.sec-name')!.textContent).toContain('A Note on This Edition');
    expect(item.querySelector('.rm-when')!.textContent!.length).toBeGreaterThan(0);
    const restore = item.querySelector<HTMLButtonElement>('[data-act="restore"]')!;
    expect(restore.getAttribute('aria-label')).toBe(E['rm.restoreFor']!.replace('{name}', 'A Note on This Edition'));
    await act(async () => {
      fireEvent.click(restore);
    });
    await waitFor(() => expect(rowOf(pf)).not.toBeNull());
    expect(group()).toBeNull();
    const now = Array.from(document.querySelectorAll<HTMLElement>('#structureList .sec-item[data-sec]')).map((r) => r.dataset.sec);
    expect(now).toEqual(order);
    const b = await exported();
    expect('removed' in b).toBe(false);
  });

  it('Empty asks first in Beuk\'s dialog, naming what goes; Cancel keeps the list; Empty for good clears it', async () => {
    const f = fixtures('real').find((x) => x.name === 'real/bookbinders-letter')!;
    const secs = f.book.sections as Rec[];
    const dd = String(secs.find((s) => s.type === 'dedication')!.id);
    const col = String(secs.find((s) => s.type === 'colophon')!.id);
    await openStudio(f.book);
    await pick(dd, 'del');
    await pick(col, 'del');
    await waitFor(() => expect(group()!.querySelector('.og-count')!.textContent).toBe('2'));
    let b = await exported();
    expect((b.removed as Rec[]).map((e) => (e.section as Rec).id)).toEqual([dd, col]);
    await act(async () => {
      fireEvent.click(group()!);
    });
    await act(async () => {
      fireEvent.click(document.getElementById('btnEmptyRemoved')!);
    });
    await waitFor(() => expect(document.getElementById('confirmTitle')!.textContent).toBe(E['rm.emptyTitle']));
    expect(document.getElementById('confirmBody')!.textContent).toMatch(/\(2, /);
    expect(document.getElementById('btnConfirmYes')!.textContent).toBe(E['rm.emptyYes']);
    await act(async () => {
      fireEvent.click(document.getElementById('btnConfirmNo')!);
    });
    await waitFor(() => expect(document.getElementById('confirmTitle')).toBeNull());
    expect(group()).not.toBeNull();
    await act(async () => {
      fireEvent.click(document.getElementById('btnEmptyRemoved')!);
    });
    await waitFor(() => expect(document.getElementById('btnConfirmYes')).not.toBeNull());
    await act(async () => {
      fireEvent.click(document.getElementById('btnConfirmYes')!);
    });
    await waitFor(() => expect(group()).toBeNull());
    expect(toasts()).toContain(E['rm.emptied']);
    b = await exported();
    expect('removed' in b).toBe(false);
    expect((b.sections as Rec[]).some((s) => s.id === dd || s.id === col)).toBe(false);
  });

  it('a generated page has the "…" too, offering Leave out of the book / Put back in the book', async () => {
    const f = fixtures('real').find((x) => x.name === 'real/bookbinders-letter')!;
    const tp = String((f.book.sections as Rec[]).find((s) => s.type === 'titlepage')!.id);
    await openStudio(f.book);
    await act(async () => {
      fireEvent.click(rowOf(tp)!.querySelector('[data-act="more"]')!);
    });
    const items = Array.from(document.querySelectorAll<HTMLElement>('#chopMenu [role=menuitem]'));
    expect(items.map((i) => [i.dataset.chopAct, i.textContent])).toEqual([['leave', E['chop.leaveOut']]]);
    await act(async () => {
      fireEvent.click(items[0]!);
    });
    await waitFor(() => expect(rowOf(tp)!.classList.contains('excluded')).toBe(true));
    await pick(tp, 'leave');
    await waitFor(() => expect(rowOf(tp)!.classList.contains('excluded')).toBe(false));
  });
});
