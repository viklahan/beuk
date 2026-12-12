// @vitest-environment node
import 'fake-indexeddb/auto';
import { beforeAll, describe, expect, it } from 'vitest';
import { importFile, setupImport, type Api } from './import-given';

/* Superscript, subscript and strikethrough as marks (V, 2026-12-09; the design: storage "A", short HTML tags in the
   stored text). This file holds the showing: every surface reads the three marks from the stored text, shows the
   escaped forms ("\<s>") as the characters "<s>", and never shows a raw tag or counts one as a word. Nothing
   writes the marks yet; the editor and the importers follow in their own changes. Every text here is made up. */

let api: Api;
const md = (t: string): string => String(api.inlineMd!(t, null));

beforeAll(async () => {
  await setupImport('inline-marks', ['inlineMd', 'contentBlocksToHtml', 'buildBookCss', 'countWords', 'insCleanText', 'acxPlainInline', 'tableCellBare', 'docxInlineRuns', 'buildMarkdown']);
  api = (await importFile('seed.md', null, '# Chapter 1: Seed\n\nSeed.\n')).api;
}, 120_000);

describe('inlineMd: the three marks', () => {
  it('reads <sup>, <sub> and <s> as formatting, and leaves no tag escaped', () => {
    const h = md('10<sup>3</sup> and H<sub>2</sub>O, <s>gone</s>');
    expect(h).toContain('10<sup class="wmark">3</sup>');
    expect(h).toContain('H<sub class="wmark">2</sub>O');
    expect(h).toContain('<s>gone</s>');
    expect(h).not.toContain('&lt;sup');
    expect(h).not.toContain('&lt;s&gt;');
  });

  it('the escape: \\<s>x\\</s> shows the characters, with no strikethrough and no backslash', () => {
    expect(md('\\<s>x\\</s>')).toBe('&lt;s&gt;x&lt;/s&gt;');
    expect(md('a \\<sup>2\\</sup> b')).toBe('a &lt;sup&gt;2&lt;/sup&gt; b');
    // a backslash anywhere else is what it always was
    expect(md('a\\b')).toBe('a\\b');
  });

  it('malformed forms stay literal: capitals, an attribute, an unmatched tag, an empty pair', () => {
    for (const t of ['<SUP>1</SUP>', '<sup class="a">1</sup>', '<sup>1', '<sup></sup>', '<s >x</s>']) {
      const h = md(t);
      expect(h, t).not.toMatch(/<su[pb][ >]|<s>/);
      expect(h, t).toContain('&lt;');
    }
  });

  it('nesting: link outermost, then strong, then em, then s, then sup/sub', () => {
    expect(md('**<s><sup>4</sup></s>**')).toBe('<strong><s><sup class="wmark">4</sup></s></strong>');
    expect(md('*x<sup>2</sup>*')).toBe('<em>x<sup class="wmark">2</sup></em>');
  });

  it('mark inside a link label: the mark is inside the link, the address untouched', () => {
    const h = md('[H<sub>2</sub>O](https://x.test/a_b)');
    expect(h).toBe('<a class="ext-link" href="https://x.test/a_b">H<sub class="wmark">2</sub>O</a>');
  });

  it('note mark beside a mark: the note is still a note, the mark a plain <sup>', () => {
    const h = md('x<sup>2</sup>[^1]');
    expect(h).toContain('x<sup class="wmark">2</sup>');
    expect(h).toContain('<sup class="endnote-ref">[1]</sup>');
  });

  it('a mark that crosses bold or italic stays the text it is: the markup is never misnested', () => {
    for (const t of ['<s>a *b</s> c*', '**a <s>b** c</s>', '<sup>a<s>b</sup>c</s>']) {
      const h = md(t);
      // every element the page sets closes inside the one that holds it
      const stack: string[] = [];
      for (const m of h.matchAll(/<(\/?)(em|strong|s|sup|sub|a)\b[^>]*>/g)) {
        if (!m[1]) stack.push(m[2]!);
        else expect(stack.pop(), t + ' → ' + h).toBe(m[2]);
      }
      expect(stack, t + ' → ' + h).toEqual([]);
    }
    expect(md('<s>a *b</s> c*')).toBe('&lt;s&gt;a <em>b&lt;/s&gt; c</em>');
  });

  it('redaction wins: a tag inside a redaction is never shown', () => {
    const h = md('a ||<s>secret</s>|| b');
    expect(h).toContain('class="redact"');
    // the bar is as wide as the words a reader would have seen, not as the tags around them
    expect(h).toBe(md('a ||secret|| b'));
    expect(h).not.toContain('secret');
    expect(h).not.toContain('<s>');
    expect(h).not.toContain('&lt;s');
  });
});

