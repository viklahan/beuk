/* One book brought to the desk at a time, and the writer shown what is happening (V, 2026-11-30: "when switching between
   books on shelf, it takes time and user clicked multiple books to be brought on the desk and we followed each almost
   freezing the app for a lonnnnnnnnnnnng time. When we are doing heavy tasks we should show the user whats happening and
   navigate the user to not abuse the page." Ruling: "show progress bar and gray out, just keep cancel").

   A desk job is one book on its way to the desk: a shelf book (1.0's cloudOpenBook, through the cloud module's
   shelfBusyBegin), a backup opened, a History restore, the sample, a new book, a book reopened from this device (Try
   again, "Open it") — every path that ends in BookProvider's replace or openStoredBook. While a job is in hand:
   - after OVERLAY_DELAY_MS (a quicker arrival shows nothing) the page is greyed under the busy overlay (DeskBusy.tsx:
     the import's look, BEUK:importbusy, with the Beuk progress bar), naming the book and the stage; a fraction only
     where one is counted (pictures fetched, chapters saved or loaded, of the whole); elsewhere the boat bobs in place,
     never a made-up number;
   - a second job is not begun (deskBusyBegin answers null): further clicks on books start nothing;
   - Cancel is offered only while nothing has been written (CANCELLABLE: the shelf's book and its pictures fetched). A
     cancelled job is let go: the caller checks `cancelled` when its fetch returns and stops there, so the desk keeps
     the book it had, unchanged, and nothing is written. From the first step that writes (reading the book into a new
     generation, a move to the new way of keeping books, opening the device copy) Cancel is off and the overlay says why.
   A job is held by every part working on it (hold / release) and ends when the last lets go: the shelf's open holds it
   while it fetches, the cloud module's arrival while the new generation opens, the provider's replace until the desk is
   drawn. A `quiet` job (the import's own write: its overlay, #importBusy, is up already) takes the lock and draws
   nothing. */

export type DeskStage = 'fetch' | 'pictures' | 'device' | 'move' | 'chapters' | 'read' | 'save' | 'draw';
/** The stages that write nothing: the only ones Cancel is offered in. */
export const CANCELLABLE: ReadonlySet<DeskStage> = new Set<DeskStage>(['fetch', 'pictures']);

export class DeskJob {
  title: string;
  stage: DeskStage;
  /** Counted progress (n of total) in this stage; total 0: none counted. */
  n = 0;
  total = 0;
  cancelled = false;
  ended = false;
  readonly quiet: boolean;
  /** Put up on the page (OVERLAY_DELAY_MS after it began, still in hand): until then nothing of it is drawn or told. */
  visible = false;
  /** What had the focus when the overlay came up (given back when it goes). */
  back: Element | null = null;
  private holds = 1;
  constructor(title: string, stage: DeskStage, quiet: boolean) {
    this.title = title;
    this.stage = stage;
    this.quiet = quiet;
  }
  /** Another part works on this job: it ends only when every holder has let go. */
  hold(): void {
    if (!this.ended) this.holds++;
  }
  release(): void {
    if (this.ended) return;
    if (--this.holds <= 0) endJob(this);
  }
  get cancellable(): boolean {
    return !this.ended && !this.cancelled && CANCELLABLE.has(this.stage);
  }
}

/** Thrown by deskBusyStep for a job Cancel let go: the caller stops there, having written nothing. */
export class DeskCancelled extends Error {
  readonly code = 'cancelled';
  constructor() {
    super('bringing the book to the desk was cancelled');
    this.name = 'DeskCancelled';
  }
}

/** Refused: another book is on its way to the desk. */
export class DeskBusyError extends Error {
  constructor() {
    super('another book is on its way to the desk');
    this.name = 'DeskBusyError';
  }
}

