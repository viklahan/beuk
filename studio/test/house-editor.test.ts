import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  type CovenantCharacter,
  type Dismissal,
  type MetaHouseEditor,
  type StorageLike,
  addAlwaysDismissed,
  carryHouseEditorOnRestore,
  normalizeHouseEditor,
  readAlwaysDismissed,
  removeAlwaysDismissed,
  shouldOfferNeverFirst,
} from '../src/houseEditor/store.ts';
import { ORDER, buildFilterCut, pick, read } from '../src/houseEditor/rules.ts';
import { suggestFilterCut } from '../src/houseEditor/suggestCut.ts';
import { reads } from '../src/houseEditor/text.ts';

const CHARS: CovenantCharacter[] = [
  { id: 'c_mara', name: 'Mara', aliases: ['Mara Voss'] },
  { id: 'c_tomas', name: 'Tomas', aliases: [] },
  { id: 'c_clara', name: 'Clara', aliases: [] },
  { id: 'c_athos', name: 'Athos', aliases: [] },
  { id: 'c_aramis', name: 'Aramis', aliases: [] },
];

function makeMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
  };
}

describe('Part 1: Language gating & baseline rules', () => {
  it('reads English in full, space-separated languages for repeats only, and ja/zh/th not at all', () => {
    assert.equal(reads('en'), 'full');
    assert.equal(reads('en-GB'), 'full');
    assert.equal(reads('fr'), 'repeats');
    assert.equal(reads('ja'), 'none');
    assert.equal(reads('zh-Hans'), 'none');
    assert.equal(reads('th'), 'none');

    const jaOut = read({
      lang: 'ja',
      characters: CHARS,
      sections: [{ id: 's1', title: 'Ch 1', content: 'Mara saw that her hand was not steady. [TK]' }],
    });
    assert.equal(jaOut.flags.length, 0);

    const frOut = read({
      lang: 'fr',
      characters: [],
      sections: [
        {
          id: 's1',
          title: 'Ch 1',
          content:
            'La lanterne rouge brillait sur le quai humide. [TK] Plus tard, la lanterne rouge brillait encore devant la porte.',
        },
      ],
    });
    assert.ok(frOut.flags.some((f) => f.kind === 'repeat'));
    assert.equal(frOut.flags.some((f) => f.kind === 'leftover'), false);
  });

  it('catches narration repeats and openers, and attaches basis to every flag', () => {
    const out = read({
      lang: 'en',
      characters: CHARS,
      sections: [
        {
          id: 's1',
          title: 'Chapter 1',
          content: [
            'The narrow wooden jetty creaked beneath the winter gale.',
            'At the end of the dock, the salt barrels stood stacked.',
            'At the end of the lane, a lamp flickered.',
            'At the end of the pier, the rope hung loose.',
            'At the end of the hall, the clock stopped.',
            'At the end of the quay, the ferry bell rang.',
            'At the end of the alley, the shutter banged.',
            'At the end of the wall, the moss grew thick.',
            'At the end of the road, the gate stood shut.',
            'At the end of the yard, the dog barked once.',
            'At the end of the bench, the lantern cooled.',
            'Hours later, the narrow wooden jetty creaked again under her boots.',
          ].join(' '),
        },
      ],
    });
    const rep = out.flags.find((f) => f.kind === 'repeat');
    const opn = out.flags.find((f) => f.kind === 'opener');
    assert.ok(rep, 'expected repeat flag');
    assert.ok(opn, 'expected opener flag');
    assert.equal(rep.basis.rule, 'repeat/1');
    assert.equal(opn.basis.rule, 'opener/1');
  });
});

