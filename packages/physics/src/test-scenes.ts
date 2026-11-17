/**
 * TEST-ONLY scenes for the physics budget test and benchmarks.
 */
import { RigidBody } from "./rigid-body";
import { arena, loadPhysics } from "./test-support";

/** How the bodies of a {@link bodiesScene} behave. */
export type Load = "piling" | "perpetual";

/**
 * 200 (by default) small dynamic bodies, half circles and half boxes, in a box 192 px wide.
 * `piling`: they fall from above in rows and pile up on the floor, the heaviest stretch of a
 * scene full of bodies (every body awake, every body touching several others).
 * `perpetual`: no gravity, full bounce, no damping: they never settle, so every step does the same work.
 */
export function bodiesScene(count = 200, load: Load = "piling"): string {
  const perpetual = load === "perpetual";
  const wall = (id: string, x: number, y: number, w: number, h: number): string =>
    `  rect ${id} at ${x},${y} size ${w}x${h} fill=s {\n    RigidBody { body: fixed }\n    BoxCollider { width: ${w}  height: ${h}  restitution: ${perpetual ? 1 : 0.2}  friction: ${perpetual ? 0 : 0.5} }\n  }`;
  const nodes = [wall("bottom", 0, 64, 192, 8), wall("left", -8, -400, 8, 500), wall("right", 192, -400, 8, 500)];
  if (perpetual) nodes.push(wall("top", 0, -8, 192, 8));
  for (let i = 0; i < count; i++) {
    const shape = i % 2 === 0 ? "CircleCollider { radius: 2  restitution: 0.3 }" : "BoxCollider { width: 4  height: 4  restitution: 0.3 }";
    const x = 4 + (i % 40) * 4;
    const y = perpetual ? 4 + Math.floor(i / 40) * 10 : -Math.floor(i / 40) * 12;
    nodes.push(`  rect b${i} at ${x},${y} size 4x4 fill=k {\n    RigidBody { ${perpetual ? "gravityScale: 0" : ""} }\n    ${shape}\n  }`);
  }
  return arena(nodes.join("\n"), perpetual ? "physics { gravity 0,0 }" : "", "192x64");
}

/** Loads a {@link bodiesScene} and, for `perpetual`, gives every body a velocity. Ready to step. */
export async function loadBodies(count = 200, load: Load = "piling") {
  const r = await loadPhysics(bodiesScene(count, load));
  if (load === "perpetual") {
    for (let i = 0; i < count; i++) {
      const b = r.scene.find(`b${i}`)!.get(RigidBody)!;
      b.velocity.x = ((i * 37) % 90) - 45 || 20;
      b.velocity.y = ((i * 53) % 70) - 35 || -15;
    }
  }
  // The first step creates the Rapier objects of every body: that is loading, not simulating.
  r.scene.advance(1 / 60);
  return r;
}
