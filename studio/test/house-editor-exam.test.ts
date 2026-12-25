import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { readBook, type BookV1 } from '../../src/book/index';
import { countBookWords, runExamOnBooks, type ExamFlagLine } from '../../tools/house-editor/exam';
import { fixtures } from './fixtures';

/* Part 4.3 — Exam runner test on a small invented pair of clean and planted Beuk backup books.
   Checks exact JSONL output lines, whole-sentence quotes as the book holds them, kind mapping
   (`secret` -> `knows too early`), exclusion of non-exam kinds, and clean-copy word count. */

type Rec = Record<string, unknown>;

function makeInventedPair(): { clean: BookV1; planted: BookV1 } {
  const baseRaw = structuredClone(fixtures('real').find((x) => x.name === 'real/bookbinders-letter')!.book) as Rec & {
    meta: Rec;
    sections: Rec[];
    bible?: Rec;
  };
  const bodyTemplate = baseRaw.sections.find((s) => s.kind === 'body')!;

  const buildCopy = (chapters: { id: string; title: string; content: string }[], houseEditor: Rec): BookV1 => {
    const raw = structuredClone(baseRaw);
    raw.meta.bookId = 'urn:uuid:exam-invented-book';
    raw.meta.language = 'en';
    raw.meta.houseEditor = houseEditor;
    raw.bible = {
      entries: [
        { id: 'c1', type: 'character', name: 'Nora Vale', aliases: ['Nora'], description: '', notes: '', imageId: null, tags: [], exactCase: false, exclude: [] },
        { id: 'c2', type: 'character', name: 'Bram Holt', aliases: ['Bram'], description: '', notes: '', imageId: null, tags: [], exactCase: false, exclude: [] },
      ],
    };
    raw.sections = chapters.map((ch, i) => ({
      ...structuredClone(bodyTemplate),
      id: ch.id,
      kind: 'body',
      type: 'chapter',
      number: String(i + 1),
      title: ch.title,
      content: ch.content,
      scenes: [],
    }));
    raw.activeId = chapters[0]!.id;
    const parsed = readBook(raw);
    if (parsed.status !== 'ok') throw new Error('Invalid test book');
    return parsed.book;
  };

  const marks: Rec = {
    secrets: [
      {
        id: 'sec-1',
        name: 'harbour ledger',
        words: ['harbour ledger'],
        knowers: [{ id: 'k-1', who: 'c1', name: 'Nora Vale', learns: { sec: 's3' } }],
      },
    ],
    injuries: [{ id: 'inj-1', who: 'c1', name: 'Nora Vale', part: 'hand', from: { sec: 's1' }, until: null }],
    objects: [{ id: 'obj-1', name: 'brass compass', words: ['compass'], who: 'c2', whoName: 'Bram Holt', from: { sec: 's1' }, until: null }],
    voiceNotes: [{ id: 'vn-1', who: 'c2', name: 'Bram Holt', shorten: 'never', avoid: [] }],
  };

  const clean = buildCopy(
    [
      { id: 's1', title: 'Chapter 1', content: 'Nora locked the boathouse gate. Bram left the brass compass with the clerk.' },
      { id: 's2', title: 'Chapter 2', content: 'Nora walked quietly along the dry pier. Bram checked the mooring line.' },
      { id: 's3', title: 'Chapter 3', content: '“I will not leave before dusk,” said Bram. Bram told Nora about the harbour ledger.' },
    ],
    marks,
  );

  const planted = buildCopy(
    [
      {
        id: 's1',
        title: 'Chapter 1',
        content: '“Hide the harbour ledger tonight,” said Nora. [TK check tide]',
      },
      {
        id: 's2',
        title: 'Chapter 2',
        content: 'Nora lifted the heavy iron chest with both hands. Bram drew the compass from his coat.',
      },
      {
        id: 's3',
        title: 'Chapter 3',
        content: '“I won’t leave before dusk,” said Bram. Bram told Nora about the harbour ledger.',
      },
    ],
    marks,
  );

  return { clean, planted };
}

describe('4.3 exam runner (tools/house-editor/exam.ts)', () => {
  it('produces exact expected JSONL lines and clean word count on an invented clean/planted book pair', async () => {
    const { clean, planted } = makeInventedPair();
    const { lines, cleanWords } = await runExamOnBooks({ cleanBook: clean, plantedBook: planted });

    expect(cleanWords).toBe(countBookWords(clean));
    expect(cleanWords).toBe(40);

    // Exact expected lines: clean has 0 flags; planted has secret->knows too early, object, injury, voice;
    // non-exam leftover ([TK check tide]) is left out; quotes keep original curly punctuation from the book.
    const expected: ExamFlagLine[] = [
      {
        copy: 'planted',
        chapter: 'Chapter 1',
        kind: 'knows too early',
        quote: '“Hide the harbour ledger tonight,” said Nora.',
      },
      {
        copy: 'planted',
        chapter: 'Chapter 2',
        kind: 'object',
        quote: 'Bram drew the compass from his coat.',
      },
      {
        copy: 'planted',
        chapter: 'Chapter 2',
        kind: 'injury',
        quote: 'Nora lifted the heavy iron chest with both hands.',
      },
      {
        copy: 'planted',
        chapter: 'Chapter 3',
        kind: 'voice',
        quote: '“I won’t leave before dusk,” said Bram.',
      },
    ];
    expect(lines).toEqual(expected);

    // Also verify CLI end-to-end writing flags.jsonl and printing clean word count
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'beuk-exam-'));
    try {
      const cleanFile = path.join(tmp, 'clean.json');
      const plantedFile = path.join(tmp, 'planted.json');
      const outFile = path.join(tmp, 'flags.jsonl');
      fs.writeFileSync(cleanFile, JSON.stringify(clean), 'utf8');
      fs.writeFileSync(plantedFile, JSON.stringify(planted), 'utf8');

      const examScript = path.resolve(__dirname, '../../tools/house-editor/exam.ts');
      const tsxCli = path.resolve(__dirname, '../../node_modules/tsx/dist/cli.mjs');
      const stdout = execFileSync(process.execPath, [tsxCli, examScript, cleanFile, plantedFile, '--out', outFile], {
        encoding: 'utf8',
      });
      expect(stdout).toContain('Clean copy word count: 40');
      const written = fs
        .readFileSync(outFile, 'utf8')
        .trim()
        .split(/\r?\n/)
        .map((l) => JSON.parse(l) as ExamFlagLine);
      expect(written).toEqual(expected);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
