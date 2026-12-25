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
import { placeWords, type Placed } from "./words.js";

/** A word for the author to look at. */
export interface Doubt {
  word: string;
  /** Its places in the book. */
  n: number;
  /** The converter was not sure of it; its drawing looks more like another letter. */
  unsure: boolean;
  shape: boolean;
  /** What the drawing looks like instead. */
  like?: string;
  /** The page of the PDF it first stands on. */
  page?: number;
  /** The words before and after its first place. */
  before: string;
  after: string;
  /** The word as the file draws it: an SVG path and its box. */
  ink?: { d: string; box: [number, number, number, number] };
}
export interface Rescued extends Gate {
  language?: string;
  words?: number;
  /** Places of words the converter marked, of words the check doubts, and of words with either. */
  unsure?: number;
  misfits?: number;
  toCheck?: number;
  doubts?: Doubt[];
  check?: CheckResult;
  /** Whether the check was run, and why not. */
  checked?: "yes" | "nofonts" | "failed";
  docx?: Uint8Array;
  runs?: Run[];
}
export interface Env {
  reader: ShapeReader;
  models: LanguageModel[];
  /** The open fonts the check sets the text in; none, and the check is left out and said to be. */
  pens(): Promise<Pen[]>;
  readPdf?(bytes: Uint8Array): Promise<LegacyDocument>;
  progress?(stage: "solve" | "check", done: number): void;
}

export async function rescueFile(kind: "docx" | "pdf", bytes: Uint8Array, gibberish: number, env: Env): Promise<Rescued> {
  const open = kind === "docx" ? await openDocx(bytes) : null;
  const doc = open ? open.doc : await env.readPdf!(bytes);
  const result = rescue(doc, env.reader, env.models, (n) => env.progress?.("solve", n));
  const words = placeWords(doc, result), gate = judgeRescue(result.solution, words, env.models, gibberish);
  if (gate.state !== "read") return gate;
  let checked: Rescued["checked"] = "nofonts", seen: CheckResult | undefined;
  const pens = await env.pens();
  if (pens.length) {
    try { seen = check(doc, result.solution, words, pens, (n) => env.progress?.("check", n)); checked = "yes"; }
    catch { checked = "failed"; } // the check is a witness: the book does not wait for it, and the report says it is missing
  }
  const off = new Map((seen?.pages ?? []).flatMap((p) => p.misfits.map((m) => [m.index, m] as const)));
  const list = new Map<string, Doubt>();
  let toCheck = 0;
  words.forEach((w, i) => {
    if (w.kind === "plain" || !(w.unsure || off.has(i))) return;
    toCheck++;
    const m = off.get(i), key = w.text;
    let d = list.get(key);
    if (!d) {
      const near = (o: Placed | undefined) => (o && o.paragraph === w.paragraph ? o.text : "");
      list.set(key, (d = { word: w.text, n: 0, unsure: false, shape: false, before: near(words[i - 1]), after: near(words[i + 1]), ink: inkOf(doc, w) }));
      if (doc.kind === "pdf") d.page = doc.paragraphs[w.paragraph][w.from].page;
    }
    d.n++; d.unsure ||= w.unsure; d.shape ||= !!m;
    if (m?.like && m.like !== w.text) d.like ??= m.like;
  });
  return {
    ...gate, language: result.solution.language, words: words.filter((w) => w.kind !== "plain").length, unsure: words.filter((w) => w.kind !== "plain" && w.unsure).length,
    misfits: off.size, toCheck, doubts: [...list.values()].sort((a, b) => +b.shape - +a.shape || b.n - a.n), check: seen, checked,
    ...(open ? { docx: rewriteDocx(open, words) } : { runs: runsOf(doc, words) }),
  };
}
