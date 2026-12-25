/**
 * Language statistics: how likely a stretch of Unicode text is in Hindi or Marathi.
 *
 * The data file holds hashed character sequences (one to five characters) and hashed word frequencies, no text. See
 * README.md in this folder for where it comes from and its licence.
 */
const ALPHABET = Array.from(
  "? ऀँंःअआइईउऊऋऌऍएऐऑओऔकखगघङचछजझञटठडढणतथदधनपफबभमयरऱलळवशषसह़ऽािीुूृॄॅेैॉोौ्ॐॠ।॥०॰ॲ0a.,;:!?'\"()-/%=",
);
const FLOOR = Math.log(1e-7);

function symbolTable(): Uint8Array {
  const t = new Uint8Array(0x3000);
  const at = new Map(ALPHABET.map((c, i) => [c, i] as const));
  // "?" is both "anything else" (0) and the question mark (its last place)
  ALPHABET.forEach((c, i) => { t[c.codePointAt(0)!] = i; });
  for (let c = 0x966; c < 0x970; c++) t[c] = at.get("०")!;
  for (let c = 48; c < 58; c++) t[c] = at.get("0")!;
  for (let c = 65; c < 91; c++) { t[c] = at.get("a")!; t[c + 32] = at.get("a")!; }
  const same: [string, string][] = [["‘’`´", "'"], ["“”„", '"'], ["–—−‐‑", "-"], ["[{", "("], ["]}", ")"]];
  for (const [from, to] of same) for (const c of from) t[c.codePointAt(0)!] = t[to.codePointAt(0)!];
  return t;
}
const SYMBOL = symbolTable();

function mix(a: number, b: number): number {
  let h = Math.imul(a, 0x9e3779b1) ^ Math.imul(b, 0x85ebca77);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12; h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return h >>> 0;
}

export const isLetter = (c: number) => (c >= 0x900 && c <= 0x963) || (c >= 0x971 && c <= 0x97f);

export class LanguageModel {
  readonly order: number;
  private cap: number;
  private wordCap: number;
  private fp: Uint16Array;
  private lp: Uint8Array;
  private bow: Uint8Array;
  private wLo: Uint16Array;
  private wHi: Uint8Array;
  private wLp: Uint8Array;
  private hit = -1;

  constructor(readonly lang: string, data: Uint8Array) {
    const bytes = data.slice(); // aligned copy
    const v = new DataView(bytes.buffer);
    if (v.getUint32(0) !== 0x424c4d31) throw new Error("not a language statistics file");
    this.order = v.getUint32(4, true);
    this.cap = v.getUint32(8, true);
    this.wordCap = v.getUint32(12, true);
    let o = 20;
    const u16 = (n: number) => { const a = new Uint16Array(n); for (let i = 0; i < n; i++) a[i] = bytes[o + 2 * i] | (bytes[o + 2 * i + 1] << 8); o += 2 * n; return a; };
    const u8 = (n: number) => { const a = bytes.subarray(o, o + n); o += n; return a; };
    this.fp = u16(this.cap); this.lp = u8(this.cap); this.bow = u8(this.cap);
    this.wLo = u16(this.wordCap); this.wHi = u8(this.wordCap); this.wLp = u8(this.wordCap);
  }

  private find(order: number, hi: number, lo: number): number {
    const h = mix((lo + order * 0x10000000) >>> 0, hi + 7 * order);
    const f = (mix(h ^ 0x5bd1e995, lo) & 0xffff) || 1;
    let j = h % this.cap;
    while (this.fp[j] !== 0) {
      if (this.fp[j] === f) return j;
      if (++j === this.cap) j = 0;
    }
    return -1;
  }

  /** ln P(s[i] | the symbols before it). */
  private at(s: Uint8Array, i: number): number {
    const top = Math.min(this.order, i + 1);
    let back = 0;
    for (let k = top; k >= 1; k--) {
      // key of k symbols ending at i, seven bits each, split at 28 bits
      let hi = 0, lo = 0, ok = true;
      for (let j = i - k + 1; j <= i; j++) {
        if (s[j] === 0) { ok = false; break; }
        hi = ((hi << 7) | (lo >>> 21)) & 0xfffffff;
        lo = ((lo << 7) | s[j]) & 0xfffffff;
      }
      if (!ok) continue;
      const e = this.find(k, hi, lo);
      if (e >= 0) return back - this.lp[e] / 14;
      if (k > 1) {
        hi = 0; lo = 0;
        for (let j = i - k + 1; j < i; j++) {
          hi = ((hi << 7) | (lo >>> 21)) & 0xfffffff;
          lo = ((lo << 7) | s[j]) & 0xfffffff;
        }
        const c = this.find(k - 1, hi, lo);
        if (c >= 0) back -= this.bow[c] / 28;
      }
    }
    return back + FLOOR;
  }

  /** ln of the word's share of running text, or null when the word is not in the list. */
  word(w: string): number | null {
    let a = 0x811c9dc5, c = 0x1234567;
    for (let i = 0; i < w.length; i++) {
      const ch = w.charCodeAt(i);
      a = Math.imul(a ^ ch, 0x01000193);
      c = Math.imul(c ^ ch, 0x5bd1e995);
      c ^= c >>> 13;
    }
    const h = mix(a, c), f = (mix(c, a) & 0xffffff) || 1;
    let j = h % this.wordCap;
    for (;;) {
      const e = this.wLo[j] | (this.wHi[j] << 16);
      if (e === 0) return null;
      if (e === f) return -this.wLp[j] / 12;
      if (++j === this.wordCap) j = 0;
    }
  }

  /** How naturally a word is spelt, whether or not it is in the list: ln P per letter. */
  spelling(w: string): number {
    const n = w.length, s = new Uint8Array(n + 2);
    s[0] = 1; s[n + 1] = 1;
    for (let i = 0; i < n; i++) { const c = w.charCodeAt(i); s[i + 1] = c < SYMBOL.length ? SYMBOL[c] : 0; }
    let sum = 0;
    for (let i = 1; i <= n + 1; i++) sum += this.at(s, i);
    return sum / (n + 1);
  }

  /**
   * ln P of one piece of text between two spaces. Words in the list count as words; the rest is judged letter by
   * letter, so a name or a rare word is unlikely, never impossible.
   */
  score(text: string): number {
    const n = text.length;
    const s = new Uint8Array(n + 2);
    s[0] = 1; s[n + 1] = 1;
    for (let i = 0; i < n; i++) { const c = text.charCodeAt(i); s[i + 1] = c < SYMBOL.length ? SYMBOL[c] : 0; }
    let total = 0;
    let i = 0;
    while (i <= n) {
      if (i < n && isLetter(text.charCodeAt(i))) {
        let j = i;
        while (j < n && isLetter(text.charCodeAt(j))) j++;
        let spell = 0;
        for (let k = i; k < j; k++) spell += this.at(s, k + 1);
        const w = j - i > 1 ? this.word(text.slice(i, j)) : null;
        if (w !== null) {
          const a = w - 0.35, b = spell - 1.2;
          total += a > b ? a + Math.log1p(Math.exp(b - a)) : b + Math.log1p(Math.exp(a - b));
        } else total += j - i > 1 ? spell - 1.2 : spell;
        i = j;
      } else {
        // marks and figures follow habits, not spelling: weak evidence, except in the middle of a word
        const inside = i > 0 && i < n - 1 && isLetter(text.charCodeAt(i - 1)) && isLetter(text.charCodeAt(i + 1));
        total += this.at(s, i + 1) * (inside ? 1 : 0.4) - (inside ? 2 : 0);
        i++;
      }
    }
    return total;
  }
}
