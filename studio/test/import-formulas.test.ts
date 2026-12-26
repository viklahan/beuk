// @vitest-environment node
/* BEUK:formulas (2026-12-25) — the formulas of a file reach the book as text a reader can read, on one line. A Word
   file's formulas (OMML) came in as nothing at all and the tally said 0 characters unaccounted; an EPUB's (MathML) came
   in run together into something false ("Δλ³ over 12, sin φ" read "Δλ312sinφ"). Seen in 21 books, 24 formulas each. */
import { beforeAll, describe, expect, it } from 'vitest';
import { CLEAR, docx, epub, figures, importFile, setupImport, W_NS, wp, xml, type Got } from './import-given';

beforeAll(async () => { await setupImport('import-formulas', ['irFormulaDom', 'irFormulaText', 'inlineMd']); }, 180_000);

const M = 'xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"';
const PROSE = 'This is an ordinary paragraph of prose, long enough that nobody would take it for a heading.';
const r = (s: string) => '<m:r><m:t xml:space="preserve">' + xml(s) + '</m:t></m:r>';
const e = (s: string, tag = 'e') => '<m:' + tag + '>' + s + '</m:' + tag + '>';
const om = (s: string) => '<m:oMath ' + M + '>' + s + '</m:oMath>';
const shown = (s: string) => '<m:oMathPara ' + M + '><m:oMath>' + s + '</m:oMath></m:oMathPara>';
const w = (s: string) => '<w:r><w:t xml:space="preserve">' + xml(s) + '</w:t></w:r>';
const p = (s: string) => '<w:p>' + s + '</w:p>';
const text = (g: Got) => g.secs.filter((s) => s.kind === 'body').map((s) => s.content).join('\n\n');
const lines = (g: Got) => text(g).split(/\n\n+/).filter((l) => l !== PROSE);
const word = async (...ps: string[]) => importFile('b.docx', await docx([wp('Chapter One', true), wp(PROSE), ...ps, wp(PROSE)].join('')), '');
const book = async (html: string) => importFile('b.epub', await epub([{ title: 'Chapter One', body: '<h1>Chapter One</h1><p>' + PROSE + '</p>' + html + '<p>' + PROSE + '</p>' }]), '');
const math = (s: string, more = '') => '<math xmlns="http://www.w3.org/1998/Math/MathML"' + more + '>' + s + '</math>';
const formulas = (g: Got) => g.rep.items.filter((i) => i.kind === 'formulas').map((i) => i.data!.n);

const frac = (a: string, b: string, pr = '') => '<m:f>' + pr + e(a, 'num') + e(b, 'den') + '</m:f>';
const sup = (a: string, b: string) => '<m:sSup>' + e(a) + e(b, 'sup') + '</m:sSup>';
const sub = (a: string, b: string) => '<m:sSub>' + e(a) + e(b, 'sub') + '</m:sSub>';

