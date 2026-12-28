import 'fake-indexeddb/auto';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import * as Y from 'yjs';
import { importBook } from '../../src/book/editor/index';
import en from '../src/generated/packs/en.json';
import stringsMeta from '../src/generated/strings-meta.json';
import { loadClosure, setClosureLang, setClosureT } from '../src/closure/index';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { desk } from '../src/environment/page';
import { exportReset, exportRun, loadSerialize } from '../src/export/state';
import { castVoices } from '../src/audiobook/casting';
import { forVoice, knownSay, sayer } from '../src/audiobook/names';
import { cutSpoken, lineNames, workOf } from '../src/audiobook/pieces';
import { fileText, NARRATED_BY, readPlan, sectionsIn, type BookPlan } from '../src/audiobook/plan';
import { Maker, workersFor, type Phase } from '../src/audiobook/maker';
import { emptyBook, putBook, takeKeys } from '../src/audiobook/store';
import { voiceEngine, type SpeakJob } from '../src/audiobook/voice/engine';
import { readScript as standIn } from './audiobook-reader';
import type { Cast, Script } from '../src/audiobook/types';

/* The audiobook maker without its real voices: the plan and the writer's own state are the studio's, the voices, the
   sound desk and the files on the device are controlled fakes. The real ones run in e2e/audiobook.mjs. */
const said: SpeakJob[] = [];
let slow: Promise<void> | null = null, refuse = '', thin = 0;
const mastered: string[] = [];
const reads = vi.hoisted(() => ({ n: 0, wait: null as Promise<void> | null, fail: '' }));
vi.mock('../src/audiobook/reading', async () => {
  const { readScript } = await import('./audiobook-reader');
  return {
    readBook: async (_book: string, s: Parameters<typeof readScript>[0], k: Parameters<typeof readScript>[1]) => {
      reads.n++;
      const fail = reads.fail;
      if (reads.wait) await reads.wait;
      if (fail) throw new Error(fail);
      return readScript(s, k);
    },
  };
});
vi.mock('../src/audiobook/voice/files', () => ({ ENCODER_FILE: {}, filesReady: async () => true, missingBytes: async () => 0, downloadBytes: () => 5, removeFiles: async () => {}, downloadFiles: async () => {}, readFile: async () => new ArrayBuffer(0) }));
vi.mock('../src/audiobook/desk', async () => {
  const { putTake } = await import('../src/audiobook/store');
  return {
    Desk: class {
      keep = async (key: string, book: string, _p: Float32Array, rate: number) => {
        if (refuse) throw new Error(refuse);
        await putTake({ key, book, sound: new ArrayBuffer(4), rate });
      };
      hear = async () => ({ pcm: new Float32Array(10), rate: 44100 });
      master = async (job: { tags: { title: string } }) => (mastered.push(job.tags.title), { mp3: new Blob(['mp3']), starts: [0] });
      close = (): void => {};
    },
  };
});
vi.mock('../src/audiobook/mp3', () => ({ browserDecode: null, check: async () => ({ rate: 44100, channels: 1, kbps: 192, constant: true, frames: 1, seconds: 60, rms: -20, peak: -3.5, floor: -70, ok: true }) }));

