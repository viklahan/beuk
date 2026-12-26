import * as Y from 'yjs';
import { IndexeddbPersistence, clearDocument, storeState } from 'y-indexeddb';
import {
  BLOB_ORIGIN, BLOBS, BookExportError, LAYOUT, META, MISSING, MODEL, PIC_REF, attachBody, bodyDoc, bodyEntries, collectBlobs, detachBody, exportBook,
  fromStored, getMetaValue, importBook, isBodyKnown, isPicRef, keepReferencedBlobs, markBodyKnown, observeSections, onBodyAttached, sectionByKey,
  sectionHasBody, sectionKeys, sectionsCount, type TextWarning,
} from '@book/editor/index.js';
import { applyRemoteUpdate } from '../editor/rescueCore';
import { MigrationBlockedError, aloneOnGeneration, migrateStoredBook, readStoredDoc, settleAndOpen, withMigrateLock, type BlockedOutcome } from './migrate';
import { isAgoraBookId } from '../agora/state';
import { dropBookCache } from '../houseEditor/sceneCache';
import { sealBook } from '../revision/seal';

/* The books on this device, as Y.Docs (step 4 part C; model v3, Agora Part 0B).

   A BOOK ON THE DEVICE is one generation: a spine Y.Doc (the book's values, its sections' fields and order, its
   pictures) and one Y.Doc per chapter body (bodies.ts), each in its own y-indexeddb database:
   - the spine `beuk-next-book-<bookId>-<epoch>+3`;
   - each body `beuk-next-book-<bookId>-<epoch>+3~<sectionKey>`.
   An older build's pattern ends at the epoch, so it parses neither name; it reads the registry `beuk.next.books.v1`,
   not this one (`beuk.next.books.v3`). So an older build never opens a v3 book. A model v2 generation (one Y.Doc,
   `beuk-next-book-<bookId>-<epoch>`) is listed here but never opened: it opens through the migration (migrate.ts),
   which reads it without writing, makes a v3 generation of it, and leaves it as it was.

   GENERATIONS. Every import of a book starts a new generation (an epoch). Two generations made by two imports of the
   same book hold the same content under different Yjs client ids, so they must never meet: merging them would double
   every section. Tabs exchange updates only within a generation.
   - Opening a backup (the writer's explicit choice), and every other replace (History's whole restore, Import, the
     shelf's newer copy arriving, the sample's arrival: importToDevice), persists a NEW generation, then tells the other
     tabs ("replaced → epoch E" on the book's control channel `beuk-next-book-<bookId>`), and only then deletes the
     older v3 generations' databases. An older build's (v2) copy of the book is never deleted by a replace (ruling
     R61: migrate.ts keeps it, and watches it, R23); only forgetBook, the writer deleting the book, removes it. A tab
     still on an old generation drops it and reopens the new one (also when it sees a newer epoch in the registry, and
     when one of its databases is deleted under it).
   - The automatic import of 1.0's local book never clears or replaces anything: it first looks for any 2.0 book
     already on this device (the registry, then indexedDB.databases()), and opens that instead. It runs under a Web
     Lock and re-checks inside it, so two tabs opened together import once. It writes the fixed first generation
     LEGACY_EPOCH, which a browser without databases() can still find with the registry lost.
   - A generation is written bodies first, then the spine (persistGeneration, 1.0's import): a generation written
     whole never names a section whose text it does not hold (insertSectionsAt's rule, on the device). A chapter added
     while the book is open is not written that way: its spine change is stored as it happens and its body's database
     is opened then, so a tab that dies between the two (a split's moved text the same) leaves a spine naming a section
     whose text the device never stored. That window is a stated limit (docs/ENGINEERING.md); a later open marks such a
     chapter arrived as an empty chapter and says so (OpenBook.settleNeverStored, ruling R62). Making the spine wait
     for the body's commit is a follow-up.

   TABS. One BroadcastChannel per generation, named after its spine database. Its messages name the doc they carry:
   `{d, u}` (an update; d is '' for the spine, else a section key) and `{d, sv}` (a hello, answered with what that
   doc's sender lacks). A tab says hello for the spine when it opens a generation and for each body once that body
   has loaded. A bare `{sv}` with no `d` is a presence ping (migrate.ts aloneOnGeneration), answered for the spine.
   Every update received goes through the keystroke rescue's one apply function (rescueCore.ts applyRemoteUpdate),
   once, on the one doc `d` names, with the message's own bytes and the channel as its origin: the rescue reads those
   bytes for the doc its editor is bound to, which is a body doc. Bytes re-encoded, merged or applied to another doc
   would leave it nothing to read, and nothing would go red.

   BODIES. Every section's body loads when the book opens. A section the spine names whose body is not here (another
   tab's new chapter whose body has not arrived) gets a body doc at once, loaded from the device and asked for on the
   channel; a body that arrives before its section is kept, attached under its key, until the spine names it. A body
   is known (bodies.ts, ruling R21) when it holds its creator's marker, which comes with the creator's first text,
   however the body reaches this tab (made here, loaded, received); never by what else it holds.
   An export refuses while a section's body is not known, and while a named picture's bytes are missing after being
   held here (BookNotArrivedError): never an empty chapter, never a picture that is only a name. The one exception is
   R62's escape hatch above (a chapter whose text never reached the device's storage, no other tab answering): it is
   marked arrived as an empty chapter, and the writer is told.

   The list of books (id, title, epoch) and the last one open is a small localStorage record; losing it loses nothing
   (the databases are the truth, and the record is rebuilt from them). */

export const DB_PREFIX = 'beuk-next-book-';
/** The registry of model v2 generations (older builds read it; this build only forgets from it). */
export const REGISTRY_KEY = 'beuk.next.books.v1';
/** The registry of model v3 generations (older builds never read it). */
export const REGISTRY_KEY_V3 = 'beuk.next.books.v3';
/** The generation of a book imported automatically from 1.0 (sorts before every minted epoch). */
export const LEGACY_EPOCH = 'e' + '0'.repeat(21);
const EPOCH_RE = /^e\d{15}[0-9a-f]{6}$/;
const V2_NAME_RE = /^beuk-next-book-(.+)-(e\d{15}[0-9a-f]{6})$/;
const V3_NAME_RE = /^beuk-next-book-(.+)-(e\d{15}[0-9a-f]{6})\+3(?:~(.+))?$/;
/** A key another tab may send a body under that the spine does not name yet (sections.ts mints 12 of these characters). */
const KEY_RE = /^[0-9A-Za-z]{1,64}$/;

