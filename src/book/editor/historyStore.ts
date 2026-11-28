/* BEUK:history-store — History kept one snapshot at a time.

   1.0 saves a book's History as two values: `history` (the snapshots, "packed": a picture, font, cover or research
   file the snapshot holds unchanged from the book is named {ref: id}; one the book has since changed or dropped is
   named by its place in the shared pool, {ref: id, pool: i}) and `historyPool` (that pool, one list per kind, every
   object written once however many snapshots hold it). One shared pool means two writers who each add a snapshot
   renumber each other's indices, so the pair cannot merge. Here each snapshot is stored with its own small pool, its
   {ref, pool: i} stand-ins renumbered into it, and the pair is rebuilt on export exactly as 1.0's histPack builds it
   (client/index.html, `histPack`): buckets fill in first-seen order across the snapshots, an object is shared when
   chopSameObj says it is the same, and `research` is left out of the pool when it is empty and the book had none.

   A pair that does not rebuild to the very same bytes (key order included) is not split: splitHistory says null and
   the caller keeps the two values whole, as before. */

export type EntryPool = { images: unknown[]; fonts: unknown[]; covers: unknown[]; research: unknown[] };
/** One snapshot, its stand-ins renumbered into `pool`. A {ref} (live) stand-in stays as it is. */
export type StoredEntry = { entry: Record<string, unknown>; pool: EntryPool };

type Rec = Record<string, unknown>;
type Bucket = keyof EntryPool;
const BUCKETS: readonly Bucket[] = ['images', 'fonts', 'covers', 'research'];

const isRec = (v: unknown): v is Rec => !!v && typeof v === 'object' && !Array.isArray(v);

/** 1.0's stableJson (client/index.html), character for character in behaviour: object keys sorted, arrays in order. */
export function stableJson(v: unknown): string {
  return Array.isArray(v)
    ? '[' + v.map(stableJson).join(',') + ']'
    : v && typeof v === 'object'
      ? '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + stableJson((v as Rec)[k])).join(',') + '}'
      : (JSON.stringify(v) as string);
}

/** 1.0's chopSameObj (client/index.html): the same id and data, and the rest equal key order aside. */
export function chopSameObj(a: unknown, b: unknown): boolean {
  const x = a as Rec, y = b as Rec;
  return !!a && !!b && x.id === y.id && x.data === y.data && stableJson(Object.assign({}, a, { data: '' })) === stableJson(Object.assign({}, b, { data: '' }));
}

/** {ref: string, pool: number}: a stand-in for an object kept in the pool. */
const isPoolRef = (o: unknown): o is Rec & { ref: string; pool: number } => isRec(o) && typeof o.ref === 'string' && typeof o.pool === 'number';

/** Where histPack puts stand-ins, and into which pool list: images, fonts, research.files and the cover. */
function mapStandIns(chopDoc: Rec, fn: (o: Rec & { ref: string; pool: number }, bucket: Bucket) => unknown): Rec {
  const out: Rec = {};
  for (const k of Object.keys(chopDoc)) {
    const v = chopDoc[k];
    const item = (bucket: Bucket) => (o: unknown) => (isPoolRef(o) ? fn(o, bucket) : o);
    if (k === 'images' && Array.isArray(v)) out[k] = v.map(item('images'));
    else if (k === 'fonts' && Array.isArray(v)) out[k] = v.map(item('fonts'));
    else if (k === 'research' && isRec(v) && Array.isArray(v.files)) out[k] = { ...v, files: v.files.map(item('research')) };
    else if (k === 'cover' && isPoolRef(v)) out[k] = fn(v, 'covers');
    else out[k] = v;
  }
  return out;
}

/** Structural equality with key order significant (what JSON.stringify equality means, without the string). */
function sameOrdered(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => sameOrdered(x, b[i]));
  if (isRec(a) && isRec(b)) {
    const ka = Object.keys(a), kb = Object.keys(b);
    return ka.length === kb.length && ka.every((k, i) => k === kb[i] && sameOrdered(a[k], b[k]));
  }
  return false;
}

/** The snapshots rebuilt as 1.0's histPack builds them: first-seen order across entries, shared by chopSameObj.
 *  `poolKeys` is the pool's own key order as splitHistory found it (the server's jsonb reorders it): the pool is written
 *  with exactly those keys in that order. A list left out of `poolKeys` is omitted when empty (as histPack leaves out an
 *  empty `research`) and written last when it holds something, so no picture is ever dropped. */
export function combineHistory(entries: readonly StoredEntry[], poolKeys: readonly string[]): { history: unknown[]; historyPool: Record<string, unknown> } {
  const pool: EntryPool = { images: [], fonts: [], covers: [], research: [] };
  const history = entries.map(({ entry, pool: own }) => {
    if (!isRec(entry.chopDoc)) return entry;
    const chopDoc = mapStandIns(entry.chopDoc, (o, bucket) => {
      const target = pool[bucket];
      const obj = (own[bucket] as unknown[])[o.pool];
      let i = target.findIndex((x) => chopSameObj(x, obj));
      if (i < 0) {
        target.push(obj);
        i = target.length - 1;
      }
      return { ...o, pool: i };
    });
    return { ...entry, chopDoc };
  });
  const historyPool: Record<string, unknown> = {};
  for (const k of poolKeys) if ((BUCKETS as readonly string[]).includes(k)) historyPool[k] = pool[k as Bucket];
  for (const b of BUCKETS) if (!(b in historyPool) && pool[b].length) historyPool[b] = pool[b];
  return { history, historyPool };
}

/** `history` and `historyPool` as one stored entry per snapshot, plus `poolKeys` (the pool's own key order, to be
 *  stored and handed back to combineHistory), or null when they must stay whole: an entry with no string id, ids that
 *  repeat, a pool index out of range, or a pair that combineHistory does not give back exactly. */
export function splitHistory(history: unknown, historyPool: unknown): { entries: StoredEntry[]; poolKeys: string[] } | null {
  if (!Array.isArray(history) || !isRec(historyPool)) return null;
  const global = {} as Record<Bucket, unknown[]>;
  for (const b of BUCKETS) {
    const list = historyPool[b];
    global[b] = Array.isArray(list) ? list : [];
  }
  const seen = new Set<string>();
  const out: StoredEntry[] = [];
  for (const e of history) {
    if (!isRec(e) || typeof e.id !== 'string' || !e.id || seen.has(e.id)) return null;
    seen.add(e.id);
    const pool: EntryPool = { images: [], fonts: [], covers: [], research: [] };
    const local: Record<Bucket, Map<number, number>> = { images: new Map(), fonts: new Map(), covers: new Map(), research: new Map() };
    let bad = false;
    const entry = isRec(e.chopDoc)
      ? {
          ...e,
          chopDoc: mapStandIns(e.chopDoc, (o, bucket) => {
            const j = o.pool;
            if (!Number.isInteger(j) || j < 0 || j >= global[bucket].length) {
              bad = true;
              return o;
            }
            let i = local[bucket].get(j);
            if (i === undefined) {
              pool[bucket].push(global[bucket][j]);
              i = pool[bucket].length - 1;
              local[bucket].set(j, i);
            }
            return { ...o, pool: i };
          }),
        }
      : e;
    if (bad) return null;
    out.push({ entry, pool });
  }
  const poolKeys = Object.keys(historyPool);
  return sameOrdered(combineHistory(out, poolKeys), { history, historyPool }) ? { entries: out, poolKeys } : null;
}
