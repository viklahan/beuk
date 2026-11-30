// @vitest-environment node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { combineHistory, chopSameObj, splitHistory, stableJson } from '../../src/book/editor/historyStore';
import { loadClosure, stateFromBook, type Closure } from '../src/closure/index';
import { fixtures } from './fixtures';

/* BEUK:history-store — the oracle: 1.0's own histPack (the generated closure) packs a History built from each fixture
   book; the stored-per-entry form must give back exactly what histPack gives. stableJson and chopSameObj are the very
   text of 1.0's functions, taken out of client/index.html and evaluated here. */

type Rec = Record<string, any>;
let c: Closure;
beforeAll(async () => {
  c = await loadClosure();
});

const html = readFileSync(fileURLToPath(new URL('../../client/index.html', import.meta.url)), 'utf8');
function oneZero() {
  const sj = /const stableJson = [\s\S]*?JSON\.stringify\(v\)\);/.exec(html)?.[0];
  const cs = /const chopSameObj = [\s\S]*?\{ data: "" \}\)\);/.exec(html)?.[0];
  if (!sj || !cs) throw new Error('client/index.html no longer carries stableJson / chopSameObj');
  return new Function(`${sj}\n${cs}\nreturn { stableJson, chopSameObj };`)() as { stableJson: (v: unknown) => string; chopSameObj: (a: unknown, b: unknown) => boolean };
}

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
const reorder = (o: Rec): Rec => Object.fromEntries(Object.entries(o).reverse());

/** A History for one fixture, in 1.0's state: a snapshot that still matches the book (names its pictures), two that hold
 *  pictures, a font, the cover and a research file the book does not (pooled; the second shares the pooled ones, keys in
 *  another order), and an entry with no document. */
function historyFor(state: Rec, reordered = true): Rec[] {
  const base = clone(state);
  delete base.history;
  delete base.historyPool;
  const entry = (id: string, doc: Rec): Rec => ({ id, name: id, auto: null, at: '2026-11-28T00:00:00.000Z', words: 1, doc });
  const changed = clone(base);
  changed.images = (changed.images || []).map((o: Rec) => ({ ...o, data: String(o.data) + 'x' }));
  changed.fonts = [...(changed.fonts || []), { id: 'hist-font', name: 'Hist', data: 'Zm9udA==', format: 'woff2' }];
  changed.cover = { id: 'hist-cover', name: 'c.png', type: 'image/png', data: 'Y292ZXI=' };
  changed.research = { files: [{ id: 'hist-r', name: 'r.txt', type: 'text/plain', size: 3, data: 'cmVz' }] };
  const shared = clone(changed);
  if (reordered) {
    shared.images = shared.images.map(reorder);
    shared.fonts = shared.fonts.map(reorder);
  }
  return [entry('h1', base), entry('h2', changed), entry('h3', shared), { id: 'h4', name: 'no doc' }];
}

