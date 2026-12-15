import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import * as Y from 'yjs';
import { fixturePath } from './book-fixtures.js';
import { readBook } from '../src/book/read.js';
import { BLOBS, unpackValue } from '../src/book/editor/model.js';
import { ABSENT, KEYED_PATHS, KEYS, LIST, MISSING, absentContainer, applyChange, fromStored, isKeyedList, toStored } from '../src/book/editor/values.js';

/* BEUK:values — a book's values stored as nested Yjs types and written through one change door (applyChange): two
   writers who change one book at once keep each other's edits. */

type Rec = Record<string, any>;
const META = 'meta';

function fixtureBooks(): { name: string; book: Rec }[] {
  const out: { name: string; book: Rec }[] = [];
  for (const dir of ['real', 'legacy'])
    for (const f of readdirSync(fixturePath(dir)).filter((x) => x.endsWith('.json')).sort()) {
      const env = JSON.parse(readFileSync(fixturePath(dir, f), 'utf8')) as Rec;
      const r = readBook(env.book);
      assert.equal(r.status, 'ok', `${dir}/${f}`);
      out.push({ name: `${dir}/${f}`, book: r.book as unknown as Rec });
    }
  return out;
}

const metaOf = (d: Y.Doc) => d.getMap<unknown>(META);
/** What a doc exports for a top-level key (pictures filled in), or MISSING. */
function read(d: Y.Doc, key: string): unknown {
  const s = metaOf(d).get(key);
  if (s === undefined) return MISSING;
  const v = fromStored(s);
  return v === MISSING ? MISSING : unpackValue(d, v);
}

/** A base doc holding `init` (each key stored by toStored, absent containers as given), and two docs cloned from it with
 *  the fixed client ids 1 and 2, so a tie is decided the same way every run. */
function pair(init: Rec, absent: Record<string, Y.Map<unknown>> = {}) {
  const base = new Y.Doc();
  base.clientID = 9;
  base.transact(() => {
    for (const [k, v] of Object.entries(init)) metaOf(base).set(k, toStored(base, v, k));
    for (const [k, m] of Object.entries(absent)) metaOf(base).set(k, m);
  });
  const clone = (id: number) => {
    const d = new Y.Doc();
    d.clientID = id;
    Y.applyUpdate(d, Y.encodeStateAsUpdate(base));
    return d;
  };
  const a = clone(1), b = clone(2);
  return {
    a, b,
    write: (d: Y.Doc, key: string, before: unknown, after: unknown) => applyChange(d, metaOf(d), key, before, after, key),
    merge: () => {
      const ua = Y.encodeStateAsUpdate(a), ub = Y.encodeStateAsUpdate(b);
      Y.applyUpdate(a, ub);
      Y.applyUpdate(b, ua);
    },
  };
}

const ids = (l: unknown): string[] => (l as Rec[]).map((x) => x.id);

test('round trip: toStored → fromStored is deep-equal with key order, for every top-level value of every fixture', () => {
  let values = 0;
  for (const { name, book } of fixtureBooks()) {
    for (const [k, v] of Object.entries(book)) {
      if (k === 'sections') continue;
      const d = new Y.Doc();
      d.transact(() => metaOf(d).set(k, toStored(d, v, k)));
      const back = unpackValue(d, fromStored(metaOf(d).get(k)));
      assert.deepStrictEqual(back, v, `${name}: ${k}`);
      assert.equal(JSON.stringify(back), JSON.stringify(v), `${name}: ${k} key order`);
      // the same after the doc travels as an update
      const d2 = new Y.Doc();
      Y.applyUpdate(d2, Y.encodeStateAsUpdate(d));
      assert.equal(JSON.stringify(unpackValue(d2, fromStored(metaOf(d2).get(k)))), JSON.stringify(v), `${name}: ${k} after an update`);
      values++;
    }
  }
  assert.ok(values > 100, `only ${values} values were checked`);
});

