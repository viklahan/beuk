import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryCache, fingerprintScene } from '../src/houseEditor/cache.ts';
import {
  ALL_CHECKS_OFF,
  type SceneReader,
  type SceneReading,
  mergeRuleAndEngineFlags,
  readBookScenes,
  replayLedger,
} from '../src/houseEditor/engine.ts';
import { pick } from '../src/houseEditor/rules.ts';
import type { CovenantCharacter, Flag, SectionInput } from '../src/houseEditor/store.ts';

const CHARS: CovenantCharacter[] = [
  { id: 'c_mara', name: 'Mara', aliases: ['Mara Voss'] },
  { id: 'c_tomas', name: 'Tomas', aliases: [] },
  { id: 'c_agnes', name: 'Agnes', aliases: [] },
];

describe('Part 2: Scene fingerprinting, deterministic replay, silence guards, and per-check switches', () => {
  it('changes scene fingerprint on edit and NOT on moving the scene', async () => {
    const text = 'Tomas handed the knife to Agnes by the gate.';
    const fpA = await fingerprintScene(text, CHARS, 'rev-1');
    const fpMoved = await fingerprintScene(text, CHARS, 'rev-1');
    const fpEdited = await fingerprintScene('Tomas kept the knife beside the gate.', CHARS, 'rev-1');

    assert.equal(fpA, fpMoved, 'identical scene moved elsewhere keeps the exact fingerprint');
    assert.notEqual(fpA, fpEdited, 'editing the scene produces a new fingerprint');
  });

  it('replays from Chapter 1 so an edit in Chapter 1 immediately clears a flag in Chapter 9', async () => {
    const makeSections = (ch1Text: string): SectionInput[] => [
      { id: 'ch1', title: 'Chapter 1', content: ch1Text },
      { id: 'ch9', title: 'Chapter 9', content: 'Tomas held the brass knife and cut the rope.' },
    ];

    const fakeReader: SceneReader = {
      revision: 'fake-v1',
      async readScene(sceneText) {
        if (sceneText.includes('handed the brass knife')) {
          return {
            events: [
              {
                s: 0,
                e: sceneText.length,
                change: 'gives',
                when: 'now',
                who: { text: 'Tomas', s: 0, e: 5, person: 'c_tomas' },
                what: { text: 'brass knife', s: 17, e: 28, person: null },
                to: { text: 'Agnes', s: 32, e: 37, person: 'c_agnes' },
                p: 0.95,
              },
            ],
            passages: [{ s: 0, e: sceneText.length, weather: false, p: 0.9, kind: 'action' }],
            speakers: [],
          };
        }
        if (sceneText.includes('held the brass knife')) {
          return {
            events: [
              {
                s: 0,
                e: sceneText.length,
                change: 'has',
                when: 'now',
                who: { text: 'Tomas', s: 0, e: 5, person: 'c_tomas' },
                what: { text: 'brass knife', s: 15, e: 26, person: null },
                to: null,
                p: 0.93,
              },
            ],
            passages: [{ s: 0, e: sceneText.length, weather: false, p: 0.9, kind: 'action' }],
            speakers: [],
          };
        }
        return {
          events: [],
          passages: [{ s: 0, e: sceneText.length, weather: false, p: 0.9, kind: 'action' }],
          speakers: [],
        };
      },
    };

    const cache = createMemoryCache<SceneReading>();
    const sectionsBefore = makeSections('Tomas handed the brass knife to Agnes.');
    const read1 = await readBookScenes({
      bookId: 'book-1',
      sections: sectionsBefore,
      characters: CHARS,
      reader: fakeReader,
      cache,
    });
    const flags1 = replayLedger(read1.scenes, {
      sections: sectionsBefore,
      characters: CHARS,
      modelRevision: 'fake-v1',
      checks: { object: true },
    });
    assert.equal(flags1.length, 1);
    assert.equal(flags1[0].kind, 'object');
    assert.equal(flags1[0].sec, 'ch9');

    // Now edit Chapter 1 so Tomas keeps the knife; Chapter 9 scene is untouched and cached
    const sectionsAfter = makeSections('Tomas oiled the brass knife and kept it.');
    const read2 = await readBookScenes({
      bookId: 'book-1',
      sections: sectionsAfter,
      characters: CHARS,
      reader: fakeReader,
      cache,
    });
    const flags2 = replayLedger(read2.scenes, {
      sections: sectionsAfter,
      characters: CHARS,
      modelRevision: 'fake-v1',
      checks: { object: true },
    });
    assert.equal(flags2.length, 0, 'editing Chapter 1 must clear the Chapter 9 flag on full replay');
  });

  it('stays silent on a flashback, a lie (only said), a healed arm, and an unclear "she"', async () => {
    const sections: SectionInput[] = [
      {
        id: 'ch1',
        title: 'Chapter 1',
        content: [
          '"I broke my wrist last week," Mara lied.',
          '***',
          'Mara broke her left arm on the stairs.',
          '***',
          'Two months passed and her arm healed cleanly. Mara lifted the crate with both hands.',
          '***',
          'Years earlier, Mara remembered sitting in the hall. She sat down again.',
          '***',
          'She sat down. She sat down again.',
        ].join('\n\n'),
      },
    ];

    const fakeReader: SceneReader = {
      revision: 'fake-v1',
      async readScene(sceneText) {
        if (sceneText.includes('lied')) {
          return {
            events: [
              {
                s: 0,
                e: sceneText.length,
                change: 'hurt',
                when: 'only said',
                who: { text: 'Mara', s: 30, e: 34, person: 'c_mara' },
                what: { text: 'wrist', s: 12, e: 17, person: null },
                to: null,
                p: 0.9,
              },
            ],
            passages: [{ s: 0, e: sceneText.length, weather: false, p: 0.9, kind: 'dialogue' }],
            speakers: [],
          };
        }
        if (sceneText.includes('broke her left arm')) {
          return {
            events: [
              {
                s: 0,
                e: sceneText.length,
                change: 'hurt',
                when: 'now',
                who: { text: 'Mara', s: 0, e: 4, person: 'c_mara' },
                what: { text: 'left arm', s: 15, e: 23, person: null },
                to: null,
                p: 0.95,
              },
            ],
            passages: [{ s: 0, e: sceneText.length, weather: false, p: 0.9, kind: 'action' }],
            speakers: [],
          };
        }
        if (sceneText.includes('healed cleanly')) {
          return {
            events: [
              {
                s: 0,
                e: 42,
                change: 'healed',
                when: 'now',
                who: { text: 'Mara', s: 44, e: 48, person: 'c_mara' },
                what: { text: 'arm', s: 26, e: 29, person: null },
                to: null,
                p: 0.92,
              },
              {
                s: 44,
                e: sceneText.length,
                change: 'has',
                when: 'now',
                who: { text: 'Mara', s: 44, e: 48, person: 'c_mara' },
                what: { text: 'crate', s: 60, e: 65, person: null },
                to: null,
                p: 0.9,
              },
            ],
            passages: [{ s: 0, e: sceneText.length, weather: false, p: 0.9, kind: 'action' }],
            speakers: [],
          };
        }
        if (sceneText.includes('Years earlier')) {
          // Mostly backstory scene -> skipped
          return {
            events: [
              {
                s: 0,
                e: 45,
                change: 'sits',
                when: 'now',
                who: { text: 'Mara', s: 15, e: 19, person: 'c_mara' },
                what: null,
                to: null,
                p: 0.9,
              },
              {
                s: 46,
                e: sceneText.length,
                change: 'sits',
                when: 'now',
                who: { text: 'Mara', s: 46, e: 49, person: 'c_mara' },
                what: null,
                to: null,
                p: 0.9,
              },
            ],
            passages: [{ s: 0, e: sceneText.length, weather: false, p: 0.95, kind: 'backstory' }],
            speakers: [],
          };
        }
        // Unclear "She" (person: null)
        return {
          events: [
            { s: 0, e: 12, change: 'sits', when: 'now', who: { text: 'She', s: 0, e: 3, person: null }, what: null, to: null, p: 0.9 },
            { s: 13, e: sceneText.length, change: 'sits', when: 'now', who: { text: 'She', s: 13, e: 16, person: null }, what: null, to: null, p: 0.9 },
          ],
          passages: [{ s: 0, e: sceneText.length, weather: false, p: 0.9, kind: 'action' }],
          speakers: [],
        };
      },
    };

    const cache = createMemoryCache<SceneReading>();
    const readRes = await readBookScenes({
      bookId: 'book-guards',
      sections,
      characters: CHARS,
      reader: fakeReader,
      cache,
    });
    const flags = replayLedger(readRes.scenes, {
      sections,
      characters: CHARS,
      modelRevision: 'fake-v1',
      checks: { object: true, injury: true, position: true, pacing: true, opening: true },
    });
    assert.equal(flags.length, 0, 'flashback, lie, healed arm, and unclear "she" must all stay silent');
  });

  it('produces nothing when every check switch is OFF, and ranks second-opinion flags first within their kind', async () => {
    const chaseProse = Array.from({ length: 420 }, (_, i) => `thoughtword${i}`).join(' ');
    const sections: SectionInput[] = [
      {
        id: 'ch1',
        title: 'Chapter 1',
        sceneCards: [{ at: 0, tags: ['chase'] }],
        content: `Tomas sat down by the door. Tomas sat down again. ${chaseProse}`,
      },
    ];

    const fakeReader: SceneReader = {
      revision: 'fake-v1',
      async readScene(sceneText) {
        return {
          events: [
            { s: 0, e: 27, change: 'sits', when: 'now', who: { text: 'Tomas', s: 0, e: 5, person: 'c_tomas' }, what: null, to: null, p: 0.95 },
            { s: 28, e: 49, change: 'sits', when: 'now', who: { text: 'Tomas', s: 28, e: 33, person: 'c_tomas' }, what: null, to: null, p: 0.95 },
          ],
          passages: [{ s: 50, e: sceneText.length, weather: false, p: 0.9, kind: 'thought' }],
          speakers: [],
        };
      },
    };

    const cache = createMemoryCache<SceneReading>();
    const readRes = await readBookScenes({
      bookId: 'book-switches',
      sections,
      characters: CHARS,
      reader: fakeReader,
      cache,
    });

    // All switches OFF -> zero flags
    const offFlags = replayLedger(readRes.scenes, {
      sections,
      characters: CHARS,
      modelRevision: 'fake-v1',
      checks: ALL_CHECKS_OFF,
    });
    assert.equal(offFlags.length, 0);

    // Turn on position + pacing -> both fire
    const onFlags = replayLedger(readRes.scenes, {
      sections,
      characters: CHARS,
      modelRevision: 'fake-v1',
      checks: { position: true, pacing: true },
    });
    assert.ok(onFlags.some((f) => f.kind === 'position'));
    assert.ok(onFlags.some((f) => f.kind === 'pacing'));

    // Second-opinion ranking: dual-confirmed flag sorts ahead of single-source flag of same kind
    const ruleFlags: Flag[] = [
      {
        id: 'r1', kind: 'object', key: 'k1', sec: 'ch1', secTitle: 'Ch 1', s: 10, e: 40,
        quote: 'First object flag.', title: 'A', detail: 'A', basis: { rule: 'object/1' },
      },
      {
        id: 'r2', kind: 'object', key: 'k2', sec: 'ch1', secTitle: 'Ch 1', s: 100, e: 140,
        quote: 'Second object flag.', title: 'B', detail: 'B', basis: { rule: 'object/1' },
      },
    ];
    const engFlags: Flag[] = [
      {
        id: 'e2', kind: 'object', key: 'k2', sec: 'ch1', secTitle: 'Ch 1', s: 102, e: 140,
        quote: 'Second object flag.', title: 'B', detail: 'B', basis: { rule: 'object/2', modelRevision: 'rev-1' },
      },
    ];
    const merged = mergeRuleAndEngineFlags(ruleFlags, engFlags);
    const picked = pick(merged);
    assert.equal(picked[0].id, 'r2', 'second-opinion flag must rank first within its kind');
    assert.equal(picked[0].secondOpinion, true);
  });
});
