#!/usr/bin/env node
/* npm run typeset — write what the typesetting engine (src/typeset/) generates:

     src/typeset/patterns/<lang>.ts    the hyphenation patterns, from the hyph-utf8 files in vendor/hyphenation
     deploy/renderer/typeset.page.js   the engine and its DOM adapter as one script, for the renderer's isolated world
     client/assets/typeset/frame.js    the same engine for the studio's previews: what runs in their hidden frame
                                       (studio/src/typesetting/frame.ts); both studios load it
     client/assets/typeset/host.js     and what speaks to that frame (host.ts), for 1.0's page; 2.0 imports it

     node tools/typeset/typeset.mjs            rewrite every stale file
     node tools/typeset/typeset.mjs --check    exit 1 if one is stale (writes nothing)

   The renderer's Docker build context is deploy/renderer alone, so the engine must stand there as a file of its own;
   it is generated, never edited by hand, and tests/typeset-generated.test.ts fails while it is stale. A new language:
   put its hyph-*.tex (with its licence notice, which is carried into the generated files) in vendor/hyphenation, add it
   to LANGS here and to LANGUAGES in src/typeset/hyphenate.ts. */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const LANGS = [
  { tag: 'en-us', name: 'EN_US' },
  { tag: 'en-gb', name: 'EN_GB' },
];

/** One hyph-utf8 file as a TypeScript module: its notice, its patterns, its exceptions. */
export function patternModule(tag, name, tex) {
  const head = tex.split(/^% =+\s*$/m)[0];
  const field = (re, what) => { const m = re.exec(head); if (!m) throw new Error(`typeset: hyph-${tag}.tex states no ${what}`); return m[1]; };
  const licence = field(/^% licence:\n((?:%  .*\n)+)/m, 'licence').replace(/^% {0,4}/gm, '').trim();
  const left = field(/typesetting:\s*\n%\s*left:\s*(\d+)/, 'left hyphenmin'), right = field(/typesetting:\s*\n%.*\n%\s*right:\s*(\d+)/, 'right hyphenmin');
  const list = (cmd) => {
    const m = new RegExp('^\\\\' + cmd + '\\{([^}]*)\\}', 'm').exec(tex);
    return m ? m[1].replace(/%.*$/gm, '').split(/\s+/).filter(Boolean) : [];
  };
  const patterns = list('patterns');
  if (patterns.length < 100) throw new Error(`typeset: hyph-${tag}.tex holds no patterns`);
  return `/*! ${field(/^% title: (.*)$/m, 'title')}. ${field(/^% copyright: (.*)$/m, 'copyright')}.
${licence.replace(/\*\//g, '* /')}
*/
/* Generated from vendor/hyphenation/hyph-${tag}.tex by \`npm run typeset\`; never edit here. */
export const ${name} = {
  left: ${left}, right: ${right},
  patterns: ${JSON.stringify(patterns.join(' '))},
  exceptions: ${JSON.stringify(list('hyphenation').join(' '))},
};
`;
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

export const patternPath = (tag) => path.join(REPO, 'src/typeset/patterns', tag + '.ts');
export const PAGE_PATH = path.join(REPO, 'deploy/renderer/typeset.page.js');

/** Every generated file: [path, its text now]. The patterns first: the script is bundled from them. */
export async function generate(write = false) {
  const out = [];
  const put = (file, text) => {
    const had = existsSync(file) ? readFileSync(file, 'utf8') : null;
    out.push({ file: path.relative(REPO, file), stale: had !== text });
    if (write && had !== text) writeFileSync(file, text);
  };
  for (const l of LANGS) put(patternPath(l.tag), patternModule(l.tag, l.name, readFileSync(path.join(REPO, 'vendor/hyphenation', `hyph-${l.tag}.tex`), 'utf8')));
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
