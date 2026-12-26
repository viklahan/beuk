/**
 * Phase 6 — Deterministic measurement, planted-case regression suite, writer put-away summary,
 * ship-gate evaluator, and 200,000-word offline scale & determinism benchmark.
 *
 * Every number produced here is directly computed on synthetic planted-case books or real
 * dismissal records — never estimated or fabricated.
 */

import { countWords } from './text.ts';
import {
  type CovenantCharacter,
  type Dismissal,
  type Kind,
  type ReadInput,
  type SectionInput,
} from './store.ts';
import { read } from './rules.ts';

export type ShipGateDecision = 'ready-to-raise' | 'counts-only' | 'drop';

export interface PlantedTestCase {
  id: string;
  label: string;
  targetKind: Kind;
  targetRulePrefix: string;
  input: ReadInput;
  /** True when the case has a genuine planted issue; false when it is a clean control where the engine must stay silent for targetKind. */
  expectHit: boolean;
}

export interface RuleMeasurement {
  ruleGroup: string;
  targetKind: Kind;
  plantedCases: number;
  detected: number;
  missed: number;
  cleanControlCases: number;
  falseFlagsOnClean: number;
  cleanWords: number;
  recall: number;
  precision: number;
  wrongFlagsPer10kWords: number;
  gateDecision: ShipGateDecision;
}

export interface BenchmarkReport {
  totalCases: number;
  plantedTotal: number;
  detectedTotal: number;
  cleanControlTotal: number;
  falseFlagsTotal: number;
  totalCleanWords: number;
  perRule: RuleMeasurement[];
  durationMs: number;
}

const CAST: CovenantCharacter[] = [
  { id: 'c_mara', name: 'Mara', aliases: ['Mara Voss'] },
  { id: 'c_tomas', name: 'Tomas', aliases: ['Tomas Hald'] },
  { id: 'c_clara', name: 'Clara', aliases: [] },
  { id: 'c_henrik', name: 'Henrik', aliases: [] },
];

export function evaluateShipGate(
  wrongFlagsPer10kWords: number,
  recall: number,
  maxWrongPer10k = 2.0,
): ShipGateDecision {
  if (wrongFlagsPer10kWords <= maxWrongPer10k && recall >= 0.8) {
    return 'ready-to-raise';
  }
  if (wrongFlagsPer10kWords <= maxWrongPer10k * 3) {
    return 'counts-only';
  }
  return 'drop';
}

