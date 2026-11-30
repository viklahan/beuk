import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import * as Y from 'yjs';
import { prosemirrorToYXmlFragment } from 'y-prosemirror';
import { fixturePath } from './book-fixtures.js';
import { readBook } from '../src/book/read.js';
import { toDoc } from '../src/book/editor/convert.js';
import {
  BLOBS, BookExportError, LAYOUT, META, applyBookState, collectBlobs, encodeBookState, exportBook, getMetaValue, importBook,
  BLOB_GRACE_MS, HISTORY_POOL_KEYS, historyPoolKeys, observeMetaKeys, picRefsInMeta, setMetaValue, writeChanges,
} from '../src/book/editor/model.js';
import { BODY_ROOT, attachBody, bodyDoc, bodyDocName, bodyFragment, bodyKeyOf, isBodyKnown, markBodyKnown, onBodyAttached } from '../src/book/editor/bodies.js';
import {
  MODEL, TEXT, escKey, insertSectionsAt, sectionByKey, sectionFields, sectionHasBody, sectionKeys, sectionMapHasBody, sectionPlain,
} from '../src/book/editor/sections.js';
import { exportBookV2, importBookV2, isModelV2OrV1, isV1, migrateSections } from '../src/book/editor/v2.js';
import { sha256Hex } from '../src/book/editor/sha256.js';
import { splitHistory } from '../src/book/editor/historyStore.js';

/* BEUK:editor-model-v3 — a book is a spine Y.Doc (every value, the sections' fields and order) plus one Y.Doc per
   chapter body. The exported book is byte-identical (JSON.stringify, key order included) to what readBook reads, for
   every fixture, directly and through the stored state; a v2 (or v1) Y.Doc reads exactly as before through v2.ts. */

type Rec = Record<string, any>;

function fixtureBooks(): { name: string; book: Rec }[] {
  const out: { name: string; book: Rec }[] = [];
  for (const dir of ['real', 'legacy'])
    for (const f of readdirSync(fixturePath(dir)).filter((x) => x.endsWith('.json')).sort())
      out.push({ name: `${dir}/${f}`, book: (JSON.parse(readFileSync(fixturePath(dir, f), 'utf8')) as Rec).book });
  return out;
}
const fixture = (dir: string, f: string): Rec => (JSON.parse(readFileSync(fixturePath(dir, f), 'utf8')) as Rec).book;

/** readBook mints a fresh bookId for a book without one (the bookid-missing step), so two reads of such a book differ there and only there. */
function sameMintedId(expected: Rec, actual: Rec, upgrades: string[]): Rec {
  if (!upgrades.includes('bookid-missing')) return expected;
  assert.match(String(actual.meta.bookId), /^urn:uuid:/);
  const e = structuredClone(expected);
  e.meta.bookId = actual.meta.bookId;
  return e;
}
const expectedOf = (book: unknown, actual: Rec): string => {
  const r = readBook(book);
  assert.equal(r.status, 'ok');
  return JSON.stringify(sameMintedId(r.book as unknown as Rec, actual, r.upgrades));
};
const contentIndexes = (book: Rec): number[] =>
  (book.sections as Rec[]).map((s, i) => (typeof s?.content === 'string' && s.content.length > 0 ? i : -1)).filter((i) => i >= 0);
/** A copy of the state as storage would give it back: fresh byte arrays. */
const copyState = (s: ReturnType<typeof encodeBookState>): ReturnType<typeof encodeBookState> => ({
  spine: new Uint8Array(s.spine),
  bodies: Object.fromEntries(Object.entries(s.bodies).map(([k, u]) => [k, new Uint8Array(u)])),
});
const sv = (d: Y.Doc): string => Buffer.from(Y.encodeStateVector(d)).toString('hex');
const b64 = (s: string): string => Buffer.from(s).toString('base64');
const PIC1 = b64('A picture: the harbour at dawn, every mast counted. '.repeat(40));
const PIC2 = b64('Another picture: the lighthouse, its lamp unlit. '.repeat(40));
const PIC3 = b64('A third picture: the ferry berth at low water. '.repeat(40));
const shaOf = (data: string): string => sha256Hex(new Uint8Array(Buffer.from(data, 'base64')));

test('byte-identical: exportBook(importBook(b)) === readBook(b).book for every real and legacy fixture (JSON.stringify, key order)', (t) => {
  let n = 0;
  for (const { name, book } of fixtureBooks()) {
    const imp = importBook(book);
    assert.equal(imp.status, 'ok', name);
    const out = exportBook(imp.ydoc);
    assert.equal(JSON.stringify(out), expectedOf(book, out), name);
    n++;
  }
  assert.equal(n, 25, '11 real + 14 legacy fixtures');
  t.diagnostic(`books ${n}`);
});

