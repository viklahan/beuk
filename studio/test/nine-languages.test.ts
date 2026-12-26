import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { isLocalOnlyBookLang, isWhisperSupported } from '../src/dictation/languages';
import { loadClosure, setClosureLang, setClosureT, type Closure, type EpubFile } from '../src/closure/index';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { arriveForExport } from '../src/export/state';
import { exportSafe } from '../src/export/safe';
import { loadPrint, type PrintClosure } from '../src/print/print';
import { installStandIns, type Rec } from './across-fixture';

/* BEUK:nineindic (V, 2026-12-25) — Maithili, Konkani, Dogri, Bodo, Sanskrit, Kashmiri, Sindhi, Santali and Manipuri: a
   book in each keeps its language, direction, face and words through the Word export, the Markdown, the audiobook
   script and the print page. The EPUB, the faces' letters and the line breaks are tests/nine-languages.test.ts's; the
   text is tests/fixtures/nine-book-languages.json (its note says what it is). */
type Nine = { lang: string; title: string; texts: string[] };
const NINE = (JSON.parse(readFileSync(path.join(import.meta.dirname, '..', '..', 'tests', 'fixtures', 'nine-book-languages.json'), 'utf8')) as { languages: Nine[] }).languages;
type LangPack = { rtl?: boolean; joined?: boolean; words?: { chapter: string; contents?: string } };
type Api = PrintClosure['api'] & Rec;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
const FACE: Record<string, string> = { ks: 'Amiri', sd: 'Amiri', sat: 'Noto Sans Ol Chiki', 'mni-Mtei': 'Noto Sans Meetei Mayek' };

let c: Closure;
let pc: PrintClosure;
beforeAll(async () => {
  installStandIns();
  c = await loadClosure();
  pc = await loadPrint();
  setClosureT(t);
  setClosureLang('en');
}, 180_000);
const packs = () => c.api.LANG_PACKS as Record<string, LangPack>;

/** A book of a contents page and two chapters: one with a number and a title, one whose title is its label again. */
function stateIn(lang: string, title: string, texts: string[], bare: string): Rec {
  const book = c.api.buildEmptyBook() as Rec;
  const st = arriveForExport(c, structuredClone(book)) as unknown as Rec;
  exportSafe(c, st as never, book);
  Object.assign(st.meta as Rec, { language: lang, title, author: '' });
  const mk = (c.api as unknown as { mkSection: (k: string, ty: string, ti: string, x?: Rec) => Rec }).mkSection;
  st.sections = [mk('front', 'toc', 'Contents'), mk('body', 'chapter', title, { number: '1', content: texts.join('\n\n') }), mk('body', 'chapter', bare, { number: '2', content: texts[0] })];
  return st;
}
const word = (files: EpubFile[], p: string) => String(files.find((f) => f.path === p)!.content);

describe('the nine book languages of 2026-12-25', () => {
  for (const { lang, title, texts } of NINE) {
    it(`${lang}: Word, Markdown and the audiobook script say the chapter and the contents in the book's words, and Word is told the language and direction`, () => {
      const p = packs()[lang]!, chapter = p.words!.chapter, contents = p.words!.contents ?? 'Contents';
      c.setState(stateIn(lang, title, texts, `${chapter} 2`) as never);
      const api = c.api as unknown as { buildDocxFiles: () => EpubFile[]; buildMarkdown: () => string };
      const files = api.buildDocxFiles(), doc = word(files, 'word/document.xml'), styles = word(files, 'word/styles.xml');
      expect(doc).toContain(`>${chapter} 1: ${title}<`);
      expect(doc).toContain(`>${contents}<`);
      expect(doc.split(`>${chapter} 2<`).length - 1, 'a chapter whose title is its label stands once').toBeGreaterThan(0);
      expect(doc).not.toContain(`${chapter} 2: ${chapter} 2`);
      expect(doc).not.toContain('Chapter ');
      expect(styles).toContain(`<w:lang w:val="${lang}" w:bidi="${lang}"/>`);
      expect(styles.includes('<w:bidi/>'), 'right to left').toBe(!!p.rtl);
      const md = api.buildMarkdown();
      expect(md).toContain(`## ${chapter} 1: ${title}`);
      expect(md).toContain(`## ${contents}`);
    });

    it(`${lang}: the print page says the language and direction, leads with its face, and spaces no joined letters`, async () => {
      const p = packs()[lang]!;
      pc.setState(stateIn(lang, title, texts, `${p.words!.chapter} 2`));
      const a = pc.api as Api;
      await a.preparePrintPress();
      const html = String(pc.vars.buildPrintHtml());
      expect(html).toMatch(new RegExp(`^<!DOCTYPE html>\\n<html lang="${lang}"${p.rtl ? ' dir="rtl"' : '(?: dir="ltr")?'}>`));
      const stacks = [...html.matchAll(/font-family: ?([^;}"]*'Noto Serif Devanagari'[^;}"]*)/g)].map((m) => m[1]!);
      expect(stacks.length).toBeGreaterThan(0);
      for (const s of stacks) expect(s.split(', ').find((f) => /'(?:Noto S|Amiri)/.test(f)), 'the first script face').toBe(`'${FACE[lang] ?? 'Noto Serif Devanagari'}'`);
      expect(html).toContain(`<p class="chapter-number">${p.words!.chapter} 1</p>`);
      expect(html.includes('.chapter-number, .part-kicker, .vol-kicker'), 'the unspaced labels').toBe(!!p.joined);
      expect(html.includes('letter-spacing: 0; text-transform: uppercase; color: #555;'), 'the running head').toBe(!!p.joined);
    });
  }

  it('every other book language prints what it printed: English words, no word of its language to Word, no rule more', () => {
    for (const lang of Object.keys(packs()).filter((l) => !NINE.some((n) => n.lang === l))) {
      c.setState(stateIn(lang, 'T', ['x'], 'Chapter 2') as never);
      const files = (c.api as unknown as { buildDocxFiles: () => EpubFile[] }).buildDocxFiles();
      expect(word(files, 'word/document.xml'), lang).toContain('>Chapter 1: T<');
      expect(word(files, 'word/document.xml'), lang).toContain('>Contents<');
      expect(word(files, 'word/styles.xml'), lang).not.toMatch(/w:lang |w:bidi/);
      expect((c.api as unknown as { buildBookCss: (s: string) => string }).buildBookCss(''), lang).not.toContain('.chapter-number, .part-kicker, .vol-kicker');
    }
  });

  it('dictation on the computer itself hears Sanskrit and Sindhi, which Whisper lists, and none of the other seven', () => {
    expect(NINE.map((n) => n.lang).filter((l) => isWhisperSupported(l)).sort()).toEqual(['sa', 'sd']);
    expect(NINE.map((n) => n.lang).filter((l) => isLocalOnlyBookLang(l)).sort()).toEqual(['sa', 'sd']);
  });
});