/** A new epoch: "e" + 15 digits of milliseconds + 6 hex, so epochs sort by time as strings. */
export function newEpoch(): string {
  const r = globalThis.crypto.getRandomValues(new Uint8Array(3));
  return 'e' + String(Date.now()).padStart(15, '0') + Array.from(r, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** The database of a model v2 generation (one Y.Doc; opened only by the migration). */
export const dbNameV2 = (bookId: string, epoch: string): string => `${DB_PREFIX}${bookId}-${epoch}`;
/** The spine database of a v3 generation; its tab channel has the same name. */
export const dbNameFor = (bookId: string, epoch: string): string => `${DB_PREFIX}${bookId}-${epoch}+3`;
/** The database of one chapter body of a v3 generation. */
export const bodyDbName = (bookId: string, epoch: string, key: string): string => `${dbNameFor(bookId, epoch)}~${key}`;
const controlName = (bookId: string): string => DB_PREFIX + bookId;

/** A book database's name read back: its book, generation and model; `key` is the section key of a body (v3), else null. */
export function parseDbName(name: string): { id: string; epoch: string; model: 2 | 3; key: string | null } | null {
  const m3 = V3_NAME_RE.exec(name);
  if (m3) return { id: m3[1]!, epoch: m3[2]!, model: 3, key: m3[3] ?? null };
  const m2 = V2_NAME_RE.exec(name);
  return m2 ? { id: m2[1]!, epoch: m2[2]!, model: 2, key: null } : null;
}

export type BookEntry = { id: string; title: string; openedAt: string; epoch: string };
export type Registry = { v: 1; last: string | null; books: BookEntry[] };

const emptyRegistry = (): Registry => ({ v: 1, last: null, books: [] });

/** A registry: the v3 one unless `key` names another (REGISTRY_KEY: the v2 generations'). */
export function readRegistry(key: string = REGISTRY_KEY_V3): Registry {
  try {
    const raw = globalThis.localStorage?.getItem(key);
    if (!raw) return emptyRegistry();
    const r = JSON.parse(raw) as Partial<Registry>;
    if (r.v !== 1 || !Array.isArray(r.books)) return emptyRegistry();
    const books = r.books.filter(
      (b): b is BookEntry => !!b && typeof b.id === 'string' && typeof b.title === 'string' && typeof b.epoch === 'string' && EPOCH_RE.test(b.epoch),
    );
    return { v: 1, last: typeof r.last === 'string' ? r.last : null, books };
  } catch {
    return emptyRegistry();
  }
}

function writeRegistry(r: Registry, key: string = REGISTRY_KEY_V3): void {
  try {
    globalThis.localStorage?.setItem(key, JSON.stringify(r));
  } catch {
    /* blocked or full: the databases stay the truth, and the record is rebuilt from them */
  }
}

/* ---- the registry's last book: ONE rule (ruling R32) ----

   The registry's last book is the writer's current book: the one start-up opens first on every load (the v3
   registry's last, else the older build's last, discoverBook steps 1 and 2). It changes only
   (a) when the writer opens a book by an explicit action (Open a backup, New book, the sample, Import, a History
       restore, the shelf's list, Try again: `BY_WRITER`), or
   (b) on a device's very first run: no registry book of any generation, nothing set aside, nothing remembered as
       blocked.
   Everything the studio opens on its own (start-up's fallbacks, 1.0's import, the background retry, the stale reopen,
   an arrival that replaces the desk's book on its own) is `ON_ITS_OWN`: it is named in the registry, and it takes the
   last book only when it IS the current book already (no change), or when it replaces the current book on the desk
   (`follows`: the current book's own successor, the sample's pre-rename arrival). `mayTakeLast` is that rule;
   `remember` is the only writer of `last`, and it asks the rule every time. */

/** Who is opening a book: the writer by an explicit action, or the studio on its own (`follows`: the book on the desk
 *  that this arrival replaces, if any). */
export type Opener = { by: 'writer' } | { by: 'auto'; follows?: string | null };
/** The writer opened the book by an explicit action. */
export const BY_WRITER: Opener = Object.freeze({ by: 'writer' as const });
/** The studio opened the book on its own (start-up, a retry, a reopen). */
export const ON_ITS_OWN: Opener = Object.freeze({ by: 'auto' as const });

/** The writer's current book: the v3 registry's last, else the older build's (discoverBook steps 1, 2). */
export function currentBook(): string | null {
  return readRegistry().last ?? readRegistry(REGISTRY_KEY).last;
}

/** A device's very first run (R32 b): no book in either registry, no last book named, nothing set aside this page,
 *  nothing remembered as blocked (a book that could not open counts, whichever load tried it). */
function firstRun(): boolean {
  const v3 = readRegistry();
  const v2 = readRegistry(REGISTRY_KEY);
  return !v3.last && !v2.last && !v3.books.length && !v2.books.length && setAside.size === 0 && unmovedRemembered().length === 0;
}

/** Ruling R32, the one rule: may opening book `id` make it the registry's last book? */
export function mayTakeLast(id: string, o: Opener): boolean {
  if (o.by === 'writer') return true;
  const cur = currentBook();
  if (cur === null) return firstRun();
  return id === cur || (!!o.follows && o.follows === cur);
}

/** Name generation (id, epoch) as the book's in the v3 registry. When the rule allows it (mayTakeLast), the book is the
 *  last one open (first in the list, opened now); otherwise the generation is named, and the registry's last book, the
 *  order of its list and the entry's `openedAt` stay as they are (a new entry goes last). */
export function remember(id: string, epoch: string, title: string, o: Opener = ON_ITS_OWN): void {
  const loud = mayTakeLast(id, o);
  const r = readRegistry();
  const at = r.books.findIndex((b) => b.id === id);
  const entry = { id, title, epoch, openedAt: !loud && at >= 0 ? r.books[at]!.openedAt : new Date().toISOString() };
  if (!loud) {
    const books = at >= 0 ? r.books.map((b, i) => (i === at ? entry : b)) : [...r.books, entry];
    writeRegistry({ v: 1, last: r.last, books });
    return;
  }
  forgetMovedUnopened(id); // opened as the last book: the writer has it (R33)
  writeRegistry({ v: 1, last: id, books: [entry, ...r.books.filter((b) => b.id !== id)] });
}

/** Drop a book from one registry (the v3 one unless `key` names another); returns the epochs its entry held. */
export function forgetRegistryEntry(id: string, key: string = REGISTRY_KEY_V3): string[] {
  const r = readRegistry(key);
  const epochs = r.books.filter((b) => b.id === id).map((b) => b.epoch);
  if (epochs.length || r.last === id) writeRegistry({ v: 1, last: r.last === id ? null : r.last, books: r.books.filter((b) => b.id !== id) }, key);
  return epochs;
}

/** The registry's epoch for a book, if any. */
export const registryEpoch = (id: string): string | null => readRegistry().books.find((b) => b.id === id)?.epoch ?? null;

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The book's meta object, read through the value door (a fresh copy). Never mutate it: set a new value. */
export function bookMeta(ydoc: Y.Doc): Rec {
  const m = getMetaValue(ydoc, 'meta');
  return isRec(m) ? m : {};
}

export const bookIdOf = (ydoc: Y.Doc): string | null => {
  const id = bookMeta(ydoc).bookId;
  return typeof id === 'string' && id ? id : null;
};

/** A database that never held a book loads empty. (Re-read for model v3: an imported book always has its layout, and
 *  its `~absent` containers make META non-empty too, so a stored book is never taken for an empty one.) */
const isEmptyDoc = (ydoc: Y.Doc): boolean =>
  sectionsCount(ydoc) === 0 && ydoc.getMap(META).size === 0 && ydoc.getMap(LAYOUT).size === 0;

/** y-indexeddb's whenSynced never settles when the database cannot be opened (storage blocked): fail instead. */
function synced(p: IndexeddbPersistence): Promise<unknown> {
  return Promise.race([p.whenSynced, p._db.then(() => new Promise<never>(() => undefined))]);
}

/** Synced, and the write y-indexeddb made at open (the doc's whole state) committed: a readwrite transaction on the
 *  same store completes only after every earlier one has. */
async function written(p: IndexeddbPersistence): Promise<void> {
  await synced(p);
  const db = await p._db;
  await new Promise<void>((res, rej) => {
    const tx = db.transaction(['updates'], 'readwrite');
    tx.oncomplete = () => res();
    tx.onerror = tx.onabort = () => rej(tx.error ?? new DOMException('The write was aborted', 'AbortError'));
  });
}

/** A structured-cloned byte array as a Uint8Array (instanceof can fail across realms, so check the view). */
const bytes = (v: unknown): Uint8Array | null =>
  ArrayBuffer.isView(v) ? new Uint8Array(v.buffer, v.byteOffset, v.byteLength) : null;

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Every database name on this device, or null when the browser cannot list databases. */
export async function databaseNames(): Promise<string[] | null> {
  const idb = globalThis.indexedDB;
  if (!idb || typeof idb.databases !== 'function') return null;
  try {
    return (await idb.databases()).flatMap((d) => (d.name ? [d.name] : []));
  } catch {
    return null;
  }
}

/** Every 2.0 book generation on this device (v2 and v3; spines only, never a body), or null when the browser cannot
 *  list databases. */
export async function listGenerations(): Promise<{ id: string; epoch: string; model: 2 | 3; name: string }[] | null> {
  const names = await databaseNames();
  if (!names) return null;
  return names.flatMap((name) => {
    const p = parseDbName(name);
    return p && p.key === null ? [{ id: p.id, epoch: p.epoch, model: p.model, name }] : [];
  });
}

/* ---- staging generations (migrate.ts, ruling R24) ---- */

/** The marker of a v3 generation a move wrote and has not yet made the book's: its own empty database, named so that
 *  neither this build's pattern nor an older one's reads it as a book. While it exists, no ordinary open opens that
 *  generation; only the move, under its lock, settles it. */
export const STAGING_PREFIX = 'beuk-next-staging-';
const STAGING_RE = /^beuk-next-staging-(.+)-(e\d{15}[0-9a-f]{6})$/;
export const stagingName = (bookId: string, epoch: string): string => `${STAGING_PREFIX}${bookId}-${epoch}`;
export function parseStagingName(name: string): { id: string; epoch: string } | null {
  const m = STAGING_RE.exec(name);
  return m ? { id: m[1]!, epoch: m[2]! } : null;
}

/** Does a database exist? Opening a missing one is undone (an aborted first version leaves no database behind). */
async function databaseExists(name: string): Promise<boolean> {
  const idb = globalThis.indexedDB;
  if (!idb) return false;
  return new Promise<boolean>((res) => {
    const req = idb.open(name);
    req.onupgradeneeded = () => req.transaction?.abort();
    req.onsuccess = () => {
      req.result.close();
      res(true);
    };
    req.onerror = (e) => {
      // absent (its creation undone), or it cannot be opened at all: either way no marker can be read from it
      e.preventDefault();
      res(false);
    };
  });
}

/** Is generation (id, epoch) a move's staging generation? `listed`: the database names when the browser lists them
 *  (null: ask the database itself). */
export async function isStaging(id: string, epoch: string, listed: readonly string[] | null): Promise<boolean> {
  const n = stagingName(id, epoch);
  return listed ? listed.includes(n) : databaseExists(n);
}

/** Mark generation (id, epoch) staging: its marker database is created (and committed) before anything of it is written. */
export async function markStaging(id: string, epoch: string): Promise<void> {
  const idb = globalThis.indexedDB;
  if (!idb) throw new DOMException('IndexedDB is not available', 'NotSupportedError');
  await new Promise<void>((res, rej) => {
    const req = idb.open(stagingName(id, epoch));
    req.onsuccess = () => {
      req.result.close();
      res();
    };
    req.onerror = () => rej(req.error);
  });
}

/** The generation is no longer staging (it is the book's, or nothing of it is left). */
export async function unmarkStaging(id: string, epoch: string): Promise<void> {
  await clearAll([stagingName(id, epoch)]);
}

/** How long after a change to the book's values the unnamed pictures are let go (one sweep for a burst of changes). */
export const BLOB_GC_MS = 800;

/** Wave 5a, round 2: the open book holding a Y.Doc, its spine or one of its bodies (its device saves: 1.0's local pill). */
const books = new WeakMap<Y.Doc, OpenBook>();
export const bookOf = (ydoc: Y.Doc | null): OpenBook | null => (ydoc ? books.get(ydoc) ?? null : null);

/** keepReferencedBlobs's unsubscribe, per spine (model.ts: required on every spine the store opens, from before its
 *  device load and its first remote update, for as long as it is open). */
const guards = new WeakMap<Y.Doc, () => void>();
/** A new spine Y.Doc, guarded by keepReferencedBlobs from its first update on. Every spine the store fills is made here. */
export function newSpine(): Y.Doc {
  const d = new Y.Doc();
  guards.set(d, keepReferencedBlobs(d));
  return d;
}
const unguard = (d: Y.Doc): void => {
  guards.get(d)?.();
  guards.delete(d);
};

/** `tr` changed a book value: the `meta` map itself, or a type anywhere below it. Model v3 stores an object as a Y.Map
 *  field by field and a keyed list element by element, so a picture added to `images` changes a nested map, not
 *  `meta` (observeMetaKeys reads it the same way). */
function changesValues(tr: Y.Transaction, meta: unknown): boolean {
  for (const t of tr.changed.keys()) {
    let x = t as Y.AbstractType<unknown>;
    while (x !== meta && x._item) x = x._item.parent as Y.AbstractType<unknown>;
    if (x === meta) return true;
  }
  return false;
}

/* ---- what has not arrived (Review Focus 2, ruling R15) ---- */

/** A section whose text has not arrived on this tab: its place in the book, its key, and its 1.0 id and title. */
export type SectionGap = { index: number; key: string; id: string | null; title: string | null };
/** A picture a value names whose bytes are not here: its sha-256, the top-level value naming it, the name or id beside it. */
export type PictureGap = { sha: string; key: string; name: string | null };
export type ArrivalGaps = { sections: SectionGap[]; pictures: PictureGap[] };

/** What this spine cannot export yet, or null when nothing is missing:
 *  - each section whose text is a body doc that is not attached or not known (its text has not arrived);
 *  - each picture a value names whose bytes this spine held and no longer holds: a collect's delete that reached it
 *    before the name it did not see, or with it (keepReferencedBlobs repairs that in the namer's doc, and the repair
 *    brings the bytes back here).
 *  A name whose bytes this spine never held is not a gap: that is a picture 1.0 could not read from the device
 *  (local.picsMissing), kept as its name, and exported by name as 1.0 exports it. Reads only. */
export function arrivalGaps(spine: Y.Doc): ArrivalGaps | null {
  const sections: SectionGap[] = [];
  sectionKeys(spine).forEach((key, index) => {
    if (!sectionHasBody(spine, key)) return;
    const d = bodyDoc(spine, key);
    if (d && isBodyKnown(d)) return;
    const s = sectionByKey(spine, key) as Y.Map<unknown>;
    const id = s.get('id'), title = s.get('title');
    sections.push({ index, key, id: typeof id === 'string' ? id : null, title: typeof title === 'string' ? title : null });
  });
  const pictures = pictureGaps(spine);
  return sections.length || pictures.length ? { sections, pictures } : null;
}

function pictureGaps(spine: Y.Doc): PictureGap[] {
  const blobs = spine.getMap<unknown>(BLOBS);
  // the keys of `blobs` whose last entry is deleted: bytes this spine held and no longer holds
  const gone = new Set<string>();
  for (const [k, item] of blobs._map) if (item.deleted) gone.add(k);
  if (!gone.size) return [];
  const out: PictureGap[] = [];
  for (const [key, v] of spine.getMap<unknown>(META).entries()) {
    const value = fromStored(v);
    if (value === MISSING) continue;
    const walk = (x: unknown, owner: Rec | null): void => {
      if (typeof x === 'string') {
        if (!isPicRef(x)) return;
        const sha = x.slice(PIC_REF.length);
        if (!gone.has(sha)) return;
        gone.delete(sha);
        const name = owner && typeof owner.name === 'string' && owner.name ? owner.name : owner && typeof owner.id === 'string' ? owner.id : null;
        out.push({ sha, key, name });
      } else if (Array.isArray(x)) x.forEach((y) => walk(y, owner));
      else if (isRec(x)) for (const k of Object.keys(x)) walk(x[k], x);
    };
    walk(value, null);
  }
  return out;
}

const quote = (s: string): string => JSON.stringify(s);
const sectionGapText = (s: SectionGap): string => {
  const named = [s.id !== null ? `id ${quote(s.id)}` : '', s.title ? quote(s.title) : ''].filter(Boolean).join(', ');
  return `sections[${s.index}]${named ? ` (${named})` : ''}: its text has not arrived`;
};
const pictureGapText = (p: PictureGap): string => `picture ${p.name !== null ? quote(p.name) + ' ' : ''}in ${p.key} (${PIC_REF}${p.sha}): its bytes have not arrived`;

/** An export refused because part of the book has not arrived on this tab yet (arrivalGaps). Nothing was written. The
 *  same book exports once it has: a cloud save waits for it (OpenBook.bodiesReady for the text) and tries again. */
export class BookNotArrivedError extends BookExportError {
  readonly sections: SectionGap[];
  readonly pictures: PictureGap[];
  constructor(g: ArrivalGaps) {
    super([...g.sections.map(sectionGapText), ...g.pictures.map(pictureGapText)].join('; '));
    this.name = 'BookNotArrivedError';
    this.sections = g.sections;
    this.pictures = g.pictures;
  }
}

/* ---- one open book ---- */

/** One body of an open book: its doc, its database (none once the book is stale), and what to undo when it goes. */
type Body = { doc: Y.Doc; p: IndexeddbPersistence | null; loaded: Promise<unknown>; offRelay: () => void; offTr: () => void };

/** One open book (one generation): its spine and bodies, their persistence, and the tab channels. */
export class OpenBook {
  readonly id: string;
  readonly epoch: string;
  /** The spine. Each chapter's text is its body doc (bodies.ts bodyDoc / bodyFragment). */
  readonly ydoc: Y.Doc;
  /** The spine's persistence (each body has its own). */
  readonly persistence: IndexeddbPersistence;
  /** What importBook had to change on the way in (lone surrogates); empty for a book reopened from this device. */
  readonly textWarnings: TextWarning[];
  /** Called once when this generation stops being the book's current one (replaced elsewhere, or a database deleted). */
  onStale: ((b: OpenBook) => void) | null = null;
  private channel: BroadcastChannel | null = null;
  private control: BroadcastChannel | null = null;
  private closed = false;
  private stale = false;
  private blobTimer: ReturnType<typeof setTimeout> | null = null;
  /** Wave 5a, round 2 (1.0's local pill): when a write of this book to the device last completed (ms; 0: none yet), any
   *  of its databases, and who is told of each write's end (null: it completed; an error: the database refused it). */
  savedAt = 0;
  private writeListeners = new Set<(err: unknown) => void>();
  private updateListeners = new Set<(docKey: string, tr: Y.Transaction) => void>();
  private bodies = new Map<string, Body>();
  /** Bodies a new generation wrote before its spine (persistGeneration): adopted with the database they have. */
  private pre: Map<string, IndexeddbPersistence> | null;
  private waiters: { res: () => void; rej: (e: unknown) => void }[] = [];
  /** Every section key the spine has named while this book was open: the orphan sweep never touches one (an undo may
   *  bring its section back, and with it the need for its text). */
  private named = new Set<string>();
  private offs: (() => void)[] = [];
  /** Presence pings this book sent itself (migrate.ts aloneOnGeneration with `self`): not answered. */
  private probes = new Set<string>();

  constructor(id: string, epoch: string, ydoc: Y.Doc, persistence: IndexeddbPersistence, textWarnings: TextWarning[] = [], pre?: Map<string, IndexeddbPersistence>) {
    this.id = id;
    this.epoch = epoch;
    this.ydoc = ydoc;
    this.persistence = persistence;
    this.textWarnings = textWarnings;
    this.pre = pre ?? null;
    if (!guards.has(ydoc)) guards.set(ydoc, keepReferencedBlobs(ydoc)); // a spine not made by newSpine: guarded from now on
    books.set(ydoc, this);
    ydoc.on('afterTransaction', this.watchBlobs);
    ydoc.on('afterTransaction', this.spineTr);
    this.watchDb(persistence);
    if (typeof BroadcastChannel === 'function') {
      const ch = new BroadcastChannel(dbNameFor(id, epoch));
      this.channel = ch;
      ch.onmessage = this.receive;
      ydoc.on('update', this.relay);
      ch.postMessage({ d: '', sv: Y.encodeStateVector(ydoc) });
      const ctl = new BroadcastChannel(controlName(id));
      this.control = ctl;
      ctl.onmessage = (e: MessageEvent) => {
        const m = e.data as { replaced?: unknown } | null;
        if (typeof m?.replaced === 'string' && m.replaced > this.epoch) this.markStale();
      };
    }
    // every body: those attached already (an import's), then each one attached from now on, in this same tick
    for (const [k, d] of bodyEntries(ydoc)) this.adopt(k, d);
    this.offs.push(onBodyAttached(ydoc, this.adopt));
    for (const p of this.pre?.values() ?? []) void p.destroy().catch(() => undefined); // none: every one was adopted
    this.pre = null;
    // a section the spine names whose body is not here gets a body doc now (loaded from the device, asked for on the channel)
    this.offs.push(observeSections(ydoc, this.ensureBodies));
    this.ensureBodies();
  }

  /** Give a body its database, its relay, and its place in onBookUpdate. */
  private adopt = (key: string, doc: Y.Doc): void => {
    if (this.closed || this.bodies.has(key)) return;
    books.set(doc, this);
    const onTr = (tr: Y.Transaction): void => this.dispatch(key, tr);
    doc.on('afterTransaction', onTr);
    const b: Body = { doc, p: null, loaded: Promise.resolve(), offRelay: () => undefined, offTr: () => doc.off('afterTransaction', onTr) };
    this.bodies.set(key, b);
    if (this.stale) return; // a generation no longer the book's stores and relays nothing more
    const relay = (u: Uint8Array, origin: unknown): void => {
      // the body's own device load is no news to the other tabs: they read the same database
      if (!this.stale && this.channel && origin !== this.channel && origin !== b.p) this.channel.postMessage({ d: key, u });
    };
    doc.on('update', relay);
    b.offRelay = () => doc.off('update', relay);
    const p = this.pre?.get(key) ?? new IndexeddbPersistence(bodyDbName(this.id, this.epoch, key), doc);
    this.pre?.delete(key);
    b.p = p;
    this.watchDb(p);
    b.loaded = synced(p).then(() => {
      if (this.closed || this.bodies.get(key) !== b) return;
      this.noteBody(doc);
      if (!this.stale) this.channel?.postMessage({ d: key, sv: Y.encodeStateVector(doc) });
    });
    b.loaded.catch(() => undefined); // a database refused: whenSynced and the write listeners report it
  };

  /** A body doc for every section the spine names that has none. */
  private ensureBodies = (): void => {
    if (this.closed) return;
    for (const k of sectionKeys(this.ydoc)) {
      this.named.add(k);
      if (sectionHasBody(this.ydoc, k) && !bodyDoc(this.ydoc, k)) attachBody(this.ydoc, k, new Y.Doc({ gc: this.ydoc.gc }));
    }
    this.checkReady();
  };

  /** A body that loaded or received something: it may have arrived now (its creator's marker, bodies.ts). Content
   *  alone never makes it known. */
  private noteBody(_doc: Y.Doc): void {
    this.checkReady();
  }

  /** The body doc another tab sent an update for: the attached one, or a new one kept under its key until the spine
   *  names that section (null for a key no section could have). */
  private bodyFor(key: string): Y.Doc | null {
    const cur = bodyDoc(this.ydoc, key);
    if (cur) return cur;
    if (!KEY_RE.test(key)) return null;
    const doc = new Y.Doc({ gc: this.ydoc.gc });
    attachBody(this.ydoc, key, doc);
    return doc;
  }

  private receive = (e: MessageEvent): void => {
    const ch = this.channel;
    if (this.stale || this.closed || !ch) return;
    const m = e.data as { d?: unknown; u?: unknown; sv?: unknown } | null;
    if (!m || typeof m !== 'object') return;
    const u = bytes(m.u);
    const sv = bytes(m.sv);
    if (m.d === undefined) {
      // a presence ping (a state vector naming no doc): answered for the spine, as a v2 tab answers its hello; never
      // this book's own (it asks whether another tab holds the generation)
      const probe = (m as { probe?: unknown }).probe;
      if (typeof probe === 'string' && this.probes.has(probe)) return;
      if (sv && !u) ch.postMessage({ d: '', u: Y.encodeStateAsUpdate(this.ydoc, sv) });
      return;
    }
    if (typeof m.d !== 'string') return;
    const key = m.d;
    if (u) {
      // the one doc the message names, its own bytes, the channel as origin (the keystroke rescue reads them there)
      const doc = key === '' ? this.ydoc : this.bodyFor(key);
      if (!doc) return;
      applyRemoteUpdate(doc, u, ch);
      if (doc !== this.ydoc) this.noteBody(doc);
    } else if (sv) {
      // another tab's hello for one doc: send it what it lacks (a body with nothing in it has nothing to send)
      const doc = key === '' ? this.ydoc : bodyDoc(this.ydoc, key);
      if (doc && (doc === this.ydoc || isBodyKnown(doc) || doc.store.clients.size > 0)) ch.postMessage({ d: key, u: Y.encodeStateAsUpdate(doc, sv) });
    }
  };

  private relay = (update: Uint8Array, origin: unknown): void => {
    if (!this.stale && origin !== this.channel && this.channel) this.channel.postMessage({ d: '', u: update });
  };

  private spineTr = (tr: Y.Transaction): void => this.dispatch('', tr);

  private dispatch(key: string, tr: Y.Transaction): void {
    if (!tr.changed.size || !this.updateListeners.size) return;
    for (const f of [...this.updateListeners]) f(key, tr);
  }

  /** Do not answer the presence ping carrying `probe` (aloneOnGeneration asking for this book); returns the undo. */
  ignoreProbe(probe: string): () => void {
    this.probes.add(probe);
    return () => void this.probes.delete(probe);
  }

  /** onBookUpdate's subscription (use onBookUpdate). */
  addUpdateListener(fn: (docKey: string, tr: Y.Transaction) => void): () => void {
    this.updateListeners.add(fn);
    return () => void this.updateListeners.delete(fn);
  }

  /** Every write y-indexeddb makes is a readwrite transaction on a database: its end is the device save 1.0's local
   *  pill reports. And a database deleted under us (a newer generation replaced it): stop writing, then go stale. */
  private watchDb(p: IndexeddbPersistence): void {
    void p._db.then((db) => {
      // wave 5a, round 2: complete: saved, at that time; abort or error: not saved, by its name
      const tx0 = db.transaction.bind(db);
      db.transaction = ((names: string | string[], mode?: IDBTransactionMode, opts?: IDBTransactionOptions) => {
        const tx = tx0(names, mode, opts);
        if (mode === 'readwrite') {
          tx.addEventListener('complete', () => this.writeDone(null));
          tx.addEventListener('abort', () => this.writeDone(tx.error ?? new DOMException('The write was aborted', 'AbortError')));
        }
        return tx;
      }) as typeof db.transaction;
      const prev = db.onversionchange;
      db.onversionchange = (e) => {
        this.markStale();
        if (typeof prev === 'function') prev.call(db, e);
      };
    }).catch(() => undefined);
  }

  /** A write of this book to the device ended: completed (null) or refused (the error). */
  writeDone(err: unknown): void {
    if (err === null) this.savedAt = Date.now();
    for (const f of this.writeListeners) f(err);
  }
  /** Be told of each write's end; returns the unsubscribe. */
  onWrite(f: (err: unknown) => void): () => void {
    this.writeListeners.add(f);
    return () => this.writeListeners.delete(f);
  }

  /** Ruling R62, the escape hatch for a chapter whose text never reached this device's storage (the window: a new
   *  chapter's spine write committed before its body's database did, and the tab died between; a split's moved text
   *  the same). For each section whose body has not arrived here, when all three hold:
   *  - its device database holds no update that carries anything (y-indexeddb's own open writes only an empty doc's
   *    state there), and the body here holds nothing either;
   *  - and no other tab answers the presence ping on this generation's channel (migrate.ts aloneOnGeneration, `ms`),
   *  the chapter is marked arrived as an empty chapter: its creation marker is written here (bodies.ts markBodyKnown),
   *  the only write. Each is read again after the ping. Text that arrives later (a woken tab's body, over the channel
   *  or in the database) still merges in: the marker is outside the text. Returns the sections marked, in book order
   *  (empty: none), for the writer to be told (next.neverStored). */
  async settleNeverStored(ms = 400): Promise<SectionGap[]> {
    const gone = (): boolean => this.closed || this.stale;
    if (gone() || !this.missingBodies().length) return [];
    try {
      await this.whenSynced();
    } catch {
      return []; // a body's database refused: it is not known to hold nothing
    }
    const nothing = (d: Y.Doc): boolean => d.store.clients.size === 0 && !d.store.pendingStructs && !d.store.pendingDs;
    const neverStored = async (key: string): Promise<boolean> => {
      const d = bodyDoc(this.ydoc, key);
      if (!d || isBodyKnown(d) || !nothing(d)) return false;
      const stored = await readStoredDoc(bodyDbName(this.id, this.epoch, key));
      try {
        return !stored || nothing(stored);
      } finally {
        stored?.destroy();
      }
    };
    const candidates: string[] = [];
    for (const k of this.missingBodies()) if (await neverStored(k)) candidates.push(k);
    if (!candidates.length || gone()) return [];
    if (!(await aloneOnGeneration(dbNameFor(this.id, this.epoch), ms, this))) return [];
    const out: SectionGap[] = [];
    for (const g of arrivalGaps(this.ydoc)?.sections ?? []) {
      if (!candidates.includes(g.key)) continue;
      const still = await neverStored(g.key); // read again: arrived or stored while the ping waited
      if (gone()) break;
      if (!still) continue;
      markBodyKnown(bodyDoc(this.ydoc, g.key)!);
      out.push(g);
    }
    if (out.length) this.checkReady();
    return out;
  }

  /** The keys of the sections whose text has not arrived on this tab, in book order (empty: the book is whole). */
  missingBodies(): string[] {
    return sectionKeys(this.ydoc).filter((k) => {
      if (!sectionHasBody(this.ydoc, k)) return false;
      const d = bodyDoc(this.ydoc, k);
      return !d || !isBodyKnown(d);
    });
  }

  /** Settles when every section's text is here: at once when it is. Rejects when the book is closed or goes stale
   *  first. A section that arrives later without its text makes missingBodies() non-empty again: ask again. */
  get bodiesReady(): Promise<void> {
    if (this.closed) return Promise.reject(new Error('this book is closed'));
    if (!this.missingBodies().length) return Promise.resolve();
    if (this.stale) return Promise.reject(new Error("this generation is no longer the book's"));
    return new Promise<void>((res, rej) => this.waiters.push({ res, rej }));
  }

  private checkReady(): void {
    if (!this.waiters.length || this.missingBodies().length) return;
    for (const w of this.waiters.splice(0)) w.res();
  }

  private dropWaiters(why: string): void {
    for (const w of this.waiters.splice(0)) w.rej(new Error(why));
  }

  /** Settles when every body's database has loaded (an open) or taken its first write (an import); rejects when one
   *  cannot be opened. Bodies attached while it waits are waited for too. */
  async whenSynced(progress?: (done: number, total: number) => void): Promise<void> {
    const done = new Set<Body>();
    // BEUK:deskbusy — the chapters loaded of the whole, for the overlay's bar (each body counted once, as it loads)
    const counted = new Set<Body>();
    let loaded = 0;
    for (;;) {
      const todo = [...this.bodies.values()].filter((b) => !done.has(b));
      if (!todo.length) return;
      if (progress) {
        if (!counted.size) progress(0, this.bodies.size);
        for (const b of todo) {
          if (counted.has(b)) continue;
          counted.add(b);
          void b.loaded.then(() => progress(++loaded, this.bodies.size), () => undefined);
        }
      }
      await Promise.all(todo.map((b) => b.loaded));
      todo.forEach((b) => done.add(b));
    }
  }

  /** After a change of this tab's to the book's values (META, or anything nested in it): the pictures no value names
   *  any more are let go (two-phase: collectBlobs), and the spine's store compacted when any went. A keystroke is a
   *  body's, not the spine's: nothing runs. */
  private watchBlobs = (tr: Y.Transaction): void => {
    if (this.stale || this.closed || !tr.local || tr.origin === BLOB_ORIGIN || !changesValues(tr, this.ydoc.getMap(META))) return;
    if (this.blobTimer) clearTimeout(this.blobTimer);
    this.blobTimer = setTimeout(() => void this.collect(), BLOB_GC_MS);
  };

  /** Let go of unnamed pictures now (what the debounced watcher runs): collectBlobs marks a picture no value names and
   *  deletes it at a later sweep, BLOB_GRACE_MS or more after its mark, if it is still unnamed; y-indexeddb is compacted
   *  when any went, so their bytes leave IndexedDB (it keeps every update until ~500 have gathered). `now` is the real
   *  clock; a test may pass a later one. Returns how many went. */
  async collect(now: number = Date.now()): Promise<number> {
    this.blobTimer = null;
    // Agora Part 1: no client-side picture deletion in Agora books (server 30-day sweep owns cleanup).
    if (this.stale || this.closed || isAgoraBookId(this.id)) return 0;
    const n = collectBlobs(this.ydoc, now);
    if (n) await storeState(this.persistence, true).catch(() => undefined);
    return n;
  }

  /** This generation is no longer the book's: stop relaying and storing, every doc, and tell whoever holds it. */
  markStale(): void {
    if (this.stale) return;
    this.stale = true;
    this.ydoc.off('update', this.relay);
    this.ydoc.off('update', this.persistence._storeUpdate);
    for (const b of this.bodies.values()) {
      b.offRelay();
      if (b.p) b.doc.off('update', b.p._storeUpdate);
    }
    if (this.missingBodies().length) this.dropWaiters("this generation is no longer the book's");
    const cb = this.onStale;
    this.onStale = null;
    if (cb) queueMicrotask(() => cb(this));
  }

  get isStale(): boolean {
    return this.stale;
  }

  /** Tell the other tabs that this generation replaced every older one. */
  announce(): void {
    this.control?.postMessage({ replaced: this.epoch });
  }

  /** The book as book-format v1 (the `book` of a backup file). What a feature still holds unwritten (the Covenant
   *  room's 300 ms pause) is written first. Throws BookNotArrivedError, writing nothing, while a chapter's text or a
   *  named picture's bytes have not arrived on this tab. */
  export(): Rec {
    settleWrites();
    const gaps = arrivalGaps(this.ydoc);
    if (gaps) throw new BookNotArrivedError(gaps);
    // BEUK:suggest: the copy is sealed, never this book (revision/seal.ts; re-check 9)
    return sealBook(this.ydoc, exportBook(this.ydoc));
  }

  /** The bodies of this generation (listed databases, and bodies attached here) whose key no section has had while
   *  this book was open, each with its database: what sweepOrphans would delete now. */
  private async orphanCandidates(): Promise<Map<string, string>> {
    const all = new Map<string, string>(); // key -> its database
    for (const n of (await databaseNames()) ?? []) {
      const p = parseDbName(n);
      if (p && p.model === 3 && p.id === this.id && p.epoch === this.epoch && p.key !== null) all.set(p.key, n);
    }
    for (const k of this.bodies.keys()) all.set(k, bodyDbName(this.id, this.epoch, k));
    for (const k of [...all.keys()]) if (this.named.has(k) || sectionByKey(this.ydoc, k) !== undefined) all.delete(k);
    return all;
  }

  /** Is there an orphan body to sweep? (Read only: the open's sweep asks the other tabs only when there is.) */
  async hasOrphans(): Promise<boolean> {
    if (this.closed || this.stale) return false;
    return (await this.orphanCandidates()).size > 0;
  }

  /** sweepOrphanBodies (use that). */
  async sweepOrphans(): Promise<number> {
    if (this.closed || this.stale) return 0;
    const orphans = await this.orphanCandidates();
    let n = 0;
    for (const [k, name] of orphans) {
      // read again for each: a section that came back meanwhile keeps its body
      if (this.closed || this.stale || this.named.has(k) || sectionByKey(this.ydoc, k) !== undefined) continue;
      const b = this.bodies.get(k);
      if (b) {
        this.bodies.delete(k);
        b.offRelay();
        b.offTr();
        if (b.p) await b.p.destroy().catch(() => undefined);
        detachBody(this.ydoc, k);
        books.delete(b.doc);
        b.doc.destroy();
      }
      await clearAll([name]);
      n++;
    }
    return n;
  }

  /** Close this book here (the data stays on the device). */
  async close(): Promise<void> {
    if (this.closed) return;
    settleWrites();
    this.closed = true;
    this.onStale = null;
    this.ydoc.off('update', this.relay);
    this.ydoc.off('afterTransaction', this.watchBlobs);
    this.ydoc.off('afterTransaction', this.spineTr);
    for (const off of this.offs.splice(0)) off();
    if (this.blobTimer) clearTimeout(this.blobTimer);
    this.blobTimer = null;
    this.channel?.close();
    this.control?.close();
    this.channel = null;
    this.control = null;
    this.dropWaiters('this book is closed');
    this.updateListeners.clear();
    const bodies = [...this.bodies];
    this.bodies.clear();
    for (const [, b] of bodies) {
      b.offRelay();
      b.offTr();
    }
    await Promise.all([this.persistence, ...bodies.map(([, b]) => b.p)].map((p) => (p ? p.destroy().catch(() => undefined) : undefined)));
    for (const [k, b] of bodies) {
      detachBody(this.ydoc, k);
      books.delete(b.doc);
      b.doc.destroy();
    }
    unguard(this.ydoc);
    this.ydoc.destroy();
  }
}

/** Be told of every transaction that changed something in the book, in its spine (`docKey` '') or in any body (its
 *  section key), bodies attached later included; `tr` is the whole transaction (tr.local, tr.origin, tr.changed).
 *  Returns the unsubscribe. */
export function onBookUpdate(book: OpenBook, fn: (docKey: string, tr: Y.Transaction) => void): () => void {
  return book.addUpdateListener(fn);
}

/** onBookUpdate for a spine (Task 7): the OpenBook holding it when the store opened it; a spine held outside the store
 *  (a scratch import, a test's Y.Doc) is watched the same way by hand: its own transactions and those of every body
 *  attached to it (bodies.ts), now and later. Every consumer that watches the whole book (its values and its text) comes
 *  through here or onBookUpdate, never a spine's own 'update' / 'afterTransaction' (a chapter's text is a body doc).
 *  Returns the unsubscribe. */
export function watchBook(spine: Y.Doc, fn: (docKey: string, tr: Y.Transaction) => void): () => void {
  const b = books.get(spine);
  if (b && b.ydoc === spine) return onBookUpdate(b, fn);
  const offs: (() => void)[] = [];
  const seen = new Set<Y.Doc>();
  const watch = (key: string, doc: Y.Doc): void => {
    if (seen.has(doc)) return;
    seen.add(doc);
    const on = (tr: Y.Transaction): void => {
      if (tr.changed.size) fn(key, tr);
    };
    doc.on('afterTransaction', on);
    offs.push(() => doc.off('afterTransaction', on));
  };
  watch('', spine);
  for (const [k, d] of bodyEntries(spine)) watch(k, d);
  offs.push(onBodyAttached(spine, watch));
  return () => {
    for (const off of offs.splice(0)) off();
  };
}

/** Binary-update twin of watchBook: be told of every Yjs 'update' on the spine (`docKey` '') or any body attached to
 *  it (now and later), carrying the raw update bytes, origin, doc and transaction. Used by the Agora wire transport so
 *  no caller outside the store attaches its own `doc.on('update', …)`. Returns the unsubscribe. */
export function watchBookUpdates(
  spine: Y.Doc,
  fn: (docKey: string, update: Uint8Array, origin: unknown, doc: Y.Doc, tr: Y.Transaction) => void,
): () => void {
  const offs: (() => void)[] = [];
  const seen = new Set<Y.Doc>();
  const watch = (key: string, doc: Y.Doc): void => {
    if (seen.has(doc)) return;
    seen.add(doc);
    const on = (update: Uint8Array, origin: unknown, d: Y.Doc, tr: Y.Transaction): void => {
      fn(key, update, origin, d, tr);
    };
    doc.on('update', on);
    offs.push(() => doc.off('update', on));
  };
  watch('', spine);
  for (const [k, d] of bodyEntries(spine)) watch(k, d);
  offs.push(onBodyAttached(spine, watch));
  return () => {
    for (const off of offs.splice(0)) off();
  };
}

/** Has the text of section `key` arrived on this tab? True for a section whose text is no body doc (it has none to
 *  wait for); else only when its body is attached and known (its creator's marker, bodies.ts R21). Until then the
 *  chapter is read-only for every writer on this tab: a write into a body that has not arrived would merge with the
 *  real text when it comes (OpenBook.missingBodies holds the same rule for the whole book). */
export function textArrived(spine: Y.Doc, key: string): boolean {
  if (!sectionHasBody(spine, key)) return true;
  const d = bodyDoc(spine, key);
  return !!d && isBodyKnown(d);
}

/** Has every chapter's text arrived on this tab (textArrived for each section)? A reader of the whole book (1.0's state
 *  of it: exportBook refuses a section whose text has not arrived) waits until it has. */
export function allTextArrived(spine: Y.Doc): boolean {
  return sectionKeys(spine).every((k) => textArrived(spine, k));
}

/** Settles the moment every chapter's text has arrived on this tab (at once when it has): R41's deferred writes. A
 *  book that closes first leaves it waiting (its caller checks the book is still the one it meant). */
export function whenAllArrived(spine: Y.Doc): Promise<void> {
  if (allTextArrived(spine)) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const off = watchBook(spine, () => {
      if (!allTextArrived(spine)) return;
      off();
      resolve();
    });
  });
}

