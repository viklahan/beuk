/* The MP3's own label (ID3v2.3, the version every player reads): title, author, book, place in the book, and, always,
   that the voices are computer-made. */
export type Tags = { title: string; book: string; author: string; narrator: string; track: number; of: number; note: string; year?: string };

/** What every finished file says of its voices. In English, as the books are; it cannot be switched off (the voices'
 *  licence asks for it, and so do the shops). */
export const VOICES_NOTE = 'The voices in this audiobook are computer-made. No person narrated it.';

const utf16 = (s: string): number[] => {
  const out = [0xff, 0xfe];
  for (let i = 0; i < s.length; i++) out.push(s.charCodeAt(i) & 255, s.charCodeAt(i) >> 8);
  return out;
};
const frame = (id: string, body: number[]): number[] => [...Array.from(id, (c) => c.charCodeAt(0)), (body.length >>> 24) & 255, (body.length >>> 16) & 255, (body.length >>> 8) & 255, body.length & 255, 0, 0, ...body];
const text = (id: string, s: string): number[] => (s ? frame(id, [1, ...utf16(s)]) : []);

export function id3(t: Tags): Uint8Array<ArrayBuffer> {
  const f = [
    ...text('TIT2', t.title), ...text('TALB', t.book), ...text('TPE1', t.author), ...text('TPE2', t.author), ...text('TCOM', t.narrator),
    ...text('TRCK', `${t.track}/${t.of}`), ...text('TCON', 'Audiobook'), ...text('TLAN', 'eng'), ...text('TYER', t.year ?? ''),
    ...frame('COMM', [1, 0x65, 0x6e, 0x67, ...utf16(''), 0, 0, ...utf16(t.note)]),
  ];
  const n = f.length;
  return Uint8Array.from([0x49, 0x44, 0x33, 3, 0, 0, (n >>> 21) & 127, (n >>> 14) & 127, (n >>> 7) & 127, n & 127, ...f]);
}