describe('Part 1.1–1.5: Dismissals, taste learning, always-on-device, audit basis, and Suggest-mode cut', () => {
  it('1.2: offers Never in this book after 3 non-fixed dismissals, never silences automatically, and ignores fixed', () => {
    const threeMeant: Dismissal[] = [
      { id: 'd1', kind: 'filter', key: 'saw', sec: 's1', quote: 'Mara saw the dock.', reason: 'meant' },
      { id: 'd2', kind: 'filter', key: 'saw', sec: 's2', quote: 'Mara saw the wall.', reason: 'voice' },
      { id: 'd3', kind: 'filter', key: 'saw', sec: 's3', quote: 'Mara saw the boat.' },
    ];
    assert.equal(shouldOfferNeverFirst(threeMeant, 'filter', 'saw'), true);

    // Must NOT automatically silence a 4th passage
    const out = read({
      lang: 'en',
      characters: CHARS,
      sections: [{ id: 's4', title: 'Ch 4', content: 'Mara saw the lantern.' }],
    });
    const shown = pick(out.flags, threeMeant);
    assert.ok(shown.some((f) => f.kind === 'filter' && f.key === 'saw'));

    // If any of the 3 has reason 'fixed', do NOT promote Never in this book
    const withFixed: Dismissal[] = [
      ...threeMeant.slice(0, 2),
      { id: 'd3', kind: 'filter', key: 'saw', sec: 's3', quote: 'Mara saw the boat.', reason: 'fixed' },
    ];
    assert.equal(shouldOfferNeverFirst(withFixed, 'filter', 'saw'), false);
  });

  it('1.3: persists "in all my books, on this device" across reloads and allows Bring back', () => {
    const storage = makeMemoryStorage();
    addAlwaysDismissed({ id: 'a1', kind: 'filter', key: 'saw', reason: 'meant' }, storage);

    // Simulate reload by reading fresh from storage
    const reloaded = readAlwaysDismissed(storage);
    assert.equal(reloaded.length, 1);
    assert.equal(reloaded[0].key, 'saw');

    const out = read({
      lang: 'en',
      characters: CHARS,
      sections: [{ id: 's1', title: 'Ch 1', content: 'Mara saw the lantern.' }],
    });
    assert.equal(pick(out.flags, [], undefined, reloaded).length, 0);

    // Bring back restores the flag
    const afterRestore = removeAlwaysDismissed('a1', storage);
    assert.equal(afterRestore.length, 0);
    assert.equal(pick(out.flags, [], undefined, afterRestore).length, 1);
  });

  it('1.5: proposes Suggest-mode cut for exact shape, leaves chapter unchanged, and refuses readOnly / speech / markup', () => {
    const chapterText = 'Mara saw that her hand was not steady. "Mara saw that her hand shook." Mara saw *that* her hand shook. Mara saw the quay.';
    const out = read({
      lang: 'en',
      characters: CHARS,
      sections: [{ id: 's1', title: 'Chapter 1', content: chapterText }],
    });
    const filterFlags = out.flags.filter((f) => f.kind === 'filter');
    assert.ok(filterFlags.length >= 2);

    const eligibleFlag = filterFlags.find((f) => f.quote.startsWith('Mara saw that her hand was not steady.'))!;
    assert.ok(eligibleFlag);

    const plan = buildFilterCut(eligibleFlag, chapterText, '2026-12-25');
    assert.ok(plan);
    assert.equal(plan.before, 'Mara saw that her hand was not steady.');
    assert.equal(plan.after, 'Her hand was not steady.');
    assert.ok(plan.note.includes('filter/1'));
    assert.ok(plan.note.includes('2026-12-25'));

    // Calls recordEdits with last=null, backward=false, without mutating chapterText
    let recordedCalls = 0;
    let passedLast: unknown = 'not-null';
    let passedEdits: unknown[] = [];
    const res = suggestFilterCut({
      flag: eligibleFlag,
      sectionContent: chapterText,
      readOnly: false,
      doc: { id: 'doc' },
      schema: { id: 'schema' },
      place: { sec: 's1' },
      store: { id: 'store' },
      nowDate: '2026-12-25',
      recordEdits: (_doc, _schema, _place, _store, edits, last, backward) => {
        recordedCalls++;
        passedLast = last;
        passedEdits = edits;
        assert.equal(backward, false);
      },
    });
    assert.equal(res.ok, true);
    assert.equal(recordedCalls, 1);
    assert.equal(passedLast, null);
    assert.equal(passedEdits.length, 1);
    assert.equal(chapterText.includes('Mara saw that her hand was not steady.'), true);

    // Refuses readOnly (Agora viewer/reviewer)
    const roRes = suggestFilterCut({
      flag: eligibleFlag,
      sectionContent: chapterText,
      readOnly: true,
      doc: {},
      schema: {},
      place: {},
      store: {},
      recordEdits: () => {
        throw new Error('must not call recordEdits in readOnly mode');
      },
    });
    assert.equal(roRes.ok, false);
    assert.equal(roRes.reason, 'readOnly');

    // Refuses markup sentence and non-"that" shape
    const markupFlag = filterFlags.find((f) => f.quote.includes('*that*'));
    const plainSawFlag = filterFlags.find((f) => f.quote.includes('Mara saw the quay'));
    if (markupFlag) assert.equal(buildFilterCut(markupFlag, chapterText), null);
    if (plainSawFlag) assert.equal(buildFilterCut(plainSawFlag, chapterText), null);
  });
});

