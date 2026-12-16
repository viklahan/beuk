import 'fake-indexeddb/auto';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
// @ts-expect-error — a plain .mjs build script, no types
import { buildTestModule } from '../scripts/extract-closure.mjs';
import { ORACLE_STUBS } from './import-oracle';
import { loadMammoth } from './vendor';
import markup from '../src/generated/import-markup.json';

/* MEASUREMENT, NOT A GATE. Beuk's import against Beuk Valhalla's answer key (viklahan/beuk-valhalla, generator 1.1.0):
   one book per language, each in seven formats, with a manifest.json that holds what the book says (each section's
   heading and canonical text in NFC, the footnotes, the word counts by Intl.Segmenter in the book's own language).

   Each file is read by 1.0's own readImportFile, as import-cross-format-meridian.test.ts reads the Meridian Ledger, and
   the book's text (irTallyLast().book.text, the tally's own side of the book) is set against the manifest's:
     - letters: every code point that is a letter, a mark or a digit (\p{L}\p{M}\p{N}), both sides in NFC, as a multiset;
     - words: Intl.Segmenter(bcp47, word), its word-like segments, both sides in NFC, as a multiset.
   Missing = in the answer key and not in the book; extra = in the book and not in the key. Both are reported with the
   commonest items, and nothing here says why: a label word the book draws itself ("Chapter"), a list's number or a
   note's mark differ by design in every language alike; what differs in one script and not in the others is the
   finding. The NFD specimen (Appendix B) is checked separately: kept to the code point, or not.

   It asserts only that each import ran and gave a book. The corpus is not in the repo: BEUK_VALHALLA names the folder
   (<lang>/book-<lang>.<format> + manifest.json, as `valhalla generate` writes it); BEUK_VALHALLA_LANGS picks languages
   (comma-separated); BEUK_VALHALLA_OUT names a folder for the full measurement (summary.tsv + one JSON per book). */

type Rec = Record<string, unknown>;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
createRequire(import.meta.url)('../../client/assets/vendor/jszip.min.js');
const HTML = readFileSync(path.join(import.meta.dirname, '..', '..', 'client', 'index.html'), 'utf8');
const DIR = process.env.BEUK_VALHALLA || '';
const OUT = process.env.BEUK_VALHALLA_OUT || '';
const FORMATS = ['docx', 'rtf', 'odt', 'html', 'md', 'txt', 'epub'];
const LANGS = !DIR || !existsSync(DIR) ? [] : (process.env.BEUK_VALHALLA_LANGS ? process.env.BEUK_VALHALLA_LANGS.split(',') : readdirSync(DIR).filter((d) => existsSync(path.join(DIR, d, 'manifest.json'))).sort());

type Api = Record<string, (...a: unknown[]) => unknown>;
let make: (env: Rec) => { api: Api };
const noop = () => undefined;
function env(): Rec {
  const e: Rec = { state: {}, toast: noop, samplePicsRequire: async () => undefined, JSZip: (globalThis as Rec).JSZip, t, UI_STRINGS: {}, getUiLang: () => 'en',
    uiLangState: { lang: 'en' }, fmtDateIntl: (d: Date) => d.toISOString(), icons: noop, cloudConfirm: async () => true, cloud: { user: null, available: false, shelf: [] },
    net: { online: false }, apiFetch: async () => null, cloudDirty: false, $: (id: string) => document.getElementById(id), document: globalThis.document, window: globalThis,
    mammoth: (globalThis as Rec).mammoth };
  for (const n of [...ORACLE_STUBS, 'cloudHeartbeat', 'localMarkDirty', 'cloudAutosaveTick', 'renderShelfList', 'cloudLoadShelf']) if (!(n in e)) e[n] = noop;
  return e;
}

type Manifest = { bcp47: string; title: string; direction: string; scripts: string[];
  sections: { id: string; heading: string; numberLabel: string; canonicalPlainText: string }[];
  footnotes: { text: string }[];
  normalizationSpecimens: { id: string; nfcText: string; nfdText: string }[] };

