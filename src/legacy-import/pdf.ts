/**
 * A legacy PDF's words as the pieces of text Beuk's PDF import works from: what is said, where it stands, how large it is
 * and in which font. The import's own layout then finds the paragraphs, headings, notes and running heads.
 */
import type { LegacyDocument } from "../legacy/types.js";
import { GAP, type Placed } from "./words.js";

/** x and y in the page's own units, y up, as the file has them. */
export interface Run { page: number; s: string; x: number; y: number; w: number; size: number; font: string }

export function runsOf(doc: LegacyDocument, words: Placed[]): Run[] {
  const out: Run[] = [];
  let last: Run | null = null, lastWord: Placed | null = null;
  for (const w of words) {
    const p = doc.paragraphs[w.paragraph], g = p[w.from], z = p[w.to - 1];
    if (g.x === undefined || g.y === undefined || g.page === undefined) continue;
    const text = w.text || (w.kind === "unread" ? GAP : "");
    if (!text) continue;
    const size = Math.max(...p.slice(w.from, w.to).map((k) => k.size ?? 0));
    const end = z.x! + (doc.fonts.get(z.font)?.shapes.get(z.code)?.advance ?? 0) * (z.size ?? size), font = doc.fonts.get(g.font)?.name ?? "";
    const gap = last ? g.x - (last.x + last.w) : 0;
    if (last && lastWord && lastWord.paragraph === w.paragraph && last.page === g.page && last.font === font && Math.abs(last.y - g.y) < 0.05 * size
      && Math.abs(last.size - size) < 0.02 * size && gap > -0.2 * size && gap < 1.1 * size) {
      last.s += " " + text; last.w = end - last.x;
    } else out.push((last = { page: g.page, s: text, x: g.x, y: g.y, w: end - g.x, size, font }));
    lastWord = w;
  }
  return out;
}
