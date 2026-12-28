import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { wipeAgoraLocalDatabases } from '../src/agora/conversion';
import { resetAgoraState, setBlockingRemoval } from '../src/agora/state';
import { LINKS_KEY } from '../src/cloud/cloud';
import { forgetBook } from '../src/book/store';
import { readBookWithEngine } from '../src/houseEditor/engine';
import {
  CHANGES,
  DEFAULT_CHECKS,
  EVENT_FORMAT_VERSION,
  ModelStartupError,
  PASSAGE_KINDS,
  type CheckSwitches,
  type Mention,
  type ModelSkill,
  type SceneEvent,
  type SceneReadInput,
  type SceneReading,
} from '../src/houseEditor/events';
import type { ModelCard } from '../src/houseEditor/model/card';
import { createWorkerSceneReader, configureModelClientHooks, resetModelClientHooks, type ModelWorkerPort } from '../src/houseEditor/model/client';
import {
  HOUSE_EDITOR_MODEL_MARKER_KEY,
  downloadHouseEditorModel,
  removeHouseEditorModel,
  setModelMarker,
  type HouseEditorManifest,
} from '../src/houseEditor/model/manifest';
import { encodeGpt2Bytes } from '../src/houseEditor/model/offsets';
import { createModelSceneReader, type OnnxSessionLike, type TokenizerLike } from '../src/houseEditor/model/runner';
import { read, type Flag, type Input, type Person } from '../src/houseEditor/rules';
import { SCENE_CACHE_DB, createIdbSceneCache, defaultSceneCache, dropBookCache } from '../src/houseEditor/sceneCache';

/* Part 4 tests: what a review of the reading engine found, each with the text that showed it.
   - The ledger stays silent when it cannot tell: an unread scene, a thing taken or given back, weeks gone by
   - The rules' own findings outlive a model that fails
   - A first name two characters share is nobody's until the scene says whose
   - A forgotten book leaves no readings behind: not from another tab, not under the shared book's plain id, and
     forgetting one never creates the database
   - An older model's files, and a crashed worker, are cleared away */

const STOP = new Set('the a an and of to in on at'.split(' '));
const PEOPLE: Person[] = [
  { id: 'c1', name: 'Nora Vale', names: ['Nora Vale'] },
  { id: 'c2', name: 'Bram Holt', names: ['Bram Holt'] },
];
const NONE: SceneReading = { events: [], passages: [], speakers: [] };

const book = (chapters: string[], more: Partial<Input> = {}): Input => ({
  sections: chapters.map((content, i) => ({ id: `s${i + 1}`, label: `Chapter ${i + 1}`, content })),
  lang: 'en',
  people: PEOPLE,
  names: [],
  secrets: [],
  stop: STOP,
  ...more,
});

type Role = [string, string | null] | null;
/** An event on the sentence `sen` of `text`; each role is [its words in that sentence, the person they are]. */
function event(text: string, sen: string, change: SceneEvent['change'], who: Role, what: string | null, to: Role = null, when: SceneEvent['when'] = 'now'): SceneEvent {
  const s = text.indexOf(sen);
  if (s < 0) throw new Error(`"${sen}" is not in "${text}"`);
  const mention = (r: Role): Mention | null => {
    if (!r) return null;
    const at = sen.indexOf(r[0]);
    if (at < 0) throw new Error(`"${r[0]}" is not in "${sen}"`);
    return { text: r[0], s: s + at, e: s + at + r[0].length, person: r[1] };
  };
  return { s, e: s + sen.length, change, when, who: mention(who), what: mention(what === null ? null : [what, null]), to: mention(to), p: 0.9 };
}

const NORA: Role = ['Nora', 'c1'];
const BRAM: Role = ['Bram', 'c2'];

let nth = 0;
/** Read `chapters` with a reader that finds `found[text]` in each scene; a scene mapped to an Error throws it. */
async function readWith(
  chapters: string[],
  found: Record<string, Partial<SceneReading> | Error>,
  checks: Partial<CheckSwitches>,
  skills?: ModelSkill[],
) {
  return readBookWithEngine({
    bookId: `p4-${nth++}`,
    input: book(chapters),
    reader: {
      revision: 'p4',
      checks,
      ...(skills ? { skills } : {}),
      async readScene(i: SceneReadInput) {
        const f = found[i.text];
        if (f instanceof Error) throw f;
        return { ...NONE, ...f };
      },
    },
  });
}
const kinds = (flags: Flag[], kind: Flag['kind']): string[] => flags.filter((f) => f.kind === kind).map((f) => f.quote);

