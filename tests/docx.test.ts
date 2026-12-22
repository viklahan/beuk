import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  composeDocxDocumentEnd, composeDocxDocumentSection, composeDocxDocumentStart, composeDocxDocumentRelsXml, composeDocxFiles, composeDocxNumberingXml,
  composeDocxStylesXml, docxBookSpacing, docxParaLookOf, type DocxDocumentInput, type DocxSection,
} from '../src/book/docx/docx.js';

/*
 * src/book/docx/docx.ts on its own (engine extraction step 3): the Word
 * package's builders as functions of their input. What the page makes of
 * them on real books is held elsewhere (studio/test/docx-standard.test.ts
 * against the Word files main recorded, tools/golden's page half); these pin
 * the module's own contract: the paragraph look in each unit, the spacing,
 * the numbering's definitions and instances, the styles in both looks, the
 * relationships, the package's file set, and how the document's three steps
 * use the page helpers they are handed.
 */

const esc = (s: unknown) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

test('the paragraph look: block unless the theme says indent; an indent in each unit Word reckons, none for a depth CSS would drop', () => {
  assert.deepEqual(docxParaLookOf(null), { indent: false, firstLine: 0, after: 204 });
  assert.deepEqual(docxParaLookOf({ paraMode: 'block', indentDepth: '2em' }), { indent: false, firstLine: 0, after: 204 });
  const first = (indentDepth: unknown) => docxParaLookOf({ paraMode: 'indent', indentDepth }).firstLine;
  assert.deepEqual(['1.5em', '2em', '1.25rem', '18pt', '24px', '5%', ' 2 em ', '.5EM'].map(first), [360, 480, 300, 360, 360, 468, 480, 120]);
  assert.deepEqual(['3', 'wide'].map(first), [0, 0], 'a number with no unit, or no length: no indent');
  assert.deepEqual(['', undefined].map(first), [360, 360], 'no depth at all: 1.5em');
  assert.deepEqual(docxParaLookOf({ paraMode: 'indent' }), { indent: true, firstLine: 360, after: 0 });
});

test('the spacing the book sets apart, in twips', () => {
  assert.deepEqual(docxBookSpacing(), { scene: { before: 360, after: 360 }, copyright: 177, toc: 168, endnote: 82 });
});

test('the numbering: three definitions always, one more per further kind of mark in the order met, one instance per list', () => {
  const none = composeDocxNumberingXml({ nums: [], esc });
  assert.equal((none.match(/<w:abstractNum /g) || []).length, 3);
  assert.ok(!none.includes('<w:num '));
  assert.ok(none.includes('<w:lvlText w:val="•"/>') && none.includes('<w:lvlText w:val="%1."/>') && none.includes('<w:lvlText w:val="%1)"/>'));
  const xml = composeDocxNumberingXml({
    nums: [{ abs: 0, start: 1 }, { abs: 1, start: 4 }, { fmt: 'lowerLetter', text: '%1.', start: 1 }, { fmt: 'bullet', text: '◆ & <', start: 1, own: true }, { fmt: 'lowerLetter', text: '%1.', start: 3 }],
    esc,
  });
  assert.ok(xml.includes('<w:abstractNum w:abstractNumId="3"><w:multiLevelType w:val="singleLevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="lowerLetter"/><w:lvlText w:val="%1."/>'));
  assert.ok(xml.includes('<w:abstractNum w:abstractNumId="4"><w:multiLevelType w:val="singleLevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="◆ &amp; &lt;"/>'));
  assert.ok(!xml.includes('w:abstractNumId="5"'), 'a kind met twice is defined once');
  const nums = [...xml.matchAll(/<w:num w:numId="(\d+)"><w:abstractNumId w:val="(\d+)"\/>(.*?)<\/w:num>/g)].map((m) => [m[1], m[2], m[3]]);
  assert.deepEqual(nums, [
    ['1', '0', ''],
    ['2', '1', '<w:lvlOverride w:ilvl="0"><w:startOverride w:val="4"/></w:lvlOverride>'],
    ['3', '3', '<w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride>'],
    ['4', '4', ''],
    ['5', '3', '<w:lvlOverride w:ilvl="0"><w:startOverride w:val="3"/></w:lvlOverride>'],
  ]);
});

