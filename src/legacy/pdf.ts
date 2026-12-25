/**
 * A PDF's drawn letters, through PDF.js (the caller hands over the library: the studio already carries it).
 *
 * The text layer of a legacy PDF says Latin letters or nothing at all, so it is not used. What is kept is which code
 * of which font is drawn where, and the outline of each.
 */
import type { Glyph, GlyphShape, LegacyDocument, LegacyFont } from "./types.js";
import { Pen } from "./outline.js";

type Matrix = [number, number, number, number, number, number];
const times = (a: Matrix, b: Matrix): Matrix => [
  a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5],
];
interface PdfGlyph { originalCharCode: number; fontChar: string; unicode: string; width: number; isSpace: boolean; accent?: unknown }
interface Placed { font: string; code: number; x: number; y: number; end: number; size: number; page: number; space: boolean }

/* eslint-disable @typescript-eslint/no-explicit-any */
export async function readPdf(lib: any, data: Uint8Array): Promise<LegacyDocument> {
  const task = lib.getDocument({
    data, verbosity: 0, useWasm: false, fontExtraProperties: true, disableFontFace: true, useSystemFonts: false,
  });
  const doc = await task.promise;
  const fonts = new Map<string, LegacyFont>();
  const notes: string[] = [];
  const lines: Placed[][] = [];
  let turned = 0, type3 = 0;
  try {
    const OPS = lib.OPS;
    const byIdentity = new Map<string, LegacyFont>();
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const ops = await page.getOperatorList();
      const local = new Map<string, { font: LegacyFont; matrix: number[]; type3: boolean }>();
      const fontOf = (id: string) => {
        let f = local.get(id);
        if (f) return f;
        let raw: any = null;
        try { raw = page.commonObjs.get(id); } catch { /* not sent */ }
        const name = String(raw?.name ?? id);
        // the same font object keeps its loaded name from page to page
        const key = id + "/" + name;
        let font = byIdentity.get(key);
        if (!font) {
          font = { id: key, name: name.replace(/^[A-Z]{6}\+/, ""), shapes: new Map(), said: new Map() };
          byIdentity.set(key, font); fonts.set(key, font);
        }
        f = { font, matrix: raw?.fontMatrix ?? [0.001, 0, 0, 0.001, 0, 0], type3: !!raw?.isType3Font };
        local.set(id, f);
        return f;
      };
      const shapeOf = (id: string, g: PdfGlyph): GlyphShape => {
        const pen = new Pen();
        try {
          const p = page.commonObjs.get(`${id}_path_${g.fontChar}`)?.path as Float32Array | undefined;
          for (let i = 0; p && i < p.length; ) {
            const op = p[i++];
            if (op === 0) { pen.move(p[i], p[i + 1]); i += 2; }
            else if (op === 1) { pen.line(p[i], p[i + 1]); i += 2; }
            else if (op === 2) { pen.cubic(p[i], p[i + 1], p[i + 2], p[i + 3], p[i + 4], p[i + 5]); i += 6; }
            else if (op === 3) { pen.quad(p[i], p[i + 1], p[i + 2], p[i + 3]); i += 4; }
            else if (op === 4) pen.close();
            else break;
          }
          pen.close();
        } catch { /* a letter PDF.js could not draw stays without a shape */ }
        return { contours: pen.contours, advance: g.width / 1000 };
      };
      let ctm: Matrix = [1, 0, 0, 1, 0, 0];
      const view = page.view as number[];
      const stack: any[] = [];
      let tm: Matrix = [1, 0, 0, 1, 0, 0], lm: Matrix = [1, 0, 0, 1, 0, 0];
      let id = "", size = 1, charSpace = 0, wordSpace = 0, scale = 1, leading = 0, rise = 0;
      const placed: Placed[] = [];
      const moveText = (x: number, y: number) => { lm = times(lm, [1, 0, 0, 1, x, y]); tm = lm; };
      const show = (glyphs: (PdfGlyph | number)[]) => {
        if (!id) return;
        const f = fontOf(id);
        for (const g of glyphs) {
          if (typeof g === "number") { tm = times(tm, [1, 0, 0, 1, (-g / 1000) * size * scale, 0]); continue; }
          if (!g) continue;
          const code = g.originalCharCode;
          if (!f.font.shapes.has(code)) {
            if (f.type3) type3++;
            f.font.shapes.set(code, f.type3 ? { contours: [], advance: g.width * f.matrix[0] } : shapeOf(id, g));
            f.font.said.set(code, g.unicode ?? "");
          }
          const w = g.width * f.matrix[0] * size;
          const m = times(ctm, times(tm, [size * scale, 0, 0, size, 0, rise]));
          const adv = (w + charSpace + (g.isSpace ? wordSpace : 0)) * scale;
          const e = times(ctm, times(tm, [1, 0, 0, 1, w * scale, 0]));
          const em = Math.hypot(m[2], m[3]);
          tm = times(tm, [1, 0, 0, 1, adv, 0]);
          if (Math.abs(m[1]) > 0.1 * em || m[0] <= 0) { turned++; continue; }
          if (m[4] < view[0] - 2 || m[4] > view[2] + 2 || m[5] < view[1] - 2 || m[5] > view[3] + 2) continue;
          const blank = !f.font.shapes.get(code)!.contours.length;
          placed.push({ font: f.font.id, code, x: m[4], y: m[5], end: e[4], size: em, page: n, space: blank && !f.type3 });
        }
      };
      for (let i = 0; i < ops.fnArray.length; i++) {
        const a = ops.argsArray[i];
        switch (ops.fnArray[i]) {
          case OPS.save: stack.push([ctm, id, size, charSpace, wordSpace, scale, leading, rise]); break;
          case OPS.restore: if (stack.length) [ctm, id, size, charSpace, wordSpace, scale, leading, rise] = stack.pop(); break;
          case OPS.transform: ctm = times(ctm, Array.from({ length: 6 }, (_, k) => a[k]) as Matrix); break;
          case OPS.paintFormXObjectBegin:
            stack.push([ctm, id, size, charSpace, wordSpace, scale, leading, rise]);
            if (a?.[0]) ctm = times(ctm, Array.from({ length: 6 }, (_, k) => a[0][k]) as Matrix);
            break;
          case OPS.paintFormXObjectEnd: if (stack.length) [ctm, id, size, charSpace, wordSpace, scale, leading, rise] = stack.pop(); break;
          case OPS.beginText: tm = lm = [1, 0, 0, 1, 0, 0]; break;
          case OPS.setFont: id = a[0]; size = a[1]; break;
          case OPS.setCharSpacing: charSpace = a[0]; break;
          case OPS.setWordSpacing: wordSpace = a[0]; break;
          case OPS.setHScale: scale = a[0] / 100; break;
          case OPS.setLeading: leading = -a[0]; break;
          case OPS.setTextRise: rise = a[0]; break;
          case OPS.moveText: moveText(a[0], a[1]); break;
          case OPS.setLeadingMoveText: leading = a[1]; moveText(a[0], a[1]); break;
          case OPS.nextLine: moveText(0, leading); break;
          case OPS.setTextMatrix: { const m = a[0]?.length === undefined && a.length === 6 ? a : a[0]; tm = lm = Array.from({ length: 6 }, (_, k) => m[k]) as Matrix; break; }
          case OPS.showText: show(a[0]); break;
          case OPS.showSpacedText: show(a[0]); break;
          case OPS.nextLineShowText: moveText(0, leading); show(a[0]); break;
          case OPS.nextLineSetSpacingShowText: wordSpace = a[0]; charSpace = a[1]; moveText(0, leading); show(a[2]); break;
        }
      }
      lines.push(...toLines(placed));
      page.cleanup();
    }
  } finally { await task.destroy(); }
  if (turned) notes.push(`${turned} letters set sideways were left out`);
  if (type3) notes.push(`${type3} letters are drawn by small programs (Type 3 font) and their shapes were not read`);
  return { kind: "pdf", fonts, paragraphs: toParagraphs(lines), notes };
}

