import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error — a plain ES module of the renderer, no type declarations
import { assignNotes } from '../deploy/renderer/footnotes.mjs';
// @ts-expect-error — as above
import { patternsFor, scaleText } from '../deploy/renderer/typeset.mjs';
import { DEFAULTS, typesetOptions, type TypesetOptions } from '../src/typeset/config.js';
import { compilePatterns, Hyphenators, type Patterns } from '../src/typeset/hyphenate.js';
import { compose, composeSparing, fitLine, pairCost, type Break, type Paragraph } from '../src/typeset/lines.js';
import { pageNotes } from '../src/typeset/notes.js';
import { COST, paginate, type Item, type Paged } from '../src/typeset/pages.js';
import { PENALTY, TIER, foreignScript, joinedScript, longWordBreaks, prepare, wordBreaks, type Run } from '../src/typeset/text.js';

/* The typesetting engine's core (src/typeset): plain numbers in, plain numbers out, so no browser is needed. The two
   choosers — every line of a paragraph, every page of a section — are held to an exhaustive search on small cases:
   another way of finding the cheapest answer, which tries them all. */

/** A small seeded random source: the cases are the same on every run. */
function random(seed: number): (lo: number, hi: number) => number {
  let s = seed >>> 0;
  return (lo, hi) => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return lo + Math.floor((s / 2 ** 32) * (hi - lo + 1)); };
}
const hyphenatorFor = (tag: string) => new Hyphenators(patternsFor(`<p lang="${tag}">`) as Patterns).for(tag);
const near = (a: number, b: number, why: string) => assert.ok(Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b)), `${why}: ${a} against ${b}`);
const text = (t: string, more: Partial<Run> = {}): Run => ({ kind: 'text', text: t, style: 0, flexible: true, hyphenate: null, ...more });
/** Ten px a letter, four a space. */
const mono = (_: number, t: string): number => [...t].reduce((w, c) => w + (c === ' ' ? 4 : c === '\u00ad' ? 0 : 10), 0);

/* ------------------------------ lines ------------------------------ */

/** The cheapest setting for each number of lines, by trying every chain of breaks. */
function everyChain(p: Paragraph, o: TypesetOptions): Map<number, number> {
  const best = new Map<number, number>();
  const maxRun = o.hyphens.maxRun;
  const go = (i: number, lines: number, run: number, look: number, cost: number): void => {
    if (i === p.breaks.length - 1) { best.set(lines, Math.min(best.get(lines) ?? Infinity, cost)); return; }
    for (let j = i + 1; j < p.breaks.length; j++) {
      const b = p.breaks[j];
      const f = fitLine(p, o, p.breaks[i], b, p.widths[Math.min(lines, p.widths.length - 1)], lines === 0);
      if (f) go(j, lines + 1, b.hyphen || b.dash ? Math.min(run + 1, maxRun + 1) : 0, f.look, cost + f.cost + b.penalty ** 2 + pairCost(run, look, run > 0, b, f.look, maxRun));
      if (b.forced) return;
    }
  };
  go(0, 0, 0, 1, 0);
  return best;
}

test('line breaking: the cheapest setting for every number of lines is the one an exhaustive search finds', () => {
  const rnd = random(7);
  let compared = 0, divided = 0;
  for (let n = 0; n < 900; n++) {
    const words = Array.from({ length: rnd(3, 11) }, () => 'abcdefghijkl'.slice(0, rnd(1, 9)));
    const every = rnd(0, 2) ? 3 : 0; // a word divides after every third letter
    const hyphenate = every ? (w: string) => Array.from({ length: w.length }, (_, k) => k).filter((k) => k >= 2 && k % every === 0 && w.length - k >= 2) : null;
    const o = typesetOptions({ hyphens: { minWord: 4, maxRun: rnd(1, 2) } });
    const runs: Run[] = [text(words.join(' '), { hyphenate })];
    if (rnd(0, 5) === 0) runs.push({ kind: 'break', text: '', style: 0, flexible: true, hyphenate: null }, text('after the break ab'));
    const { breaks } = prepare(runs, o, mono);
    const full = rnd(90, 200);
    if (breaks.length > 17) continue; // too many chains to try
    const p: Paragraph = { breaks, widths: rnd(0, 1) ? [full] : [full - 30, full - 24, full], space: 4, em: 12, justify: rnd(0, 3) > 0 };
    const want = everyChain(p, o);
    if (!want.size) continue; // a word wider than the line: see its own test
    const got = compose(p, o, Infinity);
    const least = Math.min(...want.values());
    near(got.settings.get(got.best)!.cost, least, `case ${n}, best`);
    for (const [lines, s] of got.settings) if (s.lines.some((l) => l.over)) got.settings.delete(lines); // a last resort, never the best
    assert.deepEqual([...got.settings.keys()], [...want.keys()].sort((a, b) => a - b), `case ${n}: every number of lines that can be set is offered`);
    for (const [lines, s] of got.settings) {
      near(s.cost, want.get(lines)!, `case ${n}, ${lines} lines`);
      assert.equal(s.lines.length, lines);
      s.lines.forEach((l, k) => { assert.equal(l.from, k ? s.lines[k - 1].to : 0); if (l.hyphen) divided += 1; });
      assert.equal(s.lines[lines - 1].to, breaks.length - 1);
      compared += 1;
    }
  }
  assert.ok(compared > 600 && divided > 100, `the cases say something: ${compared} settings, ${divided} divided words`);
});

test('line breaking: a set line fills its room exactly, within what its spaces and letters may give', () => {
  const o = DEFAULTS;
  const words = 'the quick brown fox jumps over the lazy dog and then it goes home to sleep a while in the sun'.split(' ');
  const { breaks } = prepare([text(words.join(' '))], o, mono);
  const p: Paragraph = { breaks, widths: [300], space: 4, em: 12, justify: true };
  const c = compose(p, o);
  for (const [, s] of c.settings) for (const l of s.lines.slice(0, -1)) {
    const a = breaks[l.from], b = breaks[l.to];
    const set = l.scale * (b.end - a.next + (b.spacesEnd - a.spacesNext) * l.space + (b.lettersEnd - a.lettersNext) * l.letter);
    near(set, 300 + b.hangEnd + (l.from ? a.hangStart : 0), 'the line');
    assert.ok(Math.abs(l.letter) <= 0.005 * 12 + 1e-9, 'letters are never tracked by more than 0.005em');
    assert.ok(Math.abs(l.scale - 1) <= 0.02 + 1e-9, 'nor made wider or narrower by more than 2%');
    assert.ok(l.ratio >= o.wordSpace.min - 1e-6, 'no space is closed up past the least');
  }
});

