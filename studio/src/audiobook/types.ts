/* The script of an audiobook: the contract between the reader (readScript, which says who speaks each line) and the
   maker (which gives each line a voice). Shared by both sides: change it only through the lead of the audiobook work. */

export type LineAs = 'plain' | 'thought' | 'letter' | 'phone' | 'whisper' | 'shout' | 'impression';

export type Line = {
  id: string;
  /** A Cast id. 'narrator' is always in the cast. */
  who: string;
  /** Exact characters of the section's text: joining every line's `text` gives the section back, character for character. */
  text: string;
  /** What the voice is given: the marks gone, numbers and abbreviations read out. Empty when there is nothing to say. */
  spoken: string;
  as: LineAs;
  /** False when the reader is guessing who speaks. */
  sure: boolean;
  /** Plain words the writer reads: how the reader knows. */
  why: string;
  pauseAfterMs: number;
};

export type Sex = 'woman' | 'man' | 'girl' | 'boy' | 'unknown';
export type Age = 'child' | 'young' | 'adult' | 'old' | 'unknown';

export type Cast = {
  id: string;
  name: string;
  aliases: string[];
  sex: Sex;
  age: Age;
  /** Plain words the writer reads: what in the text says so. */
  evidence: string;
  lines: number;
};

export type ScriptSection = { id: string; title: string; lines: Line[] };
export type Script = { cast: Cast[]; sections: ScriptSection[] };

export type SectionIn = { id: string; title: string; text: string };
/** One entry of the writer's own character list. It wins over anything guessed. */
export type Known = { name: string; aliases?: string[]; pronouns?: string };
