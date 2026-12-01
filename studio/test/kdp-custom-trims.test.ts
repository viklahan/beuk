import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { loadClosure, setClosureLang, setClosureT, type Closure, type StoreAudit } from '../src/closure/index';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { arriveForExport } from '../src/export/state';
import { exportSafe } from '../src/export/safe';
import { loadPrint, type PrintClosure } from '../src/print/print';
import { installCanvas } from './print-fixture';
import { docSection, expectBlanketSignoff } from './signoff-doc';

/* BEUK:kdpcustom (2026-11-30). Since KDP's paperback custom trim range (4–8.5 × 6–11.69 in, KDP help G201834180) went
   into the store check, six of Beuk's standard trims that KDP publishes no page range for pass KDP paperback as custom
   sizes: 4.25 × 7, 5 × 7, A5 (5.83 × 8.27), 7 × 9, 6.63 × 10.25 and 8 × 8 in. The trim grid's notes and the print
   preflight still said KDP did not print them. Now each line says what each store does with the size, as the store
   check reads it: KDP takes the six as custom sizes, paperback only (never hardcover: KDP states no hardcover custom
   range); IngramSpark's trim size matrix lists five of them (7 × 9 in only fits its custom-trim range); 11 × 8.5 in is
   IngramSpark's alone; and 10 × 8 in is in neither store's matrix nor inside either custom range (both stop at 8.5 in
   wide), so nothing says a store prints it. KDP's custom range is the same for every paper, so its verdict says so and
   not "for this paper". And the trim table's KDP page range (the print preflight's "pages.range" reads it) is the one
   Store-ready reads (STORE_RULES.kdp, paperback, black ink on white paper: KDP help GVBQ3CMEQW3W2VL6): five trims
   said 24–828 where KDP publishes 24–800 (8.25 × 6, 8.25 × 8.25), 24–590 (8.5 × 8.5, 8.5 × 11) and 24–780 (A4).
   The new words: English and UNSIGNED drafts in the 14 other interface languages, listed in
   docs/strings-pending-signoff.md. */

