import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { exportBook, importBook, sectionByKey, sectionKeys } from '../../src/book/editor/index';
import {
  MOST,
  ORDER,
  pick,
  prefersBookDismiss,
  read,
  reads,
  type Dismissal,
  type Flag,
  type Gone,
  type Injury,
  type Input,
  type TrackedObject,
  type VoiceNote,
} from '../src/houseEditor/rules';
import { filterCut } from '../src/houseEditor/cut';
import { suggestCut } from '../src/houseEditor/suggestCut';
import { readSections } from '../src/houseEditor/text';
import {
  ALWAYS_KEY,
  alwaysDismissed,
  bringBack,
  bringBackAlways,
  dismiss,
  dismissAlways,
  removeGone,
  removeInjury,
  removeObject,
  removeVoiceNote,
  saveGone,
  saveInjury,
  saveObject,
  saveVoiceNote,
  setAlwaysReason,
  setDismissReason,
  told,
} from '../src/houseEditor/store';
import { readRawRevisions } from '../src/revision/model';
import { loadClosure } from '../src/closure/index';
import { restoreDoc, saveNamed } from '../src/history/history';
import { fixtures } from './fixtures';

/* Part 1 tests: every new rule's hit and silent cases, dismissal reasons & taste, device-local dismissals,
   audit trail basis, filter cut via Suggest mode, old book round-trip, and History restore. */

const STOP = new Set(
  'the a an and of to in on at for with from by as is was were he she it they his her that this not had out over into about'.split(' '),
);
const people = [
  { id: 'c1', name: 'Agnes Vane', names: ['Agnes Vane', 'Agnes'], hash: '1111aaaa' },
  { id: 'c2', name: 'Tomas Rill', names: ['Tomas Rill', 'Tomas', 'Tom'], hash: '2222bbbb' },
  { id: 'c3', name: 'Mara Kent', names: ['Mara Kent', 'Mara'], hash: '3333cccc' },
];
const input = (contents: string[], more: Partial<Input> = {}): Input => ({
  sections: contents.map((content, i) => ({ id: 's' + (i + 1), label: 'Chapter ' + (i + 1), content })),
  lang: 'en',
  people,
  names: people.flatMap((p) => p.names),
  secrets: [],
  stop: STOP,
  ...more,
});
const of = (flags: Flag[], kind: Flag['kind']) => flags.filter((f) => f.kind === kind);
const filler = (n: number) =>
  Array.from(
    { length: n },
    (_, i) => 'w' + String.fromCharCode(97 + (i % 26)) + String.fromCharCode(97 + (Math.floor(i / 26) % 26)) + String.fromCharCode(97 + (Math.floor(i / 676) % 26)),
  ).join(' ') + '.';

beforeEach(() => {
  localStorage.clear();
});
afterEach(() => {
  localStorage.clear();
});