beforeAll(async () => {
  await loadClosure();
  await loadSerialize();
  setClosureT((k: string, p?: Record<string, unknown>) => translate({ packs: { en: en as Pack }, pluralForms: stringsMeta.pluralForms as PluralForms }, 'en', k, p));
  setClosureLang('en');
  vi.stubGlobal('caches', {});
  vi.stubGlobal('Worker', class {});
  vi.spyOn(voiceEngine, 'start').mockImplementation(async () => ({
    speak: async (j) => {
      if (slow) await slow;
      said.push(j);
      return { pcm: new Float32Array(44100 * 3), rate: 44100, thin: thin-- > 0 };
    },
    close: () => {},
  }));
});
const ONE = 'The wind dropped.\n\n“Is it the boat?” asked Mara.\n\n“It cannot be,” said Tom. *I should go*, she thought.[^1]\n\n***\n\nBy morning it was there.\n\n[^1]: A note nobody reads aloud.';
const TWO = '“Well,” said Tom.\n\n“No,” said Mara. “It starts here.”';
let n = 0;
const book = (over: Record<string, unknown> = {}, sections = [['s1', 'The Bell', ONE], ['s2', 'The Letter', TWO]]): Record<string, unknown> => ({
  meta: { title: 'The Bell', author: 'A. Writer', language: 'en', bookId: 'urn:uuid:book-' + ++n, ...over },
  sections: sections.map(([id, title, content], i) => ({ id, kind: 'body', type: 'chapter', title, number: String(i + 1), content, included: true })),
});
const onDesk = (doc: Record<string, unknown>): void => {
  const y = new Y.Doc();
  importBook(doc, y);
  desk.ydoc = y;
  exportReset();
};
/** Recordings the book asks for: the same words by the same voice (“said Tom.”, twice) are one. */
const keysOf = (m: Maker): string[] => [...new Set((m as unknown as { work: { asks: { key: string }[] }[] }).work.flatMap((w) => w.asks.map((a) => a.key)))];
const until = async (m: Maker, ...p: Phase[]): Promise<void> => {
  for (let i = 0; i < 400 && !p.includes(m.look.phase); i++) await new Promise((r) => setTimeout(r, 5));
  expect(p).toContain(m.look.phase);
};
beforeEach(() => {
  said.length = mastered.length = 0;
  slow = null;
  refuse = '';
  thin = 0;
  Object.assign(reads, { n: 0, wait: null, fail: '' });
});

describe('what is read', () => {
  it('is the audio script’s own plan, with the credits saying who reads, and the writer’s own narrator left alone', () => {
    const doc = book();
    doc.audio = { narrator: 'Jane Reader', pron: [{ word: 'Mara', soundsLike: 'MAH-ra' }] };
    onDesk(doc);
    const p = readPlan()!;
    expect(p.files.map((f) => f.kind)).toEqual(['opening', 'section', 'section', 'closing']);
    expect(p.files[0]!.text).toContain(`Narrated by ${NARRATED_BY}.`);
    expect(p.files[3]!.text).toContain(`narrated by ${NARRATED_BY}.`);
    expect(p.files[1]!.text).toBe('# Chapter 1: The Bell\n\nThe wind dropped.\n\n“Is it the boat?” asked Mara.\n\n“It cannot be,” said Tom. *I should go*, she thought.\n\n***\n\nBy morning it was there.');
    expect(p.files[1]!.name).toBe('01 Chapter 1 - The Bell');
    expect(p.sample!.id).toBe('s1');
    expect(p.says).toEqual([{ word: 'Mara', as: 'MAH-ra' }]);
    expect(exportRun((c) => (c.getState() as unknown as { audio: { narrator: string } }).audio.narrator)).toBe('Jane Reader');
  });
  it('a log’s line keeps its brackets; notes and pictures are not read', () => {
    expect(fileText([{ k: 'para', text: 'See [12].', typed: true }, { k: 'para', text: 'A mark[^3] here [4].' }, { k: 'note', text: 'no' }, { k: 'image', text: 'no' }])).toBe('See [12].\n\nA mark here.');
  });
});

