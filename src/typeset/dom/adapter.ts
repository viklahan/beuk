/* The typesetting engine inside a browser page: reads a print document as the browser lays it out, has the engine
   choose every line and page, and writes the result back as plain markup, so the browser still draws every theme.

   It runs where the document is — the renderer's Chromium (from an isolated world, the page's own scripts disabled)
   and, later, the studio's preview — and is the same code in both.

   What it reads. The document is laid out as one tall column as wide as the page's text (print styles, no pages).
   Each print section becomes a row of items: paragraphs of plain text (composed anew), text the engine does not
   compose (kept in the browser's own lines, but still divided between pages where a page ends) and blocks (figures,
   headings, tables, verses: never divided). A section holding something the engine has no rule for is left alone, and
   the report says which and why.

   What it writes. A composed paragraph keeps its element; inside it each line becomes one block, `<span class="bk-l">`,
   with that line's exact word spacing. The inline markup is split where a line ends (an <em> over two lines becomes
   two), an added hyphen is generated content, never text: every element's text stays exactly what it was, and is
   checked. In a paragraph that holds letters written from right to left a line may show its words in another order
   standing alone than inside its paragraph: there the stretches in question are wrapped in a <span> each that sets their
   direction, and what comes out is held against the undivided paragraph (setOrder, order). A page ends where an element or a line asks for `break-before: page`.

   Hostile input: the document is the user's. Its scripts never run, but the names in it can shadow DOM properties
   (`<img name="documentElement">`), in every world; so the root is read through the prototype's own getter, a <form>
   (whose fields shadow its own properties) is never entered, and the caller holds a time limit. */
import { bidiLevels, explicitMarks, lineLevels, oneWay, rightToLeft, turns } from '../bidi.js';
import { typesetOptions, type TypesetOptions } from '../config.js';
import { Hyphenators, type Hyphenator, type Patterns } from '../hyphenate.js';
import { composeSparing, type Break, type Setting } from '../lines.js';
import type { NoteRoom, PageNotes } from '../notes.js';
import { paginate, type Item, type Paged, type Variant } from '../pages.js';
import { foreignScript, joinedScript, longWordBreaks, prepare, type Run } from '../text.js';

const PX: Record<string, number> = { px: 1, in: 96, pt: 96 / 72, pc: 16, cm: 96 / 2.54, mm: 96 / 25.4, q: 96 / 101.6 };
/** The most a character may hang outside the measure, px: the page area is made this much wider on both sides, for
 *  nothing outside the page area is painted (measured), and nothing may overflow it, or Chromium shrinks the whole
 *  document to fit (measured: 11pt type printed at 10.89pt for 4px). */
const BLEED = 4;

const get = <T>(proto: object, name: string, of: unknown): T => Object.getOwnPropertyDescriptor(proto, name)!.get!.call(of) as T;
const rootOf = (): HTMLElement => get<HTMLElement>(Document.prototype, 'documentElement', document);
const all = (el: Element, sel: string): Element[] => Array.from(Element.prototype.querySelectorAll.call(el, sel)) as Element[];

/* ------------------------------ the page ------------------------------ */

export interface Geometry {
  /** The text column and the page area's height, px. */
  width: number; height: number; top: number;
  left: { start: number; end: number }; right: { start: number; end: number };
  /** The page's side margins can be narrowed for hanging punctuation. */
  hang: boolean;
  /** The named pages that come out like the ordinary one, and those that do not. */
  same: string[]; odd: string[];
}

const lengthOf = (v: string): number | null => {
  const m = /^(-?[\d.]+)(px|in|pt|pc|cm|mm|q)?$/i.exec(v.trim());
  if (!m || (!m[2] && Number(m[1]) !== 0)) return null;
  return Number(m[1]) * (m[2] ? PX[m[2].toLowerCase()] : 1);
};

