import { afterEach, describe, expect, it } from "vitest";
import { ComponentRegistry } from "@griddle/core";
import { parse } from "@griddle/lang";
import { ensurePhysics, isPhysicsLoaded, loadOrReport, resetPhysicsLoader, type Rapier, type RapierLoader } from "./loader";
import { loadSceneWithPhysics } from "./load";
import { physicsComponents } from "./register";
import { PHYSICS_COMPONENTS, physicsSettingsOf, usesPhysics } from "./uses";
import { FLOOR, arena, loadPhysics, run } from "./test-support";
import { RigidBody } from "./rigid-body";

afterEach(() => resetPhysicsLoader());

const NOPHYSICS = `griddle 1
artboard A 96x64 {
  rect box at 10,0 size 8x8 fill=k
  group g
}
`;

function spyLoader(): { loader: RapierLoader; calls: boolean[] } {
  const calls: boolean[] = [];
  const loader: RapierLoader = async (deterministic) => {
    calls.push(deterministic);
    const mod = (deterministic ? await import("@dimforge/rapier2d-deterministic-compat") : await import("@dimforge/rapier2d-compat")) as unknown as Rapier;
    await mod.init();
    return mod;
  };
  return { loader, calls };
}

describe("lazy loading (R1.1)", () => {
  it("a scene without physics components never loads Rapier", async () => {
    const { loader, calls } = spyLoader();
    const registry = new ComponentRegistry();
    registry.registerModule(physicsComponents);
    const r = await loadSceneWithPhysics(parse(NOPHYSICS).file, { registry, loader });
    expect(r.physics).toBeNull();
    expect(calls).toEqual([]);
    expect(isPhysicsLoaded()).toBe(false);
    expect(r.scene.physics).toBeNull();
    run(r.scene, 10);
    expect(r.scene.diagnostics).toEqual([]);
  });

  it("a scene with a physics component loads it once, before the scene is returned", async () => {
    const { loader, calls } = spyLoader();
    const r = await loadPhysics(arena(`${FLOOR}`), { loader });
    expect(calls).toEqual([false]);
    expect(isPhysicsLoaded()).toBe(true);
    expect(r.scene.physics).toBe(r.physics);
    // Loading finished before the first frame: bodies appear at the first step.
    run(r.scene, 1);
    expect(r.physics!.bodyCount).toBe(1);
  });

  it("two scenes share the loaded module", async () => {
    const { loader, calls } = spyLoader();
    const a = await loadPhysics(arena(FLOOR), { loader });
    const b = await loadPhysics(arena(FLOOR), { loader });
    expect(calls).toHaveLength(1);
    expect(a.physics!.rapier).toBe(b.physics!.rapier);
    expect(a.physics).not.toBe(b.physics);
  });

  it("the deterministic setting asks for the deterministic build; the two builds are loaded separately", async () => {
    const { loader, calls } = spyLoader();
    await loadPhysics(arena(FLOOR, "physics { deterministic true }"), { loader });
    await loadPhysics(arena(FLOOR), { loader });
    expect(calls).toEqual([true, false]);
    expect(isPhysicsLoaded(true)).toBe(true);
    expect(isPhysicsLoaded(false)).toBe(true);
  });

  it("`force` loads it for scripts that add bodies at run time", async () => {
    const { loader, calls } = spyLoader();
    const registry = new ComponentRegistry();
    registry.registerModule(physicsComponents);
    const r = await loadSceneWithPhysics(parse(NOPHYSICS).file, { registry, loader, force: true });
    expect(calls).toEqual([false]);
    expect(r.physics).not.toBeNull();
    // A script adds a body to a node later.
    const box = r.scene.find("box")!;
    box.addComponent(RigidBody);
    box.addComponent(physicsComponents.BoxCollider);
    run(r.scene, 30);
    expect(box.y).toBeGreaterThan(10);
  });

  it("ensurePhysics shares one load between concurrent callers and returns the same module", async () => {
    const { loader, calls } = spyLoader();
    const [a, b] = await Promise.all([ensurePhysics({ loader }), ensurePhysics({ loader })]);
    expect(a).toBe(b);
    expect(calls).toHaveLength(1);
  });
});