test('line breaking: words never close up so far that a PDF reader no longer sees the space', () => {
  const o = typesetOptions({ wordSpace: { min: 0.6 }, hang: 0 });
  const at = (end: number, spaces: number, forced = false): Break => ({ end, next: end, spacesEnd: spaces, spacesNext: spaces, lettersEnd: 0, lettersNext: 0, penalty: 0, hyphen: false, forced, hangEnd: 0, hangStart: 0 });
  const p: Paragraph = { breaks: [], widths: [], space: 2.4, em: 12, justify: true }; // a fifth of an em, as EB Garamond's
  assert.ok(fitLine(p, o, at(0, 0), at(104, 10), 100, true), '0.167em between words');
  assert.equal(fitLine(p, o, at(0, 0), at(105, 10), 100, true), null, '0.158em, and copied words would run together');
});

test('line breaking: a language of long words, none divided, is set loose, never with words left alone on their lines', () => {
  const o = typesetOptions({ hyphens: { on: false } });
  const words = Array.from({ length: 60 }, (_, k) => 'abcdefghijklmnopqrstuvwxyz'.slice(0, 4 + ((k * 11) % 14)));
  const { breaks } = prepare([text(words.join(' '))], o, mono);
  const p: Paragraph = { breaks, widths: [200], space: 4, em: 12, justify: true, scalable: false };
  const c = compose(p, o);
  // a word stands alone only where the next one had no room beside it
  let at = 0;
  for (const l of c.settings.get(c.best)!.lines.slice(0, -1)) {
    if (l.to - l.from === 1) assert.ok(mono(0, words[at]) + 4 + mono(0, words[at + 1]) > 200 - 4 || mono(0, words[at - 1] ?? '') + 4 + mono(0, words[at]) > 200 - 4, words[at]);
    at += l.to - l.from;
  }
});

test('line breaking: where every line is loose, the loosest still counts', () => {
  // words nothing divides, in a narrow column (Tamil and Malayalam): with every line past the same mark the engine saw
  // no difference between six times the natural space and twenty
  const o = typesetOptions({ hyphens: { on: false } });
  let easy = 0;
  for (let seed = 1; seed <= 200; seed++) {
    const rnd = random(seed), words = Array.from({ length: 24 }, () => 'x'.repeat(rnd(3, 8)));
    const { breaks } = prepare([text(words.join(' '))], o, mono);
    const c = compose({ breaks, widths: [200], space: 4, em: 12, justify: true, scalable: false }, o);
    // how many times its natural space a line has; one word alone has none to give
    const loose = (from: number, to: number) => { const free = 200 - (breaks[to].end - breaks[from].next); return to - from > 1 ? 1 + free / (4 * (to - from - 1)) : 1e3 + free; };
    // the least the loosest line can be, by trying every way to divide the paragraph
    const least = new Array<number>(breaks.length).fill(Infinity);
    least[0] = 0;
    for (let k = 1; k < breaks.length; k++) for (let j = 0; j < k; j++) {
      if (breaks[k].end - breaks[j].next > 200) continue;
      least[k] = Math.min(least[k], Math.max(least[j], k === breaks.length - 1 ? 0 : loose(j, k)));
    }
    const got = Math.max(...c.settings.get(c.best)!.lines.slice(0, -1).map((l) => loose(l.from, l.to))), want = least[breaks.length - 1];
    if (want < 10) { easy += 1; assert.ok(got < 10, `seed ${seed}: a line of ${got.toFixed(1)} times its space where ${want.toFixed(1)} would do`); }
  }
  assert.ok(easy > 20, `${easy} paragraphs`);
});

test('line breaking: a word too long for any line stands alone, marked, and the rest is set around it', () => {
  const { breaks } = prepare([text('one two abcdefghijklmnopqrstuvwxyz three four')], DEFAULTS, mono);
  const c = compose({ breaks, widths: [120], space: 4, em: 12, justify: true }, DEFAULTS);
  const s = c.settings.get(c.best)!;
  assert.equal(s.lines.filter((l) => l.over).length, 1);
  assert.equal(s.lines[s.lines.length - 1].to, breaks.length - 1);
});

test('line breaking: no more hyphens in a row than asked, a word\'s own hyphen counted', () => {
  const every = (w: string) => [3, 6, 9].filter((k) => w.length - k >= 2);
  const { breaks } = prepare([text(Array.from({ length: 14 }, () => 'abcdefghijk').join(' ') + ' well-known off-hand far-fetched', { hyphenate: every })], DEFAULTS, mono);
  const c = compose({ breaks, widths: [170], space: 4, em: 12, justify: true }, DEFAULTS);
  let run = 0, most = 0;
  for (const l of c.settings.get(c.best)!.lines) { run = breaks[l.to].hyphen || breaks[l.to].dash ? run + 1 : 0; most = Math.max(most, run); }
  assert.ok(most > 0 && most <= 2, `${most} in a row`);
});

test('line breaking is deterministic: the same paragraph, the same lines', () => {
  const runs = [text('It is a truth universally acknowledged, that a single man in possession of a good fortune, must be in want of a wife.', { hyphenate: hyphenatorFor('en') })];
  const set = () => { const { breaks } = prepare(runs, DEFAULTS, mono); return JSON.stringify([...compose({ breaks, widths: [260, 280], space: 4, em: 12, justify: true }, DEFAULTS).settings]); };
  assert.equal(set(), set());
});

/* ------------------------------ a paragraph's text ------------------------------ */

test('where a word may break: dashes, compounds, soft hyphens, numbers and names', () => {
  const o = { ...DEFAULTS, hyphens: { ...DEFAULTS.hyphens, strained: false } };
  const h = hyphenatorFor('en')!;
  const at = (w: string, on = true, how = o) => wordBreaks(w, how, () => (on ? h : null)).map(([k, hyphen]) => w.slice(0, k) + (hyphen ? '-|' : '|') + w.slice(k));
  assert.deepEqual(at('yes—no'), ['yes—|no'], 'after a dash');
  assert.deepEqual(at('well-known'), ['well-|known'], 'a compound only at its hyphen');
  assert.deepEqual(at('Coo-ee-oh'), ['Coo-|ee-oh', 'Coo-ee-|oh']);
  assert.deepEqual(at('hy\u00adphenation'), ['hy\u00ad-|phenation'], 'soft hyphens are the writer\'s own choice: only there');
  assert.deepEqual(at('1914-18'), [], 'not in a number');
  assert.deepEqual(at('table'), h('table').map((k) => 'table'.slice(0, k) + '-|' + 'table'.slice(k)));
  assert.deepEqual(at('Rebecca'), [], 'a short name stays whole');
  assert.deepEqual(at('HYPHENATION'), [], 'all capitals stay whole');
  assert.deepEqual(at('hyphenation', false), [], 'where the stylesheet says no hyphens, none');
  assert.deepEqual(at('hyphenation'), ['hy-|phenation', 'hyphen-|ation']);
  // to save a line nothing else can: at a price, and never what no publisher would let stand
  const dear = (w: string) => wordBreaks(w, DEFAULTS, () => h).filter((x) => x[2] >= PENALTY.stub).map(([k, hyphen]) => w.slice(0, k) + (hyphen ? '-|' : '|') + w.slice(k));
  assert.deepEqual(dear('Rebecca'), ['Re-|becca'], 'a name of six letters or more');
  assert.deepEqual(dear('well-considered'), ['well-con-|sidered', 'well-consid-|ered'], 'a long part of a compound');
  assert.deepEqual(dear('however'), ['howev-|er'], 'an ending of two letters');
  for (const w of ['Athos', 'McDonald', 'HYPHENATION', 'well-known', 'only', '1914-18', 'hy\u00adphenation']) assert.deepEqual(dear(w), [], w);
});