test('byte-identical through state: encodeBookState → applyBookState into fresh docs → exportBook, every fixture', () => {
  for (const { name, book } of fixtureBooks()) {
    const imp = importBook(book);
    const direct = JSON.stringify(exportBook(imp.ydoc));
    const s = copyState(encodeBookState(imp.ydoc));
    assert.equal(Object.keys(s.bodies).length, imp.bodies.size, `${name}: one stored body per chapter text`);
    const fresh = new Y.Doc();
    applyBookState(fresh, s);
    for (const k of Object.keys(s.bodies)) assert.ok(isBodyKnown(bodyDoc(fresh, k)!), `${name}: body ${k} known once received`);
    assert.equal(JSON.stringify(exportBook(fresh)), direct, name);
    // and a second copy of the copy
    const again = new Y.Doc();
    applyBookState(again, copyState(encodeBookState(fresh)));
    assert.equal(JSON.stringify(exportBook(again)), direct, `${name} (second copy)`);
  }
});

/* ---- the corpus, when there is one ---- */

const corpusDir = process.env.BEUK_BOOK_CORPUS;
function* backupFiles(dir: string): Generator<string> {
  for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) yield* backupFiles(full);
    else if (e.name.endsWith('.beuk-backup.json')) yield full;
  }
}

test(
  'the corpus (BEUK_BOOK_CORPUS), when set: the same; skipped with its reason when not',
  { skip: corpusDir ? false : 'BEUK_BOOK_CORPUS is not set: no corpus folder of *.beuk-backup.json to read (this is a skip, not a pass)' },
  (t) => {
    let n = 0;
    for (const file of backupFiles(corpusDir!)) {
      const name = path.relative(corpusDir!, file).split(path.sep).join('/');
      const env = JSON.parse(readFileSync(file, 'utf8')) as Rec;
      const imp = importBook(env);
      const out = exportBook(imp.ydoc);
      assert.equal(JSON.stringify(out), expectedOf(env.book, out), name);
      const fresh = new Y.Doc();
      applyBookState(fresh, copyState(encodeBookState(imp.ydoc)));
      assert.equal(JSON.stringify(exportBook(fresh)), JSON.stringify(out), `${name}: through state`);
      n++;
    }
    assert.ok(n > 0, 'no *.beuk-backup.json found under BEUK_BOOK_CORPUS');
    t.diagnostic(`corpus books ${n}`);
  },
);

/* ---- v2 (and v1) through v2.ts ---- */

/** A v1 Y.Doc, as 2.0 stored books before model v2: the sections in the `sections` Y.Array, each a Y.Map whose `body`
 *  is the chapter's fragment, no layout.model. */
function v1Doc(book: Rec): Y.Doc {
  const r = readBook(book);
  assert.equal(r.status, 'ok');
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
      if (typeof (s as Rec).content === 'string') prosemirrorToYXmlFragment(toDoc((s as Rec).content), m.get('body') as Y.XmlFragment);
    }
  });
  return d;
}

test('v2 → v3: exportBookV2(importBookV2(b)) === exportBook(importBook(exportBookV2(...))) for every fixture', () => {
  for (const { name, book } of fixtureBooks()) {
    const v2 = importBookV2(book).ydoc;
    assert.equal(v2.getMap(LAYOUT).get('model'), 2, `${name}: importBookV2 writes model 2, as today`);
    assert.ok(isModelV2OrV1(v2), name);
    const a = exportBookV2(v2);
    assert.equal(JSON.stringify(a), expectedOf(book, a), `${name}: v2 reads exactly as today`);
    const v3 = importBook(a).ydoc;
    assert.equal(isModelV2OrV1(v3), false, name);
    assert.equal(JSON.stringify(exportBook(v3)), JSON.stringify(a), name);
  }
  // an empty doc is neither
  assert.equal(isModelV2OrV1(new Y.Doc()), false);
});

test('v1 → v3: a v1 doc (sections in the Y.Array) reads through v2.ts as before, migrates to v2, and moves to v3 byte-identical', () => {
  for (const name of ['reads-you.json', 'lantern-coast-book-one.json']) {
    const book = fixture('real', name);
    const d = v1Doc(book);
    assert.ok(isV1(d), name);
    assert.ok(isModelV2OrV1(d), name);
    const a = exportBookV2(d);
    assert.equal(JSON.stringify(a), expectedOf(book, a), name);
    assert.equal(migrateSections(d), true);
    assert.equal(isV1(d), false);
    assert.ok(isModelV2OrV1(d));
    assert.equal(JSON.stringify(exportBookV2(d)), JSON.stringify(a), `${name}: after the v1 → v2 migration`);
    assert.equal(JSON.stringify(exportBook(importBook(a).ydoc)), JSON.stringify(a), `${name}: v3`);
  }
});

/* ---- the body documents ---- */

