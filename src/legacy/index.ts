/** Legacy Indian fonts to Unicode: the whole way from a file's letters to text with its doubts marked. */
import { compose, STRAY } from "./compose.js";
import type { LanguageModel } from "./language.js";
import type { ShapeReader } from "./shape.js";
import { looksLatin, Solver, type Solution } from "./solve.js";
import type { LegacyDocument } from "./types.js";

export interface Rescue {
  /** One paragraph per line; words it is unsure of stand in ⟦ ⟧. */
  text: string;
  solution: Solution;
  words: number;
  unsure: number;
}

/** Letters often taken for one another, in print and in typing. */
const LOOKALIKE: [string, string][] = [["द्ध", "द्व"], ["ह्य", "ह्म"], ["ब", "व"], ["ध", "घ"], ["भ", "म"], ["थ", "य"], ["ष", "प"], ["ट", "ठ"], ["ड", "ड़"], ["ढ", "ढ़"], ["ङ", "ड"], ["ि", "ी"], ["ु", "ू"], ["े", "ै"], ["ो", "ौ"], ["द्य", "द्ध"], ["रु", "रू"], ["त्त", "त"], ["ख", "रव"]];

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
  /** An unknown word that one likely misreading would turn into a common one. */
  const suspects = new Map<string, boolean>();
  const suspect = (codes: number[], text: string): boolean => {
    const key = codes.join();
    let is = suspects.get(key);
    if (is !== undefined) return is;
    is = false;
    const parts = text.match(/[\u0900-\u0963]{3,}/g) ?? [];
    const times = often.get(text.replace(/[^\u0900-\u0963]/g, "")) ?? 0;
    // no word, and not spelt like one
    is = parts.some((p) => known(p) === -Infinity && Math.max(...models.map((l) => l.spelling(p))) < (times < 4 ? -3 : -3.6));
    if (!is && parts.some((p) => known(p) === -Infinity) && times < 4) {
      const better = (t: string) => { const q = t.match(/[\u0900-\u0963]{3,}/g) ?? []; return q.length === parts.length && q.every((w) => known(w) > -14.5); };
      const labels = codes.map((c) => solution.codes[c].label);
      for (let i = 0; i < codes.length && !is; i++) {
        const c = solution.codes[codes[i]];
        for (const k of c.candidates.slice(0, 6)) {
          if (k.label === c.label || k.shape < c.candidates[0].shape - 25) continue;
          const t = compose(labels.map((l, j) => (j === i ? k.label : l)));
          if (!t.bad && better(t.text)) { is = true; break; }
        }
      }
      for (const [a, b] of LOOKALIKE) {
        if (is) break;
        for (const [x, y] of [[a, b], [b, a]]) for (let at = text.indexOf(x); at >= 0 && !is; at = text.indexOf(x, at + 1)) is = better(text.slice(0, at) + y + text.slice(at + x.length));
      }
    }
    suspects.set(key, is);
    return is;
  };
  let words = 0, unsure = 0;
  const lines: string[] = [];
  for (const p of doc.paragraphs) {
    const out: string[] = [];
    let w: number[] = [], unread = false, odd = false;
    const end = () => {
      if (!w.length) return;
      const { text: raw, bad } = compose(w.map((c) => solution.codes[c].label));
      words++;
      // a bare figure or stop in a font that could not be read is still what it says
      const doubt = (unread && /[A-Za-z\u0080-\u00ff]/.test(raw)) || (odd && looksLatin([raw]) < 1) || bad > 0 || w.some((c) => solution.codes[c].margin < 4) || suspect(w, raw);
      if (doubt) unsure++;
      const text = visarga(raw.replaceAll(STRAY, ""), models).replace(/(?<=[०-९])[॰0]|[॰0](?=[०-९])/g, "०");
      if (text) out.push(doubt ? `⟦${text}⟧` : text);
      w = []; unread = false; odd = false;
    };
    for (const g of p) {
      if (g.code === -1) { end(); continue; }
      w.push(solver.indexOf(g.font, g.code));
      if (solver.kinds.get(g.font) === "unread") unread = true;
      if (solver.odd.has(g.font)) odd = true;
    }
    end();
    if (out.length) lines.push(out.join(" "));
  }
  return { text: lines.join("\n") + "\n", solution, words, unsure };
}
