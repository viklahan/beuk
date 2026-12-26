/**
 * The words of a converted book, each at its place in the file.
 *
 * The converter (src/legacy) gives one text for the whole book. An import needs to know which letters of the file each
 * word came from, so that the word can be put back where it stood: its heading, its note, its cell, its page.
 */
import { compose, STRAY } from "../legacy/compose.js";
import type { Rescue } from "../legacy/index.js";
import { LOST, type Code, type Kind } from "../legacy/solve.js";
import type { Glyph, LegacyDocument } from "../legacy/types.js";

/** Stands in the book where a letter or a word could not be read at all. Never the raw codes: they are no text. */
export const GAP = "[…]";

export interface Placed {
  /** The paragraph of the document, and the word's letters in it: [from, to). */
  paragraph: number;
  from: number;
  to: number;
  /** As the converter gives it, GAP for what it could not read. Empty where its letters draw nothing. */
  text: string;
  /** The converter itself is unsure of it. */
  unsure: boolean;
  /** legacy: at least one letter of it is of a legacy font. unread: nothing of it could be read. */
  kind: "plain" | "legacy" | "unread";
}

/**
 * Every word with its text. The converter says which letters each word of its text came from (Rescue.made); here every
 * run of letters in the document gets the word that was made of it. Two words set with a hair of space between them are
 * two runs, where the converter took them apart.
 *
 * What the converter left out (a rule drawn with dashes, the half letter that draws a bullet) has no word: its text is
 * empty, unless it stands in an ordinary font, where it is what it says.
 */
export function placeWords(doc: LegacyDocument, result: Rescue): Placed[] {
  if (!result.made) throw new Error("the converter does not say where its words stand");
  const codes = new Map(result.solution.codes.map((c): [string, Code] => [c.font + "\n" + c.code, c]));
  const kinds = new Map(result.solution.fonts.map((f): [string, Kind] => [f.id, f.kind]));
  const labels = (run: Glyph[]) => run.map((g) => codes.get(g.font + "\n" + g.code)?.label ?? "");
  const out: Placed[] = [];
  const byParagraph = new Map<number, NonNullable<Rescue["made"]>>();
  for (const m of result.made) { const l = byParagraph.get(m.paragraph); if (l) l.push(m); else byParagraph.set(m.paragraph, [m]); }
  doc.paragraphs.forEach((p, paragraph) => {
    const made = byParagraph.get(paragraph) ?? [];
    // letters that stand together and went into the same word (-1: into none)
    const runs: { from: number; to: number; of: number }[] = [];
    let of = 0;
    for (let i = 0; i < p.length; i++) {
      if (p[i].code === -1) continue;
      while (of < made.length && made[of].to <= i) of++;
      const now = of < made.length && made[of].from <= i ? of : -1, last = runs[runs.length - 1];
      if (last && last.to === i && last.of === now) last.to++; else runs.push({ from: i, to: i + 1, of: now });
    }
    for (let r = 0; r < runs.length; ) {
      const here = made[runs[r].of], over: [number, number][] = [];
      do over.push([runs[r].from, runs[r].to]); while (++r < runs.length && here && runs[r].of === runs[r - 1].of);
      const texts = here ? parted(here.text.replace(/\s+/g, ""), over.map(([a, b]) => labels(p.slice(a, b)))) : [];
      over.forEach(([a, b], k) => {
        const run = p.slice(a, b);
        let kind: Placed["kind"] = run.some((g) => kinds.get(g.font) === "unread") ? "unread" : run.some((g) => kinds.get(g.font) !== "plain") ? "legacy" : "plain";
        const got = here ? texts[k] : kind === "plain" ? compose(labels(run)).text.replaceAll(STRAY, "").replaceAll(LOST, STRAY).replace(/\s+/g, "") : "";
        // a font nothing is known of is given as typed: that is for a report, not for a book; figures and stops are what they say
        if (got === STRAY) kind = "unread";
        else if (kind === "unread" && (!got || !run.some((g) => kinds.get(g.font) === "unread" && !/^[\d.,:;()\-–/'"‘’“”!?]*$/.test(codes.get(g.font + "\n" + g.code)?.label ?? "")))) kind = "legacy";
        else if (kind === "plain" && got.includes(STRAY)) kind = "legacy";
        out.push({ paragraph, from: a, to: b, text: kind === "unread" ? GAP : got.replaceAll(STRAY, GAP), unsure: here?.unsure ?? false, kind });
      });
    }
  });
  return out;
}

/** A word that a hyphen carries over a line end, cut again where the lines part: each line keeps what stands on it. */
function parted(text: string, lines: string[][]): string[] {
  const out: string[] = [];
  for (const line of lines.slice(0, -1)) {
    // the text may be a letter longer or shorter than the bare reading (the bow and its dot are one), the hyphen is there
    const about = compose(line).text.replaceAll(STRAY, "").length;
    let cut = -1;
    for (let i = text.indexOf("-"); i >= 0; i = text.indexOf("-", i + 1)) if (cut < 0 || Math.abs(i + 1 - about) < Math.abs(cut - about)) cut = i + 1;
    if (cut < 0) cut = Math.min(about, text.length);
    out.push(text.slice(0, cut)); text = text.slice(cut);
  }
  return [...out, text];
}
