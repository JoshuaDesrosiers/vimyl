/**
 * Performance budget of `@griddle/physics` (design, "Testing"): 200 dynamic bodies step in at most
 * 1 ms on desktop. `bench/physics.bench.ts` prints the detailed numbers; this test fails the build
 * when the budget is exceeded.
 *
 * Two loads: the bodies piling up (every body awake and touching others, the heaviest stretch of
 * a scene) and bodies that never settle (the same work every step). The figure is the median
 * frame of the stretch, the best of five repetitions, so a busy machine cannot fail the test
 * while slow code still does. A frame is the whole `scene.advance`: the adapter, the step and the
 * contact events. This file runs in the `perf` vitest project.
 *
 * Two more tests keep the figure honest. The "never settling" load must really never settle: when
 * it once did, the benchmark measured a scene that fell asleep within a few thousand frames, so its mean
 * depended on how many frames the run happened to fit (a fast machine reported 0.07 ms, a slow one
 * 0.7 to 1.6 ms, for the same code). The third test checks that the load is still awake and moving
 * after 3600 frames and that the frame cost has not drifted, and that the adapter adds at most half
 * of what Rapier's own step costs, a ratio that holds on any machine.
 */
import { describe, expect, it } from "vitest";
import { RigidBody } from "./rigid-body";
import { launchVelocity, loadBodies, type Load } from "./test-scenes";

/** The median frame time over `frames` frames after the Rapier objects exist, best of `repeats` runs (five: a run that meets a CPU throttling step or another process measures the machine, not the code). */
async function medianFrameMs(load: Load, frames: number, repeats = 5): Promise<number> {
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

describe("physics budget: the never-settling load stays a worst-case load", () => {
  const WINDOW = 300;
  const median = (xs: number[]): number => xs.slice().sort((a, b) => a - b)[xs.length >> 1]!;

  it("is still awake and moving after 3600 frames, its frame cost has not collapsed, and the adapter's share stays small", async () => {
    const { scene, physics } = await loadBodies(200, "perpetual");
    const world = physics!.world;
    // Rapier's own time per tick, measured around `world.step`; the rest of the frame is the adapter and the scripts.
    const orig = world.step.bind(world);
    let stepMs = 0;
    world.step = ((queue?: never) => {
      const t0 = performance.now();
      orig(queue);
      stepMs += performance.now() - t0;
    }) as typeof world.step;

    const window = (): { median: number; step: number; total: number } => {
      const times: number[] = [];
      stepMs = 0;
      for (let f = 0; f < WINDOW; f++) {
        const t0 = performance.now();
        scene.advance(1 / 60);
        times.push(performance.now() - t0);
      }
      return { median: median(times), step: stepMs / WINDOW, total: times.reduce((a, b) => a + b, 0) / WINDOW };
    };

    const first = window();
    for (let f = 0; f < 3000; f++) scene.advance(1 / 60);
    const last = window();
    const w = window();

    let asleep = 0;
    let moving = 0;
    for (let i = 0; i < 200; i++) {
      const b = scene.find(`b${i}`)!.get(RigidBody)!;
      if (b.__rb!.isSleeping()) asleep++;
      const l = launchVelocity(i);
      if (Math.hypot(b.velocity.x, b.velocity.y) > 0.1 * Math.hypot(l.x, l.y)) moving++;
    }
    const overhead = (w.total - w.step) / w.step;
    console.log(
      `physics perpetual: first ${first.median.toFixed(3)} ms, after 3600 frames ${last.median.toFixed(3)} ms; ` +
        `asleep ${asleep}, moving ${moving}; adapter overhead ${(overhead * 100).toFixed(0)}% of Rapier's step`,
    );
    expect(asleep).toBe(0);
    expect(moving).toBeGreaterThanOrEqual(150);
    // A scene that went to sleep would cost a tenth of the first window.
    expect(last.median).toBeGreaterThan(first.median * 0.4);
    expect(last.median).toBeLessThan(first.median * 4);
    expect(overhead).toBeLessThanOrEqual(0.5);
  }, 120_000);
});