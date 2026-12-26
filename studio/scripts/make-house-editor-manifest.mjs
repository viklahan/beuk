#!/usr/bin/env node
/**
 * Part 3.3: Builds `studio/scripts/house-editor-model.manifest.json` from a training kit's
 * exported `model/` folder.
 *
 * Usage:
 *   node studio/scripts/make-house-editor-manifest.mjs <model folder> --revision <name> [--out <manifest.json>] [--source-url <url>]
 *
 * - Refuses any rehearsal model (`"rehearsal": true` in `aris.json`).
 * - Leaves every check in `checks` set to `false` until V passes them.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_OUT = path.join(__dirname, 'house-editor-model.manifest.json');

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function classifyRole(relPath) {
  const lower = relPath.toLowerCase();
  if (lower.endsWith('.onnx')) return 'model';
  if (lower === 'aris.json') return 'card';
  if (lower === 'tokenizer.json') return 'tokenizer';
  if (lower === 'tokenizer_config.json') return 'tokenizerConfig';
  return 'asset';
}

function walkFiles(dir, base = dir) {
  const results = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      results.push(...walkFiles(full, base));
    } else if (ent.isFile()) {
      const rel = path.relative(base, full).replace(/\\/g, '/');
      // Never include the unquantized full float32 export in the browser manifest
      if (rel === 'aris-full.onnx' || rel === 'aris-half.onnx') continue;
      results.push({ full, rel });
    }
  }
  return results.sort((a, b) => a.rel.localeCompare(b.rel));
}

function main() {
  const args = process.argv.slice(2);
  let modelFolder = null;
  let revision = null;
  let outPath = DEFAULT_OUT;
  let sourceUrl = undefined;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--revision' && args[i + 1]) {
      revision = args[++i];
    } else if (args[i] === '--out' && args[i + 1]) {
      outPath = path.resolve(args[++i]);
    } else if (args[i] === '--source-url' && args[i + 1]) {
      sourceUrl = args[++i];
    } else if (!args[i].startsWith('--') && !modelFolder) {
      modelFolder = path.resolve(args[i]);
    }
  }

  if (!modelFolder || !revision) {
    console.error(
      'Usage: node studio/scripts/make-house-editor-manifest.mjs <model folder> --revision <name>',
    );
    process.exit(1);
  }

  if (!fs.existsSync(modelFolder) || !fs.statSync(modelFolder).isDirectory()) {
    console.error(`Model folder does not exist: ${modelFolder}`);
    process.exit(1);
  }

  const cardPath = path.join(modelFolder, 'aris.json');
  if (!fs.existsSync(cardPath)) {
    console.error(`Missing model card aris.json in ${modelFolder}`);
    process.exit(1);
  }

  const card = JSON.parse(fs.readFileSync(cardPath, 'utf8'));
  if (card.rehearsal === true) {
    console.error(
      'Refused: aris.json has "rehearsal": true. Rehearsal models must never be added to the manifest.',
    );
    process.exit(1);
  }

  const allFiles = walkFiles(modelFolder);
  const hasOnnx = allFiles.some((f) => f.rel.endsWith('.onnx'));
  if (!hasOnnx) {
    console.error(`No .onnx model file found in ${modelFolder}`);
    process.exit(1);
  }

  const entries = allFiles.map(({ full, rel }) => {
    const stat = fs.statSync(full);
    return {
      path: rel,
      role: classifyRole(rel),
      size: stat.size,
      sha256: sha256File(full),
    };
  });

  const manifest = {
    revision,
    licence: 'Apache-2.0 (base weights); CC BY 4.0 (LitBank training data)',
    credit: typeof card.credit === 'string' ? card.credit : '',
    basePath: '/studio/house-editor-model',
    cacheKey: 'beuk-house-editor-model',
    ...(sourceUrl ? { sourceUrl } : {}),
    files: entries,
    checks: {
      object: false,
      injury: false,
      position: false,
      secret: false,
      voice: false,
      pacing: false,
      opening: false,
      filter: false,
    },
  };

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  console.log(
    `Wrote manifest for revision ${revision} (${entries.length} files, all checks off) -> ${outPath}`,
  );
}

main();