test('a section with string content has a body doc named by its key; one with non-string content keeps JSON content and no body', () => {
  const book = structuredClone(fixture('real', 'reads-you.json'));
  const [i, j, k] = contentIndexes(book);
  book.sections[j!].content = 7; // not a string: kept as a JSON value
  delete book.sections[k!].content; // no content at all
  const spine = new Y.Doc();
  const attached: string[] = [];
  const off = onBodyAttached(spine, (key) => attached.push(key));
  const imp = importBook(book, spine);
  off();
  assert.equal(imp.ydoc, spine);
  assert.equal(spine.getMap(LAYOUT).get('model'), MODEL);
  assert.equal(MODEL, 3);
  const keys = sectionKeys(spine);
  assert.equal(keys.length, book.sections.length);
  const withText = (book.sections as Rec[]).filter((s) => typeof s.content === 'string').length;
  assert.equal(imp.bodies.size, withText);
  assert.deepEqual([...imp.bodies.keys()].sort(), [...attached].sort());

  const ki = keys[i!]!;
  const doc = bodyDoc(spine, ki)!;
  assert.ok(doc instanceof Y.Doc && doc !== spine);
  assert.equal(imp.bodies.get(ki), doc);
  assert.deepEqual(bodyKeyOf(doc), { spine, key: ki });
  assert.equal(bodyKeyOf(spine), null);
  assert.ok(isBodyKnown(doc));
  assert.equal(bodyFragment(spine, ki), doc.getXmlFragment(BODY_ROOT));
  assert.equal(bodyDocName('b-1', ki), `book/b-1/sec/${ki}`);
  const mi = sectionByKey(spine, ki) as Y.Map<unknown>;
  assert.ok(mi instanceof Y.Map);
  assert.equal(mi.has('content'), false);
  assert.equal(mi.has('body'), false, 'a section map holds no body');
  for (const v of mi.values()) assert.ok(!(v instanceof Y.AbstractType), 'section fields are JSON values');

  const mj = sectionByKey(spine, keys[j!]!) as Y.Map<unknown>;
  assert.equal(mj.get('content'), 7);
  assert.equal(bodyDoc(spine, keys[j!]!), undefined);
  assert.equal(bodyFragment(spine, keys[j!]!), null);
  assert.equal(bodyDoc(spine, keys[k!]!), undefined);

  const out = exportBook(spine);
  assert.equal(out.sections[j!].content, 7);
  assert.equal('content' in out.sections[k!], false);
  assert.equal(out.sections[i!].content, book.sections[i!].content);
  assert.equal(JSON.stringify(out), expectedOf(book, out));
});

test('exportBook refuses, naming the section, when a body is not known; it does not write anything', () => {
  const book = fixture('real', 'reads-you.json');
  const idx = (book.sections as Rec[]).map((s, i) => (typeof s.content === 'string' ? i : -1)).filter((i) => i >= 0);
  const imp = importBook(book);
  const s = encodeBookState(imp.ydoc);
  const keys = sectionKeys(imp.ydoc);
  const fresh = new Y.Doc();
  Y.applyUpdate(fresh, s.spine); // the spine came first; no chapter text yet
  let updates = 0;
  fresh.on('update', () => updates++);
  const refuses = (i: number) => (e: unknown) => e instanceof BookExportError && e.message.includes(`sections[${i}]: its text has not arrived`);
  assert.throws(() => exportBook(fresh), refuses(idx[0]!));
  assert.equal(bodyDoc(fresh, keys[idx[0]!]!), undefined, 'the refusal attached nothing');
  // a body that is attached but still loading (not known) is refused the same way, and stays untouched
  const loading = new Y.Doc();
  let bodyUpdates = 0;
  loading.on('update', () => bodyUpdates++);
  attachBody(fresh, keys[idx[0]!]!, loading);
  assert.equal(isBodyKnown(loading), false);
  assert.throws(() => exportBook(fresh), refuses(idx[0]!));
  assert.equal(loading.getXmlFragment(BODY_ROOT).length, 0);
  // the first one arrives: the refusal names the next
  Y.applyUpdate(loading, s.bodies[keys[idx[0]!]!]!);
  markBodyKnown(loading);
  assert.throws(() => exportBook(fresh), refuses(idx[1]!));
  assert.equal(updates, 0, 'exportBook never wrote to the spine');
  assert.equal(bodyUpdates, 1, 'only the arrival wrote to the body');
  // everything arrives
  applyBookState(fresh, s);
  assert.equal(JSON.stringify(exportBook(fresh)), JSON.stringify(exportBook(imp.ydoc)));
});

