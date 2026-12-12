/**
 * Seeded deterministic PRNG (mulberry32) for Beuk's offline Studio generator.
 * Pure TypeScript, zero dependencies, identical output on every device and runtime.
 */

/** FNV-1a 32-bit hash of a UTF-8 string into an unsigned 32-bit integer seed. */
export function hashSeed(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * Mulberry32 PRNG returning floats in [0, 1).
 * Given the same integer seed, produces the exact same sequence everywhere.
 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Pick an integer in [0, max - 1]. */
export function randInt(rng: () => number, max: number): number {
  if (max <= 1) return 0;
  return Math.floor(rng() * max);
}

/** Pick one element from a non-empty readonly array. */
export function pick<T>(rng: () => number, list: readonly T[]): T {
  return list[randInt(rng, list.length)]!;
}
