import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { exportBook, importBook, sectionKeys, toDoc } from '../../src/book/editor/index.js';
import { readBook } from '../../src/book/read.js';
import type { BookV1 } from '../../src/book/schema.js';
import { loadClosure, stateFromBook, type Closure } from '../src/closure/index';
import { applyPlan, chapterText, planDashes, planReplace, undoApplied } from '../src/findreplace/book';
import { dashPlaces } from '../src/findreplace/dash';
import { applyEdits, FIND_RES, findIn, readDoc, readText, type FindOpts } from '../src/findreplace/match';

/* BEUK:findreplace — the words inside ":::" blocks (match.ts INSIDE A BLOCK; V, 2026-12-03: a "tide" in a verse
   block was left behind by a replace over the book). Per kind: found, replaced, the fence untouched, the kind's own
   syntax untouched (a speaker, a cell's bars, a stage direction's brackets, a redaction), a change that would alter
   the block refused; the em-dash preset; a replace over the book and its Undo, byte for byte. */

let C: Closure;
beforeAll(async () => {
  C = await loadClosure();
});
const O = (query: string, o: Partial<FindOpts> = {}): FindOpts => ({ query, matchCase: false, wholeWord: false, ...o });
const found = (text: string, q: string, o: Partial<FindOpts> = {}) => findIn(readText(text)!, O(q, o)).map((m) => m.found);
const replaced = (text: string, q: string, to: string, o: Partial<FindOpts> = {}) => {
  const r = readText(text)!;
  return applyEdits(r, findIn(r, O(q, o)).map((m) => ({ start: m.start, end: m.end, to })));
};
const fences = (t: string) => t.split('\n').filter((l) => /^\s*:::/.test(l));

describe('1.0’s own expressions, as the page has them', () => {
  it('each expression copied in match.ts is in client/index.html word for word', () => {
    const html = readFileSync(path.join(import.meta.dirname, '..', '..', 'client', 'index.html'), 'utf8');
    for (const [name, re] of Object.entries(FIND_RES)) {
      expect(html.includes(`const ${name} = /${re.source}/${re.flags.replace('g', '')}`) || html.includes(`const ${name} = /${re.source}/${re.flags}`), name).toBe(true);
    }
  });
});

describe('inside each kind of block', () => {
  it('verse: line by line, the indent and the fence kept; a dash that ends a line is listed, unticked', () => {
    const t = 'Before.\n\n::: verse\n  The tide comes back—\nby the deep six, and the *tide*\n:::\n\nAfter.';
    expect(found(t, 'tide')).toEqual(['tide', 'tide']);
    expect(found(t, 'verse')).toEqual([]); // the kind, on the fence
    const out = replaced(t, 'tide', 'sea')!;
    expect(out).toBe('Before.\n\n::: verse\n  The sea comes back—\nby the deep six, and the *sea*\n:::\n\nAfter.');
    expect(fences(out)).toEqual(fences(t));
    const d = dashPlaces(readText(t)!, 'comma');
    expect(d.places.map((p) => [t.slice(p.start, p.end), p.note, p.on])).toEqual([['—', 'lineEnd', false]]);
  });
  it('letter and insert: the words; an insert’s title (on its fence) is not searched', () => {
    expect(replaced('::: letter\nDear Nell,\nThe *tide* rose.\nYours,\nAda\n:::', 'tide', 'sea')).toBe('::: letter\nDear Nell,\nThe *sea* rose.\nYours,\nAda\n:::');
    expect(found('::: insert Tide Table\nHigh tide at six.\n:::', 'tide')).toEqual(['tide']);
  });
  it('margin note: its words, never its name (on the fence)', () => {
    expect(found('Para.\n\n::: margin Tide\nthe tide note\nruns on\n:::', 'tide')).toEqual(['tide']);
  });
  it('texts: the messages; a sender’s name and colon are protected; a change that makes a line a message is refused', () => {
    const t = '::: texts Nell\nNell: the tide\nTide: hello tide\nRead 9:41\nhello there\n:::';
    expect(found(t, 'tide')).toEqual(['tide', 'tide']);
    expect(found(t, 'Nell')).toEqual([]);
    expect(replaced(t, 'tide', 'sea')).toBe('::: texts Nell\nNell: the sea\nTide: hello sea\nRead 9:41\nhello there\n:::');
    expect(replaced('::: texts\nhello there\n:::', 'hello', 'Bob:')).toBeNull();
  });
  it('transcript: the words; a speaker and a stage direction’s brackets are protected', () => {
    const t = '::: transcript\nHOLT: The tide turned.\n[The tide goes out]\nno speaker, the tide\n:::';
    expect(found(t, 'tide')).toEqual(['tide', 'tide', 'tide']);
    expect(found(t, 'HOLT')).toEqual([]);
    expect(replaced(t, 'tide', 'sea')).toBe('::: transcript\nHOLT: The sea turned.\n[The sea goes out]\nno speaker, the sea\n:::');
    expect(replaced('::: transcript\nsaid the tide\n:::', 'said the', 'HOLT:')).toBeNull(); // would make a speaker
    expect(replaced('::: transcript\n[The tide goes out]\n:::', 'The', ']')).toBeNull(); // would close the brackets early
  });
  it('table: each cell’s words; the bars protected (a redaction’s bars are no edges); a new bar is refused', () => {
    const t = '::: table header\nTides of the week\n| Tide | Height |\n| high tide | ||secret tide|| |\n:::';
    expect(found(t, 'tide')).toEqual(['Tide', 'Tide', 'tide']); // the caption's "Tides", two cells; never the redaction
    expect(replaced(t, 'tide', 'sea', { wholeWord: true })).toBe('::: table header\nTides of the week\n| sea | Height |\n| high sea | ||secret tide|| |\n:::');
    expect(replaced(t, 'Height', 'a | b')).toBeNull();
  });
  it('log: every line as typed (markup marks are characters), redactions protected; the em-dash preset leaves it', () => {
    const t = '::: log\n12:00 tide *raw* ||secret tide|| ok—done\n:::';
    expect(found(t, 'tide')).toEqual(['tide']);
    expect(found(t, '*raw*')).toEqual(['*raw*']);
    expect(replaced(t, 'tide', 'sea')).toBe('::: log\n12:00 sea *raw* ||secret tide|| ok—done\n:::');
    expect(dashPlaces(readText(t)!, 'en').places).toEqual([]);
  });
  it('sideways, upside-down, columns, an unknown kind, a centre block kept as source: ordinary text', () => {
    expect(found('::: sideways\nThe tide\n\n- tide item\n:::', 'tide')).toEqual(['tide', 'tide']);
    expect(found('::: upside-down\ntide\n:::', 'tide')).toEqual(['tide']);
    expect(found('::: columns\nA tide.\n\nB tide.\n:::', 'tide')).toEqual(['tide', 'tide']);
    expect(found('::: columns hanging\nTide, high: 3\nTide, low: 1\n:::', 'tide')).toEqual(['Tide', 'Tide']);
    expect(found('::: whatnot\na tide\n:::', 'tide')).toEqual(['tide']);
    // an unclosed block runs to the end of the text
    expect(found('::: verse\na tide\nand more tide', 'tide')).toEqual(['tide', 'tide']);
  });
  it('a change that would make a fence, or empty a line of a block, is refused', () => {
    expect(replaced('::: verse\nx\nmore\n:::', 'x', ':::')).toBeNull();
    expect(replaced('::: verse\nx\nmore\n:::', 'x', '::: letter')).toBeNull();
    expect(replaced('::: verse\ntide\nmore\n:::', 'tide', '')).toBeNull();
  });
  it('positions point at the words inside the block in the document', () => {
    const text = 'Para.\n\n::: verse\n  The tide comes\n:::';
    const doc = toDoc(text);
    const r = readDoc(doc as never, text)!;
    const m = findIn(r, O('tide'))[0]!;
    expect(doc.textBetween(m.from, m.to)).toBe('tide');
  });
});

