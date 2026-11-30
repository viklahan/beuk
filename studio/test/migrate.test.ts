import 'fake-indexeddb/auto';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import * as Y from 'yjs';
import { IndexeddbPersistence } from 'y-indexeddb';
import { prosemirrorToYXmlFragment } from 'y-prosemirror';
import { LAYOUT, META, bodyEntries, escKey, exportBookV2, importBook, importBookV2, isV1, toDoc } from '@book/editor/index.js';
import { readBook } from '@book/read.js';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { App } from '../src/App';
import { resetSidePrefsCache } from '../src/book/sidePrefs';
const sw = vi.hoisted(() => ({ reg: null as unknown }));
vi.mock('../src/sw-register', async (orig) => ({ ...((await orig()) as object), swRegistration: () => Promise.resolve(sw.reg) }));
import {
  MOVED_KEY, MigrationBlockedError, aloneOnGeneration, changedOldCopy, firstDifference, migrateGeneration, movedRecord, readStoredDoc, releaseWaitingWorker,
} from '../src/book/migrate';
import {
  BY_WRITER, LEGACY_EPOCH, REGISTRY_KEY, REGISTRY_KEY_V3, bodyDbName, bookOf, dbNameFor, discoverBook, forgetBook, importToDevice, markStaging, newSpine, openStoredBook, openStoredV3,
  persistGeneration, remember, retryUnmoved, setAside, stagingName, UNMOVED_KEY, unmovedRemembered, type BlockedBook, dbNameV2, listGenerations, newEpoch, parseDbName, readRegistry, startBook, type OpenBook, type Opener,
} from '../src/book/store';
import { loadClosure, setClosureLang, setClosureT } from '../src/closure/index';
import { desk } from '../src/environment/page';
import { LocaleProvider } from '../src/i18n/LocaleProvider';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { exportReset } from '../src/export/state';
import { styleReset } from '../src/style/session';
import { fixtures } from './fixtures';

/* Agora Part 0B, Task 6: a device book stored by an older build (model v2, or v1 before it) opens as model v3. The old
   generation is exported, imported into a NEW v3 generation (a staging one), that generation is opened again from the
   device, and the two exports must be equal word for word; only then is it the book's. Never in place, and the old
   generation is never touched (controller ruling R1): its database keeps exactly the bytes it had. It runs alone: under
   the Web Lock beuk-next-migrate-<id>, and only when no tab answers on the old generation's channel within 400 ms.
   fake-indexeddb and Node's BroadcastChannel stand in for the browser's; an "older-build tab" is a y-indexeddb
   database plus a channel answering as the v2 store on ae007fa did (store.ts:187-194 there). */

type Rec = Record<string, unknown>;
const BOOK_ID = 'urn:uuid:7a7a7a7a-1111-4222-8333-555555555555';
const small = (id = BOOK_ID): Rec => ({
  meta: { title: 'Kept Word For Word', bookId: id },
  sections: [
    { id: 'c1', type: 'chapter', title: 'One', content: 'The first chapter.\n\nIts *second* paragraph.' },
    { id: 'c2', type: 'chapter', title: 'Two', content: 'Second chapter text.' },
  ],
});

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const bytes = (v: unknown): Uint8Array | null => (ArrayBuffer.isView(v) ? new Uint8Array(v.buffer, v.byteOffset, v.byteLength) : null);
const names = async (): Promise<string[]> => (await indexedDB.databases()).map((d) => d.name!).filter(Boolean).sort();
const v3Names = async (id: string): Promise<string[]> => (await names()).filter((n) => { const p = parseDbName(n); return !!p && p.id === id && p.model === 3; });

const open: OpenBook[] = [];
const channels: BroadcastChannel[] = [];
const persistences: IndexeddbPersistence[] = [];
const track = (b: OpenBook): OpenBook => (open.push(b), b);
afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  setAside.clear();
  sw.reg = null;
  for (const ch of channels.splice(0)) ch.close();
  for (const b of open.splice(0)) await b.close();
  for (const p of persistences.splice(0)) await p.destroy().catch(() => undefined);
  desk.ydoc = null;
  desk.active = null;
  localStorage.clear();
  for (const d of await indexedDB.databases()) {
    if (!d.name) continue;
    await new Promise<void>((res) => {
      const r = indexedDB.deleteDatabase(d.name!);
      r.onsuccess = r.onerror = r.onblocked = () => res();
    });
  }
});

/** An empty device again: every database deleted, the registries cleared. Fixtures share bookIds (a legacy fixture is
 *  a variant of a real book), and a book whose v3 generation exists opens that one (step 1), so each case starts clean. */
async function wipe(): Promise<void> {
  for (const b of open.splice(0)) await b.close();
  localStorage.clear();
  for (const n of await names()) {
    await new Promise<void>((res) => {
      const q = indexedDB.deleteDatabase(n);
      q.onsuccess = q.onerror = q.onblocked = () => res();
    });
  }
}

/** Synced, and y-indexeddb's open-time write committed (a readwrite transaction completes after every earlier one). */
async function committed(p: IndexeddbPersistence): Promise<void> {
  await p.whenSynced;
  const db = await p._db;
  await new Promise<void>((res, rej) => {
    const tx = db.transaction(['updates'], 'readwrite');
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  });
}

/** What an older build left on this device: the doc in its v2-named database, and its registry entry (beuk.next.books.v1). */
async function storeOld(y: Y.Doc, id: string, epoch: string): Promise<void> {
  const p = new IndexeddbPersistence(dbNameV2(id, epoch), y);
  await committed(p);
  await p.destroy();
  const m = y.getMap<unknown>(META).get('meta') as Rec | undefined; // read raw: a book that cannot be exported is stored too
  const title = String(m?.title ?? '');
  localStorage.setItem(REGISTRY_KEY, JSON.stringify({ v: 1, last: id, books: [{ id, title, epoch, openedAt: '2026-11-01T00:00:00.000Z' }] }));
}
/** The older build's registry naming several books, `last` the one it had open. */
function oldRegistry(books: { id: string; epoch: string; a: Rec }[], last: string): void {
  localStorage.setItem(REGISTRY_KEY, JSON.stringify({
    v: 1, last, books: books.map((b) => ({ id: b.id, title: String((b.a.meta as Rec).title ?? ''), epoch: b.epoch, openedAt: '2026-11-01T00:00:00.000Z' })),
  }));
}
/** A model v2 book stored by an older build; returns its generation and what the older build exports. */
async function oldV2(doc: Rec, epoch = newEpoch()): Promise<{ id: string; epoch: string; a: Rec; y: Y.Doc }> {
  const y = importBookV2(doc).ydoc;
  const id = String((exportBookV2(y).meta as Rec).bookId);
  await storeOld(y, id, epoch);
  return { id, epoch, a: exportBookV2(y), y };
}
/** A v1 Y.Doc, as 2.0 stored books before model v2 (tests/book-editor-v3.test.ts v1Doc): the sections in the
 *  `sections` Y.Array, each a Y.Map whose `body` is the chapter's fragment, no layout.model. */
