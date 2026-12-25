/** Legacy Indian fonts to Unicode: the whole way from a file's letters to text with its doubts marked. */
import { compose } from "./compose.js";
import type { LanguageModel } from "./language.js";
import type { ShapeReader } from "./shape.js";
import { Solver, type Solution } from "./solve.js";
import type { LegacyDocument } from "./types.js";

export interface Rescue {
  /** One paragraph per line; words it is unsure of stand in ⟦ ⟧. */
  text: string;
  solution: Solution;
  words: number;
  unsure: number;
}

export function rescue(doc: LegacyDocument, reader: ShapeReader, models: LanguageModel[], progress?: (done: number) => void): Rescue {
  const solver = new Solver(doc, reader, models);
  const solution = solver.solve(progress);
  let words = 0, unsure = 0;
  const lines: string[] = [];
  for (const p of doc.paragraphs) {
    const out: string[] = [];
    let w: number[] = [];
    const end = () => {
      if (!w.length) return;
      const { text, bad } = compose(w.map((c) => solution.codes[c].label));
      words++;
      const doubt = bad > 0 || w.some((c) => solution.codes[c].margin < 4);
      if (doubt) unsure++;
      if (text) out.push(doubt ? `⟦${text}⟧` : text);
      w = [];
    };
    for (const g of p) { if (g.code === -1) end(); else w.push(solver.indexOf(g.font, g.code)); }
    end();
    if (out.length) lines.push(out.join(" "));
  }
  return { text: lines.join("\n") + "\n", solution, words, unsure };
}
