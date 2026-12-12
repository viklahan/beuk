import assert from 'node:assert/strict';
import test from 'node:test';
import offensiveData from '../src/generators/offensive-words.json' with { type: 'json' };
import { OFFENSIVE_LIST_OF, offensiveHit, offensiveTermIn } from '../src/generators/offensive.js';
import { BOOK_LANGUAGES, type GeneratedItem, type GenerateKind, type NameItem } from '../src/generators/types.js';
import { generateDeterministic } from '../studio/src/generators/deterministic.js';
import { LANGUAGE_POOLS } from '../studio/src/generators/pools/index.js';

/* V's ruling B (2026-12-01): a real offensive-word list, cited, applied to every generated item. The list is LDNOOBW's
   (CC BY 4.0), pinned to one commit; languages it has no list for are said, not invented. */

const data = offensiveData as { _source: string; _commit: string; _licence: string; _languages: string; lists: Record<string, string[]> };
const KINDS: GenerateKind[] = ['names', 'titles', 'chapters', 'epigraphs', 'frames', 'prompts', 'images'];

test('the list is cited: source, licence, pinned commit, and which languages have none', () => {
  assert.match(data._source, /github\.com\/LDNOOBW\/List-of-Dirty-Naughty-Obscene-and-Otherwise-Bad-Words/);
  assert.match(data._licence, /CC BY 4\.0/);
  assert.match(data._commit, /^[0-9a-f]{40}$/);
  for (const code of new Set(Object.values(OFFENSIVE_LIST_OF).filter((x): x is string => !!x))) {
    assert.ok((data.lists[code] ?? []).length > 10, `list ${code} is there`);
  }
  for (const lang of BOOK_LANGUAGES) {
    const own = OFFENSIVE_LIST_OF[lang] ?? null;
    if (!own) assert.ok(data._languages.includes(lang), `${lang}: said to have no list of its own`);
  }
});

test('whole words in spaced languages; in Chinese a one-character term only standing alone', () => {
  const en = data.lists.en!;
  const word = en.find((w) => /^[a-z]{5,}$/.test(w))!;
  assert.equal(offensiveTermIn(`A quiet ${word} by the sea`, 'en'), word);
  assert.equal(offensiveTermIn(`A quiet ${word.toUpperCase()}!`, 'en'), word);
  assert.equal(offensiveTermIn(`A quiet x${word}y by the sea`, 'en'), null, 'inside a longer word it is another word');
  const single = data.lists.zh!.find((w) => /^\p{Script=Han}$/u.test(w))!;
  assert.equal(offensiveTermIn(`今天${single}很好`, 'zh'), null, 'a one-character term inside other characters');
  assert.equal(offensiveTermIn(`今天 ${single} 很好`, 'zh'), single);
  const two = data.lists.zh!.find((w) => /^\p{Script=Han}{2,}$/u.test(w))!;
  assert.equal(offensiveTermIn(`今天${two}很好`, 'zh'), two, 'a longer term anywhere in unspaced text');
  // a Latin term in an unspaced language's list is matched as whole words, never inside an English word
  const latin = data.lists.ja!.find((w) => /^[a-z]{2,}$/i.test(w))!;
  assert.equal(offensiveTermIn(`${latin}x grove`, 'ja'), null);
  assert.equal(offensiveTermIn(`a ${latin} grove`, 'ja'), latin.toLowerCase());
  // Thai keeps its vowel signs (marks): a listed word is found whole, and is not broken into its consonants
  const th = data.lists.th!.find((w) => /\p{M}/u.test(w) && /^\p{Script=Thai}+$/u.test(w))!;
  assert.equal(offensiveTermIn(`คำว่า${th}ในประโยค`, 'th'), th.normalize('NFKC'));
  assert.equal(offensiveTermIn('กิตติ', 'th'), null, 'an ordinary name whose consonants are listed letters');
});

test('every pool language and kind, many seeds: nothing generated holds a listed word', () => {
  for (const language of BOOK_LANGUAGES) {
    for (const kind of KINDS) {
      for (let s = 0; s < 4; s++) {
        const { items } = generateDeterministic({ kind, count: 5, language, seed: `clean-${s}` });
        for (const it of items) assert.equal(offensiveHit(it), null, `${language} ${kind} ${it.id}`);
      }
    }
  }
});

test('the filter bites: a listed word put into a pool never comes out', () => {
  const pool = LANGUAGE_POOLS.en;
  const bad = data.lists.en!.find((w) => /^[a-z]{5,}$/.test(w))!;
  const saved = { epigraphs: pool.epigraphs, f: pool.given.f, telegram: pool.frames.telegram };
  try {
    // epigraphs: only the poisoned one, then only a clean one (the control)
    pool.epigraphs = [{ text: `The ${bad} kept the lamp lit all winter.`, attributedTo: 'Orin Halvorsen' }];
    const poisoned = generateDeterministic({ kind: 'epigraphs', count: 1, language: 'en', seed: 'bite-1' }).items;
    assert.deepEqual(poisoned, [], 'the poisoned epigraph is not offered');
    pool.epigraphs = [{ text: 'The keeper kept the lamp lit all winter.', attributedTo: 'Orin Halvorsen' }];
    assert.equal(generateDeterministic({ kind: 'epigraphs', count: 1, language: 'en', seed: 'bite-1' }).items.length, 1, 'control');
    // names: a poisoned given name among clean ones, over many seeds
    pool.given.f = [...saved.f, { display: bad.charAt(0).toUpperCase() + bad.slice(1), transliteration: null, meaning: 'injected' }];
    for (let s = 0; s < 60; s++) {
      for (const it of generateDeterministic({ kind: 'names', count: 5, language: 'en', nameKind: 'person', gender: 'f', seed: `bite-n-${s}` }).items) {
        assert.equal(normalize((it as NameItem).display).includes(bad), false, it.id);
      }
    }
    // frames: a poisoned field value
    pool.frames.telegram = [{ fields: [{ label: 'From', value: `Harbour ${bad} office` }, { label: 'To', value: 'Quay' }] }];
    assert.deepEqual(generateDeterministic({ kind: 'frames', count: 1, language: 'en', frameKind: 'telegram', seed: 'bite-f' }).items, []);
  } finally {
    pool.epigraphs = saved.epigraphs;
    pool.given.f = saved.f;
    pool.frames.telegram = saved.telegram;
  }
});

test('every kind is screened: a listed word in any text field of any item is found', () => {
  const bad = data.lists.en!.find((w) => /^[a-z]{5,}$/.test(w))!;
  const items: GeneratedItem[] = [
    { id: 'title-x', style: 'literary', language: 'en', title: `The ${bad}`, subtitle: null, tagline: 't', seedRef: 's' },
    { id: 'chapter-x', style: 'classic', language: 'en', title: 'One', subtitle: null, note: `a ${bad} note`, seedRef: 's' },
    { id: 'scene-x', kind: 'scene', language: 'en', title: 'T', prompt: 'p', hook: `${bad}`, seedRef: 's' },
    { id: 'image-x', use: 'cover', medium: 'woodcut', aspectRatio: '2:3', language: 'en', title: 'T', prompt: 'p', altText: `a ${bad}`, seedRef: 's' },
    { id: 'person-x', kind: 'person', language: 'hi', display: 'नाम', transliteration: `Nam ${bad}`, gender: 'f', meaning: 'm', seedRef: 's' },
  ];
  for (const it of items) assert.equal(offensiveHit(it), bad, it.id);
});

function normalize(s: string): string {
  return s.toLowerCase();
}
