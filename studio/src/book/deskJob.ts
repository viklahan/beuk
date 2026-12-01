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
   nothing.

   BEUK:taskbusy (V, 2026-12-01: "yes, put them all on the boat"): a heavy task the writer waits on is a job too, of
   its own kind — the exports (the store-ready EPUB, Word, the box set, the submission manuscript, the audio script,
   the cover wrap, a locked PDF), a box set's Add a Book, and a job on Beuk's server (the print-ready PDF, EPUBCheck, the
   store check). 1.0's code names its steps through window.beukTaskBusy (taskBusySeam below, installed by DeskBusy.tsx).
   The same one lock: one heavy task at a time, never beside a book on its way to the desk. Cancel only while nothing
   has been written (TASK_CANCELLABLE: the file made but not yet saved — the download is the write); a server job's wait
   (TASK_BACKGROUND) cannot be stopped from here, so the overlay offers to send the wait to the background instead: the
   job goes on, and its panel keeps the answer. */

export type DeskStage = 'fetch' | 'pictures' | 'device' | 'move' | 'chapters' | 'read' | 'save' | 'draw';
/** The stages that write nothing: the only ones Cancel is offered in. */
export const CANCELLABLE: ReadonlySet<DeskStage> = new Set<DeskStage>(['fetch', 'pictures']);
/** BEUK:taskbusy — what a heavy task is, and where it is. */
export type TaskKind = 'epub' | 'docx' | 'boxset' | 'ms' | 'acx' | 'wrap' | 'lockedPdf' | 'boxAdd' | 'pdfx' | 'epubcheck' | 'storecheck' | 'archive';
export type TaskStage = 'server' | 'build' | 'fonts' | 'pack' | 'lock' | 'read' | 'fetchFile' | 'upload' | 'wait' | 'save';
export const TASK_KINDS: readonly TaskKind[] = ['epub', 'docx', 'boxset', 'ms', 'acx', 'wrap', 'lockedPdf', 'boxAdd', 'pdfx', 'epubcheck', 'storecheck', 'archive'];
export const TASK_STAGES: readonly TaskStage[] = ['server', 'build', 'fonts', 'pack', 'lock', 'read', 'fetchFile', 'upload', 'wait', 'save'];
/** A task's stages that write nothing (its file is made in the page or on the server, and not yet saved): Cancel lets it
 *  go, and it stops at its next step. */
export const TASK_CANCELLABLE: ReadonlySet<TaskStage> = new Set<TaskStage>(['server', 'build', 'fonts', 'pack', 'lock', 'read', 'fetchFile']);
/** A server job's wait: it cannot be stopped from here; the wait can be sent to the background. */
export const TASK_BACKGROUND: ReadonlySet<TaskStage> = new Set<TaskStage>(['wait']);
/** The counted task stages (n of total): books read, the archive written (JSZip's percent). */
export const TASK_COUNTED: ReadonlySet<TaskStage> = new Set<TaskStage>(['read', 'pack']);

