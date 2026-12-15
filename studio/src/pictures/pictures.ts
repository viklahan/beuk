import * as Y from 'yjs';
import { escKey, getMetaValue, keepListElement, sectionList } from '@book/editor/index.js';
import type { BookImage, Closure } from '../closure/index';
import { repackHistory } from '../history/history';
import { setMeta } from '../book/hooks';

/* BEUK:pictures — the book's pictures in 2.0 (step 5 wave 2b: inventory A6,
   A7, A8). Where they live is where 1.0 keeps them (constraint 14): the
   book's `images` list (state.images, a `meta` value in 2.0; its bytes are
   stored once per content in the Y map `blobs` and named
   "beuk-pic:<sha256>" there, wave 1c fix round 1), a section's plateId /
   plateAlt / backdropId / backdropStrength / scenes keys, and the picture
   markers in its text.

   Every change to `images` goes through History's repackHistory (wave 1a
   ruling 2): History is packed against the book's pictures, so a snapshot
   keeps restoring the OLD picture after the library changes.

   Showing a picture (constraint 15): the book's picture data is untrusted.
   It reaches the page only as a data: URL 2.0 builds itself (the policy's
   img-src allows data:, not blob:, exactly as for 1.0, which shows its
   pictures as data: URLs too) and only after its bytes are checked here:
   canonical base64, the first bytes a JPEG, PNG, GIF, WebP or SVG file
   starts with, the URL typed by what the bytes are (never by the book's
   mediaType alone), and a raster picture's stated size under
   SHOW_MAX_PIXELS. An SVG is only ever an <img> (no script runs in an
   image), never markup. Anything else is not shown: the place says
   "missing", as 1.0's section card does for a picture it cannot find. */

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);

/* ---- checked bytes → a data: URL ---- */

export type PictureKind = 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp' | 'image/svg+xml';
/** A raster picture stating more pixels than this is not decoded for a thumbnail (a "pixel bomb": a few kB that
 *  claim 30,000 × 30,000). 64 MP is beyond every camera photo a writer uploads (a 48 MP phone photo shows). */
export const SHOW_MAX_PIXELS = 64_000_000;
const B64 = /^[A-Za-z0-9+/]*={0,2}$/;

/** The `n` bytes a base64 string holds from byte `start` on (only the 4-character groups covering them are decoded;
 *  fewer at the end of the data). */
function bytesAt(data: string, start: number, n: number): Uint8Array {
  const g0 = Math.floor(start / 3);
  const g1 = Math.ceil((start + n) / 3);
  let bin = '';
  try {
    bin = atob(data.slice(g0 * 4, Math.min(data.length, g1 * 4)));
  } catch {
    return new Uint8Array(0);
  }
  const off = start - g0 * 3;
  const out = new Uint8Array(Math.max(0, Math.min(n, bin.length - off)));
  for (let i = 0; i < out.length; i++) out[i] = bin.charCodeAt(off + i);
  return out;
}
const headBytes = (data: string, n: number): Uint8Array => bytesAt(data, 0, n);
/** How many bytes a (padded) base64 string holds. */
const byteLength = (data: string): number => (data.length / 4) * 3 - (data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0);

/** A JPEG's stated size from its first frame header (SOF), walking the segment lengths over the WHOLE data (fix round
 *  1: EXIF, XMP, ICC or Photoshop blocks can put the frame header far past the first kilobytes), reading only the few
 *  bytes of each segment's header. Null when the walk breaks or meets the image data before any frame header. */
function jpegPixels(data: string): number | null {
  const total = byteLength(data);
  let i = 2;
  for (let guard = 0; guard < 100_000 && i + 4 <= total; guard++) {
    const h = bytesAt(data, i, 9);
    if (h.length < 4 || h[0] !== 0xff) return null;
    const m = h[1]!;
    if (m === 0xff) {
      i += 1; // fill byte before a marker
      continue;
    }
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) {
      i += 2;
      continue;
    }
    if (m === 0xd9 || m === 0xda) return null; // end of image, or the scan: no frame header before it
    // SOF0..SOF15, less DHT (C4), JPG (C8), DAC (CC)
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return h.length >= 9 ? be16(h, 5) * be16(h, 7) : null;
    const len = be16(h, 2);
    if (len < 2) return null;
    i += 2 + len;
  }
  return null;
}