describe("a failed load (R1.3)", () => {
  const failing: RapierLoader = () => Promise.reject(new Error("net::ERR_CONNECTION_REFUSED"));

  it("is a diagnostic, and the scene runs without physics", async () => {
    const r = await loadPhysics(arena(`${FLOOR}\n  rect a at 10,0 size 8x8 fill=k {\n    RigidBody { }\n    BoxCollider { width: 8  height: 8 }\n  }`), { loader: failing });
    expect(r.physics).toBeNull();
    const d = r.diagnostics.find((x) => x.code === "physics/load-failed")!;
    expect(d.severity).toBe("error");
    expect(d.message).toContain("ERR_CONNECTION_REFUSED");
    expect(d.hint).toContain("without physics");
    expect(r.scene.physics).toBeNull();
    run(r.scene, 60);
    // Nothing fell, nothing threw.
    expect(r.scene.find("a")!.y).toBe(0);
    expect(r.scene.diagnostics.filter((x) => x.code === "core/script-error")).toEqual([]);
  });

  it("is not remembered: the next attempt can succeed", async () => {
    await expect(ensurePhysics({ loader: failing })).rejects.toThrow("ERR_CONNECTION_REFUSED");
    expect(isPhysicsLoaded()).toBe(false);
    const { loader } = spyLoader();
    await expect(ensurePhysics({ loader })).resolves.toBeDefined();
    expect(isPhysicsLoaded()).toBe(true);
  });

  it("loadOrReport returns null and reports on the scene", async () => {
    const r = await loadPhysics(arena(FLOOR), { loader: spyLoader().loader });
    resetPhysicsLoader();
    const got = await loadOrReport(r.scene, { loader: failing });
    expect(got).toBeNull();
    expect(r.scene.diagnostics.map((d) => d.code)).toContain("physics/load-failed");
  });
});

describe("usesPhysics and physicsSettingsOf", () => {
  const src = (body: string, extra = ""): string => `griddle 1\nartboard A 96x64 {\n${body}\n}\nartboard B 32x32 {\n  physics { gravity 0,10 }\n}\n${extra}`;

  it("sees physics components anywhere in the artboard, at any depth", () => {
    for (const type of PHYSICS_COMPONENTS) {
      expect(usesPhysics(parse(src(`  group g {\n    group h {\n      ${type} { }\n    }\n  }`)).file)).toBe(true);
    }
    expect(usesPhysics(parse(src("  group g")).file)).toBe(false);
  });

  it("sees prefabs, because a script can spawn them", () => {
    const prefab = "prefab P: s {\n  RigidBody { }\n}\n";
    expect(usesPhysics(parse(src("  group g", prefab)).file)).toBe(true);
    expect(usesPhysics(parse(src("  group g", "prefab P: s {\n  group c {\n    BoxCollider { }\n  }\n}\n")).file)).toBe(true);
  });

  it("looks only at the named artboard (and the prefabs)", () => {
    const f = parse(`griddle 1\nartboard A 8x8 {\n  group g {\n    RigidBody { }\n  }\n}\nartboard B 8x8 {\n  group h\n}\n`).file;
    expect(usesPhysics(f, "A")).toBe(true);
    expect(usesPhysics(f, "B")).toBe(false);
  });

  it("a physics block alone does not need Rapier", () => {
    expect(usesPhysics(parse(`griddle 1\nartboard A 8x8 {\n  physics { gravity 0,1 }\n}\n`).file)).toBe(false);
  });

  it("settings come from the artboard asked for, with overrides on top", () => {
    const f = parse(src("  physics { scale 8  rate 30  layers [a, b] }")).file;
    expect(physicsSettingsOf(f, "A")).toMatchObject({ scale: 8, rate: 30, gravityY: 300, layers: ["default", "a", "b"] });
    expect(physicsSettingsOf(f, "B")).toMatchObject({ gravityX: 0, gravityY: 10, scale: 16, rate: 60, layers: ["default"] });
    expect(physicsSettingsOf(f, "A", { deterministic: true }).deterministic).toBe(true);
    expect(physicsSettingsOf(f, "Nope")).toMatchObject({ gravityY: 300 });
  });
});

describe("the entry point does not pull Rapier in statically", () => {
  it("only loader.ts names the Rapier packages as modules, and only through dynamic import()", async () => {
    const { readFileSync, readdirSync } = await import("node:fs");
    const dir = new URL(".", import.meta.url);
    const offenders: string[] = [];
    for (const f of readdirSync(dir)) {
      if (!f.endsWith(".ts") || f.endsWith(".test.ts")) continue;
      const text = readFileSync(new URL(f, dir), "utf8");
      for (const line of text.split("\n")) {
        const staticValueImport = /^\s*(import|export)\s+(?!type\b)[^;]*from\s+["']@dimforge\//.test(line);
        if (staticValueImport) offenders.push(`${f}: ${line.trim()}`);
        if (/import\(["']@dimforge\//.test(line) && f !== "loader.ts") offenders.push(`${f}: ${line.trim()}`);
      }
    }
    expect(offenders).toEqual([]);
  });

});
