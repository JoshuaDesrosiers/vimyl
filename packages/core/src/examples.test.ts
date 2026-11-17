/**
 * Spec task 16: the scripts of `examples/scripts/*.ts` (ported from the mockup) run against
 * the real engine API, and `examples/hud.grd` loads and plays with them.
 *
 * `@griddle/engine` resolves to this package (see the root vitest config). The built-in
 * components the scripts import from `@griddle/physics` and `@griddle/fx` are the stand-ins
 * of `example-fakes.ts`: this package may not depend on them (dependencies flow downward). The real
 * physics classes run the same scripts and `examples/hud.grd` in `packages/physics/src/hud.test.ts`.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { BUILTIN_SCHEMAS, createRegistry, formatDiagnostic, parse, validate, type ComponentSchema } from "@griddle/lang";
import { EXAMPLE_SCRIPT_SCHEMAS } from "../../lang/src/test-script-schemas";
import { COLLISION, ComponentRegistry, extractModule, setRandomSource, mulberry32, type Scene, type SceneNode } from "./index";
import * as fakes from "./example-fakes";
import { classFromSchema } from "./test-arbitraries";
import { loadSource, run } from "./test-support";

vi.mock("@griddle/physics", () => import("./example-fakes"));
vi.mock("@griddle/fx", () => import("./example-fakes"));

const NAMES = ["PlayerController", "Spawner", "Pickup", "Damager", "DamageTrail"] as const;
type Mod = Record<string, unknown>;
// A variable specifier keeps TypeScript from pulling the example files into this package's program.
const importExample = (name: string): Promise<Mod> => import(/* @vite-ignore */ `../../../examples/scripts/${name}.ts`) as Promise<Mod>;

const modules = new Map<string, Mod>();
for (const n of NAMES) modules.set(n, await importExample(n));
const hudSource = readFileSync(new URL("../../../examples/hud.grd", import.meta.url), "utf8");

function makeRegistry(): ComponentRegistry {
  const registry = new ComponentRegistry();
  const faked = new Set(Object.keys(fakes));
  registry.registerModule(fakes as unknown as Mod, { source: "builtin" });
  for (const s of BUILTIN_SCHEMAS) if (!faked.has(s.type)) registry.register(s.type, classFromSchema(s), s);
  for (const n of NAMES) registry.registerModule(modules.get(n)!, { source: { script: `./scripts/${n}.ts` } });
  return registry;
}

describe("example scripts: extractSchema", () => {
  it("matches the schemas the language tests assume, field for field", () => {
    for (const expected of EXAMPLE_SCRIPT_SCHEMAS) {
      const { classes, diagnostics } = extractModule(modules.get(expected.type)!, { source: expected.source });
      expect(diagnostics.map(formatDiagnostic)).toEqual([]);
      expect(classes).toHaveLength(1);
      expect(classes[0]!.schema).toEqual(expected);
    }
  });

  it("declares, for the stand-in components, fields that agree with BUILTIN_SCHEMAS", () => {
    // The stand-ins carry only what the example scripts touch. Each field they do declare must have
    // the key, type and default of the built-in schema (the real classes are checked in full by
    // `@griddle/physics` and `@griddle/fx`).
    const { classes } = extractModule(fakes as unknown as Mod, { source: "builtin" });
    for (const c of classes) {
      const expected: ComponentSchema = BUILTIN_SCHEMAS.find((s) => s.type === c.name)!;
      expect(c.schema.category).toBe(expected.category);
      for (const f of c.schema.fields) {
        const real = expected.fields.find((e) => e.key === f.key);
        expect(real, `${c.name}.${f.key} is not in BUILTIN_SCHEMAS`).toBeDefined();
        expect({ type: f.type, default: f.default }).toEqual({ type: real!.type, default: real!.default });
      }
    }
  });
});

