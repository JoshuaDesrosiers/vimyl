/**
 * Performance budget: the accessibility work of a frame (flash-guard scan and mirror sync of 50 mirrored nodes, nothing changed)
 * takes at most 0.1 ms of CPU on desktop, a third of the 0.3 ms frame budget of the quality bar. `bench/a11y.bench.ts` prints
 * the detailed numbers; this test fails the build when the budget is exceeded. The DOM is the fake one of `test-support.ts`:
 * what is measured is Griddle's own code (its comparisons, and the writes it decides to make).
 */
import { describe, expect, it } from "vitest";
import { budgetBody, loadA11y, type Loaded } from "./test-support";

/** The fastest of several rounds: what the code costs, not what a busy machine adds. */
function bestMs(frame: () => void, rounds = 60, perRound = 100): number {
  const samples: number[] = [];
  for (let r = 0; r < rounds; r++) {
    const t0 = performance.now();
    for (let i = 0; i < perRound; i++) frame();
    samples.push((performance.now() - t0) / perRound);
  }
  return Math.min(...samples);
}

function measure(t: Loaded, work: () => void): number {
  for (let i = 0; i < 3000; i++) work();
  return bestMs(work);
}

describe("a11y budget", () => {
  it("50 mirrored nodes, nothing changed: update() takes at most 0.1 ms", async () => {
    let best = Infinity;
    for (let attempt = 0; attempt < 3 && best > 0.1; attempt++) {
      if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 1000));
      const t = loadA11y(budgetBody());
      t.advance(3);
      expect(t.a11y.mirror.count).toBe(50);
      const writes = t.doc.writes;
      const ms = measure(t, () => {
        t.scene.advance(1 / 60);
        t.a11y.update();
      });
      // The frame includes scene.advance: measure it alone and subtract.
      const base = measure(t, () => t.scene.advance(1 / 60));
      expect(t.doc.writes).toBe(writes);
      best = Math.min(best, Math.max(0, ms - base));
    }
    console.log(`a11y.update(), 50 mirrored nodes, idle: ${best.toFixed(4)} ms/frame (budget 0.1)`);
    expect(best).toBeLessThanOrEqual(0.1);
  });

  it("every node moving every frame (worst case: 50 elements re-placed) is reported, and stays within the whole 0.3 ms frame", async () => {
    const t = loadA11y(budgetBody());
    t.advance(3);
    const nodes = Array.from({ length: 50 }, (_, i) => t.scene.find(`n${i}`)!);
    let k = 0;
    const ms = measure(t, () => {
      const d = k++ & 1 ? 1 : -1;
      for (const n of nodes) n.x += d;
      t.scene.advance(1 / 60);
      t.a11y.update();
    });
    const base = measure(t, () => {
      const d = k++ & 1 ? 1 : -1;
      for (const n of nodes) n.x += d;
      t.scene.advance(1 / 60);
    });
    const cost = Math.max(0, ms - base);
    console.log(`a11y.update(), 50 mirrored nodes all moving: ${cost.toFixed(4)} ms/frame (fake DOM; real style writes cost more, but only for what moved)`);
    expect(cost).toBeLessThanOrEqual(0.3);
  });
});
