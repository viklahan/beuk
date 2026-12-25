import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { loadEpubClosure } from '../src/book/epub/closure.js';
import { epubState } from '../src/book/epub/state.js';
import { readBook } from '../src/book/read.js';
import { readZip } from '../src/housekeeping/packages.js';
import { typesetOptions } from '../src/typeset/config.js';
import { foreignScript, joinedScript, longWordBreaks, prepare } from '../src/typeset/text.js';

/* BEUK:nineindic (V, 2026-12-25) — Maithili, Konkani, Dogri, Bodo, Sanskrit, Kashmiri, Sindhi, Santali and Manipuri as
   book languages: the tag each book carries, the letters its face must hold, its EPUB, the words it prints itself, and
   the lines the engine may break. The text is tests/fixtures/nine-book-languages.json (its note says what it is). The
   Word export and the print page are studio/test/nine-languages.test.ts's. */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLIENT = path.join(ROOT, 'client');
const FONTS = path.join(CLIENT, 'assets', 'fonts');
const html = readFileSync(path.join(CLIENT, 'index.html'), 'utf8');
type Nine = { lang: string; title: string; chars: string; texts: string[] };
const NINE = (JSON.parse(readFileSync(path.join(ROOT, 'tests', 'fixtures', 'nine-book-languages.json'), 'utf8')) as { languages: Nine[] }).languages;
/** What each is: the script its tag must mean, the face its book carries, the words it prints ("" where it has none and prints the English). */
const FACTS: Record<string, { script: string; face: string; dir: 'ltr' | 'rtl'; chapter: string; contents: string }> = {
  mai: { script: 'Deva', face: 'Noto Serif Devanagari', dir: 'ltr', chapter: 'अध्याय', contents: 'विषय सूचीसभ' },
  kok: { script: 'Deva', face: 'Noto Serif Devanagari', dir: 'ltr', chapter: 'अध्याय', contents: 'विशय सुची' },
  doi: { script: 'Deva', face: 'Noto Serif Devanagari', dir: 'ltr', chapter: 'अध्याय', contents: '' },
  brx: { script: 'Deva', face: 'Noto Serif Devanagari', dir: 'ltr', chapter: 'अध्याय', contents: '' },
  sa: { script: 'Deva', face: 'Noto Serif Devanagari', dir: 'ltr', chapter: 'अध्यायः', contents: 'अन्तर्विषयाः' },
  ks: { script: 'Arab', face: 'Amiri', dir: 'rtl', chapter: 'باب', contents: 'فِہرِست' },
  sd: { script: 'Arab', face: 'Amiri', dir: 'rtl', chapter: 'باب', contents: 'فھرست' },
  sat: { script: 'Olck', face: 'Noto Sans Ol Chiki', dir: 'ltr', chapter: 'ᱦᱟᱹᱴᱤᱧ', contents: 'ᱩᱱᱩᱫᱩᱜ' },
  'mni-Mtei': { script: 'Mtei', face: 'Noto Sans Meetei Mayek', dir: 'ltr', chapter: 'ꯄꯟꯗꯨꯞ', contents: 'ꯑꯌꯥꯎꯕꯁꯤꯡ' },
};

function slice(start: string, end: string): string {
  const i = html.indexOf(start), j = html.indexOf(end, i);
  assert.ok(i >= 0 && j > i, `client/index.html has ${start}`);
  return html.slice(i, j + end.length);
}
type Pack = { name: string; native: string; dq: string[]; sq: string[]; rtl?: boolean; joined?: boolean; words?: { chapter?: string; contents?: string } };
type Face = { family: string; dir: string; langs: string[]; range: string; faces: { weight: number; file: string; sha256: string }[] };
const lifted = vm.runInNewContext(`${slice('const LANG_PACKS = {', '\n      };')}\n${slice('const SCRIPT_FONTS = {', '\n      };')}\n${slice('function normalizeDocxLang(val) {', '\n      }')}
  ({ tables: JSON.stringify({ packs: LANG_PACKS, fonts: SCRIPT_FONTS }), docx: normalizeDocxLang })`) as { tables: string; docx: (v: string) => string | null };
const studio = { ...(JSON.parse(lifted.tables) as { packs: Record<string, Pack>; fonts: Record<string, Face> }), docx: lifted.docx };

