#!/usr/bin/env node
/* npm run strings — regenerate the interface-string blocks of
   client/index.html from src/i18n/strings/*.json (docs/strings.md).

     node tools/strings/strings.mjs            write index.html if it is stale
     node tools/strings/strings.mjs --check    exit 1 if index.html is stale (writes nothing)
     node tools/strings/strings.mjs --extract  the one-time migration: write the JSON
                                               sources from today's index.html
                                               (refuses to overwrite existing sources)
   The HTML is read and written as UTF-8 bytes, untouched outside the
   string literals (and the frames of the feature blocks). */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extract, generate } from './model.mjs';
import { stringify } from './json.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const HTML_PATH = path.join(REPO, 'client', 'index.html');
export const SOURCES_DIR = path.join(REPO, 'src', 'i18n', 'strings');

export function readSources(dir = SOURCES_DIR) {
  return readdirSync(dir).filter((n) => n.endsWith('.json')).sort().map((n) => {
    const f = JSON.parse(readFileSync(path.join(dir, n), 'utf8'));
    if (f.feature !== n.slice(0, -5)) throw new Error(`strings: ${n} says "feature": ${JSON.stringify(f.feature)}; it must match the file name`);
    return f;
  });
}

export function regenerate(html = readFileSync(HTML_PATH, 'utf8'), sources = readSources()) {
  return generate(html, sources);
}

function main(argv) {
  const html = readFileSync(HTML_PATH, 'utf8');
  if (argv.includes('--extract')) {
    if (existsSync(SOURCES_DIR) && readdirSync(SOURCES_DIR).some((n) => n.endsWith('.json')) && !argv.includes('--force')) {
      console.error(`strings: ${path.relative(REPO, SOURCES_DIR)} already holds sources; --extract is the one-time migration (add --force to overwrite)`);
      return 1;
    }
    const files = extract(html);
    mkdirSync(SOURCES_DIR, { recursive: true });
    for (const f of files.values()) writeFileSync(path.join(SOURCES_DIR, f.feature + '.json'), stringify(f));
    console.log(`strings: extracted ${files.size} source files into ${path.relative(REPO, SOURCES_DIR)}`);
    return 0;
  }
  const out = regenerate(html);
  if (out === html) { console.log('strings: client/index.html is up to date'); return 0; }
  if (argv.includes('--check')) {
    console.error('strings: client/index.html is stale — run `npm run strings` and commit the result');
    return 1;
  }
  writeFileSync(HTML_PATH, out);
  console.log('strings: client/index.html regenerated');
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