describe('1.1–1.3 dismissals: reasons, learning taste, and all-books scope', () => {
  const makeFlag = (i: number, kind: Flag['kind'] = 'filter', key = 'saw'): Flag => ({
    kind, sec: 's1', s: i * 20, e: i * 20 + 10, key, quote: `Sentence number ${i}.`, facts: {}, weight: 10 - i, basis: { rule: `${kind}/1` },
  });

  it('three separate non-fixed passage dismissals offer "Never in this book" first, never silence automatically', () => {
    const f4 = makeFlag(4);
    const two: Dismissal[] = [
      { id: 'd1', kind: 'filter', key: 'saw', sec: 's1', quote: 'Sentence number 1.' },
      { id: 'd2', kind: 'filter', key: 'saw', sec: 's1', quote: 'Sentence number 2.', reason: 'meant' },
    ];
    expect(prefersBookDismiss(f4, two)).toBe(false);

    const threeWithFixed: Dismissal[] = [...two, { id: 'd3', kind: 'filter', key: 'saw', sec: 's1', quote: 'Sentence number 3.', reason: 'fixed' }];
    expect(prefersBookDismiss(f4, threeWithFixed)).toBe(false);

    const threeNoneFixed: Dismissal[] = [...two, { id: 'd3', kind: 'filter', key: 'saw', sec: 's1', quote: 'Sentence number 3.', reason: 'voice' }];
    expect(prefersBookDismiss(f4, threeNoneFixed)).toBe(true);
    // Crucial: pick() still returns the 4th passage — she only offers, never silences on her own
    expect(pick([f4], threeNoneFixed)).toHaveLength(1);
  });

  it('"In all my books" persists in localStorage under beuk.houseEditor.always.v1, applies only to allowed kinds, and can be taken back', () => {
    expect(dismissAlways({ kind: 'secret', key: 'x:k' })).toBeNull();
    expect(dismissAlways({ kind: 'injury', key: 'i1' })).toBeNull();

    const id = dismissAlways({ kind: 'filter', key: 'saw', basis: { rule: 'filter/1' }, at: '2026-12-24' });
    expect(id).toBeTruthy();
    expect(localStorage.getItem(ALWAYS_KEY)).toContain('"saw"');
    setAlwaysReason(id!, 'meant');

    // Simulating reload: read fresh from localStorage
    const reloaded = alwaysDismissed();
    expect(reloaded).toHaveLength(1);
    expect(reloaded[0]).toMatchObject({ id, kind: 'filter', key: 'saw', reason: 'meant', basis: { rule: 'filter/1' }, at: '2026-12-24' });
    expect(pick([makeFlag(1, 'filter', 'saw'), makeFlag(2, 'filter', 'heard')], reloaded).map((f) => f.key)).toEqual(['heard']);

    bringBackAlways(id!);
    expect(alwaysDismissed()).toEqual([]);
    expect(localStorage.getItem(ALWAYS_KEY)).toBeNull();
  });

  it('corrupt localStorage under beuk.houseEditor.always.v1 is read defensively and never throws', () => {
    localStorage.setItem(ALWAYS_KEY, '{not json');
    expect(alwaysDismissed()).toEqual([]);
    localStorage.setItem(ALWAYS_KEY, JSON.stringify([null, { id: 'x', kind: 'secret', key: 'a' }, { id: 'ok', kind: 'beat', key: 'nodded' }]));
    expect(alwaysDismissed()).toEqual([{ id: 'ok', kind: 'beat', key: 'nodded' }]);
  });
});

describe('1.4 audit trail (basis)', () => {
  it('every emitted flag carries rule version and Covenant refs when relying on a character', () => {
    const r = read(
      input(
        [
          'Mara saw that her hand was not steady.\n\n[TK fix bridge]',
          '“The blue ledger is mine,” said Tomas.',
        ],
        {
          secrets: [{ id: 'sec1', name: 'The ledger', words: ['blue ledger'], knowers: [{ id: 'k1', who: 'c2', name: 'Tomas Rill', learns: null }] }],
        },
      ),
    );
    expect(r.flags.length).toBeGreaterThanOrEqual(3);
    for (const f of r.flags) expect(f.basis?.rule).toMatch(/\/1$/);
    const secFlag = of(r.flags, 'secret')[0]!;
    expect(secFlag.basis).toEqual({ rule: 'secret/1', covenant: [{ id: 'c2', name: 'Tomas Rill', hash: '2222bbbb' }] });
    const leftFlag = of(r.flags, 'leftover')[0]!;
    expect(leftFlag.basis).toEqual({ rule: 'leftover/1' });
  });
});