/** The book of `spine` for DISPLAY only (R35a): book-format v1, except that a chapter whose text has not arrived in
 *  this tab comes back with its fields, no content, and `pending: true` (exportBook's 'mark'). Never a copy that
 *  leaves the tab (that is exportOf), never written back. */
export function displayOf(spine: Y.Doc): Rec {
  return exportBook(spine, { pending: 'mark' }) as Rec;
}

/** The book of `spine` as book-format v1, refused as OpenBook.export() refuses it (R22): BookNotArrivedError, writing
 *  nothing, while a chapter's text or a held picture's bytes have not arrived. The one way the studio takes a copy of
 *  the book that leaves this tab (the shelf's save); a spine held outside the store is refused the same way. */
export function exportOf(spine: Y.Doc): Rec {
  const b = books.get(spine);
  if (b && b.ydoc === spine) return b.export();
  settleWrites();
  const gaps = arrivalGaps(spine);
  if (gaps) throw new BookNotArrivedError(gaps);
  return sealBook(spine, exportBook(spine) as Rec); // BEUK:suggest: the copy sealed (as OpenBook.export)
}

/** Delete the body databases of this generation whose key no section has had while this book was open (and take such
 *  bodies off the spine). Run it at open only, and only when no other tab holds the generation (migrate.ts
 *  aloneOnGeneration): another tab may hold a body whose section has not reached this one. A section removed while the
 *  book is open keeps its body (an undo may bring it back): such a body goes at a later open's sweep. Returns how many
 *  went. */
