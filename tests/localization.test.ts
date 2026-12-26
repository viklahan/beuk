import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import ts from 'typescript';
import { characterCountedLangs } from '../src/account/data.js';
import { siteStrings } from '../src/i18n/server.js';

/* BEUK:l10n — the localization guard (V, 2026-10-30). Two kinds of
   language, both read straight out of the real code on every run:

   - interface languages: UI_STRINGS, the studio's own voice in the
     UI_LANG_ORDER locales. The in-browser ui.packs.complete self-check
     says the same thing, but only when someone opens the self-check
     window; this runs on every `npm test`.
   - book languages: LANG_PACKS, and every table that must agree with
     it — dictation codes, the detector, the script faces, and the
     server's rough word count in src/account/data.ts.

   Pages that carry no translation at all are listed in
   tests/fixtures/l10n-english-only.json: known debt. A NEW page that
   is not on the list fails here until it is translated or added to
   the list on purpose. */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(path.join(ROOT, 'client', 'index.html'), 'utf8');

/* The studio's main inline script: the one that declares UI_STRINGS. */
const MAIN = (() => {
  for (const m of html.matchAll(/<script>([\s\S]*?)<\/script>\n/g)) {
    if (m[1].includes('const UI_STRINGS = {')) return { js: m[1], line: html.slice(0, m.index).split('\n').length };
  }
  throw new Error('no inline <script> in client/index.html declares UI_STRINGS');
})();
const sf = ts.createSourceFile('studio.js', MAIN.js, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
const lineOf = (n: ts.Node) => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + MAIN.line;

const STRING_TABLE = /^(UI_STRINGS|UI_LANG_ORDER|UI_LANG_NAMES|[A-Z][A-Z0-9_]*_STRINGS)$/;
const BOOK_TABLE = /^(LANG_PACKS|DICT_LANGS|STOPWORDS|SCRIPT_FONTS)$/;

/** Does this expression write into a string table? Object.assign(UI_STRINGS…),
 *  UI_STRINGS[x] = …, and the Object.keys(X_STRINGS).forEach merge idiom. */
function writesTable(e: ts.Expression): boolean {
  const root = (x: ts.Expression): string => {
    while (ts.isPropertyAccessExpression(x) || ts.isElementAccessExpression(x)) x = x.expression;
    return ts.isIdentifier(x) ? x.text : '';
  };
  if (ts.isBinaryExpression(e) && e.operatorToken.kind === ts.SyntaxKind.EqualsToken) return STRING_TABLE.test(root(e.left));
  if (ts.isCallExpression(e)) {
    const callee = e.expression.getText(sf);
    if (callee === 'Object.assign') return STRING_TABLE.test(root(e.arguments[0]));
    const m = /^Object\.keys\((\w+)\)\.forEach$/.exec(callee);
    if (m) return STRING_TABLE.test(m[1]);
  }
  return false;
}
/** The rows idiom: [["es", …], …].forEach(([lang, …]) => Object.assign(UI_STRINGS[lang], …)). */
function rowsWriteTable(e: ts.Expression): boolean {
  if (!ts.isCallExpression(e) || !ts.isPropertyAccessExpression(e.expression) || e.expression.name.text !== 'forEach') return false;
  if (!ts.isArrayLiteralExpression(e.expression.expression)) return false;
  let found = false;
  (function walk(n: ts.Node) {
    if (!found && ts.isExpression(n) && writesTable(n)) found = true;
    ts.forEachChild(n, walk);
  })(e);
  return found;
}

/* Every top-level statement that builds a table, evaluated in order in
   a bare sandbox. A statement that fails to evaluate fails the guard —
   a silently skipped statement would hide keys. */
const tables = (() => {
  const sandbox: Record<string, unknown> = {};
  vm.createContext(sandbox);
  const taken: ts.Statement[] = [];
  for (const st of sf.statements) {
    let take = false;
    if (ts.isVariableStatement(st)) {
      take = st.declarationList.declarations.some((d) => STRING_TABLE.test(d.name.getText(sf)) || BOOK_TABLE.test(d.name.getText(sf)));
    } else if (ts.isExpressionStatement(st)) take = writesTable(st.expression) || rowsWriteTable(st.expression);
    if (!take) continue;
    taken.push(st);
    const code = st.getText(sf).replace(/^(const|let)\s/, 'var ');
    try {
      vm.runInContext(code, sandbox);
    } catch (e) {
      throw new Error(`client/index.html:${lineOf(st)} — a string-table statement does not evaluate on its own: ${(e as Error).message}`);
    }
  }
  return { sandbox, taken };
})();
/* Copied out of the sandbox's realm, so strict deep-equal compares
   plain values (SCRIPT_FONTS loses its regexes; only langs is read). */
const plain = <T>(name: string): T => JSON.parse(JSON.stringify(tables.sandbox[name] ?? null)) as T;

type Pack = Record<string, string>;
const UI = plain<Record<string, Pack>>('UI_STRINGS');
const UI_ORDER = plain<string[]>('UI_LANG_ORDER');
const UI_NAMES = plain<Record<string, string>>('UI_LANG_NAMES');
type LangPack = { name: string; native: string; dq: string[]; sq: string[]; count: string; rtl?: boolean };
const LANG_PACKS = plain<Record<string, LangPack>>('LANG_PACKS');
const DICT_LANGS = plain<Record<string, string>>('DICT_LANGS');
const STOPWORDS = plain<Record<string, string[]>>('STOPWORDS');
const SCRIPT_FONTS = plain<Record<string, { langs: string[] }>>('SCRIPT_FONTS');
const BOOK_CODES = Object.keys(LANG_PACKS ?? {});
const placeholders = (s: string) => new Set(s.match(/\{\w+\}/g) ?? []);
const fnNamed = (name: string) => {
  const f = sf.statements.find((s): s is ts.FunctionDeclaration => ts.isFunctionDeclaration(s) && s.name?.text === name);
  assert.ok(f, `client/index.html declares function ${name}`);
  return f;
};
const stringLiterals = (n: ts.Node) => {
  const out: string[] = [];
  (function walk(x: ts.Node) {
    if (ts.isStringLiteral(x)) out.push(x.text);
    ts.forEachChild(x, walk);
  })(n);
  return out;
};

/* ------------------------------------------------ extraction itself */

test('l10n: every write into a string table is a top-level statement the guard evaluates', () => {
  // A write tucked inside a function would add keys at runtime that this
  // guard never sees; keep the tables declarative, or teach the guard.
  const hidden: number[] = [];
  const inTaken = (n: ts.Node) => tables.taken.some((t) => n.pos >= t.pos && n.end <= t.end);
  (function walk(n: ts.Node) {
    if ((ts.isBinaryExpression(n) || ts.isCallExpression(n)) && !inTaken(n) && writesTable(n)) hidden.push(lineOf(n));
    ts.forEachChild(n, walk);
  })(sf);
  assert.deepEqual(hidden, [], `string-table writes outside top-level statements at client/index.html lines ${hidden.join(', ')}`);
  for (const t of ['UI_STRINGS', 'UI_LANG_ORDER', 'UI_LANG_NAMES', 'LANG_PACKS', 'DICT_LANGS', 'STOPWORDS', 'SCRIPT_FONTS']) {
    assert.ok(tables.sandbox[t], `${t} was found and evaluated`);
  }
});

/* ------------------------------------------------ interface languages */

test('l10n ui: every interface language carries every English key, non-empty, with no extras', () => {
  const keys = Object.keys(UI.en);
  assert.ok(keys.length > 1000, `English pack has ${keys.length} keys — the extractor lost most of them`);
  const gaps: string[] = [];
  for (const loc of UI_ORDER) {
    const pack = UI[loc];
    if (!pack) { gaps.push(`${loc}: pack missing`); continue; }
    for (const k of keys) if (typeof pack[k] !== 'string' || !pack[k].trim()) gaps.push(`${loc}: missing ${k}`);
    for (const k of Object.keys(pack)) if (!(k in UI.en)) gaps.push(`${loc}: extra ${k} (not in English)`);
  }
  assert.deepEqual(gaps.slice(0, 40), [], `${gaps.length} gaps across ${UI_ORDER.length} locales`);
});

test('l10n ui: no translation introduces a {placeholder} English does not have', () => {
  // Dropping one is allowed — an Arabic singular says "one book", not
  // "{n} book" — but a placeholder English never fills prints raw.
  const bad: string[] = [];
  for (const loc of UI_ORDER) {
    for (const [k, s] of Object.entries(UI[loc] ?? {})) {
      const en = placeholders(UI.en[k] ?? '');
      for (const p of placeholders(s)) if (!en.has(p)) bad.push(`${loc}:${k} has ${p}`);
    }
  }
  assert.deepEqual(bad, []);
});

test('l10n ui (report only): strings left identical to English, and dropped placeholders', (t) => {
  // Never fails: "EPUB" or "Beuk" is right untranslated, and an Arabic
  // singular drops {n} on purpose. Listed for a human to judge.
  for (const loc of UI_ORDER.filter((l) => l !== 'en')) {
    const pack = UI[loc] ?? {};
    const same = Object.keys(UI.en).filter((k) => pack[k] === UI.en[k] && /[A-Za-z]{4,}/.test(UI.en[k]));
    const dropped = Object.keys(UI.en).filter((k) => typeof pack[k] === 'string' && [...placeholders(UI.en[k])].some((p) => !placeholders(pack[k]).has(p)));
    t.diagnostic(`${loc}: ${same.length} identical to English${same.length ? ` (${same.slice(0, 8).join(', ')}${same.length > 8 ? ', …' : ''})` : ''}; ${dropped.length} drop a placeholder${dropped.length ? ` (${dropped.slice(0, 8).join(', ')}${dropped.length > 8 ? ', …' : ''})` : ''}`);
  }
});

test('l10n ui: every key the studio names literally exists in the English pack', () => {
  const used = new Map<string, string>();
  const keyShape = /^[A-Za-z][\w-]*(\.[\w-]+)+$/;
  // Markup outside the script, plus the script's own string and template
  // text (where it builds markup) — never its comments.
  const scriptText: string[] = [];
  (function walk(n: ts.Node) {
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) scriptText.push(n.text);
    else if (ts.isTemplateExpression(n)) scriptText.push(n.getText(sf));
    ts.forEachChild(n, walk);
  })(sf);
  const markup = html.replace(MAIN.js, '') + '\n' + scriptText.join('\n');
  for (const m of markup.matchAll(/data-(i18n(?:-[a-z]+)?|tip)="([^"]+)"/g)) if (keyShape.test(m[2])) used.set(m[2], `data-${m[1]}`);
  for (const m of MAIN.js.matchAll(/\bt\(\s*"([^"]+)"\s*[,)]/g)) if (keyShape.test(m[1])) used.set(m[1], 't()');
  const dangling = [...used].filter(([k]) => !(k in UI.en)).map(([k, via]) => `${k} (${via})`);
  assert.ok(used.size > 1000, `found ${used.size} key uses — the scan lost most of them`);
  assert.deepEqual(dangling, []);
});

test('l10n ui: every interface language has a name, a book-language pack and a dictation code', () => {
  assert.deepEqual(Object.keys(UI_NAMES).sort(), [...UI_ORDER].sort(), 'UI_LANG_NAMES names exactly the UI_LANG_ORDER locales');
  assert.equal(UI_ORDER[0], 'en', 'English is the source locale');
  for (const loc of UI_ORDER) {
    assert.ok(UI_NAMES[loc]?.trim(), `${loc} has a display name`);
    // Dictation falls back to the interface language, so it must be one the recogniser knows.
    assert.ok(LANG_PACKS[loc], `${loc} has a LANG_PACKS entry`);
    assert.ok(DICT_LANGS[loc], `${loc} has a DICT_LANGS recognition code`);
  }
});

test('l10n ui: the chrome turns right-to-left for exactly the RTL interface languages', () => {
  const apply = fnNamed('applyUiLang');
  let dirCall: ts.CallExpression | undefined;
  (function walk(n: ts.Node) {
    if (ts.isCallExpression(n) && n.expression.getText(sf).endsWith('.setAttribute') && ts.isStringLiteral(n.arguments[0]) && n.arguments[0].text === 'dir') dirCall = n;
    ts.forEachChild(n, walk);
  })(apply);
  assert.ok(dirCall, 'applyUiLang sets the document direction');
  const expr = dirCall.arguments[1].getText(sf);
  const want = UI_ORDER.filter((c) => LANG_PACKS[c]?.rtl).sort();
  if (/^isRtlLang\(code\) \? "rtl" : "ltr"$/.test(expr)) {
    // Driven by LANG_PACKS — right by construction, provided isRtlLang reads the rtl flag.
    assert.match(MAIN.js, /const isRtlLang = \(code\) => !!langPack\(code\)\.rtl;/, 'isRtlLang reads LANG_PACKS rtl');
    return;
  }
  const named = stringLiterals(dirCall.arguments[1]).filter((s) => s in LANG_PACKS).sort();
  assert.deepEqual(named, want, `applyUiLang's direction rule (${expr}) must name every RTL interface language`);
});

/* ------------------------------------------------ book languages */

test('l10n book: every language pack is complete', () => {
  assert.ok(BOOK_CODES.length >= 30, `${BOOK_CODES.length} book languages — the extractor lost most of them`);
  for (const [code, p] of Object.entries(LANG_PACKS)) {
    assert.match(code, /^[a-z]{2,3}(-[A-Z][a-z]{3}|-[A-Z]{2})?$/, `${code} is a BCP 47 tag`);
    assert.ok(p.name?.trim() && p.native?.trim(), `${code} has an English and a native name`);
    for (const q of ['dq', 'sq'] as const) {
      assert.ok(Array.isArray(p[q]) && p[q].length === 2 && p[q].every((s) => typeof s === 'string' && s.length > 0), `${code}.${q} is an open/close pair`);
    }
    assert.ok(p.count === 'words' || p.count === 'characters', `${code}.count is words or characters`);
    assert.ok(p.rtl === undefined || p.rtl === true, `${code}.rtl is true or absent`);
  }
});

test('l10n book: dictation knows exactly the book languages', () => {
  /* BEUK:book-langs — a book language no browser recogniser is known to take is listed here, with the
     evidence, never left out silently. Dictation in such a book falls back to the interface language and
     the popover says so (dictLangInfo's fallback branch, checked below). */
  const NO_RECOGNISER: Record<string, string> = {
    as: "Assamese: Chrome's own Web Speech demo (google.com/intl/en/chrome/demos/speech.html, read 2026-11-28) offers no as-IN, and Google Cloud Speech-to-Text lists as-IN only for its Chirp models; no browser recogniser for it is verified",
    or: "Odia: Chrome's own Web Speech demo (google.com/intl/en/chrome/demos/speech.html, read 2026-11-28) offers no or-IN, and Google Cloud Speech-to-Text (cloud.google.com/speech-to-text/docs/speech-to-text-supported-languages, read 2026-11-28) lists or-IN only for its chirp_2 and chirp_3 models; no browser recogniser for it is verified",
    pa: "Punjabi (Gurmukhi): Chrome's own Web Speech demo (google.com/intl/en/chrome/demos/speech.html, read 2026-11-28) offers no Punjabi at all, and Google Cloud Speech-to-Text (cloud.google.com/speech-to-text/docs/speech-to-text-supported-languages, read 2026-11-28) lists pa-Guru-IN only for its Chirp models; no browser recogniser for it is verified",
    ...Object.fromEntries(['mai', 'kok', 'doi', 'brx', 'sa', 'ks', 'sd', 'sat', 'mni-Mtei'].map((c) => [c,
      "no locale of it in Chrome's own Web Speech demo as its samples repository holds it (raw.githubusercontent.com/GoogleChrome/webplatform-samples, webspeechdemo.html, read 2026-12-25; an older list than the live page, which could not be read from here); no browser recogniser for it is verified"])),
  };
  for (const c of Object.keys(NO_RECOGNISER)) {
    assert.ok(LANG_PACKS[c], `NO_RECOGNISER names ${c}, which is not a book language any more`);
    assert.ok(!DICT_LANGS[c], `${c} has a DICT_LANGS code now: take it off NO_RECOGNISER`);
  }
  assert.match(fnNamed('dictLangInfo').getText(sf), /if \(DICT_LANGS\[book\]\)[\s\S]*fallback: true/, 'a book language with no recogniser code falls back to the interface language');
  assert.deepEqual(Object.keys(DICT_LANGS).sort(), BOOK_CODES.filter((c) => !(c in NO_RECOGNISER)).sort());
  for (const [code, rec] of Object.entries(DICT_LANGS)) assert.match(rec, /^[a-z]{2,3}-[A-Z]{2}$/, `${code} → ${rec} is a recogniser locale`);
});

test('l10n book: the server counts by characters for exactly the languages the studio does', () => {
  // The server reads LANG_PACKS itself (characterCountedLangs); its reading
  // must match the table as the studio evaluates it.
  const server = characterCountedLangs(html).sort();
  const studio = BOOK_CODES.filter((c) => LANG_PACKS[c].count === 'characters').sort();
  assert.deepEqual(server, studio, 'characterCountedLangs and LANG_PACKS disagree on which books are counted by characters');
  // …and nobody slips a second, hardcoded copy back into the SQL.
  const src = readFileSync(path.join(ROOT, 'src', 'account', 'data.ts'), 'utf8');
  assert.doesNotMatch(src, /->>'language' in \(/, "src/account/data.ts hardcodes a language list again — use characterCountedLangs");
  assert.throws(() => characterCountedLangs('<html></html>'), /LANG_PACKS not found/, 'an unreadable table throws, never guesses');
});

test('l10n book: the detector, its function words and the script faces name only real book languages', () => {
  const det = ['detectLanguageInText', 'arabicScriptLang', 'cyrillicLang'].flatMap((f) => stringLiterals(fnNamed(f)));
  const tagShape = /^([a-z]{2}|brx|doi|kok|mai|mni|sat)(-(Hans|Hant|Mtei|[A-Z]{2}))?$/; // (three letters by name: the detector also returns "han", a script)
  const named = new Set(det.filter((s) => tagShape.test(s)));
  for (const c of named) assert.ok(LANG_PACKS[c], `the detector names ${c}, which has no LANG_PACKS entry`);
  for (const c of Object.keys(STOPWORDS)) {
    assert.ok(LANG_PACKS[c], `STOPWORDS.${c} has no LANG_PACKS entry`);
    assert.ok(named.has(c), `STOPWORDS.${c} is never offered to the detector as a candidate`);
  }
  /* Script faces shipped ahead of their book language (V, 2026-11-28): the face is
     embedded today by the text rule (SCRIPT_MIN_CHARS letters of the script); the
     language joins LANG_PACKS on a later branch. Each entry must still lack its
     language — when the language lands, its entry here goes. (Empty since
     feat/book-langs-indic6: te, gu, kn, or, ml and pa are book languages.) */
  const AWAITING_LANG: Record<string, string[]> = {};
  assert.deepEqual(Object.keys(AWAITING_LANG).filter((k) => !SCRIPT_FONTS[k]), [], 'AWAITING_LANG names a script SCRIPT_FONTS no longer has');
  for (const [script, f] of Object.entries(SCRIPT_FONTS)) {
    if (AWAITING_LANG[script]) {
      assert.deepEqual(f.langs, AWAITING_LANG[script], `SCRIPT_FONTS.${script}: the languages it waits for`);
      assert.ok(!f.langs.some((c) => LANG_PACKS[c]), `SCRIPT_FONTS.${script}: ${f.langs.join(', ')} is a book language now — drop it from AWAITING_LANG`);
      continue;
    }
    // A face lists primary subtags, as scriptStack and bookScripts read them ("mni" for the book language mni-Mtei).
    assert.ok(f.langs.some((c) => BOOK_CODES.some((b) => b.split('-')[0] === c)), `SCRIPT_FONTS.${script} covers no book language at all`);
  }
});

test('l10n book: every book language can be detected, or is listed as pick-by-hand', () => {
  // Detection can't tell en-GB from en by its words; the writer picks it.
  const PICK_BY_HAND = ['en-GB'];
  const det = ['detectLanguageInText', 'arabicScriptLang', 'cyrillicLang'].flatMap((f) => stringLiterals(fnNamed(f)));
  const reach = new Set(det.filter((s) => s in LANG_PACKS));
  const unreachable = BOOK_CODES.filter((c) => !reach.has(c) && !PICK_BY_HAND.includes(c));
  assert.deepEqual(unreachable, [], 'add detection for these, or list them in PICK_BY_HAND on purpose');
  for (const c of PICK_BY_HAND) assert.ok(LANG_PACKS[c], `PICK_BY_HAND names ${c}, which is not a book language any more`);
});

/* ------------------------------------------------ pages */

type Ledger = { note: string; pages: Record<string, string> };
const LEDGER_PATH = path.join(ROOT, 'tests', 'fixtures', 'l10n-english-only.json');
/* Not pages a writer reads: test fixtures for the admin surface. */
const NOT_PAGES = new Set(['src/housekeeping/fixtures.ts']);
/* Build output, not source: client/next/ is the 2.0 studio's build
   (studio/ → vite build, gitignored), present only where it was built.
   Its page is translated through t() in studio/src (the strings come
   from this file's UI_STRINGS); studio/test/ guards that. */
const NOT_SCANNED_DIRS = new Set(['client/next']);

function walk(dir: string, keep: (rel: string) => boolean, out: string[] = []): string[] {
  for (const name of readdirSync(path.join(ROOT, dir))) {
    const rel = `${dir}/${name}`;
    if (name.startsWith('_') || name.startsWith('.') || name === 'node_modules' || NOT_SCANNED_DIRS.has(rel)) continue;
    if (statSync(path.join(ROOT, rel)).isDirectory()) walk(rel, keep, out);
    else if (keep(rel)) out.push(rel);
  }
  return out;
}
/** Every page a writer can land on: the static HTML under client/ and
 *  every server module that renders a whole document. */
function pages(): string[] {
  const statics = walk('client', (r) => r.endsWith('.html'));
  const rendered = walk('src', (r) => r.endsWith('.ts') && /<!doctype html/i.test(readFileSync(path.join(ROOT, r), 'utf8')));
  return [...statics, ...rendered].filter((p) => !NOT_PAGES.has(p)).sort();
}
/* A server page names the strings it is made of (export const X_FEATURES = ['…'] as const, src/i18n/server.ts). It is
   translated when they are there in full in every interface language: one language short, and it is still debt. */
const speaksAll = (rel: string) => {
  const m = /^export const [A-Z_]+_FEATURES = \[([^\]]*)\] as const;/m.exec(readFileSync(path.join(ROOT, rel), 'utf8'));
  const has = m ? siteStrings().langsOf([...m[1].matchAll(/'([^']+)'/g)].map((f) => f[1])) : [];
  return UI_ORDER.every((l) => has.includes(l));
};
const translated = (rel: string) => (rel.startsWith('src/') && speaksAll(rel)) || /data-i18n|UI_STRINGS|\bt\(\s*["'`]/.test(readFileSync(path.join(ROOT, rel), 'utf8'));

test('l10n pages: a page with no translation is on the English-only ledger, on purpose', () => {
  assert.ok(existsSync(LEDGER_PATH), 'tests/fixtures/l10n-english-only.json exists');
  const ledger = JSON.parse(readFileSync(LEDGER_PATH, 'utf8')) as Ledger;
  const all = pages();
  assert.ok(all.includes('client/index.html'), 'the page scan finds the studio');
  assert.ok(translated('client/index.html'), 'the studio is translated');
  const untranslated = all.filter((p) => !translated(p));
  const unlisted = untranslated.filter((p) => !(p in ledger.pages));
  assert.deepEqual(unlisted, [], 'new English-only pages: translate them, or add them to the ledger with a reason');
  const stale = Object.keys(ledger.pages).filter((p) => !untranslated.includes(p));
  assert.deepEqual(stale, [], 'ledger entries that are gone or now translated: take them off the ledger');
  for (const [p, why] of Object.entries(ledger.pages)) assert.ok(why.trim(), `${p} has a reason on the ledger`);
});