export function buildPlantedCorpus(): PlantedTestCase[] {
  const tenOpeners = Array.from(
    { length: 10 },
    (_, i) => `At the end of corridor ${i + 1}, the salt barrels stood quiet.`,
  ).join(' ');

  return [
    // 1. Secret (planted + clean control)
    {
      id: 'secret_planted',
      label: 'Knows too early (planted speech before reveal)',
      targetKind: 'secret',
      targetRulePrefix: 'secret/',
      expectHit: true,
      input: {
        lang: 'en',
        characters: CAST,
        sections: [
          { id: 's1', title: 'Ch 1', content: '"Hide the silver ledger tonight," Tomas said.' },
          { id: 's2', title: 'Ch 2', content: 'Mara showed Tomas the silver ledger at dawn.' },
        ],
        meta: {
          dismissed: [],
          secrets: [
            {
              id: 'sec1',
              name: 'The ledger',
              words: ['ledger'],
              knowers: [{ id: 'k1', who: 'c_tomas', name: 'Tomas', learns: { sec: 's2', quote: 'showed Tomas' } }],
            },
          ],
        },
      },
    },
    {
      id: 'secret_clean',
      label: 'Knows too early (clean: spoken after reveal)',
      targetKind: 'secret',
      targetRulePrefix: 'secret/',
      expectHit: false,
      input: {
        lang: 'en',
        characters: CAST,
        sections: [
          { id: 's1', title: 'Ch 1', content: 'Mara showed Tomas the silver ledger at dawn.' },
          { id: 's2', title: 'Ch 2', content: '"Hide the silver ledger tonight," Tomas said.' },
        ],
        meta: {
          dismissed: [],
          secrets: [
            {
              id: 'sec1',
              name: 'The ledger',
              words: ['ledger'],
              knowers: [{ id: 'k1', who: 'c_tomas', name: 'Tomas', learns: { sec: 's1', quote: 'showed Tomas' } }],
            },
          ],
        },
      },
    },

    // 2. Calendar weekday & elapsed jump (planted + clean)
    {
      id: 'calendar_weekday_planted',
      label: 'Calendar weekday mismatch (Tuesday 14 Oct 1923 was Sunday)',
      targetKind: 'clock',
      targetRulePrefix: 'calendar/',
      expectHit: true,
      input: {
        lang: 'en',
        characters: CAST,
        sections: [
          { id: 's1', title: 'Ch 1', content: 'Tuesday, 14 October 1923. The ferry docked before noon.' },
        ],
      },
    },
    {
      id: 'calendar_elapsed_planted',
      label: 'Elapsed jump disagrees with explicit dates',
      targetKind: 'clock',
      targetRulePrefix: 'calendar/',
      expectHit: true,
      input: {
        lang: 'en',
        characters: CAST,
        sections: [
          { id: 's1', title: 'Ch 1', content: '14 October 1923\n\nMara moored the skiff.' },
          { id: 's2', title: 'Ch 2', content: 'Three days later, the storm cleared.' },
          { id: 's3', title: 'Ch 3', content: '20 October 1923\n\nTomas checked the customs lock.' },
        ],
      },
    },
    {
      id: 'calendar_clean',
      label: 'Calendar clean control (exact Sunday 14 Oct 1923 + 3 days -> 17 Oct 1923)',
      targetKind: 'clock',
      targetRulePrefix: 'calendar/',
      expectHit: false,
      input: {
        lang: 'en',
        characters: CAST,
        sections: [
          { id: 's1', title: 'Ch 1', content: 'Sunday, 14 October 1923\n\nMara moored the skiff.' },
          { id: 's2', title: 'Ch 2', content: 'Three days later, the storm cleared.' },
          { id: 's3', title: 'Ch 3', content: 'Wednesday, 17 October 1923\n\nTomas checked the customs lock.' },
        ],
      },
    },

    // 3. Travel arithmetic (planted impossible + clean brisk)
    {
      id: 'travel_planted',
      label: 'Impossible travel speed (walked 40 miles in 2 hours)',
      targetKind: 'travel',
      targetRulePrefix: 'travel/',
      expectHit: true,
      input: {
        lang: 'en',
        characters: CAST,
        sections: [
          { id: 's1', title: 'Ch 1', content: 'Mara walked 40 miles in two hours along the coast road.' },
        ],
      },
    },
    {
      id: 'travel_clean',
      label: 'Brisk but possible walk (walked 6 miles in 2 hours)',
      targetKind: 'travel',
      targetRulePrefix: 'travel/',
      expectHit: false,
      input: {
        lang: 'en',
        characters: CAST,
        sections: [
          { id: 's1', title: 'Ch 1', content: 'Mara walked 6 miles in two hours along the coast road.' },
        ],
      },
    },

    // 4. Stated ages vs stated years (planted + clean within birthday tolerance)
    {
      id: 'age_planted',
      label: 'Stated age mismatch across stated years',
      targetKind: 'age',
      targetRulePrefix: 'age/',
      expectHit: true,
      input: {
        lang: 'en',
        characters: CAST,
        sections: [
          { id: 's1', title: 'Ch 1', content: '14 October 1920\n\nMara was twenty-four years old when she signed the charter.' },
          { id: 's2', title: 'Ch 2', content: '14 October 1925\n\nMara was thirty-three years old when she returned to the quay.' },
        ],
      },
    },
    {
      id: 'age_clean',
      label: 'Stated age matches across years (within 1-year birthday tolerance)',
      targetKind: 'age',
      targetRulePrefix: 'age/',
      expectHit: false,
      input: {
        lang: 'en',
        characters: CAST,
        sections: [
          { id: 's1', title: 'Ch 1', content: '14 October 1920\n\nMara was twenty-four years old when she signed the charter.' },
          { id: 's2', title: 'Ch 2', content: '14 March 1925\n\nMara was twenty-eight years old when she returned to the quay.' },
        ],
      },
    },

    // 5. Hard rule (planted + clean)
    {
      id: 'hardrule_planted',
      label: 'Writer-declared hard rule hit',
      targetKind: 'hardRule',
      targetRulePrefix: 'hard-rule/',
      expectHit: true,
      input: {
        lang: 'en',
        characters: CAST,
        sections: [{ id: 's1', title: 'Ch 1', content: 'Mara reached for the iron compass in her pocket.' }],
        meta: {
          dismissed: [],
          secrets: [],
          hardRules: [{ id: 'hr1', label: 'No iron compasses', terms: ['iron compass'] }],
        },
      },
    },
    {
      id: 'hardrule_clean',
      label: 'Writer-declared hard rule clean',
      targetKind: 'hardRule',
      targetRulePrefix: 'hard-rule/',
      expectHit: false,
      input: {
        lang: 'en',
        characters: CAST,
        sections: [{ id: 's1', title: 'Ch 1', content: 'Mara checked the brass sextant in her pocket.' }],
        meta: {
          dismissed: [],
          secrets: [],
          hardRules: [{ id: 'hr1', label: 'No iron compasses', terms: ['iron compass'] }],
        },
      },
    },

    // 6. Opt-in Anachronisms pack (planted + clean)
    {
      id: 'anachronism_planted',
      label: 'Opt-in anachronism (fluorescent tube in 1923)',
      targetKind: 'anachronism',
      targetRulePrefix: 'anachronism/',
      expectHit: true,
      input: {
        lang: 'en',
        characters: CAST,
        sections: [{ id: 's1', title: 'Ch 1', content: 'Tomas switched on the fluorescent tube above the bench.' }],
        meta: {
          dismissed: [],
          secrets: [],
          settings: { eraYear: 1923, packs: { anachronisms: true } },
        },
      },
    },
    {
      id: 'anachronism_clean',
      label: 'Anachronism pack OFF stays silent even with fluorescent tube in 1923',
      targetKind: 'anachronism',
      targetRulePrefix: 'anachronism/',
      expectHit: false,
      input: {
        lang: 'en',
        characters: CAST,
        sections: [{ id: 's1', title: 'Ch 1', content: 'Tomas switched on the fluorescent tube above the bench.' }],
        meta: {
          dismissed: [],
          secrets: [],
          settings: { eraYear: 1923, packs: { anachronisms: false } },
        },
      },
    },

    // 7. Opt-in POV mechanical slips pack (planted + clean hedged)
    {
      id: 'pov_planted',
      label: 'Opt-in POV slip (non-POV character thought in Mara scene)',
      targetKind: 'pov',
      targetRulePrefix: 'pov/',
      expectHit: true,
      input: {
        lang: 'en',
        characters: CAST,
        sections: [
          {
            id: 's1',
            title: 'Ch 1',
            sceneCards: [{ at: 0, pov: 'c_mara' }],
            content: 'Mara watched the gate. Tomas thought the harbour clerk was lying.',
          },
        ],
        meta: {
          dismissed: [],
          secrets: [],
          settings: { packs: { pov: true } },
        },
      },
    },
    {
      id: 'pov_clean',
      label: 'Opt-in POV clean (hedged external observation stays quiet)',
      targetKind: 'pov',
      targetRulePrefix: 'pov/',
      expectHit: false,
      input: {
        lang: 'en',
        characters: CAST,
        sections: [
          {
            id: 's1',
            title: 'Ch 1',
            sceneCards: [{ at: 0, pov: 'c_mara' }],
            content: 'Mara watched the gate. Tomas looked as if he thought the clerk was lying.',
          },
        ],
        meta: {
          dismissed: [],
          secrets: [],
          settings: { packs: { pov: true } },
        },
      },
    },

    // 8. Opt-in Setup & payoff pack (planted dangling + clean echoed)
    {
      id: 'setup_planted',
      label: 'Opt-in writer-marked setup never returns',
      targetKind: 'setup',
      targetRulePrefix: 'setup/',
      expectHit: true,
      input: {
        lang: 'en',
        characters: CAST,
        sections: [
          { id: 's1', title: 'Ch 1', content: 'Mara hid the silver whistle under the floorboards.' },
          { id: 's2', title: 'Ch 2', content: 'The ferry departed into the winter fog.' },
        ],
        meta: {
          dismissed: [],
          secrets: [],
          setups: [
            { id: 'st1', name: 'Silver whistle', words: ['whistle'], plantedAt: { sec: 's1', quote: 'silver whistle' } },
          ],
          settings: { packs: { setups: true } },
        },
      },
    },
    {
      id: 'setup_clean',
      label: 'Opt-in writer-marked setup returns later',
      targetKind: 'setup',
      targetRulePrefix: 'setup/',
      expectHit: false,
      input: {
        lang: 'en',
        characters: CAST,
        sections: [
          { id: 's1', title: 'Ch 1', content: 'Mara hid the silver whistle under the floorboards.' },
          { id: 's2', title: 'Ch 2', content: 'At the pier, she blew the silver whistle twice.' },
        ],
        meta: {
          dismissed: [],
          secrets: [],
          setups: [
            { id: 'st1', name: 'Silver whistle', words: ['whistle'], plantedAt: { sec: 's1', quote: 'silver whistle' } },
          ],
          settings: { packs: { setups: true } },
        },
      },
    },

    // 9. Part 1 Openers & Repeats (planted + clean)
    {
      id: 'opener_planted',
      label: 'Same beginning >= 10 times',
      targetKind: 'opener',
      targetRulePrefix: 'opener/',
      expectHit: true,
      input: {
        lang: 'en',
        characters: CAST,
        sections: [{ id: 's1', title: 'Ch 1', content: tenOpeners }],
      },
    },
    {
      id: 'repeat_clean_thing_name',
      label: 'Repeat ignores 3-word thing label ("the tide table")',
      targetKind: 'repeat',
      targetRulePrefix: 'repeat/',
      expectHit: false,
      input: {
        lang: 'en',
        characters: CAST,
        sections: [
          {
            id: 's1',
            title: 'Ch 1',
            content:
              'She checked the tide table at dawn. Later she folded the tide table beside the lantern. At dusk she opened the tide table again.',
          },
        ],
      },
    },
  ];
}

