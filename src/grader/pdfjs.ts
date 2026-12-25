import type { Box, FontFact, Glyph, PageGlyphs } from './types.js';

/**
 * Reads a page's letters out of pdf.js: where each one stands, how wide the font says it is, how big it is drawn.
 *
 * It walks pdf.js's operator list the way its canvas does (CanvasGraphics.showText in pdf.js 6.4.299) instead of calling
 * getTextContent, because getTextContent hands over whole strings with a single width: the spaces inside are lost, and the
 * spaces are what the grader measures. The types below name only what is read here, so this file needs no pdf.js import
 * and runs the same in Node and in a browser.
 */
export interface PdfjsPage {
  view: ArrayLike<number>;
  getViewport(o: { scale: number }): { width: number; height: number; transform: ArrayLike<number> };
  getOperatorList(o?: { annotationMode?: number }): Promise<{ fnArray: ArrayLike<number>; argsArray: ArrayLike<unknown> }>;
  commonObjs: { get(id: string): unknown };
  objs?: unknown;
  cleanup(): unknown;
}
export type PdfjsOps = Readonly<Record<string, number>>;

interface PdfjsGlyph {
  unicode?: string;
  width?: number;
  isSpace?: boolean;
}
interface PdfjsFont {
  name?: string;
  fontMatrix?: ArrayLike<number>;
  vertical?: boolean;
  isType3Font?: boolean;
}

type M = [number, number, number, number, number, number];
const mul = (m: M, n: ArrayLike<number>): M => [
  m[0] * n[0]! + m[2] * n[1]!,
  m[1] * n[0]! + m[3] * n[1]!,
  m[0] * n[2]! + m[2] * n[3]!,
  m[1] * n[2]! + m[3] * n[3]!,
  m[0] * n[4]! + m[2] * n[5]! + m[4],
  m[1] * n[4]! + m[3] * n[5]! + m[5],
];
const boxOf = (m: M, x0: number, y0: number, x1: number, y1: number): Box => {
  const xs = [m[0] * x0 + m[2] * y0, m[0] * x1 + m[2] * y0, m[0] * x0 + m[2] * y1, m[0] * x1 + m[2] * y1];
  const ys = [m[1] * x0 + m[3] * y0, m[1] * x1 + m[3] * y0, m[1] * x0 + m[3] * y1, m[1] * x1 + m[3] * y1];
  return { x0: Math.min(...xs) + m[4], x1: Math.max(...xs) + m[4], y0: Math.min(...ys) + m[5], y1: Math.max(...ys) + m[5] };
};

/** The fonts met so far, shared by all the pages of a document so each keeps one number. */
export class FontTable {
  readonly facts: FontFact[] = [];
  private ids = new Map<string, number>();
  id(ref: string, font: PdfjsFont): number {
    const have = this.ids.get(ref);
    if (have !== undefined) return have;
    const n = this.facts.length;
    this.ids.set(ref, n);
    this.facts.push({ name: (font.name ?? '').replace(/^[A-Z]{6}\+/, ''), space: null });
    return n;
  }
}

interface State {
  ctm: M;
  font: number;
  size: number;
  dir: number;
  width: number;
  wMul: number;
  turnedFont: boolean;
  cs: number;
  ws: number;
  hs: number;
  leading: number;
  rise: number;
  mode: number;
  white: boolean;
}

const WHITE = /^#f{3,8}$/i;

