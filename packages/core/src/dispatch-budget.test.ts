/**
 * Performance budget of `@griddle/core` (R7.1): a scene of 500 nodes x 4 components runs one
 * frame of update dispatch in at most 0.5 ms on desktop. It runs in the dedicated `perf` vitest
 * project (one file at a time). `bench/dispatch.bench.ts` prints the
 * detailed numbers; this test fails the build when the budget is exceeded.
 */
import { describe, expect, it } from "vitest";
import { buildDispatchScene } from "./test-support";

/**
 * The fastest of several rounds: what the code costs, not what a busy machine adds. A slow
 * implementation is slow in every round, so taking the minimum does not weaken the budget.
 */
function bestMs(frame: () => void, rounds = 40, perRound = 100): number {
  let best = Infinity;
  for (let r = 0; r < rounds; r++) {
    const t0 = performance.now();
    for (let i = 0; i < perRound; i++) frame();
    best = Math.min(best, (performance.now() - t0) / perRound);
  }
  return best;
}

/** Frames run before timing, so the optimizing compiler has settled. */
const WARMUP = 5000;

describe("dispatch budget (R7.1)", () => {
  it("500 nodes x 4 components, all running update: at most 0.5 ms per frame", () => {
    const scene = buildDispatchScene(500, 4, false);
    for (let i = 0; i < WARMUP; i++) scene.advance(1 / 60); // let the optimizing compiler settle
    const ms = bestMs(() => scene.advance(1 / 60));
    console.log(`dispatch 500x4 (update on all 2000 components): ${ms.toFixed(4)} ms/frame (budget 0.5)`);
    expect(ms).toBeLessThanOrEqual(0.5);
  });

  it("with dev-mode isolation the budget still holds", () => {
    const scene = buildDispatchScene(500, 4, false);
    scene.dev = true;
    for (let i = 0; i < WARMUP; i++) scene.advance(1 / 60);
    const ms = bestMs(() => scene.advance(1 / 60));
    console.log(`dispatch 500x4 with try/catch: ${ms.toFixed(4)} ms/frame (budget 0.5)`);
    expect(ms).toBeLessThanOrEqual(0.5);
  });

  it("components that do not override a hook cost nothing: disabled and idle scenes are cheaper", () => {
    const mixed = buildDispatchScene(500, 4, true);
    const idle = buildDispatchScene(500, 4, true);
    for (const n of idle.nodes) if (n !== null) for (const c of n.components) c.enabled = false;
    for (let i = 0; i < WARMUP; i++) {
      mixed.advance(1 / 60);
      idle.advance(1 / 60);
    }
    const a = bestMs(() => mixed.advance(1 / 60));
    const b = bestMs(() => idle.advance(1 / 60));
    console.log(`mixed hooks: ${a.toFixed(4)} ms/frame, all disabled: ${b.toFixed(4)} ms/frame`);
    expect(a).toBeLessThanOrEqual(0.5);
    expect(b).toBeLessThanOrEqual(a);
  });
});
