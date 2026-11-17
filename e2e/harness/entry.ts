/**
 * Browser side of the render e2e tests. `e2e/golden.spec.ts` bundles this file with esbuild,
 * loads it into a blank page and calls `window.griddleRender` through `page.evaluate`.
 *
 * Everything returned is JSON: hashes, small pixel arrays and numbers.
 */
import {
  computeLayout,
  createBackend,
  type Backend,
  type BackendKind,
  type PalettePreset,
} from "../../packages/render/src/index";
import { budgetSceneSource, hashPixels, loadForRender } from "../../packages/render/src/test-scenes";

/** What one `run` call does besides rendering the scene once. */
export interface RunOptions {
  /** Run the camera's post passes. Default true. */
  passes?: boolean;
  /** CSS size of the canvas and the device pixel ratio. Default 480x320 at 1. */
  cssW?: number;
  cssH?: number;
  dpr?: number;
  /** Recolor palettes (a LUT-only update) before rendering. */
  preset?: PalettePreset;
  /** Paint one texel of a sprite before rendering: `[sprite, frame, x, y, index]`. */
  paint?: [string, number, number, number, number];
  /** Lose and restore the GPU context (WebGL2 only) between two renders. */
  loseContext?: boolean;
}

/** Result of `run`. */
export interface RunResult {
  kind: BackendKind;
  hash: string;
  w: number;
  h: number;
  /** Native-resolution pixels, packed RGBA, row 0 on top. */
  native: number[];
  /** The canvas as presented, in device pixels (same packing). */
  presented: number[];
  backingW: number;
  backingH: number;
  scale: number;
  offsetX: number;
  offsetY: number;
  styleWidth: string;
  diagnostics: string[];
  contextLostEvents: number;
}

function waitFor(target: EventTarget, type: string): Promise<void> {
  return new Promise((resolve) => target.addEventListener(type, () => resolve(), { once: true }));
}

function readCanvas(canvas: HTMLCanvasElement): number[] {
  const copy = document.createElement("canvas");
  copy.width = canvas.width;
  copy.height = canvas.height;
  const ctx = copy.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(canvas, 0, 0);
  const data = ctx.getImageData(0, 0, copy.width, copy.height).data;
  return Array.from(new Uint32Array(data.buffer, data.byteOffset, copy.width * copy.height));
}

async function run(source: string, kind: BackendKind, options: RunOptions = {}): Promise<RunResult> {
  const cssW = options.cssW ?? 480;
  const cssH = options.cssH ?? 320;
  const dpr = options.dpr ?? 1;
  const canvas = document.createElement("canvas");
  document.body.append(canvas);
  let lostEvents = 0;
  const backend: Backend = createBackend(canvas, {
    backend: kind,
    onContextLost: () => lostEvents++,
  });
  const s = loadForRender(source);
  s.assets.upload(backend);
  if (options.preset !== undefined) s.assets.applyPreset(backend, options.preset);
  if (options.paint !== undefined) s.assets.paint(backend, ...options.paint);
  backend.resize(cssW, cssH, dpr);
  const layout = computeLayout(cssW, cssH, dpr, s.scene.width, s.scene.height);
  const passes = options.passes === false ? [] : s.passes;
  s.renderer.render(backend, s.scene, passes, layout.scale);

  if (options.loseContext === true) {
    const ext = (canvas.getContext("webgl2") as WebGL2RenderingContext).getExtension("WEBGL_lose_context");
    if (ext === null) throw new Error("WEBGL_lose_context is not available");
    const lost = waitFor(canvas, "webglcontextlost");
    ext.loseContext();
    await lost;
    // Restoring is only allowed once the browser finished dispatching the (cancelled) loss event.
    await new Promise((resolve) => setTimeout(resolve, 0));
    const restored = waitFor(canvas, "webglcontextrestored");
    ext.restoreContext();
    await restored;
    // Rendering after the restore must need nothing from the page: no re-upload, no new backend.
    s.renderer.render(backend, s.scene, passes, layout.scale);
  }

  const native = new Uint32Array(s.scene.width * s.scene.height);
  backend.readNative(native);
  const result: RunResult = {
    kind: backend.kind,
    hash: hashPixels(native),
    w: s.scene.width,
    h: s.scene.height,
    native: Array.from(native),
    presented: readCanvas(canvas),
    backingW: canvas.width,
    backingH: canvas.height,
    scale: layout.scale,
    offsetX: layout.offsetX,
    offsetY: layout.offsetY,
    styleWidth: canvas.style.width,
    diagnostics: backend.diagnostics.map((d) => `${d.code}: ${d.message}`),
    contextLostEvents: lostEvents,
  };
  backend.dispose();
  canvas.remove();
  return result;
}

const nextFrame = (): Promise<number> => new Promise((resolve) => requestAnimationFrame(resolve));

/**
 * CPU milliseconds per frame (draw list, uploads, passes, present) of the 50-node, 4-pass scene.
 * Frames are paced by `requestAnimationFrame` like a real player, so the browser can flush the
 * queued GPU work between them. Only the time spent inside `render` counts. Reports the median.
 */
async function bench(kind: BackendKind, frames: number): Promise<{ kind: BackendKind; msPerFrame: number; nodes: number; passes: number }> {
  const canvas = document.createElement("canvas");
  document.body.append(canvas);
  const backend = createBackend(canvas, { backend: kind });
  const s = loadForRender(budgetSceneSource());
  s.assets.upload(backend);
  backend.resize(480, 320, 1);
  const scale = computeLayout(480, 320, 1, 96, 64).scale;
  const samples: number[] = [];
  for (let i = 0; i < frames * 2; i++) {
    await nextFrame();
    const t0 = performance.now();
    s.renderer.render(backend, s.scene, s.passes, scale);
    const dt = performance.now() - t0;
    if (i >= frames) samples.push(dt);
  }
  samples.sort((a, b) => a - b);
  backend.dispose();
  canvas.remove();
  return { kind, msPerFrame: samples[samples.length >> 1]!, nodes: s.scene.nodes.length - 2, passes: s.passes.length };
}
/** What the page offers the tests. */
export interface Harness {
  run: typeof run;
  bench: typeof bench;
}

declare global {
  interface Window {
    griddleRender: Harness;
  }
}

window.griddleRender = { run, bench };
