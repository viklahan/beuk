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
import { MigrationBlockedError, aloneOnGeneration, firstDifference, migrateGeneration, readStoredDoc } from '../src/book/migrate';
import {
  LEGACY_EPOCH, REGISTRY_KEY, REGISTRY_KEY_V3, bodyDbName, bookOf, dbNameFor, importToDevice, newSpine, openStoredBook, persistGeneration, remember, dbNameV2, listGenerations, newEpoch, parseDbName, readRegistry, startBook, type OpenBook,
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
  const title = String((exportBookV2(y).meta as Rec | undefined)?.title ?? '');
  localStorage.setItem(REGISTRY_KEY, JSON.stringify({ v: 1, last: id, books: [{ id, title, epoch, openedAt: '2026-11-01T00:00:00.000Z' }] }));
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
    expect($('btnMigrateRetry')).toBeNull();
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
  });
});
