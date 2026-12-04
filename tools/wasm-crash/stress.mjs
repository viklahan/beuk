#!/usr/bin/env node
// Runs tools/wasm-crash/child.mts in many fresh processes and counts how
// each one ended. A V8 abort is a process that prints "Check failed"; a
// bare signal death without that line is counted apart, never folded in.
//
//   node tools/wasm-crash/stress.mjs --procs 40 --concurrency 3 --rounds 12 \
//        [--node-flag=--no-wasm-code-gc ...] [--close] [--gc] [--label name] [--out file.json]
//
// Always exits 0 when the run itself worked: the counts are the result.
import { spawn } from 'node:child_process';
import { appendFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = (name, dflt) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : dflt;
};
const has = (name) => args.includes(`--${name}`);
const nodeFlags = args.filter((a) => a.startsWith('--node-flag=')).map((a) => a.slice('--node-flag='.length));

const procs = Number(opt('procs', 20));
const concurrency = Number(opt('concurrency', 2));
const rounds = Number(opt('rounds', 12));
const label = opt('label', 'run');
const out = opt('out', '');
const timeoutMs = Number(opt('timeout-ms', 10 * 60 * 1000));
if (has('gc') && !nodeFlags.includes('--expose-gc')) nodeFlags.push('--expose-gc');

const root = path.resolve(import.meta.dirname, '..', '..');
// --micro <iterations> <idle|churn|none>: run micro.mjs (the bare V8 path) instead of the PGlite child
const micro = has('micro') ? args.slice(args.indexOf('--micro') + 1, args.indexOf('--micro') + 3) : null;
const childArgs = micro
  ? [path.join(root, 'tools', 'wasm-crash', 'micro.mjs'), ...micro]
  : ['--import', 'tsx', path.join(root, 'tools', 'wasm-crash', 'child.mts')];

function runOne(index) {
  return new Promise((resolve) => {
    const started = Date.now();
    const p = spawn(process.execPath, [...nodeFlags, ...childArgs], {
      cwd: root,
      env: {
        ...process.env,
        REPRO_ROUNDS: String(rounds),
        REPRO_CLOSE: has('close') ? '1' : '0',
        REPRO_GC: has('gc') ? '1' : '0',
        // A CI runner starts with an empty tsx cache, so tsx calls esbuild's
        // transformSync, and esbuild starts a worker thread: a second isolate
        // that takes part in every wasm code GC and can finish one off the
        // main thread. --warm keeps the local cache (one isolate) instead.
        ...(has('warm') ? {} : { TSX_DISABLE_CACHE: '1' }),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    p.stdout.on('data', (d) => (stdout += d));
    p.stderr.on('data', (d) => (stderr += d));
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      p.kill('SIGKILL');
    }, timeoutMs);
    p.on('close', (code, signal) => {
      clearTimeout(timer);
      const checkLine = stderr.split('\n').find((l) => l.includes('Check failed')) ?? null;
      let kind;
      if (timedOut) kind = 'hang';
      else if (checkLine) kind = 'v8-check';
      else if (code === 0 && stdout.includes('REPRO-OK')) kind = 'ok';
      else if (signal || (code !== null && code > 128)) kind = 'signal';
      else kind = 'error';
      const rss = Number(/peakRssMB=(\d+)/.exec(stdout)?.[1] ?? NaN);
      resolve({ index, kind, code, signal, checkLine, rss, ms: Date.now() - started, stderr });
    });
  });
}

const results = [];
let next = 0;
async function worker() {
  while (next < procs) {
    const i = next++;
    const r = await runOne(i);
    results.push(r);
    if (r.kind !== 'ok') {
      console.log(`--- process ${i}: ${r.kind} (code ${r.code}, signal ${r.signal}, ${r.ms} ms)`);
      console.log(r.stderr.split('\n').slice(-60).join('\n'));
    }
  }
}
const t0 = Date.now();
await Promise.all(Array.from({ length: Math.min(concurrency, procs) }, worker));

const count = (k) => results.filter((r) => r.kind === k).length;
const summary = {
  label,
  node: process.version,
  platform: `${process.platform}-${process.arch}`,
  nodeFlags,
  child: micro ? `micro ${micro.join(' ')}` : 'pglite',
  close: has('close'),
  gc: has('gc'),
  procs,
  rounds,
  pgliteInstances: procs * rounds,
  concurrency,
  ok: count('ok'),
  v8Check: count('v8-check'),
  signal: count('signal'),
  error: count('error'),
  hang: count('hang'),
  checks: results.filter((r) => r.checkLine).map((r) => r.checkLine.trim()),
  peakRssMB: (() => {
    const v = results.map((r) => r.rss).filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
    return v.length ? { median: v[Math.floor(v.length / 2)], max: v[v.length - 1] } : null;
  })(),
  wallSeconds: Math.round((Date.now() - t0) / 1000),
};
console.log(`REPRO-SUMMARY ${JSON.stringify(summary)}`);
if (out) writeFileSync(out, JSON.stringify(summary, null, 2));
if (process.env.GITHUB_STEP_SUMMARY) {
  appendFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    `| ${label} | ${process.version} | ${nodeFlags.join(' ') || '-'} | ${summary.procs} | ${summary.ok} | ${summary.v8Check} | ${summary.signal} | ${summary.error} | ${summary.hang} |\n`,
  );
}
