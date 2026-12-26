// @vitest-environment node
/* BEUK:objects (2026-12-26) — an OpenDocument file keeps a formula outside its text, as an embedded object: the paragraph holds
   <draw:object xlink:href="./Object 1"/> and "Object 1/content.xml" the MathML. A book's five formulas came in as nothing, and the
   report said that nothing was missing. The XML below is as the programs wrote it: LibreOffice 24.2 (Writer, saved as .odt and
   .rtf) and pandoc 3 (-t odt). */
import { beforeAll, describe, expect, it } from 'vitest';
import { CLEAR, docx, figures, importFile, odt, oh, op, page, rtfDoc, rtfH, rtfP, setupImport, wp, xml, type Got } from './import-given';

beforeAll(async () => { await setupImport('import-objects', ['irOdtObjects', 'irRtfObjects', 'irItemLabel']); }, 180_000);

const PROSE = 'This is an ordinary paragraph of prose, long enough that nobody would take it for a heading.';
const MATHML = 'http://www.w3.org/1998/Math/MathML';
const text = (g: Got) => g.secs.filter((s) => s.kind === 'body').map((s) => s.content).join('\n\n');
const lines = (g: Got) => text(g).split(/\n\n+/).filter((l) => l !== PROSE);
const item = (g: Got, kind: string) => g.rep.items.filter((i) => i.kind === kind);
const formulas = (g: Got) => item(g, 'formulas').map((i) => i.data!.n);
const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64');
/** the parts of a package, their text as the helper takes it */
const parts = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, b64(v)]));
const p = (s: string) => '<text:p>' + s + '</text:p>';
const odtOf = async (body: string, files: Record<string, string>) => importFile('b.odt', await odt(oh('Chapter One') + op(PROSE) + body + op(PROSE), '', parts(files)), '');

/* LibreOffice: the frame with the object and the picture of it (a metafile no browser draws), display="block" on every formula, its source beside it */
const X = ' xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"';
const loFrame = (n: number, more = '', name = 'Object' + n) => '<draw:frame draw:style-name="fr1" draw:name="' + name + '" text:anchor-type="as-char" svg:width="0.3291in" svg:height="0.3953in" draw:z-index="0"><draw:object xlink:href="./Object ' + n + '"' + X + '/><draw:image xlink:href="./ObjectReplacements/Object ' + n + '"' + X + '/>' + more + '</draw:frame>';
const loMath = (mathml: string, star: string) => '<?xml version="1.0" encoding="UTF-8"?>\n<math xmlns="' + MATHML + '" display="block"><semantics>' + mathml + '<annotation encoding="StarMath 5.0">' + star + '</annotation></semantics></math>';
const loParts = (n: number, content: string) => ({ ['Object ' + n + '/content.xml']: content, ['ObjectReplacements/Object ' + n]: 'VCLMTF' });
const HALF = loMath('<mfrac><mrow><mi>a</mi><mo stretchy="false">+</mo><mi>b</mi></mrow><mrow><mn>2</mn><mi>c</mi></mrow></mfrac>', '{a + b} over {2 c}');
const SQUARE = loMath('<msup><mi>x</mi><mn>2</mn></msup>', 'x^2');
const LONG = loMath('<mrow><mi mathvariant="normal">Δ</mi><mrow><mi>λ</mi><mo stretchy="false">=</mo><mrow><msqrt><mrow><mn>1</mn><mo stretchy="false">−</mo><msup><mi>e</mi><mn>2</mn></msup></mrow></msqrt><mo stretchy="false">⋅</mo><mrow><munderover><mo stretchy="false">∑</mo><mrow><mi>k</mi><mo stretchy="false">=</mo><mn>1</mn></mrow><mi>n</mi></munderover><msub><mi>x</mi><mi>k</mi></msub></mrow></mrow></mrow></mrow>', '%DELTA %lambda = sqrt{1 - e^2} cdot sum from{k=1} to{n} x_k');
/* pandoc: no name, no picture, a slash at the end of the address; a displayed formula hangs on its paragraph */
const panFrame = (n: number, own = false) => '<draw:frame draw:style-name="' + (own ? 'fr2' : 'fr1') + '" text:anchor-type="' + (own ? 'paragraph' : 'as-char') + '"><draw:object xlink:href="Formula-' + n + '/"' + X + ' /></draw:frame>';
const panMath = (mathml: string, own = false) => "<?xml version='1.0' ?>\n<math display=\"" + (own ? 'block' : 'inline') + '" xmlns="' + MATHML + '">' + mathml + '</math>';
const PAN = {
  'Formula-0/content.xml': panMath('<mfrac><mrow><mi>a</mi><mo>+</mo><mi>b</mi></mrow><mrow><mn>2</mn><mi>c</mi></mrow></mfrac>'),
  'Formula-2/content.xml': panMath('<mrow><msubsup><mi>x</mi><mn>1</mn><mn>2</mn></msubsup><mo>+</mo><msqrt><mi>y</mi></msqrt><mo>=</mo><mi>π</mi></mrow>', true),
};

