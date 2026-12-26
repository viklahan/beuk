#!/usr/bin/env node
/* npm run engine — write the engine modules that moved out of client/index.html (docs/engine-extraction-plan.md)
   back into the page as generated blocks, from their TypeScript source.

     node tools/engine/engine.mjs            rewrite every stale block of client/index.html
     node tools/engine/engine.mjs --check    exit 1 if a block is stale (writes nothing)

   Why the page still carries them: 1.0's page is a classic script, and every closure (the server's EPUB build,
   src/book/epub/closure.ts; the 2.0 studio's, studio/scripts/extract-closure.mjs) lifts the engine's declarations out
   of that script by name. A module written back as an ordinary top-level function keeps every one of them working
   unchanged, as the string blocks do (`npm run strings`). The TypeScript file is the source; the block is never edited
   by hand. tests/engine-generated.test.ts fails while a block is stale.

   How a module becomes the block: each exported function's own text, its `export` and its type annotations cut out
   and nothing else touched (comments, line breaks and every literal stay exactly as written), indented as the page's
   script is. Two checks hold the cut: V8 must parse the result as plain JavaScript (no type syntax left), and
   TypeScript must emit the same JavaScript for it as for the source (nothing but types was cut).

   A module must be self-contained: no import, and at run time nothing but the exported function declarations it
   names (type aliases are fine). The generator refuses anything else, so a module can't quietly depend on a page
   global the closures would not lift beside it, and refuses TypeScript it does not know how to cut (generics,
   non-null assertions, enums…) rather than guess. Each block sits between its markers:

     /* ==== BEUK:generated:<id> — … ==== *\/
     function …
     /* ==== /BEUK:generated:<id> ==== *\/

   The HTML is read and written as UTF-8 and is untouched outside the blocks. */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import ts from 'typescript';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const HTML_PATH = path.join(REPO, 'client', 'index.html');

/** The modules, each with the function declarations it hands the page. */
export const MODULES = [
  { id: 'bookcss', source: 'src/book/css/bookCss.ts', exports: ['dropcapSize', 'composeBookCss'] },
  {
    id: 'docx', source: 'src/book/docx/docx.ts',
    exports: ['composeDocxNumberingXml', 'composeDocxDocumentStart', 'composeDocxTitlePage', 'docxTocListed', 'docxTocMarks', 'docxMarkSection', 'composeDocxDocumentSection', 'composeDocxSectionBody', 'composeDocxDocumentEnd', 'docxParaLookOf', 'docxBookSpacing',
      'composeDocxStylesXml', 'composeDocxDocumentRelsXml', 'composeDocxFiles', 'indicHeadWords', 'headNumLine', 'chapterNumShown'],
  },
];

const INDENT = '      ';
export const openMarker = (m) => `${INDENT}/* ==== BEUK:generated:${m.id} — from ${m.source} by \`npm run engine\`; never edit here ==== */`;
export const closeMarker = (m) => `${INDENT}/* ==== /BEUK:generated:${m.id} ==== */`;

/** The JavaScript TypeScript emits for `code`, printed without comments and without the parentheses the source wrote
 *  (TypeScript drops a pair that only held an `as`; the printer puts back every pair the meaning needs), so the cut
 *  text and the source compare equal exactly when only types were cut. */
export const emit = (code) => {
  const js = ts.transpileModule(code, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, removeComments: true, newLine: ts.NewLineKind.LineFeed },
  }).outputText;
  const unparen = (ctx) => (root) => {
    const visit = (n) => (ts.isParenthesizedExpression(n) ? visit(n.expression) : ts.visitEachChild(n, visit, ctx));
    return ts.visitNode(root, visit);
  };
  const sf = ts.createSourceFile('emit.js', js, ts.ScriptTarget.ES2022, true, ts.ScriptKind.JS);
  return ts.createPrinter({ removeComments: true }).printFile(ts.transform(sf, [unparen]).transformed[0]);
};