/** Letters to lines. The order of drawing is the order of typing, and it is kept inside each run of a line. */
function toLines(placed: Placed[]): Placed[][] {
  const lines: { y: number; size: number; runs: Placed[][] }[] = [];
  let cur: { y: number; size: number; runs: Placed[][] } | null = null;
  let last: Placed | null = null;
  for (const g of placed) {
    if (!cur || !last || Math.abs(g.y - cur.y) > 0.35 * Math.max(g.size, cur.size)) {
      const same = lines.length > 1 ? lines.slice(-3).find((l) => Math.abs(l.y - g.y) < 0.2 * g.size) : undefined;
      if (same) { cur = same; cur.runs.push([]); }
      else { cur = { y: g.y, size: g.size, runs: [[]] }; lines.push(cur); }
    } else if (g.x < last.x - 1.2 * g.size || g.x > last.end + 1.5 * g.size) cur.runs.push([]);
    cur.runs[cur.runs.length - 1].push(g);
    cur.size = Math.max(cur.size, g.size);
    last = g;
  }
  return lines.map((l) => {
    const runs = l.runs.filter((r) => r.length);
    // letters printed twice at the same place (a false bold) count once
    const out: Placed[] = [];
    runs.sort((a, b) => a[0].x - b[0].x);
    for (const g of runs.flat()) {
      const twin = out.slice(-12).some((o) => o.code === g.code && o.font === g.font && Math.abs(o.x - g.x) < 0.06 * g.size && Math.abs(o.y - g.y) < 0.06 * g.size && !g.space);
      if (!twin) out.push(g);
    }
    return out;
  }).filter((l) => l.some((g) => !g.space));
}

