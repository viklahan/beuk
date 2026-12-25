/**
 * A PDF's drawn letters, through PDF.js (the caller hands over the library: the studio already carries it).
 *
 * The text layer of a legacy PDF says Latin letters or nothing at all, so it is not used. What is kept is which code
 * of which font is drawn where, and the outline of each.
 */
import type { Glyph, GlyphShape, LegacyDocument, LegacyFont } from "./types.js";
import { Pen } from "./outline.js";
import { boxOf, isBox, isSpeck, tidy } from "./shape.js";

/** The font of the marks that stand where something could not be read. */
const DAMAGED = "(damaged)";

type Matrix = [number, number, number, number, number, number];
const times = (a: Matrix, b: Matrix): Matrix => [
  a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5],
];
interface PdfGlyph { originalCharCode: number; fontChar: string; unicode: string; width: number; isSpace: boolean; accent?: unknown; operatorListId?: string }
interface Placed { font: string; code: number; x: number; y: number; end: number; size: number; page: number; space: boolean;
  /** Where its ink stops: some fonts give a letter less room than it takes and fill up with an empty code. */
  ink: number }

/* eslint-disable @typescript-eslint/no-explicit-any */
export async function readPdf(lib: any, data: Uint8Array, pages?: { from: number; to: number }): Promise<LegacyDocument> {
  const task = lib.getDocument({
    data, verbosity: 0, useWasm: false, fontExtraProperties: true, disableFontFace: true, useSystemFonts: false,
  });
  const doc = await task.promise;
  const fonts = new Map<string, LegacyFont>();
  const notes: string[] = [];
  const lines: Placed[][] = [];
  const sheets: Placed[][] = [];
  const beside: Aside[] = [];
  const inkOf = new Map<GlyphShape, number>();
  let turned = 0, type3 = 0, boxes = 0;
  try {
    const OPS = lib.OPS;
    const byIdentity = new Map<string, LegacyFont>();
    for (let n = Math.max(1, pages?.from ?? 1); n <= Math.min(doc.numPages, pages?.to ?? Infinity); n++) {
      const placed: Placed[] = [];
      // a page, a font or a letter that cannot be read costs itself: a mark stands in its place, and the notes say why
      const mark = (x: number, y: number, size: number) => {
        if (!fonts.has(DAMAGED)) fonts.set(DAMAGED, { id: DAMAGED, name: DAMAGED, shapes: new Map([[0, { contours: [], advance: 1 }]]), said: new Map(), damaged: new Set([0]) });
        placed.push({ font: DAMAGED, code: 0, x, y, end: x + size, size, page: n, space: false, ink: x + size });
      };
      sheets.push(placed);
      let page: any, ops: any;
      try {
        page = await doc.getPage(n);
        ops = await page.getOperatorList();
      } catch (e) {
        notes.push(`page ${n} could not be read (${(e as Error).message}); a mark stands in its place`);
        mark(0, 0, 10);
        continue;
      }
      let slips = 0, silent = 0;
      const local = new Map<string, { font: LegacyFont; matrix: number[]; type3: boolean; known: boolean }>();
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
        const m = raw?.fontMatrix;
        f = { font, matrix: m?.length === 6 && Array.from(m as number[]).every(Number.isFinite) ? m : [0.001, 0, 0, 0.001, 0, 0], type3: !!raw?.isType3Font, known: !!raw?.name && !raw.error };
        local.set(id, f);
        return f;
      };
      const trace = (pen: Pen, p: ArrayLike<number>, m: number[]) => {
        const X = (x: number, y: number) => x * m[0] + y * m[2] + m[4], Y = (x: number, y: number) => x * m[1] + y * m[3] + m[5];
        const at = (i: number): [number, number] => [X(p[i], p[i + 1]), Y(p[i], p[i + 1])];
        for (let i = 0; i < p.length; ) {
          const op = p[i++];
          if (op === 0) { pen.move(...at(i)); i += 2; }
          else if (op === 1) { pen.line(...at(i)); i += 2; }
          else if (op === 2) { pen.cubic(...at(i), ...at(i + 2), ...at(i + 4)); i += 6; }
          else if (op === 3) { pen.quad(...at(i), ...at(i + 2)); i += 4; }
          else if (op === 4) pen.close();
          else break;
        }
        pen.close();
      };
      const shapeOf = (id: string, g: PdfGlyph): GlyphShape => {
        const pen = new Pen();
        try {
          const p = page.commonObjs.get(`${id}_path_${g.fontChar}`)?.path as Float32Array | undefined;
          if (p) trace(pen, p, [1, 0, 0, 1, 0, 0]);
        } catch { /* a letter PDF.js could not draw stays without a shape */ }
        return { contours: pen.contours, advance: g.width / 1000 };
      };
      /** A Type 3 letter is a small drawing of its own; one that is a picture of dots stays without a shape. */
      const programOf = (id: string, g: PdfGlyph, matrix: number[]): GlyphShape => {
        const pen = new Pen();
        try {
          const list = page.commonObjs.get(id)?.charProcOperatorList?.get(g.operatorListId);
          let m = [...matrix] as Matrix;
          const kept: Matrix[] = [];
          for (let i = 0; list && i < list.fnArray.length; i++) {
            const a = list.argsArray[i];
            if (list.fnArray[i] === OPS.save) kept.push(m);
            else if (list.fnArray[i] === OPS.restore) m = kept.pop() ?? m;
            else if (list.fnArray[i] === OPS.transform) m = times(m, Array.from({ length: 6 }, (_, k) => a[k]) as Matrix);
            else if (list.fnArray[i] === OPS.constructPath && a[1]?.[0]) trace(pen, Array.from({ ...a[1][0], length: Object.keys(a[1][0]).length }), m);
          }
        } catch { /* as above */ }
        return { contours: pen.contours, advance: g.width * matrix[0] };
      };
      let ctm: Matrix = [1, 0, 0, 1, 0, 0];
      const view = page.view as number[];
      const stack: any[] = [];
      let tm: Matrix = [1, 0, 0, 1, 0, 0], lm: Matrix = [1, 0, 0, 1, 0, 0];
      let id = "", size = 1, charSpace = 0, wordSpace = 0, scale = 1, leading = 0, rise = 0;
      const moveText = (x: number, y: number) => { lm = times(lm, [1, 0, 0, 1, x, y]); tm = lm; };
      const show = (glyphs: (PdfGlyph | number)[]) => {
        if (!id) return;
        const f = fontOf(id);
        // a font PDF.js could not open gives no letters at all, not even their codes
        if (!glyphs.some((g) => g && typeof g !== "number")) {
          if (!f.known) { silent++; const m = times(ctm, tm); mark(m[4], m[5], size * Math.hypot(m[2], m[3]) || 10); }
          return;
        }
        for (const g of glyphs) {
          if (typeof g === "number") { tm = times(tm, [1, 0, 0, 1, (-g / 1000) * size * scale, 0]); continue; }
          if (!g) continue;
          const code = g.originalCharCode;
          if (!f.font.shapes.has(code)) {
            const { shape, hurt } = tidy(f.type3 ? programOf(id, g, f.matrix) : shapeOf(id, g));
            if (hurt) (f.font.damaged ??= new Set()).add(code);
            if (f.type3 && !shape.contours.length && !/^\s+$/.test(g.unicode)) type3++;
            f.font.shapes.set(code, shape);
            f.font.said.set(code, g.unicode ?? "");
          }
          const w = (Number.isFinite(g.width) ? g.width : 0) * f.matrix[0] * size;
          const m = times(ctm, times(tm, [size * scale, 0, 0, size, 0, rise]));
          const adv = (w + charSpace + (g.isSpace ? wordSpace : 0)) * scale;
          const e = times(ctm, times(tm, [1, 0, 0, 1, w * scale, 0]));
          const em = Math.hypot(m[2], m[3]);
          tm = times(tm, [1, 0, 0, 1, adv, 0]);
          if (!Number.isFinite(em + m[4] + m[5] + e[4]) || !em) { slips++; continue; }
          if (Math.abs(m[1]) > 0.1 * em || m[0] <= 0) { turned++; continue; }
          if (m[4] < view[0] - 2 || m[4] > view[2] + 2 || m[5] < view[1] - 2 || m[5] > view[3] + 2) continue;
          const drawn = f.font.shapes.get(code)!;
          let far = inkOf.get(drawn);
          if (far === undefined) inkOf.set(drawn, (far = isSpeck(drawn) || isBox(drawn) ? -Infinity : reach(drawn)));
          const blank = far === -Infinity;
          if (blank && drawn.contours.length && isBox(drawn)) boxes++;
          placed.push({ font: f.font.id, code, x: m[4], y: m[5], end: e[4], size: em, page: n, space: blank && (!f.type3 || g.isSpace || drawn.contours.length > 0), ink: far > 0 ? m[4] + far * m[0] : -Infinity }); // a mark over the line fills no room
        }
      };
      for (let i = 0; i < ops.fnArray.length; i++) {
        const a = ops.argsArray[i];
        try { switch (ops.fnArray[i]) {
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
        } } catch { slips++; mark(tm[4], tm[5], 10); }
      }
      if (slips) notes.push(`${slips} drawing steps of page ${n} could not be read`);
      if (silent) notes.push(`page ${n}: ${silent} pieces of text are set in a font that could not be opened; marks stand in their place`);
      try { page.cleanup(); } catch { /* nothing hangs on it */ }
    }
  } finally { await task.destroy(); }
  // a font the file only names has no drawings at all: its letters are not blanks
  const drawnOf = new Map<string, { yes: number; no: number }>();
  for (const p of sheets) for (const g of p) {
    const d = drawnOf.get(g.font) ?? { yes: 0, no: 0 };
    if (fonts.get(g.font)!.shapes.get(g.code)!.contours.length) d.yes++; else d.no++;
    drawnOf.set(g.font, d);
  }
  // a printer that drops the empty glyph of the space leaves the "no such letter" drawing in its place, wider than its room
  const all = new Map<string, number>(), spaces = new Map<string, number>(), key = (g: Placed) => g.font + "\n" + g.code;
  for (const p of sheets) for (const g of p) {
    all.set(g.font, (all.get(g.font) ?? 0) + 1);
    if (fonts.get(g.font)!.said.get(g.code) === " ") spaces.set(key(g), (spaces.get(key(g)) ?? 0) + 1);
  }
  // a letter that takes room, draws nothing and is seldom used is no space of the typist's: its drawing is missing
  const bare = new Map<string, number>();
  for (const p of sheets) for (const g of p) if (g.space) bare.set(key(g), (bare.get(key(g)) ?? 0) + 1);
  for (const [k, n] of bare) {
    const at = k.lastIndexOf("\n"), f = fonts.get(k.slice(0, at))!, code = +k.slice(at + 1), s = f.shapes.get(code)!;
    if (!s.contours.length && s.advance > 0.2 && (f.said.get(code) ?? "").trim() && n < 0.02 * all.get(f.id)! && drawnOf.get(f.id)!.yes) (f.damaged ??= new Set()).add(code);
  }
  for (const p of sheets) {
    for (const g of p) {
      const f = fonts.get(g.font)!;
      if (g.space && f.damaged?.has(g.code)) { g.space = false; g.ink = g.end; }
      if (!g.space && spaces.get(key(g))! > 0.04 * all.get(g.font)!) {
        const s = f.shapes.get(g.code)!;
        if ((boxOf(s.contours)?.x1 ?? 0) > 1.4 * s.advance) g.space = true;
      }
      if (g.space && !drawnOf.get(g.font)!.yes && g.code !== 32 && !/^\s*$/.test(f.said.get(g.code) || "?")) { g.space = false; g.ink = g.end; }
    }
    const flat = toLines(p);
    try {
      const page = asideOf(flat);
      lines.push(...toColumns(page.lines));
      for (const n of page.notes) beside.push(n);
    } catch { lines.push(...flat); notes.push(`page ${p[0]?.page}: the order of its columns could not be worked out; it is read as typed`); }
  }
  if (turned) notes.push(`${turned} letters set sideways were left out`);
  if (boxes) notes.push(`${boxes} codes have no letter in their font (an empty box) and were read as blanks`);
  if (type3) notes.push(`${type3} letters are pictures of dots (Type 3 font) and their shapes were not read`);
  return { kind: "pdf", fonts, paragraphs: toParagraphs(lines, beside), notes };
}