/** The characters a TrueType file has a glyph for (its cmap's formats 4 and 12). */
function cmapOf(file: string): Set<number> {
  const b = readFileSync(file), out = new Set<number>();
  let at = 0;
  for (let i = 0; i < b.readUInt16BE(4); i++) if (b.toString('latin1', 12 + i * 16, 16 + i * 16) === 'cmap') at = b.readUInt32BE(12 + i * 16 + 8);
  assert.ok(at, `${file}: a cmap table`);
  for (let i = 0; i < b.readUInt16BE(at + 2); i++) {
    const s = at + b.readUInt32BE(at + 4 + i * 8 + 4), format = b.readUInt16BE(s);
    if (format === 12) {
      for (let g = 0; g < b.readUInt32BE(s + 12); g++) {
        const [lo, hi, first] = [0, 4, 8].map((o) => b.readUInt32BE(s + 16 + g * 12 + o)) as [number, number, number];
        for (let c = lo; c <= hi; c++) if (first + c - lo) out.add(c);
      }
    } else if (format === 4) {
      const n = b.readUInt16BE(s + 6) / 2;
      for (let g = 0; g < n; g++) {
        const hi = b.readUInt16BE(s + 14 + g * 2), lo = b.readUInt16BE(s + 16 + n * 2 + g * 2), delta = b.readUInt16BE(s + 16 + n * 4 + g * 2), ro = s + 16 + n * 6 + g * 2, off = b.readUInt16BE(ro);
        for (let c = lo; c <= hi && c !== 0xffff; c++) {
          const raw = off ? b.readUInt16BE(ro + off + (c - lo) * 2) : c;
          if (raw && ((raw + delta) & 0xffff)) out.add(c);
        }
      }
    }
  }
  return out;
}

test('nine languages: each is a book language with its own names and CLDR\'s quotation marks, and its tag means the script its book is in', () => {
  assert.deepEqual(NINE.map((l) => l.lang).sort(), Object.keys(FACTS).sort());
  for (const [code, f] of Object.entries(FACTS)) {
    const p = studio.packs[code]!;
    assert.ok(p, `${code} is in LANG_PACKS`);
    assert.deepEqual([p.dq.join(''), p.sq.join('')], ['“”', '‘’'], `${code}: CLDR 49.1's marks`);
    assert.equal(!!p.rtl, f.dir === 'rtl', `${code}: direction`);
    assert.deepEqual(Intl.getCanonicalLocales(code), [code], `${code} is a canonical BCP 47 tag`);
    assert.equal(new Intl.Locale(code).maximize().script, f.script, `${code} means ${f.script}`);
    assert.deepEqual([p.words?.chapter ?? '', p.words?.contents ?? ''], [f.chapter, f.contents], `${code}: the words it prints`);
  }
  // why Manipuri's tag says its script: without it the tag means Bengali letters
  assert.equal(new Intl.Locale('mni').maximize().script, 'Beng');
  // the words and the unspaced labels are these nine's alone: every other book is as it was
  for (const [code, p] of Object.entries(studio.packs)) if (!(code in FACTS)) assert.deepEqual([p.words, p.joined], [undefined, undefined], `${code} is as it was`);
});

test('the number after a chapter word is read back: every word a pack prints for "Chapter", with whatever number the writer gave', () => {
  const read = vm.runInNewContext(`${slice('const MATTER_HEADINGS = {', '      function parseChapterHeading(').replace(/function parseChapterHeading\($/, '')}\n indicChapterNumber`) as (line: string, sure?: boolean) => string;
  for (const [code, p] of Object.entries(studio.packs)) {
    const w = p.words?.chapter;
    if (w) for (const n of ['1', '२', 'Two', '4a', 'Twenty-One']) assert.equal(read(`${w} ${n}`, true), n, `${code}: ${w} ${n}`);
  }
  assert.equal(read('Chapter २', true), '२', 'as the EPUB of a Marathi book prints it');
  assert.equal(read('प्रकरण २: घाट', true), '२', 'the number, not the title after it');
  assert.equal(read('The Harbour', true), '', 'no chapter word');
  // a line the file does not call a chapter's number: only a label with a number read here, and never the Arabic script
  assert.deepEqual([read('अध्याय Two'), read('باب 2'), read('अध्याय 2')], ['', '', '2']);
});

