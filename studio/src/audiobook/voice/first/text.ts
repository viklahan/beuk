/* What the first engine's text front end does, as its own Python package does it (supertonic 1.x core.py
   _preprocess_text and utils.py chunk_text, MIT, Copyright (c) 2026 Supertone Inc.), in TypeScript. */

const SWAPS: readonly [string, string][] = [
  ['\u2013', '-'], ['\u2011', '-'], ['\u2014', '-'], ['\u00af', ' '], ['_', ' '],
  ['\u201c', '"'], ['\u201d', '"'], ['\u2018', "'"], ['\u2019', "'"], ['\u00b4', "'"], ['`', "'"],
  ['[', ' '], [']', ' '], ['|', ' '], ['/', ' '], ['#', ' '], ['\u2192', ' '], ['\u2190', ' '],
  ['@', ' at '], ['e.g.,', 'for example, '], ['i.e.,', 'that is, '],
];
const EMOJI = /[\u{1f600}-\u{1f64f}\u{1f300}-\u{1f5ff}\u{1f680}-\u{1f7ff}\u{1f800}-\u{1f8ff}\u{1f900}-\u{1f9ff}\u{1fa00}-\u{1faff}\u2600-\u27bf\u{1f1e6}-\u{1f1ff}]+/gu;

export function prepareText(text: string): string {
  let s = text.normalize('NFKD').replace(EMOJI, '');
  for (const [a, b] of SWAPS) s = s.split(a).join(b);
  s = s.replace(/[\u2665\u2606\u2661\u00a9\\]/g, '').replace(/ ([,.!?;:'])/g, '$1').replace(/(["'])\1+/g, '$1').replace(/\s+/g, ' ').trim();
  if (!/[.!?;:,'")\]}\u2026\u3002\u300d\u300f\u3011\u3009\u300b\u203a\u00bb]$/.test(s)) s += '.';
  return s;
}

const letters = (x: string): number => x.match(/\p{L}/gu)?.length ?? 0;
/** How much more time a piece gets than the engine gives it. Its own time is too short for pieces that are all stops
 *  (counts, lists, “No, no, no.”): it then swallows whole words, and more steps do not bring them back (measured,
 *  docs/ENGINEERING.md). A fifth more where the parts between two stops are nine letters or fewer, none from fourteen. */
export function moreTime(text: string): number {
  const parts = prepareText(text).split(/[,;:.!?\u2026]+["')]*(?:\s|$)|\s-\s|-(?=\p{L})/u).map(letters).filter((n) => n);
  const mean = parts.reduce((a, b) => a + b, 0) / Math.max(1, parts.length);
  return 1 + 0.2 * Math.min(1, Math.max(0, (14 - mean) / 5));
}

/** The numbers the model reads for `text`; a character it has none for is left out. */
export function textIds(text: string, index: readonly number[], lang: string): number[] {
  const out: number[] = [];
  for (const ch of `<${lang}>${prepareText(text)}</${lang}>`) {
    const id = index[ch.codePointAt(0)!];
    if (id !== undefined && id >= 0) out.push(id);
  }
  return out;
}

/** Seeded normal noise: the same seed gives the same sound. */
export function seededNoise(seed: number, n: number): Float32Array {
  let a = seed | 0;
  const next = (): number => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out = new Float32Array(n);
  for (let i = 0; i < n; i += 2) {
    const r = Math.sqrt(-2 * Math.log(next() + 1e-12)), w = 2 * Math.PI * next();
    out[i] = r * Math.cos(w);
    if (i + 1 < n) out[i + 1] = r * Math.sin(w);
  }
  return out;
}