describe('the cast', () => {
  const c = (id: string, sex: Cast['sex'], age: Cast['age'], lines: number): Cast => ({ id, name: id, aliases: [], sex, age, lines, evidence: '' });
  const people = [c('narrator', 'unknown', 'unknown', 500), c('ann', 'woman', 'adult', 90), c('bea', 'woman', 'adult', 80), c('cal', 'man', 'adult', 70), c('gran', 'woman', 'old', 20), c('pip', 'boy', 'child', 15), c('lil', 'girl', 'unknown', 9), c('x', 'unknown', 'unknown', 2)];
  const V = new Map(voiceEngine.voices.map((v) => [v.id, v]));
  it('gives each person a voice of their sex and age, no two the same', () => {
    const v = castVoices(people);
    expect(V.get(v.narrator!)!.narrator).toBe(true);
    expect([v.ann, v.bea].map((x) => V.get(x!)!.sex)).toEqual(['woman', 'woman']);
    expect(V.get(v.cal!)!.sex).toBe('man');
    expect(V.get(v.gran!)).toMatchObject({ sex: 'woman', age: 'old' });
    expect(V.get(v.pip!)!.sex).toBe('boy');
    expect(V.get(v.lil!)!.sex).toBe('girl');
    expect(V.get(v.x!)!.age).not.toBe('child');
    expect(new Set(Object.values(v)).size).toBe(people.length);
  });
  it('stays the same when the book changes, and the writer’s own choice wins', () => {
    const v = castVoices(people);
    const later = [...people.map((p) => (p.id === 'bea' ? { ...p, lines: 200 } : p)), c('new', 'man', 'adult', 300)];
    const w = castVoices(later, {}, v);
    for (const p of people) expect(w[p.id]).toBe(v[p.id]);
    expect(Object.values(v)).not.toContain(w.new);
    expect(castVoices(later, { cal: 'poppy' }, v).cal).toBe('poppy');
  });
  it('voices shared in a big cast stay where they are when one more person comes, or one says more', () => {
    const many = Array.from({ length: 40 }, (_, i) => c('m' + i, 'man', 'adult', 100 - i)), v = castVoices(many);
    const again = castVoices([...many.map((p, i) => ({ ...p, lines: i })), c('new', 'man', 'adult', 500)], {}, v);
    for (const p of many) expect([p.id, again[p.id]]).toEqual([p.id, v[p.id]]);
  });
  it('a big cast still gets fitting voices, shared as little as can be', () => {
    const many = Array.from({ length: 30 }, (_, i) => c('m' + i, 'man', 'adult', 100 - i)), v = castVoices(many);
    expect(many.every((p) => V.get(v[p.id]!)!.sex === 'man')).toBe(true);
    const used = Object.values(v).filter((x) => V.get(x)!.sex === 'man');
    expect(new Set(used).size).toBeGreaterThanOrEqual(8);
  });
});

