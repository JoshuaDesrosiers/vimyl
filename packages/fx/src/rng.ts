/**
 * A small seeded random generator for visual effects (xorshift32).
 *
 * Effects need random numbers every frame without allocating, and `@griddle/core`'s `rand` goes through a
 * replaceable function whose double results are boxed. This generator keeps its state in a typed array and
 * returns numbers a caller can use inline. Effects are cosmetic, so they do not share gameplay's random source;
 * a fixed seed makes a scene's particles and shake replayable.
 */

/**
 * Random numbers from a seed.
 *
 * @example
 * const rng = new Rng(7);
 * const angle = rng.next() * Math.PI * 2;
 */
export class Rng {
  readonly #s = new Uint32Array(1);

  constructor(seed = 0x9e3779b9) {
    this.seed(seed);
  }

  /** Restarts the sequence. Seed 0 is replaced (xorshift cannot leave 0). */
  seed(seed: number): void {
    this.#s[0] = seed === 0 ? 0x9e3779b9 : seed;
  }

  /** A number in [0, 1). */
  next(): number {
    const s = this.#s;
    let x = s[0]!;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    s[0] = x;
    return (s[0]! >>> 0) * 2.3283064365386963e-10;
  }

  /** A whole number from `-n` to `n`, uniform over that range. */
  signed(n: number): number {
    return (Math.floor(this.next() * (2 * n + 1)) - n) | 0;
  }
}
