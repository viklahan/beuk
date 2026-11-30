import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as Y from 'yjs';
import { prosemirrorToYXmlFragment } from 'y-prosemirror';
import { fixturePath } from './book-fixtures.js';
import { toDoc } from '../src/book/editor/convert.js';
import {
  BLOBS, BLOB_GRACE_MS, BLOB_MARKS, BLOB_ORIGIN, LAYOUT, applyBookState, collectBlobs, encodeBookState, exportBook, getMetaValue,
  historyPoolKeys, importBook, keepReferencedBlobs, setMetaValue, writeChanges,
} from '../src/book/editor/model.js';
import { bodyFragment } from '../src/book/editor/bodies.js';
import { sectionByKey, sectionKeys } from '../src/book/editor/sections.js';
import { sha256Hex } from '../src/book/editor/sha256.js';
import { splitHistory } from '../src/book/editor/historyStore.js';

/* BEUK:editor-merge — two writers (two Y.Docs) change one v3 book at once; each pair of concurrent edits the plan lists.
   Per test: import one fixture into doc A; copy it to doc B (B's client id fixed) through encodeBookState/applyBookState;
   each side changes the book through the one write door (writeChanges / setMetaValue / the section maps / the body doc)
   from the base both saw; the states are exchanged both ways; both exports must equal each other and hold each change.

   Comparison (R9): `settle(a, b)` asserts byte-identical JSON.stringify (key order included) between the two exports.
   `settle(a, b, { relaxed: true })` compares them order-insensitively (assert.deepStrictEqual ignores key order). Only
   a test that has the two writers each ADD a different field to the same SECTION uses the relaxed form: the two docs
   may then export those fields in different key orders (v2 does the same today; accepted limit, ruling R9). That is
   the Poem Mode test, marked "R9" in its name; every other test is byte-identical (a meta object keeps its field
   order in `~keys`, so two new fields there export in one order on every doc). */

type Rec = Record<string, any>;

const fixture = (f: string): Rec => structuredClone((JSON.parse(readFileSync(fixturePath('real', f), 'utf8')) as Rec).book);
const b64 = (s: string): string => Buffer.from(s).toString('base64');
const PIC1 = b64('A picture: the harbour at dawn, every mast counted. '.repeat(40));
const PIC2 = b64('Another picture: the lighthouse, its lamp unlit. '.repeat(40));
const PIC3 = b64('A third picture: the ferry berth at low water. '.repeat(40));
const PIC4 = b64('A fourth picture: the net loft, door ajar. '.repeat(40));
const shaOf = (data: string): string => sha256Hex(new Uint8Array(Buffer.from(data, 'base64')));
const img = (id: string, data: string): Rec => ({ id, name: `${id}.jpg`, mediaType: 'image/jpeg', data });
const contentIndexes = (book: Rec): number[] =>
  (book.sections as Rec[]).map((s, i) => (typeof s?.content === 'string' && s.content.length > 0 ? i : -1)).filter((i) => i >= 0);

/** Doc A (client 1) holding the book, doc B (client 2) a copy of it. */
function twoWriters(book: Rec): { a: Y.Doc; b: Y.Doc; base: Rec } {
  const a = new Y.Doc();
  a.clientID = 1;
  importBook(book, a);
  const b = new Y.Doc();
  b.clientID = 2;
  applyBookState(b, encodeBookState(a));
  return { a, b, base: exportBook(a) };
}
/** Exchange the states both ways, then return the two exports, asserted equal (byte-identical unless `relaxed`, R9). */
function settle(a: Y.Doc, b: Y.Doc, opts: { relaxed?: boolean } = {}): Rec {
  applyBookState(a, encodeBookState(b));
  applyBookState(b, encodeBookState(a));
  const ea = exportBook(a), eb = exportBook(b);
  if (opts.relaxed) assert.deepStrictEqual(ea, eb);
  else assert.equal(JSON.stringify(ea), JSON.stringify(eb));
  return ea;
}
/** The top-level value as this doc reads it now (the writer's base for its next change). */
const get = (d: Y.Doc, k: string): any => getMetaValue(d, k);
const secMap = (d: Y.Doc, i: number): Y.Map<unknown> => sectionByKey(d, sectionKeys(d)[i]!) as Y.Map<unknown>;
const snap = (id: string, chopDoc: Rec): Rec => ({ id, name: '', auto: null, at: '2026-11-28T00:00:00.000Z', words: 3, chopDoc });
/** Install keepReferencedBlobs on each doc, as Task 5's store does on every spine it opens (R13). */
const guard = (...ds: Y.Doc[]): void => ds.forEach((d) => void keepReferencedBlobs(d));
/** A fixed clock for the two-phase collect (R17). */
const T0 = Date.UTC(2026, 10, 28, 9, 0, 0);
/** A collect, then the next one more than a day later, by a doc that still has not heard the other writer (R17: the
 *  first only marks): what the second deletes. The races below use it for "B collected". */
const collectLater = (d: Y.Doc): number => {
  collectBlobs(d, T0);
  return collectBlobs(d, T0 + BLOB_GRACE_MS + 1);
};
/** Every picture the export names has its bytes: no "beuk-pic:" name is left in it. */
const noDanglingNames = (out: Rec, what: string): void => {
  assert.equal(JSON.stringify(out).includes('"beuk-pic:'), false, `${what}: every named picture reads with its bytes`);
};

/* ---- settings ---- */

test('two settings at once (meta.title in A, a print setting in B): both', () => {
  const { a, b, base } = twoWriters(fixture('reads-you.json'));
  const meta0 = get(a, 'meta');
  assert.deepEqual(writeChanges(a, { meta: meta0 }, { meta: { ...meta0, title: 'Typed in A' } }), ['meta']);
  assert.deepEqual(writeChanges(b, { printTrim: get(b, 'printTrim') }, { printTrim: '5x8' }), ['printTrim']);
  const out = settle(a, b);
  assert.equal(out.meta.title, 'Typed in A');
  assert.equal(out.printTrim, '5x8');
  const expect = structuredClone(base);
  expect.meta.title = 'Typed in A';
  expect.printTrim = '5x8';
  assert.equal(JSON.stringify(out), JSON.stringify(expect), 'every other byte, and the key order, as the base');
});

test('the same setting at once: one value, identical on both docs', () => {
  const { a, b } = twoWriters(fixture('reads-you.json'));
  setMetaValue(a, 'printTrim', '5x8');
  setMetaValue(b, 'printTrim', '8.5x11');
  const out = settle(a, b);
  assert.ok(out.printTrim === '5x8' || out.printTrim === '8.5x11', `one of the two writes: ${out.printTrim}`); // settle: the same on both
});

/* ---- Covenant ---- */

test('two Covenant entries at once (bible.entries): both; an edit to a third entry in A with a delete of a fourth in B: both', () => {
  const { a, b, base } = twoWriters(fixture('lantern-coast-book-one.json'));
  const e0 = base.bible.entries as Rec[];
  assert.ok(e0.length >= 4);
  const mk = (id: string, name: string): Rec => ({ ...structuredClone(e0[0]), id, name });
  // two new entries at once
  const bible0 = get(a, 'bible');
  writeChanges(a, { bible: bible0 }, { bible: { ...bible0, entries: [...bible0.entries, mk('new-a', 'Added in A')] } });
  writeChanges(b, { bible: get(b, 'bible') }, { bible: { ...bible0, entries: [...bible0.entries, mk('new-b', 'Added in B')] } });
  const out = settle(a, b);
  const ids = (out.bible.entries as Rec[]).map((e) => e.id);
  assert.deepEqual(ids.slice(0, e0.length), e0.map((e) => e.id), 'the six that were there keep their order');
  assert.deepEqual(ids.slice(e0.length).sort(), ['new-a', 'new-b']);
  assert.equal(out.bible.entries.find((e: Rec) => e.id === 'new-a').name, 'Added in A');
  assert.equal(out.bible.entries.find((e: Rec) => e.id === 'new-b').name, 'Added in B');

  // an edit of the third entry in A, a delete of the fourth in B
  const base2 = get(a, 'bible');
  const third = base2.entries[2], fourth = base2.entries[3];
  writeChanges(a, { bible: base2 }, { bible: { ...base2, entries: base2.entries.map((e: Rec) => (e.id === third.id ? { ...e, description: 'Edited in A' } : e)) } });
  writeChanges(b, { bible: base2 }, { bible: { ...base2, entries: base2.entries.filter((e: Rec) => e.id !== fourth.id) } });
  const out2 = settle(a, b);
  const after = out2.bible.entries as Rec[];
  assert.equal(after.find((e) => e.id === third.id)!.description, 'Edited in A');
  assert.equal(after.some((e) => e.id === fourth.id), false);
  assert.equal(after.length, base2.entries.length - 1);
  assert.ok(after.some((e) => e.id === 'new-a') && after.some((e) => e.id === 'new-b'), 'the earlier additions stay');
});

