/* Did the voice say the whole piece? No listener runs on the device by default, so this is a floor, not a proof: the
   time the voice sounds, against the syllables it had to say. It catches a word that came out as silence or a breath;
   it cannot tell that one of three words is gone from a sentence said slowly (measured, docs/ENGINEERING.md), which is
   why such pieces are cut and timed so that no word is lost in the first place (pieces.ts, first/text.ts). */

/** Syllables of an English text, near enough: groups of vowels, a silent ending apart. */
export function syllables(text: string): number {
  let n = 0;
  for (const w of text.toLowerCase().normalize('NFD').match(/[\p{L}\p{M}]+/gu) ?? []) {
    const plain = w.replace(/([^aeiouyl])e$|([^aeiouytd])ed$|([^aeiouysxz])es$/, '$1$2$3').replace(/\p{M}/gu, '');
    n += Math.max(1, plain.match(/[aeiouy]+/g)?.length ?? 1);
  }
  return n;
}

/** Seconds in which there is voice: hundredths of a second within 20 dB of the loudest, and above -34 dB. */
export function voicedSeconds(pcm: Float32Array, rate: number): number {
  const n = Math.max(1, Math.round(rate / 100)), level: number[] = [];
  for (let i = 0; i + n <= pcm.length; i += n) {
    let sum = 0;
    for (let k = i; k < i + n; k++) sum += pcm[k]! * pcm[k]!;
    level.push(Math.sqrt(sum / n));
  }
  const gate = Math.max(0.02, level.reduce((a, b) => Math.max(a, b), 0) * 0.1);
  return level.filter((x) => x > gate).length / 100;
}