test('typing in one body doc changes no other doc (spine and other bodies: same state vector)', () => {
  const book = fixture('real', 'reads-you.json');
  const imp = importBook(book);
  const spine = imp.ydoc;
  const before = exportBook(spine);
  const keys = sectionKeys(spine);
  const [i] = contentIndexes(before);
  const k = keys[i!]!;
  const svs = new Map<string, string>([...imp.bodies].map(([key, d]) => [key, sv(d)]));
  const spineSv = sv(spine);
  let spineUpdates = 0;
  spine.on('update', () => spineUpdates++);
  const text = before.sections[i!].content + '\n\nA line typed in 2.0, *once*.';
  prosemirrorToYXmlFragment(toDoc(text), bodyFragment(spine, k)!);
  assert.equal(spineUpdates, 0);
  assert.equal(sv(spine), spineSv);
  for (const [key, d] of imp.bodies) {
    if (key === k) assert.notEqual(sv(d), svs.get(key));
    else assert.equal(sv(d), svs.get(key), `body ${key} untouched`);
  }
  const expect = structuredClone(before);
  expect.sections[i!].content = text;
  assert.equal(JSON.stringify(exportBook(spine)), JSON.stringify(expect));
});

test('two docs inserting a section at the same spot at once: both sections, the same order on both, each with its own body', () => {
  const book = fixture('real', 'reads-you.json');
  const a = new Y.Doc();
  a.clientID = 1;
  importBook(book, a);
  const b = new Y.Doc();
  b.clientID = 2;
  applyBookState(b, encodeBookState(a));
  const base = exportBook(a);
  const secA = { ...structuredClone(base.sections[1]), id: 'sec-from-a', title: 'From A', content: 'Typed in *A*.' };
  const secB = { ...structuredClone(base.sections[1]), id: 'sec-from-b', title: 'From B', content: 'Typed in **B**.' };
  const [ka] = insertSectionsAt(a, 2, [secA]);
  const [kb] = insertSectionsAt(b, 2, [secB]);
  assert.ok(isBodyKnown(bodyDoc(a, ka!)!) && isBodyKnown(bodyDoc(b, kb!)!));
  applyBookState(a, encodeBookState(b));
  applyBookState(b, encodeBookState(a));
  const ea = exportBook(a), eb = exportBook(b);
  assert.equal(JSON.stringify(ea), JSON.stringify(eb));
  assert.equal(ea.sections.length, base.sections.length + 2);
  const ids = (ea.sections as Rec[]).map((s) => s.id);
  assert.deepEqual(ids.slice(2, 4).sort(), ['sec-from-a', 'sec-from-b']);
  assert.equal(ea.sections.find((s: Rec) => s.id === 'sec-from-a').content, 'Typed in *A*.');
  assert.equal(ea.sections.find((s: Rec) => s.id === 'sec-from-b').content, 'Typed in **B**.');
  for (const d of [a, b]) {
    assert.ok(bodyDoc(d, ka!) && bodyDoc(d, kb!) && bodyDoc(d, ka!) !== bodyDoc(d, kb!));
    assert.equal(sectionKeys(d).indexOf(ka!) >= 2 && sectionKeys(d).indexOf(kb!) >= 2, true);
  }
  assert.deepEqual(sectionKeys(a), sectionKeys(b));
});

/* ---- values: the door, History, pictures ---- */

const snap = (id: string, chopDoc: Rec): Rec => ({ id, name: '', auto: null, at: '2026-11-28T00:00:00.000Z', words: 3, chopDoc });
/** A book with a live picture, and a History snapshot naming a picture the book no longer has (in the pool). */
function withHistory(): Rec {
  const book = structuredClone(fixture('real', 'reads-you.json'));
  book.images = [{ id: 'live', name: 'live.jpg', mediaType: 'image/jpeg', data: PIC1 }];
  book.history = [
    snap('s1', { sections: [], images: [{ ref: 'live' }, { ref: 'gone', pool: 0 }] }),
    snap('s2', { sections: [], images: [{ ref: 'gone', pool: 0 }], cover: { ref: 'cv', pool: 0 } }),
  ];
  book.historyPool = { images: [{ id: 'gone', name: 'gone.jpg', mediaType: 'image/jpeg', data: PIC2 }], fonts: [], covers: [{ id: 'cv', name: 'cv.jpg', mediaType: 'image/jpeg', data: PIC3 }] };
  return book;
}