type Rec = Record<string, unknown>;
type Api = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
let c: Closure;
let pc: PrintClosure;
beforeAll(async () => {
  c = await loadClosure();
  pc = await loadPrint();
  setClosureT(t);
  setClosureLang('en');
  installCanvas();
});
const SIX = ['4.25x7', '5x7', '5.83x8.27', '7x9', '6.63x10.25', '8x8'];
const PARA = 'The tide came in over the mud flats and the gulls rose all at once, crying over the harbour while the ferry sounded its horn twice for the far shore.';
function book(trim: string, paras = 30): Rec {
  const b = structuredClone((c.api as Api).buildEmptyBook()) as Rec;
  const ch = (b.sections as Rec[]).find((s) => s.type === 'chapter')!;
  ch.title = 'One';
  ch.content = Array.from({ length: paras }, () => PARA).join('\n\n');
  b.printTrim = trim;
  return b;
}
function stateOf(b: Rec, into: { setState: (s: never) => void }): Rec {
  const st = arriveForExport(c, structuredClone(b)) as unknown as Rec;
  exportSafe(c, st as never, b);
  into.setState(st as never);
  return st;
}
const note = (id: string) => ((c.api as Api).TRIM_SIZES as { id: string; note: string }[]).find((x) => x.id === id)!.note;
/** The print preflight's text for a book at `trim`, as 1.0's runPrintPreflight writes it (print's module). */
function preflight(trim: string, paras?: number): string {
  let box = document.getElementById('preflightResults');
  if (!box) {
    document.body.insertAdjacentHTML('beforeend', '<div id="preflightResults" style="display:none;"></div>');
    box = document.getElementById('preflightResults')!;
  }
  box.innerHTML = '';
  stateOf(book(trim, paras), pc);
  (pc.api as Api).runPrintPreflight();
  return box.textContent || '';
}
function verdict(trim: string, store: string, binding = 'paperback'): readonly [string, string] {
  const st = stateOf(book(trim), c);
  st.printTrim = trim;
  (c.api as Api).storeUi.server = null;
  const r = ((c.api as Api).storeAudit({ store, binding, ink: 'bw_white', attestSpine: false }) as StoreAudit).groups.interior.find((x) => x.id === 'trim')!;
  return [r.status, r.evidence] as const;
}
const SAYS_NO_KDP = /KDP doesn['’]t print|KDP does not print|not printed by KDP|Neither KDP/;

describe("the six trims KDP takes as custom paperback sizes", () => {
  it('for each of the six, the trim grid note and the print preflight never say KDP does not print it, and say KDP takes it as a custom size', () => {
    for (const id of SIX) {
      expect(note(id), id).not.toMatch(SAYS_NO_KDP);
      expect(note(id), id).toMatch(/KDP/);
      expect(note(id), id).toMatch(/custom size/);
      const text = preflight(id);
      expect(text, id).toContain(t('preflight.kdpCustomNote'));
      expect(text, id).not.toContain(t('preflight.kdpTrimNote'));
      expect(text, id).not.toMatch(SAYS_NO_KDP);
      // and the store check agrees: KDP paperback passes it as a custom size; KDP hardcover does not take it
      expect(verdict(id, 'kdp'), id).toEqual(['pass', t('store.c.trim.okCustomAny', { trim: (pc.api as Api).trimSize(id).label, store: 'Amazon KDP', range: '4–8.5 × 6–11.69 in' })]);
      expect(verdict(id, 'kdp', 'hardcover')[0], id).toBe('fail');
    }
  });

  it('each grid note names a store only where the store check passes the size there (on white paper, paperback)', () => {
    const unlisted = ((c.api as Api).TRIM_SIZES as { id: string; kdp: unknown }[]).filter((x) => !x.kdp).map((x) => x.id).sort();
    expect(unlisted).toEqual([...SIX, '10x8', '11x8.5'].sort());
    for (const id of unlisted) {
      const n = note(id);
      const kdp = verdict(id, 'kdp')[0] === 'pass';
      const is = verdict(id, 'ingramspark')[0] === 'pass';
      expect(kdp, id + ' KDP: ' + n).toBe(SIX.includes(id));
      expect(/KDP/.test(n) && !/not printed by KDP/.test(n), id + ': ' + n).toBe(kdp);
      if (id !== '11x8.5') expect(/IngramSpark/.test(n) && !/or IngramSpark/.test(n), id + ': ' + n).toBe(is); // 11 × 8.5: IngramSpark prints it on premium colour only
    }
    expect(note('10x8')).toMatch(/not printed by KDP or IngramSpark/);
    expect(preflight('10x8')).toContain(t('preflight.noStoreTrimNote'));
    expect(note('11x8.5')).toMatch(/IngramSpark/);
    expect(preflight('11x8.5')).toContain(t('preflight.kdpTrimNote'));
    expect(verdict('11x8.5', 'kdp')[0]).toBe('fail');
  });

  it("7 × 9 and 10 × 8 in: the notes say what Store-ready says of IngramSpark (neither is one of its standard trims)", () => {
    const is = (c.api as Api).STORE_RULES.ingramspark.bindings as Record<string, { trims: { w: number; h: number }[] }>;
    for (const id of ['7x9', '10x8']) {
      const tr = (c.api as Api).trimSize(id) as { w: number; h: number };
      for (const b of ['paperback', 'hardcover']) expect((c.api as Api).storeMatchTrim(is[b]!.trims, tr), id + ' ' + b).toBeNull();
    }
    // 7 × 9: inside IngramSpark's custom-trim range for white paper, and the note says custom
    expect(verdict('7x9', 'ingramspark')).toEqual(['pass', t('store.c.trim.okCustom', { trim: '7 × 9 in', store: 'IngramSpark', range: '4–8.5 × 6–11 in' })]);
    expect(note('7x9')).toMatch(/a custom size at IngramSpark/);
    // 10 × 8: Store-ready fails it at IngramSpark, and the note names no store that prints it
    expect(verdict('10x8', 'ingramspark')[0]).toBe('fail');
    expect(note('10x8')).not.toMatch(/· IngramSpark/);
  });

  it("the trim table's KDP page range is Store-ready's (KDP paperback, black ink on white paper), trim for trim", () => {
    const kdp = (c.api as Api).STORE_RULES.kdp.bindings.paperback.trims as { w: number; h: number; pages: Record<string, [number, number] | null> }[];
    const sizes = (c.api as Api).TRIM_SIZES as { id: string; w: number; h: number; kdp: { min: number; max: number } | null }[];
    const differ: string[] = [];
    for (const x of sizes) {
      const hit = (c.api as Api).storeMatchTrim(kdp, x) as (typeof kdp)[number] | null;
      const want = hit && hit.pages.bw_white ? { min: hit.pages.bw_white[0], max: hit.pages.bw_white[1] } : null;
      if (JSON.stringify(x.kdp) !== JSON.stringify(want)) differ.push(x.id + ': table ' + JSON.stringify(x.kdp) + ', Store-ready ' + JSON.stringify(want));
    }
    expect(differ).toEqual([]);
    // the five that said 24–828 before
    const max = (id: string) => sizes.find((x) => x.id === id)!.kdp!.max;
    expect(['8.25x6', '8.25x8.25', '8.5x8.5', '8.5x11', '8.27x11.69'].map(max)).toEqual([800, 800, 590, 590, 780]);
  });

  it("IngramSpark's per-paper custom verdict keeps saying \"for this paper\"; KDP's says its range is the same for every paper", () => {
    expect(verdict('custom-5.3x7.9in', 'ingramspark')[1]).toBe(t('store.c.trim.okCustom', { trim: '5.3 × 7.9 in', store: 'IngramSpark', range: '4–8.5 × 6–11 in' }));
    const k = verdict('custom-5.3x7.9in', 'kdp')[1];
    expect(k).toBe(t('store.c.trim.okCustomAny', { trim: '5.3 × 7.9 in', store: 'Amazon KDP', range: '4–8.5 × 6–11.69 in' }));
    expect(k).not.toContain('for this paper');
  });
});

/* BEUK:wordspacing (2026-12-01): the preflight's clean line said "the page count sits inside KDP's range for this trim"
   for every trim, though the page count is checked only against a KDP range Beuk has (TRIM_SIZES[].kdp). Where there is
   none it now says the page count was not checked against one; where there is one it says what it said. */
describe("the print preflight's clean line says only what was checked", () => {
  it("a trim with no KDP page range: the clean line does not claim one; a trim with one: as before", () => {
    const none = [...SIX, '10x8', '11x8.5', 'custom-5.3x7.9in'];
    for (const id of none) {
      const text = preflight(id);
      expect(text, id + ': the book is clean here, so the line is shown').toContain(t('preflight.clean'));
      expect(text, id).toContain(t('preflight.cleanSubNoRange'));
      expect(text, id).not.toContain(t('preflight.cleanSub'));
      expect(text, id).not.toMatch(/inside KDP's range/);
    }
    // a book long enough for KDP's 24-page minimum (the 30-paragraph book is about 4 pages), so the range is checked and holds
    for (const id of ['6x9', '5x8']) {
      const text = preflight(id, 240);
      expect(text, id).toContain(t('preflight.clean'));
      expect(text, id).toContain(t('preflight.cleanSub'));
      expect(text, id).not.toContain(t('preflight.cleanSubNoRange'));
    }
  });
  it('every interface language has preflight.cleanSubNoRange as text of its own, and section 26 lists it as an UNSIGNED draft', () => {
    const enPack = pack('en');
    for (const code of meta.order) {
      const p = pack(code);
      expect(typeof p['preflight.cleanSubNoRange'] === 'string' && p['preflight.cleanSubNoRange'] !== '', code).toBe(true);
      if (code !== 'en') expect(p['preflight.cleanSubNoRange'], code).not.toBe(enPack['preflight.cleanSubNoRange']);
      expect(p['preflight.cleanSubNoRange'], code).not.toMatch(/KDP/);
    }
    const doc = readFileSync(path.join(import.meta.dirname, '..', '..', 'docs', 'strings-pending-signoff.md'), 'utf8');
    const sec = doc.slice(doc.indexOf("## 26. The print preflight's clean line"));
    expect(sec.length).toBeGreaterThan(100);
    expect(sec).toContain('UNSIGNED');
    expect(sec).toContain('### `preflight.cleanSubNoRange`');
  });
});

/* ---- the words ---- */
const SRC = path.join(import.meta.dirname, '..', 'src');
const pack = (code: string) => JSON.parse(readFileSync(path.join(SRC, 'generated', 'packs', code + '.json'), 'utf8')) as Record<string, string>;
const holes = (s: string) => (s.match(/\{\w+\}/g) || []).sort();
const KEYS = ['store.c.trim.okCustomAny', 'preflight.kdpCustomNote', 'preflight.noStoreTrimNote'];

describe("KDP's custom paperback trims: the words", () => {
  it('every interface language has the three keys, as text of its own, with the English placeholders', () => {
    const enPack = pack('en');
    for (const code of meta.order) {
      const p = pack(code);
      for (const k of KEYS) {
        expect(typeof p[k] === 'string' && p[k] !== '', `${code} ${k}`).toBe(true);
        expect(holes(p[k]!), `${code} ${k}`).toEqual(holes(enPack[k]!));
        if (code !== 'en') expect(p[k], `${code} ${k}`).not.toBe(enPack[k]);
      }
    }
  });
  it("docs/strings-pending-signoff.md lists the three keys, records V's blanket sign-off (2026-12-01), and keeps the English-only trim notes open", () => {
    const doc = readFileSync(path.join(import.meta.dirname, '..', '..', 'docs', 'strings-pending-signoff.md'), 'utf8');
    const sec = docSection(doc, "KDP's custom paperback trims (");
    expectBlanketSignoff(sec, '2026-12-01');
    for (const k of KEYS) expect(sec, k).toContain('### `' + k + '`');
    // the sign-off covers the keys, not a decision to translate the seven changed TRIM_SIZES notes: that stays open
    expect(sec).toContain('OPEN question for V');
    expect(sec).toContain('Changed English-only notes (no key, no translation; for V to decide)');
    expect(doc).toContain('**Still open (not covered by the sign-off):**');
  });
});
