import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { fixturePath } from './book-fixtures.js';
import { chopSameObj, combineHistory, splitHistory, stableJson, type StoredEntry } from '../src/book/editor/historyStore.js';

/* BEUK:history-store — History snapshots kept one entry at a time, each with its own small pool, and recombined exactly
   as 1.0's histPack builds them. (The oracle against 1.0's own histPack is studio/test/history-store.test.ts.) */

type Rec = Record<string, any>;

function fixtureBooks(): { name: string; book: Rec }[] {
  const out: { name: string; book: Rec }[] = [];
  for (const dir of ['real', 'legacy'])
    for (const f of readdirSync(fixturePath(dir)).filter((x) => x.endsWith('.json')).sort())
      out.push({ name: `${dir}/${f}`, book: (JSON.parse(readFileSync(fixturePath(dir, f), 'utf8')) as Rec).book });
  return out;
}

const img = (id: string, data: string, extra: Rec = {}): Rec => ({ id, name: id + '.png', type: 'image/png', data, ...extra });
const snap = (id: string, chopDoc: Rec): Rec => ({ id, name: '', auto: null, at: '2026-11-28T00:00:00.000Z', words: 3, chopDoc });

/** A packed pair as 1.0 writes it: two snapshots, a picture both share, a font, a cover, a research file. */
function pair(): { history: Rec[]; historyPool: Rec } {
  return {
    history: [
      snap('a', { sections: [], images: [{ ref: 'i1' }, { ref: 'i2', pool: 0 }], fonts: [{ ref: 'f1', pool: 0 }], cover: { ref: 'cover', pool: 0 }, research: { files: [{ ref: 'r1', pool: 0 }] } }),
      snap('b', { sections: [], images: [{ ref: 'i2', pool: 0 }, { ref: 'i3', pool: 1 }], cover: { ref: 'cover' } }),
    ],
    historyPool: { images: [img('i2', 'AAA'), img('i3', 'BBB')], fonts: [{ id: 'f1', data: 'FFF' }], covers: [{ id: 'cover', data: 'CCC' }], research: [{ id: 'r1', data: 'RRR' }] },
  };
}

test('every fixture with History: splitHistory then combineHistory gives back the very pair (or split says null)', () => {
  for (const { name, book } of fixtureBooks()) {
    const r = splitHistory(book.history, book.historyPool);
    if (r === null) continue;
    const back = combineHistory(r.entries, r.poolKeys);
    assert.equal(JSON.stringify({ history: back.history, historyPool: back.historyPool }), JSON.stringify({ history: book.history, historyPool: book.historyPool }), name);
  }
});

test('report: how many fixtures split, how many stay whole', () => {
  const books = fixtureBooks();
  const whole: string[] = [];
  let split = 0;
  let withEntries = 0;
  for (const { name, book } of books) {
    const r = splitHistory(book.history, book.historyPool);
    if (r === null) whole.push(name);
    else {
      split++;
      if (r.entries.length) withEntries++;
    }
  }
  console.log(`History fixtures: ${books.length} total, ${split} split (${withEntries} with at least one entry), ${whole.length} whole${whole.length ? ': ' + whole.join(', ') : ''}`);
  assert.equal(split + whole.length, books.length);
});

test('a hand-built pair splits per entry, renumbers each entry into its own pool, and combines back to the very pair', () => {
  const p = pair();
  const sp = splitHistory(p.history, p.historyPool)!;
  assert.ok(sp);
  assert.deepEqual(sp.poolKeys, ['images', 'fonts', 'covers', 'research']);
  const r = sp.entries;
  assert.equal(r.length, 2);
  assert.deepEqual(r[0].pool, { images: [p.historyPool.images[0]], fonts: p.historyPool.fonts, covers: p.historyPool.covers, research: p.historyPool.research });
  assert.deepEqual(r[1].pool, { images: [p.historyPool.images[0], p.historyPool.images[1]], fonts: [], covers: [], research: [] });
  assert.deepEqual((r[1].entry.chopDoc as Rec).images, [{ ref: 'i2', pool: 0 }, { ref: 'i3', pool: 1 }]);
  assert.deepEqual((r[1].entry.chopDoc as Rec).cover, { ref: 'cover' }); // a live stand-in stays as it is
  const back = combineHistory(r, sp.poolKeys);
  assert.equal(JSON.stringify(back), JSON.stringify(p));
});

