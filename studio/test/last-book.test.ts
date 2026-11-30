import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { IndexeddbPersistence } from 'y-indexeddb';
import { exportBookV2, importBookV2 } from '@book/editor/index.js';
import { MigrationBlockedError } from '../src/book/migrate';
import {
  BY_WRITER, LEGACY_EPOCH, MOVED_UNOPENED_KEY, forgetBook, movedUnopened, REGISTRY_KEY, REGISTRY_KEY_V3, UNMOVED_KEY, dbNameV2, importToDevice, listGenerations, mayTakeLast, newEpoch,
  openStoredBook, readRegistry, remember, retryUnmoved, setAside, startBook, type OpenBook,
} from '../src/book/store';

/* Agora Part 0B, Task 6, ruling R32: ONE invariant. The registry's "last" book (the writer's current book: the v3
   registry's last, else the older build's) changes only (a) when the writer opens a book by an explicit action, or
   (b) on a device's very first run (no registry book of any generation, nothing set aside, nothing remembered as
   blocked). Everything start-up opens on its own (any fallback, 1.0's import, the background retry, an arrival that
   replaces the desk's book) is quiet: named in the registry, never made the last book. A book set aside (the notice's
   Close) counts as blocked in every start-up decision.

   Each load below is what BookProvider.start does: startBook, then retryUnmoved behind the book it opened; a notice
   closed is setAside.add + start again when nothing is open. setAside is cleared at each load (a new page). */

type Rec = Record<string, unknown>;
const id = (n: string) => `urn:uuid:${n.repeat(8)}-1111-4222-8333-555555555555`;
const Q = id('a'); // the older build's last book: the writer's current one
const P = id('b'); // 1.0's book
const V = id('c'); // another book only an older build stored
const W = id('d'); // a v3 book that is not the last one
const C = id('e'); // a v3 book that is the v3 registry's last
const X = id('f'); // registries lost: refused, newer generation
const Yb = id('9'); // registries lost: moves
const GHOST = id('8'); // a last book no longer on the device
const NAMES: Record<string, string> = { [Q]: 'Q', [P]: 'P', [V]: 'V', [W]: 'W', [C]: 'C', [X]: 'X', [Yb]: 'Y', [GHOST]: 'GHOST' };
const nm = (x: string | null | undefined): string | null => (x ? NAMES[x] ?? x : null);
const small = (bookId: string, title: string): Rec => ({
  meta: { title, bookId },
  sections: [{ id: 'c1', type: 'chapter', title: 'One', content: `The text of ${title}.` }],
});

const persistences: IndexeddbPersistence[] = [];
const channels: BroadcastChannel[] = [];
const opened: OpenBook[] = [];
afterEach(async () => {
  setAside.clear();
  for (const ch of channels.splice(0)) ch.close();
  for (const b of opened.splice(0)) await b.close().catch(() => undefined);
  for (const p of persistences.splice(0)) await p.destroy().catch(() => undefined);
  localStorage.clear();
  for (const d of await indexedDB.databases()) {
    if (!d.name) continue;
    await new Promise<void>((res) => {
      const r = indexedDB.deleteDatabase(d.name!);
      r.onsuccess = r.onerror = r.onblocked = () => res();
    });
  }
});