/* ---- pictures ---- */

test('two pictures added at once (images): both, each picture\'s bytes in blobs once', () => {
  const { a, b, base } = twoWriters(fixture('reads-you.json'));
  assert.deepEqual(base.images, []);
  writeChanges(a, { images: get(a, 'images') }, { images: [img('pic-a', PIC1)] });
  writeChanges(b, { images: get(b, 'images') }, { images: [img('pic-b', PIC2)] });
  const out = settle(a, b);
  assert.deepEqual((out.images as Rec[]).map((i) => i.id).sort(), ['pic-a', 'pic-b']);
  assert.equal(out.images.find((i: Rec) => i.id === 'pic-a').data, PIC1);
  assert.equal(out.images.find((i: Rec) => i.id === 'pic-b').data, PIC2);
  for (const d of [a, b]) assert.deepEqual([...d.getMap(BLOBS).keys()].sort(), [shaOf(PIC1), shaOf(PIC2)].sort(), 'each picture\'s bytes once');

  // the same bytes added at once under two ids: still one stored copy, both pictures read
  const { a: a2, b: b2 } = twoWriters(fixture('reads-you.json'));
  writeChanges(a2, { images: get(a2, 'images') }, { images: [img('same-a', PIC3)] });
  writeChanges(b2, { images: get(b2, 'images') }, { images: [img('same-b', PIC3)] });
  const out2 = settle(a2, b2);
  assert.deepEqual((out2.images as Rec[]).map((i) => i.id).sort(), ['same-a', 'same-b']);
  assert.ok((out2.images as Rec[]).every((i) => i.data === PIC3));
  for (const d of [a2, b2]) assert.deepEqual([...d.getMap(BLOBS).keys()], [shaOf(PIC3)]);
});

test('a picture added in A while B removes another and collects: A\'s picture and its bytes survive', () => {
  const book = fixture('reads-you.json');
  book.images = [img('old', PIC1)];
  const { a, b } = twoWriters(book);
  assert.deepEqual([...b.getMap(BLOBS).keys()], [shaOf(PIC1)]);
  writeChanges(a, { images: get(a, 'images') }, { images: [...get(a, 'images'), img('new-a', PIC2)] });
  writeChanges(b, { images: get(b, 'images') }, { images: [] });
  assert.equal(collectLater(b), 1, 'B let go of the picture nothing names any more');
  const out = settle(a, b);
  assert.deepEqual((out.images as Rec[]).map((i) => i.id), ['new-a']);
  assert.equal(out.images[0].data, PIC2, 'A\'s picture reads with its bytes');
  for (const d of [a, b]) {
    assert.ok(d.getMap(BLOBS).has(shaOf(PIC2)));
    assert.equal(d.getMap(BLOBS).has(shaOf(PIC1)), false);
  }
});

test('HOLE (fixed): A adds the very picture B removes and collects at once; A\'s picture keeps its bytes on both docs, in both client orders', () => {
  // A's write names bytes that are already in blobs; B's collect (nothing names them in B's state, so it is right for
  // B) deletes them at the same moment. A live write that puts a picture's name into a new entry sets the picture's
  // bytes again in the same transaction: a new blobs entry B's delete never saw, so it outlives that delete, with no
  // window (the test of keepReferencedBlobs' window below shows why this re-send stays for live adds).
  for (const [ca, cb] of [[1, 2], [2, 1]] as const) {
    const book = fixture('reads-you.json');
    book.images = [img('old', PIC1)];
    const a = new Y.Doc();
    a.clientID = ca;
    importBook(book, a);
    const b = new Y.Doc();
    b.clientID = cb;
    applyBookState(b, encodeBookState(a));
    guard(a, b); // as the store will (R13); the live add's own write already carries the bytes
    let sent = 0;
    const count = (u: Uint8Array) => (sent += u.byteLength);
    a.on('update', count);
    writeChanges(a, { images: get(a, 'images') }, { images: [...get(a, 'images'), img('again-a', PIC1)] });
    a.off('update', count);
    assert.ok(sent > PIC1.length && sent < 2 * PIC1.length, `clients ${ca}/${cb}: the bytes are sent again once (${sent} bytes)`);
    writeChanges(b, { images: get(b, 'images') }, { images: [] });
    assert.equal(collectLater(b), 1, 'B let go of the picture nothing names in its state');
    const out = settle(a, b);
    assert.deepEqual((out.images as Rec[]).map((i) => i.id), ['again-a']);
    assert.equal(out.images[0].data, PIC1, `clients ${ca}/${cb}: the picture reads with its bytes`);
    for (const d of [a, b]) {
      assert.ok(d.getMap(BLOBS).has(shaOf(PIC1)), `clients ${ca}/${cb}: the bytes are in blobs`);
      assert.equal(collectLater(d), 0, 'and a later collect keeps them: they are named');
    }
    // the cost stays where a name is written: a change that writes no picture name sends no picture bytes
    let small = 0;
    const count2 = (u: Uint8Array) => (small += u.byteLength);
    a.on('update', count2);
    const imgs = get(a, 'images');
    writeChanges(a, { images: imgs }, { images: imgs.map((i: Rec) => ({ ...i, name: 'renamed.jpg' })) });
    a.off('update', count2);
    assert.ok(small < 1000, `a rename sends ${small} bytes`);
  }
});

/* ---- keepReferencedBlobs (ruling R13): a blob deleted while still named is set again from the deletion's old value ---- */

test('keepReferencedBlobs: a blob deleted while still named is set again from the deletion\'s old value, as housekeeping (BLOB_ORIGIN); a collected blob nothing names stays collected', () => {
  const book = fixture('reads-you.json');
  book.images = [img('live', PIC1), img('other', PIC2)];
  const y = new Y.Doc();
  importBook(book, y);
  const off = keepReferencedBlobs(y);
  const blobs = y.getMap<Rec>(BLOBS);
  const origins: unknown[] = [];
  const onTr = (tr: Y.Transaction) => origins.push(tr.origin);
  y.on('afterTransaction', onTr);
  // a local delete of a blob the book still names (a stray write): repaired at once, in its own housekeeping transaction
  y.transact(() => blobs.delete(shaOf(PIC1)), 'a stray delete');
  assert.deepEqual(origins, ['a stray delete', BLOB_ORIGIN]);
  assert.equal(blobs.get(shaOf(PIC1))?.data, PIC1, 'the bytes, from the deletion\'s old value');
  // a real collect: "other" leaves the book, its bytes go and stay gone (nothing names them)
  origins.length = 0;
  writeChanges(y, { images: get(y, 'images') }, { images: [img('live', PIC1)] });
  assert.equal(collectLater(y), 1);
  assert.equal(blobs.has(shaOf(PIC2)), false);
  assert.deepEqual(origins, [null, BLOB_ORIGIN, BLOB_ORIGIN], 'the write, the collect that marks, the one a day later that deletes; no repair');
  assert.equal(exportBook(y).images[0].data, PIC1);
  // a remote delete of a still-named blob: the old value is there when the update arrives
  const other = new Y.Doc();
  applyBookState(other, encodeBookState(y));
  other.transact(() => other.getMap(BLOBS).delete(shaOf(PIC1)));
  applyBookState(y, encodeBookState(other));
  assert.equal(blobs.get(shaOf(PIC1))?.data, PIC1, 'repaired from the remote deletion\'s old value');
  applyBookState(other, encodeBookState(y));
  assert.equal(exportBook(other).images[0].data, PIC1, 'and the repair reaches the deleter');
  // unsubscribed: no repair
  off();
  y.off('afterTransaction', onTr);
  y.transact(() => blobs.delete(shaOf(PIC1)));
  assert.equal(blobs.has(shaOf(PIC1)), false);
});

