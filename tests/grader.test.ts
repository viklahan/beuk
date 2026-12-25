import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { beginText, endText, PDFDocument, setCharacterSpacing, setCharacterSqueeze, setFontAndSize, setTextMatrix, showText, StandardFonts } from 'pdf-lib';
import { gradeBook, letterFor, measureBook, pageRows, type Box, type Glyph, type Graded, type Measured, type PageGlyphs } from '../src/grader/index.js';

/* The typesetting grader's core (src/grader/), on pages built letter by letter so every answer is known beforehand. The
 * checks against real books by other makers are written down in docs/typeset-grader.md; those files are not in the repo. */

const SIZE = 10, LEAD = 14, WIDE = 300, SPACE = 0.25, TOP = 60, DEEP = 36;
const ABC = 'etaoinshrdlucmfwypvbgk';

/** A line to print. `r`: its word spaces as times the natural one (default 1). `end`: a last line of so many letters.
 *  `track`: ems put between its letters. `sx`: its letters' width, times what the font has. `lens`: its words' lengths. */
interface L { track?: number; sx?: number; lens?: number[]; r?: number; end?: number; indent?: boolean; x?: number; dash?: boolean; size?: number; gapAbove?: number; stop?: string }

/** Prints a line: a justified one fills the measure exactly, with word spaces of exactly `r` times the natural one. */
function print(l: L, y: number, x0: number, seed: number, wide = WIDE): Glyph[] {
  const size = l.size ?? SIZE, out: Glyph[] = [];
  const from = x0 + (l.indent ? 15 : 0) + (l.x ?? 0);
  const lens = [5, 4, 6, 3, 7, 5, 8, 2, 5, 5].map((_, i, a) => a[(i * 3 + seed * 7) % 10]! + ((seed + i) % 3 === 0 ? 1 : 0));
  let words = l.lens ?? lens;
  if (l.end) { words = []; for (let left = l.end; left > 0; left -= 5) words.push(Math.min(5, left)); }
  const letters = words.reduce((a, b) => a + b, 0), gap = SPACE * size * (l.r ?? 1);
  const adv = l.end ? 0.48 * size : (wide - (l.indent ? 15 : 0) - (l.x ?? 0) - gap * (words.length - 1)) / letters;
  let x = from, k = seed * 5;
  words.forEach((n, i) => {
    if (i) { out.push({ c: ' ', x, y, w: SPACE * size, size, font: 0 }); x += gap; }
    for (let j = 0; j < n; j++) {
      const last = i === words.length - 1 && j === n - 1;
      const c = last && l.dash ? '-' : last && (l.end || l.stop) ? (l.stop ?? '.') : ABC[(k = (k * 7 + 3 + i + j) % 97) % ABC.length]!;
      out.push({ c, x, y, w: adv - (l.track ?? 0) * size, size, font: 0, ...(l.sx ? { sx: l.sx } : {}) });
      x += adv;
    }
  });
  return out;
}

/** Paragraphs of six lines: an indented first line, four more, a last line of 25 letters. */
const para = (o: L = {}): L[] => [{ indent: true, ...o }, { ...o }, { ...o }, { ...o }, { ...o }, { end: 25 }];
const flow = (n: number, o: L = {}): L[] => Array.from({ length: n }, () => para(o)).flat();

interface Opt { recto?: number; verso?: number; wide?: number; width?: number; head?: boolean }
function sheet(lines: L[], n: number, o: Opt = {}): PageGlyphs {
  const odd = n % 2 === 1, x0 = odd ? o.recto ?? 72 : o.verso ?? 60;
  const glyphs: Glyph[] = [];
  let y = TOP;
  lines.forEach((l, i) => { y += (i ? LEAD : 0) + (l.gapAbove ?? 0); glyphs.push(...print(l, y, x0, n * 41 + i, o.wide)); });
  if (o.head !== false) {
    [...String(n)].forEach((c, i) => glyphs.push({ c, x: 210 + 5 * i, y: 610, w: 5, size: 9, font: 0 }));
    glyphs.push(...print({ end: 20, size: 8 }, 30, 150, 3));
  }
  return { width: o.width ?? 432, height: 648, glyphs, pictures: [], hidden: 0 };
}
/** Cuts a flow of lines into pages of `deep` lines. */
function book(lines: L[], deep: number | ((n: number) => number) = DEEP, o: Opt = {}): PageGlyphs[] {
  const out: PageGlyphs[] = [];
  for (let i = 0, n = 1; i < lines.length; n++) { const d = typeof deep === 'number' ? deep : deep(n); out.push(sheet(lines.slice(i, i + d), n, o)); i += d; }
  return out;
}
const grade = (pages: PageGlyphs[], space: number | null = SPACE): Measured => measureBook({ pages: pages.map(pageRows), fonts: [{ name: 'Test-Roman', space }] });
function good(m: Measured) { assert.ok(m.ok, m.ok ? '' : `${m.reason}: ${m.detail}`); return m; }

