#!/usr/bin/env node
/* Gemini drop check — the first pass over a drop built by Gemini in Google AI Studio.
   (BEUK:gemini-drop) A drop arrives as a whole copy of the repository, built on whatever main was when it was
   copied. This finds that base commit, sorts every change the drop made against it, and lists what an
   integration must never take or must look at first. It reads; it never changes the repository's branches,
   index, working tree or config: the drop's files are hashed raw (no filters, no attributes, no ignores) into
   the object store and assembled under a throwaway index.

   usage: node --import tsx tools/gemini-drop/check.mjs <drop-folder> [--main origin/main] [--since-days 30] [--out report.md]

   OBSERVED findings are facts read from git and the files. LEADs are pattern matches: a person checks each.
   Anything the tool could not read is said (NOT READ / NOT RUN), never counted as "no change". */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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

/* Where a test may live (leads skip these) vs what is a test file (must hold a test). */
const TEST_PLACE = /(^|\/)(tests?|__tests__)\/|\.(test|spec)\.[cm]?[jt]sx?$/;
const TEST_FILE = /\.(test|spec)\.[cm]?[jt]sx?$/;
const SECURITY = /SameSite=None|secure:\s*false|dangerouslySetInnerHTML|\beval\(|new Function\(|Access-Control-Allow-Origin/;
const DEP_SECTIONS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'];

const matchAny = (list, p) => list.some((re) => re.test(p));
const ignored = (p) => matchAny(AI_STUDIO, p) || matchAny(GENERATED, p);

function gitIn(repo, args, opts = {}) {
  return execFileSync('git', args, { cwd: repo, encoding: 'utf8', maxBuffer: 1 << 30, ...opts });
}

/* Every regular file of the drop, as repository paths. Links and junctions are not followed (they can point
   outside the drop); a .git folder and node_modules are never read. */
function dropFiles(drop) {
  const out = [];
  const walk = (dir, rel) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.isSymbolicLink()) continue;
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) { if (e.name !== 'node_modules' && !(r === '.git')) walk(path.join(dir, e.name), r); }
      else if (e.isFile()) out.push(r);
    }
  };
  walk(drop, '');
  return out.sort();
}

/* The drop folder as a tree object. Each file is hashed as its bytes, with CRLF folded to LF in text files (as
   the repository's text=auto stores them) and no filter, attribute or ignore rule of the drop's applied; the
   mode is main's for that path (a copied folder on Windows carries no executable bit). */
