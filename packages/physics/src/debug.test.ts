import { describe, expect, it } from "vitest";
import { DebugLines, debugRender } from "./debug";
import { arena, loadPhysics, run } from "./test-support";

const lines = (l: Float32Array, n: number): number[][] => {
  const out: number[][] = [];
  for (let i = 0; i < n; i += 4) out.push([l[i]!, l[i + 1]!, l[i + 2]!, l[i + 3]!]);
  return out;
};

const SCENE = arena(`  rect floor at 0,54 size 96x10 fill=s {
    RigidBody { body: fixed }
    BoxCollider { width: 96  height: 10 }
  }
  rect zone at 30,30 size 10x10 fill=s {
    RigidBody { body: fixed }
    BoxCollider { width: 10  height: 8  sensor: true }
  }
  rect ball at 60,40 size 8x8 fill=k {
    RigidBody { body: fixed }
    CircleCollider { radius: 4 }
  }
  rect cap at 80,30 size 6x12 fill=k {
    RigidBody { body: fixed }
    CapsuleCollider { width: 6  height: 12 }
  }`);

describe("debugRender", () => {
  it("outlines solid colliders in `solid` and sensors in `dashed`, in artboard pixels", async () => {
    const { scene, physics } = await loadPhysics(SCENE);
    run(scene, 2);
    const out = debugRender(physics!, new DebugLines());
    const solid = lines(out.solid, out.solidLength);
    const dashed = lines(out.dashed, out.dashedLength);
    // The sensor is a 10 x 8 box at (30, 30): four dashed sides.
    expect(dashed).toHaveLength(4);
    const xs = dashed.flatMap((s) => [s[0]!, s[2]!]);
    const ys = dashed.flatMap((s) => [s[1]!, s[3]!]);
    expect([Math.min(...xs), Math.max(...xs)]).toEqual([30, 40]);
    expect([Math.min(...ys), Math.max(...ys)]).toEqual([30, 38]);
    // The floor's four sides are there, exactly on the pixel grid.
    const floor = solid.filter((s) => [s[0]!, s[1]!, s[2]!, s[3]!].every((v) => Math.abs(v - Math.round(v)) < 1e-4) && Math.max(s[1]!, s[3]!) >= 54);
    expect(floor.length).toBeGreaterThanOrEqual(4);
    // A circle and a capsule add many short segments.
    expect(solid.length).toBeGreaterThan(4 + 8 + 8);
  });

  it("a circle's outline stays within its radius, a capsule's within its box", async () => {
    const { scene, physics } = await loadPhysics(SCENE);
    run(scene, 2);
    const out = debugRender(physics!);
    for (const [x1, y1, x2, y2] of lines(out.solid, out.solidLength)) {
      for (const [x, y] of [
        [x1!, y1!],
        [x2!, y2!],
      ] as const) {
        // Circle: center (64, 44) radius 4.
        const d = Math.hypot(x - 64, y - 44);
        if (Math.abs(x - 64) < 5 && Math.abs(y - 44) < 5) expect(Math.abs(d - 4)).toBeLessThan(1e-3);
        // Capsule: box (80..86, 30..42).
        if (x > 79 && x < 87 && y > 29 && y < 43) {
          expect(x).toBeGreaterThanOrEqual(80 - 1e-3);
          expect(x).toBeLessThanOrEqual(86 + 1e-3);
          expect(y).toBeGreaterThanOrEqual(30 - 1e-3);
          expect(y).toBeLessThanOrEqual(42 + 1e-3);
        }
      }
    }
  });

  it("follows bodies as they move and skips disabled colliders", async () => {
    const { scene, physics } = await loadPhysics(
      arena(`  rect a at 10,0 size 8x8 fill=k {\n    RigidBody { }\n    BoxCollider { width: 8  height: 8 }\n  }`),
    );
    run(scene, 2);
    const first = debugRender(physics!).solid.slice(0, 4);
    run(scene, 30);
    const later = debugRender(physics!).solid.slice(0, 4);
    expect(Math.max(...later)).toBeGreaterThan(Math.max(...first) + 10);
    scene.find("a")!.active = false;
    run(scene, 1);
    expect(debugRender(physics!).solidLength).toBe(0);
  });

  it("reuses its buffers: repeated calls allocate nothing once they have grown", async () => {
    const { scene, physics } = await loadPhysics(SCENE);
    run(scene, 2);
    const out = new DebugLines();
    debugRender(physics!, out);
    const solid = out.solid;
    const dashed = out.dashed;
    for (let i = 0; i < 10; i++) debugRender(physics!, out);
    expect(out.solid).toBe(solid);
    expect(out.dashed).toBe(dashed);
  });

  it("DebugLines grows when a scene needs more room", () => {
    const l = new DebugLines();
    for (let i = 0; i < 1000; i++) l.segment(i, 0, i, 1, i % 2 === 0);
    expect(l.solidLength).toBe(2000);
    expect(l.dashedLength).toBe(2000);
    expect(l.solid[1996]).toBe(999); // the 500th solid segment is the 1000th call
    l.clear();
    expect(l.solidLength + l.dashedLength).toBe(0);
  });

  it("draws joints as a line between their anchors", async () => {
    const src = arena(`  rect a at 10,10 size 8x8 fill=k {\n    RigidBody { body: fixed }\n  }\n  rect b at 40,10 size 8x8 fill=k {\n    RigidBody { gravityScale: 0 }\n    RopeJoint { target: a  length: 30 }\n  }`);
    const { scene, physics } = await loadPhysics(src);
    run(scene, 2);
    const out = debugRender(physics!);
    expect(lines(out.solid, out.solidLength)).toContainEqual([40, 10, 10, 10]);
  });
});
