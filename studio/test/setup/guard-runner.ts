import { TestRunner, type RunnerTestCase, type RunnerTestFile } from 'vitest';

/* The runner calls onAfterTryTask right after a test's body, before its afterEach hooks (the file's cleanup() among
   them) take the page down. For the file's last test that is the moment to let 1.0's pending page calls fire
   (test/setup/timer-guard.ts), while the page they act on is still there. */
type Guard = { drain(): Promise<void> };
const guard = () => (globalThis as Record<symbol, unknown>)[Symbol.for('beuk.timerGuard')] as Guard | undefined;

function lastToRun(file: RunnerTestFile): unknown {
  let last: unknown = null;
  const walk = (tasks: readonly { type: string; mode: string; tasks?: readonly never[] }[]): void => {
    for (const t of tasks) {
      if (t.type === 'suite') walk((t.tasks ?? []) as never);
      else if (t.mode === 'run') last = t;
    }
  };
  walk(file.tasks as never);
  return last;
}

export default class GuardRunner extends TestRunner {
  override async onAfterTryTask(test: RunnerTestCase): Promise<void> {
    super.onAfterTryTask(test);
    if (lastToRun(test.file) === test) await guard()?.drain();
  }
}
