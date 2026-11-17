/**
 * Scene time.
 *
 * `now` is in milliseconds (scripts compare it with fields such as `coyoteMs`), `dt` and
 * `fixedDt` are in seconds, matching the `dt` argument of `update` and `fixedUpdate`.
 */

/** Read-only view of the clock, as components see it. */
export interface TimeView {
  /** Scene time in ms. Advances by the scaled, clamped frame time. */
  readonly now: number;
  /** Duration of the current frame in seconds (scaled and clamped). */
  readonly dt: number;
  /** Fixed step length in seconds (1/60). */
  readonly fixedDt: number;
  /** Frames advanced since the scene started. */
  readonly frame: number;
  /** Game speed multiplier. 1 is normal. */
  readonly scale: number;
}

/**
 * The scene clock. The scene advances it once per frame.
 *
 * @example
 * const time = new Time();
 * time.advance(1 / 60);
 */
export class Time implements TimeView {
  now = 0;
  dt = 0;
  fixedDt = 1 / 60;
  frame = 0;
  scale = 1;

  /** Starts a frame of `dt` seconds (already scaled and clamped by the caller). */
  advance(dt: number): void {
    this.dt = dt;
    this.now += dt * 1000;
    this.frame++;
  }
}
