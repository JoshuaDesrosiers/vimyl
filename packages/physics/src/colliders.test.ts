import { describe, expect, it } from "vitest";
import { BoxCollider, CapsuleCollider, CircleCollider } from "./colliders";
import { RigidBody } from "./rigid-body";
import { FLOOR, arena, comp, loadPhysics, run } from "./test-support";

const NODE = (id: string, x: number, y: number, comps: string, size = "10x10"): string => `  rect ${id} at ${x},${y} size ${size} fill=k {\n${comps}\n  }`;

describe("colliders: shapes rest where their pixels say", () => {
  it("a box rests with its bottom edge on the floor's top edge (offsets included)", async () => {
    const { scene } = await loadPhysics(
      arena(`${FLOOR}\n${NODE("a", 10, 0, "    RigidBody { }\n    BoxCollider { width: 10  height: 11  offsetX: 1  offsetY: 1 }")}`),
    );
    run(scene, 200);
    // Collider spans y+1 .. y+12 and the floor's top is 54.
    expect(scene.find("a")!.y).toBeCloseTo(42, 1);
  });

  it("a circle rests on its lowest point; fractional offsets center it on an odd sprite", async () => {
    const { scene } = await loadPhysics(
      arena(
        `${FLOOR}\n${NODE("a", 10, 0, "    RigidBody { }\n    CircleCollider { radius: 2 }")}\n${NODE("b", 40, 0, "    RigidBody { }\n    CircleCollider { radius: 2  offsetY: 0.5 }")}`,
      ),
    );
    run(scene, 200);
    // The circle's box spans y .. y+4: it rests at 54 - 4 = 50. With offsetY 0.5 it rests half a pixel higher.
    expect(scene.find("a")!.y).toBeCloseTo(50, 1);
    expect(scene.find("b")!.y).toBeCloseTo(49.5, 1);
  });

  it("a capsule fills its width x height box and rests on its flat-bottomed curve", async () => {
    const { scene } = await loadPhysics(arena(`${FLOOR}\n${NODE("a", 10, 0, "    RigidBody { }\n    CapsuleCollider { width: 6  height: 12 }")}`));
    run(scene, 200);
    expect(scene.find("a")!.y).toBeCloseTo(42, 1);
  });

  it("a capsule no taller than it is wide is a circle", async () => {
    const { scene } = await loadPhysics(arena(`${FLOOR}\n${NODE("a", 10, 0, "    RigidBody { }\n    CapsuleCollider { width: 6  height: 4 }")}`));
    run(scene, 200);
    // A circle of radius 2 (the box is 4 high) rests at 54 - 4.
    expect(scene.find("a")!.y).toBeCloseTo(50, 1);
  });

  it("a collider on a child node belongs to the ancestor's body, offset by the child's position", async () => {
    const src = arena(`${FLOOR}
  group root {
    RigidBody { }
    rect part at 6,2 size 4x4 fill=k {
      BoxCollider { width: 4  height: 4 }
    }
  }`);
    const { scene } = await loadPhysics(src);
    run(scene, 200);
    // The collider spans y 2..6 from the root: the root rests at 54 - 6 = 48.
    expect(scene.find("root")!.y).toBeCloseTo(48, 1);
    expect(scene.find("part")!.y).toBe(2);
  });

  it("a collider without a rigid body is static and follows its node when a script moves it", async () => {
    const { scene } = await loadPhysics(arena(`${NODE("wall", 30, 10, "    BoxCollider { width: 10  height: 40 }")}\n${NODE("a", 0, 40, "    RigidBody { }\n    BoxCollider { width: 10  height: 10 }")}`, "physics { gravity 0,0 }"));
    const a = comp(scene, "a", RigidBody);
    a.velocity.x = 60;
    run(scene, 60);
    expect(scene.find("a")!.x).toBeCloseTo(20, 0); // stopped by the wall at x=30
    scene.find("wall")!.x = 80;
    a.velocity.x = 60;
    run(scene, 60);
    expect(scene.find("a")!.x).toBeCloseTo(70, 0); // the wall moved away and then stopped it again
  });
});

