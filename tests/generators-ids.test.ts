import assert from 'node:assert/strict';
import test from 'node:test';
import type { NameItem } from '../src/generators/types.js';
import { extractNameParts, generateDeterministic } from '../studio/src/generators/deterministic.js';

/* Review defect 3 (2026-12-01): an item's id was made from the seed, its place in the batch and the settings only, so a
   batch dealt with different exclusions gave two different names one id. The id now carries the item's own text. */

test('ids carry the text: one seed, different exclusions, distinct texts get distinct ids', () => {
  const req = { kind: 'names' as const, count: 5, language: 'en' as const, nameKind: 'person' as const, gender: 'f' as const, seed: 'ids-1' };
  const a = generateDeterministic(req).items as NameItem[];
  const b = generateDeterministic(req, undefined, { displays: a.slice(0, 2).map((n) => extractNameParts(n.display).display) }).items as NameItem[];
  const byId = new Map<string, string>();
  for (const n of [...a, ...b]) {
    const seen = byId.get(n.id);
    if (seen !== undefined) assert.equal(seen, n.display, `id ${n.id} names "${seen}" and "${n.display}"`);
    byId.set(n.id, n.display);
  }
  assert.ok(b.some((n, i) => n.display !== a[i]!.display), 'the exclusions changed what was dealt');
  // and the same seed and settings still give the same batch, ids included
  assert.deepEqual(generateDeterministic(req).items, a);
});
