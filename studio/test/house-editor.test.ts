import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { exportBook, importBook } from '../../src/book/editor/index';
import { MOST, pick, read, reads, speakerOf, type Dismissal, type Flag, type Input, type Knower, type Secret } from '../src/houseEditor/rules';
import { mask, quoteStyle, readSections } from '../src/houseEditor/text';
import { bringBack, dismiss, removeSecret, saveSecret, told } from '../src/houseEditor/store';
import { fixtures } from './fixtures';

/* Beuk's own editor: her rules, and what the writer told her. */

const STOP = new Set('the a an and of to in on at for with from by as is was were he she it they his her that this not had out over into about'.split(' '));
const people = [
  { id: 'c1', name: 'Agnes Vane', names: ['Agnes Vane'] },
  { id: 'c2', name: 'Tomas Rill', names: ['Tomas Rill', 'Tom'] },
];
const input = (contents: string[], more: Partial<Input> = {}): Input => ({
  sections: contents.map((content, i) => ({ id: 's' + (i + 1), label: 'Chapter ' + (i + 1), content })),
  lang: 'en', people, names: people.flatMap((p) => p.names), secrets: [], stop: STOP, ...more,
});
const of = (flags: Flag[], kind: string) => flags.filter((f) => f.kind === kind);
const filler = (n: number) => Array.from({ length: n }, (_, i) => 'w' + String.fromCharCode(97 + (i % 26)) + String.fromCharCode(97 + (Math.floor(i / 26) % 26)) + String.fromCharCode(97 + (Math.floor(i / 676) % 26))).join(' ') + '.';

describe('reading the text', () => {
  it('markup is blanked in place, so every offset is an offset in the stored text', () => {
    const raw = '::: verse\n# A heading\nShe *ran* to [the door](https://x.example/a).[^1] <u>Now</u> she can’t.';
    const m = mask(raw);
    expect(m).toHaveLength(raw.length);
    expect(m).not.toMatch(/verse|heading|example|<u>|\*/);
    expect(m.indexOf('door')).toBe(raw.indexOf('door'));
    expect(m).toContain("can't");
  });
  it('a British book is read by its single marks; an apostrophe closes nothing', () => {
    expect(quoteStyle(['‘Don’t,’ she said. ‘No.’'])).toBe('single');
    const [r] = readSections([{ id: 'a', label: '', content: '‘Don’t wait for Tomas’ boat,’ said Agnes. He left.' }]);
    const q = r!.paragraphs[0]!.quotes;
    expect(q).toHaveLength(1);
    expect(r!.text.slice(q[0]!.s, q[0]!.e)).toMatch(/^‘.*boat,’$/);
  });
  it('the speaker is the one name beside the speech, or nobody', () => {
    const who = (content: string) => {
      const [r] = readSections([{ id: 'a', label: '', content }]);
      return speakerOf(r!, r!.paragraphs[0]!);
    };
    expect(who('“Go home,” said Agnes Vane.')).toBe('Agnes Vane');
    expect(who('Tomas whispered, “Not yet.”')).toBe('Tomas');
    expect(who('“Go home,” she told Agnes.')).toBeNull();
    expect(who('“Go home,” he said.')).toBeNull();
    expect(who('“Go,” said Agnes. “No,” said Tomas.')).toBeNull();
  });
});

