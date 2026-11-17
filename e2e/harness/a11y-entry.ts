/**
 * Browser side of the a11y e2e tests. `e2e/a11y.spec.ts` bundles this file with esbuild, loads it into a page that has a
 * `<main>` with a stage `<div id="stage">` in it, and calls `window.griddleA11y` through `page.evaluate`. Everything returned is JSON.
 *
 * It builds the reference HUD (`examples/hud.grd`, given as text) with the fx and a11y components on a real canvas and a real
 * backend, adds two controls to it (a Hit button and a Mute checkbox, as the demo page has), attaches accessibility to the real
 * DOM, and steps the scene by hand so tests are deterministic.
 */
import { ComponentRegistry, loadScene, type Scene } from "../../packages/core/src/index";
import { fxComponents, fxOf } from "../../packages/fx/src/index";
import { formatDiagnostic, parse } from "../../packages/lang/src/index";
import { a11yComponents, artboardLabel, attachA11y, browserCanvas, type A11y } from "../../packages/a11y/src/index";
import { RenderAssets, SceneRenderer, buildAssetsData, computeLayout, createBackend, type Backend, type BackendKind, type Layout } from "./render-bits";

/** The two controls added to the reference HUD. */
const CONTROLS = `  rect hit_btn at 4,4 size 18x10 fill=r {
    Accessible { role: button  label: "Hit" }
  }
  rect mute_box at 4,18 size 8x8 fill=w {
    Accessible { role: checkbox  label: "Mute" }
  }
`;

/** What `start` reports. */
export interface Started {
  kind: BackendKind;
  scale: number;
  dpr: number;
  diagnostics: string[];
}

interface Running {
  scene: Scene;
  a11y: A11y;
  backend: Backend;
  renderer: SceneRenderer;
  layout: Layout;
  dpr: number;
  stage: HTMLElement;
  canvas: HTMLCanvasElement;
  vm: Record<string, unknown>;
  hits: number;
  muted: boolean;
}

let run: Running | null = null;

function need(): Running {
  if (run === null) throw new Error("call start first");
  return run;
}

/** Builds the scene on a canvas inside `#stage` and attaches accessibility. */
function start(source: string, kind: BackendKind | "auto", width = 480, height = 320): Started {
  if (run !== null) stop();
  const stage = document.getElementById("stage")!;
  stage.style.position = "relative";
  stage.style.width = `${width}px`;
  stage.style.height = `${height}px`;
  const canvas = document.createElement("canvas");
  canvas.style.position = "absolute";
  canvas.style.left = "0";
  canvas.style.top = "0";
  stage.append(canvas);

  const text = source.replace(/\n\}\s*\n\s*prefab /, `\n${CONTROLS}}\n\nprefab `);
  const { file, diagnostics } = parse(text);
  const errors = diagnostics.filter((d) => d.severity === "error");
  if (errors.length > 0) throw new Error(errors.map(formatDiagnostic).join("\n"));
  const registry = new ComponentRegistry();
  registry.registerModule(fxComponents, { source: "builtin" });
  registry.registerModule(a11yComponents, { source: "builtin" });
  const { scene } = loadScene(file, { registry });
  const assets = new RenderAssets(buildAssetsData(file).data);
  const renderer = new SceneRenderer(assets);
  renderer.background = assets.backgroundOf("Hud");
  fxOf(scene).bind(renderer);
  const backend = createBackend(canvas, { backend: kind });
  assets.upload(backend);
  const dpr = window.devicePixelRatio || 1;
  backend.resize(width, height, dpr);
  const layout = computeLayout(width, height, dpr, scene.width, scene.height);

  const a11y = attachA11y({
    scene,
    assets,
    backend,
    canvas: browserCanvas(canvas),
    renderer,
    gameId: "e2e-hud",
    label: artboardLabel(file, "Hud"),
    helpText: "Tab to the Hit button and press Space or Enter. Tab again for Mute.",
  });
  a11y.setLayout(layout, dpr);
  run = { scene, a11y, backend, renderer, layout, dpr, stage, canvas, vm: scene.viewModels.get("Player")!.data, hits: 0, muted: false };
  a11y.on("activate", (node) => {
    const r = need();
    if (node.id === "hit_btn") {
      r.hits++;
      r.vm.hp = (r.vm.hp as number) - 20;
    } else if (node.id === "mute_box") r.muted = !r.muted;
  });
  step(2);
  return { kind: backend.kind, scale: layout.scale, dpr, diagnostics: [...backend.diagnostics.map((d) => `${d.code}: ${d.message}`), ...scene.diagnostics.filter((d) => d.severity === "error").map((d) => `${d.code}: ${d.message}`)] };
}

function stop(): void {
  if (run === null) return;
  run.a11y.dispose();
  run.backend.dispose();
  run.canvas.remove();
  run = null;
}

/** Advances `frames` frames of 1/60 s, with accessibility work and a render each. */
function step(frames = 1): void {
  const r = need();
  const fx = fxOf(r.scene);
  for (let i = 0; i < frames; i++) {
    r.scene.advance(1 / 60);
    r.a11y.update();
    r.renderer.render(r.a11y.backend, r.scene, fx.passes(), r.layout.scale);
  }
}

/** The packed color of one artboard pixel after the last frame (focus ring included). */
function pixel(x: number, y: number): number {
  const r = need();
  const px = new Uint32Array(r.scene.width * r.scene.height);
  r.backend.readNative(px);
  return px[y * r.scene.width + x]!;
}

/** The color the focus ring is drawn in now (packed RGBA), or -1. */
function ringColor(): number {
  const r = need();
  const c = r.a11y.ring.color;
  return c < 0 ? -1 : r.renderer.assets.lutRow(c >> 8)[c & 255]!;
}

/** Facts the tests check that are not in the DOM. */
function facts(): { hits: number; muted: boolean; focusSlot: number; ringCount: number; reducedMotion: boolean; scale: number; hp: number; score: number } {
  const r = need();
  return {
    hits: r.hits,
    muted: r.muted,
    focusSlot: r.a11y.inputs.focusSlot,
    ringCount: r.a11y.ring.list.count,
    reducedMotion: r.a11y.motion.on,
    scale: r.layout.scale,
    hp: r.vm.hp as number,
    score: r.vm.score as number,
  };
}

/** Changes the view model, as the demo's page controls do. */
function set(prop: "hp" | "score" | "name", value: number | string): void {
  need().vm[prop] = value;
}

/** Slot of a node, for comparing with `facts().focusSlot`. */
function slotOf(id: string): number {
  return need().scene.find(id)!.slot;
}

/** Resizes the canvas as a host does and tells accessibility. */
function resize(width: number, height: number): number {
  const r = need();
  r.stage.style.width = `${width}px`;
  r.stage.style.height = `${height}px`;
  r.backend.resize(width, height, r.dpr);
  r.layout = computeLayout(width, height, r.dpr, r.scene.width, r.scene.height);
  r.a11y.setLayout(r.layout, r.dpr);
  step(2);
  return r.layout.scale;
}

/** What the page offers the tests. */
export interface A11yHarness {
  start: typeof start;
  stop: typeof stop;
  step: typeof step;
  pixel: typeof pixel;
  ringColor: typeof ringColor;
  facts: typeof facts;
  set: typeof set;
  slotOf: typeof slotOf;
  resize: typeof resize;
}

declare global {
  interface Window {
    griddleA11y: A11yHarness;
  }
}

window.griddleA11y = { start, stop, step, pixel, ringColor, facts, set, slotOf, resize };