test('grader: word spaces are measured against the natural space, line by line', () => {
  const lines = flow(60);
  // ten lines set loose by a known amount; every other line is natural
  const at = [1.4, 1.4, 1.6, 1.6, 1.6, 1.9, 2.2, 2.2, 2.5, 3.1];
  at.forEach((r, i) => { lines[6 * (3 + 4 * i) + 2]!.r = r; });
  const { measures: m, faults } = good(grade(book(lines)));
  assert.equal(m.setting, 'justified');
  assert.equal(m.space.em, SPACE);
  assert.equal(m.body.leading, LEAD);
  assert.equal(m.words.lines, 300, 'five full lines in each of 60 paragraphs; last lines are not justified');
  assert.deepEqual([m.words.over133.count, m.words.over150.count, m.words.over200.count], [10, 8, 4]);
  assert.ok(Math.abs(m.words.worst - 3.1) < 0.01, `worst ${m.words.worst}`);
  const loose = faults.filter((f) => f.kind === 'loose');
  assert.equal(loose.length, 8);
  const worst = loose.reduce((a, b) => (b.value > a.value ? b : a));
  assert.equal(worst.pdfPage, Math.floor((6 * 39 + 2) / DEEP) + 1, 'the fault is on the page the line was printed on');
});

test('grader: without a space in the font, the natural space is read from last lines', () => {
  const lines = flow(60, { r: 1.6 });
  const pages = book(lines).map((p) => ({ ...p, glyphs: p.glyphs.filter((g) => g.c !== ' ') })); // as TeX writes it
  const { measures: m } = good(grade(pages, null));
  assert.equal(m.space.from, 'last lines');
  assert.ok(Math.abs(m.space.em - SPACE) < 0.002, `space ${m.space.em}`);
  assert.equal(m.words.over150.share, 1);
});

test('grader: letterspacing is not mistaken for word space', () => {
  const pages = book(flow(60)).map((p) => ({ ...p, glyphs: p.glyphs.map((g) => ({ ...g, w: g.c === ' ' ? g.w : g.w - 0.2 })) }));
  const { measures: m } = good(grade(pages));
  assert.ok(Math.abs(m.words.median - 1) < 0.05, `median ${m.words.median}`);
});

/** 60 paragraphs; the lines numbered `at`, of the 300 justified ones, printed with `o`. */
const fitted = (at: (i: number) => boolean, o: L): L[] => { let i = 0; return flow(60).map((l) => (l.end ? l : at(i++) ? { ...l, ...o } : l)); };

test('grader: letters opened, squeezed or stretched to fill a line are measured, line by line', () => {
  const lines = flow(60);
  // one line in each of ten paragraphs, all with natural word spaces
  const did: L[] = [{ track: 0.004 }, { track: -0.005 }, { track: 0.008 }, { track: 0.012 }, { track: -0.02 }, { track: 0.03 }, { sx: 1.02 }, { sx: 0.98 }, { sx: 1.05 }, { sx: 0.965 }];
  did.forEach((d, i) => Object.assign(lines[6 * (3 + 4 * i) + 2]!, d));
  const { measures: m, faults } = good(grade(book(lines)));
  const f = m.letters;
  assert.deepEqual([f.tracked.count, f.tracked10.count, f.scaled.count, f.scaled3.count], [4, 3, 2, 2]);
  assert.equal(f.tracked.of, 300);
  assert.deepEqual([f.opened, f.squeezed, f.widest, f.narrowest], [0.03, -0.02, 0.05, -0.035]);
  assert.equal(m.words.over133.count, 0, 'none of it is taken for word space');
  const marked = faults.filter((x) => x.kind === 'letters');
  assert.equal(marked.length, 5);
  assert.equal(f.marked.count, 5);
  assert.deepEqual(marked.map((x) => x.fit!.track || x.fit!.scale), [0.012, -0.02, 0.03, 0.05, -0.035]);
});

