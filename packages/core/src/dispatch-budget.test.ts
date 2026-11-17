/**
 * Performance budget of `@griddle/core` (R7.1): a scene of 500 nodes x 4 components runs one
 * frame of update dispatch in at most 0.5 ms on desktop. `bench/dispatch.bench.ts` prints the
 * detailed numbers; this test fails the build when the budget is exceeded.
 */
import { describe, expect, it } from "vitest";
import { buildDispatchScene } from "./test-support";

function medianMs(frame: () => void, rounds = 15, perRound = 200): number {
  const samples: number[] = [];
  for (let r = 0; r < rounds; r++) {
    const t0 = performance.now();
    for (let i = 0; i < perRound; i++) frame();
    samples.push((performance.now() - t0) / perRound);
  }
  samples.sort((a, b) => a - b);
  return samples[samples.length >> 1]!;
}

describe("dispatch budget (R7.1)", () => {
  it("500 nodes x 4 components, all running update: at most 0.5 ms per frame", () => {
    const scene = buildDispatchScene(500, 4, false);
    for (let i = 0; i < 2000; i++) scene.advance(1 / 60); // let the optimizing compiler settle
    const ms = medianMs(() => scene.advance(1 / 60));
    console.log(`dispatch 500x4 (update on all 2000 components): ${ms.toFixed(4)} ms/frame (budget 0.5)`);
    expect(ms).toBeLessThanOrEqual(0.5);
  });

  it("with dev-mode isolation the budget still holds", () => {
    const scene = buildDispatchScene(500, 4, false);
    scene.dev = true;
    for (let i = 0; i < 2000; i++) scene.advance(1 / 60);
    const ms = medianMs(() => scene.advance(1 / 60));
    console.log(`dispatch 500x4 with try/catch: ${ms.toFixed(4)} ms/frame (budget 0.5)`);
    expect(ms).toBeLessThanOrEqual(0.5);
  });

  it("components that do not override a hook cost nothing: disabled and idle scenes are cheaper", () => {
    const mixed = buildDispatchScene(500, 4, true);
    const idle = buildDispatchScene(500, 4, true);
    for (const c of idle.allComponents()) c.enabled = false;
    for (let i = 0; i < 2000; i++) {
      mixed.advance(1 / 60);
      idle.advance(1 / 60);
    }
    const a = medianMs(() => mixed.advance(1 / 60));
    const b = medianMs(() => idle.advance(1 / 60));
    console.log(`mixed hooks: ${a.toFixed(4)} ms/frame, all disabled: ${b.toFixed(4)} ms/frame`);
    expect(a).toBeLessThanOrEqual(0.5);
    expect(b).toBeLessThanOrEqual(a);
  });
});