/** A doc stored the way an older build stored it (its v2-named database), written and committed. */
async function storeV2(y: Y.Doc, bookId: string, epoch: string): Promise<void> {
  const p = new IndexeddbPersistence(dbNameV2(bookId, epoch), y);
  await p.whenSynced;
  const db = await p._db;
  await new Promise<void>((res, rej) => {
    const tx = db.transaction(['updates'], 'readwrite');
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  });
  await p.destroy();
}
/** A v2 book whose own build cannot export it (its move is refused, R26). */
function refusedDoc(bookId: string, title: string): Y.Doc {
  const y = importBookV2(small(bookId, title)).ydoc;
  const first = [...y.getMap<unknown>('secs').values()][0] as Y.Map<unknown>;
  (first.get('body') as Y.XmlFragment).insert(0, [new Y.XmlElement('bogus')]);
  expect(() => exportBookV2(y)).toThrow();
  return y;
}
/** An older-build tab holding a v2 book: it answers on the generation's channel, as the v2 store did. */
async function olderTab(bookId: string, epoch: string): Promise<() => Promise<void>> {
  const y = new Y.Doc();
  const p = new IndexeddbPersistence(dbNameV2(bookId, epoch), y);
  persistences.push(p);
  await p.whenSynced;
  const ch = new BroadcastChannel(dbNameV2(bookId, epoch));
  channels.push(ch);
  ch.onmessage = (e: MessageEvent) => {
    const m = e.data as { u?: ArrayBuffer; sv?: ArrayBuffer } | null;
    if (m?.u) Y.applyUpdate(y, new Uint8Array(m.u), ch);
    else if (m?.sv) ch.postMessage({ u: Y.encodeStateAsUpdate(y, new Uint8Array(m.sv)) });
  };
  return async () => {
    ch.close();
    await p.destroy();
  };
}
const v3Gens = async (bookId: string) => ((await listGenerations()) ?? []).filter((g) => g.id === bookId && g.model === 3);
const current = (): string | null => readRegistry().last ?? readRegistry(REGISTRY_KEY).last;

type QState = 'none' | 'ok' | 'refused' | 'busy-1' | 'busy-2';
type Row = {
  name: string;
  /** the older build's last book (the writer's current one unless `c`) */
  q: QState;
  /** 1.0's book: none; its database only; its database and the copy an older build imported (v2, LEGACY_EPOCH) */
  p: 'none' | 'db' | 'db+v2';
  /** another book only an older build stored */
  v?: boolean;
  /** a v3 book that is not the last one */
  w?: boolean;
  /** a v3 book that is the v3 registry's last (the writer's current book) */
  c?: boolean;
  /** Q's refusal is already remembered (an earlier load tried it) */
  qRemembered?: boolean;
  /** the v3 registry's last names a book no longer on the device */
  ghost?: boolean;
  /** both registries lost: X (refused, newer) and Y only an older build stored, found by listing the databases */
  lost?: boolean;
  /** the writer presses Close this book on every notice */
  close?: boolean;
  /** after each of the three loads: the book on the desk, the notice shown (before Close), the writer's current book
   *  (v3 last, else the older build's), and the v3 registry's last */
  expect: [desk: string | null, notice: string | null, current: string | null, v3: string | null][];
  /** books never moved or imported by any start-up of this row */
  untouched: string[];
};
const thrice = (e: Row['expect'][number]): Row['expect'] => [e, e, e];

