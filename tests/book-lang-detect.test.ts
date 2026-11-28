import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import ts from 'typescript';
import { ARC_STRINGS } from '../src/arc/strings.js';

/* BEUK:book-langs — Nepali and Assamese books (V, 2026-11-28), and the
   detector that names them. Nepali shares Devanagari with Hindi and
   Marathi; Assamese shares the Bengali script with Bengali. The rule the
   detector keeps: real Hindi, Marathi and Bengali are NEVER re-read as
   Nepali or Assamese, and real Nepali and Assamese prose is read right.

   Every Nepali, Assamese, Bengali, Hindi and Marathi text here is quoted
   from a named source (tests/fixtures/book-lang-samples.json: Wikipedia
   under CC BY-SA 4.0, and public-domain stories from Wikisource), or is
   Beuk's own text (the self-check fixtures, the Hindi and Marathi
   interface packs, the ARC strings, the Hindi fixture book). Nothing is
   written here and claimed to be Nepali or Assamese.

   The detector is 1.0's own detectLanguageInText, evaluated from
   client/index.html — never retyped. */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(path.join(ROOT, 'client', 'index.html'), 'utf8');
const MAIN = (() => {
  for (const m of html.matchAll(/<script>([\s\S]*?)<\/script>\n/g)) if (m[1].includes('const UI_STRINGS = {')) return m[1];
  throw new Error('no inline <script> in client/index.html declares UI_STRINGS');
})();
const sf = ts.createSourceFile('studio.js', MAIN, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);

/* The detector and the tables it reads, each a top-level statement of the studio's script. */
const NEEDED = ['LANG_PACKS', 'DICT_LANGS', 'STOPWORDS', 'countCharsFromSet', 'stopwordScores', 'arabicScriptLang', 'cyrillicLang', 'ZH_SIMPLIFIED', 'ZH_TRADITIONAL', 'detectLanguageInText', 'UI_STRINGS'];
const sandbox: Record<string, unknown> = {};
vm.createContext(sandbox);
const seen = new Set<string>();
for (const st of sf.statements) {
  const names = ts.isVariableStatement(st) ? st.declarationList.declarations.map((d) => d.name.getText(sf))
    : ts.isFunctionDeclaration(st) && st.name ? [st.name.text] : [];
  const hi = ts.isExpressionStatement(st) && /^UI_STRINGS\["(hi|mr)"\] = /.test(st.getText(sf));
  if (!hi && !names.some((n) => NEEDED.includes(n))) continue;
  names.forEach((n) => seen.add(n));
  vm.runInContext(st.getText(sf).replace(/^(const|let)\s/, 'var '), sandbox);
}
for (const n of NEEDED) assert.ok(seen.has(n), `client/index.html declares ${n} at the top level`);

type Det = { code: string; strong: boolean; via: string } | null;
const detect = sandbox.detectLanguageInText as (text: string) => Det;
type Pack = { name: string; native: string; dq: string[]; sq: string[]; count: string; rtl?: boolean };
const LANG_PACKS = JSON.parse(JSON.stringify(sandbox.LANG_PACKS)) as Record<string, Pack>;
const DICT_LANGS = JSON.parse(JSON.stringify(sandbox.DICT_LANGS)) as Record<string, string>;
const UI = sandbox.UI_STRINGS as Record<string, Record<string, string>>;
const show = (d: Det) => (d ? `${d.code}${d.strong ? ' (strong)' : ' (weak)'}` : 'no signal');

type Sample = { id: string; lang: string; source: string; licence: string; text: string };
const SAMPLES = (JSON.parse(readFileSync(path.join(ROOT, 'tests', 'fixtures', 'book-lang-samples.json'), 'utf8')) as { samples: Sample[] }).samples;
const sample = (id: string) => SAMPLES.find((s) => s.id === id)!.text;

