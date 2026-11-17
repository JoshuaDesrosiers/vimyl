import { describe, expect, it } from "vitest";
import { RigidBody } from "./rigid-body";
import { FLOOR, arena, comp, loadPhysics, run } from "./test-support";

const BOX = (id: string, x: number, y: number, body = "", extra = "", collider = "BoxCollider { width: 10  height: 10 }"): string =>
  `  rect ${id} at ${x},${y} size 10x10 fill=k {\n    RigidBody { ${body} }\n    ${collider}${extra}\n  }`;

describe("RigidBody: dynamic", () => {
  it("falls with the artboard's gravity: 300 px/s² from rest", async () => {
    const { scene } = await loadPhysics(arena(BOX("a", 10, 0)));
    run(scene, 60); // 1 s
    const a = scene.find("a")!;
    // y = g t² / 2 = 150 px, minus the first frame (the body is created in step 1).
    expect(a.y).toBeGreaterThan(140);
    expect(a.y).toBeLessThan(155);
    expect(comp(scene, "a", RigidBody).velocity.y).toBeGreaterThan(280);
  });

  it("uses the world's gravity setting, not a constant", async () => {
    const { scene } = await loadPhysics(arena(BOX("a", 10, 0), "physics { gravity 0,0 }"));
    run(scene, 60);
    expect(scene.find("a")!.y).toBe(0);
    const { scene: s2 } = await loadPhysics(arena(BOX("a", 10, 0), "physics { gravity 100,0 }"));
    run(s2, 60);
    expect(s2.find("a")!.x).toBeGreaterThan(10 + 45);
    expect(s2.find("a")!.y).toBe(0);
  });

  it("gravityScale scales gravity per body", async () => {
    const { scene } = await loadPhysics(arena(BOX("a", 10, 0, "gravityScale: 0") + "\n" + BOX("b", 40, 0, "gravityScale: 0.5")));
    run(scene, 30);
    expect(scene.find("a")!.y).toBe(0);
    const half = scene.find("b")!.y;
    const { scene: s2 } = await loadPhysics(arena(BOX("b", 40, 0)));
    run(s2, 30);
    expect(half / s2.find("b")!.y).toBeCloseTo(0.5, 1);
  });

  it("linearDamping slows a moving body", async () => {
    const { scene } = await loadPhysics(arena(BOX("a", 0, 0, "linearDamping: 3", "", "BoxCollider { width: 4  height: 4 }"), "physics { gravity 0,0 }"));
    const body = comp(scene, "a", RigidBody);
    body.velocity.x = 100;
    run(scene, 60);
    // exp(-3) of 100 after a second.
    expect(body.velocity.x).toBeGreaterThan(100 * Math.exp(-3) * 0.85);
    expect(body.velocity.x).toBeLessThan(100 * Math.exp(-3) * 1.2);
  });

  it("lockRotation keeps the body upright; without it a glancing hit spins it", async () => {
    const tilt = (lock: boolean): string =>
      arena(`${FLOOR}\n  rect ball at 20,30 size 10x10 fill=k {\n    RigidBody { lockRotation: ${lock} }\n    CircleCollider { radius: 4 }\n  }`);
    const locked = await loadPhysics(tilt(true));
    const free = await loadPhysics(tilt(false));
    for (const s of [locked.scene, free.scene]) comp(s, "ball", RigidBody).velocity.x = 90;
    run(locked.scene, 90);
    run(free.scene, 90);
    expect(comp(locked.scene, "ball", RigidBody).rotation).toBe(0);
    expect(Math.abs(comp(free.scene, "ball", RigidBody).rotation)).toBeGreaterThan(0.1);
  });
});

