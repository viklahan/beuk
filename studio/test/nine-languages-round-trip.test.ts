// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { sectionName } from '../src/book/outlineRows';
import { CLEAR, docx, english, figures, importFile, setupImport, wp, written, type Got, type Rec, type Sec } from './import-given';

/* BEUK:nineindic with BEUK:indicheads and BEUK:langevidence (2026-12-25) — a manuscript in each of the nine languages comes
   in with its language named from its text alone, its chapters under the writer's own numbers, and goes out and comes in
   again (EPUB, Word, Markdown) as the same book, no number said twice. The text is tests/fixtures/nine-book-languages.json
   (its note says what it is). */
type Nine = { lang: string; title: string; texts: string[] };
type File = { path: string; content: string; binary?: boolean };
const NINE = (JSON.parse(readFileSync(path.join(import.meta.dirname, '..', '..', 'tests', 'fixtures', 'nine-book-languages.json'), 'utf8')) as { languages: Nine[] }).languages;
/** the first four numbers in the digits its test manuscript numbers its chapters with */
const DIGITS: Record<string, string> = { ks: '۱۲۳۴', sd: '۱۲۳۴', sat: '᱑᱒᱓᱔', 'mni-Mtei': '꯱꯲꯳꯴' };

beforeAll(async () => { await setupImport('nine-languages-round-trip', ['epubFiles', 'buildDocxFiles', 'buildMarkdown', 'chapterOpeningHtml', 'sectionLabel', 'LANG_PACKS']); }, 180_000);

const metaOf = (g: Got) => (g.api.snapshotBookDoc!() as { meta: Rec }).meta;
const chapters = (g: Got) => written(g).filter((s) => s.kind === 'body').map((s: Sec) => [s.type, s.number || '', s.title, s.content]);
async function zipOf(files: File[]): Promise<Uint8Array> {
  const z = new ((globalThis as Rec).JSZip as new () => { file: (p: string, s: unknown, o?: Rec) => void; generateAsync: (o: Rec) => Promise<Uint8Array> })();
  for (const f of files) z.file(f.path, f.content, f.path === 'mimetype' ? { compression: 'STORE' } : f.binary ? { base64: true } : undefined);
  return z.generateAsync({ type: 'uint8array' });
}

