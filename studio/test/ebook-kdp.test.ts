import 'fake-indexeddb/auto';
import { deflateSync, inflateSync } from 'node:zlib';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { importBook } from '../../src/book/editor/index';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { loadClosure, setClosureLang, setClosureT, type Closure, type EbookAudit, type EbookRow, type EpubFile } from '../src/closure/index';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { desk } from '../src/environment/page';
import { exportReset, exportRun } from '../src/export/state';
import { styleRelease } from '../src/style/session';
import { fixtures } from './fixtures';
import pinnedQuotes from './fixtures/kdp-ebook-quotes.json';

/* Store publishing checks, slice 1 (client/index.html BEUK:ebookcheck): the KDP eBook report, 1.0's own code run through
   the export closure. Every check gets a passing and a failing package or book detail and must give the right line and
   severity word. The packages are real: the KDP preset's files (epubFiles('kdp')) of the committed gallery books
   (tests/fixtures/books/real), edited only where a case needs a fault the books do not carry. The fixtures' pictures are
   1 × 1 placeholders; cases that need a real size swap in a picture header of that size, built below.

   V's rulings (SPEC.md §8) as tests: a failed "not stated" must blocks Ready (Check before upload); KDP reads "Check in
   Kindle Previewer" until the tick, and the tick stands for one package; a CONFIRM rule never fails. */

type Rec = Record<string, unknown>;
type Pkg = { files: EpubFile[]; ctx: Rec & { plan: Rec[] } };
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
let c: Closure;
beforeAll(async () => {
  c = await loadClosure();
  setClosureT(t);
  setClosureLang('en');
});
afterEach(() => {
  desk.ydoc = null;
  exportReset();
  styleRelease();
});

/* ---- picture headers of a given size (what 1.0's imagePixelSize and ebookImageFacts read) ---- */
const b64 = (bytes: number[], pad = 0) => Buffer.concat([Buffer.from(bytes), Buffer.alloc(pad)]).toString('base64');
const be16 = (n: number) => [(n >> 8) & 255, n & 255];
const be32 = (n: number) => [(n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255];
/** A JPEG: SOI, a baseline frame of w × h with `comps` components (4 = CMYK), EOI; `pad` bytes make it heavy. */
const jpeg = (w: number, h: number, comps = 3, pad = 0) => {
  const frame = [0xff, 0xc0, ...be16(8 + 3 * comps), 8, ...be16(h), ...be16(w), comps, ...Array.from({ length: comps }, (_, i) => [i + 1, 0x11, 0]).flat()];
  const body = [0xff, 0xd8, ...frame, 0xff, 0xd9];
  return pad ? Buffer.concat([Buffer.from(body.slice(0, -2)), Buffer.alloc(pad), Buffer.from([0xff, 0xd9])]).toString('base64') : b64(body);
};
/** A PNG: signature and IHDR (colour type 2 = RGB, 6 = RGBA), then IEND. */
const png = (w: number, h: number, colourType = 2) => b64([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...be32(13), 0x49, 0x48, 0x44, 0x52, ...be32(w), ...be32(h), 8, colourType, 0, 0, 0, 0, 0, 0, 0,
  ...be32(0), 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);
/** A real w × h RGBA PNG (colour type 6), every pixel opaque except the ones at alpha `seeThrough` (index → alpha). */
const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (u: Buffer) => {
  let c = 0xffffffff;
  for (const x of u) c = CRC[(c ^ x) & 255]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type: string, data: Buffer) => {
  const td = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  return Buffer.concat([Buffer.from(be32(data.length)), td, Buffer.from(be32(crc32(td)))]);
};
const rgbaPng = (w: number, h: number, seeThrough: Record<number, number> = {}) => {
  const raw: number[] = [];
  for (let y = 0; y < h; y++) {
    raw.push(0);
    for (let x = 0; x < w; x++) raw.push(51, 102, 153, seeThrough[y * w + x] ?? 255);
  }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', Buffer.from([...be32(w), ...be32(h), 8, 6, 0, 0, 0])),
    chunk('IDAT', deflateSync(Buffer.from(raw))), chunk('IEND', Buffer.alloc(0))]).toString('base64');
};
/** jsdom has no canvas: the page's pixel reader (EBOOK_PIXELS.decode) swapped for one that decodes these PNGs (filter 0,
 *  RGBA), two rows a strip so the strip walk is exercised. Anything else does not decode, as a broken picture would not. */
const pngPixels = (src: string, done: (px: { w: number; h: number; step: number; rows: (y: number, n: number) => ArrayLike<number> } | null) => void) => {
  const buf = Buffer.from(src.replace(/^data:image\/png;base64,/, ''), 'base64');
  const idat: Buffer[] = [];
  let w = 0, h = 0, ct = -1;
  for (let i = 8; i + 8 <= buf.length;) {
    const len = buf.readUInt32BE(i), type = buf.toString('latin1', i + 4, i + 8);
    if (type === 'IHDR') { w = buf.readUInt32BE(i + 8); h = buf.readUInt32BE(i + 12); ct = buf[i + 17]!; }
    if (type === 'IDAT') idat.push(buf.subarray(i + 8, i + 8 + len));
    i += 12 + len;
  }
  if (ct !== 6 || !idat.length) return done(null);
  const raw = inflateSync(Buffer.concat(idat));
  done({ w, h, step: 2, rows: (y, n) => {
    const out: number[] = [];
    for (let r = y; r < y + n; r++) out.push(...raw.subarray(r * (1 + 4 * w) + 1, (r + 1) * (1 + 4 * w)));
    return out;
  } });
};
function withPixels<T>(fn: () => T): T {
  const px = c.api.EBOOK_PIXELS;
  const keep = px.decode;
  px.decode = pngPixels;
  try {
    return fn();
  } finally {
    px.decode = keep;
  }
}
/** A GIF with `frames` image blocks. */
const gif = (w: number, h: number, frames: number) => {
  const head = [0x47, 0x49, 0x46, 0x38, 0x39, 0x61, w & 255, w >> 8, h & 255, h >> 8, 0, 0, 0];
  const frame = [0x2c, 0, 0, 0, 0, w & 255, w >> 8, h & 255, h >> 8, 0, 2, 1, 0, 0];
  return b64([...head, ...Array.from({ length: frames }, () => frame).flat(), 0x3b]);
};