export function runPlantedCorpusBenchmark(
  corpus: PlantedTestCase[] = buildPlantedCorpus(),
): BenchmarkReport {
  const t0 = performance.now();
  const byGroup = new Map<
    string,
    {
      targetKind: Kind;
      plantedCases: number;
      detected: number;
      cleanControlCases: number;
      falseFlagsOnClean: number;
      cleanWords: number;
    }
  >();

  let plantedTotal = 0;
  let detectedTotal = 0;
  let cleanControlTotal = 0;
  let falseFlagsTotal = 0;
  let totalCleanWords = 0;

  for (const tc of corpus) {
    const out = read(tc.input);
    const matchingFlags = out.flags.filter(
      (f) => f.kind === tc.targetKind && f.basis.rule.startsWith(tc.targetRulePrefix),
    );
    const groupKey = tc.targetRulePrefix.replace(/\/$/, '');
    const rec = byGroup.get(groupKey) ?? {
      targetKind: tc.targetKind,
      plantedCases: 0,
      detected: 0,
      cleanControlCases: 0,
      falseFlagsOnClean: 0,
      cleanWords: 0,
    };

    if (tc.expectHit) {
      plantedTotal += 1;
      rec.plantedCases += 1;
      if (matchingFlags.length > 0) {
        detectedTotal += 1;
        rec.detected += 1;
      }
    } else {
      cleanControlTotal += 1;
      rec.cleanControlCases += 1;
      const words = tc.input.sections.reduce((acc, s) => acc + countWords(s.content), 0);
      rec.cleanWords += words;
      totalCleanWords += words;
      rec.falseFlagsOnClean += matchingFlags.length;
      falseFlagsTotal += matchingFlags.length;
    }

    byGroup.set(groupKey, rec);
  }

  const perRule: RuleMeasurement[] = [];
  for (const [ruleGroup, rec] of byGroup.entries()) {
    const recall = rec.plantedCases > 0 ? rec.detected / rec.plantedCases : 1;
    const denom = rec.detected + rec.falseFlagsOnClean;
    const precision = denom > 0 ? rec.detected / denom : 1;
    const wrongFlagsPer10kWords =
      rec.cleanWords > 0 ? (rec.falseFlagsOnClean / rec.cleanWords) * 10_000 : 0;

    perRule.push({
      ruleGroup,
      targetKind: rec.targetKind,
      plantedCases: rec.plantedCases,
      detected: rec.detected,
      missed: rec.plantedCases - rec.detected,
      cleanControlCases: rec.cleanControlCases,
      falseFlagsOnClean: rec.falseFlagsOnClean,
      cleanWords: rec.cleanWords,
      recall: Math.round(recall * 1000) / 1000,
      precision: Math.round(precision * 1000) / 1000,
      wrongFlagsPer10kWords: Math.round(wrongFlagsPer10kWords * 100) / 100,
      gateDecision: evaluateShipGate(wrongFlagsPer10kWords, recall),
    });
  }

  return {
    totalCases: corpus.length,
    plantedTotal,
    detectedTotal,
    cleanControlTotal,
    falseFlagsTotal,
    totalCleanWords,
    perRule,
    durationMs: Math.round((performance.now() - t0) * 10) / 10,
  };
}