test('a word too long for any line goes on in the next at its own places, with a hyphen, never fewer than three letters alone', () => {
  const at = (w: string, tag: string | null, most: number) => longWordBreaks(w, tag ? hyphenatorFor(tag) : null, DEFAULTS, (a, b) => b - a > most).map(([k, hyphen]) => w.slice(0, k) + (hyphen ? '-|' : '|') + w.slice(k));
  assert.deepEqual(at('Übertragungsgesetz', 'de', 14), ['Über-|tragungsgesetz', 'Übertra-|gungsgesetz', 'Übertragungs-|gesetz', 'Übertragungsge-|setz'], 'where the language divides it');
  assert.deepEqual(at('https://a.example.org/details', null, 14), ['https://|a.example.org/details', 'https://a|.example.org/details', 'https://a.example|.org/details', 'https://a.example.org/|details'], 'an address at its own signs, without a hyphen');
  const cry = at('Nooooooooo', 'en', 6);
  assert.deepEqual([cry[0], cry[cry.length - 1]], ['Noo-|ooooooo', 'Nooooooo-|oo'.replace('o-|oo', '-|ooo')], 'between any two letters when nothing else is left');
  assert.deepEqual(at('ab', 'en', 1), [], 'too short to divide');
  assert.deepEqual(at('ae\u0301e\u0301e\u0301e\u0301e\u0301', null, 4).map((x) => x.indexOf('|')).filter((k) => k % 2 === 1), [], 'never between a letter and its accent');
});

test('patterns are compiled once, however often the engine is asked with them', () => {
  const p = patternsFor('<p lang="en">') as Patterns;
  assert.equal(new Hyphenators(p).for('en'), new Hyphenators(p).for('en'));
});

test('no line asks more of its letters than they may give, however few of them may give at all', () => {
  const rnd = random(11);
  let few = 0;
  for (let n = 0; n < 4000; n++) {
    const words = Array.from({ length: rnd(2, 8) }, () => 'abcdefghij'.slice(0, rnd(1, 9)));
    // the first words in a look of their own (a lead-in in small capitals): letters that never give
    const cut = rnd(0, words.length), o = typesetOptions({});
    const runs = [text(words.slice(0, cut).join(' ') + ' ', { flexible: false }), text(words.slice(cut).join(' ') + ' and the rest')];
    const { breaks } = prepare(runs, o, mono);
    const to = Math.min(words.length, breaks.length - 1), b = breaks[to];
    const p: Paragraph = { breaks, widths: [b.end * (rnd(85, 160) / 100)], space: 4, em: 14, justify: true, scalable: rnd(0, 1) > 0 };
    const f = fitLine(p, o, breaks[0], b, p.widths[0], true);
    if (!f) continue;
    if (b.lettersEnd < b.spacesEnd) few += 1;
    assert.ok(Math.abs(f.letter) <= o.letterFlex * p.em + 1e-9 && Math.abs(f.scale - 1) <= o.glyphScale + 1e-9, `case ${n}: letters ${f.letter}, scale ${f.scale}`);
  }
  assert.ok(few > 100, `${few} lines with hardly a letter that gives`);
});

test('names are divided only for a line over 1.5 times its spaces, short names and stubs only for one over twice them', () => {
  const o = typesetOptions({}), brk = (end: number, more: Partial<Break> = {}): Break => ({ end, next: end, spacesEnd: 0, spacesNext: 0, lettersEnd: 0, lettersNext: 0, penalty: 0, hyphen: false, forced: false, hangEnd: 0, hangStart: 0, ...more });
  // four words of 40 with spaces of 4, then a word of 60 that may be divided after `piece`, then the end
  const line = (width: number, piece: number, penalty: number, tier: number) => {
    const breaks: Break[] = [brk(0)];
    for (let k = 1; k <= 4; k++) breaks.push(brk(k * 40 + (k - 1) * 4, { next: k * 44, spacesEnd: k - 1, spacesNext: k }));
    breaks.push(brk(176 + piece, { spacesEnd: 4, spacesNext: 4, penalty, tier, hyphen: true }));
    breaks.push(brk(236, { spacesEnd: 4, spacesNext: 4, forced: true }));
    const done = composeSparing({ breaks, widths: [width], space: 4, em: 12, justify: true }, o);
    return done.settings.get(done.best)!.lines[0].hyphen;
  };
  // unbroken, the first line is three spaces in width - 160
  assert.equal(line(176, 0.5, PENALTY.capital, 1), false, '1.33 times: the name stays whole');
  assert.equal(line(182, 6, PENALTY.capital, 1), true, '1.83 times: divided');
  assert.equal(line(182, 6, PENALTY.stub, 2), false, 'but not for two letters');
  assert.equal(line(196, 20, PENALTY.last, 2), true, 'three times: whatever helps');
});

test('a paragraph\'s breaks point at the character each line starts with, spaces collapsed as CSS collapses them', () => {
  const runs = [text('  one \n two'), text(' '), text('three '), { kind: 'break' as const, text: '', style: 0, flexible: true, hyphenate: null }, text('four')];
  const { breaks, at } = prepare(runs, DEFAULTS, mono);
  const all = runs.map((r) => (r.kind === 'text' ? r.text : '\n')).join('');
  assert.deepEqual(at.slice(1, -1).map((k) => all.slice(k, k + 3)), ['two', 'thr', 'fou']);
  assert.equal(breaks[breaks.length - 1].end, 30 + 4 + 30 + 4 + 50 + 40, 'one space between words, none beside the line break');
  assert.deepEqual(breaks.map((b) => b.forced), [false, false, false, true, true]);
});

