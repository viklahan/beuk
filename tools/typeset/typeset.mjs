#!/usr/bin/env node
/* npm run typeset — write what the typesetting engine (src/typeset/) generates:

     deploy/renderer/typeset.page.js      the engine and its DOM adapter as one script, for the renderer's isolated world
     deploy/renderer/hyphenation/*.json   the hyphenation patterns, from the hyph-utf8 files in vendor/hyphenation, and
                                          index.json: which file a language tag takes
     client/assets/typeset/frame.js       the same engine for the studio's previews: what runs in their hidden frame
                                          (studio/src/typesetting/frame.ts); both studios load it
     client/assets/typeset/host.js        and what speaks to that frame (host.ts)
     client/assets/typeset/hyphenation/   the renderer's pattern files again, small: a browser downloads its book's

     node tools/typeset/typeset.mjs            rewrite every stale file
     node tools/typeset/typeset.mjs --check    exit 1 if one is stale (writes nothing)

   The renderer's Docker build context is deploy/renderer alone, so the engine must stand there as files of its own;
   they are generated, never edited by hand, and tests/typeset-generated.test.ts fails while one is stale. A new
   language: put its hyph-*.tex in vendor/hyphenation and add a line to LANGS. Its licence notice goes into the
   generated file with it. Only files whose licence lets Beuk pass them on: of hyph-utf8's, Czech, Serbian and
   Indonesian are GPL and Romanian states no licence (looked up December 2026), so they are not here. Serbian is
   divided by the Croatian patterns; the others are set without dividing words. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
/** tex: the hyph-utf8 file; tags: the language tags it serves; from: the file that holds its patterns, when it only adds words to them. */
export const LANGS = [
  { tex: 'en-us', tags: ['en', 'en-us'] },
  { tex: 'en-gb', tags: ['en-gb', 'en-au', 'en-nz', 'en-ie', 'en-in', 'en-za'] },
  { tex: 'es', tags: ['es'] }, { tex: 'fr', tags: ['fr'] }, { tex: 'it', tags: ['it'] }, { tex: 'pt', tags: ['pt'] },
  { tex: 'de-1996', tags: ['de'], capitals: true },
  { tex: 'nl', tags: ['nl'] }, { tex: 'pl', tags: ['pl'] }, { tex: 'sv', tags: ['sv'] }, { tex: 'da', tags: ['da'] },
  { tex: 'nb', from: 'no', tags: ['nb', 'no', 'nn'] },
  { tex: 'fi', tags: ['fi'] }, { tex: 'hu', tags: ['hu'] }, { tex: 'tr', tags: ['tr'] },
  { tex: 'el-monoton', tags: ['el'] }, { tex: 'ru', tags: ['ru'] }, { tex: 'uk', tags: ['uk'] }, { tex: 'bg', tags: ['bg'] },
  { tex: 'hr', tags: ['hr', 'sr'], serbian: true },
];