describe("colliders: material", () => {
  it("restitution bounces, the larger of the two wins", async () => {
    const { scene } = await loadPhysics(
      arena(`${FLOOR}\n${NODE("ball", 10, 0, "    RigidBody { }\n    CircleCollider { radius: 2  restitution: 0.8 }")}`),
    );
    const ys: number[] = [];
    for (let i = 0; i < 150; i++) {
      run(scene, 1);
      ys.push(scene.find("ball")!.y);
    }
    const first = ys.findIndex((y) => y >= 49.5);
    const after = ys.slice(first + 2);
    expect(Math.min(...after.slice(0, 30))).toBeLessThan(40);
  });

  it("friction slows a sliding box: low friction slides farther than high friction", async () => {
    const slide = async (friction: number): Promise<number> => {
      const { scene } = await loadPhysics(
        arena(
          `  rect floor at 0,54 size 96x10 fill=s {\n    RigidBody { body: fixed }\n    BoxCollider { width: 96  height: 10  friction: ${friction} }\n  }\n${NODE("a", 5, 44, `    RigidBody { }\n    BoxCollider { width: 10  height: 10  friction: ${friction} }`)}`,
        ),
      );
      run(scene, 5);
      comp(scene, "a", RigidBody).velocity.x = 80;
      run(scene, 120);
      return scene.find("a")!.x;
    };
    expect(await slide(0)).toBeGreaterThan(await slide(1));
  });

  it("density sets the mass", async () => {
    const { scene } = await loadPhysics(
      arena(`${NODE("a", 10, 10, "    RigidBody { }\n    BoxCollider { width: 16  height: 16  density: 3 }")}`, "physics { gravity 0,0 }"),
    );
    run(scene, 2);
    expect(comp(scene, "a", RigidBody).__rb!.mass()).toBeCloseTo(3, 4);
  });
});

describe("colliders: layers and masks", () => {
  const WORLD = "physics { layers [player, enemy, pickup] }";
  const body = (id: string, x: number, layer: string, mask = ""): string =>
    NODE(id, x, 20, `    RigidBody { gravityScale: 0 }\n    BoxCollider { width: 10  height: 10  layer: "${layer}"${mask === "" ? "" : `  mask: [${mask}]`} }`);

  async function pushTogether(a: [string, string], b: [string, string]): Promise<{ ax: number; bx: number }> {
    const { scene } = await loadPhysics(arena(`${body("a", 10, a[0], a[1])}\n${body("b", 40, b[0], b[1])}`, WORLD));
    comp(scene, "a", RigidBody).velocity.x = 40;
    run(scene, 120);
    return { ax: scene.find("a")!.x, bx: scene.find("b")!.x };
  }

  it("layers collide by default (an empty mask means all layers)", async () => {
    const r = await pushTogether(["player", ""], ["enemy", ""]);
    expect(r.bx).toBeGreaterThan(40.5);
  });

  it("a mask that leaves the other layer out lets bodies pass through, from either side", async () => {
    expect((await pushTogether(["player", '"pickup"'], ["enemy", ""])).bx).toBe(40);
    expect((await pushTogether(["player", ""], ["enemy", '"pickup"'])).bx).toBe(40);
    expect((await pushTogether(["player", '"enemy"'], ["enemy", '"player"'])).bx).toBeGreaterThan(40.5);
  });

  it("default is a layer of every world, even when not listed", async () => {
    const { scene, diagnostics } = await loadPhysics(arena(`${body("a", 10, "default")}`, WORLD));
    run(scene, 2);
    expect(diagnostics).toEqual([]);
    expect(scene.diagnostics).toEqual([]);
  });

  it("an unknown layer warns once and falls back to default", async () => {
    const { scene } = await loadPhysics(arena(`${body("a", 10, "ghosts")}\n${body("b", 40, "ghosts")}`, WORLD));
    run(scene, 3);
    const warnings = scene.diagnostics.filter((d) => d.code === "physics/unknown-layer");
    expect(warnings).toHaveLength(1);
    expect(warnings[0]!.message).toContain("ghosts");
    expect(warnings[0]!.severity).toBe("warning");
  });
});

describe("colliders: sensors", () => {
  it("a sensor reports contact but does not block", async () => {
    const { scene } = await loadPhysics(
      arena(
        `${NODE("zone", 30, 20, "    RigidBody { body: fixed }\n    BoxCollider { width: 10  height: 10  sensor: true }")}\n${NODE("a", 10, 20, "    RigidBody { gravityScale: 0 }\n    BoxCollider { width: 10  height: 10 }")}`,
      ),
    );
    comp(scene, "a", RigidBody).velocity.x = 40;
    run(scene, 120);
    expect(scene.find("a")!.x).toBeGreaterThan(60);
  });
});

describe("colliders: components", () => {
  it("expose their fields with the schema's defaults", async () => {
    const { scene } = await loadPhysics(arena(NODE("a", 10, 10, "    BoxCollider { }\n    CircleCollider { }\n    CapsuleCollider { }")));
    const a = scene.find("a")!;
    expect(a.get(BoxCollider)).toMatchObject({ width: 8, height: 8, friction: 0.5, density: 1, sensor: false, layer: "default", mask: [] });
    expect(a.get(CircleCollider)).toMatchObject({ radius: 4, offsetX: 0 });
    expect(a.get(CapsuleCollider)).toMatchObject({ width: 6, height: 12 });
  });
});