test('the styles: Normal in the look handed in; an indented look adds First Paragraph and says no indent for each style of its own', () => {
  const block = composeDocxStylesXml({ bodyFont: 'A&B "C"', headFont: undefined, look: { indent: false, firstLine: 0, after: 204 }, titleRunProps: '<TITLE/>', esc });
  assert.ok(block.includes('<w:rFonts w:ascii="A&amp;B &quot;C&quot;" w:hAnsi="A&amp;B &quot;C&quot;" w:cs="A&amp;B &quot;C&quot;"/>'));
  assert.ok(block.includes('<w:rFonts w:ascii="Georgia"'), 'no heading face: Georgia');
  assert.ok(block.includes('<w:pPr><w:spacing w:after="204" w:line="360" w:lineRule="auto"/></w:pPr>'));
  assert.ok(!block.includes('FirstParagraph') && !block.includes('w:firstLine'));
  assert.ok(block.includes('<w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="360" w:after="200"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:rFonts w:ascii="Georgia" w:hAnsi="Georgia" w:cs="Georgia"/><w:b/><TITLE/></w:rPr>'));
  const ind = composeDocxStylesXml({ bodyFont: 'Body', headFont: 'Head', look: { indent: true, firstLine: 360, after: 0 }, titleRunProps: '', esc });
  assert.ok(ind.includes('<w:spacing w:after="0" w:line="360" w:lineRule="auto"/><w:ind w:firstLine="360"/></w:pPr>'));
  assert.ok(ind.includes('<w:style w:type="paragraph" w:styleId="FirstParagraph"><w:name w:val="First Paragraph"/>'));
  assert.ok(ind.includes('<w:spacing w:before="480" w:after="240"/><w:ind w:firstLine="0"/></w:pPr>'), 'Title: no indent of its own, said');
  assert.ok(ind.includes('<w:ind w:left="720" w:right="720" w:firstLine="0"/>'), 'Quote: its inset, and no first-line indent');
  assert.ok(ind.includes('<w:keepNext/><w:spacing w:before="360" w:after="200"/><w:ind w:firstLine="0"/><w:outlineLvl w:val="0"/>'), 'Heading 1: before its outline level');
  assert.ok(ind.includes('<w:ind w:left="720" w:hanging="720"/>'), 'a hung style keeps its hang');
  assert.ok(ind.includes('<w:ind w:left="720" w:hanging="360"/></w:pPr>'), 'a list item says its numbering\'s hang');
});

test('the relationships: styles, numbering, one External hyperlink per link, escaped', () => {
  assert.ok(composeDocxDocumentRelsXml({ links: [], esc }).endsWith('Target="numbering.xml"/></Relationships>'));
  const xml = composeDocxDocumentRelsXml({ links: ['https://example.com/?a=1&b=2', 'https://example.org/'], esc });
  assert.ok(xml.includes('<Relationship Id="rIdLink1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.com/?a=1&amp;b=2" TargetMode="External"/>'));
  assert.ok(xml.includes('<Relationship Id="rIdLink2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.org/" TargetMode="External"/></Relationships>'));
});

