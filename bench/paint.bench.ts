/**
 * Benchmarks for painting and importing (spec `editor-paint`, requirements R5 and R6; `quality-bar.md`: editor input-to-paint of a
 * pencil stroke <= 16 ms).
 *
 * Budgets:
 *
 * - one frame of a pencil stroke (three pointer samples, one atlas patch, a redraw of the 96x64, 50-node, 4-pass scene): <= 4 ms of
 *   JavaScript, which leaves most of the 16 ms frame to the browser. `apps/editor/src/paint/paint-budget.test.ts` enforces it on the
 *   real stage controller;
 * - a flood fill of a 256 x 256 sprite: <= 5 ms in every shape (R6.2), enforced there too.
 *
 * This file prints the numbers (vitest reports mean, p99 and ops/s; one case is one frame or one fill, so the mean is milliseconds).
 * The import cases show what the worker spends on a 256 x 256 PNG and an Aseprite file. Run with `pnpm bench`.
 */
import { bench, describe } from "vitest";
import { Gesture, type GestureConfig } from "../apps/editor/src/paint/gesture";
import { floodFill } from "../apps/editor/src/paint/fill";
import { CharIndex, gridOf } from "../apps/editor/src/paint/pixels";
import { Stroke } from "../apps/editor/src/paint/stroke";
import { importFile } from "../apps/editor/src/import/import-core";
import { encodeAseprite, encodePng } from "../apps/editor/src/import/test-files";
import { fakeCanvas2D } from "../packages/render/src/test-fakes";
import { budgetSceneSource, loadForRender } from "../packages/render/src/test-scenes";

const scene = loadForRender(budgetSceneSource());
const f = fakeCanvas2D();
f.ctx.recording = false;
scene.assets.upload(f.backend);

// The `orb` sprite of the budget scene is painted; 16 nodes draw it.
const orb = scene.file.decls.find((d) => d.kind === "sprite" && d.name === "orb");
if (orb === undefined || orb.kind !== "sprite") throw new Error("the benchmark scene must have the orb sprite");
const entry = scene.assets.sprite("orb")!;
const index = new CharIndex(scene.assets.palettes[entry.slot]!);
const ox = entry.frames[0]!;
const oy = entry.frames[1]!;
const sink = { patch: (x: number, y: number, w: number, h: number, data: Uint8Array) => f.backend.patchAtlas(ox + x, oy + y, w, h, data) };
const cfg: GestureConfig = { tool: "pencil", erase: false, color: "r".charCodeAt(0), transparent: ".".charCodeAt(0), mirrorX: false, mirrorY: false, rectFilled: false, shift: false, last: null };
const colors = ["r", "y", "g", "c"].map((c) => c.charCodeAt(0));

describe("a frame of a pencil stroke (budget: <= 4 ms of editor JavaScript)", () => {
  const grid = gridOf(orb, 0)!;
  const stroke = new Stroke(grid, index);
  let n = 0;
  const frame = (render: boolean): void => {
    // Three samples a frame over the 8 x 8 sprite, another color every 22 frames so the pixels keep changing.
    const g = new Gesture(stroke, (x, y) => ({ x: x & 7, y: y & 7 }), { ...cfg, color: colors[(n / 22) & 3]! });
    const k = (n * 3) & 63;
    g.down({ x: k & 7, y: k >> 3 });
    g.move({ x: (k + 1) & 7, y: (k + 1) >> 3 });
    g.move({ x: (k + 2) & 7, y: (k + 2) >> 3 });
    n++;
    stroke.flush(sink);
    stroke.reset();
    stroke.flush(sink);
    if (render) scene.renderer.render(f.backend, scene.scene, scene.passes, 5);
  };
  bench("3 samples + atlas patch + full frame (Canvas2D: draw list, raster, 4 CPU passes)", () => frame(true));
  bench("3 samples + atlas patch (no redraw)", () => frame(false));
  bench("Stroke.set, one pixel", () => {
    stroke.set(n & 7, (n >> 3) & 7, colors[n & 3]!);
    n++;
  });
});

describe("flood fill, 256 x 256 (budget: <= 5 ms)", () => {
  const N = 256;
  const none = (): void => undefined;
  const one = new Uint16Array(N * N).fill(46);
  const snake = new Uint16Array(N * N).fill(46);
  for (let y = 1; y < N; y += 2) for (let x = 0; x < N; x++) snake[y * N + x] = 107;
  for (let y = 1; y < N; y += 2) snake[y * N + (((y >> 1) & 1) === 0 ? N - 1 : 0)] = 46;
  const comb = new Uint16Array(N * N).fill(46);
  for (let x = 1; x < N; x += 2) for (let y = 1; y < N; y++) comb[y * N + x] = 107;
  const work = new Uint16Array(N * N);
  bench("one region (65536 pixels)", () => {
    work.set(one);
    floodFill(work, N, N, 0, 0, 119, none);
  });
  bench("a snake 128 rows long", () => {
    work.set(snake);
    floodFill(work, N, N, 0, 0, 119, none);
  });
  bench("a comb: 128 columns hang off one row", () => {
    work.set(comb);
    floodFill(work, N, N, 0, 0, 119, none);
  });
});

describe("import (in the worker, so not on the input path)", () => {
  const N = 256;
  const px = new Uint8Array(N * N * 4);
  for (let i = 0; i < N * N; i++) {
    const c = ((i % N) >> 5) + (((i / N) | 0) >> 5) * 8;
    px.set([(c * 29) & 255, (c * 71) & 255, (c * 113) & 255, 255], i * 4);
  }
  const png = encodePng(N, N, px, { filter: "mixed" });
  const active = { name: "p", entries: [{ char: ".", color: "transparent" }, { char: "k", color: "#000000" }, { char: "w", color: "#ffffff" }] };
  bench("PNG 256x256, 64 colors: decode, new palette, quantize", () => {
    importFile({ name: "big.png", bytes: png, options: { palette: "auto" }, active });
  });
  bench("PNG 256x256: decode, map to a 2 color palette", () => {
    importFile({ name: "big.png", bytes: png, options: { palette: "active" }, active });
  });
  const frame = new Uint8Array(64 * 64 * 4);
  for (let i = 0; i < 64 * 64; i++) frame.set([(i * 7) & 255, 40, (i * 3) & 255, 255], i * 4);
  const ase = encodeAseprite({ w: 64, h: 64, layers: [{ name: "a" }], frames: Array.from({ length: 8 }, () => ({ cels: [{ layer: 0, w: 64, h: 64, pixels: frame }] })), tags: [{ name: "all", from: 0, to: 7 }] });
  bench("Aseprite 64x64, 8 frames, a tag: parse, quantize", () => {
    importFile({ name: "hero.aseprite", bytes: ase, options: { palette: "auto" }, active });
  });
});