describe('the page around inlineMd', () => {
  const body = { kind: 'body', type: 'chapter', dropCap: true, title: 'One', number: '1' };

  it('drop cap with a leading tag: the first letter is still the drop cap, the mark around it kept', () => {
    const h = String(api.contentBlocksToHtml!('<s>Once</s> upon a time.', body, true, false));
    expect(h).toContain('<span class="dropcap">O</span>');
    expect(h).toContain('<s>');
    expect(h).not.toContain('&lt;s');
  });

  it('a drop cap steps past a leading mark only when it closes, and a run of stars is read in no time', () => {
    const noDrop = (t: string) => String(api.contentBlocksToHtml!(t, body, true, false));
    // an unmatched tag is text: no drop cap after it
    expect(noDrop('<s>Once upon a time.')).not.toContain('dropcap');
    // four stars or more never opened a drop cap, and still do not
    expect(noDrop('****Once upon a time.')).not.toContain('dropcap');
    const t0 = Date.now();
    noDrop('*'.repeat(40) + ' 1923, the war.');
    noDrop('*'.repeat(40) + '.');
    expect(Date.now() - t0).toBeLessThan(500);
  });

  it('a note link beside a mark: the reference links to its note, the mark is the writer\'s', () => {
    const h = String(api.contentBlocksToHtml!('x<sup>2</sup>[^1] more.\n\n[^1]: A note.', { ...body, dropCap: false }, false, false));
    expect(h).toContain('x<sup class="wmark">2</sup>');
    expect(h).toMatch(/<a class="noteref"[^>]*><sup class="endnote-ref">/);
    // the note's back-link keeps its own bare <sup>, untouched by the writer's marks' rule
    expect(h).toMatch(/<a class="note-back"[^>]*><sup>/);
  });

  it('log container literal: a tag in a log is what was typed', () => {
    const h = String(api.contentBlocksToHtml!('::: log\n<s>x</s>\n:::', { ...body, dropCap: false }, false, false));
    expect(h).toContain('&lt;s&gt;x&lt;/s&gt;');
    expect(h).not.toContain('<s>');
  });

  it('the book CSS sets the writer\'s sup and sub small and out of the line spacing, and s struck through; a note\'s sup keeps its look', () => {
    const css = String(api.buildBookCss!('.book'));
    expect(css).toMatch(/\.book sup\.wmark, \.book sub\.wmark \{ font-size: 0\.72em; line-height: 0; \}/);
    expect(css).toMatch(/\.book s \{ text-decoration: line-through; \}/);
    // no rule reaches a bare <sup> or <sub> (a note's back-link, the print footnote's number)
    expect(css).not.toMatch(/\.book su[pb][ ,{]/);
  });
});

describe('the Word export', () => {
  const w = (t: string): string => String(api.docxInlineRuns!(t));
  const runOf = (xml: string, text: string): string => { const m = xml.match(new RegExp('<w:r>(?:(?!</w:r>).)*?<w:t xml:space="preserve">' + text + '</w:t></w:r>')); return m ? m[0] : ''; };

  it('a superscript, a subscript and a strikethrough each become their run property', () => {
    expect(runOf(w('10<sup>3</sup>'), '3')).toContain('<w:vertAlign w:val="superscript"/>');
    expect(runOf(w('H<sub>2</sub>O'), '2')).toContain('<w:vertAlign w:val="subscript"/>');
    expect(runOf(w('a <s>gone</s> b'), 'gone')).toContain('<w:strike/>');
    for (const t of ['10<sup>3</sup>', 'H<sub>2</sub>O', 'a <s>gone</s> b']) expect(w(t), t).not.toMatch(/&lt;\/?su[pb]&gt;|&lt;\/?s&gt;/);
  });

  it('marks over the same words share one run, its properties in Word\'s order', () => {
    expect(runOf(w('**<s><sup>4</sup></s>**'), '4')).toContain('<w:rPr><w:b/><w:strike/><w:vertAlign w:val="superscript"/></w:rPr>');
  });

  it('the escape: \\<s>x\\</s> is the characters "<s>x</s>", no strikethrough', () => {
    const xml = w('\\<s>x\\</s>');
    // the words a reader sees, run after run (the escape may sit in a run of its own, with the same properties)
    expect([...xml.matchAll(/<w:t xml:space="preserve">([^<]*)<\/w:t>/g)].map((m) => m[1]).join('')).toBe('&lt;s&gt;x&lt;/s&gt;');
    expect(xml).not.toContain('<w:strike/>');
    expect(xml).not.toContain('\\');
  });

  it('link words carry the mark', () => {
    const xml = w('[H<sub>2</sub>O](https://x.test)');
    expect(runOf(xml, '2')).toContain('<w:vertAlign w:val="subscript"/>');
    expect(xml).not.toContain('&lt;sub&gt;');
  });

  it('a note mark beside a mark is still the note\'s raised mark', () => {
    const xml = w('x<sup>2</sup>[^1]');
    expect(runOf(xml, '2')).toContain('superscript');
    expect(xml).toContain('>[1]</w:t>');
  });
});

describe('plain text never sees a tag', () => {
  const T = '10<sup>3</sup> H<sub>2</sub>O <s>gone</s> here';
  const P = '103 H2O gone here';

  it('the word count reads the words, not the tags: "10³" is one word, as typed', () => {
    expect(api.countWords!(T)).toBe(api.countWords!(P));
    expect(api.countWords!(T)).toBe(4);
  });

  it('Story Insights reads the same words', () => {
    const t = String(api.insCleanText!(T));
    expect(t).not.toMatch(/[<>]|sup|sub|\/s\b/);
    expect(t.replace(/\s+/g, ' ').trim()).toBe(P);
  });

  it('the narration script reads the words', () => {
    expect(String(api.acxPlainInline!('a <s>b</s> c<sup>2</sup>'))).toBe(String(api.acxPlainInline!('a b c2')));
  });

  it('a bare table cell is its words', () => {
    expect(String(api.tableCellBare!('<sub>2</sub>x'))).toBe('2x');
  });
});

describe('a book that holds the marks', () => {
  it('the Markdown export writes the stored text as it is, marks and escapes', async () => {
    const g = await importFile('seed.md', null, '# Chapter 1: Seed\n\nSeed.\n');
    const doc = g.api.snapshotBookDoc!() as { sections: { type: string; content: string }[] };
    const text = 'Ten<sup>3</sup> of H<sub>2</sub>O, <s>gone</s>, and \\<s> as typed.';
    doc.sections.find((x) => x.type === 'chapter')!.content = text;
    g.api.applyBookDoc!(doc);
    expect(String(g.api.buildMarkdown!())).toContain(text);
  }, 120_000);

  it('a text file that spells the tags as words: the import tally is clear', async () => {
    const g = await importFile('marks.txt', null, 'Chapter 1\n\nWater is H<sub>2</sub>O and <s>never</s> wine.\n');
    expect({ unaccounted: g.tally.unaccounted }).toEqual({ unaccounted: 0 });
  }, 120_000);
});