/** `fn`'s text with its type syntax cut out: [start, end) ranges of the source, nothing else changed. */
function stripTypes(fn, sf, where) {
  const cuts = [];
  const visit = (n) => {
    // `name: T`, `name?: T`, `name!: T`: from the end of the name (an optional's `?` goes with its type)
    if ((ts.isParameter(n) || ts.isVariableDeclaration(n)) && n.type) cuts.push([n.name.end, n.type.end]);
    else if (ts.isAsExpression(n) || ts.isSatisfiesExpression(n)) cuts.push([n.expression.end, n.end]);
    else if (ts.isTypeAssertionExpression(n) || ts.isNonNullExpression(n) || ts.isTypeParameterDeclaration(n) || ts.isExpressionWithTypeArguments(n)
      || ((ts.isCallExpression(n) || ts.isNewExpression(n)) && n.typeArguments)) {
      throw new Error(`engine: ${where}: ${ts.SyntaxKind[n.kind]} at "${n.getText(sf).slice(0, 60)}" is TypeScript the generator does not cut; write it without`);
    }
    if (ts.isFunctionLike(n) && n.type) {
      const close = n.getChildren(sf).find((c) => c.kind === ts.SyntaxKind.CloseParenToken);
      if (!close) throw new Error(`engine: ${where}: a return type without its parameter list`);
      cuts.push([close.end, n.type.end]);
    }
    if (n.type && ts.isTypeNode(n.type)) {
      // the type itself is cut whole: don't walk into it
      ts.forEachChild(n, (c) => { if (c !== n.type) visit(c); });
      return;
    }
    if (ts.isAsExpression(n) || ts.isSatisfiesExpression(n)) { visit(n.expression); return; }
    ts.forEachChild(n, visit);
  };
  visit(fn);
  cuts.sort((x, y) => x[0] - y[0]);
  const start = fn.getStart(sf);
  let out = '', at = start;
  for (const [a, b] of cuts) {
    if (a < at) throw new Error(`engine: ${where}: overlapping type cuts`);
    out += sf.text.slice(at, a);
    at = b;
  }
  return out + sf.text.slice(at, fn.end);
}

/** The module's functions as the page's script carries them. */
export function compileModule(m, source = readFileSync(path.join(REPO, m.source), 'utf8')) {
  const sf = ts.createSourceFile(m.source, source, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
  const found = [];
  const parts = [];
  for (const st of sf.statements) {
    if (ts.isTypeAliasDeclaration(st) || ts.isInterfaceDeclaration(st)) continue;
    const mods = ts.canHaveModifiers(st) ? ts.getModifiers(st) || [] : [];
    const exported = mods.some((k) => k.kind === ts.SyntaxKind.ExportKeyword);
    if (ts.isFunctionDeclaration(st) && st.name && st.body && exported && mods.length === 1 && m.exports.includes(st.name.text)) {
      const where = `${m.source} ${st.name.text}`;
      const text = stripTypes(st, sf, where);
      if (!text.startsWith('export function ')) throw new Error(`engine: ${where} must be a plain \`export function\``);
      const js = text.slice('export '.length);
      try {
        new vm.Script(js, { filename: m.source });
      } catch (e) {
        throw new Error(`engine: ${where}: what is left after cutting the types is not JavaScript: ${e.message}`);
      }
      if (emit(js) !== emit(st.getText(sf).slice('export '.length))) throw new Error(`engine: ${where}: cutting the types changed the code`);
      // indenting for the page would change a template literal that spans lines
      const walk = (n) => {
        if ((ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateExpression(n)) && n.getText(sf).includes('\n')) throw new Error(`engine: ${where}: a template literal spans lines, and indenting it for the page would change its text; use a string`);
        ts.forEachChild(n, walk);
      };
      walk(st);
      found.push(st.name.text);
      parts.push(js);
      continue;
    }
    throw new Error(`engine: ${m.source} must hold only the exported functions ${m.exports.join(', ')} (and types); it also has: ${st.getText(sf).split('\n')[0].slice(0, 100)}`);
  }
  const missing = m.exports.filter((n) => !found.includes(n));
  if (missing.length) throw new Error(`engine: ${m.source} no longer exports ${missing.join(', ')}`);
  return parts.join('\n').split('\n').map((l) => (l ? INDENT + l : l)).join('\n');
}

/** The page with every module's block written from its source. */
export function regenerate(html = readFileSync(HTML_PATH, 'utf8'), compile = compileModule) {
  let out = html;
  for (const m of MODULES) {
    const o = openMarker(m) + '\n', c = '\n' + closeMarker(m) + '\n';
    const a = out.indexOf(o), b = out.indexOf(c, a);
    if (a < 0 || b < 0) throw new Error(`engine: client/index.html has no block BEUK:generated:${m.id} (its two marker lines)`);
    if (out.indexOf(o, a + 1) >= 0) throw new Error(`engine: client/index.html has two blocks BEUK:generated:${m.id}`);
    out = out.slice(0, a) + o + compile(m) + out.slice(b);
  }
  return out;
}

function main(argv) {
  const html = readFileSync(HTML_PATH, 'utf8');
  const out = regenerate(html);
  if (out === html) { console.log('engine: client/index.html is up to date'); return 0; }
  if (argv.includes('--check')) {
    console.error('engine: client/index.html is stale — run `npm run engine` and commit the result');
    return 1;
  }
  writeFileSync(HTML_PATH, out);
  console.log('engine: client/index.html regenerated');
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