test('grader: a step in letter fit between neighbouring lines counts, a change nobody sees does not', () => {
  // each line alone is hardly marked, but one is opened and the next squeezed
  const swing = flow(60), calm = flow(60);
  for (let p = 0; p < 60; p += 6) {
    swing[6 * p + 2]!.track = 0.009; swing[6 * p + 3]!.track = -0.009;
    calm[6 * p + 2]!.track = 0.005; calm[6 * p + 3]!.track = -0.005;
    calm[6 * p + 1]!.sx = 1.02; calm[6 * p + 4]!.sx = 0.98;
  }
  const a = good(grade(book(swing))), b = good(grade(book(calm)));
  assert.equal(a.measures.letters.tracked10.count, 0);
  assert.equal(a.measures.letters.jumps.count, 10);
  assert.ok(a.faults.some((f) => f.kind === 'letters' && f.fit!.above?.track === 0.009));
  assert.deepEqual([b.measures.letters.jumps.count, b.measures.letters.asLoose], [0, 0]);
});

test('grader: even word spaces cannot be bought with the letters', () => {
  const score = (lines: L[]) => { const r = gradeBook(good(grade(book(lines)))); assert.ok(r.ok); return r.grade.parts.find((p) => p.key === 'spacing')!.score!; };
  assert.equal(score(fitted(() => true, {})), 100);
  // what microtype does by default: every line up to 2% wider or narrower
  assert.equal(score(fitted((i) => i % 2 === 0, { sx: 1.02 }).map((l) => (l.end || l.sx ? l : { ...l, sx: 0.98 }))), 100);
  assert.equal(score(fitted((i) => i % 3 === 0, { track: 0.005 })), 100);
  assert.ok(score(fitted((i) => i % 4 === 0, { track: 0.012 })) < 75, 'a quarter of the lines opened by 0.012 em');
  assert.equal(score(fitted((i) => i % 4 === 0, { track: 0.015 })), score(fitted((i) => i % 4 === 0, { r: 1.6 })), 'at 0.015 em a line costs what a loose one does');
  assert.equal(score(fitted((i) => i % 4 === 0, { track: 0.015, r: 1.6 })), score(fitted((i) => i % 4 === 0, { r: 1.6 })), 'and one line is not counted twice');
  assert.ok(score(fitted((i) => i % 4 === 0, { sx: 1.05 })) < 60);
});

test('grader: a book opened a hair throughout is measured from there, but not one squeezed hard throughout', () => {
  const all = (track: number) => good(grade(book(flow(60).map((l) => ({ ...l, track }))))).measures.letters;
  assert.deepEqual([all(0.008).usual.track, all(0.008).asLoose], [0.008, 0]);
  assert.equal(all(-0.03).usual.track, -0.01);
  assert.equal(all(-0.03).asLoose, 300);
});

test('grader: letterspaced small capitals in a line do not speak for it', () => {
  const pages = book(flow(60)).map((p) => ({ ...p, glyphs: p.glyphs.map((g, i, all) => {
    // every line's letters after the middle: capitals, 0.1 em apart
    const caps = g.x > 210 && g.c !== ' ' && g.size === SIZE && all.length > 0;
    return caps ? { ...g, c: g.c.toUpperCase(), w: g.w - 1 } : g;
  }) }));
  assert.equal(good(grade(pages)).measures.letters.tracked.count, 0);
});