const LETTER = /[\p{L}\p{M}\p{N}]/u;
const cp = (c: string) => 'U+' + c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0');
function bag(items: string[]): Map<string, number> { const m = new Map<string, number>(); for (const x of items) m.set(x, (m.get(x) || 0) + 1); return m; }
function minus(a: Map<string, number>, b: Map<string, number>): [string, number][] {
  const out: [string, number][] = [];
  for (const [k, n] of a) { const d = n - (b.get(k) || 0); if (d > 0) out.push([k, d]); }
  return out.sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1));
}
const total = (l: [string, number][]) => l.reduce((s, x) => s + x[1], 0);
const lettersOf = (s: string) => Array.from(s.normalize('NFC')).filter((c) => LETTER.test(c));
function wordsOf(s: string, bcp47: string): string[] {
  const seg = new Intl.Segmenter(bcp47, { granularity: 'word' });
  return [...seg.segment(s.normalize('NFC'))].filter((x) => x.isWordLike).map((x) => x.segment);
}
function keyOf(m: Manifest): string {
  return [m.title, ...m.sections.flatMap((s) => [s.heading, s.canonicalPlainText]), ...m.footnotes.map((f) => f.text)].join('\n');
}

type Row = { lang: string; fmt: string; ms: number; error?: string; keyLetters: number; bookLetters: number; missingLetters: number; extraLetters: number;
  keyWords: number; bookWords: number; missingWords: number; extraWords: number; nfdKept: boolean | null;
  tally: { file: number; book: number; unaccounted: number; aside?: Record<string, number>; fileOnly?: string[]; bookOnly?: string[] } | null;
  topMissingLetters: string[]; topExtraLetters: string[]; topMissingWords: string[]; topExtraWords: string[] };
const rows: Row[] = [];

