import 'fake-indexeddb/auto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { importBookV2 } from '@book/editor/index.js';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import markup from '../src/generated/cloud-markup.json';
import { cloudFacts, loadClosure, pageToast, resetCloudFacts, setClosureLang, setClosureT } from '../src/closure/index';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { bootCloud, cloudReset, cloudUi, deskChanged, loadCloud, storedLink, type CloudClosure } from '../src/cloud/cloud';
import { IndexeddbPersistence } from 'y-indexeddb';
import {
  REGISTRY_KEY, REGISTRY_KEY_V3, currentBook, dbNameV2, importToDevice, newEpoch, readRegistry, setAside, startBook, type OpenBook, type Opener,
} from '../src/book/store';
import { fixtures } from './fixtures';
import { browser, startShelf, type Shelf } from './cloud-server';

/* Ruling R32 and 1.0's closure. 1.0's cloud code (closure-cloud.js, extracted from client/index.html) brings a book to
   the desk on its own at boot and at sign-in: cloudAfterSignIn → localReconcileOnSignIn → "the shelf moved on (another
   device)" → applyBookDoc(m.doc) (closure-cloud.js:1564-1570), with no writer action. In 2.0 that applyBookDoc is
   cloud.ts's, which opens the arrival through cloudUi.replace → BookProvider.replaceWith → importToDevice. That arrival
   replaces the desk's own book, so it follows it: it never takes the registry's last book from the writer's current
   one. cloudOpenBook (the writer's shelf open) is the writer's action. Here replace() is BookProvider's own store call,
   importToDevice(doc, by), against the real server (test/cloud-server.ts). */

type Rec = Record<string, unknown>;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
const BOOK = (name: string) => structuredClone(fixtures('real').find((f) => f.name === name)!.book) as Rec;
const SALT = () => BOOK('real/salt-road-book-one');
const READS = () => BOOK('real/reads-you');
const idOf = (b: Rec) => (b.meta as Rec).bookId as string;
const Q = 'urn:uuid:aaaaaaaa-1111-4222-8333-555555555555';
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
let cm: CloudClosure;
let shelf: Shelf;
let net: ReturnType<typeof browser>;
const realFetch = globalThis.fetch;
const opened: OpenBook[] = [];
const arrivals: { id: string; by: Opener }[] = [];

beforeAll(async () => {
  await loadClosure();
  setClosureT(t);
  setClosureLang('en');
  cm = await loadCloud();
  shelf = await startShelf();
}, 60_000);
afterAll(async () => {
  globalThis.fetch = realFetch;
  await shelf.close();
});
beforeEach(() => {
  net = browser(shelf.base);
  globalThis.fetch = net.fetch;
  document.body.innerHTML = markup.auth + markup.shelf + markup.account + markup.syncRow + markup.netPill + '<div class="modal-back" id="modalConflict"><p id="conflictBody"></p></div>';
  pageToast.fn = () => undefined;
  arrivals.length = 0;
});
afterEach(async () => {
  globalThis.fetch = realFetch;
  cloudReset();
  resetCloudFacts();
  setAside.clear();
  for (const b of opened.splice(0)) await b.close().catch(() => undefined);
  localStorage.clear();
  for (const d of await indexedDB.databases()) {
    if (!d.name) continue;
    await new Promise<void>((res) => {
      const r = indexedDB.deleteDatabase(d.name!);
      r.onsuccess = r.onerror = r.onblocked = () => res();
    });
  }
});