/** How far right the body of a letter goes. What hangs over the headline or under the foot does not fill a space. */
function reach(s: GlyphShape): number {
  let far = 0;
  for (const c of s.contours) for (let k = 0; k < c.length; k += 2) if (c[k + 1] > 0.05 && c[k + 1] < 0.42) far = Math.max(far, c[k]);
  return far;
}

/** Letters to lines. The order of drawing is the order of typing, and it is kept inside each run of a line. */
function toLines(placed: Placed[]): Placed[][] {
  const lines: { y: number; size: number; runs: Placed[][] }[] = [];
  let cur: { y: number; size: number; runs: Placed[][] } | null = null;
  let last: Placed | null = null;
  for (const g of placed) {
    // small lines set beside one large letter: going back and down is a new line all the same
    const back = last && g.x < last.x - 1.2 * g.size && Math.abs(g.y - last.y) > 0.35 * Math.max(g.size, last.size);
    if (!cur || !last || back || Math.abs(g.y - cur.y) > 0.35 * Math.max(g.size, cur.size)) {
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
    const out: Placed[] = [], drawn = new Map<string, Placed[]>();
    runs.sort((a, b) => a[0].x - b[0].x);
    for (const g of runs.flat()) {
      const key = g.font + "\n" + g.code, before = drawn.get(key) ?? [];
      if (before.some((o) => Math.abs(o.x - g.x) < 0.08 * g.size && Math.abs(o.y - g.y) < 0.08 * g.size)) continue;
      before.push(g); drawn.set(key, before);
      out.push(g);
    }
    return out;
  }).filter((l) => l.some((g) => !g.space));
}

