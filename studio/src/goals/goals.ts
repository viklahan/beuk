import type * as Y from 'yjs';
import { bookState, closureIfLoaded, closureT, cloudFacts, loadClosure, pageToast, writeEnv, type Closure } from '../closure/index';
import { setMeta } from '../book/hooks';
import { allTextArrived, bookMeta, bookOf, whenAllArrived } from '../book/store';
import { placeKey } from '../notebook/notebook';

/* Step 5 wave 3a, task 1 (inventory C2): goals, the streak, the writing log, the Road so far and just-write.
   Everything is 1.0's own code (client/index.html "Daily writing streak", "Writing goals & the habit log",
   BEUK:goalspace, BEUK:goalshist), lifted into the browser closure WITH its per-device state: the writing log
   `wlog` (beuk.writelog.v1), `streakState` (beuk.streak.v1) and just-write (beuk.justwrite.v1) are read and written
   by 1.0's functions themselves, so 1.0 and 2.0 on one device share them in 1.0's shapes. 1.0's renderers write
   into the ids 2.0 draws (#streakText, #goalLines, the Goals room).

   What 2.0 supplies around it:
   - goalsRun: 1.0's goals functions run on 1.0's state of the open book (bookState). When 1.0 calls
     noteBookEdited (it saves the book), 1.0's state.goals goes into the Y meta map exactly as serializeBook writes
     it (`goals: Object.assign({}, state.goals)`). Nothing else is written; a call that does not edit writes nothing.
   - the shelf's streak (cloudHeartbeat, cloudLoadStreak): 1.0's calls, same paths, bodies and 10-minute throttle,
     only when a shelf answers and a writer is signed in (1.0's apiFetch gate).
   - the funnel (book/stats.tsx): 1.0's updateStats observes each settled count (wlogObserve); a whole book arriving
     (a new Y.Doc: open, replace, restore, sample) rebases the log first, as 1.0's applyBookDoc does.
   - writing activity (editor/ChapterEditor.tsx): every local edit of the page calls markWritingActivity, as 1.0's
     editor input handler does. */

/** 1.0's goals code on the open book: `fn` runs on 1.0's state of it; if 1.0 called noteBookEdited, state.goals is
 *  written to the book. A promise (Clear tracking data asks first) keeps the hook until it settles; 1.0's state is
 *  rebuilt from the book when the confirm answers, so the edit lands on the book as it is then. */
export function goalsRun<T>(c: Closure, ydoc: Y.Doc, fn: () => T, opts: { draw?: boolean } = {}): T {
  /* R41. `draw`: a display read (the chapters that are here; GoalsDialog says when that is partial) — for drawing only:
     nothing 1.0 notes as edited in it is written. Otherwise (every write: a start count, a deadline, Clear tracking)
     the read is strict: the caller has waited for every chapter (GoalsDialog), and a confirm that answers while one
     is arriving waits for it before 1.0 goes on, so no count is ever taken from a book missing a chapter. */
  bookState(c, ydoc, opts.draw ? { display: true } : {});
  let edited = false;
  const prevEdited = writeEnv.noteBookEdited;
  const prevConfirm = writeEnv.confirm;
  writeEnv.noteBookEdited = () => {
    edited = true;
  };
  const confirmOuter = prevConfirm;
  writeEnv.confirm = (o) =>
    Promise.resolve(confirmOuter(o))
      .then(async (r) => {
        if (!opts.draw) await whenAllArrived(ydoc);
        return r;
      })
      .then((r) => {
        bookState(c, ydoc, opts.draw ? { display: true } : {});
        return r;
      });
  const done = () => {
    writeEnv.noteBookEdited = prevEdited;
    writeEnv.confirm = prevConfirm;
    if (edited && !opts.draw) {
      // a book without a goals key (1.0 always writes one): it goes where serializeBook writes it
      ydoc.transact(() => {
        placeKey(ydoc, 'goals');
        setMeta(ydoc, 'goals', Object.assign({}, c.getState().goals) as never);
      });
    }
  };
  let out: T;
  try {
    out = fn();
  } catch (e) {
    done();
    throw e;
  }
  if (out && typeof (out as { then?: unknown }).then === 'function') {
    return (out as unknown as Promise<unknown>).finally(done) as unknown as T;
  }
  done();
  return out;
}

