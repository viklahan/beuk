import 'fake-indexeddb/auto';
import { createHash } from 'node:crypto';
import { stripTocLinks, tocLinkBytes } from './toc-links-strip';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { loadClosure, setClosureLang, setClosureT, type Closure, type EpubFile } from '../src/closure/index';
import { arriveForExport } from '../src/export/state';
import { exportSafe } from '../src/export/safe';
import { loadPrint, type PrintClosure } from '../src/print/print';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { installStandIns } from './across-fixture';
import { fixtures } from './fixtures';
import { stripTocNumbers } from './toc-numbers-strip';
import { stripWholeTitles } from './whole-titles-strip';

/* BEUK:finetune — "Standard" changes nothing. The Typography Studio's Fine-tune (theme.titleScale, theme.titleTracking)
   emits its rules only for a value that is not standard; for "standard", for the field absent, and for any value that is
   not one of the three steps, every file Beuk makes is byte for byte what main made before the feature existed.

   fixtures/fine-tune/main.json holds, recorded on main e699cb82 BEFORE the feature (BEUK_FINETUNE_RECORD=1), the sha256 of:
   - buildBookCss for the EPUB and print scope (""), the preview's (".fc-page") and the print view's (".piv-book"), for
     every preset theme in each of the four chapter header styles, with and without a header design (the theme
     creator's), in a left-to-right and a right-to-left book;
   - the Word export's styles.xml for every preset theme, and every part of the Word export, the client-side EPUB
     package (epubFiles, the generic and the KDP preset) and the print interior's HTML (buildPrintHtml) for three real
     fixture books.
   This file checks the current code against it for the field absent, "standard", and values that are not steps.
   The server's EPUB keeps its own byte-for-byte pins (tests/fixtures/epub-parity, tests/book-epub-parity.test.ts). */

type Rec = Record<string, unknown>;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
const DIR = path.join(import.meta.dirname, 'fixtures', 'fine-tune');
const MAIN = path.join(DIR, 'main.json');
const RECORD = process.env.BEUK_FINETUNE_RECORD === '1';
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

let c: Closure;
let pc: PrintClosure;
beforeAll(async () => {
  installStandIns();
  c = await loadClosure();
  pc = await loadPrint();
  setClosureT(t);
  setClosureLang('en');
}, 180_000);

type Api = Record<string, (...a: unknown[]) => unknown>;
const api = () => c.api as unknown as Api;
const fixture = (name: string): Rec => structuredClone(fixtures('all').find((f) => f.name === name)!.book);
/** 1.0's state of `book` as the export builds it (arriveForExport, then the export's corrections), set into the closure
 *  and into print's module. */
function on(book: Rec): Rec {
  const st = arriveForExport(c, structuredClone(book)) as unknown as Rec;
  exportSafe(c, st as never, book);
  c.setState(st as never);
  pc.setState(st);
  return st;
}
const STYLES = ['classic_centered', 'modern_stacked', 'editorial_left', 'ornate_framed'];
const SCOPES = ['', '.fc-page', '.piv-book'];
const BOOKS = ['real/bookbinders-letter', 'real/lantern-coast-book-one', 'real/salt-road-standalone'];
/** What the field may hold and still mean "standard": absent, the word itself, and values that are not one of the steps. */
const STANDARD_LIKE: (Rec | null)[] = [
  null,
  { titleScale: 'standard', titleTracking: 'standard' },
  { titleScale: 'huge', titleTracking: 'Tight' }, // "tight" is a step since 2026-12-08; its capital is not
  { kerning: 'on' }, // BEUK:finetune kerning: On, and anything that is not "off", writes nothing
  { kerning: 'OFF', titleTracking: 'standard' },
  { kerning: false },
  { kerning: ['off'] },
  { titleScale: 1.15, titleTracking: 0.07 },
  { titleScale: 'constructor', titleTracking: 'toString' },
  { titleScale: ['larger'], titleTracking: { wide: true } },
  { titleScale: 'Larger', titleTracking: ' wide' },
];
const withFine = (theme: Rec, fine: Rec | null): Rec => (fine ? Object.assign({}, theme, fine) : theme);

