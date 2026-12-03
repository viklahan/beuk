import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import { HTML_PATH, MODULES, closeMarker, compileModule, emit, openMarker, regenerate } from '../tools/engine/engine.mjs';
import { composeBookCss, type BookCssInput } from '../src/book/css/bookCss.js';

/*
 * Engine modules moved out of client/index.html keep their source in src/ and
 * are written back into the page as generated blocks by `npm run engine`
 * (tools/engine/engine.mjs, docs/engine-extraction-plan.md step 2). These
 * hold the two together, as tests/strings-roundtrip.test.ts does for the
 * strings: the committed page is exactly what the sources generate (CI's
 * stale-block check), the block's code is the module's, and the generator
 * refuses what it can't carry faithfully.
 */

const html = readFileSync(HTML_PATH, 'utf8');
const block = (m: { id: string }) => {
  const o = openMarker(m) + '\n', c = '\n' + closeMarker(m) + '\n';
  const a = html.indexOf(o);
  return html.slice(a + o.length, html.indexOf(c, a));
};

test('client/index.html is exactly what the engine modules generate (run `npm run engine` if this fails)', () => {
  const out = regenerate(html);
  if (out !== html) {
    let i = 0;
    while (i < out.length && out[i] === html[i]) i++;
    assert.fail(`index.html differs from the generated page from line ${html.slice(0, i).split('\n').length}: committed ${JSON.stringify(html.slice(i, i + 80))}, generated ${JSON.stringify(out.slice(i, i + 80))}`);
  }
});

test('every block emptied, the page regenerates byte for byte from the modules alone', () => {
  let blank = html;
  for (const m of MODULES) {
    const o = openMarker(m) + '\n';
    const a = blank.indexOf(o) + o.length;
    blank = blank.slice(0, a) + blank.slice(blank.indexOf('\n' + closeMarker(m) + '\n', a));
  }
  assert.ok(!blank.includes('function composeBookCss('));
  assert.equal(regenerate(blank), html);
});

test('a hand edit inside a block is caught and put back', () => {
  const at = html.indexOf('S + ".dedication { text-align: center;');
  assert.ok(at > 0);
  const edited = html.slice(0, at) + html.slice(at).replace('padding-top: 20%', 'padding-top: 21%');
  assert.notEqual(regenerate(edited), edited);
  assert.equal(regenerate(edited), html);
});

test('the block is the module: its function, run in a plain context, makes what the TypeScript module makes', () => {
  const ctx = vm.createContext({});
  vm.runInContext(block(MODULES[0]!), ctx);
  const inks = [{ hex: '#1f4e8c', dark: '#8fb4ea', rule: 'solid' }, { hex: '#8c1f3a', dark: '#e89aae', rule: 'double' }];
  for (const scope of ['', '.fc-page', '.zen-book'])
    for (const rtl of [false, true]) {
      const input: BookCssInput = {
        scope, theme: { fontSize: 18, paraMode: rtl ? 'block' : 'indent', justify: !rtl, hyphens: rtl, dropDepth: 3 },
        sections: [{ content: '#### deep', epigraph: { text: 'e' } }], bodyFf: 'B', headFf: 'H', leading: 1.6, rtl, wholePlate: rtl, noBackdrops: !rtl,
        insertCardLook: 'L', marginInks: inks, chapterTitleEm: { base: 1.85, small: 1.45, editorial: 2.05 },
        marginColumn: scope ? ['MC'] : [], headerRules: ['HD'], fineTuneRules: ['FT'], displayRules: ['DF'], colourRules: ['CO'],
      };
      assert.equal(vm.runInContext('composeBookCss', ctx)(input), composeBookCss(input), `${scope || '(file)'} rtl=${rtl}`);
    }
});

test('the generator cuts only types, and refuses what it cannot carry', () => {
  const m = { id: 'x', source: 'x.ts', exports: ['f'] };
  const ok = 'type T = { a: number };\n/** doc */\nexport function f(x: T, y?: string): string {\n  const n: number = (x as T).a; // keep\n  return "s: " + n + y + `t`;\n}\n';
  // the types go, the rest stays as written: the comment, the parentheses, the one-line template literal
  assert.equal(compileModule(m, ok), '      function f(x, y) {\n        const n = (x).a; // keep\n        return "s: " + n + y + `t`;\n      }');
  // the comparison behind 'cutting the types changed the code': parentheses that only held a type don't count, ones the meaning needs do
  assert.equal(emit('const n = (x as T).a;'), emit('const n = (x).a;'));
  assert.notEqual(emit('const n = (a + 1) * 2;'), emit('const n = a + 1 * 2;'));
  assert.notEqual(emit('const n = a + 1;'), emit('const n = a;'));
  const refuse = (src: string, re: RegExp) => assert.throws(() => compileModule(m, src), re);
  refuse('import { a } from "./a";\nexport function f() { return a; }\n', /must hold only the exported functions/);
  refuse('const K = 1;\nexport function f() { return K; }\n', /must hold only the exported functions/);
  refuse('export function f(x: number[]) { return x!.length; }\n', /NonNullExpression .* does not cut/);
  refuse('export function f<T>(x: T) { return x; }\n', /TypeParameter .* does not cut/);
  refuse('export function g() { return 1; }\n', /must hold only the exported functions f/);
  refuse('export function f() { return `a\nb`; }\n', /template literal spans lines/);
});
