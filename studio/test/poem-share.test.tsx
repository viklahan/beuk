import 'fake-indexeddb/auto';
import { beforeAll, describe, expect, it } from 'vitest';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { cloudFacts, loadClosure, setClosureLang, setClosureT, type Closure, type PoemCardText } from '../src/closure/index';
import type { CloudClosure } from '../src/cloud/cloud';
import { makePoemLink } from '../src/editor/PoemShare';
import { CARD_MAX_H, CARD_W, planCard, runsOf, type CardPlan } from '../src/editor/poemCard';
import { arriveForExport } from '../src/export/state';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';

/* BEUK:poemshare, BEUK:poemcard — a single poem shared (Poem Mode v1.1, item 4), the studio's side: what the engine
   says is on the card (poemCardOf), where the card sets it (planCard, with a ruler of its own: jsdom measures no type),
   and what the reading link asks of the server. That the server's copy holds the one page and nothing else of the book
   is tests/share-one-poem.test.ts. The drawing itself needs a real browser. The poems were made up. */

type Rec = Record<string, unknown>;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
let c: Closure;
beforeAll(async () => {
  c = await loadClosure();
  setClosureT(t);
  setClosureLang('en');
}, 180_000);

const cardOf = (content: string, more: Rec = {}, language = 'en'): PoemCardText | null => {
  const book = { meta: { title: 'Small Hours', author: 'A. ||Real|| Writer', language }, sections: [{ id: 's1', kind: 'body', type: 'chapter', title: 'Tide', subtitle: '', number: '', mode: 'verse', content, ...more }] };
  const st = arriveForExport(c, book) as unknown as Rec & { sections: Rec[] };
  c.setState(st as never);
  return (c.api.poemCardOf as (s: unknown) => PoemCardText | null)(st.sections[0]);
};
const text = (html: string) => runsOf(html).map((r) => r.text).join('');

describe('what the card says', () => {
  it('the poem by stanza and line, indents counted, with its paper; a chapter of prose has no card', () => {
    const k = cardOf('The *tide* comes in\n    and goes\n\nAnd so do I', { poemBg: 'moonlight', verseAlign: 'left' })!;
    expect(k.stanzas.map((s) => s.lines.map((l) => [l.indent, text(l.html)]))).toEqual([[[0, 'The tide comes in'], [4, 'and goes']], [[0, 'And so do I']]]);
    expect(runsOf(k.stanzas[0]!.lines[0]!.html)[1]).toEqual({ text: 'tide', em: true, strong: false });
    expect([k.align, k.leftOut, k.rtl, !!k.paper]).toEqual(['left', false, false, true]);
    expect(cardOf('Only prose', { mode: 'prose' })).toBeNull();
    expect(cardOf('x', {}, 'ar')!.rtl).toBe(true);
  });
  it('never a redacted word: not in a line, the title or the author; and no note mark', () => {
    const k = cardOf('I kept ||the key||[^1]\n\n[^1]: Under the ||mat||.', { title: 'For ||Someone||' })!;
    const all = JSON.stringify(k);
    for (const w of ['the key', 'key', 'Someone', 'Real', 'mat', '[^', '||']) expect(all, w).not.toContain(w);
    expect(text(k.stanzas[0]!.lines[0]!.html)).toMatch(/^I kept █+ █+$/);
  });
  it('says when something in the chapter is not on the card', () => {
    expect(cardOf('A line\n\n::: letter\nDear you\n:::')!.leftOut).toBe(true);
    expect(cardOf('A line\n\n***\n\nAnother')!.stanzas.map((s) => !!s.rule)).toEqual([false, true, false]);
  });
});

/** A ruler: every character half as wide as the type is high. */
const ruler = (s: string, font: string) => (s.length * Number(/([\d.]+)px/.exec(font)![1])) / 2;
const faces = { body: 'serif', head: 'serif' };
const card = (lines: (string | [number, string])[], more: Partial<PoemCardText> = {}): PoemCardText =>
  ({ align: 'left', title: 'Tide', author: 'A. Writer', paper: null, rtl: false, lang: 'en', leftOut: false, stanzas: [{ lines: lines.map((l) => (typeof l === 'string' ? { indent: 0, html: l } : { indent: l[0], html: l[1] })) }], ...more }) as PoemCardText;
const body = (p: CardPlan) => p.lines.filter((l) => l.role === 'body');
const said = (p: CardPlan) => body(p).map((l) => l.runs.map((r) => r.text).join(''));

