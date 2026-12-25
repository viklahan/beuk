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

/** The parts of a word a word list can know. */
const parts = (w: string) => w.match(/[\u0900-\u0963]{2,}/g) ?? [];
/** Drawings are compared across very different hands, and one hand's ए can come near another's ष्ट. Where the letter as
 *  read makes known words in several places, and as the drawing suggests makes none, the drawing alone does not count. */
const SENSE = { words: 3, read: 0.7, like: 0.1 };

/** Words in a part of a Word file. */
export const PART = 300;

export function check(doc: LegacyDocument, solution: Solution, placed: Placed[], pens: Pen[], known: (word: string) => boolean, progress?: (done: number) => void): CheckResult {
  const words = wordsOf(doc, solution.codes);
  if (words.length !== placed.length) throw new Error("the words of the check and of the book are not the same");
  const names = new Map(solution.fonts.map((f) => [f.id, f.name] as const));
  const judge = new Judge(doc, new Map(solution.fonts.map((f) => [f.id, f.frame])), pens);
  const doubts = new Map<Code, { label: string; margin: number }>();
  for (const e of judge.gather(solution.codes, words, progress)) { const v = doubtOf(e); if (v.margin > 0) doubts.set(e.code, v); }
  const inWords = new Map<Code, Map<string, [boolean, boolean]>>();
  const at = new Map(solution.codes.map((c) => [c.font + "\n" + c.code, c] as const));
  for (const w of words) for (const c of new Set(w.pieces.map((p) => at.get(p.font + "\n" + p.code)!))) {
    const v = doubts.get(c);
    if (!v) continue;
    let m = inWords.get(c);
    if (!m) inWords.set(c, (m = new Map()));
    if (m.has(w.text) || !parts(w.text).length) continue;
    const like = compose(w.pieces.map((p) => (at.get(p.font + "\n" + p.code) === c ? v.label : p.label)));
    const all = (t: string) => { const l = parts(t); return l.length > 0 && l.every(known); };
    m.set(w.text, [all(w.text), !like.bad && all(like.text)]);
  }
  for (const [c, m] of inWords) {
    const n = m.size, read = [...m.values()].filter((x) => x[0]).length, like = [...m.values()].filter((x) => x[1]).length;
    if (n >= SENSE.words && read >= SENSE.read * n && like <= SENSE.like * n) doubts.delete(c);
  }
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
