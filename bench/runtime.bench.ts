/**
 * Benchmarks for `@griddle/runtime` (spec `runtime-player`, R6.1).
 *
 * Budget: a whole player frame of a 96x64 artboard with 50 nodes and 4 post passes takes at most 0.3 ms of CPU on desktop
 * (1.5 ms on a mid-range phone), allocates nothing, and the player is ready quickly: time to the first frame of a precompiled
 * bundle (decode, scene, assets, backend, first draw) is reported here. `packages/runtime/src/runtime-budget.test.ts` enforces
 * the frame time and `packages/runtime/src/alloc.test.ts` the allocation rule; this file prints the numbers (one case is one
 * frame or one mount, so the mean is milliseconds). The backends are fakes: this is Griddle's own JavaScript.
 *
 * Run with `pnpm bench`.
 */
import { bench, describe } from "vitest";
import { budgetSceneSource } from "../packages/render/src/test-scenes";
import { decodeBundle, encodeBundle } from "../packages/runtime/src/bundle";
import { decodeContainer, encodeContainer } from "../packages/runtime/src/container";
import { planFit } from "../packages/runtime/src/fit";
import { tryMount } from "../packages/runtime/src/player";
import { compileSource } from "../packages/runtime/src/source";
import { testPage } from "../packages/runtime/src/test-support";
import { hudScripts, hudSource } from "../packages/runtime/src/test-hud";

const source = budgetSceneSource();
const compiled = compileSource(source);
if (!compiled.ok) throw new Error("the benchmark scene must compile");
const bytes = encodeBundle(compiled.bundle);

async function mounted(webgl2: boolean) {
  const t = testPage({ webgl2 });
  const r = await tryMount(t.container.element, bytes, t.options());
  if (!r.ok) throw new Error("mount");
  const canvas = t.canvases[0]!;
  if (canvas.ctx2d !== null) canvas.ctx2d.recording = false;
  if (canvas.gl !== null) canvas.gl.recording = false;
  return { t, player: r.player };
}

const canvas2d = await mounted(false);
const webgl2 = await mounted(true);

describe("one player frame, 50 nodes, 4 post passes (budget: <= 0.3 ms)", () => {
  bench("Canvas2D: loop callback, advance, a11y update, render", () => void canvas2d.t.loop.frame());
  bench("WebGL2 (fake context): loop callback, advance, a11y update, render", () => void webgl2.t.loop.frame());
});

describe("mounting a precompiled bundle (time to the first frame)", () => {
  bench("decode + scene + assets + backend + first draw (Canvas2D fake)", async () => {
    const t = testPage({ webgl2: false });
    const r = await tryMount(t.container.element, bytes, t.options());
    if (r.ok) r.player.destroy();
  });
  bench("... with .grd source instead (compile on load, development path)", async () => {
    const t = testPage({ webgl2: false });
    const r = await tryMount(t.container.element, source, t.options());
    if (r.ok) r.player.destroy();
  });
  bench("reference HUD with physics (Rapier world) from source", async () => {
    const t = testPage({ webgl2: false });
    const r = await tryMount(t.container.element, hudSource, t.options({ scripts: hudScripts }));
    if (r.ok) r.player.destroy();
  });
});

describe("the pieces", () => {
  const hudBundle = compileSource(hudSource, { scripts: hudScripts });
  if (!hudBundle.ok) throw new Error("hud");
  const hudBytes = encodeBundle(hudBundle.bundle);
  bench("decodeBundle, reference HUD", () => void decodeBundle(hudBytes));
  bench("encodeBundle, reference HUD", () => void encodeBundle(hudBundle.bundle));
  const value = { a: new Uint8Array(4096), b: new Uint32Array(256), c: [1, 2, 3] };
  const small = encodeContainer(value);
  bench("decodeContainer, 4 kB atlas + palette", () => void decodeContainer(small));
  let w = 100;
  bench("planFit (a resize)", () => void planFit("integer", w++ % 900, 600, 1.25, 96, 64));
});
