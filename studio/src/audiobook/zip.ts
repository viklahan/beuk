/* One zip of finished files, stored as they are (an MP3 does not get smaller), put together from blobs: the browser keeps
   a long book's sound on disk rather than in memory. */
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c >>> 0;
  }
  return t;
})();
async function crcOf(b: Blob): Promise<number> {
  let c = 0xffffffff;
  for (let p = 0; p < b.size; p += 1 << 22) for (const x of new Uint8Array(await b.slice(p, p + (1 << 22)).arrayBuffer())) c = CRC[(c ^ x) & 255]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export async function storeZip(files: { name: string; data: Blob }[], when = new Date()): Promise<Blob> {
  const parts: BlobPart[] = [], index: BlobPart[] = [];
  const time = (when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1), day = ((when.getFullYear() - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate();
  let at = 0, dir = 0;
  for (const f of files) {
    const name = new TextEncoder().encode(f.name), crc = await crcOf(f.data);
    if (at + f.data.size > 0xfffffff0) throw new Error('too-big'); // past what a plain zip can hold (4 GB)
    const head = (central: boolean): Uint8Array<ArrayBuffer> => {
      const n = central ? 46 : 30, b = new Uint8Array(n + name.length), v = new DataView(b.buffer), s = central ? 2 : 0;
      v.setUint32(0, central ? 0x02014b50 : 0x04034b50, true);
      if (central) v.setUint16(4, 20, true);
      v.setUint16(4 + s, 20, true);
      v.setUint16(6 + s, 0x0800, true);
      v.setUint16(10 + s, time, true);
      v.setUint16(12 + s, day, true);
      v.setUint32(14 + s, crc, true);
      v.setUint32(18 + s, f.data.size, true);
      v.setUint32(22 + s, f.data.size, true);
      v.setUint16(26 + s, name.length, true);
      if (central) v.setUint32(42, at, true);
      b.set(name, n);
      return b;
    };
    const c = head(true), l = head(false);
    index.push(c);
    dir += c.length;
    parts.push(l, f.data);
    at += l.length + f.data.size;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, dir, true);
  end.setUint32(16, at, true);
  return new Blob([...parts, ...index, end.buffer], { type: 'application/zip' });
}
