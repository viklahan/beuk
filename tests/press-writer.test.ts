import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deflateSync } from 'node:zlib';
import { inspectPdf } from '../src/jobs/pdfinspect.js';
import { PDFX_PROFILE } from '../src/jobs/iccprofile.js';
import { transparencyFacts } from '../src/jobs/pdfpress.js';
import { PressConverter } from '../src/press/convert.js';
import { PressProfile, RgbToPress } from '../src/press/icc.js';
import { encodeCmykJpeg } from '../src/press/jpeg.js';
import { decodeJpeg } from '../src/press/jpegread.js';
import { Name, PdfFile, PressUnsupported, Stream, type Dict, type Obj } from '../src/press/pdf.js';
import { book, buildPdf, plainPressProfile, RED_JPEG, type Body, type PageSpec } from './press-fixtures.js';

/** Beuk's own PDF/X-1a writer (src/press): what it makes of each thing a
 *  print interior carries, and that it refuses, with the reason, whatever
 *  it cannot convert soundly. The profile here is hand-made, so expected
 *  colours come from its definition; how the real press profile compares
 *  with LittleCMS and Ghostscript is recorded in docs/ENGINEERING.md. */

const PROFILE = plainPressProfile();
const NOW = new Date('2026-12-25T08:00:00Z');
const toPress = new RgbToPress(new PressProfile(PROFILE));

interface Made {
  bytes: Buffer;
  file: PdfFile;
  pages: Dict[];
  ink: (number | null)[];
  content(i: number): string;
  /** A resource of page `i`. */
  res(i: number, kind: string, name: string): Obj;
}

function made(c: PressConverter, ink: (number | null)[] = []): Made {
  const bytes = c.finish({ outputConditionIdentifier: PDFX_PROFILE.outputConditionIdentifier, registryName: PDFX_PROFILE.registryName, info: PDFX_PROFILE.info }, NOW);
  const file = new PdfFile(bytes);
  const pages = file.pages();
  return {
    bytes,
    file,
    pages,
    ink,
    content: (i) => file.decode(file.get(pages[i].get('Contents')) as Stream).toString('latin1'),
    res: (i, kind, name) => file.get(file.dict(file.dict(pages[i].get('Resources'))?.get(kind))?.get(name)),
  };
}

function press(pages: PageSpec[], extra: Body[] = []): Made {
  const c = new PressConverter(book(pages, extra), PROFILE);
  const ink = pages.map((_, i) => {
    const r = c.convertPage(i);
    assert.equal(r.reason, null, `page ${i + 1}: ${r.reason}`);
    return r.ink;
  });
  return made(c, ink);
}

const refusal = (page: PageSpec, extra: Body[] = []): string | null => new PressConverter(book([page], extra), PROFILE).convertPage(0).reason;

const near = (got: number[], want: number[], by = 0.004): void => {
  assert.equal(got.length, want.length, `${got} against ${want}`);
  got.forEach((v, i) => assert.ok(Math.abs(v - want[i]) <= by, `${got} against ${want}`));
};
const operands = (content: string, op: string): number[] => {
  const m = new RegExp(`((?:[-.\\d]+\\s+)+)${op}\\b`).exec(content);
  assert.ok(m, `no ${op} in ${content}`);
  return m[1].trim().split(/\s+/).map(Number);
};

const FONT = ['<</Type /FontDescriptor /FontName /AAAAAA+Serif /Flags 4 /FontBBox [0 0 1 1] /ItalicAngle 0 /Ascent 1 /Descent 0 /CapHeight 1 /StemV 1 /FontWeight 400 /FontFile2 11 0 R>>', { dict: '/Length1 9', data: 'FONTBYTES' }, '<</Type /Font /Subtype /Type0 /BaseFont /AAAAAA+Serif /Encoding /Identity-H /ToUnicode 14 0 R /DescendantFonts [13 0 R]>>', '<</Type /Font /Subtype /CIDFontType2 /BaseFont /AAAAAA+Serif /CIDSystemInfo <</Registry (Adobe) /Ordering (Identity) /Supplement 0>> /DW 0 /W [1 [500]] /CIDToGIDMap /Identity /FontDescriptor 10 0 R>>', { dict: '', data: 'begincmap TOUNICODE endcmap' }] satisfies Body[];

