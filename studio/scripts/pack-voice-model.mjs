/**
 * Make an ONNX voice model small to download: its weights (the 32-bit float initializers) rounded to 16-bit halves
 * ("h") or to 8 bits a row ("b"), everything else byte for byte. studio/src/audiobook/voice/first/pack.ts puts the file
 * back and says how the packed file is laid out. The packed bytes depend on the input alone, so they are pinned by
 * SHA-256 in audiobook-voices.manifest.json like the files themselves.
 */

/** The byte ranges of a model's 32-bit float weights: { at, bytes, rows }, in file order (a small protobuf walk:
 *  ModelProto.graph = 7, GraphProto.initializer = 5, TensorProto dims = 1, data_type = 2, raw_data = 9). */
export function weightRanges(buf) {
  const out = [];
  const varint = (p) => {
    let v = 0, s = 1;
    for (;;) {
      const b = buf[p++];
      v += (b & 127) * s;
      if (b < 128) return [v, p];
      s *= 128;
    }
  };
  const fields = function* (from, to) {
    let p = from;
    while (p < to) {
      let tag;
      [tag, p] = varint(p);
      const no = Math.floor(tag / 8), wire = tag % 8;
      if (wire === 0) {
        let v;
        [v, p] = varint(p);
        yield { no, wire, v };
      } else if (wire === 2) {
        let n;
        [n, p] = varint(p);
        yield { no, wire, at: p, bytes: n };
        p += n;
      } else if (wire === 5) p += 4;
      else if (wire === 1) p += 8;
      else throw new Error('unexpected protobuf wire type ' + wire);
    }
  };
  for (const g of fields(0, buf.length)) {
    if (g.no !== 7 || g.wire !== 2) continue;
    for (const t of fields(g.at, g.at + g.bytes)) {
      if (t.no !== 5 || t.wire !== 2) continue;
      const dims = [];
      let type = 0, raw = null;
      for (const f of fields(t.at, t.at + t.bytes)) {
        if (f.no === 1 && f.wire === 0) dims.push(f.v);
        else if (f.no === 1 && f.wire === 2) for (let p = f.at; p < f.at + f.bytes; ) { let v; [v, p] = varint(p); dims.push(v); }
        else if (f.no === 2) type = f.v;
        else if (f.no === 9) raw = f;
      }
      if (type !== 1 || !raw || !raw.bytes) continue;
      out.push({ at: raw.at, bytes: raw.bytes, rows: dims.length > 1 ? dims[0] : 1, dims: dims.length });
    }
  }
  return out;
}

const f32 = new Float32Array(1), u32 = new Uint32Array(f32.buffer);
/** A 32-bit float as the nearest 16-bit half (ties to even). */
export function toHalf(x) {
  f32[0] = x;
  const b = u32[0], sign = (b >>> 16) & 0x8000, e = ((b >>> 23) & 255) - 112, m = b & 0x7fffff;
  if (e >= 31) return sign | (e === 143 && m ? 0x7e00 : 0x7c00);
  const round = (v, shift) => {
    const q = v >>> shift, r = v & ((1 << shift) - 1), h = 1 << (shift - 1);
    return r > h || (r === h && q & 1) ? q + 1 : q;
  };
  if (e <= 0) return e < -10 ? sign : sign | round(m | 0x800000, 14 - e);
  return sign | round((e << 23) | m, 13);
}

/** `buf` packed. `bits`: 16, or 8 (small and one-row weights stay 16 either way). */
export function packModel(buf, bits, note) {
  const parts = [], body = [];
  let p = 0;
  const copy = (to) => {
    if (to > p) {
      parts.push(['=', to - p, 0]);
      body.push(buf.subarray(p, to));
    }
  };
  for (const w of weightRanges(buf)) {
    const n = w.bytes / 4;
    copy(w.at);
    const v = new Float32Array(buf.buffer.slice(buf.byteOffset + w.at, buf.byteOffset + w.at + w.bytes));
    if (bits === 8 && w.dims > 1 && n >= 4096) {
      const per = n / w.rows, out = Buffer.alloc(4 * w.rows + n);
      for (let r = 0; r < w.rows; r++) {
        let max = 0;
        for (let k = r * per; k < (r + 1) * per; k++) max = Math.max(max, Math.abs(v[k]));
        const scale = Math.fround(max / 127) || 1;
        out.writeFloatLE(scale, 4 * r);
        for (let k = r * per; k < (r + 1) * per; k++) out.writeInt8(Math.max(-127, Math.min(127, Math.round(v[k] / scale))), 4 * w.rows + k);
      }
      parts.push(['b', w.bytes, w.rows]);
      body.push(out);
    } else {
      const out = Buffer.alloc(2 * n);
      for (let k = 0; k < n; k++) out.writeUInt16LE(toHalf(v[k]), 2 * k);
      parts.push(['h', w.bytes, w.rows]);
      body.push(out);
    }
    p = w.at + w.bytes;
  }
  copy(buf.length);
  const head = Buffer.from(JSON.stringify({ note, size: buf.length, parts }));
  const len = Buffer.alloc(4);
  len.writeUInt32LE(head.length);
  return Buffer.concat([Buffer.from('BKV1'), len, head, ...body]);
}
