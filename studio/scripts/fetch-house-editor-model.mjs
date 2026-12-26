#!/usr/bin/env node
/**
 * Part 3.3: Fetches or copies the house-editor local model files described in
 * `studio/scripts/house-editor-model.manifest.json` into
 * `studio/public/house-editor-model/<revision>/`.
 *
 * - When the manifest is empty, prints one line and exits 0.
 * - Otherwise copies from `HOUSE_EDITOR_MODEL_DIR` (if set) or downloads from
 *   `manifest.sourceUrl`, verifies exact byte length and SHA-256 of every file,
 *   and exits non-zero on any mismatch.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STUDIO_ROOT = path.resolve(__dirname, '..');
const DEFAULT_MANIFEST = path.join(__dirname, 'house-editor-model.manifest.json');

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function verifyFile(destPath, entry) {
  if (!fs.existsSync(destPath)) return { ok: false, reason: 'missing' };
  const stat = fs.statSync(destPath);
  if (stat.size !== entry.size) {
    return { ok: false, reason: `size mismatch (expected ${entry.size}, got ${stat.size})` };
  }
  const actual = sha256File(destPath);
  if (actual.toLowerCase() !== String(entry.sha256 || '').toLowerCase()) {
    return { ok: false, reason: `SHA-256 mismatch (expected ${entry.sha256}, got ${actual})` };
  }
  return { ok: true };
}

async function main() {
  const args = process.argv.slice(2);
  let manifestPath = DEFAULT_MANIFEST;
  let outRoot = path.join(STUDIO_ROOT, 'public', 'house-editor-model');

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--manifest' && args[i + 1]) {
      manifestPath = path.resolve(args[++i]);
    } else if (args[i] === '--out' && args[i + 1]) {
      outRoot = path.resolve(args[++i]);
    }
  }

  if (!fs.existsSync(manifestPath)) {
    console.error(`Manifest not found: ${manifestPath}`);
    process.exit(1);
  }

  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (!manifest.revision || !Array.isArray(manifest.files) || manifest.files.length === 0) {
    console.log('House-editor model manifest is empty; nothing to fetch.');
    process.exit(0);
  }

  const destDir = path.join(outRoot, manifest.revision);
  fs.mkdirSync(destDir, { recursive: true });

  const localSourceDir = process.env.HOUSE_EDITOR_MODEL_DIR
    ? path.resolve(process.env.HOUSE_EDITOR_MODEL_DIR)
    : null;

  for (const entry of manifest.files) {
    const rel = String(entry.path || '').replace(/^\/+/, '');
    if (!rel || rel.includes('..')) {
      console.error(`Unsafe file path in manifest: ${entry.path}`);
      process.exit(1);
    }

    const destPath = path.join(destDir, rel);
    fs.mkdirSync(path.dirname(destPath), { recursive: true });

    // Skip if already present and verified
    if (verifyFile(destPath, entry).ok) {
      continue;
    }

    if (localSourceDir) {
      const srcPath = path.join(localSourceDir, rel);
      if (!fs.existsSync(srcPath)) {
        console.error(`Missing file in HOUSE_EDITOR_MODEL_DIR: ${srcPath}`);
        process.exit(1);
      }
      fs.copyFileSync(srcPath, destPath);
    } else if (manifest.sourceUrl) {
      const base = manifest.sourceUrl.replace(/\/+$/, '');
      const url = `${base}/${encodeURIComponent(manifest.revision)}/${rel}`;
      const resp = await fetch(url);
      if (!resp.ok) {
        console.error(`Failed to fetch ${url} (HTTP ${resp.status})`);
        process.exit(1);
      }
      const buf = Buffer.from(await resp.arrayBuffer());
      if (buf.length !== entry.size) {
        console.error(`Size mismatch for ${rel}: expected ${entry.size}, got ${buf.length}`);
        process.exit(1);
      }
      const actualHash = sha256Buffer(buf);
      if (actualHash.toLowerCase() !== String(entry.sha256 || '').toLowerCase()) {
        console.error(`SHA-256 mismatch for ${rel}: expected ${entry.sha256}, got ${actualHash}`);
        process.exit(1);
      }
      fs.writeFileSync(destPath, buf);
    } else {
      console.error(
        `No HOUSE_EDITOR_MODEL_DIR set and manifest has no sourceUrl; cannot obtain ${rel}.`,
      );
      process.exit(1);
    }

    const check = verifyFile(destPath, entry);
    if (!check.ok) {
      try {
        fs.unlinkSync(destPath);
      } catch {
        // ignore cleanup errors
      }
      console.error(`Verification failed for ${rel}: ${check.reason}`);
      process.exit(1);
    }
  }

  console.log(
    `Verified ${manifest.files.length} house-editor model files for revision ${manifest.revision} in ${destDir}.`,
  );
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