describe("examples/hud.grd with the real scripts", () => {
  it("validates against the registry extracted from the classes", () => {
    const registry = makeRegistry();
    const { file } = parse(hudSource);
    const problems = validate(file, createRegistry(registry.schemas()));
    expect(problems.map(formatDiagnostic)).toEqual([]);
  });

  it("loads with no diagnostics and wires every component", () => {
    const { scene, diagnostics } = loadSource(hudSource, makeRegistry());
    expect(diagnostics.map(formatDiagnostic)).toEqual([]);
    const ghost = scene.find("ghost")!;
    expect(ghost.components.map((c) => c.__info.name)).toEqual(["PlayerController", "RigidBody", "BoxCollider", "HitFlash"]);
    const pc = ghost.components[0] as unknown as { speed: number; player: unknown };
    expect(pc.speed).toBe(48);
    expect(pc.player).toBe(scene.viewModels.get("Player")!.data);
    expect(scene.camera.id).toBe("main");
    expect([scene.camera.width, scene.camera.height]).toEqual([96, 64]);
    expect(scene.find("floor")!.get(fakes.RigidBody)!.body).toBe("fixed");
    expect(scene.find("hp_fill")!.value).toBeCloseTo(0.72, 5);
    expect(scene.find("message")!.text).toBe("BOO!");
    expect(scene.find("score")!.text).toBe("SCORE 120");
    const spawner = scene.find("entities")!.components[0] as unknown as { gem: { name: string }; bat: { name: string } };
    expect([spawner.gem.name, spawner.bat.name]).toEqual(["Gem", "Bat"]);
    // DitherVignette and Outline are declared disabled.
    expect(scene.camera.components.filter((c) => !c.enabled).map((c) => c.__info.name)).toEqual(["DitherVignette", "Outline"]);
  });
});

function game(): { scene: Scene; ghost: SceneNode; body: fakes.RigidBody; vm: Record<string, unknown> } {
  setRandomSource(mulberry32(7));
  const { scene } = loadSource(hudSource, makeRegistry());
  const ghost = scene.find("ghost")!;
  return { scene, ghost, body: ghost.get(fakes.RigidBody)!, vm: scene.viewModels.get("Player")!.data };
}

describe("PlayerController", () => {
  it("moves with the horizontal axis and jumps within the coyote window", () => {
    const { scene, body } = game();
    run(scene, 1);
    expect(body.velocity.x).toBe(0);
    scene.input.keyDown("ArrowRight");
    run(scene, 1);
    expect(body.velocity.x).toBe(48);
    scene.input.keyUp("ArrowRight");
    scene.input.keyDown("ArrowLeft");
    run(scene, 1);
    expect(body.velocity.x).toBe(-48);

    // Grounded: jump works.
    body.grounded = true;
    run(scene, 1);
    scene.input.keyDown("Space");
    run(scene, 1);
    expect(body.velocity.y).toBe(-120);

    // Airborne for longer than coyoteMs (80): no jump.
    body.velocity.y = 0;
    body.grounded = false;
    scene.input.keyUp("Space");
    run(scene, 10); // ~167 ms
    scene.input.keyDown("Space");
    run(scene, 1);
    expect(body.velocity.y).toBe(0);
  });

  it("allows a late jump inside the coyote window", () => {
    const { scene, body } = game();
    body.grounded = true;
    run(scene, 1);
    body.grounded = false;
    run(scene, 2); // ~33 ms
    scene.input.keyDown("Space");
    run(scene, 1);
    expect(body.velocity.y).toBe(-120);
  });

  it("stops reading input at 0 hp", () => {
    const { scene, body, vm } = game();
    vm.hp = 0;
    scene.input.keyDown("ArrowRight");
    run(scene, 2);
    expect(body.velocity.x).toBe(0);
  });
});