/* The word lists, read out of the detector itself. */
const wordList = (name: string) => {
  const m = new RegExp(`const ${name} = (\\{[^}]*\\})`).exec(MAIN);
  assert.ok(m, `detectLanguageInText declares ${name}`);
  return Object.keys(JSON.parse(m[1]) as Record<string, number>);
};
const NE_WORDS = wordList('NE_WORDS');
const MR_WORDS = wordList('MR_WORDS');
const HI_WORDS = wordList('HI_WORDS');
/* The detector's own word split. */
const tokens = (s: string) => s.split(/[\s।॥.,;:!?“”"'()—-]+/).filter(Boolean);

/* ------------------------------------------------ the packs */

test('packs: Nepali and Assamese are book languages with CLDR quotation marks, counted in words', () => {
  // CLDR 49 (cldr-json main, misc delimiters; localenames): ne and as both quote “…” with ‘…’ inside,
  // as hi, mr and bn do; their own names are नेपाली and অসমীয়া. Both are written with spaces between
  // words, so they are counted in words, as Hindi, Marathi and Bengali are.
  assert.deepEqual(LANG_PACKS.ne, { name: 'Nepali', native: 'नेपाली', dq: ['“', '”'], sq: ['‘', '’'], count: 'words' });
  assert.deepEqual(LANG_PACKS.as, { name: 'Assamese', native: 'অসমীয়া', dq: ['“', '”'], sq: ['‘', '’'], count: 'words' });
  assert.ok(!LANG_PACKS.ne.rtl && !LANG_PACKS.as.rtl, 'both are written left to right');
});

test('dictation: Nepali has a recogniser code; Assamese has none and falls back', () => {
  // ne-NP is on Chrome's own Web Speech demo list; as-IN is not (tests/localization.test.ts, NO_RECOGNISER).
  assert.equal(DICT_LANGS.ne, 'ne-NP');
  assert.equal(DICT_LANGS.as, undefined);
});

/* ------------------------------------------------ the word lists */

test('NE_WORDS shares no word with MR_WORDS or HI_WORDS', () => {
  assert.deepEqual(NE_WORDS.filter((w) => MR_WORDS.includes(w) || HI_WORDS.includes(w)), []);
  assert.ok(NE_WORDS.length >= 10, `${NE_WORDS.length} Nepali words`);
});

test('not one Nepali word occurs in the Hindi or Marathi interface packs, the ARC strings, or the Hindi and Marathi samples', () => {
  const texts: [string, string][] = [
    ['UI_STRINGS.hi', Object.values(UI.hi).join('\n')],
    ['UI_STRINGS.mr', Object.values(UI.mr).join('\n')],
    ['ARC_STRINGS.hi', Object.values(ARC_STRINGS.hi).join('\n')],
    ['ARC_STRINGS.mr', Object.values(ARC_STRINGS.mr).join('\n')],
    ...SAMPLES.filter((s) => s.lang === 'hi' || s.lang === 'mr').map((s) => [s.id, s.text] as [string, string]),
  ];
  const found: string[] = [];
  let words = 0;
  for (const [name, text] of texts) {
    const t = tokens(text);
    words += t.length;
    for (const w of t) if (NE_WORDS.includes(w)) found.push(`${name}: ${w}`);
  }
  assert.ok(words > 50000, `${words} words read`);
  assert.deepEqual(found, []);
});

/* ------------------------------------------------ real text is read right */

for (const s of SAMPLES) {
  test(`samples: ${s.id} (${s.lang}) is read as ${s.lang}, confidently — ${s.source}`, () => {
    const det = detect(s.text);
    assert.ok(det && det.code === s.lang && det.strong, `${s.id} -> ${show(det)}`);
  });
}

test('samples: there is real Nepali, Assamese and Bengali prose, and narrative as well as encyclopedic text', () => {
  for (const lang of ['ne', 'as', 'bn', 'hi', 'mr']) assert.ok(SAMPLES.filter((s) => s.lang === lang).length >= 2, `${lang} has at least two samples`);
  for (const s of SAMPLES) assert.ok(s.source && s.licence && s.text.length >= 300, `${s.id} names its source and licence`);
});

/* ------------------------------------------------ no Hindi, Marathi or Bengali is lost */

/* The self-check fixtures (client/index.html, lang.detect.*): each keeps its language and strength. */
const SELF_CHECKS: [string, string][] = [
  ['lang.detect.hindi-prose', 'hi'],
  ['lang.detect.hindi-ghazal-refrain', 'hi'],
  ['lang.detect.hindi-habitual', 'hi'],
  ['lang.detect.marathi-prose', 'mr'],
  ['lang.detect.marathi-dialogue', 'mr'],
  ['lang.detect.german-prose', 'de'],
  ['lang.detect.french-prose', 'fr'],
  ['lang.detect.spanish-prose', 'es'],
  ['lang.detect.japanese-kana', 'ja'],
  ['lang.detect.chinese-han', 'zh-Hans'],
  ['lang.detect.arabic-rtl-epub', 'ar'],
  ['lang.detect.english-stays-en', 'en'],
];
const fixture = (id: string): string => {
  const at = html.indexOf('{ id: "' + id + '"');
  assert.ok(at > 0, id);
  const m = /detectLanguageInText\("((?:[^"\\]|\\.)*)"/.exec(html.slice(at, at + 6000));
  assert.ok(m, id);
  return JSON.parse('"' + m[1] + '"') as string;
};
for (const [id, code] of SELF_CHECKS) {
  test(`no regression: the ${id} fixture is still ${code}, confidently`, () => {
    const det = detect(fixture(id));
    assert.ok(det && det.code === code && det.strong, `${id} -> ${show(det)}`);
  });
}

