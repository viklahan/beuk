import 'fake-indexeddb/auto';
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
   faces cover (the danda U+0964/5) the stack order decides the face. An Arabic-script book (ar, fa, ur) leads with Amiri; a Hindi or Latin book keeps the default. */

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
    ['ur', lead('Amiri'), 'یہ کتاب میری ہے'],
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