const ROWS: Row[] = [
  { name: 'refused current, 1.0 book imported by the older build, Close', q: 'refused', p: 'db+v2', close: true, expect: thrice([null, 'Q', 'Q', null]), untouched: [P] },
  { name: 'refused current, 1.0 book imported by the older build, notice left open', q: 'refused', p: 'db+v2', expect: thrice([null, 'Q', 'Q', null]), untouched: [P] },
  { name: 'refused current, 1.0 database only, Close', q: 'refused', p: 'db', close: true, expect: thrice([null, 'Q', 'Q', null]), untouched: [P] },
  {
    name: 'busy current (loads 1-2), 1.0 book imported by the older build, Close',
    q: 'busy-2', p: 'db+v2', close: true,
    expect: [[null, 'Q', 'Q', null], [null, 'Q', 'Q', null], ['Q', null, 'Q', 'Q']],
    untouched: [P],
  },
  {
    name: 'busy current (load 1), with a v2-only and a v3 book and 1.0, Close',
    q: 'busy-1', p: 'db+v2', v: true, w: true, close: true,
    expect: [['W', 'Q', 'Q', null], ['Q', null, 'Q', 'Q'], ['Q', null, 'Q', 'Q']],
    untouched: [P, V],
  },
  { name: 'refused current, a v2-only and a v3 book, no 1.0, Close', q: 'refused', p: 'none', v: true, w: true, close: true, expect: thrice(['W', 'Q', 'Q', null]), untouched: [V] },
  { name: 'refused current, a v2-only and a v3 book and 1.0, notice left open', q: 'refused', p: 'db+v2', v: true, w: true, expect: thrice(['W', 'Q', 'Q', null]), untouched: [P, V] },
  { name: 'current book moves, with a v2-only and a v3 book and 1.0', q: 'ok', p: 'db+v2', v: true, w: true, expect: thrice(['Q', null, 'Q', 'Q']), untouched: [P, V] },
  { name: 'v3 current book, the older build\'s last refused (never tried), 1.0 and a v3 book', q: 'refused', p: 'db+v2', c: true, w: true, expect: thrice(['C', null, 'C', 'C']), untouched: [P, Q] },
  { name: 'v3 current book, a remembered refused book told behind it, Close', q: 'refused', qRemembered: true, p: 'db+v2', c: true, close: true, expect: thrice(['C', 'Q', 'C', 'C']), untouched: [P, Q] },
  { name: 'v3 current book, a remembered book that now moves, behind it (the background retry)', q: 'ok', qRemembered: true, p: 'db+v2', c: true, expect: thrice(['C', null, 'C', 'C']), untouched: [P] },
  { name: 'the v3 last book is gone from the device; a v3 book opens in its place', q: 'none', p: 'none', ghost: true, w: true, expect: thrice(['W', null, 'GHOST', 'GHOST']), untouched: [] },
  { name: 'both registries lost: a refused and a movable book found by listing', q: 'none', p: 'none', lost: true, expect: thrice(['Y', 'X', null, null]), untouched: [X] },
  { name: 'first run, an empty device with 1.0\'s book', q: 'none', p: 'db', expect: thrice(['P', null, 'P', 'P']), untouched: [] },
  { name: 'first run, an empty device', q: 'none', p: 'none', expect: thrice([null, null, null, null]), untouched: [] },
];

/** Lay the row's device out; returns 1.0's reader and the older tab's release (busy rows). */
async function device(row: Row): Promise<{ legacy: () => Promise<{ book: Rec } | null>; release: (() => Promise<void>) | null }> {
  const old: { id: string; title: string; epoch: string; openedAt: string }[] = [];
  let release: (() => Promise<void>) | null = null;
  if (row.w) await (await importToDevice(small(W, 'W'))).close();
  if (row.c) await (await importToDevice(small(C, 'C'))).close();
  // the v3 registry's last: C when it is the current book, else none (W is not the last one)
  const v3 = readRegistry();
  localStorage.setItem(REGISTRY_KEY_V3, JSON.stringify({ ...v3, last: row.c ? C : row.ghost ? GHOST : null }));
  if (row.q !== 'none') {
    const epoch = newEpoch();
    const y = row.q === 'refused' ? refusedDoc(Q, 'Q') : importBookV2(small(Q, 'Q')).ydoc;
    await storeV2(y, Q, epoch);
    old.push({ id: Q, title: 'Q', epoch, openedAt: '2026-11-03T00:00:00.000Z' });
    if (row.q === 'busy-1' || row.q === 'busy-2') release = await olderTab(Q, epoch);
  }
  if (row.v) {
    const epoch = newEpoch();
    await storeV2(importBookV2(small(V, 'V')).ydoc, V, epoch);
    old.push({ id: V, title: 'V', epoch, openedAt: '2026-11-02T00:00:00.000Z' });
  }
  if (row.p === 'db+v2') {
    await storeV2(importBookV2(small(P, 'P')).ydoc, P, LEGACY_EPOCH);
    old.push({ id: P, title: 'P', epoch: LEGACY_EPOCH, openedAt: '2026-11-01T00:00:00.000Z' });
  }
  if (old.length) localStorage.setItem(REGISTRY_KEY, JSON.stringify({ v: 1, last: row.q !== 'none' ? Q : null, books: old }));
  if (row.lost) {
    const ey = newEpoch();
    await storeV2(importBookV2(small(Yb, 'Y')).ydoc, Yb, ey);
    await new Promise((r) => setTimeout(r, 5));
    await storeV2(refusedDoc(X, 'X'), X, newEpoch()); // newer: listed first
  }
  if (row.qRemembered) localStorage.setItem(UNMOVED_KEY, JSON.stringify({ v: 1, ids: [Q] }));
  return { legacy: () => Promise.resolve(row.p === 'none' ? null : { book: small(P, 'P') }), release };
}

