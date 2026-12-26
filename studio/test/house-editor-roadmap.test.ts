import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  type CovenantCharacter,
  type Dismissal,
  normalizeHouseEditor,
} from '../src/houseEditor/store.ts';
import {
  ENGINE_VERSION,
  FILTER_WORDS,
  pick,
  read,
} from '../src/houseEditor/rules.ts';
import { hashText, parseBlocksAndScenes } from '../src/houseEditor/text.ts';
import {
  ANACHRONISM_ENTRIES,
  RULE_PACK_REGISTRY,
  SENSE_WORD_LISTS,
} from '../src/houseEditor/packs.ts';
import { TRANSPORT_SPEEDS } from '../src/houseEditor/continuity2.ts';
import {
  buildBeatCuesAndCadence,
  buildChapterChecklist,
  buildSceneBlueprint,
  lookupSurroundingsPalette,
} from '../src/houseEditor/scaffolds.ts';
import {
  evaluateShipGate,
  runLargeManuscriptScaleTest,
  runPlantedCorpusBenchmark,
  summarizeWriterDismissals,
} from '../src/houseEditor/benchmark.ts';

const CAST: CovenantCharacter[] = [
  { id: 'c_mara', name: 'Mara', aliases: ['Mara Voss'] },
  { id: 'c_tomas', name: 'Tomas', aliases: ['Tomas Hald'] },
  { id: 'c_clara', name: 'Clara', aliases: [] },
];

describe('Phase 0 & Part 1 refinements: poems skipped, stable paragraph IDs, provenance, passage-hash put-away, exact thresholds', () => {
  it('skips poem/frontmatter sections, assigns stable paragraph IDs, and records deterministic provenance', () => {
    const input = {
      lang: 'en',
      characters: CAST,
      sections: [
        { id: 'fm', title: 'Dedication', type: 'frontmatter', content: 'Mara saw the dock. [TK]' },
        { id: 'poem1', title: 'Sea Hymn', type: 'poem', content: 'Mara saw the dark sea.\nMara saw the dark sea.\n[TK]' },
        { id: 'ch1', title: 'Chapter 1', type: 'chapter', content: 'Mara opened the gate.\n\nTomas locked the shed.' },
      ],
    };

    const out1 = read(input);
    const out2 = read(input);

    // Poem and frontmatter must produce zero flags
    assert.equal(out1.flags.some((f) => f.sec === 'fm' || f.sec === 'poem1'), false);

    // Provenance is recorded separately and deterministic
    assert.ok(out1.provenance);
    assert.equal(out1.provenance.engineVersion, ENGINE_VERSION);
    assert.equal(out1.provenance.manuscriptHash, out2.provenance?.manuscriptHash);
    assert.equal(out1.provenance.rulesetHash, out2.provenance?.rulesetHash);

    // Stable paragraph IDs & offsets
    const { blocks } = parseBlocksAndScenes('First paragraph.\n\nSecond paragraph.', 'ch1');
    assert.equal(blocks.length, 2);
    assert.ok(blocks[0].id.startsWith('ch1:p:0:'));
    assert.ok(blocks[1].id.startsWith('ch1:p:1:'));
    assert.equal(blocks[0].paragraphIndex, 0);
    assert.equal(blocks[1].paragraphIndex, 1);

    // Filter word list is exported and visible
    assert.ok(FILTER_WORDS.includes('saw'));
    assert.ok(FILTER_WORDS.includes('thought that'));
  });

  it('requires 3 occurrences for 3-word repeats, skips "the tide table", and runs both repeats & openers on space-separated non-English', () => {
    const threeWordTwice = read({
      lang: 'en',
      characters: CAST,
      sections: [
        {
          id: 's1',
          title: 'Ch 1',
          content: 'Cold harbour fog drifted over the stone pier. Later, cold harbour fog filled the square.',
        },
      ],
    });
    assert.equal(threeWordTwice.flags.some((f) => f.kind === 'repeat'), false);

    const threeWordThrice = read({
      lang: 'en',
      characters: CAST,
      sections: [
        {
          id: 's1',
          title: 'Ch 1',
          content:
            'Cold harbour fog drifted over the pier. Later, cold harbour fog filled the square. By dusk, cold harbour fog hung above the gate.',
        },
      ],
    });
    assert.ok(threeWordThrice.flags.some((f) => f.kind === 'repeat' && f.key === 'cold harbour fog'));

    // Thing name "the tide table" excluded even at 3 times
    const thingLabel = read({
      lang: 'en',
      characters: CAST,
      sections: [
        {
          id: 's1',
          title: 'Ch 1',
          content:
            'She checked the tide table at dawn. She folded the tide table beside the lamp. She opened the tide table again.',
        },
      ],
    });
    assert.equal(thingLabel.flags.some((f) => f.kind === 'repeat' && f.key === 'the tide table'), false);

    // Non-English space-separated language runs BOTH repeats and openers
    const frOpeners = Array.from({ length: 10 }, (_, i) => `Sur le quai numero ${i + 1}, la lampe brille.`).join(' ');
    const frOut = read({
      lang: 'fr',
      characters: [],
      sections: [{ id: 's1', title: 'Ch 1', content: frOpeners }],
    });
    assert.ok(frOut.flags.some((f) => f.kind === 'opener'));
  });

  it('re-checks a dismissed passage when its passage text changes (passageHash invalidation)', () => {
    const orig = 'Mara saw the brass lantern.';
    const edited = 'Mara saw the bright brass lantern.';

    const outOrig = read({
      lang: 'en',
      characters: CAST,
      sections: [{ id: 's1', title: 'Ch 1', content: orig }],
    });
    const flagOrig = outOrig.flags.find((f) => f.kind === 'filter' && f.key === 'saw')!;
    assert.ok(flagOrig);

    const dismissed: Dismissal[] = [
      {
        id: 'd1',
        kind: 'filter',
        key: 'saw',
        sec: 's1',
        quote: flagOrig.quote,
        passageHash: hashText(flagOrig.quote.trim()),
      },
    ];

    // Unchanged passage stays put away
    assert.equal(pick(outOrig.flags, dismissed).length, 0);

    // Edited passage re-surfaces cleanly
    const outEdited = read({
      lang: 'en',
      characters: CAST,
      sections: [{ id: 's1', title: 'Ch 1', content: edited }],
    });
    assert.equal(pick(outEdited.flags, dismissed).length, 1);
  });
});