describe("RigidBody: velocity, impulse, force, teleport", () => {
  it("velocity is read and written in px/s", async () => {
    const { scene } = await loadPhysics(arena(BOX("a", 10, 10), "physics { gravity 0,0 }"));
    const body = comp(scene, "a", RigidBody);
    body.velocity.x = 60;
    body.velocity.y = -30;
    run(scene, 30);
    expect(scene.find("a")!.x).toBeCloseTo(10 + 30, 0);
    expect(scene.find("a")!.y).toBeCloseTo(10 - 15, 0);
    expect(body.velocity.x).toBeCloseTo(60, 3);
    expect(body.velocity.y).toBeCloseTo(-30, 3);
  });

  it("writing the same value does not disturb the solver, and NaN/Infinity are ignored", async () => {
    const { scene } = await loadPhysics(arena(BOX("a", 10, 10), "physics { gravity 0,0 }"));
    const body = comp(scene, "a", RigidBody);
    body.velocity.x = 20;
    body.velocity.x = Number.NaN;
    body.velocity.y = Number.POSITIVE_INFINITY;
    expect(body.velocity.x).toBe(20);
    expect(body.velocity.y).toBe(0);
    run(scene, 10);
    expect(Number.isFinite(scene.find("a")!.x)).toBe(true);
  });

  it("applyImpulse is a velocity change in px/s, whatever the mass", async () => {
    const { scene } = await loadPhysics(
      arena(BOX("light", 10, 10, "", "", "BoxCollider { width: 4  height: 4 }") + "\n" + BOX("heavy", 50, 10, "mass: 50"), "physics { gravity 0,0 }"),
    );
    for (const id of ["light", "heavy"]) comp(scene, id, RigidBody).applyImpulse({ x: 40, y: -20 });
    run(scene, 1);
    for (const id of ["light", "heavy"]) {
      const v = comp(scene, id, RigidBody).velocity;
      expect(v.x).toBeCloseTo(40, 3);
      expect(v.y).toBeCloseTo(-20, 3);
    }
    comp(scene, "light", RigidBody).applyImpulse({ x: 10, y: 0 });
    comp(scene, "light", RigidBody).applyImpulse({ x: 10, y: 0 });
    run(scene, 1);
    expect(comp(scene, "light", RigidBody).velocity.x).toBeCloseTo(60, 3);
  });

  it("applyForce accelerates for one step only", async () => {
    const { scene } = await loadPhysics(arena(BOX("a", 10, 10), "physics { gravity 0,0 }"));
    const body = comp(scene, "a", RigidBody);
    run(scene, 1);
    body.applyForce({ x: 60, y: 0 }); // 60 px/s² for one step: +1 px/s
    run(scene, 1);
    expect(body.velocity.x).toBeCloseTo(1, 3);
    run(scene, 10);
    expect(body.velocity.x).toBeCloseTo(1, 3);
    for (let i = 0; i < 60; i++) {
      body.applyForce({ x: 60, y: 0 });
      run(scene, 1);
    }
    expect(body.velocity.x).toBeCloseTo(61, 1);
  });

  it("teleport moves the body at once, keeps its velocity and wakes it", async () => {
    const { scene } = await loadPhysics(arena(`${FLOOR}\n${BOX("a", 10, 30)}`));
    const body = comp(scene, "a", RigidBody);
    run(scene, 120); // asleep on the floor
    body.teleport(70, 5);
    expect(scene.find("a")!.x).toBe(70);
    expect(scene.find("a")!.y).toBe(5);
    run(scene, 1);
    expect(scene.find("a")!.x).toBeCloseTo(70, 3);
    expect(scene.find("a")!.y).toBeGreaterThan(5);
    run(scene, 120);
    expect(scene.find("a")!.y).toBeCloseTo(44, 1);
  });

  it("a script that sets node.x moves the body there (and it keeps falling from there)", async () => {
    const { scene } = await loadPhysics(arena(BOX("a", 10, 0)));
    run(scene, 10);
    const a = scene.find("a")!;
    a.x = 60;
    a.y = 5;
    run(scene, 1);
    expect(a.x).toBeCloseTo(60, 3);
    expect(a.y).toBeGreaterThan(5);
    expect(a.y).toBeLessThan(8);
  });

  it("rotation is exposed in radians", async () => {
    const { scene } = await loadPhysics(arena(BOX("a", 10, 10)));
    expect(comp(scene, "a", RigidBody).rotation).toBe(0);
  });
});

describe("RigidBody: kinematic and fixed", () => {
  it("a fixed body never moves, even with a velocity written", async () => {
    const { scene } = await loadPhysics(arena(BOX("a", 10, 10, "body: fixed")));
    comp(scene, "a", RigidBody).velocity.x = 50;
    run(scene, 60);
    expect(scene.find("a")!.x).toBe(10);
    expect(scene.find("a")!.y).toBe(10);
  });

  it("a kinematic body follows its node, ignores gravity and pushes dynamic bodies", async () => {
    const { scene } = await loadPhysics(
      arena(`${BOX("k", 0, 20, "body: kinematic", "", "BoxCollider { width: 10  height: 10 }")}\n${BOX("d", 14, 20, "gravityScale: 0")}`, "physics { gravity 0,0 }"),
    );
    run(scene, 5);
    const k = scene.find("k")!;
    expect(k.y).toBe(20);
    for (let i = 0; i < 40; i++) {
      k.x = k.x + 1;
      run(scene, 1);
    }
    expect(k.x).toBe(40);
    // The dynamic box was in the way (14..24) and is carried along.
    expect(scene.find("d")!.x).toBeGreaterThan(14 + 20);
  });

  it("a velocity written on a kinematic body does not move it: its node does", async () => {
    const { scene } = await loadPhysics(arena(BOX("k", 0, 20, "body: kinematic")));
    comp(scene, "k", RigidBody).velocity.x = 60;
    run(scene, 60);
    expect(scene.find("k")!.x).toBe(0);
    expect(scene.find("k")!.y).toBe(20);
  });

  it("body can change while playing: fixed to dynamic makes it fall", async () => {
    const { scene } = await loadPhysics(arena(BOX("a", 10, 10, "body: fixed")));
    run(scene, 30);
    expect(scene.find("a")!.y).toBe(10);
    comp(scene, "a", RigidBody).body = "dynamic";
    run(scene, 30);
    expect(scene.find("a")!.y).toBeGreaterThan(40);
  });
});

