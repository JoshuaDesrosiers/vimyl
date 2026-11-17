/** TEST-ONLY: a clock the test advances by hand. */
import type { Clock } from "./clock";

/** A clock for tests: time moves only when `advance` is called, and frames run then. */
export class ManualClock implements Clock {
  private t = 0;
  private queue: (() => void)[] = [];

  now(): number {
    return this.t;
  }

  frame(fn: () => void): () => void {
    this.queue.push(fn);
    return () => {
      const i = this.queue.indexOf(fn);
      if (i >= 0) this.queue.splice(i, 1);
    };
  }

  /** Moves time forward by `ms` and runs the frames that were waiting (those they schedule wait for the next call). */
  advance(ms: number): void {
    this.t += ms;
    const run = this.queue;
    this.queue = [];
    for (const fn of run) fn();
  }

  /** The number of frames waiting. */
  get pending(): number {
    return this.queue.length;
  }
}
