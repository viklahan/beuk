import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadEpubClosure } from '../src/book/epub/closure.js';
import { epubState } from '../src/book/epub/state.js';
import { readBook } from '../src/book/read.js';
import { readZip } from '../src/housekeeping/packages.js';

/* BEUK:book-langs — a small Nepali and a small Assamese book through the
   server's EPUB (1.0's own exporter, src/book/epub/closure.ts): the book
   names its language, and wears the script face Beuk has for it. Nepali
   is written in Devanagari and carries Noto Serif Devanagari, as Hindi
   and Marathi books do (SCRIPT_FONTS.deva lists "ne"). Beuk ships no
   Bengali-script face yet, so an Assamese book, like a Bengali one,
   embeds none and is set in the reader's own fonts.

   The books are the Hindi fixture book (tests/fixtures/epub-parity/books/
   hindi.json) with its language changed and its text replaced by the
   sourced samples in tests/fixtures/book-lang-samples.json. */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLIENT = path.join(ROOT, 'client');
const html = readFileSync(path.join(CLIENT, 'index.html'), 'utf8');
type Sample = { id: string; lang: string; text: string; source: string };
const SAMPLES = (JSON.parse(readFileSync(path.join(ROOT, 'tests', 'fixtures', 'book-lang-samples.json'), 'utf8')) as { samples: Sample[] }).samples;
const manifestSha = new Map(
  readFileSync(path.join(CLIENT, 'assets', 'fonts', 'MANIFEST.tsv'), 'utf8').split('\n').slice(1).filter(Boolean)
    .map((row) => row.split('\t')).map((c) => [c[1]!, c[3]!] as const),
);

type RawBook = { meta: Record<string, unknown>; sections: { content?: string }[] };
/** The Hindi fixture book in another language, its title and every section's text taken from that language's samples. */
function bookIn(lang: string, title: string) {
  const raw = (JSON.parse(readFileSync(path.join(ROOT, 'tests', 'fixtures', 'epub-parity', 'books', 'hindi.json'), 'utf8')) as { book: RawBook }).book;
  const texts = SAMPLES.filter((s) => s.lang === lang).map((s) => s.text);
  assert.ok(texts.length >= 2, `${lang} has samples`);
  raw.meta = { ...raw.meta, language: lang, langSource: 'manual', title, subtitle: '' };
  let i = 0;
  for (const s of raw.sections) if (s.content) s.content = texts[i++ % texts.length]!;
  const read = readBook(raw);
  assert.equal(read.status, 'ok', `${lang}: readBook`);
  assert.equal(read.book.meta.language, lang, `${lang} is a language the reader keeps (LANG_CODES)`);
  return read.book;
}
async function epubOf(lang: string, title: string) {
  const out = await loadEpubClosure(html, CLIENT).build(epubState(bookIn(lang, title), 'generic'), { lang: 'en' });
  const entries = readZip(out.bytes);
  const text = (name: string) => entries.find((e) => e.name === name)!.data.toString('utf8');
  const fonts = entries.filter((e) => e.name.startsWith('OEBPS/Fonts/') && !e.name.endsWith('/'))
    .map((e) => [e.name, createHash('sha256').update(e.data).digest('hex')] as const);
  return { notes: out.notes, entries, text, fonts };
}

for (const [lang, title, sampleId] of [['ne', 'नेपाल', 'ne-1'], ['as', 'অসম', 'as-1']] as const) {
  test(`epub: a ${lang} book names its language in the package and in every page`, async () => {
    const { notes, entries, text } = await epubOf(lang, title);
    assert.deepEqual(notes, [], 'nothing failed to load');
    const opf = text('OEBPS/package.opf');
    assert.match(opf, new RegExp(`<dc:language>${lang}</dc:language>`));
    assert.doesNotMatch(opf, /page-progression-direction="rtl"/, 'left to right');
    const pages = entries.filter((e) => /^OEBPS\/Text\/.*\.xhtml$/.test(e.name));
    assert.ok(pages.length >= 5, `${pages.length} pages`);
    for (const p of pages) assert.match(p.data.toString('utf8'), new RegExp(`<html [^>]*xml:lang="${lang}"[^>]*>`), `${p.name} carries xml:lang="${lang}"`);
    const words = SAMPLES.find((s) => s.id === sampleId)!.text.split(/\s+/).slice(0, 4).join(' ');
    assert.ok(pages.some((p) => p.data.toString('utf8').includes(words)), 'the book\'s own text is in it');
  });
}

test('epub: a Nepali book embeds Noto Serif Devanagari, regular and bold, byte-identical to MANIFEST.tsv', async () => {
  const { fonts, text } = await epubOf('ne', 'नेपाल');
  const got = new Map(fonts);
  for (const f of ['Noto_Serif_Devanagari-normal-400.ttf', 'Noto_Serif_Devanagari-normal-700.ttf']) {
    assert.equal(got.get(`OEBPS/Fonts/${f}`), manifestSha.get(`notoserifdevanagari/${f}`), `${f} embedded, as listed`);
  }
  assert.equal(fonts.length, 2, 'the Devanagari face and nothing else');
  assert.match(text('OEBPS/package.opf'), /href="Fonts\/Noto_Serif_Devanagari-normal-400\.ttf"[^>]*media-type="font\/ttf"/);
});

test('epub: an Assamese book embeds exactly what a Bengali book does, and no Bengali-script face (Beuk ships none yet)', async () => {
  const as = await epubOf('as', 'অসম');
  const bn = await epubOf('bn', 'ঢাকা');
  assert.deepEqual(as.notes, []);
  assert.deepEqual(as.fonts, bn.fonts, 'the two behave alike');
  /* Observed 2026-11-28, before this change and not changed by it: Bengali and Assamese end their
     sentences with the danda (।, U+0964), which Unicode puts in the Devanagari block and shares across
     the Indic scripts. SCRIPT_FONTS.deva counts it as Devanagari, so a Bengali-script book with
     SCRIPT_MIN_CHARS (20) dandas or more carries Noto Serif Devanagari, though it has not one Devanagari
     letter. Reported to V; until it is decided, this pins today's behaviour rather than hiding it. */
  const pages = as.entries.filter((e) => /^OEBPS\/Text\/.*\.xhtml$/.test(e.name)).map((e) => e.data.toString('utf8')).join('');
  const dandas = (pages.match(/।/g) ?? []).length;
  assert.doesNotMatch(pages, /[ऀ-ॣ०-ॿ]/, 'no Devanagari letter or digit in the Assamese book: only the shared danda');
  assert.ok(dandas >= 20, `${dandas} dandas in the Assamese book`);
  assert.deepEqual(as.fonts.map(([n]) => n), ['OEBPS/Fonts/Noto_Serif_Devanagari-normal-400.ttf', 'OEBPS/Fonts/Noto_Serif_Devanagari-normal-700.ttf'], 'the Devanagari face the dandas pull in, and no other');
});
