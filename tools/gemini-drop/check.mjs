#!/usr/bin/env node
/* Gemini drop check — the first pass over a drop built by Gemini in Google AI Studio.
   (BEUK:gemini-drop) A drop arrives as a whole copy of the repository, built on whatever main was when it was
   copied. This finds that base commit, sorts every change the drop made against it, and lists what an
   integration must never take or must look at first. It reads; it never changes the repository's branches,
   index or working tree (the drop's files are hashed into the object store under a throwaway index).

   usage: node tools/gemini-drop/check.mjs <drop-folder> [--main origin/main] [--since-days 30] [--out report.md]

   OBSERVED findings are facts read from git and the files. LEADs are pattern matches: a person checks each. */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/* Never taken from a drop: the server, its auth and data, the deploy, the package manifests. AI Studio
   rewrites these so its preview runs (an in-process database, Express serving the site, a session cookie made
   SameSite=None); none of it belongs on Beuk's server. */
const OFF_LIMITS = [
  /^src\/(app|auth|config|db|index|migrate)\.ts$/, /^src\/routes\//, /^migrations\//, /^deploy\//, /(^|\/)Dockerfile$/,
  /^docker-compose\.yml$/, /^Caddyfile$/, /^(studio\/)?package(-lock)?\.json$/, /^\.github\//, /^\.env/,
];
/* AI Studio's own files: never part of Beuk. */
const AI_STUDIO = [/^\.aistudio\//, /^metadata\.json$/, /^bun\.lock$/, /^public\//, /^data\//];
/* Generated output a drop may carry; not source. */
const GENERATED = [/^tools\/sim\/out\//, /(^|\/)node_modules\//, /(^|\/)dist\//];

const TEST_FILE = /(^|\/)(tests?|__tests__)\/|\.test\.[cm]?[jt]sx?$/;
const SECURITY = /SameSite=None|secure:\s*false|dangerouslySetInnerHTML|\beval\(|new Function\(|Access-Control-Allow-Origin/;

const matchAny = (list, p) => list.some((re) => re.test(p));

function gitIn(repo, args, opts = {}) {
  return execFileSync('git', args, { cwd: repo, encoding: 'utf8', maxBuffer: 1 << 30, ...opts });
}

/* The drop folder as a tree object, hashed under a throwaway index; .gitignore in the drop applies. */
function dropTree(repo, drop) {
  const dir = mkdtempSync(path.join(tmpdir(), 'gemini-drop-index-'));
  try {
    const env = { ...process.env, GIT_INDEX_FILE: path.join(dir, 'index') };
    gitIn(repo, ['--work-tree', drop, 'add', '-A', '--', '.', ':(exclude,glob)**/node_modules/**', ':(exclude).git'], { env });
    return gitIn(repo, ['write-tree'], { env }).trim();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const blob = (repo, ref, p) => {
  try { return gitIn(repo, ['rev-parse', '--verify', '-q', `${ref}:${p}`], { stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null; } catch { return null; }
};
const show = (repo, ref, p) => {
  try { return gitIn(repo, ['show', `${ref}:${p}`], { stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return null; }
};
const ignored = (p) => matchAny(AI_STUDIO, p) || matchAny(GENERATED, p);

/* The base: the main commit (first-parent, within the window) the drop differs from least, AI Studio's own
   files and generated output not counted. */
function findBase(repo, tree, main, sinceDays) {
  const commits = gitIn(repo, ['rev-list', '--first-parent', `--since=${sinceDays} days ago`, main]).split('\n').filter(Boolean);
  if (!commits.length) commits.push(gitIn(repo, ['rev-parse', main]).trim());
  let best = null;
  for (const c of commits) {
    const n = gitIn(repo, ['diff', '--name-only', '--no-renames', c, tree]).split('\n').filter((p) => p && !ignored(p)).length;
    if (!best || n < best.n) best = { c, n };
  }
  return best.c;
}

function flatStrings(text) {
  const out = new Map();
  if (!text) return out;
  let d;
  try { d = JSON.parse(text); } catch { return out; }
  const st = d && typeof d.strings === 'object' ? d.strings : {};
  for (const [lang, tab] of Object.entries(st)) {
    if (tab && typeof tab === 'object') for (const [k, v] of Object.entries(tab)) out.set(`${lang}\u0000${k}`, v);
  }
  return out;
}

function depsOf(text) {
  try { const j = JSON.parse(text || '{}'); return { ...(j.dependencies || {}), ...(j.devDependencies || {}) }; } catch { return {}; }
}

/* Added lines of one file, base → drop. */
function addedLines(repo, base, tree, p) {
  const diff = gitIn(repo, ['diff', '--no-color', '-U0', base, tree, '--', p]);
  return diff.split('\n').filter((l) => l.startsWith('+') && !l.startsWith('+++')).map((l) => l.slice(1));
}

export async function checkDrop({ repo, drop, main = 'origin/main', sinceDays = 30 }) {
  const tree = dropTree(repo, drop);
  const mainSha = gitIn(repo, ['rev-parse', main]).trim();
  const base = findBase(repo, tree, mainSha, sinceDays);
  const changed = gitIn(repo, ['diff', '--name-status', '--no-renames', base, tree]).split('\n').filter(Boolean)
    .map((l) => { const [st, p] = l.split('\t'); return { status: st, path: p }; })
    .filter((x) => !matchAny(GENERATED, x.path));

  const files = [];
  const emptyTests = [];
  const deps = [];
  /* added = against the base; newToMain = of those, the ones main still lacks (a drop often carries main's later
     strings too, as older copies of files main has since taken in). */
  const strings = { added: 0, newToMain: 0, changed: [], removed: [] };
  const leads = { syntax: [], security: [] };

  for (const { status, path: p } of changed) {
    const atBase = blob(repo, base, p), atMain = blob(repo, mainSha, p), inDrop = blob(repo, tree, p);
    let cls;
    if (matchAny(AI_STUDIO, p)) cls = 'ai-studio';
    else if (matchAny(OFF_LIMITS, p)) cls = 'off-limits';
    else if (inDrop && inDrop === atMain) cls = 'on-main';
    else if (atBase !== atMain) cls = 'main-newer';
    else cls = status === 'D' ? 'deleted' : status === 'A' ? 'new' : 'changed';
    files.push({ path: p, status, cls });

    if (status !== 'D' && TEST_FILE.test(p) && /\.[cm]?[jt]sx?$/.test(p)) {
      const body = show(repo, tree, p) || '';
      if (!/\b(expect|assert)\b|\b(it|test)\s*\(/.test(body)) emptyTests.push(p);
    }
    if (/^src\/i18n\/strings\/.+\.json$/.test(p)) {
      const b = flatStrings(show(repo, base, p)), d = flatStrings(show(repo, tree, p)), m = flatStrings(show(repo, mainSha, p));
      for (const [k, v] of d) {
        if (!b.has(k)) { strings.added++; if (!m.has(k)) strings.newToMain++; }
        else if (b.get(k) !== v) { const [lang, key] = k.split('\u0000'); strings.changed.push({ file: p, lang, key, from: b.get(k), to: v }); }
      }
      for (const k of b.keys()) if (!d.has(k)) { const [lang, key] = k.split('\u0000'); strings.removed.push({ file: p, lang, key }); }
    }
    if (/(^|\/)package\.json$/.test(p)) {
      const b = depsOf(show(repo, base, p)), d = depsOf(show(repo, tree, p));
      for (const [name, v] of Object.entries(d)) if (b[name] !== v) deps.push({ file: p, name, from: b[name] ?? null, to: v });
    }
    if (status !== 'D' && /\.(m?[jt]sx?|html|css)$/.test(p)) {
      const lines = addedLines(repo, base, tree, p);
      for (const l of lines) if (SECURITY.test(l)) leads.security.push({ path: p, text: l.trim().slice(0, 160) });
      if (!matchAny(OFF_LIMITS, p) && !TEST_FILE.test(p)) {
        const mainText = show(repo, mainSha, p) || '';
        for (const l of lines) {
          for (const m of l.matchAll(/\\?\{([a-z]{2,10}):/g)) {
            const token = m[1];
            if (!mainText.includes(`{${token}:`) && !leads.syntax.some((s) => s.token === token)) leads.syntax.push({ token, path: p, text: l.trim().slice(0, 160) });
          }
        }
      }
    }
  }

  const closure = await serverClosures(repo, tree, mainSha);
  return { base, main: mainSha, tree, files, emptyTests, strings, deps, closure, leads };
}

/* The server builds EPUBs and cover wraps by lifting the studio's own code out of client/index.html, by the
   names in EPUB_CLOSURE / WRAP_CLOSURE; a function the build reaches that its list does not name breaks every
   export that reaches it (drop 1: normalizeSceneCards, named only in the studio's own list). This walks the
   drop's page from the server's roots with the server's own walker (src/book/studio/closure.ts reachableFrom),
   as tests/book-epub-closure.test.ts does, and names what the drop's lists miss. Needs tsx to load that
   TypeScript; without it the check says so instead of passing. */
const SURFACES = [
  { key: 'epub', module: '../../src/book/epub/closure.ts', file: 'src/book/epub/closure.ts', list: 'EPUB_CLOSURE', roots: 'EPUB_ROOTS', supplied: 'EPUB_SUPPLIED' },
  { key: 'wrap', module: '../../src/book/wrap/closure.ts', file: 'src/book/wrap/closure.ts', list: 'WRAP_CLOSURE', roots: 'WRAP_ROOTS', supplied: 'WRAP_SUPPLIED' },
];

function listNames(text, constName) {
  // anchored on the declaration: the name also appears in the file's comments, before other lists
  const m = new RegExp(`export const ${constName}\\b[^=\\n]*=\\s*\\[([\\s\\S]*?)\\n?\\];`).exec(text || '');
  return m ? new Set([...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1])) : null;
}

async function serverClosures(repo, tree, mainSha) {
  const html = show(repo, tree, 'client/index.html');
  if (!html) return { ran: false, reason: 'the drop has no client/index.html' };
  let reachableFrom;
  const mods = {};
  try {
    ({ reachableFrom } = await import(new URL('../../src/book/studio/closure.ts', import.meta.url).href));
    for (const s of SURFACES) mods[s.key] = await import(new URL(s.module, import.meta.url).href);
  } catch (e) {
    return { ran: false, reason: `the server's closure code did not load (run with node --import tsx): ${String(e.message || e).split('\n')[0]}` };
  }
  const out = { ran: true };
  try {
    for (const s of SURFACES) {
      const onMain = listNames(show(repo, mainSha, s.file), s.list) || new Set();
      const named = listNames(show(repo, tree, s.file), s.list) || onMain;
      if (!named.size && !onMain.size) return { ran: false, reason: `${s.file} ${s.list}: no list found in the drop or on main` };
      const unnamed = reachableFrom(html, mods[s.key][s.roots], mods[s.key][s.supplied]).filter((n) => !named.has(n));
      // a name main's list already carries is a stale copy in the drop (main's list wins), not a gap
      out[s.key] = { missing: unnamed.filter((n) => !onMain.has(n)), namedOnMain: unnamed.filter((n) => onMain.has(n)) };
    }
  } catch (e) {
    return { ran: false, reason: `the walk failed on the drop's page: ${String(e.message || e).split('\n')[0]}` };
  }
  return out;
}

const CLASS_TEXT = {
  'off-limits': 'never take: server, auth, data, deploy or package manifests',
  'ai-studio': "AI Studio's own files: not part of Beuk",
  'main-newer': "main changed this file after the drop's base: main's version wins; port only the drop's own hunks",
  'on-main': 'already on main, identical',
  new: 'new in the drop: port and review',
  changed: "changed in the drop; main has not touched it since the base: port and review",
  deleted: 'deleted in the drop: confirm before taking',
};

export function renderReport(r) {
  const out = [];
  const short = (s) => s.slice(0, 8);
  out.push('# Gemini drop check', '');
  out.push(`OBSERVED: the drop's base is main ${short(r.base)}; main is now ${short(r.main)}. ${r.files.length} files differ from the base.`, '');
  for (const cls of Object.keys(CLASS_TEXT)) {
    const fs = r.files.filter((f) => f.cls === cls);
    if (!fs.length) continue;
    out.push(`## ${cls} (${fs.length}) — ${CLASS_TEXT[cls]}`, '');
    for (const f of fs) out.push(`- \`${f.status}\` ${f.path}`);
    out.push('');
  }
  out.push('## Tests', '');
  out.push(r.emptyTests.length ? `OBSERVED: ${r.emptyTests.length} test file(s) with no assertion or test in them:` : 'OBSERVED: every test file the drop touched has a test in it.');
  for (const p of r.emptyTests) out.push(`- ${p}`);
  out.push('', '## Strings', '');
  out.push(`OBSERVED: ${r.strings.newToMain} string(s) new to main (${r.strings.added} added against the base; all languages counted); ${r.strings.changed.length} existing translation(s) changed; ${r.strings.removed.length} removed.`);
  for (const c of r.strings.changed) out.push(`- changed ${c.file} ${c.lang} \`${c.key}\`: ${JSON.stringify(c.from)} → ${JSON.stringify(c.to)}`);
  for (const c of r.strings.removed) out.push(`- removed ${c.file} ${c.lang} \`${c.key}\``);
  out.push('', '## Dependencies', '');
  out.push(r.deps.length ? 'OBSERVED: dependency changes (none is taken without V):' : 'OBSERVED: no dependency changes.');
  for (const d of r.deps) out.push(`- ${d.file}: ${d.name} ${d.from ?? '(new)'} → ${d.to}`);
  out.push('', "## The server's EPUB and cover builds", '');
  if (!r.closure.ran) out.push(`NOT RUN: ${r.closure.reason}`);
  else {
    for (const [key, what] of [['epub', 'EPUB build'], ['wrap', 'cover-wrap build']]) {
      const { missing, namedOnMain } = r.closure[key];
      out.push(missing.length
        ? `OBSERVED: the server's ${what} reaches ${missing.length} function(s) that neither the drop's list nor main's names; every such export fails until they are added:`
        : `OBSERVED: the server's ${what} reaches nothing on the drop's page that main's list does not already name.`);
      for (const n of missing) out.push(`- ${n}`);
      if (namedOnMain.length) out.push(`OBSERVED: the drop's own ${what} list is stale (${namedOnMain.length} name(s) only main's list carries: ${namedOnMain.join(', ')}); keep main's list.`);
    }
  }
  out.push('', '## Leads (pattern matches; each needs a person)', '');
  out.push(r.leads.syntax.length ? 'LEAD: new `{token:` syntax in source, possibly new syntax stored in chapter text. Every surface that reads chapter text must know it, and words that spell it must be escaped:' : 'LEAD: no new `{token:` syntax found.');
  for (const s of r.leads.syntax) out.push(`- \`{${s.token}:\` in ${s.path}: \`${s.text}\``);
  out.push(r.leads.security.length ? 'LEAD: lines that weaken a browser or cookie safeguard:' : 'LEAD: no cookie/eval/innerHTML patterns found.');
  for (const s of r.leads.security) out.push(`- ${s.path}: \`${s.text}\``);
  out.push('');
  return out.join('\n');
}

async function cli(argv) {
  const args = { main: 'origin/main', sinceDays: 30, out: null, drop: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--main') args.main = argv[++i];
    else if (a === '--since-days') args.sinceDays = Number(argv[++i]);
    else if (a === '--out') args.out = argv[++i];
    else if (!args.drop) args.drop = a;
  }
  if (!args.drop) { console.error('usage: node tools/gemini-drop/check.mjs <drop-folder> [--main origin/main] [--since-days 30] [--out report.md]'); process.exit(2); }
  const repo = gitIn(process.cwd(), ['rev-parse', '--show-toplevel']).trim();
  const md = renderReport(await checkDrop({ repo, drop: path.resolve(args.drop), main: args.main, sinceDays: args.sinceDays }));
  if (args.out) writeFileSync(args.out, md); else process.stdout.write(md);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  cli(process.argv.slice(2)).catch((e) => { console.error(`gemini drop check failed: ${e.message || e}`); process.exit(1); });
}