/** One page load, as BookProvider runs it. */
async function load(legacy: () => Promise<{ book: Rec } | null>, close: boolean): Promise<[string | null, string | null, string | null, string | null]> {
  setAside.clear();
  let book: OpenBook | null = null;
  const start = async (): Promise<string | null> => {
    try {
      const r = await startBook(legacy);
      if (!r) return null;
      book = r.book;
      const behind = await retryUnmoved([r.book.id, ...r.blocked.map((b) => b.id)]);
      return r.blocked[0]?.id ?? behind[0]?.id ?? null;
    } catch (e) {
      if (!(e instanceof MigrationBlockedError)) throw e;
      return e.id;
    }
  };
  const notice = await start();
  if (notice && close) {
    setAside.add(notice);
    if (!book) await start();
  }
  const desk = (book as OpenBook | null)?.id ?? null;
  if (book) await (book as OpenBook).close();
  return [nm(desk), nm(notice), nm(current()), nm(readRegistry().last)];
}

describe('R32: the registry\'s last book changes only by the writer\'s explicit open or on a first run', { timeout: 120_000 }, () => {
  for (const row of ROWS) {
    it(row.name, async () => {
      const { legacy, release } = await device(row);
      for (let n = 1; n <= 3; n++) {
        if (n === 2 && row.q === 'busy-1' && release) await release();
        if (n === 3 && row.q === 'busy-2' && release) await release();
        expect(await load(legacy, !!row.close), `load ${n}`).toEqual(row.expect[n - 1]);
      }
      for (const b of row.untouched) expect(await v3Gens(b), `${nm(b)} never moved or imported`).toEqual([]);
    });
  }
});