let job: DeskJob | null = null;
const listeners = new Set<() => void>();
let version = 0;
const tell = (): void => {
  version++;
  for (const l of [...listeners]) l();
};
/** What the overlay draws from (useSyncExternalStore). */
export const deskBusySubscribe = (l: () => void): (() => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const deskBusyVersion = (): number => version;

/** Said once a job is cancelled (DeskBusy.tsx sets it to the page's toast). */
export const deskBusyUi: { cancelled: () => void } = { cancelled: () => undefined };

/** The job in hand, or null. */
export const deskBusyJob = (): DeskJob | null => job;

/** Begin a job: null when one is in hand already (nothing is started). `now` (a shelf open; V, 2026-12-01: "1st click
 *  and we show busy until the process is done and only provide cancel option until"): the overlay is up from this very
 *  moment, so no further click reaches another book. Otherwise it is put up OVERLAY_DELAY_MS in, for the paths where a
 *  quick finish is normal and a flash would be noise (the device opens at start-up and on Try again / "Open it", a
 *  backup, a History restore, the sample, a new book). */
export function deskBusyBegin(title: string, stage: DeskStage, opts: { quiet?: boolean; now?: boolean } = {}): DeskJob | null {
  if (job) return null;
  const j = new DeskJob(title, stage, !!opts.quiet);
  job = j;
  if (!j.quiet && typeof document !== 'undefined') j.back = document.activeElement;
  if (!j.quiet && opts.now) {
    j.visible = true;
    tell();
    return j;
  }
  // a quick arrival (the sample, a small backup, a new book) ends before this: the page never hears of it
  if (!j.quiet)
    setTimeout(() => {
      if (job !== j || j.ended) return;
      j.visible = true;
      tell();
    }, OVERLAY_DELAY_MS);
  return j;
}

/** The job moves to a stage (n of total where it is counted). A job Cancel let go throws DeskCancelled here. */
export function deskBusyStep(j: DeskJob, stage: DeskStage, n = 0, total = 0): void {
  if (j.cancelled) throw new DeskCancelled();
  if (j.ended) return;
  j.stage = stage;
  j.n = n;
  j.total = total;
  if (job === j && j.visible) tell();
}

/** A job's title, once the book is known (a shelf book's title from the list; the arriving book's own). */
export function deskBusyTitle(j: DeskJob, title: string): void {
  if (j.ended || !title || j.title === title) return;
  j.title = title;
  if (job === j && j.visible) tell();
}

function endJob(j: DeskJob): void {
  if (j.ended) return;
  j.ended = true;
  if (job === j) {
    job = null;
    if (j.visible) tell();
    for (const w of [...idleWaiters]) w();
  }
}
/** Who waits for no job to be in hand (deskBusyIdle). */
const idleWaiters = new Set<() => void>();

/** The overlay's Cancel: only while nothing has been written. The job ends at once (the overlay goes, the page works
 *  again); what it was waiting for is dropped when it returns. True when it cancelled. */
export function deskBusyCancel(): boolean {
  const j = job;
  if (!j || !j.cancellable) return false;
  j.cancelled = true;
  endJob(j);
  deskBusyUi.cancelled();
  return true;
}

/** The overlay is put up this long after a job begins (DeskBusy.tsx): a quicker arrival shows nothing. */
export const OVERLAY_DELAY_MS = 300;

/** The stage is painted before a step that holds the page (a book read in one go, the desk drawn) — only when the
 *  overlay is up: a quiet job draws none, and one not yet put up is not on screen, so nothing waits (a quick arrival —
 *  the sample, a small backup — is exactly as quick as before). */
export function deskBusyPaint(j?: DeskJob | null): Promise<void> {
  if (j && !j.visible) return Promise.resolve();
  return new Promise((resolve) => {
    let done = false;
    const go = () => {
      if (!done) {
        done = true;
        setTimeout(resolve, 0);
      }
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(go);
    setTimeout(go, 60); // a hidden page runs no animation frame
  });
}

/** Settles once no job is in hand (at once when none is). An arrival the writer did not ask for (the shelf's newer copy
 *  at sign-in, the sample's sweep) and the import's own write wait here instead of being refused. */
export function deskBusyIdle(): Promise<void> {
  if (!job) return Promise.resolve();
  return new Promise<void>((res) => {
    const w = (): void => {
      idleWaiters.delete(w);
      res();
    };
    idleWaiters.add(w);
  });
}

/** Begin a job, waiting first for the one in hand to end (the next one to begin once it has wins; the rest wait again). */
export async function deskBusyBeginWhenIdle(title: string, stage: DeskStage, opts: { quiet?: boolean } = {}): Promise<DeskJob> {
  for (;;) {
    await deskBusyIdle();
    const j = deskBusyBegin(title, stage, opts);
    if (j) return j;
  }
}

/** Tests: no job left over from an earlier test. */
export function deskBusyReset(): void {
  if (job) {
    job.ended = true;
    job = null;
    tell();
    for (const w of [...idleWaiters]) w();
  }
}
