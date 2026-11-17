import { describe, expect, it } from "vitest";
import { FixedJoint, PrismaticJoint, RevoluteJoint, RopeJoint } from "./joints";
import { RigidBody } from "./rigid-body";
import { arena, comp, loadPhysics, run } from "./test-support";

const body = (id: string, x: number, y: number, extra = "", comps = ""): string =>
  `  rect ${id} at ${x},${y} size 8x8 fill=k {\n    RigidBody { ${extra} }\n    BoxCollider { width: 8  height: 8  sensor: true }\n${comps}\n  }`;

/** Distance between the centers of two nodes. */
function dist(scene: Parameters<typeof comp>[0], a: string, b: string): number {
  const na = scene.find(a)!;
  const nb = scene.find(b)!;
  return Math.hypot(na.x - nb.x, na.y - nb.y);
}

describe("RopeJoint", () => {
  it("keeps two bodies no farther apart than the length, and lets them come closer", async () => {
    const src = arena(`${body("anchor", 40, 10, "body: fixed")}\n${body("ball", 40, 14, "", "    RopeJoint { target: anchor  length: 20 }")}`, "physics { gravity 0,300 }");
    const { scene } = await loadPhysics(src);
    run(scene, 240);
    expect(dist(scene, "anchor", "ball")).toBeGreaterThan(19);
    expect(dist(scene, "anchor", "ball")).toBeLessThan(20.6);
    // It hangs straight down.
    expect(scene.find("ball")!.x).toBeCloseTo(40, 0);
  });

  it("a length of 0 is the distance between the anchors when the joint is made", async () => {
    const src = arena(`${body("anchor", 40, 10, "body: fixed")}\n${body("ball", 40, 30, "", "    RopeJoint { target: anchor }")}`);
    const { scene } = await loadPhysics(src);
    run(scene, 240);
    expect(dist(scene, "anchor", "ball")).toBeGreaterThan(19);
    expect(dist(scene, "anchor", "ball")).toBeLessThan(21);
  });

  it("without a target the rope hangs from a point in the world", async () => {
    const src = arena(body("ball", 40, 30, "", "    RopeJoint { targetAnchorX: 4  targetAnchorY: -20  anchorX: 4  anchorY: 4 }"));
    const { scene, diagnostics } = await loadPhysics(src);
    expect(diagnostics).toEqual([]);
    run(scene, 240);
    // Anchor point in the world: (40+4, 30-20) = (44, 10). The ball's anchor is its center: 24 px below.
    expect(scene.find("ball")!.x).toBeCloseTo(40, 0);
    expect(scene.find("ball")!.y).toBeGreaterThan(10 + 24 - 5);
    expect(scene.find("ball")!.y).toBeLessThan(10 + 24 - 4 + 1.5);
  });
});

describe("FixedJoint", () => {
  it("welds two bodies: one pulls the other along and their offset holds", async () => {
    const src = arena(`${body("a", 10, 10, "gravityScale: 0")}\n${body("b", 30, 10, "gravityScale: 0", "    FixedJoint { target: a  anchorX: -20  targetAnchorX: 0 }")}`);
    const { scene } = await loadPhysics(src);
    comp(scene, "a", RigidBody).velocity.x = 30;
    run(scene, 60);
    // Equal masses share the push: both move at 15 px/s.
    expect(scene.find("a")!.x).toBeGreaterThan(10 + 12);
    expect(scene.find("b")!.x - scene.find("a")!.x).toBeCloseTo(20, 0);
    expect(scene.find("b")!.y).toBeCloseTo(scene.find("a")!.y, 0);
  });
});