export function sweepOrphanBodies(book: OpenBook): Promise<number> {
  return book.sweepOrphans();
}

/* ---- generations ---- */

/** BEUK:deskbusy — what a book on its way to the desk reports (src/book/deskJob.ts draws it): opening the device copy,
 *  its one-time move to model v3, its chapters loaded, its chapters saved (n of total where counted). */
export type StoreProgress = (stage: 'device' | 'move' | 'chapters' | 'save', done?: number, total?: number) => void;

/** Write each body attached to `spine` whole into its own database of generation (id, epoch), and wait until every
 *  one has committed. On a refusal, every database begun here is deleted and the error thrown. */
async function storeBodies(spine: Y.Doc, id: string, epoch: string, progress?: StoreProgress): Promise<Map<string, IndexeddbPersistence>> {
  const pre = new Map<string, IndexeddbPersistence>();
  for (const [k, d] of bodyEntries(spine)) pre.set(k, new IndexeddbPersistence(bodyDbName(id, epoch, k), d));
  try {
    // BEUK:deskbusy — the chapters saved of the whole, as each body's database commits
    let saved = 0;
    progress?.('save', 0, pre.size);
    await Promise.all([...pre.values()].map((p) => written(p).then(() => progress?.('save', ++saved, pre.size))));
  } catch (e) {
    await Promise.all([...pre.values()].map((p) => p.destroy().catch(() => undefined)));
    await clearAll([...pre.values()].map((p) => p.name));
    throw e;
  }
  return pre;
}

