// @vitest-environment node
import 'fake-indexeddb/auto';
import { beforeAll, describe, expect, it } from 'vitest';
import { importFile, setupImport, type Api } from './import-given';

/* Letter spacing on chosen words (V, 2026-12-10; docs/superpowers/specs/2026-12-10-letter-spacing-design.md, approach
   B): the stored form "{trk:STEP|WORDS}", STEP one of tight, snug, open, wide, display. This file holds the showing:
   every surface of 1.0's page reads the span from the stored text, sets the words spaced, shows the escaped form
   ("\{trk:") as the characters "{trk:", and never shows the syntax or counts it as a word. A book that holds no span
   is set exactly as before. Every text here is made up. */

let api: Api;
const md = (t: string): string => String(api.inlineMd!(t, null));
const BS = String.fromCharCode(92);
const STEPS = ['tight', 'snug', 'open', 'wide', 'display'] as const;

beforeAll(async () => {
  await setupImport('inline-tracking', ['inlineMd', 'contentBlocksToHtml', 'buildBookCss', 'countWords', 'insCleanText', 'acxPlainInline', 'tableCellBare', 'docxInlineRuns', 'buildMarkdown', 'inlineTagsStrip']);
  api = (await importFile('seed.md', null, '# Chapter 1: Seed\n\nSeed.\n')).api;
}, 120_000);

describe('inlineMd: a spaced span', () => {
  it('each step is a span classed by its step, with no inline style and no syntax left', () => {
    for (const k of STEPS) {
      const h = md('a {trk:' + k + '|two words} b');
      expect(h, k).toBe('a <span class="trk trk-' + k + '">two words</span> b');
    }
  });

  it('the escape: \\{trk: shows the characters, never a span and never the backslash', () => {
    expect(md(BS + '{trk:wide|x}')).toBe('{trk:wide|x}');
    expect(md('a ' + BS + '{trk: b')).toBe('a {trk: b');
    // a backslash anywhere else is what it always was
    expect(md('a' + BS + '{b}')).toBe('a' + BS + '{b}');
  });

  it('malformed forms stay literal: an unknown step, capitals, an empty span, a brace inside, no close', () => {
    for (const t of ['{trk:huge|x}', '{TRK:wide|x}', '{trk:Wide|x}', '{trk:wide|}', '{trk:wide|a{b}', '{trk:wide|x', '{trk:wide x}']) {
      const h = md(t);
      expect(h, t).not.toContain('<span class="trk');
      expect(h, t).toContain('{');
    }
  });

  it('nesting: bold, italic and the marks sit inside; a link holds it or sits inside it', () => {
    expect(md('{trk:wide|**a** *b* <s>c</s> x<sup>2</sup>}')).toBe('<span class="trk trk-wide"><strong>a</strong> <em>b</em> <s>c</s> x<sup class="wmark">2</sup></span>');
    expect(md('**{trk:open|a}**')).toBe('<strong><span class="trk trk-open">a</span></strong>');
    expect(md('[{trk:wide|a b}](https://x.test/a_b)')).toBe('<a class="ext-link" href="https://x.test/a_b"><span class="trk trk-wide">a b</span></a>');
    expect(md('{trk:wide|[a](https://x.test/)}')).toBe('<span class="trk trk-wide"><a class="ext-link" href="https://x.test/">a</a></span>');
  });

  it('a span that would cross bold or italic stays the text it is: the markup is never misnested', () => {
    for (const t of ['{trk:wide|a *b} c*', '**a {trk:wide|b** c}']) {
      const h = md(t);
      const stack: string[] = [];
      for (const m of h.matchAll(/<(\/?)(em|strong|s|sup|sub|a|span)\b[^>]*>/g)) {
        if (!m[1]) stack.push(m[2]!);
        else expect(stack.pop(), t + ' → ' + h).toBe(m[2]);
      }
      expect(stack, t + ' → ' + h).toEqual([]);
      expect(h, t).not.toContain('class="trk');
    }
  });

  it('a note mark inside, a redaction inside: both are what they always were', () => {
    expect(md('{trk:wide|x[^1]}')).toBe('<span class="trk trk-wide">x<sup class="endnote-ref">[1]</sup></span>');
    const h = md('a {trk:wide|||secret|| b} c');
    expect(h).toContain('class="redact"');
    expect(h).not.toContain('secret');
    expect(h).toContain('<span class="trk trk-wide">');
    // a redaction's words hold no bar, so a span's own "|" means no redaction stands there: the bars are text, as typed
    expect(md('a ||{trk:wide|secret}|| b')).toBe('a ||<span class="trk trk-wide">secret</span>|| b');
  });

  it('text without a span is set exactly as it was', () => {
    for (const t of ['plain {curly} words', 'a {trk} b', '**bold** and *it* [l](https://x.test)', 'x<sup>2</sup>', BS + '<s>x' + BS + '</s>']) {
      expect(md(t), t).not.toContain('trk"');
      expect(md(t), t).not.toContain('&#123;');
    }
    expect(md('plain {curly} words')).toBe('plain {curly} words');
  });
});