function v1Doc(book: Rec): Y.Doc {
  const r = readBook(book);
  expect(r.status).toBe('ok');
  const b = r.book as unknown as Rec;
  const d = new Y.Doc();
  d.transact(() => {
    for (const [k, v] of Object.entries(b)) if (k !== 'sections') d.getMap<unknown>(META).set(k, v);
    d.getMap<unknown>(LAYOUT).set('keys', Object.keys(b));
    const arr = d.getArray<unknown>('sections');
    for (const s of b.sections as unknown[]) {
      if (!s || typeof s !== 'object' || Array.isArray(s)) { arr.push([s]); continue; }
      const m = new Y.Map<unknown>();
      for (const [k, v] of Object.entries(s as Rec)) {
        if (k === 'content' && typeof v === 'string') m.set('body', new Y.XmlFragment());
        else m.set(escKey(k), v);
      }
      arr.push([m]);
      const content = (s as Rec).content;
      if (typeof content === 'string') prosemirrorToYXmlFragment(toDoc(content), m.get('body') as Y.XmlFragment);
    }
  });
  return d;
}
/** Every update a database holds, key and bytes, as text: equal before and after means the database was not written. */
async function rawUpdates(name: string): Promise<string> {
  const db = await new Promise<IDBDatabase>((res, rej) => {
    const r = indexedDB.open(name);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  try {
    const store = db.transaction('updates', 'readonly').objectStore('updates');
    const [keys, vals] = await Promise.all(
      [store.getAllKeys(), store.getAll()].map((r) => new Promise<unknown[]>((res, rej) => {
        r.onsuccess = () => res(r.result as unknown[]);
        r.onerror = () => rej(r.error);
      })),
    );
    return JSON.stringify({ keys, vals: vals!.map((v) => Array.from(bytes(v)!)) });
  } finally {
    db.close();
  }
}
/** An older-build tab holding the v2 book: its database open through y-indexeddb, and its channel answering a hello
 *  with what the sender lacks, as the v2 store did. */
function olderTab(id: string, epoch: string, y: Y.Doc): { ch: BroadcastChannel; p: IndexeddbPersistence; heard: number } {
  const p = new IndexeddbPersistence(dbNameV2(id, epoch), y);
  persistences.push(p);
  const ch = new BroadcastChannel(dbNameV2(id, epoch));
  channels.push(ch);
  const tab = { ch, p, heard: 0 };
  ch.onmessage = (e: MessageEvent) => {
    tab.heard++;
    const m = e.data as { u?: unknown; sv?: unknown } | null;
    const u = bytes(m?.u);
    const sv = bytes(m?.sv);
    if (u) Y.applyUpdate(y, u, ch);
    else if (sv) ch.postMessage({ u: Y.encodeStateAsUpdate(y, sv) });
  };
  return tab;
}
/** navigator.locks stand-in: serializes by name and records each name asked for. */
const locks0 = Object.getOwnPropertyDescriptor(navigator, 'locks');
afterEach(() => {
  if (locks0) Object.defineProperty(navigator, 'locks', locks0);
  else delete (navigator as unknown as { locks?: unknown }).locks;
});
function stubLocks(): string[] {
  const asked: string[] = [];
  const chains = new Map<string, Promise<unknown>>();
  const locks = {
    request: (name: string, fn: () => Promise<unknown>) => {
      asked.push(name);
      const run = (chains.get(name) ?? Promise.resolve()).then(fn, fn);
      chains.set(name, run.catch(() => undefined));
      return run;
    },
  };
  Object.defineProperty(navigator, 'locks', { configurable: true, value: locks });
  return asked;
}
const openOf = (o: Awaited<ReturnType<typeof migrateGeneration>>): OpenBook => {
  if (o.kind !== 'open') throw new Error('expected the book open, got ' + o.kind + (o.kind === 'failed' ? ': ' + o.detail : ''));
  return track(o.book);
};
/** R1: the opened copy was read from the device into fresh docs, so this session owns none of the book's text. */
function ownsNothing(b: OpenBook): void {
  const bodies = bodyEntries(b.ydoc);
  expect(b.ydoc.store.clients.has(b.ydoc.clientID), 'the spine holds no struct under this session’s client id').toBe(false);
  for (const [k, d] of bodies) expect(d.store.clients.has(d.clientID), 'body ' + k).toBe(false);
}

describe('opening a v1 or v2 book as v3 (migration)', { timeout: 120_000 }, () => {
  it('a v2 generation (importBookV2 into a y-indexeddb database) opens as v3 with an identical export; the v2 database is left untouched (R1), every fixture', async () => {
    const all = fixtures('all');
    expect(all.length).toBeGreaterThanOrEqual(25);
    for (const f of all) {
      const { id, epoch, a } = await oldV2(f.book);
      const before = await rawUpdates(dbNameV2(id, epoch));
      const v2Reg = localStorage.getItem(REGISTRY_KEY);
      const b = openOf(await migrateGeneration(id, epoch));
      expect(b.epoch, f.name).not.toBe(epoch);
      expect(JSON.stringify(b.export()), f.name).toBe(JSON.stringify(a));
      ownsNothing(b);
      // the v3 generation is the book's: the v3 registry names it
      expect(readRegistry(REGISTRY_KEY_V3).books.find((x) => x.id === id)?.epoch, f.name).toBe(b.epoch);
      expect(readRegistry(REGISTRY_KEY_V3).last, f.name).toBe(id);
      // the old generation, its database and its registry entry, exactly as they were
      expect(await rawUpdates(dbNameV2(id, epoch)), f.name).toBe(before);
      expect(localStorage.getItem(REGISTRY_KEY), f.name).toBe(v2Reg);
      expect((await listGenerations())!.filter((g) => g.id === id).map((g) => g.model).sort(), f.name).toEqual([2, 3]);
      await wipe();
    }
  });

  it('a v1 generation (sections in the Y.Array) the same', async () => {
    for (const f of [...fixtures('real').slice(0, 3), ...fixtures('legacy').slice(0, 2)]) {
      const y = v1Doc(f.book);
      expect(isV1(y), f.name).toBe(true);
      const a = exportBookV2(y);
      const id = String((a.meta as Rec).bookId), epoch = newEpoch();
      await storeOld(y, id, epoch);
      const before = await rawUpdates(dbNameV2(id, epoch));
      const b = openOf(await migrateGeneration(id, epoch));
      expect(JSON.stringify(b.export()), f.name).toBe(JSON.stringify(a));
      ownsNothing(b);
      // read only: the v1 → v2 read path never wrote the migration into the old database
      expect(await rawUpdates(dbNameV2(id, epoch)), f.name).toBe(before);
      await wipe();
    }
  });

  it('two tabs migrating at once: one v3 generation, both open it (under the Web Lock beuk-next-migrate-<id>)', async () => {
    const asked = stubLocks();
    const { id, epoch, a } = await oldV2(small());
    const [x, y] = await Promise.all([migrateGeneration(id, epoch), migrateGeneration(id, epoch)]);
    const bx = openOf(x), by = openOf(y);
    expect(bx.epoch).toBe(by.epoch);
    expect(asked).toEqual([`beuk-next-migrate-${id}`, `beuk-next-migrate-${id}`]);
    expect((await listGenerations())!.filter((g) => g.id === id && g.model === 3)).toHaveLength(1);
    for (const b of [bx, by]) expect(JSON.stringify(b.export())).toBe(JSON.stringify(a));
    // they are one generation's two tabs: an edit in one reaches the other
    bx.ydoc.getMap(META).set('zzProbe', 1);
    await waitFor(() => expect(by.ydoc.getMap(META).get('zzProbe')).toBe(1));
  });

  it('Review Focus 1: a tab answering on the v2 channel → busy; the v2 database and registry untouched; nothing the old tab writes is lost', async () => {
    const { id, epoch } = await oldV2(small());
    const y = new Y.Doc();
    const tab = olderTab(id, epoch, y);
    await tab.p.whenSynced;
    await sleep(50);
    const before = await rawUpdates(dbNameV2(id, epoch));
    const v2Reg = localStorage.getItem(REGISTRY_KEY);
    const out = await migrateGeneration(id, epoch);
    expect(out.kind).toBe('busy');
    expect(tab.heard, 'the older tab was asked').toBeGreaterThan(0);
    expect(await rawUpdates(dbNameV2(id, epoch))).toBe(before);
    expect(localStorage.getItem(REGISTRY_KEY)).toBe(v2Reg);
    expect(await v3Names(id)).toEqual([]);
    expect(readRegistry(REGISTRY_KEY_V3).books).toEqual([]);
    // the older tab keeps writing; then it closes, and Try again moves the book with that writing in it
    y.transact(() => {
      const m = y.getMap<unknown>(META);
      m.set('meta', { ...(m.get('meta') as Rec), subtitle: 'Written in the older tab' });
    });
    await sleep(100);
    tab.ch.close();
    await tab.p.destroy();
    const b = openOf(await migrateGeneration(id, epoch));
    expect((b.export().meta as Rec).subtitle).toBe('Written in the older tab');
  });

  it('Review Focus 5: verify says no → failed; v2 untouched; no v3 database left; backup() equals exportBookV2', async () => {
    const { id, epoch, a } = await oldV2(small());
    const before = await rawUpdates(dbNameV2(id, epoch));
    const v2Reg = localStorage.getItem(REGISTRY_KEY);
    const out = await migrateGeneration(id, epoch, { verify: () => false });
    expect(out.kind).toBe('failed');
    if (out.kind !== 'failed') return;
    expect(typeof out.detail).toBe('string');
    expect(out.detail.length).toBeGreaterThan(0);
    expect(JSON.stringify(out.backup())).toBe(JSON.stringify(a));
    await sleep(50);
    expect(await v3Names(id)).toEqual([]);
    expect(readRegistry(REGISTRY_KEY_V3).books).toEqual([]);
    expect(await rawUpdates(dbNameV2(id, epoch))).toBe(before);
    expect(localStorage.getItem(REGISTRY_KEY)).toBe(v2Reg);
  });

  it('Review Focus 5, a real difference: a stored book the import reads differently (no bookId: readBook mints one) fails with the first differing path', async () => {
    const y = importBookV2(small()).ydoc;
    const m = y.getMap<unknown>(META);
    const { bookId: _gone, ...noId } = m.get('meta') as Rec;
    m.set('meta', noId);
    const epoch = newEpoch();
    await storeOld(y, BOOK_ID, epoch);
    const out = await migrateGeneration(BOOK_ID, epoch);
    expect(out.kind).toBe('failed');
    if (out.kind !== 'failed') return;
    expect(out.detail).toContain('meta.bookId');
    expect(JSON.stringify(out.backup())).toBe(JSON.stringify(exportBookV2(y)));
    expect(await v3Names(BOOK_ID)).toEqual([]);
  });

  it('firstDifference names the first path where two exports differ (key order included)', () => {
    expect(firstDifference({ a: 1 }, { a: 1 })).toBeNull();
    expect(firstDifference({ meta: { title: 'A' } }, { meta: { title: 'B' } })).toBe('meta.title');
    expect(firstDifference({ sections: [{ content: 'x' }, { content: 'y' }] }, { sections: [{ content: 'x' }, { content: 'z' }] })).toBe('sections[1].content');
    expect(firstDifference({ sections: [1] }, { sections: [1, 2] })).toBe('sections[1]');
    expect(firstDifference({ a: 1, b: 2 }, { b: 2, a: 1 })).toMatch(/^a \(/);
  });

  it("1.0's local book (startBook's legacy path) lands in v3 directly", async () => {
    const f = fixtures('real').find((x) => x.name === 'real/lantern-coast-book-one')!;
    const r = await startBook(() => Promise.resolve({ book: f.book }));
    track(r!.book);
    expect(r!.importedLegacy).toBe(true);
    expect(r!.book.epoch).toBe(LEGACY_EPOCH);
    expect((await listGenerations())!.map((g) => g.model)).toEqual([3]);
    expect(await names()).not.toContain(dbNameV2(r!.book.id, LEGACY_EPOCH));
  });

  it("a device holding only a v2 book (with newer edits) migrates it; 1.0's older copy is not imported (with and without databases())", async () => {
    const f = fixtures('real').find((x) => x.name === 'real/lantern-coast-book-one')!;
    for (const listing of ['with databases()', 'without databases()'] as const) {
      const y = importBookV2(f.book).ydoc;
      const m = y.getMap<unknown>(META);
      m.set('meta', { ...(m.get('meta') as Rec), title: 'Edited in 2.0 after the 1.0 import' });
      const id = String((exportBookV2(y).meta as Rec).bookId);
      await storeOld(y, id, LEGACY_EPOCH); // where an older build put 1.0's book
      const orig = indexedDB.databases;
      if (listing === 'without databases()') (indexedDB as unknown as { databases: unknown }).databases = undefined;
      let r: Awaited<ReturnType<typeof startBook>>;
      try {
        r = await startBook(() => Promise.resolve({ book: f.book }));
      } finally {
        (indexedDB as unknown as { databases: unknown }).databases = orig;
      }
      track(r!.book);
      expect(r!.importedLegacy, listing).toBe(false);
      expect((r!.book.export().meta as Rec).title, listing).toBe('Edited in 2.0 after the 1.0 import');
      expect(r!.book.epoch, listing).not.toBe(LEGACY_EPOCH);
      // no v3 copy of 1.0's book (without databases() the v3 look-up opens that name and finds it empty, as on Task 5)
      const leg = await readStoredDoc(dbNameFor(id, LEGACY_EPOCH));
      expect(!leg || leg.store.clients.size === 0, listing + ': no v3 copy of 1.0’s book').toBe(true);
      expect(await names(), listing).toContain(dbNameV2(id, LEGACY_EPOCH));
      await wipe();
    }
  });

  it('a device holding only a v2 book and no 1.0 book: startBook moves and opens it (with and without databases())', async () => {
    for (const listing of ['with databases()', 'without databases()'] as const) {
      const { id, a } = await oldV2(small());
      const orig = indexedDB.databases;
      if (listing === 'without databases()') (indexedDB as unknown as { databases: unknown }).databases = undefined;
      let r: Awaited<ReturnType<typeof startBook>>;
      try {
        r = await startBook(() => Promise.resolve(null));
      } finally {
        (indexedDB as unknown as { databases: unknown }).databases = orig;
      }
      expect(r, listing).not.toBeNull();
      track(r!.book);
      expect(r!.book.id, listing).toBe(id);
      expect(JSON.stringify(r!.book.export()), listing).toBe(JSON.stringify(a));
      await wipe();
    }
  });

  it('startBook on a device whose v2 book is open in an older tab: refuses with the busy outcome, imports nothing', async () => {
    const f = fixtures('real').find((x) => x.name === 'real/lantern-coast-book-one')!;
    const { id, epoch } = await oldV2(f.book);
    const tab = olderTab(id, epoch, new Y.Doc());
    await tab.p.whenSynced;
    const err = await startBook(() => Promise.resolve({ book: f.book })).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(MigrationBlockedError);
    expect((err as MigrationBlockedError).outcome.kind).toBe('busy');
    expect(await v3Names(id)).toEqual([]);
  });

  it('aloneOnGeneration: true with nobody on the channel; false when a tab answers; a book asking about its own generation does not answer itself', async () => {
    const name = dbNameV2(BOOK_ID, newEpoch());
    expect(await aloneOnGeneration(name, 100)).toBe(true);
    const ch = new BroadcastChannel(name);
    channels.push(ch);
    let got: unknown = null;
    ch.onmessage = (e: MessageEvent) => {
      got = e.data;
      ch.postMessage({ u: new Uint8Array([0, 0]) });
    };
    expect(await aloneOnGeneration(name, 100)).toBe(false);
    expect(bytes((got as { sv?: unknown }).sv)).toEqual(Y.encodeStateVector(new Y.Doc()));
    // a v3 book: another tab of it answers; the book itself, asking, does not count as another tab
    const { id, epoch } = await oldV2(small());
    const b = openOf(await migrateGeneration(id, epoch));
    expect(await aloneOnGeneration(dbNameFor(b.id, b.epoch), 100, b)).toBe(true);
    expect(await aloneOnGeneration(dbNameFor(b.id, b.epoch), 100)).toBe(false);
  });

  it('an ordinary v3 open sweeps an orphan body database, but only when no other tab holds the generation', async () => {
    const { id, epoch } = await oldV2(small());
    const first = openOf(await migrateGeneration(id, epoch));
    const stray = bodyDbName(first.id, first.epoch, 'Zz9strayKey0');
    const p = new IndexeddbPersistence(stray, new Y.Doc());
    await p.whenSynced;
    await p.destroy();
    // a second tab opens while the first holds the generation: the first answers the ping, nothing is swept
    track((await openStoredBook(id))!);
    await sleep(800);
    expect(await names()).toContain(stray);
    for (const b of open.splice(0)) await b.close();
    // alone: the open sweeps it (after the 400 ms ask; the open does not wait for it)
    const alone = track((await openStoredBook(id))!);
    await waitFor(async () => expect(await names()).not.toContain(stray), { timeout: 4000 });
    expect(JSON.stringify(alone.export())).toBe(JSON.stringify(exportBookV2(importBookV2(small()).ydoc)));
  });

  const corpus = process.env.BEUK_BOOK_CORPUS;
  it('V’s corpus (BEUK_BOOK_CORPUS): every book stored as v2 migrates with an identical export (counts only)', { skip: !corpus }, async () => {
    const files: string[] = [];
    const walk = (dir: string): void => {
      for (const e of readdirSync(dir, { withFileTypes: true }).sort((x, y) => x.name.localeCompare(y.name))) {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) walk(full);
        else if (e.name.endsWith('.beuk-backup.json')) files.push(full);
      }
    };
    walk(corpus!);
    expect(files.length).toBeGreaterThan(0);
    let migrated = 0, unreadable = 0;
    const failed: number[] = [];
    for (const [i, file] of files.entries()) {
      let y: Y.Doc;
      try {
        y = importBookV2(JSON.parse(readFileSync(file, 'utf8'))).ydoc;
      } catch {
        unreadable++; // readBook does not read it as 'ok': an older build could not have stored it either
        continue;
      }
      const a = exportBookV2(y);
      const id = String((a.meta as Rec).bookId), epoch = newEpoch();
      await storeOld(y, id, epoch);
      const out = await migrateGeneration(id, epoch);
      if (out.kind === 'open') {
        // compared as booleans: no book content reaches the test output
        if (JSON.stringify(out.book.export()) === JSON.stringify(a)) migrated++;
        else failed.push(i);
        await out.book.close();
      } else failed.push(i);
      await wipe(); // backups of one book share its bookId: each file is migrated on its own
    }
    console.log(`corpus: ${files.length} files, ${migrated} migrated identical, ${unreadable} not readable as a book, ${failed.length} failed (indexes ${failed.join(',') || 'none'})`);
    expect(failed).toEqual([]);
  });
});

/* ---- the notices (BookProvider) ---- */

const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
const $ = (id: string) => document.getElementById(id) as HTMLElement | null;
const click = (el: Element | null) => act(() => void fireEvent.click(el!));
async function downloaded(fn: () => Promise<void> | void): Promise<{ blob: Blob; name: string }[]> {
  const got: { blob: Blob; name: string }[] = [];
  let last: Blob | null = null;
  const sp = [
    vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => ((last = b as Blob), 'blob:x')),
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined),
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      if (last) got.push({ blob: last, name: this.download });
    }),
  ];
  await fn();
  sp.forEach((s) => s.mockRestore());
  return got;
}

