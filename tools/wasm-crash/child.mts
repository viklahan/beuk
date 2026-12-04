// One repro process: what a PGlite-backed test file does, many times over.
//
// Each round: a fresh PGlite with every migration applied (createTestDb's
// work), the app stood up on it (startTestServer), one request through
// fetch, a handful of queries, the server closed. The PGlite is dropped
// without close() unless REPRO_CLOSE=1, the way tests/helpers.ts leaves it.
//
//   REPRO_ROUNDS  rounds in this process (default 12)
//   REPRO_CLOSE   1 = await pg.close() at the end of each round
//   REPRO_GC      1 = call gc() after each round (needs --expose-gc)
//
// Prints "REPRO-OK <rounds>" on a clean finish. A V8 abort never gets there.
import { PGlite } from '@electric-sql/pglite';
import path from 'node:path';
import { runMigrations } from '../../src/db.js';
import { startTestServer, wrapPglite } from '../../tests/helpers.js';

const rounds = Number(process.env.REPRO_ROUNDS ?? 12);
const close = process.env.REPRO_CLOSE === '1';
const gcEach = process.env.REPRO_GC === '1';
const gc = (globalThis as { gc?: () => void }).gc;
const migrations = path.resolve(import.meta.dirname, '..', '..', 'migrations');

let peakRss = 0;
let collected = 0;
const finalized = new FinalizationRegistry(() => collected++);
for (let i = 0; i < rounds; i++) {
  const pg = new PGlite();
  finalized.register(pg, i);
  const db = wrapPglite(pg);
  await runMigrations(db, migrations);
  const server = await startTestServer(db);
  const res = await fetch(`${server.base}/api/health`);
  if (res.status !== 200) throw new Error(`/api/health answered ${res.status}`);
  await res.arrayBuffer();
  for (let j = 0; j < 25; j++) {
    await db.query('select $1::int + 1 as n, now() as t', [j]);
  }
  await server.close();
  if (close) await pg.close();
  if (gcEach && gc) gc();
  peakRss = Math.max(peakRss, process.memoryUsage().rss);
}
if (gc) {
  gc();
  await new Promise((r) => setTimeout(r, 50));
}
process.stdout.write(`REPRO-OK ${rounds} peakRssMB=${Math.round(peakRss / 1048576)} collected=${collected}\n`);
