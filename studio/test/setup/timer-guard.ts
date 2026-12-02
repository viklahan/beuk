import { afterAll } from 'vitest';

/* What the page's own code leaves pending when a test ends (1.0's lifted closures, src/generated/closure-*.js, and the
   studio's own src/): a setTimeout (a 30 ms focus, a 60 ms focus, a 120 ms blur check, a 300 ms announcement ...), a
   requestAnimationFrame, a fetch still in flight. Left over, it fires into a page the test has already taken down:
   "ReferenceError: document is not defined" once the file's environment is gone, or "Cannot read properties of null"
   once the page's markup is. Either is an unhandled error that fails the run although every test passed
   (twoStepFocus, pivSay, the sign-in dialog's focus, the blur check, measurePages: found one at a time).

   So: setTimeout, requestAnimationFrame and fetch are wrapped for the whole file, and a call made from the page's code
   is noted until it fires, is cleared, or settles. When the file's last test has run (test/setup/guard-runner.ts calls
   drain() right after the test body, before the file's afterEach has taken the page down, so what fires still finds
   its page) we wait for the notes to empty: a condition, not a sleep, so a file that left nothing pending pays
   nothing. Whatever short call (see SHORT_MS) is still pending at the cap fails that test, naming where it was scheduled. The leak is
   surfaced, never swallowed. afterAll drains again, for what the afterEach hooks themselves schedule (an editor
   blurring as it unmounts). Test side only: the product is not touched.

   fetch: tests swap globalThis.fetch for an in-process server, so it is wrapped as an accessor: whatever is assigned
   to it is tracked. A call still in flight at the end is waited for (it settles, and what follows it lands on the
   page, which is still there), not aborted. */

const CAP_MS = 5_000;
/* The page's own code: 1.0's lifted closures and the studio's own src/. The frame that made the call decides, so
   what a library schedules on its own account is not the page's. */
const PAGE_CODE = /[\/]generated[\/]closure-[\w-]+\.js|[\/]src[\/]/;
const fromPage = (stack: string): boolean => {
  const first = stack.split('\n').slice(1).find((l) => !l.includes('timer-guard'));
  return !!first && !first.includes('node_modules') && PAGE_CODE.test(first);
};

type Note = { kind: string; delay: number; at: number; stack: string };
const pending = new Map<unknown, Note>();
type Fn = (...a: unknown[]) => unknown;
const g = globalThis as unknown as Record<string, unknown>;
const realSet = globalThis.setTimeout as unknown as Fn;
const realClear = globalThis.clearTimeout as unknown as Fn;

function wrapSchedule(name: string, kind: string, delayed: boolean): Fn | null {
  const real = g[name] as Fn | undefined;
  if (typeof real !== 'function') return null;
  const wrapped = function (this: unknown, fn: unknown, ...rest: unknown[]) {
    if (typeof fn !== 'function') return real.call(this, fn, ...rest);
    const stack = new Error().stack ?? '';
    if (!fromPage(stack)) return real.call(this, fn, ...rest);
    const id: unknown = real.call(
      this,
      function (this: unknown, ...a: unknown[]) {
        pending.delete(id);
        return (fn as Fn).apply(this, a);
      },
      ...rest,
    );
    pending.set(id, { kind, delay: delayed ? Number(rest[0]) || 0 : 0, at: Date.now(), stack });
    return id;
  };
  Object.defineProperties(wrapped, Object.getOwnPropertyDescriptors(real)); // keep what Node hangs on it (util.promisify.custom)
  g[name] = wrapped;
  return wrapped;
}
function wrapCancel(name: string): void {
  const real = g[name] as Fn | undefined;
  if (typeof real !== 'function') return;
  const wrapped = function (this: unknown, id?: unknown) {
    pending.delete(id);
    return real.call(this, id);
  };
  Object.defineProperties(wrapped, Object.getOwnPropertyDescriptors(real));
  g[name] = wrapped;
}
wrapSchedule('setTimeout', 'timer', true);
wrapCancel('clearTimeout');
wrapSchedule('requestAnimationFrame', 'animation frame', false);
wrapCancel('cancelAnimationFrame');

