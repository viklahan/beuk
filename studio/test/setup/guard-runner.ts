import { TestRunner, type RunnerTestCase } from 'vitest';

/* The runner calls onAfterTryTask right after a test's body, before its afterEach hooks (the file's cleanup() among
   them) take the page down. That is the moment to let what the page left pending land (test/setup/timer-guard.ts):
   a timer one test leaves behind otherwise fires at the next test boundary, into a page that is half gone. */
type Guard = { drain(): Promise<void> };
const guard = () => (globalThis as Record<symbol, unknown>)[Symbol.for('beuk.timerGuard')] as Guard | undefined;

export default class GuardRunner extends TestRunner {
  override async onAfterTryTask(test: RunnerTestCase): Promise<void> {
    super.onAfterTryTask(test);
    await guard()?.drain();
  }
}