describe('1.5 filter cut & Suggest-mode recording', () => {
  const cutOf = (raw: string) => {
    const [r] = readSections([{ id: 's1', label: 'Ch 1', content: raw }]);
    const p = r!.paragraphs[0]!;
    return filterCut(raw, r!.text, p, p.sentences[0]!);
  };

  it('offers the exact cut only for Name/pronoun + saw/noticed/realised + that + full clause', () => {
    expect(cutOf('Mara saw that her hand was not steady.')).toMatchObject({
      original: 'Mara saw that her hand was not steady.',
      replacement: 'Her hand was not steady.',
    });
    expect(cutOf('She noticed that the lock had been forced.')).toMatchObject({
      replacement: 'The lock had been forced.',
    });
    expect(cutOf('Tomas realised that the tide turned early.')).toMatchObject({
      replacement: 'The tide turned early.',
    });
  });

  it('offers nothing when the capital before the name is not part of it', () => {
    for (const raw of ['Perhaps Nora saw that he was lying.', 'Only Nora saw that he was lying.', 'After Nora saw that the man was dead she wept.', 'Because Nora realised that he was ill she stayed.', 'Yesterday Nora noticed that the lock had been forced.'])
      expect(cutOf(raw), raw).toBeNull();
    expect(cutOf('Mr. Vale saw that her hand was not steady.')).toMatchObject({ replacement: 'Her hand was not steady.' });
    const named = read(input(['Agnes Vane saw that her hand was not steady. Perhaps Agnes saw that her hand was not steady.']));
    expect(of(named.flags, 'filter').map((f) => !!f.cut)).toEqual([true, false]);
  });

  it('offers nothing for other shapes, demonstrative "that", speech, or sentences with markup', () => {
    expect(cutOf('Mara saw the lantern.')).toBeNull();
    expect(cutOf('Mara saw that door.')).toBeNull();
    expect(cutOf('Mara heard that the bridge fell.')).toBeNull();
    expect(cutOf('Mara knew that he was gone.')).toBeNull();
    expect(cutOf('When she looked up, Mara saw that the roof leaked.')).toBeNull();
    expect(cutOf('“Mara saw that her hand was not steady,” he said.')).toBeNull();
    expect(cutOf('Mara saw that *her hand* was not steady.')).toBeNull();
  });

  it('records the cut as a suggestion via recordEdits and leaves chapter text unchanged', () => {
    const book = structuredClone(fixtures('real').find((x) => x.name === 'real/bookbinders-letter')!.book) as Record<string, unknown> & {
      sections: Record<string, unknown>[];
    };
    const body = book.sections.find((s) => s.kind === 'body')!;
    const raw = 'Mara saw that her hand was not steady. Rain beat on the glass.';
    book.sections = [{ ...structuredClone(body), id: 'sec1', content: raw, scenes: [] }];
    const ydoc = new Y.Doc();
    importBook(book, ydoc);

    const r = read(input([raw]));
    const fl = of(r.flags, 'filter')[0]!;
    expect(fl.cut).toBeTruthy();

    const res = suggestCut(ydoc, 'sec1', fl.cut!, 'Aris', 'Aris · filter/1 · 2026-12-24');
    expect(res?.id).toBeTruthy();

    // Chapter text MUST remain completely unchanged
    const exported = exportBook(ydoc) as { sections: { id: string; content: string }[] };
    expect(exported.sections[0]!.content).toBe(raw);

    // Suggestion record is stored with anchors and audit note
    const secKey = sectionKeys(ydoc)[0]!;
    const secMap = sectionByKey(ydoc, secKey) as Y.Map<unknown>;
    const revs = readRawRevisions(secMap);
    expect(revs).toHaveLength(1);
    expect(revs[0]).toMatchObject({
      id: res!.id,
      place: 'anchors',
      deleted: 'Mara saw that her hand was not steady.',
      note: 'Aris · filter/1 · 2026-12-24',
    });

    // Asked again (the room was closed in between), the waiting suggestion is shown, not a second one
    expect(suggestCut(ydoc, 'sec1', fl.cut!, 'Aris', 'again')?.id).toBe(res!.id);
    expect(readRawRevisions(secMap)).toHaveLength(1);
  });
});

describe('1.6 writer voice notes', () => {
  it('enforces contraction notes with no 12-chance minimum, overrides measured habit, and flags avoided words', () => {
    const notes: VoiceNote[] = [
      { id: 'v1', who: 'c1', name: 'Agnes Vane', shorten: 'never', avoid: ['reckon'] },
      { id: 'v2', who: 'c2', name: 'Tomas Rill', shorten: 'always', avoid: [] },
    ];
    // 13 formal lines for Tomas would normally measure as 'full', but his note says 'always' so formal lines flag instead
    const formalTomas = Array.from({ length: 13 }, () => '“I do not agree with that,” said Tomas.').join('\n\n');
    const r = read(
      input(['“I can’t help it, I reckon,” said Agnes.\n\n“I reckon,” he said.\n\n' + formalTomas], { voiceNotes: notes }),
    );
    const vf = of(r.flags, 'voice');
    expect(vf.some((f) => f.facts.name === 'Agnes Vane' && f.facts.habit === 'full' && f.facts.noted === 1)).toBe(true);
    expect(vf.some((f) => f.facts.name === 'Agnes Vane' && f.facts.habit === 'avoid' && String(f.facts.words).toLowerCase() === 'reckon')).toBe(true);
    expect(vf.some((f) => f.facts.name === 'Tomas Rill' && f.facts.habit === 'short' && f.facts.noted === 1)).toBe(true);
    // Unnamed speech ("he said") never triggers
    expect(vf.every((f) => f.quote !== '“I reckon,” he said.')).toBe(true);
  });
});