describe('the pieces', () => {
  it('cuts long lines at sentences, then commas, then words, and loses nothing', () => {
    const s = 'One two three. Four, five six; seven eight nine ten eleven. ' + 'word '.repeat(30) + 'end.';
    for (const max of [20, 40, 300]) {
      const cut = cutSpoken(s, max);
      expect(cut.join(' ')).toBe(s);
      expect(Math.max(...cut.map((x) => x.length))).toBeLessThanOrEqual(max);
    }
    expect(cutSpoken('One two three. Four five.', 16)).toEqual(['One two three.', 'Four five.']);
    expect(cutSpoken('x'.repeat(50), 20).join('')).toBe('x'.repeat(50));
    expect(cutSpoken('  ', 20)).toEqual([]);
  });
  it('says a very short sentence on its own, so that no word of a run is swallowed; longer ones stay together', () => {
    expect(cutSpoken('Seven. Eight. Nine.', 300)).toEqual(['Seven.', 'Eight.', 'Nine.']);
    expect(cutSpoken('“Is it? Good.” She put the lamp down. The door was open. No. Not yet. They waited there.', 300)).toEqual(['“Is it?', 'Good.”', 'She put the lamp down. The door was open.', 'No.', 'Not yet.', 'They waited there.']);
    // an initial, or a stop with a small letter after it, ends no sentence
    expect(cutSpoken('J. R. Pike sat down. “Stop!” he said. So did I. We left.', 300)).toEqual(['J. R. Pike sat down.', '“Stop!” he said.', 'So did I.', 'We left.']);
    expect(cutSpoken('“Mrs. Lowe? Dr. Finch!”', 300)).toEqual(['“Mrs. Lowe?', 'Dr. Finch!”']);
  });
  it('says the writer’s words as the writer wrote they sound, whole words only', () => {
    const say = sayer([{ word: 'Mara', as: 'MAH-ra' }, { word: 'May', as: 'My' }, { word: 'nous', as: 'nooss' }, { word: 'Ann Lee', as: 'Mara' }]);
    expect(say('Mara, MARA and Maraschino')).toBe('Mahra, Mahra and Maraschino');
    expect(say('May may; MAY')).toBe('My may; My'); // a name is not the word spelled like it
    expect(say('Nous, nous')).toBe('nooss, nooss');
    expect(say('Ann Lee’s Mara')).toBe('Mara’s Mahra'); // in one pass: a spelling is not respelled
  });
  it('says a name it knows the voices stumble on, with or without its accents; the writer’s own way wins', () => {
    const say = sayer([]);
    expect(say('Siobhan and SIOBHÁN and Siobhán’s, not Siobhanna')).toBe(`${knownSay('Siobhan')} and ${knownSay('Siobhan')} and ${knownSay('Siobhan')}’s, not Siobhanna`);
    expect(knownSay('Siobhan')).not.toBe('Siobhan');
    expect(say('Louis XI met Xi')).toBe('Louis XI met Shee');
    expect(say('Jean-Paul’s')).toBe(`${knownSay('Jean-Paul')}’s`);
    expect(sayer([{ word: 'Siobhan', as: 'SHY-ban' }])('Siobhan')).toBe('Shyban');
  });
  it('makes of a guide written for people one the voices read right', () => {
    expect(['shi-VAWN', '“ee-ness”', 'Kee·va', 'lay LA', 'NATO', 'Rees'].map(forVoice)).toEqual(['Shivawn', 'Eeness', 'Keeva', 'lay LA', 'NATO', 'Rees']);
  });
  const plan = (id = 'b'): BookPlan => ({ book: id, title: 'T', author: 'A', lang: 'en', files: [], sample: null, known: [], says: [] });
  const script = (text: string): Script => standIn([{ id: 's', title: 't', text }]);
  it('one changed line changes one key; one changed voice, that person’s alone', () => {
    const keys = (s: Script, v: Record<string, string>) => workOf(s, plan(), v, {})[0]!.asks.map((a) => a.key);
    const v = { narrator: 'arthur', mara: 'ivy', tom: 'walter' }, a = keys(script(ONE), v);
    const b = keys(script(ONE.replace('The wind dropped', 'The wind rose')), v);
    expect(b.filter((k) => !a.includes(k))).toHaveLength(1);
    const d = keys(script(ONE), { ...v, tom: 'toby' });
    expect(d.filter((k) => !a.includes(k))).toHaveLength(1);
    expect(keys(script(ONE), v)).toEqual(a);
  });
  it('a line keeps its name when another is put before it', () => {
    const names = (t: string) => lineNames('s', script(t).sections[0]!.lines);
    const a = names(TWO);
    expect(names('A new first line.\n\n' + TWO).slice(-a.length)).toEqual(a);
    expect(new Set(names('Yes.\n\nYes.')).size).toBe(2);
  });
});