test('letters with spacing of their own never flex, and an inline picture is one unbreakable piece', () => {
  const { breaks } = prepare([text('ab'), text('cd', { flexible: false }), { kind: 'box', text: '', width: 33, style: 0, flexible: false, hyphenate: null }], DEFAULTS, mono);
  assert.equal(breaks.length, 2);
  assert.equal(breaks[1].end, 73);
  assert.equal(breaks[1].lettersEnd, 2);
});

test('a code may break after its hyphen, only for a line over twice its spaces; what only looks like one never does', () => {
  const at = (w: string) => wordBreaks(w, DEFAULTS, () => null).map(([k, hyphen, penalty]) => [w.slice(0, k) + (hyphen ? '-|' : '|') + w.slice(k), penalty]);
  assert.deepEqual(at('VIE-04'), [], 'nothing tells it from USD-05');
  assert.deepEqual(at('(VIE-04-TLX),'), [['(VIE-|04-TLX),', PENALTY.last], ['(VIE-04-|TLX),', PENALTY.last]]);
  assert.deepEqual(at('VIE-04-TLX-191'), [['VIE-|04-TLX-191', PENALTY.last], ['VIE-04-|TLX-191', PENALTY.last], ['VIE-04-TLX-|191', PENALTY.last]]);
  assert.deepEqual(at('¿BRN-05-REF-17?'), [['¿BRN-|05-REF-17?', PENALTY.last], ['¿BRN-05-|REF-17?', PENALTY.last], ['¿BRN-05-REF-|17?', PENALTY.last]]);
  assert.equal(TIER(PENALTY.last), 2);
  assert.deepEqual(at('माता-पिता'), [['माता-|पिता', PENALTY.compound]], 'a letter with its vowel sign is a letter');
});

/** Dates, ranges, offsets, addresses, and the same in other digits: none may end a line at its hyphen. */
const NO_CODES = ['12-Nov-1962', '14-Oct-1962', '12-NOV-1962', 'NOV-1962', 'NOV-04', '04-NOV', 'NOV-04-1962', '12-DEZ-62', 'DEZ-04', 'MAI-04', '1962-NOV-04', '1914-18', '1914-18a', '1962-11-04',
  '10am-12pm', '10AM-12PM', '5kg-10kg', '5KG-10KG', '20-28px', '1990s-2000s', '1990S-2000S', '15th-16th', '15TH-16TH', 'A4-A6', 'AA4-AA6', 'B12-14', 'PP12-19', 'pp.12-19', 'Nr.12-15', 'XII-14', '10h-12h', '$10-$12', 'VOL-12-14',
  'UTC-05:00', 'UTC-05', 'GMT-05', 'GMT-05.', '(UTC-05)', 'EST-05', 'CET-01', 'UTC-05-VIE-04', 'USD-50', 'TEMP-196', 'COVID-19', '14-B', 'B-14', 'VIE-4', 'VIE-04',
  'COT-05', 'PET-05', 'USD-05', 'TEMP-05', 'LAT-05', 'MONDAY-04', 'LUNDI-04', 'EURO-08', 'XII-04', 'TEL-0431555', 'ISBN-0306406152', 'SALDO-EUR-50', 'TEMP-MIN-12', 'SUMMER-OF-69', 'IV-XII-62', 'FY-07-FY-08',
  'BAL-EUR-50', 'BAL-EUR-50-VIE-04', 'VOL-07-VOL-08', 'TLX-191-TLX-196', 'MON-12-NOV', 'MON-12-NOV-62', 'NOV-12-DEC-14', 'MON-12-FRI-16', 'DIE-12-DEZ', 'LUN-04-AVR', 'MAR-12-ENE', 'GIO-04-LUG', 'MONDAY-04-NOVEMBER', 'LUNDI-04-AOUT-62', 'III-12-VII-15', 'GMT-05-VIE-04', 'VIE-1914-BRN-1918', 'TEMP-05-RAIN-12',
  'john-99@example.org', 'JOHN-04@EXAMPLE.ORG', 'https://a.org/report-12.pdf', 'HTTPS://A.ORG/VIE-04', 'www.a.org/AB-04', 'WWW.VIE-04.ORG', 'id=12-ab', 'ID=VIE-04', 'VIE-04/BRN-05', 'vie-04', 'Vie-04',
  '१२-नवंबर-१९६२', '१४-अप्रैल', 'नवंबर-१९६२', '१०-१२', 'VIE-०४', 'UTC-०५', '௧௨-நவம்பர்-௧௯௬௨', '12-நவம்பர்-1962', 'நவம்பர்-1962', '۱۲-نومبر-۱۹۶۲', '12-نومبر-1962', 'نومبر-1962', 'VIE-۰۴', '٣٤-كتاب', 'ਪੰਜਾਬ-2024', '14-ਅਪ੍ਰੈਲ'];

test('a date, a range, an offset or an address never ends a line at its hyphen, in a paragraph of any language', () => {
  const around: Record<string, string> = {
    en: 'the ferry had left the harbour before anyone on the quay thought to ask', hi: 'घाट पर किसी के पूछने से पहले ही नाव बंदरगाह छोड़ चुकी थी और हवा',
    ta: 'கப்பல் துறைமுகத்தை விட்டுப் புறப்படுவதற்கு முன் யாரும் கேட்கவில்லை', ur: 'کشتی بندرگاہ سے نکل چکی تھی اس سے پہلے کہ گھاٹ پر کوئی پوچھتا',
  };
  const wrong: string[] = [];
  let codes = 0;
  for (const [lang, words] of Object.entries(around)) {
    const hyphenate = hyphenatorFor(lang), w = words.split(' ');
    const lines = (odd: string): Set<string> => {
      // the word at several places of the paragraph, in every narrow column: each line's end, where one falls inside it
      const ends = new Set<string>();
      for (const from of [1, 3, 6]) {
        const before = w.slice(0, from).join(' ') + ' ', t = before + odd + ' ' + words;
        const { breaks, at } = prepare([text(t, { hyphenate })], DEFAULTS, mono);
        // ("SALDO-|EUR-50" is a compound's break, between letters, and no concern of this rule)
        const cut = (k: number) => { const i = at[k] - before.length; return i > 0 && i < odd.length && /[-‐]/.test(odd[i - 1]) && !/[A-Z]-[A-Z]/.test(odd.slice(i - 2, i + 1)) ? odd.slice(0, i) + '|' + odd.slice(i) : ''; };
        breaks.forEach((_, k) => { if (k && k < breaks.length - 1 && cut(k)) ends.add('offered ' + cut(k)); });
        for (let width = 90; width <= 330; width += 12) {
          const c = composeSparing({ breaks, widths: [width], space: 4, em: 12, justify: true, scalable: false }, DEFAULTS);
          for (const l of c.settings.get(c.best)!.lines.slice(0, -1)) if (cut(l.to)) ends.add('set ' + cut(l.to));
        }
      }
      return ends;
    };
    for (const odd of NO_CODES) for (const e of lines(odd)) wrong.push(`${lang}: ${e}`);
    if ([...lines('VIE-04-TLX-191')].some((e) => e.startsWith('set '))) codes += 1;
  }
  assert.deepEqual(wrong, []);
  assert.equal(codes, 4, 'a code still does, where nothing else helps');
});

