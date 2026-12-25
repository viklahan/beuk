/* Where a word may be divided: Liang's method (F. M. Liang, "Word Hy-phen-a-tion by Com-put-er", 1983), the one TeX
   uses, over the pattern files of the hyph-utf8 project. A language is one hyph-*.tex in vendor/hyphenation and one
   line in tools/typeset/typeset.mjs, which makes a data file of it (deploy/renderer/hyphenation); whoever runs the
   engine hands it the files of the languages the book is in. Pure: no DOM, no dependencies. */

export interface PatternFile {
  /** The fewest letters left before and after a division. */
  left: number; right: number;
  /** The patterns, separated by spaces: letters with the odd/even weights between them. */
  patterns: string;
  /** Whole words with their only divisions marked, separated by spaces. */
  exceptions: string;
  /** Words with a capital are divided like any other (German writes every noun with one). */
  capitals?: boolean;
  /** Serbian Cyrillic is read letter by letter into the Latin alphabet the patterns are in. */
  serbian?: boolean;
}

/** Language tag (lower case) → its patterns; null for a language there are none for: it is set without dividing words. */
export type Patterns = Record<string, PatternFile | null>;

/** The places a word (letters only) may be divided: each is the number of letters before the hyphen. */
export interface Hyphenator {
  (word: string): number[];
  capitals?: boolean;
  /** The places that leave but two letters for the next line, where the language's own rule asks for more: for a line
   *  nothing else can save. */
  stubs?: (word: string) => number[];
}

const SERBIAN: Record<string, string> = Object.fromEntries('а=a б=b в=v г=g д=d ђ=đ е=e ж=ž з=z и=i ј=j к=k л=l љ=lj м=m н=n њ=nj о=o п=p р=r с=s т=t ћ=ć у=u ф=f х=h ц=c ч=č џ=dž ш=š'.split(' ').map((x) => x.split('=')));

/** Divides a Cyrillic word where its Latin spelling divides; never inside a letter that Latin writes with two. */
function throughLatin(latin: Hyphenator): Hyphenator {
  return (word) => {
    const w = word.toLowerCase();
    if (!Object.hasOwn(SERBIAN, w[0])) return latin(word);
    const ends = new Map<number, number>();
    let s = '';
    for (let i = 0; i < w.length; i++) {
      if (!Object.hasOwn(SERBIAN, w[i])) return [];
      s += SERBIAN[w[i]];
      ends.set(s.length, i + 1);
    }
    return latin(s).map((q) => ends.get(q) ?? 0).filter((q) => q >= 2 && w.length - q >= 2);
  };
}

export function compilePatterns(f: PatternFile): Hyphenator {
  const left = Math.max(2, f.left), right = Math.max(2, f.right); // one letter alone is never left behind (Greek's file allows it)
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
  const stubs = new Map<string, number[]>();
  const h: Hyphenator = (word) => {
    const w = word.toLowerCase();
    // a letter whose lower case is longer than itself (İ) would shift every place after it
    if (w.length !== word.length) return [];
    let out = memo.get(w);
    if (out) return out;
    const fixed = known.get(w);
    const all: number[] = fixed ? fixed.filter((q) => q >= left && w.length - q >= 2) : [];
    if (!fixed) {
      const s = '.' + w + '.';
      const v = new Array<number>(s.length + 1).fill(0);
      for (let i = 0; i < s.length; i++) {
        for (let k = 1; k <= longest && i + k <= s.length; k++) {
          const p = map.get(s.slice(i, i + k));
          if (p) for (let j = 0; j <= k; j++) if (p[j] > v[i + j]) v[i + j] = p[j];
        }
      }
      for (let q = left; q <= w.length - 2; q++) if (v[q + 1] % 2) all.push(q);
    }
    out = all.filter((q) => w.length - q >= right);
    if (out.length < all.length) stubs.set(w, all.filter((q) => w.length - q < right));
    memo.set(w, out);
    return out;
  };
  const out = f.serbian ? throughLatin(h) : h;
  if (f.capitals) out.capitals = true;
  if (!f.serbian && right > 2) out.stubs = (word) => { h(word); return stubs.get(word.toLowerCase()) ?? []; };
  return out;
}

const COMPILED = new WeakMap<object, Hyphenator>();

/** The hyphenators of the languages a book is in, each compiled once, when it is first asked for. */
export class Hyphenators {
  private made = new Map<string, Hyphenator | null>();
  constructor(private patterns: Patterns) {}
  /** The hyphenator for a language tag, or null when no patterns were handed over for it. */
  for(tag: string): Hyphenator | null {
    const t = tag.trim().toLowerCase();
    let h = this.made.get(t);
    if (h === undefined) {
      const f = Object.hasOwn(this.patterns, t) ? this.patterns[t] : null;
      // (the previews set one chapter after another with the same patterns: compiling them takes longer than the chapter)
      h = f ? COMPILED.get(f) ?? compilePatterns(f) : null;
      if (f && h) COMPILED.set(f, h);
      this.made.set(t, h);
    }
    return h;
  }
}