describe("RevoluteJoint", () => {
  it("is a pendulum when the pivot is a point in the world: the bob stays at the arm's length", async () => {
    // The bob's center is (64, 24); the pivot is (64, 4), 20 px above it. Both anchors name that point.
    const src = arena(
      body("bob", 60, 20, "lockRotation: false", "    RevoluteJoint { anchorX: 4  anchorY: -16  targetAnchorX: 4  targetAnchorY: -16 }"),
      "physics { gravity 0,300 }",
    );
    const { scene } = await loadPhysics(src);
    run(scene, 3);
    comp(scene, "bob", RigidBody).velocity.x = 60;
    let widest = 0;
    for (let i = 0; i < 240; i++) {
      run(scene, 1);
      const n = scene.find("bob")!;
      // The node origin is the body's origin; the bob's center turns with it.
      const a = comp(scene, "bob", RigidBody).rotation;
      const cx = n.x + 4 * Math.cos(a) - 4 * Math.sin(a);
      const cy = n.y + 4 * Math.sin(a) + 4 * Math.cos(a);
      const d = Math.hypot(cx - 64, cy - 4);
      // The solver is soft: the arm stretches a little at speed, and does not run away.
      expect(d).toBeGreaterThan(19);
      expect(d).toBeLessThan(21.5);
      widest = Math.max(widest, Math.abs(cx - 64));
    }
    // It swung out sideways, not just hung there.
    expect(widest).toBeGreaterThan(8);
  });

  it("two bodies hinge: the child swings around the shared anchor but cannot leave it", async () => {
    const src = arena(
      `${body("post", 40, 10, "body: fixed")}\n${body("arm", 40, 10, "lockRotation: false  gravityScale: 1", "    RevoluteJoint { target: post  anchorX: 4  anchorY: 4  targetAnchorX: 4  targetAnchorY: 4 }")}`,
      "physics { gravity 0,300 }",
    );
    const { scene } = await loadPhysics(src);
    run(scene, 10);
    comp(scene, "arm", RigidBody).velocity.x = 40;
    for (let i = 0; i < 180; i++) {
      run(scene, 1);
      // The hinge pin is the arm's own center (anchor 4,4 of an 8x8 box): the arm may spin but its center stays at the pin.
      expect(scene.find("arm")!.x).toBeCloseTo(40, 0);
      expect(scene.find("arm")!.y).toBeCloseTo(10, 0);
    }
  });

  it("limits bound the swing; a motor turns the hinge", async () => {
    // The pin is near the arm's bottom end, so the arm balances upright, falls over, and stops at the limit.
    const hinge = (extra: string, gravity: string): string =>
      arena(
        `${body("post", 40, 30, "body: fixed")}\n  rect arm at 40,30 size 8x30 fill=k {\n    RigidBody { lockRotation: false }\n    BoxCollider { width: 8  height: 30  sensor: true }\n    RevoluteJoint { target: post  anchorX: 4  anchorY: 26  targetAnchorX: 4  targetAnchorY: 26  ${extra} }\n  }`,
        gravity,
      );
    const limited = await loadPhysics(hinge("limit: true  minAngle: -20  maxAngle: 20", "physics { gravity 0,300 }"));
    comp(limited.scene, "arm", RigidBody).velocity.x = 2;
    run(limited.scene, 240);
    const angle = comp(limited.scene, "arm", RigidBody).rotation;
    expect(Math.abs(angle)).toBeLessThan((22 * Math.PI) / 180);
    expect(Math.abs(angle)).toBeGreaterThan((15 * Math.PI) / 180);

    const driven = await loadPhysics(hinge("motorSpeed: 90  motorForce: 100000", "physics { gravity 0,0 }"));
    run(driven.scene, 30);
    const turned = comp(driven.scene, "arm", RigidBody).rotation;
    // 90 degrees per second for half a second.
    expect(Math.abs(turned)).toBeGreaterThan(0.5);
  });
});