/** The page as the document's own @page rules make it; a string says why it cannot be read. */
export function pageGeometry(): Geometry | string {
  type Rule = Record<string, string>;
  const base: Rule = {}, left: Rule = {}, right: Rule = {}, named = new Map<string, { base: Rule; left: Rule; right: Rule }>();
  for (const sheet of Array.from(document.styleSheets)) {
    for (const rule of Array.from(sheet.cssRules)) {
      if (!(rule instanceof CSSPageRule)) continue;
      const sel = rule.selectorText.trim().toLowerCase();
      let into = sel === '' ? base : sel === ':left' ? left : sel === ':right' ? right : null;
      const name = /^([^:\s]+)(:left|:right)?$/.exec(rule.selectorText.trim());
      if (name) {
        const own = named.get(name[1]) ?? { base: {}, left: {}, right: {} };
        named.set(name[1], own);
        into = name[2] ? (name[2] === ':left' ? own.left : own.right) : own.base;
      }
      const st = rule.style;
      for (const p of ['size', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left']) {
        const v = st.getPropertyValue(p);
        if (!v) continue;
        if (!into) return 'page-size'; // a first or a blank page of its own shape
        into[p] = v;
      }
    }
  }
  const size = (base.size ?? '').split(/\s+/).map(lengthOf);
  if (size.length !== 2 || !size[0] || !size[1]) return 'page-size';
  const side = (over: Record<string, string>) => {
    const m = (p: string) => lengthOf(over[p] ?? base[p] ?? '');
    return { top: m('margin-top'), bottom: m('margin-bottom'), start: m('margin-left'), end: m('margin-right') };
  };
  const l = side(left), r = side(right);
  if ([l.top, l.bottom, l.start, l.end, r.top, r.bottom, r.start, r.end].some((v) => v == null)) return 'page-margins';
  const width = size[0] - l.start! - l.end!, height = size[1] - l.top! - l.bottom!;
  if (Math.abs(width - (size[0] - r.start! - r.end!)) > 0.01 || l.top !== r.top || l.bottom !== r.bottom) return 'page-margins';
  if (width < 60 || height < 60) return 'page-size';
  let hang = Math.min(l.start!, l.end!, r.start!, r.end!) >= BLEED * 2;
  // a named page (the studio's chapter openings without a head) is the ordinary one where its margins come out the same;
  // the chapters on one of another shape are left alone
  const same: string[] = [], odd: string[] = [];
  for (const [name, own] of named) {
    const differs = (['left', 'right'] as const).some((k) => {
      const v = side({ ...(k === 'left' ? left : right), ...own.base, ...own[k] }), w = k === 'left' ? l : r;
      return (['top', 'bottom', 'start', 'end'] as const).some((p) => v[p] == null || Math.abs(v[p]! - w[p]!) > 0.01);
    }) || [own.base, own.left, own.right].some((x) => x.size && x.size.split(/\s+/).map(lengthOf).some((v, k) => v == null || Math.abs(v - size[k]!) > 0.01));
    (differs ? odd : same).push(name);
  }
  if (odd.length) hang = false; // (the room beside the text is taken from every page's margins alike)
  return { width, height, top: l.top!, left: { start: l.start!, end: l.end! }, right: { start: r.start!, end: r.end! }, hang, same, odd };
}

/** The rules the set document carries: the lines, the hyphen, and room beside the text for what hangs. */
export function typesetCss(g: Geometry): string {
  const px = (v: number) => Math.round(v * 1000) / 1000 + 'px';
  return [
    '.bk-l { display: block; white-space: nowrap; text-indent: 0; text-align-last: justify; hyphens: manual; -webkit-hyphens: manual; }',
    '.bk-l * { white-space: inherit; }',
    // (a <wbr> breaks even a line that may not: a hair of rounding made two of one)
    '.bk-l wbr { display: none; }',
    // letter spacing turns ligatures off, and only this keeps them (measured)
    '.bk-f { font-feature-settings: "liga" 1, "clig" 1; }',
    '.bk-l.bk-e, .bk-r .bk-l { text-align-last: auto; }',
    '.bk-h::after { content: "\\2010"; }',
    '.bk-m::after { content: "-"; }',
    '.bk-p { break-before: page !important; page-break-before: always !important; }',
    '.bk-b { display: block; height: 0; margin: 0; padding: 0; }',
    '.bk-j { text-align-last: justify; }',
    ...(g.hang ? [
      `@page :left { margin-left: ${px(g.left.start - BLEED)}; margin-right: ${px(g.left.end - BLEED)}; }`,
      `@page :right { margin-left: ${px(g.right.start - BLEED)}; margin-right: ${px(g.right.end - BLEED)}; }`,
      // (a named page's own margins go before those of every left or right page)
      ...g.same.flatMap((n) => [`@page ${n}:left { margin-left: ${px(g.left.start - BLEED)}; margin-right: ${px(g.left.end - BLEED)}; }`, `@page ${n}:right { margin-left: ${px(g.right.start - BLEED)}; margin-right: ${px(g.right.end - BLEED)}; }`]),
      `@page { @top-left { padding-left: ${BLEED}px; } @bottom-left { padding-left: ${BLEED}px; } @top-right { padding-right: ${BLEED}px; } @bottom-right { padding-right: ${BLEED}px; } }`,
      `body { padding-left: ${BLEED}px !important; padding-right: ${BLEED}px !important; }`,
    ] : []),
  ].join('\n');
}

/* ------------------------------ measuring text ------------------------------ */

interface Style { css: CSSStyleDeclaration; lang: string; key: string; upper: 0 | 1 | 2; plain: boolean; hyphenChar: string }

class Measurer {
  private styles: Style[] = [];
  private byKey = new Map<string, number>();
  private byElement = new Map<Element, number>();
  private widths: Array<Map<string, number>> = [];
  private ctx = (document.createElement('canvas') as HTMLCanvasElement).getContext('2d')!;
  private current = -1;
  private host: HTMLElement;
  private probe: HTMLElement;

  constructor(private root: HTMLElement) {
    this.host = document.createElement('div');
    this.host.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;overflow:hidden;visibility:hidden';
    this.probe = document.createElement('span');
    this.host.append(this.probe, this.ctx.canvas);
    root.append(this.host);
  }
  done(): void { this.host.remove(); }

  /** The style an element gives its text. */
  of(el: Element, css: CSSStyleDeclaration): number {
    const had = this.byElement.get(el);
    if (had !== undefined) return had;
    const f = [css.fontStyle, css.fontWeight, css.fontStretch, css.fontSize, css.fontFamily].join(' ');
    const more = [css.fontVariantCaps, css.fontKerning, css.letterSpacing, css.wordSpacing, css.textTransform].join('|');
    const rare = [css.fontFeatureSettings, css.fontVariantNumeric, css.fontVariantLigatures, css.fontVariantEastAsian, css.fontVariantPosition, css.fontVariantAlternates, css.fontVariationSettings, css.fontSizeAdjust].join('|');
    // (where the font lacks a letter the browser takes another font by the language, and a font may have other letters for it)
    const lang = el.closest('[lang]')?.getAttribute('lang') ?? '';
    const key = f + '|' + more + '|' + rare + '|' + lang;
    let id = this.byKey.get(key);
    if (id === undefined) {
      id = this.styles.length;
      const plain = [css.fontFeatureSettings, css.fontVariantNumeric, css.fontVariantLigatures, css.fontVariantEastAsian, css.fontVariantPosition ?? 'normal', css.fontVariantAlternates ?? 'normal', css.fontVariationSettings].every((v) => v === 'normal' || v === undefined)
        && (css.fontSizeAdjust === undefined || css.fontSizeAdjust === 'none') && css.fontStretch === '100%';
      const live = this.freeze(css);
      this.styles.push({ css: live, lang, key, upper: css.textTransform === 'uppercase' ? 1 : css.textTransform === 'lowercase' ? 2 : 0, plain, hyphenChar: '‐' });
      this.widths.push(new Map());
      this.byKey.set(key, id);
      this.styles[id].hyphenChar = this.hyphenOf(id);
    }
    this.byElement.set(el, id);
    return id;
  }
  private freeze(css: CSSStyleDeclaration): CSSStyleDeclaration {
    const s = document.createElement('span').style;
    for (const p of ['font-style', 'font-weight', 'font-stretch', 'font-size', 'font-family', 'font-variant-caps', 'font-kerning', 'letter-spacing', 'word-spacing', 'text-transform', 'font-feature-settings', 'font-variant-numeric', 'font-variant-ligatures', 'font-variant-east-asian', 'font-variant-position', 'font-variation-settings', 'font-size-adjust']) {
      const v = css.getPropertyValue(p);
      if (v) s.setProperty(p, v);
    }
    return s;
  }
  private byLayout(id: number, text: string, extra = ''): number {
    this.probe.style.cssText = this.styles[id].css.cssText + ';position:absolute;white-space:pre;text-indent:0;' + extra;
    this.probe.lang = this.styles[id].lang;
    this.probe.textContent = text;
    return this.probe.getBoundingClientRect().width;
  }
  /** The hyphen the browser ends a divided word with in this type: U+2010 where the font has it, else a hyphen-minus. */
  private hyphenOf(id: number): string {
    const alone = this.byLayout(id, 'i', 'width:min-content;white-space:normal;hyphens:manual;');
    const drawn = this.byLayout(id, 'i\u00adi', 'width:min-content;white-space:normal;hyphens:manual;') - alone;
    const near = (c: string) => Math.abs(this.byLayout(id, 'i' + c, '') - this.byLayout(id, 'i', '') - drawn);
    return near('‐') <= near('-') + 0.02 ? '‐' : '-';
  }
  hyphenChar(id: number): string { return this.styles[id].hyphenChar; }

  measure = (id: number, text: string): number => {
    const m = this.widths[id];
    let w = m.get(text);
    if (w !== undefined) return w;
    const st = this.styles[id];
    if (st.plain) {
      if (this.current !== id) {
        const c = this.ctx as unknown as { font: string; lang?: string; fontVariantCaps: string; letterSpacing: string; wordSpacing: string; fontKerning: string };
        // (a canvas in the page has its own element's language, where the drawing itself cannot be told one yet)
        this.ctx.canvas.lang = st.lang;
        if ('lang' in c) c.lang = st.lang || 'inherit';
        c.font = [st.css.fontStyle, st.css.fontWeight, st.css.fontSize, st.css.fontFamily].join(' ');
        c.fontKerning = st.css.fontKerning || 'auto';
        c.fontVariantCaps = st.css.fontVariantCaps || 'normal';
        c.letterSpacing = st.css.letterSpacing === 'normal' || !st.css.letterSpacing ? '0px' : st.css.letterSpacing;
        c.wordSpacing = st.css.wordSpacing || '0px';
        this.current = id;
      }
      w = this.ctx.measureText(st.upper === 1 ? text.toUpperCase() : st.upper === 2 ? text.toLowerCase() : text).width;
    } else w = this.byLayout(id, text);
    m.set(text, w);
    return w;
  };
}

/* ------------------------------ reading a section ------------------------------ */

type Kind = 'para' | 'kept' | 'box';

interface Block {
  kind: Kind;
  el: Element;
  item: Item;
  /** The elements that open with it, outermost first (itself last), and the ones that close after it, outermost first. */
  opens: Element[]; closes: Element[];
  /** Floats standing before it, which a page break must go before. */
  lead: Element | null;
  para: Para | null;
  /** kept: where each of the browser's own lines starts (null for one that starts inside a run that cannot be cut). */
  starts: Array<Place | null>;
  /** The space above it down to its own box, without the padding of what opens there. */
  margin: number;
  /** The boxes opening here whose margins meet, the same of what closes above, and what stands between with nothing in it. */
  met: Element[]; metAbove: Element[]; empty: Element[];
  /** The border and padding drawn above a page break before it, by the boxes it goes on in that wear them on every page. */
  under: number;
  /** It starts beside the drop cap of the paragraph before it. */
  beside: boolean;
  /** Its text stands on one line. */
  single?: boolean;
  /** A table's row that may not start a page. */
  joined: boolean;
  /** The height of the head rows printed again above it when it starts a page, and of all that is (a box's border and
   *  padding, where each part of a divided box wears its own). */
  thead: number; again: number;
}
interface Place { node: Node; offset: number }
interface Para {
  breaks: Break[];
  places: Place[];
  settings: Setting[];
  justify: boolean;
  flexible: boolean;
  letterBase: number; wordBase: number;
  widths: number[];
  indent: number; floatLines: number; capWidth: number;
  /** What the order of its characters follows from, when it holds letters written from right to left or runs that way
   *  itself: the text (a box counts as one character), the levels, and where in it each break stands. */
  bidi: Bidi | null;
}
interface Bidi { base: 0 | 1; text: string; levels: Uint8Array; at: number[]; boxes: WeakSet<Node>; out: WeakSet<Node> }

/** How much worse than its best a paragraph may be set to help a page come out level (a line at twice its natural
 *  space costs about 6.6e5, see lines.ts). */
const WORST_SETTING = 1.2e6;

class Unsupported extends Error {}
const num = (v: string): number => parseFloat(v) || 0;
const AVOID = /^avoid/;
const HEADING = /^H[1-6]$/i;
const FORCE = /^(page|left|right|recto|verso|always|all)$/;
const INLINE_BOX = new Set(['inline-block', 'inline-flex', 'inline-grid', 'inline-table']);

export interface SectionNotes {
  /** The note references of the section, in order, and each one's note height in px (null: cannot be placed). */
  refs: string[]; heights: Array<number | null>;
  line: number; sep: number; cap: number;
  /** The ids of the notes, to take out of the list at the section's end. */
  notes: string[];
}

export interface Request {
  options: unknown;
  /** The hyphenation patterns of the languages the document names. */
  patterns?: Patterns;
  /** The side of the spread the first section starts on; a right-hand page when it is not said. */
  side?: 'recto' | 'verso';
  sections: Array<{ id: string; start: 'recto' | 'verso' | null; skip: string | null; notes: SectionNotes | null; pages?: number }>;
}

export interface SectionResult {
  id: string;
  /** Its markup, with every long data: URL (a picture) taken out and numbered (\ue000n\ue000): the caller holds them. */
  html: string; packed: number;
  pages: number;
  /** The 0-based page it was set to start on. */
  start: number;
  /** The lines whose letters change width: [section page, the text's start from the column's edge, top, bottom from the
   *  page area's top, room, the letter spacing that stands in for it], px. */
  scaled: number[][];
  /** For each note reference, the section page it stands on, and each page's notes. */
  refPages: number[];
  notes: Array<PageNotes | null>;
}
export interface Report {
  /** Why nothing was set; null when the engine ran. */
  off: string | null;
  /** The book's language when there are no patterns for it: its words were not divided. */
  undivided?: string;
  /** The page's margins, px: a left page's left one, a right page's, the top one. */
  margins?: number[];
  css: string;
  sections: SectionResult[];
  /** Sections left as they were, and why. */
  left: Array<{ id: string; reason: string; detail?: string }>;
  /** The sections that need a blank page before them to start on their own side, as far as the engine can tell. */
  blanks: string[];
  /** The page (0-based, those blank pages counted) each section starts on, as far as the engine can tell: where it did not
   *  set a section the browser may take another number of pages. */
  starts: Record<string, number>;
  stats: Record<string, number>;
}

class Reader {
  blocks: Block[] = [];
  constructor(private section: Element, private page: Geometry, private o: TypesetOptions, private m: Measurer, private lang: (el: Element) => Hyphenator | null, private refs: Set<string>, private firsts = '') {}

  css(el: Element): CSSStyleDeclaration { return getComputedStyle(el); }

  read(): Block[] {
    this.top = this.section.getBoundingClientRect().top;
    this.container(this.section, []);
    if (!this.blocks.length) throw new Unsupported('empty');
    this.gaps();
    this.titles();
    this.openings();
    return this.blocks;
  }

  /** The chapter openings taller than a page, which must be divided. */
  private tallOpenings: Element[] = [];
  /** An opening is one piece: where it has to be divided, its number, title and subtitle stay together and only what
   *  comes after them (an ornament, the foot of the frame) goes on. It moves up its page for that if it must. */
  private openings(): void {
    for (const el of this.tallOpenings) {
      const from = this.blocks.findIndex((b) => el.contains(b.el));
      if (from < 0) continue;
      let title = -1, last = from;
      for (let i = from; i < this.blocks.length && el.contains(this.blocks[i].el); i++) {
        const b = this.blocks[i];
        if (title < 0 && HEADING.test(b.el.tagName)) title = i;
        if (title >= 0) b.item.leads = false; // (a subtitle leads nothing: it belongs to the title over it)
        if (/\p{L}|\d/u.test(b.el.textContent!)) last = i;
      }
      if (title < 0 || last === from) continue;
      const height = (i: number) => this.blocks[i].item.lineHeight * Math.max(...this.blocks[i].item.variants.map((v) => v.lines));
      const stack = (a: number) => { let h = height(a); for (let i = a + 1; i <= last; i++) h += this.blocks[i].item.before + height(i); return h; };
      const b = this.blocks[from], over = (b.item.sink ? b.item.before : b.item.head) + stack(from) - this.page.height + 0.5;
      const within = this.blocks.slice(from + 1, last + 1).reduce((h, x) => h + x.item.shrink, 0); // what the gaps inside it can take
      if (over > 0 && !(b.item.sink && over <= b.margin + within)) {
        // (a title without a subtitle, or that no page holds with it, is divided where it falls)
        if (last > title && stack(title) <= this.page.height) throw new Unsupported('opening');
        continue;
      }
      if (over > 0) b.item.shrink = Math.max(b.item.shrink, Math.min(over, b.margin));
      for (let i = from; i <= last; i++) {
        const it = this.blocks[i].item;
        if (i > from && it.breakBefore === 'auto') it.breakBefore = 'avoid';
        it.least = Math.max(...it.variants.map((v) => v.lines));
      }
    }
  }

  /** The lines that read as a title of what follows them, though they are ordinary paragraphs: "NOTE 3", a line all in
   *  capitals or small capitals, a line centred on its own, one all in bold; and the one line a framed box opens with. A
   *  short paragraph all in bold over a table, a list, a picture or a centred formula is its heading and stays with it
   *  (the book marks the captions of tables and formulas itself, "keep-next"; this is for what bears no mark). Never speech, nor
   *  the name under a letter ("Your servant, / COMTE DE WARDES"), which belongs to what stands above it. */
  private titles(): void {
    const centred = (b?: Block) => !!b && !!b.single && this.css(b.el).textAlign === 'center';
    this.blocks.forEach((b, i) => {
      const next = this.blocks[i + 1], before = this.blocks[i - 1];
      if (!next || next.item.breakBefore !== 'auto') return;
      const bold = b.el.tagName === 'P' && Math.min(...b.item.variants.map((v) => v.lines)) <= 3 && this.allBold(b.el);
      if (bold && this.headed(b, next)) { next.item.breakBefore = 'avoid'; return; }
      if (!b.single && !bold) return;
      // (a letter's greeting: a frame that opens at a page's foot with one line in it is an empty box to the eye, so it is
      // kept with what follows as a heading is)
      if (b.opens.some((e) => e !== b.el && e.contains(next.el) && num(this.css(e).borderTopWidth) > 0)) { next.item.breakBefore = 'avoid'; return; }
      const text = b.el.textContent!.replaceAll(SHY, '').replace(/\s+/g, ' ').trim(), align = this.css(b.el).textAlign;
      if (align === 'right' || align === 'end' || !/\p{L}{2}|\p{L}.*\d/u.test(text)) return;
      if (/["\u201c\u201d\u201e\u00ab\u00bb\u2039\u203a]|^['\u2018\u2010-\u2015-]|[,;!\u2026\u2010-\u2015-]$/.test(text)) return;
      if (before && /,\W*$/.test(before.el.textContent!)) return;
      b.item.leads = /^\p{L}+\.? (?:\d+|[IVXLC]+)\.?$/u.test(text) || (text === text.toUpperCase() && text !== text.toLowerCase())
        || bold || this.smallCaps(b.el) || (centred(b) && !centred(before) && !centred(next));
    });
  }
  /** Whether the block after a bold paragraph is a thing with a heading, and not more text. */
  private headed(b: Block, next: Block): boolean {
    const box = [next.el, ...next.opens].find((e) => !e.contains(b.el) && (/^(?:TABLE|UL|OL|DL|FIGURE|IMG|SVG)$/i.test(e.tagName) || !!e.querySelector('table, img, svg')));
    return !!box || (this.css(next.el).textAlign === 'center' && this.css(b.el).textAlign !== 'center');
  }
  private allBold(el: Element): boolean {
    let any = false;
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
      if (!/\p{L}/u.test(n.data)) continue;
      if (num(this.css(n.parentElement!).fontWeight) < 600) return false;
      any = true;
    }
    return any && num(this.css(this.section).fontWeight) < 600;
  }
  private smallCaps(el: Element): boolean {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
      if (/\p{L}/u.test(n.data) && !/small-caps|uppercase/.test(this.css(n.parentElement!).fontVariantCaps + this.css(n.parentElement!).textTransform)) return false;
    }
    return true;
  }
  private top = 0;
  private floats: Element[] = [];
  /** How far down the last drop cap reaches, and the room it takes from the lines beside it. */
  private capOf: Element | null = null;
  private cap: { bottom: number; width: number } | null = null;
  /** How far below its paragraph's top the box of a cap just read reaches. */
  private capBox = 0;

  /** What stands between an element and its children: 'text' (a paragraph), 'blocks' or 'mixed'. */
  private inside(el: Element): 'text' | 'blocks' | 'mixed' | 'nothing' {
    let text = false, blocks = false;
    for (const n of Array.from(el.childNodes)) {
      if (n.nodeType === 3) { if (/[^ \t\n\r\f]/.test((n as Text).data)) text = true; continue; }
      if (n.nodeType !== 1) continue;
      const css = this.css(n as Element);
      if (css.display === 'none' || css.position === 'absolute' || css.position === 'fixed') continue;
      if (css.float !== 'none') { if (css.display === 'block' && !blocks && !text && (n as Element).tagName !== 'SPAN') blocks = true; else if ((n as Element).tagName === 'SPAN') text = true; continue; }
      if (css.display === 'inline' || INLINE_BOX.has(css.display)) text = true;
      else blocks = true;
    }
    return text && blocks ? 'mixed' : text ? 'text' : blocks ? 'blocks' : 'nothing';
  }

  private container(el: Element, opens: Element[]): void {
    let first = true;
    for (const n of Array.from(el.children)) {
      if (n instanceof HTMLFormElement) throw new Unsupported('form');
      const css = this.css(n);
      if (css.display === 'none' || css.position === 'absolute' || css.position === 'fixed') continue;
      if (css.float !== 'none') { this.floats.push(n); continue; }
      this.node(n, css, first ? opens.concat([n]) : [n]);
      first = false;
    }
  }

  private node(el: Element, css: CSSStyleDeclaration, opens: Element[]): void {
    const before = this.blocks.length;
    const turned = css.transform !== 'none' || css.rotate !== 'none' || css.scale !== 'none' || css.translate !== 'none';
    // what asks to stay whole but is taller than any page is divided anyway: then where the engine says
    const whole = AVOID.test(css.breakInside) && el.getBoundingClientRect().height <= this.page.height;
    if (AVOID.test(css.breakInside) && !whole && el.querySelector('h1, h2, h3, h4, h5, h6')) this.tallOpenings.push(el);
    if (AVOID.test(css.breakInside) && !whole) (el as HTMLElement).style.setProperty('break-inside', 'auto', 'important');
    if (css.display === 'table' && !turned && css.writingMode === 'horizontal-tb' && !whole && el.getBoundingClientRect().height > this.page.height * 0.3 && this.rows(el, opens)) {
      this.blocks[this.blocks.length - 1].closes.unshift(el);
      return;
    }
    const flow = (css.display === 'block' || css.display === 'list-item' || css.display === 'flow-root')
      && !turned && css.columnCount === 'auto' && css.columnWidth === 'auto' && (css.overflow === 'visible' || css.overflowY === 'visible')
      && css.writingMode === 'horizontal-tb' && !whole && !(el instanceof HTMLImageElement) && !(el instanceof SVGElement) && css.contain === 'none';
    const inside = flow ? this.inside(el) : 'nothing';
    if (turned) this.straighten(el as HTMLElement);
    if (inside === 'mixed') this.gather(el);
    if (inside === 'blocks' || inside === 'mixed') {
      this.container(el, opens);
    } else {
      const r = el.getBoundingClientRect();
      if (!r.height && inside === 'nothing') { this.empty.push(el); return; } // nothing to see: its margins are in the gap measured around it
      this.leaf(el, css, opens, inside === 'text');
    }
    if (this.blocks.length > before) this.blocks[this.blocks.length - 1].closes.unshift(el);
  }

  /** A table long enough to be divided, row by row; its head rows are printed again on every page it goes on to. False
   *  when it is not one the engine can divide (it stays one block). */
  private rows(table: Element, opens: Element[]): boolean {
    let head: Element | null = null;
    const rows: Element[] = [], lead: Element[] = [];
    for (const g of Array.from(table.children)) {
      const d = this.css(g).display;
      if (d === 'none' || d === 'table-column-group' || d === 'table-column') continue;
      if (d === 'table-caption' && this.css(g).captionSide === 'top' && !rows.length) lead.push(g);
      else if (d === 'table-header-group' && !head && !rows.length) { head = g; lead.push(g); }
      else if (d === 'table-row-group') { for (const t of Array.from(g.children)) { if (this.css(t).display !== 'table-row') return false; rows.push(t); } }
      else return false;
    }
    // a short table stays one block where that tears no great hole in a page; one of a few tall rows is divided between
    // any two of them, since no row of it is a line left alone
    const tall = rows.some((t) => t.getBoundingClientRect().height > this.page.height * 0.45);
    const few = rows.length < 4 || tall;
    if (rows.length < 2 || (few && table.getBoundingClientRect().height <= this.page.height * 0.45)) return false;
    // (Chromium prints the head again only where it is less than a quarter of the page and may not be divided itself)
    const high = head ? head.getBoundingClientRect().height : 0, again = high > this.page.height / 4 - 1 ? 0 : high;
    if (rows.some((t, k) => t.getBoundingClientRect().height + (k ? again : high) > this.page.height)) return false;
    if (head) (head as HTMLElement).style.setProperty('break-inside', 'avoid', 'important');
    let held = 0; // rows a cell above still reaches into
    rows.forEach((t, k) => {
      const first = t === t.parentElement!.firstElementChild;
      this.leaf(t, this.css(t), k ? (first ? [t.parentElement!, t] : [t]) : opens.concat(lead, first ? [t.parentElement!, t] : [t]), false);
      const b = this.blocks[this.blocks.length - 1];
      b.closes.unshift(...(t === t.parentElement!.lastElementChild ? [t.parentElement!, t] : [t]));
      b.joined = held > 0 || (!few && (k === 1 || k === rows.length - 1)); // no row alone at either end
      b.thead = k ? again : 0;
      held = Math.max(held - 1, ...Array.from(t.children).map((c) => ((c as HTMLTableCellElement).rowSpan || 1) - 1));
    });
    return true;
  }

  /** Loose text, line breaks or anchors between blocks: each stretch of them gets a box of its own, which is what CSS
   *  makes of it anyway. Without it one stray <br> between two paragraphs made a whole chapter one uncuttable block. */
  private gather(el: Element): void {
    let run: Node[] = [];
    const shut = () => {
      const seen = (n: Node) => (n.nodeType === 3 ? /[^ \t\n\r\f]/.test((n as Text).data) : n.nodeType === 1);
      const nodes = run;
      run = [];
      if (!nodes.some(seen)) return;
      const box = document.createElement('bk-a');
      box.style.display = 'block';
      (nodes[0] as ChildNode).before(box);
      box.append(...nodes);
    };
    for (const n of Array.from(el.childNodes)) {
      let block = false;
      if (n.nodeType === 1) {
        const c = this.css(n as Element);
        block = c.display !== 'none' && c.display !== 'inline' && !INLINE_BOX.has(c.display) || c.float !== 'none' || c.position === 'absolute' || c.position === 'fixed';
        // what is not shown belongs to neither side
        if (c.display === 'none') { if (run.length) run.push(n); continue; }
      }
      if (block) shut(); else run.push(n);
    }
    shut();
  }

  /** A turned insert takes the room it has unturned, but is measured as it is drawn: it stands straight until its
   *  section has been set and checked. */
  private straighten(el: HTMLElement): void {
    if (!el.style) return;
    const names = ['transform', 'rotate', 'scale', 'translate'];
    const had = names.map((n) => [n, el.style.getPropertyValue(n), el.style.getPropertyPriority(n)] as const);
    for (const n of names) el.style.setProperty(n, 'none', 'important');
    this.undo.push(() => {
      for (const [n, v, p] of had) if (v) el.style.setProperty(n, v, p); else el.style.removeProperty(n);
      if (!el.getAttribute('style')) el.removeAttribute('style');
    });
  }
  undo: Array<() => void> = [];
  /** What holds nothing, since the last block. */
  private empty: Element[] = [];

  /** A picture that stands taller than the page, with its caption, would be cut in two: it is made smaller to fit. */
  private fit(el: Element): void {
    const over = el.getBoundingClientRect().height - this.page.height;
    if (over <= 0.5) return;
    const pictures = el instanceof HTMLImageElement ? [el] : Array.from(el.querySelectorAll('img'));
    if (pictures.length !== 1) return;
    const img = pictures[0], high = img.getBoundingClientRect().height, to = high - over - 1;
    if (to < high * 0.4) return;
    for (const [k, v] of [['max-height', Math.floor(to) + 'px'], ['width', 'auto'], ['height', 'auto']]) img.style.setProperty(k, v, 'important');
  }

  private leaf(el: Element, css: CSSStyleDeclaration, opens: Element[], text: boolean): void {
    if (!text) this.fit(el);
    const r = el.getBoundingClientRect();
    const item: Item = {
      before: 0, stretch: 0, shrink: 0, breakBefore: 'auto', head: 0, foot: 0, splitHead: 0, splitFoot: 0,
      lineHeight: r.height, whole: true, orphans: 1, widows: 1, variants: [{ lines: 1, cost: 0 }],
    };
    const b: Block = { kind: 'box', el, item, opens, closes: [], lead: null, para: null, starts: [], margin: 0, met: opens, metAbove: [], empty: this.empty, under: 0, beside: false, joined: false, thead: 0, again: 0 };
    this.empty = [];
    if (this.floats.length) {
      b.lead = this.floats[0];
      // (notes stacked deeper than a page go on beside the next one: only the first must stand by its line)
      const ends = this.floats.map((f) => f.getBoundingClientRect().bottom - r.top), room = this.page.height - (this.blocks.length ? 0 : r.top - this.top);
      const reach = Math.max(...ends) <= room ? Math.max(...ends) : ends[0];
      if (reach <= room) item.beside = Math.max(0, reach);
      this.floats = [];
    }
    if (text) this.text(b, css, r);
    // a cap deeper than its paragraph, however that is set, stands beside the next one's lines as well
    if (text && !b.para && this.capOf !== el) for (const f of all(el, '*')) {
      const c = this.css(f);
      if (c.float !== (css.direction === 'rtl' ? 'right' : 'left')) continue;
      const q = f.getBoundingClientRect(), bottom = q.bottom + num(c.marginBottom);
      this.capBox = Math.max(this.capBox, q.bottom - r.top);
      if (bottom > r.bottom + 0.01) { this.capOf = f; this.cap = { bottom, width: q.width + num(c.marginLeft) + num(c.marginRight) }; }
      break;
    }
    // (a cap's own box is deeper than the lines beside it, by a margin taken off again below. Where that box does not fit
    // on the page Chromium prints the cap on the next one, and the lines it pushes aside there run out of the page: the
    // whole book was shrunk for it. On a screen nothing shows)
    if (this.capBox) { item.beside = Math.max(item.beside ?? 0, Math.min(this.capBox, this.page.height)); this.capBox = 0; }
    if (item.whole) {
      item.lineHeight = r.height;
      if (this.refs.size) {
        const n = all(el, '[id]').filter((x) => this.refs.has(x.id)).length;
        if (n) item.variants[0].notes = [n];
      }
      if (r.height > this.page.height + 0.5) throw new Unsupported('tall');
      // a table that is not divided by its rows is kept whole: it fits a page, and a hole before it costs less than the
      // chapter's setting
      if (css.display === 'table' && r.height > this.page.height * 0.45 && !AVOID.test(css.breakInside)) (el as HTMLElement).style.setProperty('break-inside', 'avoid', 'important');
      // a block the browser may divide (a grid, columns) and that fills much of a page would tear a hole in the page before it
      if (b.kind === 'box' && r.height > this.page.height * 0.45 && css.display !== 'table-row' && css.display !== 'table' && !AVOID.test(css.breakInside) && !(css.overflow !== 'visible' && css.overflow !== 'clip') && css.display !== 'block') throw new Unsupported(css.display);
      if (b.kind === 'box' && css.columnCount !== 'auto' && r.height > this.page.height * 0.45) throw new Unsupported('columns');
    }
    b.beside = !!this.cap && this.cap.bottom > r.top + 0.5 && !el.contains(this.capOf);
    this.blocks.push(b);
  }

  private text(b: Block, css: CSSStyleDeclaration, r: DOMRect): void {
    const el = b.el, item = b.item;
    const padTop = num(css.borderTopWidth) + num(css.paddingTop), padBottom = num(css.borderBottomWidth) + num(css.paddingBottom);
    const height = r.height - padTop - padBottom;
    const lh = num(css.lineHeight);
    if (!lh || height <= 0) return;
    // (Chromium rounds a line's height to a 64th of a pixel, up or down as the font's own height falls: over a few
    // hundred lines that is more than a hair, so the paragraph itself says what its lines are)
    const n = Math.round(height / lh);
    const even = n > 0 && (Math.abs(height - n * lh) < 0.6 || Math.abs(height / n - lh) <= 1 / 64 + 1e-3);
    const row = even ? height / n : lh;
    b.single = n === 1 && /^(?:P|DIV|BK-A)$/.test(el.tagName);
    const setKept = () => {
      if (n < 2) return;
      b.kind = 'kept';
      b.starts = this.nativeLines(el);
      if (b.starts.length !== n && !even) { b.starts = []; return; }
      item.whole = false;
      item.lineHeight = height / b.starts.length;
      item.orphans = Math.max(2, num(css.orphans)); item.widows = Math.max(2, num(css.widows)); // (never one line alone, whatever the page allows)
      const v: Variant = { lines: b.starts.length, cost: 0 };
      // a line that cannot be cut before is glued to the one above it: no break is offered inside such a paragraph
      if (b.starts.some((s) => !s)) { item.whole = true; b.kind = 'box'; return; }
      // nor inside one whose words would change places with a part of it standing on another page
      if (!keepsOrder(el, b.starts as Place[])) { item.whole = true; b.kind = 'box'; return; }
      if (this.refs.size) v.notes = this.notesByTop(el, r.top + padTop, item.lineHeight, v.lines);
      item.variants = [v];
    };
    if (!even || css.whiteSpace !== 'normal') return setKept();
    const align = css.textAlign === (css.direction === 'rtl' ? 'right' : 'left') ? 'start' : css.textAlign;
    const justify = align === 'justify';
    if (!justify && align !== 'start') return setKept();
    if (n === 1 && !justify) { // one line, set as the browser sets it
      if (this.refs.size) { const k = all(el, '[id]').filter((x) => this.refs.has(x.id)).length; if (k) item.variants[0].notes = [k]; }
      return;
    }
    const para = this.para(el, css, r, padTop, justify);
    if (!para) return setKept();
    b.para = para.para;
    b.kind = 'para';
    item.whole = false;
    item.lineHeight = row;
    // the cap's float reaches a hair below its lines: a page ending right there would carry that hair over, beside the
    // next page's first line, and push the line out of the page
    if (para.para.floatLines) item.least = para.para.floatLines + 1;
    item.orphans = Math.max(2, num(css.orphans)); item.widows = Math.max(2, num(css.widows)); // (never one line alone, whatever the page allows)
    item.variants = para.para.settings.map((s) => {
      const v: Variant = { lines: s.lines.length, cost: s.cost, hyphens: s.lines.map((l) => l.hyphen) };
      if (para.refs.length) {
        v.notes = s.lines.map(() => 0);
        let k = 0;
        for (const at of para.refs) { while (k < s.lines.length - 1 && para.at[s.lines[k].to] <= at) k += 1; v.notes[k] += 1; }
      }
      return v;
    });
  }

  /** The runs of a paragraph, or null when something stands in it the engine has no rule for. */
  private para(el: Element, css: CSSStyleDeclaration, r: DOMRect, padTop: number, justify: boolean): { para: Para; at: number[]; refs: number[] } | null {
    const runs: Run[] = [];
    const nodes: Node[] = [];
    const refs: number[] = [];
    let total = 0;
    let float: { el: Element; css: CSSStyleDeclaration } | null = null;
    const base = css.letterSpacing;
    let joined = false, isolated = !/^(?:normal|embed|isolate)$/.test(css.unicodeBidi);
    const out = new WeakSet<Node>();
    const put = (run: Run, node: Node) => { runs.push(run); nodes.push(node); total += run.kind === 'text' ? run.text.length : 1; };
    if (this.firsts && el.closest(this.firsts)) return null;
    const walk = (parent: Element, pcss: CSSStyleDeclaration): boolean => {
      if (!/^(?:none|uppercase|lowercase)$/.test(pcss.textTransform)) return false; // capitals by the word: not measured so
      const style = this.m.of(parent, pcss);
      const flexible = pcss.letterSpacing === base && (base === 'normal' || base === '0px');
      const auto = pcss.getPropertyValue('hyphens') === 'auto';
      for (const n of Array.from(parent.childNodes)) {
        if (n.nodeType === 3) {
          const text = (n as Text).data;
          if (!text) continue;
          if (foreignScript(text)) return false;
          if (joinedScript(text)) joined = true;
          put({ kind: 'text', text, style, flexible, hyphenate: auto ? this.lang(parent) : null, hyphenChar: this.m.hyphenChar(style) }, n);
          continue;
        }
        if (n.nodeType !== 1) continue;
        const e = n as Element, c = this.css(e);
        if (e instanceof HTMLBRElement) { put({ kind: 'break', text: '', style, flexible, hyphenate: null }, e); continue; }
        if (e.tagName === 'WBR') { put({ kind: 'chance', text: '', style, flexible, hyphenate: null }, e); continue; }
        if (c.display === 'none' || c.position === 'absolute' || c.position === 'fixed') { out.add(e); continue; }
        if (c.float !== 'none') {
          // a drop cap: at the paragraph's start (an opening quote may stand before it), at its start side
          if (float || total > 3 || c.float !== (css.direction === 'rtl' ? 'right' : 'left')) return false;
          float = { el: e, css: c };
          out.add(e);
          continue;
        }
        if (this.refs.has(e.id)) refs.push(total);
        if (c.display === 'inline' && !(e instanceof HTMLImageElement) && !(e instanceof SVGElement)) {
          if (c.whiteSpace !== 'normal' || c.direction !== css.direction) return false;
          if (c.unicodeBidi !== 'normal') isolated = true;
          const edge = (w: number) => { if (Math.abs(w) > 0.01) put({ kind: 'box', text: '', width: w, style, flexible: false, hyphenate: null }, e); };
          const open = num(c.marginLeft) + num(c.borderLeftWidth) + num(c.paddingLeft), shut = num(c.marginRight) + num(c.borderRightWidth) + num(c.paddingRight);
          if (Math.abs(open) > 0.01 || Math.abs(shut) > 0.01) return false;
          edge(open);
          if (!walk(e, c)) return false;
          continue;
        }
        if (INLINE_BOX.has(c.display) || e instanceof HTMLImageElement || e instanceof SVGElement) {
          put({ kind: 'box', text: '', width: e.getBoundingClientRect().width + num(c.marginLeft) + num(c.marginRight), style, flexible: false, hyphenate: null }, e);
          continue;
        }
        return false;
      }
      return true;
    };
    if (!walk(el, css) || !runs.length) return null;
    if (joined) for (const r of runs) r.flexible = false;
    let bidi: Bidi | null = null;
    if (css.direction === 'rtl' || runs.some((r) => rightToLeft(r.text))) {
      const text = runs.map((r) => (r.kind === 'text' ? r.text.replace(/[\t\n\r\f]/g, ' ') : r.kind === 'break' ? '\n' : r.kind === 'box' ? BOX : '\u200b')).join('');
      const base = css.direction === 'rtl' ? 1 : 0, levels = levelsOf(text, base);
      // a box takes the direction of what it stands in: inside a stretch turned by hand it would be set another way
      if (isolated || explicitMarks(text) || levels.some((v, k) => v !== base && text[k] === BOX)) return null;
      bidi = { base, text, levels, at: [], boxes: new WeakSet(nodes.filter((_, k) => runs[k].kind !== 'text')), out };
    }
    const flexible = !joined && (base === 'normal' || base === '0px') && css.fontFeatureSettings === 'normal' && css.fontVariantLigatures === 'normal';
    const scalable = runs.every((r) => (r.kind === 'text' ? r.flexible : (r.width ?? 0) < num(css.fontSize)));
    const { breaks, at } = prepare(runs, this.o, this.m.measure);
    if (bidi) bidi.at = at;
    if (breaks.length < 2) return null;
    for (const k of breaks) { k.hangEnd = Math.min(k.hangEnd, BLEED - 0.1); k.hangStart = Math.min(k.hangStart, BLEED - 0.1); }
    const lh = num(css.lineHeight);
    const width = r.width - num(css.borderLeftWidth) - num(css.borderRightWidth) - num(css.paddingLeft) - num(css.paddingRight);
    const indent = css.textIndent.endsWith('%') ? (num(css.textIndent) / 100) * width : num(css.textIndent);
    let floatLines = 0, capWidth = 0;
    if (float) {
      const f = (float as { el: Element }).el.getBoundingClientRect(), fc = (float as { css: CSSStyleDeclaration }).css;
      const low = f.bottom + num(fc.marginBottom) - r.top - padTop;
      floatLines = Math.max(1, Math.ceil(low / lh - 0.01));
      capWidth = f.width + num(fc.marginLeft) + num(fc.marginRight);
      this.capOf = (float as { el: Element }).el;
      this.capBox = f.bottom - r.top - padTop;
      this.cap = { bottom: r.top + padTop + low, width: capWidth };
      if (r.height - padTop < low - 0.5) return null; // the cap reaches past its paragraph into the next: left as it is
    } else {
      // the paragraph after a very short opening one still stands beside the cap
      const low = this.cap ? this.cap.bottom - r.top - padTop : 0;
      if (low > 0.5) {
        floatLines = Math.max(1, Math.ceil(low / lh - 0.01));
        capWidth = this.cap!.width;
        if (r.height - padTop < low - 0.5) return null;
      }
    }
    const widths: number[] = [];
    for (let k = 0; k < floatLines; k++) widths.push(width - capWidth - (k ? 0 : indent));
    if (!floatLines) widths.push(width - indent);
    widths.push(width);
    const style = this.m.of(el, css);
    const done = composeSparing({ breaks, widths, space: this.m.measure(style, ' '), em: num(css.fontSize), justify, scalable: scalable && flexible && css.direction !== 'rtl', minLines: floatLines || 1 }, this.o);
    // a line longer or shorter is worth a little looseness, never a line the reader stumbles on
    const cap = done.settings.get(done.best)!.cost + WORST_SETTING;
    const settings = [...done.settings.entries()].filter(([k, s]) => Math.abs(k - done.best) <= 2 && s.cost <= cap).sort((x, y) => x[0] - y[0]).map(([, s]) => s);
    // a word wider than the line: the browser's own rules for it stand
    if (settings.some((s) => s.lines.some((l) => l.over))) return null;
    // from a character's number to its place in the document
    const starts: number[] = [];
    let k = 0;
    for (const run of runs) { starts.push(k); k += run.kind === 'text' ? run.text.length : 1; }
    const places = at.map((c): Place => {
      let lo = 0, hi = runs.length - 1;
      while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= c) lo = mid; else hi = mid - 1; }
      const run = runs[lo], node = nodes[lo];
      if (run.kind === 'text') return { node, offset: Math.min(c - starts[lo], run.text.length) };
      const p = node.parentNode!, i = Array.prototype.indexOf.call(p.childNodes, node) as number;
      return { node: p, offset: c > starts[lo] ? i + 1 : i };
    });
    return { para: { breaks, places, settings, justify, flexible, letterBase: num(base), wordBase: num(css.wordSpacing), widths, indent, floatLines, capWidth, bidi }, at, refs };
  }

  private notesByTop(el: Element, top: number, lh: number, lines: number): number[] {
    const out = new Array<number>(lines).fill(0);
    for (const x of all(el, '[id]')) if (this.refs.has(x.id)) out[Math.max(0, Math.min(lines - 1, Math.floor((x.getBoundingClientRect().bottom - top - 1) / lh)))] += 1;
    return out;
  }

  /** Where each line the browser set starts. */
  private nativeLines(el: Element): Array<Place | null> {
    const out: Array<Place | null> = [{ node: el, offset: 0 }];
    let low = -Infinity;
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
      const re = /[^ \t\n\r\f]+/g;
      for (let w = re.exec(n.data); w; w = re.exec(n.data)) {
        range.setStart(n, w.index); range.setEnd(n, w.index + w[0].length);
        const rects = Array.from(range.getClientRects()).filter((q) => q.width > 0);
        rects.forEach((q, k) => {
          const mid = (q.top + q.bottom) / 2;
          if (low === -Infinity) { low = q.bottom; return; }
          if (mid > low) {
            low = q.bottom;
            if (k === 0) { out.push({ node: n!, offset: w!.index }); return; }
            // divided inside: the first character past the end of the line before
            let a = w!.index, b = w!.index + w![0].length;
            while (a < b) { const m = (a + b) >> 1; range.setStart(n!, m); range.setEnd(n!, m + 1); const c = range.getBoundingClientRect(); if ((c.top + c.bottom) / 2 > q.top) b = m; else a = m + 1; }
            out.push({ node: n!, offset: a });
          } else low = Math.max(low, Math.min(q.bottom, low + 1));
        });
      }
    }
    return out;
  }

  /** The spaces between the items, and what a page break between or inside them adds. */
  private gaps(): void {
    const pitch = this.pitch();
    const clone = (el: Element | null): { head: number; foot: number } => {
      let head = 0, foot = 0;
      for (let e = el; e && e !== this.section; e = e.parentElement) {
        const c = this.css(e);
        if (c.getPropertyValue('box-decoration-break') !== 'clone' && c.getPropertyValue('-webkit-box-decoration-break') !== 'clone') continue;
        head += num(c.paddingTop) + num(c.borderTopWidth); foot += num(c.paddingBottom) + num(c.borderBottomWidth);
      }
      return { head, foot };
    };
    const contentOf = (b: Block): { top: number; bottom: number } => {
      const r = b.el.getBoundingClientRect();
      if (b.item.whole) return { top: r.top, bottom: r.bottom };
      const c = this.css(b.el);
      return { top: r.top + num(c.borderTopWidth) + num(c.paddingTop), bottom: r.bottom - num(c.borderBottomWidth) - num(c.paddingBottom) };
    };
    let opening = false;
    let prev: Block | null = null, prevBox = { top: 0, bottom: this.top };
    for (const b of this.blocks) {
      const box = contentOf(b), it = b.item, outer = b.opens[0].getBoundingClientRect().top;
      it.before = box.top - prevBox.bottom;
      it.head = box.top - outer;
      if (!it.whole) { const c = clone(b.el); it.splitHead = c.head; it.splitFoot = c.foot; }
      const parent = b.opens[0].parentElement, around = clone(parent);
      // margins meet where the boxes they belong to stand at the same height: not through a border, padding, a box that
      // keeps its margins to itself, or clearance
      b.met = b.opens.slice(0, meeting(b.opens.map((e) => e.getBoundingClientRect().top)));
      if (prev) b.metAbove = prev.closes.slice(0, meeting(prev.closes.map((e) => e.getBoundingClientRect().bottom)));
      const closeBottom: number = prev ? prev.closes[0].getBoundingClientRect().bottom : this.top;
      it.head += around.head + b.thead;
      b.again = around.head + b.thead;
      b.under = around.foot;
      it.foot = prev ? closeBottom - prevBox.bottom + around.foot : 0;
      b.margin = outer - closeBottom;
      const before = b.opens.map((e) => this.css(e).breakBefore), after = prev ? prev.closes.map((e) => (e.classList.contains('keep-next') ? 'avoid' : this.css(e).breakAfter)) : [];
      const marks = before.concat(after);
      it.breakBefore = prev && (marks.some((v) => FORCE.test(v)) || this.pageName(prev.el) !== this.pageName(b.el)) ? 'page' : b.beside || b.joined || marks.some((v) => AVOID.test(v)) ? 'avoid' : 'auto';
      if (prev && it.breakBefore === 'page') b.margin = this.ownMargin(b.met); // the space under the block before it stays on the page before
      if (!prev || it.breakBefore === 'page') { opening = true; it.sink = true; it.before = b.margin + it.head; it.head = 0; b.again = 0; }
      if (!b.lead && b.margin > 0.12 * pitch) {
        it.stretch = Math.min(0.55 * b.margin, 0.95 * pitch);
        // an opening never closes up: two that are alike then come out alike, on every page
        it.shrink = opening ? 0 : 0.25 * b.margin;
      }
      // … but one that would not fit its page moves up until it does
      const over = it.sink && it.whole ? it.before + it.lineHeight - this.page.height + 0.5 : 0;
      if (over > 0 && over <= b.margin) it.shrink = Math.max(it.shrink, over);
      opening = !!it.sink && it.whole;
      prev = b; prevBox = box;
    }
    if (prev) this.tail = Math.max(0, prev.closes[0].getBoundingClientRect().bottom - prevBox.bottom);
  }
  /** What stands under the last block: the padding of the boxes that end with it. */
  tail = 0;
  /** The margin above an element that starts a page: its own and those of what opens with it, as they collapse. */
  private ownMargin(opens: Element[]): number {
    let up = 0, down = 0;
    for (const e of opens) {
      const c = this.css(e), v = num(c.marginTop);
      up = Math.max(up, v); down = Math.min(down, v);
    }
    return up + down;
  }
  /** The named page an element is on (`page: plateleaf`): a change of name is a page break, as if asked for. */
  private pageName(el: Element): string {
    for (let e: Element | null = el; e; e = e === this.section ? null : e.parentElement) {
      const v = this.css(e).getPropertyValue('page');
      if (v && v !== 'auto') return v;
    }
    return '';
  }
  private pitchMemo = 0;
  private pitch(): number {
    if (!this.pitchMemo) this.pitchMemo = commonPitch([this.blocks]) || num(this.css(this.section).lineHeight) || 16;
    return this.pitchMemo;
  }
}