describe('the page around inlineMd', () => {
  const body = { kind: 'body', type: 'chapter', dropCap: true, title: 'One', number: '1' };

  it('drop cap on a paragraph that opens on a span: the first letter is still the drop cap, inside the span', () => {
    const h = String(api.contentBlocksToHtml!('{trk:display|Once} upon a time.', body, true, false));
    expect(h).toContain('<span class="trk trk-display"><span class="dropcap">O</span>nce</span>');
    expect(h).not.toContain('{trk');
  });

  it('a drop cap steps past a leading span only when it closes', () => {
    const h = String(api.contentBlocksToHtml!('{trk:display|Once upon a time.', body, true, false));
    expect(h).not.toContain('dropcap');
  });

  it('log container literal: a span in a log is what was typed', () => {
    const h = String(api.contentBlocksToHtml!('::: log\n{trk:wide|x}\n:::', { ...body, dropCap: false }, false, false));
    expect(h).toContain('{trk:wide|x}');
    expect(h).not.toContain('class="trk');
  });

  it('a table carries no span (its bar parts the cells; the editor keeps a table as its source): a table is set as before', () => {
    const t = '::: table\n| Name | B |\n| 1 | 2 |\n:::';
    const h = String(api.contentBlocksToHtml!(t, { ...body, dropCap: false }, false, false));
    expect(h).not.toContain('trk');
    expect(String(api.tableCellBare!('12'))).toBe('12');
  });
});

describe('the book CSS', () => {
  const css = (content: string, scope = ''): string => {
    const doc = api.snapshotBookDoc!() as { sections: { type: string; content: string }[] };
    doc.sections.find((x) => x.type === 'chapter')!.content = content;
    api.applyBookDoc!(doc);
    return String(api.buildBookCss!(scope));
  };

  it('a book with a span carries the five steps as letter-spacing, by class', () => {
    const c = css('A {trk:wide|wide} word.');
    expect(c).toContain('.trk-tight { letter-spacing: -0.02em; }');
    expect(c).toContain('.trk-snug { letter-spacing: -0.01em; }');
    expect(c).toContain('.trk-open { letter-spacing: 0.05em; }');
    expect(c).toContain('.trk-wide { letter-spacing: 0.12em; }');
    expect(c).toContain('.trk-display { letter-spacing: 0.2em; }');
  });

  it('a book file without a span carries no rule of it (its stylesheet byte for byte as before)', () => {
    expect(css('No span. ' + BS + '{trk:wide|x} is typed.')).not.toContain('trk');
    expect(css('Seed.')).not.toContain('trk');
  });

  it('the studio\'s own page (a scope) always carries them: its stylesheet is not written again on each keystroke', () => {
    expect(css('Seed.', '.book')).toContain('.book .trk-wide { letter-spacing: 0.12em; }');
  });
});

