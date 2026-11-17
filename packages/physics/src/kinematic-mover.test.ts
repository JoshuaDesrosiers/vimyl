import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { KinematicMover } from "./kinematic-mover";
import { RigidBody } from "./rigid-body";
import { FLOOR, arena, comp, loadPhysics, run } from "./test-support";

const HERO = (x: number, y: number, fields = ""): string =>
  `  rect hero at ${x},${y} size 8x12 fill=k {\n    RigidBody { body: kinematic }\n    BoxCollider { width: 8  height: 12 }\n    KinematicMover { ${fields} }\n  }`;

const BLOCK = (id: string, x: number, y: number, w: number, h: number): string =>
  `  rect ${id} at ${x},${y} size ${w}x${h} fill=s {\n    RigidBody { body: fixed }\n    BoxCollider { width: ${w}  height: ${h} }\n  }`;

async function level(extra = "", fields = "") {
  const r = await loadPhysics(arena(`${FLOOR}\n${extra}\n${HERO(10, 42, fields)}`));
  run(r.scene, 2); // bodies are made in the first step
  return { ...r, hero: r.scene.find("hero")!, mover: comp(r.scene, "hero", KinematicMover) };
}

describe("KinematicMover", () => {
  it("moves in whole pixels and carries the fraction to the next call", async () => {
    const { hero, mover } = await level();
    for (let i = 0; i < 5; i++) mover.move(0.4, 0);
    // 5 x 0.4 = 2: two whole pixels, however they were split.
    expect(hero.x).toBe(12);
    mover.move(0.3, 0);
    expect(hero.x).toBe(12);
    mover.move(0.7, 0);
    expect(hero.x).toBe(13);
    expect(Number.isInteger(hero.y)).toBe(true);
  });

  it("reports what it covered, and moves left and right alike", async () => {
    const { hero, mover } = await level();
    expect(mover.move(5, 0)).toEqual({ x: 5, y: 0 });
    expect(mover.moved).toEqual({ x: 5, y: 0 });
    expect(hero.x).toBe(15);
    mover.move(-3, 0);
    expect(hero.x).toBe(12);
    mover.move(0.5, 0);
    expect(mover.moved).toEqual({ x: 0, y: 0 });
  });

  it("stops flush against a wall", async () => {
    const { hero, mover } = await level(BLOCK("wall", 40, 0, 6, 54));
    for (let i = 0; i < 20; i++) mover.move(3, 0);
    // The hero's right edge is at x+8; the wall's left edge is 40.
    expect(hero.x).toBe(32);
    for (let i = 0; i < 5; i++) mover.move(3, 0);
    expect(hero.x).toBe(32);
    expect(mover.moved).toEqual({ x: 0, y: 0 });
  });

  it("stands on the floor: gravity applied by the script stops at the ground and reports grounded", async () => {
    const { hero, mover, scene } = await level();
    hero.y = 10;
    let vy = 0;
    for (let i = 0; i < 90; i++) {
      vy = mover.grounded ? 0 : vy + 300 / 60;
      mover.move(0, vy / 60);
      run(scene, 1);
    }
    expect(hero.y).toBe(42);
    expect(mover.grounded).toBe(true);
    expect(comp(scene, "hero", RigidBody).grounded).toBe(true);
  });

  it("steps up a ledge no higher than stepHeight, and is stopped by a higher one", async () => {
    const low = await level(BLOCK("ledge", 30, 51, 20, 3), "stepHeight: 4");
    for (let i = 0; i < 12; i++) low.mover.move(3, 0);
    expect(low.hero.x).toBeGreaterThan(30);
    expect(low.hero.y).toBe(39);

    const high = await level(BLOCK("ledge", 30, 48, 20, 6), "stepHeight: 4");
    for (let i = 0; i < 12; i++) high.mover.move(3, 0);
    expect(high.hero.x).toBe(22);
    expect(high.hero.y).toBe(42);
  });

  it("without stepping, even a 1 px ledge blocks", async () => {
    const { hero, mover } = await level(BLOCK("ledge", 30, 53, 20, 1), "stepHeight: 0");
    for (let i = 0; i < 12; i++) mover.move(3, 0);
    expect(hero.x).toBe(22);
  });

  it("sticks to the ground over a small drop (snapToGround), not over a big one", async () => {
    // Standing on a curb 2 px high, walking off its edge onto the floor.
    const walkOff = async (curbHeight: number, snap: number) => {
      const r = await level(BLOCK("curb", 30, 54 - curbHeight, 20, curbHeight), `snapToGround: ${snap}  stepHeight: 0`);
      r.hero.x = 36;
      r.hero.y = 42 - curbHeight;
      run(r.scene, 1);
      for (let i = 0; i < 10; i++) r.mover.move(2, 0);
      return r;
    };
    const small = await walkOff(2, 4);
    expect(small.hero.x).toBe(56);
    expect(small.hero.y).toBe(42);
    expect(small.mover.grounded).toBe(true);
    // The same walk without snapping leaves the hero where it was, 2 px above the floor.
    const noSnap = await walkOff(2, 0);
    expect(noSnap.hero.y).toBe(40);
    // A 6 px drop is more than the snap distance.
    const big = await walkOff(6, 4);
    expect(big.hero.y).toBe(36);
  });

  it("climbs a slope up to maxSlope and is stopped by a steeper one", async () => {
    const ramp = async (maxSlope: number) => {
      const r = await level("", `maxSlope: ${maxSlope}  stepHeight: 0`);
      // A 30 degree ramp rising to the right, built straight in Rapier: a long thin box turned around its center.
      const R = r.physics!.rapier;
      const w = r.physics!.world;
      const body = w.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(60 / 16, 50 / 16));
      w.createCollider(R.ColliderDesc.cuboid(40 / 16, 2 / 16).setRotation((-30 * Math.PI) / 180), body);
      r.hero.x = 20;
      for (let i = 0; i < 25; i++) {
        r.mover.move(2, 1);
        run(r.scene, 1);
      }
      return r.hero;
    };
    // The slope slows the walk (a 2 px step along the ramp covers about 1.7 px of x) but lifts the hero as it goes.
    const climbing = await ramp(50);
    expect(climbing.x).toBeGreaterThan(54);
    expect(climbing.y).toBeLessThan(42 - 8);
    const blocked = await ramp(10);
    expect(blocked.x).toBeLessThan(50);
    expect(blocked.y).toBeGreaterThan(42 - 3);
  });

  it("does nothing, and does not throw, without a body, a collider or a world", async () => {
    const r = await loadPhysics(arena(`  rect a at 10,10 size 8x8 fill=k {\n    KinematicMover { }\n  }`));
    run(r.scene, 2);
    const m = comp(r.scene, "a", KinematicMover);
    expect(m.move(5, 5)).toEqual({ x: 0, y: 0 });
    expect(r.scene.find("a")!.x).toBe(10);
    m.move(Number.NaN, 1);
    expect(r.scene.diagnostics).toEqual([]);
  });

  it("a script moving the node is honored before the next move", async () => {
    const { hero, mover } = await level(BLOCK("wall", 60, 0, 6, 54));
    hero.x = 50; // moved by a script
    mover.move(10, 0);
    expect(hero.x).toBe(52);
  });

  it("settings can be edited while playing", async () => {
    const { hero, mover } = await level(BLOCK("ledge", 30, 51, 20, 3), "stepHeight: 0");
    for (let i = 0; i < 12; i++) mover.move(3, 0);
    expect(hero.x).toBe(22);
    mover.stepHeight = 5;
    for (let i = 0; i < 12; i++) mover.move(3, 0);
    expect(hero.x).toBeGreaterThan(30);
  });

  it("property: the character always sits on whole pixels, and never inside the floor", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.tuple(fc.double({ min: -6, max: 6, noNaN: true }), fc.double({ min: -6, max: 6, noNaN: true })), { minLength: 5, maxLength: 60 }),
        fc.integer({ min: 0, max: 5 }),
        async (moves, step) => {
          const { hero, mover, scene } = await level(`${BLOCK("a", 30, 46, 10, 8)}\n${BLOCK("b", 60, 50, 10, 4)}`, `stepHeight: ${step}`);
          for (const [dx, dy] of moves) {
            mover.move(dx, dy);
            run(scene, 1);
            expect(Number.isInteger(hero.x)).toBe(true);
            expect(Number.isInteger(hero.y)).toBe(true);
            // The collider spans y+0..y+12 and the floor's top is 54.
            expect(hero.y + 12).toBeLessThanOrEqual(54 + 0.01);
          }
        },
      ),
      { numRuns: 40 },
    );
  });
});