describe('a Word file’s formulas', () => {
  it('a formula on a line of its own, its number after it: one readable line, every character counted, the writer told', async () => {
    const g = await word(p(shown(r('Δα = Δλ · sin(φₘ) + (Δλ³ / 12)')) + w('   (1.1)')));
    expect(lines(g)).toEqual(['Δα = Δλ · sin(φₘ) + (Δλ³ / 12) (1.1)']);
    expect(figures(g)).toEqual(CLEAR);
    expect(formulas(g)).toEqual([1]);
  }, 120_000);

  it('a formula inside a line stays in its place in the line', async () => {
    const g = await word(p(w('the angle ') + om(r('x') + r(' < 2')) + w(' is small')));
    expect(lines(g)).toEqual(['the angle x < 2 is small']);
    expect(figures(g)).toEqual(CLEAR);
  }, 120_000);

  it('a formula standing outside any paragraph is a paragraph', async () => {
    const g = await word(shown(r('a = b')));
    expect(lines(g)).toEqual(['a = b']);
    expect(figures(g)).toEqual(CLEAR);
  }, 120_000);

  it('a formula taken out under tracked changes is counted with the deleted text, and a formula beside a formula is parted from it', async () => {
    const g = await word(p(w('kept ') + '<w:del w:id="1" w:author="a">' + om(r('gone')) + '</w:del>' + om(r('x'))), p('<m:oMathPara ' + M + '><m:oMath>' + r('a=b') + '</m:oMath><m:oMath>' + r('c=d') + '</m:oMath></m:oMathPara>'));
    expect(lines(g)).toEqual(['kept x', 'a=b; c=d']);
    expect(figures(g)).toEqual(CLEAR);
    expect(g.tally.aside.deleted).toBe(4);
  }, 120_000);

  const cases: [string, string, string][] = [
    ['fraction', frac(r('a+b'), r('2c')), '(a+b)/(2c)'],
    ['simple fraction', frac(r('a'), r('12')), 'a/12'],
    ['fraction before a letter', frac(r('1'), r('2')) + r('x'), '(1/2)x'],
    ['number before a fraction', r('2') + frac(r('1'), r('2')), '2 1/2'],
    ['fraction in a fraction', frac(r('a'), frac(r('b'), r('c'))), 'a/(b/c)'],
    ['superscript, subscript', sup(r('x'), r('2')) + r('+') + sub(r('y'), r('i')), 'x<sup>2</sup>+y<sub>i</sub>'],
    ['both', '<m:sSubSup>' + e(r('x')) + e(r('i'), 'sub') + e(r('2'), 'sup') + '</m:sSubSup>', 'x<sub>i</sub><sup>2</sup>'],
    ['a power of a power', sup(sup(r('x'), r('2')), r('3')), '(x<sup>2</sup>)<sup>3</sup>'],
    ['a mark in the power', sup(r('e'), sub(r('x'), r('i')) + r('*')), 'e<sup>x_i*</sup>'],
    ['a power in the power', sup(r('e'), sup(r('x'), r('2'))), 'e<sup>x^2</sup>'],
    ['a power of a fraction', sup(frac(r('a'), r('b')), r('2')), '(a/b)<sup>2</sup>'],
    ['a sign before the letter', '<m:sPre>' + e(r('6'), 'sub') + e(r('14'), 'sup') + e(r('C')) + '</m:sPre>', '<sub>6</sub><sup>14</sup>C'],
    ['square root', '<m:rad><m:radPr><m:degHide m:val="1"/></m:radPr><m:deg/>' + e(r('1−x')) + '</m:rad>', '√(1−x)'],
    ['square root of one letter', '<m:rad><m:radPr><m:degHide m:val="1"/></m:radPr><m:deg/>' + e(r('x')) + '</m:rad>', '√x'],
    ['cube root', '<m:rad>' + e(r('3'), 'deg') + e(r('x')) + '</m:rad>', '<sup>3</sup>√x'],
    ['brackets', '<m:d>' + e(r('a, b')) + '</m:d>', '(a, b)'],
    ['other brackets', '<m:d><m:dPr><m:begChr m:val="["/><m:sepChr m:val=";"/><m:endChr m:val=")"/></m:dPr>' + e(r('0')) + e(r('1')) + '</m:d>', '[0;1)'],
    ['sum', '<m:nary><m:naryPr><m:chr m:val="∑"/></m:naryPr>' + e(r('i=1'), 'sub') + e(r('n'), 'sup') + e(sub(r('a'), r('i'))) + '</m:nary>', '∑<sub>i=1</sub><sup>n</sup> a<sub>i</sub>'],
    ['integral, whose sign the file leaves out', '<m:nary>' + e(r('0'), 'sub') + e(r('1'), 'sup') + e(r('x dx')) + '</m:nary>', '∫<sub>0</sub><sup>1</sup> x dx'],
    ['function', '<m:func>' + e(r('sin'), 'fName') + e(r('x')) + '</m:func>', 'sin x'],
    ['limit', '<m:func>' + e('<m:limLow>' + e(r('lim')) + e(r('n→∞'), 'lim') + '</m:limLow>', 'fName') + e(r('x')) + '</m:func>', 'lim<sub>n→∞</sub> x'],
    ['accent', '<m:acc><m:accPr><m:chr m:val="&#x302;"/></m:accPr>' + e(r('σ')) + '</m:acc>', 'σ\u0302'],
    ['bar', '<m:bar><m:barPr><m:pos m:val="top"/></m:barPr>' + e(r('z')) + '</m:bar>', 'z\u0304'],
    ['matrix', '<m:d><m:dPr><m:begChr m:val="["/><m:endChr m:val="]"/></m:dPr>' + e('<m:m><m:mr>' + e(r('1')) + e(r('0')) + '</m:mr><m:mr>' + e(r('0')) + e(r('1')) + '</m:mr></m:m>') + '</m:d>', '[1, 0; 0, 1]'],
    ['lines one over the other', '<m:eqArr>' + e(r('x&=1')) + e(r('y&=2')) + '</m:eqArr>', 'x=1; y=2'],
    ['two over each other with no bar', '<m:d>' + e(frac(r('n'), r('k'), '<m:fPr><m:type m:val="noBar"/></m:fPr>')) + '</m:d>', '(n; k)'],
  ];
  it('each construction keeps its meaning, and every character is accounted for', async () => {
    const got: [string, string][] = [];
    for (const [what, src] of cases) {
      const g = await word(p(om(src)));
      got.push([what, lines(g).join(' ¶ ')]);
      expect(figures(g), what).toEqual(CLEAR);
    }
    expect(got).toEqual(cases.map(([what, , want]) => [what, want.replace(/\[/g, '[')]));
  }, 240_000);

  it('a formula in a footnote, and one in a table’s cell', async () => {
    const foot = '<?xml version="1.0"?><w:footnotes ' + W_NS + '><w:footnote w:id="2"><w:p>' + w('Where ') + om(sup(r('x'), r('2'))) + w(' is meant.') + '</w:p></w:footnote></w:footnotes>';
    const g = await importFile('b.docx', await docx(wp('Chapter One', true) + p(w('Body') + '<w:r><w:footnoteReference w:id="2"/></w:r>') + '<w:tbl><w:tr><w:tc>' + p(w('area')) + '</w:tc><w:tc>' + p(om(r('π') + sup(r('r'), r('2')))) + '</w:tc></w:tr></w:tbl>' + wp(PROSE), { 'word/footnotes.xml': foot }), '');
    expect(text(g)).toContain('Where x<sup>2</sup> is meant.');
    expect(text(g)).toContain('πr<sup>2</sup>');
    expect(figures(g)).toEqual(CLEAR);
    expect(formulas(g)).toEqual([2]);
  }, 120_000);

  it('a loss can never read as nothing lost: the file’s own letters are counted apart from the reading', async () => {
    const g = await word(wp(PROSE));
    const el = new DOMParser().parseFromString(om(frac(r('a'), r('b'))), 'application/xml').documentElement;
    expect(g.api.irFormulaText(el)).toBe('a/b');
    expect(g.api.irFormulaText(el, () => [{ t: 'a' }])).toBe('a b');
  }, 120_000);
});

describe('an EPUB’s formulas', () => {
  const mi = (s: string) => '<mi>' + s + '</mi>', mo = (s: string) => '<mo>' + s + '</mo>', mn = (s: string) => '<mn>' + s + '</mn>', row = (s: string) => '<mrow>' + s + '</mrow>';
  it('the first formula of the books this was seen in', async () => {
    const f = math(row(mi('Δ') + mi('α') + mo('=') + mi('Δ') + mi('λ') + mi('sin') + '<msub>' + mi('φ') + mi('m') + '</msub>' + mo('+')
      + '<mfrac><msup>' + row(mi('Δ') + mi('λ')) + mn('3') + '</msup>' + mn('12') + '</mfrac>' + mi('sin') + '<msub>' + mi('φ') + mi('m') + '</msub><msup>' + mi('cos') + mn('2') + '</msup><msub>' + mi('φ') + mi('m') + '</msub>'), ' display="block"');
    const g = await book('<div class="eq"><div>' + f + '</div><span>(1.1)</span></div>');
    expect(lines(g)[0]).toBe('Δα = Δλ sin φ<sub>m</sub> + (Δλ<sup>3</sup>/12) sin φ<sub>m</sub> cos<sup>2</sup> φ<sub>m</sub>');
    expect(text(g)).toContain('(1.1)');
    expect(figures(g)).toEqual(CLEAR);
    expect(formulas(g)).toEqual([1]);
  }, 120_000);

  const cases: [string, string, string][] = [
    ['sign of a number', row(mo('−') + mn('1') + mo('+') + mi('x') + mo('×') + mo('−') + mn('2')), '−1 + x × −2'],
    ['roots', '<msqrt>' + mn('1') + mo('−') + mi('x') + '</msqrt>' + mo('+') + '<mroot>' + mi('y') + mn('3') + '</mroot>', '√(1 − x) + <sup>3</sup>√y'],
    ['sum', '<munderover>' + mo('∑') + row(mi('i') + mo('=') + mn('1')) + mi('n') + '</munderover><msub>' + mi('w') + mi('i') + '</msub>', '∑<sub>i = 1</sub><sup>n</sup> w<sub>i</sub>'],
    ['accent', '<msup><mover>' + mi('σ') + mo('^') + '</mover>' + mn('2') + '</msup>', 'σ\u0302<sup>2</sup>'],
    ['brackets', mi('P') + mo('(') + mi('k') + mo('|') + mi('C') + mo(')') + mo(',') + mi('n'), 'P(k|C), n'],
    ['invisible signs', mi('sin') + mo('\u2061') + mi('x') + mo('=') + mn('2') + mo('\u2062') + mi('a'), 'sin x = 2a'],
    ['words, and the TeX kept beside it', '<semantics>' + row(mi('x') + mtext(' if ') + mi('y')) + '<annotation encoding="application/x-tex">x \\text{ if } y</annotation></semantics>', 'x if y'],
    ['a power, and the TeX kept beside it', '<semantics><msup>' + mn('10') + row(mi('L') + mi('/') + mn('2')) + '</msup><annotation encoding="application/x-tex">10^{L/2}</annotation></semantics>', '10<sup>L/2</sup>'],
    ['matrix', '<mfenced open="[" close="]"><mtable><mtr><mtd>' + mn('1') + '</mtd><mtd>' + mn('0') + '</mtd></mtr><mtr><mtd>' + mn('0') + '</mtd><mtd>' + mn('1') + '</mtd></mtr></mtable></mfenced>', '[1, 0; 0, 1]'],
    ['equations one over the other', '<mtable><mtr><mtd>' + mi('x') + '</mtd><mtd>' + mo('=') + mn('1') + '</mtd></mtr><mtr><mtd>' + mi('y') + '</mtd><mtd>' + mo('=') + mn('2') + '</mtd></mtr></mtable>', 'x = 1; y = 2'],
    ['signs before a letter', '<mmultiscripts>' + mi('C') + '<none/><none/><mprescripts/>' + mn('6') + mn('14') + '</mmultiscripts>', '<sub>6</sub><sup>14</sup>C'],
  ];
  function mtext(s: string) { return '<mtext>' + s + '</mtext>'; }
  it('each construction keeps its meaning, and every character is accounted for', async () => {
    const got: [string, string][] = [];
    for (const [what, src] of cases) {
      const g = await book('<p>' + math(src) + '</p>');
      got.push([what, lines(g).join(' ¶ ')]);
      expect(figures(g), what).toEqual(CLEAR);
    }
    expect(got).toEqual(cases.map(([what, , want]) => [what, want]));
  }, 240_000);

  it('inside a line; and a formula with nothing in it but words for a reader who cannot see it', async () => {
    const g = await book('<p>so ' + math(mi('x') + mo('&lt;') + mn('2')) + ' holds</p><p>and ' + math('', ' alttext="x squared"') + ' too</p>');
    expect(lines(g)).toEqual(['so x < 2 holds', 'and x squared too']);
    expect(figures(g)).toEqual(CLEAR);
    const tex = await book('<p>not ' + math('', ' alttext="\\frac{a}{b}"') + ' this</p>');
    expect(lines(tex)).toEqual(['not this']);
    expect(figures(tex).unaccounted, 'TeX is not put in the book, and the report says it is not there').toBeGreaterThan(0);
  }, 120_000);

  it('a web page’s formulas are read by the same rule', async () => {
    const g = await importFile('b.html', null, '<html><body><h1>Chapter One</h1><p>' + PROSE + '</p><p>so ' + math('<mfrac>' + mi('a') + mi('b') + '</mfrac>') + ' holds</p></body></html>');
    expect(lines(g)).toEqual(['so a/b holds']);
    expect(figures(g)).toEqual(CLEAR);
  }, 120_000);
});