test('WHOLE-MODE PICTURE LIMIT (fixed by keepReferencedBlobs, R13): a whole-mode History write keeping a pooled picture races a write that drops it and a collect; the picture keeps its bytes, in both client orders', () => {
  // A whole-mode pair is rewritten whole on every History write, and its pictures' bytes are not set again with it
  // (that would put every pooled picture into the update log on every History write: 8.3x the log in the blobs budget
  // test). A takes a snapshot in a whole-mode book (its pair still names the pool picture "unused"); B drops "unused"
  // from the pool (the pair now splits, B's write replaces it) and collects its bytes. When A's pair wins (A has the
  // higher client id), "unused" is named: A's keepReferencedBlobs, receiving B's delete, sets the bytes again from the
  // deletion's old value, and that repair reaches B. When B's pair wins, nothing names it and it stays collected.
  const results: string[] = [];
  for (const [ca, cb] of [[2, 1], [1, 2]] as const) {
    const a = new Y.Doc();
    a.clientID = ca;
    importBook(wholeBook(), a);
    const b = new Y.Doc();
    b.clientID = cb;
    applyBookState(b, encodeBookState(a));
    guard(a, b);
    assert.equal(a.getMap(LAYOUT).get('history'), 'whole');
    const h0 = get(a, 'history'), p0 = get(a, 'historyPool');
    writeChanges(a, { history: h0 }, { history: [...h0, snap('s3', { sections: [], images: [{ ref: 'live' }] })] });
    writeChanges(b, { historyPool: p0 }, { historyPool: { ...p0, images: p0.images.filter((i: Rec) => i.id !== 'unused') } });
    assert.equal(b.getMap(LAYOUT).get('history'), 'split');
    assert.equal(collectLater(b), 1, 'B lets go of the picture its pair no longer names');
    const out = settle(a, b);
    noDanglingNames(out, `clients ${ca}/${cb}`);
    const unused = (out.historyPool.images as Rec[]).find((i) => i.id === 'unused');
    if (ca > cb) {
      assert.ok(unused, `clients ${ca}/${cb}: A's whole pair wins`);
      assert.equal(unused.data, PIC4, 'the pooled picture reads with its bytes');
      for (const d of [a, b]) assert.ok(d.getMap(BLOBS).has(shaOf(PIC4)), 'its bytes are in blobs on both docs');
      results.push('kept');
    } else {
      assert.equal(unused, undefined, `clients ${ca}/${cb}: B's pair wins; nothing names the picture`);
      for (const d of [a, b]) assert.equal(d.getMap(BLOBS).has(shaOf(PIC4)), false, 'and it stays collected');
      results.push('collected');
    }
  }
  assert.deepEqual(results, ['kept', 'collected']);
});

/** A split book whose History pool holds big pictures, every one named by snapshot s1 only. */
function pooledBook(n: number): { book: Rec; pics: string[] } {
  const pics = Array.from({ length: n }, (_v, i) => b64(`Pooled picture ${i}: an old cover, kept by History. `.repeat(1300)));
  const book = fixture('reads-you.json');
  book.images = [img('live', PIC1)];
  book.history = [snap('s1', { sections: [], images: [{ ref: 'live' }, ...pics.map((_p, i) => ({ ref: 'old' + i, pool: i }))] })];
  book.historyPool = { images: pics.map((p, i) => img('old' + i, p)), fonts: [], covers: [] };
  return { book, pics };
}

/** Delete every snapshot, and the pool with them (the pair stays split: an empty History). */
const dropAll = (d: Y.Doc, h0: Rec[]): void =>
  void writeChanges(d, { history: h0, historyPool: get(d, 'historyPool') }, { history: [], historyPool: { images: [], fonts: [], covers: [] } });

test('a new split-mode snapshot whose pooled pictures are already stored sends only their names (R13: no per-snapshot re-send)', () => {
  const { book, pics } = pooledBook(4);
  const y = new Y.Doc();
  importBook(book, y);
  assert.equal(y.getMap(LAYOUT).get('history'), 'split');
  const total = pics.reduce((n, p) => n + p.length, 0);
  let sent = 0;
  y.on('update', (u: Uint8Array) => (sent += u.byteLength));
  const h0 = get(y, 'history');
  writeChanges(y, { history: h0 }, { history: [...h0, snap('s2', { sections: [], images: pics.map((_p, i) => ({ ref: 'old' + i, pool: i })) })] });
  assert.ok(sent < 4000, `a snapshot pooling ${total} bytes of stored pictures sends ${sent} bytes`);
  assert.equal(JSON.stringify(exportBook(y).historyPool.images.map((i: Rec) => i.data)), JSON.stringify(pics));
});

test('a snapshot race: A takes a snapshot naming a pooled picture while B deletes every snapshot naming it and collects; with keepReferencedBlobs the picture keeps its bytes, in both client orders', () => {
  for (const [ca, cb] of [[1, 2], [2, 1]] as const) {
    const { book, pics } = pooledBook(1);
    const a = new Y.Doc();
    a.clientID = ca;
    importBook(book, a);
    const b = new Y.Doc();
    b.clientID = cb;
    applyBookState(b, encodeBookState(a));
    guard(a, b);
    const h0 = get(a, 'history');
    writeChanges(a, { history: h0 }, { history: [...h0, snap('s2', { sections: [], images: [{ ref: 'old0', pool: 0 }] })] });
    dropAll(b, h0);
    assert.equal(collectLater(b), 1, 'B lets go of the pooled picture nothing names in its state');
    const out = settle(a, b);
    assert.deepEqual((out.history as Rec[]).map((e) => e.id), ['s2']);
    assert.equal(out.historyPool.images[0].data, pics[0], `clients ${ca}/${cb}: the pooled picture reads with its bytes`);
    noDanglingNames(out, `clients ${ca}/${cb}`);
    for (const d of [a, b]) assert.ok(d.getMap(BLOBS).has(shaOf(pics[0]!)));
  }
});

test('the window keepReferencedBlobs leaves, and why a live picture add still sends its bytes: exchanged B first, B reads a pooled picture as its name until A\'s repair arrives; a live add never does', () => {
  // The same two races, but B receives A's write before A receives B's delete. The repair can only happen at A, when
  // B's delete arrives; until it reaches B, B's own export names the picture without its bytes (a save at that moment
  // would carry the name). A live picture add sets its bytes in its own write (pics.ts `fresh`), so B has them at once.
  for (const [ca, cb] of [[1, 2], [2, 1]] as const) {
    // the snapshot race: the window
    const { book, pics } = pooledBook(1);
    const a = new Y.Doc();
    a.clientID = ca;
    importBook(book, a);
    const b = new Y.Doc();
    b.clientID = cb;
    applyBookState(b, encodeBookState(a));
    guard(a, b);
    const h0 = get(a, 'history');
    writeChanges(a, { history: h0 }, { history: [...h0, snap('s2', { sections: [], images: [{ ref: 'old0', pool: 0 }] })] });
    dropAll(b, h0);
    collectLater(b);
    applyBookState(b, encodeBookState(a)); // B first
    assert.equal(exportBook(b).historyPool.images[0].data, 'beuk-pic:' + shaOf(pics[0]!), `clients ${ca}/${cb}: the window: B reads the name`);
    applyBookState(a, encodeBookState(b)); // A receives the delete and repairs
    applyBookState(b, encodeBookState(a)); // the repair reaches B
    const out = settle(a, b);
    assert.equal(out.historyPool.images[0].data, pics[0], 'closed once the repair arrives');

    // the live add (HOLE): no window
    const book2 = fixture('reads-you.json');
    book2.images = [img('old', PIC1)];
    const c = new Y.Doc();
    c.clientID = ca;
    importBook(book2, c);
    const d = new Y.Doc();
    d.clientID = cb;
    applyBookState(d, encodeBookState(c));
    guard(c, d);
    writeChanges(c, { images: get(c, 'images') }, { images: [...get(c, 'images'), img('again-c', PIC1)] });
    writeChanges(d, { images: get(d, 'images') }, { images: [] });
    collectLater(d);
    applyBookState(d, encodeBookState(c)); // D first
    assert.equal(exportBook(d).images[0].data, PIC1, `clients ${ca}/${cb}: a live add carries its bytes: D reads them at once`);
  }
});

