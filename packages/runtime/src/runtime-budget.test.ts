/**
 * Performance budget: a whole player frame (the loop callback, `scene.advance`, accessibility update, render with the 4 post
 * passes) of the 96x64, 50-node reference scene takes at most 0.3 ms of CPU on desktop (`quality-bar.md`). The backends are
 * the recording fakes of `@griddle/render`, so what is measured is Griddle's own JavaScript; real GPUs and browsers are covered
 * by `e2e/runtime-player.spec.ts` and `e2e/golden.spec.ts`. `bench/runtime.bench.ts` prints the detail.
 */
import { describe, expect, it } from "vitest";
import { budgetSceneSource } from "../../render/src/test-scenes";
import { tryMount, type Player } from "./player";
import { testPage, type TestPage } from "./test-support";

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

async function start(webgl2: boolean): Promise<{ t: TestPage; player: Player }> {
  const t = testPage({ webgl2 });
  const r = await tryMount(t.container.element, budgetSceneSource(), t.options());
  if (!r.ok) throw new Error(r.diagnostics.map((d) => d.message).join("\n"));
  const canvas = t.canvases[0]!;
  if (canvas.ctx2d !== null) canvas.ctx2d.recording = false;
  if (canvas.gl !== null) canvas.gl.recording = false;
  return { t, player: r.player };
}

describe("runtime budget", () => {
  for (const webgl2 of [false, true]) {
    it(`a whole frame on ${webgl2 ? "WebGL2" : "Canvas2D"} (fakes): 50 nodes, 4 post passes, at most 0.3 ms`, async () => {
      let best = Infinity;
      for (let attempt = 0; attempt < 3 && best > 0.3; attempt++) {
        if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 1000));
        const { t, player } = await start(webgl2);
        expect(player.kind).toBe(webgl2 ? "webgl2" : "canvas2d");
        expect(player.scene.nodes.length - 2).toBeGreaterThanOrEqual(50);
        for (let i = 0; i < 3000; i++) t.loop.frame();
        best = Math.min(best, bestMs(() => void t.loop.frame()));
        player.destroy();
      }
      console.log(`player frame, ${webgl2 ? "WebGL2 fake" : "Canvas2D fake"}, 96x64, 50 nodes, 4 post passes: ${best.toFixed(4)} ms/frame (budget 0.3)`);
      expect(best).toBeLessThanOrEqual(0.3);
    }, 60_000);
  }
});