describe("PrismaticJoint", () => {
  it("slides along the axis only, within its limits", async () => {
    const src = arena(
      `${body("rail", 20, 30, "body: fixed")}\n${body("cart", 20, 30, "gravityScale: 0", "    PrismaticJoint { target: rail  axisX: 1  axisY: 0  limit: true  minDistance: 0  maxDistance: 30 }")}`,
    );
    const { scene } = await loadPhysics(src);
    const cart = comp(scene, "cart", RigidBody);
    cart.velocity.x = 40;
    cart.velocity.y = 40;
    run(scene, 120);
    expect(scene.find("cart")!.x).toBeLessThan(20 + 30.6);
    expect(scene.find("cart")!.x).toBeGreaterThan(20 + 28);
    expect(scene.find("cart")!.y).toBeCloseTo(30, 0);
  });
});

describe("joints: lifecycle", () => {
  it("a joint whose body has no RigidBody target warns once and does nothing", async () => {
    const src = arena(
      `  rect plain at 10,10 size 8x8 fill=k {\n    BoxCollider { width: 8  height: 8 }\n  }\n${body("a", 40, 10, "gravityScale: 0", "    FixedJoint { target: plain }")}`,
    );
    const { scene } = await loadPhysics(src);
    run(scene, 5);
    const warnings = scene.diagnostics.filter((d) => d.code === "physics/joint-body");
    expect(warnings).toHaveLength(1);
    expect(warnings[0]!.message).toContain("plain");
  });

  it("a joint on a node without any body warns", async () => {
    const { scene } = await loadPhysics(arena(`  rect a at 40,10 size 8x8 fill=k {\n    RopeJoint { length: 5 }\n  }`));
    run(scene, 3);
    expect(scene.diagnostics.filter((d) => d.code === "physics/joint-body")).toHaveLength(1);
  });

  it("editing anchors or the target rebuilds the joint; limits and motors update in place", async () => {
    const src = arena(
      `${body("post", 40, 30, "body: fixed")}\n${body("arm", 40, 30, "lockRotation: false", "    RevoluteJoint { target: post  anchorX: 4  anchorY: 4  targetAnchorX: 4  targetAnchorY: 4 }")}`,
      "physics { gravity 0,0 }",
    );
    const { scene } = await loadPhysics(src);
    run(scene, 3);
    const j = comp(scene, "arm", RevoluteJoint);
    const first = j.__joint!;
    j.minAngle = -10;
    j.maxAngle = 10;
    j.motorSpeed = 10;
    run(scene, 2);
    expect(j.__joint).toBe(first);
    j.anchorX = 2;
    run(scene, 3);
    expect(j.__joint).not.toBe(first);
    expect(j.__joint).not.toBeNull();
  });

  it("disabling a joint removes it; enabling puts it back; destroying a body removes the joints on it", async () => {
    const src = arena(`${body("anchor", 40, 10, "body: fixed")}\n${body("ball", 40, 30, "", "    RopeJoint { target: anchor  length: 10 }")}`);
    const { scene } = await loadPhysics(src);
    run(scene, 120);
    expect(scene.find("ball")!.y).toBeLessThan(10 + 12);
    const rope = comp(scene, "ball", RopeJoint);
    rope.enabled = false;
    run(scene, 60);
    expect(scene.find("ball")!.y).toBeGreaterThan(50);
    rope.enabled = true;
    comp(scene, "ball", RigidBody).teleport(40, 12);
    run(scene, 120);
    expect(scene.find("ball")!.y).toBeLessThan(10 + 12);
    scene.find("anchor")!.destroy();
    run(scene, 60);
    expect(scene.find("ball")!.y).toBeGreaterThan(40);
  });

  it("the components expose the schema defaults", async () => {
    const { scene } = await loadPhysics(
      arena(`  rect a at 0,0 size 8x8 fill=k {\n    RigidBody { }\n    FixedJoint { }\n    PrismaticJoint { }\n  }`),
    );
    const a = scene.find("a")!;
    expect(a.get(FixedJoint)).toMatchObject({ anchorX: 0, collideConnected: false, target: null });
    expect(a.get(PrismaticJoint)).toMatchObject({ axisX: 1, axisY: 0, limit: false, minDistance: -16, maxDistance: 16 });
  });
});
