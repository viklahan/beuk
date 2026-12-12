#!/usr/bin/env node
/**
 * Fetch and SHA-256-verify the pinned on-device dictation assets (BEUK:dictlocal) into
 * studio/public/dictation-model/ (or the folder given by --out / DICTATION_MODEL_DIR).
 * Vite copies studio/public/ into the build, so the studio serves them at the manifest's
 * basePath (/studio/dictation-model/), from Beuk's own origin. The folder is git-ignored:
 * the files are 22 and 51 MB and are never committed.
 *
 * - Downloads the 12 Whisper Base quantized files from Hugging Face at the exact
 *   pinned commit SHA recorded in studio/scripts/dictation-model.manifest.json.
 * - Copies the 4 ONNX Runtime Web .wasm/.mjs files from studio/node_modules/onnxruntime-web/dist
 *   (the same onnxruntime-web the worker bundle is built from; studio/package.json pins it).
 * - Verifies byte length and SHA-256 of EVERY file before moving it into place.
 * - Exits non-zero and deletes any mismatched temp file; never leaves half-written files.
 *
 * Bumping the model revision or onnxruntime-web: update the manifest's sizes and hashes AND
 * its basePath and cacheKey (a browser that holds the old files must not reuse them).
 *
 * Usage (from the repo root or studio/):
 *   node studio/scripts/fetch-dictation-model.mjs [--out /path/to/dictation-model] [--verify-only]
 */
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, copyFileSync } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const studioDir = path.resolve(__dirname, '..');
const manifestPath = path.join(__dirname, 'dictation-model.manifest.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));

function parseArgs(argv) {
  // basePath is /studio/<folder>/: the folder under studio/public/ that Vite serves at that address
  const servedFolder = manifest.basePath.replace(/^\/studio\//, '').replace(/\/$/, '');
  let outDir = process.env.DICTATION_MODEL_DIR || path.join(studioDir, 'public', servedFolder);
  let verifyOnly = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--out' && argv[i + 1]) {
      outDir = path.resolve(argv[++i]);
    } else if (argv[i] === '--verify-only') {
      verifyOnly = true;
    }
  }
  return { outDir, verifyOnly };
}

async function sha256File(filePath) {
  const hash = createHash('sha256');
  await new Promise((resolve, reject) => {
    const s = createReadStream(filePath);
    s.on('data', (chunk) => hash.update(chunk));
    s.on('error', reject);
    s.on('end', resolve);
  });
  return hash.digest('hex');
}

async function isValid(filePath, expectedSize, expectedSha256) {
  if (!existsSync(filePath)) return false;
  const st = statSync(filePath);
  if (st.size !== expectedSize) return false;
  return (await sha256File(filePath)) === expectedSha256;
}

async function downloadVerified(url, destPath, expectedSize, expectedSha256) {
  mkdirSync(path.dirname(destPath), { recursive: true });
  const tmpPath = `${destPath}.tmp-${process.pid}`;
  try {
    const res = await fetch(url, { redirect: 'follow' });
    if (!res.ok || !res.body) {
      throw new Error(`HTTP ${res.status} fetching ${url}`);
    }
    const out = createWriteStream(tmpPath);
    await pipeline(Readable.fromWeb(res.body), out);
    const st = statSync(tmpPath);
    if (st.size !== expectedSize) {
      throw new Error(`Size mismatch for ${destPath}: got ${st.size}, expected ${expectedSize}`);
    }
    const digest = await sha256File(tmpPath);
    if (digest !== expectedSha256) {
      throw new Error(`SHA-256 mismatch for ${destPath}: got ${digest}, expected ${expectedSha256}`);
    }
    renameSync(tmpPath, destPath);
  } catch (err) {
    if (existsSync(tmpPath)) rmSync(tmpPath, { force: true });
    throw err;
  }
}

async function copyVerified(srcPath, destPath, expectedSize, expectedSha256) {
  if (!existsSync(srcPath)) {
    throw new Error(`Missing runtime source ${srcPath}. Run "npm ci" in studio/ first.`);
  }
  mkdirSync(path.dirname(destPath), { recursive: true });
  const tmpPath = `${destPath}.tmp-${process.pid}`;
  try {
    copyFileSync(srcPath, tmpPath);
    const st = statSync(tmpPath);
    if (st.size !== expectedSize) {
      throw new Error(`Size mismatch for ${destPath}: got ${st.size}, expected ${expectedSize}`);
    }
    const digest = await sha256File(tmpPath);
    if (digest !== expectedSha256) {
      throw new Error(`SHA-256 mismatch for ${destPath}: got ${digest}, expected ${expectedSha256}`);
    }
    renameSync(tmpPath, destPath);
  } catch (err) {
    if (existsSync(tmpPath)) rmSync(tmpPath, { force: true });
    throw err;
  }
}

async function main() {
  const { outDir, verifyOnly } = parseArgs(process.argv.slice(2));
  const modelRoot = path.join(outDir, manifest.modelId);
  const ortSrcDir = path.join(studioDir, 'node_modules', 'onnxruntime-web', 'dist');

  console.log(`Target directory: ${outDir}`);
  console.log(`Model: ${manifest.hfRepo} @ ${manifest.hfRevision}`);

  for (const file of manifest.files) {
    const dest = path.join(modelRoot, file.path);
    if (await isValid(dest, file.size, file.sha256)) {
      console.log(`  [ok] ${manifest.modelId}/${file.path}`);
      continue;
    }
    if (verifyOnly) {
      throw new Error(`Missing or invalid file: ${dest}`);
    }
    const url = `https://huggingface.co/${manifest.hfRepo}/resolve/${manifest.hfRevision}/${file.path}`;
    console.log(`  [fetch] ${manifest.modelId}/${file.path} (${(file.size / 1048576).toFixed(2)} MB)`);
    await downloadVerified(url, dest, file.size, file.sha256);
  }

  for (const file of manifest.ortFiles) {
    const dest = path.join(outDir, file.path);
    if (await isValid(dest, file.size, file.sha256)) {
      console.log(`  [ok] ${file.path}`);
      continue;
    }
    if (verifyOnly) {
      throw new Error(`Missing or invalid file: ${dest}`);
    }
    const src = path.join(ortSrcDir, path.basename(file.path));
    console.log(`  [copy] ${file.path} (${(file.size / 1048576).toFixed(2)} MB)`);
    await copyVerified(src, dest, file.size, file.sha256);
  }

  console.log('All on-device dictation assets verified (SHA-256).');
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
