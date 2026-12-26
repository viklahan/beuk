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
   client/index.html — never retyped.

   Telugu, Gujarati, Kannada, Odia, Malayalam and Punjabi in Gurmukhi
   (feat/book-langs-indic6, V, 2026-11-28) are each the one Beuk language
   written in its own script, so the script names them; their section
   (at the end) tests that rule hard, against the same kind of sourced
   text (Wikipedia, CC BY-SA 4.0; public-domain works from Wikisource). */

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

/* The six languages that each have a script of their own among Beuk's languages, with that script as
   Unicode's Script property names it — the tests count letters with these, never with the detector's ranges. */
const OWN_SCRIPT: Record<string, RegExp> = {
  te: /\p{Script=Telugu}/gu, gu: /\p{Script=Gujarati}/gu, kn: /\p{Script=Kannada}/gu,
  or: /\p{Script=Oriya}/gu, ml: /\p{Script=Malayalam}/gu, pa: /\p{Script=Gurmukhi}/gu,
};
const OWN_SCRIPT_LANGS = Object.keys(OWN_SCRIPT);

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
  for (const s of SAMPLES) assert.ok(s.source && s.licence && s.text.length >= 150, `${s.id} names its source and licence`);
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
  test(`no regression: no 1,500-character piece of ${name} is read as Nepali, Assamese or any of the six own-script languages`, () => {
    const all = pieces(text);
    const named = all.map(detect);
    const wrong = named.map((d, i) => (d && ['ne', 'as', ...OWN_SCRIPT_LANGS].includes(d.code) ? `piece ${i}: ${show(d)}` : '')).filter(Boolean);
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

const asLetters = (s: string) => (s.match(/[ৰৱ]/gu) ?? []).length;
const bnRa = (s: string) => (s.match(/র/gu) ?? []).length;

test('margin: a Bengali text that names one Assamese place (গুৱাহাটী, one Assamese letter: ৱ) stays Bengali, confidently', () => {
  assert.equal(asLetters('গুৱাহাটী'), 1, 'গুৱাহাটী has one Assamese letter');
  const t = sample('bn-2') + ' গুৱাহাটী';
  const det = detect(t);
  assert.ok(det && det.code === 'bn' && det.strong, show(det));
});

test('margin: Bengali prose that quotes Assamese letters (bn-5, bn-6) reaches the 3-letter threshold and stays Bengali, confidently', () => {
  // Both are Bengali Wikipedia captions of a coin inscription, quoting "শ্রীশ্রীমত্‌শিৱসিংহমহাৰাজা" and the letter "ৱ":
  // 3 Assamese letters each, so Assamese's first condition (at least 3) holds and only the র margin decides.
  for (const id of ['bn-5', 'bn-6']) {
    const t = sample(id);
    assert.equal(asLetters(t), 3, `${id}: 3 Assamese letters`);
    assert.ok(bnRa(t) >= 2 * asLetters(t), `${id}: র (${bnRa(t)}) at least twice the Assamese letters, so Bengali is strong`);
    const det = detect(t);
    assert.ok(det && det.code === 'bn' && det.strong, `${id} -> ${show(det)}`);
  }
  assert.equal(bnRa(sample('bn-6')), 6, 'bn-6 sits exactly on the strength margin: 6 র against 3 Assamese letters');
});

test('margin: Bengali prose of its own carries no ৰ or ৱ (only bn-5 and bn-6, which quote Assamese); Assamese never র', () => {
  for (const s of SAMPLES.filter((x) => x.lang === 'bn' && !['bn-5', 'bn-6'].includes(x.id))) assert.doesNotMatch(s.text, /[ৰৱ]/u, `${s.id} has no ৰ or ৱ`);
  for (const s of SAMPLES.filter((x) => x.lang === 'as')) assert.doesNotMatch(s.text, /র/u, `${s.id} has no র`);
});

/* ------------------------------------------------ short Nepali, and Sanskrit verse */

test('short Nepali is never confident Hindi: no 150-character piece of a Nepali sample that holds a Nepali word reads as strong Hindi', () => {
  // The section-language bar offers Hindi dictation only on a confident result; a Nepali book's short
  // sections must not get that offer from one Nepali word and no Hindi at all.
  const strongHi: string[] = [];
  let withWord = 0;
  for (const s of SAMPLES.filter((x) => x.lang === 'ne')) {
    pieces(s.text, 150).forEach((p, i) => {
      if (!tokens(p).some((w) => NE_WORDS.includes(w))) return;
      withWord++;
      const det = detect(p);
      if (det && det.code === 'hi' && det.strong) strongHi.push(`${s.id} piece ${i}: ${show(det)}`);
    });
  }
  assert.ok(withWord >= 15, `${withWord} pieces with a Nepali word`);
  assert.deepEqual(strongHi, []);
});

type Other = { id: string; lang: string; source: string; licence: string; text: string };
const OTHERS = (JSON.parse(readFileSync(path.join(ROOT, 'tests', 'fixtures', 'book-lang-samples.json'), 'utf8')) as { notBookLanguages: Other[] }).notBookLanguages;
const gita = OTHERS.find((o) => o.id === 'sa-1')!;

test('Sanskrit verse is not Nepali: Gita 6.30-47, three standalone यो and no other Nepali word', () => {
  assert.ok(gita && gita.source && gita.licence, 'sa-1 names its source');
  assert.equal(tokens(gita.text).filter((w) => w === 'यो').length, 3);
  assert.deepEqual([...new Set(tokens(gita.text).filter((w) => NE_WORDS.includes(w)))], ['यो'], 'यो is the only list word in it');
  const det = detect(gita.text);
  assert.ok(!det || det.code !== 'ne', `Gita 6.30-47 -> ${show(det)}`);
});

test('a Hindi book quoting Sanskrit verse stays Hindi, confidently (hi-3 + Gita 6.30-47)', () => {
  const det = detect(sample('hi-3') + '\n\n' + gita.text);
  assert.ok(det && det.code === 'hi' && det.strong, show(det));
});

/* ================================================ Telugu, Gujarati, Kannada, Odia, Malayalam, Punjabi (Gurmukhi) */

/* BEUK:book-langs — feat/book-langs-indic6 (V, 2026-11-28). Each of these six is the one Beuk language
   written in its own script, so the script names it: no word list, nothing a single short token could
   swing. What these tests hold the rule to: every piece of every sourced sample, from 150 characters to
   1,500, is its own language, confidently; English, Hindi, another of the six or a Shahmukhi word mixed
   in does not move it; Hindi with a paragraph of one of them stays Hindi; Punjabi in Shahmukhi (the
   Arabic script) is never pa — Beuk's pa is Gurmukhi only. */

const count = (re: RegExp, s: string) => (s.match(re) ?? []).length;
const letters = (s: string) => count(/[\p{L}\p{M}]/gu, s);
const DEVANAGARI = /\p{Script=Devanagari}/gu;
const LATIN = /\p{Script=Latin}/gu;
const ARABIC = /\p{Script=Arabic}/gu;
/** Words of a script: runs of its letters (a ZWJ or ZWNJ inside a word joins it, as it does in Malayalam or Kannada). */
const wordsOf = (re: RegExp, s: string) => count(new RegExp(`(?:${re.source})(?:${re.source}|[\u200C\u200D])*`, 'gu'), s);
/** The first n space-separated tokens of a text. */
const firstWords = (s: string, n: number) => s.split(/\s+/).slice(0, n).join(' ');
const ownSamples = (lang: string) => SAMPLES.filter((s) => s.lang === lang);
const longest = (lang: string) => ownSamples(lang).filter((s) => s.id !== 'te-5').sort((a, b) => b.text.length - a.text.length)[0]!.text;
/** The first `n` characters of a language's -1 sample, cut back to its last space. */
const head = (lang: string, n: number) => { const t = sample(`${lang}-1`).slice(0, n); return t.slice(0, t.lastIndexOf(' ')); };
/** Beuk's own English: the interface's English strings, joined. */
const ENGLISH = Object.values(UI.en).join(' ');
/** The three Hindi samples, as one Hindi book (the review's host text). */
const HINDI = [sample('hi-1'), sample('hi-2'), sample('hi-3')].join('\n\n');
const english = (n: number) => { const t = ENGLISH.slice(0, n); return t.slice(0, t.lastIndexOf(' ')); };

test('packs: Telugu, Gujarati, Kannada, Odia, Malayalam and Punjabi (Gurmukhi) are book languages with CLDR quotation marks, counted in words', () => {
  // CLDR 49 (cldr-json main, read 2026-11-28: cldr-misc-full delimiters, cldr-localenames-full languages): te, gu, kn,
  // or, ml and pa all quote “…” with ‘…’ inside, as hi, mr and bn do, and name themselves తెలుగు, ગુજરાતી, ಕನ್ನಡ,
  // ଓଡ଼ିଆ, മലയാളം and ਪੰਜਾਬੀ. The English names are CLDR's English ones; pa adds its script in CLDR's own locale
  // pattern, "{0} ({1})" with the script name Gurmukhi, because Beuk's pa is Gurmukhi only. All six are written
  // with spaces between words, so they are counted in words, as Hindi, Bengali and Tamil are.
  const want: Record<string, [string, string]> = {
    te: ['Telugu', '\u0C24\u0C46\u0C32\u0C41\u0C17\u0C41'],
    gu: ['Gujarati', '\u0A97\u0AC1\u0A9C\u0AB0\u0ABE\u0AA4\u0AC0'],
    kn: ['Kannada', '\u0C95\u0CA8\u0CCD\u0CA8\u0CA1'],
    or: ['Odia', '\u0B13\u0B21\u0B3C\u0B3F\u0B06'],
    ml: ['Malayalam', '\u0D2E\u0D32\u0D2F\u0D3E\u0D33\u0D02'],
    pa: ['Punjabi (Gurmukhi)', '\u0A2A\u0A70\u0A1C\u0A3E\u0A2C\u0A40'],
  };
  assert.deepEqual(Object.keys(want), OWN_SCRIPT_LANGS);
  for (const [code, [name, native]] of Object.entries(want)) {
    assert.deepEqual(LANG_PACKS[code], { name, native, dq: ['“', '”'], sq: ['‘', '’'], count: 'words' }, code);
  }
});

test('dictation: Telugu, Gujarati, Kannada and Malayalam have recogniser codes; Odia and Punjabi have none and fall back', () => {
  // te-IN, gu-IN, kn-IN and ml-IN are on Chrome's own Web Speech demo list (read 2026-11-28); Odia and Punjabi are not
  // (tests/localization.test.ts, NO_RECOGNISER, with the evidence).
  assert.deepEqual([DICT_LANGS.te, DICT_LANGS.gu, DICT_LANGS.kn, DICT_LANGS.ml], ['te-IN', 'gu-IN', 'kn-IN', 'ml-IN']);
  assert.equal(DICT_LANGS.or, undefined);
  assert.equal(DICT_LANGS.pa, undefined);
});

test('samples: each of the six has sourced samples in its own script, at least one of 1,500 characters; all but Kannada a public-domain work too', () => {
  for (const lang of OWN_SCRIPT_LANGS) {
    const ss = ownSamples(lang);
    assert.ok(ss.length >= 4, `${lang}: ${ss.length} samples`);
    assert.ok(ss.some((s) => s.text.length >= 1500), `${lang}: a sample of 1,500 characters or more`);
    for (const s of ss) assert.ok(count(OWN_SCRIPT[lang]!, s.text) >= 0.6 * letters(s.text), `${s.id} is written in its own script`);
  }
  // Kannada Wikisource offered no public-domain prose this branch could name (searched 2026-11-28); its samples are Wikipedia's.
  const works = SAMPLES.filter((s) => OWN_SCRIPT_LANGS.includes(s.lang) && /Wikisource/.test(s.source)).map((s) => s.lang).sort();
  assert.deepEqual(works, ['gu', 'ml', 'or', 'pa', 'te']);
});

test('samples: no other sample, and no lang.detect fixture, holds a letter of the six scripts', () => {
  const others = [...SAMPLES.filter((s) => !OWN_SCRIPT_LANGS.includes(s.lang)), ...OTHERS.filter((o) => o.lang !== 'pnb')].map((s) => [s.id, s.text] as const);
  const fixtures = SELF_CHECKS.map(([id]) => [id, fixture(id)] as const);
  for (const [id, text] of [...others, ...fixtures]) {
    for (const lang of OWN_SCRIPT_LANGS) assert.equal(count(OWN_SCRIPT[lang]!, text), 0, `${id} has no ${lang} letter`);
  }
});

for (const size of [150, 300, 600, 1500]) {
  test(`length: every ${size}-character piece of the six languages' samples is its own language, confidently`, (t) => {
    const wrong: string[] = [];
    const per: Record<string, number> = {};
    for (const s of SAMPLES.filter((x) => OWN_SCRIPT_LANGS.includes(x.lang) && x.id !== 'te-5')) {
      pieces(s.text, size).filter((p) => p.length === size).forEach((p, i) => {
        per[s.lang] = (per[s.lang] ?? 0) + 1;
        const det = detect(p);
        if (!det || det.code !== s.lang || !det.strong) wrong.push(`${s.id} piece ${i}: ${show(det)}`);
      });
    }
    for (const lang of OWN_SCRIPT_LANGS) assert.ok((per[lang] ?? 0) >= 1, `${lang}: ${per[lang] ?? 0} pieces of ${size}`);
    t.diagnostic(`${size}-character pieces read: ${OWN_SCRIPT_LANGS.map((l) => `${l} ${per[l]}`).join(', ')}`);
    assert.deepEqual(wrong, []);
  });
}

test('mixed: Telugu prose that quotes English verse (te-5, Kanyasulkam, 1895) is Telugu, confidently, as a whole and in every 600-character piece', () => {
  const t = sample('te-5');
  assert.ok(count(LATIN, t) >= 200, `te-5 quotes English: ${count(LATIN, t)} Latin letters`);
  const whole = detect(t);
  assert.ok(whole && whole.code === 'te' && whole.strong, show(whole));
  const wrong = pieces(t, 600).filter((p) => p.length === 600).map(detect).map((d, i) => (d && d.code === 'te' ? '' : `piece ${i}: ${show(d)}`)).filter(Boolean);
  assert.deepEqual(wrong, []);
});

for (const lang of OWN_SCRIPT_LANGS) {
  test(`mixed: a ${lang} book with English in it is ${lang} — confidently when English is the smaller part, as a guess when it is close to half`, () => {
    const little = longest(lang) + '\n\n' + english(500);
    const det1 = detect(little);
    assert.ok(det1 && det1.code === lang && det1.strong, `${lang} + 500 characters of English -> ${show(det1)}`);
    const much = head(lang, 600) + '\n\n' + english(900);
    const own = count(OWN_SCRIPT[lang]!, much), latin = count(LATIN, much);
    assert.ok(own / (own + latin) > 0.35 && own / (own + latin) < 0.5, `precondition: ${lang} is ${(100 * own / (own + latin)).toFixed(0)}% of the letters`);
    const det2 = detect(much);
    assert.ok(det2 && det2.code === lang && !det2.strong, `${lang} 600 + English 900 -> ${show(det2)}`);
  });

  test(`mixed: a ${lang} book with Hindi in it is ${lang}, even when the Hindi is a third of its words`, () => {
    const firstSentence = sample('hi-1').slice(0, sample('hi-1').indexOf('।') + 1);
    const det1 = detect(longest(lang) + '\n\n' + firstSentence);
    assert.ok(det1 && det1.code === lang && det1.strong, `${lang} + one Hindi sentence -> ${show(det1)}`);
    // Hindi words for 60% as many as the article has: Hindi is 37.5% of the words, and the book is mostly the article.
    const article = longest(lang);
    const t = article + '\n\n' + firstWords(HINDI, Math.floor(0.6 * wordsOf(OWN_SCRIPT[lang]!, article)));
    const own = wordsOf(OWN_SCRIPT[lang]!, t), deva = wordsOf(DEVANAGARI, t);
    assert.ok(deva >= (own + deva) / 3 && own > deva, `precondition: ${deva} Hindi words, ${own} ${lang} words`);
    const det2 = detect(t);
    assert.equal(det2?.code, lang, `${lang} + ${deva} Hindi words -> ${show(det2)}`);
  });

  test(`mixed: a Hindi book with a whole ${lang} article in it stays Hindi, confidently, while Hindi has more words — though ${lang} may have more letters`, () => {
    // The review's case (hi-1 + hi-2 + hi-3 + te-1): Telugu has more code points than Devanagari, fewer words. Main read it
    // as confident Hindi, because it did not count these scripts at all; it still does. Where the -1 article has as many
    // words as the Hindi or more (pa-1), its first words stand in, at 80% of the Hindi count.
    const article = sample(`${lang}-1`);
    const room = Math.floor(0.8 * wordsOf(DEVANAGARI, HINDI));
    const t = HINDI + '\n\n' + (wordsOf(OWN_SCRIPT[lang]!, article) < room ? article : firstWords(article, room));
    const own = wordsOf(OWN_SCRIPT[lang]!, t), deva = wordsOf(DEVANAGARI, t);
    assert.ok(deva > own, `precondition: ${deva} Hindi words, ${own} ${lang} words`);
    if (lang === 'te') assert.ok(count(OWN_SCRIPT.te!, t) > count(DEVANAGARI, t), 'the review\'s case: more Telugu letters than Devanagari ones');
    const det = detect(t);
    assert.ok(det && det.code === 'hi' && det.strong, `Hindi + ${lang}-1 -> ${show(det)}`);
  });

  test(`mixed: a Hindi book quoting a ${lang} paragraph is Hindi`, () => {
    const t = [sample('hi-1'), sample('hi-2'), sample('hi-3'), head(lang, 600)].join('\n\n');
    assert.ok(count(DEVANAGARI, t) > count(OWN_SCRIPT[lang]!, t), 'precondition: more Devanagari');
    const det = detect(t);
    assert.ok(det && det.code === 'hi' && det.strong, `Hindi + ${lang} 600 -> ${show(det)}`);
  });

  test(`mixed: a ${lang} book quoting a paragraph of each of the other five is ${lang}, confidently`, () => {
    const wrong: string[] = [];
    for (const other of OWN_SCRIPT_LANGS.filter((o) => o !== lang)) {
      const det = detect(longest(lang) + '\n\n' + head(other, 300));
      if (!det || det.code !== lang || !det.strong) wrong.push(`${lang} + ${other} 300 -> ${show(det)}`);
    }
    assert.deepEqual(wrong, []);
  });
}

test('one word does not move a book: English and Hindi prose naming each of the six in its own script stay English and Hindi, confidently', () => {
  const en = fixture('lang.detect.english-stays-en');
  for (const lang of OWN_SCRIPT_LANGS) {
    const name = LANG_PACKS[lang]!.native;
    const e = detect(en + ' ' + name);
    assert.ok(e && e.code === 'en' && e.strong, `English + ${name} -> ${show(e)}`);
    const h = detect(sample('hi-1') + ' ' + name);
    assert.ok(h && h.code === 'hi' && h.strong, `Hindi + ${name} -> ${show(h)}`);
  }
});

/* ------------------------------------------------ Punjabi: Gurmukhi is pa, Shahmukhi is not */

const shahmukhi = OTHERS.filter((o) => o.lang === 'pnb');

test('Shahmukhi is not pa: Western Punjabi Wikipedia prose (Arabic script) is read as Urdu, never as Punjabi', () => {
  // Beuk's pa is Punjabi in Gurmukhi. Punjabi in Shahmukhi shares the Arabic script and Urdu's extra letters (ٹ ڈ ڑ ے ھ),
  // and Beuk has no Shahmukhi Punjabi, so the detector's Arabic-script reading names it Urdu, right to left.
  assert.ok(shahmukhi.length >= 2, `${shahmukhi.length} Shahmukhi samples`);
  for (const s of shahmukhi) {
    assert.ok(s.source && s.licence, `${s.id} names its source`);
    assert.equal(count(OWN_SCRIPT.pa!, s.text), 0, `${s.id} has no Gurmukhi`);
    const det = detect(s.text);
    assert.ok(det && det.code === 'ur', `${s.id} -> ${show(det)}`);
    assert.ok(LANG_PACKS.ur!.rtl, 'and Urdu is right to left');
  }
});

test('Shahmukhi is not pa: Gurmukhi prose with Shahmukhi in it is pa; Shahmukhi prose with a little Gurmukhi is not', () => {
  // pa-4 (the Punjabi Wikipedia's own article on the language) writes its name in both scripts.
  assert.ok(count(ARABIC, sample('pa-4')) >= 5, 'pa-4 carries a Shahmukhi word');
  const both = longest('pa') + '\n\n' + shahmukhi[0]!.text;
  assert.ok(count(OWN_SCRIPT.pa!, both) > count(ARABIC, both), 'precondition: more Gurmukhi');
  assert.equal(detect(both)?.code, 'pa', show(detect(both)));
  for (const s of shahmukhi) {
    const t = s.text + '\n\n' + head('pa', 150);
    const det = detect(t);
    assert.ok(det && det.code === 'ur', `${s.id} + Gurmukhi 150 -> ${show(det)}`);
  }
});

/* BEUK:langevidence (2026-12-25) — a language is named on evidence of that language, and never because the text is none of
   its neighbours; and it is named only when Beuk has books in it. Both halves: with the languages Beuk has, and with
   Bodo, Dogri, Konkani, Maithili, Sanskrit, Kashmiri, Sindhi, Manipuri and Santali given a pack.
   sa-1 is the Gita (sourced, above). The other lines are made here of each language's own small words and are no
   literature: they test which words the detector hears, not the language. */
const NINE = ['brx', 'doi', 'kok', 'mai', 'sa', 'ks', 'sd', 'mni-Mtei', 'sat'];
const packs = sandbox.LANG_PACKS as Record<string, unknown>;
const withPacks = (codes: string[], run: () => void) => {
  const had = codes.filter((c) => !packs[c]);
  had.forEach((c) => { packs[c] = { name: c }; });
  try { run(); } finally { had.forEach((c) => { delete packs[c]; }); }
};
const withoutPacks = (codes: string[], run: () => void) => {
  const kept = codes.filter((c) => packs[c]).map((c) => [c, packs[c]] as const);
  kept.forEach(([c]) => { delete packs[c]; });
  try { run(); } finally { kept.forEach(([c, p]) => { packs[c] = p; }); }
};
const OWN: Record<string, string> = {
  brx: 'बियो दैमायाव थांदों आरो बिथाङा गासै मानसिखौ नुदों। आं नोंजों रायज्लायबाय, नोंनि न’खौ नुबाय आरो गथफोरखौ लिंबाय।',
  doi: 'ओह् उसदे कन्नै गेआ ते उत्थें नदी दे कंढै बैठा होआ। उसदी गल्ल कुसै नेईं सुनी, ते जेह्ड़े लोक आए, ओह् बी चली गे।',
  kok: 'तो आनी ताची आवय न्हंयेचेर गेल्लीं आनी थंय कोण ना आसलो। ताका खूब बरें दिसलें, पूण हांव थंय वचूंक ना आसलो, म्हण ताणें म्हाका सांगलें.',
  mai: 'ओ नदीक कात मे ठाढ़ छलाह आ हुनक संग कियो नहि छल। एहि गाम मे सभ लोक सुतल अछि, आ ओहि घर मे इजोत अछि, सँझुका गप्प सँ ओ प्रसन्न छथि।',
  ks: 'سُہ اوس دٔریاوس پؠٹھ تہٕ تَمِس سۭتؠ اوس نہٕ کانٛہہ۔ گامس منٛز چھُ سوٗرُے شؠنٛگِتھ، تہٕ اکھ گَرٕ چھُ منٛز پرٛزلان۔',
  sd: 'هو درياهه جي ڪناري تي بيٺو هو ۽ ان سان گڏ ڪير به نه هو. ڳوٺ ۾ سڀ ماڻهو ستل آهن ۽ هڪ گھر ۾ ڏيئو ٻري ٿو.',
  'mni-Mtei': 'ꯃꯍꯥꯛ ꯇꯨꯔꯦꯜ ꯃꯄꯥꯟꯗ ꯂꯦꯞꯂꯝꯃꯤ ꯑꯗꯨꯒ ꯃꯍꯥꯛꯀ ꯂꯣꯏꯅꯕ ꯀꯅꯥꯁꯨ ꯂꯩꯔꯝꯗꯦ꯫',
  sat: 'ᱩᱱᱤ ᱫᱚ ᱜᱟᱰᱟ ᱟᱲᱮ ᱨᱮ ᱛᱤᱸᱜᱩ ᱠᱟᱱ ᱛᱟᱦᱮᱸ ᱟᱨ ᱩᱱᱤ ᱥᱟᱶ ᱚᱠᱚᱭ ᱦᱚᱸ ᱵᱟᱝ ᱛᱟᱦᱮᱸ ᱠᱟᱱ ᱛᱟᱭᱟ᱾',
};
const own9 = (code: string) => (code === 'sa' ? sample9('sa-1') : `${OWN[code]!} `.repeat(4));
const sample9 = (id: string) => (JSON.parse(readFileSync(path.join(ROOT, 'tests', 'fixtures', 'book-lang-samples.json'), 'utf8')) as { notBookLanguages: Sample[] }).notBookLanguages.find((s) => s.id === id)!.text;

for (const code of NINE) {
  test(`${code}: named, confidently, where Beuk has books in it; where it has none, nothing is said, never a neighbour's name`, () => {
    withPacks(NINE, () => assert.equal(show(detect(own9(code))), `${code} (strong)`));
    withoutPacks(NINE, () => assert.equal(show(detect(own9(code))), 'no signal'));
  });
}

test('with all nine there, the texts of the languages Beuk had are read exactly as without them', () => {
  for (const s of SAMPLES) {
    let without = '';
    withoutPacks(NINE, () => { without = show(detect(s.text)); });
    withPacks(NINE, () => assert.equal(show(detect(s.text)), without, s.id));
    assert.match(without, new RegExp(`^${s.lang} `), s.id);
  }
});

test('a text whose letters are mostly not Latin is never given a Latin-script language, whatever Latin words stand in it', () => {
  const latin = ' Henrik Lindholm, Marta Kovac, Brno, Praha 1938 a je to na se v ze';
  withoutPacks(NINE, () => {
    for (const code of ['mni-Mtei', 'sat']) assert.equal(show(detect((`${OWN[code]!} `.repeat(3) + latin).repeat(4))), 'no signal', code);
    /* Sinhala and Georgian: scripts Beuk has no book language in */
    assert.equal(show(detect(('ඔහු ගඟ අසල සිටගෙන සිටියේය ගමේ සියල්ලෝම නිදාගෙන සිටියහ '.repeat(3) + latin).repeat(4))), 'no signal');
    assert.equal(show(detect(('ის მდინარის პირას იდგა და სოფელში ყველას ეძინა იმ დილით ნისლი იყო '.repeat(3) + latin).repeat(4))), 'no signal');
  });
});