describe("Spawner", () => {
  it("spawns gems from the sky and bats from the right edge, into its own group", () => {
    const { scene } = game();
    const entities = scene.find("entities")!;
    run(scene, 400); // ~6.7 s at 700-1300 ms intervals
    const kids = entities.children;
    expect(kids.length).toBeGreaterThanOrEqual(4);
    const gems = kids.filter((k) => k.sprite === "gem");
    const bats = kids.filter((k) => k.sprite === "bat");
    expect(gems.length).toBeGreaterThan(0);
    expect(bats.length).toBeGreaterThan(0);
    expect(gems.length + bats.length).toBe(kids.length);
    for (const b of bats) {
      expect(b.parent).toBe(entities);
      expect(b.y).toBeGreaterThanOrEqual(38);
      expect(b.y).toBeLessThan(46);
    }
    for (const g of gems) {
      expect(g.x).toBeGreaterThanOrEqual(4);
      expect(g.x).toBeLessThan(96 - 8);
    }
    expect(scene.diagnostics).toEqual([]);
  });

  it("respects the batChance field, edited live", () => {
    const { scene } = game();
    const entities = scene.find("entities")!;
    const spawner = entities.components[0]!;
    scene.setField(spawner, "batChance", { t: "num", v: 1 });
    run(scene, 300);
    expect(entities.children.every((k) => k.sprite === "bat")).toBe(true);
    expect(entities.children.length).toBeGreaterThan(0);
  });
});

describe("Pickup and Damager", () => {
  it("a gem touching the ghost adds score, bursts and returns to the pool", () => {
    const { scene, ghost, body, vm } = game();
    const gem = scene.prefabs.get("Gem")!.spawn({ parent: scene.find("entities")!, x: 10, y: 40 });
    run(scene, 1);
    const burst = gem.get(fakes.ParticleBurst)!;
    scene.physics = { step: () => scene.pushCollision(COLLISION.enter, gem, ghost, body, 0, -1) };
    run(scene, 1);
    scene.physics = null;
    expect(vm.score).toBe(130);
    expect(burst.plays).toBe(1);
    expect(gem.pooled).toBe(true);
    expect(scene.find("score")!.text).toBe("SCORE 130");
    expect(scene.prefabs.get("Gem")!.pool).toContain(gem);
  });

  it("a bat sensor hurts the ghost: hp falls, the machine reacts, knockback and effects fire", () => {
    const { scene, ghost, body, vm } = game();
    const bat = scene.prefabs.get("Bat")!.spawn({ parent: scene.find("entities")!, x: 30, y: 42 });
    run(scene, 1);
    const seen: string[] = [];
    scene.onStateChange = (_m, s) => seen.push(s);
    scene.physics = { step: () => scene.pushCollision(COLLISION.triggerEnter, bat, ghost, body, 0, 0) };
    run(scene, 1);
    scene.physics = null;
    expect(vm.hp).toBe(60);
    expect(seen).toEqual(["hurt"]);
    expect(ghost.get(fakes.HitFlash)!.plays).toBe(1);
    expect(scene.camera.get(fakes.CameraShake)!.kicks).toBe(1);
    // Ghost is at x=10, bat at x=30: knocked left (-50) and up.
    expect(body.impulses).toEqual([{ x: -50, y: -60 }]);
    expect(bat.pooled).toBe(true);
    expect(scene.find("hp_fill")!.value).toBeCloseTo(0.6, 5);
    expect(scene.diagnostics).toEqual([]);
  });

  it("repeated bat hits drive hp to 0 and the low-health state shows in between", () => {
    const { scene, ghost, body, vm } = game();
    const seen: string[] = [];
    scene.onStateChange = (_m, s) => seen.push(s);
    for (let i = 0; i < 7; i++) {
      const bat = scene.prefabs.get("Bat")!.spawn({ parent: scene.find("entities")!, x: 30, y: 42 });
      run(scene, 1);
      scene.physics = { step: () => scene.pushCollision(COLLISION.triggerEnter, bat, ghost, body, 0, 0) };
      run(scene, 1);
      scene.physics = null;
      run(scene, 50); // let `hurt` finish
    }
    expect(vm.hp).toBe(0);
    expect(seen).toContain("low");
    expect(seen.filter((s) => s === "hurt").length).toBeGreaterThanOrEqual(6);
  });
});