describe.skipIf(!LANGS.length)('MEASUREMENT (not a gate): Beuk\'s import against Valhalla\'s answer key, ' + LANGS.length + ' languages × ' + FORMATS.length + ' formats' + (LANGS.length ? '' : ' — SKIPPED: no corpus (set BEUK_VALHALLA to a `valhalla generate` folder)'), () => {
  beforeAll(async () => {
    loadMammoth();
    const epub = readFileSync(path.join(import.meta.dirname, '..', '..', 'src', 'book', 'epub', 'closure.ts'), 'utf8');
    const stubs = ORACLE_STUBS.filter((n) => !['applySampleBookSync', 'irOpenReport', 'bibleBookArrived', 'markWritingActivity', 'noteBookEdited'].includes(n));
    const roots = ['applyBookDoc', 'buildEmptyBook', 'readImportFile', 'irTallyLast'];
    const out = await buildTestModule(HTML, epub, { roots, supplied: [...new Set([...stubs, 'cloudHeartbeat', 'localMarkDirty', 'cloudAutosaveTick', 'renderShelfList', 'cloudLoadShelf'])], what: 'import-valhalla', fileReaders: ['bulkFileToData', 'samplePicB64'], prefix: 'IMPORT_VALHALLA', fn: 'createImportValhalla', title: "1.0's import against Valhalla's answer key (measurement only)" });
    const code = (out.code as string).replace(/^export (const|function) /gm, '$1 ') + '\nreturn createImportValhalla(env);';
    make = (e: Rec) => new Function('env', code)(e) as { api: Api };
  }, 600_000);

  for (const lang of LANGS) {
    it(lang + ': every format imported and measured', async () => {
      const m = JSON.parse(readFileSync(path.join(DIR, lang, 'manifest.json'), 'utf8')) as Manifest;
      const key = keyOf(m);
      const kL = bag(lettersOf(key));
      const kW = bag(wordsOf(key, m.bcp47));
      const nfd = (m.normalizationSpecimens || []).filter((s) => s.nfdText && s.nfdText !== s.nfcText);
      for (const fmt of FORMATS) {
        const name = `book-${lang}.${fmt}`;
        const file = path.join(DIR, lang, name);
        const t0 = Date.now();
        let bookText: string | null = null;
        const row: Row = { lang, fmt, ms: 0, keyLetters: total([...kL]), bookLetters: 0, missingLetters: 0, extraLetters: 0, keyWords: total([...kW]), bookWords: 0, missingWords: 0, extraWords: 0,
          nfdKept: null, tally: null, topMissingLetters: [], topExtraLetters: [], topMissingWords: [], topExtraWords: [] };
        try {
          document.body.innerHTML = markup.summary + markup.reopen + markup.report + markup.fileInput;
          const api = make(env()).api;
          api.applyBookDoc(api.buildEmptyBook());
          const bytes = readFileSync(file);
          const buf = () => { const ab = new ArrayBuffer(bytes.length); new Uint8Array(ab).set(bytes); return ab; };
          const rep = ((await api.readImportFile({ name, arrayBuffer: async () => buf(), text: async () => new TextDecoder('utf-8').decode(bytes) })) as () => { tally?: { file: number; book: number; unaccounted: number; aside: Record<string, number> } })();
          const last = api.irTallyLast() as { book: { text: string }; diff: { fileOnly: [string, number][]; bookOnly: [string, number][] } | null };
          const book = String(last.book.text);
          const side = (l: [string, number][] | undefined) => (l || []).slice(0, 12).map(([c, n]) => `${JSON.stringify(c)} ${cp(c)} ×${n}`);
          bookText = book;
          const bL = bag(lettersOf(book)), bW = bag(wordsOf(book, m.bcp47));
          const mL = minus(kL, bL), xL = minus(bL, kL), mW = minus(kW, bW), xW = minus(bW, kW);
          Object.assign(row, { bookLetters: total([...bL]), missingLetters: total(mL), extraLetters: total(xL), bookWords: total([...bW]), missingWords: total(mW), extraWords: total(xW),
            nfdKept: nfd.length ? nfd.every((s) => book.includes(s.nfdText)) : null,
            tally: rep && rep.tally ? { file: rep.tally.file, book: rep.tally.book, unaccounted: rep.tally.unaccounted, aside: rep.tally.aside, fileOnly: side(last.diff?.fileOnly), bookOnly: side(last.diff?.bookOnly) } : null,
            topMissingLetters: mL.slice(0, 12).map(([c, n]) => `${c} ${cp(c)} ×${n}`), topExtraLetters: xL.slice(0, 12).map(([c, n]) => `${c} ${cp(c)} ×${n}`),
            topMissingWords: mW.slice(0, 15).map(([w, n]) => `${w} ×${n}`), topExtraWords: xW.slice(0, 15).map(([w, n]) => `${w} ×${n}`) });
        } catch (e) {
          row.error = String(e instanceof Error ? e.stack || e.message : e).slice(0, 600);
        }
        row.ms = Date.now() - t0;
        rows.push(row);
        if (OUT) { mkdirSync(path.join(OUT, 'books'), { recursive: true }); writeFileSync(path.join(OUT, 'books', `${lang}-${fmt}.json`), JSON.stringify(row, null, 1)); }
        // the book's own text, beside its measurement (generated test prose, nobody's writing), so a difference can be read in place
        if (OUT && process.env.BEUK_VALHALLA_TEXT && bookText !== null) { mkdirSync(path.join(OUT, 'text'), { recursive: true }); writeFileSync(path.join(OUT, 'text', `${lang}-${fmt}.txt`), bookText); }
      }
      const mine = rows.filter((r) => r.lang === lang);
      expect(mine.filter((r) => r.error).map((r) => `${r.fmt}: ${r.error!.split('\n')[0]}`), lang + ': imports that threw').toEqual([]);
      expect(mine.filter((r) => !r.bookLetters).map((r) => r.fmt), lang + ': imports that gave an empty book').toEqual([]);
    }, 900_000);
  }

  it('writes the summary', () => {
    const head = ['lang', 'fmt', 'ms', 'keyLetters', 'bookLetters', 'missingLetters', 'extraLetters', 'keyWords', 'bookWords', 'missingWords', 'extraWords', 'nfdKept', 'tallyFile', 'tallyBook', 'tallyUnaccounted', 'error'];
    const tsv = [head.join('\t'), ...rows.map((r) => [r.lang, r.fmt, r.ms, r.keyLetters, r.bookLetters, r.missingLetters, r.extraLetters, r.keyWords, r.bookWords, r.missingWords, r.extraWords,
      r.nfdKept, r.tally?.file ?? '', r.tally?.book ?? '', r.tally?.unaccounted ?? '', r.error ? r.error.split('\n')[0] : ''].join('\t'))].join('\n');
    if (OUT) { mkdirSync(OUT, { recursive: true }); writeFileSync(path.join(OUT, 'summary.tsv'), tsv + '\n'); }
    expect(rows.length).toBe(LANGS.length * FORMATS.length);
  });
});