/** Every buildBookCss the matrix makes, by its name, for the theme fields `fine`. */
function cssMatrix(fine: Rec | null): Record<string, string> {
  const out: Record<string, string> = {};
  const base = fixture('real/bookbinders-letter');
  for (const p of c.api.PRESETS) {
    for (const style of STYLES) {
      for (const hd of [false, true]) {
        for (const lang of ['en', 'ar']) {
          const theme: Rec = withFine(Object.assign({}, p.theme as Rec, { headerStyle: style }), fine);
          if (hd) theme.header = { title: { size: 2.3 }, number: { size: 0.9 } };
          const book = Object.assign({}, base, { theme, activePreset: null, meta: Object.assign({}, base.meta as Rec, { language: lang }) });
          on(book);
          for (const sc of SCOPES) out[[p.id, style, hd ? 'hd' : '-', lang, sc || '(file)'].join(' ')] = sha(stripWholeTitles(c.api.buildBookCss(sc), sc));
        }
      }
    }
  }
  return out;
}
function docxStyles(fine: Rec | null): Record<string, string> {
  const out: Record<string, string> = {};
  const base = fixture('real/lantern-coast-book-one');
  for (const p of c.api.PRESETS) {
    on(Object.assign({}, base, { theme: withFine(Object.assign({}, p.theme as Rec), fine), activePreset: p.id }));
    out[p.id] = sha(String(api().buildDocxStylesXml!()));
  }
  return out;
}
async function files(fine: Rec | null): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const name of BOOKS) {
    const b = fixture(name);
    const book = Object.assign({}, b, { theme: withFine(Object.assign({}, (b.theme as Rec) || {}), fine) });
    on(book);
    for (const f of api().buildDocxFiles!() as EpubFile[]) out[name + ' docx ' + f.path] = sha(stripTocLinks(String(f.content))); // BEUK:toclinks
    // the package's modification time is the clock's (dcterms:modified), taken out as 1.0's own package compare does
    for (const preset of ['generic', 'kdp'])
      for (const f of c.api.epubFiles(preset))
        out[name + ' epub-' + preset + ' ' + f.path] = sha(typeof f.content === 'string' ? (f.path.endsWith('blitz.css') ? stripWholeTitles(f.content) : f.content).replace(/<meta property="dcterms:modified">[^<]*<\/meta>/, '') : Buffer.from(f.content as Uint8Array).toString('base64'));
    on(book);
    await (pc.api.preparePrintPress as () => Promise<unknown>)();
    // BEUK:typeset (V, 2026-12-25) — the one thing the print document gained since: the line that asks for fine
    // typesetting. It is there once, and with it taken out every byte is main's.
    const [before, after, ...more] = String(pc.vars.buildPrintHtml()).split('<meta name="beuk-typeset" content="{}"/>\n');
    expect(after !== undefined && more.length === 0, 'the fine typesetting line, once').toBe(true);
    out[name + ' print'] = sha(stripWholeTitles(stripTocNumbers(before! + after!)));
  }
  return out;
}

describe('Fine-tune: Standard is byte for byte what main made', () => {
  it.runIf(RECORD)('records main\'s outputs (BEUK_FINETUNE_RECORD=1, on main before the feature only)', async () => {
    mkdirSync(DIR, { recursive: true });
    const out = { css: cssMatrix(null), docxStyles: docxStyles(null), files: await files(null) };
    writeFileSync(MAIN, JSON.stringify(out, null, 2) + '\n');
    expect(Object.keys(out.css).length).toBe(c.api.PRESETS.length * STYLES.length * 2 * 2 * SCOPES.length);
  }, 600_000);

  it.skipIf(RECORD)('the book stylesheet (EPUB and print, preview, print view): every preset, header style, design and direction', () => {
    expect(existsSync(MAIN), 'the baseline recorded on main').toBe(true);
    const main = JSON.parse(readFileSync(MAIN, 'utf8')) as { css: Record<string, string> };
    for (const fine of STANDARD_LIKE) expect(cssMatrix(fine), JSON.stringify(fine)).toEqual(main.css);
  }, 600_000);

  it.skipIf(RECORD)('Word\'s styles.xml for every preset theme', () => {
    const main = JSON.parse(readFileSync(MAIN, 'utf8')) as { docxStyles: Record<string, string> };
    for (const fine of STANDARD_LIKE) expect(docxStyles(fine), JSON.stringify(fine)).toEqual(main.docxStyles);
  }, 300_000);

  it.skipIf(RECORD)('every file of the Word export, the EPUB package (generic, KDP) and the print interior, for three real books', async () => {
    const main = JSON.parse(readFileSync(MAIN, 'utf8')) as { files: Record<string, string> };
    for (const fine of STANDARD_LIKE) expect(await files(fine), JSON.stringify(fine)).toEqual(main.files);
  }, 600_000);

  it.skipIf(RECORD)('a step that is not Standard does reach them: the EPUB package\'s stylesheet and the CSS the print renderer receives', async () => {
    const b = fixture('real/lantern-coast-book-one');
    on(Object.assign({}, b, { theme: Object.assign({}, b.theme as Rec, { titleScale: 'larger', titleTracking: 'wide' }) }));
    const RULE = '.chapter-title { font-size: 2.128em; letter-spacing: 0.07em; }';
    for (const preset of ['generic', 'kdp']) expect(String(c.api.epubFiles(preset).find((f) => f.path === 'OEBPS/Styles/blitz.css')!.content).split('\n'), preset).toContain(RULE);
    await (pc.api.preparePrintPress as () => Promise<unknown>)();
    const html = String(pc.vars.buildPrintHtml());
    const css = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');
    expect(css.split('\n')).toContain(RULE);
    expect(css.split('\n')).toContain('.ch-editorial_left .chapter-title { font-size: 2.358em; }');
  }, 300_000);
});