test('an Indic word keeps two written syllables on each side of a hyphen unless its line stands over 1.5 times its spaces', () => {
  // every place a pattern could give, so that what is held back is the engine's doing
  const cost = (w: string, k: number) => wordBreaks(w, DEFAULTS, () => () => [k]).map((x) => x[2])[0];
  // one syllable of three and four characters: क्षि, स्त्री; two of two: कम
  assert.equal(cost('क्षितिजावर', 4), PENALTY.akshara, 'one syllable, though four characters');
  assert.equal(cost('स्त्रीजीवन', 6), PENALTY.akshara, 'one syllable, though six');
  assert.equal(cost('महाराष्ट्र', 4), PENALTY.akshara, 'one syllable after it');
  assert.equal(cost('महाराष्ट्रात', 3), PENALTY.hyphen);
  assert.equal(cost('தமிழ்நாடு', 5), PENALTY.hyphen, 'a pulli joins no letters');
  assert.equal(cost('മലയാളത്തിൽ', 1), PENALTY.akshara);
  assert.equal(cost('extraordinary', 5), PENALTY.hyphen, 'and nothing changes elsewhere');
  assert.equal(TIER(PENALTY.akshara), 1);
});

test('a word written with vowel signs is handed over whole to be divided', () => {
  const asked: string[] = [];
  wordBreaks('“கலங்கரை,”', DEFAULTS, () => Object.assign((w: string) => { asked.push(w); return []; }));
  assert.deepEqual(asked, ['கலங்கரை']);
});

test('scripts the engine has no rules for are named; those with spaces between words are set', () => {
  assert.equal(foreignScript('Où est-il ? Ἀχιλλεύς, Наташа — 1914.'), null);
  assert.equal(foreignScript('he said שלום'), null);
  assert.equal(foreignScript('नमस्ते, வணக்கம், سلام'), null);
  assert.equal(foreignScript('ᱥᱟᱱᱛᱟᱲᱤ ᱯᱟᱹᱨᱥᱤ᱾'), null, 'Ol Chiki');
  assert.equal(foreignScript('ꯃꯩꯇꯩꯂꯣꯟ ꯂꯣꯟ꯫'), null, 'Meetei Mayek');
  assert.equal(joinedScript('ꯃꯩꯇꯩꯂꯣꯟ'), true, 'its vowel signs stand on their letters');
  assert.equal(joinedScript('ᱥᱟᱱᱛᱟᱲᱤ'), false, 'its letters stand free');
  assert.equal(foreignScript('สวัสดี'), 'Thai');
  assert.equal(foreignScript('今日'), 'Han');
});

/* ------------------------------ hyphenation ------------------------------ */

test('hyphenation: TeX\'s own answers, in American and British English', () => {
  const show = (tag: string, w: string) => { const at = hyphenatorFor(tag)!(w); return [...w].map((c, k) => (at.includes(k) ? '-' : '') + c).join(''); };
  // Liang's thesis and the TeXbook's appendix H
  assert.equal(show('en', 'hyphenation'), 'hy-phen-ation');
  assert.equal(show('en', 'algorithm'), 'al-go-rithm');
  assert.equal(show('en', 'associate'), 'as-so-ciate', 'from the exceptions');
  assert.equal(show('en-AU', 'hyphenation'), show('en-GB', 'hyphenation'));
  assert.equal(show('en-ZZ', 'algorithm'), 'al-go-rithm', 'an unlisted region falls back to its language');
  assert.equal(hyphenatorFor('cs'), null, 'no patterns, no guessing');
  assert.equal(hyphenatorFor('constructor'), null);
  assert.deepEqual(compilePatterns({ left: 1, right: 1, patterns: 'a1b', exceptions: '' })('İab'), [], 'a letter that grows in lower case shifts no break');
});

test('hyphenation: every language Beuk has patterns for divides its own words', () => {
  const words: Record<string, string> = {
    es: 'mur-cié-la-go de-sa-rro-llo ca-rre-te-ra', fr: 'bi-blio-thèque mon-tagne', de: 'Sil-ben-tren-nung Fens-ter Bi-blio-thek',
    it: 'bi-blio-te-ca ac-qua', pt: 'tra-ba-lho', nl: 'school-mees-ter ko-nink-rijk', pl: 'bi-blio-te-ka nie-pod-le-głość',
    sv: 'män-ni-ska ar-be-ta-re', da: 'men-ne-ske ar-bej-der', nb: 'bi-blio-tek at-ten-de', fi: 'suo-ma-lai-nen ta-los-sa',
    hu: 'könyv-tár ma-gyar-or-szág', tr: 'kü-tüp-ha-ne is-tan-bul', el: 'άν-θρω-πος θά-λασ-σα', ru: 'биб-лио-те-ка че-ло-век',
    uk: 'лю-ди-на дер-жа-ва', bg: 'чо-век дър-жа-ва', hr: 'čo-vjek lju-bav',
    // Serbian through the Croatian patterns: a letter Latin writes with two (љ, њ, џ) is never cut in half
    sr: 'чо-век књи-га љу-бав по-љу-бац',
  };
  for (const [tag, list] of Object.entries(words)) for (const w of list.split(' ')) {
    const bare = w.replace(/-/g, ''), at = hyphenatorFor(tag)!(bare);
    assert.equal([...bare].map((c, k) => (at.includes(k) ? '-' : '') + c).join(''), w, tag);
  }
  assert.equal(hyphenatorFor('de')!.capitals, true, 'German writes every noun with a capital: it is no name');
});

/* ------------------------------ settings ------------------------------ */

test('settings: what is out of range or not a setting at all is the default, and the defaults are the house rules', () => {
  assert.deepEqual(typesetOptions(undefined), DEFAULTS);
  assert.deepEqual(typesetOptions({ wordSpace: { min: 0.1, good: 'wide' }, letterFlex: 9, hang: -1, hyphens: { on: 'no', maxRun: 2.5 }, pages: { orphans: 0, maxShort: NaN }, evil: 1 }), DEFAULTS);
  assert.deepEqual(typesetOptions([1, 2]), DEFAULTS);
  assert.equal(typesetOptions({ hang: 0 }).hang, 0);
  assert.equal(DEFAULTS.pages.orphans, 3);
  assert.equal(DEFAULTS.pages.widows, 3);
});

/* ------------------------------ pages ------------------------------ */