describe('the nine languages, in and out and in again', () => {
  for (const { lang, title, texts } of NINE) {
    it(lang, async () => {
      const n = [...(DIGITS[lang] ?? '१२३४')];
      const first = await importFile('b.docx', await docx(wp('x')), ''); // (for the packs' table alone)
      const word = (first.api.LANG_PACKS as unknown as Record<string, { words: { chapter: string } }>)[lang]!.words.chapter;
      /* the ways a manuscript labels a chapter: the label on its own line over the title, on the title's line, and alone */
      const rows: [string, boolean?][] = [
        [`${word} ${n[0]}`], [title, true], ...texts.map((t): [string] => [t]),
        [`${word} ${n[1]}: ${title}`, true], ...texts.map((t): [string] => [t]),
        [`${word} ${n[2]}`, true], ...texts.map((t): [string] => [t]),
      ];
      const want = [[title, n[0]], [title, n[1]], [`${word} ${n[2]}`, n[2]]].map(([t, k]) => ['chapter', k, t, texts.join('\n\n')]);
      const g = await importFile('b.docx', await docx(rows.map(([t, h]) => wp(t, h)).join('')), '');
      expect(metaOf(g).language, 'named from its text: the file declares no language').toBe(lang);
      expect(chapters(g)).toEqual(want);
      expect(figures(g)).toEqual(CLEAR);

      /* what the book prints: the number once */
      const secs = written(g).filter((s) => s.type === 'chapter');
      const files = g.api.epubFiles!('generic') as File[];
      const pages = files.filter((f) => /\.xhtml$/.test(f.path)).map((f) => String(f.content)).join('\n');
      expect(pages.split(`<p class="chapter-number">${word} ${n[0]}</p>`).length - 1).toBe(1);
      expect(pages.split(`<p class="chapter-number">${word} ${n[1]}</p>`).length - 1).toBe(1);
      expect(pages, 'a chapter named by its label has no number line over it').not.toContain(`<p class="chapter-number">${word} ${n[2]}</p>`);
      expect(sectionName(secs[2]!, english)).toBe(`${word} ${n[2]}`);
      expect(pages).not.toMatch(/Chapter [\p{N}]/u);

      const again: [string, Got][] = [
        ['EPUB', await importFile('b.epub', await zipOf(files), '')],
        ['Word', await importFile('b.docx', await zipOf(g.api.buildDocxFiles!() as File[]), '')],
        ['Markdown', await importFile('b.md', null, String(g.api.buildMarkdown!()))],
      ];
      for (const [how, b] of again) {
        expect(metaOf(b).language, `${how}: the language`).toBe(lang);
        expect(chapters(b), `${how}: the chapters`).toEqual(want);
      }
      /* an EPUB of an EPUB is the same book still */
      const twice = await importFile('b.epub', await zipOf(again[0]![1].api.epubFiles!('generic') as File[]), '');
      expect(chapters(twice)).toEqual(want);
    }, 240_000);
  }

  it('chapters Beuk numbered itself ("अध्याय 1: …" in its exports) are read back, in all nine', async () => {
    for (const { lang, title, texts } of NINE) {
      const g = await importFile('b.md', null, [`# ${title}`, ...texts, `# ${title.split(' ').reverse().join(' ')}`, ...texts].join('\n\n'));
      const word = (g.api.LANG_PACKS as unknown as Record<string, { words: { chapter: string } }>)[lang]!.words.chapter;
      const contents = (g.api.LANG_PACKS as unknown as Record<string, { words: { contents?: string } }>)[lang]!.words.contents ?? 'Contents';
      const md = String(g.api.buildMarkdown!());
      expect(md, lang).toContain(`${word} 1: ${title}`);
      const want = chapters(g);
      expect(want.map((c) => c[1]), lang).toEqual(['1', '2']);
      for (const [how, b] of [['Markdown', await importFile('b.md', null, md)], ['Word', await importFile('b.docx', await zipOf(g.api.buildDocxFiles!() as File[]), '')], ['EPUB', await importFile('b.epub', await zipOf(g.api.epubFiles!('generic') as File[]), '')]] as [string, Got][]) {
        expect(chapters(b), `${lang}, ${how}`).toEqual(want);
        expect(written(b).map((x) => x.title), `${lang}, ${how}: the contents page Beuk prints is made afresh, never a page of the book`).not.toContain(contents);
      }
    }
  }, 240_000);

  it('a number the writer spelled out in Latin letters, or gave a letter, is kept too', async () => {
    const { texts, title } = NINE.find((l) => l.lang === 'sa')!;
    for (const [lang, word] of [['sa', 'अध्यायः'], ['sd', 'باب']] as const) {
      const it9 = NINE.find((l) => l.lang === lang)!;
      const g = await importFile('b.md', null, [`# Chapter Two: ${title}`, ...it9.texts, `# Chapter 4a: ${title}`, ...texts.slice(0, 1), ...it9.texts].join('\n\n'));
      const files = g.api.epubFiles!('generic') as File[];
      const nums = written(g).filter((s) => s.type === 'chapter').map((s) => s.number);
      expect(metaOf(g).language).toBe(lang);
      const b = await importFile('b.epub', await zipOf(files), '');
      expect(files.some((f) => String(f.content).includes(`<p class="chapter-number">${word} Two</p>`)), lang).toBe(true);
      expect(written(b).filter((s) => s.type === 'chapter').map((s) => s.number)).toEqual(nums);
    }
  }, 240_000);
});