const be16 = (b: Uint8Array, i: number) => (b[i]! << 8) | b[i + 1]!;
const be32 = (b: Uint8Array, i: number) => ((b[i]! << 24) >>> 0) + (b[i + 1]! << 16) + (b[i + 2]! << 8) + b[i + 3]!;
const le16 = (b: Uint8Array, i: number) => b[i]! | (b[i + 1]! << 8);
const le24 = (b: Uint8Array, i: number) => b[i]! | (b[i + 1]! << 8) | (b[i + 2]! << 16);

/** A raster picture's stated size (width × height) from its header, or null when the header does not say. */
function statedPixels(kind: PictureKind, b: Uint8Array, data: string): number | null {
  if (kind === 'image/png') return b.length >= 24 ? be32(b, 16) * be32(b, 20) : null;
  if (kind === 'image/gif') return b.length >= 10 ? le16(b, 6) * le16(b, 8) : null;
  if (kind === 'image/webp') {
    const four = String.fromCharCode(b[12]!, b[13]!, b[14]!, b[15]!);
    if (four === 'VP8X' && b.length >= 30) return (le24(b, 24) + 1) * (le24(b, 27) + 1);
    if (four === 'VP8 ' && b.length >= 30) return (le16(b, 26) & 0x3fff) * (le16(b, 28) & 0x3fff);
    if (four === 'VP8L' && b.length >= 25) {
      const v = b[21]! | (b[22]! << 8) | (b[23]! << 16) | (b[24]! << 24);
      return ((v & 0x3fff) + 1) * (((v >>> 14) & 0x3fff) + 1);
    }
    return null;
  }
  if (kind === 'image/jpeg') return jpegPixels(data);
  return null;
}

/** What the bytes are, when they are one of the picture kinds 2.0 shows; null otherwise. */
export function sniffPicture(data: unknown, mediaType?: unknown): PictureKind | null {
  if (typeof data !== 'string' || data.length < 8 || data.length % 4 !== 0 || !B64.test(data)) return null;
  const b = headBytes(data, 1024);
  let kind: PictureKind | null = null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) kind = 'image/jpeg';
  else if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) kind = 'image/png';
  else if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) kind = 'image/gif';
  else if (String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP') kind = 'image/webp';
  else if (mediaType === 'image/svg+xml') {
    // text: a BOM and white space, then an XML declaration, a comment, a doctype or the svg element itself
    const head = new TextDecoder('utf-8', { fatal: false }).decode(b.slice(0, 1024)).replace(/^﻿/, '').trimStart();
    if (/^(<\?xml|<!--|<!doctype svg|<svg[\s>])/i.test(head) && /<svg[\s>]/i.test(head + ' ')) kind = 'image/svg+xml';
  }
  if (!kind) return null;
  if (kind !== 'image/svg+xml') {
    const px = statedPixels(kind, b, data);
    if (px === null || !(px > 0) || px > SHOW_MAX_PIXELS) return null;
  }
  return kind;
}

/* One data: URL per picture content, built once (the thumbnails of a reopened library reuse it, never a fresh copy of
   the bytes). Bounded by the characters it holds. */
const urlMemo = new Map<string, { svg?: string | null; raster?: string | null }>();
let urlChars = 0;
const URL_MEMO_CHARS = 48 * 1024 * 1024;