const LH = 10;
const para = (lines: number[], costs: number[], more: Partial<Item> = {}): Item => ({
  before: 0, stretch: 0, shrink: 0, breakBefore: 'auto', head: 0, foot: 0, splitHead: 0, splitFoot: 0, lineHeight: LH, whole: false, orphans: 3, widows: 3,
  variants: lines.map((n, k) => ({ lines: n, cost: costs[k] })), ...more,
});
const box = (height: number, more: Partial<Item> = {}): Item => ({ ...para([1], [0]), whole: true, lineHeight: height, orphans: 1, widows: 1, ...more });
const EPS = 0.35;

/** The cheapest way to divide a section into pages, by trying every page end with every setting of every paragraph.
 *  Pages that cannot be filled are not tried: where the only answers have one, this finds none. */
function everyPaging(items: Item[], height: number, verso: boolean, o: TypesetOptions): number {
  const full = Math.floor((height + EPS) / LH) * LH;
  const cheapest = items.map((it) => Math.min(...it.variants.map((v) => v.cost)));
  const memo = new Map<string, number>();
  const from = (item: number, line: number, v: number, left: boolean, short: number, firstPage: boolean): number => {
    const key = [item, line, v, left, short, firstPage].join();
    const had = memo.get(key);
    if (had !== undefined) return had;
    let best = Infinity;
    const end = (kind: 'auto' | 'avoid' | 'page' | 'end', next: [number, number, number], d: number, stretch: number, shrink: number, cost: number) => {
      if (kind === 'avoid' || d - shrink > height + EPS) return;
      const give = (need: number) => (Math.abs(need) <= EPS ? 0 : COST.give * (need / (need > 0 ? stretch : shrink)) ** 2);
      if (kind === 'end' || kind === 'page') {
        let c = cost + give(Math.min(0, height - d));
        if (kind === 'end' && d / LH < o.pages.minLastPage && !firstPage) c += COST.lastPage * Math.ceil(o.pages.minLastPage - d / LH) ** 2;
        best = Math.min(best, c + (kind === 'end' ? 0 : from(...next, !left, -1, false)));
        return;
      }
      for (let s = 0; s <= o.pages.maxShort; s++) {
        const need = full - s * LH - d;
        if (Math.abs(need) > EPS && (need > stretch + EPS || need < -shrink - EPS)) continue;
        const c = cost + give(need) + (s ? COST.short * s ** 2.7 : 0) + (!left && short >= 0 ? COST.uneven * Math.abs(short - s) : 0);
        best = Math.min(best, c + from(...next, !left, left ? s : -1, false));
      }
    };
    // `since`: the lines since the last one that reads as a title (a block counts for two)
    const walk = (j: number, h: number, stretch: number, shrink: number, cost: number, since: number): void => {
      if (j === items.length) { end('end', [j, 0, -1], h, stretch, shrink, cost); return; }
      const it = items[j], start = j === item, at = start ? line : 0;
      if (!start) { end(it.breakBefore, [j, 0, -1], h + it.foot, stretch, shrink, cost + (since < 2 && it.breakBefore === 'auto' ? COST.title : 0)); if (it.breakBefore === 'page') return; }
      if (at) h += it.splitHead;
      else if (!start || it.sink) { h += it.before + (start ? it.head : 0); stretch += it.stretch; shrink += it.shrink; } else h += it.head;
      it.variants.forEach((va, k) => {
        if (at && k !== v) return;
        const own = at ? 0 : va.cost - cheapest[j];
        if (!it.whole) for (let l = at + 1; l < va.lines; l++) {
          if (l < o.pages.last || va.lines - l < o.pages.last) continue;
          const few = (l < it.orphans ? COST.few : 0) + (va.lines - l < it.widows ? COST.few : 0);
          const hyphen = va.hyphens?.[l - 1] ? (left ? COST.hyphenFoot : COST.turn) : 0;
          end('auto', [j, l, k], h + (l - at) * it.lineHeight + it.splitFoot, stretch, shrink, cost + own + few + hyphen);
        }
        const usual = it.variants.find((x) => x.cost === cheapest[j])!.lines;
        walk(j + 1, h + (va.lines - at) * it.lineHeight, stretch, shrink, cost + own, it.leads && !at ? 0 : since + (it.whole && it.lineHeight > 1.5 * LH ? 2 : usual));
      });
    };
    walk(item, 0, 0, 0, 0, 2);
    memo.set(key, best);
    return best;
  };
  return from(0, 0, -1, verso, -1, true);
}

/** Every page of a paging holds what it should: the items in order, none lost, each within the page. */
function holds(items: Item[], paged: Paged, height: number, why: string): void {
  let last = [0, 0];
  paged.pages.forEach((p, k) => {
    assert.ok(k === 0 ? p.item === 0 && p.line === 0 : p.item > last[0] || (p.item === last[0] && p.line > last[1]), why + ': the pages go on');
    assert.ok(p.depth <= height + EPS + 1e-6, `${why}: page ${k + 1} is ${p.depth} deep in ${height}`);
    if (p.line) assert.ok(!items[p.item].whole && p.line < items[p.item].variants[paged.chosen[p.item]].lines, why + ': a page starts on a line there is');
    for (const g of p.give) assert.ok(g.by <= items[g.item].stretch + EPS && -g.by <= items[g.item].shrink + EPS, why + ': no space gives more than it may');
    last = [p.item, p.line];
  });
}

test('page breaking: the cheapest paging of a section is the one an exhaustive search finds', () => {
  const rnd = random(11);
  let exact = 0, found = 0;
  for (let n = 0; n < 500; n++) {
    const items: Item[] = [];
    if (rnd(0, 1)) items.push(box(rnd(15, 45), { sink: true, before: 12, stretch: rnd(0, 9) }));
    const count = rnd(2, 6);
    for (let k = 0; k < count; k++) {
      const what = rnd(0, 7);
      if (what === 0) items.push(box(rnd(8, 40), { before: 10, stretch: 6, shrink: 3, breakBefore: rnd(0, 2) ? 'auto' : 'avoid' }));
      else {
        const lines = rnd(1, 7), more = rnd(0, 2);
        const lengths = more === 0 || lines < 2 ? [lines] : more === 1 ? [lines, lines + 1] : [Math.max(1, lines - 1), lines, lines + 1];
        items.push(para(lengths, lengths.map((l) => (l === lines ? 100 : rnd(1, 40) * 1e4)), {
          before: what === 1 ? 10 : 0, stretch: what === 1 ? 6 : 0, shrink: what === 1 ? 2 : 0, breakBefore: rnd(0, 14) === 0 ? 'page' : 'auto',
        }));
        for (const v of items[items.length - 1].variants) v.hyphens = Array.from({ length: v.lines }, () => rnd(0, 4) === 0);
      }
    }
    items[0].breakBefore = 'auto';
    if (n % 2) for (const it of items) if (!it.whole && it.variants[0].lines === 1) it.leads = true;
    const height = rnd(6, 11) * LH + 3, verso = rnd(0, 1) === 1;
    const got = paginate(items, { height, pitch: LH, verso }, DEFAULTS);
    const want = everyPaging(items, height, verso, DEFAULTS);
    if (!got) { assert.equal(want, Infinity, `case ${n}`); continue; }
    holds(items, got, height, `case ${n}`);
    if (want === Infinity) continue;
    found += 1;
    // the engine may also leave a page that cannot be filled; from this cost up, one of those can be the cheaper answer
    if (want < 0.04 * COST.loose) { near(got.cost, want, `case ${n}`); exact += 1; } else assert.ok(got.cost <= want * (1 + 1e-9), `case ${n}`);
  }
  assert.ok(exact > 150 && found > exact, `the cases say something: ${exact} the same, of ${found}`);
});

