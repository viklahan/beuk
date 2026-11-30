import 'fake-indexeddb/auto';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import * as Y from 'yjs';
import { BLOBS, bodyFragment, exportBook, importBook, insertSectionsAt, observeMetaKeys, sectionKeys, setMetaValue, getMetaValue, shaOfData } from '@book/editor/index.js';
import { importToDevice, openGeneration, watchBook, type OpenBook } from '../src/book/store';
import en from '../src/generated/packs/en.json';
import stringsMeta from '../src/generated/strings-meta.json';
import { coverEnv, loadClosure, pageToast, setClosureT, type Closure } from '../src/closure/index';
import { coverReady } from '../src/cover/cover';
import { desk } from '../src/environment/page';
import { exportEnter, exportRefusalText, exportRefused, exportReset, exportState, exportUi, loadSerialize } from '../src/export/state';
import { CLOSE_CONTROL, exportGuard } from '../src/export/ExportModal';
import { IMPORT_CLOSE, importGuard } from '../src/import/ImportHost';
import exportMarkup from '../src/generated/export-markup.json';
import printMarkup from '../src/generated/print-markup.json';
import importMarkup from '../src/generated/import-markup.json';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { addPicture } from '../src/pictures/pictures';
import { chopDuplicate, type ChopEnv } from '../src/chapters/chop';

/* Agora Part 0B, Task 7: the studio reads a chapter's body and watches the book on model v3 (a spine Y.Doc plus one
   body Y.Doc per chapter). These guards read the studio's sources (dedupe.test.ts's style): nothing reaches a body or
   the book the old way again. Each allowlist is exact (file and line text): an entry no longer hit is a red too, so a
   list never outgrows what it names. Comments are left out of every scan (a comment naming a pattern is no use of it).
   Each guard is a pure function of the sources, so "the guards' mutations" below prove each one catches the variants
   the Task 7 review found (R36): every variant, injected into a file no allowlist names, turns its guard red. The
   behaviour behind each guard is in the component tests (model-door-ui.test.tsx). */

const ROOT = path.join(import.meta.dirname, '..');
const SRC = path.join(ROOT, 'src');
type Files = Map<string, string>;

/** Every .ts / .tsx under studio/src, generated/ (build output) left out: `studio/src/...` -> its text. */
function sources(dir = SRC, out: Files = new Map()): Files {
  for (const e of readdirSync(dir)) {
    const p = path.join(dir, e);
    if (statSync(p).isDirectory()) {
      if (e !== 'generated') sources(p, out);
    } else if (/\.(ts|tsx)$/.test(e) && !e.endsWith('.d.ts')) out.set('studio/' + path.relative(ROOT, p).split(path.sep).join('/'), readFileSync(p, 'utf8'));
  }
  return out;
}

/** The text with its comments blanked (block and line comments; a `//` inside a string or a regex literal is rare in
 *  these sources and only ever blanks the rest of that line). Line numbers are kept. */