test('grader: a table set with spaces is not read as loose lines', () => {
  const lines = flow(60);
  const rows: L[] = [[3, 4, 2, 6], [6, 2, 5, 3], [4, 6, 3, 4], [2, 5, 6, 2]].map((lens) => ({ lens, r: 30 }));
  lines.splice(6 * 20, 0, ...rows);
  const { measures: m } = good(grade(book(lines)));
  assert.equal(m.words.lines, 300);
  assert.equal(m.words.worst, 1);
  assert.match(m.skipped.find((s) => /set apart/.test(s.what))!.what, /^4 lines/);
  // a prose line that was stretched because a long word did not fit stays counted, however bad
  const bad = flow(60);
  bad[6 * 9 + 2] = { r: 6 };
  bad[6 * 9 + 3]!.lens = [16, 9, 8, 10];
  assert.ok(Math.abs(good(grade(book(bad))).measures.words.worst - 6) < 0.01);
});

test('grader: tight lines are counted apart from loose ones', () => {
  const lines = flow(60);
  for (let i = 0; i < 6; i++) lines[6 * (5 * i + 2) + 3]!.r = 0.6;
  const r = good(grade(book(lines)));
  assert.equal(r.measures.words.under80.count, 6);
  assert.equal(r.faults.filter((f) => f.kind === 'tight').length, 6);
  assert.equal(r.measures.words.over133.count, 0);
});

test('grader: hyphens and ladders', () => {
  const lines = flow(60);
  for (const k of [1, 2, 3]) lines[6 * 4 + k]!.dash = true; // three in a row: a ladder
  for (const k of [1, 2]) lines[6 * 10 + k]!.dash = true; // two in a row: allowed
  const { measures: m, faults } = good(grade(book(lines)));
  assert.deepEqual([m.hyphens.ends.count, m.hyphens.ladders, m.hyphens.longest], [5, 1, 3]);
  assert.equal(faults.filter((f) => f.kind === 'ladder').length, 1);
});

test('grader: lines stranded at page turns', () => {
  // the first page holds 31 lines: five paragraphs and the first line of the sixth, left alone at the foot
  const orphan = good(grade(book(flow(80), (n) => (n === 1 ? 31 : n === 2 ? 29 : DEEP))));
  assert.deepEqual([orphan.measures.orphans.one, orphan.measures.widows.one], [1, 0]);
  assert.equal(orphan.faults.find((f) => f.kind === 'orphan')!.pdfPage, 1);
  // 35 lines: the sixth paragraph's last line goes over alone
  const widow = good(grade(book(flow(80), (n) => (n === 1 ? 35 : n === 2 ? 31 : DEEP))));
  assert.deepEqual([widow.measures.orphans.one, widow.measures.widows.one], [0, 1]);
  assert.equal(widow.faults.find((f) => f.kind === 'widow')!.pdfPage, 2);
  // 32 and 34 lines: two lines alone, counted apart
  const two = good(grade(book(flow(80), (n) => (n === 1 ? 32 : n === 2 ? 34 : n === 3 ? 34 : n === 4 ? 32 : DEEP))));
  assert.equal(two.measures.widows.one + two.measures.orphans.one, 0);
  assert.ok(two.measures.widows.two + two.measures.orphans.two >= 2);
});

test('grader: runts', () => {
  const lines = flow(60);
  lines[6 * 7 + 5]!.end = 3;
  lines[6 * 12 + 5]!.end = 5;
  lines[6 * 20 + 5]!.end = 9;
  const { measures: m } = good(grade(book(lines)));
  assert.equal(m.runts.count, 2);
});

test('grader: facing pages of uneven depth, and pages a chapter ends on', () => {
  const even = good(grade(book(flow(120))));
  assert.equal(even.measures.uneven.count, 0);
  assert.ok(even.measures.uneven.of >= 8);
  // page 6 (left) ends two lines above page 7
  const m = good(grade(book(flow(120), (n) => (n === 6 ? 34 : DEEP))));
  assert.equal(m.measures.uneven.count, 1);
  assert.equal(m.faults.find((f) => f.kind === 'uneven')!.value, 2);
  assert.equal(m.measures.short.count, 1);

  // a chapter that ends part-way down a page, and the next that opens lower: neither is a fault
  const one = flow(27).slice(0, 5 * DEEP - 20), two = flow(30);
  const pages = book(one);
  const opening = [{ end: 12, size: 18, gapAbove: 70 }, { ...two[0]!, gapAbove: 56, indent: false }, ...two.slice(1, 26)];
  const from = pages.length;
  pages.push(sheet(opening, from + 1));
  for (let i = 26, n = from + 2; i < two.length; i += DEEP, n++) pages.push(sheet(two.slice(i, i + DEEP), n));
  const ch = good(grade(pages));
  assert.equal(ch.measures.uneven.count, 0);
  assert.equal(ch.measures.short.count, 0);
});