/** Then the spine, whole, into its database of generation (id, epoch). On a refusal the spine's and the bodies'
 *  databases begun for it are deleted and the error thrown. */
async function storeSpine(spine: Y.Doc, id: string, epoch: string, pre: Map<string, IndexeddbPersistence>): Promise<IndexeddbPersistence> {
  const persistence = new IndexeddbPersistence(dbNameFor(id, epoch), spine); // stores the whole spine as its first update
  try {
    await written(persistence);
  } catch (e) {
    await Promise.all([persistence, ...pre.values()].map((p) => p.destroy().catch(() => undefined)));
    await clearAll([persistence.name, ...[...pre.values()].map((p) => p.name)]);
    throw e;
  }
  return persistence;
}

/** Write a spine an import filled (newSpine, then importBook: its bodies attached) as generation (id, epoch): every
 *  body's database first, then the spine's. Nothing else: no registry entry, no announcement, nothing dropped
 *  (importToDevice adds those; a migration persists a staging generation this way, then opens it again from the
 *  device with openGeneration to check it). */
export async function persistGeneration(ydoc: Y.Doc, id: string, epoch: string, textWarnings: TextWarning[] = [], progress?: StoreProgress): Promise<OpenBook> {
  const pre = await storeBodies(ydoc, id, epoch, progress);
  const persistence = await storeSpine(ydoc, id, epoch, pre);
  const book = new OpenBook(id, epoch, ydoc, persistence, textWarnings, pre);
  book.savedAt = Date.now(); // every database holds the book as of now
  return book;
}