export interface DismissalMetrics {
  totalDismissals: number;
  leaveOnceCount: number;
  neverInBookCount: number;
  fixedCount: number;
  meantCount: number;
  voiceCount: number;
  unlabelledCount: number;
  putAwayShareOfRaised: number;
}

/**
 * Summarizes real writer dismissal logs (Phase 6) without inventing agreement scores.
 */
export function summarizeWriterDismissals(
  dismissals: Dismissal[],
  totalRaisedCount: number,
): DismissalMetrics {
  let leaveOnceCount = 0;
  let neverInBookCount = 0;
  let fixedCount = 0;
  let meantCount = 0;
  let voiceCount = 0;
  let unlabelledCount = 0;

  for (const d of dismissals) {
    if (d.sec) leaveOnceCount++;
    else neverInBookCount++;

    if (d.reason === 'fixed') fixedCount++;
    else if (d.reason === 'meant') meantCount++;
    else if (d.reason === 'voice') voiceCount++;
    else unlabelledCount++;
  }

  const denom = Math.max(1, totalRaisedCount);
  return {
    totalDismissals: dismissals.length,
    leaveOnceCount,
    neverInBookCount,
    fixedCount,
    meantCount,
    voiceCount,
    unlabelledCount,
    putAwayShareOfRaised: Math.round((dismissals.length / denom) * 1000) / 1000,
  };
}