test('grader: a ragged book is not punished for being ragged', () => {
  const lines = flow(80);
  // every line keeps the natural space and stops short of the margin by its own amount
  const pages = book(lines).map((p, n) => {
    const rows = new Map<number, Glyph[]>();
    for (const g of p.glyphs) rows.set(g.y, [...(rows.get(g.y) ?? []), g]);
    let i = 0;
    return { ...p, glyphs: [...rows.values()].flatMap((r) => { const drop = r.length > 40 ? (i++ * 5 + n * 3) % 9 : 0; return drop ? r.slice(0, -drop) : r; }) };
  });
  const { measures: m, faults } = good(grade(pages));
  assert.equal(m.setting, 'ragged');
  assert.equal(m.words.lines, 0);
  assert.equal(faults.filter((f) => f.kind === 'loose').length, 0);
  assert.ok(m.skipped.some((s) => s.what === 'word spacing'));
});

test('grader: verse is refused, not graded', () => {
  const short: L[] = Array.from({ length: 400 }, (_, i) => ({ end: 10 + ((i * 7) % 31) }));
  const even: L[] = Array.from({ length: 400 }, (_, i) => ({ end: 30 + ((i * 7) % 11) }));
  // lines of much the same length are told from ragged prose by the capital each opens with
  const capitals = book(even).map((p) => ({ ...p, glyphs: p.glyphs.map((g, i) => (p.glyphs[i - 1]?.y === g.y ? g : { ...g, c: g.c.toUpperCase() })) }));
  for (const pages of [book(short), capitals]) {
    const r = grade(pages);
    assert.ok(!r.ok);
    assert.equal(r.reason, 'not-prose');
  }
});

test('grader: files that cannot be graded say why', () => {
  const page: Box = { x0: 0, y0: 0, x1: 432, y1: 648 };
  const empty = (o: Partial<PageGlyphs>): PageGlyphs => ({ width: 432, height: 648, glyphs: [], pictures: [], hidden: 0, ...o });
  const why = (pages: PageGlyphs[]) => { const r = grade(pages); assert.ok(!r.ok); assert.ok(r.detail.length > 5); return r.reason; };
  assert.equal(why([]), 'empty');
  assert.equal(why(Array.from({ length: 20 }, () => empty({ pictures: [page] }))), 'scan');
  assert.equal(why(Array.from({ length: 20 }, () => empty({ pictures: [page], hidden: 1500 }))), 'scan');
  assert.equal(why(Array.from({ length: 20 }, () => empty({ pictures: [{ x0: 50, y0: 50, x1: 300, y1: 300 }] }))), 'pictures');
  assert.equal(why(Array.from({ length: 20 }, () => empty({}))), 'outlines');
  assert.equal(why(book(flow(4))), 'too-little-text');
  assert.equal(why(book(flow(60)).map((p) => ({ ...p, glyphs: p.glyphs.map((g) => ({ ...g, turned: true })) }))), 'vertical');
  assert.equal(why(book(flow(60)).map((p) => ({ ...p, glyphs: p.glyphs.map((g) => ({ ...g, c: g.c === ' ' ? ' ' : '\ue012' })) }))), 'unreadable');
  assert.equal(why(book(flow(60)).map((p) => ({ ...p, glyphs: p.glyphs.map((g) => ({ ...g, c: g.c === ' ' ? ' ' : '\u5b57' })) }))), 'no-word-spaces');
});

