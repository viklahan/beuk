// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import { toDoc, toText, type ConvertStats } from '../../src/book/editor/convert.js';
import { blocksOf, CLEAR, docx, epub, figures, importFile, odt, oh, page, pdf, pdfPara, rtfDoc, rtfEsc, rtfH, rw, setupImport, W_NS, wp, xml, type Got, type Sec } from './import-given';

/* Superscript, subscript and strikethrough kept from imports (step 3 of 3; the design: docs/superpowers/specs/
   2026-12-09-sup-sub-strike-design.md, "Imports"). V, 2026-12-09: keep what arrives. Each importer stores the marks it
   already detects as 10<sup>3</sup>, H<sub>2</sub>O and <s>gone</s> instead of counting them as dropped; tag-shaped
   words the file gives as words are stored escaped (\<s>), and the report counts the marks as kept. Every text here is
   made up for the test. */

const BS = String.fromCharCode(92);
const NL = String.fromCharCode(10);
/** the stored forms (Global Constraints of the plan): outer to inner, link, strong, em, s, sup/sub */
const LINE1 = '10<sup>3</sup> and H<sub>2</sub>O and <s>gone</s>';
const LINE2 = 'Raised **<s><sup>4</sup></s>** here.';
const LINE3 = 'Again **<s><sup>4</sup></s>** here.';
const LINE4 = 'The words ' + BS + '<s>x' + BS + '</s> stay words.';
const LINE5 = '<s>one</s>' + BS + NL + '<s>two</s>';

const chapter = (g: Got, re: RegExp): Sec | undefined => g.secs.find((s) => s.type === 'chapter' && re.test(s.title));
const shape = (g: Got) => JSON.stringify(g.secs.map((s) => [s.type, s.title, String(s.content || '').slice(0, 80)]));
const items = (g: Got, kind: string) => g.rep.items.filter((it) => it.kind === kind);
const carried = (g: Got) => (g.rep as unknown as { carried: Record<string, number> | null }).carried;
/** no pair of the three opens on one line and closes on another (Review Focus 4) */
const pairsPerLine = (content: string) => content.split(NL).every((l) => ['s', 'sup', 'sub'].every((t) => (l.match(new RegExp('(?<!\\\\)<' + t + '>', 'g')) || []).length === (l.match(new RegExp('(?<!\\\\)</' + t + '>', 'g')) || []).length));
/** the editor reads the block with no raw block and writes it back byte for byte */
const editorKeeps = (block: string) => { const st: ConvertStats = { blocks: 0, raw: 0, rawWhy: {} }; const back = toText(toDoc(block, st)); return { same: back === block, raw: st.raw }; };

/* ---- the same small book in each format the shared walk reads, and RTF ---- */
/* a Word run: its words, and its run properties */
const wr = (s: string, rPr = '') => '<w:r>' + (rPr ? '<w:rPr>' + rPr + '</w:rPr>' : '') + '<w:t xml:space="preserve">' + xml(s) + '</w:t></w:r>';
const SUP = '<w:vertAlign w:val="superscript"/>', SUB = '<w:vertAlign w:val="subscript"/>', STRIKE = '<w:strike/>', BOLD = '<w:b/>';
async function docxBook(): Promise<Got> {
  const body = wp('Chapter 1: Dawn', true)
    + '<w:p>' + wr('10') + wr('3', SUP) + wr(' and H') + wr('2', SUB) + wr('O and ') + wr('gone', STRIKE) + '</w:p>'
    + '<w:p>' + wr('Raised ') + wr('4', BOLD + STRIKE + SUP) + wr(' here.') + '</w:p>'
    + '<w:p>' + wr('Again ') + wr('4', BOLD + STRIKE + SUP) + wr(' here.') + '</w:p>'
    + '<w:p>' + wr('The words <s>x</s> stay words.') + '</w:p>'
    + '<w:p><w:r><w:rPr>' + STRIKE + '</w:rPr><w:t>one</w:t><w:br/><w:t>two</w:t></w:r></w:p>'
    + '<w:p>' + wr('Salted') + '<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteReference w:id="2"/></w:r>' + wr(' fish.') + '</w:p>'
    + '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr>' + wr('Chapter 2: Lamp of 10') + wr('3', SUP) + '</w:p>' + wp('The second.')
    + wp('Chapter 3: The <s> Lamp', true) + wp('The third.');
  const notes = '<?xml version="1.0" encoding="UTF-8"?><w:footnotes ' + W_NS + '><w:footnote w:type="separator" w:id="0"><w:p><w:r><w:separator/></w:r></w:p></w:footnote>'
    + '<w:footnote w:id="2"><w:p><w:r><w:rPr><w:rStyle w:val="FootnoteReference"/><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteRef/></w:r>' + wr(' A note.') + '</w:p></w:footnote></w:footnotes>';
  return importFile('marks.docx', await docx(body, { 'word/footnotes.xml': notes }), '');
}
const ODT_STYLES = '<style:style style:name="Tsup" style:family="text"><style:text-properties style:text-position="super 58%"/></style:style>'
  + '<style:style style:name="Tsub" style:family="text"><style:text-properties style:text-position="sub 58%"/></style:style>'
  + '<style:style style:name="Tst" style:family="text"><style:text-properties style:text-line-through-style="solid"/></style:style>'
  + '<style:style style:name="Tb" style:family="text"><style:text-properties fo:font-weight="bold"/></style:style>';