/* ---- R43: a Goals write that waits for a chapter belongs to the book, not to the room ---- */

/** A write of the Goals room (a goal, the deadline, the writing days, a switch, Clear tracking, the start count): 1.0's
 *  code run on 1.0's state of the book (inside goalsRun). It reads nothing of the room's inputs: what the writer typed
 *  is taken at the change (commitGoalsWith), so it runs the same with the room closed. */
export type GoalsJob = (c: Closure) => unknown;
/** Per book (the spine): the writes waiting for its chapters, in the order they were made. Outside any component, so a
 *  room that closes (or opens again) while they wait changes nothing: each is done when the book is whole. */
const waiting = new WeakMap<Y.Doc, GoalsJob[]>();

/** Do `job` on the book now when every chapter's text has arrived in this tab and no earlier write is still waiting;
 *  otherwise queue it behind them and do it the moment the book is whole (strict read: R41). True: done now. A job
 *  queued for a book that closes first (or a newer generation replaced it) is not done — there is no such book left —
 *  and a toast says so, naming the book (R44: next.goalsNotSaved). */
export function goalsWrite(ydoc: Y.Doc, job: GoalsJob): boolean {
  const q = waiting.get(ydoc);
  const c = closureIfLoaded();
  if (!q && c && allTextArrived(ydoc)) {
    goalsRun(c, ydoc, () => job(c));
    return true;
  }
  titles.set(ydoc, titleOf(ydoc));
  if (q) {
    q.push(job);
    return false;
  }
  waiting.set(ydoc, [job]);
  void drain(ydoc);
  return false;
}
/** Does the book's waiting writes, one after another, each on the book as it is then (a write that asks first, Clear
 *  tracking, is answered before the next). Before each one it waits again if a chapter is on its way by then. */
async function drain(ydoc: Y.Doc): Promise<void> {
  const q = waiting.get(ydoc)!;
  try {
    for (;;) {
      if (!(await untilWhole(ydoc))) {
        // R44: the book closed, or a newer generation replaced it, before all of its chapters arrived: these changes
        // are never written, and that is said (never silent), naming the book
        q.length = 0;
        const t = closureT();
        const title = titles.get(ydoc) || t('misc.untitledBook');
        pageToast.fn(t('next.goalsNotSaved', { title }), 'target');
        return;
      }
      const c = closureIfLoaded() ?? (await loadClosure());
      if (!allTextArrived(ydoc)) continue;
      const job = q.shift();
      if (!job) return;
      try {
        await goalsRun(c, ydoc, () => job(c));
      } catch (e) {
        console.error('[goals] a waiting change could not be written', e);
      }
      if (!q.length) {
        // the room, if it is open, shows what is stored now (its inputs too: a change made with it closed)
        if (typeof document !== 'undefined' && document.getElementById('modalGoals')) {
          goalsRun(c, ydoc, () => {
            c.api.syncGoalInputs();
            c.api.renderGoalCalendar();
            c.api.goalsRenderRoom();
          }, { draw: true });
        }
        return;
      }
    }
  } finally {
    if (waiting.get(ydoc) === q) waiting.delete(ydoc);
  }
}
/** Settles true when every chapter of the book has arrived in this tab; false when the book closes or goes stale first
 *  (R44). The arrival is seen by whenAllArrived (any transaction of the book). For a book the store opened, its end is
 *  OpenBook.bodiesReady's rejection, on close and on stale: close clears the book-update listeners, so whenAllArrived
 *  alone would wait for ever. (bodiesReady alone would miss an arrival the store does not check: it checks on a load,
 *  a relayed update, a new section — not on every body transaction.) Whichever settles first. */
function untilWhole(ydoc: Y.Doc): Promise<boolean> {
  const b = bookOf(ydoc);
  if (!b || b.ydoc !== ydoc) return whenAllArrived(ydoc).then(() => true);
  if (b.isStale) return Promise.resolve(false);
  return new Promise<boolean>((resolve) => {
    void whenAllArrived(ydoc).then(() => resolve(!b.isStale));
    b.bodiesReady.then(
      () => resolve(!b.isStale),
      () => resolve(false),
    );
  });
}
/** The book's title as it was when its last change was queued (said if those changes are never written: R44). */
const titles = new WeakMap<Y.Doc, string>();
const titleOf = (ydoc: Y.Doc): string => {
  const v = bookMeta(ydoc).title;
  return typeof v === 'string' ? v.trim() : '';
};
/** Writes still waiting for this book's chapters (tests, and the room's open: its start count goes behind them). */
export const goalsWaiting = (ydoc: Y.Doc): number => waiting.get(ydoc)?.length ?? 0;

