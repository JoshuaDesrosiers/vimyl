/**
 * TEST-ONLY harness for the zero-steady-state-allocation checks, shared by the packages
 * (`@griddle/core`, `@griddle/render`, `@griddle/physics`).
 *
 * The check watches V8's heap: after a warm-up, thousands of frames must not grow the used
 * heap beyond the noise of the measuring call itself, and no garbage collection may run
 * during the window (a collector run means something allocated). `process.memoryUsage()` is
 * avoided because it allocates more than `v8.getHeapStatistics()`.
 *
 * Robustness under load: the optimizing compiler, the test runner's own timers and messages,
 * and other workers all allocate on or near the same heap. A real per-frame allocation shows
 * in **every** window; noise shows in some. So the harness warms up, then measures several
 * windows (a short pause and a little more warm-up between them) and reports the best one.
 * The budget itself is never relaxed.
 */
import { PerformanceObserver } from "node:perf_hooks";
import { getHeapStatistics } from "node:v8";

/** Heap growth and garbage collections seen in one measurement window. */
export interface AllocMeasure {
  /** Bytes the used heap grew, minus the cost of taking the two readings. */
  bytes: number;
  /** Garbage collections that ran during the window. */
  gcs: number;
  /** How many windows were measured before this result was chosen. */
  windows: number;
}

/** Options of {@link measureAllocation}. */
export interface AllocOptions {
  /** Frames to run before the first window, so the optimizing compiler has finished. Default 20000. */
  warmup?: number;
  /** Frames per window. Default 5000. */
  frames?: number;
  /** Most windows to measure. A passing window ends the search early. Default 5. */
  windows?: number;
  /** Heap growth that counts as a per-frame allocation. Default {@link ALLOC_BUDGET_BYTES}. */
  budgetBytes?: number;
}

/** More than this many bytes over thousands of frames is a per-frame allocation (a 16-byte object per frame is 80 kB). */
export const ALLOC_BUDGET_BYTES = 8 * 1024;

/** `takeRecords` exists on Node's PerformanceObserver but is missing from the typings. */
function takeRecords(observer: PerformanceObserver): number {
  return (observer as unknown as { takeRecords(): unknown[] }).takeRecords().length;
}

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** One window: heap growth and GC count over `frames` calls of `fn`. */
async function window(fn: () => void, frames: number): Promise<{ bytes: number; gcs: number }> {
  let gcs = 0;
  const observer = new PerformanceObserver((list) => {
    gcs += list.getEntries().length;
  });
  observer.observe({ entryTypes: ["gc"] });
  await pause(20);
  gcs = 0;
  takeRecords(observer);
  // Calibrate: what does taking two readings back to back cost?
  const c0 = getHeapStatistics().used_heap_size;
  const c1 = getHeapStatistics().used_heap_size;
  const noise = c1 - c0;
  const before = getHeapStatistics().used_heap_size;
  for (let i = 0; i < frames; i++) fn();
  const after = getHeapStatistics().used_heap_size;
  await pause(20);
  gcs += takeRecords(observer);
  observer.disconnect();
  return { bytes: after - before - Math.max(0, noise), gcs };
}

/** Result of {@link measureAllocationRate}. */
export interface AllocRate {
  /** The least bytes allocated per call, over the windows no collection ran in. `NaN` when every window had one. */
  perCall: number;
  /** Windows without a collection, out of the ones measured. */
  clean: number;
  measured: number;
}

/**
 * Bytes allocated per call of `fn`, for code that allocates a little on purpose (Rapier's wasm
 * bindings, for example) so that the zero-allocation check cannot be used. Heap growth only means
 * something when no collection ran, because a collection frees what the window allocated. So the
 * windows are short (a few hundred calls, below the size of the young generation), the ones in
 * which a collection ran are thrown away, and the smallest of the rest is the answer.
 *
 * @example
 * const { perCall } = await measureAllocationRate(() => world.step(1 / 60));
 */
export async function measureAllocationRate(
  fn: () => void,
  options: { warmup?: number; frames?: number; windows?: number; clean?: number } = {},
): Promise<AllocRate> {
  const warmup = options.warmup ?? 4000;
  const frames = options.frames ?? 400;
  const windows = options.windows ?? 40;
  const wanted = options.clean ?? 5;
  for (let i = 0; i < warmup; i++) fn();
  let best = Infinity;
  let clean = 0;
  let measured = 0;
  while (measured < windows && clean < wanted) {
    measured++;
    const m = await window(fn, frames);
    if (m.gcs === 0) {
      clean++;
      best = Math.min(best, Math.max(0, m.bytes) / frames);
    }
  }
  return { perCall: clean === 0 ? Number.NaN : best, clean, measured };
}

/**
 * Runs `fn` as warm-up, then measures up to `windows` windows of `frames` calls and returns the
 * first clean one (no GC, under budget), or the one with the least growth when none is clean.
 *
 * @example
 * const m = await measureAllocation(() => scene.advance(1 / 60));
 * expect(m.gcs).toBe(0);
 * expect(m.bytes).toBeLessThan(ALLOC_BUDGET_BYTES);
 */
export async function measureAllocation(fn: () => void, options: AllocOptions = {}): Promise<AllocMeasure> {
  const warmup = options.warmup ?? 20000;
  const frames = options.frames ?? 5000;
  const windows = Math.max(1, options.windows ?? 5);
  const budget = options.budgetBytes ?? ALLOC_BUDGET_BYTES;
  for (let i = 0; i < warmup; i++) fn();
  let best: AllocMeasure | null = null;
  for (let attempt = 1; attempt <= windows; attempt++) {
    const m = await window(fn, frames);
    const result: AllocMeasure = { bytes: m.bytes, gcs: m.gcs, windows: attempt };
    const clean = m.gcs === 0 && m.bytes < budget;
    if (clean) return result;
    // Prefer a window without collections, then the smaller growth.
    if (best === null || (m.gcs === 0 ? best.gcs !== 0 || m.bytes < best.bytes : best.gcs !== 0 && m.bytes < best.bytes)) best = result;
    // Give the compiler and the runner's timers a moment, and keep the code hot.
    await pause(50);
    for (let i = 0; i < Math.min(warmup, 2000); i++) fn();
  }
  return { bytes: best!.bytes, gcs: best!.gcs, windows };
}
