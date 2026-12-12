/* The golden EPUB snapshot (docs/engine-extraction-plan.md, step 0): every real test book
   (tests/fixtures/books/real/*.json) built by the SERVER's EPUB builder (src/book/epub/build.ts, the studio's own code
   run in its closure sandbox) for every export platform, and each file in each EPUB recorded as a sha256. Moving engine
   code out of client/index.html must leave every one of these hashes as it is.

     npx tsx tools/golden/epub-golden.mts            check: build everything, compare with tools/golden/epub-golden.json;
                                                     exit 1 naming every book/platform/file that differs
     npx tsx tools/golden/epub-golden.mts --write    (re)record the snapshot: only on purpose, in its own commit
     ... --only <substring>                          just the matching books

   Masked before hashing, and only these: OPF's dcterms:modified (the build time). Anything else that differs between two
   builds of the same book is nondeterminism and is reported, never masked: the record is only worth something if a
   rebuild of unchanged code reproduces it. */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { buildEpub } from '../../src/book/epub/build.ts';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const BOOKS = path.join(ROOT, 'tests', 'fixtures', 'books', 'real');
const SNAP = path.join(ROOT, 'tools', 'golden', 'epub-golden.json');
const PLATFORMS = ['generic', 'kdp', 'apple', 'kobo', 'nook', 'd2d', 'overdrive', 'smashwords', 'tolino', 'scribd', 'googleplay'];
const args = process.argv.slice(2);
const write = args.includes('--write');
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] ?? '' : '';

// the vendored JSZip (a browser UMD bundle) in a sandbox that offers it module/exports
type Zip = { files: Record<string, { dir: boolean; async(t: 'uint8array'): Promise<Uint8Array> }> };
type JSZipCtor = { loadAsync(data: Uint8Array): Promise<Zip> };
function loadJSZip(): JSZipCtor {
  const mod = { exports: {} as unknown };
  const ctx = vm.createContext({ module: mod, exports: mod.exports, setTimeout, clearTimeout, setImmediate, Uint8Array, ArrayBuffer, Promise, TextDecoder, TextEncoder });
  vm.runInContext(readFileSync(path.join(ROOT, 'client', 'assets', 'vendor', 'jszip.min.js'), 'utf8'), ctx);
  const J = mod.exports as JSZipCtor;
  if (typeof J.loadAsync !== 'function') throw new Error('the vendored JSZip did not load');
  return J;
}
const JSZip = loadJSZip();

const MODIFIED = /<meta property="dcterms:modified">[^<]*<\/meta>/g;
const sha = (b: Uint8Array | string) => createHash('sha256').update(b).digest('hex');
const db = { query: async () => ({ rows: [] }) } as never; // only asked for shelf pictures; these books carry their own
const limits = { maxBytes: 64 * 1024 * 1024, timeoutMs: 300_000, heapMb: 2048 };

type Snap = Record<string, Record<string, Record<string, string>>>; // book -> platform -> file -> sha256
async function files(bytes: Buffer): Promise<Record<string, string>> {
  const zip = await JSZip.loadAsync(new Uint8Array(bytes));
  const out: Record<string, string> = {};
  for (const name of Object.keys(zip.files).sort()) {
    const f = zip.files[name]!;
    if (f.dir) continue;
    const data = await f.async('uint8array');
    out[name] = name.endsWith('.opf') ? sha(Buffer.from(data).toString('utf8').replace(MODIFIED, '<meta property="dcterms:modified">MASKED</meta>')) : sha(data);
  }
  return out;
}

const now: Snap = {};
const books = readdirSync(BOOKS).filter((f) => f.endsWith('.json') && (!only || f.includes(only))).sort();
for (const f of books) {
  const raw = JSON.parse(readFileSync(path.join(BOOKS, f), 'utf8')) as Record<string, unknown>;
  const book = (raw.book && typeof raw.book === 'object' ? raw.book : raw) as Record<string, unknown>;
  const name = f.replace(/\.json$/, '');
  now[name] = {};
  for (const p of PLATFORMS) {
    const r = await buildEpub(db, 'golden', { book: structuredClone(book) }, p, 'en', limits);
    now[name]![p] = await files(r.bytes);
  }
  process.stdout.write(`built ${name} (${PLATFORMS.length} platforms)\n`);
}

if (write) {
  const prev: Snap = existsSync(SNAP) && only ? (JSON.parse(readFileSync(SNAP, 'utf8')) as Snap) : {};
  writeFileSync(SNAP, JSON.stringify({ ...prev, ...now }, null, 1) + '\n');
  console.log(`recorded ${Object.keys(now).length} books × ${PLATFORMS.length} platforms -> ${path.relative(ROOT, SNAP)}`);
  process.exit(0);
}
if (!existsSync(SNAP)) {
  console.error('no snapshot yet: run with --write first');
  process.exit(2);
}
const want = JSON.parse(readFileSync(SNAP, 'utf8')) as Snap;
const diffs: string[] = [];
for (const [b, plats] of Object.entries(now)) {
  for (const [p, got] of Object.entries(plats)) {
    const exp = want[b]?.[p];
    if (!exp) { diffs.push(`${b} ${p}: not in the snapshot`); continue; }
    for (const k of new Set([...Object.keys(exp), ...Object.keys(got)])) {
      if (exp[k] !== got[k]) diffs.push(`${b} ${p} ${k}: ${exp[k] ? (got[k] ? 'changed' : 'gone') : 'new'}`);
    }
  }
}
if (diffs.length) {
  console.log(`DIFFERS: ${diffs.length} file(s)\n` + diffs.slice(0, 80).join('\n') + (diffs.length > 80 ? `\n… and ${diffs.length - 80} more` : ''));
  process.exit(1);
}
const n = Object.values(now).reduce((s, x) => s + Object.values(x).reduce((t, y) => t + Object.keys(y).length, 0), 0);
console.log(`identical: ${Object.keys(now).length} books × ${PLATFORMS.length} platforms, ${n} files`);