test('black text is black ink only, greys stay grey, colours go through the press profile', () => {
  const m = press([{ content: 'q 0 0 0 rg 0.5 .5 0.5 RG 0 0 9 9 re B 0.8 0.1 0.1 rg 0 0 5 5 re f Q' }]);
  const c = m.content(0);
  assert.match(c, /(^|\s)0 g\s/);
  assert.match(c, /\.5 G\s/);
  assert.doesNotMatch(c, /\b(rg|RG|K)\b/);
  const want = toPress.convert(0.8, 0.1, 0.1);
  near(operands(c, 'k'), want);
  assert.ok(want[0] === 0 && want[1] > 0.3 && want[2] > 0.3, 'red is magenta and yellow on this press');
  assert.equal(m.ink[0], Math.max(100, want.reduce((a, b) => a + b, 0) * 100));
});

test('the profile lands white on paper, black on full black, and pictures and vectors agree', () => {
  near(toPress.convert(1, 1, 1), [0, 0, 0, 0], 0.006);
  near(toPress.convert(0, 0, 0), [0, 0, 0, 1], 0.006);
  const rgb = Uint8Array.from([255, 255, 255, 0, 0, 0, 200, 30, 30, 30, 90, 200, 17, 201, 88]);
  const out = new Uint8Array(20);
  toPress.convertPixels(rgb, 3, 5, out);
  for (let i = 0; i < 5; i += 1) near([...out.subarray(i * 4, i * 4 + 4)].map((v) => v / 255), toPress.convert(rgb[i * 3] / 255, rgb[i * 3 + 1] / 255, rgb[i * 3 + 2] / 255), 0.02);
});

test('fonts stay embedded byte for byte, with the text and its Unicode map; screen marks are left behind', () => {
  const m = press(
    [{ content: '/P <</MCID 0>> BDC BT /F1 11 Tf 1 0 0 -1 40 600 Tm <0001> Tj ET EMC /Span <</ActualText (fi)>> BDC BT /F1 11 Tf <0002> Tj ET EMC', resources: '/Font <</F1 12 0 R>>', keys: '/Annots [<</Type /Annot /Subtype /Link /Rect [0 0 1 1]>>] /StructParents 0 /Tabs /S' }],
    FONT,
  );
  const c = m.content(0);
  assert.match(c, /<0001>\s*Tj/);
  assert.match(c, /ActualText<6669>/, 'what a ligature reads as is kept');
  assert.doesNotMatch(c, /MCID/);
  const font = m.res(0, 'Font', 'F1') as Dict;
  assert.match(m.file.decode(m.file.get(font.get('ToUnicode')) as Stream).toString(), /TOUNICODE/);
  const cid = m.file.dict((m.file.get(font.get('DescendantFonts')) as Obj[])[0])!;
  const desc = m.file.dict(cid.get('FontDescriptor'))!;
  assert.equal(m.file.decode(m.file.get(desc.get('FontFile2')) as Stream).toString(), 'FONTBYTES');
  assert.equal(desc.has('FontWeight'), false, 'a key PDF 1.3 does not know');
  assert.equal(m.pages[0].has('Annots'), false);
  assert.equal(inspectPdf(m.bytes).fontsAllEmbedded, true);
});

test('a font that is not embedded stops the page', () => {
  const extra = [...FONT] as Body[];
  extra[0] = '<</Type /FontDescriptor /FontName /AAAAAA+Serif /Flags 4>>';
  assert.match(String(refusal({ content: 'BT /F1 9 Tf <0001> Tj ET', resources: '/Font <</F1 12 0 R>>' }, extra)), /font .*Serif is not embedded/);
});