interface Piece { glyphs: Placed[]; x: number; end: number; y: number; size: number }

/** A line cut where a wide gap stands. */
function piecesOf(l: Placed[]): Piece[] {
  const cut: Piece[] = [];
  for (const g of l) {
    const p = cut[cut.length - 1];
    if (g.space) { p?.glyphs.push(g); continue; }
    if (p && g.x - p.end < 1.1 * g.size) { p.glyphs.push(g); p.end = Math.max(p.end, g.end); }
    else cut.push({ glyphs: [g], x: g.x, end: g.end, y: g.y, size: g.size });
  }
  return cut;
}

/** Notes in the margin, and the line of the body each stands beside. */
interface Aside { lines: Placed[][]; left: boolean; by: Placed }

/**
 * Notes set in the margin stand level with lines of the body, and would be read into the middle of its paragraphs.
 * They are taken out here, and come back whole before the paragraph (a note on the left) or after it (on the right).
 * A number or a star that hangs before its line is no note: it is short, and stays.
 */
function asideOf(lines: Placed[][]): { lines: Placed[][]; notes: Aside[] } {
  const rows = lines.map(piecesOf), all = rows.flat();
  const span = Math.max(...all.map((p) => p.end)) - Math.min(...all.map((p) => p.x));
  const wide = all.filter((p) => p.end - p.x > 0.45 * span && p.end - p.x > 12 * p.size);
  if (wide.length < 4) return { lines, notes: [] };
  const at = (v: number[], q: number) => v.sort((a, b) => a - b)[Math.min(v.length - 1, Math.floor(q * v.length))];
  const left = at(wide.map((p) => p.x), 0.1), right = at(wide.map((p) => p.end), 0.9), room = right - left;
  const sideOf = (p: Piece) => (p.end - p.x > 0.4 * room ? 0 : p.end < left - 0.2 * p.size ? -1 : p.x > right + 0.2 * p.size ? 1 : 0);
  const blocks: { side: number; pieces: Piece[] }[] = [];
  for (const side of [-1, 1]) {
    const mine = all.filter((p) => sideOf(p) === side).sort((a, b) => b.y - a.y || a.x - b.x);
    let last: Piece | undefined;
    for (const p of mine) {
      if (last && last.y - p.y < 1.9 * Math.max(p.size, last.size)) blocks[blocks.length - 1].pieces.push(p); else blocks.push({ side, pieces: [p] });
      last = p;
    }
  }
  const taken = new Map<Piece, number>(), notes: Aside[] = [];
  for (const b of blocks) {
    if (!b.pieces.some((p) => p.end - p.x > 2.6 * p.size && p.glyphs.filter((g) => !g.space).length > 3)) continue;
    // the line of the body level with its first line, or the next below
    const top = b.pieces[0].y;
    const body = rows.flat().filter((p) => !sideOf(p) && p.end - p.x > 3 * p.size).sort((p, q) => Math.abs(p.y - top) - Math.abs(q.y - top))[0];
    if (!body || Math.abs(body.y - top) > 3 * body.size) continue;
    for (const p of b.pieces) taken.set(p, notes.length);
    const own: Placed[][] = [];
    let y = NaN;
    for (const p of b.pieces) { if (Math.abs(p.y - y) < 0.3 * p.size) own[own.length - 1].push(...p.glyphs); else own.push([...p.glyphs]); y = p.y; }
    notes.push({ lines: own, left: b.side < 0, by: body.glyphs[0] });
  }
  if (!notes.length) return { lines, notes };
  return { lines: rows.map((r) => r.filter((p) => !taken.has(p)).flatMap((p) => p.glyphs)).filter((l) => l.some((g) => !g.space)), notes };
}