const long = (n: number) => Array.from({ length: n }, (_, k) => para([4 + (k % 5), 5 + (k % 5)], [100, 9e4]));

test('page breaking: a long chapter comes out with facing pages level, no stray lines, and a last page with something on it', () => {
  const items = [box(60, { sink: true, before: 30, stretch: 20 }), ...long(120)];
  for (const verso of [false, true]) {
    const paged = paginate(items, { height: 303, pitch: LH, verso }, DEFAULTS)!;
    holds(items, paged, 303, 'chapter');
    paged.pages.forEach((p, k) => {
      const left = (k % 2 === 1) !== verso, right = paged.pages[k + 1];
      if (left && right && !right.open) assert.equal(p.short, right.short, `pages ${k + 1} and ${k + 2} end level`);
      if (p.line) {
        const lines = items[p.item].variants[paged.chosen[p.item]].lines;
        assert.ok(p.line >= 2 && lines - p.line >= 2, 'never a line alone');
      }
    });
    assert.ok(paged.pages[paged.pages.length - 1].depth >= 5 * LH, 'the last page holds five lines or more');
  }
});

test('page breaking: a line that reads as a title keeps two lines of what follows, but never for a hole or a badly set line', () => {
  const at = (leads: boolean, more: number[], cost: number[]) => {
    const items = [para(more, cost), para([1], [0]), para([12], [0]), para([20], [0])];
    items[1].leads = leads;
    return paginate(items, { height: 10 * LH + 3, pitch: LH, verso: false }, DEFAULTS)!.pages[1];
  };
  // nine lines and a title fill the page of ten: the title goes over, whether by the longer setting or a page a line short
  assert.deepEqual([at(false, [9], [0]).item, at(false, [9], [0]).line], [2, 0], 'an ordinary line stays');
  for (const [lines, cost] of [[[9, 10], [100, 5e3]], [[9], [0]]]) assert.deepEqual([at(true, lines, cost).item, at(true, lines, cost).line], [1, 0], 'a title goes with its text');
  assert.ok(COST.title < Math.min(COST.few, COST.uneven, 0.2 * COST.loose), 'what it may never cost');
});

test('page breaking: a tall block that does not fit moves on, and the hole it leaves costs no paragraph its setting', () => {
  const items = [para([8, 9], [100, 1e6]), box(260, { before: 10 }), para([20], [0])];
  const paged = paginate(items, { height: 303, pitch: LH, verso: false }, DEFAULTS)!;
  assert.deepEqual(paged.pages.map((p) => [p.item, p.line]).slice(0, 2), [[0, 0], [1, 0]]);
  assert.equal(paged.chosen[0], 0, 'not stretched by a line to hide a hole of twenty');
});

test('page breaking: before a page that cannot be filled, a short paragraph gives two lines rather than move whole and deepen the hole', () => {
  // five lines and four, then an ornament, which neither opens a page nor leaves what follows it
  const items = [para([5], [0]), para([4], [0]), box(LH, { breakBefore: 'avoid' }), box(4 * LH, { breakBefore: 'avoid' }), para([20], [0])];
  const paged = paginate(items, { height: 10 * LH + 3, pitch: LH, verso: false }, DEFAULTS)!;
  assert.deepEqual([paged.pages[1].item, paged.pages[1].line], [1, 2], 'two stay, two go over');
  near(paged.pages[0].short, 3, 'and the hole is three lines, not five');
  // a hole of twelve lines takes three of a paragraph whose last line calls a note of half a page
  const calls = [para([5], [0]), para([1], [0]), para([5], [0])];
  calls[2].variants[0].notes = [0, 0, 0, 0, 1];
  const noted = paginate([...calls, para([30], [0])], { height: 18 * LH + 3, pitch: LH, verso: false, notes: { heights: [9 * LH], line: LH, sep: LH, cap: 9 * LH } }, DEFAULTS)!;
  assert.deepEqual([noted.pages[1].item, noted.pages[1].line], [2, 3], 'three lines stay, though the note goes over');
  assert.ok(COST.deep > COST.few, 'what a line of depth costs, and two lines alone');
});

test('page breaking: what gives shares the need and the page comes out exactly full', () => {
  const items = [para([10], [0]), box(12, { before: 9, stretch: 8, shrink: 3 }), para([30], [0], { before: 9, stretch: 8, shrink: 3 })];
  const paged = paginate(items, { height: 203, pitch: LH, verso: false }, DEFAULTS)!;
  assert.equal(paged.pages[0].short, 0);
  near(paged.pages[0].depth, 200, 'the page');
});

test('notes: the page breaker shares a page\'s foot exactly as the renderer\'s own footnote pass does', () => {
  const rnd = random(23);
  for (let n = 0; n < 500; n++) {
    const line = 10, count = rnd(1, 7), pages = rnd(1, 4);
    const heights = Array.from({ length: count }, () => (rnd(0, 6) ? rnd(1, 9) * line : rnd(1, 90)));
    const own = new Map<number, number[]>();
    let page = 0;
    for (let k = 0; k < count; k++) { page = Math.min(pages - 1, page + rnd(0, 1)); own.set(page, (own.get(page) ?? []).concat([k])); }
    const cfg = { cap: 0.5, contentH: rnd(8, 24) * 10, sep: 10, noteLine: line };
    const want = assignNotes(own, heights.map((h) => ({ h })), cfg, pages) as Array<{ frags: unknown[]; area: number; displaced: boolean; continued: boolean }>;
    let carry: Array<{ note: number; from: number }> = [];
    want.forEach((w, p) => {
      const g = pageNotes(carry, own.get(p) ?? [], { heights, line, sep: cfg.sep, cap: cfg.cap * cfg.contentH });
      assert.deepEqual({ frags: g.frags, area: g.area, displaced: g.displaced, continued: g.continued }, w, `case ${n}, page ${p + 1}`);
      carry = g.carry;
    });
    // no note begins before an earlier one, nor stands above one at a foot; and all of each is there, once
    const seen = want.flatMap((w) => w.frags as Array<{ note: number; from: number; to: number }>);
    const begun = seen.filter((f) => f.from === 0).map((f) => f.note);
    assert.deepEqual(begun, begun.slice().sort((a, b) => a - b), `case ${n}: begun in order`);
    for (const w of want) { const at = (w.frags as Array<{ note: number }>).map((f) => f.note); assert.deepEqual(at, at.slice().sort((a, b) => a - b), `case ${n}: in order at the foot`); }
    if (heights.every((h) => h % line === 0)) for (let k = 0; k < count; k++) assert.equal(seen.filter((f) => f.note === k).reduce((s, f) => s + f.to - f.from, 0), heights[k] / line, `case ${n}: all of note ${k}`);
  }
});