/** The line height most of the text is set on. */
function commonPitch(sections: Block[][]): number {
  const n = new Map<number, number>();
  for (const s of sections) for (const b of s) if (b.kind === 'para') n.set(b.item.lineHeight, (n.get(b.item.lineHeight) ?? 0) + b.item.variants[0].lines);
  let best = 0, most = 0;
  for (const [k, v] of n) if (v > most) { most = v; best = k; }
  return best;
}

/* ------------------------------ writing it back ------------------------------ */

/** The place moved out of any element it stands at the very start or end of, so no empty copy of it is left behind. */
function outward(p: Place, within: Element): Place {
  let { node, offset } = p;
  while (node !== within) {
    const parent = node.parentNode!;
    const len = node.nodeType === 3 ? (node as Text).length : node.childNodes.length;
    const i = Array.prototype.indexOf.call(parent.childNodes, node) as number;
    if (offset === 0) { offset = i; node = parent; } else if (offset === len) { offset = i + 1; node = parent; } else break;
  }
  return { node, offset };
}

const BOX = '\ufffc';

/** The levels of a paragraph whose forced line breaks are newlines: each ends a paragraph as far as the order goes. */
function levelsOf(text: string, base: 0 | 1): Uint8Array {
  const out = new Uint8Array(text.length).fill(base);
  let from = 0;
  for (const part of text.split('\n')) { out.set(bidiLevels(part, base), from); from += part.length + 1; }
  return out;
}

