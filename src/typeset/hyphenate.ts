/* Where a word may be divided: Liang's method (F. M. Liang, "Word Hy-phen-a-tion by Com-put-er", 1983), the one TeX
   uses, over the pattern files of the hyph-utf8 project. A language is one pattern file in vendor/hyphenation, one
   line in tools/typeset/typeset.mjs and one in LANGUAGES below. Pure: no DOM, no dependencies. */
import { EN_US } from './patterns/en-us.js';
import { EN_GB } from './patterns/en-gb.js';

export interface PatternFile {
  /** The fewest letters left before and after a division. */
  left: number; right: number;
  /** The patterns, separated by spaces: letters with the odd/even weights between them. */
  patterns: string;
  /** Whole words with their only divisions marked, separated by spaces. */
  exceptions: string;
}

/** Language tags, most exact first; a tag not listed falls back to its first part ('en-NZ' → 'en'). */
const LANGUAGES: Record<string, PatternFile> = {
  en: EN_US, 'en-us': EN_US, 'en-gb': EN_GB, 'en-au': EN_GB, 'en-nz': EN_GB, 'en-ie': EN_GB, 'en-in': EN_GB, 'en-za': EN_GB,
};

/** The places a word (letters only) may be divided: each is the number of letters before the hyphen. */
export type Hyphenator = (word: string) => number[];

export function compilePatterns(f: PatternFile): Hyphenator {
  const map = new Map<string, number[]>();
  let longest = 0;
  for (const p of f.patterns.split(' ')) {
    if (!p) continue;
    let letters = '';
    const weights = [0];
    for (const ch of p) {
      if (ch >= '0' && ch <= '9') weights[weights.length - 1] = Number(ch);
      else { letters += ch; weights.push(0); }
    }
    map.set(letters, weights);
    longest = Math.max(longest, letters.length);
  }
  const known = new Map<string, number[]>();
  for (const x of f.exceptions.split(' ')) {
    if (!x) continue;
    const at: number[] = [];
    let n = 0;
    for (const ch of x) { if (ch === '-') at.push(n); else n += 1; }
    known.set(x.replace(/-/g, ''), at);
  }
  const memo = new Map<string, number[]>();
  return (word) => {
    const w = word.toLowerCase();
    // a letter whose lower case is longer than itself (İ) would shift every place after it
    if (w.length !== word.length) return [];
    let out = memo.get(w);
    if (out) return out;
    const fixed = known.get(w);
    if (fixed) out = fixed.filter((q) => q >= f.left && w.length - q >= f.right);
    else {
      const s = '.' + w + '.';
      const v = new Array<number>(s.length + 1).fill(0);
      for (let i = 0; i < s.length; i++) {
        for (let k = 1; k <= longest && i + k <= s.length; k++) {
          const p = map.get(s.slice(i, i + k));
          if (p) for (let j = 0; j <= k; j++) if (p[j] > v[i + j]) v[i + j] = p[j];
        }
      }
      out = [];
      for (let q = f.left; q <= w.length - f.right; q++) if (v[q + 1] % 2) out.push(q);
    }
    memo.set(w, out);
    return out;
  };
}

const compiled = new Map<PatternFile, Hyphenator>();

/** The hyphenator for a language tag, or null when Beuk holds no patterns for it. */
export function hyphenatorFor(tag: string): Hyphenator | null {
  const t = tag.trim().toLowerCase();
  const f = Object.hasOwn(LANGUAGES, t) ? LANGUAGES[t] : Object.hasOwn(LANGUAGES, t.split('-')[0]) ? LANGUAGES[t.split('-')[0]] : null;
  if (!f) return null;
  let h = compiled.get(f);
  if (!h) { h = compilePatterns(f); compiled.set(f, h); }
  return h;
}
