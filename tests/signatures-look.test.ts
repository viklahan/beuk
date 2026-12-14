import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { epubState } from '../src/book/epub/state.js';
import { studioLook, type RawLook } from '../src/book/look/closure.js';
import { readBook } from '../src/book/read.js';
import { docFontData, lookFontFaceCss, prepareLook, withLookFonts, type StoredLook } from '../src/shares/look.js';
import { collectImages, renderSnapshot } from '../src/shares/render.js';

/* BEUK:signatures — a signature as the pages set it (the studio's own sectionHtml / buildBookCss, lifted into the look
   worker exactly as the EPUB build lifts them): the glyph in its own face through a class (sig-f-<hash>), which a
   beta reader's styled share keeps (its sanitiser drops style=), the font itself among the fonts the share serves;
   a block whose font the book does not hold sets its caption alone, once; one with neither sets nothing; the family
   is never printed. The title page's signature in place of the author's name keeps the name in the book's details
   and as the glyph's accessible name. */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLIENT = path.join(ROOT, 'client');
const FIX = path.join(ROOT, 'tests', 'fixtures');
const BUILT_AT = new Date('2026-12-12T12:00:00Z');

type Rec = Record<string, unknown>;
/** A real TrueType file's bytes (the fixture's uploaded face): the share checks the TrueType magic, not the glyphs. */
const base = (JSON.parse(readFileSync(path.join(FIX, 'epub-parity/books/uploaded-font.json'), 'utf8')) as { book: Rec }).book;
const TTF = String((base.fonts as Rec[])[0]!.data);
const FAMILY = 'Jane Signature';
const AUTHOR = 'Jane Q. Writer';

function bookWith(placement: string): Rec {
  const b = structuredClone(base) as Rec & { meta: Rec; theme: Rec; sections: Rec[] };
  b.meta.author = AUTHOR;
  b.theme.bodyFont = 'EB Garamond'; // the fixture's own face out of the way: the signature is the one uploaded font worn
  b.fonts = [
    { id: 'sig-1', name: 'jane-signature.ttf', family: FAMILY, ext: 'ttf', mediaType: 'font/ttf', data: TTF, kind: 'signature', signatureKey: 'k1', aspectRatio: 3.2, svgPath: 'M10 60 L200 10 L220 40 Z', svgWidth: 230, svgHeight: 72 },
  ];
  b.theme.titlePageSignature = { family: FAMILY, placement, size: 'md' };
  const chapters = b.sections.filter((s) => s.type === 'chapter');
  chapters[0]!.content = 'Yours ever,\n\n::: signature ' + FAMILY + ' | center | lg\nJane Q. Writer\nGullwick, 1924\n:::\n\nThe end of the letter.';
  chapters[1]!.content = 'A note from a friend.\n\n::: signature Nobody Hand | right | sm\nWith love,\nM.\n:::\n\nAfter the note.';
  chapters[2]!.content = 'Before the empty one.\n\n::: signature Nobody Hand\n:::\n\nAfter the empty one.';
  return b;
}

const built = new Map<string, Promise<{ raw: RawLook; doc: Rec }>>();
function lookOf(placement: string) {
  let p = built.get(placement);
  if (!p) {
    const doc = bookWith(placement);
    const read = readBook(doc);
    assert.equal(read.status, 'ok', 'readBook status');
    const state = epubState(read.book, 'generic');
    p = studioLook(CLIENT).build(state, { lang: 'en' }).then((raw) => ({ raw, doc }));
    built.set(placement, p);
  }
  return p;
}
const sectionHtml = (raw: RawLook, i: number) => raw.sections.filter((s) => s.type === 'chapter')[i]!.html;
const between = (html: string, a: string, b: string) => html.slice(html.indexOf(a) + a.length, html.indexOf(b));

test('a signature block: the glyph in its face by a class, the caption lines under it, never the family', async () => {
  const { raw } = await lookOf('below-author');
  const html = sectionHtml(raw, 0);
  const m = /<figure class="sig-block sig-align-center sig-size-lg"><span class="sig-glyph (sig-f-[0-9a-f]+)" role="img" aria-label="Jane Q\. Writer">&#xE090;<\/span><figcaption class="sig-caption">Jane Q\. Writer<br\/>Gullwick, 1924<\/figcaption><\/figure>/.exec(html);
  assert.ok(m, html);
  assert.ok(!html.includes(FAMILY), 'the family is markup, never printed');
  assert.ok(!html.includes(':::'), 'no fence reaches the page');
  // the stylesheet binds the class to the face, and only because the book sets a signature
  assert.match(raw.css, new RegExp('\\.' + m![1] + ' \\{ font-family: ["\']' + FAMILY + '["\']'));
  assert.deepEqual(raw.uploadedFonts.map((f) => f.family), [FAMILY], 'the signature font is among the fonts the book wears');
});

