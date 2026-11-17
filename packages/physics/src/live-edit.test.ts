/**
 * R3.6: field edits during play apply to the live Rapier objects, without recreating the world,
 * the body or the collider. Edits come from the inspector (`scene.setField`, applied at the start
 * of the next frame) or from a script assigning the field.
 */
import { configure } from "./tools";
import { describe, expect, it } from "vitest";
import type { Value } from "@griddle/lang";
import { BoxCollider, CapsuleCollider, CircleCollider } from "./colliders";
import { RigidBody } from "./rigid-body";
import { FLOOR, arena, comp, loadPhysics, run } from "./test-support";

const num = (v: number): Value => ({ t: "num", v });
const bool = (v: boolean): Value => ({ t: "bool", v });

const NODE = (comps: string): string => `  rect a at 20,10 size 10x10 fill=k {\n${comps}\n  }`;
const NO_GRAVITY = "physics { gravity 0,0  layers [player, enemy] }";

async function box() {
  const r = await loadPhysics(arena(NODE("    RigidBody { }\n    BoxCollider { width: 10  height: 10 }"), NO_GRAVITY));
  run(r.scene, 3);
  const rb = comp(r.scene, "a", RigidBody);
  const bc = comp(r.scene, "a", BoxCollider);
  return { ...r, rb, bc, body: rb.__rb!, col: bc.__col!, handle: rb.__rb!.handle, colHandle: bc.__col!.handle };
}

describe("live edits of RigidBody fields", () => {
  it("through the inspector path, the body keeps its Rapier handle and the world is the same", async () => {
    const { scene, physics, rb, handle } = await box();
    const world = physics!.world;
    scene.setField(rb, "gravityScale", num(2));
    scene.setField(rb, "linearDamping", num(1.5));
    scene.setField(rb, "angularDamping", num(0.5));
    scene.setField(rb, "lockRotation", bool(false));
    scene.setField(rb, "ccd", bool(true));
    run(scene, 2);
    expect(physics!.world).toBe(world);
    expect(rb.__rb!.handle).toBe(handle);
    expect(rb.__rb!.gravityScale()).toBe(2);
    expect(rb.__rb!.linearDamping()).toBeCloseTo(1.5, 5);
    expect(rb.__rb!.angularDamping()).toBeCloseTo(0.5, 5);
    expect(rb.__rb!.isCcdEnabled()).toBe(true);
    expect(rb.__rb!.effectiveWorldInvInertia()).toBeGreaterThan(0);
    scene.setField(rb, "lockRotation", bool(true));
    run(scene, 2);
    expect(rb.__rb!.effectiveWorldInvInertia()).toBe(0);
  });

  it("a script assigning a field works the same way", async () => {
    const { scene, rb } = await box();
    rb.gravityScale = 0.25;
    run(scene, 1);
    expect(rb.__rb!.gravityScale()).toBe(0.25);
  });

  it("gravityScale changes the fall while it is falling", async () => {
    const { scene, rb } = await loadPhysics(arena(NODE("    RigidBody { }\n    BoxCollider { width: 10  height: 10 }"), "physics { gravity 0,300 }")).then(async (r) => ({
      scene: r.scene,
      rb: comp(r.scene, "a", RigidBody),
    }));
    run(scene, 20);
    const vy = rb.velocity.y;
    rb.gravityScale = 0;
    run(scene, 20);
    expect(rb.velocity.y).toBeCloseTo(vy, 1);
  });

  it("mass applies by redistributing the collider densities", async () => {
    const { scene, rb } = await box();
    const m0 = rb.__rb!.mass();
    scene.setField(rb, "mass", num(5));
    run(scene, 2);
    expect(rb.__rb!.mass()).toBeCloseTo(5, 4);
    scene.setField(rb, "mass", num(0));
    run(scene, 2);
    expect(rb.__rb!.mass()).toBeCloseTo(m0, 4);
  });

  it("body: switching type keeps the same Rapier body", async () => {
    const { scene, rb, handle } = await box();
    scene.setField(rb, "body", { t: "ident", v: "kinematic" });
    run(scene, 2);
    expect(rb.__rb!.isKinematic()).toBe(true);
    scene.setField(rb, "body", { t: "ident", v: "fixed" });
    run(scene, 2);
    expect(rb.__rb!.isFixed()).toBe(true);
    expect(rb.__rb!.handle).toBe(handle);
  });
});

