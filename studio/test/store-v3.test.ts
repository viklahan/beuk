import 'fake-indexeddb/auto';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { IndexeddbPersistence } from 'y-indexeddb';
import { yUndoPluginKey } from '@tiptap/y-tiptap';
import {
  BLOBS, BLOB_MARKS, BLOB_ORIGIN, BODY_MADE, BookExportError, META, applyBookState, bodyDoc, encodeBookState, exportBook, bodyEntries, bodyFragment, insertSectionsAt, isBodyKnown, removeSection,
  sectionHasBody, sectionKeys, setMetaValue, shaOfData,
} from '@book/editor/index.js';
import {
  BLOB_GC_MS, BookNotArrivedError, REGISTRY_KEY_V3, bodyDbName, dbNameFor, forgetBook, importToDevice, listGenerations, onBookUpdate,
  openStoredBook, parseDbName, readRegistry, sweepOrphanBodies, type OpenBook,
} from '../src/book/store';
import { incomingUpdate, planRescue } from '../src/editor/rescueCore';
import { createChapterEditor } from '../src/editor/createEditor';
import { stubLayout } from './caret-pair';
import { fixtures } from './fixtures';

/* Agora Part 0B, Task 5: the device store for model v3 books. A generation is a spine Y.Doc plus one Y.Doc per chapter
   body, each in its own y-indexeddb database (`…+3`, `…+3~<key>`); the tabs of one generation share one
   BroadcastChannel whose messages name the doc they carry ({d, u}, {d, sv}). Node's BroadcastChannel and
   fake-indexeddb stand in for the browser's. */

type Rec = Record<string, unknown>;
const BOOK_ID = 'urn:uuid:5e5e5e5e-1111-4222-8333-444444444444';
const START = 'Opening line above.\n\nThe brown fox jumps over the dog.';
/** A small book: two chapters (the first with two paragraphs), and whatever `extra` adds. */
const book = (extra: Rec = {}, id = BOOK_ID): Rec => ({
  meta: { title: 'Two Tabs', bookId: id },
  sections: [
    { id: 'c1', type: 'chapter', title: 'One', content: START },
    { id: 'c2', type: 'chapter', title: 'Two', content: 'Second chapter text.' },
  ],
  ...extra,
});
/** Random-looking canonical base64 of n bytes (a picture the store names: ≥ 1,024 characters). */
function payload(n: number, seed: number): string {
  const b = new Uint8Array(n);
  let x = (seed * 2654435761) >>> 0;
  for (let i = 0; i < n; i++) {
    x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0;
    b[i] = x & 255;
  }
  return btoa(String.fromCharCode(...b));
}