describe('the Word export', () => {
  const w = (t: string): string => String(api.docxInlineRuns!(t));
  const runOf = (xml: string, text: string): string => { const m = xml.match(new RegExp('<w:r>(?:(?!</w:r>).)*?<w:t xml:space="preserve">' + text + '</w:t></w:r>')); return m ? m[0] : ''; };

  it('each step is w:spacing in twentieths of a point, of the Word file\'s 12 pt body', () => {
    const tw = { tight: -5, snug: -2, open: 12, wide: 29, display: 48 };
    for (const k of STEPS) {
      const xml = w('a {trk:' + k + '|spaced} b');
      expect(runOf(xml, 'spaced'), k).toContain('<w:spacing w:val="' + tw[k] + '"/>');
      expect(xml, k).not.toContain('{trk');
      expect(runOf(xml, 'a '), k).toBe('<w:r><w:t xml:space="preserve">a </w:t></w:r>');
    }
  });

  it('marks over the same words share one run, its properties in Word\'s order', () => {
    expect(runOf(w('**{trk:wide|<s><sup>4</sup></s>}**'), '4')).toContain('<w:rPr><w:b/><w:strike/><w:spacing w:val="29"/><w:vertAlign w:val="superscript"/></w:rPr>');
    expect(runOf(w('{trk:wide|*a*}'), 'a')).toContain('<w:rPr><w:i/><w:spacing w:val="29"/></w:rPr>');
  });

  it('link words carry it, a link inside it carries it', () => {
    expect(runOf(w('[{trk:open|a}](https://x.test)'), 'a')).toContain('<w:spacing w:val="12"/>');
    expect(runOf(w('{trk:open|[a](https://x.test)}'), 'a')).toContain('<w:spacing w:val="12"/>');
  });

  it('the escape is the characters "{trk:", no spacing and no backslash', () => {
    const xml = w(BS + '{trk:wide|x}');
    expect([...xml.matchAll(/<w:t xml:space="preserve">([^<]*)<\/w:t>/g)].map((m) => m[1]).join('')).toBe('{trk:wide|x}');
    expect(xml).not.toContain('w:spacing');
    expect(xml).not.toContain(BS);
  });

  it('text without a span writes no w:spacing', () => {
    expect(w('**a** *b* {c} x<sup>2</sup>')).not.toContain('w:spacing');
  });
});

describe('plain text never sees the syntax', () => {
  const T = 'The {trk:wide|two words} and {trk:display|ONE} here';
  const P = 'The two words and ONE here';

  it('the word count reads the words, never the syntax', () => {
    expect(api.countWords!(T)).toBe(api.countWords!(P));
    expect(api.countWords!(T)).toBe(6);
    // the escape is the characters "{trk:wide|x}", counted as such text always was ("trk:wide", "x"); its backslash is no word
    expect(api.countWords!(BS + '{trk:wide|x}')).toBe(2);
  });

  it('Story Insights reads the same words', () => {
    const t = String(api.insCleanText!(T));
    expect(t).not.toMatch(/trk|[{}|]/);
    expect(t.replace(/\s+/g, ' ').trim()).toBe(P);
  });

  it('the narration script reads the words', () => {
    expect(String(api.acxPlainInline!(T))).toBe(String(api.acxPlainInline!(P)));
    expect(String(api.acxPlainInline!(BS + '{trk:wide|x}'))).toBe('{trk:wide|x}');
  });

  it('the plain reading of a text (counts, a bare cell, a redaction\'s width) takes the span and the escape off', () => {
    expect(String(api.inlineTagsStrip!(T))).toBe(P);
    expect(String(api.inlineTagsStrip!('a ' + BS + '{trk:wide|x}'))).toBe('a {trk:wide|x}');
    expect(String(api.inlineTagsStrip!('{trk:huge|x}'))).toBe('{trk:huge|x}');
  });
});

describe('a book that holds a span', () => {
  it('the Markdown export writes the words, never the syntax; an escape stays Markdown\'s own', async () => {
    const g = await importFile('seed.md', null, '# Chapter 1: Seed\n\nSeed.\n');
    const doc = g.api.snapshotBookDoc!() as { sections: { type: string; content: string }[] };
    doc.sections.find((x) => x.type === 'chapter')!.content = 'The {trk:wide|two words} and **{trk:open|bold}**, and ' + BS + '{trk: typed.\n\n::: log\n{trk:wide|kept}\n:::';
    g.api.applyBookDoc!(doc);
    const out = String(g.api.buildMarkdown!());
    expect(out).toContain('The two words and **bold**, and ' + BS + '{trk: typed.');
    expect(out).toContain('{trk:wide|kept}');
    expect(out).not.toContain('{trk:wide|two');
  }, 120_000);
});