describe('R32: the re-review\'s probes (N-1)', { timeout: 120_000 }, () => {
  async function probeDevice(qDoc: Y.Doc): Promise<string> {
    await storeV2(importBookV2(small(P, 'P')).ydoc, P, LEGACY_EPOCH);
    const qEpoch = newEpoch();
    await storeV2(qDoc, Q, qEpoch);
    localStorage.setItem(REGISTRY_KEY, JSON.stringify({
      v: 1, last: Q, books: [
        { id: Q, title: 'Q', epoch: qEpoch, openedAt: '2026-11-02T00:00:00.000Z' },
        { id: P, title: 'P', epoch: LEGACY_EPOCH, openedAt: '2026-11-01T00:00:00.000Z' },
      ],
    }));
    return qEpoch;
  }
  const legacy = () => Promise.resolve({ book: small(P, 'P') });

  it('refused: after Close, 1.0\'s book is not moved and does not become the last book; Q\'s notice shows on the next load with nothing in its place', async () => {
    await probeDevice(refusedDoc(Q, 'Q'));
    const e1 = await startBook(legacy).catch((e: unknown) => e);
    expect(e1).toBeInstanceOf(MigrationBlockedError);
    expect([(e1 as MigrationBlockedError).id, (e1 as MigrationBlockedError).outcome.kind]).toEqual([Q, 'failed']);
    setAside.add(Q); // Close this book
    const r1 = await startBook(legacy);
    expect(r1, 'nothing opens in the current book\'s place').toBeNull();
    expect(readRegistry().last).toBeNull();
    expect(current()).toBe(Q);
    setAside.clear(); // next page load
    const e2 = await startBook(legacy).catch((e: unknown) => e);
    expect(e2).toBeInstanceOf(MigrationBlockedError);
    expect((e2 as MigrationBlockedError).id).toBe(Q);
    expect(current()).toBe(Q);
    expect(await v3Gens(P)).toEqual([]);
  });

  it('busy: after Close nothing takes Q\'s place; once the older tab has gone Q moves and opens, and stays the last book', async () => {
    const qEpoch = await probeDevice(importBookV2(small(Q, 'Q')).ydoc);
    const release = await olderTab(Q, qEpoch);
    const e1 = await startBook(legacy).catch((e: unknown) => e);
    expect([(e1 as MigrationBlockedError).id, (e1 as MigrationBlockedError).outcome.kind]).toEqual([Q, 'busy']);
    setAside.add(Q);
    expect(await startBook(legacy)).toBeNull();
    expect(readRegistry().last).toBeNull();
    await release();
    setAside.clear();
    for (let n = 2; n <= 3; n++) {
      const r = await startBook(legacy);
      expect(nm(r?.book.id), `load ${n}`).toBe('Q');
      expect(await retryUnmoved([r!.book.id, ...r!.blocked.map((b) => b.id)])).toEqual([]);
      expect(nm(readRegistry().last), `load ${n}`).toBe('Q');
      await r!.book.close();
    }
    expect(await v3Gens(P)).toEqual([]);
  });
});

describe('R32: the rule itself (mayTakeLast), and the arrivals that replace the desk\'s book', { timeout: 120_000 }, () => {
  it('the writer\'s explicit action may always take the last book; on its own, only the current book (no change) or a first run', async () => {
    expect(mayTakeLast(W, { by: 'auto' }), 'first run').toBe(true);
    const c = await importToDevice(small(C, 'C')); // the writer's New book: the last book
    opened.push(c);
    expect(readRegistry().last).toBe(C);
    expect(mayTakeLast(C, { by: 'auto' })).toBe(true);
    expect(mayTakeLast(W, { by: 'auto' })).toBe(false);
    expect(mayTakeLast(W, BY_WRITER)).toBe(true);
    // an arrival replacing the desk's book follows it: the current book's successor may carry the last book
    expect(mayTakeLast(W, { by: 'auto', follows: C })).toBe(true);
    expect(mayTakeLast(W, { by: 'auto', follows: P })).toBe(false);
    // the older build's last is the current book while the v3 registry names none
    localStorage.setItem(REGISTRY_KEY_V3, JSON.stringify({ ...readRegistry(), last: null }));
    localStorage.setItem(REGISTRY_KEY, JSON.stringify({ v: 1, last: Q, books: [{ id: Q, title: 'Q', epoch: newEpoch(), openedAt: '2026-11-01T00:00:00.000Z' }] }));
    expect(mayTakeLast(Q, { by: 'auto' })).toBe(true);
    expect(mayTakeLast(C, { by: 'auto' })).toBe(false);
    // not a first run once a book is set aside or remembered as blocked
    localStorage.clear();
    setAside.add(Q);
    expect(mayTakeLast(W, { by: 'auto' })).toBe(false);
    setAside.clear();
    localStorage.setItem(UNMOVED_KEY, JSON.stringify({ v: 1, ids: [Q] }));
    expect(mayTakeLast(W, { by: 'auto' })).toBe(false);
  });

  it('remember routes through the rule: on its own it names the generation without taking the last book or reordering; the writer\'s takes it', async () => {
    await (await importToDevice(small(W, 'W'))).close();
    await (await importToDevice(small(C, 'C'))).close();
    const before = readRegistry();
    expect(before.last).toBe(C);
    const e = newEpoch();
    remember(W, e, 'W');
    expect(readRegistry().last).toBe(C);
    expect(readRegistry().books.map((b) => nm(b.id))).toEqual(['C', 'W']);
    expect(readRegistry().books.find((b) => b.id === W)!.epoch).toBe(e);
    remember(W, e, 'W', BY_WRITER);
    expect(readRegistry().last).toBe(W);
    expect(readRegistry().books.map((b) => nm(b.id))).toEqual(['W', 'C']);
  });

  it('a fallback on the desk replaced by its own newer copy (the shelf\'s, at sign-in) stays quiet; the current book\'s does not lose the last book', async () => {
    await (await importToDevice(small(W, 'W'))).close();
    // the current book Q is refused; W is on the desk in its place
    localStorage.setItem(REGISTRY_KEY_V3, JSON.stringify({ ...readRegistry(), last: null }));
    const qe = newEpoch();
    await storeV2(refusedDoc(Q, 'Q'), Q, qe);
    localStorage.setItem(REGISTRY_KEY, JSON.stringify({ v: 1, last: Q, books: [{ id: Q, title: 'Q', epoch: qe, openedAt: '2026-11-01T00:00:00.000Z' }] }));
    const newer = small(W, 'W, newer on the shelf');
    const w2 = await importToDevice(newer, { by: 'auto', follows: W });
    opened.push(w2);
    expect(readRegistry().last).toBeNull();
    expect(current()).toBe(Q);
    expect(readRegistry().books.find((b) => b.id === W)!.epoch).toBe(w2.epoch);
    // the writer opens W (Try again / a backup / the shelf list): now it is the last book
    const w3 = await openStoredBook(W, BY_WRITER);
    opened.push(w3!);
    expect(readRegistry().last).toBe(W);
    // the current book replaced by its successor under another id (the sample's pre-rename arrival): it carries the last book
    const s = await importToDevice(small(C, 'C'), { by: 'auto', follows: W });
    opened.push(s);
    expect(readRegistry().last).toBe(C);
  });
});