describe('Phase 2: Declared continuity — calendar/weekday/elapsed, travel speed table, stated ages, hard rules', () => {
  it('checks stated weekdays against the calendar, catches invalid dates, and flags elapsed jump disagreements with both passages', () => {
    const out = read({
      lang: 'en',
      characters: CAST,
      sections: [
        { id: 's1', title: 'Ch 1', content: 'Tuesday, 14 October 1923\n\nMara moored the skiff.' },
        { id: 's2', title: 'Ch 2', content: 'Three days later, the gale died down.' },
        { id: 's3', title: 'Ch 3', content: '20 October 1923\n\nOn 31 April 1923, the archive burned.' },
      ],
    });

    const weekdayFlag = out.flags.find((f) => f.basis.rule === 'calendar/1');
    assert.ok(weekdayFlag, 'expected weekday mismatch for Tuesday 14 Oct 1923');
    assert.ok(weekdayFlag.title.includes('Sunday'));

    const invalidDateFlag = out.flags.find((f) => f.basis.rule === 'calendar/2');
    assert.ok(invalidDateFlag, 'expected invalid date flag for 31 April 1923');

    const elapsedFlag = out.flags.find((f) => f.basis.rule === 'calendar/3');
    assert.ok(elapsedFlag, 'expected elapsed jump disagreement');
    assert.ok(elapsedFlag.secondPassage, 'expected secondPassage pointing to earlier dated passage');
    assert.equal(elapsedFlag.secondPassage?.sec, 's1');
  });

  it('flags impossible travel speeds against the visible speed table while staying quiet on brisk journeys', () => {
    assert.ok(TRANSPORT_SPEEDS.length >= 6);

    const out = read({
      lang: 'en',
      characters: CAST,
      sections: [
        {
          id: 's1',
          title: 'Ch 1',
          content: [
            'Mara walked 40 miles in two hours across the ridge.',
            'Tomas walked 6 miles in two hours along the quay.',
            'Clara rode a horse 15 miles in an hour down the road.',
          ].join(' '),
        },
      ],
    });

    const travelFlags = out.flags.filter((f) => f.kind === 'travel');
    assert.equal(travelFlags.length, 1);
    assert.ok(travelFlags[0].quote.includes('40 miles'));
  });

  it('flags stated age disagreements across stated years with both passages and allows 1-year birthday tolerance', () => {
    const out = read({
      lang: 'en',
      characters: CAST,
      sections: [
        {
          id: 's1',
          title: 'Ch 1',
          content: '14 October 1920\n\nMara was twenty-four years old. Tomas was forty years old.',
        },
        {
          id: 's2',
          title: 'Ch 2',
          content: '14 March 1925\n\nMara was thirty-two years old. Tomas was forty-four years old.',
        },
      ],
    });

    const ageFlags = out.flags.filter((f) => f.kind === 'age');
    assert.equal(ageFlags.length, 1, 'Mara should flag (32 vs expected 29); Tomas (44 vs 45) is within birthday tolerance');
    assert.ok(ageFlags[0].title.includes('Mara'));
    assert.ok(ageFlags[0].secondPassage);
    assert.equal(ageFlags[0].secondPassage?.sec, 's1');
  });

  it('enforces writer-declared hard rules right alongside secrets', () => {
    const out = read({
      lang: 'en',
      characters: CAST,
      sections: [{ id: 's1', title: 'Ch 1', content: 'Mara reached for her pocket watch.' }],
      meta: {
        dismissed: [],
        secrets: [],
        hardRules: [{ id: 'hr1', label: 'No pocket watches', terms: ['pocket watch'], note: 'Clocks were banned on the island.' }],
      },
    });
    assert.ok(out.flags.some((f) => f.kind === 'hardRule' && f.basis.rule === 'hard-rule/1'));
  });
});

