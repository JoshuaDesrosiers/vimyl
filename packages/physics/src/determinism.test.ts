/**
 * R6.2: the same input sequence gives the same physics state, bit for bit, when `deterministic`
 * is on (the `rapier2d-deterministic-compat` build). The state hash covers the position, velocity
 * and rotation of every body. The tests also check the hash is not constant: it changes as the world moves.
 */
import { stateHash } from "./tools";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { RigidBody } from "./rigid-body";
import { KinematicMover } from "./kinematic-mover";
import { arena, comp, loadPhysics, run } from "./test-support";

/** One scripted input: at `frame`, body `id` gets `vx`, `vy` (px/s) and an impulse. */
interface Input {
  frame: number;
  id: number;
  vx: number;
  vy: number;
  impulse: boolean;
}

const BODIES = 12;

function world(deterministic: boolean): string {
  const nodes: string[] = [
    `  rect floor at 0,54 size 96x10 fill=s {\n    RigidBody { body: fixed }\n    BoxCollider { width: 96  height: 10  friction: 0.6 }\n  }`,
    `  rect wallL at -4,0 size 4x64 fill=s {\n    RigidBody { body: fixed }\n    BoxCollider { width: 4  height: 64 }\n  }`,
    `  rect wallR at 96,0 size 4x64 fill=s {\n    RigidBody { body: fixed }\n    BoxCollider { width: 4  height: 64 }\n  }`,
  ];
  for (let i = 0; i < BODIES; i++) {
    const x = 6 + (i % 6) * 14;
    const y = -20 + Math.floor(i / 6) * 14;
    const shape = i % 3 === 0 ? "CircleCollider { radius: 3  restitution: 0.5 }" : i % 3 === 1 ? "BoxCollider { width: 8  height: 8  restitution: 0.2 }" : "CapsuleCollider { width: 6  height: 10 }";
    nodes.push(`  rect b${i} at ${x},${y} size 8x8 fill=k {\n    RigidBody { lockRotation: ${i % 2 === 0} }\n    ${shape}\n  }`);
  }
  nodes.push(`  rect pin at 40,20 size 4x4 fill=s {\n    RigidBody { body: fixed }\n  }`);
  nodes.push(`  rect swing at 44,26 size 6x6 fill=k {\n    RigidBody { lockRotation: false }\n    BoxCollider { width: 6  height: 6  sensor: true }\n    RopeJoint { target: pin  length: 12 }\n  }`);
  return arena(nodes.join("\n"), `physics { gravity 0,300  deterministic ${deterministic} }`);
}

/** Runs a world through an input log and returns the hash after every `every` steps. */
async function replay(deterministic: boolean, inputs: readonly Input[], steps: number, every: number): Promise<number[]> {
  const { scene, physics } = await loadPhysics(world(deterministic));
  expect(physics).not.toBeNull();
  expect(physics!.settings.deterministic).toBe(deterministic);
  const bodies = Array.from({ length: BODIES }, (_, i) => comp(scene, `b${i}`, RigidBody));
  const hashes: number[] = [];
  for (let f = 0; f < steps; f++) {
    for (const input of inputs) {
      if (input.frame !== f) continue;
      const b = bodies[input.id % BODIES]!;
      if (input.impulse) b.applyImpulse({ x: input.vx, y: input.vy });
      else {
        b.velocity.x = input.vx;
        b.velocity.y = input.vy;
      }
    }
    run(scene, 1);
    if ((f + 1) % every === 0) hashes.push(stateHash(physics!));
  }
  return hashes;
}

const LOG: Input[] = Array.from({ length: 40 }, (_, k) => ({
  frame: k * 200 + 7,
  id: k * 5,
  vx: ((k * 37) % 120) - 60,
  vy: ((k * 53) % 160) - 120,
  impulse: k % 2 === 0,
}));