/** `b` on the desk; replace() is BookProvider.replace: the arrival through importToDevice with its `by`, then shown. */
function onDesk(b: OpenBook): void {
  opened.push(b);
  cloudUi.ydoc = () => b.ydoc;
  cloudUi.replace = async (doc, _from, by) => {
    arrivals.push({ id: idOf(doc), by });
    const nb = await importToDevice(doc, by);
    opened.push(nb);
    cloudUi.ydoc = () => nb.ydoc;
    deskChanged(nb.ydoc);
    return nb.ydoc;
  };
  deskChanged(b.ydoc);
}
/** The older build's last book Q, refused (its own build cannot export it): the writer's current book, held. */
async function refusedCurrent(): Promise<void> {
  const y = importBookV2({ meta: { title: 'Q', bookId: Q }, sections: [{ id: 'c1', type: 'chapter', title: 'One', content: 'Q.' }] }).ydoc;
  const first = [...y.getMap<unknown>('secs').values()][0] as Y.Map<unknown>;
  (first.get('body') as Y.XmlFragment).insert(0, [new Y.XmlElement('bogus')]);
  const epoch = newEpoch();
  const p = new IndexeddbPersistence(dbNameV2(Q, epoch), y);
  await p.whenSynced;
  await p.destroy();
  localStorage.setItem(REGISTRY_KEY, JSON.stringify({ v: 1, last: Q, books: [{ id: Q, title: 'Q', epoch, openedAt: '2026-11-01T00:00:00.000Z' }] }));
}
/** Signed in with SALT on the desk, linked on the shelf; then another device saves a newer copy over the shelf's. */
async function linkedThenMovedOn(): Promise<string> {
  onDesk(await importToDevice(SALT()));
  await bootCloud();
  const r = await net.fetch('/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: `last-${Date.now()}-${Math.random()}@example.test`, password: 'correct horse battery' }) });
  cloudFacts.user = ((await r.json()) as Rec).user;
  await cm.api.cloudBringBook();
  expect(cloudFacts.linkState).toBe('linked');
  for (let i = 0; i < 40 && !storedLink(idOf(SALT()))?.linkedId; i++) await tick(50);
  const id = cloudFacts.linkedId!, rev = cloudFacts.baseRevision!;
  const got = (await (await net.fetch('/api/manuscripts/' + id)).json()) as { manuscript: { doc: Rec } };
  const theirs = structuredClone(got.manuscript.doc);
  (theirs.meta as Rec).title = 'Salt Road, newer on the shelf';
  const put = await net.fetch('/api/manuscripts/' + id, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'If-Match': '"' + rev + '"' }, body: JSON.stringify({ title: 'Salt Road, newer on the shelf', doc: theirs }) });
  expect(put.status).toBe(200);
  // the page goes; what this device stored stays (the cookie, the link, the books)
  for (const b of opened.splice(0)) await b.close();
  cloudReset();
  resetCloudFacts();
  arrivals.length = 0;
  return id;
}
/** The next page load: start-up opens what it opens, it goes on the desk, and 1.0's boot runs (signed in: its
 *  cloudAfterSignIn, which reconciles the desk's book with the shelf). */
async function reload(): Promise<OpenBook | null> {
  setAside.clear();
  const r = await startBook(() => Promise.resolve(null));
  if (r) onDesk(r.book);
  await bootCloud();
  for (let i = 0; i < 60 && !arrivals.length; i++) await tick(50);
  return r?.book ?? null;
}

describe('R32: 1.0\'s closure bringing the shelf\'s newer copy at boot never takes the last book', { timeout: 60_000 }, () => {
  it('the desk holds a fallback (the current book refused): the shelf\'s newer copy replaces it quietly; the current book stays the last one', async () => {
    await linkedThenMovedOn();
    // the next page: the writer's current book is Q (refused); SALT opens in its place
    await refusedCurrent();
    localStorage.setItem(REGISTRY_KEY_V3, JSON.stringify({ ...readRegistry(), last: null }));
    const b = await reload();
    expect(b?.id).toBe(idOf(SALT()));
    expect(arrivals.map((a) => a.id), 'localReconcileOnSignIn brought the shelf copy').toEqual([idOf(SALT())]);
    for (let i = 0; i < 40 && (cloudUi.ydoc() === b!.ydoc); i++) await tick(50);
    expect(cloudUi.ydoc()).not.toBe(b!.ydoc);
    expect(readRegistry().last, 'the arrival did not take the last book').toBeNull();
    expect(currentBook()).toBe(Q);
    expect(arrivals.map((a) => a.by), 'it follows the desk\'s book').toEqual([{ by: 'auto', follows: idOf(SALT()) }]);
    // and the load after: Q tried first again (still refused), SALT in its place, the last book unchanged
    for (const x of opened.splice(0)) await x.close();
    cloudReset();
    const again = await startBook(() => Promise.resolve(null));
    opened.push(again!.book);
    expect(again!.book.id).toBe(idOf(SALT()));
    expect(again!.blocked.map((x) => x.id)).toEqual([Q]);
    expect(currentBook()).toBe(Q);
  });

  it('the desk holds the current book: the shelf\'s newer copy replaces it and it stays the last one; the writer\'s shelf open of another book takes it', async () => {
    await linkedThenMovedOn();
    expect(readRegistry().last).toBe(idOf(SALT()));
    await reload();
    expect(arrivals.map((a) => a.by)).toEqual([{ by: 'auto', follows: idOf(SALT()) }]);
    for (let i = 0; i < 40 && readRegistry().books.length < 1; i++) await tick(50);
    expect(readRegistry().last).toBe(idOf(SALT()));
    // the writer opens another book from the shelf (cloudOpenBook): the writer's action
    const made = (await (await net.fetch('/api/manuscripts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'Reads', doc: READS() }) })).json()) as { manuscript: { id: string } };
    cloudUi.confirm = async () => true;
    arrivals.length = 0;
    await cm.api.cloudOpenBook(made.manuscript.id);
    for (let i = 0; i < 60 && readRegistry().last !== idOf(READS()); i++) await tick(50);
    expect(arrivals.map((a) => [a.id, a.by])).toEqual([[idOf(READS()), { by: 'writer' }]]);
    expect(readRegistry().last).toBe(idOf(READS()));
  });
});
