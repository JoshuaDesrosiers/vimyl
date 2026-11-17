/**
 * The reference scene, `examples/hud.grd`, running on the real physics: the platformer the product
 * promises. The scripts in `examples/scripts/*.ts` import `RigidBody` from `@griddle/physics` (this
 * package, through an alias in the root vitest config) and the effects from `@griddle/fx`, which
 * is not built yet: `@griddle/core`'s stand-ins play that part.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { BUILTIN_SCHEMAS, createRegistry, formatDiagnostic, parse, validate } from "@griddle/lang";
import { ComponentRegistry, mulberry32, setRandomSource, type SceneNode } from "@griddle/core";
import * as fakes from "../../core/src/example-fakes";
import { classFromSchema } from "../../core/src/test-arbitraries";
import { loadSceneWithPhysics, type PhysicsLoadResult } from "./load";
import { physicsComponents } from "./register";
import { RigidBody } from "./rigid-body";
import { run } from "./test-support";

vi.mock("@griddle/fx", () => import("../../core/src/example-fakes"));

type Mod = Record<string, unknown>;
const importScript = (name: string): Promise<Mod> => import(/* @vite-ignore */ `../../../examples/scripts/${name}.ts`) as Promise<Mod>;
const SCRIPTS = ["PlayerController", "Spawner", "Pickup", "Damager", "DamageTrail"] as const;
const scripts = new Map<string, Mod>();
for (const n of SCRIPTS) scripts.set(n, await importScript(n));
const hudSource = readFileSync(new URL("../../../examples/hud.grd", import.meta.url), "utf8");

/** Physics is real; the fx components are the stand-ins (the ones `@griddle/fx` will replace) or inert generated classes. */
function makeRegistry(): ComponentRegistry {
  const registry = new ComponentRegistry();
  registry.registerModule(physicsComponents, { source: "builtin" });
  const fx = { HitFlash: fakes.HitFlash, ParticleBurst: fakes.ParticleBurst, CameraShake: fakes.CameraShake };
  const known = new Set<string>([...Object.keys(physicsComponents), ...Object.keys(fx)]);
  registry.registerModule(fx, { source: "builtin" });
  for (const s of BUILTIN_SCHEMAS) if (!known.has(s.type)) registry.register(s.type, classFromSchema(s), s);
  for (const n of SCRIPTS) registry.registerModule(scripts.get(n)!, { source: { script: `./scripts/${n}.ts` } });
  return registry;
}

/** The scene, loaded. The Spawner is switched off unless asked for, so tests control what falls. */
async function game(spawner = false): Promise<PhysicsLoadResult & { ghost: SceneNode; body: RigidBody; vm: Record<string, unknown> }> {
  setRandomSource(mulberry32(7));
  const { file } = parse(hudSource);
  const r = await loadSceneWithPhysics(file, { registry: makeRegistry() });
  if (!spawner) r.scene.find("entities")!.components[0]!.enabled = false;
  const ghost = r.scene.find("ghost")!;
  return { ...r, ghost, body: ghost.get(RigidBody)!, vm: r.scene.viewModels.get("Player")!.data };
}