test('nine languages: a Word file\'s w:lang names one only in the script Beuk has it in', () => {
  const want: Record<string, string | null> = {
    'mai-IN': 'mai', 'kok-IN': 'kok', 'gom-Deva-IN': 'kok', 'kok-Latn-IN': null, 'doi-IN': 'doi', 'brx-IN': 'brx', 'sa-IN': 'sa',
    'ks-Arab-IN': 'ks', ks: 'ks', 'ks-Deva-IN': null, 'sd-Arab-PK': 'sd', 'sd-Deva-IN': null, 'sat-Olck-IN': 'sat', 'sat-Deva-IN': null,
    'mni-Mtei': 'mni-Mtei', 'mni-Mtei-IN': 'mni-Mtei', 'mni-IN': null, 'mni-Beng-IN': null,
    // and what it said before, it says still
    'hi-IN': 'hi', 'en-US': 'en', 'nn-NO': 'nb', 'iw-IL': 'he', 'zh-TW': 'zh-Hant', 'zh-CN': 'zh-Hans', 'xx-XX': null,
  };
  for (const [tag, code] of Object.entries(want)) assert.equal(studio.docx(tag), code, tag);
});

test('nine languages: the face each book carries has a glyph for every letter, sign and digit its test manuscript uses, regular and bold', () => {
  for (const { lang, chars } of NINE) {
    const sf = Object.values(studio.fonts).find((f) => f.langs.includes(lang.split('-')[0]!))!;
    assert.equal(sf.family, FACTS[lang]!.face, `${lang}: its face`);
    const need = [...chars, ...[...`${FACTS[lang]!.chapter}${FACTS[lang]!.contents}`].filter((c) => c !== ' ')];
    assert.ok(need.length > 40, `${lang}: ${need.length} characters`);
    const drawn = sf.range.split(',').map((r) => r.trim().slice(2).split('-').map((x) => parseInt(x, 16)));
    for (const fc of sf.faces) {
      const has = cmapOf(path.join(FONTS, sf.dir, fc.file));
      const missing = need.filter((c) => !has.has(c.codePointAt(0)!));
      assert.deepEqual(missing, [], `${lang}: ${fc.file} lacks these`);
    }
    // …and the range the stylesheets give the face lets it draw them
    assert.deepEqual(need.filter((c) => !drawn.some(([lo, hi]) => c.codePointAt(0)! >= lo! && c.codePointAt(0)! <= (hi ?? lo)!)), [], `${lang}: outside the face's unicode-range`);
  }
  // the letters the task named, which many Arabic-script faces lack; and why Kashmiri and Sindhi are not set in the Nastaliq
  const amiri = cmapOf(path.join(FONTS, 'amiri', 'Amiri-normal-400.ttf')), nastaliq = cmapOf(path.join(FONTS, 'notonastaliqurdu', 'Noto_Nastaliq_Urdu-normal-400.ttf'));
  for (const c of 'ٲۆۄٕؠڄڃٻڀٺٽڦڳڱڻڪ۽۾') assert.ok(amiri.has(c.codePointAt(0)!), `Amiri has ${c}`);
  for (const c of 'ڪ۽۾ۅۭ') assert.ok(!nastaliq.has(c.codePointAt(0)!), `Noto Nastaliq Urdu has ${c} now: the choice of face can be looked at again`);
});

type RawBook = { meta: Record<string, unknown>; sections: { type?: string; number?: unknown; title?: string; content?: string }[] };
/** The Hindi fixture book in another language, its title and text that language's test text. */
function bookIn(lang: string) {
  const raw = (JSON.parse(readFileSync(path.join(ROOT, 'tests', 'fixtures', 'epub-parity', 'books', 'hindi.json'), 'utf8')) as { book: RawBook }).book;
  const it = NINE.find((l) => l.lang === lang)!;
  raw.meta = { ...raw.meta, language: lang, langSource: 'manual', title: it.title, subtitle: '' };
  let i = 0;
  for (const s of raw.sections) {
    if (s.content) s.content = it.texts[i++ % it.texts.length]!;
    if (s.type === 'chapter') { s.number = '1'; s.title = it.title; }
  }
  const read = readBook(raw);
  assert.equal(read.status, 'ok', `${lang}: readBook`);
  assert.equal(read.book.meta.language, lang, `${lang} is a language the reader keeps (LANG_CODES)`);
  return read.book;
}
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');