describe('1.7 injuries and objects', () => {
  it('flags upper and lower limb use while injured, and stays silent outside range or with exclusions', () => {
    const injuries: Injury[] = [
      { id: 'i1', who: 'c1', name: 'Agnes Vane', part: 'wrist', from: { sec: 's1' }, until: { sec: 's3' } },
      { id: 'i2', who: 'c2', name: 'Tomas Rill', part: 'ankle', from: { sec: 's1' }, until: null },
    ];
    const r = read(
      input(
        [
          'Agnes lifted the chest with both hands. Tomas ran down the pier.',
          [
            'Agnes lifted the heavy chest with both hands.',
            'Agnes could not lift the box with both hands.',
            'Agnes never used both hands.',
            'Tomas sprinted across the yard.',
            'Tomas had jumped the ditch before.',
            'If Tomas ran, he would slip.',
            'Tomas did not climb the stairs.',
            'Tomas would have kicked the door.',
          ].join(' '),
          'Agnes lifted the crate with both hands.',
        ],
        { injuries },
      ),
    );
    const hits = of(r.flags, 'injury');
    expect(hits.map((f) => [f.sec, f.facts.name, f.facts.action])).toEqual([
      ['s2', 'Agnes Vane', 'both hands'],
      ['s2', 'Tomas Rill', 'sprinted'],
    ]);
  });

  it('flags lost object use in the same clause and forbidden names anywhere, silent with exclusions', () => {
    const objects: TrackedObject[] = [
      {
        id: 'o1',
        name: 'the brass knife',
        words: ['knife', 'blade'],
        neverCall: ['dagger'],
        who: 'c2',
        whoName: 'Tomas Rill',
        from: { sec: 's1' },
        until: { sec: 's3' },
      },
    ];
    const r = read(
      input(
        [
          'Tomas gave the dagger away. Tomas held his knife tight.',
          'Tomas drew the brass knife from his belt. Tomas never drew the knife. Tomas had carried the blade earlier. Tomas would have gripped the knife.',
          'Tomas pocketed the knife once it returned.',
        ],
        { objects },
      ),
    );
    const hits = of(r.flags, 'object');
    expect(hits.map((f) => [f.sec, f.facts.how])).toEqual([
      ['s1', 'forbidden'],
      ['s2', 'used'],
    ]);
  });

  it('reports a lost place quote in lostMarks instead of guessing', () => {
    const r = read(
      input(['Tomas ran down the lane.'], {
        injuries: [{ id: 'iLost', who: 'c2', name: 'Tomas Rill', part: 'leg', from: { sec: 's1', quote: 'vanished sentence', at: 0 }, until: null }],
      }),
    );
    expect(of(r.flags, 'injury')).toEqual([]);
    expect(r.lostMarks).toEqual([{ kind: 'injury', id: 'iLost' }]);
  });
});

describe('1.8 body beats', () => {
  it('flags a physical beat appearing more than 5 times in 5,000 words on its latest place; silent at 5 or in speech', () => {
    const six = Array.from({ length: 6 }, (_, i) => `Mara nodded at marker ${i}.`).join('\n\n');
    const r6 = read(input([six]));
    const b6 = of(r6.flags, 'beat');
    expect(b6).toHaveLength(1);
    expect(b6[0]!.facts).toEqual({ beat: 'nodded', n: 6 });
    expect(b6[0]!.quote).toContain('marker 5');

    const five = Array.from({ length: 5 }, (_, i) => `Mara nodded at marker ${i}.`).join('\n\n');
    expect(of(read(input([five])).flags, 'beat')).toEqual([]);

    const spoken = Array.from({ length: 7 }, () => '“She nodded quickly,” he said.').join('\n\n');
    expect(of(read(input([spoken])).flags, 'beat')).toEqual([]);

    const farApart = 'Mara nodded.\n\n' + filler(5200) + '\n\n' + Array.from({ length: 5 }, () => 'Mara nodded.').join('\n\n');
    expect(of(read(input([farApart])).flags, 'beat')).toEqual([]);
  });
});