/** Turns what a line of its own would show in another order than the paragraph does (bidi.ts). The spans carry their
 *  direction themselves: no control character enters the text. */
function setOrder(line: HTMLElement, q: Bidi, from: number, to: number, mark: string): void {
  const text = q.text.slice(from, to);
  const list = text.endsWith('\n') ? turns(text.slice(0, -1), lineLevels(q.text, q.levels, from, to - 1, q.base), mark, q.base) : turns(text, lineLevels(q.text, q.levels, from, to, q.base), mark, q.base);
  for (const t of list) {
    // (read anew each time: what was wrapped before has moved)
    const nodes: Array<[Text, number]> = [];
    let n = 0;
    const walk = (e: Node): void => {
      for (let c = e.firstChild; c; c = c.nextSibling) {
        if (q.out.has(c)) continue;
        if (q.boxes.has(c)) n += 1;
        else if (c.nodeType === 3) { nodes.push([c as Text, n]); n += (c as Text).length; } else if (c.nodeType === 1) walk(c);
      }
    };
    walk(line);
    if (n !== to - from) throw new Error(`order: ${n} characters for ${to - from}`);
    const place = (at: number, end: boolean): Place => {
      const [node, k] = nodes.find(([x, k]) => (end ? at > k && at <= k + x.length : at >= k && at < k + x.length))!;
      return outward({ node, offset: at - k }, line);
    };
    const a = place(t.from, false), z = place(t.to, true), range = tailRange;
    range.setStart(a.node, a.offset);
    range.setEnd(z.node, z.offset);
    const top = range.commonAncestorContainer, whole = top.nodeType === 3 ? top.parentNode! : top;
    // an element cut at the stretch's start or end is two then: the first part keeps its id
    const headCut = a.node !== top && a.node !== whole, tail: Element[] = [];
    for (let e: Node | null = z.node; e && e !== whole; e = e.parentNode) if (e.nodeType === 1) tail.push(e as Element);
    const s = document.createElement('span');
    s.className = 'bk-d';
    s.style.cssText = `direction:${t.rtl ? 'rtl' : 'ltr'};unicode-bidi:isolate-override`;
    s.append(range.extractContents());
    if (headCut) for (let e = s.firstChild; e && e.nodeType === 1 && (e as Element).className !== 'bk-d'; e = e.firstChild) (e as Element).removeAttribute('id');
    for (const e of tail) e.removeAttribute('id');
    range.insertNode(s);
  }
}