describe('repeats', () => {
  const PH = 'the bell rang across the empty square';
  it('a phrase that comes back nearby is one flag, on its later place, with the earlier one', () => {
    const text = `At noon ${PH}. ${filler(40)}\n\nThat night ${PH} again.`;
    const f = pick(read(input([text])).flags, []).filter((x) => x.kind === 'repeat');
    expect(f).toHaveLength(1);
    expect(f[0]!.facts).toMatchObject({ n: 2, chapter: 'Chapter 1' });
    expect(text.slice(f[0]!.s, f[0]!.e)).toContain('bell rang across the empty square');
    expect(f[0]!.s).toBe(text.lastIndexOf(text.slice(f[0]!.s, f[0]!.e)));
    expect(f[0]!.first!.s).toBeLessThan(f[0]!.s);
  });
  it('not flagged: the same words more than 5,000 words apart, in speech, or naming a character or a thing', () => {
    expect(of(read(input([`At noon ${PH}. ${filler(5200)} That night ${PH}.`])).flags, 'repeat')).toEqual([]);
    expect(of(read(input([`“${PH},” he said.\n\n“${PH},” she said.`])).flags, 'repeat')).toEqual([]);
    expect(of(read(input(['Agnes Vane opened wide. Then Agnes Vane opened wide. So Agnes Vane opened wide.'])).flags, 'repeat')).toEqual([]);
    expect(of(read(input(['He read the tide table. She read a tide table. They lost the tide table. We found the tide table.'])).flags, 'repeat')).toEqual([]);
  });
  it('not flagged: where the story is, who it is about, the hour; a plain pair of words is a habit only the third time', () => {
    const far = (i: number) => filler(26 * 26 * 3).split(' ').slice(i * 500, i * 500 + 30).join(' ') + '.'; // other words each time
    const thrice = (x: string) => `At noon ${x}, ${far(0)} That night ${x}, ${far(1)} Later ${x}, ${far(2)}`;
    for (const x of ['on the shore of the lake', 'the lady with the black hood', 'the king and the queen', 'her brother in law', "two o'clock in the morning", 'in the chart room', 'four young men'])
      expect(of(read(input([thrice(x)])).flags, 'repeat'), x).toEqual([]);
    expect(of(read(input([`He uttered a cry, ${far(0)} She uttered a cry, ${far(1)}`])).flags, 'repeat')).toEqual([]);
    expect(of(read(input([`He uttered a cry, ${far(0)} She uttered a cry, ${far(1)} They uttered a cry, ${far(2)}`])).flags, 'repeat')).toHaveLength(1);
  });
  it('a phrase is quoted whole: it opens and closes on words that can stand there', () => {
    const f = of(read(input(['Now of the water running the wrong way. Then of the water running the wrong way.'])).flags, 'repeat');
    expect(f.map((x) => x.quote)).toEqual(['the water running the wrong way']);
  });
  it('sentences that keep starting the same way are counted over the book', () => {
    const f = of(read(input([Array.from({ length: 12 }, (_, i) => `She thought about ${filler(4 + i)}`).join(' ')])).flags, 'opener');
    expect(f).toHaveLength(1);
    expect(f[0]!.facts).toMatchObject({ phrase: 'she thought about', n: 12 });
    expect(of(read(input([Array.from({ length: 9 }, (_, i) => `She thought about ${filler(4 + i)}`).join(' ')])).flags, 'opener')).toEqual([]);
  });
});

describe('filter words', () => {
  it('only a character doing the perceiving, in the narration; "heard from" and "felt tired" are left alone', () => {
    const r = read(input(['She saw the lamp go out. “I saw the lamp,” he said. He heard from Tomas. She felt tired. The saw was blunt. They could hear the sea.']));
    expect(of(r.flags, 'filter').map((f) => f.quote)).toEqual(['She saw the lamp go out.', 'They could hear the sea.']);
    expect(of(r.flags, 'filter').map((f) => f.facts.verb)).toEqual(['saw', 'could hear']);
    expect(r.filters).toEqual([{ verb: 'saw', count: 1 }, { verb: 'heard', count: 1 }]);
  });
  it('left alone: seeing the sentence hangs on, seeing as the event itself, a crowd, and speech about to be told', () => {
    const quiet = 'When she saw the door open she ran. Jeanne saw it. Diana watched him till he was gone. One or two Flatheads heard the noise. He heard a voice say his name.';
    expect(of(read(input([quiet])).flags, 'filter')).toEqual([]);
  });
  it('one alone is counted, not raised; three close together are', () => {
    expect(pick(read(input([`She saw the lamp go out. ${filler(400)}`])).flags, []).filter((f) => f.kind === 'filter')).toEqual([]);
    expect(pick(read(input(['She saw the lamp go out. He heard the sea. She felt the cold on her neck.'])).flags, []).filter((f) => f.kind === 'filter')).toHaveLength(3);
  });
});