/** Open one v3 generation from the device: its spine, then every section's body from its own database. Null (and
 *  nothing created that matters) when it holds no v3 book. `remember: false` leaves the registry as it is (a staging
 *  generation opened again to check what the device holds). */
export async function openGeneration(id: string, epoch: string, opts: { remember?: boolean; by?: Opener; progress?: StoreProgress } = {}): Promise<OpenBook | null> {
  const ydoc = newSpine();
  const persistence = new IndexeddbPersistence(dbNameFor(id, epoch), ydoc);
  try {
    await synced(persistence);
  } catch (e) {
    unguard(ydoc);
    ydoc.destroy();
    throw e;
  }
  if (isEmptyDoc(ydoc) || ydoc.getMap(LAYOUT).get('model') !== MODEL) {
    await persistence.destroy();
    unguard(ydoc);
    ydoc.destroy();
    return null;
  }
  const book = new OpenBook(id, epoch, ydoc, persistence);
  const pr = opts.progress;
  try {
    await book.whenSynced(pr ? (n, total) => pr('chapters', n, total) : undefined);
  } catch (e) {
    await book.close();
    throw e;
  }
  if (opts.remember !== false) remember(id, epoch, String(bookMeta(ydoc).title ?? ''), opts.by ?? ON_ITS_OWN);
  return book;
}

/** The newest v3 generation of a book on this device that holds it: the registry's epoch and every listed one, newest
 *  first. Never a v1/v2 generation (openStoredBook moves those), never a move's staging one. Once it is open, its orphan bodies are swept, but only
 *  when it has one and no other tab holds the generation (aloneOnGeneration on its channel; the open does not wait). */
export async function openStoredV3(id: string, by: Opener = ON_ITS_OWN, progress?: StoreProgress): Promise<OpenBook | null> {
  const epochs = new Set<string>();
  const reg = registryEpoch(id);
  // one listing for both questions (which generations exist, which are staging): a move between two listings could
  // otherwise show a generation written but not yet marked in the second (review m3)
  const listed = await databaseNames();
  if (listed) {
    // only generations that exist (opening a missing one would create an empty database)
    for (const n of listed) {
      const g = parseDbName(n);
      if (g && g.key === null && g.id === id && g.model === 3) epochs.add(g.epoch);
    }
  } else {
    // no list: the registry's epoch, and the fixed first generation 1.0's import writes
    if (reg) epochs.add(reg);
    epochs.add(LEGACY_EPOCH);
  }
  for (const epoch of [...epochs].sort().reverse()) {
    // a move's staging generation is never opened here (R24): only the move settles it, under its lock
    if (await isStaging(id, epoch, listed)) continue;
    const b = await openGeneration(id, epoch, { by, progress });
    if (b) {
      forgetUnmoved(id);
      // only a book with an orphan to sweep asks (each answer to the ping is the other tab's whole spine)
      void b.hasOrphans()
        .then(async (any) => (any && (await aloneOnGeneration(dbNameFor(id, epoch), 400, b)) ? sweepOrphanBodies(b) : 0))
        .catch(() => 0);
      return b;
    }
  }
  return null;
}

/** The book as v3: its newest v3 generation, else its newest v1/v2 generation moved to v3 once (migrate.ts). Null when
 *  the device holds neither. Throws MigrationBlockedError (nothing written) when the move cannot run now (an older-build
 *  tab holds the book) or was refused (its check failed). */
export async function openStoredBook(id: string, by: Opener = ON_ITS_OWN, progress?: StoreProgress): Promise<OpenBook | null> {
  progress?.('device');
  const b = await openStoredV3(id, by, progress);
  if (b) return b;
  const r = await migrateStoredBook(id, { by, progress });
  if (!r) {
    // no old copy to move, but a marked generation (a move whose unmarking was lost): settled under the lock (review m1)
    const listed = await databaseNames();
    return listed && listed.some((n) => parseStagingName(n)?.id === id) ? settleAndOpen(id, by) : null;
  }
  if (r.kind === 'open') {
    forgetUnmoved(id);
    return r.book;
  }
  rememberUnmoved(id);
  throw new MigrationBlockedError(r, id);
}