const os = (style: string, inner: string) => '<text:span text:style-name="' + style + '">' + inner + '</text:span>';
async function odtBook(): Promise<Got> {
  const body = oh('Chapter 1: Dawn')
    + '<text:p>10' + os('Tsup', '3') + ' and H' + os('Tsub', '2') + 'O and ' + os('Tst', 'gone') + '</text:p>'
    + '<text:p>Raised ' + os('Tb', os('Tst', os('Tsup', '4'))) + ' here.</text:p>'
    + '<text:p>Again ' + os('Tsup', os('Tst', os('Tb', '4'))) + ' here.</text:p>'
    + '<text:p>' + xml('The words <s>x</s> stay words.') + '</text:p>'
    + '<text:p>' + os('Tst', 'one<text:line-break/>two') + '</text:p>'
    + '<text:p>Salted<text:note text:id="ftn1" text:note-class="footnote"><text:note-citation>1</text:note-citation><text:note-body><text:p>A note.</text:p></text:note-body></text:note> fish.</text:p>'
    + '<text:h text:outline-level="1">Chapter 2: Lamp of 10' + os('Tsup', '3') + '</text:h><text:p>The second.</text:p>'
    + oh('Chapter 3: The <s> Lamp') + '<text:p>The third.</text:p>';
  return importFile('marks.odt', await odt(body, ODT_STYLES), '');
}
/* a web page and an EPUB: the same markup */
const HTML_BODY = '<h1>Chapter 1: Dawn</h1>'
  + '<p>10<sup>3</sup> and H<sub>2</sub>O and <s>gone</s></p>'
  + '<p>Raised <b><s><sup>4</sup></s></b> here.</p>'
  + '<p>Again <sup><s><b>4</b></s></sup> here.</p>'
  + '<p>The words &lt;s&gt;x&lt;/s&gt; stay words.</p>'
  + '<p><s>one<br/>two</s></p>'
  + '<p>Salted<a href="#fn1" id="r1"><sup>1</sup></a> fish.</p>'
  + '<h1>Chapter 2: Lamp of 10<sup>3</sup></h1><p>The second.</p>'
  + '<h1>Chapter 3: The &lt;s&gt; Lamp</h1><p>The third.</p>'
  + '<div class="footnotes"><p id="fn1" class="footnote"><sup>1</sup> A note. <a href="#r1">↩</a></p></div>';