test('two docs repairing at once converge: one blobs entry, no ping-pong, no growth', () => {
  // A and B each take a snapshot naming the pooled picture; C deletes every snapshot that names it and collects. When
  // C's delete arrives, A and B both repair (two concurrent sets of one key); Yjs keeps one; then the docs go quiet.
  const { book, pics } = pooledBook(1);
  const docs = [1, 2, 3].map((id) => {
    const d = new Y.Doc();
    d.clientID = id;
    return d;
  });
  const [a, b, c] = docs as [Y.Doc, Y.Doc, Y.Doc];
  importBook(book, a);
  applyBookState(b, encodeBookState(a));
  applyBookState(c, encodeBookState(a));
  guard(a, b, c);
  const h0 = get(a, 'history');
  writeChanges(a, { history: h0 }, { history: [...h0, snap('s-a', { sections: [], images: [{ ref: 'old0', pool: 0 }] })] });
  writeChanges(b, { history: h0 }, { history: [...h0, snap('s-b', { sections: [], images: [{ ref: 'old0', pool: 0 }] })] });
  dropAll(c, h0);
  assert.equal(collectLater(c), 1);
  // C's state reaches A and B first, so both repair before either sees the other's
  const repairs = new Map<Y.Doc, number>([[a, 0], [b, 0], [c, 0]]);
  for (const d of docs) d.on('afterTransaction', (tr: Y.Transaction) => { if (tr.origin === BLOB_ORIGIN && tr.local) repairs.set(d, repairs.get(d)! + 1); });
  applyBookState(a, encodeBookState(c));
  applyBookState(b, encodeBookState(c));
  assert.deepEqual([repairs.get(a), repairs.get(b), repairs.get(c)], [1, 1, 0], 'A and B each repaired once; C, which names nothing, did not');
  const sync = (): void => {
    for (const x of docs) for (const y of docs) if (x !== y) applyBookState(y, encodeBookState(x));
  };
  sync();
  sync();
  let updates = 0;
  const on = () => updates++;
  docs.forEach((d) => d.on('update', on));
  const sizes = docs.map((d) => Y.encodeStateAsUpdate(d).byteLength);
  sync();
  assert.equal(updates, 0, 'quiet: no repair answers a repair');
  assert.deepEqual([repairs.get(a), repairs.get(b), repairs.get(c)], [1, 1, 0], 'and no doc repaired again');
  assert.deepEqual(docs.map((d) => Y.encodeStateAsUpdate(d).byteLength), sizes, 'and the state does not grow');
  const outs = docs.map((d) => JSON.stringify(exportBook(d)));
  assert.ok(outs.every((o) => o === outs[0]), 'the three exports are byte-identical');
  const out = JSON.parse(outs[0]!) as Rec;
  assert.deepEqual((out.history as Rec[]).map((e) => e.id).sort(), ['s-a', 's-b']);
  assert.equal(out.historyPool.images[0].data, pics[0]);
  for (const d of docs) assert.deepEqual([...d.getMap(BLOBS).keys()].filter((k) => k === shaOf(pics[0]!)).length, 1);
});

/* ---- the two-phase collect (ruling R17) ---- */

test('two-phase collect (R17): a collect right after a picture is removed only marks it (BLOB_ORIGIN, a spine map a copy carries); it is deleted only a day later; a new reference clears the mark', () => {
  const book = fixture('reads-you.json');
  book.images = [img('live', PIC1), img('other', PIC2)];
  const y = new Y.Doc();
  importBook(book, y);
  const blobs = y.getMap<Rec>(BLOBS), marks = y.getMap<unknown>(BLOB_MARKS);
  writeChanges(y, { images: get(y, 'images') }, { images: [img('live', PIC1)] });
  const origins: unknown[] = [];
  y.on('afterTransaction', (tr: Y.Transaction) => origins.push(tr.origin));
  assert.equal(collectBlobs(y, T0), 0, 'right after the removal: nothing deleted');
  assert.ok(blobs.has(shaOf(PIC2)), 'the bytes are kept');
  assert.equal(marks.get(shaOf(PIC2)), T0, 'and marked with the time');
  assert.equal(marks.has(shaOf(PIC1)), false, 'a named picture is never marked');
  assert.deepEqual(origins, [BLOB_ORIGIN]);
  assert.equal(collectBlobs(y, T0 + BLOB_GRACE_MS - 1), 0, 'not yet a day');
  assert.equal(marks.get(shaOf(PIC2)), T0, 'a later collect keeps the first mark');
  // the mark is part of the book's stored state: a copy (another tab, a reload) holds it and counts the same day
  const copy = new Y.Doc();
  applyBookState(copy, encodeBookState(y));
  assert.equal(copy.getMap(BLOB_MARKS).get(shaOf(PIC2)), T0);
  assert.equal(collectBlobs(copy, T0 + BLOB_GRACE_MS), 1, 'a day later, on any doc holding the mark');
  assert.equal(collectBlobs(y, T0 + BLOB_GRACE_MS), 1);
  assert.equal(blobs.has(shaOf(PIC2)), false);
  assert.equal(marks.has(shaOf(PIC2)), false, 'the mark goes with the bytes');
  assert.equal(exportBook(y).images[0].data, PIC1);

  // a mark is cleared by a new reference: the write that names the picture again clears it at once
  writeChanges(y, { images: get(y, 'images') }, { images: [] });
  assert.equal(collectBlobs(y, T0), 0);
  assert.equal(marks.get(shaOf(PIC1)), T0);
  writeChanges(y, { images: get(y, 'images') }, { images: [img('back', PIC1)] });
  assert.equal(marks.has(shaOf(PIC1)), false, 'the write that names it clears the mark');
  assert.equal(collectBlobs(y, T0 + 2 * BLOB_GRACE_MS), 0, 'and a later collect deletes nothing');
  assert.equal(exportBook(y).images[0].data, PIC1);

  // ... and a reference that arrives from another doc clears it at the next collect
  const z = new Y.Doc();
  applyBookState(z, encodeBookState(y));
  writeChanges(y, { images: get(y, 'images') }, { images: [] });
  assert.equal(collectBlobs(y, T0), 0);
  assert.equal(marks.get(shaOf(PIC1)), T0);
  writeChanges(z, { images: get(z, 'images') }, { images: [img('back', PIC1), img('again-z', PIC1)] }); // z never saw the removal
  applyBookState(y, encodeBookState(z));
  assert.deepEqual((exportBook(y).images as Rec[]).map((i) => i.id), ['again-z'], 'z\'s new reference arrived');
  assert.equal(collectBlobs(y, T0 + 2 * BLOB_GRACE_MS), 0, 'named again: nothing deleted');
  assert.equal(marks.has(shaOf(PIC1)), false, 'and the mark is cleared');
});

test('two-phase collect (R17): B drops a pooled picture and collects; A\'s concurrent snapshot naming it keeps it on every doc, a third that heard B\'s collect first and a fresh device included', () => {
  // The review's probe P2, as a relay sends updates (incremental), with every doc guarded. Before R17 only A, hearing
  // B's delete, could put the bytes back; C (which heard B first) and a fresh device never could.
  for (const [ca, cb] of [[1, 2], [2, 1]] as const) {
    const { book, pics } = pooledBook(1);
    const sha = shaOf(pics[0]!);
    const [a, b, c] = [ca, cb, 3].map((id) => {
      const d = new Y.Doc();
      d.clientID = id;
      return d;
    }) as [Y.Doc, Y.Doc, Y.Doc];
    importBook(book, a);
    applyBookState(b, encodeBookState(a));
    applyBookState(c, encodeBookState(a));
    guard(a, b, c);
    const fromA: Uint8Array[] = [], fromB: Uint8Array[] = [];
    a.on('update', (u: Uint8Array, o: unknown) => { if (o !== 'relay') fromA.push(u); });
    b.on('update', (u: Uint8Array, o: unknown) => { if (o !== 'relay') fromB.push(u); });
    const h0 = get(a, 'history');
    writeChanges(a, { history: h0 }, { history: [...h0, snap('s2', { sections: [], images: [{ ref: 'old0', pool: 0 }] })] });
    dropAll(b, h0);
    assert.equal(collectBlobs(b, T0), 0, 'B\'s collect right after the removal deletes nothing');
    const relay = (to: Y.Doc, us: Uint8Array[]) => us.forEach((u) => Y.applyUpdate(to, u, 'relay'));
    relay(c, fromB); // C hears B's collect first (it names nothing then)
    relay(c, fromA); // then A's snapshot
    relay(b, fromA);
    relay(a, fromB);
    const fresh = new Y.Doc();
    fresh.clientID = 4;
    guard(fresh);
    applyBookState(fresh, { spine: Y.mergeUpdates([Y.encodeStateAsUpdate(b), Y.encodeStateAsUpdate(c)]), bodies: encodeBookState(b).bodies });
    for (const [name, d] of [['A', a], ['B', b], ['C', c], ['fresh', fresh]] as const) {
      const out = exportBook(d);
      assert.deepEqual((out.history as Rec[]).map((e) => e.id), ['s2'], `clients ${ca}/${cb} ${name}`);
      assert.equal(out.historyPool.images[0].data, pics[0], `clients ${ca}/${cb} ${name}: the pooled picture reads with its bytes`);
      // a day later, on any of them: the picture is named, so nothing is deleted and the mark is cleared
      assert.equal(collectBlobs(d, T0 + 2 * BLOB_GRACE_MS), 0, `clients ${ca}/${cb} ${name}`);
      assert.ok(d.getMap(BLOBS).has(sha));
      assert.equal(d.getMap(BLOB_MARKS).has(sha), false);
    }
  }
});