describe('splitHistory / combineHistory against 1.0 histPack', () => {
  it("combineHistory(splitHistory(histPack(list))) equals histPack(list) for each fixture's history, the book loaded as 1.0's state", () => {
    let pooled = 0;
    let withImages = 0;
    for (const f of fixtures()) {
      const state = stateFromBook(c, f.book) as Rec;
      const list = historyFor(state);
      c.setState(state as never);
      const p = c.api.histPack(list);
      const pool = p.pool as Rec;
      pooled += pool.images.length + pool.fonts.length + pool.covers.length;
      if (pool.images.length) withImages++;
      const entries = splitHistory(p.history, pool);
      expect(entries, f.name).not.toBeNull();
      const back = combineHistory(entries!.entries, entries!.poolKeys);
      expect(JSON.stringify({ history: back.history, historyPool: back.historyPool }), f.name).toBe(JSON.stringify({ history: p.history, historyPool: p.pool }));
      // each entry holds only its own pool: every stand-in index is inside it
      expect(entries!.entries.length).toBe(list.length);
      expect(entries!.poolKeys).toEqual(Object.keys(pool));
    }
    expect(pooled).toBeGreaterThan(0);
    expect(withImages).toBeGreaterThan(0);
    console.log(`histPack oracle: ${fixtures().length} fixtures round-tripped, ${withImages} with pooled pictures, ${pooled} pooled objects in all`);
  });

  it("dropping any one snapshot and recombining equals 1.0's own path (normalizeHistory of the saved pair, drop one, histPack), pooled objects in other key orders included", () => {
    let checks = 0;
    for (const f of fixtures()) {
      const state = stateFromBook(c, f.book) as Rec;
      const list = historyFor(state, true);
      c.setState(state as never);
      const p = c.api.histPack(list);
      const sp = splitHistory(p.history, p.pool)!;
      expect(sp, f.name).not.toBeNull();
      // 1.0 loads a saved book with normalizeHistory (an entry with no document is not a snapshot and falls away)
      const loaded = c.api.normalizeHistory(p.history, p.pool) as Rec[];
      const stored = sp.entries.filter((e) => e.entry.id !== 'h4');
      expect(loaded.length, f.name).toBe(stored.length);
      for (let k = 0; k < loaded.length; k++) {
        const shorter = c.api.histPack(loaded.filter((_, i) => i !== k));
        const back = combineHistory(stored.filter((_, i) => i !== k), sp.poolKeys);
        expect(JSON.stringify({ history: back.history, historyPool: back.historyPool }), `${f.name} without ${k}`).toBe(JSON.stringify({ history: shorter.history, historyPool: shorter.pool }));
        checks++;
      }
    }
    console.log(`drop-one against 1.0's load path: ${checks} checks`);
  });
});

describe("stableJson and chopSameObj are 1.0's", () => {
  it("agree with 1.0's on every pooled object of every fixture, and on the variants a writer could make of each", () => {
    const one = oneZero();
    const objs: Rec[] = [];
    for (const f of fixtures()) {
      const state = stateFromBook(c, f.book) as Rec;
      const list = historyFor(state);
      c.setState(state as never);
      const pool = c.api.histPack(list).pool as Rec;
      for (const b of ['images', 'fonts', 'covers', 'research']) objs.push(...(pool[b] || []));
      for (const o of [...(state.images || []), ...(state.fonts || []), ...(state.cover ? [state.cover] : [])]) objs.push(o);
    }
    expect(objs.length).toBeGreaterThan(0);
    let pairs = 0;
    for (const a of objs) {
      expect(stableJson(a)).toBe(one.stableJson(a));
      expect(stableJson(a)).toBe(c.api.stableJson(a));
      for (const b of [a, reorder(a), { ...a, data: String(a.data) + 'x' }, { ...a, id: 'other' }, { ...a, extra: 1 }, null, undefined]) {
        expect(chopSameObj(a, b)).toBe(one.chopSameObj(a, b));
        pairs++;
      }
    }
    // across objects too (a sample of every fixture's pictures against each other)
    const sample = objs.filter((_, i) => i % 7 === 0).slice(0, 120);
    for (const a of sample) for (const b of sample) { expect(chopSameObj(a, b)).toBe(one.chopSameObj(a, b)); pairs++; }
    console.log(`chopSameObj/stableJson: ${objs.length} objects, ${pairs} pair checks against 1.0's own text`);
  });

  it('agree with 1.0 on odd values (nulls, primitives, nested, empty)', () => {
    const one = oneZero();
    const odd: unknown[] = [null, 0, 1, 'x', true, [], {}, [1, [2, { b: 1, a: [null] }]], { a: undefined, b: 1 }, { data: '', id: 'q' }, 'ab', ''];
    for (const v of odd) expect(stableJson(v)).toBe(one.stableJson(v));
    for (const a of odd) for (const b of odd) expect(chopSameObj(a, b)).toBe(one.chopSameObj(a, b));
  });
});
