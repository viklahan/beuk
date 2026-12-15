import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sigList, sigLoad, sigLoaded } from '../src/signatures/store';

/* My signatures' device store (IndexedDB "beuk-signatures"). Like My themes (src/style/mine.ts), it must let go of
   its connection when the database is deleted or upgraded elsewhere: another tab, or a suite that wipes every
   database between tests. A connection held open blocks that delete, and every open queued behind it waits. */

const DB = 'beuk-signatures';
const names = async (): Promise<string[]> => (await indexedDB.databases()).map((d) => d.name!).filter(Boolean);
const remove = (name: string): Promise<'deleted' | 'blocked' | 'error'> =>
  new Promise((res) => {
    const r = indexedDB.deleteDatabase(name);
    r.onsuccess = () => res('deleted');
    r.onblocked = () => res('blocked');
    r.onerror = () => res('error');
  });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the signature store lets go of its database', () => {
  it('a delete from elsewhere succeeds (never blocked); the next load opens it again', async () => {
    await sigLoad();
    expect(sigLoaded()).toBe(true);
    expect(await names()).toContain(DB);
    expect(await remove(DB)).toBe('deleted');
    expect(await names()).not.toContain(DB);
    await sigLoad();
    expect(await names()).toContain(DB);
    expect(await remove(DB)).toBe('deleted');
  });

  it('an upgrade from elsewhere is not blocked either', async () => {
    await sigLoad();
    const outcome = await new Promise<string>((res) => {
      const r = indexedDB.open(DB, 99);
      r.onblocked = () => res('blocked');
      r.onsuccess = () => {
        r.result.close();
        res('opened');
      };
      r.onerror = () => res('error');
    });
    expect(outcome).toBe('opened');
    expect(await remove(DB)).toBe('deleted');
  });

  it('no IndexedDB at all (a private window that refuses it): the list loads empty and nothing throws', async () => {
    vi.stubGlobal('indexedDB', undefined);
    await expect(sigLoad()).resolves.toBeUndefined();
    expect(sigList()).toEqual([]);
  });
});