describe('where the card sets it', () => {
  it('a short poem: the largest type, a square card, every line whole and inside it', () => {
    const p = planCard(card(['The tide comes in', 'and goes']), faces, ruler)!;
    expect([p.h, p.size, p.turned]).toEqual([1080, 46, false]);
    expect(said(p)).toEqual(['The tide comes in', 'and goes']);
  });
  it('a longer line takes smaller type before it is turned over; one too long for any is turned over, set in, no word lost', () => {
    const fits = planCard(card(['w'.repeat(20) + ' ' + 'w'.repeat(24)]), faces, ruler)!;
    expect(fits.turned).toBe(false);
    expect(fits.size).toBeLessThan(46);
    const long = Array.from({ length: 40 }, (_, i) => 'word' + i).join(' ');
    const p = planCard(card([long, 'short']), faces, ruler)!;
    expect(p.turned).toBe(true);
    expect(said(p).slice(0, -1).join(' ')).toBe(long);
    expect(body(p)[1]!.x).toBeGreaterThan(body(p)[0]!.x);
    for (const l of p.lines) expect(l.x >= 0 && l.x + l.w <= CARD_W, JSON.stringify(l)).toBe(true);
  });
  it('a script written without spaces is broken between its characters, none lost', () => {
    const han = '潮'.repeat(90);
    const p = planCard(card([han]), faces, ruler)!;
    expect(said(p).join('')).toBe(han);
    expect(said(p).length).toBeGreaterThan(1);
  });
  it('indents and the three alignments', () => {
    const lines: [number, string][] = [[0, 'one two three'], [4, 'four']];
    const [l, r, m] = (['left', 'right', 'center'] as const).map((align) => body(planCard(card(lines, { align }), faces, ruler)!));
    expect(l![1]!.x - l![0]!.x).toBeCloseTo(4 * 23);
    expect(r![0]!.x + r![0]!.w - (r![1]!.x + r![1]!.w)).toBeCloseTo(4 * 23);
    expect(m![0]!.x + m![0]!.w / 2).toBeCloseTo(CARD_W / 2);
  });
  it('a long poem makes a taller card, its lines all there; past what a browser can draw there is no card', () => {
    const p = planCard(card(Array.from({ length: 120 }, (_, i) => 'line ' + i)), faces, ruler)!;
    expect(p.h).toBeGreaterThan(1350);
    expect(p.h).toBeLessThanOrEqual(CARD_MAX_H);
    expect(body(p)).toHaveLength(120);
    expect(Math.max(...p.lines.map((l) => l.y))).toBeLessThan(p.h);
    expect(planCard(card(Array.from({ length: 900 }, () => 'line')), faces, ruler)).toBeNull();
  });
});

describe('the reading link', () => {
  const cloud = (gate: string, answer: unknown, linked = true) => {
    const calls: [string, unknown?][] = [];
    const say = (name: string, r?: unknown) => (...a: unknown[]) => (calls.push([name, a.length ? a : undefined]), r);
    const cm = {
      api: { betaGate: () => gate, cloudEnsureLinked: say('link', Promise.resolve(linked)), cloudSaveNow: say('save', Promise.resolve()), apiFetch: say('fetch', Promise.resolve(answer)), betaRememberToken: say('remember'), betaLinkFor: (k: string) => 'https://x.test/read/' + k },
      vars: { cloudDirty: true },
    } as unknown as CloudClosure;
    return { cm, calls };
  };
  it('the book is saved to the shelf first, then a link to that one section is asked for and its token kept', async () => {
    cloudFacts.linkedId = 'm1';
    const { cm, calls } = cloud('ready', { share: { id: 'sh1' }, token: 'tok' });
    expect(await makePoemLink(cm, 's1', { days: 7, comments: false })).toEqual({ link: 'https://x.test/read/tok' });
    expect(calls.map((x) => x[0])).toEqual(['link', 'save', 'fetch', 'remember']);
    const [url, req] = calls[2]![1] as [string, { method: string; body: string }];
    expect([url, req.method, JSON.parse(req.body)]).toEqual(['/api/shares', 'POST', { manuscriptId: 'm1', sectionId: 's1', allowComments: false, readerNameRequired: false, expiresInDays: 7 }]);
    cloudFacts.linkedId = null;
  });
  it('signed out, offline, kept off the shelf, or refused: no link, and why', async () => {
    const out = cloud('signedOut', null);
    expect(await makePoemLink(out.cm, 's1', { days: 0, comments: true })).toEqual({ gate: 'signedOut' });
    expect(out.calls).toEqual([]);
    const kept = cloud('ready', null, false);
    expect(await makePoemLink(kept.cm, 's1', { days: 0, comments: true })).toEqual({ gate: 'notOnShelf' });
    expect(kept.calls.map((x) => x[0])).toEqual(['link']);
    expect(await makePoemLink(cloud('ready', { __error: 'That page has nothing to share yet' }).cm, 's1', { days: 0, comments: true })).toEqual({ error: 'That page has nothing to share yet' });
  });
});
