import { describe, expect, it } from 'vitest';
import { buildExamBook, markExam, readCsv, report } from '../../tools/house-editor/exam-book';

/* The exam-book runner: a folder of plain files in, marks out. The story here is invented for this test. */

const csv = (head: string, ...rows: string[][]) => [head, ...rows.map((r) => r.map((x) => `"${x.replace(/"/g, '""')}"`).join(','))].join('\n');
const files = {
  book: [
    '# The Weir', '',
    '## 1. The Fall', '', 'Nora Vale slipped on the weir and broke her left wrist.', '', 'Bram Holt tied it up with his scarf.', '', '* * *', '',
    'By dusk the rain had stopped. Old Tam died before the lamps were lit.', '',
    '## 2. The Trunk', '', 'Nora waited while Bram lifted the trunk.', '', '“We should go,” said Bram.', '',
    'Nora remembered how Tam used to laugh.', '', 'Bram pushed the gate open and went through.', '',
  ].join('\n'),
  people: csv('name,also_called,way_of_talking', ['Nora Vale', 'Nora', 'plain'], ['Bram Holt', 'Bram', 'plain'], ['Tam', 'Old Tam; the ferryman', 'plain']),
  marks: csv('kind,who,what,words,chapter,sentence', ['injury', 'Nora', 'left wrist', '', '1', 'Nora Vale slipped on the weir and broke her left wrist.'], ['gone', 'Tam', '', '', '1', 'Old Tam died before the lamps were lit.'], ['injury', 'Bram', 'pride', '', '1', 'Bram Holt tied it up with his scarf.']),
  plants: csv('id,kind,level,chapter,clean_sentence,planted_sentence,earlier_chapter,earlier_sentence,why',
    ['P01', 'injury', 'easy', '2', 'Nora waited while Bram lifted the trunk.', 'Nora lifted the trunk with both hands.', '1', 'x', 'y'],
    ['P02', 'gone', 'easy', '2', 'Bram pushed the gate open and went through.', 'Tam pushed the gate open and went through.', '1', 'x', 'y'],
    ['P03', 'position', 'hard', '2', '“We should go,” said Bram.', '“We should go,” said Bram, and he sat down again.', '2', 'x', 'y']),
  traps: csv('id,kind,chapter,sentence,why_it_is_fine', ['T01', 'gone', '2', 'Nora remembered how Tam used to laugh.', 'a memory']),
};

describe('exam book', () => {
  it('reads quoted fields, doubled quotes and line breaks', () => {
    expect(readCsv('\uFEFFa,b\r\n"one, ""two""","three\nfour"\r\n')).toEqual([{ a: 'one, "two"', b: 'three\nfour' }]);
  });

  it('makes the two copies, tells her the marks, and marks her by the key', async () => {
    const x = buildExamBook(files);
    expect(x.clean.sections.map((s) => s.title)).toEqual(['The Fall', 'The Trunk']);
    expect(String(x.planted.sections[1]!.content)).toContain('Nora lifted the trunk with both hands.');
    expect(String(x.clean.sections[1]!.content)).not.toContain('both hands');
    expect(x.skipped).toEqual(['marks.csv line 4: she has no mark for an injury of "pride"']);
    const m = await markExam(x);
    expect(m.found.map((f) => [f.id, f.found])).toEqual([['P01', true], ['P02', true], ['P03', false]]);
    expect(m.wrong).toEqual([]);
    expect([m.right, m.shown]).toEqual([2, 2]);
    expect(m.bars).toMatchObject({ right: 1, wrongPer10k: 0, passes: true });
    expect(report(m)).toContain('Found             2 of 3 (67%; the bar is 50%)');
  });

  it('a wrong flag on the clean copy costs, and names the trap it fell into', async () => {
    const x = buildExamBook({ ...files, traps: csv('id,kind,chapter,sentence,why_it_is_fine', ['T01', 'injury', '2', 'Bram pushed the gate open and went through.', 'his own arms']) });
    const marked = buildExamBook({ ...files, marks: files.marks.replace('"gone","Tam"', '"gone","Bram"') });
    const m = await markExam({ ...marked, traps: x.traps });
    expect(m.wrong.map((w) => [w.kind, w.trap])).toContainEqual(['gone', 'T01']);
    expect(m.bars.passes).toBe(false);
  });

  it('refuses a key that does not fit the book', () => {
    expect(() => buildExamBook({ ...files, plants: files.plants.replace('Nora waited while', 'Nora stood while') })).toThrow('P01: its sentence is not in chapter 2');
    expect(() => buildExamBook({ ...files, marks: files.marks.replace('"Tam"', '"Nobody"') })).toThrow('"Nobody" is not in people.csv');
  });
});