describe('an OpenDocument file’s formulas', () => {
  it('as LibreOffice writes them: inside a line, and on a line of its own', async () => {
    const g = await odtOf(p('the angle ' + loFrame(1) + ' is small, and ' + loFrame(2) + ' grows') + p(loFrame(3)), { ...loParts(1, HALF), ...loParts(2, SQUARE), ...loParts(3, LONG) });
    expect(lines(g)).toEqual(['the angle (a + b)/(2c) is small, and x<sup>2</sup> grows', 'Δλ = √(1 − e<sup>2</sup>) ⋅ ∑<sub>k = 1</sub><sup>n</sup> x<sub>k</sub>']);
    expect(figures(g)).toEqual(CLEAR);
    expect(formulas(g)).toEqual([3]);
    /* and nothing is said to be left out: no picture (the metafile beside each is the formula's own), no object */
    expect(g.rep.items.filter((i) => i.group === 'dropped')).toEqual([]);
    expect(g.tally.rows.filter((r) => r.file !== r.book)).toEqual([]);
    expect(g.tally.aside.hidden).toBeUndefined();
  }, 120_000);

  it('as pandoc writes them, with no picture beside them: they were lost in silence', async () => {
    const g = await odtOf(p('the angle ' + panFrame(0) + ' is small') + p(panFrame(2, true)) + p('so' + panFrame(2, true) + 'holds'), PAN);
    expect(lines(g)).toEqual(['the angle (a + b)/(2c) is small', 'x<sub>1</sub><sup>2</sup> + √y = π', 'so x<sub>1</sub><sup>2</sup> + √y = π holds']);
    expect(figures(g)).toEqual(CLEAR);
    expect(formulas(g)).toEqual([3]);
  }, 120_000);

  it('in a footnote, a table’s cell, a list, a heading, and set on the page outside any paragraph', async () => {
    const g = await odtOf(p('noted<text:note text:id="ftn1" text:note-class="footnote"><text:note-citation>1</text:note-citation><text:note-body>' + p('see ' + panFrame(0)) + '</text:note-body></text:note>')
      + '<table:table><table:table-row><table:table-cell>' + p('cell') + '</table:table-cell><table:table-cell>' + p(panFrame(0)) + '</table:table-cell></table:table-row></table:table>'
      + '<text:list><text:list-item>' + p('item ' + panFrame(0)) + '</text:list-item></text:list>' + '<text:h text:outline-level="2">On ' + panFrame(0) + '</text:h>' + panFrame(2).replace('as-char', 'page'), PAN);
    const all = text(g);
    expect(all).toContain('[^1]: see (a + b)/(2c)');
    expect(all).toMatch(/cell\s*\|\s*\(a \+ b\)\/\(2c\)/);
    expect(all).toMatch(/item \(a \+ b\)\/\(2c\)/);
    expect(g.secs.map((x) => x.title)).toContain('On (a + b)/(2c)');
    expect(lines(g)).toContain('x<sub>1</sub><sup>2</sup> + √y = π');
    expect(figures(g)).toEqual(CLEAR);
    expect(formulas(g)).toEqual([5]);
  }, 120_000);

  it('the formula’s own source where there is nothing else; the older files’ prefix and DOCTYPE; an address written with %20', async () => {
    const only = '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE math:math PUBLIC "-//OpenOffice.org//DTD Modified W3C MathML 1.01//EN" "math.dtd">\n<math:math xmlns:math="' + MATHML + '"><math:semantics><math:annotation math:encoding="StarMath 5.0">a over b</math:annotation></math:semantics></math:math>';
    const old = '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE math:math PUBLIC "-//OpenOffice.org//DTD Modified W3C MathML 1.01//EN" "math.dtd">\n<math:math xmlns:math="' + MATHML + '"><math:semantics><math:mfrac><math:mi>a</math:mi><math:mi>b</math:mi></math:mfrac><math:annotation math:encoding="StarMath 5.0">a over b</math:annotation></math:semantics></math:math>';
    const g = await odtOf(p('first ' + loFrame(1)) + p('second ' + loFrame(2).replace('./Object 2"', './Object%202"')), { ...loParts(1, only), ...loParts(2, old) });
    expect(lines(g)).toEqual(['first a over b', 'second a/b']);
    expect(figures(g)).toEqual(CLEAR);
    expect(formulas(g)).toEqual([2]);
  }, 120_000);

  it('a formula deleted under tracked changes is deleted text, and is not in the book', async () => {
    const g = await odtOf('<text:tracked-changes><text:changed-region text:id="c1"><text:deletion>' + p('gone ' + panFrame(0)) + '</text:deletion></text:changed-region></text:tracked-changes>' + p('kept'), PAN);
    expect(lines(g)).toEqual(['kept']);
    expect(formulas(g)).toEqual([]);
    expect(item(g, 'objects')).toEqual([]);
    expect(figures(g)).toEqual(CLEAR);
  }, 120_000);
});

