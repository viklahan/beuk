#!/usr/bin/env node
/**
 * Fetch and SHA-256-verify the pinned on-device house-editor model assets (Part 3.3) into
 * studio/public/house-editor-model/<revision>/ (matching manifest.basePath).
 *
 * - When the manifest is empty (no revision or no files), prints one line and exits 0.
 * - Otherwise takes model files from HOUSE_EDITOR_MODEL_DIR (or --source <dir>) or from manifest.sourceUrl,
 *   copies ONNX Runtime Web files from studio/node_modules/onnxruntime-web/dist when listed in manifest.ortFiles,
 *   verifies exact byte size and SHA-256 of EVERY file, and exits non-zero on any mismatch (deleting temp files).
 *
 * Usage:
 *   node studio/scripts/fetch-house-editor-model.mjs [--manifest <path>] [--source <dir>] [--out <dir>] [--verify-only]
 */
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const studioDir = path.resolve(__dirname, '..');

function parseArgs(argv) {
  let manifestPath = path.join(__dirname, 'house-editor-model.manifest.json');
  let sourceDir = process.env.HOUSE_EDITOR_MODEL_DIR || '';
  let outDir = '';
  let verifyOnly = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--manifest' && argv[i + 1]) manifestPath = path.resolve(argv[++i]);
    else if (argv[i] === '--source' && argv[i + 1]) sourceDir = path.resolve(argv[++i]);
    else if (argv[i] === '--out' && argv[i + 1]) outDir = path.resolve(argv[++i]);
    else if (argv[i] === '--verify-only') verifyOnly = true;
  }
  return { manifestPath, sourceDir, outDir, verifyOnly };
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
  if (statSync(filePath).size !== expectedSize) return false;
  return (await sha256File(filePath)) === expectedSha256;
}

async function verifyAndCommit(tmpPath, destPath, expectedSize, expectedSha256) {
  const size = statSync(tmpPath).size;
  if (size !== expectedSize) {
    throw new Error(`Size mismatch for ${destPath}: got ${size}, expected ${expectedSize}`);
  }
  const digest = await sha256File(tmpPath);
  if (digest !== expectedSha256) {
    throw new Error(`SHA-256 mismatch for ${destPath}: got ${digest}, expected ${expectedSha256}`);
  }
  renameSync(tmpPath, destPath);
}

async function copyVerified(srcPath, destPath, expectedSize, expectedSha256) {
  if (!existsSync(srcPath)) {
    throw new Error(`Missing source file: ${srcPath}`);
  }
  mkdirSync(path.dirname(destPath), { recursive: true });
  const tmpPath = `${destPath}.tmp-${process.pid}`;
  try {
    copyFileSync(srcPath, tmpPath);
    await verifyAndCommit(tmpPath, destPath, expectedSize, expectedSha256);
  } catch (err) {
    if (existsSync(tmpPath)) rmSync(tmpPath, { force: true });
    throw err;
  }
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
    await verifyAndCommit(tmpPath, destPath, expectedSize, expectedSha256);
  } catch (err) {
    if (existsSync(tmpPath)) rmSync(tmpPath, { force: true });
    throw err;
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const manifest = JSON.parse(readFileSync(args.manifestPath, 'utf8'));

  if (!manifest.revision || !Array.isArray(manifest.files) || manifest.files.length === 0) {
    console.log('House editor model manifest is empty; nothing to fetch.');
    return;
  }

  const servedFolder = String(manifest.basePath || `/studio/house-editor-model/${manifest.revision}/`)
    .replace(/^\/studio\//, '')
    .replace(/\/$/, '');
  const outDir = args.outDir || path.join(studioDir, 'public', servedFolder);
  const ortSrcDir = path.join(studioDir, 'node_modules', 'onnxruntime-web', 'dist');

  console.log(`Target directory: ${outDir} (revision ${manifest.revision})`);

  for (const file of manifest.files) {
    const dest = path.join(outDir, file.path);
    if (await isValid(dest, file.size, file.sha256)) {
      console.log(`  [ok] ${file.path}`);
      continue;
    }
    if (args.verifyOnly) {
      throw new Error(`Missing or invalid file: ${dest}`);
    }
    if (args.sourceDir) {
      const src = path.join(args.sourceDir, file.path);
      console.log(`  [copy] ${file.path}`);
      await copyVerified(src, dest, file.size, file.sha256);
    } else if (manifest.sourceUrl) {
      const base = String(manifest.sourceUrl).replace(/\/$/, '');
      const url = `${base}/${file.path}`;
      console.log(`  [fetch] ${file.path}`);
      await downloadVerified(url, dest, file.size, file.sha256);
    } else {
      throw new Error(`No HOUSE_EDITOR_MODEL_DIR and no manifest.sourceUrl set for ${file.path}`);
    }
  }

  for (const file of manifest.ortFiles || []) {
    const dest = path.join(outDir, file.path);
    if (await isValid(dest, file.size, file.sha256)) {
      console.log(`  [ok] ${file.path}`);
      continue;
    }
    if (args.verifyOnly) {
      throw new Error(`Missing or invalid ORT file: ${dest}`);
    }
    const src = path.join(ortSrcDir, path.basename(file.path));
    console.log(`  [copy] ${file.path}`);
    await copyVerified(src, dest, file.size, file.sha256);
  }

  console.log('All on-device house-editor model assets verified (SHA-256).');
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