test('History: a pair that splits is stored per snapshot (layout.history "split", the pool key order kept); one that does not is stored whole', () => {
  const book = withHistory();
  assert.ok(splitHistory(book.history, book.historyPool));
  const { ydoc } = importBook(book);
  const layout = ydoc.getMap<unknown>(LAYOUT);
  assert.equal(layout.get('history'), 'split');
  assert.deepEqual(historyPoolKeys(ydoc), ['images', 'fonts', 'covers']);
  const out = exportBook(ydoc);
  assert.equal(JSON.stringify(out), expectedOf(book, out));
  assert.equal(JSON.stringify(getMetaValue(ydoc, 'history')), JSON.stringify(readBook(book).book.history));
  assert.equal(JSON.stringify(getMetaValue(ydoc, 'historyPool')), JSON.stringify(readBook(book).book.historyPool));

  // the pool in the order Postgres jsonb gives it back (a book synced through the shelf): kept, still split
  const shelf = withHistory();
  shelf.historyPool = { fonts: shelf.historyPool.fonts, covers: shelf.historyPool.covers, images: shelf.historyPool.images };
  const y2 = importBook(shelf).ydoc;
  assert.equal(y2.getMap(LAYOUT).get('history'), 'split');
  assert.deepEqual(historyPoolKeys(y2), ['fonts', 'covers', 'images']);
  const out2 = exportBook(y2);
  assert.equal(JSON.stringify(out2), expectedOf(shelf, out2));
  const fresh = new Y.Doc();
  applyBookState(fresh, copyState(encodeBookState(y2)));
  assert.equal(JSON.stringify(exportBook(fresh)), JSON.stringify(out2), 'through state');

  // a pair that does not split (an unused pool item): whole, byte-identical, no pool key order stored
  const odd = withHistory();
  odd.historyPool.images.push({ id: 'unused', name: 'u.jpg', mediaType: 'image/jpeg', data: PIC3 });
  assert.equal(splitHistory(odd.history, odd.historyPool), null);
  const y3 = importBook(odd).ydoc;
  assert.equal(y3.getMap(LAYOUT).get('history'), 'whole');
  assert.equal(historyPoolKeys(y3), null);
  const out3 = exportBook(y3);
  assert.equal(JSON.stringify(out3), expectedOf(odd, out3));
});

test('History: split with no stored pool key order reads in the 1.0 default order (images, fonts, covers; research only when it holds something)', () => {
  const book = withHistory();
  const { ydoc } = importBook(book);
  (ydoc.getMap(META).get('history') as Y.Map<unknown>).delete(HISTORY_POOL_KEYS);
  assert.equal(historyPoolKeys(ydoc), null);
  assert.equal(JSON.stringify(getMetaValue(ydoc, 'historyPool')), JSON.stringify(readBook(book).book.historyPool));
});

test('writeChanges: one transaction, the keys written, sections ignored; a History key given alone takes the other from the current state', () => {
  const book = withHistory();
  const { ydoc } = importBook(book);
  const base = exportBook(ydoc);
  let tx = 0;
  ydoc.on('afterTransaction', () => tx++);
  const meta0 = getMetaValue(ydoc, 'meta') as Rec;
  const written = writeChanges(
    ydoc,
    { meta: meta0, printTrim: base.printTrim, sections: base.sections, goals: base.goals },
    { meta: { ...meta0, title: 'A New Title' }, printTrim: '5x8', sections: [], goals: base.goals },
  );
  assert.equal(tx, 1);
  assert.deepEqual(written.sort(), ['meta', 'printTrim']);
  const out = exportBook(ydoc);
  assert.equal(out.meta.title, 'A New Title');
  assert.equal(out.printTrim, '5x8');
  assert.equal(out.sections.length, base.sections.length, 'sections keep their own door');
  assert.deepEqual(Object.keys(out), Object.keys(base), 'top-level key order kept');

  // a new snapshot, given as history alone: the pool is the current one
  const h0 = getMetaValue(ydoc, 'history') as Rec[];
  const s3 = snap('s3', { sections: [], images: [{ ref: 'live' }] });
  assert.deepEqual(writeChanges(ydoc, { history: h0 }, { history: [...h0, s3] }), ['history']);
  assert.equal(ydoc.getMap(LAYOUT).get('history'), 'split');
  assert.deepEqual((exportBook(ydoc).history as Rec[]).map((e) => e.id), ['s1', 's2', 's3']);
  assert.equal(JSON.stringify(exportBook(ydoc).historyPool), JSON.stringify(base.historyPool));

  // a pair that no longer splits (a pool item no snapshot names): stored whole, and back to split later
  const p0 = getMetaValue(ydoc, 'historyPool') as Rec;
  const p1 = { ...p0, images: [...p0.images, { id: 'unused', name: 'u.jpg', mediaType: 'image/jpeg', data: PIC3 }] };
  writeChanges(ydoc, { historyPool: p0 }, { historyPool: p1 });
  assert.equal(ydoc.getMap(LAYOUT).get('history'), 'whole');
  assert.equal(JSON.stringify(exportBook(ydoc).historyPool), JSON.stringify(p1));
  assert.deepEqual((exportBook(ydoc).history as Rec[]).map((e) => e.id), ['s1', 's2', 's3']);
  setMetaValue(ydoc, 'historyPool', p0);
  assert.equal(ydoc.getMap(LAYOUT).get('history'), 'split');
  assert.equal(JSON.stringify(exportBook(ydoc).historyPool), JSON.stringify(p0));

  // setMetaValue(undefined) removes a key; an unchanged value writes nothing
  assert.deepEqual(setMetaValue(ydoc, 'importReport', undefined), ['importReport']);
  assert.equal('importReport' in exportBook(ydoc), false);
  assert.deepEqual(setMetaValue(ydoc, 'printTrim', '5x8'), []);
});