for (const lang of Object.keys(FACTS)) {
  test(`epub: a ${lang} book names its language and direction, carries its own face alone, and prints its own words`, async () => {
    const f = FACTS[lang]!, sf = Object.values(studio.fonts).find((x) => x.langs.includes(lang.split('-')[0]!))!;
    const out = await loadEpubClosure(html, CLIENT).build(epubState(bookIn(lang), 'generic'), { lang: 'en' });
    assert.deepEqual(out.notes, [], 'nothing failed to load');
    const entries = readZip(out.bytes), text = (n: string) => entries.find((e) => e.name === n)!.data.toString('utf8');
    const opf = text('OEBPS/package.opf'), css = text('OEBPS/Styles/blitz.css'), nav = text('OEBPS/nav.xhtml');
    assert.match(opf, new RegExp(`<dc:language>${lang}</dc:language>`));
    assert.equal(/page-progression-direction="rtl"/.test(opf), f.dir === 'rtl', 'the pages turn the right way');
    const pages = entries.filter((e) => /^OEBPS\/Text\/.*\.xhtml$/.test(e.name)).map((e) => e.data.toString('utf8'));
    assert.ok(pages.length >= 5, `${pages.length} pages`);
    for (const p of pages) {
      assert.match(p, new RegExp(`<html [^>]*xml:lang="${lang}"[^>]*>`));
      assert.equal(/<html [^>]*dir="rtl"/.test(p), f.dir === 'rtl', 'each page says its direction');
    }
    assert.deepEqual(
      entries.filter((e) => e.name.startsWith('OEBPS/Fonts/') && !e.name.endsWith('/')).map((e) => [e.name, sha(e.data)]),
      sf.faces.map((x) => [`OEBPS/Fonts/${x.file}`, x.sha256]), 'its own face, regular and bold, and nothing else');
    const stacks = [...css.matchAll(/font-family: ([^;}]*'Noto Serif Devanagari'[^;}]*)/g)].map((m) => m[1]!);
    assert.ok(stacks.length > 0);
    for (const s of stacks) assert.match(s, new RegExp(`^[^,]+, '${f.face}', `), 'the book\'s own face leads the script faces');
    // the words
    assert.ok(pages.some((p) => p.includes(`<p class="chapter-number">${f.chapter} 1</p>`)), 'the chapter label');
    assert.ok(nav.includes(`<h1 class="toc-title">${f.contents || 'Contents'}</h1>`), 'the contents page\'s heading');
    assert.ok(nav.includes(`${f.chapter} 1 · `), 'the chapter in the contents list');
    // no space between letters that join
    assert.equal(/\.chapter-number,[^{]*\{ letter-spacing: normal; \}/.test(css), !!studio.packs[lang]!.joined);
  });
}

test('typesetting: the engine sets all nine, and divides a word too long for a line only between whole clusters', () => {
  const o = typesetOptions({}), cut = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  for (const { lang, texts } of NINE) {
    let words = 0;
    for (const t of texts) {
      assert.equal(foreignScript(t), null, `${lang}: a script the engine sets`);
      for (const w of t.split(/\s+/).filter((x) => [...x].length >= 6 && !/[A-Za-z\p{N}]/u.test(x))) {
        // Ol Chiki is an alphabet: its letters stand free, as Latin's do, and may be fitted a little; the others' join or carry signs
        assert.equal(joinedScript(w), lang !== 'sat', `${lang}: ${lang === 'sat' ? 'free letters' : 'only the spaces give'} in ${w}`);
        const edges = new Set([...cut.segment(w)].map((x) => x.index));
        for (const [q, hyphen] of longWordBreaks(w, null, o, (a, b) => b - a > 3)) {
          assert.ok(edges.has(q), `${lang}: ${w} is cut inside a cluster at ${q}`);
          if (!/-/.test(w) && lang !== 'sat') assert.equal(hyphen, false, `${lang}: no hyphen is made in ${w}`);
          // (Ol Chiki's signs are letters to Unicode, not marks: U+1C78 to U+1C7D)
          assert.doesNotMatch(w.slice(q), /^[\p{M}\u1c78-\u1c7d]/u, `${lang}: ${w} cut at ${q}: a line would open on a sign without its letter`);
          words += 1;
        }
      }
      // in the running text a line ends at a space, or after a hyphen or dash the writer typed
      const { breaks, at } = prepare([{ kind: 'text', text: t, style: 0, flexible: true, hyphenate: null }], o, (_, x) => [...x].length * 10);
      breaks.forEach((b, k) => { if (k && k < breaks.length - 1) { assert.equal(b.hyphen, false); assert.match(t[at[k]! - 1]!, /[\s\-‐–—/·]/, `${lang}: a line ends after "${t.slice(Math.max(0, at[k]! - 8), at[k])}"`); } });
    }
    assert.ok(words > 3, `${lang}: ${words} cuts looked at`);
  }
});
