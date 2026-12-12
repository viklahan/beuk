import 'fake-indexeddb/auto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { BLOBS, attachBody, bodyDoc, getMetaValue, importBook, insertSectionsAt, sectionKeys, setMetaValue } from '../../src/book/editor/index';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import markup from '../src/generated/cloud-markup.json';
import { cloudFacts, loadClosure, pageToast, resetCloudFacts, setClosureLang, setClosureT } from '../src/closure/index';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { COMPARE_WAIT_SAY_MS, betaJumpInStudio, bootCloud, cloudReset, cloudSeam, cloudUi, deskChanged, deskSerialize, loadCloud, LINKS_KEY, storedLink, type CloudClosure } from '../src/cloud/cloud';
import { fixtures } from './fixtures';
import { browser, startShelf, type Shelf } from './cloud-server';

/* Wave 7a, the review's findings (Critical C1-C3, Important I1-I6, Minor M1-M5), each held by a test written before its
   fix, against the real server (test/cloud-server.ts). A second tab of this device is a fake Web Locks manager (jsdom
   has none) whose locks "another tab" can hold. */

type Rec = Record<string, unknown>;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
let cm: CloudClosure;
let shelf: Shelf;
const realFetch = globalThis.fetch;
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const BOOK = (name: string) => structuredClone(fixtures('real').find((f) => f.name === name)!.book) as Rec;
const SALT = () => BOOK('real/salt-road-book-one');
const READS = () => BOOK('real/reads-you');
const idOf = (b: Rec) => (b.meta as Rec).bookId as string;

/* ---- a fake LockManager: locks held by this tab or by "another tab" ---- */
type Waiter = { name: string; cb: (l: unknown) => unknown; resolve: (v: unknown) => void; signal?: AbortSignal };
const locks = {
  held: new Map<string, 'other' | Promise<unknown>>(),
  queue: [] as Waiter[],
  grant(w: Waiter) {
    const p = Promise.resolve(w.cb({ name: w.name }));
    locks.held.set(w.name, p);
    void p.finally(() => {
      if (locks.held.get(w.name) === p) locks.held.delete(w.name);
      locks.next(w.name);
    });
    w.resolve(p);
  },
  next(name: string) {
    if (locks.held.has(name)) return;
    const i = locks.queue.findIndex((q) => q.name === name);
    if (i >= 0) locks.grant(locks.queue.splice(i, 1)[0]!);
  },
  request(name: string, a: unknown, b?: unknown): Promise<unknown> {
    const opts = (typeof a === 'function' ? {} : a) as { ifAvailable?: boolean; signal?: AbortSignal };
    const cb = (typeof a === 'function' ? a : b) as (l: unknown) => unknown;
    return new Promise((resolve, reject) => {
      const w: Waiter = { name, cb, resolve, signal: opts.signal };
      if (!locks.held.has(name)) return locks.grant(w);
      if (opts.ifAvailable) return resolve(Promise.resolve(cb(null)));
      opts.signal?.addEventListener('abort', () => {
        const i = locks.queue.indexOf(w);
        if (i >= 0) locks.queue.splice(i, 1);
        reject(new DOMException('aborted', 'AbortError'));
      });
      locks.queue.push(w);
    });
  },
};
const otherTabHolds = (bookId: string) => locks.held.set('beuk-next-shelf-' + bookId, 'other');
const otherTabLeaves = (bookId: string) => {
  locks.held.delete('beuk-next-shelf-' + bookId);
  locks.next('beuk-next-shelf-' + bookId);
};