test('notes: one that waits to begin comes before the next page\'s own, however long the text running on above it', () => {
  const r = { heights: [200, 40, 60, 20], line: 10, sep: 10, cap: 100 }; // nine lines a page
  const at = (carry: Array<{ note: number; from: number }>, own: number[]) => { const g = pageNotes(carry, own, r); return [g.frags.map((f) => [f.note, f.from, f.to]), g.carry.map((c) => [c.note, c.from])]; };
  // each begins on this page, in order, and the long one goes on above them
  assert.deepEqual(at([{ note: 0, from: 7 }, { note: 1, from: 0 }], [2]), [[[0, 7, 9], [1, 0, 2], [2, 0, 5]], [[0, 9], [1, 2], [2, 5]]]);
  // four lines a page: with no room for one of them, those after it wait
  r.cap = 50;
  assert.deepEqual(at([{ note: 0, from: 7 }, { note: 1, from: 0 }, { note: 2, from: 0 }], [3]), [[[0, 7, 9], [1, 0, 2]], [[0, 9], [1, 2], [2, 0], [3, 0]]]);
});

test('page breaking: a note stands on its reference\'s page, and the text above makes room for it', () => {
  const items = [para([20], [0])];
  items[0].variants[0].notes = Array.from({ length: 20 }, (_, k) => (k === 6 ? 1 : 0));
  const paged = paginate(items, { height: 103, pitch: LH, verso: false, notes: { heights: [20], line: 10, sep: 10, cap: 51 } }, DEFAULTS)!;
  const p = paged.pages[0];
  assert.ok(p.notes && !p.notes.displaced && p.notes.frags.length === 1);
  assert.ok(p.depth + p.notes.area <= 103 + EPS && paged.pages[1].line >= 7);
});

test('page breaking: what stands beside an item (a drop cap\'s box, a note in the margin) ends on the item\'s page', () => {
  let seed = 7, held = 0;
  const rnd = (a: number, b: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return a + ((seed >> 9) % (b - a + 1)); };
  for (let n = 0; n < 1500; n++) {
    const height = rnd(9, 16) * LH + rnd(0, 9);
    const items = Array.from({ length: rnd(3, 9) }, () => {
      const l = rnd(2, 9), space = rnd(0, 2) * 4;
      return rnd(0, 3) ? para([l, l + 1], [0, rnd(1, 9) * 1e4], { before: space, stretch: space, shrink: space / 2, ...(rnd(0, 2) ? {} : { beside: rnd(1, 8) * LH + rnd(0, 9) }) })
        : box(rnd(8, 60), { before: space, stretch: space, shrink: space / 2 });
    });
    const paged = paginate(items, { height, pitch: LH, verso: false }, DEFAULTS);
    if (!paged) continue;
    paged.pages.forEach((p, k) => {
      const next = paged.pages[k + 1] ?? { item: items.length, line: 0 };
      let y = 0;
      for (let i = p.item; i < items.length && (i < next.item || (i === next.item && next.line)); i++) {
        const it = items[i], first = i === p.item, from = first ? p.line : 0;
        y += (first ? 0 : it.before) + p.give.reduce((a, g) => a + (g.item === i ? g.by : 0), 0);
        if (it.beside && !from) { held += 1; assert.ok(y + it.beside <= height + EPS, `case ${n}, page ${k + 1}: ${y} + ${it.beside} of ${height}`); }
        y += ((i === next.item ? next.line : it.variants[paged.chosen[i]].lines) - from) * it.lineHeight;
      }
    });
  }
  assert.ok(held > 1000, `${held} seen`);
});

test('letter width: a line\'s stand-in spacing becomes the true width of its letters, and it still fills its room', () => {
  // a page 100px high with its column at 10px: one line of two runs (the second a ligature, as Chromium marks it), five
  // letters 20px apart with 0.4px of stand-in each, then a line that is not to be touched
  const page = (y: number) => ['BT', '/F1 10 Tf', `1 0 0 -1 10 ${y} Tm`, '<0001> Tj', '20.4 0 Td <0002> Tj', '20.4 0 Td <0003> Tj', 'ET',
    'BT', '/F2 10 Tf', `1 0 0 -1 71.2 ${y} Tm`, '/Span<</ActualText (fi) >> BDC', '<0004> Tj', 'EMC', '20.4 0 Td <0005> Tj', 'ET'];
  const ops = ['.75 0 0 -.75 0 75 cm', 'q', ...page(20), ...page(40), 'Q'].join('\n');
  const r = scaleText(ops, [{ x: 10, top: 10, bottom: 25, room: 102, by: 0.4 }]);
  assert.equal(r.done, 1);
  const out = r.ops.split('\n');
  assert.equal(out.slice(2 + 15).join('\n'), [...page(40), 'Q'].join('\n'), 'the other line is as it was');
  assert.equal(out.length, ops.split('\n').length, 'nothing is added or lost');
  assert.deepEqual(out.filter((l) => / Td /.test(l)).slice(0, 3), ['20 0 Td <0002> Tj', '20 0 Td <0003> Tj', '20 0 Td <0005> Tj']);
  const tm = out.filter((l) => / Tm$/.test(l)).slice(0, 2).map((l) => l.split(' ').map(Number));
  near(tm[0][0], 1.02, 'the letters are 2% wider');
  near(tm[0][4], 10, 'the line starts where it did');
  near(tm[1][4], 10 + 60 * 1.02, 'the second run follows on');
  // what it cannot read, and widths past the limit, it leaves alone
  assert.equal(scaleText(ops, [{ x: 10, top: 10, bottom: 25, room: 102, by: 1 }]).ops, ops);
  assert.equal(scaleText(ops.replace('<0005> Tj', '<0005> TJ'), [{ x: 10, top: 10, bottom: 25, room: 102, by: 0.4 }]).done, 0);
});