export async function readPdfjsPage(page: PdfjsPage, OPS: PdfjsOps, fonts: FontTable): Promise<PageGlyphs> {
  const view = page.getViewport({ scale: 1 });
  const list = await page.getOperatorList({ annotationMode: 0 }); // 0: no form fields, links or comments
  const base = Array.from(view.transform) as M;
  const glyphs: Glyph[] = [];
  const pictures: Box[] = [];
  let hidden = 0;

  let s: State = {
    ctm: base, font: -1, size: 0, dir: 1, width: 0, wMul: 0.001, turnedFont: false,
    cs: 0, ws: 0, hs: 1, leading: 0, rise: 0, mode: 0, white: false,
  };
  const stack: State[] = [];
  let tm: M = [1, 0, 0, 1, 0, 0];
  let x = 0, y = 0, lineX = 0, lineY = 0;

  const save = () => { stack.push(s); s = { ...s }; };
  const restore = () => { s = stack.pop() ?? s; };
  const move = (dx: number, dy: number) => { x = lineX += dx; y = lineY += dy; };
  const setFont = (ref: string, size: number) => {
    let font: PdfjsFont;
    try {
      font = (page.commonObjs.get(ref) as PdfjsFont | null) ?? {};
    } catch {
      font = {}; // a font pdf.js could not load: its letters still have places and widths
    }
    const fm = font.fontMatrix;
    s.dir = size < 0 ? -1 : 1;
    s.wMul = fm ? fm[0]! : 0.001;
    // A Type 3 font draws its letters in a space of its own, so "size 1" can be any size. Its matrix says which, as long
    // as its em is 1000 of its units; when it is not, the size comes out implausible and measure.ts refuses the file.
    s.size = Math.abs(size) * (font.isType3Font && fm ? Math.abs(fm[3]! || fm[0]!) * 1000 : 1);
    s.width = Math.abs(size);
    s.font = fonts.id(ref, font);
    s.turnedFont = !!font.vertical;
  };

  const show = (run: ArrayLike<PdfjsGlyph | number | null>) => {
    const hs = s.hs * s.dir;
    const m = mul(s.ctm, tm);
    const scaleX = Math.hypot(m[0], m[1]);
    // upright height: a slanted matrix (an italic made from the roman) leans the letters, it does not make them taller
    const scaleY = scaleX ? Math.abs(m[0] * m[3] - m[1] * m[2]) / scaleX : 0;
    const sizeY = scaleY * s.size;
    const turned = s.turnedFont || Math.abs(m[1]) > 0.02 * scaleX || m[0] * hs < 0 || m[3] > 0;
    // Tz, a stretched text matrix (pdfTeX's font expansion) and a stretched page all widen the letters alike
    const sx = scaleY ? (scaleX * s.hs) / scaleY : 1;
    for (let i = 0; i < run.length; i++) {
      const g = run[i];
      if (g == null) continue;
      if (typeof g === 'number') { x -= (g * s.width * hs) / 1000; continue; }
      const adv = (g.width ?? 0) * s.wMul * s.width;
      const c = g.unicode ?? '';
      if ((c === ' ' || c === '\u00a0') && adv > 0 && s.width > 0 && s.font >= 0) {
        const f = fonts.facts[s.font]!;
        if (f.space === null) f.space = ((adv * scaleX) / sizeY);
      }
      const px = m[0] * x + m[2] * (y + s.rise) + m[4];
      const py = m[1] * x + m[3] * (y + s.rise) + m[5];
      if (s.mode === 3 || s.mode === 7) hidden++;
      else if (px > -2 && px < view.width + 2 && py > -2 && py < view.height + 2) {
        glyphs.push(turned
          ? { c, x: px, y: py, w: adv * scaleX, size: sizeY, font: s.font, turned }
          : { c, x: px, y: py, w: adv * scaleX * s.hs, size: sizeY, font: s.font, sx });
      }
      x += (adv + (g.isSpace ? s.ws : 0) + s.cs) * hs;
    }
  };

  /** A picture over most of the page hides whatever text was drawn before it (some OCR files are made this way). */
  const picture = (b: Box) => {
    const c = { x0: Math.max(0, b.x0), y0: Math.max(0, b.y0), x1: Math.min(view.width, b.x1), y1: Math.min(view.height, b.y1) };
    if (c.x1 <= c.x0 || c.y1 <= c.y0) return;
    pictures.push(c);
    if ((c.x1 - c.x0) * (c.y1 - c.y0) > 0.8 * view.width * view.height && glyphs.length) {
      hidden += glyphs.length;
      glyphs.length = 0;
    }
  };

  const { fnArray, argsArray } = list;
  for (let i = 0; i < fnArray.length; i++) {
    const a = (argsArray[i] ?? []) as unknown[];
    switch (fnArray[i]) {
      case OPS.save: save(); break;
      case OPS.restore: restore(); break;
      case OPS.transform: s.ctm = mul(s.ctm, a as number[]); break;
      case OPS.paintFormXObjectBegin:
        save();
        if (a[0]) s.ctm = mul(s.ctm, a[0] as number[]);
        break;
      case OPS.paintFormXObjectEnd: restore(); break;
      case OPS.beginGroup: {
        save();
        const g = a[0] as { matrix?: number[] } | undefined;
        if (g?.matrix) s.ctm = mul(s.ctm, g.matrix);
        break;
      }
      case OPS.endGroup: restore(); break;
      case OPS.beginText: tm = [1, 0, 0, 1, 0, 0]; x = y = lineX = lineY = 0; break;
      case OPS.setCharSpacing: s.cs = a[0] as number; break;
      case OPS.setWordSpacing: s.ws = a[0] as number; break;
      case OPS.setHScale: s.hs = (a[0] as number) / 100; break;
      case OPS.setLeading: s.leading = -(a[0] as number); break;
      case OPS.setFont: setFont(a[0] as string, a[1] as number); break;
      case OPS.setTextRenderingMode: s.mode = a[0] as number; break;
      case OPS.setTextRise: s.rise = a[0] as number; break;
      case OPS.moveText: move(a[0] as number, a[1] as number); break;
      case OPS.setLeadingMoveText: s.leading = a[1] as number; move(a[0] as number, a[1] as number); break;
      case OPS.setTextMatrix: tm = Array.from((a.length === 6 ? a : a[0]) as ArrayLike<number>) as M; x = y = lineX = lineY = 0; break;
      case OPS.nextLine: move(0, s.leading); break;
      case OPS.showText: case OPS.showSpacedText: show(a[0] as PdfjsGlyph[]); break;
      case OPS.nextLineShowText: move(0, s.leading); show(a[0] as PdfjsGlyph[]); break;
      case OPS.nextLineSetSpacingShowText: s.ws = a[0] as number; s.cs = a[1] as number; move(0, s.leading); show(a[2] as PdfjsGlyph[]); break;
      case OPS.setGState:
        for (const [k, v] of a[0] as [string, unknown][]) if (k === 'Font') setFont((v as [string, number])[0], (v as [string, number])[1]);
        break;
      case OPS.setFillRGBColor: s.white = typeof a[0] === 'string' && WHITE.test(a[0]); break;
      case OPS.setFillGray: case OPS.setFillCMYKColor: case OPS.setFillColorN: s.white = false; break;
      case OPS.paintImageXObject: case OPS.paintInlineImageXObject: case OPS.paintImageMaskXObject: case OPS.paintSolidColorImageMask:
        picture(boxOf(s.ctm, 0, 0, 1, 1));
        break;
      case OPS.paintImageMaskXObjectGroup:
        for (const im of a[0] as { transform?: number[] }[]) if (im?.transform) picture(boxOf(mul(s.ctm, im.transform), 0, 0, 1, 1));
        break;
      case OPS.paintInlineImageXObjectGroup:
        for (const im of (a[1] ?? []) as { transform?: number[] }[]) if (im?.transform) picture(boxOf(mul(s.ctm, im.transform), 0, 0, 1, 1));
        break;
      case OPS.paintImageXObjectRepeat: {
        const [, sx, sy, at] = a as [unknown, number, number, ArrayLike<number>];
        for (let k = 0; k + 1 < at.length; k += 2) picture(boxOf(mul(s.ctm, [sx, 0, 0, sy, at[k]!, at[k + 1]!]), 0, 0, 1, 1));
        break;
      }
      case OPS.paintImageMaskXObjectRepeat: {
        const [, sx, kx, ky, sy, at] = a as [unknown, number, number, number, number, ArrayLike<number>];
        for (let k = 0; k + 1 < at.length; k += 2) picture(boxOf(mul(s.ctm, [sx, kx, ky, sy, at[k]!, at[k + 1]!]), 0, 0, 1, 1));
        break;
      }
      case OPS.constructPath: {
        // A drawing counts as a picture; a rule, a white ground and a clipping path do not.
        const mm = a[2] as ArrayLike<number> | null;
        if (!mm || a[0] === OPS.endPath || s.white) break;
        const b = boxOf(s.ctm, mm[0]!, mm[1]!, mm[2]!, mm[3]!);
        const w = b.x1 - b.x0, h = b.y1 - b.y0;
        if (w > 3 && h > 3 && w * h < 0.8 * view.width * view.height && b.x1 > 0 && b.y1 > 0 && b.x0 < view.width && b.y0 < view.height) pictures.push(b);
        break;
      }
    }
  }
  return { width: view.width, height: view.height, glyphs, pictures, hidden };
}