test('import makes the optional containers absent: the export leaves them out; two docs adding the first note at once keep both', () => {
  const book = fixture('legacy', 'optional-empties.json');
  assert.equal('notebook' in book, false);
  const a = new Y.Doc();
  a.clientID = 1;
  importBook(book, a);
  const out = exportBook(a);
  assert.equal(JSON.stringify(out), expectedOf(book, out));
  for (const k of ['colour', 'outline', 'bible', 'notebook', 'research']) {
    assert.ok(a.getMap(META).has(k), `${k}: a container is made`);
    assert.equal(getMetaValue(a, k), undefined, `${k}: and it reads as absent`);
    assert.equal(k in out, false);
  }
  const b = new Y.Doc();
  b.clientID = 2;
  applyBookState(b, encodeBookState(a));
  setMetaValue(a, 'notebook', { notes: [{ id: 'n1', title: 'One', body: '' }] });
  setMetaValue(b, 'notebook', { notes: [{ id: 'n2', title: 'Two', body: '' }] });
  applyBookState(a, encodeBookState(b));
  applyBookState(b, encodeBookState(a));
  const ea = exportBook(a), eb = exportBook(b);
  assert.equal(JSON.stringify(ea), JSON.stringify(eb));
  assert.deepEqual((ea.notebook.notes as Rec[]).map((n) => n.id).sort(), ['n1', 'n2']);
});

test('observeMetaKeys reports the top-level keys a change touched, a change deep inside a value included', () => {
  const { ydoc } = importBook(withHistory());
  const seen: string[][] = [];
  const off = observeMetaKeys(ydoc, (keys) => seen.push([...keys].sort()));
  const img = getMetaValue(ydoc, 'images') as Rec[];
  setMetaValue(ydoc, 'images', [...img, { id: 'more', name: 'm.jpg', mediaType: 'image/jpeg', data: PIC3 }]);
  const m = getMetaValue(ydoc, 'meta') as Rec;
  setMetaValue(ydoc, 'meta', { ...m, subtitle: 'Deep' });
  assert.notEqual(getMetaValue(ydoc, 'printTrim'), '5.06x7.81');
  ydoc.transact(() => {
    setMetaValue(ydoc, 'printTrim', '5.06x7.81');
    setMetaValue(ydoc, 'printBleed', !getMetaValue(ydoc, 'printBleed'));
  });
  const h = getMetaValue(ydoc, 'history') as Rec[];
  setMetaValue(ydoc, 'history', h.slice(1));
  off();
  setMetaValue(ydoc, 'printTrim', '5x8');
  assert.deepEqual(seen, [['images'], ['meta'], ['printBleed', 'printTrim'], ['history', 'historyPool']]);
});

test('collectBlobs keeps every picture a stored value names, in split and whole History modes', () => {
  for (const mode of ['split', 'whole'] as const) {
    const book = withHistory();
    if (mode === 'whole') book.historyPool.images.push({ id: 'unused', name: 'u.jpg', mediaType: 'image/jpeg', data: PIC3 });
    const { ydoc } = importBook(book);
    assert.equal(ydoc.getMap(LAYOUT).get('history'), mode);
    const blobs = ydoc.getMap<unknown>(BLOBS);
    assert.equal(blobs.size, 3, `${mode}: three distinct pictures stored once`);
    // the live picture leaves the book; History's pooled pictures are named only by History
    setMetaValue(ydoc, 'images', []);
    const t0 = Date.UTC(2026, 10, 28);
    assert.equal(collectBlobs(ydoc, t0), 0, `${mode}: the first collect only marks (R17)`);
    assert.equal(collectBlobs(ydoc, t0 + BLOB_GRACE_MS), 1, `${mode}: a day later only the live picture goes`);
    assert.ok(!blobs.has(shaOf(PIC1)));
    for (const p of [PIC2, PIC3]) {
      assert.ok(blobs.has(shaOf(p)), `${mode}: a picture History names stays`);
      assert.ok(picRefsInMeta(ydoc).has(shaOf(p)));
    }
    assert.equal(collectBlobs(ydoc, t0 + 3 * BLOB_GRACE_MS), 0);
    const expect = structuredClone(readBook(book).book) as unknown as Rec;
    expect.images = [];
    assert.equal(JSON.stringify(exportBook(ydoc)), JSON.stringify(expect), `${mode}: the export still holds History's pictures`);
  }
});

test('no body doc of any fixture holds a beuk-pic: name (so the picture sweep need only read the spine)', () => {
  let bodies = 0;
  for (const { name, book } of fixtureBooks()) {
    const b = structuredClone(book);
    b.images = [...(b.images ?? []), { id: 'pic-extra', name: 'x.jpg', mediaType: 'image/jpeg', data: PIC1 }];
    const imp = importBook(b);
    assert.ok(imp.ydoc.getMap(BLOBS).size > 0, name);
    for (const [k, d] of imp.bodies) {
      assert.ok(!Buffer.from(Y.encodeStateAsUpdate(d)).toString('latin1').includes('beuk-pic:'), `${name}: body ${k}`);
      bodies++;
    }
    for (const k of imp.ydoc.getMap<unknown>(BLOBS).keys()) assert.ok(picRefsInMeta(imp.ydoc).has(k), `${name}: blob ${k} named in the spine`);
  }
  assert.ok(bodies > 0);
});

