// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import { docx, english, importFile, setupImport, type Got } from './import-given';

/* Two notes under one number in one chapter. A writer who types notes out as text may give a number twice, and a Word
   file may hold typed notes ("[^3]" in a sentence, "[^3]: …" under it) beside notes Word numbers itself. In the EPUB both
   notes had one id (no reader allows that) and every mark went to the first; and Word's own third note took the typed
   3's place: its text went into the chapter where the 3 is typed, and its mark was left with no note. Text made up here. */
beforeAll(async () => { await setupImport('import-repeated-note-numbers', ['contentBlocksToHtml', 'nextFootnoteNumber', 'irItemLabel']); }, 180_000);

const chapter = (g: Got, k: number) => g.secs.filter((x) => x.type === 'chapter')[k]!;
const html = (g: Got, k: number) => { const s = chapter(g, k); return String(g.api.contentBlocksToHtml!(s.content, s, false, true)); };
/** each mark of a page with the words of the note its link goes to; and what is wrong with the page's ids and links */
const read = (h: string) => {
  const ids = [...h.matchAll(/ id="([^"]*)"/g)].map((m) => m[1]!);
  const notes = new Map([...h.matchAll(/<p class="endnote" id="([^"]*)"[^>]*>([\s\S]*?)<\/p>/g)].map((m) => [m[1]!, m[2]!.replace(/<[^>]*>/g, '')]));
  return {
    marks: [...h.replace(/<div class="endnotes"[\s\S]*$/, '').matchAll(/href="#([^"]*)"/g)].map((m) => notes.get(m[1]!) ?? 'NONE'),
    twice: ids.filter((x, i) => ids.indexOf(x) !== i),
    dead: [...h.matchAll(/href="#([^"]*)"/g)].map((m) => m[1]!).filter((x) => !ids.includes(x)),
    back: [...h.matchAll(/class="note-back" href="#([^"]*)"/g)].map((m) => m[1]!).length,
  };
};
const said = (g: Got) => g.rep.items.filter((it) => it.kind === 'noteMark').map((it) => String(g.api.irItemLabel!(it)));

describe('two notes under one number in a chapter', () => {
  const MD = '# Chapter 1: The Harbour\n\nOne[^18] came.\n\n[^18]: The first.\n\nTwo[^18] went, and[^19].\n\n[^18]: The second.\n\n[^19]: Another.\n\n# Chapter 2: The Crossing\n\nLeft[^18] and right[^18].\n\n[^18]: Of the left.\n\n[^18]: Of the right.\n';
  it('each mark goes to its own note and back; no id stands twice; both show the number as typed; the report says so', async () => {
    const g = await importFile('book.md', null, MD);
    expect(read(html(g, 0))).toEqual({ marks: ['[18] The first.', '[18] The second.', '[19] Another.'], twice: [], dead: [], back: 3 });
    expect(read(html(g, 1))).toEqual({ marks: ['[18] Of the left.', '[18] Of the right.'], twice: [], dead: [], back: 2 });
    expect(chapter(g, 0).content).toContain('[^18]: The second.');
    expect(said(g)).toEqual([english('ir.k.noteMark.twice', { mark: '18' }), english('ir.k.noteMark.twice', { mark: '18' })]);
    expect(g.api.nextFootnoteNumber!(chapter(g, 1).content)).toBe(19);
  });
  it('a second note nothing marks has no link back; a number written "[18]" is read the same', async () => {
    const g = await importFile('book.md', null, '# Chapter 1: The Harbour\n\nOne[^18] came.\n\n[^18]: The first.\n\n[^18]: The spare.\n\n# Chapter 2: The Crossing\n\nLeft[18] and right[18].\n\n[18]: Of the left.\n\n[18]: Of the right.\n');
    expect(read(html(g, 0))).toEqual({ marks: ['[18] The first.'], twice: [], dead: [], back: 1 });
    expect(html(g, 0)).toContain('The spare.');
    expect(read(html(g, 1))).toEqual({ marks: ['[18] Of the left.', '[18] Of the right.'], twice: [], dead: [], back: 2 });
  });
  it('a number given once in each chapter is set exactly as it was, and nothing is said', async () => {
    const g = await importFile('book.md', null, '# Chapter 1: The Harbour\n\nOne[^1] and again[^1].\n\n[^1]: The first.\n\n# Chapter 2: The Crossing\n\nTwo[^1].\n\n[^1]: Another.\n');
    const h = html(g, 0).replace(/(["#])s\d+-/g, '$1');
    expect(h).toMatch(/One<a class="noteref" epub:type="noteref" id="fnref1" href="#fn1"><sup class="endnote-ref">\[1\]<\/sup><\/a> and again<a class="noteref" epub:type="noteref" href="#fn1">/);
    expect(h).toContain('<p class="endnote" id="fn1" epub:type="endnote"><a class="note-back" href="#fnref1" title="Back to the reference"><sup>[1]</sup></a> The first.</p>');
    expect(said(g)).toEqual([]);
  });
});

/* Chapter 1 holds the notes typed as 1 and 3 and one of the file's own; chapter 2 two of the file's own. The writer's numbers
   stay; the file's own, which their program numbers itself, take the numbers nobody typed: 2, 4, 5. */
describe('typed notes beside the notes the file numbers itself', () => {
  const want = (g: Got) => {
    expect(read(html(g, 0))).toEqual({ marks: ['[1] Typed one.', '[2] Of the salt.', '[3] Typed three.'], twice: [], dead: [], back: 3 });
    expect(read(html(g, 1))).toEqual({ marks: ['[4] Of the wind.', '[5] Of the gulls.'], twice: [], dead: [], back: 2 });
    expect(g.rep.items.filter((it) => /^(?:noteMark|noteOrphan|refOrphan)$/.test(it.kind))).toEqual([]);
  };
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const r = (s: string) => '<w:r><w:t xml:space="preserve">' + s + '</w:t></w:r>', p = (x: string, h = false) => '<w:p>' + (h ? '<w:pPr><w:pStyle w:val="Heading1"/></w:pPr>' : '') + x + '</w:p>';
  const ref = (id: number) => '<w:r><w:footnoteReference w:id="' + id + '"/></w:r>';
  const note = (id: number, s: string) => '<w:footnote w:id="' + id + '"><w:p><w:r><w:footnoteRef/></w:r>' + r(' ' + s) + '</w:p></w:footnote>';
  it('a Word file', async () => {
    const body = p(r('Chapter 1: The Harbour'), true) + p(r('One[^1], salt') + ref(2) + r(' and three[^3].')) + p(r('[^1]: Typed one.')) + p(r('[^3]: Typed three.')) +
      p(r('Chapter 2: The Crossing'), true) + p(r('Wind') + ref(3) + r(' and gulls') + ref(4) + r('.'));
    want(await importFile('book.docx', await docx(body, { 'word/footnotes.xml': '<?xml version="1.0" encoding="UTF-8"?><w:footnotes ' + W + '>' + note(2, 'Of the salt.') + note(3, 'Of the wind.') + note(4, 'Of the gulls.') + '</w:footnotes>' }), ''));
  }, 120_000);
  it('an RTF file', async () => {
    const fn = (s: string) => '{\\super\\chftn}{\\footnote {\\super\\chftn} ' + s + '}';
    const src = '{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}{\\stylesheet{\\s1 heading 1;}}\\pard\\s1 Chapter 1: The Harbour\\par\\pard One[^1], salt' + fn('Of the salt.') + ' and three[^3].\\par [^1]: Typed one.\\par [^3]: Typed three.\\par' +
      '\\pard\\s1 Chapter 2: The Crossing\\par\\pard Wind' + fn('Of the wind.') + ' and gulls' + fn('Of the gulls.') + '.\\par}';
    want(await importFile('book.rtf', new TextEncoder().encode(src), src));
  }, 120_000);
  it('a web page whose notes show no number of their own', async () => {
    const a = (n: number) => '<a href="#fn' + n + '" id="r' + n + '" role="doc-noteref"></a>', li = (n: number, s: string) => '<li id="fn' + n + '" role="doc-endnote"><p>' + s + ' <a href="#r' + n + '" role="doc-backlink">↩</a></p></li>';
    const src = '<html><body><h1>Chapter 1: The Harbour</h1><p>One[^1], salt' + a(7) + ' and three[^3].</p><p>[^1]: Typed one.</p><p>[^3]: Typed three.</p><h1>Chapter 2: The Crossing</h1><p>Wind' + a(8) + ' and gulls' + a(9) + '.</p><section role="doc-endnotes"><ol>' +
      li(7, 'Of the salt.') + li(8, 'Of the wind.') + li(9, 'Of the gulls.') + '</ol></section></body></html>';
    want(await importFile('book.html', new TextEncoder().encode(src), src));
  }, 120_000);
});