describe('the notices', { timeout: 120_000 }, () => {
  beforeAll(async () => {
    await loadClosure();
    setClosureT(t);
    setClosureLang('en');
  });
  const studio = () => {
    localStorage.setItem('beuk.tour.v1', 'done');
    resetSidePrefsCache();
    styleReset();
    exportReset();
    return render(createElement(LocaleProvider, { initial: 'en', children: createElement(App) }));
  };

  it('the six strings are the English the brief gives, in the generated pack', () => {
    expect(t('local.migrateBusyTitle')).toBe('This book is open in another tab');
    expect(t('local.migrateBusyBody')).toBe('Another tab has this book open in an older version of Beuk. Reload or close that tab, then try again here. Nothing has been changed.');
    expect(t('local.migrateBusyRetry')).toBe('Try again');
    expect(t('local.migrateFailedTitle')).toBe('This book could not be updated on this device');
    expect(t('local.migrateFailedBody')).toBe('Beuk could not move this book to its new way of keeping books on this device. Nothing was changed: the book is as it was. Download a backup and send it to support so we can find out why.');
    expect(t('local.migrateFailedBackup')).toBe('Download a backup');
    // fix round 1 (R23, R25)
    expect(t('local.migrateClose')).toBe('Close this book');
    expect(t('local.movedEditedOld')).toBe('This book was also edited in an older version of Beuk after it moved');
    expect(t('local.movedDownloadCopy')).toBe('Download that copy');
    // fix round 2 (R29)
    expect(t('local.migrateFailedRawBody')).toBe('Beuk could not move this book to its new way of keeping books on this device, and could not read it as a book. Nothing was changed: the book is as it was. Download a raw copy of this book, exactly as this device stores it, and send it to support so we can recover it. It is for recovery, not a backup file: Beuk cannot open it as a backup.');
  });

  it('BookProvider: a newer generation written to the v3 registry by another tab (its storage event) reopens the book there; the v2 key does nothing', async () => {
    const first = await importToDevice(small());
    await first.close();
    studio();
    await waitFor(() => expect(bookOf(desk.ydoc)?.epoch).toBe(first.epoch), { timeout: 20_000 });
    // another tab writes a newer generation and names it in the v3 registry (no announcement on the control channel)
    const spine = newSpine();
    importBook(small(), spine);
    const e2 = newEpoch();
    track(await persistGeneration(spine, first.id, e2));
    remember(first.id, e2, 'Kept Word For Word');
    act(() => void window.dispatchEvent(new StorageEvent('storage', { key: REGISTRY_KEY })));
    await sleep(300);
    expect(bookOf(desk.ydoc)?.epoch, 'the v2 registry is not this build’s').toBe(first.epoch);
    act(() => void window.dispatchEvent(new StorageEvent('storage', { key: REGISTRY_KEY_V3 })));
    await waitFor(() => expect(bookOf(desk.ydoc)?.epoch).toBe(e2), { timeout: 20_000 });
  });

  it('BookProvider shows the busy notice and retries on "Try again"; shows the failed notice and its button downloads the backup', async () => {
    // busy: an older-build tab holds the v2 book
    const doc = small();
    const { id, epoch } = await oldV2(doc);
    const tab = olderTab(id, epoch, new Y.Doc());
    await tab.p.whenSynced;
    studio();
    await waitFor(() => expect($('migrateTitle')?.textContent).toBe(t('local.migrateBusyTitle')), { timeout: 20_000 });
    expect($('migrateBody')!.textContent).toBe(t('local.migrateBusyBody'));
    const retry = $('btnMigrateRetry')!;
    expect(retry.textContent).toBe(t('local.migrateBusyRetry'));
    expect(await v3Names(id)).toEqual([]);
    // still there: Try again says the same
    await click(retry);
    await sleep(600);
    await waitFor(() => expect($('migrateTitle')?.textContent).toBe(t('local.migrateBusyTitle')));
    // the older tab closes: Try again opens the book, moved
    tab.ch.close();
    await tab.p.destroy();
    await click($('btnMigrateRetry'));
    await waitFor(() => expect($('modalMigrate')).toBeNull(), { timeout: 20_000 });
    await waitFor(() => expect($('projectTitleDisplay')?.textContent).toContain('Kept Word For Word'), { timeout: 20_000 });
    expect((await v3Names(id)).length).toBeGreaterThan(0);
    // the studio goes (its book closes with it), then the device is emptied for the second half
    desk.ydoc = null;
    desk.active = null;
    cleanup();
    await sleep(50);
    await wipe();

    // failed: a stored book the import reads differently (no bookId)
    const y = importBookV2(small()).ydoc;
    const m = y.getMap<unknown>(META);
    const { bookId: _gone, ...noId } = m.get('meta') as Rec;
    m.set('meta', noId);
    await storeOld(y, BOOK_ID, newEpoch());
    studio();
    await waitFor(() => expect($('migrateTitle')?.textContent).toBe(t('local.migrateFailedTitle')), { timeout: 20_000 });
    expect($('migrateBody')!.textContent).toBe(t('local.migrateFailedBody'));
    // R25: Download a backup, Try again, Close this book
    expect($('btnMigrateRetry')!.textContent).toBe(t('local.migrateBusyRetry'));
    expect($('btnMigrateClose')!.textContent).toBe(t('local.migrateClose'));
    const btn = $('btnMigrateBackup')!;
    expect(btn.textContent).toBe(t('local.migrateFailedBackup'));
    const d = await downloaded(() => click(btn));
    expect(d).toHaveLength(1);
    expect(d[0]!.name).toMatch(/^kept-word-for-word-\d{4}-\d{2}-\d{2}\.beuk-backup\.json$/);
    const file = JSON.parse(await d[0]!.blob.text()) as Rec;
    expect(file.format).toBe('beuk-backup');
    expect(JSON.stringify(file.book)).toBe(JSON.stringify(exportBookV2(y)));
    expect(await v3Names(BOOK_ID)).toEqual([]);
    // the notice stays: nothing opened, nothing written
    expect($('migrateTitle')?.textContent).toBe(t('local.migrateFailedTitle'));
    const before = await rawUpdates(dbNameV2(BOOK_ID, String(JSON.parse(localStorage.getItem(REGISTRY_KEY)!).books[0].epoch)));
    // Try again: refused again, the same notice
    await click($('btnMigrateRetry'));
    await sleep(900);
    await waitFor(() => expect($('migrateTitle')?.textContent).toBe(t('local.migrateFailedTitle')));
    // Close this book: a usable desk (nothing else on the device: the empty desk), the old copy untouched
    await click($('btnMigrateClose'));
    await waitFor(() => expect($('modalMigrate')).toBeNull(), { timeout: 20_000 });
    await waitFor(() => expect($('btnStartWriting')).not.toBeNull(), { timeout: 20_000 });
    expect(await v3Names(BOOK_ID)).toEqual([]);
    expect(await rawUpdates(dbNameV2(BOOK_ID, String(JSON.parse(localStorage.getItem(REGISTRY_KEY)!).books[0].epoch)))).toBe(before);
  });

  it('R25/R27: a refused book does not stop the others; on the next load the current book opens first and the refused one is told again behind it; Close leaves the current book open', async () => {
    // load 1: the refused book is the only one: its notice; the writer closes it and starts another book
    const y = importBookV2(small()).ydoc;
    const m = y.getMap<unknown>(META);
    const { bookId: _gone, ...noId } = m.get('meta') as Rec;
    m.set('meta', noId);
    await storeOld(y, BOOK_ID, newEpoch());
    studio();
    await waitFor(() => expect($('migrateTitle')?.textContent).toBe(t('local.migrateFailedTitle')), { timeout: 20_000 });
    expect(unmovedRemembered()).toEqual([BOOK_ID]);
    await click($('btnMigrateClose'));
    await waitFor(() => expect($('btnStartWriting')).not.toBeNull(), { timeout: 20_000 });
    const other = BOOK_ID.replace('7a7a7a7a', '7b7b7b7b');
    await (await importToDevice(small(other))).close(); // what New book does (a v3 book, the registry's last)
    desk.ydoc = null;
    desk.active = null;
    cleanup();
    setAside.clear(); // a new page load
    // load 2: the current book opens; the refused one is tried again behind it and its notice shows over it
    studio();
    await waitFor(() => expect(bookOf(desk.ydoc)?.id).toBe(other), { timeout: 20_000 });
    await waitFor(() => expect($('migrateTitle')?.textContent).toBe(t('local.migrateFailedTitle')), { timeout: 20_000 });
    await click($('btnMigrateClose'));
    await waitFor(() => expect($('modalMigrate')).toBeNull());
    expect(bookOf(desk.ydoc)?.id).toBe(other);
    expect(setAside.has(BOOK_ID)).toBe(true);
    expect(await v3Names(BOOK_ID)).toEqual([]);
  });

  it('R26 in the studio: an old book that cannot be exported gets the failed notice, never an empty desk; "Download that copy" is the stored generation', async () => {
    const { y, epoch } = await unexportable();
    studio();
    await waitFor(() => expect($('migrateTitle')?.textContent).toBe(t('local.migrateFailedTitle')), { timeout: 20_000 });
    expect($('btnStartWriting')).toBeNull();
    // R29: the text says what the file is (a raw copy for recovery, not a backup)
    expect($('migrateBody')!.textContent).toBe(t('local.migrateFailedRawBody'));
    const btn = $('btnMigrateBackup')!;
    expect(btn.textContent).toBe(t('local.movedDownloadCopy'));
    const d = await downloaded(() => click(btn));
    expect(d).toHaveLength(1);
    expect(d[0]!.name).toMatch(/^kept-word-for-word-\d{4}-\d{2}-\d{2}\.beuk-device-copy\.json$/);
    const file = JSON.parse(await d[0]!.blob.text()) as Rec;
    expect(file.format).toBe('beuk-device-copy');
    expect(file.database).toBe(dbNameV2(BOOK_ID, epoch));
    expect(rebuilt(file).toString()).toBe(Y.encodeStateVector(y).toString());
  });

  it('R23 in the studio: the old copy edited after the move: a toast says so once, and its button downloads that copy', async () => {
    const { id, epoch } = await oldV2(small());
    (openOf(await migrateGeneration(id, epoch)));
    await wipeOpen();
    const edited = await olderBuildEdits(id, epoch, 'Written offline in the old build');
    studio();
    await waitFor(() => expect(toastTexts().some((x) => x.includes(t('local.movedEditedOld')))).toBe(true), { timeout: 20_000 });
    const action = Array.from(document.querySelectorAll('#toasts .toast button')).find((b) => b.textContent === t('local.movedDownloadCopy'))!;
    expect(action).toBeTruthy();
    const d = await downloaded(() => click(action));
    expect(d).toHaveLength(1);
    expect(d[0]!.name).toMatch(/\.beuk-backup\.json$/);
    const file = JSON.parse(await d[0]!.blob.text()) as Rec;
    expect(JSON.stringify(file.book)).toBe(JSON.stringify(edited));
    // the toast went with its action; said once: a focus with nothing new says nothing more
    expect(toastTexts().filter((x) => x.includes(t('local.movedEditedOld')))).toHaveLength(0);
    act(() => void window.dispatchEvent(new Event('focus')));
    await sleep(300);
    expect(toastTexts().filter((x) => x.includes(t('local.movedEditedOld')))).toHaveLength(0);
  });

  it('R33: a book the background retry moved on its own is told on every load ("Open it" / "Not now") until the writer opens it; Not now keeps the current book', async () => {
    expect(t('local.movedUnopened', { title: 'X' })).toBe('“X” was moved to the new format');
    expect(t('local.movedUnopenedOpen')).toBe('Open it');
    expect(t('local.movedUnopenedNotNow')).toBe('Not now');
    const n = await importToDevice(small(BOOK_ID.replace('7a7a7a7a', '7c7c7c7c'))); // the writer's current book
    await n.close();
    const qBook = small();
    (qBook.meta as Rec).title = 'Moved Quietly';
    const Q = await oldV2(qBook);
    localStorage.setItem(UNMOVED_KEY, JSON.stringify({ v: 1, ids: [Q.id] })); // busy when an earlier load tried it
    const said = t('local.movedUnopened', { title: 'Moved Quietly' });
    const notice = () => Array.from(document.querySelectorAll('#toasts .toast')).find((x) => (x.textContent || '').includes(said)) ?? null;
    const button = (label: string) => Array.from(notice()?.querySelectorAll('button') ?? []).find((b) => b.textContent === label) ?? null;
    const reload = () => {
      cleanup();
      desk.ydoc = null;
      desk.active = null;
      setAside.clear();
      studio();
    };
    // load 1: the current book opens; the retry moves Q behind it, and says so
    studio();
    await waitFor(() => expect(notice()).not.toBeNull(), { timeout: 20_000 });
    expect(bookOf(desk.ydoc)?.id).toBe(n.id);
    await click(button(t('local.movedUnopenedNotNow')));
    await waitFor(() => expect(notice()).toBeNull());
    expect(bookOf(desk.ydoc)?.id).toBe(n.id);
    expect(readRegistry().last).toBe(n.id);
    // load 2: told again; Open it opens Q intact, and it is the last book now
    reload();
    await waitFor(() => expect(notice()).not.toBeNull(), { timeout: 20_000 });
    expect(bookOf(desk.ydoc)?.id).toBe(n.id);
    await click(button(t('local.movedUnopenedOpen')));
    await waitFor(() => expect(bookOf(desk.ydoc)?.id).toBe(Q.id), { timeout: 20_000 });
    expect(JSON.stringify(bookOf(desk.ydoc)!.export())).toBe(JSON.stringify(Q.a));
    expect(readRegistry().last).toBe(Q.id);
    // load 3: Q opens first; nothing is told
    reload();
    await waitFor(() => expect(bookOf(desk.ydoc)?.id).toBe(Q.id), { timeout: 20_000 });
    await sleep(800);
    expect(notice()).toBeNull();
  });
});