test('Poem Mode (revision 9): a poem chapter (mode "verse", verseAlign "left") and one switched off (verseAlign kept, mode gone) export byte-identical', () => {
  const book = structuredClone(fixture('real', 'reads-you.json'));
  const [a, b] = contentIndexes(book);
  book.sections[a!].mode = 'verse';
  book.sections[a!].verseAlign = 'left';
  book.sections[b!].verseAlign = 'left'; // switched off: the alignment is remembered, the mode is gone
  const imp = importBook(book);
  const out = exportBook(imp.ydoc);
  assert.equal(JSON.stringify(out), expectedOf(book, out));
  assert.equal(out.sections[a!].mode, 'verse');
  assert.equal('mode' in out.sections[b!], false);
  assert.equal(out.sections[b!].verseAlign, 'left');
  const fresh = new Y.Doc();
  applyBookState(fresh, copyState(encodeBookState(imp.ydoc)));
  assert.equal(JSON.stringify(exportBook(fresh)), JSON.stringify(out));
  // switched off in the model: one field goes, the text and every other byte stay
  (sectionByKey(imp.ydoc, sectionKeys(imp.ydoc)[a!]!) as Y.Map<unknown>).delete('mode');
  const expect = structuredClone(out);
  delete expect.sections[a!].mode;
  assert.equal(JSON.stringify(exportBook(imp.ydoc)), JSON.stringify(expect));
});

test('Across (rev 2026-11-28): a chapter with plateFit "across" and a stored backdropId (set aside, not deleted), and a coverRecipe with bgFocus/bgZoom, export byte-identical', () => {
  const book = structuredClone(fixture('real', 'lantern-coast-book-one.json'));
  assert.ok(book.coverRecipe && book.images.length > 0);
  const [i] = contentIndexes(book);
  book.sections[i!].plateId = book.images[0].id;
  book.sections[i!].plateFit = 'across';
  book.sections[i!].backdropId = book.images[1]?.id ?? book.images[0].id; // set aside while across, kept
  book.coverRecipe = { ...book.coverRecipe, bgFocus: { x: 0.25, y: 0.7 }, bgZoom: 1.6 };
  const imp = importBook(book);
  const out = exportBook(imp.ydoc);
  assert.equal(JSON.stringify(out), expectedOf(book, out));
  assert.equal(out.sections[i!].plateFit, 'across');
  assert.equal(out.sections[i!].backdropId, book.sections[i!].backdropId);
  assert.deepEqual(out.coverRecipe.bgFocus, { x: 0.25, y: 0.7 });
  const fresh = new Y.Doc();
  applyBookState(fresh, copyState(encodeBookState(imp.ydoc)));
  assert.equal(JSON.stringify(exportBook(fresh)), JSON.stringify(out));
  // the cover moved again through the door: only bgFocus changes, its key order and every other byte stay
  const cr = getMetaValue(imp.ydoc, 'coverRecipe') as Rec;
  assert.deepEqual(writeChanges(imp.ydoc, { coverRecipe: cr }, { coverRecipe: { ...cr, bgFocus: { x: 0.3, y: 0.7 } } }), ['coverRecipe']);
  const expect = structuredClone(out);
  expect.coverRecipe.bgFocus.x = 0.3;
  assert.equal(JSON.stringify(exportBook(imp.ydoc)), JSON.stringify(expect));
});

/* ---- fix round 1 (review I1, M2, M3; rulings R10, R11) ---- */

