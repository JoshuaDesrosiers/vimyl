/**
 * Performance budget of `@griddle/physics` (design, "Testing"): 200 dynamic bodies step in at most
 * 1 ms on desktop. `bench/physics.bench.ts` prints the detailed numbers; this test fails the build
 * when the budget is exceeded.
 *
 * Two loads: the bodies piling up (every body awake and touching others, the heaviest stretch of
 * a scene) and bodies that never settle (the same work every step). The figure is the median
 * frame of the stretch, the best of three repetitions, so a busy machine cannot fail the test
 * while slow code still does. A frame is the whole `scene.advance`: the adapter, the step and the
 * contact events. This file runs in the `perf` vitest project.
 */
import { describe, expect, it } from "vitest";
import { loadBodies, type Load } from "./test-scenes";

/** The median frame time over `frames` frames after the Rapier objects exist, best of `repeats` runs. */
async function medianFrameMs(load: Load, frames: number, repeats = 3): Promise<number> {
  let best = Infinity;
  for (let r = 0; r < repeats; r++) {
    const { scene, physics } = await loadBodies(200, load);
    expect(physics!.bodyCount).toBeGreaterThanOrEqual(200);
    const times: number[] = [];
    for (let f = 0; f < frames; f++) {
      const t0 = performance.now();
      scene.advance(1 / 60);
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    best = Math.min(best, times[times.length >> 1]!);
    physics!.dispose();
  }
  return best;
}

describe("physics budget: 200 dynamic bodies step in at most 1 ms (desktop)", () => {
  it("piling up: the median of the first 120 frames, the impact included", async () => {
    const ms = await medianFrameMs("piling", 120);
    console.log(`physics 200 bodies piling: ${ms.toFixed(3)} ms/frame (budget 1)`);
    expect(ms).toBeLessThanOrEqual(1);
  }, 60_000);

  it("never settling: the median of 300 frames", async () => {
    const ms = await medianFrameMs("perpetual", 300);
    console.log(`physics 200 bodies, all awake: ${ms.toFixed(3)} ms/frame (budget 1)`);
    expect(ms).toBeLessThanOrEqual(1);
  }, 60_000);
});