test('grader: two book pages on one sheet measure the same as the pages apart', () => {
  const lines = flow(120);
  lines[6 * 9 + 2]!.r = 2.4;
  const pages = [sheet([], 0, { head: false }), ...book(lines, (n) => (n === 6 ? 34 : DEEP))]; // page 1 faces a blank
  if (pages.length % 2) pages.push(sheet([], 0, { head: false }));
  const sheets: PageGlyphs[] = [];
  for (let i = 0; i < pages.length; i += 2) sheets.push({ width: 864, height: 648, pictures: [], hidden: 0, glyphs: [...pages[i]!.glyphs, ...pages[i + 1]!.glyphs.map((g) => ({ ...g, x: g.x + 432 }))] });
  const apart = good(grade(pages.slice(1))), both = good(grade(sheets));
  assert.equal(both.measures.twoUp, true);
  assert.deepEqual(both.measures.words, apart.measures.words);
  assert.deepEqual(both.measures.uneven, apart.measures.uneven);
  assert.equal(both.faults.find((f) => f.kind === 'loose')!.side !== null, true);
});

test('grader: the same pages always give the same answer', () => {
  const lines = flow(90, { r: 1.2 });
  lines.forEach((l, i) => { if (!l.end && i % 7 === 0) l.r = 1 + (i % 11) / 8; });
  const a = JSON.stringify(grade(book(lines))), b = JSON.stringify(grade(book(lines)));
  assert.equal(a, b);
  // the order letters are drawn in does not matter either
  const back = book(lines).map((p) => ({ ...p, glyphs: [...p.glyphs].reverse() }));
  assert.equal(JSON.stringify(grade(back)), a);
});

test('grader: the grade follows the faults, and leaves out what a book does not let it judge', () => {
  const score = (pages: PageGlyphs[]) => { const r = gradeBook(good(grade(pages))); assert.ok(r.ok); return r.grade; };
  const clean = score(book(flow(120)));
  assert.equal(clean.score, 100);
  assert.equal(clean.letter, 'A+');
  const loose = flow(120);
  loose.forEach((l, i) => { if (!l.end && i % 10 < 3) l.r = 1.7; });
  const l = score(book(loose));
  const spacing = l.parts.find((p) => p.key === 'spacing')!.score!;
  assert.ok(spacing < 50, `three lines in ten far too loose: ${spacing}`);
  assert.ok(l.score < clean.score - 20);
  // all chapters, no facing pages to compare: the part is left out with its reason, not scored 0 or 100
  const few = score(book(flow(24)));
  const depth = few.parts.find((p) => p.key === 'depth')!;
  assert.equal(depth.score, null);
  assert.match(depth.why, /needed/);
  // ragged text in columns or with no page turns leaves only small things to judge: that is no grade
  const m = good(grade(book(flow(60))));
  const none = gradeBook({ ...m, measures: { ...m.measures, setting: 'ragged', columns: true } });
  assert.ok(!none.ok);
  assert.equal(none.reason, 'little-to-judge');
  assert.deepEqual([100, 97, 96, 92, 85, 80, 70, 60, 59, 0].map(letterFor), ['A+', 'A+', 'A', 'A-', 'B', 'B-', 'C-', 'D-', 'F', 'F']);
});

