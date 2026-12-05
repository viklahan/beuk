import offensiveData from './offensive-words.json' with { type: 'json' };
import type { GeneratedItem } from './types.js';
import { collectStrings } from './validate.js';

/**
 * The Workshop's offensive-word screen (V's ruling, 2026-12-01). Every item the offline generator makes is checked,
 * every text field of it (names, titles, chapter names, epigraphs, frames, prompts, image prompts), against a published
 * list: LDNOOBW's, CC BY 4.0, pinned to one commit in `offensive-words.json` (its `_source`, `_licence`, `_commit` and
 * `_maintenance` say which, and what was done to it: nothing). An item that holds a listed word is not offered.
 *
 * Which list: the item's language's own (OFFENSIVE_LIST_OF), and English for every item (Latin transliterations,
 * English loan words). Languages LDNOOBW has no list for are checked against English only; no list is invented.
 *
 * How it matches: both sides are put in one form (NFKC, lower case, punctuation as spaces; combining marks KEPT: Thai
 * and Indic vowel signs are marks, and dropping them, as validate.ts normalizeForMatch does for Latin accents, breaks
 * those words into single letters). In space-delimited languages a listed word or phrase counts only as whole words.
 * Japanese, Chinese and Thai do not put spaces between words, so there a listed term of two or more characters counts
 * anywhere in that script's text, and a one-character term only when it stands alone between spaces or punctuation (in
 * Chinese, single characters such as 奶 or 卵 are listed and are also parts of everyday words). A Latin-letter term in
 * those three lists ("sm", say) counts as whole words, as in any spaced language: as a substring it would match inside
 * English words ("small").
 */

type Lists = Record<string, readonly string[]>;
const LISTS = (offensiveData as { lists: Lists }).lists;

/** The list each book language is checked against, besides English; null when LDNOOBW has none for it. */
export const OFFENSIVE_LIST_OF: Readonly<Record<string, string | null>> = {
  en: 'en', 'en-GB': 'en', nb: 'no', 'zh-Hans': 'zh', 'zh-Hant': 'zh',
  ar: 'ar', cs: 'cs', da: 'da', de: 'de', es: 'es', fa: 'fa', fi: 'fi', fr: 'fr', hi: 'hi', hu: 'hu', it: 'it',
  ja: 'ja', ko: 'ko', nl: 'nl', pl: 'pl', pt: 'pt', ru: 'ru', sv: 'sv', th: 'th', tr: 'tr',
};
const UNSPACED = new Set(['ja', 'zh', 'th']);

/** One form for both sides: NFKC, lower case, apostrophes as one, other punctuation as spaces, marks kept. */
export function normalizeTerm(raw: string): string {
  return raw
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[’'`]/g, "'")
    .replace(/[^\p{L}\p{M}\p{N}\s']/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
const LATIN_ONLY = /^[\p{Script=Latin}\p{N}\p{M}\s']+$/u;

type Prepared = { spaced: Set<string>; substrings: string[]; alone: Set<string> };
const prepared = new Map<string, Prepared>();
function prepare(code: string): Prepared {
  let p = prepared.get(code);
  if (p) return p;
  p = { spaced: new Set(), substrings: [], alone: new Set() };
  for (const raw of LISTS[code] ?? []) {
    const n = normalizeTerm(raw);
    if (!n) continue;
    if (!UNSPACED.has(code) || LATIN_ONLY.test(n)) p.spaced.add(n);
    else if ([...n.replace(/\s+/g, '')].length >= 2) p.substrings.push(n.replace(/\s+/g, ''));
    else p.alone.add(n);
  }
  prepared.set(code, p);
  return p;
}

/** The first listed term `text` holds for list `code`, or null. */
export function offensiveTermIn(text: string, code: string): string | null {
  const n = normalizeTerm(text);
  if (!n) return null;
  const p = prepare(code);
  const padded = ` ${n} `;
  for (const term of p.spaced) if (padded.includes(` ${term} `)) return term;
  if (p.substrings.length || p.alone.size) {
    const joined = n.replace(/\s+/g, '');
    for (const term of p.substrings) if (joined.includes(term)) return term;
    for (const tok of n.split(' ')) if (p.alone.has(tok)) return tok;
  }
  return null;
}

/** The listed term an item holds in any of its text fields (its language's list, then English), or null. */
export function offensiveHit(item: GeneratedItem): string | null {
  const own = OFFENSIVE_LIST_OF[item.language] ?? null;
  const codes = own && own !== 'en' ? [own, 'en'] : ['en'];
  for (const { field, value } of collectStrings(item)) {
    if (field === 'seedRef') continue;
    for (const code of codes) {
      const hit = offensiveTermIn(value, code);
      if (hit) return hit;
    }
  }
  return null;
}
