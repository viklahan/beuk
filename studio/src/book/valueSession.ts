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
   `reset` takes it again when the session reopens. */

type Rec = Record<string, unknown>;
const setOwn = (o: Rec, k: string, v: unknown): void => {
  Object.defineProperty(o, k, { value: v, writable: true, enumerable: true, configurable: true });
};
/** A value as writeChanges compares it: absent or undefined is MISSING (the value does not exist). */
const side = (v: unknown): unknown => (v === undefined ? MISSING : v);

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
    for (const k of keys) this.bases.set(k, after[k] === undefined ? undefined : structuredClone(after[k]));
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