describe("examples/hud.grd with the real physics", () => {
  it("validates against the registry extracted from the real classes", () => {
    const { file } = parse(hudSource);
    const problems = validate(file, createRegistry(makeRegistry().schemas()));
    expect(problems.map(formatDiagnostic)).toEqual([]);
  });

  it("loads with no diagnostics and a Rapier world", async () => {
    const { scene, physics, diagnostics } = await game();
    expect(diagnostics.map(formatDiagnostic)).toEqual([]);
    expect(physics).not.toBeNull();
    expect(physics!.settings).toMatchObject({ gravityY: 300, scale: 16, rate: 60 });
    run(scene, 2);
    // floor (fixed body + box), ghost (body + box), and the bat/gem prefabs, which are not spawned yet.
    expect(physics!.bodyCount).toBe(2);
    expect(physics!.colliderCount).toBe(2);
  });

  it("the ghost falls from y=42... and rests there, on the floor, grounded", async () => {
    const { scene, ghost, body } = await game();
    run(scene, 120);
    expect(ghost.x).toBeCloseTo(10, 2);
    // Box 11 high at offsetY 1 on a floor whose top is y=54: the node rests at y = 54 - 12 = 42.
    expect(Math.round(ghost.y)).toBe(42);
    expect(ghost.y).toBeCloseTo(42, 1);
    expect(body.grounded).toBe(true);
    expect(scene.diagnostics).toEqual([]);
  });

  it("PlayerController: arrow keys run, space jumps (only from the ground)", async () => {
    const { scene, ghost, body } = await game();
    run(scene, 60);
    scene.input.keyDown("ArrowRight");
    run(scene, 30); // half a second at 48 px/s
    expect(ghost.x).toBeGreaterThan(10 + 15);
    expect(ghost.x).toBeLessThan(10 + 28);
    expect(body.velocity.x).toBeCloseTo(48, 3);
    scene.input.keyUp("ArrowRight");
    run(scene, 10);
    expect(body.velocity.x).toBeCloseTo(0, 1);

    const y0 = ghost.y;
    scene.input.keyDown("Space");
    run(scene, 1);
    scene.input.keyUp("Space");
    let top = y0;
    for (let i = 0; i < 90; i++) {
      run(scene, 1);
      top = Math.min(top, ghost.y);
    }
    // jumpVelocity 120 px/s against gravity 300 px/s²: about 24 px high.
    expect(y0 - top).toBeGreaterThan(20);
    expect(y0 - top).toBeLessThan(27);
    expect(ghost.y).toBeCloseTo(y0, 1);
    expect(body.grounded).toBe(true);
    // In the air, a second press does nothing.
    scene.input.keyDown("Space");
    run(scene, 1);
    scene.input.keyUp("Space");
    run(scene, 10);
    const airTop = ghost.y;
    scene.input.keyDown("Space");
    run(scene, 1);
    scene.input.keyUp("Space");
    run(scene, 20);
    expect(ghost.y).toBeGreaterThanOrEqual(airTop - 22);
  });

  it("the floor stops the ghost at the artboard edges' walls it does not have: it keeps running off the right edge", async () => {
    const { scene, ghost } = await game();
    run(scene, 60);
    scene.input.keyDown("ArrowRight");
    run(scene, 240);
    // The floor is 96 wide: past x=96 the ghost leaves it and falls.
    expect(ghost.x).toBeGreaterThan(90);
  });

  it("gems fall, bounce on the floor (restitution 0.55) and are picked up by the ghost: score rises, the node is pooled", async () => {
    const { scene, ghost, vm, body } = await game();
    run(scene, 60);
    const entities = scene.find("entities")!;
    const gem = scene.prefabs.get("Gem")!.spawn({ parent: entities, x: 40, y: 0 });
    run(scene, 1);
    // It falls onto the floor (its sprite is 5 high, the floor's top is y=54) and bounces back up.
    const ys: number[] = [];
    for (let i = 0; i < 120; i++) {
      run(scene, 1);
      ys.push(gem.y);
    }
    const landedAt = ys.findIndex((y) => y >= 48);
    expect(landedAt).toBeGreaterThan(0);
    const lowest = Math.max(...ys.slice(0, landedAt + 3));
    const rebound = Math.min(...ys.slice(landedAt + 3, landedAt + 40));
    expect(lowest - rebound).toBeGreaterThan(5);
    expect(gem.pooled).toBe(false);
    // Put the ghost under another gem.
    body.teleport(60, 42);
    const gem2 = scene.prefabs.get("Gem")!.spawn({ parent: entities, x: 59, y: 20 });
    for (let i = 0; i < 90 && !gem2.pooled; i++) run(scene, 1);
    expect(gem2.pooled).toBe(true);
    expect(vm.score).toBe(130);
    expect(ghost.y).toBeGreaterThan(0);
  });

  it("a bat's sensor hurts the ghost: hp falls, the knockback pushes it left, the machine reacts", async () => {
    const { scene, ghost, vm } = await game();
    run(scene, 60);
    const bat = scene.prefabs.get("Bat")!.spawn({ parent: scene.find("entities")!, x: 30, y: 43 });
    const seen: string[] = [];
    scene.onStateChange = (_m, s) => seen.push(s);
    // The bat is a kinematic sensor: SineMotion is not built yet, so the test moves it left, onto the ghost.
    const body = bat.get(RigidBody)!;
    const tops: number[] = [];
    for (let i = 0; i < 120 && !bat.pooled; i++) {
      bat.x = bat.x - 0.5;
      run(scene, 1);
    }
    for (let i = 0; i < 30; i++) {
      run(scene, 1);
      tops.push(ghost.y);
    }
    expect(bat.pooled).toBe(true);
    expect(vm.hp).toBe(60);
    expect(seen).toContain("hurt");
    // The impulse is (-50, -60) px/s. PlayerController writes velocity.x every frame, so only the hop remains: up and back down.
    expect(Math.min(...tops)).toBeLessThan(42 - 3);
    expect(body.velocity.x).toBe(0);
    expect(scene.diagnostics).toEqual([]);
  });
});
