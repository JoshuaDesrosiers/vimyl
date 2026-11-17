/**
 * Performance budget (R6.1): 500 live particles and 4 post passes add at most 0.3 ms per frame on desktop.
 * `bench/fx.bench.ts` prints the detailed numbers; this test fails the build when the budget is exceeded.
 *
 * The frame is the whole thing a host does: `scene.advance`, the particle step, the draw list with the particles in it, the
 * post passes (collected from the components) and the backend. It is measured on the Canvas2D backend (all of its work is
 * CPU: the raster and the four passes) and on the WebGL2 backend with a fake context (Griddle's own JavaScript; the GPU
 * does the pixels). "Add" is the difference to the same frame with no particles: the 4 post passes are in both, the
 * particles are the difference; the absolute time is reported and must fit the render budget too.
 */
import { describe, expect, it } from "vitest";
import { fakeCanvas2D, fakeWebGL2 } from "../../render/src/test-fakes";
import { budgetSceneSource } from "../../render/src/test-scenes";
import { loadFx, type Loaded } from "./test-support";
import { BURST_COLOR, BURST_COUNT, BURST_GRAVITY, BURST_LIFE, BURST_SPEED, BURST_X, BURST_Y } from "./particles";
import type { Backend } from "@griddle/render";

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

function setup(make: () => Backend, particles: number): { ms: number; passes: number; live: number; quads: number } {
  const s: Loaded = loadFx(`griddle 1\n${budgetSceneSource().replace(/^griddle 1\n/, "")}`);
  const backend = make();
  s.assets.upload(backend);
  const p = new Float64Array(7);
  p[BURST_X] = 48;
  p[BURST_Y] = 32;
  p[BURST_COUNT] = 50;
  p[BURST_SPEED] = 30;
  p[BURST_LIFE] = 1e6; // they stay alive for the whole measurement
  p[BURST_GRAVITY] = 0;
  p[BURST_COLOR] = "y".charCodeAt(0);
  for (let i = 0; i < particles; i += 50) s.fx.pool.burst(s.fx.rng, p);
  // Keep the cloud inside the picture: a particle that flew off still costs the same, but a visible one is the honest case.
  for (let i = 0; i < s.fx.pool.count; i++) {
    s.fx.pool.vx[i] = s.fx.pool.vx[i]! * 0.001;
    s.fx.pool.vy[i] = s.fx.pool.vy[i]! * 0.001;
  }
  const frame = (): void => {
    s.scene.advance(1 / 60);
    s.renderer.render(backend, s.scene, s.fx.passes(), 5);
  };
  for (let i = 0; i < 3000; i++) frame();
  const passes = s.fx.passes().length;
  return { ms: bestMs(frame), passes, live: s.fx.pool.count, quads: s.renderer.list.count };
}

/** Up to three attempts, pausing between them, and the best of each side: a budget test must fail when the code is slow, not when the machine is busy. */
async function added(make: () => Backend): Promise<{ with: number; without: number; delta: number; live: number; passes: number; quads: number }> {
  let best = { with: Infinity, without: Infinity, delta: Infinity, live: 0, passes: 0, quads: 0 };
  for (let attempt = 0; attempt < 3 && best.delta > 0.3; attempt++) {
    if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 1000));
    const base = setup(make, 0);
    const full = setup(make, 500);
    const delta = Math.max(0, full.ms - base.ms);
    if (delta < best.delta) best = { with: full.ms, without: base.ms, delta, live: full.live, passes: full.passes, quads: full.quads };
  }
  return best;
}

describe("fx budget (R6.1)", () => {
  it("Canvas2D: 500 particles + 4 post passes add at most 0.3 ms per frame", async () => {
    const r = await added(() => {
      const f = fakeCanvas2D();
      f.ctx.recording = false;
      return f.backend;
    });
    console.log(`fx canvas2d: ${r.with.toFixed(4)} ms/frame with ${r.live} particles and ${r.passes} passes, ${r.without.toFixed(4)} without particles: +${r.delta.toFixed(4)} ms (budget +0.3), ${r.quads} quads`);
    expect([r.live, r.passes]).toEqual([500, 4]);
    expect(r.delta).toBeLessThanOrEqual(0.3);
    expect(r.with).toBeLessThanOrEqual(0.3 + 0.3);
  });

  it("WebGL2 (JavaScript side): the same, at most 0.3 ms per frame added", async () => {
    const r = await added(() => {
      const f = fakeWebGL2();
      f.gl.recording = false;
      return f.backend;
    });
    console.log(`fx webgl2 (JS side): ${r.with.toFixed(4)} ms/frame with ${r.live} particles and ${r.passes} passes, ${r.without.toFixed(4)} without: +${r.delta.toFixed(4)} ms (budget +0.3)`);
    expect(r.delta).toBeLessThanOrEqual(0.3);
  });
});