/* ---- fix round 1: R23 (the old copy after the move), R24 (staging), R26 (an old book that cannot be exported) ---- */

const toastTexts = () => Array.from(document.querySelectorAll('#toasts .toast')).map((x) => x.textContent || '');
/** Close what the test opened (its books), keeping the device. */
async function wipeOpen(): Promise<void> {
  for (const b of open.splice(0)) await b.close();
}
/** An older build runs after the move: y-indexeddb opens the kept v2 copy (writing its state back, as it does) and the
 *  writer edits it. Returns the older build's export afterwards. */
async function olderBuildEdits(id: string, epoch: string, subtitle: string | null): Promise<Rec> {
  const y = new Y.Doc();
  const p = new IndexeddbPersistence(dbNameV2(id, epoch), y);
  await committed(p);
  if (subtitle !== null) {
    y.transact(() => {
      const m = y.getMap<unknown>(META);
      m.set('meta', { ...(m.get('meta') as Rec), subtitle });
    });
    await committed(p);
  }
  const out = exportBookV2(y);
  await p.destroy();
  return out;
}
/** A v2 book its own build cannot export (a node the schema does not know in a chapter). */
async function unexportable(): Promise<{ y: Y.Doc; epoch: string }> {
  const y = importBookV2(small()).ydoc;
  const secs = y.getMap<unknown>('secs');
  const first = [...secs.values()][0] as Y.Map<unknown>;
  (first.get('body') as Y.XmlFragment).insert(0, [new Y.XmlElement('bogus')]);
  expect(() => exportBookV2(y)).toThrow();
  const epoch = newEpoch();
  await storeOld(y, BOOK_ID, epoch);
  return { y, epoch };
}
/** The same, under another book id; returns that id. */
async function unexportableAt(id: string): Promise<string> {
  const y = importBookV2(small(id)).ydoc;
  const first = [...y.getMap<unknown>('secs').values()][0] as Y.Map<unknown>;
  (first.get('body') as Y.XmlFragment).insert(0, [new Y.XmlElement('bogus')]);
  await storeOld(y, id, newEpoch());
  return id;
}
/** A raw copy's updates applied in order: the doc the device held. */
function rebuilt(file: Rec): Uint8Array {
  const d = new Y.Doc();
  for (const u of file.updates as string[]) Y.applyUpdate(d, Uint8Array.from(atob(u), (c) => c.charCodeAt(0)));
  return Y.encodeStateVector(d);
}
/** Wait until a move is mid-check: its staging marker and its spine database are both on the device. */
const untilStaging = async (): Promise<string> => {
  for (let i = 0; i < 4000; i++) {
    const all = await names();
    const n = all.find((x) => x.startsWith('beuk-next-staging-'));
    if (n && all.some((x) => { const p = parseDbName(x); return !!p && p.model === 3 && p.key === null && n.endsWith(p.epoch); })) return n;
    await sleep(1);
  }
  throw new Error('no staging marker appeared');
};
/** A second tab: the store and migrate modules loaded again (their own module state, as another tab has), sharing the
 *  device (fake-indexeddb), the channels and navigator.locks. */
