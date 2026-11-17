/**
 * `FlashGuard`: no region of the picture flashes more than three times a second (WCAG 2.3.1).
 *
 * A region is a node (its slot) or the whole screen ({@link SCREEN}). Each region keeps the start times
 * of its last three flashes in a ring. A new flash may start only when the oldest of those three is at
 * least a second old, so no one-second window holds a fourth start, and, if a minimum gap is set, only
 * when the last start is at least that old. Time only moves forward; when it moves back (a scene
 * restarted) the region forgets its history.
 */

/** The region of effects that cover the screen. Node regions are slots, which are never negative. */
export const SCREEN = -1;

/**
 * Rate limiter for flashes, per region.
 *
 * @example
 * const guard = new FlashGuard(3, 1000, 334);
 * if (guard.request(node.slot, scene.time.now)) startFlash();
 */
export class FlashGuard {
  /** Most flash starts in any `windowMs`. */
  readonly maxStarts: number;
  /** Length of the window in ms. */
  readonly windowMs: number;
  /** Least ms between two starts of one region. */
  readonly minGapMs: number;

  /** `maxStarts` start times per region, as a ring. */
  #times: Float64Array;
  /** Next write position (0..maxStarts-1) and number of starts kept, per region. */
  #head: Uint8Array;
  #count: Uint8Array;
  /** The time of the request being decided. */
  readonly #now = new Float64Array(1);
  /** Flash starts refused so far. */
  refused = 0;

  constructor(maxStarts = 3, windowMs = 1000, minGapMs = 0) {
    this.maxStarts = Math.max(1, Math.min(255, Math.floor(maxStarts)));
    this.windowMs = windowMs;
    this.minGapMs = minGapMs;
    this.#times = new Float64Array(16 * this.maxStarts);
    this.#head = new Uint8Array(16);
    this.#count = new Uint8Array(16);
  }

  /**
   * Asks to start a flash in `region` at time `now` (ms). Returns true and records the start when it is
   * allowed, false when it would flash the region too often. Allocates only when a region number is seen
   * for the first time that is larger than any before it.
   *
   * @example
   * guard.request(SCREEN, 0); // true
   */
  request(region: number, now: number): boolean {
    this.#now[0] = now;
    return this.#decide(region);
  }

  /**
   * `request` with the time read from `clock.now` here. No number crosses the call, so a caller that cannot be sure the compiler
   * inlines this method (a double passed as an argument is boxed on the heap) allocates nothing.
   *
   * @example
   * guard.requestClock(node.slot, scene.time);
   */
  requestClock(region: number, clock: { readonly now: number }): boolean {
    this.#now[0] = clock.now;
    return this.#decide(region);
  }

  #decide(region: number): boolean {
    const now = this.#now[0]!;
    const r = region + 1;
    if (r < 0) return false;
    if (r >= this.#head.length) this.#grow(r);
    const k = this.maxStarts;
    const base = r * k;
    const times = this.#times;
    let count = this.#count[r]!;
    let head = this.#head[r]!;
    if (count > 0) {
      const last = times[base + ((head + k - 1) % k)]!;
      if (now < last) {
        // Time went backwards: this is a new run.
        count = 0;
        head = 0;
      } else if (now - last < this.minGapMs) {
        this.refused++;
        return false;
      } else if (count === k && now - times[base + head]! < this.windowMs) {
        this.refused++;
        return false;
      }
    }
    times[base + head] = now;
    this.#head[r] = (head + 1) % k;
    this.#count[r] = count < k ? count + 1 : k;
    return true;
  }

  /** Forgets a region's history (its node was removed for good). */
  forget(region: number): void {
    const r = region + 1;
    if (r >= 0 && r < this.#head.length) {
      this.#head[r] = 0;
      this.#count[r] = 0;
    }
  }

  /** Forgets every region. */
  clear(): void {
    this.#head.fill(0);
    this.#count.fill(0);
    this.refused = 0;
  }

  #grow(r: number): void {
    let n = this.#head.length;
    while (n <= r) n *= 2;
    const times = new Float64Array(n * this.maxStarts);
    times.set(this.#times);
    const head = new Uint8Array(n);
    head.set(this.#head);
    const count = new Uint8Array(n);
    count.set(this.#count);
    this.#times = times;
    this.#head = head;
    this.#count = count;
  }
}
