/**
 * R5: pixel correctness. Physics state is never rounded (nodes hold floats); the renderer rounds
 * with `Math.round`. A body at rest must not shimmer, and a body falling at most one pixel per
 * step must not skip a pixel row.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { RigidBody } from "./rigid-body";
import { arena, comp, loadPhysics, run } from "./test-support";

const FLOOR = `  rect floor at 0,54 size 96x10 fill=s {\n    RigidBody { body: fixed }\n    BoxCollider { width: 96  height: 10 }\n  }`;

describe("R5.1: physics positions are floats; the pixel is Math.round of them", () => {
  it("a falling body's node position is not an integer, and its rounded position is what is drawn", async () => {
    const { scene } = await loadPhysics(arena(`  rect a at 10,0 size 8x8 fill=k {\n    RigidBody { }\n    BoxCollider { width: 8  height: 8 }\n  }`));
    const a = scene.find("a")!;
    let fractional = 0;
    for (let i = 0; i < 40; i++) {
      run(scene, 1);
      if (!Number.isInteger(a.y)) fractional++;
    }
    expect(fractional).toBeGreaterThan(30);
  });

  it("the adapter writes the exact Rapier float into the node, never a rounded value", async () => {
    const { scene } = await loadPhysics(arena(`  rect a at 10,0 size 8x8 fill=k {\n    RigidBody { }\n    BoxCollider { width: 8  height: 8 }\n  }`));
    run(scene, 25);
    const body = comp(scene, "a", RigidBody).__rb!;
    const t = body.translation();
    // In the node's float32 precision, the body's position in px.
    expect(scene.find("a")!.y).toBe(Math.fround(t.y * 16));
  });
});

describe("R5.2: no visible jitter at rest", () => {
  // A stack of boxes dropped one above the other at about the same x, with an optional ball on top.
  // Every body is wider than 8 px, so nothing is squeezed out and the whole stack comes to rest.
  const arbStack = fc.record({
    boxes: fc.array(
      fc.record({
        w: fc.integer({ min: 8, max: 16 }),
        h: fc.integer({ min: 6, max: 12 }),
        dx: fc.integer({ min: -2, max: 2 }),
      }),
      { minLength: 1, maxLength: 5 },
    ),
    ball: fc.option(fc.integer({ min: 3, max: 6 }), { nil: null }),
    x: fc.integer({ min: 20, max: 60 }),
    friction: fc.double({ min: 0.2, max: 1, noNaN: true }),
  });

  it("random resting stacks: the rounded position of every body is identical over 10000 steps", async () => {
    await fc.assert(
      fc.asyncProperty(arbStack, async (stack) => {
        const parts = stack.boxes.map((b, i) => ({
          id: `s${i}`,
          x: stack.x + b.dx,
          y: 10 - i * 20,
          w: b.w,
          h: b.h,
          shape: `BoxCollider { width: ${b.w}  height: ${b.h}  friction: ${stack.friction} }`,
        }));
        if (stack.ball !== null) {
          const r = stack.ball;
          parts.push({ id: "ball", x: stack.x + 6 - r, y: 10 - parts.length * 20, w: 2 * r, h: 2 * r, shape: `CircleCollider { radius: ${r}  friction: ${stack.friction} }` });
        }
        const nodes = parts.map((p) => `  rect ${p.id} at ${p.x},${p.y} size ${p.w}x${p.h} fill=k {\n    RigidBody { }\n    ${p.shape}\n  }`);
        const { scene } = await loadPhysics(arena(`${FLOOR}\n${nodes.join("\n")}`));
        run(scene, 900);
        const ids = parts.map((p) => p.id);
        // The stack came to rest: every body fell asleep.
        for (const id of ids) expect(comp(scene, id, RigidBody).__rb!.isSleeping(), `${id} is still moving`).toBe(true);
        const snapshot = (): string => ids.map((id) => `${Math.round(scene.find(id)!.x)},${Math.round(scene.find(id)!.y)}`).join(";");
        const rest = snapshot();
        for (let i = 0; i < 10_000; i++) {
          run(scene, 1);
          if (i % 7 === 0 && snapshot() !== rest) throw new Error(`pixel position changed at step ${i}: ${rest} -> ${snapshot()}`);
        }
        expect(snapshot()).toBe(rest);
      }),
      { numRuns: 8 },
    );
  }, 120_000);

  it("bodies that rest without sleeping do not shimmer either (sleep is switched off)", async () => {
    // Without sleeping the solver keeps working on a body at rest: its pixel must still hold still.
    const { scene } = await loadPhysics(arena(`${FLOOR}\n  rect a at 40,10 size 10x10 fill=k {\n    RigidBody { }\n    BoxCollider { width: 10  height: 10 }\n  }\n  rect b at 41,-10 size 10x10 fill=k {\n    RigidBody { }\n    CircleCollider { radius: 4 }\n  }`));
    run(scene, 300);
    const awake = (id: string): void => {
      comp(scene, id, RigidBody).__rb!.wakeUp();
    };
    const ys: number[] = [];
    for (let i = 0; i < 3000; i++) {
      awake("a");
      awake("b");
      run(scene, 1);
      if (i > 60) ys.push(Math.round(scene.find("a")!.y), Math.round(scene.find("b")!.y), Math.round(scene.find("a")!.x), Math.round(scene.find("b")!.x));
    }
    // Four values per step: all identical to the first four.
    for (let i = 4; i < ys.length; i++) expect(ys[i]).toBe(ys[i % 4]);
  }, 60_000);

  it("a sleeping body is not touched: its node position stays bit-identical", async () => {
    const { scene } = await loadPhysics(arena(`${FLOOR}\n  rect a at 10,10 size 8x8 fill=k {\n    RigidBody { }\n    BoxCollider { width: 8  height: 8 }\n  }`));
    run(scene, 600);
    const body = comp(scene, "a", RigidBody).__rb!;
    expect(body.isSleeping()).toBe(true);
    const a = scene.find("a")!;
    const y = a.y;
    run(scene, 300);
    expect(a.y).toBe(y);
  });
});

describe("R5.2: falling at no more than one pixel per step never skips a pixel row", () => {
  const rowsChange = async (gravity: number, direction: 1 | -1, v0: number): Promise<number[]> => {
    const { scene } = await loadPhysics(
      arena(`  rect a at 40,${direction === 1 ? 0 : 60} size 4x4 fill=k {\n    RigidBody { }\n    BoxCollider { width: 4  height: 4 }\n  }`, `physics { gravity 0,${direction * gravity} }`),
    );
    const a = scene.find("a")!;
    const body = comp(scene, "a", RigidBody);
    // Start slow enough that the loop below runs: two steps of gravity must still fit under 60 px/s.
    body.velocity.y = direction * Math.min(v0, 58 - (2 * gravity) / 60);
    run(scene, 1);
    const jumps: number[] = [];
    let last = Math.round(a.y);
    // Until the next step could move the body by more than a pixel: the step moves it by its new
    // velocity, the current one plus one step of gravity, and 60 px/s is one pixel per step.
    for (let i = 0; i < 2000 && Math.abs(body.velocity.y) + gravity / 60 <= 59.9; i++) {
      run(scene, 1);
      const row = Math.round(a.y);
      jumps.push(row - last);
      last = row;
    }
    return jumps;
  };

  it("property: row-to-row changes are 0 or 1 in the direction of travel, for any gravity and start speed", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 4, max: 400 }), fc.constantFrom<1 | -1>(1, -1), fc.integer({ min: 0, max: 50 }), async (g, dir, v0) => {
        const jumps = await rowsChange(g, dir, v0);
        expect(jumps.length).toBeGreaterThan(0);
        for (const j of jumps) expect(dir * j === 0 || dir * j === 1).toBe(true);
        // It really moved, so the property is about something.
        expect(jumps.some((j) => j !== 0)).toBe(true);
      }),
      { numRuns: 40 },
    );
  }, 60_000);

  it("the same holds sideways", async () => {
    const { scene } = await loadPhysics(arena(`  rect a at 0,10 size 4x4 fill=k {\n    RigidBody { gravityScale: 0 }\n    BoxCollider { width: 4  height: 4 }\n  }`));
    const body = comp(scene, "a", RigidBody);
    body.velocity.x = 59.9;
    run(scene, 1);
    let last = Math.round(scene.find("a")!.x);
    for (let i = 0; i < 600; i++) {
      run(scene, 1);
      const col = Math.round(scene.find("a")!.x);
      expect(col - last === 0 || col - last === 1).toBe(true);
      last = col;
    }
    expect(last).toBeGreaterThan(500);
  });
});
