import { beforeAll, describe, expect, it } from 'vitest';
import { loadClosure, type Closure } from '../src/closure/index';
import catalog from './fixtures/store-ebook-catalog.json';

/* Store publishing checks, slices 2-4 (client/index.html BEUK:ebookcheck): the guard that keeps every store's words
   true. The catalogue (fixtures/store-ebook-catalog.json) holds each quote as captured from the store's own page on
   2026-12-14 and checked character for character against it. Any quote EBOOK_RULES shows a writer, other than slice 1's
   KDP eBook quotes (kdp-e-NN and tools.md sections, pinned word for word by ebook-kdp.test.ts), must be a catalogue
   quote under the same research id and the same source URL: word for word, or its beginning cut short with " …". And a
   line's severity word must be one the store's own words earn (the spec's §3): "will block" needs a blocking phrase in
   a quote, "may get a warning" a may / quality-notice phrase, "recommended" a recommending word, and "not stated"
   must not hide a blocking phrase. A rule that is not in the catalogue is not shown: re-capture the page first. */

type Entry = { id: string; rule: string; store: string; status: string; url: string; page: string; quote: string; words: string; mappingInferred: boolean };
type Ref = { id: string; src: string; at?: string; quote: string };
type Line = { id: string; sev: string; rules: Ref[] };
type Table = { id: string; sources: Record<string, { url: string; label: string }>; lines: Line[]; tell?: Line[]; previewer?: { sev: string; rules: Ref[] } };

const entries = (catalog as { entries: Entry[] }).entries;

/* Each catalogue store's own sites. Kobo's EPUB guidelines are its GitHub repository, that one path only. */
const SITES: Record<string, RegExp> = {
  apple: /^https:\/\/(help\.apple\.com|itunespartner\.apple\.com)\//,
  googleplay: /^https:\/\/support\.google\.com\/books\//,
  kobo: /^https:\/\/(kobowritinglife\.zendesk\.com\/|github\.com\/kobolabs\/epub-spec$)/,
  nook: /^https?:\/\/(help-press\.barnesandnoble\.com|www2\.nookassets\.com)\//,
  d2d: /^https:\/\/(www\.)?draft2digital\.com\//,
  'kdp-listing': /^https:\/\/kdp\.amazon\.com\//,
  goodreads: /^https:\/\/help\.goodreads\.com\//,
  isbn: /^https:\/\/(kdp\.amazon\.com|help\.goodreads\.com|(www\.)?isbn-international\.org)\//,
};
/* B&N links its interior quick guide only by http (raw capture of its help pages); every other source is https */
const HTTP_OK = new Set(['http://www2.nookassets.com/npassets-spb/pod/resources/interior-file-preparation-quick-guide-v1.pdf']);

