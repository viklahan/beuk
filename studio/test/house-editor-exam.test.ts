import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { type BeukBackupShape, runExamPair } from '../../tools/house-editor/exam.ts';

describe('Part 4.3: Planted-error exam runner (tools/house-editor/exam.ts)', () => {
  it('writes exact expected flags.jsonl lines for an invented clean/planted pair and integrates with score_planted.py', () => {
    const sharedChars = [
      { id: 'c_mara', name: 'Mara' },
      { id: 'c_tomas', name: 'Tomas' },
    ];
    const sharedMeta = {
      houseEditor: {
        dismissed: [],
        secrets: [
          {
            id: 'sec_map',
            name: 'The hidden map',
            words: ['harbour map'],
            knowers: [
              { id: 'k1', who: 'c_tomas', name: 'Tomas', learns: { sec: 'ch2', quote: 'Mara showed him' } },
            ],
          },
        ],
        injuries: [
          {
            id: 'inj_1',
            who: 'c_mara',
            name: 'Mara',
            part: 'wrist' as const,
            from: { sec: 'ch1', quote: 'Mara sprained her wrist' },
            until: null,
          },
        ],
        objects: [
          {
            id: 'obj_1',
            name: 'brass key',
            words: ['brass key'],
            who: 'c_tomas',
            whoName: 'Tomas',
            from: { sec: 'ch1', quote: 'Tomas handed the brass key' },
            until: null,
          },
        ],
        voiceNotes: [
          { id: 'vn_1', who: 'c_tomas', name: 'Tomas', contractions: 'never' as const, neverSays: [] },
        ],
      },
    };

    const clean: BeukBackupShape = {
      book: {
        meta: { language: 'en', ...sharedMeta },
        sections: [
          {
            id: 'ch1',
            title: 'Chapter 1',
            content: 'Mara sprained her wrist by the pier. Tomas handed the brass key to the clerk. "I do not know the way," Tomas said.',
          },
          {
            id: 'ch2',
            title: 'Chapter 2',
            content: 'Mara showed him the harbour map at noon. [TK note ignored by exam kinds]',
          },
        ],
      },
      bible: { characters: sharedChars },
    };

    const planted: BeukBackupShape = {
      book: {
        meta: { language: 'en', ...sharedMeta },
        sections: [
          {
            id: 'ch1',
            title: 'Chapter 1',
            content: [
              'Mara sprained her wrist by the pier.',
              'Tomas handed the brass key to the clerk.',
              '"Where is the harbour map?" Tomas asked.',
              '"I don\'t trust the tide," Tomas said.',
            ].join(' '),
          },
          {
            id: 'ch2',
            title: 'Chapter 2',
            content: [
              'Mara showed him the harbour map at noon.',
              'Mara hauled the wooden trunk with both hands.',
              'Tomas drew the brass key from his coat.',
            ].join(' '),
          },
        ],
      },
      bible: { characters: sharedChars },
    };

    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'he-exam-'));
    try {
      const outPath = path.join(tmp, 'flags.jsonl');
      const { lines, cleanWords } = runExamPair({ clean, planted, outPath });

      assert.ok(cleanWords > 20, 'expected real clean copy word count');
      assert.equal(lines.filter((l) => l.copy === 'clean').length, 0, 'clean copy should produce 0 exam flags');

      const plantedLines = lines.filter((l) => l.copy === 'planted');
      const kinds = plantedLines.map((l) => l.kind).sort();
      assert.deepEqual(kinds, ['injury', 'knows too early', 'object', 'voice']);
      assert.ok(plantedLines.every((l) => l.chapter === 'Chapter 1' || l.chapter === 'Chapter 2'));

      // Verify V's score_planted.py accepts our generated flags.jsonl cleanly
      const pyCheck = execFileSync(
        'python3',
        [
          '-c',
          `import sys; sys.path.insert(0, "aris-training-2"); import score_planted as sp; from pathlib import Path; flags = sp.read_flags(Path(${JSON.stringify(outPath)})); print(len(flags))`,
        ],
        { encoding: 'utf8' },
      );
      assert.equal(pyCheck.trim(), '4');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