async function deleteDb(name: string): Promise<void> {
  await new Promise<void>((resolve) => {
    const r = indexedDB.deleteDatabase(name);
    r.onsuccess = r.onerror = r.onblocked = () => resolve();
  });
}
const dbNames = async (): Promise<string[]> => (await indexedDB.databases()).map((d) => d.name!);
async function rowsOf(bookId: string): Promise<number> {
  if (!(await dbNames()).includes(SCENE_CACHE_DB)) return 0;
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open(SCENE_CACHE_DB);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  try {
    return await new Promise<number>((resolve, reject) => {
      const r = db.transaction(['scenes']).objectStore('scenes').index('byBook').count(bookId);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  } finally {
    db.close();
  }
}

beforeEach(async () => {
  localStorage.clear();
  resetAgoraState();
  resetModelClientHooks();
  vi.unstubAllGlobals();
  for (const n of await dbNames()) await deleteDb(n);
});

const GIVES = 'Nora gave Bram the knife.';
const given = { events: [event(GIVES, GIVES, 'gives', NORA, 'the knife', BRAM)] };

describe('the ledger stays silent when it cannot tell', () => {
  it('forgets who let what go, and who is hurt, when it crosses a scene that could not be read', async () => {
    const back = 'Bram gave Nora the knife.', holds = 'Nora held the knife.';
    const has = { events: [event(holds, holds, 'has', NORA, 'the knife')] };
    const failed = await readWith([GIVES, back, holds], { [GIVES]: given, [back]: new Error('one scene failed'), [holds]: has }, { object: true });
    expect(failed.stats.failed).toBe(1);
    expect(kinds(failed.report.flags, 'object')).toEqual([]);
    // the same book with a middle scene that was read and says nothing of the knife is still a contradiction
    const quiet = 'The rain fell on the yard.';
    expect(kinds((await readWith([GIVES, quiet, holds], { [GIVES]: given, [holds]: has }, { object: true })).report.flags, 'object')).toEqual([holds]);

    const hurt = 'Nora broke her wrist.', lifts = 'Nora lifted the crate with both hands.';
    const broke = { events: [event(hurt, hurt, 'hurt', NORA, 'her wrist')] };
    expect(kinds((await readWith([hurt, quiet, lifts], { [hurt]: broke }, { injury: true })).report.flags, 'injury')).toContain(lifts);
    const base = kinds(read(book([hurt, quiet, lifts])).flags, 'injury');
    expect(kinds((await readWith([hurt, quiet, lifts], { [hurt]: broke, [quiet]: new Error('no') }, { injury: true })).report.flags, 'injury')).toEqual(base);
  });

  it.each([
    'Nora took the knife from Bram.',
    'Nora snatched the knife from his hand.',
    'Nora stole the knife while he slept.',
    'Nora grabbed the knife.',
    'Nora picked up the knife.',
    'Nora picked the knife up.',
    'Nora pulled the knife from Bram’s belt.',
    'Nora wrenched the knife out of his grip.',
    'Nora held the knife again.',
    'Nora held the knife Bram had given her.',
  ])('does not flag a thing taken back: %s', async (takes) => {
    const r = await readWith([GIVES, takes], { [GIVES]: given, [takes]: { events: [event(takes, takes, 'has', NORA, 'the knife')] } }, { object: true });
    expect(kinds(r.report.flags, 'object')).toEqual([]);
  });

  it.each([
    'Nora held the knife.',
    'Nora drew the knife from her coat.',
    'Nora took a breath and raised the knife.',
    'Nora hid the knife behind her back.',
  ])('still flags a thing in the hand that gave it away: %s', async (holds) => {
    const r = await readWith([GIVES, holds], { [GIVES]: given, [holds]: { events: [event(holds, holds, 'has', NORA, 'the knife')] } }, { object: true });
    expect(kinds(r.report.flags, 'object')).toEqual([holds]);
  });

  it('a thing destroyed does not come back by being taken from a drawer', async () => {
    const burns = 'Nora burned the letter.', takes = 'Nora took the letter from the drawer.';
    const r = await readWith([burns, takes], {
      [burns]: { events: [event(burns, burns, 'puts down', NORA, 'the letter')] },
      [takes]: { events: [event(takes, takes, 'has', NORA, 'the letter')] },
    }, { object: true });
    expect(kinds(r.report.flags, 'object')).toEqual([takes]);
  });

  it('hears that it was given back: earlier, by someone unclear, or named only "it"', async () => {
    const draws = 'Nora drew the knife.';
    const cases: [string, SceneEvent['change'], Role, string, Role, SceneEvent['when']][] = [
      ['Bram had given the knife back to Nora that morning.', 'gives', BRAM, 'the knife', NORA, 'earlier'],
      ['The boy had given the knife back to Nora that morning.', 'gives', ['The boy', null], 'the knife', NORA, 'earlier'],
      ['He gave her back the knife.', 'gives', ['He', null], 'the knife', ['her', null], 'now'],
      ['Bram gave it back to Nora.', 'gives', BRAM, 'it', NORA, 'now'],
      ['Nora took it back.', 'has', NORA, 'it', null, 'now'],
      ['She snatched the knife from him.', 'has', ['She', null], 'the knife', null, 'now'],
      ['Bram had left the knife on the table.', 'puts down', BRAM, 'the knife', null, 'earlier'],
    ];
    for (const [says, change, who, what, to, when] of cases) {
      const text = `${says} ${draws}`;
      const r = await readWith([GIVES, text], {
        [GIVES]: given,
        [text]: { events: [event(text, says, change, who, what, to, when), event(text, draws, 'has', NORA, 'the knife')] },
      }, { object: true });
      expect(kinds(r.report.flags, 'object'), says).toEqual([]);
    }
    // another thing given back says nothing of the knife
    const text = `Bram gave Nora the lamp. ${draws}`;
    const r = await readWith([GIVES, text], {
      [GIVES]: given,
      [text]: { events: [event(text, 'Bram gave Nora the lamp.', 'gives', BRAM, 'the lamp', NORA), event(text, draws, 'has', NORA, 'the knife')] },
    }, { object: true });
    expect(kinds(r.report.flags, 'object')).toEqual([draws]);
  });

  it('weeks gone by heal without the passage skill, and in a scene the ledger skips', async () => {
    const hurt = 'Nora broke her wrist.';
    const lifts = 'Three months later the yard was green. Nora lifted the crate with both hands.';
    const broke = { events: [event(hurt, hurt, 'hurt', NORA, 'her wrist')] };
    const whole = (t: string, kind: 'action' | 'backstory') => [{ s: 0, e: t.length, weather: false, p: 0.9, kind }];
    const both = await readWith([hurt, lifts], { [hurt]: broke, [lifts]: { passages: whole(lifts, 'action') } }, { injury: true }, ['change', 'passage']);
    const one = await readWith([hurt, lifts], { [hurt]: broke }, { injury: true }, ['change']);
    expect(kinds(both.report.flags, 'injury')).toEqual([]);
    expect(kinds(one.report.flags, 'injury')).toEqual([]);

    const away = 'Three months later she still dreamed of the farm.', use = 'Nora lifted the crate with both hands.';
    const skipped = await readWith([hurt, away, use], { [hurt]: broke, [away]: { passages: whole(away, 'backstory') } }, { injury: true }, ['change', 'passage']);
    expect(kinds(skipped.report.flags, 'injury')).toEqual([]);

    // hurt and healed inside one paragraph
    const same = 'Nora broke her wrist. Three months later Nora lifted the crate with both hands.';
    const inOne = await readWith([same], { [same]: { events: [event(same, hurt, 'hurt', NORA, 'her wrist')] } }, { injury: true }, ['change']);
    expect(kinds(inOne.report.flags, 'injury')).toEqual([]);
  });

  it.each(['constructor', 'toString', 'valueOf'])('reads a thing called "%s"', async (word) => {
    const a = `Nora gave Bram the ${word}.`, b = `Nora held the ${word}.`;
    const r = await readWith([a, b], {
      [a]: { events: [event(a, a, 'gives', NORA, `the ${word}`, BRAM)] },
      [b]: { events: [event(b, b, 'has', NORA, `the ${word}`)] },
    }, { object: true });
    expect(kinds(r.report.flags, 'object')).toEqual([b]);
  });
});

describe('the rules stand where the model did not read', () => {
  const scenes = ['Rain fell on the roof. Nora slept.', 'The sun rose over the bay. Bram ate.', 'Snow covered the yard. Nora woke.'];
  const text = scenes.join('\n\n***\n\n');
  const openings = (r: { report: { flags: Flag[] } }) => r.report.flags.filter((f) => f.kind === 'opening');
  const run = (readScene: (n: number, i: SceneReadInput) => SceneReading) => {
    let n = 0;
    return readBookWithEngine({
      bookId: `p4-open-${nth++}`,
      input: book([text]),
      reader: { revision: 'p4', checks: { opening: true }, async readScene(i) { return readScene(n++, i); } },
    });
  };
  const says = (i: SceneReadInput, weather: boolean): SceneReading => ({ ...NONE, passages: [{ s: 0, e: i.text.length, weather, p: 0.9, kind: 'description' }] });

  it('keeps the weather openings the rules found when the model cannot start, or a scene in the run fails', async () => {
    expect(read(book([text])).flags.filter((f) => f.kind === 'opening')).toHaveLength(1);
    expect(openings(await run(() => { throw new ModelStartupError('no'); }))).toHaveLength(1);
    expect(openings(await run(() => { throw new Error('scene'); }))).toHaveLength(1);
    for (const bad of [0, 1, 2])
      expect(openings(await run((n, i) => { if (n === bad) throw new Error('scene'); return says(i, true); })), `scene ${bad}`).toHaveLength(1);
  });

  it('takes the model’s word where every scene of the run was read', async () => {
    expect(openings(await run((n, i) => says(i, n !== 1)))).toHaveLength(0);
    const both = openings(await run((_, i) => says(i, true)));
    expect(both).toHaveLength(1);
    expect(both[0]!.confirmed).toBe(true);
  });
});

describe('a first name two characters share', () => {
  const two: Person[] = [
    { id: 'w1', name: 'Will Mercer', names: ['Will Mercer'] },
    { id: 'w2', name: 'Will Holt', names: ['Will Holt'] },
  ];
  /** Splits words and punctuation; every sentence "changes", and the first words named are "who". */
  const tokenizer: TokenizerLike = {
    encode(text, options) {
      const cut = (s: string) => (s.match(/\s*(?:[\p{L}']+|[^\s\p{L}])/gu) ?? []).map(encodeGpt2Bytes);
      const pair = options?.text_pair;
      const tokens = ['[CLS]', ...cut(text), '[SEP]', ...(pair ? [...cut(pair), '[SEP]'] : [])];
      return { ids: tokens.map((_, i) => i + 1), tokens, attention_mask: tokens.map(() => 1) };
    },
    token_to_id: () => 0,
  };
  const card: ModelCard = {
    skills: ['change'],
    labels: { change: [...CHANGES], kind: [...PASSAGE_KINDS], weather: ['no', 'yes'], verdict: ['cut', 'keep', 'not one'], when: ['now', 'earlier', 'only said'] },
    maxTokens: 512,
    cutLine: null,
    changeThreshold: 0.5,
    credit: '',
    license: '',
    rehearsal: false,
  };
  /** Points at the first `words` tokens of the judged sentence as "who". */
  const session = (words: number): OnnxSessionLike => ({
    async run(inputs) {
      const change = new Float32Array(CHANGES.length).fill(-9);
      change[CHANGES.indexOf('sits')] = 9;
      const spans = new Float32Array(inputs.length * 6).fill(-9);
      for (let c = 0; c < 6; c++) spans[c] = 0;
      const first = Array.from(inputs.focus).findIndex((x) => Number(x) === 1);
      spans[first * 6] = 9;
      spans[(first + words - 1) * 6 + 1] = 9;
      const small = (n: number) => ({ data: new Float32Array(n), dims: [1, n] });
      return { change: { data: change, dims: [1, CHANGES.length] }, kind: small(7), weather: small(2), verdict: small(3), when: small(3), spans: { data: spans, dims: [1, inputs.length, 6] } };
    },
  });
  const whoIn = async (scene: string, words: number, people: Person[]) => {
    const r = await readBookWithEngine({
      bookId: `p4-who-${nth++}`,
      input: book([scene], { people }),
      reader: createModelSceneReader({ revision: `w${words}`, card, session: session(words), tokenizer, checks: { position: true } }),
    });
    return r.readings.get('s1:0')!.events.map((e) => [e.who?.text, e.who?.person]);
  };

  it('is nobody’s in a scene that names only one of them in full', async () => {
    const scene = 'The letter from Will Mercer lay on the desk. Will sat down and read it.';
    expect((await whoIn(scene, 1, two)).at(-1)).toEqual(['Will', null]);
    // the full name is his, and a first name nobody shares is still enough
    expect((await whoIn('Will Mercer sat down.', 2, two))[0]).toEqual(['Will Mercer', 'w1']);
    expect((await whoIn(scene, 1, [two[0]!, PEOPLE[0]!])).at(-1)).toEqual(['Will', 'w1']);
  });

  it('readings saved under the old rule are not used again', () => {
    expect(EVENT_FORMAT_VERSION).toBeGreaterThan(3);
  });
});

describe('a forgotten book leaves no readings behind', () => {
  it('forgetting a book never creates the readings’ database', async () => {
    await forgetBook('urn:uuid:x');
    await wipeAgoraLocalDatabases('AG0');
    expect(await dbNames()).not.toContain(SCENE_CACHE_DB);
  });

  it('nor does it where the browser cannot list its databases', async () => {
    const real = indexedDB;
    const noList = { open: real.open.bind(real), deleteDatabase: real.deleteDatabase.bind(real) } as unknown as IDBFactory;
    const c = createIdbSceneCache(noList);
    await c.dropBook('b');
    expect(await dbNames()).not.toContain(SCENE_CACHE_DB);
    // and it still removes what is there
    expect(await c.put('b', 'fp', NONE)).toBe(true);
    await c.dropBook('b');
    expect(await rowsOf('b')).toBe(0);
  });

  it('another tab reading it stops, and what it saved is removed', async () => {
    vi.resetModules();
    const tabB = await import('../src/houseEditor/engine');
    let n = 0;
    const r = await tabB.readBookWithEngine({
      bookId: 'two-tabs',
      input: book(['Nora sat.', 'Bram sat.', 'Nora ate.']),
      reader: { revision: 'r', checks: { position: true }, async readScene() { if (++n === 2) await dropBookCache('two-tabs'); return NONE; } },
    });
    await vi.waitFor(async () => expect(await rowsOf('two-tabs')).toBe(0), { timeout: 3000 });
    expect(r.stats.aborted).toBe(true);
    await new Promise((res) => setTimeout(res, 100));
    expect(await rowsOf('two-tabs')).toBe(0);
  });

  it('a book forgotten during another tab’s last scene is removed too', async () => {
    vi.resetModules();
    const tabB = await import('../src/houseEditor/engine');
    await tabB.readBookWithEngine({
      bookId: 'last-scene',
      input: book(['Nora sat.']),
      reader: { revision: 'r', checks: { position: true }, async readScene() { await dropBookCache('last-scene'); return NONE; } },
      yieldFrame: async () => undefined,
    });
    await vi.waitFor(async () => expect(await rowsOf('last-scene')).toBe(0), { timeout: 3000 });
  });

  it('the tab that forgot a book can read it again at once, and other books are left alone', async () => {
    const reader = { revision: 'r', checks: { position: true }, readScene: async () => NONE };
    await readBookWithEngine({ bookId: 'again', input: book(['Nora sat.']), reader });
    await readBookWithEngine({ bookId: 'other', input: book(['Nora sat.']), reader });
    await dropBookCache('again');
    const r = await readBookWithEngine({ bookId: 'again', input: book(['Nora sat.', 'Bram sat.', 'Nora ate.']), reader });
    await new Promise((res) => setTimeout(res, 100));
    expect(r.stats.aborted).toBe(false);
    expect([await rowsOf('again'), await rowsOf('other')]).toEqual([3, 1]);
  });

  it('removal from a circle also clears readings kept under the shared book’s plain id', async () => {
    await defaultSceneCache.put('urn:uuid:shared', 'fp', NONE); // read while the circle's details had not arrived
    await defaultSceneCache.put('agora:AG1', 'fp', NONE);
    await defaultSceneCache.put('urn:uuid:mine', 'fp', NONE);
    const link = (linkedId: string) => ({ savedAt: '', link: { userId: 'u', linkedId, linkState: 'linked', baseUpdatedAt: null, baseRevision: 1, shelfDirty: false } });
    localStorage.setItem(LINKS_KEY, JSON.stringify({ 'urn:uuid:shared': link('MS1'), 'urn:uuid:mine': link('MS2') }));
    setBlockingRemoval({ agoraBookId: 'AG1', manuscriptId: 'MS1', bookTitle: '', ownerName: '', reason: 'removed', removedAt: '', headline: '' } as never, 0);
    await wipeAgoraLocalDatabases('AG1');
    expect([await rowsOf('agora:AG1'), await rowsOf('urn:uuid:shared'), await rowsOf('urn:uuid:mine')]).toEqual([0, 0, 1]);
  });
});

describe('an older model, and a crashed worker', () => {
  const manifest: HouseEditorManifest = {
    schemaVersion: 1,
    revision: 'r2',
    license: '',
    credit: 'c',
    basePath: '/studio/house-editor-model/r2/',
    cacheKey: 'beuk-house-editor-model-r2',
    modelFile: 'm',
    cardFile: 'c',
    onnxruntimeWebVersion: '',
    checks: { ...DEFAULT_CHECKS, position: true },
    files: [{ path: 'm', size: 1, sha256: '' }],
    ortFiles: [],
  };
  const KEPT = ['beuk-dictation-v1', 'beuk-next-precache-1'];
  function fakeCaches(names: string[]): Set<string> {
    const have = new Set(names);
    vi.stubGlobal('caches', {
      keys: async () => [...have],
      delete: async (k: string) => have.delete(k),
      open: async (k: string) => { have.add(k); return { match: async () => undefined, put: async () => undefined }; },
    });
    return have;
  }

  it('a finished download clears the older revisions, and no other cache', async () => {
    const have = fakeCaches([...KEPT, 'beuk-house-editor-model-r0', 'beuk-house-editor-model-r1']);
    await downloadHouseEditorModel({ manifest, fetchImpl: (async () => new Response(new Uint8Array([7]))) as typeof fetch });
    expect([...have].sort()).toEqual([...KEPT, 'beuk-house-editor-model-r2'].sort());
    expect(localStorage.getItem(HOUSE_EDITOR_MODEL_MARKER_KEY)).toBe('r2');
  });

  it('Remove clears every revision and every reading, and no other cache', async () => {
    const have = fakeCaches([...KEPT, 'beuk-house-editor-model-r1', 'beuk-house-editor-model-r2']);
    setModelMarker('r2');
    await defaultSceneCache.put('book-a', 'fp', NONE);
    await defaultSceneCache.put('book-b', 'fp', NONE);
    await removeHouseEditorModel(manifest);
    expect([...have].sort()).toEqual([...KEPT].sort());
    expect([await rowsOf('book-a'), await rowsOf('book-b')]).toEqual([0, 0]);
    expect(localStorage.getItem(HOUSE_EDITOR_MODEL_MARKER_KEY)).toBeNull();
    await removeHouseEditorModel(manifest);
    expect(await dbNames()).not.toContain(SCENE_CACHE_DB);
  });

  it('a worker that crashed is stopped, once, and its late errors do not touch the next one', async () => {
    type Fake = ModelWorkerPort & { ended: number };
    const workers: Fake[] = [];
    let crash = true;
    configureModelClientHooks({
      createWorker: () => {
        const w: Fake = {
          ended: 0,
          onmessage: null,
          onerror: null,
          terminate() { w.ended++; },
          postMessage(q) {
            const send = (data: unknown) => setTimeout(() => w.onmessage?.({ data } as never));
            if (q.type === 'init') send({ type: 'ready', id: q.id });
            if (q.type === 'readScene') {
              if (crash) setTimeout(() => w.onerror?.({ message: 'boom' } as never));
              else send({ type: 'scene', id: q.id, reading: NONE });
            }
          },
        };
        workers.push(w);
        return w;
      },
    });
    const r = createWorkerSceneReader(manifest)!;
    const scene = { text: 'x', secId: 's', at: 0, people: [], filterTargets: [] };
    for (let i = 0; i < 3; i++) await expect(r.readScene(scene)).rejects.toThrow('boom');
    expect(workers.map((w) => w.ended)).toEqual([1, 1, 1]);
    crash = false;
    const late = workers[0]!.onerror;
    const reading = r.readScene(scene);
    late?.({ message: 'late' } as never);
    await expect(reading).resolves.toEqual(NONE);
    expect(workers).toHaveLength(4);
    r.dispose();
    expect(workers.map((w) => w.ended)).toEqual([1, 1, 1, 1]);
  });
});
