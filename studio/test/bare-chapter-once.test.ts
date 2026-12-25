// @vitest-environment node
/* BEUK:barechapter (V, 2026-12-20) — a chapter whose heading was only its label and number ("Chapter One") is stored as
   the file gave it (number One, the heading as its title), and every place that sets the number before the title said
   it twice: "Ch. One — Chapter One" in the outline (a writer's book, 2026-12-20), "Chapter One" over "Chapter One" on
   its opening page, "Chapter One: Chapter One" in the exports. The heading now stands once, everywhere; a chapter with
   a title of its own keeps its number before it. */
import { beforeAll, describe, expect, it } from 'vitest';
import { sectionName } from '../src/book/outlineRows';
import { CLEAR, docx, english, figures, importFile, setupImport, wp, type Got, type Rec, type Sec } from './import-given';

const PROSE = 'This is an ordinary paragraph of prose, long enough that nobody would take it for a heading.';
beforeAll(async () => {
  await setupImport('bare-chapter-once', ['chapterOpeningHtml', 'sectionLabel', 'msHeading', 'acxSpokenHeader', 'acxFileTitle', 'epubFiles']);
}, 180_000);

async function book(): Promise<Got> {
  const bytes = await docx([wp('Chapter One', true), wp(PROSE), wp('Chapter Two: The Muster', true), wp(PROSE), wp('Chapter 3', true), wp(PROSE)].join(''));
  return importFile('bare.docx', bytes, '');
}
const chapters = (g: Got): Sec[] => g.secs.filter((s) => s.kind === 'body' && s.type === 'chapter');

describe('a chapter whose heading was only "Chapter One" is named once, everywhere', () => {
  it('the book holds what the file gave: the number, and the heading as the title; every word accounted for', async () => {
    const g = await book();
    expect(chapters(g).map((c) => [c.number, c.title])).toEqual([['One', 'Chapter One'], ['Two', 'The Muster'], ['3', 'Chapter 3']]);
    expect(figures(g)).toEqual(CLEAR);
  }, 120_000);

  it('the outline, the sidebar label, the opening page, the manuscript and the audiobook name it once; a titled chapter keeps its number', async () => {
    const g = await book();
    const [one, two, three] = chapters(g);
    expect([one, two, three].map((s) => sectionName(s, english))).toEqual(['Chapter One', 'Ch. Two — The Muster', 'Chapter 3']);
    expect([one, two].map((s) => g.api.sectionLabel(s))).toEqual(['Chapter One', 'Chapter Two · The Muster']);
    const open1 = String(g.api.chapterOpeningHtml(one, '', true));
    expect(open1).toContain('<h1 class="chapter-title">Chapter One</h1>');
    expect(open1).not.toContain('chapter-number');
    expect(String(g.api.chapterOpeningHtml(two, '', true))).toContain('<p class="chapter-number">Chapter Two</p>');
    expect([one, two].map((s) => g.api.msHeading(s))).toEqual(['Chapter One', 'Chapter Two: The Muster']);
    expect([one, two].map((s) => g.api.acxSpokenHeader(s))).toEqual(['Chapter One', 'Chapter Two: The Muster']);
    expect(String(g.api.acxFileTitle(one))).not.toMatch(/Chapter One.*Chapter One/);
  }, 120_000);

  it('the EPUB says "Chapter One" once: no "Chapter One: Chapter One", no number line over the same words', async () => {
    const g = await book();
    const files = g.api.epubFiles('generic') as { path: string; content: string }[];
    const all = files.filter((f) => typeof f.content === 'string').map((f) => f.content).join('\n');
    expect(all).not.toMatch(/Chapter One:\s*Chapter One/);
    expect(all).not.toContain('<p class="chapter-number">Chapter One</p>');
    expect(all).toContain('<p class="chapter-number">Chapter Two</p>');
  }, 120_000);

  it('the EPUB brought in again is the same book: "Chapter One" is number One still, and is said once in the next export', async () => {
    const g = await book();
    const z = new ((globalThis as Rec).JSZip as new () => { file: (p: string, s: unknown, o?: Rec) => void; generateAsync: (o: Rec) => Promise<Uint8Array> })();
    for (const f of g.api.epubFiles('generic') as { path: string; content: string; binary?: boolean }[]) z.file(f.path, f.content, f.binary ? { base64: true } : undefined);
    const b = await importFile('bare.epub', await z.generateAsync({ type: 'uint8array' }), '');
    expect(chapters(b).map((c) => [c.number, c.title])).toEqual([['One', 'Chapter One'], ['Two', 'The Muster'], ['3', 'Chapter 3']]);
    const all = (b.api.epubFiles('generic') as { content: string }[]).map((f) => String(f.content)).join('\n');
    expect(all).not.toMatch(/<p class="chapter-number">Chapter (?:1|One)<\/p>/);
  }, 120_000);
});