/** Whether a paragraph in the browser's own lines can be cut at each of these places and still show its words in the
 *  same order: the parts are paragraphs of their own then. */
function keepsOrder(el: Element, cuts: Place[]): boolean {
  const css = getComputedStyle(el), all = el.textContent!;
  if (css.direction !== 'rtl' && !rightToLeft(all)) return true;
  if (explicitMarks(all) || !/^(?:normal|embed|isolate)$/.test(css.unicodeBidi)) return false;
  let text = '';
  const at: number[] = [];
  const walk = (e: Node): boolean => {
    let i = 0;
    for (let c = e.firstChild; ; c = c.nextSibling, i++) {
      for (const p of cuts) if (p.node === e && p.offset === i) at.push(text.length);
      if (!c) return true;
      if (c.nodeType === 3) {
        for (const p of cuts) if (p.node === c) at.push(text.length + p.offset);
        text += (c as Text).data.replace(/[\t\r\f]/g, ' ').replace(/\n/g, getComputedStyle(e as Element).whiteSpace.startsWith('pre') ? '\n' : ' ');
      } else if (c instanceof HTMLBRElement) text += '\n';
      else if (c.nodeType === 1) {
        const q = getComputedStyle(c as Element);
        if (q.display === 'none' || q.position === 'absolute' || q.position === 'fixed' || q.float !== 'none') continue;
        if (q.display !== 'inline' || c instanceof HTMLImageElement || c instanceof SVGElement) text += BOX;
        else if (q.unicodeBidi !== 'normal' || q.direction !== css.direction || !walk(c)) return false;
      }
    }
  };
  if (!walk(el) || at.length < cuts.length) return false;
  const base = css.direction === 'rtl' ? 1 : 0, whole = levelsOf(text, base);
  const same = (from: number, to: number): boolean => {
    const want = lineLevels(text, whole, from, to, base), got = lineLevels(text.slice(from, to), levelsOf(text.slice(from, to), base), 0, to - from, base);
    return want.every((v, k) => v === got[k]);
  };
  return at.every((c) => same(0, c) && same(c, text.length));
}

/** One range for every cut: Chromium keeps each live range up to date on every change to the document, so one per line
 *  made a long book's cost grow with its square (measured: 15 s of 20 on a novel of 880 pages). */
let tailRange: Range;

/** Everything from a place to the element's end, taken out of it: an element cut in two keeps its id in the first part. */
function takeTail(el: Element, from: Place): DocumentFragment {
  const at = outward(from, el);
  // plain text standing straight in the element, the usual case: cut without a range
  if (at.node.nodeType === 3 && at.node.parentNode === el) {
    const f = document.createDocumentFragment();
    f.append((at.node as Text).splitText(at.offset));
    for (let n = at.node.nextSibling; n; n = at.node.nextSibling) f.append(n);
    return f;
  }
  const range = tailRange;
  range.setStart(at.node, at.offset);
  range.setEnd(el, el.childNodes.length);
  const cut = at.node !== el;
  const frag = range.extractContents();
  if (cut) for (let n = frag.firstChild; n && n.nodeType === 1; n = n.firstChild) { (n as Element).removeAttribute('id'); if (n === at.node) break; }
  return frag;
}

// (six places: with fewer a 64th of a pixel comes out a hair under itself, and Chromium cuts it down to the one below)
const px = (v: number): string => String(Math.round(v * 1e6) / 1e6) + 'px';

/** A <p> that holds only blocks is no paragraph to Chromium's PDF tags (measured: its P is dropped): it says so itself. */
function tagged(el: Element): void {
  if (el.tagName === 'P' && !el.hasAttribute('role')) el.setAttribute('role', 'paragraph');
}

/** A line whose letters are to be made wider or narrower: where its text starts from the column's edge, the room it
 *  fills, and the letter spacing that stands in for it, px. */
interface Scaled { span: HTMLElement; x: number; room: number; by: number }

function writePara(b: Block, setting: Setting, breaksAt: Set<number>, hang: boolean, stats: Record<string, number>, scaled: Scaled[]): void {
  const p = b.para!, el = b.el as HTMLElement;
  const lines = setting.lines;
  const spans: HTMLElement[] = new Array(lines.length);
  // cut outside the document, where nothing is styled or laid out for it
  const hold = document.createElement('div');
  hold.append(...Array.from(el.childNodes));
  for (let k = lines.length - 1; k >= 0; k--) {
    const l = lines[k];
    const s = document.createElement('span');
    s.className = 'bk-l';
    const at = p.places[l.from];
    if (k) s.append(takeTail(hold, at.node === el ? { node: hold, offset: at.offset } : at))
    else s.append(...Array.from(hold.childNodes));
    spans[k] = s;
    const last = k === lines.length - 1 || p.breaks[l.to].forced;
    if (p.bidi) setOrder(s, p.bidi, k ? p.bidi.at[l.from] : 0, k === lines.length - 1 ? p.bidi.text.length : p.bidi.at[l.to], l.hyphen ? (p.breaks[l.to].mark === '-' ? '-' : '\u2010') : '');
    if (l.hyphen) {
      // the hyphen belongs to the piece of text it divides: in an <em>, it slants with it
      let t: Element = s;
      for (;;) { let c = t.lastChild; while (c && c.nodeType === 3 && !(c as Text).data) c = c.previousSibling; if (c && c.nodeType === 1) t = c as Element; else break; }
      t.classList.add(p.breaks[l.to].mark === '-' ? 'bk-m' : 'bk-h');
    }
    let css = '';
    const indent = (k ? 0 : p.indent) - (hang && k && p.justify ? p.breaks[l.from].hangStart : 0);
    if (Math.abs(indent) > 0.005) css += 'text-indent:' + px(indent) + ';';
    const natural = last && !l.space && !l.letter;
    if (natural) s.className += ' bk-e';
    else if (p.justify) {
      if (hang && p.breaks[l.to].hangEnd > 0.01) css += 'margin-inline-end:' + px(-p.breaks[l.to].hangEnd) + ';';
      // a hair under the exact space: the browser justifies the last of it, and rounding can never push a line over
      css += 'word-spacing:' + px(p.wordBase + l.space - (l.space < 0 ? 0.02 : 0.05)) + ';';
      // The letters' width cannot be changed in a page (a transform makes a picture of the line: measured), so it stands
      // in as letter spacing worth the same: the line is laid out whole, and the renderer puts the true width into the
      // finished file (renderer: scaleLines)
      const a = p.breaks[l.from], z = p.breaks[l.to], full = p.widths[Math.min(k, p.widths.length - 1)] + (hang ? z.hangEnd + (k ? a.hangStart : 0) : 0);
      const stand = Math.abs(l.scale - 1) > 2e-4 ? (full * (1 - 1 / l.scale)) / (z.lettersEnd - a.lettersNext) : 0;
      if (stand) scaled.push({ span: s, x: k < p.floatLines ? p.capWidth + indent : indent, room: full, by: stand });
      if (p.flexible && Math.abs(l.letter + stand) > 1e-4) { css += 'letter-spacing:' + px(l.letter + stand) + ';'; s.className += ' bk-f'; }
      stats.justified += 1;
      if (l.ratio > 1.5) stats.over15 += 1;
      if (l.ratio > 2) stats.over2 += 1;
    }
    if (l.hyphen) stats.hyphens += 1;
    if (breaksAt.has(k)) s.className += ' bk-p';
    if (css) s.style.cssText = css;
    stats.lines += 1;
  }
  if (!p.justify) el.classList.add('bk-r');
  tagged(el);
  el.append(...spans);
}

