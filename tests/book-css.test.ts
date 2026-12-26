import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { composeBookCss, type BookCssInput } from '../src/book/css/bookCss.js';

/*
 * src/book/css/bookCss.ts on its own (engine extraction step 2): the book's
 * stylesheet as a pure function of its input. What every surface makes of it
 * on real books is held elsewhere (studio/test/book-css-standard.test.ts
 * against the stylesheets main recorded, tools/golden for every export);
 * these pin the module's own contract: the rules a representative input
 * gives, the scope on every selector, and where each handed-in piece lands.
 */

const INKS = [{ hex: '#1f4e8c', dark: '#8fb4ea', rule: 'solid' }, { hex: '#8c1f3a', dark: '#e89aae', rule: 'double' }, { hex: '#2f6b2f', dark: '#9fd49f', rule: 'dotted' }];
const input = (o: Partial<BookCssInput> = {}): BookCssInput => ({
  scope: '',
  theme: { fontSize: 17, paraMode: 'indent', indentDepth: '1.5em', justify: true, hyphens: true, dropDepth: 3 },
  sections: [{ content: 'Plain prose.' }],
  boxSetVolumes: undefined,
  bodyFf: "'EB Garamond', Georgia, serif",
  headFf: "'Libre Baskerville', Georgia, serif",
  leading: 1.55,
  rtl: false,
  wholePlate: false,
  noBackdrops: false,
  insertCardLook: 'transform: rotate(-1.5deg);',
  marginInks: INKS,
  chapterTitleEm: { base: 1.85, small: 1.45, editorial: 2.05 },
  marginColumn: [],
  headerRules: [],
  fineTuneRules: [],
  displayRules: [],
  colourRules: [],
  ...o,
});
const lines = (o: Partial<BookCssInput> = {}) => composeBookCss(input(o)).split('\n');
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
/* BEUK:wholetitles (2026-12-26) — titles and heads are not hyphenated: one rule, the last. The lines without it, which
   the older pins below still hold to the byte; it must be there once, word for word. */
const WHOLE_HEADS = ['.chapter-title', '.chapter-subtitle', '.part-title', '.part-subtitle', '.vol-title', '.tp-title', '.tp-subtitle', '.ht-title', '.toc-title', '.inhead'];
const withoutWholeTitles = (l: string[], scope = ''): string[] => {
  const rule = WHOLE_HEADS.map((h) => (scope ? scope + ' ' : '') + h).join(', ') + ' { hyphens: manual; -webkit-hyphens: manual; overflow-wrap: break-word; }';
  assert.equal(l.filter((x) => x === rule).length, 1);
  return l.filter((x) => x !== rule);
};

