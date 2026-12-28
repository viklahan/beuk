#!/usr/bin/env node
/**
 * Fetch, check and pack the audiobook maker's voice files into studio/public/audiobook-voices/ (or --out). Vite copies
 * studio/public/ into the build, so the studio serves them at the manifest's basePath, from Beuk's own origin. The
 * folder is git-ignored: the files are never committed.
 *
 * - The voice model comes from Hugging Face at the commit pinned in audiobook-voices.manifest.json; every download is
 *   checked against its size and SHA-256.
 * - The four ONNX files are then packed (pack-voice-model.mjs: weights rounded, half the download or less) and the
 *   packed bytes checked against their own SHA-256.
 * - The ONNX Runtime and the MP3 encoder come from studio/node_modules, checked the same way.
 * - The licences and the notice of what was changed (audiobook-voices.NOTICE.txt) are put beside them.
 * Any other byte ends the run with an error; no half-written file is left.
 *
 *   node studio/scripts/fetch-audiobook-voices.mjs [--out DIR] [--from DIR] [--verify-only] [--print]
 *
 * --from: read the model's own files from a folder instead of the network (they are checked all the same).
 * --print: after a change of revision or packing, print each packed file's size and SHA-256 instead of checking them.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { packModel } from './pack-voice-model.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const studio = path.resolve(here, '..');
const manifest = JSON.parse(readFileSync(path.join(here, 'audiobook-voices.manifest.json'), 'utf8'));
const args = process.argv.slice(2);
const opt = (k) => (args.includes(k) ? args[args.indexOf(k) + 1] : null);
const out = path.resolve(opt('--out') ?? path.join(studio, 'public', manifest.basePath.replace(/^\/studio\//, '').replace(/\/$/, '')));
const from = opt('--from');
const verifyOnly = args.includes('--verify-only'), print = args.includes('--print');

const sha = (b) => createHash('sha256').update(b).digest('hex');
const good = (b, f) => b.length === f.size && sha(b) === f.sha256;
const check = (b, f, what) => {
  if (!good(b, f)) throw new Error(`${what}: ${b.length} bytes, SHA-256 ${sha(b)}; expected ${f.size} bytes, ${f.sha256}`);
  return b;
};
function put(rel, bytes) {
  const to = path.join(out, rel), tmp = `${to}.tmp-${process.pid}`;
  mkdirSync(path.dirname(to), { recursive: true });
  try {
    writeFileSync(tmp, bytes);
    renameSync(tmp, to);
  } finally {
    rmSync(tmp, { force: true });
  }
}
async function original(f) {
  const src = f.from ?? f, name = src.path ?? f.path;
  if (from) return check(readFileSync(path.join(from, name)), src, name);
  const url = `https://huggingface.co/${manifest.repo}/resolve/${manifest.revision}/${name}`;
  for (let i = 0; ; i++) {
    const res = await fetch(url, { redirect: 'follow' });
    if (res.ok) return check(Buffer.from(await res.arrayBuffer()), src, name);
    if (i >= 3 || (res.status !== 429 && res.status < 500)) throw new Error(`HTTP ${res.status} fetching ${url}`);
    await new Promise((r) => setTimeout(r, 15000 * (i + 1)));
  }
}

console.log(`Target: ${out}\nModel: ${manifest.repo} @ ${manifest.revision}`);
try {
  for (const f of [...manifest.files, ...manifest.packages, ...manifest.notices]) {
    const at = path.join(out, f.path);
    if (!print && existsSync(at) && good(readFileSync(at), f)) {
      console.log(`  [ok] ${f.path}`);
      continue;
    }
    if (verifyOnly) throw new Error(`missing or wrong: ${at}`);
    let bytes;
    if (f.package) bytes = readFileSync(path.join(studio, 'node_modules', f.package, f.file));
    else if (f.local) bytes = readFileSync(path.join(here, f.local));
    else {
      bytes = await original(f);
      if (f.bits) bytes = packModel(bytes, f.bits, manifest.packedNote);
    }
    if (print) console.log(JSON.stringify({ path: f.path, size: bytes.length, sha256: sha(bytes) }));
    else check(bytes, f, f.path);
    put(f.path, bytes);
    console.log(`  [put] ${f.path} (${(bytes.length / 1048576).toFixed(2)} MB)`);
  }
  console.log('All audiobook voice files checked (SHA-256).');
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
}
