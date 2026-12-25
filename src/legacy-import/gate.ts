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

/** `gibberish`: the share of the file's own text that is no text, as the import measured it before asking. */
export function judgeRescue(solution: Solution, words: Placed[], models: LanguageModel[], gibberish: number): Gate {
  const legacy = words.filter((w) => w.kind === "legacy"), unread = words.filter((w) => w.kind === "unread");
  let known = 0, of = 0;
  for (const w of legacy) for (const p of w.text.match(/[\u0900-\u0963\u0971-\u097f]{2,}/g) ?? []) { of++; if (models.some((m) => m.word(p) !== null)) known++; }
  const fonts = [...new Set(solution.fonts.filter((f) => f.kind !== "plain").map((f) => f.name.replace(/^[A-Z]{6}\+/, "")))];
  const base = { legacy: legacy.length, unread: unread.length, known: of ? known / of : 0, fonts };
  if (legacy.length + unread.length < FEW) return { state: "none", ...base };
  if (unread.length > legacy.length) return gibberish > 0.3 ? { state: "unreadable", why: "nofont", ...base } : { state: "none", ...base };
  if (of < FEW / 2 || known / of < 0.6) return gibberish > 0.3 ? { state: "unreadable", why: "nowords", ...base } : { state: "none", ...base };
  return { state: "read", ...base };
}
