/* The order letters stand in on a line that holds both directions (Unicode's bidirectional algorithm, UAX #9).

   A paragraph gets its levels as a whole: whether "14-B" runs one way or the other depends on the words before it, on the
   other half of a bracket, on what follows. A line the engine makes a block of its own would be read as a paragraph of
   its own and lose all that, so the levels are worked out here over the whole paragraph, and the DOM adapter gives each
   line that would come out otherwise the order they say.

   There are no isolates or embeddings here (a paragraph with any is left to the browser): one level run, whose ends have
   the paragraph's own direction. */

/** Bidi_Class of every character, as runs from U+0000 on: a letter (R, A for AL, E for EN, P for ES, T for ET, N for AN,
 *  C for CS, M for NSM, Z for BN, X for the explicit marks, B, S, W, O for ON, L) and how many, in base 36. Made by tools/typeset/bidi.py
 *  from Unicode 15.1. */
const CLASSES = [
  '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',
].join('');
/** The brackets that pair (BidiBrackets.txt), each opening one before its closing one. */
const PAIRS = '()[]{}\u0f3a\u0f3b\u0f3c\u0f3d\u169b\u169c\u2045\u2046\u207d\u207e\u208d\u208e\u2308\u2309\u230a\u230b\u2329\u232a'
  + '\u2768\u2769\u276a\u276b\u276c\u276d\u276e\u276f\u2770\u2771\u2772\u2773\u2774\u2775\u27c5\u27c6\u27e6\u27e7\u27e8\u27e9\u27ea\u27eb\u27ec\u27ed\u27ee\u27ef'
  + '\u2983\u2984\u2985\u2986\u2987\u2988\u2989\u298a\u298b\u298c\u298d\u2990\u298f\u298e\u2991\u2992\u2993\u2994\u2995\u2996\u2997\u2998\u29d8\u29d9\u29da\u29db\u29fc\u29fd'
  + '\u2e22\u2e23\u2e24\u2e25\u2e26\u2e27\u2e28\u2e29\u2e55\u2e56\u2e57\u2e58\u2e59\u2e5a\u2e5b\u2e5c\u3008\u3009\u300a\u300b\u300c\u300d\u300e\u300f\u3010\u3011'
  + '\u3014\u3015\u3016\u3017\u3018\u3019\u301a\u301b\ufe59\ufe5a\ufe5b\ufe5c\ufe5d\ufe5e\uff08\uff09\uff3b\uff3d\uff5b\uff5d\uff5f\uff60\uff62\uff63';

let ends: number[] | null = null;
let kinds = '';
function classOf(cp: number): string {
  if (!ends) {
    ends = [];
    let at = 0;
    for (const m of CLASSES.matchAll(/([A-Z])([0-9a-z]*)/g)) { at += m[2] ? parseInt(m[2], 36) : 1; ends.push(at); kinds += m[1]; }
  }
  let lo = 0, hi = ends.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (ends[mid] > cp) hi = mid; else lo = mid + 1; }
  return kinds[lo] ?? 'L';
}

const RTL = /[\u0590-\u08ff\u200f\ufb1d-\ufdff\ufe70-\ufeff\u{10800}-\u{10fff}\u{1e800}-\u{1efff}]/u;
/** Holds letters (or digits) of a script that runs from right to left. */
export const rightToLeft = (text: string): boolean => RTL.test(text);
/** Holds the marks that set directions by hand, which are not worked out here. */
export const explicitMarks = (text: string): boolean => /[\u2028-\u202e\u2066-\u2069]/.test(text);

/* Signs with no direction of their own and no part in a number; no brackets, which take after what is inside them.
 * (Arabic's own question mark, semicolon and full stop count as its letters: only in a line of those.) */
