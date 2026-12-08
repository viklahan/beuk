import vm from 'node:vm';
import { parentPort, workerData } from 'node:worker_threads';
import { makeSandbox } from '../epub/sandbox.js';

/* BEUK:booklook — one book's look, in its own worker thread and its own vm
   context. The parent caps its time and heap (closure.ts runWorker), so a
   book that makes the studio code spin or swell never stalls the server.
   The look needs no font fetch and no JSZip: sectionHtml and buildBookCss
   are pure functions of `state`. */

export type WorkerJob = {
  mode: 'look';
  code: string;
  clientDir: string;
  stateJson: string;
  lang: string;
  withStandalone: boolean;
};

type Api = {
  setUiLang(lang: string): void;
  arrive(state: unknown): unknown;
  build(withStandalone: boolean): string;
};

function run(job: WorkerJob): { json: string; notes: string[] } {
  const notes: string[] = [];
  const ctx = makeSandbox({ clientDir: job.clientDir, notes });
  new vm.Script(job.code, { filename: 'client/index.html (look closure)' }).runInContext(ctx);
  /* The book enters as JSON parsed inside the context, so its arrays and
     objects belong to the studio code's own realm (as the EPUB worker). */
  (ctx as Record<string, unknown>).__beukStateJson = job.stateJson;
  vm.runInContext('globalThis.state = JSON.parse(globalThis.__beukStateJson); delete globalThis.__beukStateJson;', ctx);
  const api = (ctx as Record<string, unknown>).__beukLook as Api;
  api.setUiLang(job.lang);
  api.arrive((ctx as { state: unknown }).state);
  return { json: String(api.build(job.withStandalone)), notes };
}

if (parentPort) {
  try {
    parentPort.postMessage({ ok: true, out: run(workerData as WorkerJob) });
  } catch (err) {
    parentPort.postMessage({ ok: false, error: err instanceof Error ? err.message : String(err) });
  }
}