/** Gaps to spaces, then lines that run on to paragraphs. */
function toParagraphs(lines: Placed[][]): Glyph[][] {
  const done = lines.map((l) => {
    const out: Glyph[] = [];
    let end = NaN;
    for (const g of l) {
      const gap = g.x - end;
      const spaced = out.length > 0 && out[out.length - 1].code === -1;
      if (g.space) { if (!spaced && out.length && (g.end - g.x > 0.08 * g.size || gap > 0.08 * g.size)) out.push({ font: g.font, code: -1, x: g.x, y: g.y, size: g.size, page: g.page }); }
      else {
        if (!spaced && out.length && gap > 0.17 * g.size) out.push({ font: g.font, code: -1, x: end, y: g.y, size: g.size, page: g.page });
        out.push({ font: g.font, code: g.code, x: g.x, y: g.y, size: g.size, page: g.page });
      }
      end = Number.isNaN(end) || g.space ? g.end : Math.max(end, g.end);
    }
    while (out.length && out[out.length - 1].code === -1) out.pop();
    const ink = l.filter((g) => !g.space);
    return { out, x: ink[0].x, end: Math.max(...ink.map((g) => g.end)), y: ink[0].y, size: Math.max(...ink.map((g) => g.size)), page: ink[0].page };
  }).filter((l) => l.out.length);
  const right = Math.max(...done.map((l) => l.end)), left = Math.min(...done.map((l) => l.x));
  const paras: Glyph[][] = [];
  let prev: (typeof done)[number] | null = null;
  for (const l of done) {
    const goes = prev && prev.end > right - 0.12 * (right - left) && Math.abs(prev.size - l.size) < 0.08 * l.size
      && l.x < left + 0.03 * (right - left) + 0.5 * l.size && (prev.page !== l.page || prev.y - l.y < 2.6 * l.size);
    if (goes) paras[paras.length - 1].push({ font: l.out[0].font, code: -1 }, ...l.out);
    else paras.push(l.out);
    prev = l;
  }
  return paras;
}
