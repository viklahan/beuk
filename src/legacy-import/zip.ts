/** A zip with some of its files replaced; every other file goes over byte for byte. */
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function crc(b: Uint8Array): number { let c = 0xffffffff; for (const v of b) c = TABLE[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

export function replaceInZip(data: Uint8Array, files: Map<string, Uint8Array>): Uint8Array {
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let e = data.length - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error("not a zip file");
  const count = v.getUint16(e + 10, true), parts: Uint8Array[] = [], dir: Uint8Array[] = [];
  let p = v.getUint32(e + 16, true), at = 0;
  for (let i = 0; i < count; i++) {
    const n = v.getUint16(p + 28, true), x = v.getUint16(p + 30, true), c = v.getUint16(p + 32, true), from = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(data.subarray(p + 46, p + 46 + n));
    const head = data.slice(p, p + 46 + n), hv = new DataView(head.buffer); // without its extra field and comment
    const put = files.get(name), start = from + 30 + v.getUint16(from + 26, true) + v.getUint16(from + 28, true);
    const body = put ?? data.subarray(start, start + v.getUint32(p + 20, true));
    if (put) { hv.setUint16(10, 0, true); hv.setUint32(16, crc(put), true); hv.setUint32(20, put.length, true); hv.setUint32(24, put.length, true); }
    hv.setUint16(8, hv.getUint16(8, true) & ~8, true); // the sizes stand in the head, not after the body
    hv.setUint16(30, 0, true); hv.setUint16(32, 0, true); hv.setUint32(42, at, true);
    const local = new Uint8Array(30 + n), lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    local.set(head.subarray(6, 28), 4); // version … uncompressed size, laid out alike in both heads
    lv.setUint16(26, n, true);
    local.set(head.subarray(46), 30);
    parts.push(local, body); dir.push(head);
    at += local.length + body.length;
    p += 46 + n + x + c;
  }
  const size = dir.reduce((a, d) => a + d.length, 0), end = new Uint8Array(22), ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, count, true); ev.setUint16(10, count, true); ev.setUint32(12, size, true); ev.setUint32(16, at, true);
  const out = new Uint8Array(at + size + 22);
  let o = 0;
  for (const b of [...parts, ...dir, end]) { out.set(b, o); o += b.length; }
  return out;
}

/** Whether everything in a zip unpacks to at most `most` bytes, measured and not taken on trust: a small file that
 *  claims to be small and unpacks to gigabytes is stopped here, before anything reads it whole. */
export async function opensWithin(data: Uint8Array, most: number): Promise<boolean> {
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let e = data.length - 22, left = most;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error("not a zip file");
  let p = v.getUint32(e + 16, true);
  for (let i = v.getUint16(e + 10, true); i > 0; i--) {
    if (v.getUint32(p, true) !== 0x02014b50) break;
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), n = v.getUint16(p + 28, true), at = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(data.subarray(p + 46, p + 46 + n));
    p += 46 + n + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    if (method !== 8 || !/\.(xml|rels|odttf|ttf|otf)$/i.test(name)) continue; // the reader opens no others
    const from = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true);
    const r = new Blob([data.slice(from, from + size)]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
    try {
      for (;;) {
        const { done, value } = await r.read();
        if (done) break;
        if ((left -= value.length) < 0) { await r.cancel(); return false; }
      }
    } catch { /* a damaged part: the reader leaves it out and says so */ }
  }
  return true;
}
