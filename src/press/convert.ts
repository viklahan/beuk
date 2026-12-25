import { createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import {
  filtersOf, isDict, Name, PdfFile, PdfString, PdfWriter, PressUnsupported, Ref, Stream, type Dict, type Obj,
} from './pdf.js';
import { convertContent, type Ink, type Resources, type Space, type XObjectUse } from './content.js';
import { PressProfile, RgbToPress, rgbSourceFromProfile } from './icc.js';
import { convertImage, type ImageSpace } from './image.js';
import { functionToCmyk, shadingGeometry } from './shading.js';

/**
 * The renderer's PDF → a PDF/X-1a:2001 file, without Ghostscript.
 *
 * Every page is rebuilt from what it uses and nothing else: its content
 * with the colours rewritten (content.ts), its pictures (image.ts), its
 * gradients (shading.ts), its fonts as embedded, its boxes. What belongs
 * to a screen (links, structure, destinations, metadata) is left behind.
 *
 * A page with anything on it that this code does not know how to convert
 * is refused with the reason; the caller has Ghostscript convert those
 * pages and hands them back through takePages(), so one box shadow does
 * not cost an 800-page book its speed, and never goes out wrong.
 *
 * ISO 15930-1:2001 is not a free document. What is applied here is what
 * Beuk's Ghostscript recipe produces and docs/ENGINEERING.md lists: PDF
 * 1.3, DeviceCMYK / DeviceGray only, embedded fonts, no transparency, no
 * annotations, Media/Bleed/TrimBox, one GTS_PDFX output intent with its
 * profile, the version, conformance, Trapped, title and date keys, an ID.
 */

export interface PageResult {
  /** Why this code did not convert the page; null when it did. */
  reason: string | null;
  /** Highest total ink any colour on the page asks for, in percent; null
   *  when it is not known (always for a page that was not converted). */
  ink: Ink;
}

export interface OutputIntent {
  outputConditionIdentifier: string;
  registryName: string;
  info: string;
}

interface Converted<T> {
  ref: Ref;
  value: T;
}

interface FormUse {
  ink: Ink;
  usesFill: boolean;
  usesStroke: boolean;
}

const N = (v: string): Name => Name.of(v);
const worst = (a: Ink, b: Ink): Ink => (a === null || b === null ? null : Math.max(a, b));

/** Graphics state keys PDF 1.3 has and the press takes as they are. */
const STATE_KEEP = new Set(['LW', 'LC', 'LJ', 'ML', 'D', 'FL', 'SM', 'SA']);

/** Font descriptor keys of PDF 1.3 (§7.? of that edition); the later
 *  screen hints (FontFamily, FontWeight, FontStretch, Lang) stay behind. */
const DESCRIPTOR = ['Type', 'FontName', 'Flags', 'FontBBox', 'ItalicAngle', 'Ascent', 'Descent', 'Leading', 'CapHeight', 'XHeight', 'StemV', 'StemH', 'AvgWidth', 'MaxWidth', 'MissingWidth', 'CharSet', 'CIDSet', 'Style'];

const PAGE_KNOWN = new Set(
  ('Type Parent Resources MediaBox CropBox BleedBox TrimBox ArtBox Contents Rotate Group Annots Metadata PieceInfo StructParents Tabs ' +
    'LastModified ID Thumb B Dur Trans AA UserUnit').split(' '),
);
const FORM_KNOWN = new Set('Type Subtype FormType BBox Matrix Resources Group Length Filter DecodeParms Name Metadata PieceInfo LastModified StructParent StructParents'.split(' '));
const TILING_KNOWN = new Set('Type PatternType PaintType TilingType BBox XStep YStep Matrix Resources Length Filter DecodeParms'.split(' '));

export class PressConverter {
  private readonly file: PdfFile;
  private readonly pages: Dict[];
  private readonly out = new PdfWriter();
  private readonly profile: PressProfile;
  private readonly srgb: RgbToPress;
  private readonly rgbSpace: Space;
  /** Converted resources by source object number, errors included: a
   *  picture on every page is converted, or refused, once. */
  private readonly done = new Map<string, Converted<unknown> | PressUnsupported>();
  private readonly profiles = new Map<Stream, RgbToPress>();
  /** The same by what a picture holds: the renderer stamps a painting used
   *  twice as two objects, and it is converted and stored once. */
  private readonly pictures = new Map<string, Converted<XObjectUse> | PressUnsupported>();
  private readonly nested = new Set<string>();
  private readonly result: (Dict | null)[];

  constructor(pdf: Buffer, profileBytes: Buffer) {
    this.file = new PdfFile(pdf);
    this.pages = this.file.pages();
    if (!this.pages.length) throw new PressUnsupported('the PDF has no pages');
    this.result = this.pages.map(() => null);
    this.profile = new PressProfile(profileBytes);
    this.srgb = new RgbToPress(this.profile);
    this.rgbSpace = { kind: 'rgb', convert: (r, g, b) => this.srgb.convert(r, g, b) };
  }

  get pageCount(): number {
    return this.pages.length;
  }

  /** Convert page `i` (from 0). */
  convertPage(i: number): PageResult {
    try {
      const { page, ink } = this.page(this.pages[i]);
      this.result[i] = page;
      return { reason: null, ink };
    } catch (err) {
      if (!(err instanceof PressUnsupported)) throw err;
      return { reason: err.message, ink: null };
    }
  }

  /** Pages another converter made (one PDF/X file whose pages are, in
   *  order, the pages `at` of this book), carried over as they are. */
  takePages(pdf: Buffer, at: number[]): void {
    const from = new PdfFile(pdf);
    const pages = from.pages();
    if (pages.length !== at.length) throw new PressUnsupported(`the pages converted elsewhere are ${pages.length}, not the ${at.length} asked for`);
    const copy = this.copier(from);
    at.forEach((i, k) => {
      const src = pages[k];
      const page: Dict = new Map([['Type', N('Page')]] as [string, Obj][]);
      this.boxes(this.pages[i], page);
      // Its content is placed by its own page box: another box or rotation
      // than this book's page has would put everything somewhere else.
      const theirs = this.numbersOf(from, src.get('MediaBox'));
      const ours = page.get('MediaBox') as number[];
      if (theirs.length !== 4 || theirs.some((v, n) => Math.abs(v - ours[n]) > 0.5) || (from.get(src.get('Rotate')) ?? 0) !== (page.get('Rotate') ?? 0)) {
        throw new PressUnsupported(`page ${i + 1} came back from the other converter with another page box`);
      }
      page.set('Resources', copy(src.get('Resources') ?? new Map()));
      if (src.has('Contents')) page.set('Contents', copy(src.get('Contents')!));
      this.result[i] = page;
    });
  }

  /** The finished file. Every page must have been converted or taken. */
  finish(intent: OutputIntent, now: Date): Buffer {
    const missing = this.result.findIndex((p) => p === null);
    if (missing !== -1) throw new Error(`press: page ${missing + 1} was never converted`);
    const w = this.out;
    // A two-level tree: no array comes near PDF 1.3's limit of 8191.
    const root = w.reserve();
    const kids: Ref[] = [];
    for (let i = 0; i < this.result.length; i += 100) {
      const node = w.reserve();
      const leaves = this.result.slice(i, i + 100).map((p) => {
        p!.set('Parent', node);
        return w.add(p!);
      });
      w.put(node, new Map<string, Obj>([['Type', N('Pages')], ['Parent', root], ['Count', leaves.length], ['Kids', leaves]]));
      kids.push(node);
    }
    w.put(root, new Map<string, Obj>([['Type', N('Pages')], ['Count', this.result.length], ['Kids', kids]]));

    const text = (s: string): PdfString => new PdfString(Buffer.from(s, 'latin1'));
    const icc = w.add(new Stream(new Map<string, Obj>([['N', 4], ['Alternate', N('DeviceCMYK')], ['Filter', N('FlateDecode')]]), deflateSync(this.profile.bytes)));
    const output = w.add(
      new Map<string, Obj>([
        ['Type', N('OutputIntent')],
        ['S', N('GTS_PDFX')],
        ['OutputConditionIdentifier', text(intent.outputConditionIdentifier)],
        ['RegistryName', text(intent.registryName)],
        ['Info', text(intent.info)],
        ['DestOutputProfile', icc],
      ]),
    );
    const catalog = w.add(new Map<string, Obj>([['Type', N('Catalog')], ['Pages', root], ['OutputIntents', [output]]]));

    const was = this.file.dict(this.file.trailer.get('Info'));
    const kept = (k: string): PdfString | null => {
      const v = this.file.get(was?.get(k));
      return v instanceof PdfString && v.bytes.length ? v : null;
    };
    const stamp = text(`D:${now.toISOString().slice(0, 19).replace(/[-:T]/g, '')}+00'00'`);
    const info: Dict = new Map<string, Obj>([
      ['Title', kept('Title') ?? text('Untitled')],
      ['Creator', text('Beuk')],
      ['Producer', text('Beuk press writer')],
      ['CreationDate', kept('CreationDate') ?? stamp],
      ['ModDate', stamp],
      // tools/PDFX_def.ps says why both keys: version names PDF/X-1, only
      // the conformance key makes it X-1a.
      ['GTS_PDFXVersion', text('PDF/X-1:2001')],
      ['GTS_PDFXConformance', text('PDF/X-1a:2001')],
      ['Trapped', N('False')],
    ]);
    const author = kept('Author');
    if (author) info.set('Author', author);
    return w.finish(new Map<string, Obj>([['Root', catalog], ['Info', w.add(info)]]));
  }

  /* ------------------------------ pages ------------------------------ */

  private numbersOf(file: PdfFile, o: Obj | undefined): number[] {
    const a = file.get(o);
    return Array.isArray(a) ? a.map((x) => file.get(x)).filter((x): x is number => typeof x === 'number') : [];
  }

  private numbers(o: Obj | undefined, count: number, what: string): number[] {
    const a = this.file.get(o);
    const n = Array.isArray(a) ? a.map((x) => this.file.get(x)) : [];
    if (n.length !== count || n.some((x) => typeof x !== 'number')) throw new PressUnsupported(`its ${what} is damaged`);
    return n as number[];
  }

  /** MediaBox ⊇ BleedBox ⊇ TrimBox, each stated. Without its own, the
   *  trim is the whole page: the renderer stamps boxes only for bleed. */
  private boxes(src: Dict, page: Dict): void {
    const box = (k: string): number[] | null => {
      if (!src.has(k) || this.file.get(src.get(k)) === null) return null;
      const [a, b, c, d] = this.numbers(src.get(k), 4, k);
      return [Math.min(a, c), Math.min(b, d), Math.max(a, c), Math.max(b, d)];
    };
    const inside = (a: number[], b: number[]): boolean => a[0] >= b[0] - 0.01 && a[1] >= b[1] - 0.01 && a[2] <= b[2] + 0.01 && a[3] <= b[3] + 0.01;
    const media = box('MediaBox');
    if (!media || media[2] - media[0] < 3 || media[3] - media[1] < 3) throw new PressUnsupported('it has no page size');
    const crop = box('CropBox');
    if (crop && !(inside(crop, media) && inside(media, crop))) throw new PressUnsupported('it is cropped to less than its page');
    const bleed = box('BleedBox');
    const trim = box('TrimBox') ?? bleed ?? media;
    if (!inside(trim, bleed ?? media) || !inside(bleed ?? trim, media)) throw new PressUnsupported('its trim lies outside its bleed or its page');
    page.set('MediaBox', media);
    page.set('BleedBox', bleed ?? media);
    page.set('TrimBox', trim);
    const rotate = this.file.get(src.get('Rotate'));
    if (typeof rotate === 'number' && rotate % 360 !== 0) page.set('Rotate', rotate);
  }

  private page(src: Dict): { page: Dict; ink: Ink } {
    const { file } = this;
    for (const k of src.keys()) if (!PAGE_KNOWN.has(k)) throw new PressUnsupported(`it carries /${k}, which is not converted`);
    const unit = file.get(src.get('UserUnit'));
    if (unit !== null && unit !== 1) throw new PressUnsupported('it is measured in units of its own');
    const page: Dict = new Map([['Type', N('Page')]] as [string, Obj][]);
    this.boxes(src, page);
    const contents = file.get(src.get('Contents'));
    const streams = (Array.isArray(contents) ? contents.map((c) => file.get(c)) : contents === null ? [] : [contents]).map((s) => {
      if (!(s instanceof Stream)) throw new PressUnsupported('a part of its content is missing');
      return file.decode(s);
    });
    // §7.8.2: the parts read as one stream, with white-space between them.
    const whole = streams.length === 1 ? streams[0] : Buffer.concat(streams.flatMap((s) => [s, Buffer.from('\n')]));
    const res = new ResourceSet(this, this.file.dict(src.get('Resources')) ?? new Map(), 0);
    const got = convertContent(whole, res, this.rgbSpace, { inherits: false });
    page.set('Resources', res.output());
    page.set('Contents', this.out.add(flate(new Map(), got.content)));
    return { page, ink: got.ink };
  }

  /* ------------------------------ resources ------------------------------ */

  /** `make` once per source object, whichever pages refer to it. */
  once<T>(kind: string, o: Obj | undefined, make: () => { object: Obj; value: T }): Converted<T> {
    const key = o instanceof Ref ? `${kind} ${o.num}` : null;
    const hit = key ? this.done.get(key) : undefined;
    if (hit instanceof PressUnsupported) throw hit;
    if (hit) return hit as Converted<T>;
    if (key) {
      if (this.nested.has(key)) throw new PressUnsupported('a drawing on it contains itself');
      this.nested.add(key);
    }
    try {
      const { object, value } = make();
      const made = { ref: this.out.add(object), value };
      if (key) this.done.set(key, made);
      return made;
    } catch (err) {
      if (key && err instanceof PressUnsupported) this.done.set(key, err);
      throw err;
    } finally {
      if (key) this.nested.delete(key);
    }
  }

  /** RGB through an embedded profile (Chromium tags its pictures sRGB). */
  private pressFor(profile: Stream): RgbToPress {
    let t = this.profiles.get(profile);
    if (!t) {
      t = new RgbToPress(this.profile, rgbSourceFromProfile(this.file.decode(profile)));
      this.profiles.set(profile, t);
    }
    return t;
  }

  /** A colour space, reduced to grey, CMYK, or RGB with its way to CMYK. */
  private device(o: Obj | undefined): { kind: 'gray' } | { kind: 'cmyk' } | { kind: 'rgb'; press: RgbToPress } | null {
    const v = this.file.get(o);
    if (v instanceof Name) {
      if (v.v === 'DeviceGray') return { kind: 'gray' };
      if (v.v === 'DeviceCMYK') return { kind: 'cmyk' };
      if (v.v === 'DeviceRGB') return { kind: 'rgb', press: this.srgb };
      return null;
    }
    if (!Array.isArray(v)) return null;
    const family = this.file.get(v[0]);
    if (!(family instanceof Name) || family.v !== 'ICCBased') return null;
    const s = this.file.get(v[1]);
    if (!(s instanceof Stream) || this.file.get(s.dict.get('N')) !== 3) return null;
    return { kind: 'rgb', press: this.pressFor(s) };
  }

  private spaceName(o: Obj | undefined): string {
    const v = this.file.get(o);
    const f = Array.isArray(v) ? this.file.get(v[0]) : v;
    return f instanceof Name ? f.v : 'unnamed';
  }

  space(o: Obj | undefined): Space {
    const d = this.device(o);
    if (d?.kind === 'rgb') return { kind: 'rgb', convert: (r, g, b) => d.press.convert(r, g, b) };
    if (d) return d;
    const v = this.file.get(o);
    if (v instanceof Name && v.v === 'Pattern') return { kind: 'pattern' };
    if (Array.isArray(v) && v.length === 1 && this.spaceName(o) === 'Pattern') return { kind: 'pattern' };
    throw new PressUnsupported(`it uses a colour space that is not converted (${this.spaceName(o)})`);
  }

  private imageSpace(o: Obj | undefined): ImageSpace {
    const d = this.device(o);
    if (d) return d;
    const v = this.file.get(o);
    if (Array.isArray(v) && this.spaceName(o) === 'Indexed') {
      const base = this.device(v[1]);
      const hi = this.file.get(v[2]);
      const table = this.file.get(v[3]);
      const bytes = table instanceof PdfString ? table.bytes : table instanceof Stream ? this.file.decode(table) : null;
      const n = base ? { gray: 1, rgb: 3, cmyk: 4 }[base.kind] : 0;
      if (!base || typeof hi !== 'number' || !bytes || bytes.length < (hi + 1) * n) throw new PressUnsupported('a picture on it has a palette that is not converted');
      let colours = bytes.subarray(0, (hi + 1) * n);
      if (base.kind === 'rgb') {
        const to = Buffer.alloc((hi + 1) * 4);
        for (let i = 0; i <= hi; i += 1) base.press.convert(colours[i * 3] / 255, colours[i * 3 + 1] / 255, colours[i * 3 + 2] / 255).forEach((c, k) => { to[i * 4 + k] = Math.round(c * 255); });
        colours = to;
      }
      let ink = 100;
      if (base.kind !== 'gray') {
        ink = 0;
        for (let i = 0; i < colours.length; i += 4) ink = Math.max(ink, ((colours[i] + colours[i + 1] + colours[i + 2] + colours[i + 3]) / 255) * 100);
      }
      return { kind: 'indexed', space: [N('Indexed'), N(base.kind === 'gray' ? 'DeviceGray' : 'DeviceCMYK'), hi, new PdfString(Buffer.from(colours))], ink };
    }
    throw new PressUnsupported(`a picture on it is in a colour space that is not converted (${this.spaceName(o)})`);
  }

  image(s: Stream): { object: Obj; value: XObjectUse } {
    const got = convertImage(s, { file: this.file, space: (o) => this.imageSpace(o), store: (o) => this.out.add(o) });
    return { object: got.stream, value: got.use };
  }

  /** What an object holds, streams by their hash, references followed. */
  private fingerprint(o: Obj, depth = 0): string {
    const v = this.file.get(o);
    if (depth > 8) throw new PressUnsupported('a picture on it refers to itself');
    if (Array.isArray(v)) return `[${v.map((x) => this.fingerprint(x, depth + 1)).join(' ')}]`;
    const dict = v instanceof Stream ? v.dict : isDict(v) ? v : null;
    if (dict) {
      const keys = [...dict.keys()].filter((k) => k !== 'Length').sort();
      const held = `<<${keys.map((k) => `/${k} ${this.fingerprint(dict.get(k)!, depth + 1)}`).join(' ')}>>`;
      return v instanceof Stream ? `${held}${createHash('sha256').update(v.raw).digest('hex')}` : held;
    }
    if (v instanceof Name) return `/${v.v}`;
    if (v instanceof PdfString) return `(${v.bytes.toString('hex')})`;
    return String(v);
  }

  private picture(s: Stream): Converted<XObjectUse> {
    const key = this.fingerprint(s);
    let made = this.pictures.get(key);
    if (!made) {
      try {
        const got = this.image(s);
        made = { ref: this.out.add(got.object), value: got.value };
      } catch (err) {
        if (!(err instanceof PressUnsupported)) throw err;
        made = err;
      }
      this.pictures.set(key, made);
    }
    if (made instanceof PressUnsupported) throw made;
    return made;
  }

  xobject(o: Obj | undefined, depth: number): Converted<XObjectUse> {
    const picture = this.file.get(o);
    const what = picture instanceof Stream ? this.file.get(picture.dict.get('Subtype')) : null;
    if (picture instanceof Stream && what instanceof Name && what.v === 'Image') {
      const key = o instanceof Ref ? `x ${o.num}` : null;
      const hit = key ? this.done.get(key) : undefined;
      if (hit instanceof PressUnsupported) throw hit;
      if (hit) return hit as Converted<XObjectUse>;
      try {
        const made = this.picture(picture);
        if (key) this.done.set(key, made);
        return made;
      } catch (err) {
        if (key && err instanceof PressUnsupported) this.done.set(key, err);
        throw err;
      }
    }
    return this.once('x', o, () => {
      const s = picture;
      const sub = what;
      if (!(s instanceof Stream) || !(sub instanceof Name) || sub.v !== 'Form') throw new PressUnsupported('it draws an object that is neither a picture nor a drawing');
      const d = s.dict;
      for (const k of d.keys()) if (!FORM_KNOWN.has(k)) throw new PressUnsupported(`a drawing on it carries /${k}, which is not converted`);
      // A transparency group of opaque parts looks the same without the
      // group (§11.4.1), and a part that is not opaque stops the page.
      const out: Dict = new Map<string, Obj>([['Type', N('XObject')], ['Subtype', N('Form')], ['FormType', 1], ['BBox', this.numbers(d.get('BBox'), 4, 'drawing')]]);
      if (d.has('Matrix')) out.set('Matrix', this.numbers(d.get('Matrix'), 6, 'drawing'));
      const got = this.content(s, depth);
      out.set('Resources', got.resources);
      return { object: flate(out, got.content), value: { kind: 'form' as const, ink: got.ink, usesFill: got.usesFill, usesStroke: got.usesStroke } };
    });
  }

  /** The content of a form or a pattern, with its resources. One without
   *  resources of its own reads its page's (§7.8.3, obsolete); the same
   *  form could then mean two things, so here it simply has none, and
   *  naming one stops the page. */
  private content(s: Stream, depth: number): FormUse & { content: Buffer; resources: Dict } {
    if (depth > 20) throw new PressUnsupported('its drawings nest more than 20 deep');
    const res = new ResourceSet(this, this.file.dict(s.dict.get('Resources')) ?? new Map(), depth + 1);
    const got = convertContent(this.file.decode(s), res, this.rgbSpace, { inherits: true });
    return { ...got, resources: res.output() };
  }

  extGState(o: Obj | undefined): Converted<{ keep: boolean }> {
    return this.once('g', o, () => {
      const d = this.file.dict(o);
      if (!d) throw new PressUnsupported('it names a graphics state that is missing');
      const out: Dict = new Map([['Type', N('ExtGState')]] as [string, Obj][]);
      for (const [k, raw] of d) {
        const v = this.file.get(raw);
        if (k === 'Type') continue;
        if (k === 'ca' || k === 'CA') {
          if (typeof v !== 'number' || v < 1) throw new PressUnsupported(`it has see-through colour (live transparency, ${typeof v === 'number' ? `${Math.round(v * 100)}% opaque` : 'unreadable'})`);
        } else if (k === 'SMask') {
          if (!(v instanceof Name) || v.v !== 'None') throw new PressUnsupported('it has a soft mask, such as a fading shadow (live transparency)');
        } else if (k === 'BM') {
          const mode = Array.isArray(v) ? this.file.get(v[0]) : v;
          if (!(mode instanceof Name) || (mode.v !== 'Normal' && mode.v !== 'Compatible')) throw new PressUnsupported(`it blends colours (live transparency, ${mode instanceof Name ? mode.v : 'unreadable'})`);
        } else if (k === 'AIS' || k === 'TK') continue; // only mean something with transparency
        else if (STATE_KEEP.has(k)) out.set(k, this.plain(v));
        else if (k === 'RI' && v instanceof Name && v.v === 'RelativeColorimetric') continue;
        else if ((k === 'OP' || k === 'op') && v === false) continue;
        else if (k === 'OPM') continue; // only means something with overprint
        else throw new PressUnsupported(`its graphics state sets /${k}, which is not converted`);
      }
      return { object: out, value: { keep: out.size > 1 } };
    });
  }

  /** A small direct object, with its references resolved. */
  private plain(v: Obj): Obj {
    if (Array.isArray(v)) return v.map((x) => this.plain(this.file.get(x)));
    if (v instanceof Stream || isDict(v)) throw new PressUnsupported('its graphics state is not converted');
    return v;
  }

  shading(o: Obj | undefined): Converted<{ ink: Ink }> {
    return this.once('s', o, () => {
      const sh = this.file.dict(o);
      if (!sh) throw new PressUnsupported('it names a gradient that is missing');
      const out = shadingGeometry(this.file, sh);
      const space = this.device(sh.get('ColorSpace'));
      if (!space) throw new PressUnsupported(`a gradient on it is in a colour space that is not converted (${this.spaceName(sh.get('ColorSpace'))})`);
      const count = { gray: 1, rgb: 3, cmyk: 4 }[space.kind];
      const { fn, maxInk } = functionToCmyk(
        this.file,
        sh.get('Function'),
        (c) => {
          if (c.length !== count) throw new PressUnsupported('a gradient on it has a damaged function');
          return space.kind === 'rgb' ? space.press.convert(c[0], c[1], c[2]) : space.kind === 'gray' ? [0, 0, 0, 1 - c[0]] : [c[0], c[1], c[2], c[3]];
        },
        (s) => this.out.add(flate(s.dict, s.raw)),
      );
      out.set('Function', fn);
      return { object: out, value: { ink: maxInk } };
    });
  }

  pattern(o: Obj | undefined, depth: number): Converted<{ ink: Ink }> {
    return this.once('p', o, () => {
      const p = this.file.get(o);
      const d = this.file.dict(o);
      if (!d) throw new PressUnsupported('it names a pattern that is missing');
      const matrix = d.has('Matrix') ? this.numbers(d.get('Matrix'), 6, 'pattern') : null;
      if (this.file.get(d.get('PatternType')) === 2) {
        if (d.has('ExtGState')) throw new PressUnsupported('a gradient on it sets a graphics state');
        const sh = this.shading(d.get('Shading'));
        const out: Dict = new Map<string, Obj>([['Type', N('Pattern')], ['PatternType', 2], ['Shading', sh.ref]]);
        if (matrix) out.set('Matrix', matrix);
        return { object: out, value: { ink: sh.value.ink } };
      }
      if (!(p instanceof Stream) || this.file.get(d.get('PaintType')) !== 1) throw new PressUnsupported('it has a pattern that is not converted (uncoloured or damaged)');
      for (const k of d.keys()) if (!TILING_KNOWN.has(k)) throw new PressUnsupported(`a pattern on it carries /${k}, which is not converted`);
      const got = this.content(p, depth);
      const out: Dict = new Map<string, Obj>([
        ['Type', N('Pattern')],
        ['PatternType', 1],
        ['PaintType', 1],
        ['TilingType', this.file.get(d.get('TilingType')) ?? 1],
        ['BBox', this.numbers(d.get('BBox'), 4, 'pattern')],
        ['XStep', this.file.get(d.get('XStep'))],
        ['YStep', this.file.get(d.get('YStep'))],
        ['Resources', got.resources],
      ]);
      if (matrix) out.set('Matrix', matrix);
      // A pattern's content starts in the state of its page (§8.7.3.1):
      // black, unless it says otherwise first.
      const ink = got.usesFill || got.usesStroke ? worst(got.ink, 100) : got.ink;
      return { object: flate(out, got.content), value: { ink } };
    });
  }

  /* ------------------------------ fonts ------------------------------ */

  font(o: Obj | undefined, depth: number): Converted<{ ink: Ink }> {
    return this.once('f', o, () => {
      const f = this.file.dict(o);
      if (!f) throw new PressUnsupported('it names a font that is missing');
      const sub = this.file.get(f.get('Subtype'));
      const kind = sub instanceof Name ? sub.v : '';
      const name = this.file.get(f.get('BaseFont'));
      const label = name instanceof Name ? name.v : 'a font';
      const out: Dict = new Map<string, Obj>([['Type', N('Font')], ['Subtype', N(kind)]]);
      const copy = this.copier(this.file);
      const take = (...keys: string[]): void => {
        for (const k of keys) if (f.has(k) && this.file.get(f.get(k)) !== null) out.set(k, copy(f.get(k)!));
      };
      if (kind === 'Type3') {
        take('FontBBox', 'FontMatrix', 'FirstChar', 'LastChar', 'Widths', 'Encoding', 'ToUnicode');
        const procs = this.file.dict(f.get('CharProcs'));
        if (!procs) throw new PressUnsupported('a font on it is damaged');
        let ink: Ink = 0;
        const res = new ResourceSet(this, this.file.dict(f.get('Resources')) ?? new Map(), depth + 1);
        const glyphs: Dict = new Map();
        for (const [g, ref] of procs) {
          const s = this.file.get(ref);
          if (!(s instanceof Stream)) throw new PressUnsupported('a font on it is damaged');
          const got = convertContent(this.file.decode(s), res, this.rgbSpace, { inherits: true, glyph: true });
          ink = worst(ink, got.ink);
          glyphs.set(g, this.out.add(flate(new Map(), got.content)));
        }
        out.set('CharProcs', glyphs);
        out.set('Resources', res.output());
        return { object: out, value: { ink } };
      }
      take('BaseFont', 'ToUnicode');
      if (kind === 'Type0') {
        const enc = this.file.get(f.get('Encoding'));
        if (enc instanceof Name && enc.v !== 'Identity-H' && enc.v !== 'Identity-V') throw new PressUnsupported(`the font ${label} uses the character map ${enc.v}`);
        take('Encoding');
        const kids = this.file.get(f.get('DescendantFonts'));
        const cid = Array.isArray(kids) && kids.length === 1 ? this.file.dict(kids[0]) : null;
        const cidKind = this.file.get(cid?.get('Subtype'));
        if (!cid || !(cidKind instanceof Name) || !/^CIDFontType[02]$/.test(cidKind.v)) throw new PressUnsupported(`the font ${label} is damaged`);
        const c: Dict = new Map([['Type', N('Font')]] as [string, Obj][]);
        for (const k of ['Subtype', 'BaseFont', 'CIDSystemInfo', 'DW', 'W', 'DW2', 'W2']) if (cid.has(k)) c.set(k, copy(cid.get(k)!));
        c.set('FontDescriptor', this.descriptor(cid, label));
        // An embedded TrueType CID font has to say how it is numbered.
        if (cidKind.v === 'CIDFontType2') c.set('CIDToGIDMap', cid.has('CIDToGIDMap') ? copy(cid.get('CIDToGIDMap')!) : N('Identity'));
        out.set('DescendantFonts', [this.out.add(c)]);
      } else if (kind === 'TrueType' || kind === 'Type1' || kind === 'MMType1') {
        take('FirstChar', 'LastChar', 'Widths', 'Encoding');
        out.set('FontDescriptor', this.descriptor(f, label));
      } else throw new PressUnsupported(`the font ${label} is of an unknown kind`);
      return { object: out, value: { ink: 0 } };
    });
  }

  private descriptor(font: Dict, label: string): Ref {
    const d = this.file.dict(font.get('FontDescriptor'));
    const copy = this.copier(this.file);
    const out: Dict = new Map();
    for (const k of DESCRIPTOR) if (d?.has(k)) out.set(k, copy(d.get(k)!));
    for (const k of ['FontFile', 'FontFile2', 'FontFile3']) {
      const s = this.file.get(d?.get(k));
      if (!(s instanceof Stream)) continue;
      const sub = this.file.get(s.dict.get('Subtype'));
      if (k === 'FontFile3' && !(sub instanceof Name && (sub.v === 'Type1C' || sub.v === 'CIDFontType0C'))) {
        throw new PressUnsupported(`the font ${label} is embedded as OpenType, which PDF 1.3 does not know`);
      }
      out.set(k, copy(d!.get(k)!));
      return this.out.add(out);
    }
    throw new PressUnsupported(`the font ${label} is not embedded`);
  }

  /** Copies objects of `from` into the output, each referred one once. */
  private copier(from: PdfFile): (o: Obj) => Obj {
    let map = this.copied.get(from);
    if (!map) this.copied.set(from, (map = new Map()));
    const seen = map;
    const copy = (o: Obj): Obj => {
      if (o instanceof Ref) {
        const hit = seen.get(o.num);
        if (hit) return hit;
        const ref = this.out.reserve();
        seen.set(o.num, ref);
        this.out.put(ref, copy(from.get(o)));
        return ref;
      }
      if (Array.isArray(o)) return o.map(copy);
      if (isDict(o)) return new Map([...o].map(([k, v]) => [k, copy(v)] as [string, Obj]));
      if (o instanceof Stream) {
        for (const f of filtersOf(o.dict, (x) => from.get(x))) if (f.name === 'LZWDecode' || f.name === 'JPXDecode' || f.name === 'JBIG2Decode') throw new PressUnsupported(`a part of it is stored with ${f.name}`);
        const d = new Map([...o.dict].filter(([k]) => k !== 'Length' && k !== 'Metadata').map(([k, v]) => [k, copy(v)] as [string, Obj]));
        return new Stream(d, o.raw);
      }
      return o;
    };
    return copy;
  }

  private readonly copied = new Map<PdfFile, Map<number, Ref>>();

  store(o: Obj): Ref {
    return this.out.add(o);
  }

  get source(): PdfFile {
    return this.file;
  }
}

const flate = (dict: Dict, data: Buffer): Stream => new Stream(new Map([...dict, ['Filter', N('FlateDecode')]]), deflateSync(data));

/** The resources one content stream uses, converted as it asks for them.
 *  Names stay as they are; what is never used is never converted. */
class ResourceSet implements Resources {
  private readonly made = new Map<string, Dict>();
  private inline = 0;

  constructor(
    private readonly to: PressConverter,
    private readonly from: Dict,
    private readonly depth: number,
  ) {
    const spaces = to.source.dict(from.get('ColorSpace'));
    for (const k of ['DefaultGray', 'DefaultRGB', 'DefaultCMYK']) if (spaces?.has(k)) throw new PressUnsupported(`it redefines what plain colours mean (/${k})`);
  }

  private entry(kind: string, name: string): Obj | undefined {
    const v = this.to.source.dict(this.from.get(kind))?.get(name);
    if (v === undefined) throw new PressUnsupported(`it uses /${name}, which is not in the file`);
    return v;
  }

  private use(kind: string, name: string, ref: Ref): void {
    let d = this.made.get(kind);
    if (!d) this.made.set(kind, (d = new Map()));
    d.set(name, ref);
  }

  space(name: string): Space {
    if (name === 'Pattern' || name === 'DeviceGray' || name === 'DeviceRGB' || name === 'DeviceCMYK') return this.to.space(Name.of(name));
    return this.to.space(this.entry('ColorSpace', name));
  }

  extGState(name: string): boolean {
    const got = this.to.extGState(this.entry('ExtGState', name));
    if (got.value.keep) this.use('ExtGState', name, got.ref);
    return got.value.keep;
  }

  xobject(name: string): XObjectUse {
    const got = this.to.xobject(this.entry('XObject', name), this.depth);
    this.use('XObject', name, got.ref);
    return got.value;
  }

  font(name: string): { ink: Ink } {
    const got = this.to.font(this.entry('Font', name), this.depth);
    this.use('Font', name, got.ref);
    return got.value;
  }

  pattern(name: string): { ink: Ink } {
    const got = this.to.pattern(this.entry('Pattern', name), this.depth);
    this.use('Pattern', name, got.ref);
    return got.value;
  }

  shading(name: string): { ink: Ink } {
    const got = this.to.shading(this.entry('Shading', name));
    this.use('Shading', name, got.ref);
    return got.value;
  }

  inlineImage(image: Stream): { name: string; use: XObjectUse } {
    const taken = this.to.source.dict(this.from.get('XObject'));
    let name: string;
    do {
      this.inline += 1;
      name = `BeukInline${this.inline}`;
    } while (taken?.has(name));
    const got = this.to.image(image);
    this.use('XObject', name, this.to.store(got.object));
    return { name, use: got.value };
  }

  output(): Dict {
    const out: Dict = new Map<string, Obj>([['ProcSet', ['PDF', 'Text', 'ImageB', 'ImageC', 'ImageI'].map((x) => Name.of(x))]]);
    for (const [k, d] of this.made) out.set(k, d);
    return out;
  }
}
