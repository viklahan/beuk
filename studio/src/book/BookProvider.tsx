import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as Y from 'yjs';
import { BookImportError, observeMetaKeys, observeSections, sectionList, sectionMapHasBody, sectionsCount, unwrapBackup, type TextWarning } from '@book/editor/index.js';
import { readBook } from '@book/read.js';
import { LANG_CODES } from '@book/upgrade.js';
import { authorshipEnv, closureIfLoaded, loadClosure, type Closure } from '../closure/index';
import { backupArrival, live } from '../history/history';
import { deskIsUntouchedSample } from '../sample/sample';
import { Dialog, useConfirm } from '../shell/Dialog';
import { Icon } from '../shell/Icon';
import meta from '../generated/strings-meta.json';
import { useLocale } from '../i18n/LocaleProvider';
import { useToast } from '../shell/Toasts';
import { backupFilename, backupJson, downloadText, parseBackup } from './backup';
import { carryLegacyLink, readLegacyBook, type LegacyLink } from './legacy10';
import { sha256Hex } from '@book/editor/index.js';
import { MigrationBlockedError, changedOldCopy, copyFile } from './migrate';
import { outlineRows, type OutlineRow } from './outlineRows';
import { arrivingRefusal, gapsWhat, notArrivedWhat, notArrivedText } from './notArrived';
import { BY_WRITER, BookNotArrivedError, REGISTRY_KEY_V3, bookMeta, forgetMovedUnopened, importToDevice, movedUnopened, openStoredBook, registryEpoch, retryUnmoved, setAside, startBook, type BlockedBook, type OpenBook, type Opener, type StoreProgress } from './store';
import { DeskBusy } from './DeskBusy';
import { DeskBusyError, deskBusyBegin, deskBusyBeginWhenIdle, deskBusyPaint, deskBusyStep, deskBusyTitle, type DeskJob } from './deskJob';
import { bookResumeId, readSavedPlace, resumeEnabled, setPendingResume } from '../editor/deskComfort';
import { isActiveAgoraDeskBook, isAgoraExportAllowed } from '../agora/state';

/* useBook(): the book open in the studio (/studio/), its outline, and what the writer can
   do with it (open a backup, export one). One open book in step 4; the
   store keeps the list of books on this device for later.

   Start-up (store.ts startBook): the book open last on this device
   (y-indexeddb, so it opens offline too), else any 2.0 book found on this
   device, else 1.0's own book imported once, read-only (legacy10.ts never
   writes 1.0's database), with 1.0's "Welcome back" toast. Else the empty
   desk.

   Opening a backup over the open book (1.0 localOpenBackupFile /
   localApplyBackup, Part C ruling 3 resolved): 1.0's confirm first
   (local.backupConfirm*: "the current book is kept first as a snapshot"),
   unless the desk is empty; then a "Before opening a backup" History
   snapshot of the open book goes into the arriving book's History; then
   the replace (a new generation). History → "Restore the whole book" on
   that snapshot brings the old book back.

   Generations: when another tab replaces this book (it opened a backup),
   this tab's generation goes stale and the newest one is reopened in its
   place, keeping the chosen section.

   A book an older build stored opens through its move to the new way of
   keeping books (migrate.ts). While it cannot move (an older-build tab has
   it open) a notice says so, with Try again; when the move was refused (its
   word-for-word check failed, or the old book could not be exported) the
   notice offers the old book as a file to download, Try again, and Close
   this book (ruling R25). Nothing of that book is written. Another book on
   the device opens behind the notice; with none, the desk stays starting
   until the writer closes the notice, and closing it gives the usable desk
   (never an empty book in the blocked one's place before that).

   After a book opens (and on focus): if its old copy, kept for an older
   build, was edited after the move (migrate.ts changedOldCopy, ruling R23),
   a toast says so and offers that copy as a file. Never merged.

   After a book opens: a chapter whose text never reached this device's
   storage (its body's database holds nothing, and no other tab answers) is
   marked arrived as an empty chapter by the store (OpenBook.settleNeverStored,
   ruling R62), and a toast names it (next.neverStored).

   BEUK:deskbusy (V, 2026-11-30; deskJob.ts): every book brought to the desk here is a desk job, one at a time, under
   the busy overlay (DeskBusy.tsx) — replace (a backup, a History restore, the sample, a new book, a shelf book: the
   cloud module hands its job in) and the device opens (start-up, Try again, "Open it"). A second one the writer asks for
   while a book is on its way is refused with deskbusy.wait (the overlay takes every click; this is for the paths that
   are not clicks). An arrival the writer did not ask for (by 'auto') and the import's own write (quiet: its overlay is
   #importBusy) wait for the job in hand instead. */

export type Phase = 'starting' | 'empty' | 'open';
/** Wave 5a, round 2 — 1.0's BEUK:local status, as far as 2.0's store knows it:
 *  - checking: the desk is starting (the store not yet read);
 *  - saved: the store holds the book (y-indexeddb writes every change as it happens; it was opened and synced);
 *  - blocked / quota / error: storing a book failed (the start, or a book opened or replaced here), by the error's name
 *    as 1.0's localClassifyError reads it;
 *  - persisted: navigator.storage's standing answer (1.0's persisted(): true, false, or "unsupported" without the API);
 *    null until it is known.
 *  1.0's "saving" (its 1.2 s debounce) has no 2.0 signal: never shown. */
