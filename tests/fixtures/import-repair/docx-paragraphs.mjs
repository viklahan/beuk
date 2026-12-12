/* Test harness only: a .docx file's paragraphs as plain strings, blank paragraphs included, nothing trimmed.
   No dependencies (zip central directory + zlib). Inside Beuk the import door's own readers supply the paragraphs. */
import { inflateRawSync } from 'node:zlib';
import { readFileSync } from 'node:fs';

function unzipEntry(buf, name) {
  let eocd = buf.length - 22;
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  if (eocd < 0) throw new Error('not a zip file');
  let at = buf.readUInt32LE(eocd + 16);
  const count = buf.readUInt16LE(eocd + 10);
  for (let k = 0; k < count; k++) {
    const method = buf.readUInt16LE(at + 10), size = buf.readUInt32LE(at + 20);
    const nameLen = buf.readUInt16LE(at + 28), extra = buf.readUInt16LE(at + 30), comment = buf.readUInt16LE(at + 32);
    const local = buf.readUInt32LE(at + 42);
    if (buf.toString('utf8', at + 46, at + 46 + nameLen) === name) {
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const data = buf.subarray(start, start + size);
      return method === 0 ? data : inflateRawSync(data);
    }
    at += 46 + nameLen + extra + comment;
  }
  throw new Error(name + ' not in the file');
}
const unescapeXml = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (m, d) => String.fromCodePoint(Number(d))).replace(/&amp;/g, '&');

export function docxParagraphs(path) {
  const xml = unzipEntry(readFileSync(path), 'word/document.xml').toString('utf8');
  const out = [];
  for (const p of xml.match(/<w:p[ >][\s\S]*?<\/w:p>|<w:p\/>/g) || []) {
    let s = '';
    for (const m of p.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\/>|<w:br(?:\s[^>]*)?\/>|<w:softHyphen\/>|<w:noBreakHyphen\/>/g)) {
      if (m[1] !== undefined) s += unescapeXml(m[1]);
      else if (m[0].startsWith('<w:tab')) s += '\t';
      else if (m[0].startsWith('<w:br')) s += '\x0b';
      else if (m[0].startsWith('<w:softHyphen')) s += '\u00ad';
      else s += '\u2011';
    }
    out.push(s);
  }
  return out;
}
