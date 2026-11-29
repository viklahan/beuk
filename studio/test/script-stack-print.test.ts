import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { loadClosure, setClosureLang, setClosureT, type Closure } from '../src/closure/index';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { arriveForExport } from '../src/export/state';
import { exportSafe } from '../src/export/safe';
import { loadPrint, type PrintClosure } from '../src/print/print';
import { installStandIns, type Rec } from './across-fixture';

/* BEUK:scriptfonts — the print interior's font stacks follow the book (1.0's buildPrintHtml, through print's own
   module): the face of the book's own Indic script leads the script faces, the others follow in the default order.
   The print renderer's Chromium picks, per character, the first family in the stack that has it, so for a mark several
   faces cover (the danda U+0964/5) the stack order decides the face. An Arabic or Persian book leads with Amiri, an Urdu book with Noto Nastaliq Urdu (its own face, which the default stack does not name); a Hindi or Latin book keeps the default. */

type Api = PrintClosure['api'] & Rec;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
const DEFAULT = ['Noto Serif Devanagari', 'Amiri', 'Noto Serif Bengali', 'Noto Serif Tamil', 'Noto Serif Telugu', 'Noto Serif Gujarati', 'Noto Serif Kannada', 'Noto Serif Oriya', 'Noto Serif Malayalam', 'Noto Serif Gurmukhi'];
const stackOf = (fams: string[]) => fams.map((f) => `'${f}'`).join(', ');
const lead = (fam: string) => stackOf([fam, ...DEFAULT.filter((f) => f !== fam)]);

let c: Closure;
let pc: PrintClosure;
let a: Api;
beforeAll(async () => {
  installStandIns();
  c = await loadClosure();
  pc = await loadPrint();
  a = pc.api as Api;
  setClosureT(t);
  setClosureLang('en');
});

async function printHtmlFor(lang: string, text: string): Promise<string> {
  const book = c.api.buildEmptyBook() as Rec;
  const st = arriveForExport(c, structuredClone(book)) as unknown as Rec;
  exportSafe(c, st as never, book);
  pc.setState(st);
  (st.meta as Rec).language = lang;
  for (const s of (st.sections as Rec[]).filter((x) => x.kind === 'body')) s.content = text;
  await a.preparePrintPress();
  return String(pc.vars.buildPrintHtml());
}
const scriptStacks = (html: string) => [...html.matchAll(/font-family: ?([^;}"]*'Noto Serif Devanagari'[^;}"]*)/g)].map((m) => m[1]!);

describe('print interior: the script faces follow the book', () => {
  for (const [lang, want, text] of [
    ['bn', lead('Noto Serif Bengali'), 'যেহেতু মানব পরিবারের সকল সদস্যের সমান ও অবিচ্ছেদ্য অধিকারসমূহ।'],
    ['as', lead('Noto Serif Bengali'), 'যেহেতু মানব পরিবারের সকল সদস্যের সমান ও অবিচ্ছেদ্য অধিকারসমূহ।'],
    ['ta', lead('Noto Serif Tamil'), 'மனிதக் குடும்பத்தினைச் சேர்ந்த யாவரதும்'],
    ['pa', lead('Noto Serif Gurmukhi'), 'ਜਦ ਕਿ ਮਨੁੱਖੀ ਪਰਿਵਾਰ ਦੇ ਸਾਰੇ ਮੈਂਬਰਾਂ।'],
    ['hi', stackOf(DEFAULT), 'उस सुबह समुद्र शांत था।'],
    ['ar', lead('Amiri'), 'كان حارس المنارة العجوز'],
    ['fa', lead('Amiri'), 'می‌خواهم کتاب‌ها را بخوانم'],
    ['ur', lead('Noto Nastaliq Urdu'), 'یہ کتاب میری ہے'],
    ['en', stackOf(DEFAULT), 'The keeper climbed the stone steps.'],
  ] as const) {
    it(`${lang}: every stack in the print HTML lists the script faces as ${want.split(',')[0]} first`, async () => {
      const html = await printHtmlFor(lang, text);
      const stacks = scriptStacks(html);
      expect(stacks.length, lang + ': stacks found').toBeGreaterThan(0);
      for (const s of stacks) expect(s, lang).toContain(want);
    });
  }
});

/* BEUK:book-langs — feat/book-langs-indic6 (V, 2026-11-28): Telugu, Gujarati, Kannada, Odia, Malayalam and Punjabi
   (Gurmukhi) are book languages now. The print interior names the book's language on its <html> (so the renderer
   hyphenates and shapes for it) and leads with that language's own face. The text is the opening of each language's
   first sourced sample (tests/fixtures/book-lang-samples.json, Wikipedia, CC BY-SA 4.0). */
const SAMPLE_TEXT = (() => {
  const s = (JSON.parse(readFileSync(path.join(import.meta.dirname, '..', '..', 'tests', 'fixtures', 'book-lang-samples.json'), 'utf8')) as { samples: { id: string; text: string }[] }).samples;
  return (lang: string) => { const t = s.find((x) => x.id === `${lang}-1`)!.text.slice(0, 160); return t.slice(0, t.lastIndexOf(' ')); };
})();
describe('print interior: the six own-script book languages', () => {
  for (const [lang, fam] of [
    ['te', 'Noto Serif Telugu'], ['gu', 'Noto Serif Gujarati'], ['kn', 'Noto Serif Kannada'],
    ['or', 'Noto Serif Oriya'], ['ml', 'Noto Serif Malayalam'], ['pa', 'Noto Serif Gurmukhi'],
  ] as const) {
    it(`${lang}: the print HTML says lang="${lang}" and every stack leads with ${fam}`, async () => {
      expect(Object.keys(c.api.LANG_PACKS as Record<string, unknown>), lang + ' is a book language').toContain(lang);
      const html = await printHtmlFor(lang, SAMPLE_TEXT(lang));
      expect(html).toMatch(new RegExp(`^<!DOCTYPE html>\\n<html lang="${lang}"(?: dir="ltr")?>`));
      const stacks = scriptStacks(html);
      expect(stacks.length, lang + ': stacks found').toBeGreaterThan(0);
      for (const s of stacks) expect(s, lang).toContain(lead(fam));
    });
  }
});