/** One hyph-utf8 file as data: its notice, its patterns, its exceptions. `base`: the file it takes its patterns from. */
export function patternData(lang, tex, base = null) {
  const main = base ?? tex, tag = lang.from ?? lang.tex;
  const head = main.slice(0, main.search(/^\\patterns/m));
  const top = (key) => { const m = new RegExp('^% ' + key + ':(.*\\n(?:%(?:  .*)?\\n)*)', 'm').exec(head); if (!m) throw new Error(`typeset: hyph-${tag}.tex states no ${key}`); return m[1].replace(/^%( {4})?/gm, '').trim(); };
  const licence = top('licence');
  if (/^\s*-?\s*(text|name): \[?None/m.test(licence) || (/\bGPL\b/.test(licence) && !/\b(MIT|MPL|LPPL|BSD)\b/.test(licence))) throw new Error(`typeset: hyph-${tag}.tex is not licensed for this use`);
  const mins = /typesetting:\s*\n%\s*left:\s*(\d+)\s*\n%\s*right:\s*(\d+)/.exec(head);
  if (!mins) throw new Error(`typeset: hyph-${tag}.tex states no hyphenmins`);
  const list = (text, cmd) => [...text.replace(/%.*$/gm, '').matchAll(new RegExp('\\\\' + cmd + '\\s*\\{([^}]*)\\}', 'g'))].flatMap((m) => m[1].split(/\s+/).filter(Boolean));
  const patterns = list(main, 'patterns');
  if (patterns.length < 50) throw new Error(`typeset: hyph-${tag}.tex holds no patterns`);
  return {
    source: `vendor/hyphenation/hyph-${tag}.tex (hyph-utf8), made into data by npm run typeset; the patterns are unchanged`,
    title: top('title'), copyright: top('copyright'), licence,
    left: Number(mins[1]), right: Number(mins[2]),
    ...(lang.capitals ? { capitals: true } : {}), ...(lang.serbian ? { serbian: true } : {}),
    patterns: patterns.join(' '),
    exceptions: [...list(main, 'hyphenation'), ...(base ? list(tex, 'hyphenation') : [])].join(' '),
  };
}

/** The engine as one classic script that leaves its functions on globalThis.beukTypeset. */
export async function pageScript() {
  const r = await build({
    entryPoints: [path.join(REPO, 'src/typeset/dom/adapter.ts')],
    bundle: true, write: false, format: 'iife', globalName: 'beukTypeset', platform: 'browser', target: 'es2022',
    charset: 'utf8', legalComments: 'inline', logLevel: 'silent', absWorkingDir: REPO, tsconfigRaw: '{}',
  });
  return '// Generated from src/typeset/ by `npm run typeset`; never edit here.\n' + r.outputFiles[0].text;
}

/** A script of the studio's previews (studio/src/typesetting), minified: a browser downloads it. */
async function studioScript(entry, globalName) {
  const r = await build({
    entryPoints: [path.join(REPO, 'studio/src/typesetting', entry)],
    bundle: true, write: false, format: 'iife', ...(globalName ? { globalName } : {}), platform: 'browser', target: 'es2022', minify: true,
    charset: 'utf8', legalComments: 'inline', logLevel: 'silent', absWorkingDir: REPO, tsconfigRaw: '{}',
  });
  return '// Generated from studio/src/typesetting/' + entry + ' and src/typeset/ by `npm run typeset`; never edit here.\n' + r.outputFiles[0].text;
}
export const STUDIO_SCRIPTS = [['frame.ts', 'frame.js', ''], ['host.ts', 'host.js', 'beukTypesetHost']];

export const PATTERNS_DIR = path.join(REPO, 'deploy/renderer/hyphenation');
export const STUDIO_PATTERNS_DIR = path.join(REPO, 'client/assets/typeset/hyphenation');
export const PAGE_PATH = path.join(REPO, 'deploy/renderer/typeset.page.js');

/** Every generated file: [path, its text now]. */
export async function generate(write = false) {
  const out = [];
  const put = (file, text) => {
    const had = existsSync(file) ? readFileSync(file, 'utf8') : null;
    out.push({ file: path.relative(REPO, file), stale: had !== text });
    if (write && had !== text) { mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file, text); }
  };
  const tex = (l) => readFileSync(path.join(REPO, 'vendor/hyphenation', `hyph-${l}.tex`), 'utf8');
  const index = {};
  for (const l of LANGS) {
    const data = patternData(l, tex(l.tex), l.from ? tex(l.from) : null);
    put(path.join(PATTERNS_DIR, l.tex + '.json'), JSON.stringify(data, null, 1) + '\n');
    put(path.join(STUDIO_PATTERNS_DIR, l.tex + '.json'), JSON.stringify(data) + '\n');
    for (const t of l.tags) index[t] = l.tex;
  }
  put(path.join(PATTERNS_DIR, 'index.json'), JSON.stringify(index, null, 1) + '\n');
  put(path.join(STUDIO_PATTERNS_DIR, 'index.json'), JSON.stringify(index) + '\n');
  put(PAGE_PATH, await pageScript());
  for (const [entry, file, name] of STUDIO_SCRIPTS) put(path.join(REPO, 'client/assets/typeset', file), await studioScript(entry, name));
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check');
  const files = await generate(!check);
  const stale = files.filter((f) => f.stale).map((f) => f.file);
  if (!stale.length) console.log('typeset: up to date');
  else if (check) { console.error('typeset: stale, run `npm run typeset`: ' + stale.join(', ')); process.exit(1); }
  else console.log('typeset: wrote ' + stale.join(', '));
}