/** 1.0's commitGoals with the room's three inputs as the writer left them at the change (daily, project, deadline;
 *  undefined: the input was not there, as 1.0's `d ? … : 0`), so a change waiting for a chapter does not read a room
 *  that may have closed meanwhile. Line for line 1.0's: auto keeps the daily figure it worked out. */
export function commitGoalsWith(c: Closure, v: { daily?: string; project?: string; deadline?: string }): void {
  const a = c.api;
  const prev = a.normalizeGoals(c.getState().goals) as { auto?: boolean; project?: number; deadline?: string; daily?: number };
  const autoOn = !!(prev.auto && prev.project && prev.deadline);
  a.goalsApply({
    daily: autoOn ? prev.daily : v.daily !== undefined ? parseInt(v.daily, 10) : 0,
    project: v.project !== undefined ? parseInt(v.project, 10) : 0,
    deadline: v.deadline !== undefined ? v.deadline : '',
  });
}

/* ---- the shelf's streak (1.0's cloudLoadStreak / cloudHeartbeat over apiFetch) ---- */

type Fetcher = typeof fetch;
let fetcher: Fetcher | null = null;
/** Tests: the fetch the streak calls use (null: the page's own). */
export function setStreakFetch(f: Fetcher | null): void {
  fetcher = f;
}
async function apiJson(path: string, opts: { method?: string; body?: string }): Promise<Record<string, unknown> | null> {
  // 1.0's apiFetch: nothing without a shelf, nothing signed out
  if (!cloudFacts.available || !cloudFacts.user) return null;
  const f = fetcher ?? globalThis.fetch.bind(globalThis);
  try {
    const headers: Record<string, string> = {};
    if (typeof opts.body === 'string') headers['Content-Type'] = 'application/json';
    const res = await f(path, { method: opts.method || 'GET', credentials: 'same-origin', headers, body: opts.body });
    if (res.status === 204) return {};
    const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!res.ok) return { __error: (data && data.error) || 'HTTP ' + res.status, __status: res.status };
    return data || {};
  } catch {
    return null;
  }
}
const takeStreak = (r: Record<string, unknown> | null) => {
  if (r && r.streak) {
    cloudFacts.serverStreak = r.streak;
    closureIfLoaded()?.api.renderStreak();
  }
};
/** 1.0's cloudHeartbeat: signed in, at most one POST /api/streak/heartbeat every ten minutes. */
export function cloudHeartbeat(): void {
  if (!cloudFacts.user || !cloudFacts.available) return;
  const now = Date.now();
  if (now - cloudFacts.lastHeartbeatAt < 10 * 60 * 1000) return;
  cloudFacts.lastHeartbeatAt = now;
  void apiJson('/api/streak/heartbeat', { method: 'POST', body: '{}' }).then(takeStreak);
}
/** 1.0's cloudLoadStreak (its cloudAfterSignIn): the server's streak, once a writer is known to be signed in. */
export function cloudLoadStreak(): Promise<void> | null {
  if (!cloudFacts.user || !cloudFacts.available) return null;
  return apiJson('/api/streak', {}).then(takeStreak);
}
writeEnv.heartbeat = cloudHeartbeat;

/* ---- the desk clock (1.0's initGoals tail): foreground minutes in ten-second steps ---- */
let clockOn = false;
/** Start 1.0's desk clock once per page: wlogTick every 10 s, paused while hidden, flushed on hide and unload. */
export function startDeskClock(c: Closure): void {
  if (clockOn) return;
  clockOn = true;
  c.vars.wlogLastTick = Date.now();
  setInterval(() => c.api.wlogTick(), 10000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      c.api.wlogTick();
      c.api.wlogFlush();
    } else c.vars.wlogLastTick = Date.now();
  });
  window.addEventListener('beforeunload', () => c.api.wlogFlush());
}

/** A local edit of the page: 1.0's markWritingActivity (the streak, and the shelf's heartbeat). */
export function noteWriting(): void {
  closureIfLoaded()?.api.markWritingActivity();
}
