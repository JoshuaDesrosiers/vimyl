import { configure } from "./tools";
import { describe, expect, it } from "vitest";
import { BoxCollider, CircleCollider } from "./colliders";
import { RigidBody } from "./rigid-body";
import { worldOf } from "./world";
import { FLOOR, arena, comp, loadPhysics, run } from "./test-support";

const BOX = (id: string, x: number, y: number, extra = ""): string =>
  `  rect ${id} at ${x},${y} size 8x8 fill=k {\n    RigidBody { ${extra} }\n    BoxCollider { width: 8  height: 8 }\n  }`;

const WITH_PREFAB = (physics = ""): string =>
  `${arena(`  group pool\n${FLOOR}`, physics)}prefab Ball: ball {\n  RigidBody { }\n  CircleCollider { radius: 3  restitution: 0.4 }\n}\n`;

describe("world lifecycle", () => {
  it("worldOf finds the world of a scene, and scene.physics is the same object", async () => {
    const { scene, physics } = await loadPhysics(arena(BOX("a", 10, 0)));
    expect(worldOf(scene)).toBe(physics);
    expect(scene.physics).toBe(physics);
  });

  it("components added at run time get a body at the next step", async () => {
    const { scene, physics } = await loadPhysics(arena(`${FLOOR}\n  rect a at 10,0 size 8x8 fill=k`));
    run(scene, 2);
    expect(physics!.bodyCount).toBe(1);
    const a = scene.find("a")!;
    a.addComponent(RigidBody);
    a.addComponent(BoxCollider, { width: 8, height: 8 });
    run(scene, 120);
    expect(physics!.bodyCount).toBe(2);
    expect(a.y).toBeCloseTo(46, 1);
  });

  it("removing a component removes its Rapier object", async () => {
    const { scene, physics } = await loadPhysics(arena(`${FLOOR}\n${BOX("a", 10, 0)}`));
    run(scene, 120);
    const a = scene.find("a")!;
    expect(a.y).toBeCloseTo(46, 1);
    a.removeComponent(a.get(BoxCollider)!);
    run(scene, 3);
    expect(physics!.colliderCount).toBe(1);
    // Without its collider nothing stops a box dropped on it: it lands on the floor beside the same spot.
    const b = scene.createNode("rect", "b", scene.root);
    scene.ids.set("b", b);
    b.x = 10;
    b.y = 0;
    b.addComponent(RigidBody);
    b.addComponent(BoxCollider, { width: 8, height: 8 });
    run(scene, 120);
    expect(b.y).toBeCloseTo(46, 1);
    a.removeComponent(a.get(RigidBody)!);
    run(scene, 3);
    expect(physics!.bodyCount).toBe(2);
  });

  it("removing a rigid body leaves its collider static where it is", async () => {
    const { scene, physics } = await loadPhysics(arena(`${FLOOR}\n${BOX("a", 10, 46, "body: kinematic")}\n${BOX("b", 10, 0)}`));
    run(scene, 100);
    const a = scene.find("a")!;
    a.removeComponent(a.get(RigidBody)!);
    run(scene, 100);
    // b came to rest on a, which is now a static collider.
    expect(scene.find("b")!.y).toBeCloseTo(38, 1);
    expect(physics!.colliderCount).toBe(3);
  });

  it("destroying a node removes its body, collider and map entry (after the last events)", async () => {
    const { scene, physics } = await loadPhysics(arena(`${FLOOR}\n${BOX("a", 10, 0)}\n${BOX("b", 30, 0)}`));
    run(scene, 100);
    const before = physics!.byHandle.size;
    scene.find("a")!.destroy();
    run(scene, 3);
    expect(physics!.bodyCount).toBe(2);
    expect(physics!.byHandle.size).toBe(before - 1);
    expect(physics!.world.bodies.len()).toBe(2);
    expect(physics!.world.colliders.len()).toBe(2);
  });

  it("a disabled node leaves the simulation without being destroyed, and returns where it was put", async () => {
    const { scene, physics } = await loadPhysics(arena(`${FLOOR}\n${BOX("a", 10, 0)}`));
    run(scene, 100);
    const a = scene.find("a")!;
    a.active = false;
    run(scene, 60);
    expect(physics!.bodyCount).toBe(1);
    expect(a.y).toBeCloseTo(46, 1);
    a.x = 60;
    a.y = 10;
    a.active = true;
    run(scene, 1);
    expect(physics!.bodyCount).toBe(2);
    expect(comp(scene, "a", RigidBody).velocity.y).toBeLessThan(10);
    run(scene, 120);
    expect(a.x).toBeCloseTo(60, 2);
    expect(a.y).toBeCloseTo(46, 1);
  });
});