// fetch: an accessor, so a stub a test assigns is tracked as well
let currentFetch: unknown = g.fetch;
const trackedFetch = new WeakMap<object, Fn>();
if (typeof currentFetch === 'function') {
  Object.defineProperty(globalThis, 'fetch', {
    configurable: true,
    enumerable: true,
    get() {
      const f = currentFetch;
      if (typeof f !== 'function') return f;
      let w = trackedFetch.get(f);
      if (!w) {
        w = function (this: unknown, ...a: unknown[]) {
          const stack = new Error().stack ?? '';
          const p = (f as Fn).apply(this, a);
          if (fromPage(stack)) {
            const key = {};
            pending.set(key, { kind: 'fetch', delay: 0, at: Date.now(), stack });
            const done = () => void pending.delete(key);
            Promise.resolve(p).then(done, done);
          }
          return p;
        };
        trackedFetch.set(f, w);
      }
      return w;
    },
    set(v: unknown) {
      currentFetch = v;
    },
  });
}

/** Where a call was made: the first frames that are not this file's own. */
const origin = (n: Note) =>
  n.stack
    .split('\n')
    .slice(1)
    .filter((l) => !l.includes('timer-guard'))
    .slice(0, 4)
    .map((l) => l.trim())
    .join(' <- ');
const label = (n: Note) => `${n.delay ? n.delay + ' ms ' : ''}${n.kind}`;

/* What is waited for: whatever lands soon (a focus, a blur check, an announcement, a re-layout, an animation frame, a
   fetch in flight). Timers longer than this are the page's debounces and expiries (an autosave 3 s out, a toast 10 s
   out, a revoked download URL 4 s out): waiting for them would cost seconds per file, and the page is going away, so
   they are cleared instead, one `[timer-guard] cleared ...` line each. */
const SHORT_MS = 1_000;
const isShort = (n: Note) => n.delay <= SHORT_MS;
const shortPending = () => [...pending.values()].filter(isShort);
/** "3 x 4000 ms timer at downloadText (...)": the same origin counted once. */
const tally = (ns: Note[]) => {
  const m = new Map<string, number>();
  for (const n of ns) {
    const k = `${label(n)} ${origin(n).split(' <- ')[0]}`;
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return [...m].map(([k, c]) => (c > 1 ? `${c} x ${k}` : k));
};
/** The page is going away: what is still scheduled for later never fires. */
function clearLong(): void {
  const long: Note[] = [];
  for (const [id, n] of [...pending]) {
    if (isShort(n)) continue;
    realClear.call(globalThis, id);
    pending.delete(id);
    long.push(n);
  }
  const seen = new Map<string, number>();
  for (const n of long) {
    const k = `${n.delay} ms ${n.kind} from ${origin(n).split(' <- ')[0]}`;
    seen.set(k, (seen.get(k) ?? 0) + 1);
  }
  for (const [k, c] of seen) process.stderr.write(`[timer-guard] cleared ${c > 1 ? c + ' x ' : ''}${k}\n`);
}

/** Wait for the short calls to land; fail, naming their origin, if any is left at the cap; then clear the long timers.
 *  The cap counts the waits themselves (5 ms of real time each), not Date.now(): a test that left fake timers
 *  installed freezes the clock. */
async function drain(): Promise<void> {
  const first = shortPending();
  const t0 = Date.now();
  for (let i = 0; i < CAP_MS / 5 && shortPending().length; i++) await new Promise<void>((r) => realSet(r, 5));
  const left = shortPending();
  if (left.length) {
    const lines = left.map((n) => `  ${label(n)}, made ${Date.now() - n.at} ms ago: ${origin(n)}`);
    pending.clear();
    throw new Error(`timer-guard: ${left.length} call(s) from the page's code still pending ${CAP_MS} ms after the last test; they would land on a torn-down page.\n${lines.join('\n')}`);
  }
  if (first.length) process.stderr.write(`[timer-guard] waited ${Date.now() - t0} ms for ${first.length} pending call(s) the last test left: ${tally(first).join('; ')}\n`);
  clearLong();
}
(globalThis as Record<symbol, unknown>)[Symbol.for('beuk.timerGuard')] = { drain };
afterAll(drain);
