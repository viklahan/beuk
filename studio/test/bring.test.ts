// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { File as NodeFile } from 'node:buffer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BRING_DAY, BRING_DB, BRING_KEY, BRING_STORE, bringOffer, bringReset, bringTake, bringWaiting, type Brought } from '../src/import/bring';
import { studioDoor, takeDoorReturn } from '../src/cloud/doors';
import { tourBlocked } from '../src/tour/tour';

/* A book kept in the browser by /old-fonts (client/old-fonts/old-fonts.js) and offered by the studio (src/import/bring.ts).
   That the page writes what the studio reads: tests/old-fonts-page.test.ts and, in a browser, tests/old-fonts-browser.test.ts. */

// (Node's own File: jsdom's is lost in the test's database, which copies with Node's structuredClone)
const file = () => new NodeFile(['book'], 'katha.pdf', { type: 'application/pdf' });
/** What the page does, by its own few lines. */
function keep(b: unknown, line: unknown): Promise<void> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(BRING_DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(BRING_STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction(BRING_STORE, 'readwrite');
      tx.objectStore(BRING_STORE).put(b, 'book');
      tx.oncomplete = () => {
        open.result.close();
        localStorage.setItem(BRING_KEY, typeof line === 'string' ? line : JSON.stringify(line));
        resolve();
      };
    };
  });
}
const wait = (ms = 60) => new Promise((r) => setTimeout(r, ms));
afterEach(async () => {
  localStorage.clear();
  await wait(5);
  bringReset();
  document.body.innerHTML = '';
  history.replaceState(null, '', '/');
});

describe('a book brought from /old-fonts', () => {
  it('is offered once the desk is quiet, goes to the import with its fonts, and is deleted when the import has ended', async () => {
    await keep({ file: file(), fonts: [{ name: 'Shree', data: new Uint8Array([1, 2]) }] }, { name: 'katha.pdf', at: Date.now() });
    expect(bringWaiting()).toBe('katha.pdf');
    expect(tourBlocked()).toBe(true);
    let open = true, ended!: () => void;
    const ask = vi.fn(async () => true), got: File[] = [];
    bringOffer({ ask, busy: () => open, bring: (f) => (got.push(f), new Promise<void>((r) => (ended = r))) }, 5);
    await wait();
    expect(ask).not.toHaveBeenCalled(); // signing up comes first
    open = false;
    await wait();
    expect(ask).toHaveBeenCalledTimes(1);
    expect(ask).toHaveBeenCalledWith('katha.pdf');
    const f = got[0] as File & { beukOldFont?: boolean; beukFonts?: Brought['fonts'] };
    expect(got.length).toBe(1);
    expect(f.beukOldFont).toBe(true);
    expect(f.beukFonts?.map((x) => x.name)).toEqual(['Shree']);
    expect(localStorage.getItem(BRING_KEY)).not.toBeNull(); // the tab may still die in the import
    ended();
    await wait();
    expect(localStorage.getItem(BRING_KEY)).toBeNull();
    expect(await bringTake()).toBeNull();
    expect(tourBlocked()).toBe(false);
  });

  it('a no deletes the copy and imports nothing', async () => {
    await keep({ file: file(), fonts: [] }, { name: 'katha.pdf', at: Date.now() });
    const bring = vi.fn(async () => undefined);
    bringOffer({ ask: async () => false, busy: () => false, bring }, 5);
    await wait();
    expect(bring).not.toHaveBeenCalled();
    expect(localStorage.getItem(BRING_KEY)).toBeNull();
    expect(await bringTake()).toBeNull();
  });

  it('an import that fails or is cancelled deletes the copy too, as the privacy page says', async () => {
    // (a cancelled import ends like any other: handleImportFile says it and returns)
    for (const bring of [async () => Promise.reject(new Error('could not be read')), async () => undefined]) {
      await keep({ file: file(), fonts: [] }, { name: 'katha.pdf', at: Date.now() });
      bringOffer({ ask: async () => true, busy: () => false, bring }, 5);
      await wait();
      expect(localStorage.getItem(BRING_KEY)).toBeNull();
      expect(await bringTake()).toBeNull();
      bringReset();
    }
  });

  it('older than a day, or with a line that is not ours, it is deleted unasked', async () => {
    for (const line of [{ name: 'katha.pdf', at: Date.now() - BRING_DAY - 1 }, { name: 'katha.pdf', at: Date.now() + BRING_DAY }, '{', { name: 7 }]) {
      await keep({ file: file(), fonts: [] }, line);
      const ask = vi.fn(async () => true);
      bringOffer({ ask, busy: () => false, bring: async () => undefined }, 5);
      await wait();
      expect(ask).not.toHaveBeenCalled();
      expect(localStorage.getItem(BRING_KEY)).toBeNull();
      expect(await bringTake()).toBeNull();
      bringReset();
    }
  });

  it('nothing waiting: no database is opened', () => {
    const open = vi.spyOn(indexedDB, 'open');
    bringOffer({ ask: async () => true, bring: async () => undefined }, 5);
    expect(open).not.toHaveBeenCalled();
    open.mockRestore();
  });

  it('the door: signed out, the sign-up dialog; signed in, the shelf stays closed', () => {
    const mk = () => ({ openAuth: vi.fn(), setAuthMode: vi.fn(), cloudOpenBook: vi.fn() });
    for (const user of [null, { id: 'u' }]) {
      history.replaceState(null, '', '/studio?signup&then=bring');
      const api = mk(), click = vi.fn(), go = vi.fn();
      studioDoor(api, { available: true, user }, null, click, go);
      expect(api.openAuth).toHaveBeenCalledTimes(user ? 0 : 1);
      expect(click).not.toHaveBeenCalled();
      expect(go).not.toHaveBeenCalled();
      expect(location.search).toBe('');
      expect(takeDoorReturn()).toBeNull();
    }
  });
});