test('sectionFields lists a section\'s book fields in order, never the text marker; a cleanup walker built on it keeps the chapter text', () => {
  const book = structuredClone(fixture('real', 'reads-you.json'));
  const [i] = contentIndexes(book);
  // real keys that sit next to the marker's namespace: "body" (stored "~body"), "~text" (stored "~~text"), "text"
  book.sections[i!].body = 'a real body key';
  book.sections[i!]['~text'] = 'a real ~text key';
  book.sections[i!].text = 'a real text key';
  const { ydoc: spine } = importBook(book);
  const k = sectionKeys(spine)[i!]!;
  const map = sectionByKey(spine, k) as Y.Map<unknown>;
  assert.ok(map.has(TEXT), 'the marker is in the map');
  const fields = sectionFields(map);
  const read = readBook(book).book.sections[i!] as unknown as Rec;
  assert.deepEqual(fields.map(([f]) => f), Object.keys(read).filter((f) => f !== 'content'), 'every field, in order, the marker and the text left out');
  assert.equal(fields.find(([f]) => f === '~text')?.[1], 'a real ~text key');
  assert.equal(fields.find(([f]) => f === 'body')?.[1], 'a real body key');
  assert.equal(fields.find(([f]) => f === 'text')?.[1], 'a real text key');
  // chop.ts's writeFields cleanup, on the helper: every field the new plain lacks is deleted (here: the writer dropped "text")
  const want = { ...(sectionPlain(spine, k) as Rec) };
  delete want.text;
  for (const [f] of sectionFields(map)) if (!Object.hasOwn(want, f)) map.delete(escKey(f));
  assert.ok(map.has(TEXT), 'the marker survives the cleanup');
  const out = exportBook(spine);
  assert.equal(out.sections[i!].content, book.sections[i!].content, 'the chapter text stays in the export');
  assert.equal('text' in out.sections[i!], false);
  assert.equal(out.sections[i!]['~text'], 'a real ~text key');
  assert.equal(out.sections[i!].body, 'a real body key');
  // a section without a body: every field, content included when it is a JSON value
  const book2 = structuredClone(fixture('real', 'reads-you.json'));
  book2.sections[i!].content = 7;
  const s2 = importBook(book2).ydoc;
  const m2 = sectionByKey(s2, sectionKeys(s2)[i!]!) as Y.Map<unknown>;
  assert.deepEqual(sectionFields(m2).map(([f]) => f), Object.keys(readBook(book2).book.sections[i!] as unknown as Rec));
});

test('a section map holding both the text marker and a stored content refuses, naming the section; nothing is exported in its place', () => {
  const book = fixture('real', 'reads-you.json');
  const [i] = contentIndexes(book);
  const { ydoc: spine } = importBook(book);
  const k = sectionKeys(spine)[i!]!;
  (sectionByKey(spine, k) as Y.Map<unknown>).set('content', 'a stale JSON content');
  assert.throws(() => exportBook(spine), (e: unknown) => e instanceof BookExportError && e.message.includes(`sections[${i}]:`) && e.message.includes('both'));
  assert.throws(() => sectionPlain(spine, k, 'the chapter here'), (e: unknown) => e instanceof BookExportError && e.message.includes('the chapter here:'));
});

test('one has-body test: sectionHasBody, sectionMapHasBody and sectionPlain agree, a broken marker included', () => {
  const book = structuredClone(fixture('real', 'reads-you.json'));
  const [i, j, k] = contentIndexes(book);
  book.sections[j!].content = 7;
  delete book.sections[k!].content;
  const { ydoc: spine } = importBook(book);
  const keys = sectionKeys(spine);
  keys.forEach((key, n) => {
    const m = sectionByKey(spine, key);
    assert.equal(sectionHasBody(spine, key), sectionMapHasBody(m), `sections[${n}]`);
    assert.equal(sectionMapHasBody(m), typeof book.sections[n].content === 'string', `sections[${n}]`);
  });
  // a marker that is not `true` (a broken write): no call site takes the body, and the export refuses rather than
  // exporting the body's text or silently dropping it
  const m = sectionByKey(spine, keys[i!]!) as Y.Map<unknown>;
  m.set(TEXT, 'yes');
  assert.equal(sectionHasBody(spine, keys[i!]!), false);
  assert.equal(sectionMapHasBody(m), false);
  assert.throws(() => exportBook(spine), (e: unknown) => e instanceof BookExportError && e.message.includes(`sections[${i}]:`));
});

test('observeMetaKeys reports history and historyPool when only the pool\'s key order changes, once per transaction', () => {
  const { ydoc } = importBook(withHistory());
  const p0 = getMetaValue(ydoc, 'historyPool') as Rec;
  const p1 = { fonts: p0.fonts, covers: p0.covers, images: p0.images }; // the order Postgres jsonb gives back
  const seen: string[][] = [];
  const off = observeMetaKeys(ydoc, (keys) => seen.push([...keys].sort()));
  assert.deepEqual(writeChanges(ydoc, { historyPool: p0 }, { historyPool: p1 }), ['historyPool']);
  assert.deepEqual(Object.keys(getMetaValue(ydoc, 'historyPool') as Rec), ['fonts', 'covers', 'images']);
  assert.deepEqual(seen, [['history', 'historyPool']]);
  // a mode change (split -> whole) changes values and layout in one transaction: one call
  const p2 = { ...p1, images: [...(p1.images as Rec[]), { id: 'unused', name: 'u.jpg', mediaType: 'image/jpeg', data: PIC3 }] };
  writeChanges(ydoc, { historyPool: p1 }, { historyPool: p2 });
  assert.equal(ydoc.getMap(LAYOUT).get('history'), 'whole');
  assert.deepEqual(seen, [['history', 'historyPool'], ['history', 'historyPool']]);
  // a layout write that is not History's (the key order of the book) is not a value change
  ydoc.getMap(LAYOUT).set('keys', [...(ydoc.getMap(LAYOUT).get('keys') as string[])]);
  off();
  assert.equal(seen.length, 2);
});