const open: OpenBook[] = [];
const channels: BroadcastChannel[] = [];
const track = (b: OpenBook | null): OpenBook => {
  if (!b) throw new Error('expected a book');
  open.push(b);
  return b;
};
/** A bare channel on a generation: what another tab sends, byte for byte. */
const rawChannel = (b: OpenBook): BroadcastChannel => {
  const ch = new BroadcastChannel(dbNameFor(b.id, b.epoch));
  channels.push(ch);
  return ch;
};
afterEach(async () => {
  for (const ch of channels.splice(0)) ch.close();
  for (const b of open.splice(0)) await b.close();
  localStorage.clear();
  for (const d of await indexedDB.databases()) {
    if (!d.name) continue;
    await new Promise<void>((res) => {
      const r = indexedDB.deleteDatabase(d.name!);
      r.onsuccess = r.onerror = r.onblocked = () => res();
    });
  }
});

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** Wait until `ok()` holds (BroadcastChannel delivery, IndexedDB writes); fails after 4 s. */
async function until(ok: () => boolean, what = 'the condition'): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (ok()) return;
    await sleep(10);
  }
  throw new Error(`timed out waiting for ${what}`);
}
const names = async (): Promise<string[]> => (await indexedDB.databases()).map((d) => d.name!).filter(Boolean).sort();
const bodyKeys = (b: OpenBook): string[] => sectionKeys(b.ydoc).filter((k) => sectionHasBody(b.ydoc, k));
const sectionsOf = (e: Rec) => e.sections as Rec[];
/** Replace the text of chapter `i` (a transaction on its body doc). */
function put(b: OpenBook, i: number, text: string): void {
  const k = sectionKeys(b.ydoc)[i]!;
  const frag = bodyFragment(b.ydoc, k)!;
  frag.doc!.transact(() => {
    frag.delete(0, frag.length);
    frag.insert(0, [paragraph(text)]);
  });
}
const paragraph = (s: string): Y.XmlElement => {
  const el = new Y.XmlElement('paragraph');
  const t = new Y.XmlText();
  t.insert(0, s);
  el.insert(0, [t]);
  return el;
};
/** The XmlText of paragraph `p` of the body under `key`. */
const textOfParagraph = (b: OpenBook, key: string, p: number): Y.XmlText => (bodyFragment(b.ydoc, key)!.get(p) as Y.XmlElement).get(0) as Y.XmlText;
/** How many updates y-indexeddb holds in one database. */
async function storedCount(name: string): Promise<number> {
  const db = await new Promise<IDBDatabase>((res, rej) => {
    const r = indexedDB.open(name);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  const n = await new Promise<number>((res, rej) => {
    const r = db.transaction('updates', 'readonly').objectStore('updates').count();
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  db.close();
  return n;
}
/** A writer outside every OpenBook, holding a copy of `b`'s spine (its updates are what another tab would send). */
function writerFrom(b: OpenBook): Y.Doc {
  const w = new Y.Doc();
  Y.applyUpdate(w, Y.encodeStateAsUpdate(b.ydoc));
  return w;
}

describe('the v3 device store', () => {
  it('import → close → reopen: exportBook is identical, every body loaded and known', async () => {
    const all = [book(), ...fixtures('real').slice(0, 4).map((f) => f.book)];
    for (const doc of all) {
      const a = await importToDevice(doc);
      const id = a.id, epoch = a.epoch;
      const first = JSON.stringify(a.export());
      const withBody = bodyKeys(a);
      expect(withBody.length, 'the book has chapter texts').toBeGreaterThan(0);
      await a.close();
      // one database for the spine, one per chapter body
      const mine = (await names()).filter((n) => parseDbName(n)?.id === id);
      expect(mine.sort()).toEqual([dbNameFor(id, epoch), ...withBody.map((k) => bodyDbName(id, epoch, k))].sort());
      const b = track(await openStoredBook(id));
      expect(b.epoch).toBe(epoch);
      expect(b.missingBodies()).toEqual([]);
      await b.bodiesReady;
      expect(bodyKeys(b)).toEqual(withBody);
      expect(bodyEntries(b.ydoc).map(([k]) => k).sort()).toEqual([...withBody].sort());
      for (const k of withBody) expect(isBodyKnown(bodyDoc(b.ydoc, k)!), k).toBe(true);
      expect(JSON.stringify(b.export())).toBe(first);
      await open.pop()!.close();
    }
  }, 120_000);

  it('two OpenBooks on one generation: a chapter typed in one appears in the other; a setting changed in each: both', async () => {
    const a = track(await importToDevice(book()));
    const b = track(await openStoredBook(a.id));
    expect(b.epoch).toBe(a.epoch);
    put(a, 0, 'Typed in tab A.');
    put(b, 1, 'Typed in tab B.');
    setMetaValue(a.ydoc, 'printTrim', '5x8');
    setMetaValue(b.ydoc, 'goals', { daily: 750 });
    const both = (e: Rec) => [sectionsOf(e)[0]!.content, sectionsOf(e)[1]!.content, e.printTrim, e.goals];
    const want = ['Typed in tab A.', 'Typed in tab B.', '5x8', { daily: 750 }];
    await until(() => JSON.stringify(both(a.export())) === JSON.stringify(want) && JSON.stringify(both(b.export())) === JSON.stringify(want), 'both edits in both tabs');
    expect(JSON.stringify(a.export())).toBe(JSON.stringify(b.export()));
    // the device holds both: a third open sees them
    await sleep(100);
    const c = track(await openStoredBook(a.id));
    expect(both(c.export())).toEqual(want);
  });

  it('a body update that arrives before the spine names its section is kept and used when the section arrives', async () => {
    const b = track(await importToDevice(book()));
    const w = writerFrom(b);
    const before = Y.encodeStateVector(w);
    const [k] = insertSectionsAt(w, 1, [{ id: 'fresh', type: 'chapter', title: 'Fresh', content: 'Fresh text.' }]);
    const spineU = Y.encodeStateAsUpdate(w, before);
    const bodyU = Y.encodeStateAsUpdate(bodyDoc(w, k!)!);
    const ch = rawChannel(b);
    ch.postMessage({ d: k, u: bodyU });
    await until(() => !!bodyDoc(b.ydoc, k!), 'the body attached on arrival');
    expect(isBodyKnown(bodyDoc(b.ydoc, k!)!)).toBe(true);
    expect(sectionKeys(b.ydoc)).not.toContain(k);
    expect(sectionsOf(b.export())).toHaveLength(2);
    ch.postMessage({ d: '', u: spineU });
    await until(() => sectionKeys(b.ydoc).includes(k!), 'the section');
    expect(b.missingBodies()).toEqual([]);
    const e = b.export();
    expect(sectionsOf(e).map((s) => s.id)).toEqual(['c1', 'fresh', 'c2']);
    expect(sectionsOf(e)[1]!.content).toBe('Fresh text.');
    // kept on the device too: a reopen has it
    await sleep(100);
    expect(await names()).toContain(bodyDbName(b.id, b.epoch, k!));
    const id = b.id;
    await open.pop()!.close();
    const again = track(await openStoredBook(id));
    expect(sectionsOf(again.export())[1]!.content).toBe('Fresh text.');
  });

  it('Review Focus 2: export while a body has not arrived throws BookExportError naming the section; nothing is written', async () => {
    const b = track(await importToDevice(book()));
    const w = writerFrom(b);
    const before = Y.encodeStateVector(w);
    const [k] = insertSectionsAt(w, 1, [{ id: 'fresh', type: 'chapter', title: 'Fresh', content: 'Fresh text.' }]);
    const ch = rawChannel(b);
    ch.postMessage({ d: '', u: Y.encodeStateAsUpdate(w, before) }); // the spine's update first; the body's not yet
    await until(() => sectionKeys(b.ydoc).includes(k!), 'the section');
    await sleep(100); // the new body's database has loaded (empty) and its hello found no tab holding it
    expect(b.missingBodies()).toEqual([k]);
    const svs = () => [Y.encodeStateVector(b.ydoc), ...bodyEntries(b.ydoc).map(([, d]) => Y.encodeStateVector(d))].map((x) => Array.from(x).join());
    const at = svs();
    const writes: unknown[] = [];
    b.onWrite((e) => writes.push(e));
    let err: unknown = null;
    try {
      b.export();
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(BookExportError);
    expect(err).toBeInstanceOf(BookNotArrivedError);
    const nae = err as BookNotArrivedError;
    expect(nae.sections).toEqual([{ index: 1, key: k, id: 'fresh', title: 'Fresh' }]);
    expect(nae.pictures).toEqual([]);
    expect(nae.message).toBe('this book cannot be exported: sections[1] (id "fresh", "Fresh"): its text has not arrived');
    await sleep(50);
    expect(svs(), 'the export wrote nothing into any doc').toEqual(at);
    expect(writes, 'the export wrote nothing to the device').toEqual([]);
    // bodiesReady waits for it; when the body arrives the export is whole
    let ready = false;
    void b.bodiesReady.then(() => (ready = true));
    await sleep(30);
    expect(ready).toBe(false);
    ch.postMessage({ d: k, u: Y.encodeStateAsUpdate(bodyDoc(w, k!)!) });
    await until(() => ready, 'bodiesReady');
    expect(sectionsOf(b.export())[1]!.content).toBe('Fresh text.');
  });

  it("R21 (review P5): another tab's paragraph written into a body that has not arrived here does not make it the chapter's text; the creator's body does", async () => {
    const b = track(await importToDevice(book()));
    const w = writerFrom(b);
    const before = Y.encodeStateVector(w);
    const [k] = insertSectionsAt(w, 1, [{ id: 'fresh', type: 'chapter', title: 'Fresh', content: 'Fresh text.' }]);
    const ch = rawChannel(b);
    ch.postMessage({ d: '', u: Y.encodeStateAsUpdate(w, before) }); // the section, without its body
    await until(() => sectionKeys(b.ydoc).includes(k!), 'the section');
    // a writer whose body k is empty too writes one paragraph into it (no marker: it did not create the body)
    const stray = new Y.Doc();
    stray.getXmlFragment('body').insert(0, [paragraph('x')]);
    ch.postMessage({ d: k, u: Y.encodeStateAsUpdate(stray) });
    await until(() => bodyFragment(b.ydoc, k!)!.length === 1, 'the stray paragraph');
    await sleep(50);
    expect(isBodyKnown(bodyDoc(b.ydoc, k!)!)).toBe(false);
    expect(b.missingBodies()).toEqual([k]);
    expect(() => b.export()).toThrow(BookNotArrivedError);
    let ready = false;
    void b.bodiesReady.then(() => (ready = true));
    await sleep(30);
    expect(ready, 'bodiesReady still waits').toBe(false);
    // the creator's body (its text and its marker, one update) arrives: now it is the chapter
    ch.postMessage({ d: k, u: Y.encodeStateAsUpdate(bodyDoc(w, k!)!) });
    await until(() => ready, 'bodiesReady');
    expect(isBodyKnown(bodyDoc(b.ydoc, k!)!)).toBe(true);
    expect(String(sectionsOf(b.export())[1]!.content)).toContain('Fresh text.');
  });

  it('R21: a real chapter and an empty one both arrive (each holds its marker); a body made by another tab arrives with it; it survives the device and encodeBookState/applyBookState; it is not chapter text', async () => {
    const a = track(await importToDevice(book({ sections: [...(book().sections as Rec[]), { id: 'c3', type: 'chapter', title: 'Empty', content: '' }] })));
    const b = track(await openStoredBook(a.id));
    for (const k of bodyKeys(b)) {
      expect(isBodyKnown(bodyDoc(b.ydoc, k)!), k).toBe(true);
      expect(bodyDoc(b.ydoc, k)!.getMap(BODY_MADE).toJSON(), k).toEqual({ made: true });
    }
    expect(sectionsOf(b.export())[2]!.content).toBe('');
    // a chapter added in tab A reaches tab B with its marker, through the relay
    const [k4] = insertSectionsAt(a.ydoc, 3, [{ id: 'c4', type: 'chapter', title: 'Four', content: 'Added in A.' }]);
    await until(() => sectionKeys(b.ydoc).includes(k4!) && !!bodyDoc(b.ydoc, k4!) && isBodyKnown(bodyDoc(b.ydoc, k4!)!), 'the new chapter in tab B');
    expect(b.missingBodies()).toEqual([]);
    expect(sectionsOf(b.export())[3]!.content).toBe('Added in A.');
    // through the book's state into a fresh spine: still arrived, and the export is the same
    const fresh = new Y.Doc();
    applyBookState(fresh, encodeBookState(b.ydoc));
    for (const k of bodyKeys(b)) expect(isBodyKnown(bodyDoc(fresh, k)!), k).toBe(true);
    expect(JSON.stringify(exportBook(fresh))).toBe(JSON.stringify(b.export()));
    // the marker is not text: the export holds none of it, and the fragment holds only the chapter
    expect(JSON.stringify(b.export())).not.toContain(BODY_MADE);
    expect(bodyFragment(b.ydoc, k4!)!.toString()).toBe('<paragraph post="">Added in A.</paragraph>');
  });

  it("R15: a picture whose bytes were deleted here while it is named (a collect's delete before the namer's repair) refuses the export, naming it; the repair lets it through", async () => {
    const data = payload(3000, 9);
    const sha = shaOfData(data);
    const pic = { id: 'p1', name: 'cover.png', mediaType: 'image/png', data };
    const a = track(await importToDevice(book({ images: [pic] })));
    expect(a.ydoc.getMap(BLOBS).has(sha)).toBe(true);
    const w = writerFrom(a);
    const ch = rawChannel(a);
    // a collect elsewhere: the picture unnamed and its bytes deleted, in one transaction (a.ydoc's guard sees no name)
    let sv = Y.encodeStateVector(w);
    w.transact(() => {
      setMetaValue(w, 'images', []);
      w.getMap(BLOBS).delete(sha);
    });
    ch.postMessage({ d: '', u: Y.encodeStateAsUpdate(w, sv) });
    await until(() => !a.ydoc.getMap(BLOBS).has(sha), 'the delete');
    // then a name arrives without its bytes (a write that names a picture it took to be stored)
    sv = Y.encodeStateVector(w);
    setMetaValue(w, 'images', [{ ...pic, data: 'beuk-pic:' + sha }]);
    ch.postMessage({ d: '', u: Y.encodeStateAsUpdate(w, sv) });
    await until(() => JSON.stringify(a.ydoc.getMap(META).toJSON()).includes('cover.png'), 'the name');
    let err: unknown = null;
    try {
      a.export();
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(BookNotArrivedError);
    expect((err as BookNotArrivedError).pictures).toEqual([{ sha, key: 'images', name: 'cover.png' }]);
    expect((err as BookNotArrivedError).sections).toEqual([]);
    expect((err as Error).message).toBe(`this book cannot be exported: picture "cover.png" in images (beuk-pic:${sha}): its bytes have not arrived`);
    // the namer's repair (keepReferencedBlobs there) brings the bytes back: the export is whole
    sv = Y.encodeStateVector(w);
    w.getMap(BLOBS).set(sha, { mediaType: 'image/png', data });
    ch.postMessage({ d: '', u: Y.encodeStateAsUpdate(w, sv) });
    await until(() => a.ydoc.getMap(BLOBS).has(sha), 'the repair');
    expect((a.export().images as Rec[])[0]!.data).toBe(data);
  });

  it('R13: a collect\'s delete arriving from another tab while this tab still names the picture is repaired here (keepReferencedBlobs on the spine the store opened), and the repair is relayed', async () => {
    const data = payload(3000, 11);
    const sha = shaOfData(data);
    const a = track(await importToDevice(book({ images: [{ id: 'p1', name: 'kept.png', mediaType: 'image/png', data }] })));
    const w = writerFrom(a);
    const ch = rawChannel(a);
    const repairs: unknown[] = [];
    ch.onmessage = (e: MessageEvent) => {
      const m = e.data as { d?: unknown; u?: unknown };
      if (m.d === '' && ArrayBuffer.isView(m.u)) repairs.push(m.u);
    };
    const sv = Y.encodeStateVector(w);
    w.getMap(BLOBS).delete(sha); // the collector did not see the name this tab holds
    ch.postMessage({ d: '', u: Y.encodeStateAsUpdate(w, sv) });
    await until(() => repairs.length > 0, 'the repair on the channel');
    expect(a.ydoc.getMap(BLOBS).has(sha)).toBe(true);
    expect((a.export().images as Rec[])[0]!.data).toBe(data);
  });

  it("a picture whose bytes this device never held (1.0's pictures it could not read: local.picsMissing) is exported by name, as before", async () => {
    const name = 'beuk-pic:' + 'ab'.repeat(32);
    const a = track(await importToDevice(book({ images: [{ id: 'p1', name: 'lost.png', mediaType: 'image/png', data: name }] })));
    expect((a.export().images as Rec[])[0]!.data).toBe(name);
  });

  it('onBookUpdate fires for the spine and for bodies, including one attached after subscribing', async () => {
    const a = track(await importToDevice(book()));
    const seen: [string, Y.Transaction][] = [];
    const off = onBookUpdate(a, (key, tr) => void seen.push([key, tr]));
    const [k1] = bodyKeys(a);
    setMetaValue(a.ydoc, 'printTrim', '5x8');
    textOfParagraph(a, k1!, 0).insert(0, 'x');
    const [k2] = insertSectionsAt(a.ydoc, 2, [{ id: 'c3', type: 'chapter', title: 'Three', content: 'Third.' }]);
    textOfParagraph(a, k2!, 0).insert(0, 'y');
    const keys = seen.map(([k]) => k);
    expect(keys).toContain('');
    expect(keys).toContain(k1);
    expect(keys).toContain(k2);
    expect(keys.filter((k) => k === k2).length, 'the new body: its text written, then the letter').toBeGreaterThanOrEqual(2);
    for (const [k, tr] of seen) {
      expect(tr, k).toBeInstanceOf(Y.Transaction);
      expect(tr.changed.size, k).toBeGreaterThan(0);
      expect(tr.local, k).toBe(true);
    }
    const typed = seen.find(([k, tr]) => k === k1 && tr.doc === bodyDoc(a.ydoc, k1!));
    expect(typed, 'the transaction is the body doc\'s').toBeTruthy();
    off();
    const n = seen.length;
    setMetaValue(a.ydoc, 'printTrim', '6x9');
    textOfParagraph(a, k1!, 0).insert(0, 'z');
    expect(seen.length).toBe(n);
  });

  it('savedAt advances on a write to a body database', async () => {
    const a = track(await importToDevice(book()));
    await sleep(50);
    const [k] = bodyKeys(a);
    const spineName = dbNameFor(a.id, a.epoch), bodyName = bodyDbName(a.id, a.epoch, k!);
    const [spine0, body0] = [await storedCount(spineName), await storedCount(bodyName)];
    const s0 = a.savedAt;
    const writes: unknown[] = [];
    a.onWrite((e) => writes.push(e));
    await sleep(5);
    textOfParagraph(a, k!, 0).insert(0, 'z');
    await until(() => writes.length > 0, 'a device write');
    expect(writes[0]).toBeNull();
    expect(a.savedAt).toBeGreaterThan(s0);
    expect(await storedCount(bodyName), 'the body database took the write').toBe(body0 + 1);
    expect(await storedCount(spineName), 'the spine database did not').toBe(spine0);
  });

  it('forgetBook leaves no beuk-next-book-* database of that book (spine and bodies), with and without databases()', async () => {
    const other = track(await importToDevice(book({}, 'urn:uuid:77777777-1111-4222-8333-444444444444')));
    const otherNames = (await names()).filter((n) => parseDbName(n)?.id === other.id);
    expect(otherNames.length).toBe(3);
    for (const listing of ['with databases()', 'without databases()'] as const) {
      const a = await importToDevice(book());
      const id = a.id;
      expect((await names()).filter((n) => parseDbName(n)?.id === id), listing).toHaveLength(3);
      await a.close();
      const orig = indexedDB.databases;
      if (listing === 'without databases()') (indexedDB as unknown as { databases: unknown }).databases = undefined;
      try {
        await forgetBook(id);
      } finally {
        (indexedDB as unknown as { databases: unknown }).databases = orig;
      }
      await sleep(50);
      expect((await names()).filter((n) => n.startsWith('beuk-next-book-') && parseDbName(n)?.id === id), listing).toEqual([]);
      expect(readRegistry(REGISTRY_KEY_V3).books.map((x) => x.id), listing).not.toContain(id);
      expect((await names()).filter((n) => parseDbName(n)?.id === other.id), listing + ': another book is untouched').toEqual(otherNames);
    }
  });

  it('sweepOrphanBodies deletes a body database whose section is gone and keeps every live one; mid-session it keeps a body whose section was removed in this session (an undo may bring it back), which the next open sweeps', async () => {
    const a = track(await importToDevice(book({ sections: [...(book().sections as Rec[]), { id: 'c3', type: 'chapter', title: 'Three', content: 'Third.' }] })));
    const [k1, k2, k3] = bodyKeys(a);
    const want = JSON.stringify({ ...a.export(), sections: sectionsOf(a.export()).filter((s) => s.id !== 'c2') });
    removeSection(a.ydoc, k2!);
    // a body database no spine names (a body stored for a section this book never got)
    const strayKey = 'Zz9strayKey0';
    const stray = new IndexeddbPersistence(bodyDbName(a.id, a.epoch, strayKey), new Y.Doc());
    await stray.whenSynced;
    await stray.destroy();
    // mid-session (review M1): the stray goes; the body of the section removed in this session stays, attached and stored
    expect(await sweepOrphanBodies(a)).toBe(1);
    await sleep(50);
    const k2Db = bodyDbName(a.id, a.epoch, k2!);
    expect(await names()).toContain(k2Db);
    expect(await names()).not.toContain(bodyDbName(a.id, a.epoch, strayKey));
    expect(bodyDoc(a.ydoc, k2!), 'kept for an undo').toBeTruthy();
    expect(JSON.stringify(a.export())).toBe(want);
    // the live bodies still store: a reopen has the whole book
    textOfParagraph(a, k3!, 0).insert(0, 'Still ');
    await sleep(100);
    const id = a.id, epoch = a.epoch;
    await open.pop()!.close();
    // at the next open the removed section's body is an orphan: swept, and taken off the spine
    const b = track(await openStoredBook(id));
    expect(sectionsOf(b.export()).map((s) => s.content)).toEqual([START, 'Still Third.']);
    expect(await sweepOrphanBodies(b)).toBe(1);
    await sleep(50);
    const mine = (await names()).filter((n) => parseDbName(n)?.id === id);
    expect(mine.sort()).toEqual([dbNameFor(id, epoch), bodyDbName(id, epoch, k1!), bodyDbName(id, epoch, k3!)].sort());
    expect(bodyDoc(b.ydoc, k2!)).toBeUndefined();
    expect(sectionsOf(b.export()).map((s) => s.content)).toEqual([START, 'Still Third.']);
    expect(await sweepOrphanBodies(b)).toBe(0);
  });

  it("an older build's parser (the v2 NAME_RE, copied into the test) matches no v3 database name", async () => {
    const V2_NAME_RE = /^beuk-next-book-(.+)-(e\d{15}[0-9a-f]{6})$/; // store.ts on ae007fa
    const a = track(await importToDevice(book()));
    const mine = (await names()).filter((n) => n.startsWith('beuk-next-book-'));
    expect(mine).toHaveLength(3);
    for (const n of mine) expect(V2_NAME_RE.test(n), n).toBe(false);
    expect(dbNameFor(a.id, a.epoch)).toBe(`beuk-next-book-${a.id}-${a.epoch}+3`);
    const [k] = bodyKeys(a);
    expect(bodyDbName(a.id, a.epoch, k!)).toBe(`beuk-next-book-${a.id}-${a.epoch}+3~${k}`);
    expect(parseDbName(dbNameFor(a.id, a.epoch))).toEqual({ id: a.id, epoch: a.epoch, model: 3, key: null });
    expect(parseDbName(bodyDbName(a.id, a.epoch, k!))).toEqual({ id: a.id, epoch: a.epoch, model: 3, key: k });
    expect(parseDbName(`beuk-next-book-${a.id}-${a.epoch}`)).toEqual({ id: a.id, epoch: a.epoch, model: 2, key: null });
    // spines only, with their model; the v3 registry is the new key (older builds read beuk.next.books.v1)
    expect(await listGenerations()).toEqual([{ id: a.id, epoch: a.epoch, model: 3, name: dbNameFor(a.id, a.epoch) }]);
    expect(REGISTRY_KEY_V3).toBe('beuk.next.books.v3');
    expect(JSON.parse(localStorage.getItem('beuk.next.books.v3')!).last).toBe(a.id);
    expect(localStorage.getItem('beuk.next.books.v1')).toBeNull();
  });

  it('a picture added in one OpenBook schedules the picture sweep there (watchBlobs sees a nested change under META)', async () => {
    const a = track(await importToDevice(book({ images: [{ id: 'p1', name: 'one.png', mediaType: 'image/png', data: payload(2000, 1) }] })));
    const b = track(await openStoredBook(a.id));
    const runs = { a: 0, b: 0 };
    for (const [bk, k] of [[a, 'a'], [b, 'b']] as const) {
      const orig = bk.collect.bind(bk);
      (bk as unknown as { collect: () => Promise<number> }).collect = () => (runs[k]++, orig());
    }
    let metaItself: boolean | null = null;
    a.ydoc.once('afterTransaction', (tr: Y.Transaction) => void (metaItself = tr.changed.has(a.ydoc.getMap(META) as never)));
    const images = a.export().images as Rec[];
    setMetaValue(a.ydoc, 'images', [...images, { id: 'p2', name: 'two.png', mediaType: 'image/png', data: payload(2000, 2) }]);
    expect(metaItself, 'the picture changed a nested map, not META itself').toBe(false);
    await sleep(BLOB_GC_MS + 300);
    expect(runs).toEqual({ a: 1, b: 0 });
    await until(() => (b.export().images as Rec[]).length === 2, 'the picture in tab B');
  });

  it("every update the relay receives is applied through applyRemoteUpdate on the doc it names: inside that doc's afterTransaction, incomingUpdate(doc) is the message's bytes, for the spine and for a body doc (rev 2026-11-28)", async () => {
    const a = track(await importToDevice(book()));
    const b = track(await openStoredBook(a.id));
    await sleep(200); // the hellos are answered
    const [k] = bodyKeys(a);
    const bBody = bodyDoc(b.ydoc, k!)!;
    const spy = rawChannel(a);
    const msgs: { d: string; u: Uint8Array }[] = [];
    spy.onmessage = (e: MessageEvent) => {
      const m = e.data as { d?: unknown; u?: unknown };
      if (typeof m.d === 'string' && ArrayBuffer.isView(m.u)) msgs.push({ d: m.d, u: new Uint8Array(m.u.buffer, m.u.byteOffset, m.u.byteLength) });
    };
    const seen: { doc: 'spine' | 'body'; bytes: number[] | null; other: Uint8Array | null; channel: boolean }[] = [];
    bBody.on('afterTransaction', (tr: Y.Transaction) => {
      if (tr.local) return;
      seen.push({ doc: 'body', bytes: incomingUpdate(bBody) && Array.from(incomingUpdate(bBody)!), other: incomingUpdate(b.ydoc), channel: tr.origin instanceof BroadcastChannel });
    });
    b.ydoc.on('afterTransaction', (tr: Y.Transaction) => {
      if (tr.local) return;
      seen.push({ doc: 'spine', bytes: incomingUpdate(b.ydoc) && Array.from(incomingUpdate(b.ydoc)!), other: incomingUpdate(bBody), channel: tr.origin instanceof BroadcastChannel });
    });
    textOfParagraph(a, k!, 1).insert(4, 'quick ');
    setMetaValue(a.ydoc, 'printTrim', '5x8');
    await until(() => seen.length >= 2 && msgs.length >= 2, 'both updates in tab B');
    const sent = (d: string) => msgs.filter((m) => m.d === d).map((m) => Array.from(m.u));
    expect(sent(k!)).toHaveLength(1);
    expect(sent('')).toHaveLength(1);
    expect(seen).toEqual([
      { doc: 'body', bytes: sent(k!)[0], other: null, channel: true },
      { doc: 'spine', bytes: sent('')[0], other: null, channel: true },
    ]);
    expect(incomingUpdate(bBody)).toBeNull();
    expect(incomingUpdate(b.ydoc)).toBeNull();
    expect(sectionsOf(b.export())[0]!.content).toBe('Opening line above.\n\nThe quick brown fox jumps over the dog.');
  });

  it('the channel protocol: a new tab says hello for the spine and every body; a hello for a body is answered with that body; a bare {sv} (presence ping) is answered {d: "", u} for the spine', async () => {
    const a = track(await importToDevice(book()));
    const spy = rawChannel(a);
    const got: { d?: unknown; u?: unknown; sv?: unknown }[] = [];
    spy.onmessage = (e: MessageEvent) => void got.push(e.data as Rec);
    // a second tab opens: its hellos
    const b = track(await openStoredBook(a.id));
    const keys = bodyKeys(a);
    await until(() => keys.every((k) => got.some((m) => m.d === k && ArrayBuffer.isView(m.sv))) && got.some((m) => m.d === '' && ArrayBuffer.isView(m.sv)), "tab B's hellos");
    expect(got.filter((m) => ArrayBuffer.isView(m.sv)).map((m) => m.d).sort()).toEqual(['', ...keys].sort());
    void b;
    // a hello for one body, from a doc that has nothing: that body's whole state comes back, under its key
    got.length = 0;
    spy.postMessage({ d: keys[1], sv: Y.encodeStateVector(new Y.Doc()) });
    await until(() => got.some((m) => m.d === keys[1] && ArrayBuffer.isView(m.u)), 'the body answer');
    const answer = got.find((m) => m.d === keys[1] && ArrayBuffer.isView(m.u))!.u as Uint8Array;
    const copy = new Y.Doc();
    Y.applyUpdate(copy, new Uint8Array(answer.buffer, answer.byteOffset, answer.byteLength));
    expect(copy.getXmlFragment('body').toString()).toBe(bodyFragment(a.ydoc, keys[1]!)!.toString());
    // a presence ping (migrate.ts aloneOnGeneration): no `d`; answered for the spine
    got.length = 0;
    spy.postMessage({ sv: Y.encodeStateVector(new Y.Doc()) });
    await until(() => got.some((m) => m.d === '' && ArrayBuffer.isView(m.u)), 'the ping answer');
    expect(got.every((m) => m.d === '')).toBe(true);
  });

  it("the rescue per body doc (rev 2026-11-28): two OpenBooks; A deletes the paragraph holding B's just-typed letter in one body doc; planRescue run in B's body-doc afterTransaction gets non-null bytes and classifies the letter dead (not unknown)", async () => {
    const a = track(await importToDevice(book()));
    const b = track(await openStoredBook(a.id));
    await sleep(200);
    const [k] = bodyKeys(a);
    const bBody = bodyDoc(b.ydoc, k!)!;
    const fragB = bodyFragment(b.ydoc, k!)!;
    const plans: { bytes: boolean; plan: ReturnType<typeof planRescue> }[] = [];
    bBody.on('afterTransaction', (tr: Y.Transaction) => {
      if (tr.local || tr.deleteSet.clients.size === 0) return;
      const u = incomingUpdate(bBody);
      plans.push({ bytes: u !== null, plan: planRescue(tr, fragB, bBody.clientID, u, (p) => p.index, 7) });
    });
    // B types "n" at "The bro|wn"; before that letter reaches A, A deletes the paragraph outright
    textOfParagraph(b, k!, 1).insert(7, 'n');
    const fragA = bodyFragment(a.ydoc, k!)!;
    fragA.doc!.transact(() => fragA.delete(1, 1));
    await until(() => plans.length > 0, "A's delete in tab B");
    expect(plans).toHaveLength(1);
    expect(plans[0]!.bytes, 'the rescue had the bytes').toBe(true);
    const counts = plans[0]!.plan!.counts;
    expect(counts.unknown).toBe(0);
    expect(counts).toEqual({ rescued: 0, moved: 0, restored: 1, carried: 0, vetoed: 0, unplaced: 0, unknown: 0, uncounted: 0, stayed: 0 });
    expect(plans[0]!.plan!.ops).toMatchObject([{ kind: 'paragraph', letters: 'n', index: 1 }]);
  });

  describe('undo scope', () => {
    beforeAll(stubLayout);

    it("the chapter editor's UndoManager is the body doc's: BLOB_ORIGIN is not a tracked origin, blobs and blobMarks are outside its scope, and a picture sweep adds no undo step", async () => {
      const a = track(await importToDevice(book({ images: [{ id: 'p1', name: 'one.png', mediaType: 'image/png', data: payload(2000, 4) }] })));
      const [k] = bodyKeys(a);
      const frag = bodyFragment(a.ydoc, k!)!;
      const el = document.createElement('div');
      document.body.appendChild(el);
      const editor = createChapterEditor({ element: el, fragment: frag, dir: 'ltr', lang: 'en', label: 'One', onRefuse: () => undefined });
      try {
        const um = (yUndoPluginKey.getState(editor.state) as { undoManager: Y.UndoManager }).undoManager;
        expect(um.doc === bodyDoc(a.ydoc, k!), "the body doc's").toBe(true);
        expect(um.doc === a.ydoc, 'not the spine').toBe(false);
        expect(um.scope.length).toBe(1);
        expect(um.scope[0] === frag, 'the chapter fragment only').toBe(true);
        expect(um.trackedOrigins.has(BLOB_ORIGIN)).toBe(false);
        // a picture let go: the sweep marks it (BLOB_ORIGIN, in the spine), then a day later deletes it
        setMetaValue(a.ydoc, 'images', []);
        const steps = um.undoStack.length;
        await a.collect();
        expect(a.ydoc.getMap(BLOB_MARKS).size).toBe(1);
        expect(await a.collect(Date.now() + 25 * 60 * 60 * 1000)).toBe(1);
        expect(a.ydoc.getMap(BLOBS).size).toBe(0);
        expect(um.undoStack.length, 'no undo step from the sweep').toBe(steps);
        // the writer's own typing is still an undo step
        editor.commands.insertContentAt(1, 'w');
        expect(um.undoStack.length).toBe(steps + 1);
      } finally {
        editor.destroy();
        el.remove();
      }
    });
  });
});

/* ---- final fix wave: ruling R62 (a chapter whose text never reached this device's storage) ---- */

/* The window: a new chapter's spine write commits before its body's database does, and the tab dies in between (or a
   split's moved text). On the next open the spine names a section whose body never arrives. R62's escape hatch: when
   that body has not arrived, its device database holds nothing (only y-indexeddb's own open-time writes of an empty
   doc), and no other tab answers the presence ping, the chapter is marked arrived as an empty chapter (its creation
   marker written here), and the writer is told. Text that arrives later still merges in: the hatch writes only the
   marker, never the fragment. */

/** Delete one database outright. */
const dropDb = (name: string): Promise<void> =>
  new Promise<void>((res) => {
    const q = indexedDB.deleteDatabase(name);
    q.onsuccess = q.onerror = q.onblocked = () => res();
  });
/** Write `doc`'s whole state into database `name` as y-indexeddb would (its open-time write), committed. */
async function storeInto(name: string, doc: Y.Doc): Promise<void> {
  const p = new IndexeddbPersistence(name, doc);
  await p.whenSynced;
  const db = await p._db;
  await new Promise<void>((res, rej) => {
    const tx = db.transaction(['updates'], 'readwrite');
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  });
  await p.destroy();
}
/** A stored book whose second chapter's body never reached the device: imported, closed, that body's database gone
 *  (`emptyDb`: re-made holding only an empty doc's state, as a database created and never written). Returns the book's
 *  id, the key, and the body as its creator held it (its creator's update: what a woken tab still holds). */
async function crashWindow(emptyDb: boolean): Promise<{ id: string; key: string; creator: Uint8Array }> {
  const a = await importToDevice(book());
  const key = bodyKeys(a)[1]!;
  const creator = Y.encodeStateAsUpdate(bodyDoc(a.ydoc, key)!);
  const name = bodyDbName(a.id, a.epoch, key);
  await a.close();
  await dropDb(name);
  if (emptyDb) await storeInto(name, new Y.Doc());
  return { id: a.id, key, creator };
}

describe('final fix: R62 — a chapter whose text never reached this device', () => {
  for (const emptyDb of [false, true]) {
    it(`the hatch fires (body database ${emptyDb ? 'created and never written' : 'never created'}): the chapter is arrived and empty, the export works, the writer's section is named`, async () => {
      const { id, key } = await crashWindow(emptyDb);
      const b = track(await openStoredBook(id));
      expect(b.missingBodies()).toEqual([key]);
      expect(() => b.export()).toThrow(BookNotArrivedError);
      const marked = await b.settleNeverStored();
      expect(marked).toEqual([{ index: 1, key, id: 'c2', title: 'Two' }]);
      expect(b.missingBodies()).toEqual([]);
      expect(isBodyKnown(bodyDoc(b.ydoc, key)!)).toBe(true);
      const e = b.export();
      expect(sectionsOf(e)[1]!.content).toBe('');
      expect(sectionsOf(e)[0]!.content).toBe(START);
      // asked again: nothing more to mark
      expect(await b.settleNeverStored()).toEqual([]);
    });
  }

  it('text arriving later from a woken tab still merges in: over the channel, and in the device database (the next open)', async () => {
    const { id, key, creator } = await crashWindow(true);
    const b = track(await openStoredBook(id));
    expect(await b.settleNeverStored()).toHaveLength(1);
    // the woken tab sends its body (its answer to a hello: the whole doc)
    rawChannel(b).postMessage({ d: key, u: creator });
    await until(() => sectionsOf(b.export())[1]!.content === 'Second chapter text.', 'the woken tab’s text');
    // and its own late write reaches the shared database: a fresh open reads both, the text merged with the marker
    const name = bodyDbName(b.id, b.epoch, key);
    await b.close();
    open.splice(open.indexOf(b), 1);
    const late = new Y.Doc();
    Y.applyUpdate(late, creator);
    await storeInto(name, late);
    const again = track(await openStoredBook(id));
    expect(again.missingBodies()).toEqual([]);
    expect(sectionsOf(again.export())[1]!.content).toBe('Second chapter text.');

    // a woken tab's text reaching a book that is still open and never got it over the channel: merged on the next open
    const second = await crashWindow(false);
    const c = track(await openStoredBook(second.id));
    expect(await c.settleNeverStored()).toHaveLength(1);
    const cName = bodyDbName(c.id, c.epoch, second.key);
    const w = new Y.Doc();
    Y.applyUpdate(w, second.creator);
    await storeInto(cName, w);
    await c.close();
    open.splice(open.indexOf(c), 1);
    const c2 = track(await openStoredBook(second.id));
    expect(sectionsOf(c2.export())[1]!.content).toBe('Second chapter text.');
  });

  it('the hatch does not fire when the body database holds updates (another writer’s paragraph, no creator’s marker)', async () => {
    const { id, key } = await crashWindow(false);
    const reg = readRegistry().books.find((x) => x.id === id)!;
    const stray = new Y.Doc();
    stray.getXmlFragment('body').insert(0, [paragraph('A stray paragraph.')]);
    await storeInto(bodyDbName(id, reg.epoch, key), stray);
    const b = track(await openStoredBook(id));
    expect(b.missingBodies()).toEqual([key]);
    expect(await b.settleNeverStored()).toEqual([]);
    expect(b.missingBodies()).toEqual([key]);
    expect(isBodyKnown(bodyDoc(b.ydoc, key)!)).toBe(false);
    expect(() => b.export()).toThrow(BookNotArrivedError);
  });

  it('the hatch does not fire when the body database holds updates this tab has not loaded (a woken tab’s late write after this open)', async () => {
    const { id, key, creator } = await crashWindow(true);
    const b = track(await openStoredBook(id));
    expect(b.missingBodies()).toEqual([key]);
    const late = new Y.Doc();
    Y.applyUpdate(late, creator);
    await storeInto(bodyDbName(b.id, b.epoch, key), late); // the doc here still holds nothing
    expect(bodyDoc(b.ydoc, key)!.store.clients.size).toBe(0);
    expect(await b.settleNeverStored()).toEqual([]);
    expect(b.missingBodies()).toEqual([key]);
    expect(() => b.export()).toThrow(BookNotArrivedError);
    // the next open reads it: the chapter's own text
    await b.close();
    open.splice(open.indexOf(b), 1);
    const again = track(await openStoredBook(id));
    expect(sectionsOf(again.export())[1]!.content).toBe('Second chapter text.');
  });

  it('the hatch does not fire when another tab answers the presence ping', async () => {
    const { id, key } = await crashWindow(true);
    const b = track(await openStoredBook(id));
    const other = track(await openStoredBook(id)); // another tab on the same generation
    expect(other.epoch).toBe(b.epoch);
    expect(await b.settleNeverStored()).toEqual([]);
    expect(b.missingBodies()).toEqual([key]);
    expect(isBodyKnown(bodyDoc(b.ydoc, key)!)).toBe(false);
    expect(() => b.export()).toThrow(BookNotArrivedError);
  });
});
