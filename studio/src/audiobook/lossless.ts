/* How a recorded line is kept on the device: 16-bit sound, packed without loss (each sample told from the two before it,
   what is left in Rice codes, block by block). About half the room of the raw sound. */
const BLOCK = 4096;

export function packSound(pcm: Float32Array): ArrayBuffer {
  const n = pcm.length, q = new Int32Array(n);
  for (let i = 0; i < n; i++) q[i] = Math.max(-32768, Math.min(32767, Math.round(pcm[i]! * 32767)));
  let out = new Uint8Array(4 + n * 2 + 64), at = 4, acc = 0, bits = 0;
  new DataView(out.buffer).setUint32(0, n, true);
  const put = (v: number, w: number): void => {
    for (let k = w - 1; k >= 0; k--) {
      acc = (acc << 1) | ((v >>> k) & 1);
      if (++bits === 8) {
        if (at === out.length) {
          const g = new Uint8Array(out.length * 2);
          g.set(out);
          out = g;
        }
        out[at++] = acc;
        acc = bits = 0;
      }
    }
  };
  const r = new Uint32Array(BLOCK);
  for (let b = 0; b < n; b += BLOCK) {
    const m = Math.min(BLOCK, n - b);
    let sum = 0;
    for (let i = 0; i < m; i++) {
      const j = b + i, d = q[j]! - 2 * (j > 0 ? q[j - 1]! : 0) + (j > 1 ? q[j - 2]! : 0);
      r[i] = d < 0 ? -2 * d - 1 : 2 * d;
      sum += r[i]!;
    }
    let k = 0;
    while (k < 20 && m * 2 ** (k + 1) < sum) k++;
    put(k, 5);
    for (let i = 0; i < m; i++) {
      const v = r[i]!, hi = v >>> k;
      if (hi < 24) {
        for (let z = 0; z < hi; z++) put(0, 1);
        put(1, 1);
        if (k) put(v & (2 ** k - 1), k);
      } else {
        put(0, 24); // too long a code: the value as it is
        put(v, 20);
      }
    }
  }
  if (bits) put(0, 8 - bits);
  return out.slice(0, at).buffer;
}

export function unpackSound(buf: ArrayBuffer): Float32Array {
  const src = new Uint8Array(buf), n = new DataView(buf).getUint32(0, true), out = new Float32Array(n);
  let at = 4, acc = 0, bits = 0;
  const bit = (): number => {
    if (!bits) {
      acc = src[at++]!;
      bits = 8;
    }
    return (acc >>> --bits) & 1;
  };
  const get = (w: number): number => {
    let v = 0;
    while (w--) v = (v << 1) | bit();
    return v >>> 0;
  };
  let a = 0, p = 0;
  for (let b = 0; b < n; b += BLOCK) {
    const k = get(5), end = Math.min(n, b + BLOCK);
    for (let i = b; i < end; i++) {
      let hi = 0;
      while (hi < 24 && !bit()) hi++;
      const v = hi === 24 ? get(20) : ((hi << k) | (k ? get(k) : 0)) >>> 0;
      const x = (v & 1 ? -((v + 1) / 2) : v / 2) + 2 * a - p;
      p = a;
      a = x;
      out[i] = x / 32767;
    }
  }
  return out;
}