describe('1.9 scene openings', () => {
  it('flags the third consecutive scene opening on weather, sky or light; silent for two or non-subject weather', () => {
    const hit = read(
      input([
        'Rain fell hard on the harbour.\n\n***\n\nIt was a grey morning along the pier.\n\n***\n\nSunlight slanted across the floorboards.',
      ]),
    );
    const f = of(hit.flags, 'opening');
    expect(f).toHaveLength(1);
    expect(f[0]!.facts).toEqual({ n: 3 });
    expect(f[0]!.quote).toBe('Sunlight slanted across the floorboards.');

    const two = read(input(['Rain fell on the roof.\n\n***\n\nIt was dark outside.\n\n***\n\nMara unlocked the ledger.']));
    expect(of(two.flags, 'opening')).toEqual([]);

    const nonSubj = read(
      input(['Mara watched the rain.\n\n***\n\nIn the morning, Tomas packed his bag.\n\n***\n\nAgnes hated the wind.']),
    );
    expect(of(nonSubj.flags, 'opening')).toEqual([]);
  });
});

describe('1.11 leftovers', () => {
  it('flags bracketed notes, planning labels and cast-sheet lines, and ignores links and dialogue', () => {
    const text = [
      'The ferry docked [TK check tide] at dusk.',
      '[TODO add lantern detail] and [author note: verify name].',
      'Timeline: three weeks after the storm.',
      'Agnes Vane, 35 — harbour master',
      'See [note: chart](https://example.com) for details.',
      '“Timeline: I will tell you later,” said Mara.',
      'May, 14 — a quiet harbour.',
    ].join('\n\n');
    const hits = of(read(input([text])).flags, 'leftover');
    expect(hits.map((f) => f.facts.how)).toEqual(['bracket', 'bracket', 'bracket', 'label', 'cast']);
  });
});

describe('1.12 doubled passages', () => {
  const paraA =
    'The harbour master carried the heavy leather ledger across the damp stone courtyard toward the tall wooden warehouse beside the eastern breakwater while lanterns flickered against the winter harbour mist.';
  const paraB =
    'The harbour master carried the weathered leather ledger across the damp stone courtyard toward the tall wooden warehouse beside the eastern breakwater while lanterns flickered through the winter harbour mist.';

  it('flags near-duplicate paragraphs within 8 paragraphs, and leaves out verse, letters and distant copies', () => {
    const r = read(input([`${paraA}\n\nA brief pause.\n\n${paraB}`]));
    const hits = of(r.flags, 'doubled');
    expect(hits).toHaveLength(1);
    expect(hits[0]!.quote).toBe(paraB);
    expect(hits[0]!.first?.s).toBe(0);

    // Inside ::: verse or ::: letter -> silent
    expect(of(read(input([`::: verse\n${paraA}\n\n${paraB}\n:::`])).flags, 'doubled')).toEqual([]);
    expect(of(read(input([`::: letter\n${paraA}\n\n${paraB}\n:::`])).flags, 'doubled')).toEqual([]);

    // More than 8 paragraphs apart -> silent
    const gap = Array.from({ length: 9 }, (_, i) => `Short line ${i}.`).join('\n\n');
    expect(of(read(input([`${paraA}\n\n${gap}\n\n${paraB}`])).flags, 'doubled')).toEqual([]);
  });
});

describe('1.13 someone who is gone', () => {
  it('flags acting or speaking after leaving, stays silent on memories, pluperfect, mentions and trial-table cases', () => {
    const gone: Gone[] = [{ id: 'g1', who: 'c2', name: 'Tomas Rill', from: { sec: 's1' }, until: { sec: 's4' } }];
    const r = read(
      input(
        [
          'Tomas boarded the southbound ship.',
          [
            'Tomas opened the cellar door.',
            '“Stand back,” said Tomas.',
            'Tomas had said the cellar was dry.',
            'Agnes spoke of Tomas in the kitchen.',
            'Tomas’s coat still hung by the peg.',
            'She remembered Tomas walking up the lane.',
            'Tomas would have died in that gale.',
            'Tomas remained behind in her memory.',
          ].join('\n\n'),
          'In her dream, the harbour was silent.\n\nTomas walked across the stone jetty.',
          'Tomas stepped off the morning ferry.',
        ],
        { gone },
      ),
    );
    const hits = of(r.flags, 'gone');
    expect(hits.map((f) => [f.sec, f.facts.how])).toEqual([
      ['s2', 'acts'],
      ['s2', 'speaks'],
    ]);
  });
});