test('a file of the book (no scope): the representative input, rule by rule where it matters', () => {
  const all = lines();
  assert.equal(all.length, 206); // 205 + titles are not hyphenated (BEUK:wholetitles)
  assert.match(all[all.length - 1]!, /^\.chapter-title, .* \{ hyphens: manual;/);
  const l = withoutWholeTitles(all);
  assert.equal(l.length, 205); // 203 + the writer's sup/sub and s (BEUK:supsubs, 2026-12-09)
  assert.ok(l.includes('sup.wmark, sub.wmark { font-size: 0.72em; line-height: 0; }') && l.includes('s { text-decoration: line-through; }'));
  assert.equal(l[0], "body { font-family: 'EB Garamond', Georgia, serif; font-size: 100%; line-height: 1.55; text-align: justify; hyphens: auto; -webkit-hyphens: auto; }");
  assert.deepEqual(l.slice(1, 4), ['p { orphans: 2; widows: 2; }', 'p { margin: 0; text-indent: 1.5em; }', 'p.first, blockquote + p, .scene-break + p, h2 + p, h3 + p { text-indent: 0; }']);
  assert.ok(l.includes(".chapter-title { font-family: 'Libre Baskerville', Georgia, serif; font-weight: 600; font-size: 1.85em; line-height: 1.2; margin: 0; text-align: center; }"));
  assert.ok(l.includes('.ch-editorial_left .chapter-title { text-align: left; font-size: 2.05em; }'));
  // the drop cap's size is dropDepth × 0.92 as JavaScript multiplies it (main's own arithmetic, kept)
  assert.ok(l.includes(".dropcap { float: left; font-family: 'Libre Baskerville', Georgia, serif; font-weight: 600; font-size: 2.76em; line-height: 0.82; padding: 0.06em 0.14em 0 0; }"));
  assert.ok(l.includes('.mnote.mn-ink-2 { color: #8c1f3a; border-left-style: double; border-left-width: 3px; } .mn-ink-2 .mn-who { text-decoration-style: double; }'));
  assert.equal(l[l.length - 1], '.vol-rule { margin: 1.4em auto 0 auto; width: 7.5em; max-width: 60%; }');
  // a file never carries the studio's own rules
  for (const s of ['.lay-wide', '.pv-dark', 'rotate(-1.5deg)', "'Patrick Hand'", 'poem-left', 'columns: 2 13em', 'h4.inhead', 'chapter-epigraph', 'plate-whole']) assert.ok(!l.some((x) => x.includes(s)), s);
  assert.equal(sha(l.join('\n')), '84ef8e44651b3c6c13acd8af411737e13798682a58e084408989569de089ce6c', "BEUK:supsubs (2026-12-09) added the writer's sup/sub and s rules; with those two lines taken out this was 0420819f…, which main dca9b7a4's buildBookCss gave this for these inputs, with the drop cap rounded to 2.76em (V 2026-12-02; was 2.7600000000000002em, b981ee1d…, the only difference)");
});

test('a scope prefixes every selector, and brings the studio surface\'s own rules', () => {
  const sc = '.fc-page';
  const l = lines({ scope: sc, marginColumn: [sc + '.lay-wide .mn-body { display: flow-root; }'] });
  assert.equal(l[0], ".fc-page { font-family: 'EB Garamond', Georgia, serif; font-size: 17px; line-height: 1.55; text-align: justify; hyphens: auto; -webkit-hyphens: auto; }");
  for (const rule of l) {
    for (const block of rule.split('}').map((x) => x.trim()).filter(Boolean)) {
      const sel = block.slice(0, block.indexOf('{')).trim();
      for (const one of sel.split(', ')) assert.match(one, /^(\[dir="rtl"\] )?\.fc-page([ .]|$)/, `"${one}" in ${rule}`);
    }
  }
  assert.ok(l.includes('.fc-page .insert { transform: rotate(-1.5deg); }'));
  assert.ok(l.includes(".fc-page .mnote { font-family: 'Patrick Hand', 'EB Garamond', Georgia, serif; }"));
  assert.ok(l.includes('.fc-page.pv-dark .mnote.mn-ink-1 { color: #8fb4ea; }'));
  // the margin column's rules, then the wide page's sideways block, where the stylesheet always had them
  const mc = l.indexOf('.fc-page.lay-wide .mn-body { display: flow-root; }');
  assert.ok(mc > 0 && l[mc + 1]!.startsWith('.fc-page.lay-wide .sideways { break-before: column;'));
  // the headings below h3 are always on a studio page; the backdrops even while a KDP package is being built
  assert.ok(l.includes('.fc-page h4.inhead, .fc-page h5.inhead, .fc-page h6.inhead { font-size: 1em; }'));
  assert.ok(lines({ scope: sc, noBackdrops: true }).includes('.fc-page .bd-whisper { opacity: 0.13; }'));
  // BEUK:tracking (2026-12-10) added the five letter-spacing rules a studio surface always carries; with those five
  // lines taken out this is bf37c280… (checked 2026-12-11), the pin below that note
  assert.equal(sha(withoutWholeTitles(l, sc).join('\n')), '6a819c5f396b7511be6b7ca5054e4d58c21628b03b884b15afa63dc935569a0f');
  assert.equal(sha(withoutWholeTitles(l, sc).filter((x) => !/\.trk-(tight|snug|open|wide|display) \{ letter-spacing/.test(x)).join('\n')), 'bf37c2801ddd5e05e798438d85cd4db4eb8e6cf997134a1012038aa7bd74b815', "BEUK:supsubs (2026-12-09) added the writer's sup/sub and s rules; with those two lines taken out this was 9f203179…, which main dca9b7a4's buildBookCss gave this for these inputs, with the drop cap rounded to 2.76em (V 2026-12-02; was a870c298…, the only difference)");
});

test('the book\'s contents switch their rules on, in a file', () => {
  const has = (o: Partial<BookCssInput>, s: string) => lines(o).some((x) => x.includes(s));
  assert.ok(!has({}, 'chapter-epigraph'));
  assert.ok(has({ sections: [{ content: 'x', epigraph: { text: 'Salt keeps.' } }] }, 'blockquote.chapter-epigraph { margin: 0.9em 2.2em 1.4em;'));
  assert.ok(!has({ sections: [{ content: 'x', epigraph: { text: '' } }] }, 'chapter-epigraph'));
  assert.ok(has({ sections: [{ content: 'a\n  ### below h3\nb' }] }, 'h4.inhead, h5.inhead, h6.inhead { font-size: 1em; }'));
  assert.ok(has({ sections: [], boxSetVolumes: [{ sections: [{ content: '##### deepest' }] }] }, 'h6.inhead { font-weight: 400; }'));
  assert.ok(!has({ sections: [{ content: '###### six is not a heading depth' }] }, 'h4.inhead'));
  assert.ok(!has({ sections: undefined }, 'h4.inhead'), 'no sections at all');
  const whole = lines({ wholePlate: true });
  assert.ok(whole.includes('.plate-page.plate-whole img { object-fit: contain; object-position: center center; }'));
  assert.ok(whole.includes('.plate-full.plate-whole img { width: auto; height: auto; max-width: 100%; max-height: 94vh; }'));
  const kdp = lines({ noBackdrops: true });
  assert.ok(!kdp.some((x) => x.includes('.bd-') || x.includes('.ch-wrap')));
  assert.equal(lines().length - kdp.length, 9);
});

test('right to left: the mirrored rules come after the rest, and ragged text ranges right', () => {
  const l = lines({ rtl: true, theme: { ...input().theme, justify: false } });
  const at = l.indexOf('body { text-align: right; }');
  assert.ok(at > l.indexOf('.vol-rule { margin: 1.4em auto 0 auto; width: 7.5em; max-width: 60%; }'));
  assert.ok(l.includes('.verse { margin: 1em 1.5em 1em 0; text-align: right; }'));
  assert.ok(l.includes('.mnote.mn-ink-3 { border-left-style: none; border-right-style: dotted; border-right-width: 2px; }'));
  assert.ok(!lines({ rtl: true }).includes('body { text-align: right; }'), 'a justified book keeps justify');
  assert.ok(!lines().some((x) => x.includes('border-right: 0.22em')), 'left to right: none of it');
});

test('the handed-in rules land where buildBookCss always put them', () => {
  const l = lines({ headerRules: ['HEADER'], fineTuneRules: ['FINE'], displayRules: ['DISPLAY'], colourRules: ['COLOUR'], rtl: true });
  const framed = l.findIndex((x) => x.startsWith('.ch-ornate_framed {'));
  assert.deepEqual(l.slice(framed + 1, framed + 4), ['HEADER', 'FINE', '.dedication { text-align: center; padding-top: 20%; font-style: italic; }']);
  assert.deepEqual(l.slice(-2), ['DISPLAY', 'COLOUR'], 'after the right-to-left rules');
  assert.ok(!lines({ marginColumn: ['MC'] }).includes('MC'), 'a file has no margin column');
});

test('block paragraphs, ragged, unhyphenated; a scope absent reads as a file', () => {
  const l = lines({ theme: { fontSize: 19, paraMode: 'block', justify: false, hyphens: false, dropDepth: 2 } });
  assert.equal(l[0], "body { font-family: 'EB Garamond', Georgia, serif; font-size: 100%; line-height: 1.55; text-align: left; hyphens: manual; -webkit-hyphens: manual; }");
  assert.equal(l[2], 'p { margin: 0 0 0.85em 0; text-indent: 0; }');
  assert.ok(l.some((x) => x.includes('font-size: 1.84em; line-height: 0.82;')));
  const noScope = input();
  delete noScope.scope;
  assert.equal(composeBookCss(noScope), composeBookCss(input()));
});