describe('the reading', () => {
  it('is waited for, once for one text, again when the text changed', async () => {
    onDesk(book());
    let go = (): void => {};
    reads.wait = new Promise((r) => (go = r));
    const m = new Maker();
    const a = m.open();
    expect(m.look.phase).toBe('opening');
    await m.make(); // nothing to make yet
    expect(said).toHaveLength(0);
    const b = m.open(); // opened again while it is read
    go();
    await Promise.all([a, b]);
    expect(m.look.phase).toBe('new');
    expect(reads.n).toBe(1);
    await m.open();
    expect(reads.n).toBe(1);
    onDesk(book({}, [['s1', 'The Bell', ONE.split('[^1]:')[0] + 'One line more.']]));
    await m.open();
    expect(reads.n).toBe(2);
    expect(m.linesOf('s1').at(-1)!.text).toContain('One line more.');
  });
  it('a reader that does not start is said, and tried again at the next opening', async () => {
    onDesk(book());
    reads.fail = 'did not start';
    const m = new Maker();
    await m.open();
    expect(m.look).toMatchObject({ phase: 'new', bar: 'reader', error: 'did not start' });
    reads.fail = '';
    await m.open();
    expect(m.look).toMatchObject({ phase: 'new', bar: null, error: '' });
  });
  it('a name the writer spells as it sounds: said so in the whole book, kept in the audio script’s guide, and only its lines are made again', async () => {
    onDesk(book());
    const m = new Maker();
    await m.open();
    await m.setSay('Mara', 'MAH-ra');
    await m.make();
    expect(m.look.phase).toBe('done');
    const mara = m.names().find((n) => n.word === 'Mara')!;
    expect(mara).toMatchObject({ own: 'MAH-ra', known: '' });
    expect(mara.count).toBeGreaterThan(0);
    expect(m.names().some((n) => n.word === 'The')).toBe(false);
    const before = said.length, with_ = said.filter((a) => a.text.includes('Mahra')).length;
    expect(with_).toBeGreaterThan(0);
    await m.setSay('Mara', 'MARE-uh');
    expect(m.names().find((n) => n.word === 'Mara')!.own).toBe('MARE-uh');
    expect(readPlan()!.says).toEqual([{ word: 'Mara', as: 'MARE-uh' }]);
    expect(m.look).toMatchObject({ phase: 'stopped', changed: true });
    await m.make();
    const again = said.slice(before);
    expect(again).toHaveLength(with_);
    expect(again.every((a) => a.text.includes('Mareuh'))).toBe(true);
    await m.setSay('Mara', '');
    expect(readPlan()!.says).toEqual([]);
  });
  it('the names list holds names: a word in italics is no name, unless the writer filled it in', async () => {
    onDesk(book({}, [['s1', 'The Bell', ONE + '\n\nMara said *hygge* again. Tom wrote *hygge* down.']]));
    const m = new Maker();
    await m.open();
    const words = () => m.names().map((x) => x.word);
    expect(words()).toContain('Mara');
    expect(words().filter((w) => !/^\p{Lu}/u.test(w))).toEqual([]);
    await m.setSay('hygge', 'HOO-guh');
    expect(words()).toContain('hygge');
  });
  it('a person the text does not tell of: the writer says, a fitting voice is given, and it stays', async () => {
    onDesk(book());
    const m = new Maker();
    await m.open();
    const who = () => m.look.cast.find((c) => c.id === 'tom')!, voice = () => voiceEngine.voices.find((v) => v.id === who().voice)!;
    expect(who()).toMatchObject({ untold: true, kind: null, settled: false });
    expect(m.look.cast.find((c) => c.id === 'narrator')!.untold).toBe(false);
    await m.setVoice('tom', 'clara');
    expect(who().settled).toBe(true);
    await m.setKind('tom', 'boy');
    expect(who()).toMatchObject({ untold: true, kind: 'boy', settled: true });
    expect(voice().sex).toBe('boy');
    await m.setKind('tom', 'man');
    expect(voice()).toMatchObject({ sex: 'man' });
    const p = new Maker();
    await p.open();
    expect(p.look.cast.find((c) => c.id === 'tom')).toMatchObject({ kind: 'man', voice: who().voice });
  });
  it('someone the reader did not find joins the cast, once, with a voice, and is kept', async () => {
    onDesk(book({}, [['s1', 'One', '“Post!”\n\n“Come in,” said Tom.\n\n“Two letters.”']]));
    const m = new Maker();
    await m.open();
    expect(m.look.doubts.length).toBe(2);
    await m.addPerson(' the  postman ', 'man', m.look.doubts[0]!.names);
    const her = () => m.look.cast.find((c) => c.name === 'the postman')!;
    expect(her()).toMatchObject({ lines: 1, kind: 'man', untold: true, settled: true });
    expect(voiceEngine.voices.find((v) => v.id === her().voice)!.sex).toBe('man');
    expect(m.look.doubts[0]).toMatchObject({ sure: true, who: her().id });
    // the next line close by offers them, after those the reader found
    expect(m.look.doubts[1]!.near.at(-1)).toBe(her().id);
    await m.addPerson('The Postman', null, m.look.doubts[1]!.names);
    expect(m.look.cast.filter((c) => /postman/i.test(c.name))).toHaveLength(1);
    expect(her().lines).toBe(2);
    await m.addPerson('Tom', null, m.look.doubts[1]!.names); // a name the reader has is that person
    expect(m.look.doubts[1]!.who).toBe('tom');
    const p = new Maker();
    await p.open();
    expect(p.look.cast.find((c) => c.name === 'the postman')).toMatchObject({ lines: 1, voice: her().voice });
  });
  it('a guess too weak to cast is the narrator’s, told plainly, until the writer picks: then that line alone is made again', async () => {
    onDesk(book({}, [['s1', 'One', '“Come in,” said Tom.\n\n“Who goes there?” (perhaps Nell)\n\n“Only me,” said Tom.\n\n“Not you.”']]));
    const m = new Maker();
    await m.open();
    const cast = () => m.look.cast.map((c) => c.id), of = (who: string) => m.look.cast.find((c) => c.id === who)!;
    // no voice is promised to someone with no line of their own; they can still be picked
    expect(cast()).toEqual(['narrator', 'tom']);
    expect(m.look.people.map((p) => p.id)).toContain('nell');
    const d = () => m.look.doubts.find((x) => x.faint)!;
    expect(d()).toMatchObject({ faint: true, sure: false, who: 'nell' });
    expect(d().near[0]).toBe('nell');
    expect(m.look.doubts.map((x) => x.faint)).toEqual([true, false]);
    expect(m.linesOf('s1').find((l) => l.text.includes('Who goes'))).toMatchObject({ who: 'narrator', as: 'plain' });
    const told = of('narrator').lines;
    await m.make();
    expect(m.look.phase).toBe('done'); // the button waited for none of it
    expect(said.find((j) => j.text === 'Who goes there?')!.voice).toBe(of('narrator').voice);
    const voices = { narrator: of('narrator').voice, tom: of('tom').voice };
    said.length = 0;
    await m.setWho(d().names, 'nell');
    expect(d()).toMatchObject({ sure: true, who: 'nell' });
    expect(of('nell')).toMatchObject({ lines: 1, untold: true });
    expect(of('narrator').lines).toBe(told - 1);
    expect(m.linesOf('s1').find((l) => l.text.includes('Who goes'))).toMatchObject({ who: 'nell', as: 'phone' });
    await m.make();
    expect(said.map((j) => [j.text, j.voice])).toEqual([['Who goes there?', of('nell').voice]]);
    expect({ narrator: of('narrator').voice, tom: of('tom').voice }).toEqual(voices);
    expect(of('nell').voice).not.toBe(voices.narrator);
  });
  it('one guess through one paragraph is one question; another paragraph is another', async () => {
    onDesk(book({}, [['s1', 'One', '“Well, that’s that.” He looked up. “Then.”\n\n“Not yet.”']]));
    const m = new Maker();
    await m.open();
    expect(m.look.doubts.map((d) => d.names.length)).toEqual([2, 1]);
    expect(m.look.doubts[0]!.parts.map((p) => p.asked)).toEqual([true, false, true]);
    await m.setWho(m.look.doubts[0]!.names, 'narrator');
    expect(m.look.doubts.map((d) => d.sure)).toEqual([true, false]);
    expect(m.look.doubts[0]!.near.length).toBeLessThanOrEqual(7);
  });
});