/* ---- books whose move could not run or was refused (ruling R27) ---- */

/** localStorage: the ids of books whose move was refused or could not run (busy), so that after the current book opens
 *  the writer is told again (never a book opened in the current one's place; R26: never shadowed for good). */
export const UNMOVED_KEY = 'beuk.next.unmoved.v1';
export function unmovedRemembered(): string[] {
  try {
    const r = JSON.parse(globalThis.localStorage?.getItem(UNMOVED_KEY) ?? 'null') as { v?: unknown; ids?: unknown } | null;
    return r && r.v === 1 && Array.isArray(r.ids) ? r.ids.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
function writeUnmoved(ids: string[]): void {
  try {
    if (ids.length) globalThis.localStorage?.setItem(UNMOVED_KEY, JSON.stringify({ v: 1, ids }));
    else globalThis.localStorage?.removeItem(UNMOVED_KEY);
  } catch {
    /* blocked or full: the reminder is lost, never a book */
  }
}
function rememberUnmoved(id: string): void {
  const ids = unmovedRemembered();
  if (!ids.includes(id)) writeUnmoved([...ids, id]);
}
function forgetUnmoved(id: string): void {
  const ids = unmovedRemembered();
  if (ids.includes(id)) writeUnmoved(ids.filter((x) => x !== id));
}

/* ---- books the background retry moved on its own, not opened since (ruling R33) ---- */

/** localStorage: the books retryUnmoved moved (or found moved) on its own, which the writer has not opened since. The
 *  studio tells the writer of each on every load ("Open it" / "Not now") until one of the rule's loud opens takes it off
 *  (remember: the writer's open, or start-up opening it as the current book), or it is forgotten (forgetBook). Without
 *  it, a book moved behind another one would be in the registry with no way to the desk (re-review 4, I-1). */
export const MOVED_UNOPENED_KEY = 'beuk.next.movedUnopened.v1';
export type MovedBook = { id: string; title: string };
export function movedUnopened(): MovedBook[] {
  try {
    const r = JSON.parse(globalThis.localStorage?.getItem(MOVED_UNOPENED_KEY) ?? 'null') as { v?: unknown; books?: unknown } | null;
    if (!r || r.v !== 1 || !Array.isArray(r.books)) return [];
    return r.books.filter((b): b is MovedBook => !!b && typeof b.id === 'string' && typeof b.title === 'string');
  } catch {
    return [];
  }
}
function writeMovedUnopened(books: MovedBook[]): void {
  try {
    if (books.length) globalThis.localStorage?.setItem(MOVED_UNOPENED_KEY, JSON.stringify({ v: 1, books }));
    else globalThis.localStorage?.removeItem(MOVED_UNOPENED_KEY);
  } catch {
    /* blocked or full: the reminder is lost, never a book (it is still in the registry) */
  }
}
function rememberMovedUnopened(id: string, title: string): void {
  const books = movedUnopened();
  if (!books.some((b) => b.id === id)) writeMovedUnopened([...books, { id, title }]);
}
export function forgetMovedUnopened(id: string): void {
  const books = movedUnopened();
  if (books.some((b) => b.id === id)) writeMovedUnopened(books.filter((b) => b.id !== id));
}

/** After the current book opened (start-up): every other remembered book's move tried again, in the background, as the
 *  studio's own open (rulings R30, R32): one that moves now is named in the registry without becoming its last book (it
 *  is not the current book: mayTakeLast), and is closed again at
 *  once (it never takes the desk, now or on the next load: it opens when the writer opens it); one still refused or busy
 *  is returned (its notice). Books in `setAside` and in `except` (the one opened, and those start-up already tried this
 *  load: review m11) are passed by. */
export async function retryUnmoved(except: Iterable<string>): Promise<BlockedBook[]> {
  const skipIds = new Set(except);
  const out: BlockedBook[] = [];
  for (const id of unmovedRemembered()) {
    if (skipIds.has(id) || setAside.has(id)) continue;
    try {
      const b = await openStoredBook(id); // on its own (R32): named, never the last book unless it already is
      if (b) {
        // R33: opened on its own without becoming the last book (it is not the current one): listed until the writer
        // opens it, so it is never in the registry with no way to the desk
        if (readRegistry().last !== b.id) rememberMovedUnopened(b.id, String(bookMeta(b.ydoc).title ?? ''));
        await b.close();
      } else forgetUnmoved(id); // nothing of it left to move
    } catch (e) {
      if (!(e instanceof MigrationBlockedError)) throw e;
      out.push({ id: e.id, outcome: e.outcome });
    }
  }
  return out;
}

/** The book that was open last on this device, if it is still stored. */
export async function openLastBook(): Promise<OpenBook | null> {
  const last = readRegistry().last;
  return last ? openStoredBook(last) : null;
}

/** A book this build could not open: an older-build tab holds it, or its move was refused (migrate.ts). */
export type BlockedBook = { id: string; outcome: BlockedOutcome };

/** Books the writer closed this session after their move was refused or could not run (the notice's Close this book,
 *  ruling R25): start-up and discoverBook pass them by until the page is loaded again. Nothing of them is touched. A book
 *  set aside counts as blocked in every start-up decision (R32): no 1.0 import beside it, and while one is set aside the
 *  device is not on its first run (mayTakeLast). */
export const setAside = new Set<string>();

/** Any 2.0 book already on this device, the writer's current one first (ruling R27):
 *  1. the book open last in this build (the v3 registry's last);
 *  2. else the book open last in the older build (its registry's last), moved to v3 now;
 *  3. else any other v3 book (the v3 registry's entries, then every v3 database listed, newest generation first);
 *  4. only when neither registry names a last book (lost with site data, or never written): any book an older build
 *     stored (its registry's entries, then every v1/v2 database listed, newest first), moved now.
 *  Another book only an older build stored is never opened in the current book's place: it moves when the writer opens
 *  it (openStoredBook). A book whose move could not run or was refused is remembered (retryUnmoved tells the writer
 *  again after the current book opens). Each through openStoredBook, as the studio's own open (R32): what it opens is
 *  named in the registry, and takes the registry's last only when it is the current book or on a first run. A book
 *  that cannot open now (MigrationBlockedError) is passed by and named in `opts.blocked`, and so is every id in
 *  `opts.skip` (not named); the next is tried. Null when no book opens. */
export async function discoverBook(opts: { skip?: ReadonlySet<string>; blocked?: BlockedBook[]; progress?: StoreProgress } = {}): Promise<OpenBook | null> {
  const skip = opts.skip ?? setAside;
  const tried = new Set<string>();
  // every open here is the studio's own (R32): the book takes the registry's last only when it is the current book
  // already, or on a first run (mayTakeLast); a fallback opened while the current book is held never does
  const attempt = async (id: string | null | undefined, v3Only = false): Promise<OpenBook | null> => {
    if (!id || tried.has(id) || skip.has(id)) return null;
    tried.add(id);
    try {
      return v3Only ? await openStoredV3(id, ON_ITS_OWN, opts.progress) : await openStoredBook(id, ON_ITS_OWN, opts.progress);
    } catch (e) {
      if (!(e instanceof MigrationBlockedError)) throw e;
      opts.blocked?.push({ id: e.id, outcome: e.outcome });
      return null;
    }
  };
  const reg = readRegistry();
  const old = readRegistry(REGISTRY_KEY);
  // 1, 2: the current book
  for (const id of [reg.last, old.last]) {
    const o = await attempt(id);
    if (o) return o;
  }
  // 3: books already moved (opening one moves nothing). The one opened here is not the current book: it does not
  // become the registry's last (R27, R30, R32), and the current book is tried first again on the next load
  for (const id of reg.books.map((b) => b.id)) {
    const o = await attempt(id, true);
    if (o) return o;
  }
  const gens = ((await listGenerations()) ?? []).filter((g) => g.model === 3);
  const newest = new Map<string, string>();
  for (const g of gens) if ((newest.get(g.id) ?? '') < g.epoch) newest.set(g.id, g.epoch);
  for (const [id] of [...newest].sort((a, b) => (a[1] < b[1] ? 1 : -1))) {
    const o = await attempt(id, true);
    if (o) return o;
  }
  // 4: no current book is known at all: whatever an older build stored
  if (reg.last || old.last) return null;
  for (const id of old.books.map((b) => b.id)) {
    const o = await attempt(id);
    if (o) return o;
  }
  const oldGens = ((await listGenerations()) ?? []).filter((g) => g.model === 2);
  const newestOld = new Map<string, string>();
  for (const g of oldGens) if ((newestOld.get(g.id) ?? '') < g.epoch) newestOld.set(g.id, g.epoch);
  for (const [id] of [...newestOld].sort((a, b) => (a[1] < b[1] ? 1 : -1))) {
    const o = await attempt(id);
    if (o) return o;
  }
  return null;
}

/** Delete databases, never waiting more than a few seconds for one (a tab still holding it, or storage blocked). */
async function clearAll(names: Iterable<string>): Promise<void> {
  await Promise.all([...new Set(names)].map((n) => Promise.race([clearDocument(n).catch(() => undefined), wait(3000)])));
}

/** The section keys a stored v3 spine holds (the bodies to delete when the browser cannot list databases). */
async function storedBodyKeys(id: string, epoch: string): Promise<string[]> {
  const doc = new Y.Doc();
  const p = new IndexeddbPersistence(dbNameFor(id, epoch), doc);
  try {
    await Promise.race([synced(p), wait(3000).then(() => Promise.reject(new Error('the spine did not load')))]);
    return sectionKeys(doc);
  } catch {
    return [];
  } finally {
    void p.destroy().catch(() => undefined);
    doc.destroy();
  }
}

/** The databases of the book's generations except the v3 generation `keep`: v3 spines and bodies, and, only when
 *  `olderBuild` is true, the older build's (v2) databases too. `known` names epochs to delete by name even when the
 *  browser cannot list databases. Ruling R61: the older build's copy of a book is never deleted by a replace (R1: the
 *  old copy is kept; the R23 watch and the rollback caveat read it); only forgetBook, the writer deleting the book,
 *  asks for it (`olderBuild`). */
async function generationNames(id: string, keep: string | null, known: readonly string[], olderBuild: boolean): Promise<Set<string>> {
  const listed = await databaseNames();
  const names = new Set<string>();
  for (const e of new Set(known)) {
    if (e === keep) continue;
    if (olderBuild) names.add(dbNameV2(id, e));
    names.add(dbNameFor(id, e));
    if (!listed) for (const k of await storedBodyKeys(id, e)) names.add(bodyDbName(id, e, k));
  }
  for (const n of listed ?? []) {
    const p = parseDbName(n);
    if (!p || p.id !== id) continue;
    if (p.model === 2 ? olderBuild : p.epoch !== keep) names.add(n);
  }
  return names;
}

/** Delete every v3 generation of a book except `keep` (after `keep` is persisted); the older build's databases stay
 *  (R61). Never waits more than a few seconds. */
async function dropOlderGenerations(id: string, keep: string, known: string[]): Promise<void> {
  await clearAll(await generationNames(id, keep, known, false));
}

/** Delete one v3 generation from the device, its spine and every body (a staging generation a check refused). */
export async function dropGeneration(id: string, epoch: string): Promise<void> {
  const listed = await databaseNames();
  const names = new Set([dbNameFor(id, epoch)]);
  if (listed) {
    for (const n of listed) {
      const p = parseDbName(n);
      if (p && p.model === 3 && p.id === id && p.epoch === epoch) names.add(n);
    }
  } else for (const k of await storedBodyKeys(id, epoch)) names.add(bodyDbName(id, epoch, k));
  await clearAll(names);
}

/** The writer opened a backup (or a book document): importBook (readBook first; throws BookImportError unless 'ok'), persist
 *  it as a NEW generation, tell the other tabs, then delete the book's older v3 generations (never the older build's
 *  copy: R61). Nothing is merged into an old one.
 *  `by` (R32): the writer's action (the default), or an arrival that replaces the desk's book on its own (the shelf's newer
 *  copy at sign-in, the sample's pre-rename arrival: `{ by: 'auto', follows: <the desk's book> }`). */
export async function importToDevice(doc: unknown, by: Opener = BY_WRITER, progress?: StoreProgress): Promise<OpenBook> {
  const ydoc = newSpine();
  const res = importBook(doc, ydoc);
  const id = bookIdOf(ydoc);
  if (!id) throw new Error('the imported book has no bookId'); // readBook mints one, so this cannot happen
  /* BEUK:deskbusy — under the book's move lock (migrate.ts withMigrateLock): a one-time move of this same book already
     under way (its staging generation half written, R24) finishes first, and this generation is written after it, so
     a move is never cut off and its staging generation is never dropped mid-build by the older-generation sweep below.
     Before this, the two ran side by side and this sweep deleted the move's staging generation mid-build: the move was
     refused ("the new copy could not be read back from this device"; studio/test/desk-busy.test.tsx, OBSERVED on main). */
  return withMigrateLock(id, async () => {
    const previous = registryEpoch(id);
    const epoch = newEpoch();
    const book = await persistGeneration(ydoc, id, epoch, res.textWarnings, progress);
    remember(id, epoch, String(bookMeta(ydoc).title ?? ''), by);
    book.announce();
    await dropOlderGenerations(id, epoch, [LEGACY_EPOCH, ...(previous ? [previous] : [])]);
    return book;
  });
}

/** Same-tab fallback when the browser has no Web Locks: one start-up at a time. */
let localChain: Promise<unknown> = Promise.resolve();
function withImportLock<T>(fn: () => Promise<T>): Promise<T> {
  const locks = (globalThis.navigator as Navigator | undefined)?.locks;
  if (locks && typeof locks.request === 'function') return locks.request('beuk-next-import', fn) as Promise<T>;
  const run = localChain.then(fn, fn);
  localChain = run.catch(() => undefined);
  return run;
}

/** 1.0's book, imported automatically: never clears or replaces. If this book (or any 2.0 book) is already on the device,
 *  that is opened instead. `imported` says whether anything was written. It is the studio's own open (R32): it takes the
 *  registry's last book only on a first run (mayTakeLast). */
async function importLegacyOnce(book: unknown, carryLink?: (bookId: string) => void, blocked: BlockedBook[] = []): Promise<{ book: OpenBook; imported: boolean } | null> {
  const existing = await discoverBook({ blocked });
  if (existing) return { book: existing, imported: false };
  // a stored book that cannot open now, or one the writer set aside (it counts as blocked, R32): 1.0's copy is neither
  // imported nor moved beside it (it would open in the current book's place, and could be an older copy of it)
  if (blocked.length || setAside.size) return null;
  const ydoc = newSpine();
  const res = importBook(book, ydoc);
  const id = bookIdOf(ydoc);
  if (!id) throw new Error('the imported book has no bookId');
  const already = await openStoredBook(id, ON_ITS_OWN); // finds LEGACY_EPOCH even without databases() or the registry
  if (already) {
    unguard(ydoc);
    ydoc.destroy();
    return { book: already, imported: false };
  }
  const pre = await storeBodies(ydoc, id, LEGACY_EPOCH); // every chapter first: the spine never names a text the device lacks
  const persistence = await storeSpine(ydoc, id, LEGACY_EPOCH, pre);
  remember(id, LEGACY_EPOCH, String(bookMeta(ydoc).title ?? ''), ON_ITS_OWN);
  // the shelf link 1.0 kept for this book comes with it, before anything reads the book's link (legacy10.ts carryLegacyLink)
  if (carryLink) carryLink(id);
  const legacy = new OpenBook(id, LEGACY_EPOCH, ydoc, persistence, res.textWarnings, pre);
  legacy.savedAt = Date.now(); // written whole before it synced, as importToDevice's
  return { book: legacy, imported: true };
}

/** What the studio opens at start-up: a book already on this device (discoverBook), else 1.0's local book imported once
 *  (under a Web Lock, re-checked inside it), else nothing. `importedLegacy` is true only when 1.0's book was written
 *  now. `blocked` names the stored books that could not open (their notice); when one could not and no other book
 *  opened, it throws that book's MigrationBlockedError instead (never an empty desk in its place, never 1.0's copy
 *  imported beside it). The books in `setAside` are passed by, and count as blocked: while one is set aside 1.0's book
 *  is not imported, and with nothing else to open the desk is empty (R32). */
export async function startBook(
  readLegacy: () => Promise<{ book: Rec; missing?: number; link?: unknown } | null>,
  carryLink?: (bookId: string, link: unknown) => void,
  progress?: StoreProgress,
): Promise<{ book: OpenBook; importedLegacy: boolean; picsMissing: number; blocked: BlockedBook[] } | null> {
  const blocked: BlockedBook[] = [];
  const found = await discoverBook({ blocked, progress });
  if (found) return { book: found, importedLegacy: false, picsMissing: 0, blocked };
  const refuse = (): never => {
    const b = blocked[0]!;
    throw new MigrationBlockedError(b.outcome, b.id);
  };
  if (blocked.length) refuse();
  const legacy = await readLegacy();
  if (!legacy) return null;
  const again: BlockedBook[] = [];
  const r = await withImportLock(() => importLegacyOnce(legacy.book, carryLink && legacy.link ? (id) => carryLink(id, legacy.link) : undefined, again));
  if (!r) {
    blocked.push(...again);
    if (blocked.length) refuse();
    return null;
  }
  // 1.0's local.picsMissing: pictures of 1.0's saved book this device could not read (their names kept, as 1.0 opens it)
  return { book: r.book, importedLegacy: r.imported, picsMissing: r.imported ? legacy.missing ?? 0 : 0, blocked: again };
}

/** Forget a book on this device: every generation's database deleted (v2 and v3, spines and bodies; the only path that
 *  deletes an older build's copy, R61) and its registry entries dropped (1.0's BEUK:remnants — Remove sample leaves nothing of the sample behind). Never call it for the book
 *  open in this tab. */
export async function forgetBook(id: string): Promise<void> {
  const known = [...forgetRegistryEntry(id, REGISTRY_KEY_V3), ...forgetRegistryEntry(id, REGISTRY_KEY)];
  forgetUnmoved(id);
  forgetMovedUnopened(id);
  const markers = ((await databaseNames()) ?? []).filter((n) => parseStagingName(n)?.id === id);
  await clearAll([...(await generationNames(id, null, [LEGACY_EPOCH, ...known], true)), ...markers]);
  await dropBookCache(id).catch(() => undefined);
}

/* Writes a feature holds back for a pause (1.0 saved the book a moment after an edit; the Covenant room writes after
   300 ms of quiet): every one is written before the book is exported or closed. */
const settlers = new Set<() => void>();
/** Register a writer to settle before an export or a close; returns the unregister. */
export function onSettleWrites(fn: () => void): () => void {
  settlers.add(fn);
  return () => settlers.delete(fn);
}
/** Write everything held back now. */
export function settleWrites(): void {
  for (const fn of settlers) fn();
}
