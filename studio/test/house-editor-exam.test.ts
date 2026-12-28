import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { readBook, type BookV1 } from '../../src/book/index';
import {
  assertChecksSupportedBySkills,
  countBookWords,
  loadBackup,
  parseChecksList,
  runExamOnBooks,
  type ExamFlagLine,
} from '../../tools/house-editor/exam';
import { loadClosure, stateFromBook } from '../src/closure/index';
import type { SceneReader } from '../src/houseEditor/events';
import { pick, read } from '../src/houseEditor/rules';
import { bookFor } from '../src/houseEditor/store';
import { fixtures } from './fixtures';

/* Part 4.3 — Exam runner tests:
   - Real Beuk backup unwrapping (`{ format: "beuk-backup", ..., book: { ... } }`) and non-zero exit on 0 body words.
   - Exact JSONL lines, whole-sentence quotes, chapter printing, duplicate-chapter warning, and clean word count.
   - Parity with studio's `bookFor()` (including `insStopSet`) on a real fixture book with marks added.
   - Model checks validation (missing/unsupported skill names the skill) and failing-scene non-zero error. */

type Rec = Record<string, unknown>;

function wrapBackup(book: BookV1): Rec {
  return {
    format: 'beuk-backup',
    version: 1,
    exportedAt: '2026-12-25T00:00:00.000Z',
    book,
  };
}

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
  it('unwraps real Beuk backup files, produces exact JSONL lines, prints chapter names, and rejects empty books', async () => {
    const { clean, planted } = makeInventedPair();
    const res = await runExamOnBooks({ cleanBook: clean, plantedBook: planted });

    expect(res.cleanWords).toBe(await countBookWords(clean));
    expect(res.cleanWords).toBe(40);
    expect(res.chapters).toEqual(['Chapter 1', 'Chapter 2', 'Chapter 3']);
    expect(res.duplicateChapters).toEqual([]);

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
    expect(res.lines).toEqual(expected);

    // CLI end-to-end with real `{ format: "beuk-backup", version: 1, exportedAt, book }` files
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'beuk-exam-'));
    try {
      const cleanFile = path.join(tmp, 'clean.beuk-backup.json');
      const plantedFile = path.join(tmp, 'planted.beuk-backup.json');
      const outFile = path.join(tmp, 'flags.jsonl');
      fs.writeFileSync(cleanFile, JSON.stringify(wrapBackup(clean)), 'utf8');
      fs.writeFileSync(plantedFile, JSON.stringify(wrapBackup(planted)), 'utf8');

      const examScript = path.resolve(__dirname, '../../tools/house-editor/exam.ts');
      const tsxCli = path.resolve(__dirname, '../../node_modules/tsx/dist/cli.mjs');
      const stdout = execFileSync(process.execPath, [tsxCli, examScript, cleanFile, plantedFile, '--out', outFile], {
        encoding: 'utf8',
      });
      expect(stdout).toContain('Model: none (rules only)');
      expect(stdout).toContain('Checks: rules only');
      expect(stdout).toContain('Chapters (3):');
      expect(stdout).toContain('Chapter 1');
      expect(stdout).toContain('Chapter 2');
      expect(stdout).toContain('Chapter 3');
      expect(stdout).toContain('Clean copy word count: 40');

      const written = fs
        .readFileSync(outFile, 'utf8')
        .trim()
        .split(/\r?\n/)
        .map((l) => JSON.parse(l) as ExamFlagLine);
      expect(written).toEqual(expected);

      // Empty book (0 body words) must exit non-zero
      const emptyBook = structuredClone(clean);
      emptyBook.sections = emptyBook.sections.map((s) => ({ ...s, content: '' }));
      const emptyFile = path.join(tmp, 'empty.beuk-backup.json');
      fs.writeFileSync(emptyFile, JSON.stringify(wrapBackup(emptyBook)), 'utf8');
      expect(() =>
        execFileSync(process.execPath, [tsxCli, examScript, emptyFile, plantedFile, '--out', outFile], {
          encoding: 'utf8',
          stdio: 'pipe',
        }),
      ).toThrow();
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('matches studio bookFor() flags identically on a real fixture backup with marks added', async () => {
    const fixturePath = path.resolve(__dirname, '../../tests/fixtures/books/real/bookbinders-letter.json');
    const realBook = loadBackup(fixturePath);
    const words = await countBookWords(realBook);
    expect(words).toBeGreaterThan(500);

    // Add a couple of real marks on characters/sections from the fixture book
    const bodySecs = realBook.sections.filter((s) => s.kind === 'body');
    expect(bodySecs.length).toBeGreaterThanOrEqual(2);
    const firstSec = bodySecs[0]!;
    const lastSec = bodySecs[bodySecs.length - 1]!;
    const chars = (realBook.bible?.entries ?? []).filter((e) => e.type === 'character' && e.name);
    const firstChar = chars[0] ?? { id: 'c-fx', name: 'Elena' };

    const bookWithMarks = structuredClone(realBook);
    const marks = {
      dismissed: [],
      secrets: [
        {
          id: 's-fx',
          name: 'letter',
          words: ['letter'],
          knowers: [{ id: 'k-fx', who: firstChar.id, name: firstChar.name, learns: { sec: lastSec.id } }],
        },
      ],
      injuries: [{ id: 'i-fx', who: firstChar.id, name: firstChar.name, part: 'hand' as const, from: { sec: firstSec.id }, until: null }],
      voiceNotes: [{ id: 'v-fx', who: firstChar.id, name: firstChar.name, shorten: 'never' as const, avoid: [] }],
      objects: [],
      gone: [],
    };
    (bookWithMarks.meta as unknown as Rec).houseEditor = marks;

    // Studio path: bookFor(c, state, marks) -> read() -> pick() per body chapter
    const c = await loadClosure();
    const state = stateFromBook(c, bookWithMarks as unknown as Rec);
    const studioInput = bookFor(c, state, marks);
    const studioReport = read(studioInput);
    const examKinds = new Map<string, string>([
      ['secret', 'knows too early'],
      ['object', 'object'],
      ['injury', 'injury'],
      ['position', 'position'],
      ['voice', 'voice'],
    ]);
    const studioFlags: { sec: string; kind: string }[] = [];
    for (const sec of studioInput.sections) {
      for (const f of pick(studioReport.flags, [], sec.id)) {
        const mapped = examKinds.get(f.kind);
        if (mapped) studioFlags.push({ sec: sec.id, kind: mapped });
      }
    }

    // Exam path on the same book
    const examRes = await runExamOnBooks({ cleanBook: bookWithMarks, plantedBook: bookWithMarks });
    const examClean = examRes.lines.filter((l) => l.copy === 'clean').map((l) => l.kind);
    expect(examClean).toEqual(studioFlags.map((x) => x.kind));
  });

  it('detects duplicate chapter names, rejects missing/unsupported skills, and errors when any scene fails', async () => {
    const { clean, planted } = makeInventedPair();
    const dupClean = structuredClone(clean);
    dupClean.sections[1]!.title = dupClean.sections[0]!.title;
    const dupRes = await runExamOnBooks({ cleanBook: dupClean, plantedBook: planted });
    expect(dupRes.duplicateChapters).toEqual([{ name: 'Chapter 1', count: 2 }]);

    const parsed = parseChecksList('object,injury,position');
    expect(parsed.names).toEqual(['object', 'injury', 'position']);
    expect(() => assertChecksSupportedBySkills(['object'], ['filter'])).toThrow(/change/);
    expect(() => assertChecksSupportedBySkills(['voice'], ['change', 'passage', 'filter', 'coref', 'speaker'])).toThrow(
      /speaker/,
    );

    const failingReader: SceneReader = {
      revision: 'fail-test',
      skills: ['change'],
      checks: { object: true },
      async readScene() {
        throw new Error('simulated worker crash');
      },
    };
    await expect(
      runExamOnBooks({ cleanBook: clean, plantedBook: planted, reader: failingReader, checks: { object: true } }),
    ).rejects.toThrow(/could not be read/i);
  });
});