/* ---- packages ---- */
const book = (name: string) => structuredClone(fixtures('real').find((x) => x.name === 'real/' + name)!.book);
function onDesk(doc: Rec) {
  const y = new Y.Doc();
  importBook(doc, y);
  desk.ydoc = y;
  exportReset();
}
/** The KDP preset's package of a gallery book, and the audit's book context (plan, cover, recipe, details). */
function pkg(name: string, edit?: (b: Rec) => void): Pkg {
  const b = book(name);
  edit?.(b);
  onDesk(b);
  return exportRun((cc) => ({ files: cc.api.epubFiles('kdp') as EpubFile[], ctx: cc.api.ebookContext('kdp') as Pkg['ctx'] }))!;
}
/** The same, with another preset's files (the KDP audit of a package the KDP preset did not build). */
function pkgAt(name: string, preset: string): Pkg {
  onDesk(book(name));
  return exportRun((cc) => ({ files: cc.api.epubFiles(preset) as EpubFile[], ctx: cc.api.ebookContext(preset) as Pkg['ctx'] }))!;
}
const audit = (p: Pkg, ctx?: Rec): EbookAudit => exportRun((cc) => cc.api.ebookAuditFiles('kdp', p.files, { ...p.ctx, ...(ctx || {}) }) as EbookAudit)!;
const line = (a: EbookAudit, id: string): EbookRow => {
  const r = a.rows.find((x) => x.id === id);
  if (!r) throw new Error('no line ' + id);
  return r;
};
const look = (p: Pkg, id: string, ctx?: Rec) => {
  const r = line(audit(p, ctx), id);
  return { status: r.status, sev: r.sev, evidence: r.evidence, decides: r.decides };
};
/** Edit one file's text. */
const edit = (p: Pkg, path: string, fn: (s: string) => string): Pkg => ({ ...p, files: p.files.map((f) => (f.path === path ? { ...f, content: fn(String(f.content)) } : f)) });
const chapter = (p: Pkg, n = 0) => String(p.ctx.plan.filter((x) => x.kind === 'body' && !x.plate && x.type !== 'part')[n]!.file);
const addCss = (p: Pkg, css: string) => edit(p, 'OEBPS/Styles/blitz.css', (s) => s + '\n' + css);
/** Every picture in the package swapped for a JPEG header of w × h. */
const pictures = (p: Pkg, data: string): Pkg => ({ ...p, files: p.files.map((f) => (/^OEBPS\/Images\//.test(f.path) ? { ...f, content: data } : f)) });
/** One line's numbers changed for a case, put back after (the per-store threshold is data on the line). */
function withLine<T>(id: string, change: Rec, fn: () => T): T {
  const L = (c.api.EBOOK_RULES.kdp!.lines as Rec[]).find((x) => x.id === id)!;
  const keep = Object.fromEntries(Object.keys(change).map((k) => [k, L[k]]));
  Object.assign(L, change);
  try {
    return fn();
  } finally {
    Object.assign(L, keep);
  }
}
const COVER = { data: jpeg(1600, 2560), mediaType: 'image/jpeg', ext: 'jpg' };
const LANTERN = 'lantern-coast-book-one';
const SALT = 'salt-road-standalone';

describe('the KDP eBook rules are cited data on shared checks', () => {
  it('every line names a check that exists, a severity word, and its rule ids with the store sentence and an Amazon source', () => {
    const R = c.api.EBOOK_RULES.kdp!;
    const tests = (c.api as unknown as Rec).EBOOK_TESTS as Record<string, unknown>;
    const src = R.sources as Record<string, { url: string }>;
    for (const L of R.lines as unknown as (Rec & { rules: Rec[] })[]) {
      expect(typeof tests[L.test as string], L.id as string).toBe('function');
      expect(['block', 'warn', 'rec', 'ns'], L.id as string).toContain(L.sev);
      for (const q of L.rules) {
        // kdp-e-NN: store-research/kdp-ebook.md; meta-kdp-NN: store-research/listing-metadata.md (BEUK:titleflag)
        expect(q.id, L.id as string).toMatch(/^(kdp-e|meta-kdp)-\d+$/);
        expect(src[q.src as string]?.url, L.id as string).toMatch(/^https:\/\/(kdp\.amazon\.com|kindlegen\.s3\.amazonaws\.com)\//);
        expect(String(q.quote).trim().length, L.id as string).toBeGreaterThan(10);
      }
    }
    // the KDP NEW-CHECK rows of SPEC.md §2.3 that slice 1 builds, each on a line (kdp-e-100 is DAISY Ace's, slice A)
    const cited = new Set((R.lines as unknown as { rules: { id: string }[] }[]).flatMap((L) => L.rules.map((q) => q.id)));
    const NEW = [1, 6, 7, 8, 9, 10, 13, 17, 18, 19, 20, 21, 22, 30, 31, 33, 34, 37, 38, 39, 40, 41, 42, 43, 44, 46, 47, 49, 51, 54, 57, 58, 61, 66, 67, 68, 71, 73, 75, 76,
      77, 78, 79, 80, 81, 84, 85, 86, 87, 89, 90, 92, 93, 94, 96, 97, 98, 99];
    expect(NEW.map((n) => 'kdp-e-' + String(n).padStart(2, '0')).filter((id) => !cited.has(id))).toEqual([]);
  });

  it("every quote a writer sees is pinned, word for word, to its rule id and place (each checked against the store's own page or PDF)", () => {
    const R = c.api.EBOOK_RULES.kdp! as unknown as { lines: { id: string; rules: Rec[] }[]; tell: { id: string; rules: Rec[] }[]; previewer: { rules: Rec[] } };
    const shown: { where: string; id: string; src: string; quote: string }[] = [];
    const add = (where: string, q: Rec) => shown.push({ where, id: q.id as string, src: (q.src as string) + (q.at ? ' ' + (q.at as string) : ''), quote: q.quote as string });
    R.lines.forEach((L) => L.rules.forEach((q) => add('line ' + L.id, q)));
    R.tell.forEach((x) => x.rules.forEach((q) => add('tell ' + x.id, q)));
    R.previewer.rules.forEach((q) => add('previewer', q));
    expect(shown).toEqual(pinnedQuotes.quotes);
    // no stitched sentences: a quote is one run of the store's words (a cut-short one ends " …", and only there)
    for (const q of shown) expect(q.quote.slice(0, -2), q.where + ' ' + q.id).not.toContain('…');
  });
});

describe('each KDP check: a passing and a failing package give the right line and severity', () => {
  const S = (status: string, sev: string) => ({ status, sev });
  const pick = (x: { status: string; sev: string }) => ({ status: x.status, sev: x.sev });

  it('P-FORMAT (kdp-e-01, kdp-e-06), P-SIZE (kdp-e-07, kdp-e-10), P-HTMLFILES (kdp-e-08, kdp-e-09)', () => {
    const p = pkg(SALT);
    expect(pick(look(p, 'epub'))).toEqual(S('pass', 'ns'));
    expect(pick(look({ ...p, files: [p.files[1]!, p.files[0]!, ...p.files.slice(2)] }, 'epub'))).toEqual(S('fail', 'ns'));
    expect(pick(look(p, 'mobi'))).toEqual(S('na', 'block'));
    expect(pick(look(p, 'size'))).toEqual(S('pass', 'ns'));
    expect(pick(withLine('size', { max: 1000 }, () => look(p, 'size')))).toEqual(S('fail', 'ns'));
    expect(pick(look(p, 'av'))).toEqual(S('pass', 'ns'));
    const av = edit({ ...p, files: [...p.files, { path: 'OEBPS/Audio/a.mp3', content: b64([1, 2, 3], 4000), binary: true }] }, 'OEBPS/package.opf',
      (s) => s.replace('</manifest>', '<item id="a" href="Audio/a.mp3" media-type="audio/mpeg"/></manifest>'));
    expect(pick(withLine('av', { max: 100 }, () => look(av, 'av')))).toEqual(S('fail', 'ns'));
    expect(pick(look(p, 'htmlSize'))).toEqual(S('pass', 'ns'));
    expect(pick(withLine('htmlSize', { max: 2000 }, () => look(p, 'htmlSize')))).toEqual(S('fail', 'ns'));
    expect(pick(look(p, 'htmlCount'))).toEqual(S('pass', 'ns'));
    expect(pick(withLine('htmlCount', { max: 3 }, () => look(p, 'htmlCount')))).toEqual(S('fail', 'ns'));
  });

  it('P-SCRIPTS (kdp-e-92, 93), P-FACTS (kdp-e-94, 98, 99; the HTML cover page, CONFIRM kdp-e-52)', () => {
    const p = pkg(SALT);
    const ch = chapter(p);
    expect(pick(look(p, 'scripts'))).toEqual(S('pass', 'ns'));
    expect(pick(look(edit(p, ch, (s) => s.replace('</body>', '<script>var x = 1;</script></body>')), 'scripts'))).toEqual(S('fail', 'ns'));
    expect(pick(look(p, 'nestedP'))).toEqual(S('pass', 'ns'));
    expect(pick(look(edit(p, ch, (s) => s.replace('</body>', '<p>outer <p>inner</p></p></body>')), 'nestedP'))).toEqual(S('fail', 'ns'));
    expect(pick(look(p, 'sectionFiles'))).toEqual(S('pass', 'rec'));
    expect(pick(look(edit(p, ch, (s) => s.replace('</body>', '<h1>A second chapter</h1><p>Text.</p></body>')), 'sectionFiles'))).toEqual(S('warn', 'rec'));
    expect(pick(look(p, 'features'))).toEqual(S('pass', 'block'));
    expect(pick(look(edit(p, ch, (s) => s.replace('</body>', '<flip_animation renewal_time="500ms"/></body>')), 'features'))).toEqual(S('fail', 'block'));
    // the HTML cover page: Lantern Coast carries one, Salt Road none; a CONFIRM rule is a warning, never a fail
    expect(pick(look(p, 'coverPage'))).toEqual(S('pass', 'ns'));
    const lc = look(pkg(LANTERN), 'coverPage');
    expect(pick(lc)).toEqual(S('warn', 'ns'));
    expect(lc.decides).toBe(false);
  });

  it('L-LAYOUT (kdp-e-19, 76, 84, 88, 89, 90): does not apply while reflowable; a fixed-layout package is not checked', () => {
    const p = pkg(SALT);
    expect(pick(look(p, 'layout'))).toEqual(S('na', 'block'));
    const fxl = edit(p, 'OEBPS/package.opf', (s) => s.replace('</metadata>', '<meta property="rendition:layout">pre-paginated</meta></metadata>'));
    expect(pick(look(fxl, 'layout'))).toEqual(S('nc', 'block'));
  });

  it('C-PIXELS (kdp-e-42, 43, 47), C-RATIO (kdp-e-44), C-FILE (kdp-e-41, 46; CONFIRM kdp-e-45), M-COVERTEXT (kdp-e-49)', () => {
    const p = pkg(SALT);
    const cov = (data: string, mediaType = 'image/jpeg') => ({ cover: { data, mediaType, ext: 'jpg' } });
    expect(pick(look(p, 'coverPx', { cover: COVER }))).toEqual(S('pass', 'ns'));
    expect(pick(look(p, 'coverPx', cov(jpeg(400, 600))))).toEqual(S('fail', 'ns'));
    expect(pick(look(p, 'coverPx', { cover: null }))).toEqual(S('nc', 'ns'));
    expect(pick(look(p, 'coverShown', { cover: COVER }))).toEqual(S('pass', 'ns'));
    expect(pick(look(p, 'coverShown', cov(jpeg(400, 600))))).toEqual(S('fail', 'ns'));
    expect(pick(look(p, 'coverMax', { cover: COVER }))).toEqual(S('pass', 'rec'));
    expect(pick(look(p, 'coverMax', cov(jpeg(12000, 16000))))).toEqual(S('warn', 'rec'));
    expect(pick(look(p, 'coverIdeal', { cover: COVER }))).toEqual(S('pass', 'rec'));
    expect(pick(look(p, 'coverIdeal', cov(jpeg(1000, 1600))))).toEqual(S('warn', 'rec'));
    expect(pick(look(p, 'coverRatio', { cover: COVER }))).toEqual(S('pass', 'rec'));
    expect(pick(look(p, 'coverRatio', cov(jpeg(1600, 2000))))).toEqual(S('warn', 'rec'));
    expect(pick(look(p, 'coverType', { cover: COVER }))).toEqual(S('pass', 'ns'));
    expect(pick(look(p, 'coverType', cov(png(1600, 2560), 'image/png')))).toEqual(S('fail', 'ns'));
    expect(pick(look(p, 'coverRgb', { cover: COVER }))).toEqual(S('pass', 'ns'));
    expect(pick(look(p, 'coverRgb', cov(jpeg(1600, 2560, 4))))).toEqual(S('fail', 'ns'));
    // CONFIRM: 50 MB "must" (help page) against 5 MB recommended (KPG 4.1) — over 5 MB is a warning, never a fail
    expect(pick(look(p, 'coverBytes', { cover: COVER }))).toEqual(S('pass', 'ns'));
    const heavy = look(p, 'coverBytes', cov(jpeg(1600, 2560, 3, 5_200_000)));
    expect(pick(heavy)).toEqual(S('warn', 'ns'));
    expect(heavy.decides).toBe(false);
    // C-EDGE needs the cover's pixels: without a canvas here it says it is still reading, a recommendation that never decides
    expect(pick(look(p, 'coverEdge', { cover: COVER }))).toEqual(S('nc', 'rec'));
    // the made cover's words against the book's details; an uploaded picture's words are not read
    const m = p.ctx.meta as Rec;
    expect(pick(look(p, 'coverText', { cover: COVER, recipe: { title: m.title, author: m.author } }))).toEqual(S('pass', 'rec'));
    expect(pick(look(p, 'coverText', { cover: COVER, recipe: { title: 'Salt Rode', author: m.author } }))).toEqual(S('warn', 'rec'));
    expect(pick(look(p, 'coverText', { cover: COVER, recipe: null }))).toEqual(S('nc', 'rec'));
  });

  it('I-FORMAT (kdp-e-54, 61; CONFIRM kdp-e-55), I-RES (kdp-e-57, 58; CONFIRM kdp-e-56), alt length (kdp-e-60)', () => {
    const p = pictures(pkg(SALT), jpeg(1600, 2400));
    const first = p.files.find((f) => /^OEBPS\/Images\//.test(f.path))!.path;
    const one = (data: string) => ({ ...p, files: p.files.map((f) => (f.path === first ? { ...f, content: data } : f)) });
    expect(pick(look(p, 'picFormat'))).toEqual(S('pass', 'ns'));
    // transparency is read from the pixels: an RGBA PNG with every pixel opaque passes; one see-through pixel fails
    withPixels(() => {
      expect(pick(look(one(rgbaPng(4, 5)), 'picFormat'))).toEqual(S('pass', 'ns'));
      const clear = look(one(rgbaPng(4, 5, { 17: 0 })), 'picFormat');
      expect(pick(clear)).toEqual(S('fail', 'ns'));
      expect(clear.evidence).toContain(t('store.ebk.why.alpha'));
      expect(pick(look(one(rgbaPng(4, 5, { 3: 254 })), 'picFormat'))).toEqual(S('fail', 'ns'));
      // a PNG whose pixels can't be read is not checked, never passed
      const unread = look(one(png(1600, 2400, 6)), 'picFormat');
      expect(pick(unread)).toEqual(S('nc', 'ns'));
      expect(unread.evidence).toContain(t('store.ebk.f.alphaUnread', { list: '' }).split(':')[0]!);
    });
    // decoded once per picture: the reader is not asked again for the same picture
    let asked = 0;
    withPixels(() => {
      const px = c.api.EBOOK_PIXELS, inner = px.decode;
      px.decode = (s, d) => { asked++; inner(s, d); };
      const q = one(rgbaPng(6, 3));
      look(q, 'picFormat');
      look(q, 'picFormat');
    });
    expect(asked).toBe(1);
    // an RGB PNG's header allows no transparency: nothing to decode
    expect(pick(look(one(png(1600, 2400, 2)), 'picFormat'))).toEqual(S('pass', 'ns'));
    expect(pick(look(one(gif(1600, 2400, 2)), 'picFormat'))).toEqual(S('fail', 'ns'));
    expect(pick(look(p, 'picData'))).toEqual(S('pass', 'ns'));
    expect(pick(look(edit(p, chapter(p), (s) => s.replace('</body>', '<p><img src="data:image/png;base64,' + png(4, 4) + '" alt="x"/></p></body>')), 'picData'))).toEqual(S('fail', 'ns'));
    expect(pick(look(p, 'picColour'))).toEqual(S('pass', 'ns'));
    const cmyk = look(one(jpeg(1600, 2400, 4)), 'picColour');
    expect(pick(cmyk)).toEqual(S('warn', 'ns'));
    expect(cmyk.decides).toBe(false);
    // a full-page plate under 72 ppi fails the conversion: KDP's full page is 1200 × 1800 px at 300 ppi (4 × 6 in)
    expect(pick(look(p, 'picRes'))).toEqual(S('pass', 'block'));
    expect(pick(look(pictures(pkg(SALT), jpeg(200, 300)), 'picRes'))).toEqual(S('fail', 'block'));
    // a picture that is not a full page shows at a size Beuk can't know: a warning that never decides, sent to Previewer
    const inline = { ...edit(p, 'OEBPS/package.opf', (s) => s.replace('</manifest>', '<item id="x-small" href="Images/x-small.jpg" media-type="image/jpeg"/></manifest>')) };
    inline.files = [...inline.files, { path: 'OEBPS/Images/x-small.jpg', content: jpeg(200, 300), binary: true } as EpubFile];
    const small = look(inline, 'picRes');
    expect(pick(small)).toEqual(S('warn', 'block'));
    expect(small.decides).toBe(true);
    expect(small.evidence).toContain('x-small.jpg (200 × 300 px)');
    expect(small.evidence).toContain('Kindle Previewer');
    expect(audit(inline, { cover: COVER }).must).toBe(0);
    expect(pick(look(p, 'picFull'))).toEqual(S('pass', 'ns'));
    const full = look(pictures(pkg(SALT), jpeg(800, 1200)), 'picFull');
    expect(pick(full)).toEqual(S('warn', 'ns'));
    expect(full.decides).toBe(false);
    expect(pick(look(p, 'picSmall'))).toEqual(S('pass', 'rec'));
    expect(pick(look(pictures(pkg(SALT), jpeg(200, 300)), 'picSmall'))).toEqual(S('warn', 'rec'));
    expect(pick(look(p, 'altLen'))).toEqual(S('pass', 'rec'));
    expect(pick(look(edit(p, chapter(p), (s) => s.replace('</body>', '<p><img src="../Images/x.jpg" alt="' + 'a'.repeat(150) + '"/></p></body>')), 'altLen'))).toEqual(S('warn', 'rec'));
  });

  it('N-TOC (kdp-e-64, 66, 67, 68, 70, 71, 73, 75)', () => {
    const salt = pkg(SALT);
    const lantern = pkg(LANTERN);
    expect(pick(look(salt, 'logicalToc'))).toEqual(S('pass', 'ns'));
    // V, 2026-12-14: KDP took down the page that named the navigation file (G201605710); until V finds a live rule the
    // line says, in general terms, what Beuk named it and that the quoted pages set no rule for the name. A note, never
    // a warning: it does not touch the verdict.
    const named = line(audit(salt), 'logicalToc');
    expect(named.note).toBe('Beuk names the navigation document nav.xhtml. The KDP pages this check quotes give no rule for its name.');
    expect(named.decides).toBe(true);
    const noToc = edit(edit(salt, 'OEBPS/nav.xhtml', (s) => s.replace(/<nav epub:type="toc"[\s\S]*?<\/nav>/, '')), 'OEBPS/toc.ncx', (s) => s.replace(/<navMap>[\s\S]*<\/navMap>/, '<navMap/>'));
    expect(pick(look(noToc, 'logicalToc'))).toEqual(S('fail', 'ns'));
    expect(pick(look(salt, 'ncx'))).toEqual(S('pass', 'ns'));
    expect(pick(look(edit(salt, 'OEBPS/toc.ncx', (s) => s.replace(/<navPoint id="np-3"[\s\S]*?<\/navPoint>/, '')), 'ncx'))).toEqual(S('fail', 'ns'));
    expect(pick(look(salt, 'tocDepth'))).toEqual(S('pass', 'ns'));
    const deep = edit(salt, 'OEBPS/nav.xhtml', (s) => s.replace('</a></li>', '</a><ol><li><a href="Text/preface.xhtml">b</a><ol><li><a href="Text/preface.xhtml">c</a></li></ol></li></ol></li>'));
    expect(pick(look(deep, 'tocDepth'))).toEqual(S('fail', 'ns'));
    // an HTML Contents page: Lantern Coast has one; Salt Road's navigation document stands in for it
    expect(pick(look(lantern, 'htmlToc'))).toEqual(S('pass', 'rec'));
    expect(pick(look(salt, 'htmlToc'))).toEqual(S('warn', 'rec'));
    expect(pick(look(lantern, 'tocFront'))).toEqual(S('pass', 'rec'));
    const late = edit(lantern, 'OEBPS/package.opf', (s) => { const ref = '    <itemref idref="sec-toc"/>\n'; return s.replace(ref, '').replace('  </spine>', ref + '  </spine>'); });
    expect(pick(look(late, 'tocFront'))).toEqual(S('warn', 'rec'));
    // V, 2026-12-01: no Contents page in the book, so Kindle shows the navigation document at the end. A recommendation
    // that never decides, quoting kdp-e-67, with the way to add one
    const atEnd = line(audit(salt), 'tocFront');
    expect([atEnd.status, atEnd.sev, atEnd.decides, atEnd.evidence]).toEqual(['warn', 'rec', false, t('store.ebk.f.tocAtEnd')]);
    expect(atEnd.rules.map((q) => [q.id, q.quote, q.label])).toEqual([['kdp-e-67', 'Place the HTML TOC towards the beginning of the book and not at the end of the book.', 'Kindle Publishing Guidelines 2026.3 5.1']]);
    // nav.xhtml wears the book's stylesheet: its Contents title and plain links, the same Styles/blitz.css the pages link
    const navDoc = String(salt.files.find((f) => f.path === 'OEBPS/nav.xhtml')!.content);
    expect(navDoc).toContain('<head><title>Table of Contents</title><link rel="stylesheet" type="text/css" href="Styles/blitz.css"/></head>');
    expect(navDoc).toContain('<nav epub:type="toc" id="toc"><h1 class="toc-title">Contents</h1><ol>');
    const tocNav = navDoc.match(/<nav epub:type="toc"[\s\S]*?<\/nav>/)![0];
    expect((tocNav.match(/<a /g) || []).length).toBeGreaterThan(3);
    expect((tocNav.match(/<a class="toc-link" href="/g) || []).length).toBe((tocNav.match(/<a /g) || []).length);
    expect(navDoc).toContain('<nav epub:type="landmarks" hidden="hidden"><ol><li><a epub:type=');
    const bookCss = String(salt.files.find((f) => f.path === 'OEBPS/Styles/blitz.css')!.content);
    expect(bookCss).toContain('.toc-link { color: inherit; text-decoration: none; }');
    expect(bookCss).toMatch(/\.toc-title \{ font-family: /);
    // KPG 5.1's must, "The entries in the TOC must be HTML links": the Contents page's list is written here, so the case
    // does not hang on what Beuk's own Contents builder emits
    const contents = (items: string) => edit(lantern, 'OEBPS/Text/toc.xhtml', (s) => s.replace(/<body([^>]*)>[\s\S]*<\/body>/, '<body$1><h1 class="toc-title">Contents</h1><ol>' + items + '</ol></body>'));
    expect(pick(look(contents('<li><a href="ch-1.xhtml">One</a></li><li><a href="ch-2.xhtml">Two</a></li>'), 'tocEntries'))).toEqual(S('pass', 'ns'));
    const entries = look(contents('<li>One</li><li><span class="toc-label">Two</span></li>'), 'tocEntries');
    expect(pick(entries)).toEqual(S('fail', 'ns'));
    expect(entries.decides).toBe(true);
    expect(pick(look(contents('<li><a href="ch-1.xhtml">One</a></li><li>Two</li>'), 'tocEntries'))).toEqual(S('fail', 'ns'));
    expect(pick(look(contents('<li><a href="ch-1.xhtml">One</a> ....... 12</li>'), 'tocEntries'))).toEqual(S('fail', 'ns'));
    expect(pick(look(salt, 'tocEntries'))).toEqual(S('pass', 'ns'));
    expect(pick(look(lantern, 'tocSeparate'))).toEqual(S('pass', 'rec'));
    expect(pick(look(salt, 'tocSeparate'))).toEqual(S('warn', 'rec'));
    // hidden parts of the contents page: CSS display: none fails; the landmarks list's HTML hidden attribute is a warning
    expect(pick(look(lantern, 'tocHidden'))).toEqual(S('pass', 'ns'));
    const attr = line(audit(salt), 'tocHidden');
    expect(pick(attr)).toEqual(S('warn', 'ns'));
    expect([attr.decides, attr.confirm, attr.note]).toEqual([false, true, t('store.ebk.note.hidden')]);
    const css = line(audit(edit(lantern, 'OEBPS/Text/toc.xhtml', (s) => s.replace('<h1 class="toc-title">', '<h1 class="toc-title" style="display: none">'))), 'tocHidden');
    expect([css.status, css.sev, css.decides, css.confirm]).toEqual(['fail', 'ns', true, false]);
  });

  it('T-CSS (kdp-e-75 above; 77, 78, 79, 80, 85, 86, 87, 96, 97) and F-FONTS (kdp-e-81)', () => {
    const p = pkg(SALT);
    const ch = chapter(p);
    // V's ruling, 2026-12-01: a body font-size or line-height in CSS passes, on what Kindle Previewer 4.0.5 showed (the
    // reader's size setting applied over a forced body size); no longer CONFIRM, and the line says what was checked
    const body = line(audit(p), 'bodyDefaults');
    expect(pick(body)).toEqual(S('pass', 'ns'));
    expect([body.decides, body.confirm, body.note]).toEqual([true, false, '']);
    expect(body.evidence).toMatch(/^This book's body style sets body \{ (font-size|line-height): /);
    expect(body.evidence).toContain("Checked in Kindle Previewer 4.0.5 (Enhanced Typesetting): readers' font and size settings apply over this book's body style.");
    expect(body.rules[0]!.quote).toBe('Body text must use the default font size (1em) and line height. Body text should not use the <font size="..."> tag or the font-size and line-height attributes in CSS.');
    // a writer's forced body size passes too (that is what was observed); a <font size> tag was not checked and still fails
    expect(pick(look(addCss(p, 'body { font-size: 28px !important; }'), 'bodyDefaults'))).toEqual(S('pass', 'ns'));
    const tag = look(edit(p, ch, (s) => s.replace('</body>', '<p><font size="5">big</font></p></body>')), 'bodyDefaults');
    expect([tag.status, tag.sev, tag.decides]).toEqual(['fail', 'ns', true]);
    expect(pick(look(edit(p, 'OEBPS/Styles/blitz.css', (s) => s.replace(/font-size: 100%; line-height: [\d.]+; /, '')), 'bodyDefaults'))).toEqual(S('pass', 'ns'));
    expect(pick(look(p, 'bodyColour'))).toEqual(S('pass', 'rec'));
    expect(pick(look(addCss(p, 'body { color: #333333; }'), 'bodyColour'))).toEqual(S('warn', 'rec'));
    expect(pick(look(p, 'greys'))).toEqual(S('pass', 'rec'));
    expect(pick(look(addCss(p, '.chapter-title { color: #222; }'), 'greys'))).toEqual(S('warn', 'rec'));
    expect(pick(look(p, 'align'))).toEqual(S('pass', 'rec'));
    expect(pick(look(addCss(p, 'p { text-align: center; }'), 'align'))).toEqual(S('warn', 'rec'));
    expect(pick(look(p, 'units'))).toEqual(S('pass', 'rec'));
    expect(pick(look(addCss(p, 'p { font-size: 12pt; }'), 'units'))).toEqual(S('warn', 'rec'));
    expect(pick(look(addCss(p, 'body { margin-left: 2em; }'), 'units'))).toEqual(S('warn', 'rec'));
    expect(pick(look(p, 'negative'))).toEqual(S('pass', 'ns'));
    expect(pick(look(addCss(p, 'p { line-height: -1em; }'), 'negative'))).toEqual(S('fail', 'ns'));
    expect(pick(look(addCss(p, 'p { text-indent: -2em; }'), 'negative'))).toEqual(S('fail', 'ns'));
    // position (BEUK:kindlebackdrop, V 2026-12-01): the KDP file leaves Lantern Coast's chapter backdrops out, so the line
    // passes and says so in a note; a package that still carries them (the generic preset's) is a WARNING stating the
    // evidence, never deciding; any other position is KDP's must as written
    expect(pick(look(p, 'position'))).toEqual(S('pass', 'ns'));
    expect(line(audit(p), 'position').note).toBe('');
    const out = line(audit(pkg(LANTERN)), 'position');
    expect(pick(out)).toEqual(S('pass', 'ns'));
    expect([out.decides, out.confirm, out.warning, out.note]).toEqual([true, false, false, t('store.ebk.note.backdropsOut')]);
    const pos = line(audit(pkgAt(LANTERN, 'generic')), 'position');
    expect(pick(pos)).toEqual(S('warn', 'ns'));
    expect([pos.decides, pos.confirm, pos.warning, pos.note]).toEqual([false, false, true, t('store.ebk.note.position')]);
    expect(pos.evidence).toMatch(/^Chapter backdrops don't show on Kindle\. In Kindle Previewer 4\.0\.5 /);
    expect(pos.evidence).not.toContain('{ position');
    const other = line(audit(addCss(p, '.chapter-title { position: absolute; }')), 'position');
    expect([other.status, other.sev, other.decides, other.warning]).toEqual(['fail', 'ns', true, false]);
    expect(other.evidence).toContain('.chapter-title { position: absolute }');
    expect(pick(look(p, 'gradient'))).toEqual(S('pass', 'ns'));
    expect(pick(look(addCss(p, '.chapter-title { background-image: linear-gradient(red, blue); }'), 'gradient'))).toEqual(S('fail', 'ns'));
    expect(pick(look(p, 'cssUnsupported'))).toEqual(S('pass', 'ns'));
    expect(pick(look(addCss(p, 'p { text-decoration: line-through; }'), 'cssUnsupported'))).toEqual(S('fail', 'ns'));
    // a rule the book doesn't use is not counted
    expect(pick(look(addCss(p, '.not-in-this-book { text-decoration: line-through; }'), 'cssUnsupported'))).toEqual(S('pass', 'ns'));
    expect(pick(look(edit(p, ch, (s) => s.replace('</body>', '<p><svg:svg xmlns:svg="http://www.w3.org/2000/svg"/></p></body>')), 'cssUnsupported'))).toEqual(S('fail', 'ns'));
    expect(pick(look(p, 'fonts'))).toEqual(S('pass', 'rec'));
    const woff = edit({ ...p, files: [...p.files, { path: 'OEBPS/Fonts/x.woff', content: b64([1, 2, 3]), binary: true }] }, 'OEBPS/package.opf',
      (s) => s.replace('</manifest>', '<item id="fx" href="Fonts/x.woff" media-type="font/woff"/></manifest>'));
    expect(pick(look(woff, 'fonts'))).toEqual(S('warn', 'rec'));
  });

  it('S-BODYSTYLE (kdp-e-17, 78), S-PAGENUMS (kdp-e-18, 37), S-DUPES (kdp-e-20), S-TEXT (kdp-e-13, 38, 39), S-HEADINGS (kdp-e-40)', () => {
    const p = pkg(SALT);
    const ch = chapter(p), ch2 = chapter(p, 1);
    expect(pick(look(p, 'bodyStyle'))).toEqual(S('pass', 'block'));
    expect(pick(look(addCss(p, 'p { font-weight: bold; }'), 'bodyStyle'))).toEqual(S('fail', 'block'));
    const allBold = { ...p, files: p.files.map((f) => (/^OEBPS\/Text\//.test(f.path) ? { ...f, content: String(f.content).replace(/<p( [^>]*)?>([\s\S]*?)<\/p>/g, '<p$1><b>$2</b></p>') } : f)) };
    expect(pick(look(allBold, 'bodyStyle'))).toEqual(S('fail', 'block'));
    expect(pick(look(p, 'pageNums'))).toEqual(S('pass', 'block'));
    expect(pick(look(edit(p, ch, (s) => s.replace('</body>', '<p>Page 12</p></body>')), 'pageNums'))).toEqual(S('fail', 'block'));
    // a paragraph that is only a number may be a section number: a warning, not a block
    expect(pick(look(edit(p, ch, (s) => s.replace('</body>', '<p>12</p></body>')), 'pageNums'))).toEqual(S('warn', 'warn'));
    expect(pick(look(p, 'dupes'))).toEqual(S('pass', 'block'));
    const paras = (s: string) => (s.match(/<p( [^>]*)?>[\s\S]*?<\/p>/g) || []).filter((x) => !/^<p class="(chapter-|endnote)/.test(x)).join('\n');
    const src = String(p.files.find((f) => f.path === ch)!.content);
    const copyInto = (q: Pkg, title?: string) => edit(q, ch2, (s) => (title ? s.replace(/<h1 class="chapter-title[^"]*">[\s\S]*?<\/h1>/, '<h1 class="chapter-title">' + title + '</h1>') : s).replace(/<\/header>[\s\S]*<\/body>/, '</header>' + paras(src) + '</body>'));
    expect(pick(look(copyInto(p), 'dupes'))).toEqual(S('fail', 'block'));
    const sameTitle = (/<h1 class="chapter-title[^"]*">([\s\S]*?)<\/h1>/.exec(src) || [])[1]!;
    expect(pick(look(copyInto(p, sameTitle), 'dupes'))).toEqual(S('warn', 'warn'));
    expect(pick(look(p, 'stray'))).toEqual(S('pass', 'rec'));
    expect(pick(look(edit(p, ch, (s) => s.replace('</body>', '<p>soft­hyphen</p></body>')), 'stray'))).toEqual(S('warn', 'rec'));
    expect(pick(look(edit(p, ch, (s) => s.replace('</body>', '<p>&lt;p&gt;tag as text</p></body>')), 'stray'))).toEqual(S('warn', 'rec'));
    expect(pick(look(p, 'blankLines'))).toEqual(S('pass', 'rec'));
    expect(pick(look(edit(p, ch, (s) => s.replace('</body>', '<p> </p><p></p><p>After.</p></body>')), 'blankLines'))).toEqual(S('warn', 'rec'));
    expect(pick(look(p, 'tabs'))).toEqual(S('pass', 'ns'));
    expect(pick(look(edit(p, ch, (s) => s.replace('</body>', '<p>\tIndented with a tab.</p></body>')), 'tabs'))).toEqual(S('fail', 'ns'));
    expect(pick(look(p, 'headings'))).toEqual(S('pass', 'rec'));
    expect(pick(look(edit(p, ch, (s) => s.replace(/<h1 class="chapter-title[^"]*">[\s\S]*?<\/h1>/, '<p class="chapter-title">No heading</p>')), 'headings'))).toEqual(S('warn', 'rec'));
  });

  it('S-LINKS (kdp-e-30, 31, 33), S-STORELINKS (kdp-e-34), links and references (kdp-e-15, 95)', () => {
    const p = pkg(SALT);
    const ch = chapter(p);
    expect(pick(look(p, 'noteLinks'))).toEqual(S('pass', 'ns'));
    expect(pick(look(edit(p, ch, (s) => s.replace('<a class="note-back" href="#s2-fnref1"', '<a class="note-back" href="#nowhere"')), 'noteLinks'))).toEqual(S('fail', 'ns'));
    expect(pick(look(p, 'twoWay'))).toEqual(S('pass', 'rec'));
    expect(pick(look(edit(p, ch, (s) => s.replace('</body>', '<p><a id="ga" href="#gb">to b</a> <a id="gb" href="#ga">to a</a></p></body>')), 'twoWay'))).toEqual(S('warn', 'rec'));
    expect(pick(look(p, 'linkText'))).toEqual(S('pass', 'rec'));
    expect(pick(look(edit(p, ch, (s) => s.replace('</body>', '<p><a href="https://example.org/">Click here</a></p></body>')), 'linkText'))).toEqual(S('warn', 'rec'));
    expect(pick(look(p, 'storeLinks'))).toEqual(S('pass', 'block'));
    expect(pick(look(edit(p, ch, (s) => s.replace('</body>', '<p><a href="https://www.kobo.com/ebook/salt-road">Kobo</a></p></body>')), 'storeLinks'))).toEqual(S('fail', 'block'));
    expect(pick(look(edit(p, ch, (s) => s.replace('</body>', '<p><a href="https://www.amazon.com/dp/B000">Amazon</a> <a href="https://play.google.com/store/apps/details?id=x">an app</a></p></body>')), 'storeLinks'))).toEqual(S('pass', 'block'));
    expect(pick(look(p, 'refs'))).toEqual(S('pass', 'ns'));
    expect(pick(look(edit(p, ch, (s) => s.replace('</body>', '<p><a href="Chapter_99.xhtml">gone</a></p></body>')), 'refs'))).toEqual(S('fail', 'ns'));
  });

  it("M-FILEMATCH (kdp-e-21, 22) against the book's details; E-A11Y (kdp-e-25)", () => {
    const p = pkg(SALT);
    const m = p.ctx.meta as Rec;
    expect(pick(look(p, 'fileMatch'))).toEqual(S('pass', 'ns'));
    expect(pick(look(p, 'fileMatch', { meta: { ...m, title: 'Another Title' } }))).toEqual(S('fail', 'ns'));
    expect(pick(look(p, 'fileMatch', { meta: { ...m, subtitle: 'A subtitle the title page lacks' } }))).toEqual(S('fail', 'ns'));
    const a11y = look(p, 'a11y');
    expect(a11y.sev).toBe('warn');
    expect(pick(look(edit(p, chapter(p), (s) => s.replace('</body>', '<p><img src="../Images/' + p.files.find((f) => /^OEBPS\/Images\//.test(f.path))!.path.replace(/^.*\//, '') + '"/></p></body>')), 'a11y'))).toEqual(S('warn', 'warn'));
  });
});

describe("the KDP eBook verdict follows V's rulings (SPEC.md §8)", () => {
  /** Salt Road with real-sized pictures and a cover: nothing that fails a must. */
  const clean = () => pictures(pkg(SALT), jpeg(1600, 2400));
  const CTX = { cover: COVER };

  it('a clean package reads "Check in Kindle Previewer" until the tick; the tick makes it Ready, for that package only', () => {
    const p = clean();
    const a = audit(p, CTX);
    expect(a.rows.filter((r) => r.decides !== false && (r.status === 'fail' || r.status === 'nc') && (r.sev === 'block' || r.sev === 'ns')).map((r) => r.id)).toEqual([]);
    expect(a.verdict).toBe('checkKp');
    expect(a.kp!.status).toBe('nc');
    expect(a.kp!.action!.kind).toBe('attestKp');
    exportRun((cc) => cc.api.storeAct(a.kp!.action));
    try {
      const after = audit(p, CTX);
      expect(after.kp!.status).toBe('pass');
      expect(after.verdict).toBe('ready');
      expect(exportRun((cc) => cc.api.ebookVerdictText(after))).toBe(t('store.ebk.v.ready', { store: 'Amazon KDP' }));
      // the book changes: the tick was for the old file
      const changed = edit(p, chapter(p), (s) => s.replace('</body>', '<p>One more line.</p></body>'));
      const stale = audit(changed, CTX);
      expect(stale.kp!.status).toBe('nc');
      expect(stale.kp!.evidence).toBe(t('store.ebk.f.kpStale', { file: String(p.ctx.file) }));
      expect(stale.verdict).toBe('checkKp');
    } finally {
      exportRun((cc) => {
        cc.api.storeUi.kpAttest = {};
      });
    }
  });

  it('a failed must the store states no severity for blocks Ready: the verdict reads "Check before upload", with the cited rule', () => {
    const p = clean();
    const nested = edit(p, chapter(p), (s) => s.replace('</body>', '<p>outer <p>inner</p></p></body>'));
    exportRun((cc) => {
      cc.api.storeUi.kpAttest = { kdp: cc.api.ebookSig(nested.files) };
    });
    try {
      const a = audit(nested, CTX);
      expect(a.kp!.status).toBe('pass');
      expect(a.verdict).toBe('checkBefore');
      const r = line(a, 'nestedP');
      expect([r.status, r.sev, r.rules[0]!.id]).toEqual(['fail', 'ns', 'kdp-e-94']);
      // and a must Beuk could not check does the same (no cover: KDP's cover minimum cannot be checked)
      const noCover = audit(p, { cover: null });
      expect(line(noCover, 'coverPx').status).toBe('nc');
      expect(noCover.verdict).toBe('checkBefore');
    } finally {
      exportRun((cc) => {
        cc.api.storeUi.kpAttest = {};
      });
    }
  });

  it('a failed "will block" line is Not ready; warnings and recommendations never decide', () => {
    const p = clean();
    const a = audit(edit(p, chapter(p), (s) => s.replace('</body>', '<p><a href="https://books.apple.com/book/id1">Apple Books</a></p></body>')), CTX);
    expect(line(a, 'storeLinks').status).toBe('fail');
    expect(a.verdict).toBe('notReady');
    // the real rows, every must passing and every warning and recommendation line not passing: still Ready once ticked
    const soft = a.rows.map((r) => ({ ...r, status: r.sev === 'rec' || r.sev === 'warn' ? (r.sev === 'rec' ? 'nc' : 'warn') : 'pass' }) as EbookRow);
    expect(soft.some((r) => r.status !== 'pass')).toBe(true);
    expect(exportRun((cc) => cc.api.ebookVerdict(soft, true).verdict)).toBe('ready');
  });

  it('a CONFIRM rule never hard-fails: each one is a warning at worst and never decides the verdict', () => {
    const p = clean();
    const worst = edit(pictures(p, jpeg(800, 1200, 4)), 'OEBPS/package.opf', (s) => s);
    const a = audit(worst, { cover: { data: jpeg(1600, 2560, 3, 5_200_000), mediaType: 'image/jpeg', ext: 'jpg' } });
    const confirm = (c.api.EBOOK_RULES.kdp!.lines as Rec[]).filter((L) => L.cap === 'confirm').map((L) => L.id as string);
    expect(confirm.sort()).toEqual(['coverBytes', 'coverPage', 'picColour', 'picFull']);
    // there is no other cap: every line's cap is CONFIRM or none
    expect((c.api.EBOOK_RULES.kdp!.lines as Rec[]).filter((L) => L.cap && L.cap !== 'confirm').map((L) => L.id)).toEqual([]);
    for (const id of confirm) {
      const r = line(a, id);
      expect(r.status, id).not.toBe('fail');
      expect(r.decides, id).toBe(false);
    }
    expect(['coverBytes', 'picColour', 'picFull'].map((id) => line(a, id).status)).toEqual(['warn', 'warn', 'warn']);
    expect(line(a, 'coverBytes').note).toBe(t('store.ebk.note.confirm'));
  });

  it('no silent caps: on real books, every "will block" or "not stated" line that does not decide is CONFIRM or a WARNING (V’s ruling), and says why when it is not a pass', () => {
    for (const a of [audit(clean(), CTX), audit(pkg(LANTERN)), audit(pkgAt(LANTERN, 'generic')), audit(pkg(SALT), { cover: null })]) {
      for (const r of a.rows) {
        if (r.sev !== 'block' && r.sev !== 'ns') continue;
        expect(r.decides, r.id).toBe(!(r.confirm || r.warning));
        if ((r.confirm || r.warning) && r.status !== 'pass' && r.status !== 'na') expect(r.note, r.id).toMatch(/\S/);
      }
    }
  });
});

describe('the eBook report in the store dialog', () => {
  it('the Print / eBook switch draws the KDP card: its verdict, the lines to look at with their severity word and source links, the Kindle Previewer tick and the "Before you upload" lines', () => {
    onDesk(book(SALT));
    const box = document.createElement('div');
    box.id = 'storeReport';
    document.body.appendChild(box);
    try {
      exportRun((cc) => {
        cc.api.storeUi.mode = 'ebook';
        cc.api.storeUi.kpAttest = {};
        cc.api.renderStoreReport();
      });
      const card = box.querySelector('[data-ebook-store="kdp"]')!;
      expect(card).not.toBeNull();
      const a = exportRun((cc) => (cc.api.storeUi.lastEbook as EbookAudit[])[0]!)!;
      expect(card.querySelector('#storeVerdictEbook-kdp')!.getAttribute('data-verdict')).toBe(a.verdict);
      expect(card.querySelector('#storeVerdictEbook-kdp b')!.textContent).toBe(t('store.ebk.v.' + a.verdict, { store: 'Amazon KDP' }));
      const kp = card.querySelector('[data-st-id="previewer"]')!;
      expect(kp.getAttribute('data-st-status')).toBe('nc');
      expect(kp.querySelector('[data-st-act]')!.textContent).toBe(t('store.ebk.kpAttest'));
      // every line shown carries its severity word and a link to its source
      for (const li of Array.from(card.querySelectorAll('.st-row[data-st-id]'))) {
        expect(li.querySelector('.st-sev')!.textContent, li.getAttribute('data-st-id')!).toBe(t('store.ebk.sev.' + li.getAttribute('data-st-sev')));
        const src = li.querySelector('a.st-src') as HTMLAnchorElement;
        expect(src.href, li.getAttribute('data-st-id')!).toMatch(/^https:\/\//);
        expect(src.getAttribute('rel')).toBe('noopener noreferrer');
        expect(li.querySelector('q')!.getAttribute('lang')).toBe('en');
      }
      expect(card.querySelectorAll('[data-st-tell]').length).toBe((c.api.EBOOK_RULES.kdp!.tell as unknown[]).length);
      // the tick, from the card's own button
      exportRun(() => (kp.querySelector('[data-st-act]') as HTMLButtonElement).click());
      // the tick redraws from the package on screen: the same rows, not a new build
      expect(exportRun((cc) => (cc.api.storeUi.lastEbook as EbookAudit[])[0]!.rows)).toBe(a.rows);
      const kp2 = box.querySelector('[data-st-id="previewer"]')!;
      expect(kp2.getAttribute('data-st-status')).toBe('pass');
      expect(kp2.querySelector('[data-st-act]')!.textContent).toBe(t('store.ebk.kpUndo'));
      exportRun(() => (kp2.querySelector('[data-st-act]') as HTMLButtonElement).click());
      expect(box.querySelector('[data-st-id="previewer"]')!.getAttribute('data-st-status')).toBe('nc');
    } finally {
      exportRun((cc) => {
        cc.api.storeUi.mode = 'print';
        cc.api.storeUi.kpAttest = {};
      });
      box.remove();
    }
  });
});