export type LocalStatus = { status: 'checking' | 'saved' | 'blocked' | 'quota' | 'error'; errorName: string; persisted: boolean | 'unsupported' | null };
/** 1.0's localClassifyError (client/index.html BEUK:local). */
export function localClassifyError(e: unknown): 'quota' | 'blocked' | 'error' {
  const name = (e && typeof e === 'object' && (e as { name?: unknown }).name) || 'Error';
  if (name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED') return 'quota';
  if (name === 'SecurityError' || name === 'InvalidStateError' || name === 'NotSupportedError' || name === 'UnknownError' || name === 'InvalidAccessError') return 'blocked';
  return 'error';
}
const errName = (e: unknown): string => String((e && typeof e === 'object' && (e as { name?: unknown }).name) || 'Error');

export type BookApi = {
  phase: Phase;
  book: OpenBook | null;
  /** The open book's spine (book.ydoc; Task 7): the Y.Doc of its values and its sections' fields and order. A chapter's
   *  text is its own body doc (bodies.ts bodyFragment): a component bound to a fragment takes the spine from here, never
   *  from the fragment's doc. */
  spine: Y.Doc | null;
  /** The title as the top bar shows it (1.0's imRealTitle: trimmed, a stored "Untitled Book" in any language counts as none). */
  title: string;
  /** The author line as the top bar shows it (1.0: "by {author}", or nothing). */
  author: string;
  rows: OutlineRow[];
  /** The book's language (a LANG_PACKS key, 1.0's bookLang: unknown codes read as "en") and direction. */
  bookLang: string;
  bookDir: 'ltr' | 'rtl';
  /** What the import had to change (lone surrogates), each with the section's outline name. */
  notes: { warning: TextWarning; chapter: string }[];
  active: number | null;
  select: (index: number | null) => void;
  openBackupFile: (file: File) => Promise<void>;
  /** Open `doc` (a book document) in place of the open book, as a new generation (a whole-book History restore). */
  /** Open `doc` in place of the open book as a new generation (a whole-book History restore). `from` is the Y.Doc the
   *  caller read: when it is no longer the live book (another tab replaced it while a confirm waited), nothing is
   *  replaced and this resolves false without a toast (the caller says so). */
  replaceBook: (doc: Record<string, unknown>, from: Y.Doc, by?: Opener) => Promise<boolean>;
  /** Open `doc` as a new generation in place of the book `from` (the sample, the empty book of New book / Remove sample),
   *  or — `from` null — only while no book is open. Refused (null, no toast) when `from` is no longer the live book; a
   *  book the device will not store has its toast. `by` (ruling R32, store.ts mayTakeLast): the writer's action unless
   *  said otherwise; an arrival that replaces the desk's book on its own (the shelf's newer copy at sign-in, the sample's
   *  pre-rename sweep) passes `{ by: 'auto', follows: <the desk's book id> }`, so it never takes the registry's last book
   *  from the writer's current one. */
  replaceWith: (doc: Record<string, unknown>, from: Y.Doc | null, by?: Opener, opts?: { job?: DeskJob | null; quiet?: boolean; allowInAgora?: boolean }) => Promise<OpenBook | null>;
  /** Is this Y.Doc still the live, current book of this tab (not replaced, not stale)? Read at call time, never from a
   *  render: an async path that awaited a confirm asks this before it writes. */
  isLive: (ydoc: Y.Doc | null) => boolean;
  /** True once for a book that reached the desk from outside this studio — this device's book restored at start-up, or
   *  a backup opened — which is where 1.0 runs its sweep of old sample copies (sampleSweepPreRename). Asking takes it. */
  takeOutsideArrival: (ydoc: Y.Doc) => boolean;
  /** 1.0's localExportBackup (BEUK:authorship): the backup with its authorship block, stamped when signed in, locked when
   *  the popover's lock box is on. False when the lock refused (its message is in the box; nothing downloads), or when
   *  part of the book has not arrived in this tab yet (a toast names it; nothing downloads). `plainOnly`:
   *  the inline offer beside a failed device save, outside the popover, writes the plain backup. */
  exportBackup: (plainOnly?: boolean) => boolean;
  /** Final fix M3: an export is under way (from its start until its file has downloaded, or the lock said why it could
   *  not): Export a backup and the inline offer are disabled, so a double click makes one file and one stamp. */
  backupBusy: boolean;
  /** Wave 5a, round 2: what the device store knows, as 1.0's local pill shows it (src/book/LocalPill.tsx). */
  local: LocalStatus;
};

const BookContext = createContext<BookApi | null>(null);

/** The section the desk opens on: the first body section with text, else the first section with text. */
function firstChapter(b: OpenBook): number | null {
  const list = sectionList(b.ydoc);
  const editable = (s: unknown): s is Y.Map<unknown> => s instanceof Y.Map && sectionMapHasBody(s);
  const body = list.findIndex((s) => editable(s) && s.get('kind') === 'body');
  if (body >= 0) return body;
  const any = list.findIndex(editable);
  return any >= 0 ? any : null;
}
/** The arriving book's title for the overlay (1.0's imRealTitle; '' when it has none). */
const docTitle = (doc: unknown): string => {
  const d = doc && typeof doc === 'object' ? (doc as { meta?: unknown; book?: { meta?: unknown } }) : null;
  const m = d ? d.meta ?? d.book?.meta : null;
  return realTitle(m && typeof m === 'object' ? (m as { title?: unknown }).title : '');
};
/** The store's progress, as the job's stages. */
const stepsOf = (job: DeskJob): StoreProgress => (stage, n, total) => deskBusyStep(job, stage, n, total);

const BOOK_RTL: readonly string[] = (meta as { bookRtl?: string[] }).bookRtl ?? [];
const UNTITLED: readonly string[] = ['Untitled Book', ...((meta as { untitledBook?: string[] }).untitledBook ?? [])];

/** 1.0's imRealTitle / imIsPlaceholderTitle. */
export function realTitle(v: unknown): string {
  const s = String(v || '').trim();
  return s && UNTITLED.includes(s) ? '' : s;
}

/** The popover's lock box is ticked, and the plan allows it (1.0's lockFieldsRead's own test, read from the page). */
function lockTicked(): boolean {
  if (typeof document === 'undefined') return false;
  if (document.documentElement.getAttribute('data-plan-access') === 'paused') return false;
  return !!(document.getElementById('lockBackupOn') as HTMLInputElement | null)?.checked;
}

export function BookProvider({ children }: { children: ReactNode }) {
  const { t } = useLocale();
  const toast = useToast();
  const confirm = useConfirm();
  const [phase, setPhase] = useState<Phase>('starting');
  const [book, setBook] = useState<OpenBook | null>(null);
  const [rev, setRev] = useState(0);
  const [active, setActive] = useState<number | null>(null);
  const [local, setLocal] = useState<LocalStatus>({ status: 'checking', errorName: '', persisted: null });
  /** A stored book that could not be moved to v3 now (busy) or whose move was refused (failed): its notice. */
  const [blocked, setBlocked] = useState<BlockedBook | null>(null);
  const failed = useCallback((e: unknown) => setLocal((l) => ({ ...l, status: localClassifyError(e), errorName: errName(e) })), []);
  const started = useRef(false);
  const current = useRef<OpenBook | null>(null);
  const outside = useRef(new WeakSet<Y.Doc>());
  // final fix M3: one export at a time (the ref for a second click before React re-renders, the state for `disabled`)
  const backupBusyRef = useRef(false);
  const [backupBusy, setBackupBusy] = useState(false);
  const busySet = useCallback((on: boolean) => {
    backupBusyRef.current = on;
    setBackupBusy(on);
  }, []);

  const reopen = useRef<(stale: OpenBook) => void>(() => undefined);

  const show = useCallback((b: OpenBook | null, keepActive = false) => {
    const prev = current.current;
    current.current = b;
    if (b) b.onStale = (stale) => reopen.current(stale);
    setBook(b);
    setActive((a) => {
      if (!b) return null;
      if (keepActive && a !== null && a < sectionsCount(b.ydoc)) return a;
      if (resumeEnabled()) {
        const bId = bookResumeId(b.ydoc, b.id);
        const saved = readSavedPlace(bId);
        if (bId && saved) {
          const list = sectionList(b.ydoc);
          const idx = list.findIndex((s) => s instanceof Y.Map && sectionMapHasBody(s) && s.get('id') === saved.sectionId);
          if (idx >= 0) {
            setPendingResume(bId, saved.sectionId, saved.offset);
            return idx;
          }
        }
      }
      return firstChapter(b);
    });
    setPhase(b ? 'open' : 'empty');
    if (prev && prev !== b) void prev.close();
  }, []);

  // This tab's generation was replaced elsewhere: open the newest one in its place (the studio's own open, R32: the
  // same book, which keeps the registry's last book only if it already was it)
  reopen.current = (stale: OpenBook) => {
    if (current.current !== stale) return;
    void openStoredBook(stale.id)
      .catch(() => null)
      .then((nb) => {
        if (current.current !== stale) return void nb?.close();
        show(nb, true);
      });
  };

  // A newer generation in the registry (written by another tab) also makes this one stale.
  useEffect(() => {
    const check = (e?: StorageEvent) => {
      if (e && e.key !== REGISTRY_KEY_V3) return;
      const b = current.current;
      const ep = b && registryEpoch(b.id);
      if (b && ep && ep > b.epoch) b.markStale();
    };
    const onFocus = () => check();
    window.addEventListener('storage', check);
    window.addEventListener('focus', onFocus);
    return () => {
      window.removeEventListener('storage', check);
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  /** BEUK:deskbusy — the desk drawn under the job: the stage named and painted first, then the book shown. The caller
   *  goes on at once (what it does next with the new book — its outside-arrival mark, the import's own arrival, the
   *  sample record — must be in place before the new desk's effects run) and lets go of the job: the overlay goes in
   *  the same commit as the new desk. */
  const drawn = useCallback(async (job: DeskJob, put: () => void) => {
    deskBusyStep(job, 'draw');
    await deskBusyPaint(job);
    put();
  }, []);


  // Start-up: the stored book, else 1.0's, else the empty desk. Run again when the notice of a blocked book is closed
  // with no other book open.
  const start = useCallback(async () => {
    // BEUK:deskbusy — the book this device holds, opened (and moved once to model v3 when an older build kept it) under
    // the overlay; the job ends as the desk is shown (no Cancel: opening the device copy writes its registry entry)
    const job = deskBusyBegin('', 'device');
    const end = () => job?.release();
    try {
      const r = await startBook(readLegacyBook, (id, link) => void carryLegacyLink(id, link as LegacyLink), job ? stepsOf(job) : undefined);
      end();
      setLocal((l) => ({ ...l, status: 'saved', errorName: '' }));
      if (r) {
        outside.current.add(r.book.ydoc);
        show(r.book);
        setBlocked(r.blocked[0] ?? null);
        // R27: the other books whose move was refused or could not run are tried again behind the current book (never
        // opened in its place); one still blocked gets its notice
        const opened = r.book;
        // review m11: the books start-up already tried this load are not tried again behind it
        void retryUnmoved([opened.id, ...r.blocked.map((x) => x.id)])
          .then((bs) => {
            if (bs.length && current.current === opened) setBlocked((b) => b ?? bs[0]!);
          })
          .catch(() => undefined)
          .then(() => {
            if (current.current === opened) tellMoved.current(opened.id);
          });
        if (r.importedLegacy) toast(t('local.restored'), 'HardDrive');
        if (r.picsMissing > 0) toast(t('local.picsMissing', { n: r.picsMissing }), 'ImageOff');
        return;
      }
      setBlocked(null);
    } catch (e) {
      end();
      // a stored book cannot move to v3 now, or its move was refused, and no other book opened: its notice; the desk
      // stays starting until the notice is closed (no empty book opens in its place, nothing is written)
      if (e instanceof MigrationBlockedError) {
        setBlocked({ id: e.id, outcome: e.outcome });
        return;
      }
      setBlocked(null);
      /* storage refused or the book cannot be read: an empty desk, nothing written — the pill says so */
      failed(e);
    }
    show(null);
  }, [show, toast, t, failed]);

  // R33: each book the background retry moved on its own and the writer has not opened since, said once per page load
  // (a toast: "Open it" is the writer's action and opens it in place of the open book; "Not now" until the next load)
  const toldMoved = useRef(new Set<string>());
  const tellMoved = useRef<(deskId: string) => void>(() => undefined);
  tellMoved.current = (deskId: string) => {
    for (const m of movedUnopened()) {
      if (m.id === deskId || toldMoved.current.has(m.id)) continue;
      toldMoved.current.add(m.id);
      toast(t('local.movedUnopened', { title: m.title.trim() || t('misc.untitledBook') }), 'BookOpen', {
        label: t('local.movedUnopenedOpen'),
        ms: 20_000,
        tag: 'moved-' + m.id,
        onClick: () => void openMoved.current(m.id, m.title.trim()),
        second: { label: t('local.movedUnopenedNotNow'), onClick: () => undefined },
      });
    }
  };
  const openMoved = useRef<(id: string, title?: string) => Promise<void>>(async () => undefined);
  openMoved.current = async (id: string, title = '') => {
    if (isActiveAgoraDeskBook()) {
      toast(t('agora.guardBlocked'), 'Info');
      return;
    }
    // BEUK:deskbusy — one book on its way to the desk at a time, under the overlay
    const job = deskBusyBegin(title, 'device');
    if (!job) return void toast(t('deskbusy.wait'), 'Info');
    try {
      const nb = await openStoredBook(id, BY_WRITER, stepsOf(job)); // the writer chose it (R32): it becomes the last book, off the list
      if (!nb) return void forgetMovedUnopened(id); // no longer on this device: nothing to tell
      outside.current.add(nb.ydoc);
      await drawn(job, () => show(nb));
      setLocal((l) => ({ ...l, status: 'saved', errorName: '' }));
    } catch (e) {
      if (e instanceof MigrationBlockedError) setBlocked({ id: e.id, outcome: e.outcome });
      else failed(e);
    } finally {
      job.release();
    }
  };

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    // 1.0's localAskPersist with no writing yet: only the standing answer is read, never asked for
    const sm = typeof navigator !== 'undefined' ? navigator.storage : undefined;
    if (!sm || typeof sm.persist !== 'function') setLocal((l) => ({ ...l, persisted: 'unsupported' }));
    else if (typeof sm.persisted === 'function') void sm.persisted().then((p) => setLocal((l) => ({ ...l, persisted: !!p })), () => undefined);
    void start();
  }, [start]);

  // the notice's Try again: that book again (one try at a time); it opens in place of whatever is open
  const retrying = useRef(false);
  const retry = useCallback(() => {
    const b = blocked;
    if (!b || retrying.current) return;
    // BEUK:deskbusy — one book on its way to the desk at a time, under the overlay (its move to v3 included)
    const job = deskBusyBegin('', 'device');
    if (!job) return void toast(t('deskbusy.wait'), 'Info');
    retrying.current = true;
    void (async () => {
      try {
        const nb = await openStoredBook(b.id, BY_WRITER, stepsOf(job)); // the writer chose this book (R32)
        setBlocked(null);
        if (nb) {
          outside.current.add(nb.ydoc);
          await drawn(job, () => show(nb));
          setLocal((l) => ({ ...l, status: 'saved', errorName: '' }));
        } else if (!current.current) await start();
      } catch (e) {
        if (e instanceof MigrationBlockedError) setBlocked({ id: e.id, outcome: e.outcome });
        else {
          setBlocked(null);
          failed(e);
          if (!current.current) show(null);
        }
      } finally {
        job.release();
        retrying.current = false;
      }
    })();
  }, [blocked, show, start, failed, toast, t, drawn]);

  // the notice's Close this book: set aside for this session (untouched); the desk is usable — the book open behind
  // the notice, else the next book on this device, else the empty desk
  const closeBlocked = useCallback(() => {
    const b = blocked;
    if (!b) return;
    setAside.add(b.id);
    setBlocked(null);
    if (!current.current) void start();
  }, [blocked, start]);

  // the failed notice's download: the old book, exactly as the older build exported it, as a backup file; when it
  // could not be exported, the stored generation itself (migrate.ts rawCopy)
  const downloadBlocked = useCallback(() => {
    const o = blocked?.outcome;
    if (o?.kind !== 'failed') return;
    const doc = o.backup();
    const f = o.raw ? copyFile({ raw: true, record: doc, title: typeof doc.title === 'string' ? doc.title : '' }) : copyFile({ raw: false, book: doc });
    downloadText(f.text, f.name);
  }, [blocked]);

  // R23: the old copy of this book (kept for an older build) edited after the move: said once per state of that copy
  // this session, with the copy to download; asked again on focus (an older build in another window)
  const warnedOld = useRef(new Map<string, string>());
  useEffect(() => {
    if (!book) return;
    let alive = true;
    const check = () =>
      void changedOldCopy(book.id)
        .then((c) => {
          if (!alive || !c || current.current !== book) return;
          const seen = sha256Hex(new TextEncoder().encode(JSON.stringify(c.raw ? c.record.updates : c.book)));
          if (warnedOld.current.get(book.id) === seen) return;
          warnedOld.current.set(book.id, seen);
          toast(t('local.movedEditedOld'), 'TriangleAlert', {
            label: t('local.movedDownloadCopy'),
            ms: 20_000,
            onClick: () => {
              const f = copyFile(c);
              downloadText(f.text, f.name);
            },
          });
        })
        .catch(() => undefined);
    check();
    window.addEventListener('focus', check);
    return () => {
      alive = false;
      window.removeEventListener('focus', check);
    };
  }, [book, toast, t]);

  // R62: a chapter whose text never reached this device's storage, marked arrived as an empty chapter by the store
  // (its body's database holds nothing, and no other tab answered): the writer is told which (next.neverStored)
  useEffect(() => {
    if (!book) return;
    void book
      .settleNeverStored()
      .then((g) => {
        if (g.length && current.current === book) toast(t('next.neverStored', { what: gapsWhat({ sections: g, pictures: [] }, t) }), 'TriangleAlert');
      })
      .catch(() => undefined);
  }, [book, toast, t]);

  useEffect(() => () => void current.current?.close(), []);

  // final fix I1 (BEUK:authorship): a Word download's stamp fingerprints the book exportBackup fingerprints (b.export())
  // Task 7: while part of the book has not arrived in this tab the export refuses; 1.0's authorshipStampDesk then sends
  // no stamp (it catches the throw), and the writer is told why
  const sayNotStamped = useRef((_e: BookNotArrivedError) => undefined as void);
  sayNotStamped.current = (e) => toast(t('next.notArrivedStamp', { what: notArrivedWhat(e, t) }), 'Info');
  useEffect(() => {
    const deskBook = () => {
      try {
        return current.current?.export() ?? null;
      } catch (e) {
        if (e instanceof BookNotArrivedError) sayNotStamped.current(e);
        throw e;
      }
    };
    authorshipEnv.deskBook = deskBook;
    return () => {
      if (authorshipEnv.deskBook === deskBook) authorshipEnv.deskBook = () => null;
    };
  }, []);

  // wave 5a, round 2: each device write's end (OpenBook.onWrite): a refused one is 1.0's not saved, by its name; a
  // completed one after that is saved again (the state object is kept when nothing changes: no re-render per keystroke)
  useEffect(() => {
    if (!book) return;
    return book.onWrite((err) => {
      if (err === null) setLocal((l) => (l.status === 'saved' ? l : { ...l, status: 'saved', errorName: '' }));
      else failed(err);
    });
  }, [book, failed]);

  // Re-read the title and the outline when the book's meta, its list of sections or a section's own fields change
  // (wave 2c: a retype, the include eye; typing inside a chapter touches only its text fragment, never these).
  useEffect(() => {
    if (!book) return;
    const bump = () => setRev((r) => r + 1);
    // a value's change deeper down (meta.title is a field of the stored meta map) names its top-level key here
    const offMeta = observeMetaKeys(book.ydoc, bump);
    const off = observeSections(book.ydoc, bump);
    return () => {
      offMeta();
      off();
    };
  }, [book]);

  /** Open `doc` as a new generation of its book, in place of the open one, as a desk job (`opts.job`: the one the caller
   *  began, held here until the desk is drawn; else one begun here — refused with DeskBusyError while another book is on
   *  its way, unless `by` is 'auto' or `opts.quiet`, which wait for it). `opts.from`, when given, is the book the caller
   *  read (null: none open): it is asked again once the job is in hand — after a wait, a switch the writer made may have
   *  put another book on the desk, and then nothing is written and this answers null (review of #97: a late automatic
   *  arrival never replaces the writer's choice). Throws as importToDevice does. */
  const replace = useCallback(
    async (doc: unknown, by: Opener = BY_WRITER, opts: { job?: DeskJob | null; quiet?: boolean; from?: Y.Doc | null } = {}): Promise<OpenBook | null> => {
      const title = docTitle(doc);
      let job: DeskJob | null = opts.job ?? null;
      if (job) job.hold();
      else if (opts.quiet || by.by === 'auto') job = await deskBusyBeginWhenIdle(title, 'read', { quiet: !!opts.quiet });
      else job = deskBusyBegin(title, 'read');
      if (!job) throw new DeskBusyError();
      const mine = job;
      if ('from' in opts) {
        const cur = current.current;
        const still = opts.from ? !!cur && cur.ydoc === opts.from && !cur.isStale : cur === null;
        if (!still) {
          mine.release();
          return null;
        }
      }
      // the book open here is about to be replaced by this tab itself: its going stale is not news
      const prev = current.current;
      if (prev) prev.onStale = null;
      try {
        // reading the book into its new generation holds the page: its stage is painted first
        deskBusyStep(mine, 'read');
        deskBusyTitle(mine, title);
        await deskBusyPaint(mine);
        const b = await importToDevice(doc, by, stepsOf(mine));
        await drawn(mine, () => show(b));
        setLocal((l) => ({ ...l, status: 'saved', errorName: '' }));
        return b;
      } catch (e) {
        if (prev && current.current === prev) prev.onStale = (stale) => reopen.current(stale);
        // the device would not store the book (not a refused book): the pill says why, as 1.0's says a failed save
        if (!(e instanceof BookImportError)) failed(e);
        throw e;
      } finally {
        mine.release();
      }
    },
    [show, failed, drawn],
  );

  const openBackupRun = useCallback(
    async (file: File) => {
      if (isActiveAgoraDeskBook()) {
        toast(t('agora.guardBackupTitle'), 'Info');
        return;
      }
      let text = '';
      try {
        text = await file.text();
      } catch {
        /* unreadable: treated as not a backup */
      }
      // BEUK:authorship — 1.0's reader: a locked backup asks its password first (Cancel: nothing happens); one changed
      // after it was saved asks before it opens (No: the desk stays as it is); then the replace confirm below
      // final fix I2: never a silent failure. The closure refusing to load, a plain backup (old or new) is read by
      // parseBackup and opens with today's wording, claiming nothing either way; a locked one can't be read here
      // (local.backupBad, the desk unchanged)
      let c0: Closure | null = null;
      try {
        c0 = await loadClosure();
      } catch {
        c0 = null;
      }
      let backup: Awaited<ReturnType<Closure['api']['backupReadAsking']>>;
      if (c0) {
        try {
          backup = await c0.api.backupReadAsking(text);
        } catch {
          backup = null;
        }
      } else {
        const plainBook = parseBackup(text);
        backup = plainBook ? { locked: false, book: plainBook, authorship: null, intact: null } : null;
      }
      if (backup && 'cancelled' in backup) return;
      if (!backup) {
        toast(t('local.backupBad'), 'HardDrive');
        return;
      }
      if (backup.intact === false) {
        const ok = await confirm({ title: t('backup.changedTitle'), body: t('backup.changedBody'), yes: t('backup.changedYes'), no: t('confirm.keep') });
        if (ok !== true) return;
      }
      const parsed = backup.book;
      const raw = unwrapBackup(parsed) as Record<string, unknown>;
      const read = readBook(raw);
      if (read.status !== 'ok') {
        // readBook said 'newer' or 'failed': this studio must not open (and so never save) it
        toast(t('local.backupBad'), 'HardDrive');
        return;
      }
      const readDoc = read.book as unknown as Record<string, unknown>;
      // unchanged, the file itself goes to importBook (one readBook, exactly as step 4 opened it)
      let doc: unknown = parsed;
      const open = current.current;
      // R35b/c: opening a backup over the open book first keeps that book as a History snapshot: while a chapter's text
      // has not arrived in this tab that snapshot cannot be whole — refused, the reason said, nothing opened
      const wait = open ? arrivingRefusal(open.ydoc, t) : null;
      if (wait) {
        toast(wait, 'Info');
        return;
      }
      try {
        if (open) {
          const c = await loadClosure();
          const L = live(c, open.ydoc);
          // 1.0: an empty desk, or the untouched sample, is replaced without asking (it holds nothing to keep)
          const untouched = deskIsUntouchedSample(c, open.ydoc);
          if (!c.api.isEmptyDesk() && !untouched) {
            const title = String(L.state.meta.title || '') || t('misc.untitledBook');
            const ok = await confirm({ title: t('local.backupConfirmTitle'), body: t('local.backupConfirmBody', { title }), yes: t('local.backupConfirmYes'), no: t('confirm.keep') });
            // another tab may have replaced the book while the confirm waited: then this tab now holds a newer generation
            if (ok !== true || current.current !== open || open.isStale) return;
            // a chapter that arrived spine-first while the confirm waited: the snapshot could not be whole (review M-f)
            const late = arrivingRefusal(open.ydoc, t);
            if (late) {
              toast(late, "Info");
              return;
            }
          }
          const arrived = backupArrival(c, open.ydoc, raw, readDoc, untouched);
          if (arrived !== readDoc) doc = arrived;
        }
      } catch {
        toast(t('local.blocked'), 'HardDrive');
        return;
      }
      let opened: string;
      try {
        // (the book read before the confirm: a switch since then leaves this backup unopened, said as the sample bar says it)
        const b = await replace(doc, BY_WRITER, { from: open ? open.ydoc : null });
        if (!b) return void toast(t('next.bookReplaced'), 'Info');
        outside.current.add(b.ydoc);
        // 1.0's localApplyBackup clears sampleState.loaded: the new generation starts without the sample record
        // 1.0's localApplyBackup: state.meta.title || "Untitled Book"
        opened = t('local.backupOpened', { title: String(bookMeta(b.ydoc).title || '') || t('misc.untitledBook') });
      } catch (e) {
        // BEUK:deskbusy: another book on its way (nothing written); anything but a refused book: this device would not
        // store it (storage blocked or full)
        if (e instanceof DeskBusyError) return void toast(t('deskbusy.wait'), 'Info');
        toast(t(e instanceof BookImportError ? 'local.backupBad' : 'local.blocked'), 'HardDrive');
        return;
      }
      // BEUK:authorship — "Untouched since …" and "On Beuk's record since …", asked once the book is on the desk
      const note = backup.authorship && c0 ? await c0.api.backupOpenedNote(backup).catch(() => '') : '';
      toast(opened + note, 'HardDrive');
    },
    [replace, confirm, toast, t],
  );
  // final fix I2: whatever goes wrong while a backup opens is said (local.backupBad), never an unhandled rejection
  const openBackupFile = useCallback(
    (file: File) => openBackupRun(file).catch(() => toast(t('local.backupBad'), 'HardDrive')),
    [openBackupRun, toast, t],
  );

  const isLive = useCallback((ydoc: Y.Doc | null) => {
    const b = current.current;
    return !!ydoc && !!b && b.ydoc === ydoc && !b.isStale;
  }, []);

  const replaceBook = useCallback(
    async (doc: Record<string, unknown>, from: Y.Doc, by: Opener = BY_WRITER) => {
      if (isActiveAgoraDeskBook()) {
        toast(t('agora.guardRestoreTitle'), 'Info');
        return false;
      }
      if (!isLive(from)) return false;
      try {
        return (await replace(doc, by, { from })) !== null;
      } catch (e) {
        if (e instanceof DeskBusyError) toast(t('deskbusy.wait'), 'Info');
        else toast(t(e instanceof BookImportError ? 'local.backupBad' : 'local.blocked'), 'HardDrive');
        return false;
      }
    },
    [replace, toast, t, isLive],
  );

  const replaceWith = useCallback(
    async (doc: Record<string, unknown>, from: Y.Doc | null, by: Opener = BY_WRITER, opts: { job?: DeskJob | null; quiet?: boolean; allowInAgora?: boolean } = {}) => {
      if (isActiveAgoraDeskBook() && !opts.allowInAgora) {
        if (by.by !== 'auto') toast(t('agora.guardBlocked'), 'Info');
        return null;
      }
      if (from ? !isLive(from) : current.current !== null) return null;
      try {
        return await replace(doc, by, { job: opts.job, quiet: opts.quiet, from });
      } catch (e) {
        if (e instanceof DeskBusyError) toast(t('deskbusy.wait'), 'Info');
        else toast(t(e instanceof BookImportError ? 'local.backupBad' : 'local.blocked'), 'HardDrive');
        return null;
      }
    },
    [replace, toast, t, isLive],
  );

  const takeOutsideArrival = useCallback((ydoc: Y.Doc) => outside.current.delete(ydoc), []);

  const exportBackup = useCallback(
    (plainOnly = false) => {
      const b = current.current;
      if (!b) return true;
      // V 2026-12-16: a backup file is the whole book: in a circle, the owner's and co-authors' only
      if (!isAgoraExportAllowed()) {
        toast(t('agora.exportOwnersOnly'), 'Info');
        return false;
      }
      if (backupBusyRef.current) return false; // the export under way is the one file; the lock box is left as it is
      // BEUK:lockcopy — the lock box read once and emptied at once (1.0's lockFieldsTake, the scope "backup"); a refusal is
      // said in the box
      const c = closureIfLoaded();
      if (!plainOnly && !c && lockTicked()) {
        // fix round 1: the lock asked for and 1.0's lock not here (the closure never loaded) — refused, never a plain file
        for (const id of ['lockBackupPw', 'lockBackupPw2']) {
          const el = document.getElementById(id) as HTMLInputElement | null;
          if (el) el.value = '';
        }
        toast(t('lock.failed', { error: 'the studio is still loading — try again in a moment' }), 'TriangleAlert');
        return false;
      }
      const lock = plainOnly || !c ? { off: true as const } : c.api.lockFieldsTake('backup');
      if (lock.error) return false;
      busySet(true);
      let doc: Record<string, unknown>;
      try {
        doc = b.export();
      } catch (e) {
        busySet(false);
        // Task 7: part of the book has not arrived in this tab (a chapter's text, a held picture's bytes): nothing is
        // downloaded, and the writer is told what is missing (never an empty chapter, never a name-only picture)
        if (e instanceof BookNotArrivedError) {
          toast(notArrivedText(e, t), 'Info');
          return false;
        }
        throw e;
      }
      const m = (doc.meta ?? {}) as { title?: unknown };
      const name = backupFilename(m.title);
      const password = lock.password || '';
      const save = (text: string) => {
        busySet(false);
        downloadText(text, name);
      };
      void (c ? Promise.resolve(c) : loadClosure())
        .then((cc) => cc.api.backupExportText(doc, password))
        .then(save, (e: unknown) => {
          // Global constraint 8: unlocked, the export always downloads (today's payload, no toast); locked, it says why
          if (!password) save(backupJson(doc));
          else {
            busySet(false);
            toast(closureIfLoaded()?.api.lockFailedText(e, password) ?? t('lock.failed', { error: 'unknown error' }), 'TriangleAlert');
          }
        });
      return true;
    },
    [toast, t, busySet],
  );

  const value = useMemo<BookApi>(() => {
    const m = book ? bookMeta(book.ydoc) : {};
    const rows = book ? outlineRows(book.ydoc, t) : [];
    const lang = typeof m.language === 'string' && LANG_CODES.includes(m.language) ? m.language : 'en';
    const notes = (book?.textWarnings ?? []).map((warning) => {
      const row = warning.sectionId == null ? undefined : rows.find((r) => r.id === warning.sectionId);
      return { warning, chapter: row ? row.name || t('side.untitled') : String(m.title ?? '') || t('misc.untitledBook') };
    });
    return {
      phase,
      book,
      spine: book?.ydoc ?? null,
      title: realTitle(m.title),
      author: m.author ? t('misc.byAuthor', { author: m.author }) : '',
      rows,
      bookLang: lang,
      bookDir: BOOK_RTL.includes(lang) ? 'rtl' : 'ltr',
      notes,
      active,
      select: setActive,
      openBackupFile,
      replaceBook,
      replaceWith,
      isLive,
      takeOutsideArrival,
      exportBackup,
      backupBusy,
      local,
    };
    // rev: the book's meta or sections changed
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, book, rev, active, t, openBackupFile, replaceBook, replaceWith, isLive, takeOutsideArrival, exportBackup, backupBusy, local]);

  return (
    <BookContext.Provider value={value}>
      {children}
      <DeskBusy />
      <Dialog open={blocked !== null} onClose={() => undefined} id="modalMigrate" z={80} labelledBy="migrateTitle" describedBy="migrateBody" role="alertdialog" modalStyle={{ maxWidth: 460 }}>
        {blocked && (
          <>
            {/* data-detail: the first path where the two exports differed, for support (never shown: it is not the writer's words) */}
            <h2 data-kind={blocked.outcome.kind} data-detail={blocked.outcome.kind === 'failed' ? blocked.outcome.detail : undefined}>
              <Icon name={blocked.outcome.kind === 'busy' ? 'BookOpen' : 'TriangleAlert'} />
              <span id="migrateTitle">{t(blocked.outcome.kind === 'busy' ? 'local.migrateBusyTitle' : 'local.migrateFailedTitle')}</span>
            </h2>
            <p className="m-sub" id="migrateBody">
              {t(blocked.outcome.kind === 'busy' ? 'local.migrateBusyBody' : blocked.outcome.raw ? 'local.migrateFailedRawBody' : 'local.migrateFailedBody')}
            </p>
            <div className={'modal-actions' + (blocked.outcome.kind === 'failed' ? ' three' : '')}>
              <button className="tb-btn" id="btnMigrateClose" type="button" onClick={closeBlocked}>
                {t('local.migrateClose')}
              </button>
              {blocked.outcome.kind === 'failed' && (
                <button className="tb-btn" id="btnMigrateBackup" type="button" onClick={downloadBlocked}>
                  {t(blocked.outcome.raw ? 'local.movedDownloadCopy' : 'local.migrateFailedBackup')}
                </button>
              )}
              <button className="tb-btn primary" id="btnMigrateRetry" type="button" onClick={retry}>
                {t('local.migrateBusyRetry')}
              </button>
            </div>
          </>
        )}
      </Dialog>
    </BookContext.Provider>
  );
}

export function useBook(): BookApi {
  const v = useContext(BookContext);
  if (!v) throw new Error('useBook() outside <BookProvider>');
  return v;
}
/** The book context, or null outside <BookProvider> (hooks.ts useSpine: a component mounted on its own in a test). */
export function useBookIfAny(): BookApi | null {
  return useContext(BookContext);
}