test('the package: its eight files in order, the written parts as handed, the title and author escaped (no creator without an author)', () => {
  const files = composeDocxFiles({ meta: { title: 'Salt & <Iron>', author: "O'Neil" }, document: 'D', numbering: 'N', styles: 'S', rels: 'R', esc });
  assert.deepEqual(files.map((f) => f.path), ['[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'word/numbering.xml', 'word/styles.xml', 'word/_rels/document.xml.rels', 'docProps/core.xml', 'docProps/app.xml']);
  assert.deepEqual(files.slice(2, 6).map((f) => f.content), ['D', 'N', 'S', 'R']);
  assert.ok(files[6]!.content.includes("<dc:title>Salt &amp; &lt;Iron&gt;</dc:title><dc:creator>O'Neil</dc:creator><cp:lastModifiedBy>Beuk</cp:lastModifiedBy>"));
  const bare = composeDocxFiles({ meta: {}, document: '', numbering: '', styles: '', rels: '', esc });
  assert.ok(bare[6]!.content.includes('<dc:title></dc:title><cp:lastModifiedBy>Beuk</cp:lastModifiedBy>'));
});

/** The document's three steps with the page's helpers stood in by ones that say what they were handed. */
function document(theme: Record<string, unknown>, sections: DocxSection[], o: Partial<DocxDocumentInput> = {}): { xml: string; parts: string[]; content: unknown[][] } {
  const content: unknown[][] = [];
  const input: DocxDocumentInput = {
    meta: { title: 'T', subtitle: 'S', author: 'A', publisher: 'P' }, sections, theme, hadColumns: false, pageProps: '<PP/>',
    docxPara: (text, style, opts) => '[' + style + '|' + text + '|' + JSON.stringify(opts || {}) + ']',
    docxRun: (text, opts) => '{' + text + JSON.stringify(opts || {}) + '}',
    docxInlineRuns: (text) => '{inline ' + text + '}',
    docxPageBreak: () => '[break]',
    docxContentParas: (...a) => { content.push(a); return ['[content ' + (a[1] as DocxSection).type + ']']; },
    collectDocxNotesFrom: (c) => (String(c).includes('[^1]') ? [{ n: 1, text: 'A note.' }] : []),
    notesAsShown: (s) => s.content,
    sectionLabel: (s) => 'L:' + s.title,
    contentsLabel: (s) => 'L:' + s.title,
    firstLineEntries: () => [],
    halfTitleLine1: () => 'H1',
    halfTitleLine2: () => 'H2',
    copyrightPageParas: () => ['C1', 'C2'],
    tocHeadingOf: () => 'Contents',
    inBook: (s) => s.type !== 'acknowledgments',
    noteMarkShown: (n) => '#' + n,
    ...o,
  };
  const d = composeDocxDocumentStart(input);
  d.sections.forEach((s) => composeDocxDocumentSection(d, s, input));
  const xml = composeDocxDocumentEnd(d, input);
  return { xml, parts: d.parts, content };
}

test('the document: title lines, the matter, the headings, the text through docxContentParas, the endnotes and the wrapper', () => {
  const sections: DocxSection[] = [
    { type: 'cover', kind: 'front' }, { type: 'halftitle', kind: 'front' }, { type: 'titlepage', kind: 'front' },
    { type: 'copyright', kind: 'front', content: '' }, { type: 'toc', kind: 'front', title: 'Contents' },
    { type: 'part', kind: 'body', number: 'One', title: 'Ebb' }, { type: 'part', kind: 'body', title: 'Flow' },
    { type: 'chapter', kind: 'body', number: '1', title: 'Start', subtitle: 'Sub', epigraph: { text: 'Salt keeps.', attributedTo: 'the ledger' }, content: 'Text.[^1]' },
    { type: 'chapter', kind: 'body', content: 'More.' }, { type: 'acknowledgments', kind: 'back', title: 'Thanks', content: 'Left out.' },
  ];
  const ind = document({ paraMode: 'indent' }, sections);
  assert.deepEqual(ind.parts, [
    // BEUK:wordtitle — the cover writes nothing; the half title, then the title page where the book has it, each a page of its own
    '[Title|H1|{"align":"center"}]', '[Subtitle|H2|{"align":"center"}]',
    '[break]', '[Title|T|{"align":"center"}]', '[Subtitle|S|{"align":"center"}]', '[Normal|A|{"align":"center","setApart":true}]', '[Normal|P|{"align":"center","setApart":true}]',
    '[break]', '[Heading1|Copyright|{}]', '[Normal|C1|{"after":177,"setApart":true}]', '[Normal|C2|{"after":177,"setApart":true}]',
    '[break]', '[Heading1|Contents|{}]', /* the title page and the copyright page are listed, as 1.0 lists them */ ...['L:undefined', 'L:undefined', 'L:Ebb', 'L:Flow', 'L:Start', 'L:undefined'].map((l, k) =>
      /* BEUK:toclinks (2026-12-09): each entry's runs, the ones docxPara made from its label, inside a link to its section's
         bookmark _BeukSec<n> (numbered in the Contents order; the bookmark itself is placed by docxMarkSection in a real
         <w:p>, which this test's stand-in docxPara does not write) */
      '[Normal|' + l + '|' + JSON.stringify({ after: 168, setApart: true, rawRuns: '<w:hyperlink w:anchor="_BeukSec' + (k + 1) + '">{inline ' + l + '}</w:hyperlink>' }) + ']'),
    '[break]', '[Heading1|Part One: Ebb|{}]', '[content part]',
    '[break]', '[Heading1|Flow|{}]', '[content part]',
    '[break]', '[Heading1|Chapter 1: Start|{}]', '[Normal|Sub|{"align":"center","rawRuns":"{Sub{\\"i\\":true}}","setApart":true}]',
    '[Quote|Salt keeps.|{}]', '[QuoteAttribution|— the ledger|{}]', '[content chapter]',
    '[break]', '[Heading1|Untitled Chapter|{}]', '[content chapter]',
    '[break]', '[Heading1|Endnotes|{}]', '[Normal||{"rawRuns":"{[#1] {\\"b\\":true}}{(L:Start) {\\"i\\":true}}{inline A note.}","after":82,"setApart":true}]',
  ]);
  // each text is handed its section, its paragraph look (a body section's first paragraph, but a Part's) and its spacing
  assert.deepEqual(ind.content.map((a) => [(a[1] as DocxSection).type, a[2], a[3]]), [
    ['part', { first: false, flat: false }, { scene: { before: 360, after: 360 }, after: null, center: false }],
    ['part', { first: false, flat: false }, { scene: { before: 360, after: 360 }, after: null, center: false }],
    ['chapter', { first: true, flat: false }, { scene: { before: 360, after: 360 }, after: null, center: false }],
    ['chapter', { first: true, flat: false }, { scene: { before: 360, after: 360 }, after: null, center: false }],
  ]);
  assert.ok(ind.xml.startsWith('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document '));
  assert.ok(ind.xml.endsWith('<w:body>\n' + ind.parts.join('\n') + '\n<w:sectPr><PP/></w:sectPr></w:body></w:document>'));
  // a block book: nothing set apart, no look handed to the text, the same spacing
  const blk = document({ paraMode: 'block' }, sections);
  assert.equal(blk.parts[5], '[Normal|A|{"align":"center"}]');
  assert.deepEqual(blk.content.map((a) => a[2]), [null, null, null, null]);
  // after a run of columns the last section runs on
  assert.ok(document({}, sections, { hadColumns: true }).xml.endsWith('<w:sectPr><w:type w:val="continuous"/><PP/></w:sectPr></w:body></w:document>'));
});

test('the document: a copyright page with its own words, a dedication, an untitled book, no notes', () => {
  const own = document({ paraMode: 'indent' }, [{ type: 'copyright', kind: 'front', content: 'Own words.' }, { type: 'dedication', kind: 'front', content: 'For you.' }], { meta: {} });
  // a book with no title page in its pages still opens with one, on a page of its own (BEUK:wordtitle)
  assert.deepEqual(own.parts, ['[Title|Untitled Book|{"align":"center"}]', '[break]', '[Heading1|Copyright|{}]', '[content copyright]', '[break]', '[Heading1||{}]', '[content dedication]']);
  assert.deepEqual(own.content.map((a) => [a[0], a[2], a[3]]), [
    ['Own words.', { first: false, flat: true }, { scene: { before: 360, after: 360 }, after: 177, center: false }],
    ['For you.', { first: false, flat: true }, { scene: { before: 360, after: 360 }, after: null, center: true }],
  ]);
  assert.ok(!own.xml.includes('Endnotes'));
});

test('the title page (BEUK:wordtitle): where the book puts it, on a page of its own; once, and at the top when the book has none', () => {
  const T = ['[Title|T|{"align":"center"}]', '[Subtitle|S|{"align":"center"}]', '[Normal|A|{"align":"center","setApart":true}]', '[Normal|P|{"align":"center","setApart":true}]'];
  const H = ['[Title|H1|{"align":"center"}]', '[Subtitle|H2|{"align":"center"}]'];
  const ded = { type: 'dedication', kind: 'front', content: 'For you.' } as DocxSection;
  // the writer's order, whatever it is: a title page ahead of the half title stays ahead of it
  assert.deepEqual(document({ paraMode: 'indent' }, [{ type: 'titlepage', kind: 'front' }, { type: 'halftitle', kind: 'front' }, ded]).parts,
    [...T, '[break]', ...H, '[break]', '[Heading1||{}]', '[content dedication]']);
  // a title page left out of the book (inBook says no): the title lines open the document, the half title gets a page of its own
  const out = document({ paraMode: 'indent' }, [{ type: 'halftitle', kind: 'front' }, { type: 'titlepage', kind: 'front' }, ded], { inBook: (s: DocxSection) => s.type !== 'titlepage' });
  assert.deepEqual(out.parts, [...T, '[break]', ...H, '[break]', '[Heading1||{}]', '[content dedication]']);
  // a book that is only its text: the title page, then the first chapter on the next page, not under it
  assert.deepEqual(document({ paraMode: 'indent' }, [{ type: 'chapter', kind: 'body', number: '1', title: 'Start', content: 'Text.' }]).parts,
    [...T, '[break]', '[Heading1|Chapter 1: Start|{}]', '[content chapter]']);
});

test('a chapter whose heading was only "Chapter One" is written once, not "Chapter One: Chapter One" (BEUK:barechapter)', () => {
  const parts = document({ paraMode: 'indent' }, [
    { type: 'chapter', kind: 'body', number: 'One', title: 'Chapter One', content: 'Text.' },
    { type: 'chapter', kind: 'body', number: '2', title: 'Start', content: 'Text.' },
  ]).parts;
  assert.ok(parts.includes('[Heading1|Chapter One|{}]'), parts.join(' '));
  assert.ok(parts.includes('[Heading1|Chapter 2: Start|{}]'), parts.join(' '));
});
