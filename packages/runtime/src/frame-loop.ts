/**
 * The player's frame loop: `requestAnimationFrame` (or the host's scheduler), paused while the page is hidden, with the clock
 * restarted on resume so hidden time never turns into one giant step.
 *
 * It does what `@griddle/core`'s `GameLoop` does, with one difference that matters for the zero-allocation rule. A frame's `dt`
 * in seconds is a double, and V8 allocates a heap number for a double each time it crosses a call that is not inlined: 16 bytes
 * per frame, from the loop to the scene. When the frame time is a display's usual one (30, 60, 75, 90, 120 or 144 Hz, within
 * 0.4 ms) this loop passes the exact constant for that rate instead of the measured value, which is already a heap number and
 * crosses calls for free. The scene's fixed 60 Hz stepper then sees the display's real cadence rather than its jitter, so a
 * 59.94 Hz screen gets one step per frame and no doubled step every few seconds. Any other frame time (an unusual refresh rate,
 * a long frame) is passed as measured and costs that one number.
 */
import type { LoopHost, VisibilityHost } from "@griddle/core";

const DT_30 = 1 / 30;
const DT_60 = 1 / 60;
const DT_75 = 1 / 75;
const DT_90 = 1 / 90;
const DT_120 = 1 / 120;
const DT_144 = 1 / 144;

/** Tolerance around a display's frame time, in ms. */
const SLACK = 0.4;

/** The refresh rates whose frame time is passed as a constant, as `[ms, seconds]`. For tests and documentation. */
export const FRAME_RATES: readonly (readonly [number, number])[] = [
  [1000 / 30, DT_30],
  [1000 / 60, DT_60],
  [1000 / 75, DT_75],
  [1000 / 90, DT_90],
  [1000 / 120, DT_120],
  [1000 / 144, DT_144],
];

/**
 * The `dt` (seconds) the loop passes for a measured frame time in ms: the constant of the display rate it is within 0.4 ms of,
 * else the measured value. The loop itself does the same inline, because a call here would box the result.
 *
 * @example
 * frameSeconds(16.7); // 1 / 60
 * frameSeconds(10);   // 0.01
 */
export function frameSeconds(ms: number): number {
  for (const [rate, seconds] of FRAME_RATES) if (ms > rate - SLACK && ms < rate + SLACK) return seconds;
  return ms / 1000;
}

/** What the loop drives. */
export interface FrameTarget {
  advance(dt: number): void;
  render(): void;
}

/**
 * Runs `advance` and `render` once per frame.
 *
 * @example
 * const loop = new FrameLoop({ advance: (dt) => scene.advance(dt), render: () => draw() }, host.loop, host.visibility);
 * loop.start();
 */
export class FrameLoop {
  /** The previous frame's timestamp. In a typed array, so storing the next one allocates nothing. */
  readonly #last = new Float64Array(1);
  #handle = -1;
  #active = false;
  #unsubscribe: (() => void) | null = null;
  readonly #tick = (timestamp: number): void => {
    if (!this.#active) return;
    const d = timestamp - this.#last[0]!;
    this.#last[0] = timestamp;
    let dt: number;
    if (d > 16.267 && d < 17.067) dt = DT_60;
    else if (d > 7.933 && d < 8.733) dt = DT_120;
    else if (d > 6.544 && d < 7.344) dt = DT_144;
    else if (d > 10.711 && d < 11.511) dt = DT_90;
    else if (d > 12.933 && d < 13.733) dt = DT_75;
    else if (d > 32.933 && d < 33.733) dt = DT_30;
    else dt = d / 1000;
    this.#target.advance(dt);
    this.#target.render();
    if (this.#active) this.#handle = this.#host.request(this.#tick);
  };

  readonly #target: FrameTarget;
  readonly #host: LoopHost;
  readonly #visibility: VisibilityHost | null;

  constructor(target: FrameTarget, host: LoopHost, visibility: VisibilityHost | null) {
    this.#target = target;
    this.#host = host;
    this.#visibility = visibility;
  }

  /** True between `start` and `stop`, including while paused by a hidden page. */
  get running(): boolean {
    return this.#unsubscribe !== null;
  }

  /** True while frames are being scheduled. */
  get ticking(): boolean {
    return this.#active;
  }

  /** Starts the loop. Does nothing when it is already running. */
  start(): void {
    if (this.#unsubscribe !== null) return;
    const v = this.#visibility;
    this.#unsubscribe = v !== null ? v.subscribe(() => (v.hidden ? this.#suspend() : this.#resume())) : () => undefined;
    if (v === null || !v.hidden) this.#resume();
  }

  /** Stops the loop and releases the visibility listener. */
  stop(): void {
    this.#suspend();
    this.#unsubscribe?.();
    this.#unsubscribe = null;
  }

  #resume(): void {
    if (this.#active) return;
    this.#active = true;
    this.#last[0] = this.#host.now();
    this.#handle = this.#host.request(this.#tick);
  }

  #suspend(): void {
    if (!this.#active) return;
    this.#active = false;
    this.#host.cancel(this.#handle);
  }
}
