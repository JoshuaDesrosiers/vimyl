/**
 * TEST-ONLY: loads a `.grd` source into everything a render test needs (scene, assets, renderer,
 * post passes). It contains no Node APIs, so the browser golden tests bundle it too.
 */
import { ComponentRegistry, loadScene, type Scene } from "@griddle/core";
import { formatDiagnostic, parse, type ArtboardNode, type ComponentNode, type Diagnostic, type FileNode } from "@griddle/lang";
import { RenderAssets } from "./assets";
import type { PostPass } from "./backend";
import { buildAssetsData } from "./build-assets";
import { DitherVignettePass, OutlinePass, PaletteLockPass, ScanlinesPass } from "./post";
import { SceneRenderer } from "./scene-renderer";

/** A scene loaded for rendering. */
export interface LoadedScene {
  file: FileNode;
  artboard: ArtboardNode;
  scene: Scene;
  assets: RenderAssets;
  renderer: SceneRenderer;
  passes: PostPass[];
  diagnostics: Diagnostic[];
}

function num(c: ComponentNode, key: string, fallback: number): number {
  const f = c.fields.find((x) => x.key === key);
  return f !== undefined && f.value.t === "num" ? f.value.v : fallback;
}

function ident(c: ComponentNode, key: string, fallback: string): string {
  const f = c.fields.find((x) => x.key === key);
  return f !== undefined && f.value.t === "ident" ? f.value.v : fallback;
}

/**
 * Builds the post passes of an artboard's camera node, the way the fx components will: enabled
 * built-in post components in order.
 *
 * @example
 * const passes = passesOf(artboard, assets);
 */
export function passesOf(artboard: ArtboardNode, assets: RenderAssets): PostPass[] {
  const out: PostPass[] = [];
  const camera = artboard.nodes.find((n) => n.nodeType === "camera");
  if (camera === undefined) return out;
  const bg = assets.backgroundOf(artboard.name);
  for (const c of camera.components) {
    if (c.disabled) continue;
    switch (c.type) {
      case "Scanlines":
        out.push(new ScanlinesPass(num(c, "strength", 0.25)));
        break;
      case "DitherVignette":
        out.push(new DitherVignettePass(num(c, "radius", 0.7), num(c, "softness", 0.6), assets.darkest));
        break;
      case "PaletteLock": {
        const name = ident(c, "palette", "artboard");
        out.push(new PaletteLockPass(name === "artboard" ? 0 : Math.max(0, assets.paletteSlot(name))));
        break;
      }
      case "Outline": {
        const at = assets.colorOf(ident(c, "color", "p").charCodeAt(0));
        const color = at < 0 ? 0xffffffff : assets.lutRow(at >> 8)[at & 255]!;
        out.push(new OutlinePass(bg, color));
        break;
      }
      default:
        break;
    }
  }
  return out;
}

/**
 * Parses and loads the first artboard of `source`. Throws on syntax errors (tests feed valid files).
 *
 * @example
 * const s = loadForRender(readFileSync("hud.grd", "utf8"));
 * s.renderer.render(backend, s.scene, s.passes, 4);
 */
export function loadForRender(source: string): LoadedScene {
  const { file, diagnostics } = parse(source);
  const errors = diagnostics.filter((d) => d.severity === "error");
  if (errors.length > 0) throw new Error(errors.map(formatDiagnostic).join("\n"));
  const { scene, diagnostics: loadDiagnostics } = loadScene(file, { registry: new ComponentRegistry(), dev: false });
  const built = buildAssetsData(file);
  const assets = new RenderAssets(built.data);
  const artboard = file.decls.find((d): d is ArtboardNode => d.kind === "artboard")!;
  const renderer = new SceneRenderer(assets);
  renderer.background = assets.backgroundOf(artboard.name);
  return { file, artboard, scene, assets, renderer, passes: passesOf(artboard, assets), diagnostics: [...built.diagnostics, ...loadDiagnostics] };
}

/**
 * A 96x64 artboard with exactly 50 drawn nodes (rects, sprites, nine-slices, text, progress) and
 * a camera with the four built-in post passes. The scene of the performance budget (R6.1).
 *
 * @example
 * const s = loadForRender(budgetSceneSource());
 */
export function budgetSceneSource(): string {
  let src = `griddle 1
palette p {
  . transparent
  k #1a1c2c
  s #333c57
  w #f4f4f4
  g #38b764
  r #b13e53
  y #ffcd75
  c #73eff7
}
sprite orb 8x8 palette=p {
  ..kkkk..
  .kwwwwk.
  kwwyywwk
  kwyyyywk
  kwyyyywk
  kwwyywwk
  .kwwwwk.
  ..kkkk..
}
sprite frame 8x8 palette=p {
  kkkkkkkk
  kssssssk
  ks....sk
  ks....sk
  ks....sk
  ks....sk
  kssssssk
  kkkkkkkk
}
sprite fill 1x2 palette=p {
  g
  g
}
nineslice frame { top 2 right 2 bottom 2 left 2 fill stretch }
artboard Budget 96x64 bg=k {
  camera main {
    Scanlines { strength: 0.2 }
    DitherVignette { radius: 0.75  softness: 0.5 }
    PaletteLock { }
    Outline { color: c }
  }
`;
  // 8 rects + 16 sprites + 8 nine-slices + 8 progress fills + 8 texts + 2 floor rects = 50 nodes.
  for (let i = 0; i < 8; i++) src += `  rect r${i} at ${i * 12},${(i % 3) * 3} size 10x2 fill=s\n`;
  for (let i = 0; i < 16; i++) src += `  sprite o${i}: orb at ${(i % 8) * 12},${12 + Math.floor(i / 8) * 10}\n`;
  for (let i = 0; i < 8; i++) {
    src += `  nineslice n${i}: frame at ${(i % 4) * 24},${34 + Math.floor(i / 4) * 14} size 22x12 {\n`;
    src += `    progress f${i}: fill bind ${(i + 1) / 9}\n  }\n`;
    src += `  text t${i} at ${(i % 4) * 24 + 3},${38 + Math.floor(i / 4) * 14} "N${i}" color=y\n`;
  }
  src += "  rect floor_a at 0,60 size 96x4 fill=s\n  rect floor_b at 0,58 size 96x1 fill=w\n}\n";
  return src;
}
/**
 * FNV-1a over the 32-bit pixels of a native-resolution frame, as 8 hex digits. The golden tests
 * store one per scene so a change in either backend shows up even before the two are compared.
 *
 * @example
 * hashPixels(pixels) === "1a2b3c4d";
 */
export function hashPixels(pixels: Uint32Array): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < pixels.length; i++) {
    const p = pixels[i]!;
    for (let s = 0; s < 32; s += 8) h = Math.imul(h ^ ((p >>> s) & 255), 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}