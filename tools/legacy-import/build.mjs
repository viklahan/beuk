#!/usr/bin/env node
/* npm run legacy — write what the studio's page needs to read a book typed in a legacy Indian font:

     client/assets/legacyrescue.js   the converter (src/legacy), the import's side of it (src/legacy-import) and the
                                     final check (src/legacy-check) as one worker script
     client/assets/legacy/           the converter's data, byte for byte as in src/legacy/data

     node tools/legacy-import/build.mjs            rewrite every stale file
     node tools/legacy-import/build.mjs --check    exit 1 if one is stale (writes nothing)

   The page starts the worker only for a file that looks like such a book, and only the worker fetches the data. The
   fonts in client/assets/legacy/ (the check's own, SIL OFL) are kept there by hand. tests/legacy-import.test.ts fails
   while a generated file is stale. A browser that has met such a book keeps these files in the page's service-worker
   cache: when one changes, move BEUK_CACHE on in client/assets/sw.js, as for any other asset. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const DATA = ['shapes.net', 'hi.lm', 'mr.lm'];

export async function workerScript() {
  const r = await build({
    entryPoints: [path.join(REPO, 'src/legacy-import/worker.ts')],
    bundle: true, write: false, format: 'iife', platform: 'browser', target: 'es2022',
    charset: 'utf8', legalComments: 'inline', logLevel: 'silent', absWorkingDir: REPO, tsconfigRaw: '{}', minifyWhitespace: true, minifySyntax: true,
  });
  return Buffer.from('/* Generated from src/legacy, src/legacy-import and src/legacy-check by `npm run legacy`; never edit here. */\n/* Its tables of font codes:\n\n' + readFileSync(path.join(REPO, 'src/legacy/LICENSE-tables.txt'), 'utf8').trim() + '\n*/\n' + r.outputFiles[0].text);
}

export async function generate(write = false) {
  const out = [];
  const put = (file, body) => {
    const at = path.join(REPO, file), stale = !existsSync(at) || !readFileSync(at).equals(body);
    out.push({ file, stale });
    if (write && stale) { mkdirSync(path.dirname(at), { recursive: true }); writeFileSync(at, body); }
  };
  for (const f of DATA) put('client/assets/legacy/' + f, readFileSync(path.join(REPO, 'src/legacy/data', f)));
  put('client/assets/legacyrescue.js', await workerScript());
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check');
  const stale = (await generate(!check)).filter((f) => f.stale).map((f) => f.file);
  if (!stale.length) console.log('legacy: up to date');
  else if (check) { console.error('legacy: stale, run `npm run legacy`: ' + stale.join(', ')); process.exit(1); }
  else console.log('legacy: wrote ' + stale.join(', '));
}