describe('1.14 meeting twice', () => {
  it('flags meeting-as-strangers only when both Covenant characters already acted or spoke in an earlier scene', () => {
    const r = read(
      input([
        'Agnes opened the ledger. “Wait here,” said Tomas.\n\n***\n\nAgnes had never met Tomas before that afternoon.\n\nTomas introduced himself to Agnes with a stiff bow.',
      ]),
    );
    const hits = of(r.flags, 'met');
    expect(hits).toHaveLength(2);
    expect(hits[0]!.facts).toMatchObject({ a: 'Agnes Vane', b: 'Tomas Rill', chapter: 'Chapter 1' });
    expect(hits[0]!.basis?.covenant?.map((c) => c.id)).toEqual(['c1', 'c2']);

    // Silent when they never shared an earlier scene (or only mentioned in the same chapter)
    const neverShared = read(
      input([
        'Agnes opened the door alone.\n\n***\n\nTomas waited by the pier.\n\n***\n\nAgnes shook hands for the first time with Tomas.',
      ]),
    );
    expect(of(neverShared.flags, 'met')).toEqual([]);
  });
});

describe('1.15 the clock', () => {
  it('flags backward chapter date lines and night-then-noon inside one scene, silent across scene breaks or next morning', () => {
    const dateHit = read(input(['14 March 1892\n\nThe tide was low.', '10 March 1892\n\nThe wind shifted.']));
    expect(of(dateHit.flags, 'clock').map((f) => f.facts)).toEqual([
      { how: 'date', date: '10 March 1892', prev: '14 March 1892', chapter: 'Chapter 1' },
    ]);

    const dateOk = read(input(['14 March 1892\n\nThe tide was low.', '18 March 1892\n\nThe wind shifted.']));
    expect(of(dateOk.flags, 'clock')).toEqual([]);

    const dayHit = read(input(['Night had fallen over the quay. Mara checked the latch. The sun was high above the masts.']));
    expect(of(dayHit.flags, 'clock')).toHaveLength(1);
    expect(of(dayHit.flags, 'clock')[0]!.facts.how).toBe('day');

    const withMorning = read(input(['Night had fallen over the quay. The next morning, the sun was high above the masts.']));
    expect(of(withMorning.flags, 'clock')).toEqual([]);

    const acrossBreak = read(input(['Night had fallen over the quay.\n\n***\n\nThe sun was high above the masts.']));
    expect(of(acrossBreak.flags, 'clock')).toEqual([]);
  });
});

describe('1.16 described again & 1.17 who is where', () => {
  it('flags the same physical trait beside the same Covenant character in 3+ chapters on the latest, silent at 2', () => {
    const r3 = read(
      input([
        'Agnes’s green eyes studied the chart.',
        'Agnes had green eyes that missed nothing.',
        'Green-eyed Agnes leaned over the rail.',
      ]),
    );
    const hits = of(r3.flags, 'described');
    expect(hits).toHaveLength(1);
    expect(hits[0]!.sec).toBe('s3');
    expect(hits[0]!.facts).toEqual({ name: 'Agnes Vane', trait: 'green eyes', n: 3 });

    const r2 = read(input(['Agnes’s green eyes studied the chart.', 'Agnes had green eyes.']));
    expect(of(r2.flags, 'described')).toEqual([]);
  });

  it('computes Covenant character presence per chapter as a table, never a flag', () => {
    const r = read(input(['Agnes and Tomas met.', 'Agnes walked alone.', 'Mara called Tomas and Tomas answered.']));
    expect(r.presence).toEqual([
      { key: 'c2', name: 'Tomas Rill', counts: [1, 0, 2], total: 3 },
      { key: 'c1', name: 'Agnes Vane', counts: [1, 1, 0], total: 2 },
      { key: 'c3', name: 'Mara Kent', counts: [0, 0, 1], total: 1 },
    ]);
  });
});

describe('a dismissal is final', () => {
  it('a passage left alone stays put away after the chapter is edited above it', () => {
    const para = 'Agnes carried the lantern across the frozen courtyard while the watchman counted barrels beneath the crooked granary window and muttered about thieves, smugglers and the missing harbour money.';
    const night = 'Night had fallen over the quay. Agnes waited by the wall. It was noon and the crates were hot.';
    const book = (top: string) => [`${top}${para}\n\n${para}`, `${top}${night}`];
    const before = read(input(book(''))).flags.filter((f) => f.kind === 'doubled' || f.kind === 'clock');
    expect(before.map((f) => f.kind).sort()).toEqual(['clock', 'doubled']);
    const away = before.map((f, i) => ({ id: 'd' + i, kind: f.kind, key: f.key, sec: f.sec, quote: f.quote }));
    const after = read(input(book('The bell rang twice.\n\n'))).flags.filter((f) => f.kind === 'doubled' || f.kind === 'clock');
    expect(after).toHaveLength(2);
    expect(pick(after, away)).toEqual([]);
  });
});