const htmlBook = async (): Promise<Got> => importFile('marks.html', null, page(HTML_BODY));
async function epubBook(): Promise<Got> {
  const ch1 = HTML_BODY.slice(0, HTML_BODY.indexOf('<h1>Chapter 2'));
  return importFile('marks.epub', await epub([
    { title: 'Dawn', body: ch1.replace(/<p>Salted[\s\S]*?<\/p>/, '<p>Salted<a epub:type="noteref" href="#fn1" id="r1">1</a> fish.</p><aside epub:type="footnote" id="fn1"><p>A note.</p></aside>') },
    { title: 'Lamp', body: '<h1>Chapter 2: Lamp of 10<sup>3</sup></h1><p>The second.</p>' },
    { title: 'The Lamp', body: '<h1>Chapter 3: The &lt;s&gt; Lamp</h1><p>The third.</p>' },
  ]), '');
}
const rp = (inner: string) => rw('pard') + rw('s0') + ' ' + inner + rw('par') + NL;
const rg = (words: string, ...ctl: string[]) => '{' + ctl.map(rw).join('') + ' ' + rtfEsc(words) + '}';
async function rtfBook(): Promise<Got> {
  const body = rtfH('Chapter 1: Dawn')
    + rp('10' + rg('3', 'super') + ' and H' + rg('2', 'sub') + 'O and ' + rg('gone', 'strike'))
    + rp('Raised ' + rg('4', 'b', 'strike', 'super') + ' here.')
    + rp('Again ' + '{' + rw('super') + '{' + rw('strike') + rg('4', 'b') + '}}' + ' here.')
    + rp(rtfEsc('The words <s>x</s> stay words.'))
    + rp('{' + rw('strike') + ' one' + rw('line') + ' two}')
    + rp('Salted{' + rw('super') + rw('chftn') + '}{' + rw('footnote') + rw('pard') + rw('plain') + '{' + rw('super') + rw('chftn') + '} A note.}' + ' fish.')
    + rw('pard') + rw('s1') + ' Chapter 2: Lamp of 10' + rg('3', 'super') + rw('par') + NL + rp('The second.')
    + rtfH('Chapter 3: The <s> Lamp') + rp('The third.');
  return importFile('marks.rtf', null, rtfDoc(body));
}
const BOOKS: Record<string, () => Promise<Got>> = { docx: docxBook, odt: odtBook, html: htmlBook, epub: epubBook, rtf: rtfBook };

beforeAll(async () => {
  await setupImport('import-sup-sub-strike');
}, 180_000);

describe('Task 1: the shared walk (Word, OpenDocument, web page, EPUB) and RTF keep the three marks', () => {
  for (const fmt of Object.keys(BOOKS))
    it(fmt, async () => {
      const g = await BOOKS[fmt]!();
      const ch = chapter(g, /Dawn/);
      const blocks = blocksOf(String(ch?.content));
      // a line of each mark, the two nestings (bold around strike around raised, and the reverse), the words "<s>x</s>"
      // stored escaped, a strike across a line break closed and opened again on each line
      expect(blocks.slice(0, 5), shape(g)).toEqual([LINE1, LINE2, LINE3, LINE4, LINE5]);
      // a note's reference that arrives raised is still a note, never <sup>
      expect(blocks[5], shape(g)).toBe('Salted[^1] fish.');
      expect(String(ch?.content)).not.toMatch(/<sup>\s*\[?\^?1\]?\s*<\/sup>/);
      // no pair spans two lines or two blocks
      expect(pairsPerLine(String(ch?.content))).toBe(true);
      // the editor reads each block holding a mark or an escape with no raw block, and writes it back as stored
      for (const b of [LINE1, LINE2, LINE3, LINE4, LINE5]) expect(editorKeeps(b), b).toEqual({ same: true, raw: 0 });
      // a heading holding a raised word: the title is its words, no tag; the lost formatting is reported as before
      expect(chapter(g, /Lamp of/)?.title, shape(g)).toBe('Lamp of 103');
      // (an EPUB's headings are read as their words alone and never reported their italic or bold either: as before)
      expect(items(g, 'fmtHeading').length, JSON.stringify(g.rep.items.map((it) => it.kind))).toBe(fmt === 'epub' ? 0 : 1);
      // a heading holding the words "<s>": the title shows them as given, no backslash
      expect(chapter(g, /The .* Lamp/)?.title, shape(g)).toBe('The <s> Lamp');
      // the report lists no strike or raised passage as dropped; the kept ones are counted as carried
      expect(items(g, 'strike')).toEqual([]);
      expect(items(g, 'subsup')).toEqual([]);
      expect(carried(g), JSON.stringify(carried(g))).toMatchObject({ strike: 4, subsup: 4 });
      expect(figures(g), 'the tally accounts for every character of the file').toEqual(CLEAR);
    }, 120_000);
});