describe('voices', () => {
  const formal = Array.from({ length: 13 }, () => '“I do not know, and it is not a matter for us,” said Agnes.').join('\n\n');
  it('a character who never shortens words is asked about where they do; counts are of named speech only', () => {
    const r = read(input([formal + '\n\n“I can’t say,” said Agnes Vane.\n\n“I can’t say,” he said.']));
    expect(r.voices).toHaveLength(1);
    expect(r.voices[0]).toMatchObject({ key: 'c1', name: 'Agnes Vane', lines: 14 });
    expect(of(r.flags, 'voice').map((f) => [f.quote, f.facts.habit])).toEqual([['“I can\'t say,” said Agnes Vane.', 'full']]);
  });
  it('too little speech to call a habit: nothing is said', () => {
    expect(of(read(input(['“I do not know,” said Agnes.\n\n“I can’t say,” said Agnes.'])).flags, 'voice')).toEqual([]);
  });
});

describe('secrets', () => {
  const book = [
    '“The forged will is in the desk,” said Agnes.\n\nTomas knew nothing. Tomas thought of the forged will again.',
    'Tomas opened the drawer. There it was.\n\n“So the will was forged,” said Tomas. “A forged will!”',
    '“I found the forged will,” said Tomas.',
  ];
  const secret = (...knowers: Partial<Knower>[]): Secret[] => [{ id: 'x', name: 'The will', words: ['forged will'], knowers: knowers.map((k, i) => ({ id: 'k' + i, who: 'c2', name: 'Tomas Rill', learns: null, ...k })) }];
  const found = (s: Secret[], b = book) => {
    const r = read(input(b, { secrets: s }));
    return { at: of(r.flags, 'secret').map((f) => [f.sec, f.facts.how]), lost: r.lost };
  };
  it('a planted early mention is caught from the writer’s own marks', () => {
    expect(found(secret({ learns: { sec: 's2' } })).at).toEqual([['s1', 'thinks']]);
    expect(found(secret({ learns: { sec: 's3' } })).at).toEqual([['s2', 'says'], ['s1', 'thinks']]);
  });
  it('marked at exact words: before them is early, after them is not, and an edit above moves nothing', () => {
    const at = (b: string[]) => found(secret({ learns: { sec: 's2', quote: 'There it was.', at: 25 } }), b).at;
    expect(at(book)).toEqual([['s1', 'thinks']]);
    expect(at([book[0]!, '“That forged will!” said Tomas.\n\n' + book[1], book[2]!])).toEqual([['s2', 'says'], ['s1', 'thinks']]);
  });
  it('never: every mention is asked about; someone the writer did not list is never asked about', () => {
    expect(found(secret({})).at).toHaveLength(3);
    expect(found(secret({ who: 'c1', name: 'Agnes Vane', learns: { sec: 's1' } })).at).toEqual([]);
    expect(found(secret()).at).toEqual([]);
  });
  it('the marked words were cut from the book: Aris says so and does not guess', () => {
    expect(found(secret({ learns: { sec: 's2', quote: 'gone from here', at: 3 } }))).toEqual({ at: [], lost: [{ secret: 'x', knower: 'k0' }] });
  });
  it('a character with no Covenant entry is known by the name the writer typed', () => {
    const s = secret({ who: '', name: 'Mabel', learns: { sec: 's2' } });
    expect(found(s, ['“A forged will,” said Mabel.', 'Mabel read it.']).at).toEqual([['s1', 'says']]);
  });
});