test('the window left after R17 (pinned): a name that stays unseen for more than a day; the namer\'s own doc repairs when it hears the delete, and only it can', () => {
  // A pools the picture in a snapshot and goes away (offline) before it syncs. B drops it; B's collects a day apart
  // delete it (A's name is still unseen). C hears B's delete. Nothing can be done on B or C: neither names the picture
  // when the delete arrives. When A comes back it hears the delete while it still holds the bytes and names them, sets
  // them again (keepReferencedBlobs), and every doc reads them. Had A's copy been lost before it synced, the bytes
  // would be gone: the stated limit (ENGINEERING.md, Task 12).
  for (const [ca, cb] of [[1, 2], [2, 1]] as const) {
    const { book, pics } = pooledBook(1);
    const sha = shaOf(pics[0]!);
    const [a, b, c] = [ca, cb, 3].map((id) => {
      const d = new Y.Doc();
      d.clientID = id;
      return d;
    }) as [Y.Doc, Y.Doc, Y.Doc];
    importBook(book, a);
    applyBookState(b, encodeBookState(a));
    applyBookState(c, encodeBookState(a));
    guard(a, b, c);
    const h0 = get(a, 'history');
    writeChanges(a, { history: h0 }, { history: [...h0, snap('s2', { sections: [], images: [{ ref: 'old0', pool: 0 }] })] }); // A, offline
    dropAll(b, h0);
    assert.equal(collectLater(b), 1, 'a day apart, A still unseen: B deletes it');
    applyBookState(c, encodeBookState(b));
    assert.equal(c.getMap(BLOBS).has(sha), false, 'C heard the delete, names nothing: no repair');
    // A comes back: it hears B's delete first (relay order), repairs; then everyone hears A
    applyBookState(a, encodeBookState(b));
    assert.ok(a.getMap(BLOBS).has(sha), 'A repaired from the deletion\'s old value');
    applyBookState(b, encodeBookState(a));
    applyBookState(c, encodeBookState(a));
    for (const [name, d] of [['A', a], ['B', b], ['C', c]] as const) {
      assert.equal(exportBook(d).historyPool.images[0].data, pics[0], `clients ${ca}/${cb} ${name}`);
    }
  }
});

/* ---- research, notes, audio ---- */

test('two research files at once; two notebook notes at once; two audio.include flags for two sections at once: all kept', () => {
  const { a, b, base } = twoWriters(fixture('reads-you.json'));
  assert.equal('research' in base && 'notebook' in base, false, 'both containers absent in the base');
  const file = (id: string, data: string): Rec => ({ id, name: `${id}.txt`, mediaType: 'text/plain', bytes: data.length, data });
  setMetaValue(a, 'research', { files: [file('r-a', b64('research from A'))] });
  setMetaValue(b, 'research', { files: [file('r-b', b64('research from B'))] });
  setMetaValue(a, 'notebook', { notes: [{ id: 'n-a', title: 'A', body: 'a' }] });
  setMetaValue(b, 'notebook', { notes: [{ id: 'n-b', title: 'B', body: 'b' }] });
  const secs = base.sections as Rec[];
  const audio = get(a, 'audio');
  writeChanges(a, { audio }, { audio: { ...audio, include: { ...audio.include, [secs[1]!.id]: true } } });
  writeChanges(b, { audio }, { audio: { ...audio, include: { ...audio.include, [secs[2]!.id]: false } } });
  const out = settle(a, b);
  assert.deepEqual((out.research.files as Rec[]).map((f) => f.id).sort(), ['r-a', 'r-b']);
  assert.deepEqual((out.notebook.notes as Rec[]).map((n) => n.id).sort(), ['n-a', 'n-b']);
  assert.equal(out.audio.include[secs[1]!.id], true);
  assert.equal(out.audio.include[secs[2]!.id], false);
});

/* ---- History ---- */

/** A book with one live picture and a History of two snapshots whose pair splits (the pool holds only what they name). */
function splitBook(): Rec {
  const book = fixture('reads-you.json');
  book.images = [img('live', PIC1)];
  book.history = [
    snap('s1', { sections: [], images: [{ ref: 'live' }, { ref: 'gone', pool: 0 }] }),
    snap('s2', { sections: [], images: [{ ref: 'gone', pool: 0 }], cover: { ref: 'cv', pool: 0 } }),
  ];
  book.historyPool = { images: [img('gone', PIC2)], fonts: [], covers: [img('cv', PIC3)] };
  return book;
}
/** The same, plus a pool image no snapshot names: the pair does not split, so it is stored whole. */
function wholeBook(): Rec {
  const book = splitBook();
  book.historyPool.images.push(img('unused', PIC4));
  return book;
}
const validPair = (out: Rec): void => {
  assert.ok(splitHistory(out.history, out.historyPool), 'the exported pair splits again, so it is a valid pair');
};

test('two History snapshots taken at once (split mode): both entries, export recombines a valid pair (splitHistory of it is not null)', () => {
  const book = splitBook();
  assert.ok(splitHistory(book.history, book.historyPool));
  const { a, b } = twoWriters(book);
  assert.equal(a.getMap(LAYOUT).get('history'), 'split');
  const h0 = get(a, 'history');
  // each snapshot names the live picture and one stored in the pool (A a new pool picture, B the cover already there)
  const sA = snap('s-a', { sections: [], images: [{ ref: 'live' }, { ref: 'gone', pool: 0 }] });
  const sB = snap('s-b', { sections: [], images: [{ ref: 'live' }], cover: { ref: 'cv', pool: 0 } });
  assert.deepEqual(writeChanges(a, { history: h0 }, { history: [...h0, sA] }), ['history']);
  assert.deepEqual(writeChanges(b, { history: h0 }, { history: [...h0, sB] }), ['history']);
  const out = settle(a, b);
  const ids = (out.history as Rec[]).map((e) => e.id);
  assert.deepEqual(ids.slice(0, 2), ['s1', 's2']);
  assert.deepEqual(ids.slice(2).sort(), ['s-a', 's-b']);
  validPair(out);
  assert.equal(a.getMap(LAYOUT).get('history'), 'split');
  assert.equal(b.getMap(LAYOUT).get('history'), 'split');
});

test('two History snapshots at once in a whole-mode book: one pair wins, and the export is a valid pair (stated, not merged)', () => {
  const book = wholeBook();
  assert.equal(splitHistory(book.history, book.historyPool), null);
  const { a, b } = twoWriters(book);
  assert.equal(a.getMap(LAYOUT).get('history'), 'whole');
  const h0 = get(a, 'history');
  const sA = snap('s-a', { sections: [], images: [{ ref: 'live' }] });
  const sB = snap('s-b', { sections: [], images: [{ ref: 'live' }] });
  writeChanges(a, { history: h0 }, { history: [...h0, sA] });
  writeChanges(b, { history: h0 }, { history: [...h0, sB] });
  const out = settle(a, b);
  const ids = (out.history as Rec[]).map((e) => e.id);
  assert.ok(
    JSON.stringify(ids) === JSON.stringify(['s1', 's2', 's-a']) || JSON.stringify(ids) === JSON.stringify(['s1', 's2', 's-b']),
    `one writer's whole pair wins, the other's snapshot is not merged in: ${ids}`,
  );
  // a valid pair: every {ref, pool} stand-in resolves in the pool, and the pool is the one the book had
  const pool = out.historyPool as Rec;
  for (const e of out.history as Rec[])
    for (const im of (e.chopDoc.images ?? []) as Rec[]) if (typeof im.pool === 'number') assert.ok(pool.images[im.pool], `${e.id}: ${im.ref} resolves`);
  assert.equal(JSON.stringify(pool), JSON.stringify(wholeBook().historyPool));
  assert.equal(a.getMap(LAYOUT).get('history'), 'whole');
});