test('combine does not touch its input', () => {
  const p = pair();
  const r = splitHistory(p.history, p.historyPool)!.entries;
  const before = JSON.stringify(r);
  combineHistory(r, ['images', 'fonts', 'covers', 'research']);
  assert.equal(JSON.stringify(r), before);
});

test('an entry with no id: null (the pair stays whole)', () => {
  const p = pair();
  delete p.history[1].id;
  assert.equal(splitHistory(p.history, p.historyPool), null);
  const q = pair();
  q.history[0].id = 7;
  assert.equal(splitHistory(q.history, q.historyPool), null);
  const e = pair();
  e.history[0].id = '';
  assert.equal(splitHistory(e.history, e.historyPool), null);
});

test('repeated ids, a pool index out of range, an unused pool item, a changed key order, a non-list: null', () => {
  const dup = pair();
  dup.history[1].id = 'a';
  assert.equal(splitHistory(dup.history, dup.historyPool), null);
  const range = pair();
  (range.history[1].chopDoc.images as Rec[])[1].pool = 5;
  assert.equal(splitHistory(range.history, range.historyPool), null);
  const orphan = pair();
  orphan.historyPool.images.push(img('i9', 'ZZZ'));
  assert.equal(splitHistory(orphan.history, orphan.historyPool), null);
  const order = pair();
  order.historyPool = { fonts: order.historyPool.fonts, images: order.historyPool.images, covers: order.historyPool.covers, research: order.historyPool.research };
  assert.ok(splitHistory(order.history, order.historyPool)); // a pool key order is kept (poolKeys), not an error
  const odd = pair();
  odd.historyPool.extra = [];
  assert.equal(splitHistory(odd.history, odd.historyPool), null); // a list nobody knows
  const nokey = pair();
  delete nokey.historyPool.images;
  assert.equal(splitHistory(nokey.history, nokey.historyPool), null); // pictures named but their list missing
  assert.equal(splitHistory('nope', pair().historyPool), null);
  assert.equal(splitHistory(pair().history, null), null);
  assert.equal(splitHistory(undefined, undefined), null);
});

test('two entries sharing one pooled picture: one pool item after combine, both refs pointing at it', () => {
  const a = img('p', 'DATA', { w: 1 });
  const same = { w: 1, data: 'DATA', type: 'image/png', name: 'p.png', id: 'p' }; // the same picture, keys in another order
  const e = (id: string, pic: Rec): StoredEntry => ({
    entry: { id, name: '', chopDoc: { sections: [], images: [{ ref: 'p', pool: 0 }] } },
    pool: { images: [pic], fonts: [], covers: [], research: [] },
  });
  const out = combineHistory([e('x', a), e('y', same)], ['images', 'fonts', 'covers']);
  assert.equal((out.historyPool.images as unknown[]).length, 1);
  assert.deepEqual(out.historyPool.images, [a]);
  for (const h of out.history as Rec[]) assert.deepEqual(h.chopDoc.images, [{ ref: 'p', pool: 0 }]);
  assert.deepEqual(Object.keys(out.historyPool), ['images', 'fonts', 'covers']); // research left out: empty and not had
  // a different picture under the same id is a second item
  const other = img('p', 'OTHER', { w: 1 });
  assert.equal((combineHistory([e('x', a), e('y', other)], ['images', 'fonts', 'covers']).historyPool.images as unknown[]).length, 2);
});

test('buckets fill in first-seen order across entries; research is left out only when empty and not had before', () => {
  const mk = (id: string, ...imgs: Rec[]): StoredEntry => ({
    entry: { id, chopDoc: { sections: [], images: imgs.map((o, i) => ({ ref: o.id, pool: i })) } },
    pool: { images: imgs, fonts: [], covers: [], research: [] },
  });
  const A = img('A', '1'), B = img('B', '2'), C = img('C', '3');
  const out = combineHistory([mk('x', B, A), mk('y', C, A)], ['images', 'fonts', 'covers']);
  assert.deepEqual((out.historyPool.images as Rec[]).map((o) => o.id), ['B', 'A', 'C']);
  assert.deepEqual((out.history[1] as Rec).chopDoc.images, [{ ref: 'C', pool: 2 }, { ref: 'A', pool: 1 }]);
  assert.deepEqual(combineHistory([], ['images', 'fonts', 'covers']), { history: [], historyPool: { images: [], fonts: [], covers: [] } });
  assert.deepEqual(combineHistory([], ['images', 'fonts', 'covers', 'research']), { history: [], historyPool: { images: [], fonts: [], covers: [], research: [] } });
});