export class DeskJob {
  title: string;
  stage: DeskStage | TaskStage;
  /** 'desk': a book on its way to the desk; otherwise the heavy task it is (BEUK:taskbusy). */
  readonly kind: 'desk' | TaskKind;
  /** Counted progress (n of total) in this stage; total 0: none counted. */
  n = 0;
  total = 0;
  cancelled = false;
  ended = false;
  readonly quiet: boolean;
  /** Put up on the page (OVERLAY_DELAY_MS after it began, still in hand): until then nothing of it is drawn or told. */
  visible = false;
  /** Dialogs open over the page that ask the writer something (a locked file's password): while any is, the overlay
   *  steps aside (DeskBusy draws nothing and makes nothing inert), so the dialog takes the focus and the keys. */
  asking = 0;
  /** What had the focus when the overlay came up (given back when it goes). */
  back: Element | null = null;
  private holds = 1;
  constructor(title: string, stage: DeskStage | TaskStage, quiet: boolean, kind: 'desk' | TaskKind = 'desk') {
    this.title = title;
    this.stage = stage;
    this.quiet = quiet;
    this.kind = kind;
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
    if (this.ended || this.cancelled) return false;
    return this.kind === 'desk' ? CANCELLABLE.has(this.stage as DeskStage) : TASK_CANCELLABLE.has(this.stage as TaskStage);
  }
  /** A server job's wait: the overlay can let the page go while the job goes on. */
  get backgroundable(): boolean {
    return !this.ended && !this.cancelled && this.kind !== 'desk' && TASK_BACKGROUND.has(this.stage as TaskStage);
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

/** What the page says (DeskBusy.tsx sets these to its toasts): a job cancelled; a heavy task refused because something
 *  else is under way. */
export const deskBusyUi: { cancelled: (j: DeskJob) => void; busy: () => void; resume: <T>(v: T) => T } = {
  cancelled: () => undefined,
  busy: () => undefined,
  /** A value 1.0's task code waits on (a painted frame) resumes where that code runs (DeskBusy.tsx sets the export
   *  session's: an export's next step reads the export's state of the book, src/export/state.ts exportResume). */
  resume: (v) => v,
};

/** The job in hand, or null. */
export const deskBusyJob = (): DeskJob | null => job;

/** Begin a job: null when one is in hand already (nothing is started). `now` (a shelf open; V, 2026-12-01: "1st click
 *  and we show busy until the process is done and only provide cancel option until"): the overlay is up from this very
 *  moment, so no further click reaches another book. Otherwise it is put up OVERLAY_DELAY_MS in, for the paths where a
 *  quick finish is normal and a flash would be noise (the device opens at start-up and on Try again / "Open it", a
 *  backup, a History restore, the sample, a new book). A heavy task (BEUK:taskbusy) begins with `now` too: V, 2026-12-01,
 *  on a Kindle export of a long book, "I thought the app froze"; its work waits for the overlay to be painted
 *  (taskBusySeam.paint). */
export function deskBusyBegin(title: string, stage: DeskStage | TaskStage, opts: { quiet?: boolean; kind?: TaskKind; now?: boolean } = {}): DeskJob | null {
  if (job) return null;
  const j = new DeskJob(title, stage, !!opts.quiet, opts.kind ?? 'desk');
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
export function deskBusyStep(j: DeskJob, stage: DeskStage | TaskStage, n = 0, total = 0): void {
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
  deskBusyUi.cancelled(j);
  return true;
}

/** BEUK:taskbusy — a server job's wait sent to the background: the page is let go, the job goes on (its panel keeps the
 *  answer), and its later steps change nothing here. True when it did. */
export function deskBusyBackground(): boolean {
  const j = job;
  if (!j || !j.backgroundable) return false;
  endJob(j);
  return true;
}

/** BEUK:taskbusy — what 1.0's code calls (window.beukTaskBusy; client/index.html taskBusyBegin / Step / End): a task
 *  begins (null, said, when something else is under way), names its steps (a cancelled one throws DeskCancelled, code
 *  "cancelled"), and ends. */
export const taskBusySeam = {
  begin(kind: TaskKind, name: string): DeskJob | null {
    const j = deskBusyBegin(String(name || ''), 'build', { kind, now: true });
    if (!j) deskBusyUi.busy();
    return j;
  },
  /** Settles once the overlay, at the job's stage, has been painted (two animation frames): what follows may hold the
   *  page (a book serialized, a file put together) and the writer has already seen the boat and the stage. A job
   *  that is not shown (none, ended, quiet) settles at once. */
  paint(j: DeskJob | null): Promise<void> {
    if (!j || j.ended || !j.visible) return Promise.resolve();
    return deskBusyUi.resume(framesPainted());
  },
  /** A dialog that asks the writer something opens (client/index.html passwordAsk: a locked file's password, in Add a
   *  Book's reading): the overlay of the job in hand steps aside until the returned function is called. */
  aside(): () => void {
    const j = job;
    if (!j || j.ended) return () => undefined;
    j.asking++;
    tell();
    let done = false;
    return () => {
      if (done) return;
      done = true;
      j.asking--;
      if (job === j && !j.ended) tell();
    };
  },
  /** Gives the page back for one task (the browser paints the boat and the stage if a frame is due), resumed where the
   *  task runs; a job Cancel let go meanwhile throws DeskCancelled. Between the slices of work made of many short steps
   *  (client/index.html taskBusySlicer). */
  async yield(j: DeskJob | null): Promise<void> {
    await deskBusyUi.resume(new Promise<void>((r) => setTimeout(r, 0)));
    if (j?.cancelled) throw new DeskCancelled();
  },
  step(j: DeskJob | null, stage: TaskStage, n?: number, total?: number): void {
    if (j) deskBusyStep(j, stage, n ?? 0, total ?? 0);
  },
  end(j: DeskJob | null): void {
    j?.release();
  },
};

/** Two animation frames: what was drawn before the first has been painted by the second. A hidden page runs no
 *  animation frame, so a timer settles it too. */
export function framesPainted(): Promise<void> {
  return new Promise((resolve) => {
    let done = false;
    const go = (): void => {
      if (!done) {
        done = true;
        resolve();
      }
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => requestAnimationFrame(go));
    setTimeout(go, 100);
  });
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
