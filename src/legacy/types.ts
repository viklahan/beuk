/** One drawn letter of a font: closed outlines in em units (y up) and how far the pen moves. */
export interface GlyphShape {
  contours: Float64Array[]; // x,y pairs, already flattened to straight lines
  advance: number;
}

/** One font of the file. `code` is whatever the file stores for a letter: an 8-bit slot or a glyph number. */
export interface LegacyFont {
  id: string;
  name: string;
  /** Outlines by code; empty when the file does not carry the font. */
  shapes: Map<number, GlyphShape>;
  /** What the file itself says each code means (never trusted for a legacy font). */
  said: Map<number, string>;
  /** Codes whose drawing is damaged or could not be reached: their words are marked, never passed over. */
  damaged?: Set<number>;
}

/** A piece of the text: one code in one font. A code of -1 is a space between words. */
export interface Glyph {
  font: string;
  code: number;
  /** Place on the page, when the file has one (PDF): start x, baseline y, size, page number. */
  x?: number;
  y?: number;
  size?: number;
  page?: number;
  /** A space the file does not hold: only a gap between two letters. */
  gap?: boolean;
  /** A gap (code -1) that is only the end of a line on the page. */
  turn?: boolean;
  /** Before this letter is a space too narrow to be sure of: the words decide. */
  thin?: boolean;
}

/** Text in reading order; one entry per paragraph (Word) or per line of the page (PDF). */
export interface LegacyDocument {
  kind: "pdf" | "docx";
  fonts: Map<string, LegacyFont>;
  paragraphs: Glyph[][];
  notes: string[];
  /** Lays the pages out once more now that the letters are known: stanza numbers and dandas tell columns from rows. */
  arrange?(say: (font: string, code: number) => string): void;
}
