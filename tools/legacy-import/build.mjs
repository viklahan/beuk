#!/usr/bin/env node
/* npm run legacy — write what the studio's page needs to read a book typed in a legacy Indian font:

     client/assets/legacyrescue.js   the converter (src/legacy), the import's side of it (src/legacy-import) and the
                                     final check (src/legacy-check) as one worker script
     client/assets/legacy/           the converter's data, byte for byte as in src/legacy/data
     client/old-fonts/sample.js      the sample of /old-fonts, as the converter reads tools/legacy-import/sample.json now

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

/** The first pages of the sample as the worker would hand them to the page. */
export async function sampleScript() {
  const r = await build({
    stdin: { resolveDir: REPO, loader: 'ts', contents: 'export { rescueFile } from "./src/legacy-import/index.ts"; export { ShapeReader } from "./src/legacy/shape.ts"; export { LanguageModel } from "./src/legacy/language.ts";' },
    bundle: true, write: false, format: 'esm', platform: 'node', target: 'es2022', logLevel: 'silent', absWorkingDir: REPO, tsconfigRaw: '{}',
  });
  const { rescueFile, ShapeReader, LanguageModel } = await import('data:text/javascript;base64,' + Buffer.from(r.outputFiles[0].contents).toString('base64'));
  const src = JSON.parse(readFileSync(path.join(REPO, 'tools/legacy-import/sample.json'), 'utf8')), data = (f) => new Uint8Array(readFileSync(path.join(REPO, 'src/legacy/data', f)));
  const font = { id: 's', name: 'sample', shapes: new Map(), said: new Map() };
  for (const [code, advance, contours] of src.glyphs) { font.shapes.set(code, { advance: advance / 1000, contours: contours.map((c) => Float64Array.from(c, (v) => v / 1000)) }); font.said.set(code, String.fromCharCode(code)); }
  const paragraphs = src.paragraphs.map((p) => p.map((g) => g ? { font: 's', code: g[0], x: g[1], y: g[2], size: g[3], page: g[4] } : { font: 's', code: -1 }));
  const pages = Math.max(...src.paragraphs.flat().map((g) => g ? g[4] : 0));
  const result = await rescueFile('pdf', new Uint8Array(), 1, {
    reader: new ShapeReader(data('shapes.net')), models: ['hi', 'mr'].map((l) => new LanguageModel(l, data(l + '.lm'))), pens: async () => [],
    readPdf: async () => ({ kind: 'pdf', fonts: new Map([['s', font]]), notes: [], paragraphs }),
    show: { pages: SAMPLE_PAGES, words: 3000 }, views: new Map(Array.from({ length: pages }, (_, i) => [i + 1, [0, 0, ...src.size]])),
  });
  if (result.state !== 'read') throw new Error('the sample was not read: ' + JSON.stringify(result));
  return Buffer.from('/* Generated from tools/legacy-import/sample.json by `npm run legacy`; never edit here. Text CC BY-SA 4.0, Marathi Wikisource; letter shapes SIL Open Font License 1.1 (Tiro Devanagari Marathi). */\nexport default ' + JSON.stringify(result) + ';\n');
}
const SAMPLE_PAGES = 2;

export async function generate(write = false) {
  const out = [];
  const put = (file, body) => {
    const at = path.join(REPO, file), stale = !existsSync(at) || !readFileSync(at).equals(body);
    out.push({ file, stale });
    if (write && stale) { mkdirSync(path.dirname(at), { recursive: true }); writeFileSync(at, body); }
  };
  for (const f of DATA) put('client/assets/legacy/' + f, readFileSync(path.join(REPO, 'src/legacy/data', f)));
  put('client/assets/legacyrescue.js', await workerScript());
  put('client/old-fonts/sample.js', await sampleScript());
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check');
  const stale = (await generate(!check)).filter((f) => f.stale).map((f) => f.file);
  if (!stale.length) console.log('legacy: up to date');
  else if (check) { console.error('legacy: stale, run `npm run legacy`: ' + stale.join(', ')); process.exit(1); }
  else console.log('legacy: wrote ' + stale.join(', '));
}