describe('what is set into a file and cannot be read is counted and named', () => {
  const CHART = '<?xml version="1.0" encoding="UTF-8"?>\n<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:chart="urn:oasis:names:tc:opendocument:xmlns:chart:1.0"><office:body><office:chart><chart:chart/></office:chart></office:body></office:document-content>';
  const said = (g: Got) => item(g, 'objects').map((i) => [i.group, i.data!.n, i.before]);

  it('a chart and a sheet, by their titles or names and the words they stand by', async () => {
    const g = await odtOf(p('The catch of each year: ' + loFrame(1, '<svg:title>The catch by year</svg:title>', 'Catch')) + op('Below, the boats.') + p(loFrame(2)), { ...loParts(1, CHART), ...loParts(2, CHART) });
    expect(said(g)).toEqual([['dropped', 2, 'The catch by year · The catch of each year: / Object2 · Below, the boats.']]);
    expect(String(g.api.irItemLabel!(item(g, 'objects')[0]))).toBe('2 embedded objects (charts, sheets, drawings or formulas) could not be read and are not in the book');
    expect(figures(g)).toEqual(CLEAR);
    /* said once: not as a picture as well */
    expect(g.rep.items.filter((i) => i.group === 'dropped')).toHaveLength(1);
  }, 120_000);

  it('with no picture beside it, no file behind it, a file that is broken, and one of another program’s', async () => {
    const ole = '<draw:frame draw:name="Eq" text:anchor-type="as-char"><draw:object-ole xlink:href="./Object 9"/></draw:frame>';
    const g = await odtOf(p('one ' + panFrame(4)) + p('two ' + panFrame(6)) + p('three ' + ole), { 'Formula-4/content.xml': '<math><mi>a' });
    expect(said(g)).toEqual([['dropped', 3, 'Formula-4 · one / Formula-6 · two / Eq · three']]);
    expect(String(g.api.irItemLabel!({ kind: 'objects', data: { n: 1 } }))).toBe('1 embedded object (a chart, a sheet, a drawing or a formula) could not be read and is not in the book');
  }, 120_000);

  it('an object whose picture Beuk can show comes in as that picture; a formula with nothing in it is nothing', async () => {
    const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const body = p('shown ' + loFrame(1).replace('./ObjectReplacements/Object 1', 'Pictures/c.png')) + p('empty ' + loFrame(2));
    const g = await importFile('b.odt', await odt(oh('Chapter One') + op(PROSE) + body + op(PROSE), '', { ...parts({ ...loParts(1, CHART), ...loParts(2, loMath('<mrow/>', '')) }), 'Pictures/c.png': PNG }), '');
    expect(item(g, 'image')).toHaveLength(1);
    expect(said(g)).toEqual([]);
    expect(formulas(g)).toEqual([]);
  }, 120_000);

  it('a Word file’s chart and diagram: passed over without a word before', async () => {
    const A = 'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
    const drawing = (pr: string, uri: string, inner: string) => '<w:r><w:drawing><wp:inline ' + A + '><wp:extent cx="1" cy="1"/><wp:docPr id="1" ' + pr + '/><a:graphic><a:graphicData uri="' + uri + '">' + inner + '</a:graphicData></a:graphic></wp:inline></w:drawing></w:r>';
    const chart = drawing('name="Chart 1" descr="Catch &amp; boats"', 'http://schemas.openxmlformats.org/drawingml/2006/chart', '<c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="rId9"/>');
    const art = drawing('name="Diagram 2"', 'http://schemas.openxmlformats.org/drawingml/2006/diagram', '<dgm:relIds xmlns:dgm="http://schemas.openxmlformats.org/drawingml/2006/diagram" r:dm="rId1" r:lo="rId2" r:qs="rId3" r:cs="rId4"/>');
    const g = await importFile('b.docx', await docx([wp('Chapter One', true), wp(PROSE), '<w:p><w:r><w:t>See </w:t></w:r>' + chart + '</w:p>', '<w:p>' + art + '</w:p>', wp(PROSE)].join('')), '');
    expect(said(g)).toEqual([['dropped', 2, 'Catch & boats · See / Diagram 2 · See']]);
  }, 120_000);
});