/** The data: URL 2.0 shows a picture through, or null when its bytes are not a picture it shows. */
export function pictureSrc(im: unknown): string | null {
  if (!isRec(im) || typeof im.data !== 'string') return null;
  const data = im.data;
  const as = im.mediaType === 'image/svg+xml' ? 'svg' : 'raster'; // only the SVG test reads the stated type
  let hit = urlMemo.get(data); // keyed by the data string itself: no copy of the bytes is made for the key
  if (hit) {
    urlMemo.delete(data);
    urlMemo.set(data, hit); // most recent last
    if (hit[as] !== undefined) return hit[as]!;
  } else {
    hit = {};
    urlMemo.set(data, hit);
    urlChars += data.length;
  }
  const kind = sniffPicture(data, im.mediaType);
  const url = kind ? 'data:' + kind + ';base64,' + data : null;
  hit[as] = url;
  urlChars += url ? url.length : 0;
  while (urlChars > URL_MEMO_CHARS && urlMemo.size > 1) {
    const [k, v] = urlMemo.entries().next().value!;
    urlMemo.delete(k);
    urlChars -= k.length + (v.svg ? v.svg.length : 0) + (v.raster ? v.raster.length : 0);
  }
  return url;
}
/** Tests: how many pictures the memo holds. */
export const pictureMemoSize = (): number => urlMemo.size;

/* ---- a picture from a file (1.0's three upload inputs: the Insert Image dialog, a plate, a backdrop, a scene) ---- */

/** 1.0's file inputs' accept list. */
export const PICTURE_ACCEPT = 'image/jpeg,image/png,.jpg,.jpeg,.png';
/** 1.0's refusal (an English literal there, no key). */
export const PICTURE_TYPE_REFUSED = 'Images must be JPG or PNG';
/** 1.0's toast after an upload (an English literal there). */
export const PICTURE_ADDED = 'Image added to the book’s library';

/** Bytes → canonical base64 (what FileReader.readAsDataURL writes after its comma). */
export function bytesToBase64(bytes: Uint8Array): string {
  let out = '';
  const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH) out += String.fromCharCode(...bytes.subarray(i, i + CH));
  return btoa(out);
}

export type Upload = { ok: true; im: Omit<BookImage, 'id'> } | { ok: false; why: 'type' | 'read' };

/** 1.0's upload: the file's type must be JPG or PNG (1.0 tests file.type, /^image\/(jpeg|png)$/); the picture is
 *  { name, mediaType, ext, data } as 1.0 builds it (the id is the caller's uid()). 1.0 sets no size cap here. */
export async function readPictureFile(file: File): Promise<Upload> {
  if (!/^image\/(jpeg|png)$/.test(file.type)) return { ok: false, why: 'type' };
  let data: string;
  try {
    data = bytesToBase64(new Uint8Array(await file.arrayBuffer()));
  } catch {
    return { ok: false, why: 'read' };
  }
  return { ok: true, im: { name: file.name, mediaType: file.type, ext: file.type === 'image/png' ? 'png' : 'jpg', data } };
}

/** 1.0's picture name made into words (the alt text it offers: "harbour-chart.png" → "harbour chart"). `dash`: the
 *  plate's and the scene's rule also takes the em dash. */
export const nameWords = (name: unknown, dash = false): string =>
  String(name || '').replace(/\.[^.]+$/, '').replace(dash ? /[-_—]+/g : /[-_]+/g, ' ');

/* ---- writing ---- */

/** The section's Y map, by its id (null when it is gone). */
export function sectionMapById(ydoc: Y.Doc, id: unknown): Y.Map<unknown> | null {
  for (const m of sectionList(ydoc)) if (m instanceof Y.Map && m.get('id') === id) return m;
  return null;
}

/** A section key as book format (a plain copy). */
export function sectionKey(map: Y.Map<unknown> | null, key: string): unknown {
  if (!map) return undefined;
  const v = map.get(escKey(key));
  return v instanceof Y.AbstractType ? v.toJSON() : v === undefined ? undefined : structuredClone(v);
}

/** Set (or, with undefined, remove) keys of one section: new values, one transaction. Not pictures: no repack. */
export function setSectionKeys(ydoc: Y.Doc, id: unknown, patch: Rec): boolean {
  const m = sectionMapById(ydoc, id);
  if (!m) return false;
  ydoc.transact(() => {
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined) m.delete(escKey(k));
      else m.set(escKey(k), structuredClone(v));
    }
  });
  return true;
}

/** The book's pictures, read through the value door (getMetaValue: a fresh copy; each picture's data is its bytes, as
 *  the picture store holds them — only shared strings, nothing is decoded). */
