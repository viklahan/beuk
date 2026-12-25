/**
 * A recovered word cut into its syllables, each with the ink that stands for it on the page.
 *
 * A cut is safe where the pieces before it and the pieces after it, read on their own, give the same text as the whole:
 * a sign typed before its letter, a hook or a reph typed after it, never come apart from their letter.
 */
import { compose, STRAY, VIRAMA } from "../legacy/compose.js";
import type { LegacyDocument, Glyph } from "../legacy/types.js";
import type { Code } from "../legacy/solve.js";

export interface Piece { font: string; code: number; /** Where it stands in the word, in em of `size`. */ x: number; y: number; size: number; label: string }
export interface Syllable { pieces: Piece[]; text: string }
export interface DrawnWord { pieces: Piece[]; text: string; bad: number; page: number; paragraph: number; fixed: boolean }

/** Every word of the document in reading order, with its drawing. Words of ordinary fonts come too, marked `fixed`. */
export function wordsOf(doc: LegacyDocument, codes: Code[]): DrawnWord[] {
  const at = new Map(codes.map((c) => [c.font + "\n" + c.code, c] as const));
  const out: DrawnWord[] = [];
  doc.paragraphs.forEach((p, paragraph) => {
    let run: Glyph[] = [];
    const end = () => {
      if (!run.length) return;
      const first = run[0], size = first.size ?? 1;
      let pen = 0, fixed = true;
      const pieces = run.map((g): Piece => {
        const c = at.get(g.font + "\n" + g.code)!, shape = doc.fonts.get(g.font)?.shapes.get(g.code);
        if (!c.fixed) fixed = false;
        const x = g.x !== undefined && first.x !== undefined ? (g.x - first.x) / size : pen;
        pen += shape?.advance ?? 0;
        return { font: g.font, code: g.code, x, y: g.y !== undefined && first.y !== undefined ? (g.y - first.y) / size : 0, size: (g.size ?? size) / size, label: c.label };
      });
      const { text, bad } = compose(pieces.map((k) => k.label));
      out.push({ pieces, text, bad, page: first.page ?? 0, paragraph, fixed });
      run = [];
    };
    for (const g of p) { if (g.code === -1 || !at.has(g.font + "\n" + g.code)) end(); else run.push(g); }
    end();
  });
  return out;
}

const INDIAN = /[\u0900-\u0963\u0970-\u097f]/;
export function syllablesOf(w: DrawnWord): Syllable[] {
  const labels = w.pieces.map((p) => p.label), whole = w.text;
  const out: Syllable[] = [];
  let from = 0, done = 0;
  for (let i = 1; i <= labels.length; i++) {
    const a = compose(labels.slice(from, i));
    if (i < labels.length) {
      if (a.bad || !a.text || a.text.includes(STRAY) || (a.text.endsWith(VIRAMA) && INDIAN.test(labels[i]))) continue;
      const b = compose(labels.slice(i));
      if (b.text.startsWith(STRAY) || a.text + b.text !== whole.slice(done)) continue;
    }
    out.push({ pieces: w.pieces.slice(from, i), text: a.text });
    from = i; done += a.text.length;
  }
  return out;
}