describe("live edits of collider fields", () => {
  it("BoxCollider width and height resize the live shape; offsets move it", async () => {
    const { scene, bc, col, colHandle } = await box();
    expect(col.halfExtents()).toMatchObject({ x: 5 / 16, y: 5 / 16 });
    scene.setField(bc, "width", num(20));
    scene.setField(bc, "height", num(6));
    run(scene, 2);
    expect(bc.__col!.handle).toBe(colHandle);
    expect(col.halfExtents()).toMatchObject({ x: 10 / 16, y: 3 / 16 });
    scene.setField(bc, "offsetX", num(4));
    scene.setField(bc, "offsetY", num(2));
    run(scene, 2);
    const t = col.translationWrtParent()!;
    // The shape's center from the body origin: offset + half the size.
    expect([t.x * 16, t.y * 16]).toEqual([14, 5]);
  });

  it("a wider box collides earlier", async () => {
    const wall = `  rect wall at 60,0 size 4x60 fill=s {\n    RigidBody { body: fixed }\n    BoxCollider { width: 4  height: 60 }\n  }`;
    const { scene, rb, bc } = await loadPhysics(arena(`${wall}\n${NODE("    RigidBody { }\n    BoxCollider { width: 10  height: 10 }")}`, NO_GRAVITY)).then((r) => ({
      scene: r.scene,
      rb: comp(r.scene, "a", RigidBody),
      bc: comp(r.scene, "a", BoxCollider),
    }));
    run(scene, 2);
    bc.width = 30;
    rb.velocity.x = 60;
    run(scene, 120);
    // Left edge at x=20, now 30 wide: it stops with its right edge on the wall, at 60.
    expect(scene.find("a")!.x).toBeCloseTo(30, 0);
  });

  it("CircleCollider radius and CapsuleCollider dimensions", async () => {
    const r = await loadPhysics(
      arena(`${NODE("    RigidBody { }\n    CircleCollider { radius: 4 }")}\n  rect b at 60,10 size 10x10 fill=k {\n    RigidBody { }\n    CapsuleCollider { width: 6  height: 12 }\n  }`, NO_GRAVITY),
    );
    run(r.scene, 2);
    const circle = comp(r.scene, "a", CircleCollider);
    const cap = comp(r.scene, "b", CapsuleCollider);
    expect(circle.__col!.radius()).toBeCloseTo(4 / 16, 6);
    circle.radius = 8;
    cap.width = 8;
    cap.height = 20;
    run(r.scene, 2);
    expect(circle.__col!.radius()).toBeCloseTo(8 / 16, 6);
    expect(cap.__col!.radius()).toBeCloseTo(4 / 16, 6);
    expect(cap.__col!.halfHeight()).toBeCloseTo(6 / 16, 6);
  });

  it("restitution, friction, density, sensor, layer and mask apply to the live collider", async () => {
    const { scene, bc, col, colHandle } = await box();
    const groups0 = col.collisionGroups();
    scene.setField(bc, "restitution", num(0.7));
    scene.setField(bc, "friction", num(0.9));
    scene.setField(bc, "density", num(4));
    scene.setField(bc, "sensor", bool(true));
    scene.setField(bc, "layer", { t: "str", v: "enemy" });
    scene.setField(bc, "mask", { t: "list", items: [{ t: "str", v: "player" }] });
    run(scene, 2);
    expect(bc.__col!.handle).toBe(colHandle);
    expect(col.restitution()).toBeCloseTo(0.7, 5);
    expect(col.friction()).toBeCloseTo(0.9, 5);
    expect(col.density()).toBeCloseTo(4, 5);
    expect(col.isSensor()).toBe(true);
    expect(col.collisionGroups()).not.toBe(groups0);
    // enemy is bit 2 of [default, player, enemy]; the mask lets only player (bit 1) through.
    expect(col.collisionGroups()).toBe(((1 << 2) << 16 | (1 << 1)) >>> 0);
    scene.setField(bc, "sensor", bool(false));
    scene.setField(bc, "mask", { t: "list", items: [] });
    run(scene, 2);
    expect(col.isSensor()).toBe(false);
    expect(col.collisionGroups() & 0xffff).toBe(0xffff);
  });

  it("a disabled collider stops colliding at once; enabling brings it back with its current fields", async () => {
    const wall = `  rect wall at 60,0 size 4x60 fill=s {\n    RigidBody { body: fixed }\n    BoxCollider { width: 4  height: 60 }\n  }`;
    const { scene } = await loadPhysics(arena(`${wall}\n${NODE("    RigidBody { }\n    BoxCollider { width: 10  height: 10 }")}`, NO_GRAVITY));
    const rb = comp(scene, "a", RigidBody);
    const wallCol = comp(scene, "wall", BoxCollider);
    run(scene, 2);
    wallCol.enabled = false;
    rb.velocity.x = 60;
    run(scene, 90);
    expect(scene.find("a")!.x).toBeGreaterThan(70);
    wallCol.enabled = true;
    rb.teleport(20, 10);
    rb.velocity.x = 60;
    run(scene, 90);
    expect(scene.find("a")!.x).toBeCloseTo(50, 0);
  });
});

