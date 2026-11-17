/**
 * TEST-ONLY scenes for the physics budget test and benchmarks.
 */
import { Component } from "@griddle/core";
import { RigidBody } from "./rigid-body";
import { arena, loadPhysics } from "./test-support";

/** Frames between two {@link BodyKicker} kicks. */
export const KICK_PERIOD = 60;

/** The launch velocity (px/s) of body `i` of a `perpetual` scene. */
export function launchVelocity(i: number): { x: number; y: number } {
  return { x: ((i * 37) % 90) - 45 || 20, y: ((i * 53) % 70) - 35 || -15 };
}

/**
 * Keeps a `perpetual` scene perpetual. The bodies collide with restitution < 1 between themselves
 * and the solver is soft, so left alone they lose their energy within a few thousand frames and fall
 * asleep. A "never settling" load that does settle measures something that depends on how many frames
 * the measurement runs: a fast machine, which fits more frames in a benchmark's time budget, reports
 * a figure many times smaller than a slow one, for the same code. Every {@link KICK_PERIOD} fixed
 * frames this component gives every body `b0`, `b1`, ... its launch velocity again, which is what
 * a game script steering its bodies would do, and the cost of it is part of the frame.
 */
export class BodyKicker extends Component {
  private bodies: RigidBody[] = [];
  private vx = new Float64Array(0);
  private vy = new Float64Array(0);
  private frame = 0;

  start(): void {
    for (let i = 0; ; i++) {
      const b = this.scene.find(`b${i}`)?.get(RigidBody) ?? null;
      if (b === null) break;
      this.bodies.push(b);
    }
    this.vx = new Float64Array(this.bodies.length);
    this.vy = new Float64Array(this.bodies.length);
    for (let i = 0; i < this.bodies.length; i++) {
      const v = launchVelocity(i);
      this.vx[i] = v.x;
      this.vy[i] = v.y;
    }
  }

  fixedUpdate(): void {
    if (++this.frame % KICK_PERIOD !== 0) return;
    for (let i = 0; i < this.bodies.length; i++) {
      const b = this.bodies[i]!;
      b.velocity.x = this.vx[i]!;
      b.velocity.y = this.vy[i]!;
    }
  }
}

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
  if (perpetual) nodes.push(wall("top", 0, -8, 192, 8), "  group driver {\n    BodyKicker { }\n  }");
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
  const r = await loadPhysics(bodiesScene(count, load), {}, { BodyKicker });
  if (load === "perpetual") {
    for (let i = 0; i < count; i++) {
      const b = r.scene.find(`b${i}`)!.get(RigidBody)!;
      const v = launchVelocity(i);
      b.velocity.x = v.x;
      b.velocity.y = v.y;
    }
  }
  // The first step creates the Rapier objects of every body: that is loading, not simulating.
  r.scene.advance(1 / 60);
  return r;
}