function dropTree(repo, drop, mainSha) {
  const dir = mkdtempSync(path.join(tmpdir(), 'gemini-drop-index-'));
  try {
    const modes = new Map();
    for (const rec of gitIn(repo, ['ls-tree', '-r', '-z', mainSha]).split('\0')) {
      const m = /^(\d+) \w+ [0-9a-f]+\t([\s\S]+)$/.exec(rec);
      if (m) modes.set(m[2], m[1]);
    }
    const files = dropFiles(drop);
    const sources = files.map((rel, i) => {
      const abs = path.join(drop, rel);
      const buf = readFileSync(abs);
      const text = !buf.subarray(0, 8000).includes(0);
      if (!text || !buf.includes('\r\n')) return abs;
      const copy = path.join(dir, `n${i}`);
      writeFileSync(copy, buf.toString('latin1').replace(/\r\n/g, '\n'), 'latin1');
      return copy;
    });
    const shas = sources.length
      ? gitIn(repo, ['hash-object', '-w', '--no-filters', '--stdin-paths'], { input: sources.join('\n') + '\n' }).trim().split('\n')
      : [];
    const env = { ...process.env, GIT_INDEX_FILE: path.join(dir, 'index') };
    const info = files.map((rel, i) => { const mode = modes.get(rel); return `${mode === '100755' ? '100755' : '100644'} ${shas[i]}\t${rel}\0`; }).join('');
    gitIn(repo, ['update-index', '-z', '--index-info'], { env, input: info });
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
const changedNames = (repo, a, b) => gitIn(repo, ['diff', '--name-only', '-z', '--no-renames', a, b]).split('\0').filter((p) => p && !ignored(p));

/* The base: the main commit (first-parent, within the window) the drop differs from least, AI Studio's own
   files and generated output not counted. A later commit ties the base whenever every file it touched was also
   changed by the drop; the oldest of a tie is taken (picking a later one would hide main's change to a file as
   "untouched"), and the tie is reported. */
function findBase(repo, tree, main, sinceDays) {
  const commits = gitIn(repo, ['rev-list', '--first-parent', `--since=${sinceDays} days ago`, main]).split('\n').filter(Boolean);
  if (!commits.length) commits.push(gitIn(repo, ['rev-parse', main]).trim());
  const scores = commits.map((c) => ({ c, n: changedNames(repo, c, tree).length }));
  const min = Math.min(...scores.map((s) => s.n));
  const tied = scores.filter((s) => s.n === min);
  const base = tied[tied.length - 1].c; // rev-list is newest first
  const rest = scores.filter((s) => s.n > min).sort((a, b) => a.n - b.n);
  return {
    base,
    fit: {
      files: min,
      tied: tied.length - 1,
      nextBest: rest.length ? { sha: rest[0].c, files: rest[0].n } : null,
      oldestInWindow: commits.length > 1 && base === commits[commits.length - 1],
      sinceDays,
    },
  };
}

/* A strings file as lang\0key → text; null when it is there but not valid JSON. */
function flatStrings(text) {
  const out = new Map();
  if (text == null) return out;
  let d;
  try { d = JSON.parse(text); } catch { return null; }
  const st = d && typeof d.strings === 'object' ? d.strings : {};
  for (const [lang, tab] of Object.entries(st)) {
    if (tab && typeof tab === 'object') for (const [k, v] of Object.entries(tab)) out.set(`${lang}\u0000${k}`, v);
  }
  return out;
}

/* A package.json's dependency sections, every section present (empty when the file or the section is missing);
   null when it is there but not valid JSON. */
function depSections(text) {
  if (text == null) return Object.fromEntries(DEP_SECTIONS.map((s) => [s, {}]));
  try { const j = JSON.parse(text); return Object.fromEntries(DEP_SECTIONS.map((s) => [s, (j && j[s]) || {}])); } catch { return null; }
}

/* Added lines of one file, base → drop. */
function addedLines(repo, base, tree, p) {
  const diff = gitIn(repo, ['diff', '--no-color', '-U0', base, tree, '--', p]);
  return diff.split('\n').filter((l) => l.startsWith('+') && !l.startsWith('+++')).map((l) => l.slice(1));
}

/* A test file holds a test: a call of it/test (it.each, test.skip… included), once comments and imports are
   set aside. */
function holdsATest(body) {
  const code = body.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/^\s*import\b[\s\S]*?from\s*['"][^'"]+['"];?/gm, '');
  return /\b(it|test)(\.\w+)*\s*\(/.test(code);
}

export async function checkDrop({ repo, drop, main = 'origin/main', sinceDays = 30 }) {
  const mainSha = gitIn(repo, ['rev-parse', main]).trim();
  const tree = dropTree(repo, drop, mainSha);
  const { base, fit } = findBase(repo, tree, mainSha, sinceDays);
  const raw = gitIn(repo, ['diff', '--name-status', '-z', '--no-renames', base, tree]).split('\0');
  const changed = [];
  for (let i = 0; i + 1 < raw.length; i += 2) if (raw[i]) changed.push({ status: raw[i], path: raw[i + 1] });

  const files = [];
  const emptyTests = [];
  const deps = [];
  const unreadable = [];
  /* added = against the base; newToMain = of those, the ones main still lacks (a drop often carries main's later
     strings too, as older copies of files main has since taken in). A changed or removed string counts only when
     main does not already have the drop's side of it. */
  const strings = { added: 0, newToMain: 0, changed: [], removed: [] };
  const leads = { syntax: [], security: [] };
  const notRead = (file, where) => { if (!unreadable.some((u) => u.file === file && u.where === where)) unreadable.push({ file, where }); };

  for (const { status, path: p } of changed) {
    if (matchAny(GENERATED, p)) continue;
    const atBase = blob(repo, base, p), atMain = blob(repo, mainSha, p), inDrop = blob(repo, tree, p);
    let cls;
    if (matchAny(AI_STUDIO, p)) cls = 'ai-studio';
    else if (matchAny(OFF_LIMITS, p)) cls = 'off-limits';
    else if (inDrop === atMain) cls = 'on-main'; // identical, or deleted on both sides
    else if (atBase !== atMain) cls = 'main-newer';
    else cls = status === 'D' ? 'deleted' : status === 'A' ? 'new' : 'changed';
    files.push({ path: p, status, cls });

    if (status !== 'D' && TEST_FILE.test(p) && !holdsATest(show(repo, tree, p) || '')) emptyTests.push(p);

    if (/^src\/i18n\/strings\/.+\.json$/.test(p)) {
      const b = flatStrings(show(repo, base, p)), d = flatStrings(show(repo, tree, p)), m = flatStrings(show(repo, mainSha, p));
      if (b === null) notRead(p, 'base');
      if (d === null) notRead(p, 'drop');
      if (m === null) notRead(p, 'main');
      if (b && d) {
        for (const [k, v] of d) {
          const [lang, key] = k.split('\u0000');
          if (!b.has(k)) { strings.added++; if (!m || !m.has(k)) strings.newToMain++; }
          else if (b.get(k) !== v && !(m && m.get(k) === v)) strings.changed.push({ file: p, lang, key, from: b.get(k), to: v });
        }
        for (const k of b.keys()) {
          if (d.has(k) || (m && !m.has(k))) continue;
          const [lang, key] = k.split('\u0000');
          strings.removed.push({ file: p, lang, key });
        }
      }
    }
    if (/(^|\/)package\.json$/.test(p)) {
      const b = depSections(show(repo, base, p)), d = depSections(show(repo, tree, p));
      if (b === null) notRead(p, 'base');
      if (d === null) notRead(p, 'drop');
      if (b && d) {
        for (const section of DEP_SECTIONS) {
          for (const name of new Set([...Object.keys(b[section]), ...Object.keys(d[section])])) {
            const from = b[section][name] ?? null, to = d[section][name] ?? null;
            if (from !== to) deps.push({ file: p, section, name, from, to });
          }
        }
      }
    }
    if (status !== 'D' && /\.(m?[jt]sx?|html|css)$/.test(p)) {
      const lines = addedLines(repo, base, tree, p);
      for (const l of lines) if (SECURITY.test(l)) leads.security.push({ path: p, text: l.trim().slice(0, 160) });
      if (!matchAny(OFF_LIMITS, p) && !TEST_PLACE.test(p)) {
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
  deps.sort((x, y) => x.file.localeCompare(y.file) || x.section.localeCompare(y.section) || x.name.localeCompare(y.name));

  const closure = await serverClosures(repo, tree, mainSha);
  return { base, baseFit: fit, main: mainSha, tree, files, emptyTests, strings, deps, unreadable, closure, leads };
}

/* The server builds EPUBs and cover wraps by lifting the studio's own code out of client/index.html, by the
   names in EPUB_CLOSURE / WRAP_CLOSURE. Two ways that breaks, both checked here with the server's own walker
   (src/book/studio/closure.ts reachableFrom), as tests/book-epub-closure.test.ts does:
   - a name the build reaches that the list does not name (drop 1: normalizeSceneCards, named only in the
     studio's own list): every export that reaches it fails;
   - a name the list (or the roots) names that the page no longer declares: the server throws at load, so every
     export fails. Only names main's page declares count here, so a fixture or a page main itself lacks a root
     for raises nothing.
   The walker, roots and supplied names come from this checkout. Needs tsx to load that TypeScript; without it
   the check says NOT RUN instead of passing. */
const SURFACES = [
  { key: 'epub', module: '../../src/book/epub/closure.ts', file: 'src/book/epub/closure.ts', list: 'EPUB_CLOSURE', roots: 'EPUB_ROOTS', supplied: 'EPUB_SUPPLIED' },
  { key: 'wrap', module: '../../src/book/wrap/closure.ts', file: 'src/book/wrap/closure.ts', list: 'WRAP_CLOSURE', roots: 'WRAP_ROOTS', supplied: 'WRAP_SUPPLIED' },
];

/* The quoted names of `export const NAME … = [ … ];`, comments set aside; null when there is no such list. */
function listNames(text, constName) {
  const m = new RegExp(`export const ${constName}\\b[^=\\n]*=\\s*\\[([\\s\\S]*?)\\n?\\];`).exec(text || '');
  if (!m) return null;
  const body = m[1].replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  return new Set([...body.matchAll(/(['"])([^'"\n]+)\1/g)].map((x) => x[2]));
}

async function serverClosures(repo, tree, mainSha) {
  const html = show(repo, tree, 'client/index.html');
  if (!html) return { ran: false, reason: 'the drop has no client/index.html' };
  const mainHtml = show(repo, mainSha, 'client/index.html');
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
      const roots = mods[s.key][s.roots], supplied = mods[s.key][s.supplied];
      const onMain = listNames(show(repo, mainSha, s.file), s.list);
      const named = listNames(show(repo, tree, s.file), s.list) || onMain;
      if (!named) return { ran: false, reason: `${s.file} ${s.list}: no list found in the drop or on main` };
      const unnamed = reachableFrom(html, roots, supplied).filter((n) => !named.has(n));
      const wanted = [...new Set([...named, ...roots])].filter((n) => !supplied.includes(n));
      const declaredInDrop = new Set(reachableFrom(html, wanted, supplied));
      const declaredOnMain = mainHtml ? new Set(reachableFrom(mainHtml, wanted, supplied)) : null;
      out[s.key] = {
        missing: unnamed.filter((n) => !(onMain && onMain.has(n))),
        // a name main's list already carries is a stale copy in the drop (main's list wins), not a gap
        namedOnMain: unnamed.filter((n) => onMain && onMain.has(n)),
        absent: wanted.filter((n) => !declaredInDrop.has(n) && (!declaredOnMain || declaredOnMain.has(n))).sort(),
      };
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
  'on-main': 'already as on main (identical, or deleted on both sides)',
  new: 'new in the drop: port and review',
  changed: "changed in the drop; main has not touched it since the base: port and review",
  deleted: 'deleted in the drop: confirm before taking',
};

export function renderReport(r) {
  const out = [];
  const short = (s) => s.slice(0, 8);
  const f = r.baseFit;
  out.push('# Gemini drop check', '');
  out.push(`OBSERVED: the drop's base is main ${short(r.base)}; main is now ${short(r.main)}. ${r.files.length} files differ from the base.`);
  const fitBits = [`${f.files} file(s) differ from it`];
  if (f.tied) fitBits.push(`tied with ${f.tied} other commit(s); the oldest of the tie is taken`);
  if (f.nextBest) fitBits.push(`next best ${short(f.nextBest.sha)} at ${f.nextBest.files}`);
  out.push(`OBSERVED: base fit: ${fitBits.join('; ')}.`);
  if (f.oldestInWindow) out.push(`LEAD: the base is the oldest commit in the ${f.sinceDays}-day window; the true base may be older (rerun with a larger --since-days).`);
  out.push('');
  for (const cls of Object.keys(CLASS_TEXT)) {
    const fs = r.files.filter((x) => x.cls === cls);
    if (!fs.length) continue;
    out.push(`## ${cls} (${fs.length}) — ${CLASS_TEXT[cls]}`, '');
    for (const x of fs) out.push(`- \`${x.status}\` ${x.path}`);
    out.push('');
  }
  if (r.unreadable.length) {
    out.push('## Not read', '');
    for (const u of r.unreadable) out.push(`NOT READ: ${u.file} (${u.where} side): not valid JSON; its strings or dependencies were not compared.`);
    out.push('');
  }
  out.push('## Tests', '');
  out.push(r.emptyTests.length ? `OBSERVED: ${r.emptyTests.length} test file(s) with no test in them:` : 'OBSERVED: every test file the drop touched has a test in it.');
  for (const p of r.emptyTests) out.push(`- ${p}`);
  out.push('', '## Strings', '');
  out.push(`OBSERVED: ${r.strings.newToMain} string(s) new to main (${r.strings.added} added against the base; all languages counted); ${r.strings.changed.length} existing translation(s) changed; ${r.strings.removed.length} removed.`);
  for (const c of r.strings.changed) out.push(`- changed ${c.file} ${c.lang} \`${c.key}\`: ${JSON.stringify(c.from)} → ${JSON.stringify(c.to)}`);
  for (const c of r.strings.removed) out.push(`- removed ${c.file} ${c.lang} \`${c.key}\``);
  out.push('', '## Dependencies', '');
  out.push(r.deps.length ? 'OBSERVED: dependency changes (none is taken without V):' : 'OBSERVED: no dependency changes.');
  for (const d of r.deps) out.push(`- ${d.file} ${d.section}: ${d.name} ${d.from ?? '(new)'} → ${d.to ?? '(removed)'}`);
  out.push('', "## The server's EPUB and cover builds", '');
  if (!r.closure.ran) out.push(`NOT RUN: ${r.closure.reason}`);
  else {
    for (const [key, what] of [['epub', 'EPUB build'], ['wrap', 'cover-wrap build']]) {
      const { missing, namedOnMain, absent } = r.closure[key];
      out.push(missing.length
        ? `OBSERVED: the server's ${what} reaches ${missing.length} function(s) that neither the drop's list nor main's names; every such export fails until they are added:`
        : `OBSERVED: the server's ${what} reaches nothing on the drop's page that main's list does not already name.`);
      for (const n of missing) out.push(`- ${n}`);
      if (absent.length) {
        out.push(`OBSERVED: the server's ${what} list names ${absent.length} function(s) the drop's page no longer declares; the server throws at load:`);
        for (const n of absent) out.push(`- ${n}`);
      }
      if (namedOnMain.length) out.push(`OBSERVED: the drop's own ${what} list is stale (${namedOnMain.length} name(s) only main's list carries: ${namedOnMain.join(', ')}); keep main's list.`);
    }
  }
  out.push('', '## Leads (pattern matches; each needs a person)', '');
  out.push(r.leads.syntax.length ? 'LEAD: new `{token:` syntax in source, possibly new syntax stored in chapter text. Every surface that reads chapter text must know it, and words that spell it must be escaped:' : 'LEAD: no new `{token:` syntax found (lowercase tokens only).');
  for (const s of r.leads.syntax) out.push(`- \`{${s.token}:\` in ${s.path}: \`${s.text}\``);
  out.push(r.leads.security.length ? 'LEAD: lines that weaken a browser or cookie safeguard:' : 'LEAD: no cookie/eval/innerHTML patterns found.');
  for (const s of r.leads.security) out.push(`- ${s.path}: \`${s.text}\``);
  out.push('');
  return out.join('\n');
}

const USAGE = 'usage: node --import tsx tools/gemini-drop/check.mjs <drop-folder> [--main origin/main] [--since-days 30] [--out report.md]';

async function cli(argv) {
  const args = { main: 'origin/main', sinceDays: 30, out: null, drop: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--main') args.main = argv[++i];
    else if (a === '--since-days') args.sinceDays = Number(argv[++i]);
    else if (a === '--out') args.out = argv[++i];
    else if (!args.drop) args.drop = a;
  }
  if (!args.drop || !Number.isInteger(args.sinceDays) || args.sinceDays < 1) { console.error(USAGE); process.exit(2); }
  const repo = gitIn(process.cwd(), ['rev-parse', '--show-toplevel']).trim();
  const md = renderReport(await checkDrop({ repo, drop: path.resolve(args.drop), main: args.main, sinceDays: args.sinceDays }));
  if (args.out) writeFileSync(args.out, md); else process.stdout.write(md);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  cli(process.argv.slice(2)).catch((e) => { console.error(`gemini drop check failed: ${e.message || e}`); process.exit(1); });
}
