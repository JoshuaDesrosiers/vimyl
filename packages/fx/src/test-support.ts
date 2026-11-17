/**
 * TEST-ONLY helpers shared by the fx tests and benchmarks: load a `.grd` source into a scene with the fx components,
 * render assets, a renderer and a fake Canvas2D backend.
 */
import { ComponentRegistry, loadScene, type Scene } from "@griddle/core";
import { formatDiagnostic, parse, type ArtboardNode, type FileNode } from "@griddle/lang";
import { RenderAssets, SceneRenderer, buildAssetsData, type Backend, type PostPass } from "@griddle/render";
import { fakeCanvas2D } from "../../render/src/test-fakes";
import { fxComponents } from "./register";
import { fxOf, type FxState } from "./state";

/** The standard palette and sprites of the tests. */
export const PALETTE = `palette sweetie {
  .  transparent
  k  #1a1c2c
  s  #333c57
  n  #29366f
  p  #5d275d
  w  #f4f4f4
  g  #38b764
  r  #b13e53
  y  #ffcd75
  c  #73eff7
}
sprite gem 5x5 palette=sweetie {
  ..y..
  .yyy.
  yywyy
  .yyy.
  ..y..
}
sprite fill 1x2 palette=sweetie {
  g
  g
}
sprite bar 8x6 palette=sweetie {
  kkkkkkkk
  kwwwwwwk
  kw....wk
  kw....wk
  kwwwwwwk
  kkkkkkkk
}
nineslice bar { top 2 right 2 bottom 2 left 2 fill stretch }
`;

/** Everything a test needs from one loaded scene. */
export interface Loaded {
  file: FileNode;
  artboard: ArtboardNode;
  scene: Scene;
  assets: RenderAssets;
  renderer: SceneRenderer;
  fx: FxState;
  backend: Backend;
}

/**
 * Loads `source` (a file with an artboard) with the fx components registered, plus any `modules` of extra components.
 * `fx` is bound to the renderer. The default artboard is `griddle 1` + `PALETTE` + the given `body`.
 *
 * @example
 * const s = loadFx(`artboard A 96x64 bg=k { sprite gem at 10,10 { HitFlash { } } }`);
 */
export function loadFx(body: string, ...modules: Record<string, unknown>[]): Loaded {
  const source = body.startsWith("griddle") ? body : `griddle 1\n${PALETTE}${body}`;
  const { file, diagnostics } = parse(source);
  const errors = diagnostics.filter((d) => d.severity === "error");
  if (errors.length > 0) throw new Error(errors.map(formatDiagnostic).join("\n"));
  const registry = new ComponentRegistry();
  registry.registerModule(fxComponents, { source: "builtin" });
  for (const m of modules) registry.registerModule(m);
  const { scene } = loadScene(file, { registry });
  const assets = new RenderAssets(buildAssetsData(file).data);
  const artboard = file.decls.find((d): d is ArtboardNode => d.kind === "artboard")!;
  const renderer = new SceneRenderer(assets);
  renderer.background = assets.backgroundOf(artboard.name);
  const fx = fxOf(scene).bind(renderer);
  const { backend, ctx } = fakeCanvas2D();
  ctx.recording = false; // the fake would keep a log of every call
  assets.upload(backend);
  return { file, artboard, scene, assets, renderer, fx, backend };
}

/** Advances a scene by `n` frames of 1/60 s. */
export function frames(s: { scene: Scene }, n = 1): void {
  for (let i = 0; i < n; i++) s.scene.advance(1 / 60);
}

/** Renders one frame at native resolution and returns the pixels (a copy). */
export function pixelsOf(s: Loaded, passes: readonly PostPass[] = s.fx.passes()): Uint32Array {
  s.renderer.render(s.backend, s.scene, passes, 1);
  const out = new Uint32Array(s.scene.width * s.scene.height);
  s.backend.readNative(out);
  return out;
}

/** The enabled-flag-free list of `PostPass` names. */
export const names = (passes: readonly PostPass[]): string[] => passes.map((p) => p.name);