test('WHOLE-MODE LIMIT (Task 3 M1, pinned; see ENGINEERING.md limits): a snapshot added in split mode loses to a write that goes whole at once', () => {
  // A adds s3 (a split write into the stored list); B writes a pool that no longer splits (a pool image no snapshot
  // names), which replaces the stored list with the two JSON values. B's replacement wins over A's element: both docs
  // export s1, s2 whole, and s3 is gone. Silent, and not merged: the documented limit of whole mode.
  const { a, b } = twoWriters(splitBook());
  const h0 = get(a, 'history'), p0 = get(a, 'historyPool');
  const s3 = snap('s3', { sections: [], images: [{ ref: 'live' }] });
  writeChanges(a, { history: h0 }, { history: [...h0, s3] });
  writeChanges(b, { historyPool: p0 }, { historyPool: { ...p0, images: [...p0.images, img('unused', PIC4)] } });
  const out = settle(a, b);
  assert.deepEqual((out.history as Rec[]).map((e) => e.id), ['s1', 's2'], 's3 is gone');
  assert.equal(a.getMap(LAYOUT).get('history'), 'whole');
  assert.equal(out.historyPool.images.length, 2, 'B\'s pool write stands');
  // and the other client order (the split write holds the higher client id): the same, so the loser is not a matter of id
  const c = new Y.Doc();
  c.clientID = 9;
  importBook(splitBook(), c);
  const d = new Y.Doc();
  d.clientID = 1;
  applyBookState(d, encodeBookState(c));
  writeChanges(c, { history: h0 }, { history: [...h0, s3] });
  writeChanges(d, { historyPool: p0 }, { historyPool: { ...p0, images: [...p0.images, img('unused', PIC4)] } });
  const out2 = settle(c, d);
  assert.deepEqual((out2.history as Rec[]).map((e) => e.id), ['s1', 's2']);
});

/** A split store whose pool is in the shelf's order (covers, fonts, images; not the default images, fonts, covers). */
function shelfBook(): Rec {
  const book = fixture('reads-you.json');
  book.images = [img('live', PIC1)];
  book.history = [snap('s1', { sections: [], images: [{ ref: 'live' }, { ref: 'gone', pool: 0 }], cover: { ref: 'cv', pool: 0 } })];
  book.historyPool = { covers: [img('cv', PIC3)], fonts: [], images: [img('gone', PIC2)] };
  return book;
}
/** Two docs on the shelf book with the given client ids (A holds `ca`, B `cb`), and the base both read. */
function shelfPair(ca: number, cb: number): { a: Y.Doc; b: Y.Doc; h0: Rec[]; p0: Rec } {
  const a = new Y.Doc();
  a.clientID = ca;
  importBook(shelfBook(), a);
  const b = new Y.Doc();
  b.clientID = cb;
  applyBookState(b, encodeBookState(a));
  return { a, b, h0: get(a, 'history'), p0: get(a, 'historyPool') };
}
/** The History writes a writer can make from a split base (`tag` keeps two writers' snapshots apart):
 *  - add: a snapshot, the pool in the stored (shelf) order;
 *  - reorder: only the pool's key order changes, to the default order 1.0's histPack writes;
 *  - shelfsnap: a snapshot as the studio takes it after a shelf round trip (histPack: the pool in the default order);
 *  - rebase: a snapshot from a base that does not split (a writer that read the book while it was whole);
 *  - whole: the pair stops splitting (a pool font no snapshot names): the store goes whole;
 *  - wholesplit: two mode changes in a row: whole, then split again from its own state (the font dropped). */
const HISTORY_WRITES: Record<string, (d: Y.Doc, h0: Rec[], p0: Rec, tag: string) => void> = {
  add: (d, h0, _p0, tag) => void writeChanges(d, { history: h0 }, { history: [...h0, snap('add-' + tag, { sections: [], images: [{ ref: 'live' }] })] }),
  reorder: (d, _h0, p0) => void writeChanges(d, { historyPool: p0 }, { historyPool: { images: p0.images, fonts: p0.fonts, covers: p0.covers } }),
  shelfsnap: (d, h0, p0, tag) =>
    void writeChanges(d, { history: h0, historyPool: p0 }, {
      history: [...h0, snap('shelf-' + tag, { sections: [], images: [{ ref: 'live' }] })],
      historyPool: { images: p0.images, fonts: p0.fonts, covers: p0.covers },
    }),
  rebase: (d, h0, p0, tag) =>
    void writeChanges(d, { history: h0, historyPool: { ...p0, fonts: [img('unused', PIC4)] } }, { history: [...h0, snap('rep-' + tag, { sections: [], images: [{ ref: 'live' }] })], historyPool: p0 }),
  whole: (d, _h0, p0) => void writeChanges(d, { historyPool: p0 }, { historyPool: { ...p0, fonts: [img('unused', PIC4)] } }),
  wholesplit: (d, _h0, p0) => {
    writeChanges(d, { historyPool: p0 }, { historyPool: { ...p0, fonts: [img('unused', PIC4)] } });
    const p = get(d, 'historyPool');
    writeChanges(d, { historyPool: p }, { historyPool: { ...p, fonts: [] } });
  },
};
/** The kinds that change the mode, so replace the pair; every other kind writes in place. */
const REPLACES = new Set(['whole', 'wholesplit']);
/** The snapshot each kind adds, and the pool key order it writes. */
const ADDS: Record<string, string> = { add: 'add-', shelfsnap: 'shelf-', rebase: 'rep-' };
const SHELF_ORDER = ['covers', 'fonts', 'images'], DEFAULT_ORDER = ['images', 'fonts', 'covers'];
const ORDER_OF: Record<string, string[]> = { add: SHELF_ORDER, rebase: SHELF_ORDER, reorder: DEFAULT_ORDER, shelfsnap: DEFAULT_ORDER };
/** The doc agrees with itself: layout.history names the stored shape, and a split store holds its pool key order. */
function consistentHistory(d: Y.Doc, out: Rec, what: string): void {
  const h = d.getMap('meta').get('history');
  const split = h instanceof Y.Map && h.get('~list') === true;
  assert.equal(d.getMap(LAYOUT).get('history'), split ? 'split' : 'whole', `${what}: layout.history names the stored shape`);
  if (split) assert.deepEqual(historyPoolKeys(d), Object.keys(out.historyPool), `${what}: the pool key order is stored, inside the list`);
  noDanglingNames(out, what);
}

test('FINDING (fixed, R12): a split write from a base that did not split races a go-whole; both docs export exactly one writer\'s export, in both client orders', () => {
  // The race Task 4 found. A's writer base did not split, its after splits; B goes whole at the same moment. Before the
  // fix, A's write replaced meta.history without its layout keys; A (the higher client id) won meta.history while B's
  // layout changes stood (layout "whole", no pool key order): the pool exported in the default order, an export
  // neither wrote. Now a split store is always written in place (A's write lands against the store as it is), and
  // only a change of mode (split <-> whole) replaces meta.history, setting every key the pair is read from with it:
  // B's go-whole replaces the list A edited in place, in both client orders, and A wrote no layout key.
  for (const [ca, cb] of [[2, 1], [1, 2]] as const) {
    const solo = (kind: 'rebase' | 'whole'): string => {
      const w = shelfPair(ca, cb);
      HISTORY_WRITES[kind]!(w.a, w.h0, w.p0, kind === 'rebase' ? 'a' : 'b');
      return JSON.stringify(exportBook(w.a));
    };
    const intended = [solo('rebase'), solo('whole')];
    const { a, b, h0, p0 } = shelfPair(ca, cb);
    assert.deepEqual(historyPoolKeys(a), SHELF_ORDER);
    HISTORY_WRITES.rebase!(a, h0, p0, 'a');
    HISTORY_WRITES.whole!(b, h0, p0, 'b');
    const out = settle(a, b);
    assert.ok(intended.includes(JSON.stringify(out)), `clients ${ca}/${cb}: the export is one writer's export, byte for byte`);
    for (const d of [a, b]) consistentHistory(d, out, `clients ${ca}/${cb}`);
  }
});

test('R16 (review probe P1): A takes a snapshot in place with a new pool key order while B goes whole and then split again; both docs export one writer\'s export exactly, in both client orders', () => {
  // Before R16 the pool key order was a layout key: A's in-place set of it and B's later set were siblings (B's
  // go-whole had deleted the one both saw), settled by client id, while meta.history had only B as a setter. With A's
  // client id higher, both docs ended with B's list and A's key order. Now the order lives in the list map: B's new
  // list carries its own, and A's in-place edit of the old list goes with it.
  for (const [ca, cb] of [[2, 1], [1, 2]] as const) {
    const solo = (kind: 'shelfsnap' | 'wholesplit', tag: string): string => {
      const w = shelfPair(ca, cb);
      HISTORY_WRITES[kind]!(w.a, w.h0, w.p0, tag);
      return JSON.stringify(exportBook(w.a));
    };
    const intended = [solo('shelfsnap', 'a'), solo('wholesplit', 'b')];
    const { a, b, h0, p0 } = shelfPair(ca, cb);
    HISTORY_WRITES.shelfsnap!(a, h0, p0, 'a');
    HISTORY_WRITES.wholesplit!(b, h0, p0, 'b');
    const out = settle(a, b);
    assert.ok(intended.includes(JSON.stringify(out)), `clients ${ca}/${cb}: one writer's export, byte for byte (got pool keys ${Object.keys(out.historyPool)})`);
    for (const d of [a, b]) consistentHistory(d, out, `clients ${ca}/${cb}`);
  }
});