describe('what is shown', () => {
  const flag = (i: number, kind: Flag['kind'] = 'filter'): Flag => ({ kind, sec: 's' + (i % 3), s: i, e: i + 1, key: 'saw', quote: 'q' + i, facts: {}, weight: i });
  const many = Array.from({ length: 40 }, (_, i) => flag(i));
  it('ten at most, secrets before filter words, whatever their number', () => {
    const got = pick([...many, flag(90, 'secret')], []);
    expect(got).toHaveLength(MOST);
    expect(got[0]!.kind).toBe('secret');
  });
  it('a dismissed passage stays gone while its words stand; "this book" silences every one alike', () => {
    const one: Dismissal = { id: 'd', kind: 'filter', key: 'saw', sec: 's0', quote: 'q39' };
    expect(pick(many, [one]).map((f) => f.quote)).not.toContain('q39');
    expect(pick([{ ...flag(39), s: 500, e: 501 }], [one])).toEqual([]); // text added above it
    expect(pick(many, [{ id: 'd', kind: 'filter', key: 'saw' }])).toEqual([]);
    expect(pick(many, [{ id: 'd', kind: 'filter', key: 'heard' }])).toHaveLength(MOST);
  });
  it('one chapter only', () => expect(new Set(pick(many, [], 's1').map((f) => f.sec))).toEqual(new Set(['s1'])));
});

describe('languages', () => {
  it('English in full, spaced languages for repeats only, and the rest not at all', () => {
    expect([reads('en-GB'), reads('fr'), reads('ja'), reads('zh-Hans')]).toEqual(['all', 'repeats', 'none', 'none']);
    const r = read(input(['She saw the lamp. ' + 'le vent froid du nord soufflait. '.repeat(3)], { lang: 'fr' }));
    expect(new Set(r.flags.map((f) => f.kind))).toEqual(new Set(['repeat']));
    expect(read(input(['She saw the lamp.'], { lang: 'ja' })).flags).toEqual([]);
  });
});

describe('kept with the book', () => {
  const open = () => {
    const y = new Y.Doc();
    importBook(structuredClone(fixtures('real').find((x) => x.name === 'real/bookbinders-letter')!.book), y);
    return y;
  };
  const meta = (y: Y.Doc) => (exportBook(y) as { meta: Record<string, unknown> }).meta;
  it('a dismissal and a secret survive export and import; taken back, the book is as it was', () => {
    const y = open(), before = JSON.stringify(meta(y));
    dismiss(y, { kind: 'filter', key: 'saw', sec: 's1', quote: 'q' });
    saveSecret(y, { id: 'x', name: 'The will', words: ['will'], knowers: [{ id: 'k', who: 'c2', name: 'Tomas', learns: null }] });
    const z = new Y.Doc();
    importBook(exportBook(y), z);
    expect(told(z)).toEqual(told(y));
    expect(told(z).dismissed[0]).toMatchObject({ kind: 'filter', key: 'saw', sec: 's1', quote: 'q' });
    expect(told(z).secrets[0]!.knowers[0]).toEqual({ id: 'k', who: 'c2', name: 'Tomas', learns: null });
    bringBack(z, told(z).dismissed[0]!.id);
    removeSecret(z, 'x');
    expect(JSON.stringify(meta(z))).toBe(before);
  });
  it('two writers’ dismissals both stay', () => {
    const y = open();
    dismiss(y, { kind: 'repeat', key: 'a b c' });
    const z = new Y.Doc();
    Y.applyUpdate(z, Y.encodeStateAsUpdate(y));
    dismiss(y, { kind: 'filter', key: 'saw' });
    dismiss(z, { kind: 'filter', key: 'heard' });
    Y.applyUpdate(z, Y.encodeStateAsUpdate(y));
    expect(told(z).dismissed.map((d) => d.key).sort()).toEqual(['a b c', 'heard', 'saw']);
  });
  it('nonsense stored there is not used and does not throw', () => {
    const y = open();
    const b = exportBook(y) as { meta: Record<string, unknown> };
    b.meta.houseEditor = { dismissed: [null, { id: 'a', kind: 'odd', key: 'x' }], secrets: [{ id: 's' }, 4] };
    const z = new Y.Doc();
    importBook(b, z);
    expect(told(z)).toEqual({ dismissed: [], secrets: [{ id: 's', name: '', words: [], knowers: [] }] });
  });
});
