/**
 * Browser side of the fx e2e tests. `e2e/fx.spec.ts` bundles this file with esbuild, loads it into a blank page and calls
 * `window.griddleFx` through `page.evaluate`. Everything returned is JSON.
 */
import { ComponentRegistry, loadScene } from "../../packages/core/src/index";
import { formatDiagnostic, parse, type ArtboardNode } from "../../packages/lang/src/index";
import { RenderAssets, SceneRenderer, buildAssetsData, createBackend, hashPixels, type Backend, type BackendKind } from "./render-bits";
import { CameraShake } from "../../packages/fx/src/camera-shake";
import { fxComponents } from "../../packages/fx/src/register";
import { ReducedMotion } from "../../packages/fx/src/reduced-motion";
import { fxOf } from "../../packages/fx/src/state";
import { FX_SCENES } from "../../packages/fx/src/test-scenes";

/** Result of `run`. */
export interface FxRun {
  kind: BackendKind;
  hash: string;
  w: number;
  h: number;
  native: number[];
  diagnostics: string[];
}

/** Renders one golden scene of `packages/fx/src/test-scenes.ts` on the given backend, with the post passes its components hand over. */
function run(name: string, kind: BackendKind): FxRun {
  const def = FX_SCENES[name];
  if (def === undefined) throw new Error(`no fx scene ${name}`);
  const canvas = document.createElement("canvas");
  document.body.append(canvas);
  const backend: Backend = createBackend(canvas, { backend: kind });
  const { file, diagnostics } = parse(def.source);
  const errors = diagnostics.filter((d) => d.severity === "error");
  if (errors.length > 0) throw new Error(errors.map(formatDiagnostic).join("\n"));
  const registry = new ComponentRegistry();
  registry.registerModule(fxComponents, { source: "builtin" });
  const { scene } = loadScene(file, { registry });
  const assets = new RenderAssets(buildAssetsData(file).data);
  const artboard = file.decls.find((d): d is ArtboardNode => d.kind === "artboard")!;
  const renderer = new SceneRenderer(assets);
  renderer.background = assets.backgroundOf(artboard.name);
  const fx = fxOf(scene).bind(renderer);
  assets.upload(backend);
  backend.resize(480, 320, 1);
  def.setup({ scene, fx });
  renderer.render(backend, scene, fx.passes(), 1);
  const native = new Uint32Array(scene.width * scene.height);
  backend.readNative(native);
  const result: FxRun = {
    kind: backend.kind,
    hash: hashPixels(native),
    w: scene.width,
    h: scene.height,
    native: Array.from(native),
    diagnostics: [...backend.diagnostics.map((d) => `${d.code}: ${d.message}`), ...scene.diagnostics.map((d) => `${d.code}: ${d.message}`)],
  };
  backend.dispose();
  canvas.remove();
  return result;
}

/** What the browser's own `prefers-reduced-motion` does to the components: the watcher, and a camera shake. */
function motion(): { on: boolean; shakesWhenOn: boolean } {
  const watcher = new ReducedMotion();
  const { file } = parse(`griddle 1\nartboard A 96x64 { camera main { Camera { }  CameraShake { } } }\n`);
  const registry = new ComponentRegistry();
  registry.registerModule(fxComponents, { source: "builtin" });
  const { scene } = loadScene(file, { registry });
  const fx = fxOf(scene);
  fx.motion = watcher;
  const shake = scene.camera.get(CameraShake)!;
  shake.kick();
  scene.advance(1 / 60);
  return { on: watcher.on, shakesWhenOn: shake.shaking };
}

/** Watches a `ReducedMotion` while the test flips the emulated media feature. */
const watched: { events: boolean[]; watcher: ReducedMotion | null } = { events: [], watcher: null };
function watch(): boolean {
  watched.watcher = new ReducedMotion();
  watched.events = [];
  watched.watcher.subscribe((on) => watched.events.push(on));
  return watched.watcher.on;
}

/** What the page offers the tests. */
export interface FxHarness {
  run: typeof run;
  motion: typeof motion;
  watch: typeof watch;
  state(): { on: boolean; events: boolean[] };
}

declare global {
  interface Window {
    griddleFx: FxHarness;
  }
}

window.griddleFx = { run, motion, watch, state: () => ({ on: watched.watcher?.on ?? false, events: watched.events.slice() }) };