test('R18 (review probe P3): a writer whose base was whole writes in place against only the snapshots its base held; a snapshot that reached its doc later stays, in both client orders', () => {
  for (const [ca, cb] of [[1, 2], [2, 1]] as const) {
    const book = fixture('reads-you.json');
    book.images = [img('live', PIC1)];
    book.history = [snap('s1', { sections: [], images: [{ ref: 'live' }, { ref: 'gone', pool: 0 }] })];
    book.historyPool = { images: [img('gone', PIC2)], fonts: [img('unused', PIC4)], covers: [] };
    const a = new Y.Doc();
    a.clientID = ca;
    importBook(book, a);
    const b = new Y.Doc();
    b.clientID = cb;
    applyBookState(b, encodeBookState(a));
    assert.equal(a.getMap(LAYOUT).get('history'), 'whole');
    const hA = get(a, 'history'), pA = get(a, 'historyPool'); // A reads its base while the book is whole
    // B makes the store split, then adds b1; both reach A's doc before A writes
    writeChanges(b, { historyPool: get(b, 'historyPool') }, { historyPool: { ...get(b, 'historyPool'), fonts: [] } });
    const hB = get(b, 'history');
    writeChanges(b, { history: hB }, { history: [...hB, snap('b1', { sections: [], images: [{ ref: 'live' }] })] });
    applyBookState(a, encodeBookState(b));
    assert.deepEqual((exportBook(a).history as Rec[]).map((e) => e.id), ['s1', 'b1']);
    // A writes from its (whole) base: a1, and the pool without the unused font (its after splits)
    writeChanges(a, { history: hA, historyPool: pA }, { history: [...hA, snap('a1', { sections: [], images: [{ ref: 'live' }] })], historyPool: { ...pA, fonts: [] } });
    const out = settle(a, b);
    // b1 stays; a1 goes right after its nearest earlier snapshot in A's list (s1), the door's rule for a new element
    assert.deepEqual((out.history as Rec[]).map((e) => e.id), ['s1', 'a1', 'b1'], `clients ${ca}/${cb}: b1, which A never read, stays`);
    validPair(out);
    for (const d of [a, b]) consistentHistory(d, out, `clients ${ca}/${cb}`);
    // and what A's base did hold, A can still remove: from the same whole base, dropping s1 removes s1 only
    const c = new Y.Doc();
    c.clientID = ca;
    importBook(book, c);
    const d2 = new Y.Doc();
    d2.clientID = cb;
    applyBookState(d2, encodeBookState(c));
    const hC = get(c, 'history'), pC = get(c, 'historyPool');
    writeChanges(d2, { historyPool: get(d2, 'historyPool') }, { historyPool: { ...get(d2, 'historyPool'), fonts: [] } });
    const hD = get(d2, 'history');
    writeChanges(d2, { history: hD }, { history: [...hD, snap('b1', { sections: [], images: [{ ref: 'live' }] })] });
    applyBookState(c, encodeBookState(d2));
    writeChanges(c, { history: hC, historyPool: pC }, { history: [], historyPool: { images: [], fonts: [], covers: [] } });
    const out2 = settle(c, d2);
    assert.deepEqual((out2.history as Rec[]).map((e) => e.id), ['b1'], `clients ${ca}/${cb}: s1 (in the base) goes, b1 (not in it) stays`);
  }
});

test('R14: two snapshots taken at once right after a shelf round trip (shelf-ordered pool, each written in histPack\'s default order) both survive; both docs export identically, in both client orders', () => {
  for (const [ca, cb] of [[1, 2], [2, 1]] as const) {
    const { a, b, h0, p0 } = shelfPair(ca, cb);
    HISTORY_WRITES.shelfsnap!(a, h0, p0, 'a');
    HISTORY_WRITES.shelfsnap!(b, h0, p0, 'b');
    const out = settle(a, b);
    assert.deepEqual((out.history as Rec[]).map((e) => e.id).slice(0, 1), ['s1']);
    assert.deepEqual((out.history as Rec[]).map((e) => e.id).slice(1).sort(), ['shelf-a', 'shelf-b'], `clients ${ca}/${cb}: both snapshots`);
    assert.deepEqual(Object.keys(out.historyPool), DEFAULT_ORDER, 'the pool in the order both wrote');
    validPair(out);
    for (const d of [a, b]) {
      assert.equal(d.getMap(LAYOUT).get('history'), 'split');
      consistentHistory(d, out, `clients ${ca}/${cb}`);
    }
  }
});

test('R12 + R14 + R16: every pair of History writes from one split base, in both client orders: a mode change wins as one writer\'s export; any other pair merges in place, every snapshot kept', () => {
  const kinds = Object.keys(HISTORY_WRITES);
  let runs = 0;
  for (const ka of kinds)
    for (const kb of kinds)
      for (const [ca, cb] of [[1, 2], [2, 1]] as const) {
        const what = `A ${ka} (client ${ca}) / B ${kb} (client ${cb})`;
        const { a, b, h0, p0 } = shelfPair(ca, cb);
        HISTORY_WRITES[ka]!(a, h0, p0, 'a');
        HISTORY_WRITES[kb]!(b, h0, p0, 'b');
        const out = settle(a, b);
        for (const d of [a, b]) consistentHistory(d, out, what);
        if (REPLACES.has(ka) || REPLACES.has(kb)) {
          // a change of mode replaces the pair: exactly one replacing writer's export (an in-place write loses to it)
          const solos = [ka, kb].filter((k) => REPLACES.has(k)).map((k) => {
            const w = shelfPair(ca, cb);
            HISTORY_WRITES[k]!(w.a, w.h0, w.p0, 'x');
            return JSON.stringify(exportBook(w.a));
          });
          assert.ok(solos.includes(JSON.stringify(out)), `${what}: a replacing writer's export, byte for byte`);
        } else {
          const ids = (out.history as Rec[]).map((e) => e.id);
          const want = ['s1', ...[ka in ADDS ? ADDS[ka] + 'a' : null, kb in ADDS ? ADDS[kb] + 'b' : null].filter((x): x is string => x !== null)];
          assert.deepEqual([...ids].sort(), [...want].sort(), `${what}: every snapshot kept`);
          assert.equal(ids[0], 's1');
          assert.ok([ORDER_OF[ka], ORDER_OF[kb]].some((o) => JSON.stringify(o) === JSON.stringify(Object.keys(out.historyPool))), `${what}: one writer's pool key order`);
          validPair(out);
        }
        runs++;
      }
  assert.equal(runs, kinds.length * kinds.length * 2);
});

test('R12: every pair of History writes from one whole base (go split, or add a snapshot staying whole), in both client orders: one writer\'s export, byte for byte', () => {
  const WHOLE_WRITES: Record<string, (d: Y.Doc, h0: Rec[], p0: Rec, tag: string) => void> = {
    tosplit: (d, _h0, p0) => void writeChanges(d, { historyPool: p0 }, { historyPool: { ...p0, images: p0.images.filter((i: Rec) => i.id !== 'unused') } }),
    wholeadd: (d, h0, _p0, tag) => void writeChanges(d, { history: h0 }, { history: [...h0, snap('w-' + tag, { sections: [], images: [{ ref: 'live' }] })] }),
  };
  const pair = (ca: number, cb: number) => {
    const a = new Y.Doc();
    a.clientID = ca;
    importBook(wholeBook(), a);
    const b = new Y.Doc();
    b.clientID = cb;
    applyBookState(b, encodeBookState(a));
    return { a, b, h0: get(a, 'history'), p0: get(a, 'historyPool') };
  };
  let runs = 0;
  for (const ka of Object.keys(WHOLE_WRITES))
    for (const kb of Object.keys(WHOLE_WRITES))
      for (const [ca, cb] of [[1, 2], [2, 1]] as const) {
        const what = `A ${ka} (client ${ca}) / B ${kb} (client ${cb})`;
        const solo = (kind: string, tag: string): string => {
          const w = pair(ca, cb);
          WHOLE_WRITES[kind]!(w.a, w.h0, w.p0, tag);
          return JSON.stringify(exportBook(w.a));
        };
        const intended = [solo(ka, 'a'), solo(kb, 'b')];
        const { a, b, h0, p0 } = pair(ca, cb);
        assert.equal(a.getMap(LAYOUT).get('history'), 'whole');
        WHOLE_WRITES[ka]!(a, h0, p0, 'a');
        WHOLE_WRITES[kb]!(b, h0, p0, 'b');
        const out = settle(a, b);
        assert.ok(intended.includes(JSON.stringify(out)), `${what}: one writer's export, byte for byte`);
        for (const d of [a, b]) consistentHistory(d, out, what);
        runs++;
      }
  assert.equal(runs, 8);
});

