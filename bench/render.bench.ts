/**
 * Benchmarks for `@griddle/render` (spec `render-backends`, requirements R6.1 and R6.2).
 *
 * Budget: a 96x64 artboard with 50 nodes and 4 post passes takes at most 0.3 ms of CPU per frame
 * on desktop (1.5 ms on a mid-range phone), and steady-state rendering allocates nothing.
 * `packages/render/src/render-budget.test.ts` enforces the time budget and
 * `packages/render/src/alloc.test.ts` the zero-allocation rule; this file prints the numbers
 * (vitest reports mean, p99 and ops/s per case; one case is one frame, so the mean is
 * milliseconds per frame). Heap growth per frame is printed once when the file loads.
 *
 * The WebGL2 cases run on a recording fake context: they measure Griddle's own JavaScript (draw
 * list, buffer upload, uniform setup); the GPU does the pixels. `e2e/golden.spec.ts` measures
 * real browsers.
 *
 * Run with `pnpm bench`.
 */
import { getHeapStatistics } from "node:v8";
import { bench, describe } from "vitest";
import { expandNineSlice, MAX_PIECES, PIECE_STRIDE } from "../packages/render/src/nine-slice";
import { DrawList } from "../packages/render/src/draw-list";
import { getPostPass, DitherVignettePass, OutlinePass, PaletteLockPass, ScanlinesPass } from "../packages/render/src/post";
import { rasterize } from "../packages/render/src/raster";
import { fakeCanvas2D, fakeWebGL2 } from "../packages/render/src/test-fakes";
import { budgetSceneSource, loadForRender } from "../packages/render/src/test-scenes";
import { LUT_WIDTH, PASS_INTS, type Backend } from "../packages/render/src/backend";

const scene = loadForRender(budgetSceneSource());
if (scene.scene.nodes.length - 2 !== 50 || scene.passes.length !== 4) throw new Error("the benchmark scene must have 50 nodes and 4 passes");

function canvas2d(): Backend {
  const f = fakeCanvas2D();
  f.ctx.recording = false;
  scene.assets.upload(f.backend);
  return f.backend;
}

function webgl2(): Backend {
  const f = fakeWebGL2();
  f.gl.recording = false;
  scene.assets.upload(f.backend);
  return f.backend;
}

/** Heap bytes per frame over a long run, after warm-up. Printed, not asserted. */
function allocationPerFrame(name: string, frame: () => void): void {
  for (let i = 0; i < 10000; i++) frame();
  const a = getHeapStatistics().used_heap_size;
  const noise = getHeapStatistics().used_heap_size - a;
  // Best of three windows: a per-frame allocation shows in all of them, runtime noise does not.
  let best = Infinity;
  for (let w = 0; w < 3; w++) {
    const before = getHeapStatistics().used_heap_size;
    for (let i = 0; i < 4000; i++) frame();
    const after = getHeapStatistics().used_heap_size;
    best = Math.min(best, Math.max(0, after - before - noise) / 4000);
  }
  console.log(`render allocation, ${name}: ${best.toFixed(2)} bytes/frame (budget 0)`);
}

const c2d = canvas2d();
const gl = webgl2();
const frameC2d = (): void => scene.renderer.render(c2d, scene.scene, scene.passes, 5);
const frameGl = (): void => scene.renderer.render(gl, scene.scene, scene.passes, 5);
allocationPerFrame("canvas2d", frameC2d);
allocationPerFrame("webgl2 (JS side)", frameGl);

describe("one frame: 96x64, 50 nodes, 4 post passes (budget: <= 0.3 ms desktop, <= 1.5 ms phone)", () => {
  bench("Canvas2D: draw list + raster + 4 CPU passes + present", frameC2d);
  bench("WebGL2 (JS side): draw list + 1 instanced draw + 4 pass draws + blit", frameGl);
  bench("Canvas2D, no post passes", () => scene.renderer.render(c2d, scene.scene, [], 5));
  bench("WebGL2 (JS side), no post passes", () => scene.renderer.render(gl, scene.scene, [], 5));
});

describe("stages of a Canvas2D frame", () => {
  const list = scene.renderer.list;
  scene.renderer.draw(scene.scene);
  const atlas = scene.assets.atlas;
  const out = new Uint32Array(96 * 64);
  bench("scene -> draw list (50 nodes, 122 quads)", () => scene.renderer.draw(scene.scene));
  bench("raster the draw list", () => rasterize(list, atlas.data, atlas.width, scene.assets.lut, out, 96, 64));
  const src = new Uint32Array(96 * 64).fill(0xff2c1c1a);
  const dst = new Uint32Array(96 * 64);
  const u = new Int32Array(PASS_INTS);
  for (const pass of [new ScanlinesPass(0.2), new DitherVignettePass(0.7, 0.6, 0xff000000), new PaletteLockPass(0), new OutlinePass(0xff2c1c1a, 0xffffffff)]) {
    const def = getPostPass(pass.name)!;
    u.set(pass.uniforms());
    bench(`CPU pass: ${pass.name}`, () => def.cpu(src, dst, 96, 64, u, scene.assets.lut));
  }
});

describe("geometry and uploads", () => {
  const pieces = new Float32Array(MAX_PIECES * PIECE_STRIDE);
  const rule = { top: 2, right: 2, bottom: 2, left: 2, tile: false };
  bench("nine-slice expansion (cold; the renderer caches it per node)", () => {
    expandNineSlice(pieces, rule, 8, 8, 62, 20);
  });
  const f = fakeWebGL2();
  f.gl.recording = false;
  scene.assets.upload(f.backend);
  const row = new Uint32Array(LUT_WIDTH);
  bench("palette swap: one LUT row (WebGL2 fake: one texSubImage2D)", () => f.backend.setPalette(0, row));
  const texel = Uint8Array.of(3);
  bench("paint one pixel (WebGL2 fake: one texSubImage2D)", () => f.backend.patchAtlas(2, 2, 1, 1, texel));
  const big = new DrawList(4096);
  bench("DrawList: 1000 solid quads", () => {
    big.clear();
    for (let i = 0; i < 1000; i++) big.solid(i & 63, i & 31, 1, 1, 0, 1);
  });
});
