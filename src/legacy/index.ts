/** Legacy Indian fonts to Unicode: the whole way from a file's letters to text with its doubts marked. */
import { compose, STRAY } from "./compose.js";
import type { LanguageModel } from "./language.js";
import type { ShapeReader } from "./shape.js";
import { looksLatin, LOST, Solver, type Solution } from "./solve.js";
import type { LegacyDocument } from "./types.js";

export interface Rescue {
  /** One paragraph per line; words it is unsure of stand in ⟦ ⟧. */
  text: string;
  solution: Solution;
  words: number;
  unsure: number;
}

/** The colon and the visarga are one key in many old fonts, and one drawing in most: the word decides. */
function visarga(text: string, models: LanguageModel[]): string {
  if (!/[:ः]/.test(text)) return text;
  return text.replace(/([\u0900-\u0902\u0904-\u0963]+)([:ः])(?=(.?))/gu, (m, stem: string, mark: string, next: string) => {
    if (/[\u0904-\u0963]/.test(next)) return stem + "ः";
    let yes = -Infinity, no = -Infinity;
    for (const l of models) { yes = Math.max(yes, l.word(stem + "ः") ?? -Infinity); no = Math.max(no, l.word(stem) ?? -Infinity); }
    if (yes === -Infinity && no === -Infinity) return m;
    return stem + (yes > no - 2.5 ? "ः" : ":");
  });
}

export function rescue(doc: LegacyDocument, reader: ShapeReader, models: LanguageModel[], progress?: (done: number) => void): Rescue {
  const solver = new Solver(doc, reader, models);
  const solution = solver.solve(progress);
  const known = (w: string) => { let best = -Infinity; for (const l of models) best = Math.max(best, l.word(w) ?? -Infinity); return best; };
  // a word the book itself keeps using is a term of its subject, not a slip
  const often = new Map<string, number>();
  for (const w of solution.words) { const t = compose(w.codes.map((c) => solution.codes[c].label)).text.replace(/[^\u0900-\u0963]/g, ""); often.set(t, (often.get(t) ?? 0) + w.count); }
  // how far the drawing alone carries each code: sure, or in need of the words, or read against a clear drawing
  const weak = solution.codes.map((c) => {
    if (c.fixed || c.candidates.length < 2) return false;
    const [a, b] = c.candidates.map((k) => k.shape).sort((x, y) => y - x);
    const own = c.candidates.find((k) => k.label === c.label)?.shape ?? -99;
    return own < a || a < -1.5 || a - b < 6 || c.margin < 6;
  });
  const against = solution.codes.map((c) => {
    if (c.fixed || c.candidates.length < 2) return false;
    const [a, b] = c.candidates.map((k) => k.shape).sort((x, y) => y - x);
    return a > -0.5 && a - b > 9 && (c.candidates.find((k) => k.label === c.label)?.shape ?? -99) < a;
  });
  const doubts = new Map<string, boolean>();
  /** Words to look at again: read against the drawing, or no known word where a letter of it was not clear. */
  const doubtful = (codes: number[], text: string): boolean => {
    const key = codes.join();
    let is = doubts.get(key);
    if (is !== undefined) return is;
    const parts = text.match(/[\u0900-\u0963]{2,}/g) ?? [];
    const strange = parts.filter((p) => known(p) === -Infinity);
    const least = Math.min(...codes.map((c) => solution.codes[c].margin));
    const spelt = strange.length ? Math.min(...strange.map((p) => Math.max(...models.map((l) => l.spelling(p))))) : 0;
    const times = often.get(text.replace(/[^\u0900-\u0963]/g, "")) ?? 0;
    is = codes.some((c) => against[c]) || least < 1.5 || (least < 4 && (strange.length > 0 || !parts.length))
      || (strange.length > 0 && codes.some((c) => weak[c]) && (times < 4 || least < 8)) || spelt < -4.2;
    doubts.set(key, is);
    return is;
  };
  let words = 0, unsure = 0;
  const lines: string[] = [];
  for (const p of doc.paragraphs) {
    const out: string[] = [];
    let w: number[] = [], unread = false, odd = false, glued = false;
    const end = () => {
      if (!w.length) return;
      const { text: raw, bad } = compose(w.map((c) => solution.codes[c].label));
      words++;
      // a bare figure or stop in a font that could not be read is still what it says
      const hurt = w.some((c) => solver.hurt.has(c)), lost = (unread && !raw) || (hurt && !raw.replaceAll(LOST, "").replaceAll(STRAY, ""));
      const doubt = lost || hurt || (unread && !/^[\d\s.,:;()\-–/]*$/.test(raw)) || (odd && looksLatin([raw]) < 1) || bad > 0 || doubtful(w, raw);
      if (doubt) unsure++;
      // a word nothing is known of leaves a mark, not a hole
      const text = lost ? STRAY : visarga(raw.replaceAll(STRAY, "").replaceAll(LOST, STRAY), models).replace(/(?<=[०-९])[॰0]|[॰0](?=[०-९])/g, "०");
      if (text && glued) {
        const before = out.pop()!, sure = !doubt && !before.startsWith("⟦");
        out.push(sure ? before + text : `⟦${(before + text).replace(/[⟦⟧]/g, "")}⟧`);
      } else if (text) out.push(doubt ? `⟦${text}⟧` : text);
      glued = false;
      w = []; unread = false; odd = false;
    };
    for (const g of p) {
      if (g.code === -1) {
        end();
        // a line that ends in a hyphen goes on in the next: nothing stands between
        glued = !!g.turn && /[\u0900-\u0963]-⟧?$/.test(out[out.length - 1] ?? "");
        continue;
      }
      w.push(solver.indexOf(g.font, g.code));
      if (solver.kinds.get(g.font) === "unread") unread = true;
      if (solver.odd.has(g.font)) odd = true;
    }
    end();
    if (out.length) lines.push(out.join(" "));
  }
  return { text: lines.join("\n") + "\n", solution, words, unsure };
}
