import { beforeAll, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { exportBook, importBook, sectionKeys, toDoc } from '../../src/book/editor/index.js';
import { readBook } from '../../src/book/read.js';
import type { BookV1 } from '../../src/book/schema.js';
import { loadClosure, stateFromBook, type Closure } from '../src/closure/index';
import { applyPlan, chapterText, countBook, planDashes, planReplace, ReplaceError, searchable, undoApplied, writeChapterText } from '../src/findreplace/book';
import { dashPlaces, type DashChoice } from '../src/findreplace/dash';
import { applyEdits, findIn, readDoc, readText, type FindOpts } from '../src/findreplace/match';
import { getMeta } from '../src/book/hooks';
import { autoFormatCounts } from '../src/editor/autoformatCount';
import { autoFormatText } from '../src/editor/tools';
import { fixtures } from './fixtures';

/* BEUK:findreplace — the engine (src/findreplace/match.ts, dash.ts, book.ts): what is searched (the writer's words,
   never the markup), whole word in several scripts, a change checked before it is written, a replace over the book
   that writes every chapter as previewed and one Undo that gives every chapter back byte for byte, and the em-dash
   rules, place by place. */

let C: Closure;
beforeAll(async () => {
  C = await loadClosure();
});

const O = (query: string, o: Partial<FindOpts> = {}): FindOpts => ({ query, matchCase: false, wholeWord: false, ...o });
const found = (text: string, o: FindOpts) => findIn(readText(text)!, o).map((m) => m.found);
const spans = (text: string, o: FindOpts) => findIn(readText(text)!, o).map((m) => [m.start, m.end]);

describe('reading a chapter: every run is the text’s own characters', () => {
  it('every section of every fixture book reads, each run exactly the characters it stands for', () => {
    let n = 0;
    for (const f of fixtures('all')) {
      // (a legacy-shape book may hold its sections otherwise: only an array is read)
      for (const s of Array.isArray(f.book.sections) ? (f.book.sections as { content?: unknown }[]) : []) {
        if (typeof s.content !== 'string') continue;
        const r = readText(s.content);
        expect(r, f.name).not.toBeNull();
        for (const run of r!.runs) expect(r!.blocks[run.block]!.slice(run.at, run.at + run.end - run.start)).toBe(s.content.slice(run.start, run.end));
        n++;
      }
    }
    expect(n).toBeGreaterThan(200);
  });
  it('positions point at the run’s characters in the document', () => {
    const text = 'a *b c* d and **strong words** here[^1].\n\n> quoted *line*\n\n[^1]: The note.';
    const doc = toDoc(text);
    const r = readDoc(doc as never, text)!;
    for (const run of r.runs) expect(doc.textBetween(run.pos, run.pos + (run.end - run.start))).toBe(text.slice(run.start, run.end));
  });
});

describe('finding: the writer’s words only', () => {
  it('match case and whole word', () => {
    const t = 'The tide. the Tide turned; THE end. Theatre and bathe.';
    expect(found(t, O('the'))).toEqual(['The', 'the', 'THE', 'The', 'the']);
    expect(found(t, O('the', { matchCase: true }))).toEqual(['the', 'the']);
    expect(found(t, O('the', { wholeWord: true }))).toEqual(['The', 'the', 'THE']);
    expect(found(t, O('The', { wholeWord: true, matchCase: true }))).toEqual(['The']);
    expect(found('snake_case and case', O('case', { wholeWord: true }))).toEqual(['case']);
  });
  it('accented letters: case folds, accents count, a letter beside it is part of the word', () => {
    expect(found('Élan, élan and ELAN', O('élan'))).toEqual(['Élan', 'élan']);
    expect(found('café cafe', O('cafe'))).toEqual(['cafe']);
    expect(found('cafés café', O('café', { wholeWord: true }))).toEqual(['café']);
    // a combining accent after the match makes it part of a longer word
    expect(found('café cafe', O('cafe', { wholeWord: true }))).toEqual(['cafe']);
  });
  it('Devanagari: a vowel sign or a virama after the match continues the word', () => {
    const t = 'राम आया। रामायण पढ़ी। रामू भी।';
    expect(found(t, O('राम'))).toHaveLength(3);
    expect(found(t, O('राम', { wholeWord: true }))).toEqual(['राम']);
    expect(spans(t, O('राम', { wholeWord: true }))).toEqual([[0, 3]]);
  });
  it('Arabic: a letter attached in front makes a longer word; punctuation bounds one', () => {
    const t = 'الكتاب، والكتاب كتاب.';
    expect(found(t, O('الكتاب'))).toHaveLength(2);
    expect(found(t, O('الكتاب', { wholeWord: true }))).toHaveLength(1);
    expect(spans(t, O('الكتاب', { wholeWord: true }))).toEqual([[0, 6]]);
    expect(found(t, O('كتاب', { wholeWord: true }))).toHaveLength(1); // the last word only
  });
  it('Japanese: whole word finds only a term punctuation or a space bounds', () => {
    expect(found('猫が好き。猫。', O('猫'))).toHaveLength(2);
    expect(found('猫が好き。猫。', O('猫', { wholeWord: true }))).toHaveLength(1);
  });
  it('never inside the markup: a link’s address, a note’s mark, a heading’s #, a picture, a raw block', () => {
    const t = '# Head\n\nSee [the map](https://example.com/map) and a note[^1] here.\n\n![a map](img:abc-1)\n\n::: margin Ada\nmap note\n:::\n\n[^1]: The map note.';
    expect(found(t, O('map'))).toEqual(['map', 'map', 'map']); // the link's words, the margin note's words (findreplace-blocks.test.ts) and the note's own text
    expect(found(t, O('https'))).toEqual([]);
    expect(found(t, O('1'))).toEqual([]);
    expect(found(t, O('#'))).toEqual([]);
    expect(found(t, O('abc'))).toEqual([]);
    expect(found(t, O('margin'))).toEqual([]); // the block's kind, on its fence
    expect(found(t, O('Ada'))).toEqual([]); // the margin note's name, on its fence
    expect(found(t, O('Head'))).toEqual(['Head']);
  });
  it('a word half in italic is not found (as the Rename engine); whole word reads past the markup', () => {
    expect(found('Ele*na* came', O('Elena'))).toEqual([]);
    expect(found("*Elena*'s boat", O('Elena', { wholeWord: true }))).toEqual(['Elena']);
    // "Ele" is followed by the letters of the italic "na": not a whole word
    expect(found('Ele*na* came', O('Ele', { wholeWord: true }))).toEqual([]);
  });
});

describe('changing: checked before it is written', () => {
  const edit = (text: string, q: string, to: string) => {
    const r = readText(text)!;
    return applyEdits(r, findIn(r, O(q)).map((m) => ({ start: m.start, end: m.end, to })));
  };
  it('keeps the marks of the words it changes', () => {
    expect(edit('a *tide* and [the tide](https://x.org/tide) and **tide**', 'tide', 'sea')).toBe('a *sea* and [the sea](https://x.org/tide) and **sea**');
  });
  it('refuses a replacement that would change the formatting or the structure', () => {
    expect(edit('a tide here', 'tide', '*x*')).toBeNull(); // would open an italic
    expect(edit('a **tide** here', 'tide', '')).toBeNull(); // the bold would go with its words
    expect(edit('tide\n\nmore', 'tide', '***')).toBeNull(); // a scene break
    expect(edit('a tide here', 'tide', '[x](https://a.b)')).toBeNull(); // a link
    expect(edit('a tide here', 'tide', '')).toBe('a  here'); // deleting plain words is fine
  });
});

/* BEUK:supsubs — the three marks' tags are markup like "*"; a tag the writer typed is words, written "\<s>" (the
   backslash is the escape's, never the writer's: never found, never left behind by a change). */
describe('raised, lowered and struck words; a tag typed as words', () => {
  const edit = (text: string, q: string, to: string) => {
    const r = readText(text)!;
    return applyEdits(r, findIn(r, O(q)).map((m) => ({ start: m.start, end: m.end, to })));
  };
  it('a raised figure is found and replaced in its mark; "103" in "10<sup>3</sup>" is not one match (as "Ele*na*")', () => {
    const t = '10<sup>3</sup> and H<sub>2</sub>O and <s>gone</s>';
    expect(spans(t, O('3'))).toEqual([[7, 8]]);
    expect(findIn(readText(t)!, O('3'))[0]!.run.marks).toBe('sup');
    expect(edit(t, '3', '4')).toBe('10<sup>4</sup> and H<sub>2</sub>O and <s>gone</s>');
    expect(edit(t, 'gone', 'went')).toBe('10<sup>3</sup> and H<sub>2</sub>O and <s>went</s>');
    expect(found(t, O('103'))).toEqual([]);
    expect(found(t, O('sup'))).toEqual([]); // the tags are markup
    expect(edit(t, 'gone', '')).toBeNull(); // the strikethrough would go with its words
  });
  it('a typed tag is found as its characters, over the escape, and never the backslash', () => {
    const t = 'a \\<s> b \\</sup>';
    const r = readText(t)!;
    const m = findIn(r, O('<s>'));
    expect(m.map((x) => [x.start, x.end, x.found])).toEqual([[2, 6, '<s>']]); // the escape's backslash goes with its tag
    expect(r.blocks[m[0]!.run.block]).toBe('a <s> b </sup>');
    const doc = toDoc(t);
    expect(doc.textBetween(m[0]!.from, m[0]!.to)).toBe('<s>');
    expect(found(t, O('\\'))).toEqual([]);
    expect(found(t, O('b <'))).toEqual(['b <']);
    expect(spans(t, O('</sup>'))).toEqual([[9, 16]]); // from its backslash to the end
  });
  it('a change writes a typed tag escaped, and removes the escape with its tag', () => {
    expect(edit('a \\<s> b', '<s>', 'x')).toBe('a x b');
    expect(edit('a \\<s> b', 's', 'sup')).toBe('a \\<sup> b');
    expect(edit('a \\<s> b', '<', '')).toBe('a s> b');
    expect(edit('a tide b', 'tide', '<s>')).toBe('a \\<s> b'); // words, not a strikethrough
    expect(edit('a <x> b', 'x', 's')).toBe('a \\<s> b'); // a tag the change completes is escaped too
    expect(edit('a tide and tide', 'tide', '</sub>')).toBe('a \\</sub> and \\</sub>');
    expect(edit('<s>a</s> tide', 'tide', '<s>')).toBe('<s>a</s> \\<s>');
  });
  it('an em dash after a typed tag: the place is the dash', () => {
    const t = 'a \\<s> b—c';
    const d = dash(t, 'en');
    expect(d.places).toEqual([['—', ' – ', null, true]]);
    expect(d.out).toBe('a \\<s> b – c');
  });
});

/* BEUK:tracking — a spaced span's "{trk:STEP|" and "}" are markup like "*"; "{trk:" typed as words is written
   "\{trk:", the backslash the escape's. */
describe('spaced words; a span\'s opening typed as words', () => {
  const edit = (text: string, q: string, to: string) => {
    const r = readText(text)!;
    return applyEdits(r, findIn(r, O(q)).map((m) => ({ start: m.start, end: m.end, to })));
  };
  it('words inside a span are found and replaced in it; the syntax is never found', () => {
    const t = 'One {trk:wide|two three} four';
    expect(spans(t, O('three'))).toEqual([[18, 23]]);
    expect(findIn(readText(t)!, O('three'))[0]!.run.marks).toBe('tracking{"step":"wide"}'); // the step is part of the run's marks
    expect(edit(t, 'three', 'six')).toBe('One {trk:wide|two six} four');
    expect(found(t, O('trk'))).toEqual([]);
    expect(found(t, O('wide'))).toEqual([]);
    expect(found(t, O('two three four'))).toEqual([]); // across the span's edge, as across "*"
    expect(edit(t, 'two three', '')).toBeNull(); // the spacing would go with its words
  });
  it('a typed "{trk:" is found as its characters, and a change writes one escaped', () => {
    const t = 'a \\{trk:wide|x} b';
    expect(found(t, O('{trk:'))).toEqual(['{trk:']);
    expect(found(t, O('\\'))).toEqual([]);
    expect(edit('a tide b', 'tide', '{trk:wide|x}')).toBe('a \\{trk:wide|x} b');
    expect(edit(t, '{trk:', '')).toBe('a wide|x} b');
  });
  it('a change that puts a brace into spaced words is refused (the span could not hold it)', () => {
    expect(edit('One {trk:wide|two} four', 'two', 'a}b')).toBeNull();
    expect(edit('One {trk:wide|two} four', 'two', 'a{b')).toBeNull();
  });
  it('a backslash of the writer\'s right before spaced words or a mark: found as one, and a change that ends in one writes it doubled (review fix pass, I1)', () => {
    expect(found('a \\\\{trk:wide|b} c', O('\\'))).toEqual(['\\']);
    expect(edit('a x{trk:wide|b} c', 'x', '\\')).toBe('a \\\\{trk:wide|b} c');
    expect(edit('a x<s>b</s> c', 'x', 'y\\')).toBe('a y\\\\<s>b</s> c');
    expect(edit('a \\\\{trk:wide|b} c', '\\', '')).toBe('a {trk:wide|b} c');
  });
});

/* ---- the book ---- */

function book(sections: Record<string, unknown>[]): BookV1 {
  const res = readBook({ version: 1, meta: { title: 'Find Book', author: 'A. Writer', language: 'en' }, sections });
  if (res.status !== 'ok') throw new Error('fixture did not read');
  return res.book;
}
const SECS = [
  { id: 'c1', kind: 'body', type: 'chapter', title: 'One', content: 'The tide came in. *The tide* turned.\n\nA tidal pool.' },
  { id: 'c2', kind: 'body', type: 'chapter', title: 'Two', content: 'No match here.' },
  { id: 'c3', kind: 'body', type: 'chapter', title: 'Three', content: 'Tide and TIDE, [tide](https://tide.example) and a note[^1].\n\n[^1]: The tide again.' },
  { id: 'toc', kind: 'front', type: 'toc', title: 'Contents', content: 'tide in a generated page' },
];
const texts = (y: Y.Doc) => sectionKeys(y).map((k) => chapterText(y, k));

describe('replace over the book: as previewed; one Undo gives every chapter back byte for byte', () => {
  it('counts per chapter, never in a generated page', () => {
    const { ydoc } = importBook(book(SECS));
    const counts = countBook(ydoc, C.api.AUTO_TYPES, O('tide', { wholeWord: true }));
    expect(counts.map((x) => [x.section.title, x.n])).toEqual([['One', 2], ['Two', 0], ['Three', 4]]);
  });

  it('writes every ticked place, leaves the unticked, takes one History snapshot; Undo restores exactly and takes it back out', () => {
    const { ydoc } = importBook(book(SECS));
    stateFromBook(C, exportBook(ydoc));
    const before = texts(ydoc);
    const hist0 = ((getMeta(ydoc, 'history') as unknown[]) ?? []).length;
    const plan = planReplace(ydoc, C.api.AUTO_TYPES, O('tide', { wholeWord: true }), 'sea');
    expect(plan.chapters.map((c) => [c.title, c.places.length])).toEqual([['One', 2], ['Three', 4]]);
    const three = plan.chapters[1]!.places;
    expect(three.map((p) => `${p.found}|${p.before.slice(-4)}|${p.after.slice(0, 4)}`)).toEqual(['Tide|| and', 'TIDE|and |, ti', 'tide|DE, | and', 'tide|The | aga']);
    // untick "TIDE"
    const chosen = new Set(plan.chapters.flatMap((c) => c.places).filter((p) => p.found !== 'TIDE').map((p) => p.id));
    const rec = applyPlan(C, ydoc, plan, chosen, false);
    expect(texts(ydoc)).toEqual([
      'The sea came in. *The sea* turned.\n\nA tidal pool.',
      'No match here.',
      'sea and TIDE, [sea](https://tide.example) and a note[^1].\n\n[^1]: The sea again.',
      'tide in a generated page',
    ]);
    const hist = (getMeta(ydoc, 'history') as { auto?: string }[]) ?? [];
    expect(hist.length).toBe(hist0 + 1);
    expect(hist[0]!.auto).toBe('replace');
    const u = undoApplied(C, rec)!;
    expect(u).toEqual({ restored: 2, changedSince: [] });
    expect(texts(ydoc)).toEqual(before);
    expect(((getMeta(ydoc, 'history') as unknown[]) ?? []).length).toBe(hist0);
    expect(undoApplied(C, rec)).toBeNull(); // once
  });

  it('Undo leaves a chapter changed since as it is, names it, and keeps the snapshot', () => {
    const { ydoc } = importBook(book(SECS));
    stateFromBook(C, exportBook(ydoc));
    const plan = planReplace(ydoc, C.api.AUTO_TYPES, O('tide', { wholeWord: true }), 'sea');
    const rec = applyPlan(C, ydoc, plan, new Set(plan.chapters.flatMap((c) => c.places.map((p) => p.id))), false);
    const k3 = sectionKeys(ydoc)[2]!;
    writeChapterText(ydoc, k3, chapterText(ydoc, k3)! + ' More.');
    const u = undoApplied(C, rec)!;
    expect(u.changedSince).toEqual(['Three']);
    expect(chapterText(ydoc, sectionKeys(ydoc)[0]!)).toBe(SECS[0]!.content);
    expect(((getMeta(ydoc, 'history') as { auto?: string }[]) ?? [])[0]!.auto).toBe('replace');
  });

  it('refuses when a chapter changed after the list was made: nothing written', () => {
    const { ydoc } = importBook(book(SECS));
    stateFromBook(C, exportBook(ydoc));
    const plan = planReplace(ydoc, C.api.AUTO_TYPES, O('tide'), 'sea');
    const k1 = sectionKeys(ydoc)[0]!;
    writeChapterText(ydoc, k1, 'Changed. tide');
    const before = texts(ydoc);
    expect(() => applyPlan(C, ydoc, plan, new Set(plan.chapters.flatMap((c) => c.places.map((p) => p.id))), false)).toThrow(ReplaceError);
    expect(texts(ydoc)).toEqual(before);
  });

  it('a place whose change would alter the formatting is shown unticked and never written', () => {
    const { ydoc } = importBook(book([{ id: 'c1', kind: 'body', type: 'chapter', title: 'One', content: 'a **tide** and a tide' }]));
    stateFromBook(C, exportBook(ydoc));
    const plan = planReplace(ydoc, C.api.AUTO_TYPES, O('tide'), '');
    expect(plan.chapters[0]!.places.map((p) => [p.found, p.unsafe, p.on])).toEqual([['tide', true, false], ['tide', false, true]]);
    applyPlan(C, ydoc, plan, new Set(plan.chapters[0]!.places.map((p) => p.id)), false);
    expect(chapterText(ydoc, sectionKeys(ydoc)[0]!)).toBe('a **tide** and a ');
  });

  it('a section whose text has not arrived is named and makes the replace refuse', () => {
    const { ydoc } = importBook(book(SECS));
    const secs = searchable(ydoc, C.api.AUTO_TYPES);
    expect(secs.map((s) => s.title)).toEqual(['One', 'Two', 'Three']);
    const plan = { ...planReplace(ydoc, C.api.AUTO_TYPES, O('tide'), 'sea'), notArrived: ['Four'] };
    expect(() => applyPlan(C, ydoc, plan, new Set(['x']), false)).toThrow(ReplaceError);
  });
});

/* ---- the em-dash rules ---- */

const dash = (text: string, choice: DashChoice, custom = '') => {
  const r = readText(text)!;
  const { places, leftOut } = dashPlaces(r, choice, custom);
  return { leftOut, places: places.map((p) => [text.slice(p.start, p.end), p.to, p.note, p.on] as const), out: applyEdits(r, places.filter((p) => p.on)) };
};

describe('em dashes: every place, its replacement, and which are left unticked', () => {
  it('between words, closed or spaced: comma, en dash, em dash', () => {
    const t = 'word—word and word — word.';
    expect(dash(t, 'comma').out).toBe('word, word and word, word.');
    expect(dash(t, 'en').out).toBe('word – word and word – word.');
    expect(dash(t, 'em').out).toBe('word — word and word — word.');
    // a place already " — " is no change for the em dash
    expect(dash('a — b', 'em').places).toEqual([]);
    expect(dash('a — b', 'em').places).toEqual([[' — ', ' — ', null, true]]);
  });
  it('custom text replaces the dash and its spaces, exactly as typed', () => {
    expect(dash('word — word', 'custom', '; ').out).toBe('word; word');
    expect(dash('word—word', 'custom', ' ').out).toBe('word word');
  });
  it('an interruption before a closing quote: tight, and unticked', () => {
    expect(dash('"I was—" she said.', 'comma').places).toEqual([['—', ',', 'quote', false]]);
    expect(dash('“I was—” she said.', 'en').places).toEqual([['—', ' –', 'quote', false]]);
    expect(dash('(and so—) on', 'em').places).toEqual([['—', ' —', 'quote', false]]);
  });
  it('a dash that opens a line: not offered for the comma; unticked for a dash, its indent kept', () => {
    expect(dash('— Hello, he said.', 'comma')).toMatchObject({ leftOut: 1, places: [] });
    expect(dash('First line\n— Hello.', 'en').places).toEqual([['— ', '– ', 'lineStart', false]]);
    expect(dash('> —Author', 'em').places).toEqual([['—', '— ', 'lineStart', false]]);
  });
  it('a dash that ends a line or a paragraph: unticked, no space after', () => {
    expect(dash('He stopped—', 'en').places).toEqual([['—', ' –', 'lineEnd', false]]);
    expect(dash('He stopped — \nThen.', 'comma').places).toEqual([[' — ', ',', 'lineEnd', false]]);
  });
  it('double dashes, punctuation, an opening quote, numbers', () => {
    expect(dash('Mr. D—— came', 'en').places).toEqual([['—— ', ' – ', 'double', false]]); // the spaces around go with the dashes
    expect(dash('Wait!—he said', 'comma').places).toEqual([['—', ', ', 'punct', false]]);
    expect(dash('he said "—and then"', 'en').places[0]).toEqual(['—', '– ', 'open', false]);
    expect(dash('1914—1918', 'comma').places).toEqual([['—', ', ', 'digits', false]]);
    expect(dash('1914—1918', 'en').places).toEqual([['—', ' – ', null, true]]);
  });
  it('a dash next to formatting: unticked, and the space that is not its own is not doubled', () => {
    expect(dash('*word *—next', 'en').places).toEqual([['—', '– ', 'format', false]]);
  });
  it('never in the markup: a link’s address, a raw block', () => {
    expect(dash('[a](https://x.org/a—b) and ::\n\n::: log\nx—y\n:::', 'en').places).toEqual([]);
  });
  it('the book: the same preview, snapshot, write and Undo', () => {
    const { ydoc } = importBook(book([
      { id: 'c1', kind: 'body', type: 'chapter', title: 'One', content: 'Sea—sky. "Wait—"' },
      { id: 'c2', kind: 'body', type: 'chapter', title: 'Two', content: 'Land — sea.' },
    ]));
    stateFromBook(C, exportBook(ydoc));
    const before = texts(ydoc);
    const plan = planDashes(ydoc, C.api.AUTO_TYPES, 'comma', '');
    expect(plan.chapters.map((c) => c.places.map((p) => [p.found, p.to, p.on, p.note]))).toEqual([
      [['—', ', ', true, null], ['—', ',', false, 'quote']],
      [[' — ', ', ', true, null]],
    ]);
    const rec = applyPlan(C, ydoc, plan, new Set(plan.chapters.flatMap((c) => c.places.filter((p) => p.on).map((p) => p.id))), false);
    expect(texts(ydoc)).toEqual(['Sea, sky. "Wait—"', 'Land, sea.']);
    undoApplied(C, rec);
    expect(texts(ydoc)).toEqual(before);
  });
});

/* ---- Auto-Format's counts (src/editor/autoformatCount.ts) ---- */

describe('Auto-Format says what it changed: counts per kind, from a replay checked against 1.0’s own result', () => {
  const run = (text: string, language = 'en') => {
    stateFromBook(C, { meta: { title: 'x', language }, sections: [] });
    const want = autoFormatText(C.api, text);
    return { want, n: autoFormatCounts(C.api, text, want) };
  };
  it('a text with every kind: exact counts', () => {
    const { n } = run('He said "hi" -- then... It\'s 1914-1918.\n\n###\n\nNext  line  .\n[1]: A note.');
    expect(n).toEqual({ quotes: 3, dashes: 2, ellipses: 1, sceneBreaks: 1, noteLabels: 1, spacing: true });
  });
  it('each kind alone', () => {
    expect(run('"a" \'b\'').n).toEqual({ quotes: 4, dashes: 0, ellipses: 0, sceneBreaks: 0, noteLabels: 0, spacing: false });
    expect(run('a -- b --- c - d 3-4').n).toMatchObject({ dashes: 4, quotes: 0 });
    expect(run('wait... and....').n).toMatchObject({ ellipses: 2 });
    expect(run('a\n\n* * *\n\n***\n\n#\n\n---\n\nb').n).toMatchObject({ sceneBreaks: 2 }); // "* * *" is not one of 1.0's; "***" is no change
    expect(run('text\n\n[2]: two\n\n[^3]: three').n).toMatchObject({ noteLabels: 1 });
    expect(run('a  b').n).toEqual({ quotes: 0, dashes: 0, ellipses: 0, sceneBreaks: 0, noteLabels: 0, spacing: true });
    // a verse's tab indent: 1.0 sets it as four spaces, and that is spacing too
    const verse = run('::: verse\n\tindented line\nplain line\n:::');
    expect(verse.want).toBe('::: verse\n    indented line\nplain line\n:::');
    expect(verse.n).toEqual({ quotes: 0, dashes: 0, ellipses: 0, sceneBreaks: 0, noteLabels: 0, spacing: true });
  });
  it('a link’s address and a log are not counted, as 1.0 does not change them', () => {
    expect(run('[a](https://x.org/a--b...) and ::\n\n::: log\n"raw" -- kept...\n:::').n).toMatchObject({ quotes: 0, dashes: 0, ellipses: 0 });
  });
  it('the book’s language: French quotes (two characters each) count as one each', () => {
    const { want, n } = run('"Oui", dit-il.', 'fr');
    expect(want).toBe('« Oui », dit-il.');
    expect(n).toMatchObject({ quotes: 2 });
  });
  it('nothing to change: every count 0', () => {
    expect(run('Already “curly” — and… fine.').n).toEqual({ quotes: 0, dashes: 0, ellipses: 0, sceneBreaks: 0, noteLabels: 0, spacing: false });
  });
  it('every section of every real fixture book: the replay gives exactly 1.0’s text (so its counts stand)', () => {
    let n = 0;
    for (const f of fixtures('real')) {
      stateFromBook(C, structuredClone(f.book));
      for (const s of Array.isArray(f.book.sections) ? (f.book.sections as { content?: unknown }[]) : []) {
        if (typeof s.content !== 'string') continue;
        const text = s.content.replace(/\r\n?/g, '\n');
        expect(autoFormatCounts(C.api, text, autoFormatText(C.api, text)), f.name).not.toBeNull();
        n++;
      }
    }
    expect(n).toBeGreaterThan(100);
  });
  it('a result that is not 1.0’s gives no counts', () => {
    stateFromBook(C, { meta: { title: 'x', language: 'en' }, sections: [] });
    expect(autoFormatCounts(C.api, '"a"', 'something else')).toBeNull();
  });
});

describe('History knows the replace’s snapshot ("replace"): 1.0’s list, the book reader and the schema keep it', () => {
  it('normalizeHistory, readBook and the schema keep auto "replace"', () => {
    const entry = { id: 'h1', name: '', auto: 'replace', at: '2026-12-02T00:00:00.000Z', words: 3, doc: { sections: [] } };
    expect(C.api.normalizeHistory([entry]).map((h) => h.auto)).toEqual(['replace']);
    const res = readBook({ version: 1, meta: { title: 'x' }, sections: [{ id: 'a', kind: 'body', type: 'chapter', title: 'A', content: 'x' }], history: [entry] });
    expect(res.status).toBe('ok');
    expect((res as { book: BookV1 }).book.history?.map((h) => h.auto)).toEqual(['replace']);
  });
});
