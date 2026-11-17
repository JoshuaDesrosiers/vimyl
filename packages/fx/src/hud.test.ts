/**
 * The reference scene, `examples/hud.grd`, running on the real physics and the real fx components, with its scripts
 * (`examples/scripts/*.ts` import `HitFlash`, `ParticleBurst` and `CameraShake` from `@griddle/fx` through the alias in
 * the root vitest config): a gem bursts into particles, a bat hurts the ghost and flashes it, shakes the camera and the
 * `DamageTrail` script leaves a red trail on the hp bar (a second progress node bound to `Player.trail`), and the frame is
 * drawn with the camera's post stack.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BUILTIN_SCHEMAS, createRegistry, formatDiagnostic, parse, validate } from "@griddle/lang";
import { ComponentRegistry, mulberry32, setRandomSource, type SceneNode } from "@griddle/core";
import { RenderAssets, SceneRenderer, buildAssetsData } from "@griddle/render";
import { loadSceneWithPhysics, physicsComponents, RigidBody, type PhysicsLoadResult } from "../../physics/src/index";
import { fakeCanvas2D } from "../../render/src/test-fakes";
import { CameraShake } from "./camera-shake";
import { HitFlash } from "./hit-flash";
import { classFromSchema } from "../../core/src/test-arbitraries";
import { fxComponents } from "./register";
import { fxOf, type FxState } from "./state";
import { names } from "./test-support";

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
  // Components of other packages the scene uses (`Accessible` of @griddle/a11y, which depends on this package) get stand-ins.
  const known = new Set<string>([...Object.keys(physicsComponents), ...Object.keys(fxComponents)]);
  for (const s of BUILTIN_SCHEMAS) if (!known.has(s.type)) registry.register(s.type, classFromSchema(s), s);
  for (const n of SCRIPTS) registry.registerModule(scripts.get(n)!, { source: { script: `./scripts/${n}.ts` } });
  return registry;
}

interface Game extends PhysicsLoadResult {
  ghost: SceneNode;
  vm: Record<string, unknown>;
  fx: FxState;
  renderer: SceneRenderer;
  assets: RenderAssets;
  render(): Uint32Array;
}

async function game(): Promise<Game> {
  setRandomSource(mulberry32(7));
  const { file } = parse(hudSource);
  const r = await loadSceneWithPhysics(file, { registry: makeRegistry() });
  r.scene.find("entities")!.components[0]!.enabled = false; // no Spawner: the test decides what falls
  const assets = new RenderAssets(buildAssetsData(file).data);
  const renderer = new SceneRenderer(assets);
  renderer.background = assets.backgroundOf("Hud");
  const fx = fxOf(r.scene).bind(renderer);
  const { backend, ctx } = fakeCanvas2D();
  ctx.recording = false;
  assets.upload(backend);
  const px = new Uint32Array(96 * 64);
  return {
    ...r,
    ghost: r.scene.find("ghost")!,
    vm: r.scene.viewModels.get("Player")!.data,
    fx,
    renderer,
    assets,
    render() {
      renderer.render(backend, r.scene, fx.passes(), 1);
      backend.readNative(px);
      return px;
    },
  };
}
const run = (g: Game, n: number): void => {
  for (let i = 0; i < n; i++) g.scene.advance(1 / 60);
};

describe("examples/hud.grd with the real physics and the real fx", () => {
  it("validates, loads with no diagnostics, and every fx component of the file is a real one", async () => {
    const { file } = parse(hudSource);
    expect(validate(file, createRegistry(makeRegistry().schemas())).map(formatDiagnostic)).toEqual([]);
    const g = await game();
    expect(g.diagnostics.map(formatDiagnostic)).toEqual([]);
    run(g, 5);
    expect(g.scene.diagnostics).toEqual([]);
    expect(g.scene.camera.id).toBe("main");
    expect(g.scene.camera.get(CameraShake)).not.toBeNull();
    expect(g.fx.camera).not.toBeNull();
  });

  it("the camera's post stack is what the file lists: Scanlines and PaletteLock on, DitherVignette and Outline off", async () => {
    const g = await game();
    run(g, 2);
    expect(names(g.fx.passes())).toEqual(["Scanlines", "PaletteLock"]);
    const px = g.render();
    expect(new Set(px).size).toBeGreaterThan(3);
    expect(g.scene.diagnostics).toEqual([]);
  });

  it("a gem picked up bursts into particles (Pickup -> ParticleBurst.play) and the particles are drawn, then vanish", async () => {
    const g = await game();
    run(g, 60);
    const entities = g.scene.find("entities")!;
    g.ghost.get(RigidBody)!.teleport(60, 42);
    const gem = g.scene.prefabs.get("Gem")!.spawn({ parent: entities, x: 59, y: 20 });
    let seen = 0;
    for (let i = 0; i < 90 && !gem.pooled; i++) {
      run(g, 1);
      seen = Math.max(seen, g.fx.pool.count);
    }
    expect(gem.pooled).toBe(true);
    expect(g.vm.score).toBe(130);
    expect(g.fx.pool.count).toBeGreaterThan(0); // `ParticleBurst { count: 10 }`
    expect(seen).toBeLessThanOrEqual(10);
    g.renderer.draw(g.scene);
    const quads = g.renderer.list.count;
    run(g, 40); // life 0.5 s
    g.renderer.draw(g.scene);
    expect(g.fx.pool.count).toBe(0);
    expect(g.renderer.list.count).toBeLessThan(quads);
  });

  it("a bat hurts the ghost: HitFlash, CameraShake and the DamageTrail script all react", async () => {
    const g = await game();
    run(g, 60);
    const flash = g.ghost.get(HitFlash)!;
    expect(g.vm.trail).toBeCloseTo(72, 2);
    const bat = g.scene.prefabs.get("Bat")!.spawn({ parent: g.scene.find("entities")!, x: 30, y: 43 });
    let flashed = false;
    let shook = false;
    let moved = 0;
    const x0 = bat.x;
    for (let i = 0; i < 120 && !bat.pooled; i++) {
      run(g, 1);
      if (bat.x < x0) moved = x0 - bat.x;
      flashed ||= flash.flashing;
      shook ||= g.scene.camera.get(CameraShake)!.shaking;
    }
    expect(moved).toBeGreaterThan(0); // SineMotion carried it left
    expect(bat.pooled).toBe(true);
    expect(g.vm.hp).toBe(60);
    expect(flashed).toBe(true);
    expect(shook).toBe(true);
    // The bar dropped from 72 to 60: the trail holds the lost 12 for 350 ms.
    expect(g.vm.trail as number).toBeGreaterThan(60);
    expect(g.scene.find("hp_trail")!.value).toBeGreaterThan(0.6);
    run(g, 120);
    expect(g.vm.trail).toBeCloseTo(60, 3);
    expect(g.scene.find("hp_trail")!.value).toBeCloseTo(0.6, 3);
    expect(g.scene.diagnostics).toEqual([]);
  });

  it("a hit on screen: the ghost is tinted red and the lost hp shows as a red segment, then both go", async () => {
    const g = await game();
    run(g, 60);
    const before = g.render().slice();
    // Inside the bar (x 40..87, y 34), 70 px is inside the 72% fill and past the 40% one.
    const probe = 34 * 96 + 70;
    g.vm.hp = 40;
    g.ghost.get(HitFlash)!.play();
    run(g, 2);
    const during = g.render().slice();
    const ghostRect = (px: Uint32Array): number[] => {
      const out: number[] = [];
      for (let y = 42; y < 54; y++) for (let x = 10; x < 22; x++) out.push(px[y * 96 + x]!);
      return out;
    };
    expect(new Set(ghostRect(during)).size).toBeLessThan(new Set(ghostRect(before)).size); // one solid color, not the sprite
    expect(during[probe]).not.toBe(before[probe]); // the green fill is gone there, and the lost part is red
    run(g, 120);
    expect(g.render()[probe]).not.toBe(during[probe]); // the trail has shrunk away
    expect(new Set(ghostRect(g.render())).size).toBeGreaterThan(2); // the sprite is back
    expect(g.fx.tintColor(g.ghost.slot)).toBe(-1);
    expect(g.vm.trail).toBeCloseTo(40, 3);
  });

  it("Lifetime removes a gem after 5 s (it blinks at the end), SineMotion drives the bat", async () => {
    const g = await game();
    run(g, 5);
    const entities = g.scene.find("entities")!;
    const gem = g.scene.prefabs.get("Gem")!.spawn({ parent: entities, x: 80, y: 0 });
    let hiddenFrames = 0;
    let frame = 0;
    while (!gem.pooled && frame < 400) {
      run(g, 1);
      frame++;
      if (!gem.visible && !gem.pooled) hiddenFrames++;
    }
    expect(frame).toBeGreaterThan(290);
    expect(frame).toBeLessThan(310);
    expect(hiddenFrames).toBeGreaterThan(10);
  });
});

void BUILTIN_SCHEMAS;

