/* Types for manuscript-repair.mjs (v1, kept byte for byte as handed over, 2026-12-08), so the studio's TypeScript can import it. */
export type RepairPiece = { kind: 'front' | 'body' | 'back'; type: string; title: string; number: string; body: string[]; given?: { number: string; title: string }; _src?: number[]; _at?: number; _style?: string };
export type RepairNote = { count: number; examples: unknown[] };
export type RepairResult = {
  meta: { title: string; subtitle: string; author: string; titleGiven?: string };
  pieces: RepairPiece[];
  report: { applied: Record<string, RepairNote>; flagged: Record<string, RepairNote>; structure: Record<string, unknown> };
  ledger: Array<{ fate: string; reason?: string; [k: string]: unknown }>;
};
export type RepairOptions = Partial<{ layout: 'auto' | 'asGiven' | 'setApart'; chapterNumbers: 'arabic' | 'asGiven'; partNumbers: 'words' | 'asGiven'; headingCase: 'title' | 'asGiven'; titlesFromContents: boolean; dashes: boolean; quotes: boolean; wrapMin: number; wrapMax: number }>;
export function repairManuscript(paragraphs: string[], options?: RepairOptions): RepairResult;
/** Text in, text out, in the dialect parseManuscript reads: the one the import wires in. */
export function repairText(text: string, options?: RepairOptions): { text: string; report: RepairResult['report']; meta: RepairResult['meta'] };
export function isSetApartText(lines: string[]): boolean;
export function renderText(result: RepairResult): string;
export function numberOf(token: string): number;
export function titleCase(s: string): string;
export function fixMojibake(s: string, onFix?: (bad: string, good: string) => void): string;
export function fixDashes(s: string, count?: Record<string, number>): string;
export function fixQuotes(s: string, count?: Record<string, number>): string;