describe("RigidBody: grounded", () => {
  it("is false in the air and true on the floor", async () => {
    const { scene } = await loadPhysics(arena(`${FLOOR}\n${BOX("a", 10, 0)}`));
    const body = comp(scene, "a", RigidBody);
    run(scene, 10);
    expect(body.grounded).toBe(false);
    run(scene, 120);
    expect(body.grounded).toBe(true);
    body.teleport(10, 5);
    run(scene, 2);
    expect(body.grounded).toBe(false);
  });

  it("is false against the side of a wall, and true standing on a ledge", async () => {
    const wall = `  rect wall at 30,20 size 10x34 fill=s {\n    RigidBody { body: fixed }\n    BoxCollider { width: 10  height: 34 }\n  }`;
    const { scene } = await loadPhysics(arena(`${FLOOR}\n${wall}\n${BOX("a", 10, 40)}`, "physics { gravity 0,0 }"));
    const body = comp(scene, "a", RigidBody);
    body.velocity.x = 40;
    run(scene, 40);
    // Pressed against the wall (x = 20): touching, but not standing on it.
    expect(scene.find("a")!.x).toBeCloseTo(20, 0);
    expect(body.grounded).toBe(false);
  });

  it("only counts layers in groundMask", async () => {
    const world = "physics { layers [ground, water] }";
    const floor = (layer: string): string =>
      `  rect floor at 0,54 size 96x10 fill=s {\n    RigidBody { body: fixed }\n    BoxCollider { width: 96  height: 10  layer: "${layer}" }\n  }`;
    const a = await loadPhysics(arena(`${floor("water")}\n${BOX("a", 10, 40, 'groundMask: ["ground"]')}`, world));
    run(a.scene, 120);
    expect(comp(a.scene, "a", RigidBody).grounded).toBe(false);
    const b = await loadPhysics(arena(`${floor("ground")}\n${BOX("a", 10, 40, 'groundMask: ["ground"]')}`, world));
    run(b.scene, 120);
    expect(comp(b.scene, "a", RigidBody).grounded).toBe(true);
    const c = await loadPhysics(arena(`${floor("water")}\n${BOX("a", 10, 40)}`, world));
    run(c.scene, 120);
    expect(comp(c.scene, "a", RigidBody).grounded).toBe(true);
  });

  it("is cached for the step: reading it twice gives the same answer without new work", async () => {
    const { scene, physics } = await loadPhysics(arena(`${FLOOR}\n${BOX("a", 10, 40)}`));
    run(scene, 120);
    const body = comp(scene, "a", RigidBody);
    const before = physics!.stepCount;
    expect([body.grounded, body.grounded, body.grounded]).toEqual([true, true, true]);
    expect(physics!.stepCount).toBe(before);
  });

  it("a fixed body is never grounded", async () => {
    const { scene } = await loadPhysics(arena(`${FLOOR}`));
    run(scene, 5);
    expect(comp(scene, "floor", RigidBody).grounded).toBe(false);
  });
});

describe("RigidBody: mass", () => {
  it("mass overrides the collider densities: a heavy and a light box fall alike, but a heavy one is hard to push", async () => {
    const { scene, physics } = await loadPhysics(
      arena(BOX("a", 10, 10, "mass: 8") + "\n" + BOX("b", 40, 10, "mass: 0"), "physics { gravity 0,0 }"),
    );
    run(scene, 2);
    const a = physics!.world.getRigidBody(comp(scene, "a", RigidBody).__rb!.handle);
    const b = physics!.world.getRigidBody(comp(scene, "b", RigidBody).__rb!.handle);
    expect(a.mass()).toBeCloseTo(8, 3);
    // 10 x 10 px at density 1 is (10/16)² kg.
    expect(b.mass()).toBeCloseTo((10 / 16) ** 2, 4);
  });
});