async function anotherTab(): Promise<{ store: typeof import('../src/book/store'); migrate: typeof import('../src/book/migrate') }> {
  vi.resetModules();
  const store = await import('../src/book/store');
  const migrate = await import('../src/book/migrate');
  return { store, migrate };
}

describe('fix round 1', { timeout: 120_000 }, () => {
  it('R23: the move is recorded; an older build that only opens the old copy is no news; one that edits it is (the copy returned, never merged, never deleted)', async () => {
    const { id, epoch, a } = await oldV2(small());
    const b = openOf(await migrateGeneration(id, epoch));
    const rec = movedRecord(id)!;
    expect(rec.v2Epoch).toBe(epoch);
    expect(rec.v3Epoch).toBe(b.epoch);
    expect(typeof rec.hash).toBe('string');
    expect(JSON.parse(localStorage.getItem(MOVED_KEY)!).v).toBe(1);
    expect(await changedOldCopy(id)).toBeNull();
    // an older build opens it (y-indexeddb writes the state back: the last key moves, the export does not)
    expect(JSON.stringify(await olderBuildEdits(id, epoch, null))).toBe(JSON.stringify(a));
    expect(await changedOldCopy(id)).toBeNull();
    expect(movedRecord(id)!.lastKey).not.toEqual(rec.lastKey); // remembered: the next check is one cursor step again
    // it edits the old copy
    const v3Before = JSON.stringify(b.export());
    const edited = await olderBuildEdits(id, epoch, 'Written offline in the old build');
    const c = await changedOldCopy(id);
    expect(c && !c.raw && JSON.stringify(c.book)).toBe(JSON.stringify(edited));
    // never merged, never deleted
    expect(JSON.stringify(b.export())).toBe(v3Before);
    expect(await names()).toContain(dbNameV2(id, epoch));
    // still said on the next check (until the writer acts)
    expect(await changedOldCopy(id)).not.toBeNull();
  });

  it('R23: an old copy edited so it can no longer be exported is offered raw; one removed (its database deleted: forgetBook, or by hand) is forgotten', async () => {
    const { id, epoch } = await oldV2(small());
    openOf(await migrateGeneration(id, epoch));
    const y = new Y.Doc();
    const p = new IndexeddbPersistence(dbNameV2(id, epoch), y);
    await committed(p);
    const first = [...y.getMap<unknown>('secs').values()][0] as Y.Map<unknown>;
    (first.get('body') as Y.XmlFragment).insert(0, [new Y.XmlElement('bogus')]);
    await committed(p);
    await p.destroy();
    const c = await changedOldCopy(id);
    expect(c?.raw).toBe(true);
    if (c?.raw) expect(rebuilt(c.record).toString()).toBe(Y.encodeStateVector(y).toString());
    await new Promise<void>((res) => { const q = indexedDB.deleteDatabase(dbNameV2(id, epoch)); q.onsuccess = q.onerror = () => res(); });
    expect(await changedOldCopy(id)).toBeNull();
    expect(movedRecord(id)).toBeNull();
  });

  it('R23: after a move a waiting service worker is asked to take over (SKIP_WAITING); none waiting: nothing', async () => {
    const posted: unknown[] = [];
    sw.reg = { waiting: { postMessage: (m: unknown) => posted.push(m) } };
    const { id, epoch } = await oldV2(small());
    openOf(await migrateGeneration(id, epoch));
    await waitFor(() => expect(posted).toEqual([{ type: 'SKIP_WAITING' }]));
    expect(releaseWaitingWorker(null)).toBe(false);
    expect(releaseWaitingWorker({ waiting: null })).toBe(false);
  });

  it('R24: a staging generation a crash left (marked, never registered) is never opened; the next open drops it and moves the book again', async () => {
    const { id, epoch, a } = await oldV2(small());
    const e = newEpoch();
    await markStaging(id, e);
    const spine = newSpine();
    importBook(a, spine);
    await (await persistGeneration(spine, id, e)).close(); // the crash: written, checked never
    expect(await openStoredV3(id)).toBeNull();
    const b = openOf((await migrateGeneration(id, epoch)));
    expect(b.epoch).not.toBe(e);
    expect(JSON.stringify(b.export())).toBe(JSON.stringify(a));
    await waitFor(async () => expect((await names()).filter((n) => n.includes(e))).toEqual([]));
    expect((await listGenerations())!.filter((g) => g.id === id && g.model === 3).map((g) => g.epoch)).toEqual([b.epoch]);
  });

  it('R24: a refused check whose drop did not finish leaves its copy marked; the next open never adopts it, drops it and moves again', async () => {
    const { id, epoch, a } = await oldV2(small());
    const real = indexedDB.deleteDatabase.bind(indexedDB);
    const hang = vi.spyOn(indexedDB, 'deleteDatabase').mockImplementation((n: string) => (n.includes('+3') ? ({} as IDBOpenDBRequest) : real(n)));
    const out = await migrateGeneration(id, epoch, { verify: () => false }); // its drop times out (3 s)
    hang.mockRestore();
    expect(out.kind).toBe('failed');
    const refused = (await names()).map((n) => parseDbName(n)).find((p) => p?.model === 3)?.epoch;
    expect(refused, 'the refused copy is still on the device').toBeTruthy();
    expect(await names()).toContain(stagingName(id, refused!));
    expect(await openStoredV3(id)).toBeNull();
    const b = track((await openStoredBook(id))!);
    expect(b.epoch).not.toBe(refused);
    expect(JSON.stringify(b.export())).toBe(JSON.stringify(a));
    await waitFor(async () => expect((await names()).filter((n) => n.includes(refused!))).toEqual([]));
  });

  it('R24: a generation that passed its check but kept its marker (the unmarking lost) is settled under the lock and opened, not moved again', async () => {
    const { id, epoch } = await oldV2(small());
    const b = openOf(await migrateGeneration(id, epoch));
    const e = b.epoch;
    await wipeOpen();
    await markStaging(id, e);
    expect(await openStoredV3(id)).toBeNull(); // never outside the lock
    const again = track((await openStoredBook(id))!);
    expect(again.epoch).toBe(e);
    expect(await names()).not.toContain(stagingName(id, e));
  });

  it('R24: two tabs (two store instances) open the same v2 book at once; the second lands mid-check of a refused move and never opens the refused copy', async () => {
    stubLocks();
    const { id, epoch, a } = await oldV2(small());
    const tabA = await anotherTab();
    const tabB = await anotherTab();
    const pa = tabA.migrate.migrateGeneration(id, epoch, { verify: () => false });
    const marker = await untilStaging();
    const refused = marker.slice(marker.length - 22);
    const pb = tabB.store.openStoredBook(id);
    const [oa, ob] = await Promise.all([pa, pb]);
    expect(oa.kind).toBe('failed');
    const b = ob!;
    open.push(b as unknown as OpenBook);
    expect(b.epoch).not.toBe(refused);
    expect(JSON.stringify(b.export())).toBe(JSON.stringify(a));
    expect(tabB.store.readRegistry().books.find((x) => x.id === id)?.epoch).toBe(b.epoch);
  });

  it('R24: two tabs (two store instances) open the same v2 book at once through openStoredBook: one v3 generation, both open it', async () => {
    stubLocks();
    const { id, a } = await oldV2(small());
    const tabA = await anotherTab();
    const tabB = await anotherTab();
    const pa = tabA.store.openStoredBook(id);
    await untilStaging();
    const pb = tabB.store.openStoredBook(id);
    const [ba, bb] = await Promise.all([pa, pb]);
    open.push(ba as unknown as OpenBook, bb as unknown as OpenBook);
    expect(ba!.epoch).toBe(bb!.epoch);
    expect((await listGenerations())!.filter((g) => g.id === id && g.model === 3)).toHaveLength(1);
    for (const x of [ba!, bb!]) expect(JSON.stringify(x.export())).toBe(JSON.stringify(a));
  });

  it('R26: an old book whose export throws is a failed move (raw: its stored generation as the copy); v2 untouched; startBook refuses rather than an empty desk', async () => {
    const { y, epoch } = await unexportable();
    const before = await rawUpdates(dbNameV2(BOOK_ID, epoch));
    const out = await migrateGeneration(BOOK_ID, epoch);
    expect(out.kind).toBe('failed');
    if (out.kind !== 'failed') return;
    expect(out.raw).toBe(true);
    expect(out.detail).toContain('bogus');
    const rec = out.backup();
    expect(rec.format).toBe('beuk-device-copy');
    expect(rebuilt(rec).toString()).toBe(Y.encodeStateVector(y).toString());
    expect(await v3Names(BOOK_ID)).toEqual([]);
    expect(await rawUpdates(dbNameV2(BOOK_ID, epoch))).toBe(before);
    const err = await startBook(() => Promise.resolve(null)).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(MigrationBlockedError);
    expect((err as MigrationBlockedError).outcome.kind).toBe('failed');
  });

  it('R27: the v3 last book opens first; an unmoved book is not tried in its place; a remembered refused one is tried again behind it (retryUnmoved), and a book set aside is not', async () => {
    const other = BOOK_ID.replace('7a7a7a7a', '7c7c7c7c');
    await (await importToDevice(small(other))).close();
    await unexportable();
    const blocked: BlockedBook[] = [];
    const b = track((await discoverBook({ blocked }))!);
    expect(b.id).toBe(other);
    expect(blocked).toEqual([]); // never tried: it is not the current book
    // once its move was refused (it was opened: Try again, or it was the current book), it is remembered and told again
    await expect(openStoredBook(BOOK_ID)).rejects.toBeInstanceOf(MigrationBlockedError);
    expect(unmovedRemembered()).toEqual([BOOK_ID]);
    const again = await retryUnmoved([other]);
    expect(again.map((x) => [x.id, x.outcome.kind])).toEqual([[BOOK_ID, 'failed']]);
    setAside.add(BOOK_ID);
    expect(await retryUnmoved([other])).toEqual([]);
    expect(await v3Names(BOOK_ID)).toEqual([]);
  });

  it('R27: a device with two old books and one v3 book: the v3 last book opens on every load; each old book moves when opened, its content intact', async () => {
    const pBook = small(BOOK_ID.replace('7a7a7a7a', '7d7d7d7d'));
    (pBook.meta as Rec).title = 'Old Book P';
    const qBook = small(BOOK_ID.replace('7a7a7a7a', '7e7e7e7e'));
    (qBook.meta as Rec).title = 'Old Book Q';
    const P = await oldV2(pBook);
    const Q = await oldV2(qBook);
    oldRegistry([P, Q], Q.id);
    const v = await importToDevice(small());
    await v.close();
    for (let load = 1; load <= 3; load++) {
      const r = await startBook(() => Promise.resolve(null));
      expect(r!.book.id, 'load ' + load).toBe(v.id);
      expect(r!.blocked).toEqual([]);
      await r!.book.close();
    }
    expect(await v3Names(P.id)).toEqual([]);
    expect(await v3Names(Q.id)).toEqual([]);
    for (const x of [P, Q]) {
      const b = track((await openStoredBook(x.id))!);
      expect(JSON.stringify(b.export())).toBe(JSON.stringify(x.a));
      expect(await rawUpdates(dbNameV2(x.id, x.epoch))).toBeTruthy();
    }
  });

  it("R27: two old books, no v3 book yet: the older build's last book is moved and opened, and stays the one opened on every later load", async () => {
    const P = await oldV2(small(BOOK_ID.replace('7a7a7a7a', '7d7d7d7d')));
    const Q = await oldV2(small(BOOK_ID.replace('7a7a7a7a', '7e7e7e7e')));
    oldRegistry([P, Q], P.id); // P is the older build's last, though Q's generation is newer
    for (let load = 1; load <= 3; load++) {
      const r = await startBook(() => Promise.resolve(null));
      expect(r!.book.id, 'load ' + load).toBe(P.id);
      await r!.book.close();
    }
    expect(await v3Names(Q.id)).toEqual([]);
  });

  it('R31 (narrows R28): a worker installing at the move is asked once, when installed; one that appears after the move is never asked; two moves never ask twice', () => {
    const worker = () => Object.assign(new EventTarget(), { state: 'installing', posted: [] as unknown[], postMessage(m: unknown) { this.posted.push(m); } });
    const reg = Object.assign(new EventTarget(), { waiting: null as ReturnType<typeof worker> | null, installing: null as ReturnType<typeof worker> | null });
    // installing at the move: asked once it is installed, and only once (two moves while it installs)
    const w1 = worker();
    reg.installing = w1;
    expect(releaseWaitingWorker(reg)).toBe(false);
    expect(releaseWaitingWorker(reg)).toBe(false);
    expect(w1.posted).toEqual([]);
    w1.state = 'installed';
    reg.installing = null;
    reg.waiting = w1;
    w1.dispatchEvent(new Event('statechange'));
    expect(w1.posted).toEqual([{ type: 'SKIP_WAITING' }]);
    w1.dispatchEvent(new Event('statechange'));
    expect(releaseWaitingWorker(reg)).toBe(false); // a third move, the worker now waiting: already asked
    expect(w1.posted).toHaveLength(1);
    // nothing installing, nothing waiting at the move: nothing; a later deploy's worker is never told
    const reg2 = Object.assign(new EventTarget(), { waiting: null as ReturnType<typeof worker> | null, installing: null as ReturnType<typeof worker> | null });
    expect(releaseWaitingWorker(reg2)).toBe(false);
    expect(releaseWaitingWorker(reg2)).toBe(false);
    const w2 = worker();
    reg2.installing = w2;
    reg2.dispatchEvent(new Event('updatefound'));
    w2.state = 'installed';
    w2.dispatchEvent(new Event('statechange'));
    expect(w2.posted).toEqual([]);
    // a worker waiting at the move: asked once, however many moves
    const reg3 = Object.assign(new EventTarget(), { waiting: worker(), installing: null as ReturnType<typeof worker> | null });
    expect(releaseWaitingWorker(reg3)).toBe(true);
    expect(releaseWaitingWorker(reg3)).toBe(false);
    expect(reg3.waiting.posted).toEqual([{ type: 'SKIP_WAITING' }]);
  });

  it('R31: two real moves with nothing installing, then a later deploy\'s worker installs: it is never told to skip waiting', async () => {
    const posted: unknown[] = [];
    const reg = Object.assign(new EventTarget(), { waiting: null as unknown, installing: null as unknown });
    sw.reg = reg;
    for (const n of [1, 2]) {
      const { id, epoch } = await oldV2(small(BOOK_ID.replace('7a7a7a7a', `7${n}7${n}7${n}7${n}`)));
      openOf(await migrateGeneration(id, epoch));
    }
    await sleep(50);
    const later = Object.assign(new EventTarget(), { state: 'installing', postMessage: (m: unknown) => posted.push(m) });
    reg.installing = later;
    reg.dispatchEvent(new Event('updatefound'));
    later.state = 'installed';
    later.dispatchEvent(new Event('statechange'));
    expect(posted).toEqual([]);
  });

  it('R30: the background retry never takes the last book: load → retry → load opens the same current book, whether the retried book now moves or is still refused; the moved one opens intact when the writer opens it', async () => {
    const v = await importToDevice(small(BOOK_ID.replace('7a7a7a7a', '7f7f7f7f')));
    await v.close();
    // X: busy when it was tried (an older tab held it), so remembered; the older tab has gone since
    const X = await oldV2(small());
    const tab = olderTab(X.id, X.epoch, new Y.Doc());
    await tab.p.whenSynced;
    await expect(openStoredBook(X.id)).rejects.toBeInstanceOf(MigrationBlockedError);
    tab.ch.close();
    await tab.p.destroy();
    // R: refused for good, remembered too
    const R = await unexportableAt(BOOK_ID.replace('7a7a7a7a', '7g7g7g7g'.replace(/g/g, '0')));
    await expect(openStoredBook(R)).rejects.toBeInstanceOf(MigrationBlockedError);
    expect(unmovedRemembered().sort()).toEqual([X.id, R].sort());
    localStorage.setItem(REGISTRY_KEY_V3, JSON.stringify({ ...JSON.parse(localStorage.getItem(REGISTRY_KEY_V3)!), last: v.id }));
    // load 1
    const r1 = await startBook(() => Promise.resolve(null));
    expect(r1!.book.id).toBe(v.id);
    const left = await retryUnmoved([r1!.book.id, ...r1!.blocked.map((x) => x.id)]);
    expect(left.map((x) => [x.id, x.outcome.kind])).toEqual([[R, 'failed']]);
    expect(readRegistry().last, 'the retry never takes the last book').toBe(v.id);
    expect(readRegistry().books.find((b) => b.id === X.id)?.epoch, 'the moved generation is named').toBeTruthy();
    await r1!.book.close();
    // load 2: the same current book
    const r2 = await startBook(() => Promise.resolve(null));
    expect(r2!.book.id).toBe(v.id);
    expect(await retryUnmoved([r2!.book.id])).toHaveLength(1);
    expect(readRegistry().last).toBe(v.id);
    await r2!.book.close();
    const r3 = await startBook(() => Promise.resolve(null));
    expect(r3!.book.id).toBe(v.id);
    await r3!.book.close();
    // the writer opens X later (an explicit action, R32): its moved generation, content intact; now it is the current book
    const moved = readRegistry().books.find((b) => b.id === X.id)!.epoch;
    const x = track((await openStoredBook(X.id, BY_WRITER))!);
    expect(x.epoch).toBe(moved);
    expect(JSON.stringify(x.export())).toBe(JSON.stringify(X.a));
    expect(readRegistry().last).toBe(X.id);
  });

  it("R30: while the current book (the older build's last) is refused, the book start-up opens in its place does not become the last book; the current one is tried first on every load", async () => {
    const w = await importToDevice(small(BOOK_ID.replace('7a7a7a7a', '7f7f7f7f')));
    await w.close();
    localStorage.setItem(REGISTRY_KEY_V3, JSON.stringify({ ...JSON.parse(localStorage.getItem(REGISTRY_KEY_V3)!), last: null }));
    const b = await unexportableAt(BOOK_ID); // storeOld: the older build's last
    for (let load = 1; load <= 2; load++) {
      const r = await startBook(() => Promise.resolve(null));
      expect(r!.book.id, 'load ' + load).toBe(w.id);
      expect(r!.blocked.map((x) => [x.id, x.outcome.kind]), 'load ' + load).toEqual([[b, 'failed']]);
      expect(readRegistry().last, 'load ' + load).toBeNull();
      await r!.book.close();
    }
  });

  it('R30: a remembered book that is already v3 is opened by the retry quietly: the last book stays (the re-review probe)', async () => {
    const v = await importToDevice(small(BOOK_ID.replace('7a7a7a7a', '7f7f7f7f')));
    await v.close();
    const x = await importToDevice(small());
    await x.close();
    remember(v.id, v.epoch, 'Kept Word For Word', BY_WRITER); // the writer had v open last
    localStorage.setItem(UNMOVED_KEY, JSON.stringify({ v: 1, ids: [x.id] }));
    const r1 = await startBook(() => Promise.resolve(null));
    expect(r1!.book.id).toBe(v.id);
    expect(await retryUnmoved([v.id])).toEqual([]);
    expect(readRegistry().last).toBe(v.id);
    await r1!.book.close();
    const r2 = await startBook(() => Promise.resolve(null));
    expect(r2!.book.id).toBe(v.id);
    await r2!.book.close();
  });

  it('R28: a move with the new worker still installing: SKIP_WAITING reaches it when it is installed', async () => {
    const posted: unknown[] = [];
    const w = Object.assign(new EventTarget(), { state: 'installing', postMessage: (m: unknown) => posted.push(m) });
    sw.reg = Object.assign(new EventTarget(), { waiting: null, installing: w });
    const { id, epoch } = await oldV2(small());
    openOf(await migrateGeneration(id, epoch));
    await sleep(50);
    expect(posted).toEqual([]);
    w.state = 'installed';
    w.dispatchEvent(new Event('statechange'));
    expect(posted).toEqual([{ type: 'SKIP_WAITING' }]);
  });
});

