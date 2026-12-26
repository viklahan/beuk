// @vitest-environment node
/* An EPUB whose pages open with a <header>: the label on a line of its own ("Chapter 1"), the title in the <h1>, a line
   about the chapter under it; and at its end an index the writer made (epub:type="index"). Seen 2026-12-25 in 21 books of
   a writer's: the label was taken for the title in all of them (Indian labels; the English ones were read), and the index did not
   reach the book. */
import { beforeAll, describe, expect, it } from 'vitest';
import { CLEAR, epub, figures, importFile, setupImport, type Got } from './import-given';

beforeAll(async () => { await setupImport('import-epub-kicker', ['epubFiles']); }, 180_000);
const PROSE = 'This is an ordinary paragraph of prose, long enough that nobody would take it for a heading.';
const sec = (id: string, kicker: string, title: string, body: string, type = '') => ({ title, body: '<section id="' + id + '"' + (type ? ' epub:type="' + type + '"' : '') + '><header class="chapter-header"><p class="chapter-kicker">' + kicker + '</p><h1>' + title + '</h1><p class="chapter-meta">Vol. I · Filed by the desk</p></header>' + body + '</section>' });
const shape = (g: Got) => g.secs.filter((s) => String(s.content || '').trim()).map((s) => [s.kind, s.type, s.number || '', s.title]);
const INDEX = '<h3>How to use this index</h3><p>Each entry leads to its chapter.</p><section><h4>A</h4><ul><li><strong>Anchor</strong>, <a href="c1.xhtml#ch-01">Ch. I</a><ul><li>of iron, <a href="c2.xhtml#ch-02">Ch. II</a></li></ul></li></ul></section>';

describe('an EPUB with the label over the title', () => {
  it('English: the number from the label, the title from the heading, the pages after the chapters as what they are', async () => {
    const g = await importFile('b.epub', await epub([
      sec('ch-01', 'Chapter 1', 'The Harbour', '<p>' + PROSE + '</p>'),
      sec('ch-02', 'Chapter 2', 'The Open Sea', '<p>' + PROSE + '</p>'),
      sec('ch-03', 'Chapter Three', 'Landfall', '<p>' + PROSE + '</p>'),
      sec('app-a', 'Appendix A', 'Tables of the Tides', '<p>' + PROSE + '</p>'),
      sec('bib', 'Bibliography', 'Works Consulted', '<p>' + PROSE + '</p>', 'bibliography'),
    ]), '');
    expect(shape(g)).toEqual([
      ['body', 'chapter', '1', 'The Harbour'], ['body', 'chapter', '2', 'The Open Sea'], ['body', 'chapter', 'Three', 'Landfall'],
      ['back', 'appendix', '', 'Appendix A Tables of the Tides'],
      ['back', 'appendix', '', 'Bibliography Works Consulted'],
    ]);
    expect(g.secs.find((s) => s.title === 'The Harbour')!.content).toBe('Vol. I · Filed by the desk\n\n' + PROSE);
    expect(figures(g)).toEqual(CLEAR);
  }, 120_000);

  it('the writer’s own index is a back page of the book, with its heading, its words and its places', async () => {
    const g = await importFile('b.epub', await epub([sec('ch-01', 'Chapter 1', 'The Harbour', '<p>' + PROSE + '</p>'), sec('ch-02', 'Chapter 2', 'The Open Sea', '<p>' + PROSE + '</p>'), sec('index', 'Index', 'Things and Places', INDEX, 'index')]), '');
    const ix = g.secs.find((s) => /Things and Places/.test(s.title));
    expect(ix && [ix.kind, ix.type, ix.title]).toEqual(['back', 'appendix', 'Index Things and Places']);
    for (const word of ['How to use this index', 'Each entry leads to its chapter.', 'Anchor', 'Ch. I', 'of iron', 'Ch. II']) expect(ix!.content).toContain(word);
    expect(g.tally.aside.pages).toBeUndefined();
    expect(figures(g)).toEqual(CLEAR);
  }, 120_000);

  it('the index of first lines Beuk builds for itself is not brought in as a page', async () => {
    const page = '<section epub:type="index" class="first-lines"><h1>Index of First Lines</h1><p>The sea was calm</p></section>';
    const g = await importFile('b.epub', await epub([sec('ch-01', 'Chapter 1', 'The Harbour', '<p>' + PROSE + '</p>'), { title: 'Index of First Lines', body: page }]), '');
    expect(g.secs.some((s) => /First Lines/.test(s.title) || /sea was calm/.test(s.content))).toBe(false);
  }, 120_000);
});