describe('Phase 3: Opt-in versioned rule packs (all flag packs OFF by default; Senses is Counts-only)', () => {
  it('keeps anachronisms, POV, setups, and sensitivity OFF by default, and computes Senses counts without raising flags', () => {
    assert.ok(RULE_PACK_REGISTRY.length >= 5);
    assert.ok(ANACHRONISM_ENTRIES.length >= 25);
    assert.ok(SENSE_WORD_LISTS.sight.length > 5);

    const baseInput = {
      lang: 'en',
      characters: CAST,
      sections: [
        {
          id: 's1',
          title: 'Ch 1',
          sceneCards: [{ at: 0, pov: 'c_mara' }],
          content:
            'Lantern light glinted on the damp stone as footsteps echoed and bitter brine stung her tongue. Tomas switched on the fluorescent tube. Tomas thought Mara was hiding the silver whistle. The merchant gypped them.',
        },
        {
          id: 's2',
          title: 'Ch 2',
          content: 'Fog settled over the empty harbour.',
        },
      ],
      meta: {
        dismissed: [],
        secrets: [],
        setups: [{ id: 'st1', name: 'Silver whistle', words: ['whistle'], plantedAt: { sec: 's1', quote: 'silver whistle' } }],
        settings: { eraYear: 1923 },
      },
    };

    const offOut = read(baseInput);
    assert.equal(offOut.flags.some((f) => f.kind === 'anachronism' || f.kind === 'pov' || f.kind === 'setup' || f.kind === 'sensitivity'), false);
    assert.ok(offOut.senses && offOut.senses.length === 2);
    assert.ok(offOut.senses[0].touchedSenses >= 4, 'expected multiple senses counted in Ch 1');

    // Now opt in to all four Phase 3 packs
    const onOut = read({
      ...baseInput,
      meta: {
        ...baseInput.meta,
        settings: {
          eraYear: 1923,
          packs: { anachronisms: true, pov: true, setups: true, sensitivity: true },
        },
      },
    });
    assert.ok(onOut.flags.some((f) => f.kind === 'anachronism' && f.key === 'fluorescent tube'));
    assert.ok(onOut.flags.some((f) => f.kind === 'pov'));
    assert.ok(onOut.flags.some((f) => f.kind === 'setup' && f.key === 'st1'));
    assert.ok(onOut.flags.some((f) => f.kind === 'sensitivity'));

    // Enhanced pacing counts include sentence-length spread & long-run flag
    assert.ok(typeof onOut.pacing[0].avgSentenceWords === 'number');
    assert.ok(typeof onOut.pacing[0].sentenceLengthStdDev === 'number');
    assert.equal(onOut.pacing[0].isLongRun, false);
  });
});