test('the file declares PDF/X-1a:2001: version, intent with its profile, keys, dates, ID, boxes', () => {
  const m = press([{ content: '0 g 0 0 1 1 re f', keys: '/MediaBox [0 0 441 666] /BleedBox [0 0 441 666] /TrimBox [0 9 432 657]' }, { content: '' }]);
  const text = m.bytes.toString('latin1');
  assert.ok(text.startsWith('%PDF-1.3\n'));
  const x = inspectPdf(m.bytes);
  assert.equal(x.pageCount, 2);
  assert.deepEqual([x.pdfx.version, x.pdfx.conformance], ['PDF/X-1:2001', 'PDF/X-1a:2001']);
  assert.equal(x.pdfx.outputIntent, true);
  const info = m.file.dict(m.file.trailer.get('Info'))!;
  const s = (k: string): string => (info.get(k) as { bytes: Buffer }).bytes.toString('latin1');
  assert.equal(s('Title'), 'The Harbour');
  assert.equal(s('Author'), 'A Writer');
  assert.equal(s('GTS_PDFXVersion'), 'PDF/X-1:2001');
  assert.equal(s('GTS_PDFXConformance'), 'PDF/X-1a:2001');
  assert.equal(s('ModDate'), "D:20261225080000+00'00'");
  assert.equal((info.get('Trapped') as Name).v, 'False');
  assert.equal((m.file.trailer.get('ID') as Obj[]).length, 2);
  const root = m.file.dict(m.file.trailer.get('Root'))!;
  assert.deepEqual([...root.keys()].sort(), ['OutputIntents', 'Pages', 'Type'], 'no outline, structure, script or metadata');
  const intent = m.file.dict((m.file.get(root.get('OutputIntents')) as Obj[])[0])!;
  assert.ok(m.file.decode(m.file.get(intent.get('DestOutputProfile')) as Stream).equals(PROFILE));
  assert.deepEqual(m.pages[0].get('TrimBox'), [0, 9, 432, 657], 'the bleed stays outside the trim');
  assert.deepEqual(m.pages[0].get('BleedBox'), [0, 0, 441, 666]);
  assert.deepEqual(m.pages[1].get('TrimBox'), [0, 0, 432, 648], 'a page without bleed states its trim too');
  // The same book at the same moment is the same file.
  assert.ok(press([{ content: 'q Q' }]).bytes.equals(press([{ content: 'q Q' }]).bytes));
});

test('an RGB JPEG becomes a CMYK JPEG of the same size, and the same picture is stored once', () => {
  const image = (): Body => ({ dict: '/Type /XObject /Subtype /Image /Width 16 /Height 16 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /ColorTransform 0', data: RED_JPEG });
  const m = press(
    [
      { content: 'q 9 0 0 9 0 0 cm /X1 Do Q', resources: '/XObject <</X1 10 0 R>>' },
      { content: 'q 9 0 0 9 0 0 cm /X1 Do Q', resources: '/XObject <</X1 11 0 R>>' },
    ],
    [image(), image()],
  );
  const s = m.res(0, 'XObject', 'X1') as Stream;
  assert.equal((m.file.get(s.dict.get('ColorSpace')) as Name).v, 'DeviceCMYK');
  const px = decodeJpeg(s.raw);
  assert.deepEqual([px.width, px.height, px.components], [16, 16, 4]);
  const want = toPress.convert(200 / 255, 30 / 255, 30 / 255);
  near([...px.data.subarray(0, 4)].map((v) => v / 255), want, 0.03);
  assert.ok(Math.abs(m.ink[0]! - want.reduce((a, b) => a + b, 0) * 100) < 6, `ink ${m.ink[0]}`);
  assert.equal(m.res(1, 'XObject', 'X1'), s, 'two copies in the source, one in the press file');
});

test('lossless, palette, grey and inline pictures', () => {
  const rgb = Buffer.from([255, 0, 0, 0, 0, 0, 255, 255, 255, 0, 0, 255]);
  const img = (dict: string, data: Buffer): Body => ({ dict: `/Type /XObject /Subtype /Image /Width 2 /Height 2 ${dict} /Filter /FlateDecode`, data: deflateSync(data) });
  const m = press(
    [
      {
        content: 'q /X1 Do /X2 Do /X3 Do Q q BI /W 2 /H 1 /CS /RGB /BPC 8 ID \x00\x00\x00\xff\x00\x00 EI Q',
        resources: '/XObject <</X1 10 0 R /X2 11 0 R /X3 12 0 R>>',
      },
    ],
    [
      img('/ColorSpace /DeviceRGB /BitsPerComponent 8', rgb),
      img('/ColorSpace [/Indexed /DeviceRGB 1 <0000FFFFFFFF>] /BitsPerComponent 1', Buffer.from([0x40, 0x80])),
      img('/ColorSpace /DeviceGray /BitsPerComponent 8', Buffer.from([0, 80, 160, 255])),
    ],
  );
  const cmyk = m.file.decode(m.res(0, 'XObject', 'X1') as Stream);
  assert.equal(cmyk.length, 16);
  near([...cmyk.subarray(0, 4)].map((v) => v / 255), toPress.convert(1, 0, 0), 0.02);
  const palette = m.res(0, 'XObject', 'X2') as Stream;
  const space = m.file.get(palette.dict.get('ColorSpace')) as Obj[];
  assert.equal((space[1] as Name).v, 'DeviceCMYK');
  near([...(space[3] as { bytes: Buffer }).bytes.subarray(0, 4)].map((v) => v / 255), toPress.convert(0, 0, 1), 0.01);
  assert.deepEqual([...m.file.decode(palette)], [0x40, 0x80], 'the indices are untouched');
  assert.deepEqual([...m.file.decode(m.res(0, 'XObject', 'X3') as Stream)], [0, 80, 160, 255]);
  assert.doesNotMatch(m.content(0), /\bBI\b/);
  const inline = m.res(0, 'XObject', /\/(BeukInline\d+) Do/.exec(m.content(0))![1]) as Stream;
  near([...m.file.decode(inline).subarray(0, 4)].map((v) => v / 255), [0, 0, 0, 1], 0.02);
  assert.deepEqual(transparencyFacts(m.bytes), { constantAlpha: 0, softMasks: 0, imageSoftMasks: 0, blendModes: 0, groups: 0 });
});