/** A paragraph in the browser's own lines, cut where a page ends: each part is a block of its own. */
function writeKept(b: Block, breaksAt: number[]): void {
  const el = b.el as HTMLElement, css = getComputedStyle(el);
  const justify = css.textAlign === 'justify';
  const parts: HTMLElement[] = [];
  for (const k of breaksAt.slice().sort((x, y) => y - x)) {
    const frag = takeTail(el, b.starts[k]!);
    const s = document.createElement('span');
    s.style.cssText = 'display:block;text-indent:0';
    s.className = 'bk-p';
    s.append(frag);
    parts.unshift(s);
  }
  const head = document.createElement('span');
  head.style.cssText = 'display:block';
  while (el.firstChild) head.append(el.firstChild);
  parts.unshift(head);
  tagged(el);
  if (justify) for (const s of parts.slice(0, -1)) s.classList.add('bk-j');
  el.append(...parts);
}

/** How many of the boxes that start (or end) together have margins that meet: those at the same height as the first. */
function meeting(at: number[]): number {
  let n = 1;
  while (n < at.length && Math.abs(at[n] - at[0]) < 0.01) n += 1;
  return n;
}

/** Sets the space above an item to exactly `value`: the margins that meet there are taken off, one carries it. */
function setSpace(b: Block, value: number): void {
  for (const e of b.metAbove) (e as HTMLElement).style.marginBottom = '0px';
  for (const e of b.empty) { (e as HTMLElement).style.marginTop = '0px'; (e as HTMLElement).style.marginBottom = '0px'; }
  for (const e of b.met) (e as HTMLElement).style.marginTop = '0px';
  (b.opens[0] as HTMLElement).style.marginTop = px(value);
}

/** What the stylesheets give a first line or first letter of its own look, as one selector ('' for nothing): such text is
 *  not as wide as its element's type says. */
function firstsOf(): string {
  const out: string[] = [];
  const walk = (rules: CSSRuleList) => {
    for (const q of Array.from(rules)) {
      if (q instanceof CSSStyleRule) {
        for (const x of q.selectorText.split(',')) if (/::?first-l(?:ine|etter)/i.test(x)) out.push(x.replace(/::?first-l(?:ine|etter)/gi, '').trim() || '*');
      } else if ('cssRules' in q) walk((q as CSSGroupingRule).cssRules);
    }
  };
  for (const sheet of Array.from(document.styleSheets)) walk(sheet.cssRules);
  const all = out.join(',');
  try { document.querySelector(all || '*'); return all; } catch { return '*'; }
}

/** The pieces of text that stand further out than `by` px beside a box: what a page would lose, or shrink to keep. */
function textOutside(el: Element, width: number, by: number): Text[] {
  const box = el.getBoundingClientRect(), rtl = getComputedStyle(el).direction === 'rtl';
  const low = (rtl ? box.right - width : box.left) - by, high = (rtl ? box.right : box.left + width) + by;
  const out: Text[] = [], range = document.createRange();
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
    if (!/\S/.test(n.data)) continue;
    range.selectNodeContents(n);
    const r = range.getBoundingClientRect();
    if (r.width && (r.right > high || r.left < low)) out.push(n);
  }
  return out;
}

/** A word longer than the line it stands on made Chromium shrink the whole book until it fitted. Here a heading's type is
 *  made as much smaller as its longest word asks for, down to half and never below the text's; otherwise the word goes on
 *  in the next line, divided as its language divides it. A picture wider than its column is made as wide as that. */
function holdLongWords(el: Element, g: Geometry, o: TypesetOptions, langOf: (el: Element) => Hyphenator | null): Element[] {
  const size = num(getComputedStyle(document.body).fontSize), divided = new Set<Element>();
  if (el.scrollWidth <= g.width + 0.5) return [];
  const across = el.getBoundingClientRect().width;
  for (const x of all(el, 'img, svg') as Array<HTMLElement | SVGElement>) {
    const css = getComputedStyle(x), r = x.getBoundingClientRect();
    if (r.width <= across * 0.5 || css.position === 'absolute' || css.position === 'fixed' || x.parentElement!.closest('svg')) continue;
    let e = x.parentElement!;
    while (e !== el && getComputedStyle(e).display === 'inline') e = e.parentElement!;
    const box = getComputedStyle(e), first = r.left - e.getBoundingClientRect().left - num(box.paddingLeft) - num(css.marginLeft);
    const room = e.clientWidth - num(box.paddingLeft) - num(box.paddingRight) - num(css.marginLeft) - num(css.marginRight) - (first > 0 && first < 100 ? first : 0);
    if (r.width <= room + 0.5 || room < 20) continue;
    x.style.boxSizing = 'border-box';
    x.style.maxWidth = 'none';
    x.style.width = px(Math.floor(room));
    x.style.height = px((r.height * Math.floor(room)) / r.width);
  }
  for (let pass = 0; pass < 3 && el.scrollWidth > g.width + 0.5; pass++) {
    const blocks = new Map<HTMLElement, Text[]>();
    for (const t of textOutside(el, g.width, 0.5)) {
      let e = t.parentElement!;
      while (e !== el && getComputedStyle(e).display.startsWith('inline')) e = e.parentElement!;
      if (e !== el && e instanceof HTMLElement) blocks.set(e, [...(blocks.get(e) ?? []), t]);
    }
    for (const [e, texts] of blocks) {
      const css = getComputedStyle(e), room = e.clientWidth - num(css.paddingLeft) - num(css.paddingRight), type = num(css.fontSize);
      const r = document.createRange();
      r.selectNodeContents(e);
      const fits = room / r.getBoundingClientRect().width;
      if (pass === 0) {
        if (type > size * 1.15 && fits > 0.5 && type * fits >= size) e.style.fontSize = px(Math.floor(type * fits * 0.99 * 100) / 100);
        continue;
      }
      if (!/^(?:normal|pre-wrap|pre-line)$/.test(css.whiteSpace)) continue;
      if (pass === 2) { e.style.overflowWrap = 'anywhere'; continue; }
      if (!(e.textContent ?? '').includes(SHY)) divided.add(e);
      for (const t of texts) divideLong(t, room - 0.4 * type, o, langOf(t.parentElement!));
      if (css.getPropertyValue('hyphens') === 'none') e.style.setProperty('hyphens', 'manual');
    }
  }
  return [...divided];
}

/** The soft hyphens put in for a long word that no line ends at go out again: a PDF reader would copy each as a space.
 *  (A set line draws its hyphen itself.) */
function sweepHyphens(blocks: Element[]): void {
  const r = document.createRange();
  // (the letters of two close lines overlap, and the first one after a break has a place at the end of the line above too)
  const below = (a: DOMRect, b: DOMRect) => b.bottom > a.bottom + a.height / 4;
  for (const e of blocks) {
    const texts: Text[] = [], walker = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) texts.push(n);
    const at = (t: Text, i: number) => { r.setStart(t, i); r.setEnd(t, i + 1); return r.getBoundingClientRect(); };
    const idle: Array<[Text, number]> = [];
    for (const t of texts) {
      const set = t.parentElement!.closest('.bk-l');
      for (let i = t.data.indexOf(SHY); i >= 0; i = t.data.indexOf(SHY, i + 1)) {
        if (set || !i || i + 1 >= t.data.length || !below(at(t, i - 1), at(t, i + 1))) idle.push([t, i]);
      }
    }
    for (const [t, i] of idle.reverse()) t.deleteData(i, 1);
  }
}
const SHY = '\u00ad';

function divideLong(t: Text, room: number, o: TypesetOptions, h: Hyphenator | null): void {
  const r = document.createRange();
  const wide = (a: number, b: number): boolean => {
    r.setStart(t, a); r.setEnd(t, b);
    return Array.from(r.getClientRects()).some((q) => q.width > room);
  };
  const cuts: Array<[number, boolean]> = [];
  for (const m of t.data.matchAll(/[^ \t\n\r\f]+/g)) {
    if (m[0].includes(SHY) || !wide(m.index, m.index + m[0].length)) continue;
    for (const [q, hyphen] of longWordBreaks(m[0], h, o, (a, b) => wide(m.index + a, m.index + b))) cuts.push([m.index + q, hyphen]);
  }
  for (const [q, hyphen] of cuts.reverse()) {
    if (hyphen) t.insertData(q, SHY);
    else t.splitText(q).before(document.createElement('wbr'));
  }
}

/** What makes a section wider than its page, if anything does. Bare backdrops alone may be cut at the page's edge, where
 *  they stop being painted anyway: with those away nothing may stand out on either side, whatever it is (text, a
 *  picture, what a style writes there). Else its width without them. */
function tooWide(el: Element, g: Geometry, rtl: boolean): 'backdrop' | number | null {
  const most = Math.ceil(g.width) + BLEED;
  if (el.scrollWidth <= most) return null;
  const box = el.getBoundingClientRect(), out = BLEED + 0.5;
  const over = all(el, '*').filter((x) => { const r = x.getBoundingClientRect(); return rtl ? r.left < box.right - g.width - out : r.right > box.left + g.width + out; });
  const bare = over.filter((x) => getComputedStyle(x).position === 'absolute' && !(x.textContent ?? '').trim() && !(x instanceof HTMLImageElement) && !x.firstElementChild) as HTMLElement[];
  // (put back as it was written: spreads.mjs reads an opening's art out of this very attribute)
  const was = bare.map((x) => x.getAttribute('style'));
  for (const x of bare) x.style.display = 'none';
  const width = el.scrollWidth;
  const clear = bare.length > 0 && bare.length === over.length && width <= most && !textOutside(el, g.width, out).length;
  bare.forEach((x, k) => { if (was[k] === null) x.removeAttribute('style'); else x.setAttribute('style', was[k]!); });
  return clear ? 'backdrop' : width;
}

/* ------------------------------ the whole document ------------------------------ */

