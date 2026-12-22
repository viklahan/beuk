import 'fake-indexeddb/auto';
import { beforeAll, describe, expect, it } from 'vitest';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { loadClosure, setClosureLang, setClosureT, type Closure } from '../src/closure/index';
import { arriveForExport } from '../src/export/state';
import { measurePoemCadence } from '../src/editor/poem';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';

/* BEUK:poeminsights — Story Insights and poems (Poem Mode v1.1, item 2). A poem has no sentences to measure: the average
   sentence, reading ease and sentence variety are those of the book without its poems, and the poems get facts of their
   own (lines, stanzas, the longest line, the lines a phone is likely to turn over), with no score of any kind. */

type Rec = Record<string, unknown>;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
let c: Closure;
beforeAll(async () => {
  c = await loadClosure();
  setClosureT(t);
  setClosureLang('en');
}, 180_000);

const PROSE = 'The ferry left the harbour at first light. Mara stood at the rail. She had not meant to come back.';
const LONG = 'It counts every single one of the stones along the whole of the street,';
const POEM = 'The *tide* comes in on quiet feet[^1]\n' + LONG + '\n\n    and then the gulls\nwake up\n\n[^1]: Twice a day.';
const chap = (id: string, n: number, title: string, content: string, more: Rec = {}): Rec => ({ id, kind: 'body', type: 'chapter', title, number: String(n), content, included: true, ...more });
const on = (sections: Rec[]) => {
  const st = arriveForExport(c, { meta: { title: 'B', author: 'A', language: 'en', bookId: 'urn:uuid:0f0e0d0c-0b0a-4908-8706-050403020102' }, sections } as never) as unknown as Rec;
  c.setState(st as never);
  return (st.sections as Rec[]);
};
const prose = () => chap('sp', 1, 'Ferry', PROSE);
const poem = () => chap('sv', 2, 'Tide', POEM, { mode: 'verse' });

describe('the sentence measures leave poems out', () => {
  it('average sentence, reading ease and variety are exactly those of the prose alone; the poem keeps an empty place', () => {
    const both = c.api.insComputeFor(on([prose(), poem()]), 'en') as unknown as Rec & { cadence: { overall: number; points: { avg: number | null }[] }; readability: { overall: number; points: { score: number | null }[] }; variety: { all: number[]; secs: unknown[] } };
    const alone = c.api.insComputeFor(on([prose()]), 'en') as unknown as typeof both;
    expect(both.cadence.overall).toBe(alone.cadence.overall);
    expect(both.readability.overall).toBe(alone.readability.overall);
    expect(both.variety.all).toEqual(alone.variety.all);
    expect(both.cadence.points.map((p) => p.avg === null)).toEqual([false, true]);
    expect(both.readability.points.map((p) => p.score === null)).toEqual([false, true]);
    // the same chapter as prose does move them: the measure is not simply blind
    const asProse = c.api.insComputeFor(on([prose(), { ...poem(), mode: undefined }]), 'en') as unknown as typeof both;
    expect(asProse.cadence.overall).not.toBe(alone.cadence.overall);
  });

  it('the words of a poem still count: the word list, the chapter lengths and the words to look at', () => {
    const d = c.api.insComputeFor(on([prose(), poem()]), 'en') as unknown as { frequency: { total: number }; rhythm: { words: number }[]; crutch: { total: number } };
    const p = c.api.insComputeFor(on([prose()]), 'en') as unknown as typeof d;
    expect(d.frequency.total).toBeGreaterThan(p.frequency.total);
    expect(d.crutch.total).toBeGreaterThan(p.crutch.total);
    expect(d.rhythm[1]!.words).toBeGreaterThan(20);
  });

  it('a book with no poem has the same room as before: no poems section', () => {
    on([prose()]);
    const html = c.api.insBuildHtml(c.api.computeInsights(), { W: 720 });
    expect(html).not.toContain('ins-poem');
  });

  it('switching a chapter to a poem is a new reading of the book, not the remembered one', () => {
    on([prose(), { ...poem(), mode: undefined }]);
    const before = c.api.computeInsights();
    on([prose(), poem()]);
    expect(c.api.computeInsights()).not.toBe(before);
  });
});

describe('the facts of a poem', () => {
  it('lines, stanzas, the longest line as a reader sees it (indent counted, marks and note marks not), and the lines past a phone line', () => {
    const [f] = c.api.insPoems(on([prose(), poem()]));
    expect(f).toEqual({ id: 'sv', name: 'Tide', short: 'Ch. 2', stanzas: 2, lines: 4, longest: LONG.length, turns: 1 });
    const cad = measurePoemCadence(POEM, 0); // the strip above the poem counts the same
    expect([cad.lines, cad.stanzas]).toEqual([f!.lines, f!.stanzas]);
  });

  it('a wide character takes the room of two', () => {
    const [f] = c.api.insPoems(on([chap('sj', 1, '海', '海'.repeat(24) + '\n' + '海'.repeat(23), { mode: 'verse' })]));
    expect([f!.longest, f!.turns]).toEqual([24, 1]);
  });

  it('are shown in the room in words, open the poem when pressed, and escape its title; a poem with no line is not listed', () => {
    on([prose(), { ...poem(), title: 'Tide <b>' }, chap('se', 3, 'Empty', '', { mode: 'verse' })]);
    const html = c.api.insBuildHtml(c.api.computeInsights(), { W: 720 });
    expect(html).toContain('data-sec="sv"><span class="ins-echo-phrase">Tide &lt;b&gt;</span><span class="ins-echo-meta">4 lines · 2 stanzas · longest line: ' + LONG.length + ' characters · lines likely to turn over on a phone: 1</span>');
    expect(html).toContain('about 46 characters fit across');
    expect(html.match(/ins-poem"/g)).toHaveLength(1);
    expect(html).not.toMatch(/rhym|syllab.*ins-poem/i);
  });
});