describe("determinism (R6.2)", () => {
  for (const deterministic of [true, false]) {
    const name = deterministic ? "the deterministic build" : "the standard build";

    it(`${name}: the same inputs give the same hash after 10000 steps, at every checkpoint`, async () => {
      const a = await replay(deterministic, LOG, 10_000, 500);
      const b = await replay(deterministic, LOG, 10_000, 500);
      expect(a).toHaveLength(20);
      expect(b).toEqual(a);
    }, 60_000);

    it(`${name}: different inputs give a different state`, async () => {
      const a = await replay(deterministic, LOG, 2_000, 2_000);
      const other = LOG.map((i, k) => (k === 3 ? { ...i, vx: i.vx + 1 } : i));
      const b = await replay(deterministic, other, 2_000, 2_000);
      expect(b).not.toEqual(a);
    });

    it(`${name}: the hash moves while the world moves`, async () => {
      const early = await replay(deterministic, [], 600, 20);
      expect(new Set(early.slice(0, 10)).size).toBeGreaterThan(5);
    });

    it(`${name}: a world at rest has a constant hash`, async () => {
      const src = arena(
        `  rect floor at 0,54 size 96x10 fill=s {\n    RigidBody { body: fixed }\n    BoxCollider { width: 96  height: 10 }\n  }\n  rect a at 10,0 size 8x8 fill=k {\n    RigidBody { }\n    BoxCollider { width: 8  height: 8 }\n  }`,
        `physics { deterministic ${deterministic} }`,
      );
      const { scene, physics } = await loadPhysics(src);
      run(scene, 600);
      const h = stateHash(physics!);
      run(scene, 600);
      expect(stateHash(physics!)).toBe(h);
    });
  }

  it("a fixed scene has a fixed hash: the deterministic build gives the same bits everywhere (the browsers' e2e test expects this number)", async () => {
    const FLOOR = "  rect floor at 0,54 size 96x10 fill=s {\n    RigidBody { body: fixed }\n    BoxCollider { width: 96  height: 10 }\n  }";
    const BOX = "  rect box at 10,0 size 10x12 fill=k {\n    RigidBody { }\n    BoxCollider { width: 10  height: 11  offsetX: 1  offsetY: 1 }\n  }";
    const src = arena(`${FLOOR}\n${BOX}\n  rect ball at 40,0 size 8x8 fill=k {\n    RigidBody { }\n    CircleCollider { radius: 4  restitution: 0.6 }\n  }`, "physics { deterministic true }");
    const { scene, physics } = await loadPhysics(src);
    const ball = comp(scene, "ball", RigidBody);
    ball.velocity.x = 30;
    ball.velocity.y = -40;
    run(scene, 300);
    expect(stateHash(physics!)).toBe(3419748474);
  });

  it("a world that came from the standard loader and one from the deterministic loader use different builds", async () => {
    const std = await loadPhysics(world(false));
    const det = await loadPhysics(world(true));
    expect(std.physics!.rapier).not.toBe(det.physics!.rapier);
  });

  it("property: any input log replays to the same hashes", async () => {
    const arbInput = fc.record({
      frame: fc.integer({ min: 0, max: 399 }),
      id: fc.integer({ min: 0, max: BODIES - 1 }),
      vx: fc.integer({ min: -150, max: 150 }),
      vy: fc.integer({ min: -200, max: 100 }),
      impulse: fc.boolean(),
    });
    await fc.assert(
      fc.asyncProperty(fc.array(arbInput, { maxLength: 12 }), async (log) => {
        const a = await replay(true, log, 400, 100);
        const b = await replay(true, log, 400, 100);
        expect(b).toEqual(a);
      }),
      { numRuns: 12 },
    );
  }, 60_000);

  it("a kinematic character replays exactly too", async () => {
    const walk = async (): Promise<number[]> => {
      const src = arena(
        `  rect floor at 0,54 size 96x10 fill=s {\n    RigidBody { body: fixed }\n    BoxCollider { width: 96  height: 10 }\n  }\n  rect hero at 10,42 size 8x12 fill=k {\n    RigidBody { body: kinematic }\n    BoxCollider { width: 8  height: 12 }\n    KinematicMover { }\n  }\n  rect crate at 40,40 size 10x10 fill=k {\n    RigidBody { }\n    BoxCollider { width: 10  height: 10 }\n  }`,
        "physics { deterministic true }",
      );
      const { scene, physics } = await loadPhysics(src);
      const mover = comp(scene, "hero", KinematicMover);
      const out: number[] = [];
      for (let i = 0; i < 300; i++) {
        mover.move(0.9, 0);
        run(scene, 1);
        if (i % 50 === 49) out.push(stateHash(physics!), scene.find("hero")!.x);
      }
      return out;
    };
    expect(await walk()).toEqual(await walk());
  });
});