/**
 * Two columns typed across the page come as one line each; they are read down, not across. A gutter is a place that
 * many lines in a row leave free with running text on both sides; short cells (a table) are left as they are.
 */
function toColumns(lines: Placed[][]): Placed[][] {
  const rows = lines.map(piecesOf);
  if (rows.filter((r) => r.length > 1).length < 5) return lines;
  const spots = rows.flatMap((r) => r.slice(1).map((p, i) => (r[i].end + p.x) / 2));
  const out: Placed[][] = [];
  for (let i = 0; i < rows.length; ) {
    let best = { to: i, x: 0, both: 0 };
    for (const x of new Set(rows.slice(i, i + 3).flatMap((r) => r.length > 1 ? spots.filter((s) => r.some((p, k) => k > 0 && s > r[k - 1].end && s < p.x)) : []))) {
      let to = i, both = 0, wideL = 0, wideR = 0;
      for (; to < rows.length; to++) {
        const r = rows[to];
        if (r.some((p) => p.x < x && p.end > x)) break;
        const left = r.filter((p) => p.end <= x), right = r.filter((p) => p.x >= x);
        if (left.length && right.length) {
          both++;
          wideL += left.reduce((a, p) => a + p.end - p.x, 0) / left.length / left[0].size;
          wideR += right.reduce((a, p) => a + p.end - p.x, 0) / right.length / right[0].size;
        }
      }
      if (both >= 5 && wideL / both > 9 && wideR / both > 9 && both > best.both) best = { to, x, both };
    }
    if (!best.both) { out.push(lines[i++]); continue; }
    const block = rows.slice(i, best.to), down = (a: Placed[], b: Placed[]) => b[0].y - a[0].y;
    for (const side of [(p: Piece) => p.end <= best.x, (p: Piece) => p.x >= best.x]) {
      out.push(...block.map((r) => r.filter(side).flatMap((p) => p.glyphs)).filter((l) => l.length).sort(down));
    }
    i = best.to;
  }
  return out;
}