test('two docs, two different fields of one object changed at once: both kept', () => {
  const o = { title: 'T', subtitle: 'S', author: 'Au' };
  const p = pair({ meta: o });
  p.write(p.a, 'meta', o, { ...o, title: 'T2' });
  p.write(p.b, 'meta', o, { ...o, subtitle: 'S2' });
  p.merge();
  for (const d of [p.a, p.b]) {
    const merged = read(d, 'meta') as Rec;
    assert.equal(merged.title, 'T2');
    assert.equal(merged.subtitle, 'S2');
    assert.equal(merged.author, 'Au');
  }
});

test('the same field at once: one value wins, the same on both docs', () => {
  const o = { title: 'T' };
  const p = pair({ meta: o });
  p.write(p.a, 'meta', o, { title: 'from A' });
  p.write(p.b, 'meta', o, { title: 'from B' });
  p.merge();
  const va = read(p.a, 'meta') as Rec, vb = read(p.b, 'meta') as Rec;
  assert.deepStrictEqual(va, vb);
  assert.ok(va.title === 'from A' || va.title === 'from B');
});

const bible = () => ({ entries: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C' }] });

test('keyed list: two inserts at once (bible.entries), both kept; a delete and an edit of another element, both applied', () => {
  const s = bible();
  const p = pair({ bible: s });
  p.write(p.a, 'bible', s, { entries: [...s.entries, { id: 'x', name: 'X' }] });
  p.write(p.b, 'bible', s, { entries: [...s.entries, { id: 'y', name: 'Y' }] });
  p.merge();
  for (const d of [p.a, p.b]) assert.deepStrictEqual(ids((read(d, 'bible') as Rec).entries).sort(), ['a', 'b', 'c', 'x', 'y']);
  assert.deepStrictEqual(read(p.a, 'bible'), read(p.b, 'bible'));

  const q = pair({ bible: s });
  q.write(q.a, 'bible', s, { entries: s.entries.filter((e) => e.id !== 'a') });
  q.write(q.b, 'bible', s, { entries: s.entries.map((e) => (e.id === 'c' ? { ...e, name: 'C2' } : e)) });
  q.merge();
  for (const d of [q.a, q.b]) assert.deepStrictEqual((read(d, 'bible') as Rec).entries, [{ id: 'b', name: 'B' }, { id: 'c', name: 'C2' }]);
});

test('keyed list: an element inserted after "b" in A lands after "b" on both docs; a reorder in A keeps B\'s concurrent insert', () => {
  const s = bible();
  const p = pair({ bible: s });
  p.write(p.a, 'bible', s, { entries: [s.entries[0], s.entries[1], { id: 'n', name: 'N' }, s.entries[2]] });
  p.write(p.b, 'bible', s, { entries: [...s.entries, { id: 'm', name: 'M' }] });
  p.merge();
  for (const d of [p.a, p.b]) assert.deepStrictEqual(ids((read(d, 'bible') as Rec).entries), ['a', 'b', 'n', 'c', 'm']);

  const q = pair({ bible: s });
  q.write(q.a, 'bible', s, { entries: [s.entries[2], s.entries[1], s.entries[0]] }); // reorder: c, b, a
  q.write(q.b, 'bible', s, { entries: [...s.entries, { id: 'z', name: 'Z' }] });
  q.merge();
  const merged = ids((read(q.a, 'bible') as Rec).entries);
  assert.deepStrictEqual(merged, ids((read(q.b, 'bible') as Rec).entries));
  assert.ok(merged.includes('z'), 'B\'s insert is kept');
  assert.deepStrictEqual(merged.filter((i) => i !== 'z'), ['c', 'b', 'a']);
});

test('a write from a stale base keeps what changed since the base', () => {
  const S = { notes: [{ id: 'n0', text: 'zero' }] };
  const p = pair({ notebook: S });
  // B adds n2, and it reaches A
  p.write(p.b, 'notebook', S, { notes: [...S.notes, { id: 'n2', text: 'two' }] });
  Y.applyUpdate(p.a, Y.encodeStateAsUpdate(p.b));
  // A still writes against S
  p.write(p.a, 'notebook', S, { notes: [...S.notes, { id: 'n1', text: 'one' }] });
  assert.deepStrictEqual(ids((read(p.a, 'notebook') as Rec).notes).sort(), ['n0', 'n1', 'n2']);
});

test('first note in two docs at once, book had no notebook: both notes kept, export shows notebook', () => {
  const nb = new Y.Map<unknown>();
  nb.set(ABSENT, true);
  nb.set('notes', absentContainer('list'));
  const p = pair({}, { notebook: nb });
  assert.equal(read(p.a, 'notebook'), MISSING, 'an absent container exports as absent');
  p.write(p.a, 'notebook', MISSING, { notes: [{ id: 'n1', text: 'one' }] });
  p.write(p.b, 'notebook', MISSING, { notes: [{ id: 'n2', text: 'two' }] });
  p.merge();
  for (const d of [p.a, p.b]) {
    const v = read(d, 'notebook') as Rec;
    assert.deepStrictEqual(ids(v.notes).sort(), ['n1', 'n2']);
  }
  assert.deepStrictEqual(read(p.a, 'notebook'), read(p.b, 'notebook'));
});

test('an absent optional key exports as absent; one write makes it present', () => {
  const p = pair({}, { colour: absentContainer('object') });
  assert.equal(read(p.a, 'colour'), MISSING);
  // a write that changes nothing leaves it absent
  p.write(p.a, 'colour', MISSING, MISSING);
  assert.equal(read(p.a, 'colour'), MISSING);
  p.write(p.a, 'colour', MISSING, { accent: '#fff' });
  assert.deepStrictEqual(read(p.a, 'colour'), { accent: '#fff' });
  p.merge();
  assert.deepStrictEqual(read(p.b, 'colour'), { accent: '#fff' });
  // and one write can take it away again
  p.write(p.b, 'colour', { accent: '#fff' }, MISSING);
  assert.equal(read(p.b, 'colour'), MISSING);
});

test('a list with a repeated id is one value; its elements do not merge', () => {
  const l = [{ id: 'a', v: 1 }, { id: 'a', v: 2 }];
  assert.equal(isKeyedList(l, 'notebook.notes'), false);
  assert.equal(isKeyedList([{ id: 'a' }, { id: '' }], 'x'), false, 'an empty id');
  assert.equal(isKeyedList([{ id: 'a' }, { name: 'b' }], 'x'), false, 'a missing id');
  assert.equal(isKeyedList([{ id: 'a' }, { id: 'b' }], 'x'), true);
  assert.equal(isKeyedList([], 'x'), false, 'empty at an unknown path');
  assert.equal(isKeyedList([], 'notebook.notes'), true, 'empty at a keyed path');
  assert.equal(isKeyedList([], 'bible.entries[].changes'), true);
  assert.equal(isKeyedList([], 'bible.fields.person'), true);
  assert.equal(isKeyedList([], 'outline.tags'), false);
  const p = pair({ x: { list: l } });
  const wrapped = { list: l };
  assert.ok(Array.isArray((metaOf(p.a).get('x') as Y.Map<unknown>).get('list')), 'stored as one value');
  const a1 = { list: [{ id: 'a', v: 10 }, { id: 'a', v: 2 }] };
  const b1 = { list: [{ id: 'a', v: 1 }, { id: 'a', v: 20 }] };
  p.write(p.a, 'x', wrapped, a1);
  p.write(p.b, 'x', wrapped, b1);
  p.merge();
  const va = read(p.a, 'x'), vb = read(p.b, 'x');
  assert.deepStrictEqual(va, vb);
  assert.ok(JSON.stringify(va) === JSON.stringify(a1) || JSON.stringify(va) === JSON.stringify(b1), 'one whole value won, no mix');
});

test('object key order: a reorder by the writer is kept; keys added at once by two docs export in the same order on both', () => {
  const o = { a: 1, b: 2, c: 3 };
  const p = pair({ o });
  p.write(p.a, 'o', o, { c: 3, a: 1, b: 2 });
  assert.equal(JSON.stringify(read(p.a, 'o')), '{"c":3,"a":1,"b":2}');
  p.merge();
  assert.equal(JSON.stringify(read(p.b, 'o')), '{"c":3,"a":1,"b":2}');

  const q = pair({ o });
  q.write(q.a, 'o', o, { ...o, x: 1 });
  q.write(q.b, 'o', o, { ...o, y: 2 });
  q.merge();
  const ja = JSON.stringify(read(q.a, 'o')), jb = JSON.stringify(read(q.b, 'o'));
  assert.equal(ja, jb);
  const keys = Object.keys(read(q.a, 'o') as Rec);
  assert.deepStrictEqual(keys.slice(0, 3), ['a', 'b', 'c']);
  assert.deepStrictEqual(keys.slice(3).sort(), ['x', 'y']);
});

test('a field whose name starts with "~" survives (escaped), and "~list"/"~keys" as real fields never collide', () => {
  const v = { '~list': true, '~keys': ['x'], '~absent': 1, '~~deep': { '~list': 2 }, plain: 3, '~': 4 };
  const d = new Y.Doc();
  d.transact(() => metaOf(d).set('v', toStored(d, v, 'v')));
  const s = metaOf(d).get('v') as Y.Map<unknown>;
  assert.equal(s.has(LIST), false, 'a real "~list" field does not mark the object as a list');
  assert.deepStrictEqual(s.get(KEYS), Object.keys(v));
  assert.equal(JSON.stringify(read(d, 'v')), JSON.stringify(v));
  // a real "~absent" field does not make the object absent
  assert.notEqual(fromStored(s), MISSING);
  // and a write to them merges field by field, like any other
  const p = pair({ v });
  p.write(p.a, 'v', v, { ...v, '~keys': ['y'] });
  p.write(p.b, 'v', v, { ...v, '~list': false });
  p.merge();
  for (const x of [p.a, p.b]) {
    const m = read(x, 'v') as Rec;
    assert.deepStrictEqual(m['~keys'], ['y']);
    assert.equal(m['~list'], false);
  }
});

test('pictures in a stored value are named (beuk-pic:) and blobs hold the bytes once', () => {
  const bytes = Buffer.alloc(900, 7);
  const data = bytes.toString('base64'); // 1200 characters, canonical
  assert.ok(data.length >= 1024);
  const images = [
    { id: 'i1', mediaType: 'image/png', data },
    { id: 'i2', mediaType: 'image/png', data },
  ];
  const d = new Y.Doc();
  d.transact(() => metaOf(d).set('images', toStored(d, images, 'images')));
  const blobs = d.getMap<unknown>(BLOBS);
  assert.equal(blobs.size, 1, 'the same bytes are held once');
  const stored = fromStored(metaOf(d).get('images')) as Rec[];
  for (const im of stored) assert.match(im.data, /^beuk-pic:[0-9a-f]{64}$/);
  assert.deepStrictEqual(unpackValue(d, stored), images);
  // a picture in a leaf array is named too
  const d2 = new Y.Doc();
  d2.transact(() => metaOf(d2).set('x', toStored(d2, { list: [{ mediaType: 'image/png', data }] }, 'x')));
  assert.equal(d2.getMap<unknown>(BLOBS).size, 1);
  assert.match(((fromStored(metaOf(d2).get('x')) as Rec).list as Rec[])[0]!.data, /^beuk-pic:/);
});

test('KEYED_PATHS names the decided lists', () => {
  assert.deepStrictEqual([...KEYED_PATHS].sort(), [
    'bible.entries', 'bible.entries[].changes', 'bible.fields.<type>', 'customThemes', 'fonts', 'history', 'images',
    'notebook.notes', 'outline.fields', 'outline.filters', 'outline.threads', 'research.files',
    // the Workshop's accepted items (book.generated): each list merges per item, by its id
    'generated.chapters', 'generated.epigraphs', 'generated.frames', 'generated.imagePrompts', 'generated.names',
    'generated.prompts', 'generated.titles',
    // Recently removed (2026-12-08, final review): each entry keyed by its section's id, so two tabs' deletes both stand
    'removed',
    // a chapter comment's replies (2026-12-10, review C1: notes.ts stores each comment as its own entry of its section,
    // its replies merging reply by reply)
    'section.comments[].replies',
  ].sort());
});

test('a picture replaced through applyChange is named and its bytes held once in blobs (images[] element and cover)', () => {
  const mk = (n: number) => Buffer.alloc(900, n).toString('base64');
  const [d1, d2, d3] = [mk(1), mk(2), mk(3)];
  const images = [{ id: 'i1', mediaType: 'image/png', data: d1 }];
  const cover = { mediaType: 'image/png', data: d1, name: 'c' };
  const p = pair({ images, cover });
  const nImages = [{ id: 'i1', mediaType: 'image/png', data: d2 }];
  const nCover = { ...cover, data: d3 };
  p.write(p.a, 'images', images, nImages);
  p.write(p.a, 'cover', cover, nCover);
  const stored = (key: string) => JSON.stringify(fromStored(metaOf(p.a).get(key)));
  assert.ok(!stored('images').includes(d2), 'new image bytes are not inline');
  assert.ok(!stored('cover').includes(d3), 'new cover bytes are not inline');
  assert.match(stored('images'), /beuk-pic:[0-9a-f]{64}/);
  assert.match(stored('cover'), /beuk-pic:[0-9a-f]{64}/);
  assert.equal(p.a.getMap<unknown>(BLOBS).size, 3, 'each distinct content once');
  assert.deepStrictEqual(read(p.a, 'images'), nImages);
  assert.deepStrictEqual(read(p.a, 'cover'), nCover);
  p.merge();
  assert.deepStrictEqual(read(p.b, 'cover'), nCover);
});

test('fields named like built-in members (constructor, toString, hasOwnProperty, __proto__) add, change and remove cleanly', () => {
  const mk = (pairs: [string, unknown][]): Rec => {
    const o: Rec = {};
    for (const [k, v] of pairs) Object.defineProperty(o, k, { value: v, writable: true, enumerable: true, configurable: true });
    return o;
  };
  const names = ['constructor', 'toString', 'hasOwnProperty', '__proto__'];
  const base = mk([['a', 1]]);
  const p = pair({ o: base });
  const added = mk([['a', 1], ...names.map((n, i): [string, unknown] => [n, i])]);
  p.write(p.a, 'o', base, added);
  assert.equal(JSON.stringify(read(p.a, 'o')), JSON.stringify(added));
  assert.deepStrictEqual(Object.keys(read(p.a, 'o') as Rec), ['a', ...names]);
  const changed = mk([['a', 1], ...names.map((n, i): [string, unknown] => [n, i + 10])]);
  p.write(p.a, 'o', added, changed);
  assert.equal(JSON.stringify(read(p.a, 'o')), JSON.stringify(changed));
  for (const n of names) {
    const before = read(p.a, 'o') as Rec;
    const less = mk(Object.keys(before).filter((k) => k !== n).map((k): [string, unknown] => [k, Object.getOwnPropertyDescriptor(before, k)!.value]));
    p.write(p.a, 'o', before, less);
    assert.equal(JSON.stringify(read(p.a, 'o')), JSON.stringify(less), `removed ${n}`);
  }
  assert.equal(JSON.stringify(read(p.a, 'o')), '{"a":1}');
  // and a whole value holding them, written by toStored, round-trips
  const d = new Y.Doc();
  d.transact(() => metaOf(d).set('v', toStored(d, added, 'v')));
  assert.equal(JSON.stringify(read(d, 'v')), JSON.stringify(added));
});