test('an entry with no snapshot document, and one with a whole doc, pass through unchanged', () => {
  const history = [{ id: 'n', name: 'no doc' }, { id: 'd', doc: { sections: [], images: [img('i', 'X')] } }];
  const historyPool = { images: [], fonts: [], covers: [] };
  const r = splitHistory(history, historyPool)!;
  assert.ok(r);
  assert.equal(JSON.stringify(combineHistory(r.entries, r.poolKeys)), JSON.stringify({ history, historyPool }));
});

test("stableJson and chopSameObj: 1.0's rules (key order aside; data and id compared exactly)", () => {
  assert.equal(stableJson({ b: [1, { z: 1, a: 2 }], a: null }), '{"a":null,"b":[1,{"a":2,"z":1}]}');
  assert.equal(stableJson('x'), '"x"');
  assert.equal(chopSameObj(img('a', 'D', { k: 1 }), { k: 1, data: 'D', id: 'a', type: 'image/png', name: 'a.png' }), true);
  assert.equal(chopSameObj(img('a', 'D'), img('a', 'E')), false);
  assert.equal(chopSameObj(img('a', 'D'), img('b', 'D')), false);
  assert.equal(chopSameObj(img('a', 'D'), img('a', 'D', { extra: 1 })), false);
  assert.equal(chopSameObj(null, img('a', 'D')), false);
  assert.equal(chopSameObj(undefined, undefined), false);
});

/** The server stores books as jsonb, which reorders an object's keys (shorter first, then by name). */
const jsonbOrder = (o: Rec): Rec => Object.fromEntries(Object.keys(o).sort((a, b) => a.length - b.length || (a < b ? -1 : 1)).map((k) => [k, o[k]]));

test('a pair whose pool is in jsonb key order splits and recombines byte-identical (with and without research)', () => {
  for (const withResearch of [false, true]) {
    const p = pair();
    if (!withResearch) {
      delete p.historyPool.research; // 1.0 leaves an empty research out; the snapshot names no research file then
      delete p.history[0].chopDoc.research;
    }
    const pool = jsonbOrder(p.historyPool);
    assert.deepEqual(Object.keys(pool).slice(0, 2), ['fonts', 'covers']); // the order the server gives
    const sp = splitHistory(p.history, pool);
    assert.ok(sp, 'split, not whole');
    assert.deepEqual(sp.poolKeys, Object.keys(pool));
    const back = combineHistory(sp.entries, sp.poolKeys);
    assert.equal(JSON.stringify(back), JSON.stringify({ history: p.history, historyPool: pool }));
  }
});

test('an empty History from the shelf (pool in jsonb order) splits to no entries and recombines exactly', () => {
  const pool = jsonbOrder({ images: [], fonts: [], covers: [] });
  const sp = splitHistory([], pool)!;
  assert.ok(sp);
  assert.deepEqual(sp.entries, []);
  assert.equal(JSON.stringify(combineHistory(sp.entries, sp.poolKeys)), JSON.stringify({ history: [], historyPool: pool }));
});

test('a pool key order never seen before (research first) still recombines exactly', () => {
  const p = pair();
  const pool = { research: p.historyPool.research, covers: p.historyPool.covers, images: p.historyPool.images, fonts: p.historyPool.fonts };
  const sp = splitHistory(p.history, pool)!;
  assert.ok(sp);
  assert.deepEqual(sp.poolKeys, ['research', 'covers', 'images', 'fonts']);
  assert.equal(JSON.stringify(combineHistory(sp.entries, sp.poolKeys)), JSON.stringify({ history: p.history, historyPool: pool }));
});

test('a list left out of poolKeys is omitted when empty and still written when it holds something', () => {
  const p = pair();
  const sp = splitHistory(p.history, p.historyPool)!;
  const out = combineHistory(sp.entries, ['images', 'fonts']);
  assert.deepEqual(Object.keys(out.historyPool), ['images', 'fonts', 'covers', 'research']);
  assert.deepEqual(Object.keys(combineHistory([], ['images', 'fonts', 'covers']).historyPool), ['images', 'fonts', 'covers']);
});
