/** From what the pictures say of a letter to one answer: is its reading doubted, and what does it look like instead? */
import type { Evidence } from "./judge.js";

export const RULE = {
  /** A rival must fit at least this much better, in every open font. */
  clear: 0.01,
  /** The book has another key for the rival's letter: this drawing, unlike that key's, is then hardly that letter too. */
  taken: 0.06,
  /** … counted in full from this difference between the two drawings on. */
  unlike: 0.12,
};

export function doubtOf(e: Pick<Evidence, "own" | "rivals" | "twin">, rule = RULE): { label: string; margin: number } {
  let label = "", margin = -Infinity;
  for (const r of e.rivals) {
    let m = Infinity;
    for (let i = 0; i < e.own.length; i++) m = Math.min(m, e.own[i] - r.far[i]);
    if (r.held) {
      // the other key really is that letter where it fits it well; two keys that swapped letters fit each other's better
      let holds = 0;
      for (let i = 0; i < e.own.length; i++) holds += r.far[i] - r.held.far[i];
      if (holds > 0) m -= rule.taken * Math.min(1, r.held.apart / rule.unlike);
    }
    m -= rule.clear;
    if (m > margin) { margin = m; label = r.label; }
  }
  return { label, margin };
}
