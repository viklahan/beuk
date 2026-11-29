/*
 * The remembered place (design: "It remembers your place per book and per mode"; "Opening: the first time, on the
 * closed cover; after that, where you left off"). In this device's localStorage under `beuk.viewer.v1`, per book id
 * and per mode, never in the book. At most 50 books: the one read longest ago goes first. Every read and write is
 * guarded: storage that is blocked, full or corrupt opens the book as on the first time, on the closed cover.
 */
export const PLACE_KEY = 'beuk.viewer.v1';
export const PLACE_BOOKS_MAX = 50;

/** Print: the spread, and whether the book was open (a book left closed opens on its cover). E-book: the section by
 *  id and how far through it (0..1). */
export type PrintPlace = { spread: number; open: boolean };
export type EbookPlace = { section: string; frac: number };
type Entry = { t: number; print?: PrintPlace; ebook?: EbookPlace };
type Store = { v: 1; books: Record<string, Entry> };

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}
function read(): Store {
  try {
    const raw = storage()?.getItem(PLACE_KEY);
    if (!raw) return { v: 1, books: {} };
    const v = JSON.parse(raw) as Partial<Store> | null;
    if (!v || typeof v !== 'object' || v.v !== 1 || !v.books || typeof v.books !== 'object') return { v: 1, books: {} };
    /* only entries that are objects: one null (or anything else) left in storage would otherwise make every later save
       throw on it (re-review: caught, so nothing was ever saved again) */
    const books: Record<string, Entry> = {};
    for (const [id, e] of Object.entries(v.books)) if (e && typeof e === 'object' && !Array.isArray(e)) books[id] = e as Entry;
    return { v: 1, books };
  } catch {
    return { v: 1, books: {} };
  }
}
const num = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

/** Where the reader left `bookId` in `mode`, or null (the first time, or nothing usable stored). */
export function loadPlace(bookId: string, mode: 'print'): PrintPlace | null;
export function loadPlace(bookId: string, mode: 'ebook'): EbookPlace | null;
export function loadPlace(bookId: string, mode: 'print' | 'ebook'): PrintPlace | EbookPlace | null {
  if (!bookId) return null;
  const e = read().books[bookId];
  if (!e || typeof e !== 'object') return null;
  if (mode === 'print') {
    const p = e.print;
    return p && num(p.spread) && p.spread >= 0 ? { spread: Math.floor(p.spread), open: !!p.open } : null;
  }
  const b = e.ebook;
  return b && typeof b.section === 'string' && b.section && num(b.frac) ? { section: b.section, frac: Math.min(0.999, Math.max(0, b.frac)) } : null;
}

/** Remember where the reader is in `bookId` for `mode`; true when it was written. Never throws. */
export function savePlace(bookId: string, mode: 'print', place: PrintPlace): boolean;
export function savePlace(bookId: string, mode: 'ebook', place: EbookPlace): boolean;
export function savePlace(bookId: string, mode: 'print' | 'ebook', place: PrintPlace | EbookPlace): boolean {
  if (!bookId) return false;
  try {
    const st = storage();
    if (!st) return false;
    const s = read();
    const e: Entry = { ...(s.books[bookId] ?? {}), t: Date.now() };
    if (mode === 'print') e.print = place as PrintPlace;
    else e.ebook = place as EbookPlace;
    s.books[bookId] = e;
    const ids = Object.keys(s.books);
    if (ids.length > PLACE_BOOKS_MAX) {
      const when = (id: string) => {
        const t = s.books[id]?.t;
        return num(t) ? t : 0;
      };
      ids.sort((a, b) => when(a) - when(b));
      for (const id of ids.slice(0, ids.length - PLACE_BOOKS_MAX)) delete s.books[id];
    }
    st.setItem(PLACE_KEY, JSON.stringify(s));
    return true;
  } catch {
    return false;
  }
}