test('no regression: the Hindi fixture book (tests/fixtures/epub-parity/books/hindi.json) is still Hindi', () => {
  const raw = JSON.parse(readFileSync(path.join(ROOT, 'tests', 'fixtures', 'epub-parity', 'books', 'hindi.json'), 'utf8')) as { book: { sections: { title?: string; content?: string }[] } };
  const text = raw.book.sections.map((s) => [s.title, s.content].join('\n')).join('\n');
  const det = detect(text);
  assert.ok(det && det.code === 'hi', `hindi.json -> ${show(det)}`);
});

/* The interface packs and the ARC strings, read 1,500 characters at a time (the length the studio's
   section-language hint reads, LANGSUG_TAIL): no piece of Hindi or Marathi is ever named Nepali. */
const pieces = (text: string, size = 1500) => {
  const out: string[] = [];
  for (let i = 0; i < text.length; i += size) out.push(text.slice(i, i + size));
  return out;
};
for (const [name, lang, text] of [
  ['UI_STRINGS.hi', 'hi', Object.values(UI.hi).join('\n')],
  ['UI_STRINGS.mr', 'mr', Object.values(UI.mr).join('\n')],
  ['ARC_STRINGS.hi', 'hi', Object.values(ARC_STRINGS.hi).join('\n')],
  ['ARC_STRINGS.mr', 'mr', Object.values(ARC_STRINGS.mr).join('\n')],
] as const) {
  test(`no regression: no 1,500-character piece of ${name} is read as Nepali or Assamese`, () => {
    const all = pieces(text);
    const named = all.map(detect);
    const wrong = named.map((d, i) => (d && (d.code === 'ne' || d.code === 'as') ? `piece ${i}: ${show(d)}` : '')).filter(Boolean);
    assert.ok(all.length >= 2, `${all.length} pieces`);
    assert.deepEqual(wrong, []);
    // and the whole of it is still its own language
    const whole = detect(text);
    assert.equal(whole?.code, lang, `${name} as a whole -> ${show(whole)}`);
  });
}

/* ------------------------------------------------ the margins */

test('margin: Hindi with one Nepali sentence in it stays Hindi; Bengali with one Assamese sentence stays Bengali', () => {
  // Built from two sourced samples each: the first sentence of the second is all the "foreign" text there is.
  const firstSentence = (s: string) => s.slice(0, s.indexOf('।') + 1);
  const hiNe = sample('hi-1') + ' ' + firstSentence(sample('ne-2'));
  assert.equal(detect(hiNe)?.code, 'hi', show(detect(hiNe)));
  const bnAs = sample('bn-1') + ' ' + firstSentence(sample('as-1'));
  assert.equal(detect(bnAs)?.code, 'bn', show(detect(bnAs)));
});

test('margin: a Bengali text that names one Assamese place (গুৱাহাটী, two Assamese letters) stays Bengali, confidently', () => {
  const t = sample('bn-2') + ' গুৱাহাটী';
  const det = detect(t);
  assert.ok(det && det.code === 'bn' && det.strong, show(det));
});

test('margin: the letters decide Assamese, not the script — Bengali never carries ৰ or ৱ, Assamese never র', () => {
  for (const s of SAMPLES.filter((x) => x.lang === 'bn')) assert.doesNotMatch(s.text, /[ৰৱ]/u, `${s.id} has no ৰ or ৱ`);
  for (const s of SAMPLES.filter((x) => x.lang === 'as')) assert.doesNotMatch(s.text, /র/u, `${s.id} has no র`);
});