describe("pooled prefabs", () => {
  it("a spawned prefab falls and bounces; destroying it pools it; the next spawn reuses the same Rapier body at a fresh position, at rest", async () => {
    const { scene, physics } = await loadPhysics(WITH_PREFAB());
    const ball = scene.prefabs.get("Ball")!;
    const pool = scene.find("pool")!;
    const first = ball.spawn({ parent: pool, x: 30, y: 0 });
    run(scene, 60);
    expect(first.y).toBeGreaterThan(30);
    const handle = first.get(RigidBody)!.__rb!.handle;
    first.destroy();
    run(scene, 2);
    expect(physics!.bodyCount).toBe(1); // only the floor
    const again = ball.spawn({ parent: pool, x: 70, y: 5 });
    expect(again).toBe(first);
    run(scene, 1);
    const body = again.get(RigidBody)!;
    expect(body.__rb!.handle).toBe(handle);
    expect(physics!.bodyCount).toBe(2);
    expect(again.x).toBeCloseTo(70, 3);
    expect(again.y).toBeLessThan(8);
    expect(body.velocity.x).toBe(0);
    expect(body.velocity.y).toBeLessThan(10);
  });

  it("spawn and destroy cycles do not grow the world", async () => {
    const { scene, physics } = await loadPhysics(WITH_PREFAB());
    const ball = scene.prefabs.get("Ball")!;
    const pool = scene.find("pool")!;
    for (let i = 0; i < 100; i++) {
      const b = ball.spawn({ parent: pool, x: 20 + (i % 5), y: 0 });
      run(scene, 3);
      b.destroy();
      run(scene, 1);
    }
    run(scene, 3);
    expect(physics!.world.bodies.len()).toBe(2);
    expect(physics!.world.colliders.len()).toBe(2);
    expect(physics!.byHandle.size).toBe(2);
  });

  it("an instance that lost a part on its own is freed, not pooled, and its Rapier objects are swept", async () => {
    const src = `${arena(`  group pool\n${FLOOR}`)}prefab Pair: ball {\n  RigidBody { }\n  CircleCollider { radius: 3 }\n  rect part at 0,0 size 2x2 fill=k {\n    BoxCollider { width: 2  height: 2 }\n  }\n}\n`;
    const { scene, physics } = await loadPhysics(src);
    const pair = scene.prefabs.get("Pair")!.spawn({ parent: scene.find("pool")!, x: 30, y: 0 });
    run(scene, 5);
    expect(physics!.colliderCount).toBe(3);
    pair.find("part")!.destroy();
    run(scene, 2);
    pair.destroy();
    run(scene, 70);
    expect(pair.pooled).toBe(false);
    expect(physics!.bodyCount).toBe(1);
    expect(physics!.colliderCount).toBe(1);
    expect(physics!.world.bodies.len()).toBe(1);
  });

  it("spawn field overrides reach the collider", async () => {
    const { scene } = await loadPhysics(WITH_PREFAB());
    const b = scene.prefabs.get("Ball")!.spawn({ parent: scene.find("pool")!, x: 30, y: 0, "CircleCollider.radius": 6, "RigidBody.gravityScale": 0 });
    run(scene, 5);
    expect(b.get(RigidBody)!.__rb!.gravityScale()).toBe(0);
    expect(b.get(CircleCollider)!.__col!.radius()).toBeCloseTo(6 / 16, 6);
  });
});

describe("step rate", () => {
  const fall = async (rate: number): Promise<{ y: number; steps: number }> => {
    const { scene, physics } = await loadPhysics(arena(BOX("a", 10, 0), `physics { rate ${rate} }`));
    run(scene, 60);
    return { y: scene.find("a")!.y, steps: physics!.stepCount };
  };

  it("runs rate/60 Rapier steps per tick, and the fall is the same whatever the rate", async () => {
    const r60 = await fall(60);
    const r120 = await fall(120);
    const r30 = await fall(30);
    expect(r60.steps).toBe(60);
    expect(r120.steps).toBe(120);
    expect(r30.steps).toBe(30);
    expect(Math.abs(r120.y - r60.y)).toBeLessThan(2);
    expect(Math.abs(r30.y - r60.y)).toBeLessThan(6);
    expect(r60.y).toBeGreaterThan(140);
  });

  it("configure changes the rate while playing", async () => {
    const { scene, physics } = await loadPhysics(arena(BOX("a", 10, 0)));
    run(scene, 10);
    const s0 = physics!.stepCount;
    configure(physics!, { rate: 120 });
    run(scene, 10);
    expect(physics!.stepCount - s0).toBe(20);
  });
});

describe("dispose", () => {
  it("frees Rapier, detaches from the scene, and leaves the scene running", async () => {
    const { scene, physics } = await loadPhysics(arena(`${FLOOR}\n${BOX("a", 10, 0)}`));
    run(scene, 10);
    physics!.dispose();
    expect(scene.physics).toBeNull();
    expect(worldOf(scene)).toBeNull();
    const y = scene.find("a")!.y;
    run(scene, 30);
    expect(scene.find("a")!.y).toBe(y);
    expect(scene.diagnostics).toEqual([]);
    // Components can still be touched without a world.
    const body = comp(scene, "a", RigidBody);
    expect(body.grounded).toBe(false);
    body.teleport(5, 5);
    body.velocity.x = 3;
    scene.find("a")!.destroy();
    run(scene, 2);
    physics!.dispose();
  });

  it("attaching a new world to a scene replaces the old one and picks up the live components", async () => {
    const { scene, physics, file } = await loadPhysics(arena(`${FLOOR}\n${BOX("a", 10, 0)}`));
    run(scene, 10);
    const { attachPhysics } = await import("./world");
    const again = attachPhysics(scene, physics!.rapier, physics!.settings);
    expect(again).not.toBe(physics);
    expect(worldOf(scene)).toBe(again);
    run(scene, 150);
    expect(scene.find("a")!.y).toBeCloseTo(46, 1);
    expect(again.bodyCount).toBe(2);
    void file;
  });
});
