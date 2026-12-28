/* The voice model travels small and is worked with whole: studio/scripts/fetch-audiobook-voices.mjs writes each ONNX
   file with its weights rounded (16-bit halves, or 8 bits a row with that row's scale), and this puts the file back byte
   for byte as the runtime wants it, its weights 32-bit floats again. The sums the model does are 32-bit either way.

   The file: "BKV1", the header's length (u32), the header (JSON: { note, size, parts }), then the parts one after the
   other. A part is [kind, bytes in the whole file, rows]: "=" copied as it is, "h" halves, "b" bytes (first each row's
   scale as a 32-bit float, then the row's signed bytes). */
export type Part = ['=' | 'h' | 'b', number, number];

let halves: Float32Array | null = null;
/** Every 16-bit half as a 32-bit float. */
export function halfTable(): Float32Array {
  if (halves) return halves;
  const t = new Float32Array(65536);
  for (let i = 0; i < 65536; i++) {
    const s = i & 0x8000 ? -1 : 1, e = (i >> 10) & 31, f = i & 1023;
    t[i] = e === 0 ? s * f * 2 ** -24 : e === 31 ? (f ? NaN : s * Infinity) : s * (1 + f / 1024) * 2 ** (e - 15);
  }
  return (halves = t);
}

export function unpackModel(buf: ArrayBuffer): Uint8Array {
  const src = new Uint8Array(buf), view = new DataView(buf);
  if (String.fromCharCode(...src.subarray(0, 4)) !== 'BKV1') return src;
  const hl = view.getUint32(4, true);
  const head = JSON.parse(new TextDecoder().decode(src.subarray(8, 8 + hl))) as { size: number; parts: Part[] };
  const out = new Uint8Array(head.size);
  const table = halfTable();
  let i = 8 + hl, o = 0;
  for (const [kind, bytes, rows] of head.parts) {
    if (kind === '=') {
      out.set(src.subarray(i, i + bytes), o);
      i += bytes;
    } else {
      // weights sit at any byte offset in the file: worked out in an array of their own, then copied in
      const n = bytes / 4, w = new Float32Array(n);
      if (kind === 'h') {
        for (let k = 0; k < n; k++) w[k] = table[src[i + 2 * k]! | (src[i + 2 * k + 1]! << 8)]!;
        i += 2 * n;
      } else {
        const per = n / rows, q = new Int8Array(buf, i + 4 * rows, n);
        for (let r = 0; r < rows; r++) {
          const scale = view.getFloat32(i + 4 * r, true);
          for (let k = r * per; k < (r + 1) * per; k++) w[k] = q[k]! * scale;
        }
        i += 4 * rows + n;
      }
      out.set(new Uint8Array(w.buffer), o);
    }
    o += bytes;
  }
  if (o !== head.size || i !== src.length ) throw new Error('a voice file is not whole');
  return out;
}