describe('Task 1: a sub-heading inside a chapter is read by inlineMd, so its words that spell a tag are stored escaped', () => {
  /* a section's title is a plain field (the titles above show "<s>" as given); a heading INSIDE a section is a line
     of its text ("# …"), which every surface sets through inlineMd, so there the words take the escape */
  /* the helper's styles, and a Heading 2 */
  const STYLES2 = '<?xml version="1.0" encoding="UTF-8"?><w:styles ' + W_NS + '><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:pPr><w:outlineLvl w:val="0"/></w:pPr></w:style><w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:pPr><w:outlineLvl w:val="1"/></w:pPr></w:style></w:styles>';
  const SUBS: Record<string, () => Promise<Got>> = {
    docx: async () => importFile('sub.docx', await docx(wp('Chapter 1: Dawn', true) + wp('The first.') + '<w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr>' + wr('The <sub> Shelf') + '</w:p>' + wp('Under it.') + wp('Chapter 2: Noon', true) + wp('The second.'), { 'word/styles.xml': STYLES2 }), ''),
    odt: async () => importFile('sub.odt', await odt(oh('Chapter 1: Dawn') + '<text:p>The first.</text:p><text:h text:outline-level="2">' + xml('The <sub> Shelf') + '</text:h><text:p>Under it.</text:p>' + oh('Chapter 2: Noon') + '<text:p>The second.</text:p>'), ''),
    html: async () => importFile('sub.html', null, page('<h1>Chapter 1: Dawn</h1><p>The first.</p><h2>The &lt;sub&gt; Shelf</h2><p>Under it.</p><h1>Chapter 2: Noon</h1><p>The second.</p>')),
    epub: async () => importFile('sub.epub', await epub([{ title: 'Dawn', body: '<h1>Chapter 1: Dawn</h1><p>The first.</p><h2>The &lt;sub&gt; Shelf</h2><p>Under it.</p>' }, { title: 'Noon', body: '<h1>Chapter 2: Noon</h1><p>The second.</p>' }]), ''),
    rtf: async () => importFile('sub.rtf', null, rtfDoc(rtfH('Chapter 1: Dawn') + rp('The first.') + rw('pard') + rw('outlinelevel1') + ' ' + rtfEsc('The <sub> Shelf') + rw('par') + NL + rp('Under it.') + rtfH('Chapter 2: Noon') + rp('The second.'))),
  };
  for (const fmt of Object.keys(SUBS))
    it(fmt, async () => {
      const g = await SUBS[fmt]!();
      expect(blocksOf(String(chapter(g, /Dawn/)?.content)), shape(g)).toEqual(['The first.', '# The ' + BS + '<sub> Shelf', 'Under it.']);
      expect(figures(g), 'the tally accounts for every character of the file').toEqual(CLEAR);
    }, 120_000);
});

