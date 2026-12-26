/**
 * Phase 6 CLI measurement runner (zero AI, offline, deterministic).
 *
 * Usage:
 *   node --import tsx tools/house-editor/measure.ts [--scale=200000]
 */

import {
  runLargeManuscriptScaleTest,
  runPlantedCorpusBenchmark,
} from '../../studio/src/houseEditor/benchmark.ts';

const scaleArg = process.argv.find((a) => a.startsWith('--scale='));
const targetWords = scaleArg ? Number(scaleArg.split('=')[1]) : 200_000;

const bench = runPlantedCorpusBenchmark();
console.log('=== Aris Offline Planted-Case Benchmark ===');
console.log(
  `Cases: ${bench.totalCases} (planted: ${bench.plantedTotal}, detected: ${bench.detectedTotal}, clean controls: ${bench.cleanControlTotal}, clean false flags: ${bench.falseFlagsTotal})`,
);
console.log(`Elapsed: ${bench.durationMs} ms\n`);

for (const r of bench.perRule) {
  console.log(
    `  ${r.ruleGroup.padEnd(14)} kind=${r.targetKind.padEnd(12)} recall=${r.recall.toFixed(3)} precision=${r.precision.toFixed(3)} wrong/10k=${r.wrongFlagsPer10kWords.toFixed(2)} gate=${r.gateDecision}`,
  );
}

if (Number.isFinite(targetWords) && targetWords > 0) {
  console.log(`\n=== Phase 0 Scale & Determinism Test (${targetWords.toLocaleString()} words) ===`);
  const scale = runLargeManuscriptScaleTest(targetWords);
  console.log(`Actual words:         ${scale.actualWords.toLocaleString()} across ${scale.chapters} chapters`);
  console.log(`Run 1 / Run 2 (ms):   ${scale.firstRunMs} ms / ${scale.secondRunMs} ms`);
  console.log(`Deterministic flags:  ${scale.deterministicFlags}`);
  console.log(`Deterministic hashes: ${scale.deterministicHashes}`);
  console.log(`Total flags raised:   ${scale.flagCount}`);
  console.log(`Manuscript hash:      ${scale.manuscriptHash}`);
  console.log(`Ruleset hash:         ${scale.rulesetHash}`);
}
