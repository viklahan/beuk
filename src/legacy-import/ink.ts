/** A word as the file draws it, small enough to send to the page: an SVG path in hundredths of the letter size, y down. */
import type { LegacyDocument } from "../legacy/types.js";
import type { Placed } from "./words.js";

export function inkOf(doc: LegacyDocument, w: Placed): { d: string; box: [number, number, number, number] } | undefined {
  const run = doc.paragraphs[w.paragraph].slice(w.from, w.to), first = run[0], unit = first.size ?? 1;
  let pen = 0, d = "", x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const g of run) {
    const s = doc.fonts.get(g.font)?.shapes.get(g.code);
    if (!s) return undefined;
    const size = (g.size ?? 1) / unit, x = g.x === undefined ? pen : (g.x - first.x!) / unit, y = g.y === undefined ? 0 : (g.y - first.y!) / unit;
    for (const c of s.contours) {
      let px = NaN, py = NaN;
      for (let i = 0; i < c.length; i += 2) {
        const X = Math.round((c[i] * size + x) * 100), Y = Math.round(-(c[i + 1] * size + y) * 100);
        if (X === px && Y === py) continue;
        d += (i ? "L" : "M") + X + " " + Y; px = X; py = Y;
        x0 = Math.min(x0, X); x1 = Math.max(x1, X); y0 = Math.min(y0, Y); y1 = Math.max(y1, Y);
      }
      if (c.length) d += "Z";
    }
    pen = x + s.advance * size;
  }
  return d && d.length < 20000 ? { d, box: [x0, y0, x1 - x0, y1 - y0] } : undefined;
}
