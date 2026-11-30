import type * as Y from 'yjs';
import { MISSING, deepEqual, getMetaValue, writeChanges } from '@book/editor/index.js';

/* Agora Part 0B, Task 9: a long session writes against its own base.

   A 1.0 session (the Covenant room, the Style tab, the export, the notebook, the sample's sweep) loads a copy of some
   of the book's values when its state is loaded, lets 1.0's code change that copy, and writes back later: after a
   300 ms pause, at a call's end, after a confirm. Written against the book as it stands at that later moment
   (setMetaValue: the base read then), the session's whole stale value replaces what another tab changed in the
   meantime. Written against the values the session itself loaded (its base), only what the session changed is
   written (writeChanges), and the other tab's change stays.

   A ValueSession holds that base for a fixed set of top-level keys: each key's value as this session last read it
   (through the door, getMetaValue: a fresh copy, pictures filled in) or wrote it. The caller takes it at the moment
   its 1.0 state is (re)loaded, in the same synchronous step as the read that state is built from, so the two agree;
   `reset` takes it again when the session reopens.

   What a session writes (fix round 1, review I-1): the difference between ITS OWN serialized form when it loaded and
   its serialized form now, laid over the stored base (patchValue) — never 1.0's whole serialized value against the
   raw stored one. 1.0's normalizers fill in what a stored value lacks (a cover recipe's wrap and elements, an entry's
   description, a note's title); written whole, those defaults went over a field another tab had set, and wrote
   settings this writer never touched. */

type Rec = Record<string, unknown>;
const setOwn = (o: Rec, k: string, v: unknown): void => {
  Object.defineProperty(o, k, { value: v, writable: true, enumerable: true, configurable: true });
};
/** A value as writeChanges compares it: absent or undefined is MISSING (the value does not exist). */
const side = (v: unknown): unknown => (v === undefined ? MISSING : v);
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const same = (a: unknown, b: unknown): boolean => deepEqual(side(a), side(b));
/** A copy of a plain (JSON) value: objects and arrays copied, strings shared (immutable: a picture's bytes are not
 *  copied). undefined fields are left out. */
export function plainCopy<T>(v: T): T {
  if (Array.isArray(v)) return v.map((x) => plainCopy(x)) as T;
  if (!isRec(v)) return v;
  const o: Rec = {};
  for (const k of Object.keys(v)) if (v[k] !== undefined) setOwn(o, k, plainCopy(v[k]));
  return o as T;
}
/** A list whose elements are all objects with distinct non-empty string ids (merged element by element). */
function byId(v: unknown): Map<string, Rec> | null {
  if (!Array.isArray(v)) return null;
  const m = new Map<string, Rec>();
  for (const e of v) {
    if (!isRec(e) || typeof e.id !== 'string' || !e.id || m.has(e.id)) return null;
    m.set(e.id, e);
  }
  return m;
}

/** `base` (the stored value) with only what changed from `prev` to `now` (two serialized forms of the session's own
 *  state: as it loaded or last wrote, and now) laid over it, and nothing else: a field the serializer filled in or
 *  dropped, but that did not change between the two, keeps its stored form. Objects field by field, in the session's
 *  order (ruling R57): `now`'s keys first, in `now`'s order, each patched; then the stored keys the session never had
 *  (in `base`, in neither `prev` nor `now`), in their stored order; a key `prev` has and `now` has not goes. So a
 *  session's write is exactly what 1.0 writes when nothing else changed (a note stored before its files came gets
 *  `files` where 1.0's nbPack puts it, before `at`). The order only: no value differs from the field-by-field patch.
 *  A list of objects with ids element by element (an element the session added is taken whole as serialized; one it
 *  removed goes; one it kept is patched; the order is the session's; a stored element its serializer dropped stays,
 *  after them); anything else is replaced. undefined: no value. */
export function patchValue(base: unknown, prev: unknown, now: unknown): unknown {
  if (same(prev, now)) return base;
  if (isRec(prev) && isRec(now) && isRec(base)) {
    const out: Rec = {};
    const field = (k: string): void => {
      const v = patchValue(Object.hasOwn(base, k) ? base[k] : undefined, prev[k], now[k]);
      if (v !== undefined) setOwn(out, k, plainCopy(v));
    };
    // the session's keys, in its order
    for (const k of Object.keys(now)) field(k);
    // a key only `prev` has: the session removed it (patchValue gives undefined), unless the patch keeps a stored form
    for (const k of Object.keys(prev)) if (!Object.hasOwn(now, k)) field(k);
    // the stored keys the session never had, in their stored order
    for (const k of Object.keys(base)) {
      if (!Object.hasOwn(prev, k) && !Object.hasOwn(now, k) && base[k] !== undefined) setOwn(out, k, plainCopy(base[k]));
    }
    return out;
  }
  const bm = byId(base), pm = byId(prev), nm = byId(now);
  if (bm && pm && nm) {
    const out: unknown[] = [];
    for (const [id, e] of nm) {
      const b = bm.get(id), p = pm.get(id);
      out.push(b && p ? patchValue(b, p, e) : plainCopy(e));
    }
    for (const [id, b] of bm) if (!pm.has(id) && !nm.has(id)) out.push(b);
    return out;
  }
  return plainCopy(now);
}

export class ValueSession {
  private readonly bases = new Map<string, unknown>();

  constructor(
    private readonly ydoc: Y.Doc,
    private readonly keys: readonly string[],
  ) {
    this.reset();
  }

  /** The value this session last read or wrote for `key` (undefined: the book had none). The session's own copy: the
   *  caller must not change it. */
  base(key: string): unknown {
    this.known(key);
    return this.bases.get(key);
  }

  /** The keys of `after` whose value differs from this session's base (the door's own equality: what `flush` would
   *  write). */
  changed(after: Record<string, unknown>): string[] {
    return Object.keys(after).filter((k) => {
      this.known(k);
      return !deepEqual(side(this.bases.get(k)), side(after[k]));
    });
  }

  /** Write, for the keys given, what changed between this session's base and `after` (writeChanges: one transaction,
   *  under `origin` when given; inside the caller's own transaction it joins that one); undefined removes a key. Those
   *  bases then become `after` (a copy). Nothing changed: no transaction at all. Returns the keys written. */
  flush(after: Record<string, unknown>, origin?: unknown): string[] {
    const keys = Object.keys(after);
    const before: Rec = {};
    for (const k of keys) {
      this.known(k);
      setOwn(before, k, this.bases.get(k));
    }
    let written: string[] = [];
    if (this.changed(after).length) {
      if (origin === undefined) written = writeChanges(this.ydoc, before, after);
      else
        this.ydoc.transact(() => {
          written = writeChanges(this.ydoc, before, after);
        }, origin);
    }
    for (const k of keys) this.bases.set(k, plainCopy(after[k]));
    return written;
  }

  /** Read every base again (the session reopens on the book as it stands). */
  reset(): void {
    for (const k of this.keys) this.bases.set(k, getMetaValue(this.ydoc, k));
  }

  private known(key: string): void {
    if (!this.keys.includes(key)) throw new Error(`ValueSession: "${key}" is not one of this session's keys (${this.keys.join(', ')})`);
  }
}