test('gradients, drawings and patterns are converted where their colours are', () => {
  const m = press(
    [{ content: '/Pattern cs /P1 scn 0 0 9 9 re f /P2 scn 0 0 9 9 re f /X1 Do', resources: '/Pattern <</P1 10 0 R /P2 11 0 R>> /XObject <</X1 12 0 R>>' }],
    [
      '<</Type /Pattern /PatternType 2 /Shading <</ShadingType 2 /ColorSpace /DeviceRGB /Coords [0 0 9 0] /Extend [true true] /Function <</FunctionType 2 /Domain [0 1] /C0 [1 0 0] /C1 [0 0 1] /N 1>>>>>>',
      { dict: '/Type /Pattern /PatternType 1 /PaintType 1 /TilingType 1 /BBox [0 0 4 4] /XStep 4 /YStep 4 /Resources <<>>', data: '0 0 1 rg 0 0 2 2 re f' },
      { dict: '/Type /XObject /Subtype /Form /BBox [0 0 9 9] /Group <</S /Transparency /I true>> /Resources <</ExtGState <</G3 <</ca 1 /BM /Normal>>>>>>', data: '/G3 gs 1 0 0 rg 0 0 1 1 re f' },
    ],
  );
  const blue = toPress.convert(0, 0, 1);
  const red = toPress.convert(1, 0, 0);
  const shading = m.file.dict((m.res(0, 'Pattern', 'P1') as Dict).get('Shading'))!;
  assert.equal((m.file.get(shading.get('ColorSpace')) as Name).v, 'DeviceCMYK');
  const samples = m.file.decode(m.file.get(shading.get('Function')) as Stream);
  near([0, 1, 2, 3].map((i) => samples.readUInt16BE(i * 2) / 65535), red);
  near([0, 1, 2, 3].map((i) => samples.readUInt16BE(samples.length - 8 + i * 2) / 65535), blue);
  near(operands(m.file.decode(m.res(0, 'Pattern', 'P2') as Stream).toString('latin1'), 'k'), blue);
  const form = m.res(0, 'XObject', 'X1') as Stream;
  near(operands(m.file.decode(form).toString('latin1'), 'k'), red);
  assert.equal(form.dict.has('Group'), false, 'a group of opaque parts looks the same without it');
});

test('a picture mask that is fully on or off becomes a stencil; one that hides nothing goes', () => {
  const alpha = (a: number[]): Body => ({ dict: '/Type /XObject /Subtype /Image /Width 2 /Height 2 /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode', data: deflateSync(Buffer.from(a)) });
  const image = (mask: number): Body => ({ dict: `/Type /XObject /Subtype /Image /Width 2 /Height 2 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /SMask ${mask} 0 R`, data: deflateSync(Buffer.alloc(12, 90)) });
  const page = { content: '/X1 Do', resources: '/XObject <</X1 10 0 R>>' };
  const hard = press([page], [image(11), alpha([255, 0, 255, 255])]).res(0, 'XObject', 'X1') as Stream;
  assert.equal(hard.dict.has('Mask'), true);
  assert.equal(hard.dict.has('SMask'), false);
  const opaque = press([page], [image(11), alpha([255, 255, 255, 255])]).res(0, 'XObject', 'X1') as Stream;
  assert.equal(opaque.dict.has('Mask') || opaque.dict.has('SMask'), false);
  assert.match(String(refusal(page, [image(11), alpha([255, 128, 255, 255])])), /soft, see-through parts \(live transparency\)/);
});

