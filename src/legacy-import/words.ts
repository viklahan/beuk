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

const same = (s: string) => s.replace(/ः/g, ":").replace(/[॰०]/g, "0");

/**
 * Every word with its text. The converter's text, without spaces and marks, is the words one after another; the places
 * where it may differ from the bare reading (colon and visarga, nought and the abbreviation ring) keep their length.
 * Where the two do not agree the words cannot be placed, and that is an error, never a guess.
 */
export function placeWords(doc: LegacyDocument, result: Rescue): Placed[] {
  const codes = new Map(result.solution.codes.map((c): [string, Code] => [c.font + "\n" + c.code, c]));
  const kinds = new Map(result.solution.fonts.map((f): [string, Kind] => [f.id, f.kind]));
  const letters: string[] = [], doubt: boolean[] = [];
  let marked = false;
  for (const ch of result.text) {
    if (ch === "⟦") marked = true;
    else if (ch === "⟧") marked = false;
    else if (!/\s/.test(ch)) { letters.push(ch); doubt.push(marked); }
  }
  let at = 0;
  const out: Placed[] = [];
  doc.paragraphs.forEach((p, paragraph) => {
    let from = -1;
    const end = (to: number) => {
      if (from < 0) return;
      const run = p.slice(from, to);
      let kind: Placed["kind"] = run.some((g) => kinds.get(g.font) === "unread") ? "unread" : run.some((g) => kinds.get(g.font) !== "plain") ? "legacy" : "plain";
      const raw = compose(run.map((g: Glyph) => codes.get(g.font + "\n" + g.code)?.label ?? "")).text;
      let want = raw.replaceAll(STRAY, "").replaceAll(LOST, STRAY).replace(/\s+/g, "");
      const hurt = raw.includes(LOST) || (letters[at] === STRAY && run.some((g) => doc.fonts.get(g.font)?.damaged?.has(g.code)));
      if ((kind === "unread" && !raw) || (hurt && !want.replaceAll(STRAY, ""))) want = STRAY;
      const n = [...want].length, got = letters.slice(at, at + n).join("");
      if (same(got) !== same(want)) throw new Error(`the converted text and the file part ways at word ${out.length + 1} (“${want}” against “${got}”)`);
      // a font nothing is known of is given as typed: that is for a report, not for a book; figures and stops are what they say
      if (got === STRAY) kind = "unread";
      else if (kind === "unread" && !run.some((g) => kinds.get(g.font) === "unread" && !/^[\d.,:;()\-–/'"‘’“”!?]*$/.test(codes.get(g.font + "\n" + g.code)?.label ?? ""))) kind = "legacy";
      else if (kind === "plain" && got.includes(STRAY)) kind = "legacy";
      out.push({ paragraph, from, to, text: kind === "unread" ? GAP : got.replaceAll(STRAY, GAP), unsure: doubt.slice(at, at + n).some(Boolean), kind });
      at += n; from = -1;
    };
    p.forEach((g, i) => { if (g.code === -1) end(i); else if (from < 0) from = i; });
    end(p.length);
  });
  if (at !== letters.length) throw new Error("the converted text holds more than the file's words");
  return out;
}