describe('the making', () => {
  it('makes every file, in order, and measures it', async () => {
    onDesk(book());
    const m = new Maker();
    await m.open();
    expect(m.look).toMatchObject({ phase: 'new', bar: null, done: 0 });
    expect(m.look.rows.map((r) => r.kind)).toEqual(['opening', 'section', 'section', 'closing', 'sample']);
    expect(said).toHaveLength(0);
    await m.make();
    expect(m.look.error).toBe('');
    expect(m.look.phase).toBe('done');
    expect(m.look.rows.every((r) => r.state === 'ready' && r.checked && !r.faults.length)).toBe(true);
    expect(said.length).toBe(keysOf(m).length);
    expect(m.look.done).toBe(m.look.pieces);
    expect(m.look.speed).toBeGreaterThan(0);
    // opened again: nothing to do
    const again = new Maker();
    await again.open();
    expect(again.look.phase).toBe('done');
  });
  it('stops at once, and carries on with only what is missing, in another tab too', async () => {
    onDesk(book());
    await putBook(emptyBook('*pace')); // this device was never timed
    let go = (): void => {};
    const m = new Maker();
    await m.open();
    expect(m.look.speed).toBeNull();
    const off = m.subscribe(() => {
      if (m.look.done >= 8 && !slow) (slow = new Promise((r) => (go = r))), m.stop();
    });
    await m.make();
    off();
    expect(m.look.phase).toBe('stopped');
    const first = said.length;
    expect(first).toBeLessThan(m.look.pieces);
    go();
    slow = null;
    const two = new Maker();
    await two.open();
    expect(two.look.phase).toBe('stopped');
    expect(two.look.done).toBeGreaterThanOrEqual(8);
    // what was timed before the stop is known here too
    expect(two.look.speed).toBeGreaterThan(0);
    const kept = await takeKeys(two['row'].book), left = keysOf(two).filter((k) => !kept.has(k)).length;
    said.length = 0;
    await two.make();
    expect(two.look.phase).toBe('done');
    expect(said).toHaveLength(left);
  });
  it('another voice, a corrected speaker and a line said again record only their own lines', async () => {
    onDesk(book());
    const m = new Maker();
    await m.open();
    await m.make();
    const toms = m.linesOf('s1').concat(m.linesOf('s2')).filter((l) => l.who === 'tom').length;
    said.length = mastered.length = 0;
    await m.setVoice('tom', 'silas');
    expect(m.look).toMatchObject({ phase: 'stopped', changed: true });
    await m.make();
    expect(said).toHaveLength(toms);
    expect(said.every((j) => j.voice === 'silas')).toBe(true);
    said.length = mastered.length = 0;
    const d = m.look.doubts.find((x) => x.parts.some((p) => p.text.includes('It starts here')))!;
    expect(d.sure).toBe(false);
    await m.setWho(d.names, 'mara');
    expect(m.look.doubts.find((x) => x.names[0] === d.names[0])!).toMatchObject({ sure: true, who: 'mara' });
    await m.make();
    expect(said).toHaveLength(1);
    expect(mastered).toEqual(['Chapter 2: The Letter']);
    const seed = said[0]!.seed;
    said.length = 0;
    await m.again('s2', m.linesOf('s2').find((l) => l.text.includes('It starts here'))!.id);
    await m.make();
    expect(said).toHaveLength(1);
    expect(said[0]!.seed).not.toBe(seed);
    // a piece the voices could not vouch for is made, and the writer is asked to listen: until they say it is right
    said.length = 0;
    thin = 2;
    await m.setVoice('mara', 'clara');
    await m.make();
    expect(m.look.phase).toBe('done');
    expect(m.look.listen.map((l) => l.keys.length)).toEqual([1, 1]);
    expect(m.look.listen[0]!.text).toContain(said[0]!.text);
    const q = new Maker();
    await q.open();
    expect(q.look.listen).toEqual(m.look.listen);
    await m.soundsRight(m.look.listen[0]!.keys);
    expect(m.look.listen).toHaveLength(1);
    await m.again(m.look.listen[0]!.section, m.look.listen[0]!.line);
    expect(m.look.listen).toHaveLength(0);
    await m.make();
    expect(m.look.listen).toHaveLength(0);
    // and all of it is still there for a new page
    const p = new Maker();
    await p.open();
    expect(p.look.phase).toBe('done');
    expect(p.look.cast.find((c) => c.id === 'tom')!.voice).toBe('silas');
  });
  it('the finer sound records the whole book again, and one book never holds both', async () => {
    onDesk(book());
    const m = new Maker();
    await m.open();
    await m.make();
    const plain = said.length;
    expect(said.every((j) => !j.fine)).toBe(true);
    expect(m.look.takes!.fine).toBeGreaterThan(m.look.takes!.plain);
    said.length = mastered.length = 0;
    await m.setFine(true);
    expect(m.look).toMatchObject({ fine: true, done: 0 });
    // thought better of before making: nothing was lost
    await m.setFine(false);
    expect(m.look).toMatchObject({ fine: false, done: m.look.pieces, phase: 'done' });
    await m.setFine(true);
    await m.make();
    expect(said).toHaveLength(plain);
    expect(said.every((j) => j.fine)).toBe(true);
    expect(mastered).toHaveLength(5);
    expect(m.look.phase).toBe('done');
  });
  it('a full disk stops it and says so; what is recorded stays', async () => {
    onDesk(book());
    const m = new Maker();
    await m.open();
    refuse = 'QuotaExceededError: no room';
    await m.make();
    await until(m, 'failed');
    expect(m.look.error).toContain('Quota');
    refuse = '';
    await m.make();
    expect(m.look.phase).toBe('done');
  });
  it('says why no audiobook can be made', async () => {
    for (const [over, bar] of [[{ language: 'fr' }, 'language'], [{ title: '' }, 'title'], [{ author: '' }, 'author']] as const) {
      onDesk(book(over));
      const m = new Maker();
      await m.open();
      expect(m.look.bar).toBe(bar);
      await m.make();
      expect(said).toHaveLength(0);
    }
    desk.ydoc = null;
    exportReset();
    const m = new Maker();
    await m.open();
    expect(m.look.bar).toBe('no-book');
  });
  it('takes no more workers than the device can hold', () => {
    expect(workersFor(8, 8, false)).toBeGreaterThan(1);
    expect(workersFor(16, 2, false)).toBe(1);
    expect(workersFor(8, undefined, true)).toBe(1);
    expect(workersFor(1, 8, false)).toBe(1);
  });
});