/* ---- final fix wave: ruling R61 (a replace keeps the older build's copy) ---- */

/* Every replace of a book (History's whole restore, opening a backup, Import, the shelf's newer copy arriving at
   sign-in, the sample's arrival) goes through importToDevice: a new generation, then the book's older generations
   deleted. R61: the older build's (v2) databases are not among them; only forgetBook (the writer deleting the book)
   removes those. The R23 record stays, and an edit made to the old copy afterwards is still told. */
describe('final fix: R61 — a replace keeps the older build’s copy and the R23 watch', { timeout: 180_000 }, () => {
  beforeAll(async () => {
    await loadClosure();
    setClosureT(t);
    setClosureLang('en');
  });

  const openers: [string, Opener][] = [
    ['the writer’s replace (History restore, backup open, Import)', BY_WRITER],
    ['an arrival on its own (the shelf’s newer copy, the sample)', { by: 'auto', follows: BOOK_ID }],
  ];
  for (const [path, by] of openers) {
    it(`R61 store: ${path} keeps the v2 database byte for byte and the R23 record; an old-copy edit afterwards is still told (both epochs, with and without databases())`, async () => {
      for (const v2Epoch of [newEpoch(), LEGACY_EPOCH]) {
        for (const listing of ['with databases()', 'without databases()'] as const) {
          const what = `${v2Epoch === LEGACY_EPOCH ? 'LEGACY_EPOCH' : 'minted epoch'}, ${listing}`;
          const { id, epoch } = await oldV2(small(), v2Epoch);
          const moved = openOf(await migrateGeneration(id, epoch));
          const before = await rawUpdates(dbNameV2(id, epoch));
          const rec = movedRecord(id);
          expect(rec, what).not.toBeNull();
          const doc = moved.export();
          const orig = indexedDB.databases;
          if (listing === 'without databases()') (indexedDB as unknown as { databases: unknown }).databases = undefined;
          let next: OpenBook;
          try {
            next = track(await importToDevice({ ...doc, meta: { ...(doc.meta as Rec), subtitle: 'The replace' } }, by));
          } finally {
            (indexedDB as unknown as { databases: unknown }).databases = orig;
          }
          expect(next.epoch, what).not.toBe(moved.epoch);
          // the older build's copy: still there, not one byte written
          expect(await names(), what).toContain(dbNameV2(id, epoch));
          expect(await rawUpdates(dbNameV2(id, epoch)), what).toBe(before);
          // the replaced v3 generation went (that part of the replace is unchanged)
          expect((await v3Names(id)).every((n) => parseDbName(n)!.epoch === next.epoch), what).toBe(true);
          // the R23 record survives, and the watch still reads the old copy as unchanged
          expect(movedRecord(id), what).toEqual(rec);
          expect(await changedOldCopy(id), what).toBeNull();
          expect(movedRecord(id), what).toEqual(rec);
          // an older build edits the old copy after the replace: still told
          const edited = await olderBuildEdits(id, epoch, 'Written offline in the old build');
          const c = await changedOldCopy(id);
          expect(c && !c.raw && JSON.stringify(c.book), what).toBe(JSON.stringify(edited));
          // only forgetBook (the writer deleting the book) removes the old copy
          await wipeOpen();
          await forgetBook(id);
          expect(await names(), what).not.toContain(dbNameV2(id, epoch));
          await wipe();
        }
      }
    });
  }

  it('R61 in the studio: opening a backup of the book, then History restoring the book before it, keep the v2 copy byte for byte; the R23 notice still fires afterwards', async () => {
    const { id, epoch } = await oldV2(small());
    openOf(await migrateGeneration(id, epoch));
    await wipeOpen();
    const before = await rawUpdates(dbNameV2(id, epoch));
    const rec = movedRecord(id);
    localStorage.setItem('beuk.tour.v1', 'done');
    resetSidePrefsCache();
    styleReset();
    exportReset();
    render(createElement(LocaleProvider, { initial: 'en', children: createElement(App) }));
    await waitFor(() => expect(bookOf(desk.ydoc)?.id).toBe(id), { timeout: 20_000 });
    await waitFor(() => expect(document.querySelector('.desk')).not.toBeNull(), { timeout: 20_000 });
    const E = en as Record<string, string>;
    const toasts = () => document.getElementById('toasts')?.textContent ?? '';

    // open a backup of the same book (another chapter text): 1.0's confirm, then Open
    const backup = small();
    (backup.sections as Rec[])[1] = { ...(backup.sections as Rec[])[1], content: 'The backup’s second chapter.' };
    const file = new File([JSON.stringify({ format: 'beuk-backup', version: 1, exportedAt: '2026-11-30T00:00:00.000Z', book: backup })], 'a.beuk-backup.json', { type: 'application/json' });
    const e0 = bookOf(desk.ydoc)!.epoch;
    await act(async () => {
      // dropped on the desk, as history-ui.test.tsx opens a backup over an open book
      const ev = new Event('drop', { bubbles: true, cancelable: true }) as Event & { dataTransfer: unknown };
      ev.dataTransfer = { files: [file], types: ['Files'] };
      document.querySelector('.desk')!.dispatchEvent(ev);
    });
    await waitFor(() => expect(document.getElementById('modalConfirm')).not.toBeNull(), { timeout: 20_000 });
    await act(async () => {
      fireEvent.click(document.getElementById('btnConfirmYes')!);
    });
    await waitFor(() => expect(bookOf(desk.ydoc)?.epoch).not.toBe(e0), { timeout: 20_000 });
    const e1 = bookOf(desk.ydoc)!.epoch;
    expect(await names(), 'after the backup opened').toContain(dbNameV2(id, epoch));
    expect(await rawUpdates(dbNameV2(id, epoch)), 'after the backup opened').toBe(before);
    expect(movedRecord(id), 'after the backup opened').toEqual(rec);

    // History: restore "Before opening a backup" whole
    await act(async () => {
      fireEvent.click(document.getElementById('btnHistory')!);
    });
    await waitFor(() => expect(document.querySelector('#historyList [data-hopen]')).not.toBeNull(), { timeout: 20_000 });
    const first = document.querySelector('#historyList .hist-row')!;
    expect(first.querySelector('.hist-name')!.textContent).toContain(E['history.auto.backup']);
    await act(async () => {
      fireEvent.click(first.querySelector('[data-hopen]')!);
    });
    await act(async () => {
      fireEvent.click(document.querySelector('#historyDetail [data-hrestore]')!);
    });
    await waitFor(() => expect(document.getElementById('confirmTitle')?.textContent).toBe(E['history.restoreTitle']), { timeout: 10_000 });
    await act(async () => {
      fireEvent.click(document.getElementById('btnConfirmYes')!);
    });
    await waitFor(() => expect(toasts()).toContain(E['history.restoredToast']), { timeout: 20_000 });
    expect(bookOf(desk.ydoc)!.epoch).not.toBe(e1);
    expect(await names(), 'after the History restore').toContain(dbNameV2(id, epoch));
    expect(await rawUpdates(dbNameV2(id, epoch)), 'after the History restore').toBe(before);
    expect(movedRecord(id), 'after the History restore').toEqual(rec);

    // an older build edits the old copy now: the studio still says so (asked again on focus)
    await olderBuildEdits(id, epoch, 'Written offline in the old build');
    act(() => void window.dispatchEvent(new Event('focus')));
    await waitFor(() => expect(toastTexts().some((x) => x.includes(t('local.movedEditedOld')))).toBe(true), { timeout: 20_000 });
  });
});

