/**
 * The particle pool: one per scene, struct-of-arrays, no allocation once it has grown.
 *
 * Capacity starts at 2048 particles the first time something is emitted, doubles when a burst does not fit,
 * and never shrinks. A particle is a single palette-colored pixel. The pool steps at a fixed 60 Hz (the
 * caller accumulates time) and draws as solid 1x1 instances appended to the scene's draw list, so particles
 * go out in the same draw call as the sprites. Positions are rounded to whole pixels only when drawn.
 */
import type { DrawList } from "@griddle/render";
import type { Rng } from "./rng";

/** Particles the pool holds before its first growth. */
export const INITIAL_CAPACITY = 2048;

const TAU = Math.PI * 2;

/** Indices of the numbers of a burst (see {@link ParticlePool.burst}). */
export const BURST_X = 0;
export const BURST_Y = 1;
export const BURST_COUNT = 2;
export const BURST_SPEED = 3;
export const BURST_LIFE = 4;
export const BURST_GRAVITY = 5;
export const BURST_COLOR = 6;

/**
 * Pool of live particles.
 *
 * @example
 * const pool = new ParticlePool();
 * pool.burst(rng, Float64Array.of(40, 20, 8, 40, 0.5, 150, 121)); // 8 yellow particles at 40,20
 * pool.step(1 / 60);
 */
export class ParticlePool {
  x = new Float32Array(0);
  y = new Float32Array(0);
  vx = new Float32Array(0);
  vy = new Float32Array(0);
  /** Seconds left. */
  life = new Float32Array(0);
  /** Downward acceleration, px/s squared. */
  gravity = new Float32Array(0);
  /** Palette char code of each particle's color. */
  color = new Uint8Array(0);
  /** Live particles: indices `0 .. count - 1`. */
  count = 0;
  /** Times the arrays grew. */
  growths = 0;

  /** Slots the pool can hold without growing. */
  get capacity(): number {
    return this.x.length;
  }

  /**
   * Emits a burst described by `p`: `x, y, count, speed, life, gravity, color char code` (the `BURST_*` indices). Particles fly in
   * a random direction at 40% to 100% of `speed`, thrown a little upward (the look of the design mockup). The numbers come in
   * a typed array, and go straight from it into the pool's arrays, because a number passed as an argument to a call that is not
   * inlined is boxed on the heap; a burst of any size allocates nothing once the pool has room.
   *
   * @example
   * const p = Float64Array.of(40, 20, 8, 40, 0.5, 150, 121);
   * pool.burst(rng, p);
   */
  burst(rng: Rng, p: Float64Array): void {
    const n = p[BURST_COUNT]! | 0;
    if (this.count + n > this.x.length) this.#grow(this.count + n);
    for (let k = 0; k < n; k++) {
      const i = this.count++;
      const angle = rng.next() * TAU;
      const sp = p[BURST_SPEED]! * (0.4 + rng.next() * 0.6);
      this.x[i] = p[BURST_X]!;
      this.y[i] = p[BURST_Y]!;
      this.vx[i] = Math.cos(angle) * sp;
      this.vy[i] = Math.sin(angle) * sp - 20;
      this.life[i] = p[BURST_LIFE]!;
      this.gravity[i] = p[BURST_GRAVITY]!;
      this.color[i] = p[BURST_COLOR]!;
    }
  }
  /** Moves every particle by `dt` seconds and removes the ones whose life ran out (the last particle takes the free slot). */
  step(dt: number): void {
    const { x, y, vx, vy, life, gravity, color } = this;
    let i = 0;
    while (i < this.count) {
      const left = life[i]! - dt;
      if (left <= 0) {
        const last = --this.count;
        x[i] = x[last]!;
        y[i] = y[last]!;
        vx[i] = vx[last]!;
        vy[i] = vy[last]!;
        life[i] = life[last]!;
        gravity[i] = gravity[last]!;
        color[i] = color[last]!;
        continue;
      }
      life[i] = left;
      vy[i] = vy[i]! + gravity[i]! * dt;
      x[i] = x[i]! + vx[i]! * dt;
      y[i] = y[i]! + vy[i]! * dt;
      i++;
    }
  }

  /**
   * Appends every particle to `list` as a solid pixel. `ox, oy` is the view offset; `resolve(code)` gives the packed
   * `slot << 8 | index` of a palette char, or -1 when no palette has it (that particle is skipped).
   */
  draw(list: DrawList, ox: number, oy: number, resolve: (code: number) => number): void {
    const { x, y, color } = this;
    for (let i = 0; i < this.count; i++) {
      const c = resolve(color[i]!);
      if (c < 0) continue;
      list.solid((ox + Math.round(x[i]!)) | 0, (oy + Math.round(y[i]!)) | 0, 1, 1, c >> 8, c & 255);
    }
  }

  /** Removes every particle. */
  clear(): void {
    this.count = 0;
  }

  #grow(need: number): void {
    let cap = this.x.length === 0 ? INITIAL_CAPACITY : this.x.length;
    while (cap < need) cap *= 2;
    const f = (a: Float32Array): Float32Array => {
      const b = new Float32Array(cap);
      b.set(a);
      return b;
    };
    this.x = f(this.x);
    this.y = f(this.y);
    this.vx = f(this.vx);
    this.vy = f(this.vy);
    this.life = f(this.life);
    this.gravity = f(this.gravity);
    const c = new Uint8Array(cap);
    c.set(this.color);
    this.color = c;
    this.growths++;
  }
}