/* Ruling R33 (re-review 4, I-1): a book the background retry moves on its own is never forgotten. It stays on the
   "moved, not yet opened" list (beuk.next.movedUnopened.v1) until the writer opens it (any open the rule lets take the
   last book) or the book is forgotten; the studio tells the writer on every load (migrate.test.ts, the notices). */
describe('R33: a book the retry moved on its own stays listed until the writer opens it', { timeout: 120_000 }, () => {
  const ids = () => movedUnopened().map((b) => nm(b.id));
  const N = id('7');
  NAMES[N] = 'N';
  const legacy = () => Promise.resolve({ book: small(P, 'P') });
  async function qDevice(qDoc: Y.Doc): Promise<string> {
    await storeV2(importBookV2(small(P, 'P')).ydoc, P, LEGACY_EPOCH);
    const e = newEpoch();
    await storeV2(qDoc, Q, e);
    localStorage.setItem(REGISTRY_KEY, JSON.stringify({ v: 1, last: Q, books: [
      { id: Q, title: 'Q', epoch: e, openedAt: '2026-11-02T00:00:00.000Z' },
      { id: P, title: 'P', epoch: LEGACY_EPOCH, openedAt: '2026-11-01T00:00:00.000Z' },
    ] }));
    return e;
  }
  /** One load as BookProvider runs it; returns the desk, the notice, v3 last and the list. */
  async function page(): Promise<[string | null, string | null, string | null, (string | null)[]]> {
    setAside.clear();
    let desk: string | null = null;
    let notice: string | null = null;
    try {
      const r = await startBook(legacy);
      if (r) {
        desk = r.book.id;
        const behind = await retryUnmoved([r.book.id, ...r.blocked.map((b) => b.id)]);
        notice = r.blocked[0]?.id ?? behind[0]?.id ?? null;
        await r.book.close();
      }
    } catch (e) {
      if (!(e instanceof MigrationBlockedError)) throw e;
      notice = e.id;
    }
    return [nm(desk), nm(notice), nm(readRegistry().last), ids()];
  }

  it("the re-review's probe: busy Q, Close, the writer's New book, the older tab goes: Q is moved quietly and stays listed on every load; opening it gives Q intact and makes it the last book", async () => {
    const qDoc = importBookV2(small(Q, 'Q')).ydoc;
    const qExport = exportBookV2(qDoc);
    const e = await qDevice(qDoc);
    const release = await olderTab(Q, e);
    const e1 = await startBook(legacy).catch((x: unknown) => x);
    expect([(e1 as MigrationBlockedError).id, (e1 as MigrationBlockedError).outcome.kind]).toEqual([Q, 'busy']);
    setAside.add(Q); // Close this book
    expect(await startBook(legacy)).toBeNull(); // the empty desk
    await (await importToDevice(small(N, 'N'), BY_WRITER)).close(); // the writer's New book
    expect(nm(readRegistry().last)).toBe('N');
    await release();
    for (let n = 2; n <= 4; n++) expect(await page(), `load ${n}`).toEqual(['N', null, 'N', ['Q']]);
    expect(movedUnopened()).toEqual([{ id: Q, title: 'Q' }]);
    expect((await v3Gens(Q)).length).toBe(1);
    // Open it: the writer's action
    const q = await openStoredBook(Q, BY_WRITER);
    opened.push(q!);
    expect(JSON.stringify(q!.export())).toBe(JSON.stringify(qExport));
    expect(nm(readRegistry().last)).toBe('Q');
    expect(ids()).toEqual([]);
    await q!.close();
    opened.length = 0;
    expect(await page()).toEqual(['Q', null, 'Q', []]);
  });

  it('refused Q: nothing moves, nothing is listed; its notice stays behind the new book on every load', async () => {
    await qDevice(refusedDoc(Q, 'Q'));
    await startBook(legacy).catch(() => undefined);
    setAside.add(Q);
    expect(await startBook(legacy)).toBeNull();
    await (await importToDevice(small(N, 'N'), BY_WRITER)).close();
    for (let n = 2; n <= 3; n++) expect(await page(), `load ${n}`).toEqual(['N', 'Q', 'N', []]);
  });

  it('a book the writer opened is never listed: Try again on a busy book once free, or the current book moved at start-up', async () => {
    // the current book Q, busy at load 1, opens at load 2 (start-up, the current book): never listed
    const e = await qDevice(importBookV2(small(Q, 'Q')).ydoc);
    const release = await olderTab(Q, e);
    expect(await page()).toEqual([null, 'Q', null, []]);
    await release();
    expect(await page()).toEqual(['Q', null, 'Q', []]);
    // another book X remembered busy, then opened by the writer (Try again): never listed
    await (await importToDevice(small(W, 'W'), BY_WRITER)).close();
    const xe = newEpoch();
    await storeV2(importBookV2(small(X, 'X')).ydoc, X, xe);
    localStorage.setItem(UNMOVED_KEY, JSON.stringify({ v: 1, ids: [X] }));
    const x = await openStoredBook(X, BY_WRITER);
    opened.push(x!);
    expect(ids()).toEqual([]);
    expect(await retryUnmoved([W])).toEqual([]);
    expect(ids()).toEqual([]);
  });

  it('listed, then forgotten (forgetBook) or opened by start-up as the current book: off the list', async () => {
    await (await importToDevice(small(W, 'W'), BY_WRITER)).close();
    await (await importToDevice(small(C, 'C'), BY_WRITER)).close(); // last C
    localStorage.setItem(MOVED_UNOPENED_KEY, JSON.stringify({ v: 1, books: [{ id: W, title: 'W' }, { id: C, title: 'C' }] }));
    expect(await page()).toEqual(['C', null, 'C', ['W']]); // C opened as the current book: off the list
    await forgetBook(W);
    expect(ids()).toEqual([]);
  });
});