/** Gaps to spaces, then lines that run on to paragraphs. */
function toParagraphs(lines: Placed[][], beside: Aside[]): Glyph[][] {
  const own = (l: Placed[]) => {
    const out: Glyph[] = [];
    let end = NaN, ink = NaN;
    for (let i = 0; i < l.length; i++) {
      const g = l[i], gap = g.x - Math.max(end, ink), next = l[i + 1];
      // an empty code that takes next to no room (a joiner, a filler: real spaces take 0.13 em and more), or stands under the ink of the letter before it, is no space
      if (g.space && next && !next.space && next.x < g.x + 0.11 * g.size) continue;
      if (g.space && g.end <= ink + 0.12 * g.size) { end = Math.max(end, g.end); continue; }
      const spaced = out.length > 0 && out[out.length - 1].code === -1;
      if (g.space) { if (!spaced && out.length && (g.end - g.x > 0.08 * g.size || gap > 0.08 * g.size)) out.push({ font: g.font, code: -1, x: g.x, y: g.y, size: g.size, page: g.page }); }
      else {
        if (!spaced && out.length && gap > 0.17 * g.size) out.push({ font: g.font, code: -1, x: end, y: g.y, size: g.size, page: g.page });
        out.push({ font: g.font, code: g.code, x: g.x, y: g.y, size: g.size, page: g.page });
      }
      end = Number.isNaN(end) || g.space ? g.end : Math.max(end, g.end);
      if (!g.space) ink = Number.isNaN(ink) ? g.ink : Math.max(ink, g.ink);
    }
    while (out.length && out[out.length - 1].code === -1) out.pop();
    const seen = l.filter((g) => !g.space);
    return { out, x: seen[0].x, end: Math.max(...seen.map((g) => g.end)), y: seen[0].y, size: Math.max(...seen.map((g) => g.size)), page: seen[0].page, line: l };
  };
  const done = lines.map(own).filter((l) => l.out.length);
  const right = Math.max(...done.map((l) => l.end)), left = Math.min(...done.map((l) => l.x));
  const paras: Glyph[][] = [];
  const joinTo = (p: Glyph[], l: Glyph[]) => p.push({ font: l[0].font, code: -1, turn: true }, ...l);
  const noteOf = (n: Aside) => { const p: Glyph[] = []; for (const l of n.lines) { const o = own(l).out; if (!o.length) continue; if (p.length) joinTo(p, o); else p.push(...o); } return p; };
  const atLine = new Map<Placed, Aside[]>();
  for (const n of beside) atLine.set(n.by, [...(atLine.get(n.by) ?? []), n]);
  let prev: (typeof done)[number] | null = null, start = 0, after: Glyph[][] = [];
  for (const l of done) {
    const goes = prev && prev.end > right - 0.12 * (right - left) && Math.abs(prev.size - l.size) < 0.08 * l.size
      && l.x < left + 0.03 * (right - left) + 0.5 * l.size && (prev.page !== l.page || prev.y - l.y < 2.6 * l.size);
    if (goes) joinTo(paras[paras.length - 1], l.out);
    else { paras.push(...after); after = []; start = paras.length; paras.push(l.out); }
    if (beside.length) for (const g of l.line) for (const n of atLine.get(g) ?? []) {
      if (n.left) paras.splice(start++, 0, noteOf(n)); else after.push(noteOf(n));
    }
    prev = l;
  }
  paras.push(...after);
  return paras;
}
