#!/usr/bin/env node
/**
 * Build studio/scripts/house-editor-model.manifest.json from a training kit output folder (Part 3.3).
 *
 * - Reads aris.json from the model folder, refuses a rehearsal model ("rehearsal": true), and checks all
 *   label lists against the known label sets before writing anything.
 * - Computes exact byte sizes and SHA-256 digests for all model/tokenizer files in the folder and (when present)
 *   the ONNX Runtime Web files in studio/node_modules/onnxruntime-web/dist.
 * - Always leaves every check switch in `checks` set to false.
 *
 * Usage:
 *   node studio/scripts/make-house-editor-manifest.mjs <model folder> --revision <name> [--out <manifest.json>] [--source-url <url>] [--no-ort]
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const studioDir = path.resolve(__dirname, '..');

const KNOWN_LABELS = {
  change: ['has', 'puts down', 'gives', 'hurt', 'healed', 'sits', 'stands', 'lies down', 'arrives', 'leaves', 'learns', 'tells'],
  kind: ['dialogue', 'action', 'thought', 'backstory', 'summary', 'description', 'other'],
  weather: ['no', 'yes'],
  verdict: ['cut', 'keep', 'not one'],
  when: ['now', 'earlier', 'only said'],
};

const ORT_FILENAMES = [
  'ort-wasm-simd-threaded.asyncify.wasm',
  'ort-wasm-simd-threaded.asyncify.mjs',
  'ort-wasm-simd-threaded.wasm',
  'ort-wasm-simd-threaded.mjs',
];

function parseArgs(argv) {
  let folder = '';
  let revision = '';
  let outPath = path.join(__dirname, 'house-editor-model.manifest.json');
  let sourceUrl = '';
  let includeOrt = true;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--revision' && argv[i + 1]) revision = argv[++i];
    else if (a === '--out' && argv[i + 1]) outPath = path.resolve(argv[++i]);
    else if (a === '--source-url' && argv[i + 1]) sourceUrl = argv[++i];
    else if (a === '--no-ort') includeOrt = false;
    else if (!a.startsWith('-') && !folder) folder = path.resolve(a);
  }
  return { folder, revision, outPath, sourceUrl, includeOrt };
}

function sha256Buffer(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

function sha256File(filePath) {
  return sha256Buffer(readFileSync(filePath));
}

function walkFiles(rootDir, baseDir = rootDir) {
  const out = [];
  for (const entry of readdirSync(rootDir, { withFileTypes: true })) {
    const full = path.join(rootDir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full, baseDir));
    else if (entry.isFile()) out.push(path.relative(baseDir, full).split(path.sep).join('/'));
  }
  return out.sort();
}

const KNOWN_SKILLS = new Set(['change', 'passage', 'filter', 'coref', 'speaker']);

function validateCard(card) {
  if (!card || typeof card !== 'object') {
    throw new Error('Invalid model card: aris.json must be a JSON object.');
  }
  if (card.rehearsal === true) {
    throw new Error('Refused rehearsal model: aris.json has "rehearsal": true.');
  }
  if (!Array.isArray(card.skills) || card.skills.length === 0) {
    throw new Error('Invalid model card: missing non-empty "skills" list in aris.json.');
  }
  for (const s of card.skills) {
    if (typeof s !== 'string' || !KNOWN_SKILLS.has(s)) {
      throw new Error(`Invalid model card: unknown skill "${String(s)}" in aris.json.`);
    }
  }
  if (typeof card.max_tokens !== 'number' || !Number.isInteger(card.max_tokens) || card.max_tokens < 8 || card.max_tokens > 512) {
    throw new Error(`Invalid model card: missing or impossible "max_tokens" (${String(card.max_tokens)}).`);
  }
  if (!('cut_line' in card) || (card.cut_line !== null && (typeof card.cut_line !== 'number' || !Number.isFinite(card.cut_line) || card.cut_line < 0 || card.cut_line > 1))) {
    throw new Error(`Invalid model card: missing or impossible "cut_line" (${String(card.cut_line)}).`);
  }
  const labels = card.labels;
  if (!labels || typeof labels !== 'object') {
    throw new Error('Invalid model card: missing "labels" object in aris.json.');
  }
  for (const [head, expected] of Object.entries(KNOWN_LABELS)) {
    const got = labels[head];
    if (!Array.isArray(got) || got.length !== expected.length) {
      throw new Error(`Invalid labels for "${head}": expected ${expected.length} known labels.`);
    }
    const seen = new Set();
    const expectedSet = new Set(expected);
    for (const label of got) {
      if (typeof label !== 'string' || !expectedSet.has(label) || seen.has(label)) {
        throw new Error(`Unknown or duplicate label "${String(label)}" in "${head}".`);
      }
      seen.add(label);
    }
  }
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.folder) {
    throw new Error('Usage: node studio/scripts/make-house-editor-manifest.mjs <model folder> --revision <name>');
  }
  if (!args.revision || !/^[a-zA-Z0-9._-]+$/.test(args.revision)) {
    throw new Error('Invalid or missing --revision <name> (use letters, digits, dot, underscore, hyphen).');
  }
  if (!existsSync(args.folder)) {
    throw new Error(`Model folder not found: ${args.folder}`);
  }

  const cardPath = path.join(args.folder, 'aris.json');
  const modelPath = path.join(args.folder, 'aris.onnx');
  if (!existsSync(cardPath)) throw new Error(`Missing model card: ${cardPath}`);
  if (!existsSync(modelPath)) throw new Error(`Missing ONNX model: ${modelPath}`);

  const card = JSON.parse(readFileSync(cardPath, 'utf8'));
  validateCard(card);

  const relFiles = walkFiles(args.folder);
  const files = relFiles.map((rel) => {
    const full = path.join(args.folder, rel);
    return { path: rel, size: statSync(full).size, sha256: sha256File(full) };
  });

  const ortFiles = [];
  if (args.includeOrt) {
    const ortDir = path.join(studioDir, 'node_modules', 'onnxruntime-web', 'dist');
    for (const name of ORT_FILENAMES) {
      const full = path.join(ortDir, name);
      if (existsSync(full)) {
        ortFiles.push({ path: `ort/${name}`, size: statSync(full).size, sha256: sha256File(full) });
      }
    }
  }

  const manifest = {
    schemaVersion: 1,
    revision: args.revision,
    license: typeof card.license === 'string' ? card.license : 'Apache-2.0',
    credit: typeof card.credit === 'string' ? card.credit : '',
    basePath: `/studio/house-editor-model/${args.revision}/`,
    cacheKey: `beuk-house-editor-model-${args.revision}`,
    modelFile: 'aris.onnx',
    cardFile: 'aris.json',
    sourceUrl: args.sourceUrl,
    onnxruntimeWebVersion: '1.31.1',
    skills: card.skills,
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
    files,
    ortFiles,
  };

  writeFileSync(args.outPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  console.log(`Wrote manifest ${args.outPath} (${files.length} model files, ${ortFiles.length} ORT files, all checks false).`);
}

try {
  main();
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}
