/**
 * A Word file or PDF typed in a legacy Indian font, made ready for Beuk's import: read, put back in place in Unicode,
 * and checked against its own drawings. The page's worker, the command line and the tests all come through here.
 */
import { rescue } from "../legacy/index.js";
import type { LanguageModel } from "../legacy/language.js";
import type { ShapeReader } from "../legacy/shape.js";
import type { LegacyDocument } from "../legacy/types.js";
import type { Pen } from "../legacy-check/judge.js";
import { check, type CheckResult } from "../legacy-check/index.js";
import { openDocx, rewriteDocx } from "./docx.js";
import { judgeRescue, type Gate } from "./gate.js";
import { inkOf } from "./ink.js";
import { runsOf, type Run } from "./pdf.js";
import { factsOf, shownOf, type Facts, type Show, type Shown } from "./show.js";
import { GAP, placeWords, type Placed } from "./words.js";

/** A word for the author to look at. */
export interface Doubt {
  /** GAP where it could not be read: its picture is then all there is. */
  word: string;
  /** Its places in the book. */
  n: number;
  /** The page of the PDF it first stands on. */
  page?: number;
  /** The words before and after its first place. */
  before: string;
  after: string;
  /** The word as the file draws it: an SVG path and its box. */
  ink?: { d: string; box: [number, number, number, number] };
}
/** A letter whose drawing looks more like another: one question to the author, however many places it stands in. */
export interface LetterDoubt { letter: string; like: string; n: number; page?: number; /** Words it stands in, the most used first. */ words: string[]; ink?: Doubt["ink"] }
export interface Rescued extends Gate {
  language?: string;
  words?: number;
  /** Places of words the converter marked, of words the check doubts, and of words with either. */
  unsure?: number;
  misfits?: number;
  toCheck?: number;
  doubts?: Doubt[];
  letters?: LetterDoubt[];
  check?: CheckResult;
  /** Whether the check was run, and why not. */
  checked?: "yes" | "nofonts" | "failed";
  docx?: Uint8Array;
  runs?: Run[];
  /** For /old-fonts, which asks to be shown the first pages in place of a file to import (Env.show). */
  shown?: Shown;
  facts?: Facts;
}
export interface Env {
  reader: ShapeReader;
  models: LanguageModel[];
  /** The open fonts the check sets the text in; none, and the check is left out and said to be. */
  pens(): Promise<Pen[]>;
  /** Font files for a Word file that does not carry its own (the command line). */
  fonts?: { name: string; data: Uint8Array }[];
  readPdf?(bytes: Uint8Array): Promise<LegacyDocument>;
  progress?(stage: "solve" | "check", done: number): void;
  /** Show the first pages instead of making a file to import; the boxes of the PDF's pages, by number. */
  show?: Show;
  views?: Map<number, number[]>;
}

export async function rescueFile(kind: "docx" | "pdf", bytes: Uint8Array, gibberish: number, env: Env): Promise<Rescued> {
  const open = kind === "docx" ? await openDocx(bytes, env.fonts) : null;
  const doc = open ? open.doc : await env.readPdf!(bytes);
  const result = rescue(doc, env.reader, env.models, (n) => env.progress?.("solve", n));
  const words = placeWords(doc, result), gate = judgeRescue(result.solution, words, env.models, gibberish);
  const facts = env.show ? { facts: factsOf(doc, words) } : {};
  if (gate.state !== "read") return { ...gate, ...facts };
  let checked: Rescued["checked"] = "nofonts", seen: CheckResult | undefined;
  const pens = await env.pens();
  if (pens.length) {
    try { seen = check(doc, result.solution, words, pens, (w) => env.models.some((m) => m.word(w) !== null), (n) => env.progress?.("check", n)); checked = "yes"; }
    catch { checked = "failed"; } // the check is a witness: the book does not wait for it, and the report says it is missing
  }
  const off = new Map((seen?.pages ?? []).flatMap((p) => p.misfits.map((m) => [m.index, m] as const)));
  const list = new Map<string, Doubt>(), letters = new Map<string, LetterDoubt & { of: Map<string, number> }>();
  let toCheck = 0;
  words.forEach((w, i) => {
    if (w.kind === "plain" || !(w.unsure || off.has(i))) return;
    toCheck++;
    const m = off.get(i), run = doc.paragraphs[w.paragraph].slice(w.from, w.to), page = doc.kind === "pdf" ? run[0].page : undefined;
    if (m) {
      const k = m.letter + "\n" + m.likeLetter;
      let l = letters.get(k);
      if (!l) letters.set(k, (l = { letter: m.letter, like: m.likeLetter, n: 0, page, words: [], ink: inkOf(doc, w), of: new Map() }));
      l.n++; l.of.set(w.text, (l.of.get(w.text) ?? 0) + 1);
    }
    if (!w.unsure) return;
    const key = w.text === GAP ? run.map((g) => g.font + g.code).join() : w.text;
    let d = list.get(key);
    if (!d) {
      const near = (o: Placed | undefined) => (o && o.paragraph === w.paragraph ? o.text : "");
      list.set(key, (d = { word: w.text, n: 0, page, before: near(words[i - 1]), after: near(words[i + 1]), ink: inkOf(doc, w) }));
    }
    d.n++;
  });
  if (env.show) {
    return { ...gate, ...facts, language: result.solution.language, words: words.filter((w) => w.kind !== "plain").length, toCheck, checked,
      shown: shownOf(doc, words, (i) => words[i].unsure || off.has(i), env.show, env.views ?? new Map()) };
  }
  return {
    ...gate, language: result.solution.language, words: words.filter((w) => w.kind !== "plain").length, unsure: words.filter((w) => w.kind !== "plain" && w.unsure).length,
    misfits: off.size, toCheck, doubts: [...list.values()].sort((a, b) => b.n - a.n),
    letters: [...letters.values()].sort((a, b) => b.n - a.n).map(({ of, ...l }) => ({ ...l, words: [...of].sort((a, b) => b[1] - a[1]).slice(0, 8).map((x) => x[0]) })), check: seen, checked,
    ...(open ? { docx: rewriteDocx(open, words) } : { runs: runsOf(doc, words) }),
  };
}