describe('fit it together: language support, pick order, round-trip and History restore', () => {
  it('Korean keeps repeats (not silent); only ja/zh/th are silent', () => {
    expect([reads('ko'), reads('ko-KR'), reads('ja'), reads('zh'), reads('th')]).toEqual(['repeats', 'repeats', 'none', 'none', 'none']);
  });

  it('pick keeps ten at most in the specified order and prevents one kind from crowding out the rest', () => {
    const many: Flag[] = [
      ...Array.from({ length: 6 }, (_, i) => ({ kind: 'leftover' as const, sec: 's1', s: i, e: i + 1, key: 'l' + i, quote: 'l' + i, facts: {}, weight: 10 - i })),
      ...Array.from({ length: 6 }, (_, i) => ({ kind: 'filter' as const, sec: 's1', s: 100 + i, e: 101 + i, key: 'saw', quote: 'f' + i, facts: {}, weight: 10 - i })),
      { kind: 'met', sec: 's1', s: 50, e: 60, key: 'c1:c2', quote: 'met', facts: {}, weight: 1 },
      { kind: 'clock', sec: 's1', s: 70, e: 80, key: 'date:s1', quote: 'clk', facts: {}, weight: 1 },
    ];
    const picked = pick(many, []);
    expect(picked).toHaveLength(MOST);
    // leftover capped at 3 in pass 1, so met, clock, and filter all get seats
    expect(picked.some((f) => f.kind === 'met')).toBe(true);
    expect(picked.some((f) => f.kind === 'clock')).toBe(true);
    expect(picked.some((f) => f.kind === 'filter')).toBe(true);
    const idxs = picked.map((f) => ORDER.indexOf(f.kind));
    expect(idxs).toEqual([...idxs].sort((a, b) => a - b));
  });

  it('old real book round-trips unchanged; new marks survive export/import and History restoreDoc, and vanish when removed', async () => {
    const orig = structuredClone(fixtures('real').find((x) => x.name === 'real/bookbinders-letter')!.book);
    const y = new Y.Doc();
    importBook(orig, y);
    const before = JSON.stringify(exportBook(y));

    const dId = dismiss(y, { kind: 'filter', key: 'saw', sec: 's1', quote: 'q', basis: { rule: 'filter/1' }, at: '2026-12-24' });
    setDismissReason(y, dId, 'meant');
    saveVoiceNote(y, { id: 'vn1', who: 'c1', name: 'Agnes', shorten: 'never', avoid: ['reckon'] });
    saveInjury(y, { id: 'inj1', who: 'c1', name: 'Agnes', part: 'hand', from: { sec: 's1' }, until: null });
    saveObject(y, { id: 'obj1', name: 'knife', words: ['knife'], who: 'c2', whoName: 'Tomas', from: { sec: 's1' }, until: null });
    saveGone(y, { id: 'g1', who: 'c2', name: 'Tomas', from: { sec: 's1' }, until: null });

    const z = new Y.Doc();
    importBook(exportBook(y), z);
    expect(told(z)).toEqual(told(y));
    expect(told(z).voiceNotes).toHaveLength(1);
    expect(told(z).injuries).toHaveLength(1);
    expect(told(z).objects).toHaveLength(1);
    expect(told(z).gone).toHaveLength(1);

    // History restoreDoc carries all new meta.houseEditor fields forward
    const c = await loadClosure();
    const snap = saveNamed(c, y, 'before marks change');
    const restored = restoreDoc(c, y, snap.id) as { meta: { houseEditor?: Record<string, unknown> } };
    expect(restored.meta.houseEditor).toMatchObject({
      voiceNotes: [{ id: 'vn1', name: 'Agnes' }],
      injuries: [{ id: 'inj1', part: 'hand' }],
      objects: [{ id: 'obj1', name: 'knife' }],
      gone: [{ id: 'g1', name: 'Tomas' }],
    });

    // Removing all marks leaves the book byte-for-byte identical to before
    bringBack(z, dId);
    removeVoiceNote(z, 'vn1');
    removeInjury(z, 'inj1');
    removeObject(z, 'obj1');
    removeGone(z, 'g1');
    expect(JSON.stringify(exportBook(z))).toBe(before);
  });
});