test("a block whose font the book does not hold sets its caption alone, once; with no caption, nothing", async () => {
  const { raw } = await lookOf('below-author');
  const withCaption = sectionHtml(raw, 1);
  assert.equal(withCaption.split('With love,').length - 1, 1, 'the caption once: ' + withCaption);
  assert.match(withCaption, /<figure class="sig-block sig-align-right sig-size-sm"><figcaption class="sig-caption">With love,<br\/>M\.<\/figcaption><\/figure>/);
  assert.ok(!withCaption.includes('sig-glyph'), 'no glyph without its font');
  assert.ok(!withCaption.includes('Nobody Hand'), 'never the family');
  const empty = sectionHtml(raw, 2);
  const mid = between(empty, 'Before the empty one.', 'After the empty one.');
  assert.ok(!/sig-|Nobody|Signature/.test(mid), 'nothing set between the paragraphs: ' + mid);
});

test("a beta reader's styled share keeps the class, carries the rule in its stylesheet, and serves the font", async () => {
  const { raw, doc } = await lookOf('below-author');
  const prepared = prepareLook(raw, renderSnapshot(doc, 'Untitled').snapshot, collectImages(doc), BUILT_AT, 'test-engine');
  assert.ok(!('why' in prepared), `prepared (why: ${'why' in prepared ? prepared.why : ''})`);
  const look = (prepared as { look: StoredLook }).look;
  const all = look.sections.map((s) => s.html).join('\n');
  const cls = /class="sig-glyph (sig-f-[0-9a-f]+)"/.exec(all);
  assert.ok(cls, 'the sanitised share keeps the glyph and its class');
  assert.ok(!/style=/.test(all.slice(all.indexOf('sig-glyph') - 200, all.indexOf('sig-glyph') + 200)), 'no inline style carries it');
  assert.match(look.css, new RegExp('\\.' + cls![1] + '\\s*\\{\\s*font-family:\\s*["\']' + FAMILY + '["\']'), 'the checked stylesheet keeps the face rule');
  const served = withLookFonts(look, raw.uploadedFonts, docFontData(doc));
  assert.deepEqual(served.fonts!.map((f) => f.family), [FAMILY], 'the font file reaches the share');
  assert.deepEqual(served.fontsLeftOut, []);
  assert.match(lookFontFaceCss('tok', served.fonts), new RegExp('@font-face\\{font-family:"' + FAMILY + '";src:url\\("/read/tok/font/[0-9a-f]{16}\\.ttf"\\)'));
});

test("the title page: below the author's name by default; in its place, the name stays the book's and the glyph's accessible name", async () => {
  const below = (await lookOf('below-author')).raw.sections.find((s) => s.type === 'titlepage')!.html;
  assert.match(below, /<p class="tp-author">Jane Q\. Writer<\/p><p class="tp-sig tp-sig-md"><span class="sig-glyph sig-f-[0-9a-f]+" role="img" aria-label="Jane Q\. Writer">&#xE090;<\/span><\/p>/);
  const replaced = await lookOf('replace-author');
  const tp = replaced.raw.sections.find((s) => s.type === 'titlepage')!.html;
  assert.ok(!tp.includes('tp-author'), 'the printed name line gives way to the signature');
  assert.match(tp, /<p class="tp-sig tp-sig-md"><span class="sig-glyph sig-f-[0-9a-f]+" role="img" aria-label="Jane Q\. Writer">&#xE090;<\/span><\/p>/);
  assert.equal((replaced.doc.meta as Rec).author, AUTHOR, "the book's details keep the author");
});

test('a book that sets no signature: no signature rules in its stylesheet', async () => {
  const doc = structuredClone(base);
  const read = readBook(doc);
  const raw = await studioLook(CLIENT).build(epubState(read.book, 'generic'), { lang: 'en' });
  assert.ok(!/sig-/.test(raw.css), 'no .sig- rule');
});