const SIGNS = ' \\t\\n\\r\\f\\u00a0\\u00ad\\u200c\\u200d.,;:!?/\'"\\u2013\\u2014\\u2018-\\u201e\\u2026\\u2010-';
const RIGHT = '\\u0590-\\u08ff\\ufb1d-\\ufdff\\ufe70-\\ufeff';
const ONE_WAY = [
  new RegExp(`^(?=[^]*(?![${RIGHT}])[\\p{Lu}\\p{Ll}\\p{Lo}])(?:(?![${RIGHT}])\\p{L}|[\\u0300-\\u036f${SIGNS}])+$`, 'u'),
  new RegExp(`^(?=[^]*(?=[${RIGHT}])\\p{Lo})(?:(?=[${RIGHT}])[\\p{L}\\p{Mn}]|[\\u0300-\\u036f\\u060c\\u061b\\u061f\\u06d4${SIGNS}])+$`, 'u'),
];
/** Whether a line can only come out one way, whatever stands before and after it in its paragraph: it holds letters of the
 *  paragraph's own direction and none of the other, no digit and no bracket. Every sign then stands beside a letter of
 *  that direction or at the line's edge, and takes the paragraph's either way (N1, N2). Told by the letters alone, not by
 *  the levels worked out below. */
export const oneWay = (line: string, base: 0 | 1): boolean => !/[\u{10800}-\u{10fff}\u{1e800}-\u{1efff}]/u.test(line) && ONE_WAY[base].test(line);

/** The level of every character (UTF-16 unit) of a paragraph: even levels run left to right, odd ones right to left.
 *  `base`: the paragraph's own direction, 1 from right to left. What takes no part (soft hyphens, joiners) gets the level
 *  of the character before it. */
export function bidiLevels(text: string, base: 0 | 1): Uint8Array {
  const n = text.length, own = base ? 'R' : 'L', levels = new Uint8Array(n).fill(base);
  const at: number[] = [], t: string[] = []; // the characters that take part, and what each counts as
  for (let i = 0; i < n; i++) {
    const cp = text.codePointAt(i)!, c = classOf(cp), wide = cp > 0xffff;
    if (c !== 'Z' && c !== 'X') { at.push(i); t.push(c); if (wide) { at.push(i + 1); t.push(c === 'P' || c === 'C' ? 'O' : c); } }
    if (wide) i += 1;
  }
  const m = t.length, first = t.slice();
  // W1 to W3: marks go with what they stand on; digits after an Arabic letter are Arabic digits
  let strong = own, before = own;
  for (let k = 0; k < m; k++) {
    if (t[k] === 'M') t[k] = before;
    before = t[k];
    if (t[k] === 'E' && strong === 'A') t[k] = 'N';
    if (t[k] === 'R' || t[k] === 'L' || t[k] === 'A') strong = t[k];
  }
  for (let k = 0; k < m; k++) if (t[k] === 'A') t[k] = 'R';
  // W4: one separator between two digits of a kind
  for (let k = 1; k + 1 < m; k++) if (t[k - 1] === t[k + 1] && ((t[k] === 'P' && t[k - 1] === 'E') || (t[k] === 'C' && (t[k - 1] === 'E' || t[k - 1] === 'N')))) t[k] = t[k - 1];
  // W5, W6: signs beside digits (%, currency) go with them, every other sign is neutral
  for (let k = 0; k < m; k++) {
    if (t[k] !== 'T') continue;
    let z = k;
    while (z < m && t[z] === 'T') z += 1;
    const c = t[k - 1] === 'E' || t[z] === 'E' ? 'E' : 'O';
    for (; k < z; k++) t[k] = c;
    k -= 1;
  }
  for (let k = 0; k < m; k++) if (t[k] === 'P' || t[k] === 'C') t[k] = 'O';
  // W7: digits after a left-to-right letter are part of its run
  strong = own;
  for (let k = 0; k < m; k++) { if (t[k] === 'R' || t[k] === 'L') strong = t[k]; else if (t[k] === 'E' && strong === 'L') t[k] = 'L'; }
  // N0: a pair of brackets has one direction: the paragraph's if anything in it has, else that of what is in it when what
  // stands before the pair has it too
  const side = (c: string): string => (c === 'E' || c === 'N' ? 'R' : c === 'L' || c === 'R' ? c : '');
  const open: Array<[number, number]> = [], pairs: Array<[number, number]> = [];
  for (let k = 0; k < m; k++) {
    if (first[k] !== 'O' || t[k] !== 'O') continue;
    const p = PAIRS.indexOf(text[at[k]]);
    if (p < 0) continue;
    const kind = p >> 1 === CJK ? ANGLE : p >> 1;
    if (!(p & 1)) { if (open.length === 63) break; open.push([k, kind]); continue; }
    for (let o = open.length - 1; o >= 0; o--) if (open[o][1] === kind) { pairs.push([open[o][0], k]); open.length = o; break; }
  }
  pairs.sort((a, b) => a[0] - b[0]);
  for (const [a, z] of pairs) {
    let found = '';
    for (let k = a + 1; k < z; k++) { const s = side(t[k]); if (s === own) { found = own; break; } if (s) found = s; }
    if (!found) continue;
    if (found !== own) {
      let k = a - 1;
      while (k >= 0 && !side(t[k])) k -= 1;
      if ((k < 0 ? own : side(t[k])) !== found) found = own;
    }
    for (const b of [a, z]) { t[b] = found; for (let k = b + 1; k < m && first[k] === 'M'; k++) t[k] = found; }
  }
  // N1, N2: what is left goes with its neighbours where both agree, else with the paragraph
  for (let k = 0; k < m; k++) {
    if (side(t[k])) continue;
    let z = k;
    while (z < m && !side(t[z])) z += 1;
    const a = k ? side(t[k - 1]) : own, b = z < m ? side(t[z]) : own;
    for (; k < z; k++) t[k] = a === b ? a : own;
    k -= 1;
  }
  // I1, I2
  for (let k = 0; k < m; k++) levels[at[k]] = base ? (t[k] === 'R' ? 1 : 2) : t[k] === 'L' ? 0 : t[k] === 'R' ? 1 : 2;
  for (let i = 1, k = 0; i < n; i++) { while (k < m && at[k] < i) k += 1; if (at[k] !== i) levels[i] = levels[i - 1]; }
  return levels;
}
const ANGLE = PAIRS.indexOf('\u2329') >> 1, CJK = PAIRS.indexOf('\u3008') >> 1; // two names of one pair

