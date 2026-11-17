/**
 * Zero steady-state allocation (R6.2, quality bar).
 *
 * Same harness as `@griddle/core`'s `alloc.test.ts` (`alloc-harness.ts`): after a warm-up, thousands of frames must not
 * grow V8's used heap beyond the noise of the measurement, and no garbage collection may run.
 * The scene is the HUD, rendered through the whole pipeline: scene -> draw list -> backend ->
 * post passes -> present, on both backends (the WebGL2 one runs on a recording fake, so this
 * measures every allocation Griddle's own code makes).
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ALLOC_BUDGET_BYTES as BUDGET_BYTES, measureAllocation, type AllocMeasure } from "../../core/src/alloc-harness";
import type { Backend } from "./backend";
import { fakeCanvas2D, fakeWebGL2 } from "./test-fakes";
import { loadForRender } from "./test-scenes";

const FRAMES = 4000;
/** Frames before measuring, so the optimizing compiler has finished (its work shows up as heap growth). */
const WARMUP = 8000;

/** Warms up, then measures up to five windows and keeps the best (see `alloc-harness.ts`). */
function measure(fn: () => void, warmup: number, frames: number): Promise<AllocMeasure> {
  return measureAllocation(fn, { warmup, frames });
}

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