describe('Task 2: Markdown keeps the three marks it reads; code, an unpaired tag and a fenced block are words', () => {
  const MD = [
    '# Chapter 1: Dawn',
    '10<sup>3</sup> and H<sub>2</sub>O and ~~gone~~',
    'Struck <s>a</s>, <del>b</del>, <strike>c</strike>; raised <span style="vertical-align:super">3</span>.',
    'Nested <b><s>x</s></b> and <s><b>y</b></s>.',
    'Linked [<s>x</s>](https://example.com/) and <s>[y](https://example.com/)</s>.',
    'Code `<sup>` stays words.',
    'Across <s>one<br>two</s> here.',
    '<s>first' + NL + NL + 'second</s>',
    'Salted<sup>[^1]</sup> fish.',
    '```' + NL + 'H<sub>2</sub>O as typed' + NL + '```',
    '[^1]: A note.',
    '# Chapter 2: Lamp of 10<sup>3</sup>',
    'The second.',
    '# Chapter 3: The `<s>` Lamp',
    'The third.',
  ].join(NL + NL) + NL;
  const STORED = [
    LINE1,
    'Struck <s>a</s>, <s>b</s>, <s>c</s>; raised <sup>3</sup>.',
    'Nested **<s>x</s>** and **<s>y</s>**.',
    'Linked [<s>x</s>](https://example.com/) and [<s>y</s>](https://example.com/).',
    'Code ' + BS + '<sup> stays words.',
    'Across <s>one</s>' + BS + NL + '<s>two</s> here.',
    '<s>first</s>',
    '<s>second</s>',
    'Salted[^1] fish.',
    'H' + BS + '<sub>2' + BS + '</sub>O as typed',
  ];
  it('md', async () => {
    const g = await importFile('marks.md', null, MD);
    const ch = chapter(g, /Dawn/);
    const blocks = blocksOf(String(ch?.content));
    expect(blocks.slice(0, STORED.length), shape(g)).toEqual(STORED);
    expect(blocks).toContain('[^1]: A note.');
    expect(pairsPerLine(String(ch?.content))).toBe(true);
    for (const b of STORED.slice(0, 8)) expect(editorKeeps(b), b).toEqual({ same: true, raw: 0 });
    // the section titles are plain fields: their words, no tag, no backslash
    expect(chapter(g, /Lamp of/)?.title, shape(g)).toBe('Lamp of 103');
    expect(chapter(g, /The .* Lamp/)?.title, shape(g)).toBe('The <s> Lamp');
    // the raised word lost from a title is reported as a heading's formatting is (fmtHeading), as in every format
    expect(items(g, 'fmtHeading').length, JSON.stringify(g.rep.items.map((it) => it.kind))).toBe(1);
    expect(items(g, 'strike')).toEqual([]);
    expect(items(g, 'subsup')).toEqual([]);
    // kept: ~~gone~~, a, b, c, x, y, x, y, one/two, first/second; 3, 2 and the styled span's 3 (not the title's)
    expect(carried(g), JSON.stringify(carried(g))).toMatchObject({ strike: 10, subsup: 3 });
    expect(figures(g), 'the tally accounts for every character of the file').toEqual(CLEAR);
  }, 120_000);
  it('md: an exact tag with no partner is given back as typed, with the escape', async () => {
    const g = await importFile('unpaired.md', null, '# Chapter 1: Dawn' + NL + NL + 'An unpaired <s> opens, and a </sup> closes nothing.' + NL + NL + '# Chapter 2: Noon' + NL + NL + 'The second.' + NL);
    expect(blocksOf(String(chapter(g, /Dawn/)?.content)), shape(g)).toEqual(['An unpaired ' + BS + '<s> opens, and a ' + BS + '</sup> closes nothing.']);
    expect(editorKeeps('An unpaired ' + BS + '<s> opens, and a ' + BS + '</sup> closes nothing.')).toEqual({ same: true, raw: 0 });
    /* The tally is not asserted here. Its file side (irTallyText) reads ANY known tag on a line as markup, paired or
       not, while the reader keeps an unpaired one as words: an unpaired <b>, which this change does not touch, shows
       the same disagreement on this branch (bookOnly "<" and "b", measured 2026-12-10 with a probe). That is the
       tally's own, older defect, reported with this change, not hidden by it. */
  }, 120_000);
  it('md: an entity the file writes for "<" stays the characters the file holds', async () => {
    const g = await importFile('entity.md', null, '# Chapter 1: Dawn' + NL + NL + 'An entity &lt;s&gt;x&lt;/s&gt; here.' + NL + NL + '# Chapter 2: Noon' + NL + NL + 'The second.' + NL);
    expect(blocksOf(String(chapter(g, /Dawn/)?.content)), shape(g)).toEqual(['An entity &lt;s&gt;x&lt;/s&gt; here.']);
    expect(figures(g), 'the tally accounts for every character of the file').toEqual(CLEAR);
  }, 120_000);
});

describe('Task 2: a plain-text file and a PDF mark nothing: a tag in them is the writer\'s words', () => {
  it('txt', async () => {
    const g = await importFile('marks.txt', null, ['Chapter 1: Dawn', 'Water is H<sub>2</sub>O, and <s>this</s> stays.', 'Chapter 2: The <s> Lamp', 'The second.'].join(NL + NL) + NL);
    expect(blocksOf(String(chapter(g, /Dawn/)?.content)), shape(g)).toEqual(['Water is H' + BS + '<sub>2' + BS + '</sub>O, and ' + BS + '<s>this' + BS + '</s> stays.']);
    expect(chapter(g, /Lamp/)?.title, shape(g)).toBe('The <s> Lamp');
    expect(figures(g), 'the tally accounts for every character of the file').toEqual(CLEAR);
  }, 120_000);
  it('pdf', async () => {
    const g = await importFile('marks.pdf', await pdf([
      { text: 'Chapter 1', size: 26, gap: 40 }, ...pdfPara('Water is H<sub>2</sub>O, and <s>this</s> stays on the page as the writer typed it.'),
      { text: 'Chapter 2', size: 26, gap: 40 }, ...pdfPara('The second chapter holds no tag at all, only its words.'),
    ]), '');
    const ch = g.secs.find((s) => s.type === 'chapter' && /<sub>/.test(String(s.content)));
    expect(String(ch?.content).replace(/\s+/g, ' '), shape(g)).toBe('Water is H' + BS + '<sub>2' + BS + '</sub>O, and ' + BS + '<s>this' + BS + '</s> stays on the page as the writer typed it.');
    expect(figures(g), 'the tally accounts for every character of the file').toEqual(CLEAR);
  }, 120_000);
});