/* ---- final fix wave: ruling R62 in the studio (the writer is told) ---- */

describe('final fix: R62 in the studio — a chapter whose text never reached this device', { timeout: 120_000 }, () => {
  beforeAll(async () => {
    await loadClosure();
    setClosureT(t);
    setClosureLang('en');
  });

  it('the book opens, the chapter is empty and writable, and a toast names it (next.neverStored); the export works', async () => {
    const a = await importToDevice(small());
    const key = bodyEntries(a.ydoc)[1]![0];
    const name = bodyDbName(a.id, a.epoch, key);
    await a.close();
    await new Promise<void>((res) => { const q = indexedDB.deleteDatabase(name); q.onsuccess = q.onerror = q.onblocked = () => res(); });
    localStorage.setItem('beuk.tour.v1', 'done');
    resetSidePrefsCache();
    styleReset();
    exportReset();
    render(createElement(LocaleProvider, { initial: 'en', children: createElement(App) }));
    const said = t('next.neverStored', { what: 'Two' });
    expect(said).toBe('This device never stored the text of: Two. Opened here as empty; if another tab still holds that text, it is merged in, never replaced.');
    await waitFor(() => expect(toastTexts().some((x) => x.includes(said))).toBe(true), { timeout: 20_000 });
    const b = bookOf(desk.ydoc)!;
    expect(b.missingBodies()).toEqual([]);
    const e = b.export();
    expect((e.sections as Rec[])[1]!.content).toBe('');
    expect((e.sections as Rec[])[0]!.content).toBe((small().sections as Rec[])[0]!.content);
    // the chapter opens for writing: its editor, not the not-arrived note
    await act(async () => {
      fireEvent.click(document.querySelector('#structureList .sec-item[data-index="1"]')!);
    });
    await waitFor(() => expect(document.querySelector('#manuscript[data-section="1"] .ms-editor')).not.toBeNull(), { timeout: 20_000 });
    expect(document.getElementById('bodyNotArrived')).toBeNull();
  });
});
