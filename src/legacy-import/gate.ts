/**
 * Whether what came out is a book. A file is taken in only when its words are words; one that cannot be read is refused,
 * and one that is no legacy file at all goes the way it always went.
 */
import type { LanguageModel } from "../legacy/language.js";
import type { Solution } from "../legacy/solve.js";
import type { Placed } from "./words.js";

export type State = "none" | "read" | "unreadable";
export interface Gate { state: State; /** Why it is refused: its font is not in the file, or its letters made no words. */ why?: "nofont" | "nowords"; legacy: number; unread: number; known: number; fonts: string[] }

const FEW = 20;
/** The least share of known words in a book. Right readings of the practice files gave 0.70 to 0.97, the same files with
 *  half their consonants exchanged 0.19 to 0.50, with all of them 0.04 to 0.15. */
const KNOWN = 0.45;

/** `gibberish`: the share of the file's own text that is no text, as the import measured it before asking. */
export function judgeRescue(solution: Solution, words: Placed[], models: LanguageModel[], gibberish: number): Gate {
  const legacy = words.filter((w) => w.kind === "legacy"), unread = words.filter((w) => w.kind === "unread");
  let known = 0, of = 0;
  for (const w of legacy) for (const p of w.text.match(/[\u0900-\u0963\u0971-\u097f]{2,}/g) ?? []) { of++; if (models.some((m) => m.word(p) !== null)) known++; }
  // an ordinary font the converter read by its shapes and found only digits in is not named as an old one
  const draws = new Set(solution.codes.filter((c) => /[\u0900-\u097f]/.test(c.label)).map((c) => c.font));
  const fonts = [...new Set(solution.fonts.filter((f) => f.kind === "unread" || (f.kind !== "plain" && draws.has(f.id))).map((f) => f.name.replace(/^[A-Z]{6}\+/, "")))];
  const base = { legacy: legacy.length, unread: unread.length, known: of ? known / of : 0, fonts };
  if (legacy.length + unread.length < FEW) return { state: "none", ...base };
  if (unread.length > legacy.length) return gibberish > 0.3 ? { state: "unreadable", why: "nofont", ...base } : { state: "none", ...base };
  if (of < FEW / 2 || known / of < KNOWN) return gibberish > 0.3 ? { state: "unreadable", why: "nowords", ...base } : { state: "none", ...base };
  return { state: "read", ...base };
}
