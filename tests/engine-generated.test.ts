import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import { HTML_PATH, MODULES, closeMarker, compileModule, emit, openMarker, regenerate } from '../tools/engine/engine.mjs';
import { composeBookCss, type BookCssInput } from '../src/book/css/bookCss.js';
import * as docx from '../src/book/docx/docx.js';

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
  assert.ok(!blank.includes('function composeDocxFiles(') && !blank.includes('function docxBookSpacing('));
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
  vm.runInContext(block(MODULES.find((m) => m.id === 'bookcss')!), ctx);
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

test('a hand edit inside the Word block is caught and put back', () => {
  const m = MODULES.find((x) => x.id === 'docx')!;
  const from = html.indexOf(openMarker(m));
  const at = html.indexOf('w:abstractNumId="1"', from);
  assert.ok(from > 0 && at > from && at < html.indexOf(closeMarker(m), from));
  const edited = html.slice(0, at) + 'w:abstractNumId="7"' + html.slice(at + 'w:abstractNumId="1"'.length);
  assert.notEqual(regenerate(edited), edited);
  assert.equal(regenerate(edited), html);
});

test('the Word block is the module: its functions, run in a plain context, make what the TypeScript module makes', () => {
  const ctx = vm.createContext({});
  vm.runInContext(block(MODULES.find((m) => m.id === 'docx')!), ctx);
  const page = (n: string) => vm.runInContext(n, ctx);
  const esc = (s: unknown) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  // the look and the spacing
  for (const theme of [null, {}, { paraMode: 'block' }, ...['1.5em', '2em', '1.25rem', '18pt', '24px', '5%', '3', 'wide', '', undefined].map((d) => ({ paraMode: 'indent', indentDepth: d }))])
    assert.equal(JSON.stringify(page('docxParaLookOf')(theme)), JSON.stringify(docx.docxParaLookOf(theme)), JSON.stringify(theme));
  assert.equal(JSON.stringify(page('docxBookSpacing')()), JSON.stringify(docx.docxBookSpacing()));
  // the numbering
  const nums = [{ abs: 0, start: 1 }, { abs: 1, start: 4 }, { abs: 2, start: 1 }, { fmt: 'lowerLetter', text: '%1.', start: 1 }, { fmt: 'bullet', text: '◆ & <', start: 1, own: true },
    { fmt: 'lowerLetter', text: '%1.', start: 3 }, { fmt: 'upperRoman', text: '(%1)', start: 2 }];
  for (const n of [[], nums]) assert.equal(page('composeDocxNumberingXml')({ nums: n, esc }), docx.composeDocxNumberingXml({ nums: n, esc }));
  // the styles, in both looks, the book's title steps and a face that needs escaping
  for (const look of [{ indent: false, firstLine: 0, after: 160 }, { indent: true, firstLine: 360, after: 0 }])
    for (const titleRunProps of ['<w:sz w:val="32"/>', '<w:spacing w:val="22"/><w:sz w:val="37"/>']) {
      const input = { bodyFont: 'Q&A "Serif"', headFont: undefined, look, titleRunProps, esc };
      assert.equal(page('composeDocxStylesXml')(input), docx.composeDocxStylesXml(input));
    }
  // the relationships and the package
  for (const links of [[], ['https://example.com/a?b=1&c=2', 'https://example.org/"x"']]) assert.equal(page('composeDocxDocumentRelsXml')({ links, esc }), docx.composeDocxDocumentRelsXml({ links, esc }));
  for (const meta of [{ title: 'Salt & <Iron>', author: "O'Neil" }, { title: '', author: '' }]) {
    const input = { meta, document: 'D', numbering: 'N', styles: 'S', rels: 'R', esc };
    assert.equal(JSON.stringify(page('composeDocxFiles')(input)), JSON.stringify(docx.composeDocxFiles(input)));
  }
  // the document's three steps, with the page's helpers stood in by ones that write what they are handed
  const said = (what: string) => (...a: unknown[]) => '<' + what + ' ' + JSON.stringify(a) + '>';
  const sections: docx.DocxSection[] = [
    { type: 'cover', kind: 'front', content: '' }, { type: 'halftitle', kind: 'front' }, { type: 'titlepage', kind: 'front' },
    { type: 'copyright', kind: 'front', content: '' }, { type: 'copyright', kind: 'front', content: 'Own words.' }, { type: 'dedication', kind: 'front', content: 'For you.' },
    { type: 'toc', kind: 'front' }, { type: 'part', kind: 'body', number: 'One', title: 'Ebb' }, { type: 'part', kind: 'body', title: 'Unnumbered' },
    { type: 'chapter', kind: 'body', number: '1', title: 'Start', subtitle: 'Sub', epigraph: { text: 'Salt keeps.', attributedTo: 'the ledger' }, content: 'Text.[^1]\n\n[^1]: A note.' },
    { type: 'chapter', kind: 'body', title: '', content: 'Untitled.' }, { type: 'acknowledgments', kind: 'back', title: 'Thanks', content: 'Thanks.' },
  ];
  for (const theme of [{ paraMode: 'indent', indentDepth: '2em' }, { paraMode: 'block' }])
    for (const hadColumns of [false, true])
      for (const meta of [{ title: 'T', subtitle: 'S', author: 'A', publisher: 'P' }, {}]) {
        const input: docx.DocxDocumentInput = {
          meta, sections, theme, hadColumns, pageProps: '<PP/>',
          docxPara: said('para'), docxRun: said('run'), docxInlineRuns: said('inline'), docxPageBreak: said('break'), docxContentParas: (...a: unknown[]) => [said('content')(...a), ''],
          collectDocxNotesFrom: (c: unknown) => (String(c).includes('[^1]') ? [{ n: 1, text: 'A note.' }] : []), notesAsShown: (s: docx.DocxSection) => s.content,
          sectionLabel: (s: docx.DocxSection) => 'L:' + s.title, contentsLabel: (s: docx.DocxSection) => 'L:' + s.title, firstLineEntries: () => [], halfTitleLine1: () => 'H1', halfTitleLine2: (s: docx.DocxSection) => (s.kind ? 'H2' : ''),
          copyrightPageParas: () => ['C1', 'C2'], tocHeadingOf: () => 'Contents', inBook: (s: docx.DocxSection) => s.type !== 'acknowledgments', noteMarkShown: (n: unknown) => '#' + n,
        };
        const run = (start: typeof docx.composeDocxDocumentStart, section: typeof docx.composeDocxDocumentSection, end: typeof docx.composeDocxDocumentEnd) => {
          const d = start(input);
          d.sections.forEach((s) => section(d, s, input));
          return end(d, input);
        };
        const got = run(page('composeDocxDocumentStart'), page('composeDocxDocumentSection'), page('composeDocxDocumentEnd'));
        assert.equal(got, run(docx.composeDocxDocumentStart, docx.composeDocxDocumentSection, docx.composeDocxDocumentEnd), JSON.stringify([theme, hadColumns, meta]));
        assert.ok(got.includes('Endnotes') && got.includes('<PP/>'));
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
