/**
 * Small helpers scripts use: `rand`, `chance`, `clamp`.
 */

let source: () => number = Math.random;

/**
 * Replaces the random source (a function returning [0, 1)), for deterministic tests and replays.
 * Call with no argument to restore `Math.random`.
 *
 * @example
 * setRandomSource(mulberry32(42));
 */
export function setRandomSource(fn?: () => number): void {
  source = fn ?? Math.random;
}

/**
 * A small seeded generator returning numbers in [0, 1).
 *
 * @example
 * const r = mulberry32(1); r(); // 0.627...
 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Random number in [a, b).
 *
 * @example
 * rand(700, 1300);
 */
export function rand(a: number, b: number): number {
  return a + (b - a) * source();
}

/**
 * True with probability `p` (0 to 1).
 *
 * @example
 * if (chance(0.35)) spawnBat();
 */
export function chance(p: number): boolean {
  return source() < p;
}

/**
 * Limits `v` to the range [a, b].
 *
 * @example
 * clamp(120, 0, 100); // 100
 */
export function clamp(v: number, a: number, b: number): number {
  return v < a ? a : v > b ? b : v;
}
