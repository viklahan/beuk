/**
 * A PDF's drawn letters, through PDF.js (the caller hands over the library: the studio already carries it).
 *
 * The text layer of a legacy PDF says Latin letters or nothing at all, so it is not used. What is kept is which code
 * of which font is drawn where, and the outline of each.
 */
import type { Glyph, GlyphShape, LegacyDocument, LegacyFont } from "./types.js";
import { Pen } from "./outline.js";
import { boxOf, isBox, isSpeck, tidy } from "./shape.js";
import { layOut, toParagraphs, type Aside, type Line, type Placed, type Rule } from "./layout.js";

/** The font of the marks that stand where something could not be read. */
const DAMAGED = "(damaged)";

type Matrix = [number, number, number, number, number, number];
const times = (a: Matrix, b: Matrix): Matrix => [
  a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5],
];
interface PdfGlyph { originalCharCode: number; fontChar: string; unicode: string; width: number; isSpace: boolean; accent?: unknown; operatorListId?: string }
/* eslint-disable @typescript-eslint/no-explicit-any */
export async function readPdf(lib: any, data: Uint8Array, pages?: { from: number; to: number }): Promise<LegacyDocument> {
  const task = lib.getDocument({
    data, verbosity: 0, useWasm: false, fontExtraProperties: true, disableFontFace: true, useSystemFonts: false,
  });
  const doc = await task.promise;
  const fonts = new Map<string, LegacyFont>();
  const notes: string[] = [];
  /** Per page: its letters by the way they are turned, upright first, and its ruled lines. */
  const sheets: { placed: Placed[]; way: number[]; rules: Mark[] }[] = [];
  const inkOf = new Map<GlyphShape, number>();
  let turned = 0, type3 = 0, boxes = 0;
  try {
    const OPS = lib.OPS;
    const byIdentity = new Map<string, LegacyFont>();
    for (let n = Math.max(1, pages?.from ?? 1); n <= Math.min(doc.numPages, pages?.to ?? Infinity); n++) {
      const placed: Placed[] = [], way: number[] = [], rules: Mark[] = [];
      // a page, a font or a letter that cannot be read costs itself: a mark stands in its place, and the notes say why
      const mark = (x: number, y: number, size: number) => {
        if (!fonts.has(DAMAGED)) fonts.set(DAMAGED, { id: DAMAGED, name: DAMAGED, shapes: new Map([[0, { contours: [], advance: 1 }]]), said: new Map(), damaged: new Set([0]) });
        placed.push({ font: DAMAGED, code: 0, x, y, end: x + size, size, page: n, space: false, ink: x + size });
        way.push(way[way.length - 1] ?? 0);
      };
      sheets.push({ placed, way, rules });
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
          // letters may stand on their side or on their head: each way of standing is read by itself, upright
          const along = Math.hypot(m[0], m[1]) || 1, turn = Math.abs(m[1]) <= 0.1 * along ? (m[0] > 0 ? 0 : 2) : Math.abs(m[0]) <= 0.1 * along ? (m[1] > 0 ? 1 : 3) : -1;
          if (turn < 0) { turned++; continue; }
          if (m[4] < view[0] - 2 || m[4] > view[2] + 2 || m[5] < view[1] - 2 || m[5] > view[3] + 2) continue;
          const drawn = f.font.shapes.get(code)!;
          let far = inkOf.get(drawn);
          if (far === undefined) inkOf.set(drawn, (far = isSpeck(drawn) || isBox(drawn) ? -Infinity : reach(drawn)));
          const blank = far === -Infinity;
          if (blank && drawn.contours.length && isBox(drawn)) boxes++;
          const [x, y] = upright(m[4], m[5], turn);
          placed.push({ font: f.font.id, code, x, y, end: upright(e[4], e[5], turn)[0], size: em, page: n, space: blank && (!f.type3 || g.isSpace || drawn.contours.length > 0), ink: far > 0 ? x + far * along : -Infinity }); // a mark over the line fills no room
          way.push(turn);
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
          case OPS.constructPath: if (a[1]?.[0] && rules.length < 20000) ruled(rules, a[1][0], ctm, a[0] === OPS.stroke || a[0] === OPS.closeStroke || a[0] === OPS.fillStroke || a[0] === OPS.eoFillStroke || a[0] === OPS.closeFillStroke || a[0] === OPS.closeEOFillStroke, a[0] === OPS.endPath); break;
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
  for (const { placed: p } of sheets) for (const g of p) {
    const d = drawnOf.get(g.font) ?? { yes: 0, no: 0 };
    if (fonts.get(g.font)!.shapes.get(g.code)!.contours.length) d.yes++; else d.no++;
    drawnOf.set(g.font, d);
  }
  // a printer that drops the empty glyph of the space leaves the "no such letter" drawing in its place, wider than its room
  const all = new Map<string, number>(), spaces = new Map<string, number>(), key = (g: Placed) => g.font + "\n" + g.code;
  for (const { placed: p } of sheets) for (const g of p) {
    all.set(g.font, (all.get(g.font) ?? 0) + 1);
    if (fonts.get(g.font)!.said.get(g.code) === " ") spaces.set(key(g), (spaces.get(key(g)) ?? 0) + 1);
  }
  // a letter that takes room, draws nothing and is seldom used is no space of the typist's: its drawing is missing
  const bare = new Map<string, number>();
  for (const { placed: p } of sheets) for (const g of p) if (g.space) bare.set(key(g), (bare.get(key(g)) ?? 0) + 1);
  for (const [k, n] of bare) {
    const at = k.lastIndexOf("\n"), f = fonts.get(k.slice(0, at))!, code = +k.slice(at + 1), s = f.shapes.get(code)!;
    if (!s.contours.length && s.advance > 0.2 && (f.said.get(code) ?? "").trim() && n < 0.02 * all.get(f.id)! && drawnOf.get(f.id)!.yes) (f.damaged ??= new Set()).add(code);
  }
  const sides: { mine: Placed[]; rules: Rule[]; done?: ReturnType<typeof layOut>; fault?: string }[] = [];
  const lay = (s: (typeof sides)[number]) => { try { s.done = layOut(s.mine, s.rules); } catch (e) { s.done = undefined; s.fault = (e as Error).message; } };
  for (const { placed: p, way, rules } of sheets) {
    for (const g of p) {
      const f = fonts.get(g.font)!;
      if (g.space && f.damaged?.has(g.code)) { g.space = false; g.ink = g.end; }
      if (!g.space && spaces.get(key(g))! > 0.04 * all.get(g.font)!) {
        const s = f.shapes.get(g.code)!;
        if ((boxOf(s.contours)?.x1 ?? 0) > 1.4 * s.advance) g.space = true;
      }
      if (g.space && !drawnOf.get(g.font)!.yes && g.code !== 32 && !/^\s*$/.test(f.said.get(g.code) || "?")) { g.space = false; g.ink = g.end; }
    }
    // most of the page stands one way; what is turned from it (a word up the side of a table) follows
    const count = [0, 1, 2, 3].map((t) => way.filter((w) => w === t).length);
    for (const t of [0, 1, 2, 3].filter((t) => count[t]).sort((a, b) => count[b] - count[a])) {
      const mine = p.filter((_, i) => way[i] === t);
      sides.push({ mine, rules: rules.map((r) => standing(r, t)) });
    }
  }
  const inOrder = (faults?: string[]): Glyph[][] => {
    const lines: Line[] = [], beside: Aside[] = [];
    sides.forEach(lay);
    // a page with too few lines to tell its body from its margin goes by the pages next to it, those on the same hand first
    const known = sides.filter((s) => s.done?.body);
    for (const s of sides) {
      if (!s.done || s.done.body || !known.length) continue;
      const far = (o: typeof s) => { const d = Math.abs(o.mine[0].page - s.mine[0].page); return d + (d % 2 ? 2.5 : 0); };
      const near = known.reduce((a, o) => (far(o) < far(a) ? o : a));
      try { s.done = layOut(s.mine, s.rules, near.done!.body!); } catch { /* the first reading stands */ }
    }
    for (const s of sides) {
      if (s.done) { lines.push(...s.done.lines); beside.push(...s.done.notes); }
      else { lines.push({ glyphs: s.mine }); faults?.push(`page ${s.mine[0]?.page}: the order of its lines could not be worked out (${s.fault}); it is read as typed`); }
    }
    return toParagraphs(lines, beside);
  };
  const paragraphs = inOrder(notes);
  if (turned) notes.push(`${turned} letters set at a slant were left out`);
  if (boxes) notes.push(`${boxes} codes have no letter in their font (an empty box) and were read as blanks`);
  if (type3) notes.push(`${type3} letters are pictures of dots (Type 3 font) and their shapes were not read`);
  const read: LegacyDocument = { kind: "pdf", fonts, paragraphs, notes };
  read.arrange = (say) => {
    for (const s of sides) for (const g of s.mine) g.say = say(g.font, g.code);
    read.paragraphs = inOrder();
  };
  return read;
}

/** A straight thin mark on the page, from corner to corner; a fifth number says it is the edge of a shaded bar (1), or that the mark is a coloured panel, given by two corners (2). */
type Mark = [number, number, number, number, number?];

/** A point of the page as it stands once letters turned by quarters are set upright. */
function upright(x: number, y: number, turn: number): [number, number] {
  return turn === 0 ? [x, y] : turn === 1 ? [y, -x] : turn === 2 ? [-x, -y] : [-y, x];
}
function standing([x0, y0, x1, y1, shade]: Mark, turn: number): Rule {
  const [ax, ay] = upright(x0, y0, turn), [bx, by] = upright(x1, y1, turn);
  if (shade === 2) return { level: true, at: Math.max(ay, by), from: Math.min(ax, bx), to: Math.max(ax, bx), panel: Math.min(ay, by) };
  return Math.abs(bx - ax) >= Math.abs(by - ay)
    ? { level: true, at: (ay + by) / 2, from: Math.min(ax, bx), to: Math.max(ax, bx), ...(shade ? { shade: true } : {}) }
    : { level: false, at: (ax + bx) / 2, from: Math.min(ay, by), to: Math.max(ay, by) };
}

/** The straight level and upright lines of a drawing: strokes along an axis, and filled boxes too thin to be anything else. */
function ruled(out: Mark[], path: ArrayLike<number> & object, m: Matrix, stroke: boolean, unseen: boolean): void {
  if (unseen) return;
  const n = path.length ?? Object.keys(path).length;
  if (n > 5000) { panel(out, path, n, m); return; } // a drawing
  let sub: [number, number][] = [], round: [number, number][] = [], straight = 0;
  const end = (shut: boolean) => {
    if (sub.length > 1) {
      if (stroke) {
        if (shut) sub.push(sub[0]);
        for (let i = 1; i < sub.length; i++) {
          const [a, b] = [sub[i - 1], sub[i]], dx = Math.abs(a[0] - b[0]), dy = Math.abs(a[1] - b[1]);
          if (Math.min(dx, dy) < 0.7 && Math.max(dx, dy) > 2) { out.push([...a, ...b]); straight += Math.max(dx, dy); }
        }
      } else {
        const xs = sub.map((p) => p[0]), ys = sub.map((p) => p[1]);
        const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
        if (y1 - y0 < 3 && x1 - x0 > 2 * (y1 - y0)) out.push([x0, (y0 + y1) / 2, x1, (y0 + y1) / 2]);
        else if (x1 - x0 < 3 && y1 - y0 > 2 * (x1 - x0)) out.push([(x0 + x1) / 2, y0, (x0 + x1) / 2, y1]);
        else if (y1 - y0 < 40 && x1 - x0 > 8 * (y1 - y0)) out.push([x0, y0, x1, y0, 1], [x0, y1, x1, y1, 1]);
      }
    }
    sub = [];
  };
  const at = (i: number): [number, number] => [path[i] * m[0] + path[i + 1] * m[2] + m[4], path[i] * m[1] + path[i + 1] * m[3] + m[5]];
  for (let i = 0; i < n; ) {
    const op = path[i++];
    if (op === 0) { end(false); sub.push(at(i)); i += 2; }
    else if (op === 1) { sub.push(at(i)); i += 2; }
    else if (op === 2 || op === 3) { const from = sub[sub.length - 1]; end(false); i += op === 2 ? 6 : 4; if (i <= n) { sub.push(at(i - 2)); if (from) round.push(from, sub[0]); } }
    else if (op === 4) end(true);
    else return;
  }
  end(false);
  if (!stroke || n > 200) panel(out, path, n, m);
  // a box with round corners: its sides go on to where they would meet
  if (!stroke || round.length < 8) return;
  const xs = round.map((p) => p[0]), ys = round.map((p) => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  if (straight > 1.2 * (x1 - x0 + y1 - y0)) out.push([x0, y0, x1, y0], [x0, y1, x1, y1], [x0, y0, x0, y1], [x1, y0, x1, y1]);
}

/** A coloured ground behind a stretch of text, or an ornamental frame around it: as high as three lines and more. */
function panel(out: Mark[], path: ArrayLike<number>, n: number, m: Matrix): void {
  const xs: number[] = [], ys: number[] = [];
  for (let i = 0; i < n; ) {
    const op = path[i++], size = op === 0 || op === 1 ? 2 : op === 2 ? 6 : op === 3 ? 4 : 0;
    if (size) { const j = i + size - 2; xs.push(path[j] * m[0] + path[j + 1] * m[2] + m[4]); ys.push(path[j] * m[1] + path[j + 1] * m[3] + m[5]); }
    i += size;
  }
  if (xs.length < 4 || n > 60000) return;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const x of xs) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); }
  for (const y of ys) { y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const room = 0.2 * Math.min(x1 - x0, y1 - y0);
  if (y1 - y0 < 40 || x1 - x0 < 60) return;
  if (xs.length > 60) {
    // a frame of dashes, dots or leaves: all of it lies along the four sides
    const band = Math.max(4, 0.4 * room), on = [0, 0, 0, 0];
    for (const [i, x] of xs.entries()) {
      const far = [x - x0, x1 - x, ys[i] - y0, y1 - ys[i]], k = far.indexOf(Math.min(...far));
      if (far[k] > band && !(Math.min(far[0], far[1]) < room && Math.min(far[2], far[3]) < room)) return;
      on[k]++;
    }
    if (on.every((c) => c >= 6)) out.push([x0, y0, x1, y1, 2]);
    return;
  }
  // every corner of it lies at two of its sides, or near them
  if (xs.every((x, i) => Math.min(x - x0, x1 - x) < room + 0.1 && Math.min(ys[i] - y0, y1 - ys[i]) < room + 0.1)) out.push([x0, y0, x1, y1, 2]);
}

/** How far right the body of a letter goes. What hangs over the headline or under the foot does not fill a space. */
function reach(s: GlyphShape): number {
  let far = 0;
  for (const c of s.contours) for (let k = 0; k < c.length; k += 2) if (c[k + 1] > 0.05 && c[k + 1] < 0.42) far = Math.max(far, c[k]);
  return far;
}