export function storedImages(ydoc: Y.Doc): Rec[] {
  const v = getMetaValue(ydoc, 'images');
  return Array.isArray(v) ? (v as Rec[]) : [];
}

/** Add one picture to the library (1.0: state.images.push(im)), and `also` in the same transaction (the plate or
 *  backdrop that takes it), with History repacked against the new library (constraint 14). Through the door, against
 *  the library as it stands: the new picture is one element inserted (another tab's picture added at the same moment
 *  stays), and only its bytes are hashed and stored. */
export function addPicture(c: Closure, ydoc: Y.Doc, im: BookImage, also?: () => void): void {
  repackHistory(c, ydoc, () => {
    setMeta(ydoc, 'images', [...storedImages(ydoc), im] as never);
    also?.();
  });
}

/** The library's first picture holding exactly these bytes (`data`, canonical base64 as every upload path writes it),
 *  or null. Read from the book as it stands now, never from a drawn view. The name plays no part. `credited`: only an
 *  entry that carries a credit counts (a stock photo's attribution is never traded for an uncredited copy). */
export function samePictureIn(ydoc: Y.Doc, data: string, credited = false): BookImage | null {
  const hit = storedImages(ydoc).find((x) => isRec(x) && x.data === data && (!credited || isRec(x.credit)));
  return hit ? (hit as unknown as BookImage) : null;
}

/** BEUK:pictures (V, 2026-12-13) — an upload never adds the same picture twice. When the library already holds these
 *  bytes, that entry is the result and `also` runs with it (one transaction; the entry is written afresh, unchanged,
 *  so a removal of it made elsewhere and not yet merged — another tab, another device — does not take the picture this
 *  writer was just told is in the library: final review I1. Its value is the same, so History needs no repack);
 *  otherwise the
 *  picture is added as addPicture adds it and `also` runs with it in the same transaction. */
export function addOrReusePicture(c: Closure, ydoc: Y.Doc, im: BookImage, also?: (got: BookImage) => void): { im: BookImage; reused: boolean } {
  const same = samePictureIn(ydoc, im.data, isRec((im as unknown as Rec).credit));
  if (same) {
    ydoc.transact(() => {
      keepListElement(ydoc, 'images', same.id);
      also?.(same);
    });
    return { im: same, reused: true };
  }
  addPicture(c, ydoc, im, also ? () => also(im) : undefined);
  return { im, reused: false };
}

/** The longest picture name kept (1.0's bibleLine cap for a picture's name). */
export const PICTURE_NAME_MAX = 160;

/** BEUK:pictures — Rename on the Pictures screen: only that entry's name changes (its id, bytes and every use stay),
 *  through History's repack like every change to the library. Trimmed; a blank name or an unknown id writes nothing
 *  (false); a longer name is cut to PICTURE_NAME_MAX. */
export function renamePicture(c: Closure, ydoc: Y.Doc, id: string, name: string): boolean {
  const next = String(name).trim().slice(0, PICTURE_NAME_MAX);
  const list = storedImages(ydoc);
  if (!next || !list.some((x) => isRec(x) && x.id === id)) return false;
  repackHistory(c, ydoc, () => {
    setMeta(ydoc, 'images', storedImages(ydoc).map((x) => (isRec(x) && x.id === id ? { ...x, name: next } : x)) as never);
  });
  return true;
}

/** BEUK:pictures — "Same picture as": every entry holding the same bytes as another, mapped to the one kept as the
 *  original: the first credited entry with those bytes, else the first entry. A credited copy (a stock photo with its
 *  photographer's credit) is so never the one marked, and never the one the mark steers Clean up towards (final
 *  review M8). */
export function sameAsMap(images: BookImage[]): Map<string, string> {
  const keep = new Map<string, string>();
  for (const im of images) if (!keep.has(im.data) && isRec((im as unknown as Rec).credit)) keep.set(im.data, im.id);
  for (const im of images) if (!keep.has(im.data)) keep.set(im.data, im.id);
  const out = new Map<string, string>();
  for (const im of images) {
    const k = keep.get(im.data)!;
    if (k !== im.id) out.set(im.id, k);
  }
  return out;
}