export function typeset(req: Request): Report {
  const t0 = performance.now();
  const o = typesetOptions(req.options);
  const report: Report = { off: null, css: '', sections: [], left: [], blanks: [], starts: {}, stats: { lines: 0, justified: 0, over15: 0, over2: 0, hyphens: 0, paragraphs: 0, kept: 0, reset: 0, uneven: 0, short: 0 } };
  const off = (why: string): Report => { report.off = why; return report; };
  const root = rootOf();
  const body = Array.from(root.children).find((e) => e instanceof HTMLBodyElement) as HTMLElement | undefined;
  if (!body) return off('no-body');
  const g = pageGeometry();
  tailRange = document.createRange();
  if (typeof g === 'string') return off(g);
  if (!g.hang) o.hang = 0; // no room beside the text for what hangs
  const bodyCss = getComputedStyle(body);
  if (bodyCss.writingMode !== 'horizontal-tb') return off('writing-mode:' + bodyCss.writingMode);
  const lang = root.lang || '';
  const foreign = bookScript(body);
  if (foreign) return off('script:' + foreign);
  const words = new Hyphenators(req.patterns ?? {});

  // one tall column to a section, as wide as the page's text; every section holds its own margins, as a fresh page does.
  // All of them stand at the top, one over the other: a place is told to a 64th of a pixel only above 2^18 of them, and
  // below that a long book's page could end a line elsewhere than the same section set alone
  const sheet = document.createElement('style');
  sheet.textContent = typesetCss({ ...g, hang: false }) + `\nhtml { width: ${g.width}px !important; } body { width: ${g.width}px !important; margin: 0 !important; padding: 0 !important; }
body { display: grid !important; grid-template-columns: ${g.width}px !important; align-items: start !important; }
body > section { display: flow-root; grid-area: 1 / 1; min-width: 0; }`;
  root.append(sheet);
  const native = new NativeHyphens(body);
  const firsts = firstsOf();
  const longOf = (el: Element): Hyphenator | null => {
    const tag = (el.closest('[lang]') as HTMLElement | null)?.lang || lang;
    return words.for(tag) ?? (tag ? native.for(tag) : null);
  };
  const langOf = (el: Element): Hyphenator | null => (o.hyphens.on ? longOf(el) : null);
  if (o.hyphens.on) learnWords(body, new Set(req.sections.filter((s) => !s.skip).map((s) => s.id)), (tag) => !words.for(tag), lang, native, o.hyphens.minWord);
  const m = new Measurer(body);
  const secs = new Map<string, Element>();
  for (const e of Array.from(body.children)) if (e.tagName === 'SECTION') secs.set(e.id, e);
  const read = new Map<string, Block[]>();
  const tails = new Map<string, number>();
  const undo = new Map<string, Array<() => void>>();
  const tall = new Map<string, number>();
  // anything wider than the page makes Chromium shrink the whole document to fit, and every set line with it: what each
  // section is as it was given, for those that stay that way
  const given = new Map<string, 'backdrop' | number>();
  const divided = new Map<string, Element[]>();
  const rtl = bodyCss.direction === 'rtl';
  for (const s of req.sections) {
    const el = secs.get(s.id);
    if (!el) continue;
    tall.set(s.id, el.getBoundingClientRect().height);
    const w = tooWide(el, g, rtl);
    if (w) given.set(s.id, w);
  }
  // read (and compose) every section first: nothing is written while anything is still being measured
  for (const s of req.sections) {
    const el = secs.get(s.id);
    if (s.skip || !el) { report.left.push({ id: s.id, reason: s.skip || 'missing' }); continue; }
    try {
      if (!FORCE.test(getComputedStyle(el).breakBefore) && el !== body.querySelector('section')) throw new Unsupported('runs-on');
      if (g.odd.length && [el, ...all(el, '*')].some((x) => g.odd.includes(getComputedStyle(x).getPropertyValue('page')))) throw new Unsupported('page-size');
      if (s.notes) {
        if (s.notes.heights.some((h) => h == null)) throw new Unsupported('note');
        for (const x of atFoot(el, s.notes.notes)) x.style.display = 'none';
      }
      // a title is never divided, unless one word of it is wider than the line (holdLongWords)
      for (const x of all(el, 'h1, h2, h3, h4, h5, h6, .chapter-subtitle') as HTMLElement[]) if (getComputedStyle(x).getPropertyValue('hyphens') === 'auto') x.style.setProperty('hyphens', 'manual');
      divided.set(s.id, holdLongWords(el, g, o, longOf));
      if (typeof tooWide(el, g, rtl) === 'number') throw new Unsupported('wide');
      const reader = new Reader(el, g, o, m, langOf, new Set(s.notes ? s.notes.refs : []), firsts);
      read.set(s.id, reader.read());
      tails.set(s.id, reader.tail);
      undo.set(s.id, reader.undo);
    } catch (e) {
      // (a fault of the engine's own costs the book that one section)
      if (!(e instanceof Unsupported)) console.error('typeset: ' + s.id, e);
      report.left.push(e instanceof Unsupported ? { id: s.id, reason: e.message } : { id: s.id, reason: 'error', detail: String((e as Error)?.stack ?? e).slice(0, 300) });
    }
  }
  m.done();
  native.done();
  // neither patterns here nor a dictionary in the browser: no word is divided, and the rest is done all the same
  if (bodyCss.getPropertyValue('hyphens') === 'auto' && o.hyphens.on && !words.for(lang) && !native.divided.has(lang)) report.undivided = lang.replace(/[^\w-]/g, '').slice(0, 12) || 'none';
  // a section after one that runs on below another shares its page: neither is set
  const t1 = performance.now();
  const pitch = commonPitch([...read.values()]) || num(bodyCss.lineHeight);
  let next = req.side === 'verso' ? 1 : 0; // the page the next section starts on
  for (const s of req.sections) {
    if (!secs.has(s.id)) continue;
    let start = next;
    if ((s.start === 'recto' && start % 2 === 1) || (s.start === 'verso' && start % 2 === 0)) { start += 1; report.blanks.push(s.id); }
    report.starts[s.id] = start;
    const blocks = read.get(s.id);
    if (!blocks) { next = start + (s.pages ?? Math.max(1, Math.ceil((tall.get(s.id)! - 1) / g.height))); continue; }
    const el = secs.get(s.id)!;
    const items = blocks.map((b) => b.item);
    const room: NoteRoom | undefined = s.notes ? { heights: s.notes.heights as number[], line: s.notes.line, sep: s.notes.sep, cap: s.notes.cap } : undefined;
    const held = divided.get(s.id)!, text = held.length ? el.textContent!.replaceAll(SHY, '') : el.textContent;
    const scaled: Scaled[] = [];
    let paged: Paged | null = null, bad: { reason: string; detail: string } | null = null;
    try {
      paged = o.pages.on ? paginate(items, { height: g.height, pitch, verso: start % 2 === 1, tail: tails.get(s.id), notes: room }, o) : null;
      if (paged) { write(blocks, paged, g, o, report.stats, scaled); sweepHyphens(held); bad = check(el, blocks, paged, g, text) ?? (typeof tooWide(el, g, rtl) === 'number' ? { reason: 'wide', detail: '' } : null); }
    } catch (e) {
      bad = { reason: 'error', detail: String((e as Error)?.stack ?? e).slice(0, 300) };
    }
    if (!paged && !bad) { report.left.push({ id: s.id, reason: 'pages' }); next = start + (s.pages ?? 1); continue; }
    if (!paged || bad || paged.pages[paged.pages.length - 1].notes?.carry.length) { report.left.push({ id: s.id, reason: bad?.reason ?? 'long-note', detail: bad?.detail }); next = start + (s.pages ?? paged?.pages.length ?? 1); continue; }
    for (const f of undo.get(s.id)!) f();
    if (s.notes) for (const x of atFoot(el, s.notes.notes)) { x.style.removeProperty('display'); if (!x.getAttribute('style')) x.removeAttribute('style'); }
    paged.pages.forEach((p, k) => {
      if (p.short && !p.open) report.stats.short += 1;
      const right = paged.pages[k + 1];
      if ((start + k) % 2 === 1 && right && !right.open && !p.open && !(p.notes && p.notes.area) && !(right.notes && right.notes.area) && Math.abs(right.short - p.short) > 0.05) report.stats.uneven += 1;
    });
    const refPages: number[] = [];
    if (s.notes) paged.pages.forEach((p, k) => {
      const to = paged.pages[k + 1], a = countRefs(items, paged, p.item, p.line), b = to ? countRefs(items, paged, to.item, to.line) : s.notes!.refs.length;
      for (let r = a; r < b; r++) refPages[r] = k;
    });
    report.sections.push({ id: s.id, ...pack(el.outerHTML), pages: paged.pages.length, start, refPages, scaled: placed(scaled, blocks, paged, el), notes: paged.pages.map((p) => p.notes) });
    next = start + paged.pages.length;
  }
  // a bare backdrop is cut at the page's edge. A section left as it was that is too wide is made as much smaller as
  // Chromium would have made the whole book: it alone prints as it does today
  const set = new Set(report.sections.map((s) => s.id));
  const wide: string[] = [], small: string[] = [];
  for (const [id, el] of secs) {
    const w = set.has(id) ? tooWide(el, g, rtl) : given.get(id);
    if (w === 'backdrop') wide.push(id);
    else if (w && !set.has(id)) small.push(`body > section#${CSS.escape(id)} { zoom: ${(Math.floor((g.width / w) * 1e4) / 1e4).toFixed(4)}; }`);
  }
  sheet.remove();
  report.css = typesetCss({ ...g, hang: o.hang > 0 });
  // (cut past what hangs: Chromium prints as if there were no overflow-clip-margin, and a hanging comma was lost)
  if (wide.length) report.css += '\n' + wide.map((id) => 'body > section#' + CSS.escape(id)).join(',') + ` { overflow-x: clip; margin-inline: -${BLEED}px; padding-inline: ${BLEED}px; }`;
  if (small.length) report.css += '\n' + small.join('\n');
  report.margins = [g.left.start, g.right.start, g.top];
  report.stats.readMs = Math.round(t1 - t0);
  report.stats.setMs = Math.round(performance.now() - t1);
  return report;
}