let replaces: Rec[] = [];
/** The desk holds `book`; replace() opens a new generation the way BookProvider + CloudHost do (async, then shown). */
function desk(book: Rec): Y.Doc {
  const y = new Y.Doc();
  importBook(structuredClone(book), y);
  cloudUi.ydoc = () => y;
  cloudUi.replace = async (doc) => {
    replaces.push(structuredClone(doc));
    await tick(0);
    const y2 = new Y.Doc();
    importBook(structuredClone(doc), y2);
    cloudUi.ydoc = () => y2;
    deskChanged(y2);
    return y2;
  };
  deskChanged(y);
  return y;
}
/** A title edit, through the value door (model v3: the book's meta is stored as a nested map, field by field). */
const edit = (y: Y.Doc, title: string) => setMetaValue(y, 'meta', { ...(getMetaValue(y, 'meta') as Rec), title });
let net: ReturnType<typeof browser>;
const writes = () => net.requests.filter((r) => r.path.startsWith('/api/manuscripts') && (r.method === 'PUT' || r.method === 'POST'));
let seq = 0;
async function signUp(): Promise<void> {
  const r = await net.fetch('/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: `r${++seq}-${Date.now()}@example.test`, password: 'correct horse battery' }) });
  cloudFacts.user = ((await r.json()) as Rec).user;
}
/** Signed in with `book` on the desk, brought to the shelf (linked, clean). */
async function linked(book: Rec): Promise<{ y: Y.Doc; id: string }> {
  const y = desk(book);
  await bootCloud();
  await signUp();
  await cm.api.cloudBringBook();
  expect(cloudFacts.linkState).toBe('linked');
  return { y, id: cloudFacts.linkedId! };
}
async function postBook(book: Rec): Promise<string> {
  const r = await net.fetch('/api/manuscripts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'x', doc: book }) });
  return ((await r.json()) as { manuscript: { id: string } }).manuscript.id;
}

beforeAll(async () => {
  await loadClosure();
  setClosureT(t);
  setClosureLang('en');
  Object.defineProperty(globalThis.navigator, 'locks', { value: locks, configurable: true });
  cm = await loadCloud();
  shelf = await startShelf();
}, 60_000);
afterAll(async () => {
  globalThis.fetch = realFetch;
  await shelf.close();
});
const toasts: string[] = [];
beforeEach(() => {
  net = browser(shelf.base);
  globalThis.fetch = net.fetch;
  // (wave 3b's #modalConflict, which 1.0's raiseConflict / resolveConflict open and close)
  document.body.innerHTML = markup.auth + markup.shelf + markup.account + markup.syncRow + markup.netPill + '<div class="modal-back" id="modalConflict"><p id="conflictBody"></p></div>';
  replaces = [];
  toasts.length = 0;
  pageToast.fn = (m) => void toasts.push(m);
  locks.held.clear();
  locks.queue.length = 0;
});
afterEach(() => {
  globalThis.fetch = realFetch;
  cloudReset();
  resetCloudFacts();
  localStorage.clear();
  document.body.innerHTML = '';
});

describe('Critical', () => {
  it('C1: a shelf open whose new generation fails leaves the desk on its own link (no PUT of X over Y)', async () => {
    const { y, id } = await linked(SALT());
    const other = await postBook(READS());
    cloudUi.replace = async (doc) => (replaces.push(doc), null);
    await cm.api.cloudOpenBook(other);
    await tick(300);
    expect(cloudFacts.linkedId).toBe(id);
    expect(storedLink(idOf(SALT()))!.linkedId).toBe(id);
    edit(y, 'Salt Road, edited');
    await tick(2900);
    expect(writes().filter((w) => w.path.includes(other))).toEqual([]);
  }, 30_000);

  it('C2: a save while the desk is between generations waits for the book (never sends doc {})', async () => {
    const { y } = await linked(SALT());
    edit(y, 'Edited');
    const live = cloudUi.ydoc;
    cloudUi.ydoc = () => null; // stale: the next generation not shown yet
    await tick(2900);
    const sent = writes().filter((w) => w.method === 'PUT');
    expect(sent.map((w) => JSON.parse(w.body!).doc).filter((d: Rec) => !Array.isArray(d.sections))).toEqual([]);
    cloudUi.ydoc = live;
    for (let i = 0; i < 40 && !writes().some((w) => w.method === 'PUT'); i++) await tick(100);
    const put = writes().find((w) => w.method === 'PUT')!;
    expect(Array.isArray(JSON.parse(put.body!).doc.sections)).toBe(true);
  }, 30_000);

  it('C3: an edit while signed out marks the stored link as having writing the shelf has not seen', async () => {
    const { y } = await linked(SALT());
    await cm.api.cloudSignOut();
    expect(storedLink(idOf(SALT()))).toBe(null); // 1.0: signed out, the link record is cleared
    // a book whose link this device stored, opened signed out (as after a reload): its link carried, then an edit
    cloudReset();
    resetCloudFacts();
    const all = { [idOf(SALT())]: { savedAt: '', link: { userId: 'u', linkedId: 'm1', linkState: 'linked', baseUpdatedAt: null, baseRevision: 3, shelfDirty: false } } };
    localStorage.setItem(LINKS_KEY, JSON.stringify(all));
    const y2 = desk(SALT());
    void y;
    edit(y2, 'Signed-out edit');
    await tick(300);
    expect(storedLink(idOf(SALT()))!.shelfDirty).toBe(true);
  }, 30_000);
});

describe('Agora 0B (R5 / R15 / R22): the save goes through the store export and waits for what has not arrived', () => {
  /** Another tab adds a chapter: this desk receives the spine's update and not (yet) the chapter's body doc. */
  function chapterOnItsWay(y: Y.Doc): { key: string; body: Y.Doc } {
    const other = new Y.Doc();
    Y.applyUpdate(other, Y.encodeStateAsUpdate(y));
    const sent: Uint8Array[] = [];
    other.on('update', (u: Uint8Array) => sent.push(u));
    const [key] = insertSectionsAt(other, sectionKeys(other).length, [{ id: 'sR22', kind: 'body', type: 'chapter', title: 'On Its Way', content: 'The chapter typed in the other tab.' }]);
    expect(sent).toHaveLength(1); // the spine's update alone (the body is its own doc)
    Y.applyUpdate(y, sent[0]!, 'another tab');
    return { key: key!, body: bodyDoc(other, key!)! };
  }
  const puts = () => writes().filter((w) => w.method === 'PUT').map((w) => JSON.parse(w.body!).doc as Rec);

  it("R5 / R22: a save while a chapter's text has not arrived waits (no PUT, never an empty chapter), then sends it whole", async () => {
    const { y } = await linked(SALT());
    const { key, body } = chapterOnItsWay(y);
    edit(y, 'Edited while a chapter is on its way');
    await tick(2900);
    expect(puts()).toEqual([]);
    // the text arrives (the relay attaches its body doc): the waiting save goes, with the chapter's text
    const arrived = new Y.Doc();
    Y.applyUpdate(arrived, Y.encodeStateAsUpdate(body));
    attachBody(y, key, arrived);
    for (let i = 0; i < 40 && !puts().length; i++) await tick(100);
    const sent = puts();
    expect(sent.length).toBeGreaterThan(0);
    const sec = (sent[0]!.sections as Rec[]).find((s) => s.id === 'sR22')!;
    expect(sec.content).toBe('The chapter typed in the other tab.');
    expect((sent[0]!.meta as Rec).title).toBe('Edited while a chapter is on its way');
  }, 30_000);

  it("R35b: while a chapter is on its way, 1.0's compares get a display serialization (never a throw), a jump to that chapter and a beta link wait with the reason", async () => {
    const { y } = await linked(SALT());
    chapterOnItsWay(y);
    // the compares (409 answer, reconnect, sign-in reconcile) read this: that chapter pending, no content — never uploaded
    const ser = deskSerialize();
    const sec = (ser.sections as Rec[]).find((s) => s.id === 'sR22')!;
    // 1.0's serialize normalizes the pending section (its pending mark is not a book field): its text is not there, so it
    // is never the shelf's copy — and it is never sent (the save waits first; no PUT below)
    expect(sec).toBeTruthy();
    expect(String(sec.content ?? '')).not.toContain('typed in the other tab');
    const why = t('next.notArrivedWait', { what: 'On Its Way' });
    // a comment's jump to it: said, nothing opened
    await betaJumpInStudio({ sectionId: 'sR22', quote: 'typed' });
    expect(toasts).toContain(why);
    // a beta link (it is the shelf's copy, brought up to the desk): refused at the click, before 1.0's handler
    toasts.length = 0;
    const btn = document.createElement('button');
    btn.setAttribute('data-beta', 'create');
    let reached = false;
    document.body.appendChild(btn);
    document.body.addEventListener('click', () => (reached = true));
    btn.click();
    expect(reached).toBe(false);
    expect(toasts).toContain(why);
    expect(puts()).toEqual([]);
  }, 30_000);

  it('R38: a 409 that comes back while a chapter is on its way raises no conflict notice; once it has arrived, 1.0 compares as before', async () => {
    const { y, id } = await linked(SALT());
    // the shelf moves on elsewhere (another device's save): this desk's next save meets a 409
    const r0 = await net.fetch('/api/manuscripts/' + id, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'If-Match': '"' + cloudFacts.baseRevision + '"' }, body: JSON.stringify({ title: 'Elsewhere', doc: READS() }) });
    expect(r0.status).toBe(200);
    // the chapter reaches this tab spine-first WHILE the save's PUT is in flight (after saveMustWait let it go)
    let onItsWay: { key: string; body: Y.Doc } | null = null;
    const inner = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (!onItsWay && init?.method === 'PUT') onItsWay = chapterOnItsWay(y);
      return inner(input, init);
    }) as typeof fetch;
    edit(y, 'Edited before the chapter came');
    for (let i = 0; i < 60 && !onItsWay; i++) await tick(100);
    expect(onItsWay).not.toBe(null);
    await tick(1500);
    // the 409's answer is held: 1.0 has not compared the shelf's copy with a desk missing a chapter's text
    expect(cloudFacts.conflict).toBe(null);
    expect(document.getElementById('modalConflict')!.classList.contains('open')).toBe(false);
    // the text arrives: the answer is handed on, 1.0 compares the whole book — the shelf really moved: its notice
    const arrived = new Y.Doc();
    Y.applyUpdate(arrived, Y.encodeStateAsUpdate(onItsWay!.body));
    attachBody(y, onItsWay!.key, arrived);
    for (let i = 0; i < 40 && !cloudFacts.conflict; i++) await tick(100);
    expect(cloudFacts.conflict).not.toBe(null);
  }, 30_000);

  /** Run `fn` with the chapter put on its way at the first request `when` matches (after saveMustWait let it go). */
  function arrivalAt(y: Y.Doc, when: (init?: RequestInit) => boolean): { got: () => { key: string; body: Y.Doc } | null } {
    let onItsWay: { key: string; body: Y.Doc } | null = null;
    const inner = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (!onItsWay && when(init)) onItsWay = chapterOnItsWay(y);
      return inner(input, init);
    }) as typeof fetch;
    return { got: () => onItsWay };
  }
  const arrive = (y: Y.Doc, w: { key: string; body: Y.Doc }) => {
    const d = new Y.Doc();
    Y.applyUpdate(d, Y.encodeStateAsUpdate(w.body));
    attachBody(y, w.key, d);
  };

  /* R42: the wait is the comparison's, never the network answer's */

  it("R42: the desk book's own shelf copy is delivered at once while a chapter is on its way (opening it waits for nothing)", async () => {
    const { y, id } = await linked(SALT());
    chapterOnItsWay(y);
    const t0 = Date.now();
    const r = (await cm.api.shelfGetBook(id, true)) as { manuscript?: { id: string; doc?: Rec } } | null;
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(r?.manuscript?.id).toBe(id);
    expect(toasts).not.toContain(t('next.compareWaits', { what: 'On Its Way' }));
  }, 30_000);

  it('R42: a reconnect whose shelf revision matches compares nothing and waits for nothing', async () => {
    const { y, id } = await linked(SALT());
    expect(cloudFacts.baseUpdatedAt).toBeTruthy();
    chapterOnItsWay(y);
    cm.vars.cloudDirty = true; // writing the shelf has not seen (the flush's precondition)
    net.requests.length = 0;
    const t0 = Date.now();
    await cm.api.cloudReconnectFlush();
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(net.requests.some((q) => q.method === 'GET' && q.path === '/api/manuscripts/' + id)).toBe(true);
    expect(cloudFacts.conflict).toBe(null);
    expect(puts()).toEqual([]); // its save waits for the chapter (saveMustWait), as every save does
    await tick(COMPARE_WAIT_SAY_MS + 600);
    expect(toasts).not.toContain(t('next.compareWaits', { what: 'On Its Way' })); // no comparison was waiting
  }, 30_000);

  it('R42: a sign-in while a chapter is on its way loads the shelf list at once; its comparison waits, then runs on the whole book', async () => {
    const { id } = await linked(SALT());
    const user = cloudFacts.user;
    // the shelf moves on elsewhere, and this device's copy has writing the shelf has not seen: the reconcile compares
    const r0 = await net.fetch('/api/manuscripts/' + id, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'If-Match': '"' + cloudFacts.baseRevision + '"' }, body: JSON.stringify({ title: 'Elsewhere', doc: READS() }) });
    expect(r0.status).toBe(200);
    const all = JSON.parse(localStorage.getItem(LINKS_KEY)!) as Record<string, { link: Rec }>;
    all[idOf(SALT())]!.link.shelfDirty = true;
    // a fresh page signed out, this device's link stored beside the book; the writer signs in
    cloudReset();
    resetCloudFacts();
    localStorage.setItem(LINKS_KEY, JSON.stringify(all));
    const y = desk(SALT());
    const w = chapterOnItsWay(y);
    cloudFacts.available = true;
    cloudFacts.user = user;
    net.requests.length = 0;
    const t0 = Date.now();
    await cm.api.cloudAfterSignIn();
    expect(Date.now() - t0).toBeLessThan(3000);
    expect(net.requests.some((q) => q.method === 'GET' && q.path === '/api/manuscripts')).toBe(true); // the shelf list
    // the comparison waits: no notice from a desk that only lacks a chapter on its way
    expect(cloudFacts.conflict).toBe(null);
    expect(document.getElementById('modalConflict')!.classList.contains('open')).toBe(false);
    // the chapter arrives: 1.0 compares the whole book — the shelf really moved: its notice
    arrive(y, w);
    for (let i = 0; i < 40 && !cloudFacts.conflict; i++) await tick(100);
    expect(cloudFacts.conflict).not.toBe(null);
    expect(document.getElementById('modalConflict')!.classList.contains('open')).toBe(true);
  }, 30_000);

  /** The shelf copy becomes exactly what this desk will be once the chapter on its way arrives: the book, the edit and
   *  the chapter (saved from another of the writer's sessions); this desk's revision note is behind. Its new revision. */
  async function shelfHoldsWhole(id: string, title: string): Promise<number> {
    const yW = new Y.Doc();
    importBook(SALT(), yW);
    insertSectionsAt(yW, sectionKeys(yW).length, [{ id: 'sR22', kind: 'body', type: 'chapter', title: 'On Its Way', content: 'The chapter typed in the other tab.' }]);
    edit(yW, title);
    const live = cloudUi.ydoc;
    cloudUi.ydoc = () => yW;
    const whole = deskSerialize();
    cloudUi.ydoc = live;
    const r0 = await net.fetch('/api/manuscripts/' + id, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'If-Match': '"' + cloudFacts.baseRevision + '"' }, body: JSON.stringify({ title, doc: whole }) });
    expect(r0.status).toBe(200);
    return ((await r0.json()) as { manuscript: { revision: number } }).manuscript.revision;
  }

  it('R45: the shelf module\'s sections of the desk are read again once a chapter arrives (a body attached with its text moves no version)', async () => {
    const { y } = await linked(SALT());
    const w = chapterOnItsWay(y);
    const secs = () => (cm.getState() as { sections: Rec[] }).sections;
    const mine = () => secs().find((s) => s.id === 'sR22');
    expect(mine()).toBeTruthy(); // listed while it is on its way (a display read), its text not there
    expect(String(mine()!.content ?? '')).not.toContain('typed in the other tab');
    arrive(y, w);
    expect(mine()!.content).toBe('The chapter typed in the other tab.');
  }, 30_000);

  it('R46: a 428 met while a chapter is on its way waits like a 409, and is then raised as 1.0 raises it (never agreed, even when the copies are the same)', async () => {
    const { y, id } = await linked(SALT());
    const TITLE = 'Edited, the shelf already has it';
    await shelfHoldsWhole(id, TITLE);
    cloudFacts.baseRevision = null; // this device holds no base revision: its PUT goes without If-Match → 428
    const a = arrivalAt(y, (init) => init?.method === 'PUT');
    edit(y, TITLE);
    for (let i = 0; i < 60 && !a.got(); i++) await tick(100);
    expect(a.got()).not.toBe(null);
    await tick(1000);
    // the desk's own save (the last PUT: the shelf copy's set-up above went through the same browser, with If-Match)
    const put = writes().filter((w) => w.method === 'PUT' && w.path === '/api/manuscripts/' + id).at(-1)!;
    expect(put.headers['if-match']).toBeUndefined();
    expect(((cm.api.shelfPics as Rec).stats as Rec).status).toBe(428);
    expect(cloudFacts.conflict).toBe(null); // it waits for the chapter, as every comparison does
    expect(document.getElementById('modalConflict')!.classList.contains('open')).toBe(false);
    arrive(y, a.got()!);
    for (let i = 0; i < 40 && !cloudFacts.conflict; i++) await tick(100);
    // the whole desk equals the shelf copy, and still: 1.0 never agrees on a 428 — its notice
    expect(cloudFacts.conflict).not.toBe(null);
    expect(document.getElementById('modalConflict')!.classList.contains('open')).toBe(true);
    expect(cloudFacts.baseRevision).toBe(null);
  }, 30_000);

  it('R42: a 409 met while a chapter is on its way: no notice; once the chapter is here, the WHOLE book is compared (the shelf holds exactly it: agreed)', async () => {
    const { y, id } = await linked(SALT());
    const TITLE = 'Edited, the shelf already has it';
    const shelfRev = await shelfHoldsWhole(id, TITLE);
    // the chapter reaches this tab spine-first while this desk's save of the same edit is in flight: the 409 answer
    const a = arrivalAt(y, (init) => init?.method === 'PUT');
    edit(y, TITLE);
    for (let i = 0; i < 60 && !a.got(); i++) await tick(100);
    expect(a.got()).not.toBe(null);
    await tick(1000);
    expect(cloudFacts.conflict).toBe(null); // compared with the desk missing the chapter, it would be "not the same"
    expect(document.getElementById('modalConflict')!.classList.contains('open')).toBe(false);
    expect(cloudFacts.baseRevision).not.toBe(shelfRev); // nothing agreed on a partial desk either
    arrive(y, a.got()!);
    for (let i = 0; i < 40 && cloudFacts.baseRevision !== shelfRev; i++) await tick(100);
    expect(cloudFacts.baseRevision).toBe(shelfRev);
    expect(cloudFacts.conflict).toBe(null);
    expect(cloudSeam.dirty).toBe(false);
    expect(cloudFacts.syncStatus).toBe('saved');
  }, 30_000);

  it("R40: a save's 200 during the arrival window passes at once (the revision taken), and the next save is no 409", async () => {
    const { y } = await linked(SALT());
    const rev0 = cloudFacts.baseRevision as number;
    const a = arrivalAt(y, (init) => init?.method === 'PUT');
    edit(y, 'Edited, the chapter coming during the save');
    for (let i = 0; i < 60 && cloudFacts.baseRevision === rev0; i++) await tick(100);
    expect(a.got()).not.toBe(null); // the window was open while the answer came
    expect(cloudFacts.baseRevision).toBe(rev0 + 1);
    arrive(y, a.got()!);
    edit(y, 'Edited again, the chapter here');
    for (let i = 0; i < 60 && (cloudFacts.baseRevision as number) < rev0 + 2; i++) await tick(100);
    expect(cloudFacts.baseRevision).toBe(rev0 + 2);
    expect(cloudFacts.conflict).toBe(null);
  }, 30_000);

  it("R40: the first save's 201 during the arrival window passes at once: its shelf id is kept, the next save is a PUT to it (no second copy)", async () => {
    desk(SALT());
    await bootCloud();
    await signUp();
    const y = cloudUi.ydoc()!;
    const a = arrivalAt(y, (init) => init?.method === 'POST');
    await cm.api.cloudBringBook();
    expect(a.got()).not.toBe(null);
    expect(cloudFacts.linkState).toBe('linked');
    const id = cloudFacts.linkedId!;
    expect(id).toBeTruthy();
    arrive(y, a.got()!);
    edit(y, 'After the first save');
    for (let i = 0; i < 60 && !writes().some((w) => w.method === 'PUT'); i++) await tick(100);
    expect(writes().filter((w) => w.method === 'POST' && w.path === '/api/manuscripts').length).toBe(1);
    expect(writes().filter((w) => w.method === 'PUT').map((w) => w.path)).toEqual(['/api/manuscripts/' + id]);
  }, 30_000);

  it('R40: the shelf list and opening another shelf book are never held during the arrival window', async () => {
    const { y } = await linked(SALT());
    const other = await postBook(READS());
    chapterOnItsWay(y);
    const t0 = Date.now();
    await cm.api.cloudLoadShelf();
    expect(Date.now() - t0).toBeLessThan(2000);
    expect((cloudFacts.shelf as Rec[]).some((m) => m.id === other)).toBe(true);
    const keepConfirm = cloudUi.confirm;
    cloudUi.confirm = async () => true; // 1.0's shelf guard asks first (the desk holds writing not on the shelf): replace
    const t1 = Date.now();
    try {
      await cm.api.cloudOpenBook(other);
    } finally {
      cloudUi.confirm = keepConfirm;
    }
    expect(Date.now() - t1).toBeLessThan(3000);
    for (let i = 0; i < 30 && !replaces.length; i++) await tick(100); // (applyBookDoc's new generation opens async)
    expect(replaces.length).toBe(1); // the other book arrived on the desk
    expect(((replaces[0]!.meta as Rec).bookId)).toBe(idOf(READS()));
  }, 30_000);

  it('R40 / R42: a chapter that never arrives: the 409 is never compared — a quiet note says the comparison waits, no conflict notice', async () => {
    const { y, id } = await linked(SALT());
    const r0 = await net.fetch('/api/manuscripts/' + id, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'If-Match': '"' + cloudFacts.baseRevision + '"' }, body: JSON.stringify({ title: 'Elsewhere', doc: READS() }) });
    expect(r0.status).toBe(200);
    const a = arrivalAt(y, (init) => init?.method === 'PUT');
    edit(y, 'Edited before the chapter came');
    for (let i = 0; i < 60 && !a.got(); i++) await tick(100);
    expect(a.got()).not.toBe(null);
    await tick(COMPARE_WAIT_SAY_MS + 1200);
    expect(toasts).toContain(t('next.compareWaits', { what: 'On Its Way' }));
    expect(cloudFacts.conflict).toBe(null);
    expect(document.getElementById('modalConflict')!.classList.contains('open')).toBe(false);
  }, 30_000);

  it("R15: a save while a held picture's bytes are missing waits (never a name-only picture), then goes once they are back", async () => {
    const { y } = await linked(SALT());
    const data = 'iVBORw0KGgo'.repeat(200); // canonical base64 over PIC_MIN: kept in the picture store
    const blobs = y.getMap<unknown>(BLOBS);
    const had = new Set(blobs.keys());
    setMetaValue(y, 'images', [...((getMetaValue(y, 'images') as Rec[]) ?? []), { id: 'pR15', name: 'Harbour at dawn', mediaType: 'image/png', data }]);
    await tick(2900); // that change's own save
    const added = [...blobs.keys()].filter((k) => !had.has(k));
    expect(added).toHaveLength(1); // the picture's bytes, under their sha-256
    const sha = added[0]!;
    const held = blobs.get(sha);
    net.requests.length = 0;
    // a collect's delete that reached this tab before the name it did not see: the bytes are gone, the name stays
    blobs.delete(sha);
    edit(y, 'Edited while a picture is missing');
    await tick(2900);
    expect(puts()).toEqual([]);
    // the repair brings the bytes back: the waiting save goes
    blobs.set(sha, held);
    for (let i = 0; i < 40 && !puts().length; i++) await tick(100);
    expect(puts().length).toBeGreaterThan(0);
    expect((puts()[0]!.meta as Rec).title).toBe('Edited while a picture is missing');
  }, 30_000);
});