/* ---- the book ---- */

function book(sections: Record<string, unknown>[]): BookV1 {
  const res = readBook({ version: 1, meta: { title: 'Blocks', author: 'A. Writer', language: 'en' }, sections });
  if (res.status !== 'ok') throw new Error('fixture did not read');
  return res.book;
}
const NELL = 'Nell went down.\n\n::: verse\nby the deep six, and the tide comes back—\n:::\n\n::: texts Nell\nNell: the tide again\n:::\n\nThe tide.';
const LOG = '::: log\n06:00 tide low—check\n:::';

describe('a replace over the book reaches the blocks; Undo gives every chapter back byte for byte', () => {
  it('tide → sea: every place, the fences and the names untouched; Undo exact', () => {
    const { ydoc } = importBook(book([
      { id: 'n', kind: 'body', type: 'chapter', title: 'Nell', content: NELL },
      { id: 'l', kind: 'body', type: 'chapter', title: 'Log', content: LOG },
    ]));
    stateFromBook(C, exportBook(ydoc));
    const texts = () => sectionKeys(ydoc).map((k) => chapterText(ydoc, k));
    const before = texts();
    const plan = planReplace(ydoc, C.api.AUTO_TYPES, O('tide'), 'sea');
    expect(plan.chapters.map((c) => [c.title, c.places.length])).toEqual([['Nell', 3], ['Log', 1]]);
    const rec = applyPlan(C, ydoc, plan, new Set(plan.chapters.flatMap((c) => c.places.map((p) => p.id))), false);
    expect(texts()).toEqual([NELL.replaceAll('tide', 'sea'), LOG.replace('tide', 'sea')]);
    expect(texts().join('\n').includes('tide')).toBe(false);
    undoApplied(C, rec);
    expect(texts()).toEqual(before);
  });
  it('the em-dash preset lists a verse line’s closing dash (unticked) and never a log’s', () => {
    const { ydoc } = importBook(book([
      { id: 'n', kind: 'body', type: 'chapter', title: 'Nell', content: NELL },
      { id: 'l', kind: 'body', type: 'chapter', title: 'Log', content: LOG },
    ]));
    const plan = planDashes(ydoc, C.api.AUTO_TYPES, 'comma', '');
    expect(plan.chapters.map((c) => [c.title, c.places.map((p) => [p.found, p.note, p.on])])).toEqual([['Nell', [['—', 'lineEnd', false]]]]);
  });
});
