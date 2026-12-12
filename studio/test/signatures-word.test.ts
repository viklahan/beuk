import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { inflateSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { loadClosure, setClosureLang, setClosureT, type Closure, type EpubFile } from '../src/closure/index';
import { arriveForExport } from '../src/export/state';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';

/* BEUK:signatures (V, 2026-12-12) — Word and the submission manuscript set a signature as a picture of its outline
   (svgPath in a svgWidth x svgHeight box, drawn to a PNG by the engine's signaturePng, no canvas), the caption's lines
   under it as separate lines of one paragraph. Never the family's name, never the word "Signature" in its place: a
   signature with no outline is its caption alone, and with no caption either, nothing. The title page's signature in
   place of the author's name is the picture there; the name stays in the document's properties. A book that sets no
   signature writes no picture part (docx-standard.test.ts holds those books byte for byte). */

type Rec = Record<string, unknown>;
type File = EpubFile & { base64?: boolean };
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
createRequire(import.meta.url)('../../client/assets/vendor/jszip.min.js'); // its UMD sets the global JSZip (the closure's)
type Zip = { files: Record<string, { dir: boolean; async: (t: 'string' | 'uint8array') => Promise<string | Uint8Array> }> };
const JSZip = (globalThis as unknown as { JSZip: { loadAsync: (b: ArrayBuffer) => Promise<Zip> } }).JSZip;

type Api = {
  buildDocxFiles: (look?: unknown, made?: unknown) => File[];
  buildDocxBlob: (job?: unknown) => Promise<Blob>;
  msFiles: (plan?: unknown) => File[];
  normalizeCustomFont: (f: unknown) => Rec | null;
};
let c: Closure;
const api = () => c.api as unknown as Api;
beforeAll(async () => {
  c = await loadClosure();
  setClosureT(t);
  setClosureLang('en');
}, 180_000);

const FIX = path.join(import.meta.dirname, '..', '..', 'tests', 'fixtures', 'epub-parity', 'books', 'uploaded-font.json');
const base = (JSON.parse(readFileSync(FIX, 'utf8')) as { book: Rec }).book;
const TTF = String((base.fonts as Rec[])[0]!.data); // a real TrueType file's bytes
const FAMILY = 'Jane Signature';
const AUTHOR = 'Jane Q. Writer';
const OUTLINE = { svgPath: 'M10 60 L200 10 Q215 5 220 40 Z M30 66 L60 50 L70 70 Z', svgWidth: 230, svgHeight: 72 };

function book(opts: { outline?: boolean; placement?: string | null; chapters?: string[] } = {}): Rec {
  const b = structuredClone(base) as Rec & { meta: Rec; theme: Rec; sections: Rec[] };
  b.meta.author = AUTHOR;
  b.theme.bodyFont = 'EB Garamond';
  b.fonts = [
    { id: 'sig-1', name: 'jane-signature.ttf', family: FAMILY, ext: 'ttf', mediaType: 'font/ttf', data: TTF, kind: 'signature', signatureKey: 'k1', aspectRatio: 3.2, ...(opts.outline === false ? {} : OUTLINE) },
  ];
  if (opts.placement) b.theme.titlePageSignature = { family: FAMILY, placement: opts.placement, size: 'md' };
  const chapters = b.sections.filter((s) => s.type === 'chapter');
  (opts.chapters ?? ['Yours ever,\n\n::: signature ' + FAMILY + ' | center | lg\nJane Q. Writer\nGullwick, 1924\n:::\n\nThe end of the letter.']).forEach((text, i) => {
    chapters[i]!.content = text;
  });
  return b;
}
function on(b: Rec): void {
  c.setState(arriveForExport(c, structuredClone(b)) as never);
}
const part = (files: File[], p: string) => files.find((f) => f.path === p);
const docOf = (files: File[]) => String(part(files, 'word/document.xml')?.content ?? '');
const texts = (xml: string) => [...xml.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]!);
const paraAround = (xml: string, at: number) => xml.slice(xml.lastIndexOf('<w:p>', at), xml.indexOf('</w:p>', at) + 6);
/** The PNG's size and how much of it is ink (alpha > 0), from its own bytes. */
function pngFacts(b64: string): { w: number; h: number; inked: number } {
  const bytes = Buffer.from(b64, 'base64');
  expect(bytes.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  const w = bytes.readUInt32BE(16), h = bytes.readUInt32BE(20);
  expect(bytes[24]).toBe(8); // bit depth
  expect(bytes[25]).toBe(4); // grey + alpha
  let at = 8;
  const idat: Buffer[] = [];
  while (at < bytes.length) {
    const len = bytes.readUInt32BE(at), type = bytes.subarray(at + 4, at + 8).toString('latin1');
    if (type === 'IDAT') idat.push(bytes.subarray(at + 8, at + 8 + len));
    at += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  expect(raw.length).toBe(h * (1 + w * 2));
  let inked = 0;
  for (let r = 0; r < h; r++) for (let x = 0; x < w; x++) if (raw[r * (1 + w * 2) + 1 + x * 2 + 1]! > 0) inked++;
  return { w, h, inked };
}

describe('Word sets a signature block as one picture, the caption lines under it', () => {
  it('one picture in the chapter, its relationship, its part and its type; the caption lines intact; never the family', () => {
    on(book());
    const files = api().buildDocxFiles();
    const doc = docOf(files);
    expect(doc.split('<w:drawing>').length - 1).toBe(1);
    const at = doc.indexOf('<w:drawing>');
    expect(doc.indexOf('Yours ever,')).toBeLessThan(at);
    expect(doc.indexOf('The end of the letter.')).toBeGreaterThan(at);
    const pic = paraAround(doc, at);
    expect(pic).toContain('<w:jc w:val="center"/>');
    expect(pic).toContain('r:embed="rIdSig1"');
    expect(pic).toContain('descr="Jane Q. Writer"');
    // the caption: the paragraph right after the picture's, its two lines parted by a line break
    const capAt = doc.indexOf('</w:p>', at) + 6;
    const cap = doc.slice(capAt, doc.indexOf('</w:p>', capAt) + 6);
    expect(texts(cap)).toEqual(['Jane Q. Writer', 'Gullwick, 1924']);
    expect(cap).toMatch(/Jane Q\. Writer<\/w:t><\/w:r><w:r><w:br\/><\/w:r><w:r>(<w:rPr>[\s\S]*?<\/w:rPr>)?<w:t[^>]*>Gullwick, 1924/);
    expect(doc).not.toContain(FAMILY);
    expect(texts(doc)).not.toContain('Signature');
    expect(doc).not.toContain(':::');
    const rels = String(part(files, 'word/_rels/document.xml.rels')!.content);
    expect(rels).toContain('<Relationship Id="rIdSig1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/signature1.png"/>');
    expect(String(part(files, '[Content_Types].xml')!.content)).toContain('<Default Extension="png" ContentType="image/png"/>');
    const media = files.filter((f) => f.path.startsWith('word/media/'));
    expect(media.map((f) => [f.path, f.base64])).toEqual([['word/media/signature1.png', true]]);
    const png = pngFacts(String(media[0]!.content));
    expect(png.h).toBe(240);
    expect(png.w).toBe(Math.round(230 * (236 / 72)) + 4); // the outline's own proportions
    expect(png.inked).toBeGreaterThan(500); // the outline is drawn, not an empty frame
  });

  it('the zipped .docx carries the picture as its bytes (decoded, not the base64 text)', async () => {
    on(book());
    const z = await JSZip.loadAsync(await (await api().buildDocxBlob()).arrayBuffer());
    const bytes = (await z.files['word/media/signature1.png']!.async('uint8array')) as Uint8Array;
    expect(Buffer.from(bytes.subarray(0, 8)).toString('hex')).toBe('89504e470d0a1a0a');
    const doc = (await z.files['word/document.xml']!.async('string')) as string;
    expect(doc).toContain('r:embed="rIdSig1"');
    // the job's way in (by sections) writes the same picture
    on(book());
    const z2 = await JSZip.loadAsync(await (await api().buildDocxBlob({})).arrayBuffer());
    expect(Object.keys(z2.files).filter((n) => n.startsWith('word/media/') && !z2.files[n]!.dir)).toEqual(['word/media/signature1.png']);
  });

  it('two blocks of one signature share one picture part', () => {
    const block = '::: signature ' + FAMILY + '\nJ.\n:::';
    on(book({ chapters: ['First.\n\n' + block, 'Second.\n\n' + block] }));
    const files = api().buildDocxFiles();
    expect(docOf(files).split('r:embed="rIdSig1"').length - 1).toBe(2);
    expect(files.filter((f) => f.path.startsWith('word/media/')).length).toBe(1);
  });

  it('a signature with no outline: its caption alone, no picture part, no stand-in', () => {
    on(book({ outline: false }));
    const files = api().buildDocxFiles();
    const doc = docOf(files);
    expect(doc).not.toContain('<w:drawing>');
    const chapter = doc.slice(doc.indexOf('Yours ever,'), doc.indexOf('The end of the letter.'));
    expect(texts(chapter)).toEqual(['Jane Q. Writer', 'Gullwick, 1924']); // the slice opens inside "Yours ever,"'s own run: the caption, once
    expect(doc).not.toContain(FAMILY);
    expect(texts(doc)).not.toContain('Signature');
    expect(files.some((f) => f.path.startsWith('word/media/'))).toBe(false);
    expect(String(part(files, '[Content_Types].xml')!.content)).not.toContain('image/png');
    expect(String(part(files, 'word/_rels/document.xml.rels')!.content)).not.toContain('rIdSig');
  });

  it('a block whose font the book does not hold: its caption once; with no caption, nothing', () => {
    on(book({ chapters: ['Before.\n\n::: signature Nobody Hand | right\nWith love,\nM.\n:::\n\nAfter.', 'Before the empty one.\n\n::: signature Nobody Hand\n:::\n\nAfter the empty one.'] }));
    const doc = docOf(api().buildDocxFiles());
    expect(texts(doc).filter((x) => x === 'With love,').length).toBe(1);
    expect(doc).not.toContain('Nobody Hand');
    expect(doc).not.toContain('<w:drawing>');
    const a = doc.indexOf('Before the empty one.'), b = doc.indexOf('After the empty one.');
    expect(texts(doc.slice(a, b)).slice(1)).toEqual([]);
  });
});

describe("the title page's signature in Word", () => {
  it('below the author by default: the name, then the picture', () => {
    on(book({ placement: 'below-author', chapters: ['A chapter.'] }));
    const doc = docOf(api().buildDocxFiles());
    const tp = doc.slice(0, doc.indexOf('<w:br w:type="page"/>'));
    expect(texts(tp)).toContain(AUTHOR);
    expect(tp.indexOf(AUTHOR)).toBeLessThan(tp.indexOf('<w:drawing>'));
  });

  it("in place of the author's name: the picture there, never an empty author line; the name stays in the document's properties", () => {
    on(book({ placement: 'replace-author', chapters: ['A chapter.'] }));
    const files = api().buildDocxFiles();
    const doc = docOf(files);
    const tp = doc.slice(0, doc.indexOf('<w:br w:type="page"/>'));
    expect(tp).toContain('<w:drawing>');
    expect(texts(tp)).not.toContain(AUTHOR);
    expect(tp).not.toMatch(/<w:p><w:pPr>(?:(?!<\/w:p>).)*<\/w:pPr><\/w:p>/); // no empty paragraph where the name was
    expect(String(part(files, 'docProps/core.xml')!.content)).toContain('<dc:creator>' + AUTHOR + '</dc:creator>');
  });

  it('in place of the name but with no outline to draw: the name stays printed', () => {
    on(book({ placement: 'replace-author', outline: false, chapters: ['A chapter.'] }));
    const doc = docOf(api().buildDocxFiles());
    const tp = doc.slice(0, doc.indexOf('<w:br w:type="page"/>'));
    expect(texts(tp)).toContain(AUTHOR);
    expect(tp).not.toContain('<w:drawing>');
  });
});

describe('the submission manuscript', () => {
  it('sets the block as the picture with its caption, in its own package', () => {
    on(book());
    const files = api().msFiles();
    const doc = docOf(files);
    expect(doc.split('<w:drawing>').length - 1).toBe(1);
    expect(doc).not.toContain(FAMILY);
    expect(texts(doc)).toEqual(expect.arrayContaining(['Jane Q. Writer', 'Gullwick, 1924']));
    expect(String(part(files, 'word/_rels/document.xml.rels')!.content)).toContain('Id="rIdSig1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/signature1.png"');
    expect(String(part(files, '[Content_Types].xml')!.content)).toContain('<Default Extension="png" ContentType="image/png"/>');
    expect(files.filter((f) => f.path.startsWith('word/media/')).map((f) => f.base64)).toEqual([true]);
  });

  it('a book with no signature: no picture part, no image type, no image relationship', () => {
    on(base);
    for (const files of [api().buildDocxFiles(), api().msFiles()]) {
      expect(files.some((f) => f.path.startsWith('word/media/'))).toBe(false);
      expect(String(part(files, '[Content_Types].xml')!.content)).not.toContain('png');
      expect(String(part(files, 'word/_rels/document.xml.rels')!.content)).not.toContain('rIdSig');
    }
  });
});

describe('the font record', () => {
  it("normalizeCustomFont keeps a signature's kind, key and outline; another font gains none of them", () => {
    const f = api().normalizeCustomFont({ id: 'a', family: FAMILY, ext: 'ttf', data: TTF, kind: 'signature', signatureKey: 'k1', aspectRatio: 3.2, ...OUTLINE })!;
    expect([f.kind, f.signatureKey, f.aspectRatio, f.svgPath, f.svgWidth, f.svgHeight]).toEqual(['signature', 'k1', 3.2, OUTLINE.svgPath, 230, 72]);
    const g = api().normalizeCustomFont({ id: 'b', family: 'Writer Hand', ext: 'ttf', data: TTF, svgPath: 'M0 0 L1 1 Z', svgWidth: 1, svgHeight: 1 })!;
    expect(Object.keys(g).sort()).toEqual(['data', 'ext', 'family', 'id', 'mediaType', 'name']);
  });

  it('an outline the engine cannot read draws no picture (the caption alone); a readable one draws the same bytes each time', () => {
    const b = book();
    ((b.fonts as Rec[])[0]!).svgPath = 'M0 0 X5 5 Z';
    on(b);
    const bad = api().buildDocxFiles();
    expect(docOf(bad)).not.toContain('<w:drawing>');
    expect(bad.some((f) => f.path.startsWith('word/media/'))).toBe(false);
    on(book());
    const one = String(part(api().buildDocxFiles(), 'word/media/signature1.png')!.content);
    on(book());
    expect(String(part(api().buildDocxFiles(), 'word/media/signature1.png')!.content)).toBe(one);
  });
});
