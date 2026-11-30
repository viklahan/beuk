import * as Y from 'yjs';
import { sha256Hex } from './sha256.js';

/* BEUK:editor-pics — the content-addressed picture store (`blobs`), moved out of model.ts unchanged so that model.ts,
   values.ts and v2.ts all import it without an import cycle (Agora Part 0B, Task 1 review M5).

   `blobs` (Y.Map, step 5 wave 1c fix round 1): the book's pictures, fonts, cover and research files, each distinct
   content ONCE, keyed by the SHA-256 of its bytes: { mediaType, data }. In a stored value such an object's `data` holds
   1.0's own name for it, "beuk-pic:<sha256>" (1.0's packed device record, BEUK:localpics, f072a76). 1.0's rule picks
   what is named (picObjects / localPackRecord): an object with a string mediaType and string data of at least 1,024
   characters that is canonical base64; anything else stays inline. */

export const BLOBS = 'blobs';
/** model v3's two-phase collect: sha -> the time (ms) a collect first found the picture unnamed (model.ts collectBlobs). */
export const BLOB_MARKS = 'blobMarks';
/** The transaction origin of 2.0's own storage housekeeping (packing, a blob let go): never a writer's edit. */
export const BLOB_ORIGIN = 'beuk-blobs';
/** 1.0's PIC_REF / PIC_MIN (BEUK:pics, BEUK:localpics). */
export const PIC_REF = 'beuk-pic:';
export const PIC_MIN = 1024;

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
/** Own data property, so a key such as "__proto__" is set as data, never as the prototype. */
const setOwn = (o: Rec, k: string, v: unknown): void => {
  Object.defineProperty(o, k, { value: v, writable: true, enumerable: true, configurable: true });
};

/** 1.0's picIsRef. */
export const isPicRef = (v: unknown): v is string => typeof v === 'string' && v.length === 73 && v.startsWith(PIC_REF) && /^[0-9a-f]{64}$/.test(v.slice(9));

/** 1.0's picSwap: a copy of `v` with each picture-shaped object's `data` (a string beside a string `mediaType`) replaced
 *  by swap(data) when that returns a string; only the objects on the way to a change are copied. */
export function picSwapValue(v: unknown, swap: (data: string, owner: Rec) => string | null): unknown {
  if (Array.isArray(v)) {
    let out: unknown[] | null = null;
    for (let i = 0; i < v.length; i++) {
      const x = v[i], y = x && typeof x === 'object' ? picSwapValue(x, swap) : x;
      if (y !== x) {
        if (!out) out = v.slice();
        out[i] = y;
      }
    }
    return out || v;
  }
  if (!isRec(v)) return v;
  let out: Rec | null = null;
  for (const k of Object.keys(v)) {
    const x = v[k];
    let y = x;
    if (k === 'data' && typeof x === 'string' && typeof v.mediaType === 'string') {
      const r = swap(x, v);
      if (typeof r === 'string') y = r;
    } else if (x && typeof x === 'object') y = picSwapValue(x, swap);
    if (y !== x) {
      if (!out) out = { ...v };
      setOwn(out, k, y);
    }
  }
  return out || v;
}

const shaMemo = new Map<string, string>();
/** 1.0's picShaOf: the SHA-256 of the bytes a canonical base64 string holds, or "" (not canonical: stays inline). */
export function shaOfData(data: string): string {
  const hit = shaMemo.get(data);
  if (hit !== undefined) return hit;
  let sha = '';
  try {
    const bin = atob(data);
    if (btoa(bin) === data) {
      const b = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
      sha = sha256Hex(b);
    }
  } catch {
    sha = '';
  }
  shaMemo.set(data, sha);
  while (shaMemo.size > 400) shaMemo.delete(shaMemo.keys().next().value!);
  return sha;
}

/** The pictures whose bytes a transaction has set already (so one write sets each picture's bytes once). */
const setInTransaction = new WeakMap<Y.Transaction, Set<string>>();

/** A value as it is stored: each big picture's data named (1.0's localPackRecord rule). With `write`, a content not in
 *  `blobs` yet is added there. With `fresh` too (model v3: the value goes into a NEW Yjs entry), a content already in
 *  `blobs` is set again, once per transaction: a picture's bytes then sit in an entry at least as new as every name
 *  of it, so another writer's concurrent collect (which deletes only the entry it saw) cannot leave the name without
 *  its bytes, with no window (Agora Part 0B, Task 4 "HOLE"). Without `fresh` an existing entry is never set again
 *  (v2, unchanged; and model v3's History writes, whose pooled pictures keepReferencedBlobs keeps instead, ruling R13).
 *  Call inside the write's transaction. */
export function packValue(ydoc: Y.Doc, v: unknown, write: boolean, fresh = false): unknown {
  if (!v || typeof v !== 'object') return v;
  const blobs = ydoc.getMap<unknown>(BLOBS);
  return picSwapValue(v, (data, owner) => {
    if (data.length < PIC_MIN || isPicRef(data)) return null;
    const sha = shaOfData(data);
    if (!sha) return null;
    if (write) {
      const tr = ydoc._transaction;
      const done = tr ? setInTransaction.get(tr) : undefined;
      if (!blobs.has(sha) || (fresh && !done?.has(sha))) {
        blobs.set(sha, { mediaType: String(owner.mediaType), data });
        if (tr) {
          if (done) done.add(sha);
          else setInTransaction.set(tr, new Set([sha]));
        }
      }
      // a name written again clears the two-phase collect's mark (model v3; a doc with no marks is left as it is)
      if (ydoc.share.has(BLOB_MARKS)) {
        const marks = ydoc.getMap<unknown>(BLOB_MARKS);
        if (marks.has(sha)) marks.delete(sha);
      }
    }
    return PIC_REF + sha;
  });
}

/** A stored value with its pictures' names filled back in from `blobs` (a name the store does not hold stays a name). */
export function unpackValue(ydoc: Y.Doc, v: unknown): unknown {
  if (!v || typeof v !== 'object') return v;
  const blobs = ydoc.getMap<unknown>(BLOBS);
  if (!blobs.size) return v;
  return picSwapValue(v, (x) => {
    if (!isPicRef(x)) return null;
    const b = blobs.get(x.slice(PIC_REF.length)) as { data?: unknown } | undefined;
    return b && typeof b.data === 'string' ? b.data : null;
  });
}
