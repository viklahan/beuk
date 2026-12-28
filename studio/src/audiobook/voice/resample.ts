/* Change of sample rate with a windowed sinc (no dependency). Played back at the old rate, `ratio` above 1 also raises
   pitch and voice size together, which is how a child's voice is made from a grown one's. */
const HALF = 24;

/** No voice in it: the loudest hundredth of a second is under -34 dB. A very short piece can come out so. */
export function isSilent(pcm: Float32Array, rate: number): boolean {
  const n = Math.max(1, Math.round(rate / 100));
  for (let i = 0; i + n <= pcm.length; i += n) {
    let sum = 0;
    for (let k = i; k < i + n; k++) sum += pcm[k]! * pcm[k]!;
    if (sum / n > 0.0004) return false;
  }
  return true;
}

/** `pcm` read `ratio` times as fast: the result is 1/ratio as long. */
export function resample(pcm: Float32Array, ratio: number): Float32Array {
  if (ratio === 1) return pcm;
  const n = Math.max(1, Math.floor(pcm.length / ratio));
  const out = new Float32Array(n);
  const cut = Math.min(1, 1 / ratio) * 0.97; // below the lower of the two half-rates
  const half = Math.ceil(HALF / cut);
  for (let i = 0; i < n; i++) {
    const x = i * ratio, c = Math.floor(x);
    let sum = 0, w = 0;
    for (let j = Math.max(0, c - half + 1); j <= Math.min(pcm.length - 1, c + half); j++) {
      const d = x - j, a = Math.PI * d * cut;
      const k = (Math.abs(a) < 1e-9 ? 1 : Math.sin(a) / a) * (0.5 + 0.5 * Math.cos((Math.PI * d) / half));
      sum += pcm[j]! * k;
      w += k;
    }
    out[i] = w ? sum / w : 0;
  }
  return out;
}