export interface ScaleBenchmarkResult {
  targetWords: number;
  actualWords: number;
  chapters: number;
  firstRunMs: number;
  secondRunMs: number;
  deterministicFlags: boolean;
  deterministicHashes: boolean;
  flagCount: number;
  manuscriptHash: string;
  rulesetHash: string;
}

/**
 * Phase 0 exit test: builds a 200,000-word synthetic book offline and verifies
 * identical deterministic results across two runs plus real elapsed wall-clock timing.
 */
export function runLargeManuscriptScaleTest(targetWords = 200_000): ScaleBenchmarkResult {
  const chaptersCount = 40;
  const wordsPerChapter = Math.ceil(targetWords / chaptersCount);
  const baseSentences = [
    'Cold harbour water lapped quietly against the timber pilings below the stone customs house.',
    'Lantern light caught the brass railing along the gangplank while cargo ropes groaned overhead.',
    'A clerk tallied crates of salt herring beside the north warehouse gate before locking the ledger.',
    'Fog drifted inland across the cobbled square and settled round the empty market stalls.',
    'Gulls wheeled over the breakwater as the morning packet cleared the outer channel buoy.',
    'Boots echoed on wet slate steps leading down toward the coal wharf and the boiler shed.',
    'Smoke from the ferry funnel curled low beneath the grey sky above the harbour wall.',
    'The watchman wound the brass clock behind the counter and poured fresh coffee from the tin.',
  ];

  const sections: SectionInput[] = [];
  let actualWords = 0;

  for (let c = 0; c < chaptersCount; c++) {
    const paragraphs: string[] = [];
    let chWords = 0;
    let idx = 0;
    while (chWords < wordsPerChapter) {
      const s1 = baseSentences[(c + idx) % baseSentences.length];
      const s2 = baseSentences[(c + idx + 3) % baseSentences.length];
      const para = `${s1} ${s2} Marker token ch${c}p${idx}.`;
      paragraphs.push(para);
      chWords += countWords(para);
      idx++;
    }
    // Plant one clear secret violation in Chapter 1
    if (c === 0) {
      paragraphs.unshift('"We must hide the brass ledger tonight," Tomas said.');
    }
    if (c === 20) {
      paragraphs.unshift('Mara handed Tomas the brass ledger beside the salt barrels.');
    }
    const content = paragraphs.join('\n\n');
    actualWords += countWords(content);
    sections.push({
      id: `ch_${c + 1}`,
      title: `Chapter ${c + 1}`,
      content,
    });
  }

  const input: ReadInput = {
    lang: 'en',
    characters: CAST,
    sections,
    meta: {
      dismissed: [],
      secrets: [
        {
          id: 'sec_scale',
          name: 'The brass ledger',
          words: ['brass ledger'],
          knowers: [{ id: 'k1', who: 'c_tomas', name: 'Tomas', learns: { sec: 'ch_21', quote: 'handed Tomas' } }],
        },
      ],
    },
  };

  const t1 = performance.now();
  const run1 = read(input);
  const firstRunMs = Math.round((performance.now() - t1) * 10) / 10;

  const t2 = performance.now();
  const run2 = read(input);
  const secondRunMs = Math.round((performance.now() - t2) * 10) / 10;

  const sig1 = JSON.stringify(run1.flags.map((f) => [f.id, f.kind, f.sec, f.s, f.e, f.key]));
  const sig2 = JSON.stringify(run2.flags.map((f) => [f.id, f.kind, f.sec, f.s, f.e, f.key]));

  return {
    targetWords,
    actualWords,
    chapters: chaptersCount,
    firstRunMs,
    secondRunMs,
    deterministicFlags: sig1 === sig2,
    deterministicHashes:
      run1.provenance?.manuscriptHash === run2.provenance?.manuscriptHash &&
      run1.provenance?.rulesetHash === run2.provenance?.rulesetHash,
    flagCount: run1.flags.length,
    manuscriptHash: run1.provenance?.manuscriptHash ?? '',
    rulesetHash: run1.provenance?.rulesetHash ?? '',
  };
}
