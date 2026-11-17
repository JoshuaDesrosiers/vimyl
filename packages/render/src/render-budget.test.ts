/**
 * Performance budget (R6.1): a 96x64 artboard with 50 nodes and 4 post passes takes at most 0.3 ms
 * of CPU per frame on desktop. `bench/render.bench.ts` prints the detailed numbers; this test
 * fails the build when the budget is exceeded.
 *
 * Two paths are measured: the Canvas2D backend (all of its work is CPU: rasterizing and the four
 * passes) and the WebGL2 backend on a fake context (Griddle's own JavaScript: draw list, buffer
 * upload, uniform setup; the GPU does the pixels). Both must fit.
 */
import { describe, expect, it } from "vitest";
import type { Backend } from "./backend";
import { fakeCanvas2D, fakeWebGL2 } from "./test-fakes";
import { budgetSceneSource, loadForRender } from "./test-scenes";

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

function frameTime(make: () => Backend): { ms: number; nodes: number; instances: number; passes: number } {
  const s = loadForRender(budgetSceneSource());
  const backend = make();
  s.assets.upload(backend);
  const frame = (): void => s.renderer.render(backend, s.scene, s.passes, 5);
  for (let i = 0; i < 3000; i++) frame();
  const ms = bestMs(frame);
  return { ms, nodes: s.scene.nodes.length - 2, instances: s.renderer.list.count, passes: s.passes.length };
}

/**
 * Measures up to three times, pausing between attempts, and keeps the best. A budget test must fail
 * when the code is slow, not when the machine is busy or throttled for a few seconds.
 */
async function bestFrameTime(make: () => Backend): Promise<ReturnType<typeof frameTime>> {
  let best = frameTime(make);
  for (let attempt = 1; attempt < 3 && best.ms > 0.3; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    const next = frameTime(make);
    if (next.ms < best.ms) best = next;
  }
  return best;
}

describe("render budget (R6.1)", () => {
  it("Canvas2D, 96x64, 50 nodes, 4 post passes: at most 0.3 ms per frame", async () => {
    const r = await bestFrameTime(() => {
      const f = fakeCanvas2D();
      f.ctx.recording = false;
      return f.backend;
    });
    console.log(`render canvas2d: ${r.ms.toFixed(4)} ms/frame (${r.nodes} nodes, ${r.instances} quads, ${r.passes} passes; budget 0.3 desktop)`);
    expect([r.nodes, r.passes]).toEqual([50, 4]);
    expect(r.ms).toBeLessThanOrEqual(0.3);
  });

  it("WebGL2 (JavaScript side), same scene: at most 0.3 ms per frame", async () => {
    const r = await bestFrameTime(() => {
      const f = fakeWebGL2();
      f.gl.recording = false;
      return f.backend;
    });
    console.log(`render webgl2 (JS side): ${r.ms.toFixed(4)} ms/frame (budget 0.3 desktop)`);
    expect(r.ms).toBeLessThanOrEqual(0.3);
  });
});
