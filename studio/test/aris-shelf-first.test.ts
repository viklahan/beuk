import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cloudFacts, resetCloudFacts } from '../src/closure/index';

/* Aris reads the shelf's copy: what is typed and not yet saved is saved before a call, and a save that did not land is
   said instead of sending an older page. */

const cloud = vi.hoisted(() => ({ loaded: null as null | { vars: { cloudDirty: boolean }; api: { cloudSaveNow: () => Promise<void> } } }));
vi.mock('../src/cloud/cloud', () => ({ cloudIfLoaded: () => cloud.loaded }));
const { shelfFirst } = await import('../src/aris/shelf');

let saves = 0;
const desk = (save: (vars: { cloudDirty: boolean }) => void) => {
  const vars = { cloudDirty: true };
  cloud.loaded = { vars, api: { cloudSaveNow: async () => { saves++; save(vars); } } };
};
beforeEach(() => {
  saves = 0;
  cloudFacts.user = { id: 'u' };
});
afterEach(resetCloudFacts);

it('saves what is unsaved first, and asks for no save when there is none', async () => {
  desk((v) => { v.cloudDirty = false; });
  expect(await shelfFirst()).toBeNull();
  expect(await shelfFirst()).toBeNull();
  expect(saves).toBe(1);
});

it('goes on when the save landed and the writer has typed since', async () => {
  desk(() => { cloudFacts.syncStatus = 'saving'; });
  expect(await shelfFirst()).toBeNull();
});

it('says so when the save did not land, or is still out when the writer stops it', async () => {
  desk(() => { cloudFacts.syncStatus = 'failed'; });
  expect(await shelfFirst()).toMatch(/not on your shelf yet/);
  cloud.loaded!.api.cloudSaveNow = () => new Promise(() => undefined);
  const stop = new AbortController();
  const waiting = shelfFirst(stop.signal);
  stop.abort();
  expect(await waiting).toMatch(/not on your shelf yet/);
});