test('grader: tools/typeset-grade.mjs reads a real PDF through the vendored pdf.js', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'grader-'));
  try {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.TimesRoman);
    const text = 'the keeper walked down to the water before dawn and counted every light along the far shore until the last of them went out'.split(' ');
    let k = 0;
    const natural = font.widthOfTextAtSize(' ', 11);
    let loose = 0, justified = 0;
    for (let n = 0; n < 12; n++) {
      const page = doc.addPage([432, 648]);
      for (let i = 0; i < 36; i++) {
        const y = 590 - 14 * i, first = i % 6 === 0, last = i % 6 === 5, x0 = 60 + (first ? 16 : 0), wide = 312 - (first ? 16 : 0);
        if (last) { page.drawText('and so the evening came to them.', { x: x0, y, size: 11, font }); continue; }
        const ws: string[] = [];
        let w = 0;
        while (w + font.widthOfTextAtSize(text[k % text.length]!, 11) + ws.length * natural <= wide) { ws.push(text[k % text.length]!); w += font.widthOfTextAtSize(text[k++ % text.length]!, 11); }
        const gap = (wide - w) / (ws.length - 1);
        justified++;
        if (gap / natural > 1.5) loose++;
        let x = x0;
        for (const word of ws) { page.drawText(word, { x, y, size: 11, font }); x += font.widthOfTextAtSize(word, 11) + gap; }
      }
    }
    const file = path.join(dir, 'book.pdf');
    writeFileSync(file, await doc.save());
    const run = () => spawnSync(process.execPath, [path.resolve(import.meta.dirname, '../tools/typeset-grade.mjs'), file, '--json'], { encoding: 'utf8' });
    const a = run();
    assert.equal(a.status, 0, a.stderr);
    const r = JSON.parse(a.stdout) as Graded;
    assert.ok(r.ok);
    assert.ok(loose > 0 && loose < justified, 'the test book has loose lines and others');
    assert.match(r.grade.letter, /^[A-F]/);
    assert.equal(r.measures.words.lines, justified);
    assert.equal(r.measures.words.over150.count, loose);
    assert.equal(run().stdout, a.stdout, 'a second run prints the same bytes');

    const blank = await PDFDocument.create();
    for (let i = 0; i < 3; i++) blank.addPage([432, 648]);
    writeFileSync(file, await blank.save());
    const b = run();
    assert.equal(b.status, 2);
    assert.equal((JSON.parse(b.stdout) as { ok: boolean }).ok, false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('grader: letter fit is read from a real PDF, however the file writes it', async () => {
  // the four ways to say it: character spacing, horizontal scaling, a stretched text matrix (pdfTeX), and a slant, which
  // is an italic made from the roman and widens nothing
  const ways = [{ tc: 0.02 }, { tz: 104 }, { a: 0.95 }, { slant: 0.25 }] as { tc?: number; tz?: number; a?: number; slant?: number }[];
  const dir = mkdtempSync(path.join(os.tmpdir(), 'grader-'));
  try {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.TimesRoman);
    const text = 'our keeper walked down towards some water before dawn and counted every light along that far shore until the last went out'.split(' ');
    let k = 0, n = 0;
    for (let q = 0; q < 12; q++) {
      const page = doc.addPage([432, 648]), key = page.node.newFontDictionary('F', font.ref);
      const put = (word: string, x: number, y: number, o: (typeof ways)[number]) => page.pushOperators(beginText(), setFontAndSize(key, 11), setCharacterSpacing((o.tc ?? 0) * 11), setCharacterSqueeze(o.tz ?? 100),
        setTextMatrix(o.a ?? 1, 0, o.slant ?? 0, 1, x, y), showText(font.encodeText(word)), endText());
      for (let i = 0; i < 36; i++) {
        const y = 590 - 14 * i, first = i % 6 === 0, last = i % 6 === 5, x0 = 60 + (first ? 16 : 0), wide = 312 - (first ? 16 : 0);
        const o = !last && n++ % 5 === 0 ? ways[Math.floor(n / 5) % 4]! : {};
        const size = (w: string) => font.widthOfTextAtSize(w, 11) * ((o.tz ?? 100) / 100) * (o.a ?? 1) + (w.length - 1) * (o.tc ?? 0) * 11;
        const ws = last ? [text[(i + q) % text.length]!, 'so', 'the', 'evening', 'came.'] : [];
        let w = ws.reduce((t, v) => t + size(v), 0);
        while (!last && w + size(text[k % text.length]!) + ws.length * 2.75 <= wide) { const v = text[k++ % text.length]!; ws.push(v); w += size(v); }
        const gap = last ? 2.75 : (wide - w) / (ws.length - 1);
        let x = x0;
        for (const v of ws) { put(v, x, y, o); x += size(v) + gap; }
      }
    }
    const file = path.join(dir, 'fit.pdf');
    writeFileSync(file, await doc.save());
    const out = spawnSync(process.execPath, [path.resolve(import.meta.dirname, '../tools/typeset-grade.mjs'), file, '--json'], { encoding: 'utf8' });
    assert.equal(out.status, 0, out.stderr);
    const r = JSON.parse(out.stdout) as Graded;
    assert.ok(r.ok);
    const f = r.measures.letters;
    assert.equal(r.measures.words.lines, 360);
    assert.deepEqual([f.tracked10.count, f.scaled3.count], [18, 36]);
    assert.deepEqual([f.opened, f.squeezed, f.widest, f.narrowest], [0.02, 0, 0.04, -0.05]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
