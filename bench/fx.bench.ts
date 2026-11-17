/**
 * Benchmarks for `@griddle/fx` (spec `fx-post-camera`, requirement R6).
 *
 * Budget: 500 live particles and 4 post passes add at most 0.3 ms per frame on desktop, and effects allocate nothing in steady
 * state. `packages/fx/src/fx-budget.test.ts` enforces the time budget and `packages/fx/src/alloc.test.ts` the allocation rule;
 * this file prints the numbers (vitest reports mean, p99 and ops/s per case; one case is one frame, so the mean is milliseconds
 * per frame).
 *
 * Run with `pnpm bench`.
 */
import { bench, describe } from "vitest";
import { fakeCanvas2D, fakeWebGL2 } from "../packages/render/src/test-fakes";
import { budgetSceneSource } from "../packages/render/src/test-scenes";
import { renderCameraTargets } from "../packages/fx/src/camera-target";
import { BURST_COLOR, BURST_COUNT, BURST_GRAVITY, BURST_LIFE, BURST_SPEED, BURST_X, BURST_Y, ParticlePool } from "../packages/fx/src/particles";
import { Rng } from "../packages/fx/src/rng";
import { loadFx } from "../packages/fx/src/test-support";
import type { Backend } from "../packages/render/src/backend";

const dt = 1 / 60;

function scene(particles: number, make: () => Backend) {
  const s = loadFx(`griddle 1\n${budgetSceneSource().replace(/^griddle 1\n/, "")}`);
  const backend = make();
  s.assets.upload(backend);
  const p = new Float64Array(7);
  p[BURST_X] = 48;
  p[BURST_Y] = 32;
  p[BURST_COUNT] = 50;
  p[BURST_SPEED] = 30;
  p[BURST_LIFE] = 1e6;
  p[BURST_GRAVITY] = 0;
  p[BURST_COLOR] = "y".charCodeAt(0);
  for (let i = 0; i < particles; i += 50) s.fx.pool.burst(s.fx.rng, p);
  for (let i = 0; i < s.fx.pool.count; i++) {
    s.fx.pool.vx[i] = s.fx.pool.vx[i]! * 0.001;
    s.fx.pool.vy[i] = s.fx.pool.vy[i]! * 0.001;
  }
  return { s, backend, frame: (): void => (s.scene.advance(dt), s.renderer.render(backend, s.scene, s.fx.passes(), 5)) };
}

const canvas2d = (): Backend => {
  const f = fakeCanvas2D();
  f.ctx.recording = false;
  return f.backend;
};
const webgl2 = (): Backend => {
  const f = fakeWebGL2();
  f.gl.recording = false;
  return f.backend;
};

describe("one frame: advance + particles + 4 post passes + backend (budget: particles add <= 0.3 ms)", () => {
  const none = scene(0, canvas2d);
  const some = scene(500, canvas2d);
  const glNone = scene(0, webgl2);
  const glSome = scene(500, webgl2);
  bench("Canvas2D, 0 particles", none.frame);
  bench("Canvas2D, 500 particles", some.frame);
  bench("WebGL2 (JS side), 0 particles", glNone.frame);
  bench("WebGL2 (JS side), 500 particles", glSome.frame);
});

describe("pieces", () => {
  const pool = new ParticlePool();
  const rng = new Rng(3);
  const p = Float64Array.of(48, 32, 64, 40, 0.5, 150, 121);
  bench("emit a burst of 64 particles", () => {
    pool.clear();
    pool.burst(rng, p);
  });
  const live = new ParticlePool();
  for (let i = 0; i < 8; i++) live.burst(rng, Float64Array.of(48, 32, 64, 40, 1e6, 0, 121));
  bench("step 512 particles", () => live.step(dt));
  const hud = scene(500, canvas2d);
  bench("fx.passes(): collect and fill the 4 passes", () => void hud.s.fx.passes());
  const mini = loadFx(`griddle 1\n${budgetSceneSource().replace(/^griddle 1\n/, "").replace(/\}\n$/, "  camera mini { Camera { width: 48  height: 32 }  Scanlines { } }\n}\n")}`);
  const target = renderCameraTargets(mini.fx);
  if (target.length !== 1 || target[0]!.w !== 48) throw new Error("the benchmark needs one extra camera");
  bench("extra camera (48x32 + Scanlines): draw, raster, pass", () => void renderCameraTargets(mini.fx, target));
});