/* §3's mapping, as phrases. A blocking phrase preceded by "may " is a warning's ("may not be accepted"). */
const BLOCK = [/\breject(ed|ion|s)?\b/, /(?<!may )\bnot (be )?accepted\b/, /\bdo(es)? not accept\b/, /\bno longer accept/, /\bwon['’]t (allow|accept)\b/, /(?<!may be )\bnot allowed\b/,
  /\bprohibited\b/, /\bfails? (the )?conversion\b/, /\bwill prevent\b/, /\bcritical issue/, /(?<!may be )\bremoved from sale\b/, /\brequired before\b/, /\bmust select\b/];
const WARN = [/\bquality (warning|notice)/, /\bmay\b/, /\breserves the right\b/];
const REC = [/\brecommend/, /\bshould\b/, /\bideal/, /\bbest\b/, /\bprefer/, /\badvise/, /\bencourag/, /\brule of thumb\b/];
const has = (res: RegExp[], text: string) => res.some((re) => re.test(text));

/* Slice 1's own quotes, pinned elsewhere: KDP's eBook rules and tools.md sections. */
const SLICE1 = /^(kdp-e-\d+|tools-\w+)$/;

function quoteFaults(storeId: string, T: Table): string[] {
  const bad: string[] = [];
  const check = (where: string, refs: Ref[], sev: string) => {
    for (const q of refs) {
      if (SLICE1.test(q.id)) continue;
      const src = T.sources[q.src];
      if (!src) { bad.push(`${storeId} ${where}: ${q.id} cites unknown source ${q.src}`); continue; }
      const cut = q.quote.endsWith(' …');
      const words = cut ? q.quote.slice(0, -2) : q.quote;
      if (words.includes('…')) bad.push(`${storeId} ${where}: ${q.id} stitches quotes`);
      const match = entries.find((e) => (e.id === q.id || e.rule === q.id) && e.url === src.url && (cut ? e.quote.startsWith(words) : e.quote === q.quote));
      if (!match) bad.push(`${storeId} ${where}: ${q.id} is not a catalogue quote from ${src.url}: "${q.quote.slice(0, 80)}"`);
    }
    if (!sev) return;
    const text = refs.map((q) => q.quote.toLowerCase()).join(' \n ');
    if (refs.every((q) => SLICE1.test(q.id))) return;
    if (sev === 'block' && !has(BLOCK, text)) bad.push(`${storeId} ${where}: "will block" but no quote says so`);
    if (sev === 'warn' && !has(WARN, text)) bad.push(`${storeId} ${where}: "may get a warning" but no quote says so`);
    if (sev === 'rec' && !has(REC, text)) bad.push(`${storeId} ${where}: "recommended" but no quote recommends`);
    if (sev === 'ns' && has(BLOCK, text)) bad.push(`${storeId} ${where}: "not stated" but a quote states a block`);
  };
  T.lines.forEach((L) => check('line ' + L.id, L.rules, L.sev));
  (T.tell || []).forEach((x) => check('tell ' + x.id, x.rules, x.sev));
  if (T.previewer) check('previewer', T.previewer.rules, '');
  return bad;
}

describe('store.ebook.catalog', () => {
  let c: Closure;
  beforeAll(async () => { c = await loadClosure(); });

  it('every catalogue entry is a whole, sourced quote from its store’s own site', () => {
    const bad: string[] = [];
    for (const e of entries) {
      const site = SITES[e.store];
      if (!site) bad.push(`${e.id}: unknown store ${e.store}`);
      else if (!site.test(e.url)) bad.push(`${e.id}: ${e.url} is not ${e.store}'s site`);
      if (!e.url.startsWith('https://') && !HTTP_OK.has(e.url)) bad.push(`${e.id}: not https`);
      if (!e.quote.trim() || e.quote.includes('…')) bad.push(`${e.id}: empty or stitched quote`);
      if (!/^(apple|google|kobo|bn|d2d|meta-kdp|meta-gr|meta-isbn|new-[a-z0-9]+|note-[a-z0-9]+)-\d+/.test(e.id)) bad.push(`${e.id}: not a research id`);
    }
    expect(bad).toEqual([]);
    expect(entries.length).toBe(458);
  });

  it('every quote the eBook report shows, beyond slice 1’s KDP rules, is a catalogue quote with a severity its words earn', () => {
    // every table, a store's card or not (a guidance block such as Goodreads' is a table no card shows), and every card
    // its own table
    const rules = c.api.EBOOK_RULES as unknown as Record<string, Table>;
    expect(c.api.EBOOK_STORE_IDS.filter((id) => !rules[id])).toEqual([]);
    const bad = Object.keys(rules).flatMap((id) => quoteFaults(id, rules[id]!));
    expect(bad).toEqual([]);
  });

  it('refuses a quote the catalogue does not hold, a quote from another page, a stitched one and an unearned severity', () => {
    const real = entries.find((e) => e.id === 'apple-21')!;
    const T = (line: Line, url = real.url): Table => ({ id: 'apple', sources: { AG: { url, label: 'Asset Guide' } }, lines: [line] });
    // the real quote, its own page, a severity its words earn ("cannot" states no consequence: not stated)
    expect(quoteFaults('apple', T({ id: 'px', sev: 'ns', rules: [{ id: 'apple-21', src: 'AG', quote: real.quote }] }))).toEqual([]);
    // cut short at the end only
    expect(quoteFaults('apple', T({ id: 'px', sev: 'ns', rules: [{ id: 'apple-21', src: 'AG', quote: real.quote.slice(0, 30) + ' …' }] }))).toEqual([]);
    // a reworded quote, a quote from another page, a stitched one, a quote under another id
    expect(quoteFaults('apple', T({ id: 'px', sev: 'ns', rules: [{ id: 'apple-21', src: 'AG', quote: real.quote.replace('5.6', '6') }] }))).toHaveLength(1);
    expect(quoteFaults('apple', T({ id: 'px', sev: 'ns', rules: [{ id: 'apple-21', src: 'AG', quote: real.quote }] }, 'https://support.apple.com/x'))).toHaveLength(1);
    expect(quoteFaults('apple', T({ id: 'px', sev: 'ns', rules: [{ id: 'apple-21', src: 'AG', quote: real.quote.slice(0, 20) + ' … ' + real.quote.slice(30) }] }))).toHaveLength(2);
    expect(quoteFaults('apple', T({ id: 'px', sev: 'ns', rules: [{ id: 'apple-22', src: 'AG', quote: real.quote }] }))).toHaveLength(1);
    // "will block" on words that block nothing; "recommended" on a must
    expect(quoteFaults('apple', T({ id: 'px', sev: 'block', rules: [{ id: 'apple-21', src: 'AG', quote: real.quote }] }))).toEqual(['apple line px: "will block" but no quote says so']);
    expect(quoteFaults('apple', T({ id: 'px', sev: 'rec', rules: [{ id: 'apple-21', src: 'AG', quote: real.quote }] }))).toEqual(['apple line px: "recommended" but no quote recommends']);
  });

  it('reads the §3 words as the spec maps them', () => {
    expect(has(BLOCK, 'files that do not meet these requirements will be rejected')).toBe(true);
    expect(has(BLOCK, 'files over 90 mb may not be accepted')).toBe(false);
    expect(has(WARN, 'files over 90 mb may not be accepted')).toBe(true);
    expect(has(BLOCK, 'the title may be removed from sale')).toBe(false);
    expect(has(BLOCK, 'any critical issue will result in the book being removed from sale')).toBe(true);
    expect(has(REC, 'we strongly recommend jpeg')).toBe(true);
  });
});
