import { describe, expect, it } from "vitest";
import { RigidBody } from "./rigid-body";
import { FLOOR, arena, comp, loadPhysics, run } from "./test-support";

describe("smoke", () => {
  it("a box falls onto the floor and rests at a whole pixel", async () => {
    const { scene, physics, diagnostics } = await loadPhysics(
      arena(`${FLOOR}\n  rect box at 10,0 size 12x12 fill=k {\n    RigidBody { }\n    BoxCollider { width: 10  height: 11  offsetX: 1  offsetY: 1 }\n  }`),
    );
    expect(diagnostics).toEqual([]);
    expect(physics).not.toBeNull();
    run(scene, 240);
    const box = scene.find("box")!;
    expect(box.x).toBeCloseTo(10, 2);
    expect(box.y).toBeCloseTo(42, 1);
    expect(comp(scene, "box", RigidBody).grounded).toBe(true);
    expect(scene.diagnostics).toEqual([]);
  });
});

