/* Types for repair-for-import.mjs (Beuk's wrapper over manuscript-repair.mjs), so the studio's TypeScript can import it. */
import type { RepairOptions, RepairResult } from './manuscript-repair.mjs';
export type RepairHeading = { made: string; given: string };
export type RepairForImport = {
  text: string;
  report: RepairResult['report'];
  meta: RepairResult['meta'];
  /** running headers the repair removed, as the file gave them */
  headers: string[];
  /** scene breaks the repair read (the reader's own placeholder and "***" left out) */
  breaks: string[];
  /** each heading the repair made, beside the line(s) the file gave for it; empty when the counts do not match */
  headings: RepairHeading[];
  /** lines the repair joined into the paragraph before them */
  joined: number;
  /** chapter titles the repair took from the file's contents page */
  fromContents: string[];
};
export function repairForImport(text: string, options?: RepairOptions): RepairForImport;