/** BEUK:pictures — the plate and backdrop lists' labels: the second and later pictures sharing a (non-empty) name read
 *  dup(name, n), n = 2, 3, …; the first keeps its name. The stored names are untouched. */
export function pickerLabels(list: { id: string; name: string }[], dup: (name: string, n: number) => string): string[] {
  const seen = new Map<string, number>();
  return list.map((im) => {
    const name = String(im.name || '');
    if (!name) return name;
    const n = (seen.get(name) ?? 0) + 1;
    seen.set(name, n);
    return n === 1 ? name : dup(name, n);
  });
}

/** One picture of the library with its bytes filled in (a fresh copy, storedImages), or null. */
export function imageById(ydoc: Y.Doc, id: unknown): BookImage | null {
  if (typeof id !== 'string' || !id) return null;
  const im = storedImages(ydoc).find((x) => isRec(x) && x.id === id);
  return im ? (im as unknown as BookImage) : null;
}

/** BEUK:platefit — the fit a newly chosen plate picture is given: 1.0's plateFitFor (whole when filling the page would
 *  cut more than a tenth of the picture, by its pixel size, or when its size cannot be read; across for a picture near
 *  the open spread's shape, but never for a chapter with a backdrop stored, which across would set aside unasked)
 *  against the BOOK's trim (its stored printTrim, else 1.0's default for a book that has none). `im` carries its bytes
 *  (imageById, an upload); `section` is the chapter taking it (only its stored backdropId is read). */
export function plateFitFor(c: Closure, ydoc: Y.Doc, im: BookImage, section: Y.Map<unknown> | null): 'fill' | 'whole' | 'across' {
  const trim = getMetaValue(ydoc, 'printTrim');
  return c.api.plateFitFor(im, typeof trim === 'string' && trim ? trim : String(c.api.bookPrintDefaults().printTrim), { backdropId: sectionKey(section, 'backdropId') ?? null });
}

/** BEUK:across — whether the chapter's backdrop is set aside, by the output's own rule: 1.0's acrossSetsBackdropAside
 *  (a body chapter whose plate is drawn — plateImage: its picture in the library and its alt text — with the fit
 *  across), run against this book's library. The section's four keys are read as 1.0's normalizeSection reads them
 *  (kind "body" when absent, a non-string plate or alt is none), since the output judges the normalized section. */
export function backdropSetAside(c: Closure, ydoc: Y.Doc, section: Y.Map<unknown>): boolean {
  const str = (k: string): unknown => sectionKey(section, k);
  const kind = str('kind');
  const plateId = str('plateId');
  const plateAlt = str('plateAlt');
  const s = { kind: kind || 'body', plateId: typeof plateId === 'string' ? plateId : null, plateAlt: typeof plateAlt === 'string' ? plateAlt : '', plateFit: str('plateFit') };
  const prev = c.getState();
  try {
    c.setState({ images: storedImages(ydoc), sections: [], meta: {} } as never);
    return c.api.acrossSetsBackdropAside(s);
  } finally {
    c.setState(prev);
  }
}

/** 1.0's pickerImages for the chapter-art pickers. It reads the library and, per section, the pictures its text, its
 *  scene breaks, its plate and its backdrop name — each looked up IN the library (imageById), so it can only ever list
 *  the library's own pictures: the sections are handed over without their text (reading every chapter's text would
 *  find nothing more). The pictures as stored (names, not bytes): the pickers show names. */
export function pickerList(c: Closure, ydoc: Y.Doc): { id: string; name: string }[] {
  const sections = sectionList(ydoc).map((m) => (m instanceof Y.Map ? { plateId: m.get(escKey('plateId')), backdropId: m.get(escKey('backdropId')), scenes: m.get(escKey('scenes')) } : {}));
  c.setState({ images: storedImages(ydoc), sections, meta: {} } as never);
  return c.api.pickerImages() as unknown as { id: string; name: string }[];
}
