/**
 * Zero steady-state allocation (R6.2, quality bar).
 *
 * Same method as `@griddle/core`'s `alloc.test.ts`: after a warm-up, thousands of frames must not
 * grow V8's used heap beyond the noise of the measurement, and no garbage collection may run.
 * The scene is the HUD, rendered through the whole pipeline: scene -> draw list -> backend ->
 * post passes -> present, on both backends (the WebGL2 one runs on a recording fake, so this
 * measures every allocation Griddle's own code makes).
 */
import { readFileSync } from "node:fs";
import { PerformanceObserver } from "node:perf_hooks";
import { getHeapStatistics } from "node:v8";
import { describe, expect, it } from "vitest";
import type { Backend } from "./backend";
import { fakeCanvas2D, fakeWebGL2 } from "./test-fakes";
import { loadForRender } from "./test-scenes";

function takeRecords(observer: PerformanceObserver): number {
  return (observer as unknown as { takeRecords(): unknown[] }).takeRecords().length;
}

interface Measure {
  bytes: number;
  gcs: number;
}

/** Heap growth and GC count over `frames` frames, after the frames the caller already ran as warm-up. */
async function window(fn: () => void, frames: number): Promise<Measure> {
  let gcs = 0;
  const observer = new PerformanceObserver((list) => {
    gcs += list.getEntries().length;
  });
  observer.observe({ entryTypes: ["gc"] });
  await new Promise((r) => setTimeout(r, 20));
  gcs = 0;
  takeRecords(observer);
  const c0 = getHeapStatistics().used_heap_size;
  const c1 = getHeapStatistics().used_heap_size;
  const noise = c1 - c0;
  const before = getHeapStatistics().used_heap_size;
  for (let i = 0; i < frames; i++) fn();
  const after = getHeapStatistics().used_heap_size;
  await new Promise((r) => setTimeout(r, 20));
  gcs += takeRecords(observer);
  observer.disconnect();
  return { bytes: after - before - Math.max(0, noise), gcs };
}

/**
 * Warms up, then measures up to three windows and keeps the best one. A per-frame allocation
 * shows in every window; the test runner's own timers and messages (which allocate a little on
 * the same heap) do not, so the best window is the honest one.
 */
async function measure(fn: () => void, warmup: number, frames: number): Promise<Measure> {
  for (let i = 0; i < warmup; i++) fn();
  let best: Measure | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const m = await window(fn, frames);
    if (best === null || m.bytes < best.bytes) best = m;
    if (m.gcs === 0 && m.bytes < BUDGET_BYTES) return m;
  }
  return best!;
}

/** More than this many bytes over the window is a per-frame allocation (16 bytes a frame would be 64 kB). */
const BUDGET_BYTES = 8 * 1024;
const FRAMES = 4000;
/** Frames before measuring, so the optimizing compiler has finished (its work shows up as heap growth). */
const WARMUP = 8000;
function quiet2D(): Backend {
  const { backend, ctx } = fakeCanvas2D();
  ctx.recording = false;
  return backend;
}

const hudSource = readFileSync(new URL("../../../examples/hud.grd", import.meta.url), "utf8");

function pipeline(make: () => Backend, enableAll: boolean) {
  const s = loadForRender(hudSource);
  const backend = make();
  s.assets.upload(backend);
  backend.resize(480, 320, 1);
  const passes = enableAll
    ? [...s.passes, ...loadForRender(readFileSync(new URL("../test/golden/post.grd", import.meta.url), "utf8")).passes]
    : s.passes;
  return () => {
    s.scene.advance(1 / 60);
    s.renderer.render(backend, s.scene, passes, 5);
  };
}

describe("steady-state rendering allocates nothing (R6.2)", () => {
  it("Canvas2D: HUD scene, scanlines + palette lock", async () => {
    const m = await measure(pipeline(() => quiet2D(), false), WARMUP, FRAMES);
    expect(m.gcs).toBe(0);
    expect(m.bytes).toBeLessThan(BUDGET_BYTES);
  });

  it("Canvas2D: HUD scene with all four post passes", async () => {
    const m = await measure(pipeline(() => quiet2D(), true), WARMUP, FRAMES);
    expect(m.gcs).toBe(0);
    expect(m.bytes).toBeLessThan(BUDGET_BYTES);
  });

  it("WebGL2: HUD scene with all four post passes", async () => {
    const m = await measure(
      pipeline(() => {
        const { backend, gl } = fakeWebGL2();
        gl.recording = false;
        return backend;
      }, true),
      WARMUP,
      FRAMES,
    );
    expect(m.gcs).toBe(0);
    expect(m.bytes).toBeLessThan(BUDGET_BYTES);
  });

  it("the harness detects a per-frame allocation", async () => {
    const keep: object[] = [];
    let n = 0;
    const m = await measure(
      () => {
        keep.push({ n: n++ });
        if (keep.length > 1000) keep.length = 0;
      },
      WARMUP,
      FRAMES,
    );
    expect(m.bytes > BUDGET_BYTES || m.gcs > 0).toBe(true);
  });
});
