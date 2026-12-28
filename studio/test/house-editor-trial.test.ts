import { describe, expect, it } from 'vitest';
import { read, type Flag, type Input } from '../src/houseEditor/rules';

/* The rules against sentences whose right answer is known. Each row is one book: its chapters, and whether the kind should
   be raised. The silent rows matter most: a wrong flag costs the writer more than a missed one. */

const STOP = new Set('the a an and of to in on at for with from by as is was were he she it they his her that this not had out over into about'.split(' '));
const people = [
  { id: 'c1', name: 'Agnes Vane', names: ['Agnes Vane', 'Agnes'] },
  { id: 'c2', name: 'Tomas Rill', names: ['Tomas Rill', 'Tomas'] },
  { id: 'c3', name: 'Mara Kent', names: ['Mara Kent', 'Mara'] },
];
const find = (chapters: string[], more: Partial<Input> = {}): Flag[] =>
  read({
    sections: chapters.map((content, i) => ({ id: 's' + (i + 1), label: 'Chapter ' + (i + 1), content })),
    lang: 'en', people, names: people.flatMap((p) => p.names), secrets: [], stop: STOP, ...more,
  }).flags;

type Row = [kind: Flag['kind'], raised: boolean, chapters: string[], more?: Partial<Input>];
const hurt = (part: 'hand' | 'foot' | 'knee'): Partial<Input> => ({ injuries: [{ id: 'i', who: 'c1', name: 'Agnes Vane', part, from: { sec: 's1' }, until: null }] });
const knife: Partial<Input> = { objects: [{ id: 'o', name: 'the brass knife', words: ['knife'], who: 'c2', whoName: 'Tomas Rill', from: { sec: 's1' }, until: null }] };
const left: Partial<Input> = { gone: [{ id: 'g', who: 'c2', name: 'Tomas Rill', from: { sec: 's1' }, until: null }] };
const X = 'Agnes slept.';
const TOGETHER = 'Mara opened the door. Tomas nodded to her.';
const BREAK = '\n\n***\n\n';
const six = (s: string): string => Array.from({ length: 6 }, () => s).join(' ');

const ROWS: Row[] = [
  // An injury is used only when the hurt person does the using.
  ['injury', true, [X, 'Agnes hauled the rope with both hands.'], hurt('hand')],
  ['injury', true, [X, 'Agnes ran for the boat.'], hurt('foot')],
  ['injury', true, [X, 'Then Agnes, laughing, climbed the wall.'], hurt('knee')],
  ['injury', false, [X, 'Agnes watched Tomas lift the trunk with both hands.'], hurt('hand')],
  ['injury', false, [X, 'Tomas took both hands off the wheel and smiled at Agnes.'], hurt('hand')],
  ['injury', false, [X, 'Agnes stood by while Tomas climbed the wall.'], hurt('knee')],
  ['injury', false, [X, 'Agnes felt the water that ran down the wall.'], hurt('foot')],
  ['injury', false, [X, 'Agnes said the road ran north.'], hurt('foot')],
  // The object must be what that person holds.
  ['object', true, [X, 'Tomas drew the knife.'], knife],
  ['object', true, [X, 'Tomas crossed the room and raised the knife.'], knife],
  ['object', false, [X, 'The knife was gone, and Tomas raised his glass.'], knife],
  ['object', false, [X, 'Tomas watched Agnes, who held the knife.'], knife],
  ['object', false, [X, 'Tomas saw that Mara carried the knife.'], knife],
  ['object', false, [X, 'Tomas held his breath and thought of the knife.'], knife],
  // Someone gone may still be spoken of.
  ['gone', true, [X, 'Tomas opened the door.'], left],
  ['gone', true, [X, '“Come in,” said Tomas.'], left],
  ['gone', true, [X, 'The door swung wide, and Tomas grinned at her.'], left],
  ['gone', false, [X, 'Agnes wore the coat Tomas gave her.'], left],
  ['gone', false, [X, 'She lived in the house Tomas built.'], left],
  ['gone', false, [X, 'Everything Tomas said was a lie.'], left],
  ['gone', false, [X, 'Agnes had loved him since the day Tomas came to the pier.'], left],
  ['gone', false, [X, 'It was a year since Tomas died.'], left],
  // The two people named must be the two who meet.
  ['met', true, [TOGETHER, 'Mara had never met Tomas.']],
  ['met', true, [TOGETHER, 'Tomas introduced himself to Mara.']],
  ['met', true, [TOGETHER, 'Mara and Tomas shook hands for the first time.']],
  ['met', false, [TOGETHER, 'Mara told Tomas she had never met a kinder man.']],
  ['met', false, [TOGETHER, 'Mara and Tomas had never met Agnes.']],
  ['met', false, [TOGETHER, 'Tomas asked Mara why she had never met his mother.']],
  // Any sign of a new day silences the clock.
  ['clock', true, ['Night fell over the harbour. Agnes ate.\n\nAt noon Mara tied up the boat.']],
  ['clock', false, ['Night fell over the harbour. Agnes ate.\n\nMorning came. At noon Mara tied up the boat.']],
  ['clock', false, ['Night fell. They rowed until the sun came up. At noon Mara tied up the boat.']],
  ['clock', false, ['Night fell. On Tuesday, at noon, Mara tied up the boat.']],
  ['clock', false, ['Night fell. A week passed. At noon Mara tied up the boat.']],
  // Labels are often set in bold or italics. A weekday is not a cast member.
  ['leftover', true, ['Timeline: Monday, Mara lands.']],
  ['leftover', true, ['**Timeline:** Monday, Mara lands.']],
  ['leftover', true, ['*Backstory:* he was a clerk.']],
  ['leftover', false, ['Tuesday, 12 — the docks were shut.']],
  // "It was cold" is weather. "It was a cold supper" is not.
  ['opening', true, [['Rain fell on the harbour.', 'The sky was grey over the town.', 'It was cold and dark.'].join(BREAK)]],
  ['opening', false, [['It was a cold supper.', 'It was bright of her to come.', 'It was clear that Tomas lied.'].join(BREAK)]],
  // The plainest wordings of a description, and an age in words.
  ['described', true, ['Mara’s eyes were green.', 'Mara’s eyes were green.', 'Mara’s eyes were green.']],
  ['described', true, ['Mara was thirty-five years old.', 'Mara was thirty-five.', 'Mara, thirty-five, sat down.']],
  ['described', false, ['Mara had green eyes.', 'Tomas had green eyes.', 'Agnes had green eyes.']],
  // The gesture is often the second verb.
  ['beat', true, [six('Mara turned and nodded.')]],
];

describe('each rule on sentences whose answer is known', () => {
  it.each(ROWS)('%s, raised: %s: %j', (kind, raised, chapters, more) => {
    expect(find(chapters, more).some((f) => f.kind === kind)).toBe(raised);
  });
});

describe('the cut never changes who did what', () => {
  const cut = (s: string): string | null => find([s]).find((f) => f.cut)?.cut?.replacement ?? null;
  it.each([
    ['Mara saw that her hand was not steady.', 'Her hand was not steady.'],
    ['They saw that the boat, which leaked, was sinking.', 'The boat, which leaked, was sinking.'],
  ])('offers: %s', (from, to) => expect(cut(from)).toBe(to));
  it.each([
    'She saw that it was late and sat down.',
    'Tomas realised that the door was open, and ran.',
    'Mara noticed that he was gone and called his name.',
    'She saw that he was right, but said nothing.',
    'Mara realised that her friends were rowing out to her and waved to them.',
    'He noticed that burned smell again.',
  ])('offers nothing: %s', (s) => expect(cut(s)).toBeNull());
});