test('HAZARD (Task 2, pinned, reported): a snapshot taken in A naming a picture B replaces at the same moment restores B\'s new picture', () => {
  // A's snapshot names {ref: "live"}: the picture by id, not by content. B replaces the picture under that id. After the
  // merge the snapshot (taken against the old picture) resolves to the new one: nothing of the old picture is kept.
  const { a, b } = twoWriters(splitBook());
  const h0 = get(a, 'history');
  const s3 = snap('s3', { sections: [], images: [{ ref: 'live' }] });
  writeChanges(a, { history: h0 }, { history: [...h0, s3] });
  writeChanges(b, { images: get(b, 'images') }, { images: [img('live', PIC4)] });
  const out = settle(a, b);
  assert.equal(out.images.find((i: Rec) => i.id === 'live').data, PIC4, 'B\'s new picture');
  const kept = (out.history as Rec[]).find((e) => e.id === 's3')!;
  assert.deepEqual(kept.chopDoc.images, [{ ref: 'live' }], 'the snapshot still just says "live"');
  assert.equal((out.historyPool.images as Rec[]).some((i) => i.data === PIC1), false, 'the old picture is nowhere in the book');
  assert.equal([...a.getMap(BLOBS).keys()].includes(shaOf(PIC1)), true, 'its bytes are still in blobs until the next collect');
  assert.equal(collectLater(a), 1, 'and that collect lets them go');
});

/* ---- chapter text, section fields ---- */

test('a chapter typed in A while B changes that chapter\'s title: both', () => {
  const { a, b, base } = twoWriters(fixture('reads-you.json'));
  const [i] = contentIndexes(base);
  const text = base.sections[i!].content + '\n\nA line typed in A, *once*.';
  prosemirrorToYXmlFragment(toDoc(text), bodyFragment(a, sectionKeys(a)[i!]!)!);
  secMap(b, i!).set('title', 'Retitled in B');
  const out = settle(a, b);
  assert.equal(out.sections[i!].content, text);
  assert.equal(out.sections[i!].title, 'Retitled in B');
  const expect = structuredClone(base);
  expect.sections[i!].content = text;
  expect.sections[i!].title = 'Retitled in B';
  assert.equal(JSON.stringify(out), JSON.stringify(expect));
});

test('Poem Mode switched on in A while B sets the same chapter\'s verseAlign: both (revision 9; R9 relaxed compare: two new fields on one section)', () => {
  const { a, b, base } = twoWriters(fixture('reads-you.json'));
  const [i] = contentIndexes(base);
  assert.equal('mode' in base.sections[i!] || 'verseAlign' in base.sections[i!], false);
  secMap(a, i!).set('mode', 'verse');
  secMap(b, i!).set('verseAlign', 'left');
  const out = settle(a, b, { relaxed: true }); // R9: A adds `mode`, B adds `verseAlign`; the two exports may order them differently
  assert.equal(out.sections[i!].mode, 'verse');
  assert.equal(out.sections[i!].verseAlign, 'left');
  assert.equal(out.sections[i!].content, base.sections[i!].content, 'the chapter text is untouched');
  assert.deepEqual(Object.keys(out.sections[i!]).sort(), [...Object.keys(base.sections[i!]), 'mode', 'verseAlign'].sort());
  // the fields are present in the same order as the base for every field the base had
  assert.deepEqual(Object.keys(out.sections[i!]).filter((k) => k in base.sections[i!]), Object.keys(base.sections[i!]));
});

test('Across chosen in A (plateFit "across") while B changes the same chapter\'s backdropId: both stored (rev 2026-11-28)', () => {
  const book = fixture('lantern-coast-book-one.json');
  const [i] = contentIndexes(book);
  book.sections[i!].plateId = book.images[0].id;
  book.sections[i!].plateFit = 'whole';
  book.sections[i!].backdropId = book.images[1].id;
  const { a, b, base } = twoWriters(book);
  secMap(a, i!).set('plateFit', 'across'); // existing field replaced: the key order stays, byte-identical compare
  secMap(b, i!).set('backdropId', book.images[2].id);
  const out = settle(a, b);
  assert.equal(out.sections[i!].plateFit, 'across');
  assert.equal(out.sections[i!].backdropId, book.images[2].id, 'the backdrop is stored (set aside while across), not deleted');
  assert.equal(out.sections[i!].plateId, book.images[0].id);
  const expect = structuredClone(base);
  expect.sections[i!].plateFit = 'across';
  expect.sections[i!].backdropId = book.images[2].id;
  assert.equal(JSON.stringify(out), JSON.stringify(expect));

  // plateFit not in the base: A adds `plateFit`; B replaces `backdropId`, which the fixture's section already holds.
  // Only one writer adds a field, so the key order is decided by one writer: byte-identical compare (R9 does not apply)
  const book2 = fixture('lantern-coast-book-one.json');
  book2.sections[i!].plateId = book2.images[0].id;
  assert.ok('backdropId' in book2.sections[i!] && !('plateFit' in book2.sections[i!]));
  const w = twoWriters(book2);
  secMap(w.a, i!).set('plateFit', 'across');
  secMap(w.b, i!).set('backdropId', book2.images[1].id);
  const out2 = settle(w.a, w.b);
  assert.equal(out2.sections[i!].plateFit, 'across');
  assert.equal(out2.sections[i!].backdropId, book2.images[1].id);
});

test('the cover pan and zoom (coverRecipe.bgFocus / bgZoom): two writers move different parts and both stay; two who first create bgFocus at once keep one (stated limit)', () => {
  const book = fixture('lantern-coast-book-one.json');
  book.coverRecipe = { ...book.coverRecipe, bgFocus: { x: 0.5, y: 0.5 } };
  const w = twoWriters(book);
  // A pans x, B pans y of the existing bgFocus: both kept (a nested map, merged field by field)
  const cr = get(w.a, 'coverRecipe');
  writeChanges(w.a, { coverRecipe: cr }, { coverRecipe: { ...cr, bgFocus: { ...cr.bgFocus, x: 0.25 } } });
  writeChanges(w.b, { coverRecipe: cr }, { coverRecipe: { ...cr, bgFocus: { ...cr.bgFocus, y: 0.75 } } });
  const out = settle(w.a, w.b);
  assert.deepEqual(out.coverRecipe.bgFocus, { x: 0.25, y: 0.75 });

  // bgFocus in A, bgZoom in B: both new fields on one meta object. Byte-identical compare: a meta object's field order
  // is its stored `~keys` (one writer's list wins, a field missing from it goes after, sorted), the same on every doc
  const w2 = twoWriters(fixture('lantern-coast-book-one.json'));
  const cr2 = get(w2.a, 'coverRecipe');
  assert.equal('bgFocus' in cr2 || 'bgZoom' in cr2, false);
  writeChanges(w2.a, { coverRecipe: cr2 }, { coverRecipe: { ...cr2, bgFocus: { x: 0.2, y: 0.8 } } });
  writeChanges(w2.b, { coverRecipe: cr2 }, { coverRecipe: { ...cr2, bgZoom: 1.6 } });
  const out2 = settle(w2.a, w2.b);
  assert.deepEqual(out2.coverRecipe.bgFocus, { x: 0.2, y: 0.8 });
  assert.equal(out2.coverRecipe.bgZoom, 1.6);

  // both create bgFocus at once (the stated "first creation deeper down" limit): one whole bgFocus wins, the same on both
  const w3 = twoWriters(fixture('lantern-coast-book-one.json'));
  const cr3 = get(w3.a, 'coverRecipe');
  writeChanges(w3.a, { coverRecipe: cr3 }, { coverRecipe: { ...cr3, bgFocus: { x: 0.1, y: 0.1 } } });
  writeChanges(w3.b, { coverRecipe: cr3 }, { coverRecipe: { ...cr3, bgFocus: { x: 0.9, y: 0.9 } } });
  const out3 = settle(w3.a, w3.b);
  const f = out3.coverRecipe.bgFocus;
  assert.ok(JSON.stringify(f) === '{"x":0.1,"y":0.1}' || JSON.stringify(f) === '{"x":0.9,"y":0.9}', `one writer's bgFocus, whole: ${JSON.stringify(f)}`);
});
