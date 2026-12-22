import 'fake-indexeddb/auto';
import { beforeAll, describe, expect, it } from 'vitest';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { loadClosure, setClosureLang, setClosureT, type Closure } from '../src/closure/index';
import { arriveForExport, arrivePrint, printSerialized } from '../src/export/state';
import { loadPrint, type PrintClosure } from '../src/print/print';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { installStandIns } from './across-fixture';
import { fixtures } from './fixtures';

/* BEUK:poemprint — print's verse rules (Poem Mode v1.1, item 3): where a poem starts, no running head on a poem that
   fits one page, "(continued)" on a longer poem's later pages. The studio's side: what the print file says. The pages
   themselves are the renderer's (tests/print-heads.test.ts) and the Print Interior View's. The poems were made up. */

type Rec = Record<string, unknown>;
type Api = Record<string, (...a: unknown[]) => unknown>;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
let c: Closure;
let pc: PrintClosure;
const api = () => pc.api as unknown as Api;

beforeAll(async () => {
  installStandIns();
  c = await loadClosure();
  setClosureT(t);
  setClosureLang('en');
  pc = (await loadPrint())!;
}, 180_000);

const sec = (id: string, title: string, content: string, more: Rec = {}): Rec => ({ id, kind: 'body', type: 'chapter', title, subtitle: '', number: '', content, ...more });
const poem = (id: string, title: string, content: string, more: Rec = {}) => sec(id, title, content, { mode: 'verse', ...more });
const book = (sections: Rec[], more: Rec = {}, language = 'en'): Rec => ({ meta: { title: 'Small Hours', author: 'A. Writer', language, bookId: 'urn:uuid:0f0e0d0c-0b0a-4908-8706-050403020101' }, sections, ...more });
function html(b: Rec) {
  const st = arrivePrint(c, b, arriveForExport(c, structuredClone(b)) as unknown as Rec);
  c.setState(st as never);
  pc.setState(st);
  return String(api().buildPrintHtml!());
}
const headsOf = (h: string) => {
  const m = /<meta name="beuk-heads" content="([^"]*)"/.exec(h);
  return m ? (JSON.parse(m[1]!.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')) as Rec) : null;
};
const tags = (h: string) => [...h.matchAll(/<section class="([^"]*)" id="(ps-\d+)"([^>]*)>/g)].map((m) => [m[2], m[1]!.replace(/^print-sec( chapter-sec)?/, '').trim(), m[3]!.trim()]);
const POEMS = () => [
  sec('sprose', 'A Note', 'Written at night.'),
  poem('stide', 'Tide', 'The tide comes in'),
  poem('sbell', 'Bell', 'Ring once'),
  poem('snone', '', 'and nobody was there\nto see it go'),
  poem('snote', 'Stones', 'Count them[^1]\n\n[^1]: Twice a day.'),
  poem('spaper', 'Moth', 'Soft at the lamp', { poemBg: 'dusk' }),
  poem('slast', 'Last', 'Good night'),
];

describe('where a poem starts', () => {
  it('unset, as chapters do: the file has no poem rule, and the poems keep the chapters\' right-hand pages', () => {
    const h = html(book(POEMS()));
    expect(h).not.toMatch(/poem-next|poem-run/);
    expect(tags(h).every((x) => x[2] === 'data-start="recto"')).toBe(true);
    expect(headsOf(h)!.runs).toBeUndefined();
  });
  it('"page": every poem on the next page, left or right; prose as before', () => {
    const h = html(book(POEMS(), { printPoemStart: 'page' }));
    expect(tags(h)).toEqual([
      ['ps-0', '', 'data-start="recto"'], ['ps-1', 'poem-next', ''], ['ps-2', 'poem-next', ''], ['ps-3', 'poem-next', ''],
      ['ps-4', 'poem-next', ''], ['ps-5', 'poem-sec poem-bg-dusk poem-next', ''], ['ps-6', 'poem-next', ''],
    ]);
    expect(h).toContain('.print-sec.chapter-sec.poem-next { page-break-before: always; break-before: page; }');
    expect(h).not.toContain('.poem-run');
  });
  it('"follow": a poem runs on below the poem before it, unless either has notes, paper or a picture', () => {
    const h = html(book(POEMS(), { printPoemStart: 'follow' }));
    expect(tags(h).filter((x) => x[1] === 'poem-run').map((x) => x[0])).toEqual(['ps-2', 'ps-3']);
    expect(headsOf(h)!.runs).toEqual(['ps-2', 'ps-3']);
    // the three that share pages keep the book's head; the rest follow the poem rules
    expect(Object.keys(headsOf(h)!.poems as Rec)).toEqual(['ps-4', 'ps-5', 'ps-6']);
  });
});

describe('the words a longer poem\'s later pages carry', () => {
  it('its title, or its first line, and "(continued)"; prose has none', () => {
    expect(headsOf(html(book(POEMS())))!.poems).toEqual({
      'ps-1': 'Tide (continued)', 'ps-2': 'Bell (continued)', 'ps-3': 'and nobody was there (continued)', 'ps-4': 'Stones (continued)', 'ps-5': 'Moth (continued)', 'ps-6': 'Last (continued)',
    });
  });
  it("in the book's language, not the interface's", () => {
    const one = (lang: string) => (headsOf(html(book([poem('s1', 'Tide', 'The tide')], {}, lang)))!.poems as Rec)['ps-0'];
    expect(one('fr')).toBe('Tide (suite)');
    expect(one('de')).toBe('Tide (Fortsetzung)');
    expect(one('hi')).toBe('Tide (जारी)');
    expect(one('ja')).toBe('Tide （続き）');
  });
  it('no running head in the book: nothing is described, so nothing is drawn', () => {
    expect(headsOf(html(book(POEMS(), { printHeadContent: 'none' })))).toBeNull();
  });
});

describe('the setting is the book\'s', () => {
  it('kept only when it is one of the two; written only when set', () => {
    for (const v of ['page', 'follow']) expect(printSerialized(arrivePrint(c, { printPoemStart: v }, {})).printPoemStart).toBe(v);
    for (const v of ['', 'recto', 7, null, undefined]) expect(printSerialized(arrivePrint(c, { printPoemStart: v }, {})).printPoemStart).toBeUndefined();
  });
  it('a book without poems prints byte for byte the same whatever it says', () => {
    for (const f of fixtures('legacy').filter((x) => Array.isArray(x.book.sections)).slice(0, 4)) {
      const secs = (f.book.sections as Rec[]).map((s) => ({ ...s, mode: 'prose' }));
      const base = { ...f.book, sections: secs };
      expect(html({ ...base, printPoemStart: 'follow' }), f.name).toBe(html(base));
    }
  }, 120_000);
});