describe('the seams', () => {
  const src = path.join(import.meta.dirname, '../src');
  const all = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(path.join(d, f)).isDirectory() ? all(path.join(d, f)) : /\.(ts|tsx|css)$/.test(f) ? [path.join(d, f)] : []));
  it('nothing outside the engine’s own folder names the engine', () => {
    const files = all(src).filter((f) => !f.includes(path.join('audiobook', 'voice', 'first')) && !f.includes('generated'));
    expect(files.length).toBeGreaterThan(100);
    expect(files.filter((f) => /supertonic|supertone/i.test(readFileSync(f, 'utf8')))).toEqual([]);
    expect(files.filter((f) => f.includes('audiobook') && /from '.*voice\/first/.test(readFileSync(f, 'utf8')))).toEqual([]);
  });
  it('the voices’ files are pinned by commit and sum, and served from Beuk', () => {
    const m = JSON.parse(readFileSync(path.join(import.meta.dirname, '../scripts/audiobook-voices.manifest.json'), 'utf8'));
    expect(m.revision).toMatch(/^[0-9a-f]{40}$/);
    for (const f of [...m.files, ...m.packages, ...m.notices]) expect(f.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(voiceEngine.files.every((f) => f.url.startsWith('/studio/audiobook-voices/'))).toBe(true);
    // a new model or a new packing gets a new address: these files are cached for a year
    expect(m.basePath).toContain(m.revision.slice(0, 7));
    expect(voiceEngine.notice.rules).toHaveLength(13);
  });
});