/** The levels a line shows its characters at: the paragraph's own, but for the spaces at the line's end, which have the
 *  paragraph's direction (L1). `levels`: the whole paragraph's; the line is text[from, to). */
export function lineLevels(text: string, levels: Uint8Array, from: number, to: number, base: 0 | 1): Uint8Array {
  const out = levels.slice(from, to);
  for (let k = to - 1; k >= from && /[\s\u00ad\u200b]/.test(text[k]); k--) out[k - from] = base;
  return out;
}

/** What to turn by hand so that a line standing alone shows its characters at `want`: stretches [from, to) with their
 *  direction, those inside another first. None when it does so anyway. `mark`: the hyphen written after the line; it goes
 *  with the character before it, as the browser's own does. */
export function turns(line: string, want: Uint8Array, mark: string, base: 0 | 1): Array<{ from: number; to: number; rtl: boolean }> {
  const n = line.length, alone = lineLevels(line + mark, bidiLevels(line + mark, base), 0, n + mark.length, base);
  let end = n;
  while (end && /[\s\u00ad\u200b]/.test(line[end - 1])) end -= 1;
  let same = !mark || !end || alone[n] === want[end - 1];
  for (let k = 0; k < end && same; k++) same = alone[k] === want[k];
  if (same) return [];
  const out: Array<{ from: number; to: number; rtl: boolean }> = [];
  for (let level = 2; level > base; level--) {
    for (let k = 0; k < end; k++) {
      if (want[k] < level) continue;
      let z = k;
      while (z < end && want[z] >= level) z += 1;
      out.push({ from: k, to: z === end && mark ? n : z, rtl: level === 1 });
      k = z;
    }
  }
  return out;
}
