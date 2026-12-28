/* The maker's shelf on the writer's device (IndexedDB): every recorded piece under the key of what it was made from, the
   finished files with their measurements, and per book what the writer chose. Nothing of it leaves the device. */
import type { Checked } from './mp3';
import type { Given } from './casting';
import type { Script, Sex } from './types';

export type TakeRow = { key: string; book: string; sound: ArrayBuffer; rate: number };
export type FileRow = { key: string; book: string; from: string; mp3: Blob; checked: Checked; starts: number[] };
/** The book as the reader read it; `of`: from which text, by which reader. */
export type ScriptRow = { book: string; of: string; script: Script };
export type Kind = Exclude<Sex, 'unknown'>;
export type BookRow = {
  book: string;
  /** The writer's own voice for a person. */
  chosen: Given;
  /** The voices given by the casting, kept so that they stay. */
  given: Given;
  /** What the writer said of a person the text does not tell of. */
  kind: Record<string, Kind>;
  /** People the writer added, by id: those who speak in the book without the reader finding them. */
  added: Record<string, string>;
  /** Who the writer says speaks a line, by lineName(). */
  who: Record<string, string>;
  /** How often the writer asked for a piece again, by its words and voice: another seed each time. */
  again: Record<string, number>;
  /** Recorded pieces the engine could not vouch for (Sound.thin), by key, until the writer has listened: true, or false once
   *  they said it is right. */
  thin: Record<string, boolean>;
  /** The finer, slower sound for the whole book. */
  fine: boolean;
  /** A run that was stopped or cut off: the screen offers to carry on. */
  open: boolean;
};
export const emptyBook = (book: string): BookRow => ({ book, chosen: {}, given: {}, kind: {}, added: {}, who: {}, again: {}, thin: {}, fine: false, open: false });

let db: Promise<IDBDatabase> | null = null;
function open(): Promise<IDBDatabase> {
  db ??= new Promise<IDBDatabase>((ok, no) => {
    const r = indexedDB.open('beuk-audiobook', 2);
    r.onupgradeneeded = () => {
      for (const [n, k] of [['takes', 'key'], ['files', 'key'], ['books', 'book'], ['scripts', 'book']] as const) {
        if (r.result.objectStoreNames.contains(n)) continue;
        const s = r.result.createObjectStore(n, { keyPath: k });
        if (k === 'key') s.createIndex('book', 'book');
      }
    };
    r.onsuccess = () => {
      r.result.onversionchange = () => {
        r.result.close();
        db = null;
      };
      r.result.onclose = () => (db = null);
      ok(r.result);
    };
    r.onerror = () => no(r.error ?? new Error('no storage'));
    r.onblocked = () => no(new Error('storage blocked'));
  });
  db.catch(() => (db = null));
  return db;
}
type Name = 'takes' | 'files' | 'books' | 'scripts';
async function run<T>(name: Name, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const tx = (await open()).transaction(name, mode), r = fn(tx.objectStore(name));
  return new Promise<T>((ok, no) => {
    // a write counts once the transaction is through: a full disk shows only there
    tx.oncomplete = () => ok(r.result);
    tx.onabort = tx.onerror = () => no(tx.error ?? r.error ?? new Error('storage'));
  });
}
export const getTake = (key: string): Promise<TakeRow | undefined> => run('takes', 'readonly', (s) => s.get(key) as IDBRequest<TakeRow | undefined>);
export const putTake = (t: TakeRow): Promise<unknown> => run('takes', 'readwrite', (s) => s.put(t));
export const takeKeys = async (book: string): Promise<Set<string>> => new Set((await run('takes', 'readonly', (s) => s.index('book').getAllKeys(book))) as string[]);
export const getFile = (key: string): Promise<FileRow | undefined> => run('files', 'readonly', (s) => s.get(key) as IDBRequest<FileRow | undefined>);
export const putFile = (f: FileRow): Promise<unknown> => run('files', 'readwrite', (s) => s.put(f));
export const getBook = async (book: string): Promise<BookRow> => ({ ...emptyBook(book), ...(await run('books', 'readonly', (s) => s.get(book) as IDBRequest<BookRow | undefined>)) });
export const putBook = (b: BookRow): Promise<unknown> => run('books', 'readwrite', (s) => s.put(b));

export const getScript = (book: string): Promise<ScriptRow | undefined> => run('scripts', 'readonly', (s) => s.get(book) as IDBRequest<ScriptRow | undefined>);
export const putScript = (r: ScriptRow): Promise<unknown> => run('scripts', 'readwrite', (s) => s.put(r));
export const dropScript = (book: string): Promise<unknown> => run('scripts', 'readwrite', (s) => s.delete(book));

/** Take every recording of a book off this device (`keep`: all but these). What the writer chose stays. */
export async function dropTakes(book: string, keep?: ReadonlySet<string>): Promise<void> {
  for (const k of await takeKeys(book)) if (!keep?.has(k)) await run('takes', 'readwrite', (s) => s.delete(k));
}
export async function dropFiles(book: string): Promise<void> {
  for (const k of await run('files', 'readonly', (s) => s.index('book').getAllKeys(book))) await run('files', 'readwrite', (s) => s.delete(k));
}