describe('Important', () => {
  it('I1: after signing out on one book, another book opened keeps the link this device stored for it', async () => {
    await linked(SALT());
    await cm.api.cloudSignOut();
    const r = READS();
    const all = JSON.parse(localStorage.getItem(LINKS_KEY) || '{}');
    all[idOf(r)] = { savedAt: '', link: { userId: 'u', linkedId: 'm2', linkState: 'linked', baseUpdatedAt: null, baseRevision: 2, shelfDirty: false } };
    localStorage.setItem(LINKS_KEY, JSON.stringify(all));
    desk(r);
    await tick(300);
    expect(storedLink(idOf(r))).toMatchObject({ linkedId: 'm2', baseRevision: 2 });
  }, 30_000);

  it('I2: writing on one book signed out does not mark another book dirty', async () => {
    const r = READS();
    localStorage.setItem(LINKS_KEY, JSON.stringify({ [idOf(r)]: { savedAt: '', link: { userId: 'u', linkedId: 'm2', linkState: 'linked', baseUpdatedAt: null, baseRevision: 2, shelfDirty: false } } }));
    const y = desk(SALT());
    await bootCloud();
    edit(y, 'Salt edited');
    expect(cloudFacts.sessionEdited).toBe(true);
    desk(r);
    await tick(300);
    expect(cloudFacts.sessionEdited).toBe(false);
    expect(storedLink(idOf(r))!.shelfDirty).toBe(false);
  }, 30_000);

  it('I3: a POST in flight when the desk changes to another unlinked book never links the new book to it', async () => {
    const y = desk(SALT());
    await bootCloud();
    await signUp();
    const slow = net.fetch;
    globalThis.fetch = (async (u: RequestInfo | URL, init?: RequestInit) => {
      if (String(u) === '/api/manuscripts' && init?.method === 'POST') await tick(400);
      return slow(u, init);
    }) as typeof fetch;
    void y;
    const bring = cm.api.cloudBringBook();
    await tick(50);
    desk(READS()); // another unlinked book arrives while the POST is in flight
    await bring;
    await tick(200);
    expect(cloudFacts.linkedId).toBe(null);
    expect(storedLink(idOf(READS()))?.linkedId ?? null).toBe(null);
  }, 30_000);

  it('I4: opening from the shelf a book another tab of this device is writing is refused with 1.0\'s words', async () => {
    const { id } = await linked(SALT());
    const r = READS();
    const other = await postBook(r);
    otherTabHolds(idOf(r));
    await cm.api.cloudOpenBook(other);
    await tick(300);
    expect(replaces).toEqual([]);
    expect(toasts).toContain(t('toast.bookOpenFail'));
    expect(cloudFacts.linkedId).toBe(id);
  }, 30_000);

  it('I5: a follower tab never saves; a sign-in in another tab reaches this one', async () => {
    const y = desk(SALT());
    await bootCloud();
    otherTabHolds(idOf(SALT()));
    deskChanged(null);
    deskChanged(y);
    await tick(20);
    expect(cloudSeam.leader()).toBe(false);
    // signed in from the other tab: this one hears of it and asks who is signed in
    const r = await net.fetch('/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: `tab-${Date.now()}@example.test`, password: 'correct horse battery' }) });
    expect(r.status).toBe(201);
    const ch = new BroadcastChannel('beuk-next-shelf-auth');
    ch.postMessage({ auth: 'in' });
    ch.close();
    for (let i = 0; i < 30 && !cloudFacts.user; i++) await tick(50);
    expect(cloudFacts.user).not.toBe(null);
    // a save asked for in this (follower) tab waits for the writer's lock
    cm.vars.cloudDirty = true;
    await cm.api.cloudSaveRun();
    expect(writes()).toEqual([]);
    otherTabLeaves(idOf(SALT()));
    for (let i = 0; i < 40 && !writes().length; i++) await tick(100);
    expect(writes().map((w) => w.method)).toEqual(['POST']);
  }, 30_000);

  it('I6: a link write still in its 120 ms pause is written as the page goes', async () => {
    await linked(SALT());
    localStorage.removeItem(LINKS_KEY);
    cm.api.setSyncStatus('saved'); // 1.0's localNoteLinkChanged: written after its pause
    window.dispatchEvent(new Event('pagehide'));
    expect(storedLink(idOf(SALT()))).not.toBe(null);
  }, 30_000);
});

describe('Minor', () => {
  it('M1: a conflict snapshot whose arrival was refused never leads the next book that arrives', async () => {
    const { id } = await linked(SALT());
    cloudFacts.conflict = { doc: { formatVersion: 999, meta: {}, sections: [] }, updatedAt: null, revision: null };
    cm.api.resolveConflict('shelf');
    await tick(50);
    const other = await postBook(READS());
    cloudFacts.linkedId = id;
    cm.vars.cloudDirty = false;
    await cm.api.cloudOpenBook(other);
    await tick(100);
    const arrived = replaces.at(-1)!;
    expect(JSON.stringify(arrived.history ?? [])).not.toContain(t('offline.snapshotLocalName'));
  }, 30_000);

  it('M2: signed in, a book reaching an empty desk takes the link this device stored for it', async () => {
    await linked(SALT());
    const r = READS();
    const all = JSON.parse(localStorage.getItem(LINKS_KEY) || '{}');
    all[idOf(r)] = { savedAt: '', link: { userId: (cloudFacts.user as Rec).id, linkedId: 'm9', linkState: 'linked', baseUpdatedAt: null, baseRevision: 4, shelfDirty: false } };
    localStorage.setItem(LINKS_KEY, JSON.stringify(all));
    deskChanged(null);
    desk(r);
    await tick(50);
    expect(cloudFacts.linkedId).toBe('m9');
  }, 30_000);

  it('M3: a follower that moves to another book leaves no lock request waiting', async () => {
    desk(SALT());
    otherTabHolds(idOf(SALT()));
    deskChanged(null);
    desk(SALT());
    await tick(20);
    expect(locks.queue.length).toBe(1);
    desk(READS());
    await tick(20);
    expect(locks.queue.filter((q) => q.name === 'beuk-next-shelf-' + idOf(SALT())).length).toBe(0);
  });

  it('M4: cloudReset drops a link write still waiting', async () => {
    await linked(SALT());
    localStorage.removeItem(LINKS_KEY);
    cm.api.setSyncStatus('saved');
    cloudReset();
    await tick(200);
    expect(localStorage.getItem(LINKS_KEY)).toBe(null);
  }, 30_000);

  it('M5 (1.0 fix): a successful sign-in clears the password field', async () => {
    desk(SALT());
    await bootCloud();
    cloudUi.confirm = async () => false;
    cm.api.openAuth();
    /* openAuth focuses the e-mail field 60 ms later (a timer): wait for it, so the timer runs while this test's page
       exists. Ended sooner, the file could tear the page down first and the timer threw "document is not defined". */
    for (let i = 0; i < 50 && document.activeElement?.id !== 'authEmail'; i++) await tick(10);
    expect(document.activeElement?.id).toBe('authEmail');
    cm.api.setAuthMode('register');
    (document.getElementById('authEmail') as HTMLInputElement).value = `m5-${Date.now()}@example.test`;
    (document.getElementById('authPassword') as HTMLInputElement).value = 'correct horse battery';
    await cm.api.cloudAuthSubmit();
    expect(cloudFacts.user).not.toBe(null);
    expect((document.getElementById('authPassword') as HTMLInputElement).value).toBe('');
  }, 30_000);
});
