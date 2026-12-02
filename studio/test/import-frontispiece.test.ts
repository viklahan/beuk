// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import { docx, importFile, setupImport, wp, xml, type Got, type Rec } from './import-given';

/* What a frontispiece holds after an import, when the file gave its picture no description (V on prod, 2026-12-01,
   "The House of Mirrors": the editor showed "s71fcgx3" on the Frontispiece's page; the Beuk connector read the stored
   text as "![](img:s71fcgx3)"). Held here: a Word book with a Frontispiece heading over a picture that has no
   description, and an EPUB whose frontispiece page is a picture with alt="", both come in as a frontispiece whose text
   is ONE whole picture marker, "![](img:<id>)", pointing at a picture in the book's library, and nothing else: no
   stray text, no id written as words. So the import's data is sound; the id on the page was the editor drawing it
   (editor-picture-marker.test.ts). The files are made up for the test. */

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const BODY = 'The ferry left before the light and nobody on the quay looked back at the harbour.';
const MARKER = /^!\[\]\(img:([A-Za-z0-9_-]+)\)$/;

/** a Word picture with no title and no description */
const draw = (id: number) => '<w:p><w:r><w:drawing><wp:inline><wp:extent cx="9525" cy="9525"/><wp:docPr id="' + id + '" name="Picture ' + id + '"/>'
  + '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="' + id + '" name="p"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdP1"/></pic:blipFill><pic:spPr/></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>';

/** an EPUB 3 whose first page is Text/frontispiece.xhtml, a picture with alt="" */
async function epubWithFrontispiece(): Promise<Uint8Array> {
  const z = new ((globalThis as Rec).JSZip as new () => { file: (p: string, s: string, o?: Rec) => void; generateAsync: (o: Rec) => Promise<Uint8Array> })();
  const page = (title: string, body: string) => '<?xml version="1.0" encoding="UTF-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>' + xml(title) + '</title></head><body>' + body + '</body></html>';
  const files: [string, string][] = [
    ['Text/frontispiece.xhtml', page('Frontispiece', '<div class="plate-full"><img src="../Images/f.png" alt=""/></div>')],
    ['Text/c1.xhtml', page('Chapter 1', '<h1>Chapter 1</h1><p>' + xml(BODY) + '</p>')],
    ['Text/c2.xhtml', page('Chapter 2', '<h1>Chapter 2</h1><p>The second chapter stands here so that the book has two.</p>')],
  ];
  z.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  z.file('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
  z.file('OEBPS/content.opf', '<?xml version="1.0" encoding="UTF-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">urn:uuid:0</dc:identifier><dc:title>As Given</dc:title><dc:creator>A. Writer</dc:creator><dc:language>en</dc:language></metadata>'
    + '<manifest>' + files.map(([p], i) => '<item id="t' + i + '" href="' + p + '" media-type="application/xhtml+xml"/>').join('') + '<item id="f" href="Images/f.png" media-type="image/png"/></manifest>'
    + '<spine>' + files.map((_, i) => '<itemref idref="t' + i + '"/>').join('') + '</spine></package>');
  for (const [p, s] of files) z.file('OEBPS/' + p, s);
  z.file('OEBPS/Images/f.png', PNG, { base64: true });
  return z.generateAsync({ type: 'uint8array' });
}

function frontispieceOf(g: Got) {
  const fs = g.secs.filter((s) => s.type === 'frontispiece');
  expect(fs.map((s) => s.kind), 'one frontispiece, in the front matter').toEqual(['front']);
  return fs[0]!;
}

beforeAll(async () => { await setupImport('import-frontispiece'); }, 180_000);

describe('an imported frontispiece whose picture has no description holds one whole picture marker and nothing else', () => {
  it.each([
    ['frontispiece.docx', async () => importFile('frontispiece.docx', await docx(wp('Frontispiece', true) + draw(1) + wp('Chapter 1', true) + wp(BODY) + wp('Chapter 2', true) + wp('The second chapter stands here so that the book has two.'), { 'word/media/p1.png': PNG }), '')],
    ['frontispiece.epub', async () => importFile('frontispiece.epub', await epubWithFrontispiece(), '')],
  ])('%s', async (_name, run) => {
    const g = await run();
    const f = frontispieceOf(g);
    const m = MARKER.exec(f.content);
    expect(m, 'the stored text: ' + JSON.stringify(f.content)).not.toBeNull();
    expect(g.images.map((im) => im.id), 'the marker points at a picture in the library').toContain(m![1]);
    // the picture's id is nowhere in the book's text but inside that marker
    for (const s of g.secs) expect(String(s.content).split(m![1]!).length - 1, s.type + ' ' + s.title).toBe(s === f ? 1 : 0);
  }, 120_000);
});
