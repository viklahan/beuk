// The V8 path the CI crashes died on, without PGlite: wasm instances whose
// imports are JS functions, each import tiered up to a compiled wasm-to-JS
// wrapper (Runtime_TierUpWasmToJSWrapper), the instances dropped so their
// wrappers die, while a second isolate (a worker, as esbuild's worker is in a
// cold tsx test process) takes part in every wasm code GC and can finish one
// off the main thread.
//
//   node --expose-gc [--stress-wasm-code-gc] [--wasm-wrapper-tiering-budget=1] micro.mjs [iterations] [worker: idle|churn|none]
//
// Prints "REPRO-OK <iterations> ..." on a clean finish. A V8 abort never gets there.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

const SIGS = 16; // import signatures (i32 x k) -> i32, k = 0..15: one wrapper-cache key each

function uleb(n) {
  const out = [];
  do {
    let b = n & 0x7f;
    n >>>= 7;
    if (n) b |= 0x80;
    out.push(b);
  } while (n);
  return out;
}
const vec = (items) => [...uleb(items.length), ...items.flat()];
const str = (s) => vec([...Buffer.from(s)]);
const section = (id, body) => [id, ...uleb(body.length), ...body];

function buildModule() {
  const types = [];
  for (let k = 0; k < SIGS; k++) types.push([0x60, ...vec(Array(k).fill(0x7f)), ...vec([0x7f])]);
  types.push([0x60, 0x00, ...vec([0x7f])]); // run: () -> i32
  const imports = [];
  for (let k = 0; k < SIGS; k++) imports.push([...str('m'), ...str(`f${k}`), 0x00, ...uleb(k)]);
  const body = [0x00, 0x41, 0x00]; // no locals; i32.const 0
  for (let k = 0; k < SIGS; k++) {
    for (let a = 0; a < k; a++) body.push(0x41, 0x01); // i32.const 1
    body.push(0x10, ...uleb(k), 0x6a); // call f<k>; i32.add
  }
  body.push(0x0b);
  const bytes = [
    0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
    ...section(1, vec(types)),
    ...section(2, vec(imports)),
    ...section(3, vec([uleb(SIGS)])),
    ...section(7, vec([[...str('run'), 0x00, ...uleb(SIGS)]])),
    ...section(10, vec([[...uleb(body.length), ...body]])),
  ];
  return new WebAssembly.Module(new Uint8Array(bytes));
}

function churn(iterations, gc) {
  const mod = buildModule();
  let sum = 0;
  for (let i = 0; i < iterations; i++) {
    const env = {};
    for (let k = 0; k < SIGS; k++) env[`f${k}`] = (...a) => a.length + i;
    const inst = new WebAssembly.Instance(mod, { m: env });
    sum += inst.exports.run();
    sum += inst.exports.run();
    if (gc && i % 4 === 3) gc();
  }
  return sum;
}

if (isMainThread) {
  const iterations = Number(process.argv[2] ?? 2000);
  const mode = process.argv[3] ?? 'idle';
  const gc = globalThis.gc;
  let worker = null;
  if (mode !== 'none') {
    worker = new Worker(new URL(import.meta.url), { workerData: { mode, iterations } });
    await new Promise((r) => worker.once('message', r));
  }
  const sum = churn(iterations, gc);
  if (worker) await worker.terminate();
  process.stdout.write(`REPRO-OK ${iterations} mode=${mode} sum=${sum}\n`);
} else {
  const { mode, iterations } = workerData;
  if (mode === 'churn') {
    parentPort.postMessage('ready');
    churn(iterations, globalThis.gc);
  } else {
    // idle: an event loop that stays alive, so wasm code GC tasks run here
    setInterval(() => {}, 1000);
    parentPort.postMessage('ready');
  }
}
