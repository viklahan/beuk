// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import { toDoc, toText, type ConvertStats } from '../../src/book/editor/convert.js';
import { blocksOf, CLEAR, docx, figures, importFile, page, wp, xml, setupImport, type Got, type Sec } from './import-given';

/* Letter spacing on chosen words (step 4 of 4; docs/superpowers/specs/2026-12-10-letter-spacing-design.md, "The
   escape"): "Importers escape any literal {trk: they bring in." An import never makes spacing (Word's character
   spacing is not read), so a "{trk:" that arrives in a file is the writer's characters: stored as "\{trk:", shown as
   "{trk:" on every surface. Three places keep it as it came: a section's title (a plain field, never read as a span),
   a log block (raw: the writer's to the character), and, in a Markdown file, the "\{" Markdown itself writes for a
   "{" that is words. A backslash a Word or web file holds before it is the writer's own character, so it is kept and
   the escape still added. Every text here is made up for the test. */

const BS = String.fromCharCode(92);
const NL = String.fromCharCode(10);
const chapter = (g: Got, re: RegExp): Sec | undefined => g.secs.find((s) => s.type === 'chapter' && re.test(s.title));
const shape = (g: Got) => JSON.stringify(g.secs.map((s) => [s.type, s.title, String(s.content || '').slice(0, 120)]));
/** every "{trk:" in the text, outside a log block, with no backslash before it */
const bare = (content: string): string[] => {
  let raw = false;
  const out: string[] = [];
  for (const l of String(content || '').split(NL)) {
    if (/^:::\s+log\b/.test(l)) { raw = true; continue; }
    if (raw) { if (/^:::\s*$/.test(l)) raw = false; continue; }
    // review fix pass (2026-12-11), I1: a run of backslashes before it is the escape only when it is odd
    for (const m of l.matchAll(/\{trk:/g)) { let n = 0; while (m.index - n > 0 && l.charAt(m.index - n - 1) === BS) n++; if (n % 2 === 0) out.push(l); }
  }
  return out;
};
/** the editor reads the block with no raw block, and writes it back byte for byte */
const editorKeeps = (block: string) => { const st: ConvertStats = { blocks: 0, raw: 0, rawWhy: {} }; const back = toText(toDoc(block, st)); return { same: back === block, raw: st.raw }; };

beforeAll(async () => {
  await setupImport('import-tracking-escape');
}, 180_000);

describe('a "{trk:" that arrives in a file is the writer\'s words: stored escaped', () => {
  it('txt: in a paragraph, escaped; in a chapter title, as typed', async () => {
    const g = await importFile('spaced.txt', null, ['Chapter 1: Dawn', 'Say {trk:wide|hello} and {trk: nothing} here.', 'Chapter 2: The {trk:open|Lamp}', 'The second.'].join(NL + NL) + NL);
    const para = 'Say ' + BS + '{trk:wide|hello} and ' + BS + '{trk: nothing} here.';
    expect(blocksOf(String(chapter(g, /Dawn/)?.content)), shape(g)).toEqual([para]);
    expect(chapter(g, /Lamp/)?.title, shape(g)).toBe('The {trk:open|Lamp}');
    expect(editorKeeps(para)).toEqual({ same: true, raw: 0 });
    expect(figures(g), 'the tally accounts for every character of the file').toEqual(CLEAR);
  }, 120_000);

  it('md: words escaped; Markdown\'s own "\\{" kept as the one escape; a log block as typed', async () => {
    const log = ['::: log', '09:00 {trk:wide|raw} line', ':::'].join(NL);
    const md = ['# Chapter 1: Dawn', 'Say {trk:wide|hello} here.', 'Typed ' + BS + '{trk:open|kept} as words.', log, '# Chapter 2: Noon', 'The second.'].join(NL + NL) + NL;
    const g = await importFile('spaced.md', null, md);
    const c = String(chapter(g, /Dawn/)?.content);
    expect(blocksOf(c).slice(0, 2), shape(g)).toEqual(['Say ' + BS + '{trk:wide|hello} here.', 'Typed ' + BS + '{trk:open|kept} as words.']);
    expect(c, shape(g)).toContain('09:00 {trk:wide|raw} line');
    expect(bare(c), shape(g)).toEqual([]);
  }, 120_000);

  it('docx: a paragraph, a typed backslash before it, a sub-heading and a footnote', async () => {
    const body = wp('Chapter 1: Dawn', true)
      + wp('Say {trk:wide|hello} here.')
      + wp('A typed ' + BS + '{trk:snug|slash} stays.')
      + '<w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t xml:space="preserve">' + xml('The {trk:wide|Inn}') + '</w:t></w:r></w:p>'
      + '<w:p><w:r><w:t xml:space="preserve">Salted</w:t></w:r><w:r><w:rPr><w:rStyle w:val="FootnoteReference"/><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteReference w:id="2"/></w:r><w:r><w:t xml:space="preserve"> fish.</w:t></w:r></w:p>'
      + wp('Chapter 2: Noon', true) + wp('The second.');
    const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
    const notes = '<?xml version="1.0" encoding="UTF-8"?><w:footnotes ' + W + '><w:footnote w:type="separator" w:id="0"><w:p><w:r><w:separator/></w:r></w:p></w:footnote>'
      + '<w:footnote w:id="2"><w:p><w:r><w:rPr><w:rStyle w:val="FootnoteReference"/><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteRef/></w:r><w:r><w:t xml:space="preserve"> A {trk:display|note}.</w:t></w:r></w:p></w:footnote></w:footnotes>';
    const g = await importFile('spaced.docx', await docx(body, { 'word/footnotes.xml': notes }), '');
    const c = String(chapter(g, /Dawn/)?.content);
    const blocks = blocksOf(c);
    expect(blocks, shape(g)).toContain('Say ' + BS + '{trk:wide|hello} here.');
    // the file's backslash kept, written doubled (review fix pass, I1: two are one typed), and the escape added
    expect(blocks, shape(g)).toContain('A typed ' + BS + BS + BS + '{trk:snug|slash} stays.');
    expect(c, shape(g)).toContain(BS + '{trk:wide|Inn}');
    expect(c, shape(g)).toContain('A ' + BS + '{trk:display|note}.');
    expect(bare(c), shape(g)).toEqual([]);
    expect(figures(g), 'the tally accounts for every character of the file').toEqual(CLEAR);
  }, 120_000);

  it('html: a paragraph and a table cell; the table\'s record (what its undo matches) holds the text as stored', async () => {
    const g = await importFile('spaced.html', null, page('<h1>Chapter 1: Dawn</h1><p>Say {trk:wide|hello} here.</p>'
      + '<table><tr><th>Name</th><th>Note</th></tr><tr><td>{trk:open|cell}</td><td>plain</td></tr></table>'
      + '<h1>Chapter 2: Noon</h1><p>The second.</p>'));
    const ch = chapter(g, /Dawn/);
    const c = String(ch?.content);
    expect(blocksOf(c), shape(g)).toContain('Say ' + BS + '{trk:wide|hello} here.');
    // a cell's bar is written "\|" (tableRowCells), so a cell never holds a span; its "{trk:" takes the escape all the same
    expect(c, shape(g)).toContain('| ' + BS + '{trk:open' + BS + '|cell} |');
    expect(bare(c), shape(g)).toEqual([]);
    // the table's record holds the block as the page holds it: its undo finds the table by that block (IR_UNDO.table)
    const rec = g.rep.items.find((it) => it.kind === 'table');
    expect(blocksOf(c), JSON.stringify(rec)).toContain(String(rec?.data?.block).trim());
    expect(figures(g), 'the tally accounts for every character of the file').toEqual(CLEAR);
  }, 120_000);
});

/* Review fix pass (2026-12-11), I1 — a backslash a file holds right before "{trk:" or one of the six tags is the
   writer's character: stored doubled (two are one), and the form still takes the escape; Markdown's own runs are
   read as Markdown reads them ("\\" one backslash, "\{" the escape). */
describe('a backslash a file holds right before a form is the writer\'s character', () => {
  it('txt: before "{trk:" and before a tag, the backslash kept and the form still words', async () => {
    const g = await importFile('slash.txt', null, ['Chapter 1: Dawn', 'A ' + BS + '{trk:wide|b} and ' + BS + '<s>c' + BS + '</s> d.', 'Chapter 2: Noon', 'The second.'].join(NL + NL) + NL);
    const para = 'A ' + BS + BS + BS + '{trk:wide|b} and ' + BS + BS + BS + '<s>c' + BS + BS + BS + '</s> d.';
    expect(blocksOf(String(chapter(g, /Dawn/)?.content)), shape(g)).toEqual([para]);
    expect(editorKeeps(para)).toEqual({ same: true, raw: 0 });
    expect(figures(g), 'the tally accounts for every character of the file').toEqual(CLEAR);
  }, 120_000);

  it('md: "\\\\" before "{trk:" is a backslash and the words; "\\\\" before a tag is a backslash and the mark', async () => {
    const md = ['# Chapter 1: Dawn', 'A ' + BS + BS + '{trk:wide|b} here.', 'C ' + BS + BS + '<s>d</s> there.', '# Chapter 2: Noon', 'The second.'].join(NL + NL) + NL;
    const g = await importFile('slash.md', null, md);
    const c = String(chapter(g, /Dawn/)?.content);
    expect(blocksOf(c).slice(0, 2), shape(g)).toEqual(['A ' + BS + BS + BS + '{trk:wide|b} here.', 'C ' + BS + BS + '<s>d</s> there.']);
    expect(bare(c), shape(g)).toEqual([]);
  }, 120_000);
});