function code(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '))
    .split('\n')
    .map((l) => l.replace(/(^|[^:'"`\\])\/\/.*$/, '$1'))
    .join('\n');
}

/** `file: text` (the line trimmed) for each code line matching `re`, outside the files `skip` names. */
function hits(files: Files, re: RegExp, skip: readonly string[] = []): string[] {
  const out: string[] = [];
  for (const [name, text] of files) {
    if (skip.includes(name)) continue;
    for (const line of code(text).split('\n')) if (re.test(line)) out.push(`${name}: ${line.trim()}`);
  }
  return out;
}
/** How many times `re` (global) matches the code of each file, files with none left out. */
function counts(files: Files, re: RegExp, skip: readonly string[] = []): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [name, text] of files) {
    if (skip.includes(name)) continue;
    const n = (code(text).match(re) ?? []).length;
    if (n) out[name] = n;
  }
  return out;
}

/* ---- the guards (each returns what it finds outside its allowlist; [] / {} is green) ---- */

/** G1: a body through a section map ("body" key, any quotes), a fragment's doc, or the v1 sections array. Allowed: the
 *  three that must use the doc holding their editor's fragment (the hold, the caret keeper, the keystroke rescue:
 *  revision 3 — in v3 that doc is the body doc). */
const G1_ALLOW = ['studio/src/editor/positionMigrations.ts', 'studio/src/editor/caretKeeper.ts', 'studio/src/editor/rescueEditor.ts'];
const g1 = (f: Files) => hits(f, /\bget\(\s*BODY\s*\)|\.get\(\s*['"`]body['"`]\s*\)|\b(fragment|frag|xmlFragment|fragOther)\??\.doc\b|getArray\(\s*(SECTIONS|['"`]sections['"`])\s*\)/, G1_ALLOW);

/** G2 (R10): the v2 body key, the v3 text marker, the hand-unescaping of stored keys, an import of TEXT; and a walk of
 *  a section map (or any map-named value) by hand. Allowed walks: exactly these lines — ProseMirror StepMap.forEach
 *  (its four arguments are changed ranges), arrays of plain sections or texts, and the position-migration store. */
const g2Marker = (f: Files) => [
  ...hits(f, /\bBODY\b|['"`]~text['"`]|startsWith\(\s*['"`]~['"`]\s*\)/),
  ...[...f].filter(([, t]) => /import\s*\{[^}]*\bTEXT\b[^}]*\}\s*from\s*['"]@book\//.test(code(t))).map(([n]) => `${n}: import TEXT`),
];
const G2_WALKS = [
  'studio/src/book/stats.tsx: secs.forEach((s, i) => {', // the stats' plain sections (book format)
  'studio/src/covenant/marks.ts: map.forEach((_os, _oe, ns, ne) => {', // a ProseMirror StepMap
  'studio/src/editor/behaviour.ts: map.forEach((_os, _oe, ns, ne) => {', // a ProseMirror StepMap
  'studio/src/editor/positionMigrations.ts: for (const k of [...m.keys()]) m.delete(k);', // y-tiptap's migration store
  'studio/src/editor/tools.ts: sectionTexts.forEach((x) =>', // the sections' texts (strings)
  // the book viewer (merged from main, #84): plain arrays from exportRun / printRun; studio/src/viewer imports no yjs
  'studio/src/viewer/viewer.ts: book.sections.forEach((s, i) => {', // EbookBook.sections: EbookSection[]
  'studio/src/viewer/viewer.ts: printSecs.forEach((s) => { if (s.n <= pages[pg]!.n) k = s.id; });', // a local PSec[]
  'studio/src/viewer/viewer.ts: printSecs.forEach((s, k) => { if (s.n <= pages[pg]!.n) i = k; });', // a local PSec[]
];
const g2Walk = (f: Files) => hits(f, /\b(m|map|s|\w*[sS]ec(tion)?\w*|\w*[mM]ap)\??\.(keys|entries|values|forEach)\(/).filter((h) => !G2_WALKS.includes(h));

/** G3: a Y.Doc watched by hand ('update', 'updateV2', 'afterTransaction', 'beforeTransaction'; optional chaining too):
 *  the whole book is watched through onBookUpdate / watchBook. The store relays and persists each doc itself; the caret
 *  keeper listens on the doc that holds its editor's fragment (revision 3). A TipTap editor's own events are not a
 *  Y.Doc's (`editor.on`). */
const g3 = (f: Files) => hits(f, /\b(?!editor\b)\w+\??\.on\(\s*['"`](update|updateV2|afterTransaction|beforeTransaction)['"`]/, ['studio/src/book/store.ts', 'studio/src/editor/caretKeeper.ts']);

/** G4: the META map observed or walked by hand — directly, or through a name it was given (`const m = ydoc.getMap(META)`)
 *  — and any `keysChanged` read: a value's nested change is below META (observeMetaKeys names its key). Allowed:
 *  exactly the store's picture-gap walk (it reads each value through fromStored) and two section-map observers. */
const META_GET = /\bgetMap(<[^>]*>)?\(\s*(META|['"`]meta['"`])\s*\)/;
const G4_ALLOW = [
  'studio/src/book/store.ts: for (const [key, v] of spine.getMap<unknown>(META).entries()) {', // pictureGaps, through fromStored
  "studio/src/editor/ChapterEditor.tsx: if (e.keysChanged.has(escKey('type'))) setType(typeOf());", // a section map's own key
  'studio/src/editor/PoemMode.tsx: if (KEYS.some((k) => e.keysChanged.has(k))) sync();', // a section map's own keys
];
function g4(f: Files): string[] {
  const out: string[] = [];
  const WALK = '(observe|observeDeep|unobserve|unobserveDeep|entries|keys|values|forEach)\\(';
  for (const [name, text] of f) {
    const c = code(text);
    const aliases = [...c.matchAll(/(?:const|let|var)\s+(\w+)\s*=\s*[\w.]+\.getMap(?:<[^>]*>)?\(\s*(?:META|['"`]meta['"`])\s*\)/g)].map((m) => m[1]!);
    const res = [new RegExp(META_GET.source + '\\??\\.' + WALK), /\bkeysChanged\b/, ...aliases.map((a) => new RegExp('\\b' + a + '\\??\\.' + WALK))];
    for (const line of c.split('\n')) if (res.some((re) => re.test(line))) out.push(`${name}: ${line.trim()}`);
  }
  return out.filter((h) => !G4_ALLOW.includes(h));
}
/** The ten META observer sites (BookProvider, hooks' useMeta, revision 5's six, GenEditor, StarterBar): each through
 *  observeMetaKeys. */
const META_SITES = [
  'studio/src/book/BookProvider.tsx', 'studio/src/book/hooks.ts', 'studio/src/editor/GenEditor.tsx', 'studio/src/editor/StarterBar.tsx',
  'studio/src/covenant/CovenantDialog.tsx', 'studio/src/cover/CoverRow.tsx', 'studio/src/pictures/ArtRows.tsx', 'studio/src/pictures/SectionImages.tsx',
  'studio/src/style/StyleTab.tsx', 'studio/src/chapters/EveryChapter.tsx',
];

/** G5 (R22): exportBook in studio/src outside the store, counted in code (not comments), file by file, exactly. A copy
 *  that leaves the tab goes through OpenBook.export() / exportOf (arrivalGaps); these read 1.0's state of the open book
 *  in this tab (exportBook itself refuses a chapter whose text has not arrived). */
const G5_EXPECT: Record<string, number> = {
  'studio/src/closure/index.ts': 1, // bookState (display reads pass exportBook's 'mark')
  // (Task 8, R34: the cover code's serializeBook and the export's state, both copies that leave the tab, go through
  // exportOf now: cover.ts holds none, export/state.ts only flushStore's write-back read)
  'studio/src/export/state.ts': 1, // flushStore's read of the book as stored, in this tab (Task 9's flush range)
  'studio/src/import/import.ts': 1, // the import's state
  'studio/src/outline/board.ts': 1, // the board's state (read only while every chapter is here)
  'studio/src/pictures/imagelib.ts': 1, // the library's state (read only while every chapter is here)
  'studio/src/sample/sample.ts': 5, // the sample's fingerprint and sweep; asOpened on a scratch doc
  'studio/src/structure/structure.ts': 1, // runOnBook's state (refused while a chapter is arriving)
};
const g5 = (f: Files) => counts(f, /\bexportBook\(/g, ['studio/src/book/store.ts']);

/** G6 (Task 8; structural since fix round 1, R49): the META map touched directly. A book value is read and written
 *  through the door (getMetaValue, setMetaValue, writeChanges; hooks.ts getMeta / setMeta / setMetaMany), so two
 *  writers' changes to one value merge. Each file is parsed with the TypeScript compiler (comments are no code; a call
 *  split over lines is one call). A reference to the map is `<x>.getMap(<name>)`, `<x>.share.get(<name>)` or
 *  `<x>.get(<name>, <type>)`, where <name> is 'meta', META, or any constant or import alias bound to one of those.
 *  Every binding initialised with a reference (or with another such binding) is an alias, resolved by scope, and every
 *  later use of it is a touch. Each touch (a reference, or a use of an alias) is reported as `file: <its line>`;
 *  allowed: exactly these lines (a multiset: an entry no longer hit is a red too). */
const G6_ALLOW = [
  // ruling R4: the eight inside Task 9's flush ranges (export/state.ts exportFlush's three, each with its stored read;
  // notebook.ts writeNotebook; sample.ts staleSweep), with each use of their aliases. Task 9 rewrites those ranges and
  // empties this part. The six m.has reads in export/state.ts are live key-presence checks (they decide `has:` in the
  // stored reads, and whether a flush removes a key); only sample.ts's `void m;` is dead, kept to hold R4's eight
  // (re-review N-3, review M-5).
  'studio/src/export/state.ts: const m = y.getMap<unknown>(META);', // storedPlans
  'studio/src/export/state.ts: for (const k of PLAN_KEYS) out[k] = m.has(k) ? { has: true, v: getMetaValue(y, k) } : { has: false, v: undefined };',
  'studio/src/export/state.ts: const m = y.getMap<unknown>(META);', // flushPlans
  'studio/src/export/state.ts: } else if (m.has(k)) setMetaValue(y, k, undefined);',
  'studio/src/export/state.ts: const m = y.getMap<unknown>(META);', // storedStore
  'studio/src/export/state.ts: for (const k of STORE_KEYS) out[k] = m.has(k) ? { has: true, v: getMetaValue(y, k) } : { has: false, v: undefined };',
  'studio/src/export/state.ts: const m = y.getMap<unknown>(META);', // flushStore
  'studio/src/export/state.ts: } else if (m.has(k)) setMetaValue(y, k, undefined);',
  'studio/src/export/state.ts: const m = y.getMap<unknown>(META);', // storedPrint
  'studio/src/export/state.ts: for (const k of PRINT_KEYS) out[k] = m.has(k) ? { has: true, v: getMetaValue(y, k) } : { has: false, v: undefined };',
  'studio/src/export/state.ts: const m = y.getMap<unknown>(META);', // flushPrint
  'studio/src/export/state.ts: } else if (m.has(k)) setMetaValue(y, k, undefined);',
  "studio/src/notebook/notebook.ts: const cur = ydoc.getMap<unknown>(META).get('research');", // writeNotebook
  "studio/src/sample/sample.ts: const m = ydoc.getMap<unknown>('meta');", // staleSweep
  'studio/src/sample/sample.ts: void m;',
  // no book value read or written: the store's own housekeeping of the spine (the empty-database check; the picture-gap
  // walk, which must see the stored names that getMetaValue fills in; the collect trigger's transaction filter) and the
  // preview's transaction filter (is a changed type under META)
  'studio/src/book/store.ts: sectionsCount(ydoc) === 0 && ydoc.getMap(META).size === 0 && ydoc.getMap(LAYOUT).size === 0;',
  'studio/src/book/store.ts: for (const [key, v] of spine.getMap<unknown>(META).entries()) {',
  'studio/src/book/store.ts: if (this.stale || this.closed || !tr.local || tr.origin === BLOB_ORIGIN || !changesValues(tr, this.ydoc.getMap(META))) return;',
  'studio/src/preview/preview.ts: const meta = ydoc.getMap(META);',
  'studio/src/preview/preview.ts: while (x !== meta && x._item) x = x._item.parent as Y.AbstractType<unknown>;',
  'studio/src/preview/preview.ts: if (x === meta) return true;',
];

/** The touches of the META map in one source file (see G6), each as `name: <line, trimmed>`. Memoised by the file's
 *  text (the mutation tests change one file at a time). A file that never names META or 'meta' touches nothing. */
const touchCache = new Map<string, string[]>();
function metaTouches(name: string, text: string): string[] {
  if (!/\bMETA\b|['"`]meta['"`]/.test(text)) return [];
  const key = name + '|' + text;
  const hit = touchCache.get(key);
  if (hit) return hit;
  const got = metaTouchesParsed(name, text);
  touchCache.set(key, got);
  return got;
}
function metaTouchesParsed(name: string, text: string): string[] {
  const sf = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true, name.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const lines = code(text).split('\n'); // (a line's text without its comments)
  const lineOf = (n: ts.Node) => `${name}: ${lines[sf.getLineAndCharacterOfPosition(n.getStart(sf)).line]!.trim()}`;
  const strip = (e: ts.Expression): ts.Expression => {
    while (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isNonNullExpression(e) || ts.isSatisfiesExpression(e) || ts.isTypeAssertionExpression(e)) e = e.expression;
    return e;
  };
  // the names bound to the map's name: META itself, `import { META as X }`, `const X = META | 'meta' | <such a name>`
  const names = new Set<string>(['META']);
  const visitAll = (fn: (n: ts.Node) => void) => {
    const go = (n: ts.Node): void => {
      fn(n);
      ts.forEachChild(n, go);
    };
    go(sf);
  };
  visitAll((n) => {
    if (ts.isImportSpecifier(n) && (n.propertyName ?? n.name).text === 'META') names.add(n.name.text);
  });
  const isName = (e: ts.Expression | undefined): boolean => {
    if (!e) return false;
    e = strip(e);
    if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return e.text === 'meta';
    return ts.isIdentifier(e) && names.has(e.text);
  };
  for (let grew = true; grew; ) {
    grew = false;
    visitAll((n) => {
      if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && !names.has(n.name.text) && isName(n.initializer)) {
        names.add(n.name.text);
        grew = true;
      }
    });
  }
  const isRef = (e: ts.Node): e is ts.CallExpression => {
    if (!ts.isCallExpression(e) || !ts.isPropertyAccessExpression(e.expression)) return false;
    const m = e.expression.name.text, on = strip(e.expression.expression);
    if (m === 'getMap') return isName(e.arguments[0]);
    if (m === 'get') return isName(e.arguments[0]) && (e.arguments.length >= 2 || (ts.isPropertyAccessExpression(on) && on.name.text === 'share'));
    return false;
  };
  // the declaration a name resolves to: the nearest enclosing scope that declares it
  const scopeDecl = (scope: ts.Node, id: string): ts.Node | null => {
    let found: ts.Node | null = null;
    const look = (n: ts.Node): void => {
      if (found) return;
      if ((ts.isVariableDeclaration(n) || ts.isParameter(n)) && ts.isIdentifier(n.name) && n.name.text === id) found = n;
      else if (n !== scope && (ts.isFunctionLike(n) || ts.isBlock(n) || ts.isClassLike(n))) return; // an inner scope's own
      ts.forEachChild(n, look);
    };
    if (ts.isFunctionLike(scope)) scope.parameters.forEach(look);
    ts.forEachChild(scope, look);
    return found;
  };
  const declOf = (id: ts.Identifier): ts.Node | null => {
    for (let p: ts.Node | undefined = id.parent; p; p = p.parent) {
      if (ts.isSourceFile(p) || ts.isBlock(p) || ts.isFunctionLike(p) || ts.isForStatement(p) || ts.isForOfStatement(p) || ts.isForInStatement(p) || ts.isCaseBlock(p)) {
        const d = scopeDecl(p, id.text);
        if (d) return d;
      }
    }
    return null;
  };
  const aliases = new Set<ts.Node>();
  const isAliasUse = (e: ts.Expression): boolean => {
    e = strip(e);
    if (!ts.isIdentifier(e) || !aliases.size) return false;
    const d = declOf(e);
    return !!d && aliases.has(d);
  };
  for (let grew = true; grew; ) {
    grew = false;
    visitAll((n) => {
      if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer && !aliases.has(n)) {
        const init = strip(n.initializer);
        if (isRef(init) || isAliasUse(init)) {
          aliases.add(n);
          grew = true;
        }
      }
    });
  }
  const aliasNames = new Set([...aliases].map((d) => ((d as ts.VariableDeclaration).name as ts.Identifier).text));
  const out: string[] = [];
  visitAll((n) => {
    if (isRef(n)) out.push(lineOf(n));
    else if (ts.isIdentifier(n) && aliasNames.has(n.text) && !(ts.isVariableDeclaration(n.parent) && n.parent.name === n) && !(ts.isPropertyAccessExpression(n.parent) && n.parent.name === n)) {
      const d = declOf(n);
      if (d && aliases.has(d)) out.push(lineOf(n));
    }
  });
  return out;
}
const g6 = (f: Files) => [...f].flatMap(([name, text]) => metaTouches(name, text)).sort();

describe('the guards: no studio source reaches a body or the book the old way', () => {
  const F = sources();
  it("G1: no studio source reaches a body through a section map or a fragment's doc", () => {
    expect(g1(F)).toEqual([]);
  });
  it('G2: no studio source walks a section map by hand (R10: sectionFields is the one walker)', () => {
    expect(g2Marker(F)).toEqual([]);
    expect(g2Walk(F)).toEqual([]);
    // each allowed walk is still there (an entry no longer hit is dropped from the list, never left to cover another)
    for (const w of G2_WALKS) expect(hits(F, /./).includes(w), w).toBe(true);
  });
  it("G3: no studio source watches a book's Y.Doc by hand: the whole book through onBookUpdate / watchBook", () => {
    expect(g3(F)).toEqual([]);
  });
  it("G4: no studio source observes or walks the META map by hand: nested values change below it (observeMetaKeys)", () => {
    expect(g4(F)).toEqual([]);
    for (const a of G4_ALLOW) expect(hits(F, /./).includes(a), a).toBe(true);
    for (const s of META_SITES) expect(code(F.get(s)!), s).toMatch(/observeMetaKeys\(/);
  });
  it('G5 (R22): exportBook outside the store only at the exact in-tab readers, counted in code', () => {
    expect(g5(F)).toEqual(G5_EXPECT);
  });
  it('G6 (Task 8): no studio source touches the META map directly, outside the exact allowlist (R4: Task 9 empties its part)', () => {
    expect(g6(F)).toEqual([...G6_ALLOW].sort());
  });
});

describe("the guards' mutations (R36): each variant the review found, injected, turns its guard red", () => {
  const F = sources();
  const TARGET = 'studio/src/book/stats.tsx'; // on no allowlist
  const withLine = (line: string): Files => new Map([...F, [TARGET, F.get(TARGET)! + '\n' + line + '\n']]);
  const cases: [string, (f: Files) => boolean, string][] = [
    ['G1 section.get(BODY)', (f) => g1(f).length > 0, 'const x = section.get(BODY);'],
    ['G1 fragment.doc', (f) => g1(f).length > 0, 'const d = fragment.doc;'],
    ['G1 frag.doc', (f) => g1(f).length > 0, 'const d = frag.doc;'],
    ['G1 frag?.doc', (f) => g1(f).length > 0, 'const d = frag?.doc;'],
    ['G1 .get("body")', (f) => g1(f).length > 0, 'const b = s.get("body");'],
    ["G1 getArray('sections')", (f) => g1(f).length > 0, "const a = y.getArray('sections');"],
    ['G1 getArray(SECTIONS)', (f) => g1(f).length > 0, 'const a = y.getArray(SECTIONS);'],
    ['G2 s.keys()', (f) => g2Walk(f).length > 0, 'for (const k of s.keys()) void k;'],
    ['G2 m.entries()', (f) => g2Walk(f).length > 0, 'for (const [k] of m.entries()) void k;'],
    ['G2 [...secMap.keys()]', (f) => g2Walk(f).length > 0, 'const ks = [...secMap.keys()];'],
    ['G2 section.forEach', (f) => g2Walk(f).length > 0, 'section.forEach((v, k) => void k);'],
    ["G2 '~text'", (f) => g2Marker(f).length > 0, "const t = m.get('~text');"],
    ['G2 BODY', (f) => g2Marker(f).length > 0, 'if (k === BODY) void k;'],
    ["G2 startsWith('~')", (f) => g2Marker(f).length > 0, "const u = k.startsWith('~') ? k.slice(1) : k;"],
    ["G3 ydoc.on('update')", (f) => g3(f).length > 0, "ydoc.on('update', f);"],
    ["G3 doc?.on('update')", (f) => g3(f).length > 0, "doc?.on('update', f);"],
    ["G3 this.ydoc.on('afterTransaction')", (f) => g3(f).length > 0, "this.ydoc.on('afterTransaction', f);"],
    ["G3 ydoc.on('updateV2')", (f) => g3(f).length > 0, "ydoc.on('updateV2', f);"],
    ['G4 getMap(META).observe', (f) => g4(f).length > 0, 'ydoc.getMap(META).observe(f);'],
    ["G4 const mm = getMap('meta'); mm.observe", (f) => g4(f).length > 0, "const mm = ydoc.getMap('meta'); mm.observe(f);"],
    ["G4 getMap('meta').observeDeep", (f) => g4(f).length > 0, "ydoc.getMap('meta').observeDeep(f);"],
    ['G4 const m = getMap(META); m.entries()', (f) => g4(f).length > 0, 'const m2 = ydoc.getMap<unknown>(META); for (const e of m2.entries()) void e;'],
    ['G4 keysChanged', (f) => g4(f).length > 0, 'const on = (e: { keysChanged: Set<string> }) => e.keysChanged;'],
    ['G5 a new exportBook(ydoc)', (f) => JSON.stringify(g5(f)) !== JSON.stringify(G5_EXPECT), 'const b = exportBook(ydoc);'],
    ['G6 getMap(META).get', (f) => JSON.stringify(g6(f)) !== JSON.stringify([...G6_ALLOW].sort()), "const v = ydoc.getMap(META).get('images');"],
    ["G6 getMap<unknown>('meta').set", (f) => JSON.stringify(g6(f)) !== JSON.stringify([...G6_ALLOW].sort()), "ydoc.getMap<unknown>('meta').set('audio', {});"],
    ['G6 getMap(META).has', (f) => JSON.stringify(g6(f)) !== JSON.stringify([...G6_ALLOW].sort()), "if (y.getMap(META).has('bible')) void 0;"],
    ['G6 getMap(META).delete', (f) => JSON.stringify(g6(f)) !== JSON.stringify([...G6_ALLOW].sort()), 'y.getMap( META ).delete(k);'],
    // R49: the review's variants (task-8-review.md I-3)
    ['G6 a getMap call split over lines', (f) => JSON.stringify(g6(f)) !== JSON.stringify([...G6_ALLOW].sort()), `const v = ydoc
  .getMap(
    META,
  )
  .get('images');`],
    ["G6 ydoc.get('meta', Y.Map)", (f) => JSON.stringify(g6(f)) !== JSON.stringify([...G6_ALLOW].sort()), "ydoc.get('meta', Y.Map).set('x', 1);"],
    ["G6 ydoc.share.get('meta')", (f) => JSON.stringify(g6(f)) !== JSON.stringify([...G6_ALLOW].sort()), "const sh = ydoc.share.get('meta');"],
    ['G6 a renamed constant', (f) => JSON.stringify(g6(f)) !== JSON.stringify([...G6_ALLOW].sort()), `const NAME = META;
const v2 = ydoc.getMap(NAME);`],
    ["G6 a renamed 'meta' string", (f) => JSON.stringify(g6(f)) !== JSON.stringify([...G6_ALLOW].sort()), `const KEY = 'meta';
const v3 = ydoc.getMap<unknown>(KEY);`],
    ['G6 an import alias of META', (f) => JSON.stringify(g6(f)) !== JSON.stringify([...G6_ALLOW].sort()), `import { META as M0 } from '@book/editor/index.js';
void ydoc.getMap(M0).size;`],
    ['G6 an alias of an alias, written through', (f) => JSON.stringify(g6(f)) !== JSON.stringify([...G6_ALLOW].sort()), `function f9(ydoc: Y.Doc) {
  const a1 = ydoc.getMap(META);
  const a2 = a1;
  a2.delete('x');
}`],
  ];
  it('the unmutated sources are green on every guard', () => {
    expect([g1(F), g2Marker(F), g2Walk(F), g3(F), g4(F)].every((x) => x.length === 0)).toBe(true);
    expect(g5(F)).toEqual(G5_EXPECT);
    expect(g6(F)).toEqual([...G6_ALLOW].sort());
  });
  it("R49: a raw write through an allowed alias turns G6 red (the review's flushPlans probe, storedPlans, sample's alias)", () => {
    const allow = JSON.stringify([...G6_ALLOW].sort());
    const st = 'studio/src/export/state.ts', sm = 'studio/src/sample/sample.ts';
    const with1 = (file: string, from: string, to: string): Files => {
      const t0 = F.get(file)!;
      expect(t0.includes(from), from).toBe(true);
      return new Map([...F, [file, t0.replace(from, to)]]);
    };
    // the very line this task removed, put back in flushPlans
    expect(JSON.stringify(g6(with1(st, '} else if (m.has(k)) setMetaValue(y, k, undefined);', '} else if (m.has(k)) m.delete(k);')))).not.toBe(allow);
    // a write added through storedPlans' alias
    expect(JSON.stringify(g6(with1(st, '  const out: Stored = {};', `  const out: Stored = {};
  m.set('audio', {});`)))).not.toBe(allow);
    // a write through sample.ts's alias in place of its `void m`
    expect(JSON.stringify(g6(with1(sm, 'void m;', "m.set('cover', {});")))).not.toBe(allow);
    // a comment naming the pattern is no use of it
    expect(JSON.stringify(g6(with1(sm, 'void m;', 'void m; // ydoc.getMap(META).set(k, v)')))).toBe(allow);
    // another binding named `m` elsewhere in the file is not the alias
    expect(JSON.stringify(g6(new Map([...F, [sm, F.get(sm)! + `
export function other9(m: Map<string, number>) {
  m.set("x", 1);
}
`]])))).toBe(allow);
  });
  it('a META read moved out of an allowlisted line, or a second one added there, turns G6 red', () => {
    const nb = 'studio/src/notebook/notebook.ts';
    const less = new Map([...F, [nb, F.get(nb)!.replace("ydoc.getMap<unknown>(META).get('research')", "getMetaValue(ydoc, 'research')")]]);
    expect(JSON.stringify(g6(less))).not.toBe(JSON.stringify([...G6_ALLOW].sort()));
    const st = 'studio/src/export/state.ts';
    const more = new Map([...F, [st, F.get(st)! + '\nconst m = y.getMap<unknown>(META);\n']]);
    expect(JSON.stringify(g6(more))).not.toBe(JSON.stringify([...G6_ALLOW].sort()));
  });
  for (const [name, red, line] of cases) it(`${name} → red`, () => expect(red(withLine(line))).toBe(true));
  it('a comment naming a pattern is not a use of it (G5 counts code)', () => {
    expect(JSON.stringify(g5(withLine('// exportBook(ydoc) in a comment')))).toBe(JSON.stringify(G5_EXPECT));
    expect(g3(withLine("/* ydoc.on('update', f) */"))).toEqual([]);
  });
  it('a call moved out of an allowlisted file, or added to one, turns G5 red', () => {
    const board = 'studio/src/outline/board.ts';
    const less = new Map([...F, [board, F.get(board)!.replace('exportBook(ydoc)', 'exportOfX(ydoc)')]]);
    expect(JSON.stringify(g5(less))).not.toBe(JSON.stringify(G5_EXPECT));
    const more = new Map([...F, [board, F.get(board)! + '\nconst again = exportBook(ydoc);\n']]);
    expect(JSON.stringify(g5(more))).not.toBe(JSON.stringify(G5_EXPECT));
  });
});

const BOOK = () => ({
  meta: { title: 'Door', author: 'A', language: 'en' },
  images: [],
  sections: [
    { id: 's1', kind: 'body', type: 'chapter', number: '1', title: 'One', content: 'First words.' },
    { id: 's2', kind: 'body', type: 'chapter', number: '2', title: 'Two', content: 'Second words.' },
  ],
});

describe('watchBook: one subscription for the spine and every body', () => {
  it('typing in a chapter reaches the watcher with the chapter\'s key; a value change with the spine\'s', () => {
    const y = new Y.Doc();
    importBook(BOOK(), y);
    const seen: string[] = [];
    const off = watchBook(y, (k) => seen.push(k));
    const [k1] = sectionKeys(y);
    const frag = bodyFragment(y, k1!)!;
    (frag.get(0) as Y.XmlElement).insert(0, [new Y.XmlText('x')]);
    setMetaValue(y, 'meta', { ...(getMetaValue(y, 'meta') as object), title: 'Door, again' });
    expect(seen).toEqual([k1, '']);
    off();
    (frag.get(0) as Y.XmlElement).insert(0, [new Y.XmlText('y')]);
    expect(seen).toEqual([k1, '']);
  });
});

describe('observeMetaKeys sees what a shallow META observer misses', () => {
  it("a nested change (meta.title, an element inserted into images) names its top-level key", () => {
    const y = new Y.Doc();
    importBook(BOOK(), y);
    const got: string[][] = [];
    const shallow: string[][] = [];
    const off = observeMetaKeys(y, (keys) => got.push([...keys].sort()));
    const m = y.getMap('meta');
    const sh = (e: Y.YMapEvent<unknown>) => shallow.push([...e.keysChanged].map(String));
    m.observe(sh);
    setMetaValue(y, 'meta', { ...(getMetaValue(y, 'meta') as object), title: 'T' });
    setMetaValue(y, 'images', [{ id: 'i1', name: 'p', data: 'data:image/png;base64,iVBORw0KGgo=' }]);
    m.unobserve(sh);
    off();
    expect(got).toEqual([['meta'], ['images']]);
    expect(shallow).toEqual([]); // what every observer this task moved would have missed
  });
});

/* ---- Task 8: the writes through the door merge (two OpenBooks of one generation: two tabs on one device) ---- */

describe('Task 8: two tabs write one value at once, through the door: both changes stay', () => {
  type Rec = Record<string, unknown>;
  let c: Closure;
  const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: stringsMeta.pluralForms as PluralForms }, 'en', k, p);
  beforeAll(async () => {
    c = await loadClosure();
    setClosureT(t);
  });
  const open: OpenBook[] = [];
  afterEach(async () => {
    for (const b of open.splice(0)) await b.close();
    localStorage.clear();
    for (const d of await indexedDB.databases()) {
      if (!d.name) continue;
      await new Promise<void>((res) => {
        const r = indexedDB.deleteDatabase(d.name!);
        r.onsuccess = r.onerror = r.onblocked = () => res();
      });
    }
  });
  /** Tab A (the book imported) and tab B (the same generation opened from the device), each relaying to the other. */
  async function twoTabs(doc: Rec): Promise<[OpenBook, OpenBook]> {
    const a = await importToDevice(doc);
    open.push(a);
    const b = await openGeneration(a.id, a.epoch, { remember: false });
    if (!b) throw new Error('tab B did not open');
    open.push(b);
    return [a, b];
  }
  async function until(ok: () => boolean, what: string): Promise<void> {
    for (let i = 0; i < 400; i++) {
      if (ok()) return;
      await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error(`timed out waiting for ${what}`);
  }
  /** Canonical base64 of n bytes (long enough for the picture store to name it). */
  function bytes(n: number, seed: number): string {
    const u = new Uint8Array(n);
    let x = (seed * 2654435761) >>> 0;
    for (let i = 0; i < n; i++) {
      x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0;
      u[i] = x & 255;
    }
    return btoa(String.fromCharCode(...u));
  }
  const ids = (y: Y.Doc): string[] => ((getMetaValue(y, 'images') as Rec[] | undefined) ?? []).map((im) => String(im.id)).sort();

  it('adding a picture in two OpenBooks at once keeps both (pictures.ts through the door), with the one already there', async () => {
    const kept = { id: 'p0', name: 'kept.png', mediaType: 'image/png', data: bytes(1500, 1) };
    const [a, b] = await twoTabs({ ...BOOK(), images: [kept] });
    const pa = { id: 'pA', name: 'a.png', mediaType: 'image/png', ext: 'png', data: bytes(1600, 2) };
    const pb = { id: 'pB', name: 'b.png', mediaType: 'image/png', ext: 'png', data: bytes(1700, 3) };
    // at once: both writes in one synchronous run, before either tab's channel message is delivered
    addPicture(c, a.ydoc, pa as never);
    addPicture(c, b.ydoc, pb as never);
    await until(() => ids(a.ydoc).length === 3 && ids(b.ydoc).length === 3, 'both tabs to hold three pictures');
    for (const y of [a.ydoc, b.ydoc]) {
      expect(ids(y)).toEqual(['p0', 'pA', 'pB']);
      const out = exportBook(y).images as Rec[];
      expect(out.map((im) => im.data)).toEqual([kept.data, ...(out[1]!.id === 'pA' ? [pa.data, pb.data] : [pb.data, pa.data])]);
    }
    expect(JSON.stringify(exportBook(a.ydoc))).toBe(JSON.stringify(exportBook(b.ydoc)));
  });

  it("chop's audio include for two sections at once: both flags (a duplicate in each tab)", async () => {
    const doc = {
      ...BOOK(),
      sections: [...BOOK().sections, { id: 's3', kind: 'body', type: 'chapter', number: '3', title: 'Three', content: 'Third words.' }],
      audio: { include: { s1: false, s2: true, s3: true } },
    };
    const [a, b] = await twoTabs(doc);
    const env = (y: Y.Doc): ChopEnv => ({ c, ydoc: y, t: t as ChopEnv['t'], activeId: null });
    const da = chopDuplicate(env(a.ydoc), 's1');
    const db = chopDuplicate(env(b.ydoc), 's2');
    expect(da && db).toBeTruthy();
    const copyA = String(da!.rec.data.copyId), copyB = String(db!.rec.data.copyId);
    const include = (y: Y.Doc) => ((getMetaValue(y, 'audio') as Rec | undefined)?.include ?? {}) as Rec;
    await until(() => Object.keys(include(a.ydoc)).length === 5 && Object.keys(include(b.ydoc)).length === 5, 'both copies flagged in both tabs');
    for (const y of [a.ydoc, b.ydoc]) expect(include(y)).toEqual({ s1: false, s2: true, s3: true, [copyA]: false, [copyB]: true });
  });

  it("R50: the close controls the guards let through are exactly the markup's own: data-i18n '<x>.close' in the export and print dialogs, the report's and the summary's close in the import's", () => {
    const ids = (html: string, sel: string): string[] => {
      const t0 = document.createElement('template');
      t0.innerHTML = html;
      return [...t0.content.querySelectorAll(sel)].map((el) => el.id).sort();
    };
    const exp = Object.values(exportMarkup).filter((v): v is string => typeof v === 'string').join('');
    const pr = Object.values(printMarkup).filter((v): v is string => typeof v === 'string').join('');
    expect(ids(exp + pr, CLOSE_CONTROL)).toEqual(['btnAcxClose', 'btnCloseExport', 'btnCloseInspector', 'btnClosePrint', 'btnClosePrintView', 'btnCloseStore', 'btnMsClose']);
    const imp = Object.values(importMarkup).filter((v): v is string => typeof v === 'string').join('');
    expect(ids(imp, IMPORT_CLOSE)).toEqual(['btnImportSummaryClose', 'btnIrClose']);
  });

  it('R47 / R50: while a chapter is on its way the guards stop an action (cancelled) and let the writer leave: Close by click, Enter or Space, the backdrop, Escape, Tab — export, print and import dialogs', async () => {
    await loadSerialize();
    const y = new Y.Doc();
    importBook(BOOK(), y);
    const other = new Y.Doc();
    Y.applyUpdate(other, Y.encodeStateAsUpdate(y));
    const sent: Uint8Array[] = [];
    other.on('update', (u: Uint8Array) => sent.push(u));
    insertSectionsAt(other, 2, [{ id: 's3', kind: 'body', type: 'chapter', title: 'Three', content: 'Elsewhere.' }]);
    Y.applyUpdate(y, sent[0]!); // the spine's update only: Three has not arrived
    desk.ydoc = y;
    const toast0 = exportUi.toast, page0 = pageToast.fn;
    exportUi.toast = () => undefined;
    pageToast.fn = () => undefined;
    const offs: (() => void)[] = [];
    // false = the event was cancelled (stopped before 1.0's listener; an Enter cancelled is a button never pressed)
    const fire = (el: Element, ev: Event): boolean => el.dispatchEvent(ev);
    const key = (k: string) => new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
    const click = () => new MouseEvent('click', { bubbles: true, cancelable: true });
    try {
      exportReset();
      const dialogs: [string, string, (r: HTMLElement) => () => void, string][] = [
        ...(['modal', 'inspector', 'acx', 'ms', 'store'] as const).map((k) => [`export ${k}`, (exportMarkup as Record<string, string>)[k]!, exportGuard, CLOSE_CONTROL] as [string, string, (r: HTMLElement) => () => void, string]),
        ...(['print', 'view'] as const).map((k) => [`print ${k}`, (printMarkup as Record<string, string>)[k]!, exportGuard, CLOSE_CONTROL] as [string, string, (r: HTMLElement) => () => void, string]),
        ['import report', (importMarkup as Record<string, string>).report!, importGuard, IMPORT_CLOSE],
      ];
      for (const [name, html, guard, close] of dialogs) {
        const host = document.createElement('div');
        host.innerHTML = html;
        document.body.appendChild(host);
        const root = host.firstElementChild as HTMLElement;
        offs.push(guard(root), () => host.remove());
        const closer = root.querySelector(close)!;
        const action = [...root.querySelectorAll('button')].find((b) => !b.matches(close))!;
        expect(closer, name).toBeTruthy();
        expect(action, name).toBeTruthy();
        expect(fire(action, click()), `${name}: an action is stopped`).toBe(false);
        expect(fire(closer, click()), `${name}: Close by click`).toBe(true);
        expect(fire(root, click()), `${name}: the backdrop`).toBe(true);
        if (guard === exportGuard) {
          // (the import's guard sees clicks only: its keys reach the dialog stack untouched)
          expect(fire(action, key('Enter')), `${name}: Enter on an action is stopped`).toBe(false);
          expect(fire(closer, key('Enter')), `${name}: Enter on Close`).toBe(true);
          expect(fire(closer, key(' ')), `${name}: Space on Close`).toBe(true);
          expect(fire(action, key('Escape')), `${name}: Escape`).toBe(true);
          expect(fire(action, key('Tab')), `${name}: Tab`).toBe(true);
        }
      }
      expect(exportRefused()).not.toBeNull(); // the export's entry was refused throughout
    } finally {
      offs.forEach((f) => f());
      exportUi.toast = toast0;
      pageToast.fn = page0;
      desk.ydoc = null;
      exportReset();
    }
  });

  it("R34: the export's state and the cover's serializeBook refuse a held picture whose bytes went, and a chapter not arrived (the writer's reason); once here, both carry the book", () => {
    const data = bytes(3000, 9);
    const sha = shaOfData(data)!;
    const pic = { id: 'p1', name: 'cover.png', mediaType: 'image/png', data };
    const y = new Y.Doc();
    importBook({ ...BOOK(), images: [pic] }, y);
    coverReady(c);
    desk.ydoc = y;
    try {
      exportReset();
      expect(exportEnter()).not.toBeNull();
      expect(JSON.stringify(coverEnv.serializeBook())).toBe(JSON.stringify({ formatVersion: 1, ...exportBook(y) }));
      // a collect's delete reached this tab, then the name came back without its bytes (R15/R20's window)
      y.transact(() => {
        setMetaValue(y, 'images', []);
        y.getMap(BLOBS).delete(sha);
      });
      setMetaValue(y, 'images', [{ ...pic, data: 'beuk-pic:' + sha }]);
      expect(exportEnter()).toBeNull();
      expect(exportRefused()!.pictures.map((p) => p.name)).toEqual(['cover.png']);
      expect(exportRefusalText(exportRefused()!)).toBe(t('next.notArrivedWait', { what: 'cover.png' }));
      expect(() => coverEnv.serializeBook()).toThrow(t('next.notArrived', { what: 'cover.png' }));
      // the bytes come back (the namer's repair): both carry the picture with its bytes
      y.getMap(BLOBS).set(sha, { mediaType: 'image/png', data });
      expect(exportEnter()).not.toBeNull();
      expect(exportRefused()).toBeNull();
      expect(((exportState() as unknown as Rec).images as Rec[])[0]!.data).toBe(data);
      expect(((coverEnv.serializeBook().images as Rec[])[0]!).data).toBe(data);
      // another tab's chapter, its spine update first
      const other = new Y.Doc();
      Y.applyUpdate(other, Y.encodeStateAsUpdate(y));
      const sent: Uint8Array[] = [];
      other.on('update', (u: Uint8Array) => sent.push(u));
      insertSectionsAt(other, 2, [{ id: 's3', kind: 'body', type: 'chapter', title: 'Three', content: 'Elsewhere.' }]);
      Y.applyUpdate(y, sent[0]!);
      expect(exportEnter()).toBeNull();
      expect(exportRefused()!.sections.map((s) => s.title)).toEqual(['Three']);
      expect(() => coverEnv.serializeBook()).toThrow(t('next.notArrived', { what: 'Three' }));
    } finally {
      desk.ydoc = null;
      exportReset();
    }
  });
});

describe("exportBook's display read (R35a)", () => {
  it("a chapter whose text has not arrived: refused by default; 'mark' gives its fields, no content, pending: true", async () => {
    const { exportBook, insertSectionsAt, PENDING, BookExportError } = await import('@book/editor/index.js');
    const y = new Y.Doc();
    importBook(BOOK(), y);
    const other = new Y.Doc();
    Y.applyUpdate(other, Y.encodeStateAsUpdate(y));
    const sent: Uint8Array[] = [];
    other.on('update', (u: Uint8Array) => sent.push(u));
    insertSectionsAt(other, 2, [{ id: 's3', kind: 'body', type: 'chapter', title: 'Three', content: 'Elsewhere.' }]);
    Y.applyUpdate(y, sent[0]!); // the spine's update only
    expect(() => exportBook(y)).toThrow(BookExportError);
    const shown = exportBook(y, { pending: 'mark' }).sections as Record<string, unknown>[];
    expect(shown.map((s) => s.id)).toEqual(['s1', 's2', 's3']);
    expect(shown[2]).toEqual({ id: 's3', kind: 'body', type: 'chapter', title: 'Three', [PENDING]: true });
    expect(shown[0]!.content).toBe('First words.');
  });
});
