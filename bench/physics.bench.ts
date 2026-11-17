/**
 * Benchmarks for `@griddle/physics` (spec `physics-rapier`, tasks 11 and 12).
 *
 * Budget: 200 dynamic bodies step in at most 1 ms on desktop. `packages/physics/src/physics-budget.test.ts`
 * enforces it and `packages/physics/src/alloc.test.ts` the allocation rules; this file prints the
 * numbers (vitest reports mean, p99 and ops/s per case; one case is one frame, so the mean is
 * milliseconds per frame).
 *
 * Every case is the whole `scene.advance`: scripts' fixed step, the push of script changes, the
 * Rapier step, the contact events and the write-back into the transform arrays.
 *
 * The "all awake" cases use the `perpetual` load, in which `BodyKicker` (see `test-scenes.ts`) relaunches every body once a second. Without it the bodies lose their energy
 * and fall asleep after a few thousand frames, and the mean then depends on how many frames the run fits in its time budget (0.07 ms on a fast machine, 0.7 to 1.6 ms on a
 * slow one, for identical code). `physics-budget.test.ts` fails if the load ever settles again.
 *
 * Run with `pnpm bench` (all files) or `pnpm bench bench/physics.bench.ts` (one file).
 */
import { bench, describe } from "vitest";
import { KinematicMover } from "../packages/physics/src/kinematic-mover";
import { RigidBody } from "../packages/physics/src/rigid-body";
import { loadBodies } from "../packages/physics/src/test-scenes";
import { arena, comp, loadPhysics, run } from "../packages/physics/src/test-support";

const dt = 1 / 60;

describe("200 dynamic bodies (budget: <= 1 ms per frame)", async () => {
  // Each pile is a fresh world, so the "piling" case measures the stretch where bodies land on each other.
  const resting = await loadBodies(200, "piling");
  run(resting.scene, 600); // the pile has settled and fallen asleep
  bench("settled pile (bodies asleep)", () => {
    resting.scene.advance(dt);
  });

  const moving = await loadBodies(200, "perpetual");
  bench("all awake, bouncing in a closed box (the same work every frame)", () => {
    moving.scene.advance(dt);
  });

  const driven = await loadBodies(200, "perpetual");
  const bodies = Array.from({ length: 200 }, (_, i) => driven.scene.find(`b${i}`)!.get(RigidBody)!);
  let n = 0;
  bench("all awake, and a script writes every body's velocity each frame", () => {
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i]!;
      b.velocity.x = b.velocity.x + (n & 1 ? 1e-3 : -1e-3);
    }
    n++;
    driven.scene.advance(dt);
  });
});

describe("one character", async () => {
  const src = arena(
    `  rect floor at 0,54 size 96x10 fill=s {\n    RigidBody { body: fixed }\n    BoxCollider { width: 96  height: 10 }\n  }\n  rect hero at 10,42 size 8x12 fill=k {\n    RigidBody { body: kinematic }\n    BoxCollider { width: 8  height: 12 }\n    KinematicMover { }\n  }`,
  );
  const { scene } = await loadPhysics(src);
  scene.advance(dt);
  const mover = comp(scene, "hero", KinematicMover);
  let x = 0;
  bench("KinematicMover.move on flat ground, back and forth", () => {
    mover.move(x++ % 40 < 20 ? 1.3 : -1.3, 0);
  });
});

describe("pooled prefab spawn and destroy", async () => {
  const src = `${arena(`  group pool\n  rect floor at 0,54 size 96x10 fill=s {\n    RigidBody { body: fixed }\n    BoxCollider { width: 96  height: 10 }\n  }`)}prefab Ball: ball {\n  RigidBody { }\n  CircleCollider { radius: 3  restitution: 0.4 }\n}\n`;
  const { scene } = await loadPhysics(src);
  const ball = scene.prefabs.get("Ball")!;
  const options = { parent: scene.find("pool")!, x: 20, y: 0 };
  let last = ball.spawn(options);
  scene.advance(dt);
  bench("destroy + spawn (the Rapier objects are disabled and enabled in place)", () => {
    last.destroy();
    scene.flushDestroy();
    last = ball.spawn(options);
  });
});
