#!/usr/bin/env npx tsx
/**
 * Part 4.3: Planted-error exam runner.
 *
 * Reads two Beuk backup JSON files (one clean, one with planted errors), runs the
 * exact studio house-editor rules and `pick()` chapter by chapter, and writes
 * `flags.jsonl` in the exact format expected by `score_planted.py`:
 *
 *   {"copy":"planted","chapter":"Chapter 5","kind":"injury","quote":"She lifted the trunk with both hands."}
 *
 * Also prints the clean copy's total word count.
 *
 * Usage:
 *   npx tsx tools/house-editor/exam.ts --clean clean.json --planted planted.json --out flags.jsonl
 *   npx tsx tools/house-editor/exam.ts clean.json planted.json [flags.jsonl]
 */

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { countWords, blankMarkupInPlace } from '../../studio/src/houseEditor/text.ts';
import {
  type CovenantCharacter,
  type Flag,
  type Kind,
  type MetaHouseEditor,
  type SectionInput,
  bookFor,
  type StudioStateLike,
} from '../../studio/src/houseEditor/store.ts';
import { pick, read } from '../../studio/src/houseEditor/rules.ts';

export type ExamKind = 'knows too early' | 'object' | 'injury' | 'position' | 'voice';

export interface ExamFlagLine {
  copy: 'clean' | 'planted';
  chapter: string;
  kind: ExamKind;
  quote: string;
}

const KIND_TO_EXAM: Partial<Record<Kind, ExamKind>> = {
  secret: 'knows too early',
  object: 'object',
  injury: 'injury',
  position: 'position',
  voice: 'voice',
};

export interface BeukBackupShape {
  book?: {
    id?: string;
    meta?: {
      language?: string;
      lang?: string;
      houseEditor?: MetaHouseEditor;
    };
    sections?: SectionInput[];
  };
  sections?: SectionInput[];
  chapters?: SectionInput[];
  meta?: {
    language?: string;
    lang?: string;
    houseEditor?: MetaHouseEditor;
  };
  bible?: StudioStateLike['bible'];
  characters?: CovenantCharacter[];
  language?: string;
}

function normalizeBackupToState(raw: BeukBackupShape): StudioStateLike {
  const sections =
    raw.book?.sections ?? raw.sections ?? raw.chapters ?? [];
  const meta = raw.book?.meta ?? raw.meta;
  const bible =
    raw.bible ??
    (Array.isArray(raw.characters) ? { characters: raw.characters } : undefined);
  return {
    book: {
      id: raw.book?.id ?? 'exam-book',
      meta,
      sections,
    },
    bible,
    language: raw.language ?? meta?.language ?? meta?.lang ?? 'en',
  };
}

/**
 * Runs the studio house editor on a single backup object and returns:
 *  - `lines`: flags a writer sees chapter by chapter through `pick()`, filtered to the 5 exam kinds
 *  - `wordCount`: total body words across all sections
 */
export function runExamCopy(
  backup: BeukBackupShape,
  copy: 'clean' | 'planted',
  extraFlags: Flag[] = [],
): { lines: ExamFlagLine[]; wordCount: number } {
  const state = normalizeBackupToState(backup);
  const input = bookFor(state);
  const output = read(input);
  const allFlags = extraFlags.length > 0 ? [...output.flags, ...extraFlags] : output.flags;
  const dismissed = input.meta?.dismissed ?? [];

  const lines: ExamFlagLine[] = [];
  let wordCount = 0;

  for (const sec of input.sections) {
    wordCount += countWords(blankMarkupInPlace(sec.content ?? ''));
    // Flags a writer would see for this chapter through pick()
    const shown = pick(allFlags, dismissed, sec.id);
    for (const flag of shown) {
      const mapped = KIND_TO_EXAM[flag.kind];
      if (!mapped) continue;
      const quote = (flag.quote ?? '').trim();
      const chapter = (sec.title ?? '').trim();
      if (!quote || !chapter) continue;
      lines.push({
        copy,
        chapter,
        kind: mapped,
        quote,
      });
    }
  }

  return { lines, wordCount };
}

/**
 * Runs the full clean + planted exam pair, writes `flags.jsonl` when `outPath` is given,
 * and returns all lines + clean copy word count.
 */
export function runExamPair(params: {
  clean: BeukBackupShape;
  planted: BeukBackupShape;
  outPath?: string;
}): { lines: ExamFlagLine[]; cleanWords: number } {
  const cleanRes = runExamCopy(params.clean, 'clean');
  const plantedRes = runExamCopy(params.planted, 'planted');
  const lines = [...cleanRes.lines, ...plantedRes.lines];

  if (params.outPath) {
    fs.mkdirSync(path.dirname(path.resolve(params.outPath)), { recursive: true });
    const body = lines.map((l) => JSON.stringify(l)).join('\n') + (lines.length ? '\n' : '');
    fs.writeFileSync(params.outPath, body, 'utf8');
  }

  return { lines, cleanWords: cleanRes.wordCount };
}

function main() {
  const args = process.argv.slice(2);
  let cleanPath: string | null = null;
  let plantedPath: string | null = null;
  let outPath = 'flags.jsonl';

  const positional: string[] = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--clean' && args[i + 1]) cleanPath = args[++i];
    else if (args[i] === '--planted' && args[i + 1]) plantedPath = args[++i];
    else if ((args[i] === '--out' || args[i] === '-o') && args[i + 1]) outPath = args[++i];
    else if (!args[i].startsWith('-')) positional.push(args[i]);
  }

  if (!cleanPath && positional[0]) cleanPath = positional[0];
  if (!plantedPath && positional[1]) plantedPath = positional[1];
  if (positional[2]) outPath = positional[2];

  if (!cleanPath || !plantedPath) {
    console.error(
      'Usage: npx tsx tools/house-editor/exam.ts --clean <clean.json> --planted <planted.json> [--out flags.jsonl]',
    );
    process.exit(1);
  }

  const clean = JSON.parse(fs.readFileSync(path.resolve(cleanPath), 'utf8')) as BeukBackupShape;
  const planted = JSON.parse(fs.readFileSync(path.resolve(plantedPath), 'utf8')) as BeukBackupShape;

  const { lines, cleanWords } = runExamPair({ clean, planted, outPath });
  console.log(`Clean copy word count: ${cleanWords}`);
  console.log(`Wrote ${lines.length} flags -> ${outPath}`);
}

const isEntry =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isEntry) {
  main();
}