/** The pictures stay out of what is handed back: a book can hold 50 MB of them. */
export const LONG_DATA = /data:[^"'()\s<>]{2000,}/g;
function pack(html: string): { html: string; packed: number } {
  let packed = 0;
  return { html: html.replace(LONG_DATA, () => '\ue000' + packed++ + '\ue000'), packed };
}

/** What leaves the list at a section's end for the feet of its pages: the whole list, or only those notes where it holds others too. */
function atFoot(el: Element, ids: string[]): HTMLElement[] {
  return (all(el, '.endnotes.fn-page') as HTMLElement[]).flatMap((x) => {
    const own = all(x, '.endnote') as HTMLElement[], go = own.filter((n) => ids.includes(n.id));
    return go.length === own.length ? [x] : go;
  });
}

function countRefs(items: Item[], paged: Paged, item: number, line: number): number {
  let n = 0;
  for (let i = 0; i < item; i++) n += (items[i].variants[0].notes ?? []).reduce((a, b) => a + b, 0);
  if (line) n += (items[item].variants[paged.chosen[item]].notes ?? []).slice(0, line).reduce((a, b) => a + b, 0);
  return n;
}

function write(blocks: Block[], paged: Paged, g: Geometry, o: TypesetOptions, stats: Record<string, number>, scaled: Scaled[]): void {
  const inside = new Map<number, number[]>();
  for (const p of paged.pages) if (p.line) inside.set(p.item, (inside.get(p.item) ?? []).concat([p.line]));
  const give = new Map<number, number>();
  // (Chromium cuts a space down to a 64th of a pixel: what one loses the next one on the page gets)
  for (const p of paged.pages) {
    let lost = 0;
    for (const x of p.give) {
      const want = blocks[x.item].margin + x.by + lost, got = Math.floor(want * 64 + 1e-6) / 64;
      lost = want - got;
      give.set(x.item, got);
    }
  }
  // the spaces first: they are read from the markup as it was
  for (const [i, to] of give) setSpace(blocks[i], to);
  paged.pages.forEach((p, k) => {
    if (!k || p.line || blocks[p.item].item.breakBefore === 'page') return;
    const b = blocks[p.item];
    if (b.lead) {
      const d = document.createElement('div');
      d.className = 'bk-b bk-p';
      d.setAttribute('aria-hidden', 'true');
      b.lead.before(d);
    } else b.opens[0].classList.add('bk-p');
    setSpace(b, 0);
  });
  blocks.forEach((b, i) => {
    const cuts = inside.get(i) ?? [];
    if (b.kind === 'para') {
      const s = b.para!.settings[paged.chosen[i]];
      let best = b.para!.settings[0];
      for (const x of b.para!.settings) if (x.cost < best.cost) best = x;
      stats.paragraphs += 1;
      if (s !== best) stats.reset += 1;
      writePara(b, s, new Set(cuts), o.hang > 0, stats, scaled);
    } else if (b.kind === 'kept') { stats.kept += 1; if (cuts.length) writeKept(b, cuts); }
  });
}

/** What was written, held against what was meant: the text unchanged, every page as deep as planned and no deeper
 *  than the page. Returns why the section must be left alone, or null. */
function check(el: Element, blocks: Block[], paged: Paged, g: Geometry, text: string | null): { reason: string; detail: string } | null {
  if (el.textContent !== text && el.textContent!.replaceAll(SHY, '') !== text) return { reason: 'text', detail: '' };
  const lineOf = (b: Block, line: number, end: boolean): DOMRect => {
    if (!line && !end) return b.opens[0].getBoundingClientRect();
    const kids = b.el.children;
    if (b.kind === 'para') return kids[end ? line - 1 : line].getBoundingClientRect();
    return b.el.getBoundingClientRect();
  };
  const name = (b: Block): string => `${b.kind} ${b.el.tagName.toLowerCase()}.${(b.el.getAttribute('class') ?? '').split(/\s+/)[0]}`;
  // a line that is drawn wider than it was measured runs out of its paragraph: past the page, letters would be lost.
  // (The room kept for what hangs is printed: a last line's full stop may stand there)
  for (const b of blocks) {
    if (b.kind !== 'para') continue;
    for (const s of Array.from(b.el.children)) if (s.scrollWidth > s.clientWidth + BLEED) return { reason: 'width', detail: `${name(b)}: ${s.scrollWidth} in ${s.clientWidth}: ${(s.textContent ?? '').slice(0, 60)}` };
  }
  const moved = order(el, blocks);
  if (moved) return { reason: 'order', detail: moved };
  for (let k = 0; k < paged.pages.length; k++) {
    const p = paged.pages[k], to = paged.pages[k + 1];
    const b = blocks[p.item];
    if (p.line && b.kind !== 'para') continue; // a kept paragraph's part: its lines are the browser's own
    const sink = !p.line && b.item.sink ? b.margin + (p.give.find((x) => x.item === p.item)?.by ?? 0) : 0;
    const top = lineOf(b, p.line, false).top - sink - (p.line || b.item.sink ? 0 : b.thead);
    const last = to ? blocks[to.line ? to.item : to.item - 1] : blocks[blocks.length - 1];
    if (to && to.line && last.kind !== 'para') continue;
    const bottom = to && to.line ? lineOf(last, to.line, true).bottom : last.closes[0].getBoundingClientRect().bottom;
    // (what a divided box wears again on every page is not there yet)
    const worn = (p.line ? b.item.splitHead : b.item.sink ? 0 : b.again - b.thead) + (to ? (to.line ? last.item.splitFoot : blocks[to.item].under) : 0);
    const deep = bottom - top + worn, room = g.height - (p.notes ? p.notes.area : 0);
    const said = () => `page ${k + 1} of ${paged.pages.length}: ${deep.toFixed(1)} in ${room.toFixed(1)}, planned ${p.depth.toFixed(1)}; from ${name(b)} to ${name(last)}`;
    if (deep > room + 0.5) return { reason: 'overflow', detail: said() };
    if (to && Math.abs(deep - p.depth) > 1.5) return { reason: 'depth', detail: said() };
  }
  return null;
}

/** Runs of right-to-left words, of other words, of digits; or one sign, or marks that stand on none of these (after a
 *  space, or in an element of their own). */
const RUNS = /(?:(?=[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff\u{10800}-\u{10fff}\u{1e800}-\u{1efff}])\p{L}[\p{M}\u200c\u200d]*[ \t\n]*)+|(?:(?![\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff\u{10800}-\u{10fff}\u{1e800}-\u{1efff}])\p{L}[\p{M}\u200c\u200d]*[ \t\n]*)+|(?:\p{Nd}\p{M}*)+|[^\s\u00ad\u200b-\u200f]\p{M}*/gu;

/** The first line whose characters do not stand in the order the browser gives them in the undivided paragraph, or null.
 *  Every paragraph with letters written from right to left is laid out once more beside its lines, whole and as it was
 *  given, broken at the same places: the browser's own reading of it, not the one the lines were made from. */
function order(el: Element, blocks: Block[]): string | null {
  // (a line that can only come out one way needs no second opinion: in a novel in Arabic or Hebrew that is most of them)
  const asked = new Set<Element>();
  const paras = blocks.filter((b) => {
    if (!b.para?.bidi) return false;
    let any = false;
    for (const l of Array.from(b.el.children)) if (!oneWay(l.textContent!, b.para.bidi.base) || l.querySelector('.bk-d')) { asked.add(l); any = true; }
    return any;
  });
  if (!paras.length) return null;
  const host = document.createElement('div');
  host.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;overflow:hidden;contain:strict;visibility:hidden';
  // a drop cap is no part of its line's order: it stands at the edge, and in no width at all it goes below the quotation
  // mark that comes before it. It stays in the copy, where the browser reads the line around it, and is not asked for
  const aside = new WeakSet<Node>();
  const whole = paras.map((b) => {
    const c = b.el.cloneNode(true) as HTMLElement, own = all(b.el, '*');
    all(c, '*').forEach((e, k) => { if (b.para!.bidi!.out.has(own[k])) aside.add(e).add(own[k]); });
    c.style.cssText += `;display:block;position:static;width:0;margin:0;padding:0;text-indent:0;text-align:start;direction:${b.para!.bidi!.base ? 'rtl' : 'ltr'}`;
    for (const s of all(c, '.bk-d')) s.replaceWith(...Array.from(s.childNodes));
    for (const s of all(c, '.bk-h, .bk-m')) s.classList.remove('bk-h', 'bk-m');
    for (const s of Array.from(c.children)) {
      (s as HTMLElement).className = '';
      (s as HTMLElement).style.cssText = 'display:inline;white-space:nowrap';
      if (s.nextSibling) s.after(document.createElement('wbr'));
    }
    host.append(c);
    return c;
  });
  el.append(host);
  const range = document.createRange();
  /** Where the first and the last character stand of every run of words of one direction and every number, and every
   *  sign: within such a run nothing can change places without its two ends changing. */
  const places = (line: Element): number[] => {
    const out: number[] = [], w = document.createTreeWalker(line, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, (n) => (n.nodeType === 3 ? NodeFilter.FILTER_ACCEPT : aside.has(n) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP));
    const at = (n: Text, x: number, y: number): void => {
      range.setStart(n, x); range.setEnd(n, y);
      const r = range.getBoundingClientRect();
      out.push(r.width ? r.left + r.width / 2 : NaN);
    };
    for (let n = w.nextNode() as Text | null; n; n = w.nextNode() as Text | null) {
      for (const m of n.data.matchAll(RUNS)) {
        const run = m[0].trimEnd(), [first] = /^.\p{M}*/su.exec(run)!;
        at(n, m.index, m.index + first.length);
        if (first.length < run.length) at(n, m.index + /\P{M}\p{M}*$/su.exec(run)!.index, m.index + run.length);
      }
    }
    return out;
  };
  try {
    for (let i = 0; i < paras.length; i++) {
      const lines = Array.from(paras[i].el.children), as = Array.from(whole[i].children).filter((x) => x.tagName !== 'WBR');
      for (let k = 0; k < lines.length; k++) {
        if (!asked.has(lines[k])) continue;
        const got = places(lines[k]), want = places(as[k]);
        const by = want.map((_, j) => j).filter((j) => !Number.isNaN(want[j]) && !Number.isNaN(got[j])).sort((x, y) => want[x] - want[y]);
        if (got.length !== want.length || by.some((j, m) => m > 0 && got[j] < got[by[m - 1]] - 0.3 && want[j] > want[by[m - 1]] + 0.3)) return `line ${k + 1} of ${lines.length}: ${(lines[k].textContent ?? '').slice(0, 80)}`;
      }
    }
    return null;
  } finally { host.remove(); }
}

/** Where the scaled lines stand on their pages. */
function placed(scaled: Scaled[], blocks: Block[], paged: Paged, el: Element): number[][] {
  if (!scaled.length) return [];
  const cut = new Map<number, number>(); // a kept paragraph's parts: the pages that start inside it, in order
  const tops = paged.pages.map((p) => {
    const b = blocks[p.item];
    if (!p.line) return b.opens[0].getBoundingClientRect().top - (b.item.sink ? b.margin + (p.give.find((x) => x.item === p.item)?.by ?? 0) : 0) - b.again;
    const n = (cut.get(p.item) ?? 0) + 1;
    cut.set(p.item, n);
    return b.el.children[b.kind === 'para' ? p.line : n].getBoundingClientRect().top - b.item.splitHead;
  });
  const left = el.getBoundingClientRect().left;
  const cent = (v: number) => Math.round(v * 100) / 100;
  let k = 0;
  return scaled.map((s) => {
    const r = s.span.getBoundingClientRect();
    while (k && r.top < tops[k] - 1) k -= 1;
    while (k + 1 < tops.length && r.top >= tops[k + 1] - 1) k += 1;
    return [k, cent(r.left - left + s.x), cent(r.top - tops[k]), cent(r.bottom - tops[k]), cent(s.room), Math.round(s.by * 1e5) / 1e5];
  });
}

/** The browser's own word division, for a language there are no patterns for here: a word laid out in no width at all
 *  breaks everywhere the browser would divide it. A browser without a dictionary for the language divides nothing. */
class NativeHyphens {
  private host = document.createElement('div');
  private made = new Map<string, Hyphenator>();
  private known = new Map<string, Map<string, number[]>>();
  private range = document.createRange();
  /** The languages a word was divided in. */
  divided = new Set<string>();
  constructor(root: Element) {
    this.host.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;overflow:hidden;visibility:hidden';
    root.append(this.host);
  }
  done(): void { this.host.remove(); }
  for(tag: string): Hyphenator {
    let h = this.made.get(tag);
    if (h) return h;
    const known = this.of(tag);
    h = (word) => {
      if (!known.has(word)) this.learn(tag, [word]);
      return known.get(word)!;
    };
    this.made.set(tag, h);
    return h;
  }
  private of(tag: string): Map<string, number[]> {
    let k = this.known.get(tag);
    if (!k) this.known.set(tag, k = new Map());
    return k;
  }
  /** Where these words divide, many at once: a layout for each word took longer than all the rest of the setting. */
  learn(tag: string, words: Iterable<string>): void {
    const known = this.of(tag), todo = Array.from(new Set(words)).filter((w) => !known.has(w));
    for (let i = 0; i < todo.length; i += 500) this.lay(tag, todo.slice(i, i + 500), known);
  }
  private lay(tag: string, words: string[], known: Map<string, number[]>): void {
    const set = (word: string, width: string): Text => {
      const box = document.createElement('div'), text = document.createTextNode(word);
      box.style.width = width;
      box.append(text);
      sheet.append(box);
      return text;
    };
    let sheet = document.createElement('div');
    const fresh = () => {
      sheet.remove();
      sheet = document.createElement('div');
      sheet.lang = tag;
      sheet.style.cssText = 'position:absolute;width:0;margin:0;padding:0;text-indent:0;white-space:normal;hyphens:auto;font:16px/32px serif;letter-spacing:0;text-align:start';
    };
    const rect = (t: Text, i: number): DOMRect | undefined => {
      this.range.setStart(t, i); this.range.setEnd(t, i + 1);
      return Array.from(this.range.getClientRects()).filter((x) => x.width > 0).pop();
    };
    fresh();
    const narrow = words.map((w) => set(w, '0'));
    this.host.append(sheet);
    const split: Array<{ word: string; at: number[] }> = [];
    words.forEach((word, n) => {
      const at: number[] = [], t = narrow[n];
      known.set(word, at);
      if (t.parentElement!.getBoundingClientRect().height < 48) return; // one line: not divided
      let top = NaN;
      for (let i = 0; i < word.length; i++) {
        const q = rect(t, i);
        if (!q) continue;
        if (q.top > top + 16) at.push(i);
        top = q.top;
      }
      if (at.length) split.push({ word, at });
    });
    if (split.length) this.divided.add(tag);
    // The browser never divides after the first letter of what is left of a word, so on lines this narrow a syllable of
    // one letter hides the place after it: that place shows on a line with room for the word up to there
    const hidden = (word: string, at: number[], i: number) => i < word.length - 1 && !at.includes(i) && !/[\p{M}\u200c\u200d]/u.test(word[i]);
    let ask = split.flatMap(({ word, at }) => at.filter((p) => hidden(word, at, p + 1)).map((p) => ({ word, at, i: p + 1 })));
    while (ask.length) {
      fresh();
      const whole = new Map<string, Text>();
      for (const { word } of ask) if (!whole.has(word)) whole.set(word, set(word, 'max-content'));
      this.host.append(sheet);
      const room = ask.map(({ word, i }) => { const t = whole.get(word)!, q = rect(t, i); return q ? q.left - t.parentElement!.getBoundingClientRect().left : 0; });
      fresh();
      const tried = ask.map(({ word }, n) => set(word, room[n] + 8 + 'px')); // (8: the hyphen's width and a little)
      this.host.append(sheet);
      ask = ask.filter(({ at, i }, n) => {
        const q = rect(tried[n], i), before = rect(tried[n], i - 1);
        if (!(room[n] > 0 && q && before && q.top > before.top + 16)) return false;
        at.push(i);
        return true;
      }).map(({ word, at, i }) => ({ word, at, i: i + 1 })).filter(({ word, at, i }) => hidden(word, at, i));
    }
    sheet.remove();
    for (const { at } of split) at.sort((x, y) => x - y);
  }
}

/** Hands over the words of every language there are no patterns for in one go, before anything is read. */
function learnWords(body: HTMLElement, ids: Set<string>, wanted: (tag: string) => boolean, lang: string, native: NativeHyphens, least: number): void {
  const lists = new Map<string, Set<string>>();
  for (const sec of Array.from(body.children)) {
    if (!ids.has(sec.id)) continue;
    const w = document.createTreeWalker(sec, NodeFilter.SHOW_TEXT);
    let from: Element | null = null, list: Set<string> | null = null;
    for (let n = w.nextNode() as Text | null; n; n = w.nextNode() as Text | null) {
      const el = n.parentElement!;
      if (el !== from) {
        from = el;
        const tag = (el.closest('[lang]') as HTMLElement | null)?.lang || lang;
        list = null;
        if (tag && wanted(tag) && getComputedStyle(el).getPropertyValue('hyphens') === 'auto') { list = lists.get(tag) ?? new Set(); lists.set(tag, list); }
      }
      if (list) for (const m of n.data.matchAll(/\p{L}[\p{L}\p{M}\u200c\u200d]*/gu)) if (m[0].length >= least) list.add(m[0]);
    }
  }
  for (const [tag, list] of lists) native.learn(tag, list);
}

/** The script most of the book is written in, when the engine does not set it yet. */
function bookScript(body: HTMLElement): string | null {
  const w = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  let latin = 0;
  const other = new Map<string, number>();
  for (let n = w.nextNode() as Text | null; n; n = w.nextNode() as Text | null) {
    const len = n.data.trim().length;
    if (!len) continue;
    const s = foreignScript(n.data);
    if (s) other.set(s, (other.get(s) ?? 0) + len); else latin += len;
  }
  let top = '', most = 0;
  for (const [k, v] of other) if (v > most) { most = v; top = k; }
  return most > 0.2 * (latin + most) ? top : null;
}
