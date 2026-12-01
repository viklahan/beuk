import 'fake-indexeddb/auto';
import { beforeAll, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { BODY_ROOT, attachBody, bodyFragment, detachBody, exportBook, importBook, sectionKeys, setMetaValue } from '../../src/book/editor/index';
import { loadClosure, type Closure } from '../src/closure/index';
import { exportBookKept, importStateOf, preOf, preSame, preState } from '../src/import/import';
import { fixtures } from './fixtures';

/* PERF (2026-12-01): the import session around every click on the report is cheaper (src/import/import.ts, "PERF"),
   and must give exactly what it gave before. These pin both changes against what they replace:
   1. exportBookKept(ydoc) is exportBook(ydoc), whatever happened to the book (or to a copy a session held) since;
   2. preOf / preSame / preState answer as clone(state) / same(pre[k], v) / clone(state) did, on every fixture's
      arrived state and on the awkward values JSON drops or renames. */

type Rec = Record<string, unknown>;
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const books = fixtures('all');

describe('PERF 1: exportBookKept is exportBook', () => {
  it(`on every fixture (${books.length}): kept, again, after a session changed its copy, after the spine changed, after a chapter's text changed`, () => {
    let checked = 0;
    for (const f of books) {
      const { ydoc } = importBook(f.book);
      expect(exportBookKept(ydoc), `${f.name}: first`).toStrictEqual(exportBook(ydoc));
      const held = exportBookKept(ydoc);
      expect(held, `${f.name}: kept`).toStrictEqual(exportBook(ydoc));
      // a session changing the copy it was given reaches no later session
      if (held.meta) (held.meta as Rec).title = 'changed by a session';
      (held.sections as Rec[])[0]!.title = 'changed by a session';
      held.extra = 1;
      expect(exportBookKept(ydoc), `${f.name}: after a session changed its copy`).toStrictEqual(exportBook(ydoc));
      // the spine changes: a top-level value
      setMetaValue(ydoc, 'subtitle', 'A subtitle set after the first read ' + f.name);
      const a = exportBookKept(ydoc);
      expect(a, `${f.name}: after the spine changed`).toStrictEqual(exportBook(ydoc));
      expect(a.subtitle).toBe('A subtitle set after the first read ' + f.name);
      // a chapter's text changes (its body doc, not the spine)
      const key = sectionKeys(ydoc).find((k) => { const fr = bodyFragment(ydoc, k); return !!fr && !!firstText(fr); });
      if (key) {
        const frag = bodyFragment(ydoc, key)!;
        const before = JSON.stringify(exportBookKept(ydoc));
        frag.doc!.transact(() => firstText(frag)!.insert(0, 'Typed after the first read. '));
        const b = exportBookKept(ydoc);
        expect(b, `${f.name}: after a chapter's text changed`).toStrictEqual(exportBook(ydoc));
        expect(JSON.stringify(b)).not.toBe(before);
        checked++;
      }
      ydoc.destroy();
    }
    expect(checked).toBeGreaterThan(5); // the body-doc case really ran
  });

  it("a chapter's body detached and another attached, with no transaction on either: read afresh", () => {
    const f = books.find((x) => x.name === 'real/lantern-coast-book-one') ?? books[0]!;
    const { ydoc } = importBook(f.book);
    const at = sectionKeys(ydoc).findIndex((k) => { const fr = bodyFragment(ydoc, k); return !!fr && !!firstText(fr); });
    const key = sectionKeys(ydoc)[at]!;
    const first = exportBookKept(ydoc);
    // another body for the same chapter, its text made before it is attached (no transaction on the spine or the
    // body the spine knows afterwards)
    const other = new Y.Doc();
    const { ydoc: scratch } = importBook(f.book);
    const src = bodyFragment(scratch, sectionKeys(scratch)[at]!)!;
    Y.applyUpdate(other, Y.encodeStateAsUpdate(src.doc!));
    other.transact(() => firstText(other.getXmlFragment(BODY_ROOT))!.insert(0, 'Another body. '));
    detachBody(ydoc, key);
    attachBody(ydoc, key, other);
    const second = exportBookKept(ydoc);
    expect(second).toStrictEqual(exportBook(ydoc));
    expect(JSON.stringify(second)).not.toBe(JSON.stringify(first));
    ydoc.destroy();
    scratch.destroy();
  });
});

/** The first text node inside a chapter's body (a paragraph's text): where a writer's typing lands. */
function firstText(node: Y.XmlFragment | Y.XmlElement): Y.XmlText | null {
  for (const ch of node.toArray()) {
    if (ch instanceof Y.XmlText) return ch;
    if (ch instanceof Y.XmlElement) {
      const t = firstText(ch);
      if (t) return t;
    }
  }
  return null;
}

describe('PERF 2: the state as the session began, as JSON', () => {
  let c: Closure;
  beforeAll(async () => {
    c = await loadClosure();
  });

  it(`on every fixture's arrived state (${books.length}): preState is clone(state), and preSame is same(pre[k], v) before and after the state changes`, () => {
    for (const f of books) {
      const { ydoc } = importBook(f.book);
      const { state } = importStateOf(c, ydoc) as { state: Rec };
      const p = preOf(state);
      const pre = clone(state);
      expect(preState(p), f.name).toStrictEqual(pre);
      expect(Object.keys(preState(p))).toEqual(Object.keys(pre));
      for (const k of ['sections', 'meta', 'images', 'importReport', 'history', 'theme', 'nothingHere']) {
        expect(preSame(p, k, state[k]), `${f.name} ${k} unchanged`).toBe(same(pre[k], state[k]));
      }
      // 1.0's code changes the state: each answer still matches same()
      const sections = state.sections as Rec[];
      sections[0]!.title = String(sections[0]!.title ?? '') + ' (edited)';
      (state.meta as Rec).subtitle = 'edited';
      state.importReport = { items: [] };
      for (const k of ['sections', 'meta', 'images', 'importReport']) {
        expect(preSame(p, k, state[k]), `${f.name} ${k} changed`).toBe(same(pre[k], state[k]));
      }
      ydoc.destroy();
    }
  });

  it('the values JSON drops or renames: undefined, functions, NaN, dates, nested undefined, an own "__proto__" key, key order', () => {
    const state: Rec = { b: 1, a: undefined, f: () => 1, n: NaN, d: new Date(0), nest: { x: undefined, y: [undefined, 1] }, z: null };
    Object.defineProperty(state, '__proto__', { value: { own: true }, enumerable: true, configurable: true, writable: true });
    const p = preOf(state);
    const pre = clone(state);
    expect(preState(p)).toStrictEqual(pre);
    expect(Object.keys(preState(p))).toEqual(Object.keys(pre));
    expect(Object.getPrototypeOf(preState(p))).toBe(Object.prototype);
    for (const k of Object.keys(state).concat(['missing'])) {
      expect(preSame(p, k, state[k]), k).toBe(same(pre[k], state[k]));
      expect(preSame(p, k, 'other'), k + ' against another value').toBe(same(pre[k], 'other'));
      expect(preSame(p, k, null), k + ' against null').toBe(same(pre[k], null));
    }
  });
});
