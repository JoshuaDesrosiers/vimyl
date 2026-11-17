/**
 * The reference scene, `examples/hud.grd`, with its scripts on the real physics and fx, and the accessibility runtime
 * attached: the hp bar is a progressbar with live values, the score and the message are announced, the canvas is named by
 * the artboard's label, and the mirror stays still while the scene idles.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ComponentRegistry, mulberry32, setRandomSource } from "@griddle/core";
import { BUILTIN_SCHEMAS, createRegistry, formatDiagnostic, parse, validate } from "@griddle/lang";
import { RenderAssets, SceneRenderer, buildAssetsData, computeLayout } from "@griddle/render";
import { fxComponents, fxOf } from "@griddle/fx";
import { loadSceneWithPhysics, physicsComponents } from "../../physics/src/index";
import { fakeCanvas2D } from "../../render/src/test-fakes";
import { artboardLabel } from "./canvas";
import { attachA11y, type A11y } from "./a11y";
import { a11yComponents } from "./register";
import { FakeCanvasElement, FakeDocument, MemoryStorage, type FakeElement } from "./test-support";

type Mod = Record<string, unknown>;
const importScript = (name: string): Promise<Mod> => import(/* @vite-ignore */ `../../../examples/scripts/${name}.ts`) as Promise<Mod>;
const SCRIPTS = ["PlayerController", "Spawner", "Pickup", "Damager", "DamageTrail"] as const;
const scripts = new Map<string, Mod>();
for (const n of SCRIPTS) scripts.set(n, await importScript(n));
const hudSource = readFileSync(new URL("../../../examples/hud.grd", import.meta.url), "utf8");

function makeRegistry(): ComponentRegistry {
  const registry = new ComponentRegistry();
  registry.registerModule(physicsComponents, { source: "builtin" });
  registry.registerModule(fxComponents, { source: "builtin" });
  registry.registerModule(a11yComponents, { source: "builtin" });
  for (const n of SCRIPTS) registry.registerModule(scripts.get(n)!, { source: { script: `./scripts/${n}.ts` } });
  return registry;
}

async function game(): Promise<{ scene: Awaited<ReturnType<typeof loadSceneWithPhysics>>["scene"]; a11y: A11y; doc: FakeDocument; canvas: FakeCanvasElement; vm: Record<string, unknown>; frame(n?: number): void; render(): void }> {
  setRandomSource(mulberry32(7));
  const { file } = parse(hudSource);
  const r = await loadSceneWithPhysics(file, { registry: makeRegistry() });
  expect(r.diagnostics.map(formatDiagnostic)).toEqual([]);
  r.scene.find("entities")!.components[0]!.enabled = false;
  const assets = new RenderAssets(buildAssetsData(file).data);
  const renderer = new SceneRenderer(assets);
  renderer.background = assets.backgroundOf("Hud");
  const fx = fxOf(r.scene).bind(renderer);
  const { backend, ctx } = fakeCanvas2D();
  ctx.recording = false;
  assets.upload(backend);
  const doc = new FakeDocument();
  const parent = doc.createElement("div");
  const canvas = new FakeCanvasElement(doc);
  parent.append(canvas);
  const a11y = attachA11y({ scene: r.scene, assets, backend, canvas, renderer, gameId: "hud", label: artboardLabel(file, "Hud"), document: doc, page: null, storage: new MemoryStorage() });
  a11y.setLayout(computeLayout(480, 320, 1, 96, 64), 1);
  return {
    scene: r.scene,
    a11y,
    doc,
    canvas,
    vm: r.scene.viewModels.get("Player")!.data,
    frame(n = 1) {
      for (let i = 0; i < n; i++) {
        r.scene.advance(1 / 60);
        a11y.update();
      }
    },
    render() {
      renderer.render(a11y.backend, r.scene, fx.passes(), 5);
    },
  };
}

const el = (g: Awaited<ReturnType<typeof game>>, id: string): FakeElement => g.a11y.mirror.elementOf(g.scene.find(id)!) as FakeElement;

describe("examples/hud.grd with accessibility attached", () => {
  it("validates with the Accessible schema, and the file has an artboard label", () => {
    const { file } = parse(hudSource);
    expect(validate(file, createRegistry(makeRegistry().schemas())).map(formatDiagnostic)).toEqual([]);
    expect(validate(file, createRegistry(BUILTIN_SCHEMAS)).filter((d) => d.severity === "error")).toEqual([]);
    expect(artboardLabel(file, "Hud")).toMatch(/^Ghost HUD/);
  });

  it("the hp bar is a progressbar with the hp as its value, the texts are readable, and the canvas is named", async () => {
    const g = await game();
    g.frame(3);
    const bar = el(g, "hp_fill");
    expect([bar.attr("role"), bar.attr("aria-label"), bar.attr("aria-valuenow"), bar.attr("aria-valuemin"), bar.attr("aria-valuemax")]).toEqual(["progressbar", "Health", "72", "0", "100"]);
    expect(el(g, "message").textContent).toBe("BOO!");
    expect(el(g, "score").textContent).toBe("SCORE 120");
    expect(g.canvas.attr("role")).toBe("application");
    expect(g.canvas.attr("aria-label")).toMatch(/^Ghost HUD/);
    expect(g.scene.diagnostics).toEqual([]);
  });

  it("score and hp changes reach the screen reader: valuenow at once, the score in the polite region", async () => {
    const g = await game();
    g.frame(5);
    g.vm.hp = 40;
    g.vm.score = 130;
    g.frame();
    expect(el(g, "hp_fill").attr("aria-valuenow")).toBe("40");
    expect(g.a11y.mirror.live.polite.textContent).toBe("SCORE 130");
    g.render();
  });

  it("at low hp the bar blinks (the file's own timeline) and the mirror does not: it stays in the tree, nothing is refused", async () => {
    const g = await game();
    g.frame(5);
    g.vm.hp = 10;
    const bar = el(g, "hp_fill");
    let hiddenFlips = 0;
    let last = bar.hidden;
    let visibleToggles = 0;
    let lastVisible = g.scene.find("hp_fill")!.visible;
    for (let i = 0; i < 600; i++) {
      g.frame();
      if (bar.hidden !== last) {
        hiddenFlips++;
        last = bar.hidden;
      }
      const v = g.scene.find("hp_fill")!.visible;
      if (v !== lastVisible) {
        visibleToggles++;
        lastVisible = v;
      }
    }
    expect(visibleToggles).toBeGreaterThan(10);
    expect(hiddenFlips).toBe(0);
    expect(g.a11y.blink.refused).toBe(0);
    expect(bar.attr("aria-valuenow")).toBe("10");
  });

  it("an idle scene does no DOM work at all", async () => {
    const g = await game();
    g.frame(10);
    const before = g.doc.writes;
    g.frame(240);
    expect(g.doc.writes).toBe(before);
  });
});