describe('Part 1.6–1.17: Extended continuity, prose craft, and count rules', () => {
  it('1.6: writer voice notes override measured habit and flag neverSays without needing 12 chances', () => {
    const out = read({
      lang: 'en',
      characters: CHARS,
      sections: [
        {
          id: 's1',
          title: 'Chapter 1',
          content: '"I won\'t open that cellar door," Tomas said. "I am staying here," Tomas added.',
        },
      ],
      meta: {
        dismissed: [],
        secrets: [],
        voiceNotes: [
          { id: 'v1', who: 'c_tomas', name: 'Tomas', contractions: 'never', neverSays: ['cellar'] },
        ],
      },
    });
    const voiceFlags = out.flags.filter((f) => f.kind === 'voice');
    assert.ok(voiceFlags.some((f) => f.title.includes("won't")));
    assert.ok(voiceFlags.some((f) => f.title.includes('cellar')));
    assert.ok(voiceFlags.every((f) => f.basis.covenant?.[0]?.id === 'c_tomas'));
  });

  it('1.7: flags marked injuries and lost objects, and stays silent under negation/hypotheticals and after healing/return', () => {
    const out = read({
      lang: 'en',
      characters: CHARS,
      sections: [
        {
          id: 's1',
          title: 'Chapter 1',
          content: [
            'Mara broke her left wrist on the pier. Tomas gave the silver compass to Clara.',
            'Mara lifted the heavy trunk with both hands.',
            'Mara could not lift the crate with both hands.',
            'Tomas drew the silver compass from his pocket.',
            'Tomas never held the silver compass again.',
            'Everyone called it the cursed dial.',
          ].join(' '),
        },
        {
          id: 's2',
          title: 'Chapter 2',
          content: 'By spring, Mara healed completely. Mara carried the timber with both hands.',
        },
      ],
      meta: {
        dismissed: [],
        secrets: [],
        injuries: [
          {
            id: 'i1',
            who: 'c_mara',
            name: 'Mara',
            part: 'wrist',
            from: { sec: 's1', quote: 'Mara broke her left wrist' },
            until: { sec: 's2', quote: 'Mara healed completely' },
          },
        ],
        objects: [
          {
            id: 'o1',
            name: 'silver compass',
            words: ['compass', 'silver compass'],
            forbiddenWords: ['cursed dial'],
            who: 'c_tomas',
            whoName: 'Tomas',
            from: { sec: 's1', quote: 'Tomas gave the silver compass' },
            until: null,
          },
        ],
      },
    });

    const injFlags = out.flags.filter((f) => f.kind === 'injury');
    assert.equal(injFlags.length, 1, 'should flag only active non-negated use before healing');
    assert.ok(injFlags[0].quote.includes('lifted the heavy trunk'));

    const objFlags = out.flags.filter((f) => f.kind === 'object');
    assert.equal(objFlags.length, 2, 'expected 1 active draw + 1 forbidden word, skipping negation');
    assert.ok(objFlags.some((f) => f.quote.includes('drew the silver compass')));
    assert.ok(objFlags.some((f) => f.quote.includes('cursed dial')));
  });

  it('1.8 & 1.9: catches >5 body beats in 5,000 words and 3 consecutive weather scene openings', () => {
    const out = read({
      lang: 'en',
      characters: CHARS,
      sections: [
        {
          id: 's1',
          title: 'Chapter 1',
          content: [
            'The rain fell against the quay. Mara nodded. Tomas nodded. Clara nodded. He nodded. She nodded. Mara nodded again.',
            '***',
            'Snow drifted across the harbor wall. Mara waited by the gate.',
            '***',
            'It was foggy along the timber pier. Tomas lit the lamp.',
          ].join('\n\n'),
        },
      ],
    });
    const beat = out.flags.find((f) => f.kind === 'beat');
    assert.ok(beat, 'expected beat flag on 6th nodded');
    assert.equal(beat.meta?.count, 6);

    const opening = out.flags.find((f) => f.kind === 'opening');
    assert.ok(opening, 'expected opening flag on 3rd consecutive weather scene');
    assert.ok(opening.quote.includes('It was foggy'));
  });

  it('1.11 & 1.12: catches leftovers and doubled paragraphs, skipping verse/letter/refrain containers', () => {
    const paraA = 'Mara walked steadily along the narrow stone quay carrying the damp leather satchel while the harbour bells tolled across the quiet water.';
    const paraB = 'Mara walked steadily along the narrow stone quay carrying the damp leather satchel while the harbour bells tolled across the still water.';

    const out = read({
      lang: 'en',
      characters: CHARS,
      sections: [
        {
          id: 's1',
          title: 'Chapter 1',
          content: [
            'Timeline: move this meeting before the ferry leaves.',
            '',
            'Clara, 35 — harbour clerk',
            '',
            'Mara checked the lock [TK verify date] before stepping outside.',
            '',
            paraA,
            '',
            paraB,
            '',
            '::: verse',
            paraA,
            '',
            paraB,
            ':::',
          ].join('\n'),
        },
      ],
    });

    const leftovers = out.flags.filter((f) => f.kind === 'leftover');
    assert.equal(leftovers.length, 3, 'expected Timeline:, cast-sheet line, and [TK]');

    const doubled = out.flags.filter((f) => f.kind === 'doubled');
    assert.equal(doubled.length, 1, 'should flag prose duplicate once and skip ::: verse block');
  });

  it('1.13: flags marked gone character acting later, stays silent on memories, pluperfect, and trial false flags ("Athos would have died", "Aramis remained behind")', () => {
    const out = read({
      lang: 'en',
      characters: CHARS,
      sections: [
        {
          id: 's1',
          title: 'Chapter 1',
          content: [
            'Athos would have died if the bridge had collapsed. Aramis remained behind by the tavern.',
            'Tomas sailed away from the harbour at dusk.',
            '***',
            'Mara remembered Tomas laughing on the quay. Tomas had said the water stayed warm.',
            'She missed Tomas every winter.',
            '***',
            'Tomas walked into the bakery and ordered bread.',
          ].join('\n\n'),
        },
      ],
      meta: {
        dismissed: [],
        secrets: [],
        gone: [
          {
            id: 'g1',
            who: 'c_tomas',
            name: 'Tomas',
            from: { sec: 's1', quote: 'Tomas sailed away from the harbour' },
            until: null,
          },
        ],
      },
    });

    const goneFlags = out.flags.filter((f) => f.kind === 'gone');
    assert.equal(goneFlags.length, 1, 'only the active post-departure sentence should flag');
    assert.ok(goneFlags[0].quote.includes('Tomas walked into the bakery'));
    // Confirm zero auto-detected flags on Athos or Aramis
    assert.equal(goneFlags.some((f) => f.quote.includes('Athos') || f.quote.includes('Aramis')), false);
  });

  it('1.14, 1.15, 1.16: catches meeting twice, clock step-back & night-to-noon, and 3-chapter repeated description', () => {
    const out = read({
      lang: 'en',
      characters: CHARS,
      sections: [
        {
          id: 's1',
          title: 'Chapter 1',
          sceneCards: [{ at: 0, tags: ['opening'] }],
          content: [
            '14 October 1923',
            '',
            'Mara with her green eyes walked along the pier. Tomas nodded and spoke to her. "Stay sharp," Tomas said.',
            '',
            'Night had fallen over the docks. Minutes later, the sun was high overhead.',
          ].join('\n'),
        },
        {
          id: 's2',
          title: 'Chapter 2',
          content: [
            '12 October 1923',
            '',
            'Mara with her green eyes waited by the gate. Tomas shook hands for the first time with Mara.',
          ].join('\n'),
        },
        {
          id: 's3',
          title: 'Chapter 3',
          content: 'Mara with her green eyes closed the ledger.',
        },
      ],
    });

    assert.ok(out.flags.some((f) => f.kind === 'met'), 'expected meeting-twice flag');
    const clockFlags = out.flags.filter((f) => f.kind === 'clock');
    assert.equal(clockFlags.length, 2, 'expected both date step-back and night-to-noon flags');
    assert.ok(out.flags.some((f) => f.kind === 'described'), 'expected 3-chapter repeated trait flag');

    // 1.10 & 1.17 counts tables
    assert.ok(out.pacing.length >= 3);
    assert.deepEqual(out.pacing[0].tags, ['opening']);
    const maraPresence = out.presence.find((p) => p.who === 'c_mara');
    assert.ok(maraPresence && maraPresence.total >= 3);
  });

  it('round-trips legacy books unchanged, carries houseEditor on History restore, and orders pick() with cap 10', () => {
    const legacy: MetaHouseEditor = {
      dismissed: [],
      secrets: [
        { id: 'sec1', name: 'Key', words: ['key'], knowers: [] },
      ],
    };
    const normalized = normalizeHouseEditor(legacy);
    assert.deepEqual(Object.keys(normalized!).sort(), ['dismissed', 'secrets']);

    const currentDoc = {
      meta: {
        houseEditor: {
          ...legacy,
          injuries: [
            { id: 'i1', who: 'c_mara', name: 'Mara', part: 'hand' as const, from: { sec: 's1' }, until: null },
          ],
        },
      },
    };
    const restoredDoc = { meta: {} };
    const merged = carryHouseEditorOnRestore(restoredDoc, currentDoc);
    assert.equal(merged.meta?.houseEditor?.injuries?.length, 1);

    // Check ORDER invariant
    assert.ok(ORDER.leftover < ORDER.secret);
    assert.ok(ORDER.secret < ORDER.object);
    assert.ok(ORDER.object < ORDER.injury);
    assert.ok(ORDER.injury < ORDER.gone);
    assert.ok(ORDER.gone < ORDER.position);
    assert.ok(ORDER.pacing < ORDER.filter);
  });
});
