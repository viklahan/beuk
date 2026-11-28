import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as Y from 'yjs';
import { prosemirrorToYXmlFragment } from 'y-prosemirror';
import { fixturePath } from './book-fixtures.js';
import { toDoc } from '../src/book/editor/convert.js';
import {
  BLOBS, LAYOUT, applyBookState, collectBlobs, encodeBookState, exportBook, getMetaValue, importBook, setMetaValue, writeChanges,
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
   the tests that have the two writers each ADD a different field to the same object use the relaxed form: the two docs
   may then export those fields in different key orders (v2 does the same today; accepted limit, ruling R9). Those are
   marked "R9" in their names; every other test is byte-identical. */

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
  assert.ok(out.printTrim === '5x8' || out.printTrim === '8.5x11', `one of the two writes: ${out.printTrim}`);
  assert.equal(out.printTrim, exportBook(a).printTrim);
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
  assert.equal(collectBlobs(b), 1, 'B let go of the picture nothing names any more');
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
  // B) deletes them at the same moment. A write that puts a picture's name into a new entry sets the picture's bytes
  // again in the same transaction: a new blobs entry B's delete never saw, so it outlives that delete.
  for (const [ca, cb] of [[1, 2], [2, 1]] as const) {
    const book = fixture('reads-you.json');
    book.images = [img('old', PIC1)];
    const a = new Y.Doc();
    a.clientID = ca;
    importBook(book, a);
    const b = new Y.Doc();
    b.clientID = cb;
    applyBookState(b, encodeBookState(a));
    let sent = 0;
    const count = (u: Uint8Array) => (sent += u.byteLength);
    a.on('update', count);
    writeChanges(a, { images: get(a, 'images') }, { images: [...get(a, 'images'), img('again-a', PIC1)] });
    a.off('update', count);
    assert.ok(sent > PIC1.length && sent < 2 * PIC1.length, `clients ${ca}/${cb}: the bytes are sent again once (${sent} bytes)`);
    writeChanges(b, { images: get(b, 'images') }, { images: [] });
    assert.equal(collectBlobs(b), 1, 'B let go of the picture nothing names in its state');
    const out = settle(a, b);
    assert.deepEqual((out.images as Rec[]).map((i) => i.id), ['again-a']);
    assert.equal(out.images[0].data, PIC1, `clients ${ca}/${cb}: the picture reads with its bytes`);
    for (const d of [a, b]) {
      assert.ok(d.getMap(BLOBS).has(shaOf(PIC1)), `clients ${ca}/${cb}: the bytes are in blobs`);
      assert.equal(collectBlobs(d), 0, 'and a later collect keeps them: they are named');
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

test('WHOLE-MODE PICTURE LIMIT (pinned, reported): a whole-mode History write keeping a pooled picture races a write that drops it and a collect; when the whole pair wins, that picture is named without its bytes', () => {
  // The one place HOLE's fix does not reach. A whole-mode pair is rewritten whole on every History write, and its
  // pictures' bytes are NOT set again with it (that would put every pooled picture into the update log on every
  // History write: 8.3x the log in the blobs budget test). So: A takes a snapshot in a whole-mode book (its pair still
  // names the pool picture "unused"); B drops "unused" from the pool (the pair now splits, B's write replaces it) and
  // collects its bytes. The pair that wins is decided by client id: when it is A's, "unused" is named and its bytes
  // are gone; when it is B's, nothing names it. Stated, not fixed: for V / controller ruling.
  const results: string[] = [];
  for (const [ca, cb] of [[2, 1], [1, 2]] as const) {
    const a = new Y.Doc();
    a.clientID = ca;
    importBook(wholeBook(), a);
    const b = new Y.Doc();
    b.clientID = cb;
    applyBookState(b, encodeBookState(a));
    assert.equal(a.getMap(LAYOUT).get('history'), 'whole');
    const h0 = get(a, 'history'), p0 = get(a, 'historyPool');
    writeChanges(a, { history: h0 }, { history: [...h0, snap('s3', { sections: [], images: [{ ref: 'live' }] })] });
    writeChanges(b, { historyPool: p0 }, { historyPool: { ...p0, images: p0.images.filter((i: Rec) => i.id !== 'unused') } });
    assert.equal(b.getMap(LAYOUT).get('history'), 'split');
    assert.equal(collectBlobs(b), 1, 'B lets go of the picture its pair no longer names');
    const out = settle(a, b);
    const unused = (out.historyPool.images as Rec[]).find((i) => i.id === 'unused');
    if (ca > cb) {
      assert.ok(unused, `clients ${ca}/${cb}: A's whole pair wins`);
      assert.equal(unused.data, 'beuk-pic:' + shaOf(PIC4), 'the limit: the pooled picture is named, its bytes are gone');
      results.push('lost');
    } else {
      assert.equal(unused, undefined, `clients ${ca}/${cb}: B's pair wins; nothing names the picture`);
      results.push('consistent');
    }
  }
  assert.deepEqual(results, ['lost', 'consistent']);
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
/** The History writes a writer can make from that base: add a snapshot in place (split, same pool order); change only
 *  the pool's key order (to the default order 1.0's histPack writes); replace the stored list (the writer's base does
 *  not split, its after does); go whole (a pool font no snapshot names). `tag` keeps two writers' snapshots apart. */
const HISTORY_WRITES: Record<string, (d: Y.Doc, h0: Rec[], p0: Rec, tag: string) => void> = {
  add: (d, h0, _p0, tag) => void writeChanges(d, { history: h0 }, { history: [...h0, snap('add-' + tag, { sections: [], images: [{ ref: 'live' }] })] }),
  reorder: (d, _h0, p0) => void writeChanges(d, { historyPool: p0 }, { historyPool: { images: p0.images, fonts: p0.fonts, covers: p0.covers } }),
  replace: (d, h0, p0, tag) =>
    void writeChanges(d, { history: h0, historyPool: { ...p0, fonts: [img('unused', PIC4)] } }, { history: [...h0, snap('rep-' + tag, { sections: [], images: [{ ref: 'live' }] })], historyPool: p0 }),
  whole: (d, _h0, p0) => void writeChanges(d, { historyPool: p0 }, { historyPool: { ...p0, fonts: [img('unused', PIC4)] } }),
};
/** The doc agrees with itself: layout.history names the stored shape, and a split store holds its pool key order. */
function consistentHistory(d: Y.Doc, out: Rec, what: string): void {
  const split = d.getMap('meta').get('history') instanceof Y.Map;
  assert.equal(d.getMap(LAYOUT).get('history'), split ? 'split' : 'whole', `${what}: layout.history names the stored shape`);
  if (split) assert.deepEqual(d.getMap(LAYOUT).get('historyPoolKeys'), Object.keys(out.historyPool), `${what}: the pool key order is stored`);
}

test('FINDING (fixed, R12): a split write that replaces meta.history races a go-whole; both docs export exactly one writer\'s export, in both client orders', () => {
  // The race Task 4 found. A's writer base did not split (so its write replaces meta.history), its after splits; B goes
  // whole at the same moment. Before the fix, A (the higher client id) won meta.history while B's layout changes
  // stood (layout "whole", no pool key order): the pool exported in the default order, an export neither wrote.
  // Now every write that replaces meta.history writes layout.history and the pool key order with it, so whichever
  // write wins meta.history also wins the layout keys (Yjs settles concurrent sets of one key the same way on every
  // key), and a set beats a concurrent delete.
  for (const [ca, cb] of [[2, 1], [1, 2]] as const) {
    const solo = (kind: 'replace' | 'whole'): string => {
      const w = shelfPair(ca, cb);
      HISTORY_WRITES[kind]!(kind === 'replace' ? w.a : w.b, w.h0, w.p0, kind === 'replace' ? 'a' : 'b');
      return JSON.stringify(exportBook(kind === 'replace' ? w.a : w.b));
    };
    const intended = [solo('replace'), solo('whole')];
    const { a, b, h0, p0 } = shelfPair(ca, cb);
    assert.deepEqual(a.getMap(LAYOUT).get('historyPoolKeys'), ['covers', 'fonts', 'images']);
    HISTORY_WRITES.replace!(a, h0, p0, 'a');
    HISTORY_WRITES.whole!(b, h0, p0, 'b');
    const out = settle(a, b);
    assert.ok(intended.includes(JSON.stringify(out)), `clients ${ca}/${cb}: the export is one writer's export, byte for byte`);
    for (const d of [a, b]) consistentHistory(d, out, `clients ${ca}/${cb}`);
  }
});

test('R12: every pair of History writes where one side replaces (pool reorder, split replace, go whole) converges to one writer\'s export, in both client orders', () => {
  const kinds = Object.keys(HISTORY_WRITES);
  let runs = 0;
  for (const ka of kinds)
    for (const kb of kinds) {
      if (ka === 'add' && kb === 'add') continue; // two adds in place merge (both snapshots): the test above
      for (const [ca, cb] of [[1, 2], [2, 1]] as const) {
        const what = `A ${ka} (client ${ca}) / B ${kb} (client ${cb})`;
        const solo = (kind: string, tag: string): string => {
          const w = shelfPair(ca, cb);
          HISTORY_WRITES[kind]!(w.a, w.h0, w.p0, tag);
          return JSON.stringify(exportBook(w.a));
        };
        const intended = [solo(ka, 'a'), solo(kb, 'b')];
        const { a, b, h0, p0 } = shelfPair(ca, cb);
        HISTORY_WRITES[ka]!(a, h0, p0, 'a');
        HISTORY_WRITES[kb]!(b, h0, p0, 'b');
        const out = settle(a, b);
        assert.ok(intended.includes(JSON.stringify(out)), `${what}: the export is one writer's export, byte for byte`);
        if (a.getMap('meta').get('history') instanceof Y.Map) validPair(out);
        for (const d of [a, b]) consistentHistory(d, out, what);
        runs++;
      }
    }
  assert.equal(runs, 30);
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
  assert.equal(collectBlobs(a), 1, 'and that collect lets them go');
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

  // plateFit not in the base (R9 relaxed compare: A adds `plateFit`, B changes another field's presence by adding `backdropId`)
  const book2 = fixture('lantern-coast-book-one.json');
  book2.sections[i!].plateId = book2.images[0].id;
  const w = twoWriters(book2);
  secMap(w.a, i!).set('plateFit', 'across');
  secMap(w.b, i!).set('backdropId', book2.images[1].id);
  const out2 = settle(w.a, w.b, { relaxed: true });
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

  // bgFocus in A, bgZoom in B: both new fields on one object (R9 relaxed compare)
  const w2 = twoWriters(fixture('lantern-coast-book-one.json'));
  const cr2 = get(w2.a, 'coverRecipe');
  assert.equal('bgFocus' in cr2 || 'bgZoom' in cr2, false);
  writeChanges(w2.a, { coverRecipe: cr2 }, { coverRecipe: { ...cr2, bgFocus: { x: 0.2, y: 0.8 } } });
  writeChanges(w2.b, { coverRecipe: cr2 }, { coverRecipe: { ...cr2, bgZoom: 1.6 } });
  const out2 = settle(w2.a, w2.b, { relaxed: true });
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
