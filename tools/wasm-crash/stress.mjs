#!/usr/bin/env node
// Runs tools/wasm-crash/micro.mjs in many fresh processes and counts how each
// one ended: the check for Node 24's V8 wasm wrapper double free (see
// docs/ENGINEERING.md, "Node 24's wasm crash and --no-wasm-code-gc").
// A V8 abort is a process that prints "Check failed"; a signal death without
// that line, and a hang, are counted apart, never folded in.
//
//   node tools/wasm-crash/stress.mjs --procs 400 --concurrency 4 --iterations 5000 --mode idle \
//        [--node-flag=--no-wasm-code-gc ...] [--label name] [--out file.json]
//
// The V8 amplifiers (--stress-wasm-code-gc, --wasm-wrapper-tiering-budget=1,
// --expose-gc) are always passed; --node-flag adds more.
// Exits 0 when the run itself worked: the counts are the result.
import { spawn } from 'node:child_process';
import { appendFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = (name, dflt) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : dflt;
};
const nodeFlags = [
  '--expose-gc',
  '--stress-wasm-code-gc',
  '--wasm-wrapper-tiering-budget=1',
  ...args.filter((a) => a.startsWith('--node-flag=')).map((a) => a.slice('--node-flag='.length)),
];
const procs = Number(opt('procs', 100));
const concurrency = Number(opt('concurrency', 2));
const iterations = Number(opt('iterations', 5000));
const mode = opt('mode', 'idle');
const label = opt('label', 'run');
const out = opt('out', '');
const timeoutMs = Number(opt('timeout-ms', 5 * 60 * 1000));
const micro = path.join(import.meta.dirname, 'micro.mjs');

function runOne(index) {
  return new Promise((resolve) => {
    const started = Date.now();
    const p = spawn(process.execPath, [...nodeFlags, micro, String(iterations), mode], {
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
      resolve({ index, kind, code, signal, checkLine, ms: Date.now() - started, stderr });
    });
  });
}

const results = [];
let next = 0;
async function worker() {
  while (next < procs) {
    const r = await runOne(next++);
    results.push(r);
    if (r.kind !== 'ok') {
      console.log(`--- process ${r.index}: ${r.kind} (code ${r.code}, signal ${r.signal}, ${r.ms} ms)`);
      console.log(r.stderr.split('\n').slice(-40).join('\n'));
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
  iterations,
  mode,
  procs,
  ok: count('ok'),
  v8Check: count('v8-check'),
  signal: count('signal'),
  error: count('error'),
  hang: count('hang'),
  checks: [...new Set(results.filter((r) => r.checkLine).map((r) => r.checkLine.trim()))],
  wallSeconds: Math.round((Date.now() - t0) / 1000),
};
console.log(`REPRO-SUMMARY ${JSON.stringify(summary)}`);
if (out) writeFileSync(out, JSON.stringify(summary, null, 2));
if (process.env.GITHUB_STEP_SUMMARY) {
  appendFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    `| ${label} | ${process.version} | ${nodeFlags.join(' ')} | ${procs} | ${summary.ok} | ${summary.v8Check} | ${summary.signal} | ${summary.error} | ${summary.hang} |\n`,
  );
}