test('what cannot be converted soundly is refused with its reason, never written', () => {
  const gs = (dict: string): PageSpec => ({ content: '/G1 gs 0 0 1 1 re f', resources: `/ExtGState <</G1 <<${dict}>>>>` });
  const cases: [PageSpec, RegExp][] = [
    [gs('/ca .4'), /see-through colour \(live transparency, 40% opaque\)/],
    [gs('/BM /Multiply'), /blends colours \(live transparency, Multiply\)/],
    [gs('/SMask <</S /Luminosity>>'), /soft mask/],
    [gs('/HT /Default'), /graphics state sets \/HT/],
    [{ content: '0 0 1 1 re f 1 2 frobnicate' }, /frobnicate/],
    [{ content: '/CS1 cs 1 0 0 scn 0 0 1 1 re f', resources: '/ColorSpace <</CS1 [/Lab <</WhitePoint [1 1 1]>>]>>' }, /colour space that is not converted \(Lab\)/],
    [{ content: '/Pattern cs /P1 scn 0 0 1 1 re f', resources: '/Pattern <</P1 <</PatternType 2 /Shading <</ShadingType 1 /ColorSpace /DeviceRGB /Function <</FunctionType 4>>>>>>>>' }, /repeating or conic gradient/],
    [{ content: 'q', keys: '/UserUnit 2' }, /units of its own/],
    [{ content: 'q Q', keys: '/Surprise 1' }, /carries \/Surprise/],
  ];
  for (const [page, reason] of cases) assert.match(String(refusal(page)), reason);
  // One such page leaves the others alone, and the file is not finished without it.
  const c = new PressConverter(book([{ content: '0 g' }, gs('/ca .4')]), PROFILE);
  assert.equal(c.convertPage(0).reason, null);
  assert.ok(c.convertPage(1).reason);
  assert.throws(() => made(c), /page 2 was never converted/);
  assert.throws(() => new PressConverter(Buffer.from('%PDF-1.4 cut short'), PROFILE), PressUnsupported);
  assert.throws(() => new PressConverter(book([{ content: '' }]), Buffer.alloc(200)), PressUnsupported);
});

test('pages another converter made are taken into the file at their places', () => {
  const c = new PressConverter(book([{ content: '0 g (one) Tj' }, { content: '/G1 gs', resources: '/ExtGState <</G1 <</ca .4>>>>', keys: '/MediaBox [0 0 441 666] /TrimBox [0 9 432 657]' }, { content: '0 g (three) Tj' }]), PROFILE);
  assert.deepEqual([0, 1, 2].map((i) => c.convertPage(i).reason === null), [true, false, true]);
  const elsewhere = buildPdf(['<</Type /Catalog /Pages 2 0 R>>', '<</Type /Pages /Kids [3 0 R] /Count 1>>', '<</Type /Page /Parent 2 0 R /MediaBox [0 0 441 666] /Contents 4 0 R /Resources <</Font <</F 5 0 R>>>>>>', { dict: '', data: '0 0 0 1 k (two) Tj' }, '<</Type /Font /Marker (kept)>>']);
  assert.throws(() => c.takePages(elsewhere, [1, 2]), /the pages converted elsewhere are 1, not the 2/);
  assert.throws(() => c.takePages(elsewhere, [0]), /page 1 came back .* with another page box/);
  c.takePages(elsewhere, [1]);
  const m = made(c);
  assert.deepEqual([0, 1, 2].map((i) => /\((\w+)\)/.exec(m.content(i))![1]), ['one', 'two', 'three']);
  assert.ok((m.res(1, 'Font', 'F') as Dict).has('Marker'));
  assert.deepEqual(m.pages[1].get('TrimBox'), [0, 9, 432, 657], "the renderer's boxes, not the other converter's");
});

test('the CMYK JPEG encoder: what it reports as ink is what a reader gets back', () => {
  const w = 21;
  const h = 13;
  const px = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i += 1) px.set([(i * 7) % 256, (i % w) * 12, Math.floor(i / w) * 19, i % 3 ? 0 : 60], i * 4);
  const { jpeg, maxInk } = encodeCmykJpeg(px, w, h);
  const back = decodeJpeg(jpeg);
  assert.deepEqual([back.width, back.height, back.components], [w, h, 4]);
  let max = 0;
  let off = 0;
  for (let i = 0; i < w * h; i += 1) {
    max = Math.max(max, back.data[i * 4] + back.data[i * 4 + 1] + back.data[i * 4 + 2] + back.data[i * 4 + 3]);
    for (let k = 0; k < 4; k += 1) off += Math.abs(back.data[i * 4 + k] - px[i * 4 + k]);
  }
  assert.ok(Math.abs(maxInk - (max / 255) * 100) < 0.01);
  assert.ok(off / px.length < 2, `mean error ${off / px.length}`);
});
