/**
 * The fixed-step accumulator and the frame loop.
 *
 * Scripts and physics run at a fixed 60 Hz. Each rendered frame adds its real duration to
 * an accumulator and runs as many whole steps as fit, at most `maxSteps` (a slow frame
 * never snowballs into more and more catch-up work). A frame longer than `maxFrame`, such
 * as the first one after a tab switch, is clamped. Rendering snaps to whole pixels, so
 * there is no interpolation between steps.
 */

/**
 * Fixed timestep accumulator.
 *
 * @example
 * const stepper = new FixedStepper();
 * const steps = stepper.advance(0.034); // 2 steps of 1/60 s
 */
export class FixedStepper {
  /** Seconds not yet consumed by a step. */
  accumulator = 0;

  constructor(
    /** Step length in seconds. */
    readonly step = 1 / 60,
    /** Most steps one frame may run. */
    readonly maxSteps = 5,
    /** Longest frame time that counts, in seconds. */
    readonly maxFrame = 0.25,
  ) {}

  /** Limits a raw frame time to `[0, maxFrame]`. Non-finite values count as 0. */
  clamp(dt: number): number {
    return dt > 0 ? (dt < this.maxFrame ? dt : this.maxFrame) : 0;
  }

  /**
   * Adds `dt` seconds and returns how many fixed steps to run now (0 to `maxSteps`).
   * When the cap is hit, the backlog beyond one step is dropped.
   */
  advance(dt: number): number {
    this.accumulator += this.clamp(dt);
    let steps = Math.floor(this.accumulator / this.step);
    if (steps > this.maxSteps) {
      steps = this.maxSteps;
      this.accumulator = this.step * 0.999;
      return steps;
    }
    this.accumulator -= steps * this.step;
    if (this.accumulator < 0) this.accumulator = 0;
    return steps;
  }

  /** Forgets any backlog. */
  reset(): void {
    this.accumulator = 0;
  }
}

/** Frame scheduling and the clock. The browser implementation uses `requestAnimationFrame`. */
export interface LoopHost {
  /** Milliseconds on the same clock the frame callback's timestamp uses. */
  now(): number;
  request(callback: (timestamp: number) => void): number;
  cancel(handle: number): void;
}

/** Page visibility. The loop stops while the page is hidden. */
export interface VisibilityHost {
  readonly hidden: boolean;
  /** Calls `callback` when visibility changes. Returns an unsubscribe function. */
  subscribe(callback: () => void): () => void;
}

type GlobalLike = {
  requestAnimationFrame?: (cb: (t: number) => void) => number;
  cancelAnimationFrame?: (h: number) => void;
  performance?: { now(): number };
  document?: {
    visibilityState?: string;
    addEventListener(type: string, cb: () => void): void;
    removeEventListener(type: string, cb: () => void): void;
  };
};

/**
 * The frame host for the current environment: `requestAnimationFrame` where it exists,
 * a 16 ms timer elsewhere (workers, tests, Node).
 *
 * @example
 * const host = defaultLoopHost();
 */
export function defaultLoopHost(): LoopHost {
  const g = globalThis as GlobalLike;
  const clock = g.performance ?? { now: () => Date.now() };
  if (typeof g.requestAnimationFrame === "function" && typeof g.cancelAnimationFrame === "function") {
    const raf = g.requestAnimationFrame.bind(globalThis);
    const caf = g.cancelAnimationFrame.bind(globalThis);
    return { now: () => clock.now(), request: raf, cancel: caf };
  }
  return {
    now: () => clock.now(),
    request: (cb) => setTimeout(() => cb(clock.now()), 16) as unknown as number,
    cancel: (h) => clearTimeout(h as unknown as ReturnType<typeof setTimeout>),
  };
}

/**
 * Page visibility from `document.visibilityState` and `visibilitychange`, or `null` where there is no document.
 *
 * @example
 * const visibility = defaultVisibilityHost();
 */
export function defaultVisibilityHost(): VisibilityHost | null {
  const doc = (globalThis as GlobalLike).document;
  if (doc === undefined) return null;
  return {
    get hidden() {
      return doc.visibilityState === "hidden";
    },
    subscribe(cb) {
      doc.addEventListener("visibilitychange", cb);
      return () => doc.removeEventListener("visibilitychange", cb);
    },
  };
}

/** What a {@link GameLoop} drives. */
export interface LoopTarget {
  /** Runs one frame of game logic for `dt` seconds. */
  advance(dt: number): void;
  /** Draws the result. */
  render?(): void;
}

/**
 * Runs `advance` and `render` every frame, pauses while the page is hidden, and
 * restarts the clock on resume so the hidden time never turns into one giant `dt`.
 *
 * @example
 * const loop = new GameLoop(scene);
 * loop.start();
 */
export class GameLoop {
  private handle = -1;
  private last = 0;
  private active = false;
  private unsubscribe: (() => void) | null = null;
  private readonly tick = (timestamp: number): void => {
    if (!this.active) return;
    const dt = (timestamp - this.last) / 1000;
    this.last = timestamp;
    this.target.advance(dt);
    if (this.target.render !== undefined) this.target.render();
    if (this.active) this.handle = this.host.request(this.tick);
  };

  constructor(
    private readonly target: LoopTarget,
    private readonly host: LoopHost = defaultLoopHost(),
    private readonly visibility: VisibilityHost | null = defaultVisibilityHost(),
  ) {}

  /** True between `start` and `stop`, including while paused by a hidden page. */
  get running(): boolean {
    return this.unsubscribe !== null;
  }

  /** True while frames are being scheduled. */
  get ticking(): boolean {
    return this.active;
  }

  /** Starts the loop. Does nothing when it is already running. */
  start(): void {
    if (this.unsubscribe !== null) return;
    this.unsubscribe = this.visibility !== null ? this.visibility.subscribe(() => this.onVisibility()) : () => undefined;
    if (this.visibility === null || !this.visibility.hidden) this.resume();
  }

  /** Stops the loop and releases the visibility listener. */
  stop(): void {
    this.suspend();
    if (this.unsubscribe !== null) this.unsubscribe();
    this.unsubscribe = null;
  }

  private onVisibility(): void {
    if (this.visibility === null) return;
    if (this.visibility.hidden) this.suspend();
    else this.resume();
  }

  private resume(): void {
    if (this.active) return;
    this.active = true;
    this.last = this.host.now();
    this.handle = this.host.request(this.tick);
  }

  private suspend(): void {
    if (!this.active) return;
    this.active = false;
    this.host.cancel(this.handle);
  }
}