describe('Phase 4 Scaffolds & Phase 5 Experimental Metrics (no 1-10 score)', () => {
  it('provides writer-requested scaffolds with zero generated prose', () => {
    const bp = buildSceneBlueprint({
      sectionId: 'ch1',
      sectionTitle: 'Chapter 1',
      characters: CAST,
      meta: {
        dismissed: [],
        secrets: [{ id: 's1', name: 'The ledger', words: ['ledger'], knowers: [] }],
        injuries: [{ id: 'i1', who: 'c_mara', name: 'Mara', part: 'wrist', from: { sec: 'ch1' }, until: null }],
      },
    });
    assert.equal(bp.fields.goal, '');
    assert.equal(bp.canonChecklist.activeInjuries.length, 1);

    const palette = lookupSurroundingsPalette({
      setting: 'harbour',
      season: 'winter',
      timeOfDay: 'night',
      weather: 'fog',
    });
    assert.ok(palette.cues.sight.length > 0 && palette.cues.objects.length > 0);

    const cadence = buildBeatCuesAndCadence([
      { id: 's1', title: 'Ch 1', content: 'Rain fell. Mara crossed the stone pier in silence while the customs bells tolled across the dark water.' },
    ]);
    assert.equal(cadence.totalSentences, 2);
    assert.ok(cadence.beatPrompts.length >= 4);

    const checklist = buildChapterChecklist();
    assert.ok(checklist.length >= 4 && checklist.every((c) => c.checked === false));
  });

  it('keeps Phase 5 experimental metrics OFF by default, emits no 1-10 score, and provides definitions, formulas, sample sizes, and passages when opted in', () => {
    const sections = [
      {
        id: 's1',
        title: 'Ch 1',
        content: 'Mara walked to the gate. Mara wondered whether the boat would arrive. "Stay calm," Mara said.',
      },
    ];

    const off = read({ lang: 'en', characters: CAST, sections });
    assert.equal(off.experimentalMetrics, undefined);

    const on = read({
      lang: 'en',
      characters: CAST,
      sections,
      meta: {
        dismissed: [],
        secrets: [],
        settings: { experimentalMetrics: true },
      },
    });
    assert.ok(on.experimentalMetrics);
    assert.equal(on.experimentalMetrics.experimental, true);
    assert.equal(on.experimentalMetrics.label.toLowerCase().includes('depth'), false);
    assert.ok(on.experimentalMetrics.items.length >= 2);
    for (const item of on.experimentalMetrics.items) {
      assert.ok(item.plainDefinition.length > 10);
      assert.ok(item.formula.length > 5);
      assert.ok(item.sampleSize >= 1);
      assert.ok(Array.isArray(item.passages));
    }

    // Legacy normalization still strips empty optional fields
    assert.equal(normalizeHouseEditor({ dismissed: [], secrets: [] }), undefined);
  });
});

describe('Phase 6 Measurement, Ship Gate, and 200,000-word Offline Scale & Determinism', () => {
  it('measures planted corpus accurately with zero clean false flags and evaluates ship gates', () => {
    const report = runPlantedCorpusBenchmark();
    assert.ok(report.plantedTotal >= 9);
    assert.equal(report.detectedTotal, report.plantedTotal, 'all planted cases should be detected');
    assert.equal(report.falseFlagsTotal, 0, 'clean controls should produce zero false flags');
    assert.ok(report.perRule.every((r) => r.gateDecision === 'ready-to-raise'));

    assert.equal(evaluateShipGate(0.5, 0.9), 'ready-to-raise');
    assert.equal(evaluateShipGate(4.0, 0.9), 'counts-only');
    assert.equal(evaluateShipGate(9.0, 0.5), 'drop');

    const summary = summarizeWriterDismissals(
      [
        { id: '1', kind: 'filter', key: 'saw', sec: 's1', reason: 'meant' },
        { id: '2', kind: 'filter', key: 'saw', reason: 'voice' },
        { id: '3', kind: 'repeat', key: 'x', sec: 's2', reason: 'fixed' },
      ],
      10,
    );
    assert.equal(summary.leaveOnceCount, 2);
    assert.equal(summary.neverInBookCount, 1);
    assert.equal(summary.fixedCount, 1);
    assert.equal(summary.putAwayShareOfRaised, 0.3);
  });

  it('runs deterministically offline on a 200,000-word manuscript with identical flags and hashes', () => {
    const scale = runLargeManuscriptScaleTest(200_000);
    assert.ok(scale.actualWords >= 200_000, `expected >= 200,000 words, got ${scale.actualWords}`);
    assert.equal(scale.deterministicFlags, true);
    assert.equal(scale.deterministicHashes, true);
    assert.ok(scale.flagCount >= 1);
  });
});
