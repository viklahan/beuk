/* A book on its way from /old-fonts (client/old-fonts/old-fonts.js). That page reads a file typed in an old Indian font;
   its button "Bring the whole book into Beuk" keeps the file in this browser and comes here to sign up. The studio then
   offers to bring it in, once, and the copy is deleted.

   The file is in IndexedDB (BRING_DB, one record), and a line in localStorage (BRING_KEY) says that it is there, so a
   studio with nothing waiting opens no database. A copy older than a day is deleted unasked, here or by the page. */

export const BRING_DB = 'beuk-bring', BRING_STORE = 'book', BRING_KEY = 'beuk.bring.v1';
export const BRING_DAY = 86_400_000;

/** What the page keeps: the file, and the font files added to it (a Word file often leaves its font out). */
export interface Brought {
  file: File;
  fonts: { name: string; data: Uint8Array }[];
}

let answered = false;

/** The name of a book that is waiting; null when there is none. One that waited more than a day is deleted. */
export function bringWaiting(now = Date.now()): string | null {
  if (answered) return null;
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(BRING_KEY);
  } catch {
    return null;
  }
  if (raw === null) return null;
  try {
    const { name, at } = JSON.parse(raw) as { name?: unknown; at?: unknown };
    if (typeof name === 'string' && typeof at === 'number' && at <= now + 60_000 && now - at < BRING_DAY) return name;
  } catch {
    /* not a line of ours */
  }
  void bringDrop();
  return null;
}

function store<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(BRING_DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(BRING_STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      try {
        const tx = db.transaction(BRING_STORE, mode), r = work(tx.objectStore(BRING_STORE));
        tx.oncomplete = () => (db.close(), resolve(r.result));
        tx.onabort = tx.onerror = () => (db.close(), reject(tx.error));
      } catch (e) {
        db.close();
        reject(e);
      }
    };
  });
}

export async function bringTake(): Promise<Brought | null> {
  const b = (await store('readonly', (s) => s.get('book')).catch(() => null)) as Brought | null;
  return typeof b?.file?.arrayBuffer === 'function' ? b : null;
}

/** Nothing waits any more: the line goes first, so a book half deleted is never offered. */
export async function bringDrop(): Promise<void> {
  answered = true;
  try {
    localStorage.removeItem(BRING_KEY);
  } catch {
    /* no storage: nothing was kept */
  }
  await store('readwrite', (s) => s.delete('book')).catch(() => undefined);
}

export interface BringHost {
  /** The question; anything but true is a no. */
  ask(name: string): Promise<boolean>;
  /** 1.0's import (handleImportFile): it says itself what went wrong. */
  bring(file: File): Promise<unknown>;
  /** Something is open, or on its way: signing up comes first. */
  busy?(): boolean;
}
const doorOrDialog = (): boolean => /[?&](signup|signin|book)\b/.test(location.search) || !!document.querySelector('.modal-back.open');

/** Offers the waiting book as soon as the desk is quiet. Gives back what stops it. */
export function bringOffer(host: BringHost, every = 200): () => void {
  if (bringWaiting() === null) return () => undefined;
  const busy = host.busy ?? doorOrDialog;
  const timer = setInterval(() => {
    if (busy()) return;
    clearInterval(timer);
    const name = bringWaiting();
    if (name === null) return;
    void (async () => {
      const b = (await host.ask(name)) ? await bringTake() : null;
      // the copy stays until the import has ended: should the tab die in it, the book is offered again
      if (b) {
        const file = b.file.name ? b.file : new File([b.file], name);
        await host.bring(Object.assign(file, { beukOldFont: true, beukFonts: b.fonts })).catch(() => undefined);
      }
      await bringDrop();
    })();
  }, every);
  return () => clearInterval(timer);
}

/** Tests only: another page load. */
export const bringReset = (): void => void (answered = false);