describe('an RTF’s formulas and objects', () => {
  /* as LibreOffice writes them, the picture beside each formula cut short */
  const PICT = String.raw`{\mmathPict {\*\shppict{\pict{\*\picprop{\sp{\sn wzDescription}{\sv }}}\picw474\pich569\pngblip 89504e47}}{\nonshppict{\pict\wmetafile8 0100}}}`;
  const HALF_RTF = String.raw`{\mmath {\*\moMath {\mf {\mnum {\mr a}{\mr +}{\mr b}}{\mden {\mr 2}{\mr c}}}}` + PICT + '}';
  const LONG_RTF = String.raw`{\mmath {\*\moMath {\mr \u916\'3f}{\mr \u955\'3f}{\mr =}{\mrad {\mradPr {\mdegHide 1}}{\mdeg }{\me {\mr 1}{\mr \u8722\'3f}{\msSup {\me {\mr e}}{\msup {\mr 2}}}}}{\mr \u8901\'3f}{\mnary {\mnaryPr {\mchr \u8721\'3f}}{\msub {\mr k}{\mr =}{\mr 1}}{\msup {\mr n}}{\me {\msSub {\me {\mr x}}{\msub {\mr k}}}}}}` + PICT + '}';
  const BRACES = String.raw`{\mmath {\*\moMath {\md {\mdPr {\mbegChr \{}{\mendChr \}}}{\me {\mr x}}}}` + PICT + '}';
  const par = (s: string) => String.raw`\pard\s0 ` + s + String.raw`\par` + '\n';
  const rtf = async (body: string) => { const s = rtfDoc(rtfH('Chapter One') + rtfP(PROSE) + body + rtfP(PROSE)); return importFile('b.rtf', new TextEncoder().encode(s), s); };

  it('the formula is text where it stood, not a picture after the paragraph', async () => {
    const g = await rtf(par('the angle ' + HALF_RTF + ' is small, ' + BRACES + ' too') + par(LONG_RTF) + par(String.raw`noted{\footnote see ` + HALF_RTF + '}'));
    expect(lines(g)).toEqual(['the angle (a+b)/(2c) is small, {x} too', 'Δλ=√(1−e<sup>2</sup>)⋅∑<sub>k=1</sub><sup>n</sup> x<sub>k</sub>', 'noted[^1]', '[^1]: see (a+b)/(2c)']);
    expect(figures(g)).toEqual(CLEAR);
    expect(formulas(g)).toEqual([4]);
    expect(g.images).toEqual([]);
    expect(g.rep.items.filter((i) => i.group === 'dropped')).toEqual([]);
  }, 120_000);

  it('a formula with nothing but its picture keeps the picture', async () => {
    const g = await rtf(par('the angle ' + String.raw`{\mmath ` + PICT.slice(String.raw`{\mmathPict `.length, -1) + '}'));
    expect(formulas(g)).toEqual([]);
    expect(g.images).toHaveLength(1);
  }, 120_000);

  it('an object with no words and no picture Beuk can show is named; one with words keeps them', async () => {
    const eq = String.raw`{\object\objemb{\*\objclass Equation.3}{\*\objdata 0105}{\result {\pict\wmetafile8 0100}}}`;
    const doc = String.raw`{\object\objemb{\*\objclass Word.Document.8}{\*\objdata 0105}{\result the words of it}}`;
    const g = await rtf(par('caf\\\'e9 ' + eq) + par('here ' + doc));
    expect(item(g, 'objects').map((i) => [i.data!.n, i.before])).toEqual([[1, 'Equation.3 · café']]);
    expect(lines(g)).toEqual(['café', 'here the words of it']);
    expect(item(g, 'imageLost')).toEqual([]);
    expect(figures(g)).toEqual(CLEAR);
  }, 120_000);
});

it('a file with no object is handed on as it came', async () => {
  const g = await odtOf(op('nothing here'), {});
  const src = rtfDoc(rtfP('nothing here'));
  expect((g.api.irRtfObjects!(src) as { text: string }).text).toBe(src);
  expect(item(g, 'objects')).toEqual([]);
  const w = await importFile('b.html', null, page('<h1>Chapter One</h1><p>' + xml(PROSE) + '</p>'));
  expect(item(w, 'objects')).toEqual([]);
});
