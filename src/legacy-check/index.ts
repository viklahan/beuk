/**
 * The final check: every recovered page is set again and held against the page itself, letter by letter.
 *
 * It knows no answer. It says, for each page, how many words stand as they are drawn, and names those that do not.
 */
import { compose, STRAY } from "../legacy/compose.js";
import type { Code, Solution } from "../legacy/solve.js";
import type { LegacyDocument } from "../legacy/types.js";
import type { Placed } from "../legacy-import/words.js";
import { wordsOf } from "./cut.js";
import { Judge, type Pen } from "./judge.js";
import { doubtOf } from "./verdict.js";

export interface Misfit { word: string; /** What the drawing looks like instead: a proposal, never an answer. */ like: string; letter: string; likeLetter: string; page: number; paragraph: number; /** Its place among the document's words. */ index: number }
export interface PageResult {
  /** The page of a PDF. A Word file has no pages: its parts of about 300 words, counted from 1. */
  page: number;
  words: number;
  /** Words with a letter that has no drawing in the file: they cannot be compared, and are not counted as right. */
  unseen: number;
  misfits: Misfit[];
}
export interface CheckResult { pages: PageResult[]; words: number; unseen: number; misfits: number; doubted: { letter: string; like: string; font: string; count: number; margin: number }[] }

/** Words in a part of a Word file. */
export const PART = 300;

export function check(doc: LegacyDocument, solution: Solution, placed: Placed[], pens: Pen[], progress?: (done: number) => void): CheckResult {
  const words = wordsOf(doc, solution.codes);
  if (words.length !== placed.length) throw new Error("the words of the check and of the book are not the same");
  const names = new Map(solution.fonts.map((f) => [f.id, f.name] as const));
  const judge = new Judge(doc, new Map(solution.fonts.map((f) => [f.id, f.frame])), pens);
  const doubts = new Map<Code, { label: string; margin: number }>();
  for (const e of judge.gather(solution.codes, words, progress)) { const v = doubtOf(e); if (v.margin > 0) doubts.set(e.code, v); }
  const at = new Map(solution.codes.map((c) => [c.font + "\n" + c.code, c] as const));
  const pages = new Map<number, PageResult>();
  let count = 0;
  words.forEach((w, index) => {
    if (placed[index].kind === "plain") return;
    const page = doc.kind === "pdf" ? w.page : 1 + Math.floor(count / PART);
    count++;
    let r = pages.get(page);
    if (!r) pages.set(page, (r = { page, words: 0, unseen: 0, misfits: [] }));
    r.words++;
    const codes = w.pieces.map((p) => at.get(p.font + "\n" + p.code)!);
    if (codes.some((c, i) => c.fixed && c.label !== "" && !doc.fonts.get(w.pieces[i].font)?.shapes.get(w.pieces[i].code)?.contours.length)) { r.unseen++; return; }
    const off = codes.filter((c) => doubts.has(c)).sort((a, b) => doubts.get(b)!.margin - doubts.get(a)!.margin)[0];
    if (!off) return;
    const like = compose(codes.map((c) => (c === off ? doubts.get(c)!.label : c.label)));
    r.misfits.push({ word: placed[index].text, like: like.bad ? "" : like.text.replaceAll(STRAY, ""), letter: off.label, likeLetter: doubts.get(off)!.label, page, paragraph: w.paragraph, index });
  });
  const list = [...pages.values()].sort((a, b) => a.page - b.page);
  return {
    pages: list, words: count, unseen: list.reduce((a, p) => a + p.unseen, 0), misfits: list.reduce((a, p) => a + p.misfits.length, 0),
    doubted: [...doubts].map(([c, v]) => ({ letter: c.label, like: v.label, font: names.get(c.font) ?? "", count: c.count, margin: Math.round(v.margin * 1000) / 1000 })),
  };
}