describe("live edits of the world", () => {
  it("gravity and rate apply at once and keep every body", async () => {
    const r = await loadPhysics(arena(NODE("    RigidBody { }\n    BoxCollider { width: 10  height: 10 }"), "physics { gravity 0,0 }"));
    run(r.scene, 5);
    const body = r.physics!.world.getRigidBody(comp(r.scene, "a", RigidBody).__rb!.handle);
    configure(r.physics!, { gravityY: 600 });
    run(r.scene, 30);
    expect(r.scene.find("a")!.y).toBeGreaterThan(10 + 600 * 0.5 * 0.25 * 0.8);
    expect(comp(r.scene, "a", RigidBody).__rb).toBe(body);
    expect(r.physics!.settings.gravityY).toBe(600);
  });

  it("changing the scale rebuilds the bodies in the new units and keeps positions and velocities", async () => {
    const r = await loadPhysics(arena(`${FLOOR}\n${NODE("    RigidBody { }\n    BoxCollider { width: 10  height: 10 }")}`));
    run(r.scene, 20);
    const a = r.scene.find("a")!;
    const y = a.y;
    const vy = comp(r.scene, "a", RigidBody).velocity.y;
    configure(r.physics!, { scale: 8 });
    expect(a.y).toBe(y);
    run(r.scene, 1);
    // Same px/s velocity in the new units: the next frame continues the same fall.
    expect(comp(r.scene, "a", RigidBody).velocity.y).toBeGreaterThan(vy - 1);
    run(r.scene, 200);
    expect(a.y).toBeCloseTo(44, 1);
    expect(comp(r.scene, "a", RigidBody).grounded).toBe(true);
    expect(r.scene.diagnostics).toEqual([]);
  });

  it("changing the layer list keeps colliders on their layers by name", async () => {
    const r = await loadPhysics(
      arena(`${NODE('    RigidBody { }\n    BoxCollider { width: 10  height: 10  layer: "enemy" }')}`, "physics { gravity 0,0  layers [player, enemy] }"),
    );
    run(r.scene, 2);
    const bc = comp(r.scene, "a", BoxCollider);
    expect(bc.__col!.collisionGroups() >>> 16).toBe(1 << 2);
    configure(r.physics!, { layers: ["enemy", "player"] });
    run(r.scene, 2);
    // [default, enemy, player]: enemy moved to bit 1.
    expect(bc.__col!.collisionGroups() >>> 16).toBe(1 << 1);
  });
});
